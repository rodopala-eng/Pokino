import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { claim, drawCard, makeCode, makeToken, markCard, newRoom, publicState, startRound } from './game.js';

const publicDir = fileURLToPath(new URL('./Public/', import.meta.url));
const rooms = new Map();
const MAX_PLAYERS = 12;
const ROOM_AGE_MS = 24 * 60 * 60 * 1000;

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 4096) throw new Error('Solicitud demasiado grande.');
  }
  try { return JSON.parse(data || '{}'); }
  catch { throw new Error('El contenido no es JSON válido.'); }
}

function playerName(value) {
  if (typeof value !== 'string') throw new Error('Escribe tu nombre.');
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 24) throw new Error('El nombre debe tener entre 2 y 24 caracteres.');
  return name;
}

function roomFor(code) {
  const room = rooms.get(code.toUpperCase());
  if (!room) throw new Error('No existe una sala con ese código.');
  return room;
}

function playerFor(room, token) {
  const player = room.players.find(p => p.token === token);
  if (!player) throw new Error('No tienes acceso a esta sala.');
  return player;
}

function broadcast(room) {
  for (const sink of room.sinks) {
    try { sink.res.write(`data: ${JSON.stringify(publicState(room, sink.player))}\n\n`); }
    catch { room.sinks.delete(sink); }
  }
}

async function serveStatic(req, res, pathname) {
  const files = {
    '/': ['index.html', 'text/html; charset=utf-8'],
    '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
    '/style.css': ['style.css', 'text/css; charset=utf-8'],
    '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json'],
    '/icon.svg': ['icon.svg', 'image/svg+xml'],
    '/icon-192.png': ['icon-192.png', 'image/png'],
    '/icon-512.png': ['icon-512.png', 'image/png'],
    '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  };
  const asset = files[pathname];
  if (!asset) return json(res, 404, { error: 'No encontrado.' });
  const content = await readFile(path.join(publicDir, asset[0]));
  res.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.end(content);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;
      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        return await serveStatic(req, res, pathname);
      }
      if (req.method === 'POST' && pathname === '/api/rooms') {
        const input = await body(req);
        let code;
        do { code = makeCode(); } while (rooms.has(code));
        const room = newRoom(playerName(input.name), code);
        rooms.set(code, room);
        return json(res, 201, { code, token: room.hostToken, state: publicState(room, room.players[0]) });
      }
      const match = /^\/api\/rooms\/([a-z0-9]{6})\/(join|state|events|start|draw|mark|claim|leave)$/i.exec(pathname);
      if (!match) return json(res, 404, { error: 'No encontrado.' });
      const room = roomFor(match[1]);
      const action = match[2]?.toLowerCase();
      if (req.method === 'POST' && action === 'join') {
        const input = await body(req);
        if (room.phase === 'playing') throw new Error('Espera a que termine esta ronda para entrar.');
        if (room.players.length >= MAX_PLAYERS) throw new Error('La sala está llena.');
        const name = playerName(input.name);
        if (room.players.some(p => p.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
          throw new Error('Ese nombre ya está en la sala.');
        }
        const player = { token: makeToken(), name, board: null, marked: new Set() };
        room.players.push(player);
        room.touchedAt = Date.now();
        broadcast(room);
        return json(res, 201, { code: room.code, token: player.token, state: publicState(room, player) });
      }
      const input = req.method === 'GET' ? null : await body(req);
      const token = req.method === 'GET' ? url.searchParams.get('token') : input.token;
      const player = playerFor(room, token);
      room.touchedAt = Date.now();
      if (req.method === 'GET' && action === 'state') {
        return json(res, 200, publicState(room, player));
      }
      if (req.method === 'GET' && action === 'events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        res.write(`data: ${JSON.stringify(publicState(room, player))}\n\n`);
        const sink = { res, player };
        room.sinks.add(sink);
        const ping = setInterval(() => res.write(': ping\n\n'), 25000);
        res.on('close', () => { clearInterval(ping); room.sinks.delete(sink); });
        return;
      }
      if (req.method !== 'POST') return json(res, 404, { error: 'No encontrado.' });
      if (player.token !== room.hostToken && (action === 'start' || action === 'draw')) {
        throw new Error('Solo quien creó la sala puede hacer eso.');
      }
      if (action === 'start') {
        startRound(room, { finalRound: input.finalRound });
      } else if (action === 'draw') {
        drawCard(room);
      } else if (action === 'mark') {
        markCard(room, player, input.card);
      } else if (action === 'claim') {
        claim(room, player, input.pattern);
      } else if (action === 'leave') {
        room.players = room.players.filter(p => p !== player);
        for (const sink of room.sinks) {
          if (sink.player === player) { sink.res.end(); room.sinks.delete(sink); }
        }
        if (!room.players.length) rooms.delete(room.code);
        else {
          if (player.token === room.hostToken) room.hostToken = room.players[0].token;
          broadcast(room);
        }
        return json(res, 200, { ok: true });
      } else return json(res, 404, { error: 'No encontrado.' });
      broadcast(room);
      return json(res, 200, publicState(room, player));
    } catch (error) {
      json(res, 400, { error: error.message || 'Error inesperado.' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  createServer().listen(port, '0.0.0.0', () => console.log(`Pokino listo en http://localhost:${port}`));
  setInterval(() => {
    for (const [code, room] of rooms) {
      if (Date.now() - room.touchedAt > ROOM_AGE_MS) {
        for (const sink of room.sinks) sink.res.end();
        rooms.delete(code);
      }
    }
  }, 60 * 60 * 1000).unref();
}

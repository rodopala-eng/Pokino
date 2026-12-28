import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { board, claim, deck, drawCard, hasPattern, markCard, newRoom, PATTERNS, publicState, startRound } from './game.js';
import { createServer } from './server.js';

test('la baraja española tiene 40 cartas y cada cartón 25 distintas', () => {
  const cards = deck();
  assert.equal(cards.length, 40);
  assert.equal(new Set(cards).size, 40);
  assert.deepEqual(Object.keys(PATTERNS), ['center', 'corners', 'stamp', 'poker', 'full', 'pokino']);
  for (let i = 0; i < 20; i++) {
    const carton = board();
    assert.equal(carton.length, 25);
    assert.equal(new Set(carton).size, 25);
    assert.ok(carton.every(card => cards.includes(card)));
  }
});

test('los seis premios usan las posiciones acordadas y Full no cuenta como Pokino', () => {
  const cards = deck().slice(0, 25);
  const at = (...indices) => indices.map(index => cards[index]);
  assert.equal(hasPattern(cards, at(12), 'center'), true);
  assert.equal(hasPattern(cards, at(0, 4, 20, 24), 'corners'), true);
  assert.equal(hasPattern(cards, at(0, 1, 5, 6), 'stamp'), true);
  assert.equal(hasPattern(cards, at(3, 4, 8, 9), 'stamp'), true);
  assert.equal(hasPattern(cards, at(0, 1, 2, 3, 4), 'poker'), true);
  assert.equal(hasPattern(cards, at(5, 6, 7, 8, 9), 'full'), true);
  assert.equal(hasPattern(cards, at(5, 6, 7, 8, 9), 'pokino'), false);
  assert.equal(hasPattern(cards, at(0, 1, 2, 3, 4), 'pokino'), true);
  assert.equal(hasPattern(cards, at(0, 6, 12, 18, 24), 'pokino'), true);
  assert.equal(hasPattern(cards, at(0, 1, 2, 3), 'poker'), false);
});

test('solo se tapan cartas cantadas y los botes se acumulan entre rondas', () => {
  const room = newRoom('Ana', 'ABCDEF');
  room.players.push({ token: 'guest', name: 'Luis', board: null, marked: new Set() });
  startRound(room);
  assert.equal(room.round, 1);
  assert.equal(room.deck.length, 40);
  assert.equal(room.pots.center, 2);
  const ana = room.players[0];
  ana.board = deck().slice(0, 25);
  assert.throws(() => markCard(room, ana, ana.board[12]), /aún no ha salido/);
  room.drawn.push(...ana.board);
  markCard(room, ana, ana.board[12]);
  assert.equal(publicState(room, ana).available.includes('center'), true);
  const center = claim(room, ana, 'center');
  assert.equal(center.amount, 2);
  assert.equal(room.pots.center, 0);
  assert.equal(room.phase, 'playing');
  for (const card of ana.board.slice(0, 5)) markCard(room, ana, card);
  const pokino = claim(room, ana, 'pokino');
  assert.equal(pokino.amount, 2);
  assert.equal(room.phase, 'finished');
  assert.equal(room.hostToken, 'guest');
  startRound(room);
  assert.equal(room.round, 2);
  assert.equal(room.pots.center, 2);
  assert.equal(room.pots.corners, 4);
  assert.equal(room.pots.pokino, 2);
  assert.deepEqual(room.winners, {});
  assert.equal(ana.marked.size, 0);
  assert.equal(room.players[0].board.length, 25);
});

test('en la última ronda Pokino espera a que se cobren los otros cinco vasos', () => {
  const room = newRoom('Ana', 'ABCDEF');
  startRound(room, { finalRound: true });
  const player = room.players[0];
  player.board = deck().slice(0, 25);
  room.drawn = [...player.board];
  player.marked = new Set(player.board);
  assert.throws(() => claim(room, player, 'pokino'), /otros cinco premios/);
  for (const pattern of ['center', 'corners', 'stamp', 'poker', 'full']) claim(room, player, pattern);
  claim(room, player, 'pokino');
  assert.equal(room.phase, 'finished');
  assert(Object.values(room.pots).every(amount => amount === 0));
});

test('la API limita quién canta, valida fichas y oculta el cartón comprobador', async () => {
  const server = createServer();
  const invoke = (method, route, payload) => new Promise(resolve => {
    const request = Readable.from(payload ? [JSON.stringify(payload)] : []);
    request.method = method;
    request.url = route;
    const response = {
      writeHead(status) { this.status = status; },
      end(content) { resolve({ status: this.status, data: JSON.parse(content) }); },
    };
    server.emit('request', request, response);
  });
  const post = (route, payload) => invoke('POST', route, payload);
  try {
    const created = await post('/api/rooms', { name: 'Ana' });
    assert.equal(created.status, 201);
    const { code, token: hostToken } = created.data;
    const joined = await post(`/api/rooms/${code}/join`, { name: 'Luis' });
    const guestToken = joined.data.token;
    const started = await post(`/api/rooms/${code}/start`, { token: hostToken });
    assert.equal(started.status, 200);
    assert.equal(started.data.pots.center, 2);
    assert.equal(started.data.controlCards.length, 40);
    assert.equal((await post(`/api/rooms/${code}/draw`, { token: guestToken })).status, 400);
    const guest = await invoke('GET', `/api/rooms/${code}/state?token=${guestToken}`);
    assert.equal(guest.data.controlCards, null);
    assert.equal((await post(`/api/rooms/${code}/mark`, { token: guestToken, card: guest.data.board[12] })).status, 400);
    assert.equal((await post(`/api/rooms/${code}/claim`, { token: guestToken, pattern: 'center' })).status, 400);
    let drawState = started.data;
    while (!drawState.drawn.includes(guest.data.board[12])) drawState = (await post(`/api/rooms/${code}/draw`, { token: hostToken })).data;
    const marked = await post(`/api/rooms/${code}/mark`, { token: guestToken, card: guest.data.board[12] });
    assert.equal(marked.status, 200);
    assert.equal(marked.data.marked.includes(guest.data.board[12]), true);
    const prize = await post(`/api/rooms/${code}/claim`, { token: guestToken, pattern: 'center' });
    assert.equal(prize.status, 200);
    assert.equal(prize.data.winners.center.name, 'Luis');
    assert.equal(prize.data.winners.center.amount, 2);
    assert.equal(prize.data.phase, 'playing');
  } finally {
    server.close();
  }
});

test('la página se sirve desde la carpeta Public con la misma mayúscula que en GitHub', async () => {
  const server = createServer();
  const request = Readable.from([]);
  request.method = 'GET';
  request.url = '/';
  const response = await new Promise(resolve => {
    server.emit('request', request, {
      writeHead(status) { this.status = status; },
      end(content) { resolve({ status: this.status, html: String(content) }); },
    });
  });
  assert.equal(response.status, 200);
  assert.match(response.html, /POKINO/);
  server.close();
});


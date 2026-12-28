import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { board, deck, hasPattern, newRoom, startRound } from './game.js';
import { createServer } from './server.js';

test('each cartón contains 25 distinct cards from the shared deck', () => {
  const valid = new Set(deck());
  for (let i = 0; i < 20; i++) {
    const cards = board();
    assert.equal(cards.length, 25);
    assert.equal(new Set(cards).size, 25);
    assert.ok(cards.every(card => valid.has(card)));
  }
});

test('line, corners and full only count called cards', () => {
  const cards = deck().slice(0, 25);
  assert.equal(hasPattern(cards, cards.slice(0, 4), 'line'), false);
  assert.equal(hasPattern(cards, cards.slice(0, 5), 'line'), true);
  assert.equal(hasPattern(cards, [cards[0], cards[4], cards[20], cards[24]], 'corners'), true);
  assert.equal(hasPattern(cards, cards.slice(0, 24), 'full'), false);
  assert.equal(hasPattern(cards, cards, 'full'), true);
});

test('new rounds reset the deck, winners and boards', () => {
  const room = newRoom('Ana', 'ABCDEF');
  startRound(room);
  room.drawn.push(room.deck.pop());
  room.winners.line = 'Ana';
  startRound(room);
  assert.equal(room.phase, 'playing');
  assert.equal(room.drawn.length, 0);
  assert.equal(room.deck.length, 52);
  assert.deepEqual(room.winners, {});
  assert.equal(room.players[0].board.length, 25);
});

test('two players share a room, and only the host can draw', async () => {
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
    assert.equal(joined.status, 201);
    const guestToken = joined.data.token;
    assert.equal(joined.data.state.players.length, 2);

    const started = await post(`/api/rooms/${code}/start`, { token: hostToken });
    assert.equal(started.status, 200);
    assert.equal(started.data.board.length, 25);
    const denied = await post(`/api/rooms/${code}/draw`, { token: guestToken });
    assert.equal(denied.status, 400);
    const invalidClaim = await post(`/api/rooms/${code}/claim`, { token: guestToken, pattern: 'full' });
    assert.equal(invalidClaim.status, 400);

    const called = await post(`/api/rooms/${code}/draw`, { token: hostToken });
    assert.equal(called.status, 200);
    assert.equal(called.data.drawn.length, 1);
    const guest = await invoke('GET', `/api/rooms/${code}/state?token=${guestToken}`);
    assert.deepEqual(guest.data.drawn, called.data.drawn);
    assert.equal(guest.data.players.length, 2);
    assert.equal(guest.data.board.length, 25);
    assert.equal(guest.data.host, false);
    let drawState = called.data;
    while (!hasPattern(guest.data.board, drawState.drawn, 'line')) {
      drawState = (await post(`/api/rooms/${code}/draw`, { token: hostToken })).data;
    }
    const prize = await post(`/api/rooms/${code}/claim`, { token: guestToken, pattern: 'line' });
    assert.equal(prize.status, 200);
    assert.equal(prize.data.winners.line, 'Luis');
    const duplicate = await post(`/api/rooms/${code}/claim`, { token: hostToken, pattern: 'line' });
    assert.equal(duplicate.status, 400);
  } finally {
    server.close();
  };
});

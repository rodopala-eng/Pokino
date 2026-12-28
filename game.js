import { randomBytes, randomInt } from 'node:crypto';

export const SUITS = ['♠', '♥', '♦', '♣'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const PATTERNS = {
  line: 'Línea',
  corners: 'Cuatro esquinas',
  full: 'Cartón completo',
};

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function makeCode() {
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

export function makeToken() {
  return randomBytes(24).toString('hex');
}

export function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function deck() {
  return SUITS.flatMap(suit => RANKS.map(rank => `${rank}${suit}`));
}

export function board() {
  return shuffled(deck()).slice(0, 25);
}

export function newRoom(name, code) {
  const token = makeToken();
  const host = { token, name, board: null };
  return {
    code,
    hostToken: token,
    players: [host],
    phase: 'lobby',
    deck: [],
    drawn: [],
    winners: {},
    sinks: new Set(),
    touchedAt: Date.now(),
  };
}

export function startRound(room) {
  room.deck = shuffled(deck());
  room.drawn = [];
  room.winners = {};
  room.players.forEach(player => { player.board = board(); });
  room.phase = 'playing';
  room.touchedAt = Date.now();
}

export function drawCard(room) {
  if (room.phase !== 'playing') throw new Error('La partida no está en curso.');
  const card = room.deck.pop();
  if (!card) throw new Error('No quedan cartas.');
  room.drawn.push(card);
  room.touchedAt = Date.now();
  return card;
}

export function hasPattern(cards, drawnCards, pattern) {
  if (!Array.isArray(cards) || cards.length !== 25) return false;
  const called = new Set(drawnCards);
  const marked = index => called.has(cards[index]);
  if (pattern === 'corners') return [0, 4, 20, 24].every(marked);
  if (pattern === 'full') return cards.every(card => called.has(card));
  if (pattern === 'line') {
    const lines = [];
    for (let i = 0; i < 5; i++) {
      lines.push([0, 1, 2, 3, 4].map(j => i * 5 + j));
      lines.push([0, 1, 2, 3, 4].map(j => j * 5 + i));
    }
    lines.push([0, 6, 12, 18, 24], [4, 8, 12, 16, 20]);
    return lines.some(line => line.every(marked));
  }
  return false;
}

export function claim(room, player, pattern) {
  if (room.phase !== 'playing') throw new Error('La partida no está en curso.');
  if (!Object.hasOwn(PATTERNS, pattern)) throw new Error('Premio desconocido.');
  if (room.winners[pattern]) throw new Error('Ese premio ya tiene ganador.');
  if (!hasPattern(player.board, room.drawn, pattern)) {
    throw new Error('Aún no has completado ese premio.');
  }
  room.winners[pattern] = player.name;
  if (pattern === 'full') room.phase = 'finished';
  room.touchedAt = Date.now();
}

export function publicState(room, player) {
  return {
    code: room.code,
    phase: room.phase,
    host: player.token === room.hostToken,
    name: player.name,
    players: room.players.map(p => ({ name: p.name, host: p.token === room.hostToken })),
    board: player.board,
    drawn: room.drawn,
    remaining: room.deck.length,
    winners: room.winners,
    available: Object.keys(PATTERNS).filter(pattern =>
      !room.winners[pattern] && hasPattern(player.board, room.drawn, pattern)),
  };
}

import { randomBytes, randomInt } from 'node:crypto';

export const SUITS = ['O', 'P', 'E', 'B']; // Oros, Copas, Espadas, Bastos
export const RANKS = ['1', '2', '3', '4', '5', '6', '7', 'S', 'C', 'R']; // Sota, Caballo, Rey
export const PATTERNS = {
  center: 'Centro',
  corners: 'Esquinas',
  stamp: 'Estampa',
  poker: 'Póker',
  full: 'Full',
  pokino: 'Pokino',
};

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rows = Array.from({ length: 5 }, (_, row) => Array.from({ length: 5 }, (_, col) => row * 5 + col));
const columns = Array.from({ length: 5 }, (_, col) => Array.from({ length: 5 }, (_, row) => row * 5 + col));
const diagonals = [[0, 6, 12, 18, 24], [4, 8, 12, 16, 20]];
// Estampa provisional: bloque de 2 × 2 en cualquiera de las cuatro esquinas.
const stamps = [[0, 1, 5, 6], [3, 4, 8, 9], [15, 16, 20, 21], [18, 19, 23, 24]];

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
  const host = { token, name, board: null, marked: new Set() };
  return {
    code,
    hostToken: token,
    players: [host],
    phase: 'lobby',
    round: 0,
    finalRound: false,
    deck: [],
    drawn: [],
    winners: {},
    pots: Object.fromEntries(Object.keys(PATTERNS).map(key => [key, 0])),
    awards: [],
    sinks: new Set(),
    touchedAt: Date.now(),
  };
}

export function startRound(room, { finalRound = false } = {}) {
  if (room.phase === 'playing') throw new Error('La ronda ya está en curso.');
  room.round++;
  room.finalRound = Boolean(finalRound);
  room.deck = shuffled(deck());
  room.drawn = [];
  room.winners = {};
  room.players.forEach(player => { player.board = board(); player.marked = new Set(); });
  for (const prize of Object.keys(PATTERNS)) room.pots[prize] += room.players.length;
  room.phase = 'playing';
  room.touchedAt = Date.now();
}

export function drawCard(room) {
  if (room.phase !== 'playing') throw new Error('La ronda no está en curso.');
  const card = room.deck.pop();
  if (!card) throw new Error('No quedan cartas.');
  room.drawn.push(card);
  room.touchedAt = Date.now();
  return card;
}

export function markCard(room, player, card) {
  if (room.phase !== 'playing') throw new Error('La ronda no está en curso.');
  if (!player.board?.includes(card)) throw new Error('Esa carta no está en tu cartón.');
  if (!room.drawn.includes(card)) throw new Error('Esa carta aún no ha salido.');
  if (player.marked.has(card)) player.marked.delete(card);
  else player.marked.add(card);
  room.touchedAt = Date.now();
}

export function hasPattern(cards, markedCards, pattern, { excludeFullFromPokino = true } = {}) {
  if (!Array.isArray(cards) || cards.length !== 25) return false;
  const marked = new Set(markedCards);
  const complete = indices => indices.every(index => marked.has(cards[index]));
  if (pattern === 'center') return complete([12]);
  if (pattern === 'corners') return complete([0, 4, 20, 24]);
  if (pattern === 'stamp') return stamps.some(complete);
  if (pattern === 'poker') return complete(rows[0]);
  if (pattern === 'full') return complete(rows[1]);
  if (pattern === 'pokino') {
    const eligibleRows = excludeFullFromPokino ? rows.filter((_, index) => index !== 1) : rows;
    return [...eligibleRows, ...columns, ...diagonals].some(complete);
  }
  return false;
}

export function claim(room, player, pattern) {
  if (room.phase !== 'playing') throw new Error('La ronda no está en curso.');
  if (!Object.hasOwn(PATTERNS, pattern)) throw new Error('Premio desconocido.');
  if (room.winners[pattern]) throw new Error('Ese vaso ya tiene ganador en esta ronda.');
  if (pattern === 'pokino' && room.finalRound && Object.keys(PATTERNS).some(key => key !== 'pokino' && !room.winners[key])) {
    throw new Error('En la última ronda deben reclamarse los otros cinco premios antes de Pokino.');
  }
  if (!hasPattern(player.board, player.marked, pattern)) throw new Error('Aún no has tapado las cartas de ese premio.');
  const award = { round: room.round, pattern, name: player.name, amount: room.pots[pattern] };
  room.winners[pattern] = award;
  room.awards.push(award);
  room.pots[pattern] = 0;
  if (pattern === 'pokino') {
    room.phase = 'finished';
    const current = room.players.findIndex(member => member.token === room.hostToken);
    room.hostToken = room.players[(current + 1) % room.players.length].token;
  }
  room.touchedAt = Date.now();
  return award;
}

export function publicState(room, player) {
  return {
    code: room.code,
    phase: room.phase,
    round: room.round,
    finalRound: room.finalRound,
    host: player.token === room.hostToken,
    name: player.name,
    players: room.players.map(p => ({ name: p.name, host: p.token === room.hostToken })),
    board: player.board,
    marked: [...player.marked],
    drawn: room.drawn,
    remaining: room.deck.length,
    winners: room.winners,
    pots: room.pots,
    awards: room.awards,
    controlCards: player.token === room.hostToken ? deck() : null,
    available: Object.keys(PATTERNS).filter(pattern =>
      !room.winners[pattern] && hasPattern(player.board, player.marked, pattern) &&
      (pattern !== 'pokino' || !room.finalRound || Object.keys(PATTERNS).every(key => key === 'pokino' || room.winners[key]))),
  };
}

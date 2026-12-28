const app = document.querySelector('#app');
const toast = document.querySelector('#toast');
const SESSION_KEY = 'pokino-session-v2';
const SUITS = {
  O: { symbol: '🪙', name: 'oros' },
  P: { symbol: '🏆', name: 'copas' },
  E: { symbol: '⚔️', name: 'espadas' },
  B: { symbol: '🪵', name: 'bastos' },
};
const RANK_NAMES = { S: 'sota', C: 'caballo', R: 'rey' };
const PRIZES = {
  center: ['Centro', 'Carta central'],
  corners: ['Esquinas', 'Las cuatro esquinas'],
  stamp: ['Estampa', 'Bloque 2 × 2 en una esquina'],
  poker: ['Póker', 'Primera fila'],
  full: ['Full', 'Segunda fila'],
  pokino: ['Pokino', 'Línea de cinco, salvo la fila de Full'],
};
let session = null;
let state = null;
let stream = null;
let tab = 'create';
let busy = false;
let finalRoundSelection = false;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove('show'), 4200);
}

function parts(code) {
  const rank = code.slice(0, -1);
  const suit = SUITS[code.at(-1)];
  return { rank, rankName: RANK_NAMES[rank] || rank, symbol: suit.symbol, suitName: suit.name };
}

function cardLabel(code) {
  const card = parts(code);
  return `${card.rankName} de ${card.suitName}`;
}

async function request(path, data) {
  const response = await fetch(path, {
    method: data ? 'POST' : 'GET',
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
    cache: 'no-store',
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'No se pudo conectar.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function roomUrl(action) { return `/api/rooms/${session.code}/${action}`; }

function saveSession(result) {
  session = { code: result.code, token: result.token };
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  state = result.state;
  render();
  connect();
}

function connect() {
  stream?.close();
  if (!session) return;
  stream = new EventSource(`${roomUrl('events')}?token=${encodeURIComponent(session.token)}`);
  stream.onmessage = event => {
    const next = JSON.parse(event.data);
    if (state && next.awards.length > state.awards.length) {
      const award = next.awards.at(-1);
      notify(`${award.name} gana ${PRIZES[award.pattern][0]}: ${award.amount} fichas`);
    }
    state = next;
    render();
  };
  stream.onerror = () => {};
}

async function action(name, extra = {}) {
  if (busy) return;
  busy = true;
  try {
    if (name === 'leave') {
      await request(roomUrl('leave'), { token: session.token });
      stream?.close();
      session = null;
      state = null;
      localStorage.removeItem(SESSION_KEY);
      render();
      return;
    }
    state = await request(roomUrl(name), { token: session.token, ...extra });
    render();
  } catch (error) { notify(error.message); }
  finally { busy = false; }
}

function welcome() {
  app.innerHTML = `<div class="welcome">
    <div class="hero-mark" aria-hidden="true">🪙</div>
    <div class="eyebrow">POKINO CON BARAJA ESPAÑOLA</div>
    <h1>Una partida.<br><em>Seis premios.</em></h1>
    <p>Crea una sala, comparte el código y jugad desde cualquier móvil. Cada persona recibe un cartón de 25 cartas.</p>
    <div class="panel">
      <div class="tabs" role="tablist">
        <button class="tab ${tab === 'create' ? 'active' : ''}" data-tab="create" type="button">Crear partida</button>
        <button class="tab ${tab === 'join' ? 'active' : ''}" data-tab="join" type="button">Unirse con código</button>
      </div>
      <form id="entry-form">
        <div class="field"><label for="player-name">Tu nombre</label><input id="player-name" name="name" maxlength="24" minlength="2" required autocomplete="name" placeholder="¿Cómo te llamas?"></div>
        ${tab === 'join' ? '<div class="field"><label for="room-input">Código de la sala</label><input id="room-input" name="code" maxlength="6" minlength="6" required autocomplete="off" autocapitalize="characters" placeholder="Ej. K7M9QP" style="text-transform:uppercase;letter-spacing:.12em"></div>' : ''}
        <button class="primary full-width" type="submit">${tab === 'create' ? 'Crear sala →' : 'Entrar a la partida →'}</button>
      </form>
      <div class="hint">40 cartas españolas · Hasta 12 jugadores por sala</div>
    </div>
  </div>`;
}

function roomHeading(title, subtitle) {
  return `<div class="game-header"><div><div class="eyebrow">${subtitle}</div><h1>${title}</h1></div>
    <div class="room-code"><div><small>Código de sala</small><strong>${escapeHtml(state.code)}</strong></div><button class="copy" data-action="copy" type="button">Copiar</button></div></div>`;
}

function players() {
  return `<ul class="players">${state.players.map(player => `<li><span><span class="avatar">${escapeHtml(player.name.slice(0, 1).toUpperCase())}</span>${escapeHtml(player.name)}${player.name === state.name ? ' <small>(tú)</small>' : ''}</span>${player.host ? '<span class="badge">CANTA</span>' : ''}</li>`).join('')}</ul>`;
}

function finalRoundOption() {
  return `<label class="final-option"><input id="final-round" type="checkbox" ${finalRoundSelection ? 'checked' : ''}><span>Última ronda: reclamar los otros cinco premios antes de Pokino</span></label>`;
}

function cupHtml(key, claimable = false) {
  const [label, description] = PRIZES[key];
  const winner = state.winners[key];
  return `<div class="cup ${winner ? 'won' : ''}">
    <div class="cup-top"><span class="cup-icon">${key === 'pokino' ? '🏆' : '●'}</span><div><strong>${label}</strong><small>${description}</small></div></div>
    <div class="cup-bottom"><span>${winner ? `Ganó ${escapeHtml(winner.name)} · ${winner.amount} fichas` : `${state.pots[key]} fichas en el vaso`}</span>
    ${claimable ? `<button class="claim ${state.available.includes(key) ? 'ready' : ''}" data-claim="${key}" ${state.phase !== 'playing' || winner || !state.available.includes(key) ? 'disabled' : ''}>${winner ? 'Cobrado' : 'Cantar'}</button>` : ''}</div>
  </div>`;
}

function cups(claimable = false) {
  return `<div class="cups">${Object.keys(PRIZES).map(key => cupHtml(key, claimable)).join('')}</div>`;
}

function lobby() {
  app.innerHTML = `<div class="game">${roomHeading('Sala de espera', 'PREPARADOS PARA JUGAR')}
    <div class="panel lobby-card"><div class="section">
      <div class="eyebrow">INVITA A TUS AMIGOS</div>
      <p class="lobby-invite">Comparte el código <strong>${escapeHtml(state.code)}</strong>. Cada persona entra desde su móvil y recibe un cartón al empezar la ronda.</p>
      <div class="section-head"><div><h2>Jugadores en la sala</h2><span class="muted">${state.players.length} de 12 · Quien lleva «CANTA» levanta las cartas</span></div></div>
      ${players()}
      <div class="lobby-actions">${state.host ? `${finalRoundOption()}<button class="primary" data-action="start">Empezar ronda →</button>` : '<span class="muted">Esperando a quien canta...</span>'}<button class="ghost" data-action="share">Compartir invitación</button></div>
      <p class="rules">Baraja española de 40 cartas. Al empezar, cada jugador aporta una ficha a cada uno de los seis vasos. Los premios no reclamados se acumulan para la ronda siguiente.</p>
      <h2 class="cups-title">Los seis vasos</h2>${cups()}
      <button class="leave" data-action="leave">Salir de la sala</button>
    </div></div></div>`;
}

function cardHtml(code, drawn, marked) {
  const card = parts(code);
  return `<button class="card ${drawn ? 'drawn' : ''} ${marked ? 'marked' : ''}" data-mark="${escapeHtml(code)}" aria-label="${cardLabel(code)}${marked ? ', tapada' : ''}" aria-pressed="${marked}" ${state.phase !== 'playing' || !drawn ? 'disabled' : ''}>
    <span class="corner">${escapeHtml(card.rank)}<br>${card.symbol}</span><span class="suit">${card.symbol}</span><span class="suit-name">${card.suitName}</span><span class="corner bottom">${escapeHtml(card.rank)}<br>${card.symbol}</span></button>`;
}

function controlBoard() {
  if (!state.host || !state.controlCards) return '';
  const drawn = new Set(state.drawn);
  const rows = Object.entries(SUITS).map(([suit, value]) => `<div class="control-row"><strong>${value.symbol} ${value.name}</strong><div>${state.controlCards.filter(card => card.endsWith(suit)).map(card => `<span class="control-card ${drawn.has(card) ? 'called' : ''}" aria-label="${cardLabel(card)}${drawn.has(card) ? ', cantada' : ''}">${escapeHtml(card.slice(0, -1))}</span>`).join('')}</div></div>`).join('');
  return `<div class="panel section control-panel"><h2>Cartón comprobador</h2><p class="muted">Las cartas resaltadas ya se han cantado. El servidor comprueba cada premio.</p>${rows}</div>`;
}

function game() {
  const drawn = new Set(state.drawn);
  const marked = new Set(state.marked);
  const current = state.drawn.at(-1);
  const currentCard = current ? parts(current) : null;
  const title = state.phase === 'finished' ? 'Ronda terminada' : 'Tu cartón';
  const lastAward = state.awards.at(-1);
  app.innerHTML = `<div class="game">${roomHeading(title, `RONDA ${state.round} · ${state.phase === 'finished' ? 'SIGUIENTE TURNO' : 'PARTIDA EN CURSO'}`)}
    <div class="layout"><div class="panel section">
      <div class="section-head"><div><h2>Cartón de ${escapeHtml(state.name)}</h2><span class="muted">Toca las cartas cantadas para poner o quitar una ficha.</span></div><span class="badge">5 × 5</span></div>
      ${state.board ? `<div class="board">${state.board.map(card => cardHtml(card, drawn.has(card), marked.has(card))).join('')}</div>` : '<div class="empty-board">Entraste entre rondas. Recibirás tu cartón al comenzar la siguiente.</div>'}
      <div class="muted" style="margin-top:13px">${marked.size} cartas tapadas. Puedes cantar un premio cuando su botón se ilumine.</div>
      ${lastAward?.round === state.round ? `<div class="notice">🏆 ${escapeHtml(lastAward.name)} ganó ${PRIZES[lastAward.pattern][0]} y se lleva ${lastAward.amount} fichas.</div>` : ''}
    </div><div class="sidebar">
      <div class="panel section"><div class="section-head"><div><h2>Última carta</h2><span class="muted">${state.drawn.length} cantadas · ${state.remaining} restantes</span></div></div>
        <div class="draw-hero"><div><div class="eyebrow">CARTA CANTADA</div><strong>${current ? `${currentCard.rankName} de ${currentCard.suitName}` : 'Todavía ninguna'}</strong></div><div class="big-card ${current ? '' : 'empty'}">${current ? `<span>${currentCard.symbol}</span><small>${currentCard.rank}</small>` : '?'}</div></div>
        ${state.host && state.phase === 'playing' && state.remaining > 0 ? '<button class="primary draw-action" data-action="draw">Cantar otra carta →</button>' : ''}
        ${state.host && state.phase === 'finished' ? `${finalRoundOption()}<button class="primary draw-action" data-action="start">Empezar siguiente ronda →</button>` : ''}
        ${!state.host && state.phase === 'playing' ? '<div class="muted">Quien lleva «CANTA» levanta las cartas para todos.</div>' : ''}
        ${state.phase === 'finished' ? '<div class="muted">El turno de cantar ha pasado a la siguiente persona.</div>' : ''}
        <div class="recent">${state.drawn.length ? state.drawn.slice(-10).reverse().map(card => `<span class="chip">${parts(card).symbol} ${escapeHtml(card.slice(0, -1))}</span>`).join('') : '<span class="chips-empty">Aquí aparecerán las cartas cantadas.</span>'}</div>
      </div>
      <div class="panel section prizes-panel"><h2>Seis vasos y premios</h2><p class="muted">Una ficha por jugador en cada vaso al empezar cada ronda.</p>${cups(true)}</div>
      ${controlBoard()}
      <div class="panel section players-panel"><h2>En esta sala</h2>${players()}<button class="leave" data-action="leave">Salir de la sala</button></div>
    </div></div></div>`;
}

function render() {
  if (session && !state) {
    app.innerHTML = '<div class="welcome"><div class="hero-mark" aria-hidden="true">🪙</div><h1>Sin conexión</h1><p>Tu partida sigue guardada en este móvil. Vuelve a intentarlo cuando tengas internet.</p><button class="primary" data-action="retry">Reintentar conexión</button></div>';
  } else if (!state) welcome();
  else if (state.phase === 'lobby') lobby();
  else game();
}

app.addEventListener('change', event => {
  if (event.target.id === 'final-round') finalRoundSelection = event.target.checked;
});

app.addEventListener('click', async event => {
  const tabButton = event.target.closest('[data-tab]');
  if (tabButton) { tab = tabButton.dataset.tab; render(); return; }
  const markButton = event.target.closest('[data-mark]');
  if (markButton) { await action('mark', { card: markButton.dataset.mark }); return; }
  const claimButton = event.target.closest('[data-claim]');
  if (claimButton) { await action('claim', { pattern: claimButton.dataset.claim }); return; }
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const command = button.dataset.action;
  if (command === 'retry') { await restore(); return; }
  if (command === 'copy' || command === 'share') {
    const invite = `${location.origin}/?sala=${state.code}`;
    try {
      if (command === 'share' && navigator.share) await navigator.share({ title: 'Juega al Pokino conmigo', text: `Código de sala: ${state.code}`, url: invite });
      else { await navigator.clipboard.writeText(command === 'copy' ? state.code : invite); notify(command === 'copy' ? 'Código copiado.' : 'Enlace copiado.'); }
    } catch (error) { if (error.name !== 'AbortError') notify('No se pudo compartir el enlace.'); }
    return;
  }
  if (command === 'leave' && !confirm('¿Quieres salir de esta sala?')) return;
  await action(command, command === 'start' ? { finalRound: finalRoundSelection } : {});
  if (command === 'start') finalRoundSelection = false;
});

app.addEventListener('submit', async event => {
  if (event.target.id !== 'entry-form') return;
  event.preventDefault();
  if (busy) return;
  const data = new FormData(event.target);
  busy = true;
  try {
    const result = tab === 'create'
      ? await request('/api/rooms', { name: data.get('name') })
      : await request(`/api/rooms/${String(data.get('code')).trim().toUpperCase()}/join`, { name: data.get('name') });
    saveSession(result);
  } catch (error) { notify(error.message); }
  finally { busy = false; }
});

async function restore() {
  const saved = localStorage.getItem(SESSION_KEY);
  if (saved) {
    try {
      session = JSON.parse(saved);
      state = await request(`${roomUrl('state')}?token=${encodeURIComponent(session.token)}`);
      connect();
    } catch (error) {
      if (error.status === 400) {
        session = null;
        localStorage.removeItem(SESSION_KEY);
      }
    }
  }
  if (!session) {
    const invite = new URL(location.href).searchParams.get('sala');
    if (invite && /^[a-z0-9]{6}$/i.test(invite)) tab = 'join';
  }
  render();
  if (!session) {
    const invite = new URL(location.href).searchParams.get('sala');
    if (invite && /^[a-z0-9]{6}$/i.test(invite)) document.querySelector('#room-input').value = invite.toUpperCase();
  }
}

restore();
window.addEventListener('online', () => { if (session && !state) restore(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

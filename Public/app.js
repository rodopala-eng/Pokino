const app = document.querySelector('#app');
const toast = document.querySelector('#toast');
const SESSION_KEY = 'pokino-session-v1';
let session = null;
let state = null;
let stream = null;
let tab = 'create';
let busy = false;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function notify(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => toast.classList.remove('show'), 4200);
}

async function request(path, data) {
  const response = await fetch(path, {
    method: data ? 'POST' : 'GET',
    headers: data ? { 'Content-Type': 'application/json' } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || 'No se pudo conectar.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function roomUrl(action) {
  return `/api/rooms/${session.code}/${action}`;
}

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
    state = JSON.parse(event.data);
    render();
  };
  stream.onerror = () => {
    // EventSource retries automatically; the visible state remains usable meanwhile.
  };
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
    <div class="hero-mark" aria-hidden="true">♠</div>
    <div class="eyebrow">EL JUEGO DE CARTAS EN TU MÓVIL</div>
    <h1>Una partida.<br><em>Todos juntos.</em></h1>
    <p>Crea una sala, comparte el código con tus amigos y jugad al Pokino desde cualquier móvil.</p>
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
      <div class="hint">Sin registro · Hasta 12 jugadores por sala</div>
    </div>
  </div>`;
}

function roomHeading(title, subtitle) {
  return `<div class="game-header"><div><div class="eyebrow">${subtitle}</div><h1>${title}</h1></div>
    <div class="room-code"><div><small>Código de sala</small><strong>${escapeHtml(state.code)}</strong></div><button class="copy" data-action="copy" type="button">Copiar</button></div></div>`;
}

function players() {
  return `<ul class="players">${state.players.map(player => `<li><span><span class="avatar">${escapeHtml(player.name.slice(0, 1).toUpperCase())}</span>${escapeHtml(player.name)}${player.name === state.name ? ' <small>(tú)</small>' : ''}</span>${player.host ? '<span class="badge">ANFITRIÓN</span>' : ''}</li>`).join('')}</ul>`;
}

function lobby() {
  app.innerHTML = `<div class="game">${roomHeading('Sala de espera', 'PREPARADOS PARA JUGAR')}
    <div class="panel lobby-card"><div class="section">
      <div class="eyebrow">INVITA A TUS AMIGOS</div>
      <p class="lobby-invite">Comparte el código <strong>${escapeHtml(state.code)}</strong>. Cada persona entra desde su móvil y recibe su propio cartón cuando empieza la partida.</p>
      <div class="section-head"><div><h2>Jugadores en la sala</h2><span class="muted">${state.players.length} de 12</span></div></div>
      ${players()}
      <div class="lobby-actions">${state.host ? '<button class="primary" data-action="start">Empezar partida →</button>' : '<span class="muted">Esperando a que el anfitrión empiece...</span>'}<button class="ghost" data-action="share">Compartir invitación</button></div>
      <p class="rules">Se canta una baraja de 52 cartas. Gana el primer jugador que reclame una línea, las cuatro esquinas o el cartón completo. Las líneas pueden ser horizontales, verticales o diagonales.</p>
      <button class="leave" data-action="leave">Salir de la sala</button>
    </div></div></div>`;
}

function cardHtml(card, marked) {
  const rank = card.slice(0, -1);
  const suit = card.slice(-1);
  return `<div class="card ${suit === '♥' || suit === '♦' ? 'red' : ''} ${marked ? 'marked' : ''}" aria-label="${escapeHtml(card)}${marked ? ', cantada' : ''}">
    <span class="corner">${escapeHtml(rank)}<br>${escapeHtml(suit)}</span><span class="suit">${escapeHtml(suit)}</span><span class="corner bottom">${escapeHtml(rank)}<br>${escapeHtml(suit)}</span></div>`;
}

function game() {
  const drawn = new Set(state.drawn);
  const current = state.drawn.at(-1);
  const currentRed = current && /[♥♦]$/.test(current);
  const labels = { line: 'Línea', corners: '4 esquinas', full: 'Cartón' };
  const title = state.phase === 'finished' ? 'Partida terminada' : 'Tu cartón';
  app.innerHTML = `<div class="game">${roomHeading(title, state.phase === 'finished' ? '¡TENEMOS GANADOR!' : 'PARTIDA EN CURSO')}
    <div class="layout"><div class="panel section">
      <div class="section-head"><div><h2>Cartón de ${escapeHtml(state.name)}</h2><span class="muted">Las cartas cantadas se marcan solas.</span></div><span class="badge">5 × 5</span></div>
      <div class="board">${state.board.map(card => cardHtml(card, drawn.has(card))).join('')}</div>
      <div class="claim-buttons">${Object.entries(labels).map(([key, label]) => `<button data-claim="${key}" class="${state.available.includes(key) ? 'ready' : ''}" ${state.phase !== 'playing' || state.winners[key] ? 'disabled' : ''}>${state.winners[key] ? '✓ ' : ''}${label}</button>`).join('')}</div>
      <div class="muted" style="margin-top:13px">Toca un premio cuando lo completes. El servidor comprobará tu cartón.</div>
    </div><div class="sidebar">
      <div class="panel section"><div class="section-head"><div><h2>Última carta</h2><span class="muted">${state.drawn.length} cantadas · ${state.remaining} restantes</span></div></div>
        <div class="draw-hero"><div><div class="eyebrow">CARTA CANTADA</div><strong>${current ? '¡Busca en tu cartón!' : 'Todavía ninguna'}</strong></div><div class="big-card ${currentRed ? 'red' : ''} ${current ? '' : 'empty'}">${current ? escapeHtml(current) : '?'}</div></div>
        ${state.host && state.phase === 'playing' && state.remaining > 0 ? '<button class="primary draw-action" data-action="draw">Cantar otra carta →</button>' : ''}
        ${(state.phase === 'finished' || state.remaining === 0) && state.host ? '<button class="primary draw-action" data-action="start">Jugar otra ronda →</button>' : ''}
        ${!state.host && state.phase === 'playing' ? '<div class="muted">El anfitrión canta las cartas para todos.</div>' : ''}
        <div class="recent">${state.drawn.length ? state.drawn.slice(-10).reverse().map(card => `<span class="chip ${/[♥♦]$/.test(card) ? 'red' : ''}">${escapeHtml(card)}</span>`).join('') : '<span class="chips-empty">Aquí aparecerán las cartas cantadas.</span>'}</div>
      </div>
      <div class="panel section" style="margin-top:20px"><h2>Premios</h2><div class="prizes">${Object.entries(labels).map(([key, label]) => `<div class="prize"><span>${label}</span>${state.winners[key] ? `<strong>${escapeHtml(state.winners[key])}</strong>` : '<small>Disponible</small>'}</div>`).join('')}</div>
        ${state.phase === 'finished' ? `<div class="notice">🏆 ${escapeHtml(state.winners.full)} ha completado el cartón.</div>` : ''}
      </div>
      <div class="panel section" style="margin-top:20px"><h2>En esta sala</h2>${players()}<button class="leave" data-action="leave">Salir de la sala</button></div>
    </div></div></div>`;
}

function render() {
  if (session && !state) {
    app.innerHTML = '<div class="welcome"><div class="hero-mark" aria-hidden="true">♠</div><h1>Sin conexión</h1><p>Tu partida sigue guardada en este móvil. Vuelve a intentarlo cuando tengas internet.</p><button class="primary" data-action="retry">Reintentar conexión</button></div>';
  } else if (!state) welcome();
  else if (state.phase === 'lobby') lobby();
  else game();
}

app.addEventListener('click', async event => {
  const tabButton = event.target.closest('[data-tab]');
  if (tabButton) { tab = tabButton.dataset.tab; render(); return; }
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
  await action(command);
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

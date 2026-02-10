const $ = (id) => document.getElementById(id);

const state = {
  startDate: '',
  endDate: '',
  totalWork: 100,
  entries: [],
};

const session = {
  profileId: '',
  profileKey: '',
};

const config = {
  baseUrl: '',
};

const els = {
  startDate: $('startDate'),
  endDate: $('endDate'),
  totalWork: $('totalWork'),
  entryDate: $('entryDate'),
  entryRemaining: $('entryRemaining'),
  addEntry: $('addEntry'),
  clearAll: $('clearAll'),
  entries: $('entries'),
  statusValue: $('statusValue'),
  statusMeta: $('statusMeta'),
  statusCard: $('statusCard'),
  canvas: $('chart'),
  trelloTotalPoints: $('trelloTotalPoints'),
  trelloRemainingPoints: $('trelloRemainingPoints'),
  trelloVelocity: $('trelloVelocity'),
  trelloRemainingDays: $('trelloRemainingDays'),
  trelloRemainingList: $('trelloRemainingList'),
  backendBaseUrl: $('backendBaseUrl'),
  trelloApiKey: $('trelloApiKey'),
  trelloToken: $('trelloToken'),
  trelloBoardId: $('trelloBoardId'),
  trelloDoneList: $('trelloDoneList'),
  trelloConnect: $('trelloConnect'),
  trelloDisconnect: $('trelloDisconnect'),
  trelloConnectForm: $('trelloConnectForm'),
  trelloStatus: $('trelloStatus'),
  trelloSection: $('trelloSection'),
  trelloCardsSection: $('trelloCardsSection'),
};

const STORAGE_KEY = 'burndownData';
const SESSION_KEY = 'trelloSession';
const CONFIG_KEY = 'appConfig';

function todayISO() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

function addDays(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    const data = JSON.parse(raw);
    Object.assign(state, data);
  } else {
    const today = todayISO();
    state.startDate = addDays(today, -7);
    state.endDate = addDays(today, 7);
    state.totalWork = 100;
    state.entries = [{ date: today, remaining: 85 }];
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function loadSession() {
  const raw = localStorage.getItem(SESSION_KEY);
  if (!raw) return;
  const data = JSON.parse(raw);
  session.profileId = data.profileId || '';
  session.profileKey = data.profileKey || '';
}

function saveSession() {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function loadConfig() {
  const raw = localStorage.getItem(CONFIG_KEY);
  if (!raw) return;
  const data = JSON.parse(raw);
  config.baseUrl = data.baseUrl || '';
}

function saveConfig() {
  localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
}

function applyConfigToInputs() {
  els.backendBaseUrl.value = config.baseUrl;
}

function clearSession() {
  session.profileId = '';
  session.profileKey = '';
  localStorage.removeItem(SESSION_KEY);
}

function setInputs() {
  els.startDate.value = state.startDate;
  els.endDate.value = state.endDate;
  els.totalWork.value = state.totalWork;
  els.entryDate.value = todayISO();
  els.entryRemaining.value = '';
}

function parseEntries() {
  return state.entries
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));
}

function formatDate(iso) {
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
}

function renderEntries() {
  const items = parseEntries();
  if (items.length === 0) {
    els.entries.innerHTML = '<div class="hint">Aucun point pour l\'instant.</div>';
    return;
  }

  els.entries.innerHTML = items
    .map((e, i) => {
      return `
        <div class="entry">
          <span>${formatDate(e.date)} - ${e.remaining} pts</span>
          <button data-index="${i}">Supprimer</button>
        </div>
      `;
    })
    .join('');

  els.entries.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const index = Number(btn.dataset.index);
      const sorted = parseEntries();
      const target = sorted[index];
      state.entries = state.entries.filter((e) => e !== target);
      saveState();
      updateAll();
    });
  });
}

function daysBetween(start, end) {
  const s = new Date(start + 'T00:00:00');
  const e = new Date(end + 'T00:00:00');
  return Math.max(0, Math.round((e - s) / 86400000));
}

function idealRemaining(total, start, end, date) {
  const totalDays = Math.max(1, daysBetween(start, end));
  const elapsed = Math.min(totalDays, Math.max(0, daysBetween(start, date)));
  const remaining = total * (1 - elapsed / totalDays);
  return Math.max(0, remaining);
}

function updateStatus() {
  const today = todayISO();
  const entries = parseEntries();
  const latest = entries.length ? entries[entries.length - 1].remaining : state.totalWork;
  const expected = idealRemaining(state.totalWork, state.startDate, state.endDate, today);
  const delta = latest - expected;
  const tolerance = state.totalWork * 0.05;

  let label = 'Sur la bonne voie';
  let meta = `Attendu aujourd\'hui: ${expected.toFixed(1)} pts`;
  let color = 'var(--accent)';

  if (delta > tolerance) {
    label = 'En retard';
    meta = `Il reste ${latest} pts (attendu ${expected.toFixed(1)} pts)`;
    color = 'var(--accent-2)';
  } else if (delta < -tolerance) {
    label = 'En avance';
    meta = `Il reste ${latest} pts (attendu ${expected.toFixed(1)} pts)`;
    color = '#2a7a4b';
  }

  els.statusValue.textContent = label;
  els.statusMeta.textContent = meta;
  els.statusCard.style.borderColor = color;
}

function fitCanvas(canvas, width, height) {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return ctx;
}

function drawChart() {
  const wrap = els.canvas.parentElement;
  const rect = wrap.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const ctx = fitCanvas(els.canvas, width, height);

  ctx.clearRect(0, 0, width, height);

  const padding = { left: 46, right: 18, top: 16, bottom: 30 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;

  const start = state.startDate;
  const end = state.endDate;
  const totalDays = Math.max(1, daysBetween(start, end));

  const xForDay = (d) => padding.left + (d / totalDays) * plotW;
  const yForRemaining = (r) => padding.top + (1 - r / state.totalWork) * plotH;

  ctx.strokeStyle = '#e6dccf';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padding.left, padding.top);
  ctx.lineTo(padding.left, padding.top + plotH);
  ctx.lineTo(padding.left + plotW, padding.top + plotH);
  ctx.stroke();

  ctx.fillStyle = '#6a5f53';
  ctx.font = '12px "Palatino Linotype", serif';
  ctx.fillText(`${state.totalWork} pts`, 6, padding.top + 10);
  ctx.fillText('0', 16, padding.top + plotH + 4);

  ctx.strokeStyle = '#2f6f7e';
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(xForDay(0), yForRemaining(state.totalWork));
  ctx.lineTo(xForDay(totalDays), yForRemaining(0));
  ctx.stroke();
  ctx.setLineDash([]);

  const entries = parseEntries();
  if (entries.length > 0) {
    ctx.strokeStyle = '#d35d2d';
    ctx.lineWidth = 2.5;
    ctx.beginPath();

    entries.forEach((e, i) => {
      const d = daysBetween(start, e.date);
      const x = xForDay(Math.min(totalDays, Math.max(0, d)));
      const y = yForRemaining(e.remaining);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });

    ctx.stroke();

    ctx.fillStyle = '#d35d2d';
    entries.forEach((e) => {
      const d = daysBetween(start, e.date);
      const x = xForDay(Math.min(totalDays, Math.max(0, d)));
      const y = yForRemaining(e.remaining);
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const today = todayISO();
  const todayOffset = daysBetween(start, today);
  if (todayOffset >= 0 && todayOffset <= totalDays) {
    ctx.strokeStyle = 'rgba(31, 27, 22, 0.3)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xForDay(todayOffset), padding.top);
    ctx.lineTo(xForDay(todayOffset), padding.top + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function updateAll() {
  state.startDate = els.startDate.value;
  state.endDate = els.endDate.value;
  state.totalWork = Number(els.totalWork.value || 0);
  saveState();
  renderEntries();
  updateStatus();
  drawChart();
}

function addEntry() {
  const date = els.entryDate.value;
  const remaining = Number(els.entryRemaining.value);

  if (!date || Number.isNaN(remaining)) return;

  state.entries.push({ date, remaining });
  saveState();
  els.entryRemaining.value = '';
  updateAll();
}

function clearAll() {
  if (!confirm('Effacer tout l\'historique ?')) return;
  state.entries = [];
  saveState();
  updateAll();
}

function renderTrelloCards(cards) {
  const remaining = cards.filter((c) => !c.done);
  if (remaining.length === 0) {
    els.trelloRemainingList.innerHTML = '<div class="hint">Aucune carte restante.</div>';
    return;
  }

  els.trelloRemainingList.innerHTML = remaining
    .map((c) => {
      const title = c.title || c.name || 'Sans titre';
      return `
        <div class="card-item">
          <strong>${c.points} pts</strong>
          <span>${title}</span>
        </div>
      `;
    })
    .join('');
}

function updateMetrics(data) {
  const total = Number(data.totalPoints || 0);
  const remaining = Number(data.remainingPoints || 0);
  const done = Number(data.donePoints || 0);

  const today = todayISO();
  const start = state.startDate || today;
  const elapsedDays = Math.max(1, daysBetween(start, today));
  const velocity = done / elapsedDays;
  const remainingDays = velocity > 0 ? remaining / velocity : Infinity;

  els.trelloTotalPoints.textContent = total.toFixed(0);
  els.trelloRemainingPoints.textContent = remaining.toFixed(0);
  els.trelloVelocity.textContent = velocity.toFixed(2);
  els.trelloRemainingDays.textContent = Number.isFinite(remainingDays)
    ? remainingDays.toFixed(1)
    : 'n/a';
}

function setTrelloVisible(visible) {
  const method = visible ? 'remove' : 'add';
  els.trelloSection.classList[method]('trello-hidden');
  els.trelloCardsSection.classList[method]('trello-hidden');
}

function setConnectFormVisible(visible) {
  const method = visible ? 'remove' : 'add';
  els.trelloConnectForm.classList[method]('trello-hidden');
}

function trelloHeaders() {
  const headers = {};
  if (session.profileKey) {
    headers.Authorization = `Bearer ${session.profileKey}`;
  }
  return headers;
}

async function trelloHealthCheck() {
  if (!config.baseUrl) {
    return { ok: false, error: 'Backend URL manquante' };
  }
  if (!session.profileId || !session.profileKey) {
    return { ok: false, error: 'Non connecte' };
  }
  try {
    const res = await fetch(
      `${config.baseUrl}/api/health?profileId=${encodeURIComponent(session.profileId)}`,
      { headers: trelloHeaders() }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.error || 'Erreur connexion' };
    return { ok: true, board: data.board || '' };
  } catch (err) {
    return { ok: false, error: err.message || 'Erreur connexion' };
  }
}

async function syncFromTrello() {
  const health = await trelloHealthCheck();
  if (!health.ok) {
    els.trelloStatus.textContent = `Non connecte: ${health.error}`;
    setTrelloVisible(false);
    return;
  }

  els.trelloStatus.textContent = health.board
    ? `Connecte a: ${health.board}`
    : 'Connecte';

  try {
    const res = await fetch(
      `${config.baseUrl}/api/trello?profileId=${encodeURIComponent(session.profileId)}`,
      { headers: trelloHeaders() }
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      els.trelloStatus.textContent = err.error || 'Erreur Trello';
      setTrelloVisible(false);
      return;
    }

    const data = await res.json();
    if (!Number.isFinite(data.totalPoints) || !Number.isFinite(data.remainingPoints)) {
      els.trelloStatus.textContent = 'Reponse Trello invalide';
      setTrelloVisible(false);
      return;
    }

    state.totalWork = data.totalPoints;

    if (Array.isArray(data.entries) && data.entries.length > 0) {
      state.entries = data.entries;
      if (!state.startDate) {
        state.startDate = data.entries[0].date;
      }
    }

    if (!state.endDate && state.startDate) {
      state.endDate = addDays(state.startDate, 14);
    }

    saveState();
    setInputs();
    updateAll();

    if (Array.isArray(data.cards)) {
      renderTrelloCards(data.cards);
    }
    updateMetrics(data);
    setTrelloVisible(true);
  } catch (err) {
    els.trelloStatus.textContent = err.message || 'Erreur Trello';
    setTrelloVisible(false);
  }
}

async function connectProfile() {
  config.baseUrl = els.backendBaseUrl.value.trim();
  saveConfig();
  if (!config.baseUrl) {
    els.trelloStatus.textContent = 'Backend URL manquante';
    return;
  }
  const payload = {
    apiKey: els.trelloApiKey.value.trim(),
    token: els.trelloToken.value.trim(),
    boardId: els.trelloBoardId.value.trim(),
    doneListName: els.trelloDoneList.value.trim() || 'Valider',
  };

  if (!payload.apiKey || !payload.token || !payload.boardId) {
    els.trelloStatus.textContent = 'Champs manquants';
    return;
  }

  try {
    const res = await fetch(`${config.baseUrl}/api/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      els.trelloStatus.textContent = data.error || 'Erreur connexion';
      return;
    }

    session.profileId = data.profileId;
    session.profileKey = data.profileKey;
    saveSession();
    els.trelloStatus.textContent = 'Connecte';
    setConnectFormVisible(false);
    await syncFromTrello();
  } catch (err) {
    els.trelloStatus.textContent = err.message || 'Erreur connexion';
  }
}

function disconnectProfile() {
  clearSession();
  els.trelloStatus.textContent = 'Non connecte';
  setTrelloVisible(false);
  setConnectFormVisible(true);
}

function init() {
  loadState();
  loadSession();
  loadConfig();
  applyConfigToInputs();
  setInputs();
  updateAll();

  ['change', 'input'].forEach((evt) => {
    els.startDate.addEventListener(evt, updateAll);
    els.endDate.addEventListener(evt, updateAll);
    els.totalWork.addEventListener(evt, updateAll);
  });

  els.addEntry.addEventListener('click', addEntry);
  els.clearAll.addEventListener('click', clearAll);

  els.trelloConnect.addEventListener('click', connectProfile);
  els.trelloDisconnect.addEventListener('click', disconnectProfile);

  window.addEventListener('resize', drawChart);

  if (session.profileId && session.profileKey) {
    syncFromTrello();
    setConnectFormVisible(false);
  } else {
    setTrelloVisible(false);
    setConnectFormVisible(true);
  }
}

init();

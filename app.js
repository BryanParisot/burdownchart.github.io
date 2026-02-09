const $ = (id) => document.getElementById(id);

const state = {
  startDate: '',
  endDate: '',
  totalWork: 100,
  entries: [],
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
};

const STORAGE_KEY = 'burndownData';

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
          <span>${formatDate(e.date)} — ${e.remaining} pts</span>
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

function init() {
  loadState();
  setInputs();
  updateAll();

  ['change', 'input'].forEach((evt) => {
    els.startDate.addEventListener(evt, updateAll);
    els.endDate.addEventListener(evt, updateAll);
    els.totalWork.addEventListener(evt, updateAll);
  });

  els.addEntry.addEventListener('click', addEntry);
  els.clearAll.addEventListener('click', clearAll);

  window.addEventListener('resize', drawChart);
}

init();

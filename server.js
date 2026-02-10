const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const initSqlJs = require('sql.js');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return {};
  const content = fs.readFileSync(envPath, 'utf8');
  const lines = content.split(/\r?\n/);
  const env = {};
  lines.forEach((line) => {
    if (!line || line.trim().startsWith('#')) return;
    const idx = line.indexOf('=');
    if (idx === -1) return;
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    env[key] = value;
  });
  return env;
}

const fileEnv = loadEnvFile();
const APP_SECRET = process.env.APP_SECRET || fileEnv.APP_SECRET || '';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || '*';
const PORT = Number(process.env.PORT || 3000);

if (!APP_SECRET) {
  console.error('Missing APP_SECRET in env');
  process.exit(1);
}

const key = crypto.createHash('sha256').update(APP_SECRET).digest();

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decrypt(payload) {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(data), decipher.final()]);
  return dec.toString('utf8');
}

function parsePoints(name) {
  const re = /^\s*(?:\[(\d+)\]|\((\d+)\)|(\d+))(?:\s*[-:])?\s*/;
  const match = name.match(re);
  if (!match) return { points: 0, title: name.trim() };
  const points = Number(match[1] || match[2] || match[3] || 0);
  const title = name.replace(re, '').trim();
  return { points, title };
}

function toISODate(dateStr) {
  return new Date(dateStr).toISOString().slice(0, 10);
}

async function trelloGet({ apiKey, token }, pathname) {
  const base = 'https://api.trello.com/1';
  const full = `${base}${pathname}${pathname.includes('?') ? '&' : '?'}key=${apiKey}&token=${token}`;
  const res = await fetch(full);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Trello error ${res.status}: ${text}`);
  }
  return res.json();
}

async function computeBoardStats(profile) {
  const creds = { apiKey: profile.apiKey, token: profile.token };
  const lists = await trelloGet(creds, `/boards/${profile.boardId}/lists?fields=name`);
  const doneList = lists.find((l) => l.name === profile.doneListName);
  if (!doneList) {
    return { error: `Liste "${profile.doneListName}" introuvable.` };
  }

  const cards = await trelloGet(creds, `/boards/${profile.boardId}/cards?fields=id,idList,name`);

  let totalPoints = 0;
  let remainingPoints = 0;
  const normalized = cards.map((c) => {
    const { points, title } = parsePoints(c.name || '');
    const done = c.idList === doneList.id;
    totalPoints += points;
    if (!done) remainingPoints += points;
    return {
      id: c.id,
      name: c.name,
      title,
      points,
      done,
    };
  });

  const actions = await trelloGet(
    creds,
    `/boards/${profile.boardId}/actions?filter=updateCard:idList&limit=1000&fields=date,data`
  );

  const doneDatesByCard = new Map();
  actions.forEach((a) => {
    const data = a.data || {};
    const listAfter = data.listAfter || {};
    const card = data.card || {};
    if (!card.id || listAfter.id !== doneList.id) return;
    const when = toISODate(a.date);
    const prev = doneDatesByCard.get(card.id);
    if (!prev || when < prev) {
      doneDatesByCard.set(card.id, when);
    }
  });

  const entriesByDate = new Map();
  normalized.forEach((c) => {
    if (!c.done) return;
    const doneDate = doneDatesByCard.get(c.id);
    if (!doneDate) return;
    const current = entriesByDate.get(doneDate) || 0;
    entriesByDate.set(doneDate, current + c.points);
  });

  const dates = Array.from(entriesByDate.keys()).sort();
  let cumulativeDone = 0;
  const entries = dates.map((d) => {
    cumulativeDone += entriesByDate.get(d) || 0;
    const remaining = Math.max(0, totalPoints - cumulativeDone);
    return { date: d, remaining };
  });

  const donePoints = totalPoints - remainingPoints;

  return {
    totalPoints,
    remainingPoints,
    donePoints,
    doneList: doneList.name,
    cards: normalized,
    entries,
  };
}

function sendJson(res, status, payload) {
  res.status(status).json(payload);
}

(async () => {
  const SQL = await initSqlJs({
    locateFile: (file) => path.join(__dirname, 'node_modules', 'sql.js', 'dist', file),
  });

  const dbPath = path.join(__dirname, 'data.sqlite');
  const dbFile = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
  const db = dbFile ? new SQL.Database(dbFile) : new SQL.Database();

  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      profile_key TEXT NOT NULL,
      api_key TEXT NOT NULL,
      token TEXT NOT NULL,
      board_id TEXT NOT NULL,
      done_list TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  function persistDb() {
    const data = db.export();
    fs.writeFileSync(dbPath, Buffer.from(data));
  }

  function getProfile(profileId) {
    const stmt = db.prepare('SELECT * FROM profiles WHERE id = ?');
    stmt.bind([profileId]);
    let row = null;
    if (stmt.step()) {
      row = stmt.getAsObject();
    }
    stmt.free();
    if (!row) return null;
    return {
      id: row.id,
      profileKey: row.profile_key,
      apiKey: decrypt(row.api_key),
      token: decrypt(row.token),
      boardId: decrypt(row.board_id),
      doneListName: decrypt(row.done_list),
    };
  }

  function requireProfile(req, res, next) {
    const profileId = req.query.profileId || '';
    const auth = req.headers.authorization || '';
    if (!profileId || !auth.startsWith('Bearer ')) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }
    const profile = getProfile(profileId);
    if (!profile || auth !== `Bearer ${profile.profileKey}`) {
      return sendJson(res, 401, { error: 'Unauthorized' });
    }
    req.profile = profile;
    return next();
  }

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.status(204).end();
    return next();
  });

  app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
  });

  app.get('/app.js', (req, res) => {
    res.sendFile(path.join(__dirname, 'app.js'));
  });

  app.get('/styles.css', (req, res) => {
    res.sendFile(path.join(__dirname, 'styles.css'));
  });

  app.post('/api/profile', (req, res) => {
    const { apiKey, token, boardId, doneListName } = req.body || {};
    if (!apiKey || !token || !boardId || !doneListName) {
      return sendJson(res, 400, { error: 'Champs manquants' });
    }

    const id = crypto.randomUUID();
    const profileKey = crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();

    const stmt = db.prepare(
      'INSERT INTO profiles (id, profile_key, api_key, token, board_id, done_list, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    stmt.run([
      id,
      profileKey,
      encrypt(apiKey),
      encrypt(token),
      encrypt(boardId),
      encrypt(doneListName),
      now,
    ]);
    stmt.free();

    persistDb();

    return sendJson(res, 200, { profileId: id, profileKey });
  });

  app.get('/api/health', requireProfile, async (req, res) => {
    try {
      const board = await trelloGet(
        { apiKey: req.profile.apiKey, token: req.profile.token },
        `/boards/${req.profile.boardId}?fields=name`
      );
      return sendJson(res, 200, { ok: true, board: board.name });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message || 'Health error' });
    }
  });

  app.get('/api/trello', requireProfile, async (req, res) => {
    try {
      const data = await computeBoardStats(req.profile);
      if (data.error) return sendJson(res, 400, data);
      return sendJson(res, 200, data);
    } catch (err) {
      return sendJson(res, 500, { error: err.message || 'Server error' });
    }
  });

  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
})();

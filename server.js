/* Christmas Eve Golf: live scoring server. No dependencies: needs Node 18 or newer.
   Start with:  node server.js        (PORT and DATA_DIR are optional env vars)
   Optional:    ADMIN_KEY=yourkey      the organiser key for the clubhouse screen and recovery
                OPEN_NOW=1             open the app to everyone straight away (testing) */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ev = require('./event.js');
const S = require('./public/scoring.js');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'golf-day.json');
const PUBLIC = path.join(__dirname, 'public');
const STARTED = Date.now();

/* ---------- saved data ---------- */
function freshScores() { return { scramble: {}, alt: {}, single: {} }; }
function newPin(used) {
  let pin;
  do { pin = String(crypto.randomInt(0, 10000)).padStart(4, '0'); } while (used.has(pin));
  used.add(pin);
  return pin;
}
function parsePins(text) {
  if (!text) return null;
  const out = {};
  text.split(/[,\s]+/).filter(Boolean).forEach(pair => { const [id, pin] = pair.split('='); if (id && pin) out[id.trim()] = pin.trim(); });
  const pins = ev.players.map(p => out[p.id]);
  const ok = pins.every(x => /^\d{4}$/.test(x || '')) && new Set(pins).size === pins.length;
  if (!ok) { console.error('PLAYER_PINS is set but not valid: it needs a different 4-digit PIN for every player id. Ignoring it.'); return null; }
  return out;
}
function load() {
  let db = null;
  try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { /* first run */ }
  db = db || {};
  db.version = db.version || 1;
  db.createdAt = db.createdAt || Date.now();
  db.scores = db.scores || freshScores();
  db.locked = !!db.locked;
  db.forceOpen = !!db.forceOpen;
  db.log = db.log || [];
  db.bonus = db.bonus || [];
  db.auth = db.auth || {};
  db.auth.players = db.auth.players || {};
  const used = new Set(Object.values(db.auth.players).map(p => p.pin));
  ev.players.forEach(p => {
    if (!db.auth.players[p.id]) db.auth.players[p.id] = { pin: newPin(used), token: crypto.randomBytes(18).toString('base64url') };
  });
  if (process.env.ADMIN_KEY) db.auth.adminKey = process.env.ADMIN_KEY;
  if (!db.auth.adminKey) db.auth.adminKey = crypto.randomBytes(12).toString('base64url');
  // Fixed PINs from the PLAYER_PINS setting ("joe=1234,enda=5678,..."): they never
  // change, even if the saved data is lost. Private links are then fixed too.
  const fixed = parsePins(process.env.PLAYER_PINS);
  if (fixed) {
    ev.players.forEach(p => {
      db.auth.players[p.id].pin = fixed[p.id];
      if (process.env.ADMIN_KEY) db.auth.players[p.id].token = crypto.createHmac('sha256', process.env.ADMIN_KEY).update('link:' + p.id).digest('base64url').slice(0, 24);
    });
  }
  db.fixedPins = !!fixed;
  if (process.env.OPEN_NOW === '1') db.forceOpen = true;
  return db;
}
let db = load();
function save() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DATA_FILE);
}
save();

const playerById = id => ev.players.find(p => p.id === id);
const teamById = id => ev.teams.find(t => t.id === id);
const captainOf = pid => ev.teams.find(t => t.captain === pid);
const isOrganiser = pid => (ev.organisers || []).includes(pid);
const isOpen = () => db.forceOpen || Date.now() >= Date.parse(ev.opensAt);

/* ---------- who is asking ---------- */
function who(req, url) {
  const key = req.headers['x-admin-key'] || url.searchParams.get('key');
  if (key && key === db.auth.adminKey) return { kind: 'key', organiser: true };
  const token = req.headers['x-token'] || url.searchParams.get('t');
  if (!token) return null;
  const id = Object.keys(db.auth.players).find(k => db.auth.players[k].token === token);
  if (!id) return null;
  return { kind: 'player', player: playerById(id), organiser: isOrganiser(id) };
}
function meFor(w) {
  if (!w || w.kind !== 'player') return null;
  const p = w.player, t = teamById(p.team);
  return { id: p.id, name: p.name, captain: !!captainOf(p.id), organiser: w.organiser,
    team: { id: t.id, name: t.name, colour: t.colour, ink: t.ink, tee: t.tee } };
}
// Before the app opens a player sees only their own name and colour.
function stateFor(w) {
  const open = isOpen();
  const base = { phase: open ? 'open' : 'countdown', name: ev.name, opensAt: ev.opensAt, eventDate: ev.eventDate,
    serverTime: Date.now(), me: meFor(w), forceOpen: db.forceOpen, course: ev.course };
  if (!(open || w.organiser)) return Object.assign(base, { access: 'countdown' });
  const pub = Object.assign({}, ev); delete pub.organisers;
  return Object.assign(base, { access: 'full', event: pub, scores: db.scores, bonus: db.bonus, locked: db.locked, version: db.version });
}

/* ---------- live updates ---------- */
const clients = new Set();
function broadcast() {
  clients.forEach(c => {
    try { c.res.write('event: state\ndata: ' + JSON.stringify(stateFor(c.who)) + '\n\n'); } catch (e) { clients.delete(c); }
  });
}
setInterval(() => clients.forEach(c => { try { c.res.write(': ping\n\n'); } catch (e) { clients.delete(c); } }), 20000);
// Push the opening to everyone the moment it happens.
let wasOpen = isOpen();
setInterval(() => { const o = isOpen(); if (o !== wasOpen) { wasOpen = o; broadcast(); } }, 5000);

/* ---------- score rules ---------- */
const HOLES = { scramble: ev.scramble.holes, alt: ev.alternate.holes, single: ev.singles.holes };
function validStrokes(s) { return s === null || (Number.isInteger(s) && s >= 1 && s <= 15); }
function label(kind, key) {
  if (kind === 'scramble') return teamById(key).name + ' scramble';
  return playerById(key).name + (kind === 'alt' ? ' (alternate shot)' : ' (singles)');
}
// Newer timestamps win, so a phone that was offline for a while cannot
// overwrite a later correction.
function setScore(kind, key, hole, s, ts, by, admin) {
  const map = db.scores[kind];
  const cur = map[key] && map[key][hole];
  if (cur && cur.ts > ts) return 'stale';
  const prev = cur ? cur.s : null;
  if (s === null) { if (map[key]) delete map[key][hole]; }
  else (map[key] = map[key] || {})[hole] = { s, ts, by, admin: !!admin };
  if (prev !== s) {
    db.log.push({ at: Date.now(), by, what: label(kind, key), hole, from: prev, to: s });
    if (db.log.length > 2000) db.log.shift();
  }
  return 'ok';
}
function checkEntry(player, e) {
  if (!e || !HOLES[e.kind]) return 'bad kind';
  if (!HOLES[e.kind].includes(e.hole)) return 'wrong hole for this part';
  if (!validStrokes(e.s)) return 'score must be 1 to 15';
  if (e.kind === 'scramble') {
    const team = captainOf(player.id);
    if (!team || team.id !== e.key) return 'only the team captain can enter the scramble';
  } else if (e.key !== player.id) return 'you can only enter your own score';
  return null;
}

/* ---------- http helpers ---------- */
function send(res, code, body, headers) {
  const isStr = typeof body === 'string';
  res.writeHead(code, Object.assign({
    'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json',
    'Cache-Control': 'no-store'
  }, headers || {}));
  res.end(isStr ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 65536) { reject(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}
function origin(req) {
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0] || (req.socket.encrypted ? 'https' : 'http');
  return proto + '://' + req.headers.host;
}
const loginFails = new Map();
function tooManyTries(ip) {
  const now = Date.now();
  const list = (loginFails.get(ip) || []).filter(t => now - t < 10 * 60000);
  loginFails.set(ip, list);
  return list.length >= 12;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveStatic(req, res, urlPath) {
  let p = decodeURIComponent(urlPath);
  if (p === '/' || p === '') p = '/index.html';
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'Not found');
    const ext = path.extname(file);
    const noCache = ext === '.html' || p === '/sw.js';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': noCache ? 'no-cache' : 'public, max-age=300' });
    res.end(buf);
  });
}
function csv() {
  const st = S.standings(ev, db.scores, db.bonus);
  const lines = [['Team', 'Points won', 'Scramble', 'Alternate shot', 'Singles', 'Bonus', 'Scramble total']];
  st.rows.forEach(r => lines.push([r.name, r.wonTotal, r.won.scramble, r.won.alt, r.won.single, r.won.bonus, r.scramble.total]));
  lines.push([]);
  lines.push(['Match', 'Side A', 'Side B', 'Result']);
  const nm = ids => ids.map(id => playerById(id).name).join(' and ');
  st.matches.forEach(m => lines.push([m.id, nm(m.a), nm(m.b), m.text]));
  if (db.bonus.length) { lines.push([]); lines.push(['Bonus', 'Team', 'Points']); db.bonus.forEach(b => lines.push([b.label, teamById(b.team).name, b.points])); }
  return lines.map(l => l.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
}
function changed() { db.version++; save(); broadcast(); }

/* ---------- routes ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  try {
    if (p === '/api/health') return send(res, 200, 'ok');

    // Names only, in alphabetical order: teams stay secret until login.
    if (p === '/api/players' && req.method === 'GET') {
      return send(res, 200, { name: ev.name, eventDate: ev.eventDate,
        players: ev.players.map(x => ({ id: x.id, name: x.name })).sort((a, b) => a.name.localeCompare(b.name)) });
    }

    if (p === '/api/login' && req.method === 'POST') {
      if (tooManyTries(ip)) return send(res, 429, { error: 'Too many wrong PINs. Wait 10 minutes or ask Joe.' });
      const b = await readBody(req);
      const a = db.auth.players[b.player];
      if (!a || String(b.pin) !== a.pin) {
        loginFails.get(ip).push(Date.now());
        return send(res, 401, { error: 'That PIN doesn’t match. Check it and try again.' });
      }
      return send(res, 200, { token: a.token });
    }

    const w = who(req, url);

    if (p === '/api/state' && req.method === 'GET') {
      if (!w) return send(res, 401, { error: 'Log in to continue.' });
      return send(res, 200, stateFor(w));
    }

    if (p === '/api/events' && req.method === 'GET') {
      if (!w) return send(res, 401, { error: 'Log in to continue.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 3000\n');
      res.write('event: state\ndata: ' + JSON.stringify(stateFor(w)) + '\n\n');
      const c = { res, who: w };
      clients.add(c);
      req.on('close', () => clients.delete(c));
      return;
    }

    if (p === '/api/scores' && req.method === 'POST') {
      if (!w || w.kind !== 'player') return send(res, 401, { error: 'Log in to continue.' });
      const b = await readBody(req);
      const results = [];
      let any = false;
      (Array.isArray(b.entries) ? b.entries : []).slice(0, 200).forEach(e => {
        if (!isOpen() && !w.organiser) return results.push({ id: e.id, status: 'rejected', reason: 'Scoring opens on 23 December' });
        if (db.locked) return results.push({ id: e.id, status: 'rejected', reason: 'Scores are locked by the organiser' });
        const bad = checkEntry(w.player, e);
        if (bad) return results.push({ id: e.id, status: 'rejected', reason: bad });
        const ts = Math.min(Number.isFinite(e.ts) ? e.ts : Date.now(), Date.now() + 60000);
        const r = setScore(e.kind, e.key, e.hole, e.s, ts, w.player.name, false);
        if (r === 'ok') any = true;
        results.push({ id: e.id, status: r === 'ok' ? 'saved' : 'superseded' });
      });
      if (any) changed();
      return send(res, 200, { results, state: stateFor(w) });
    }

    if (p.startsWith('/api/admin/')) {
      if (!w || !w.organiser) return send(res, 401, { error: 'Only the organiser can do that.' });
      const by = w.kind === 'player' ? w.player.name + ' (organiser)' : 'Organiser';
      if (p === '/api/admin/overview') {
        const o = origin(req);
        return send(res, 200, {
          locked: db.locked, forceOpen: db.forceOpen, fixedPins: db.fixedPins, diskSet: !!process.env.DATA_DIR, dataSince: db.createdAt, startedAt: STARTED, open: isOpen(), opensAt: ev.opensAt,
          tvLink: o + '/#/tv/' + db.auth.adminKey,
          log: db.log.slice(-300).reverse(),
          logins: ev.players.map(pl => ({ id: pl.id, name: pl.name, team: pl.team, captain: !!captainOf(pl.id), organiser: isOrganiser(pl.id),
            pin: db.auth.players[pl.id].pin, link: o + '/#/k/' + db.auth.players[pl.id].token }))
        });
      }
      if (p === '/api/admin/score' && req.method === 'POST') {
        const b = await readBody(req);
        const s = b.s === null || b.s === '' ? null : Number(b.s);
        if (!HOLES[b.kind] || !HOLES[b.kind].includes(Number(b.hole)) || !validStrokes(s)) return send(res, 400, { error: 'Check the part, hole and score.' });
        const keyOk = b.kind === 'scramble' ? !!teamById(b.key) : !!playerById(b.key);
        if (!keyOk) return send(res, 400, { error: 'Pick a team or player.' });
        const cur = db.scores[b.kind][b.key] && db.scores[b.kind][b.key][b.hole];
        setScore(b.kind, b.key, Number(b.hole), s, Math.max(Date.now(), cur ? cur.ts + 1 : 0), by, true);
        changed();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/bonus' && req.method === 'POST') {
        const b = await readBody(req);
        const lbl = String(b.label || '').trim().slice(0, 60);
        const pts = Number(b.points);
        if (!lbl || !teamById(b.team) || !Number.isFinite(pts) || pts <= 0 || pts > 10 || Math.round(pts * 2) !== pts * 2) {
          return send(res, 400, { error: 'Give the award a name, pick a team, and use points in halves, up to 10.' });
        }
        db.bonus.push({ id: crypto.randomBytes(6).toString('hex'), label: lbl, team: b.team, points: pts, at: Date.now() });
        db.log.push({ at: Date.now(), by, what: 'Bonus: ' + lbl + ' to ' + teamById(b.team).name + ' (' + pts + ')' });
        changed();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/bonus/delete' && req.method === 'POST') {
        const b = await readBody(req);
        const hit = db.bonus.find(x => x.id === b.id);
        if (!hit) return send(res, 404, { error: 'That award was already removed.' });
        db.bonus = db.bonus.filter(x => x.id !== b.id);
        db.log.push({ at: Date.now(), by, what: 'Removed bonus: ' + hit.label + ' (' + teamById(hit.team).name + ')' });
        changed();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/open' && req.method === 'POST') {
        const b = await readBody(req);
        db.forceOpen = !!b.open;
        db.log.push({ at: Date.now(), by, what: db.forceOpen ? 'Opened the app to everyone early' : 'Back to the countdown until ' + ev.opensAt.slice(0, 10) });
        wasOpen = isOpen();
        changed();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/lock' && req.method === 'POST') {
        const b = await readBody(req);
        db.locked = !!b.locked;
        db.log.push({ at: Date.now(), by, what: db.locked ? 'Locked all scores' : 'Unlocked scores' });
        changed();
        return send(res, 200, { ok: true, locked: db.locked });
      }
      if (p === '/api/admin/reset' && req.method === 'POST') {
        const b = await readBody(req);
        if (b.confirm !== 'RESET') return send(res, 400, { error: 'Type RESET to confirm.' });
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(path.join(DATA_DIR, 'backup-' + Date.now() + '.json'), JSON.stringify(db));
        db.scores = freshScores();
        db.bonus = [];
        db.log.push({ at: Date.now(), by, what: 'Cleared all scores and bonus points (backup saved)' });
        changed();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/export.csv') {
        return send(res, 200, csv(), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="christmas-eve-golf-results.csv"' });
      }
      return send(res, 404, { error: 'Not found' });
    }

    if (req.method === 'GET' && !p.startsWith('/api/')) return serveStatic(req, res, p);
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    send(res, 400, { error: 'Something in that request wasn’t valid.' });
  }
});

server.listen(PORT, () => {
  console.log('Saving data to ' + DATA_FILE + (Date.now() - db.createdAt < 60000 ? ' (new file: no earlier data found)' : ' (earlier data found, kept)'));
  console.log('PINs: ' + (db.fixedPins ? 'fixed by PLAYER_PINS' : 'saved with the data'));
  console.log('Christmas Eve Golf running on port ' + PORT + (isOpen() ? ' (open to everyone)' : ' (countdown until ' + ev.opensAt + ')'));
  const joe = (ev.organisers || [])[0];
  if (joe) console.log('Organiser ' + playerById(joe).name + ' PIN: ' + db.auth.players[joe].pin);
  console.log('Clubhouse screen and recovery key: /#/tv/' + db.auth.adminKey);
});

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
const Feed = require('./feed.js');
const Weather = require('./weather.js');

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'golf-day.json');
const PUBLIC = path.join(__dirname, 'public');
const STARTED = Date.now();

/* ---------- saved data ---------- */
function freshScores() { return { scramble: {}, alt: {}, single: {} }; }
function freshContests() { return { ld: { tee: null, entries: {}, closed: false }, ctp: { entries: {}, closed: false } }; }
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
  db.contests = db.contests || freshContests();
  db.chat = db.chat || [];
  if (!db.feedSnap) db.feedSnap = Feed.snapshot(ev, db.scores, db.bonus, db.contests); // start quietly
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
const canSetTee = pid => isOrganiser(pid) || (ev.teeSetters || []).includes(pid);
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
  return { id: p.id, name: p.name, captain: !!captainOf(p.id), organiser: w.organiser, teeSetter: canSetTee(p.id),
    team: { id: t.id, name: t.name, colour: t.colour, ink: t.ink, tee: t.tee } };
}
// Before the app opens a player sees only their own name and colour.
function stateFor(w) {
  const open = isOpen();
  const base = { phase: open ? 'open' : 'countdown', name: ev.name, opensAt: ev.opensAt, eventDate: ev.eventDate,
    serverTime: Date.now(), me: meFor(w), forceOpen: db.forceOpen, course: ev.course };
  if (!(open || w.organiser)) return Object.assign(base, { access: 'countdown' });
  const pub = Object.assign({}, ev); delete pub.organisers;
  return Object.assign(base, { access: 'full', event: pub, scores: db.scores, bonus: db.bonus, contests: db.contests, locked: db.locked, version: db.version });
}

/* ---------- live updates ---------- */
const clients = new Set();
function broadcast() {
  clients.forEach(c => {
    try { c.res.write('event: state\ndata: ' + JSON.stringify(stateFor(c.who)) + '\n\n'); } catch (e) { clients.delete(c); }
  });
}
setInterval(() => clients.forEach(c => { try { c.res.write(': ping\n\n'); } catch (e) { clients.delete(c); } }), 20000);
function broadcastChat(type, data, fullOnly) {
  const msg = 'event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n';
  clients.forEach(c => {
    if (c.who.kind !== 'player') return;
    if (fullOnly && !(isOpen() || c.who.organiser)) return;   // feed posts would give teams away
    try { c.res.write(msg); } catch (e) { clients.delete(c); }
  });
}
// Live feed: post what changed into the chat
function updateFeed() {
  let next;
  try { next = Feed.snapshot(ev, db.scores, db.bonus, db.contests); } catch (e) { console.error('feed', e); return; }
  const d = Feed.diff(db.feedSnap, next);
  db.feedSnap = next;
  d.remove.forEach(key => {
    const gone = db.chat.filter(m => m.kind === 'feed' && m.key === key);
    if (!gone.length) return;
    db.chat = db.chat.filter(m => !(m.kind === 'feed' && m.key === key));
    gone.forEach(m => broadcastChat('chatdel', { id: m.id }, true));
  });
  d.add.forEach((it, i) => {
    const m = { id: crypto.randomBytes(6).toString('hex'), kind: 'feed', key: it.key, icon: it.icon, text: it.text, at: Date.now() + i };
    db.chat.push(m);
    if (db.chat.length > 1000) db.chat.shift();
    broadcastChat('chat', m, true);
  });
}
const chatTimes = new Map();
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
  const st = S.standings(ev, db.scores, db.bonus, db.contests);
  const lines = [['Team', 'Points won', 'Scramble', 'Alternate shot', 'Singles', 'Bonus', 'Scramble total']];
  st.rows.forEach(r => lines.push([r.name, r.wonTotal, r.won.scramble, r.won.alt, r.won.single, r.won.bonus, r.scramble.total]));
  lines.push([]);
  lines.push(['Match', 'Side A', 'Side B', 'Result']);
  const nm = ids => ids.map(id => playerById(id).name).join(' and ');
  st.matches.forEach(m => lines.push([m.id, nm(m.a), nm(m.b), m.text]));
  st.contests.forEach(c => { lines.push([]); lines.push([c.name + ' (hole ' + c.hole + ')' + (c.closed ? '' : ' - not confirmed'), 'Team', c.type === 'drive' ? 'Yards' : 'Feet']);
    c.rows.forEach(r => lines.push([playerById(r.player).name, teamById(r.team).name, r.value])); });
  if (db.bonus.length) { lines.push([]); lines.push(['Bonus', 'Team', 'Points']); db.bonus.forEach(b => lines.push([b.label, teamById(b.team).name, b.points])); }
  return lines.map(l => l.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
}
function changed() { db.version++; updateFeed(); save(); broadcast(); }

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

    if (p === '/api/contest' && req.method === 'POST') {
      if (!w) return send(res, 401, { error: 'Log in to continue.' });
      const b = await readBody(req);
      const c = (ev.contests || []).find(x => x.id === b.contest);
      if (!c) return send(res, 400, { error: 'Unknown contest.' });
      const st = db.contests[c.id] = db.contests[c.id] || { entries: {}, closed: false };
      st.entries = st.entries || {};
      const pid = w.kind === 'player' ? w.player.id : null;
      const who = pid ? playerById(pid).name : 'Organiser';
      const pt = x => x && Number.isFinite(x.lat) && Number.isFinite(x.lng) && Math.abs(x.lat) <= 90 && Math.abs(x.lng) <= 180 && Number.isFinite(x.acc) && x.acc >= 0 && x.acc <= 50
        ? { lat: x.lat, lng: x.lng, acc: Math.round(x.acc * 10) / 10 } : null;
      const done = (msg) => { db.log.push({ at: Date.now(), by: who, what: c.name + ': ' + msg }); changed(); return send(res, 200, { ok: true, state: stateFor(w) }); };
      const playerAction = ['ball', 'teemark', 'pin', 'remove'].includes(b.action) && !(b.player && w.organiser);
      if (playerAction) {
        if (!pid) return send(res, 401, { error: 'Log in as a player to enter.' });
        if (!isOpen() && !w.organiser) return send(res, 400, { error: 'This opens on 23 December.' });
        if (db.locked) return send(res, 400, { error: 'Scores are locked by the organiser.' });
        if (st.closed) return send(res, 400, { error: c.name + ' has been confirmed, so entries are closed.' });
      }
      if (b.action === 'teemark' && c.type === 'drive') {
        const tee = pt(b.tee); if (!tee) return send(res, 400, { error: 'GPS position wasn’t accurate enough. Try again in the open.' });
        st.entries[pid] = Object.assign({}, st.entries[pid], { tee, at: Date.now() });
        return done('tee marked by ' + who);
      }
      if (b.action === 'ball' && c.type === 'drive') {
        const ball = pt(b.ball); if (!ball) return send(res, 400, { error: 'GPS position wasn’t accurate enough. Try again in the open.' });
        const mine = st.entries[pid] || {};
        const tee = st.tee || mine.tee;
        if (!tee) return send(res, 400, { error: 'The tee position isn’t set yet. Tap “I’m on the tee” before you drive, or ask ' + (ev.teeSetters || []).map(x => playerById(x).name).join(' or ') + ' to set it.' });
        const yds = S.yardsBetween(tee, ball);
        if (yds < 20 || yds > 450) return send(res, 400, { error: 'That’s ' + Math.round(yds) + ' yards from the tee. Check you’re standing at your ball on hole ' + c.hole + '.' });
        st.entries[pid] = Object.assign({}, mine, { ball, at: Date.now() });
        return done(who + ' ' + Math.round(yds) + ' yds');
      }
      if (b.action === 'pin' && c.type === 'pin') {
        const feet = Number(b.feet);
        if (!Number.isFinite(feet) || feet <= 0 || feet > 150) return send(res, 400, { error: 'Enter the distance in feet, up to 150.' });
        st.entries[pid] = { feet: Math.round(feet * 12) / 12, at: Date.now() };
        return done(who + ' ' + Math.floor(feet) + ' ft ' + Math.round((feet % 1) * 12) + ' in');
      }
      if (b.action === 'remove') {
        const target = b.player && w.organiser ? b.player : pid;
        if (!target || !st.entries[target]) return send(res, 404, { error: 'Nothing to remove.' });
        delete st.entries[target];
        return done('removed ' + playerById(target).name + '’s entry');
      }
      if (b.action === 'set-tee' || b.action === 'clear-tee') {
        if (!(w.organiser || (pid && canSetTee(pid)))) return send(res, 401, { error: 'Only ' + ['Joe W'].concat((ev.teeSetters || []).map(x => playerById(x).name)).join(' or ') + ' can set the tee.' });
        if (b.action === 'clear-tee') { st.tee = null; return done('tee position cleared'); }
        const tee = pt(b.tee); if (!tee) return send(res, 400, { error: 'GPS position wasn’t accurate enough. Try again in the open.' });
        st.tee = Object.assign(tee, { by: who, at: Date.now() });
        return done('tee set by ' + who + ' (±' + Math.round(tee.acc) + ' m)');
      }
      if (b.action === 'close' || b.action === 'open') {
        if (!w.organiser) return send(res, 401, { error: 'Only the organiser can confirm the winner.' });
        st.closed = b.action === 'close';
        return done(st.closed ? 'winner confirmed' : 'reopened');
      }
      return send(res, 400, { error: 'Unknown action.' });
    }

    if (p === '/api/weather' && req.method === 'GET') {
      if (!w) return send(res, 401, { error: 'Log in to continue.' });
      return send(res, 200, await Weather.forecast(ev.course, ev.eventDate));
    }

    // Group chat: every logged-in player. Names only, so nothing gives teams away.
    if (p === '/api/chat' && req.method === 'GET') {
      if (!w) return send(res, 401, { error: 'Log in to continue.' });
      const full = isOpen() || w.organiser;
      return send(res, 200, { messages: db.chat.filter(m => full || m.kind !== 'feed').slice(-300) });
    }
    if (p === '/api/chat' && req.method === 'POST') {
      if (!w || w.kind !== 'player') return send(res, 401, { error: 'Log in to chat.' });
      const b = await readBody(req);
      const text = String(b.text || '').replace(/\s+$/g, '').replace(/^\s+/g, '').slice(0, 500);
      if (!text) return send(res, 400, { error: 'Type a message first.' });
      const cid = String(b.cid || '').slice(0, 40);
      const dupe = cid && db.chat.find(m => m.cid === cid && m.pid === w.player.id);
      if (dupe) return send(res, 200, { message: dupe });           // resent after being offline
      const now = Date.now();
      const times = (chatTimes.get(w.player.id) || []).filter(t => now - t < 60000);
      if (times.length >= 20 || (times.length && now - times[times.length - 1] < 700)) return send(res, 429, { error: 'Slow down a little. Try again in a moment.' });
      times.push(now); chatTimes.set(w.player.id, times);
      const m = { id: crypto.randomBytes(6).toString('hex'), cid, pid: w.player.id, name: w.player.name, organiser: w.organiser, text, at: now };
      db.chat.push(m);
      if (db.chat.length > 1000) db.chat.shift();
      save();
      broadcastChat('chat', m);
      return send(res, 200, { message: m });
    }
    if (p === '/api/chat/delete' && req.method === 'POST') {
      if (!w) return send(res, 401, { error: 'Log in to continue.' });
      const b = await readBody(req);
      const m = db.chat.find(x => x.id === b.id);
      if (!m) return send(res, 404, { error: 'That message was already deleted.' });
      if (!(w.organiser || (w.kind === 'player' && m.pid && m.pid === w.player.id))) return send(res, 401, { error: 'You can only delete your own messages.' });
      db.chat = db.chat.filter(x => x.id !== b.id);
      save();
      broadcastChat('chatdel', { id: b.id });
      return send(res, 200, { ok: true });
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
        db.chat = db.chat.filter(m => m.kind !== 'feed');
        setTimeout(() => broadcastChat('chatreload', {}), 50);
        db.bonus = [];
        db.contests = freshContests();
        db.log.push({ at: Date.now(), by, what: 'Cleared all scores, bonus points and contests (backup saved)' });
        changed();
        return send(res, 200, { ok: true });
      }
      if (p === '/api/admin/chat-clear' && req.method === 'POST') {
        db.chat = [];
        db.feedSnap = Feed.snapshot(ev, db.scores, db.bonus, db.contests);
        db.log.push({ at: Date.now(), by, what: 'Cleared the chat' });
        save();
        broadcastChat('chatclear', {});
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

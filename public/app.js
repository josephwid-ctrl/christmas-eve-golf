/* Christmas Eve Golf phone app. Scores save on the phone first, then sync. */
(function () {
  'use strict';
  var S = window.GolfScoring;
  var app = document.getElementById('app');
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem('golf.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('golf.' + k, JSON.stringify(v)); } catch (e) {} }
  };

  var auth = LS.get('auth', null);            // { token } for a player, or { key } for the clubhouse screen
  var state = LS.get('state', null);          // last state from the server
  var roster = LS.get('roster', null);        // names for the login list
  var queue = LS.get('queue', []);            // scores saved on this phone, not yet synced
  var cqueue = LS.get('cqueue', []);          // contest entries saved on this phone, not yet sent
  var chat = LS.get('chat', []);              // group chat messages
  var chatOut = LS.get('chatOut', []);        // messages typed with no signal, waiting to send
  var lastRead = LS.get('chatRead', 0);
  var clockOffset = 0;                        // server time minus phone time
  var online = navigator.onLine;
  var live = false;
  var syncing = false;
  var ui = { seg: null, hole: {}, draft: {}, loginPlayer: null, pin: '', loginErr: '', info: false };

  /* ---------- helpers ---------- */
  function full() { return state && state.access === 'full' && state.event; }
  function ev() { return state.event; }
  function me() { return state && state.me; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function player(id) { return ev().players.find(function (p) { return p.id === id; }); }
  function team(id) { return ev().teams.find(function (t) { return t.id === id; }); }
  function names(ids) { return ids.map(function (id) { return esc(player(id).name); }).join(' and '); }
  function captainTeam(pid) { return ev().teams.find(function (t) { return t.captain === pid; }); }
  function dot(teamId) { var t = team(teamId); return '<span class="dot" style="background:' + t.colour + '" aria-hidden="true"></span>'; }
  function fmt(n) { return S.fmt(n); }
  function bonus() { return (state && state.bonus) || []; }
  // contest entries with this phone's unsent ones laid on top
  function contestsState() {
    var c = JSON.parse(JSON.stringify((state && state.contests) || {}));
    cqueue.forEach(function (q) {
      if (!me()) return;
      var st = c[q.contest] = c[q.contest] || { entries: {} }; st.entries = st.entries || {};
      var mine = st.entries[me().id] || {};
      if (q.action === 'ball') st.entries[me().id] = Object.assign({}, mine, { ball: q.ball });
      if (q.action === 'teemark') st.entries[me().id] = Object.assign({}, mine, { tee: q.tee });
      if (q.action === 'pin') st.entries[me().id] = { feet: q.feet };
    });
    return c;
  }
  function now() { return Date.now() + clockOffset; }
  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function course() { return state && state.course; }
  function holeInfo(n) { var c = course(); return c ? c.holes.find(function (h) { return h.n === n; }) : null; }
  function parOf(n) { var h = holeInfo(n); return h ? h.par : 4; }
  function holeLine(n) {
    var h = holeInfo(n), c = course();
    if (!h) return '';
    return '<div class="holeline">Par ' + h.par + ' · ' + h.yds[c.tee] + ' yds · Stroke index ' + h.si + '</div>';
  }
  function teeLabel(t) { var p = t.split(':'), h = Number(p[0]); return (h % 12 || 12) + ':' + p[1] + (h < 12 ? 'am' : 'pm'); }
  function teeAt(t) { return Date.parse(state.eventDate + 'T' + t + ':00Z'); } // UK is on GMT in December
  function mark(v, par) {
    if (typeof v !== 'number') return v === undefined || v === null ? '' : v;
    var n = S.scoreName(v, par);
    return '<span class="sc sc-' + n.key + '" title="' + n.name + '">' + v + '</span>';
  }
  function nameOf(v, par) { var n = S.scoreName(v, par); return n ? n.name : ''; }
  var legend = '<p class="legend small muted"><span class="sc sc-eagle">2</span> Eagle <span class="sc sc-birdie">3</span> Birdie <span class="sc sc-par">4</span> Par <span class="sc sc-bogey">5</span> Bogey <span class="sc sc-double">6</span> Double+</p>';
  function vsPar(strokes, par) { var d = strokes - par; return d === 0 ? 'level' : d > 0 ? '+' + d : '−' + Math.abs(d); }
  function courseCard() {
    var c = course();
    if (!c) return '';
    var par = c.holes.reduce(function (a, h) { return a + h.par; }, 0);
    var yds = c.holes.reduce(function (a, h) { return a + h.yds[c.tee]; }, 0);
    var tel = c.phone.replace(/\s/g, '');
    var part = function (n) { return n <= 6 ? 'Scramble' : n <= 12 ? 'Pairs' : 'Singles'; };
    var guide = '<div class="guide"' + (ui.guide ? '' : ' hidden') + ' id="courseguide"><table><thead><tr><th>Hole</th><th>Par</th><th>Yds</th><th>SI</th><th>Format</th></tr></thead><tbody>' +
      c.holes.map(function (h) {
        return '<tr' + (h.n === 7 || h.n === 13 ? ' class="split"' : '') + '><td>' + h.n + '</td><td>' + h.par + '</td><td>' + h.yds[c.tee] + '</td><td>' + h.si + '</td><td>' + part(h.n) + '</td></tr>';
      }).join('') + '</tbody></table><p class="small muted">' + c.tee.charAt(0).toUpperCase() + c.tee.slice(1) + ' tees. Taken from published scorecards; the card on the day is the final word.</p></div>';
    return '<section class="xcard course"><span class="muted small">The course</span><h2>' + esc(c.name) + '</h2>' +
      '<p class="cstats num">Par ' + par + ' · ' + yds.toLocaleString('en-GB') + ' yards</p>' +
      '<p>' + esc(c.about) + '</p>' +
      '<ul class="facts">' + c.facts.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' +
      '<p class="addr">' + esc(c.address) + '</p>' +
      '<div class="clinks"><a class="btn ghost" href="' + esc(c.maps) + '" target="_blank" rel="noopener">Directions</a>' +
      '<a class="btn ghost" href="tel:' + esc(tel) + '">Call the club</a></div>' +
      '<button type="button" class="btn ghost" data-act="guide" aria-expanded="' + !!ui.guide + '" aria-controls="courseguide">' + (ui.guide ? 'Hide hole-by-hole guide' : 'Hole-by-hole guide') + '</button>' +
      guide + '<a class="small" href="' + esc(c.website) + '" target="_blank" rel="noopener">Club website</a></section>';
  }

  // Server scores with this phone's unsynced entries laid on top.
  function scores() {
    var base = state && state.scores ? JSON.parse(JSON.stringify(state.scores)) : { scramble: {}, alt: {}, single: {} };
    queue.forEach(function (e) {
      var m = base[e.kind];
      if (e.s === null) { if (m[e.key]) delete m[e.key][e.hole]; }
      else (m[e.key] = m[e.key] || {})[e.hole] = { s: e.s, ts: e.ts, pending: true };
    });
    return base;
  }

  /* ---------- talking to the server ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (auth && auth.token) headers['X-Token'] = auth.token;
    if (auth && auth.key) headers['X-Admin-Key'] = auth.key;
    return fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var err = new Error(j.error || 'Request failed'); err.status = r.status; throw err; }
          return j;
        });
      });
  }
  function setState(s) {
    if (!s) return;
    var wasFull = full();
    clockOffset = s.serverTime ? s.serverTime - Date.now() : clockOffset;
    state = s;
    if (auth && auth.token) LS.set('state', s);
    if (!wasFull && full()) ui.seg = null;
    render();
  }
  function setSync() {
    var el = document.getElementById('sync');
    if (!auth) { el.textContent = ''; el.className = 'sync hidden'; return; }
    var n = queue.length + cqueue.length;
    if (!online || !live) { el.className = 'sync off'; el.textContent = n ? 'Offline · ' + n + ' saved on phone' : 'Offline'; }
    else if (n) { el.className = 'sync wait'; el.textContent = 'Syncing ' + n + '…'; }
    else { el.className = 'sync'; el.textContent = 'Live'; }
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove('show'); setTimeout(function () { if (!t.classList.contains('show')) t.hidden = true; }, 250); }, 3500);
  }
  function flushContests() {
    if (!cqueue.length || !auth || !auth.token || flushContests.busy) return;
    flushContests.busy = true;
    var q = cqueue[0];
    api('/api/contest', { method: 'POST', body: q }).then(function (res) {
      cqueue.shift(); LS.set('cqueue', cqueue); flushContests.busy = false; setState(res.state); flushContests();
    }).catch(function (err) {
      flushContests.busy = false;
      if (err.status) { cqueue.shift(); LS.set('cqueue', cqueue); toast('Not saved: ' + err.message); render(); flushContests(); }
    });
  }
  function flush() {
    flushContests(); flushChat();
    if (syncing || !queue.length || !auth || !auth.token) { setSync(); return; }
    syncing = true; setSync();
    api('/api/scores', { method: 'POST', body: { entries: queue.slice(0, 100) } }).then(function (res) {
      var done = {};
      res.results.forEach(function (r) { done[r.id] = true; if (r.status === 'rejected') toast('Not saved: ' + r.reason); });
      queue = queue.filter(function (e) { return !done[e.id]; });
      LS.set('queue', queue);
      online = true; syncing = false;
      setState(res.state);
      if (queue.length) flush();
    }).catch(function (err) {
      syncing = false;
      if (err.status === 401) { toast('Your login has expired. Log in again to sync.'); logout(true); }
      setSync();
    });
  }
  function addScore(kind, key, hole, s) {
    queue = queue.filter(function (e) { return !(e.kind === kind && e.key === key && e.hole === hole); });
    queue.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), kind: kind, key: key, hole: hole, s: s, ts: now() });
    LS.set('queue', queue);
    render();
    flush();
  }
  function refresh() {
    if (!auth) return Promise.resolve();
    return api('/api/state').then(function (s) { online = true; setState(s); })
      .catch(function (e) { if (e.status === 401) logout(true); });
  }

  var es = null;
  function connect() {
    if (es) { es.close(); es = null; }
    if (!auth) return;
    var q = auth.token ? 't=' + encodeURIComponent(auth.token) : 'key=' + encodeURIComponent(auth.key);
    try { es = new EventSource('/api/events?' + q); } catch (e) { return; }
    es.addEventListener('state', function (m) {
      live = true; online = true;
      try { setState(JSON.parse(m.data)); } catch (e) {}
      flush();
    });
    es.addEventListener('chat', function (m) { try { addChat(JSON.parse(m.data)); } catch (e) {} });
    es.addEventListener('chatdel', function (m) {
      try { var id = JSON.parse(m.data).id; chat = chat.filter(function (x) { return x.id !== id; }); saveChat(); if (route().name === 'chat') render(); updateBadge(); } catch (e) {}
    });
    es.addEventListener('chatreload', function () { loadChat(); });
    es.addEventListener('chatclear', function () { chat = []; saveChat(); if (route().name === 'chat') render(); updateBadge(); });
    es.addEventListener('open', function () { if (auth && auth.token) { loadChat(); flushChat(); } });
    es.onerror = function () { live = false; setSync(); };
  }
  window.addEventListener('online', function () { online = true; connect(); flush(); });
  window.addEventListener('offline', function () { online = false; live = false; setSync(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { connect(); flush(); } });
  setInterval(function () { flush(); if (!live) refresh().then(function () { if (online) connect(); }); }, 15000);

  function logout(keepQueue) {
    auth = null; state = null; LS.set('auth', null); LS.set('state', null);
    chat = []; chatOut = []; LS.set('chat', []); LS.set('chatOut', []);
    if (!keepQueue) { queue = []; LS.set('queue', []); }
    if (es) { es.close(); es = null; }
    ui = { seg: null, hole: {}, draft: {}, loginPlayer: null, pin: '', loginErr: '', info: false };
    location.hash = '#/login';
    render();
  }

  /* ---------- weather on Christmas Eve ---------- */
  var weather = LS.get('wx', null);
  function loadWeather() {
    if (!auth || !auth.token || loadWeather.busy) return;
    if (weather && Date.now() - (weather.fetched || 0) < 20 * 60000) return;
    loadWeather.busy = true;
    api('/api/weather').then(function (w) { w.fetched = Date.now(); weather = w; LS.set('wx', w); loadWeather.busy = false; if (route().name === 'home') render(); })
      .catch(function () { loadWeather.busy = false; });
  }
  var WX = {
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    part: '<path d="M8 3.5v1.3M3.5 8h1.3M4.8 4.8l.9.9M11.2 4.8l-.9.9"/><path d="M10.6 9.2A3.5 3.5 0 1 0 5.4 12"/><path d="M8 19h9a3.5 3.5 0 0 0 .5-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 8 19z"/>',
    cloud: '<path d="M7 19h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 19z"/>',
    fog: '<path d="M7 14h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.5 1.6"/><path d="M4 17h16M6 20.5h12"/>',
    rain: '<path d="M7 15h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 15z"/><path d="m8 18-1 2.5M12 18l-1 2.5M16 18l-1 2.5"/>',
    snow: '<path d="M7 15h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 15z"/><path d="M8 18.5h.01M12 20h.01M16 18.5h.01M10 21.5h.01M14 21.5h.01"/>',
    storm: '<path d="M7 15h10a4 4 0 0 0 .6-8 6 6 0 0 0-11.5 1.6A3.3 3.3 0 0 0 7 15z"/><path d="m12.5 15-2 3.5h3l-2 3.5"/>',
    wait: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 9.5h16M8.5 3v4M15.5 3v4"/>'
  };
  function wxKind(c) { return c <= 1 ? 'sun' : c === 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : c <= 67 || (c >= 80 && c <= 82) ? 'rain' : c <= 86 ? 'snow' : 'storm'; }
  function wxWord(c) { return c <= 1 ? 'Clear' : c === 2 ? 'Some cloud' : c === 3 ? 'Cloudy' : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow showers' : 'Thunder'; }
  function wxIcon(k) { return '<svg class="wxi wxi-' + k + '" viewBox="0 0 24 24" aria-hidden="true">' + WX[k] + '</svg>'; }
  function weatherPill() {
    loadWeather();
    var w = weather;
    if (!w || w.status === 'unavailable' || w.status === 'past') return '';
    if (w.status === 'pending') {
      var day = new Date(w.availableFrom + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      return '<div class="wx wx-wait">' + wxIcon('wait') + '<span>Horsham forecast for Christmas Eve appears from <b>' + day + '</b></span></div>';
    }
    var d = w.day;
    return '<button type="button" class="wx" data-act="wx" aria-expanded="' + !!ui.wx + '" aria-label="Christmas Eve weather in Horsham: ' + wxWord(d.code) + ', high ' + d.max + ' degrees, low ' + d.min + ', ' + d.rain + ' percent chance of rain, wind ' + d.wind + ' miles per hour">' +
      wxIcon(wxKind(d.code)) + '<span class="wxt"><b>' + d.max + '°</b><span class="wxlo">' + d.min + '°</span></span>' +
      '<span class="wxd"><b>' + wxWord(d.code) + '</b><span>' + d.rain + '% rain · ' + d.wind + ' mph wind</span></span>' +
      '<svg class="wxchev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>' +
      '<div class="wxhours"' + (ui.wx ? '' : ' hidden') + '>' + w.hours.map(function (h) {
        return '<div><span>' + (h.hour % 12 || 12) + (h.hour < 12 ? 'am' : 'pm') + '</span>' + wxIcon(wxKind(h.code)) + '<b>' + h.temp + '°</b><small>' + h.rain + '%</small></div>';
      }).join('') + '<p>Horsham, Christmas Eve · updates through the day</p></div>';
  }

  /* ---------- group chat ---------- */
  function saveChat() { LS.set('chat', chat.slice(-300)); LS.set('chatOut', chatOut); }
  function unread() { var mid = me() && me().id; return chat.filter(function (m) { return m.kind !== 'feed' && m.at > lastRead && m.pid !== mid; }).length; }
  function markRead() { if (chat.length) { lastRead = Math.max(lastRead, chat[chat.length - 1].at); LS.set('chatRead', lastRead); } }
  function updateBadge() {
    var n = unread(), b = document.getElementById('chatbadge');
    if (b) { var was = Number(b.dataset.n || 0); b.hidden = !n; b.textContent = n > 99 ? '99+' : n; b.dataset.n = n; if (n > was && !reduceMotion) b.animate([{ transform: 'scale(1.6)' }, { transform: 'scale(1)' }], { duration: 350, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
    var hb = document.getElementById('homechatbadge'); if (hb) { hb.hidden = !n; hb.textContent = n + ' new'; }
  }
  function loadChat() {
    if (!auth || !auth.token) return;
    api('/api/chat').then(function (r) {
      chat = r.messages; saveChat();
      if (route().name === 'chat') { markRead(); render(); scrollChat(true); } else updateBadge();
    }).catch(function () {});
  }
  function addChat(m) {
    if (chat.some(function (x) { return x.id === m.id; })) return;
    chat.push(m);
    chatOut = chatOut.filter(function (o) { return o.cid !== m.cid; });
    saveChat();
    if (route().name === 'chat' && !document.hidden) { var near = nearBottom(); markRead(); render(); scrollChat(near || (me() && m.pid === me().id)); }
    else updateBadge();
  }
  function flushChat() {
    if (!chatOut.length || !auth || !auth.token || flushChat.busy) return;
    flushChat.busy = true;
    var o = chatOut[0];
    api('/api/chat', { method: 'POST', body: { text: o.text, cid: o.cid } }).then(function (r) {
      flushChat.busy = false; addChat(r.message);
      chatOut = chatOut.filter(function (x) { return x.cid !== o.cid; }); saveChat(); flushChat();
    }).catch(function (err) {
      flushChat.busy = false;
      if (err.status === 429) { setTimeout(flushChat, 1500); return; }
      if (err.status) { chatOut.shift(); saveChat(); toast('Message not sent: ' + err.message); render(); }
    });
  }
  function sendChat(text) {
    text = text.trim();
    if (!text) return;
    chatOut.push({ cid: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), text: text.slice(0, 500), at: now() });
    ui.chatDraft = ''; saveChat(); render(); scrollChat(true); flushChat();
  }
  function nearBottom() { return window.innerHeight + window.scrollY >= document.body.scrollHeight - 140; }
  function scrollChat(force) { if (force) requestAnimationFrame(function () { window.scrollTo(0, document.body.scrollHeight); }); }
  function chatTime(t) { return new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); }
  function chatDay(t) {
    var d = new Date(t), today = new Date(now());
    if (d.toDateString() === today.toDateString()) return 'Today';
    var y = new Date(now() - 86400000); if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  var FEEDI = {
    birdie: '<circle cx="12" cy="12" r="7"/>',
    eagle: '<circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="9"/>',
    ace: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    match: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM9 21h6M12 14v7"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5"/>',
    flag: '<path d="M6 21V4M6 4l11 4.5L6 13"/>',
    drive: '<path d="M3 18c4-9 11-12 18-12"/><circle cx="20" cy="6" r="1.6" fill="currentColor"/>',
    pin: '<path d="M8 20V4l9 3.5L8 11"/><ellipse cx="11" cy="20" rx="6" ry="1.6"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    up: '<path d="m5 15 7-7 7 7"/>'
  };
  function chatView() {
    var mid = me().id, canDelete = me().organiser;
    var filter = full() ? (ui.chatFilter || LS.get('chatFilter', 'all')) : 'msgs';
    var all = chat.concat(chatOut.map(function (o) { return { id: 'out-' + o.cid, pid: mid, name: me().name, text: o.text, at: o.at, pending: true }; }))
      .filter(function (m) { return filter === 'all' || (filter === 'feed' ? m.kind === 'feed' : m.kind !== 'feed'); });
    var seen = render.seenChat, firstPaint = !seen;
    render.seenChat = {};
    var html = '<div class="chathead"><h1>Chat</h1>' +
      (full() ? '<div class="chips" role="group" aria-label="Show">' + [['all', 'Everything'], ['msgs', 'Messages'], ['feed', 'Live feed']].map(function (c) {
        return '<button type="button" data-chatfilter="' + c[0] + '" aria-pressed="' + (filter === c[0]) + '">' + c[1] + '</button>';
      }).join('') + '</div>' : '<p class="muted small">Everyone in the group can see these messages. Teams aren’t shown until 23 December.</p>') + '</div>';
    if (!all.length) html += '<p class="muted chatempty">' + (filter === 'feed' ? 'Birdies, match results and leaders will appear here as they happen.' : 'No messages yet. Say hello!') + '</p>';
    var lastDay = '', prev = null;
    html += '<ol class="msgs">' + all.map(function (m) {
      var day = chatDay(m.at), out = '';
      if (day !== lastDay) { out += '<li class="day"><span>' + day + '</span></li>'; lastDay = day; prev = null; }
      var isNew = !firstPaint && !seen[m.id];
      render.seenChat[m.id] = 1;
      if (m.kind === 'feed') {
        prev = null;
        return out + '<li class="feed' + (isNew ? ' new' : '') + ' fi-' + esc(m.icon) + '"><span class="fic"><svg viewBox="0 0 24 24" aria-hidden="true">' + (FEEDI[m.icon] || FEEDI.flag) + '</svg></span>' +
          '<span class="ftx">' + esc(m.text) + '</span><span class="fmeta">' + chatTime(m.at) +
          (canDelete ? ' <button type="button" class="del" data-delmsg="' + m.id + '" aria-label="Delete this update">×</button>' : '') + '</span></li>';
      }
      var mine = m.pid === mid;
      var grouped = prev && prev.pid === m.pid && m.at - prev.at < 5 * 60000;
      var p = full() && ev().players.find(function (x) { return x.id === m.pid; });
      out += '<li class="msg' + (mine ? ' mine' : '') + (grouped ? ' grouped' : '') + (m.pending ? ' pending' : '') + (isNew ? ' new' : '') + '">' +
        (grouped || mine ? '' : '<div class="who">' + (p ? dot(p.team) : '') + esc(m.name) + (m.organiser ? ' <span class="org">organiser</span>' : '') + '</div>') +
        '<div class="bubble">' + esc(m.text).replace(/\n/g, '<br>') + '</div>' +
        '<div class="meta">' + (m.pending ? 'Waiting for signal…' : chatTime(m.at)) +
        ((mine || canDelete) && !m.pending ? ' · <button type="button" class="del" data-delmsg="' + m.id + '">Delete</button>' : '') + '</div></li>';
      prev = m;
      return out;
    }).join('') + '</ol>';
    html += '<form class="composer" id="chatform"><label for="chatin" class="sr">Message</label>' +
      '<textarea id="chatin" name="text" rows="1" maxlength="500" placeholder="Message everyone" enterkeyhint="send"></textarea>' +
      '<button type="submit" class="send" aria-label="Send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-6 16-2.5-6.5z"/></svg></button></form>';
    return html;
  }

  /* ---------- GPS: a few readings, averaged ---------- */
  var gps = { busy: false, msg: '' };
  function getFix(done) {
    if (!navigator.geolocation) { done(null, 'This phone can’t share its location.'); return; }
    var reads = [], start = Date.now(), finished = false;
    gps.busy = true; gps.msg = 'Finding your position…'; render();
    function finish() {
      if (finished) return; finished = true;
      navigator.geolocation.clearWatch(id); clearTimeout(timer);
      gps.busy = false;
      if (!reads.length) { gps.msg = ''; done(null, 'Couldn’t get a GPS position. Check location is allowed for this app and try again in the open.'); return; }
      var best = Math.min.apply(null, reads.map(function (r) { return r.acc; }));
      if (best > 30) { gps.msg = ''; done(null, 'GPS is too weak right now (±' + Math.round(best) + ' m). Step out from under trees and try again.'); return; }
      var use = reads.filter(function (r) { return r.acc <= Math.max(best * 2, 8); });
      var wsum = 0, lat = 0, lng = 0;
      use.forEach(function (r) { var w = 1 / (r.acc * r.acc); wsum += w; lat += r.lat * w; lng += r.lng * w; });
      gps.msg = '';
      done({ lat: lat / wsum, lng: lng / wsum, acc: Math.max(best / Math.sqrt(use.length), 2) });
    }
    var id = navigator.geolocation.watchPosition(function (p) {
      reads.push({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy });
      gps.msg = 'Finding your position… ±' + Math.round(p.coords.accuracy) + ' m (' + reads.length + ' reading' + (reads.length > 1 ? 's' : '') + ')';
      var el = document.getElementById('gpsmsg'); if (el) el.textContent = gps.msg;
      var good = reads.filter(function (r) { return r.acc <= 10; }).length;
      if (good >= 5 || (Date.now() - start > 4000 && good >= 3)) finish();
    }, function (err) {
      if (err.code === 1) { finished = true; gps.busy = false; gps.msg = ''; navigator.geolocation.clearWatch(id); clearTimeout(timer);
        done(null, 'Location is blocked for this app. Allow location in your phone’s settings for this site, then try again.'); }
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
    var timer = setTimeout(finish, 12000);
  }
  function contestPost(body, offlineOk) {
    if (!online || !live) {
      if (!offlineOk) { toast('No signal. Try again when you have a connection.'); render(); return; }
      cqueue.push(body); LS.set('cqueue', cqueue); toast('Saved on this phone. It will send when you have signal.'); render(); return;
    }
    api('/api/contest', { method: 'POST', body: body }).then(function (res) { setState(res.state); toast('Saved'); })
      .catch(function (err) {
        if (!err.status) { cqueue.push(body); LS.set('cqueue', cqueue); toast('Saved on this phone. It will send when you have signal.'); render(); }
        else { toast(err.message); render(); }
      });
  }
  function feetLabel(f) { var ft = Math.floor(f), inch = Math.round((f - ft) * 12); if (inch === 12) { ft++; inch = 0; } return ft + ' ft' + (inch ? ' ' + inch + ' in' : ''); }
  function contestTable(c, limit) {
    if (!c.rows.length) return '<p class="muted small">No entries yet.</p>';
    return '<div class="tablewrap"><table><tbody>' + c.rows.slice(0, limit || 99).map(function (r, i) {
      var lead = c.leaders.indexOf(r) >= 0;
      var val = c.type === 'drive' ? r.value + ' yds' + (r.acc ? ' <span class="muted small">±' + r.acc + '</span>' : '') : feetLabel(r.value);
      return '<tr' + (lead ? ' class="leadrow"' : '') + '><td>' + (i + 1) + '. ' + dot(r.team) + esc(player(r.player).name) + '</td><td><b>' + val + '</b></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function contestCard(id) {
    var cfg = (ev().contests || []).find(function (c) { return c.id === id; });
    if (!cfg || !me()) return '';
    var c = S.contestResults(ev(), contestsState()).find(function (x) { return x.id === id; });
    var st = contestsState()[id] || {};
    var mine = (st.entries || {})[me().id] || {};
    var myRow = c.rows.find(function (r) { return r.player === me().id; });
    var html = '<section class="contest"><h3>' + esc(cfg.name) + ' · hole ' + cfg.hole + '</h3><p class="small muted">' + fmt(cfg.points) + ' point' + (cfg.points === 1 ? '' : 's') + ' for the winner’s team.' +
      (c.closed ? ' <b>Winner confirmed. Entries are closed.</b>' : '') + '</p>';
    if (cfg.type === 'drive') {
      var setter = me().teeSetter || me().organiser;
      html += '<p class="small">' + (st.tee ? 'Tee position set by ' + esc(st.tee.by || 'the organiser') + '.' : 'Tee position not set yet.' + (setter ? '' : ' If it’s still not set when you drive, tap “I’m on the tee” first.')) + '</p>';
      if (setter && !c.closed) html += '<button type="button" class="btn ghost" data-ct="set-tee"' + (gps.busy ? ' disabled' : '') + '>' + (st.tee ? 'Re-set the tee here' : 'Set the tee here') + '</button>';
      if (!c.closed) {
        if (!st.tee) html += '<button type="button" class="btn ghost" data-ct="teemark"' + (gps.busy ? ' disabled' : '') + '>' + (mine.tee ? 'Tee marked ✓ (tap to redo)' : 'I’m on the tee') + '</button>';
        html += '<button type="button" class="btn" data-ct="ball"' + (gps.busy ? ' disabled' : '') + '>' + (myRow ? 'Re-measure my drive' : 'I’m at my ball') + '</button>' +
          '<p class="small muted">Walk to your ball after your tee shot, stand next to it and tap. Only drives on the fairway count: check with your group.</p>';
      }
      html += '<p class="gpsmsg" id="gpsmsg" role="status">' + esc(gps.msg) + '</p>';
      if (myRow) html += '<div class="note">Your drive: <b>' + myRow.value + ' yards</b> (±' + myRow.acc + ')</div>';
    } else {
      if (!c.closed) html += '<form id="pinform" class="pinform"><p class="small">If your tee shot finished on the green, measure to the hole and enter it.</p><div class="row2">' +
        '<label>Feet<input name="ft" type="number" inputmode="numeric" min="0" max="150" required value="' + (mine.feet ? Math.floor(mine.feet) : '') + '"></label>' +
        '<label>Inches<input name="in" type="number" inputmode="numeric" min="0" max="11" value="' + (mine.feet ? Math.round((mine.feet % 1) * 12) : '') + '"></label></div>' +
        '<button class="btn" type="submit">' + (myRow ? 'Update my distance' : 'Save my distance') + '</button></form>';
      if (myRow) html += '<div class="note">Your distance: <b>' + feetLabel(myRow.value) + '</b></div>';
    }
    if (myRow && !c.closed) html += '<button type="button" class="linkbtn" data-ct="remove" data-cid="' + id + '">Remove my entry</button>';
    return html + '<h3 class="small-h">Leaders</h3>' + contestTable(c, 5) + '</section>';
  }

  /* ---------- login: every name, then a PIN ---------- */
  function loadRoster() {
    return fetch('/api/players', { cache: 'no-store' }).then(function (r) { return r.json(); })
      .then(function (j) { roster = j; LS.set('roster', j); render(); }).catch(function () {});
  }
  function loginView() {
    if (ui.loginPlayer) {
      var p = roster.players.find(function (x) { return x.id === ui.loginPlayer; });
      var boxes = [0, 1, 2, 3].map(function (i) { return '<span>' + (ui.pin[i] ? '•' : '') + '</span>'; }).join('');
      var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map(function (k) {
        if (!k) return '<span></span>';
        return '<button type="button" data-key="' + k + '"' + (k === 'del' ? ' aria-label="Delete"' : '') + '>' + (k === 'del' ? '⌫' : k) + '</button>';
      }).join('');
      return '<div class="login"><h1>Hi ' + esc(p.name) + '</h1><p class="muted">Enter your 4-digit PIN.</p>' +
        '<div class="pin" aria-label="PIN entered: ' + ui.pin.length + ' of 4 digits">' + boxes + '</div>' +
        '<p class="err" role="alert">' + esc(ui.loginErr) + '</p><div class="keypad">' + keys + '</div>' +
        '<button class="linkbtn" type="button" data-act="back">Not ' + esc(p.name) + '? Pick again</button></div>';
    }
    var list = roster ? roster.players.map(function (p) {
      return '<button type="button" data-player="' + p.id + '">' + esc(p.name) + '</button>';
    }).join('') : '<p class="muted">' + (online ? 'Loading names…' : 'You’re offline. Logging in needs signal once.') + '</p>';
    return '<div class="login">' + scene(false) +
      '<h1 class="xtitle">Christmas Eve Golf</h1><p class="xdate">Thursday 24 December</p>' +
      '<h2>Who are you?</h2><p class="muted">Pick your name, then enter your PIN.</p><div class="pick names">' + list + '</div></div>';
  }
  function tryLogin() {
    api('/api/login', { method: 'POST', body: { player: ui.loginPlayer, pin: ui.pin } }).then(function (r) {
      auth = { token: r.token }; LS.set('auth', auth);
      ui = { seg: null, hole: {}, draft: {}, loginPlayer: null, pin: '', loginErr: '', info: false };
      return refresh().then(function () { connect(); location.hash = '#/'; });
    }).catch(function (err) {
      ui.pin = ''; ui.loginErr = err.status ? err.message : 'No signal. Try again when you have a connection.';
      render();
    });
  }

  /* ---------- Christmas Eve home ---------- */
  function scene(small) {
    // Night sky over a snowy green: flag pin strung with lights, a ball by the cup.
    var lights = '';
    var cols = ['#ff5a4e', '#ffd34d', '#5fd17a', '#6aa8ff'];
    for (var i = 0; i < 9; i++) {
      var y = 46 + i * 9, x = 236 + Math.sin(i * 1.3) * 7;
      lights += '<circle class="bulb" style="animation-delay:' + (i * 0.35) + 's" cx="' + x.toFixed(1) + '" cy="' + y + '" r="3.2" fill="' + cols[i % 4] + '"/>';
    }
    var stars = '';
    [[30, 30], [80, 18], [140, 40], [300, 22], [350, 46], [190, 14], [110, 70], [330, 80], [60, 92]].forEach(function (s, i) {
      stars += '<circle cx="' + s[0] + '" cy="' + s[1] + '" r="' + (i % 3 === 0 ? 1.8 : 1.1) + '" fill="#fff" opacity=".85"/>';
    });
    return '<div class="scene' + (small ? ' small' : '') + '" aria-hidden="true"><svg viewBox="0 0 380 200" preserveAspectRatio="xMidYMax slice">' +
      '<rect width="380" height="200" fill="#0b1f33"/>' + stars +
      '<circle cx="318" cy="44" r="18" fill="#f4f1de"/><circle cx="326" cy="38" r="16" fill="#0b1f33"/>' +
      '<path d="M0 150 Q 95 112 190 132 T 380 120 V200 H0Z" fill="#dfe9ef"/>' +
      '<path d="M0 170 Q 120 140 230 156 T 380 150 V200 H0Z" fill="#ffffff"/>' +
      '<ellipse cx="236" cy="158" rx="22" ry="5" fill="#2a6b45"/><ellipse cx="236" cy="158" rx="5" ry="1.8" fill="#0b1f33"/>' +
      '<line x1="236" y1="40" x2="236" y2="158" stroke="#f4f1de" stroke-width="2.4"/>' +
      '<path d="M236 40 L270 50 L236 61 Z" fill="#c8352b"/>' +
      '<path d="M236 40 q -14 18 0 36 q 14 18 0 36 q -14 18 0 36" fill="none" stroke="#2c3b2f" stroke-width="1"/>' + lights +
      '<circle cx="206" cy="160" r="5.5" fill="#fff" stroke="#b9c6cf" stroke-width="1"/>' +
      '<path d="M60 150 l14 -36 l14 36z M66 128 l8 -20 l8 20z" fill="#1d5a3a"/><rect x="72" y="150" width="4" height="7" fill="#5b3b23"/>' +
      '<path d="M320 140 l11 -28 l11 28z M325 123 l6 -15 l6 15z" fill="#1d5a3a"/><rect x="329" y="140" width="4" height="6" fill="#5b3b23"/>' +
      '</svg><div class="snow"></div></div>';
  }
  function countdownTiles(target) {
    var ms = Math.max(0, target - now());
    var d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
    var tile = function (n, l) { return '<div><b class="num">' + n + '</b><span>' + l + '</span></div>'; };
    return '<div class="count" role="timer" aria-live="off">' + tile(d, d === 1 ? 'day' : 'days') + tile(h, 'hours') + tile(m, 'mins') + tile(s, 'secs') + '</div>';
  }
  function homeView() {
    var m = me();
    if (!m) return '<p class="muted">Loading…</p>';
    var opens = Date.parse(state.opensAt);
    var open = state.phase === 'open';
    var t = m.team;
    var html = scene(false) + '<h1 class="xtitle">Christmas Eve Golf</h1><p class="xdate">Thursday 24 December</p>' +
      weatherPill() + '<p class="hello">Hi ' + esc(m.name) + '.</p>';

    if (!open) {
      html += '<section class="xcard"><h2>' + (m.organiser ? 'The app opens for players in' : 'The app opens in') + '</h2>' +
        '<div id="countdown">' + countdownTiles(opens) + '</div>' +
        '<p class="muted small">Wednesday 23 December. ' + (m.organiser ? 'Players see this page until then. You can explore everything now.' :
          'That’s when you’ll see your teammates, the draw and your scorecard.') + '</p></section>';
    }

    if (t.tee) {
      html += '<section class="xcard tee"><span class="muted small">Your tee time</span><b class="teetime num">' + teeLabel(t.tee) + '</b>' +
        '<p>Thursday 24 December at ' + esc(state.course ? state.course.name : 'the course') + '. Get there in good time to warm up.</p>' +
        (open && teeAt(t.tee) > now() ? '<div id="teeoff">' + countdownTiles(teeAt(t.tee)) + '</div>' : '') + '</section>';
    }

    if ((open || m.organiser) && full()) {
      html += '<h2 class="teamsh">The teams</h2><div class="teams">' + ev().teams.slice().sort(function (x, y) { return x.tee < y.tee ? -1 : 1; }).map(function (x) {
          var members = ev().players.filter(function (p) { return p.team === x.id; });
          return '<section class="tcard ' + x.id + (x.id === t.id ? ' mine' : '') + '" style="background:' + x.colour + ';color:' + x.ink + '">' +
            '<div class="thead"><b>' + esc(x.name) + '</b><span class="num">Tee ' + teeLabel(x.tee) + '</span></div><ul>' + members.map(function (p) {
              return '<li>' + esc(p.name) + (p.id === x.captain ? ' <small>captain</small>' : '') + (p.id === m.id ? ' <small>you</small>' : '') + '</li>';
            }).join('') + '</ul></section>';
        }).join('') + '</div>';
    }

    var hat = t.name.toLowerCase();
    html += '<section class="xcard colour"><div class="swatch ' + t.id + '" style="background:' + t.colour + '"></div>' +
      '<div class="ctext"><span class="muted small">Your team colour</span><b>' + esc(t.name) + '</b></div>' +
      '<button type="button" class="info" data-act="info" aria-expanded="' + ui.info + '" aria-controls="hatinfo" aria-label="What this means for you">i</button>' +
      '<div id="hatinfo" class="infobox"' + (ui.info ? '' : ' hidden') + '><b>Buy a ' + hat + ' hat</b>' +
      'Everyone should get a ' + hat + ' hat (a beanie or a cap) to wear on Christmas Eve, so the teams can be told apart on the course. ' +
      'Try to wear ' + hat + ' wherever else you can too. It’s winter golf, so we know you’re unlikely to have a coat in your team colour.' +
      (open ? '' : ' Keep your colour to yourself: teams are revealed on 23 December.') + '</div></section>';

    html += courseCard();

    if (open || m.organiser) {
      html += '<a class="btn" href="#/card">Enter my scores</a><a class="btn ghost" href="#/board">Leaderboard</a>' +
        (m.organiser ? '<a class="btn ghost" href="#/admin">Organiser tools</a>' : '');
    }
    html += '<a class="btn ghost chatbtn" href="#/chat">Group chat <span class="badge" id="homechatbadge"' + (unread() ? '' : ' hidden') + '>' + unread() + ' new</span></a>';
    html += '<button class="linkbtn" type="button" data-act="logout">Log out</button>';
    return html;
  }
  setInterval(function () {
    var r = route().name;
    if (r !== 'home' || !state || !state.opensAt) return;
    var c = document.getElementById('countdown');
    if (c) {
      c.innerHTML = countdownTiles(Date.parse(state.opensAt));
      if (state.phase !== 'open' && now() >= Date.parse(state.opensAt)) refresh();
    }
    var tee = document.getElementById('teeoff');
    if (tee && state.me && state.me.team.tee) tee.innerHTML = countdownTiles(teeAt(state.me.team.tee));
  }, 1000);

  /* ---------- leaderboard and matches ---------- */
  function leaderboard(tv) {
    var st = S.standings(ev(), scores(), bonus(), contestsState());
    var decided = st.rows.reduce(function (a, r) { return a + r.wonTotal; }, 0);
    var rows = st.rows.map(function (r) {
      var t = team(r.id);
      return '<div data-flip="' + r.id + '" class="team ' + r.id + '" style="background:' + t.colour + ';color:' + t.ink + '">' +
        '<div class="pos">' + r.rank + '</div>' +
        '<div><div class="nm">' + esc(r.name) + '</div>' +
        '<div class="det">Scramble ' + fmt(r.live.scramble) + (st.scramble.final ? '' : ' (live)') +
        ' · Pairs ' + fmt(r.live.alt) + ' · Singles ' + fmt(r.live.single) + (st.bonus.length ? ' · Bonus ' + fmt(r.won.bonus) : '') + (st.contests.some(function (c) { return c.rows.length; }) ? ' · Contests ' + fmt(r.live.contest) : '') + '</div></div>' +
        '<div class="pts"><b>' + fmt(r.wonTotal) + '</b><span>as it stands ' + fmt(r.liveTotal) + '</span></div></div>';
    }).join('');
    var html = (tv ? '<h1>Leaderboard</h1>' : boardTabs('board')) +
      '<p class="progress">' + fmt(decided) + ' of ' + fmt(st.totalPoints) + ' points decided' + (st.bonusPoints ? ', including ' + fmt(st.bonusPoints) + ' bonus' : '') +
      '. Big number is points won; “as it stands” counts every match as it is right now.</p>' +
      '<div class="board">' + rows + '</div>';
    if (tv) return html;

    html += '<h2>Scramble · holes 1–6</h2><div class="tablewrap"><table><thead><tr><th>Team</th>' +
      ev().scramble.holes.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '<th>Tot</th><th>Pts</th></tr></thead><tbody>' +
      '<tr class="parrow"><td>Par</td>' + ev().scramble.holes.map(function (h) { return '<td>' + parOf(h) + '</td>'; }).join('') +
      '<td>' + ev().scramble.holes.reduce(function (a, h) { return a + parOf(h); }, 0) + '</td><td></td></tr>' +
      st.scramble.teams.map(function (t) {
        return '<tr><td>' + dot(t.id) + esc(team(t.id).name) + '</td>' +
          ev().scramble.holes.map(function (h) { return '<td>' + (t.holes[h] !== undefined ? mark(t.holes[h], parOf(h)) : '–') + '</td>'; }).join('') +
          '<td><b>' + (t.played ? t.total : '–') + '</b></td><td>' + fmt(t.points) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="small muted">' + (st.scramble.final ? 'Scramble complete. Points are final.' :
        st.scramble.comparedHoles ? 'Live points compare the ' + st.scramble.comparedHoles + ' hole' + (st.scramble.comparedHoles > 1 ? 's' : '') + ' every team has finished.' : 'Waiting for the first scores.') + '</p>';
    if (st.bonus.length) {
      html += '<h2>Bonus points</h2><div class="tablewrap"><table><tbody>' + st.bonus.map(function (b) {
        return '<tr><td>' + dot(b.team) + esc(b.label) + '</td><td>' + esc(team(b.team).name) + '</td><td><b>' + fmt(b.points) + '</b></td></tr>';
      }).join('') + '</tbody></table></div>';
    }
    st.contests.forEach(function (c) {
      html += '<h2>' + esc(c.name) + ' · hole ' + c.hole + '</h2>' + contestTable(c, 5) +
        '<p class="small muted">' + (c.closed ? 'Winner confirmed.' : c.rows.length ? 'Leader gets ' + fmt(c.points) + ' point' + (c.points === 1 ? '' : 's') + ' once Joe confirms the winner.' : '') + '</p>';
    });
    var inPlay = st.matches.filter(function (m) { return m.started && !m.finished; });
    var allDone = st.matches.every(function (m) { return m.finished; });
    html += '<h2>Matches in play</h2>' + (inPlay.length ? inPlay.map(matchCard).join('') :
      '<p class="muted">' + (allDone ? 'All matches are finished. Tap Matches above for every result.' : 'No matches in play right now. Pairs start on hole 7.') + '</p>');
    return html;
  }
  function boardTabs(which) {
    return '<h1 class="sr">' + (which === 'board' ? 'Leaderboard' : 'Matches') + '</h1><div class="seg boardseg" role="group" aria-label="Show">' +
      '<button type="button" data-boardtab="board" aria-pressed="' + (which === 'board') + '">Standings</button>' +
      '<button type="button" data-boardtab="matches" aria-pressed="' + (which === 'matches') + '">Matches</button></div>';
  }
  function matchCard(m) {
    var strip = m.holes.map(function (h) {
      var q = h.a.state === 'disputed' || h.b.state === 'disputed';
      var wt = h.winner === 'a' ? m.teamA : h.winner === 'b' ? m.teamB : null;
      var cls = (q ? 'q' : h.winner === 'halved' ? 'h' : wt ? 'w w-' + wt : '') + (h.dead ? ' dead' : '');
      var tip = 'Hole ' + h.hole + ': ' + (q ? 'scores don’t match' : h.dead ? 'played after the match was decided' : h.winner === 'halved' ? 'halved' : wt ? team(wt).name + ' won' : 'not played');
      return '<i class="' + cls + '" title="' + tip + '"' + (wt ? ' style="background:' + team(wt).colour + '"' : '') + '></i>';
    }).join('');
    return '<div class="match"><div class="sides"><div>' + dot(m.teamA) + names(m.a) + '</div><div class="vs">v</div><div class="b">' + names(m.b) + dot(m.teamB) + '</div></div>' +
      '<div class="st"><span>' + esc(m.text) + (m.disputed ? ' <span class="flag">check score</span>' : '') + '</span><span class="strip" aria-hidden="true">' + strip + '</span></div></div>';
  }
  function matchesView() {
    var st = S.standings(ev(), scores(), bonus(), contestsState());
    return boardTabs('matches') + '<h2>Alternate shot · holes 7–12</h2>' + st.matches.filter(function (m) { return m.kind === 'alt'; }).map(matchCard).join('') +
      '<h2>Singles · holes 13–18</h2>' + st.matches.filter(function (m) { return m.kind === 'single'; }).map(matchCard).join('');
  }

  /* ---------- my card ---------- */
  function sectionsFor(pid) {
    var cap = captainTeam(pid);
    var out = [{ id: 'scramble', label: 'Scramble', holes: '1–6', can: !!cap }];
    var alt = ev().alternate.matches.find(function (m) { return m.a.indexOf(pid) >= 0 || m.b.indexOf(pid) >= 0; });
    var sing = ev().singles.matches.find(function (m) { return m.a.indexOf(pid) >= 0 || m.b.indexOf(pid) >= 0; });
    if (alt) out.push({ id: 'alt', label: 'Pairs', holes: '7–12', match: alt });
    if (sing) out.push({ id: 'single', label: 'Singles', holes: '13–18', match: sing });
    return out;
  }
  function firstOpenHole(holes, has) {
    for (var i = 0; i < holes.length; i++) if (!has(holes[i])) return holes[i];
    return holes[holes.length - 1];
  }
  function defaultSeg(pid, sc) {
    var cap = captainTeam(pid);
    if (cap && ev().scramble.holes.some(function (h) { return !(sc.scramble[cap.id] && sc.scramble[cap.id][h]); })) return 'scramble';
    if (ev().alternate.holes.some(function (h) { return !(sc.alt[pid] && sc.alt[pid][h]); })) return 'alt';
    return 'single';
  }
  function cardView() {
    var pid = me().id, p = player(pid), t = team(p.team);
    var sc = scores();
    var secs = sectionsFor(pid);
    if (!ui.seg) ui.seg = defaultSeg(pid, sc);
    var html = '<h1>' + esc(p.name) + '</h1><p class="muted">' + dot(t.id) + esc(t.name) + (captainTeam(pid) ? ', captain' : '') + '</p>';
    if (state.locked) html += '<div class="warn"><b>Scores are locked</b>The organiser has locked scoring. Ask Joe if something needs changing.</div>';
    html += '<div class="seg" role="group" aria-label="Part of the round">' + secs.map(function (s) {
      return '<button type="button" data-seg="' + s.id + '" aria-pressed="' + (ui.seg === s.id) + '">' + s.label + '<small>Holes ' + s.holes + '</small></button>';
    }).join('') + '</div>';
    var sec = secs.find(function (s) { return s.id === ui.seg; }) || secs[0];
    html += sec.id === 'scramble' ? scrambleSection(pid, t, sc, sec.can) : matchSection(pid, sec, sc);
    return html;
  }
  function holePicker(kind, holes, cell) {
    return '<div class="holes" role="group" aria-label="Holes">' + holes.map(function (h) {
      var c = cell(h);
      return '<button type="button" data-hole="' + h + '" aria-pressed="' + (ui.hole[kind] === h) + '" class="' + (c.cls || '') + (ui.justSaved === kind + h ? ' saved' : '') + '" aria-label="Hole ' + h + (typeof c.v === 'number' ? ', ' + c.v + ', ' + nameOf(c.v, parOf(h)) : '') + '">' +
        '<small>' + h + '</small><b>' + mark(c.v, parOf(h)) + '</b></button>';
    }).join('') + '</div>';
  }
  function stepper(kind, hole, start) {
    var k = kind + hole;
    if (ui.draft[k] === undefined) ui.draft[k] = start;
    return '<div class="stepper"><button type="button" data-step="-1" aria-label="One less">−</button>' +
      '<output aria-live="polite">' + ui.draft[k] + '</output>' +
      '<button type="button" data-step="1" aria-label="One more">+</button></div>' +
      '<div class="sname ' + S.scoreName(ui.draft[k], parOf(hole)).key + '" id="sname">' + nameOf(ui.draft[k], parOf(hole)) + '</div>';
  }
  function scrambleSection(pid, t, sc, can) {
    var holes = ev().scramble.holes;
    var mine = sc.scramble[t.id] || {};
    if (!ui.hole.scramble) ui.hole.scramble = firstOpenHole(holes, function (h) { return mine[h]; });
    var h = ui.hole.scramble;
    var total = holes.reduce(function (a, x) { return a + (mine[x] ? mine[x].s : 0); }, 0);
    var parPlayed = holes.reduce(function (a, x) { return a + (mine[x] ? parOf(x) : 0); }, 0);
    var html = '<div class="status">' + esc(t.name) + ' scramble: ' + (total ? total + ' <span class="topar">(' + vsPar(total, parPlayed) + ')</span>' : '–') + '</div>' +
      '<p class="muted small">One score per team. Lowest total over 6 holes takes 3 points, then 2, 1 and 0.</p>' +
      holePicker('scramble', holes, function (x) { return { v: mine[x] ? mine[x].s : '', cls: mine[x] ? 'done' : '' }; });
    var ldCard = (ev().contests || []).some(function (c) { return c.id === 'ld' && c.hole === h; }) ? contestCard('ld') : '';
    if (!can) return html + '<div class="note">' + esc(player(t.captain).name) + ', your captain, enters the scramble. Your own scoring starts on hole 7.</div>' + ldCard;
    var cur = mine[h];
    html += '<div class="entry"><h3>Hole ' + h + '</h3>' + holeLine(h) + '<div class="who">Team score for ' + esc(t.name) + '</div>' +
      stepper('scramble', h, cur ? cur.s : parOf(h)) +
      '<button class="btn" type="button" data-save="scramble">' + (cur ? 'Update hole ' + h : 'Save hole ' + h) + '</button>' +
      (cur ? '<button class="linkbtn" type="button" data-clear="scramble">Clear hole ' + h + '</button>' : '') + '</div>';
    html += '<h2>Card</h2><div class="tablewrap"><table><thead><tr><th>Hole</th><th>Par</th><th>Score</th><th></th></tr></thead><tbody>' +
      holes.map(function (x) {
        var v = mine[x] ? mine[x].s : null;
        return '<tr><td>' + x + '</td><td class="muted">' + parOf(x) + '</td><td>' + (v === null ? '–' : mark(v, parOf(x))) + '</td><td class="small">' + (v === null ? '' : nameOf(v, parOf(x))) + '</td></tr>';
      }).join('') + '</tbody></table></div>' + legend;
    return html + ldCard + pendingNote();
  }
  function matchSection(pid, sec, sc) {
    var kind = sec.id, m = sec.match;
    var r = S.match(ev(), kind, m, sc);
    var mySide = m.a.indexOf(pid) >= 0 ? 'a' : 'b';
    var oppSide = mySide === 'a' ? 'b' : 'a';
    var us = m[mySide], them = m[oppSide];
    var partner = kind === 'alt' ? us.filter(function (x) { return x !== pid; })[0] : null;
    var cfg = kind === 'alt' ? ev().alternate : ev().singles;
    var map = kind === 'alt' ? sc.alt : sc.single;
    var myEntry = function (h) { return map[pid] && map[pid][h]; };
    if (!ui.hole[kind]) ui.hole[kind] = firstOpenHole(cfg.holes, myEntry);
    var h = ui.hole[kind];

    var html = '<div class="status">' + esc(r.text) + '</div>' +
      '<p class="vsline">' + dot(r[mySide === 'a' ? 'teamA' : 'teamB']) + names(us) + ' <span class="muted">v</span> ' + names(them) + dot(r[mySide === 'a' ? 'teamB' : 'teamA']) + '</p>' +
      '<p class="muted small">' + (kind === 'alt' ? 'Alternate shot. You and ' + esc(player(partner).name) + ' both enter your pair’s score. If they don’t match, the hole is held until you agree.' :
        'Singles match play. Enter your own score; ' + esc(player(them[0]).name) + ' enters theirs.') + ' 1 point.</p>' +
      (r.finished ? '<div class="note done"><b>Match over: ' + esc(r.text) + '.</b> No need to enter any more holes for this match.</div>' : '') +
      (r.held ? '<div class="note">Hole ' + r.held + ' isn’t settled yet, so later holes don’t count until it is.</div>' : '');
    html += holePicker(kind, cfg.holes, function (x) {
      var hr = r.holes.find(function (y) { return y.hole === x; });
      var e = myEntry(x);
      if (hr[mySide].state === 'disputed') return { v: e ? e.s : '!', cls: 'q' };
      return { v: e ? e.s : '', cls: e ? 'done' : '' };
    });

    var hr = r.holes.find(function (y) { return y.hole === h; });
    var mine = hr[mySide], theirs = hr[oppSide];
    var e = myEntry(h);
    var partnerVal = partner ? mine.entries[us.indexOf(partner)] : null;
    var box = '<div class="entry"><h3>Hole ' + h + '</h3>' + holeLine(h);
    if (kind === 'alt' && mine.state === 'disputed') {
      box += '<div class="warn"><b>Scores don’t match</b>You entered ' + e.s + '. ' + esc(player(partner).name) + ' entered ' + partnerVal + '. Agree the score, then one of you changes it.</div>' +
        '<div class="compare"><div><span class="muted small">You</span><b>' + e.s + '</b></div><div><span class="muted small">' + esc(player(partner).name) + '</span><b>' + partnerVal + '</b></div></div>' +
        '<button class="btn" type="button" data-set="' + partnerVal + '">Change mine to ' + partnerVal + '</button>' +
        '<button class="btn ghost" type="button" data-act="keep">Keep ' + e.s + '. ' + esc(player(partner).name) + ' needs to change theirs</button>';
    } else {
      var hasPartner = partnerVal !== null && partnerVal !== undefined;
      box += '<div class="who">' + (kind === 'alt' ? 'Your pair’s score' : 'Your score') + '</div>' + stepper(kind, h, e ? e.s : (hasPartner ? partnerVal : parOf(h)));
      if (kind === 'alt' && !e && hasPartner) box += '<div class="note">' + esc(player(partner).name) + ' entered ' + partnerVal + '. Save to confirm it.</div>';
      if (kind === 'alt' && e && mine.state === 'one') box += '<div class="note">Waiting for ' + esc(player(partner).name) + ' to confirm.</div>';
      if (kind === 'alt' && mine.state === 'agreed') box += '<div class="note">' + esc(player(partner).name) + ' agrees.</div>';
      box += '<button class="btn" type="button" data-save="' + kind + '">' + (e ? 'Update hole ' + h : 'Save hole ' + h) + '</button>' +
        (e ? '<button class="linkbtn" type="button" data-clear="' + kind + '">Clear hole ' + h + '</button>' : '');
    }
    var oppText = theirs.state === 'none' ? 'not entered yet' : theirs.state === 'disputed' ? 'their scores don’t match yet' : String(theirs.value) + (theirs.state === 'one' ? ' (not confirmed)' : '');
    box += '<p class="small muted" style="text-align:center;margin:12px 0 0">' + names(them) + ': ' + oppText +
      (hr.winner ? ' · ' + (hr.winner === 'halved' ? 'Hole halved' : hr.winner === mySide ? 'You won the hole' : 'You lost the hole') : '') + '</p></div>';
    html += box + '<h2>Card</h2><div class="tablewrap"><table><thead><tr><th>Hole</th><th>Par</th><th>' + (kind === 'alt' ? 'Us' : esc(me().name)) + '</th><th>' + (kind === 'alt' ? 'Them' : esc(player(them[0]).name)) + '</th><th>Hole</th></tr></thead><tbody>' +
      r.holes.map(function (x) {
        var cellv = function (s) { return s.state === 'disputed' ? '<span class="flag">check</span>' : s.value === null ? '–' : mark(s.value, parOf(x.hole)); };
        var res = x.winner === null ? '' : x.winner === 'halved' ? 'Halved' : x.winner === mySide ? 'Won' : 'Lost';
        return '<tr><td>' + x.hole + '</td><td class="muted">' + parOf(x.hole) + '</td><td>' + cellv(x[mySide]) + '</td><td>' + cellv(x[oppSide]) + '</td><td>' + res + '</td></tr>';
      }).join('') + '</tbody></table></div>' + legend;
    (ev().contests || []).forEach(function (c) { if (c.hole === h && cfg.holes.indexOf(c.hole) >= 0) html += contestCard(c.id); });
    return html + pendingNote();
  }
  function pendingNote() {
    if (!queue.length) return '';
    return '<div class="note">' + queue.length + ' score' + (queue.length > 1 ? 's' : '') + ' saved on this phone. ' +
      (online && live ? 'Sending now.' : 'They’ll send automatically when you have signal.') + '</div>';
  }

  /* ---------- organiser ---------- */
  var admin = { data: null, err: '', kind: 'scramble' };
  function loadAdmin() {
    api('/api/admin/overview').then(function (d) { admin.data = d; admin.err = ''; render(); })
      .catch(function (e) { admin.err = e.status === 401 ? 'Only the organiser can see this page.' : 'No connection to the server.'; render(); });
  }
  function adminView() {
    if (!admin.data) return '<h1>Organiser</h1><p class="' + (admin.err ? 'err' : 'muted') + '">' + esc(admin.err || 'Loading…') + '</p>';
    var d = admin.data;
    var opts = function (kind) {
      if (kind === 'scramble') return ev().teams.map(function (t) { return '<option value="' + t.id + '">' + esc(t.name) + '</option>'; }).join('');
      return ev().players.map(function (p) { return '<option value="' + p.id + '">' + esc(p.name) + ' (' + esc(team(p.team).name) + ')</option>'; }).join('');
    };
    var kind = admin.kind;
    var holes = kind === 'scramble' ? ev().scramble.holes : kind === 'alt' ? ev().alternate.holes : ev().singles.holes;
    var opensDay = new Date(d.opensAt).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    var storage = !d.diskSet ? '<div class="warn"><b>Scores aren’t on a permanent disk</b>DATA_DIR isn’t set, so scores and bonus points are lost whenever the server restarts or redeploys.</div>' :
      (d.dataSince >= d.startedAt - 5000 ? '<div class="warn"><b>Saved data was empty when the server last started</b>If this happened after a redeploy, the disk isn’t keeping data: check the disk is attached at /var/data.</div>' : '');
    return '<h1>Organiser</h1><p class="muted">Only you can see this. It can change any score.</p>' + storage +
      '<h2>Player access</h2><div class="form"><p style="margin:0">' + (d.open ? '<b>Open.</b> Players can see the full app' + (d.forceOpen ? ' (opened early by you)' : '') + '.' :
        '<b>Countdown.</b> Players see the Christmas page and their colour until ' + esc(opensDay) + '.') + '</p>' +
      (d.forceOpen ? '<button class="btn ghost" type="button" data-admin="close">Back to the countdown</button>' :
        (d.open ? '' : '<button class="btn ghost" type="button" data-admin="open">Open the app to everyone now</button>')) +
      '<button class="btn ghost" type="button" data-copy="' + esc(d.tvLink) + '">Copy clubhouse screen link</button></div>' +
      '<h2>Scoring</h2><div class="form"><p style="margin:0">' + (d.locked ? '<b>Locked.</b> Players can’t change scores.' : 'Players can enter scores.') + '</p>' +
      '<button class="btn ' + (d.locked ? '' : 'ghost') + '" type="button" data-admin="lock">' + (d.locked ? 'Unlock scores' : 'Lock all scores') + '</button>' +
      '<button class="btn ghost" type="button" data-admin="csv">Download results (CSV)</button></div>' +
      '<h2>Bonus points</h2><p class="small muted">For longest drive, closest to the pin or anything else you award on the day. They go straight onto the leaderboard.</p>' +
      '<form class="form" id="bonusform"><label>Award<input name="label" maxlength="60" placeholder="Longest drive, hole 4" required></label>' +
      '<div class="row2"><label>Team<select name="team">' + opts('scramble') + '</select></label>' +
      '<label>Points<select name="points"><option>0.5</option><option selected>1</option><option>1.5</option><option>2</option><option>3</option></select></label></div>' +
      '<button class="btn" type="submit">Add bonus points</button></form>' +
      (bonus().length ? '<div class="tablewrap" style="margin-top:10px"><table><tbody>' + bonus().map(function (b) {
        return '<tr><td>' + dot(b.team) + esc(b.label) + '</td><td><b>' + fmt(b.points) + '</b></td><td><button type="button" class="linkbtn" style="margin:0;padding:4px 0" data-unbonus="' + b.id + '">Remove</button></td></tr>';
      }).join('') + '</tbody></table></div>' : '') +
      S.contestResults(ev(), contestsState()).map(function (c) {
        var st = (state.contests || {})[c.id] || {};
        return '<h2>' + esc(c.name) + ' · hole ' + c.hole + '</h2><div class="form">' +
          (c.type === 'drive' ? '<p style="margin:0" class="small">' + (st.tee ? 'Tee set by ' + esc(st.tee.by || '') + ' (±' + Math.round(st.tee.acc) + ' m). Pat or you can set it from the hole ' + c.hole + ' card.' :
            'Tee not set. Pat or you can set it standing on the tee, from the hole ' + c.hole + ' card. Until then players can mark their own tee.') + '</p>' +
            (st.tee ? '<button class="btn ghost" type="button" data-admin-ct="clear-tee" data-cid="' + c.id + '">Clear the tee position</button>' : '') : '') +
          (c.rows.length ? '<div class="tablewrap"><table><tbody>' + c.rows.map(function (r, i) {
            return '<tr><td>' + (i + 1) + '. ' + dot(r.team) + esc(player(r.player).name) + '</td><td><b>' + (c.type === 'drive' ? r.value + ' yds' + (r.teeFrom === 'own' ? ' <small class="muted">own tee</small>' : '') : feetLabel(r.value)) + '</b></td>' +
              '<td><button type="button" class="linkbtn" style="margin:0;padding:4px 0" data-admin-ct="remove" data-cid="' + c.id + '" data-pid="' + r.player + '">Remove</button></td></tr>';
          }).join('') + '</tbody></table></div>' : '<p class="small muted" style="margin:0">No entries yet.</p>') +
          '<button class="btn ' + (c.closed ? 'ghost' : '') + '" type="button" data-admin-ct="' + (c.closed ? 'open' : 'close') + '" data-cid="' + c.id + '"' + (c.rows.length || c.closed ? '' : ' disabled') + '>' +
          (c.closed ? 'Reopen entries' : 'Confirm the winner' + (c.leaders.length ? ': ' + c.leaders.map(function (r) { return esc(player(r.player).name); }).join(' and ') : '')) + '</button></div>';
      }).join('') +
      '<h2>Correct a score</h2><form class="form" id="fix">' +
      '<label>Part<select name="kind" id="fixkind"><option value="scramble"' + (kind === 'scramble' ? ' selected' : '') + '>Scramble, holes 1–6 (team)</option><option value="alt"' + (kind === 'alt' ? ' selected' : '') + '>Alternate shot, holes 7–12 (player’s entry)</option><option value="single"' + (kind === 'single' ? ' selected' : '') + '>Singles, holes 13–18</option></select></label>' +
      '<label>' + (kind === 'scramble' ? 'Team' : 'Player') + '<select name="key">' + opts(kind) + '</select></label>' +
      '<div class="row2"><label>Hole<select name="hole">' + holes.map(function (h) { return '<option>' + h + '</option>'; }).join('') + '</select></label>' +
      '<label>Score (blank clears)<input name="s" type="number" inputmode="numeric" min="1" max="15"></label></div>' +
      '<button class="btn" type="submit">Save correction</button></form>' +
      '<p class="small muted">For alternate shot, correct both partners’ entries so they match.</p>' +
      '<h2>Player logins</h2><p class="small muted">' + (d.fixedPins ? 'PINs are fixed and won’t change. ' : 'PINs aren’t fixed yet: set PLAYER_PINS in Render to stop them changing. ') + 'Give each player their PIN. They pick their name and type it in. Or send them their own link, which logs them straight in.</p>' +
      '<div class="tablewrap"><table><thead><tr><th>Player</th><th>PIN</th><th>Link</th></tr></thead><tbody>' +
      d.logins.map(function (l) {
        return '<tr><td>' + dot(l.team) + esc(l.name) + (l.captain ? ' <small class="muted">captain</small>' : '') + (l.organiser ? ' <small class="muted">organiser</small>' : '') + '</td><td class="num"><b>' + l.pin + '</b></td>' +
          '<td><button type="button" class="linkbtn" style="margin:0;padding:4px 0" data-copy="' + esc(l.link) + '">Copy link</button></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<h2>Activity</h2><ul class="log">' + (d.log.length ? d.log.map(function (x) {
        var tm = new Date(x.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        return '<li><b>' + tm + '</b> ' + esc(x.by) + ': ' + esc(x.what) + (x.hole ? ', hole ' + x.hole + ' ' + (x.from === null ? '' : x.from + ' → ') + (x.to === null ? 'cleared' : x.to) : '') + '</li>';
      }).join('') : '<li class="muted">Nothing yet.</li>') + '</ul>' +
      '<h2>Start again</h2><div class="form"><p style="margin:0" class="small">Clears every score and bonus award. A backup copy is kept on the server.</p>' +
      '<button class="btn danger" type="button" data-admin="reset">Clear all scores</button></div>' +
      '<h2>Chat</h2><div class="form"><p style="margin:0" class="small">You can delete any message from the Chat screen. This clears all of them.</p>' +
      '<button class="btn ghost" type="button" data-admin="chatclear">Clear the chat</button></div>';
  }

  /* ---------- router ---------- */
  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var parts = h.split('/').filter(Boolean);
    return { name: parts[0] || 'home', arg: parts[1] };
  }
  function render() {
    setSync();
    var r = route();
    var tv = r.name === 'tv';
    var isFull = !!full();
    var m = me();
    document.body.classList.toggle('tv', tv);
    document.body.classList.toggle('xmas', !tv && (r.name === 'home' || r.name === 'login' || !auth));
    document.getElementById('tabs').hidden = !(auth && auth.token && isFull);
    var tab = { home: 'home', board: 'board', matches: 'board', card: 'card', chat: 'chat' }[r.name] || '';
    document.querySelectorAll('.tabs a').forEach(function (a) {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });

    var html;
    if (tv) html = isFull ? leaderboard(true) : '<h1>Loading…</h1>';
    else if (!auth || !auth.token) html = loginView();
    else if (!state) html = '<p class="muted">Loading…</p>';
    else if (r.name === 'chat' && m) html = chatView();
    else if (r.name === 'admin' && m && m.organiser && isFull) html = adminView();
    else if (!isFull || r.name === 'home' || r.name === 'login' || r.name === 'admin') html = homeView();
    else if (r.name === 'matches') html = matchesView();
    else if (r.name === 'board') html = leaderboard(false);
    else if (r.name === 'card') html = cardView();
    else html = homeView();
    document.body.classList.toggle('chatting', r.name === 'chat');
    // keep anything half-typed when live updates redraw the page
    var keep = {}, focusId = document.activeElement && app.contains(document.activeElement) ? document.activeElement.id || document.activeElement.name : null, sel = null;
    var here = r.name + '/' + (r.arg || ''), same = render.last === here; render.last = here;
    if (!same) focusId = null;
    if (same) app.querySelectorAll('input, textarea').forEach(function (el) { if (el.type !== 'submit' && el.id !== 'chatin' && (el.id || el.name)) keep[el.id || el.name] = el.value; });
    if (focusId && document.activeElement.selectionStart !== undefined) { try { sel = [document.activeElement.selectionStart, document.activeElement.selectionEnd]; } catch (e) {} }
    var y = window.scrollY;
    var before = {};
    if (same) app.querySelectorAll('[data-flip]').forEach(function (el) { before[el.dataset.flip] = { top: el.getBoundingClientRect().top, pts: (el.querySelector('.pts b') || {}).textContent }; });
    app.innerHTML = html;
    if (!same && !reduceMotion) { app.classList.remove('enter'); void app.offsetWidth; app.classList.add('enter'); }
    if (same && !reduceMotion) app.querySelectorAll('[data-flip]').forEach(function (el) {
      var b = before[el.dataset.flip]; if (!b) return;
      var dy = b.top - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 2) el.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 450, easing: 'cubic-bezier(.2,.8,.2,1)' });
      var pb = el.querySelector('.pts b'); if (pb && b.pts !== undefined && pb.textContent !== b.pts) pb.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(1)' }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
    Object.keys(keep).forEach(function (k) { var el = document.getElementById(k) || app.querySelector('[name="' + k + '"]'); if (el && keep[k] !== '' && el.value === '' ) el.value = keep[k]; });
    var ci = document.getElementById('chatin'); if (ci && ui.chatDraft && !ci.value) ci.value = ui.chatDraft;
    if (focusId) { var f = document.getElementById(focusId) || app.querySelector('[name="' + focusId + '"]'); if (f) { f.focus({ preventScroll: true }); if (sel) try { f.setSelectionRange(sel[0], sel[1]); } catch (e) {} } }
    window.scrollTo(0, y);
    updateBadge();
  }
  var lastRoute = null;
  function onHash() {
    var r = route();
    if (r.name === 'k' && r.arg) {
      var token = r.arg;
      auth = { token: token };
      api('/api/state').then(function (s) {
        LS.set('auth', auth); queue = []; LS.set('queue', []); ui.seg = null; ui.hole = {};
        setState(s); connect(); location.replace('#/');
      }).catch(function (e) {
        auth = LS.get('auth', null);
        toast(e.status === 401 ? 'That login link isn’t valid. Ask Joe for yours.' : 'No signal. Open your link again when you have a connection.');
        location.replace('#/login');
      });
      return;
    }
    if (r.name === 'tv' && r.arg) {
      if (!auth || auth.key !== r.arg) { auth = { key: r.arg }; state = null; refresh().then(connect); }
    } else if (auth && auth.key) {
      auth = LS.get('auth', null); state = LS.get('state', null); refresh(); connect();
    }
    if (r.name === 'admin') { admin.data = null; loadAdmin(); }
    if (!auth && !(r.name === 'tv')) loadRoster();
    var key = r.name + '/' + (r.arg || '');
    render();
    if (key !== lastRoute) {
      lastRoute = key;
      render.seenChat = null;
      if (r.name === 'chat') { render(); markRead(); updateBadge(); loadChat(); scrollChat(true); }
      else { window.scrollTo(0, 0); app.focus({ preventScroll: true }); }
    }
  }
  window.addEventListener('hashchange', onHash);

  /* ---------- taps ---------- */
  app.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    var d = b.dataset;
    if (d.player) { ui.loginPlayer = d.player; ui.pin = ''; ui.loginErr = ''; render(); return; }
    if (d.key) {
      if (d.key === 'del') ui.pin = ui.pin.slice(0, -1); else if (ui.pin.length < 4) ui.pin += d.key;
      ui.loginErr = ''; render();
      if (ui.pin.length === 4) tryLogin();
      return;
    }
    if (d.act === 'back') { ui.loginPlayer = null; ui.pin = ''; ui.loginErr = ''; render(); return; }
    if (d.ct) {
      if (d.ct === 'remove') { if (!confirm('Remove your entry?')) return; contestPost({ contest: d.cid, action: 'remove' }); return; }
      var action = d.ct;
      getFix(function (fix, err) {
        if (err) { toast(err); render(); return; }
        var body = { contest: 'ld', action: action };
        if (action === 'ball') body.ball = fix; else body.tee = fix;
        contestPost(body, action !== 'set-tee');
      });
      return;
    }
    if (d.chatfilter) { ui.chatFilter = d.chatfilter; LS.set('chatFilter', d.chatfilter); render(); scrollChat(true); return; }
    if (d.boardtab) { location.hash = d.boardtab === 'matches' ? '#/matches' : '#/board'; return; }
    if (d.act === 'wx') { ui.wx = !ui.wx; render(); var wb = app.querySelector('.wx'); if (wb) wb.focus(); return; }
    if (d.act === 'guide') { ui.guide = !ui.guide; render(); var gb = app.querySelector('[data-act="guide"]'); if (gb) gb.focus(); return; }
    if (d.act === 'info') { ui.info = !ui.info; render(); var ib = app.querySelector('.info'); if (ib) ib.focus(); return; }
    if (d.act === 'logout') {
      if (queue.length && !confirm(queue.length + ' scores haven’t synced yet. Log out anyway? They will be lost.')) return;
      logout(false); return;
    }
    if (d.act === 'keep') { toast('Kept. Ask your partner to change their score to match.'); return; }
    if (d.seg) { ui.seg = d.seg; render(); return; }
    if (d.hole) { ui.hole[ui.seg] = Number(d.hole); render(); return; }
    if (d.step) {
      var k = ui.seg + ui.hole[ui.seg];
      ui.draft[k] = Math.max(1, Math.min(15, (ui.draft[k] || parOf(ui.hole[ui.seg])) + Number(d.step)));
      var out = app.querySelector('.stepper output'); if (out) { out.textContent = ui.draft[k]; if (!reduceMotion) out.animate([{ transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 220, easing: 'ease-out' }); }
      var sn = document.getElementById('sname'), hp = parOf(ui.hole[ui.seg]);
      if (sn) { sn.textContent = nameOf(ui.draft[k], hp); sn.className = 'sname ' + S.scoreName(ui.draft[k], hp).key; }
      return;
    }
    if (d.save || d.clear || d.set) {
      if (state.locked) { toast('Scores are locked by the organiser.'); return; }
      var kind = ui.seg, hole = ui.hole[kind];
      var keyId = kind === 'scramble' ? captainTeam(me().id).id : me().id;
      var val = d.clear ? null : d.set ? Number(d.set) : ui.draft[kind + hole];
      delete ui.draft[kind + hole];
      ui.justSaved = kind + hole; setTimeout(function () { ui.justSaved = null; }, 900);
      addScore(kind, keyId, hole, val);
      if (d.save) {
        var holes = kind === 'scramble' ? ev().scramble.holes : kind === 'alt' ? ev().alternate.holes : ev().singles.holes;
        var i = holes.indexOf(hole);
        if (i < holes.length - 1) ui.hole[kind] = holes[i + 1];
        toast('Hole ' + hole + ' saved: ' + nameOf(val, parOf(hole)).toLowerCase() + (online && live ? '' : '. Saved on this phone; it will send when you have signal'));
      }
      render();
      return;
    }
    if (d.copy) {
      var txt = d.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { toast('Link copied'); })
        .catch(function () { prompt('Copy this link', txt); });
      return;
    }
    if (d.delmsg) {
      if (!confirm('Delete this message for everyone?')) return;
      api('/api/chat/delete', { method: 'POST', body: { id: d.delmsg } }).catch(function (er) { toast(er.status ? er.message : 'No signal. Try again in a moment.'); });
      return;
    }
    if (d.admin === 'chatclear') {
      if (!confirm('Clear every chat message for everyone? This can’t be undone.')) return;
      api('/api/admin/chat-clear', { method: 'POST' }).then(function () { toast('Chat cleared'); }).catch(function (er) { toast(er.message); });
      return;
    }
    if (d.adminCt) {
      if ((d.adminCt === 'remove' || d.adminCt === 'clear-tee') && !confirm(d.adminCt === 'remove' ? 'Remove this entry?' : 'Clear the tee position?')) return;
      api('/api/contest', { method: 'POST', body: { contest: d.cid, action: d.adminCt, player: d.pid } }).then(function (res) { setState(res.state); toast('Done'); })
        .catch(function (er) { toast(er.message); });
      return;
    }
    if (d.unbonus) {
      if (!confirm('Remove this bonus award?')) return;
      api('/api/admin/bonus/delete', { method: 'POST', body: { id: d.unbonus } }).then(function () { toast('Bonus removed'); loadAdmin(); }).catch(function (er) { toast(er.message); });
      return;
    }
    if (d.admin === 'open' || d.admin === 'close') {
      if (d.admin === 'open' && !confirm('Open the full app to all players now? They’ll see their teams and the draw.')) return;
      api('/api/admin/open', { method: 'POST', body: { open: d.admin === 'open' } }).then(function () { toast(d.admin === 'open' ? 'App open to everyone' : 'Back to the countdown'); loadAdmin(); }).catch(function (er) { toast(er.message); });
      return;
    }
    if (d.admin === 'lock') {
      api('/api/admin/lock', { method: 'POST', body: { locked: !admin.data.locked } }).then(loadAdmin).catch(function (er) { toast(er.message); });
      return;
    }
    if (d.admin === 'csv') {
      fetch('/api/admin/export.csv', { headers: { 'X-Token': auth.token } }).then(function (r) { return r.blob(); }).then(function (blob) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'christmas-eve-golf-results.csv';
        document.body.appendChild(a); a.click(); a.remove();
      }).catch(function () { toast('Download failed. Check your signal.'); });
      return;
    }
    if (d.admin === 'reset') {
      if (prompt('This clears every score and bonus award. Type RESET to confirm.') !== 'RESET') return;
      api('/api/admin/reset', { method: 'POST', body: { confirm: 'RESET' } }).then(function () { toast('All scores cleared'); loadAdmin(); }).catch(function (er) { toast(er.message); });
    }
  });
  app.addEventListener('input', function (e) {
    if (e.target.id !== 'chatin') return;
    ui.chatDraft = e.target.value;
    e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px';
  });
  app.addEventListener('keydown', function (e) {
    if (e.target.id === 'chatin' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); document.getElementById('chatform').requestSubmit(); }
  });
  app.addEventListener('change', function (e) { if (e.target.id === 'fixkind') { admin.kind = e.target.value; render(); } });
  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var f = new FormData(e.target);
    if (e.target.id === 'chatform') { var ta = document.getElementById('chatin'); var txt = ta.value; ta.value = ''; ui.chatDraft = ''; sendChat(txt); var nta = document.getElementById('chatin'); if (nta) { nta.value = ''; nta.style.height = ''; nta.focus(); } return; }
    if (e.target.id === 'pinform') {
      var feet = Number(f.get('ft') || 0) + Number(f.get('in') || 0) / 12;
      if (!(feet > 0)) { toast('Enter how far your ball is from the hole.'); return; }
      contestPost({ contest: 'ctp', action: 'pin', feet: feet }, true);
      return;
    }
    if (e.target.id === 'bonusform') {
      api('/api/admin/bonus', { method: 'POST', body: { label: f.get('label'), team: f.get('team'), points: Number(f.get('points')) } })
        .then(function () { toast('Bonus added'); loadAdmin(); }).catch(function (er) { toast(er.message); });
    } else if (e.target.id === 'fix') {
      api('/api/admin/score', { method: 'POST', body: { kind: f.get('kind'), key: f.get('key'), hole: Number(f.get('hole')), s: f.get('s') === '' ? null : Number(f.get('s')) } })
        .then(function () { toast('Correction saved'); loadAdmin(); }).catch(function (er) { toast(er.message); });
    }
  });

  /* ---------- start ---------- */
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (!auth && route().name !== 'tv' && route().name !== 'k') location.replace('#/login');
  onHash();
  if (auth && auth.token) { refresh(); connect(); loadChat(); }
})();

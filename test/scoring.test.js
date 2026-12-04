const test = require('node:test');
const assert = require('node:assert');
const ev = require('../event.js');
const S = require('../public/scoring.js');

const empty = () => ({ scramble: {}, alt: {}, single: {} });
const put = (map, key, hole, s) => { (map[key] = map[key] || {})[hole] = { s, ts: 1 }; };

test('place points: no ties', () => {
  const p = S.placePoints([{ id: 'a', total: 20 }, { id: 'b', total: 22 }, { id: 'c', total: 21 }, { id: 'd', total: 25 }], [3, 2, 1, 0]);
  assert.deepStrictEqual(p, { a: 3, c: 2, b: 1, d: 0 });
});

test('place points: two tied first share 2.5', () => {
  const p = S.placePoints([{ id: 'a', total: 20 }, { id: 'b', total: 20 }, { id: 'c', total: 21 }, { id: 'd', total: 25 }], [3, 2, 1, 0]);
  assert.deepStrictEqual(p, { a: 2.5, b: 2.5, c: 1, d: 0 });
});

test('place points: three tied second share 1, all tied share 1.5', () => {
  let p = S.placePoints([{ id: 'a', total: 19 }, { id: 'b', total: 20 }, { id: 'c', total: 20 }, { id: 'd', total: 20 }], [3, 2, 1, 0]);
  assert.deepStrictEqual(p, { a: 3, b: 1, c: 1, d: 1 });
  p = S.placePoints(['a', 'b', 'c', 'd'].map(id => ({ id, total: 24 })), [3, 2, 1, 0]);
  assert.deepStrictEqual(p, { a: 1.5, b: 1.5, c: 1.5, d: 1.5 });
});

test('scramble: final only when all 6 holes entered for every team', () => {
  const sc = empty();
  ['red', 'blue', 'black', 'white'].forEach((t, i) => [1, 2, 3, 4, 5].forEach(h => put(sc.scramble, t, h, 4 + (i === 0 ? 0 : 1))));
  let r = S.scramble(ev, sc);
  assert.strictEqual(r.final, false);
  assert.strictEqual(r.comparedHoles, 5);
  assert.strictEqual(r.teams.find(t => t.id === 'red').points, 3);
  ['red', 'blue', 'black', 'white'].forEach(t => put(sc.scramble, t, 6, 4));
  r = S.scramble(ev, sc);
  assert.strictEqual(r.final, true);
  const pts = Object.fromEntries(r.teams.map(t => [t.id, t.points]));
  assert.deepStrictEqual(pts, { red: 3, blue: 1, black: 1, white: 1 });
});

test('scramble: live ranking compares only holes every team has played', () => {
  const sc = empty();
  put(sc.scramble, 'red', 1, 4); put(sc.scramble, 'red', 2, 9); // red ahead on hole 2 but others not there
  ['blue', 'black', 'white'].forEach(t => put(sc.scramble, t, 1, 5));
  const r = S.scramble(ev, sc);
  assert.strictEqual(r.comparedHoles, 1);
  assert.strictEqual(r.teams.find(t => t.id === 'red').points, 3);
});

test('alternate shot: one entry counts, matching entries agree, different entries are disputed', () => {
  const sc = empty();
  put(sc.alt, 'pat', 7, 4);
  assert.strictEqual(S.sideScore('alt', ['pat', 'bown'], 7, sc).state, 'one');
  put(sc.alt, 'bown', 7, 4);
  assert.strictEqual(S.sideScore('alt', ['pat', 'bown'], 7, sc).state, 'agreed');
  put(sc.alt, 'bown', 7, 5);
  const d = S.sideScore('alt', ['pat', 'bown'], 7, sc);
  assert.strictEqual(d.state, 'disputed');
  assert.strictEqual(d.value, null);
});

test('disputed hole is held and does not count', () => {
  const sc = empty();
  put(sc.alt, 'pat', 7, 4); put(sc.alt, 'bown', 7, 5); put(sc.alt, 'td', 7, 6);
  const m = S.match(ev, 'alt', ev.alternate.matches[0], sc);
  assert.strictEqual(m.decided, 0);
  assert.strictEqual(m.disputed, 1);
});

test('match play: status text, early finish and points', () => {
  const sc = empty();
  const m0 = ev.singles.matches[0]; // TD (red) v Pat (blue)
  // TD wins 13, 14, 15, 16 -> 4 up with 2 to play = won 4&2
  [13, 14, 15].forEach(h => { put(sc.single, 'td', h, 3); put(sc.single, 'pat', h, 4); });
  let m = S.match(ev, 'single', m0, sc);
  assert.strictEqual(m.text, 'Red 3 up through 3');
  assert.strictEqual(m.finished, false);
  assert.deepStrictEqual(m.asItStands, { a: 1, b: 0 });
  put(sc.single, 'td', 16, 3); put(sc.single, 'pat', 16, 4);
  m = S.match(ev, 'single', m0, sc);
  assert.strictEqual(m.finished, true);
  assert.strictEqual(m.text, 'Red won 4&2');
  assert.deepStrictEqual(m.points, { a: 1, b: 0 });
});

test('match play: only one player entered means hole not decided', () => {
  const sc = empty();
  put(sc.single, 'td', 13, 3);
  const m = S.match(ev, 'single', ev.singles.matches[0], sc);
  assert.strictEqual(m.decided, 0);
  assert.strictEqual(m.text, 'Not started');
});

test('match play: halved after 18 and 1 up finish', () => {
  const sc = empty();
  ev.singles.holes.forEach(h => { put(sc.single, 'luke', h, 4); put(sc.single, 'connor', h, 4); });
  let m = S.match(ev, 'single', ev.singles.matches[4], sc);
  assert.strictEqual(m.text, 'Halved');
  assert.deepStrictEqual(m.points, { a: 0.5, b: 0.5 });
  put(sc.single, 'luke', 18, 3);
  m = S.match(ev, 'single', ev.singles.matches[4], sc);
  assert.strictEqual(m.text, 'Black won 1 up');
});

test('standings: full day adds up to 18 points', () => {
  const sc = empty();
  ['red', 'blue', 'black', 'white'].forEach((t, i) => ev.scramble.holes.forEach(h => put(sc.scramble, t, h, 4 + i)));
  ev.alternate.matches.forEach(m => ev.alternate.holes.forEach(h => {
    m.a.forEach(p => put(sc.alt, p, h, 4)); m.b.forEach(p => put(sc.alt, p, h, 5));
  }));
  ev.singles.matches.forEach(m => ev.singles.holes.forEach(h => { put(sc.single, m.a[0], h, 4); put(sc.single, m.b[0], h, 4); }));
  const st = S.standings(ev, sc);
  const total = st.rows.reduce((a, r) => a + r.wonTotal, 0);
  assert.strictEqual(total, 18);
  assert.strictEqual(st.totalPoints, 20); // 18 plus longest drive and nearest the pin
  const red = st.rows.find(r => r.id === 'red');
  // red: scramble 3, alt (side b in A1, A2) 0, singles all halved: 4 x 0.5
  assert.strictEqual(red.wonTotal, 3 + 0 + 2);
  // blue: scramble 2 + alt 2 (side a won both) + singles 2 = 6, top
  assert.strictEqual(st.rows[0].id, 'blue');
  assert.strictEqual(st.rows[0].wonTotal, 6);
});

test('standings: nothing entered gives everyone the same projected total and shared rank', () => {
  const st = S.standings(ev, empty());
  st.rows.forEach(r => { assert.strictEqual(r.wonTotal, 0); assert.strictEqual(r.liveTotal, 4.5); assert.strictEqual(r.rank, 1); });
});

test('fmt halves', () => {
  assert.strictEqual(S.fmt(2.5), '2½');
  assert.strictEqual(S.fmt(0.5), '½');
  assert.strictEqual(S.fmt(3), '3');
});

test('bonus points add to points won and the total on offer', () => {
  const st = S.standings(ev, empty(), [{ id: 'x', label: 'Longest drive', team: 'black', points: 1 }, { id: 'y', label: 'Closest to the pin', team: 'black', points: 0.5 }]);
  const black = st.rows.find(r => r.id === 'black');
  assert.strictEqual(black.won.bonus, 1.5);
  assert.strictEqual(black.wonTotal, 1.5);
  assert.strictEqual(st.rows[0].id, 'black');
  assert.strictEqual(st.totalPoints, 21.5);
});

test('teams level on points and as it stands share the place', () => {
  const st = S.standings(ev, empty(), [{ id: 'x', label: 'A', team: 'red', points: 1 }, { id: 'y', label: 'B', team: 'blue', points: 1 }]);
  assert.strictEqual(st.rows.find(r => r.id === 'red').rank, 1);
  assert.strictEqual(st.rows.find(r => r.id === 'blue').rank, 1);
  assert.strictEqual(st.rows.find(r => r.id === 'black').rank, 3);
});

test('course data: 18 holes, par 72, each stroke index used once', () => {
  const h = ev.course.holes;
  assert.strictEqual(h.length, 18);
  assert.deepStrictEqual(h.map(x => x.n), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.strictEqual(h.reduce((a, x) => a + x.par, 0), 72);
  assert.strictEqual(new Set(h.map(x => x.si)).size, 18);
  h.forEach(x => assert.ok(x.yds[ev.course.tee] > 0));
});

test('score names against par', () => {
  const n = (s, p) => S.scoreName(s, p).name;
  assert.strictEqual(n(3, 4), 'Birdie');
  assert.strictEqual(n(4, 4), 'Par');
  assert.strictEqual(n(5, 4), 'Bogey');
  assert.strictEqual(n(6, 4), 'Double bogey');
  assert.strictEqual(n(7, 4), 'Triple bogey');
  assert.strictEqual(n(9, 4), '+5');
  assert.strictEqual(n(3, 5), 'Eagle');
  assert.strictEqual(n(2, 5), 'Albatross');
  assert.strictEqual(n(1, 3), 'Hole in one');
  assert.strictEqual(S.scoreName(null, 4), null);
});

test('every team has a tee time, eight minutes apart from 8:24', () => {
  const tees = ev.teams.map(t => t.tee).sort();
  assert.deepStrictEqual(tees, ['08:24', '08:32', '08:40', '08:48']);
  assert.strictEqual(ev.teams.find(t => t.id === 'blue').tee, '08:24');
  assert.strictEqual(ev.teams.find(t => t.id === 'black').tee, '08:48');
});

test('match counts holes in order: a missing hole holds the status', () => {
  const sc = empty();
  [13, 15].forEach(h => { put(sc.single, 'td', h, 3); put(sc.single, 'pat', h, 4); });
  put(sc.single, 'td', 14, 4);                      // Pat hasn't entered 14 yet
  const m = S.match(ev, 'single', ev.singles.matches[0], sc);
  assert.strictEqual(m.text, 'Red 1 up through 1');
  assert.strictEqual(m.held, 14);
  put(sc.single, 'pat', 14, 4);
  assert.strictEqual(S.match(ev, 'single', ev.singles.matches[0], sc).text, 'Red 2 up through 3');
});

test('holes played after a match is won do not change the result', () => {
  const sc = empty();
  [13, 14, 15, 16].forEach(h => { put(sc.single, 'td', h, 3); put(sc.single, 'pat', h, 4); });
  [17, 18].forEach(h => { put(sc.single, 'td', h, 6); put(sc.single, 'pat', h, 3); });
  const m = S.match(ev, 'single', ev.singles.matches[0], sc);
  assert.strictEqual(m.text, 'Red won 4&2');
  assert.deepStrictEqual(m.points, { a: 1, b: 0 });
  assert.deepStrictEqual(m.holes.filter(h => h.dead).map(h => h.hole), [17, 18]);
});

test('longest drive: GPS yards from the set tee, else from the player\'s own tee mark', () => {
  const tee = { lat: 51.0800, lng: -0.3450, acc: 4 };
  const north = (yds) => ({ lat: tee.lat + yds / 1.0936133 / 111195, lng: tee.lng, acc: 5 });
  const c = { ld: { tee, entries: { luke: { ball: north(265) }, max: { ball: north(281) }, joe: { ball: north(240) } }, closed: false } };
  let r = S.contestResults(ev, c).find(x => x.id === 'ld');
  assert.deepStrictEqual(r.rows.map(x => [x.player, x.value]), [['max', 281], ['luke', 265], ['joe', 240]]);
  assert.deepStrictEqual(r.teamPoints, { white: 1 });
  let st = S.standings(ev, empty(), [], c);
  assert.strictEqual(st.rows.find(x => x.id === 'white').live.contest, 1);
  assert.strictEqual(st.rows.find(x => x.id === 'white').won.contest, 0);   // not confirmed yet
  c.ld.closed = true;
  st = S.standings(ev, empty(), [], c);
  assert.strictEqual(st.rows.find(x => x.id === 'white').won.contest, 1);
  // no tee set: uses the player's own tee mark
  const own = { ld: { tee: null, entries: { dan: { tee, ball: north(250) }, tim: { ball: north(300) } } } };
  r = S.contestResults(ev, own).find(x => x.id === 'ld');
  assert.deepStrictEqual(r.rows.map(x => [x.player, x.value]), [['dan', 250]]);
});

test('nearest the pin: shortest distance wins, ties share the point', () => {
  const c = { ctp: { entries: { pat: { feet: 6.5 }, enda: { feet: 6.5 }, tim: { feet: 12 } } } };
  const r = S.contestResults(ev, c).find(x => x.id === 'ctp');
  assert.strictEqual(r.rows[0].value, 6.5);
  assert.deepStrictEqual(r.teamPoints, { blue: 0.5, red: 0.5 });
});

const Feed = require('../feed.js');
test('live feed: birdies, results, leader, and corrections take posts away', () => {
  const sc = empty();
  let prev = Feed.snapshot(ev, sc, [], {});
  assert.deepStrictEqual(Object.keys(prev), []);
  put(sc.single, 'pat', 13, 2); put(sc.single, 'td', 13, 3);          // par 3: Pat birdie
  let next = Feed.snapshot(ev, sc, [], {});
  let d = Feed.diff(prev, next);
  assert.deepStrictEqual(d.add.map(x => x.text), ['Pat birdied the 13th']);
  prev = next;
  put(sc.single, 'pat', 13, 3);                                        // corrected to par
  d = Feed.diff(prev, Feed.snapshot(ev, sc, [], {}));
  assert.strictEqual(d.add.length, 0);
  assert.strictEqual(d.remove.length, 1);
  // TD wins 4&2, Red leads
  const sc2 = empty();
  [13, 14, 15, 16].forEach(h => { put(sc2.single, 'td', h, 4); put(sc2.single, 'pat', h, 5); });
  const texts = Feed.diff({}, Feed.snapshot(ev, sc2, [], {})).add.map(x => x.text);
  assert.ok(texts.includes('Singles: TD beat Pat 4&2, point to Red'), texts.join(' | '));
  assert.ok(texts.includes('Red move into the lead with 1 point'), texts.join(' | '));
  // pairs: both partners entering a birdie is announced once
  const sc3 = empty();
  put(sc3.alt, 'pat', 8, 2); put(sc3.alt, 'bown', 8, 2);
  const pairs = Feed.diff({}, Feed.snapshot(ev, sc3, [], {})).add.map(x => x.text);
  assert.deepStrictEqual(pairs, ['Pat and Bown birdied the 8th']);
  // disputed pairs score is not announced
  put(sc3.alt, 'bown', 8, 3);
  assert.deepStrictEqual(Feed.diff({}, Feed.snapshot(ev, sc3, [], {})).add.length, 0);
});

test('live feed: scramble eagle and hole in one wording', () => {
  const sc = empty();
  put(sc.scramble, 'blue', 4, 3);                                       // par 5
  put(sc.single, 'luke', 16, 1);                                        // par 3
  const t = Feed.diff({}, Feed.snapshot(ev, sc, [], {})).add.map(x => x.text);
  assert.ok(t.includes('Blue made an eagle on the 4th in the scramble'), t.join(' | '));
  assert.ok(t.includes('Hole in one! Luke on the 16th'), t.join(' | '));
});

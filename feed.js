/* Live feed: works out what's newsworthy from the current scores.
   snapshot() lists every current "fact" as key -> item. New keys become feed
   posts in the chat; removable keys that disappear (a corrected score) take
   their post away again. */
'use strict';
const S = require('./public/scoring.js');

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function snapshot(ev, scores, bonus, contests) {
  const out = {};
  const name = id => ev.players.find(p => p.id === id).name;
  const team = id => ev.teams.find(t => t.id === id);
  const names = ids => ids.map(name).join(' and ');
  const par = h => ev.course.holes.find(x => x.n === h).par;
  const put = (key, icon, text, removable) => { out[key] = { icon, text, removable: !!removable }; };
  const scoreNews = (who, s, h, scramble) => {
    const n = S.scoreName(s, par(h));
    if (!n || n.diff >= 0) return null;
    if (n.key === 'ace') return { icon: 'ace', text: 'Hole in one! ' + who + ' on the ' + ordinal(h) };
    const what = n.name.toLowerCase();
    const verb = what === 'birdie' ? 'birdied the ' + ordinal(h) : 'made an ' + what + ' on the ' + ordinal(h);
    return { icon: n.key, text: who + ' ' + verb + (scramble ? ' in the scramble' : '') };
  };

  // birdies and better
  ev.teams.forEach(t => {
    ev.scramble.holes.forEach(h => {
      const e = scores.scramble[t.id] && scores.scramble[t.id][h];
      const news = e && scoreNews(t.name, e.s, h, true);
      if (news) put('scr:' + t.id + ':' + h + ':' + e.s, news.icon, news.text, true);
    });
  });
  const st = S.standings(ev, scores, bonus, contests);
  st.matches.forEach(m => {
    m.holes.forEach(h => {
      if (h.dead) return;
      [['a', m.a], ['b', m.b]].forEach(([side, ids]) => {
        const v = h[side];
        if (v.value === null || v.state === 'disputed') return;
        const news = scoreNews(names(ids), v.value, h.hole, false);
        if (news) put('hole:' + m.id + ':' + side + ':' + h.hole + ':' + v.value, news.icon, news.text, true);
      });
    });
    // match results
    if (m.finished) {
      const kind = m.kind === 'alt' ? 'Pairs' : 'Singles';
      let text;
      if (!m.leader) text = kind + ': ' + names(m.a) + ' v ' + names(m.b) + ' halved, half a point each';
      else {
        const win = m.leader === m.teamA ? m.a : m.b, lose = m.leader === m.teamA ? m.b : m.a;
        const margin = m.text.replace(/^.* won /, '');
        text = kind + ': ' + names(win) + ' beat ' + names(lose) + ' ' + margin + ', point to ' + team(m.leader).name;
      }
      put('match:' + m.id + ':' + m.text, 'match', text, true);
    }
  });

  // scramble result
  if (st.scramble.final) {
    const order = st.scramble.teams.slice().sort((x, y) => y.points - x.points);
    put('scramble:' + order.map(t => t.id + t.points).join(','), 'flag',
      'Scramble finished: ' + order.map(t => team(t.id).name + ' ' + S.fmt(t.points)).join(', '), true);
  }

  // contests
  st.contests.forEach(c => {
    if (!c.rows.length) return;
    const val = r => c.type === 'drive' ? r.value + ' yds' : feet(r.value);
    if (c.closed) {
      const who = c.leaders.map(r => name(r.player)).join(' and ');
      put('ctwin:' + c.id + ':' + c.leaders.map(r => r.player).join(','), 'trophy',
        c.name + ' won by ' + who + ' (' + val(c.leaders[0]) + '), point to ' + c.leaders.map(r => team(r.team).name).filter((x, i, a) => a.indexOf(x) === i).join(' and '), true);
    } else if (c.leaders.length === 1) {
      const r = c.leaders[0];
      put('ctlead:' + c.id + ':' + r.player, c.type === 'drive' ? 'drive' : 'pin', name(r.player) + ' leads the ' + c.name.toLowerCase() + ': ' + val(r), false);
    }
  });

  // bonus points
  (bonus || []).forEach(b => put('bonus:' + b.id, 'star', 'Bonus ' + (b.points === 1 ? 'point' : 'points') + ' to ' + team(b.team).name + ': ' + b.label, true));

  // leader on points won, once anyone has points
  const top = st.rows[0];
  const level = st.rows.filter(r => r.wonTotal === top.wonTotal);
  if (top.wonTotal > 0 && level.length === 1) put('lead:' + top.id, 'up', top.name + ' move into the lead with ' + pts(top.wonTotal), false);

  // the end
  if (st.scramble.final && st.matches.every(m => m.finished)) {
    put('final:' + level.map(r => r.id).join(','), 'trophy', level.length === 1
      ? 'That’s the last match in. ' + top.name + ' win Christmas Eve Golf with ' + pts(top.wonTotal) + '!'
      : 'That’s the last match in. ' + level.map(r => r.name).join(' and ') + ' finish level on ' + pts(top.wonTotal) + '!', true);
  }
  return out;
}
function pts(n) { return S.fmt(n) + (n === 1 ? ' point' : ' points'); }
function feet(f) { const ft = Math.floor(f); const inch = Math.round((f - ft) * 12); return ft + ' ft' + (inch ? ' ' + inch + ' in' : ''); }

function diff(prev, next) {
  prev = prev || {};
  const add = Object.keys(next).filter(k => !prev[k]).map(k => Object.assign({ key: k }, next[k]));
  const remove = Object.keys(prev).filter(k => !next[k] && prev[k].removable);
  return { add, remove };
}

module.exports = { snapshot, diff, ordinal };

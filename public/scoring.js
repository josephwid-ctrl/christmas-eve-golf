/* Scoring engine. Pure functions, shared by the server and the phones.
   scores = {
     scramble: { teamId: { hole: { s, ts } } },   holes 1-6, entered by captain
     alt:      { playerId: { hole: { s, ts } } }, holes 7-12, each partner enters the pair's score
     single:   { playerId: { hole: { s, ts } } }  holes 13-18, each player enters their own score
   } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfScoring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function teamOf(ev, playerId) {
    var p = ev.players.find(function (x) { return x.id === playerId; });
    return p ? p.team : null;
  }
  function teamById(ev, id) { return ev.teams.find(function (t) { return t.id === id; }); }
  function entry(map, key, hole) {
    var e = map && map[key] && map[key][hole];
    return e && typeof e.s === 'number' ? e : null;
  }

  // Points by finishing place, lowest total first. Tied teams share the
  // points for the places they cover: two tied 1st get (3+2)/2 = 2.5 each.
  function placePoints(rows, points) {
    var sorted = rows.slice().sort(function (x, y) { return x.total - y.total; });
    var out = {};
    var i = 0;
    while (i < sorted.length) {
      var j = i;
      while (j + 1 < sorted.length && sorted[j + 1].total === sorted[i].total) j++;
      var sum = 0;
      for (var k = i; k <= j; k++) sum += points[k] || 0;
      var share = sum / (j - i + 1);
      for (k = i; k <= j; k++) out[sorted[k].id] = share;
      i = j + 1;
    }
    return out;
  }

  function scramble(ev, scores) {
    var holes = ev.scramble.holes;
    var teams = ev.teams.map(function (t) {
      var byHole = {};
      var total = 0, played = 0;
      holes.forEach(function (h) {
        var e = entry(scores.scramble, t.id, h);
        if (e) { byHole[h] = e.s; total += e.s; played++; }
      });
      return { id: t.id, holes: byHole, total: total, played: played };
    });
    var final = teams.every(function (t) { return t.played === holes.length; });
    // Live ranking compares only the holes every team has entered.
    var common = holes.filter(function (h) {
      return teams.every(function (t) { return t.holes[h] !== undefined; });
    });
    var rows = teams.map(function (t) {
      return { id: t.id, total: common.reduce(function (a, h) { return a + t.holes[h]; }, 0) };
    });
    var pts;
    if (common.length === 0) {
      var avg = ev.scramble.points.reduce(function (a, b) { return a + b; }, 0) / ev.teams.length;
      pts = {}; teams.forEach(function (t) { pts[t.id] = avg; });
    } else pts = placePoints(rows, ev.scramble.points);
    teams.forEach(function (t) { t.points = pts[t.id]; });
    return { teams: teams, final: final, comparedHoles: common.length };
  }

  // The pair's score for one hole. Both partners enter it; one entry counts
  // until the partner disagrees, which flags the hole and holds it.
  function sideScore(kind, players, hole, scores) {
    var map = kind === 'alt' ? scores.alt : scores.single;
    var entries = players.map(function (p) { var e = entry(map, p, hole); return e ? e.s : null; });
    if (kind === 'single') {
      return entries[0] === null ? { value: null, state: 'none', entries: entries }
        : { value: entries[0], state: 'entered', entries: entries };
    }
    var got = entries.filter(function (x) { return x !== null; });
    if (got.length === 0) return { value: null, state: 'none', entries: entries };
    if (got.length === 1) return { value: got[0], state: 'one', entries: entries };
    if (got[0] === got[1]) return { value: got[0], state: 'agreed', entries: entries };
    return { value: null, state: 'disputed', entries: entries };
  }

  function match(ev, kind, m, scores) {
    var cfg = kind === 'alt' ? ev.alternate : ev.singles;
    var teamA = teamById(ev, teamOf(ev, m.a[0]));
    var teamB = teamById(ev, teamOf(ev, m.b[0]));
    var lead = 0, decided = 0, disputed = 0;
    var holes = cfg.holes.map(function (h) {
      var a = sideScore(kind, m.a, h, scores);
      var b = sideScore(kind, m.b, h, scores);
      if (a.state === 'disputed' || b.state === 'disputed') disputed++;
      var winner = null;
      if (a.value !== null && b.value !== null) {
        winner = a.value < b.value ? 'a' : b.value < a.value ? 'b' : 'halved';
        if (winner === 'a') lead++; else if (winner === 'b') lead--;
        decided++;
      }
      return { hole: h, a: a, b: b, winner: winner };
    });
    var remaining = cfg.holes.length - decided;
    var up = Math.abs(lead);
    var finished = decided > 0 && (up > remaining || remaining === 0);
    var leader = lead > 0 ? teamA : lead < 0 ? teamB : null;
    var text;
    if (decided === 0) text = 'Not started';
    else if (finished) {
      if (!leader) text = 'Halved';
      else text = leader.name + ' won ' + (remaining > 0 ? up + '&' + remaining : up + ' up');
    } else if (!leader) text = 'All square through ' + decided;
    else text = leader.name + ' ' + up + ' up through ' + decided;

    var p = cfg.points;
    var asItStands = lead > 0 ? { a: p, b: 0 } : lead < 0 ? { a: 0, b: p } : { a: p / 2, b: p / 2 };
    return {
      id: m.id, kind: kind, a: m.a, b: m.b, teamA: teamA.id, teamB: teamB.id,
      holes: holes, lead: lead, decided: decided, remaining: remaining, disputed: disputed,
      started: decided > 0, finished: finished, leader: leader ? leader.id : null, text: text,
      points: finished ? asItStands : null, asItStands: asItStands
    };
  }

  function allMatches(ev, scores) {
    return ev.alternate.matches.map(function (m) { return match(ev, 'alt', m, scores); })
      .concat(ev.singles.matches.map(function (m) { return match(ev, 'single', m, scores); }));
  }

  // Leaderboard. "won" counts only finished parts; "asItStands" projects
  // every match and the scramble as they are right now.
  // bonus = [{ id, label, team, points }] added by the organiser (longest drive etc.)
  function standings(ev, scores, bonus) {
    bonus = bonus || [];
    var sc = scramble(ev, scores);
    var matches = allMatches(ev, scores);
    var rows = ev.teams.map(function (t) {
      var s = sc.teams.find(function (x) { return x.id === t.id; });
      var b = bonus.filter(function (x) { return x.team === t.id; }).reduce(function (a, x) { return a + x.points; }, 0);
      var won = { scramble: sc.final ? s.points : 0, alt: 0, single: 0, bonus: b };
      var live = { scramble: s.points, alt: 0, single: 0, bonus: b };
      var counts = { won: 0, halved: 0, lost: 0 };
      matches.forEach(function (m) {
        var side = m.teamA === t.id ? 'a' : m.teamB === t.id ? 'b' : null;
        if (!side) return;
        live[m.kind] += m.asItStands[side];
        if (m.points) {
          won[m.kind] += m.points[side];
          if (!m.leader) counts.halved++; else if (m.leader === t.id) counts.won++; else counts.lost++;
        }
      });
      return {
        id: t.id, name: t.name, colour: t.colour, ink: t.ink,
        won: won, wonTotal: won.scramble + won.alt + won.single + won.bonus,
        live: live, liveTotal: live.scramble + live.alt + live.single + live.bonus,
        scramble: s, matchRecord: counts
      };
    });
    rows.sort(function (x, y) { return (y.wonTotal - x.wonTotal) || (y.liveTotal - x.liveTotal); });
    rows.forEach(function (r, i) {
      var prev = rows[i - 1];
      // Level on points = level in the standings. No tie-breaker.
      r.rank = prev && prev.wonTotal === r.wonTotal ? prev.rank : i + 1;
    });
    var totalPoints = ev.scramble.points.reduce(function (a, b) { return a + b; }, 0) +
      ev.alternate.matches.length * ev.alternate.points + ev.singles.matches.length * ev.singles.points;
    var bonusPoints = bonus.reduce(function (a, x) { return a + x.points; }, 0);
    return { rows: rows, scramble: sc, matches: matches, totalPoints: totalPoints + bonusPoints, bonusPoints: bonusPoints, bonus: bonus };
  }

  function fmt(n) {
    var whole = Math.floor(n), half = Math.abs(n - whole - 0.5) < 1e-9;
    if (Math.abs(n - whole) < 1e-9) return String(whole);
    if (half) return (whole === 0 ? '' : whole) + '½';
    return n.toFixed(2).replace(/0$/, '');
  }

  // What a score is called against par, and the scorecard mark that goes with it.
  function scoreName(strokes, par) {
    if (typeof strokes !== 'number' || typeof par !== 'number') return null;
    var d = strokes - par;
    if (strokes === 1) return { name: 'Hole in one', key: 'ace', diff: d };
    if (d <= -3) return { name: 'Albatross', key: 'eagle', diff: d };
    if (d === -2) return { name: 'Eagle', key: 'eagle', diff: d };
    if (d === -1) return { name: 'Birdie', key: 'birdie', diff: d };
    if (d === 0) return { name: 'Par', key: 'par', diff: d };
    if (d === 1) return { name: 'Bogey', key: 'bogey', diff: d };
    if (d === 2) return { name: 'Double bogey', key: 'double', diff: d };
    if (d === 3) return { name: 'Triple bogey', key: 'double', diff: d };
    return { name: '+' + d, key: 'double', diff: d };
  }

  return {
    scoreName: scoreName, placePoints: placePoints, scramble: scramble, sideScore: sideScore,
    match: match, allMatches: allMatches, standings: standings, fmt: fmt, teamOf: teamOf
  };
});

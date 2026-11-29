// Shared game plumbing used by every mode: players, turn order, teams,
// elimination, results and events. No DOM, so it can be tested in Node.
//
// Every mode's state has at least:
//   { mode, opts, players: [{ name, avatar, color, team, bot, score, out }],
//     order, turn, phase: 'playing'|'over', moveCount, lastMove, lastEvent,
//     eventId, result }
// result (once over): { winners: [player indexes], draw, reason }

export const COLORS = [
  '#e63946', // red
  '#1d72f3', // blue
  '#2a9d4b', // green
  '#f39c12', // orange
  '#8e44ad', // purple
  '#e84393', // pink
  '#12a3a3', // teal
  '#8d5b3a', // brown
];

export const AVATARS = [
  '🦊', '🐼', '🐸', '🦁', '🐙', '🐢', '🦄', '🐝', '🐳', '🐯', '🐵', '🦖',
  '🐶', '🐱', '🐰', '🐧', '🦉', '🐞', '🦈', '🐲', '🚀', '⚽', '🍕', '🌈',
  '👻', '🤖', '👑', '💎', '🔥', '🌟',
];

export const TEAMS = [
  { name: 'Red team', color: '#e63946' },
  { name: 'Blue team', color: '#1d72f3' },
  { name: 'Green team', color: '#2a9d4b' },
  { name: 'Orange team', color: '#f39c12' },
];

export const TIMERS = [0, 10, 20, 30, 60];
export const MAX_PLAYERS = 8;

/** Small seeded random generator, so every device builds the same board. */
export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(a, rand = Math.random) {
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(rand() * (k + 1));
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
}

/** Turn order: players of different teams take turns one after another. */
export function turnOrder(players, teams) {
  const idx = players.map((_, i) => i);
  if (!teams) return idx;
  const byTeam = Array.from({ length: teams }, (_, t) => idx.filter((i) => players[i].team === t));
  const out = [];
  for (let k = 0; out.length < idx.length; k++) {
    for (const list of byTeam) if (k < list.length) out.push(list[k]);
  }
  return out;
}

/** The options every mode shares. */
export function cleanShared(o = {}, nPlayers = 2, { teamsAllowed = true, forceTeams = 0 } = {}) {
  let teams = [2, 3, 4].includes(o.teams) && teamsAllowed ? o.teams : 0;
  if (forceTeams && nPlayers > 2) teams = forceTeams;
  if (teams && teams > nPlayers) teams = 0;
  return { teams, timer: TIMERS.includes(o.timer) ? o.timer : 0 };
}

/** Number of sides playing: teams, or players. */
export const sideCount = (opts, nPlayers) => opts.teams || nPlayers;

/** A fresh game with the shared fields filled in. */
export function baseGame(mode, players, opts, { firstTurn = 0, extra } = {}) {
  // Every team needs someone on it; deal players out again if not.
  if (opts.teams && Array.from({ length: opts.teams }, (_, t) => players.some((p) => (p.team || 0) === t)).includes(false)) {
    players = players.map((p, i) => ({ ...p, team: i % opts.teams }));
  }
  const ps = players.map((p, i) => ({
    name: p.name || `Player ${i + 1}`,
    avatar: p.avatar || '🙂',
    color: opts.teams ? TEAMS[p.team || 0].color : p.color || COLORS[i % COLORS.length],
    team: opts.teams ? p.team || 0 : null,
    bot: p.bot || null,
    score: 0,
    out: false,
    ...(extra ? extra(p, i) : {}),
  }));
  const order = turnOrder(ps, opts.teams);
  return {
    mode,
    opts,
    players: ps,
    order,
    turn: order.length ? order[firstTurn % order.length] : 0,
    phase: 'playing',
    moveCount: 0,
    lastMove: null,
    recent: [],
    lastEvent: null,
    eventId: 0,
    skipNext: false,
    result: null,
  };
}

/** Copy the shared parts of a state, so a move never changes the old one. */
export function cloneBase(s) {
  return {
    ...s,
    players: s.players.map((p) => ({ ...p, powers: p.powers ? { ...p.powers } : p.powers, stock: p.stock ? p.stock.slice() : p.stock })),
    order: s.order.slice(),
    recent: (s.recent || []).slice(),
  };
}

/** Which side a player is on: their team, or just themselves. */
export const sideOf = (s, i) => (s.opts.teams ? s.players[i].team : i);
export const sameSide = (s, a, b) => sideOf(s, a) === sideOf(s, b);
export const membersOf = (s, side) => s.players.map((_, i) => i).filter((i) => sideOf(s, i) === side);
export const aliveSides = (s) => [...new Set(s.order.filter((i) => !s.players[i].out).map((i) => sideOf(s, i)))];

/** Next player in turn order who is still in, `steps` places on. */
export function nextInOrder(s, from, steps = 1) {
  const n = s.order.length;
  let pos = Math.max(0, s.order.indexOf(from));
  let p = from;
  for (let k = 0; k < steps; k++) {
    for (let t = 0; t < n; t++) {
      pos = (pos + 1) % n;
      p = s.order[pos];
      if (!s.players[p].out) break;
    }
  }
  return p;
}

/** Move the turn on, honouring a pending Skip. Mutates s. */
export function passTurn(s) {
  const me = s.turn;
  s.powerUsed = false;
  if (s.skipNext && s.order.filter((i) => !s.players[i].out).length > 2) {
    s.skipNext = false;
    const skipped = nextInOrder(s, me, 1);
    event(s, '🚫 {0} got skipped!', [skipped]);
    s.turn = nextInOrder(s, me, 2);
  } else {
    s.skipNext = false;
    s.turn = nextInOrder(s, me, 1);
  }
}

/** Something worth a toast. `msg` uses {0}, {1}… for the names of `who`. */
export function event(s, msg, who = [], kind = 'info') {
  s.eventId = (s.eventId || 0) + 1;
  s.lastEvent = { id: s.eventId, msg, who, kind };
}

/** Knock a player (or their whole team) out. Mutates s. */
export function eliminate(s, i) {
  const side = sideOf(s, i);
  for (const j of membersOf(s, side)) s.players[j].out = true;
}

/** Finish the game. `winners` are player indexes (whole teams are added). Mutates s. */
export function endGame(s, winners, reason = '', { draw = false, who } = {}) {
  const sides = new Set(winners.map((i) => sideOf(s, i)));
  const all = s.players.map((_, i) => i).filter((i) => sides.has(sideOf(s, i)));
  s.phase = 'over';
  s.result = { winners: draw ? [] : all, draw: draw || all.length === 0, reason, who: who || winners };
}

/** End by score: highest side total wins (ties share it). Mutates s. */
export function endByScore(s, reason = '', { among } = {}) {
  const totals = sideTotals(s);
  const pool = among ? totals.filter((t) => among.includes(t.side)) : totals;
  const best = Math.max(...pool.map((t) => t.score));
  const top = pool.filter((t) => t.score === best);
  if (top.length === pool.length && pool.length > 1) {
    s.phase = 'over';
    s.result = { winners: [], draw: true, reason };
    return;
  }
  endGame(s, top.flatMap((t) => t.members), reason);
}

/** Score per side: [{ side, score, members }]. */
export function sideTotals(s) {
  const map = new Map();
  s.players.forEach((p, i) => {
    const side = sideOf(s, i);
    if (!map.has(side)) map.set(side, { side, score: 0, members: [] });
    const t = map.get(side);
    t.score += p.score;
    t.members.push(i);
  });
  return [...map.values()];
}

/** Record a move in lastMove / recent. Mutates s. */
export function recordMove(s, player, cells, extra = {}) {
  s.moveCount = (s.moveCount || 0) + 1;
  s.lastMove = { player, cells, ...extra };
  s.recent = [...(s.recent || []), { player, cells }].slice(-24);
}

/** Pass the turn of someone who dropped off. */
export function skipTurn(s) {
  if (s.phase !== 'playing') return s;
  const n = cloneBase(s);
  n.lastEvent = null;
  n.skipNext = false;
  n.extraPlace = 0;
  n.onExtra = false;
  n.turn = nextInOrder(n, n.turn, 1);
  n.powerUsed = false;
  return n;
}

/** Team totals for display, or null when teams are off. */
export function teamScores(s) {
  if (!s.opts.teams) return null;
  return TEAMS.slice(0, s.opts.teams).map((t, i) => ({
    ...t,
    index: i,
    score: s.players.filter((p) => p.team === i).reduce((a, p) => a + p.score, 0),
    members: s.players.map((p, j) => ({ ...p, index: j })).filter((p) => p.team === i),
  }));
}

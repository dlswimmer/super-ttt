// Computer players. Works for every mode through the mode's legalMoves,
// applyMove and (when it has one) heuristic.
//   easy   – often takes a win it can see, otherwise plays loosely.
//   medium – always takes a win, and won't hand the next player a win.
//   hard   – like medium but looks at more moves, and on small games
//            searches a few moves ahead.
import { sideOf } from './core.js';

export const LEVELS = [
  { id: 'easy', label: 'Easy', icon: '🙂' },
  { id: 'medium', label: 'Medium', icon: '😎' },
  { id: 'hard', label: 'Hard', icon: '🤓' },
];
export const BOT_NAMES = ['Robo', 'Beep', 'Chip', 'Gizmo', 'Bolt', 'Pixel', 'Sprocket', 'Widget'];

/** +1 if `me`'s side won in state t, -1 if it lost or went out, 0 otherwise. */
function outcome(t, me) {
  if (t.players[me].out) return -1;
  if (t.phase !== 'over') return 0;
  if (!t.result || t.result.draw) return 0;
  return t.result.winners.includes(me) ? 1 : -1;
}

function ranked(mode, s, moves, rand, level) {
  const h = mode.heuristic;
  return moves
    .map((m) => ({ m, v: h ? h(s, m, level) : rand() }))
    .sort((a, b) => b.v - a.v);
}

/** Moves for the player whose turn it is in t that win them the game. */
function winningReply(mode, t, limit, rand) {
  if (t.phase !== 'playing') return null;
  const p = t.turn;
  const list = ranked(mode, t, mode.legalMoves(t), rand, 'hard').slice(0, limit);
  for (const { m } of list) {
    const r = mode.applyMove(t, m);
    if (r.ok && outcome(r.state, p) === 1) return m;
  }
  return null;
}

/** Small full search for tiny games (paranoid: everyone else is against me). */
function search(mode, s, me, depth, alpha, beta, budget) {
  if (s.phase !== 'playing' || depth === 0 || budget.n <= 0) {
    const o = outcome(s, me);
    return o * (10 + depth);
  }
  const moves = mode.legalMoves(s);
  const mine = sideOf(s, s.turn) === sideOf(s, me);
  let best = mine ? -Infinity : Infinity;
  for (const m of moves) {
    budget.n--;
    const r = mode.applyMove(s, m);
    if (!r.ok) continue;
    const v = search(mode, r.state, me, depth - 1, alpha, beta, budget);
    if (mine) { best = Math.max(best, v); alpha = Math.max(alpha, v); }
    else { best = Math.min(best, v); beta = Math.min(beta, v); }
    if (beta <= alpha) break;
  }
  return best === -Infinity || best === Infinity ? 0 : best;
}

/** Pick a move for the player whose turn it is. Returns a move or null. */
export function chooseMove(mode, s, level = 'medium', rand = Math.random) {
  const moves = mode.legalMoves(s);
  if (!moves.length) return null;
  const me = s.turn;
  const list = ranked(mode, s, moves, rand, level);
  const width = level === 'hard' ? 22 : level === 'medium' ? 12 : 5;
  const cands = list.slice(0, width);

  // Look at what each candidate leads to
  const looked = [];
  for (const c of cands) {
    const r = mode.applyMove(s, c.m);
    if (!r.ok) continue;
    const o = outcome(r.state, me);
    if (o === 1 && (level !== 'easy' || rand() < 0.7)) return c.m;
    looked.push({ ...c, t: r.state, o });
  }
  if (!looked.length) return moves[Math.floor(rand() * moves.length)];

  if (level === 'easy') {
    const ok = looked.filter((c) => c.o >= 0);
    const pool = ok.length ? ok : looked;
    return rand() < 0.3 ? moves[Math.floor(rand() * moves.length)] : pool[Math.floor(rand() * pool.length)].m;
  }

  // Small games: search properly
  if (level === 'hard' && moves.length <= 10 && mode.smallSearch !== false) {
    let best = null, bestV = -Infinity;
    const budget = { n: 12000 }; // shared, so a turn never takes long
    for (const c of looked) {
      const v = search(mode, c.t, me, 6, -Infinity, Infinity, budget) + c.v * 1e-6;
      if (v > bestV) { bestV = v; best = c.m; }
    }
    if (best) return best;
  }

  // Don't lose on the spot, and don't hand the next player a win
  const reply = level === 'hard' ? 16 : 8;
  const safe = [];
  for (const c of looked) {
    if (c.o < 0) continue;
    const t = c.t;
    if (t.phase === 'playing' && sideOf(t, t.turn) !== sideOf(t, me) && winningReply(mode, t, reply, rand)) continue;
    safe.push(c);
    if (safe.length >= 3 && level === 'medium') break;
  }
  const pool = safe.length ? safe : looked.filter((c) => c.o >= 0).length ? looked.filter((c) => c.o >= 0) : looked;
  // Slight randomness among near-equal choices so games differ
  pool.sort((a, b) => b.v - a.v);
  const top = pool.filter((c) => c.v >= pool[0].v - Math.abs(pool[0].v) * 0.05);
  return top[Math.floor(rand() * top.length)].m;
}

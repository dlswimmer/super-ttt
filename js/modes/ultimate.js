// Ultimate (Super) tic-tac-toe: small boards inside a big board. The square
// you play in sends the next player to the matching small board.
//
// Cell id = board * m*m + square. state.small[b][i] = player or -1;
// state.owner[b] = side that won board b, -1 open, -2 full with no winner.

import { baseGame, cloneBase, cleanShared, sideCount, sideOf, passTurn, event, endGame, recordMove } from '../core.js';

/** All lines of length k on an m×m board, as lists of indexes. */
export function boardLines(m, k) {
  const out = [];
  for (let r = 0; r < m; r++) {
    for (let c = 0; c < m; c++) {
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const er = r + dr * (k - 1), ec = c + dc * (k - 1);
        if (er < 0 || er >= m || ec < 0 || ec >= m) continue;
        out.push(Array.from({ length: k }, (_, t) => (r + dr * t) * m + c + dc * t));
      }
    }
  }
  return out;
}

const GAP = 0.35;

function resolveSize(o, n) {
  if (o.size === 3 || o.size === 4) return o.size;
  return sideCount(o, n) <= 2 ? 3 : 4;
}

function clean(o = {}, n = 2) {
  return { ...cleanShared(o, n), size: [3, 4].includes(o.size) ? o.size : 'auto' };
}

function newGame({ players, opts, firstTurn = 0 }) {
  opts = clean(opts, players.length);
  const m = resolveSize(opts, players.length);
  const s = baseGame('ultimate', players, opts, { firstTurn });
  return Object.assign(s, {
    m,
    k: 3,
    small: Array.from({ length: m * m }, () => new Array(m * m).fill(-1)),
    owner: new Array(m * m).fill(-1),
    smallLines: [],
    bigLine: null,
    sendTo: -1, // board the current player must play in, -1 = anywhere
  });
}

const sideKey = (s, p) => sideOf(s, p);

function open(s, b) {
  return s.owner[b] === -1;
}

function legalMoves(s) {
  if (s.phase !== 'playing') return [];
  const n = s.m * s.m;
  const boards = s.sendTo >= 0 && open(s, s.sendTo) ? [s.sendTo] : s.owner.map((_, b) => b).filter((b) => open(s, b));
  const out = [];
  for (const b of boards) for (let i = 0; i < n; i++) if (s.small[b][i] === -1) out.push({ cell: b * n + i });
  return out;
}

function lineWinner(cells, lines, keyFn) {
  for (const l of lines) {
    const k0 = keyFn(cells[l[0]]);
    if (k0 == null || k0 < 0) continue;
    if (l.every((j) => keyFn(cells[j]) === k0)) return { key: k0, line: l };
  }
  return null;
}

function applyMove(s, move = {}) {
  const fail = (error) => ({ ok: false, error, state: s });
  if (s.phase !== 'playing') return fail('The game is over.');
  const n = s.m * s.m;
  const id = Number(move.cell);
  const b = Math.floor(id / n), i = id % n;
  if (!Number.isInteger(id) || b < 0 || b >= n) return fail('That square is not on the board.');
  if (!open(s, b)) return fail('That small board is finished.');
  if (s.sendTo >= 0 && open(s, s.sendTo) && b !== s.sendTo) return fail('You have to play in the highlighted board.');
  if (s.small[b][i] !== -1) return fail('That square is taken.');
  const p = s.turn;
  const t = cloneBase(s);
  t.lastEvent = null;
  t.small = s.small.slice();
  t.small[b] = s.small[b].slice();
  t.small[b][i] = p;
  t.owner = s.owner.slice();
  t.smallLines = s.smallLines.slice();
  recordMove(t, p, [id], { auto: !!move.auto });
  const lines = boardLines(s.m, s.k);
  const won = lineWinner(t.small[b], lines, (v) => (v >= 0 ? sideKey(t, v) : null));
  if (won) {
    t.owner[b] = won.key;
    t.smallLines.push({ b, a: won.line[0], z: won.line[won.line.length - 1], p });
    t.players[p].score++;
    event(t, `🎉 {0} won a small board!`, [p], 'good');
    const big = lineWinner(t.owner, boardLines(s.m, s.k), (v) => (v >= 0 ? v : null));
    if (big) {
      t.bigLine = big.line;
      endGame(t, [p], '{0} won three boards in a row!', { who: [p] });
      return { ok: true, state: t };
    }
  } else if (!t.small[b].includes(-1)) t.owner[b] = -2;

  if (!t.owner.includes(-1)) {
    // Every board is decided and nobody has a line: most boards wins
    const counts = new Map();
    t.owner.forEach((o) => o >= 0 && counts.set(o, (counts.get(o) || 0) + 1));
    const best = Math.max(0, ...counts.values());
    const top = [...counts].filter(([, c]) => c === best).map(([k]) => k);
    if (!best || top.length > 1) {
      t.phase = 'over';
      t.result = { winners: [], draw: true, reason: 'No line of boards, and a tie for most boards.' };
    } else {
      const winner = t.players.findIndex((_, j) => sideKey(t, j) === top[0]);
      endGame(t, [winner], '{0} won the most small boards!', { who: [winner] });
    }
    return { ok: true, state: t };
  }
  t.sendTo = open(t, i) ? i : -1;
  passTurn(t);
  return { ok: true, state: t };
}

function layout(s, viewer) {
  const m = s.m, n = m * m;
  const unit = m + GAP;
  const pos = (b, i) => ({ x: (b % m) * unit + (i % m), y: Math.floor(b / m) * unit + Math.floor(i / m) });
  const regions = [];
  const live = s.phase === 'playing' ? (s.sendTo >= 0 && open(s, s.sendTo) ? [s.sendTo] : s.owner.map((_, b) => b).filter((b) => open(s, b))) : [];
  const ownerPlayer = (side) => s.players.findIndex((_, j) => sideKey(s, j) === side);
  for (let b = 0; b < n; b++) {
    const { x, y } = pos(b, 0);
    const r = { x, y, w: m, h: m, cls: live.includes(b) && live.length < n ? 'live' : '' };
    if (s.owner[b] >= 0) {
      const pl = s.players[ownerPlayer(s.owner[b])];
      Object.assign(r, { fill: pl.color, opacity: 0.25 });
    } else if (s.owner[b] === -2) Object.assign(r, { fill: '#888', opacity: 0.12 });
    regions.push(r);
  }
  const cells = [];
  for (let b = 0; b < n; b++) {
    for (let i = 0; i < n; i++) {
      const { x, y } = pos(b, i);
      const v = s.small[b][i];
      const cell = { id: b * n + i, x, y };
      if (v >= 0) cell.mark = { text: s.players[v].avatar, color: s.players[v].color };
      if (s.owner[b] !== -1) cell.cls = 'dim';
      cells.push(cell);
    }
  }
  const lines = s.smallLines.map((l) => ({ a: l.b * n + l.a, b: l.b * n + l.z, color: s.players[l.p].color }));
  if (s.bigLine) {
    const c = (b) => ({ x: (b % m) * unit + m / 2, y: Math.floor(b / m) * unit + m / 2 });
    const a = c(s.bigLine[0]), z = c(s.bigLine[s.bigLine.length - 1]);
    const w = s.result && s.result.who ? s.players[s.result.who[0]].color : '#222';
    lines.push({ x1: a.x, y1: a.y, x2: z.x, y2: z.y, color: w });
  }
  // Big marks over won boards, drawn as region text
  for (let b = 0; b < n; b++) {
    if (s.owner[b] >= 0) {
      regions[b].text = s.players[ownerPlayer(s.owner[b])].avatar;
    }
  }
  return { w: m * unit - GAP, h: m * unit - GAP, regions, cells, lines, threats: [] };
}

function target(s, id) {
  return legalMoves(s).some((mv) => mv.cell === id) ? id : null;
}

/** Bot helper. */
function heuristic(s, mv) {
  const n = s.m * s.m;
  const b = Math.floor(mv.cell / n), i = mv.cell % n;
  const me = sideKey(s, s.turn);
  const lines = boardLines(s.m, s.k);
  const board = s.small[b];
  let v = Math.random() * 0.3;
  for (const l of lines) {
    if (!l.includes(i)) continue;
    const keys = l.filter((j) => j !== i).map((j) => (board[j] >= 0 ? sideKey(s, board[j]) : null));
    const others = new Set(keys.filter((x) => x != null));
    const cnt = keys.filter((x) => x != null).length;
    if (others.size === 0) v += 1;
    else if (others.size === 1) {
      const [only] = others;
      v += only === me ? (cnt === s.k - 1 ? 60 : 4) : (cnt === s.k - 1 ? 30 : 2);
    }
  }
  // Where does this send the next player?
  if (!open(s, i) || i === b) v -= 6; // free choice for them
  else {
    const nb = s.small[i];
    for (const l of lines) {
      const keys = l.map((j) => (nb[j] >= 0 ? sideKey(s, nb[j]) : null));
      const filled = keys.filter((x) => x != null);
      if (filled.length === s.k - 1 && new Set(filled).size === 1 && filled[0] !== me) v -= 25;
    }
  }
  if (i === Math.floor(n / 2)) v += 1;
  return v;
}

export const ULTIMATE = {
  id: 'ultimate',
  name: 'Ultimate',
  icon: '🔲',
  blurb: 'Small boards inside a big one. Where you play decides where the next player goes.',
  rules: [
    'The big board is made of small boards.',
    'The square you pick sends the next player to the matching small board (top-right square → top-right board).',
    'Win a small board with three in a row to claim it. If you are sent to a finished board, play anywhere.',
    'Claim three boards in a row to win. If nobody can, most boards wins.',
    'With 3 or 4 players, Auto uses a 4×4 board of 4×4 boards.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  teams: true,
  clean,
  options: () => [
    { key: 'size', label: 'Board', hint: '4×4 of 4×4 gives 3 or 4 players more room. You still need three in a row.', choices: [{ v: 'auto', label: 'Auto' }, { v: 3, label: '3×3 of 3×3' }, { v: 4, label: '4×4 of 4×4' }] },
  ],
  describe: (o, n) => {
    const m = resolveSize(o, n);
    return [`${m}×${m} of ${m}×${m}`];
  },
  newGame,
  applyMove,
  legalMoves,
  layout,
  choices: () => [],
  hint: (s) => (s.phase === 'playing' && !(s.sendTo >= 0 && open(s, s.sendTo)) ? 'Play in any open board' : ''),
  target,
  buildMove: (s, taps) => ({ move: { cell: taps[0] } }),
  heuristic,
  smallSearch: false,
  chip: (s, i) => `🔲${s.players[i].score}`,
};

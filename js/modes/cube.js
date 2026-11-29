// 3D tic-tac-toe: a cube of n×n×n cells shown as n layers. Lines run along
// rows, columns, pillars and every diagonal, the full width of the cube.
// Cell id = z*n*n + y*n + x.

import { baseGame, cloneBase, cleanShared, sideOf, aliveSides, passTurn, endGame, recordMove } from '../core.js';

const LINE_CACHE = new Map();
/** Every straight line through the cube (13 directions), as lists of ids. */
export function cubeLines(n) {
  if (LINE_CACHE.has(n)) return LINE_CACHE.get(n);
  const dirs = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy && !dz) continue;
    // keep one of each opposite pair
    const first = [dz, dy, dx].find((v) => v !== 0);
    if (first > 0) dirs.push([dz, dy, dx]);
  }
  const lines = [];
  const inside = (v) => v >= 0 && v < n;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    for (const [dz, dy, dx] of dirs) {
      // only start at the beginning of a line
      if (inside(z - dz) && inside(y - dy) && inside(x - dx)) continue;
      const l = [];
      for (let t = 0; t < n; t++) {
        const zz = z + dz * t, yy = y + dy * t, xx = x + dx * t;
        if (!inside(zz) || !inside(yy) || !inside(xx)) break;
        l.push(zz * n * n + yy * n + xx);
      }
      if (l.length === n) lines.push(l);
    }
  }
  LINE_CACHE.set(n, lines);
  return lines;
}

function clean(o = {}, n = 2) {
  return { ...cleanShared(o, n), size: [3, 4].includes(o.size) ? o.size : 4, threats: typeof o.threats === 'boolean' ? o.threats : true };
}

function newGame({ players, opts, firstTurn = 0 }) {
  opts = clean(opts, players.length);
  const n = opts.size;
  const s = baseGame('cube', players, opts, { firstTurn });
  return Object.assign(s, { n, cells: new Array(n * n * n).fill(-1), winLine: null });
}

const center3 = 13; // middle of a 3×3×3 cube
/** The very middle of a 3×3×3 is off limits for the first move only. */
const centreBanned = (s) => s.phase === 'playing' && s.n === 3 && s.moveCount === 0;

function legalMoves(s) {
  if (s.phase !== 'playing') return [];
  const out = [];
  s.cells.forEach((v, i) => {
    if (v !== -1) return;
    if (s.n === 3 && s.moveCount === 0 && i === center3) return;
    out.push({ cell: i });
  });
  return out;
}

function applyMove(s, move = {}) {
  const fail = (error) => ({ ok: false, error, state: s });
  if (s.phase !== 'playing') return fail('The game is over.');
  const i = Number(move.cell);
  if (!Number.isInteger(i) || i < 0 || i >= s.cells.length) return fail('That square is not on the board.');
  if (s.cells[i] !== -1) return fail('That square is taken.');
  if (s.n === 3 && s.moveCount === 0 && i === center3) return fail('The first move can\'t take the very middle. It would win too easily!');
  const p = s.turn;
  const t = cloneBase(s);
  t.lastEvent = null;
  t.cells = s.cells.slice();
  t.cells[i] = p;
  recordMove(t, p, [i], { auto: !!move.auto });
  const me = sideOf(t, p);
  const line = cubeLines(t.n).find((l) => l.includes(i) && l.every((j) => t.cells[j] >= 0 && sideOf(t, t.cells[j]) === me));
  if (line) {
    t.winLine = line;
    endGame(t, [p], `{0} got ${t.n} in a row!`, { who: [p] });
    return { ok: true, state: t };
  }
  if (!t.cells.includes(-1)) {
    t.phase = 'over';
    t.result = { winners: [], draw: true, reason: 'The cube is full. It\'s a draw!' };
    return { ok: true, state: t };
  }
  passTurn(t);
  return { ok: true, state: t };
}

/** Layers side by side: 4 layers in a 2×2, 3 in a column. */
function layerPos(n, z) {
  const per = n === 4 ? 2 : 1;
  return { ox: (z % per) * (n + 0.6), oy: Math.floor(z / per) * (n + 0.9) + 0.5 };
}

function threats(s, viewer) {
  if (!s.opts.threats || s.phase !== 'playing') return [];
  const mine = viewer >= 0 ? sideOf(s, viewer) : null;
  const sides = new Set(aliveSides(s).filter((x) => x !== mine));
  const out = new Set();
  for (const l of cubeLines(s.n)) {
    const empty = l.filter((j) => s.cells[j] === -1);
    if (empty.length !== 1) continue;
    const owners = new Set(l.filter((j) => s.cells[j] >= 0).map((j) => sideOf(s, s.cells[j])));
    if (owners.size === 1 && sides.has([...owners][0])) out.add(empty[0]);
  }
  return [...out];
}

function layout(s, viewer) {
  const n = s.n;
  const regions = [], cells = [];
  for (let z = 0; z < n; z++) {
    const { ox, oy } = layerPos(n, z);
    regions.push({ x: ox, y: oy, w: n, h: n, label: `Layer ${z + 1}${z === 0 ? ' (top)' : z === n - 1 ? ' (bottom)' : ''}` });
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const id = z * n * n + y * n + x;
      const v = s.cells[id];
      const c = { id, x: ox + x, y: oy + y };
      if (v >= 0) c.mark = { text: s.players[v].avatar, color: s.players[v].color };
      if (s.winLine && s.winLine.includes(id)) c.cls = 'live';
      if (centreBanned(s) && id === center3) { c.badge = '🚫'; c.cls = 'dim'; }
      cells.push(c);
    }
  }
  const per = n === 4 ? 2 : 1;
  const rowsOfLayers = Math.ceil(n / per);
  return {
    w: per * n + (per - 1) * 0.6,
    h: rowsOfLayers * n + (rowsOfLayers - 1) * 0.9 + 0.5,
    regions,
    cells,
    lines: [],
    threats: threats(s, viewer),
  };
}

function heuristic(s, mv) {
  const i = mv.cell;
  const me = sideOf(s, s.turn);
  let v = Math.random() * 0.3;
  for (const l of cubeLines(s.n)) {
    if (!l.includes(i)) continue;
    const owners = l.filter((j) => j !== i && s.cells[j] >= 0).map((j) => sideOf(s, s.cells[j]));
    const set = new Set(owners);
    if (!set.size) v += 1;
    else if (set.size === 1) {
      const cnt = owners.length;
      const w = Math.pow(5, cnt);
      v += [...set][0] === me ? w * (cnt === s.n - 1 ? 40 : 1.1) : w * (cnt === s.n - 1 ? 25 : 1);
    }
  }
  return v;
}

export const CUBE = {
  id: 'cube',
  name: '3D',
  icon: '🧊',
  blurb: 'A cube of boards stacked in layers. Lines can go through all of them.',
  rules: [
    'The board is a cube, shown as layers from top to bottom.',
    'Get a line all the way across: in one layer, straight down through the layers, or diagonally through them.',
    'On the 3×3×3 cube, the first move can\'t take the very middle.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  teams: true,
  clean,
  options: () => [
    { key: 'size', label: 'Cube', hint: '3×3×3 is quick; 4×4×4 is the classic one.', choices: [{ v: 4, label: '4×4×4' }, { v: 3, label: '3×3×3' }] },
    { key: 'threats', label: 'Warnings', hint: 'Squares where someone could win next turn get a red ring.', choices: [{ v: true, label: '⚠️ On' }, { v: false, label: 'Off' }] },
  ],
  describe: (o) => [`${o.size}×${o.size}×${o.size} cube`],
  newGame,
  applyMove,
  legalMoves,
  layout,
  choices: () => [],
  hint: (s) => (centreBanned(s) ? '🚫 The first move can\'t take the very middle (it would win too easily)' : ''),
  target: (s, id) => (s.phase === 'playing' && s.cells[id] === -1 && !(s.n === 3 && s.moveCount === 0 && id === center3) ? id : null),
  buildMove: (s, taps) => ({ move: { cell: taps[0] } }),
  heuristic,
  chip: () => '',
  view3d: (s, viewer) => ({
    n: s.n,
    cells: s.cells.map((v, id) => ({
      id,
      x: id % s.n,
      y: Math.floor(id / s.n) % s.n,
      z: Math.floor(id / (s.n * s.n)),
      ...(v >= 0 ? { mark: { text: s.players[v].avatar, color: s.players[v].color } } : {}),
    })),
    win: s.winLine || [],
    threats: threats(s, viewer),
  }),
};

// The grid engine. One set of rules with switches covers Classic, Fading,
// Big board, Gravity, Misère, Wild, Wraparound, Cover, Capture and
// Treblecross. Each of those is a "preset" of this engine: its own name,
// defaults and lobby options.
//
// state.cells[i] is a stack of pieces (most modes only ever have one); the
// top piece is the last one. A piece is { p: player, s: symbol|null,
// z: size 1-3 (Cover), t: move number, sh: shielded }.
// state.mask[i] is 1 for a cell on the board, 0 for a hole.
// state.rock[i] is 1 for a blocked cell.

import {
  baseGame, cloneBase, cleanShared, sideCount, sideOf, passTurn, event, endGame, endByScore,
  eliminate, aliveSides, recordMove, rng, shuffle, nextInOrder,
} from '../core.js';

export const SHAPES = [
  { id: 'square', label: 'Square', icon: '⬛' },
  { id: 'plus', label: 'Plus', icon: '➕' },
  { id: 'heart', label: 'Heart', icon: '❤️' },
  { id: 'holes', label: 'Holes', icon: '🧀' },
  { id: 'random', label: 'Surprise', icon: '🎲' },
];

export const POWERS = [
  { id: 'double', icon: '⏩', label: 'Double', hint: 'Place two marks this turn. The second one can\'t finish a line.', instant: true },
  { id: 'bomb', icon: '💣', label: 'Bomb', hint: 'Remove a mark of someone else\'s.' },
  { id: 'swap', icon: '🔄', label: 'Swap', hint: 'Swap one of your marks with a mark next to it.' },
  { id: 'rock', icon: '🪨', label: 'Rock', hint: 'Put a rock on an empty square. Nobody can use it.' },
  { id: 'shield', icon: '🛡️', label: 'Shield', hint: 'Your next mark can\'t be bombed, swapped, covered or captured.', instant: true },
  { id: 'skip', icon: '🚫', label: 'Skip', hint: 'Skip the next player.', instant: true },
];

const SIZE_NAMES = { 1: 'Small', 2: 'Medium', 3: 'Large' };
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];
const DIRS8 = [[0, 1], [1, 0], [1, 1], [1, -1], [0, -1], [-1, 0], [-1, -1], [-1, 1]];
export const MAX = 20;
const GROW_START = 5;
const CAPTURES_TO_WIN = 5;

// ---------------------------------------------------------------------------
// Board shapes (same as Squares)
// ---------------------------------------------------------------------------
export function shapeMask(rows, cols, shape, rand = Math.random) {
  const m = new Array(rows * cols).fill(1);
  const set = (fn) => {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) m[r * cols + c] = fn(r, c) ? 1 : 0;
  };
  if (shape === 'plus' && rows >= 5 && cols >= 5) {
    const band = (i, n) => {
      let w = Math.max(1, Math.round(n / 3));
      if ((n - w) % 2) w++;
      const start = (n - w) / 2;
      return i >= start && i < start + w;
    };
    set((r, c) => band(r, rows) || band(c, cols));
  } else if (shape === 'heart' && rows >= 6 && cols >= 6) {
    set((r, c) => {
      const x = ((c + 0.5) / cols * 2 - 1) * 1.18;
      const y = 1.3 - ((r + 0.5) / rows) * 2.25;
      const a = x * x + y * y - 1;
      return a * a * a - x * x * y * y * y <= 0;
    });
  } else if (shape === 'holes' && rows >= 5 && cols >= 5) {
    set((r, c) => !(r % 4 === 2 && c % 4 === 2 && r < rows - 1 && c < cols - 1));
  } else if (shape === 'random' && rows * cols >= 25) {
    const holes = Math.floor(rows * cols * 0.12);
    for (let i = 0; i < holes; i++) m[Math.floor(rand() * m.length)] = 0;
  }
  if (m.filter(Boolean).length < 4) m.fill(1);
  return m;
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------
const ROWS = {
  size: (p) => ({ key: 'size', label: 'Board size', hint: p.sizeHint || 'Auto picks a size that suits the number of players.', choices: p.sizes.map((v) => ({ v, label: sizeLabel(v) })) }),
  k: () => ({ key: 'k', label: 'Line to win', hint: 'How many in a row you need.', choices: ['auto', 3, 4, 5, 6].map((v) => ({ v, label: v === 'auto' ? 'Auto' : `${v} in a row` })) }),
  exact: () => ({ key: 'exact', label: 'Exactly', hint: 'A line longer than needed doesn\'t count.', choices: [{ v: false, label: 'Off' }, { v: true, label: 'On' }] }),
  scoring: () => ({ key: 'scoring', label: 'Winning', hint: 'Points: play until the board is full. Every line scores a point.', choices: [{ v: 'line', label: 'First line wins' }, { v: 'points', label: '🏅 Points' }] }),
  fade: (p) => ({ key: 'fade', label: 'Fading', hint: 'You only keep your newest marks. Your oldest one fades away when you place another.', choices: [{ v: 0, label: 'Off' }, { v: 'auto', label: 'Auto' }, { v: 3, label: 'Keep 3' }, { v: 4, label: '4' }, { v: 5, label: '5' }, { v: 6, label: '6' }], locked: p.base.fade ? [0] : null }),
  shape: () => ({ key: 'shape', label: 'Board shape', hint: 'Striped squares are holes. 🎲 Surprise makes a new one every game.', choices: SHAPES.map((s) => ({ v: s.id, label: `${s.icon} ${s.label}` })) }),
  rocks: () => ({ key: 'rocks', label: 'Rocks', hint: '🪨 Rocks block some squares. Nobody can use them.', choices: [{ v: 0, label: 'Off' }, { v: 1, label: '🪨 A few' }, { v: 2, label: 'Lots' }] }),
  powerups: () => ({ key: 'powerups', label: 'Power-ups', hint: 'Everyone gets one of each. ⚡ squares give you another.', choices: [{ v: false, label: 'Off' }, { v: true, label: '⚡ On' }] }),
  twists: (p) => ({
    type: 'toggles',
    label: 'Twists',
    hint: 'Mix in rules from other modes.',
    items: [
      { key: 'gravity', label: '⬇️ Gravity' },
      { key: 'wrap', label: '🍩 Wraparound' },
      { key: 'misere', label: '🙃 Misère' },
      { key: 'wild', label: '🃏 Wild' },
      { key: 'cover', label: '🪆 Cover' },
      { key: 'capture', label: '✂️ Capture' },
    ].filter((it) => !p.base[it.key] && !(p.noTwists || []).includes(it.key)),
  }),
  perTurn: () => ({ key: 'perTurn', label: 'Marks per turn', hint: 'Two marks a turn (the very first turn is one) are much harder to block, so big groups get winners. Auto uses two when lots of people play.', choices: [{ v: 'auto', label: 'Auto' }, { v: 1, label: 'One' }, { v: 2, label: 'Two' }] }),
  threats: () => ({ key: 'threats', label: 'Warnings', hint: 'Squares where someone could win next turn get a red ring, so everyone can help block.', choices: [{ v: true, label: '⚠️ On' }, { v: false, label: 'Off' }] }),
};

function sizeLabel(v) {
  if (v === 'auto') return 'Auto';
  if (v === 'grow') return '🌱 Expanding';
  const [r, c] = v.split('x');
  return r === '1' ? `${c} long` : `${r}×${c}`;
}

/** Default board for a number of sides, per preset. */
const AUTO = {
  small: (n) => [null, null, [3, 3, 3], [6, 6, 3], [7, 7, 3], [7, 7, 3], [8, 8, 3], [8, 8, 3], [9, 9, 3]][n],
  big: (n) => [null, null, [11, 11, 5], [9, 9, 4], [10, 10, 4], [12, 12, 4], [12, 12, 4], [14, 14, 4], [14, 14, 4]][n],
  gravity: (n) => [null, null, [6, 7, 4], [7, 8, 4], [8, 9, 4], [9, 10, 4], [9, 10, 4], [10, 12, 4], [10, 12, 4]][n],
  wrap: (n) => [null, null, [5, 5, 4], [6, 6, 4], [7, 7, 4], [8, 8, 4], [8, 8, 4], [9, 9, 4], [9, 9, 4]][n],
  capture: (n) => [null, null, [11, 11, 5], [11, 11, 5], [13, 13, 5], [13, 13, 5], [15, 15, 5], [15, 15, 5], [15, 15, 5]][n],
  treble: (n) => [1, 6 + 5 * n, 3],
};

/** Resolve the lobby options into the board actually played. */
export function resolve(preset, o, nPlayers) {
  const sides = Math.max(2, Math.min(8, sideCount(o, nPlayers)));
  const auto = AUTO[preset.auto](sides);
  let rows, cols, grow = false;
  if (o.size === 'grow') {
    rows = cols = GROW_START;
    grow = true;
  } else if (o.size && o.size !== 'auto') {
    [rows, cols] = o.size.split('x').map(Number);
  } else [rows, cols] = auto;
  let k = o.k === 'auto' || !o.k ? auto[2] : o.k;
  if (preset.base.cross) k = 3;
  if (!grow) k = Math.min(k, Math.max(rows, cols));
  let fade = o.fade === 'auto' ? k : o.fade || 0;
  if (fade) fade = Math.max(fade, k);
  const perTurn = o.perTurn === 'auto' || o.perTurn == null ? (preset.rows.includes('perTurn') && sides >= (k >= 4 ? 3 : 4) ? 2 : 1) : o.perTurn;
  return { rows, cols, k, grow, fade, perTurn };
}

function makeClean(preset) {
  return (o = {}, nPlayers = 2) => {
    const d = { ...DEFAULTS, ...preset.base };
    const pick = (key, list) => (list.includes(o[key]) ? o[key] : d[key]);
    const out = {
      ...cleanShared(o, nPlayers),
      size: pick('size', preset.sizes),
      k: pick('k', ['auto', 3, 4, 5, 6]),
      exact: typeof o.exact === 'boolean' ? o.exact : d.exact,
      scoring: pick('scoring', ['line', 'points']),
      fade: pick('fade', [0, 'auto', 3, 4, 5, 6]),
      shape: pick('shape', SHAPES.map((s) => s.id)),
      rocks: pick('rocks', [0, 1, 2]),
      powerups: typeof o.powerups === 'boolean' ? o.powerups : d.powerups,
      threats: typeof o.threats === 'boolean' ? o.threats : d.threats,
      perTurn: ['auto', 1, 2].includes(o.perTurn) ? o.perTurn : d.perTurn,
    };
    for (const key of ['gravity', 'wrap', 'misere', 'wild', 'cover', 'capture']) out[key] = preset.base[key] ? true : !!o[key];
    out.cross = !!preset.base.cross;
    const shown = new Set(preset.rows);
    for (const key of ['k', 'exact', 'scoring', 'fade', 'shape', 'rocks', 'powerups', 'threats', 'perTurn']) if (!shown.has(key)) out[key] = d[key];
    if (preset.base.fade && !out.fade) out.fade = 'auto';
    // Rules that don't mix
    if (out.cross) out.wild = out.cover = out.capture = out.gravity = false;
    if (out.gravity) { out.cover = false; if (out.size === 'grow') out.size = d.size; out.shape = 'square'; }
    if (out.cover) { out.capture = false; out.fade = 0; out.wild = false; }
    if (out.wild) out.capture = false;
    if (out.wrap) { if (out.size === 'grow') out.size = d.size; out.shape = 'square'; }
    if (out.size === 'grow') out.shape = 'square';
    return out;
  };
}

const DEFAULTS = {
  size: 'auto', k: 'auto', exact: false, scoring: 'line', fade: 0, shape: 'square', rocks: 0, powerups: false, threats: true, perTurn: 'auto',
  gravity: false, wrap: false, misere: false, wild: false, cover: false, capture: false, cross: false,
};

// ---------------------------------------------------------------------------
// Board helpers
// ---------------------------------------------------------------------------
const top = (s, i) => {
  const st = s.cells[i];
  return st.length ? st[st.length - 1] : null;
};
const onBoard = (s, i) => i >= 0 && i < s.mask.length && s.mask[i] === 1 && !s.rock[i];

/** Step from cell i by (dr, dc). -1 when off the board. */
function step(s, i, dr, dc) {
  const { rows, cols } = s;
  let r = Math.floor(i / cols) + dr, c = (i % cols) + dc;
  if (s.wrap) {
    r = (r + rows) % rows;
    c = (c + cols) % cols;
  } else if (r < 0 || r >= rows || c < 0 || c >= cols) return -1;
  return r * cols + c;
}

/** Who a piece counts for when making lines. null = nobody. */
function keyOf(s, piece) {
  if (!piece) return null;
  if (s.opts.wild || s.opts.cross) return piece.s;
  if (s.players[piece.p] && s.players[piece.p].out) return null;
  return 'p' + sideOf(s, piece.p);
}
const keyAt = (s, i) => (onBoard(s, i) ? keyOf(s, top(s, i)) : null);

/** The run of same-key cells through i in direction d, in order. */
function runThrough(s, i, d, key, keyFn = (j) => keyAt(s, j)) {
  if (!key) return [i];
  const [dr, dc] = d;
  const limit = Math.max(s.rows, s.cols);
  const back = [];
  let j = i;
  for (let n = 1; n < limit; n++) {
    j = step(s, j, -dr, -dc);
    if (j < 0 || j === i || keyFn(j) !== key) break;
    back.push(j);
  }
  const fwd = [];
  j = i;
  for (let n = 1; n + back.length < limit; n++) {
    j = step(s, j, dr, dc);
    if (j < 0 || j === i || back.includes(j) || keyFn(j) !== key) break;
    fwd.push(j);
  }
  return [...back.reverse(), i, ...fwd];
}

/** Lines of `k` (or more) through cell i for its top piece's key. */
function linesThrough(s, i, key, keyFn) {
  const out = [];
  if (!key) return out;
  DIRS.forEach((d, di) => {
    const run = runThrough(s, i, d, key, keyFn);
    if (s.exact ? run.length === s.k : run.length >= s.k) out.push({ run, di });
  });
  return out;
}

/** Windows of exactly k cells, through i, that haven't scored yet. */
function newWindows(s, i, key) {
  const found = [];
  DIRS.forEach((d, di) => {
    const run = runThrough(s, i, d, key);
    if (run.length < s.k) return;
    const at = run.indexOf(i);
    for (let a = Math.max(0, at - s.k + 1); a <= Math.min(at, run.length - s.k); a++) {
      const id = `${run[a]}:${di}`;
      if (!s.scored.includes(id)) found.push({ id, run: run.slice(a, a + s.k) });
    }
  });
  return found;
}

/** For Gravity: the cell a piece dropped in column c lands on, or -1. */
function dropCell(s, c) {
  let land = -1;
  for (let r = 0; r < s.rows; r++) {
    const i = r * s.cols + c;
    if (!onBoard(s, i) || top(s, i)) break;
    land = i;
  }
  return land;
}

function canPlaceAt(s, i, z, p) {
  if (!onBoard(s, i)) return false;
  const t = top(s, i);
  if (!t) return true;
  if (!s.opts.cover) return false;
  return t.z < z && !t.sh;
}

/** All placements for player p: [{ cell, sym?, size? }]. */
function placements(s, p = s.turn) {
  const out = [];
  const pl = s.players[p];
  const syms = s.opts.wild ? ['X', 'O'] : s.opts.cross ? ['X'] : [null];
  const sizes = s.opts.cover ? [3, 2, 1].filter((z) => pl.stock[z - 1] > 0) : [null];
  const cells = [];
  if (s.opts.gravity) {
    for (let c = 0; c < s.cols; c++) {
      const i = dropCell(s, c);
      if (i >= 0) cells.push(i);
    }
  } else for (let i = 0; i < s.mask.length; i++) if (onBoard(s, i)) cells.push(i);
  for (const i of cells) {
    for (const z of sizes) {
      if (!canPlaceAt(s, i, z || 1, p)) continue;
      for (const sym of syms) out.push({ cell: i, sym, size: z });
    }
  }
  return out;
}

function clone(s) {
  const n = cloneBase(s);
  n.cells = s.cells.slice();
  n.rock = s.rock.slice();
  n.bonus = s.bonus.slice();
  n.scored = s.scored.slice();
  n.winLines = s.winLines.slice();
  return n;
}

/** Expanding board: add a row or column when someone plays on the edge. */
function grow(s, i) {
  const same = (j) => j;
  if (!s.grow) return same;
  const r = Math.floor(i / s.cols), c = i % s.cols;
  const addTop = r === 0 && s.rows < MAX, addBottom = r === s.rows - 1 && s.rows + (addTop ? 1 : 0) < MAX;
  const addLeft = c === 0 && s.cols < MAX, addRight = c === s.cols - 1 && s.cols + (addLeft ? 1 : 0) < MAX;
  if (!addTop && !addBottom && !addLeft && !addRight) return same;
  const nr = s.rows + addTop + addBottom, nc = s.cols + addLeft + addRight;
  const oc = s.cols;
  const map = (j) => (Math.floor(j / oc) + addTop) * nc + (j % oc) + addLeft;
  const fresh = (fill) => new Array(nr * nc).fill(fill);
  const cells = fresh(null).map(() => []), mask = fresh(1), rock = fresh(0), bonus = fresh(0);
  for (let j = 0; j < s.cells.length; j++) {
    const m = map(j);
    cells[m] = s.cells[j];
    mask[m] = s.mask[j];
    rock[m] = s.rock[j];
    bonus[m] = s.bonus[j];
  }
  const fix = (list) => list.map(map);
  s.scored = s.scored.map((id) => {
    const [j, di] = id.split(':');
    return `${map(+j)}:${di}`;
  });
  s.winLines = s.winLines.map((l) => ({ ...l, cells: fix(l.cells) }));
  if (s.lastMove) s.lastMove = { ...s.lastMove, cells: fix(s.lastMove.cells), faded: fix(s.lastMove.faded || []) };
  s.recent = s.recent.map((m) => ({ ...m, cells: fix(m.cells) }));
  Object.assign(s, { rows: nr, cols: nc, cells, mask, rock, bonus });
  return map;
}

// ---------------------------------------------------------------------------
// New game
// ---------------------------------------------------------------------------
function makeNewGame(preset, clean) {
  return ({ players, opts, seed = Date.now(), firstTurn = 0 }) => {
    opts = clean(opts, players.length);
    const rand = rng(seed);
    const { rows, cols, k, grow: growing, fade, perTurn } = resolve(preset, opts, players.length);
    const n = rows * cols;
    const mask = shapeMask(rows, cols, opts.shape, rand);
    const rock = new Array(n).fill(0);
    const bonus = new Array(n).fill(0);
    const open = shuffle(mask.map((m, i) => (m ? i : -1)).filter((i) => i >= 0), rand);
    if (opts.rocks && n >= 16) {
      const count = Math.round(open.length * (opts.rocks === 1 ? 0.06 : 0.13)) || 1;
      for (const i of open.splice(0, count)) rock[i] = 1;
    }
    if (opts.powerups) {
      const count = Math.max(2, Math.round(open.length / 18));
      for (const i of open.splice(0, count)) bonus[i] = 1;
    }
    const nSides = sideCount(opts, players.length);
    const perSize = opts.cover ? Math.max(2, Math.ceil((n * 0.9) / (nSides * 3) / (opts.teams ? players.length / nSides : 1))) : 0;
    const s = baseGame(preset.id, players, opts, {
      firstTurn,
      extra: () => ({
        caps: 0,
        stock: opts.cover ? [perSize, perSize, perSize] : null,
        powers: opts.powerups ? { double: 1, bomb: 1, swap: 1, rock: 1, shield: 1, skip: players.length > 2 ? 1 : 0 } : null,
        shieldNext: false,
      }),
    });
    const playable = mask.filter((m, i) => m && !rock[i]).length;
    return Object.assign(s, {
      rows, cols, k, fade, perTurn, grow: growing, wrap: opts.wrap, exact: opts.exact,
      cells: Array.from({ length: n }, () => []),
      mask, rock, bonus,
      scored: [],
      winLines: [],
      extraPlace: 0,
      placesLeft: 1, // the very first turn is always one mark
      onExtra: false,
      powerUsed: false,
      movesLeft: opts.scoring === 'points' && fade ? playable : null,
    });
  };
}

// ---------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------
const fail = (s, error) => ({ ok: false, error, state: s });

function applyMove(s, move = {}) {
  if (s.phase !== 'playing') return fail(s, 'The game is over.');
  if (move.power) return applyPower(s, move);
  const p = s.turn;
  const me = s.players[p];
  let i = Number(move.cell);
  if (!Number.isInteger(i) || i < 0 || i >= s.mask.length) return fail(s, 'That square is not on the board.');
  if (s.opts.gravity) {
    i = dropCell(s, i % s.cols);
    if (i < 0) return fail(s, 'That column is full.');
  }
  const z = s.opts.cover ? Number(move.size) : 1;
  if (s.opts.cover && (![1, 2, 3].includes(z) || !(me.stock[z - 1] > 0))) return fail(s, `You have no ${SIZE_NAMES[z] ? SIZE_NAMES[z].toLowerCase() : ''} pieces left.`);
  if (!onBoard(s, i)) return fail(s, 'That square is not on the board.');
  if (!canPlaceAt(s, i, z, p)) {
    const t = top(s, i);
    if (t && s.opts.cover) return fail(s, t.sh ? 'That piece has a shield.' : 'You can only cover a smaller piece.');
    return fail(s, 'That square is taken.');
  }
  const sym = s.opts.wild ? (move.sym === 'O' ? 'O' : 'X') : s.opts.cross ? 'X' : null;

  const n = clone(s);
  n.lastEvent = null;
  const nm = n.players[p];
  const piece = { p, s: sym, z, t: n.moveCount + 1, sh: !!nm.shieldNext };
  nm.shieldNext = false;
  n.cells[i] = [...n.cells[i], piece];
  if (s.opts.cover) nm.stock[z - 1]--;
  const faded = [];
  const changed = [i];

  // ⚡ square: a new power-up
  if (n.bonus[i]) {
    n.bonus[i] = 0;
    const list = POWERS.filter((pw) => pw.id !== 'skip' || n.order.length > 2);
    const pw = list[Math.floor(rng(n.moveCount * 7919 + i)() * list.length)];
    nm.powers[pw.id] = (nm.powers[pw.id] || 0) + 1;
    event(n, `⚡ {0} found a power-up: ${pw.icon} ${pw.label}!`, [p], 'power');
  }

  // Fading: only your newest marks stay
  if (n.fade) {
    const mine = [];
    n.cells.forEach((st, j) => st.forEach((pc) => pc.p === p && mine.push({ j, t: pc.t })));
    mine.sort((a, b) => a.t - b.t);
    while (mine.length > n.fade) {
      const old = mine.shift();
      n.cells[old.j] = n.cells[old.j].filter((pc) => !(pc.p === p && pc.t === old.t));
      faded.push(old.j);
    }
  }

  // Capture: sandwich two of someone else's marks
  let captured = 0;
  if (s.opts.capture) {
    const myKey = keyOf(n, piece);
    for (const [dr, dc] of DIRS8) {
      const a = step(n, i, dr, dc), b = a >= 0 ? step(n, a, dr, dc) : -1, c = b >= 0 ? step(n, b, dr, dc) : -1;
      if (c < 0) continue;
      const ka = keyAt(n, a), kb = keyAt(n, b);
      if (!ka || ka === myKey || ka !== kb || keyAt(n, c) !== myKey) continue;
      if (top(n, a).sh || top(n, b).sh) continue;
      n.cells[a] = [];
      n.cells[b] = [];
      faded.push(a, b);
      captured++;
    }
    if (captured) {
      nm.caps += captured;
      if (s.opts.scoring === 'points') nm.score += captured;
      event(n, `✂️ {0} captured ${captured === 1 ? 'two marks' : captured * 2 + ' marks'}!`, [p], 'good');
    }
  }

  const map = grow(n, i);
  const at = map(i);
  recordMove(n, p, [at], { faded: faded.map(map), auto: !!move.auto, sym, size: s.opts.cover ? z : null });

  if (s.onExtra) {
    // The second mark of a Double can't finish a line
    const key = keyOf(n, piece);
    if (n.opts.scoring === 'line' && !n.opts.misere && linesThrough(n, at, key).length) return fail(s, 'Your extra mark from ⏩ Double can\'t finish a line.');
  }

  scoreLines(n, [at], p);
  if (n.phase === 'over') return { ok: true, state: n };
  if (s.opts.capture && n.opts.scoring === 'line' && nm.caps >= CAPTURES_TO_WIN) {
    endGame(n, [p], `{0} captured ${CAPTURES_TO_WIN * 2} marks!`, { who: [p] });
    return { ok: true, state: n };
  }
  if (n.movesLeft != null) n.movesLeft--;
  finishTurn(n, p);
  return { ok: true, state: n };
}

/** Check for lines through the changed cells and score them. Mutates n. */
function scoreLines(n, cells, mover) {
  const points = n.opts.scoring === 'points';
  const sideKey = 'p' + sideOf(n, mover);
  for (const c of cells) {
    const key = keyAt(n, c);
    if (!key) continue;
    // Whose line is it? Your own symbol, or for Wild/Treblecross whoever placed last.
    const owner = n.opts.wild || n.opts.cross || key === sideKey ? mover : top(n, c).p;
    if (points) {
      const wins = newWindows(n, c, key);
      if (!wins.length) continue;
      for (const w of wins) {
        n.scored.push(w.id);
        n.winLines.push({ cells: [w.run[0], w.run[w.run.length - 1]], p: owner });
      }
      const pts = wins.length * (n.opts.misere ? -1 : 1);
      n.players[owner].score += pts;
      event(n, n.opts.misere ? `🙃 {0} made ${wins.length === 1 ? 'a line' : wins.length + ' lines'}: ${pts} point${pts === -1 ? '' : 's'}!` : `🎉 {0} made ${wins.length === 1 ? 'a line' : wins.length + ' lines'}! +${pts}`, [owner], n.opts.misere ? 'bad' : 'good');
      continue;
    }
    const lines = linesThrough(n, c, key);
    if (!lines.length) continue;
    for (const l of lines) n.winLines.push({ cells: [l.run[0], l.run[l.run.length - 1]], p: owner });
    if (n.opts.misere) {
      const sides = aliveSides(n);
      if (sides.length <= 2) {
        const other = sides.find((sd) => sd !== sideOf(n, owner));
        const winner = n.players.findIndex((_, j) => sideOf(n, j) === other);
        endGame(n, winner >= 0 ? [winner] : [], '{0} made a line, so they lose!', { who: [owner] });
        return;
      }
      eliminate(n, owner);
      // their pieces stay on the board but no longer count
      n.winLines = n.winLines.filter((l) => l.p !== owner);
      event(n, '🙃 {0} made a line and is out!', [owner], 'bad');
      continue;
    }
    endGame(n, [owner], '{0} got ' + n.k + ' in a row!', { who: [owner] });
    return;
  }
}

/** Pass the turn on, and end the game if nobody can move. Mutates n. */
function finishTurn(n, p) {
  if (n.extraPlace > 0) {
    n.extraPlace--;
    n.onExtra = true;
    if (placements(n, p).length) return;
  }
  n.onExtra = false;
  if (n.placesLeft > 1) {
    // Two marks a turn: place the second one
    n.placesLeft--;
    if (placements(n, p).length) return;
  }
  if (n.movesLeft != null && n.movesLeft <= 0) return endByScore(n, 'Out of moves!');
  passTurn(n);
  n.placesLeft = n.perTurn || 1;
  // Skip anyone who can't place (Cover: out of pieces that fit)
  for (let tries = 0; tries < n.players.length; tries++) {
    if (placements(n, n.turn).length) return;
    if (!n.opts.cover) break;
    event(n, '{0} has no move and passes.', [n.turn]);
    passTurn(n);
  }
  if (!placements(n, n.turn).length) {
    if (n.opts.scoring === 'points') return endByScore(n, 'The board is full!');
    if (n.opts.misere && aliveSides(n).length > 2) {
      const alive = n.players.map((_, j) => j).filter((j) => !n.players[j].out);
      return endGame(n, alive, 'The board is full! Everyone still in shares the win.');
    }
    n.phase = 'over';
    n.result = { winners: [], draw: true, reason: 'The board is full. It\'s a draw!' };
  }
}

function applyPower(s, move) {
  const p = s.turn;
  const me = s.players[p];
  const kind = move.power;
  const def = POWERS.find((x) => x.id === kind);
  if (!def || !me.powers || !(me.powers[kind] > 0)) return fail(s, "You don't have that power-up.");
  if (s.powerUsed) return fail(s, 'One power-up per turn.');
  if (s.extraPlace || s.onExtra) return fail(s, 'Place your extra mark first.');
  const n = clone(s);
  n.lastEvent = null;
  const nm = n.players[p];
  const mine = (j) => top(n, j) && keyOf(n, top(n, j)) === 'p' + sideOf(n, p) && top(n, j).p >= 0;
  const theirs = (j) => {
    const t = top(n, j);
    return t && !t.sh && !(n.players[t.p] && n.players[t.p].out) && sideOf(n, t.p) !== sideOf(n, p);
  };
  if (kind === 'double') {
    n.extraPlace = 1;
    event(n, '⏩ {0} used Double: two marks this turn!', [p], 'power');
  } else if (kind === 'shield') {
    nm.shieldNext = true;
    event(n, '🛡️ {0}\'s next mark has a shield!', [p], 'power');
  } else if (kind === 'skip') {
    if (n.order.filter((j) => !n.players[j].out).length < 3) return fail(s, 'Skip needs 3 or more players.');
    n.skipNext = true;
    event(n, '🚫 {0} will skip the next player!', [p], 'power');
  } else if (kind === 'bomb') {
    const j = Number(move.cell);
    if (!onBoard(n, j) || !theirs(j)) return fail(s, 'Pick a mark of someone else\'s (not shielded).');
    const victim = top(n, j).p;
    n.cells[j] = n.cells[j].slice(0, -1);
    recordMove(n, p, [j], { power: 'bomb' });
    n.moveCount--; // a power-up isn't a move
    event(n, '💣 {0} bombed {1}\'s mark!', [p, victim], 'power');
  } else if (kind === 'rock') {
    const j = Number(move.cell);
    if (!onBoard(n, j) || top(n, j) || n.bonus[j]) return fail(s, 'Pick an empty square.');
    n.rock[j] = 1;
    event(n, '🪨 {0} dropped a rock!', [p], 'power');
  } else if (kind === 'swap') {
    const [a, b] = (move.cells || []).map(Number);
    if (!onBoard(n, a) || !onBoard(n, b) || !mine(a) || top(n, a).sh || !theirs(b) || !adjacent(n, a, b)) return fail(s, 'Swap one of your marks with someone else\'s mark next to it.');
    const ta = n.cells[a], tb = n.cells[b];
    n.cells[a] = [...ta.slice(0, -1), tb[tb.length - 1]];
    n.cells[b] = [...tb.slice(0, -1), ta[ta.length - 1]];
    const victim = tb[tb.length - 1].p;
    event(n, '🔄 {0} swapped with {1}!', [p, victim], 'power');
    scoreLines(n, [b, a], p);
  } else return fail(s, 'Unknown power-up.');
  nm.powers[kind]--;
  n.powerUsed = true;
  return { ok: true, state: n };
}

function adjacent(s, a, b) {
  return DIRS8.some(([dr, dc]) => step(s, a, dr, dc) === b);
}

// ---------------------------------------------------------------------------
// For the screen
// ---------------------------------------------------------------------------
function legalMoves(s) {
  return s.phase === 'playing' ? placements(s, s.turn) : [];
}

/** Cells where some other side could finish a line next turn. */
function threats(s, viewer) {
  if (!s.opts.threats || s.opts.scoring !== 'line' || s.opts.misere || s.opts.wild || s.opts.cross || s.phase !== 'playing') return [];
  const mySide = viewer >= 0 ? sideOf(s, viewer) : null;
  const sides = aliveSides(s).filter((sd) => sd !== mySide);
  const cells = s.opts.gravity
    ? Array.from({ length: s.cols }, (_, c) => dropCell(s, c)).filter((i) => i >= 0)
    : s.cells.map((_, i) => i).filter((i) => onBoard(s, i) && !top(s, i));
  const out = [];
  for (const i of cells) {
    for (const sd of sides) {
      const key = 'p' + sd;
      const kf = (j) => (j === i ? key : keyAt(s, j));
      if (linesThrough(s, i, key, kf).length) { out.push(i); break; }
    }
  }
  return out;
}

function layout(s, viewer) {
  const cells = [];
  const fadeNext = new Set();
  if (s.fade) {
    // Each player's oldest mark, once they have a full set, is about to go
    const oldest = new Map();
    const count = new Map();
    s.cells.forEach((st, j) => st.forEach((pc) => {
      count.set(pc.p, (count.get(pc.p) || 0) + 1);
      const o = oldest.get(pc.p);
      if (!o || pc.t < o.t) oldest.set(pc.p, { j, t: pc.t });
    }));
    for (const [p, o] of oldest) if (count.get(p) >= s.fade) fadeNext.add(o.j);
  }
  for (let i = 0; i < s.mask.length; i++) {
    if (!s.mask[i]) continue;
    const x = i % s.cols, y = Math.floor(i / s.cols);
    if (s.rock[i]) { cells.push({ id: i, x, y, rock: true }); continue; }
    const t = top(s, i);
    const cell = { id: i, x, y };
    if (s.bonus[i]) cell.badge = '⚡';
    if (t) {
      const pl = s.players[t.p];
      cell.mark = {
        text: t.s || pl.avatar,
        sym: !!t.s,
        color: pl.color,
        scale: s.opts.cover ? [0.5, 0.72, 0.95][t.z - 1] : 1,
        faded: fadeNext.has(i),
        dead: pl.out,
        shield: t.sh,
        under: s.cells[i].length - 1,
      };
    }
    cells.push(cell);
  }
  const lines = s.winLines.map((l) => ({ a: l.cells[0], b: l.cells[1], color: s.players[l.p].color }));
  if (s.wrap) return wrapLayout(s, cells, lines, threats(s, viewer));
  return { w: s.cols, h: s.rows, cells, lines, threats: threats(s, viewer) };
}

/**
 * On a wraparound board, draw a faded copy of the far edges around the real
 * board, so a line that runs off one side can be seen carrying on from the
 * other. The copies can't be tapped (their ids aren't squares).
 */
function wrapLayout(s, cells, lines, threatIds) {
  const g = Math.min(2, Math.max(1, s.k - 2));
  const out = cells.map((c) => ({ ...c, x: c.x + g, y: c.y + g }));
  for (let y = -g; y < s.rows + g; y++) {
    for (let x = -g; x < s.cols + g; x++) {
      if (x >= 0 && x < s.cols && y >= 0 && y < s.rows) continue;
      const src = cells[((y + s.rows) % s.rows) * s.cols + ((x + s.cols) % s.cols)];
      const ghost = { id: `ghost-${x}-${y}`, x: x + g, y: y + g, cls: 'ghost' };
      if (src && src.mark) ghost.mark = { ...src.mark, faded: true };
      out.push(ghost);
    }
  }
  // A winning line can run off an edge. Find which way round it runs, then
  // slide it so as many of its squares as possible are on the real board,
  // and draw it there (dipping into the copies only where it has to).
  const wrapLines = lines.map((l) => {
    const ax = l.a % s.cols, ay = Math.floor(l.a / s.cols);
    const rx = (l.b % s.cols) - ax, ry = Math.floor(l.b / s.cols) - ay;
    let dx = rx, dy = ry, len = Infinity;
    for (const cx of [rx, rx - s.cols, rx + s.cols]) for (const cy of [ry, ry - s.rows, ry + s.rows]) {
      const L = Math.max(Math.abs(cx), Math.abs(cy));
      const straight = cx === 0 || cy === 0 || Math.abs(cx) === Math.abs(cy);
      if (straight && L >= s.k - 1 && L < len) { len = L; dx = cx; dy = cy; }
    }
    const sx = Math.sign(dx), sy = Math.sign(dy);
    let best = null;
    for (const ox of [0, -s.cols, s.cols]) for (const oy of [0, -s.rows, s.rows]) {
      let inside = 0, fits = true;
      for (let i = 0; i <= len; i++) {
        const x = ax + ox + sx * i, y = ay + oy + sy * i;
        if (x >= 0 && x < s.cols && y >= 0 && y < s.rows) inside++;
        if (x < -g || x >= s.cols + g || y < -g || y >= s.rows + g) fits = false;
      }
      if (fits && (!best || inside > best.inside)) best = { inside, x: ax + ox, y: ay + oy };
    }
    const st = best || { x: ax, y: ay };
    return { x1: st.x + g + 0.5, y1: st.y + g + 0.5, x2: st.x + dx + g + 0.5, y2: st.y + dy + g + 0.5, color: l.color };
  });
  return {
    w: s.cols + 2 * g,
    h: s.rows + 2 * g,
    regions: [{ x: g, y: g, w: s.cols, h: s.rows, cls: 'wrap-edge' }],
    cells: out,
    lines: wrapLines,
    threats: threatIds,
  };
}

function choices(s, viewer) {
  if (s.phase !== 'playing' || viewer !== s.turn) return [];
  const me = s.players[viewer];
  const groups = [];
  if (s.opts.wild) groups.push({ group: 'sym', label: 'Place', items: [{ id: 'X', label: 'X', big: true }, { id: 'O', label: 'O', big: true }] });
  if (s.opts.cover) {
    groups.push({
      group: 'size',
      label: 'Piece',
      items: [3, 2, 1].map((z) => ({ id: z, label: `${['', '•', '●', '⬤'][z]} ${SIZE_NAMES[z]} ×${me.stock[z - 1]}`, disabled: !me.stock[z - 1] })),
    });
  }
  if (me.powers) {
    groups.push({
      group: 'power',
      label: 'Power-ups',
      toggle: true,
      items: POWERS.filter((pw) => pw.id !== 'skip' || s.order.filter((j) => !s.players[j].out).length > 2).map((pw) => ({
        id: pw.id,
        label: `${pw.icon}${me.powers[pw.id] > 1 ? '×' + me.powers[pw.id] : ''}`,
        title: `${pw.label}: ${pw.hint}`,
        instant: pw.instant,
        disabled: !(me.powers[pw.id] > 0) || s.powerUsed || s.extraPlace > 0 || !!s.onExtra,
      })),
    });
  }
  return groups;
}

function hint(s, ch = {}) {
  const pw = POWERS.find((x) => x.id === ch.power);
  if (pw) return pw.id === 'swap' ? '🔄 Tap one of your marks, then a mark next to it' : `${pw.icon} ${pw.hint}`;
  const bits = [];
  if (s.onExtra) bits.push('⏩ Place your extra mark');
  else if (s.placesLeft > 1) bits.push('✌️ Place 2 marks this turn');
  else if (s.perTurn === 2 && s.moveCount > 0 && s.lastMove && s.lastMove.player === s.turn) bits.push('✌️ Place your second mark');
  if (s.movesLeft != null) bits.push(`${s.movesLeft} moves left`);
  if (s.players[s.turn] && s.players[s.turn].shieldNext) bits.push('🛡️ This mark has a shield');
  return bits.join(' · ');
}

/** Which cell a tap really means (or null when it can't be used). */
function target(s, id, ch = {}, taps = []) {
  if (s.phase !== 'playing' || id == null) return null;
  const p = s.turn;
  const mySide = 'p' + sideOf(s, p);
  const isTheirs = (j) => {
    const t = top(s, j);
    return t && !t.sh && !(s.players[t.p] && s.players[t.p].out) && sideOf(s, t.p) !== sideOf(s, p);
  };
  if (ch.power === 'bomb') return onBoard(s, id) && isTheirs(id) ? id : null;
  if (ch.power === 'rock') return onBoard(s, id) && !top(s, id) && !s.bonus[id] ? id : null;
  if (ch.power === 'swap') {
    if (!taps.length) {
      const t = top(s, id);
      const ok = onBoard(s, id) && t && !t.sh && keyOf(s, t) === mySide && DIRS8.some(([dr, dc]) => { const b = step(s, id, dr, dc); return b >= 0 && onBoard(s, b) && isTheirs(b); });
      return ok ? id : null;
    }
    return onBoard(s, id) && isTheirs(id) && adjacent(s, taps[0], id) ? id : null;
  }
  let i = id;
  if (s.opts.gravity) i = dropCell(s, id % s.cols);
  if (i < 0) return null;
  return canPlaceAt(s, i, s.opts.cover ? Number(ch.size) || 1 : 1, p) && (!s.opts.cover || s.players[p].stock[(Number(ch.size) || 1) - 1] > 0) ? i : null;
}

function buildMove(s, taps, ch = {}) {
  if (ch.power === 'swap') return taps.length < 2 ? { more: true } : { move: { power: 'swap', cells: taps.slice(0, 2) } };
  if (ch.power === 'bomb' || ch.power === 'rock') return { move: { power: ch.power, cell: taps[0] } };
  return { move: { cell: taps[0], sym: ch.sym, size: ch.size } };
}

/** Bot helper: how good a placement looks (bigger is better). */
function heuristic(s, m, level) {
  const i = m.cell;
  const k = s.k;
  const mySide = 'p' + sideOf(s, s.turn);
  if (s.opts.wild || s.opts.cross) {
    // Don't leave k-1 of a symbol open for the next player; take a win.
    let v = 0;
    for (const sym of s.opts.cross ? ['X'] : [m.sym]) {
      const kf = (j) => (j === i ? sym : keyAt(s, j));
      const run = Math.max(...DIRS.map((d) => runThrough(s, i, d, sym, kf).length));
      v += run >= k ? 1000 : run === k - 1 ? -50 : 0;
    }
    return v + Math.random();
  }
  let v = 0;
  // Easy and medium bots mostly watch the player after them; hard ones watch everybody.
  const nextSide = 'p' + sideOf(s, nextInOrder(s, s.turn));
  const watchAll = level === 'hard' || aliveSides(s).length <= 2;
  const z = s.opts.cover ? m.size : 1;
  const coverBonus = s.opts.cover && top(s, i) ? (keyOf(s, top(s, i)) === mySide ? -40 : 25) : 0;
  for (const [dr, dc] of DIRS) {
    for (let a = -(k - 1); a <= 0; a++) {
      const win = [];
      for (let t = 0; t < k; t++) {
        let j = i;
        const off = a + t;
        for (let n = 0; n < Math.abs(off); n++) j = j < 0 ? -1 : step(s, j, off < 0 ? -dr : dr, off < 0 ? -dc : dc);
        win.push(j);
      }
      if (win.some((j) => j < 0 || !onBoard(s, j))) continue;
      const keys = win.filter((j) => j !== i).map((j) => keyAt(s, j));
      const others = new Set(keys.filter((x) => x));
      if (others.size === 0) v += 1;
      else if (others.size === 1) {
        const [only] = others;
        const cnt = keys.filter((x) => x === only).length;
        const w = Math.pow(5, cnt);
        if (only === mySide) v += s.opts.misere ? -w * 1.2 : w * (cnt === k - 1 ? 40 : 1.1);
        else v += s.opts.misere ? 0 : w * (cnt === k - 1 ? (watchAll || only === nextSide ? 25 : 3) : 1);
      }
    }
  }
  if (s.opts.cover) v = v * (z === 3 ? 0.9 : 1) + coverBonus - z * 2;
  return v + Math.random() * 0.5;
}

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------
const SMALL_SIZES = ['auto', '3x3', '4x4', '5x5', '6x6', '7x7'];
const BIG_SIZES = ['auto', 'grow', '7x7', '9x9', '11x11', '15x15', '19x19'];
const GRAVITY_SIZES = ['auto', '6x7', '7x8', '8x9', '10x12'];
const TREBLE_SIZES = ['auto', '1x10', '1x15', '1x20', '1x30'];

const PRESETS = [
  {
    id: 'classic', name: 'Classic', icon: '⭕', auto: 'small', sizes: SMALL_SIZES, base: {},
    blurb: 'Three in a row. Bigger boards for more players.',
    rules: ['Take turns placing your mark.', 'Get three in a row (across, down or diagonally) to win.', 'With more players, Auto makes the board bigger.'],
    rows: ['size', 'scoring', 'perTurn', 'twists', 'threats'],
  },
  {
    id: 'fading', name: 'Fading', icon: '👻', auto: 'small', sizes: SMALL_SIZES, base: { fade: 'auto' },
    blurb: 'You only keep your newest marks. The board never fills up.',
    rules: ['You can only have as many marks as the line you need (3 on a normal board).', 'When you place one more, your oldest mark fades away.', 'Your next mark to fade looks see-through, so plan ahead!', 'Get a line to win.'],
    rows: ['size', 'fade', 'twists', 'threats'],
  },
  {
    id: 'big', name: 'Big board', icon: '🗺️', auto: 'big', sizes: BIG_SIZES, base: {},
    blurb: 'Gomoku-style: big boards, longer lines, up to 8 players.',
    rules: ['A big board where you need a longer line (Auto picks it).', 'Expanding boards start small and grow when someone plays on the edge.', 'Turn on Points to keep playing until the board is full.', 'Power-ups, rocks and board shapes make every game different.'],
    rows: ['size', 'k', 'exact', 'scoring', 'perTurn', 'shape', 'rocks', 'powerups', 'fade', 'twists', 'threats'],
  },
  {
    id: 'gravity', name: 'Gravity', icon: '⬇️', auto: 'gravity', sizes: GRAVITY_SIZES, base: { gravity: true },
    blurb: 'Drop your marks into columns. They fall to the bottom.',
    rules: ['Tap a column. Your mark drops to the lowest empty square.', 'Get four in a row (Auto) to win.'],
    rows: ['size', 'k', 'scoring', 'perTurn', 'rocks', 'powerups', 'twists', 'threats'], noTwists: ['cover'],
  },
  {
    id: 'misere', name: 'Misère', icon: '🙃', auto: 'small', sizes: SMALL_SIZES, base: { misere: true },
    blurb: 'Don\'t make a line! Upside-down tic-tac-toe.',
    rules: ['Making a line is bad!', 'With 2 players, whoever makes a line loses.', 'With more, making a line knocks you out. The last one in wins.'],
    rows: ['size', 'k', 'scoring', 'twists'],
  },
  {
    id: 'wild', name: 'Wild', icon: '🃏', auto: 'small', sizes: SMALL_SIZES, base: { wild: true },
    blurb: 'Place X or O, your choice. Finish any line to win.',
    rules: ['On your turn, place an X or an O. Anyone can use either.', 'Whoever finishes a line of three of the same letter wins.', 'Careful not to set up the next player!'],
    rows: ['size', 'k', 'scoring', 'twists'],
  },
  {
    id: 'wrap', name: 'Wraparound', icon: '🍩', auto: 'wrap', sizes: ['auto', '4x4', '5x5', '6x6', '7x7', '9x9'], base: { wrap: true },
    blurb: 'Lines keep going off one edge and back on the other.',
    rules: ['The board is a donut: off the right edge comes back on the left, off the top comes back at the bottom.', 'Lines can run across the edges.'],
    rows: ['size', 'k', 'scoring', 'perTurn', 'rocks', 'powerups', 'twists', 'threats'],
  },
  {
    id: 'cover', name: 'Cover', icon: '🪆', auto: 'small', sizes: SMALL_SIZES, base: { cover: true },
    blurb: 'Big pieces cover smaller ones. Nothing is safe!',
    rules: ['Everyone has small, medium and large pieces.', 'You can place a piece on an empty square, or over any smaller piece (even someone else\'s).', 'Only the top piece counts. Get a line to win.'],
    rows: ['size', 'k', 'scoring', 'twists', 'threats'],
  },
  {
    id: 'capture', name: 'Capture', icon: '✂️', auto: 'capture', sizes: BIG_SIZES, base: { capture: true },
    blurb: 'Sandwich two of someone\'s marks to take them off the board.',
    rules: ['Get five in a row to win.', 'If you trap exactly two of another player\'s marks between two of yours, they are captured and removed.', `Capture ${CAPTURES_TO_WIN} times (${CAPTURES_TO_WIN * 2} marks) to win too.`],
    rows: ['size', 'k', 'scoring', 'perTurn', 'rocks', 'powerups', 'twists', 'threats'],
  },
  {
    id: 'treble', name: 'Treblecross', icon: '➖', auto: 'treble', sizes: TREBLE_SIZES, base: { cross: true },
    blurb: 'One long row. Everyone plays X. First to make XXX wins.',
    rules: ['There is one long row and everybody places X.', 'Whoever makes three X\'s in a row wins.', 'Don\'t leave two X\'s with a gap for the next player!'],
    rows: ['size', 'scoring'],
  },
];

function makeMode(preset) {
  const clean = makeClean(preset);
  return {
    id: preset.id,
    name: preset.name,
    icon: preset.icon,
    blurb: preset.blurb,
    rules: preset.rules,
    minPlayers: 2,
    maxPlayers: 8,
    teams: true,
    clean,
    options: () => preset.rows.map((r) => ROWS[r](preset)),
    describe(o, nPlayers) {
      const { rows, cols, k, grow: g, fade, perTurn } = resolve(preset, o, nPlayers);
      const bits = [g ? `🌱 Expanding from ${rows}×${cols}` : rows === 1 ? `${cols} squares long` : `${rows}×${cols}`];
      if (!o.cross) bits.push(`${k} in a row`);
      if (o.exact) bits.push('Exactly');
      if (o.scoring === 'points') bits.push('🏅 Points');
      if (fade) bits.push(`👻 Keep ${fade}`);
      for (const [key, label] of [['gravity', '⬇️ Gravity'], ['wrap', '🍩 Wraparound'], ['misere', '🙃 Misère'], ['wild', '🃏 Wild'], ['cover', '🪆 Cover'], ['capture', '✂️ Capture']]) {
        if (o[key] && !preset.base[key]) bits.push(label);
      }
      if (o.shape && o.shape !== 'square') { const sh = SHAPES.find((x) => x.id === o.shape); bits.push(`${sh.icon} ${sh.label}`); }
      if (o.rocks) bits.push(o.rocks === 1 ? '🪨 A few rocks' : '🪨 Lots of rocks');
      if (o.powerups) bits.push('⚡ Power-ups');
      if (perTurn === 2) bits.push('✌️ Two marks a turn');
      return bits;
    },
    newGame: makeNewGame(preset, clean),
    applyMove,
    legalMoves,
    layout,
    choices,
    hint,
    target,
    buildMove,
    heuristic,
    chip: (s, i) => (s.opts.scoring === 'points' ? String(s.players[i].score) : s.opts.capture ? `✂️${s.players[i].caps}` : ''),
  };
}

export const GRID_MODES = PRESETS.map(makeMode);
export const _test = { runThrough, linesThrough, dropCell, placements, threats, resolve: (id, o, n) => resolve(PRESETS.find((p) => p.id === id), o, n) };

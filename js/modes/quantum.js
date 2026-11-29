// Quantum tic-tac-toe. Each move puts a "spooky" mark in two squares at once.
// When the spooky marks form a loop, the next player chooses where the newest
// one really lands, and every mark in the loop settles into a real one.
//
// state.real[i] = { p, t } once a square is settled, else null.
// state.spooky = [{ t, p, a, b }] marks not settled yet (t = move number).
// state.collapse = { t } when the current player must settle mark t.

import { baseGame, cloneBase, cleanShared, sideOf, passTurn, event, endGame, recordMove } from '../core.js';
import { boardLines } from './ultimate.js';

const LINES = boardLines(3, 3);

function newGame({ players, opts, firstTurn = 0 }) {
  opts = cleanShared(opts, players.length);
  const s = baseGame('quantum', players, opts, { firstTurn });
  return Object.assign(s, { real: new Array(9).fill(null), spooky: [], collapse: null, markCount: 0, winLines: [] });
}

const freeCells = (s) => s.real.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);

/** Would joining a and b close a loop of spooky marks? */
function connected(spooky, a, b) {
  const seen = new Set([a]);
  const stack = [a];
  while (stack.length) {
    const x = stack.pop();
    if (x === b) return true;
    for (const m of spooky) {
      const y = m.a === x ? m.b : m.b === x ? m.a : null;
      if (y != null && !seen.has(y)) { seen.add(y); stack.push(y); }
    }
  }
  return false;
}

function legalMoves(s) {
  if (s.phase !== 'playing') return [];
  if (s.collapse) {
    const m = s.spooky.find((x) => x.t === s.collapse.t);
    return [{ collapse: m.a }, { collapse: m.b }];
  }
  const free = freeCells(s);
  if (free.length === 1) return [{ cells: [free[0]] }];
  const out = [];
  for (let x = 0; x < free.length; x++) for (let y = x + 1; y < free.length; y++) out.push({ cells: [free[x], free[y]] });
  return out;
}

/** Settle mark t into square `cell`, and everything that follows from it. Mutates s. */
function settle(s, t, cell) {
  const queue = [[t, cell]];
  while (queue.length) {
    const [mt, c] = queue.shift();
    const m = s.spooky.find((x) => x.t === mt);
    if (!m) continue;
    s.spooky = s.spooky.filter((x) => x.t !== mt);
    if (s.real[c]) continue;
    s.real[c] = { p: m.p, t: m.t };
    for (const other of s.spooky.filter((x) => x.a === c || x.b === c)) {
      queue.push([other.t, other.a === c ? other.b : other.a]);
    }
  }
}

/** After settling: who has a line? The line finished earliest (lowest newest mark) wins. Mutates s. */
function checkEnd(s) {
  const lines = [];
  for (const l of LINES) {
    const v = l.map((j) => s.real[j]);
    if (v.some((x) => !x)) continue;
    const side = sideOf(s, v[0].p);
    if (v.every((x) => sideOf(s, x.p) === side)) lines.push({ l, side, maxT: Math.max(...v.map((x) => x.t)), p: v[0].p });
  }
  if (lines.length) {
    lines.sort((a, b) => a.maxT - b.maxT);
    const win = lines[0];
    s.winLines = lines.map((x) => ({ a: x.l[0], b: x.l[2], p: x.p }));
    const both = new Set(lines.map((x) => x.side)).size > 1;
    endGame(s, [win.p], both ? '{0}\'s line was finished first, so it wins!' : '{0} got three in a row!', { who: [win.p] });
    return true;
  }
  if (!freeCells(s).length) {
    s.phase = 'over';
    s.result = { winners: [], draw: true, reason: 'The board is full. It\'s a draw!' };
    return true;
  }
  return false;
}

function applyMove(s, move = {}) {
  const fail = (error) => ({ ok: false, error, state: s });
  if (s.phase !== 'playing') return fail('The game is over.');
  const p = s.turn;
  const t = cloneBase(s);
  t.lastEvent = null;
  t.real = s.real.slice();
  t.spooky = s.spooky.slice();
  if (s.collapse) {
    const m = s.spooky.find((x) => x.t === s.collapse.t);
    const c = Number(move.collapse);
    if (!m || (c !== m.a && c !== m.b)) return fail(`Pick one of the two squares of mark ${s.collapse.t}.`);
    t.collapse = null;
    settle(t, m.t, c);
    recordMove(t, p, [c], { auto: !!move.auto, collapse: true });
    t.moveCount--; // settling isn't a move of its own
    event(t, '🌀 {0} settled the loop!', [p], 'power');
    if (checkEnd(t, p)) return { ok: true, state: t };
    // The chooser now takes their normal turn
    return { ok: true, state: t };
  }
  const cells = (move.cells || []).map(Number);
  const free = freeCells(s);
  if (free.length === 1) {
    if (cells[0] !== free[0]) return fail('Only one square is left.');
    t.markCount = s.markCount + 1;
    t.real[free[0]] = { p, t: t.markCount };
    recordMove(t, p, [free[0]], { auto: !!move.auto });
    checkEnd(t, p);
    if (t.phase === 'playing') { t.phase = 'over'; t.result = { winners: [], draw: true, reason: 'The board is full. It\'s a draw!' }; }
    return { ok: true, state: t };
  }
  const [a, b] = cells;
  if (cells.length !== 2 || a === b || !free.includes(a) || !free.includes(b)) return fail('Pick two different empty squares.');
  t.markCount = s.markCount + 1;
  const loop = connected(s.spooky, a, b);
  t.spooky.push({ t: t.markCount, p, a, b });
  recordMove(t, p, [a, b], { auto: !!move.auto });
  passTurn(t);
  if (loop) {
    t.collapse = { t: t.markCount };
    event(t, '🌀 A loop! {0} chooses where it lands.', [t.turn], 'power');
  }
  return { ok: true, state: t };
}

function layout(s) {
  const live = s.collapse ? s.spooky.find((x) => x.t === s.collapse.t) : null;
  const cells = s.real.map((v, i) => {
    const c = { id: i, x: i % 3, y: Math.floor(i / 3) };
    if (v) c.mark = { text: s.players[v.p].avatar, color: s.players[v.p].color, sub: v.t };
    else {
      const here = s.spooky.filter((m) => m.a === i || m.b === i);
      if (here.length) c.marks = here.map((m) => ({ text: s.players[m.p].avatar, color: s.players[m.p].color, sub: m.t, faded: !live || m.t !== live.t }));
    }
    if (live && (i === live.a || i === live.b)) c.cls = 'live';
    return c;
  });
  return { w: 3, h: 3, cells, lines: s.winLines.map((l) => ({ a: l.a, b: l.b, color: s.players[l.p].color })), threats: [] };
}

function target(s, id, ch, taps = []) {
  if (s.phase !== 'playing') return null;
  if (s.collapse) {
    const m = s.spooky.find((x) => x.t === s.collapse.t);
    return id === m.a || id === m.b ? id : null;
  }
  if (s.real[id]) return null;
  if (taps.length && taps[0] === id) return null;
  return id;
}

function buildMove(s, taps) {
  if (s.collapse) return { move: { collapse: taps[0] } };
  if (freeCells(s).length === 1) return { move: { cells: [taps[0]] } };
  if (taps.length < 2) return { more: true };
  return { move: { cells: taps.slice(0, 2) } };
}

function hint(s, ch, taps = []) {
  if (s.phase !== 'playing') return '';
  if (s.collapse) return `🌀 Loop! Pick which square mark ${s.collapse.t} lands in`;
  if (freeCells(s).length === 1) return 'One square left: it gets a real mark';
  return taps.length ? 'Now pick a second square' : 'Pick two squares for your spooky mark';
}

function heuristic(s, mv) {
  if (mv.collapse != null) return Math.random();
  // Prefer the centre and corners a little
  const w = [3, 2, 3, 2, 4, 2, 3, 2, 3];
  return mv.cells.reduce((a, c) => a + w[c], 0) + Math.random();
}

export const QUANTUM = {
  id: 'quantum',
  name: 'Quantum',
  icon: '🌀',
  blurb: 'Every move goes in two squares at once, until a loop makes them settle.',
  rules: [
    'On your turn pick two empty squares. A small "spooky" mark goes in both, numbered by move.',
    'When spooky marks make a loop (they link squares round in a circle), the next player picks where the newest mark in the loop really goes.',
    'That settles the whole loop: each mark becomes a real mark in one of its two squares.',
    'Three real marks in a row wins. If two lines appear at once, the one finished first (smallest highest number) wins.',
  ],
  minPlayers: 2,
  maxPlayers: 4,
  teams: true,
  clean: (o = {}, n = 2) => cleanShared(o, n),
  options: () => [],
  describe: () => ['3×3'],
  newGame,
  applyMove,
  legalMoves,
  layout,
  choices: () => [],
  hint,
  target,
  buildMove,
  heuristic,
  smallSearch: false,
  chip: () => '',
};

export const _test = { connected, settle };

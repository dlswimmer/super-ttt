// Two-sided modes: Order and Chaos, and Numerical. With 3+ players they are
// played as two teams.

import { baseGame, cloneBase, cleanShared, sideOf, passTurn, endGame, recordMove } from '../core.js';
import { boardLines } from './ultimate.js';

const cleanTwo = (o = {}, n = 2) => cleanShared(o, n, { forceTeams: 2 });
const sidesNote = 'With 3 or more players this is played in two teams.';

// ---------------------------------------------------------------------------
// Order and Chaos
// ---------------------------------------------------------------------------
const OC = 6, OC_K = 5;

function ocNew({ players, opts, firstTurn = 0 }) {
  opts = cleanTwo(opts, players.length);
  const s = baseGame('orderchaos', players, opts, { firstTurn });
  // Whoever moves first is Order
  return Object.assign(s, { cells: new Array(OC * OC).fill(null), orderSide: sideOf(s, s.turn), winLine: null });
}

function ocRun(cells, i, dr, dc, sym) {
  const out = [i];
  for (const sg of [-1, 1]) {
    let r = Math.floor(i / OC), c = i % OC;
    for (;;) {
      r += dr * sg; c += dc * sg;
      if (r < 0 || r >= OC || c < 0 || c >= OC || !cells[r * OC + c] || cells[r * OC + c].s !== sym) break;
      if (sg < 0) out.unshift(r * OC + c); else out.push(r * OC + c);
    }
  }
  return out;
}

function ocApply(s, move = {}) {
  const fail = (error) => ({ ok: false, error, state: s });
  if (s.phase !== 'playing') return fail('The game is over.');
  const i = Number(move.cell);
  if (!Number.isInteger(i) || i < 0 || i >= OC * OC) return fail('That square is not on the board.');
  if (s.cells[i]) return fail('That square is taken.');
  const sym = move.sym === 'O' ? 'O' : 'X';
  const p = s.turn;
  const t = cloneBase(s);
  t.lastEvent = null;
  t.cells = s.cells.slice();
  t.cells[i] = { s: sym, p };
  recordMove(t, p, [i], { auto: !!move.auto, sym });
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const run = ocRun(t.cells, i, dr, dc, sym);
    if (run.length === OC_K) {
      t.winLine = [run[0], run[run.length - 1]];
      const w = t.players.findIndex((_, j) => sideOf(t, j) === t.orderSide);
      endGame(t, [w], `Order got five ${sym}'s in a row!`);
      return { ok: true, state: t };
    }
  }
  if (!t.cells.includes(null)) {
    const w = t.players.findIndex((_, j) => sideOf(t, j) !== t.orderSide);
    endGame(t, [w], 'The board is full with no line of five. Chaos wins!');
    return { ok: true, state: t };
  }
  passTurn(t);
  return { ok: true, state: t };
}

const role = (s, p) => (sideOf(s, p) === s.orderSide ? 'order' : 'chaos');

function ocLayout(s) {
  const cells = s.cells.map((v, i) => {
    const c = { id: i, x: i % OC, y: Math.floor(i / OC) };
    if (v) c.mark = { text: v.s, sym: true, color: s.players[v.p].color };
    return c;
  });
  const lines = s.winLine ? [{ a: s.winLine[0], b: s.winLine[1], color: '#222' }] : [];
  return { w: OC, h: OC, cells, lines, threats: [] };
}

function ocHeuristic(s, mv) {
  const order = role(s, s.turn) === 'order';
  let best = 0;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const len = ocRun(s.cells, mv.cell, dr, dc, mv.sym).length;
    best = Math.max(best, len === OC_K ? 100 : len === 6 ? -5 : len);
  }
  return (order ? best : -best) + Math.random() * 0.5;
}

export const ORDER_CHAOS = {
  id: 'orderchaos',
  name: 'Order & Chaos',
  icon: '⚖️',
  blurb: 'One side wants five in a row. The other wants to stop it. Both play X and O.',
  rules: [
    '6×6 board. On your turn place an X or an O. Both sides can use either letter.',
    'Order (whoever goes first) wins with exactly five of the same letter in a row.',
    'Chaos wins if the board fills up without one. Six in a row doesn\'t count!',
    'Rematch swaps who is Order. ' + sidesNote,
  ],
  minPlayers: 2,
  maxPlayers: 8,
  teams: true,
  forceTeams: 2,
  clean: cleanTwo,
  options: () => [],
  describe: () => ['6×6, five in a row'],
  newGame: ocNew,
  applyMove: ocApply,
  legalMoves: (s) => (s.phase !== 'playing' ? [] : s.cells.flatMap((v, i) => (v ? [] : [{ cell: i, sym: 'X' }, { cell: i, sym: 'O' }]))),
  layout: ocLayout,
  choices: (s, v) => (s.phase !== 'playing' || v !== s.turn ? [] : [{ group: 'sym', label: role(s, v) === 'order' ? 'You are Order' : 'You are Chaos', items: [{ id: 'X', label: 'X', big: true }, { id: 'O', label: 'O', big: true }] }]),
  hint: (s) => (s.phase === 'playing' ? (role(s, s.turn) === 'order' ? '⚖️ Order\'s turn: make five in a row' : '🌀 Chaos\'s turn: stop the lines') : ''),
  target: (s, id) => (s.phase === 'playing' && !s.cells[id] ? id : null),
  buildMove: (s, taps, ch) => ({ move: { cell: taps[0], sym: ch.sym } }),
  heuristic: ocHeuristic,
  smallSearch: false,
  chip: (s, i) => (role(s, i) === 'order' ? '⚖️' : '🌀'),
};

// ---------------------------------------------------------------------------
// Numerical tic-tac-toe
// ---------------------------------------------------------------------------
const NUM_LINES = boardLines(3, 3);

function numNew({ players, opts, firstTurn = 0 }) {
  opts = cleanTwo(opts, players.length);
  const s = baseGame('numerical', players, opts, { firstTurn });
  return Object.assign(s, { cells: new Array(9).fill(null), oddSide: sideOf(s, s.turn), used: [], winLine: null });
}
const myNumbers = (s, p) => (sideOf(s, p) === s.oddSide ? [1, 3, 5, 7, 9] : [2, 4, 6, 8]).filter((x) => !s.used.includes(x));

function numApply(s, move = {}) {
  const fail = (error) => ({ ok: false, error, state: s });
  if (s.phase !== 'playing') return fail('The game is over.');
  const i = Number(move.cell), num = Number(move.num);
  if (!Number.isInteger(i) || i < 0 || i > 8) return fail('That square is not on the board.');
  if (s.cells[i]) return fail('That square is taken.');
  const p = s.turn;
  if (!myNumbers(s, p).includes(num)) return fail('You can\'t use that number.');
  const t = cloneBase(s);
  t.lastEvent = null;
  t.cells = s.cells.slice();
  t.cells[i] = { n: num, p };
  t.used = [...s.used, num];
  recordMove(t, p, [i], { auto: !!move.auto, num });
  const line = NUM_LINES.find((l) => l.includes(i) && l.every((j) => t.cells[j]) && l.reduce((a, j) => a + t.cells[j].n, 0) === 15);
  if (line) {
    t.winLine = [line[0], line[2]];
    endGame(t, [p], '{0} made a line that adds up to 15!', { who: [p] });
    return { ok: true, state: t };
  }
  if (!t.cells.includes(null) || !myNumbers(t, t.players.findIndex((_, j) => sideOf(t, j) !== sideOf(t, p))).length) {
    t.phase = 'over';
    t.result = { winners: [], draw: true, reason: 'No line adds up to 15. It\'s a draw!' };
    return { ok: true, state: t };
  }
  passTurn(t);
  return { ok: true, state: t };
}

export const NUMERICAL = {
  id: 'numerical',
  name: 'Numerical',
  icon: '🔢',
  blurb: 'Odd numbers against even numbers. Make a line that adds up to 15.',
  rules: [
    'One side has the odd numbers 1, 3, 5, 7, 9. The other has the even numbers 2, 4, 6, 8.',
    'Each number can be used once. Pick a number, then a square.',
    'Whoever finishes a line of three that adds up to exactly 15 wins (any numbers count, yours or theirs).',
    'The first player is Odd; Rematch swaps. ' + sidesNote,
  ],
  minPlayers: 2,
  maxPlayers: 8,
  teams: true,
  forceTeams: 2,
  clean: cleanTwo,
  options: () => [],
  describe: () => ['3×3, lines add to 15'],
  newGame: numNew,
  applyMove: numApply,
  legalMoves: (s) => (s.phase !== 'playing' ? [] : s.cells.flatMap((v, i) => (v ? [] : myNumbers(s, s.turn).map((num) => ({ cell: i, num }))))),
  layout: (s) => ({
    w: 3,
    h: 3,
    cells: s.cells.map((v, i) => ({ id: i, x: i % 3, y: Math.floor(i / 3), ...(v ? { mark: { text: String(v.n), sym: true, color: s.players[v.p].color } } : {}) })),
    lines: s.winLine ? [{ a: s.winLine[0], b: s.winLine[1], color: '#222' }] : [],
    threats: [],
  }),
  choices: (s, v) => (s.phase !== 'playing' || v !== s.turn ? [] : [{ group: 'num', label: sideOf(s, v) === s.oddSide ? 'Odd' : 'Even', items: myNumbers(s, v).map((x) => ({ id: x, label: String(x), big: true })) }]),
  hint: (s) => (s.phase === 'playing' ? `Used: ${s.used.slice().sort((a, b) => a - b).join(' ') || 'none yet'}` : ''),
  target: (s, id) => (s.phase === 'playing' && !s.cells[id] ? id : null),
  buildMove: (s, taps, ch) => ({ move: { cell: taps[0], num: Number(ch.num) } }),
  chip: (s, i) => (sideOf(s, i) === s.oddSide ? 'odd' : 'even'),
};

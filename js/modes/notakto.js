// Notakto: everyone places X. A board with three in a row is dead. Whoever
// kills the last board loses (2 sides) or is out (3+, and the boards reset).

import { baseGame, cloneBase, cleanShared, aliveSides, sideOf, passTurn, event, endGame, eliminate, recordMove } from '../core.js';
import { boardLines } from './ultimate.js';

const LINES = boardLines(3, 3);
const GAP = 0.5;

function clean(o = {}, n = 2) {
  return { ...cleanShared(o, n), boards: [1, 2, 3].includes(o.boards) ? o.boards : 'auto' };
}
const boardCount = (o, n) => (o.boards === 'auto' || !o.boards ? Math.min(3, Math.max(1, n - 1)) : o.boards);

function freshBoards(k) {
  return Array.from({ length: k }, () => new Array(9).fill(0));
}

function newGame({ players, opts, firstTurn = 0 }) {
  opts = clean(opts, players.length);
  const s = baseGame('notakto', players, opts, { firstTurn });
  const k = boardCount(opts, players.length);
  return Object.assign(s, { nb: k, boards: freshBoards(k), dead: new Array(k).fill(null), round: 1 });
}

const live = (s) => s.boards.map((_, b) => b).filter((b) => !s.dead[b]);

function legalMoves(s) {
  if (s.phase !== 'playing') return [];
  const out = [];
  for (const b of live(s)) for (let i = 0; i < 9; i++) if (!s.boards[b][i]) out.push({ cell: b * 9 + i });
  return out;
}

function applyMove(s, move = {}) {
  const fail = (error) => ({ ok: false, error, state: s });
  if (s.phase !== 'playing') return fail('The game is over.');
  const id = Number(move.cell);
  const b = Math.floor(id / 9), i = id % 9;
  if (!Number.isInteger(id) || b < 0 || b >= s.nb) return fail('That square is not on the board.');
  if (s.dead[b]) return fail('That board is dead.');
  if (s.boards[b][i]) return fail('That square is taken.');
  const p = s.turn;
  const t = cloneBase(s);
  t.lastEvent = null;
  t.boards = s.boards.map((x) => x.slice());
  t.dead = s.dead.slice();
  t.boards[b][i] = 1;
  recordMove(t, p, [id], { auto: !!move.auto });
  const line = LINES.find((l) => l.every((j) => t.boards[b][j]));
  if (line) {
    t.dead[b] = { a: line[0], z: line[2], p };
    if (!live(t).length) {
      const sides = aliveSides(t);
      if (sides.length <= 2) {
        const other = sides.find((x) => x !== sideOf(t, p));
        const w = t.players.findIndex((_, j) => sideOf(t, j) === other);
        endGame(t, [w], '{0} finished the last board, so they lose!', { who: [p] });
        return { ok: true, state: t };
      }
      eliminate(t, p);
      event(t, '💀 {0} finished the last board and is out! New boards…', [p], 'bad');
      t.boards = freshBoards(t.nb);
      t.dead = new Array(t.nb).fill(null);
      t.round++;
    } else event(t, '☠️ {0} killed a board!', [p], 'info');
  }
  passTurn(t);
  return { ok: true, state: t };
}

function layout(s) {
  const regions = [], cells = [], lines = [];
  for (let b = 0; b < s.nb; b++) {
    const ox = b * (3 + GAP);
    regions.push({ x: ox, y: 0, w: 3, h: 3, ...(s.dead[b] ? { fill: '#888', opacity: 0.18, text: '☠️' } : {}) });
    for (let i = 0; i < 9; i++) {
      const c = { id: b * 9 + i, x: ox + (i % 3), y: Math.floor(i / 3) };
      if (s.boards[b][i]) c.mark = { text: 'X', sym: true, color: '#3a3f6b' };
      if (s.dead[b]) c.cls = 'dim';
      cells.push(c);
    }
    if (s.dead[b]) lines.push({ a: b * 9 + s.dead[b].a, b: b * 9 + s.dead[b].z, color: s.players[s.dead[b].p].color });
  }
  return { w: s.nb * (3 + GAP) - GAP, h: 3, regions, cells, lines, threats: [] };
}

/** Bot helper: avoid killing a board while others live; avoid leaving a 2-in-a-row. */
function heuristic(s, mv) {
  const b = Math.floor(mv.cell / 9), i = mv.cell % 9;
  const bd = s.boards[b].slice();
  bd[i] = 1;
  const kills = LINES.some((l) => l.every((j) => bd[j]));
  const lv = live(s).length;
  if (kills) return lv === 1 ? -1000 : lv % 2 === 0 ? 5 : -5;
  const safe = [];
  for (let j = 0; j < 9; j++) if (!bd[j] && !LINES.some((l) => l.includes(j) && l.every((x) => x === j || bd[x]))) safe.push(j);
  return safe.length % 2 === 1 ? 3 + Math.random() : Math.random();
}

export const NOTAKTO = {
  id: 'notakto',
  name: 'Notakto',
  icon: '☠️',
  blurb: 'Everyone plays X on a few boards. Don\'t finish the last one!',
  rules: [
    'Everybody places X, on any board that is still alive.',
    'A board with three X\'s in a row is dead.',
    'Whoever kills the last board loses. With 3 or more players they are out, the boards start fresh, and the last one in wins.',
  ],
  minPlayers: 2,
  maxPlayers: 8,
  teams: true,
  clean,
  options: () => [
    { key: 'boards', label: 'Boards', hint: 'More boards make longer, trickier games.', choices: [{ v: 'auto', label: 'Auto' }, { v: 1, label: '1' }, { v: 2, label: '2' }, { v: 3, label: '3' }] },
  ],
  describe: (o, n) => [`${boardCount(o, n)} board${boardCount(o, n) > 1 ? 's' : ''}`],
  newGame,
  applyMove,
  legalMoves,
  layout,
  choices: () => [],
  hint: (s) => (s.round > 1 ? `Round ${s.round}` : ''),
  target: (s, id) => (legalMoves(s).some((m) => m.cell === id) ? id : null),
  buildMove: (s, taps) => ({ move: { cell: taps[0] } }),
  heuristic,
  chip: () => '',
};

import test from 'node:test';
import assert from 'node:assert/strict';
import { getMode } from '../js/modes/index.js';
import { _test } from '../js/modes/grid.js';
import { skipTurn } from '../js/core.js';

const P = (n, extra = () => ({})) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: '#000', avatar: 'a' + i, ...extra(i) }));
const G = (id, n, opts = {}, more = {}) => getMode(id).newGame({ players: P(n, more.extra), opts, seed: more.seed || 7, firstTurn: more.firstTurn || 0 });
const at = (s, r, c) => r * s.cols + c;

/** Play a list of [r, c] (or move objects) in order, asserting each is legal. */
function play(s, moves) {
  const m = getMode(s.mode);
  for (const mv of moves) {
    const move = Array.isArray(mv) ? { cell: at(s, mv[0], mv[1]) } : mv;
    const res = m.applyMove(s, move);
    assert.ok(res.ok, res.error);
    s = res.state;
  }
  return s;
}

test('classic: 3x3, first to three wins', () => {
  let s = G('classic', 2);
  assert.equal(s.rows, 3);
  assert.equal(s.k, 3);
  s = play(s, [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
  assert.equal(s.winLines.length, 1);
});

test('classic: taken squares and wrong turns are refused', () => {
  let s = G('classic', 2);
  s = play(s, [[1, 1]]);
  const res = getMode('classic').applyMove(s, { cell: at(s, 1, 1) });
  assert.equal(res.ok, false);
});

test('classic: a full board with no line is a draw', () => {
  let s = G('classic', 2);
  s = play(s, [[0, 0], [0, 1], [0, 2], [1, 1], [1, 0], [1, 2], [2, 1], [2, 0], [2, 2]]);
  assert.equal(s.phase, 'over');
  assert.equal(s.result.draw, true);
});

test('classic auto size grows with players', () => {
  assert.equal(G('classic', 3).rows, 6);
  assert.equal(G('classic', 8).rows, 9);
  assert.equal(G('big', 2).rows, 11);
  assert.equal(G('big', 2).k, 5);
  assert.equal(G('big', 4).rows, 10);
});

test('teams share a line', () => {
  let s = G('classic', 4, { teams: 2, size: '3x3' }, { extra: (i) => ({ team: i % 2 }) });
  // order: 0 (team 0), 1 (team 1), 2 (team 0), 3 (team 1)
  assert.deepEqual(s.order, [0, 1, 2, 3]);
  s = play(s, [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2]]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0, 2]);
});

test('fading: your oldest mark goes when you place a fourth', () => {
  let s = G('fading', 2);
  assert.equal(s.fade, 3);
  s = play(s, [[0, 0], [2, 2], [0, 1], [2, 1], [1, 0], [1, 2], [1, 1]]);
  // Player 0 placed (0,0) (0,1) (1,0) (1,1): (0,0) faded
  assert.equal(s.cells[at(s, 0, 0)].length, 0);
  assert.deepEqual(s.lastMove.faded, [at(s, 0, 0)]);
  assert.equal(s.phase, 'playing');
  const mine = s.cells.filter((st) => st.length && st[0].p === 0).length;
  assert.equal(mine, 3);
});

test('gravity: marks fall to the bottom', () => {
  let s = G('gravity', 2);
  assert.equal(s.rows, 6);
  assert.equal(s.cols, 7);
  s = play(s, [{ cell: 3 }, { cell: 3 }]);
  assert.equal(s.cells[at(s, 5, 3)][0].p, 0);
  assert.equal(s.cells[at(s, 4, 3)][0].p, 1);
});

test('gravity: four in a row across the bottom wins', () => {
  let s = G('gravity', 2);
  s = play(s, [{ cell: 0 }, { cell: 0 }, { cell: 1 }, { cell: 1 }, { cell: 2 }, { cell: 2 }, { cell: 3 }]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
});

test('misère: 2 players, making a line loses', () => {
  let s = G('misere', 2);
  s = play(s, [[0, 0], [1, 0], [0, 1], [1, 1], [2, 2], [2, 0], [0, 2]]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [1]);
});

test('misère: 3 players, making a line knocks you out', () => {
  let s = G('misere', 3, { size: '4x4' });
  s = play(s, [[0, 0], [3, 3], [3, 0], [0, 1], [2, 3], [3, 1], [0, 2]]);
  assert.equal(s.players[0].out, true);
  assert.equal(s.phase, 'playing');
  assert.notEqual(s.turn, 0);
});

test('wild: anyone finishing a line of one letter wins', () => {
  let s = G('wild', 2);
  s = play(s, [{ cell: 0, sym: 'O' }, { cell: 1, sym: 'O' }, { cell: 4, sym: 'X' }, { cell: 2, sym: 'O' }]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [1]);
});

test('wraparound: lines cross the edge', () => {
  let s = G('wrap', 2, { size: '4x4', k: 3 });
  // row 0: cols 3, 0, 1
  s = play(s, [[0, 3], [2, 2], [0, 0], [3, 2], [0, 1]]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
});

test('cover: bigger pieces cover smaller ones', () => {
  let s = G('cover', 2);
  s = play(s, [{ cell: 4, size: 1 }]);
  const m = getMode('cover');
  assert.equal(m.applyMove(s, { cell: 4, size: 1 }).ok, false);
  s = play(s, [{ cell: 4, size: 2 }]);
  assert.equal(s.cells[4].length, 2);
  assert.equal(s.cells[4][1].p, 1);
  assert.equal(s.players[1].stock[1], 1);
});

test('capture: sandwiching two marks removes them', () => {
  let s = G('capture', 2, { size: '9x9' });
  // 0 at (0,0); 1 at (0,1) and (0,2); 0 at (0,3) captures
  s = play(s, [[0, 0], [0, 1], [5, 5], [0, 2], [0, 3]]);
  assert.equal(s.cells[at(s, 0, 1)].length, 0);
  assert.equal(s.cells[at(s, 0, 2)].length, 0);
  assert.equal(s.players[0].caps, 1);
});

test('points: play to the end, one point per line', () => {
  let s = G('classic', 2, { scoring: 'points', size: '4x4' });
  s = play(s, [[0, 0], [3, 0], [0, 1], [3, 1], [0, 2]]);
  assert.equal(s.phase, 'playing');
  assert.equal(s.players[0].score, 1);
  s = play(s, [[3, 2]]);
  assert.equal(s.players[1].score, 1);
  s = play(s, [[0, 3]]);
  assert.equal(s.players[0].score, 2); // (0,1)-(0,3) is a new window of three
});

test('treblecross: everyone plays X, three in a row wins', () => {
  let s = G('treble', 2);
  assert.equal(s.rows, 1);
  s = play(s, [{ cell: 2 }, { cell: 4 }, { cell: 3 }]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
});

test('expanding board grows when you play on the edge', () => {
  let s = G('big', 2, { size: 'grow', k: 4 });
  assert.equal(s.rows, 5);
  s = play(s, [[0, 2]]);
  assert.equal(s.rows, 6);
  assert.equal(s.cells[at(s, 1, 2)][0].p, 0);
  assert.deepEqual(s.lastMove.cells, [at(s, 1, 2)]);
});

test('threat warnings show where someone could win next', () => {
  let s = G('classic', 2);
  s = play(s, [[0, 0], [2, 2], [0, 1]]);
  // viewer is player 1; player 0 threatens (0,2)
  assert.deepEqual(_test.threats(s, 1), [at(s, 0, 2)]);
});

test('power-ups: bomb, rock, double and skip', () => {
  let s = G('big', 3, { powerups: true, size: '9x9', k: 4, perTurn: 1 });
  const m = getMode('big');
  s = play(s, [[0, 0]]);
  // player 1 bombs player 0's mark, then places
  let r = m.applyMove(s, { power: 'bomb', cell: at(s, 0, 0) });
  assert.ok(r.ok, r.error);
  s = r.state;
  assert.equal(s.cells[at(s, 0, 0)].length, 0);
  assert.equal(s.turn, 1);
  assert.equal(m.applyMove(s, { power: 'rock', cell: at(s, 1, 1) }).ok, false); // one per turn
  s = play(s, [[4, 4]]);
  // player 2 uses double: places twice
  s = m.applyMove(s, { power: 'double' }).state;
  s = play(s, [[6, 6], [6, 7]]);
  assert.equal(s.turn, 0);
  assert.equal(s.players[2].powers.double, 0);
  // player 0 skips player 1
  s = m.applyMove(s, { power: 'skip' }).state;
  s = play(s, [[8, 8]]);
  assert.equal(s.turn, 2);
});

test('skipping a dropped player moves the turn on', () => {
  const s = skipTurn(G('classic', 3));
  assert.equal(s.turn, 1);
});

test('every mode can be played to the end with random moves', () => {
  for (const id of ['classic', 'fading', 'big', 'gravity', 'misere', 'wild', 'wrap', 'cover', 'capture', 'treble']) {
    for (const n of [2, 3, 5]) {
      let s = G(id, n, { scoring: id === 'fading' ? 'line' : undefined }, { seed: n * 13 });
      const m = getMode(id);
      let guard = 0;
      while (s.phase === 'playing' && guard++ < 3000) {
        const moves = m.legalMoves(s);
        assert.ok(moves.length, `${id} ${n}: no moves`);
        const mv = moves[(guard * 7919) % moves.length];
        const r = m.applyMove(s, mv);
        if (!r.ok) {
          // only a Double's second mark can be refused; none used here
          assert.fail(`${id} ${n}: ${r.error}`);
        }
        s = r.state;
        m.layout(s, s.turn);
      }
      if (id !== 'fading') assert.equal(s.phase, 'over', `${id} with ${n} never ended`);
    }
  }
});

test('two marks a turn: auto for 4+ sides, first turn is one mark', () => {
  let s = G('classic', 4);
  assert.equal(s.perTurn, 2);
  assert.equal(G('classic', 3).perTurn, 1);
  s = play(s, [[0, 0]]);
  assert.equal(s.turn, 1);
  s = play(s, [[5, 5]]);
  assert.equal(s.turn, 1);
  s = play(s, [[5, 4]]);
  assert.equal(s.turn, 2);
});

test('a winning line that wraps is drawn over as many real squares as it can', async () => {
  const { GRID_MODES } = await import('../js/modes/grid.js');
  const M = GRID_MODES.find((m) => m.id === 'wrap');
  const players = [0, 1].map((i) => ({ name: 'P' + i, avatar: 'A' + i, color: '#000' }));
  let s = M.newGame({ players, opts: M.clean({ size: '5x5' }, 2) });
  // P0: (row 4, col 1) → wraps to (0,2) → (1,3) → (2,4)
  for (const c of [21, 0, 2, 5, 8, 6, 14]) s = M.applyMove(s, M.buildMove(s, [c], {}).move).state;
  assert.equal(s.phase, 'over');
  const [l] = M.layout(s, 0).lines; // board drawn with a 2-square border of copies
  assert.deepEqual([l.x1, l.y1, l.x2, l.y2], [3.5, 1.5, 6.5, 4.5]);
});

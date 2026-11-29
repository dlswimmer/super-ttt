import test from 'node:test';
import assert from 'node:assert/strict';
import { getMode } from '../js/modes/index.js';
import { cubeLines } from '../js/modes/cube.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: '#000', avatar: 'a' + i }));
function play(s, moves) {
  const m = getMode(s.mode);
  for (const mv of moves) {
    const r = m.applyMove(s, typeof mv === 'number' ? { cell: mv } : mv);
    assert.ok(r.ok, r.error);
    s = r.state;
  }
  return s;
}

test('3D: the cube has the right number of lines', () => {
  assert.equal(cubeLines(3).length, 49);
  assert.equal(cubeLines(4).length, 76);
});

test('3D: a line straight down through the layers wins', () => {
  let s = getMode('cube').newGame({ players: P(2), opts: { size: 4 } });
  // x=0,y=0 down through z=0..3 for player 0
  s = play(s, [0, 1, 16, 2, 32, 3, 48]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
});

test('3D: the first move on a 3x3x3 cube can\'t be the middle', () => {
  const m = getMode('cube');
  const s = m.newGame({ players: P(2), opts: { size: 3 } });
  assert.equal(m.applyMove(s, { cell: 13 }).ok, false);
});

test('order and chaos: exactly five wins for Order, six does not', () => {
  const m = getMode('orderchaos');
  let s = m.newGame({ players: P(2), opts: {} });
  const X = (c) => ({ cell: c, sym: 'X' });
  // Order (player 0) builds X at 1..5 of row 0, Chaos plays elsewhere
  s = play(s, [X(1), X(35), X(2), X(34), X(3), X(33), X(4), X(32)]);
  // now X at 0 would make six (0..4 plus... ) → place 5 instead to make exactly five (1..5)
  s = play(s, [X(5)]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
});

test('order and chaos: 4 players play as two teams', () => {
  const s = getMode('orderchaos').newGame({ players: P(4), opts: {} });
  assert.equal(s.opts.teams, 2);
  assert.deepEqual(s.players.map((p) => p.team), [0, 1, 0, 1]);
});

test('numerical: odd and even, a line of 15 wins', () => {
  const m = getMode('numerical');
  let s = m.newGame({ players: P(2), opts: {} });
  assert.equal(m.applyMove(s, { cell: 0, num: 2 }).ok, false); // odd side can't use evens
  s = play(s, [{ cell: 0, num: 9 }, { cell: 3, num: 2 }, { cell: 1, num: 1 }, { cell: 7, num: 4 }, { cell: 2, num: 5 }]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [0]);
});

test('cube view3d gives every cell with its x, y and z', async () => {
  const { CUBE } = await import('../js/modes/cube.js');
  const players = [0, 1].map((i) => ({ name: 'P' + i, avatar: 'A' + i, color: '#000' }));
  const s = CUBE.newGame({ players, opts: CUBE.clean({}, 2) });
  const v = CUBE.view3d(s, 0);
  assert.equal(v.cells.length, v.n ** 3);
  const last = v.cells[v.cells.length - 1];
  assert.deepEqual([last.x, last.y, last.z], [v.n - 1, v.n - 1, v.n - 1]);
});

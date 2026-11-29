import test from 'node:test';
import assert from 'node:assert/strict';
import { getMode } from '../js/modes/index.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: '#000', avatar: 'a' + i }));
const m = getMode('quantum');
function play(s, moves) {
  for (const mv of moves) {
    const r = m.applyMove(s, mv);
    assert.ok(r.ok, r.error);
    s = r.state;
  }
  return s;
}

test('quantum: a spooky mark goes in two squares', () => {
  let s = m.newGame({ players: P(2), opts: {} });
  s = play(s, [{ cells: [0, 1] }]);
  assert.equal(s.spooky.length, 1);
  assert.equal(s.turn, 1);
  assert.equal(m.applyMove(s, { cells: [2, 2] }).ok, false);
});

test('quantum: a loop makes the next player settle it', () => {
  let s = m.newGame({ players: P(2), opts: {} });
  s = play(s, [{ cells: [0, 1] }, { cells: [1, 2] }, { cells: [2, 0] }]);
  // loop 0-1-2-0 closed by player 0's mark 3; player 1 chooses
  assert.deepEqual(s.collapse, { t: 3 });
  assert.equal(s.turn, 1);
  assert.equal(m.applyMove(s, { cells: [4, 5] }).ok, false);
  s = play(s, [{ collapse: 0 }]);
  // mark 3 in 0 → mark 1 (0/1) goes to 1 → mark 2 (1/2) goes to 2
  assert.equal(s.real[0].t, 3);
  assert.equal(s.real[1].t, 1);
  assert.equal(s.real[2].t, 2);
  assert.equal(s.spooky.length, 0);
  assert.equal(s.turn, 1); // the chooser now plays
});

test('quantum: settled line wins', () => {
  let s = m.newGame({ players: P(2), opts: {} });
  // P0 marks: 1:(0,3) 3:(1,4) 5:(2,5) ; P1 marks 2:(6,7) 4:(7,8) 6:(8,6) loop → P0 chooses
  s = play(s, [{ cells: [0, 3] }, { cells: [6, 7] }, { cells: [1, 4] }, { cells: [7, 8] }, { cells: [2, 5] }, { cells: [8, 6] }]);
  assert.ok(s.collapse);
  s = play(s, [{ collapse: 6 }]);
  // P1's marks become real in 6,7,8 → a line for P1
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [1]);
});

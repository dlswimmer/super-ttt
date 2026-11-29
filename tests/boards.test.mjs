import test from 'node:test';
import assert from 'node:assert/strict';
import { getMode } from '../js/modes/index.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: '#000', avatar: 'a' + i }));
function play(s, cells) {
  const m = getMode(s.mode);
  for (const c of cells) {
    const r = m.applyMove(s, { cell: c });
    assert.ok(r.ok, r.error);
    s = r.state;
  }
  return s;
}

test('ultimate: your square sends the next player to that board', () => {
  const m = getMode('ultimate');
  let s = m.newGame({ players: P(2), opts: {} });
  assert.equal(s.m, 3);
  s = play(s, [4 * 9 + 2]); // centre board, top-right square
  assert.equal(s.sendTo, 2);
  assert.equal(m.applyMove(s, { cell: 0 }).ok, false);
  assert.ok(m.legalMoves(s).every((mv) => Math.floor(mv.cell / 9) === 2));
});

test('ultimate: winning a small board claims it, three boards win the game', () => {
  const m = getMode('ultimate');
  let s = m.newGame({ players: P(2), opts: {} });
  // Player 0 wins board 0 using squares 0,1,2; player 1 plays elsewhere
  s = play(s, [0 * 9 + 0, 0 * 9 + 4, 4 * 9 + 0, 0 * 9 + 3, 3 * 9 + 0, 0 * 9 + 8, 8 * 9 + 0]);
  assert.equal(s.phase, 'playing');
  // force the claim directly through moves is long; check the helper on a set position instead
  const t = { ...s, small: s.small.map((b) => b.slice()), owner: s.owner.slice() };
  t.small[0] = [0, 0, -1, 1, 1, -1, -1, -1, -1];
  t.owner = [-1, 0, 0, -1, -1, -1, -1, -1, -1].map((v, i) => (i === 0 ? -1 : v));
  t.turn = 0;
  t.sendTo = 0;
  const r = m.applyMove(t, { cell: 2 });
  assert.ok(r.ok, r.error);
  assert.equal(r.state.phase, 'over');
  assert.deepEqual(r.state.result.winners, [0]);
});

test('ultimate: 3 or 4 players get a 4x4 of 4x4 board', () => {
  assert.equal(getMode('ultimate').newGame({ players: P(3), opts: {} }).m, 4);
});

test('notakto: whoever kills the last board loses (2 players)', () => {
  const m = getMode('notakto');
  let s = m.newGame({ players: P(2), opts: { boards: 1 } });
  s = play(s, [0, 1, 4, 3, 8]);
  assert.equal(s.phase, 'over');
  assert.deepEqual(s.result.winners, [1]);
});

test('notakto: with 3 players the loser is out and boards reset', () => {
  const m = getMode('notakto');
  let s = m.newGame({ players: P(3), opts: { boards: 1 } });
  s = play(s, [0, 1, 2]);
  assert.equal(s.players[2].out, true);
  assert.equal(s.phase, 'playing');
  assert.ok(s.boards[0].every((v) => !v));
  assert.equal(s.turn, 0);
});

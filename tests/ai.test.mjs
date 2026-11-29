import test from 'node:test';
import assert from 'node:assert/strict';
import { getMode, MODES } from '../js/modes/index.js';
import { chooseMove } from '../js/ai.js';
import { rng } from '../js/core.js';

const P = (n) => Array.from({ length: n }, (_, i) => ({ name: 'P' + i, color: '#000', avatar: 'a' + i }));

test('bots take a winning move and block the next player', () => {
  const m = getMode('classic');
  let s = m.newGame({ players: P(2), opts: {}, seed: 1 });
  for (const c of [0, 3, 1]) s = m.applyMove(s, { cell: c }).state;
  // player 1 to move: must block at 2
  assert.equal(chooseMove(m, s, 'medium', rng(3)).cell, 2);
  s = m.applyMove(s, { cell: 8 }).state; // player 1 doesn't block
  assert.equal(chooseMove(m, s, 'medium', rng(3)).cell, 2); // player 0 wins
});

test('hard bots never lose classic to each other', () => {
  const m = getMode('classic');
  let s = m.newGame({ players: P(2), opts: {}, seed: 5 });
  const r = rng(9);
  while (s.phase === 'playing') s = m.applyMove(s, chooseMove(m, s, 'hard', r)).state;
  assert.equal(s.result.draw, true);
});

test('bots can finish a game of every mode', () => {
  for (const mode of MODES) {
    for (const n of [2, 4]) {
      let s = mode.newGame({ players: P(n), opts: { powerups: true }, seed: n });
      const r = rng(n * 31);
      for (let t = 0; t < 600 && s.phase === 'playing'; t++) {
        const mv = chooseMove(mode, s, ['easy', 'medium', 'hard'][t % 3], r);
        assert.ok(mv, `${mode.id}: no move`);
        const res = mode.applyMove(s, mv);
        assert.ok(res.ok, `${mode.id}: ${res.error}`);
        s = res.state;
      }
      if (mode.id !== 'fading') assert.equal(s.phase, 'over', `${mode.id} with ${n} never ended`);
    }
  }
});

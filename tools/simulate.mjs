// Bot-vs-bot games to check how fair each mode is for every seat.
//   node tools/simulate.mjs [games=40] [mode ids…]
// Prints, per mode and player count, how often each seat (in turn order) won
// and how many games were draws. A fair mode has seats close to an even share.
import { MODES, getMode } from '../js/modes/index.js';
import { chooseMove } from '../js/ai.js';
import { rng } from '../js/core.js';

const games = Number(process.argv[2]) || 40;
const ids = process.argv.slice(3);
const list = ids.length ? ids.map(getMode) : MODES.filter((m) => m.id !== 'fading');

for (const mode of list) {
  for (let n = 2; n <= Math.min(mode.maxPlayers, 6); n++) {
    const wins = new Array(n).fill(0);
    let draws = 0;
    for (let g = 0; g < games; g++) {
      const r = rng(g * 7919 + n);
      const players = Array.from({ length: n }, (_, i) => ({ name: 'P' + i }));
      let s = mode.newGame({ players, opts: JSON.parse(process.env.OPTS || '{}'), seed: g + 1 });
      for (let t = 0; t < 3000 && s.phase === 'playing'; t++) s = mode.applyMove(s, chooseMove(mode, s, 'medium', r)).state;
      if (s.phase !== 'over' || s.result.draw) { draws++; continue; }
      // seat = position in turn order
      for (const w of s.result.winners) wins[s.order.indexOf(w)] += 1 / s.result.winners.length;
    }
    const pct = wins.map((w) => Math.round((100 * w) / games) + '%');
    console.log(`${mode.id.padEnd(11)} ${n}p  seats ${pct.join(' ').padEnd(28)} draws ${Math.round((100 * draws) / games)}%`);
  }
}

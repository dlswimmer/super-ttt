// A small picture of a finished example game for each mode, shown on the mode
// picker so new players can see what a win looks like. The game is played out
// by two computer players with the mode's default options.

import { chooseMove } from './ai.js';

const SAMPLE = [
  { name: 'A', avatar: '🦊', color: '#e8590c' },
  { name: 'B', avatar: '🐸', color: '#2f9e44' },
];
const cache = new Map();

/** Play a quick game out. Prefer one that someone wins. Returns its final state. */
export function exampleGame(mode, tries = 4) {
  let last = null;
  for (let t = 0; t < tries; t++) {
    const n = Math.max(2, mode.minPlayers);
    const players = Array.from({ length: n }, (_, i) => ({ ...SAMPLE[i % 2], team: i % 2 }));
    let s = mode.newGame({ players, opts: mode.clean({}, n), firstTurn: 0 });
    for (let i = 0; i < 400 && s.phase === 'playing'; i++) {
      const mv = chooseMove(mode, s, i % 2 ? 'medium' : 'easy');
      if (!mv) break;
      const r = mode.applyMove(s, mv);
      if (!r.ok) break;
      s = r.state;
    }
    last = s;
    if (s.result && s.result.winners && s.result.winners.length) break;
  }
  return last;
}

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A static SVG of a board layout (the same shape board.js draws). */
export function miniSvg(lay) {
  const S = 20, P = 4;
  const W = lay.w * S + 2 * P, H = lay.h * S + 2 * P;
  const X = (x) => P + x * S, Y = (y) => P + y * S;
  const byId = new Map(lay.cells.map((c) => [c.id, c]));
  const mid = (id) => { const c = byId.get(id); return c ? [X(c.x + (c.w || 1) / 2), Y(c.y + (c.h || 1) / 2)] : null; };
  let out = '';
  for (const r of lay.regions || []) out += `<rect class="region" x="${X(r.x) + 1}" y="${Y(r.y) + 1}" width="${r.w * S - 2}" height="${r.h * S - 2}" rx="4"${r.fill ? ` fill="${r.fill}" fill-opacity="${r.opacity == null ? 0.2 : r.opacity}"` : ''}/>`;
  for (const c of lay.cells) {
    const w = (c.w || 1) * S, h = (c.h || 1) * S, x = X(c.x), y = Y(c.y);
    out += `<rect class="cell${c.cls ? ' ' + c.cls : ''}${c.rock ? ' rock' : ''}" x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="3"/>`;
    const m = c.mark || (c.marks && c.marks[0]);
    if (m) {
      const won = (c.cls || '').includes('live');
      out += `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="3" fill="${m.color}" fill-opacity="${m.faded ? 0.15 : won ? 0.7 : 0.35}"${won ? ` stroke="${m.color}" stroke-width="2.5"` : ''}/>`;
      out += `<text x="${x + w / 2}" y="${y + h / 2 + 1}" font-size="${S * 0.55}"${m.faded ? ' opacity="0.45"' : ''}${m.sym ? ` fill="${m.color}" font-weight="900"` : ''}>${esc(m.text)}</text>`;
    }
  }
  for (const l of lay.lines || []) {
    const a = l.a != null ? mid(l.a) : [X(l.x1), Y(l.y1)];
    const b = l.a != null ? mid(l.b) : [X(l.x2), Y(l.y2)];
    if (a && b) out += `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${l.color || '#222'}" stroke-width="4" stroke-linecap="round" opacity="0.8"/>`;
  }
  return `<svg class="mini-board" viewBox="0 0 ${W} ${H}" role="img" aria-label="An example finished game">${out}</svg>`;
}

/** The picture for a mode, made once and then remembered. */
export function examplePicture(mode) {
  if (!cache.has(mode.id)) {
    const s = exampleGame(mode);
    const res = s.result || {};
    const names = (res.who || []).map((i) => s.players[i].avatar);
    const reason = (res.reason || '').replace(/\{(\d)\}/g, (_, d) => names[d] || '');
    const caption = reason || (res.winners && res.winners.length ? `${s.players[res.winners[0]].avatar} wins` : 'A draw');
    cache.set(mode.id, `<figure class="mode-example">${miniSvg(mode.layout(s, 0))}<figcaption>Example: ${esc(caption)}</figcaption></figure>`);
  }
  return cache.get(mode.id);
}

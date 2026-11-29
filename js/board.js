// Draws any mode's board as SVG and handles tapping, clicking, pinch-zoom and
// panning. The mode describes the board with layout():
//   { w, h,                                   size in cell units
//     regions: [{ x, y, w, h, fill, opacity, cls, text }],   backgrounds
//     cells: [{ id, x, y, w?, h?, rock, badge, cls, label,
//               mark: { text, sym, color, scale, faded, dead, shield, under },
//               marks: [{ text, color, sub }] }],            small marks (Quantum)
//     lines: [{ a, b, color }]  (cell ids)  or [{ x1, y1, x2, y2, color }],
//     threats: [cell ids] }

const S = 60; // one cell, in board units
const M = 14; // margin
const TAP_SLOP = 9;
const NS = 'http://www.w3.org/2000/svg';
const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function createBoard(container, opts) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'board-svg');
  const g = document.createElementNS(NS, 'g');
  svg.appendChild(g);
  container.appendChild(svg);

  let lay = null;
  let byId = new Map();
  let k = 1, tx = 0, ty = 0;
  let userZoomed = false;
  let pending = null; // cell chosen by the first tap (tap-twice mode)
  let hover = null;
  let lastSig = '';
  let extra = { last: [], recent: [], taps: [], faded: [] };

  const boardW = () => (lay ? lay.w * S + 2 * M : 100);
  const boardH = () => (lay ? lay.h * S + 2 * M : 100);
  const view = () => container.getBoundingClientRect();

  function fitScale() {
    const r = view();
    return Math.min(r.width / boardW(), r.height / boardH(), 2.6);
  }
  function limits() {
    const f = fitScale();
    return [f, Math.max(f * 4, 130 / S)];
  }
  function clampView() {
    const r = view();
    const [lo, hi] = limits();
    k = Math.min(hi, Math.max(lo, k));
    const bw = boardW() * k, bh = boardH() * k;
    tx = bw <= r.width ? (r.width - bw) / 2 : Math.min(0, Math.max(r.width - bw, tx));
    ty = bh <= r.height ? (r.height - bh) / 2 : Math.min(0, Math.max(r.height - bh, ty));
    g.setAttribute('transform', `translate(${tx},${ty}) scale(${k})`);
  }
  function fit() {
    userZoomed = false;
    k = fitScale();
    clampView();
  }
  function zoomAt(factor, sx, sy) {
    const px = (sx - tx) / k, py = (sy - ty) / k;
    k *= factor;
    const [lo, hi] = limits();
    k = Math.min(hi, Math.max(lo, k));
    tx = sx - px * k;
    ty = sy - py * k;
    userZoomed = true;
    clampView();
  }
  const zoomBy = (f) => { const r = view(); zoomAt(f, r.width / 2, r.height / 2); };
  new ResizeObserver(() => (userZoomed ? clampView() : fit())).observe(container);

  // ---- which cell is under a point -----------------------------------------
  function cellAt(clientX, clientY) {
    if (!lay) return null;
    const r = view();
    const x = ((clientX - r.left - tx) / k - M) / S, y = ((clientY - r.top - ty) / k - M) / S;
    for (const c of lay.cells) {
      if (x >= c.x && x < c.x + (c.w || 1) && y >= c.y && y < c.y + (c.h || 1)) return c.id;
    }
    return null;
  }
  const resolved = (id) => (id == null ? null : opts.target(id));
  const canPlay = () => lay && opts.canPlay();

  function tap(clientX, clientY, isTouch) {
    if (!canPlay()) return;
    const id = resolved(cellAt(clientX, clientY));
    if (id == null) {
      if (pending != null) { pending = null; draw(true); }
      return;
    }
    if (isTouch && opts.confirmTaps() && id !== pending) {
      pending = id;
      draw(true);
      opts.onPending && opts.onPending(true);
      return;
    }
    pending = null;
    hover = null;
    opts.onTap(id);
  }

  // ---- pointer gestures (same as Squares) ------------------------------------
  const pts = new Map();
  let start = null, pinch = null, multi = false;
  svg.addEventListener('pointerdown', (ev) => {
    svg.setPointerCapture(ev.pointerId);
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size === 1) {
      multi = false;
      start = { x: ev.clientX, y: ev.clientY, tx, ty, moved: false };
    } else if (pts.size === 2) {
      multi = true;
      const [a, b] = [...pts.values()];
      const r = view();
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top, k, tx, ty };
    }
  });
  svg.addEventListener('pointermove', (ev) => {
    if (!pts.has(ev.pointerId)) {
      if (ev.pointerType === 'mouse') {
        const h = canPlay() ? resolved(cellAt(ev.clientX, ev.clientY)) : null;
        if (h !== hover) { hover = h; draw(true); }
      }
      return;
    }
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size >= 2 && pinch) {
      const [a, b] = [...pts.values()];
      const r = view();
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2 - r.left, my = (a.y + b.y) / 2 - r.top;
      const px = (pinch.mx - pinch.tx) / pinch.k, py = (pinch.my - pinch.ty) / pinch.k;
      const [lo, hi] = limits();
      k = Math.min(hi, Math.max(lo, pinch.k * (d / pinch.d)));
      tx = mx - px * k;
      ty = my - py * k;
      userZoomed = true;
      clampView();
    } else if (pts.size === 1 && start && !multi) {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) > TAP_SLOP) start.moved = true;
      if (start.moved) { tx = start.tx + dx; ty = start.ty + dy; clampView(); }
    }
  });
  const end = (ev) => {
    if (!pts.has(ev.pointerId)) return;
    pts.delete(ev.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size === 0) {
      if (ev.type === 'pointerup' && start && !start.moved && !multi) tap(ev.clientX, ev.clientY, ev.pointerType !== 'mouse');
      start = null;
    } else if (pts.size === 1) {
      const [p] = [...pts.values()];
      start = { x: p.x, y: p.y, tx, ty, moved: true };
    }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
  svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && hover != null) { hover = null; draw(true); } });
  svg.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    const r = view();
    zoomAt(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)), ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });
  svg.addEventListener('dblclick', (ev) => ev.preventDefault());

  // ---- drawing -----------------------------------------------------------
  const X = (x) => M + x * S, Y = (y) => M + y * S;
  function center(id) {
    const c = byId.get(id);
    return c ? [X(c.x + (c.w || 1) / 2), Y(c.y + (c.h || 1) / 2)] : null;
  }

  function markSvg(c, m, cx, cy, size) {
    const sc = m.scale || 1;
    const sz = size * sc;
    const cls = `mark${m.faded ? ' fading' : ''}${m.dead ? ' dead' : ''}`;
    let out = `<g class="${cls}">`;
    if (m.sym) {
      out += `<rect class="tile" x="${cx - sz / 2 + 4}" y="${cy - sz / 2 + 4}" width="${sz - 8}" height="${sz - 8}" rx="${sz * 0.16}" fill="${m.color}" fill-opacity="0.16"/>` +
        `<text class="sym" x="${cx}" y="${cy + 1}" font-size="${sz * 0.62}" fill="${m.color}">${esc(m.text)}</text>`;
    } else {
      out += `<rect class="tile" x="${cx - sz / 2 + 4}" y="${cy - sz / 2 + 4}" width="${sz - 8}" height="${sz - 8}" rx="${sz * 0.16}" fill="${m.color}" fill-opacity="${m.dead ? 0.12 : 0.3}" stroke="${m.color}" stroke-width="${m.dead ? 0 : 2.5}"/>` +
        `<text x="${cx}" y="${cy + 2}" font-size="${sz * 0.5}">${esc(m.text)}</text>`;
    }
    if (m.shield) out += `<text x="${cx + sz / 2 - 11}" y="${cy - sz / 2 + 13}" font-size="13">🛡️</text>`;
    if (m.under) out += `<circle class="under" cx="${cx - sz / 2 + 10}" cy="${cy + sz / 2 - 10}" r="7"/><text class="under-n" x="${cx - sz / 2 + 10}" y="${cy + sz / 2 - 9}" font-size="10">${m.under}</text>`;
    if (m.sub != null) out += `<text class="sub" x="${cx + sz / 2 - 12}" y="${cy + sz / 2 - 9}" font-size="${Math.max(10, sz * 0.2)}">${esc(m.sub)}</text>`;
    return out + '</g>';
  }

  function drawBoard() {
    let out = '<defs><pattern id="rock-hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect class="hole-bg" width="9" height="9"/><line class="hole-line" x1="0" y1="0" x2="0" y2="9"/></pattern></defs>';
    for (const r of lay.regions || []) {
      out += `<rect class="region ${r.cls || ''}" x="${X(r.x) + 2}" y="${Y(r.y) + 2}" width="${r.w * S - 4}" height="${r.h * S - 4}" rx="10"${r.fill ? ` fill="${r.fill}" fill-opacity="${r.opacity == null ? 0.2 : r.opacity}"` : ''}/>`;
      if (r.text) out += `<text class="region-text" x="${X(r.x + r.w / 2)}" y="${Y(r.y + r.h / 2) + 4}" font-size="${Math.min(r.w, r.h) * S * 0.55}"${r.textColor ? ` fill="${r.textColor}"` : ''}>${esc(r.text)}</text>`;
      if (r.label) out += `<text class="region-label" x="${X(r.x) + 8}" y="${Y(r.y) - 4}" font-size="14">${esc(r.label)}</text>`;
    }
    const recent = new Set(extra.recent);
    const last = new Set(extra.last);
    for (const c of lay.cells) {
      const w = (c.w || 1) * S, h = (c.h || 1) * S;
      const x = X(c.x), y = Y(c.y), cx = x + w / 2, cy = y + h / 2;
      if (c.rock) {
        out += `<rect class="cell rock" x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="8"/><text x="${cx}" y="${cy + 2}" font-size="${S * 0.42}">🪨</text>`;
        continue;
      }
      out += `<rect class="cell${c.cls ? ' ' + c.cls : ''}${recent.has(c.id) ? ' recent' : ''}" x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" rx="8"/>`;
      if (c.label) out += `<text class="cell-label" x="${cx}" y="${cy + 2}" font-size="${S * 0.3}">${esc(c.label)}</text>`;
      if (c.badge) out += `<text class="badge" x="${cx}" y="${cy + 2}" font-size="${S * 0.38}">${esc(c.badge)}</text>`;
      if (c.mark) out += markSvg(c, c.mark, cx, cy, Math.min(w, h));
      if (c.marks && c.marks.length) {
        const n = c.marks.length;
        const per = n <= 4 ? 2 : 3; // always small, so they never look like real marks
        const sz = Math.min(w, h) / per;
        c.marks.forEach((m, j) => {
          const mx = x + (j % per) * sz + sz / 2, my = y + Math.floor(j / per) * sz + sz / 2;
          out += markSvg(c, { ...m, scale: 1 }, mx, my, sz);
        });
      }
      if (last.has(c.id)) out += `<rect class="last-ring" x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="9"/>`;
    }
    for (const id of extra.faded) {
      const c = byId.get(id);
      if (!c) continue;
      out += `<rect class="faded-ring" x="${X(c.x) + 8}" y="${Y(c.y) + 8}" width="${S - 16}" height="${S - 16}" rx="8"/>`;
    }
    for (const id of lay.threats || []) {
      const p = center(id);
      if (p) out += `<circle class="threat" cx="${p[0]}" cy="${p[1]}" r="${S * 0.36}"/>`;
    }
    for (const l of lay.lines || []) {
      let a, b;
      if (l.a != null) { a = center(l.a); b = center(l.b); } else { a = [X(l.x1), Y(l.y1)]; b = [X(l.x2), Y(l.y2)]; }
      if (!a || !b) continue;
      out += `<line class="win-line" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${l.color || '#222'}"/>`;
    }
    out += '<g class="overlay"></g>';
    return out;
  }

  function cellRing(id, cls, color) {
    const c = byId.get(id);
    if (!c) return '';
    const w = (c.w || 1) * S, h = (c.h || 1) * S;
    return `<rect class="${cls}" x="${X(c.x) + 4}" y="${Y(c.y) + 4}" width="${w - 8}" height="${h - 8}" rx="9" stroke="${color}"${cls === 'pending' || cls === 'hover' ? ` fill="${color}"` : ''}/>`;
  }

  function drawOverlay() {
    const ov = g.querySelector('.overlay');
    if (!ov) return;
    let o = '';
    const color = opts.myColor();
    for (const id of extra.taps) o += cellRing(id, 'tapped', color);
    if (pending != null && canPlay() && resolved(pending) === pending) o += cellRing(pending, 'pending', color);
    else pending = null;
    if (hover != null && canPlay() && hover !== pending) o += cellRing(hover, 'hover', color);
    ov.innerHTML = o;
  }

  function draw(overlayOnly) {
    if (!lay) return;
    if (!overlayOnly || !g.querySelector('.overlay')) g.innerHTML = drawBoard();
    drawOverlay();
  }

  return {
    /** layout from the mode; info = { last, recent, taps, faded } (cell ids). */
    render(layout, info = {}) {
      lay = layout;
      byId = new Map(layout.cells.map((c) => [c.id, c]));
      extra = { last: info.last || [], recent: info.recent || [], taps: info.taps || [], faded: info.faded || [] };
      const sig = layout.w + 'x' + layout.h;
      const resized = sig !== lastSig;
      lastSig = sig;
      if (!canPlay()) { pending = null; hover = null; }
      else if (pending != null && resolved(pending) !== pending) pending = null;
      draw(false);
      if (resized) fit();
    },
    redrawOverlay() { draw(true); },
    fit,
    zoomIn: () => zoomBy(1.4),
    zoomOut: () => zoomBy(1 / 1.4),
    clearPending() { pending = null; draw(true); },
  };
}

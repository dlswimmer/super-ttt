// A see-through 3D view of a cube board, drawn on a canvas. Drag to turn it,
// pinch or scroll to zoom, tap a cell to play there (unless opts.viewOnly). The mode describes the
// cube with view3d(): { n, cells: [{ id, x, y, z, mark: { text, color } }],
// win: [ids], threats: [ids] } where z = 0 is the top layer.

const TAP_SLOP = 9;

export function createView3d(container, opts) {
  const canvas = document.createElement('canvas');
  canvas.className = 'board-3d';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let scene = null;
  let info = { last: [], taps: [] };
  let yaw = -0.62, pitch = 0.42, zoom = 1;
  let pending = null, hover = null;
  let projected = []; // [{ id, sx, sy, depth, r }]
  let raf = 0;

  const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  function resize() {
    const r = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    canvas.style.width = r.width + 'px';
    canvas.style.height = r.height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }
  new ResizeObserver(resize).observe(container);

  // ---- maths --------------------------------------------------------------
  function rotate([x, y, z]) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
    const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    return [x1, y2, z2];
  }
  function camera() {
    const r = container.getBoundingClientRect();
    const n = scene ? scene.n : 4;
    const size = Math.min(r.width, r.height);
    return { cx: r.width / 2, cy: r.height / 2, scale: (size / (n * 1.9)) * zoom, dist: n * 3.2 };
  }
  function project(p, cam) {
    const [x, y, z] = rotate(p);
    const f = cam.dist / (cam.dist + z);
    return { sx: cam.cx + x * f * cam.scale, sy: cam.cy - y * f * cam.scale, depth: z, f, wy: p[1] };
  }
  const world = (c, n) => {
    const h = (n - 1) / 2;
    return [c.x - h, h - c.z, c.y - h];
  };

  // ---- drawing ------------------------------------------------------------
  function rgba(hex, a) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
    if (!m) return `rgba(128,128,128,${a})`;
    return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
  }

  const FACES = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
  function cube(center, half, cam) {
    const pts = [];
    for (let i = 0; i < 8; i++) {
      pts.push(project([center[0] + (i & 1 ? half : -half), center[1] + (i & 2 ? half : -half), center[2] + (i & 4 ? half : -half)], cam));
    }
    return FACES.map((f) => ({ pts: f.map((k) => pts[k]), depth: f.reduce((a, k) => a + pts[k].depth, 0) / 4 })).sort((a, b) => b.depth - a.depth);
  }
  function poly(face) {
    ctx.beginPath();
    face.pts.forEach((p, i) => (i ? ctx.lineTo(p.sx, p.sy) : ctx.moveTo(p.sx, p.sy)));
    ctx.closePath();
  }

  function draw() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  }

  function paint() {
    const r = container.getBoundingClientRect();
    ctx.clearRect(0, 0, r.width, r.height);
    if (!scene) return;
    const cam = camera();
    const n = scene.n;
    const text = css('--text', '#1f2340');
    const line = css('--line', '#d9dcef');
    const accent = css('--accent', '#4f46e5');
    const danger = css('--danger', '#d6334a');
    const last = new Set(info.last || []);
    const taps = new Set(info.taps || []);
    const threats = new Set(scene.threats || []);
    const win = new Set(scene.win || []);
    const mine = opts.myColor();

    // Outer walls of the whole cube, faintly shaded so its sides show. The top
    // is tinted with the accent colour so you can always tell which way is up.
    const h = n / 2;
    const ink = text.startsWith('#') ? text : '#1f2340';
    const frame = cube([0, 0, 0], h, cam);
    for (const f of frame) {
      poly(f);
      const isTop = f.pts.every((q) => Math.abs(q.wy - h) < 1e-6);
      ctx.fillStyle = isTop ? rgba(accent, 0.1) : rgba(ink, 0.035);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isTop ? rgba(accent, 0.5) : rgba(ink, 0.22);
      ctx.stroke();
    }

    // A thin outline round each layer, so the layers read as slices
    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(ink, 0.12);
    for (let z = 1; z < n; z++) {
      const y = h - z;
      const ring = [[-h, y, -h], [h, y, -h], [h, y, h], [-h, y, h]].map((q) => project(q, cam));
      poly({ pts: ring });
      ctx.stroke();
    }

    const items = scene.cells.map((c) => {
      const w = world(c, n);
      return { c, w, p: project(w, cam) };
    }).sort((a, b) => b.p.depth - a.p.depth);
    projected = items.map(({ c, p }) => ({ id: c.id, sx: p.sx, sy: p.sy, depth: p.depth, r: 0.42 * cam.scale * p.f }));

    for (const { c, w, p } of items) {
      const faces = cube(w, 0.36, cam);
      const hi = c.id === pending || c.id === hover;
      let fill, stroke, lw = 1;
      if (c.mark) {
        fill = rgba(c.mark.color, win.has(c.id) ? 0.55 : 0.3);
        stroke = rgba(c.mark.color, 0.85);
        lw = 1.6;
      } else {
        fill = rgba('#8890b5', 0.05);
        stroke = line;
      }
      if (hi) { fill = rgba(mine, c.id === pending ? 0.45 : 0.25); stroke = mine; lw = 2.5; }
      if (taps.has(c.id)) { stroke = mine; lw = 3; }
      for (const f of faces) {
        poly(f);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      if (last.has(c.id)) {
        ctx.strokeStyle = rgba('#000000', 0.55);
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        for (const f of faces.slice(-3)) { poly(f); ctx.stroke(); }
        ctx.setLineDash([]);
      }
      if (threats.has(c.id)) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 0.3 * cam.scale * p.f, 0, Math.PI * 2);
        ctx.strokeStyle = danger;
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (c.mark) {
        const size = 0.46 * cam.scale * p.f;
        ctx.globalAlpha = 0.55 + 0.45 * Math.min(1, Math.max(0, (cam.dist - p.depth * 2) / cam.dist));
        ctx.font = `${size}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = text;
        ctx.fillText(c.mark.text, p.sx, p.sy + size * 0.05);
        ctx.globalAlpha = 1;
      }
    }

    // Layer numbers beside the cube, matching the flat layers (1 is the top)
    {
      const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
      // Put the labels on whichever vertical edge is furthest left on screen
      let best = corners[0], bx = Infinity;
      for (const [x, zz] of corners) {
        const q = project([x, 0, zz], cam);
        if (q.sx < bx || (q.sx === bx && q.depth < 0)) { bx = q.sx; best = [x, zz]; }
      }
      const fs = Math.max(10, Math.min(14, cam.scale * 0.32));
      ctx.font = `800 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = rgba(ink, 0.6);
      for (let z = 0; z < n; z++) {
        const q = project([best[0], h - z - 0.5, best[1]], cam);
        const label = z === 0 ? `1 top` : z === n - 1 ? `${n} bottom` : String(z + 1);
        ctx.fillText(label, Math.max(q.sx - 8, ctx.measureText(label).width + 4), q.sy);
      }
    }

    // Winning line through the cube
    const wl = scene.win || [];
    if (wl.length >= 2) {
      const a = items.find((it) => it.c.id === wl[0]), b = items.find((it) => it.c.id === wl[wl.length - 1]);
      if (a && b) {
        ctx.beginPath();
        ctx.moveTo(a.p.sx, a.p.sy);
        ctx.lineTo(b.p.sx, b.p.sy);
        ctx.strokeStyle = (a.c.mark && a.c.mark.color) || accent;
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.globalAlpha = 0.8;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }

  // ---- picking ------------------------------------------------------------
  function cellAt(clientX, clientY, onlyPlayable) {
    const r = canvas.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    let best = null;
    for (const p of projected) {
      if (Math.hypot(p.sx - x, p.sy - y) > p.r) continue;
      if (onlyPlayable && opts.target(p.id) == null) continue;
      if (!best || p.depth < best.depth) best = p; // nearest to the viewer
    }
    return best ? best.id : null;
  }
  const canPlay = () => scene && !opts.viewOnly && opts.canPlay();

  function tap(clientX, clientY, isTouch) {
    if (!canPlay()) return;
    const id = cellAt(clientX, clientY, true);
    if (id == null) {
      if (pending != null) { pending = null; draw(); }
      return;
    }
    if (isTouch && opts.confirmTaps() && id !== pending) {
      pending = id;
      draw();
      opts.onPending && opts.onPending(true);
      return;
    }
    pending = null;
    hover = null;
    opts.onTap(id);
  }

  // ---- gestures: drag to turn, pinch or wheel to zoom ---------------------
  const pts = new Map();
  let start = null, pinch = null, multi = false;
  canvas.addEventListener('pointerdown', (ev) => {
    canvas.setPointerCapture(ev.pointerId);
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size === 1) {
      multi = false;
      start = { x: ev.clientX, y: ev.clientY, yaw, pitch, moved: false };
    } else if (pts.size === 2) {
      multi = true;
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom };
    }
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!pts.has(ev.pointerId)) {
      if (ev.pointerType === 'mouse') {
        const h = canPlay() ? cellAt(ev.clientX, ev.clientY, true) : null;
        if (h !== hover) { hover = h; draw(); }
      }
      return;
    }
    pts.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pts.size >= 2 && pinch) {
      const [a, b] = [...pts.values()];
      zoom = Math.min(3, Math.max(0.5, pinch.zoom * ((Math.hypot(a.x - b.x, a.y - b.y) || 1) / pinch.d)));
      draw();
    } else if (pts.size === 1 && start && !multi) {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      if (!start.moved && Math.hypot(dx, dy) > TAP_SLOP) start.moved = true;
      if (start.moved) {
        yaw = start.yaw + dx * 0.01;
        pitch = Math.min(1.45, Math.max(-1.45, start.pitch + dy * 0.01));
        hover = null;
        draw();
      }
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
      start = { x: p.x, y: p.y, yaw, pitch, moved: true };
    }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && hover != null) { hover = null; draw(); } });
  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    zoom = Math.min(3, Math.max(0.5, zoom * Math.exp(-ev.deltaY * 0.0015)));
    draw();
  }, { passive: false });

  return {
    render(sc, inf = {}) {
      scene = sc;
      info = inf;
      if (!canPlay()) { pending = null; hover = null; }
      else if (pending != null && opts.target(pending) !== pending) pending = null;
      draw();
    },
    fit() { zoom = 1; yaw = -0.62; pitch = 0.42; draw(); },
    zoomIn() { zoom = Math.min(3, zoom * 1.25); draw(); },
    zoomOut() { zoom = Math.max(0.5, zoom / 1.25); draw(); },
    clearPending() { pending = null; draw(); },
    resize,
  };
}

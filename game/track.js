// track.js — the Ember Circuit: a closed-loop spline track, its sampled centreline,
// lap/progress maths, coins, boost pads and the pre-rendered static scenery layer.
// Everything is drawn by hand on canvas; no image assets, no network.
'use strict';

// Control points of the loop (world units, y grows downwards). The shape is an
// original club circuit: a long start straight, a hairpin, a fast S, a sweeping
// banked bowl and a tight final chicane back onto the straight.
const CONTROL_POINTS = [
  [0, -1080], [760, -1140], [1300, -940], [1560, -520], [1420, -40],
  [1680, 420], [1380, 900], [760, 1120], [120, 980], [-520, 1140],
  [-1150, 900], [-1420, 380], [-1240, -320], [-720, -760],
];
export const TRACK_HALF_WIDTH = 92;
export const SAMPLE_COUNT = 1400;

// Catmull-Rom spline through the control points, closed loop.
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the loop into evenly spaced points with cumulative distance.
function sampleLoop() {
  const n = CONTROL_POINTS.length;
  const raw = [];
  const SEGMENTS = 28;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < SEGMENTS; s++) raw.push(catmullRom(p0, p1, p2, p3, s / SEGMENTS));
  }
  // Resample to equal spacing.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const spacing = total / SAMPLE_COUNT;
  const pts = [];
  let j = 0;
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const d = i * spacing;
    while (cum[j + 1] < d) j++;
    const segLen = cum[j + 1] - cum[j] || 1;
    const f = (d - cum[j]) / segLen;
    const a = raw[j];
    const b = raw[(j + 1) % raw.length];
    pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return { points: pts, totalLength: total, spacing };
}

const sampled = sampleLoop();
export const TRACK_POINTS = sampled.points;
export const TRACK_LENGTH = sampled.totalLength;
export const TRACK_SPACING = sampled.spacing;

// Unit tangent at sample i.
export function trackTangent(i) {
  const a = TRACK_POINTS[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
  const b = TRACK_POINTS[(i + 1) % SAMPLE_COUNT];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  return [dx / len, dy / len];
}

// Unit normal (left side) at sample i.
export function trackNormal(i) {
  const t = trackTangent(i);
  return [-t[1], t[0]];
}

// Nearest sample index to a world point. `hint` is the caller's last index so the
// search starts nearby and only falls back to a full scan when the hint is stale.
export function nearestSample(x, y, hint = -1) {
  const pts = TRACK_POINTS;
  let best = hint >= 0 ? hint : 0;
  let bestD = Infinity;
  const scan = (from, to) => {
    for (let i = from; i < to; i++) {
      const dx = pts[i][0] - x;
      const dy = pts[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  };
  if (hint >= 0) {
    const W = 90;
    scan(Math.max(0, hint - W), Math.min(SAMPLE_COUNT, hint + W));
    // Wrap-around windows.
    if (hint - W < 0) scan(SAMPLE_COUNT + hint - W, SAMPLE_COUNT);
    if (hint + W > SAMPLE_COUNT) scan(0, hint + W - SAMPLE_COUNT);
    // If the hint window found nothing close, the car is far off line: full scan.
    if (bestD > 320 * 320) { bestD = Infinity; scan(0, SAMPLE_COUNT); }
  } else {
    scan(0, SAMPLE_COUNT);
  }
  return { index: best, dist: Math.sqrt(bestD) };
}

// Signed progress delta (in samples) between two nearest indices, wrapped.
export function sampleDelta(prev, next) {
  let d = next - prev;
  if (d > SAMPLE_COUNT / 2) d -= SAMPLE_COUNT;
  if (d < -SAMPLE_COUNT / 2) d += SAMPLE_COUNT;
  return d;
}

// World bounds of the whole circuit, for the static layer and the minimap.
export function trackBounds() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of TRACK_POINTS) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX: minX - 420, minY: minY - 420, maxX: maxX + 420, maxY: maxY + 420 };
}

// ---- Coins and boost pads -------------------------------------------------
// Coins sit on the racing line in small arcs; boost pads sit on the straights.
export function buildCoins() {
  const coins = [];
  const spots = [0.06, 0.13, 0.21, 0.29, 0.36, 0.44, 0.52, 0.60, 0.68, 0.76, 0.84, 0.92];
  for (const f of spots) {
    const base = Math.floor(f * SAMPLE_COUNT);
    for (let k = -1; k <= 1; k++) {
      const i = (base + k * 14 + SAMPLE_COUNT) % SAMPLE_COUNT;
      const p = TRACK_POINTS[i];
      const n = trackNormal(i);
      const off = (k === 0 ? 0 : k * 34);
      coins.push({ x: p[0] + n[0] * off, y: p[1] + n[1] * off, taken: false, spin: Math.random() * Math.PI * 2 });
    }
  }
  return coins;
}

export function buildBoostPads() {
  const pads = [];
  for (const f of [0.10, 0.38, 0.63, 0.88]) {
    const i = Math.floor(f * SAMPLE_COUNT);
    const p = TRACK_POINTS[i];
    const t = trackTangent(i);
    pads.push({ x: p[0], y: p[1], angle: Math.atan2(t[1], t[0]), pulse: 0 });
  }
  return pads;
}

// ---- Static scenery layer --------------------------------------------------
// Pre-rendered once into an offscreen canvas: grass, asphalt, kerbs, start line,
// trees, grandstands, billboards and tyre walls. The race loop just blits it.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function renderStaticLayer() {
  const b = trackBounds();
  const scale = 0.5;
  const w = Math.ceil((b.maxX - b.minX) * scale);
  const h = Math.ceil((b.maxY - b.minY) * scale);
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d');
  const X = (x) => (x - b.minX) * scale;
  const Y = (y) => (y - b.minY) * scale;
  const rnd = mulberry32(20261203);

  // Grass base with mow stripes.
  c.fillStyle = '#3f9e4d';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#388f45';
  for (let i = 0; i < 40; i++) {
    c.fillRect(0, i * (h / 20), w, h / 40);
  }
  // Grass speckle.
  for (let i = 0; i < 2600; i++) {
    c.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,60,0,0.08)';
    c.fillRect(rnd() * w, rnd() * h, 3, 3);
  }

  // Run-off gravel on the outside of the two fastest corners.
  const path = (pts, close) => {
    c.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(X(x), Y(y)) : c.lineTo(X(x), Y(y))));
    if (close) c.closePath();
  };
  const centre = TRACK_POINTS.map(([x, y]) => [x, y]);

  // Asphalt: wide dark stroke along the centreline.
  c.lineJoin = 'round';
  c.lineCap = 'round';
  path(centre, true);
  c.strokeStyle = '#33363d';
  c.lineWidth = TRACK_HALF_WIDTH * 2 * scale;
  c.stroke();
  // Asphalt inner shading.
  path(centre, true);
  c.strokeStyle = '#3a3d45';
  c.lineWidth = (TRACK_HALF_WIDTH * 2 - 14) * scale;
  c.stroke();
  // Centre dashed line.
  c.setLineDash([26 * scale, 30 * scale]);
  path(centre, true);
  c.strokeStyle = 'rgba(255,255,255,0.55)';
  c.lineWidth = 4 * scale;
  c.stroke();
  c.setLineDash([]);

  // White edge lines.
  for (const side of [-1, 1]) {
    const edge = TRACK_POINTS.map(([x, y], i) => {
      const n = trackNormal(i);
      return [x + n[0] * side * (TRACK_HALF_WIDTH - 6), y + n[1] * side * (TRACK_HALF_WIDTH - 6)];
    });
    path(edge, true);
    c.strokeStyle = '#f2f2f2';
    c.lineWidth = 5 * scale;
    c.stroke();
  }

  // Red/white kerbs on the corners: kerb where the track turns sharply.
  for (let i = 0; i < SAMPLE_COUNT; i += 2) {
    const t0 = trackTangent(i);
    const t1 = trackTangent((i + 6) % SAMPLE_COUNT);
    const turn = Math.abs(t0[0] * t1[1] - t0[1] * t1[0]);
    if (turn < 0.055) continue;
    const p = TRACK_POINTS[i];
    const n = trackNormal(i);
    const side = (t0[0] * t1[1] - t0[1] * t1[0]) > 0 ? 1 : -1;
    const kx = p[0] + n[0] * side * (TRACK_HALF_WIDTH - 2);
    const ky = p[1] + n[1] * side * (TRACK_HALF_WIDTH - 2);
    c.fillStyle = (Math.floor(i / 4) % 2 === 0) ? '#e23b3b' : '#f5f5f5';
    c.beginPath();
    c.arc(X(kx), Y(ky), 7 * scale, 0, Math.PI * 2);
    c.fill();
  }

  // Start / finish line: checkered band across the track at sample 0.
  const s0 = TRACK_POINTS[0];
  const n0 = trackNormal(0);
  const t0 = trackTangent(0);
  c.save();
  c.translate(X(s0[0]), Y(s0[1]));
  c.rotate(Math.atan2(t0[1], t0[0]));
  const cell = 11 * scale;
  for (let r = -2; r < 2; r++) {
    for (let col = 0; col < Math.ceil((TRACK_HALF_WIDTH * 2) / (cell * 2)); col++) {
      c.fillStyle = ((r + col) % 2 === 0) ? '#111' : '#fff';
      c.fillRect(col * cell * 2 - TRACK_HALF_WIDTH * scale, r * cell, cell, cell);
      c.fillStyle = ((r + col) % 2 === 0) ? '#fff' : '#111';
      c.fillRect(col * cell * 2 - TRACK_HALF_WIDTH * scale + cell, r * cell, cell, cell);
    }
  }
  c.restore();

  // Tyre walls outside the hairpin and chicane.
  const tyreSpots = [0.30, 0.31, 0.32, 0.55, 0.56, 0.86, 0.87];
  for (const f of tyreSpots) {
    const i = Math.floor(f * SAMPLE_COUNT);
    const p = TRACK_POINTS[i];
    const n = trackNormal(i);
    for (let k = -2; k <= 2; k++) {
      const tx = p[0] + n[0] * (TRACK_HALF_WIDTH + 26) + trackTangent(i)[0] * k * 26;
      const ty = p[1] + n[1] * (TRACK_HALF_WIDTH + 26) + trackTangent(i)[1] * k * 26;
      c.fillStyle = '#1c1c22';
      c.beginPath(); c.arc(X(tx), Y(ty), 11 * scale, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#3a3a44';
      c.beginPath(); c.arc(X(tx), Y(ty), 5 * scale, 0, Math.PI * 2); c.fill();
    }
  }

  // Trees scattered off the track (never within the asphalt + margin).
  let planted = 0;
  let guard = 0;
  while (planted < 170 && guard++ < 4000) {
    const x = b.minX + rnd() * (b.maxX - b.minX);
    const y = b.minY + rnd() * (b.maxY - b.minY);
    const near = nearestSample(x, y);
    if (near.dist < TRACK_HALF_WIDTH + 70) continue;
    const r = (16 + rnd() * 14) * scale;
    c.fillStyle = '#1f6b2e';
    c.beginPath(); c.arc(X(x), Y(y), r, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#2fa344';
    c.beginPath(); c.arc(X(x) - r * 0.25, Y(y) - r * 0.25, r * 0.7, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.beginPath(); c.arc(X(x) - r * 0.35, Y(y) - r * 0.4, r * 0.3, 0, Math.PI * 2); c.fill();
    planted++;
  }

  // Grandstands: two packed stands with a crowd of dots.
  const stands = [
    { f: 0.02, side: 1, label: 'EMBER' },
    { f: 0.47, side: -1, label: 'APEX' },
  ];
  for (const s of stands) {
    const i = Math.floor(s.f * SAMPLE_COUNT);
    const p = TRACK_POINTS[i];
    const n = trackNormal(i);
    const t = trackTangent(i);
    const cx = p[0] + n[0] * s.side * (TRACK_HALF_WIDTH + 150);
    const cy = p[1] + n[1] * s.side * (TRACK_HALF_WIDTH + 150);
    c.save();
    c.translate(X(cx), Y(cy));
    c.rotate(Math.atan2(t[1], t[0]));
    c.fillStyle = '#7a5a34';
    c.fillRect(-190 * scale, -70 * scale, 380 * scale, 140 * scale);
    c.fillStyle = '#e8e2d4';
    c.fillRect(-190 * scale, -70 * scale, 380 * scale, 26 * scale);
    const crowd = ['#ff5a5a', '#ffd23e', '#4ec6ff', '#ff8fd1', '#7dff6a', '#ffffff'];
    for (let r = 0; r < 4; r++) {
      for (let k = 0; k < 26; k++) {
        c.fillStyle = crowd[(r * 7 + k * 3) % crowd.length];
        c.beginPath();
        c.arc(-175 * scale + k * 14 * scale, -36 * scale + r * 26 * scale, 5 * scale, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.fillStyle = '#222';
    c.font = `bold ${30 * scale}px sans-serif`;
    c.textAlign = 'center';
    c.fillText(s.label + ' STAND', 0, -78 * scale);
    c.restore();
  }

  // Billboards around the outside.
  const boards = [
    { f: 0.15, text: 'EMBER ENERGY', bg: '#ff6b35', fg: '#fff' },
    { f: 0.42, text: 'APEX TYRES', bg: '#1d4ed8', fg: '#ffe600' },
    { f: 0.71, text: 'SOLAR GP', bg: '#0f9d58', fg: '#fff' },
    { f: 0.95, text: 'TURBO COLA', bg: '#c2185b', fg: '#fff' },
  ];
  for (const bd of boards) {
    const i = Math.floor(bd.f * SAMPLE_COUNT);
    const p = TRACK_POINTS[i];
    const n = trackNormal(i);
    const t = trackTangent(i);
    const cx = p[0] + n[0] * (TRACK_HALF_WIDTH + 130);
    const cy = p[1] + n[1] * (TRACK_HALF_WIDTH + 130);
    c.save();
    c.translate(X(cx), Y(cy));
    c.rotate(Math.atan2(t[1], t[0]));
    c.fillStyle = '#222';
    c.fillRect(-110 * scale, -34 * scale, 220 * scale, 68 * scale);
    c.fillStyle = bd.bg;
    c.fillRect(-104 * scale, -28 * scale, 208 * scale, 56 * scale);
    c.fillStyle = bd.fg;
    c.font = `bold ${24 * scale}px sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(bd.text, 0, 0);
    c.restore();
  }

  // A lake in the infield, for colour.
  c.fillStyle = '#3aa7e0';
  c.beginPath();
  c.ellipse(X(-100), Y(120), 260 * scale, 170 * scale, 0.4, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.beginPath();
  c.ellipse(X(-160), Y(80), 120 * scale, 50 * scale, 0.4, 0, Math.PI * 2);
  c.fill();

  return { canvas: cv, bounds: b, scale };
}

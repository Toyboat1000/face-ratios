// All canvas drawing: the welcome-screen mesh, and measurement layers over a photo.
import { FaceLandmarker } from './vendor/mediapipe/vision_bundle.mjs';
import { IDX } from './analysis.js';
import { MESH } from './mesh-data.js';

export const AC = '#a6f0cf';
const TX = '#f6f5f2', FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const EDGES = (() => {   // unique mesh edges
  const seen = new Set(), out = [];
  for (const { start, end } of FaceLandmarker.FACE_LANDMARKS_TESSELATION) {
    const k = start < end ? start * 1000 + end : end * 1000 + start;
    if (!seen.has(k)) { seen.add(k); out.push([start, end]); }
  }
  return out;
})();
const BROWS = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 46, 53, 52, 65, 55, 285, 295, 282, 283, 276];
const PAIRS = [[33, 263], [61, 291], [234, 454], [172, 397], [129, 358], [105, 334], [148, 377], [54, 284]];

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const easeOut = (x) => 1 - Math.pow(1 - clamp(x), 3);
export const easeInOut = (x) => { x = clamp(x); return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function fit(cv, W = cv.clientWidth, H = cv.clientHeight) {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const w = Math.round(W * dpr), h = Math.round(H * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  return { g, W, H };
}

// ================= primitives =================
function line(g, a, b, color, w = 1.5, dash = []) {
  g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; g.setLineDash(dash);
  g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
}
function grow(g, a, b, p, color, w, dash) {          // grows outward from the middle
  if (p <= 0) return;
  const m = mix(a, b, .5); line(g, mix(m, a, p), mix(m, b, p), color, w, dash);
}
function caps(g, a, b, p, color, w = 1.75) {
  grow(g, a, b, p, color, w);
  if (p < .98) return;
  const L = dist(a, b) || 1, n = [-(b[1] - a[1]) / L * 6, (b[0] - a[0]) / L * 6];
  for (const q of [a, b]) line(g, [q[0] - n[0], q[1] - n[1]], [q[0] + n[0], q[1] + n[1]], color, w);
}
function dot(g, p, r, color) { g.fillStyle = color; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill(); }
function tag(g, W, x, y, text, alpha, { align = 'center', strong = false } = {}) {
  if (alpha <= 0) return;
  g.save(); g.globalAlpha *= clamp(alpha);
  g.font = `600 13px ${FONT}`;
  const w = g.measureText(text).width + 18, h = 26;
  let bx = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
  bx = clamp(bx, 8, W - w - 8);
  g.fillStyle = strong ? AC : 'rgba(9,9,10,.78)';
  g.beginPath(); g.roundRect(bx, y - h / 2, w, h, 8); g.fill();
  g.fillStyle = strong ? '#0b1a13' : TX; g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillText(text, bx + 9, y + .5); g.restore();
}

// ================= views (where the "camera" points on the photo) =================
export function focus(it, key) {
  const P = it.rec.P, c = (...ids) => ids.reduce((s, i) => [s[0] + P[i][0] / ids.length, s[1] + P[i][1] / ids.length], [0, 0]);
  const cheek = dist(P[IDX.CHEEK_R], P[IDX.CHEEK_L]);
  switch (key) {
    case 'eyes': return { c: c(33, 263), span: dist(P[33], P[263]) * 1.42 };
    case 'width': return { c: c(234, 454, 172, 397), span: cheek * 1.3 };
    case 'nose': return { c: c(2, 13), span: cheek * .88 };
    case 'head': return { c: c(10, 10, 168), span: cheek * 2 };
    case 'thirds': return { c: c(10, 152, 168), span: cheek * 1.5 };
    default: return { c: c(10, 152, 168), span: cheek * 1.62 };
  }
}
// ay = vertical position of the focus point on the canvas (0..1)
export function view(it, f, W, H, ay = .5, maxFaceH = .62) {
  const P = it.rec.P, iw = it.canvas.width, ih = it.canvas.height;
  let k = W / f.span;
  if (f.span > dist(P[234], P[454]) * 1.4) k = Math.min(k, H * maxFaceH / (dist(P[10], P[152]) * 1.18));
  k = Math.max(k, W / iw, H * ay / ih);
  return { k, cx: clamp(f.c[0], W / 2 / k, iw - W / 2 / k), cy: Math.max(f.c[1], ay * H / k), ay };
}
export const mixView = (a, b, t) => {
  const k = Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * t);
  // interpolate the focus point in step with zoom so the move feels like one gesture
  const s = Math.abs(b.k - a.k) < 1e-6 ? t : (1 / k - 1 / a.k) / (1 / b.k - 1 / a.k);
  return { k, cx: a.cx + (b.cx - a.cx) * s, cy: a.cy + (b.cy - a.cy) * s, ay: a.ay };
};
export const project = (v, W, H) => (p) => [(p[0] - v.cx) * v.k + W / 2, (p[1] - v.cy) * v.k + H * v.ay];

export function photo(g, it, v, W, H, dim = 0, img = it.canvas) {
  const o = project(v, W, H)([0, 0]);
  g.drawImage(img, o[0], o[1], it.canvas.width * v.k, it.canvas.height * v.k);
  if (dim) { g.fillStyle = `rgba(9,9,10,${dim})`; g.fillRect(0, 0, W, H); }
}

// Face axis helpers in screen space, shared by several layers.
function axis(P) {
  const top = P[IDX.FOREHEAD_TOP], chin = P[IDX.MENTON], L = dist(top, chin);
  const u = [(chin[0] - top[0]) / L, (chin[1] - top[1]) / L], n = [u[1], -u[0]];   // n points to image right
  const mid = mix(P[IDX.CHEEK_R], P[IDX.CHEEK_L], .5);
  const on = (p) => { const s = (p[0] - mid[0]) * u[0] + (p[1] - mid[1]) * u[1]; return [mid[0] + u[0] * s, mid[1] + u[1] * s]; };
  return { u, n, on, top, chin, w: dist(P[IDX.CHEEK_R], P[IDX.CHEEK_L]) };
}
const off = (p, n, d) => [p[0] + n[0] * d, p[1] + n[1] * d];

// ================= measurement layers =================
// p = 0..1 draw progress, val = combined values across photos
export function layer(g, it, v, W, H, key, p, val, alpha = 1) {
  if (!key || alpha <= 0) return;
  const T = project(v, W, H), P = it.rec.P.map(T), A = axis(P);
  const d = (from, to) => easeOut((p - from) / (to - from));   // sub-progress
  g.save(); g.globalAlpha = alpha;

  if (key === 'map') {
    const ys = P.map((q) => q[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), scan = y0 + (y1 - y0) * easeInOut(p) * 1.02;
    g.strokeStyle = 'rgba(246,245,242,.34)'; g.lineWidth = .8; g.beginPath();
    for (const [a, b] of EDGES) if (P[a][1] < scan && P[b][1] < scan) { g.moveTo(...P[a]); g.lineTo(...P[b]); }
    g.stroke();
    g.fillStyle = AC;
    for (const q of P) if (q[1] < scan) { const fresh = clamp(1 - (scan - q[1]) / 50) * (p < 1 ? 1 : 0); g.beginPath(); g.arc(q[0], q[1], 1 + fresh * 1.6, 0, 7); g.fill(); }
    if (p > 0 && p < 1) line(g, [W / 2 - A.w * .72, scan], [W / 2 + A.w * .72, scan], AC, 1.5);
  }

  if (key === 'thirds') {
    const brow = BROWS.reduce((s, i) => [s[0] + P[i][0] / BROWS.length, s[1] + P[i][1] / BROWS.length], [0, 0]);
    const L = [it.rec.hairline && T(it.rec.hairline), brow, P[IDX.SUBNASALE], A.chin].map((q) => q && A.on(q));
    const h = A.w * .62;
    if (L[1] && L[2]) {                                 // tint the middle third so the split reads at a glance
      g.save(); g.globalAlpha *= .13 * d(.35, .8); g.fillStyle = AC; g.beginPath();
      [off(L[1], A.n, -h), off(L[1], A.n, h), off(L[2], A.n, h), off(L[2], A.n, -h)].forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q));
      g.fill(); g.restore();
    }
    L.forEach((c, i) => c && grow(g, off(c, A.n, -h), off(c, A.n, h), d(i * .12, .4 + i * .12), TX, 1.75));
    ['upper_third_pct', 'middle_third_pct', 'lower_third_pct'].forEach((k, i) => {
      if (L[i] && L[i + 1] && val[k] !== undefined) tag(g, W, ...off(mix(L[i], L[i + 1], .5), A.n, h + 4), `${val[k].toFixed(0)}%`, d(.6 + i * .1, .8 + i * .1), { align: 'right', strong: Math.abs(val[k] - 33.3) <= 3 });
    });
  }

  if (key === 'eyes') {
    for (const [i, o, s, k] of [[133, 33, -1, 'canthal_tilt_right_deg'], [362, 263, 1, 'canthal_tilt_left_deg']]) {
      const a = P[i], b = P[o], len = dist(a, b), e = mix(a, b, 1 + .28 * d(0, .4)), flat = off(a, A.n, s * len * 1.28);
      line(g, a, mix(a, flat, d(0, .4)), 'rgba(246,245,242,.5)', 1.25, [3, 5]);
      line(g, a, mix(a, e, d(.1, .5)), AC, 2.25);
      dot(g, a, 3, TX); if (p > .3) dot(g, b, 3, TX);
      if (val[k] !== undefined) tag(g, W, e[0], e[1] - 26, `${val[k] > 0 ? '+' : ''}${val[k].toFixed(1)}°`, d(.5, .7));
    }
    const drop = dist(P[33], P[133]) * .72;
    const row = [33, 133, 362, 263].map((i) => { const q = P[i], c = A.on(mix(P[133], P[362], .5)); const s = (q[0] - c[0]) * A.n[0] + (q[1] - c[1]) * A.n[1]; return off([c[0] + A.u[0] * drop, c[1] + A.u[1] * drop], A.n, s); });
    [[0, 1], [1, 2], [2, 3]].forEach(([a, b], n) => caps(g, row[a], row[b], d(.5 + n * .08, .8 + n * .08), n === 1 ? AC : 'rgba(246,245,242,.7)'));
    if (val.intercanthal_to_eye) tag(g, W, ...mix(row[1], row[2], .5).map((x, i) => x + (i ? 22 : 0)), `Gap ${val.intercanthal_to_eye.toFixed(2)}×`, d(.8, 1), { strong: true });
  }

  if (key === 'width') {
    const c = [P[IDX.CHEEK_R], P[IDX.CHEEK_L]], j = [P[IDX.JAW_R], P[IDX.JAW_L]];
    caps(g, c[0], c[1], d(0, .45), TX, 2); caps(g, j[0], j[1], d(.25, .7), AC, 2);
    const cm = mix(...c, .5), jm = mix(...j, .5);
    tag(g, W, cm[0], cm[1] - 20, 'Cheekbones 100%', d(.4, .6));
    if (val.jaw_to_cheek) tag(g, W, jm[0], jm[1] + 22, `Jaw ${(val.jaw_to_cheek * 100).toFixed(0)}%`, d(.7, .9), { strong: true });
  }

  if (key === 'nose') {
    const n = [P[IDX.NOSE_R], P[IDX.NOSE_L]], m = [P[IDX.MOUTH_R], P[IDX.MOUTH_L]];
    caps(g, n[0], n[1], d(0, .4), TX, 2); caps(g, m[0], m[1], d(.25, .65), AC, 2);
    tag(g, W, n[1][0] + 12, n[1][1], 'Nose', d(.4, .6), { align: 'left' });
    if (val.mouth_to_nose) tag(g, W, mix(...m, .5)[0], m[0][1] + 34, `Mouth ${val.mouth_to_nose.toFixed(2)}× nose`, d(.65, .85), { strong: true });
  }

  if (key === 'symmetry') {
    const a = A.on(A.top), b = A.on(A.chin);
    line(g, a, mix(a, b, d(0, .4)), AC, 2);
    PAIRS.forEach(([r, l], i) => {
      const t = d(.25 + i * .06, .55 + i * .06); if (t <= 0) return;
      const m = A.on(mix(P[r], P[l], .5));
      line(g, m, mix(m, P[r], t), 'rgba(246,245,242,.55)', 1.25); line(g, m, mix(m, P[l], t), 'rgba(246,245,242,.55)', 1.25);
      if (t > .95) { dot(g, P[r], 3, TX); dot(g, P[l], 3, TX); }
    });
  }
  g.restore();
}

// Hairline handle used by the hairline editor.
export function hairHandle(g, it, v, W, H) {
  const P = it.rec.P.map(project(v, W, H)), A = axis(P);
  const c = A.on(it.rec.hairline ? project(v, W, H)(it.rec.hairline) : A.top), h = A.w * .62;
  line(g, off(c, A.n, -h), off(c, A.n, h), AC, 2.5);
  dot(g, c, 13, AC);
  line(g, [c[0], c[1] - 5], [c[0], c[1] + 5], '#0b1a13', 2);
  for (const s of [-1, 1]) { line(g, [c[0], c[1] + 5 * s], [c[0] - 3.5, c[1] + 1.5 * s], '#0b1a13', 2); line(g, [c[0], c[1] + 5 * s], [c[0] + 3.5, c[1] + 1.5 * s], '#0b1a13', 2); }
}

// ================= welcome mesh =================
export function heroMesh(cv, reduced) {
  let raf = 0, t0 = 0;
  const N = MESH.length / 3, pts = new Array(N);
  const draw = (t) => {
    const { g, W, H } = fit(cv); if (!W) return;
    const yaw = reduced ? -.38 : Math.sin(t * .55) * .5, pitch = reduced ? .05 : Math.sin(t * .37) * .08;
    const S = Math.min(W / 19, H / 21), cy = H * .5, ca = Math.cos(yaw), sa = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    for (let i = 0; i < N; i++) {
      const x = MESH[i * 3], y = MESH[i * 3 + 1] + .2, z = MESH[i * 3 + 2] - 1;
      const x1 = x * ca + z * sa, z1 = -x * sa + z * ca, y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, f = 42 / (42 - z2);
      pts[i] = [W / 2 + x1 * S * f, cy - y1 * S * f, z2];
    }
    const intro = reduced ? 1 : easeOut(t / 1.6), edge = -9 + 18 * intro;
    const buckets = [[], [], [], []];
    for (const [a, b] of EDGES) { if (-MESH[a * 3 + 1] > edge) continue; const z = (pts[a][2] + pts[b][2]) / 2; buckets[clamp(Math.floor((z + 5) / 3), 0, 3)].push(a, b); }
    buckets.forEach((q, i) => {
      g.strokeStyle = `rgba(246,245,242,${[.07, .15, .27, .42][i]})`; g.lineWidth = .9; g.beginPath();
      for (let j = 0; j < q.length; j += 2) { g.moveTo(pts[q[j]][0], pts[q[j]][1]); g.lineTo(pts[q[j + 1]][0], pts[q[j + 1]][1]); }
      g.stroke();
    });
    // cycle through the measurements this app takes
    const sets = [[[10, 10], [105, 334], [129, 358], [152, 152]], [[33, 133], [133, 362], [362, 263]], [[234, 454], [172, 397], [61, 291]]];
    const cyc = reduced ? 1.5 : t - 1.2; if (cyc < 0) return;
    const idx = Math.floor(cyc / 3.2) % sets.length, q = reduced ? 1.5 : cyc % 3.2;
    g.save(); g.globalAlpha = clamp((3.2 - q) / .5);
    sets[idx].forEach(([a, b], i) => {
      const p = easeOut((q - i * .14) / .8);
      if (idx === 0) {                                   // thirds: full-width guides
        const m = mix(pts[a], pts[b], .5), h = S * 7.4 * p; line(g, [W / 2 - h, m[1]], [W / 2 + h, m[1]], AC, 1.75);
      } else caps(g, pts[a], pts[b], p, AC, 2);
    });
    g.restore();
  };
  const loop = (now) => { t0 ||= now; draw((now - t0) / 1000); raf = requestAnimationFrame(loop); };
  return {
    start() { cancelAnimationFrame(raf); if (reduced) draw(0); else raf = requestAnimationFrame(loop); },
    stop() { cancelAnimationFrame(raf); },
  };
}

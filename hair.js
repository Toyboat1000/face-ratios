// Haircut try-on. 1) find and paint out the hair in the photo, 2) grow new strands on a 3D head fitted to the face,
// 3) light them and draw them back over the photo. Runs on the device, no image is sent anywhere.
import { FaceLandmarker } from './vendor/mediapipe/vision_bundle.mjs';
import { hairMask } from './engine.js';
import { frontalFrame, IDX } from './analysis.js';
import { STYLES, COLORS, smooth } from './styles.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const norm = (v) => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const make = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
function random(seed) { return () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// How much a scalp spot belongs to the top (which includes the front hairline) rather than the sides.
const topness = (u) => Math.max(smooth(.4, .74, u[1]), smooth(.4, .6, u[2]) * smooth(-.22, -.04, u[1]));
const FACES = (() => { const e = FaceLandmarker.FACE_LANDMARKS_TESSELATION, out = []; for (let i = 0; i + 2 < e.length; i += 3) out.push(e[i].start, e[i + 1].start, e[i + 2].start); return out; })();
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const BROW_R = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46], BROW_L = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const EYES = [[33, 160, 158, 133, 153, 144], [362, 385, 387, 263, 373, 380]], MOUTH = [61, 40, 37, 0, 267, 270, 291, 321, 314, 17, 84, 91];

// ================= head model =================
// Head space: 1 unit = cheekbone width, origin between the eyes.
function headModel(it, mask) {
  const P = it.rec.P, fr = frontalFrame(P), W = Math.hypot(...[0, 1, 2].map((k) => P[IDX.CHEEK_L][k] - P[IDX.CHEEK_R][k]));
  const xa = norm([0, 1, 2].map((k) => P[IDX.CHEEK_L][k] - P[IDX.CHEEK_R][k]));
  let ya = [0, 1, 2].map((k) => P[IDX.FOREHEAD_TOP][k] - P[IDX.MENTON][k]); const d = dot(ya, xa); ya = norm(ya.map((q, k) => q - xa[k] * d));
  const za = [xa[1] * ya[2] - xa[2] * ya[1], xa[2] * ya[0] - xa[0] * ya[2], xa[0] * ya[1] - xa[1] * ya[0]];
  const O = P[IDX.NASION], F = fr.F.map((p) => p.map((q) => q / W));
  const midX = (F[IDX.CHEEK_L][0] + F[IDX.CHEEK_R][0]) / 2, top = F[IDX.FOREHEAD_TOP], brow = (F[105][1] + F[334][1]) / 2;
  const toImg = (p) => [0, 1, 2].map((k) => O[k] + W * (p[0] * xa[k] + p[1] * ya[k] + p[2] * za[k]));
  // Hairline height: the measured one, unless hair hangs over the forehead and hides it.
  const covered = [[10, .02], [151, 0], [9, 0]].some(([i]) => mask.at(P[i][0], P[i][1]) > .5);
  let hy = top[1] + .02;
  if (it.rec.hairline && (it.manualHair || !covered)) hy = clamp(fr.toFrame([it.rec.hairline[0], it.rec.hairline[1], P[10][2]])[1] / W, top[1] - .05, top[1] + .17);
  const C = [midX, brow + .1, 0], R = [.53, Math.max(.36, Math.max(top[1], hy - .03) + .29 - brow - .1), .66];
  C[2] = top[2] - R[2] * Math.sqrt(Math.max(.05, 1 - ((top[1] - C[1]) / R[1]) ** 2));
  const knots = [[0, hy], [20, hy + .005], [37, hy + .035], [50, hy - .05], [60, brow + .1], [68, .02], [75, -.15], [82, -.15], [87, .08], [104, .08], [112, -.12], [128, -.42], [180, -.5]];
  const lineY = (u) => { const a = Math.atan2(Math.abs(u[0]), u[2]) * 180 / Math.PI; for (let i = 1; i < knots.length; i++) if (a <= knots[i][0]) { const [a0, y0] = knots[i - 1], [a1, y1] = knots[i]; return lerp(y0, y1, smooth(a0, a1, a)); } return -.5; };
  // below its middle the head continues straight down, so sides and nape have something to grow from
  const surface = (u, g = 0) => { if (u[1] >= 0) return [C[0] + u[0] * (R[0] + g), C[1] + u[1] * (R[1] + g), C[2] + u[2] * (R[2] + g)]; const h = Math.hypot(u[0], u[2]) || 1; return [C[0] + u[0] / h * (R[0] + g), C[1] + u[1] * R[1] * 1.7, C[2] + u[2] / h * (R[2] + g)]; };
  const normal = (p) => norm([(p[0] - C[0]) / R[0] ** 2, p[1] > C[1] ? (p[1] - C[1]) / R[1] ** 2 : 0, (p[2] - C[2]) / R[2] ** 2]);
  const push = (p, g) => {              // keep a point at least g off the head
    const q = [(p[0] - C[0]) / (R[0] + g), p[1] > C[1] ? (p[1] - C[1]) / (R[1] + g) : 0, (p[2] - C[2]) / (R[2] + g)], r = Math.hypot(...q);
    if (r < 1 && r > .01) { p[0] = C[0] + (p[0] - C[0]) / r; p[2] = C[2] + (p[2] - C[2]) / r; if (p[1] > C[1]) p[1] = C[1] + (p[1] - C[1]) / r; }
    if (p[1] < C[1] && p[1] > F[IDX.MENTON][1] && Math.abs(p[0] - C[0]) < .42 && p[2] > C[2] + .35) p[2] = Math.max(p[2], top[2] + .02 + g * .5);
    return p;
  };
  return { P, F, W, O, xa, ya, za, C, R, hy, brow, toImg, lineY, surface, normal, push };
}

// ================= painting out the current hair =================
// Fills unknown pixels from known neighbours, coarse to fine. src: RGB floats, wt: 0..1 how known each pixel is.
function pushPull(src, wt, w, h) {
  if (w <= 2 || h <= 2) { let s = [0, 0, 0], n = 1e-6; for (let i = 0; i < w * h; i++) { n += wt[i]; for (let k = 0; k < 3; k++) s[k] += src[i * 3 + k] * wt[i]; } const o = new Float32Array(w * h * 3); for (let i = 0; i < o.length; i++) o[i] = s[i % 3] / n; return o; }
  const W = (w + 1) >> 1, H = (h + 1) >> 1, c = new Float32Array(W * H * 3), cw = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, j = (y >> 1) * W + (x >> 1), q = wt[i]; if (!q) continue; cw[j] += q; for (let k = 0; k < 3; k++) c[j * 3 + k] += src[i * 3 + k] * q; }
  for (let j = 0; j < W * H; j++) if (cw[j]) { for (let k = 0; k < 3; k++) c[j * 3 + k] /= cw[j]; cw[j] = Math.min(1, cw[j]); }
  const f = pushPull(c, cw, W, H), o = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = clamp(x / 2 - .25, 0, W - 1), fy = clamp(y / 2 - .25, 0, H - 1), x0 = fx | 0, y0 = fy | 0, x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1), a = fx - x0, b = fy - y0, i = y * w + x, q = wt[i];
    for (let k = 0; k < 3; k++) { const v = lerp(lerp(f[(y0 * W + x0) * 3 + k], f[(y0 * W + x1) * 3 + k], a), lerp(f[(y1 * W + x0) * 3 + k], f[(y1 * W + x1) * 3 + k], a), b); o[i * 3 + k] = src[i * 3 + k] * q + v * (1 - q); }
  }
  return o;
}
function boxBlur(a, w, h, r) {
  const pass = (s, w, h, step, line) => { const o = new Float32Array(s.length); for (let y = 0; y < h; y++) { let sum = 0; const at = (x) => s[y * line + clamp(x, 0, w - 1) * step]; for (let x = -r; x <= r; x++) sum += at(x); for (let x = 0; x < w; x++) { o[y * line + x * step] = sum / (2 * r + 1); sum += at(x + r + 1) - at(x - r); } } return o; };
  return pass(pass(a, w, h, 1, w), h, w, w, 1);
}
function dilate(a, w, h, r) {
  const pass = (s, w, h, step, line) => { const o = new Float32Array(s.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let m = 0; for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) m = Math.max(m, s[y * line + k * step]); o[y * line + x * step] = m; } return o; };
  return pass(pass(a, w, h, 1, w), h, w, w, 1);
}

const N = 400;      // working size for the fill; it is smooth, so it scales up cleanly
export async function prepare(it) {
  const P = it.rec.P, src = it.canvas, cheek = Math.hypot(P[454][0] - P[234][0], P[454][1] - P[234][1]);
  const size = cheek * 3.1, cx = (P[10][0] + P[152][0]) / 2, cy = (P[10][1] * 1.25 + P[152][1] * .75) / 2, x0 = cx - size / 2, y0 = cy - size / 2;
  const crop = make(N, N), g = crop.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#777'; g.fillRect(0, 0, N, N); g.imageSmoothingQuality = 'high'; g.drawImage(src, x0, y0, size, size, 0, 0, N, N);
  const m = await hairMask(crop), s = N / size;
  const conf = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) conf[y * N + x] = m.data[Math.min(m.h - 1, (y * m.h / N) | 0) * m.w + Math.min(m.w - 1, (x * m.w / N) | 0)];
  const at = (x, y) => { const a = Math.round((x - x0) * s), b = Math.round((y - y0) * s); return a < 0 || b < 0 || a >= N || b >= N ? 0 : conf[b * N + a]; };
  const head = headModel(it, { at });

  const shape = (draw, blur = 0) => { const c = make(N, N), q = c.getContext('2d', { willReadFrequently: true }); q.fillStyle = q.strokeStyle = '#fff'; draw(q); const d = q.getImageData(0, 0, N, N).data, o = new Float32Array(N * N); for (let i = 0; i < o.length; i++) o[i] = d[i * 4 + 3] / 255; return blur ? boxBlur(o, N, N, blur) : o; };
  const L = (p) => [(p[0] - x0) * s, (p[1] - y0) * s];
  const poly = (q, pts) => { q.beginPath(); pts.forEach((p, i) => i ? q.lineTo(...p) : q.moveTo(...p)); q.closePath(); q.fill(); };
  const ids = (list) => list.map((i) => L(P[i]));
  const oval = shape((q) => poly(q, ids(OVAL)));
  const skull = shape((q) => { poly(q, ids(OVAL)); q.lineWidth = cheek * s * .06; for (let a = -21; a <= 90; a += 3) { const ring = [], A = a * Math.PI / 180; for (let b = 0; b <= 360; b += 12) { const B = b * Math.PI / 180, u = [Math.cos(A) * Math.sin(B), Math.sin(A), Math.cos(A) * Math.cos(B)]; ring.push(L(head.toImg(head.surface(u, 0)))); } poly(q, ring); } }, 1);
  const keep = shape((q) => {                         // brows, eyes and the lower face are never painted over (this also protects beards)
    q.lineWidth = 1; [BROW_R, BROW_L, ...EYES].forEach((l) => { poly(q, ids(l)); q.stroke(); });
    const low = OVAL.filter((i) => head.F[i][1] < -.12).map((i) => L(P[i])); if (low.length > 2) poly(q, low);
  }, 2);
  const feats = shape((q) => { q.lineWidth = cheek * s * .05; [BROW_R, BROW_L, ...EYES, MOUTH].forEach((l) => { poly(q, ids(l)); q.stroke(); }); });

  const px = g.getImageData(0, 0, N, N).data, rgb = new Float32Array(N * N * 3);
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = px[i * 4 + k];
  const r = Math.round(cheek * s * .035);
  const grown = dilate(conf.map((c) => smooth(.12, .5, c)), N, N, r), brows = shape((q) => poly(q, ids([54, 103, 67, 109, 10, 338, 297, 332, 284, 251, 300, 293, 334, 296, 336, 107, 66, 105, 63, 70, 21])));
  let over = 0, area = 1; for (let i = 0; i < N * N; i++) if (brows[i] > .5) { area++; if (conf[i] > .5) over++; }
  if (over / area > .12) for (let i = 0; i < N * N; i++) if (brows[i] > .5) grown[i] = 1;      // a fringe: clear the whole forehead so no wisps are left
  const erase = boxBlur(grown, N, N, Math.max(1, r >> 1));
  const inPhoto = (i) => { const X = (i % N) / s + x0, Y = ((i / N) | 0) / s + y0; return X >= 1 && Y >= 1 && X < src.width - 1 && Y < src.height - 1; };
  const ears = shape((q) => { for (const x of [-.58, .58]) { const c = L(head.toImg([x, -.08, head.C[2] + .1])); q.beginPath(); q.arc(c[0], c[1], cheek * s * .24, 0, 7); q.fill(); } });
  const wideOval = dilate(oval, N, N, r), bgW = new Float32Array(N * N), skW = new Float32Array(N * N);
  let skinN = 0;
  for (let i = 0; i < N * N; i++) {
    if (!inPhoto(i) || grown[i] > .02) continue;
    if (oval[i] > .9 && feats[i] < .1) { skW[i] = 1; skinN++; } else if (wideOval[i] < .05 && skull[i] < .3 && !ears[i]) bgW[i] = 1;
  }
  const bg = pushPull(rgb, bgW, N, N), skin = skinN > 60 ? pushPull(rgb, skW, N, N) : bg;

  // the photo at a size where single strands look right, with the hair painted out
  const S = clamp(520 / cheek, 1, 3), out = make(src.width * S, src.height * S), og = out.getContext('2d');
  og.imageSmoothingQuality = 'high'; og.drawImage(src, 0, 0, out.width, out.height);
  const rnd = random(7), pd = new ImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const a = erase[i] * (1 - keep[i]), sk = skull[i], n = (rnd() - .5) * 5;
    for (let k = 0; k < 3; k++) pd.data[i * 4 + k] = lerp(bg[i * 3 + k], skin[i * 3 + k], sk) + n;
    pd.data[i * 4 + 3] = a * 255;
  }
  const pc = make(N, N); pc.getContext('2d').putImageData(pd, 0, 0);
  og.drawImage(pc, x0 * S, y0 * S, size * S, size * S);

  // colour of the real hair, and how bright the photo is
  const hairPx = [], skinL = [];
  for (let i = 0; i < N * N; i++) { const l = .2126 * px[i * 4] + .7152 * px[i * 4 + 1] + .0722 * px[i * 4 + 2]; if (conf[i] > .85 && inPhoto(i) && oval[i] < .5) hairPx.push([l, i]); if (skW[i]) skinL.push(l); }
  hairPx.sort((a, b) => a[0] - b[0]); skinL.sort((a, b) => a - b);
  let own = null;
  if (hairPx.length > 300) { const mid = hairPx.slice(hairPx.length * .3 | 0, hairPx.length * .8 | 0); own = [0, 1, 2].map((k) => mid.reduce((t, [, i]) => t + px[i * 4 + k], 0) / mid.length); }
  const skinLum = skinL.length ? skinL[skinL.length >> 1] : 150;
  const half = (sign) => { let t = 0, n = 1; for (let i = 0; i < N * N; i++) if (skW[i] && ((i % N) - L(P[1])[0]) * sign > cheek * s * .12) { t += px[i * 4 + 1]; n++; } return t / n; };
  const lr = clamp((half(1) - half(-1)) / skinLum * 1.6, -.7, .7);   // which side the light comes from
  const mouthY = L(P[13])[1]; let low = 0; for (let i = 0; i < N * N; i++) if (conf[i] > .5 && ((i / N) | 0) > mouthY && !oval[i]) low++;
  return { it, long: low > (cheek * s) ** 2 * .05, head, plate: out, S, own, skinLum, light: norm([lr, .85, .55]) };
}

// ================= growing the strands =================
const K = 16;
const WAVE = { straight: [.004, 2, 1, 1], '': [.009, 3, 1, 1.05], wavy: [.02, 4.5, .96, 1.2], curly: [.042, 8.5, .82, 1.55], coily: [.036, 15, .62, 1.75] };
function grow(head, style, texture, length, thin = 1) {
  const rnd = random(21), [amp, freq, shrink, puff] = WAVE[texture] || WAVE[''], st = STYLES[style], verts = [], idx = [];
  const guides = st.buzz ? 5200 : st.guides || 1100, kids = st.buzz ? 3 : Math.max(3, Math.round(30000 / guides / thin)), FL = 10, data = new Float32Array(guides * kids * K * 2 * FL); let v = 0, o = 0;
  const gauss = () => (rnd() + rnd() + rnd() - 1.5) * .82;
  for (let gi = 0, tries = 0; gi < guides && tries < guides * 60; tries++) {
    const u = norm([gauss(), gauss() + .25, gauss() + .12]);
    if (u[2] < (st.long ? -.75 : -.6)) continue;
    const root = head.surface(u), ly = head.lineY(u), above = root[1] - ly;
    if (above < rnd() * .012) continue;
    if (gi % 3 === 0 && !st.buzz && (above > .035 || topness(u) < .4)) continue;      // extra roots right at the front hairline
    const nrm = head.normal(root), top = topness(u), front = smooth(-.25, .62, u[2]) * top;
    const a = st.at(u, top, front); if (!a) continue;
    // faded sides: hair gets shorter toward the ear
    const fade = st.fade * (1 - smooth(.1, .75, top)), scale = (texture && !st.buzz ? shrink : 1) * (st.buzz ? 1 : length);
    if (rnd() < smooth(.3, .66, fade)) { if (rnd() < .5) gi++; continue; }      // clipped short: the scalp layer shows it as stubble
    gi++;
    const len = a.len * scale * lerp(1, .22, smooth(0, .7, fade)) * lerp(.86, 1.12, rnd()) * lerp(.55, 1, smooth(0, .07, above)), step = len / (K - 1);
    const flow = (a, b, c) => Math.sin(u[0] * a + 1.7 * c) * Math.cos(u[2] * b + c) * 1.1 + gauss() * .45, jit = [flow(9, 8, 1) * st.messy, flow(8, 9, 2) * st.messy * .7, flow(10, 7, 4) * st.messy], tangent = (q, n) => { const d = dot(q, n); return norm(q.map((x, k) => x - n[k] * d)); };
    const comb = [a.comb[0] + jit[0], a.comb[1] + jit[1], a.comb[2] + jit[2]], gap = a.gap * puff * lerp(.25, 1.25, rnd()) * lerp(.4, 1, smooth(0, .12, above));
    const path = []; let p = root.slice(), dir = norm(tangent(comb, nrm).map((x, k) => x + nrm[k] * a.lift * puff));
    const ph = rnd() * 6.283, ph2 = rnd() * 6.283, wv = amp * lerp(.7, 1.3, rnd());
    for (let k = 0; k < K; k++) {
      path.push(p.slice()); const t = k / (K - 1), n = head.normal(p);
      const want = tangent(comb, n), sink = a.fall * smooth(.05, .8, t) * 1.5 * (1 + 2.2 * n[0] * n[0]);
      const w = [want[0] * (1 - .35 * t) + n[0] * a.lift * (1 - t) ** 2, want[1] * (1 - .35 * t) + n[1] * a.lift * (1 - t) ** 2 - sink, want[2] * (1 - .35 * t) + n[2] * a.lift * (1 - t) ** 2];
      dir = norm(dir.map((x, q) => x * .62 + w[q] * .38));
      p = head.push(p.map((x, q) => x + dir[q] * step), gap * smooth(0, .25, t));
    }
    if (!st.buzz) path.forEach((q, k) => { const t = k / (K - 1), e = wv * smooth(0, .35, t), f = Math.min(freq * len * 1.6, 4.2) * 6.283 * t + ph; q[0] += Math.sin(f) * e; q[1] += Math.sin(f * .9 + ph2) * e * .6; q[2] += Math.cos(f) * e; });
    const spread = st.buzz ? .012 : .034, side = norm([nrm[1], -nrm[0], .001]), fwd = norm([side[1] * nrm[2] - side[2] * nrm[1], side[2] * nrm[0] - side[0] * nrm[2], side[0] * nrm[1] - side[1] * nrm[0]]), tone = gauss() * .5;
    for (let c = 0; c < kids; c++) {
      const r = Math.sqrt(rnd()) * spread, an = rnd() * 6.283, ox = Math.cos(an) * r, oy = Math.sin(an) * r, off = [0, 1, 2].map((k) => side[k] * ox + fwd[k] * oy);
      const cut = lerp(.72, 1, rnd()), stray = rnd() < .06 ? 2.6 : 1, noise = tone + gauss() * .7, dx = gauss() * .012 * stray, dy = gauss() * .012 * stray, dz = gauss() * .012 * stray, wd = lerp(.75, 1.25, rnd());
      let prev = null; const pts = [];
      for (let k = 0; k < K; k++) {
        const t = k / (K - 1), f = t * cut * (K - 1), i = Math.min(K - 2, f | 0), q = f - i, pull = 1 - st.clump * smooth(.1, 1, t);
        pts.push([0, 1, 2].map((m) => lerp(path[i][m], path[i + 1][m], q) + off[m] * pull + [dx, dy, dz][m] * t * 1.4));
      }
      for (let k = 0; k < K; k++) {
        const q = pts[k], n = pts[Math.min(K - 1, k + 1)], b = pts[Math.max(0, k - 1)], T = norm([n[0] - b[0], n[1] - b[1], n[2] - b[2]]), t = k / (K - 1);
        for (const sd of [-1, 1]) { data[o++] = q[0]; data[o++] = q[1]; data[o++] = q[2]; data[o++] = T[0]; data[o++] = T[1]; data[o++] = T[2]; data[o++] = sd * wd; data[o++] = t; data[o++] = noise; data[o++] = smooth(-.1, .5, q[1] - head.C[1]) + (len < .1 || above < .03 ? 2 : 0); }
        if (k) { const e = v + k * 2; idx.push(e - 2, e - 1, e, e - 1, e + 1, e); }
      }
      v += K * 2;
    }
  }
  return { data: data.subarray(0, o), idx: new Uint32Array(idx) };
}
// Scalp layer: colour under the strands, fading out toward the hairline and down faded sides.
function scalp(head, style) {
  const st = STYLES[style], A = 90, B = 44, data = [], idx = [];
  for (let j = 0; j <= B; j++) for (let i = 0; i <= A; i++) {
    const a = i / A * 6.2832, e = lerp(-.62, 1.5707, j / B), u = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)], p = head.surface(u, .004), above = p[1] - head.lineY(u);
    const fade = st.fade * (1 - smooth(.05, .7, topness(u))), n = head.normal(p);
    let al = smooth(-.005, st.buzz ? .05 : lerp(.13, .035, topness(u)), above) * (st.buzz ? .8 : .94) * (1 - fade * .6);
    if (st.fade > .4) al *= lerp(smooth(-.02, .24, above), 1, topness(u));
    if (st.part !== undefined && !st.buzz) al *= 1 - .5 * Math.exp(-(((u[0] - st.part) / .02) ** 2)) * smooth(.4, .7, u[1]);
    data.push(...p, ...n, al, u[0], u[1], u[2]);
    if (i < A && j < B) { const q = j * (A + 1) + i; idx.push(q, q + 1, q + A + 1, q + 1, q + A + 2, q + A + 1); }
  }
  return { data: new Float32Array(data), idx: new Uint32Array(idx) };
}

// ================= drawing (WebGL) =================
const VS = `#version 300 es
precision highp float; in vec3 p; in vec3 d; in vec4 e;
uniform vec3 O, X, Y, Z; uniform float W, px, mode; uniform vec4 box;
out vec3 vd; out vec4 ve; out vec3 vp;
void main(){
  vec3 q = O + W*(p.x*X + p.y*Y + p.z*Z); vec2 c = (q.xy - box.xy)/box.zw*2.-1.;
  if(mode > 1.5){ vec3 t = d.x*X + d.y*Y + d.z*Z; vec2 n = vec2(-t.y, t.x); n /= max(length(n), .15); float w = px*abs(e.x)*mix(1., .35, e.y*e.y); c += sign(e.x)*n*w/box.zw; }
  gl_Position = vec4(c.x, -c.y, clamp(q.z/(W*3.), -.99, .99), 1.); vd = d; ve = e; vp = p; }`;
const FS = `#version 300 es
precision highp float; in vec3 vd; in vec4 ve; in vec3 vp; uniform float mode, stubble; uniform vec3 col, L; out vec4 o;
float h(vec3 p){ p = fract(p*vec3(127.1,311.7,74.7)); p += dot(p, p.yzx+19.19); return fract((p.x+p.y)*p.z); }
void main(){
  if(mode < .5){ o = vec4(0); return; }
  if(mode < 1.5){ float n = h(floor(vp*190.)); float a = ve.x*mix(1., mix(.45, 1.15, n), max(stubble, 1. - ve.x)); vec3 N = normalize(vd); float li = .34 + .3*max(dot(N, L), 0.); o = vec4(col*li, 1.)*clamp(a, 0., 1.); return; }
  vec3 T = normalize(vd), V = vec3(0,0,1), H = normalize(L+V); float t = ve.y;
  float tl = dot(T,L), diff = sqrt(max(0., 1.-tl*tl));
  float th1 = dot(T,H) + .06 + ve.z*.05, th2 = dot(T,H) - .12 + ve.z*.08;
  float s1 = pow(max(0., 1.-th1*th1), 90.), s2 = pow(max(0., 1.-th2*th2), 24.);
  float sh = step(1.5, ve.w), ao = mix(mix(.36, .72, sh), 1., smoothstep(0., .55, t)) * mix(mix(.66, .8, sh), 1., ve.w - 2.*sh);
  vec3 c = col*(.30 + .72*diff)*(1. + ve.z*.36)*mix(vec3(1), vec3(1.05, 1., .93), clamp(.5 + ve.z*.6, 0., 1.));
  float lum = dot(col, vec3(.3,.6,.1));
  c += (col*.55 + .03)*s2*.55 + (col*.6 + vec3(.08))*s1*.4; c *= ao;
  float a = mix(.95, .25, smoothstep(.72, 1., t)); o = vec4(c, 1.)*a; }`;
let gl = null, prog, glc, U;
function context(w, h) {
  if (!gl || gl.isContextLost()) {
    glc = make(w, h); gl = glc.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('webgl');
    prog = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(q)); gl.attachShader(prog, q); }
    ['p', 'd', 'e'].forEach((n, i) => gl.bindAttribLocation(prog, i, n)); gl.linkProgram(prog); gl.useProgram(prog);
    U = Object.fromEntries(['O', 'X', 'Y', 'Z', 'W', 'px', 'mode', 'box', 'stubble', 'col', 'L'].map((n) => [n, gl.getUniformLocation(prog, n)]));
  }
  glc.width = w; glc.height = h; return gl;
}
function draw(mesh) {
  const v = gl.createBuffer(), i = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STREAM_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.idx, gl.STREAM_DRAW);
  [[3, 0], [3, 12], [4, 24]].forEach(([n, o], k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, n, gl.FLOAT, false, 40, o); });
  gl.drawElements(gl.TRIANGLES, mesh.idx.length, gl.UNSIGNED_INT, 0); gl.deleteBuffer(v); gl.deleteBuffer(i);
}

// opts: { style, color, texture, length }. Returns a finished canvas, S times the photo's size.
// thumb: a small, quicker version cropped to the head.
export function render(prep, { style, color = 'own', texture = '', length = 1, thumb = 0 }) {
  const { head, plate, S, light } = prep, st = STYLES[style], w = head.W;
  const c = head.toImg([head.C[0], head.C[1] - .05 - (st.long && !thumb ? .3 : 0), 0]), hw = w * (st.long ? 1.3 : 1.15), box = [c[0] - hw, c[1] - hw, hw * 2, hw * 2];
  const outPx = Math.round(box[2] * S), size = thumb ? 480 : Math.min(2600, outPx * 2), k = size / box[2];
  context(size, size); gl.viewport(0, 0, size, size); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform3f(U.O, ...head.O); gl.uniform3f(U.X, ...head.xa); gl.uniform3f(U.Y, ...head.ya); gl.uniform3f(U.Z, ...head.za); gl.uniform1f(U.W, w); gl.uniform4f(U.box, ...box);
  gl.uniform1f(U.px, (st.buzz ? .0032 : .0042) * w * (thumb ? 4.6 : 2)); gl.uniform1f(U.stubble, st.buzz ? 1 : 0); gl.uniform3f(U.L, ...light);
  const preset = COLORS[color][1], base = preset ? preset.map((q) => q * clamp(prep.skinLum / 165, .6, 1.2)) : (prep.own || [70, 50, 40]).map((q) => q * 1.18);
  if (st.buzz) base.forEach((q, i) => { base[i] = q * .8; });
  gl.uniform3f(U.col, ...base.map((q) => Math.min(1, q / 255)));
  // depth only: the face and skull hide whatever is behind them
  const face = new Float32Array(478 * 10); head.F.forEach((p, i) => { face[i * 10] = p[0]; face[i * 10 + 1] = p[1]; face[i * 10 + 2] = p[2] - .015; });
  gl.colorMask(false, false, false, false); gl.uniform1f(U.mode, 0); draw({ data: face, idx: new Uint32Array(FACES) });
  if (st.long) { const z = head.C[2] - .05, n = new Float32Array(40); [[-.36, -.55], [.36, -.55], [-.42, -2.4], [.42, -2.4]].forEach(([x, y], i) => n.set([x + head.C[0], y, z], i * 10)); draw({ data: n, idx: new Uint32Array([0, 1, 2, 1, 3, 2]) }); }   // neck
  gl.colorMask(true, true, true, true); gl.uniform1f(U.mode, 1); draw(scalp(head, style));
  gl.uniform1f(U.mode, 2); draw(grow(head, style, texture, length, thumb ? 4 : 1));

  if (thumb) {
    const o = make(thumb, thumb), q = o.getContext('2d'), v = w * 1.95, f = thumb / v, iw = plate.width / S, a = iw > v ? clamp(c[0] - v / 2, 0, iw - v) : (iw - v) / 2, b = c[1] - v * .4; q.imageSmoothingQuality = 'high';
    q.drawImage(plate, a * S, b * S, v * S, v * S, 0, 0, thumb, thumb); q.drawImage(glc, (box[0] - a) * f, (box[1] - b) * f, box[2] * f, box[3] * f); return o;
  }
  const out = make(plate.width, plate.height), g = out.getContext('2d'), X = box[0] * S, Y = box[1] * S, D = box[2] * S;
  g.imageSmoothingQuality = 'high'; g.drawImage(plate, 0, 0);
  // soft shadow the hair casts on the skin just below it
  const sm = make(110, 110), q = sm.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(glc, 0, 0, 110, 110); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#1c0d08'; q.fillRect(0, 0, 110, 110);
  g.save(); g.beginPath(); OVAL.forEach((i, n) => { const p = head.P[i]; n ? g.lineTo(p[0] * S, p[1] * S) : g.moveTo(p[0] * S, p[1] * S); }); g.clip(); g.globalAlpha = st.buzz ? .1 : .3; g.drawImage(sm, X, Y + w * S * .022, D, D); g.restore();
  g.drawImage(glc, X, Y, D, D);
  return out;
}

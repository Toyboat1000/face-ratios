import { FaceLandmarker, FilesetResolver } from './vendor/mediapipe/vision_bundle.mjs';
import { analyseFace, summarise, rate, scores, METRICS, IDX } from './analysis.js';
import { haircut, improvements } from './haircut.js';

const $ = (id) => document.getElementById(id);
const MAX_DIM = 1600;
const items = [];            // { id, name, canvas, imgData, landmarks, manualHair, rec }
let landmarker, nextId = 1, heroId = null, showLines = true, picking = false, report = null;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const status = (msg, err = false) => { $('status').textContent = msg; $('status').classList.toggle('err', err); };
const show = (view) => ['landing', 'scan', 'report'].forEach((v) => $(v).hidden = v !== view);

// ================= model =================
async function loadModel() {
  const base = new URL('./vendor/mediapipe/', import.meta.url).href;
  const fileset = await FilesetResolver.forVisionTasks(base + 'wasm');
  const make = (delegate) => FaceLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate }, runningMode: 'IMAGE', numFaces: 1,
  });
  try { landmarker = await make('GPU'); } catch { landmarker = await make('CPU'); }
  status('Ready. Your photos stay on this device.');
}

// ================= input =================
function toCanvas(src, w, h) {
  const s = Math.min(1, MAX_DIM / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, c.width, c.height);
  return c;
}
function addCanvas(canvas, name) {
  const res = landmarker.detect(canvas);
  if (!res.faceLandmarks?.length) return false;
  const imgData = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  const it = { id: nextId++, name, canvas, imgData, landmarks: res.faceLandmarks[0], manualHair: null };
  it.rec = analyseFace(it.landmarks, canvas.width, canvas.height, imgData, null);
  items.push(it);
  return true;
}
async function addImageFile(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const ok = addCanvas(toCanvas(bmp, bmp.width, bmp.height), file.name);
  bmp.close();
  return ok;
}
async function addVideoFile(file, frames = 8) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(file);
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('unreadable video')); });
  let n = 0;
  for (let i = 0; i < frames; i++) {
    v.currentTime = (v.duration || 1) * (i + 0.5) / frames;
    await new Promise((r) => { v.onseeked = r; });
    if (addCanvas(toCanvas(v, v.videoWidth, v.videoHeight), `${file.name} #${i + 1}`)) n++;
  }
  URL.revokeObjectURL(v.src);
  return n > 0;
}

async function handleFiles(files) {
  if (!landmarker) return status('Still loading the face model…');
  const before = items.length, list = [...files];
  for (let i = 0; i < list.length; i++) {
    status(`Reading ${i + 1}/${list.length}…`);
    try {
      const f = list[i];
      const ok = f.type.startsWith('video/') ? await addVideoFile(f) : f.type.startsWith('image/') ? await addImageFile(f) : false;
      if (!ok) status(`No face found in ${f.name}.`, true);
    } catch (e) { status(`Couldn't read ${list[i].name}: ${e.message}`, true); }
  }
  if (items.length > before) startScan();
}

// webcam
let stream = null;
$('camBtn').onclick = async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } } });
    $('video').srcObject = stream; await $('video').play();
    $('cam').hidden = false; $('camBtn').hidden = true;
  } catch (e) { status('Camera unavailable: ' + e.message, true); }
};
function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; $('cam').hidden = true; $('camBtn').hidden = false; }
$('camStop').onclick = stopCam;
$('snapBtn').onclick = async () => {
  const v = $('video'); $('snapBtn').disabled = true;
  const before = items.length;
  for (let i = 0; i < 5; i++) {
    $('snapBtn').textContent = `Hold still… ${5 - i}`;
    await new Promise((r) => setTimeout(r, 450));
    addCanvas(toCanvas(v, v.videoWidth, v.videoHeight), `Webcam ${i + 1}`);   // raw (un-mirrored) pixels
  }
  $('snapBtn').disabled = false; $('snapBtn').textContent = 'Capture'; stopCam();
  if (items.length > before) startScan(); else status('No face found. Try more light and face the camera.', true);
};

const drop = $('drop');
drop.onclick = () => $('file').click();
drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file').click(); } };
$('file').onchange = (e) => { handleFiles(e.target.files); e.target.value = ''; };
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); handleFiles(e.dataTransfer.files); };
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });

// ================= geometry for drawing =================
const hero = () => items.find((i) => i.id === heroId);
function pickHero() {
  const ok = items.filter((i) => i.rec.status === 'ok');
  const best = (ok.length ? ok : items).reduce((a, b) => ((b.rec.weight || 0) > (a.rec.weight || 0) ? b : a));
  heroId = best.id;
}
function cropFor(it) {
  const P = it.rec.P, xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const fw = x1 - x0, fh = y1 - y0, cx = (x0 + x1) / 2;
  let h = fh * 1.75, w = Math.max(fw * 1.7, h * 0.8);
  let top = y0 - fh * 0.5, left = cx - w / 2;
  left = Math.max(0, Math.min(left, it.canvas.width - w)); top = Math.max(0, Math.min(top, it.canvas.height - h));
  w = Math.min(w, it.canvas.width); h = Math.min(h, it.canvas.height);
  return { x: left, y: top, w, h };
}
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10];
const BROWS = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 46, 53, 52, 65, 55, 285, 295, 282, 283, 276];

function setupCanvas(cv, it) {
  const crop = cropFor(it);
  const cssW = cv.parentElement.clientWidth || 440;
  const k = cssW / crop.w, cssH = crop.h * k, dpr = devicePixelRatio || 1;
  cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
  cv.style.height = cssH + 'px';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const T = (p) => [(p[0] - crop.x) * k, (p[1] - crop.y) * k];
  return { g, crop, k, W: cssW, H: cssH, T, P: it.rec.P.map(T) };
}

// draw overlay at animation time t (seconds). t = Infinity -> final static state
function drawFrame(cv, it, ctx, t, lines = true) {
  const { g, crop, W, H, P, T } = ctx;
  g.clearRect(0, 0, W, H);
  g.drawImage(it.canvas, crop.x, crop.y, crop.w, crop.h, 0, 0, W, H);
  const dim = t < 5 ? 0.35 : 0.25;
  g.fillStyle = `rgba(0,0,0,${lines ? dim : 0})`; g.fillRect(0, 0, W, H);
  if (!lines) return;
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const prog = (start, dur) => ease((t - start) / dur);
  const AC = '92,225,255';

  // 1. scan line + landmark points revealed as it passes
  const scanP = Math.min(1, t / 1.4), scanY = scanP * H;
  g.fillStyle = `rgba(${AC},0.75)`;
  for (const p of P) if (p[1] < scanY) g.fillRect(p[0] - 0.7, p[1] - 0.7, 1.4, 1.4);
  if (t < 1.6) {
    const grd = g.createLinearGradient(0, scanY - 60, 0, scanY);
    grd.addColorStop(0, `rgba(${AC},0)`); grd.addColorStop(1, `rgba(${AC},0.28)`);
    g.fillStyle = grd; g.fillRect(0, scanY - 60, W, 60);
    g.fillStyle = `rgba(${AC},0.95)`; g.fillRect(0, scanY - 1, W, 2);
  }
  if (it.rec.status !== 'ok') return;

  const seg = (a, b, p, color, w = 1.5, dash) => {
    if (p <= 0) return;
    g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash || []);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p); g.stroke(); g.setLineDash([]);
  };
  const tick = (a, b, p, color) => { // width line with end caps
    seg(a, b, p, color, 1.6);
    if (p < 1) return;
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), nx = -dy / L * 5, ny = dx / L * 5;
    for (const q of [a, b]) seg([q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny], 1, color, 1.6);
  };
  const label = (x, y, text, p, color = '#eef1f4', align = 'left') => {
    if (p < 0.6) return;
    g.globalAlpha = Math.min(1, (p - 0.6) / 0.4);
    g.font = '600 11px ui-monospace, Consolas, monospace';
    const w = g.measureText(text).width + 10;
    const bx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    g.fillStyle = 'rgba(6,7,8,0.82)'; g.beginPath(); g.roundRect(bx, y - 9, w, 18, 4); g.fill();
    g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(text, bx + 5, y + 0.5);
    g.globalAlpha = 1;
  };

  // 2. face contour
  const op = prog(1.2, 0.8);
  if (op > 0) {
    const n = Math.floor((OVAL.length - 1) * op);
    g.strokeStyle = `rgba(${AC},0.8)`; g.lineWidth = 1.4; g.beginPath();
    g.moveTo(...P[OVAL[0]]); for (let i = 1; i <= n; i++) g.lineTo(...P[OVAL[i]]); g.stroke();
  }

  // 3. thirds (lines perpendicular to the face axis)
  const m = it.rec.metrics;
  const top = P[IDX.FOREHEAD_TOP], chin = P[IDX.MENTON];
  const ax = [chin[0] - top[0], chin[1] - top[1]], AL = Math.hypot(...ax), u = [ax[0] / AL, ax[1] / AL], perp = [-u[1], u[0]];
  const cheekW = Math.hypot(P[IDX.CHEEK_L][0] - P[IDX.CHEEK_R][0], P[IDX.CHEEK_L][1] - P[IDX.CHEEK_R][1]);
  const mid = [(P[IDX.CHEEK_R][0] + P[IDX.CHEEK_L][0]) / 2, (P[IDX.CHEEK_R][1] + P[IDX.CHEEK_L][1]) / 2];
  const onAxis = (p) => { const s = (p[0] - mid[0]) * u[0] + (p[1] - mid[1]) * u[1]; return [mid[0] + u[0] * s, mid[1] + u[1] * s]; };
  const half = cheekW * 0.72;
  const brow = BROWS.reduce((a, i) => [a[0] + P[i][0] / BROWS.length, a[1] + P[i][1] / BROWS.length], [0, 0]);
  const levels = [it.rec.hairline ? T(it.rec.hairline) : null, brow, P[IDX.SUBNASALE], chin].map((q) => q && onAxis(q));
  const YEL = '#ffd166';
  levels.forEach((c, i) => {
    if (!c) return;
    const p = prog(2.0 + i * 0.22, 0.4);
    const a = [c[0] - perp[0] * half, c[1] - perp[1] * half], b = [c[0] + perp[0] * half, c[1] + perp[1] * half];
    const mm = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    seg(mm, a, p, YEL, 1.4, [5, 4]); seg(mm, b, p, YEL, 1.4, [5, 4]);
  });
  const thirdVals = [m.upper_third_pct, m.middle_third_pct, m.lower_third_pct];
  const thirdNames = ['UPPER', 'MID', 'LOWER'];
  for (let i = 0; i < 3; i++) {
    const a = levels[i], b = levels[i + 1];
    if (!a || !b || thirdVals[i] === undefined) continue;
    const c = [(a[0] + b[0]) / 2 + perp[0] * half, (a[1] + b[1]) / 2 + perp[1] * half];
    label(Math.max(4, c[0]), c[1], `${thirdNames[i]} ${thirdVals[i].toFixed(1)}%`, prog(2.9, 0.4), YEL, 'left');
  }

  // 4. eyes: canthal lines + horizontal reference
  const pe = prog(3.1, 0.5);
  for (const [inn, out] of [[IDX.R_IN, IDX.R_OUT], [IDX.L_IN, IDX.L_OUT]]) {
    const A = P[inn], B = P[out];
    const ext = [A[0] + (B[0] - A[0]) * 1.35, A[1] + (B[1] - A[1]) * 1.35];
    seg(A, ext, pe, '#7ef0c9', 2);
    const hz = [A[0] + perp[0] * Math.sign((B[0] - A[0]) * perp[0] + (B[1] - A[1]) * perp[1]) * Math.hypot(B[0] - A[0], B[1] - A[1]) * 1.35,
      A[1] + perp[1] * Math.sign((B[0] - A[0]) * perp[0] + (B[1] - A[1]) * perp[1]) * Math.hypot(B[0] - A[0], B[1] - A[1]) * 1.35];
    seg(A, hz, pe, 'rgba(255,255,255,0.45)', 1, [3, 3]);
  }
  const eyeTop = Math.min(P[IDX.R_OUT][1], P[IDX.L_OUT][1]);
  label((P[IDX.R_IN][0] + P[IDX.L_IN][0]) / 2, eyeTop - cheekW * 0.16, `TILT ${m.canthal_tilt_deg >= 0 ? '+' : ''}${m.canthal_tilt_deg.toFixed(1)}°`, pe, '#7ef0c9', 'center');

  // 5. widths
  const RED = 'rgba(255,128,110,0.95)';
  tick(P[IDX.CHEEK_R], P[IDX.CHEEK_L], prog(3.6, 0.4), RED);
  tick(P[IDX.JAW_R], P[IDX.JAW_L], prog(3.85, 0.4), RED);
  tick(P[IDX.NOSE_R], P[IDX.NOSE_L], prog(4.05, 0.3), `rgba(${AC},0.95)`);
  tick(P[IDX.MOUTH_R], P[IDX.MOUTH_L], prog(4.2, 0.3), `rgba(${AC},0.95)`);
  if (m.cheek_width_mm) label(P[IDX.CHEEK_L][0] + 6, P[IDX.CHEEK_L][1], `${m.cheek_width_mm.toFixed(0)} mm`, prog(3.6, 0.4), RED);
  if (m.jaw_width_mm) label(P[IDX.JAW_L][0] + 6, P[IDX.JAW_L][1], `JAW ${m.jaw_width_mm.toFixed(0)} mm`, prog(3.85, 0.4), RED);
  // 6. midline
  seg(onAxis(top), onAxis(chin), prog(4.5, 0.5), 'rgba(255,255,255,0.35)', 1, [2, 4]);
  if (it.rec.hairline) {
    const h = T(it.rec.hairline), ph = prog(2.0, 0.4);
    if (ph > 0) { g.strokeStyle = '#ff6ad5'; g.lineWidth = 2; g.beginPath(); g.arc(h[0], h[1], 5 * ph, 0, 7); g.stroke(); }
  }
}

// ================= scan sequence =================
const STEPS = [
  [0, 'Detecting face'], [0.35, 'Mapping 478 landmarks', () => '478 pts'], [1.2, 'Tracing face contour'],
  [2.0, 'Measuring facial thirds', (m) => m.upper_third_pct !== undefined ? `${m.upper_third_pct.toFixed(0)}/${m.middle_third_pct.toFixed(0)}/${m.lower_third_pct.toFixed(0)}` : ''],
  [3.1, 'Reading canthal tilt', (m) => `${m.canthal_tilt_deg >= 0 ? '+' : ''}${m.canthal_tilt_deg.toFixed(1)}°`],
  [3.6, 'Measuring widths & ratios', (m) => `FWHR ${m.fwhr.toFixed(2)}`],
  [4.5, 'Checking symmetry', (m) => `${m.asymmetry_pct.toFixed(1)}%`],
  [5.0, 'Building your report'],
];
const DURATION = 5.6;
let anim = null;

function startScan() {
  pickHero();
  const it = hero();
  show('scan'); scrollTo(0, 0);
  const cv = $('scanCanvas');
  const ctx = setupCanvas(cv, it);
  const tk = $('ticker'); tk.replaceChildren();
  const lis = STEPS.map(([, txt]) => { const li = document.createElement('li'); li.textContent = txt; tk.append(li); return li; });
  $('scanTitle').textContent = `Analysing ${items.filter((i) => i.rec.status === 'ok').length || 1} image${items.length > 1 ? 's' : ''}`;
  const m = it.rec.metrics || {};
  const t0 = performance.now();
  cancelAnimationFrame(anim);
  const frame = (now) => {
    const t = reduceMotion ? DURATION : (now - t0) / 1000;
    drawFrame(cv, it, ctx, t);
    STEPS.forEach(([st, , fn], i) => {
      const next = STEPS[i + 1]?.[0] ?? DURATION;
      const li = lis[i];
      li.className = t >= next ? 'done' : t >= st ? 'active' : '';
      if (t >= next && fn && it.rec.status === 'ok' && !li.querySelector('.val')) {
        const v = document.createElement('span'); v.className = 'val'; v.textContent = fn(m); li.append(v);
      }
    });
    $('progressBar').style.width = Math.min(100, t / DURATION * 100) + '%';
    if (t < DURATION) anim = requestAnimationFrame(frame); else finish();
  };
  $('skipBtn').onclick = () => { cancelAnimationFrame(anim); finish(); };
  anim = requestAnimationFrame(frame);
}
function finish() { show('report'); scrollTo(0, 0); renderReport(true); }

// ================= report =================
const fmt = (k, v) => {
  const d = METRICS[k];
  if (!d) return v.toFixed(2);
  if (d.unit === '%' || d.unit === '°') return (k === 'canthal_tilt_deg' && v > 0 ? '+' : '') + v.toFixed(1) + d.unit;
  if (d.unit === ' mm') return v.toFixed(0) + ' mm';
  return v.toFixed(2);
};
const tierColor = (s) => s >= 80 ? 'var(--ideal)' : s >= 55 ? 'var(--near)' : 'var(--off)';

function countUp(el, to, f, dur = 1300) {
  if (reduceMotion) { el.textContent = f(to); return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = f(to * e);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const io = new IntersectionObserver((es) => es.forEach((e) => {
  if (!e.isIntersecting) return;
  e.target.classList.add('in'); e.target._reveal?.(); io.unobserve(e.target);
}), { threshold: 0.15 });

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

function drawReportPhoto() {
  const it = hero(); if (!it) return;
  const cv = $('reportCanvas');
  drawFrame(cv, it, setupCanvas(cv, it), Infinity, showLines);
  cv.classList.toggle('picking', picking);
}

function renderThumbs() {
  const box = $('thumbs'); box.replaceChildren();
  for (const it of items) {
    const b = el('button', 'thumb' + (it.id === heroId ? ' sel' : '') + (it.rec.status !== 'ok' ? ' skip' : ''));
    b.title = it.rec.status === 'ok' ? it.name : `${it.name}: ${it.rec.status}`;
    const c = document.createElement('canvas'); const cr = cropFor(it);
    c.width = 116; c.height = 116; const s = Math.max(cr.w, cr.h);
    c.getContext('2d').drawImage(it.canvas, cr.x + cr.w / 2 - s / 2, cr.y + cr.h / 2 - s / 2, s, s, 0, 0, 116, 116);
    const x = el('span', 'x', '×'); x.title = 'Remove';
    x.onclick = (e) => {
      e.stopPropagation(); items.splice(items.indexOf(it), 1);
      if (!items.length) return reset();
      if (it.id === heroId) pickHero();
      renderReport(false);
    };
    b.onclick = () => { heroId = it.id; picking = false; renderReport(false); };
    b.append(c, x); box.append(b);
  }
}

function renderReport(animate) {
  const ok = items.filter((i) => i.rec.status === 'ok');
  drawReportPhoto(); renderThumbs();
  $('hairHint').hidden = !picking; $('hairBtn').classList.toggle('on', picking);
  if (!ok.length) {
    $('shapeName').textContent = 'No usable photo';
    $('shapeWhy').textContent = 'Every photo was turned too far. Add a straight-on photo.';
    ['catBars', 'keyStats', 'thirds', 'metrics', 'haircut', 'grooming'].forEach((id) => $(id).replaceChildren());
    $('scoreNum').textContent = '–'; return;
  }
  const S = summarise(items.map((i) => i.rec));
  const v = Object.fromEntries(Object.entries(S).map(([k, o]) => [k, o.value]));
  const sc = scores(v);
  const opts = { texture: $('texture').value, headBack: $('headBack').value, glasses: $('glasses').checked };
  const hc = haircut(v, opts);
  const tips = improvements(v, opts, hc.shape.name);
  report = { summary: S, score: sc, faceShape: hc.shape.name, haircut: hc, grooming: tips, options: opts };

  // score ring
  const ring = $('ringFg'), C = 326.7;
  ring.style.stroke = tierColor(sc.overall);
  if (animate) { ring.style.strokeDashoffset = C; requestAnimationFrame(() => requestAnimationFrame(() => ring.style.strokeDashoffset = C * (1 - sc.overall / 100))); countUp($('scoreNum'), sc.overall, (x) => Math.round(x)); }
  else { ring.style.strokeDashoffset = C * (1 - sc.overall / 100); $('scoreNum').textContent = Math.round(sc.overall); }
  $('shapeName').textContent = hc.shape.name;
  $('shapeWhy').textContent = hc.shape.why;

  // category bars
  $('catBars').replaceChildren(...Object.entries(sc.cats).map(([c, s]) => {
    const row = el('div', 'cat'); const tr = el('div', 'track'); const f = el('div', 'fill');
    f.style.background = tierColor(s); tr.append(f);
    const num = el('span', 'num', animate ? '0' : Math.round(s));
    row.append(el('span', '', c), tr, num);
    requestAnimationFrame(() => requestAnimationFrame(() => f.style.width = s + '%'));
    if (animate) countUp(num, s, (x) => Math.round(x));
    return row;
  }));

  // key stats
  const ks = [
    ['Canthal tilt', 'canthal_tilt_deg', v.canthal_tilt_deg >= 0 ? 'Positive' : 'Negative'],
    ['Eye spacing', 'intercanthal_to_eye', rate('intercanthal_to_eye', v.intercanthal_to_eye)?.text],
    ['FWHR', 'fwhr', rate('fwhr', v.fwhr)?.text],
    ['Pupil distance', 'ipd_mm', 'estimated'],
  ].filter(([, k]) => v[k] !== undefined);
  $('keyStats').replaceChildren(...ks.map(([k, key, sub]) => {
    const d = el('div', 'ks'); const vv = el('div', 'v');
    const r = rate(key, v[key]);
    const s = el('div', 's', sub || ''); s.style.color = r ? `var(--${r.tier})` : 'var(--mu)';
    d.append(el('div', 'k', k), vv, s);
    if (animate) countUp(vv, v[key], (x) => fmt(key, x)); else vv.textContent = fmt(key, v[key]);
    return d;
  }));

  renderThirds(v);
  renderMetrics(S);
  renderImprove(hc, tips);
}

function renderThirds(v) {
  const box = $('thirds'); box.replaceChildren();
  if (v.upper_third_pct === undefined) {
    const t = el('div', 't-text');
    t.append(el('h3', '', 'Hairline not found'), el('p', '', 'Click "Adjust hairline" and tap the centre of your hairline on the photo to measure the upper third.'));
    if (v.mid_to_lower !== undefined) t.append(el('p', '', `Middle ÷ lower third: ${v.mid_to_lower.toFixed(2)} (ideal ≈ 1.00).`));
    box.append(t); return;
  }
  const vals = [v.upper_third_pct, v.middle_third_pct, v.lower_third_pct];
  const stack = el('div', 't-stack');
  ['Upper', 'Middle', 'Lower'].forEach((n, i) => {
    const s = el('div', 't-seg s' + i); s.append(el('span', '', n), el('b', '', vals[i].toFixed(1) + '%'));
    stack.append(s);
    requestAnimationFrame(() => requestAnimationFrame(() => s.style.height = vals[i] + '%'));
  });
  [33.33, 66.67].forEach((p) => { const l = el('div', 't-ideal'); l.style.top = p + '%'; stack.append(l); });
  const t = el('div', 't-text');
  const big = vals.indexOf(Math.max(...vals)), small = vals.indexOf(Math.min(...vals));
  const names = ['upper (forehead)', 'middle (midface)', 'lower (jaw & chin)'];
  const spread = Math.max(...vals) - Math.min(...vals);
  t.append(el('h3', '', spread < 4 ? 'Well-balanced thirds' : `Your ${names[big].split(' ')[0]} third leads`),
    el('p', '', spread < 4 ? 'All three sections are within a few percent of the classical 33 / 33 / 33 split.'
      : `Your ${names[big]} third is the longest and your ${names[small]} third the shortest. The classical ideal is three equal thirds.`));
  const rows = el('div', 't-rows');
  vals.forEach((x, i) => { const r = el('div', 't-row'); r.append(el('span', '', names[i]), el('span', '', `${x.toFixed(1)}%  ·  ideal 33%`)); rows.append(r); });
  if (v.philtrum_to_chin !== undefined) { const r = el('div', 't-row'); r.append(el('span', '', 'Nose→mouth : mouth→chin'), el('span', '', `1 : ${(1 / v.philtrum_to_chin).toFixed(2)}  ·  ideal 1 : 2`)); rows.append(r); }
  t.append(rows);
  box.append(stack, t);
}

function renderMetrics(S) {
  const groups = {};
  for (const [k, d] of Object.entries(METRICS)) if (k in S && k !== 'canthal_tilt_right_deg') (groups[d.group] ||= []).push(k);
  const out = [];
  for (const [gname, keys] of Object.entries(groups)) {
    const h = el('div', 'group-title', gname.replace(' (lighting-dependent)', '').replace(' (estimated)', ''));
    if (/lighting|estimated/.test(gname)) h.append(el('span', 'est', 'estimate'));
    out.push(h);
    const grid = el('div', 'mgrid');
    for (const k of keys) grid.append(metricCard(k, S[k], S));
    out.push(grid);
  }
  $('metrics').replaceChildren(...out);
  document.querySelectorAll('.mc').forEach((c) => io.observe(c));
}

function metricCard(k, o, S) {
  const d = METRICS[k], r = rate(k, o.value);
  const c = el('div', 'mc');
  const pill = el('span', 'pill ' + (r ? r.tier : 'info'), r ? r.text : 'Measured');
  const val = el('div', 'mc-val', fmt(k, 0));
  const row = el('div', 'mc-top'); row.append(val, pill);
  c.append(el('div', 'mc-label', d.label), row);
  let mk;
  if (d.lo !== undefined) {
    const span = d.hi - d.lo, lo = d.lo - span * 1.5, hi = d.hi + span * 1.5;
    const pos = (x) => Math.min(100, Math.max(0, (x - lo) / (hi - lo) * 100));
    const gauge = el('div', 'gauge'); const band = el('div', 'band');
    band.style.left = pos(d.lo) + '%'; band.style.width = (pos(d.hi) - pos(d.lo)) + '%';
    mk = el('div', 'mk'); mk.style.background = r ? `var(--${r.tier})` : 'var(--tx)';
    gauge.append(band, mk);
    const gl = el('div', 'g-lbl'); gl.append(el('span', '', d.low ? '← ' + d.low.split(' (')[0] : ''), el('span', '', `${d.unscored ? 'typical' : 'ideal'} ${fmt(k, d.lo)}–${fmt(k, d.hi)}`));
    c.append(gauge, gl);
    mk._to = pos(o.value);
  }
  let info = d.info || '';
  if (k === 'canthal_tilt_deg' && S.canthal_tilt_right_deg) info = `Right ${fmt(k, S.canthal_tilt_right_deg.value)}, left ${fmt(k, S.canthal_tilt_left_deg.value)}. ` + info;
  if (o.n > 1) info += ` Range across photos ${fmt(k, o.min)} to ${fmt(k, o.max)}.`;
  if (info) c.append(el('p', 'mc-info', info.trim()));
  c._reveal = () => { countUp(val, o.value, (x) => fmt(k, x), 1100); if (mk) mk.style.left = mk._to + '%'; };
  return c;
}

function renderImprove(hc, tips) {
  const box = $('haircut'); box.replaceChildren();
  const head = el('div', 'hc-head'); const hl = el('div');
  hl.append(el('p', 'eyebrow', 'Haircut plan'), el('h3', '', `${hc.shape.name} face`), el('p', '', 'Built with the 4-step method: facial thirds, cheekbone width, jaw, then head shape.'));
  head.append(hl); box.append(head);
  const steps = el('div', 'hc-steps');
  hc.steps.forEach((s, i) => { const d = el('div', 'hc-step'); d.append(el('span', 'n', `STEP ${i + 1}`), el('b', '', s.t), el('p', '', s.d)); steps.append(d); });
  box.append(steps);
  if (hc.styles.length) {
    const st = el('div', 'styles'); st.append(el('span', 'lbl', 'Ask for'));
    hc.styles.forEach((x) => st.append(el('span', '', x))); box.append(st);
  }
  if (hc.extras.length) { const ul = el('ul', 'extras'); hc.extras.forEach((x) => ul.append(el('li', '', x))); box.append(ul); }
  $('grooming').replaceChildren(...tips.map((t) => { const d = el('div', 'tip'); d.append(el('span', 'area', t.area), el('b', '', t.title), el('p', '', t.body)); return d; }));
}

// ================= report controls =================
$('linesBtn').onclick = () => { showLines = !showLines; $('linesBtn').classList.toggle('on', showLines); drawReportPhoto(); };
$('hairBtn').onclick = () => { picking = !picking; $('hairHint').hidden = !picking; $('hairBtn').classList.toggle('on', picking); drawReportPhoto(); };
$('reportCanvas').onclick = (e) => {
  if (!picking) return;
  const it = hero(), cv = $('reportCanvas'), b = cv.getBoundingClientRect(), cr = cropFor(it);
  const k = cr.w / b.width;
  it.manualHair = [cr.x + (e.clientX - b.left) * k, cr.y + (e.clientY - b.top) * k];
  it.rec = analyseFace(it.landmarks, it.canvas.width, it.canvas.height, it.imgData, it.manualHair);
  picking = false; renderReport(false);
};
$('replayBtn').onclick = startScan;
$('addBtn').onclick = () => $('file').click();
['texture', 'headBack', 'glasses'].forEach((id) => $(id).onchange = () => renderReport(false));
addEventListener('resize', () => { if (!$('report').hidden) drawReportPhoto(); });
$('exportBtn').onclick = () => {
  if (!report) return;
  const perPhoto = items.map((i) => ({ name: i.name, status: i.rec.status, yaw: i.rec.yaw, pitch: i.rec.pitch, hairline: i.rec.hairSource, metrics: i.rec.metrics }));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...report, perPhoto }, null, 2)], { type: 'application/json' }));
  a.download = 'face-ratios.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function reset() { items.length = 0; heroId = null; picking = false; report = null; show('landing'); status('Ready. Your photos stay on this device.'); }
$('clearBtn').onclick = reset;

loadModel().catch((e) => status('Could not load the face model: ' + e.message, true));

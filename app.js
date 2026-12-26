import { load, onProgress, readFile, remeasure } from './engine.js';
import { summarise, rate, scores, METRICS, IDX } from './analysis.js';
import { haircut, improvements } from './haircut.js';
import { createCamera, guideRect } from './camera.js';
import { STYLES, COLORS, styleFor } from './styles.js';
import { heroMesh, fit, focus, view, mixView, photo, layer, hairHandle, easeInOut, clamp } from './draw.js';

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const state = { screen: null, items: [], heroId: null, append: false, layer: 'thirds', group: 'All', tab: 'summary', R: null,
  opts: { texture: '', headBack: 'unknown', glasses: false } };
const wide = matchMedia('(min-width: 860px) and (min-height: 480px)');      // computer layout
const CHEV = 'M9 5l7 7-7 7', CHEV_DOWN = 'M5 9l7 7 7-7';

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function icon(d) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s; }
function button(cls, text, fn) { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; return b; }
let toastT; function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 3600); }

// ================= navigation =================
const DEPTH = { welcome: 0, prep: 1, camera: 2, busy: 2, problem: 2, scan: 3, results: 4 };
const mesh = heroMesh($('heroCanvas'), reduced);
function go(name, how = 'push') {
  const prev = state.screen; if (prev === name) return;
  document.querySelectorAll('.screen').forEach((s) => {
    const on = s.dataset.screen === name; s.hidden = !on; s.classList.remove('enter', 'enter-back');
    if (on && prev) s.classList.add(DEPTH[name] >= DEPTH[prev] ? 'enter' : 'enter-back');
  });
  state.screen = name;
  if (prev === 'camera') camera.stop();
  if (prev === 'scan') cancelAnimationFrame(scan.raf);
  name === 'welcome' ? mesh.start() : mesh.stop();
  if (how === 'push') history.pushState({ screen: name }, '');
  if (how === 'replace') history.replaceState({ screen: name }, '');
}
addEventListener('popstate', (e) => {
  if (sheet.open) { closeSheet(); history.pushState({ screen: state.screen }, ''); return; }
  let to = e.state?.screen || 'welcome';
  if (to === 'results' && !state.R) to = 'prep';
  if (['camera', 'scan', 'busy', 'problem'].includes(to)) to = 'prep';
  go(to, 'none');
});
document.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => history.back());

// ================= start + input =================
$('startBtn').onclick = () => { load().catch(() => {}); $('prepNote').textContent = ''; go('prep'); };
$('howBtn').onclick = () => openSheet('How Facet works', (b) => {
  const add = (h, p) => b.append(el('h3', '', h), el('p', '', p));
  add('It stays on your device', 'Your photo is measured by this page, on your device. It is never uploaded, and the page is blocked from contacting any other server. Close the tab and the photos are gone.');
  add('It measures, it doesn’t judge', 'A face-tracking model places 478 points. Everything after that is distances and angles compared with classical proportion ranges. The match score says how close you are to those averages. It is not a score of how good you look.');
  add('How accurate it is', 'Expect about 3 to 5% error on ratios and 2° on eye angle. Lens distance, expression and hair all shift the numbers, which is why the scan averages several frames. Cheek and jaw definition depend on lighting.');
  add('About the try-on', 'The page finds your hair, paints it out and draws new strands on a 3D head fitted to your face. It shows shape and length well. It can’t predict exactly how your own hair will sit, and long hair or hair over your ears leaves more guesswork.');
  add('Credits', 'Face landmarks and hair detection by Google MediaPipe, Apache 2.0.');
});

const setRing = (r) => { $('ringE').style.strokeDasharray = `${r * 100} 100`; $('ringE').style.opacity = r ? 1 : 0; };
const camera = createCamera({
  video: $('video'),
  onHint(text, st) { const h = $('camHint'); if (h.textContent !== text) h.textContent = text; $('guide').parentElement.dataset.state = st; },
  onProgress: setRing,
  onDone(items) { navigator.vibrate?.(30); begin(items); },
});
function layoutGuide() {
  const s = $('guide'), g = guideRect(s.clientWidth, s.clientHeight);
  for (const id of ['holeE', 'guideE', 'ringE']) { const e = $(id); e.setAttribute('cx', g.cx); e.setAttribute('cy', g.cy); e.setAttribute('rx', g.rx); e.setAttribute('ry', g.ry); }
}
async function openCamera(replace) {
  state.append = false; $('camHint').textContent = 'Starting camera';
  go('camera', replace ? 'replace' : 'push'); layoutGuide(); load().catch(engineFailed);
  try { await camera.start(); }
  catch (e) {
    if (state.screen !== 'camera') return;
    $('prepNote').textContent = e.name === 'NotAllowedError' ? 'Camera access is off for this site. Allow it in your browser settings, or choose photos instead.'
      : 'No camera is available in this browser. Choose photos instead.';
    history.back();
  }
}
function engineFailed() { if (state.screen === 'camera' || state.screen === 'busy') problem('The face model didn’t load', 'Check your connection and try again. It only has to download once.'); }
$('camBtn').onclick = () => openCamera();
$('flipBtn').onclick = () => camera.flip().catch(() => { toast('This device has only one camera'); camera.start('user').catch(() => {}); });
$('shutter').onclick = () => camera.shoot();
const pickFiles = (append) => { state.append = append; $('file').click(); };
$('fileBtn').onclick = () => pickFiles(false);
$('probFiles').onclick = () => pickFiles(false);
$('probRetry').onclick = () => openCamera(true);
$('file').onchange = (e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) handleFiles(f); };
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (f.length) { state.append = false; handleFiles(f); } });

function busy(title, body, ratio) { $('busyTitle').textContent = title; $('busyBody').textContent = body; $('loadBar').style.transform = `scaleX(${ratio})`; }
function problem(title, body) { $('probTitle').textContent = title; $('probBody').textContent = body; go('problem', 'replace'); }

async function handleFiles(files) {
  const from = state.screen;
  go('busy', ['problem', 'results', 'scan', 'camera'].includes(from) ? 'replace' : 'push');
  const stop = onProgress((p) => { if (!p.ready) busy('Loading the face model', `${Math.round(p.ratio * 100)}%. This only happens once.`, p.ratio); });
  try { await load(); } catch { stop(); return engineFailed(); }
  stop();
  const found = []; let unreadable = 0;
  for (let i = 0; i < files.length; i++) {
    busy('Finding your face', files.length > 1 ? `Photo ${i + 1} of ${files.length}` : '', (i + .5) / files.length);
    await new Promise((r) => setTimeout(r, 30));           // let the screen paint before the heavy work
    try { found.push(...await readFile(files[i])); } catch { unreadable++; }
  }
  if (state.screen !== 'busy') return;                     // user went back
  if (state.append && !found.some((i) => i.rec.status === 'ok')) { toast('No usable face in those photos'); return go('results', 'replace'); }
  if (!found.length) return problem(unreadable === files.length ? 'Those files wouldn’t open' : 'No face found',
    unreadable === files.length ? 'Try a JPG or PNG photo, or use the camera.' : 'Use a clear, well-lit photo where your whole face is visible, from hairline to chin.');
  begin(found);
}
function begin(found) {
  const items = state.append ? [...state.items, ...found] : found;
  const ok = items.filter((i) => i.rec.status === 'ok');
  if (!ok.length) return problem('Your head is turned too far', 'Measurements need a photo taken from straight ahead, with the camera at eye level.');
  state.items = items; state.append = false;
  state.heroId = ok.reduce((a, b) => (b.rec.weight > a.rec.weight ? b : a)).id;
  compute(); startScan();
  const skipped = items.length - ok.length;
  if (skipped) toast(`${skipped} photo${skipped > 1 ? 's' : ''} left out: head turned too far`);
}
const hero = () => state.items.find((i) => i.id === state.heroId);
function compute() {
  const S = summarise(state.items.map((i) => i.rec));
  const v = Object.fromEntries(Object.entries(S).map(([k, o]) => [k, o.value]));
  state.R = { S, v, score: scores(v), used: state.items.filter((i) => i.rec.status === 'ok').length };
}

// ================= guided scan =================
const scan = { raf: 0 };
const STAGES = [
  { key: 'map', ms: 3000, title: 'Mapping your face', body: '478 points lock on to your features. Every number comes from the distances and angles between them.', val: () => '478 points placed' },
  { key: 'thirds', title: 'Facial thirds', body: 'Hairline to brows, brows to nose, nose to chin. In classical proportion the three are equal.', val: (v) => v.upper_third_pct ? `${v.upper_third_pct.toFixed(0)}, ${v.middle_third_pct.toFixed(0)} and ${v.lower_third_pct.toFixed(0)}%` : 'Hairline hidden, so two of three measured' },
  { key: 'eyes', title: 'Eye angle and spacing', body: 'The line from inner to outer corner is your canthal tilt. The gap is compared with the width of one eye.', val: (v) => `${signed(v.canthal_tilt_deg)}° tilt, gap ${v.intercanthal_to_eye.toFixed(2)}× an eye` },
  { key: 'width', title: 'Cheekbones and jaw', body: 'How far your jaw narrows from your cheekbones does most of the work in deciding your face shape.', val: (v) => `Jaw is ${(v.jaw_to_cheek * 100).toFixed(0)}% of cheekbone width` },
  { key: 'nose', title: 'Nose and mouth', body: 'Mouth width is compared with nose width, and your nose with the gap between your eyes.', val: (v) => `Mouth is ${v.mouth_to_nose.toFixed(2)}× nose width` },
  { key: 'symmetry', title: 'Symmetry', body: 'One side is mirrored onto the other to see how far they differ. Nobody lines up perfectly.', val: (v) => `${v.asymmetry_pct.toFixed(1)}% average difference` },
];
const signed = (x) => (x > 0 ? '+' : '') + x.toFixed(1);
function startScan() {
  go('scan', 'replace');
  const it = hero(), cv = $('scanCanvas'), v = state.R.v;
  $('scanCount').textContent = state.R.used > 1 ? `Averaging ${state.R.used} ${/^Camera/.test(it.name) ? 'frames' : 'photos'}` : 'Measuring 1 photo';
  const bars = STAGES.map(() => { const i = el('i'), b = el('b'); i.append(b); return b; });
  $('segs').replaceChildren(...bars.map((b) => b.parentElement));
  let n = -1, t0 = 0, from = null, prevKey = null, shown = false;
  const target = (i, W, H) => view(it, focus(it, STAGES[i].key), W, H, .37, .5);
  const next = (now, W, H) => {
    if (n >= 0) { prevKey = STAGES[n].key; from = current(now, W, H); }
    n++; t0 = now; shown = false;
    if (n >= STAGES.length) { finishScan(); return false; }
    $('scanTitle').textContent = STAGES[n].title; $('scanBody').textContent = STAGES[n].body; $('scanVal').textContent = '';
    const c = document.querySelector('.scan-card'); c.classList.remove('swap'); void c.offsetWidth; c.classList.add('swap');
    return true;
  };
  const current = (now, W, H) => { const to = target(n, W, H); return from && !reduced ? mixView(from, to, easeInOut((now - t0) / 900)) : to; };
  const frame = (now) => {
    const { g, W, H } = fit(cv);
    if (n < 0 && !next(now, W, H)) return;
    const S = STAGES[n], ms = S.ms || 4400;
    if (now - t0 > ms || scan.tap) { scan.tap = false; if (!next(now, W, H)) return; }
    const t = now - t0, vw = current(now, W, H);
    photo(g, it, vw, W, H, .3);
    if (prevKey) layer(g, it, vw, W, H, prevKey, 1, v, 1 - t / 280);
    const delay = n ? 550 : 200, p = clamp((t - delay) / (S.key === 'map' ? 1900 : 1500));
    layer(g, it, vw, W, H, STAGES[n].key, reduced ? 1 : p, v);
    if (p > .75 && !shown) { shown = true; $('scanVal').textContent = STAGES[n].val(v); }
    bars.forEach((b, i) => b.style.transform = `scaleX(${i < n ? 1 : i > n ? 0 : clamp(t / (STAGES[n].ms || 4400))})`);
    scan.raf = requestAnimationFrame(frame);
  };
  scan.tap = false; cancelAnimationFrame(scan.raf); scan.raf = requestAnimationFrame(frame);
}
$('scanCanvas').onclick = () => { scan.tap = true; };
$('skipBtn').onclick = () => { cancelAnimationFrame(scan.raf); finishScan(); };
function finishScan() { go('results', 'replace'); showTab('summary'); renderResults(true); document.querySelectorAll('.pane').forEach((p) => p.scrollTop = 0); }

// ================= results =================
const LAYERS = [['thirds', 'Thirds'], ['eyes', 'Eyes'], ['width', 'Width'], ['nose', 'Nose and mouth'], ['symmetry', 'Symmetry'], ['map', 'Mesh'], ['', 'None']];
const T = { // short name, photo layer, group
  upper_third_pct: ['Upper third', 'thirds', 'Thirds'], middle_third_pct: ['Middle third', 'thirds', 'Thirds'], lower_third_pct: ['Lower third', 'thirds', 'Thirds'],
  mid_to_lower: ['Middle to lower third', 'thirds', 'Thirds'], philtrum_to_chin: ['Upper lip to chin', 'thirds', 'Thirds'],
  canthal_tilt_deg: ['Canthal tilt', 'eyes', 'Eyes'], intercanthal_to_eye: ['Eye spacing', 'eyes', 'Eyes'], esr: ['Pupils to face width', 'eyes', 'Eyes'],
  eye_to_face_width: ['Eye width', 'eyes', 'Eyes'], eye_aspect: ['Eye openness', 'eyes', 'Eyes'], brow_height: ['Brow height', 'eyes', 'Eyes'], brow_tilt_deg: ['Brow tilt', 'eyes', 'Eyes'],
  face_w_to_h: ['Face width to length', 'width', 'Shape'], jaw_to_cheek: ['Jaw to cheekbones', 'width', 'Shape'], forehead_to_cheek: ['Forehead to cheekbones', 'width', 'Shape'],
  fwhr: ['Midface width (FWHR)', 'width', 'Shape'], midface_ratio: ['Midface length', 'width', 'Shape'], chin_angle_deg: ['Jaw taper', 'width', 'Shape'],
  nose_to_intercanthal: ['Nose to eye gap', 'nose', 'Nose and mouth'], nose_len_to_face: ['Nose length', 'nose', 'Nose and mouth'], mouth_to_nose: ['Mouth to nose', 'nose', 'Nose and mouth'],
  mouth_to_ipd: ['Mouth to pupils', 'nose', 'Nose and mouth'], lip_lower_to_upper: ['Lower to upper lip', 'nose', 'Nose and mouth'],
  asymmetry_pct: ['Asymmetry', 'symmetry', 'Other'], cheek_hollow_pct: ['Cheek definition', 'width', 'Other'], jaw_definition_pct: ['Jawline definition', 'width', 'Other'],
  ipd_mm: ['Pupil distance', 'eyes', 'Other'], cheek_width_mm: ['Cheekbone width', 'width', 'Other'], jaw_width_mm: ['Jaw width', 'width', 'Other'], face_height_mm: ['Face length', 'thirds', 'Other'], midface_height_mm: ['Midface length', 'nose', 'Other'],
};
const GROUPS = ['All', 'Thirds', 'Eyes', 'Shape', 'Nose and mouth', 'Other'];
const WORD = { ideal: 'In range', near: 'Close', off: 'Outside' };
const fmt = (k, x) => {
  const u = METRICS[k].unit;
  if (u === '°') return (/tilt/.test(k) && x > 0 ? '+' : '') + x.toFixed(1) + '°';
  if (u === '%') return x.toFixed(1) + '%';
  if (u === ' mm') return x.toFixed(0) + ' mm';
  return x.toFixed(2);
};
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
const tierOf = (s) => (s >= 80 ? 'ideal' : s >= 55 ? 'near' : 'off');
const word = (k, r) => !r ? 'Estimate' : r.tier === 'ideal' && METRICS[k].unscored ? 'Typical' : WORD[r.tier];

function showTab(t) {
  state.tab = t;
  for (const k of ['summary', 'measures', 'try', 'plan']) { $('pane-' + k).hidden = k !== t; $('tab-' + k).setAttribute('aria-selected', k === t); }
  $('stage').dataset.show = t === 'try' ? 'try' : 'photo';
  if (state.R) { if (t === 'try') openTry(); else if (t === 'summary' || wide.matches) drawPhoto(); }
}
// On a computer the photo sits beside the panel and stays put; on a phone it scrolls with its tab.
const chipsRow = $('layerChips'), portrait = document.querySelector('.portrait');
function place() {
  if (wide.matches) $('stage').append(portrait, chipsRow, $('tryStage'));
  else { $('pane-summary').prepend(portrait, chipsRow); $('pane-try').prepend($('tryStage')); }
  if (state.screen === 'results' && state.R) showTab(state.tab);
  if (state.screen === 'camera') layoutGuide();
}
wide.addEventListener('change', place);
document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { if (state.tab === b.dataset.tab) $('pane-' + state.tab).scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' }); else showTab(b.dataset.tab); });

let photoRaf = 0;
function drawPhoto(animate) {
  cancelAnimationFrame(photoRaf);
  const it = hero(), cv = $('photoCanvas'); let t0 = 0;
  const frame = (now) => {
    t0 ||= now;
    const { g, W, H } = fit(cv); if (!W) return;
    const p = animate && !reduced ? clamp((now - t0) / 1100) : 1;
    photo(g, it, view(it, focus(it, 'thirds'), W, H, .43, .66), W, H, state.layer ? .2 : 0);
    layer(g, it, view(it, focus(it, 'thirds'), W, H, .43, .66), W, H, state.layer, p, state.R.v);
    if (p < 1) photoRaf = requestAnimationFrame(frame);
  };
  photoRaf = requestAnimationFrame(frame);
}
const pickLayer = (k) => { state.layer = k; drawPhoto(true); };
function chips(box, list, cur, pick) {
  box.replaceChildren(...list.map(([k, name]) => { const b = button('chip', name, () => { box.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', c === b)); b.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' }); pick(k); }); b.setAttribute('aria-pressed', k === cur); return b; }));
}
function countUp(node, to) {
  if (reduced) { node.textContent = Math.round(to); return; }
  const t0 = performance.now();
  const f = (now) => { const p = clamp((now - t0) / 1100); node.textContent = Math.round(to * (1 - Math.pow(1 - p, 4))); if (p < 1) requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
function section(title, text) { const s = el('section', 'sec'); s.append(el('h2', '', title)); if (text) s.append(el('p', '', text)); return s; }
function row(k) {
  const x = state.R.v[k], r = rate(k, x), b = button('mrow', undefined, () => openMetric(k));
  const w = el('span', 'w', r ? cap(r.tier === 'ideal' ? `Reference ${fmt(k, METRICS[k].lo)} to ${fmt(k, METRICS[k].hi)}` : r.text) : 'Scaled from iris size');
  b.append(el('span', 'n', T[k][0]), el('span', 'v', fmt(k, x)), icon(CHEV), w, el('span', 'st c-' + (r?.tier || 'info'), word(k, r)));
  return b;
}

function renderResults(animate) {
  const { v, score } = state.R, plan = haircut(v, state.opts), shape = plan.shape;
  state.R.plan = plan;
  $('shapeName').textContent = shape.name === 'Unknown' ? 'Not set' : shape.name.replace(' (square jaw)', '');
  animate ? countUp($('scoreNum'), score.overall) : $('scoreNum').textContent = Math.round(score.overall);
  chips($('layerChips'), LAYERS, state.layer, pickLayer);
  drawPhoto(animate);

  // summary
  const body = $('summaryBody'); body.replaceChildren();
  const why = el('p', 'first', shape.why); body.append(why);
  if (shape.name === 'Unknown') body.append(button('btn', 'Set hairline', editHairline));
  if (v.upper_third_pct !== undefined) {
    const vals = [v.upper_third_pct, v.middle_third_pct, v.lower_third_pct], names = ['Upper', 'Middle', 'Lower'];
    const hi = vals.indexOf(Math.max(...vals)), lo = vals.indexOf(Math.min(...vals)), spread = vals[hi] - vals[lo];
    const s = section('Facial thirds', spread < 4 ? 'Your thirds are close to even.' : `Your ${names[hi].toLowerCase()} third is the longest and your ${names[lo].toLowerCase()} third the shortest, ${spread.toFixed(0)} points apart.`);
    const bar = el('div', 'thirds');
    vals.forEach((x, i) => { const d = el('div'); d.style.flexGrow = x; d.append(el('b', '', x.toFixed(0) + '%'), el('span', '', names[i])); bar.append(d); });
    s.append(bar, el('p', 'small', 'Classical reference: 33% each'));
    if (!state.items.some((i) => i.manualHair)) { const f = button('btn', 'Hair over your forehead? Set hairline', editHairline); f.style.marginTop = '12px'; s.append(f); }
    body.append(s);
  }
  const rated = Object.keys(T).filter((k) => k in v && METRICS[k].lo !== undefined && !METRICS[k].unscored);
  const gap = (k) => { const m = METRICS[k], mid = (m.lo + m.hi) / 2; return Math.abs(v[k] - mid) / (m.hi - m.lo); };
  const sorted = [...rated].sort((a, b) => gap(a) - gap(b));
  const rows = (title, text, ks) => { if (!ks.length) return; const s = section(title, text), r = el('div', 'rows'); ks.forEach((k) => r.append(row(k))); s.append(r); body.append(s); };
  rows('Closest to the reference', '', sorted.filter((k) => rate(k, v[k]).tier === 'ideal').slice(0, 3));
  rows('What makes you distinct', 'Your numbers that sit furthest from the average range.', sorted.filter((k) => rate(k, v[k]).tier !== 'ideal').reverse().slice(0, 3));

  const cs = section('Proportion match', 'How near each area is to classical reference ranges. It describes geometry, not attractiveness.'), cats = el('div', 'cats');
  for (const [name, x] of Object.entries(score.cats)) {
    const c = el('div', 'cat t-' + tierOf(x)), t = el('div', 'track'), f = el('i'); t.append(f);
    c.append(el('span', '', name.replace('&', 'and')), el('span', '', Math.round(x)), t); cats.append(c);
    requestAnimationFrame(() => requestAnimationFrame(() => f.style.transform = `scaleX(${x / 100})`));
  }
  cs.append(cats); body.append(cs);
  const go2 = section('Next: your haircut', 'See the cuts that suit your proportions on your own photo.');
  const pb = button('btn primary', 'Try on haircuts', () => showTab('try')), pl = button('btn', 'See your plan', () => showTab('plan')); pb.style.marginTop = '14px'; pl.style.marginTop = '10px'; go2.append(pb, pl); body.append(go2);

  chips($('groupChips'), GROUPS.map((x) => [x, x]), state.group, (k) => { state.group = k; renderMeasures(); $('pane-measures').scrollTop = 0; });
  renderMeasures(); renderPlan();
}

function renderMeasures() {
  const list = $('measureList'); list.replaceChildren();
  GROUPS.slice(1).filter((x) => state.group === 'All' || state.group === x).forEach((gName, i) => {
    const ks = Object.keys(T).filter((k) => T[k][2] === gName && k in state.R.v); if (!ks.length) return;
    const s = section(gName, gName === 'Other' ? 'Sizes are estimates. Definition changes with lighting.' : ''), r = el('div', 'rows');
    if (!i) s.classList.add('first'); ks.forEach((k) => r.append(row(k))); s.append(r); list.append(s);
  });
}

function openMetric(k) {
  if (wide.matches && state.layer !== T[k][1]) { state.layer = T[k][1]; chips($('layerChips'), LAYERS, state.layer, pickLayer); drawPhoto(true); }
  const { S, v } = state.R, m = METRICS[k], x = v[k], r = rate(k, x);
  openSheet(T[k][0], (b, body) => {
    const cv = el('canvas', 'zoom'); body.prepend(cv);
    const it = hero(); let t0 = 0;
    const f = (now) => {
      if (!cv.isConnected) return; t0 ||= now;
      const { g, W, H } = fit(cv), key = T[k][1], fo = focus(it, key), vw = view(it, fo, W, H, .5, key === 'thirds' || key === 'symmetry' ? .92 : .7);
      const p = reduced ? 1 : clamp((now - t0 - 250) / 1000);
      photo(g, it, vw, W, H, .22); layer(g, it, vw, W, H, key, p, v); if (p < 1) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
    const big = el('div', 'big'); big.append(el('b', '', fmt(k, x)), el('span', 'c-' + (r?.tier || 'info'), r && r.tier !== 'ideal' ? cap(r.text) : word(k, r))); b.append(big);
    if (m.lo !== undefined) {
      const span = m.hi - m.lo, lo = m.lo - span * 1.5, hi = m.hi + span * 1.5, pos = (q) => clamp((q - lo) / (hi - lo)) * 100;
      const ga = el('div', 'gauge'), band = el('div', 'band'), mk = el('div', 'mk');
      band.style.left = pos(m.lo) + '%'; band.style.width = pos(m.hi) - pos(m.lo) + '%'; mk.style.left = clamp(pos(x), 3, 97) + '%'; ga.append(band, mk);
      b.append(ga, el('p', 'g-lbl', `${m.unscored ? 'Typical' : 'Reference'} range ${fmt(k, m.lo)} to ${fmt(k, m.hi)}`));
    }
    const label = m.label.replace(/ \(.*?hairline found\)/, '').replaceAll('÷', 'divided by').replaceAll('→', 'to');
    b.append(el('h3', '', 'What it measures'), el('p', '', label + '. ' + (m.info || '').replaceAll('÷', 'divided by').replace('Ideal is', 'The reference is').replace('Ideal:', 'Reference:')));
    if (k === 'canthal_tilt_deg') b.append(el('h3', '', 'Each eye'), el('p', '', `Right ${fmt(k, v.canthal_tilt_right_deg)}, left ${fmt(k, v.canthal_tilt_left_deg)}.`));
    if (S[k].n > 1) b.append(el('h3', '', 'Across your shots'), el('p', '', `${fmt(k, S[k].min)} to ${fmt(k, S[k].max)} over ${S[k].n} images. The result is the middle value.`));
  });
}

// ================= plan =================
function segmented(label, list, cur, pick) {
  const o = el('div', 'opt'), s = el('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label);
  list.forEach(([k, name]) => { const b = button('', name, () => { s.querySelectorAll('button').forEach((q) => q.setAttribute('aria-pressed', q === b)); pick(k); renderPlan(true); }); b.setAttribute('aria-pressed', k === cur); s.append(b); });
  o.append(el('p', '', label), s); return o;
}
function renderPlan(bodyOnly) {
  const { v } = state.R, o = state.opts, plan = haircut(v, o), tips = improvements(v, o, plan.shape.name);
  if (!bodyOnly) $('planOpts').replaceChildren(
    segmented('Hair texture', [['straight', 'Straight'], ['wavy', 'Wavy'], ['curly', 'Curly'], ['coily', 'Coily']], o.texture, (k) => o.texture = k),
    segmented('Back of your head', [['flat', 'Flat'], ['round', 'Round'], ['unknown', 'Not sure']], o.headBack, (k) => o.headBack = k),
    segmented('Glasses', [[false, 'No'], [true, 'Yes']], o.glasses, (k) => o.glasses = k));
  const b = $('planBody'); b.replaceChildren();
  const ask = el('div', 'ask');
  if (plan.styles.length) {
    ask.append(el('p', '', 'Ask your barber for'), el('h2', '', plan.styles[0]));
    if (plan.styles.length > 1) ask.append(el('p', 'alt', `Also works: ${plan.styles.slice(1).map((x) => x[0].toLowerCase() + x.slice(1)).join(', ')}`));
    const t = button('btn try-btn', 'Try it on your photo', () => { tryState.style = styleFor(plan.styles[0]); showTab('try'); }); ask.append(t);
  } else { ask.append(el('p', '', 'One step left'), el('h2', '', 'Set your hairline to get a cut')); const h = button('btn primary', 'Set hairline', editHairline); ask.append(h); }
  b.append(ask);
  const w = section('Why this suits you'), ul = el('ul', 'why');
  plan.steps.forEach((s) => { const li = el('li'); li.append(el('b', '', s.t), el('span', '', s.d)); ul.append(li); }); w.append(ul); b.append(w);
  if (plan.extras.length) { const e = section('Tell your barber'), u = el('ul', 'why'); plan.extras.forEach((x) => { const [h, ...rest] = x.split(': '), li = el('li'); li.append(el('b', '', h), el('span', '', cap(rest.join(': ')))); u.append(li); }); e.append(u); b.append(e); }
  const gr = section('Grooming and styling'); const wrap = el('div');
  tips.forEach((t) => { const d = el('details'), s = el('summary'), l = el('span', '', t.title); l.append(el('small', '', t.area)); s.append(l, icon(CHEV_DOWN)); d.append(s, el('p', '', t.body)); wrap.append(d); });
  gr.append(wrap); b.append(gr);
}

// ================= try on =================
const tryState = { style: null, color: 'own', length: 1, after: true, prep: null, key: '', out: null, job: 0 };
const nextPaint = () => new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
const suggested = () => [...new Set((state.R.plan?.styles || []).map(styleFor))];
let hair = null, fadeRaf = 0;
function drawTry(from) {
  cancelAnimationFrame(fadeRaf); let t0 = 0;
  const it = hero(), cv = $('tryCanvas'), to = tryState.after && tryState.out || it.canvas;
  const frame = (now) => {
    t0 ||= now; const { g, W, H } = fit(cv); if (!W) return;
    const vw = view(it, focus(it, 'head'), W, H, .42, .5), p = from && !reduced ? clamp((now - t0) / 260) : 1;
    if (p < 1) { photo(g, it, vw, W, H, 0, from); g.globalAlpha = p; }
    photo(g, it, vw, W, H, 0, to); g.globalAlpha = 1;
    if (p < 1) fadeRaf = requestAnimationFrame(frame);
  };
  fadeRaf = requestAnimationFrame(frame);
}
function setAfter(on) {
  const from = tryState.after && tryState.out || hero().canvas; tryState.after = on;
  document.querySelectorAll('[data-ba]').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.ba === '1') === on)); drawTry(from);
}
document.querySelectorAll('[data-ba]').forEach((b) => b.onclick = () => setAfter(b.dataset.ba === '1'));
const tryStatus = (t) => { $('tryStatus').textContent = t; };
const look = (extra) => ({ style: tryState.style, color: tryState.color, texture: state.opts.texture, length: tryState.length, ...extra });

async function openTry() {
  const it = hero(), key = `${it.id}:${it.rec.hairline}:${!!it.manualHair}`;
  if (!tryState.style) tryState.style = suggested()[0] || 'mod';
  if (key === tryState.key) { renderTry(); drawTry(); return; }
  const job = ++tryState.job;
  tryState.prep = tryState.out = null; tryState.key = ''; $('looks').replaceChildren(); renderTry(); drawTry(); tryStatus('Finding your hair');
  try {
    hair ||= await import('./hair.js'); await nextPaint();
    const prep = await hair.prepare(it); if (job !== tryState.job) return;
    tryState.prep = prep; tryState.key = key;
    renderTry(); await applyLook(); thumbs();
  } catch (e) { console.error(e); if (job === tryState.job) tryStatus('The try-on couldn’t start on this device. Reload the page and try again.'); }
}
async function applyLook() {
  if (!tryState.prep) return;
  const job = ++tryState.job, from = tryState.after && tryState.out || hero().canvas;
  tryStatus(tryState.out ? '' : 'Drawing your cut'); await nextPaint(); if (job !== tryState.job) return;
  tryState.out = hair.render(tryState.prep, look()); tryStatus('');
  if (tryState.after) drawTry(from); else setAfter(true);
}
let thumbJob = 0;
async function thumbs() {             // each picture in the row is the real cut on the real photo, drawn one at a time
  const job = ++thumbJob;
  for (const b of $('looks').children) {
    await new Promise((res) => setTimeout(res, 40)); if (job !== thumbJob || !tryState.prep) return;
    if (state.tab !== 'try') { thumbJob++; tryState.stale = true; return; }
    b.querySelector('canvas').replaceWith(hair.render(tryState.prep, look({ style: b.dataset.look, length: 1, thumb: 220 })));
  }
}
function pickLook(k) {
  tryState.style = k; renderTryHead(); applyLook();
  for (const b of $('looks').children) { const on = b.dataset.look === k; b.setAttribute('aria-pressed', on); if (on) b.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', inline: 'center', block: 'nearest' }); }
}
function renderTryHead() { const st = STYLES[tryState.style]; $('tryName').textContent = st.name; $('tryNote').textContent = (suggested().includes(tryState.style) ? 'Suits your proportions. ' : '') + st.note; }
function renderTry() {
  renderTryHead(); const first = suggested(), order = [...first, ...Object.keys(STYLES).filter((k) => !first.includes(k))];
  if (!$('looks').children.length) $('looks').replaceChildren(...order.map((k) => {
    const b = button('look', undefined, () => pickLook(k)), cv = el('canvas'); cv.width = cv.height = 1; b.dataset.look = k; b.append(cv, el('span', '', STYLES[k].name)); if (first.includes(k)) b.append(el('small', '', 'Suits you')); return b;
  }));
  for (const b of $('looks').children) b.setAttribute('aria-pressed', b.dataset.look === tryState.style);
  if (tryState.stale) { tryState.stale = false; thumbs(); }
  const seg = (label, list, cur, pick) => { const o = el('div', 'opt'), s = el('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); list.forEach(([k, name]) => { const b = button('', name, () => { s.querySelectorAll('button').forEach((q) => q.setAttribute('aria-pressed', q === b)); pick(k); }); b.setAttribute('aria-pressed', k === cur); s.append(b); }); o.append(el('p', '', label), s); return o; };
  const colors = el('div', 'opt'), row = el('div', 'swatches'), name = el('p', '', `Colour: ${COLORS[tryState.color][0]}`); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Colour');
  for (const [k, [label, rgb]] of Object.entries(COLORS)) {
    const b = button('swatch', undefined, () => { tryState.color = k; name.textContent = `Colour: ${label}`; row.querySelectorAll('button').forEach((q) => q.setAttribute('aria-pressed', q === b)); applyLook(); thumbs(); });
    const c = rgb || tryState.prep?.own || [92, 68, 52]; b.style.setProperty('--c', `rgb(${c.map((x) => Math.round(Math.min(255, x * 1.15))).join(',')})`); b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', k === tryState.color); row.append(b);
  }
  colors.append(name, row);
  $('tryOpts').replaceChildren(colors,
    seg('Length', [[.8, 'Shorter'], [1, 'As designed'], [1.22, 'Longer']], tryState.length, (k) => { tryState.length = k; applyLook(); }),
    seg('Hair texture', [['straight', 'Straight'], ['wavy', 'Wavy'], ['curly', 'Curly'], ['coily', 'Coily']], state.opts.texture, (k) => { state.opts.texture = k; renderPlan(); applyLook(); thumbs(); }),
    button('btn', 'Save this picture', saveLook), button('btn', 'Hairline looks wrong? Adjust it', editHairline),
    el('p', 'small', 'A preview of shape and length. Your own hair will move and sit a little differently.'));
  $('tryTip').hidden = !tryState.prep?.long;
}
function saveLook() {
  if (!tryState.out) return toast('The cut is still being drawn');
  tryState.out.toBlob((blob) => { const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `facet-${STYLES[tryState.style].name.toLowerCase().replaceAll(' ', '-')}.jpg`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }, 'image/jpeg', .93);
}

// ================= sheet =================
const sheet = { open: false, last: null };
function openSheet(title, build) {
  const body = $('sheetBody'), h = el('h2', '', title); h.id = 'sheetTitle';
  body.replaceChildren(h); build({ append: (...n) => body.append(...n) }, body); body.scrollTop = 0;
  if (!sheet.open) sheet.last = document.activeElement;
  sheet.open = true; const s = $('sheet'); s.style.transform = ''; s.inert = false; s.classList.add('on'); $('scrim').classList.add('on');
  document.querySelectorAll('.screen').forEach((x) => x.inert = true); s.focus({ preventScroll: true });
}
function closeSheet() {
  if (!sheet.open) return; sheet.open = false;
  const s = $('sheet'); s.style.transform = ''; s.classList.remove('on', 'drag'); s.inert = true; $('scrim').classList.remove('on');
  document.querySelectorAll('.screen').forEach((x) => x.inert = false); sheet.last?.focus?.({ preventScroll: true });
}
$('scrim').onclick = $('sheetX').onclick = closeSheet;
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
{ // drag to dismiss, 1:1 with the finger; a flick counts even over a short distance
  const s = $('sheet'), g = $('grab'); let y0 = null, hist = [];
  g.onpointerdown = (e) => { g.setPointerCapture(e.pointerId); y0 = e.clientY; hist = [[e.timeStamp, 0]]; s.classList.add('drag'); };
  g.onpointermove = (e) => { if (y0 === null) return; const d = e.clientY - y0; s.style.transform = `translateY(${d > 0 ? d : d * .15}px)`; hist.push([e.timeStamp, d]); if (hist.length > 5) hist.shift(); };
  g.onpointerup = g.onpointercancel = () => {
    if (y0 === null) return; y0 = null; s.classList.remove('drag');
    const [a, b] = [hist[0], hist[hist.length - 1]], vel = (b[1] - a[1]) / Math.max(1, b[0] - a[0]);
    if (b[1] + vel * 200 > s.offsetHeight * .4) closeSheet(); else s.style.transform = '';
  };
}

// ================= scan options =================
function openMenu() {
  openSheet('Scan options', (b) => {
    const strip = el('div', 'photos');
    state.items.forEach((it, i) => {
      const ok = it.rec.status === 'ok', d = el('div', 'ph' + (ok ? '' : ' bad') + (it.id === state.heroId ? ' cur' : ''));
      const pick = button(it.id === state.heroId ? 'sel' : '', undefined, () => { if (!ok) return toast('Head turned too far to measure'); state.heroId = it.id; state.tab === 'try' ? openTry() : drawPhoto(); openMenu(); });
      pick.setAttribute('aria-label', `Show photo ${i + 1}`);
      const cv = el('canvas'); pick.append(cv); d.append(pick);
      if (state.items.length > 1) d.append(button('rm', ok ? 'Remove' : 'Turned away', () => {
        const left = state.items.filter((x) => x !== it); if (!left.some((x) => x.rec.status === 'ok')) return toast('Keep at least one usable photo');
        state.items = left; if (it.id === state.heroId) state.heroId = left.find((x) => x.rec.status === 'ok').id; compute(); renderResults(); openMenu();
      }));
      strip.append(d);
      requestAnimationFrame(() => { const { g, W, H } = fit(cv, 88, 108); photo(g, it, view(it, focus(it, 'thirds'), W, H, .5, .8), W, H); });
    });
    b.append(strip, button('btn', 'Adjust hairline', editHairline), button('btn', 'Replay scan', () => { closeSheet(); startScan(); }), button('btn', 'Add photos', () => { closeSheet(); pickFiles(true); }),
      button('btn', 'Download numbers', download), button('btn', 'New scan', () => { closeSheet(); state.items = []; state.R = null; $('prepNote').textContent = ''; go('prep', 'replace'); }));
  });
}
$('menuBtn').onclick = openMenu;

// Drag the line to the hairline; the same position is applied to every photo in the scan.
function editHairline() {
  const it = hero(), P = it.rec.P, top = P[IDX.FOREHEAD_TOP], chin = P[IDX.MENTON];
  const ax = (Q) => { const a = Q[IDX.FOREHEAD_TOP], c = Q[IDX.MENTON], L = Math.hypot(c[0] - a[0], c[1] - a[1]); return { a, L, u: [(c[0] - a[0]) / L, (c[1] - a[1]) / L] }; };
  const A = ax(P), h = it.rec.hairline || top;
  let t = ((h[0] - A.a[0]) * A.u[0] + (h[1] - A.a[1]) * A.u[1]) / A.L;
  const at = (B) => [B.a[0] + B.u[0] * t * B.L, B.a[1] + B.u[1] * t * B.L];
  openSheet('Set your hairline', (b) => {
    const cv = el('canvas', 'zoom tall'); cv.tabIndex = 0; cv.setAttribute('role', 'slider'); cv.setAttribute('aria-label', 'Hairline position, use up and down arrows');
    let k = 1;
    const draw = () => { const { g, W, H } = fit(cv); if (!W) return; const vw = view(it, focus(it, 'thirds'), W, H, .56, .62); k = vw.k; photo(g, it, vw, W, H, .1); hairHandle(g, { rec: { P, hairline: at(A) } }, vw, W, H); cv.setAttribute('aria-valuenow', Math.round(-t * 100)); };
    const move = (px) => { t = clamp(t + px / k / A.L, -.6, .2); draw(); };
    let y = null;
    cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); y = e.clientY; };
    cv.onpointermove = (e) => { if (y === null) return; move(e.clientY - y); y = e.clientY; };
    cv.onpointerup = cv.onpointercancel = () => { y = null; };
    cv.onkeydown = (e) => { const d = { ArrowUp: -2, ArrowDown: 2 }[e.key]; if (d) { e.preventDefault(); move(d); } };
    b.append(el('p', '', 'Drag the line to where your forehead meets your hair.'), cv, button('btn primary', 'Save', () => {
      for (const x of state.items) if (x.rec.status === 'ok') { x.manualHair = at(ax(x.rec.P)); remeasure(x); }
      compute(); renderResults(); closeSheet(); if (state.tab === 'try') openTry(); toast('Hairline updated');
    }));
    requestAnimationFrame(draw);
  });
}
function download() {
  const { S, score, plan } = state.R;
  const data = { faceShape: plan.shape.name, proportionMatch: score, measurements: S, haircut: plan, options: state.opts };
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); a.download = 'facet.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

addEventListener('resize', () => { if (state.screen === 'camera') layoutGuide(); if (state.screen === 'results') state.tab === 'try' ? drawTry() : drawPhoto(); });
place();
history.replaceState({ screen: 'welcome' }, ''); go('welcome', 'none');
const ready = load().catch(() => {});                    // download in the background while they read the first screens
// Save for offline once the face model is in, so its files come from the browser's cache instead of downloading twice.
if ('serviceWorker' in navigator && location.protocol === 'https:') ready.then(() => navigator.serviceWorker.register('sw.js')).catch(() => {});

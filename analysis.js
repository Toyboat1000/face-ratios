// Pure geometry: MediaPipe 478-point mesh -> facial ratios. No network, no AI.
// Port of analyze_face.py. R = subject's right (image left on a non-mirrored photo).

export const MAX_POSE = 25;   // degrees of yaw/pitch allowed
const IRIS_MM = 11.7;         // average human iris diameter, for rough mm estimates

const BROW_UP = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300];
const BROW_LO = [46, 53, 52, 65, 55, 285, 295, 282, 283, 276];
export const IDX = {
  R_OUT: 33, R_IN: 133, L_IN: 362, L_OUT: 263,
  R_TOP: 159, R_BOT: 145, L_TOP: 386, L_BOT: 374,
  R_IRIS: 468, L_IRIS: 473,
  NOSE_R: 129, NOSE_L: 358, SUBNASALE: 2, NASION: 168,
  MOUTH_R: 61, MOUTH_L: 291, LIP_TOP: 0, LIP_UP_IN: 13, LIP_LO_IN: 14, LIP_BOT: 17,
  CHEEK_R: 234, CHEEK_L: 454, JAW_R: 172, JAW_L: 397, TEMP_R: 54, TEMP_L: 284,
  FOREHEAD_TOP: 10, MENTON: 152,
};
const I = IDX;
const SYM_PAIRS = [[33, 263], [133, 362], [61, 291], [234, 454], [172, 397], [129, 358],
  [105, 334], [159, 386], [145, 374], [58, 288], [148, 377], [54, 284]];
const MIDLINE = [10, 151, 9, 168, 6, 1, 2, 0, 17, 152];

// ---------- metric definitions: label, ideal range, unit, plain-English meaning
// [lo, hi] is the "ideal" band. "near" = within one band-width outside it.
export const METRICS = {
  upper_third_pct:   { group: 'Facial thirds', label: 'Upper third (hairline → brows)', lo: 30, hi: 36, unit: '%', low: 'short forehead', high: 'tall forehead', info: 'Each third is ~33% in the classical ideal.' },
  middle_third_pct:  { group: 'Facial thirds', label: 'Middle third (brows → nose base)', lo: 30, hi: 36, unit: '%', low: 'short midface', high: 'long midface' },
  lower_third_pct:   { group: 'Facial thirds', label: 'Lower third (nose base → chin)', lo: 30, hi: 36, unit: '%', low: 'short lower face', high: 'long lower face / strong chin' },
  mid_to_lower:      { group: 'Facial thirds', label: 'Middle ÷ lower third (no hairline found)', lo: 0.9, hi: 1.1, low: 'longer lower face', high: 'longer midface' },
  philtrum_to_chin:  { group: 'Facial thirds', label: 'Nose→mouth ÷ mouth→chin', lo: 0.45, hi: 0.55, low: 'long chin / short philtrum', high: 'long philtrum / short chin', info: 'Ideal is about 1 : 2.' },

  canthal_tilt_deg:  { group: 'Eyes', label: 'Canthal tilt', lo: 2, hi: 8, unit: '°', low: 'neutral-to-negative tilt', high: 'strongly upturned', info: 'Positive = outer eye corner sits higher than the inner corner.' },
  intercanthal_to_eye:{ group: 'Eyes', label: 'Gap between eyes ÷ eye width', lo: 0.95, hi: 1.12, low: 'close-set', high: 'wide-set', info: 'Ideal is one eye-width between the eyes.' },
  esr:               { group: 'Eyes', label: 'Eye separation ratio (pupils ÷ cheek width)', lo: 0.45, hi: 0.47, low: 'eyes close for face width', high: 'eyes wide for face width' },
  eye_to_face_width: { group: 'Eyes', label: 'Eye width ÷ face width', lo: 0.19, hi: 0.21, low: 'small eyes for face', high: 'large eyes for face', info: 'The "rule of fifths" puts this at 0.20.' },
  eye_aspect:        { group: 'Eyes', label: 'Eye height ÷ width', lo: 0.28, hi: 0.36, low: 'narrow / hooded eye', high: 'round / open eye' },

  fwhr:              { group: 'Width & shape', label: 'Facial width-to-height (FWHR)', lo: 1.85, hi: 2.05, low: 'narrow midface', high: 'wide midface', info: 'Cheek width ÷ brow-to-upper-lip height.' },
  face_w_to_h:       { group: 'Width & shape', label: 'Face width ÷ face height', lo: 0.72, hi: 0.80, low: 'long / narrow face', high: 'wide / round face' },
  midface_ratio:     { group: 'Width & shape', label: 'Midface ratio (pupils ÷ pupils→lip)', lo: 0.95, hi: 1.05, low: 'long midface', high: 'compact midface' },
  jaw_to_cheek:      { group: 'Width & shape', label: 'Jaw width ÷ cheek width', lo: 0.78, hi: 0.88, low: 'tapered jaw', high: 'square / wide jaw' },
  forehead_to_cheek: { group: 'Width & shape', label: 'Forehead width ÷ cheek width', lo: 0.80, hi: 0.90, low: 'narrow forehead', high: 'wide forehead' },

  nose_to_intercanthal:{ group: 'Nose & mouth', label: 'Nose width ÷ gap between eyes', lo: 0.95, hi: 1.10, low: 'narrow nose', high: 'wide nose', info: 'Ideal: nose as wide as the gap between the eyes.' },
  nose_len_to_face:  { group: 'Nose & mouth', label: 'Nose length ÷ nasion→chin', lo: 0.42, hi: 0.47, low: 'short nose', high: 'long nose' },
  mouth_to_nose:     { group: 'Nose & mouth', label: 'Mouth width ÷ nose width', lo: 1.35, hi: 1.60, low: 'narrow mouth', high: 'wide mouth' },
  mouth_to_ipd:      { group: 'Nose & mouth', label: 'Mouth width ÷ pupil distance', lo: 0.80, hi: 1.00, low: 'narrow mouth', high: 'wide mouth' },
  lip_lower_to_upper:{ group: 'Nose & mouth', label: 'Lower lip ÷ upper lip', lo: 1.4, hi: 2.0, low: 'full upper lip', high: 'thin upper lip', info: 'Ideal is about 1.6.' },

  brow_height:       { group: 'Eyes', label: 'Brow height above eyelid', lo: 0.38, hi: 0.60, unscored: true, low: 'low-set brows (intense, hooded look)', high: 'high brows (open, soft look)', info: 'Brow-to-lid gap ÷ eye width. Low brows read as more intense.' },
  brow_tilt_deg:     { group: 'Eyes', label: 'Brow tilt', lo: -4, hi: 6, unit: '°', unscored: true, low: 'droopy brow tail', high: 'steep arch', info: 'Positive = brow tail higher than the brow head.' },
  chin_angle_deg:    { group: 'Width & shape', label: 'Jaw taper (angle at chin)', lo: 95, hi: 120, unit: '°', unscored: true, low: 'sharp V-shaped jaw', high: 'broad, square lower face', info: 'Angle between the two jaw corners, seen from the chin.' },
  cheek_hollow_pct:  { group: 'Definition (lighting-dependent)', label: 'Cheek hollowness', lo: 8, hi: 22, unit: '%', unscored: true, low: 'full / soft cheeks', high: 'very hollow (or harsh side light)', info: 'Shadow under the cheekbone vs the cheekbone highlight. Changes with lighting; compare photos taken in the same light.' },
  jaw_definition_pct:{ group: 'Definition (lighting-dependent)', label: 'Jawline definition', lo: 10, hi: 35, unit: '%', unscored: true, low: 'soft jawline', high: 'very sharp jawline', info: 'Brightness step across the jaw edge. Beard, lighting and head tilt all change it.' },
  asymmetry_pct:     { group: 'Symmetry', label: 'Left/right asymmetry', lo: 0, hi: 3, unit: '%', low: '', high: 'noticeably asymmetric', info: 'Everyone has some; under 3% is very symmetric. Head turn inflates it.' },

  ipd_mm:            { group: 'Rough sizes (estimated)', label: 'Pupil distance', unit: ' mm', info: 'Scaled from iris size (11.7 mm). ±5 mm.' },
  cheek_width_mm:    { group: 'Rough sizes (estimated)', label: 'Cheekbone width', unit: ' mm' },
  jaw_width_mm:      { group: 'Rough sizes (estimated)', label: 'Jaw width', unit: ' mm' },
  face_height_mm:    { group: 'Rough sizes (estimated)', label: 'Face height (hairline → chin)', unit: ' mm' },
  midface_height_mm: { group: 'Rough sizes (estimated)', label: 'Midface height (pupils → upper lip)', unit: ' mm' },
};

// ---------- tiny vector helpers
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const n = norm(a); return n ? scale(a, 1 / n) : a; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const deg = (r) => r * 180 / Math.PI;

// Face-aligned frame: x -> subject's left, y -> up, z -> toward camera.
export function frontalFrame(P) {
  const xa = unit(sub(P[I.CHEEK_L], P[I.CHEEK_R]));
  let ya = sub(P[I.FOREHEAD_TOP], P[I.MENTON]);
  ya = unit(sub(ya, scale(xa, dot(ya, xa))));
  const za = cross(xa, ya);
  const origin = P[I.NASION];
  const toFrame = (p) => { const d = sub(p, origin); return [dot(d, xa), dot(d, ya), dot(d, za)]; };
  return {
    F: P.map(toFrame), toFrame,
    yaw: deg(Math.atan2(za[0], -za[2])),
    pitch: deg(Math.atan2(-za[1], -za[2])),
    roll: deg(Math.atan2(xa[1], xa[0])),
  };
}

// ---------- hairline: walk up from the top of the mesh until colour stops matching forehead skin
function rgbToLab8(r, g, b) {  // OpenCV 8-bit Lab scale (L*2.55, a+128, b+128) so thresholds match the Python
  const lin = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (0.412453 * R + 0.357580 * G + 0.180423 * B) / 0.950456;
  const Y = 0.212671 * R + 0.715160 * G + 0.072169 * B;
  const Z = (0.019334 * R + 0.119193 * G + 0.950227 * B) / 1.088754;
  const f = (t) => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const L = Y > 0.008856 ? 116 * Math.cbrt(Y) - 16 : 903.3 * Y;
  return [L * 2.55, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}

export function findHairline(imgData, P2) {
  const { width: w, height: h, data } = imgData;
  const top = P2[I.FOREHEAD_TOP], chin = P2[I.MENTON];
  let up = [top[0] - chin[0], top[1] - chin[1]];
  const faceLen = Math.hypot(up[0], up[1]);
  up = [up[0] / faceLen, up[1] / faceLen];
  const side = [-up[1], up[0]];
  const faceW = Math.hypot(P2[I.CHEEK_L][0] - P2[I.CHEEK_R][0], P2[I.CHEEK_L][1] - P2[I.CHEEK_R][1]);
  const at = (o, t) => [o[0] + up[0] * t, o[1] + up[1] * t];
  const patch = (pt, r = 3) => {
    const x = Math.round(pt[0]), y = Math.round(pt[1]);
    if (x - r < 0 || y - r < 0 || x + r >= w || y + r >= h) return null;
    let s = [0, 0, 0], n = 0;
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
      const i = (yy * w + xx) * 4;
      const lab = rgbToLab8(data[i], data[i + 1], data[i + 2]);
      s[0] += lab[0]; s[1] += lab[1]; s[2] += lab[2]; n++;
    }
    return [s[0] / n, s[1] / n, s[2] / n];
  };
  const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  const hits = [];
  for (const off of [-0.12, 0, 0.12]) {
    const start = [top[0] + side[0] * off * faceW, top[1] + side[1] * off * faceW];
    const refs = [0.03, 0.08, 0.13].map((f) => patch(at(start, -faceLen * f), 5)).filter(Boolean);
    if (!refs.length) continue;
    const skin = [0, 1, 2].map((k) => refs.reduce((s, r) => s + r[k], 0) / refs.length);
    const spread = Math.max(6, ...refs.map((r) => d3(r, skin)));
    const thresh = Math.max(14, 2.5 * spread);
    let run = 0;
    for (let t = 0; t < faceLen * 0.6; t += 1) {
      const c = patch(at(start, t));
      if (!c) break;
      run = d3(c, skin) > thresh ? run + 1 : 0;
      if (run >= 6) { hits.push(at(start, t - 5)); break; }
    }
  }
  if (!hits.length) return null;
  const ds = hits.map((p) => (p[0] - top[0]) * up[0] + (p[1] - top[1]) * up[1]).sort((a, b) => a - b);
  const d = ds[Math.floor(ds.length / 2)];
  return [top[0] + up[0] * d, top[1] + up[1] * d];
}

// ---------- the measurements (F = frontal frame points, hairF = hairline in frame or null)
export function measure(F, hairF) {
  const m = {};
  const d2 = (a, b) => Math.hypot(F[a][0] - F[b][0], F[a][1] - F[b][1]);
  const y = (i) => F[i][1];
  const browY = [...BROW_UP, ...BROW_LO].reduce((s, i) => s + y(i), 0) / (BROW_UP.length + BROW_LO.length);
  const subY = y(I.SUBNASALE), menY = y(I.MENTON);
  const stomY = (y(I.LIP_UP_IN) + y(I.LIP_LO_IN)) / 2;
  const cheek = d2(I.CHEEK_R, I.CHEEK_L);

  if (hairF) {
    const upr = hairF[1] - browY, mid = browY - subY, lo = subY - menY, tot = upr + mid + lo;
    if (upr > 0 && tot > 0) {
      m.upper_third_pct = 100 * upr / tot;
      m.middle_third_pct = 100 * mid / tot;
      m.lower_third_pct = 100 * lo / tot;
      m.face_w_to_h = cheek / (hairF[1] - menY);
    }
  }
  if (m.upper_third_pct === undefined) m.mid_to_lower = (browY - subY) / (subY - menY);

  m.philtrum_to_chin = (subY - stomY) / (stomY - menY);
  m.fwhr = cheek / (browY - y(I.LIP_TOP));
  m.jaw_to_cheek = d2(I.JAW_R, I.JAW_L) / cheek;
  m.forehead_to_cheek = d2(I.TEMP_R, I.TEMP_L) / cheek;

  const ipd = d2(I.R_IRIS, I.L_IRIS);
  const eyeR = d2(I.R_OUT, I.R_IN), eyeL = d2(I.L_IN, I.L_OUT), eyeW = (eyeR + eyeL) / 2;
  const icd = d2(I.R_IN, I.L_IN);
  m.esr = ipd / cheek;
  m.intercanthal_to_eye = icd / eyeW;
  m.eye_to_face_width = eyeW / cheek;
  m.eye_aspect = (d2(I.R_TOP, I.R_BOT) / eyeR + d2(I.L_TOP, I.L_BOT) / eyeL) / 2;

  const tilt = (inner, outer) => deg(Math.atan2(F[outer][1] - F[inner][1], Math.abs(F[outer][0] - F[inner][0])));
  m.canthal_tilt_right_deg = tilt(I.R_IN, I.R_OUT);
  m.canthal_tilt_left_deg = tilt(I.L_IN, I.L_OUT);
  m.canthal_tilt_deg = (m.canthal_tilt_right_deg + m.canthal_tilt_left_deg) / 2;

  const noseW = d2(I.NOSE_R, I.NOSE_L), mouthW = d2(I.MOUTH_R, I.MOUTH_L);
  m.nose_to_intercanthal = noseW / icd;
  m.mouth_to_nose = mouthW / noseW;
  m.mouth_to_ipd = mouthW / ipd;
  const upLip = y(I.LIP_TOP) - y(I.LIP_UP_IN), loLip = y(I.LIP_LO_IN) - y(I.LIP_BOT);
  if (upLip > 0) m.lip_lower_to_upper = loLip / upLip;
  const pupilY = (y(I.R_IRIS) + y(I.L_IRIS)) / 2;
  m.midface_ratio = ipd / (pupilY - y(I.LIP_TOP));
  m.nose_len_to_face = (y(I.NASION) - subY) / (y(I.NASION) - menY);

  const midX = MIDLINE.reduce((s, i) => s + F[i][0], 0) / MIDLINE.length;
  const errs = SYM_PAIRS.map(([a, b]) => Math.hypot(2 * midX - F[a][0] - F[b][0], F[a][1] - F[b][1]));
  m.asymmetry_pct = 100 * (errs.reduce((s, e) => s + e, 0) / errs.length) / cheek;

  // brows: lower-brow height above the upper lid (÷ eye width), and brow slope (tail vs head)
  const avgY = (ids) => ids.reduce((s, i) => s + y(i), 0) / ids.length;
  const browR = avgY([46, 53, 52, 65, 55]), browL = avgY([285, 295, 282, 283, 276]);
  m.brow_height = ((browR - y(I.R_TOP)) / eyeR + (browL - y(I.L_TOP)) / eyeL) / 2;
  const slope = (head, tail) => deg(Math.atan2(F[tail][1] - F[head][1], Math.abs(F[tail][0] - F[head][0])));
  m.brow_tilt_deg = (slope(55, 46) + slope(285, 276)) / 2;

  // jaw taper: angle at the chin between the two jaw corners (smaller = sharper V)
  const vR = [F[I.JAW_R][0] - F[I.MENTON][0], F[I.JAW_R][1] - F[I.MENTON][1]];
  const vL = [F[I.JAW_L][0] - F[I.MENTON][0], F[I.JAW_L][1] - F[I.MENTON][1]];
  m.chin_angle_deg = deg(Math.acos((vR[0] * vL[0] + vR[1] * vL[1]) / (Math.hypot(...vR) * Math.hypot(...vL))));

  const iris = (d2(469, 471) + d2(470, 472) + d2(474, 476) + d2(475, 477)) / 4;
  if (iris > 0) {
    const mm = IRIS_MM / iris;
    m.ipd_mm = ipd * mm;
    m.cheek_width_mm = cheek * mm;
    m.jaw_width_mm = d2(I.JAW_R, I.JAW_L) * mm;
    m.midface_height_mm = (pupilY - y(I.LIP_TOP)) * mm;
    if (hairF) m.face_height_mm = (hairF[1] - menY) * mm;
  }
  return m;
}

// Analyse one image. landmarks: MediaPipe normalized list. Returns record.
export function analyseFace(landmarks, w, h, imgData, manualHair) {
  const P = landmarks.map((l) => [l.x * w, l.y * h, l.z * w]);
  const fr = frontalFrame(P);
  const rec = { P, yaw: fr.yaw, pitch: fr.pitch, roll: fr.roll };
  if (Math.abs(fr.yaw) > MAX_POSE || Math.abs(fr.pitch) > MAX_POSE) {
    rec.status = `Skipped: head turned ${Math.round(Math.max(Math.abs(fr.yaw), Math.abs(fr.pitch)))}° (max ${MAX_POSE}°)`;
    return rec;
  }
  let hp = manualHair || (imgData ? findHairline(imgData, P) : null);
  rec.hairline = hp;
  rec.hairSource = manualHair ? 'manual' : hp ? 'auto' : 'not found';
  const hairF = hp ? fr.toFrame([hp[0], hp[1], P[I.FOREHEAD_TOP][2]]) : null;
  rec.metrics = { ...measure(fr.F, hairF), ...(imgData ? imageReads(P, imgData) : {}) };
  rec.weight = Math.cos(fr.yaw * Math.PI / 180) * Math.cos(fr.pitch * Math.PI / 180);
  rec.status = 'ok';
  return rec;
}

// Pose-weighted median across photos.
export function summarise(records) {
  const ok = records.filter((r) => r.status === 'ok');
  const keys = [...new Set(ok.flatMap((r) => Object.keys(r.metrics)))];
  const out = {};
  for (const k of keys) {
    const pairs = ok.filter((r) => k in r.metrics).map((r) => [r.metrics[k], r.weight]).sort((a, b) => a[0] - b[0]);
    const total = pairs.reduce((s, p) => s + p[1], 0);
    let c = 0, med = pairs[pairs.length - 1][0];
    for (const [v, wt] of pairs) { c += wt; if (c >= total / 2) { med = v; break; } }
    out[k] = { value: med, min: pairs[0][0], max: pairs[pairs.length - 1][0], n: pairs.length };
  }
  return out;
}

// ideal | near | off  (+ direction word)
export function rate(key, v) {
  const d = METRICS[key];
  if (!d || d.lo === undefined) return null;
  if (v >= d.lo && v <= d.hi) return { tier: 'ideal', text: d.unscored ? 'Typical' : 'Ideal' };
  const band = Math.max(d.hi - d.lo, Math.abs(d.hi) * 0.06);
  const below = v < d.lo;
  const gap = below ? d.lo - v : v - d.hi;
  const word = below ? d.low : d.high;
  return { tier: gap <= band ? 'near' : 'off', text: (gap <= band ? 'Slightly ' : '') + (word || (below ? 'low' : 'high')) };
}

// ---------- shading reads (lighting-dependent estimates, not geometry)
function lum(imgData, x, y, r) {
  const { width: w, height: h, data } = imgData;
  x = Math.round(x); y = Math.round(y); r = Math.max(2, Math.round(r));
  let s = 0, n = 0;
  for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
    if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
    const i = (yy * w + xx) * 4;
    s += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++;
  }
  return n ? s / n : null;
}
const lerp2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function imageReads(P, imgData) {
  const faceW = Math.hypot(P[I.CHEEK_L][0] - P[I.CHEEK_R][0], P[I.CHEEK_L][1] - P[I.CHEEK_R][1]);
  const r = faceW * 0.035, out = {};
  // cheek hollowness: darkest patch below the cheekbone vs the cheekbone highlight
  const side = (bone, jaw, mouth, highs) => {
    const hv = highs.map((i) => lum(imgData, P[i][0], P[i][1], r)).filter((x) => x !== null);
    const hi = hv.length ? Math.max(...hv) : null;
    if (!hi) return null;
    let lo = Infinity;
    for (const target of [jaw, mouth]) for (let t = 0.3; t <= 0.71; t += 0.1) {
      const q = lerp2(P[bone], P[target], t), v = lum(imgData, q[0], q[1], r * 0.8);
      if (v !== null) lo = Math.min(lo, v);
    }
    return lo < Infinity ? Math.max(0, (hi - lo) / hi * 100) : null;
  };
  const cs = [side(116, 172, 61, [116, 117, 123, 50]), side(345, 397, 291, [345, 346, 352, 280])].filter((v) => v !== null);
  if (cs.length) out.cheek_hollow_pct = cs.reduce((a, b) => a + b, 0) / cs.length;
  // jawline definition: brightness step across the lower jaw edge (face vs neck shadow)
  const centre = P[1], contour = [172, 136, 150, 149, 176, 148, 397, 365, 379, 378, 400, 377];
  const cons = contour.map((i) => {
    const a = lum(imgData, ...lerp2(P[i], centre, 0.07), r * 0.6);
    const b = lum(imgData, ...lerp2(P[i], centre, -0.07), r * 0.6);
    return a && b !== null ? Math.abs(a - b) / a * 100 : null;
  }).filter((v) => v !== null);
  if (cons.length) out.jaw_definition_pct = cons.reduce((a, b) => a + b, 0) / cons.length;
  return out;
}

// ---------- scores: how close each ratio sits to its reference band (0-100). Not a beauty rating.
export const CATEGORIES = {
  'Facial thirds': ['upper_third_pct', 'middle_third_pct', 'lower_third_pct', 'mid_to_lower', 'philtrum_to_chin'],
  'Eyes': ['canthal_tilt_deg', 'intercanthal_to_eye', 'esr', 'eye_to_face_width', 'eye_aspect'],
  'Midface & jaw': ['fwhr', 'face_w_to_h', 'midface_ratio', 'jaw_to_cheek', 'forehead_to_cheek'],
  'Nose & lips': ['nose_to_intercanthal', 'nose_len_to_face', 'mouth_to_nose', 'mouth_to_ipd', 'lip_lower_to_upper'],
  'Symmetry': ['asymmetry_pct'],
};
export function metricScore(key, v) {
  const d = METRICS[key];
  if (!d || d.lo === undefined || d.unscored) return null;
  if (v >= d.lo && v <= d.hi) return 100;
  const band = Math.max(d.hi - d.lo, Math.abs(d.hi) * 0.06);
  const gap = (v < d.lo ? d.lo - v : v - d.hi) / band;
  return 100 * Math.exp(-0.75 * gap * gap);
}
export function scores(values) {
  const cats = {};
  for (const [c, keys] of Object.entries(CATEGORIES)) {
    const s = keys.filter((k) => k in values).map((k) => metricScore(k, values[k])).filter((x) => x !== null);
    if (s.length) cats[c] = s.reduce((a, b) => a + b, 0) / s.length;
  }
  const vals = Object.values(cats);
  return { overall: vals.reduce((a, b) => a + b, 0) / vals.length, cats };
}

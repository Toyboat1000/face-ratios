// Face tracking: loads the bundled MediaPipe model with real download progress, then detects locally.
import { FaceLandmarker, FilesetResolver, ImageSegmenter } from './vendor/mediapipe/vision_bundle.mjs';
import { analyseFace } from './analysis.js';

const BASE = new URL('./vendor/mediapipe/', import.meta.url).href;
const MAX_DIM = 1600;
let landmarker = null, loading = null;
const listeners = new Set();
export const progress = { ratio: 0, ready: false, error: null };
export const onProgress = (fn) => { listeners.add(fn); fn(progress); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((f) => f(progress));

const SIZES = { wasm: 13793926, model: 3758596 };   // uncompressed bytes, for the progress bar
async function pull(url, onBytes) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} loading ${url.split('/').pop()}`);
  const reader = res.body.getReader(), parts = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); onBytes(value.length);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

export function load() {
  if (landmarker) return Promise.resolve();
  return loading ||= (async () => {
    progress.error = null;
    let got = 0; const total = SIZES.wasm + SIZES.model;
    const add = (n) => { got += n; progress.ratio = Math.min(0.96, got / total); emit(); };
    const [model] = await Promise.all([
      pull(BASE + 'face_landmarker.task', add),
      pull(BASE + 'wasm/vision_wasm_internal.wasm', add),   // warms the cache for the loader below
    ]);
    const files = await FilesetResolver.forVisionTasks(BASE + 'wasm');
    const make = (delegate) => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'IMAGE', numFaces: 1,
    });
    try { landmarker = await make('GPU'); } catch { landmarker = await make('CPU'); }
    progress.ratio = 1; progress.ready = true; emit();
  })().catch((e) => { loading = null; progress.error = e; emit(); throw e; });
}

export const detect = (canvas) => landmarker?.detect(canvas).faceLandmarks?.[0] || null;

export function toCanvas(src, w, h, max = MAX_DIM, out = document.createElement('canvas')) {
  const s = Math.min(1, max / Math.max(w, h));
  out.width = Math.round(w * s); out.height = Math.round(h * s);
  out.getContext('2d', { willReadFrequently: true }).drawImage(src, 0, 0, out.width, out.height);
  return out;
}

// Hair finder for the try-on. Loaded the first time it is needed.
let segmenter = null, segLoading = null;
export function loadHair() {
  return segLoading ||= (async () => {
    const files = await FilesetResolver.forVisionTasks(BASE + 'wasm');
    segmenter = await ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: await pull(BASE + 'hair_segmenter.tflite', () => {}), delegate: 'CPU' },
      runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false,
    });
  })().catch((e) => { segLoading = null; throw e; });
}
// canvas -> { w, h, data: 0..1 chance that each pixel is hair }
export async function hairMask(canvas) {
  await loadHair();
  const res = segmenter.segment(canvas), m = res.confidenceMasks[res.confidenceMasks.length - 1];
  const out = { w: m.width, h: m.height, data: Float32Array.from(m.getAsFloat32Array()) };
  res.close();
  return out;
}

let nextId = 1;
export function makeItem(canvas, name) {
  const landmarks = detect(canvas);
  if (!landmarks) return null;
  const imgData = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
  const it = { id: nextId++, name, canvas, imgData, landmarks, manualHair: null };
  remeasure(it);
  return it;
}
export function remeasure(it) {
  it.rec = analyseFace(it.landmarks, it.canvas.width, it.canvas.height, it.imgData, it.manualHair);
}

// One file -> list of items (videos give several frames).
export async function readFile(file) {
  if (file.type.startsWith('video/')) return readVideo(file);
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const it = makeItem(toCanvas(bmp, bmp.width, bmp.height), file.name);
  bmp.close();
  return it ? [it] : [];
}
async function readVideo(file, frames = 6) {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(file);
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('unreadable video')); });
    const out = [], dur = Number.isFinite(v.duration) ? v.duration : 1;
    for (let i = 0; i < frames; i++) {
      await new Promise((r) => { v.onseeked = r; v.currentTime = dur * (i + 0.5) / frames; });
      const it = makeItem(toCanvas(v, v.videoWidth, v.videoHeight), `${file.name} ${i + 1}`);
      if (it) out.push(it);
    }
    return out;
  } finally { URL.revokeObjectURL(v.src); }
}

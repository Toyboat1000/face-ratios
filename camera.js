// Live camera with coaching: checks framing on every few frames and captures by itself once everything is right.
import { detect, toCanvas, makeItem, progress } from './engine.js';
import { frontalFrame, IDX } from './analysis.js';

const NEED = 5;                 // frames averaged per scan
const HOLD_MS = 700;            // must stay lined up this long before capture starts

export function createCamera({ video, onHint, onProgress, onDone }) {
  let stream = null, facing = 'user', alive = false, timer = 0, goodSince = 0, shots = [], force = false;
  const small = document.createElement('canvas');

  async function start(face = facing) {
    stop(); facing = face; shots = []; goodSince = 0; force = false; onProgress(0);
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    alive = true;
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!alive) return s.getTracks().forEach((t) => t.stop());     // closed while the permission prompt was open
    stream = s; video.srcObject = s;
    video.classList.toggle('mirror', facing === 'user');
    await video.play();
    tick();
  }
  function stop() {
    alive = false; clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null;
  }

  // Returns null when framing is good, otherwise what to do about it.
  function check(lm) {
    if (!lm) return 'Put your face in the oval';
    const w = small.width, h = small.height, P = lm.map((l) => [l.x * w, l.y * h, l.z * w]);
    const W = video.clientWidth, H = video.clientHeight, s = Math.max(W / w, H / h);    // object-fit: cover
    const sx = (x) => (x - w / 2) * s + W / 2, sy = (y) => (y - h / 2) * s + H / 2;
    const guide = guideRect(W, H);
    const cx = sx((P[IDX.CHEEK_R][0] + P[IDX.CHEEK_L][0]) / 2), cy = sy((P[IDX.FOREHEAD_TOP][1] + P[IDX.MENTON][1]) / 2);
    const fh = Math.hypot(P[10][0] - P[152][0], P[10][1] - P[152][1]) * s;
    if (fh < guide.ry * 1.15) return 'Move closer';
    if (fh > guide.ry * 2) return 'Move back a little';
    const dx = facing === 'user' ? W - cx : cx;
    if (Math.abs(dx - guide.cx) > guide.rx * .32 || Math.abs(cy - guide.cy) > guide.ry * .3) return 'Centre your face';
    const f = frontalFrame(P);
    if (Math.abs(f.roll) > 9) return 'Level your head';
    if (Math.abs(f.yaw) > 11 || Math.abs(f.pitch) > 22) return 'Look straight ahead';
    if (brightness(P) < 52) return 'Find more light';
    return null;
  }
  function brightness(P) {
    const g = small.getContext('2d', { willReadFrequently: true });
    const x = Math.max(0, Math.round(P[IDX.CHEEK_R][0])), y = Math.max(0, Math.round(P[IDX.FOREHEAD_TOP][1]));
    const w = Math.min(small.width - x, Math.round(P[IDX.CHEEK_L][0]) - x), h = Math.min(small.height - y, Math.round(P[IDX.MENTON][1]) - y);
    if (w < 2 || h < 2) return 0;
    const d = g.getImageData(x, y, w, h).data; let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 64) { s += .2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]; n++; }
    return s / n;
  }
  function tick() {
    if (!alive) return;
    let wait = 110;
    if (!progress.ready) onHint(`Loading face model, ${Math.round(progress.ratio * 100)}%`, 'wait');
    else if (video.videoWidth) {
      const lm = detect(toCanvas(video, video.videoWidth, video.videoHeight, 480, small));
      const issue = check(lm), now = performance.now();
      if ((issue && !force) || !lm) { goodSince = 0; shots = []; onProgress(0); onHint(issue || 'Put your face in the oval', 'fix'); }
      else {
        goodSince ||= now;
        onHint('Hold still', 'good');
        if (force || now - goodSince > HOLD_MS) {
          const it = makeItem(toCanvas(video, video.videoWidth, video.videoHeight), `Camera ${shots.length + 1}`);
          if (it) shots.push(it);
          onProgress(shots.length / NEED); wait = 170;
          if (shots.length >= NEED) { const out = shots; stop(); return onDone(out); }
        }
      }
    }
    timer = setTimeout(tick, wait);
  }
  return {
    start, stop, flip: () => start(facing === 'user' ? 'environment' : 'user'),
    shoot() { force = true; },            // manual shutter: skip the coaching
  };
}

export function guideRect(W, H) {
  const rx = Math.min(W * .37, H * .235);
  return { cx: W / 2, cy: H * .45, rx, ry: rx * 1.36 };
}

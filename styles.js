// The cuts you can try on. Each one says, for any spot on the scalp, how long the hair is and which way it lies.
// Head units: 1 = cheekbone width. x = subject's left, y = up, z = toward the camera.
// u = position on the scalp as a unit vector; top = 0 on the sides, 1 on top; front = 0 at the crown, 1 at the hairline.

const s01 = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const smooth = s01;
const CROWN = [0, .86, -.5];
const radial = (u) => { const d = [u[0] - CROWN[0], (u[1] - CROWN[1]) * .5, u[2] - CROWN[2]], n = Math.hypot(...d) || 1; return d.map((x) => x / n); };
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));

// Returned fields: len, comb (direction), lift (stands up from the scalp), fall (gravity), gap (how far hair sits off the head)
export const STYLES = {
  crop: { name: 'Textured crop', note: 'Short, choppy top pushed forward with faded sides.', fade: .85, clump: .7, messy: .34, guides: 1700,
    at: (u, top, front) => ({ len: lerp(.05, lerp(.17, .23, front), top), comb: mix3([Math.sign(u[0]) * .05, -.9, .2], [u[0] * .25, -.1, 1], top), lift: .5 * top + .1, fall: .42 * top, gap: .04 * top }) },
  mod: { name: 'Mod cut', note: 'Rounded and soft, with a light fringe and sides left long.', fade: 0, clump: .6, messy: .12,
    at: (u, top, front) => ({ len: lerp(.2, lerp(.34, .46, front), top), comb: radial(u), lift: .3 * top + .12, fall: .75, gap: .055 }) },
  curtain: { name: 'Middle part', note: 'Curtains that part in the centre and frame the face.', fade: 0, clump: .62, messy: .1, part: 0,
    at: (u, top, front) => { const s = Math.sign(u[0]) || 1; return { len: lerp(.24, lerp(.42, .6, front), top), comb: mix3([s * .1, -1, -.12], [s, .12, .62], top), lift: .6 * top * front + .15, fall: .62, gap: .06 }; } },
  side: { name: 'Side part', note: 'Combed across from a clean part, with tapered sides.', fade: .55, clump: .55, messy: .05, part: .36,
    at: (u, top) => { const s = u[0] > .36 ? 1 : -1; return { len: lerp(.07, s > 0 ? .13 : .36, top), comb: mix3([0, -1, -.25], [s, s > 0 ? -.4 : .1, -.12], top), lift: s > 0 ? .1 : .42 * top + .05, fall: .22, gap: s > 0 ? .02 : .05 * top + .012 }; } },
  quiff: { name: 'Quiff', note: 'Height at the front, swept up and back.', fade: .7, clump: .6, guides: 1500, messy: .12,
    at: (u, top, front) => ({ len: lerp(.05, lerp(.16, .32, front), top), comb: mix3([0, -.8, -.45], [u[0] * .25, .55, lerp(-.8, -.42, front)], top), lift: lerp(.12, 1.25 * front + .25, top), fall: 0, gap: .02 + .02 * top }) },
  sweep: { name: 'Side-swept fringe', note: 'A longer fringe that falls to one side.', fade: .25, clump: .62, messy: .12,
    at: (u, top, front) => ({ len: lerp(.12, lerp(.3, .48, front), top), comb: mix3([0, -1, -.05], mix3(radial(u), [-.85, 0, .55], front), top), lift: .45 * top + .1, fall: .6, gap: .05 * top + .015 }) },
  messy: { name: 'Messy medium', note: 'Loose, layered and pushed around by hand.', fade: 0, clump: .74, messy: .55, guides: 1200,
    at: (u, top, front) => ({ len: lerp(.19, lerp(.32, .38, front), top), comb: radial(u), lift: .75 * top + .3, fall: .55, gap: .06 }) },
  flow: { name: 'Long layers', note: 'Past the ears to the collar, parted in the centre.', fade: 0, clump: .55, messy: .08, part: 0, long: true,
    at: (u, top, front) => { const s = Math.sign(u[0]) || 1; return { len: lerp(.8, lerp(1, 1.12, front), top), comb: mix3([s * .05, -1, -.25], [s * 1.1, .05, .35], top), lift: .4 * top * front + .06, fall: .95, gap: .035 }; } },
  buzz: { name: 'Buzz cut', note: 'One short length all over.', fade: .3, clump: 0, messy: .1, buzz: true,
    at: () => ({ len: .03, comb: [0, -.3, .2], lift: 1, fall: 0, gap: 0 }) },
};

// Which try-on matches each name used in the plan.
export function styleFor(name) {
  const n = name.toLowerCase();
  if (/buzz/.test(n)) return 'buzz';
  if (/quiff|pompadour|faux/.test(n)) return 'quiff';
  if (/mod cut/.test(n)) return 'mod';
  if (/side-swept|side fringe|angular/.test(n)) return 'sweep';
  if (/curtain|middle part/.test(n)) return 'curtain';
  if (/side part/.test(n)) return 'side';
  if (/crop|fringe forward/.test(n)) return 'crop';
  return 'messy';
}

export const COLORS = {   // sRGB, before the photo's own exposure is applied
  own: ['Your colour', null], black: ['Black', [34, 30, 30]], brown: ['Dark brown', [66, 46, 36]], chestnut: ['Chestnut', [112, 72, 48]],
  blond: ['Blond', [190, 152, 102]], platinum: ['Platinum', [196, 180, 156]], copper: ['Copper', [158, 78, 42]], silver: ['Silver', [160, 160, 162]],
};

// Face shape + haircut guidance. Plain rules (the 4-step formula: thirds, cheekbones, jaw, head shape).

export function faceShape(s) {
  const wh = s.face_w_to_h, jc = s.jaw_to_cheek, fc = s.forehead_to_cheek;
  if (wh === undefined || jc === undefined) return { name: 'Unknown', why: 'Hairline not found. Click your hairline on a photo to measure face height.' };
  if (wh < 0.70) return { name: jc > 0.88 ? 'Oblong (square jaw)' : 'Oblong', why: 'Face is clearly longer than it is wide.' };
  if (wh > 0.82) return jc > 0.88
    ? { name: 'Square', why: 'Wide face with a jaw almost as wide as the cheekbones.' }
    : { name: 'Round', why: 'Wide face with a softer, narrower jaw.' };
  if (jc < 0.76 && fc > 0.88) return { name: 'Heart', why: 'Wide forehead tapering to a narrow jaw.' };
  if (jc < 0.76) return { name: 'Diamond', why: 'Cheekbones are the widest point; jaw and forehead narrower.' };
  if (jc > 0.90) return { name: 'Square', why: 'Jaw nearly as wide as the cheekbones.' };
  return { name: 'Oval', why: 'Balanced length and width with a gently tapered jaw. The most versatile shape.' };
}

const STYLES = {
  Oval: ['Textured crop', 'Medium curtain / middle part', 'Classic side part', 'Mod cut', 'Quiff'],
  Oblong: ['Fringe or curtain bangs', 'Medium length with side fullness', 'Mod cut', 'Textured crop with fringe'],
  Round: ['Quiff or pompadour (height on top)', 'Faux hawk', 'Side part with tight sides', 'Angular fringe'],
  Square: ['Textured crop', 'Messy medium length', 'Side-swept fringe', 'Buzz cut (shows off the jaw)'],
  Heart: ['Medium length with side fringe', 'Tousled medium', 'Curtain bangs', 'Longer sides over the ears'],
  Diamond: ['Fringe forward', 'Textured crop', 'Medium length with fullness at the sides', 'Side-swept'],
};

export function haircut(s, opts) {
  const shape = faceShape(s);
  const key = Object.keys(STYLES).find((k) => shape.name.startsWith(k));
  const steps = [];

  const up = s.upper_third_pct;
  if (up === undefined) steps.push({ t: 'Thirds', d: 'Hairline not measured. Click your hairline on a photo for this step.' });
  else if (up > 36) steps.push({ t: 'Thirds', d: `Upper third is ${up.toFixed(1)}% (tall forehead). A fringe or forward-falling texture covers it; avoid slick-backs.` });
  else if (up < 30) steps.push({ t: 'Thirds', d: `Upper third is ${up.toFixed(1)}% (short forehead). Show it: push-backs, quiffs, middle parts and off-face styles suit you; avoid heavy fringes.` });
  else steps.push({ t: 'Thirds', d: `Upper third is ${up.toFixed(1)}% (balanced). A fringe or an off-face style both work.` });

  const wh = s.face_w_to_h, fw = s.fwhr;
  const narrow = (wh !== undefined && wh < 0.74) || (fw !== undefined && fw < 1.85);
  const wide = (wh !== undefined && wh > 0.80) || (fw !== undefined && fw > 2.05);
  if (narrow) steps.push({ t: 'Cheekbones', d: 'Narrow or long face. Keep some width and hair on the sides; avoid high/skin fades and tall height on top.' });
  else if (wide) steps.push({ t: 'Cheekbones', d: 'Wide midface. Keep the lower sides tight and add height on top; no volume at the cheek line.' });
  else steps.push({ t: 'Cheekbones', d: 'Average width. Moderate sides: a low taper or scissor-cut sides.' });

  const jc = s.jaw_to_cheek;
  if (jc > 0.88) steps.push({ t: 'Jaw', d: `Wide, strong jaw (${jc.toFixed(2)}). Short sides, volume up top.` });
  else if (jc < 0.78) steps.push({ t: 'Jaw', d: `Tapered jaw (${jc.toFixed(2)}). Don't take the lower sides to skin; some weight around the ears balances it.` });
  else steps.push({ t: 'Jaw', d: `Average jaw (${jc.toFixed(2)}). Tidy the upper sides to sharpen the outline.` });

  if (opts.headBack === 'flat') steps.push({ t: 'Head shape', d: 'Flat back of head. Keep length and volume at the crown and back; no high fade at the back.' });
  else if (opts.headBack === 'round') steps.push({ t: 'Head shape', d: 'Rounded back of head. You can go shorter at the back.' });
  else steps.push({ t: 'Head shape', d: 'Not set. Look at a side photo with your hair flat and pick flat or round above.' });

  const extras = [];
  if (s.canthal_tilt_deg < 0) extras.push('Negative canthal tilt: keep fringe weight off the outer eye corners (part it or sweep it).');
  if (opts.texture === 'wavy' || opts.texture === 'curly') extras.push('Wavy/curly hair: ask for it to be cut or checked dry with point cutting. No razor or thinning shears.');
  if (opts.texture === 'straight' && narrow) extras.push('Straight hair on a narrow face: texture paste or sea salt spray helps hold side width.');
  if (opts.glasses) extras.push('Glasses: keep the fringe above the frames and shape the sides around the arms; put them on before the cut is finished.');

  let styles = STYLES[key] || [];
  if (up !== undefined && up < 30) styles = styles.filter((x) => !/^Fringe/.test(x));
  if (narrow) styles = styles.filter((x) => !/Quiff|pompadour|Faux hawk|Buzz/.test(x));
  return { shape, steps, extras, styles };
}

// Grooming / styling moves tied to measured results. Each: { area, title, body }.
export function improvements(v, opts, shapeName) {
  const tips = [];
  const add = (area, title, body) => tips.push({ area, title, body });

  // cheeks
  if (v.cheek_hollow_pct !== undefined) {
    if (v.cheek_hollow_pct < 8) add('Cheeks', 'Bring out the cheekbones',
      'Cheek shadow reads soft. Lower body fat is the biggest lever for visible cheekbones. Stubble that stops just under the cheekbone line adds shadow; sodium and alcohol cause next-day puffiness.');
    else if (v.cheek_hollow_pct > 22) add('Cheeks', 'Cheeks read very hollow',
      'Strong shadow under the cheekbones. Check in soft front light first: harsh side light exaggerates this. Fuller sides in the haircut soften a gaunt look.');
    else add('Cheeks', 'Good cheek definition', 'Visible cheekbone shadow without looking gaunt. Keep beard lines clean so they don\'t cover it.');
  }
  // jaw
  if (v.jaw_definition_pct !== undefined && v.jaw_definition_pct < 10) add('Jawline', 'Sharpen the jaw line',
    'The jaw edge blends into the neck. A short, well-lined beard or stubble along the jaw creates an edge; keep the neckline trimmed one finger above the Adam\'s apple. In photos, push the head slightly forward and down to tighten the neck.');
  else if (v.jaw_definition_pct !== undefined) add('Jawline', 'Clear jaw edge', 'Your jaw separates well from the neck. Keep the neck clean-shaven or tightly lined so it stays crisp.');
  if (v.jaw_to_cheek < 0.78) add('Jawline', 'Add width at the jaw', 'Tapered jaw: a boxed beard or stubble kept fuller at the jaw corners adds width low on the face.');
  if (v.jaw_to_cheek > 0.9) add('Jawline', 'Strong, wide jaw', 'Keep facial hair short at the sides so the jaw angles stay visible; avoid bulky beards that square it further.');

  // lower third / chin
  if (v.philtrum_to_chin > 0.58) add('Chin', 'Balance a shorter chin', 'Chin is short relative to the philtrum. A short beard kept slightly longer at the chin lengthens the lower third.');
  if (v.lower_third_pct > 38) add('Chin', 'Long lower third', 'Keep chin hair short and sides fuller so the face doesn\'t look longer; avoid goatees that add length.');

  // eyes & brows
  if (v.canthal_tilt_deg < 0) add('Eyes', 'Lift negative tilt', 'Outer eye corners sit lower. Keep brow tails groomed but full (don\'t over-pluck the ends), and avoid heavy fringe over the outer corners.');
  else if (v.canthal_tilt_deg >= 2) add('Eyes', 'Positive canthal tilt', 'Outer corners sit higher, a trait people often find attractive. Frame it: keep the fringe above the brows.');
  if (v.brow_height > 0.6) add('Brows', 'High-set brows', 'A high brow gap reads soft and open. Keep the lower brow edge full and untrimmed so the brows sit visually lower.');
  if (v.brow_height < 0.38) add('Brows', 'Low-set brows', 'Low brows give an intense, "hooded" look. Just clean up between the brows; don\'t thin the brow line.');
  if (v.brow_tilt_deg < -4) add('Brows', 'Droopy brow tails', 'Trim only stray hairs under the tail so the brow line lifts toward the outer end.');

  // width / length
  const narrow = v.face_w_to_h < 0.74 || v.fwhr < 1.85;
  if (narrow) add('Face shape', 'Add width, not height', 'Long or narrow face: keep fullness at the sides and avoid tall pompadours or high skin fades, which stretch the face.');
  if (v.face_w_to_h > 0.8) add('Face shape', 'Add height, slim the sides', 'Wide face: tighter sides with height or texture on top lengthen it.');
  if (v.asymmetry_pct > 3) add('Symmetry', 'Use the part', 'Some asymmetry measured. A side part toward the fuller side and an asymmetric fringe disguise it well.');

  // glasses
  const frames = {
    Oval: 'Most frames work: wayfarers, rectangles, rounds. Match frame width to cheekbone width.',
    Oblong: 'Tall frames with a strong top line, or decorative temples, break up the length; avoid narrow, short lenses.',
    Round: 'Angular, rectangular frames that are wider than tall add structure.',
    Square: 'Round and oval frames soften a strong jaw; avoid boxy frames.',
    Heart: 'Bottom-heavy or rimless frames, or light aviators, balance a wider forehead.',
    Diamond: 'Oval or browline frames that are wider than the cheekbones.',
  };
  const fk = Object.keys(frames).find((k) => shapeName?.startsWith(k));
  if (opts.glasses && fk) add('Glasses', 'Frames for your face shape', frames[fk] + ' Have your barber cut the sides with your glasses on.');
  else if (fk) add('Glasses', 'If you wear frames', frames[fk]);

  // texture
  if (opts.texture === 'wavy' || opts.texture === 'curly' || opts.texture === 'coily') add('Hair', 'Styling for your texture',
    'Curl cream or sea salt on damp hair, scrunch, then air-dry or diffuse. Get it cut or checked dry, with point cutting. No razor, no thinning shears.');
  else if (opts.texture === 'straight') add('Hair', 'Styling for straight hair', 'Blow-dry for direction, then matte paste or clay for texture; sea salt spray helps hold side width.');
  return tips;
}

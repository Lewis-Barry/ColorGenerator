import { AA_UI, hexToOklch, oklchToHex, passesContrast, polarityFor, wrapHue } from './color.js';
import { HARMONY_SCHEMES } from './harmony.js';
import { rand, pick } from './random.js';
import { SUPPORT_ROLES, CORE_ROLES } from './roles.js';

const ATTEMPTS_PER_RANGE = 120;
const MIN_DISTANCE = 0.07;

function oklchDistance(hexA, hexB) {
  const a = hexToOklch(hexA);
  const b = hexToOklch(hexB);
  const aRad = (a.h * Math.PI) / 180;
  const bRad = (b.h * Math.PI) / 180;
  return Math.hypot(
    a.l - b.l,
    a.c * Math.cos(aRad) - b.c * Math.cos(bRad),
    a.c * Math.sin(aRad) - b.c * Math.sin(bRad),
  );
}

function sampleSupport({ baseHue, offsets, targetHue, relaxed, mood, rng }) {
  const hue = targetHue ?? baseHue + pick(offsets, rng);
  const h = wrapHue(hue + rand(rng, -5, 5));
  const l = relaxed ? rand(rng, 0.2, 0.92) : rand(rng, 0.28, 0.8);
  let c;
  if (mood) c = mood.chroma * rand(rng, 0.55, 0.95);
  else c = relaxed ? rand(rng, 0.05, 0.16) : rand(rng, 0.06, 0.2);
  return oklchToHex({ l, c, h });
}

function chooseSupport({ used, core, offsets, baseHue, targetHue, index, mood, rng }) {
  const neutral = mood?.chroma === 0;
  let best = null;
  let bestDistance = 0;
  for (let attempt = 0; attempt < 2 * ATTEMPTS_PER_RANGE; attempt++) {
    const relaxed = attempt >= ATTEMPTS_PER_RANGE;
    const hex = sampleSupport({ baseHue, offsets, targetHue, relaxed, mood, rng });
    if (used.has(hex)) continue;
    if (!passesContrast(hex, core.background, AA_UI)) continue;
    if (!passesContrast(hex, core.surface, AA_UI)) continue;
    if (!neutral && hexToOklch(hex).c < (relaxed ? 0.02 : 0.03)) continue;
    const distance = Math.min(...Array.from(used, (other) => oklchDistance(hex, other)));
    if (distance >= MIN_DISTANCE || (relaxed && !mood)) return hex;
    // Near-grey palettes can run out of well-separated colours.
    if (mood && distance > bestDistance) {
      bestDistance = distance;
      best = hex;
    }
  }
  if (best) return best;

  // Last resort only needs to clear the active background check.
  const h = wrapHue(baseHue + offsets[(index + 1) % offsets.length]);
  const light = polarityFor(core.background) === 'light';
  for (let attempt = 0; attempt < 30; attempt++) {
    const l = light ? 0.3 - attempt * 0.01 : 0.71 + attempt * 0.01;
    const hex = oklchToHex({ l, c: neutral ? 0 : 0.09, h });
    if (!used.has(hex) && passesContrast(hex, core.background, AA_UI)) return hex;
  }
  return null;
}

export function completePalette({ size, fixed, core, scheme, baseHue, supportHues, mood, rng }) {
  const { offsets } = HARMONY_SCHEMES[scheme];
  const used = new Set([...Object.values(core), ...Object.values(fixed)]);
  const colours = { ...core };
  const count = Math.max(0, size - CORE_ROLES.length);
  for (const [index, role] of SUPPORT_ROLES.slice(0, count).entries()) {
    const targetHue = supportHues?.[index];
    const hex =
      fixed[role] || chooseSupport({ used, core, offsets, baseHue, targetHue, index, mood, rng });
    colours[role] = hex;
    used.add(hex);
  }
  return colours;
}

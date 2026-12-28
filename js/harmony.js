import { hexToOklch, wrapHue } from './color.js';
import { pick, rand } from './random.js';

export const CANVASES = { light: 'Light UI', dark: 'Dark UI' };

export function canvasLabel(polarity) {
  return CANVASES[polarity] ?? CANVASES.light;
}

export function schemeLabel(scheme) {
  return HARMONY_SCHEMES[scheme]?.label ?? scheme;
}

function harmony(label, offsets) {
  const accentOffsets = offsets.length === 1 ? [...offsets] : offsets.slice(1);
  return { label, offsets, accentOffsets };
}

export const HARMONY_SCHEMES = {
  monochrome: harmony('Monochrome', [0]),
  analogous: harmony('Analogous', [0, 28, -28]),
  complementary: harmony('Complementary', [0, 180]),
  split: harmony('Split-complementary', [0, 150, 210]),
  triadic: harmony('Triadic', [0, 120, 240]),
  tetradic: harmony('Tetradic', [0, 60, 180, 240]),
};

export const SCHEME_KEYS = Object.keys(HARMONY_SCHEMES);

export function resolveHarmony({ fixed, scheme, mood, rng }) {
  const requested = Object.hasOwn(HARMONY_SCHEMES, scheme) ? scheme : null;
  if (mood) {
    const accentHue = fixed.accent
      ? hexToOklch(fixed.accent).h
      : wrapHue(mood.accent + rand(rng, -8, 8));
    return moodAnchors(mood, requested, accentHue);
  }
  const schemeKey = requested ?? pick(SCHEME_KEYS, rng);
  return { schemeKey, ...hueAnchors(fixed, schemeKey, rng) };
}

function moodAnchors(mood, preferredScheme, accentHue) {
  const gap = (a, b) => Math.abs(wrapHue(a - b + 180) - 180);
  const [base, ...others] = mood.companions;
  let best;
  // Fit the harmony to the requested colours, not the other way round.
  for (const schemeKey of preferredScheme ? [preferredScheme] : SCHEME_KEYS) {
    const scheme = HARMONY_SCHEMES[schemeKey];
    for (const offset of scheme.accentOffsets) {
      const baseHue = wrapHue(accentHue - offset);
      const hues = scheme.offsets.map((step) => wrapHue(baseHue + step));
      const nearest = (target) => hues.reduce((a, b) => (gap(a, target) <= gap(b, target) ? a : b));
      const matched = others.map(nearest);
      const error =
        gap(baseHue, base) + others.reduce((sum, hue, i) => sum + gap(matched[i], hue), 0);
      if (!best || error < best.error) {
        const [surfaceHue = accentHue, ...supports] = matched;
        const supportHues = [...supports, baseHue, surfaceHue, accentHue];
        best = { error, schemeKey, baseHue, accentHue, surfaceHue, supportHues };
      }
    }
  }
  return best;
}

function hueAnchors(fixed, schemeKey, rng) {
  const scheme = HARMONY_SCHEMES[schemeKey];
  const accentOffset = pick(scheme.accentOffsets, rng);
  // Surface takes a scheme hue the accent leaves free; schemes with one accent hue share it.
  const spare = scheme.accentOffsets.filter((offset) => offset !== accentOffset);
  const surfaceOffset = spare.length ? pick(spare, rng) : accentOffset;

  if (fixed.accent) {
    const accentHue = hexToOklch(fixed.accent).h;
    const baseHue = wrapHue(accentHue - accentOffset);
    return { baseHue, accentHue, surfaceHue: wrapHue(baseHue + surfaceOffset) };
  }

  let x = 0;
  let y = 0;
  let weightTotal = 0;
  // A locked surface sits off the base hue, so it anchors the base only when nothing else does.
  const anchors = ['background', 'text', 'muted'].filter((role) => fixed[role]);
  for (const role of anchors.length ? anchors : ['surface']) {
    if (!fixed[role]) continue;
    const colour = hexToOklch(fixed[role]);
    const weight = Math.max(0.008, colour.c);
    const radians = (colour.h * Math.PI) / 180;
    x += Math.cos(radians) * weight;
    y += Math.sin(radians) * weight;
    weightTotal += weight;
  }

  const baseHue = weightTotal > 0 ? wrapHue((Math.atan2(y, x) * 180) / Math.PI) : rand(rng, 0, 360);
  return {
    baseHue,
    accentHue: wrapHue(baseHue + accentOffset),
    surfaceHue: wrapHue(baseHue + surfaceOffset),
  };
}

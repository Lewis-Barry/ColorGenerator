import { AA_UI, hexToOklch, oklchToHex, passesContrast, wrapHue } from './color.js';
import { requiredContrast } from './roles.js';
import { rand, pick, shuffle } from './random.js';

const DISTINCT_L = 0.065;
const TEXT = {
  bands: [
    [0.1, 0.42],
    [0.8, 0.985],
  ],
  count: 70,
};
const MOOD_TEXT = {
  bands: [
    [0.16, 0.32],
    [0.91, 0.985],
  ],
  count: 70,
};
const MUTED = {
  bands: [
    [0.38, 0.55],
    [0.66, 0.86],
  ],
  count: 46,
};
const MUTED_FALLBACK = {
  bands: [
    [0.2, 0.38],
    [0.86, 0.92],
  ],
  count: 46,
};
const ACCENT = {
  bands: [
    [0.45, 0.62],
    [0.62, 0.8],
  ],
  count: 60,
};
const ACCENT_FALLBACK = {
  bands: [
    [0.25, 0.45],
    [0.8, 0.93],
  ],
  count: 64,
};

function chromaRange({ colourAccent, role, neutral, mood }) {
  if (colourAccent) return mood ? [mood.chroma * 0.8, mood.chroma * 1.08] : [0.1, 0.24];
  if (neutral) return [0.002, 0.016];
  if (mood) return [0.015, mood.chroma * 0.42];
  return role === 'text' ? [0.003, 0.14] : [0.008, 0.12];
}

function sampleCandidates({ role, hue, recipe, layers, neutral, mood, rng }) {
  const { bands, count } = recipe;
  const candidates = [];
  const seen = new Set();
  const required = requiredContrast(role);
  const colourAccent = role === 'accent' && mood?.chroma !== 0;
  const chroma = chromaRange({ colourAccent, role, neutral, mood });
  for (let index = 0; index < count; index += 1) {
    const band = pick(bands, rng);
    const l = rand(rng, band[0], band[1]);
    const c = rand(rng, chroma[0], chroma[1]);
    const h = wrapHue(hue + rand(rng, -8, 8));
    const hex = oklchToHex({ l, c, h });
    if (seen.has(hex)) continue;
    if (!passesContrast(hex, layers.background, required)) continue;
    if (!passesContrast(hex, layers.surface, required)) continue;
    const actual = hexToOklch(hex);
    if (colourAccent && actual.c < 0.035) continue;
    seen.add(hex);
    candidates.push({ hex, l: actual.l, c: actual.c });
  }
  return candidates;
}

function chooseText({ fixed, hasMuted, text, muted, rng }) {
  if (!hasMuted) {
    const hex = fixed.text || pick(text, rng).hex;
    return { text: hex, muted: hex };
  }
  if (fixed.text && fixed.muted) return { text: fixed.text, muted: fixed.muted };
  if (fixed.muted) {
    const lightness = hexToOklch(fixed.muted).l;
    const distinct = text.filter((item) => Math.abs(item.l - lightness) >= DISTINCT_L);
    if (!distinct.length) return null;
    return { text: pick(distinct, rng).hex, muted: fixed.muted };
  }
  const candidates = fixed.text
    ? [{ hex: fixed.text, l: hexToOklch(fixed.text).l }]
    : shuffle(text, rng);
  for (const candidate of candidates) {
    for (const pool of muted) {
      const distinct = pool.filter((item) => Math.abs(item.l - candidate.l) >= DISTINCT_L);
      if (distinct.length) return { text: candidate.hex, muted: pick(distinct, rng).hex };
    }
  }
  return null;
}

function chooseAccent({ primary, fallback, labels, mood, rng }) {
  const distinct = (item) => item.hex !== labels.text && item.hex !== labels.muted;
  const available = primary.filter(distinct);
  const standsOut = available.filter((item) => passesContrast(item.hex, labels.text, AA_UI));
  let candidates = standsOut;
  if (!candidates.length) candidates = available;
  if (!candidates.length) candidates = fallback.filter(distinct);
  if (!candidates.length) return null;
  if (mood?.chroma) {
    const maxChroma = Math.max(...candidates.map((item) => item.c));
    candidates = candidates.filter((item) => item.c >= maxChroma * 0.95);
  }
  return pick(candidates, rng).hex;
}

export function selectForegrounds({ hasMuted, fixed, layers, harmony, rng, neutral, mood }) {
  const textHue = wrapHue(harmony.baseHue + rand(rng, -6, 6));
  const mutedHue = wrapHue(textHue + rand(rng, -8, 8));
  const accentHue = wrapHue(harmony.accentHue + rand(rng, -5, 5));
  const sample = (role, hue, recipe) =>
    sampleCandidates({ role, hue, recipe, layers, neutral, mood, rng });

  // Sample both primary and fallback pools before drawing any winners.
  const text = fixed.text ? null : sample('text', textHue, mood ? MOOD_TEXT : TEXT);
  if (text?.length === 0) return null;
  const muted = [];
  if (hasMuted && !fixed.muted) {
    muted.push(sample('muted', mutedHue, MUTED), sample('muted', mutedHue, MUTED_FALLBACK));
  }
  const primary = fixed.accent ? null : sample('accent', accentHue, ACCENT);
  const fallback = fixed.accent ? null : sample('accent', accentHue, ACCENT_FALLBACK);
  const labels = chooseText({ fixed, hasMuted, text, muted, rng });
  if (!labels) return null;
  const accent = fixed.accent || chooseAccent({ primary, fallback, labels, mood, rng });
  return accent ? { ...labels, accent } : null;
}

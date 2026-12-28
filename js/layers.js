import { clamp, hexToOklch, oklchToHex, polarityFor, wrapHue } from './color.js';
import { rand } from './random.js';

const LAYER_MIN_L = 0.02;
const TEMPLATE_ATTEMPTS = 5;
const LAYERS = {
  background: {
    light: { lightness: [0.86, 0.975], chroma: [0.006, 0.12] },
    dark: { lightness: [0.155, 0.35], chroma: [0.008, 0.14] },
    mood: { light: [0.89, 0.95], dark: [0.16, 0.24], chromaScale: [0.2, 0.43] },
  },
  surface: {
    light: { lightness: [0.88, 0.996], chroma: [0.004, 0.12] },
    dark: { lightness: [0.238, 0.39], chroma: [0.008, 0.14] },
    mood: { light: [0.96, 0.99], dark: [0.25, 0.325], chromaScale: [0.1, 0.28] },
  },
};

function templateColor({ role, mode, baseHue, rng, avoidHex = null, neutral, mood }) {
  const recipe = LAYERS[role];
  const lightness = mood ? recipe.mood[mode] : recipe[mode].lightness;
  for (let attempt = 0; attempt < TEMPLATE_ATTEMPTS; attempt++) {
    const h = wrapHue(baseHue + rand(rng, -4, 4));
    const l = rand(rng, ...lightness);
    // Draw the tint first even for neutral canvases to preserve seeded sequences.
    let c = mood
      ? mood.chroma * rand(rng, ...recipe.mood.chromaScale)
      : rand(rng, ...recipe[mode].chroma);
    if (neutral) c = rand(rng, 0.002, 0.012);
    const hex = oklchToHex({ l, c, h });
    if (hex !== avoidHex) return hex;
  }
  return null;
}

function companionLayer(baseHex, kind, rng) {
  const source = hexToOklch(baseHex);
  let range = [0.028, 0.045];
  if (source.l < 0.35) range = [0.05, 0.08];
  if (source.l > 0.93) range = [0.022, 0.035];
  const delta = rand(rng, ...range);
  const lighter = Math.min(0.996, source.l + delta);
  const darker = Math.max(0.03, source.l - delta);
  let l = kind === 'surface' ? lighter : darker;
  if (Math.abs(l - source.l) < 0.008) l = kind === 'surface' ? darker : lighter;
  const c = clamp(source.c * rand(rng, 0.72, 1.12) + rand(rng, -0.001, 0.003), 0.003, 0.14);
  const h = wrapHue(source.h + rand(rng, -7, 7));
  return oklchToHex({ l, c, h });
}

export function preferredCanvas({ fixed, hasSurface, mood, rng }) {
  // Keep the initial draw even if a locked colour determines the canvas.
  const probability = (1 + (mood?.tone ?? 0)) / 2;
  const sampled = rng() < probability ? 'light' : 'dark';
  const surface = hasSurface && fixed.surface;
  if (!fixed.background && !surface && fixed.accent) {
    return hexToOklch(fixed.accent).l > 0.58 ? 'dark' : 'light';
  }
  if (fixed.background && (!hasSurface || surface)) return sampled;
  const anchor = fixed.background || surface;
  if (!anchor) return sampled;
  const lightness = hexToOklch(anchor).l;
  if (lightness >= 0.62) return 'light';
  if (lightness <= 0.35) return 'dark';
  return sampled;
}

// When one layer is fixed, alternate nearby colours and independent templates.
function missingLayer({ fixed, slot, requested, baseHue, surfaceHue, neutral, mood, rng }) {
  const role = fixed.background ? 'surface' : 'background';
  const template = (mode) =>
    templateColor({
      role,
      mode,
      baseHue: fixed.background ? surfaceHue : baseHue,
      avoidHex: fixed.background,
      neutral,
      rng,
    });
  if (fixed.background && mood) {
    return templateColor({
      role,
      mode: polarityFor(fixed.background),
      baseHue: surfaceHue,
      avoidHex: fixed.background,
      neutral,
      mood,
      rng,
    });
  }
  if (requested) {
    if (!fixed.background || slot === 1) return template(requested);
  } else {
    if (slot === 1) return template('light');
    if (slot === 2) return template('dark');
  }
  const kind = fixed.background && slot !== 3 ? 'surface' : 'background';
  return companionLayer(fixed.background || fixed.surface, kind, rng);
}

export function chooseLayers({
  fixed,
  hasSurface,
  harmony,
  neutral,
  mood,
  rng,
  mode,
  requested,
  attempt,
  firstHalf,
  tryExtreme,
}) {
  const { baseHue, surfaceHue } = harmony;
  let { background, surface } = fixed;
  if (!hasSurface) {
    background ??= templateColor({ role: 'background', mode, baseHue, rng, neutral, mood });
    surface = background;
  } else if (!background && !surface) {
    background = templateColor({ role: 'background', mode, baseHue, rng, neutral, mood });
    surface = templateColor({
      role: 'surface',
      mode,
      baseHue: surfaceHue,
      rng,
      avoidHex: background,
      neutral,
      mood,
    });
  } else if (!background || !surface) {
    const colour = missingLayer({
      fixed,
      slot: attempt % 4,
      requested,
      baseHue,
      surfaceHue,
      neutral,
      mood: firstHalf ? mood : null,
      rng,
    });
    if (background) surface = colour;
    else background = colour;
  }

  // A locked support can require a brighter white or deeper black than the tint range.
  if (!fixed.background && tryExtreme) {
    const light = mode === 'light';
    background = light ? '#FFFFFF' : '#000000';
    if (hasSurface && !fixed.surface) {
      surface = companionLayer(background, light ? 'background' : 'surface', rng);
    }
  }
  if (!background || !surface) return null;
  if (hasSurface && (!fixed.background || !fixed.surface)) {
    const separation = Math.abs(hexToOklch(background).l - hexToOklch(surface).l);
    if (separation < LAYER_MIN_L) return null;
  }
  return { background, surface };
}

export function fallbackSurface(baseHex, rng) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const hex = companionLayer(baseHex, 'surface', rng);
    if (hex !== baseHex) return hex;
  }
  return oklchToHex({ l: 0.985, c: 0.01, h: hexToOklch(baseHex).h });
}

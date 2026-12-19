// Harmony rules, UI role recipes and the AA-constrained palette generator.

import { AA_LARGE, AA_TEXT, AA_UI, contrastRatio, hexToOklch, oklchToHex, passesContrast } from './color.js';
import { blendMoods } from './mood.js';

export const ROLE_LABELS = {
  background: 'Background',
  text: 'Primary text',
  accent: 'Accent',
  surface: 'Surface',
  muted: 'Muted text',
  'support-1': 'Support 1',
  'support-2': 'Support 2',
  'support-3': 'Support 3',
};

export const CORE_ROLES = ['background', 'text', 'accent', 'surface', 'muted'];
export const ROLE_SLOTS = ['background', 'surface', 'text', 'muted', 'accent'];

export const HARMONY_SCHEMES = {
  monochrome: { label: 'Monochrome', offsets: [0], accentOffsets: [0] },
  analogous: { label: 'Analogous', offsets: [0, 28, -28], accentOffsets: [28, -28] },
  complementary: { label: 'Complementary', offsets: [0, 180], accentOffsets: [180] },
  split: { label: 'Split-complementary', offsets: [0, 150, 210], accentOffsets: [150, 210] },
  triadic: { label: 'Triadic', offsets: [0, 120, 240], accentOffsets: [120, 240] },
  tetradic: { label: 'Tetradic', offsets: [0, 60, 180, 240], accentOffsets: [60, 180, 240] },
};

const SCHEME_KEYS = Object.keys(HARMONY_SCHEMES);
const DISTINCT_L = 0.065;
const LAYER_MIN_L = 0.02; // background and surface closer than this read as one colour
const MAX_ATTEMPTS = 160;

export function createRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = (rng, min, max) => min + (max - min) * rng();
const pick = (items, rng) => items[Math.floor(rng() * items.length)];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrapHue = (hue) => ((hue % 360) + 360) % 360;

export function isCoreRole(role) {
  return CORE_ROLES.includes(role);
}

export function isSupportRole(role) {
  return /^support-[1-3]$/.test(role);
}

export function rolesForSize(size) {
  if (!Number.isInteger(size) || size < 3 || size > 8) {
    throw new Error('Palette size must be between 3 and 8.');
  }
  const coreCount = size === 3 ? 3 : size === 4 ? 4 : 5;
  const supportCount = Math.max(0, size - 5);
  return [
    ...CORE_ROLES.slice(0, coreCount),
    ...Array.from({ length: supportCount }, (_, index) => `support-${index + 1}`),
  ];
}

export function canonicalRoleMap(swatches) {
  const byRole = new Map(swatches.map((swatch) => [swatch.role, swatch]));
  const background = byRole.get('background');
  const text = byRole.get('text');
  return {
    background: background?.id ?? null,
    surface: byRole.get('surface')?.id ?? background?.id ?? null,
    text: text?.id ?? null,
    muted: byRole.get('muted')?.id ?? text?.id ?? null,
    accent: byRole.get('accent')?.id ?? null,
  };
}

export function rotateRoleMap(roleMap, swatches) {
  const ids = swatches.map((swatch) => swatch.id);
  return Object.fromEntries(ROLE_SLOTS.map((role) => {
    const index = ids.indexOf(roleMap[role]);
    if (index < 0) throw new Error(`No swatch assigned to ${role}.`);
    return [role, ids[(index + 1) % ids.length]];
  }));
}

export function activePairs(roleMap, swatches) {
  const byId = new Map(swatches.map((swatch) => [swatch.id, swatch]));
  const definitions = [
    { key: 'text-background', label: 'Primary text on background', fgRole: 'text', bgRole: 'background' },
    { key: 'text-surface', label: 'Primary text on surface', fgRole: 'text', bgRole: 'surface' },
    { key: 'muted-background', label: 'Muted text on background', fgRole: 'muted', bgRole: 'background' },
    { key: 'muted-surface', label: 'Muted text on surface', fgRole: 'muted', bgRole: 'surface' },
    { key: 'accent-background', label: 'Accent on background', fgRole: 'accent', bgRole: 'background', required: AA_UI },
    { key: 'accent-surface', label: 'Accent on surface', fgRole: 'accent', bgRole: 'surface', required: AA_UI },
  ];
  for (const swatch of swatches) {
    if (!isSupportRole(swatch.role)) continue;
    definitions.push({
      key: `${swatch.role}-background`,
      label: `${ROLE_LABELS[swatch.role]} on background`,
      fgId: swatch.id,
      bgRole: 'background',
      required: AA_UI,
    });
  }

  return definitions.map((definition) => {
    const fgSwatch = byId.get(definition.fgId ?? roleMap[definition.fgRole]);
    const bgSwatch = byId.get(roleMap[definition.bgRole]);
    const ratio = fgSwatch && bgSwatch ? contrastRatio(fgSwatch.hex, bgSwatch.hex) : 1;
    const required = definition.required ?? AA_TEXT;
    return {
      ...definition,
      required,
      pass: ratio >= required - 1e-9,
      fgId: fgSwatch?.id ?? null,
      bgId: bgSwatch?.id ?? null,
      fgHex: fgSwatch?.hex ?? '#000000',
      bgHex: bgSwatch?.hex ?? '#FFFFFF',
      ratio,
      bodyPass: ratio >= AA_TEXT - 1e-9,
      largePass: ratio >= AA_LARGE - 1e-9,
      uiPass: ratio >= AA_UI - 1e-9,
    };
  });
}

function constraintsForSize(size) {
  const hasSurface = size >= 4;
  const hasMuted = size >= 5;
  const coreRoles = ['background', 'text', 'accent'];
  const pairs = [
    { fg: 'text', bg: 'background', label: 'Primary text on background', required: AA_TEXT },
    { fg: 'accent', bg: 'background', label: 'Accent on background', required: AA_UI },
  ];
  if (hasSurface) {
    coreRoles.push('surface');
    pairs.push(
      { fg: 'text', bg: 'surface', label: 'Primary text on surface', required: AA_TEXT },
      { fg: 'accent', bg: 'surface', label: 'Accent on surface', required: AA_UI },
    );
  }
  if (hasMuted) {
    coreRoles.push('muted');
    pairs.push(
      { fg: 'muted', bg: 'background', label: 'Muted text on background', required: AA_TEXT },
      { fg: 'muted', bg: 'surface', label: 'Muted text on surface', required: AA_TEXT },
    );
  }
  return { hasSurface, hasMuted, coreRoles, pairs };
}

function polarityFor(hex) {
  return hexToOklch(hex).l >= 0.6 ? 'light' : 'dark';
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
      const error = gap(baseHue, base) + others.reduce((sum, hue, i) => sum + gap(matched[i], hue), 0);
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
  return { baseHue, accentHue: wrapHue(baseHue + accentOffset), surfaceHue: wrapHue(baseHue + surfaceOffset) };
}

function fixedConflictsFor(fixed, pairs) {
  const conflicts = [];
  for (const pair of pairs) {
    if (!fixed[pair.fg] || !fixed[pair.bg]) continue;
    const ratio = contrastRatio(fixed[pair.fg], fixed[pair.bg]);
    if (ratio < pair.required - 1e-9) {
      conflicts.push({
        label: pair.label,
        ratio,
        required: pair.required,
        fgRole: pair.fg,
        bgRole: pair.bg,
      });
    }
  }
  return conflicts;
}

function blockersFromConflicts(conflicts, lockedRoles) {
  const involved = new Set();
  for (const conflict of conflicts) {
    involved.add(conflict.fgRole);
    involved.add(conflict.bgRole);
  }
  return lockedRoles.filter((role) => involved.has(role));
}

function templateColor(role, mode, baseHue, rng, avoidHex = null, neutral = false, mood = null) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const hue = wrapHue(baseHue + rand(rng, -4, 4));
    let l;
    let c;
    if (mood) {
      const light = mode === 'light';
      const background = role === 'background';
      if (light) l = background ? rand(rng, 0.89, 0.95) : rand(rng, 0.96, 0.99);
      else l = background ? rand(rng, 0.16, 0.24) : rand(rng, 0.25, 0.325);
      c = mood.chroma * (background ? rand(rng, 0.2, 0.43) : rand(rng, 0.1, 0.28));
    } else if (role === 'background') {
      if (mode === 'light') {
        l = rand(rng, 0.86, 0.975);
        c = rand(rng, 0.006, 0.12);
      } else {
        l = rand(rng, 0.155, 0.35);
        c = rand(rng, 0.008, 0.14);
      }
    } else if (mode === 'light') {
      l = rand(rng, 0.88, 0.996);
      c = rand(rng, 0.004, 0.12);
    } else {
      l = rand(rng, 0.238, 0.39);
      c = rand(rng, 0.008, 0.14);
    }
    if (neutral) c = rand(rng, 0.002, 0.012);
    const hex = oklchToHex({ l, c, h: hue });
    if (hex !== avoidHex) return hex;
  }
  return null;
}

function companionLayer(baseHex, kind, rng) {
  const source = hexToOklch(baseHex);
  const delta =
    source.l < 0.35 ? rand(rng, 0.05, 0.08) : source.l > 0.93 ? rand(rng, 0.022, 0.035) : rand(rng, 0.028, 0.045);

  let l = kind === 'surface' ? Math.min(0.996, source.l + delta) : Math.max(0.03, source.l - delta);
  if (Math.abs(l - source.l) < 0.008) {
    l = kind === 'surface' ? Math.max(0.03, source.l - delta) : Math.min(0.996, source.l + delta);
  }
  const c = clamp(source.c * rand(rng, 0.72, 1.12) + rand(rng, -0.001, 0.003), 0.003, 0.14);
  const h = wrapHue(source.h + rand(rng, -7, 7));
  return oklchToHex({ l, c, h });
}

function sampleCandidates(role, bands, bgHex, surfaceHex, hue, rng, count, neutral, mood) {
  const candidates = [];
  const seen = new Set();
  const required = role === 'accent' ? AA_UI : AA_TEXT;
  const colourAccent = role === 'accent' && mood?.chroma !== 0;
  let chroma;
  if (colourAccent) chroma = mood ? [mood.chroma * 0.8, mood.chroma * 1.08] : [0.1, 0.24];
  else if (neutral) chroma = [0.002, 0.016];
  else if (mood) chroma = [0.015, mood.chroma * 0.42];
  else chroma = role === 'text' ? [0.003, 0.14] : [0.008, 0.12];

  for (let index = 0; index < count; index += 1) {
    const band = bands[Math.floor(rng() * bands.length)];
    const l = rand(rng, band[0], band[1]);
    const c = rand(rng, chroma[0], chroma[1]);
    const h = wrapHue(hue + rand(rng, -8, 8));
    const hex = oklchToHex({ l, c, h });
    if (seen.has(hex)) continue;
    if (!passesContrast(hex, bgHex, required) || !passesContrast(hex, surfaceHex, required)) continue;
    const actual = hexToOklch(hex);
    if (colourAccent && actual.c < 0.035) continue;
    seen.add(hex);
    candidates.push({ hex, l: actual.l, c: actual.c });
  }
  return candidates;
}

function shuffle(items, rng) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function preferredPick(primary, fallback, filter, rng) {
  for (const pool of [primary, fallback]) {
    const valid = filter ? pool.filter(filter) : pool;
    if (valid.length) return pick(valid, rng);
  }
  return null;
}

function selectForegrounds({ hasMuted, fixed, bgHex, surfaceHex, baseHue, accentHue, rng, neutral, mood }) {
  const textHue = wrapHue(baseHue + rand(rng, -6, 6));
  const mutedHue = wrapHue(textHue + rand(rng, -8, 8));
  const accentHueJittered = wrapHue(accentHue + rand(rng, -5, 5));

  const sample = (role, bands, hue, count) => sampleCandidates(role, bands, bgHex, surfaceHex, hue, rng, count, neutral, mood);
  const textBands = mood ? [[0.16, 0.32], [0.91, 0.985]] : [[0.1, 0.42], [0.8, 0.985]];
  const textPool = fixed.text ? null : sample('text', textBands, textHue, 70);
  if (!fixed.text && textPool.length === 0) return null;

  let mutedPrimary = null;
  let mutedFallback = null;
  if (hasMuted && !fixed.muted) {
    mutedPrimary = sample('muted', [[0.38, 0.55], [0.66, 0.86]], mutedHue, 46);
    mutedFallback = sample('muted', [[0.2, 0.38], [0.86, 0.92]], mutedHue, 46);
  }

  let accentPrimary = null;
  let accentFallback = null;
  if (!fixed.accent) {
    accentPrimary = sample('accent', [[0.45, 0.62], [0.62, 0.8]], accentHueJittered, 60);
    accentFallback = sample('accent', [[0.25, 0.45], [0.8, 0.93]], accentHueJittered, 64);
  }

  let textHex;
  let mutedHex;
  if (fixed.text) textHex = fixed.text;

  if (!hasMuted) {
    if (!fixed.text) textHex = pick(textPool, rng).hex;
    mutedHex = textHex;
  } else if (fixed.text && fixed.muted) {
    mutedHex = fixed.muted;
  } else if (fixed.text) {
    const textL = hexToOklch(fixed.text).l;
    const chosen = preferredPick(mutedPrimary, mutedFallback, (item) => Math.abs(item.l - textL) >= DISTINCT_L, rng);
    if (!chosen) return null;
    mutedHex = chosen.hex;
  } else if (fixed.muted) {
    mutedHex = fixed.muted;
    const mutedL = hexToOklch(mutedHex).l;
    const validText = textPool.filter((item) => Math.abs(item.l - mutedL) >= DISTINCT_L);
    if (!validText.length) return null;
    textHex = pick(validText, rng).hex;
  } else {
    let pair = null;
    for (const textCandidate of shuffle(textPool, rng)) {
      const chosenMuted = preferredPick(
        mutedPrimary,
        mutedFallback,
        (item) => Math.abs(item.l - textCandidate.l) >= DISTINCT_L,
        rng,
      );
      if (chosenMuted) {
        pair = { text: textCandidate, muted: chosenMuted };
        break;
      }
    }
    if (!pair) return null;
    textHex = pair.text.hex;
    mutedHex = pair.muted.hex;
  }

  let accentHex;
  if (fixed.accent) {
    accentHex = fixed.accent;
  } else {
    const excluded = new Set([textHex, mutedHex]);
    const distinct = (item) => !excluded.has(item.hex);
    // Prefer an accent that also stands 3:1 apart from body text, so it never reads as text.
    const standsOut = accentPrimary.filter((item) => distinct(item) && passesContrast(item.hex, textHex, AA_UI));
    const primary = accentPrimary.filter(distinct);
    const candidates = standsOut.length ? standsOut : primary.length ? primary : accentFallback.filter(distinct);
    const maxChroma = mood?.chroma && candidates.length ? Math.max(...candidates.map((item) => item.c)) : 0;
    const preferred = maxChroma ? candidates.filter((item) => item.c >= maxChroma * 0.95) : candidates;
    const chosen = preferred.length ? pick(preferred, rng) : null;
    if (!chosen) return null;
    accentHex = chosen.hex;
  }

  return { text: textHex, muted: mutedHex, accent: accentHex };
}

function solveCore({ size, fixed, rng, preferredScheme = null, preferredPolarity = null, neutral = false, mood = null }) {
  const { hasSurface, hasMuted, coreRoles, pairs } = constraintsForSize(size);
  const lockedRoles = Object.keys(fixed);
  const lockedSupports = lockedRoles.filter(isSupportRole);
  for (const role of lockedSupports) {
    pairs.push({ fg: role, bg: 'background', label: `${ROLE_LABELS[role]} on background`, required: AA_UI });
  }
  const scheme = Object.hasOwn(HARMONY_SCHEMES, preferredScheme) ? preferredScheme : null;
  const anchors = mood
    ? moodAnchors(mood, scheme, fixed.accent ? hexToOklch(fixed.accent).h : wrapHue(mood.accent + rand(rng, -8, 8)))
    : null;
  const schemeKey = anchors?.schemeKey ?? scheme ?? pick(SCHEME_KEYS, rng);
  neutral ||= mood?.chroma === 0;
  const { baseHue, accentHue, surfaceHue } = anchors ?? hueAnchors(fixed, schemeKey, rng);
  const requestedPolarity =
    preferredPolarity === 'light' || preferredPolarity === 'dark' ? preferredPolarity : null;

  const fixedConflicts = fixedConflictsFor(fixed, pairs);
  if (fixedConflicts.length) {
    return {
      ok: false,
      reason: 'conflict',
      conflicts: fixedConflicts,
      blockers: blockersFromConflicts(fixedConflicts, lockedRoles),
      scheme: schemeKey,
    };
  }

  if (requestedPolarity && fixed.background && polarityFor(fixed.background) !== requestedPolarity) {
    return {
      ok: false,
      reason: 'conflict',
      conflicts: [],
      blockers: ['background'],
      scheme: schemeKey,
      polarityConflict: requestedPolarity,
    };
  }

  if (coreRoles.every((role) => fixed[role])) {
    const hexes = {
      background: fixed.background,
      surface: hasSurface ? fixed.surface : fixed.background,
      text: fixed.text,
      muted: hasMuted ? fixed.muted : fixed.text,
      accent: fixed.accent,
    };
    return { ok: true, hexes, scheme: schemeKey, polarity: polarityFor(hexes.background), baseHue };
  }

  let preferred;
  let strictPolarity = false;
  if (requestedPolarity) {
    preferred = requestedPolarity;
    strictPolarity = true;
  } else {
    preferred = rng() < (1 + (mood?.tone ?? 0)) / 2 ? 'light' : 'dark';
    const backgroundsFree = !fixed.background && (!hasSurface || !fixed.surface);
    const backgroundsFixed = Boolean(fixed.background) && (!hasSurface || Boolean(fixed.surface));
    if (backgroundsFree && fixed.accent) {
      preferred = hexToOklch(fixed.accent).l > 0.58 ? 'dark' : 'light';
    } else if (!backgroundsFixed) {
      const anchor = fixed.background || (hasSurface ? fixed.surface : null);
      if (anchor) {
        const lightness = hexToOklch(anchor).l;
        if (lightness >= 0.62) preferred = 'light';
        else if (lightness <= 0.35) preferred = 'dark';
      }
    }
  }

  const half = MAX_ATTEMPTS / 2;
  const oppositeMode = preferred === 'light' ? 'dark' : 'light';

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const mode = strictPolarity || attempt < half ? preferred : oppositeMode;
    let bgHex;
    let surfaceHex;
    let generatedBg = false;
    let generatedSurface = false;

    if (!hasSurface) {
      if (fixed.background) {
        bgHex = fixed.background;
      } else {
        bgHex = templateColor('background', mode, baseHue, rng, null, neutral, mood);
        generatedBg = true;
      }
      surfaceHex = bgHex;
    } else if (fixed.background && fixed.surface) {
      bgHex = fixed.background;
      surfaceHex = fixed.surface;
    } else if (!fixed.background && !fixed.surface) {
      bgHex = templateColor('background', mode, baseHue, rng, null, neutral, mood);
      surfaceHex = templateColor('surface', mode, surfaceHue, rng, bgHex, neutral, mood);
      generatedBg = true;
      generatedSurface = true;
    } else if (fixed.background) {
      bgHex = fixed.background;
      const slot = attempt % 4;
      if (mood && attempt < half) {
        surfaceHex = templateColor('surface', polarityFor(bgHex), surfaceHue, rng, bgHex, neutral, mood);
      } else if (strictPolarity) {
        surfaceHex =
          slot === 1
            ? templateColor('surface', preferred, surfaceHue, rng, bgHex, neutral)
            : companionLayer(bgHex, slot === 3 ? 'background' : 'surface', rng);
      } else if (slot === 1) surfaceHex = templateColor('surface', 'light', surfaceHue, rng, bgHex, neutral);
      else if (slot === 2) surfaceHex = templateColor('surface', 'dark', surfaceHue, rng, bgHex, neutral);
      else surfaceHex = companionLayer(bgHex, slot === 3 ? 'background' : 'surface', rng);
      generatedSurface = true;
    } else {
      surfaceHex = fixed.surface;
      if (strictPolarity) {
        bgHex = templateColor('background', preferred, baseHue, rng, null, neutral);
      } else {
        const slot = attempt % 4;
        if (slot === 1) bgHex = templateColor('background', 'light', baseHue, rng, null, neutral);
        else if (slot === 2) bgHex = templateColor('background', 'dark', baseHue, rng, null, neutral);
        else bgHex = companionLayer(surfaceHex, 'background', rng);
      }
      generatedBg = true;
    }

    // A locked support can require a brighter white or deeper black than the tint range allows.
    if (generatedBg && lockedSupports.length && attempt % half === half - 1) {
      bgHex = mode === 'light' ? '#FFFFFF' : '#000000';
      if (generatedSurface) surfaceHex = companionLayer(bgHex, mode === 'light' ? 'background' : 'surface', rng);
    }
    if (!bgHex || !surfaceHex) continue;
    if (
      hasSurface &&
      (generatedBg || generatedSurface) &&
      Math.abs(hexToOklch(bgHex).l - hexToOklch(surfaceHex).l) < LAYER_MIN_L
    ) {
      continue;
    }

    const layers = { background: bgHex, surface: surfaceHex };
    if (pairs.some(({ fg, bg, required }) => fixed[fg] && !passesContrast(fixed[fg], layers[bg], required))) continue;

    const selection = selectForegrounds({
      hasMuted,
      fixed,
      bgHex,
      surfaceHex,
      baseHue,
      accentHue,
      rng,
      neutral,
      mood,
    });
    if (!selection) continue;

    const hexes = { ...layers, ...selection };
    if (!pairs.every(({ fg, bg, required }) => passesContrast(hexes[fg] ?? fixed[fg], hexes[bg], required))) continue;

    return { ok: true, hexes, scheme: schemeKey, polarity: polarityFor(bgHex), baseHue, supportHues: anchors?.supportHues };
  }

  return {
    ok: false,
    reason: 'conflict',
    conflicts: [],
    blockers: lockedRoles,
    scheme: schemeKey,
  };
}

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

function generateSupportSwatches({ count, fixedSupports, schemeKey, baseHue, rng, coreHexes, mood, supportHues }) {
  const scheme = HARMONY_SCHEMES[schemeKey];
  const { background: bgHex, surface: surfaceHex } = coreHexes;
  const neutralMood = mood?.chroma === 0;
  const visible = (hex) => passesContrast(hex, bgHex, AA_UI) && passesContrast(hex, surfaceHex, AA_UI);
  const used = new Set(Object.values(coreHexes));
  for (const hex of Object.values(fixedSupports)) used.add(hex);

  const supports = [];
  for (let index = 1; index <= count; index += 1) {
    const role = `support-${index}`;
    if (fixedSupports[role]) {
      supports.push({ role, hex: fixedSupports[role] });
      continue;
    }

    let chosen = null;
    let bestDistance = 0;
    for (let attempt = 0; attempt < 240; attempt += 1) {
      const relaxed = attempt >= 120;
      const hue = supportHues?.[index - 1] ?? baseHue + pick(scheme.offsets, rng);
      const h = wrapHue(hue + rand(rng, -5, 5));
      const l = relaxed ? rand(rng, 0.2, 0.92) : rand(rng, 0.28, 0.8);
      const c = mood
        ? mood.chroma * rand(rng, 0.55, 0.95)
        : relaxed ? rand(rng, 0.05, 0.16) : rand(rng, 0.06, 0.2);
      const hex = oklchToHex({ l, c, h });
      if (used.has(hex) || !visible(hex)) continue;
      if (!neutralMood && hexToOklch(hex).c < (relaxed ? 0.02 : 0.03)) continue;
      const distance = Math.min(...Array.from(used, (other) => oklchDistance(hex, other)));
      if (distance >= 0.07 || (relaxed && !mood)) {
        chosen = hex;
        break;
      }
      // A near-grey palette may not have room for three fully separated supports.
      if (mood && distance > bestDistance) {
        bestDistance = distance;
        chosen = hex;
      }
    }

    for (let attempt = 0; attempt < 30 && !chosen; attempt += 1) {
      const hue = wrapHue(baseHue + scheme.offsets[index % scheme.offsets.length]);
      const l = polarityFor(bgHex) === 'light' ? 0.3 - attempt * 0.01 : 0.71 + attempt * 0.01;
      const hex = oklchToHex({ l, c: neutralMood ? 0 : 0.09, h: hue });
      if (!used.has(hex) && passesContrast(hex, bgHex, AA_UI)) chosen = hex;
    }

    supports.push({ role, hex: chosen });
    used.add(chosen);
  }
  return supports;
}

export function generateFresh({ size, rng, scheme, polarity, tint, moods }) {
  const swatches = rolesForSize(size).map((role) => ({ role, locked: false }));
  const result = regenerate({ swatches, rng, scheme, polarity, tint, moods });
  if (!result.ok) throw new Error('A fresh palette could not be generated.');
  return result;
}

export function regenerate({
  swatches,
  size = swatches.length,
  rng = Math.random,
  scheme = null,
  polarity = null,
  tint = null,
  moods = [],
}) {
  if (swatches.length !== size) {
    return {
      ok: false,
      reason: 'conflict',
      conflicts: [],
      blockers: [],
      message: 'The palette size does not match its swatches.',
    };
  }

  const fixed = {};
  for (const swatch of swatches) {
    if (swatch.locked) fixed[swatch.role] = swatch.hex;
  }

  const mood = Object.keys(fixed).some(isCoreRole) ? null : blendMoods(moods);
  const result = solveCore({
    size,
    fixed,
    rng,
    preferredScheme: scheme,
    preferredPolarity: polarity,
    neutral: tint === 'neutral',
    mood,
  });
  if (!result.ok) return result;

  const supports = generateSupportSwatches({
    count: Math.max(0, size - 5),
    fixedSupports: fixed,
    schemeKey: result.scheme,
    baseHue: result.baseHue,
    rng,
    coreHexes: result.hexes,
    mood,
    supportHues: result.supportHues,
  });
  const supportByRole = new Map(supports.map((item) => [item.role, item.hex]));

  return {
    ok: true,
    swatches: swatches.map((swatch) => ({
      ...swatch,
      hex: isSupportRole(swatch.role) ? supportByRole.get(swatch.role) : result.hexes[swatch.role],
    })),
    scheme: result.scheme,
    polarity: result.polarity,
  };
}

function fallbackMuted(textHex, bgHex) {
  const text = hexToOklch(textHex);
  const background = hexToOklch(bgHex);
  const l = clamp(text.l + (background.l - text.l) * 0.36, 0.05, 0.97);
  const c = clamp(Math.max(text.c, 0.018) + 0.012, 0.015, 0.06);
  return oklchToHex({ l, c, h: wrapHue(text.h + 6) });
}

function fallbackSurface(baseHex, rng) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const hex = companionLayer(baseHex, 'surface', rng);
    if (hex !== baseHex) return hex;
  }
  return oklchToHex({ l: 0.985, c: 0.01, h: hexToOklch(baseHex).h });
}

export function addSwatches({ existing, newSize, rng = Math.random, scheme = null, tint = null, moods = [] }) {
  const targetRoles = rolesForSize(newSize);
  const existingRoles = new Set(existing.map((swatch) => swatch.role));
  const missing = targetRoles.filter((role) => !existingRoles.has(role));
  const hasMissingCore = missing.some(isCoreRole);
  const mood = blendMoods(moods);
  const neutral = tint === 'neutral' || mood?.chroma === 0;

  const fixedCore = {};
  const existingSupports = {};
  for (const swatch of existing) {
    if (isCoreRole(swatch.role)) fixedCore[swatch.role] = swatch.hex;
    if (isSupportRole(swatch.role)) existingSupports[swatch.role] = swatch.hex;
  }

  const schemeKey = scheme && HARMONY_SCHEMES[scheme] ? scheme : pick(SCHEME_KEYS, rng);
  const result = hasMissingCore
    ? solveCore({ size: newSize, fixed: fixedCore, rng, preferredScheme: schemeKey, neutral, mood })
    : null;
  const coreHexes = result?.ok ? result.hexes : fixedCore;
  let anchors = result;
  if (!result?.ok) {
    anchors = mood
      ? moodAnchors(mood, schemeKey, hexToOklch(fixedCore.accent).h)
      : hueAnchors(fixedCore, schemeKey, rng);
    // Even an edited palette that already fails contrast can be extended.
    if (missing.includes('surface')) coreHexes.surface = fallbackSurface(coreHexes.background, rng);
    if (missing.includes('muted')) coreHexes.muted = fallbackMuted(coreHexes.text, coreHexes.background);
  }

  const supports = generateSupportSwatches({
    count: Math.max(0, newSize - 5),
    fixedSupports: existingSupports,
    schemeKey,
    baseHue: anchors.baseHue,
    rng,
    coreHexes,
    mood,
    supportHues: anchors.supportHues,
  });
  const supportByRole = new Map(supports.map((item) => [item.role, item.hex]));

  const added = missing.map((role) => ({
    role,
    hex: isSupportRole(role) ? supportByRole.get(role) : coreHexes[role],
  }));

  return { added, scheme: schemeKey, polarity: polarityFor(coreHexes.background) };
}

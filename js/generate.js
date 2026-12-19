// Harmony rules, UI role recipes and the AA-constrained palette generator.

import { AA_LARGE, AA_TEXT, AA_UI, contrastRatio, hexToOklch, oklchToHex, passesContrast } from './color.js';
import { MOOD_COLOURS, pickMoodColour } from './mood.js';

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

function hueAnchors(fixed, schemeKey, rng, moodHue = null) {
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

  const baseHue = weightTotal > 0
    ? wrapHue((Math.atan2(y, x) * 180) / Math.PI)
    : moodHue === null ? rand(rng, 0, 360) : wrapHue(moodHue - accentOffset + rand(rng, -10, 10));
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

function blockersFromConflicts(conflicts, coreRoles) {
  const involved = new Set();
  for (const conflict of conflicts) {
    involved.add(conflict.fgRole);
    involved.add(conflict.bgRole);
  }
  return coreRoles.filter((role) => involved.has(role));
}

function templateColor(role, mode, baseHue, rng, avoidHex = null, neutral = false) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const hue = wrapHue(baseHue + rand(rng, -4, 4));
    let l;
    let c;
    if (role === 'background') {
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

function sampleCandidates(role, bands, bgHex, surfaceHex, hue, rng, count, neutral = false, neutralAccent = false) {
  const candidates = [];
  const seen = new Set();
  const required = role === 'accent' ? AA_UI : AA_TEXT;
  const chroma =
    role === 'accent' && !neutralAccent
      ? [0.1, 0.24]
      : neutral
        ? [0.002, 0.016]
        : role === 'text'
          ? [0.003, 0.14]
          : [0.008, 0.12];

  for (let index = 0; index < count; index += 1) {
    const band = bands[Math.floor(rng() * bands.length)];
    const l = rand(rng, band[0], band[1]);
    const c = rand(rng, chroma[0], chroma[1]);
    const h = wrapHue(hue + rand(rng, -8, 8));
    const hex = oklchToHex({ l, c, h });
    if (seen.has(hex)) continue;
    if (!passesContrast(hex, bgHex, required) || !passesContrast(hex, surfaceHex, required)) continue;
    const actual = hexToOklch(hex);
    if (role === 'accent' && !neutralAccent && actual.c < 0.035) continue;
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

function selectForegrounds({ hasMuted, fixed, bgHex, surfaceHex, baseHue, accentHue, rng, neutral, neutralAccent, vividAccent }) {
  const textHue = wrapHue(baseHue + rand(rng, -6, 6));
  const mutedHue = wrapHue(textHue + rand(rng, -8, 8));
  const accentHueJittered = wrapHue(accentHue + rand(rng, -5, 5));

  const textPool = fixed.text
    ? null
    : sampleCandidates('text', [[0.1, 0.42], [0.8, 0.985]], bgHex, surfaceHex, textHue, rng, 70, neutral);
  if (!fixed.text && textPool.length === 0) return null;

  let mutedPrimary = null;
  let mutedFallback = null;
  if (hasMuted && !fixed.muted) {
    mutedPrimary = sampleCandidates('muted', [[0.38, 0.55], [0.66, 0.86]], bgHex, surfaceHex, mutedHue, rng, 46, neutral);
    mutedFallback = sampleCandidates('muted', [[0.2, 0.38], [0.86, 0.92]], bgHex, surfaceHex, mutedHue, rng, 46, neutral);
  }

  let accentPrimary = null;
  let accentFallback = null;
  if (!fixed.accent) {
    accentPrimary = sampleCandidates('accent', [[0.45, 0.62], [0.62, 0.8]], bgHex, surfaceHex, accentHueJittered, rng, 60, neutral, neutralAccent);
    accentFallback = sampleCandidates('accent', [[0.25, 0.45], [0.8, 0.93]], bgHex, surfaceHex, accentHueJittered, rng, 64, neutral, neutralAccent);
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
    const maxChroma = vividAccent && candidates.length ? Math.max(...candidates.map((item) => item.c)) : 0;
    const preferred = vividAccent ? candidates.filter((item) => item.c >= maxChroma * 0.95) : candidates;
    const chosen = preferred.length ? pick(preferred, rng) : null;
    if (!chosen) return null;
    accentHex = chosen.hex;
  }

  return { text: textHex, muted: mutedHex, accent: accentHex };
}

function solveCore({ size, fixed, rng, preferredScheme = null, preferredPolarity = null, neutral = false, moods = [] }) {
  const { hasSurface, hasMuted, coreRoles, pairs } = constraintsForSize(size);
  const schemeKey =
    preferredScheme && HARMONY_SCHEMES[preferredScheme] ? preferredScheme : pick(SCHEME_KEYS, rng);
  const mood = Object.keys(fixed).length ? null : pickMoodColour(moods, rng);
  const neutralMood = mood === 'black' || mood === 'white';
  neutral ||= neutralMood;
  const { baseHue, accentHue, surfaceHue } = hueAnchors(fixed, schemeKey, rng, mood ? MOOD_COLOURS[mood].hue : null);
  const requestedPolarity =
    preferredPolarity === 'light' || preferredPolarity === 'dark' ? preferredPolarity : null;

  const fixedConflicts = fixedConflictsFor(fixed, pairs);
  if (fixedConflicts.length) {
    return {
      ok: false,
      reason: 'conflict',
      conflicts: fixedConflicts,
      blockers: blockersFromConflicts(fixedConflicts, coreRoles),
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
    return { ok: true, hexes, scheme: schemeKey, polarity: polarityFor(hexes.background), baseHue, accentHue };
  }

  let preferred;
  let strictPolarity = false;
  if (requestedPolarity) {
    preferred = requestedPolarity;
    strictPolarity = true;
  } else {
    preferred = neutralMood ? (mood === 'black' ? 'dark' : 'light') : rng() < 0.5 ? 'light' : 'dark';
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
    let bgHex;
    let surfaceHex;
    let generatedBg = false;
    let generatedSurface = false;

    if (!hasSurface) {
      if (fixed.background) {
        bgHex = fixed.background;
      } else {
        const mode = strictPolarity ? preferred : attempt < half ? preferred : oppositeMode;
        bgHex = templateColor('background', mode, baseHue, rng, null, neutral);
        generatedBg = true;
      }
      surfaceHex = bgHex;
    } else if (fixed.background && fixed.surface) {
      bgHex = fixed.background;
      surfaceHex = fixed.surface;
    } else if (!fixed.background && !fixed.surface) {
      const mode = strictPolarity ? preferred : attempt < half ? preferred : oppositeMode;
      bgHex = templateColor('background', mode, baseHue, rng, null, neutral);
      surfaceHex = templateColor('surface', mode, surfaceHue, rng, bgHex, neutral);
      generatedBg = true;
      generatedSurface = true;
    } else if (fixed.background) {
      bgHex = fixed.background;
      const slot = attempt % 4;
      if (strictPolarity) {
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

    if (!bgHex || !surfaceHex) continue;
    if (
      hasSurface &&
      (generatedBg || generatedSurface) &&
      Math.abs(hexToOklch(bgHex).l - hexToOklch(surfaceHex).l) < LAYER_MIN_L
    ) {
      continue;
    }

    let fixedForegroundFails = false;
    for (const role of ['text', 'muted', 'accent']) {
      if (role === 'muted' && !hasMuted) continue;
      if (!fixed[role]) continue;
      const required = role === 'accent' ? AA_UI : AA_TEXT;
      if (!passesContrast(fixed[role], bgHex, required) || !passesContrast(fixed[role], surfaceHex, required)) {
        fixedForegroundFails = true;
        break;
      }
    }
    if (fixedForegroundFails) continue;

    const selection = selectForegrounds({
      hasMuted,
      fixed,
      bgHex,
      surfaceHex,
      baseHue,
      accentHue,
      rng,
      neutral,
      neutralAccent: neutralMood,
      vividAccent: Boolean(mood) && !neutralMood,
    });
    if (!selection) continue;

    const hexes = {
      background: bgHex,
      surface: surfaceHex,
      text: selection.text,
      muted: hasMuted ? selection.muted : selection.text,
      accent: selection.accent,
    };

    if (!pairs.every((pair) => contrastRatio(hexes[pair.fg], hexes[pair.bg]) >= pair.required - 1e-9)) continue;

    return { ok: true, hexes, scheme: schemeKey, polarity: polarityFor(bgHex), baseHue, accentHue, neutralMood };
  }

  return {
    ok: false,
    reason: 'conflict',
    conflicts: [],
    blockers: coreRoles.filter((role) => fixed[role]),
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

function generateSupportSwatches({ count, fixedSupports, schemeKey, baseHue, rng, coreHexes, bgHex, surfaceHex, neutralMood = false }) {
  const scheme = HARMONY_SCHEMES[schemeKey];
  const visible = (hex) => passesContrast(hex, bgHex, AA_UI) && passesContrast(hex, surfaceHex, AA_UI);
  const used = new Set(coreHexes);
  for (const hex of Object.values(fixedSupports)) used.add(hex);

  const supports = [];
  for (let index = 1; index <= count; index += 1) {
    const role = `support-${index}`;
    if (fixedSupports[role]) {
      supports.push({ role, hex: fixedSupports[role] });
      continue;
    }

    let chosen = null;
    for (let attempt = 0; attempt < 120 && !chosen; attempt += 1) {
      const hue = wrapHue(baseHue + pick(scheme.offsets, rng) + rand(rng, -5, 5));
      const hex = oklchToHex({ l: rand(rng, 0.28, 0.8), c: neutralMood ? 0 : rand(rng, 0.06, 0.2), h: hue });
      if (used.has(hex) || (!neutralMood && hexToOklch(hex).c < 0.03) || !visible(hex)) continue;
      let tooClose = false;
      for (const other of used) {
        if (oklchDistance(hex, other) < 0.07) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) chosen = hex;
    }

    for (let attempt = 0; attempt < 120 && !chosen; attempt += 1) {
      const hue = wrapHue(baseHue + pick(scheme.offsets, rng) + rand(rng, -5, 5));
      const hex = oklchToHex({ l: rand(rng, 0.2, 0.92), c: neutralMood ? 0 : rand(rng, 0.05, 0.16), h: hue });
      if (!used.has(hex) && (neutralMood || hexToOklch(hex).c >= 0.02) && visible(hex)) chosen = hex;
    }

    for (let attempt = 0; attempt < 30 && !chosen; attempt += 1) {
      const hue = wrapHue(baseHue + scheme.offsets[index % scheme.offsets.length]);
      const hex = oklchToHex({ l: clamp(0.45 + index * 0.08 + attempt * 0.01, 0.3, 0.85), c: neutralMood ? 0 : 0.09, h: hue });
      if (!used.has(hex)) chosen = hex;
    }

    supports.push({ role, hex: chosen });
    used.add(chosen);
  }
  return supports;
}

function coreSwatchHexes(size, hexes) {
  const coreRoles = constraintsForSize(size).coreRoles;
  return new Map(coreRoles.map((role) => [role, hexes[role]]));
}

function assembleSwatches(size, coreHexesByRole, supports) {
  const supportByRole = new Map(supports.map((item) => [item.role, item.hex]));
  return rolesForSize(size).map((role) => ({
    role,
    hex: isSupportRole(role) ? supportByRole.get(role) : coreHexesByRole.get(role),
    locked: false,
  }));
}

export function generateFresh({ size, rng = Math.random, scheme = null, polarity = null, tint = null, moods = [] }) {
  const result = solveCore({
    size,
    fixed: {},
    rng,
    preferredScheme: scheme,
    preferredPolarity: polarity,
    neutral: tint === 'neutral',
    moods,
  });
  if (!result.ok) throw new Error('A fresh palette could not be generated.');

  const supportCount = Math.max(0, size - 5);
  const supports = generateSupportSwatches({
    count: supportCount,
    fixedSupports: {},
    schemeKey: result.scheme,
    baseHue: result.baseHue,
    rng,
    coreHexes: [...coreSwatchHexes(size, result.hexes).values()],
    bgHex: result.hexes.background,
    surfaceHex: result.hexes.surface,
    neutralMood: result.neutralMood,
  });

  return {
    ok: true,
    swatches: assembleSwatches(size, coreSwatchHexes(size, result.hexes), supports),
    scheme: result.scheme,
    polarity: result.polarity,
  };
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
  const fixedSupports = {};
  for (const swatch of swatches) {
    if (isCoreRole(swatch.role) && swatch.locked) fixed[swatch.role] = swatch.hex;
    if (isSupportRole(swatch.role) && swatch.locked) fixedSupports[swatch.role] = swatch.hex;
  }

  const result = solveCore({
    size,
    fixed,
    rng,
    preferredScheme: scheme,
    preferredPolarity: polarity,
    neutral: tint === 'neutral',
    moods,
  });
  if (!result.ok) return result;

  const coreHexes = coreSwatchHexes(size, result.hexes);
  const supports = generateSupportSwatches({
    count: Math.max(0, size - 5),
    fixedSupports,
    schemeKey: result.scheme,
    baseHue: result.baseHue,
    rng,
    coreHexes: [...coreHexes.values()],
    bgHex: result.hexes.background,
    surfaceHex: result.hexes.surface,
    neutralMood: result.neutralMood,
  });
  const supportByRole = new Map(supports.map((item) => [item.role, item.hex]));

  return {
    ok: true,
    swatches: swatches.map((swatch) => ({
      ...swatch,
      hex: isSupportRole(swatch.role) ? supportByRole.get(swatch.role) : coreHexes.get(swatch.role),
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

export function addSwatches({ existing, newSize, rng = Math.random, scheme = null, tint = null }) {
  const targetRoles = rolesForSize(newSize);
  const existingRoles = new Set(existing.map((swatch) => swatch.role));
  const missing = targetRoles.filter((role) => !existingRoles.has(role));
  const hasMissingCore = missing.some(isCoreRole);

  const fixedCore = {};
  const existingSupports = {};
  for (const swatch of existing) {
    if (isCoreRole(swatch.role)) fixedCore[swatch.role] = swatch.hex;
    if (isSupportRole(swatch.role)) existingSupports[swatch.role] = swatch.hex;
  }

  const schemeKey = scheme && HARMONY_SCHEMES[scheme] ? scheme : pick(SCHEME_KEYS, rng);
  let usedScheme = schemeKey;
  let baseHue;
  let polarity;
  let coreHexes = null;

  if (hasMissingCore) {
    const result = solveCore({
      size: newSize,
      fixed: fixedCore,
      rng,
      preferredScheme: schemeKey,
      preferredPolarity: null,
      neutral: tint === 'neutral',
    });

    if (result.ok) {
      usedScheme = result.scheme;
      baseHue = result.baseHue;
      polarity = result.polarity;
      coreHexes = {
        background: result.hexes.background,
        surface: result.hexes.surface,
        text: result.hexes.text,
        muted: result.hexes.muted,
        accent: result.hexes.accent,
      };
    } else {
      const anchors = hueAnchors(fixedCore, schemeKey, rng);
      baseHue = anchors.baseHue;
      coreHexes = { ...fixedCore };
      if (!coreHexes.surface) {
        coreHexes.surface = missing.includes('surface')
          ? fallbackSurface(coreHexes.background, rng)
          : coreHexes.background;
      }
      if (!coreHexes.muted) {
        coreHexes.muted = missing.includes('muted')
          ? fallbackMuted(coreHexes.text, coreHexes.background)
          : coreHexes.text;
      }
      polarity = polarityFor(coreHexes.background);
    }
  } else {
    const anchors = hueAnchors(fixedCore, schemeKey, rng);
    baseHue = anchors.baseHue;
    coreHexes = { ...fixedCore };
    if (!coreHexes.muted) coreHexes.muted = coreHexes.text;
    if (!coreHexes.surface) coreHexes.surface = coreHexes.background;
    polarity = polarityFor(coreHexes.background);
  }

  const supportCount = Math.max(0, newSize - 5);
  const coreValues = ['background', 'text', 'accent', 'surface', 'muted'].map((role) => coreHexes[role]);
  const supports = generateSupportSwatches({
    count: supportCount,
    fixedSupports: existingSupports,
    schemeKey: usedScheme,
    baseHue,
    rng,
    coreHexes: coreValues,
    bgHex: coreHexes.background,
    surfaceHex: coreHexes.surface,
  });
  const supportByRole = new Map(supports.map((item) => [item.role, item.hex]));

  const added = missing.map((role) => ({
    role,
    hex: isSupportRole(role) ? supportByRole.get(role) : coreHexes[role],
  }));

  return { added, scheme: usedScheme, polarity };
}

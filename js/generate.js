import {
  clamp,
  contrastRatio,
  hexToOklch,
  meetsRatio,
  oklchToHex,
  passesContrast,
  polarityFor,
  wrapHue,
} from './color.js';
import { blendMoods } from './mood.js';
import { pick } from './random.js';
import { constraintsForSize, isCoreRole, isSupportRole, rolesForSize } from './roles.js';
import { CANVASES, HARMONY_SCHEMES, resolveHarmony, SCHEME_KEYS } from './harmony.js';
import { chooseLayers, preferredCanvas, fallbackSurface } from './layers.js';
import { selectForegrounds } from './foregrounds.js';
import { completePalette } from './supports.js';

// Keep the public generator entry points available to existing callers.
export { createRng } from './random.js';
export { HARMONY_SCHEMES } from './harmony.js';
export {
  activePairs,
  canonicalRoleMap,
  CORE_ROLES,
  isCoreRole,
  isSupportRole,
  ROLE_LABELS,
  ROLE_SLOTS,
  rolesForSize,
  rotateRoleMap,
} from './roles.js';

const ATTEMPTS_PER_CANVAS = 80;

export function generateFresh({ size, rng, scheme, polarity, tint, moods }) {
  const swatches = rolesForSize(size).map((role) => ({ role, locked: false }));
  const result = regenerate({ swatches, rng, scheme, polarity, tint, moods });
  if (!result.ok) throw new Error('A fresh palette could not be generated.', { cause: result });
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
    scheme,
    polarity,
    neutral: tint === 'neutral',
    mood,
  });
  if (!result.ok) return result;
  const colours = completePalette({
    size,
    fixed,
    core: result.hexes,
    scheme: result.scheme,
    baseHue: result.baseHue,
    supportHues: result.supportHues,
    mood,
    rng,
  });
  return {
    ok: true,
    swatches: swatches.map((swatch) => ({ ...swatch, hex: colours[swatch.role] })),
    scheme: result.scheme,
    polarity: result.polarity,
  };
}

function solveCore({ size, fixed, rng, scheme, polarity, neutral, mood }) {
  const lockedRoles = Object.keys(fixed);
  const lockedSupports = lockedRoles.filter(isSupportRole);
  const { hasSurface, hasMuted, coreRoles, pairs } = constraintsForSize(size, lockedSupports);
  const harmony = resolveHarmony({ fixed, scheme, mood, rng });
  const { schemeKey, baseHue, supportHues } = harmony;
  const requested =
    typeof polarity === 'string' && Object.hasOwn(CANVASES, polarity) ? polarity : null;
  const failure = {
    ok: false,
    reason: 'conflict',
    conflicts: [],
    blockers: lockedRoles,
    scheme: schemeKey,
  };
  const conflicts = fixedConflictsFor(fixed, pairs);
  if (conflicts.length) {
    return { ...failure, conflicts, blockers: blockersFromConflicts(conflicts, lockedRoles) };
  }
  if (requested && fixed.background && polarityFor(fixed.background) !== requested) {
    return { ...failure, blockers: ['background'], polarityConflict: requested };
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

  const preferred = requested ?? preferredCanvas({ fixed, hasSurface, mood, rng });
  const opposite = preferred === 'light' ? 'dark' : 'light';
  const sampling = { fixed, harmony, neutral: neutral || mood?.chroma === 0, mood, rng };
  for (let attempt = 0; attempt < 2 * ATTEMPTS_PER_CANVAS; attempt++) {
    const firstHalf = attempt < ATTEMPTS_PER_CANVAS;
    const mode = requested ?? (firstHalf ? preferred : opposite);
    const lastTry = (attempt + 1) % ATTEMPTS_PER_CANVAS === 0;
    const layers = chooseLayers({
      ...sampling,
      hasSurface,
      mode,
      requested,
      attempt,
      firstHalf,
      tryExtreme: lockedSupports.length > 0 && lastTry,
    });
    if (!layers) continue;
    const blocked = pairs.some(
      ({ fg, bg, required }) => fixed[fg] && !passesContrast(fixed[fg], layers[bg], required),
    );
    if (blocked) continue;
    const foregrounds = selectForegrounds({ ...sampling, hasMuted, layers });
    if (!foregrounds) continue;
    const hexes = { ...layers, ...foregrounds };
    const compliant = pairs.every(({ fg, bg, required }) =>
      passesContrast(hexes[fg] ?? fixed[fg], hexes[bg], required),
    );
    if (!compliant) continue;
    return {
      ok: true,
      hexes,
      scheme: schemeKey,
      polarity: polarityFor(hexes.background),
      baseHue,
      supportHues,
    };
  }
  return failure;
}

function fixedConflictsFor(fixed, pairs) {
  const conflicts = [];
  for (const pair of pairs) {
    if (!fixed[pair.fg] || !fixed[pair.bg]) continue;
    const ratio = contrastRatio(fixed[pair.fg], fixed[pair.bg]);
    if (!meetsRatio(ratio, pair.required)) {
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

export function addSwatches({
  existing,
  newSize,
  rng = Math.random,
  scheme = null,
  tint = null,
  moods = [],
}) {
  const targetRoles = rolesForSize(newSize);
  const existingRoles = new Set(existing.map((swatch) => swatch.role));
  const missing = targetRoles.filter((role) => !existingRoles.has(role));
  const hasMissingCore = missing.some(isCoreRole);
  const mood = blendMoods(moods);
  const neutral = tint === 'neutral';

  const fixedCore = {};
  const existingSupports = {};
  for (const swatch of existing) {
    if (isCoreRole(swatch.role)) fixedCore[swatch.role] = swatch.hex;
    if (isSupportRole(swatch.role)) existingSupports[swatch.role] = swatch.hex;
  }

  const schemeKey = scheme && HARMONY_SCHEMES[scheme] ? scheme : pick(SCHEME_KEYS, rng);
  const result = hasMissingCore
    ? solveCore({ size: newSize, fixed: fixedCore, rng, scheme: schemeKey, neutral, mood })
    : null;
  const coreHexes = result?.ok ? result.hexes : fixedCore;
  let anchors = result;
  if (!result?.ok) {
    anchors = resolveHarmony({ fixed: fixedCore, scheme: schemeKey, mood, rng });
    // Even an edited palette that already fails contrast can be extended.
    if (missing.includes('surface')) coreHexes.surface = fallbackSurface(coreHexes.background, rng);
    if (missing.includes('muted')) {
      coreHexes.muted = fallbackMuted(coreHexes.text, coreHexes.background);
    }
  }

  const colours = completePalette({
    size: newSize,
    fixed: existingSupports,
    core: coreHexes,
    scheme: schemeKey,
    baseHue: anchors.baseHue,
    supportHues: anchors.supportHues,
    mood,
    rng,
  });
  const added = missing.map((role) => ({ role, hex: colours[role] }));
  return { added, scheme: schemeKey, polarity: polarityFor(coreHexes.background) };
}

function fallbackMuted(textHex, bgHex) {
  const text = hexToOklch(textHex);
  const background = hexToOklch(bgHex);
  const l = clamp(text.l + (background.l - text.l) * 0.36, 0.05, 0.97);
  const c = clamp(Math.max(text.c, 0.018) + 0.012, 0.015, 0.06);
  return oklchToHex({ l, c, h: wrapHue(text.h + 6) });
}

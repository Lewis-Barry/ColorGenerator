import { AA_LARGE, AA_TEXT, AA_UI, contrastRatio, meetsRatio } from './color.js';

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

// Insertion order is the order in which swatches are added.
const ROLE_ORDER = Object.keys(ROLE_LABELS);
export const ROLE_SLOTS = ['background', 'surface', 'text', 'muted', 'accent'];
export const CORE_ROLES = ROLE_ORDER.filter((role) => ROLE_SLOTS.includes(role));
const MIN_SIZE = ROLE_ORDER.indexOf('accent') + 1;
export const PALETTE_SIZES = ROLE_ORDER.map((_, i) => i + 1).slice(MIN_SIZE - 1);
export const SUPPORT_ROLES = ROLE_ORDER.slice(CORE_ROLES.length);

export function isCoreRole(role) {
  return CORE_ROLES.includes(role);
}

export function isSupportRole(role) {
  return SUPPORT_ROLES.includes(role);
}

export function rolesForSize(size) {
  if (!PALETTE_SIZES.includes(size)) {
    throw new Error(`Palette size must be between ${MIN_SIZE} and ${ROLE_ORDER.length}.`);
  }
  return ROLE_ORDER.slice(0, size);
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
  return Object.fromEntries(
    ROLE_SLOTS.map((role) => {
      const index = ids.indexOf(roleMap[role]);
      if (index < 0) throw new Error(`No swatch assigned to ${role}.`);
      return [role, ids[(index + 1) % ids.length]];
    }),
  );
}

export function activeColours({ swatches, roleMap }) {
  const byId = new Map(swatches.map(({ id, hex }) => [id, hex]));
  return Object.fromEntries(ROLE_SLOTS.map((role) => [role, byId.get(roleMap[role]) ?? '#000000']));
}

export function requiredContrast(role) {
  return role === 'text' || role === 'muted' ? AA_TEXT : AA_UI;
}

function pairing(fg, bg) {
  return { fg, bg, label: `${ROLE_LABELS[fg]} on ${bg}`, required: requiredContrast(fg) };
}

// Preserve conflict priority as each new layer or text colour is added.
const CORE_PAIRS = [
  pairing('text', 'background'),
  pairing('accent', 'background'),
  pairing('text', 'surface'),
  pairing('accent', 'surface'),
  pairing('muted', 'background'),
  pairing('muted', 'surface'),
];

export function constraintsForSize(size, lockedSupports) {
  const coreRoles = CORE_ROLES.slice(0, size);
  const pairs = CORE_PAIRS.filter(({ fg, bg }) => coreRoles.includes(fg) && coreRoles.includes(bg));
  for (const role of lockedSupports) pairs.push(pairing(role, 'background'));
  return {
    hasSurface: coreRoles.includes('surface'),
    hasMuted: coreRoles.includes('muted'),
    coreRoles,
    pairs,
  };
}

// The table groups foregrounds and includes shared slots even in a three-colour palette.
const TABLE_PAIRS = ['text', 'muted', 'accent'].flatMap((role) =>
  CORE_PAIRS.filter((pair) => pair.fg === role),
);

function checkPair({ fg, bg, label, required }, foreground, background, support = false) {
  const ratio = foreground && background ? contrastRatio(foreground.hex, background.hex) : 1;
  return {
    key: `${fg}-${bg}`,
    label,
    ...(support ? {} : { fgRole: fg }),
    bgRole: bg,
    required,
    pass: meetsRatio(ratio, required),
    fgId: foreground?.id ?? null,
    bgId: background?.id ?? null,
    fgHex: foreground?.hex ?? '#000000',
    bgHex: background?.hex ?? '#FFFFFF',
    ratio,
    bodyPass: meetsRatio(ratio, AA_TEXT),
    largePass: meetsRatio(ratio, AA_LARGE),
    uiPass: meetsRatio(ratio, AA_UI),
  };
}

export function activePairs(roleMap, swatches) {
  const byId = new Map(swatches.map((swatch) => [swatch.id, swatch]));
  const assigned = (role) => byId.get(roleMap[role]);
  const checks = TABLE_PAIRS.map((pair) => checkPair(pair, assigned(pair.fg), assigned(pair.bg)));
  // Supports always use their original swatch, even after rotating simulator roles.
  for (const swatch of swatches) {
    if (!isSupportRole(swatch.role)) continue;
    const pair = pairing(swatch.role, 'background');
    checks.push(checkPair(pair, byId.get(swatch.id), assigned(pair.bg), true));
  }
  return checks;
}

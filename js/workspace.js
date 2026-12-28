import { COLOR_FORMATS, normalizeHex } from './color.js';
import { CANVASES, HARMONY_SCHEMES } from './harmony.js';
import { MOOD_WORDS } from './mood.js';
import { canonicalRoleMap, PALETTE_SIZES, ROLE_LABELS, ROLE_SLOTS, rolesForSize } from './roles.js';

const WORKSPACE_KEY = 'palette-studio.workspace.v1';
const SAVED_KEY = 'palette-studio.saved.v1';

export const DEFAULT_SIZE = 5;
export const TINTS = { neutral: 'Neutral', tinted: 'Tinted' };
export const DEFAULT_SETTINGS = {
  scheme: null,
  polarity: null,
  tint: 'tinted',
  format: 'hex',
  moods: [],
};

export function loadWorkspace() {
  const raw = readStorage(WORKSPACE_KEY);
  const palette = sanitisePaletteData(raw);
  if (!palette) return null;
  return { ...palette, settings: sanitiseSettings(raw.settings) };
}

export function saveWorkspace(palette, settings) {
  writeStorage(WORKSPACE_KEY, { version: 1, ...palette, settings });
  try {
    window.history.replaceState(null, '', paletteHash(palette));
  } catch {
    // Copy link can still build the URL when history writes are blocked.
  }
}

export function loadSavedPalettes() {
  const raw = readStorage(SAVED_KEY);
  if (!Array.isArray(raw)) return [];
  return raw
    .map(sanitiseSaved)
    .filter(Boolean)
    .sort((a, b) => b.savedAt - a.savedAt);
}

export function persistSaved(list) {
  return writeStorage(SAVED_KEY, list);
}

function readStorage(key) {
  try {
    return JSON.parse(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function sanitiseSwatch(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const hex = normalizeHex(raw.hex);
  if (!hex) return null;
  if (typeof raw.role !== 'string' || !Object.hasOwn(ROLE_LABELS, raw.role)) return null;
  if (typeof raw.id !== 'string' || !/^s\d+$/.test(raw.id)) return null;
  return { id: raw.id, hex, role: raw.role, locked: Boolean(raw.locked) };
}

export function sanitiseRoleMap(rawMap, swatches) {
  const ids = new Set(swatches.map((swatch) => swatch.id));
  const canonical = canonicalRoleMap(swatches);
  const map = {};
  for (const role of ROLE_SLOTS) {
    const rawId = rawMap && typeof rawMap === 'object' ? rawMap[role] : null;
    map[role] = ids.has(rawId) ? rawId : canonical[role];
  }
  return map;
}

export function sanitiseSettings(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const validMoods = Array.isArray(raw.moods)
    ? raw.moods.filter((word) => MOOD_WORDS.includes(word))
    : [];
  return {
    scheme: knownOption(HARMONY_SCHEMES, raw.scheme, DEFAULT_SETTINGS.scheme),
    polarity: knownOption(CANVASES, raw.polarity, DEFAULT_SETTINGS.polarity),
    tint: knownOption(TINTS, raw.tint, DEFAULT_SETTINGS.tint),
    format: knownOption(COLOR_FORMATS, raw.format, DEFAULT_SETTINGS.format),
    moods: [...new Set(validMoods)],
  };
}

function knownOption(options, value, fallback = null) {
  return typeof value === 'string' && Object.hasOwn(options, value) ? value : fallback;
}

export function sanitisePaletteData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.swatches)) return null;
  const swatches = raw.swatches.map(sanitiseSwatch);
  if (swatches.some((swatch) => !swatch)) return null;
  if (!PALETTE_SIZES.includes(swatches.length)) return null;
  const expectedRoles = rolesForSize(swatches.length);
  if (!swatches.every((swatch, index) => swatch.role === expectedRoles[index])) return null;
  if (new Set(swatches.map((swatch) => swatch.id)).size !== swatches.length) return null;
  const scheme = knownOption(HARMONY_SCHEMES, raw.scheme);
  if (!scheme) return null;
  const polarity = knownOption(CANVASES, raw.polarity);
  if (!polarity) return null;
  return {
    swatches,
    scheme,
    polarity,
    roleMap: sanitiseRoleMap(raw.roleMap, swatches),
  };
}

function sanitiseSaved(raw) {
  const data = sanitisePaletteData(raw);
  if (!data) return null;
  if (typeof raw.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(raw.id)) return null;
  const savedAt = Number(raw.savedAt);
  if (!Number.isFinite(savedAt)) return null;
  return { ...data, id: raw.id, savedAt };
}

// Share links carry the colours in role order, plus harmony and canvas.
export function paletteHash({ swatches, scheme, polarity }) {
  const colours = swatches.map((swatch) => swatch.hex.slice(1)).join('-');
  return `#c=${colours}&s=${scheme}&p=${polarity}`;
}

export function parsePaletteHash(hash) {
  const params = new URLSearchParams(hash.slice(1));
  const hexes = (params.get('c') ?? '').split('-');
  if (!PALETTE_SIZES.includes(hexes.length)) return null;
  const roles = rolesForSize(hexes.length);
  return sanitisePaletteData({
    swatches: hexes.map((hex, index) => ({
      id: `s${index + 1}`,
      hex,
      role: roles[index],
      locked: false,
    })),
    scheme: params.get('s'),
    polarity: params.get('p'),
  });
}

// Reloading a URL written by this workspace must retain its local locks and rotation.
export function replacesWorkspace(stored, shared) {
  if (!shared) return false;
  if (!stored) return true;
  if (shared.swatches.length !== stored.swatches.length) return true;
  return shared.swatches.some((swatch, index) => swatch.hex !== stored.swatches[index].hex);
}

export function paletteFingerprint(data) {
  const byId = new Map(data.swatches.map((swatch) => [swatch.id, swatch]));
  return JSON.stringify({
    colours: data.swatches.map((swatch) => [swatch.role, swatch.hex]),
    roles: ROLE_SLOTS.map((role) => byId.get(data.roleMap[role])?.role ?? null),
    scheme: data.scheme,
    polarity: data.polarity,
  });
}

export function upsertSaved(list, palette, savedAt, makeId) {
  const fingerprint = paletteFingerprint(palette);
  const previous = list.find((item) => paletteFingerprint(item) === fingerprint);
  const id = previous?.id ?? makeId();
  const snapshot = { id, savedAt, ...snapshotPalette(palette) };
  return [snapshot, ...list.filter((item) => item.id !== id)];
}

export function snapshotPalette({ swatches, scheme, polarity, roleMap }) {
  return {
    swatches: swatches.map((swatch) => ({ ...swatch })),
    scheme,
    polarity,
    roleMap: { ...roleMap },
  };
}

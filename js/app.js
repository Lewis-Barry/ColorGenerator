import { bestOverlayColor, COLOR_FORMATS, formatColor, normalizeHex } from './color.js';
import { limitAdjustment } from './adjust.js';
import { deriveTokens } from './derive.js';
import { MOOD_WORDS } from './mood.js';
import {
  activePairs,
  addSwatches,
  canonicalRoleMap,
  generateFresh,
  HARMONY_SCHEMES,
  regenerate,
  ROLE_LABELS,
  ROLE_SLOTS,
  rolesForSize,
  rotateRoleMap,
} from './generate.js';
import {
  buildAseExport,
  buildCssExport,
  buildJsonExport,
  buildTailwindExport,
  buildTokens,
  formatRatio,
} from './export.js';

const WORKSPACE_KEY = 'palette-studio.workspace.v1';
const SAVED_KEY = 'palette-studio.saved.v1';
const PALETTE_SIZES = [3, 4, 5, 6, 7, 8];
const DEFAULT_SIZE = 5;
const DEFAULT_SETTINGS = { scheme: null, polarity: null, tint: 'tinted', format: 'hex', moods: [] };
const UNDO_LIMIT = 50;
const EXPORTS = {
  css: { build: buildCssExport, file: 'palette-studio.css', mime: 'text/css' },
  tailwind: { build: buildTailwindExport, file: 'palette-studio.tailwind.js', mime: 'text/javascript' },
  json: { build: buildJsonExport, file: 'palette-studio.tokens.json', mime: 'application/json' },
  ase: { build: buildAseExport, file: 'palette-studio.ase', mime: 'application/octet-stream' },
};
const CORE_ROLE_ORDER = ['background', 'text', 'accent', 'surface', 'muted'];

const state = {
  swatches: [],
  scheme: 'analogous',
  polarity: 'light',
  roleMap: {},
  settings: { ...DEFAULT_SETTINGS },
};

let savedPalettes = [];
let nextId = 1;
let simulatorOpen = false;
let simulatorReturnFocus = null;
let pendingConfirm = null;
let lastExport = { text: '', data: '', format: 'css' };
const undoStack = [];
let lastEdit = { id: null, at: 0 };
let toastTimer = null;
let toastHideTimer = null;
let adjustment = null;
const els = {};

const $ = (id) => document.getElementById(id);

// Storage and sanitising

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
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

function sanitiseRoleMap(rawMap, swatches) {
  const ids = new Set(swatches.map((swatch) => swatch.id));
  const canonical = canonicalRoleMap(swatches);
  const map = {};
  for (const role of ROLE_SLOTS) {
    const rawId = rawMap && typeof rawMap === 'object' ? rawMap[role] : null;
    map[role] = ids.has(rawId) ? rawId : canonical[role];
  }
  return map;
}

function sanitiseSettings(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const scheme =
    typeof raw.scheme === 'string' && Object.hasOwn(HARMONY_SCHEMES, raw.scheme) ? raw.scheme : null;
  const polarity = raw.polarity === 'light' || raw.polarity === 'dark' ? raw.polarity : null;
  const tint = raw.tint === 'neutral' ? 'neutral' : 'tinted';
  const format = Object.hasOwn(COLOR_FORMATS, raw.format) ? raw.format : 'hex';
  const moods = Array.isArray(raw.moods) ? [...new Set(raw.moods.filter((word) => MOOD_WORDS.includes(word)))] : [];
  return { scheme, polarity, tint, format, moods };
}

function sanitisePaletteData(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (!Array.isArray(raw.swatches)) return null;
  const swatches = raw.swatches.map(sanitiseSwatch);
  if (swatches.some((swatch) => !swatch)) return null;
  if (!PALETTE_SIZES.includes(swatches.length)) return null;
  const expectedRoles = rolesForSize(swatches.length);
  if (!swatches.every((swatch, index) => swatch.role === expectedRoles[index])) return null;
  if (new Set(swatches.map((swatch) => swatch.id)).size !== swatches.length) return null;
  if (!Object.hasOwn(HARMONY_SCHEMES, raw.scheme)) return null;
  const polarity = raw.polarity === 'dark' ? 'dark' : raw.polarity === 'light' ? 'light' : null;
  if (!polarity) return null;
  return {
    swatches,
    scheme: raw.scheme,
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

function loadSavedPalettes() {
  const raw = readStorage(SAVED_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitiseSaved)
      .filter(Boolean)
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

function saveWorkspace() {
  writeStorage(
    WORKSPACE_KEY,
    JSON.stringify({
      version: 1,
      swatches: state.swatches,
      scheme: state.scheme,
      polarity: state.polarity,
      roleMap: state.roleMap,
      settings: state.settings,
    }),
  );
  try {
    window.history.replaceState(null, '', paletteHash());
  } catch {
    // The share link is still available from Copy link.
  }
}

// Share links carry the colours in role order, plus harmony and canvas.
function paletteHash() {
  const colours = state.swatches.map((swatch) => swatch.hex.slice(1)).join('-');
  return `#c=${colours}&s=${state.scheme}&p=${state.polarity}`;
}

function loadHashPalette() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const hexes = (params.get('c') ?? '').split('-');
  if (!PALETTE_SIZES.includes(hexes.length)) return null;
  const roles = rolesForSize(hexes.length);
  return sanitisePaletteData({
    swatches: hexes.map((hex, index) => ({ id: `s${index + 1}`, hex, role: roles[index], locked: false })),
    scheme: params.get('s'),
    polarity: params.get('p'),
  });
}

function loadWorkspace() {
  const raw = readStorage(WORKSPACE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const data = sanitisePaletteData(parsed);
    if (!data) return null;
    return { ...data, settings: sanitiseSettings(parsed.settings) };
  } catch {
    return null;
  }
}

function makeId() {
  const id = `s${nextId}`;
  nextId += 1;
  return id;
}

function updateNextIdFromSwatches() {
  for (const swatch of state.swatches) {
    const match = /^s(\d+)$/.exec(swatch.id);
    if (match) nextId = Math.max(nextId, Number(match[1]) + 1);
  }
}

function makeSavedId() {
  const unique =
    globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `p-${unique}`;
}

function formatSavedDate(timestamp) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

function paletteFingerprint(data) {
  const byId = new Map(data.swatches.map((swatch) => [swatch.id, swatch]));
  return JSON.stringify({
    colours: data.swatches.map((swatch) => [swatch.role, swatch.hex]),
    roles: ROLE_SLOTS.map((role) => byId.get(data.roleMap[role])?.role ?? null),
    scheme: data.scheme,
    polarity: data.polarity,
  });
}

function currentFingerprint() {
  return paletteFingerprint({
    swatches: state.swatches,
    roleMap: state.roleMap,
    scheme: state.scheme,
    polarity: state.polarity,
  });
}

function isCurrentPaletteSaved() {
  const fingerprint = currentFingerprint();
  return savedPalettes.some((item) => paletteFingerprint(item) === fingerprint);
}

// Palette state helpers

function applyFreshPalette() {
  const fresh = generateFresh({
    size: DEFAULT_SIZE,
    scheme: state.settings.scheme,
    polarity: state.settings.polarity,
    tint: state.settings.tint,
    moods: state.settings.moods,
  });
  state.swatches = fresh.swatches.map((swatch) => ({
    id: makeId(),
    role: swatch.role,
    hex: swatch.hex,
    locked: false,
  }));
  state.scheme = fresh.scheme;
  state.polarity = fresh.polarity;
  state.roleMap = canonicalRoleMap(state.swatches);
  updateNextIdFromSwatches();
}

function adoptPaletteData(data) {
  state.swatches = data.swatches.map((swatch) => ({ ...swatch }));
  state.scheme = data.scheme;
  state.polarity = data.polarity;
  state.roleMap = sanitiseRoleMap(data.roleMap, state.swatches);
  updateNextIdFromSwatches();
}

function swatchById(id) {
  return state.swatches.find((swatch) => swatch.id === id) ?? null;
}

function getChecks() {
  return activePairs(state.roleMap, state.swatches);
}

// Undo

function pushHistory() {
  undoStack.push(
    JSON.stringify({
      swatches: state.swatches,
      scheme: state.scheme,
      polarity: state.polarity,
      roleMap: state.roleMap,
    }),
  );
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  els.undoButton.disabled = false;
}

function undo() {
  const snapshot = undoStack.pop();
  if (!snapshot) return;
  adoptPaletteData(JSON.parse(snapshot));
  els.undoButton.disabled = undoStack.length === 0;
  lastEdit = { id: null, at: 0 };
  renderPalette();
  saveWorkspace();
  showToast('Change undone.');
}

// Toast and clipboard helpers

function topmostOpenDialog() {
  const open = [...document.querySelectorAll('dialog[open]')];
  return open.length > 0 ? open[open.length - 1] : null;
}

function hideToast() {
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  els.toast.classList.remove('is-visible');
  if (typeof els.toast.hidePopover === 'function') {
    try {
      if (els.toast.matches(':popover-open')) els.toast.hidePopover();
    } catch {
      // Nothing to clean up.
    }
  }
}

function showToast(message) {
  els.toast.textContent = message;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);

  if (typeof els.toast.showPopover === 'function') {
    try {
      if (els.toast.matches(':popover-open')) els.toast.hidePopover();
      els.toast.showPopover();
    } catch {
      // The toast still shows as a fixed element if the popover API fails.
    }
  }

  els.toast.classList.remove('is-visible');
  void els.toast.offsetWidth;
  els.toast.classList.add('is-visible');

  toastTimer = setTimeout(() => {
    els.toast.classList.remove('is-visible');
    toastHideTimer = setTimeout(() => {
      if (typeof els.toast.hidePopover === 'function') {
        try {
          if (els.toast.matches(':popover-open')) els.toast.hidePopover();
        } catch {
          // Nothing to clean up.
        }
      }
    }, 220);
  }, 2800);
}

async function copyText(text, successMessage, failureMessage) {
  let copied = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }

  if (!copied) {
    const host = topmostOpenDialog() ?? document.body;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    host.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    textarea.remove();
    if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
  }

  showToast(copied ? successMessage : failureMessage);
}

// Palette rendering

function swatchMarkup(swatch) {
  const label = ROLE_LABELS[swatch.role];
  const overlay = bestOverlayColor(swatch.hex);
  const inverse = overlay === '#000000' ? '#FFFFFF' : '#000000';
  return `<article class="swatch" data-id="${swatch.id}" data-role="${swatch.role}" style="--swatch:${swatch.hex};--on-swatch:${overlay};--on-swatch-inverse:${inverse}">
    <div class="swatch-actions">
      <label class="swatch-button picker-control" title="Pick colour">
        <svg class="icon" aria-hidden="true"><use href="#i-droplet"></use></svg>
        <input class="color-input" type="color" value="${swatch.hex.toLowerCase()}" aria-label="Pick colour for ${label}">
      </label>
      <button class="swatch-button" type="button" data-action="copy" aria-label="Copy hex for ${label}" title="Copy hex">
        <svg class="icon" aria-hidden="true"><use href="#i-copy"></use></svg>
      </button>
      <button class="swatch-button" type="button" data-action="lock" aria-pressed="${swatch.locked}" aria-label="Lock ${label}" title="Lock ${label}">
        <svg class="icon" aria-hidden="true"><use href="#i-${swatch.locked ? 'lock-closed' : 'lock-open'}"></use></svg>
      </button>
    </div>
    <div class="swatch-info">
      <input class="hex-input" type="text" value="${swatch.hex}" maxlength="7" spellcheck="false" autocomplete="off" autocapitalize="characters" aria-label="Hex code for ${label}">
      <span class="role-name" aria-hidden="true">${label}</span>
    </div>
  </article>`;
}

function paintSwatchElement(article, swatch) {
  const overlay = bestOverlayColor(swatch.hex);
  const inverse = overlay === '#000000' ? '#FFFFFF' : '#000000';
  article.style.setProperty('--swatch', swatch.hex);
  article.style.setProperty('--on-swatch', overlay);
  article.style.setProperty('--on-swatch-inverse', inverse);
  const hexInput = article.querySelector('.hex-input');
  if (hexInput) hexInput.value = swatch.hex;
  const colorInput = article.querySelector('.color-input');
  if (colorInput) colorInput.value = swatch.hex.toLowerCase();
}

function paintLockButton(button, locked) {
  if (!button) return;
  button.setAttribute('aria-pressed', String(locked));
  const use = button.querySelector('use');
  if (use) use.setAttribute('href', locked ? '#i-lock-closed' : '#i-lock-open');
}

function updateLockButtons() {
  for (const article of els.palette.querySelectorAll('.swatch')) {
    const swatch = swatchById(article.dataset.id);
    if (swatch) paintLockButton(article.querySelector('[data-action="lock"]'), swatch.locked);
  }
}

function updateToolbarInfo() {
  els.schemeLabel.textContent = HARMONY_SCHEMES[state.scheme]?.label ?? state.scheme;
  els.polarityLabel.textContent = state.polarity === 'dark' ? 'Dark UI' : 'Light UI';
}

function updateStatusBadge() {
  const failing = getChecks().filter((check) => !check.pass).length;
  const hasFailures = failing > 0;
  els.statusBadge.classList.toggle('status-fail', hasFailures);
  els.statusBadge.classList.toggle('status-pass', !hasFailures);
  els.statusIconUse.setAttribute('href', hasFailures ? '#i-alert' : '#i-check');
  els.statusText.textContent = hasFailures
    ? `AA fail: ${failing} ${failing === 1 ? 'pairing' : 'pairings'}`
    : 'AA pass';
  els.statusBadge.setAttribute(
    'aria-label',
    hasFailures
      ? `WCAG 2.2 AA: ${failing} ${failing === 1 ? 'pairing fails' : 'pairings fail'}. Open contrast checks.`
      : 'WCAG 2.2 AA role pairings pass. Open contrast checks.',
  );
}

function refreshAnalysis() {
  updateStatusBadge();
  updateSimulatorContent();
}

function renderPalette() {
  els.palette.innerHTML = state.swatches.map(swatchMarkup).join('');
  els.sizeSelect.value = String(state.swatches.length);
  updateToolbarInfo();
  refreshAnalysis();
}

// Simulator rendering

function mockupMarkup() {
  return `<section class="preview-block" aria-labelledby="market-title">
      <h4 id="market-title" class="preview-label">Supermarket website</h4>
      <div class="preview-page market">
        <div class="preview-promo">Free delivery on orders over £45</div>
        <div class="preview-nav">
          <div class="preview-brand"><span class="market-mark">✳</span> northwind<span class="brand-light">market</span></div>
          <div class="preview-nav-links"><span>Shop all</span><span>Our story</span><span>Recipes</span></div>
          <span class="preview-nav-action">Your basket <span>↗</span></span>
        </div>
        <div class="market-hero">
          <div class="market-copy">
            <h5>Fresh<br>groceries</h5>
            <p>Shop fruit, vegetables and pantry staples for delivery to your door.</p>
            <span class="preview-button">Shop groceries <span>↗</span></span>
          </div>
          <div class="market-art" aria-hidden="true">
            <div class="market-art-ring"></div>
            <div class="market-fruit fruit-one"></div><div class="market-fruit fruit-two"></div>
            <div class="market-leaf leaf-one"></div><div class="market-leaf leaf-two"></div>
            <div class="market-stamp"><span>✳</span></div>
          </div>
        </div>
        <div class="market-bottom">
          <div><strong>Grocery categories</strong></div>
          <div class="market-products">
            <div><span class="product-art product-art-one">✳</span><span>Fruit and vegetables</span></div>
            <div><span class="product-art product-art-two">◒</span><span>Pantry staples</span></div>
            <div><span class="product-art product-art-three">✿</span><span>Snacks</span></div>
          </div>
        </div>
      </div>
    </section>
    <section class="preview-block" aria-labelledby="fizz-title">
      <h4 id="fizz-title" class="preview-label">Sparkling drink website</h4>
      <div class="preview-page fizz">
        <div class="preview-nav fizz-nav">
          <div class="fizz-brand">contoso<span>®</span><small>Fizz Co.</small></div>
          <div class="preview-nav-links"><span>The flavours</span><span>Our story</span><span>Find us</span></div>
          <span class="fizz-nav-pill">Find a shop ↗</span>
        </div>
        <div class="fizz-hero">
          <div class="fizz-copy">
            <h5>Fruit<br><em>fizz</em></h5>
            <p>Contoso Fizz contains fruit juice and sparkling water.</p>
            <span class="preview-button fizz-button">See flavours <span>↗</span></span>
          </div>
          <div class="fizz-art" aria-hidden="true">
            <div class="fizz-orbit orbit-one"></div><div class="fizz-orbit orbit-two"></div>
            <span class="fizz-spark fizz-spark-one">✳</span><span class="fizz-spark fizz-spark-two">✦</span>
            <div class="fizz-can"><span>contoso</span><strong>fizz!</strong></div>
            <div class="fizz-seal">✳</div>
          </div>
        </div>
        <div class="fizz-ticker">Lemon &nbsp; ✳ &nbsp; Raspberry &nbsp; ✳ &nbsp; Orange</div>
      </div>
    </section>
    <section class="preview-block" aria-labelledby="app-title">
      <h4 id="app-title" class="preview-label">Productivity app</h4>
      <div class="preview-page app-preview">
        <div class="app-sidebar">
          <div class="app-brand"><span>✳</span> fabrikam<span class="brand-light">flow</span></div>
          <div class="app-side-item active">◫ &nbsp; Overview</div>
          <div class="app-side-item">▤ &nbsp; My projects</div>
          <div class="app-side-item">◷ &nbsp; Schedule</div>
          <div class="app-side-item">◎ &nbsp; Team</div>
          <div class="app-side-bottom"><span class="app-avatar">A</span><span>Alex Morgan<small>Personal workspace</small></span></div>
        </div>
        <div class="app-main">
          <div class="app-topbar"><span>Workspace &nbsp; / &nbsp; <strong>Overview</strong></span><span>◯ &nbsp; <span class="app-avatar">A</span></span></div>
          <div class="app-content">
            <div class="app-heading"><div><h5>Project activity</h5><p>Tasks and projects for your team.</p></div><span class="preview-button">+ New project</span></div>
            <div class="app-stats">
              <div><span>Active projects</span><strong>08</strong><small>↗ &nbsp; 2 more this month</small></div>
              <div><span>Tasks completed</span><strong>24</strong><small>Last 7 days</small></div>
              <div><span>Tasks on track</span><strong>86%</strong><small>Of 50 open tasks</small></div>
            </div>
            <div class="app-grid">
              <div class="app-card"><div class="app-card-head"><strong>Weekly activity</strong><span>Last 7 days ⌄</span></div><div class="app-chart" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="chart-labels"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div></div>
              <div class="app-card app-projects"><div class="app-card-head"><strong>In progress</strong><span>View all ↗</span></div><div><span class="project-icon">✳</span><span>Brand refresh<small>Design team</small></span><b>72%</b></div><div><span class="project-icon">◈</span><span>Spring launch<small>Marketing</small></span><b>48%</b></div><div><span class="project-icon">◒</span><span>Website updates<small>Product team</small></span><b>30%</b></div></div>
            </div>
          </div>
        </div>
      </div>
    </section>
    <section class="preview-block" aria-labelledby="travel-title">
      <h4 id="travel-title" class="preview-label">Mountain accommodation website</h4>
      <div class="preview-page travel">
        <div class="preview-nav travel-nav">
          <div class="travel-brand"><span>△</span><div>Alpine<small>Ski House</small></div></div>
          <div class="preview-nav-links"><span>Our stays</span><span>The experience</span><span>Our story</span></div>
          <span class="travel-nav-link">Plan your stay ↗</span>
        </div>
        <div class="travel-hero">
          <div class="travel-landscape" aria-hidden="true"><div class="travel-sun"></div><div class="mountain mountain-back"></div><div class="mountain mountain-front"></div><div class="travel-landscape-label">46° 51' N &nbsp; / &nbsp; 09° 31' E</div></div>
          <div class="travel-copy"><h5>Mountain<br><em>stays</em></h5><p>Book a cabin near walking trails and ski slopes.</p><span class="preview-button">Browse cabins <span>↗</span></span></div>
        </div>
        <div class="travel-bottom"><div><strong>Flexible booking</strong></div><p>Choose a stay for a weekend or a week.</p><span>View cabins &nbsp; ↗</span></div>
      </div>
    </section>`;
}

// Previews for palettes with colours beyond the five roles. The accent and up to three
// spare colours become data series, each with a black or white label colour.
function seriesMockupMarkup(hexes) {
  const count = hexes.length;
  const fill = (index, extra = '') =>
    `style="--c:${hexes[index % count]};--on:${bestOverlayColor(hexes[index % count])};${extra}"`;
  const key = (label, index) => `<span class="series-key"><i ${fill(index)}></i>${label}</span>`;

  const categories = ['Bikes', 'Components', 'Clothing', 'Accessories'].slice(0, count);
  const months = [
    ['Jan', [26, 12, 9, 6]],
    ['Feb', [30, 14, 8, 7]],
    ['Mar', [28, 17, 11, 8]],
    ['Apr', [35, 16, 12, 9]],
    ['May', [38, 19, 13, 10]],
    ['Jun', [42, 20, 15, 11]],
  ];
  const totals = categories.map((_, index) => months.reduce((sum, [, units]) => sum + units[index], 0));
  const total = totals.reduce((sum, units) => sum + units, 0);
  let turn = 0;
  const donut = totals
    .map((units, index) => `${hexes[index]} ${turn}% ${(turn += (units / total) * 100)}%`)
    .join(', ');

  const subjects = [['Type', 'Studio 2'], ['Colour', 'Studio 5'], ['Layout', 'Room 18'], ['Motion', 'Lab 4']];
  const timetable = [
    ['09:00', [0, 1, null, 0, 2]],
    ['11:00', [1, null, 3, 1, 0]],
    ['13:00', [null, 2, 0, null, 3]],
    ['15:00', [3, 0, 1, 2, null]],
  ];

  return `<section class="preview-block" aria-labelledby="sales-title">
      <h4 id="sales-title" class="preview-label">Sales dashboard</h4>
      <div class="preview-page">
        <div class="preview-nav">
          <div class="preview-brand"><span class="market-mark">◆</span> adventureworks<span class="brand-light">cycles</span></div>
          <div class="preview-nav-links"><span>Sales</span><span>Stock</span><span>Dealers</span></div>
          <span class="preview-nav-action">January to June <span>⌄</span></span>
        </div>
        <div class="app-content">
          <div class="app-heading"><div><h5>Sales by category</h5><p>Units sold across all dealers.</p></div><span class="preview-button">Export report</span></div>
          <div class="app-grid">
            <div class="app-card">
              <div class="app-card-head"><strong>Monthly sales</strong><span class="series-legend">${categories.map(key).join('')}</span></div>
              <div class="sales-bars" aria-hidden="true">${months
                .map(([, units]) => `<div>${categories.map((_, index) => `<i ${fill(index, `height:${units[index]}%`)}></i>`).join('')}</div>`)
                .join('')}</div>
              <div class="chart-labels">${months.map(([month]) => `<span>${month}</span>`).join('')}</div>
            </div>
            <div class="app-card">
              <div class="app-card-head"><strong>Share of sales</strong><span>${(total * 10).toLocaleString('en-GB')} units</span></div>
              <div class="sales-share">
                <div class="sales-donut" style="background:conic-gradient(${donut})" aria-hidden="true"></div>
                <ul>${categories
                  .map((label, index) => `<li><i ${fill(index)}></i>${label}<b>${Math.round((totals[index] / total) * 100)}%</b></li>`)
                  .join('')}</ul>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
    <section class="preview-block" aria-labelledby="toys-title">
      <h4 id="toys-title" class="preview-label">Toy shop website</h4>
      <div class="preview-page">
        <div class="preview-nav">
          <div class="preview-brand"><span class="market-mark">●</span> tailspin<span class="brand-light">toys</span></div>
          <div class="preview-nav-links"><span>New toys</span><span>Shop by age</span><span>Gift cards</span></div>
          <span class="preview-nav-action">Your basket <span>↗</span></span>
        </div>
        <div class="market-hero">
          <div class="market-copy">
            <h5>Toys for<br>every age</h5>
            <p>Shop building blocks, puzzles and games for children up to 12.</p>
            <span class="preview-button">Shop toys <span>↗</span></span>
          </div>
          <div class="market-art toys-art" aria-hidden="true">
            <i class="toy-roof" ${fill(3)}></i><i class="toy-ball" ${fill(1)}></i>
            <i class="toy-beam" ${fill(2)}></i>
            <i class="toy-block toy-block-one" ${fill(0)}></i><i class="toy-block toy-block-two" ${fill(1)}></i>
          </div>
        </div>
        <div class="toys-ages">
          <strong>Shop by age</strong>
          <div>${['0 to 2 years', '3 to 5 years', '6 to 8 years', '9 to 12 years']
            .map((label, index) => `<span class="series-chip" ${fill(index)}>${label}</span>`)
            .join('')}</div>
        </div>
      </div>
    </section>
    <section class="preview-block" aria-labelledby="classes-title">
      <h4 id="classes-title" class="preview-label">Course timetable</h4>
      <div class="preview-page">
        <div class="preview-nav">
          <div class="preview-brand"><span class="market-mark">▣</span> graphic design <span class="brand-light">institute</span></div>
          <div class="preview-nav-links"><span>Timetable</span><span>Courses</span><span>Library</span></div>
          <span class="preview-nav-action">Week 6 <span>⌄</span></span>
        </div>
        <div class="app-content">
          <div class="app-heading"><div><h5>Your week</h5><p>15 classes from Monday to Friday.</p></div><span class="preview-button">+ Add a class</span></div>
          <div class="timetable">
            <span></span>${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day) => `<b>${day}</b>`).join('')}
            ${timetable
              .map(
                ([time, slots]) =>
                  `<small>${time}</small>${slots
                    .map((slot) => {
                      if (slot === null) return '<div class="timetable-free"></div>';
                      const [subject, room] = subjects[slot % count];
                      return `<div class="timetable-class" ${fill(slot)}>${subject}<small>${room}</small></div>`;
                    })
                    .join('')}`,
              )
              .join('')}
          </div>
        </div>
      </div>
    </section>`;
}

function resultMarkup(pass) {
  return `<span class="result ${pass ? 'result-pass' : 'result-fail'}"><svg class="icon" aria-hidden="true"><use href="#i-${pass ? 'check' : 'close'}"></use></svg>${pass ? 'Pass' : 'Fail'}</span>`;
}

function checkRowMarkup(check) {
  return `<tr>
    <th scope="row">${check.label}<span class="th-threshold">Needs ${check.required}:1</span></th>
    <td class="ratio-cell">${formatRatio(check.ratio)}</td>
    <td>${check.bodyPass || check.required >= 4.5 ? resultMarkup(check.bodyPass) : '<span class="result result-na">Not needed</span>'}</td>
    <td>${resultMarkup(check.largePass)}</td>
    <td>${resultMarkup(check.uiPass)}</td>
  </tr>`;
}

function updateSimulatorContent() {
  if (!simulatorOpen) return;
  const byId = new Map(state.swatches.map((swatch) => [swatch.id, swatch]));
  const hexOf = (role) => byId.get(state.roleMap[role])?.hex ?? '#000000';
  const background = hexOf('background');
  els.mockup.style.setProperty('--m-bg', background);
  els.mockup.style.setProperty('--m-surface', hexOf('surface'));
  els.mockup.style.setProperty('--m-text', hexOf('text'));
  els.mockup.style.setProperty('--m-muted', hexOf('muted'));
  els.mockup.style.setProperty('--m-accent', hexOf('accent'));
  const derived = Object.fromEntries(
    deriveTokens({
      background,
      surface: hexOf('surface'),
      text: hexOf('text'),
      muted: hexOf('muted'),
      accent: hexOf('accent'),
    }).map((token) => [token.name, token.hex]),
  );
  els.mockup.style.setProperty('--m-on-accent', derived['on-accent']);
  els.mockup.style.setProperty('--m-accent-text', derived['accent-text']);
  // Colours with no role get their own previews, so every swatch appears somewhere.
  const assigned = new Set(ROLE_SLOTS.map((role) => state.roleMap[role]));
  const spare = state.swatches.filter((swatch) => !assigned.has(swatch.id)).map((swatch) => swatch.hex);
  els.mockup.innerHTML =
    (spare.length ? seriesMockupMarkup([hexOf('accent'), ...spare.slice(0, 3)]) : '') + mockupMarkup();

  const checks = getChecks();
  const failing = checks.filter((check) => !check.pass).length;
  els.checksSummary.textContent =
    failing === 0
      ? 'All active role pairings pass WCAG 2.2 AA. Text needs 4.5:1. Accent and support fills need 3:1.'
      : `${failing} active ${failing === 1 ? 'pairing fails' : 'pairings fail'} WCAG 2.2 AA. Text needs 4.5:1. Accent and support fills need 3:1.`;
  els.contrastBody.innerHTML = checks.map(checkRowMarkup).join('');
}

function focusChecksSection() {
  els.checksTitle.focus({ preventScroll: true });
  els.checksTitle.scrollIntoView({ block: 'start' });
}

function setSimulatorOpen(open, { focusChecks = false, returnFocus = false } = {}) {
  const next = Boolean(open);
  if (simulatorOpen === next) {
    if (next) updateSimulatorContent();
    if (next && focusChecks) focusChecksSection();
    return;
  }

  hideToast();
  simulatorOpen = next;
  els.simulator.hidden = !next;
  els.simulatorButton.setAttribute('aria-expanded', String(next));
  els.simulatorButton.classList.toggle('is-active', next);

  if (next) {
    simulatorReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    updateSimulatorContent();
    els.simulator.showModal();
    els.simulator.scrollTop = 0;
    if (focusChecks) focusChecksSection();
    else els.simulatorClose.focus();
  } else {
    els.simulator.close();
    if (returnFocus && simulatorReturnFocus) simulatorReturnFocus.focus();
  }
}

// Palette mutations

function applySwatchHex(id, hex) {
  const swatch = swatchById(id);
  if (!swatch || swatch.hex === hex) return;
  // One undo step per edit, even when a colour picker fires many changes.
  const now = Date.now();
  if (lastEdit.id !== id || now - lastEdit.at > 1000) pushHistory();
  lastEdit = { id, at: now };
  swatch.hex = hex;
  const article = els.palette.querySelector(`.swatch[data-id="${id}"]`);
  if (article) paintSwatchElement(article, swatch);
  refreshAnalysis();
  saveWorkspace();
}

function toggleLock(id) {
  const swatch = swatchById(id);
  if (!swatch) return;
  swatch.locked = !swatch.locked;
  const article = els.palette.querySelector(`.swatch[data-id="${id}"]`);
  if (article) paintLockButton(article.querySelector('[data-action="lock"]'), swatch.locked);
  saveWorkspace();
}

function commitHexInput(input) {
  const article = input.closest('.swatch');
  const swatch = article ? swatchById(article.dataset.id) : null;
  if (!swatch) return;
  const hex = normalizeHex(input.value);
  if (!hex) {
    input.value = swatch.hex;
    showToast('Enter a valid hex code, such as #A76B3E.');
    return;
  }
  if (hex === swatch.hex) {
    input.value = swatch.hex;
    return;
  }
  applySwatchHex(swatch.id, hex);
}

function updateSimulatorRoles() {
  updateSimulatorContent();
  updateStatusBadge();
  saveWorkspace();
}

function rotateSimulatorRoles() {
  state.roleMap = rotateRoleMap(state.roleMap, state.swatches);
  updateSimulatorRoles();
}

function handleGenerate() {
  const allLocked = state.swatches.length > 0 && state.swatches.every((swatch) => swatch.locked);
  const result = regenerate({
    swatches: state.swatches,
    size: state.swatches.length,
    rng: Math.random,
    scheme: state.settings.scheme,
    polarity: state.settings.polarity,
    tint: state.settings.tint,
    moods: state.settings.moods,
  });

  if (result.ok) {
    if (allLocked) {
      showToast('All swatches are locked. Unlock one to generate a new palette.');
      return;
    }
    pushHistory();
    state.swatches = result.swatches;
    state.scheme = result.scheme;
    state.polarity = result.polarity;
    state.roleMap = canonicalRoleMap(state.swatches);
    renderPalette();
    saveWorkspace();
    if (state.settings.moods.length && state.swatches.some((swatch) => swatch.locked && CORE_ROLE_ORDER.includes(swatch.role))) {
      showToast('Locked core colours override mood. Unlock them to use it.');
    }
    return;
  }

  if (result.reason === 'conflict') {
    showConflictDialog(result);
    return;
  }

  showToast('No palette could be generated. Try again.');
}

function showConflictDialog(result) {
  const conflicts = Array.isArray(result.conflicts) ? result.conflicts : [];
  const rawBlockers = Array.isArray(result.blockers) ? result.blockers : [];
  const blockers = CORE_ROLE_ORDER.filter((role) =>
    rawBlockers.includes(role) && state.swatches.some((swatch) => swatch.role === role && swatch.locked),
  );

  let message;
  if (conflicts.length > 0) {
    message = 'Locked swatches fail AA. Unlock one and generate a compliant palette.';
  } else if (blockers.length > 0) {
    message = 'No AA palette fits these locked swatches. Unlock one and generate a compliant palette.';
  } else {
    message = 'No AA palette could be generated. Close this dialog and try again.';
  }
  els.conflictMessage.textContent = message;

  const items = conflicts.map((conflict) => {
    const li = document.createElement('li');
    li.textContent = `${conflict.label} is ${formatRatio(conflict.ratio)}. AA needs ${conflict.required}:1.`;
    return li;
  });
  if (conflicts.length === 0 && blockers.length > 0) {
    const li = document.createElement('li');
    li.textContent = `Locked swatches: ${blockers.map((role) => ROLE_LABELS[role]).join(', ')}.`;
    items.push(li);
  }
  els.conflictList.replaceChildren(...items);

  if (blockers.length > 0) {
    const unlockButtons = blockers
      .map(
        (role) =>
          `<button class="button" type="button" data-conflict-unlock="${role}">Unlock ${ROLE_LABELS[role]} and generate</button>`,
      )
      .join('');
    els.conflictActions.innerHTML = `${unlockButtons}<button class="button button-primary" type="button" data-conflict-all>Unlock all and generate</button><button class="button" type="button" data-conflict-cancel>Cancel</button>`;
  } else {
    els.conflictActions.innerHTML = '<button class="button" type="button" data-conflict-cancel>Close</button>';
  }

  openDialog(els.conflictDialog);
}

async function resizePalette(newSize) {
  const currentSize = state.swatches.length;
  if (!PALETTE_SIZES.includes(newSize) || newSize === currentSize) {
    els.sizeSelect.value = String(currentSize);
    return;
  }

  const targetRoles = rolesForSize(newSize);
  if (newSize < currentSize) {
    const removedLocked = state.swatches.filter(
      (swatch) => !targetRoles.includes(swatch.role) && swatch.locked,
    );
    if (removedLocked.length > 0) {
      const names = removedLocked.map((swatch) => ROLE_LABELS[swatch.role]).join(', ');
      const confirmed = await askConfirm({
        title: 'Remove locked swatches',
        message: `Removing these locked swatches will remove ${names}.`,
        confirmLabel: 'Remove swatches',
        cancelLabel: 'Keep palette',
        danger: true,
      });
      if (!confirmed) {
        els.sizeSelect.value = String(currentSize);
        return;
      }
    }

    pushHistory();
    state.swatches = state.swatches.filter((swatch) => targetRoles.includes(swatch.role));
    state.roleMap = canonicalRoleMap(state.swatches);
    renderPalette();
    saveWorkspace();
    return;
  }

  const result = addSwatches({
    existing: state.swatches,
    newSize,
    rng: Math.random,
    scheme: state.scheme,
    tint: state.settings.tint,
  });
  pushHistory();
  const added = result.added.map((item) => ({
    id: makeId(),
    role: item.role,
    hex: item.hex,
    locked: false,
  }));
  state.swatches = [...state.swatches, ...added];
  state.scheme = result.scheme;
  state.polarity = result.polarity;
  state.roleMap = canonicalRoleMap(state.swatches);
  renderPalette();
  saveWorkspace();
}

// Saved palettes and export

function persistSaved(list, failureMessage) {
  const saved = writeStorage(SAVED_KEY, JSON.stringify(list));
  if (!saved) showToast(failureMessage);
  return saved;
}

function saveCurrentPalette() {
  const candidate = {
    savedAt: Date.now(),
    swatches: state.swatches.map((swatch) => ({ ...swatch })),
    scheme: state.scheme,
    polarity: state.polarity,
    roleMap: { ...state.roleMap },
  };
  const fingerprint = paletteFingerprint(candidate);
  const existing = savedPalettes.find((item) => paletteFingerprint(item) === fingerprint);
  const snapshot = { id: existing?.id ?? makeSavedId(), ...candidate };
  const updated = [snapshot, ...savedPalettes.filter((item) => item.id !== snapshot.id)];

  if (
    !persistSaved(
      updated,
      'Could not save palette. Free browser storage or enable site storage, then try again.',
    )
  ) {
    return false;
  }

  savedPalettes = updated;
  if (els.savedDialog.open) renderSavedList();
  return true;
}

function renderSavedList() {
  if (savedPalettes.length === 0) {
    els.savedList.innerHTML =
      '<div class="saved-empty">No saved palettes. Select Save palette to keep this palette here.</div>';
    return;
  }

  els.savedList.innerHTML = savedPalettes
    .map((item) => {
      const failing = activePairs(item.roleMap, item.swatches).filter((check) => !check.pass).length;
      const status = failing === 0 ? 'AA pass' : `AA fail: ${failing} ${failing === 1 ? 'pairing' : 'pairings'}`;
      const strip = item.swatches
        .map((swatch) => `<span style="background:${swatch.hex}"></span>`)
        .join('');
      const scheme = HARMONY_SCHEMES[item.scheme]?.label ?? item.scheme;
      const canvas = item.polarity === 'dark' ? 'Dark UI' : 'Light UI';
      const date = formatSavedDate(item.savedAt);
      return `<article class="saved-item" data-saved-id="${item.id}">
        <div class="saved-strip" aria-hidden="true">${strip}</div>
        <div class="saved-body">
          <div class="saved-meta">
            <span class="saved-meta-main">${scheme} · ${canvas}</span>
            <span class="saved-meta-sub">${date} · ${item.swatches.length} colours</span>
            <span class="status-badge ${failing === 0 ? 'status-pass' : 'status-fail'} saved-status">
              <svg class="icon" aria-hidden="true"><use href="#i-${failing === 0 ? 'check' : 'alert'}"></use></svg>
              ${status}
            </span>
          </div>
          <div class="saved-actions">
            <button class="button button-small" type="button" data-saved-action="load" data-id="${item.id}" aria-label="Load palette from ${date}">Load palette</button>
            <button class="button button-small button-quiet" type="button" data-saved-action="delete" data-id="${item.id}" aria-label="Delete palette from ${date}">
              <svg class="icon" aria-hidden="true"><use href="#i-trash"></use></svg>
              <span>Delete palette</span>
            </button>
          </div>
        </div>
      </article>`;
    })
    .join('');
}

function openSavedDialog() {
  renderSavedList();
  openDialog(els.savedDialog);
}

async function loadSavedPalette(id) {
  const item = savedPalettes.find((entry) => entry.id === id);
  if (!item) return;

  if (!isCurrentPaletteSaved()) {
    const confirmed = await askConfirm({
      title: 'Load saved palette',
      message: 'The current palette is not saved. Loading this palette will replace it.',
      confirmLabel: 'Load palette',
      cancelLabel: 'Keep current palette',
    });
    if (!confirmed) return;
  }

  pushHistory();
  state.swatches = item.swatches.map((swatch) => ({ ...swatch }));
  state.scheme = item.scheme;
  state.polarity = item.polarity;
  state.roleMap = sanitiseRoleMap({ ...item.roleMap }, state.swatches);
  updateNextIdFromSwatches();
  closeDialog(els.savedDialog);
  renderPalette();
  saveWorkspace();
  showToast('Saved palette loaded.');
}

async function deleteSavedPalette(id) {
  const item = savedPalettes.find((entry) => entry.id === id);
  if (!item) return;

  const confirmed = await askConfirm({
    title: 'Delete saved palette',
    message: `Delete the saved palette from ${formatSavedDate(item.savedAt)}? This cannot be undone.`,
    confirmLabel: 'Delete palette',
    cancelLabel: 'Keep palette',
    danger: true,
  });
  if (!confirmed) return;

  const updated = savedPalettes.filter((entry) => entry.id !== id);
  if (
    !persistSaved(
      updated,
      'Could not update saved palettes. Free browser storage or enable site storage, then try again.',
    )
  ) {
    return;
  }
  savedPalettes = updated;
  renderSavedList();
  showToast('Saved palette deleted.');

  requestAnimationFrame(() => {
    if (!els.savedDialog.open) return;
    const nextTarget = els.savedList.querySelector('[data-saved-action="load"]') ?? els.savedSaveButton;
    nextTarget.focus();
  });
}

function renderExport() {
  const format = Object.hasOwn(EXPORTS, els.exportFormat.value) ? els.exportFormat.value : 'css';
  const input = {
    swatches: state.swatches,
    roleMap: state.roleMap,
    scheme: state.scheme,
    polarity: state.polarity,
    checks: getChecks(),
    now: new Date(),
  };
  const tokens = buildTokens(input);
  const data = EXPORTS[format].build(input);
  // The swatch file is binary, so the dialog lists its contents instead.
  const text =
    format === 'ase'
      ? `Adobe Swatch Exchange file with ${tokens.length} swatches.\nDownload it, then load it from the Swatches panel in Illustrator, Photoshop or InDesign.\n\n${tokens.map((token) => `${token.name.padEnd(14)}${token.hex}`).join('\n')}\n`
      : data;
  lastExport = { text, data, format };
  els.exportCode.textContent = text;
  els.exportCopy.disabled = format === 'ase';
  els.exportPreview.replaceChildren(
    ...tokens.map((token) => {
      const chip = document.createElement('span');
      chip.style.background = token.hex;
      chip.title = `${token.name} ${token.hex}`;
      return chip;
    }),
  );
}

function openExportDialog() {
  const checks = getChecks();
  renderExport();

  const failing = checks.filter((check) => !check.pass).length;
  if (failing > 0) {
    els.exportWarning.hidden = false;
    els.exportWarning.textContent = `${failing} ${failing === 1 ? 'pairing fails' : 'pairings fail'} AA. The CSS and Tailwind exports include a warning comment.`;
  } else {
    els.exportWarning.hidden = true;
    els.exportWarning.textContent = '';
  }

  openDialog(els.exportDialog);
}

function downloadText(filename, text, mime) {
  const host = topmostOpenDialog() ?? document.body;
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  host.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Dialog helpers

function openDialog(dialog) {
  hideToast();
  if (!dialog.open) dialog.showModal();
}

function closeDialog(dialog) {
  if (dialog.open) dialog.close();
}

function handleDialogBackdrop(dialog, onOutsideClick) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) onOutsideClick();
  });
}

function settleConfirm(value) {
  if (!pendingConfirm) {
    if (els.confirmDialog.open) els.confirmDialog.close();
    return;
  }
  const resolve = pendingConfirm;
  pendingConfirm = null;
  if (els.confirmDialog.open) els.confirmDialog.close();
  resolve(value);
}

function askConfirm({ title, message, confirmLabel, cancelLabel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    pendingConfirm = resolve;
    els.confirmTitle.textContent = title;
    els.confirmMessage.textContent = message;
    els.confirmOk.textContent = confirmLabel;
    els.confirmCancel.textContent = cancelLabel;
    els.confirmOk.classList.toggle('is-danger', Boolean(danger));
    els.confirmOk.classList.toggle('button-primary', !danger);
    openDialog(els.confirmDialog);
  });
}

// Palette event handlers

function handlePaletteClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const article = button.closest('.swatch');
  const swatch = article ? swatchById(article.dataset.id) : null;
  if (!swatch) return;

  if (button.dataset.action === 'lock') {
    toggleLock(swatch.id);
  } else if (button.dataset.action === 'copy') {
    const value = formatColor(swatch.hex, state.settings.format);
    copyText(value, `Copied ${value}.`, 'Copy failed. Select the hex code and copy it manually.');
  }

  // Return Space to palette generation after pointer use.
  if (event.detail > 0) button.blur();
}

function handlePaletteInput(event) {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.classList.contains('color-input')) return;
  const article = input.closest('.swatch');
  if (!article) return;
  const hex = normalizeHex(input.value);
  if (hex) applySwatchHex(article.dataset.id, hex);
}

function handlePaletteChange(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (target.classList.contains('color-input')) {
    const article = target.closest('.swatch');
    const hex = normalizeHex(target.value);
    if (article && hex) {
      applySwatchHex(article.dataset.id, hex);
      target.blur();
    }
  } else if (target.classList.contains('hex-input')) {
    commitHexInput(target);
  }
}

function handlePaletteKeydown(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.classList.contains('hex-input')) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    commitHexInput(target);
    target.blur();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    const article = target.closest('.swatch');
    const swatch = article ? swatchById(article.dataset.id) : null;
    if (swatch) target.value = swatch.hex;
    target.blur();
  }
}

function handlePaletteFocusIn(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || !target.classList.contains('hex-input')) return;
  requestAnimationFrame(() => {
    if (document.activeElement === target) target.select();
  });
}

function copyAll() {
  const format = state.settings.format;
  copyText(
    state.swatches.map((swatch) => formatColor(swatch.hex, format)).join('\n'),
    `Copied ${state.swatches.length} colours as ${COLOR_FORMATS[format]}.`,
    'Copy failed. Copy each colour from its swatch.',
  );
}

function copyLink() {
  copyText(
    window.location.href.split('#')[0] + paletteHash(),
    'Link copied. It opens this palette in any browser.',
    'Copy failed. Copy the address from the browser instead.',
  );
}

function renderAdjustment() {
  els.adjustPreview.innerHTML = state.swatches.map((swatch) => `<span style="background:${swatch.hex}" title="${swatch.hex}"></span>`).join('');
  for (const input of els.adjustForm.querySelectorAll('input[type="range"]')) {
    const value = adjustment.values[input.name];
    input.value = value;
    input.parentElement.querySelector('output').value = value > 0 ? `+${value}` : String(value);
  }
  renderPalette();
}

function openAdjustDialog() {
  if (getChecks().some((check) => !check.pass)) {
    showToast('Fix the failing contrast checks before adjusting the palette.');
    return;
  }
  if (state.swatches.every((swatch) => swatch.locked)) {
    showToast('Unlock a swatch to adjust the palette.');
    return;
  }
  adjustment = {
    swatches: state.swatches.map((swatch) => ({ ...swatch })),
    values: { hue: 0, saturation: 0, brightness: 0, temperature: 0 },
  };
  els.adjustStatus.textContent = '';
  renderAdjustment();
  openDialog(els.adjustDialog);
}

function finishAdjustment(apply) {
  if (!adjustment) return;
  const preview = state.swatches;
  state.swatches = adjustment.swatches;
  if (apply && preview.some((swatch, index) => swatch.hex !== state.swatches[index].hex)) {
    pushHistory();
    state.swatches = preview;
    lastEdit = { id: null, at: 0 };
    saveWorkspace();
  }
  adjustment = null;
  closeDialog(els.adjustDialog);
  renderPalette();
}

function openMoodDialog() {
  for (const input of els.moodChoices.querySelectorAll('input')) {
    input.checked = state.settings.moods.includes(input.value);
  }
  openDialog(els.moodDialog);
}

function updateMoodButtons() {
  const label = state.settings.moods.length ? `Mood (${state.settings.moods.length})` : 'Mood';
  els.moodButton.textContent = label;
  els.simulatorMood.textContent = label;
}

function openSettingsDialog() {
  const scheme = state.settings.scheme ?? '';
  const polarity = state.settings.polarity ?? '';
  for (const input of els.settingsForm.querySelectorAll('input[name="tint"]')) {
    input.checked = input.value === state.settings.tint;
  }
  for (const input of els.settingsForm.querySelectorAll('input[name="scheme"]')) {
    input.checked = input.value === scheme;
  }
  for (const input of els.settingsForm.querySelectorAll('input[name="polarity"]')) {
    input.checked = input.value === polarity;
  }
  openDialog(els.settingsDialog);
  requestAnimationFrame(() => {
    if (!els.settingsDialog.open) return;
    els.settingsForm.querySelector('input[name="scheme"]:checked')?.focus();
  });
}

function applySettingsFromForm() {
  const schemeInput = els.settingsForm.querySelector('input[name="scheme"]:checked');
  const polarityInput = els.settingsForm.querySelector('input[name="polarity"]:checked');
  const schemeValue = schemeInput ? schemeInput.value : '';
  const polarityValue = polarityInput ? polarityInput.value : '';
  state.settings = {
    ...state.settings,
    scheme: schemeValue && Object.hasOwn(HARMONY_SCHEMES, schemeValue) ? schemeValue : null,
    polarity: polarityValue === 'light' || polarityValue === 'dark' ? polarityValue : null,
    tint: els.settingsForm.querySelector('input[name="tint"]:checked')?.value === 'tinted' ? 'tinted' : 'neutral',
  };
  saveWorkspace();
  closeDialog(els.settingsDialog);
  handleGenerate();
}

function handleSavedListClick(event) {
  const button = event.target.closest('button[data-saved-action]');
  if (!button) return;
  if (button.dataset.savedAction === 'load') loadSavedPalette(button.dataset.id);
  else if (button.dataset.savedAction === 'delete') deleteSavedPalette(button.dataset.id);
}

function handleConflictAction(event) {
  const button = event.target.closest('button');
  if (!button) return;

  if (button.hasAttribute('data-conflict-cancel')) {
    closeDialog(els.conflictDialog);
    return;
  }

  let unlocked = 0;
  if (button.hasAttribute('data-conflict-all')) {
    for (const swatch of state.swatches) {
      if (swatch.locked) {
        swatch.locked = false;
        unlocked += 1;
      }
    }
  } else if (button.dataset.conflictUnlock) {
    for (const swatch of state.swatches) {
      if (swatch.role === button.dataset.conflictUnlock && swatch.locked) {
        swatch.locked = false;
        unlocked += 1;
      }
    }
  }

  if (unlocked > 0) {
    updateLockButtons();
    saveWorkspace();
  }
  closeDialog(els.conflictDialog);
  handleGenerate();
}

function handleGlobalKeydown(event) {
  if (event.key === 'Escape' && simulatorOpen && topmostOpenDialog() === els.simulator && !event.defaultPrevented) {
    event.preventDefault();
    setSimulatorOpen(false, { returnFocus: true });
    return;
  }
  const isUndo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z';
  const isSpace = event.code === 'Space' || event.key === ' ';
  if (!isUndo && !isSpace) return;
  if (event.defaultPrevented || event.altKey || (isSpace && (event.ctrlKey || event.metaKey))) return;
  const target = event.target;
  // Text fields keep their own undo; other controls keep Space.
  const blocked = isUndo ? 'input[type="text"], textarea, [contenteditable="true"]' : 'button, input, textarea, select, a, summary, [contenteditable="true"]';
  if (target instanceof Element && target.closest(blocked)) return;
  const dialog = topmostOpenDialog();
  if (dialog && dialog !== els.simulator) return;
  event.preventDefault();
  if (isUndo) undo();
  else handleGenerate();
}

function handleSaveButton() {
  if (saveCurrentPalette()) showToast('Palette saved.');
}

function bindEvents() {
  els.generateButton.addEventListener('click', handleGenerate);
  els.simulatorGenerate.addEventListener('click', handleGenerate);
  els.simulatorRotate.addEventListener('click', rotateSimulatorRoles);
  els.settingsButton.addEventListener('click', openSettingsDialog);
  els.adjustButton.addEventListener('click', openAdjustDialog);
  els.simulatorAdjust.addEventListener('click', openAdjustDialog);
  els.adjustClose.addEventListener('click', () => finishAdjustment(false));
  els.adjustCancel.addEventListener('click', () => finishAdjustment(false));
  els.adjustDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finishAdjustment(false);
  });
  els.adjustReset.addEventListener('click', () => {
    adjustment.values = { hue: 0, saturation: 0, brightness: 0, temperature: 0 };
    state.swatches = adjustment.swatches.map((swatch) => ({ ...swatch }));
    els.adjustStatus.textContent = '';
    renderAdjustment();
  });
  els.adjustForm.addEventListener('input', (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'range') return;
    const result = limitAdjustment(adjustment.swatches, state.roleMap, adjustment.values, input.name, Number(input.value));
    adjustment.values[input.name] = result.value;
    state.swatches = result.swatches;
    els.adjustStatus.textContent = result.limited ? 'Adjustment limited to keep all active contrast checks passing.' : '';
    renderAdjustment();
  });
  els.adjustForm.addEventListener('submit', (event) => {
    event.preventDefault();
    finishAdjustment(true);
  });
  els.moodButton.addEventListener('click', openMoodDialog);
  els.simulatorMood.addEventListener('click', openMoodDialog);
  els.moodClose.addEventListener('click', () => closeDialog(els.moodDialog));
  els.moodCancel.addEventListener('click', () => closeDialog(els.moodDialog));
  els.moodClear.addEventListener('click', () => {
    for (const input of els.moodChoices.querySelectorAll('input')) input.checked = false;
  });
  els.moodForm.addEventListener('submit', (event) => {
    event.preventDefault();
    state.settings = {
      ...state.settings,
      moods: [...els.moodChoices.querySelectorAll('input:checked')].map((input) => input.value),
    };
    updateMoodButtons();
    saveWorkspace();
    closeDialog(els.moodDialog);
    handleGenerate();
  });
  els.simulatorSettings.addEventListener('click', openSettingsDialog);
  els.settingsClose.addEventListener('click', () => closeDialog(els.settingsDialog));
  els.settingsCancel.addEventListener('click', () => closeDialog(els.settingsDialog));
  els.settingsForm.addEventListener('submit', (event) => {
    event.preventDefault();
    applySettingsFromForm();
  });
  els.saveButton.addEventListener('click', handleSaveButton);
  els.savedButton.addEventListener('click', openSavedDialog);
  els.exportButton.addEventListener('click', openExportDialog);
  els.simulatorButton.addEventListener('click', () => setSimulatorOpen(!simulatorOpen));
  els.statusBadge.addEventListener('click', () => setSimulatorOpen(true, { focusChecks: true }));
  els.simulatorClose.addEventListener('click', () => setSimulatorOpen(false, { returnFocus: true }));
  els.simulator.addEventListener('cancel', (event) => {
    event.preventDefault();
    setSimulatorOpen(false, { returnFocus: true });
  });

  els.sizeSelect.addEventListener('change', (event) => {
    resizePalette(Number(event.target.value));
  });

  els.palette.addEventListener('click', handlePaletteClick);
  els.palette.addEventListener('input', handlePaletteInput);
  els.palette.addEventListener('change', handlePaletteChange);
  els.palette.addEventListener('keydown', handlePaletteKeydown);
  els.palette.addEventListener('focusin', handlePaletteFocusIn);


  els.savedClose.addEventListener('click', () => closeDialog(els.savedDialog));
  els.savedSaveButton.addEventListener('click', handleSaveButton);
  els.savedList.addEventListener('click', handleSavedListClick);

  els.exportClose.addEventListener('click', () => closeDialog(els.exportDialog));
  els.exportFormat.addEventListener('change', renderExport);
  els.exportCopy.addEventListener('click', () => {
    copyText(lastExport.text, 'Code copied.', 'Copy failed. Select the code and copy it manually.');
  });
  els.exportDownload.addEventListener('click', () => {
    const target = EXPORTS[lastExport.format];
    downloadText(target.file, lastExport.data, target.mime);
    showToast(`${target.file} downloaded.`);
  });
  els.undoButton.addEventListener('click', undo);
  els.copyAllButton.addEventListener('click', () => {
    copyAll();
    els.copyMenu.open = false;
    els.copyMenu.querySelector('summary').focus();
  });
  document.addEventListener('click', (event) => {
    if (!els.copyMenu.contains(event.target)) els.copyMenu.open = false;
  });
  els.copyMenu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !els.copyMenu.open) return;
    event.preventDefault();
    els.copyMenu.open = false;
    els.copyMenu.querySelector('summary').focus();
  });
  els.copyLinkButton.addEventListener('click', copyLink);
  els.formatSelect.addEventListener('change', () => {
    if (!Object.hasOwn(COLOR_FORMATS, els.formatSelect.value)) return;
    state.settings = { ...state.settings, format: els.formatSelect.value };
    saveWorkspace();
  });

  els.conflictActions.addEventListener('click', handleConflictAction);

  handleDialogBackdrop(els.savedDialog, () => closeDialog(els.savedDialog));
  handleDialogBackdrop(els.exportDialog, () => closeDialog(els.exportDialog));
  handleDialogBackdrop(els.settingsDialog, () => closeDialog(els.settingsDialog));
  handleDialogBackdrop(els.moodDialog, () => closeDialog(els.moodDialog));
  handleDialogBackdrop(els.adjustDialog, () => finishAdjustment(false));
  handleDialogBackdrop(els.conflictDialog, () => closeDialog(els.conflictDialog));
  handleDialogBackdrop(els.confirmDialog, () => settleConfirm(false));

  els.confirmOk.addEventListener('click', () => settleConfirm(true));
  els.confirmCancel.addEventListener('click', () => settleConfirm(false));
  els.confirmDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    settleConfirm(false);
  });
  els.confirmDialog.addEventListener('close', () => {
    if (pendingConfirm) {
      const resolve = pendingConfirm;
      pendingConfirm = null;
      resolve(false);
    }
  });

  document.addEventListener('keydown', handleGlobalKeydown);
}

function cacheElements() {
  Object.assign(els, {
    palette: $('palette'),
    sizeSelect: $('palette-size'),
    generateButton: $('generate-button'),
    toolbarSaved: document.querySelector('.toolbar-saved'),
    settingsButton: $('settings-button'),
    adjustButton: $('adjust-button'),
    adjustDialog: $('adjust-dialog'),
    adjustForm: $('adjust-form'),
    adjustPreview: $('adjust-preview'),
    adjustStatus: $('adjust-status'),
    adjustClose: $('adjust-close'),
    adjustCancel: $('adjust-cancel'),
    adjustReset: $('adjust-reset'),
    moodButton: $('mood-button'),
    moodDialog: $('mood-dialog'),
    moodForm: $('mood-form'),
    moodChoices: $('mood-choices'),
    moodClose: $('mood-close'),
    moodCancel: $('mood-cancel'),
    moodClear: $('mood-clear'),
    schemeLabel: $('scheme-label'),
    polarityLabel: $('polarity-label'),
    schemeChip: $('scheme-chip'),
    statusBadge: $('status-badge'),
    statusIconUse: $('status-icon-use'),
    statusText: $('status-text'),
    saveButton: $('save-button'),
    savedButton: $('saved-button'),
    exportButton: $('export-button'),
    simulatorButton: $('simulator-button'),
    simulator: $('simulator'),
    simulatorGenerate: $('simulator-generate'),
    simulatorMood: $('simulator-mood'),
    simulatorAdjust: $('simulator-adjust'),
    simulatorRotate: $('simulator-rotate'),
    simulatorSettings: $('simulator-settings'),
    simulatorClose: $('simulator-close'),
    mockup: $('mockup'),
    checksTitle: $('checks-title'),
    checksSummary: $('checks-summary'),
    contrastBody: $('contrast-body'),
    savedDialog: $('saved-dialog'),
    savedClose: $('saved-close'),
    savedSaveButton: $('saved-save-button'),
    savedList: $('saved-list'),
    exportDialog: $('export-dialog'),
    exportClose: $('export-close'),
    exportWarning: $('export-warning'),
    exportCode: $('export-code'),
    exportFormat: $('export-format'),
    exportPreview: $('export-preview'),
    undoButton: $('undo-button'),
    copyAllButton: $('copy-all-button'),
    copyMenu: $('copy-menu'),
    copyLinkButton: $('copy-link-button'),
    formatSelect: $('color-format'),
    exportCopy: $('export-copy'),
    exportDownload: $('export-download'),
    settingsDialog: $('settings-dialog'),
    settingsForm: $('settings-form'),
    settingsClose: $('settings-close'),
    settingsCancel: $('settings-cancel'),
    conflictDialog: $('conflict-dialog'),
    conflictMessage: $('conflict-message'),
    conflictList: $('conflict-list'),
    conflictActions: $('conflict-actions'),
    confirmDialog: $('confirm-dialog'),
    confirmTitle: $('confirm-title'),
    confirmMessage: $('confirm-message'),
    confirmCancel: $('confirm-cancel'),
    confirmOk: $('confirm-ok'),
    toast: $('toast'),
  });
}

function init() {
  cacheElements();
  const compactToolbar = window.matchMedia('(max-width: 1420px)');
  const placeSavedButtons = () => {
    const container = document.querySelector(compactToolbar.matches ? '.toolbar-main' : '.toolbar');
    container.append(els.toolbarSaved);
  };
  placeSavedButtons();
  compactToolbar.addEventListener('change', placeSavedButtons);
  savedPalettes = loadSavedPalettes();
  const stored = loadWorkspace();
  const shared = loadHashPalette();
  const hexList = (data) => data.swatches.map((swatch) => swatch.hex).join();
  state.settings = stored ? stored.settings : { ...DEFAULT_SETTINGS };
  els.moodChoices.innerHTML = MOOD_WORDS.map((word) =>
    `<label class="choice"><input type="checkbox" name="mood" value="${word}"><span class="choice-body">${word}</span></label>`,
  ).join('');
  updateMoodButtons();
  if (stored) adoptPaletteData(stored);
  if (shared && !(stored && hexList(shared) === hexList(stored))) {
    // A share link replaces the workspace palette; Undo brings the old one back.
    if (stored) pushHistory();
    adoptPaletteData(shared);
  } else if (!stored) {
    applyFreshPalette();
  }
  saveWorkspace();
  els.formatSelect.value = state.settings.format;
  bindEvents();
  renderPalette();
}

init();

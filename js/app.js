import { formatColor } from './color.js';
import { addSwatches, generateFresh, regenerate } from './generate.js';
import { createHistory } from './history.js';
import {
  canonicalRoleMap,
  isCoreRole,
  PALETTE_SIZES,
  ROLE_LABELS,
  rotateRoleMap,
} from './roles.js';
import {
  DEFAULT_SETTINGS,
  DEFAULT_SIZE,
  loadWorkspace,
  parsePaletteHash,
  replacesWorkspace,
  sanitiseSettings,
  saveWorkspace,
  snapshotPalette,
} from './workspace.js';
import { bindAdjustments } from './ui/adjustments.js';
import { bindConflicts, showConflict } from './ui/conflicts.js';
import { askConfirm, bindConfirmation, closeDialog } from './ui/dialogs.js';
import { byId } from './ui/dom.js';
import { copyText, showToast } from './ui/feedback.js';
import { bindSaved } from './ui/saved.js';
import { bindSettings, updateMoodButtons } from './ui/settings.js';
import { bindSharing } from './ui/sharing.js';
import { bindSimulator } from './ui/simulator.js';
import { paintLock, refreshAnalysis, renderPalette } from './ui/swatches.js';
import { bindToolbar } from './ui/toolbar.js';

const history = createHistory();
let nextId = 1;
let palette;
let settings;
const getPalette = () => palette;
const swatchActions = { edit, toggleLock, copy };

function init() {
  const stored = loadWorkspace();
  const shared = parsePaletteHash(window.location.hash);
  settings = stored?.settings ?? { ...DEFAULT_SETTINGS };
  if (stored) adopt(snapshotPalette(stored));
  if (replacesWorkspace(stored, shared)) {
    if (stored) history.push(palette);
    adopt(shared);
  } else if (!stored) {
    const fresh = generateFresh({ size: DEFAULT_SIZE, ...settings });
    palette = canonicalPalette(fresh.swatches.map(newSwatch), fresh);
  }
  saveWorkspace(palette, settings);

  bindConfirmation();
  bindToolbar({ generate, undo, resize });
  bindSimulator({ getPalette, rotate });
  bindSettings({ getSettings: () => settings, apply: applySettings });
  bindSharing({ getPalette, format: settings.format, changeFormat });
  bindAdjustments({ getPalette, preview: render, commit: applyAdjustment });
  bindConflicts(retryGeneration);
  bindSaved({ getPalette, load: loadSaved });
  updateMoodButtons(settings.moods);
  render(palette);
}

function newSwatch({ role, hex }) {
  return { id: 's' + nextId++, role, hex, locked: false };
}

function canonicalPalette(swatches, { scheme, polarity }) {
  return { swatches, scheme, polarity, roleMap: canonicalRoleMap(swatches) };
}

function adopt(next) {
  palette = next;
  for (const { id } of next.swatches) nextId = Math.max(nextId, Number(id.slice(1)) + 1);
}

function render(current) {
  byId('undo-button').disabled = !history.canUndo;
  renderPalette(current, swatchActions);
}

function replacePalette(next) {
  history.push(palette);
  palette = next;
  render(palette);
  saveWorkspace(palette, settings);
}

function undo() {
  const previous = history.undo();
  if (!previous) return;
  adopt(previous);
  render(palette);
  saveWorkspace(palette, settings);
  showToast('Change undone.');
}

function loadSaved(next, dialog) {
  history.push(palette);
  adopt(next);
  closeDialog(dialog);
  render(palette);
  saveWorkspace(palette, settings);
}

function applyAdjustment(next) {
  history.push(palette);
  history.resetEdit();
  palette = next;
  saveWorkspace(palette, settings);
}

function edit(swatch, hex) {
  history.recordEdit(palette, swatch.id, Date.now());
  byId('undo-button').disabled = !history.canUndo;
  swatch.hex = hex;
  refreshAnalysis(palette);
  saveWorkspace(palette, settings);
}

function toggleLock(swatch) {
  swatch.locked = !swatch.locked;
  saveWorkspace(palette, settings);
}

function copy(hex) {
  const value = formatColor(hex, settings.format);
  copyText(value, `Copied ${value}.`, 'Copy failed. Select the hex code and copy it manually.');
}

function rotate() {
  palette.roleMap = rotateRoleMap(palette.roleMap, palette.swatches);
  refreshAnalysis(palette);
  saveWorkspace(palette, settings);
}

function changeFormat(format) {
  settings = { ...settings, format };
  saveWorkspace(palette, settings);
}

function applySettings(options, dialog) {
  settings = sanitiseSettings({ ...settings, ...options });
  updateMoodButtons(settings.moods);
  saveWorkspace(palette, settings);
  closeDialog(dialog);
  generate();
}

function generate() {
  const { swatches } = palette;
  const result = regenerate({ swatches, ...settings });
  if (!result.ok) {
    if (result.reason === 'conflict') showConflict(result, swatches);
    else showToast('No palette could be generated. Try again.');
    return;
  }
  // Locked failures still need the conflict dialog, even when every colour is locked.
  if (swatches.every((swatch) => swatch.locked)) {
    showToast('All swatches are locked. Unlock one to generate a new palette.');
    return;
  }
  replacePalette(canonicalPalette(result.swatches, result));
  const coreLocked = swatches.some((swatch) => swatch.locked && isCoreRole(swatch.role));
  if (settings.moods.length && coreLocked) {
    showToast('Locked core colours override mood. Unlock them to use it.');
  }
}

function retryGeneration(role, dialog) {
  const unlock = palette.swatches.filter(
    (swatch) => swatch.locked && (!role || swatch.role === role),
  );
  for (const swatch of unlock) {
    swatch.locked = false;
    const button = byId('palette').querySelector(`[data-id="${swatch.id}"] [data-action="lock"]`);
    paintLock(button, false);
  }
  if (unlock.length) saveWorkspace(palette, settings);
  closeDialog(dialog);
  generate();
}

async function resize(newSize) {
  const { swatches, scheme } = palette;
  const currentSize = swatches.length;
  if (!PALETTE_SIZES.includes(newSize) || newSize === currentSize) {
    byId('palette-size').value = String(currentSize);
    return;
  }
  if (newSize < currentSize) {
    const removed = swatches.slice(newSize).filter((swatch) => swatch.locked);
    if (removed.length && !(await confirmRemoval(removed))) {
      byId('palette-size').value = String(currentSize);
      return;
    }
    replacePalette(canonicalPalette(swatches.slice(0, newSize), palette));
    return;
  }
  const result = addSwatches({
    existing: swatches,
    newSize,
    scheme,
    tint: settings.tint,
    moods: settings.moods,
  });
  replacePalette(canonicalPalette([...swatches, ...result.added.map(newSwatch)], result));
}

function confirmRemoval(removed) {
  const names = removed.map((swatch) => ROLE_LABELS[swatch.role]).join(', ');
  return askConfirm({
    title: 'Remove locked swatches',
    message: `Removing these locked swatches will remove ${names}.`,
    confirmLabel: 'Remove swatches',
    cancelLabel: 'Keep palette',
    danger: true,
  });
}

init();

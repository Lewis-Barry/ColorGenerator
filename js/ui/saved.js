import { canvasLabel, schemeLabel } from '../harmony.js';
import {
  loadSavedPalettes,
  paletteFingerprint,
  persistSaved,
  snapshotPalette,
  upsertSaved,
} from '../workspace.js';
import { byId, cloneTemplate, colourChip } from './dom.js';
import { askConfirm, bindDismiss, openDialog } from './dialogs.js';
import { showToast } from './feedback.js';
import { analysePalette, paintBadge } from './status.js';

const dialog = byId('saved-dialog');
const list = byId('saved-list');
let savedPalettes = [];

export function bindSaved({ getPalette, load }) {
  savedPalettes = loadSavedPalettes();
  for (const id of ['save-button', 'saved-save-button']) {
    byId(id).addEventListener('click', () => saveCurrentPalette(getPalette()));
  }
  byId('saved-button').addEventListener('click', () => {
    renderSavedList(savedPalettes);
    openDialog(dialog);
  });
  bindDismiss(dialog, ['saved-close']);
  list.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-saved-action]');
    if (!button) return;
    const item = savedPalettes.find((entry) => entry.id === button.dataset.id);
    if (!item) return;
    if (button.dataset.savedAction === 'load') loadSavedPalette(item, getPalette(), load);
    if (button.dataset.savedAction === 'delete') deleteSavedPalette(item);
  });
}

function updateList(updated, action) {
  if (!persistSaved(updated)) {
    showToast(`Could not ${action}. Free browser storage or enable site storage, then try again.`);
    return false;
  }
  savedPalettes = updated;
  if (dialog.open) renderSavedList(updated);
  return true;
}

function saveCurrentPalette(palette) {
  const updated = upsertSaved(savedPalettes, palette, Date.now(), makeSavedId);
  if (updateList(updated, 'save palette')) showToast('Palette saved.');
}

async function loadSavedPalette(item, current, load) {
  const fingerprint = paletteFingerprint(current);
  const saved = savedPalettes.some((entry) => paletteFingerprint(entry) === fingerprint);
  if (!saved) {
    const confirmed = await askConfirm({
      title: 'Load saved palette',
      message: 'The current palette is not saved. Loading this palette will replace it.',
      confirmLabel: 'Load palette',
      cancelLabel: 'Keep current palette',
    });
    if (!confirmed) return;
  }

  load(snapshotPalette(item), dialog);
  showToast('Saved palette loaded.');
}

async function deleteSavedPalette(item) {
  const confirmed = await askConfirm({
    title: 'Delete saved palette',
    message: `Delete the saved palette from ${formatSavedDate(item.savedAt)}? This cannot be undone.`,
    confirmLabel: 'Delete palette',
    cancelLabel: 'Keep palette',
    danger: true,
  });
  if (!confirmed) return;

  const updated = savedPalettes.filter((entry) => entry.id !== item.id);
  if (!updateList(updated, 'update saved palettes')) return;
  showToast('Saved palette deleted.');

  requestAnimationFrame(() => {
    if (!dialog.open) return;
    const nextTarget =
      list.querySelector('[data-saved-action="load"]') ?? byId('saved-save-button');
    nextTarget.focus();
  });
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

function renderSavedList(items) {
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'saved-empty';
    empty.textContent = 'No saved palettes. Select Save palette to keep this palette here.';
    list.replaceChildren(empty);
    return;
  }
  list.replaceChildren(...items.map(savedItem));
}

function savedItem(item) {
  const article = cloneTemplate('saved-template');
  article.dataset.savedId = item.id;
  article.querySelector('.saved-strip').append(...item.swatches.map(({ hex }) => colourChip(hex)));
  const date = formatSavedDate(item.savedAt);
  const description = schemeLabel(item.scheme) + ' · ' + canvasLabel(item.polarity);
  article.querySelector('.saved-meta-main').textContent = description;
  article.querySelector('.saved-meta-sub').textContent =
    `${date} · ${item.swatches.length} colours`;
  paintBadge(article.querySelector('.saved-status'), analysePalette(item));
  for (const button of article.querySelectorAll('[data-saved-action]')) {
    button.dataset.id = item.id;
    const action = button.dataset.savedAction === 'load' ? 'Load' : 'Delete';
    button.setAttribute('aria-label', `${action} palette from ${date}`);
  }
  return article;
}

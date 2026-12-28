import { PALETTE_SIZES } from '../roles.js';
import { byId, setOptions, topmostOpenDialog } from './dom.js';
import { closeSimulator } from './simulator.js';

export function bindToolbar({ generate, undo, resize }) {
  const sizes = byId('palette-size');
  setOptions(
    sizes,
    PALETTE_SIZES.map((size) => [size, size]),
  );
  sizes.addEventListener('change', () => resize(Number(sizes.value)));
  byId('generate-button').addEventListener('click', generate);
  byId('simulator-generate').addEventListener('click', generate);
  byId('undo-button').addEventListener('click', undo);
  document.addEventListener('keydown', (event) => handleShortcut(event, generate, undo));

  // Keep tab order in sync with the responsive toolbar layout.
  const toolbar = document.querySelector('.toolbar');
  const main = toolbar.querySelector('.toolbar-main');
  const saved = toolbar.querySelector('.toolbar-saved');
  function placeSavedButtons() {
    const compact = getComputedStyle(toolbar).getPropertyValue('--compact-toolbar').trim() === '1';
    const parent = compact ? main : toolbar;
    if (saved.parentElement !== parent) parent.append(saved);
  }
  placeSavedButtons();
  window.addEventListener('resize', placeSavedButtons);
}

function handleShortcut(event, generate, undo) {
  if (event.defaultPrevented) return;
  const dialog = topmostOpenDialog();
  if (dialog && dialog !== byId('simulator')) return;
  if (event.key === 'Escape' && dialog) {
    event.preventDefault();
    closeSimulator();
    return;
  }
  if (event.altKey) return;
  const modified = event.ctrlKey || event.metaKey;
  const isUndo = modified && !event.shiftKey && event.key.toLowerCase() === 'z';
  const isSpace = !modified && (event.code === 'Space' || event.key === ' ');
  if (!isUndo && !isSpace) return;

  // Text fields keep their own undo. Other controls keep Space.
  const blocked = isUndo
    ? 'input[type="text"], textarea, [contenteditable="true"]'
    : 'button, input, textarea, select, a, summary, [contenteditable="true"]';
  if (event.target instanceof Element && event.target.closest(blocked)) return;
  event.preventDefault();
  if (isUndo) undo();
  else generate();
}

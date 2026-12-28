import { ADJUSTMENTS, initialAdjustments, limitAdjustment } from '../adjust.js';
import { activePairs } from '../roles.js';
import { byId, cloneTemplate, colourChip } from './dom.js';
import { bindDismiss, openDialog, closeDialog } from './dialogs.js';
import { showToast } from './feedback.js';

const dialog = byId('adjust-dialog');
const form = byId('adjust-form');

export function bindAdjustments({ getPalette, preview, commit }) {
  const controls = Object.entries(ADJUSTMENTS).map(([name, options]) =>
    adjustControl(name, options),
  );
  byId('adjust-controls').replaceChildren(...controls);
  // All slider moves are relative to the palette that opened the dialog.
  let original;
  let values;
  let swatches;

  function showAdjustment(limited) {
    renderAdjustment({ swatches, values, limited });
    preview({ ...original, swatches });
  }

  function reset() {
    values = initialAdjustments();
    swatches = original.swatches;
    showAdjustment(false);
  }

  function open() {
    const palette = getPalette();
    if (activePairs(palette.roleMap, palette.swatches).some((check) => !check.pass)) {
      showToast('Fix the failing contrast checks before adjusting the palette.');
      return;
    }
    if (palette.swatches.every((swatch) => swatch.locked)) {
      showToast('Unlock a swatch to adjust the palette.');
      return;
    }
    original = palette;
    reset();
    openDialog(dialog);
  }

  function adjust(event) {
    const input = event.target;
    if (input.type !== 'range') return;
    const result = limitAdjustment(
      original.swatches,
      original.roleMap,
      values,
      input.name,
      Number(input.value),
    );
    values[input.name] = result.value;
    swatches = result.swatches;
    showAdjustment(result.limited);
  }

  function finish(apply) {
    if (!original) return;
    const changed = swatches.some((swatch, index) => swatch.hex !== original.swatches[index].hex);
    if (apply && changed) commit({ ...original, swatches });
    original = null;
    closeDialog(dialog);
    preview(getPalette());
  }

  byId('adjust-button').addEventListener('click', open);
  byId('simulator-adjust').addEventListener('click', open);
  bindDismiss(dialog, ['adjust-close', 'adjust-cancel'], () => finish(false));
  byId('adjust-reset').addEventListener('click', reset);
  form.addEventListener('input', adjust);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    finish(true);
  });
}

function adjustControl(name, { label, limit }) {
  const control = cloneTemplate('adjust-template');
  const id = 'adjust-' + name;
  control.htmlFor = id;
  control.querySelector('span').textContent = label;
  control.querySelector('output').setAttribute('for', id);
  Object.assign(control.querySelector('input'), { name, id, min: -limit, max: limit });
  return control;
}

function renderAdjustment({ swatches, values, limited }) {
  byId('adjust-status').textContent = limited
    ? 'Adjustment limited to keep all active contrast checks passing.'
    : '';
  byId('adjust-preview').replaceChildren(...swatches.map(({ hex }) => colourChip(hex, hex)));
  for (const input of form.querySelectorAll('input[type="range"]')) {
    const value = values[input.name];
    input.value = value;
    input.parentElement.querySelector('output').value = value > 0 ? `+${value}` : String(value);
  }
}

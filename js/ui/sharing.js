import { COLOR_FORMATS, formatColor } from '../color.js';
import { EXPORTS, prepareExport } from '../export.js';
import { paletteHash } from '../workspace.js';
import { byId, colourChip, setOptions, topmostOpenDialog } from './dom.js';
import { bindDismiss, openDialog } from './dialogs.js';
import { copyText, showToast } from './feedback.js';
import { analysePalette } from './status.js';

const dialog = byId('export-dialog');
const exportFormat = byId('export-format');
const copyMenu = byId('copy-menu');

export function bindSharing({ getPalette, format, changeFormat }) {
  const select = byId('color-format');
  setOptions(select, Object.entries(COLOR_FORMATS));
  select.value = format;
  select.addEventListener('change', () => {
    if (Object.hasOwn(COLOR_FORMATS, select.value)) changeFormat(select.value);
  });
  byId('copy-all-button').addEventListener('click', () => {
    copyAll(getPalette().swatches, select.value);
    closeMenu();
  });
  document.addEventListener('click', (event) => {
    if (!copyMenu.contains(event.target)) copyMenu.open = false;
  });
  copyMenu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !copyMenu.open) return;
    event.preventDefault();
    closeMenu();
  });
  byId('copy-link-button').addEventListener('click', () => copyLink(getPalette()));

  const labels = Object.entries(EXPORTS).map(([key, target]) => [key, target.label]);
  setOptions(exportFormat, labels);
  // Keep Copy and Download on the exact snapshot shown in the preview.
  let current;
  function refreshExport() {
    const palette = getPalette();
    const { checks, warning } = analysePalette(palette);
    current = prepareExport({ ...palette, checks, now: new Date() }, exportFormat.value);
    renderExport(current, warning);
  }
  byId('export-button').addEventListener('click', () => {
    refreshExport();
    openDialog(dialog);
  });
  bindDismiss(dialog, ['export-close']);
  exportFormat.addEventListener('change', refreshExport);
  byId('export-copy').addEventListener('click', () => {
    copyText(current.text, 'Code copied.', 'Copy failed. Select the code and copy it manually.');
  });
  byId('export-download').addEventListener('click', () => {
    downloadFile(current);
    showToast(`${current.file} downloaded.`);
  });
}

function closeMenu() {
  copyMenu.open = false;
  copyMenu.querySelector('summary').focus();
}

function copyAll(swatches, format) {
  copyText(
    swatches.map((swatch) => formatColor(swatch.hex, format)).join('\n'),
    `Copied ${swatches.length} colours as ${COLOR_FORMATS[format]}.`,
    'Copy failed. Copy each colour from its swatch.',
  );
}

function copyLink(palette) {
  copyText(
    window.location.href.split('#')[0] + paletteHash(palette),
    'Link copied. It opens this palette in any browser.',
    'Copy failed. Copy the address from the browser instead.',
  );
}

function renderExport({ text, canCopy, tokens }, warning) {
  const notice = byId('export-warning');
  if (notice.textContent !== warning) {
    notice.hidden = !warning;
    notice.textContent = warning;
  }
  byId('export-code').textContent = text;
  byId('export-copy').disabled = !canCopy;
  const chips = tokens.map(({ name, hex }) => colourChip(hex, name + ' ' + hex));
  byId('export-preview').replaceChildren(...chips);
}

function downloadFile({ file, data, mime }) {
  const host = topmostOpenDialog() ?? document.body;
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file;
  host.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

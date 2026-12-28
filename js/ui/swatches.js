import { bestOverlayColor, normalizeHex } from '../color.js';
import { canvasLabel, schemeLabel } from '../harmony.js';
import { ROLE_LABELS } from '../roles.js';
import { byId, cloneTemplate } from './dom.js';
import { showToast } from './feedback.js';
import { analysePalette, paintBadge } from './status.js';
import { renderSimulator } from './simulator.js';

export function renderPalette(palette, actions) {
  const articles = palette.swatches.map((swatch) => createSwatch(swatch, actions));
  byId('palette').replaceChildren(...articles);
  byId('palette-size').value = String(palette.swatches.length);
  byId('scheme-label').textContent = schemeLabel(palette.scheme);
  byId('polarity-label').textContent = canvasLabel(palette.polarity);
  refreshAnalysis(palette);
}

export function refreshAnalysis(palette) {
  const analysis = analysePalette(palette);
  const badge = byId('status-badge');
  paintBadge(badge, analysis);
  badge.setAttribute('aria-label', analysis.ariaLabel);
  renderSimulator(palette, analysis);
}

function createSwatch(swatch, { edit, toggleLock, copy }) {
  const article = cloneTemplate('swatch-template');
  const label = ROLE_LABELS[swatch.role];
  const picker = article.querySelector('.color-input');
  const input = article.querySelector('.hex-input');
  const lock = article.querySelector('[data-action="lock"]');
  const copyButton = article.querySelector('[data-action="copy"]');

  article.dataset.id = swatch.id;
  article.dataset.role = swatch.role;
  article.querySelector('.role-name').textContent = label;
  picker.setAttribute('aria-label', 'Pick colour for ' + label);
  input.setAttribute('aria-label', 'Hex code for ' + label);
  copyButton.setAttribute('aria-label', 'Copy hex for ' + label);
  lock.title = 'Lock ' + label;
  lock.setAttribute('aria-label', lock.title);
  paintColour(article, swatch.hex);
  paintLock(lock, swatch.locked);

  // Keep the picker mounted while its native dialog sends continuous input.
  function apply(value) {
    const hex = normalizeHex(value);
    if (!hex || hex === swatch.hex) {
      input.value = swatch.hex;
      if (!hex) showToast('Enter a valid hex code, such as #A76B3E.');
      return;
    }
    edit(swatch, hex);
    paintColour(article, hex);
  }

  picker.addEventListener('input', () => apply(picker.value));
  picker.addEventListener('change', () => {
    apply(picker.value);
    picker.blur();
  });
  input.addEventListener('change', () => apply(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    if (event.key === 'Enter') apply(input.value);
    else input.value = swatch.hex;
    input.blur();
  });
  input.addEventListener('focus', () => {
    requestAnimationFrame(() => {
      if (document.activeElement === input) input.select();
    });
  });

  lock.addEventListener('click', (event) => {
    toggleLock(swatch);
    paintLock(lock, swatch.locked);
    if (event.detail > 0) lock.blur();
  });
  copyButton.addEventListener('click', (event) => {
    copy(swatch.hex);
    // Return Space to palette generation after pointer use.
    if (event.detail > 0) copyButton.blur();
  });
  return article;
}

function paintColour(article, hex) {
  const overlay = bestOverlayColor(hex);
  article.style.setProperty('--swatch', hex);
  article.style.setProperty('--on-swatch', overlay);
  article.style.setProperty('--on-swatch-inverse', overlay === '#000000' ? '#FFFFFF' : '#000000');
  article.querySelector('.hex-input').value = hex;
  article.querySelector('.color-input').value = hex.toLowerCase();
}

export function paintLock(button, locked) {
  button.setAttribute('aria-pressed', String(locked));
  button.querySelector('use').setAttribute('href', locked ? '#i-lock-closed' : '#i-lock-open');
}

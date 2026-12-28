import { AA_LARGE, AA_TEXT, AA_UI } from '../color.js';
import { formatRatio } from '../export.js';
import { byId, cloneTemplate } from './dom.js';
import { hideToast } from './feedback.js';
import { previewColours, renderPreviews } from './previews.js';
import { analysePalette } from './status.js';

const simulator = byId('simulator');
const toggle = byId('simulator-button');
let returnFocus = null;

export function bindSimulator({ getPalette, rotate }) {
  byId('body-threshold').textContent = `${AA_TEXT}:1`;
  byId('large-threshold').textContent = `${AA_LARGE}:1`;
  byId('ui-threshold').textContent = `${AA_UI}:1`;
  toggle.addEventListener('click', () => openSimulator(getPalette(), false));
  byId('status-badge').addEventListener('click', () => openSimulator(getPalette(), true));
  byId('simulator-rotate').addEventListener('click', rotate);
  byId('simulator-close').addEventListener('click', closeSimulator);
  simulator.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeSimulator();
  });
}

function openSimulator(palette, focusChecks) {
  hideToast();
  returnFocus = document.activeElement;
  simulator.hidden = false;
  toggle.setAttribute('aria-expanded', 'true');
  toggle.classList.add('is-active');
  renderSimulator(palette, analysePalette(palette));
  simulator.showModal();
  simulator.scrollTop = 0;
  if (focusChecks) focusChecksSection();
  else byId('simulator-close').focus();
}

export function closeSimulator() {
  hideToast();
  simulator.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');
  toggle.classList.remove('is-active');
  simulator.close();
  if (returnFocus instanceof HTMLElement) returnFocus.focus();
}

function focusChecksSection() {
  byId('checks-title').focus({ preventScroll: true });
  byId('checks-title').scrollIntoView({ block: 'start' });
}

export function renderSimulator(palette, { checks, summary }) {
  if (simulator.hidden) return;
  renderPreviews(previewColours(palette));
  byId('checks-summary').textContent =
    `${summary} WCAG 2.2 AA. Text needs ${AA_TEXT}:1. Accent and support fills need ${AA_UI}:1.`;
  byId('contrast-body').replaceChildren(...checks.map(checkRow));
}

function checkRow(check) {
  const row = cloneTemplate('check-template');
  row.cells[0].prepend(check.label);
  row.querySelector('.th-threshold').textContent = `Needs ${check.required}:1`;
  row.cells[1].textContent = formatRatio(check.ratio);
  const needsBodyCheck = check.bodyPass || check.required >= AA_TEXT;
  row.cells[2].append(resultBadge(needsBodyCheck ? check.bodyPass : null));
  row.cells[3].append(resultBadge(check.largePass));
  row.cells[4].append(resultBadge(check.uiPass));
  return row;
}

function resultBadge(pass) {
  const badge = cloneTemplate('result-template');
  if (pass === null) {
    badge.classList.add('result-na');
    badge.textContent = 'Not needed';
    return badge;
  }
  badge.classList.add(pass ? 'result-pass' : 'result-fail');
  badge.querySelector('use').setAttribute('href', pass ? '#i-check' : '#i-close');
  badge.append(pass ? 'Pass' : 'Fail');
  return badge;
}

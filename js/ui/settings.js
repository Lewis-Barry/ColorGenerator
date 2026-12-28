import { CANVASES, HARMONY_SCHEMES } from '../harmony.js';
import { MOOD_WORDS } from '../mood.js';
import { TINTS } from '../workspace.js';
import { byId, cloneTemplate } from './dom.js';
import { bindDismiss, closeDialog, openDialog } from './dialogs.js';

const settingsForm = byId('settings-form');
const settingsDialog = byId('settings-dialog');
const moodForm = byId('mood-form');
const moodDialog = byId('mood-dialog');

export function bindSettings({ getSettings, apply }) {
  const schemes = Object.entries(HARMONY_SCHEMES).map(([key, scheme]) => [key, scheme.label]);
  renderChoices('scheme', [['', 'Any'], ...schemes]);
  renderChoices('polarity', [['', 'Any'], ...Object.entries(CANVASES)]);
  renderChoices('tint', Object.entries(TINTS));
  renderChoices(
    'mood',
    MOOD_WORDS.map((word) => [word, word]),
  );

  for (const id of ['settings-button', 'simulator-settings']) {
    byId(id).addEventListener('click', () => openSettings(getSettings()));
  }
  for (const id of ['mood-button', 'simulator-mood']) {
    byId(id).addEventListener('click', () => openMoods(getSettings().moods));
  }
  bindDismiss(settingsDialog, ['settings-close', 'settings-cancel']);
  bindDismiss(moodDialog, ['mood-close', 'mood-cancel']);
  byId('mood-clear').addEventListener('click', () => moodForm.reset());
  settingsForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const options = Object.fromEntries(new FormData(settingsForm));
    apply(options, settingsDialog);
  });
  moodForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const moods = new FormData(moodForm).getAll('mood');
    apply({ moods }, moodDialog);
  });
}

function renderChoices(name, choices) {
  const labels = choices.map(([value, text]) => {
    const label = cloneTemplate('choice-template');
    const input = label.querySelector('input');
    input.name = name;
    input.value = value;
    if (name === 'mood') input.type = 'checkbox';
    if (name === 'scheme' && !value) label.classList.add('choice-wide');
    label.querySelector('.choice-body').textContent = text;
    return label;
  });
  byId(name + '-choices').replaceChildren(...labels);
}

export function updateMoodButtons(moods) {
  const label = moods.length ? `Mood (${moods.length})` : 'Mood';
  byId('mood-button').textContent = label;
  byId('simulator-mood').textContent = label;
}

function openMoods(moods) {
  for (const input of moodForm.querySelectorAll('input')) {
    input.checked = moods.includes(input.value);
  }
  openDialog(moodDialog);
}

function openSettings(settings) {
  for (const input of settingsForm.querySelectorAll('input')) {
    input.checked = input.value === (settings[input.name] ?? '');
  }
  openDialog(settingsDialog);
  requestAnimationFrame(() => {
    if (settingsDialog.open) settingsForm.querySelector('input[name="scheme"]:checked')?.focus();
  });
}

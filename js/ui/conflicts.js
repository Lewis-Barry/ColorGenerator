import { formatRatio } from '../export.js';
import { ROLE_LABELS } from '../roles.js';
import { bindDismiss, closeDialog, openDialog } from './dialogs.js';
import { byId } from './dom.js';

const dialog = byId('conflict-dialog');

export function bindConflicts(retry) {
  bindDismiss(dialog, []);
  byId('conflict-actions').addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-conflict-cancel')) {
      closeDialog(dialog);
      return;
    }
    retry(button.dataset.conflictUnlock, dialog);
  });
}

function describeConflict({ conflicts, blockers }, swatches) {
  const locked = swatches.filter((swatch) => swatch.locked && blockers.includes(swatch.role));
  const roles = locked.map((swatch) => swatch.role);
  if (conflicts.length) {
    const details = conflicts.map(
      ({ label, ratio, required }) => `${label} is ${formatRatio(ratio)}. AA needs ${required}:1.`,
    );
    return {
      roles,
      details,
      message: 'Locked swatches fail AA. Unlock one and generate a compliant palette.',
    };
  }
  if (roles.length) {
    const names = roles.map((role) => ROLE_LABELS[role]).join(', ');
    return {
      roles,
      details: [`Locked swatches: ${names}.`],
      message:
        'No AA palette fits these locked swatches. Unlock one and generate a compliant palette.',
    };
  }
  return {
    roles,
    details: [],
    message: 'No AA palette could be generated. Close this dialog and try again.',
  };
}

function actionButton(label, action) {
  const button = document.createElement('button');
  button.className = 'button';
  button.type = 'button';
  button.textContent = label;
  button.dataset[action] = '';
  return button;
}

export function showConflict(result, swatches) {
  const { roles, details, message } = describeConflict(result, swatches);
  byId('conflict-message').textContent = message;
  const items = details.map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  });
  byId('conflict-list').replaceChildren(...items);
  const actions = roles.map((role) => {
    const button = actionButton(`Unlock ${ROLE_LABELS[role]} and generate`, 'conflictUnlock');
    button.dataset.conflictUnlock = role;
    return button;
  });
  if (roles.length) {
    const all = actionButton('Unlock all and generate', 'conflictAll');
    all.classList.add('button-primary');
    actions.push(all);
  }
  actions.push(actionButton(roles.length ? 'Cancel' : 'Close', 'conflictCancel'));
  byId('conflict-actions').replaceChildren(...actions);
  openDialog(dialog);
}

import { byId } from './dom.js';
import { hideToast } from './feedback.js';

let pendingConfirm = null;

export function openDialog(dialog) {
  hideToast();
  if (!dialog.open) dialog.showModal();
}

export function closeDialog(dialog) {
  if (dialog.open) dialog.close();
}

export function bindDismiss(dialog, buttons, dismiss = () => closeDialog(dialog)) {
  for (const id of buttons) byId(id).addEventListener('click', dismiss);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dismiss();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) dismiss();
  });
}

export function bindConfirmation() {
  const dialog = byId('confirm-dialog');
  bindDismiss(dialog, ['confirm-cancel'], () => settleConfirm(false));
  byId('confirm-ok').addEventListener('click', () => settleConfirm(true));
  // A queued close event can arrive after the next confirmation has opened.
  dialog.addEventListener('close', () => {
    if (!dialog.open && pendingConfirm) settleConfirm(false);
  });
}

function settleConfirm(value) {
  const resolve = pendingConfirm;
  pendingConfirm = null;
  closeDialog(byId('confirm-dialog'));
  resolve?.(value);
}

export function askConfirm({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
}) {
  return new Promise((resolve) => {
    pendingConfirm = resolve;
    byId('confirm-title').textContent = title;
    byId('confirm-message').textContent = message;
    byId('confirm-ok').textContent = confirmLabel;
    byId('confirm-cancel').textContent = cancelLabel;
    byId('confirm-ok').classList.toggle('is-danger', Boolean(danger));
    byId('confirm-ok').classList.toggle('button-primary', !danger);
    openDialog(byId('confirm-dialog'));
  });
}

import { byId, topmostOpenDialog } from './dom.js';

const TOAST_DURATION_MS = 2800;
const FADE_DELAY_MS = 220;
const toast = byId('toast');
let toastTimer;
let fadeTimer;

function closePopover() {
  try {
    if (toast.hidePopover && toast.matches(':popover-open')) toast.hidePopover();
  } catch {
    // The browser may already have dismissed it.
  }
}

export function hideToast() {
  clearTimeout(toastTimer);
  clearTimeout(fadeTimer);
  toast.classList.remove('is-visible');
  closePopover();
}

export function showToast(message) {
  hideToast();
  toast.textContent = message;
  try {
    toast.showPopover?.();
  } catch {
    // Fall back to a fixed element when the popover API is unavailable.
  }
  // Restart the transition even for consecutive messages.
  void toast.offsetWidth;
  toast.classList.add('is-visible');
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    fadeTimer = setTimeout(closePopover, FADE_DELAY_MS);
  }, TOAST_DURATION_MS);
}

export async function copyText(text, successMessage, failureMessage) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (!copyWithSelection(text)) {
      showToast(failureMessage);
      return;
    }
  }
  showToast(successMessage);
}

function copyWithSelection(text) {
  const host = topmostOpenDialog() ?? document.body;
  const previous = document.activeElement;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.readOnly = true;
  textarea.className = 'clipboard-fallback';
  host.append(textarea);
  textarea.focus();
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previous instanceof HTMLElement && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
  }
}

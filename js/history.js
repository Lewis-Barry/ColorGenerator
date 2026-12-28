import { snapshotPalette } from './workspace.js';

const UNDO_LIMIT = 50;
const PICKER_EDIT_WINDOW_MS = 1000;

export function createHistory({ limit = UNDO_LIMIT, editWindowMs = PICKER_EDIT_WINDOW_MS } = {}) {
  const snapshots = [];
  let lastEdit = null;

  function push(palette) {
    snapshots.push(snapshotPalette(palette));
    if (snapshots.length > limit) snapshots.shift();
  }

  function recordEdit(palette, id, now) {
    // A picker can fire many input events for one continuous drag.
    if (lastEdit?.id !== id || now - lastEdit.at > editWindowMs) push(palette);
    lastEdit = { id, at: now };
  }

  function undo() {
    const previous = snapshots.pop();
    if (previous) lastEdit = null;
    return previous;
  }

  return {
    push,
    recordEdit,
    undo,
    resetEdit() {
      lastEdit = null;
    },
    get canUndo() {
      return snapshots.length > 0;
    },
  };
}

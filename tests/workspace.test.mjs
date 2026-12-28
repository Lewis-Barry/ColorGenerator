import test from 'node:test';
import assert from 'node:assert/strict';

import { createHistory } from '../js/history.js';
import { rotateRoleMap } from '../js/roles.js';
import {
  paletteHash,
  parsePaletteHash,
  replacesWorkspace,
  sanitisePaletteData,
  sanitiseSettings,
  upsertSaved,
} from '../js/workspace.js';

const LINK = '#c=FFFFFF-000000-005599&s=split&p=light';

test('share links preserve role order and drop locks and rotated assignments', () => {
  const original = parsePaletteHash(LINK);
  const rotated = rotateRoleMap(original.roleMap, original.swatches);
  original.swatches[2].locked = true;
  const hash = paletteHash({ ...original, roleMap: rotated });
  assert.equal(hash, LINK);
  const shared = parsePaletteHash(hash);
  assert.equal(shared.swatches[2].locked, false);
  assert.deepEqual(shared.roleMap, {
    background: 's1',
    surface: 's1',
    text: 's2',
    muted: 's2',
    accent: 's3',
  });
});

test('reloading the same colours keeps local locks, while a different link replaces them', () => {
  const local = parsePaletteHash(LINK);
  local.swatches[0].locked = true;
  assert.equal(replacesWorkspace(local, null), false);
  assert.equal(replacesWorkspace(null, parsePaletteHash(LINK)), true);
  assert.equal(replacesWorkspace(local, parsePaletteHash(LINK.replace('split', 'triadic'))), false);
  assert.equal(replacesWorkspace(local, parsePaletteHash(LINK.replace('005599', '004488'))), true);
  assert.equal(
    replacesWorkspace(local, parsePaletteHash(LINK.replace('005599', '005599-EEE'))),
    true,
  );
});

test('links accept short hex codes and reject malformed colours, sizes and settings', () => {
  const shorthand = parsePaletteHash('#c=fff-000-abc&s=analogous&p=dark');
  assert.equal(shorthand.swatches[2].hex, '#AABBCC');
  for (const invalid of [
    '#c=fff-000&s=analogous&p=dark',
    LINK.replace('005599', 'g00'),
    LINK.replace('split', 'constructor'),
    LINK.replace('light', 'blue'),
  ]) {
    assert.equal(parsePaletteHash(invalid), null, invalid);
  }
});

test('workspace validation repairs missing assignments independently and rejects duplicate IDs or roles', () => {
  const raw = parsePaletteHash(LINK);
  raw.roleMap = { accent: 's1', text: 's999' };
  const valid = sanitisePaletteData(raw);
  assert.equal(valid.roleMap.accent, 's1');
  assert.equal(valid.roleMap.text, 's2');
  raw.swatches[0].id = 's2';
  assert.equal(sanitisePaletteData(raw), null);
  raw.swatches[0].id = 's1';
  raw.swatches[0].role = 'text';
  assert.equal(sanitisePaletteData(raw), null);
});

test('invalid preferences fall back individually and mood order survives deduplication', () => {
  const settings = sanitiseSettings({
    scheme: 'split',
    polarity: 'bad',
    format: 'bad',
    tint: '',
    moods: ['nature', 'unknown', 'calm', 'nature'],
  });
  assert.deepEqual(settings, {
    scheme: 'split',
    polarity: null,
    tint: 'tinted',
    format: 'hex',
    moods: ['nature', 'calm'],
  });
});

test('malformed storage keys cannot break workspace recovery', () => {
  const invalid = { toString: null };
  const raw = parsePaletteHash(LINK);
  assert.equal(sanitisePaletteData({ ...raw, scheme: invalid }), null);
  assert.equal(sanitiseSettings({ format: invalid }).format, 'hex');
});

test('saving updates matching palettes, snapshots locks and distinguishes role rotation', () => {
  const palette = parsePaletteHash(LINK);
  const saved = upsertSaved([], palette, 1, () => 'first');
  palette.swatches[1].locked = true;
  const updated = upsertSaved(saved, palette, 2, () => assert.fail('unexpected new ID'));
  assert.equal(saved[0].swatches[1].locked, false);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, 'first');
  assert.equal(updated[0].savedAt, 2);
  assert.equal(updated[0].swatches[1].locked, true);
  palette.roleMap = rotateRoleMap(palette.roleMap, palette.swatches);
  const rotated = upsertSaved(updated, palette, 3, () => 'second');
  assert.deepEqual(
    rotated.map((item) => item.id),
    ['second', 'first'],
  );
});

test('picker edits coalesce at exactly one second and expire a millisecond later', () => {
  const history = createHistory();
  const palette = parsePaletteHash(LINK);
  const background = palette.swatches[0];
  history.recordEdit(palette, background.id, 0);
  background.hex = '#EEEEEE';
  history.recordEdit(palette, background.id, 1000);
  background.hex = '#DDDDDD';
  history.recordEdit(palette, background.id, 2001);
  background.hex = '#CCCCCC';
  assert.equal(history.undo().swatches[0].hex, '#DDDDDD');
  assert.equal(history.undo().swatches[0].hex, '#FFFFFF');
  assert.equal(history.canUndo, false);
});

test('changing swatch or undoing starts a new edit and history drops its oldest snapshot', () => {
  const history = createHistory({ limit: 2 });
  const palette = parsePaletteHash(LINK);
  history.recordEdit(palette, 's1', 0);
  palette.swatches[0].hex = '#EEEEEE';
  history.recordEdit(palette, 's2', 1);
  palette.swatches[1].hex = '#111111';
  history.recordEdit(palette, 's1', 2);
  const restored = history.undo();
  assert.equal(restored.swatches[1].hex, '#111111');
  history.recordEdit(restored, 's1', 3);
  assert.deepEqual(history.undo(), restored);
  assert.equal(history.undo().swatches[1].hex, '#000000');
  assert.equal(history.undo(), undefined);
});

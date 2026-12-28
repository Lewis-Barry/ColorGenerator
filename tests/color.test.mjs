import test from 'node:test';
import assert from 'node:assert/strict';

import {
  bestOverlayColor,
  contrastRatio,
  hexToOklch,
  hexToRgb,
  meetsRatio,
  normalizeHex,
  oklchToHex,
  passesContrast,
  relativeLuminance,
  rgbToHex,
} from '../js/color.js';

test('normalizeHex accepts three and six digit values and rejects bad input', () => {
  assert.equal(normalizeHex('#abc'), '#AABBCC');
  assert.equal(normalizeHex('a8763e'), '#A8763E');
  assert.equal(normalizeHex('  #F7f3E3 '), '#F7F3E3');
  assert.equal(normalizeHex('#12345'), null);
  assert.equal(normalizeHex('teal'), null);
  assert.equal(normalizeHex(null), null);
  assert.equal(normalizeHex(''), null);
});

test('hex and RGB conversion round trips', () => {
  for (const hex of ['#000000', '#FFFFFF', '#A8763E', '#2F6FED', '#0B7A53']) {
    assert.equal(rgbToHex(hexToRgb(hex)), hex);
  }
});

test('WCAG contrast matches known reference values', () => {
  assert.equal(contrastRatio('#000000', '#FFFFFF'), 21);
  assert.equal(contrastRatio('#FFFFFF', '#000000'), 21);
  assert.equal(contrastRatio('#777777', '#FFFFFF'), contrastRatio('#FFFFFF', '#777777'));
  assert.ok(contrastRatio('#777777', '#FFFFFF') < 4.5);
  assert.ok(contrastRatio('#767676', '#FFFFFF') >= 4.5);
  assert.ok(contrastRatio('#767676', '#767676') === 1);
  assert.equal(passesContrast('#767676', '#FFFFFF', 4.5), true);
  assert.equal(passesContrast('#777777', '#FFFFFF', 4.5), false);
});

test('relative luminance runs from black to white', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.ok(Math.abs(relativeLuminance('#FFFFFF') - 1) < 1e-12);
});

test('in-gamut hex colours survive an OKLCH round trip', () => {
  for (const hex of [
    '#000000',
    '#FFFFFF',
    '#A8763E',
    '#F7F3E3',
    '#ECF0F1',
    '#6F1A07',
    '#2B2118',
    '#2F6FED',
    '#0B7A53',
  ]) {
    assert.equal(oklchToHex(hexToOklch(hex)), hex, hex);
  }
});

test('out-of-gamut OKLCH requests map to valid in-gamut hex', () => {
  for (const colour of [
    { l: 0.72, c: 0.4, h: 150 },
    { l: 0.55, c: 0.35, h: 300 },
    { l: 0.05, c: 0.3, h: 30 },
    { l: 0.99, c: 0.3, h: 250 },
  ]) {
    const hex = oklchToHex(colour);
    assert.match(hex, /^#[0-9A-F]{6}$/);
    const actual = hexToOklch(hex);
    assert.ok(actual.l >= 0 && actual.l <= 1);
    assert.ok(actual.c >= 0);
  }
});

test('bestOverlayColor always clears 4.5:1 with pure black or white', () => {
  for (const hex of [
    '#000000',
    '#FFFFFF',
    '#777777',
    '#A8763E',
    '#6F1A07',
    '#ECF0F1',
    '#FFD400',
    '#2F6FED',
  ]) {
    const overlay = bestOverlayColor(hex);
    assert.ok(['#000000', '#FFFFFF'].includes(overlay));
    assert.ok(contrastRatio(hex, overlay) >= 4.5, `${hex} with ${overlay}`);
  }
});

test('contrast comparisons accept equality and floating-point noise without rounding failures up', () => {
  for (const threshold of [3, 4.5]) {
    assert.equal(meetsRatio(threshold, threshold), true);
    assert.equal(meetsRatio(threshold - 0.5e-9, threshold), true);
    assert.equal(meetsRatio(threshold - 2e-9, threshold), false);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { withIds } from './fixtures.mjs';
import { adjustColours, initialAdjustments, limitAdjustment } from '../js/adjust.js';
import {
  activePairs,
  canonicalRoleMap,
  createRng,
  generateFresh,
  rotateRoleMap,
} from '../js/generate.js';

const zero = initialAdjustments();

function palette() {
  return withIds(generateFresh({ size: 5, rng: createRng(21) }).swatches);
}

test('adjustments preserve zero and locked colours while changing unlocked colours', () => {
  const swatches = palette();
  swatches[2].locked = true;
  assert.deepEqual(adjustColours(swatches, zero), swatches);
  for (const name of Object.keys(zero)) {
    const adjusted = adjustColours(swatches, { ...zero, [name]: 30 });
    assert.equal(adjusted[2].hex, swatches[2].hex);
    assert.ok(
      adjusted.some((swatch, index) => swatch.hex !== swatches[index].hex),
      name,
    );
  }
});

test('sliders stop before active contrast fails and can move back', () => {
  const swatches = [
    { id: 's1', role: 'background', hex: '#FFFFFF', locked: true },
    { id: 's2', role: 'text', hex: '#111111', locked: false },
    { id: 's3', role: 'accent', hex: '#777777', locked: false },
  ];
  const roles = canonicalRoleMap(swatches);
  const first = limitAdjustment(swatches, roles, zero, 'brightness', 100);
  assert.equal(first.limited, true);
  assert.ok(first.value >= 0 && first.value < 100);
  assert.equal(first.swatches[0].hex, swatches[0].hex);
  assert.ok(activePairs(roles, first.swatches).every((check) => check.pass));
  const back = limitAdjustment(
    swatches,
    roles,
    { ...zero, brightness: first.value },
    'brightness',
    0,
  );
  assert.equal(back.value, 0);
  assert.deepEqual(back.swatches, swatches);
});

test('combined adjustments honour rotated simulator roles', () => {
  const swatches = [
    { id: 's1', role: 'background', hex: '#FFFFFF', locked: false },
    { id: 's2', role: 'text', hex: '#000000', locked: false },
    { id: 's3', role: 'accent', hex: '#777777', locked: false },
  ];
  const roles = rotateRoleMap(canonicalRoleMap(swatches), swatches);
  assert.ok(activePairs(roles, swatches).every((check) => check.pass));
  let values = { ...zero };
  for (const name of Object.keys(values)) {
    const result = limitAdjustment(swatches, roles, values, name, 80);
    values = { ...values, [name]: result.value };
    assert.ok(
      activePairs(roles, result.swatches).every((check) => check.pass),
      name,
    );
  }
});

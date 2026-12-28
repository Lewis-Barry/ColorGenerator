import test from 'node:test';
import assert from 'node:assert/strict';
import { withIds } from './fixtures.mjs';

import { activePairs, canonicalRoleMap, createRng, generateFresh } from '../js/generate.js';
import { contrastRatio, formatColor } from '../js/color.js';
import { deriveTokens } from '../js/derive.js';
import {
  buildAseExport,
  buildCssExport,
  buildJsonExport,
  buildTailwindExport,
  buildTokens,
  formatRatio,
  prepareExport,
} from '../js/export.js';

const NOW = new Date('2026-12-18T14:32:00Z');

test('formatRatio truncates so near-threshold failures cannot display as passing', () => {
  assert.equal(formatRatio(4.5), '4.50:1');
  assert.equal(formatRatio(4.999), '4.99:1');
  assert.equal(formatRatio(4.499), '4.49:1');
  assert.equal(formatRatio(21), '21.00:1');
});

test('CSS export contains active role variables and a passing header', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'analogous',
    polarity: 'light',
    rng: createRng(120),
  });
  const swatches = withIds(fresh.swatches);
  const roleMap = canonicalRoleMap(swatches);
  const checks = activePairs(roleMap, swatches);
  const css = buildCssExport({
    swatches,
    roleMap,
    scheme: fresh.scheme,
    polarity: fresh.polarity,
    checks,
    now: NOW,
  });

  const byId = new Map(swatches.map((swatch) => [swatch.id, swatch]));
  for (const role of ['background', 'surface', 'text', 'muted', 'accent']) {
    assert.ok(css.includes(`  --color-${role}: ${byId.get(roleMap[role]).hex};`), role);
  }
  assert.ok(!css.includes('--color-support-'));
  assert.match(css, /Harmony: Analogous/);
  assert.match(css, /Canvas: Light UI/);
  assert.match(css, /WCAG 2\.2 AA role pairings: Pass/);
  assert.ok(!css.includes('failing'));
});

test('CSS export follows the active simulator mapping and includes supports', () => {
  const fresh = generateFresh({
    size: 7,
    scheme: 'triadic',
    polarity: 'dark',
    rng: createRng(121),
  });
  const swatches = withIds(fresh.swatches);
  const roleMap = { ...canonicalRoleMap(swatches) };
  const textSwatch = swatches.find((swatch) => swatch.role === 'text');
  const accentSwatch = swatches.find((swatch) => swatch.role === 'accent');
  roleMap.accent = textSwatch.id;
  roleMap.text = accentSwatch.id;

  const checks = activePairs(roleMap, swatches);
  const css = buildCssExport({
    swatches,
    roleMap,
    scheme: fresh.scheme,
    polarity: fresh.polarity,
    checks,
    now: NOW,
  });
  assert.ok(css.includes(`  --color-text: ${accentSwatch.hex};`));
  assert.ok(css.includes(`  --color-accent: ${textSwatch.hex};`));
  assert.ok(css.includes('--color-support-1:'));
  assert.ok(css.includes('--color-support-2:'));
  assert.ok(!css.includes('--color-support-3:'));
  assert.match(css, /Canvas: Dark UI/);
});

test('CSS export lists failing pairings in the warning header', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'complementary',
    polarity: 'light',
    rng: createRng(122),
  });
  const swatches = withIds(fresh.swatches).map((swatch) =>
    swatch.role === 'background' || swatch.role === 'text' ? { ...swatch, hex: '#777777' } : swatch,
  );
  const roleMap = canonicalRoleMap(swatches);
  const checks = activePairs(roleMap, swatches);
  const failing = checks.filter((check) => !check.pass);
  assert.ok(failing.length > 0);

  const css = buildCssExport({
    swatches,
    roleMap,
    scheme: fresh.scheme,
    polarity: fresh.polarity,
    checks,
    now: NOW,
  });
  assert.ok(css.includes(`WCAG 2.2 AA role pairings: ${failing.length} failing`));
  for (const check of failing) {
    assert.ok(
      css.includes(`${check.label}: ${formatRatio(check.ratio)} (needs ${check.required}:1)`),
      check.label,
    );
  }
  assert.ok(css.startsWith('/* Palette studio export'));
  assert.ok(css.trimEnd().endsWith('}'));
});

test('derived tokens are usable: on-accent, link and status colours clear 4.5:1, border 3:1', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const fresh = generateFresh({ size: 5, rng: createRng(seed) });
    const roles = Object.fromEntries(fresh.swatches.map((swatch) => [swatch.role, swatch.hex]));
    const tokens = Object.fromEntries(deriveTokens(roles).map((token) => [token.name, token.hex]));
    assert.ok(contrastRatio(tokens['on-accent'], roles.accent) >= 4.5, `on-accent seed ${seed}`);
    for (const layer of [roles.background, roles.surface]) {
      for (const name of ['accent-text', 'success', 'warning', 'danger']) {
        assert.ok(contrastRatio(tokens[name], layer) >= 4.5, `${name} seed ${seed}`);
      }
      assert.ok(contrastRatio(tokens.border, layer) >= 3, `border seed ${seed}`);
    }
    for (const token of Object.values(tokens)) assert.match(token, /^#[0-9A-F]{6}$/);
  }
});

test('Tailwind, JSON and ASE exports carry every token', () => {
  const fresh = generateFresh({ size: 6, scheme: 'triadic', polarity: 'light', rng: createRng(7) });
  const swatches = withIds(fresh.swatches);
  const roleMap = canonicalRoleMap(swatches);
  const input = {
    swatches,
    roleMap,
    scheme: fresh.scheme,
    polarity: fresh.polarity,
    checks: activePairs(roleMap, swatches),
    now: NOW,
  };
  const tokens = buildTokens(input);
  assert.equal(tokens.length, 5 + 1 + 8 + 18);

  const tailwind = buildTailwindExport(input);
  const json = JSON.parse(buildJsonExport(input));
  for (const token of tokens) {
    assert.ok(tailwind.includes(`'${token.name}': '${token.hex}',`), token.name);
    assert.deepEqual(json.color[token.name], { $type: 'color', $value: token.hex });
  }

  const ase = buildAseExport(input);
  const view = new DataView(ase.buffer);
  assert.equal(String.fromCharCode(...ase.slice(0, 4)), 'ASEF');
  assert.equal(view.getUint32(8), tokens.length);
  let offset = 12;
  for (let index = 0; index < tokens.length; index += 1) {
    assert.equal(view.getUint16(offset), 1);
    offset += 6 + view.getUint32(offset + 2);
  }
  assert.equal(offset, ase.length, 'block lengths add up to the file size');
});

test('formatColor writes CSS-ready strings', () => {
  assert.equal(formatColor('#E4002B', 'hex'), '#E4002B');
  assert.equal(formatColor('#E4002B', 'rgb'), 'rgb(228, 0, 43)');
  assert.equal(formatColor('#E4002B', 'hsl'), 'hsl(349, 100%, 45%)');
  assert.equal(formatColor('#FFFFFF', 'hsl'), 'hsl(0, 0%, 100%)');
  assert.equal(formatColor('#FFFFFF', 'oklch'), 'oklch(1.000 0.000 0)');
  assert.match(formatColor('#E4002B', 'oklch'), /^oklch\(0\.\d{3} 0\.\d{3} \d+\)$/);
});

test('export snapshots keep binary downloads separate from previews and fall back to CSS', () => {
  const fresh = generateFresh({ size: 3, rng: createRng(18) });
  const swatches = withIds(fresh.swatches);
  const roleMap = canonicalRoleMap(swatches);
  const input = { ...fresh, swatches, roleMap, checks: activePairs(roleMap, swatches), now: NOW };
  const binary = prepareExport(input, 'ase');
  assert.equal(binary.file, 'palette-studio.ase');
  assert.equal(binary.canCopy, false);
  assert.ok(binary.data instanceof Uint8Array);
  assert.match(binary.text, /31 swatches/);
  assert.ok(binary.text.includes(swatches[2].hex));
  const fallback = prepareExport(input, 'unknown');
  assert.equal(fallback.file, 'palette-studio.css');
  assert.equal(fallback.text, buildCssExport(input));
  assert.equal(fallback.data, fallback.text);
  assert.equal(fallback.canCopy, true);
});

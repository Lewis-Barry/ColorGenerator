import test from 'node:test';
import assert from 'node:assert/strict';
import { withIds } from './fixtures.mjs';

import { contrastRatio, hexToOklch, hexToRgb, normalizeHex } from '../js/color.js';
import {
  activePairs,
  addSwatches,
  canonicalRoleMap,
  createRng,
  generateFresh,
  HARMONY_SCHEMES,
  regenerate,
  rolesForSize,
  rotateRoleMap,
} from '../js/generate.js';

const SCHEMES = Object.keys(HARMONY_SCHEMES);

function failingPairs(swatches) {
  const items = swatches.map((swatch, index) =>
    swatch.id ? swatch : { id: `check-${index}`, ...swatch },
  );
  return activePairs(canonicalRoleMap(items), items).filter((check) => !check.pass);
}

function assertCompliant(swatches, label) {
  const failures = failingPairs(swatches);
  assert.equal(failures.length, 0, `${label}: ${JSON.stringify(failures)}`);
}

test('Calm and Nature combine a cool canvas with a green accent regardless of word order', () => {
  for (const size of [3, 5, 8]) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const generate = (moods) => generateFresh({ size, moods, rng: createRng(seed) });
      const mix = generate(['calm', 'nature']);
      assert.deepEqual(mix, generate(['nature', 'unknown', 'calm', 'calm']));
      assert.notDeepEqual(mix.swatches, generate(['nature']).swatches);
      assert.notDeepEqual(mix.swatches, generate(['calm']).swatches);
      const canvas = hexToOklch(mix.swatches[0].hex);
      const accent = hexToOklch(mix.swatches[2].hex);
      assert.ok(canvas.c > 0.015 && canvas.h > 230 && canvas.h < 295);
      assert.ok(accent.c > 0.07 && accent.h > 125 && accent.h < 180);
      assertCompliant(mix.swatches, `Calm + Nature ${size}/${seed}`);
    }
  }
});

test('a four-word blend carries its third and fourth colours into the surface and added support', () => {
  const moods = ['warning', 'nature', 'calm', 'softness'];
  const { swatches, scheme } = generateFresh({ size: 5, moods, rng: createRng(3) });
  const { added } = addSwatches({
    existing: swatches,
    newSize: 6,
    scheme,
    moods,
    rng: createRng(4),
  });
  const palette = [...swatches, ...added];
  const hue = (role) => hexToOklch(palette.find((swatch) => swatch.role === role).hex).h;
  assert.ok(hue('accent') > 20 && hue('accent') < 60);
  assert.ok(hue('background') > 130 && hue('background') < 180);
  assert.ok(hue('surface') > 200 && hue('surface') < 270);
  assert.ok(hue('support-1') > 320 && hue('support-1') < 360);
  assertCompliant(palette, 'four-word blend');
});

test('soft and energetic words in the same family use different colour strengths', () => {
  for (const polarity of ['light', 'dark']) {
    for (let seed = 1; seed <= 12; seed += 1) {
      const accent = (word) =>
        hexToOklch(
          generateFresh({ size: 5, polarity, rng: createRng(seed), moods: [word] }).swatches[2].hex,
        );
      assert.ok(accent('softness').c < accent('playfulness').c * 0.65);
      assert.ok(accent('kindness').c < accent('warning').c);
    }
  }
});

test('a neutral mood sets the canvas without removing the colour of another mood', () => {
  for (const scheme of SCHEMES) {
    const generate = (polarity) =>
      generateFresh({
        size: 8,
        scheme,
        polarity,
        tint: 'neutral',
        moods: ['royalty', 'elegance'],
        rng: createRng(5),
      });
    for (const polarity of [null, 'light']) {
      const result = generate(polarity);
      assert.equal(result.polarity, polarity ?? 'dark');
      assert.equal(result.scheme, scheme);
      const accent = hexToOklch(result.swatches[2].hex);
      assert.ok(accent.h > 275 && accent.h < 330 && accent.c > 0.08);
      for (const i of [0, 1, 3, 4]) assert.ok(hexToOklch(result.swatches[i].hex).c < 0.03);
      assertCompliant(result.swatches, `Royalty + Elegance ${scheme}`);
    }
  }
});

test('expanding a neutral mood keeps added colours near-grey', () => {
  for (const word of ['grief', 'purity']) {
    for (const size of [3, 5]) {
      const moods = [word];
      const { swatches, scheme } = generateFresh({ size, moods, rng: createRng(1) });
      const { added } = addSwatches({
        existing: swatches,
        newSize: 8,
        moods,
        scheme,
        rng: createRng(42),
      });
      assert.ok(added.every((swatch) => hexToOklch(swatch.hex).c < 0.03));
      assertCompliant([...swatches, ...added], `${word} ${size} to 8`);
    }
  }
});

test('locked supports constrain the mood canvas or report an actionable conflict', () => {
  const swatches = withIds(generateFresh({ size: 6, rng: createRng(1) }).swatches);
  swatches[5] = { ...swatches[5], hex: '#08A2AA', locked: true };
  const generate = (polarity) =>
    regenerate({ swatches, moods: ['purity'], polarity, rng: createRng(1) });
  const result = generate(null);
  assert.equal(result.ok, true);
  assert.equal(result.swatches[5].hex, '#08A2AA');
  assertCompliant(result.swatches, 'locked support');
  const light = generate('light');
  assert.equal(light.polarity, 'light');
  assertCompliant(light.swatches, 'locked support on a light canvas');

  swatches[0] = { ...swatches[0], hex: '#DED8DB', locked: true };
  const fixed = generate(null);
  assert.equal(fixed.ok, false);
  assert.deepEqual(fixed.blockers, ['background', 'support-1']);
  assert.equal(fixed.conflicts[0].required, 3);

  swatches[0].locked = false;
  swatches[5].hex = '#FFFF00';
  const conflict = generate('light');
  assert.equal(conflict.ok, false);
  assert.deepEqual(conflict.blockers, ['support-1']);
});

test('mood generation steers accents while respecting contrast, canvas and locks', () => {
  for (const [word, hue] of [
    ['love', 25],
    ['nature', 145],
  ]) {
    for (const scheme of SCHEMES) {
      const palette = generateFresh({ size: 8, moods: [word], scheme, rng: createRng(42) });
      const actual = hexToOklch(palette.swatches.find((swatch) => swatch.role === 'accent').hex).h;
      assert.ok(Math.abs(((actual - hue + 540) % 360) - 180) < 35, `${word}/${scheme}: ${actual}`);
      assertCompliant(palette.swatches, `${word}/${scheme}`);
    }
  }
  for (const [word, polarity] of [
    ['grief', 'dark'],
    ['purity', 'light'],
  ]) {
    for (const size of [3, 5, 8]) {
      const palette = generateFresh({ size, moods: [word], rng: createRng(size) });
      assert.equal(palette.polarity, polarity);
      assert.ok(palette.swatches.every((swatch) => hexToOklch(swatch.hex).c < 0.03));
      assertCompliant(palette.swatches, `${word}/${size}`);
    }
  }
  const explicit = generateFresh({
    size: 5,
    moods: ['grief'],
    polarity: 'light',
    rng: createRng(4),
  });
  assert.equal(explicit.polarity, 'light');
  const swatches = withIds(explicit.swatches);
  swatches[2].locked = true;
  const regenerated = regenerate({ swatches, moods: ['nature'], rng: createRng(6) });
  assert.equal(regenerated.ok, true);
  assert.equal(regenerated.swatches[2].hex, swatches[2].hex);
  assertCompliant(regenerated.swatches, 'locked accent');
});

test('warning repeatedly generates vivid red-orange accents while retaining AA', () => {
  const swatches = withIds(generateFresh({ size: 5, rng: createRng(123) }).swatches);
  for (const polarity of ['light', 'dark']) {
    let vivid = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const result = regenerate({ swatches, moods: ['warning'], polarity, rng: createRng(seed) });
      assert.equal(result.ok, true);
      const accent = result.swatches.find((swatch) => swatch.role === 'accent');
      const { r, g, b } = hexToRgb(accent.hex);
      assert.ok(r > g && r > b, `${polarity}/${seed}: ${accent.hex}`);
      if (hexToOklch(accent.hex).c >= 0.15) vivid += 1;
      assertCompliant(result.swatches, `${polarity}/${seed}`);
    }
    assert.ok(vivid >= 32, `${polarity}: ${vivid} vivid accents`);
  }
});

test('rolesForSize returns the expected role sequence', () => {
  assert.deepEqual(rolesForSize(3), ['background', 'text', 'accent']);
  assert.deepEqual(rolesForSize(4), ['background', 'text', 'accent', 'surface']);
  assert.deepEqual(rolesForSize(5), ['background', 'text', 'accent', 'surface', 'muted']);
  assert.deepEqual(rolesForSize(8), [
    'background',
    'text',
    'accent',
    'surface',
    'muted',
    'support-1',
    'support-2',
    'support-3',
  ]);
  assert.throws(() => rolesForSize(2));
  assert.throws(() => rolesForSize(9));
});

test('canonicalRoleMap resolves derived roles', () => {
  const three = withIds([
    { role: 'background', hex: '#FFFFFF', locked: false },
    { role: 'text', hex: '#111111', locked: false },
    { role: 'accent', hex: '#AA3300', locked: false },
  ]);
  const map3 = canonicalRoleMap(three);
  assert.equal(map3.surface, map3.background);
  assert.equal(map3.muted, map3.text);

  const four = withIds([
    { role: 'background', hex: '#FFFFFF', locked: false },
    { role: 'text', hex: '#111111', locked: false },
    { role: 'accent', hex: '#AA3300', locked: false },
    { role: 'surface', hex: '#F4F4F4', locked: false },
  ]);
  const map4 = canonicalRoleMap(four);
  assert.equal(map4.surface, four[3].id);
  assert.equal(map4.muted, map4.text);

  const five = withIds([
    { role: 'background', hex: '#FFFFFF', locked: false },
    { role: 'text', hex: '#111111', locked: false },
    { role: 'accent', hex: '#AA3300', locked: false },
    { role: 'surface', hex: '#F4F4F4', locked: false },
    { role: 'muted', hex: '#666666', locked: false },
  ]);
  const map5 = canonicalRoleMap(five);
  assert.equal(map5.muted, five[4].id);
});

test('role rotation cycles every swatch, including supports, without changing colours', () => {
  for (const size of [3, 6]) {
    const swatches = withIds(generateFresh({ size, rng: createRng(size) }).swatches);
    const before = JSON.stringify(swatches);
    const initial = canonicalRoleMap(swatches);
    let rotated = initial;
    for (let step = 1; step <= size; step += 1) {
      rotated = rotateRoleMap(rotated, swatches);
      for (const [role, id] of Object.entries(initial)) {
        const index = swatches.findIndex((swatch) => swatch.id === id);
        assert.equal(rotated[role], swatches[(index + step) % size].id);
      }
    }
    assert.deepEqual(rotated, initial);
    assert.equal(JSON.stringify(swatches), before);
  }
});

test('rotating a custom role map preserves shared roles and reports invalid mappings', () => {
  const swatches = withIds([
    { role: 'background', hex: '#FFFFFF', locked: true },
    { role: 'text', hex: '#000000', locked: false },
    { role: 'accent', hex: '#AA3300', locked: false },
  ]);
  const custom = { background: 's3', surface: 's3', text: 's1', muted: 's1', accent: 's2' };
  const rotated = rotateRoleMap(custom, swatches);
  assert.deepEqual(rotated, {
    background: 's1',
    surface: 's1',
    text: 's2',
    muted: 's2',
    accent: 's3',
  });
  assert.deepEqual(custom, {
    background: 's3',
    surface: 's3',
    text: 's1',
    muted: 's1',
    accent: 's2',
  });
  assert.throws(() => rotateRoleMap({ ...custom, accent: 'missing' }, swatches), /accent/);
});

test('fresh palettes pass AA for every scheme, polarity and size', () => {
  let seed = 1;
  for (const size of [3, 4, 5, 6, 7, 8]) {
    for (const scheme of SCHEMES) {
      for (const polarity of ['light', 'dark']) {
        for (let run = 0; run < 4; run += 1) {
          seed += 1;
          const result = generateFresh({ size, scheme, polarity, rng: createRng(seed) });
          assert.equal(result.ok, true);
          assert.equal(result.scheme, scheme);
          assert.equal(result.polarity, polarity);
          assert.equal(result.swatches.length, size);
          assert.deepEqual(
            result.swatches.map((swatch) => swatch.role),
            rolesForSize(size),
          );
          for (const swatch of result.swatches) {
            assert.equal(
              normalizeHex(swatch.hex),
              swatch.hex,
              `${size}/${scheme}/${polarity}/${run}`,
            );
            assert.equal(swatch.locked, false);
          }
          assertCompliant(result.swatches, `${size}/${scheme}/${polarity}/${run}`);
          const hexes = result.swatches.map((swatch) => swatch.hex);
          assert.equal(
            new Set(hexes).size,
            size,
            `duplicate colours in ${size}/${scheme}/${polarity}/${run}`,
          );
          const accent = result.swatches.find((swatch) => swatch.role === 'accent');
          assert.ok(
            hexToOklch(accent.hex).c >= 0.035,
            `accent chroma in ${size}/${scheme}/${polarity}/${run}`,
          );
        }
      }
    }
  }
});

test('fresh palettes include colourful roles and deep reds without sacrificing contrast', () => {
  for (const polarity of ['light', 'dark']) {
    let deepReds = 0;
    let colourfulBackgrounds = 0;
    let colourfulText = 0;
    for (let seed = 1; seed <= 500; seed += 1) {
      const { swatches } = generateFresh({ size: 5, polarity, rng: createRng(seed) });
      assertCompliant(swatches, `${polarity}/${seed}`);
      for (const swatch of swatches) {
        const colour = hexToOklch(swatch.hex);
        if (
          colour.h >= 15 &&
          colour.h <= 40 &&
          colour.l >= 0.25 &&
          colour.l <= 0.42 &&
          colour.c >= 0.07
        ) {
          deepReds += 1;
        }
        if (swatch.role === 'background' && colour.c >= 0.05) colourfulBackgrounds += 1;
        if (swatch.role === 'text' && colour.c >= 0.05) colourfulText += 1;
      }
    }
    // Accents are mid-tone fills now, so deep reds mostly come from text and supports.
    assert.ok(deepReds >= 5, `${polarity}: ${deepReds} deep reds`);
    assert.ok(
      colourfulBackgrounds >= 50,
      `${polarity}: ${colourfulBackgrounds} colourful backgrounds`,
    );
    assert.ok(colourfulText >= 50, `${polarity}: ${colourfulText} colourful text colours`);
  }
});

test('support colours and accents stay visible at 3:1 on background and surface', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const { swatches } = generateFresh({ size: 8, rng: createRng(seed) });
    const hexOf = (role) => swatches.find((swatch) => swatch.role === role).hex;
    for (const swatch of swatches) {
      if (swatch.role !== 'accent' && !swatch.role.startsWith('support-')) continue;
      for (const layer of ['background', 'surface']) {
        assert.ok(
          contrastRatio(swatch.hex, hexOf(layer)) >= 3,
          `seed ${seed}: ${swatch.role} on ${layer}`,
        );
      }
    }
  }
});

test('background and surface are never near-identical', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const { swatches } = generateFresh({ size: 5, rng: createRng(seed) });
    const l = (role) => hexToOklch(swatches.find((swatch) => swatch.role === role).hex).l;
    assert.ok(Math.abs(l('background') - l('surface')) >= 0.015, `seed ${seed}`);
  }
});

test('a neutral tint keeps canvas and text near-grey while the accent stays colourful', () => {
  for (const polarity of ['light', 'dark']) {
    for (let seed = 1; seed <= 150; seed += 1) {
      const { swatches } = generateFresh({
        size: 5,
        polarity,
        tint: 'neutral',
        rng: createRng(seed),
      });
      assertCompliant(swatches, `neutral ${polarity}/${seed}`);
      for (const swatch of swatches) {
        const chroma = hexToOklch(swatch.hex).c;
        if (swatch.role === 'accent') assert.ok(chroma >= 0.035, `accent ${seed}`);
        else assert.ok(chroma <= 0.03, `${swatch.role} ${swatch.hex} seed ${seed}`);
      }
    }
  }
});

test('common brand colours lock as the accent without conflicts', () => {
  for (const brand of ['#E4002B', '#0066FF', '#00A86B', '#7C3AED', '#F59E0B']) {
    for (let seed = 1; seed <= 40; seed += 1) {
      const base = withIds(generateFresh({ size: 5, rng: createRng(seed + 9000) }).swatches);
      const swatches = base.map((swatch) =>
        swatch.role === 'accent'
          ? { ...swatch, hex: brand, locked: true }
          : { ...swatch, locked: false },
      );
      const result = regenerate({ swatches, rng: createRng(seed), tint: 'neutral' });
      assert.equal(result.ok, true, `${brand} seed ${seed}`);
      assertCompliant(result.swatches, `${brand} seed ${seed}`);
    }
  }
});

test('adding a surface to a deep-red background preserves its colour and contrast', () => {
  const existing = withIds([
    { role: 'background', hex: '#6F1A07', locked: true },
    { role: 'text', hex: '#FFFFFF', locked: false },
    { role: 'accent', hex: '#FFE6BF', locked: false },
  ]);
  const result = addSwatches({ existing, newSize: 5, scheme: 'monochrome', rng: createRng(1) });
  const surface = result.added.find((swatch) => swatch.role === 'surface');
  assert.ok(hexToOklch(surface.hex).c >= 0.07);
  assertCompliant([...existing, ...withIds(result.added, 100)], 'deep-red background');
});

test('requested scheme and canvas settings control regeneration', () => {
  let seed = 100;
  for (const size of [3, 4, 5, 6, 7, 8]) {
    for (const scheme of SCHEMES) {
      for (const polarity of ['light', 'dark']) {
        for (let run = 0; run < 2; run += 1) {
          seed += 1;
          const fresh = generateFresh({ size, rng: createRng(seed * 3) });
          const swatches = withIds(fresh.swatches);
          const result = regenerate({
            swatches,
            rng: createRng(seed * 17),
            scheme,
            polarity,
          });
          assert.equal(result.ok, true, `${size}/${scheme}/${polarity}/${run}`);
          assert.equal(result.scheme, scheme);
          assert.equal(result.polarity, polarity);
          assertCompliant(result.swatches, `requested ${size}/${scheme}/${polarity}/${run}`);
        }
      }
    }
  }
});

test('a requested canvas does not silently override a locked background', () => {
  const light = withIds(
    generateFresh({ size: 5, scheme: 'analogous', polarity: 'light', rng: createRng(201) })
      .swatches,
  ).map((swatch) => ({ ...swatch, locked: swatch.role === 'background' }));
  const before = JSON.stringify(light);
  const conflict = regenerate({ swatches: light, rng: createRng(202), polarity: 'dark' });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'conflict');
  assert.deepEqual(conflict.blockers, ['background']);
  assert.deepEqual(conflict.conflicts, []);
  assert.equal(conflict.polarityConflict, 'dark');
  assert.equal(JSON.stringify(light), before);

  const dark = withIds(
    generateFresh({ size: 5, scheme: 'triadic', polarity: 'dark', rng: createRng(204) }).swatches,
  ).map((swatch) => ({ ...swatch, locked: swatch.role === 'background' }));
  const darkConflict = regenerate({ swatches: dark, rng: createRng(205), polarity: 'light' });
  assert.equal(darkConflict.ok, false);
  assert.deepEqual(darkConflict.blockers, ['background']);
  assert.equal(darkConflict.polarityConflict, 'light');
});

test('a requested canvas rejects a locked accent that cannot meet AA on that canvas', () => {
  const base = withIds(
    generateFresh({ size: 5, scheme: 'complementary', polarity: 'light', rng: createRng(211) })
      .swatches,
  );
  const swatches = base.map((swatch) =>
    swatch.role === 'accent'
      ? { ...swatch, hex: '#FFFF00', locked: true }
      : { ...swatch, locked: false },
  );
  const result = regenerate({
    swatches,
    rng: createRng(212),
    scheme: 'complementary',
    polarity: 'light',
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
  assert.deepEqual(result.blockers, ['accent']);
});

test('requested settings succeed when the locked accent fits the canvas', () => {
  const base = withIds(
    generateFresh({ size: 5, scheme: 'analogous', polarity: 'light', rng: createRng(221) })
      .swatches,
  );
  const swatches = base.map((swatch) =>
    swatch.role === 'accent'
      ? { ...swatch, hex: '#F59E0B', locked: true }
      : { ...swatch, locked: false },
  );
  for (let seed = 1; seed <= 6; seed += 1) {
    const result = regenerate({
      swatches,
      rng: createRng(seed * 71),
      scheme: 'triadic',
      polarity: 'dark',
    });
    assert.equal(result.ok, true, `seed ${seed}`);
    assert.equal(result.scheme, 'triadic');
    assert.equal(result.polarity, 'dark');
    assert.equal(result.swatches.find((swatch) => swatch.role === 'accent').hex, '#F59E0B');
    assertCompliant(result.swatches, `anchored settings seed ${seed}`);
  }
});

test('fresh generation is deterministic for a given seed', () => {
  const first = generateFresh({
    size: 5,
    scheme: 'triadic',
    polarity: 'light',
    rng: createRng(42),
  });
  const second = generateFresh({
    size: 5,
    scheme: 'triadic',
    polarity: 'light',
    rng: createRng(42),
  });
  assert.deepEqual(first, second);
});

test('locked colours and roles survive regeneration while the rest is rebuilt', () => {
  const base = withIds(
    generateFresh({ size: 5, scheme: 'analogous', polarity: 'light', rng: createRng(11) }).swatches,
  );
  const lockedRoles = new Set(['background', 'text', 'accent']);
  const prepared = base.map((swatch) => ({ ...swatch, locked: lockedRoles.has(swatch.role) }));
  const before = JSON.stringify(prepared);

  for (let seed = 1; seed <= 12; seed += 1) {
    const result = regenerate({ swatches: prepared, rng: createRng(seed * 97) });
    assert.equal(result.ok, true, `seed ${seed}`);
    assert.equal(JSON.stringify(prepared), before, 'input swatches were mutated');
    assert.equal(result.swatches.length, 5);
    for (const swatch of result.swatches) {
      const original = prepared.find((item) => item.role === swatch.role);
      assert.equal(swatch.id, original.id);
      assert.equal(swatch.role, original.role);
      assert.equal(swatch.locked, original.locked);
      if (swatch.locked) assert.equal(swatch.hex, original.hex);
    }
    assertCompliant(result.swatches, `locked core seed ${seed}`);
  }
});

test('each single locked core role can be regenerated around', () => {
  for (const polarity of ['light', 'dark']) {
    for (const lockedRole of ['background', 'text', 'accent', 'surface', 'muted']) {
      for (let seed = 1; seed <= 5; seed += 1) {
        const fresh = generateFresh({
          size: 5,
          scheme: 'split',
          polarity,
          rng: createRng(seed * (lockedRole.length + 17) + (polarity === 'light' ? 1 : 500)),
        });
        const lockedHex = fresh.swatches.find((swatch) => swatch.role === lockedRole).hex;
        const swatches = withIds(fresh.swatches).map((swatch) => ({
          ...swatch,
          locked: swatch.role === lockedRole,
        }));
        const result = regenerate({ swatches, rng: createRng(seed * 1009 + 7) });
        assert.equal(result.ok, true, `${polarity}/${lockedRole}/${seed}`);
        assert.equal(result.swatches.find((swatch) => swatch.role === lockedRole).hex, lockedHex);
        assertCompliant(result.swatches, `${polarity}/${lockedRole}/${seed}`);
      }
    }
  }
});

test('dark background and bright accent locks can be completed', () => {
  const base = withIds(
    generateFresh({ size: 5, scheme: 'triadic', polarity: 'dark', rng: createRng(55) }).swatches,
  );
  const swatches = base.map((swatch) => {
    if (swatch.role === 'background') return { ...swatch, hex: '#1F2937', locked: true };
    if (swatch.role === 'accent') return { ...swatch, hex: '#F59E0B', locked: true };
    return { ...swatch, locked: false };
  });

  for (let seed = 1; seed <= 8; seed += 1) {
    const result = regenerate({ swatches, rng: createRng(seed * 313) });
    assert.equal(result.ok, true, `seed ${seed}`);
    assert.equal(result.swatches.find((swatch) => swatch.role === 'background').hex, '#1F2937');
    assert.equal(result.swatches.find((swatch) => swatch.role === 'accent').hex, '#F59E0B');
    assertCompliant(result.swatches, `anchored seed ${seed}`);
  }
});

test('all core swatches locked rebuilds supports and keeps the core', () => {
  const fresh = generateFresh({
    size: 8,
    scheme: 'tetradic',
    polarity: 'dark',
    rng: createRng(88),
  });
  const swatches = withIds(fresh.swatches).map((swatch) => ({
    ...swatch,
    locked: !swatch.role.startsWith('support-'),
  }));
  const coreBefore = swatches
    .filter((swatch) => !swatch.role.startsWith('support-'))
    .map((swatch) => swatch.hex);

  const result = regenerate({ swatches, rng: createRng(99) });
  assert.equal(result.ok, true);
  const coreAfter = result.swatches
    .filter((swatch) => !swatch.role.startsWith('support-'))
    .map((swatch) => swatch.hex);
  assert.deepEqual(coreAfter, coreBefore);
  assertCompliant(result.swatches, 'supports around locked core');
});

test('all swatches locked on a passing palette returns the same colours', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'monochrome',
    polarity: 'light',
    rng: createRng(4),
  });
  const swatches = withIds(fresh.swatches).map((swatch) => ({ ...swatch, locked: true }));
  const result = regenerate({ swatches, rng: createRng(5) });
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.swatches.map((swatch) => swatch.hex),
    swatches.map((swatch) => swatch.hex),
  );
});

test('all swatches locked on a failing palette reports the conflict', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'monochrome',
    polarity: 'light',
    rng: createRng(6),
  });
  const swatches = withIds(fresh.swatches).map((swatch) => ({
    ...swatch,
    locked: true,
    ...(swatch.role === 'background' || swatch.role === 'text' ? { hex: '#777777' } : {}),
  }));
  const result = regenerate({ swatches, rng: createRng(7) });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
  assert.ok(result.conflicts.some((item) => item.label === 'Primary text on background'));
  assert.ok(result.blockers.includes('background'));
  assert.ok(result.blockers.includes('text'));
});

test('conflicting locked pairings return a conflict with blockers and leave input untouched', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'complementary',
    polarity: 'light',
    rng: createRng(12),
  });
  const swatches = withIds(fresh.swatches).map((swatch) => {
    if (swatch.role === 'background') return { ...swatch, hex: '#888888', locked: true };
    if (swatch.role === 'text') return { ...swatch, hex: '#FFFFFF', locked: true };
    return { ...swatch, locked: false };
  });
  const before = JSON.stringify(swatches);

  const result = regenerate({ swatches, rng: createRng(13) });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
  assert.equal(JSON.stringify(swatches), before);
  assert.ok(result.conflicts.length >= 1);
  assert.ok(result.conflicts.some((item) => item.label === 'Primary text on background'));
  assert.ok(result.blockers.includes('background'));
  assert.ok(result.blockers.includes('text'));
  for (const conflict of result.conflicts) {
    assert.equal(conflict.required, 4.5);
    assert.ok(conflict.ratio < 4.5);
  }
});

test('conflicting accent and background locks are reported', () => {
  const fresh = generateFresh({
    size: 4,
    scheme: 'analogous',
    polarity: 'light',
    rng: createRng(21),
  });
  const swatches = withIds(fresh.swatches).map((swatch) => {
    if (swatch.role === 'background') return { ...swatch, hex: '#FFFFFF', locked: true };
    if (swatch.role === 'accent') return { ...swatch, hex: '#FFFF00', locked: true };
    return { ...swatch, locked: false };
  });
  const result = regenerate({ swatches, rng: createRng(22) });
  assert.equal(result.ok, false);
  assert.ok(result.conflicts.some((item) => item.label === 'Accent on background'));
  assert.deepEqual([...result.blockers].sort(), ['accent', 'background']);
});

test('unsatisfiable locks without one failing pair are reported as a conflict', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'triadic',
    polarity: 'light',
    rng: createRng(31),
  });
  const swatches = withIds(fresh.swatches).map((swatch) => {
    if (swatch.role === 'background') return { ...swatch, hex: '#777777', locked: true };
    if (swatch.role === 'surface') return { ...swatch, hex: '#FFFFFF', locked: true };
    if (swatch.role === 'accent') return { ...swatch, hex: '#000000', locked: true };
    return { ...swatch, locked: false };
  });
  const result = regenerate({ swatches, rng: createRng(32) });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'conflict');
  assert.deepEqual([...result.blockers].sort(), ['accent', 'background', 'surface']);
  assert.ok(contrastRatio('#000000', '#777777') >= 4.5, 'fixed pairings themselves pass');
});

test('activePairs flags manual edits against the active role map', () => {
  const fresh = generateFresh({
    size: 5,
    scheme: 'analogous',
    polarity: 'light',
    rng: createRng(3),
  });
  const swatches = withIds(fresh.swatches).map((swatch) =>
    swatch.role === 'background' || swatch.role === 'text' ? { ...swatch, hex: '#777777' } : swatch,
  );
  const checks = activePairs(canonicalRoleMap(swatches), swatches);
  const failed = checks.filter((check) => !check.pass).map((check) => check.label);
  assert.ok(failed.includes('Primary text on background'));
  assert.ok(failed.includes('Muted text on background'));
  assert.ok(checks.every((check) => typeof check.ratio === 'number'));
});

test('adding swatches keeps existing colours and generates compliant new roles', () => {
  const transitions = [
    [3, 4],
    [3, 5],
    [4, 5],
    [5, 6],
    [5, 8],
    [6, 8],
    [3, 8],
  ];
  for (const [from, to] of transitions) {
    for (let run = 0; run < 6; run += 1) {
      const seed = from * 100 + to * 10 + run + 1;
      const fresh = generateFresh({ size: from, rng: createRng(seed) });
      const existing = withIds(fresh.swatches);
      const before = JSON.stringify(existing);
      const result = addSwatches({
        existing,
        newSize: to,
        rng: createRng(seed + 5000),
        scheme: fresh.scheme,
      });
      assert.equal(JSON.stringify(existing), before, 'existing swatches were mutated');
      const expectedMissing = rolesForSize(to).filter(
        (role) => !existing.some((item) => item.role === role),
      );
      assert.deepEqual(
        result.added.map((item) => item.role),
        expectedMissing,
        `${from} to ${to}`,
      );
      for (const added of result.added) {
        assert.equal(normalizeHex(added.hex), added.hex);
      }
      const full = [...existing, ...withIds(result.added, 100)];
      assert.equal(full.length, to);
      assert.deepEqual(
        full.map((item) => item.role),
        rolesForSize(to),
      );
      assertCompliant(full, `add ${from} to ${to} run ${run}`);
    }
  }
});

test('adding a surface or muted swatch still works when existing colours already fail AA', () => {
  const fresh = generateFresh({
    size: 3,
    scheme: 'analogous',
    polarity: 'light',
    rng: createRng(71),
  });
  const existing = withIds(fresh.swatches).map((swatch) =>
    swatch.role === 'background' || swatch.role === 'text' ? { ...swatch, hex: '#777777' } : swatch,
  );

  for (const newSize of [4, 5]) {
    const result = addSwatches({
      existing,
      newSize,
      rng: createRng(72 + newSize),
      scheme: fresh.scheme,
    });
    const expectedMissing = rolesForSize(newSize).filter(
      (role) => !existing.some((item) => item.role === role),
    );
    assert.deepEqual(
      result.added.map((item) => item.role),
      expectedMissing,
    );
    for (const added of result.added) assert.equal(normalizeHex(added.hex), added.hex);
    const full = [...existing, ...withIds(result.added, 100)];
    assert.equal(full.length, newSize);
    assert.ok(failingPairs(full).length > 0, 'existing failures remain visible');
  }
});

test('a fresh tinted surface sits on a scheme hue the accent leaves free', () => {
  const gap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  let checked = 0;
  for (let seed = 1; seed <= 200; seed += 1) {
    const { swatches } = generateFresh({ size: 5, scheme: 'triadic', rng: createRng(seed) });
    assertCompliant(swatches, `triadic surface ${seed}`);
    const [background, accent, surface] = ['background', 'accent', 'surface'].map((role) =>
      hexToOklch(swatches.find((swatch) => swatch.role === role).hex),
    );
    if (Math.min(background.c, accent.c, surface.c) < 0.03) continue; // hue is unreliable near grey
    assert.ok(gap(surface.h, background.h) > 90, `surface vs background, seed ${seed}`);
    assert.ok(gap(surface.h, accent.h) > 90, `surface vs accent, seed ${seed}`);
    checked += 1;
  }
  assert.ok(checked > 40, `only ${checked} palettes were colourful enough to check`);
});

// Captured before the generator refactor. Later stages consume the same random stream.
test('seeded mood, expansion and locked regeneration preserve colours and draw order', () => {
  const random = createRng(91234);
  let draws = 0;
  function rng() {
    draws++;
    return random();
  }
  const colours = (swatches) => swatches.map((swatch) => swatch.hex);
  const fresh = generateFresh({ size: 5, tint: 'neutral', moods: ['calm', 'nature'], rng });
  assert.equal(fresh.scheme, 'triadic');
  assert.equal(fresh.polarity, 'light');
  assert.deepEqual(colours(fresh.swatches), [
    '#E0E2EA',
    '#313236',
    '#1F9164',
    '#F9FDFA',
    '#4D4E54',
  ]);
  assert.equal(draws, 1196);

  const { added } = addSwatches({
    existing: fresh.swatches,
    newSize: 8,
    scheme: fresh.scheme,
    rng,
  });
  assert.deepEqual(colours(added), ['#441F14', '#007145', '#004B30']);
  assert.equal(draws, 1250);

  const swatches = [...fresh.swatches, ...added];
  swatches[2].locked = true;
  swatches[6].locked = true;
  const regenerated = regenerate({ swatches, rng, moods: ['energy'] });
  assert.equal(regenerated.scheme, 'split');
  assert.equal(regenerated.polarity, 'dark');
  assert.deepEqual(colours(regenerated.swatches), [
    '#2A0009',
    '#FFC3D1',
    '#1F9164',
    '#003A49',
    '#ECA9A8',
    '#E34B64',
    '#007145',
    '#0093BB',
  ]);
  assert.equal(draws, 1992);
});

// Tokens derived from the palette: on-accent text, link colour, states, status colours and tonal ramps.

import { bestOverlayColor, hexToOklch, oklchToHex, passesContrast, AA_TEXT, AA_UI } from './color.js';

const RAMP_STEPS = [
  [100, 0.95],
  [200, 0.89],
  [300, 0.81],
  [400, 0.71],
  [500, 0.61],
  [600, 0.51],
  [700, 0.41],
  [800, 0.31],
  [900, 0.22],
];

// Walks lightness away from the layers (then towards them) until every layer clears the ratio.
export function shiftToContrast(start, against, ratio) {
  const { l, c, h } = typeof start === 'string' ? hexToOklch(start) : start;
  const meanL = against.reduce((sum, hex) => sum + hexToOklch(hex).l, 0) / against.length;
  for (const direction of meanL >= 0.6 ? [-1, 1] : [1, -1]) {
    for (let step = 0; step <= 100; step += 1) {
      const next = l + direction * step * 0.01;
      if (next < 0 || next > 1) break;
      const hex = oklchToHex({ l: next, c, h });
      if (against.every((layer) => passesContrast(hex, layer, ratio))) return hex;
    }
  }
  return bestOverlayColor(against[0]);
}

// Label colour for accent fills: reuse a palette colour when it reads, else black or white.
export function onAccent(accentHex, preferred = []) {
  return preferred.find((hex) => passesContrast(hex, accentHex, AA_TEXT)) ?? bestOverlayColor(accentHex);
}

export function tonalRamp(hex, maxChroma = Infinity) {
  const { c, h } = hexToOklch(hex);
  const chroma = Math.min(c, maxChroma);
  return RAMP_STEPS.map(([step, l]) => ({
    step,
    // Tints and shades at the ends carry less chroma so they sit quietly behind text.
    hex: oklchToHex({ l, c: chroma * (l > 0.85 || l < 0.25 ? 0.5 : 1), h }),
  }));
}

function mix(hexA, hexB, amount) {
  const a = hexToOklch(hexA);
  const b = hexToOklch(hexB);
  return oklchToHex({ l: a.l + (b.l - a.l) * amount, c: a.c + (b.c - a.c) * amount, h: a.h });
}

// Returns [{ name, hex }] in export order. `roles` holds the five active role hexes.
export function deriveTokens({ background, surface, text, muted, accent }) {
  const layers = [background, surface];
  const dark = hexToOklch(background).l < 0.6;
  const accentLch = hexToOklch(accent);
  const status = (h) => shiftToContrast({ l: dark ? 0.75 : 0.5, c: 0.15, h }, layers, AA_TEXT);
  return [
    { name: 'on-accent', hex: onAccent(accent, [background, text]) },
    { name: 'accent-text', hex: shiftToContrast(accent, layers, AA_TEXT) },
    { name: 'accent-hover', hex: oklchToHex({ ...accentLch, l: accentLch.l + (dark ? 0.06 : -0.06) }) },
    { name: 'border', hex: shiftToContrast(mix(surface, text, 0.3), layers, AA_UI) },
    { name: 'disabled', hex: mix(muted, background, 0.5) },
    { name: 'success', hex: status(150) },
    { name: 'warning', hex: status(75) },
    { name: 'danger', hex: status(27) },
    ...tonalRamp(accent).map((item) => ({ name: `accent-${item.step}`, hex: item.hex })),
    ...tonalRamp(text, 0.02).map((item) => ({ name: `neutral-${item.step}`, hex: item.hex })),
  ];
}

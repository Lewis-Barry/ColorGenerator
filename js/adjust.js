import { hexToOklch, oklchToHex } from './color.js';
import { activePairs } from './roles.js';

export const ADJUSTMENTS = {
  hue: { label: 'Hue', limit: 180 },
  saturation: { label: 'Saturation', limit: 100 },
  brightness: { label: 'Brightness', limit: 100 },
  temperature: { label: 'Temperature', limit: 100 },
};

export function initialAdjustments() {
  return Object.fromEntries(Object.keys(ADJUSTMENTS).map((name) => [name, 0]));
}

const LIGHTNESS_PER_STEP = 0.0025;
const YELLOW_BLUE_PER_STEP = 0.0006;

function adjustedHex(hex, { hue, saturation, brightness, temperature }) {
  const colour = hexToOklch(hex);
  const angle = ((colour.h + hue) * Math.PI) / 180;
  const chroma = colour.c * (1 + saturation / 100);
  const a = chroma * Math.cos(angle);
  const b = chroma * Math.sin(angle) + temperature * YELLOW_BLUE_PER_STEP;

  return oklchToHex({
    l: colour.l + brightness * LIGHTNESS_PER_STEP,
    c: Math.hypot(a, b),
    h: (Math.atan2(b, a) * 180) / Math.PI,
  });
}

export function adjustColours(swatches, values) {
  const { hue, saturation, brightness, temperature } = values;
  const unchanged = !hue && !saturation && !brightness && !temperature;
  return swatches.map((swatch) => ({
    ...swatch,
    hex: unchanged || swatch.locked ? swatch.hex : adjustedHex(swatch.hex, values),
  }));
}

// Walk from the last accepted value. Passing endpoints can hide a failure between them.
export function limitAdjustment(swatches, roleMap, values, name, target) {
  let value = values[name];
  let result = adjustColours(swatches, values);
  const direction = Math.sign(target - value);
  while (value !== target) {
    const next = value + direction;
    const candidate = adjustColours(swatches, { ...values, [name]: next });
    if (activePairs(roleMap, candidate).some((check) => !check.pass)) break;
    value = next;
    result = candidate;
  }
  return { value, swatches: result, limited: value !== target };
}

import { hexToOklch, oklchToHex } from './color.js';
import { activePairs } from './generate.js';

export function adjustColours(swatches, values) {
  const { hue, saturation, brightness, temperature } = values;
  if (!hue && !saturation && !brightness && !temperature) return swatches.map((swatch) => ({ ...swatch }));
  return swatches.map((swatch) => {
    if (swatch.locked) return { ...swatch };
    const colour = hexToOklch(swatch.hex);
    const angle = ((colour.h + hue) * Math.PI) / 180;
    const chroma = colour.c * (1 + saturation / 100);
    const a = chroma * Math.cos(angle);
    const b = chroma * Math.sin(angle) + temperature * 0.0006;
    return {
      ...swatch,
      hex: oklchToHex({
        l: colour.l + brightness * 0.0025,
        c: Math.hypot(a, b),
        h: (Math.atan2(b, a) * 180) / Math.PI,
      }),
    };
  });
}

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

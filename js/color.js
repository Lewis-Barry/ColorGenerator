// Colour conversion and WCAG contrast helpers. Hex values are the source of truth.

export const AA_TEXT = 4.5;
export const AA_LARGE = 3;
export const AA_UI = 3;

const EPSILON = 1e-9;
const GAMUT_SEARCH_STEPS = 24;
export const LIGHT_CANVAS_MIN = 0.6;
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const wrapHue = (hue) => ((hue % 360) + 360) % 360;

export function polarityFor(hex) {
  return hexToOklch(hex).l >= LIGHT_CANVAS_MIN ? 'light' : 'dark';
}

export function normalizeHex(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  const six = /^#?([0-9a-f]{6})$/i.exec(value);
  if (six) return `#${six[1].toUpperCase()}`;
  const three = /^#?([0-9a-f]{3})$/i.exec(value);
  if (three) {
    const [r, g, b] = three[1].toUpperCase().split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return null;
}

export function hexToRgb(hex) {
  const clean = normalizeHex(hex);
  if (!clean) throw new Error(`Invalid hex colour: ${hex}`);
  return {
    r: parseInt(clean.slice(1, 3), 16),
    g: parseInt(clean.slice(3, 5), 16),
    b: parseInt(clean.slice(5, 7), 16),
  };
}

export function rgbToHex({ r, g, b }) {
  const toByte = (value) =>
    clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

function toLinear(channel) {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function toGamma(channel) {
  const clamped = clamp(channel, 0, 1);
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
}

function linearToOklab(r, g, b) {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function oklabToLinear(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  };
}

export function rgbToOklch({ r, g, b }) {
  const lab = linearToOklab(toLinear(r / 255), toLinear(g / 255), toLinear(b / 255));
  const c = Math.hypot(lab.a, lab.b);
  let h = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: lab.L, c, h };
}

export function hexToOklch(hex) {
  return rgbToOklch(hexToRgb(hex));
}

function oklchToLinearRgb({ l, c, h }) {
  const radians = (h * Math.PI) / 180;
  return oklabToLinear(l, c * Math.cos(radians), c * Math.sin(radians));
}

function inGamut(rgb) {
  const tolerance = 1e-6;
  return (
    rgb.r >= -tolerance &&
    rgb.r <= 1 + tolerance &&
    rgb.g >= -tolerance &&
    rgb.g <= 1 + tolerance &&
    rgb.b >= -tolerance &&
    rgb.b <= 1 + tolerance
  );
}

// Converts OKLCH to a displayable sRGB hex, reducing chroma until it fits the gamut.
export function oklchToHex({ l, c, h }) {
  const L = clamp(l, 0, 1);
  const C = Math.max(0, c);
  const H = wrapHue(h);

  let linear = oklchToLinearRgb({ l: L, c: C, h: H });
  if (!inGamut(linear)) {
    let low = 0;
    let high = C;
    for (let i = 0; i < GAMUT_SEARCH_STEPS; i += 1) {
      const mid = (low + high) / 2;
      if (inGamut(oklchToLinearRgb({ l: L, c: mid, h: H }))) low = mid;
      else high = mid;
    }
    linear = oklchToLinearRgb({ l: L, c: low, h: H });
  }

  return rgbToHex({
    r: toGamma(linear.r) * 255,
    g: toGamma(linear.g) * 255,
    b: toGamma(linear.b) * 255,
  });
}

export function relativeLuminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * toLinear(r / 255) + 0.7152 * toLinear(g / 255) + 0.0722 * toLinear(b / 255);
}

export function contrastRatio(hexA, hexB) {
  const a = relativeLuminance(hexA);
  const b = relativeLuminance(hexB);
  const light = Math.max(a, b);
  const dark = Math.min(a, b);
  return (light + 0.05) / (dark + 0.05);
}

export function meetsRatio(ratio, threshold) {
  return ratio >= threshold - EPSILON;
}

export function passesContrast(hexA, hexB, threshold) {
  return meetsRatio(contrastRatio(hexA, hexB), threshold);
}

export function bestOverlayColor(hex) {
  const white = contrastRatio(hex, '#FFFFFF');
  const black = contrastRatio(hex, '#000000');
  return white >= black ? '#FFFFFF' : '#000000';
}

function formatHsl({ r, g, b }) {
  const [red, green, blue] = [r / 255, g / 255, b / 255];
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const delta = max - min;
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * lightness - 1));
  let sector = 0;
  if (delta !== 0) {
    if (max === red) sector = ((green - blue) / delta) % 6;
    else if (max === green) sector = (blue - red) / delta + 2;
    else sector = (red - green) / delta + 4;
  }
  const hue = Math.round((sector * 60 + 360) % 360);
  return `hsl(${hue}, ${Math.round(saturation * 100)}%, ${Math.round(lightness * 100)}%)`;
}

function formatOklch(rgb) {
  const { l, c, h } = rgbToOklch(rgb);
  const hue = c < 0.0005 ? 0 : Math.round(h);
  return `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${hue})`;
}

const formatters = {
  hex: rgbToHex,
  rgb: ({ r, g, b }) => `rgb(${r}, ${g}, ${b})`,
  hsl: formatHsl,
  oklch: formatOklch,
};

export const COLOR_FORMATS = Object.fromEntries(
  Object.keys(formatters).map((key) => [key, key.toUpperCase()]),
);

export function formatColor(hex, format = 'hex') {
  const rgb = hexToRgb(hex);
  const formatter = Object.hasOwn(formatters, format) ? formatters[format] : formatters.hex;
  return formatter(rgb);
}

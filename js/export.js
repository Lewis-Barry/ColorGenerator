// Exports for the active role mapping, support colours and derived tokens.

import { hexToRgb } from './color.js';
import { deriveTokens } from './derive.js';
import { activeColours, isSupportRole, ROLE_SLOTS } from './roles.js';
import { canvasLabel, schemeLabel } from './harmony.js';

export function formatRatio(ratio) {
  return `${(Math.floor(ratio * 100 + 1e-9) / 100).toFixed(2)}:1`;
}

export function formatExportDate(date) {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

// Every exported colour in order: [{ name, hex, derived }].
export function buildTokens({ swatches, roleMap }) {
  const roles = activeColours({ swatches, roleMap });
  return [
    ...ROLE_SLOTS.map((role) => ({ name: role, hex: roles[role], derived: false })),
    ...swatches
      .filter((item) => isSupportRole(item.role))
      .map((item) => ({ name: item.role, hex: item.hex, derived: false })),
    ...deriveTokens(roles).map((token) => ({ ...token, derived: true })),
  ];
}

function headerLines({ scheme, polarity, checks, now = new Date() }) {
  const failing = checks.filter((check) => !check.pass);
  const lines = [
    'Palette studio export',
    `Harmony: ${schemeLabel(scheme)}`,
    `Canvas: ${canvasLabel(polarity)}`,
    `Generated: ${formatExportDate(now)}`,
  ];
  if (failing.length === 0) {
    lines.push('WCAG 2.2 AA role pairings: Pass');
  } else {
    lines.push(`WCAG 2.2 AA role pairings: ${failing.length} failing`);
    for (const check of failing) {
      lines.push(`  - ${check.label}: ${formatRatio(check.ratio)} (needs ${check.required}:1)`);
    }
  }
  return lines;
}

export function buildCssExport(input, tokens = buildTokens(input)) {
  const [title, ...rest] = headerLines(input);
  const declare = (token) => `  --color-${token.name}: ${token.hex};`;
  return [
    `/* ${title}`,
    ...rest.map((line) => `   ${line}`),
    '*/',
    ':root {',
    ...tokens.filter((token) => !token.derived).map(declare),
    '',
    '  /* Derived: text on accent, link colour, states, status and tonal ramps */',
    ...tokens.filter((token) => token.derived).map(declare),
    '}',
    '',
  ].join('\n');
}

export function buildTailwindExport(input, tokens = buildTokens(input)) {
  return [
    ...headerLines(input).map((line) => `// ${line}`),
    '// Paste into theme.extend in tailwind.config.js',
    'colors: {',
    ...tokens.map((token) => `  '${token.name}': '${token.hex}',`),
    '},',
    '',
  ].join('\n');
}

// W3C design tokens format, readable by Figma token plugins.
export function buildJsonExport(input, tokens = buildTokens(input)) {
  const color = Object.fromEntries(
    tokens.map((token) => [token.name, { $type: 'color', $value: token.hex }]),
  );
  return `${JSON.stringify({ color }, null, 2)}\n`;
}

const ASE_HEADER_BYTES = 12;
const BLOCK_HEADER_BYTES = 6;

// The name is null-terminated UTF-16. The RGB model, three floats and swatch type take 18 bytes.
function entryBytes(name) {
  const nameBytes = (name.length + 1) * 2;
  return 2 + nameBytes + 18;
}

// Adobe Swatch Exchange (.ase), for Illustrator, Photoshop and InDesign.
export function buildAseExport(input, tokens = buildTokens(input)) {
  const size =
    ASE_HEADER_BYTES +
    tokens.reduce((sum, token) => sum + BLOCK_HEADER_BYTES + entryBytes(token.name), 0);
  const view = new DataView(new ArrayBuffer(size));
  let offset = 0;
  const u16 = (value) => {
    view.setUint16(offset, value);
    offset += 2;
  };
  const u32 = (value) => {
    view.setUint32(offset, value);
    offset += 4;
  };
  const f32 = (value) => {
    view.setFloat32(offset, value);
    offset += 4;
  };
  const ascii = (value) => {
    for (const char of value) view.setUint8(offset++, char.charCodeAt(0));
  };

  ascii('ASEF');
  u16(1);
  u16(0);
  u32(tokens.length);
  for (const token of tokens) {
    const { r, g, b } = hexToRgb(token.hex);
    u16(1); // colour entry
    u32(entryBytes(token.name));
    u16(token.name.length + 1);
    for (const char of token.name) u16(char.charCodeAt(0));
    u16(0);
    ascii('RGB ');
    f32(r / 255);
    f32(g / 255);
    f32(b / 255);
    u16(2); // normal (not spot or global)
  }
  return new Uint8Array(view.buffer);
}

function describeAse(tokens) {
  return [
    `Adobe Swatch Exchange file with ${tokens.length} swatches.`,
    'Download it, then load it from the Swatches panel in Illustrator, Photoshop or InDesign.',
    '',
    ...tokens.map((token) => token.name.padEnd(14) + token.hex),
    '',
  ].join('\n');
}

export const EXPORTS = {
  css: {
    label: 'CSS variables',
    build: buildCssExport,
    file: 'palette-studio.css',
    mime: 'text/css',
  },
  tailwind: {
    label: 'Tailwind colours',
    build: buildTailwindExport,
    file: 'palette-studio.tailwind.js',
    mime: 'text/javascript',
  },
  json: {
    label: 'Design tokens (JSON, for Figma plugins)',
    build: buildJsonExport,
    file: 'palette-studio.tokens.json',
    mime: 'application/json',
  },
  ase: {
    label: 'Adobe swatches (.ase)',
    build: buildAseExport,
    file: 'palette-studio.ase',
    mime: 'application/octet-stream',
    describe: describeAse,
  },
};

export function prepareExport(input, format) {
  const target = Object.hasOwn(EXPORTS, format) ? EXPORTS[format] : EXPORTS.css;
  const tokens = buildTokens(input);
  const data = target.build(input, tokens);
  const text = target.describe ? target.describe(tokens) : data;
  return { tokens, text, data, file: target.file, mime: target.mime, canCopy: !target.describe };
}

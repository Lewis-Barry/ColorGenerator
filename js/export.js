// Exports for the active role mapping, support colours and derived tokens.

import { hexToRgb } from './color.js';
import { deriveTokens } from './derive.js';
import { HARMONY_SCHEMES, ROLE_SLOTS } from './generate.js';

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
  const byId = new Map(swatches.map((swatch) => [swatch.id, swatch]));
  const roles = Object.fromEntries(ROLE_SLOTS.map((role) => [role, byId.get(roleMap[role])?.hex ?? '#000000']));
  return [
    ...ROLE_SLOTS.map((role) => ({ name: role, hex: roles[role], derived: false })),
    ...swatches
      .filter((item) => /^support-[1-3]$/.test(item.role))
      .map((item) => ({ name: item.role, hex: item.hex, derived: false })),
    ...deriveTokens(roles).map((token) => ({ ...token, derived: true })),
  ];
}

function headerLines({ scheme, polarity, checks, now }) {
  const failing = checks.filter((check) => !check.pass);
  const lines = [
    'Palette studio export',
    `Harmony: ${HARMONY_SCHEMES[scheme]?.label ?? scheme}`,
    `Canvas: ${polarity === 'dark' ? 'Dark UI' : 'Light UI'}`,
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

export function buildCssExport({ swatches, roleMap, scheme, polarity, checks, now = new Date() }) {
  const tokens = buildTokens({ swatches, roleMap });
  const [title, ...rest] = headerLines({ scheme, polarity, checks, now });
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

export function buildTailwindExport(input) {
  const { now = new Date() } = input;
  return [
    ...headerLines({ ...input, now }).map((line) => `// ${line}`),
    '// Paste into theme.extend in tailwind.config.js',
    'colors: {',
    ...buildTokens(input).map((token) => `  '${token.name}': '${token.hex}',`),
    '},',
    '',
  ].join('\n');
}

// W3C design tokens format, readable by Figma token plugins.
export function buildJsonExport(input) {
  const color = Object.fromEntries(
    buildTokens(input).map((token) => [token.name, { $type: 'color', $value: token.hex }]),
  );
  return `${JSON.stringify({ color }, null, 2)}\n`;
}

// Adobe Swatch Exchange (.ase), for Illustrator, Photoshop and InDesign.
export function buildAseExport(input) {
  const tokens = buildTokens(input);
  const size = 12 + tokens.reduce((sum, token) => sum + 6 + 2 + (token.name.length + 1) * 2 + 18, 0);
  const view = new DataView(new ArrayBuffer(size));
  let offset = 0;
  const u16 = (value) => { view.setUint16(offset, value); offset += 2; };
  const u32 = (value) => { view.setUint32(offset, value); offset += 4; };
  const f32 = (value) => { view.setFloat32(offset, value); offset += 4; };
  const ascii = (value) => { for (const char of value) view.setUint8(offset++, char.charCodeAt(0)); };

  ascii('ASEF');
  u16(1);
  u16(0);
  u32(tokens.length);
  for (const token of tokens) {
    const { r, g, b } = hexToRgb(token.hex);
    u16(1); // colour entry
    u32(2 + (token.name.length + 1) * 2 + 18);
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

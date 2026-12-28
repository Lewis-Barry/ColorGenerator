import { bestOverlayColor } from '../color.js';
import { deriveTokens } from '../derive.js';
import { activeColours, ROLE_SLOTS, SUPPORT_ROLES } from '../roles.js';
import { byId } from './dom.js';

const CATEGORIES = ['Bikes', 'Components', 'Clothing', 'Accessories'];
const MONTHS = [
  ['Jan', [26, 12, 9, 6]],
  ['Feb', [30, 14, 8, 7]],
  ['Mar', [28, 17, 11, 8]],
  ['Apr', [35, 16, 12, 9]],
  ['May', [38, 19, 13, 10]],
  ['Jun', [42, 20, 15, 11]],
];
const SUBJECTS = [
  ['Type', 'Studio 2'],
  ['Colour', 'Studio 5'],
  ['Layout', 'Room 18'],
  ['Motion', 'Lab 4'],
];
const TIMETABLE = [
  ['09:00', [0, 1, null, 0, 2]],
  ['11:00', [1, null, 3, 1, 0]],
  ['13:00', [null, 2, 0, null, 3]],
  ['15:00', [3, 0, 1, 2, null]],
];

export function previewColours(palette) {
  const roles = activeColours(palette);
  const derived = Object.fromEntries(deriveTokens(roles).map(({ name, hex }) => [name, hex]));
  const assigned = new Set(ROLE_SLOTS.map((role) => palette.roleMap[role]));
  const spare = palette.swatches
    .filter((swatch) => !assigned.has(swatch.id))
    .slice(0, SUPPORT_ROLES.length);
  const series = [roles.accent, ...spare.map((swatch) => swatch.hex)];
  return {
    variables: {
      bg: roles.background,
      surface: roles.surface,
      text: roles.text,
      muted: roles.muted,
      accent: roles.accent,
      'on-accent': derived['on-accent'],
      'accent-text': derived['accent-text'],
    },
    series: spare.length ? series.map((hex) => ({ hex, overlay: bestOverlayColor(hex) })) : [],
  };
}

export function renderPreviews({ variables, series }) {
  const mockup = byId('mockup');
  for (const [key, hex] of Object.entries(variables)) mockup.style.setProperty('--m-' + key, hex);
  const previews = byId('previews-template').content.cloneNode(true);
  if (series.length) {
    const extra = byId('series-template').content.cloneNode(true);
    renderSales(extra, series);
    renderTimetable(extra.querySelector('.timetable'), series);
    for (const toy of extra.querySelectorAll('[data-series]')) {
      paintSeries(toy, series[Number(toy.dataset.series) % series.length]);
    }
    previews.prepend(extra);
  }
  mockup.replaceChildren(previews);
}

function paintSeries(element, { hex, overlay }) {
  element.style.setProperty('--c', hex);
  element.style.setProperty('--on', overlay);
}

function salesBreakdown(series) {
  const categories = CATEGORIES.slice(0, series.length);
  const totals = categories.map((_, index) =>
    MONTHS.reduce((sum, [, units]) => sum + units[index], 0),
  );
  const total = totals.reduce((sum, units) => sum + units, 0);
  let turn = 0;
  const shares = totals.map((units, index) => {
    const start = turn;
    const percent = (units / total) * 100;
    turn += percent;
    return {
      label: categories[index],
      colour: series[index],
      percent: Math.round(percent),
      stop: `${series[index].hex} ${start}% ${turn}%`,
    };
  });
  return { shares, units: total * 10 };
}

function seriesMark(colour) {
  const mark = document.createElement('i');
  paintSeries(mark, colour);
  return mark;
}

function renderSales(root, series) {
  const { shares, units } = salesBreakdown(series);
  const stops = shares.map((share) => share.stop).join(', ');
  root.querySelector('.sales-donut').style.background = `conic-gradient(${stops})`;
  root.querySelector('.sales-total').textContent = units.toLocaleString('en-GB') + ' units';
  const legend = root.querySelector('.series-legend');
  const list = root.querySelector('.sales-share ul');
  for (const { label, colour, percent } of shares) {
    const key = document.createElement('span');
    key.className = 'series-key';
    key.append(seriesMark(colour), label);
    legend.append(key);
    const entry = document.createElement('li');
    const value = document.createElement('b');
    value.textContent = percent + '%';
    entry.append(seriesMark(colour), label, value);
    list.append(entry);
  }
  const bars = root.querySelector('.sales-bars');
  const labels = root.querySelector('.chart-labels');
  for (const [month, units] of MONTHS) {
    const bar = document.createElement('div');
    for (const [index, colour] of series.entries()) {
      const segment = seriesMark(colour);
      segment.style.height = units[index] + '%';
      bar.append(segment);
    }
    bars.append(bar);
    const label = document.createElement('span');
    label.textContent = month;
    labels.append(label);
  }
}

function renderTimetable(grid, series) {
  for (const [time, slots] of TIMETABLE) {
    const hour = document.createElement('small');
    hour.textContent = time;
    grid.append(hour);
    for (const slot of slots) {
      const cell = document.createElement('div');
      grid.append(cell);
      if (slot === null) {
        cell.className = 'timetable-free';
        continue;
      }
      const index = slot % series.length;
      const [subject, room] = SUBJECTS[index];
      const location = document.createElement('small');
      location.textContent = room;
      cell.className = 'timetable-class';
      cell.append(subject, location);
      paintSeries(cell, series[index]);
    }
  }
}

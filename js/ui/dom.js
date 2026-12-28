export const byId = (id) => document.getElementById(id);

export function cloneTemplate(id) {
  return byId(id).content.firstElementChild.cloneNode(true);
}

export function setOptions(select, entries) {
  select.replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
}

export function colourChip(hex, title) {
  const chip = document.createElement('span');
  chip.style.background = hex;
  if (title) chip.title = title;
  return chip;
}

export function topmostOpenDialog() {
  return [...document.querySelectorAll('dialog[open]')].at(-1) ?? null;
}

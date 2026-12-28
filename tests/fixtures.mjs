export function withIds(swatches, start = 1) {
  return swatches.map((swatch, index) => ({ id: `s${start + index}`, ...swatch }));
}

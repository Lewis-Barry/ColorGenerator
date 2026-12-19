# Palette studio

Palette studio generates UI colour palettes of 3 to 8 colours that pass WCAG 2.2 AA. It exports them as code for a stylesheet or as context for an AI agent.

The app is plain HTML, CSS and JavaScript modules. It has no dependencies and no build step.

## Local setup

Serve the folder over HTTP. Browsers block JavaScript modules when `index.html` is opened from disk.

```
npx serve
```

Open the address the command prints.

## Palette roles

Each colour has a role. The palette size decides which roles exist.

| Size | Roles |
|---|---|
| 3 | Background, primary text, accent |
| 4 | Adds surface |
| 5 | Adds muted text |
| 6 to 8 | Adds support 1, 2 and 3 |

## Contrast rules

| Pairing | Minimum ratio |
|---|---|
| Primary text on background and surface | 4.5:1 |
| Muted text on background and surface | 4.5:1 |
| Accent on background and surface | 3:1 |
| Support colours on background | 3:1 |

Accent and support colours are fills for buttons, icons and charts. For small text or links in the accent hue, use the derived `accent-text` colour.

The toolbar badge reads "AA pass" when every pairing meets its ratio. Select the badge to open the full table.

## Generation settings

| Setting | Options |
|---|---|
| Colour mode | Any, monochrome, analogous, complementary, split-complementary, triadic, tetradic |
| Canvas | Any, light UI, dark UI |
| Background and text | Tinted (the default) or neutral (near-grey) |

Lock a swatch to keep its colour while the others regenerate. Type a brand colour into the accent swatch, lock it, and generate a palette around it.

A locked colour that cannot meet its ratio opens a conflict dialog. Yellow as the accent on a light canvas is one example.

**Mood** blends selected words across the palette. Try two or three: the boldest colour leads the accent, while other words guide the canvas, surface and support colours. All selected words influence colour intensity. For example, Calm + Nature pairs cool blues with a green accent. Neutral moods work alone in near-grey or set the canvas preference in a mix: Elegance + Royalty gives a dark canvas with a purple accent. Generate again for a variation, or clear the selection for unrestricted generation.

Explicit colour mode, canvas and neutral settings take priority. Locking any core colour overrides mood on regeneration. Locked support colours must still meet the background contrast requirement. Mood preferences stay in the local workspace, not share links or saved palettes.

**Adjust** previews palette-wide hue, saturation, brightness and temperature changes. Locked swatches stay unchanged, and each slider stops before an active contrast pairing fails. The starting palette must pass the active checks. Apply keeps the adjustment as one undoable change; Cancel restores the original.

## Export formats

| Format | File |
|---|---|
| CSS variables | `palette-studio.css` |
| Tailwind colours | `palette-studio.tailwind.js` |
| Design tokens (JSON, for Figma token plugins) | `palette-studio.tokens.json` |
| Adobe swatches | `palette-studio.ase` |

The CSS and Tailwind exports start with a comment that lists any failing pairings.

The toolbar's **Copy** menu selects HEX, RGB, HSL or OKLCH for swatch copies and **Copy all**, which copies the palette colours one per line.

## Derived colours

Every export adds colours calculated from the palette.

| Name | Use |
|---|---|
| `on-accent` | Text on an accent fill, at 4.5:1 or higher |
| `accent-text` | Links and small text in the accent hue, at 4.5:1 or higher |
| `accent-hover` | Hover state for accent fills |
| `border` | Input and card borders, at 3:1 or higher |
| `disabled` | Disabled text and controls |
| `success`, `warning`, `danger` | Status text and icons, at 4.5:1 or higher |
| `accent-100` to `accent-900` | Accent tints and shades |
| `neutral-100` to `neutral-900` | Neutral tints and shades |

## Keyboard shortcuts

| Key | Action |
|---|---|
| Space | Generate a palette |
| Ctrl+Z | Undo the last change, up to 50 steps |

Undo history clears when the page reloads.

## Share links

The address bar holds the current palette, harmony and canvas. **Copy link** in the export dialog copies it.

Opening a link replaces the palette in the workspace. Undo restores the previous one. Links leave out locks and rotated roles.

## Saved palettes

Saved palettes and the current workspace are stored in the browser's local storage. They stay on that browser and device.

## Tests

```
npm test
```

The tests use Node's built-in test runner and were last run on Node 26.

## Project files

| Path | Contents |
|---|---|
| `index.html`, `styles.css`, `favicon.svg` | Page, styling and browser tab icon |
| `js/app.js` | Interface, storage, undo and share links |
| `js/adjust.js` | Contrast-constrained palette adjustments |
| `js/generate.js` | Harmony rules and the contrast-constrained generator |
| `js/mood.js` | Mood profiles and blending |
| `js/color.js` | Colour conversion and WCAG contrast |
| `js/derive.js` | Derived colours |
| `js/export.js` | CSS, Tailwind, JSON and ASE exports |
| `tests/` | Generator, colour and export tests |

## Licence

GNU General Public License v3.0. The full text is in `LICENSE`.

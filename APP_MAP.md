# Palette studio app map

Search for a button label, a URL fragment such as `#c=`, or a symbol such as `activePairs`. Follow the first link to the control and the next to its handler. [State and persistence](#state-and-persistence) explains what survives a change. [Shared modules](#shared-modules) lists direct callers.

Update affected rows and caller lists in the same change as the source. See [AGENTS.md](AGENTS.md).

## Page and controls

The [single HTML page](index.html#L897) loads [`js/app.js`](js/app.js#L40) as an ES module. Its `init` function passes callbacks to the UI modules. An unqualified app callback below lives in that file. All dialogs and previews belong to this page.

| Entry or trigger | Handler | State and change zones |
|---|---|---|
| `/` or `/index.html` | [`init`](js/app.js#L40) | Load workspace preferences, choose a palette, persist it, bind controls, then render. With neither a valid stored palette nor a link, `generateFresh` starts with five swatches. |
| `#c=FFFFFF-000000-005599&s=split&p=light` on page load | [`parsePaletteHash` and `replacesWorkspace`](js/workspace.js#L139) | `c` is role-ordered hex, `s` harmony and `p` canvas. Different colours replace the stored palette and put it on Undo. Matching colours keep local state even if `s` or `p` differs. No live hash listener. |
| [Generate](index.html#L97), [simulator Generate](index.html#L250), Space | [`bindToolbar`](js/ui/toolbar.js#L5) → [`generate`](js/app.js#L152) | `regenerate` uses the current locks and preferences. The conflict dialog takes precedence over the all-locked check. A passing all-locked palette stays put. Success calls `replacePalette` with canonical roles. |
| [Colors](index.html#L94) size selector, 3–8 | [`resize`](js/app.js#L186) | Growing uses [`addSwatches`](js/generate.js#L197) with the current harmony, tint and moods. Shrinking removes trailing swatches. `confirmRemoval` asks about locks and cancellation restores the selector. Both changes reset rotation. |
| [Swatch picker and hex field](index.html#L535) | [`createSwatch` → `apply`](js/ui/swatches.js#L26) → [`edit`](js/app.js#L115) | Picker input and change, or hex change and Enter, normalise three or six digits. Escape or invalid input restores the old value. Valid changes record history, refresh checks, save and repaint in place. Manual edits may fail AA. |
| [Lock or unlock](index.html#L545) | [`toggleLock`](js/app.js#L123) and [`paintLock`](js/ui/swatches.js#L98) | Flip `swatch.locked`, persist and update the icon and `aria-pressed`. A lock protects generation and adjustment but allows direct editing. |
| [Undo](index.html#L127), Ctrl+Z or Cmd+Z | [`handleShortcut`](js/ui/toolbar.js#L30) → [`undo`](js/app.js#L91) | Restore a snapshot, render and save. Text editors keep native undo. Interactive controls keep Space. Dialogs other than the simulator block both palette shortcuts. |
| [Copy swatch](index.html#L542) | [`copy`](js/app.js#L128) | `formatColor` reads `settings.format` even though the button title says “Copy hex”. |
| [Copy menu](index.html#L192), Copy as, Copy all | [`bindSharing` and `copyAll`](js/ui/sharing.js#L13) | [`changeFormat`](js/app.js#L139) persists HEX, RGB, HSL or OKLCH. Copy all uses swatch order, one colour per line. Escape and Copy all return focus to the summary. Outside clicks dismiss the menu. |

## Dialogs and secondary views

| Entry or mode | Handler | State and change zones |
|---|---|---|
| [Generation settings](index.html#L465) from toolbar or simulator | [`bindSettings`, `openSettings`](js/ui/settings.js#L12) → [`applySettings`](js/app.js#L144) | [`renderChoices`](js/ui/settings.js#L43) builds scheme, polarity and tint radios. “Any” resolves to `null`. Submit saves validated preferences before generating, so a conflict leaves the preferences in effect. |
| [Choose your mood](index.html#L435) from either toolbar | [`openMoods`](js/ui/settings.js#L63), [`updateMoodButtons`](js/ui/settings.js#L57) | Checkboxes come from `MOOD_WORDS`. Clear resets the form only. Submit passes selected words to `applySettings` and refreshes both counts. A core lock suppresses mood during regeneration. Growth still calls `blendMoods`. |
| [Adjust palette](index.html#L407) from either toolbar | [`bindAdjustments` → `open`, `adjust`, `reset`, `finish`](js/ui/adjustments.js#L10) | Requires passing active checks and an unlocked swatch. The dialog owns `original`, `values` and preview `swatches`. Reset zeroes the sliders. Cancel, Escape and backdrop restore the committed view. A changed Apply calls [`applyAdjustment`](js/app.js#L108) once. |
| [Locked colour conflict](index.html#L507) | [`showConflict`, `describeConflict`, `bindConflicts`](js/ui/conflicts.js) | Distinguish measured failures, blockers without a failing pair, and no blockers. [`retryGeneration`](js/app.js#L172) unlocks one role or all, repaints and saves **before** retrying. Cancel leaves locks intact. |
| [Confirmation](index.html#L514) | [`askConfirm`, `bindConfirmation`, `settleConfirm`](js/ui/dialogs.js#L33) | `pendingConfirm` holds the resolver for locked removal, loading over an unsaved palette or deletion. Dismissal resolves false. The close handler ignores an earlier close event if the dialog has reopened. |
| [Simulator](index.html#L234) | [`bindSimulator`, `openSimulator`, `closeSimulator`](js/ui/simulator.js#L12) | Opens at the top, records `returnFocus` and focuses Close. Close or Escape restores focus. `renderSimulator` skips hidden previews. |
| [AA pass or fail badge](index.html#L170) → [Contrast checks](index.html#L306) | [`focusChecksSection`, `checkRow`, `resultBadge`](js/ui/simulator.js#L48) | Opens the same simulator at the checks table. Body text can show “Not needed” for a fill below text contrast. Large text and UI results are separate. `formatRatio` truncates for display. |
| [Rotate](index.html#L240) | [`rotate`](js/app.js#L133) → [`rotateRoleMap`](js/roles.js#L50) | Advance every slot to the next swatch ID, preserving shared slots. Refresh checks, previews and storage. Swatch order, locks and colours stay fixed. |
| [Supermarket, sparkling drink, productivity and travel previews](index.html#L606) | [`previewColours`, `renderPreviews`](js/ui/previews.js#L28) | Clone `previews-template` and set `--m-*` from active colours plus derived `on-accent` and `accent-text`. These examples are static mockups. |
| [Sales dashboard, toy shop and timetable](index.html#L789) | [`paintSeries`, `salesBreakdown`, `renderSales`, `renderTimetable`](js/ui/previews.js#L66) | Prepend `series-template` when swatches remain unassigned. Use the active accent plus up to three spare colours. `CATEGORIES`, `MONTHS`, `SUBJECTS` and `TIMETABLE` supply sample data. Toy `data-series` values wrap by series length. |
| [Save palette](index.html#L137) or [Save inside Saved palettes](index.html#L353) | [`saveCurrentPalette`](js/ui/saved.js#L48) → [`updateList`](js/ui/saved.js#L38) | `upsertSaved` snapshots the palette with `Date.now()`. Reuse the matching ID or call `makeSavedId`. A successful write moves it to the front and redraws an open list. |
| [Saved palettes](index.html#L339) | [`bindSaved`](js/ui/saved.js#L18), [`renderSavedList`, `savedItem`](js/ui/saved.js#L110) | Render the empty state or [saved cards](index.html#L563) from `savedPalettes`. Each card computes its own AA badge. Buttons dispatch by `data-saved-action` and ID. |
| Load palette | [`loadSavedPalette`](js/ui/saved.js#L53) → [`loadSaved`](js/app.js#L100) | Confirm only when the current fingerprint is absent from the list. Push history, adopt a copy including locks and rotation, close the dialog, render and save. |
| Delete palette | [`deleteSavedPalette`](js/ui/saved.js#L70) | Confirm, persist the filtered list and focus the first remaining Load button or Save. Deletion leaves the workspace and undo stack alone. |
| [Export and format selector](index.html#L362) | [`bindSharing` → `refreshExport`](js/ui/sharing.js#L38) → [`prepareExport`](js/export.js#L179) | Opening or changing format captures the palette, checks and time. `renderExport` shows the warning, token chips and text. `current` holds the matching copy and download data. |
| [Copy link](index.html#L388) | [`copyLink`](js/ui/sharing.js#L72) | Replace the fragment of the current URL with `paletteHash`. The link omits locks, rotation, IDs and preferences. |
| [Copy code](index.html#L396) | [`bindSharing`](js/ui/sharing.js#L50) → [`copyText`](js/ui/feedback.js#L41) | Copies `current.text`. Disabled for the binary ASE file. |
| [Download file](index.html#L400) | [`downloadFile`](js/ui/sharing.js#L92) | Wrap `current.data` in a Blob using the registered MIME type. Click a temporary download link and revoke its object URL after one second. |

## State and persistence

| Owner | Reads, writes and refresh rules |
|---|---|
| [`app.js`](js/app.js#L33) | `palette` holds `swatches`, actual `scheme`, `polarity` and `roleMap`. `settings` holds requested scheme and polarity, tint, copy format and moods. `getPalette` provides the latest committed palette to bound handlers. `newSwatch` allocates IDs such as `s1` and `adopt` advances `nextId` past restored IDs. |
| [`replacePalette` and `render`](js/app.js#L79) | Generation and resizing push history, replace the palette, rebuild swatches and save. [`refreshAnalysis`](js/ui/swatches.js#L18) updates the badge and any visible simulator. Editing and rotation call it without rebuilding the swatch controls. |
| [`createHistory`](js/history.js#L6) | In-memory stack of 50 palette snapshots. `recordEdit` groups successive edits to one ID up to and including 1,000 ms apart. Undo and a committed adjustment reset grouping. Lock toggles, rotation and preference changes add no standalone step. A later snapshot can include locks and rotation. |
| [`loadWorkspace` and `saveWorkspace`](js/workspace.js#L19) | `palette-studio.workspace.v1` stores version 1, palette and settings. `saveWorkspace` attempts `history.replaceState` independently of the storage write. A blocked history write leaves Copy link available. |
| [`loadSavedPalettes` and `persistSaved`](js/workspace.js#L35) | `palette-studio.saved.v1` stores an array of palette snapshots with `id` and `savedAt`. Read and sort newest first at binding time. [`updateList`](js/ui/saved.js#L38) retains the prior list and shows a toast on failure. Neither key has a cross-tab listener. |
| [`readStorage` and `writeStorage`](js/workspace.js#L48) | JSON over browser `localStorage.getItem` and `setItem`. Read errors yield `null`. [`sanitisePaletteData`](js/workspace.js#L103) checks size, role order, colours, unique IDs, scheme and canvas. `sanitiseRoleMap` repairs invalid assignments individually. `sanitiseSaved` also checks ID and timestamp. |
| [`paletteFingerprint` and `snapshotPalette`](js/workspace.js#L164) | Fingerprints compare ordered roles and hexes, assigned roles, scheme and polarity. They ignore locks and raw IDs. Snapshots clone swatches and the role map, including locks and excluding settings. Link comparison uses colours alone. |

**Trace a contrast change.** Start at [`AA_TEXT`](js/color.js#L3). [`requiredContrast`](js/roles.js#L66) feeds candidate selection and fixed-pair validation. After a hex edit, `edit` calls `refreshAnalysis` → `analysePalette` → `activePairs`. The simulator uses those checks immediately. Adjust checks the active mapping again on each step. Saved cards and the export dialog recompute checks when rendered or opened.

## Shared modules

**Used by** names direct importing files by basename, grouped across the symbols in each row. `app` means [js/app.js](js/app.js). UI files live in [js/ui](js/ui), other runtime modules in [js](js). The tests below have their own import lists. The [compatibility exports](js/generate.js#L20) expose `createRng`, `HARMONY_SCHEMES`, `activePairs`, `canonicalRoleMap`, `CORE_ROLES`, `isCoreRole`, `isSupportRole`, `ROLE_LABELS`, `ROLE_SLOTS`, `rolesForSize` and `rotateRoleMap`. The adjustment, export and generation suites import through this path.

### Generation and colour rules

| Definition and symbols | Used by | What to change here |
|---|---|---|
| [generate.js](js/generate.js#L36) · `generateFresh`, `regenerate`, `addSwatches` | app | Fresh generation creates unlocked roles and throws on failure. Regeneration returns success or conflict. Growth fixes every existing colour and can use `fallbackSurface` and `fallbackMuted` even for an already failing palette. |
| [generate.js](js/generate.js#L97) · `solveCore` | Local calls from `regenerate` and `addSwatches` | `fixedConflictsFor` measures failing locks. `blockersFromConflicts` narrows unlock choices. A locked background can yield `polarityConflict`. Try up to two groups of 80 attempts, switching canvas only when unspecified. Exhaustion returns blockers without measured pairs. |
| [roles.js](js/roles.js#L3) · `ROLE_LABELS`, `ROLE_SLOTS`, `CORE_ROLES`, `SUPPORT_ROLES`, `PALETTE_SIZES`, `rolesForSize`, `isCoreRole`, `isSupportRole` | app, conflicts, export, generate, previews, supports, swatches, toolbar, workspace | Label insertion order drives growth from background, text and accent through surface, muted and three supports. Slot order drives simulator and export roles. |
| [roles.js](js/roles.js#L37) · `canonicalRoleMap`, `rotateRoleMap`, `activeColours` | app, export, previews, workspace. Re-export of the first two by generate | Map active slots to swatch IDs. Missing surface shares background and missing muted shares text. Resolve active hexes for exports and previews. |
| [roles.js](js/roles.js#L66) · `requiredContrast`, `constraintsForSize`, `activePairs` | adjust, adjustments, foregrounds, generate, status | `CORE_PAIRS` preserves conflict priority. `TABLE_PAIRS` groups foregrounds and includes shared slots. Support checks use each original support against the active background, including after rotation. |
| [harmony.js](js/harmony.js#L4) · `CANVASES`, `HARMONY_SCHEMES`, `SCHEME_KEYS`, `canvasLabel`, `schemeLabel`, `resolveHarmony` | export, generate, saved, settings, supports, swatches, workspace | Scheme IDs and hue offsets, labels and canvas choices. `moodAnchors` minimises hue error. `hueAnchors` uses locks or random hues. |
| [mood.js](js/mood.js) · `profiles`, `MOOD_WORDS`, `blendMoods` | generate, settings, workspace | Sorted words break ties. The highest chroma leads, companions steer other roles, and neutral selections take priority in the canvas vote. |
| [layers.js](js/layers.js) · `preferredCanvas`, `chooseLayers`, `fallbackSurface` | generate | `LAYERS` sets lightness and chroma ranges. `missingLayer` handles one fixed layer. `chooseLayers` checks separation and may try white or black for locked supports. |
| [foregrounds.js](js/foregrounds.js#L56) · `selectForegrounds` | generate | `sampleCandidates` checks background and surface. `chooseText` separates text and muted lightness. `chooseAccent` prefers distinction from text and favours chroma for colourful moods. |
| [supports.js](js/supports.js#L31) · `completePalette` | generate | `completePalette` keeps fixed supports. `chooseSupport` samples for contrast on both layers and separates colours by `oklchDistance`. Its last fallback checks the background alone. |
| [random.js](js/random.js) · `rand`, `pick`, `shuffle`, `createRng` | foregrounds, generate, harmony, layers, supports | Production defaults to `Math.random`. Tests use `createRng` through generate. Preserve draws for neutral overrides, fallback pools and retry branches when reproducing a seed. |
| [color.js](js/color.js#L9) · `normalizeHex`, `hexToRgb`, `rgbToHex`, `rgbToOklch`, `hexToOklch`, `oklchToHex`, `clamp`, `wrapHue`, `polarityFor`, `LIGHT_CANVAS_MIN` | adjust, derive, export, foregrounds, generate, harmony, layers, supports, swatches, workspace | Hex is canonical. Reduce chroma to fit sRGB. Background OKLCH lightness of 0.6 or higher counts as light. |
| [color.js](js/color.js#L134) · `relativeLuminance`, `contrastRatio`, `meetsRatio`, `passesContrast`, `bestOverlayColor` and [thresholds](js/color.js#L3) | derive, foregrounds, generate, previews, roles, simulator, supports, swatches | `AA_TEXT` is 4.5, `AA_LARGE` and `AA_UI` are 3. Compare unrounded ratios with `EPSILON` tolerance. Pick black or white for overlays. |
| [color.js](js/color.js#L184) · `formatters`, `COLOR_FORMATS`, `formatColor` | app, sharing, workspace | Format registry drives selectors, preference validation and clipboard strings. Unknown formats fall back to hex. |
| [adjust.js](js/adjust.js) · `ADJUSTMENTS`, `initialAdjustments`, `adjustColours`, `limitAdjustment` | adjustments | Labels, limits and zero values feed the sliders. `adjustedHex` changes hue, saturation, brightness and temperature. Walk one step at a time to the first failing active check. |
| [derive.js](js/derive.js#L68) · `deriveTokens`, `onAccent`, `shiftToContrast`, `tonalRamp` | export, previews | Derive accent label, link, hover, border, disabled and status colours and two tonal ramps. Preview uses only the label and link tokens. |

### Workspace and UI

| Definition and symbols | Used by | Responsibility |
|---|---|---|
| [workspace.js](js/workspace.js) · `DEFAULT_SIZE`, `DEFAULT_SETTINGS`, `TINTS`, `sanitiseSettings`, `loadWorkspace`, `saveWorkspace`, `parsePaletteHash`, `replacesWorkspace`, `paletteHash` | app, settings, sharing | Preference defaults, validation, browser workspace and URL format. |
| [workspace.js](js/workspace.js#L35) · `loadSavedPalettes`, `persistSaved`, `paletteFingerprint`, `upsertSaved`, `snapshotPalette` | app, history, saved | Library storage, identity and reusable snapshots. |
| [history.js](js/history.js) · `createHistory` | app | Owns `push`, `recordEdit`, `undo`, `resetEdit` and `canUndo` for one session. |
| [toolbar.js](js/ui/toolbar.js) · `bindToolbar` | app | Binds size, generation, undo, keyboard and responsive placement. |
| [swatches.js](js/ui/swatches.js) · `renderPalette`, `refreshAnalysis`, `paintLock` | app | Builds swatch controls, paints colours and lock state, updates toolbar labels and refreshes the simulator. |
| [settings.js](js/ui/settings.js) · `bindSettings`, `updateMoodButtons` | app | Owns both forms and the [choice template](index.html#L525). Dynamic IDs follow `<name>-choices`. |
| [adjustments.js](js/ui/adjustments.js) · `bindAdjustments` | app | `adjustControl` clones the [slider template](index.html#L529) using `adjust-<name>`. `renderAdjustment` updates the strip, outputs and limit notice. |
| [conflicts.js](js/ui/conflicts.js) · `bindConflicts`, `showConflict` | app | Creates unlock, unlock-all and cancel actions and routes retries. |
| [saved.js](js/ui/saved.js) · `bindSaved` | app | Owns library state, list events, local dates and IDs. `makeSavedId` uses `crypto.randomUUID` or a time and random suffix. |
| [sharing.js](js/ui/sharing.js) · `bindSharing` | app | Owns copy menu interactions, export snapshot and file download. |
| [status.js](js/ui/status.js) · `analysePalette`, `paintBadge` | saved, sharing, simulator, swatches | Derive checks, failure count, summary, accessible label and export warning. Saved and swatches paint badges. |
| [simulator.js](js/ui/simulator.js) · `bindSimulator`, `renderSimulator`, `closeSimulator` | app, swatches, toolbar | App binds actions. Swatches refresh the view. Toolbar handles Escape. Rows use [check](index.html#L592) and [result](index.html#L602) templates. |
| [previews.js](js/ui/previews.js) · `previewColours`, `renderPreviews` | simulator | Resolves active and spare colours, renders mockups and replaces `#mockup` contents. |
| [dialogs.js](js/ui/dialogs.js) · `openDialog`, `closeDialog`, `bindDismiss`, `bindConfirmation`, `askConfirm` | adjustments, app, conflicts, saved, settings, sharing | Native modal lifecycle and backdrop hit testing. Only app and saved request confirmation. The simulator manages its own lifecycle. |
| [feedback.js](js/ui/feedback.js) · `copyText`, `showToast`, `hideToast` | adjustments, app, dialogs, saved, sharing, simulator, swatches | App and sharing call `navigator.clipboard.writeText` through `copyText`. `copyWithSelection` falls back to a temporary textarea and `execCommand`. [Toast](index.html#L523) timers restart on each message. |
| [dom.js](js/ui/dom.js) · `byId`, `cloneTemplate`, `setOptions`, `colourChip`, `topmostOpenDialog` | adjustments, app, conflicts, dialogs, feedback, previews, saved, settings, sharing, simulator, swatches, toolbar | Element lookup and template helpers. Toolbar and sharing populate selects. Adjustments, saved and sharing build strips. Toolbar, feedback and sharing inspect open dialogs in document order. |

### Export formats

[`EXPORTS`](js/export.js#L151) supplies labels, builders, filenames, MIME types and the optional binary description. Its direct UI consumer is [sharing.js](js/ui/sharing.js#L34). `prepareExport` defaults to CSS and calls [`buildTokens`](js/export.js#L23) once for the preview and builder. Token order is active slots, original supports, then derived tokens.

| Format or shared symbol | Definition | Used by and output |
|---|---|---|
| CSS variables | [`buildCssExport`](js/export.js#L53) | `EXPORTS.css` → `palette-studio.css` with `--color-*` declarations under `:root`. |
| Tailwind colours | [`buildTailwindExport`](js/export.js#L70) | `EXPORTS.tailwind` → `palette-studio.tailwind.js` with a `colors` fragment for `theme.extend`. |
| Design tokens | [`buildJsonExport`](js/export.js#L82) | `EXPORTS.json` → `palette-studio.tokens.json` with `$type` and `$value` under `color`. |
| Adobe swatches | [`buildAseExport`](js/export.js#L99) | `EXPORTS.ase` → `palette-studio.ase`. `entryBytes` sizes binary RGB entries. `describeAse` supplies the text preview. |
| Header and ratios | [`formatRatio`, `formatExportDate`, `headerLines`](js/export.js#L8) | CSS and Tailwind include time and failed checks in comments. Conflicts and simulator also import `formatRatio`. |

## Layout and assets

[Stylesheet order](index.html#L9) matters. The responsive sheet loads last.

| Surface | Where to edit |
|---|---|
| Theme, icons and controls | [styles.css](styles.css) defines variables, [toolbar](styles.css#L111), [copy menu](styles.css#L202) and [swatches](styles.css#L446). [Inline SVG symbols](index.html#L17) supply control icons. [favicon.svg](favicon.svg) is the tab icon. |
| Responsive layout | [css/responsive.css](css/responsive.css#L27) sets `--compact-toolbar` at 1420px. [`placeSavedButtons`](js/ui/toolbar.js#L21) reads it on startup and resize to keep tab order aligned. See the [620px grid](css/responsive.css#L68), [480px labels](css/responsive.css#L258) and [reduced motion](css/responsive.css#L281). |
| Simulator and previews | [css/simulator.css](css/simulator.css) owns the panel and [contrast table](css/simulator.css#L111). [css/previews.css](css/previews.css) uses the background for pages and navigation, surface for panels, and accent with on-accent labels for buttons and the drink can. Activity bars use muted and accent at full opacity. [Series styles](css/previews.css#L745) use `--c` and `--on`. |
| Dialogs | [css/dialogs.css](css/dialogs.css) covers [saved cards](css/dialogs.css#L80), [sliders](css/dialogs.css#L172), [scrolling mood form and sticky actions](css/dialogs.css#L255), [export](css/dialogs.css#L384), [conflicts](css/dialogs.css#L421) and [toast](css/dialogs.css#L449). |

## Running and testing

[README.md](README.md) describes serving the root over HTTP with `npx serve`. The browser runs native modules without a build step, package dependencies or application API requests. [package.json](package.json) defines one script, `npm test`, which runs `node --test`.

| Test entry | Imports and coverage |
|---|---|
| [generate.test.mjs](tests/generate.test.mjs) | generate, color and fixtures. [Mood](tests/generate.test.mjs#L32), [role mapping](tests/generate.test.mjs#L203), [scheme and size combinations](tests/generate.test.mjs#L295), [locks](tests/generate.test.mjs#L413), [growth](tests/generate.test.mjs#L761) and [seeded draw order](tests/generate.test.mjs#L856). |
| [color.test.mjs](tests/color.test.mjs) | color. Hex, RGB, luminance, contrast boundaries, gamut and overlays. |
| [adjust.test.mjs](tests/adjust.test.mjs) | adjust, generate and fixtures. Locked colours, slider limits, reversal and rotated roles. |
| [export.test.mjs](tests/export.test.mjs) | export, derive, color, generate and fixtures. Formats, warnings, rotated tokens, binary blocks and snapshots. |
| [workspace.test.mjs](tests/workspace.test.mjs) | workspace, history and roles. Links, invalid data, saved identity, undo capacity and timing. |
| [fixtures.mjs](tests/fixtures.mjs) | `withIds` supplies swatch IDs for generate, adjust and export tests. |

The Node suites exercise the logic modules. Check browser-only changes over HTTP, including focus, clipboard permissions, downloads, storage failures and responsive layout.

# visual-check

Finds hard display defects in a web app, for every page state × screen size you list in a
config file, and leaves a JSON report plus screenshots with the problems boxed in red.

What it reports:

| kind | severity | meaning |
|---|---|---|
| `overlap-controls` | error | two visible controls (buttons, capsules, inputs, links, tabs…) overlap |
| `glass-opaque-backing` | report | Under `html[data-glass]`, probe the paint stack below a floating `.glass` or backdrop-filter surface at nine points. Report when all nine hit solid opaque backgrounds before scrolling content, text or media. A still frame cannot show what scrolls past later, so every hit carries `"pending": "待滚动实测"` and never fails a run. |
| `toolbar-alignment` | report | Compare the buttons of one toolbar, input bar or top bar, including wrapped buttons. Without a toolbar role, look through single-child wrappers for a single-line flex row. Text fields (`input`, `textarea`, `select`, contenteditable) and out-of-flow (absolute / fixed) controls take no part, so a login field with its show button is not a toolbar. Report each row separately if the tops or heights differ by more than 1 CSS px. |
| `duo-native-column` | report | In `duo` and `nc-duo`, a visible web control’s right edge exceeds viewport width minus the root `--ncr`; when no layout inset has arrived the profile’s reserved right column supplies its width. A control whose nearest positioned box lies wholly inside the column belongs to the column and passes, unless the profile’s column region has `strictControls` (native controls own it). |
| `duo-edge-gap` | report | In those same outer-screen profiles, controls and heading text pinned to the screen (a fixed / sticky box, or a page that does not scroll, reached before any scroll container) must stay at least 8 CSS px from each of the four viewport edges. Cards and titles cut off by a scroll area are not checked. |
| `right-rail-off-duo` | error | On every profile whose name has no `duo` (visual_check.py sets `offDuo`), at widths ≥ 560 (`railMinWidth`): the right-hand control column of the Duo outer screen appears — the root carries `html.rail`, or ≥ 3 small (≤ 64 px) controls pinned to the screen stand one above another within 100 px of the right edge, centres in line. Dialogs and menus are not checked. Sora 11-30: the Duo column was copied to iPad and desktop. Ignore kind: `rail` |
| `overlap-control-text` | error | a control overlaps a visible block of text that is not part of it |
| `overlap-text` | error | two text blocks overlap |
| `under-bar-legible` | error | text scrolled under a floating / fixed control (capsule, round button, bar) is still readable in that control's band: no scroll edge effect (blur + fade) hides it there |
| `text-clipped` | error | text is cut off by its box or an ancestor without an ellipsis / line clamp |
| `text-overflow` | error | text runs out of its own box into the surroundings |
| `outside-container` | error | the visible part of a text, icon (`svg`/`img`), control or painted box is drawn outside its **visual container** — the nearest ancestor that is drawn: background colour/image, visible border, shadow or backdrop filter (a bubble, card, capsule, button, input bar…) — by more than 1px. Catches what is not clipped and so slips past `text-clipped`, e.g. a voice bubble's duration painted past the bubble's edge onto the page. Ignore kind: `box` |
| `page-hscroll` | error | the page scrolls sideways |
| `edge-fade-unscrollable` | error | opt-in (`rules.edgeFade`: selector of the app's scroll-fade containers, Developer `[data-sfm]`): such a container fades a side through a mask gradient although it cannot scroll that way (overflow not auto/scroll, or nothing more to scroll). Developer 11-26: on the Duo outer screen a sheet's header stuck out past the sheet, the fade took that for "more to the right" and blurred the right 24px of the whole sheet. Ignore kind: `edgefade` |
| `offscreen` | error | a visible element sticks out of the window (sideways, or a fixed element vertically) |
| `hidden-takes-space` | error | an element with the `hidden` attribute is still drawn / takes space (a CSS `display` rule overrides it) |
| `forbidden-region` | error | a control or text sits in a region the profile reserves (e.g. a system column). A region with `strictControls: true` flags any positive overlap for visible controls; native chrome outside the DOM is not checked. |
| `device-corner` | error | app pixels paint outside an NView screen corner, or cover the visible camera / Dynamic Island or home indicator |
| `hscroll-edge` | error | a strip that scrolls sideways (poster row, chip row, photo strip, card row…) stops short of the left or right screen edge (> 1.5px) and the gap holds no other content (no control/text, no painted layer such as a sidebar): extend the strip to the edge, from under the rail/toolbar/sidebar, and keep the page margin as `padding-inline` / `scroll-padding`. Not reported: strips that are a painted box themselves (code block, table), strips inside a painted box narrower than the screen (card, bubble), strips inside dialogs/menus, strips fully covered by a page-sized layer. Ignore kind: `hscroll-edge` |
| `script-error` | error | an uncaught exception on the page while reaching or checking the state |
| `card-font-mismatch` | error | opt-in (`rules.sameFont`: `[{card, skip}]`): the body text inside one card (selector `card`, minus the `skip` selectors for title, id, capsules, times) uses more than one font size |
| `radius-seg` | error | opt-in (`rules.radiusSpec`): a visible `.seg` (the old segmented control; selector configurable as `radiusSpec.seg`). The design spec has no such control: a few options go in a menu opened from a standard capsule (`.glass.cap.txt.press`) |
| `radius-off-spec` | error | opt-in (`rules.radiusSpec`): shape law only (设计规范 §0; the old §6 table no longer passes, T-287). A drawn control up to 64 px tall (input frames included) must be a capsule (every corner ≥ half its shorter side − 1) or a circle; a drawn tag / badge (rounded box with its own text, under 40 px) must be a capsule; any other drawn box with rounded corners — and a tappable box taller than 64 px — must use a tier (`--r-card` / `--r-menu` / `--r-sheet` / `--r-alert` read from `:root`, fallback 22/24/30/36) or, inside a rounded drawn box, *outer − inset* (≥ 12). Not reported: unpainted rows, square rows clipped round by a rounded `overflow` container (grouped lists), inline text decoration. The verdict is the same whether `rules.shape` (rule 9) is on; rule 9 skips a box this already reported. Ignore kinds: `radius`, or `control-shape` / `container-radius` |
| `switch-unregistered` | error | opt-in (`rules.controlSpec`): a row of ≥ 2 visible text buttons that carry a pressed / selected / checked state (`aria-pressed`, `aria-selected`, `aria-checked`, `role=tab/radio`, or one marked `.on/.sel/.act/.active/.cur`) outside the registered containers (`controlSpec.switches`, e.g. `.tabs`, `.tbar`, `.menu`): a home-made segment strip, chip toggles, tabs that are not the tab bar — whatever the class is called. Ignore kind: `switch` |
| `menu-unregistered` | error | opt-in (`rules.controlSpec`): a visible `[role=menu]`/`[role=listbox]`, or a floating box (fixed/absolute, filled, with a shadow, smaller than 70% of the screen height and 480px wide) stacking ≥ 2 text buttons, that is not inside `controlSpec.menus` / `panels` (the spec menu is `.glass.menu`). Ignore kind: `menu` |
| `panel-unregistered` | error | opt-in (`rules.controlSpec`): a visible drawn dialog (`dialog[open]`, `[role=dialog]`, `[aria-modal=true]`) that does not cover the screen and is not inside `controlSpec.panels` (the spec has `.glass.sheet` and `.glass.alert`). Ignore kind: `panel` |
| `height-off-spec` | error | opt-in (`rules.controlSpec`): a visible `.glass` control whose height is not in `controlSpec.heights` (default 36 / 40 / 44 / 48 / 50 / 54; 设计规范 §6). Ignore kind: `height` |
| `control-unregistered` | error | opt-in (config key `controls`, checked in the source before any page state): a CSS rule that paints a selected / pressed / checked state (`[aria-pressed=true]`, `[aria-selected=true]`, `[aria-checked=true]`, `.on`, `.sel`, …) with a background or shadow, on an element whose selector is not a key of `controls.registry`. This is how a home-made switch looks in CSS, so it is caught even when no state shows that screen. Register a key only for a standard part or an exception with its reason |
| `kit-unregistered` | error / baseline warning | visible interactive element for which neither it nor an ancestor matches a Kit part's `detect` selector. A catalog list-row button itself is registered when its `data-kit` ID exists in the catalog; this does not cover its descendants. Findings include a CSS path and a marked screenshot. |
| `undefined-color-var` | error / baseline warning | a winning `color`, `background-color` or `border-color` declaration on a visible element cannot resolve a CSS variable and has no usable fallback. Reports the CSS path, property and variable. Includes CSSOM-readable shorthands and inline styles. |
| `text-contrast` | error / baseline warning | the text color against what is really painted under the glyphs is below [WCAG AA 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html): 4.5:1, or 3:1 for text at least 18pt or bold at least 14pt. The runner compares black and white text-fill probes to locate the glyphs, even if the original ink matches the backdrop. It samples those locations in the hidden-glyph frame (the whole line box when that line has no glyph pixels but another line of the same text does). Text that would fail is probed again with only its own glyphs inked, so a neighbour's glyphs in its box do not stand in for it; pseudo-elements, backdrop filters, gradients and images count, and the worst sampled contrast decides. Disabled controls, transparent text, emoji / icon-font glyphs and SVG text are skipped; placeholders are checked. Text drawn through `filter`, `mix-blend-mode` or `background-clip:text`, over a backdrop that changes between two captures (video, animation), or text whose probe fills change no pixel in any of its boxes (`text not painted (masked or covered)`: e.g. faded out by an ancestor's `mask-image` under a bar — text in the visible part of the same fade is still checked), is listed as **undetermined** in the report and console: neither passed nor an error. |
| `tap-small` | warning | a control's tap area is smaller than 44×44 (configurable); an absolutely positioned `::before`/`::after` that enlarges the hit area counts |

Set `"kit": {"baseline": "kit-baseline.tsv"}` to enable Kit registration. `KIT_CATALOG` overrides the default `~/DigitaqAgent/digitaq-kit/catalog.json`. The catalog must be partitioned: only `ui.*` entries with `tier: "part"` supply `detect` selectors, so a registered page layout or assembly cannot hide new controls. The baseline lives next to the config, with one `state<TAB>selector<TAB>note` per existing finding. Only that exact state and path are downgraded to warnings. Do not add newly written controls to the baseline or change classes just to satisfy the check.

Both color rules run by default. To record existing hits, point `"colorBaseline"` to a TSV next to the config: `profile<TAB>state<TAB>kind<TAB>selector<TAB>property<TAB>variable<TAB>note`. The property and variable columns are empty for `text-contrast`. Only an exact match becomes a warning. Do not baseline new findings or states that failed to reach their intended page. The undefined-variable rule reads the browser's author CSSOM (cross-origin sheets not readable by the page are not inspected).

The four display rules above start as `report`: listed in the report and the console summary, counted under `reports`, never in the exit code (not even with `--strict`). Pass `--display-baseline OLD/report.json` to fail only on new hits: a toolbar, column or edge hit becomes an error when its profile, state, rule, control description and first rectangle are not all in that report. The same number of hits on another control, or the same control moved, is new. Glass hits stay reports.

Exit code: `0` no errors (warnings allowed unless `--strict`), `1` errors found, `2` a state could
not be reached (a step failed) or setup failed. **An acceptance run passes only with exit code 0.**

### Nested shapes, selection and ancestor clipping

`concentric-radius` pairs each painted, rounded box with its nearest painted ancestor (unpainted wrappers in between, such as a flex column of options, do not count) when that ancestor is rounded and nothing between them scrolls (a card list scrolling in a sheet does not keep its place against the sheet's corners). The inset is the smallest non-negative gap to the outer edge. It compares the radii the browser uses after [overlapping curves are scaled](https://www.w3.org/TR/css-backgrounds-3/#corner-overlap), so two `999px` declarations do not imply concentric arcs; tolerance `rules.concentricTol` CSS px (default 2). Three cases, after 设计规范 §0.1/0.2/0.8:
- inside a capsule, or a capsule/circle that hugs both ends of one axis of the outer box (a segment, a selection fill): each corner = outer − inset, and inside a capsule the child must be a capsule too;
- any other capsule/circle (a control, which §0.1 keeps a capsule): it may not be rounder than the outer box's largest corner;
- a rounded child block at least 40×40: outer − inset, never below `rules.concentricMin` (default 12); a tier radius smaller than the outer (a 22 card in a 30 sheet) also passes. Smaller badges are not child blocks.
The report names both boxes and shows actual and expected radii. Known answer: Developer `t_1dc03d68` at `1f47989` (「怎么回」 options 27.5 in a 22 section) reports, `0d877a2` (12 in 22, padding 14) does not.

`symmetric-inset` checks the union of direct buttons, tabs or similar choices in a rounded, painted group with at least one rounded, painted child. Out-of-flow children (`position:absolute/fixed`, e.g. an `aria-hidden` decoration or a sliding highlight) take no part in the row and are left out. It compares left/right and top/bottom insets independently, using `rules.insetTol` CSS px (default 2). Ordinary text/card stacks are not groups.

`selected-distinct` compares selected and unselected choices by computed color and font weight. It reports when the composited solid background's relative luminance differs by less than `rules.selectedBgDelta` (0.06), the weight is the same, and no composited sRGB text channel differs by at least `rules.selectedTextDelta` (0.10). The comparison does not measure gradients, blur or shadows. Tablists and radiogroups also require a selected item; ARIA takes precedence over `.on`, `.sel` and `.active`.

`clipped-by-ancestor` measures loss against clipping ancestors' client (padding) boxes per axis — for `overflow: clip` on both axes against the [`overflow-clip-margin`](https://www.w3.org/TR/css-overflow-3/#overflow-clip-margin) edge (its box keyword and length; Chromium ignores it when only one axis is `clip` or with `hidden`, measured on DS920+ Chromium) — using `rules.ancestorClipTol` CSS px (default 2). User-scrollable content is exempt unless horizontal scrolling hides its scrollbar explicitly. It measures element geometry, not `text-overflow:ellipsis` within the label's own box or inside an iframe document.

These four checks report errors. Use `rules.ignore` only for intentional exceptions, with the exact kind, a narrow selector, and a nonempty `why`, for example `{"selector":".carousel > .peek","kinds":["clipped-by-ancestor"],"why":"An intentional card preview at the edge"}`.

`examples/developer.json` includes `designer-canvas-palette` and `designer-preview` across p17, Duo, iPad portrait and desktop. Use an isolated instance with a test account and an **existing open** polish conversation with a saved canvas (`VC_DESIGNER_TICKET`, default `T-001`). Run `--state 'designer-*' --no-hooks` to avoid the unrelated chat fixture setup. The preview step verifies actual ARIA selection; where there is only an external preview button, the state reports `UNREACHED` rather than treating that as a selected tab.

## Requirements

Python 3.9+, `playwright` 1.41+ (`pip install playwright && playwright install chromium-headless-shell`)
and `Pillow` (for the marked screenshots). PyYAML only if you write the config in YAML.

## Run

```sh
python3 tools/visual-check/visual_check.py CONFIG.json --out OUT_DIR [--jobs 4]
python3 tools/visual-check/visual_check.py CONFIG.json --list                 # show the state × profile matrix
python3 tools/visual-check/visual_check.py CONFIG.json --profile phone --state 'chat*'   # a subset (globs)
```

Output in `OUT_DIR`:

- `report.json`: every state × profile with its issues (`kind`, `severity`, `msg`, `rects`), counts, time.
- `<profile>__<state>.png`: the clean screenshot; `.marked.png`: the same with numbered boxes
  (red = error, orange = warning, magenta = the overlapping area); `.failed.png`: where a step failed.
- `index.html`: all screenshots and issue lists on one page, for the human look-through.

The Chromium binary is taken from `browser.executable`, else the newest
`ms-playwright/chromium_headless_shell-*` in the user cache, else Playwright's default.

## How the rules decide (generic, no app class names)

- **Visible** = not `display:none` / `visibility:hidden` / `inert` / `hidden` / opacity < 0.05 up the
  chain, larger than 2×2 px, not fully clipped by an ancestor with `overflow` other than `visible` or a
  `clip-path: inset(…)` (e.g. a list clipped to a narrow rail: only the part inside the clip counts),
  and at least one of 9 sample points hit-tests to the element (pointer-events are forced on during the
  check). Anything fully covered by a painted layer (a sheet scrim, a menu) counts as not visible.
- **Controls**: `button, a[href], input, textarea, select, summary`, ARIA roles `button tab link menuitem*
  switch checkbox radio option`, `contenteditable`, focusable `[tabindex]`.
  **Text blocks**: elements with their own text, measured by the text's line boxes (text inside a
  control belongs to the control).
- **Not counted as overlap**: ancestor/descendant pairs; an element inside a dialog/menu
  (`dialog[open]`, `role=dialog|alertdialog|menu|listbox`, `aria-modal`, `[popover]`, plus `rules.overlays`)
  against page content outside it; badges (≤ `badgeMax` px both ways, ≤ 3 characters) on a control; menus faded out with opacity 0 (not `hidden-takes-space`);
  content under a floating bar **while its scroller can still scroll it out from under the bar**
  (scrolled to the end and still covered is reported) — but only if it is veiled there, see the next point.
  Intersections under `minOverlap` px are ignored. An inline element broken over several lines (a long link)
  is compared by its line pieces, not by the box around them.
- **Content under a floating bar must be veiled** (`under-bar-legible`). For every text (or control with text)
  that sits under a floating/fixed control — exempted above because it can scroll out, or hidden by the hit test
  behind a content-less `backdrop-filter` layer such as an edge effect — the tool takes the bar's *band*: the
  control's own height, across the text, widened sideways by the control's height (the gaps between capsules
  count). It captures the window twice, with the text drawn and with only that text made transparent, and counts
  the sharp edges left in the difference inside the band (Pillow `FIND_EDGES`, value ≥ 48), in CSS px².
  When the control sits inside a drawn panel narrower than the window (a sidebar row), the band stops at that
  panel's edge: the content beside the panel is not under it.
  Readable glyphs leave many sharp edges; text a scroll edge effect has blurred and faded leaves a soft smudge.
  More than `veilMaxEdge` (default 20, about half a character) is an error. Checking pixels instead of styles
  means a mask that makes a blur layer transparent right where the bar is does not count as cover.
  A small control that floats mid-content on purpose (e.g. a "jump to bottom" button) can be exempted with
  `ignore` kind `veil` and a reason. `VC_VEIL_DEBUG=<dir>` saves the two crops of every measurement.
- **Intentional truncation**: `text-overflow: ellipsis`, `-webkit-line-clamp`, or a scrollable box.
- **Visual container** (`outside-container`): walk up from the element (for text: from the element holding the text, so a
  capsule's own label is measured against the capsule) to the first ancestor that is drawn. Ancestors with a transparent
  background and no border/shadow/backdrop are not containers (layout wrappers, rounded but unpainted boxes). Text is measured
  by its em box (the glyphs), not the taller line box; the part hidden by clipping ancestors, its own `overflow`, or outside the
  window does not count. Not checked: an element that leaves its container's layer on the way up (`position: fixed`, or a
  dialog/menu/popover root, plus `rules.overlays`), corner badges (≤ `badgeMax` px both ways, ≤ 3 characters, absolutely
  positioned) on a control, elements fully covered by a painted layer. A deliberate bleed (e.g. an image meant to hang over
  a card edge) goes into `ignore` with kind `box` and a reason — never to hide a real spill.
- **Shape law** (Digitaq 设计规范 §0, on when `rules.shape` is set; 2026-11-25):
  - `control-shape` — a control whose shape you can see (button, link, `[role=button]`…, `[onclick]`, `cursor:pointer`, and the
    drawn frame right around a bare input / select / textarea; drawn = fill, border, shadow or backdrop filter; a transparent
    button drawn by one child that fills it counts as that child) at least `shape.minH` (28) and at most `shape.maxH` (64) tall must be a capsule (every corner
    ≥ height/2 − 1) or a circle. Transparent controls (text buttons, plain rows) have no shape to check; a full-width row inside a
    rounded, clipping group takes the group's shape; a taller tappable box (a whole card) is judged as a container.
  - `container-radius` — every other drawn box ≥ `shape.minBox` (40) both ways with rounded corners must use a tier: the
    current `--r-card` / `--r-menu` / `--r-sheet` / `--r-alert` on `:root` (fallback `shape.tiers` 22/24/30/36), or, inside a rounded
    drawn box, *outer radius − inset* (nearest gap to the outer edge, at least `shape.childMin` 12). Square corners, capsule /
    circle boxes and inline text decoration (code, highlights) pass.
  - `popup-drag` — in an open layer (`shape.popups`, default dialogs / alert dialogs / menus) press the first visible drag handle
    (`shape.dragHandles`, default `input[type=range]`, `[role=slider]`), drag it out of the layer, let go: the layer must still be
    there. Run with a real mouse first, then by replaying Safari's event order (release on the backdrop, `click` on the common
    ancestor — Chromium keeps a range thumb's capture, Safari / WKWebView do not). Runs after the screenshot.
  - `shape.errorStates` (globs, default all): states whose shape findings are errors; elsewhere they are warnings, so the rule can
    be switched on page by page. Exceptions only as `ignore` entries naming these kinds **with a `why`** — the run refuses to
    start otherwise (exit 2).

Everything app-specific goes in the config: extra overlays, ignored elements, allowed pairs, reserved regions.

### Device preview frames

Point a state at the NView document that draws the device, not at the app URL inside its iframe.
The rule runs automatically on the NView prototype and preview shell; Full Window has no bezel
and is not sampled. The four intended radii come from NView's device layout, which already
accounts for orientation, asymmetric corners and fit scale. The rule compares pixels outside
each screen arc with the same positions in a bezel-only capture. NView's floating tool
panels are hidden only during the pixel comparison. A light stage outside the device, or a
gradient on the bezel, is not itself a spill. Camera and home indicator samples
cover the whole visible capsule end to end, minus a 1.5 CSS px antialiased rim, with
alpha accounted for on the translucent home indicator.
Reports identify the individual region; compare known issues only for the same reached
profile, state, device and region. A historical baseline does not suppress new errors or
turn an unreached state into a pass; the tool does not read the baseline file. See
[the T-156 v4 baseline](examples/t156v4-device-corner-baseline.json) for recorded frames.

What it cannot see:

- **Safari-only clipping bugs.** The check renders in Playwright's Chromium and WebKit
  builds. T-156 v4 clips its screen correctly there, but real Safari (iOS 27.2 Safari in
  the Simulator at fit 66%, and the window in the owner's 21:04 screenshot at 100%) drew the
  app iframe with square corners over the bezel on first load. Such a spill is only caught by
  feeding a real Safari screenshot through `device_corner_issues` with a bezel-only
  reference (as the baseline frames were); a live run reports 0.
- **Spills hidden by NView's own panels.** The Devices / Tools panels are hidden during
  sampling, so they are not reported, but in a screenshot taken by hand they can cover
  the top corners.
- **Very thin capsules.** At a fit scale below ~0.6 the home indicator's core inside the
  1.5 px rim is empty and the indicator is not sampled.

## Config (JSON, or YAML with PyYAML)

`${VAR}` and `${VAR:-default}` are expanded from the environment; `${CONFIG_DIR}` is the config's folder.
Keep private addresses and accounts out of the file and pass them as variables.
See `examples/developer.json` (Digitaq Developer) for a complete example.

```jsonc
{
  "name": "My app",
  "base_url": "${VC_BASE_URL:-http://127.0.0.1:8080}",
  "browser": {"locale": "en-US", "executable": "${VC_CHROMIUM:-}"},
  // optional: "args": ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"], "permissions": ["microphone"]
  "login": {                                   // optional; omit for public pages
    "kind": "request",                         // "request": one HTTP call that sets the session cookie
    "method": "POST", "path": "/api/login",
    "credentials_file": "${VC_CREDENTIALS}",   // JSON file; its fields fill {placeholders}; never printed
    "body": {"username": "{username}", "password": "{password}"},
    "headers": {"origin": "{base_url}"}
    // or: "kind": "steps", "steps": [{"goto": "/login"}, {"fill": "#user", "value": "{username}"}, ...]
  },
  "settle_ms": 800,                            // wait after the last step before checking
  "rules": {                                   // defaults for every state; profiles and states can add their own "rules"
    "minTap": 44, "minOverlap": 3, "badgeMax": 22, "veilMaxEdge": 20,
    "ignore":      [{"selector": ".sr-only-button", "kinds": ["tap"], "why": "reason, kept in the file"}],   // kinds: overlap clip box offscreen forbid tap hidden veil hscroll-edge radius switch menu panel height
    "ignorePairs": [{"a": ".avatar", "b": ".avatar-stack"}],              // overlaps allowed between these two
    "overlays":    [".my-drawer"],                                       // behave like dialogs
    "tapIgnore":   [],
    "radiusSpec":  true,                                                 // shape-law corner check (see the table above); or {"seg": ".seg", "tiers": {...}, "childMin": 12}
    "controlSpec": {"switches": [".tabs", ".menu"], "menus": [".menu"], "panels": [".sheet", ".alert"], "heights": [36, 40, 44, 48, 50, 54]}   // standard parts only (see the table)
  },
  "controls": {"sources": ["../frontend/*.html"], "registry": {".tabs button": "why it is fine"}},   // source check, paths relative to this file
  "profiles": {                                // screen sizes / modes
    "phone": {"viewport": [393, 852], "mobile": true, "scale": 2, "tags": ["narrow"]},
    "desk":  {"viewport": [1280, 820], "color_scheme": "light"},
    "shell": {"enabled": "${VC_SHELL_JS}",     // skipped when empty
              "viewport": [466, 678], "mobile": true, "query": "shell=1",   // appended to every goto
              "init_scripts": ["${VC_SHELL_JS}"],                          // injected before page scripts
              "forbid": [{"name": "system column", "x": 382, "y": 0, "w": 84, "h": 678, "only": "text"}]}
  },
  "setup":    {"profile": "phone", "steps": [ ... ]},   // once before the run (e.g. create test data)
  "teardown": {"profile": "phone", "steps": [ ... ]},   // once after
  "states": [
    {"name": "login", "login": false, "steps": [{"goto": "/"}]},
    {"name": "menu-open", "profiles": ["tag:narrow", "desk", "!phone-dark"],
     "steps": [{"goto": "/"}, {"click": "#menu"}],
     "after": [{"click": "#menu", "optional": true}]}   // runs after the check (undo server-side changes)
  ]
}
```

Steps (each may carry `"when": "<js expr>"`, `"if_visible": "<selector>"`, `"optional": true`, `"wait": ms`):
`goto` (path or URL), `click` (selector; `nth`, `-1` = last; `force`), `click_text`, `fill` + `value`,
`press` (key), `eval` (JS), `wait_for` (selector), `scroll` (selector or null + `x`/`y`), `hover`,
`run` (shell command, e.g. to prepare test data; `env`), `sleep` (ms).
`profiles` on a state: names, globs, `tag:x`, and `!` to remove; default all.

Mark states that verify glass material with `"requires_webkit": true`. They use
Playwright WebKit (`playwright install webkit`) while other states default to
Chromium. An explicit `browser.engine` other than `webkit` for a selected glass
state fails before any setup or page steps. Chromium launch flags and executable
overrides are not passed to WebKit.

`npm test` also checks the Developer template's CSS for fixed glass blur, thick
fills (80% opacity or more), and extra floating-bar blur/fade layers. This is a
source check, not a cascade or arbitrary runtime style analysis. For intentional
exceptions, `tools/glass-exceptions.json` names the exact selector, enclosing
at-rule, declaration and reason; a changed or unused exception fails the test.

## Hooking up another project

1. Copy `examples/developer.json`, set `base_url`, `login` and the profiles your design spec names
   (at least a phone, a mid width and a desktop; dark mode for the main pages).
2. List the states a user can reach: each top-level page, every menu/sheet/dialog open, empty states,
   long content scrolled to the end, error states. Drive them with steps; prefer stable ids/roles.
   States that need data you create in `setup` (with a `run` step) and clean up in `teardown`.
3. Run once, open `index.html`, and for each reported item decide: fix it, or — only if it is a
   deliberate design — add a narrow `ignore` / `ignorePairs` entry with a comment in your notes.
   Never whitelist a whole page.
4. Commit the config next to the app (no secrets; credentials via `VC_CREDENTIALS`).

## In acceptance

- Run the full config against the build being accepted, on an environment with realistic data.
- **Pass = exit code 0 (zero errors, every state reached).** Read every `tap-small` warning: fix it or
  note why it stays.
- Then look through `index.html` yourself: the checker only knows rectangles; colour, contrast,
  alignment and wrong content still need eyes.
- Hand in the path of the zero-error `report.json` with the change; screenshots go to the person
  only after this passes.

## Tests

`python3 -m unittest tools/visual-check/test_checks.py` (needs `playwright`; `VC_CHROMIUM` may point at a chromium_headless_shell binary). Unit tests for `checks.js` rules live there; add a case for every new rule.

Note: text in an element whose own `overflow` is not visible (`-webkit-line-clamp`, `text-overflow: ellipsis`, a fixed height) is measured only inside that element's box: lines and glyphs it hides are not text anyone sees, so they cannot overlap anything.

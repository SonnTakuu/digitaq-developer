# visual-check

Finds hard display defects in a web app, for every page state × screen size you list in a
config file, and leaves a JSON report plus screenshots with the problems boxed in red.

What it reports:

| kind | severity | meaning |
|---|---|---|
| `overlap-controls` | error | two visible controls (buttons, capsules, inputs, links, tabs…) overlap |
| `overlap-control-text` | error | a control overlaps a visible block of text that is not part of it |
| `overlap-text` | error | two text blocks overlap |
| `under-bar-legible` | error | text scrolled under a floating / fixed control (capsule, round button, bar) is still readable in that control's band: no scroll edge effect (blur + fade) hides it there |
| `text-clipped` | error | text is cut off by its box or an ancestor without an ellipsis / line clamp |
| `text-overflow` | error | text runs out of its own box into the surroundings |
| `page-hscroll` | error | the page scrolls sideways |
| `offscreen` | error | a visible element sticks out of the window (sideways, or a fixed element vertically) |
| `hidden-takes-space` | error | an element with the `hidden` attribute is still drawn / takes space (a CSS `display` rule overrides it) |
| `forbidden-region` | error | a control or text sits in a region the profile reserves (e.g. a system column) |
| `script-error` | error | an uncaught exception on the page while reaching or checking the state |
| `card-font-mismatch` | error | opt-in (`rules.sameFont`: `[{card, skip}]`): the body text inside one card (selector `card`, minus the `skip` selectors for title, id, capsules, times) uses more than one font size |
| `tap-small` | warning | a control's tap area is smaller than 44×44 (configurable); an absolutely positioned `::before`/`::after` that enlarges the hit area counts |

Exit code: `0` no errors (warnings allowed unless `--strict`), `1` errors found, `2` a state could
not be reached (a step failed) or setup failed. **An acceptance run passes only with exit code 0.**

## Requirements

Python 3.9+, `playwright` (`pip install playwright && playwright install chromium-headless-shell`)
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
  chain, larger than 2×2 px, not fully clipped by an ancestor with `overflow` other than `visible`,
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
  Intersections under `minOverlap` px are ignored.
- **Content under a floating bar must be veiled** (`under-bar-legible`). For every text (or control with text)
  that sits under a floating/fixed control — exempted above because it can scroll out, or hidden by the hit test
  behind a content-less `backdrop-filter` layer such as an edge effect — the tool takes the bar's *band*: the
  control's own height, across the text, widened sideways by the control's height (the gaps between capsules
  count). It captures the window twice, with the text drawn and with only that text made transparent, and counts
  the sharp edges left in the difference inside the band (Pillow `FIND_EDGES`, value ≥ 48), in CSS px².
  Readable glyphs leave many sharp edges; text a scroll edge effect has blurred and faded leaves a soft smudge.
  More than `veilMaxEdge` (default 20, about half a character) is an error. Checking pixels instead of styles
  means a mask that makes a blur layer transparent right where the bar is does not count as cover.
  A small control that floats mid-content on purpose (e.g. a "jump to bottom" button) can be exempted with
  `ignore` kind `veil` and a reason. `VC_VEIL_DEBUG=<dir>` saves the two crops of every measurement.
- **Intentional truncation**: `text-overflow: ellipsis`, `-webkit-line-clamp`, or a scrollable box.

Everything app-specific goes in the config: extra overlays, ignored elements, allowed pairs, reserved regions.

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
    "ignore":      [{"selector": ".sr-only-button", "kinds": ["tap"], "why": "reason, kept in the file"}],   // kinds: overlap clip offscreen forbid tap hidden veil
    "ignorePairs": [{"a": ".avatar", "b": ".avatar-stack"}],              // overlaps allowed between these two
    "overlays":    [".my-drawer"],                                       // behave like dialogs
    "tapIgnore":   []
  },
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

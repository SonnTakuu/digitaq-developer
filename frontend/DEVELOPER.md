# Web client source

This tree is a copy of the public NWEB frontend (Apache-2.0, same author). It is the
interface the Developer board has always used; visual changes are made here, one at a time.

Build the Developer-branded bundle (needs Python 3 with Pillow):

```sh
cd frontend
NWEB_BRAND=brands/developer NWEB_OUT_NAME=developer python3 build.py
```

The result is `frontend/out/web-developer/`; `tools/build-web.sh` builds and syncs it to `frontend/serve/` (neither is committed). For a local preview mount `frontend/serve/`
over `/app/web` in the container; the server falls back to the shell for page paths.
`deployment-schema.json` is copied from the NWEB backend because the build reads it.

## Block updates (T-097)

The board, its top bar, the flash, the chat button and an open ticket window are no longer rebuilt with `innerHTML`. `dqMorph(el, html)` parses the new HTML
into a template and walks it against the live nodes: a block (a card with `data-jbc` / `data-cbtix`, or a keyed element without keyed parts inside; keys are `id`,
`data-jbc`, `data-cbtix`, `data-cbg`, `data-cbgrp`, `data-cbcol`) remembers the HTML it came from (`_h`) and is left untouched while that stays the same, so its
images, animations and the marks added after painting (number chips, card versions, dots) stay. Changed blocks get only their changed attributes / children.
Inputs keep what he typed; nodes with `data-keep` (the change dot) are never removed; the glass tone classes and inline styles set at run time stay.
`cbPaint` skips the morph when the board's HTML did not change; the 30-second timer only repaints when a relative time actually changed, and nothing is
painted while the page is hidden (`cfPaint` keeps it for when he is back).

Data: after the first load the board is fetched with `?since=<version>` and the server returns only the changed tickets / cards / messages / ideas plus every
list's order as ids (`modules/board/server/collab/views.mjs` `boardSince`, change log in `store.mjs`); after a reconnect the same request catches up, and the
server answers with the whole board when it cannot tell (restarted, older than its last 500 versions, a project change). `tools/board-update-check/check.py`
checks it in a real browser against a seeded preview.

## Activity log and run activity (T-096)

Block `T-096` in `nweb.tpl.html` (before the `b102` block). Data contract: `docs/ACTIVITY-FEED.md`.

- **Log (動態)**: the board window with `CB.det==="feed"` (same window, close key, history entry and native-chrome page as a ticket). Entry: a row "動態" at the end of the project menu
  (`cbPjMenu`, native menu id `feed`) and of the project list (`cbPaintProjects`, wide screens). `fdLoad` reads `/api/collab/feed` (40 per page, `before=` for older, `project=` filter);
  it catches up on `collab.update` / `collab.pm` / `collab.receipt` and every 30 s while open. Rows are keyed (`data-cbfe`, days `data-cbfday`, both added to `DQK`), so `dqMorph` keeps the
  rows that did not change, a new row fades in once (`.cbfe-in`, timed from its first paint), and the window's scroll anchoring keeps his place. Rows with a body or a card are `<details>`
  (`CB.exp["fe:<id>"]`); a card is drawn from `cardFull` with `cfCard` + `cbReply` in its answered form only (never the answering form). A number chip (`data-cbfo`) opens the ticket and
  closing it returns to the log at the same scroll position (`CB.feedBack`). Nothing here sends a read mark or counts as unread.
- **Run activity**: `taHtml(tk)` under the lane rows of the ticket window, from `tk.lanes[].activity` (only in the ticket detail): newest 3, the button (`data-cbexp="act:<ticket>"`) shows up to 30,
  text in the same 12.5px as the card's "now" line. Items are keyed by time + lane + kind + text start; an item that was not there at the first paint fades in once.
- Event text (`text`, `whoName`) comes from the server in Chinese; only the page's own words are translated.
- `tools/activity-check/check.py` checks the above in a real browser against `tools/dev-seed` (rows kept, scroll kept, IME composition kept while a line arrives).

## Board motion (T-073)

Block `CBM` / `cbm*` in `nweb.tpl.html` (next to the collab loader). No new events: `cfApply` (after every `collab.update` reload) diffs the new tickets against the old ones
(`cbmDiff`: new / moved column / step / touched), `cbPaint` snapshots the card rectangles before it redraws and `cbmPlay` animates the difference afterwards:
pulse (`.cbm-f`, one 1.15 s pulse; with `prefers-reduced-motion` a static outline for 4 s that then fades), slide-in for new cards, FLIP for same-column reorder,
a flying copy (`.cbm-gw`, outside the clipping scroll boxes) for a column move with the step bar advancing one segment. Cards outside the viewport are not animated.
Changes while the board is not on screen (other page, hidden tab, sheet/chat open) are kept in localStorage `dq-cbm` and replayed on return (latest 5, 0.8 s apart);
each keeps a dot (`.cbmdot`) until the card has been in view ~1 s or was opened. Layout is never touched, only transforms/pseudo-elements, so the settled picture equals the one without animation.

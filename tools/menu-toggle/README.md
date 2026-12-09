# Menu toggle regression

Run against an isolated, seeded Developer preview (never a personal account).
`check.py` requires existing Playwright and Chrome. Serve an unbranded build of the
same frontend at `--nweb-path` for the NWEB demo scenarios.

```sh
python tools/menu-toggle/check.py --base http://127.0.0.1:29872 \
  --credentials .local/dev-admin.json --nweb-path /nweb/index.html --out ../menu-evidence
```

The browser test uses real pointer clicks, outside clicks and Escape at widths
1280 and 393. It waits for finite entry animations and tests `[hidden]`, final
opacity and pointer interactivity rather than Playwright `is_hidden()` (menus
keep their box during fade-out). The video test reveals auto-hidden controls
with a real canvas tap before using them; no forced clicks or retries.
`npm test` also executes the actual shared popup event-handler source with
same-target window-listener regression cases.

## Inventory (frontend/nweb.tpl.html)

| Surface | Trigger / state | Verification |
| --- | --- | --- |
| Developer top bar | `#cbProjectName` / cbpj; `#cbChanBtn` / cbch | browser, both widths |
| NWEB board filter | `#cbpjb` / cbpj | browser, both widths |
| NWEB page title | `#ttl` / #menu | browser, both widths |
| Chat title and new project | `#imttl` / flt; `#imn` / pjnew | browser, both widths |
| Posts + and more | `#fab` / plus; `[data-pmenu]` / post | browser, both widths |
| Reactions and comment more | `[data-rxadd]` / rx; `[data-cmm]` / cm | browser, both widths |
| Co-edit add media | `[data-coe=add]` / coedit | browser, both widths |
| Inbox and tags | `[data-ibm]` / ib; `[data-tgm]` / tg | browser, both widths |
| Video recommendations and library sort | `[data-rcm]` / reco; `[data-vb4m]` / vb4 | browser, both widths |
| Player quality | `#vqual` / #vqm | browser, both widths; menu no longer covers trigger |
| Player subtitles / more | `[data-w=subs]`, `[data-w=more]` / #vqm | shared event contract; subtitle requires live tracks |
| Toolbar overflow | `.fgmore` / fg | shared event contract; appears only when controls do not fit |
| Message long press | `.imb` / msg | shared event contract; not a click-to-open button |
| Saved photo sets | `[data-lsmenu]`, `[data-lrmenu]` / set | shared event contract; needs saved-set data |
| Composer location | `[data-cplm]` / loc | shared event contract; needs attached location |
| Photo curation card | `[data-ksmenu]` / pc | shared event contract; needs curation data |
| Offline video | `[data-vo=item]` / voff | shared event contract; needs native download state |
| Model quota rings (production lineage) | `[data-aiur]` / aiu | shared event contract; actual ring remains a candidate acceptance check |
| Legacy mini playlist | `#mqb` / #watch.ml | existing explicit toggle; legacy UI not reached in the current b109 player |
| Legacy attachment menu | imaddmenu / add | no caller; active `#imadd` opens the system file picker directly |

Shared `#chm` entry points are `chmenu(h, anchor, data)`. Keep rendering separate
from interaction: rendering again (quota refresh / message-menu augmentation)
must not itself toggle the popup. The early window capture handler performs the
same-anchor toggle; consuming a click uses `stopImmediatePropagation` because
board handlers are also registered on window capture. Escape is consumed by the
active popup before a player or dialog underneath can handle it.

Search controls, sidebar buttons, quota disclosure and content accordions already
use boolean toggles, not dropdown menus. Sidebar project rows select a project.
Settings use switches, segments, radio rows and navigation, not custom dropdowns.
The card window has no extra custom select on this base; the single-channel
`[data-cbchannel]` control is a native HTML select. Full settings/editor/filter
sheets cover their initiating button with a modal scrim: they are not toggled by
clicking through that scrim. HTML selects and file pickers remain system-owned.

## Native chrome (read-only audit)

`ios/Packages/DigitaqShellKit/Sources/DigitaqShellKit/NativeChrome.swift:169–188`
assigns `UIButton.menu` and `showsMenuAsPrimaryAction` to declared project/channel
menus and the overflow button. Menu selections emit `chrome.tap {id, menu}`
(lines 232–239); plain actions emit `{id}`. The web `chrDecl` / `chrTap` pair
(around lines 8213–8268) declares the menus, hides corresponding web triggers,
and consumes the selected row; it does not open or dismiss UIKit's menu.

No native change or package is produced here. Keep UIKit's existing menu rather
than introducing a parallel web toggle. Whether a native second tap needs a fix
cannot be determined by clicking a hidden web button; verify it on the fixed
v10 candidate in the existing combined acceptance task. The current original-ui
base still has the older inline quota disclosure; the prod-dx6 ring producer was
read separately and is not transplanted into this branch.

## Sources

- [MDN stopPropagation](https://developer.mozilla.org/en-US/docs/Web/API/Event/stopPropagation)
- [MDN stopImmediatePropagation](https://developer.mozilla.org/en-US/docs/Web/API/Event/stopImmediatePropagation)
- [Playwright visibility](https://playwright.dev/python/docs/actionability#visible)
- [Apple menu primary action](https://developer.apple.com/documentation/uikit/uicontrol/showsmenuasprimaryaction)

The browser evidence is an isolated backend plus synthetic seed data and the
same-template NWEB demo build, not a deployed NWEB instance, a device test or the
combined release candidate.

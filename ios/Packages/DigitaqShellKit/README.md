# DigitaqShellKit

Local Swift package for the shared iOS web shell (iOS 26+, Swift tools 5.9+).

- `WebContainer`: persistent, edge-to-edge WKWebView, browser dialogs/new windows/media permission delegation.
- `WebGeometry`: window-controls measurements; `ShellJSON` / `ShellArguments`: existing wire encoding and launch arguments.
- `NativeChrome` / `ScriptMessage`: contract v1.1 native controls, message validation and reply encoding. The existing `nweb` handler, `NWEB_NATIVE_CALL`, `nwebnative` events and `nweb-offline` scheme remain wire-compatible.
- `PushCenter`, `PushBridge`, `PushRules`, `PushOpen`: APNs registration, authorization, events and same-origin notification routing. The app's bundle still supplies the APNs topic and provisioning environment.
- `BundledWebHandler`: app-bundle `web/` resources and offline API 503 responses. `NativeChromeDemo` is a local protocol exercise page.
- `FontScale` / `FontLevelHandler`: native text size follows Dynamic Type and the page's font level (`nwebFontLevel`).

The apps own their configuration, navigation allowlist, scripts, capabilities, feature dispatch, lifecycle and menus. The package contains no brand assets, server hosts, credentials, signing settings, photo/backup/sync/health/player implementations or frontend build. Each app retains its existing web-copy build phase and offline-scheme adapter. NWEB keeps its additional media routes, health notification policy and push-enable notification hook outside the package.

**This directory in the Digitaq Developer repository is the single source (正本).** Developer references it in place. NWEB references `ios/Packages/DigitaqShellKit` in its own repository, which is a generated mirror: `ios/scripts/shellkit-sync.sh <developer checkout>` in the NWEB repository replaces it with this directory at a Developer commit and records that commit in `UPSTREAM`; `ios/scripts/shellkit-sync.sh --check <developer checkout>` fails when the mirror differs from that commit. Never edit the NWEB mirror by hand: change this directory, commit, then sync. Each app can still be cloned and built on its own. Do not copy application configuration or business sources into this directory. The current version is in `VERSION`.

Extracted from the NWEB iOS shell and the Developer shell originally copied at `ef201c3` (NWEB source `d277900`). Native controls retain the later accepted system-tabbar/drag-lens and menu-subtitle changes. See LICENSE and NOTICE.

# T-157 legacy NWEB cleanup

`NWEBLegacyCleanup.runOnce()` (called first in `didFinishLaunching`, once per install) cancels the old NWEB shell's
`backup.reminder` / health / video-publish notifications (UILocalNotification + pending/delivered UN), all BGTask requests,
and NWEB-only UserDefaults keys. Developer's own notifications and `NWEBPushLastToken`/`NWEBPushTrace` are untouched.

Verify: `bash ios/tests/T157/verify.sh <simulator-udid> <outdir>` (test bundle id life.digitaq.t157test, uninstalled at end).
Evidence 1/2/3-*.json = pending list before, after upgrade launch, after second launch.

## Audit of other NWEB leftovers in the Developer package
- Info.plist / build settings: no photo, health, background-mode, BGTaskSchedulerPermittedIdentifiers entries exist (only camera, microphone, live activities) — nothing to delete.
- `nweb-offline` URL scheme, `nweb` script handler, `NWEB_NATIVE`/`nwebnative`, `-NWEB*` launch args, `nweb-diag.json`: the bridge contract with the bundled web client (frontend uses them) — kept, renaming needs a coordinated web change.
- `nweb_sid` cookie (WatchLink, WatchBoard): server session cookie name — kept.
- `NWEBPushLastToken`, `NWEBPushTrace` defaults: used by DigitaqShellKit push — kept.
- Shell source comments "Copied from NWEB": provenance, kept.
- `/photos/library`: not in any Developer native or web source (only the old NWEB reminder payload) — nothing to delete.

# T-112 verification and replay

Worktree `<worktrees>/t_49e594b5`, branch `t112-push`, base `v10-ios@f78ccf1`.

## Second-review rework (current; ready for independent review)

- Minimal host-only fix: after the initial document's `didFinish`, clear its injection ownership and call existing `refreshUserScript()` to remove the initial-route script from future document registrations. Native pending remains independent through login; no new mechanism or webpage/UI change.
- RED: the new real-WKWebView followup test on old source failed with normal-navigation target=home/opened=0, native pending=nil. `evidence/round3-red.log`.
- GREEN: same host/WKWebView completes C-test, navigates normally to NEXT, then reloads an ordinary URL carrying NEXT: both show NEXT/opened=1, native route calls=0, pending=nil, one required document per operation. `evidence/round3-followup.log`, `evidence/rework-sim-followup.json`.
- Reload setup deliberately restores ordinary card parameters via history.replaceState before reload: actual frontend `cbDlRead` (8427–8430) strips consumed parameters itself. Reloading its already-stripped URL naturally shows home; the first overstrong test assertion caught that existing frontend behavior (`round3-simulator.log`), not a second product defect. No frontend changes were made.
- Current real simulator cold 0/46000/120000 cases: documents=1, route calls=1, opened=1, C-test, pending cleared. Core seven cases passed; hot/loading/temporary missing/duplicate/latest-wins/login-wait add 0 documents. `evidence/round3-simulator.log` and `evidence/rework-sim-{0,46000,120000,core}.json`. Login/time/data are synthetic; WKWebView and host are real. Foreground/background/offline retain previous evidence only.
- Current Debug/Release builds, Swift ten routing branches plus pending suite, actual frontend/native JS four cases and diff check passed. Logs: `evidence/round3-{build-debug,build-release,branches,cold-js}.log`. Generic npm gate was not rerun; prior missing backend dependencies remain an unpassed whole-repository gate.
- Reproduce: Debug build as below; `python3 ios/tests/T112/build_probe.py`; `python3 ios/tests/T112/run_rework.py` runs only the authorized 0/46/120s, core and followup checks. Optional mode `followup` runs just the new contrast. Uses port 0 and stops exact own PIDs. All this round's own fixture/probe processes were stopped and ps verified absent. 102E7447… remains inherited Booted and is released; no other simulator touched.
- Platform source read: https://developer.apple.com/documentation/webkit/wkusercontentcontroller/removealluserscripts() . Shared watch-notifications-live-activity already records the verified user-script lifetime pitfall; no personal memory written.
- No merge, archive, upload, identity/signing changes, Owner account, APNs verification or new UI screenshots. Prior visually checked comparison remains applicable. Reviewer scope is the second-review fix and above regressions per ops correction.

## First-review rework (historical)

- Fixed false initial-URL acknowledgement. Native document-start injection strips only the collaboration consumer's `collab/card/ticket` parameters when a native initial notification is pending. The HTTP request still carries the full target once; native retains ownership through login, then calls NWEB_PUSH_ROUTE. The webpage source is unchanged. No initial-URL shortcut remains.
- `node ios/tests/T112/cold_login.js`: actual frontend cbDlRead/cbDlTry/NWEB_PUSH_ROUTE plus actual native JS; initial logged-in and login at 0/46000/120000ms each route once, open once, show C-test. Recorded RED on old shortcut (routeCalls=0), then GREEN. Synthetic clock and mocked board readiness, not a real account or simulator run.
- Current rework Debug and Release builds succeeded; actual Swift branch/pending suite passed; isolated simulator probe rebuilt successfully. Logs: evidence/cold-login-{red,green}.log, branches-rework.log, build-rework-{debug,release}.log, probe-build-rework.log. Existing build warnings are retained, not hidden.
- Ops explicitly authorized reuse of existing simulator 102E7447…; `python3 ios/tests/T112/run_rework.py` actually ran three new real WKWebView cases on the unchanged host: logged-in cold start and synthetic-clock login after 46000/120000ms. Each fresh fixture/server reported documents=1, route calls=1, opened=1, C-test visible, native pending cleared. Actual JSON: evidence/rework-sim-{0,46000,120000}.json. fixture.py extracts the actual frontend functions at runtime; board dependencies, login and clock are synthetic, not a production account. The regular fixture now mirrors collaboration-parameter ownership instead of treating any query as an automatic cold route.
- Current-source necessary real simulator regression also passed: hot, loading, temporary missing router, duplicate, latest-wins and login wait all added 0 documents and showed the target once (evidence/rework-sim-core.json). Foreground/background and UI retry were verified only in the previous full matrix below, not rerun this round; this rework leaves their hot routing path and UI unchanged. Additional splash counts remain synthetic document-derived, not production frame sampling.
- All four own fixture/probe pairs were stopped by exact PID and read back absent. Device stayed Booted as inherited and was released to ops; no boot/reset/pairing/shutdown or other device operations. Product Debug/Release and separate Probe builds succeeded; direct `npm run test` still failed with missing @hono/node-server, hono and web-push (91 passed,18 failed). No backend dependency changes.
- Injection API reference: https://developer.apple.com/documentation/webkit/wkuserscriptinjectiontime/atdocumentstart ; collaboration parsing and timeout source: frontend/nweb.tpl.html:8427–8451.

## Verified before review rework (prior product sources)

- Debug and Release simulator builds: BUILD SUCCEEDED. `evidence/build-debug.log`, `evidence/build-release.log`.
- `python3 ios/tests/T112/branches.py`: 10 routing branch cases plus actual pending/identity method suite passed. This uses recording boundaries, not WebKit/APNs. `evidence/branches.log`.
- Real iPhone 17 Pro WKWebView + unchanged host controller, separate `life.digitaq.t112.probe` test App, synthetic data, no account: cold total document requests 1; hot/loading/foreground-background/temporary missing router/repeated response all added 0 documents, visible fixture target exactly once. Also last-wins, login waiting, persistent missing router + actual UI retry tap, and termination delegate callback passed. See `evidence/matrix-results.json`, `evidence/matrix-success.json`, `evidence/fixture-isolated-final.log`.
- Supplemental real simulator run: offline page kept target without routing, existing offline-banner tap built one online target document; about:blank did not receive routing JS, readiness restoration built one target document. `evidence/extra-results.json`, `evidence/extra-success.json`, `evidence/fixture-extra.log`.
- Existing device-driver XCUITest actually tapped Restore Route and the native retry button, pressed Home, and handled the system Open confirmation. UI step receipts under `evidence/ui-retry/`, `evidence/ui-background/`, `evidence/ui-offline/`. Background callback state was inactive, same App process; this was a deep-link hook, not an APNs/system-notification click.

The fixture has exactly one initial splash per document. `additionalDocumentSplash` is derived from counted additional documents, NOT video/frame sampling of the production webpage. No extra notification-induced document means no extra fixture document-start splash. Loading-case preexisting navigation is excluded. The termination test invokes the host delegate callback; it is not an induced OS WebContent kill. No claim of production webpage draft preservation (separate scope).

## Visual evidence / final self-check

- `evidence/retry-comparison.png`: actual existing offline banner (left) vs new notification retry banner (right), same model/fixture; no UI repainting, only screenshot scaling and labels.
- `evidence/targets-after-tap.png`: actual UI screenshots after retry and offline recovery.
- After recovery of model fault `t_3324b64c`, both existing comparison images were inspected successfully with vision_analyze. Orange capsule shape/color and bottom-center placement follow the existing banner; both labels are fully visible, without overlap, clipping, offscreen controls or obstructed content. New retry capsule is taller than the reference: setupPushRetry copies offlineBanner.configuration but enforces the design specification's minimum 44-point touch target. This is style reuse, not pixel-identical geometry; the larger height also moves its center upward. No product source changed during this resumed check.
- Target screenshots visibly show `manual-retry` and `offline-target`, with consistent unobstructed layout. These are synthetic simulator pages, not production screenshots or APNs delivery proof. Final visual self-check is complete; independent review remains required.
- On resumption, actual Swift routing/pending tests were rerun and passed; git diff --check passed. Prior Debug/Release build receipts remain unchanged. Generic repository `hermes verify --phase test --json` / npm test did NOT pass: backend @hono/node-server is missing; see evidence/npm-test-verification.log. No dependency installation or backend changes were made for this native-only task.

## Replay (only if reviewer needs a fresh functional run)

1. Debug build: `xcodebuild -project ios/DigitaqDev.xcodeproj -scheme DigitaqDev -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath build build`.
2. `python3 ios/tests/T112/build_probe.py`. Probe compiles unmodified host sources and links the built shared package. Product identifiers/team/signing/entitlements/topics remain unchanged; only the separate test App is installed.
3. Start `python3 -u ios/tests/T112/fixture.py 0`. Port 0 atomically selects an independent port; first JSON line reports it. **Never use 18762: it belongs to the shared demo.** Save server PID and verify `/metrics` returns documents:0.
4. Install probe on the single authorized test simulator, launch `life.digitaq.t112.probe -NWEBDevOrigin http://127.0.0.1:<reported-port> -NWEBAppBound 0 -AppleLanguages '(en)'`; save returned PID. Its data-container path changes on reinstall. Do not use host absolute paths with simctl --stdout/--stderr.
5. Wait for fresh `Documents/retry-ready.json`, then actually tap web Restore Route and native Notification Not Opened · Retry Open with the existing device-driver. Screenshot before and after; target stays visible 6 seconds.
6. **Wait for fresh background-ready.json before opening the deep link** (earlier attempts sent it too early and were invalid). Press Home, then `simctl openurl <UDID> t112probe://open`. If the system asks Open in T112 Probe, tap Open on SpringBoard; do not assume it always asks. Follow the probe, not fixed sleeps.
7. At offline-ready.json, capture the existing offline banner as reference and tap it. Only fresh success.json means the run completed. `-T112ExtraOnly 1` runs cold + offline/untrusted supplementary cases without replaying the main matrix.
8. Stop exact own PIDs; do not operate another task's simulator or shared service. Keep raw receipts in evidence, not attachments to Owner.

## Sources

- https://developer.apple.com/documentation/webkit/wkwebview/isloading.md
- https://developer.apple.com/documentation/webkit/wknavigationdelegate/webview(_:didfinish:).md
- https://developer.apple.com/documentation/webkit/wknavigationdelegate/webviewwebcontentprocessdidterminate(_:).md
- https://developer.apple.com/documentation/usernotifications/unnotificationrequest/identifier.md
- Notification date: local iPhoneSimulator27.2.sdk UserNotifications.framework/Headers/UNNotification.h:17–18 (displayed date, not a unique event ID).
- Current Developer frontend/nweb.tpl.html:4812 meU and 8427–8451 URL/route contract; read-only, no frontend changes.

## Cleanup / handoff

Simulator 102E7447-5E86-4D9C-B686-E0E6D5158E68 released to PM; it was already booted before this card, so it was not shut down. 8B68… never used. All own fixture/probe PIDs stopped and read back absent, last 39682/40093. No containers, archive, upload, or merge. Evidence retained here for PM and pending visual check; rebuildable build directory/test bundle may be removed after final acceptance. Shared-library API changes are limited to this v10 consumer; downstream NWEB adoption is not performed.

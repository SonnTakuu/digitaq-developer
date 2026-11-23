# Digitaq Developer for iOS

A thin native shell around the web client: it opens your server in a web view, adds system chrome
(native controls, push registration) and carries an offline fallback copy of the web bundle.
Project: `DigitaqDev.xcodeproj` (scheme `DigitaqDev`). Settings live in `Config/*.xcconfig`.

## Point the app at your server

`Config/Host.xcconfig` holds an example host (`example.com`). Put your own values in
`Config/Local.xcconfig`, which is not committed (copy `Config/Local.xcconfig.example`):

```
DD_HOST = developer.example.com     // host only, no https://
DD_BUNDLE_ID = com.example.developer
DEVELOPMENT_TEAM = ABCDE12345
```

Local.xcconfig is included last, so it overrides the defaults. If you build from an exported
copy of the repository (`git archive`), copy your Local.xcconfig into the export's `ios/Config/`
first, because it is not part of git.

## Build

1. Build the web client from the repository root: `tools/build-web.sh` (writes `frontend/serve/`).
2. Open the project in Xcode, or run `xcodebuild -project ios/DigitaqDev.xcodeproj -scheme DigitaqDev ...`.

The build phase `scripts/copy-web.sh` copies the web bundle into the app as the offline fallback;
set `DD_WEB_SRC` to use a bundle from another directory. Without a bundle the app still works online.
Push needs your own Apple developer team, push entitlement and APNs key (see the `NWEB_APNS_*` options in the main README).

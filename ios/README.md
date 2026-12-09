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

## Extensions

The app embeds two extensions; their bundle IDs are the app's plus a suffix (`Config/Extension.xcconfig`):

- `DigitaqDevNotify` (`<bundle id>.notify`), a notification service extension: a card notification carries
  its answer buttons, and the extension registers them as a notification category, so the card can be answered
  from the lock screen or a paired Apple Watch. The app sends the answer (or a typed / dictated reply) in the
  background with the web view's login and posts a notice if it fails.
- `DigitaqDevWidgets` (`<bundle id>.widgets`), the board progress Live Activity (running / waiting for you /
  latest ticket), with a compact layout for the Apple Watch Smart Stack. The server updates it with APNs
  `liveactivity` pushes on the app's topic and starts a fresh one before the eight-hour limit.

## Apple Watch app

`DigitaqDevWatch` (`<bundle id>.watchkitapp`, settings in `Config/Watch.xcconfig`) is installed with the iPhone app
(a dependent companion app). It shows how many tickets are running and waiting for you, lists the cards waiting
for you with their answer buttons, and records voice messages for the PM chat ("Tell the PM", and sending a card
back with its "no" button); the original audio is uploaded and transcribed by the server, and a recording made offline
waits on the watch until it can be sent. Its widget extension
`DigitaqDevWatchWidgets` (`<bundle id>.watchkitapp.widgets`) puts "N waiting for you" on the watch face and in the
Smart Stack. The iPhone app hands the web view's login to the watch over Watch Connectivity (`DigitaqDev/WatchLink.swift`);
the watch keeps it in its keychain (a group shared with the widget) and then talks to the server directly
(`GET /api/collab/watch`, plus the existing card reply and chat endpoints).

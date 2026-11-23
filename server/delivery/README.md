# Delivery host contract

The delivery package owns the original `nweb_push_sub` and
`nweb_push_apns` tables. The host chooses a migration number and passes
`deliveryMigration(version)` to its migration runner; request handling never
creates tables.

```js
const push = createPush({ db, config, settings, log });
app.route('/api/push', deliveryRoutes({
  push,
  config,
  requireViewer: (c) => c.get('viewer'),
}));
```

`requireViewer` returns either an account object with `id`/`userId` or the
numeric account ID. The mounted routes retain the source paths and response
shapes: `/subscribe`, `/unsubscribe`, `/apns/subscribe`,
`/apns/unsubscribe`, `/devices`, `/devices/:id`, and `/test`.

The host supplies `settings.getAll(accountId)`. Its `lang` is stored on
registration; a `push.<kind>` value of `false` mutes that notification kind.
`sendTest` ignores that preference, as in the source service.

For offline tests, set the normalized runtime flags `config.push.mock` and
`config.apns.mock`. `createPush` then selects the in-process Web Push and APNs
replacements, and `push.mockEvidence()` returns payload/status evidence with
endpoints, tokens, and VAPID material removed. The STT replacement is
`createStt({ stt: { mock: true } })`, or an explicit `createSttStub`.

The real STT bridge sends an OpenAI-compatible multipart request to
`{NWEB_STT_URL}/audio/transcriptions` with `file`, `model`, and
`response_format=verbose_json`; it returns `{ text, lang, durationSec, ... }`.
The real APNs bridge keeps one HTTP/2 session per environment and signs a
short-lived provider JWT. Tests inject the transport and never contact a
provider.


# nweb-pm compatibility client

This directory contains the standard-library-only `nweb-pm` command and its
HTTP fixture tests. The client targets the PM API under
`/api/collab/pm` and keeps the original command names, request shapes,
exit codes, retry rules, and inbox listener behavior.

Card text conventions (what to put in backticks, how links render) and upload cards (`card issue --mode upload --accept .p8 --max-files N --secret`; secret files are deleted on `inbox ack`): see `docs/CARDS.md`.

Run the isolated fixture suite from the project root:

```sh
python3 -m unittest discover -s tools/nweb-pm/tests
```

The suite contains the original 89 cases and two coordinator listener cases.
Run the full-service contract against a fresh, disposable application with
`python3 tools/nweb-pm/tests/http_contract.py --service`.

Run the real HTTP contract harness (it starts the production board module on
an in-memory database and a temporary loopback port):

```sh
python3 tools/nweb-pm/tests/http_contract.py
```

For the complete application host, including real account setup and chat
storage, run the same 98 checks with:

```sh
python3 tools/nweb-pm/tests/http_contract.py --service
```

Both harness modes currently pass 98 checks, including every command family,
all six card reply modes, readbacks, attachment upload, inbox take/release/
reopen/ack, and import/export round-trip. It uses only a dynamic synthetic
token and disposable data.

The tests create a loopback fixture and a synthetic token in a temporary
directory. They do not read a user configuration or credential. To point the
command at a separately started disposable service, set
`NWEB_PM_TEST_URL` and `NWEB_PM_TEST_TOKEN_FILE` to synthetic test values and
run:

```sh
python3 tools/nweb-pm/compat_smoke.py
```

The service probe checks `me`, `board`, wrapped `channel list`, an empty
`inbox wait --timeout`, and an empty `inbox take`. It only prints command names,
exit codes, and shape checks; it never prints the token or URL.

The complete service must mount the PM routes at `/api/collab/pm` and accept the
synthetic PM credential from the test token file. The probe intentionally does
not contact a deployed or existing service. The PM route must be registered
before the broader Owner `/api/collab` route because prefix matching otherwise
lets Owner authentication catch the PM path.

The listener contract used by coordinator-style consumers is covered by the
`inbox wait --take`, `inbox take`, `inbox ack`, `card show`, and superseded
listener tests. `inbox wait` returns JSON only on success, uses exit 3 for an
empty timeout, exit 6 when another listener takes over, and exit 130 when
interrupted.

The files under `tests/` with the old fake backend are intentionally retained
for deterministic network faults, retries, malformed responses, and listener
supersession. They complement the real HTTP harness rather than standing in
for it.

## PM activity (2026-11-22)

What the PM is doing on one inbox item, shown in the Owner's PM chat only
(never a chat message, never a push, never unread):

```sh
nweb-pm typing on <seq> [--ttl 90]      # dots; expire unless renewed (5-180 s)
nweb-pm typing off <seq>
nweb-pm progress add <seq> --text "我先查……" --op <key>
nweb-pm step add <seq> --id <call id> --label "运行检查" --tool terminal \
        --command-file cmd.txt --output-file out.txt --state done --op <key>
nweb-pm progress end <seq> --state completed|failed --op <key>
nweb-pm progress show <seq>
```

`step add` with the same `--id` updates that step (started -> done). Command and
output are stored verbatim and shown only to the signed-in Owner. The PM's
`say --reply-to <seq>` clears the dots and marks the item answered. The
collaboration-board intake bridge drives these from the Hermes run events.

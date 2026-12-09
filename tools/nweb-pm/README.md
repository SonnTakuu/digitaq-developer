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

For the complete application host, including real account setup, chat
storage and ticket release actions, run:

```sh
python3 tools/nweb-pm/tests/http_contract.py --service
```

Both harness modes cover the existing command families,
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

## PM 建单：记录已核实的来源

先读 `nweb-pm inbox show 131` 确认上下文。同一条确系本人在看板发来的收件，用收件号建单，不需要复制原话：

```sh
# T-379：ticket new 必须二选一 --release X.Y.Z（随哪一版）或 --later "等什么"，下面各例省略了这一项
nweb-pm ticket new --project nweb --title '照片编辑' --from-inbox 131 --ask '照片可编辑' --op inbox-131-ticket
nweb-pm ticket new --project nweb --title '照片编辑' --source owner --said '核实过的本人原话' --ask '照片可编辑'
nweb-pm ticket new --project nweb --title '团队自查' --source internal --got '团队发现的现象'
```

已建工单来源记成「不明」、事后找到他本人的收件时补核：`nweb-pm ticket set T-196 --from-inbox 529`。后端只在这条收件是他本人未撤回的原话、且处理结果指向这张工单（或它的某张卡）时把来源记为本人，原话取自该收件；否则 400 拒绝，来源不变。之后放出卡和 `card revise` 才能过来源检查。上一张放出卡被他打回（held）时可以发新版本的放出卡，旧卡自动标为被新卡替代；还没答复的（pending）照旧拦。上线时先上看板，再给本机已定制的 CLI 打 `install-t196.patch`（先备份、`patch --dry-run` 通过再打）。

第二条仅用于没有看板收件号、PM 已核对是本人说的渠道。只给 `--said` 不证明来源；不清楚来源就不要按本人记录。建单后 `ticket show` 读回来源和原话，再按现行流程处理。该步骤不变更自动建单和收件确认规则。

上线交接：先上看板；再对已定制的本机 CLI 及其 `CL1-DELIVERY.md` 备份并核 `git apply --check`，应用 `install-t243.patch`，不要用仓库整份 CLI 覆盖安装版。PM 同批更新实际 `pm-brief` 技能的入口示例（`pm-brief-t243.patch`，在该技能目录核查和应用）。先在隔离实例按上面的三条命令读回，再启用正式入口；回退用这三份文件的备份，不改数据。

## Ticket release and workload

```sh
nweb-pm ticket release T-123 --set 0.14.0 --from 0.13.0
nweb-pm ticket release T-123 --set 0.14.0 --resolve done --note-file note.txt --suggest 0.15.0 --reason-file reason.txt
nweb-pm ticket workload T-123 --size m --text '约 1 小时' --done 2 --total 3 --stuck '等验收'
nweb-pm ticket set T-123 --goal '素材库与原型设计器' --app-build
nweb-pm ticket set T-123 --no-goal --no-app-build
nweb-pm ticket show T-123
nweb-pm ticket new --project developer --type bug --title '…' --app Developer --screen '工单详情'
nweb-pm ticket set T-123 --app TYDD --screen '首页'    # --screen '' clears
```

`--app` (≤ 40 chars) and `--screen` (≤ 120, a route name or page title) say which
App and which screen a report is about, so a UI problem can first be judged as SDK
layer or one product's own layout (T-333). Both are optional; the board shows them as
one quiet line「App · 屏」under the title, nothing when empty. TestFlight feedback
tickets get `app` = the watched project's name automatically.

`--goal` groups tickets of one product under a name; the board adds one progress
row per goal. `--app-build` marks a ticket that ships an App build; a release
with any such ticket reads "web + App build", otherwise "web only". The ticket
also carries `progressMax`, the highest percentage it has reached (kept by the
server); the board marks rework when the live percentage is lower.

`--resolve done|refused` handles an existing pending request and requires a
note file. `--suggest` requires a reason file; it records a proposal, not an
automatic move. Only `--set` assigns the release.

## Video inbox attachments

`inbox file <seq> <n> --out original.mp4` keeps the authorized original bytes.
For a `video/*` response it also decodes six stills spaced across the clip using
local `ffprobe` and `ffmpeg` (required on the receiving machine). The JSON receipt
lists `frames[].path` and the requested sample time. Those JPEGs are for orientation, not evidence that a short event did or did not happen. The download streams to a private temporary file, checks Content-Length when supplied, then replaces `--out` only on completion. Allow disk space for the original and extracted frames.

For motion or brief changes, play the saved original locally and inspect a window around the relevant time. For example, starting at 2.5 seconds:

```sh
nweb-pm video frames ./original.mp4 --start 2.5 --count 24
```

This offline command needs no login and never downloads again. It returns up to 24 **consecutive source frames** (default 12), starting with the first frame at or after `--start`. Each `frames[]` entry pairs a full-resolution PNG `path` with its actual presentation timestamp `atSeconds` relative to clip start; spacing can vary. Near EOF the list may be shorter; no frames is an error. Open the PNGs in receipt order and cite the timestamps you inspected. Seek another window if necessary; do not infer unseen events from six thumbnails or the filename.
There is no media upload, remote decoder, or modification of the original.
Delete the private `video-frames-*` directory after reading it. If decoding fails,
the original is retained and the command exits nonzero with `video_frames_failed`.
PM and Supervisor inbox downloads use this same command; installing a candidate
CLI or changing a live inbox bridge remains a separate reviewed deployment.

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

When restating the Owner's request, use `nweb-pm say --text-file t.txt --restate`
or `nweb-pm sv say --kind reply --text-file t.txt --restate`. This sends
`"restate": true`; ordinary replies omit the field. Supervisor kinds `ask`,
`judgment` and `progress` do not accept `--restate`.

## Supervisor (T-095)

The Supervisor is a second conversation next to the PM (`conv = supervisor`). It speaks with **its own token**
(a board token labelled `supervisor`; the PM token is refused on these routes). Put it in a mode-600 file and point
`NWEB_PM_SV_TOKEN_FILE` (or `sv_token_file` in the config) at it; the default is `~/.config/nweb-pm/sv-token`. It is
never printed or logged. Text with Chinese goes through files (`--text-file`).

```sh
# kind = reply | ask | judgment | progress
nweb-pm sv say --kind reply --text-file t.txt [--reply-to <seq>] [--restate]
nweb-pm sv say --kind ask --text-file t.txt --link T-095            # "open card" button (C-/T- number)
nweb-pm sv say --kind judgment --text-file t.txt \
        --option keep=照旧严格 --option loosen=放宽一档 [--option …]   # 2-4 options, first = recommended, label <= 20 chars
        --topic review-strictness --ticket T-095 --bounce 2 [--ref C-012]
nweb-pm sv say --kind progress --text-file t.txt                     # never pushed
nweb-pm sv activity typing on|off <seq>                              # same shape as the PM's typing / progress / step
nweb-pm sv activity progress add|end|show <seq> …
nweb-pm sv activity step add <seq> …
nweb-pm sv judgments [--from ISO] [--to ISO]                         # judgments of a period with their answers (briefing)
nweb-pm inbox wait --take --conv supervisor                          # also list / take; uses the Supervisor token
```

Fewer than 2 or more than 4 options: rejected (422). Options are generated per judgment, never fixed; "I'll say one" is
not an option, the app always adds it. **Without `--conv` the inbox is the PM's only**, so a running PM bridge never takes
Supervisor items. The Owner's answers arrive as inbox items with `conv: supervisor`:
`kind: pick` (`pick: {msgId, ticket, topic, optionKey, optionLabel, excerpt}`) and `kind: say` (`say: {text, replyTo}`;
`replyTo` is the judgment's message id when he answers one).

Push (decided by the server): `ask` pushes; `reply` follows the PM reply rule; `progress` never; `judgment` only when
`--bounce` >= 3, plus one reminder if it is still unanswered after 12 hours (once, kept across restarts).

Server side: `POST /api/collab/sv/<msgId>/pick {optionKey}` (Owner session; one answer per judgment, the same key again
is a no-op, a different one is 409), `GET /api/collab/sv/judgments?from&to` (briefing reader), `supervisorConvUid` in the
`/api/collab` bootstrap, and `sv` (kind, options, answer …) on lines of the Supervisor in `/api/collab/lines`.

### 正式须知与重新处理

正常发卡会逐件立即提醒。修改已发卡需要本人重新处理，或看板消息、PM 对话是正式须知时，在 `card revise`、`msg post` 或 `say` 加 `--notice`（JSON：`notice: true`）。不按正文猜测；纯文案更正、内部自查不要加此标记。聊天原有静默优先。补发重用原 `opId`，不另建事项。

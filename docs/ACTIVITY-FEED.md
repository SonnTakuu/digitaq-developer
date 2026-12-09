# 动态（操作日志）与线的最新动态（T-096）

只读记录，不推送、不算未读。网页照这份接口取数。

## 1. 动态：`GET /api/collab/feed`（Owner 会话）；PM 令牌：`GET /api/collab/pm/feed`、`nweb-pm feed`

查询参数（都可选）：

| 参数 | 说明 |
|---|---|
| `project` | 项目号（如 `nweb`）；不存在 → 404 |
| `ticket` | 工单号（如 `T-096`）；含这张工单的卡片、消息、PM 回话；不存在 → 404 |
| `before` | 事件 `id`（整数）：只取比它更早的。翻页时填上一页返回的 `next` |
| `limit` | 1–100，默认 30 |

返回（时间倒序，只含最近 14 天；响应头 `cache-control: no-store`，没有 etag）：

```json
{ "items": [ { ... } ], "more": true, "next": 1234, "keepDays": 14 }
```

`more=false` 时 `next=null`。每条 `item`：

| 字段 | 说明 |
|---|---|
| `id` | 事件号，越大越新；翻页游标 |
| `at` | ISO 时间 |
| `who` / `whoName` | `owner`产品负责人 / `pm`PM / `dev`开发 / `ops`运维 / `system`系统 |
| `action` | 事件种类，见下表（网页可按它挑图标，文字直接用 `text`） |
| `text` | 做了什么的一句话（中文，已带工单号和标题） |
| `body` | 长文本或 `null`：产品负责人的回答原话、PM 回话、消息正文、步骤完成说明 |
| `ticket` / `ticketTitle` | 关联工单号、标题（没有为 `null`） |
| `card` | 关联卡片号（没有为 `null`） |
| `project` / `idea` / `message` | 关联项目号、灵感号、消息号（没有为 `null`） |
| `cardFull` | 卡片事件（发出、改版、作答、撤回）才有，否则 `null`：卡片**现在**的完整内容，同工单详情里的卡片对象——`todo`、`ifNot`、`see`（含 `text`、`report`、图片）、`try`、`reply`、`more`、`state`、`rev`，以及产品负责人的回答 `answer`（`ok`、`text`、`summary`、`picks`、`choice`、`files`、`at`、`applied.from/to`）、撤回原因 `withdrawReason`。改版前的旧版本不留 |

`action`：`ticket_created` `ticket_changed`（含改在等谁、改状态、改字段）`ticket_moved`（步骤变化；`system`＝同步程序走的格，发卡／发消息带来的推进文字里注明）`ticket_closed` `lane_changed`（线开工／交回待审／做完／卡住／返工；`who` 按线的负责人是开发／运维／PM，认不出的算系统）`lane_removed` `card_issued` `card_revised` `card_withdrawn` `answered`（产品负责人批复或打回；`cardFull.answer.ok` 为 `false` 即打回）`pm_say` `message_posted` `message_retracted` `idea_*` `project_changed` `reach_changed` 等。未识别的动作也会出现，`text` 为 `动作名 对象号`。

不显示：线的心跳（只变心跳时间的写入不再记事件）；旧版本留下的、没有细节的「改了工单」（多半是旧的线心跳）。

## 2. 线的最新动态：工单详情里每条线的 `activity`

`GET /api/collab/tickets/:id`（Owner）和 `GET /api/collab/pm/tickets/:id`（PM）的 `ticket.lanes[]` 每条多一个 `activity`（**只在详情里有**；看板和列表里没有，别在那儿找）：

```json
{ "at": "2026-11-22T19:10:05.000Z", "kind": "comment" | "status", "who": "开发", "text": "做完：…" }
```

新的在前，最多 30 条、14 天；`text` 最多 500 字；`who` 是评论人或这张卡的负责人（开发／运维／PM）。`status` 条目的 `text` 形如「开工」「交回待审：摘要」「做完：摘要」「卡住了：原因」「解除卡住」「要求返工：原因」。没有时是 `[]`。网页默认折叠、露最新几条、点开看全部 30 条即可；数据变了会随工单的版本号（etag）一起刷新。

写入（仅同步程序）：`PUT /api/collab/pm/tickets/:id/lanes/:laneId/activity`，`{opId, items:[{at,kind,who,text}]}`，整体替换；`nweb-pm ticket lane-activity T-001 L1 --json -`。像秘密的条目被丢弃（不是整次拒绝）；内容没变不加版本号、不写事件；线被移走或线号被另一张卡占用时一并删掉。

## 3. 写事件的补充

- `PUT /tickets/:id/lanes/:laneId` 之前每次（含只变心跳）都记 `ticket_changed`；现在有实质变化记 `lane_changed`（带 `laneId ref title assignee state prevState phase note`），只变心跳不记，移走线记 `lane_removed`。
- `POST /tickets/:id/step` 记 `ticket_moved`（带 `from to done via clearedSteps`）；发卡、发消息带来的自动推进也补记一条（`via: card|message`）。`via: "system"` 是新增的可选字段（`nweb-pm ticket step --system`），同步程序用它让日志显示成「系统」；`PATCH /tickets/:id` 也认 `via: "system"`（`nweb-pm ticket set --system`）。
- `ticket_changed` 带 `fields`（改了哪些字段）、`waitingOn`、`state`；卡片发出／改版带 `rev`；撤回带 `reason`；产品负责人作答事件带 `ok`。

方案执行线可写 `phase: "plan"`，它只表示编写工作，不是制作或 Owner 确认。看板和工单详情的 `planSubmitted` 只表示至少发过一张方案卡（包括后来撤回），不代表已通过。

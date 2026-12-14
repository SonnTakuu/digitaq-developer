# 模块约定 / Module contract

一个功能放在 `modules/<name>/`。看板是第一个实现。模块名用小写 ASCII，拷贝时保留目录名。宿主提供会话、数据库连接、附件根目录、推送、转写和页面外壳。模块通过宿主传入的服务访问它们。

A feature lives in one directory. Keep its name when copying it. The host supplies sessions, a database connection, file storage, push, transcription and the page shell. Use the services supplied at registration.

| 目录 / File | 职责 / Responsibility |
| --- | --- |
| `server/` | 路由、存储、模块专属表与可重复执行的迁移。Routes, storage, owned tables and repeatable migrations. |
| `web/` | ES 模块入口、每个界面一个目录、局部样式及中日英文字。ES entry point, one directory per screen, scoped styles and Chinese, Japanese and English copy. |
| `config.json` | 环境项、默认值、用途。Environment options, defaults and descriptions. |
| `tests/` | 通过公开路由和存储接口验证行为。Exercise the public HTTP and storage contracts. |

后端在 `config/modules.json` 加一行模块名，同一登记加载 `server/index.mjs` 导出的 `migrations`、`register(host)`，以及 `server/settings.mjs` 导出的 `configure(env)`。前端在 `web/modules.mjs`加一行入口。前端入口默认导出 `{id, label, mount(host, services)}`；mount 可返回清理函数。静态资源从 `/modules/<name>/web/` 提供。模块内部使用相对导入，跨模块只用宿主公开接口。页面切换要释放计时器、录音和事件订阅。

Register the directory name once in the backend manifest and the ES entry once in the browser registry. Keep imports relative inside the module. Release timers, recording and event subscriptions when leaving a screen.

移走时先撤两处登记，再拿走文件夹。原表和附件保留，插回同一版本即可接着读。迁移遇到旧数据须保留主键、关联和附件相对路径。在 NWEB 与本项目互拷，目标宿主须先实现相同的注册和服务接口。

To detach, remove both registrations and the directory. Preserve tables and files so reattaching resumes existing data. Migrations preserve IDs, relationships and attachment paths. A receiving host, including NWEB, must implement the same registration and service interfaces.

看板票据的排版字段沿用 `/api/collab/pm/tickets` 的创建／修改接口和 `/api/collab/tickets/:id` 的读接口。Owner 的按钮用 `POST /api/tickets/:id/release-request`（`{action:"urgent"|"defer"|"cancel"}`）和 `POST /api/tickets/:id/release-suggest/accept|undo`（无需正文）；返回 `{ticket, version}`，请求接口另回 `inboxSeq`。撤回待处理请求会清空 `releaseRequest`，不改 `release`。

卡片批注用聊天消息的 `collabRef: {kind:"card", id, intent:"annotation"}`；不改变卡状态或修订号。工单详情的 `annotations` 返回原消息与回执。PM 收到 `say.intent="annotation"`，不是作答；最终 `card_reply.reply.annotations` 按原发送顺序带 `{msgUid, inboxSeq}` 引用。用原 `say` 的 `/api/collab/pm/inbox/:seq/files/:n` 获取音频，转写也更新原条目，不复制附件。未指定该意图的卡片消息沿用原行为。

`GET /api/collab/board` 与看板启动接口的 `products` 每项含 `{id, name, prodVersion, stale}`。数据源是 `modules/board/product-versions.json` 中的 `/version.json`，服务启动时读取，之后每十分钟读取一次；取不到时保留上次有效的 `prodVersion`，从未读到则为 `null`，两种情况均标 `stale: true`。

列表与详情的工单共用只读 `verification`（`{version, at}` 或 `null`）。仅当正式环境回执和当前待验卡的版本能对上时才有值；执行线完成、排期、无可核版本的卡都不算。此字段由服务读时生成，不进备份。

T-511：卡片读取时派生 `waitsForOwner` 和 `noReply: {action, text}`；是否等待与卡是否仍可打开答复是两回事。看板的 `releaseOwners`（含增量响应）按工单号提供版本负责人座位；上线接线须将 `tools/clerk/工单归属表.json` 和 `handover/版本单/` 按这两个相对路径只读提供给服务，并设置 `NWEB_CLERK_ROOT`。无可读归属时显示对接人，不取执行线。派生字段不进备份。

同一组接口另有三项（T-122 补）：`goal`（≤40 字的目标名，几张工单归成一组，看板顶上单出一行进度；`null` 清掉）、`appBuild`（布尔，这张工单要不要出 App 包；一版里有一张为 `true` 就是「网页＋App 包」）由 PM 写；`progressMax`（0–100）只读，是这张工单到过的最高百分比，口径同看板（`modules/board/server/collab/progress.mjs`），每次工单变动时记下、只增不减，看板现算的比它低就标「返工中」。导出带 `progressMax`，导入原样恢复。

设计文档生成的页面（T-156 第三期，素材库《积木与模块接口约定》1.0）：模块旁的 `module.json` 只描述现有接口（`data` 的 `read`／`pick`／`shape`／`live`，`actions` 的 `call`／`fixed`／`once`／`touches`），不改行为；`board` 的全部路由都已登记（t_4d2f76f7）：样板页与例子用到的写了形状，其余标 `auto`（第一次被设计文档绑到时补形状）；外壳自己的接口在 `server/module.json`（模块名 `shell`）。目录索引与读取函数在 digitaq-core（`modules.json`、`src/modules/catalog.mjs`），写法见它的 `docs/模块绑定约定.md`。页面文档放 `design/pages/<页>.json`，App 骨架 `design/app.json`（`Tab` 的 `b.page` 进页面菜单）。构建前 `tools/design-build.mjs` 用 `server/design.mjs` 组出的 ctx（积木接口、模块目录、页面清单）跑 `AdvDoc.check`，有错就停，通过后连同模块目录内联成 `DQDESIGN`；页面由素材库 `web/render.js` 的 `DQRender.mount` 画、`web/modules.js` 调接口，本仓库只留宿主胶水（`dqrEnv`、`dqrPlace`）。打磨对话写入同一套校验：节点多了 `b`，`set` 可带 `in:"b"`，新错误码 `bad_prop`／`bad_event`／`no_data`／`no_action`／`bad_param`／`bad_ref`／`no_page`（带 `warn` 的只警告）；老文档里已有的错不拦，只拦这一步新出的。

Pages generated from design documents (T-156 phase 3): each module's `module.json` describes existing routes only. Page documents live in `design/pages/`, the app skeleton in `design/app.json`. `tools/design-build.mjs` checks them with the same `AdvDoc.check` context the server uses and stops the build on errors; the Kit renderer (`DQRender`, `DQModules`) draws them, and this repository keeps only the host glue.

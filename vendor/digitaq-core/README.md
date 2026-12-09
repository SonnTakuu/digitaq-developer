# digitaq-core

Sora、TYDD（底座 NWEB）、Digitaq Dev 三个 App 服务端共用的代码。每个 App 自己一个服务端、一个库、一个仓库；共用的部分放这里，各仓库固定版本引用。

## 现有模块（0.1.0）

- `memos`：与 Memos 0.26.2 表结构和行为兼容的笔记（动态）存储——memo、附件、评论、反应、引用、地点、@ 提醒收件箱、全文搜索、家人共编。来源是 NWEB 后端 `src/store`（0.6.42），代码原样搬来。
  - `ensureMemosSchema(db)`：空库建全部表；已有部分 Memos 表的库只补缺的表。
  - `createMemosStore({ db, dataDir })`：接好的整套存储。
- `notes`：笔记的统一接口，两种背后同一套调用：
  - `createLocalNotes({ store })`：本机 memos 库（单独部署时）。
  - `createRemoteNotes({ baseUrl, tokenFor })`：TYDD 的 memos 接口 `/api/posts`（与 TYDD 装在一起时）。
- `agent`（0.2.0，tg-parity）：App 接 Hermes 的「助手通道」——Hermes 的 NWEB 平台插件（TYDD 在用；Sora App 用它的第二份 soraapp）就是连这一套。
  - `agent/routes.mjs`：`agentRoutes(deps)` 出 `/api/agent/*` 子应用（长轮询收话、确认、取附件、发消息、改消息与按钮层、正在输入、已读、通知卡、处理过程、`PUT /commands`），
    宿主把自己的 Hono、bodyLimit、聊天服务（`chat.agentFor`、`chatModule.channelFor`）、令牌、文件与限速小工具传进来；`userCommandsRoute` 给登录用户读 / 命令清单。来源 NWEB `backend/src/routes/agent.mjs`。
  - `agent/commands.mjs`：/ 命令清单（插件报、App 输入框读；去掉 /start /topic /sethome，说明换中文），存取用宿主的键值表（`sqliteKv` + `KV_TABLE_SQL` 放进宿主迁移）。来源 Developer `collab/commands.mjs`。
- `collab`（0.4.0，编辑器第二期）：文书实时协作房间。Yjs（MIT）合并，协议兼容 y-websocket（0 同步、1 在线状态）另加 3 控制。
  - `createCollab({ store, body, onControl })`：`ticket({room,user,mode})` 发一次性门票（宿主查过登录与权限后发；`mode:'read'` 只看）、`handleUpgrade(req,socket,head)` 接 `/api/collab/ws?t=`、
    `suggest(room, items)` 往房间放署名建议（Sora）、`presence(room, user|null)` Sora 以在线协作者出现、`external(room, md)` 房间开着时别处改了正文、`info(room)`。
  - 正文仍是 Markdown：合并数据存 `collab_rooms`（`COLLAB_TABLE_SQL` 放进宿主迁移，`sqliteCollabStore(db)`），`meta.md` 记最后写回的正文；载入时与正文不一致就作废重播种（换 epoch）。写回由服务端指定的「写手」客户端做。
  - 依赖 `yjs` `y-protocols` `lib0` `ws`（宿主自己装，版本见 peerDependencies）。与 TYDD 同装时房间开在存这篇的服务端，前端拿那边的门票直连。
- `modules`（模块目录，积木与模块接口约定 1.0 第二节）：各 App 每个模块对外的数据与动作。正本是各模块旁的 `module.json`，`modules.json`（仓库根）是索引；
  `src/modules/catalog.mjs` 的 `openCatalog()` → `describe(模块)`、`resolve(条目名)`、`forApp(App)`，纯读文件。命令行 `node src/modules/catalog.mjs board`。
  写法、命名、绑定和完整例子见 `docs/模块绑定约定.md`。
- `errors`（`AppError`）、`db`（`writeTx`）。宿主的错误处理要认这里的 `AppError`（宿主的 errors 模块直接转出它）。

## 怎么引用

各仓库把某个发布标签原样放进 `vendor/digitaq-core/`（`bin/vendor.sh <宿主目录> v0.1.0`，会写 `VENDOR.json` 记版本与提交号；`bin/vendor.sh --check <宿主目录>` 核对一字不差），在宿主 `package.json` 里：

```json
"imports": { "#digitaq-core/*": "./vendor/digitaq-core/src/*" }
```

代码里 `import { createMemosStore } from '#digitaq-core/memos/index.mjs'`。依赖 `markdown-it`（宿主自己装，版本 15.0.3）。以后发到 npm 时只改这一行映射。

## 宿主契约（模块的 `register(host)`）

Developer、Sora 的可插拔模块（`modules/<名>/server/index.mjs`）导出 `id`、`migrations`、`register(host)`，宿主按 `config/modules.json` 加载（`server/index.mjs`）。`host` 里有这些（照 Developer `server/index.mjs` 现有的写）：

| 字段 | 是什么 |
|---|---|
| `app` | 宿主的 Hono 应用；模块在上面挂自己的路由 |
| `db` | SQLite 连接（`node:sqlite`），模块的表由 `migrations` 建 |
| `config` | 运行配置（环境项＋实例设置，活对象） |
| `store` | 宿主存储：用户、实例设置、附件等 |
| `settings` | 每个用户的设置（语言等） |
| `sessions` | 登录会话：`current(c)`、`start(c, uid, role)`、`end(c)` |
| `push` | 推送（网页推送与 APNs） |
| `now` | 取当前时间的函数（测试可替换） |
| `workAccess` | `allowed(userId)`：看板类功能谁能用 |
| `requireViewer` | `(c) => viewer`，没登录抛 401 |
| `chat`、`chatStore`、`hub` 等 | 聊天模块交出的服务；`hub.publish(userIds, 事件名, 数据)` 是实时事件，`module.json` 的 `live` 写的就是这里的事件名 |

`modules.json` 的 `host` 列的是这些服务的统称（`host.session`、`host.hub`…），`module.json` 的 `needs` 用它们声明依赖。digitaq-core 自己的模块现在是工厂函数加路由函数（如 `agentRoutes(deps)`），由宿主自己挂；哪天要被设计文档直接用到，再照这个入口包一层 `register(host)`（约定 2.4）。

### calendar 要的依赖（0.9.0）

`calendar`（`src/calendar/`，统一入口 `index.mjs`）从 Sora `modules/sora/server/` 原样搬来（日历实体、重复规则、提醒、附件、邀请、忙闲、订阅、节假日）。`needs`：`host.db`、`host.session`（requireLogin 用）、`host.store`（附件存储 `attachments`、用户 `users`）、`host.now`、`host.log`，另有两样由宿主传入：

- `host.events`：宿主的日程存储，即 `store` 上的 `listEvents／getEvent／createEvent／updateEvent／deleteEvent`（Sora 里是 store.mjs 的那一组；`installEventExt` 包在外面）。
- `host.family`：家人关系，即 `sharing.isMember／members`（Sora 里的 sharing）。

迁移对象 `CALENDAR_MIGRATION`(1050)／`SUBSCRIBE_MIGRATION`(1111)／`HOLIDAYS_MIGRATION`(1112)／`INVITES_MIGRATION`(1113) 原样导出，由宿主排进自己的迁移列表。

### chat 与 push 要的依赖（0.10.0）

`push`（`src/push/`）和 `chat`（`src/chat/`），统一入口各自的 `index.mjs`，从 Sora／Developer `server/` 搬来（Sora 版为准，chat 的 store、service 取两边并集）。路径不变：宿主把 `deliveryRoutes` 挂到 `/api/push`，把 `chatRoutes`（看板版另挂 `boardChatRoutes`）挂到 `/api/chat`。

- `push` 的 `needs`：`host.db`、`host.config`、`host.settings`、`host.now`、`host.log`；产出 `host.push`、`host.stt`。迁移用 `deliveryMigration(n)`，迁移号由宿主定。
- `chat` 的 `needs`：`host.db`、`host.config`、`host.store`、`host.settings`、`host.push`、`host.now`、`host.log`，另需 core `agent`；`createChatModule(deps)` 返回 `chat、chatStore、hub、chatBridges、agentChannel、extraBots、channelFor、closeAll、reconfigure`，产出 `host.hub`。迁移列表 `CHAT_MIGRATIONS` 原样导出，版本号照 Sora／Developer 现有的，由宿主排进自己的迁移。
- `chat` 的头像缩略（`imaging`）、`web-push`、`sharp` 都是可选依赖，缺了走降级路径。
- 两个模块的 `modules.json` 登记先空 apps；Sora、Developer 换用（X1-S2）后再填。

### app-base 与 glasses 要的依赖（0.6.0）

`app-base`（`src/app-base/`，统一入口 `index.mjs`）和 `glasses`（`src/glasses/glasses.mjs`）是从 Sora／Developer `server/` 原样搬来的，宿主照原来的写法把依赖传进去：

| 入口 | 要的 deps（字段同上表） |
|---|---|
| `createSessions({ db, cookieSecure, trustProxy, createSessionStore, publicSessionId })` | 会话存取由宿主注入：`createSessionStore`、`publicSessionId` 取自 `sessions-store.mjs` |
| `mountAccounts(app, deps)` | `store`、`sessions`、`settings`、`config`、`now`、`push`，可选 `sso`；挂 `/api/setup`、`/api/auth`、`/api/admin`、`/api/settings` |
| `prepareInstance(db, config, { now, loadRuntime, … })` → `.mount(app, { requireLoginMiddleware, requireAdminMiddleware })` | `loadRuntime` 由宿主传入（原文是直接引用）；挂 `/api/admin/instance/*` |
| `attachmentRoutes({ store, requireViewer })` | `store.attachments`（`createAttachments`）；宿主挂到 `/api/attachments` |
| `createOutbound(…)`、`createNetGuard(…)` | 出站地址守卫，NWEB 版写法 |
| `glassesRoutes({ sessions, config, now, product })` | `product` 可选，默认 `Sora`；宿主挂到 `/api/glasses` |

npm 依赖：`hono`、`bcryptjs`（3.x），由宿主装。表名、表结构、接口路径与原文一致；模块目录里的描述见 `src/app-base/module.json`、`src/glasses/module.json`。

0.8.0：`createUsers`（app-base）与 `createMemoUsers`（memos）首次调用会建一张空表 `nweb_isolated_user`（隔离账号，`CREATE TABLE IF NOT EXISTS`），宿主无需另建。

### media-source 要的宿主依赖（0.7.0）

`media-source`（`src/media-source/`，统一入口 `index.mjs`）是从 NWEB `src/media/` 原样搬来的照片视频来源适配器与播放代理，不带路由、不读全局配置、没有表。宿主要给的（`host.media`）：

| 入口 | 要的 deps |
|---|---|
| `createEmbySource({ baseUrl, guard, fetchImpl, defaultDeviceId, limiter, streamLimiter, imageLimiter, retryDelaysMs, sleep })` | `guard` 取自 `app-base/net-guard` 的 `createNetGuard` |
| `createImmichSource({ baseUrl, guard, fetchImpl, limiter, streamLimiter, log })`、`createImmichHls({ stream, json, boundedText })` | 同上 |
| `createPlayback({ media, log })` | `media` 是宿主的媒体服务对象，要有 `call(…)`、`browseCache.wrap／delete`、`hlsSessions.begin／note／end／alive`、`streamSlot`；`log` 即 `host.log` |

凭据 `{ userId, token, deviceId }` 由宿主解密后传入，适配器不存不打印。描述见 `src/media-source/module.json`；对外接口是宿主（NWEB）的路由。

### ideas 灵感池（0.11.0，T-275）

`ideas`（`src/ideas/`，入口 `index.mjs`）：灵感按宇点令牌账号（TYDD 的 `sub`）存一份，Sora 和 Developer 看到同一份。宿主＝Sora，Developer 不另存。底子是 Sora 原 `modules/sora/server/ideas.mjs`（录音转文字、助手起标题沿用原做法）。

- 宿主：`createIdeas({ db, dataDir, ask, stt, log, now })`；`ideasRoutes({ ideas, auth: ideasAuth({ verifyAccessToken, sessionSub }) })` 挂 `/api/ideas/v1`；迁移 `ideasMigration(n)`（表 `dq_idea`），迁移号由宿主定。
- 远程：`createIdeasClient({ baseUrl, tokenFor })`，方法与服务同名（第一个参数换成本地用户 id，全 async）。
- 迁移脚本（只写不跑）：`node src/ideas/migrate.mjs --target … --data-dir … --sora … --sora-user … --sora-audio … --dev … --backup-dir …`，先备份再迁、迁后打印条数。
- 签名、状态流转、鉴权、字段对照全文见 `kit-staging/handover/T-275-灵感共用/接口约定.md`。

## 测试

```sh
npm install && npm test
```

## 许可

Apache-2.0（见 LICENSE、NOTICE）。`src/memos/memos-0.26.2-LATEST.sql` 来自 Memos v0.26.2，MIT（LICENSES/memos-MIT.txt）。

## 登录打通与跨 App 接口（login-hub）

TYDD（底座 NWEB）当「家庭中心」，Sora、Digitaq Dev 用「用 TYDD 登录」（标准 OpenID Connect）。单独部署时各用自己的账号；这些模块不配就不出现。

- `oidc/provider.mjs`＋`oidc/provider-routes.mjs`（给 TYDD）：发现文档、授权（登录页、第三方的确认页，样式取 NWEB 登录页／素材库 ui.login-form）、令牌（授权码＋PKCE S256 必须、RS256 的 id_token 与访问令牌、刷新令牌轮换，旧刷新令牌重用即整串作废）、userinfo、JWKS、撤销、登出（`everywhere=1` 作废这个人在所有应用的授权）。表 `OIDC_TABLE_SQL`（dq_oidc_*）。客户端用 `upsertClient` 登记（全家桶按环境变量自动登记）；`firstParty` 的（同一家的 App）不弹确认页。宿主给会话三件事：`current`、`login`、`logout`。
- `oidc/client.mjs`＋`oidc/client-routes.mjs`（给 Sora、Dev）：`createOidcClient`（发现、start／callback、refresh、revoke、logoutUrl、资源方验 TYDD 访问令牌 `verifyAccessToken`）；`createOidcLinks`（表 dq_oidc_link：TYDD 身份↔本地用户、每人一份加密令牌，`accessToken(userId)` 快过期自动刷新）；`clientRoutes` 出 `/api/auth/sso/tydd/start`、`/callback`、`/tydd/bind`、`/tydd/status`、`DELETE /bindings/tydd`，正好对上 NWEB 前端已有的单点登录按钮（`/api/config` 的 `auth.idps` 里放 `{id:'tydd'}` 就出现）。
- `connect`（第一批 v1，详见文件头注释）：TYDD 出 `/api/connect/v1/family`、`/api/connect/v1/calendar`（家族日历＋家人可见／只显示有安排；表 dq_family_event）；Dev 出 `/api/connect/v1/my-due`；笔记／动态沿用 TYDD 的 `/api/posts`（与 notes 的 `createRemoteNotes` 同一条路，令牌换成 `links.accessToken`）。`createConnectClient` 是读的一方。
- 范围：`openid profile offline_access notes:read notes:write family:read calendar:read tickets:read`。TYDD 自己的接口把 notes:* 映射成它的令牌范围（`mapScopes`：posts:read／posts:write）。

### 登出

各 App 的「退出」只结束自己的会话；要「全部退出」走 TYDD 的 `/oauth/logout?everywhere=1`：TYDD 会话结束，且所有应用的刷新令牌作废（各 App 的跨 App 读取随即失效、下次要重新用 TYDD 登录；各 App 已开着的会话按各自期限到期）。后台频道登出（back-channel logout）以后再加。

### 手机上同一开发者的 App 共享登录（原生实现交 sora-ios 线）

- 三个 iOS App 用同一个 Team ID，开同一个钥匙串访问组（Keychain Sharing：`$(AppIdentifierPrefix)life.digitaq.shared`，各 App 的 entitlements 里 `keychain-access-groups` 都列它）。
- 登录：App 用 `ASWebAuthenticationSession` 打开 TYDD 的 `/oauth/authorize`（公开客户端：`upsertClient({ clientId:'sora-ios', redirectUris:['life.digitaq.sora:/oauth/callback'] })`，没有密钥、只靠 PKCE），回来拿到令牌。
- 共享：把 TYDD 的刷新令牌与 `sub`、issuer 存进共享组里的一条（`kSecAttrService = "TYDD"`, `kSecAttrAccount = <issuer>`，`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`，不同步 iCloud）。第二个 App 启动时先读这一条：有就直接用刷新令牌换自己的令牌——这要求 TYDD 允许「同一家的公开客户端之间换发」；在那之前，第二个 App 用 `ASWebAuthenticationSession`（共享 Safari 的 TYDD Cookie，`prefersEphemeralWebBrowserSession = false`）＋`prompt=none` 静默登录，用户看不到页面。
- 接口（原生侧要实现的）：`TyddAuth.current() -> (issuer, sub)?`、`TyddAuth.signIn(prompt: .none|.login)`、`TyddAuth.signOut(everywhere:)`、`TyddAuth.accessToken() async -> String?`（自动刷新）。退出全部时清掉共享条目。

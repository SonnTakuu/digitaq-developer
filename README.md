# Digitaq Developer

独立部署的开发协作看板。Owner 可以在浏览器里看工单、审卡、跟踪进度、收发消息和附件；项目经理或自动化程序可以通过同一服务的 PM 接口工作。页面支持中文、日本語和 English。

A self-hosted collaboration board for tickets, decision cards, discussion, attachments and a leased PM inbox. The browser, command-line client and coordinator use the same service. It includes account sign-in, Web Push, APNs and an optional speech-to-text proxy.

## 本机启动 / Run locally

需要 Docker Compose 2.24 或更新版本。首次构建需要 Node 基础镜像和锁文件列出的 npm 包；离线环境须先备好相同依赖或已构建的项目镜像。

Use Docker Compose 2.24 or newer. For an offline deployment, preload the built project image or stage the base image and locked dependencies before building.

```sh
cp .env.example .env
docker compose up -d
docker compose exec developer npm run check-config
```

浏览器打开 http://127.0.0.1:18746，按页面提示创建第一个管理员。持久卷保存数据库和附件，目录下的 `brand/` 提供品牌名和图标。停止服务用 `docker compose down`。每个实例用独立部署目录和端口，Compose 会按项目隔离数据卷。

Open http://127.0.0.1:18746 and create the first administrator. The volume holds SQLite and attachment files. Edit the mounted `brand/` to customize the name and icon. Use a distinct deployment directory and port for each instance.

**公开前必读 / Before exposing the service**

- 对外开放前先完成首次初始化（创建管理员）：在创建之前，谁先打开页面，谁就成为管理员。
- 正式上线必须使用 https 地址：`NWEB_PUBLIC_ORIGIN` 填 https 源，否则登录 Cookie 不带 `Secure` 标记。http 只用于本机回环地址试用。

- Complete the first-run setup (create the administrator) before the service is reachable by anyone else: until it exists, whoever opens the page first becomes the administrator.
- Production must be served over https. Set `NWEB_PUBLIC_ORIGIN` to the https origin; with an http origin the login cookie is issued without the `Secure` flag. Use http only for local loopback trials.

## 开发与运维 / Development and operations

- [界面快速预览、验证和切换步骤 / Preview, verification and cutover](HANDOFF.md)
- [模块规矩 / Module contract](docs/MODULES.md)
- [数据迁移与核对 / Migration and verification](docs/MIGRATION.md)
- [命令行客户端 / Command-line client](tools/nweb-pm/README.md)
- [许可证状态 / License status](LICENSE) · [第三方组件 / Third-party notices](THIRD_PARTY_NOTICES)

## 配置 / Configuration

修改 `.env` 后运行 `docker compose up -d` 重建服务。下面的表和示例由 `node tools/config-docs.mjs` 从宿主和已登记模块的配置定义生成。

After editing `.env`, run `docker compose up -d` to recreate the service. The generator reads the host schema and the registered modules.

<!-- generated configuration -->

| Option / 配置项 | Default / 默认 | Purpose / 用途 |
| --- | --- | --- |
| `NWEB_PORT` | `18746` | HTTP 监听端口，同时映射到本机回环地址。 / HTTP port, also published on loopback. |
| `NWEB_PUBLIC_ORIGIN` | `http://127.0.0.1:18746` | 浏览器访问的完整源；正式环境使用公开的 HTTPS 源。 / Browser origin; use the public HTTPS origin in production. |
| `NWEB_EXTRA_ORIGINS` | 空 / empty | 另外允许写入的浏览器源，逗号分隔（同一服务用别的域名访问时）。 / Additional browser origins allowed to write, comma-separated (same service under another domain). |
| `NWEB_DB_PATH` | `/data/developer.db` | SQLite 数据库文件。 / SQLite database file. |
| `NWEB_DATA_DIR` | `/data/files` | 持久附件根目录。 / Persistent attachment root. |
| `NWEB_SECRET_KEY` | 空 / empty | 已有实例沿用原来的 32 字节加密密钥；新实例使用私有持久密钥。 / Preserve the existing 32-byte encryption key for a takeover; new instances use a private persistent key. |
| `NWEB_DEFAULT_LANG` | `zh` | 初始界面语言，支持 zh、ja、en。 / Initial interface language (zh, ja, en). |
| `NWEB_TRUST_PROXY` | `off` | 仅在受信代理后启用以识别来源地址。 / Trust forwarded client addresses behind a trusted reverse proxy. |
| `NWEB_VAPID_PUBLIC` | 空 / empty | 网页推送公钥，与私钥和联系地址成组设置。 / Web Push public key, supplied with its private key and contact. |
| `NWEB_VAPID_PRIVATE` | 空 / empty | 网页推送私钥。 / Web Push private key. |
| `NWEB_VAPID_SUBJECT` | 空 / empty | 推送服务的联系地址，使用 mailto 或 HTTPS。 / Push operator contact, using mailto or HTTPS. |
| `NWEB_PUSH_ALLOW_HOSTS` | 空 / empty | 额外允许的网页推送主机，逗号分隔。 / Comma-separated additional allowed Web Push hosts. |
| `NWEB_PUSH_DELIVERY_POLICY` | `both` | both 或 native_only，控制投递通道。 / Delivery channels, both or native_only. |
| `NWEB_APNS_TEAM_ID` | 空 / empty | Apple 团队标识。 / Apple team identifier. |
| `NWEB_APNS_KEY_ID` | 空 / empty | APNs 签名密钥标识。 / APNs signing key identifier. |
| `NWEB_APNS_KEY` | 空 / empty | APNs 私钥内容，可改用密钥文件。 / APNs private key; a mounted key file is also supported. |
| `NWEB_APNS_KEY_FILE` | 空 / empty | 容器内只读 APNs 私钥文件。 / Read-only APNs key file in the container. |
| `NWEB_APNS_TOPICS` | 空 / empty | 允许的应用标识，逗号分隔。 / Comma-separated permitted application topics. |
| `NWEB_APNS_PRODUCTION_KEY_ID` | 空 / empty | 可选的生产环境独立密钥标识。 / Optional separate production signing key ID. |
| `NWEB_APNS_PRODUCTION_KEY` | 空 / empty | 生产环境独立私钥内容。 / Separate production private key. |
| `NWEB_APNS_PRODUCTION_KEY_FILE` | 空 / empty | 生产环境独立私钥文件。 / Separate production key file. |
| `NWEB_STT_URL` | 空 / empty | 兼容 OpenAI 音频转写协议的服务基址。 / Base URL of an OpenAI-compatible transcription service. |
| `NWEB_STT_TOKEN` | 空 / empty | 转写服务凭据。 / Transcription service credential. |
| `NWEB_STT_MODEL` | `whisper-1` | 发送给转写服务的模型名。 / Model sent to the transcription service. |
| `NWEB_STT_TIMEOUT_MS` | `900000` | 转写等待上限，单位毫秒。 / Transcription timeout in milliseconds. |
| `NWEB_STT_MAX_SECONDS` | `300` | 录音自动转写时长上限，单位秒。 / Maximum recording duration for automatic transcription, in seconds. |
| `NWEB_PUSH_MOCK` | `off` | 使用本机 Web Push 发送替身。 / Use a local Web Push transport stub. |
| `NWEB_APNS_MOCK` | `off` | 使用本机 APNs 发送替身。 / Use a local APNs transport stub. |
| `NWEB_STT_MOCK` | `off` | 使用合成转写结果验证录音链路。 / Use synthetic transcription for integration tests. |
| `NWEB_COLLAB` | `on` | 开启或关闭协作功能。 / Enable or disable collaboration. |
| `NWEB_COLLAB_OWNER` | `1` | 看板 Owner 的原始账号数字 ID。 / Numeric account ID of the board owner. |
| `NWEB_PM_AGENT` | `pm` | 项目经理聊天标识；接管时保留原值。 / Project manager chat identity; preserve it on takeover. |
| `NWEB_PM_NAME` | `PM` | 项目经理的显示名。 / Project manager display name. |
| `NWEB_PM_ALLOW_USERS` | `1` | 可以使用 PM 会话的账号数字 ID，逗号分隔。 / Account IDs allowed to use PM conversations, separated by commas. |
| `NWEB_COLLAB_PM_TOKEN` | 空 / empty | PM 接口 Bearer 令牌；多个轮换值用逗号分隔。 / Bearer token for PM API access; use a comma-separated list for rotation. |
| `NWEB_COLLAB_INTAKE` | `inbox` | Owner 消息的接收模式，inbox 或 agent。 / Owner message intake mode, inbox or agent. |
| `NWEB_COLLAB_LEASE_SEC` | `600` | 收件箱领取租约秒数（60–3600）。 / Inbox lease duration in seconds (60–3600). |
| `NWEB_COLLAB_PUSH_MERGE_SEC` | `60` | 合并看板推送的时间窗秒数（1–300）。 / Board push coalescing window in seconds (1–300). |
| `NWEB_COLLAB_DIGEST_PROJECTS` | 空 / empty | 简报置顶项目，逗号分隔的 key:显示名（如 beta:项目乙,alpha:项目甲），按配置顺序显示；留空不置顶，其他有条目的项目按键名排序。 / Pinned digest projects as comma-separated key:label pairs (e.g. beta:Beta,alpha:Alpha), in configured order; empty pins none. Other projects with entries sort by key. |
| `NWEB_AI_USAGE_FILE` | 空 / empty | AI 额度快照文件（容器内只读，与额度快照服务同一份）；设置后看板顶部显示 AI 余量条，只给 Owner 看。 / AI quota snapshot file (read-only, the same one the quota snapshot service reads); enables the quota strip at the top of the board, owner only. |
| `NWEB_AI_USAGE_NAMES` | 空 / empty | AI 余量条里两个 Claude 账户的显示名，逗号分隔、按快照里账户顺序；缺的显示 Claude 1／Claude 2。 / Display names of the two Claude accounts in the quota strip, comma-separated, in snapshot order; missing ones show Claude 1 / Claude 2. |
| `NWEB_ASC_KEY_FILE` | 空 / empty | App Store Connect API 私钥文件（容器内只读）；设置后启用 TestFlight 反馈收取。 / App Store Connect API private key file (read-only); enables TestFlight feedback intake. |
| `NWEB_ASC_KEY_ID` | 空 / empty | App Store Connect API 密钥标识。 / App Store Connect API key ID. |
| `NWEB_ASC_ISSUER` | 空 / empty | App Store Connect API Issuer ID。 / App Store Connect API issuer ID. |
| `NWEB_ASC_APPS` | 空 / empty | TestFlight 反馈对应的项目，逗号分隔的 应用ID:项目，如 1234567890:example-app。 / Apps to watch, comma-separated appId:project, e.g. 1234567890:example-app. |
| `NWEB_ASC_WEBHOOK_SECRET` | 空 / empty | App Store Connect webhook 的签名密钥；不设则不开 webhook 入口。 / Signing secret of the App Store Connect webhook; without it the webhook endpoint stays off. |
| `NWEB_ASC_POLL_SEC` | `900` | 补漏轮询间隔秒数（60–86400）。 / Catch-up polling interval in seconds (60–86400). |
| `NWEB_ASC_API` | `https://api.appstoreconnect.apple.com` | App Store Connect 接口地址；只在测试时换成替身。 / App Store Connect API base URL; override only to point tests at a stand-in. |

## 许可证 / License

本项目原创代码按 Apache License 2.0 发布，完整条款见 [LICENSE](LICENSE)。第三方组件的许可索引、归属和当前待核项目见 [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES)，许可原文在 `licenses/`。

The original code in this project is released under the Apache License 2.0; see [LICENSE](LICENSE) for the complete terms. The third-party license index, attributions, and items pending verification are listed in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES), with original texts in `licenses/`.

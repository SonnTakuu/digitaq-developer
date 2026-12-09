# Digitaq Developer 本机交接

接口与数据格式以 NWEB 0.6.41 为基线（版本以 `package.json` 为准）。这个目录同时是构建上下文与示例部署目录。服务提供同源网页与 API，CLI 在容器外运行，iOS 壳是独立的 Xcode 工程。

## 启动和原型预览

从本目录执行。已导入镜像的机器可直接启动；从源码首次构建需备齐 Dockerfile 指定的 Node 镜像和 npm 锁定依赖。

```sh
cp .env.example .env
docker compose up -d
docker compose exec developer npm run check-config
```

打开 http://127.0.0.1:18746。首次打开时创建管理员（对外开放前务必先完成，否则先打开的人成为管理员），以后用用户名和密码登录。如改端口，同时更新 `.env` 里的 `NWEB_PORT` 与 `NWEB_PUBLIC_ORIGIN`。正式部署必须用 https 反向代理，并把 `NWEB_PUBLIC_ORIGIN` 设为浏览器实际使用的 https 源，否则登录 Cookie 不带 Secure。

网页界面是 NWEB 原界面，源码在 `frontend/`（见 frontend/DEVELOPER.md）。构建镜像前先生成网页（需要带 Pillow 的 Python 3）：

```sh
tools/build-web.sh
docker compose build
```

镜像把 `frontend/serve/` 放进 `/app/web`。
打磨界面时启动源码挂载：

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d
```

改网页源码（`frontend/`）后重新运行 `tools/build-web.sh`，刷新浏览器即可；浏览器开发者工具可以在打开时禁用缓存。品牌名称在 `brand/brand.json`，图标在 `brand/icon.svg`。改完源码后先 `tools/build-web.sh`，再用 `docker compose build` 生成交付镜像，再用普通的 `docker compose up -d` 切回镜像内的界面。同一 Compose 项目与持久卷会沿用。停止本机预览用 `docker compose down`。

## 项目结构

- `server/` 是宿主，负责账号、会话、实例设置、数据库、静态网页、推送与转写。
- `frontend/` 是网页客户端源码（NWEB 原界面），构建产物 `frontend/serve/` 由镜像放进 `/app/web`；说明见 `frontend/DEVELOPER.md`。品牌在 `frontend/brands/` 与根目录 `brand/`。
- `modules/board/` 放看板的服务端路由、表和迁移、翻译、配置和测试。
- `ios/` 是独立的 iOS 壳工程 `ios/DigitaqDev.xcodeproj`；主机地址等本机设置见 `ios/README.md`。
- `tools/` 有 `build-web.sh`（构建网页）、`visual-check/`（界面缺陷检查，见其 README）、`nweb-pm/`（命令行）、`migration/`（离线 SQLite 副本迁移）、`scan.py`（开源自检）、`config-docs.mjs`（配置文档生成）。
- `web/` 是拆分初期重写的界面，已不再使用，仅作参考；原 `modules/board/web/` 已于 T-284 删除（素材库计数角标、收单列表样式移到素材库，Developer 不再存副本（`frontend/kit/KIT_PIN` 钉版本））。
- `config/` 定义宿主的环境项及启用的模块。变更配置定义后执行 `node tools/config-docs.mjs`，同步 README、AGENTS 与示例环境文件。
- 部署私有的环境文件和数据卷独立于项目源码。不同服务目录应有不同的 Compose 项目名和本机端口。

[模块文件布局及两处登记方法](docs/MODULES.md)

## 与 NWEB 的关系

两边可以各自开发。迁回某个模块时，先让目标宿主实现相同的会话、存储、通知和页面注册接口，再拷贝整个模块并登记。迁移本身不修改原 NWEB 实例；原看板仍按原路径运行，切换到本服务和以后下线原看板是各自独立的操作。

## 从既有实例切换到本服务

下面是通用步骤和原则，具体主机、路径和时间窗按你的环境安排。

1. 在独立目录准备已验证的镜像、品牌和私有配置。确认所有者账号 ID、PM 标识和访问名单、公开源（https）、推送与转写配置；凭据从你已有的安全来源注入，不写进仓库。沿用原实例的加密密钥、VAPID 密钥对和 APNs 配置；原先由环境提供的 PM 令牌要一起迁。
2. 在维护窗口暂停 PM、收件箱监听、网页写入和旧服务。对同一时点的 SQLite 库及文件目录做一致快照：用 SQLite backup，或停写并安全关闭数据库后复制，避免遗漏 WAL 中最后的写入。记录镜像、配置、原附件卷与回切入口。
3. 在新卷上从该快照按迁移手册导出，核对范围、行值、主键、序号、账户与附件内容。新进程只能挂载新卷；数据库文件名和附件根目录应与新实例环境一致。
4. 在隔离入口启动，先保持外部推送与监听器停用。核对登录、历史工单和卡片、双方聊天、附件实际下载、CLI 查询及健康和版本；用 `nweb-pm channel list` 核对通道地址，必要时用 `channel set` 恢复；再分别验证受控写入、推送通道与收件箱消费。
5. 核对成功后把反向代理切到新服务，恢复监听和推送，观察第一条真实回话及确认收件。任何一步核对失败，就保持原入口或恢复旧服务。切换后如已有新写入，先停写并保全新库、附件和收件箱状态，对账合并后再回切，避免丢单或重复投递。

[迁移脚本、实测范围与文件核对](docs/MIGRATION.md)

## 本地复核

在有依赖的项目目录中运行以下命令。后端和浏览器模块测试使用合成数据，CLI 完整服务模式会自行创建测试账号、临时库和回环端口。

```sh
npm ci
npm test
npm run check-config
python3 -m unittest discover -s tools/nweb-pm/tests
python3 tools/nweb-pm/tests/http_contract.py --service
node tools/migration/test/offline-projection.mjs
node tools/config-docs.mjs --check
python3 tools/scan.py
```

界面检查（可选，需要 playwright 与 Pillow）：`python3 tools/visual-check/visual_check.py tools/visual-check/examples/developer.json --out OUT_DIR`，说明见 `tools/visual-check/README.md`。iOS 壳的构建见 `ios/README.md`。

旧版 CLI 的 89 个用例用假 HTTP 服务覆盖参数、重试与网络错误；移植时增加了 2 个监听用例。`--service` 另用完整新服务跑 98 项命令和读回检查。命令行保留原权限分工：PM 建工单、发卡；Owner 在浏览器按 T/C/I 编号跳转、回卡和发送消息。新实例可通过 `POST /api/admin/collab/tokens` 由已登录的管理员签发 CLI 令牌，或通过私有环境文件注入。CLI 使用 `NWEB_PM_URL` 和 `NWEB_PM_TOKEN_FILE`。

迁移演练使用一份既有实例的离线备份。另从原版的完整 schema 70 新建合成库，直接用本服务重新打开，验证了原账号能登录、原项目可读、可继续建单。真实实例的域名、设备和账号需在切换窗口自行验证。开源自检可用 `--identifiers` 传入目录外的私有名称清单，扫描只报告位置与规则。原创代码采用 Apache-2.0，第三方许可和待核项见 `THIRD_PARTY_NOTICES`。

## 本次验收记录

- 示例品牌镜像从本机已有的公共 Node 22.23.5 基础层和锁定 npm 包离线构建。网页和 API 在同一个容器里运行。开发覆盖文件只读挂载源码，保存并刷新浏览器即可看到改动。
- 浏览器实测了首次创建管理员、再次登录、按工单号跳转、打开卡片、批准并附言、给 PM 发话。CLI 读回卡片为已答复，收件箱有对应回话。网页上传合成图片后，CLI 下载的字节与原图相同。
- Chromium 虚拟麦克风完成长按、松手、预览和发送。Web Push 与 APNs 均使用本机替身，一次测试投递返回成功 2、失败 0。真实设备推送、真实语音供应商以及与旧版的逐像素视觉比对不在本次实测范围。
- 项目测试共 93 项通过，含后端与浏览器模块逻辑。CLI 的 91 个测试通过，完整服务的 HTTP 契约检查 98 项通过。在临时副本里撤掉两行登记并取走看板目录后，宿主仍能启动和提供首页，未创建看板表。
- 离线备份演练投影 29 张表、1,431 行、12 个文件、8,864,023 字节。新库逐行集合、序号与附件校验通过，新服务读回 47 个工单、33 张看板可见卡片，抽读一份 183,345 字节的附件成功。源数据库及 WAL/SHM 的内容校验在演练前后一致。

# 进度简报事实层（T-092）

接口、简报对象和条目格式以协作约定为准（`GET /api/digest?range=since|today|24h`、`POST /api/digest/seen`、`GET /api/digest/history[/days]`、`GET /api/digest/draft`、`PUT /api/digest/:id/prose`）。服务端不调用任何模型。

实现要点（`modules/board/server/collab/digest.mjs`、`routes/digest.mjs`）：

- **变化日志**：表 `nweb_collab_change` 只追加，工单 step/state/close、执行线 state/phase 变化各记一行；每次看板版本号加一后，对照快照表 `nweb_collab_snap` 求差（只看 rev 或状态变过的工单）。从上线（第 64 版表升级）起积累；首次启动和导入数据只做基线，不进日志。
- **事实**：done/advanced/started 来自区间内的日志；waiting/soon 是「现在」的状态（未结单的工单）。同一工单在区间内结单就不再算「推进」；started 每张工单只出一条（新建 > 第一次进入 build > 第一条 doing 执行线）。事实 id 形如 `done:T-001`、`waiting:T-001:C-005`、`waiting:T-001:L1`、`soon:T-001:L1`。`laneRef` 填执行线编号（L1…）。
- **项目块**：由 `NWEB_COLLAB_DIGEST_PROJECTS` 配置置顶项目（如 `beta:项目乙,alpha:项目甲`），按配置顺序和显示名排列，没条目也保留。默认空，不置顶任何项目；其余看板项目有条目时才出现，按项目键名排序。项目键沿用看板的 2–32 位小写字母、数字或连字符格式（首位为字母或数字）；显示名不能为空，键不能重复，格式不对则启动检查报错。
- **草稿**：只算 Owner 账号的「since」窗口。任何版本变化后去抖 2 分钟（配置项 `collab.digestDebounceMs`，仅测试用）重算；GET 时草稿超过 2 分钟未更新就当场重算。事实变了 `factsRev`+1、旧文字作废；只是时间过去不变。简报 id：草稿 `dr-<起点毫秒>-<factsRev>`，其他范围 `d-<账号>-<范围>-<毫秒>`。
- **账号与复用**：`lastSeenDigestAt` 存在 `nweb_collab_state`（`digestSeen:<账号>`），Owner 用会话、PM 令牌是独立账号 `pm`。距上次看不到 10 分钟返回他上次看过的那份（`reused:true`）。
- **存档**：生成过的简报存 `nweb_collab_digest`，没被看过的 2 天后清；`seen` 把它记入历史（东京时间按天）。
- 不推送、不进聊天、不加未读、不写 PM 收件箱。

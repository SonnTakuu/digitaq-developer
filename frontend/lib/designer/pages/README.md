# 设计器「从现有页面开始」的图纸清单（T-156 G）

- `index.json`：静态清单 `{pages:[{app, name, file, path}]}`——产品、页面名、随包文件名、图纸在各产品仓库里的路径。**只有有图纸的页面才进清单**，界面上没有灰项。
- `<产品>-<页>.json`：图纸本身，是各产品仓库 `design/pages/<页>.json` 的副本（`{v:1, app, page, root}`，去掉了 rev／notes／live）。构建时整目录复制到网页根下 `designer-pages/`。
- 新建原型时（打磨对话还没有设计文档）弹「新建原型」面板：从空白开始，或产品分段（Developer／Sora／NWEB，默认上次用的）→ 页面行 → 图纸原样复制成这条对话自己的设计（`PUT …/doc {baseRev:0}`，by=owner）。图纸取不到就一句「这一页的图纸打不开，先从空白开始」并落到空白设计。
- 增减页面：先在设计器里用 agent 命令（`adv doc put／get／patch／check／shots`）搭好，`adv doc get` 取出 `root` 存进该产品仓库 `design/pages/`，再把副本和 `index.json` 一行放进本目录。

## 五页图纸（都用 agent 命令搭，不手写界面代码）

| 产品 | 页 | 图纸 | 说明 |
|---|---|---|---|
| Developer | 看板首页 | `developer/design/pages/board-home.json` | 页首 3 个控件（项目、视图、设置）＋状态分段＋状态行＋阻塞横幅＋四列工单＋输入条 |
| Developer | 对话页 | `developer/design/pages/chat.json` | 页首（返回、更多）＋气泡＋工单卡＋输入条 |
| Sora | 今天页 | `sora/design/pages/today.json` | 页首（日期、更多、新建）＋摘要＋12 个整点行＋待排栏 |
| Sora | 任务页 | `sora/design/pages/tasks.json` | 页首（新建）＋横幅＋「看全部」＋三段（进行中、待办、等待） |
| NWEB | 相册页（照片网格） | `nweb/design/pages/photo-grid.json` | 页首（搜索、选择）＋照片格（窄 3 列、宽 5 列） |

## 和线上真页面的已知差别（T-156 t_1de3e41f 重做后；逐块并排图见 kit-staging/evidence/proto-designer-1201/现有页面图纸/并排/，清单见同目录「对比清单.md」）

1. **侧栏、底部标签栏、宽屏的项目标签条不在图纸里**：它们是外壳（`design/app.json`，各档摆法由外壳定），页面只声明页首（积木接口约定 3.4）。
2. 图纸现在只用素材库带接口（api）的组件，每个组件渲染器都认（不再出现「还不支持的组件」）：这一轮补了 `ui.text-button`、`ui.board-status`、`ui.ticket-list`、`ui.day-timeline`、`ui.plan-tray` 的接口和画法；`ui.segment`（图标＋计数、视图切换菜单写法）、`ui.capsule`（尾部下拉箭头 trail、尾部图标 after）、`ui.list-row`（look：分组标题／说明文字）、`ui.chat-bubble`（时间条、已读）、`ui.photo-grid`（角标）补了属性。
3. 一页一份文档、两档共用，不做按档位覆写属性：窄档只画「当前栏」、宽档画四栏靠容器宽度切换（`ui.ticket-list`、`ui.plan-tray` 自带）；顶栏按钮用 `tiers` 区分窄档（n）／中宽档（m、w）。
4. 数据是演示的，示例内容与各产品线上演示页一致，不接真数据。
5. 仍缺的组件／画法（写在对比清单里）：带文字的分段胶囊组、圆钮状态角标、`ui.title-menu` 的渲染画法、「只在宽档出现」的大标题。
6. 素材库这几处画法在 digitaq-kit 分支 `dev/T-156-pages-t_1de3e41f`（基于 ce7ab7c）；本仓库 `frontend/kit` 先按文件镜像（kit-sync 只读 Kit 的 main，该线还没并入 main）。

## 检查（设计器自带，窄＋宽、亮色）

共 10 条（原 16 条），都是线上真页面本身就有的样子：输入条占位字对比度（看板首页、对话页）、聊天蓝气泡白字对比度、窄档待处理卡灰字对比度、看全部蓝字对比度与点按区、照片格被外层裁掉。不为过检查改外观。

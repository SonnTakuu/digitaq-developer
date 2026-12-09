# Design Language / 设计语言

Digitaq Developer is derived from NWEB and uses NWEB's design language unchanged.
The maintainers keep the full specification outside this repository; this page
only says where the source of truth lives in the code. Do not restyle screens here.

Digitaq Developer 由 NWEB 衍生，原样沿用 NWEB 的设计语言。完整规范由维护者另行保管，本页只说明代码里的出处；不要在本仓库里另定风格。

- **Floating controls, no title bar / 控件悬浮，不做硬标题栏**: content runs edge to edge and scrolls under floating glass capsules and round buttons; a layered blur at the top and bottom edges keeps them legible. 内容铺满并从悬浮的玻璃胶囊、圆按钮下方滚过，上下边缘用渐隐模糊保证可读。
- **Glass for controls, solid for reading / 玻璃给控件，阅读面用厚底**: controls follow the material slider (0–100, default 5: 5 = clear, 100 = tinted; anchors in glass-tone sync()); sheets, alerts, menus and info panels use a fixed thick fill. 控件跟随透明度滑块（0–100，默认 15）；面板、确认框、菜单、信息板用固定厚底。
- **Where it lives / 出处**: tokens, components and the material all live in `frontend/nweb.tpl.html` (search for "NWEB 导航骨架 v3", "顶部滚动边缘", "FX2 continuous material" and "Calibration in sRGB"). Change them there; do not fork a second style. 变量、组件和玻璃材质都在 `frontend/nweb.tpl.html`（按上述注释搜索）；改动在原处进行，不另写一套。
- **Layouts / 形态**: phone (≤644 pt), wide (>644 pt, pinned sidebar at ≥890 pt landscape) and foldable / iPhone Duo layouts come from one navigation model. 手机、宽屏、折叠屏与 iPhone Duo 共用一份导航数据。
- **Languages / 语言**: Chinese, Japanese and English; all strings live in the dictionaries. 中日英三语，文案全部走字典。

Reference / 参考: Apple Human Interface Guidelines (iOS 26 Liquid Glass, Designing for iPhone Duo).

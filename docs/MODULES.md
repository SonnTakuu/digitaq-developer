# 模块约定 / Module contract

一个功能放在 `modules/<name>/`。看板是第一个实现。模块名用小写 ASCII，拷贝时保留目录名。宿主提供会话、数据库连接、附件根目录、推送、转写和页面外壳。模块通过宿主传入的服务访问它们。

A feature lives in one directory. Keep its name when copying it. The host supplies sessions, a database connection, file storage, push, transcription and the page shell. Use the services supplied at registration.

| 目录 / File | 职责 / Responsibility |
| --- | --- |
| `server/` | 路由、存储、模块专属表与可重复执行的迁移。Routes, storage, owned tables and repeatable migrations. |
| `config.json` | 环境项、默认值、用途。Environment options, defaults and descriptions. |
| `tests/` | 通过公开路由和存储接口验证行为。Exercise the public HTTP and storage contracts. |

后端在 `config/modules.json` 加一行模块名，同一登记加载 `server/index.mjs` 导出的 `migrations`、`register(host)`，以及 `server/settings.mjs` 导出的 `configure(env)`。模块内部使用相对导入，跨模块只用宿主公开接口。页面切换要释放计时器、录音和事件订阅。

Register the directory name once in the backend manifest. Keep imports relative inside the module.

移走时先撤两处登记，再拿走文件夹。原表和附件保留，插回同一版本即可接着读。迁移遇到旧数据须保留主键、关联和附件相对路径。在 NWEB 与本项目互拷，目标宿主须先实现相同的注册和服务接口。

To detach, remove both registrations and the directory. Preserve tables and files so reattaching resumes existing data. Migrations preserve IDs, relationships and attachment paths. A receiving host, including NWEB, must implement the same registration and service interfaces.

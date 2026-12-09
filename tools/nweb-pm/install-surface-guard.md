# 本机建单提示的安装顺序

服务端和本机命令分开更新。不替换整份已定制的本机 CLI。

1. 先将本分支的服务端变更随 Developer 正常发布，包含 `modules/board/server/collab/ticket-surfaces.json`。管理员扩词改此 JSON，每组是同一界面的别名，随服务重载。客户端不再读词表。
2. `local-install.patch` 是针对本机改前副本的最小差异。切换到 `~/.local/bin/nweb-pm` 符号链接指向文件的目录，备份当前文件，对该补丁先 `git apply --check` 再 `git apply`；若检查失败则重新对照当前实现，只合并 `ticket new` 的参数及理由，不覆盖其他命令。
3. 在仓库根目录执行 `TEST_CLI="$HOME/.local/bin/nweb-pm" node --test modules/board/tests/ticket-cli-retry.test.mjs`。测试只连本机动态端口、用内存库，不访问正式看板。

接口范围：直接 `POST /tickets` 在原有操作收据检查之后、创建事务之内查重。普通参数／JSON 建单共用此入口。更新工单、意见转工单、数据导入不是此次新增闸门的入口，保留原行为。拆单理由只进本次创建事件。

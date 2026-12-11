# HomePivot 数据模型（P0）

数据库使用 SQLite，文件位于 `data/homepivot.db`。

## 表

- `users`：账号、密码摘要、角色与停用状态（`disabled`）。网关派生账号的 `id` 以 `gateway:` 前缀标识，密码摘要固定为 `gateway`。
- `sessions`：会话令牌、用户、过期时间。
- `settings`：键值配置，HA 令牌与 AI 模型服务密钥只保存在服务端。
- `entities`：实体标识、域、名称、区域、状态和属性。
- `facts`：状态事实记录，包含来源与观察时间。
- `commands`：命令票、请求人、动作、参数、状态和结果。
- `layouts`：2D 布局 JSON。房间可带可选 `points`（绝对画布坐标、首尾不重复）；缺省表示矩形。自由形状的 `x/y/width/height` 由服务端按顶点重算，备份 `schemaVersion=3` 并带 `polygon-rooms` 能力标记。
- `rules`：规则定义、模式、启用状态和授权人。
- `rule_runs`：规则评估与执行记录。
- `audit`：审计事件。

## 命令状态

命令状态分为 `accepted`、`confirmed`、`rejected`、`failed` 和 `unconfirmed`。`accepted` 不代表物理成功，只有回读匹配时才写为 `confirmed`。

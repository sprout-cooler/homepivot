# HomePivot 数据模型（P0）

数据库使用 SQLite，文件位于 `data/homepivot.db`。

## 表

- `users`：账号、密码摘要、角色与停用状态（`disabled`）。网关派生账号的 `id` 以 `gateway:` 前缀标识，密码摘要固定为 `gateway`。
- `sessions`：会话令牌、用户、过期时间。
- `settings`：键值配置，HA 令牌与 AI 模型服务密钥只保存在服务端；`location` 保存 `{ latitude, longitude, timezone }` 供时间触发换算。
- `entities`：实体标识、域、名称、区域、状态和属性。
- `facts`：状态事实记录，包含来源与观察时间。
- `commands`：命令票、请求人、动作、参数、状态和结果。
- `layouts`：2D 布局 JSON。房间可带可选 `points`（绝对画布坐标、首尾不重复）；缺省表示矩形。自由形状的 `x/y/width/height` 由服务端按顶点重算，备份 `schemaVersion=3` 并带 `polygon-rooms` 能力标记。
- `rules`：规则定义、模式、启用状态和授权人。`condition` 保留旧版单条件；`conditions` 存多条件 AND 数组；`condition_groups` 预留 OR 分组；`trigger_type` 为 `state` / `time`；`time_trigger` 存固定时间或日出日落配置。
- `rule_runs`：规则评估与执行记录。`trigger` 标记状态或时间触发，`matched_conditions` 保存命中条件，`slot` 用于时间触发的每日去重（唯一索引 `idx_rule_runs_slot`）。
- `audit`：审计事件。

当前 schema 版本为 `4`。升级到 0.4.0 时启动 migration 会为旧库增量添加规则与运行记录新列，旧规则无需迁移即可继续运行。

## 命令状态

命令状态分为 `accepted`、`confirmed`、`rejected`、`failed` 和 `unconfirmed`。`accepted` 不代表物理成功，只有回读匹配时才写为 `confirmed`。

# HomePivot API 契约（P0）

所有接口在根路径和网关前缀下各注册一次。前端不使用固定相对路径：启动时通过公开的 `GET /api/v1/health` 依次探测当前页面路径、其上一级路径和站点根路径，运行期解析出可用的绝对基址并记住；REST 与 WebSocket 都基于该基址拼接，兼容网关保留或剥离 `/app/homepivot` 前缀。

## 认证

- `POST /api/v1/auth/init`：首次创建管理员。
- `POST /api/v1/auth/login`：账号密码登录。
- `POST /api/v1/auth/logout`：注销会话。
- `GET /api/v1/auth/me`：读取当前用户。
- `POST /api/v1/auth/password`：登录用户修改自己的密码（需当前密码；成功后旧会话全部失效并换发新会话）。

## 账号管理（管理员）

- `GET /api/v1/users`：读取账号列表（不含密码摘要）。
- `POST /api/v1/users`：创建本地账号，请求体为 `{ username, password, role }`，`role` 为 `admin` 或 `member`。
- `PATCH /api/v1/users/:id`：修改角色或启停状态，请求体可含 `{ role?, disabled? }`；停用会同时注销该账号的所有会话。
- `POST /api/v1/users/:id/password`：重置本地账号密码，请求体为 `{ password }`；重置后该账号旧会话全部失效。

`id` 以 `gateway:` 开头的账号由 fnOS 网关注入身份：角色始终以 `x-trim-isadmin` 为准，不能在这里改角色或重置密码，但可以停用/启用。所有账号操作都写入审计，操作人为当前真实登录用户。

## 连接与实体

- `GET /api/v1/settings/ha`：读取脱敏后的 HA 配置。
- `PUT /api/v1/settings/ha`：保存 HA 地址、令牌与模式，并执行连通性测试。
- `PUT /api/v1/settings/security`：设置允许目标白名单。
- `GET /api/v1/settings/ai`：读取脱敏后的 AI 模型服务配置（不返回 `apiKey`）。
- `PUT /api/v1/settings/ai`：保存 AI 模型服务配置，请求体可含 `{ provider, baseUrl, model, apiKey }`；`apiKey` 留空表示保持原密钥。
- `GET /api/v1/entities`：读取实体列表。
- `POST /api/v1/entities/sync`：手动同步 HA 状态。
- `POST /api/v1/commands`：下发设备命令。
- `GET /api/v1/commands`：读取命令记录。

## 空间

- `GET /api/v1/layout`：读取 2D 布局。
- `PUT /api/v1/layout`：保存 2D 布局。

## 规则

- `GET /api/v1/rules`：读取规则。
- `POST /api/v1/rules/draft`：按自然语言描述生成规则草稿，请求体为 `{ text }`；实体上下文由服务端已同步实体提供，返回 `{ name, condition, action }`。未配置模型服务返回 `AI_NOT_CONFIGURED`，草稿结构非法或引用不存在实体时分别返回 `AI_INVALID_DRAFT`、`AI_UNKNOWN_ENTITY`，不会落库。
- `POST /api/v1/rules`：创建规则，默认仅建议。
- `POST /api/v1/rules/:id/grant`：管理员授权自动执行。
- `DELETE /api/v1/rules/:id`：删除规则。
- `GET /api/v1/rule-runs`：读取规则运行记录。

## 审计与事件

- `GET /api/v1/audit`：读取审计事件。
- `GET /ws/events`：WebSocket 事件流。
- `GET /api/v1/health`：健康检查。

## 错误模型

错误响应统一为 `{ "error": { "code": string, "message": string } }`。服务端不向前端返回 HA 令牌原文。

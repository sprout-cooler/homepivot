# HomePivot API 契约（P0）

所有接口在根路径和网关前缀下各注册一次。前端使用相对路径调用。

## 认证

- `POST /api/v1/auth/init`：首次创建管理员。
- `POST /api/v1/auth/login`：账号密码登录。
- `POST /api/v1/auth/logout`：注销会话。
- `GET /api/v1/auth/me`：读取当前用户。

## 连接与实体

- `GET /api/v1/settings/ha`：读取脱敏后的 HA 配置。
- `PUT /api/v1/settings/ha`：保存 HA 地址、令牌与模式，并执行连通性测试。
- `PUT /api/v1/settings/security`：设置允许目标白名单。
- `GET /api/v1/entities`：读取实体列表。
- `POST /api/v1/entities/sync`：手动同步 HA 状态。
- `POST /api/v1/commands`：下发设备命令。
- `GET /api/v1/commands`：读取命令记录。

## 空间

- `GET /api/v1/layout`：读取 2D 布局。
- `PUT /api/v1/layout`：保存 2D 布局。

## 规则

- `GET /api/v1/rules`：读取规则。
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

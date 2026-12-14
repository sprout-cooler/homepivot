# 0.8.3 发布核对清单

版本主题：修复真机「区域注册表不可用：未知原因」与「HA 版本未读取」，把连接自检从「默认空值」改成「自动探测 + 可读原因」。

## 一、根因

- 0.8.2 live 模式升级后，服务端既没有在启动时做全量同步，也没有在保存 HA 配置后补同步；自检接口虽然会刷新注册表，但真机上从未执行过。
- 面板直接渲染 `haSyncStatus` 的默认值：`registryReason=null`、`haVersion=null`，前端 `?? "未知原因"` / `"未读取"` 兜底，于是表现为「不可用：未知原因」和版本空白。
- 诊断包证据（0.8.2）：`entityCount=294`（旧库遗留实体，仅靠 WS 事件更新）、`areaCount=0`、`registryAvailable=false`、`registryReason=null`、`haVersion=null`、`lastSyncAt=null`、`socket.status=connected`，说明注册表通道并未报错，而是探测根本没跑。

## 二、功能实现

### 自动探测与同步

- [x] `apps/api/src/server.ts`：live 模式启动 3 秒后自动执行一次 `syncEntities()`，失败写 `startup-sync` 结构化错误
- [x] `apps/api/src/routes.ts`：`PUT /api/v1/settings/ha` 保存成功后异步补一次全量同步（`settings-sync`），不再要求用户手动点自检
- [x] `apps/api/src/context.ts`：`runSelfCheck` 在连通性测试通过后自动执行全量同步，区域、实体数与 HA 版本一次性补齐；失败时仍单独探测注册表与版本，把原因带回面板
- [x] 重连后全量补齐逻辑沿用 0.8.0，不重复实现

### 同步状态与原因

- [x] `HaSyncStatus` 新增 `probedAt`（最近探测时间）与 `haVersionReason`（版本读取失败原因）
- [x] 默认值改为可读文案：「尚未执行同步或自检，区域注册表未检测」「尚未读取 HA 版本」
- [x] `syncStatus()` 读取时归一化旧库落盘的 null 原因，避免升级后继续显示「未知原因」
- [x] `syncEntities` 同时写入 `lastSyncAt` / `probedAt` / `registryReason` / `haVersion` / `haVersionReason`
- [x] 自检、同步日志带上注册表原因与版本原因，便于诊断包定位

### 精确失败原因（ha-client）

- [x] `fetchVersion()` 改为返回 `{ version, reason }`：区分 HTTP 401/403（令牌无效或权限不足）、其他状态码、网络不可达、非 JSON、缺少 `version` 字段、未配置地址或令牌
- [x] `fetchRegistries()` 按步骤给出原因：WebSocket 鉴权失败、单条命令失败（`unauthorized` → 需要管理员长期访问令牌；`unknown_command` → 当前 HA 版本不支持该接口；`not_found` → 注册表数据不存在）、返回非数组（带实际类型）、超时（带已完成进度 N/3）、通道连接失败 / 被关闭
- [x] `testConnection()` 区分 401/403、其他 HTTP 状态码、网络不可达与未配置
- [x] 所有错误文案不再出现「未知错误 / 未知原因」

### 前端面板

- [x] 「HA 版本」区分 `已读取` / `读取失败` / `尚未检测`，并在读取失败时展示 `haVersionReason`
- [x] 「区域注册表」区分 `已读取` / `读取失败` / `尚未检测`，失败时展示真实原因与处理提示（管理员长期令牌、确认注册表接口可用）
- [x] 移除 `registryReason ?? "未知原因"` 兜底

## 三、回归验证

- [x] `npm run typecheck` 通过
- [x] `npm test`：46 个测试文件 / 318 个用例全部通过（`ha-connection.test.ts` 由 4 例扩到 12 例）
- [x] `npm run gate`：打包门禁通过，版本 0.8.3
- [x] `npm run smoke:ws`：实时通道冒烟通过
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过（19 个文件哈希一致）

### 新增用例

| 场景 | 断言 |
| --- | --- |
| 未同步 / 自检 | `registryReason`、`haVersionReason` 均为可读文案，`probedAt=null` |
| 旧库 null 原因 | 读取时归一化为「尚未执行同步或自检」，不再出现未知原因 |
| live 自检 | 自检通过后自动全量同步，`areaCount=2`、`haVersion=2025.1.2`、实体落库带区域 |
| 注册表命令 unauthorized | 原因包含「管理员长期访问令牌」，同步仍成功 |
| 注册表命令 unknown_command | 原因包含「不支持该注册表接口」 |
| 注册表返回对象 | 原因包含「区域注册表返回格式异常」 |
| 注册表超时 | 原因包含「超时」与「0/3」 |
| 版本接口 401 / 500 / 缺 version | 分别包含「HTTP 401」「HTTP 500」「未返回 version 字段」，实体同步不受影响 |
| WS 鉴权失败 | 自检 `ok=false`，`lastError.scope=self-check`，注册表与版本原因同时带回 |

## 四、视觉验收

驱动 `.tmp/ui-check/shoot-083.mjs`（两个本地假 HA：8125 拒绝注册表、8126 允许），读回 `.tmp/ui-check/self-check-083-report.json`。

| 界面 | 截图 | 读回摘要 |
| --- | --- | --- |
| 注册表被拒绝 | `releases/homepivot-0.8.3-self-check-denied.png` | HA 版本 2025.1.2、实体 / 区域 4 / 0、最近同步 12/14 23:04、实时通道已连接、区域注册表「读取失败」；提示「区域注册表读取失败：令牌权限不足，需要管理员长期访问令牌（Unauthorized）。实体同步仍会成功，区域显示为空；请使用管理员长期令牌并确认注册表接口可用。」 |
| 注册表可用 | `releases/homepivot-0.8.3-self-check-fixed.png` | HA 版本 2025.1.2、实体 / 区域 4 / 2、区域注册表「已读取」、实时通道已连接，提示「自检完成：连接正常」 |

- [x] 面板不再出现「未知原因」与「未读取」两个空兜底
- [x] 失败态与成功态都展示 HA 版本与区域数，字段对齐、长文案自动换行

## 五、发布产物

- [x] manifest `version=0.8.3`、`changelog` 首段为 0.8.3（UTF-8 无 BOM + LF）
- [x] `package.json`、workspace 包与 `package-lock.json` 工作区版本 0.8.3，两份 compose 镜像 tag 同步 0.8.3
- [x] README 更新 0.8.3 更新说明、版本引用与开发计划
- [x] FPK：`releases/homepivot_0.8.3_all_20261214.fpk`，454,168 字节，SHA256 `be7f18659d9357670877d787d26a9053fca16f876e02834bdcc715b768d1decb`
- [x] 镜像：`kwink/homepivot:0.8.3` 与 `latest` 多架构（linux/amd64 + linux/arm64），manifest digest `sha256:3702a58d5bf62c73440b7d26dba3485f9dfd6147d4c32c61f063db12214b2082`
- [x] 构建方式：分架构 `buildx --load` + `docker push`；`buildx imagetools create` 通过宿主代理（`http://127.0.0.1:7897`）合成多架构 tag
- [x] tag `v0.8.3` 推到 github / origin / mirror
- [x] GitHub / Gitee / GitCode 三平台发行版创建成功，附件含 FPK 与两张自检截图
- [x] 三平台匿名读回 HTTP 200，FPK 大小与 SHA256 与本地一致，截图可下载
- [x] `releases/` 只保留 0.8.3 FPK，旧版 FPK 已清理，历史截图保留

## 六、已知边界

- 本机只能访问 HA 的 HTTP 端口（`/api/` 返回 401），没有真实长期令牌，因此真实 HA 的 WS 鉴权与注册表权限路径由假 HA 用例覆盖，仍需在真机复验。
- 启动同步延迟 3 秒执行，刚升级完成时面板可能短暂显示「尚未检测」，属预期。
- 注册表仍需要管理员长期访问令牌；非管理员令牌下区域为空但实体同步继续成功，面板会给出明确原因与处理提示。
- 本次不涉及数据库结构变更，schemaVersion 保持 6。

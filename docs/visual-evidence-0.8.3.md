# 0.8.3 连接自检排障修复：界面与读回证据

## 一、结论

真机反馈的「区域注册表不可用：未知原因」与「HA 版本未读取」不是注册表鉴权或超时故障，而是 live 模式升级后探测从未执行，面板直接展示了同步状态的默认空值。0.8.3 补上启动 / 保存配置 / 自检后的自动全量同步，并为注册表与版本读取的每一步失败给出可执行原因，前端区分「尚未检测」与「读取失败」，不再出现「未知原因」。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `packages/ha-client/src/index.ts` | `fetchVersion` 返回 `{version, reason}`；注册表失败按鉴权 / 命令错误码 / 返回格式 / 超时进度区分；`testConnection` 区分 401/403、其他状态码与网络错误 |
| `apps/api/src/context.ts` | `HaSyncStatus` 新增 `probedAt`、`haVersionReason`；默认值与旧数据 null 原因归一化；`syncEntities` 写入版本原因；`runSelfCheck` 通过后自动全量同步 |
| `apps/api/src/server.ts` | live 模式启动 3 秒后自动全量同步 |
| `apps/api/src/routes.ts` | 保存 HA 配置后异步补一次全量同步 |
| `apps/web/src/pages/SettingsPage.tsx` | 自检面板区分「尚未检测 / 读取失败 / 已读取」，展示版本与注册表失败原因及处理提示 |
| `apps/api/test/ha-connection.test.ts` | 由 4 例扩到 12 例，覆盖权限拒绝、接口缺失、返回格式异常、超时进度、版本 401/500/缺字段、令牌无效与未检测默认值 |
| `README.md` | 0.8.3 更新说明、版本引用、开发计划 |

## 三、验证

- `npm run typecheck`：通过。
- `npm test`：46 个测试文件 / 318 个用例全部通过。
- `npm run gate`：通过，版本 0.8.3。
- `npm run smoke:ws`：实时通道冒烟通过。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。
- 假 HA 用例：注册表 `unauthorized` → 「令牌权限不足，需要管理员长期访问令牌」；`unknown_command` → 「不支持该注册表接口」；返回对象 → 「返回格式异常」；不响应 → 「超时（已完成 0/3）」；版本接口 401/500/缺字段分别给出原因，实体同步保持成功。
- 本机限制：只能访问 HA 的 HTTP 端口（`/api/` 返回 401），没有真实长期令牌；真实 HA 的 WS 鉴权与注册表权限路径由假 HA 覆盖，需真机复验。

## 四、界面截图

截图由 `.tmp/ui-check/shoot-083.mjs` 驱动本机 Chrome headless（1440×1080），连接两个本地假 HA（8125 拒绝注册表命令、8126 允许），读回 `.tmp/ui-check/self-check-083-report.json`。

### 注册表被拒绝：给出真实原因

![注册表被拒绝](../releases/homepivot-0.8.3-self-check-denied.png)

- 指标读回：HA 版本 `2025.1.2`、实体 / 区域 `4 / 0`、最近同步 `12/14 23:04`、实时通道「已连接」、区域注册表「读取失败」、运行版本 `0.8.3`。
- 提示读回：「区域注册表读取失败：令牌权限不足，需要管理员长期访问令牌（Unauthorized）。实体同步仍会成功，区域显示为空；请使用管理员长期令牌并确认注册表接口可用。」
- 接口读回：`registryAvailable=false`、`registryReason` 同上、`probedAt` 与 `lastSyncAt` 均有值，`lastError=null`。

### 注册表可用：区域与版本正常

![注册表可用](../releases/homepivot-0.8.3-self-check-fixed.png)

- 指标读回：HA 版本 `2025.1.2`、实体 / 区域 `4 / 2`、区域注册表「已读取」、实时通道「已连接」。
- 提示读回：「自检完成：连接正常」。
- 接口读回：`registryAvailable=true`、`registryReason=null`、`haVersionReason=null`、`areaCount=2`。

## 五、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.8.3
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.8.3
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.8.3

# 0.8.0 真实 HA 适配与排障能力：界面与自检证据

## 一、结论

0.8.0 把区域从 `attributes.area_id` 切换到 HA 区域 / 设备 / 实体注册表解析，注册表不可用时回退为空且同步继续成功；连接设置新增「连接自检」面板与管理员诊断包导出；实时通道改为指数退避重连并在重连后全量补齐；运行日志改为 JSON 行、滚动保存并脱敏。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `packages/ha-client/src/index.ts` | 新增注册表快照、`buildRegistrySnapshot`、`resolveEntityArea`、`reconnectDelay`、`fetchRegistries`、`refreshRegistries`、`fetchVersion`、实时通道状态机与重连回调；REST/WS 区域统一走注册表 |
| `packages/ha-client/test/registries.test.ts` | 新增注册表解析与退避策略单测 |
| `apps/api/src/context.ts` | 注入结构化日志；同步前刷新注册表、写入 `settings.haStatus`；新增 `syncStatus` / `connectionReport` / `runSelfCheck` / `recordHaError`；重连后全量补齐；保存白名单不再重连 |
| `apps/api/src/logger.ts` | 新增 JSON 行日志、滚动与脱敏 |
| `apps/api/src/diagnostics.ts` | 新增诊断包组装与导出前深度脱敏 |
| `apps/api/src/routes.ts` | 新增 `GET /settings/ha/status`、`POST /settings/ha/self-check`、`GET /diagnostics` |
| `apps/api/src/app.ts` / `server.ts` | HTTP 错误与启动日志接入结构化日志 |
| `apps/api/test/ha-connection.test.ts` | 新增假 HA（HTTP + WebSocket）集成测试：区域解析、注册表降级、断线重连全量补齐、模拟自检 |
| `apps/api/test/diagnostics.test.ts` | 新增脱敏、日志滚动、自检接口、诊断导出与权限测试 |
| `apps/web/src/pages/SettingsPage.tsx` | 新增连接自检面板、重新自检、导出诊断包与摘要 |
| `apps/web/src/styles.css` | 新增自检指标与诊断摘要样式 |
| `infra/docker/Dockerfile`、`infra/fnos/app/docker/Dockerfile` | 支持 `IMAGE_TAG` 构建参数与 `HOMEPIVOT_IMAGE_TAG` 环境变量 |
| `README.md` | 0.8.0 更新说明、区域 / 自检 / 诊断用法、版本引用、开发计划章节 |

## 三、验证

- `npm run typecheck`：通过。
- `npm test`：44 个测试文件 / 293 个用例全部通过。
- `npm run gate`：通过，版本 0.8.0。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。
- `npm run smoke:ws`：ready 帧、entity 事件、未登录拒绝均通过。
- 假 HA 集成测试：2 个实体按设备归属解析为「客厅 / 卧室」；注册表命令失败时区域为空且同步仍成功；断开服务端连接后按 40ms 退避重连并再次拉取全量状态。
- 诊断包读回：`format=homepivot-diagnostics`、`database.schemaVersion=5`、`ha.entityCount=4`、`ha.areaCount=3`，响应体不含令牌值。

## 四、界面截图

截图由 `.tmp/ui-check/shoot-080.mjs` 驱动本机 Chrome headless（1440×1080，mock 模式、已同步 4 个实体）取证，读回 `.tmp/ui-check/self-check-080-report.json`。

### 连接自检面板

![连接自检](../releases/homepivot-0.8.0-self-check.png)

- 指标读回：HA 版本 mock；实体 / 区域 4 / 3；最近同步 12/14 01:25；实时通道「模拟模式」；区域注册表「已读取」；运行版本 0.8.0。
- 备注读回：HA 地址 `http://homeassistant.local:8123`；暂无错误记录。

### 诊断包导出

![诊断包](../releases/homepivot-0.8.0-diagnostics.png)

- 摘要读回：版本 0.8.0 · 镜像 未标注 · 数据库 schema v5（5 条迁移）· 最近错误 0 条 · 日志 1 个文件。
- 日志路径：数据目录内 `logs/homepivot.log`。
- 操作提示：诊断包已导出，令牌、密钥等敏感字段已脱敏。

## 五、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.8.0
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.8.0
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.8.0

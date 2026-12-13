# 0.8.0 发布核对清单

版本主题：真实 HA 适配与排障能力——区域注册表同步、连接自检、断线重连全量补齐、结构化日志与诊断包导出。

## 一、功能实现

### 区域映射（真实 HA）

- [x] `packages/ha-client/src/index.ts` 新增 `fetchRegistries()`：短连接 WebSocket 依次调用 `config/area_registry/list`、`config/device_registry/list`、`config/entity_registry/list`，超时 6 秒后关闭
- [x] `buildRegistrySnapshot()` 建立 entity→area：实体自身 `area_id` 覆盖优先，设备 `area_id` 兜底；找不到区域名视为未分配
- [x] REST 全量同步与 WebSocket 增量事件都改用注册表解析区域名称；不再依赖 `/api/states` 的 `attributes.area_id`
- [x] 注册表不可用（非管理员令牌、接口关闭、命令失败、超时、连接失败）时返回 `available=false` 的空快照，同步继续成功、区域为空，并把原因写入自检报告
- [x] mock 模式提供 3 个区域 / 4 个实体的注册表映射，界面行为不变

### 连接自检

- [x] `GET /api/v1/settings/ha/status`（管理员）返回 HA 版本、实体数、区域数、最近同步时间、实时通道状态与最近一次错误
- [x] `POST /api/v1/settings/ha/self-check`（管理员）主动测试连通性、刷新注册表并读取版本，结果写审计
- [x] 同步状态持久化到 `settings.haStatus`，重启后仍可查看最近同步与最近错误
- [x] 连接设置页新增「连接自检」面板，含 6 项指标、地址、注册表不可用原因、最近错误、重试次数，以及「重新自检」按钮

### 断线重连

- [x] 实时通道改为 1s 起指数退避、最长 30s（`reconnectDelay`），鉴权失败（`auth_invalid`）停止重试并标记未授权
- [x] 重连成功后自动刷新注册表并触发一次全量实体同步，补齐 HA 重启期间的变化
- [x] 保存白名单不再重建实时通道，只有地址、令牌或模式变化才重连
- [x] HA 重启场景由假 HA 服务集成测试覆盖：断开连接 → 退避重连 → 全量补齐

### 诊断包与日志

- [x] `apps/api/src/logger.ts`：JSON 行日志，写入数据目录 `logs/homepivot.log`，按 2MB 滚动保留 3 份，内存保留最近 100 条错误
- [x] 脱敏覆盖 `token` / `access_token` / `apiKey` / `password` / `authorization` / `cookie` / `secret` 等键名，以及 Bearer 令牌与内联键值文本
- [x] `GET /api/v1/diagnostics`（管理员）以附件导出：应用版本、镜像标签、运行环境、数据库 schemaVersion 与迁移台账、HA 连接报告、最近错误摘要、日志文件信息、实体/命令/规则/审计计数；导出动作写审计
- [x] 连接设置页新增「导出诊断包」按钮与诊断摘要（版本、镜像、schemaVersion、迁移数、错误数、日志文件数）
- [x] Docker 构建支持 `ARG IMAGE_TAG` 注入 `HOMEPIVOT_IMAGE_TAG`，诊断包可显示镜像标签

## 二、回归验证

- [x] `npm run typecheck` 通过
- [x] `npm test`：44 个测试文件 / 293 个用例全部通过（新增注册表解析 5 例、真实 HA 连接与重连 4 例、日志脱敏/滚动与诊断导出 6 例）
- [x] `npm run gate`：打包门禁通过，版本 0.8.0
- [x] `npm run smoke:ws`：带网关身份连接、entity 事件、未登录拒绝均通过
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过（19 个文件逐项哈希一致）
- [x] 手工回归：mock 同步后设备页 4 个实体区域正常；连接设置「重新自检」返回 4 实体 / 3 区域；诊断包导出成功且响应中不含令牌

## 三、视觉验收

驱动 `.tmp/ui-check/shoot-080.mjs`，读回 `.tmp/ui-check/self-check-080-report.json`。

| 界面 | 截图 | 读回摘要 |
| --- | --- | --- |
| 连接自检面板 | `releases/homepivot-0.8.0-self-check.png` | HA 版本 mock；实体 / 区域 4 / 3；最近同步 12/14 01:25；实时通道「模拟模式」；区域注册表「已读取」；运行版本 0.8.0；HA 地址 `http://homeassistant.local:8123`；暂无错误记录 |
| 诊断包导出 | `releases/homepivot-0.8.0-diagnostics.png` | 摘要「版本 0.8.0 · 镜像 未标注 · 数据库 schema v5（5 条迁移）· 最近错误 0 条 · 日志 1 个文件」；提示「诊断包已导出，令牌、密钥等敏感字段已脱敏」 |

- [x] 自检面板在 1440×1080 下无溢出，指标 3 列换行正常
- [x] 导出诊断包后摘要即时出现，日志路径指向数据卷内 `logs/homepivot.log`
- [x] 实际导出的诊断 JSON 已读回校验：`format=homepivot-diagnostics`、`database.schemaVersion=5`、`ha.mode=mock`，不包含令牌字段

## 四、发布产物

- [x] manifest `version=0.8.0`、`changelog` 首段为 0.8.0（UTF-8 无 BOM + LF）
- [x] `package.json`、workspace 包与 `package-lock.json` 工作区版本 0.8.0，两份 compose 镜像 tag 同步 0.8.0
- [x] README 更新 0.8.0 更新说明、连接自检与诊断用法、版本引用，并新增「开发计划」章节
- [x] FPK：`releases/homepivot_0.8.0_all_20261213.fpk`，435,908 字节，SHA256 `001853c850e38b86b1aab77bebe13d41d483a6d1f237d6076759b3d2ad885737`
- [x] 镜像：`kwink/homepivot:0.8.0` 与 `latest` 多架构（linux/amd64 + linux/arm64），manifest digest `sha256:3c99ff5a3aa3c6c4893a59e71f7f7d3436c9da2d4d4c74cfee72b757b3920717`；amd64 本地 656,215,099 字节、arm64 本地 162,855,887 字节
- [x] 构建方式：分架构 `buildx --load` + `docker push`，再用 `buildx imagetools create` 合成多架构 tag；本机 CLI 直连 `registry-1.docker.io` 走 IPv6 超时，`imagetools` 通过 Docker Desktop 配置的宿主代理（`http://127.0.0.1:7897`）完成，daemon 推送本身正常
- [x] tag `v0.8.0` 推到 github / origin / mirror
- [x] GitHub / Gitee / GitCode 三平台发行版创建成功，附件含 FPK 与两张截图
- [x] 三平台匿名读回 HTTP 200，FPK 大小与 SHA256 与本地一致，截图可下载

## 五、已知边界

- 区域名称来自 HA 注册表；非管理员令牌或未开放注册表接口时区域为空，自身检面板会显示原因，不影响实体同步与控制。
- 诊断包包含运行日志的错误摘要，不含设备明文状态与令牌；导出链接仅管理员可用。
- 本季仍不做浏览器 E2E、多层楼层、3D 打磨、米家直连与备份增强；摄像头本地检测与语音入口仅在 README「开发计划」中标注为规划中。

# 0.8.1 发布核对清单

版本主题：场景一键执行（复用规则动作与命令执行器）与站内事件中心。

## 一、功能实现

### 场景

- [x] 数据库 migration v6 新增 `scenes`（id / name / sort_order / actions / created_at / updated_at）与 `scene_runs`（id / scene_id / scene_name / status / detail / results / created_at）表
- [x] `packages/shared` 新增 `Scene`、`SceneAction`、`SceneRun`、`SceneRunStatus`、`SceneActionResult` 类型
- [x] `apps/api/src/scenes.ts`：动作结构校验（名称 1–60 字、1–20 个动作、实体必须已同步、动作必须受支持）、行映射、执行结果聚合
- [x] `GET/POST /api/v1/scenes`、`PUT/DELETE /api/v1/scenes/:id`、`PUT /api/v1/scenes/order`、`POST /api/v1/scenes/:id/run`、`GET /api/v1/scene-runs`
- [x] 执行逐条调用 `context.executeCommand`，复用白名单与回读判定；全部确认 = 完成、部分确认 = 部分完成、无确认 = 失败；结果写 `scene_runs` 并广播 `scene-run`
- [x] 创建、更新、排序、删除、执行都写审计；成员可查看，仅管理员可管理/执行
- [x] 前端新增「场景」页：创建/编辑表单（设备、动作、参数 JSON）、上移/下移排序、删除、一键执行、执行结果与重载后最近一次结果展示

### 通知

- [x] 数据库 migration 新增 `notifications`（kind / title / detail / entity_id / created_at / read_at）与索引
- [x] `context.notify()` 插入通知、只保留最近 100 条，并通过现有 WebSocket 广播 `notification`
- [x] 事件覆盖：设备进入 unavailable/unknown（离线）、恢复（在线）、门锁变为 unlocked（开锁）、命令被拒绝、规则执行异常
- [x] 首次同步不产生离线/恢复事件，避免升级后刷屏；同一状态重复上报不重复通知
- [x] `GET /api/v1/notifications?limit=`（登录用户）、`POST /api/v1/notifications/read`（登录用户）、`DELETE /api/v1/notifications`（管理员，写审计）
- [x] 前端侧栏「通知」铃铛 + 未读角标 + 面板列表，支持全部已读、管理员清空；收到 `notification` / `notifications-read` / `notifications-cleared` / `resync` 实时更新
- [x] 不做系统级推送，不引入浏览器通知权限

## 二、回归验证

- [x] `npm run typecheck` 通过
- [x] `npm test`：45 个测试文件 / 298 个用例全部通过（新增场景 3 例、通知 2 例；更新 migration 与备份 schemaVersion 断言）
- [x] `npm run gate`：打包门禁通过，版本 0.8.1
- [x] `npm run smoke:ws`：ready 帧、entity 事件、未登录拒绝均通过
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过
- [x] 手工回归：mock 同步 4 个实体，创建 3 个场景，"回家"执行 2/2 回读确认；命令拒绝与规则失败即时出现在通知列表；未读角标 5

## 三、视觉验收

驱动 `.tmp/ui-check/shoot-081.mjs`，读回 `.tmp/ui-check/scenes-notifications-081-report.json`。

| 界面 | 截图 | 读回摘要 |
| --- | --- | --- |
| 场景页 | `releases/homepivot-0.8.1-scenes.png` | 3 个场景：回家（2 动作）/ 影院模式（3 动作）/ 晚安（2 动作）；"回家"最近一次执行「已完成 · 全部动作回读确认（2/2）」；每条动作结果均为「已确认」 |
| 通知中心 | `releases/homepivot-0.8.1-notifications.png` | 未读角标 5；列表 5 条：门锁开启、设备恢复、设备离线、命令拒绝、规则失败；标题与详情包含实体/规则名称与原因 |

- [x] 场景页 1440×1080 三列布局正常，执行结果展开后卡片不溢出
- [x] 通知面板在侧栏右侧固定定位，列表滚动正常，类型徽标与未读底色可区分
- [x] 通知全部由真实事件链路产生（门锁三项为截图环境直写同结构事件，真实环境由 HA 状态推送触发）

## 四、发布产物

- [x] manifest `version=0.8.1`、`changelog` 首段为 0.8.1（UTF-8 无 BOM + LF）
- [x] `package.json`、workspace 包与 `package-lock.json` 工作区版本 0.8.1，两份 compose 镜像 tag 同步 0.8.1
- [x] README 更新 0.8.1 更新说明、场景与通知用法、版本引用、开发计划
- [x] FPK：`releases/homepivot_0.8.1_all_20261213.fpk`，444,373 字节，SHA256 `31979d0a50a44ff2530946fc243e9f47fceaf3d0cf2e6b6929b21ea238c2e617`
- [x] 镜像：`kwink/homepivot:0.8.1` 与 `latest` 多架构（linux/amd64 + linux/arm64），manifest digest `sha256:afc8ff65fdf8d9d16d18c7ea941c45c9fa609272b57a87d392411f66e9169166`
- [x] 构建方式：分架构 `buildx --load` + `docker push`；`buildx imagetools create` 通过宿主代理（`http://127.0.0.1:7897`）合成多架构 tag
- [x] tag `v0.8.1` 推到 github / origin / mirror
- [x] GitHub / Gitee / GitCode 三平台发行版创建成功，附件含 FPK 与两张截图
- [x] 三平台匿名读回 HTTP 200，FPK 大小与 SHA256 与本地一致，截图可下载
- [x] `releases/` 只保留 0.8.1 FPK，旧版 FPK 已清理，历史截图保留

## 五、已知边界

- 场景与通知属于 0.8.1 新增数据，备份导出暂不包含这两类数据；导入备份不会删除已有场景与通知。
- 通知为全局共享的站内事件流，「全部已读」会影响所有账号看到的未读状态；清空仅管理员可用。
- 本季仍不做浏览器 E2E、多层楼层、3D 打磨、米家直连；摄像头本地检测与语音入口仍为规划项。

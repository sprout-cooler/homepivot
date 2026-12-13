# 0.8.1 场景与站内通知：界面与执行证据

## 一、结论

0.8.1 新增场景对象与一键执行，动作复用规则动作和命令执行器，执行逐条回读并写入执行记录与审计；新增站内事件中心，覆盖设备离线/恢复、规则执行失败、门锁开启与命令被拒绝，通过现有 WebSocket 推送未读通知，支持全部已读与管理员清空，只保留最近 100 条。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `packages/shared/src/index.ts` | 新增 `Scene`、`SceneAction`、`SceneRun`、`SceneActionResult`、`SceneRunStatus`、`NotificationEvent`、`NotificationList`、`NotificationKind` |
| `packages/storage/src/index.ts` | `SCHEMA_VERSION` 升至 6，新增 `scenes` / `scene_runs` / `notifications` 表与索引 |
| `apps/api/src/scenes.ts` | 新增场景输入校验、行映射、执行结果聚合 |
| `apps/api/src/context.ts` | 新增场景 CRUD/排序/执行、场景执行记录、通知插入与保留上限、通知已读/清空；设备离线/恢复、门锁开启、命令拒绝、规则失败接入通知 |
| `apps/api/src/routes.ts` | 新增场景与通知接口，含管理员权限与审计 |
| `apps/api/test/scenes-notifications.test.ts` | 新增场景 CRUD/排序/执行/校验、通知生成/已读/清空/保留上限测试 |
| `apps/web/src/pages/ScenesPage.tsx` | 新增场景页：创建/编辑、动作编辑、排序、删除、一键执行与结果展示 |
| `apps/web/src/components/NotificationsBell.tsx` | 新增通知铃铛、未读角标、面板列表、全部已读与清空 |
| `apps/web/src/App.tsx`、`components/ui.tsx`、`styles.css` | 增加场景导航、通知入口、场景与通知样式 |
| `README.md` | 0.8.1 更新说明、场景与通知用法、版本引用、开发计划 |
| `apps/api/test/backup-migration.test.ts`、`layout-furniture.test.ts`、`diagnostics.test.ts` | schemaVersion 6 断言更新 |

## 三、验证

- `npm run typecheck`：通过。
- `npm test`：45 个测试文件 / 298 个用例全部通过。
- `npm run gate`：通过，版本 0.8.1。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。
- 场景测试：CRUD、排序、编辑、执行完成、未授权动作执行失败、成员只读、校验失败 400、审计记录齐全。
- 通知测试：首次同步不产生通知；离线/恢复/开锁/命令拒绝/规则失败各生成一条；未读 5 → 全部已读 0；成员不能清空；写入 105 条后只保留最近 100 条。
- 假 HA 集成测试与 0.8.0 保持一致，断线重连全量补齐未受影响。

## 四、界面截图

截图由 `.tmp/ui-check/shoot-081.mjs` 驱动本机 Chrome headless（1440×1080，mock 模式）取证，读回 `.tmp/ui-check/scenes-notifications-081-report.json`。

### 场景页

![场景页](../releases/homepivot-0.8.1-scenes.png)

- 场景读回：回家（2 个动作）、影院模式（3 个动作）、晚安（2 个动作）。
- 执行结果读回：「已完成 · 全部动作回读确认（2/2 个动作回读确认）」。
- 动作结果：客厅窗帘 `cover.open_cover` 已确认；客厅灯 `light.turn_on` 已确认。

### 通知中心

![通知中心](../releases/homepivot-0.8.1-notifications.png)

- 未读角标：5。
- 列表读回 5 条：门锁开启、设备恢复、设备离线、命令拒绝、规则失败。
- 详情包含 `lock.front` 状态变化、`fan.bedroom` 不在允许列表、规则「调光联动（演示失败）」动作与目标域不匹配等原因。
- 门锁离线/恢复/开启三项在截图中由同结构站内事件写入（截图环境无锁实体），真实环境由 HA 状态推送触发。

## 五、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.8.1
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.8.1
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.8.1

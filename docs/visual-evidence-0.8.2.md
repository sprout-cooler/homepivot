# 0.8.2 备份增强：界面与调度证据

## 一、结论

0.8.2 把备份从手动导出扩展为服务端自动备份：周期、保留份数与保存目录可配置，目录先校验再落配置，备份列表支持恢复与删除，恢复需二次确认；所有备份 / 恢复 / 删除 / 设置变更写审计，界面明确提示备份包含本地账号密码摘要。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `packages/shared/src/index.ts` | 新增 `BackupSchedule`、`BackupSettings`、`BackupFileInfo`、`BackupOverview` 类型 |
| `apps/api/src/backup-files.ts` | 新增备份文件命名 / 解析、目录合法性校验与写探针、列表、清理、读取、删除、下次运行时间计算 |
| `apps/api/src/context.ts` | 新增备份配置读写、概览、设置保存、立即备份、恢复、删除、到期检查；全部审计与日志 |
| `apps/api/src/routes.ts` | 新增 `GET/POST /api/v1/backups`、`PUT /api/v1/backups/settings`、恢复与删除接口 |
| `apps/api/src/server.ts` | 启动后 5 秒检查一次，之后每分钟检查自动备份是否到期 |
| `apps/api/test/backup-schedule.test.ts` | 新增 12 例：目录校验、错误配置保留、参数校验、立即备份/列表/删除、保留份数清理、周期调度、恢复与权限 |
| `apps/web/src/pages/SettingsPage.tsx` | 备份面板增加周期 / 间隔 / 保留份数 / 目录设置、安全提示、立即备份、备份列表、恢复二次确认与删除 |
| `apps/web/src/styles.css` | 备份设置网格、列表行与操作按钮样式 |
| `README.md` | 0.8.2 更新说明、自动备份与恢复用法、版本引用、开发计划 |

## 三、验证

- `npm run typecheck`：通过。
- `npm test`：46 个测试文件 / 310 个用例全部通过。
- `npm run gate`：通过，版本 0.8.2。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。
- 目录校验：相对路径、`/tmp`、`/proc`、`..` 越界、根目录与文件路径全部被拒绝；合法目录自动创建且探针不残留。
- 配置保留：保存合法目录后，再用 `/tmp/homepivot` 保存会返回 400，读取仍为原目录与原保留份数。
- 调度：自定义 6 小时间隔，上次运行 7 小时前 → 立即生成自动备份并刷新下次时间；未到期不重复；每天 25 小时、每周 8 天会补一次；关闭后不执行。
- 保留份数：连续创建 3 份、保留 2 份时最旧文件被删除，手动与自动备份都生效。
- 恢复：未提交 `confirm` 返回 400；确认后规则恢复、账号 / 户型 / 规则被替换，审计出现 `backup/restore` 且包含备份文件名。
- 权限：成员读取、创建、恢复均 403。

## 四、界面截图

截图由 `.tmp/ui-check/shoot-082.mjs` 驱动本机 Chrome headless（1440×1080，mock 模式）取证，读回 `.tmp/ui-check/backup-082-report.json`。

### 备份面板与列表

![备份面板](../releases/homepivot-0.8.2-backup.png)

- 设置读回：自动备份周期「每天」、保留份数 3、保存目录留空（使用数据卷内 `backups`）。
- 安全提示读回：「备份文件包含本地账号密码摘要，建议保存在 NAS 私有目录，不要放在公开共享目录或网盘同步目录。」
- 列表读回：3 条手动备份，均为来源版本 0.8.2、991 B，包含完整路径、创建时间、恢复与删除按钮。
- 顶部提示：目录为 `<数据卷>/backups`，上次运行 12/14 02:14，下次自动备份 12/15 02:14。

## 五、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.8.2
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.8.2
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.8.2

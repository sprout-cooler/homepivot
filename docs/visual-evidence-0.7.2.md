# 0.7.2 回滚实体来源能力：界面与数据结构回到 0.7.0

## 一、结论

0.7.1 引入的「实体来源」维度被整体撤销。设备页、白名单、户型设备选择器与规则实体选择器不再显示、分组或筛选来源；后端不再读取 HA 实体注册表，实体结构与持久化回到 0.7.0。实体 ID、布局、规则、白名单与审计中的既有引用不受影响。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `apps/web/src/entity-sources.ts` | 删除 |
| `apps/web/test/entity-sources.test.ts` | 删除 |
| `apps/web/src/pages/EntitiesPage.tsx` | 移除来源字段、来源筛选条、来源分组与卡片来源文案，恢复单一网格 |
| `apps/web/src/pages/SettingsPage.tsx` | 移除来源筛选、来源分组与徽标，白名单恢复平铺列表 |
| `apps/web/src/pages/LayoutPage.tsx` | 移除来源筛选与 `optgroup`，恢复单一下拉；检查器移除来源 chip |
| `apps/web/src/pages/RulesPage.tsx` | 移除来源筛选与分组选项，恢复平铺选项 |
| `apps/web/src/styles.css` | 移除来源分组与徽标样式 |
| `packages/shared/src/index.ts` | 移除 `EntitySource` 与 `Entity.source` |
| `packages/ha-client/src/index.ts` | 移除注册表解析/回退/读取与 mock 来源字段 |
| `packages/ha-client/test/entity-source.test.ts` | 删除 |
| `apps/api/src/context.ts` | 移除注册表刷新与 `settings.entitySources` 写入 |
| `apps/api/src/routes.ts` | `GET /api/v1/entities` 恢复 0.7.0 字段集 |
| `apps/api/test/core.test.ts` | 移除来源断言 |

## 三、回退核对

- 前端：全仓检索 `entity-sources`、`filterBySource`、`groupBySource`、`listSources`、`sourceLabel` 均无结果。
- 后端：`parseEntityRegistry`、`inferEntitySource`、`resolveEntitySource`、`refreshEntityRegistry`、`EntitySource`、`entitySources` 均无结果。
- 数据：未新增表或列，未执行迁移，`settings` 中不再写入来源键；数据库 schemaVersion 仍为 5，备份与恢复格式与 0.7.0 相同。
- mock：4 个实体恢复 0.7.0 字段，状态变化与指令回读行为不变。

## 四、验证

- `npm run typecheck`：通过。
- `npm test`：41 个测试文件 / 277 个用例全部通过（与 0.7.0 一致）。
- `npm run gate`：通过，版本 0.7.2。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。
- 手工回归：实体同步、设备页、白名单勾选与保存、户型添加设备落点、规则条件/动作选择器、mock 数据均正常。

## 五、改前 / 改后

改前截图来自 0.7.1 发行版附件，改后截图由 `.tmp/ui-check/shoot-072.mjs` 重新取证，读回 `.tmp/ui-check/sources-removed-report.json`。

| 界面 | 改前（0.7.1） | 改后（0.7.2） |
| --- | --- | --- |
| 设备页 | `releases/homepivot-0.7.1-devices-by-source.png` | `releases/homepivot-0.7.2-devices-after.png` |
| 目标白名单 | `releases/homepivot-0.7.1-whitelist-by-source.png` | `releases/homepivot-0.7.2-whitelist-after.png` |

读回摘要：

- 设备页：4 张卡片；`.source-group`、`.source-badge`、`.source-filter-bar`、`.source-domain` 命中数合计 0；卡片文案为「走廊 · 温控 / 客厅 · 窗帘 / 卧室 · 风扇 / 客厅 · 灯光」；筛选为「全部 4 / 温控 1 / 窗帘 1 / 风扇 1 / 灯光 1」。
- 白名单：4 个列表项；来源相关 DOM 命中数 0；摘要「已选择 2 个目标，仅勾选的实体允许被控制。」；已选 `cover.window`、`light.living`。

## 六、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.7.2
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.7.2
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.7.2

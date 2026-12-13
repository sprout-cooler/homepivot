# 0.7.1 实体来源：按 HA 集成域名分组与筛选

## 一、需求与结论

本次只做「来源」维度，不做米家直连、不做多服务开关：

1. 来源来自 Home Assistant 实体注册表（WebSocket `config/entity_registry/list`），按 `entity_id` 取集成域名（`platform`），同步时一并拉取并随实体返回。
2. 注册表不可用或缺项时回退 `unknown`，或用 `entity_id` 前缀推断（`sun` / `person` / `group`），不报错中断同步。
3. 来源是只读派生值，不写入布局、规则、白名单与备份；`entityId` 格式不变，既有引用全部保持有效。
4. 设备页、目标白名单、户型「添加设备落点」、规则条件与动作实体选择器都按来源分组并可筛选；常见集成显示中文标签，未收录来源显示原始域名。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `packages/shared/src/index.ts` | 新增 `EntitySource`，`Entity.source` 为可选只读字段 |
| `packages/ha-client/src/index.ts` | 新增 `UNKNOWN_SOURCE`、`parseEntityRegistry`、`inferEntitySource`、`resolveEntitySource`；新增 `refreshEntityRegistry()`（一次性 WS 会话请求注册表，超时/无权限整体回退）；`fetchStates` 与 state_changed 事件都带来源；mock 种子带来源 |
| `apps/api/src/context.ts` | `syncEntities()` 先刷新注册表，再把 `entity_id → 来源` 写入 `settings.entitySources`（不新增列、不动备份） |
| `apps/api/src/routes.ts` | `GET /api/v1/entities` 按 `entitySources` 回填 `source`，缺项 `unknown` |
| `apps/web/src/entity-sources.ts`（新增） | 中文标签映射、来源排序、`listSources` / `filterBySource` / `groupBySource` / `entitySource` |
| `apps/web/src/pages/EntitiesPage.tsx` | 设备页按来源分组，新增来源筛选与来源文案 |
| `apps/web/src/pages/SettingsPage.tsx` | 白名单按来源分组，新增来源筛选（与类型筛选、搜索联动） |
| `apps/web/src/pages/LayoutPage.tsx` | 设备下拉按来源 `optgroup`，新增来源筛选；属性检查器显示来源 |
| `apps/web/src/pages/RulesPage.tsx` | 条件/动作实体下拉按来源分组，新增「实体来源筛选」，已选实体保留 |
| `apps/web/src/styles.css` | 来源分组、来源徽标与域名样式 |
| `packages/ha-client/test/entity-source.test.ts`（新增） | 注册表解析、缺项回退、mock 来源、注册表不可用 |
| `apps/web/test/entity-sources.test.ts`（新增） | 标签、筛选、分组、未知来源合并 |
| `apps/api/test/core.test.ts` | 同步后实体带来源，状态变化后来源保留 |

## 三、注册表解析与回退

- 解析：只接受 `{ entity_id, platform }` 均为非空字符串的条目，`entity_id` 去空格；非数组、`null`、字符串等输入返回空映射。
- 回退：注册表命中 → 集成域名；缺项 → `sun` / `person` / `group` 按 `entity_id` 前缀推断，其余 `unknown`。
- 不可用：`refreshEntityRegistry()` 捕获连接、鉴权、超时与结果错误，返回 `false` 并保留上一次缓存；同步流程继续执行，界面显示旧来源或「未知来源」。
- 持久化：来源写入 `settings` 键 `entitySources`，不进 `entities` 表结构，因此数据库 schemaVersion 仍为 5，备份内容与 0.7.0 一致。

## 四、界面行为

| 位置 | 分组 | 筛选 |
| --- | --- | --- |
| 设备页 | 按来源分区，组头显示中文标签、原始域名与设备数 | 「全部来源 + 各来源」按钮，计数随类型筛选变化 |
| 连接设置 · 目标白名单 | 按来源分区，保留已选勾选状态 | 来源按钮 + 类型 + 搜索三重筛选，切换类型时自动回到「全部来源」 |
| 户型 · 添加设备落点 | 设备下拉按来源 `optgroup` | 「来源」下拉先缩小范围，过滤后自动选中首个可用设备 |
| 规则 · 条件与动作 | 两个实体下拉都按来源 `optgroup` | 「实体来源筛选」；已选实体即使被筛掉仍作为单独选项保留 |

标签：`xiaomi_miio` / `xiaomi_miot` → 小米米家，`mqtt` → MQTT，`zha` / `zigbee2mqtt` / `deconz` → Zigbee（ZHA / Z2M / deCONZ），`tuya` → 涂鸦智能，`esphome`、`shelly`、`hue`、`matter`、`homekit_controller`、`switchbot`、`aqara` 等常见集成均有中文标签；未收录域名显示原始域名；`unknown` 显示「未知来源」。

## 五、自动化验证

- `npm run typecheck`：通过。
- `npm test`：43 个测试文件 / 289 个用例全部通过。
- `npm run gate`：打包门禁通过，版本 0.7.1。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。

## 六、视觉证据

驱动：无头 Chrome + CDP，脚本 `.tmp/ui-check/shoot-sources.mjs`，状态读回 `.tmp/ui-check/sources-report.json`。取证环境为模拟 HA（4 个实体，来源分别为小米米家 / MQTT / Zigbee（ZHA）/ 涂鸦智能），白名单勾选 `light.living` 与 `cover.window`。

| 截图 | 内容 |
| --- | --- |
| `.tmp/ui-check/shots/sources-devices-light.png` | 亮色 · 设备页 4 个来源分组与来源筛选条 |
| `.tmp/ui-check/shots/sources-devices-filter-mqtt.png` | 亮色 · 选择 MQTT 后仅剩卧室风扇 |
| `.tmp/ui-check/shots/sources-devices-dark.png` | 暗色 · MQTT 筛选下的来源分组、来源徽标与筛选条 |
| `.tmp/ui-check/shots/sources-whitelist-light.png` | 亮色 · 目标白名单按来源分组，已选状态正确 |

读回摘要：设备页 4 组（小米米家 / MQTT / Zigbee（ZHA）/ 涂鸦智能，各 1 台），筛选 MQTT 后 1 组 1 台；白名单 4 组，已选 2 个目标（`light.living`、`cover.window`）。真实 HA 的注册表读取与真实集成来源需接入真实环境后复核。

## 七、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.7.1
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.7.1
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.7.1

三平台附件均为 `homepivot_0.7.1_all_20261213.fpk`、`homepivot-0.7.1-devices-by-source.png`、`homepivot-0.7.1-whitelist-by-source.png`。

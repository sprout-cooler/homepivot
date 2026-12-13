# 0.7.2 发布核对清单

版本主题：整体回滚 0.7.1 的实体来源能力，界面与数据结构回到 0.7.0 形态。

## 一、代码回退

### 前端

- [x] 删除 `apps/web/src/entity-sources.ts` 与 `apps/web/test/entity-sources.test.ts`
- [x] `EntitiesPage.tsx` 移除来源字段、来源筛选条、来源分组与卡片来源文案，恢复单一设备网格与「全部 + 类型」筛选
- [x] `SettingsPage.tsx` 移除来源筛选、来源分组与来源徽标，白名单恢复平铺列表
- [x] `LayoutPage.tsx` 移除来源筛选下拉与 `optgroup` 分组，恢复单一下拉；属性检查器移除来源 chip
- [x] `RulesPage.tsx` 移除「实体来源筛选」与分组选项，条件/动作恢复平铺选项与已选实体兜底
- [x] `styles.css` 移除来源分组、徽标、域名与白名单分组样式
- [x] 全量检索确认前端无 `entity-sources` / `filterBySource` / `groupBySource` / `listSources` / `sourceLabel` 残留

### 后端与数据

- [x] `packages/shared/src/index.ts` 移除 `EntitySource` 与 `Entity.source`
- [x] `packages/ha-client/src/index.ts` 移除 `UNKNOWN_SOURCE`、`parseEntityRegistry`、`inferEntitySource`、`resolveEntitySource`、`refreshEntityRegistry`、`requestEntityRegistry` 与注册表缓存
- [x] mock 4 个实体恢复无来源字段
- [x] 删除 `packages/ha-client/test/entity-source.test.ts`
- [x] `apps/api/src/context.ts` 移除注册表刷新与 `settings.entitySources` 写入
- [x] `apps/api/src/routes.ts` `GET /api/v1/entities` 恢复 0.7.0 字段集
- [x] `apps/api/test/core.test.ts` 移除来源断言
- [x] 无残留引用；数据库 schemaVersion 仍为 5，备份结构不变，实体 ID 与布局/规则/白名单/审计引用不变

## 二、回归验证

- [x] `npm run typecheck` 通过
- [x] `npm test`：41 个文件 / 277 个用例通过（与 0.7.0 用例数一致）
- [x] 实体同步：mock 4 个实体同步成功，设备页展示 4 张卡片
- [x] 设备页：类型筛选 4 类正常，卡片文案仅「区域 · 类型」
- [x] 白名单：搜索、类型筛选、勾选与保存正常，已选 `light.living` / `cover.window`
- [x] 户型：设备下拉恢复平铺，可正常添加设备落点
- [x] 规则：条件与动作选择器恢复平铺选项，已选实体兜底保留
- [x] mock 数据：模拟状态变化与指令回读正常（现有用例覆盖）
- [x] `npm run gate`：打包门禁通过，版本 0.7.2
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过

## 三、视觉验收（改前 / 改后）

改前取自 0.7.1 发布附件，改后为本版本重新取证。驱动 `.tmp/ui-check/shoot-072.mjs`，读回 `.tmp/ui-check/sources-removed-report.json`。

| 界面 | 改前 | 改后 |
| --- | --- | --- |
| 设备页 | `releases/homepivot-0.7.1-devices-by-source.png`：4 个来源分组 + 来源筛选条 + 卡片来源文案 | `releases/homepivot-0.7.2-devices-after.png`：单一网格，无来源 UI |
| 目标白名单 | `releases/homepivot-0.7.1-whitelist-by-source.png`：4 个来源分组 + 来源筛选条 | `releases/homepivot-0.7.2-whitelist-after.png`：平铺列表，无来源 UI |

- [x] 设备页读回：4 张卡片，来源相关 DOM 数为 0，卡片文案为「走廊 · 温控 / 客厅 · 窗帘 / 卧室 · 风扇 / 客厅 · 灯光」
- [x] 白名单读回：4 个列表项，来源相关 DOM 数为 0，已选 2 个目标
- [x] 暗色设备页同样无来源 UI（`.tmp/ui-check/shots/0.7.2-devices-after-dark.png`，不随发行版附出）

## 四、发布产物

- [x] manifest `version=0.7.2`、`changelog` 首段为 0.7.2（UTF-8 无 BOM + LF）
- [x] `package.json`、workspace 包与 `package-lock.json` 工作区版本 0.7.2，两份 compose 镜像 tag 同步 0.7.2
- [x] FPK：`releases/homepivot_0.7.2_all_20261213.fpk`，426,193 字节，SHA256 `4E7E5F895EC33AF56851C78B88760385832A2AB8B76411B6797CC11184545CBF`
- [x] 镜像：`kwink/homepivot:0.7.2` 与 `latest` 多架构（linux/amd64 + linux/arm64），manifest digest `sha256:5a2410859061311ae0623e2f4b49dbc7c46cd562927d0d69791f708372f6a5f0`；沿用 0.7.1 的分架构 `--load` + `docker push` + `buildx imagetools create` 代理合成方式
- [x] tag `v0.7.2` 推到 github / origin / mirror（提交 `a573a0e`）
- [x] GitHub / Gitee / GitCode 三平台发行版创建成功（Gitee id=1448679），附件含 FPK 与两张改后截图
- [x] 三平台匿名读回 HTTP 200，FPK 均为 426,193 字节，SHA256 与本地一致；改后截图 HEAD 200
- [x] `releases/` 只保留 0.7.2 FPK（已清理 0.7.1 FPK，保留 0.7.1 改前截图作对照）

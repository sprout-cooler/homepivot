# 0.7.1 发布核对清单

版本主题：实体「来源」维度——来源取自 HA 实体注册表，设备页、白名单、户型设备选择器与规则实体选择器按来源分组与筛选。

## 一、代码与文档

- [x] `packages/shared/src/index.ts` 新增 `EntitySource` 与只读派生字段 `Entity.source`（不写入布局、规则、白名单与备份）
- [x] `packages/ha-client/src/index.ts` 新增 `parseEntityRegistry` / `inferEntitySource` / `resolveEntitySource`；`refreshEntityRegistry()` 通过 WebSocket `config/entity_registry/list` 拉取，失败保留旧缓存并返回 `false`，不中断同步
- [x] 注册表缺项回退：`sun` / `person` / `group` 按 `entity_id` 前缀推断，其余为 `unknown`
- [x] mock 模式 4 个实体分别带 `xiaomi_miio` / `mqtt` / `tuya` / `zha` 来源，状态变化与回读不丢来源
- [x] `apps/api/src/context.ts` 同步时写入 `settings.entitySources`，实体表与备份结构不变（schemaVersion 仍为 5）
- [x] `apps/api/src/routes.ts` `GET /api/v1/entities` 随实体返回 `source`，缺项为 `unknown`
- [x] 新增 `apps/web/src/entity-sources.ts`：中文标签、来源排序、`listSources` / `filterBySource` / `groupBySource`
- [x] `apps/web/src/pages/EntitiesPage.tsx` 设备页按来源分组并新增来源筛选（与类型筛选联动）
- [x] `apps/web/src/pages/SettingsPage.tsx` 目标白名单按来源分组并新增来源筛选
- [x] `apps/web/src/pages/LayoutPage.tsx` 「添加设备落点」新增来源筛选，设备下拉按来源 `optgroup` 分组，属性检查器显示来源
- [x] `apps/web/src/pages/RulesPage.tsx` 条件与动作实体下拉按来源分组，新增「实体来源筛选」，已选实体不会被筛掉
- [x] `apps/web/src/styles.css` 来源分组标题、来源徽标与域名样式
- [x] `README.md` 更新说明新增 0.7.1 行，并同步「HA 接入与设备控制」「查看与控制设备」「2D 户型布置」「规则」使用说明
- [x] 新增 `docs/visual-evidence-0.7.1.md`

## 二、测试门禁

- [x] `npm run typecheck` 通过
- [x] `npm test`：43 个文件 / 289 个用例通过
- [x] 注册表解析：合法条目提取、空白/缺字段/非对象条目忽略、非数组返回空映射
- [x] 缺项回退：注册表命中、`sun` / `person` / `group` 前缀推断、其余 `unknown`
- [x] mock 数据：4 个实体来源正确，`setMockState` 与回读保留来源
- [x] 注册表不可用：真实模式缺地址时 `refreshEntityRegistry()` 返回 `false` 而非抛错
- [x] API：同步后 `GET /entities` 返回来源，状态变化后来源仍保留
- [x] 前端纯函数：中文标签、未知域名原样显示、`unknown` 合并计数、筛选与分组顺序
- [x] `npm run gate`：打包门禁通过，版本 0.7.1
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过

## 三、视觉验收

- [x] 亮色设备页：4 个来源分组（小米米家 / MQTT / Zigbee（ZHA）/ 涂鸦智能），来源筛选按钮计数正确（`.tmp/ui-check/shots/sources-devices-light.png`）
- [x] 来源筛选：选 MQTT 后只剩 1 组 1 台设备（`.tmp/ui-check/shots/sources-devices-filter-mqtt.png`）
- [x] 暗色设备页：MQTT 筛选下的分组与来源标签正常（`.tmp/ui-check/shots/sources-devices-dark.png`）
- [x] 亮色白名单：4 个来源分组、来源筛选可见、已勾选 `light.living` / `cover.window`（`.tmp/ui-check/shots/sources-whitelist-light.png`）
- [x] 状态读回：分组标签、域名、设备数、卡片来源文案与白名单勾选均正确（`.tmp/ui-check/sources-report.json`）

## 四、发布产物

- [x] manifest `version=0.7.1`、`changelog` 首段为 0.7.1（UTF-8 无 BOM + LF）
- [x] `package.json` 与 workspace 包版本 0.7.1，`package-lock.json` 工作区版本同步，两份 compose 镜像 tag 同步 0.7.1
- [x] FPK：`releases/homepivot_0.7.1_all_20261213.fpk`，429,415 字节，SHA256 `E1A462C6DD045FB3C03CEEF2E2F7733EBF3C4187684DD6B756BC077B30D46D04`
- [x] 镜像：`kwink/homepivot:0.7.1` 与 `latest` 多架构（linux/amd64 + linux/arm64），manifest digest `sha256:f4ade1a54322c42bf1aa67d57a7191033126d5ca079761ef5b9cf35e905aefb5`；`buildx --push` 直连 `auth.docker.io` 被网络拦截，改为分架构 `--load` + `docker push` 临时 tag，再用 `buildx imagetools create` 代理合成 manifest list
- [x] tag `v0.7.1` 推到 github / origin / mirror（提交 `7d7a485`）
- [x] 三平台发行版创建成功：GitHub（release id=480584878）、Gitee（id=1448546）、GitCode（tag=v0.7.1）
- [x] 三平台附件含 FPK 与 `homepivot-0.7.1-devices-by-source.png`、`homepivot-0.7.1-whitelist-by-source.png`
- [x] 三平台匿名读回 HTTP 200，FPK 均为 429,415 字节，SHA256 与本地一致；截图附件 HEAD 200
- [x] `releases/` 只保留 0.7.1（已清理 0.7.0 FPK）

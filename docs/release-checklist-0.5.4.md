# 0.5.4 发布核对清单

| 项 | 结果 |
|---|---|
| 版本 | 0.5.4 |
| 提交 | `863209fc96aaf82aa7a45f46b2068badfb1a69bb` |
| tag | 注解 tag `v0.5.4` = `ddc8e973ca74fb698db81dd69cff1edf941c984f`，指向上述提交 |
| manifest | `infra/fnos/manifest` 中 `version=0.5.4`，changelog 已置顶本次说明 |
| 布局格式 | `layoutFormat` 4，`features` 增加 `walls`；旧前端保存带墙图的布局会被拒绝，避免共享墙被覆盖 |
| 备份 | `SCHEMA_VERSION` 仍为 5（无新增 migration），备份能力列表不变 |
| FPK | `releases/homepivot_0.5.4_all_20261211.fpk`，400,399 B，SHA256 `0BC770202CE519259C521368356CF13E371D9A3A9DD09ED77DEB15BCC6CD275F` |
| 镜像 tag | `kwink/homepivot:0.5.4` 与 `kwink/homepivot:latest`（由 `build-fpk` 写入 manifest 与两份 compose） |

## 门禁

- `npm run build:fpk -- --rebuild`：通过（web 构建 + typecheck + FPK 签名与回读校验）。
- `npm run gate`：通过（0.5.4）。
- `npm run typecheck`：通过（api + web）。
- `npm test`：32 个测试文件、226 条用例全部通过。
- `npm run smoke:ws`：通过（ready 帧、entity 事件、未登录拒绝）。
- FPK 签名与 checksums 回读：19 个文件逐项哈希一致，证书指纹 `0429043f4885d12c…`，`cmd/*` 为 UTF-8 无 BOM + LF，manifest 版本 0.5.4。
- 镜像清单匿名读回：index `sha256:2555da5790994ecf1fb55e1047f20b80d56300704da29310e9767d91421edbf8`，
  - `linux/amd64` → `sha256:1e9c172fbe3a7cd55dfa46468e976f3290ba6090f67a1302b5af0bbe98dff929`
  - `linux/arm64` → `sha256:5645b308c7b62700a0bc5be45c9700692853cab48fda863d7daf50a3ac54ad06`
  - 另有 2 个 attestation 清单；`latest` 与 `0.5.4` 指向同一 index。

## 本次覆盖

- 墙体一等对象：`packages/shared` 新增 `LAYOUT_FORMAT_WALLS`（4）、`LAYOUT_FEATURE_WALLS`、`LayoutWallNode` / `LayoutWallEdge` / `LayoutWallGraphState`，`LayoutRoom.wallIds` 改为引用边界墙闭环，`FloorLayout.wallNodes` / `walls` 持久化唯一一份墙体几何；一条墙记录两端节点、单段墙厚与两侧 `roomIds`，相邻房间共享同一段墙。
- 迁移与水合：`migrateLayoutToWallGraph` 复用 `buildLayoutWalls` 的端点量化、共线合并与 T 型切分结果生成节点与墙段，并把每个房间的边界原子段按端点邻接串成有序闭环；闭环断裂时保留原轮廓并给出警示。`hydrateLayoutWalls` 把节点坐标还原成带法向与长度的可渲染墙段，`layoutWallsFor` 为没有 `wallIds` 的新增房间派生补齐，保证 2D 与 3D 看到同一份墙。
- 拖动联动：`syncRoomsWithWalls` 由墙图回推房间轮廓与包围盒；`translateWallNodes` 平移共享节点并按画布夹取；`mergeWallNodes` 按 ID 升序聚类合并容差内的节点并把重合墙段去重。2D 房间拖动、四角缩放与顶点编辑改为移动共享节点，邻接房间边界随墙一起变形，不再出现缝隙、双墙或穿墙；顶点增删后重建墙图重新去重。
- 保存拦截：`validateLayoutWallGraph` 校验节点引用、墙端悬空与房间闭环，`findRoomOverlaps` 收敛原 `buildLayoutWalls` 内的重叠判定；`apps/api` 的 `POST/PUT /api/v1/layout` 在 `schemaVersion` 校验后先做墙图完整性校验，再做房间重叠拦截（`400 LAYOUT_ROOM_OVERLAP`），并新增 `walls` 能力门禁（`409 LAYOUT_FEATURES_MISSING`），format 提升到 4。
- 交互修正：户型页新增「吸附到相邻墙」按钮，用 `mergeWallNodes`（8px 容差）把错位节点并成共享节点，提示合并数量与剩余重叠处数；保存前重叠会在工具栏读数列出并阻止保存。
- 渲染：2D 改用 `layoutWallsFor(layout)` 只绘制一份墙，墙带两端按阳角 / T 型统一外扩收口；门窗仍按 `wallId` 挂墙，迁移后洞口与门扇、窗符号保持原位置；3D 与 SVG 轴测继续消费派生后的 `points` / 墙图，表现不变。
- 测试：新增 `packages/shared/test/wall-graph.test.ts`（8 例：迁移闭环与共享墙去重、水合法向、同步轮廓、节点平移夹取、节点合并、悬空与断环校验、重叠检测），新增 `apps/api/test/layout-walls.test.ts`（4 例：墙图保存回读、旧格式自动迁移、重叠拒绝、缺 `walls` 能力拒绝）。

## 视觉与交互验证

对照图用临时 harness 渲染同一份 6 房间布局，改动完成后 harness（`apps/web/harness-walls.html`、`apps/web/src/harness-walls.tsx`）与调试脚本已删除，vite 已停止。

| 对比 | 结果 | 文件 |
|---|---|---|
| 改前（0.5.3 派生墙） | 每间房各画各的边，相邻墙生成两段，红色标出 21 段重复墙线 | `.tmp/visual-0.5.4/walls-compare.png` 第 1 栏 |
| 改后（共享墙图） | 19 段单墙，相邻房间共用一段，无红色双墙 | 同图第 2 栏 |
| 拖动房间 | 拖动共享墙角 30px，邻接房间边界跟随变形，无缝隙、无双墙 | 同图第 3 栏 |
| 重叠拦截 | 房间重叠区域红色虚线高亮，提示 `LAYOUT_ROOM_OVERLAP` | 同图第 4 栏 |

说明：改前图里左右相邻房间之间有两条平行墙线，同一堵墙被画了两遍；改后只保留一条居中墙线，墙端在阳角与 T 型接头处闭合。拖动前后对比可见主卧整体偏移后，与之相邻的客厅边界一起跟着走，接缝处没有裂缝也没有多出的墙段。

补充证据见 `docs/visual-evidence-0.5.4.md`，逐项给出：四个问题点的改前 / 改后局部对照（`.tmp/visual-0.5.4/ev-issues.png`）、去重前后墙段数 24 / 21 / 19 与 9 段共享墙清单（`ev-full.png`）、客餐厅 28.00 ㎡ 对标注 28.23 ㎡ 的差值与鞋带公式（0.23 ㎡ / 0.81%）、拖动前后墙段数不变与单测名称（`ev-drag.png`）、真实页面的重叠横幅与悬空墙保存提示（`ui-overlap-banner.png`、`ui-dangling-message.png`）、门窗迁移前后 wallId / t / 锚点完全一致（`ev-openings.png`）。

## 发行版

| 平台 | 发行版 | 读回 |
|---|---|---|
| GitHub | [v0.5.4 发行版](https://github.com/sprout-cooler/homepivot/releases/tag/v0.5.4)（id 478786460） | 匿名下载 400,399 B，SHA256 `0BC77020…275F` 与本地一致 |
| Gitee | [v0.5.4 发行版](https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.5.4)（id 1439913） | 附件已上传；匿名 API 读回返回 `Not Found Project`（平台限制），以上传成功回执为准 |
| GitCode（mirror） | [v0.5.4 发行版](https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.5.4) | 附件已上传；匿名下载受平台限制返回 403，以上传成功回执为准 |

`node scripts/prune-releases.mjs --apply` 后 `releases/` 仅保留 `homepivot_0.5.4_all_20261211.fpk`，三平台 `main` 与 tag `v0.5.4` 均指向 `863209f`。

# 0.5.8 发布核对清单

| 项 | 结果 |
|---|---|
| 版本 | 0.5.8 |
| manifest | `infra/fnos/manifest` 中 `version=0.5.8`，changelog 已置顶本次说明 |
| 布局格式 | 仍为 `layoutFormat` 4 / `features` 含 `walls`；`LayoutWall` 新增可选 `thicknessM`，`hydrateLayoutWalls` 从墙段透传，旧数据缺省时跟随 `wallThicknessM`，不涉及格式升级 |
| 备份 | `SCHEMA_VERSION` 未变（无新增 migration），备份能力列表不变 |
| FPK | `releases/homepivot_0.5.8_all_20261213.fpk`，409,644 B，SHA256 `992130AC2EEAC11CB327DB91039A651BFAA8F66222297C931D4070D72F4C720B` |
| 镜像 tag | `kwink/homepivot:0.5.8` 与 `kwink/homepivot:latest`（由 `build-fpk` 写入 manifest 与两份 compose） |

## 门禁

- `npm run typecheck`：通过（api + web）。
- `npm test`：34 个测试文件、236 条用例全部通过（新增 `apps/web/test/scene-3d-sweep.test.ts` 4 条）。
- `npm run gate`：通过（0.5.8）。
- `npm run build:fpk -- --rebuild`：通过（web 构建 + typecheck + FPK 签名与回读校验）。
- FPK 签名与 checksums 回读：19 个文件逐项哈希一致，证书指纹 `0429043f4885d12c…`，`cmd/*` 为 UTF-8 无 BOM + LF，manifest 版本 0.5.8。
- 镜像清单匿名读回：index `sha256:7b035bd462fefe471bccc3540aa21ef6d2ef6db421f2245da32d88ffd2a3cd50`，
  - `linux/amd64` → `sha256:863dd62fe4e4f3aedb3acf75ea64371e08a1adda8606f4d5bd0b4ac303636bd4`
  - `linux/arm64` → `sha256:e13ce8d46c09c5500b918c11e6cb697cf3f8c59d9b3ae6d9b54feef1f16f6e71`
  - 另有 2 个 attestation 清单；`latest` 与 `0.5.8` 指向同一 index。

## 本次覆盖

- 墙体几何统一来源：`apps/web/src/scene-model.ts` 的 `buildSceneModel` 改为 `layoutWallsFor(layout)`
  生成墙段，不再调用 `buildLayoutWalls(layout.rooms)` 按房间轮廓各自派生；`SceneLayoutInput`
  新增 `wallNodes` / `walls`，3D 与 2D 使用同一份墙段 ID。房间重叠仍由 `findRoomOverlaps`
  判定并输出提示，只做告警、不再参与几何。
- 单段墙厚：`packages/shared` 的 `LayoutWall` 新增可选 `thicknessM`，`hydrateLayoutWalls` 透传；
  `SceneWall.thickness` 按 `wallThicknessFor(kind, mpp 换算值)` 计算，共享墙压到 0.62 倍，与 2D
  墙带完全一致（改前 3D 一律用外墙厚度）。
- 剖切：新增 `wallNodeDepths`（节点远近度，随方位角平滑变化）、`wallFrontness`（墙面朝向相机
  的程度）、`wallTopHeights`（每段墙两端顶高）。只有正面朝向相机的墙参与剖切，侧墙与背墙
  保留整高（内墙按 `interiorHeight` 限高）；同一墙线上的墙段共用节点高度，整条墙线连续，
  转角与 T 接不再出现半截台阶。
- 墙板与端头收口：`wallPanelsFor` 接受 `number | WallTop`，返回的每块墙板带 `z1 / z1End` 两端
  顶高，洞口按两端较低的一侧裁剪；`wallEndExtensions` 从布尔改为数值长度——端点是阳角 / T 接
  时补到邻墙远侧面（邻墙半厚），共线续接与悬空端为 0，既不漏缝也不出墙耳。
- WebGL：墙体改为按面板挤出的锥台（顶面斜切），顶面单独材质组；墙体放在独立的
  `shellWallGroup`，剖切变化只重建墙体几何，地面与家具不重建；墙身 / 墙帽 / 玻璃 / 窗框材质
  按颜色缓存，重建时只 dispose 几何；取消 `azimuth / 22.5°` 扇区量化，改为墙顶高度变化超过
  0.5 px 才重建（限速 24 ms），拖动旋转时高度逐帧连续。
- SVG 轴测回退：`plan-3d.ts` 使用同一套顶高、墙板与收口数据，剖切后的墙顶始终补盖面。
- 测试：新增 `apps/web/test/scene-3d-sweep.test.ts`——0°–360° 每 5° 共 72 个角度断言每段墙都有
  实体墙板、可见墙段数恒定、侧墙不被削成矮墙、同墙线共享节点等高、节点周围较薄墙厚见方区域
  被墙带完全覆盖、收口不越过邻墙外侧面；另加 1° 步进的高度连续性断言与「3D 墙段集合 / 厚度
  与 `layoutWallsFor` 一致、同一墙线不重复生成」的断言。原有 `scene-model.test.ts` 中按墙链
  高度相等的用例改为按节点顶高连续、收口长度与二维墙厚一致。

## 视觉与数值验证

见 `docs/visual-evidence-0.5.8.md`：同一份 7 房间户型（含 L 形阳台、T 接、共享墙、门窗）在
0.5.7 与 0.5.8 上分别做 0°–360° 每 5° 扫描与 WebGL 截图对照。

| 指标 | 0.5.7 | 0.5.8 |
|---|---|---|
| 被削到矮墙的墙段数 | 最多 14 / 23 | 最多 9 / 23（其中 8 段为内墙） |
| 侧墙 / 背墙被削成矮墙 | 存在 | 0 次 / 72 个角度 |
| 相邻 5° 墙顶最大跳变 | 44.3 px（32.8% 墙高） | 33.5 px（24.8% 墙高） |
| 渲染器一次跳变 | 104.7 px（77.5% 墙高，22.5° 扇区） | 无扇区量化，逐帧按 0.5 px 阈值重建 |
| 共享墙厚度 | 6.00 px（与 2D 的 3.72 不一致） | 3.72 px（与 2D 一致） |
| 节点闭合缺口 | 0 / 17 | 0 / 17 |

截图（`.tmp/visual-0.5.8/`）：`before|after/angle-{000,120,180,270}.png`、`before|after-light/angle-000.png`、
`before|after-narrow/angle-180.png`、`after-svg/svg-iso.png`。取证用的临时页面
（`apps/web/harness-3d.html`、`src/harness-3d.tsx`）与脚本在截图后已删除，vite 与无头 Chrome 已停止。

## 发行版

`node scripts/release.mjs --yes --no-commit` 执行结果：GitHub / Gitee / GitCode 三平台均 `ok`。
首次推 `main` 到 Gitee 被拒（远端有 `add LICENSE.` 提交），已合并该提交（merge 后 `fe682f8`）
并补推到 github / origin / mirror 三个远端；`v0.5.8` tag 三平台一致指向发布提交 `5668574`。

| 平台 | 发行版 | 读回（匿名） |
|---|---|---|
| GitHub | id `480154551`，`sprout-cooler/homepivot`，`target_commitish=5668574` | 附件 `homepivot_0.5.8_all_20261213.fpk` 409,644 B，API `digest=sha256:992130ac…`，匿名下载 SHA256 `992130AC2EEAC11CB327DB91039A651BFAA8F66222297C931D4070D72F4C720B` |
| Gitee | id `1445866`，`cool_fashion_palace_2514978304/homepivot`，`target_commitish=5668574` | 附件同名同尺寸 409,644 B，匿名下载 SHA256 与本地一致 |
| GitCode（mirror） | tag `v0.5.8`，标题「家枢 HomePivot v0.5.8」 | 附件 409,644 B，匿名下载 SHA256 与本地一致 |

三平台下载物与本地 `releases/homepivot_0.5.8_all_20261213.fpk` 逐字节一致（同一 SHA256），
校验用的临时副本放在 `.tmp/readback/`，不属于发布物。

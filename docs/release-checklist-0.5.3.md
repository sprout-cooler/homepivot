# 0.5.3 发布核对清单

| 项 | 结果 |
|---|---|
| 版本 | 0.5.3 |
| 提交 | `247e6d437248bb1ea3e72e39997e049eaeb82da8` |
| tag | 注解 tag `v0.5.3` = `20b5bd52cf745eca50a4987bc5acd4127abb32a8`，指向上述提交 |
| manifest | `infra/fnos/manifest` 中 `version=0.5.3`，changelog 已置顶本次说明 |
| 布局格式 | 仍为 `layoutFormat` 3，`features` 不变；本版不改数据结构，旧布局与旧前端兼容 |
| 备份 | `SCHEMA_VERSION` 仍为 5（无新增 migration），备份能力列表不变 |
| FPK | `releases/homepivot_0.5.3_all_20261211.fpk`，391,255 B，SHA256 `8A108BEB9A59ADE12B840A814E14AFC608058919DCF2F216F5A4E82D57ACFE4C` |
| 镜像 tag | `kwink/homepivot:0.5.3` 与 `kwink/homepivot:latest`（由 `build-fpk` 写入 manifest 与两份 compose） |

## 门禁

- `npm run build:fpk -- --rebuild`：通过（web 构建 + typecheck + FPK 签名与回读校验）。
- `npm run gate`：通过（0.5.3）。
- `npm run typecheck`：通过（api + web）。
- `npm test`：30 个测试文件、214 条用例全部通过。
- `npm run smoke:ws`：通过（ready 帧、entity 事件、未登录拒绝）。
- FPK 签名与 checksums 回读：19 个文件逐项哈希一致，证书指纹 `0429043f4885d12c…`，`cmd/*` 为 UTF-8 无 BOM + LF，manifest 版本 0.5.3。
- 镜像清单匿名读回：index `sha256:4be5b9c18597328ef582021e23536bb66588ed7e53750bd22e54d0aba5304909`，
  - `linux/amd64` → `sha256:b363c0c3a505e200d33d38b972dd3068baec3bb35e133c66b8f3720ef1a62def`
  - `linux/arm64` → `sha256:5e8adec235db83c3d4b754b753b4b80e24dfb1f1c6bdd274926c0add03ff175a`
  - 另有 2 个 attestation 清单；`latest` 与 `0.5.3` 指向同一 index。

## 本次覆盖

- 3D 剖切修复：`wallVisibleHeight`（单面墙法线 `> 0.35` 二值判定）替换为 `wallVisibleHeights`——先按「共线 + 首尾相接」把原子墙段合并成墙链，再以过户型中心、垂直于相机方向的剖切面计算每条墙链的远近度；近侧整链削到 `curbHeight`，远侧外墙保持整高、内墙限高到 `interiorHeight`，两者之间用 20% 区间的平滑过渡。同一条墙线上的墙段永远同高，相机旋转时高度连续变化，不再出现整高墙突跳、半截断头墙片，切口沿墙线闭合。
- 端头收口：`wallEndExtensions` 只在端点还接着另一段不共线的墙（阳角）时补半个墙厚，共线续接不补；WebGL 与 SVG 轴测回退共用同一份收口结果，转角闭合且不再出现凸出的墙耳。剖切方向按 22.5° 扇区取中心角，拖动时平滑更新、停下不重建几何。
- 设备落点删除：2D 选中设备点后按 `Delete` 或点属性检查器「移除设备点」；3D 在调控面板点「从布局移除设备落点」，或选中设备后按 `Delete`。两处都走同一 `removeDevice`，删除前 `confirm` 二次确认，删除后提示需保存；保存接口在审计里点名被移除的实体（如「保存 2D 布局（移除设备落点 1 个：fan.bedroom）」），回读布局只剩保留的落点。落点被移除后 3D 面板与选中态自动收起。
- 测试：`scene-model.test.ts` 新增角度扫描用例（0–355° 每 5° 校验同一墙线高度一致与墙高范围；每 1° 校验高度连续；阳角收口开关），`layout-devices.test.ts` 覆盖删除后保存、回读与审计，以及只改坐标不写删除审计。

## 视觉与交互验证

用 headless Chrome（SwiftShader 软件 WebGL）加载临时 3D 夹具，按方位角旋转后截图；设备删除在真实 App 中完成（临时截图入口先建管理员、同步模拟实体并播种 6 房间布局），临时夹具与入口已在打包前删除。

| 对比 | 改前（0.5.2 剖切） | 改后（0.5.3 剖切） |
|---|---|---|
| 3D 45° | `.tmp/visual-0.5.3/before-45.png` | `.tmp/visual-0.5.3/after-az45.png` |
| 3D 90° | `.tmp/visual-0.5.3/before-90.png` | `.tmp/visual-0.5.3/after-az90.png` |
| 3D 135° | `.tmp/visual-0.5.3/before-135.png` | `.tmp/visual-0.5.3/after-az135.png` |
| 3D 180° | `.tmp/visual-0.5.3/before-180.png` | `.tmp/visual-0.5.3/after-az180.png` |
| 3D 225° | `.tmp/visual-0.5.3/before-225.png` | `.tmp/visual-0.5.3/after-az225.png` |
| 3D 270°（问题角度） | `.tmp/visual-0.5.3/before-270.png` | `.tmp/visual-0.5.3/after-az270.png` |
| 3D 315° | `.tmp/visual-0.5.3/before-315.png` | `.tmp/visual-0.5.3/after-az315.png` |
| 2D 删除设备 | `.tmp/visual-0.5.3/delete-2d-before.png` | `.tmp/visual-0.5.3/delete-2d-after.png` |
| 2D 删除局部 | `.tmp/visual-0.5.3/delete-2d-before-zoom.png` | `.tmp/visual-0.5.3/delete-2d-after-zoom.png` |
| 3D 删除设备 | `.tmp/visual-0.5.3/delete-3d-before.png` | `.tmp/visual-0.5.3/delete-3d-after.png` |
| 3D 调控面板移除入口 | — | `.tmp/visual-0.5.3/delete-3d-panel.png` |

说明：改前图里与视线平行的侧墙保持整高，在矮墙上方形成细墙鳍，同一墙线两侧高度跳变处留下断头墙片；改后近侧墙链统一压低、远侧保持整高，墙鳍与断头消失。设备删除前后对比可见主卧的设备点消失，3D 里对应光球不再出现，工具栏提示「布局已保存」。

浏览器交互回归（同一夹具，headless Chrome 驱动）：

1. 2D 点选设备点后属性检查器出现「移除设备点」，点击 → 确认 → 保存，页面提示「布局已保存」，检查器回到「未选中」。
2. 3D 打开设备调控面板，点「从布局移除设备落点」→ 保存，面板自动收起，3D 光球消失。
3. 服务端审计回读出现「保存 2D 布局（移除设备落点 1 个：fan.bedroom）」，`GET /api/v1/layout` 只剩 3 个落点。

## 发行版

| 平台 | 发行版 | 读回 |
|---|---|---|
| GitHub | [v0.5.3 发行版](https://github.com/sprout-cooler/homepivot/releases/tag/v0.5.3)（id 478738159） | 匿名下载 391,255 B，SHA256 `8A108BEB…FE4C` 与本地一致 |
| Gitee | [v0.5.3 发行版](https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.5.3)（id 1439862） | 附件已上传；匿名 API 读回返回 `Not Found Project`（平台限制），以上传成功回执为准 |
| GitCode（mirror） | [v0.5.3 发行版](https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.5.3) | 附件已上传；匿名下载受平台限制返回 403，以上传成功回执为准 |

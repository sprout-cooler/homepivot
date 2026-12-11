# 0.5.2 发布核对清单

| 项 | 结果 |
|---|---|
| 版本 | 0.5.2 |
| 提交 | `370e4eff3c0f353203d308790da3603d75539b02` |
| tag | 注解 tag `v0.5.2` = `f2090ee1b5920bc6328cff7e2027c0e729a46482`，指向上述提交 |
| manifest | `infra/fnos/manifest` 中 `version=0.5.2`，changelog 已置顶本次说明 |
| 布局格式 | `layoutFormat` 升至 3，`features` 增加 `furniture`；旧前端保存带家具的布局会被 409 拒绝 |
| 备份 | `SCHEMA_VERSION` 升至 5（`layout-furniture` migration，无表结构变更），备份能力列表增加 `furniture` |
| FPK | `releases/homepivot_0.5.2_all_20261211.fpk`，388,684 B，SHA256 `ED69890E77F23B71E4273A5013A9AA4DBE37EFBBCA21DC4E46CC31BFF028442E` |
| 镜像 tag | `kwink/homepivot:0.5.2` 与 `kwink/homepivot:latest`（由 `build-fpk` 写入 manifest 与两份 compose） |

## 门禁

- `npm run build:fpk -- --rebuild`：通过。
- `npm run gate`：通过（0.5.2）。
- `npm run typecheck`：通过（api + web）。
- `npm test`：29 个测试文件、209 条用例全部通过。
- `npm run smoke:ws`：通过。
- FPK 签名与 checksums 回读：19 个文件逐项哈希一致，manifest 版本正确，`cmd/*` 为 UTF-8 无 BOM + LF。
- 镜像清单匿名读回：index `sha256:7a9da71207f8b0c992be6777e6cd0c5dd9a8ab8745cb37edea1301326ea07f1b`，
  - `linux/amd64` → `sha256:ec315989476740a3377165d03e2773c6a2e0dc403859f67645c8e733c408f6db`
  - `linux/arm64` → `sha256:9a77b246d4b4958ea15f1dcc00fa78b916e9508f9fe95cfa1c0ffad08488dbe2`
  - 另有 2 个 attestation 清单；`latest` 与 `0.5.2` 指向同一 index。

## 本次覆盖

- 数据层：`LayoutFurniture`（12 种类、中心点、米制宽深、朝向、颜色）加入共享类型；`validateLayout` 校验种类白名单、尺寸 0.2–6 m、朝向归一化、颜色 `#RRGGBB`、画布范围与 200 件上限；路由在 `features` 缺少 `furniture` 且已存家具时返回 409。
- 家具库与拖放：右栏 12 种程序化家具，支持 HTML5 拖入平面图与点击添加到选中房间中心；2D 按种类绘制可辨识符号，选中后可拖动、按 `R` 或按钮旋转、`Delete` 删除，属性检查器改宽/深/朝向/颜色。
- 属性检查器：家具、门窗、房间、设备四类选中对象各自展示并编辑关键属性，非管理员只读。
- 撤销 / 重做：快照栈上限 60，覆盖房间增删改、顶点编辑、门窗增删改、家具增删改与设备落点，快捷键 `Ctrl+Z` / `Ctrl+Shift+Z`，工具栏显示可撤销步数。
- 吸附与尺寸链：拖动家具时吸附墙角/墙端并提示吸附距离，同时显示拖动距离与角度；工具栏「尺寸链」为每段派生墙叠加长度标注（米制，未标定显示像素）。
- 3D 预览：右栏新增实时缩略预览，复用 WebGL 场景但以 preview 模式关闭泛光/阴影/指针交互、像素比固定 1，模型更新 180 ms 去抖；低端设备、无 WebGL 或初始化失败时回退静态占位。WebGL 与 SVG 轴测回退都会渲染手动摆放的家具，手动布置过的房间不再叠加自动家具。
- 兼容性：旧 `layoutFormat` 2 数据与旧备份可直接读取；旧前端尝试保存带家具的布局会被明确拒绝，不会静默丢数据。

## 视觉与交互验证

用 headless Chrome（SwiftShader 软件 WebGL）加载临时夹具截取改后截图；临时夹具与入口已在打包前删除。

| 对比 | 改前 | 改后 |
|---|---|---|
| 2D 暗色 | `.tmp/visual-0.5.1/2d-after-dark.png` | `.tmp/visual-0.5.2/2d-fit-dark.png` |
| 2D 亮色 | `.tmp/visual-0.5.1/2d-after-light.png` | `.tmp/visual-0.5.2/2d-fit-light.png` |
| 3D 家具 | `.tmp/visual-0.5.1/3d-after-dark.png` | `.tmp/visual-0.5.2/3d-furniture-dark.png` |

说明：改前图来自 0.5.1 的 6 房间夹具，改后图使用 4 房间 + 8 件家具夹具，重点对比新家具符号、右侧家具库/检查器与 3D 缩略预览。

浏览器交互回归（Playwright 驱动同一夹具）：

1. 点击家具库「绿植」后 3D 预览计数 8 → 9，检查器切换为家具；点「撤销」回到 8 且撤销按钮变为禁用。
2. 「尺寸链」开关切换时 SVG 中 `.plan-dimension-label` 数量 0 ↔ 15。
3. 添加双人床后把宽度改为 2.4，检查器与面积同步更新；撤销后宽度回到 1.6。

## 发行版

| 平台 | 发行版 | 读回 |
|---|---|---|
| GitHub | [v0.5.2 发行版](https://github.com/sprout-cooler/homepivot/releases/tag/v0.5.2)（id 478600841） | 匿名下载 388,684 B，SHA256 `ED69890E…8442E` 与本地一致 |
| Gitee | [v0.5.2 发行版](https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.5.2)（id 1439716） | 附件已上传；匿名下载受平台限制返回 403，以上传成功回执为准 |
| GitCode | [v0.5.2 发行版](https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.5.2) | 附件已上传；匿名下载受平台限制返回 403，以上传成功回执为准 |

tag 一致性：三远端的 `v0.5.2` 均为注解 tag `f2090ee1b5920bc6328cff7e2027c0e729a46482`，指向提交 `370e4eff3c0f353203d308790da3603d75539b02`。发布后已按发布纪律清理 `releases/` 中的 0.5.1 旧包，仅保留 0.5.2。

## 已知取舍

- 3D 缩略预览关闭了泛光与阴影以控制开销，观感与完整 3D 视图略有差异；点击「3D」仍进入完整场景。
- 吸附目前只针对墙角与墙端，未做家具之间的碰撞检测与自动避让。
- 家具旋转按 15° 步进（快捷键/按钮），滑杆可连续调整；未做触摸双指旋转手势。

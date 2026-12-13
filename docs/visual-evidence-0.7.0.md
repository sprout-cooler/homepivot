# 0.7.0 3D 设备模型与移除剖切：墙按真实高度渲染，设备按家具库模型落地

## 一、需求与结论

本次把两件事一起做完：

1. **彻底删除 3D 剖切**。删除剖切开关、`buildCutaway`、`wallNodeDepths`、`wallFrontness`、`wallTopHeights`、方位角扇区量化及相关样式与测试，不留死代码与开关。墙体在任何视角下都按真实墙高、墙厚渲染，旋转相机不再重建墙体几何。
2. **设备落点按家具库模型渲染**。家具库新增「设备」分类与 8 个程序化低多边形米制模型（吸顶灯、吊灯、落地灯、台灯、壁挂空调、柜式空调、智能音箱、回音壁）；设备落点按实体类型自动映射，属性检查器可手动指定模型，选择随布局持久化并进入备份；落地 / 吸顶 / 壁挂高度按米制换算；开关、亮度与色温驱动发光部件与光晕。2D 设备样式未改动。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `apps/web/src/scene-model.ts` | 删除 `SceneCutaway`、`buildCutaway`、`wallNodeDepths`、`wallFrontness`、`wallTopHeights`、`wallTopAt`、`defaultCutawayCameraDir`、`normalizeDirection` 与 `SceneModel.cutaway` / `SceneModelOptions.cutaway`；`SceneWall.top`、`ScenePanel.z1End`、调色板 `wallCurb` 一并移除；`wallPanelsFor(wall)` 直接用 `wall.height`；`SceneDevice` 新增 `model` |
| `apps/web/src/plan-3d.ts` | 删除 `Plan3DOptions` 与墙顶计算，`buildPlan3D(layout)` 直接使用真实墙高墙板；洞口按 `wall.height` 裁剪 |
| `apps/web/src/webgl-scene.ts` | 删除逐帧剖切重算、`appliedTops` / `lastWallBuildAt` 与 `wallTopHeights` 调用；墙体几何只建一次，顶面水平；设备按模型组装网格，发光材质登记后随实体状态改色 |
| `apps/web/src/components/Plan3D.tsx` | 删除「剖切视图」工具栏与 `cutawayEnabled` 状态 |
| `apps/web/src/pages/LayoutPage.tsx` | 3D 图例改为真实墙高 + 设备模型说明；家具库按分类分组（新增「设备」）；设备属性检查器新增「3D 模型」下拉（自动 / 8 个模型） |
| `apps/web/src/device-models.ts`（新增） | 8 个设备模型的米制基本体、安装方式、锚点高度、光晕与命中半径；实体类型映射与手动指定优先级 |
| `apps/web/src/furniture-catalog.ts` | 新增 8 个设备类目录项与 2D 符号，分组类型增加「设备」 |
| `apps/web/src/styles.css` | 家具库分组标题与分组间距 |
| `packages/shared/src/index.ts` | 新增 `LayoutDeviceModel`，`LayoutDevice.model`，`LayoutFurnitureKind` 并入设备模型 |
| `packages/domain/src/index.ts` | 家具种类白名单补 8 个设备模型；设备落点 `model` 走白名单，未知值回收为 `null`（自动映射），随布局/备份持久化 |
| `apps/web/test/scene-model.test.ts` | 重写为真实墙高断言，新增设备模型透传 |
| `apps/web/test/scene-3d-sweep.test.ts` | 改为真实墙高扫描：墙段不消失、墙顶不超墙高、节点闭合、无穿模、同墙线不重复 |
| `apps/web/test/device-models.test.ts`（新增） | 目录完整性、安装高度、类型映射、手动指定优先级 |
| `apps/web/test/furniture-catalog.test.ts` | 收纳 20 种家具并断言「设备」分类 8 项 |
| `packages/domain/test/domain.test.ts` | 设备模型白名单回填与备份往返、家具库接受设备类模型 |

## 三、真实墙高扫描

用例：`apps/web/test/scene-3d-sweep.test.ts`（六房户型，含 L 角、T 接、共享墙、斜切轮廓、门窗）。

| 断言 | 结果 |
| --- | --- |
| 墙段数 = 共享墙图墙段数，同一墙线不重复 | 通过 |
| 每段墙都有实体墙板，墙板顶面不超过 `wall.height`，且有墙板顶到真实墙高 | 通过 |
| 墙顶等于真实墙高（无剖切高度） | 通过 |
| 端头收口：转角 / T 接补到邻墙远侧面，共线续接不补 | 通过 |
| 节点闭合：节点周围半墙厚区域被墙带覆盖 | 通过 |
| 无穿模：互不相接墙板投影重叠面积为 0 | 通过 |
| 穿模检测自校准：同板自重叠 = 自身面积 | 通过 |

## 四、设备模型与持久化

- 目录：8 个模型，均有发光部件；安装方式 `floor` / `ceiling` / `wall`。
- 安装高度：落地 0 m；壁挂空调 2.15 m、回音壁 0.95 m；吸顶灯贴天花板、吊灯从天花板垂下；墙高不足时壁挂模型压回室内。
- 自动映射：`light → ceiling-light`、`climate → wall-ac`、`media_player → smart-speaker`，其余实体回退通用节点。
- 手动指定：属性检查器「3D 模型」选择写入 `layout.devices[].model`，保存与备份导入均经 `validateLayout` 白名单校验，未知值回落自动映射。
- 2D 设备样式未改；家具库「设备」分类同时支持拖入平面图，3D 中按同一模型渲染。

## 五、自动化验证

- `npm run typecheck`：通过。
- `npm test`：41 个测试文件 / 277 个用例全部通过。
- `npm run gate`：打包门禁通过，版本 0.7.0。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。

## 六、视觉证据

驱动：无头 Chrome（SwiftShader WebGL）+ CDP，脚本 `.tmp/ui-check/shoot-3d-devices.ts`，状态读回 `.tmp/ui-check/device-models-report.json`（引擎 `webgl`，亮暗主题正确，家具库分组为「休息 / 起居 / 餐厨 / 收纳 / 影音 / 点缀 / 设备」，设备卡片 8 项）。

| 截图 | 内容 |
| --- | --- |
| `.tmp/ui-check/shots/light-3d-device-light.png` | 亮色 · 吸顶灯模型贴天花板渲染 |
| `.tmp/ui-check/shots/light-3d-device-ac.png` | 亮色 · 壁挂空调模型在 2.15 m 安装高度 |
| `.tmp/ui-check/shots/light-3d-device-speaker.png` | 亮色 · 智能音箱模型落在 0 m |
| `.tmp/ui-check/shots/light-library-device-group.png` | 亮色 · 家具库「设备」分类 8 个模型 |
| `.tmp/ui-check/shots/dark-3d-device-light.png` | 暗色 · 吸顶灯 |
| `.tmp/ui-check/shots/dark-3d-device-ac.png` | 暗色 · 壁挂空调 |
| `.tmp/ui-check/shots/dark-3d-device-speaker.png` | 暗色 · 智能音箱 |
| `.tmp/ui-check/shots/dark-library-device-group.png` | 暗色 · 家具库「设备」分类 |

说明：取证环境没有真实 HA 实体，设备以显式模型播种；开关 / 亮度 / 色温联动由 `apps/web/test/device-models.test.ts` 与 WebGL 发光材质路径覆盖，真实状态需接入 HA 后验证。

## 七、发布产物

- FPK：`releases/homepivot_0.7.0_all_20261213.fpk`，425,640 字节，SHA256 `10CADD64B1F56D514D81507CCB39D12943AF3B91C599AD86DA292FB7479E8351`。
- 镜像：`kwink/homepivot:0.7.0` / `latest`，多架构 manifest list `sha256:3698f38da3b89431cdcca545ffc252103709ad7f768de76c7b76acb0d23eb2f3`。
- 三平台匿名读回：GitHub 发行版 `480500615`、Gitee 发行版 `1448095`、GitCode tag `v0.7.0`；三份附件 SHA256 与本地一致。

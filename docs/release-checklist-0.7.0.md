# 0.7.0 发布核对清单

版本主题：3D 设备落点按家具库模型渲染，彻底移除剖切代码，墙体始终按真实墙高墙厚渲染。

## 一、代码与文档

- [x] `apps/web/src/scene-model.ts` 删除全部剖切符号（`SceneCutaway`、`buildCutaway`、`wallNodeDepths`、`wallFrontness`、`wallTopHeights`、`wallTopAt`、相机方向工具、`SceneModel.cutaway`、`SceneModelOptions.cutaway`），不留死代码与开关
- [x] `apps/web/src/plan-3d.ts` / `webgl-scene.ts` 改用真实墙高墙板，WebGL 不再按方位角逐帧重算墙体
- [x] `apps/web/src/components/Plan3D.tsx` 删除「剖切视图」工具栏与状态
- [x] `apps/web/src/pages/LayoutPage.tsx` 3D 图例改为真实墙高 + 设备模型；家具库按分类分组；设备属性检查器新增「3D 模型」
- [x] 新增 `apps/web/src/device-models.ts`：8 个设备模型的米制基本体、安装方式、锚点高度、光晕与命中半径
- [x] 家具库新增「设备」分类与 8 个设备类目录项 / 2D 符号
- [x] `packages/shared` 新增 `LayoutDeviceModel` 与 `LayoutDevice.model`
- [x] `packages/domain` 设备模型白名单校验，未知值回落自动映射，随布局与备份回填
- [x] `README.md` 更新表新增 0.7.0 行；「3D 视图」与「比例标定与 3D 视图」说明改为真实墙高 + 设备模型
- [x] 新增 `docs/visual-evidence-0.7.0.md`

## 二、测试门禁

- [x] `npm run typecheck` 通过
- [x] `npm test`：41 个文件 / 277 个用例通过
- [x] 真实墙高扫描：墙段不消失、墙顶等于真实墙高、节点闭合、无穿模、同墙线不重复
- [x] 设备模型：目录完整性、落地 / 吸顶 / 壁挂安装高度、类型映射、手动指定优先级
- [x] 持久化回填：`validateLayout` 保留合法模型、未知值回收 `null`，备份往返不丢
- [x] 家具库测试收纳 20 种家具，断言「设备」分类 8 项
- [x] `npm run gate`：打包门禁通过，版本 0.7.0
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过

## 三、视觉验收

- [x] 亮色：吸顶灯 / 壁挂空调 / 智能音箱 3D 各一张，家具库「设备」分类一张（`.tmp/ui-check/shots/light-*`）
- [x] 暗色：同四张（`.tmp/ui-check/shots/dark-*`）
- [x] 状态读回：引擎 `webgl`、主题正确、家具库分组含「设备」、设备卡片 8 项（`.tmp/ui-check/device-models-report.json`）
- [x] 3D 工具栏不再出现「剖切视图」，墙体在任意旋转角度下保持真实墙高

## 四、发布产物

- [x] manifest `version=0.7.0`、`changelog` 首段为 0.7.0（UTF-8 无 BOM + LF）
- [x] `package.json` 与 workspace 包版本 0.7.0，两份 compose 镜像 tag 同步 0.7.0
- [x] FPK：`releases/homepivot_0.7.0_all_20261213.fpk`，425,640 字节，SHA256 `10CADD64B1F56D514D81507CCB39D12943AF3B91C599AD86DA292FB7479E8351`
- [x] 镜像：`kwink/homepivot:0.7.0` 与 `latest`，多架构 manifest list `sha256:3698f38da3b89431cdcca545ffc252103709ad7f768de76c7b76acb0d23eb2f3`
- [x] tag `v0.7.0` 推到 github / origin / mirror
- [x] GitHub 发行版 `480500615`、Gitee 发行版 `1448095`、GitCode tag `v0.7.0` 创建成功
- [x] 三平台匿名读回 HTTP 200，附件下载 SHA256 与本地一致
- [x] `releases/` 只保留 0.7.0
- [x] 文档提交并推送到三个远端

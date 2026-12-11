# 0.5.1 发布核对清单

## 1. 版本与制品

| 项目 | 值 |
| --- | --- |
| 版本 | 0.5.1 |
| manifest | `infra/fnos/manifest` 中 `version=0.5.1`，changelog 已置顶本次说明 |
| 布局格式 | `layoutFormat` 仍为 2，`LAYOUT_FEATURE_OPENINGS` 未变 |
| 数据库 schema | 仍为 4，本次无迁移 |
| FPK | `releases/homepivot_0.5.1_all_20261211.fpk` |
| FPK 大小 | 378,855 B（约 370 KiB） |
| FPK SHA256 | `0734253c19d175226fc765b86d8c631864521012919dda51f3bc1ff80a045f88` |
| 签名证书指纹 | `0429043f4885d12c…` |
| 镜像 tag | `kwink/homepivot:0.5.1` 与 `kwink/homepivot:latest`（由 `build-fpk` 写入 manifest 与两份 compose） |
| 镜像清单 digest | `sha256:445f5e888c22a1ec705525804cef7a87452e0416304264b5b288cb744e5b1f99` |
| amd64 镜像 | `sha256:b9256c8666257126e3bea20844f79fcdf277ff90a349664fce6a1d3d3cf9eb9a`（165,759,562 B） |
| arm64 镜像 | `sha256:8f5490efe2f49217b28159443937b307ca95c89b8b3851b0217f3d443b37000f`（162,705,477 B） |

本次只改 2D 平面图绘制、3D 渲染层与文档，命令、审计、标定、面积、布局数据格式全部复用，无需数据迁移。

## 2. 构建与门禁结果（本机）

- `npm run typecheck`：通过（api + web）。
- `npm test`：24 个测试文件、190 条用例全部通过；新增 `plan-render`（13 条）与 `scene-furniture`（7 条）两组纯函数单测。
- `npm run gate`：通过（0.5.1）。
- `npm run build:fpk -- --rebuild`：通过；fnpack 逐项校验 19 个文件哈希一致，证书指纹匹配；回读校验确认 cmd 为 UTF-8 无 BOM + LF、manifest 版本正确。

前端产物（`apps/web/dist`）：

| 文件 | 原始大小 | gzip（约） | 说明 |
| --- | --- | --- | --- |
| `assets/index-*.js` | 296.20 kB | 95.61 kB | 主包，较 0.5.0 的 291.66 kB 约 +4.5 kB（2D 墙带/门窗符号/标注与 3D 家具、贴图模块） |
| `assets/index-*.css` | 49.16 kB | 10.49 kB | 较 0.5.0 的 47.08 kB 约 +2.1 kB（平面图图例、标注与选中态） |
| `assets/webgl-scene-*.js` | 612.99 kB | 156.01 kB | three.js 运行时 + 程序化贴图/家具，仍只在 WebGL 路径动态加载 |

## 3. 视觉改造要点

2D 平面图（`plan-render.ts` + `LayoutPage.tsx`）：

- 墙体按标定厚度画成实体墙带，外墙端头外扩半个墙厚，阳角闭合；内墙按 0.62 倍厚度区分主次。
- 洞口真实切墙：门留缺口并画门扇与 90° 开启弧，窗画双玻璃线与两端窗框横档；洞口两侧墙带不再悬空。
- 地面按房间名区分木地板与瓷砖纹理（`floorKindForRoom`），叠加房间描边与光晕底色。
- 房间标注升级为「名称 / 开间×进深 / 面积」三层，`paint-order` 光晕描边保证压在纹理上仍清晰；设备贴脸时标注上移。
- 新增米制网格（0.5/1/2/5 m 自适应）与底部比例尺；平面区块用 `order` 排到面积看板之前。
- 设备节点改为带选中环的圆点，名称只在悬停/选中时显示，避免压住房间标注。

3D 娃娃屋（`webgl-scene.ts` + `scene-textures.ts` + `scene-furniture.ts` + `scene-model.ts` 调色板）：

- 新增圆角底座与深色墙帽：墙体盒子六面材质，侧面浅灰泥、顶面深色剖切帽，外墙端头补半个墙厚闭合阳角。
- 地面改为世界米制平铺（一张贴图 = 2.4 m）的程序化木地板与瓷砖，亮暗两套配色；修正了原先地面法线朝下的旋转方向。
- 窗改为 0.03 m 玻璃 + 0.07 m 四边窗框实体；门洞保留缺口（不再用门扇挡住剖切视线）。
- 引入 `RoomEnvironment` 环境贴图、ACES 曝光、HDR 浮点渲染目标 + 4x MSAA 与 UnrealBloom；阴影改为 2048²、`normalBias` 与 `radius` 软化，最多 4 盏点光源投影。
- 新增 `scene-furniture.ts`：按房间名识别卧室/客厅/餐厅/厨房/卫生间/书房/其他，按外接框等比缩放出床、沙发、餐桌、橱柜、洁具、书桌等成套家具，并铺一张接触阴影贴图；放不下时宁可放弃该房间。
- 设备光球发光颜色跟随色温、光晕随亮度缓动，名称只在悬停/选中时显示；背景改为径向渐变，夜间更接近参考实现。
- 亮色主题改为日照模型（暖米色、低泛光、弱环境光），暗色主题是夜间暖光娃娃屋。

## 4. 渲染验证

已完成：用 headless Chrome（SwiftShader 软件 WebGL）加载独立场景夹具，用同一份 6 房间户型分别渲染 0.5.0 旧代码与 0.5.1 新代码，截取亮/暗两组改前改后对照图；据此迭代了墙面明暗、灯光暖度与强度、地面亮度、亮色过曝、墙帽与接触阴影。夹具与旧代码副本已在打包前删除。

对照结论（肉眼核对）：

- 暗色：旧版是平涂墨绿地面 + 纯色墙面 + 长杆光球 + 常显标签；新版有底座、木地板/瓷砖、墙帽、家具、暖光池与光晕，观感接近参考夜间娃娃屋。
- 亮色：旧版几乎全白、无材质；新版木地板与瓷砖可区分、家具与接触阴影清晰、整体为暖色日照模型。

仍必须在真实浏览器/手机完成（软件渲染不能代表真机 GPU 与触摸手势）：

1. 拖动旋转、滚轮/双指缩放，轨道相机不穿墙、不翻转，剖切面随方位切换。
2. 家具不与墙体穿模，房间过小时不摆放；接触阴影不闪烁。
3. 门窗在墙上留出真实洞口，窗框/玻璃位置正确，窗台与过梁不悬空。
4. 设备光球颜色随色温、亮度变化，泛光不过曝；4 盏阴影上限生效。
5. 亮/暗主题切换时地面、墙体、家具、灯光与背景同步换色。
6. 2D：墙带厚度与门窗符号位置正确，缩放房间后仍闭合；网格与比例尺随标定变化；设备标签只在悬停/选中显示。
7. 强制选择「SVG」以及禁用 WebGL 后，回退视图开关、面板避让与剖切保持一致。

## 5. 发布状态

多架构镜像已推送并匿名读回：

- `kwink/homepivot:0.5.1` 与 `kwink/homepivot:latest` 指向同一清单 `sha256:445f5e88…`；
- 清单内含 `linux/amd64` 与 `linux/arm64` 两个平台，FPK 内 compose 的 tag 与之一致；
- 已用已发布镜像做冒烟：`GET /api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":4,"gatewayPrefix":null}`。

推送过程：`docker buildx build --builder desktop-linux --platform linux/amd64,linux/arm64` 配合 `HTTPS_PROXY` 完成双架构构建与推送，digest 与平台列表一致。

三平台 tag 与发行版已完成：

| 平台 | 结果 | 附件读回 |
| --- | --- | --- |
| GitHub | [v0.5.1 发行版](https://github.com/sprout-cooler/homepivot/releases/tag/v0.5.1)（id 478508079） | 匿名下载 378,855 B，SHA256 `0734253c…` 与本地一致 |
| GitCode | [v0.5.1 发行版](https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.5.1) | 附件已上传；匿名下载受平台限制返回 403，以上传成功回执为准 |
| Gitee | [v0.5.1 发行版](https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.5.1)（id 1439566） | 附件已上传；匿名下载返回 403，属平台下载限制，以上传成功回执为准 |

tag 一致性：三远端的 `v0.5.1` 均为注解 tag `49be23e370d24fe49d0a7168ed1b099ae1f59f26`，指向提交 `a5c0be09a78db7abac473308bb7caa5d2a6b2400`。发布后已按发布纪律清理 `releases/` 中的 0.5.0 旧包，仅保留 0.5.1。

## 6. 回滚

- 应用回滚：重新安装三平台发行版或 `releases/` 中保留的 0.5.0 签名包，数据目录与 schema 不变。
- 镜像回滚：将 compose 中的 tag 指回 `kwink/homepivot:0.5.0` 并重建容器。
- 渲染回滚：无需降级版本，用户在 3D 视图切换条选择「SVG」即可即时停用 WebGL 路径。

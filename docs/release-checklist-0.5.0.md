# 0.5.0 发布核对清单

## 1. 版本与制品

| 项目 | 值 |
| --- | --- |
| 版本 | 0.5.0 |
| manifest | `infra/fnos/manifest` 中 `version=0.5.0`，changelog 已置顶本次说明 |
| 布局格式 | `layoutFormat` 仍为 2，`LAYOUT_FEATURE_OPENINGS` 未变 |
| 数据库 schema | 仍为 4，本次无迁移 |
| FPK | `releases/homepivot_0.5.0_all_20261211.fpk` |
| FPK 大小 | 372,139 B（约 363 KiB） |
| FPK SHA256 | `6f7d8065cdb4762cc806ddb3562d7141424b39b100c58bc05c5137cd6216a2b8` |
| 签名证书指纹 | `0429043f4885d12c…` |
| 镜像 tag | `kwink/homepivot:0.5.0`（由 `build-fpk` 写入 manifest 与两份 compose） |

本次只改 3D 渲染层与文档，命令、审计、标定、面积、布局数据格式全部复用，无需数据迁移。

## 2. 构建与门禁结果（本机）

- `npm run typecheck`：通过（api + web）。
- `npm test`：22 个测试文件、170 条用例全部通过；新增 `scene-model`、`webgl-support`、`lighting` 三组纯函数单测。
- `npm run gate`：通过。
- `npm run build:fpk -- --rebuild`：通过；fnpack 逐项校验 19 个文件哈希一致，证书指纹匹配；回读校验确认 cmd 为 UTF-8 无 BOM + LF、manifest 版本正确。

前端产物（`apps/web/dist`）：

| 文件 | 原始大小 | gzip（约） | 说明 |
| --- | --- | --- | --- |
| `assets/index-*.js` | 291.66 kB | 93.9 kB | 主包，较 0.3.2 的 282.87 kB 约 +9 kB（SceneModel、渲染容器与面板拆分） |
| `assets/index-*.css` | 47.08 kB | 10.0 kB | 新增引擎切换条与 canvas 样式，约 +0.4 kB |
| `assets/webgl-scene-*.js` | 601.04 kB | 151.8 kB | three.js 运行时，**仅启用 WebGL 时动态加载**；2D 页面与 SVG 回退不付这份体积 |

包体积变化：FPK 因主包增长约 9 kB；WebGL 运行块不进入首屏请求，而是首帧 3D 预览时按需下载并缓存。

## 3. 移动端性能预期

- 低端判定：`deviceMemory ≤ 2`、`hardwareConcurrency ≤ 2` 或开启省流模式时自动走 SVG，不加载 600 kB 的 WebGL 块。
- WebGL 路径限制：像素比上限 2；最多 4 盏点光源投射 512² 阴影，其余光源只发光；`shadowMap.autoUpdate=false`，仅在墙体/设备重建时刷新；亮色主题泛光强度降到 0.18。
- 预期：近三年中端手机 30–60 fps；老设备可能落在 25–40 fps，表现为旋转时轻微掉帧，但不影响把设备点开与调控；若着色器或浮点纹理初始化失败，渲染循环会捕获异常并自动回退 SVG。
- 以上为基于实现约束的预期，尚未在真机量化；验收时以设备实测帧率为准。

## 4. 渲染验证

已完成的自动化验证：用 headless Chrome（SwiftShader 软件 WebGL）加载独立场景夹具，确认 three.js r187 场景创建成功、canvas 为 960×640、WebGL 上下文可用，并分别截取亮/暗主题画面核对取景、墙体剖切、门窗、设备光球、光源与泛光；据此修正了初始取景过近、暗色墙面过暗、亮色过曝与标签过大的问题。

仍必须在真实浏览器/手机完成（软件渲染不能代表真机 GPU 与触摸手势）：

1. 拖动旋转、滚轮/双指缩放，轨道相机不穿墙、不翻转。
2. 近侧外墙削低到约 0.14 m、内墙限高约 1.25 m，旋转后剖切面跟随相机方位切换。
3. 门窗在墙上留出真实洞口，门板与玻璃位置正确，窗台/过梁不悬空。
4. 点击设备单次开关、双击打开面板、长按（450 ms）打开面板；触屏长按有震动反馈。
5. 面板锚点跟随设备投影，靠近容器边缘时自动换边并显示箭头；点击空白取消选中时面板不跳动。
6. 亮/暗主题切换时地面、墙体、设备光源与泛光同步换色。
7. 强制选择「SVG」以及禁用 WebGL 后，回退视图具备同样的剖切、开关与面板避让。

## 5. 发布状态：镜像阻塞，暂不推送

本机 Docker Desktop 引擎无法启动（WSL NAT 下 localhost 代理报错，`dockerDesktopLinuxEngine` 命名管道不存在），且没有 podman/nerdctl 替代方案，因此：

- 未推送 `kwink/homepivot:0.5.0` 多架构镜像；
- 未创建 `v0.5.0` tag，未推送 GitHub / Gitee / GitCode，未发三平台发行版。

**原因**：FPK 的 compose 指向 `kwink/homepivot:0.5.0`，镜像不存在时安装会在拉取阶段失败。为避免发布一个不可安装的版本，发布流程停在签名包本地校验通过这一步。

待 Docker 引擎恢复后按以下顺序补齐：

```powershell
# 1. 构建并推送多架构镜像（构建上下文为仓库根目录）
docker buildx build --platform linux/amd64,linux/arm64 `
  -f infra/docker/Dockerfile `
  -t kwink/homepivot:0.5.0 -t kwink/homepivot:latest --push .

# 2. 记录镜像清单 digest，并与 FPK 内 compose 的 tag 核对
docker buildx imagetools inspect kwink/homepivot:0.5.0

# 3. 打 annotated tag、推三平台并发布发行版（代码已提交）
node scripts/release.mjs --no-commit

# 4. 匿名读回校验：三平台发行版附件下载后比对 sha256
#    GitHub/GitCode 可匿名下载；Gitee 匿名下载返回 403 属平台限制，用已登录会话核对
curl.exe -L -o %TEMP%\homepivot-0.5.0.fpk <发行版附件直链>
certutil -hashfile %TEMP%\homepivot-0.5.0.fpk SHA256
```

## 6. 回滚

- 应用回滚：重新安装 `releases/` 中保留的 0.4.0 签名包，数据目录与 schema 不变，可直接回退。
- 镜像回滚：将 compose 中的 tag 指回 `kwink/homepivot:0.4.0` 并重建容器。
- 渲染回滚：无需降级版本，用户在 3D 视图切换条选择「SVG」即可即时停用 WebGL 路径。

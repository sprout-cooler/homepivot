# HomePivot 0.2.6 发布核对清单

核对时间：2026-12-10（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.2.6`

> 0.2.6 是 0.2.5 的修正发布：0.2.5 的 Windows 构建包内 `cmd/*` 为 `0666`，不满足 POSIX 执行位要求。按发布纪律不复用版本号，顺延到 0.2.6，并用官方 Linux fnpack 1.3.4 重新构建签名包。

## 1. 版本与提交

| 项目 | 值 |
|---|---|
| Git tag | `v0.2.6` |
| Tag 对象 SHA | `1cdfda35a5b0ac4671f5ba35b87e6f588a635b9c` |
| Tag 指向提交 | `4a57a51efcd1a620e239e474285250ed8ec2d7d7` |
| 提交说明 | `release: v0.2.6` |
| 三远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `1cdfda35…` |
| 发布后 main | 发布提交 `4a57a51`，其后为 releases 清理与本核对清单提交 |

## 2. FPK 安装包与签名

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.2.6_all_20261210.fpk` |
| 本地路径 | `releases/homepivot_0.2.6_all_20261210.fpk` |
| 大小 | `158481` 字节（约 `0.151 MiB`） |
| SHA256 | `da4a601166a1c9786a6c990f44fa04af6bc3a3cda1920ab6dbab2e04bd46d930` |
| 包内 manifest 版本 | `0.2.6`（构建时回读校验通过） |
| 构建工具 | 官方 Linux fnpack 1.3.4 |
| 生命周期脚本 | 九个 `cmd/*` 均为 `0755` |
| 签名状态 | 已签名，包内存在 `META-INF/checksums.json`、`META-INF/signature.json`、`META-INF/developer.crt` |
| 证书指纹 | `0429043f4885d12c723682c762d2f766d8b1395d6a273a7eda89a5a2d44993be` |
| checksums 校验 | 19 个文件逐项重算 SHA256，与清单全部一致 |
| 签名守卫 | `verifyFpk` 回读 META-INF 与 checksums，逐项一致后才允许发布 |

包内签名与执行位证据：

```text
META-INF
META-INF/checksums.json
META-INF/developer.crt
META-INF/signature.json

-rwxr-xr-x  cmd/main
-rwxr-xr-x  cmd/install_init
-rwxr-xr-x  cmd/install_callback
-rwxr-xr-x  cmd/upgrade_init
-rwxr-xr-x  cmd/upgrade_callback
-rwxr-xr-x  cmd/uninstall_init
-rwxr-xr-x  cmd/uninstall_callback
-rwxr-xr-x  cmd/config_init
-rwxr-xr-x  cmd/config_callback
```

说明：

- `scripts/build-fpk.mjs` 默认使用项目内置 `.tools/fnpack.exe` 1.3.4，并在构建前校验版本与证书状态；默认签名，只有 `FNPACK_NOSIGN=true` 才显式跳过。
- Windows 的 tar 头无法表达 POSIX 0755，所以正式发布包使用官方 Linux fnpack 1.3.4，在容器内复制源目录、执行 `chmod 0755 cmd/*` 后再签名。
- 编码清洗与执行位准备都在 `fnpack build` 之前完成；签名后没有再改写包内任何字节。

## 3. Docker 镜像

镜像仓库：`docker.io/kwink/homepivot`

| 标签 | 清单类型 | Digest |
|---|---|---|
| `0.2.6` | OCI image index | `sha256:ce2df0d801acf12d6e3def2800c1b97b9937ed58f7c69b618d9ba7bb088a7c8d` |
| `latest` | OCI image index | `sha256:ce2df0d801acf12d6e3def2800c1b97b9937ed58f7c69b618d9ba7bb088a7c8d` |

多架构子清单：

| 平台 | Manifest Digest |
|---|---|
| `linux/amd64` | `sha256:d3e236e966b046668bf3380739a38d70ec630497df66ebbfffe2dd6a58691149` |
| `linux/arm64` | `sha256:1f7dfd0680054ea5e7d2ef9750499a270400de1095c1709718c6e6c4d9a2b915` |

说明：

- `0.2.6` 与 `latest` 指向同一个多架构清单，digest 完全一致。
- 已实际启动 `kwink/homepivot:0.2.6-amd64` 验证：`/api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":2,...}`，首页 `/` 返回 HTTP `200`，标题为 `HomePivot 家枢`。
- 匿名 Registry API 读回 `0.2.6` 与 `latest`，digest 与双架构子清单一致。

## 4. 三平台发行版匿名读回

发行版附件：`homepivot_0.2.6_all_20261210.fpk`

| 平台 | 匿名访问结果 | SHA256 核对 |
|---|---|---|
| GitHub | 匿名 API HTTP `200`，附件 `size=158481`、`digest=sha256:da4a6011…`；匿名下载 HTTP `200`，`158481` 字节 | `da4a601166a1c9786a6c990f44fa04af6bc3a3cda1920ab6dbab2e04bd46d930`，与本地一致 |
| GitCode | 匿名 API HTTP `200`，附件 `size=158481`、`digest=sha256:da4a6011…`；匿名下载 HTTP `200`，`158481` 字节 | 下载文件 SHA256 与本地一致 |
| Gitee | 匿名发行版 API 返回 HTTP `404`；匿名附件下载 HTTP `403`；带令牌 `attach_files` API HTTP `200` 确认附件存在（`size=158481`） | 平台限制，无法匿名或令牌直链下载，未做哈希读回 |

Gitee 403 说明：

- Gitee 的发行版/附件下载接口对未登录请求返回 `403 Forbidden`。
- 带令牌调用附件直链仍返回 `403`，属于 Gitee 平台侧的下载限制。
- 通过带令牌的 `attach_files` API 已确认：附件名 `homepivot_0.2.6_all_20261210.fpk`、大小 `158481` 字节，与本地一致。

## 5. 门禁结果

| 检查项 | 结果 |
|---|---|
| `npm test` | 51 项测试全部通过 |
| `npm run typecheck` | 通过 |
| 前端生产构建 | 通过 |
| `npm run smoke:ws` | 通过 |
| `npm run gate` | 通过（版本 `0.2.6`） |
| `build:fpk` | 通过；正式发布包另用 Linux fnpack 1.3.4 重建为 0755 签名包 |
| 签名与 checksums 回读 | 通过（19 个文件逐项一致，证书指纹匹配） |
| 三平台发行版创建与附件上传 | GitHub / Gitee / GitCode 均成功 |

## 6. 本次功能核对

| 功能 | 验证方式 |
|---|---|
| 房间拖动与缩放 | 根因是房间分组被 `pointerEvents="none"` 且没有拖拽/缩放实现；现改为可交互，拖动改位置、四角改尺寸、选中改名与删除。纯几何测试覆盖画布夹取、最小尺寸、四角固定对角。 |
| 保存与回显 | API 测试：`PUT /api/v1/layout` 保存房间位置尺寸后，`GET` 读回完全一致。 |
| 标定后面积 | 房间渲染时按当前 `metersPerPixel` 实时计算面积，缩放后面积同步更新。 |
| 自动识别房间 | 客户端等比采样底图后二值化，Otsu 阈值 + 连通域检测闭合空白区域并映射回画布。测试覆盖闭合区域、1 像素断口封口、过小区域过滤、透明像素、带留边/偏移的坐标映射。 |
| 自动识别限制 | UI 明确提示：只对高对比线条底图的闭合区域做矩形近似；门洞断线、低对比扫描、拍照倾斜或家具遮挡会影响结果，识别后需人工拖动/缩放/删除修正。 |
| FPK 签名 | 构建前校验 fnpack 1.3.4 与证书 ready；默认签名；构建后校验 META-INF 与 checksums，未签名或失配直接失败。 |

## 7. 核对结论

- 0.2.6 修复了 0.2.5 包内 cmd 执行位缺失问题，九个 `cmd/*` 均为 `0755`。
- FPK 版本、路径、大小与 SHA256 已固定并可复核，META-INF 签名与 checksums 校验通过。
- Docker `0.2.6` 与 `latest` 同 digest，双架构子清单齐全，匿名读回通过。
- Git tag 在三远端一致，指向 `4a57a51`。
- GitHub、GitCode 发行版附件匿名下载与 sha256 校验通过；Gitee 因平台限制无法直链下载，已用 API 确认附件存在及大小。
- 0.2.5 已标记为被 0.2.6 取代，请使用 0.2.6。

# HomePivot 0.2.5 发布核对清单

> 注意：0.2.5 的 Windows 构建包内 `cmd/*` 为 `0666`，不符合 POSIX 执行位要求。已按发布纪律顺延发布 0.2.6，改用官方 Linux fnpack 1.3.4 在源目录完成 `chmod 0755` 后签名。请使用 0.2.6 安装包，详见 `docs/release-checklist-0.2.6.md`。

核对时间：2026-12-10（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.2.5`

## 1. 版本与提交

| 项目 | 值 |
|---|---|
| Git tag | `v0.2.5` |
| Tag 对象 SHA | `fabf1d5a7c55efa049d1e2a5a05a5278413dbad7` |
| Tag 指向提交 | `faf805bb78f40753920692d43a66da31d87e33bb` |
| 提交说明 | `release: v0.2.5` |
| 三远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `fabf1d5a…` |
| 发布后 main | 发布提交 `faf805b`，其后为 releases 清理与本核对清单提交 |

## 2. FPK 安装包与签名

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.2.5_all_20261210.fpk` |
| 本地路径 | `releases/homepivot_0.2.5_all_20261210.fpk` |
| 大小 | `158303` 字节（约 `0.151 MiB`） |
| SHA256 | `1de41534009cc13e277cd56b234fee6bad06088179813f2395fd7a73652514c0` |
| 包内 manifest 版本 | `0.2.5`（构建时回读校验通过） |
| fnpack | 项目内置 `.tools/fnpack.exe` 1.3.4（版本与证书状态均在构建前校验） |
| 签名状态 | 已签名，包内存在 `META-INF/checksums.json`、`META-INF/signature.json`、`META-INF/developer.crt` |
| 证书指纹 | `0429043f4885d12c723682c762d2f766d8b1395d6a273a7eda89a5a2d44993be` |
| checksums 校验 | 19 个文件逐项重算 SHA256，与清单全部一致 |
| 签名守卫 | 构建后不允许任何字节改写；本次通过 `verifyFpk` 的签名与 checksums 回读校验 |

包内签名证据：

```text
META-INF
META-INF/checksums.json
META-INF/developer.crt
META-INF/signature.json
```

说明：

- 构建流程改为默认签名，不再回退到 PATH 中的旧版 fnpack。
- 执行位与 UTF-8 无 BOM + LF 清洗均在 `fnpack build` 之前对源目录完成。
- Windows 的 tar 头无法表达 POSIX 0755，`cmd/*` 在包内显示为 `0666`；fnOS 以 bash 调用生命周期脚本，源目录已执行 `chmod 0755`。签名后未对包内字节做任何改写。
- 仅本地调试可通过 `FNPACK_NOSIGN=true` 显式跳过签名。

## 3. Docker 镜像

镜像仓库：`docker.io/kwink/homepivot`

| 标签 | 清单类型 | Digest |
|---|---|---|
| `0.2.5` | OCI image index | `sha256:7d6913e7edeb925d39a93a4b76875e06557894fbb72df5d0707a4dfb9759eb24` |
| `latest` | OCI image index | `sha256:7d6913e7edeb925d39a93a4b76875e06557894fbb72df5d0707a4dfb9759eb24` |

多架构子清单：

| 平台 | Manifest Digest |
|---|---|
| `linux/amd64` | `sha256:012022d9cadf5b231e30b99703b38e0d0da606422fd4e712f5b7c044d8339b2d` |
| `linux/arm64` | `sha256:ff63e0e4491965a1084347b6ecb3578923bbc97e0bf2da9f8dc6c7e9249eb0e6` |

说明：

- `0.2.5` 与 `latest` 指向同一个多架构清单，digest 完全一致。
- 已用 `kwink/homepivot:0.2.5-amd64` 实际启动容器验证：`/api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":2}`，首页 `/` 返回 HTTP `200`，标题为 `HomePivot 家枢`。
- 当前网络直连 Docker Hub 的 token 请求会走 IPv6 超时；本次通过本地代理、分架构推送与 `docker manifest create/push` 完成多架构清单，随后用匿名 Registry API 读回校验，两个标签 digest 与双架构子清单均一致。

## 4. 三平台发行版匿名读回

发行版附件：`homepivot_0.2.5_all_20261210.fpk`

| 平台 | 匿名访问结果 | SHA256 核对 |
|---|---|---|
| GitHub | 匿名 API HTTP `200`，附件 `size=158303`、`digest=sha256:1de41534…`；匿名下载 HTTP `200`，`158303` 字节 | `1de41534009cc13e277cd56b234fee6bad06088179813f2395fd7a73652514c0`，与本地一致 |
| GitCode | 匿名 API HTTP `200`，附件 `size=158303`、`digest=sha256:1de41534…`；匿名下载 HTTP `200`，`158303` 字节 | 下载文件 SHA256 与本地一致 |
| Gitee | 匿名发行版 API 返回 HTTP `404`；匿名附件下载 HTTP `403`；带令牌 `attach_files` API HTTP `200` 确认附件存在（`size=158303`） | 平台限制，无法匿名或令牌直链下载，未做哈希读回 |

Gitee 403 说明：

- Gitee 的发行版/附件下载接口对未登录请求返回 `403 Forbidden`。
- 即使通过 `access_token` 调用附件直链仍返回 `403`，属于 Gitee 平台侧的下载限制。
- 通过带令牌的 `attach_files` API 已确认：附件名 `homepivot_0.2.5_all_20261210.fpk`、大小 `158303` 字节，与本地一致。

## 5. 门禁结果

| 检查项 | 结果 |
|---|---|
| `npm test` | 51 项测试全部通过（新增房间拖动/缩放几何、底图闭合区域识别、房间保存回显测试） |
| `npm run typecheck` | 通过 |
| 前端生产构建 | 通过 |
| `npm run smoke:ws` | 通过 |
| `npm run gate` | 通过（版本 `0.2.5`） |
| 构建 `build:fpk` | 通过，产出签名包 `releases/homepivot_0.2.5_all_20261210.fpk` |
| 签名与 checksums 回读 | 通过（19 个文件逐项一致，证书指纹匹配） |
| 三平台发行版创建与附件上传 | GitHub / Gitee / GitCode 均成功 |

## 6. 本次功能核对

| 功能 | 验证方式 |
|---|---|
| 房间拖动与缩放 | 根因是房间分组被 `pointerEvents="none"` 且没有拖拽/缩放实现；现改为可交互，拖动改位置、四角改尺寸、选中改名与删除。纯几何边界测试覆盖画布夹取、最小尺寸、四角固定对角。 |
| 保存与回显 | API 测试：`PUT /api/v1/layout` 保存房间位置尺寸后，`GET` 读回完全一致。 |
| 标定后面积 | 房间渲染时按当前 `metersPerPixel` 实时计算面积，缩放后面积同步更新。 |
| 自动识别房间 | 客户端将底图等比采样后二值化，用 Otsu 阈值 + 连通域检测识别闭合空白区域并映射回画布。测试覆盖闭合区域、1 像素断口封口、过小区域过滤、透明像素、带留边/偏移的坐标映射。 |
| 自动识别限制 | UI 明确提示：只对高对比线条底图的闭合区域做矩形近似；门洞断线、低对比扫描、拍照倾斜或家具遮挡会影响结果，识别后需人工拖动/缩放/删除修正。 |
| FPK 签名 | 构建前校验 fnpack 1.3.4 与证书 ready；默认签名；构建后校验 META-INF 与 checksums，未签名或失配直接失败。 |

## 7. 核对结论

- FPK 版本、路径、大小与 SHA256 已固定并可复核，包内 META-INF 签名与 checksums 校验通过。
- Docker `0.2.5` 与 `latest` 同 digest，双架构子清单齐全，匿名注册表读取通过。
- Git tag 在三远端一致，指向 `faf805b`。
- GitHub、GitCode 发行版附件匿名下载与 sha256 校验通过；Gitee 因平台限制无法直链下载，已用 API 确认附件存在及大小。

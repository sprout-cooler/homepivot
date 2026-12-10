# HomePivot 0.2.3 发布核对清单

核对时间：2026-12-10（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.2.3`

## 1. 版本与提交

| 项目 | 值 |
|---|---|
| Git tag | `v0.2.3` |
| Tag 对象 SHA | `f3cdf4f86e8493b543ea9d7c752912136592a97a` |
| Tag 指向提交 | `d988ee7433d805a4f6c8f2a66f350b8852612daa` |
| 提交说明 | `release: v0.2.3` |
| 三远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `f3cdf4f8…` |
| 发布后 main 最新提交 | `9f6f0a161227dd17feb00c56869231f98e374d69`（清理旧版本包） |

## 2. FPK 安装包

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.2.3_all_20261210.fpk` |
| 本地路径 | `releases/homepivot_0.2.3_all_20261210.fpk` |
| 大小 | `141534` 字节（约 `0.135 MiB`） |
| SHA256 | `ab86d036ff06e254aa862f0987afeee0d41122c5e688956e369fe2dc319f20ae` |
| 包内 manifest 版本 | `0.2.3`（构建时回读校验通过） |
| 生命周期脚本 | 九个 `cmd/*` 均为 `0755`、UTF-8 无 BOM + LF（构建时回读校验通过） |

## 3. Docker 镜像

镜像仓库：`docker.io/kwink/homepivot`

| 标签 | 清单类型 | Digest |
|---|---|---|
| `0.2.3` | OCI image index | `sha256:a29209c1eb37f0322bb0736964fce253af58a65240fb41e42dd20f662b6d402e` |
| `latest` | OCI image index | `sha256:a29209c1eb37f0322bb0736964fce253af58a65240fb41e42dd20f662b6d402e` |

多架构子清单：

| 平台 | Manifest Digest |
|---|---|
| `linux/amd64` | `sha256:6a822a9f3d8b83ba604916426d915410535864a30c6bb232d65543e0866644da` |
| `linux/arm64` | `sha256:5b6caf464201428ebc045967ee74358df02d68d2b0a65707dc45f7e0ab76a25c` |

说明：

- `0.2.3` 与 `latest` 指向同一个多架构清单，digest 完全一致。
- 镜像已实际启动验证：`/api/v1/health` 返回 `{"status":"ok"}`，首页 `/` 返回 `200` 且标题为 `HomePivot 家枢`。
- 本次修复了镜像构建在 `NODE_ENV=production` 下跳过 `vite`/`tsx` 的问题（`npm install --include=dev`）。

## 4. 三平台发行版匿名读回

发行版附件：`homepivot_0.2.3_all_20261210.fpk`

| 平台 | 匿名访问结果 | SHA256 核对 |
|---|---|---|
| GitHub | 附件下载 HTTP `200`，`141534` 字节 | `ab86d036ff06e254aa862f0987afeee0d41122c5e688956e369fe2dc319f20ae`，与本地一致 |
| GitCode | 匿名 API HTTP `200`，返回附件 `size=141534`、`digest=sha256:ab86d036…`；匿名下载 HTTP `200` | 下载文件 SHA256 与本地一致 |
| Gitee | 匿名发行版 API HTTP `404`；匿名附件下载 HTTP `403`；带令牌 API HTTP `200` 可确认附件存在（`size=141534`），带令牌下载仍 HTTP `403` | 平台限制，无法匿名下载，未做哈希读回 |

Gitee 403 说明：

- Gitee 的发行版/附件下载接口对未登录请求返回 `403 Forbidden`。
- 即使通过 `access_token` 调用 API，附件直链下载仍返回 `403`，属于 Gitee 平台侧的发行版附件下载限制，不是文件缺失或上传失败。
- 通过带令牌的 `attach_files` API 已确认：附件名 `homepivot_0.2.3_all_20261210.fpk`、大小 `141534` 字节，与本地一致。
- 因此 Gitee 的 sha256 读回无法完成；GitHub 与 GitCode 的匿名读回已覆盖文件完整性校验。

## 5. 门禁结果

| 检查项 | 结果 |
|---|---|
| `npm test` | 25 项测试全部通过 |
| `npm run typecheck` | 通过 |
| 前端生产构建 | 通过 |
| `npm run smoke:ws` | 通过 |
| `npm run gate` | 通过（版本 `0.2.3`） |
| 构建 `build:fpk` | 通过，产出 `releases/homepivot_0.2.3_all_20261210.fpk` |
| 三平台发行版创建与附件上传 | GitHub / Gitee / GitCode 均成功 |

## 6. 核对结论

- FPK 版本、路径、大小与 SHA256 已固定并可复核。
- Docker `0.2.3` 与 `latest` 同 digest，双架构子清单齐全，匿名注册表读取通过。
- Git tag 在三远端一致，指向 `d988ee7`。
- GitHub、GitCode 发行版附件匿名读回与 sha256 校验通过。
- Gitee 因平台限制无法匿名/令牌直链下载，已用 API 确认附件存在及大小，sha256 读回不适用。

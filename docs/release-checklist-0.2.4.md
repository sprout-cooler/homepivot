# HomePivot 0.2.4 发布核对清单

核对时间：2026-12-10（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.2.4`

## 1. 版本与提交

| 项目 | 值 |
|---|---|
| Git tag | `v0.2.4` |
| Tag 对象 SHA | `e024989c97ae504acea9a08df25931d4f1fdcb61` |
| Tag 指向提交 | `8a1eed189fccf3296be3b11cf8faa1e4944f1f40` |
| 提交说明 | `release: v0.2.4` |
| 三远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `e024989c…` |
| 发布后 main 最新提交 | `533689e89babf2ceb30eec6bd8788a9fe4bedcc8`（清理旧版本包） |

## 2. FPK 安装包

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.2.4_all_20261210.fpk` |
| 本地路径 | `releases/homepivot_0.2.4_all_20261210.fpk` |
| 大小 | `151595` 字节（约 `0.145 MiB`） |
| SHA256 | `9aa07ac183ed384731aa0c91eb067156e86beab970bcb52ce5944fd3ccca7f39` |
| 包内 manifest 版本 | `0.2.4`（构建时回读校验通过） |
| 生命周期脚本 | 九个 `cmd/*` 均为 `0755`、UTF-8 无 BOM + LF（构建时回读校验通过） |
| 升级回调 | `cmd/upgrade_callback` 已包含拉镜像、`docker rm -f` 重建容器与 `TRIM_PKGVAR` 数据目录校验 |

## 3. Docker 镜像

镜像仓库：`docker.io/kwink/homepivot`

| 标签 | 清单类型 | Digest |
|---|---|---|
| `0.2.4` | OCI image index | `sha256:c4dee1d03200cdf1373e33796d81da6bb2d88014336ecc4a5bd481544cbdb665` |
| `latest` | OCI image index | `sha256:c4dee1d03200cdf1373e33796d81da6bb2d88014336ecc4a5bd481544cbdb665` |

多架构子清单：

| 平台 | Manifest Digest |
|---|---|
| `linux/amd64` | `sha256:504d6bc2e9b5b30d86202b18f00efceab3aefab7fc563d54b1309cca8e5dc94d` |
| `linux/arm64` | `sha256:1a05c77db5dce224c3bc32ab5c984c04f504485c4b447c9a0f70973a8a16b01e` |

说明：

- `0.2.4` 与 `latest` 指向同一个多架构清单，digest 完全一致。
- 已用 `kwink/homepivot:0.2.4-amd64` 实际启动容器验证：`/api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":2}`，首页 `/` 返回 HTTP `200`。
- 当前网络环境下 `docker manifest create` 在宿主机直连注册表会超时，本次通过挂载 Docker Socket 的容器网络创建并推送清单；随后用匿名 `docker manifest inspect` 读回，两个平台子清单与 digest 均一致。

## 4. 三平台发行版匿名读回

发行版附件：`homepivot_0.2.4_all_20261210.fpk`

| 平台 | 匿名访问结果 | SHA256 核对 |
|---|---|---|
| GitHub | 匿名 API HTTP `200`，附件 `size=151595`、`digest=sha256:9aa07ac1…`；匿名下载 HTTP `200`，`151595` 字节 | `9aa07ac183ed384731aa0c91eb067156e86beab970bcb52ce5944fd3ccca7f39`，与本地一致 |
| GitCode | 匿名 API HTTP `200`，附件 `size=151595`、`digest=sha256:9aa07ac1…`；匿名下载 HTTP `200` | 下载文件 SHA256 与本地一致 |
| Gitee | 匿名发行版 API 返回 `Not Found Project`；匿名附件下载 HTTP `403`；带令牌 API HTTP `200` 可确认附件存在（`size=151595`） | 平台限制，无法匿名下载，未做哈希读回 |

Gitee 403 说明：

- Gitee 的发行版/附件下载接口对未登录请求返回 `403 Forbidden`。
- 通过带令牌的 `attach_files` API 已确认：附件名 `homepivot_0.2.4_all_20261210.fpk`、大小 `151595` 字节，与本地一致。
- 因此 Gitee 的 sha256 读回无法完成；GitHub 与 GitCode 的匿名读回已覆盖文件完整性校验。

## 5. 门禁结果

| 检查项 | 结果 |
|---|---|
| `npm test` | 38 项测试全部通过（新增比例标定、migration/备份、3D 几何、升级回调测试） |
| `npm run typecheck` | 通过 |
| 前端生产构建 | 通过 |
| `npm run smoke:ws` | 通过 |
| `npm run gate` | 通过（版本 `0.2.4`） |
| 构建 `build:fpk` | 通过，产出 `releases/homepivot_0.2.4_all_20261210.fpk` |
| 三平台发行版创建与附件上传 | GitHub / Gitee / GitCode 均成功 |

## 6. 本次功能核对

| 功能 | 验证方式 |
|---|---|
| fnOS 升级回调 | `cmd/upgrade_callback` 静态测试、FPK 内脚本回读；真机步骤见 `docs/upgrade-verification-0.2.4.md` |
| 版本化 migration | `schema_migrations` 台账、旧库补列与增量升级 API 测试；镜像启动后 health 返回 `schemaVersion=2` |
| 备份导出/导入 | 导出后在新数据目录恢复设置、账号、户型（含底图与标定）与规则；高版本备份被拒绝 |
| 两点比例标定 | 领域校验按端点重算米/像素；2D 户型显示面积；API 保存后读回一致 |
| 3D 视图 | 纯几何模块测试轴测投影、墙体挤出、设备悬浮、房间深度排序与面积；镜像内前端资源构建通过 |

## 7. 核对结论

- FPK 版本、路径、大小与 SHA256 已固定并可复核。
- Docker `0.2.4` 与 `latest` 同 digest，双架构子清单齐全，匿名注册表读取通过。
- Git tag 在三远端一致，指向 `8a1eed1`。
- GitHub、GitCode 发行版附件匿名下载与 sha256 校验通过；Gitee 因平台限制无法匿名/令牌直链下载，已用 API 确认附件存在及大小。

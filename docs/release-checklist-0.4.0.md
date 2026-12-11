# HomePivot 0.4.0 发布核对清单

核对时间：2026-12-11（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.4.0`
发布类型：规则启停、多条件与时间触发

## 1. 合并与提交

| 项目 | 值 |
|---|---|
| 主工作区分支 | `main` |
| 功能提交 | `2c0b1a5 feat: 规则启停、多条件与时间触发（0.4.0）` |
| 发布提交 | `8fa3ed240c8cdc6952b7a16ff1038e814602b1ad release: v0.4.0` |
| 发布后 main（清理旧包） | `54fc327ea64c5297652d8258625134efadd883fe chore: 清理 releases/ 旧版本包（保留 v0.4.0 最新）` |
| 冲突 | 无；功能直接提交在 `main` |
| 远端 main | GitHub / Gitee / GitCode 均为 `54fc327e…` |

## 2. 规则补强内容

- 规则支持逐条启用/停用，停用后不参与 HA 状态评估与时间调度，启停写入审计。
- 单条规则支持多个条件（AND），每个条件各自绑定实体；运行记录列出本次命中条件，数据结构预留 OR 分组。
- 新增「每天固定时间」与「日出/日落前后偏移」时间触发；固定时间与日出日落均按设置页的 IANA 时区换算。
- 「连接设置 → 位置与时区」新增经纬度与 IANA 时区配置，服务端校验纬度 `-90..90`、经度 `-180..180` 与时区有效性。
- 时间触发由服务端调度器独立运行，同一规则同一时间槽只执行一次；条件未全部满足时记录为 `skipped`。
- 数据库 schema 升至 4，旧库启动时增量迁移；旧版单条件规则、旧备份与旧前端行为保持兼容。
- 备份新增位置设置、多条件、时间触发与启停字段；旧备份缺少位置时回退默认位置。

## 3. 测试与门禁

| 检查项 | 结果 |
|---|---|
| `npm test` | 151 项全部通过（19 个测试文件） |
| `npm run typecheck` | 通过 |
| `npm run gate` | 通过（0.4.0） |
| `npm run smoke:ws` | 通过（ready 帧、entity 事件、未登录拒绝） |
| `npm run build:fpk -- --rebuild` | 通过，签名与 checksums 回读校验通过（19 个文件） |
| 0.4.0 镜像启动 | `/api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":4}`，首页 HTTP 200 |

新增测试覆盖：

1. 停用规则不参与评估，启停都写入审计。
2. 多条件规则必须全部满足才触发，运行记录带出命中条件。
3. 时间触发按所在时区计算，记录运行结果且同一时间槽不重复。
4. 旧版单条件规则直接入库存量数据仍按原行为评估。

## 4. FPK 安装包

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.4.0_all_20261211.fpk` |
| 本地路径 | `releases/homepivot_0.4.0_all_20261211.fpk` |
| 大小 | `216547` 字节（约 `0.207 MiB`） |
| SHA256 | `eefc0126ce734f32094c50247c3a4a9faa6a3b65b495cd78e80f8155405981b5` |
| 包内 manifest 版本 | `0.4.0` |
| META-INF | `checksums.json`、`signature.json`、`developer.crt` 均存在 |
| 签名校验 | 19 个文件逐项 SHA256 一致，证书指纹 `0429043f4885d12c…` |
| 升级脚本 | `cmd/upgrade_callback` 已包含升级保护与回滚逻辑 |

## 5. Docker 镜像

| 标签 | 类型 | Digest |
|---|---|---|
| `0.4.0` | OCI image index | `sha256:af1d4f08a150df2bcc30792146f35bebe098ae171f9a3fb47e14642c4f456d39` |
| `latest` | OCI image index | `sha256:af1d4f08a150df2bcc30792146f35bebe098ae171f9a3fb47e14642c4f456d39` |

子清单：

| 平台 | Digest |
|---|---|
| `linux/amd64` | `sha256:8af3b03e6f20af4b63a9874fca368c6b75ab55491a2924ad1a953097a8d8c50b` |
| `linux/arm64` | `sha256:7586c0a5dab0e9d800ad6cb3be5a14d8c62583695a0fce7b09194c60a722dc93` |

匿名 registry API 读回 `0.4.0` 与 `latest`，两者均为 OCI image index，且只包含上述 `linux/amd64` 与 `linux/arm64` 两个平台子清单。

## 6. Tag 与三平台读回

| 项目 | 值 |
|---|---|
| Git tag | `v0.4.0` |
| Tag 对象 SHA | `e13848eb529a2f89aaa0c9c8c254dcb851c153f9` |
| Tag 指向提交 | `8fa3ed240c8cdc6952b7a16ff1038e814602b1ad` |
| 三远端 tag | GitHub / Gitee / GitCode 均为 `e13848eb…` |

发行版附件读回：

| 平台 | 结果 |
|---|---|
| GitHub | 匿名 API `200`，`id=478241911`，`size=216547`、`digest=sha256:eefc0126…`；匿名下载 `216547` 字节，SHA256 一致 |
| GitCode | 匿名 API `200`，附件 `id=427861`、`size=216547`、`digest=sha256:eefc0126…`；匿名下载 `216547` 字节，SHA256 一致 |
| Gitee | 匿名附件下载 HTTP `403`（平台限制）；令牌 `attach_files` API `200`，附件 `id=4100720`、`size=216547`，与本地一致 |

发行版对象：

| 平台 | 标识 |
|---|---|
| GitHub | `id=478241911`，`draft=false`、`prerelease=false` |
| Gitee | `id=1438858` |
| GitCode | `tag=v0.4.0`，`release_status=latest` |

## 7. 真机升级复验

建议路径：**0.3.3 → 0.4.0**。

1. 升级前记录：

```bash
docker inspect homepivot-api --format '{{.Config.Image}} {{.State.Status}}'
docker inspect homepivot-api --format '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}'
```

2. 安装 `homepivot_0.4.0_all_20261211.fpk`。
3. 日志应出现：

```text
[homepivot][upgrade] 升级前现场：容器存在=1 镜像=kwink/homepivot:0.3.3 运行中=true
[homepivot][upgrade] 升级 0.3.3 -> 0.4.0（来源：TRIM_APPVER）
[homepivot][upgrade] 升级完成：kwink/homepivot:0.4.0（0.3.3 -> 0.4.0）
```

4. 验证镜像为 `kwink/homepivot:0.4.0`、容器 `running`、数据卷仍为 `<TRIM_PKGVAR>/homepivot -> /data`。
5. 打开「规则」页确认旧规则仍可运行，并新建一条多条件规则与一条「每天固定时间」规则做验证。
6. 打开「连接设置 → 位置与时区」保存经纬度与时区，确认日出/日落规则可正常计算。

## 8. 主工作区最终状态

- 主工作区分支：`main`
- 发布提交、tag 与清理提交均已推送到 GitHub / Gitee / GitCode
- 0.4.0 FPK 已上传三平台发行版，Docker Hub 双架构清单已发布

## 9. 结论

- 规则启停、多条件与时间触发已合并进 `main`，151 项测试与门禁全部通过。
- 0.4.0 FPK 签名、META-INF、双架构镜像与三平台发行版均已发布。
- GitHub / GitCode 匿名下载 SHA256 与本地一致；Gitee 受匿名下载限制，附件大小已用令牌 API 核对。

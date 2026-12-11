# HomePivot 0.3.3 发布核对清单

核对时间：2026-12-11（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.3.3`
发布类型：升级失败保护与回滚

## 1. 合并

| 项目 | 值 |
|---|---|
| 合并前 main | `49472a9`（0.3.2 发布核对清单，manifest `version=0.3.2`） |
| 功能分支 | `feat/upgrade-hardening`（`c368b01`） |
| 合并提交 | `9501988 Merge branch 'feat/upgrade-hardening'` |
| 冲突 | 无；0.3.2 未改动升级脚本、测试与容器测试脚本 |
| 主工作区分支 | `main` |

合并后先跑全量测试、升级保护测试和门禁，再构建 0.3.3。

## 2. 升级加固内容

- 目标镜像拉取前检查本地镜像与远程 manifest，拉取失败不删除旧容器。
- 旧容器只在目标镜像准备完成后移除。
- 升级任一步失败使用旧镜像 tag 回滚，并校验容器运行与数据目录。
- 回滚失败明确报错，数据目录不删除。
- 当前容器已是目标版本时幂等退出，不拉取、不删除、不重建。
- 仅执行 `docker rm -f` 删除容器；无 `rm -rf`、`docker volume rm`、`compose down`。

## 3. 测试与门禁

| 检查项 | 结果 |
|---|---|
| `npm test` | 141 项全部通过（18 个测试文件） |
| `npm run test:fnos-upgrade` | 10 个场景全部 PASS |
| `npm run typecheck` | 通过（build:fpk 内执行） |
| `npm run gate` | 通过（0.3.3） |
| `npm run smoke:ws` | 通过 |
| `build:fpk` | 通过，签名与 checksums 回读校验通过（19 个文件） |
| 0.3.3 镜像启动 | `/api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":3}`，首页 HTTP 200 |

升级保护测试覆盖：

1. `TRIM_APPVER` 官方环境变量
2. `upgrade_init` 状态文件兜底
3. 包根 manifest
4. `/var/apps/homepivot/manifest`
5. 新包 compose 镜像 tag
6. 所有版本来源缺失时失败并输出诊断
7. 拉取失败：旧容器保持运行、未删除数据
8. 新容器启动失败：旧镜像回滚成功
9. 回滚失败：明确报错且数据保留
10. 重复执行：已在目标版本时幂等退出

## 4. FPK 安装包

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.3.3_all_20261211.fpk` |
| 本地路径 | `releases/homepivot_0.3.3_all_20261211.fpk` |
| 大小 | `206122` 字节（约 `0.197 MiB`） |
| SHA256 | `44bda8de4b77638fe4c221bb1561c55d36b8e846a9c20f7d2f0548597933b7a1` |
| 包内 manifest 版本 | `0.3.3` |
| META-INF | `checksums.json`、`signature.json`、`developer.crt` 均存在 |
| 签名校验 | 19 个文件逐项 SHA256 一致，证书指纹 `0429043f4885d12c…` |
| 升级脚本 | `cmd/upgrade_callback` 已包含加固逻辑 |

## 5. Docker 镜像

| 标签 | 类型 | Digest |
|---|---|---|
| `0.3.3` | OCI image index | `sha256:6e15944ceacf146ef09800478e8743072f19315ccf6c1192c449ec9c73b0f0db` |
| `latest` | OCI image index | `sha256:6e15944ceacf146ef09800478e8743072f19315ccf6c1192c449ec9c73b0f0db` |

子清单：

| 平台 | Digest |
|---|---|
| `linux/amd64` | `sha256:34b4599a89e13d584ccf3067a99f58b2c960f101dab2900c043ffe76ef48d86c` |
| `linux/arm64` | `sha256:b96f8e81b8f88b4e50f5fee0a4a95d071d1cb8c5593e8495d6a3e3d5e260db21` |

匿名 `docker manifest inspect kwink/homepivot:0.3.3` 与 `:latest` 均读回上述两个平台子清单。

## 6. Tag 与三平台读回

| 项目 | 值 |
|---|---|
| Git tag | `v0.3.3` |
| Tag 对象 SHA | `3a82c861d4c9c50a440ed5d9d227a82d1743f4db` |
| Tag 指向提交 | `8811e055a952841b18194f045e48f7788108afd8` |
| 三远端 tag | GitHub / Gitee / GitCode 均为 `3a82c861…` |
| 发布后 main（清理旧包） | `a964aebfe78e1ec3919734149a207b71ae7deb2d` |

发行版附件读回：

| 平台 | 结果 |
|---|---|
| GitHub | 匿名 API `200`，`size=206122`、`digest=sha256:44bda8de…`；匿名下载 `206122` 字节，SHA256 一致 |
| GitCode | 匿名 API `200`，`size=206122`、`digest=sha256:44bda8de…`；匿名下载 `206122` 字节，SHA256 一致 |
| Gitee | 匿名附件下载 HTTP `403`（平台限制）；令牌 `attach_files` API `200`，`size=206122`，与本地一致 |

## 7. 真机升级复验

建议路径：**0.3.2 → 0.3.3**。

1. 升级前记录：

```bash
docker inspect homepivot-api --format '{{.Config.Image}} {{.State.Status}}'
docker inspect homepivot-api --format '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}'
```

2. 安装 `homepivot_0.3.3_all_20261211.fpk`。
3. 日志应出现：

```text
[homepivot][upgrade] 升级前现场：容器存在=1 镜像=kwink/homepivot:0.3.2 运行中=true
[homepivot][upgrade] 升级 0.3.2 -> 0.3.3（来源：TRIM_APPVER）
[homepivot][upgrade] 升级完成：kwink/homepivot:0.3.3（0.3.2 -> 0.3.3）
```

4. 验证镜像为 `kwink/homepivot:0.3.3`、容器 `running`、数据卷仍为 `<TRIM_PKGVAR>/homepivot -> /data`。
5. 故障演练：
   - 断网或改错镜像 tag 触发拉取失败，确认旧容器仍运行、日志写明原因；
   - 新镜像启动失败时确认日志出现“回滚成功：已恢复 …:0.3.2”；
   - 重复执行回调确认出现“幂等退出”。

## 8. 主工作区最终状态

- 主工作区分支：`main`
- 功能分支已合并，工作树 `E:\Project\FN\homepivot-upgrade-hardening` 保留但不再使用
- 0.3.3 已提交、打 tag、推送三平台并创建发行版

## 9. 结论

- 升级加固已合并进 main 并通过全量测试。
- 0.3.3 FPK 签名、META-INF、双架构镜像与三平台发行版均已发布。
- GitHub/GitCode 匿名下载 SHA256 与本地一致；Gitee 仅受匿名下载限制，附件大小已用令牌 API 核对。

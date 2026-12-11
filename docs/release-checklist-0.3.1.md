# HomePivot 0.3.1 发布核对清单

核对时间：2026-12-11（Asia/Shanghai）
应用：家枢 HomePivot（`homepivot`）
版本：`0.3.1`
发布类型：修复 fnOS 真机升级失败

## 1. 问题与根因

真机从 `0.3.0` 升级时弹窗：

```text
无法更新 homepivot
[homepivot][upgrade] 失败：无法从 manifest 或 APP_VERSION 确定新版本号
```

根因：

1. fnOS 官方注入的版本变量是 `TRIM_APPVER`（新版本）和 `TRIM_OLD_APPVER`（旧版本），不是 `APP_VERSION`。
2. 安装后的 manifest 位于 `/var/apps/homepivot/manifest` 或包根目录，不在 `${TRIM_APPDEST}/manifest`；`TRIM_APPDEST` 指向 `target`，只包含运行负载。
3. 0.3.0 回调只尝试 `APP_VERSION` 与 `$APP_DIR/manifest`，真机两者都取不到，因此在拉镜像前就失败。

## 2. 修复内容

- 版本解析优先级：`TRIM_APPVER` → manifest 候选路径 → `upgrade_init` 状态文件 → `APP_VERSION` 兼容 → 新包 compose 镜像 tag → `target/package.json`。
- manifest 候选：`${PKG_ROOT}/manifest`、`/var/apps/<app>/manifest`、`${TRIM_APPDEST}/manifest`、`${TRIM_APPDEST}/../manifest`、`./manifest`、`../manifest`。
- `upgrade_init` 将 `TRIM_OLD_APPVER`、`TRIM_APPVER`、`APP_VERSION`、`TRIM_APPDEST`、`PKG_ROOT` 写入 `${TRIM_PKGVAR}/upgrade.env`，供 callback 兜底。
- 增加 Docker CLI 路径探测（`command -v docker` + `/usr/bin/docker` 等），避免包用户 PATH 缺少 docker。
- 失败时输出完整诊断：环境变量、路径、manifest 候选是否存在、target 内容。
- 始终只执行 `docker rm -f <容器>`，不删除 `TRIM_PKGVAR` 数据；版本解析失败发生在任何删除动作之前。
- 新增容器化验证脚本 `npm run test:fnos-upgrade`，在 `bash:5` 中复现六种现场。

## 3. 测试与门禁

| 检查项 | 结果 |
|---|---|
| `npm test` | 125 项全部通过（16 个测试文件） |
| `npm run typecheck` | 通过 |
| `npm run gate` | 通过（版本 0.3.1） |
| `npm run test:fnos-upgrade` | 6 个场景全部 PASS |
| `npm run smoke:ws` | 通过 |
| `build:fpk` | 通过，签名与 checksums 回读校验通过（19 个文件） |
| 0.3.1 镜像启动 | `/api/v1/health` 返回 `{"status":"ok","mode":"mock","schemaVersion":3}`，首页 HTTP 200 |

容器化升级验证场景：

1. `TRIM_APPVER` 官方环境变量
2. `upgrade_init` 状态文件兜底
3. 包根 manifest
4. `/var/apps/homepivot/manifest`
5. 新包 compose 镜像 tag
6. 所有来源缺失时失败、输出诊断且保留数据

## 4. FPK 安装包

| 项目 | 值 |
|---|---|
| 文件名 | `homepivot_0.3.1_all_20261211.fpk` |
| 本地路径 | `releases/homepivot_0.3.1_all_20261211.fpk` |
| 大小 | `200946` 字节（约 `0.192 MiB`） |
| SHA256 | `6030e9116a6ffe5e5e8893d2b0f544fc985f9eef3cb817a827604cba333e5be9` |
| 包内 manifest 版本 | `0.3.1` |
| 签名 | `META-INF/checksums.json`、`signature.json`、`developer.crt` 逐项校验通过 |
| 签名证书指纹 | `0429043f4885d12c…` |

## 5. Docker 镜像

| 标签 | 类型 | Digest |
|---|---|---|
| `0.3.1` | OCI image index | `sha256:b030125496b9da9561118260e3ba28b5a7d10964f9ed6cc3107722172d0a5b6d` |
| `latest` | OCI image index | `sha256:b030125496b9da9561118260e3ba28b5a7d10964f9ed6cc3107722172d0a5b6d` |

子清单：

| 平台 | Digest |
|---|---|
| `linux/amd64` | `sha256:8000607a9e333e7f29fdf2076dad1165c785b1efddf66c57646ffcb6c4cb5d2f` |
| `linux/arm64` | `sha256:37713853aef6e71c0ebf014a9982bf926c43daa3180e5fe1310e3d8eea2ab82a` |

匿名 `docker manifest inspect kwink/homepivot:0.3.1` 与 `:latest` 均读回上述两个平台子清单，digest 一致。

## 6. 版本与三平台读回

| 项目 | 值 |
|---|---|
| Git tag | `v0.3.1` |
| Tag 对象 SHA | `9e3dc043709ad5dde131ee61e992596fd81cd992` |
| Tag 指向提交 | `5cf6cb73e8cbac6a8929cd500fb6c6fe54fbca6e` |
| 三远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `9e3dc043…` |
| 发布后 main 最新提交 | `9daf05ed1eae8aaf2cbc53a4a7be04379ec640a3`（清理旧版本包） |

发行版附件读回：

| 平台 | 结果 |
|---|---|
| GitHub | 匿名 API `200`，`size=200946`、`digest=sha256:6030e911…`；匿名下载 `200946` 字节，SHA256 一致 |
| GitCode | 匿名 API `200`，`size=200946`、`digest=sha256:6030e911…`；匿名下载 `200946` 字节，SHA256 一致 |
| Gitee | 匿名附件下载 HTTP `403`（平台限制）；令牌 `attach_files` API `200`，`size=200946`，与本地一致 |

## 7. 真机复验

复验路径：**0.3.0 → 0.3.1**（失败现场所在版本）。

完整步骤见 [upgrade-verification-0.3.1.md](./upgrade-verification-0.3.1.md)，关键检查点：

1. 升级前记录 `docker inspect` 镜像与挂载，确认 `<TRIM_PKGVAR>/homepivot -> /data`。
2. 安装 `homepivot_0.3.1_all_20261211.fpk`。
3. 升级日志应出现 `开始升级 0.3.0 -> 0.3.1（来源：TRIM_APPVER）`。
4. 升级后镜像为 `kwink/homepivot:0.3.1`，容器 `running`，数据卷与升级前一致。
5. 账号、HA 配置、户型（含底图/标定/门窗）、规则与审计记录完整。

## 8. 结论

- 真机失败根因已定位并修复，回调不再依赖错误的 `APP_VERSION` 与 `${TRIM_APPDEST}/manifest`。
- 六种版本来源均有本地可复现验证，失败路径也验证了数据保留。
- FPK、双架构镜像与三平台发行版均已发布；GitHub/GitCode 匿名 sha256 校验通过。
- Gitee 仅受平台匿名下载限制，已通过令牌 API 确认附件存在及大小。

# HomePivot 0.3.1 真机升级复验步骤

本次修复针对真机从 **0.3.0 升级到 0.3.1** 时弹出的：

```text
[homepivot][upgrade] 失败：无法从 manifest 或 APP_VERSION 确定新版本号
```

根因：fnOS 注入的版本变量是 `TRIM_APPVER`，不是 `APP_VERSION`；同时安装后的 manifest 位于
`/var/apps/homepivot/manifest`，不在 `${TRIM_APPDEST}/manifest`。0.3.0 的回调只认后两者，
所以在真机上必然取不到版本号。

## 1. 升级前确认现场

在 fnOS 终端执行并保存输出：

```bash
docker inspect homepivot-api --format '{{.Config.Image}} {{.State.Status}}'
docker inspect homepivot-api --format '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}'
ls -la /var/apps/homepivot 2>/dev/null
cat /var/apps/homepivot/manifest 2>/dev/null | grep -E '^\s*(appname|version)\s*='
```

通过标准：

- 当前镜像为 `kwink/homepivot:0.3.0`，容器为 `running`。
- `/var/apps/homepivot/manifest` 存在，且 `version=0.3.0`。
- 数据卷包含 `<TRIM_PKGVAR>/homepivot -> /data`。

进入应用「连接设置 → 备份与迁移」导出一次备份，保存到 NAS 之外的电脑。

## 2. 安装 0.3.1 FPK

1. 在 fnOS 应用中心手动安装 `homepivot_0.3.1_all_*.fpk`。
2. 等待升级完成，不应再弹出「无法从 manifest 或 APP_VERSION 确定新版本号」。
3. 若仍失败，立即查看升级日志：

```bash
cat "${TRIM_TEMP_LOGFILE:-/tmp/homepivot-upgrade.log}"
```

0.3.1 的日志会明确输出：

```text
[homepivot][upgrade] 版本环境：TRIM_APPVER=0.3.1 TRIM_OLD_APPVER=0.3.0 APP_VERSION=<unset>
[homepivot][upgrade] 开始升级 0.3.0 -> 0.3.1（来源：TRIM_APPVER）
```

如果 `TRIM_APPVER` 为空，应看到来源为 `manifest:/var/apps/homepivot/manifest` 或
`compose:/.../docker-compose.yaml`，仍应成功。

## 3. 验证升级结果

```bash
docker inspect homepivot-api --format '{{.Config.Image}} {{.State.Status}}'
docker images | grep kwink/homepivot
```

通过标准：

- 镜像为 `kwink/homepivot:0.3.1`，容器 `running`。
- 数据卷仍为 `<TRIM_PKGVAR>/homepivot -> /data`，路径与升级前一致。
- 打开 `/app/homepivot` 页面正常，账号、HA 配置、户型（含底图/标定/门窗）、规则与审计记录都在。
- 抽查健康接口：

```bash
curl -s http://127.0.0.1:8787/api/v1/health
```

返回中 `status=ok`，`schemaVersion` 与升级前一致或更高。

## 4. 升级日志诊断字段

0.3.1 回调在失败时会写入以下字段，便于定位：

- `TRIM_APPVER` / `TRIM_OLD_APPVER` / `APP_VERSION` 是否为空
- `TRIM_APPDEST` / `TRIM_PKGVAR` / `PKG_ROOT` 实际值
- 每个 manifest 候选路径及是否存在
- `target/docker/docker-compose.yaml` 是否存在
- `/var/apps/homepivot` 与 `target` 目录内容

## 5. 回滚

若 0.3.1 仍失败：

1. 在应用中心重装 0.3.0。
2. 若容器未恢复，执行：

```bash
docker rm -f homepivot-api
docker run -d --name homepivot-api --restart unless-stopped --network host \
  -e SOCKET_PATH=/host/app.sock \
  -e HOMEPIVOT_DATA_DIR=/data \
  -e HOMEPIVOT_GATEWAY_PREFIX=/app/homepivot \
  -e HOMEPIVOT_GATEWAY_MODE=true \
  -v <TRIM_APPDEST>:/host \
  -v <TRIM_PKGVAR>/homepivot:/data \
  kwink/homepivot:0.3.0
```

回滚不会删除 `/data`。回滚后核对第 1 节的数据项，并提供第 4 节日志。

## 6. 本地可复现验证

无需 fnOS 真机，可用 Docker 复现六种版本来源场景：

```bash
npm run test:fnos-upgrade
```

通过标准：输出 6 个 `PASS`，覆盖：

1. `TRIM_APPVER` 官方环境变量
2. `upgrade_init` 状态文件兜底
3. 包根 manifest
4. `/var/apps/homepivot/manifest`
5. 新包 compose 镜像 tag
6. 所有来源缺失时失败、输出诊断且保留数据

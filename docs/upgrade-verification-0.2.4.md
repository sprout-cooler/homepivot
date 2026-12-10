# HomePivot 0.2.4 真机升级验证步骤

本步骤用于从 `0.2.3`（或更早版本）升级到 `0.2.4`，重点验证三件事：

1. FPK 升级回调用新镜像重建容器。
2. `TRIM_PKGVAR` 下的数据卷不丢失。
3. 数据库 migration 能增量升级到 schema v2。

> 建议先在测试 NAS 或可回滚环境执行；生产环境请先导出备份并记录升级前状态。

## 1. 升级前记录

在 fnOS 终端执行并保存输出：

```bash
docker ps --filter name=homepivot-api
docker inspect homepivot-api --format '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}'
docker inspect homepivot-api --format '{{.Config.Image}}'
```

确认数据卷挂载包含：

```text
<TRIM_PKGVAR>/homepivot -> /data
```

在应用内记录以下数据，升级后逐项比对：

- 「账号」页的本地账号数量与用户名。
- 「连接设置」中的 HA 地址、模式、白名单数量。
- 「户型」页的底图、房间数量、设备点数量、比例标定与房间面积。
- 「规则」页的规则数量与运行记录数量。
- 「审计」页最近一条记录的时间。

然后进入「连接设置 → 备份与迁移」，点「导出备份」，把 JSON 文件保存到 NAS 之外的电脑。

## 2. 安装新版 FPK

1. 在 fnOS 应用中心手动安装 `homepivot_0.2.4_all_*.fpk`。
2. 观察升级进度直至完成，应用状态显示「运行中」。
3. 若升级失败，先不要卸载应用；保留现场并执行：

```bash
cat "${TRIM_TEMP_LOGFILE:-/tmp/homepivot-upgrade.log}"
docker ps -a --filter name=homepivot-api
docker images | grep kwink/homepivot
```

## 3. 验证升级回调

```bash
docker inspect homepivot-api --format '{{.Config.Image}} {{.State.Status}}'
```

通过标准：

- 镜像为 `kwink/homepivot:0.2.4`。
- 容器状态为 `running`。
- 数据卷仍挂载到 `/data`，路径与升级前一致。

```bash
docker exec homepivot-api sh -c 'node --input-type=module -e "
import { createRequire } from \"node:module\";
const require = createRequire(import.meta.url);
const { DatabaseSync } = require(\"node:sqlite\");
const db = new DatabaseSync(\"/data/homepivot.db\");
console.log(db.prepare(\"SELECT version, name FROM schema_migrations ORDER BY version\").all());
"'
```

通过标准：输出包含 `version: 1` 与 `version: 2`，说明 migration 台账已建立且 v2 已应用。

## 4. 验证数据保留

逐项检查：

- 打开 `/app/homepivot`，页面正常显示，不是白屏或 JSON 报错。
- 「账号」页本地账号数量、用户名与升级前一致；成员仍可登录。
- 「连接设置」HA 地址、模式、白名单与升级前一致；`/api/v1/health` 返回 `status=ok` 且 `schemaVersion=2`。
- 「户型」页底图仍显示；房间、设备点位置不变；比例标定与房间面积仍在。
- 「规则」页规则数量与运行记录保留。
- 「审计」页历史记录保留，且新增一条 `backup/export` 审计（若执行过导出）。

接口抽查：

```bash
curl -s http://127.0.0.1:8787/api/v1/health
```

仍建议再次导出一次备份，确认升级后的数据可完整导出。

## 5. 回滚方案

升级失败或数据异常时：

1. 在 fnOS 应用中心安装 `0.2.3` 的 FPK。
2. 若旧容器未自动恢复，执行：

```bash
docker rm -f homepivot-api
docker run -d --name homepivot-api --restart unless-stopped --network host \
  -e SOCKET_PATH=/host/app.sock \
  -e HOMEPIVOT_DATA_DIR=/data \
  -e HOMEPIVOT_GATEWAY_PREFIX=/app/homepivot \
  -e HOMEPIVOT_GATEWAY_MODE=true \
  -v <TRIM_APPDEST>:/host \
  -v <TRIM_PKGVAR>/homepivot:/data \
  kwink/homepivot:0.2.3
```

> 回滚不会删除 `/data`。若 migration 已升级到 v2，0.2.3 仍可读取原有表结构；但升级前导出的 JSON 备份只能在 0.2.4 及以上版本导入（旧版本没有备份接口）。

3. 回滚后核对本文第 4 节的数据项。

## 6. 失败时请提供

- 升级前后 `docker inspect` 的镜像与挂载输出。
- `/tmp/homepivot-upgrade.log` 或 `TRIM_TEMP_LOGFILE` 指向的日志。
- `docker logs homepivot-api --tail 200`。
- `TRIM_PKGVAR/homepivot` 目录文件列表与 `homepivot.db` 大小。
- 页面截图与失败接口的返回体。

# HomePivot 0.8.7 发布与验证清单

> 目标：修复飞牛应用中心第二次驳回的「应用新建自定义 Docker bridge，额外占用网段」问题——两份 compose 都不再声明 `networks:` 与任何网段，改为复用 fnOS 系统网络 `trim-default`（系统没有时回退 Docker 内置默认 `bridge`），同时保持 fnOS 网关 `/app/homepivot`（含 WebSocket）、登录态、静态资源、户型底图上传、`docker-project` 声明与升级/回滚兼容不回退。

## 1. 版本与产物

| 项目 | 值 |
|---|---|
| manifest 版本 | `0.8.7` |
| FPK | `releases/homepivot_0.8.7_all_20261220.fpk` |
| FPK 大小 | 457,861 字节 |
| FPK SHA256 | `812437f20cb8f424e67c4dbcafcda7d6b1584b4533b2eafab31a5ed416c53d07` |
| 签名 | `META-INF/signature.json`：`RSA-SHA256` / version 1；证书指纹 `0429043f4885d12c…` |
| checksums | `META-INF/checksums.json`：19 个文件逐项 SHA256 一致 |
| 打包门禁 | `npm run gate` → `打包门禁通过：版本 0.8.7` |
| 构建提交 | `162e4444fb3495ac4783a5441b7da02d82706c36` |

## 2. 网络模式说明（提交审核可直接引用）

**使用哪个网络**

- FPK（应用中心安装）：`network_mode: ${HOMEPIVOT_DOCKER_NETWORK:-trim-default}`，默认直接加入 fnOS 系统已创建的网络 `trim-default`。
- 普通 Docker（`infra/docker/docker-compose.yaml`）：`network_mode: ${HOMEPIVOT_DOCKER_NETWORK:-bridge}`，使用 Docker 内置默认 `bridge`。
- 两份 compose 都不再出现 `networks:` 块，也没有 `driver`、`driver_opts`、`ipam`、`subnet` 或任何网段声明。应用不创建网络，只复用已有网络。

**判断依据与回退逻辑**

- `infra/fnos/cmd/install_callback`：安装时执行 `docker network inspect trim-default`；存在则删除 compose 目录下遗留的 `.env`（走默认 `trim-default`），不存在则写入 `HOMEPIVOT_DOCKER_NETWORK=bridge`。
- `infra/fnos/cmd/upgrade_callback`：升级时同样探测，`trim-default` 缺失则把 `HOMEPIVOT_DOCKER_NETWORK` 导出为 `bridge` 并写入 `${TRIM_APPDEST}/docker/.env`，升级与回滚的 `compose up` 都继承该值，后续应用中心直接拉起也读取同一份 `.env`。
- 普通 Docker 形态无需探测：Docker 一定提供内置 `bridge`，所以直接用 `bridge`。

**为什么满足审核要求**

1. 不再新建任何 Docker 网络，因此不额外占用 NAS 网段，也不会与用户已有网段冲突。
2. `trim-default` 是 fnOS 系统预创建的网络，应用只是加入它，与平台默认行为一致；只有系统没有该网络时才退到 Docker 自带 `bridge`。
3. 不需要独立网络：应用不使用固定网段、固定容器 IP、容器间自定义 DNS 服务发现或需要独立广播域的协议；与 Home Assistant 的通信走用户填写的地址（同机时可用 `host.docker.internal`）。
4. 与「host 网络」问题一并解决：容器仍处于桥接隔离，不共享 NAS 网络命名空间。

**端口冲突处理**

- FPK 只把容器内 8787（TCP→Socket 桥接，用于本机排障与健康检查）绑定到宿主机回环地址：`127.0.0.1:${HOMEPIVOT_HTTP_PORT:-18787}`，不对局域网暴露。
- 端口可配置：冲突时在安装参数或 `.env` 里改 `HOMEPIVOT_HTTP_PORT` 即可，无需改动网络。
- fnOS 网关链路不依赖该端口：网关经 `${TRIM_APPDEST}/app.sock` 转发 `/app/homepivot`，即使回环端口被占用，应用中心访问与 WebSocket 仍可用；manifest 保持 `checkport=false`，避免端口占用阻断安装。
- 普通 Docker 形态端口为 `${HOMEPIVOT_PORT:-8787}`，冲突时改环境变量即可。

**网段冲突防护措施**

- 不声明任何网段与 IPAM，网络的地址池完全由 fnOS / Docker 管理；应用侧不存在可被覆盖的固定网段。
- 打包门禁 `scripts/check-package.mjs` 强制校验：禁止 `network_mode: host`、禁止 `networks:` 块、禁止 `driver` / `driver_opts` / `ipam` / `subnet` 行，并要求 `network_mode` 的默认网络与 `ports` 存在，防止以后回退到自建网络。

## 3. 代码变更

| 文件 | 变更 |
|---|---|
| `infra/fnos/app/docker/docker-compose.yaml` | 改为 `network_mode: ${HOMEPIVOT_DOCKER_NETWORK:-trim-default}`，删除 `networks:`；保留 Socket 挂载、回环端口、`extra_hosts`、Socket healthcheck |
| `infra/docker/docker-compose.yaml` | 改为 `network_mode: ${HOMEPIVOT_DOCKER_NETWORK:-bridge}`，删除 `networks:`；保留 `ports` 与 TCP healthcheck |
| `infra/fnos/cmd/install_callback` | 探测 `trim-default`，缺失时写 `.env` 回退 `bridge` |
| `infra/fnos/cmd/upgrade_callback` | 新增 `prepare_docker_network`，导出变量并写入 `.env`，升级与回滚共用 |
| `scripts/check-package.mjs` | 门禁改为「禁止 `networks:` 块与自定义驱动/网段、禁止 host 网络、必须声明 ports 与 network_mode 默认网络」 |
| `scripts/test-fnos-upgrade.mjs` | 新增场景 11（`trim-default` 缺失回退 `bridge`）与场景 12（复用系统网络） |
| `README.md` | 部署形态说明与 0.8.7 版本表条目 |

未改动：`config/resource`（`docker-project` 仍为 `{ "name": "homepivot", "path": "docker" }`）、`config/privilege`、`ui/config` 网关声明、`apps/api/src/socket-bridge.ts`。

## 4. 本地验证

### 4.1 单元/集成测试与门禁

```text
npm test                  47 个测试文件、323 个测试通过
npm run smoke:ws          ready 帧、entity 事件、未登录拒绝均符合预期
npm run typecheck         通过
npm run gate              打包门禁通过：版本 0.8.7
npm run test:fnos-upgrade PASS=12 FAIL=0
```

升级演练新增的两个网络场景：

- 系统没有 `trim-default`：日志输出「系统网络 trim-default 不存在，回退 Docker 内置 bridge」，`.env` 内容为 `HOMEPIVOT_DOCKER_NETWORK=bridge`，数据目录保留。
- 系统存在 `trim-default`：日志输出「Docker 网络：trim-default」，`.env` 记录同一值。

### 4.2 0.8.7 镜像容器实跑

使用 FPK 同款 compose（以具名卷替代 `TRIM_APPDEST` / `TRIM_PKGVAR`），镜像 `kwink/homepivot:0.8.7-amd64`，容器内 `HOMEPIVOT_IMAGE_TAG=0.8.7`。

**场景 A：系统存在 `trim-default`（默认路径）**

```text
NetworkMode = trim-default
Health      = healthy
Ports       = 127.0.0.1:18787 -> 8787/tcp
```

**场景 B：删除 `trim-default` 并设置 `HOMEPIVOT_DOCKER_NETWORK=bridge`（回退路径）**

```text
NetworkMode = bridge
Health      = healthy
Ports       = 127.0.0.1:18788 -> 8787/tcp
```

**宿主机经回环端口（TCP）验证**（两个场景均执行，带 `/app/homepivot` 前缀，全部 PASS）：

- 首页 `/app/homepivot/` 200，注入 `<base href="/app/homepivot/">`
- `/api/v1/health` 200，`gatewayPrefix=/app/homepivot`、`version=0.8.7`
- 裸前缀 `/app/homepivot` 302 到 `/app/homepivot/`
- 静态资源 `/app/homepivot/assets/index-CZK_Tf88.js` 200
- `/api/v1/auth/me`：匿名 401；首次创建管理员 200；本地账号登录 200；带会话 200；网关身份头 200（`source=gateway`）
- 户型底图上传 `POST /api/v1/layout/image` 200；读回 200 且 PNG 魔数正确
- WebSocket `/app/homepivot/ws/events` 101，收到 `{"type":"ready"}`（网关身份与会话两种方式）

**容器内经 Unix Socket（fnOS 网关链路）验证**（两个场景均执行，全部 PASS）：首页、健康检查、`auth/me`、静态资源、底图上传与读回、WebSocket 101 + ready。

**兼容性**：healthcheck 仍直接经挂载的 `/host/app.sock` 请求 `/api/v1/health`，0.8.4 等只监听 Socket 的旧镜像在回滚时也能判定为健康；升级与回滚都继承同一个 `HOMEPIVOT_DOCKER_NETWORK`，不会因为网络变化导致回滚失败。

## 5. 镜像构建与推送

`0.8.7` 与 `latest` 指向同一个 manifest list：

- manifest list digest：`sha256:7cc09165f63b3e4ce97542faec7de1ed3bc9a6bf88428138fda28229dd34cdfe`
- 匿名 Registry API 读回（不带凭据）：两个标签均 200、digest 相同，子清单为 `linux/amd64` 与 `linux/arm64`

| 架构 | manifest digest | config digest |
|---|---|---|
| linux/amd64 | `sha256:c93b9337359fadf64a341f00523410f03e6c3d6c437ea2d0d26ac7efa923ba9f` | `sha256:5d308f66c4993bb040abf116a900cda65276dde0abb5a224c6988e2a68d8387c` |
| linux/arm64 | `sha256:49dfe8b36656839b1db8168ba3d4d1a3640cafb141e03cb5f94f60dc0cddf6c5` | `sha256:f9687cbef4d14166a5b7aabf4fd83194bf121c51c7191fff54689b2cb8eb3854` |

实际推送方式（按架构分别构建后写入统一 manifest list）：

```powershell
docker build --platform linux/amd64 -f infra/docker/Dockerfile `
  -t kwink/homepivot:0.8.7-amd64 --build-arg IMAGE_TAG=0.8.7 --provenance=false --sbom=false .
docker build --platform linux/arm64 -f infra/docker/Dockerfile `
  -t kwink/homepivot:0.8.7-arm64 --build-arg IMAGE_TAG=0.8.7 --provenance=false --sbom=false .
docker push kwink/homepivot:0.8.7-amd64
docker push kwink/homepivot:0.8.7-arm64
docker manifest create kwink/homepivot:0.8.7 --amend kwink/homepivot:0.8.7-amd64 --amend kwink/homepivot:0.8.7-arm64
docker manifest push kwink/homepivot:0.8.7
# latest 直接写入同一份 manifest 字节，保证与 0.8.7 digest 完全一致
```

## 6. 三平台发行版与匿名校验

| 平台 | 发行版地址 | 匿名读回 | FPK SHA256 |
|---|---|---|---|
| GitHub | https://github.com/sprout-cooler/homepivot/releases/tag/v0.8.7 | 200，1 个附件 | 与正本一致 |
| Gitee | https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.8.7 | 200，FPK 附件存在 | 与正本一致 |
| GitCode | https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.8.7 | 200，FPK 附件存在 | 与正本一致 |

- GitHub release id `489830941`；Gitee release id `1483437`；GitCode 以 tag `v0.8.7` 标识。
- 匿名下载三平台附件，均为 457,861 字节，SHA256 全部为 `812437f20cb8f424e67c4dbcafcda7d6b1584b4533b2eafab31a5ed416c53d07`。
- 幂等重跑 `node scripts/release.mjs --yes`：三平台均复用已有发行版，同名附件跳过，未重复创建或覆盖。
- `releases/` 只保留 `homepivot_0.8.7_all_20261220.fpk`，0.8.6 旧包已删除并推送到三个远端。

## 7. 发布后复核命令

```powershell
# 镜像：匿名 Registry API（两个标签 digest 应一致，且包含 amd64/arm64）
node .tmp/verify-registry.mjs

# 发行版：匿名下载附件并比对 SHA256
node .tmp/verify-release-assets.mjs

# 幂等：再次执行发布脚本，应全部命中已有发行版
node scripts/release.mjs --yes
```

## 8. 回滚预案

- 升级回调保留旧镜像回滚：新容器不健康或 `compose up` 失败时用 `TRIM_OLD_APPVER` 重新拉起旧镜像，数据目录 `TRIM_PKGVAR/homepivot` 不动；回滚同样使用升级时确定的网络变量。
- 网络回退只需在安装参数或 `${TRIM_APPDEST}/docker/.env` 中设置 `HOMEPIVOT_DOCKER_NETWORK=bridge`，无需改代码、无需重建网络。
- 若镜像推送后发现问题，可在 Docker Hub 把 `0.8.7`/`latest` 回指 `0.8.6` 的 manifest list，并在应用中心发布修订版 FPK。

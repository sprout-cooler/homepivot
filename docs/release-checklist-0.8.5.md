# HomePivot 0.8.5 发布与验证清单

> 目标：修复飞牛应用中心审核驳回的「Docker host 网络」问题，改为 bridge 网络，同时保持 fnOS 网关 `/app/homepivot`（含 WebSocket）、登录态、静态资源、户型底图上传与 `docker-project` 声明不回退。

## 1. 版本与产物

| 项目 | 值 |
|---|---|
| manifest 版本 | `0.8.5` |
| FPK | `releases/homepivot_0.8.5_all_20261216.fpk` |
| FPK 大小 | 456,619 字节 |
| FPK SHA256 | `617ba790750015243269c67a61ddd8bd180f07dc207ae1041d28f7ffc18cbd5b` |
| 签名 | `META-INF/signature.json`：`RSA-SHA256` / version 1；证书指纹 `0429043f4885d12c…` |
| checksums | `META-INF/checksums.json`：19 个文件逐项 SHA256 一致 |
| 打包门禁 | `node scripts/check-package.mjs releases/homepivot_0.8.5_all_20261216.fpk` → `打包门禁通过：版本 0.8.5` |

## 2. 网络模式修复

- `infra/fnos/app/docker/docker-compose.yaml`：移除 `network_mode: host`，声明 `networks.default.driver: bridge`；容器内 8787 通过 `ports` 只映射到宿主机回环地址 `127.0.0.1:${HOMEPIVOT_HTTP_PORT:-18787}`。
- `infra/docker/docker-compose.yaml`：显式声明 bridge 网络，保留普通 Docker 部署的 `ports` 映射。
- `apps/api/src/socket-bridge.ts`：新增 TCP→Unix Socket 桥接。fnOS 网关仍直连 `${TRIM_APPDEST}/app.sock`，桥接只负责让 compose 端口映射、健康检查与本机排障走同一个服务实例。
- `infra/fnos/cmd/upgrade_callback`：新增 `container_health` / `wait_container_ready`，升级与回滚都要等容器进入 `healthy`（旧 compose/旧镜像无 healthcheck 时按已运行放行）；健康检查不再依赖 host 网络。
- 两份 compose 均新增 healthcheck：FPK 直接经 `/host/app.sock` 请求 `/api/v1/health`（旧镜像只监听 Socket 时回滚也能判定健康），普通 Docker 走 `http://127.0.0.1:8787/api/v1/health`；`interval=10s`、`start_period=15s`、`retries=3`。
- `scripts/check-package.mjs`：新增门禁，禁止 compose 使用 `network_mode: host`，且必须声明 `ports`。
- HA 与 NAS 同机部署时使用 `host.docker.internal` 访问宿主机（compose 已加 `extra_hosts`），不再依赖 host 网络。
- 未改动 `config/privilege`、`config/resource`（`docker-project` 仍为 `{ "name": "homepivot", "path": "docker" }`）与 `ui/config` 网关声明。

## 3. 本地验证

### 3.1 单元/集成测试

```text
npm run typecheck     通过
npm test              47 个测试文件、319 个测试通过（新增 socket-bridge 测试）
npm run gate          通过
npm run test:fnos-upgrade   PASS=10 FAIL=0
```

### 3.2 bridge 容器实跑

使用 FPK 同款 compose（测试时以具名卷替代 `TRIM_APPDEST`）启动 bridge 容器：

```text
NetworkMode = hpverify_default（bridge，非 host）
Ports       = 127.0.0.1:18787 -> 8787/tcp
Health      = healthy
Socket      = /host/app.sock 存在
```

**宿主机经端口映射（TCP）验证**，带 `/app/homepivot` 前缀：

- 首页 `/app/homepivot/` 200，注入 `<base href="/app/homepivot/">`
- `/api/v1/health` 200，`gatewayPrefix=/app/homepivot`、`version=0.8.5`
- `/api/v1/auth/me`：匿名 401；首次创建管理员 200；本地账号登录 200；带会话 200
- 静态资源 `/app/homepivot/assets/*.js` 200
- 户型底图上传 `POST /api/v1/layout/image` 200；读回 200 且 PNG 魔数正确
- WebSocket `/app/homepivot/ws/events` 101，收到 `{"type":"ready"}`
- 裸前缀 `/app/homepivot` 302 到 `/app/homepivot/`

**旧镜像回滚健康检查验证**：用新的 FPK compose（socket healthcheck）+ `kwink/homepivot:0.8.4-amd64` 启动容器，旧镜像只监听 Unix Socket，健康状态为 `healthy`，证明升级回调回滚到 0.8.4 时不会被新健康检查误判。

**容器内经 Unix Socket（fnOS 网关链路）验证**：

- 首页、健康检查、`auth/me`（`X-Trim-*` 网关身份为 admin）、静态资源、底图上传与读回、WebSocket 101 + ready 全部通过
- 网关身份头仍由应用侧做角色校验，未绕过登录态

### 3.3 镜像构建

本机已完成双架构构建（OCI 布局，尚未推送）：

| 架构 | manifest digest | config digest | OCI 产物 | OCI SHA256 |
|---|---|---|---|---|
| linux/amd64 | `sha256:d6b5a17fd84b24e78eb11b76dd4add0cb04d5c69c591d571fb1069682a6e0f7a` | `sha256:e3d915e034ab0fc8414483182b91c134e04cc5c954a288d2fab5803dcc65d30c` | `.tmp/oci-amd64.tar`（165,960,704 B） | `855774e892b46ba9019c093761823e750ff8992ab1bd885debbbac8ec8cca9a9` |
| linux/arm64 | `sha256:fe48a5b3ac5a63468a1c6118e1559db7b2699e480b6e0a479e9b6fafaa9393f1` | `sha256:525def58727f518c6725f9a0c6432dec563d070466bd789ae98226b3c40bcb9f` | `.tmp/oci-arm64.tar`（162,905,600 B） | `661b918b5d309852f354880daf96fd03f1ad81bf82785d1a1b216456f00c7f5c` |

构建命令（不依赖 Docker Hub 拉取，使用本机缓存的基础镜像）：

```powershell
docker --context default buildx build --builder default --platform linux/amd64 `
  -f infra/docker/Dockerfile --build-arg IMAGE_TAG=0.8.5 --provenance=false --sbom=false `
  --output type=oci,dest=.tmp/oci-amd64.tar .

docker --context default buildx build --builder default --platform linux/arm64 `
  -f infra/docker/Dockerfile --build-arg IMAGE_TAG=0.8.5 --provenance=false --sbom=false `
  --output type=oci,dest=.tmp/oci-arm64.tar .
```

## 4. 未完成项：镜像推送与三平台发行版

本轮**未推送** `kwink/homepivot:0.8.5` / `latest`，因此**未发布** GitHub/Gitee/GitCode 发行版。

原因（实测）：

1. 本机 Docker CLI 凭据库没有 Docker Hub 凭据：`docker-credential-desktop get` 对 `https://index.docker.io/v1/` 返回 `credentials not found in native keychain`；仅存在 Docker Desktop 的 Hub 会话 token（不能直接作为 registry Bearer token 使用）。
2. Docker 守护进程无法直连 `registry-1.docker.io`：直连 IPv6 超时；配置 Docker Desktop 代理后返回 `EOF`。命令行侧经本地代理访问 registry 正常（`curl -x http://127.0.0.1:7897` 返回 401，说明链路可达）。
3. 未发布 FPK 的原因：镜像未上架时发布 0.8.5 会让应用中心安装/升级失败，因此按「不发布半成品」处理。

## 5. 继续发布的最短路径

1. 启动本地代理（Clash Verge，混合端口 7897），并确保 Docker Desktop 能经代理访问 Docker Hub。
2. 登录 Docker Hub（任选其一）：
   - `docker login -u kwink`（交互输入 PAT）；
   - 或向发布执行者提供具有 `kwink/homepivot` push 权限的 PAT。
3. 推送双架构镜像（推荐一条命令直接推 manifest list）：

```powershell
docker --context default buildx build --builder default `
  --platform linux/amd64,linux/arm64 `
  -f infra/docker/Dockerfile `
  -t kwink/homepivot:0.8.5 -t kwink/homepivot:latest `
  --build-arg IMAGE_TAG=0.8.5 --provenance=false --sbom=false --push .
```

4. 读回验证（命令行侧需要代理）：

```powershell
$env:HTTPS_PROXY='http://127.0.0.1:7897'
docker buildx imagetools inspect kwink/homepivot:0.8.5
# 期望看到 linux/amd64 与 linux/arm64 两个 manifest
```

5. 发布三平台发行版：

```powershell
node scripts/release.mjs --dry-run
node scripts/release.mjs --yes
```

6. 发布后按既有流程做匿名读回与 SHA256 校验：GitHub/Gitee/GitCode 发行版页面匿名下载 `homepivot_0.8.5_all_20261216.fpk`，比对 `617ba790…cbd5b`；同时确认发行版说明中的镜像标签与 `imagetools inspect` 一致。

## 6. 回滚预案

- 升级回调已保留旧镜像回滚：新容器不健康或 compose 失败时用 `TRIM_OLD_APPVER` 重新拉起旧镜像，数据目录 `TRIM_PKGVAR/homepivot` 不动。
- 网络回退只需把 compose 的 `ports` 与 `networks` 恢复为旧版 host 写法（不建议，审核已驳回）；应用侧无需改代码。
- 若镜像推送后发现问题，可在 Docker Hub 将 `0.8.5`/`latest` 回指 `0.8.4`，并在应用中心发布修订版 FPK。

# AGENTS.md · HomePivot 项目规则

> 本文件适用于本项目。上级 `E:/Project/FN/AGENTS.md` 是项目群统一规则（铁律 0、0-B ~ 0-K），
> 本文件只写**本项目落地事实**，不重复抄全文；冲突时以统一版本的第 0 条元铁律为准。

## 适用与阅读顺序

1. 先读上级 `E:/Project/FN/AGENTS.md` —— 元铁律 0（取证）、0-B（默认授权）、0-C（真机验证分工）、
   0-D（文档同步）、0-E（产物落点）、0-F/0-G/0-H（发行版与一键发版）、0-I（releases 只留最新）、
   0-J（第三次反馈必换方案）、0-K（**Docker Hub 镜像同步**）。
2. 本项目专项事实见下节；版本唯一事实源是 `infra/fnos/manifest` 的 `version`。

## 🔺 0-K. Docker Hub 镜像同步（本项目落地）

> 完整规则见上级 `FN/AGENTS.md` 铁律 0-K，本节只列本项目事实。

| 项 | 值 |
|---|---|
| 镜像 | `kwink/homepivot`（<https://hub.docker.com/r/kwink/homepivot>） |
| 架构 | `linux/amd64` + `linux/arm64`，**两个都必须推**（对外已承诺双架构）；`scripts/publish-image.sh` **默认双架构**（2026-12-20 新增） |
| 版本来源 | `infra/fnos/manifest` 的 `version`（compose 里 `kwink/homepivot:${APP_VERSION:-<版本>}` 必须一致） |
| 发布入口 | `bash scripts/publish-image.sh`（默认双架构构建 + 推 `<版本>` 与 `latest`） |
| 校验 | 脚本内置：`docker manifest inspect` 断言两架构齐全 + 版本/latest 的 index digest 必须相同；手工复核同命令 |

**标准推送形态**：直接用脚本（内部即「分架构 `--load` → CLI 分别 push `:<版本>-<arch>` →
`buildx imagetools create` 合成 `<版本>` 与 `latest`」）。

- **builder 固定 `fn-push`（2026-12-21 定稿）**：本机只此一个 docker-container builder，同时构建
  `linux/amd64` + `linux/arm64`；`scripts/publish-image.sh` 的 `BUILDX_BUILDER` 默认值就是 `fn-push`。
  **不要再按项目或架构新建 builder**。它的 `buildkitd.toml` 含 `[dns] nameservers`
  （223.5.5.5 / 119.29.29.29 / 180.76.76.76）与 docker.io mirrors（docker.fnnas.com / docker.1ms.run），
  **创建时固化 —— 改配置只能 `docker buildx rm fn-push` 后按新配置重建**。
- **构建必须 `--network host`**：不加会因 buildkit 容器网络质量差导致 apt 类构建失败（实测 `exit 100`）。
- **合成 index + 回读验证通过后删本地中间镜像** `:<版本>-amd64` / `:<版本>-arm64`
  （曾把 Docker 数据盘顶到 89.83GB，清理后降到 17.30GB）；`--keep-intermediate` 可跳过；
  **只删本机，远端分架构 tag 保留**；删前先判断镜像存在，不得因不存在而报错退出。
- **脚本已具备的护栏**：`--dry-run`（只打印命令）/ `--no-push`（只构建）/ `--single-arch [amd64|arm64]`
  （应急单架构，会让 `latest` 降级）/ `--allow-overwrite`（默认禁止覆盖已发布版本）。
  任一架构构建或推送失败 → 立即非零退出，**不进合成步骤**，错误按架构粒度打印。
- `scripts/release.mjs` 第 6 步已接入（`--no-image` 跳过）；镜像失败则整次发版返回非零。
- **历史手工流程已被取代**：`docs/release-checklist-0.8.7.md` 里的
  `docker manifest create --amend` + `.tmp/retag-latest-087.mjs`（直接 PUT manifest 字节）
  组合已删除 —— `manifest create` 对已存在的 tag 是**追加**而非替换，才需要那个补丁；
  `imagetools create` 一次性把两个 tag 指向同一个新 index，不需要补丁。
  `.tmp/registry-check.mjs` 的校验逻辑也已内置进脚本。

- **失败必须报告到架构粒度**：哪几个架构成功、哪个没成功、原始错误；不得因 amd64 成功就说「已发布」。
- **已知坑（本项目实测记录）**：`docs/release-checklist-0.5.0.md` —— Docker Desktop 的
  docker-container builder 解析 `auth.docker.io` 时**优先走不可用的 IPv6**，导致 buildx 直推失败；
  改用默认 `desktop-linux` builder（走内置代理）才完成双架构推送。
  `0.8.0` 另记录 CLI 直连 `registry-1.docker.io` 走 IPv6 超时、`imagetools` 需经宿主代理。
- **令牌**：只用本机 `docker login` 的凭据助手 / 环境变量 / 用户级令牌文件，
  **绝不写进仓库、文档、提交记录、日志**。
- 2026-12-20 匿名核对：`0.8.7` 与 `latest` 均为 `amd64 + arm64`，与仓库内 fpk `0.8.7` 一致。

## 仓库地址（以 `git remote -v` 为唯一事实源）

| 远端 | 用途 | 地址 |
|---|---|---|
| `origin` | Gitee 主远端 | <https://gitee.com/cool_fashion_palace_2514978304/homepivot> |
| `mirror` | GitCode 镜像 | <https://gitcode.com/qq_38832318/homepivot> |
| `github` | GitHub 远端 | <https://github.com/sprout-cooler/homepivot> |

官网：<https://blog.kwink.cn>（`manifest` 的 `maintainer_url` / `distributor_url` 填官网）。

---

*规则来源：上级 `E:/Project/FN/AGENTS.md` + `fnos-app-sync-expert` 专家包。三者不得漂移。*

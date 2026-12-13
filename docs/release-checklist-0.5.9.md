# 0.5.9 发布检查清单

版本主题：2D 户型交互改造（点连线绘房间、移除吸附到相邻墙、顶点合并成共享墙、空 body 报错修复）。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.5.9`，changelog 已加 0.5.9 段
- [x] `README.md` 更新表新增 0.5.9 行，功能说明与操作步骤改为点连线 / 合并顶点
- [x] `package.json`（根与各 workspace）同步 0.5.9 —— `build:fpk -- --rebuild` 已同步
- [x] 两份 compose 镜像 tag 同步 0.5.9 —— 同上

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 37 文件 / 249 用例通过
- [x] `npm run gate`：「打包门禁通过：版本 0.5.9」

## 三、出包

- [x] `npm run build:fpk -- --rebuild`（内含前端构建、typecheck、FPK 签名与回读校验）
- [x] `releases/homepivot_0.5.9_all_20261213.fpk`：414,403 B，SHA256 `FDCDA1FE1BBEB6B84D682992F9BE47AFAAD1521CCC0B386A5CEFA433FF4A207A`
- [x] manifest 首字节 `61 70 70`（无 BOM，LF）

## 四、镜像

- [x] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.5.9 -t kwink/homepivot:latest --push .`
- [x] 匿名读回（registry token + `Accept: application/vnd.oci.image.index.v1+json`）：
  - `0.5.9` index `sha256:7504b77cd79ab2487a18940eaffba23f8ea07a179667b8ed691def75619eccd6`
  - `latest` 与 `0.5.9` 同一 digest
  - `linux/amd64` `sha256:9cbd97ce8be4800afbc89e3a83e741a86c0039e27cdd08423aef144fa4257816`
  - `linux/arm64` `sha256:79d4d11abd5ee15096f1795dbf079467913ab0c9e5e362de514c0e58c064557e`
  - 另有 2 个 attestation 子 manifest

## 五、三平台发行版

- [x] 提交 `439e6ae`（`release: v0.5.9`）并打 tag `v0.5.9`
- [x] `node scripts/release.mjs --yes --no-commit`：GitHub / Gitee / GitCode 均 `ok`
- [x] 匿名读回三平台发行版 ID、附件体积与附件 SHA256
- [x] 回填下表
- [x] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.5.9

## 六、证据

- [x] `docs/visual-evidence-0.5.9.md`：复现条件、8 条断言、实测消息、空 body 定位、13 张截图、已知限制
- [x] 改前 / 改后与绘制过程截图见 `.tmp/ui-check/shots/`（改前为 v0.5.8 worktree 实跑）

## 发行版

三平台下载物与本地 `releases/homepivot_0.5.9_all_20261213.fpk` 逐字节一致（同一 SHA256，
414,403 B）；校验副本在 `.tmp/readback-059/`，不属于发布物。发行版均指向 `439e6ae11a4df1bf578ffd7a17033ac0de1665c0`。

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | `480222131` | 414,403 B | `FDCDA1FE1BBEB6B84D682992F9BE47AFAAD1521CCC0B386A5CEFA433FF4A207A`（API `digest=sha256:fdcd…`） | 已发布并读回 |
| Gitee | `1446381` | 414,403 B | 同上（匿名下载实测） | 已发布并读回 |
| GitCode | tag `v0.5.9` | 414,403 B | 同上（匿名下载实测） | 已发布并读回 |

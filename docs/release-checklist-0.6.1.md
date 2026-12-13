# 0.6.1 发布检查清单

版本主题：底图锁定 + 拖框选点。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.1`，changelog 已加 0.6.1 段
- [x] `README.md` 更新表新增 0.6.1 行，户型说明与操作步骤补充锁定底图 / 拖框选点
- [x] `package.json` 与两份 compose 同步 0.6.1 —— `build:fpk -- --rebuild` 已同步

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 39 文件 / 266 用例通过
- [x] `npm run gate`：「打包门禁通过：版本 0.6.1」

## 三、出包

- [x] `npm run build:fpk -- --rebuild`
- [x] `releases/homepivot_0.6.1_all_20261213.fpk`：416,857 B，SHA256 `5F6655BE4C23837AE481518E4D14392F75AD195C94581290CBB51DA4F14889DA`
- [x] manifest 首字节 `61 70 70`（无 BOM，LF）

## 四、镜像

- [x] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.1 -t kwink/homepivot:latest --push .`
- [x] 匿名读回：`0.6.1` 与 `latest` 同一 index `sha256:993660c30c61e9a4c34a8fd553c13093b66b6e9bcbbdcd455ae6f6cf32a71ea2`；`linux/amd64` `sha256:aa489afa83cad1380613be0b477886a60f9ad70e047d03d07fd0ecb860ebbbb4`，`linux/arm64` `sha256:56014a219cea46ee96f9ac2bdfa808b89983036cc9f40efc64472f926c4e4aa5`

## 五、三平台发行版

- [x] 提交 `77f1564`（`release: v0.6.1`）并打 tag `v0.6.1`
- [x] `node scripts/release.mjs --yes --no-commit`：三平台均 `ok`
- [x] 匿名读回 ID / 体积 / SHA256（三平台下载物与本地逐字节一致）
- [x] 回填下表
- [x] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.1

## 六、证据

- [x] `docs/visual-evidence-0.6.1.md`
- [x] 锁定开关、框选过程、框选结果截图：`.tmp/ui-check/shots/lock-01..02.png`、`marquee-00..02.png`

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | `480287082` | 416,857 B | `5F6655BE4C23837AE481518E4D14392F75AD195C94581290CBB51DA4F14889DA` | 已发布并读回 |
| Gitee | `1446857` | 416,857 B | 同上 | 已发布并读回 |
| GitCode | tag `v0.6.1` | 416,857 B | 同上 | 已发布并读回 |

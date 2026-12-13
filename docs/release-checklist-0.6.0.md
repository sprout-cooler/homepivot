# 0.6.0 发布检查清单

版本主题：顶点插点改为按钮模式，双击只保留给画房间闭合。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.0`，changelog 已加 0.6.0 段
- [x] `README.md` 更新表新增 0.6.0 行，功能说明与操作步骤改为「加点」
- [x] `package.json` 与两份 compose 同步 0.6.0 —— `build:fpk -- --rebuild` 已同步

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 38 文件 / 258 用例通过
- [x] `npm run gate`：「打包门禁通过：版本 0.6.0」

## 三、出包

- [x] `npm run build:fpk -- --rebuild`
- [x] `releases/homepivot_0.6.0_all_20261213.fpk`：415,481 B，SHA256 `8938807836C19A7D31D4E08E038786208D78CFF9F7B9C390E6DD57CDC6DDF632`
- [x] manifest 首字节 `61 70 70`（无 BOM，LF）

## 四、镜像

- [x] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.0 -t kwink/homepivot:latest --push .`
- [x] 匿名读回：`0.6.0` 与 `latest` 同一 index `sha256:29cc6360ca0ec979c01d8859595a10a0dc3a192f2e5f5672e1b9add589ec13cf`；`linux/amd64` `sha256:41c7b51400ced4a8d4e1c741f05af98771463c8af5ff17a1eff9590618cb3c66`，`linux/arm64` `sha256:43ebabc870c2dd561a787b53802cd99bd7dabac448c2df672500de4c0d9de770`

## 五、三平台发行版

- [x] 提交 `03079b3`（`release: v0.6.0`）并打 tag `v0.6.0`
- [x] `node scripts/release.mjs --yes --no-commit`：三平台均 `ok`
- [x] 匿名读回 ID / 体积 / SHA256（三平台下载物与本地逐字节一致）
- [x] 回填下表
- [x] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.0

## 六、证据

- [x] `docs/visual-evidence-0.6.0.md`
- [x] 插点前 / 悬停中 / 插入后 / 拒绝预览截图：`.tmp/ui-check/shots/insert-01..05.png`

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | `480252736` | 415,481 B | `8938807836C19A7D31D4E08E038786208D78CFF9F7B9C390E6DD57CDC6DDF632` | 已发布并读回 |
| Gitee | `1446637` | 415,481 B | 同上 | 已发布并读回 |
| GitCode | tag `v0.6.0` | 415,481 B | 同上 | 已发布并读回 |

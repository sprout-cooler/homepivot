# 0.6.2 发布检查清单

版本主题：合并顶点贴合放行、合并后校验与回滚、目标吸附、文案同步。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.2`，changelog 已加 0.6.2 段
- [x] `README.md` 更新表新增 0.6.2 行
- [x] `package.json` 与两份 compose 同步 0.6.2 —— `build:fpk -- --rebuild` 已同步

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 40 文件 / 270 用例通过
- [x] `npm run gate`：「打包门禁通过：版本 0.6.2」

## 三、出包

- [x] `npm run build:fpk -- --rebuild`
- [x] `releases/homepivot_0.6.2_all_20261213.fpk`：422,123 B，SHA256 `B2EE7FD54336AEAC596D624863000CDB51E13F0647905509ABEFC606BE130596`
- [x] manifest 首字节 `61 70 70`（无 BOM，LF）

## 四、镜像

- [x] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.2 -t kwink/homepivot:latest --push .`
- [x] 匿名读回：`0.6.2` 与 `latest` 同一 index `sha256:71388facde1b4716eccca76d3a5424e867544387da86963f36da6bed9ea3bd85`；`linux/amd64` `sha256:de82afc2a81426d7703124d7cbe6dcf963a648e16672c125c95661238becaa20`，`linux/arm64` `sha256:87f7f5fad6ec547a0cffc25ea3bfdf6246fcd0175cd0418124b8dacf9c9ac527`

## 五、三平台发行版

- [x] 提交 `2093fb9`（`release: v0.6.2`）并打 tag `v0.6.2`
- [x] `node scripts/release.mjs --yes --no-commit`：三平台均 `ok`
- [x] 匿名读回 ID / 体积 / SHA256（三平台下载物与本地逐字节一致）
- [x] 回填下表
- [x] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.2

## 六、证据

- [x] `docs/visual-evidence-0.6.2.md`
- [x] 合并前 / 框选 / 合并后 / 保存后截图：`.tmp/ui-check/shots/merge-01..04.png`

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | `480341022` | 422,123 B | `B2EE7FD54336AEAC596D624863000CDB51E13F0647905509ABEFC606BE130596` | 已发布并读回 |
| Gitee | `1447209` | 422,123 B | 同上 | 已发布并读回 |
| GitCode | tag `v0.6.2` | 422,123 B | 同上 | 已发布并读回 |

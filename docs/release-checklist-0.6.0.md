# 0.6.0 发布检查清单

版本主题：顶点插点改为按钮模式，双击只保留给画房间闭合。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.0`，changelog 已加 0.6.0 段
- [x] `README.md` 更新表新增 0.6.0 行，功能说明与操作步骤改为「加点」
- [ ] `package.json` 与两份 compose 同步 0.6.0 —— 由 `build:fpk -- --rebuild` 完成

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 38 文件 / 258 用例通过
- [ ] `npm run gate`

## 三、出包

- [ ] `npm run build:fpk -- --rebuild`
- [ ] 记录 FPK 体积与 SHA256，校验 manifest 无 BOM + LF

## 四、镜像

- [ ] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.0 -t kwink/homepivot:latest --push .`
- [ ] 匿名读回 index 与子 digest

## 五、三平台发行版

- [ ] 提交并打 tag `v0.6.0`
- [ ] `node scripts/release.mjs --yes --no-commit`
- [ ] 匿名读回三平台 ID / 体积 / SHA256 并回填下表
- [ ] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.0

## 六、证据

- [x] `docs/visual-evidence-0.6.0.md`
- [x] 插点前 / 悬停中 / 插入后 / 拒绝预览截图：`.tmp/ui-check/shots/insert-01..05.png`

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | 待回填 | | | 待发布 |
| Gitee | 待回填 | | | 待发布 |
| GitCode | 待回填 | | | 待发布 |

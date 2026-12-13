# 0.6.3 发布检查清单

版本主题：墙带填充 / 描边 / 厚度 / 线型三态一致，选中反馈改为房间内缩高亮。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.3`，changelog 已加 0.6.3 段
- [x] `README.md` 更新表新增 0.6.3 行
- [ ] `package.json` 与两份 compose 同步 0.6.3 —— 待 `build:fpk -- --rebuild` 同步

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 40 文件 / 271 用例通过
- [ ] `npm run gate`：待跑

## 三、出包

- [ ] `npm run build:fpk -- --rebuild`
- [ ] FPK 体积与 SHA256 待记录
- [ ] manifest 首字节 `61 70 70`（无 BOM，LF）

## 四、镜像

- [ ] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.3 -t kwink/homepivot:latest --push .`
- [ ] 匿名读回 index 与两个子 digest

## 五、三平台发行版

- [ ] 提交（`release: v0.6.3`）并打 tag `v0.6.3`
- [ ] `node scripts/release.mjs --yes --no-commit`：三平台均 `ok`
- [ ] 匿名读回 ID / 体积 / SHA256（三平台下载物与本地逐字节一致）
- [ ] 回填下表
- [ ] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.3

## 六、证据

- [x] `docs/visual-evidence-0.6.3.md`
- [x] 亮暗两套主题 × 合并前 / 选中时 / 合并后 截图：`.tmp/ui-check/shots/{light,dark}-wall-01..03*.png`
- [x] 墙体渲染属性读回：`.tmp/ui-check/wall-report-{light,dark}.json`

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | 待读回 | 待读回 | 待读回 | 待发布 |
| Gitee | 待读回 | 待读回 | 待读回 | 待发布 |
| GitCode | tag `v0.6.3` | 待读回 | 待读回 | 待发布 |

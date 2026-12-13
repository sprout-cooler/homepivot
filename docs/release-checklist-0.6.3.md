# 0.6.3 发布检查清单

版本主题：墙带填充 / 描边 / 厚度 / 线型三态一致，选中反馈改为房间内缩高亮。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.3`，changelog 已加 0.6.3 段
- [x] `README.md` 更新表新增 0.6.3 行
- [x] `package.json` 与两份 compose 同步 0.6.3 —— `build:fpk -- --rebuild` 已同步

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 40 文件 / 271 用例通过
- [x] `npm run gate`：「打包门禁通过：版本 0.6.3」

## 三、出包

- [x] `npm run build:fpk -- --rebuild`
- [x] `releases/homepivot_0.6.3_all_20261213.fpk`：422,476 B，SHA256 `6637F054E96D956207172C1413285B38881B46821E28472D29B7901D82BD8FE8`
- [x] manifest 首字节 `61 70 70`（无 BOM，LF）

## 四、镜像

- [x] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.3 -t kwink/homepivot:latest --push .`
- [x] 匿名读回：`0.6.3` 与 `latest` 同一 index `sha256:530d7e2a9189781cb8f69bbdcfd9e64716c146bd3c73c2d49cb8344814634475`；`linux/amd64` `sha256:8472a3b1e2a1f2c14f31ef24b044c3fb66f8e8812a1f0f0364cc26648852d0ca`，`linux/arm64` `sha256:a0772bc76f247ccf5c6dc0667179e9ac1f01a0c9dfbd8b551183eb73308e2a10`

## 五、三平台发行版

- [x] 提交 `d47f260`（`release: v0.6.3`）并打 tag `v0.6.3`
- [x] `node scripts/release.mjs --yes --no-commit`：三平台均 `ok`
- [x] 匿名读回 ID / 体积 / SHA256（三平台下载物与本地逐字节一致）
- [ ] 回填下表
- [ ] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.3

## 六、证据

- [x] `docs/visual-evidence-0.6.3.md`
- [x] 亮暗两套主题 × 合并前 / 选中时 / 合并后 截图：`.tmp/ui-check/shots/{light,dark}-wall-01..03*.png`
- [x] 墙体渲染属性读回：`.tmp/ui-check/wall-report-{light,dark}.json`

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | `480379276` | 422,476 B | `6637F054E96D956207172C1413285B38881B46821E28472D29B7901D82BD8FE8` | 已发布并读回 |
| Gitee | `1447451` | 422,476 B | 同上 | 已发布并读回 |
| GitCode | tag `v0.6.3` | 422,476 B | 同上 | 已发布并读回 |

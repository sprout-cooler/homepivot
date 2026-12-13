# 0.6.4 发布检查清单

版本主题：3D 取消默认动态剖切，墙按真实高度渲染，剖切降级为可选视图。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.6.4`，changelog 已加 0.6.4 段
- [x] `README.md` 更新表新增 0.6.4 行；「3D 视图」说明改为默认真实墙高 + 可选剖切视图
- [x] `package.json` 与两份 compose 同步 0.6.4 —— `build:fpk -- --rebuild` 已同步

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 40 文件 / 275 用例通过
- [x] `npm run gate`：「打包门禁通过：版本 0.6.4」
- [x] `0°–360°` 每 5° 关闭剖切旋转扫描：失败角度清单为空（0 个）

## 三、出包

- [x] `npm run build:fpk -- --rebuild`
- [x] `releases/homepivot_0.6.4_all_20261213.fpk`：423,375 B，SHA256 `0D50D37A4BA3A81C5E926BA87D733479D05CF369FDDF0300C48F92A99A03B134`
- [x] manifest 首字节 `61 70 70`（无 BOM，LF）；FPK 签名与 checksums 逐项校验通过

## 四、镜像

- [x] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.6.4 -t kwink/homepivot:latest --push .`
- [x] `0.6.4` 与 `latest` 同一 index `sha256:4d6bacbaf54f652ce7d03f6d1557110112ffb2bec9c0884b3c952c814a81a266`；`linux/amd64` `sha256:711262f96034cf91b5b3ad3305cbdd51b619ba402f22efbb2ae4cbf939357102`，`linux/arm64` `sha256:ec147ab98380981d1c7acdd40fffdc9e91a45c5098acf401ecdd62d31d1d364d`

## 五、三平台发行版

- [x] 提交 `release: v0.6.4` 并打 tag `v0.6.4`
- [x] `node scripts/release.mjs --yes --no-commit`：三平台均 `ok`
- [x] 匿名读回 ID / 体积 / SHA256（三平台下载物与本地逐字节一致）
- [x] 回填下表
- [x] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.6.4

## 六、证据

- [x] `docs/visual-evidence-0.6.4.md`
- [x] 亮暗主题 × 桌面/窄屏截图，同角度剖切关闭 / 开启对比：`.tmp/ui-check/shots/{light,dark}-3d-01..05-*.png`
- [x] 3D 工具栏状态读回：`.tmp/ui-check/cutaway-report.json`（引擎 `webgl`、`aria-pressed` 与文案随开关切换）

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | `480451288` | 423,375 B | `0D50D37A4BA3A81C5E926BA87D733479D05CF369FDDF0300C48F92A99A03B134` | 已发布，匿名下载逐字节一致 |
| Gitee | `1447829` | 423,375 B | 同上 | 已发布，匿名下载逐字节一致 |
| GitCode | tag `v0.6.4`（附件 `435322`） | 423,375 B | 同上 | 已发布，匿名下载逐字节一致 |

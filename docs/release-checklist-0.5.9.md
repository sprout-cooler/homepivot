# 0.5.9 发布检查清单

版本主题：2D 户型交互改造（点连线绘房间、移除吸附到相邻墙、顶点合并成共享墙、空 body 报错修复）。

## 一、版本

- [x] `infra/fnos/manifest` → `version=0.5.9`，changelog 已加 0.5.9 段
- [x] `README.md` 更新表新增 0.5.9 行，功能说明与操作步骤改为点连线 / 合并顶点
- [ ] `package.json`（根与各 workspace）同步 0.5.9 —— 由 `npm run build:fpk -- --rebuild` 完成
- [ ] 两份 compose 镜像 tag 同步 0.5.9 —— 同上

## 二、门禁

- [x] `npm run typecheck` 通过
- [x] `npm test` 37 文件 / 249 用例通过
- [ ] `npm run gate`（依赖版本同步，须先出包）

## 三、出包

- [ ] `npm run build:fpk -- --rebuild`
- [ ] 记录 `releases/homepivot_0.5.9_all_*.fpk` 体积与 SHA256
- [ ] 校验 manifest 仍为 UTF-8 无 BOM + LF（首字节 `61 70 70`）

## 四、镜像

- [ ] `docker buildx build --platform linux/amd64,linux/arm64 -f infra/docker/Dockerfile -t kwink/homepivot:0.5.9 -t kwink/homepivot:latest --push .`（需 `HTTPS_PROXY=http://127.0.0.1:7897`，关闭沙箱）
- [ ] 匿名读回确认 `0.5.9` 与 `latest` 同一 digest，记录 amd64 / arm64 子 digest

## 五、三平台发行版

- [ ] 提交并打 tag `v0.5.9`
- [ ] `node scripts/release.mjs --yes --no-commit` 推送 GitHub / Gitee / GitCode 并上传 FPK
- [ ] 匿名读回三平台发行版 ID、附件体积与附件 SHA256（GitHub 用 `curl.exe --proxy http://127.0.0.1:7897`）
- [ ] 回填下表
- [ ] `node scripts/prune-releases.mjs --apply`，`releases/` 仅保留 0.5.9

## 六、证据

- [x] `docs/visual-evidence-0.5.9.md`：复现条件、8 条断言、实测消息、空 body 定位、13 张截图、已知限制
- [x] 改前 / 改后与绘制过程截图见 `.tmp/ui-check/shots/`（改前为 v0.5.8 worktree 实跑）

## 发行版

| 平台 | 发行版 ID | 附件体积 | 附件 SHA256 | 状态 |
|---|---|---|---|---|
| GitHub | 待发布后回填 | | | 待发布 |
| Gitee | 待发布后回填 | | | 待发布 |
| GitCode | 待发布后回填 | | | 待发布 |

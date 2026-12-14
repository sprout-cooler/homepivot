# 0.8.4 发布核对清单

版本主题：连接设置布局调整——「保存并测试连接」移入「连接自检」面板底部。

## 一、需求与改动

### 布局

- [x] `apps/web/src/pages/SettingsPage.tsx`：把页面底部独立的「保存并测试连接」操作区移入「连接自检」面板，位于自检结果（指标网格、说明、错误提示、诊断包摘要）之后、面板最底部
- [x] 管理员的按钮不再出现在页面末尾；`settings` 未加载时仍保持禁用
- [x] 非管理员保留原有底部操作区（该角色读不到 HA 设置，按钮本就禁用），避免隐藏已有元素
- [x] `apps/web/src/styles.css`：新增 `.self-check-save`，用 `border-top: 1px solid var(--line)` 与结果区区分，窄屏沿用 `.form-actions` 的 `flex-wrap`

### 逻辑不变

- [x] `save()` 实现未改动：仍是先 PUT `/settings/ha`，再 PUT `/settings/security`，成功提示「连接设置已保存」并刷新自检状态
- [x] 「重新自检」「导出诊断包」按钮位置、顺序、文案与逻辑未改动
- [x] `message` / `selfCheckMessage` / `diagnosticsMessage` 的状态与文案未改动
- [x] 无接口、数据库与版本化迁移变更，schemaVersion 保持 6

## 二、回归验证

- [x] `npm run typecheck` 通过
- [x] `npm test`：46 个测试文件 / 318 个用例全部通过（纯布局调整，未改测试）
- [x] `npm run gate`：打包门禁通过，版本 0.8.4
- [x] `npm run smoke:ws`：实时通道冒烟通过
- [x] `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过（19 个文件哈希一致）

## 三、视觉验收

驱动 `.tmp/ui-check/shoot-084.mjs`，读回 `.tmp/ui-check/layout-084-report.json`（mock 模式，1440×1080 / 窄屏 820×1080）。

| 场景 | 截图 | 读回摘要 |
| --- | --- | --- |
| 亮色桌面 | `releases/homepivot-0.8.4-self-check-light.png` | `theme=light`，自检面板 y 260–582；保存操作区 y 506–559、宽 1054，位于面板内且在结果之后；按钮 152×40，文字「保存并测试连接」，`visible=true` |
| 暗色桌面 | `releases/homepivot-0.8.4-self-check-dark.png` | `theme=dark`，面板 y 261–583；保存操作区 y 507–560，按钮 152×40，`visible=true`，分隔线随主题变量显示 |
| 亮色窄屏 | `releases/homepivot-0.8.4-self-check-narrow.png` | 视口 820×1080；面板 y 169–582、宽 784；自检指标网格换行为两行（y 255–425），保存操作区 y 506–559、宽 738，按钮 152×40，未被结果遮挡或裁切 |

- [x] 三种场景下 `buttonInsidePanel=true`、`visible=true`，按钮右边界均小于视口宽度
- [x] 窄屏下按钮与结果区之间仍保留分隔线与间距，不重叠
- [x] 亮暗主题下按钮主色、分隔线颜色跟随现有变量，无需新增主题色

## 四、发布产物

- [x] manifest `version=0.8.4`、`changelog` 首段为 0.8.4（UTF-8 无 BOM + LF）
- [x] `package.json`、workspace 包与 `package-lock.json` 工作区版本 0.8.4，两份 compose 镜像 tag 同步 0.8.4
- [x] README 更新 0.8.4 更新说明、保存按钮位置说明、版本引用与开发计划
- [x] FPK：`releases/homepivot_0.8.4_all_20261214.fpk`，454,359 字节，SHA256 `3c37236de92f1efad45b1caf86984b2b0a8106d8dec5b024f9ba381262f436c0`
- [x] 镜像：`kwink/homepivot:0.8.4` 与 `latest` 多架构（linux/amd64 + linux/arm64），manifest digest `sha256:a053051e1fe2c29960bf92ee89a5b516321bf73d7388eb8dae5955883542acfa`
- [x] 构建方式：分架构 `buildx --load` + `docker push`；`buildx imagetools create` 通过宿主代理（`http://127.0.0.1:7897`）合成多架构 tag
- [x] tag `v0.8.4` 推到 github / origin / mirror
- [x] GitHub / Gitee / GitCode 三平台发行版创建成功，附件含 FPK 与三张布局截图
- [x] 三平台匿名读回 HTTP 200，FPK 大小与 SHA256 与本地一致，截图可下载
- [x] `releases/` 只保留 0.8.4 FPK，旧版 FPK 已清理，历史截图保留

## 五、已知边界

- 本次只调整布局，不改变保存 / 测试 / 自检行为；保存仍会同时写入目标白名单（沿用既有逻辑）。
- 面板在自检信息读取失败（`haStatus=null`）时仍显示「正在读取自检信息…」，保存按钮依旧可见可用（`settings` 已加载时）。
- 非管理员看不到连接自检面板，因此保留原页面底部按钮（禁用态），与旧行为一致。

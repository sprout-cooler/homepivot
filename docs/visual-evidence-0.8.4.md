# 0.8.4 连接设置布局调整：界面与读回证据

## 一、结论

「保存并测试连接」从页面末尾移入「连接自检」面板内部、自检结果区域之后的底部，并加一条细分隔线区分；保存、测试连接与自检的接口调用、状态文案、按钮禁用条件均未改动。亮色、暗色与 820px 窄屏三种场景下，按钮都完整位于自检面板底部且可见。

## 二、改动文件

| 文件 | 改动 |
| --- | --- |
| `apps/web/src/pages/SettingsPage.tsx` | 管理员的保存操作区从页面底部移入连接自检面板底部；非管理员保留原底部操作区；`save()` 与文案未改 |
| `apps/web/src/styles.css` | 新增 `.self-check-save`（顶部细分隔线、底部分间距），沿用 `.form-actions` 的换行规则 |
| `README.md` | 0.8.4 更新说明、保存按钮位置说明、版本引用、开发计划 |
| `docs/release-checklist-0.8.4.md` | 本版核对清单 |

## 三、验证

- `npm run typecheck`：通过。
- `npm test`：46 个测试文件 / 318 个用例全部通过。
- `npm run gate`：通过，版本 0.8.4。
- `npm run smoke:ws`：实时通道冒烟通过。
- `npm run build:fpk -- --rebuild`：FPK 签名与回读校验通过。

## 四、界面截图

截图由 `.tmp/ui-check/shoot-084.mjs` 驱动本机 Chrome headless，读回 `.tmp/ui-check/layout-084-report.json`。

### 亮色桌面（1440×1080）

![亮色自检面板](../releases/homepivot-0.8.4-self-check-light.png)

- 自检面板 y 260–582；结果网格 y 346–425；保存操作区 y 506–559（在结果之后、面板内部）。
- 按钮 152×40，文字「保存并测试连接」，`buttonInsidePanel=true`、`visible=true`。
- 面板指标读回：HA 版本 mock、实体 / 区域 4 / 3、区域注册表已读取、运行版本 0.8.4。

### 暗色桌面（1440×1080）

![暗色自检面板](../releases/homepivot-0.8.4-self-check-dark.png)

- `theme=dark`，面板 y 261–583；保存操作区 y 507–560，按钮 152×40、可见。
- 分隔线与按钮在主色/背景反色后仍清晰，无文字对比度问题。

### 亮色窄屏（820×1080）

![窄屏自检面板](../releases/homepivot-0.8.4-self-check-narrow.png)

- 视口 820×1080；面板 y 169–582、宽 784；指标网格换行为两行（y 255–425）。
- 保存操作区 y 506–559、宽 738；按钮 152×40，未被结果区遮挡，也未超出视口。

## 五、发行版

- GitHub：https://github.com/sprout-cooler/homepivot/releases/tag/v0.8.4
- Gitee：https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.8.4
- GitCode：https://gitcode.com/qq_38832318/homepivot/releases/tag/v0.8.4

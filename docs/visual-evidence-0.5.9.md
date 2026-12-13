# 0.5.9 2D 户型交互改造：行为与视觉证据

记录「点连线绘房间 / 移除吸附到相邻墙 / 顶点合并成共享墙 / 空 body 报错」四条改造的可复核证据。

## 一、复现条件

| 项 | 值 |
|---|---|
| 代码 | `main` 工作区，版本 0.5.9（`infra/fnos/manifest`） |
| 前端 | `npx vite apps/web --port 5174`，后端 `apps/api` 跑在 8787 |
| 数据 | `.tmp/ui-check/data`，空布局（无房间、无底图、无标定），仅一个管理员会话 |
| 视口 | 1440×1000，`deviceScaleFactor=1`，亮色主题 |
| 驱动 | 无头 Chrome `--headless=new`；CDP `Input.dispatchMouseEvent` 发真实按下/抬起，坐标按画布 `viewBox 0 0 1000 700` 线性映射；`Network.setCookie` 注入 `hp_session` |
| 改前对照 | `git worktree add .tmp/old-0.5.8 v0.5.8`，同一 Vite 配置跑 5175，共用同一 API 与数据目录，只截工具栏，不改布局 |
| 截图目录 | `.tmp/ui-check/shots/`（不提交；复核用脚本 `.tmp/ui-check/shoot.mjs`、`shoot-old.mjs`） |

## 二、断言与结果

| # | 断言 | 证据 | 结果 |
|---|---|---|---|
| 1 | 工具栏不再出现「添加房间」「吸附到相邻墙」，只保留「画房间」 | `after-01-toolbar.png`；旧版 `before-01/02` 含这两颗按钮 | 通过 |
| 2 | 画房间模式逐点落点，实时显示预览连线、每段长度、落点环 | `after-02-drawing-preview.png`（300 / 250 / 250 px 三段标注） | 通过 |
| 3 | 光标靠近起点时起点高亮，提示可闭合 | `after-03-close-hint.png` | 通过 |
| 4 | 点回起点闭合成房间并给出提示 | `after-04-room-created.png` | 通过 |
| 5 | Shift 跨房间多选墙角，选中后全屋顶点可见，显示合并目标环与连线 | `after-06-merge-select-first.png`、`after-07-merge-preview.png`（「合并到 (460, 150)」） | 通过 |
| 6 | 执行合并后节点吸附到目标点，重合墙段去重为一段共享墙 | `after-08-merge-one.png`、`after-10-merge-done.png`（两房间之间只有一段墙带） | 通过 |
| 7 | 合并可撤销 | `after-11-merge-undo.png`，「已撤销上一步布局编辑」 | 通过 |
| 8 | 空 body 写请求不再抛框架级错误 | 见「四、空 body 报错」与三份单测 | 通过 |

## 三、交互实测文本

| 步骤 | 界面消息 |
|---|---|
| 进入画房间 | 画房间：依次点击落点，点回起点、双击或按回车闭合成房间；Esc 取消，Backspace 删除上一个点 |
| 闭合成功 | 已用 4 个顶点创建房间；与已有墙重合的边已去重成共享墙，确认后点「保存布局」 |
| 第一次合并完成 | 已把 2 个顶点合并到 (460, 150)，重合墙段去重为共享墙；可撤销 |
| 第二次合并完成 | 已把 2 个顶点合并到 (460, 400)，重合墙段去重为共享墙；可撤销 |
| Ctrl+Z | 已撤销上一步布局编辑 |

## 四、空 body 报错

- 现象：页面弹出 `Body cannot be empty when content-type is set to 'application/json'`。
- 定位：`apps/web/src/api.ts` 的请求封装无条件设置 `Content-Type: application/json`，删除底图（`DELETE /api/v1/layout/image`）等无 body 写请求因此带上 JSON 头 + 零长度 body，Fastify 内置解析器在进入路由前就拒绝。
- 客户端修复：只有 `body` 非 `undefined` / `null` 时才补 `Content-Type`；DELETE 不再带该头。
- 服务端修复：`apps/api/src/app.ts` 注册自定义 `application/json` 解析器，零长度 body 返回 `400 EMPTY_JSON_BODY`（「请求体为空」），非法 JSON 返回 `400 INVALID_JSON_BODY`，不再出现框架级英文报错。
- 自动化：`apps/web/test/request-body.test.ts` 断言「无 body 不设 JSON 头」「有 body 才设」；`apps/api/test/request-body.test.ts` 断言空 body / 无 Content-Type / 非法 JSON 三种情形；`apps/api/test/runtime.test.ts` 断言删除底图请求不再带 JSON 头。

## 五、自动化覆盖

`npm test`：**37 个测试文件 / 249 条用例全部通过**（本次新增 3 个测试文件）。

| 文件 | 覆盖 |
|---|---|
| `apps/web/test/room-draw.test.ts` | 逐点闭合、自交拒绝、退化拒绝、与已有房间重叠拒绝、贴已有墙落点生成共享墙、墙线吸附取垂足 |
| `apps/web/test/vertex-merge.test.ts` | 跨房间顶点合并、重合墙段去重、两侧房间 `wallIds` 重映射、撤销后恢复原坐标与墙段 |
| `apps/web/test/wall-graph.test.ts` | 显式合并去重、未选中时不自动并点（删除容差吸附后的回归）、退化墙拒绝 |
| `apps/web/test/plan-snap.test.ts` | 墙角/墙端吸附、墙线垂足吸附与阈值外不吸附 |
| `apps/web/test/request-body.test.ts` | 客户端 header 行为 |
| `apps/api/test/request-body.test.ts` | 空 body / 非法 JSON / 无 Content-Type |
| `apps/api/test/runtime.test.ts` | DELETE 实请求不再带 JSON 头 |

## 六、截图清单

| 文件 | 内容 |
|---|---|
| `before-01-toolbar.png` | 0.5.8 工具栏：添加房间 + 吸附到相邻墙 |
| `before-02-snap-button.png` | 0.5.8 添加两个矩形房间后「吸附到相邻墙」可用 |
| `after-01-toolbar.png` | 0.5.9 工具栏：只有「画房间」 |
| `after-02-drawing-preview.png` | 3 个落点 + 虚线预览 + 段长标注 |
| `after-03-close-hint.png` | 光标回到起点，起点高亮可闭合 |
| `after-04-room-created.png` | 闭合生成房间后的提示 |
| `after-05-two-rooms.png` | 第二个房间与第一个间隔 20 px，各自独立墙段 |
| `after-06-merge-select-first.png` | Shift 选中第一个顶点，全屋顶点显示 |
| `after-07-merge-preview.png` | 两个顶点选中 + 「合并到 (460, 150)」预览 |
| `after-08-merge-one.png` | 上侧顶点合并完成 |
| `after-09-merge-preview-bottom.png` | 下侧两个顶点选中待合并 |
| `after-10-merge-done.png` | 两次合并后两房间共享一段墙 |
| `after-11-merge-undo.png` | Ctrl+Z 撤销合并 |

## 七、已知限制

- 合并目标取所选顶点包围盒中心（两点即中点），不做最小二乘拟合；合并后若某房间轮廓自交，界面提示并建议撤销。
- 绘制落点吸附沿用 14 px 阈值（与顶点拖动一致），阈值外按自由点落；吸附到墙线时取垂足，因此贴墙绘制的边与已有墙严格共线才会去重成共享墙。
- 空 body 修复覆盖「JSON 头 + 零长度 body」；显式发 `{}` 仍是合法请求，服务端按空对象处理。
- 无底图时 `DELETE /api/v1/layout/image` 返回明确错误文案，不再有框架级报错，但也不视为成功。

## 八、环境记录

截图与测试完成后，本地命令环境曾持续返回 `Local environment admission timed out`（`Shell`、`Read`、`Write` 全部失败），门禁、出包与发布因此顺延；环境恢复后已按 `docs/release-checklist-0.5.9.md` 补齐，发布结果与读回记录见该清单。

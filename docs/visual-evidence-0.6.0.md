# 0.6.0 加点按钮模式：行为与视觉证据

## 一、复现条件

| 项 | 值 |
|---|---|
| 代码 | `main` 工作区，版本 0.6.0 |
| 运行 | `npx vite apps/web --port 5174` + `apps/api` 8787，数据目录 `.tmp/ui-check/data` |
| 视口 | 1440×1000，`deviceScaleFactor=1`，亮色主题，管理员会话 |
| 驱动 | 无头 Chrome + CDP 真实鼠标事件；脚本 `.tmp/ui-check/shoot-insert.mjs` |
| 截图 | `.tmp/ui-check/shots/insert-0*.png` |

## 二、断言与结果

| # | 断言 | 证据 | 结果 |
|---|---|---|---|
| 1 | 工具栏有「加点」，进入后只用于插点，Esc / 再点按钮退出 | `insert-01-before.png`、Esc 后提示「已退出加点模式」 | 通过 |
| 2 | 悬停墙边线高亮该段并显示插入点预览 | `insert-02-hover.png`（顶边加粗高亮 + 「插入顶点」） | 通过 |
| 3 | 点击后在最近的边插入顶点并选中新顶点 | `insert-03-after.png`，提示「已插入顶点并选中，可直接拖动微调」，检查器由 4 顶点变 5 顶点 | 通过 |
| 4 | 非法位置预览变红并说明原因，点击被拒绝 | `insert-04-reject-preview.png`、`insert-05-reject-click.png`，「加点位置离端点太近，至少需要 12」 | 通过 |
| 5 | 双击不再是插点入口，只用于画房间闭合 | `apps/web/test/room-insert.test.ts` 静态断言 `onDoubleClick` 仅 1 处且绑定 `finishDrawing` | 通过 |

## 三、实现要点

- `apps/web/src/room-insert.ts`：`findInsertTarget` 在所有房间边线上取最近投影点，阈值 28 px，与插入校验共用同一套几何。
- `room-editor.ts` 的 `insertPolygonVertex`：插入点按投影落在线段上，吸附只作用在沿边方向（轴对齐与斜边都成立），不再把点吸离墙线；新增「与已有顶点重合」拒绝；离端点过近、边过短、插入后自交均返回明确中文原因。
- 组件侧：`insertMode` + `insertPreview`，进入时退出绘制 / 标定 / 门窗工具；插入成功后退出加点模式、选中新顶点，`applyRoomPoints` 内部 `recordHistory` 并 `rebuildWallGraph`（墙段一分为二）。
- 双击：删除房间多边形上的 `onDoubleClick` 与 `onRoomDoubleClick`，仅保留 `<svg onDoubleClick>` 的画房间闭合，二者不再共用处理器。

## 四、自动化覆盖

`npm test`：**38 个测试文件 / 258 条用例全部通过**。新增 `apps/web/test/room-insert.test.ts`（9 条）：

- 最近边投影与阈值外不返回目标；
- 水平边沿边吸附（153→150）；
- 斜边沿边吸附且插入点仍在 `y=x` 上；
- 离端点过近、与已有顶点重合、退化边、自交四种拒绝；
- 插入后可撤销回原点集；
- 源码断言双击只保留画房间闭合一处。

## 五、已知限制

- 吸附网格为 10 px（与顶点拖动一致）；对斜边按沿边弧长吸附，插入点坐标可能带小数。
- 每插入一个顶点会自动退出加点模式，便于立即拖动微调；继续插入需再点「加点」。
- 插入点离两端小于 12 px 时直接拒绝，不做自动推离。

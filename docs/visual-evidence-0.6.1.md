# 0.6.1 底图锁定与拖框选点：行为与视觉证据

## 一、复现条件

| 项 | 值 |
|---|---|
| 代码 | `main` 工作区，版本 0.6.1 |
| 运行 | `npx vite apps/web --port 5174` + `apps/api` 8787，数据目录 `.tmp/ui-check/data` |
| 底图 | 800×600 程序化平面图，经 `POST /api/v1/layout/image` 上传 |
| 视口 | 1440×1000，`deviceScaleFactor=1`，亮色主题，管理员会话 |
| 驱动 | 无头 Chrome + CDP 真实鼠标按下/移动/抬起；脚本 `.tmp/ui-check/shoot-marquee.mjs` |
| 截图 | `.tmp/ui-check/shots/lock-0*.png`、`marquee-0*.png` |

## 二、断言与结果

| # | 断言 | 证据 | 结果 |
|---|---|---|---|
| 1 | 未锁定时工具栏显示「锁定底图」，锁定后变为高亮「底图已锁」 | `lock-01-unlocked.png`、`lock-02-locked.png` | 通过 |
| 2 | 锁定后拖动底图无效（`<image x>` 保持 0） | 脚本实测 `locked drag image x: 0 -> 0` | 通过 |
| 3 | 锁定后空白处按住左键拖出半透明选框，实时显示命中数量 | `marquee-01-dragging.png`（虚线选框 + 「2 个顶点」） | 通过 |
| 4 | 松开后选中框内顶点，提示已框选数量，且「合并顶点」入口出现 | `marquee-02-result.png`，「已框选 4 个顶点…」、`merge button: true` | 通过 |
| 5 | 移动不足 4px 按点击处理、Shift 追加、6px 边界容差、模式互斥 | `apps/web/test/marquee.test.ts` 7 条用例 | 通过 |

## 三、实现要点

- `apps/web/src/marquee-select.ts`：`canStartMarquee`（画房间 / 加点 / 标定 / 底图未锁时关闭）、`imageDragEnabled`（锁定或其它模式时底图不响应拖动）、`isMarqueeDrag`（4px 阈值）、`marqueeBoxFromPoints`、`marqueeContainsVertex`（框内或 6px 容差）、`marqueeVertexHits`（按墙节点去重）、`applyMarqueeSelection`（Shift 追加）。
- 布局模型：`FloorLayout.imageLocked` + 服务端 `validateLayout` 保留该字段；组件 `withDefaults` 兼容旧布局（缺省 false）。
- 组件：工具栏「锁定底图 / 底图已锁」按钮；锁定后 `<image pointerEvents="none">` 且缩放滑杆与「适配画布」禁用；空白处拖框只写 `mergeNodeIds`，不写布局、不进撤销栈；框选命中用节点 ID 高亮（`room-vertex.marquee-selected`），松开后保持选中并可点「合并顶点」。
- 双击 / 单击语义不变：空白处单击（<4px）清空选择；框选结束不触发房间或顶点的编辑动作。

## 四、自动化覆盖

`npm test`：**39 个测试文件 / 266 条用例全部通过**。新增 `apps/web/test/marquee.test.ts`（7 条）与 `packages/domain/test/domain.test.ts` 的「布局保存保留底图锁定状态」断言：

- 锁定后底图不可拖 / 未锁定可拖 / 其它模式与只读账号不可拖；
- 4px 阈值：3px 为点击、4px 与斜向 7.07px 为框选；
- 命中容差：框内、6px 边界命中，6.5px 不命中；
- 跨房间共用节点去重、未挂墙图的顶点不参与；
- Shift 追加与普通拖动替换；
- 模式互斥：画房间 / 加点 / 标定 / 底图未锁时不开始框选，无底图时可框选。

## 五、已知限制

- 框选不改变视图（不自动进入合并），只负责选出墙节点；合并仍需点「合并顶点」。
- 框选命中按顶点中心判断，顶点手柄本身的可点击半径（20px）不参与框选判定。
- 底图锁定状态与布局一起保存；未点「保存布局」前仅当前页面生效。

# 0.6.3 墙体外观一致性：共享墙与合并后不再被弱化

## 一、问题与根因

用户反馈：共享墙与合并后的房间墙体看起来「变浅、变虚、变细」，选中房间时墙体外观还会再变一次。

| 现象 | 根因 | 位置 |
|---|---|---|
| 共享墙发浅 | 共享墙单独吃了一套更浅的填充变量与样式 | `apps/web/src/styles.css` 的 `--plan-wall-shared`（暗色 `#cbc4b3`、亮色 `#e4ddcd`）与 `.plan-wall-shared` |
| 共享墙变细 | 墙带厚度对共享墙乘了 0.62 | `apps/web/src/plan-render.ts` 的 `wallThicknessFor` |
| 选中时再变一次 | 选中反馈是房间轮廓上的虚线描边，压在半墙厚的位置上 | `apps/web/src/styles.css` 的 `.room-shape.selected`（`stroke-dasharray: 7 5`） |
| 3D 也跟着变 | 3D 场景模型的共享墙厚度同样按 0.62 收缩 | `apps/web/src/scene-model.ts` |

## 二、改动

- 删除 `--plan-wall-shared`（亮暗两套）与 `.plan-wall-shared` 规则；墙带只保留一条 `.plan-wall { fill: var(--plan-wall) }`。
- `wallThicknessFor` 只按墙厚换算，外墙、共享墙、合并后的共享墙同厚；`scene-model` 的 `SceneWall.thickness` 同步不再区分墙的角色。
- 渲染层不再按 `wall.kind` 切换 class，所有墙带都是同一个 `.plan-wall`。
- 选中反馈改为房间内部的 `.room-selected-ring`：`clipPath` 裁在房间轮廓内、描边只落在墙带内侧的房间地面上，既不覆盖墙带也不改写墙带属性。

## 三、复现条件与取证方式

| 项 | 值 |
|---|---|
| 布局 | 两间 300 × 270 房间，共享边界左 `x=500`、右 `x=498` 错开 2px（0.6.2 现场条件） |
| 数据 | `PUT /api/v1/layout` 写入 8 节点 8 墙、房间 `wallIds` 闭环 |
| 驱动 | 无头 Chrome + CDP：真实鼠标点击选中房间、真实拖框选中两处墙端后点「合并顶点」 |
| 脚本 | `.tmp/ui-check/shoot-walls.mjs`（亮色 / 暗色各跑一遍，每遍重新播种） |
| 读回 | 脚本对每条 `.plan-wall` 读 `getComputedStyle` 的 `fill / stroke / stroke-width / stroke-dasharray` 与 `getBBox()`，落盘 `wall-report-light.json`、`wall-report-dark.json` |

## 四、三态渲染属性读回

亮色（`--plan-wall: #f0eade`）：

| 状态 | 墙带条数 | fill | stroke | stroke-width | stroke-dasharray | 墙厚 |
|---|---|---|---|---|---|---|
| 合并前 | 8 | `rgb(240,234,222)` | `none` | 不生效（无描边） | `none` | 10px |
| 选中房间 | 8 | `rgb(240,234,222)` | `none` | 不生效（无描边） | `none` | 10px |
| 合并后 | 7 | `rgb(240,234,222)` | `none` | 不生效（无描边） | `none` | 10px |

暗色（`--plan-wall: #ddd7c8`）：

| 状态 | 墙带条数 | fill | stroke | stroke-width | stroke-dasharray | 墙厚 |
|---|---|---|---|---|---|---|
| 合并前 | 8 | `rgb(221,215,200)` | `none` | 不生效（无描边） | `none` | 10px |
| 选中房间 | 8 | `rgb(221,215,200)` | `none` | 不生效（无描边） | `none` | 10px |
| 合并后 | 7 | `rgb(221,215,200)` | `none` | 不生效（无描边） | `none` | 10px |

说明：合并后条数从 8 降到 7，是两段错位共享墙被去重成一段（0.6.2 的合并行为），不是样式差异；
该段两端节点相差 1px，斜置后包围盒 11.04px，垂直于墙线的墙厚仍是 10px。

## 五、截图

| 文件 | 内容 |
|---|---|
| `light-wall-01-before.png` | 亮色：合并前，外墙与共享墙同色同厚 |
| `light-wall-02-selected.png` | 亮色：选中房间，墙体不变，高亮落在房间内部 |
| `light-wall-03-after.png` | 亮色：合并后，共享墙与外墙仍同色同厚 |
| `light-wall-0x-*-zoom.png` | 亮色三态 3× 放大裁片（共享墙区域） |
| `dark-wall-01-before.png` | 暗色：合并前 |
| `dark-wall-02-selected.png` | 暗色：选中房间 |
| `dark-wall-03-after.png` | 暗色：合并后 |
| `dark-wall-0x-*-zoom.png` | 暗色三态 3× 放大裁片（共享墙区域） |

三张整图与三张放大裁片一一对应，可直接对比「合并前 / 选中时 / 合并后」的墙带宽度与填充。

## 六、自动化覆盖

`npm test`：**40 个测试文件 / 271 条用例全部通过**。

- `apps/web/test/plan-render.test.ts`
  - 「外墙与共享墙厚度一致，只保留下限」：`wallThicknessFor("shared", 12) === 12`。
  - 「同一条墙在任何选择态下渲染属性完全相同」：断言样式中不存在 `plan-wall-shared` / `--plan-wall-shared`、`.plan-wall` 只有一条带 `fill: var(--plan-wall)` 的规则、`LayoutPage` 只有 `className="plan-wall"` 且不按 `wall.kind === "shared"` 分支、选中态样式不含 `stroke-width` 与 `stroke-dasharray`。
- `apps/web/test/scene-model.test.ts`：「共享墙去重，米制换算与剖切高度一致」断言共享墙厚度等于 `model.wallThickness`。

## 七、已知限制

- 墙带厚度直接来自墙厚换算，极细墙厚（标定后低于 2.5px）统一抬到 2.5px 下限。
- 合并后共享墙两端节点仍可能差 1px（0.6.2 吸附结果），属于几何数据而非样式，本次不做二次对齐。

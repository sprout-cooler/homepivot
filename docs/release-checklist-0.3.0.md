# 0.3.0 发布核对清单

发布日期：2026-12-11（Asia/Shanghai）

## 1. 发布身份

| 项目 | 值 |
|---|---|
| 版本 | `0.3.0` |
| 发布提交 | `165f8a60cb5757702e0d83b55d4b0b6a1cb6fcce` |
| 功能提交 | `6f852fd0d0de68252f426c11749177128caa25b5` |
| 发布后 main | `cfee7a5`（清理旧版本包） |
| Tag | `v0.3.0`（annotated tag `915029bdcc941ffe343888d1e4a6fb63a31d858a`） |
| 远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `915029b` |
| 应用名 | 家枢 HomePivot |

## 2. 本次功能

- **共享墙图**：在 `packages/shared` 新增 `buildLayoutWalls`，从房间轮廓派生墙段——端点按 1 像素量化去重、两两求交与共线投影切分出 T 型接点、按覆盖房间数区分外墙与共享墙；相邻房间共享边只生成一段墙。墙厚与墙高以米存储（`wallThicknessM` / `wallHeightM`），有比例标定时按 `metersPerPixel` 换算，未标定回退为按画布短边推算的像素尺寸。
- **重叠处理**：房间互相重叠时不强行生成墙体——落在对方房间内部的线段被跳过，并输出「房间重叠」警告；`buildPlan3D` 与 2D 户型页都会展示该警告。
- **3D 渲染**：按墙厚挤出墙板，按门窗洞口切分墙板并保留过梁与窗台，门洞绘制门板、窗洞绘制玻璃与窗框；所有面片（地面、墙板、洞口、轮廓）进入同一个按深度升序的列表，避免房间与墙体互相穿插。
- **门窗模型**：新增 `LayoutOpening`（`wallId` + `anchor` + `t` + 宽/高/窗台 + 铰链/开向）。2D 可「加门 / 加窗」后点墙体附近挂载，沿墙拖动改位置，拖到另一面墙自动重新附着，Delete 删除；墙 ID 失效时按 `anchor` 就近重新挂载，仍找不到的门窗在 2D 与 3D 中明确提示「未挂载」。
- **格式门禁**：布局新增 `layoutFormat` 与 `features`。服务端保存时若库中已有门窗但请求缺少 `openings` 能力标记，直接返回 409 `LAYOUT_FEATURES_MISSING`，避免旧前端保存时静默抹掉门窗；备份能力标记同步加入 `openings`。
- **3D 设备交互**：3D 视图接入实时实体状态（订阅 `/ws/events` 的 `entity` 事件，断线后 `resync` 补齐）。设备节点带独立大命中区；单击开关（280ms 延迟判定双击），双击或触屏长按 450ms 打开调控面板；灯与空调面板为 HTML 覆盖层，跟随设备投影定位，窄屏（< 640px）降级为底部抽屉。
- **能力驱动控件**：灯光亮度滑块与色温滑块、空调目标温度滑块、模式 / 风速枚举按钮、风向 8 扇区罗盘（窄屏 2×4 分区按钮），全部按实体实际声明的属性启用或禁用，不伪造角度；未声明能力的控件禁用并给出说明。
- **乐观更新与回滚**：点击立即套用预期状态，服务端回读未确认或请求失败时回滚为真实状态并提示；非管理员只读，控件整体禁用。
- **命令层**：`light.turn_on` 支持 `brightness_pct`（1–100 整数，换算到 0–255）与 `color_temp_kelvin`（1000–12000）；新增 `climate.set_hvac_mode`、`climate.set_fan_mode`、`climate.set_swing_mode`、`fan.set_percentage`。所有动作统一参数白名单、类型/范围校验，并按状态与多个属性回读校验，数值容差 0.05。

## 3. FPK 产物与签名

| 项目 | 值 |
|---|---|
| 本地文件 | `releases/homepivot_0.3.0_all_20261211.fpk` |
| 大小 | 198937 字节 |
| SHA-256 | `761867cfbbab724288dc971855aae8af476581b30f84f5bdf6a920326ad28771` |
| 签名工具 | 内置 fnpack 1.3.4 |
| META-INF | `developer.crt`、`signature.json`、`checksums.json` 均存在 |
| 签名算法 | `RSA-SHA256`，证书指纹 `0429043f4885d12c723682c762d2f766d8b1395d6a273a7eda89a5a2d44993be` |
| 文件校验 | `checksums.json` 19 项逐一比对通过 |
| 包内版本 | `manifest` 与内部 `package.json` 均为 `0.3.0` |
| 执行位 | Windows 构建，`cmd/*` tar 头为 0666，安装器以 bash 调用（POSIX 构建会强制 0755） |

## 4. 三平台发行版

| 平台 | 发行版 | 附件 | 匿名读回 |
|---|---|---|---|
| GitHub | `v0.3.0`，id `477883409`，目标提交 `165f8a6` | `homepivot_0.3.0_all_20261211.fpk`，198937 字节 | 通过，SHA-256 与本地一致 |
| GitCode | `v0.3.0`，目标提交 `165f8a6` | `homepivot_0.3.0_all_20261211.fpk`，198937 字节 | 通过，SHA-256 与本地一致 |
| Gitee | `v0.3.0`，id `1437560` | 附件名与本地一致 | 平台限制：匿名下载 403；经令牌 API 确认发行版与附件存在，无法匿名下载复核哈希 |

GitHub 匿名下载：
`https://github.com/sprout-cooler/homepivot/releases/download/v0.3.0/homepivot_0.3.0_all_20261211.fpk`

GitCode 匿名下载：
`https://gitcode.com/qq_38832318/homepivot/releases/download/v0.3.0/homepivot_0.3.0_all_20261211.fpk`

Gitee 发行版：
`https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.3.0`

三平台匿名下载的 SHA-256 均为 `761867cfbbab724288dc971855aae8af476581b30f84f5bdf6a920326ad28771`。

## 5. 容器镜像

| 项目 | 值 |
|---|---|
| 镜像 | `docker.io/kwink/homepivot` |
| 标签 | `0.3.0`、`latest` |
| 清单列表 digest | `sha256:de00ff33eb8d7b0e3a9beb3ad35e5188a242807350db5ef2fdebb1a60146096a` |
| linux/amd64 | `sha256:01b3f0eb8f6d805bddf8d5020805ab282f9a5327a6d2c663eb4c5431ab2158c0` |
| linux/arm64 | `sha256:7ddddac054c01c33627f9d0553cafa6b6e0dcc5abd90a5ad2a3985560a305578` |
| 匿名清单读取 | 通过 Docker Registry v2 API 无凭证读取，两个架构均存在，`0.3.0` 与 `latest` 摘要一致 |

启动复核：

```powershell
docker pull kwink/homepivot:0.3.0
docker run -d --name hp-rel-030 -p 18790:8787 -e HA_MODE=mock kwink/homepivot:0.3.0
Invoke-WebRequest http://127.0.0.1:18790/api/v1/health
```

拉取摘要与清单一致；健康接口返回 `{"status":"ok","mode":"mock","schemaVersion":3,"gatewayPrefix":null}`。

## 6. 自动化与回归验证

| 命令 | 结果 |
|---|---|
| `npm test` | 16 个测试文件、122 个测试全部通过 |
| `npm run typecheck` | 通过（api + web） |
| `npm run gate` | 打包门禁通过，版本 0.3.0 |
| `npm run build:fpk` | 签名包构建、签名回读与 19 项 checksums 校验通过 |
| 容器冒烟 | 运行镜像后网关首页 200、健康接口 schemaVersion=3 |
| 镜像推送 | 多架构构建 + 推送成功，`0.3.0` 与 `latest` 指向同一清单 |

新增覆盖：

- 墙图：相邻矩形共享边去重为 7 段墙、T 型接点切分、L 形多边形 6 面外墙与总边长守恒、房间重叠警告与内部线段跳过、最近墙吸附与墙外点不吸附。
- 门窗：按 `wallId` 命中并按标定换算像素尺寸、墙 ID 失效时按 `anchor` 重新附着、彻底脱离时进入未挂载、未标定名义比例回退且洞口宽度不超过墙长。
- 3D：共享墙只生成一次（7 段 × 3 面）、面片按深度升序、墙高墙厚米制换算、门窗洞口生成门板/玻璃/窗框与窗台过梁、未挂载提示、重叠警告、自由形状按顶点数成墙、未标定时回退像素尺寸。
- 设备控制：单击开关取反、亮度与色温能力判定、mireds 反算开尔文、温控能力与风向枚举、8 扇区角度映射、乐观更新覆盖亮度/温度/风速/风向/温控模式。
- 命令层：动作白名单、亮度百分比换算、越界/非整数/未知参数/域不匹配拒绝、多属性回读校验与不一致判定。
- 接口层：门窗与墙高墙厚保存回读、旧前端缺失 `openings` 能力标记时 409 拒绝且不覆盖已有门窗、非法门窗与重复 ID 返回 400 且不落库、命令层新动作按回读确认。

## 7. 回滚

- FPK：重新安装 0.2.9 签名包。0.3.0 未改变数据库 schema；旧版本会忽略布局中新增的 `openings`、`wallHeightM`、`wallThicknessM`、`layoutFormat`、`features` 字段，户型仍可按房间矩形/多边形正常显示，仅在 3D 中失去门窗。回滚前建议先导出 0.3.0 备份。
- 镜像：把 fnOS 应用镜像固定为 `kwink/homepivot:0.2.9`，或将 `latest` 指回 0.2.9 清单。
- 若回滚后再次升级到 0.3.0，需用 0.3.0 前端重新保存一次布局以补齐 `features`；否则旧前端保存时会被 409 门禁拦截（这是预期保护，不是故障）。

# 家枢 HomePivot：FPK + Docker 独立开发方案

文档版本：v0.1-plan  
日期：2026-12-10  
状态：方案草案，尚未立项实施  
适用形态：飞牛 fnOS 第三方应用 `.fpk` + Docker 容器

---

## 0. 文档定位

本文档把 `blueteenwang/smarthome` 当作需求参照与风险案例，而不把它的代码、目录、模块命名、数据所有权设计或接口结构当作实现模板。开发团队需要在独立仓库中重新定义领域模型、接口契约、数据 schema、前端交互和部署脚本。

本文档分为两部分。第一部分列出可公开验证的事实，第二部分给出本方案的工程决策与推测。第一部分保留 MLA 引用，第二部分明确标注为方案建议。

---

## 1. 可验证事实基线

### 1.1 目标项目的能力基线

公开 README 把目标项目描述为基于 Home Assistant 的 3D 家庭控制中枢，并把它标注为 v0.3 开发版（blueteenwang, "README.md"）。该项目当前公开列出的用户能力包括 Home Assistant 空间、设备与传感器接入，WebSocket 状态接收，户型导入与标定，房间轮廓和门窗绘制，家具与设备摆放，灯光、风扇、窗帘和温控控制，RTSP/HA 摄像头接入，本地目标检测与三维位置投影，OpenAI 兼容模型通道，自动化分级执行，账号、偏好、反馈、用量与账单页面（blueteenwang, "README.md"）。

公开架构文档把 Home Assistant 描述为设备状态和控制来源，并说明该项目自身启动 Web 服务、要求用户打开自己的页面，而不是把界面嵌入 Home Assistant（blueteenwang, "系统架构与开发导航"；blueteenwang, "README.md"）。公开部署文档给出的入口包括 `npm start` 后的 8090 页面、Docker 容器、网页初始化向导、Home Assistant 地址与长期访问令牌配置（blueteenwang, "开发版部署与发布检查"）。

目标项目的质量记录写明自动检查通过数量较大，同时明确说明真实设备、真实 HA、摄像头准确性、目标平台与长期稳定性尚未完成验收（blueteenwang, "验证状态与发布边界"）。因此，本方案只继承“能力目标”，不继承“已满足真实家庭长期验收”的假设。

### 1.2 许可证与合规基线

目标项目采用 HomeSense and memory-core Community License 1.0。公开许可证把个人与家庭非商业自用列为免费范围，并把企业内部使用、对外销售、商业集成与收费托管列为需要另行取得书面商业授权的范围（blueteenwang, "HomeSense and memory-core Community License 1.0"）。公开商业授权说明也把免费个人使用与商业授权区分开来（blueteenwang, "免费个人使用与商业授权"）。

因此，本方案不采用“复制源码后改名”的路线。开发团队需要从公开能力描述出发，独立完成需求拆解、接口设计、数据结构设计、界面设计与实现。

### 1.3 fnOS 与 Home Assistant 平台基线

Home Assistant 官方把 App 定义为运行在 Home Assistant OS 上、由 Supervisor 安装、启动、更新并纳入备份的容器化程序（Home Assistant Contributors, "Apps"）。Home Assistant 的 ingress 机制可以把 App 的 Web 界面显示在 Home Assistant UI 中，由 Home Assistant 处理登录，并且要求 App 使用相对 URL 处理动态路径（Home Assistant Contributors, "Add a web interface with ingress"）。这说明 Home Assistant App 是一条独立发布路线，不是本方案当前的交付目标。

飞牛应用开放平台说明 `fnpack` 能把项目打包为可安装的 `.fpk` 文件，并且提供 Docker 应用项目模板；该模板会生成 `docker-compose.yaml`、基础资源声明和生命周期脚本框架（飞牛应用开放平台, "fnpack"）。飞牛官方文档列出的打包检查包括 `manifest`、`config/privilege`、`config/resource`、图标、`app/` 与 `cmd/` 等必要文件（飞牛应用开放平台, "fnpack"）。

---

## 2. 方案总览（个人推测与工程决策）

### 2.1 推荐定位

本方案建议把新产品定位为“运行在 fnOS 上的独立家庭设备编排台”，而不是“Home Assistant 的界面插件”。Home Assistant 继续承担设备事实来源与执行网关的角色，新产品承担空间表达、规则编排、审计、账号和 AI 辅助入口。

这个定位来自两条事实。第一，目标项目公开文档把自身描述为独立 Web 服务（blueteenwang, "README.md"）。第二，fnOS 官方支持 Docker 应用打包和生命周期脚本，适合承载带后端、带数据库和带 Web 界面的常驻服务（飞牛应用开放平台, "fnpack"）。

### 2.2 工作名称

本方案使用工作名称“家枢 HomePivot”。该名称只用于本文档，不表示已经完成商标检索或品牌注册。

### 2.3 推荐技术栈（待立项确认）

本方案建议采用以下技术栈：

| 层次 | 推荐选择 | 理由 |
|---|---|---|
| 运行时 | Node.js 22 LTS | 与容器镜像和 TypeScript 工具链兼容，便于统一 amd64/arm64 构建。 |
| API | TypeScript + Fastify | 路由、Schema 校验和插件式组织清晰，便于独立模块边界。 |
| 数据 | SQLite，配合版本化 migration | 单容器部署简单，备份与恢复边界明确。 |
| 前端 | React + Vite | 组件化界面与静态产物构建成熟，便于 2D/3D 渐进增强。 |
| 3D | Three.js 或同等渲染库 | 用于房间、家具和设备空间表达；不在第一阶段引入复杂识别。 |
| 测试 | Vitest + Supertest + Playwright | 覆盖单元测试、API 冒烟与浏览器端到端流程。 |
| 打包 | Docker + fnpack | Docker 负责运行时一致性，fnpack 负责 fnOS 应用中心安装包。 |

上述技术栈属于方案建议，不是已验证事实。实施前需要团队确认是否接受引入这些依赖；确认后再进入仓库初始化。

---

## 3. 项目目标

### 3.1 产品目标

家枢 HomePivot 要在 fnOS 上提供一个独立 Web 控制台，让用户能够在同一界面里查看 Home Assistant 中的设备状态、执行受控操作、管理房间与设备位置、配置确定性自动化，并查看审计与用量记录。

产品不追求在初始阶段取代 Home Assistant，也不把 HA 中的原生自动化能力整体搬迁过来。产品只把 HA 当作设备网关和状态来源，并在自己一侧补充空间表达、策略栅栏和操作审计。

### 3.2 工程目标

工程体系要实现四个目标：

1. 核心链路可独立验证。HA 连接、状态同步、设备控制、回读确认和审计记录必须能够在没有 AI、没有摄像头、没有 3D 高精度素材的情况下跑通。
2. 代码资产可独立追溯。所有源码从零编写，提交历史、依赖清单、设计决策和许可证审查记录都留在项目内。
3. 部署形态可切换。同一套源码要同时产出 fnOS FPK 安装包与普通 Docker 运行方式，二者只通过启动参数和 compose 配置区分。
4. 高风险能力默认关闭。自动执行、摄像头识别、模型调用、公网访问都必须显式开启，并且有独立审计。

---

## 4. 功能范围

### 4.1 第一阶段必做核心

| 编号 | 功能域 | 范围 | 验收要点 |
|---|---|---|---|
| F01 | HA 接入 | 配置 HA 地址与长期令牌，连通性测试，实体列表同步 | 能列出区域、设备和实体；令牌不进入前端。 |
| F02 | 状态同步 | REST 初始化拉全量，WebSocket 接收变化，断线重连 | 状态变化能在界面更新；断线后能重新同步。 |
| F03 | 设备控制 | 灯、风扇、窗帘、温控的开、关、设定值操作 | 每条命令都有请求、受理、回读、失败或未知结果。 |
| F04 | 权限与审计 | 管理员和成员角色，操作审计，敏感配置保护 | 成员默认只读；设备控制与配置变更可追溯。 |
| F05 | 空间表达 | 2D 户型底图、比例标定、房间轮廓、设备落点 | 用户能手工完成一个房间的建模与设备绑定。 |
| F06 | 确定性自动化 | 条件、动作、授权模式、仅建议/自动执行两档 | 新规则默认仅建议；自动执行需要显式授权。 |
| F07 | FPK 部署 | fnOS 网关入口、Unix Socket、数据卷、生命周期脚本 | 安装包可通过 fnpack 检查；本地可进行假网关验证。 |

### 4.2 第二阶段增强

| 编号 | 功能域 | 范围 |
|---|---|---|
| F08 | 3D 视图 | 在 2D 数据模型上增加轻量 3D 渲染、家具尺寸与角度表达。 |
| F09 | 模型网关 | OpenAI 兼容 Chat Completions 通道，文字问答与规则草稿生成。 |
| F10 | 用量与账单 | 模型调用记录、按配置价格估算、月度汇总。 |
| F11 | 备份与迁移 | 配置与数据库导出、导入、恢复标记。 |
| F12 | 发布门禁 | 版本递增、产物落点检查、三平台发行版脚本。 |

### 4.3 第三阶段可选

| 编号 | 功能域 | 范围 |
|---|---|---|
| F13 | 摄像头 | RTSP/HA 摄像头注册、取帧、刷新频率与断线恢复。 |
| F14 | 本地检测 | 人、猫、狗检测，空间投影只在有校准证据时启用。 |
| F15 | 语音入口 | 语音转写与意图草稿，不默认直接执行设备动作。 |
| F16 | 成员偏好 | 个人或家庭偏好候选，需管理员审核后生效。 |

第三阶段能力都采用 opt-in。开发团队不得在核心功能尚未稳定前引入摄像头、本地模型或身份识别，因为目标项目的质量记录已经把真实设备、摄像头准确性和长期稳定性列为未验收范围（blueteenwang, "验证状态与发布边界"）。

---

## 5. 独立设计原则

### 5.1 需求级参考

开发团队只从公开文档提取“用户能做什么”，并把每条能力重新写成独立的用户故事和验收标准。需求描述不复制目标项目的原文，不把目标项目的截图、示意图、户型素材、模型文件或提示词文本带入新仓库。

### 5.2 领域与接口重定义

新项目使用自己的领域名词和接口契约。建议的核心名词如下：

| 名词 | 含义 |
|---|---|
| Home Entity | 从 HA 同步过来的区域、设备或实体抽象。 |
| Fact Record | 带来源、时间和新鲜度标记的状态记录。 |
| Command Ticket | 一次设备控制请求的生命周期对象。 |
| Space Layout | 用户绘制的户型、房间、家具和落点数据。 |
| Rule Draft | 由人工或模型生成的规则草稿。 |
| Rule Grant | 允许某条规则自动执行的显式授权记录。 |
| Audit Event | 用户、系统或模型触发的关键动作记录。 |

这些名词只表达本方案的设计意图，不对应目标项目的内部实现命名。

### 5.3 默认安全策略

系统默认采用以下策略：

1. 新规则只生成建议，不自动执行。
2. 设备写操作必须先经过权限检查和目标白名单校验。
3. 命令结果分为已受理、回读确认、拒绝、失败和未确认。
4. AI 输出只能生成草稿，不能直接成为执行规则。
5. 摄像头和本地检测默认关闭，开启后只在本机处理，除非用户显式配置外部服务。
6. 配置页和审计页只允许管理员访问。
7. HA 长期令牌只保存在服务端配置中，不发送到浏览器。

---

## 6. 开发路径

### 6.1 路径总览

开发路径按“纵向闭环优先，横向扩展后置”的方式组织。团队先打通一条从 HA 状态到界面显示、再到设备控制和审计记录的完整链路，然后再扩展空间、规则和 AI。

### 6.2 阶段 A：契约冻结

团队先冻结三组契约：

1. HA 接入契约：地址、令牌、实体同步范围、WebSocket 事件格式、超时和重连策略。
2. 控制契约：命令类型、参数 schema、回读策略、结果枚举和错误码。
3. 部署契约：fnOS 网关前缀、Socket 路径、数据目录、环境变量清单和版本格式。

本阶段输出接口文档、数据 schema 草稿和测试清单，不输出业务代码。

### 6.3 阶段 B：最小控制闭环

团队实现 F01、F02、F03、F04。验收标准是：用户完成管理员初始化，填写 HA 连接信息，看到实体列表，手动控制一盏灯，并能在审计页看到这次操作及回读结果。

本阶段必须包含负向测试。无效令牌、不可达 HA、设备拒绝、回读超时和成员越权都要有明确结果。

### 6.4 阶段 C：空间与规则闭环

团队实现 F05、F06。验收标准是：用户绘制一个房间，绑定一个 HA 设备，创建一条“仅建议”规则，系统给出建议但不自动执行；管理员显式授权后，规则可以在白名单范围内执行并记录审计。

本阶段不引入模型生成规则。规则来源先限定为手工配置，避免 AI 输出污染规则模型。

### 6.5 阶段 D：封装与工程门禁

团队实现 F07 与 F12。验收标准是：本地构建出版本化 `.fpk`，产物只落在 `releases/`，打包前检查全部通过，假网关前缀下页面、API 和 WebSocket 全部可用。

本阶段建立版本递增、构建日志、提交、打 tag 和发行版附件的一键链路。发布动作在本地工程完成，不在本文档阶段执行。

### 6.6 阶段 E：增强能力

团队按优先级实现 F08 至 F16。每新增一个功能域，必须先补充数据 schema、权限边界、测试矩阵和回滚说明，再进入实现。

---

## 7. 目录结构

### 7.1 推荐 Monorepo 结构

```text
homepivot/
├── apps/
│   ├── api/                         # HTTP API 与 WebSocket 服务
│   │   ├── src/
│   │   │   ├── server.ts
│   │   │   ├── routes/
│   │   │   ├── middleware/
│   │   │   └── bootstrap/
│   │   ├── test/
│   │   └── package.json
│   └── web/                         # 浏览器控制台
│       ├── src/
│       │   ├── pages/
│       │   ├── components/
│       │   ├── state/
│       │   └── styles/
│       ├── test/
│       └── package.json
├── packages/
│   ├── domain/                      # 纯领域模型与策略，不依赖框架
│   ├── ha-client/                   # Home Assistant REST/WS 适配
│   ├── device-runtime/              # 命令票、回读和结果判定
│   ├── space-model/                 # 2D/3D 几何与布局验证
│   ├── automation-core/             # 规则解析、评估与授权
│   ├── identity/                    # 账号、会话、角色
│   ├── audit-log/                   # 审计事件写入与查询
│   ├── ai-gateway/                  # OpenAI 兼容通道
│   ├── storage/                     # SQLite schema、migration、repository
│   └── shared-contracts/            # 前后端共享类型与错误码
├── infra/
│   ├── fnos/                        # fpk 包源目录
│   │   ├── manifest
│   │   ├── ICON.PNG
│   │   ├── ICON_256.PNG
│   │   ├── config/
│   │   │   ├── privilege
│   │   │   └── resource
│   │   ├── cmd/
│   │   ├── wizard/
│   │   └── app/
│   │       ├── docker/
│   │       │   ├── Dockerfile
│   │       │   ├── docker-compose.yaml
│   │       │   └── .dockerignore
│   │       ├── ui/
│   │       │   ├── config
│   │       │   └── images/
│   │       └── www/                 # 构建产物落点
│   └── docker/
│       ├── Dockerfile
│       ├── docker-compose.yaml
│       └── .dockerignore
├── scripts/
│   ├── build-fpk.mjs
│   ├── check-package.mjs
│   ├── release.mjs
│   └── fake-gateway.mjs
├── tests/
│   ├── unit/
│   ├── api-smoke/
│   ├── protocol/
│   └── e2e/
├── docs/
│   ├── architecture.md
│   ├── api-contract.md
│   ├── data-model.md
│   ├── deployment.md
│   ├── verification-checklist.md
│   └── decisions/
├── releases/
├── .gitignore
└── README.md
```

### 7.2 目录纪律

最终安装包只进入 `releases/`。前端 `dist/` 和后端 `dist/` 属于构建输入，不视为最终交付物。每次构建自动递增版本，并把版本化 `.fpk` 与 `build-log.json` 写入 `releases/`。这一纪律来自本方案采用的工程约定，用于避免旧包与新包并存导致误发。

---

## 8. 构建与部署方案

### 8.1 本地开发

本地开发使用 TCP 端口运行 API，同时用假网关模拟 fnOS 的 `/app/homepivot` 前缀和 `X-Trim-*` 身份头。开发团队不得只在根路径下验证页面，否则前缀、静态资源和 WebSocket 路径问题会推迟到真机阶段暴露。

本地启动顺序如下：

1. 启动 SQLite migration。
2. 启动 API TCP 服务。
3. 启动 Vite 开发服务器。
4. 启动假网关，把 `/app/homepivot` 转发到 API 与 Web。
5. 用浏览器完成管理员初始化和 HA 连接配置。

### 8.2 Docker 镜像

Dockerfile 在构建期安装全部依赖，运行期不联网安装。镜像支持双入口：

- 当 `SOCKET_PATH` 非空时，服务监听 Unix Socket，供 fnOS 网关转发；同时在容器内 `PORT`（默认 8787）启动 TCP→Socket 桥接，供 compose 端口映射、健康检查与本机排障。
- 当 `SOCKET_PATH` 为空时，服务监听 TCP 端口，供普通 Docker 部署访问。

两种形态都使用独立 bridge 网络，不使用 host 网络。FPK 端口映射只绑定宿主机回环地址，不暴露到局域网。

镜像建议构建 `linux/amd64` 与 `linux/arm64` 双架构。架构差异由镜像解决，不在业务代码里分支。

### 8.3 fnOS FPK 封装

FPK 包采用 Docker 模板。`config/resource` 声明 `docker-project`，并指向 `app/docker`。`config/privilege` 默认使用包用户运行，不长期启用 root。`manifest` 使用 `platform=all`，因为架构差异交给多架构镜像处理。

服务监听 `${TRIM_APPDEST}/app.sock`，compose 把 `${TRIM_APPDEST}` 挂到容器 `/host`。容器使用 bridge 网络，不共享宿主网络命名空间；compose 用 `ports` 把容器 8787 映射到宿主机回环地址，由内置 TCP→Socket 桥接转发到同一个服务，因此健康检查不依赖 host 网络。`app/ui/config` 注册网关入口 `/app/homepivot`，入口 ID 使用 `homepivot.main`。

运行数据放在 `${TRIM_PKGVAR}/homepivot`。如果用户需要导入户型图片或导出数据，再通过 `data-share` 声明共享目录，不直接挂安装目录作为数据目录。

`cmd/main` 的 `status` 必须检查 `container_name` 对应的容器状态；`start` 与 `stop` 由 fnOS 根据 `docker-project` 处理，脚本保持幂等。生命周期脚本需要使用 `TRIM_*` 路径变量，不硬编码 `/vol1` 或其他设备路径。

### 8.4 普通 Docker 部署

普通 Docker 部署使用 `infra/docker/docker-compose.yaml`。该形态不设置 `SOCKET_PATH` 与 `GATEWAY_PREFIX`，前端按根路径运行。数据卷使用具名卷或用户指定目录，服务端口由 `ports` 映射；容器使用独立 bridge 网络，不共享宿主网络命名空间。

### 8.5 发布链路

发布链路在本项目后续阶段实现，包含以下步骤：

1. 构建 Web 与 API 产物。
2. 运行单元测试、API 冒烟、协议冒烟和浏览器 E2E。
3. 运行打包门禁，检查版本、产物落点和必要文件。
4. 调用 `fnpack build` 生成 `.fpk`。
5. 把产物移动到 `releases/`，写 `build-log.json`。
6. 提交、打 tag、推送，并用一键脚本发布发行版附件。

本文档阶段不执行构建、打包或发布。

---

## 9. 里程碑安排

以下时间是规划假设，不是已验证工期。真实排期需要团队确认后调整。

| 里程碑 | 目标 | 主要内容 | 退出标准 |
|---|---|---|---|
| M0 立项 | 冻结契约 | 完成需求清单、接口契约、数据 schema、风险登记 | 团队确认技术栈与范围。 |
| M1 控制闭环 | 打通 HA 与审计 | F01、F02、F03、F04 | 管理员能连接 HA、控制一盏灯并看到回读与审计。 |
| M2 空间与规则 | 增加业务价值 | F05、F06 | 房间建模、设备绑定、仅建议规则和授权自动执行可用。 |
| M3 FPK 可用 | 完成 fnOS 形态 | F07、F12 | 本地假网关通过，版本化 `.fpk` 生成且门禁通过。 |
| M4 增强能力 | 扩展体验 | F08、F09、F10、F11 | 3D、模型网关、用量、备份具备可用版本。 |
| M5 可选能力 | 摄像头与感知 | F13、F14、F15、F16 | 所有高风险能力默认关闭，开启后有独立验收记录。 |
| M6 发布准备 | 面向用户交付 | 文档、清单、发行版、回滚方案 | 用户可按清单完成真机验证并拿到安装包。 |

---

## 10. 风险规避策略

### 10.1 许可证与代码资产风险

风险来源是目标项目许可证限制商业集成与收费托管（blueteenwang, "HomeSense and memory-core Community License 1.0"）。本方案采取四条规避措施：

1. 新仓库从空目录开始，不导入目标项目源码、文档、图片、模型或配置文件。
2. 需求文档只写用户能力，不复制实现描述；评审时逐条核对来源。
3. 建立 `docs/decisions/` 记录每次独立设计决策，形成可追溯证据。
4. 引入依赖扫描与许可证清单，禁止把来源不明的素材或模型加入仓库。

### 10.2 Home Assistant 兼容风险

风险来源是 HA API、WebSocket 和设备集成会随版本变化。本方案采取三条措施：

1. HA 客户端独立成包，接口变化只影响一个适配层。
2. 保存目标 HA 版本、集成版本和测试设备清单，不声明未经测试的版本范围。
3. 所有设备控制都保留回读结果和未确认状态，不把服务受理等同于物理成功。目标项目的设备控制文档也明确区分这几类结果（blueteenwang, "设备控制实现与能力依据"）。

### 10.3 fnOS 网关与路径风险

风险来源是 fnOS 网关前缀、Socket、身份头和数据目录在真机上才完整存在。本方案采取四条措施：

1. 本地假网关模拟前缀和身份头。
2. 前端资源使用相对路径，避免根路径绝对引用。
3. 后端同时挂载根路径与网关前缀。
4. 交付时提供客户可执行的真机验证清单，真机验证由用户执行，本地验证结果不冒充真机通过。

### 10.4 自动化误执行风险

风险来源是规则条件错误、目标设备错误或模型输出错误导致真实设备动作。本方案采取四条措施：

1. 新规则默认仅建议。
2. 自动执行需要显式授权记录。
3. 动作目标、参数和来源都进入白名单校验。
4. 每次执行写入审计，并保留回读与撤销入口。

### 10.5 隐私与摄像头风险

风险来源是摄像头与本地检测能力涉及家庭隐私。本方案采取四条措施：

1. 摄像头功能默认关闭。
2. 检测模型、摘要、许可和来源必须写入文档。
3. 视频帧默认只在本机处理，不上传外部服务。
4. 空间投影只在有校准证据和新鲜画面证据时启用，否则只显示数量或不可用状态。

### 10.6 数据丢失与升级风险

风险来源是升级覆盖配置或数据目录误挂。本方案采取四条措施：

1. 配置、数据库、媒体和临时文件分目录管理。
2. 运行数据挂 `${TRIM_PKGVAR}`，用户共享文件通过 `data-share` 声明。
3. 每次 migration 前写备份标记，升级脚本必须幂等。
4. 卸载向导区分保留数据和删除数据，默认保留。

### 10.7 发布风险

风险来源是版本混乱、包散落或发行版附件缺失。本方案采取五条措施：

1. 每次构建自动递增版本，版本用过即不可复用。
2. `.fpk` 只进入 `releases/`。
3. `build-log.json` 记录版本、时间、commit 和产物文件名。
4. 发布前先预演，确认附件与平台映射。
5. 发布后匿名读回元数据并比对 sha256，重跑验证幂等。

---

## 11. 用户真机验证清单模板

交付时必须提供可照做的验证清单。清单至少包含以下项目：

| 项目 | 操作 | 通过标准 | 失败时提供 |
|---|---|---|---|
| 安装 | 在 fnOS 应用中心手动安装 `.fpk` | 应用出现且状态为运行 | 安装界面截图、生命周期日志 |
| 入口 | 从应用中心打开 HomePivot | 页面在 `/app/homepivot` 下正常显示 | 浏览器地址栏、Console 报错 |
| 登录 | 创建管理员并登录 | 会话保持，刷新后不掉登录 | 截图与网络请求状态码 |
| HA 连接 | 填写 HA 地址与令牌并测试 | 返回实体列表 | 返回体或错误提示 |
| 设备控制 | 控制一盏测试灯 | 界面显示回读确认 | 命令记录与 HA 日志 |
| 角色权限 | 用成员账号访问设备控制 | 默认拒绝或只读 | 账号与截图 |
| 网关前缀 | 刷新深层路由 | 页面与 API 不 404 | 失败 URL 与 Console |
| WebSocket | 手动改变 HA 实体状态 | 页面实时更新 | 断线时间与重连日志 |
| 升级 | 安装下一版本 `.fpk` | 数据保留、版本更新 | 升级前后版本号与数据截图 |

---

## 12. 结论

本方案建议采用独立设计的 FPK + Docker 路线，先把 HA 接入、状态同步、受控设备操作、权限审计和 fnOS 网关封装做成可验证闭环，再逐步增加空间、规则、模型网关和摄像头能力。该路线保留目标项目的核心用户价值，同时避开直接复用其代码和架构带来的许可证风险。

**Works Cited**

blueteenwang. "README.md." *GitHub*, 9 Dec. 2026, github.com/blueteenwang/smarthome/blob/main/README.md.  
---. "系统架构与开发导航." *GitHub*, 30 Nov. 2026, github.com/blueteenwang/smarthome/blob/main/docs/ARCHITECTURE.md.  
---. "开发版部署与发布检查." *GitHub*, n.d., github.com/blueteenwang/smarthome/blob/main/DEPLOY.md. Accessed 10 Dec. 2026.  
---. "验证状态与发布边界." *GitHub*, 9 Dec. 2026, github.com/blueteenwang/smarthome/blob/main/docs/QUALITY_REVIEW.md.  
---. "设备控制实现与能力依据." *GitHub*, n.d., github.com/blueteenwang/smarthome/blob/main/docs/DEVICE_CONTROLS.md. Accessed 10 Dec. 2026.  
---. "HomeSense and memory-core Community License 1.0." *GitHub*, 9 Dec. 2026, github.com/blueteenwang/smarthome/blob/main/LICENSE.  
---. "免费个人使用与商业授权." *GitHub*, n.d., github.com/blueteenwang/smarthome/blob/main/COMMERCIAL_LICENSE.md. Accessed 10 Dec. 2026.  

Home Assistant Contributors. "Apps." *Home Assistant Contributors*, contributors.home-assistant.io/apps/. Accessed 10 Dec. 2026.  
---. "Add a web interface with ingress." *Home Assistant Contributors*, contributors.home-assistant.io/apps/guides/ingress/. Accessed 10 Dec. 2026.  

飞牛应用开放平台. "fnpack." *飞牛应用开放平台*, developer.fnnas.com/docs/cli/fnpack/. Accessed 10 Dec. 2026.  
---. "欢迎加入." *飞牛应用开放平台*, developer.fnnas.com/docs/guide. Accessed 10 Dec. 2026.

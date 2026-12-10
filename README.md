# HomePivot 家枢

HomePivot 是运行在 fnOS 上的独立家庭设备编排台。该项目从公开能力描述出发独立设计，不导入、不复制、不改写其他项目的源码、文档、图片、模型或配置。

## 更新说明

| 版本 | 日期 | 状态 | 变更要点 |
|---|---|---|---|
| 0.1.4 | 2026-12-10 | 本地未签名构建 | 完成 P0 核心闭环、假网关验证、打包门禁和包含完整运行负载的本地 FPK 构建；未签名包不能提交上架。 |
| 0.1.0 | 2026-12-10 | 未发布 | 建立独立工程骨架，实现 P0 核心闭环的代码与基础验证。 |

## 当前范围

当前版本实现以下 P0 能力：

1. Home Assistant 连接配置与连通性测试。
2. REST 全量状态同步与 WebSocket 增量状态更新。
3. 灯、风扇、窗帘、温控设备的受控操作与回读判定。
4. 管理员和成员角色、会话与网关身份头兼容。
5. 操作审计、命令记录与状态事实记录。
6. 2D 户型底图、房间轮廓与设备落点保存。
7. 规则草稿、仅建议模式与显式授权后的自动执行。
8. fnOS FPK 包源、Docker 镜像、生命周期脚本与假网关验证工具。

当前版本不实现摄像头、本地检测、语音入口、成员偏好和账单页面。

## 目录

- `apps/api`：HTTP API 与 WebSocket 服务。
- `apps/web`：浏览器控制台。
- `packages/*`：独立领域包与适配包。
- `infra/fnos`：fnOS `.fpk` 包源目录。
- `infra/docker`：普通 Docker 部署文件。
- `scripts`：构建、检查、假网关与发布辅助脚本。
- `docs`：架构、接口、数据和验证文档。
- `releases`：最终安装包与构建记录。

## 开发命令

```bash
npm install
npm run dev:api
npm run dev:web
npm test
npm run build
npm run gate
```

## 配置

Home Assistant 地址、令牌和允许目标白名单通过控制台的“连接设置”页面写入服务端 `data/config.json`。该文件不返回给前端，不进入 Git。

## 真机验证

真实 fnOS 设备与真实 Home Assistant 的验证由用户执行。交付清单见 `docs/verification-checklist.md`。

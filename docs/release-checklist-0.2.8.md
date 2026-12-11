# 0.2.8 发布核对清单

发布日期：2026-12-11（Asia/Shanghai）

## 1. 发布身份

| 项目 | 值 |
|---|---|
| 版本 | `0.2.8` |
| 发布提交 | `b84c809ace50a24d0513839464fb1e1e83f5a08d` |
| 发布后 main | `011d3e0f5dae5972a4e82063595ce5ddaf07732a`（清理旧版本包） |
| Tag | `v0.2.8`（annotated tag `b3d0e6ee2925833153a1945a2575381d562b22a2`） |
| 远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `b3d0e6e` |
| 应用名 | 家枢 HomePivot |

## 2. 本次功能

- **自由形状顶点编辑**：多边形房间选中后显示顶点手柄，支持拖动顶点、双击边线加点、选中顶点删除；拖动吸附网格并与相邻顶点对齐；实时自交检查与最小边长限制，非法移动保留上一个合法位置；矩形房间仍保留四角缩放；触摸端使用更大的透明命中区。
- **识别升级**：按连通区域把每行连续区间合并成一组矩形，再求并集成组合房间，不再每个区域一个外接矩形；沿水平/垂直扫描线封闭门洞短断口；区域覆盖过大或碎块过多时在界面明确提示可能粘连。

## 3. FPK 产物与签名

| 项目 | 值 |
|---|---|
| 本地文件 | `releases/homepivot_0.2.8_all_20261211.fpk` |
| 大小 | 173110 字节 |
| SHA-256 | `8ac07eff1b4625177c3cac10b6d924c6394e790045fca0fa3ce4a840b5c1d44d` |
| 签名工具 | 内置 fnpack 1.3.4 |
| META-INF | `developer.crt`、`signature.json`、`checksums.json` 均存在 |
| 文件校验 | `checksums.json` 19 项逐一比对通过 |
| 执行位 | `cmd/*` 共 9 个文件均为 0755 |

## 4. 三平台发行版

| 平台 | 发行版 | 附件 | 匿名读回 |
|---|---|---|---|
| GitHub | `v0.2.8`，id `477779784` | `homepivot_0.2.8_all_20261211.fpk`，id `864138084`，173110 字节，digest `sha256:8ac07eff…d44d` | 通过，SHA-256 与本地一致 |
| GitCode | `v0.2.8`，目标提交 `b84c809` | 附件 id `426303`，173110 字节，digest `sha256:8ac07eff…d44d` | 通过，SHA-256 与本地一致 |
| Gitee | `v0.2.8`，id `1436953` | 附件名与本地一致 | 平台限制：匿名下载返回 403；经令牌 API 确认发行版与附件存在，无法匿名下载复核哈希 |

GitHub 匿名下载：
`https://github.com/sprout-cooler/homepivot/releases/download/v0.2.8/homepivot_0.2.8_all_20261211.fpk`

GitCode 匿名下载：
`https://gitcode.com/qq_38832318/homepivot/releases/download/v0.2.8/homepivot_0.2.8_all_20261211.fpk`

Gitee 发行版：
`https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.2.8`

## 5. 容器镜像

| 项目 | 值 |
|---|---|
| 镜像 | `docker.io/kwink/homepivot` |
| 标签 | `0.2.8`、`latest` |
| 清单列表 digest | `sha256:0798caff0be593859114bb0673990e8af3675a634a64db6ce6faa33f8f0dc3cc` |
| linux/amd64 | `sha256:6e2e7ae7c6cd378918ca5381b041610e5dd321859538a1b9e69b23c7639eb99e` |
| linux/arm64 | `sha256:f1868c0fd0bce7de45c7768e8450ae6724dc843d784791a37ad69d8b35d871e5` |
| 匿名清单读取 | 通过 Docker Registry v2 API 无凭证读取，两个架构均存在 |

启动复核：

```powershell
docker run -d --name hp-test-028 -p 18788:8787 -e HA_MODE=mock kwink/homepivot:0.2.8
Invoke-WebRequest http://127.0.0.1:18788/api/v1/health
```

健康接口返回 `schemaVersion=3`。

## 6. 自动化验证

| 命令 | 结果 |
|---|---|
| `npm test` | 10 个测试文件、77 个测试全部通过 |
| `npm run typecheck` | 通过 |
| `npm run gate` | 打包门禁通过，版本 0.2.8 |
| `npm run build:fpk` | 签名包构建、签名回读与 checksums 校验通过 |

新增覆盖：

- 顶点编辑：网格吸附与相邻对齐、合法移动、自交回退、最小边长拒绝、边线加点、顶点删除下限、最近边命中。
- 识别升级：L 形区域组合矩形、两个独立区域、门洞断口封闭、区域过大粘连警告。

## 7. 回滚

- FPK：重新安装 0.2.7 签名包；数据库 schema 3 不会被旧版本自动降级，回滚前先导出 0.2.8 备份。
- 镜像：将 `kwink/homepivot:latest` 指回 0.2.7 清单，或把 fnOS 应用镜像固定为 `kwink/homepivot:0.2.7`。
- 0.2.7 备份仍可导入 0.2.8；0.2.8 未改变备份格式。

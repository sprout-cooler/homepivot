# 0.2.7 发布核对清单

发布日期：2026-12-10（Asia/Shanghai）

## 1. 发布身份

| 项目 | 值 |
|---|---|
| 版本 | `0.2.7` |
| 发布提交 | `f4612b4aba3d6b3110749fa7470c3735f67c4032` |
| Tag | `v0.2.7`（annotated tag `5723fa508f44159087f9ac5df5834b3d25eb4ffa`） |
| 远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `5723fa5` |
| 应用名 | 家枢 HomePivot |

## 2. FPK 产物与签名

| 项目 | 值 |
|---|---|
| 本地文件 | `releases/homepivot_0.2.7_all_20261210.fpk` |
| 大小 | 169825 字节 |
| SHA-256 | `a18f1cec6abd94315f6bd45f1b7f014ec61a176d215ca908562e26b1cc00fc81` |
| 签名工具 | 内置 fnpack 1.3.4 |
| META-INF | `developer.crt`、`signature.json`、`checksums.json` 均存在 |
| 文件校验 | `checksums.json` 19 项逐一比对通过 |
| 执行位 | `cmd/*` 共 9 个文件均为 0755 |

## 3. 三平台发行版

| 平台 | 发行版 | 附件 | 匿名读回 |
|---|---|---|---|
| GitHub | `v0.2.7`，id `476915779` | `homepivot_0.2.7_all_20261210.fpk`，id `861076543`，169825 字节 | 通过，SHA-256 与本地一致 |
| GitCode | `v0.2.7`，目标提交 `f4612b4` | 附件 id `423924`，169825 字节，digest `sha256:a18f1cec…fc81` | 通过，SHA-256 与本地一致 |
| Gitee | `v0.2.7`，id `1434715` | 附件名与本地一致 | 平台限制：匿名下载返回 403；经令牌 API 确认发行版与附件存在，无法匿名下载复核哈希 |

GitHub 匿名下载：
`https://github.com/sprout-cooler/homepivot/releases/download/v0.2.7/homepivot_0.2.7_all_20261210.fpk`

GitCode 匿名下载：
`https://gitcode.com/qq_38832318/homepivot/releases/download/v0.2.7/homepivot_0.2.7_all_20261210.fpk`

Gitee 发行版：
`https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.2.7`

## 4. 容器镜像

| 项目 | 值 |
|---|---|
| 镜像 | `docker.io/kwink/homepivot` |
| 标签 | `0.2.7`、`latest` |
| 清单列表 digest | `sha256:e027011b7cf31179fb05ebc99ecfbfae816cf3700258dc07ab4e0df5341f5b82` |
| linux/amd64 | `sha256:cf5ee479c48d270cb3cbab72c319ba3bb4e243ac08f790134cf538e99efc8f4b` |
| linux/arm64 | `sha256:5d13046b25a4c3889f965b026dbc735fcd669b49aa52a36d18e978b94125b1b1` |
| 匿名清单读取 | 通过 Docker Registry v2 API 无凭证读取，两个架构均存在 |

启动复核：

```powershell
docker run -d --name hp-test -p 18787:8787 -e HA_MODE=mock kwink/homepivot:0.2.7
Invoke-WebRequest http://127.0.0.1:18787/api/v1/health
```

健康接口返回 `schemaVersion=3`。

## 5. 自动化验证

| 命令 | 结果 |
|---|---|
| `npm test` | 10 个测试文件、66 个测试全部通过 |
| `npm run typecheck` | 通过 |
| `npm run gate` | 打包门禁通过，版本 0.2.7 |
| `node scripts/build-fpk.mjs --rebuild` | 签名包重建成功 |

新增覆盖：

- 共享几何：L 形/U 形并集、重叠矩形面积不变量、共线点简化、自交拒绝、矩形/多边形面积统一、内部标签点、旧矩形兼容、矩形与自由形状混合合并。
- 服务端：自由形状外接框重算、伪造外接框忽略、顶点数/有限坐标/自交/零面积/越界拒绝、旧矩形兼容。
- 3D：矩形 4 面墙、自由形状 N 面墙、全部顶点进入包围盒、面积按鞋带公式。
- 备份：`schemaVersion=3`、`polygon-rooms` 能力标记、未知能力拒绝、自由形状往返保留。

## 6. 回滚

- FPK：重新安装 0.2.6 签名包；数据库 schema 3 不会被旧版本自动降级，回滚前先导出 0.2.7 备份。
- 镜像：将 `kwink/homepivot:latest` 指回 0.2.6 清单，或把 fnOS 应用镜像固定为 `kwink/homepivot:0.2.6`。
- 旧版本导入 0.2.7 备份会被 `schemaVersion`/`features` 门禁拒绝，这是预期行为，避免自由形状被按外接矩形误显示。

# 0.2.9 发布核对清单

发布日期：2026-12-11（Asia/Shanghai）

## 1. 发布身份

| 项目 | 值 |
|---|---|
| 版本 | `0.2.9` |
| 发布提交 | `68197f2d57b04ca521dae339e62221c037f6490d` |
| 发布后 main | `707d91da87c9f2822f59379be0eea5cb9ce3cf14`（清理旧版本包） |
| Tag | `v0.2.9`（annotated tag `d1c702574079adac2a0d5a79d47078f3b28a2ca4`） |
| 远端 tag 一致性 | GitHub / Gitee / GitCode 均为 `d1c7025` |
| 应用名 | 家枢 HomePivot |

## 2. 本次功能

- **AI 生成规则草稿**：规则页新增自然语言入口，结合服务端已同步实体生成触发条件、动作与目标实体；草稿可编辑，人工确认后才写入规则。
- **可扩展 provider**：新增 provider 注册表与 OpenAI 兼容实现，`baseURL + apiKey + model` 可在「连接设置 → AI 模型服务」配置，密钥只保存在服务端；apiKey 可留空以兼容本地无鉴权服务。
- **结构化校验**：服务端校验草稿 JSON 结构、比较符、比较值、参数对象、实体存在性、动作服务受支持及服务域匹配；非法或引用不存在实体时明确报错且不落库。
- **未配置提示**：未配置模型服务时规则页给出配置路径并禁用生成，接口返回 `AI_NOT_CONFIGURED`；手工建规则与已有规则运行不受影响。
- **合并 0.2.8**：保留户型页自由形状顶点编辑、组合矩形识别与门洞断口封闭等全部改动。

## 3. FPK 产物与签名

| 项目 | 值 |
|---|---|
| 本地文件 | `releases/homepivot_0.2.9_all_20261211.fpk` |
| 大小 | 182268 字节 |
| SHA-256 | `ffbb023b8315ad719b1350b68f601b7a543f7a67a5891891918a99e0f4660b7e` |
| 签名工具 | 内置 fnpack 1.3.4 |
| META-INF | `developer.crt`、`signature.json`、`checksums.json` 均存在 |
| 文件校验 | `checksums.json` 19 项逐一比对通过 |
| 签名证书 | `CN=fnOS Development: dev_98aebc147c (4398944014)` |
| 执行位 | Windows 构建，`cmd/*` 共 9 个文件（tar 头为 0666，安装器以 bash 调用；POSIX 构建会强制 0755） |

## 4. 三平台发行版

| 平台 | 发行版 | 附件 | 匿名读回 |
|---|---|---|---|
| GitHub | `v0.2.9`，id `477798071`，目标提交 `68197f2` | `homepivot_0.2.9_all_20261211.fpk`，id `864209113`，182268 字节 | 通过，SHA-256 与本地一致 |
| GitCode | `v0.2.9`，目标提交 `68197f2` | 附件 id `426368`，182268 字节 | 通过，SHA-256 与本地一致 |
| Gitee | `v0.2.9`，id `1437129` | 附件名与本地一致 | 平台限制：匿名 API 返回 404、匿名下载 403；经令牌 API 确认发行版与附件存在，无法匿名下载复核哈希 |

GitHub 匿名下载：
`https://github.com/sprout-cooler/homepivot/releases/download/v0.2.9/homepivot_0.2.9_all_20261211.fpk`

GitCode 匿名下载：
`https://gitcode.com/qq_38832318/homepivot/releases/download/v0.2.9/homepivot_0.2.9_all_20261211.fpk`

Gitee 发行版：
`https://gitee.com/cool_fashion_palace_2514978304/homepivot/releases/tag/v0.2.9`

## 5. 容器镜像

| 项目 | 值 |
|---|---|
| 镜像 | `docker.io/kwink/homepivot` |
| 标签 | `0.2.9`、`latest` |
| 清单列表 digest | `sha256:efc9a21f784d9db89019bc1c10cddaa4eeda44770f40a5a0d8f83859edcc9e1d` |
| linux/amd64 | `sha256:cd4f7e8025770f5d13a0e6f38df91f9791f18358e070292f7be7f5bd90e45d82` |
| linux/arm64 | `sha256:87989c433c0d2912919ba783ce7a201f785086f1df36fbc278d1cf606e0edd17` |
| 匿名清单读取 | 通过 Docker Registry v2 API 无凭证读取，两个架构均存在，`0.2.9` 与 `latest` 摘要一致 |

启动复核：

```powershell
docker run -d --name hp-test-029 -p 18789:8787 -e HA_MODE=mock kwink/homepivot:0.2.9
Invoke-WebRequest http://127.0.0.1:18789/api/v1/health
```

健康接口返回 `schemaVersion=3`，网关首页返回 200。

## 6. 自动化与回归验证

| 命令 | 结果 |
|---|---|
| `npm test` | 12 个测试文件、97 个测试全部通过 |
| `npm run typecheck` | 通过 |
| `npm run gate` | 打包门禁通过，版本 0.2.9 |
| `npm run build:fpk` | 签名包构建、签名回读与 checksums 校验通过 |
| 规则接口回归 | 手工建规则成功；未配置 AI 时草稿接口返回 409 `AI_NOT_CONFIGURED` |
| 设置接口回归 | AI 设置读取正常、目标白名单保存成功、备份导出接口可用 |
| 户型接口回归 | 布局读取正常；0.2.8 顶点编辑与识别相关测试 23 项通过 |
| 页面模块回归 | 规则页、设置页、户型页经 Vite 转换均返回 200，AI 面板与原有面板文案均存在 |

说明：本次浏览器自动化桥报 `browser_bridge error`，未能完成截图级 UI 复核；以上页面回归以模块编译、接口实测与单元测试为准。

新增覆盖：

- provider 抽象与注册表、OpenAI 兼容请求构造、注入 fetch 的上游异常路径。
- 草稿 JSON/代码块解析、实体存在性、比较符、比较值、参数对象、服务受支持与域匹配校验。
- 接口层未配置提示、正常生成、未知实体拒绝且不落库、成员权限与未知 provider 拒绝。

## 7. 回滚

- FPK：重新安装 0.2.8 签名包；0.2.9 未改变数据库 schema 与备份格式，回滚前仍建议先导出 0.2.9 备份。
- 镜像：把 fnOS 应用镜像固定为 `kwink/homepivot:0.2.8`，或将 `latest` 指回 0.2.8 清单。
- AI 设置保存在 `settings` 表的 `ai` 键，旧版本会忽略该键；回滚不影响 HA、规则与户型数据。

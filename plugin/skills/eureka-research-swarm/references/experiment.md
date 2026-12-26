# 可选：候选交接与官方评分（便携看板 v3.2.2-R2）

仅对**需要交接候选、外部评测或官方评分**的项目使用；普通研究仍用原有轮次账本。每次调用只传当前步骤。不要重复粘贴源码、测例或历史。

- MCP：`swarm({action:"experiment",experiment:{...}})`。原生子代理写入还要在 **experiment 外层**带本轮 `name,instanceId,turnId`；CLI Worker 直接用当前租约。
- CLI：在对应工作区根目录执行 `node "<hooksDir>/swarm-mcp-server.mjs" experiment --data '<JSON>' --json`。原生代理加 `--name … --instance-id … --turn-id …`。前台归档服务直接调用 `experiment --receipt <相对路径> --json`，等价于 `{op:"receipt",path:"…"}`。后台活跃时用开工前已连接的 MCP 或[预绑定终端](mcp-guide.md)。
- 查询：`{op:"get",topic:"T1",candidateId:"mix12"}` 取当前状态、冻结文件 `source.artifactPath` 与 `source.sha256`。`{op:"queue",state:"SUBMIT_READY"}` 取可提交队列，换成 `SCORED` 只取未分析项。`{op:"events",since:12,limit:8}` 增量读事件，下一页用 `nextSince`；无需定时轮询。队列和事件可按 `topic,candidateId,state` 过滤。

## 步骤

每步都有 `topic,candidateId,state`。每个 topic 只比较同一指标、方向和评测协议；父版要先冻结。**回执**行表示将这些字段连同三项公共字段写入实际 JSON 文件，由产出服务调用 `--receipt`；其余行用 `--data` 或 MCP。文件相对写入者工作区，禁用链接、隐藏文件、绝对路径与 `..`。

| state | 角色 | 附加字段 |
| --- | --- | --- |
| DRAFT | 研发或主控 | `hypothesis`，可选 `parentId,objective:"max"或"min"` |
| FROZEN | 研发 | `path` 指向单文件源码或打包产物，可传 `sha256` 核对 |
| EVAL_QUEUED | 主控 | `runId,evaluator`：指定一个现有 `res-specialist[-N]`、`fw-reproducer[-N]` 或外部服务 `user-liaison` |
| EVALUATING | 被指派评测者 | `runId` 与排队值相同，使用冻结副本 |
| EVALUATED | 评测回执 | `runId,sourceSha256,measurements:[{site,samples,score}]`；有父版时加顶层 `parentSha256` 和每站 `parentScore` |
| SUBMIT_READY | 主控 | 复核评测后入队，不代表授权提交 |
| SUBMITTED | 前台提交回执 | `sourceSha256,submissionId` |
| SCORED | 前台官方回执 | `sourceSha256,submissionId,score`，必须是最终数值 |
| ANALYZED | 主控 | `scoreSeq,decision:"adopt"或"defer",reason`。未破纪录或方向相反另需 `lessons:{cause,useful,conditions,nextTest}`；未知原因写“待验证”及验证办法 |

前台可作为外部服务导入全链。收到 `[exp#…]` 按编号和候选 ID 查询；`scoreSeq` 是实验编号，不是看板序号。收到 `OFFICIAL_FEEDBACK_PENDING` 时，先逐条分析同一 `topic` 的候选证据（或交主控）；普通研究派单和其他课题继续按通用协议运行。遇 `CONTROL_INPUT_PENDING` 即结束旧回合。评测缺材料发 `EXPERIMENT_STATUS: BLOCKED`，不是 READY。故障重送相同文件；相同候选和阶段不接受不同内容。

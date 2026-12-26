# v3.2.2-R1｜并行执行，收齐本轮报告再决策

适用范围是**便携看板**的 CLI Reactor（Mode A）及通过同一看板协作的宿主子代理（Mode B）。宿主自带且未接入看板的调度器不在此保证范围内。没有增加模型角色、摘要调用或 npm 依赖。

## 1. 什么时候启用

同一判断依赖多方意见时，主控给这批任务一个新的 `roundId`，例如 `screening-1`。只等本批参与者，不等全项目所有人。独立任务仍由事件驱动，不设全局栅栏。没有轮次的既有看板沿用原调度；这不是把每次对话都改为同步等待。

例如，做文献综述时，一人发现多篇论文支持结论，另一人最后才发现多个样本来自同一队列。前者的回报可以立刻入板，但不应单独触发主控认定已有多份独立证据。

1. 前台 `dispatch` 或 `talk` 可先传 `roundId`，也可由主控首次 `add` 开轮。主控还有机会规划；零参与者是 `planning`，不代表收齐。
2. 分次 `add` 同一轮不会重置起点，后续成员可继承该 ID。同批尽可能用一次 `n` 或 `tasks` 声明。参与集合来自当前看板已绑定的成员，不推测未来还会加谁。
3. Worker 按原有交付契约报告。结构化 `roundStatus` 为 `done / ready / blocked / failed / cancelled`，也可使用 `[done]`、`[blocked]`、`[failed]`。阻塞和失败是已回报，不是成功。普通进度、重复消息、跨轮报告和旧实例的报告不能补齐缺席者。CLI 在交付校验期间仍计为待回报。
4. 所有成员回报后，Barrier 为 `ready`，DecisionPacket 标记 `complete:true`。主控比较证据、反例与边界条件，决定后续行动。复用已有成员时由主控显式 `post_message({roundId:"screening-2", text:"@res-librarian …"})` 重绑到新轮；不要反复使用旧 ID。
5. `roundDeadlineAt` 可在 `dispatch / talk / add` 与轮次一起传入，使用含时区的 ISO 时间。默认没有截止时间。到期报 `incomplete` 和 `missingAgents`，不捏造结果、不杀掉慢任务。迟到回报仍可补齐该轮。普通 `swarm_wait` 心跳超时不是研究截止时间。

**中断与恢复**：`pause / stop / drain / resume` 仍走控制通道。有效的 `inject / reprioritize`、升级、阻塞性 `[ask]` 以及需要解除派单门禁的回执可以唤醒主控协调，但不是齐报信号。等待期间拒绝切换到另一轮（`ROUND_PENDING`）。暂停保留未消费工作，停止丢弃旧待办。用户改变方向可先停止、恢复，再派发新轮。

## 2. 决策包与成本

- `lib-round-barrier` 计算成员与状态；`lib-decision-packet` 按序还原证据；`lib-round-coordination` 连接看板和两种运行模式。扫描和加锁领取共用判定。
- **读取进度和证据起点分开**。控制回合或心跳推进了消息游标，最终决策仍从开轮处重读本轮报告。当前轮消息、控制、直接交给主控的材料和显式关键标记保留原文。历史噪声保留序号或区间，按需用 `read_board({seqs:[…]})` 回查。
- 模块默认软预算为 12,000 个 UTF-16 代码单元，非 Token。必要内容超出预算时显示 `budgetExceeded` 并保留全文；模型上下文上限仍由宿主决定。大附件按路径引用，勿把整份日志贴到看板。
- Mode A 直接注入 Prompt。Mode B 的主控用 `swarm_wait({as:"res-controller",since:上次游标})`，等待中按 `next_call` 续等，唤醒时读取 `decisionPacket` 字符串，避免再传一份相同的原始消息数组。`swarm({action:"status"})` 的 `round` 展示缺谁，不触发推理。

## 3. 最小示例（不同角色分别执行）

```powershell
$board = "plugin/hooks/swarm-mcp-server.mjs"
# 前台
node $board dispatch --round-id screening-1 --message "核对文献纳入范围与方法限制"

# 主控，分两次加入不同类型的参与者
node $board add --name res-librarian --round-id screening-1 --brief "核对样本来源"
node $board add --name res-methodologist --round-id screening-1 --brief "检查外推条件"

# 两位 Worker 分别报告；此处示范遇到真实阻碍时如何交付，非成功声明
node $board post --as res-librarian --round-status blocked --text "@res-controller LIT_STATUS: BLOCKED 缺原始数据表"
node $board post --as res-methodologist --text "@res-controller [blocked] METHOD_STATUS: BLOCKED 外推条件不成立"
node $board status
```

`roundId` 长 1–64，首字符为字母或数字，其余可包含 `._:-`。非法 ID、非法状态、无时区的截止时间、成员提交错误轮次会报错，而不是悄悄退回旧模式。角色凭据、暂停、审批和产物守卫仍生效。

## 4. 通用性审计

| 版本 | 代码依据 | 结论及限制 |
| --- | --- | --- |
| v3.2.0 | `lib-runtime-control`、`lib-write-attribution`、`lib-message-index`、`lib-context-router`、`lib-reactor-scheduler` | **通用运行时**。不靠比赛命名、得分或提交目录判断并发写入。定向消息仍可能漏掉没有明确收件人的旁证；单个结果触发下一次调度不等于适合立即做全局决策。 |
| v3.2.1 + R2 | `lib-domain-adapter-runtime`、`lib-candidate-lifecycle`、`lib-experiment-*`、`lib-feedback-gate` | **专用适配器**。九阶段、源码冻结、提交、评分、相对父版/纪录的增减和失败字段适合候选评测，非普适科研规律。普通项目不调用 `experiment` 就无需建候选或登记回执；仅注入文本不会激活。待处理评分按 `topic` 局部约束候选动作，普通派单、Reactor 与其他课题保持通用运行。 |
| v3.2.2-R1 | `lib-round-barrier`、`lib-decision-packet`、`lib-round-coordination` | **通用协作协议**。只依赖参与者、轮次、消息和可选时间，不依赖源码、论文、外部评分或研究目录。对完全独立的工作不必启用。 |

这是对上述增量的审计，不是对整个历史科研框架或所有学科适配性的承诺。R1 不包含独立实验执行器、动态实验续期或断点恢复。

## 5. 验证边界

```powershell
node --test --test-concurrency=2 tests/eureka-v32*.test.mjs
```

- 理论推导、文献综述、系统测量、访谈分析各三份相互制约的报告，遍历每种到达顺序（4 × 6）。检查各前缀都不提前齐报、原文只出现一次、未收到的内容不凭空出现。另测长文本中段反例、非英文修正、历史引用、过期回报与重复提交。
- 测试用真实子进程运行 CLI 和 stdio MCP，模型端使用固定输出的测试程序。覆盖原生快照、慢结果、异常退出、切轮、控制打断、截止时间、评测适配器与无评分项目。
- 这测的是**证据到达和调度正确性**，没有测模型回答准确率或全任务 Token。若要判断回答质量，应固定任务、模型和预算，用同一批有判定标准的历史问题对照完整上下文和决策包，盲评事实错误、遗漏反证、决策错误及补读成本；单报压缩比不足以证明等效。

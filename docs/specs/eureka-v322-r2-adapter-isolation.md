# Eureka Research Swarm v3.2.2-R2｜通用内核去领域化

本版把 v3.2.1 的候选评测能力收敛为显式 `candidate-evaluation` 适配器，恢复普通科研路径的纯通用行为。候选日志、源码冻结、回执校验、评分比较和 `ANALYZED` 决策继续保留；普通研究不读取候选状态，也不因待处理评分暂停。

## 1. 变更边界

### 通用内核保留

- 看板、控制通道、权限、工作树隔离和并发归因。
- Reactor、上下文路由、RoundBarrier、DecisionPacket。
- 通用 Stop Contract、研究报告与证据引用。

### 候选适配器保留

- `DRAFT → FROZEN → EVAL_QUEUED → EVALUATING → EVALUATED → SUBMIT_READY → SUBMITTED → SCORED → ANALYZED`。
- `experiment` CLI/MCP action、追加日志、内容寻址证据和幂等回执。
- 同一 `topic` 的候选交接检查与外部评分分析。

## 2. 关键调整

`swarm-mcp-server`、`lib-reactor-scheduler` 和自动 stdout 交付路径移除项目级评分门禁与评分提示。普通 `dispatch`、`add`、`post`、`status` 和 Reactor 领取不再调用候选评分摘要。

通用入口通过 `lib-domain-adapter-runtime.mjs` 转发显式适配器 action。核心只识别 `adapterId`，候选字段和状态只在候选模块内解释。

候选适配器内部的待处理评分查询支持 `{topic}` 过滤。T1 的 `SCORED` 不会阻塞 T2 的候选流程，也不会阻塞 T2 的理论、文献或系统研究。

Stop Gate 保留一条窄范围候选检查：`experiment` 成功写入时，才给实际参与者登记一个**当前回合绑定**（`domainAdapterBinding`）。绑定使用 Mode B 的 `activeTurnId`，或 Mode A 的 `wakeCount`，下一回合自动失效；只有仍处在同一回合的候选参与者才校验对应 `EVALUATED` 回执。普通 Worker 使用通用交付契约，不会因为角色名、文本关键词或磁盘上残留的候选日志而加载适配器。

## 3. 默认路径成本

- 普通 `status` 不读取实验日志。
- 普通 `dispatch` 不追加官方评分提示。
- Reactor 不因待分析评分跳过 Worker。
- 没有新增模型调用、摘要调用或 npm 依赖。
- 候选证据只在显式 `experiment` 查询或适配器动作中读取。

## 4. 兼容性

- 既有 `guards/experiments/<project-hash>/` 日志原样兼容。
- 既有 `experiment` CLI/MCP 参数保持兼容。
- 不触碰 `.eureka-research-swarm/project.json`，避免影响已有决策封条。
- 普通项目即使存在损坏的候选日志，核心 `status/add/post/dispatch` 仍按通用路径运行；显式 `experiment` 查询继续报告 `EXPERIMENT_LOG_DAMAGED`。

## 5. 验证

```sh
node --test tests/eureka-v321-feedback.test.mjs tests/eureka-v322-r2-adapter-isolation.test.mjs
npm run validate
npm run check:showcase
npm test
```

重点验证：普通路径不读取候选日志、同一 topic 过滤、待处理评分不阻塞其他 Worker、候选状态机和证据校验保持原有结果。

## 6. 最小自动验收

仓库提供无模型调用的 `0 + 5 + 1` 验收脚本：

```sh
npm run accept:r2
```

- `0`：普通路径保持零候选状态依赖；
- `5`：执行 `DRAFT → FROZEN → EVAL_QUEUED → EVALUATING → EVALUATED`；
- `1`：两个终态报告通过一个 `RoundBarrier`，生成完整 `DecisionPacket`。

脚本同时运行插件架构校验、v3.2 聚焦测试和临时工作区冒烟测试，不调用模型、不修改当前科研项目。


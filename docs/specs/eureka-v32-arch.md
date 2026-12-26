# Eureka Research Swarm v3.2.0：运行时控制、低噪声上下文与异步调度

目标是缩短「用户下令 → 封住新任务」及「独立任务就绪 → 开始执行」两条路径。涉及多人综合判断时，使用 [v3.2.2-R1 回合协议](eureka-v322-r1-decision-barrier.md) 收齐证据后再决策。适用对象是仓库提供的便携看板（MCP / CLI）、安装了输入 Hook 的宿主及 `run-managed`。保留原有 18 个内置岗位和前台参谋，不增加常驻模型、摘要模型、数据库服务或 npm 运行依赖。

## 1. 操作方法

在研究开始前建立前台通道，三选一：

1. 在项目目录启动常驻便携 MCP，或用同一连接发起 `dispatch`。调用 `swarm({action:"pause"})`，无需先结束另一个进行中的 `swarm_wait`。工具参数不能提供前台身份。
2. 支持输入 Hook 的宿主：开工前显式激活 `$eureka-research-swarm`，在同一会话输入整句“暂停”“恢复”“停止”或 `/swarm drain`。命令由 Hook 处理，不需要再让模型调一次看板。宿主本身是否继续模型回合由宿主决定。
3. 独立 CLI：在空闲期用随机密钥绑定同一个项目，之后从该终端操作。以下 PowerShell 示例在项目根目录执行；使用安装包时将 `$board` 换成实际脚本路径。

```powershell
$board = "./plugin/hooks/swarm-mcp-server.mjs"
$env:EUREKA_SWARM_CONTROL_KEY = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node $board control-bind --json
# 开工后
node $board pause --json
node $board control-status --json
node $board inject --message "新反例显示原推论只对有限样本成立，见 work/plan/counterexample.md" --json
node $board reprioritize --message "先检查分布偏差，再决定是否继续该分支" --json
node $board resume --json
```

**边界**：所有进程需要使用同一项目根、插件 slug 和可信状态目录（`SWARM_STATE_ROOT` / `PLUGIN_DATA` / 用户默认目录）。只持久化控制密钥摘要；CLI Worker、托管实验和派生调度守护进程不继承密钥。活跃 CLI 租约出现后新开的无绑定终端仍被拒绝，以避免 Worker 清空角色环境后冒充前台。原有 `dispatch/talk/handover`、身份和治理审批权限没有放宽。此边界使用既有宿主与本机可信状态模型，不是操作系统级隔离。

| action | 对新任务 | 对在途工作 | 恢复后 |
| --- | --- | --- | --- |
| `pause` | 禁止 | 请求终止 CLI 进程树及受管实验；仍做写入校验，不自动纠正重试 | 保留未消费的唤醒，按回合重跑；非实验断点续跑 |
| `drain` | 禁止 | 允许在途交付，不再领取新回合 | 接续排队工作 |
| `stop` | 禁止 | 同 pause | 跳过命令时该看板已排队的 CLI 消息，不删除历史、工作树或产物 |
| `resume` | 恢复用户准入 | 旧中断代次继续失效 | 治理门及防空谈熔断仍独立有效 |
| `inject / reprioritize` | 仅向已有主控投递事实或优先级 | 旧 CLI 主控回合若有新输入，不再允许按旧上下文新增成员或派单 | 暂停期间只入队；正文内的 @ 不产生额外唤醒 |

`swarm_wait` 遇控制中断返回 `woke:true` 和 `control`，不带心跳续调指令；保留调用者的游标，不提前消费看板。收到响应不等于所有进程都已退出。用 `control-status` 查看各成员：`pending` 仍在处理中，`acknowledged` 已结束本回合，`idle` 没有执行中的 CLI 回合。采用每项目共享的 120 ms 检查定时器，实际延时还取决于文件系统、事件循环与操作系统终止进程耗时，不承诺硬实时。

Mode B 原生任务显示 `host_confirmation_required`。应先由宿主取消，再按 `status` 中的对应成员和回合，调用 `control-ack --name <name> --turn-id <turnId>` 确认。恢复后重新唤醒原生任务，交付带当前 `turnId`；过期交付在快照操作前拒绝。Antigravity 的宿主自有看板、远端独立进程或未纳管的手工实验，仍须由对应宿主或执行平台控制。

## 2. 关键边界

- **控制事务**：`lib-control-channel` 负责身份、命令、状态展示；`lib-runtime-control` 负责独立状态、准入与订阅。控制文件在可信状态根 `guards/runtime-control/<project-hash>/`，不改 `board/meta.json` 中的 `reactorPaused` 和 `clusterLeaseActive`。模式切换推进 `controlEpoch`；中断另记 `interruptEpoch`，避免快速恢复掩盖旧回合的中断。损坏的控制状态进入 `fault`，先修复再启动。控制锁内不获取看板锁，不执行模型推理或等待实验。投递研究输入仍使用看板的有序追加事务。
- **调度**：`lib-reactor-scheduler` 根据完成事件、外部追加通知和显式触发重新扫描。每个目录选最早待办；在看板锁内重新验证成员状态、目录占用、治理和读游标，准入时才置为 working。执行器管理进程及回合校验，按项目和成员索引。不同目录可并行，同目录跨进程互斥。五轮提示、八轮熔断和单次调度上限保留。
- **消息**：`lib-message-index` 为进程内可重建的 JSONL 增量索引，最多缓存 8 个看板。按字节记录完整行偏移，追加时检查文件身份、长度与首尾采样，截断或替换时重建；不需要迁移旧看板。看板应追加写入，不支持对历史中间行任意原地编辑后再伪装成追加。
- **上下文**：`lib-context-router` 使用与唤醒一致的点名、分片、组、`@all` 规则，排除自身消息。仅看板段限制为 12,000 个 JS 字符单元，优先保留派单、控制和终态信息，长文本保留首尾和序号。按需用 `read_board({seqs:[42]})` 或 `read_board({target:"res-dev",since:42,limit:10})` 翻页，下一页使用返回末条序号。完整证据始终留在看板。默认定向等待不夹带无关消息，需要完整流时显式指定 `mentions_only:false`。
- **写入裁决**：`lib-state-lock` 串行化同一工作目录的归因账本更新。Bash 仅代表执行活动，不证明路径归属。控制面、已封存证据、独立工作树和明确自身越权仍走强保护。共享 CLI 回合对 `work/` 之外来源不明的归档、明确他方写入或有并发歧义的路径保留原件，记录冲突，避免把冲突当成本轮已验证交付；这不授予 Worker 写权限。共享 `work/` 内部无并发歧义时仍执行原有越权回滚。
- **诊断**：持续未合并的工作树按看板、实例、工作树区分根因。重复扫描同一问题不重写事件；仅确认提醒不等于解决。文件集合变化、严重程度升级或解决后复发可重新提示。

## 3. 可复现实验与范围

```sh
node --test tests/eureka-v32-runtime.test.mjs
node scripts/benchmark-runtime-context.mjs
npm run validate
npm run check:showcase
npm test
```

基准脚本使用合成看板，默认返回字符数；加 `--texts` 返回两版实际看板段，可交给本地 tokenizer 计数。旧版按非自身全部未读拼接，新版使用生产路由器。以下为本机 `cl100k_base` 对**看板段**的计数，不含固定角色提示、历史、工具回包、输出以及按需取回的全文，不代表真实课题总费用。

| 场景 | 未读 → 相关 | v3.1 | v3.2 |
| --- | ---: | ---: | ---: |
| 安静，均相关 | 3 → 3 | 64 | 64 |
| 混合分支讨论 | 100 → 11 | 4,639 | 456 |
| 长评测明细，均相关 | 4 → 4 | 8,575 | 1,622 |

本版不包含官方评分自动采集、完整候选生命周期、独立 Job Executor、动态实验续期或新架构探索岗位。`inject` 只证明输入已进入主控队列，不代表评分已经自动核实或研究决策已经采用。

# Eureka Research Swarm v3.2.1：候选交接与官方反馈

适用范围：便携看板 MCP / CLI，Node.js ≥20，零新增运行依赖。**主动接入，不扫描历史目录，不增加模型角色。** 既有研究轮次、经验与演化记录保持原格式；这里的单元是一次待评测/提交的冻结候选，而不是研究轮次或论文结论。Antigravity 宿主自带的派单器不受便携看板门禁约束。

**边界**：这是需要冻结候选、评测和提交的专用适配器，不是默认的科研流程。普通结果、文献、反例和约束用 `inject` 或看板报告即可。`experiment` 写入 `SCORED` 后，待处理状态只约束同一 `topic` 的候选适配器动作；普通 `dispatch`、`add`、`post`、Reactor 与其他课题继续运行。该门禁不代表一般科研都需要外部评分。

## 1. 怎样接入

[运行时角色速查与各阶段字段](../../plugin/skills/eureka-research-swarm/references/experiment.md) · [v3.2.0 前台身份与暂停语义](eureka-v32-arch.md)

**关键接线**：将发布回执放入实际的评测/提交服务。用临时文件写完并原子改名，随后调用下方命令，检查退出码及 `ok`；失败要保留原文件，修正问题后重试。文件仅落在 `submissions/`，或使用 `inject` 发一句“分数已出”，都不是官方反馈事件。无需另起守护进程、周期询问模型或将所有候选塞进提示词。

```powershell
# 在项目根目录；$board 指向运行中的插件版本。跨进程保持项目根、插件 slug 和状态目录一致。
$board = "./plugin/hooks/swarm-mcp-server.mjs"
# 若使用独立 CLI 推送，在启动 CLI Worker 前绑定一次，密钥只保留在前台进程环境。
$env:EUREKA_SWARM_CONTROL_KEY = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node $board control-bind --json
# 归档服务回调：每一步发生时执行一次，不是模型轮询
node $board experiment --receipt submissions/mix12/submitted.json --json
node $board experiment --receipt submissions/mix12/score.json --json
# 按需查询
node $board experiment --data '{"op":"queue","state":"SCORED"}' --json
node $board experiment --data '{"op":"get","topic":"T1","candidateId":"mix12"}' --json
```

MCP 在原有 `swarm` 工具中新增一个 action，例如 `swarm({action:"experiment",experiment:{op:"receipt",path:"submissions/mix12/score.json"}})`。纯读取与看板一致，对同项目协作者开放。对一条新研究，以下示例给出前置步骤；假定 `choice11` 已在同一 topic 中冻结并取得官方 100 分。

```js
// 下列对象是 experiment 字段的值，也可序列化为 CLI --data 的一个参数。
const key = {topic:"T1", candidateId:"mix12"};
const steps = [
  {...key, state:"DRAFT", parentId:"choice11", hypothesis:"重排改善总分", objective:"max"},
  {...key, state:"FROZEN", path:"research/mix12.cpp"}, // 返回 sha256
  {...key, state:"EVAL_QUEUED", evaluator:"user-liaison", runId:"mix12-01"},
  {...key, state:"EVALUATING", runId:"mix12-01"}
];
// 外部评测器调用 experiment --receipt experiments/mix12.json 成功后，再进入提交队列：
const ready = {...key, state:"SUBMIT_READY"};
```

**三份独立回执**，首条为评测，后两条为前台提交和官方最终评分。示例用符号表示实际 SHA-256，文件中应替换为 `get` 返回的 64 位十六进制摘要。每行是一个文件的完整内容，而非要求上传整个历史。

```json
{"topic":"T1","candidateId":"mix12","state":"EVALUATED","runId":"mix12-01","sourceSha256":"<mix12>","parentSha256":"<choice11>","measurements":[{"site":"cwb","samples":80,"score":101.487,"parentScore":100},{"site":"cyh","samples":80,"score":101.825,"parentScore":100}]}
{"topic":"T1","candidateId":"mix12","state":"SUBMITTED","submissionId":"s-12","sourceSha256":"<mix12>"}
{"topic":"T1","candidateId":"mix12","state":"SCORED","submissionId":"s-12","sourceSha256":"<mix12>","score":97.458}
```

**分析不能由读取代替。** 取本条官方事件的 `seq`（或候选的 `scoreSeq`），不是消息序号 `boardSeq`。例如本条实验编号为 17：

```json
{"topic":"T1","candidateId":"mix12","state":"ANALYZED","scoreSeq":17,"decision":"adopt","reason":"停止沿用该局部改动，先检查分布","lessons":{"cause":"两台机器共享生成器，分布偏差待验证","useful":"保留重排分支用于消融","conditions":"仅现有本地样本上观察到提升","nextTest":"用独立生成器做同预算配对评测"}}
```

`adopt` 表示采纳证据（包括据此停掉一个方案），不是认定候选胜出；`defer` 表示本轮明确暂缓，两者均要理由。非破纪录或本地与官方方向相反时要求四项经验，加上 DRAFT 的原始假设即构成可追溯记录。两种决策都关闭这条待处理项，不隐式跳过其他项。批次用 `queue` 筛选 `SCORED`；分析完成的经验可用 `events` 筛选 `ANALYZED`，按候选 `get` 还原证据。

## 2. 业务契约

- 唯一键为项目、topic、candidateId。topic 为 1–32 位字母数字、下划线、短横线；其他 ID 可含点，最长 64 位，均以字母数字开头。每个阶段只追加一次。相同请求返回原编号和 `duplicate:true`；冲突、跳步、错 runId、错 submissionId、错误 SHA 和过期 scoreSeq 均拒绝。提交编号在 topic 内唯一。新源码、重跑或重提交用新候选 ID；本版不原地改写评分。
- `DRAFT → FROZEN → EVAL_QUEUED → EVALUATING → EVALUATED → SUBMIT_READY → SUBMITTED → SCORED → ANALYZED`。意图和决策由结构化字段驱动，源码、评测及官方状态由实际文件驱动。FROZEN 接受单文件 ≤16 MiB，JSON 回执 ≤256 KiB；不跟随链接、不接受隐藏路径、绝对路径、父目录跳转或 NTFS 数据流。回执顶层 `state` 必填，若另有 `status`，限 OK、SUCCESS、COMPLETED 或本阶段名。测量需 1–32 个不重复站点、正整数样本量、有限数值分数。
- `get` 给出原始相对文件名和按内容寻址的 `source.artifactPath`。评测者读取冻结内容，按需要复制到本岗允许目录，勿编辑存档。交接时复核快照摘要，即使原文件已经变动、工作树已回收，也不等待开发者再贴一次哈希。分配给同一评测岗的待办未全部提供回执时，提前报 READY 被拒；可报告 BLOCKED。原有岗位交付物、工作树、审批与预算规则仍然适用。
- 每个 topic 固定计分方向 `max` 或 `min`，换评测协议请换 topic。差值一律为子版减参照版，仅改善标志按方向解释。官方父版、**本条评分到达前**的官方最佳版分别提供 `parentDelta/beatParent`、`championDelta/newRecord`；无参照时差值为 null，首份官方分建立纪录，平分不刷新。父版尚未评分时不拿本地值代替，也不回写旧比较。任意实测站点的非零变化与官方父版变化反向时标 `localReversal`，这是复查信号，不等于已经证实原因。
- 前台可导入完整流程；Worker 按职责只追加本岗事件，官方提交与评分仅归前台，决策仅归前台或主控。CLI 以活动租约、PID 与回合绑定；原生子代理携带已激活的 name、instanceId、turnId。暂停时前台仍可归档已发生的评测/提交/评分事实，但不自动恢复、不新开评测。SUBMIT_READY 不授予提交权限，不代执行外部提交。
- 候选适配器自身的评测派发、候选交接和同一 `topic` 的状态推进遵守待处理评分规则。普通 `dispatch`、`add`、`post`、Reactor 领取与其他课题的研究动作继续运行。主控仍能被唤醒、查询和分析，向主控或前台回报也保持可用。已在途的研究不被自动杀掉；需要取消积压时用既有 `stop` 控制。中途收到新评分的主控回合可由 `experiment` 通知唤醒，是否调整方向由主控依据完整证据决定。
- 数据结构不证明平台身份或科学真实性。这里核验可信前台提交的文件、关联键、测量字段和摘要，不登录平台、不推测目录格式、不替代外部服务对回执来源及终态的核验。

## 3. 持久化、故障与成本

项目看板锁统一排序状态更新、决策与派单。实验日志位于可信状态根 `guards/experiments/<project-hash>/`，独立于源码、工作树快照与旧版演化账本。`blobs/` 保存内容副本，`events.jsonl` 追加并刷盘，`committed.json` 记录水位。先保存证据、再提交事件、最后发看板指针。通知异常时原样重送同一命令补发；已落盘的待处理分数仍能挡住新派单。冷启动验证日志序号、链式校验和与水位；不完整或损坏报 `EXPERIMENT_LOG_DAMAGED`，请暂停并从同一备份恢复整个目录，不直接删行。校验和用于发现损坏，不是防本机管理员篡改的签名。目录按项目路径隔离，迁移或更换状态根时需要一起迁移。

热进程按追加的字节增量重放，缓存至多 8 个项目；查询页默认 8 项，上限 20。评分指针只在显式启用候选适配器时唤醒主控或指定评测岗；已在运行的 CLI 可合并多个唤醒。普通研发、评审、演化路径不会因为待处理评分停止或自动增加评分提示。需要评分证据时，通过 `experiment queue/get/events` 按需读取；原始数据从不自动拼进角色提示。

```sh
node --test tests/eureka-v321-feedback.test.mjs
node scripts/benchmark-experiment-feedback.mjs --texts
node scripts/benchmark-runtime-context.mjs --texts
npm run validate
npm run check:showcase
npm test
```

基准用临时项目实际录入 8 个候选、72 个状态事件，集中导入 8 份延迟评分，产生 8 个评分指针。用本地 `cl100k_base` 对 `--texts` 的字符串计数：

| 同一批 8 份官方评分 | 普通看板段 | 含反馈看板段 | 增量 |
|---|---:|---:|---:|
| 主控一次读完 | 0 | 334 | 334 |
| 空闲评审 | 0 | 0 | 0 |
| 已有任务的评审 | 13 | 139 | 126 |
| 已有任务的插画岗 | 14 | 14 | 0 |

仅测看板段，不含技能、工具 schema、按需查询、输出和历史，不折算为真实课题总费用。没有独立摘要模型、常驻监控模型或新 npm 依赖。独立实验执行器、动态续期和新架构探索岗不在本版范围。

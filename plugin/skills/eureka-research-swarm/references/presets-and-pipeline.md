# 轻量化预设、两段式极简探索/结题流水线、结题全览图与顶刊配图盲审闭环、双模治理门禁、收官经验蒸馏与净室裁剪（Presets & Pipeline · v3.1）

本文档定义 `eureka-research-swarm` `v3.1.0` 的三档编制预设（`Lite / Standard / Full`）、**两段式极简科研与省 Token 流水线（默认探索停靠 `MILESTONE_READY` `0-Token` 静默配图/全览图 vs 用户显式拍板唯一赢家结题 `COMPLETED` 的 `image-config` 预检提醒 + `@fw-reproducer || @res-illustrator || @res-visualizer` 三路无锁并行与 `@res-art-critic` 盲审，砍掉 65%～75% 无效文档与打包开销）**、**双环多轮对话（`@user-liaison <-> @res-controller <-> 17 专家`）**、**跨平台智能双模与跨家 CLI 混编调度**、**Phase 0 轻骑兵开题确认门、双模计划外变更硬件决策门与全项目收官 `@res-curator` 经验蒸馏**、以及 **`resource-steward-cli.mjs` 物理资源管家协议（`recommend-branches` 自适应 `k=auto(1..3)`、低磁盘三级自愈 `gc`、六档多卡分配、`SCHEDULE_STATUS: QUEUED` / `slot-release` 异构流水线、每轮 `prune-round` 净室双清与结题 `cleanup-sweep`）**。
*（路径约定：`<plugin-root>` 取自当前所加载 `SKILL.md` 绝对路径向上两级目录，切勿在终端命令中使用未注入的 `PLUGIN_ROOT` 环境变量。）*

---

## 一、`Lite / Standard / Full` 三档编制、按需触发分工与双治理硬锁

| 预设档位 | 触发场景 | Phase 0 轻骑兵（`<5ms` `retro query` + 开题简报） | 解锁后探索期（默认停靠 `MILESTONE_READY`）与显式结题期（唯一赢家 `COMPLETED`）分工 |
| :--- | :--- | :--- | :--- |
| **`Lite`**<br>轻量化阵型 | 单篇论文快速复核、单一引理证明/反例、纯综述或纯数据集（`fast-track`）、轻量小课题 | **`res-lead`**（兼 `librarian + methodologist`）查历史认知库产出 `<=80` 行 `PORTFOLIO.md` | **3 个核心 Worker**（`res-lead`［仅收官兼任 `res-curator`］、`res-specialist`［仅显式结题兼任 `synthesizer`］、`res-reviewer` `<=20L` 快审/`<=30L` 终审；`coordinator` 直调 CLI 管资源与记忆）。**固定 `k = 1`**。 |
| **`Standard`**<br>标准科研阵型 *(默认)* | 多分支算法与数据互补演化、开源 SOTA 对比、五类贡献证据闭环或系统压测 | **`res-librarian` + `res-lead` + `res-methodologist`** 摸底头脑风暴 + 复验 `>180d` 老卡 | **探索期**：`res-specialist-1..k` + `res-reviewer`（`<=20L` 回执）+ `res-evolver`（`<=50L` `TOPIC.md` + `<=40L` 单轮卡）+ 按需 `res-scheduler`（配图角色 `0-Token` 静默）；**仅唯一赢家显式结题 1 次**（或点名出图）：并行拉起 `fw-reproducer` + `res-visualizer <-> res-art-critic`（`<=3`-Strike）→ `res-synthesizer` + 收官 1 次 **`res-curator`**。**自适应 `k = auto (1..3)`**。 |
| **`Full`**<br>全栈底座阵型 | 从零构建跨课题评测底座 `work/framework/`、编译器 Pass、分布式实验床或特种工具链 | **`res-librarian` + `res-lead` + `res-methodologist`** 先行定简报 | **13 ~ 17+ 个 Worker**（科研组 + `fw-{architect,developer-1..k,integrator}` + 按需 `role-foundry -> ext-<slug>`；**仅唯一赢家显式结题 1 次**并行拉起 `fw-reproducer` + `res-visualizer <-> res-art-critic` → `res-synthesizer` + 整场收官 1 次专职 **`res-curator`**）。**自适应 `k = auto (1..3)`**。 |

- **两段式极简探索（`MILESTONE_READY`，严禁封死活跃课题）vs 显式唯一赢家结题（`COMPLETED`）**：
  - **纵横双轴正交边界与对称生命周期（每代架构 `3` 个 `Ti` × 每题最多 `4` 轮 `search` 优化）**：**横轴 · 课题广度（`T1..Tk`）**代表正交的科学假说或跨代异构新底座；**纵轴 · 单课题方法自迭代（每题最多 `4` 轮 `search` 优化；`beatSota` 后 `evidence/correction` 轮不占配额）**涵盖同一底座下的模块改进、损失设计、`data-pipeline`、互补融合（`compatible_crossover`）、奥卡姆瘦身（`simplify_replace`）与换层探索（`novel_exploration`）——未跨代前留在当前 `T` 内做纵向自迭代，满 `4` 轮 `search` 仍未破基线则 `memory conclude-topic --early-reason OPT_CAP_REACHED`（`PIVOTED_AFTER_OPT_CAP`）无伪审切入下一 `Ti`！
  - **默认探索/迭代期（`CONTROLLER_STATUS: MILESTONE_READY` + `[done]`）**：除非用户明确下令*“正式结题 / 导出 `paper-kit` / 打包最终成果”*，否则完成一个探索批次后**必须**停在 `MILESTONE_READY`，**且严禁调用 `memory conclude-topic`（调 `conclude-topic` 会永久只读封死 `work/topics/<T>`！）**——必须保持 `<T>` **`ACTIVE`**，以便下一轮无缝续跑同课题纵向方法自迭代（`r(X+1)`，完整保留冠军血缘与 `donors/` 供体池）或按决策横向切题（`conclude-topic` 仅在封存实锤死路切题或用户显式确认 `COMPLETED` 正式结题时调用！）。本阶段仅交还 **`0-Token` 实时交互面板（`.eureka-research-swarm/portal/index.html` 或 `portalUrl#topic=<T>`）+ 一页 `<=50` 行 `work/topics/<T>/TOPIC.md`（双维并列纵向深挖与横向拓展/收官建议）**！**探索期及早停淘汰课题严禁**：拉起 `@res-visualizer`/`@res-art-critic`（用户点名要求出图除外）、拉起 `@res-synthesizer` 拷贝 `paper-kit/code/`、写 `method_and_experiments_draft.md` 或手抄重复 `.md` 对照表、跑 `@fw-reproducer` 从零重训盲测、中途跑 `@res-curator` `RETRO_REPORT.md`，或创建任何 `.zip/.tar.gz` 与 `HANDOFF-*.md / SUMMARY-*.md`！
  - **显式正式结题期（`CONTROLLER_STATUS: COMPLETED` + `[done]`）与按需点名出图**：**仅当用户明确拍板结题**时，对**唯一胜出课题**启动并行封板：**并行运行 `1` 次 `@fw-reproducer` 从零盲测 + `@res-visualizer <-> @res-art-critic` 顶刊架构/数据配图与 `<=3`-Strike 多模态盲审（过 `viz-check --strict` 达 `ART_VERDICT: PASS`；用户中途点名要架构图/实验图时亦可单独按需拉起该双人组）** → `@res-synthesizer` 精简 `paper-kit/`（合入 `work/figures/<T>/export/*` 矢量图集与三段式题注 + 纯 `.csv/.json` 结果表 + `0-Token` `results/explore.html` & `work/deliverables/portal/index.html` 一键复制 LaTeX `tabular`；**`method_and_experiments_draft.md` 默认关闭**，仅用户点名 `--with-paper-draft` 时才写）→ `@res-reviewer` `<=30` 行终审签字（含图—文—表—代码符号与 `n` 1:1 对账）→ 整场项目收官 1 次 `@res-curator` 经验蒸馏。
- **双环多轮对话与 `@res-controller` 映射**：CLI/IDE 宿主下三档预设均由前台 `@user-liaison` 经 `swarm({ action: "dispatch" })` 拉起 1 个持久主控 `@res-controller`（`--resume` 常驻，不计入上表 Worker 数），以 `[ask]/[discuss]/[clarify]/[revise]` 多轮质询后才接受 `[done]`（连续 5 轮纯空谈触发 `[CONVERGENCE_NUDGE]`：10 分钟判决小实验或 `[escalate]`）。外环里程碑（`KICKOFF_READY` / `MILESTONE_READY` / `USER_DECISION_REQUIRED` / `RETRO_APPROVAL_REQUIRED` / `[done]` / `[escalate]`）经 `swarm_wait({ milestone_only: true })` 唤醒参谋；派单期 `clusterLeaseActive` 租约 + `Bash` 守卫禁止前台抢活，`swarm({ action: "handover" })` 释放。Antigravity 原生 `/swarm` 下顶层 `coordinator` 直接兼任主控。
- **全平台智能双模、认知自动注入与三重治理冻结锁**：非 Antigravity 宿主有 `claude / codex / gemini` CLI 时跑 **Mode A**（`--resume` 休眠 0MB + `git worktree` 隔离 + 注入 `<=42` 行认知摘要与 `[⏳ 陈旧待复验]` 警示，支持 `runner: "claude|codex|gemini"` 跨家混编），无 CLI 切 **Mode B**（Subagent 共享看板 + 快照门禁）。在 `KICKOFF_APPROVAL_REQUIRED`、`USER_DECISION_REQUIRED` 或 `retroApprovalRequired` 挂锁期，Reactor 自动冻结后台 CLI 子进程（`0` 空转、`0` Token 空耗），用户拍板后瞬间 `--resume` 续跑。
- **双向防自审与双平面清盘铁律**：`res-reviewer`、`res-art-critic` 与 `fw-reproducer` 三大独立审计岗严禁与任何生产角色兼任（且 `work/reviews/**` 与 `work/visual-reviews/**` 100% 物理互不相交）；任何角色严禁手敲裸 `rm -rf` / `Remove-Item`，一切分支裁剪、大文件清空与缓存回收**只能通过受控 TCB 工具 `resource-steward-cli.mjs prune-round | gc | cleanup-sweep` 执行**（`layout-check --strict` 同步校验 `viz-check --strict` 并拦截未授权 `.zip` 与 `HANDOFF-*.md`）！
- **`Lite` 阵型 `ownership.json` 模板**：`res-lead` 允许写 `PORTFOLIO.md, topics/*/TOPIC.md, plan/**, literature/**, .eureka-research-swarm/**`；`res-specialist` 允许写 `topics/*/{methods,rounds,TOPIC.md}/**, {experiments,data,framework,baselines,deliverables,drafts}/**`；`res-reviewer` 仅允许写 `work/reviews/**`。`Standard/Full` 对齐 [`examples/swarm-ownership.example.json`](../../../../examples/swarm-ownership.example.json)。

---

## 二、自适应分支定额 `k = auto (1..3)`、按需查重、轮末净室双清与收官经验蒸馏

1. **硬件与任务轻重自动定分支数（`recommend-branches` / `allocate --shards auto`）**：
   - 显式传入 `--branches-per-round <1|2|3>` 时直接采用；`Lite` 预设或 `roundMode === "correction"` 固定返回 **`1`**；
   - 其余按 `probe` 实时硬件自动拍板：达标空闲 GPU **`>= 3` 张**（或无 GPU 纯 CPU 轻量任务 `cpuBusyPct < 65 && availableRamGb >= 8 && workload !== "heavy-train"`）跑满 **`k = 3`** 真并行；空闲卡 **`== 2` 张**跑 **`k = 2`**；单 GPU 跑重型长训 `heavy-train` 自动收为 **`k = 1`**（防排队拖慢 3 倍墙钟时间），单卡轻量实验跑 **`k = 2`**。
2. **三态轮次节奏（`search` / `evidence` / `correction`）、`0-Token` 纵横态势天平（`explorationAdvisor`）、按需查重与双模决策门**：
   - **`search`（单课题最多 `4` 轮纵向 `search` 优化，1 波集中去重 + 按需查重）**：并行跑 `1..3` 个 `L1~L4` 或 `standalone-arch` 互补分支；**`@res-librarian` 查重/寻源仅在开题 `init`、全新核心机制 `method` 与跨代破框 `PARADIGM_ARCHITECTURE_ESCAPE` 时执行**（常规微调 `0-Token` 复用既有 `CLEAR` 记录）；死局调 `retro query --transfer` 跨学科借招；当同代累计多分支观测 `>=3`（最快第 `2` 轮起）或满 `4` 轮起调 `memory replay` 复盘投入产出比；
   - **`evidence`（固定版本补对照，0 波开会直接跑，不计入 `4` 轮 `search` 上限，0 查重开销）**：新机制 `= 0`，不耗探索停滞耐心，并行补齐 `E1` 增强基线、`A1~A3` 分歧对照/旁损与多随机种子验证；
   - **`correction`（修评测或基线偏差，0 波开会，不计入 `4` 轮 `search` 上限）**：修正评测捷径或基线失衡后重测，递增 `protocolRevision` 并切换新 `groupId`（演化折线图自动断线；`interactive` 档下触发 `PROTOCOL_CHANGE` 决策卡请用户拍板）；
   - **`0-Token` 纵横态势天平（`memory query brief` / `record-round` 自动输出 SSOT `explorationAdvisor`）**：
     - **起步与新代孵化期（`VERTICAL_METHOD_ITERATION`：新架构代 `G2+` 前 2 个孵化课题保护期 / `<3` 轮无理论上限锁死 / 仍在涨分 / 有 `donors` 互补分支未杂交 / 有未试 `L1~L4` 层且未满 `4` 轮 `search`）**：优先走**同课题纵向方法自迭代**；注意 **`BOTTLENECK_MISMATCH`**（局部病根错位）在前 `<2` 轮被内核硬拦 `EARLY_STOP_SWITCH_TOPIC`（`PREMATURE_TOPIC_SWITCH_NEEDS_METHOD_ITERATION`），必须先走 `APPROVE_TACTICAL_PIVOT` 在同课题内做纵向改道迭代！
     - **双轨临界期（`BALANCED_DUAL_TRACK`：`>=3` 轮且连滞 `2` 轮，尚有未试正交层且有备选题）**：**纵横对等双选（零偏袒）**——在 `TOPIC.md` 与里程碑汇报中同时摆明“纵向换层/杂交再搏最后 1 轮”与“横向切入正交课题 `T2`”的收益与代价；
     - **单题 4 轮上限切题期（`HORIZONTAL_TOPIC_PIVOT`：满 `4` 轮 `search` 未破 SOTA 调 `--early-reason OPT_CAP_REACHED`，或独立核实 `CEILING_LOCKED` / `ORACLE_NO_HEADROOM`）**：果断横向切入下一正交课题（零伪造死路报告）；
     - **跨代架构破框期（`PARADIGM_ARCHITECTURE_ESCAPE`：`lite / standard / ultra` 三模式下同一架构族连续 `3` 个 `Ti` 结束均未破 SOTA 且问题上限未锁死）**：隔离旧架构族入 `exhaustedParadigms[]`、自动挂起同族排队旧题（`SUPERSEDED_BY_PARADIGM_ESCAPE`）、归零 `sharedHarness` 惯性加分，强制调 `brainstorm --scope paradigm` 双引擎并举（**路线 A 顶刊顶会异构新架构** || **路线 B 从 0 第一性原理独立架构 `--modality standalone-arch --operator paradigm_rebuild --parent R0`**，仅复用只读 `splits/ + evaluator/ + baselines.json`），开启新一代 `G(N+1)` 的 `3 Ti × <=4 search 轮` 对称孵化周期；达标且消融/多随机种子齐备则进入 **`CONVERGED_READY_TO_FINALIZE`**；
     - **`autonomous` 自动模式**：进入课题后按 `explorationAdvisor` 执行每题 `<=4` 轮纵向 `search` 优化、满 `3` 个同族停滞 `Ti` 自动激活 `PARADIGM_ARCHITECTURE_ESCAPE` 双引擎并行世代跃迁；
   - **一线吹哨 × 四问核查 × 双模拍板**：默认 `interactive` 档遇 8 类计划外偏离（含 `PARADIGM_ESCAPE`，默认推荐 `C` 双引擎并行同轮实证 PK）全部挂锁生成 `<=35` 行 `work/plan/DECISION_BRIEF.md` 停等用户 `A / B / C`；`autonomous` 档常规改道/切题/跨代破框自动记入 `decisions.jsonl` 推进，**仅 `ESCALATE_STRATEGIC_REFRAME`（开题大前提/数据集彻底崩塌）强制挂锁停等用户**！
3. **每轮封板双清（`prune-round`）、压实过程卡与全项目收官单次经验沉淀**：
   - 每轮 `P3` 经 `@res-reviewer` `<=20` 行核验条 `PASS` 后自动执行 `prune-round`：**提拔胜出源码至 `methods/rXX/`、备选亮点仅存 `<=256KB` 纯代码至 `donors/`、物理删净落选 `methods/rXX/b*/`、清空 `experiments/<T>/rXX/artifacts/**` 全部大权重**，同步写入 `<=40` 行三点式 `round-XX.md`、`<=50` 行 `TOPIC.md` 并 `0-Token` 刷新 `.eureka-research-swarm/portal/index.html`！
   - **仅在整场项目最终收官（或用户显式要求“总结本次科研经验”）**且 `retroMode != off` 时：拉起 1 次 `@res-curator`（`Lite` 由 `@res-lead` 兼任）蒸馏成败反差（`manual` 档生成 `<=55` 行 `work/plan/RETRO_REPORT.md` 经用户 `A/B/C` 审核后 `retro apply`，`auto` 档自动备份 `snapshots/gen-XXX` 后直入 `~/.eureka-research-swarm/wisdom/`），并在唯一赢家 `paper-kit/` 终审 `PASS` 后跑 `cleanup-sweep --scope final`。

---

## 三、`resource-steward-cli.mjs` 命令契约与六档分配真值表

```bash
# 1) 硬件探针 + 自适应分支数推荐 + 多卡/CPU 六档分配（需先过 kickoff approve 且无未决治理挂锁；低磁盘自动三级 gc）
node "<plugin-root>/hooks/resource-steward-cli.mjs" probe [--cwd <dir>] [--json]
node "<plugin-root>/hooks/resource-steward-cli.mjs" recommend-branches --cwd <dir> \
  [--preset <lite|standard|full>] [--round-mode <search|evidence|correction>] [--workload <general|latency-bench|heavy-train|multi-seed>] \
  [--min-vram-gb <n>] [--branches-per-round <1|2|3|auto>] [--json]
node "<plugin-root>/hooks/resource-steward-cli.mjs" allocate --cwd <dir> --topic <T> --round <r> \
  [--shards <auto|1..3>] [--min-vram-gb <n>] [--ddp-capable <true|false>] [--workload <general|latency-bench|heavy-train|multi-seed>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" schedule-approve --round <r> --route <branch> --priority <num> --fingerprint "sha256:..." --json

# 2) 受管运行、释放唤醒（release + slot-release）与轮末净室双清（prune-round）& 结题大扫除（cleanup-sweep）
node "<plugin-root>/hooks/resource-steward-cli.mjs" run-managed --cwd <dir> --topic <T> --round <r> [--lease-id <id>] -- <cmd> ...
node "<plugin-root>/hooks/resource-steward-cli.mjs" release [--cwd <dir>] [--lease-id <id>|--pid <pid>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" slot-release --round <r> --route <done-route> --json
node "<plugin-root>/hooks/resource-steward-cli.mjs" prune-round --cwd <dir> --topic <T> --round <r> [--winner <b1..bk|none>] [--complementary <b_id,...>] [--json]
node "<plugin-root>/hooks/resource-steward-cli.mjs" gc [--cwd <dir>] [--target-free-gb <n>] [--max-tier <1|2|3>] [--dry-run] [--json]
node "<plugin-root>/hooks/resource-steward-cli.mjs" cleanup-sweep --scope <topic|final> [--cwd <dir>] [--topic <T>] [--session <convId>] [--json]
```

| 分配决策码 | 触发判据 | 物理加速与隔离效果 | `SCHEDULE_STATUS` 与协同动作 |
| :--- | :--- | :--- | :--- |
| **`WAIT_CPU_RAM`** / **`WAIT_GPU`** | 常规 `cpuBusy>=88%`（`latency-bench` 在 `>=35%` 退避防噪）或有效剩余显存不足 | 退避排队，防 OOM 与尾延迟毛刺污染 | **`SCHEDULE_STATUS: QUEUED`**：CPU 侧并行备查重/配置，完赛调 `slot-release` 唤醒 `nextReady` |
| **`MULTI_GPU_SHARDED`** | `--shards auto/2..3` 且多卡有效显存达标 | 逐分支独立 `CUDA_VISIBLE_DEVICES` 与空闲 `MASTER_PORT`，**跑 3 分支墙钟耗时 $\approx$ 跑 1 分支** | **`SCHEDULE_STATUS: APPROVED`** |
| **`MULTI_GPU_DDP`** / **`SINGLE_GPU_PINNED`** | 单重任务 `--ddp-capable true` 或单分片绑最优闲卡 | 动态空闲端口防撞 `29500` + `120s` 软租约防双订同一张卡 | **`SCHEDULE_STATUS: APPROVED`** |
| **`CPU_ONLY_APPROVED`** | 无 NVIDIA GPU 且 CPU/RAM 健康 | 自动预留 `>=2` 核计算安全线程数 `OMP_NUM_THREADS` | **`SCHEDULE_STATUS: APPROVED`** |

# Eureka Research Swarm `v3.2.2` Universal Cross-Host, 18+1 Zero-Trust Roles, Finalization Hero Overview Studio, Nature-Grade Visual Engine, Smart-Triage Dual-Loop & Two-Layer Scientist Wisdom Architecture

**[v3.2.2-R2 通用内核去领域化](docs/specs/eureka-v322-r2-adapter-isolation.md)**：`lib-domain-adapter-runtime` 与 `lib-domain-adapter-binding` 为可选领域适配器提供薄边界。`candidate-evaluation` 适配器继续使用 `lib-candidate-lifecycle`、`lib-experiment-journal`、`lib-experiment-evidence` 与 `lib-experiment-channel`，但评分状态只约束显式候选动作和同一 `topic`。通用 `dispatch`、`add`、`post`、Reactor 与 `status` 路径不读取候选日志；既有轮次账本仍不承担官方回执状态。Stop Gate 只接受显式、回合级的适配器绑定，不按角色名或文本猜测领域。

**[v3.2.2-R1 决策完整性契约](docs/specs/eureka-v322-r1-decision-barrier.md)**：`lib-round-barrier` 纯函数判断报告签收，`lib-decision-packet` 纯函数保留当前轮完整报告和关键证据。`lib-round-coordination` 在看板与这两个模块之间处理轮次绑定、游标和唤醒条件；CLI 的扫描、加锁领取与便携看板原生代理的等待共用判定。该协议面向通用科研，`roundId` 为可选字段，旧看板继续兼容。

**[v3.2 运行时契约](docs/specs/eureka-v32-arch.md)**：`lib-control-channel` 负责前台授权和命令，`lib-runtime-control` 负责准入与代次，`lib-state-lock` 仅保护短事务；`lib-message-index` 只读增量索引，`lib-context-router` 选择消息并预算提示词，`lib-reactor-scheduler` 负责按工作目录领取与事件驱动调度。调度器通过回调调用执行器，不反向导入入口。

本文档定义 **`antigravity-eureka-research-swarm` v3.2.2** 横跨 **9 大 CLI 与 AI 编辑器**（Google Antigravity、Claude Code CLI、OpenAI Codex CLI、Google Gemini CLI、Cursor、VS Code Copilot、Windsurf、OpenCode、Roo Code / Cline）的五层系统架构、**`v3.1` 结题专属论文总览图工作室（`@res-illustrator` 独占 `work/overview/**`、`Substance × Style` AST `codeAnchor` 蓝图、默认 `nature-gigapath` 等 6 套顶刊风格预设、6 层可编辑 `.svg` + `.drawio` + `.pdf` + `*_gray.png`、`lib-image-provider.mjs` 自定义 OpenAI-compatible `/v1` 中转站 `0600` 管理与四角 Flood-Fill 抠图、`lib-hero-overview-lint.mjs` / `hero-viz-check --strict` 8 条硬门禁及门户 `Layer 1.5 Hero Overview Studio`）**、**`v3.0` 顶刊双引擎定量/架构配图与独立多模态盲审闭环（`@res-visualizer <-> @res-art-critic` + `viz-check --strict`）**、开工前智能需求分流与双环多轮对话（`@user-liaison <-> @res-controller <-> 17 专家`）、动态防抢活租约（`clusterLeaseActive` / `swarm handover`）、**跨项目双层科学家认知中枢（`~/.eureka-research-swarm/wisdom/`）与 `@res-curator` 对比经验蒸馏引擎**、双模交互档位与 7 类计划外变更硬件决策门、以及纯 Node.js（`>=20`）零依赖单向无环控制面契约（`54` 模块 `CYCLES: []`）。

---

## 1. Five-Layer Universal System Architecture（五层跨宿主零信任与认知进化架构）

```text
+---------------------------------------------------------------------------------------------+
| Layer 4: Dynamic Role Extension & Cross-Session Wisdom Evolution Plane                      |
|   - lib-retro-curator.mjs + @res-curator: Contrastive Pair A/B harvesting -> Two-Layer      |
|     Wisdom Hub (~/.eureka-research-swarm/wisdom/: 01-methodology <=36 + 02-knowledge-base), |
|     createdAt/updatedAt >180d staleness banner, manual RETRO_REPORT.md <=55L / auto gen-XXX |
|   - role-foundry + forge-agent-cli.mjs: Lexical Reuse-Before-Forge + ext-<slug> sandboxes   |
+---------------------------------------------------------------------------------------------+
| Layer 3: Dual-Mode Epistemic Brain, Nature Visual Engine & 18-Skill SOP (plugin/skills/)    |
|   - Step 0 Smart Intent Triage: DIRECT_HANDLE | REFINE_THEN_SWARM | DELEGATE_TO_SWARM       |
|   - Dual-Loop: @user-liaison <-(dispatch/talk)-> @res-controller <-([ask]/[discuss])-> 17   |
|   - v3.0 Visual Pair: @res-visualizer (Draw.io Raw XML + eureka_viz.py) <-> @res-art-critic |
|   - Phase 0 Light-Cavalry Brief (PORTFOLIO.md <=80L) + <5ms retro query [--transfer]        |
|   - Dual-Mode Governance: interactive (DECISION_BRIEF.md + manual retro) vs autonomous      |
+---------------------------------------------------------------------------------------------+
| Layer 2: Figure Lint, Decision Gate, Retro CLI, Evolutionary Ledger & Steward (0 npm deps)  |
|   - research-ledger-cli.mjs: project-init, kickoff, decision, retro, viz-check (--strict),  |
|     propose/freeze-matrix/challenge/audit-challenge, R04+ BigInt replay, portal build/serve |
|   - lib-figure-lint.mjs: Type 3 PDF/SVG <text>/Draw.io reserved id/chartjunk/same-scale     |
|   - resource-steward-cli.mjs: probe, recommend-branches, allocate, prune-round, cleanup     |
+---------------------------------------------------------------------------------------------+
| Layer 1: Three-Ring Zero-Trust & Turn-Yield Anti-Self-Approval Engine                       |
|   - Ring 1: lib-hook-adapter.mjs -> pre-tool-write.mjs & stop-gate.mjs (8 host dialects,    |
|     USER_DECISION_REQUIRED lock, Stop turn-yield stamp for decision & retro approvals)      |
|   - Ring 1+ (v2.3): pre-tool-bash.mjs Claude/Codex `Bash` clusterLeaseActive lease guard    |
|   - Ring 2: lib-worktree-guard.mjs external TCB snapshot & <10ms rollback (protects         |
|     project.json pendingUserDecision/pendingRetroApproval & decisions/retro-history.jsonl)  |
|   - Ring 3: Transactional snapshot & Stop-contract gate on post_message & worktree merge    |
+---------------------------------------------------------------------------------------------+
| Layer 0: Dual Runtime Substrate & 10-Target Thin Shells (host-adapters.mjs + install.mjs)   |
|   - Antigravity 2.0: 100% native /swarm + share worktrees (zero portable MCP mounted)       |
|   - CLI & IDE Hosts: swarm-mcp-server.mjs (0ms userDecisionRequired/retroApprovalRequired   |
|     interrupt, <=42L automatic worker wisdom injection, 0-token Reactor freeze & --resume)  |
+---------------------------------------------------------------------------------------------+
```

### 1.1 `v2.3` Smart Intent Triage, Dual-Loop Multi-Turn Dialogue & Dynamic Swarm-Lease Guard（智能分流 × 双环多轮 × 动态租约）

```mermaid
sequenceDiagram
    participant U as User
    participant L as "@user-liaison (foreground)"
    participant C as "@res-controller (--resume)"
    participant S as "16 specialists"
    U->>L: request
    L->>L: Step 0 triage (DIRECT_HANDLE answers inline)
    L->>C: swarm dispatch (structured brief, lease on)
    C->>S: swarm add + [ask]/[discuss]/[revise]
    S-->>C: drafts, then [done] with on-disk artifacts
    C-->>L: milestone only (KICKOFF_READY / USER_DECISION_REQUIRED / RETRO_APPROVAL_REQUIRED / [done] / [escalate])
    L->>C: swarm talk (multi-turn critique on the user's behalf)
    L-->>U: pros/cons + A/B/C, then yield turn
```

1. **Step 0 智能需求分流（`plugin/rules/AGENTS.md` `<1024B` + 总控 `SKILL.md`）**：`DIRECT_HANDLE`（随手小活前台直接办完，零 Swarm 开销）→ `REFINE_THEN_SWARM`（`<5ms` `retro query` + 1~2 轮澄清目标/硬件/评测口径）→ `DELEGATE_TO_SWARM`（系统性科研委派独立 Swarm 群体）。
2. **外环（`@user-liaison <-> @res-controller`）**：CLI/IDE 宿主下前台主 Agent 作为科研参谋，经 `swarm({ action: "dispatch" | "talk" })` 与后台持久主控多轮对话（Claude `claude -p --resume` / Codex `codex exec resume` 无损续跑；Codex `config.toml` 看板 `tool_timeout_sec = 1800` 并透传 `EUREKA_SWARM_TURN_TOKEN`，长时多轮调用不再被 300 秒超时截断）；`swarm_wait({ milestone_only: true })` 只在高信噪比里程碑唤醒，参谋附利弊分析后经 `ask_question` / `AskUserQuestion` / `request_user_input` 交还话筒。
3. **内环（`@res-controller <-> 17 专家`）**：`[ask]/[discuss]/[clarify]/[revise]` 中间探讨回合由 `stop-gate` 放行，`[done]` 定稿严查落盘产物与状态码；连续 5 轮纯对话无产物注入 `[CONVERGENCE_NUDGE]`，强制 10 分钟判决小实验或 `[escalate]`。`@res-controller` 只写 `work/PORTFOLIO.md`、`work/plan/**`、`work/topics/*/TOPIC.md`、`.eureka-research-swarm/**`，严禁写代码/实验/图表/交付/评审区与自批治理门（`FORBIDDEN_WORKER_GOVERNANCE_APPROVAL`）。
4. **动态防抢活租约（Dynamic Swarm-Lease Guard）**：派单激活 `clusterLeaseActive`，Claude / Codex 薄壳在保持 `PreToolUse[0]` 写守卫不变的前提下新增 `PreToolUse[1]` `matcher: "Bash"` → `pre-tool-bash.mjs`（`timeout: 10`），物理阻止前台等待期间偷写 `work/**` 或跑实验；用户明确要求前台直改时 `swarm({ action: "handover" })` 释放租约。Antigravity 原生 `/swarm` 下顶层会话直接兼任主控并同样严守零亲手写码。

---

## 2. Two-Layer Scientist Wisdom Hub & `@res-curator` Engine（双层科学家认知进化架构）

### 2.1 为什么必须采用「有界方法论算子 + 无界四级知识金字塔」双层架构？
单层扁平经验库在跨项目演化中必然撞上两堵墙：要么塞满“在某数据集调某超参涨 0.8%”的局部细节污染后续无关课题的提示词；要么全是空洞抽象口号丢失真刀真枪踩出来的避坑红线。`v2.2.0` 通过物理分层的 `~/.eureka-research-swarm/wisdom/`（支持 `EUREKA_WISDOM_DIR` 覆盖，由 `wisdom.lock` 保证并发原子性，且**绝不写入 `install-receipt.json` `ownedPaths`**，普通卸载与升级永久保留）彻底解耦：

1. **第一层 `01-methodology/`（有界精选 · `6` 大思考轴 × 每轴 `<=6` 条 = 总上限 `<=36` 条纯大白话思考招式）**：
   - 开箱预置 `18` 条直白中文招式（`M-01..M-18`，分布在 `01-see-big-from-small.md`、`02-cross-domain-transfer.md`、`03-fierce-self-falsification.md`、`04-break-deadlocks.md`、`05-simplify-and-find-limits.md`、`06-research-taste-and-alignment.md`），每条填满 **6 个大白话槽位**（`触发时机`、`核心怎么想`、`逼自己先答的尖锐问题`、`10分钟验真小实验`、`什么时候别硬套`、`实战管用计分牌 netScore`）；
   - **反业务污染硬门禁（`TASK_SPECIFIC_DEMOTE_TO_KB`）**：凡出现具体数据集（如 CIFAR/GSM8K/SWE-bench）、特定框架版本号或代码路径，一律拒绝写入第一层，强制降级归入第二层；单轴满 6 条时必须淘汰更低分旧条，否则拒绝（`AXIS_CAPACITY_EXCEEDED`）。
2. **第二层 `02-knowledge-base/`（无上限四级摘要金字塔 · 卡片盒双向回链 · 三分类死路标签）**：
   - **四级渐进式披露**：`MANIFEST.md`（`<=60` 行全局代数与高分榜）-> `<cs-domain>/_domain-map.md`（`<=30` 行领域地图）-> `<topic-family-slug>/_overview.md`（`<=20` 行一页课题全景，同课题族通过词元/别名相似度自动归并）-> `foundations.md` / `verified-insights.md` / `pitfalls-and-dead-ends.md` 及 `role-tactics/<role>.md` 中的 `7~10` 行 `KB-xxxx` 卡片；
   - **生效前提锁、跨界同构检索与三分类死路**：每张 `KB-xxxx` 必填 `validWhen` 与 `invalidWhen`（缺失拦 `MISSING_PRECONDITION_LOCK`）和去黑话关系签名 `relationalSignature`（`诱因 -> 瓶颈症状 -> 破局动作`，支撑 `<5ms` `retro query --transfer` 跨学科借招），以及卡片盒 `links`（`relatedCards`、`isomorphicCards` 自动维护双向回链）；所有 `pitfalls-and-dead-ends` 卡片强制标注 `THEORETICAL_DEAD_END`（`[原理死路]`）、`DATA_OR_EVAL_TRAP`（`[数据/评测陷阱]`）或 `ENV_OR_CONFIG_PITFALL`（`[环境/配置暗坑]`）（缺失拦 `MISSING_PITFALL_TAXONOMY`）；
   - **防膨胀去重与证伪退役**：同课题同类别相似度 `>=0.62` 拒走 `ADD`（`DUPLICATE_KB_ENTRY_MUST_MERGE`），强制走 `UPDATE` 合并浓缩；被新实验推翻的旧卡走 `DELETE/SUPERSEDE` 移入 `deprecated.jsonl`（防止跨机器 `retro import` 时僵尸旧卡复活），并自动清理个人路径与密钥。

### 2.2 双时间戳 `180` 天防过时机制、`@res-curator` 双模治理与跨机器同步
1. **`createdAt` + `updatedAt` 与 `180` 天陈旧警示**：每张卡片携带创建与最后更新日期。当 `ageDays > 180`（默认 `freshnessDays: 180`）时，`retro query` 与 CLI Worker 自动注入（`<=42` 行）自动置顶 **`[⏳ 陈旧待复验]`** 警示横幅，要求 `@res-librarian` / `@res-methodologist` 先查近半年文献或做 5 分钟小实验核实，确认未过时后调 `retro vote --id <ID> --vote renew` 刷新 `updatedAt`。
2. **`manual` vs `auto` 双模经验蒸馏与防同回合自批**：
   - `project-init` 在 `interactive` 档默认绑定 `retroMode: "manual"`，`autonomous` 档默认绑定 `retroMode: "auto"`（亦可随时点名拉起 `@res-curator` 总结经验）；
   - **`manual` 模式**：`retro propose` 生成 `<=55` 行大白话 `work/plan/RETRO_REPORT.md`，挂起 `pendingRetroApproval`（`awaitingTurnYield: true`），`swarm_wait` `0ms` 返回 `retroApprovalRequired: true`；后台 Worker 调 `retro apply` 硬拒 `FORBIDDEN_WORKER_GOVERNANCE_APPROVAL`，主控未结束回合交还输入框前自调 `retro apply` 硬拒 `SELF_APPROVAL_SAME_TURN_BLOCKED`（同样拦截伪造 `Bash` 管道 `Stop`），须经真实宿主 `Stop` 钩子盖章后在下一回合执行 `retro apply --choice <A|B|C>`（`A` 全收 / `B` 按 `--only-ids` 选收 / `C` 跳过）；
   - **`auto` 模式**：自动先将当前认知库完整备份至 `snapshots/gen-XXX/`，再原子写入更新；任何时候均可运行 `retro rollback [--to-gen gen-XXX]` 1 秒回退，通过 `retro export` / `retro import` 跨机器无损合并同步，或用 `retro promote --id M-xx --to-plugin` 将久经考验的方法论算子晋升回插件种子。

---

## 3. Single Source of Truth, Multi-CLI Reactor & `18 + 1` Role Stop Contracts

### 3.1 单一事实源、10 目标薄壳部署与无痕卸载（`host-adapters.mjs` / `install.mjs` / `uninstall.mjs`）
- Git 仓库仅维护 `plugin/` 单一事实源。`install.mjs` 同步 `<home>/.eureka-research-swarm/runtime/`、非破坏性初始化 `<home>/.eureka-research-swarm/wisdom/`（不计入 `install-receipt.json` `ownedPaths`），并为 10 个目标生成保持 `skills/` 与 `hooks/` 同级并列的薄壳（`--doctor` 自动校验 `wisdom-hub-ready` 与 `gemini-settings-isolation`）。
- `uninstall.mjs` 凭 `install-receipt.json` 精确剥离受管配置与运行时，**默认永久保留 `<home>/.eureka-research-swarm/wisdom/`**，仅当用户显式传入 `--purge-wisdom` 时才将其移除。

### 3.2 `18 + 1` 角色 `Stop` 门禁与防幻觉校验矩阵

| 技能标识 | Roster 角色名 | 必填状态码正则 | 磁盘防幻觉、净室与纯净度校验 |
| :--- | :--- | :--- | :--- |
| `controller` | `res-controller` | `CONTROLLER_STATUS: (DISPATCHED\|AWAITING_USER\|MILESTONE_READY\|COMPLETED\|ESCALATED)` | 仅写 `PORTFOLIO.md` / `plan/**` / `TOPIC.md` / `.eureka-research-swarm/**`；`AWAITING_USER` 验对应里程碑文件；`COMPLETED` 验 `paper-kit/` 非空且有 `PASS` 评审 |
| `lead` / `librarian` | `res-lead` / `res-librarian` | `(?:LEAD\|PLAN)_STATUS: (KICKOFF_READY\|AWAITING_USER_DECISION\|READY\|CONCLUDE\|NEEDS_INPUT)` ｜ `LIT_STATUS: (READY\|BLOCKED)` | `KICKOFF_READY` 验 `PORTFOLIO.md`；`AWAITING_USER_DECISION` 强验 `DECISION_BRIEF.md <=35L` + `doc check`；`READY` 验 `ownership.json` + `plan/` ｜ `literature/` 非空 |
| `methodologist` | `res-methodologist` | `METHOD_STATUS: (READY\|BLOCKED)` | `work/plan/` 协议或 `rXX-matrix.json` 非空 |
| `specialist` | `res-specialist` (`-1..k`) | `(?:EXPERIMENT\|DELIVERABLE)_STATUS: (READY_FOR_REVIEW\|READY_FOR_AUDIT\|REVISED\|BLOCKED)` | `work/experiments/`（或 `Lite` 下 `deliverables/`）非空、紧凑文本合规、`doc check` |
| `illustrator` | `res-illustrator` | `HERO_VISUAL_STATUS: (READY_FOR_CRITIQUE\|REVISED\|BLOCKED)` | 结题专属（`HERO_OVERVIEW_RESERVED_FOR_FINALIZATION` + `image-config` 门禁）独占 `work/overview/**`；非 `BLOCKED` 强验 `overview-blueprint.json`、`style-dna.json`、6 层 `.svg`、`.drawio`、`.pdf`、`.png`、`*_gray.png`、`overview-manifest.json` 齐备且 `hero-viz-check --strict` 零错误 |
| `visualizer` | `res-visualizer` | `VISUAL_STATUS: (READY_FOR_CRITIQUE\|REVISED\|BLOCKED)` | 三环独占 `work/figures/**`；非 `BLOCKED` 强验 `figure-contract.json`、`figure-manifest.json`、`.pdf/.svg`、`.png`、`*_gray.png` 齐备且 `viz-check --strict` 零错误 |
| `art-critic` | `res-art-critic` | `ART_VERDICT: (PASS\|REVISE_LAYOUT\|REVISE_PALETTE\|REVISE_TYPOGRAPHY)` | 三环 `readonly: true` 双向锁死仅写 `work/visual-reviews/**`（防伪造 `ART_VERDICT:`）；强验本回合新落盘 `<=25` 行盲审单、双检 `*_gray.png` 与 `Rule #1..#12` 引用 |
| `synthesizer` | `res-synthesizer` | `(?:SYNTHESIS\|DELIVERABLE)_STATUS: (READY_FOR_REVIEW\|READY_FOR_AUDIT\|REVISED\|BLOCKED)` | `paper-kit/` 齐备非空、合入盲审通过 `overview/` 与 `figures/` 配图、零黑话、禁独立 Intro/Related Work、含三要素 |
| `reviewer` | `res-reviewer` | `(?:RES_REVIEW_)?VERDICT: (PASS\|REVISE\|NEEDS_MORE_EVIDENCE\|REWORK_IMPL\|DOWNGRADE_CLAIM)` | 三环双向锁死仅写 `work/reviews/` 且评审报告非空（终审含 Figure 1 计算图同构与图文表码 1:1 对账） |
| `evolver` | `res-evolver` | `(?:RES_)?EVOLVE_DECISION: (KEEP\|MODIFY\|BRANCH\|PRUNE\|CONCLUDE)` | `ledger.jsonl` 或 `plan/evolution/` 非空；已封存轮零残留 `b*/` 与重型 `artifacts/`；过 `doc check` |
| `curator` | `res-curator` | `CURATOR_STATUS: (PROPOSED\|APPLIED\|SKIPPED)` | 三环锁死仅写 `work/plan/**` 与 `.eureka-research-swarm/**`；`PROPOSED` 强验 `RETRO_REPORT.md <=55L` 零黑话；`APPLIED/SKIPPED` 验 `RETRO_REPORT.md` 或 `retro-history.jsonl` |
| `scheduler` | `res-scheduler` | `SCHEDULE_STATUS: (APPROVED\|QUEUED\|CACHE_HIT\|BUDGET_EXHAUSTED\|CLEANUP_DONE\|BLOCKED)` | `CLEANUP_DONE` 强验 `cleanup-report.md` 与 `resource-state.json` 非空；其余验 `budget.json` |
| `arch` / `dev` / `integrator` | `fw-{architect,developer,integrator}` | `ARCH_STATUS: READY` / `DEV_STATUS: READY_FOR_INTEGRATION` / `INTEGRATION_STATUS: PIPELINE_READY` | `work/plan/framework/` 或 `work/framework/` 对应源码/流水线非空 |
| `reproducer` / `foundry` | `fw-reproducer` / `role-foundry` | `REPRO_VERDICT: (REPRODUCIBLE\|NON_REPRODUCIBLE)` ｜ `FOUNDRY_STATUS: (FORGED\|REUSED_EXISTING\|BLOCKED)` | 三环双向锁死 `work/repro-reports/` 非空 ｜ `ownership.json` + `custom-skills/` 非空 |

---

## 4. Zero-Dependency CLI & Installer Tooling Reference（控制面与安装工具总览）

1. **全平台安装与薄壳引擎**：`install.mjs`（`--home / --workspace / --target / --dry-run / --skip-tests / --doctor / --json`）、`uninstall.mjs`（`--purge-wisdom` 可选，默认保留 `wisdom/`）、`scripts/host-adapters.mjs`、`scripts/validate-plugin.mjs`（18 个岗位 `SKILL.md` 严控 `64..84` 行，总控 `SKILL.md` `96..116` 行，`AGENTS.md < 1024` bytes，`54` 个 `hooks/*.mjs` 零循环单向分层与 18 角色 SSOT 同源校验）。
2. **可移植看板、顶刊图表门禁、双层认知引擎与三环守卫**：`plugin/hooks/swarm-mcp-server.mjs`、`lib-figure-lint.mjs`（`viz-check --strict` 9 类违规拦截）、`lib-retro-curator.mjs`、`lib-decision-gate.mjs`、`lib-hook-adapter.mjs`、`lib-worktree-guard.mjs`、`lib-swarm-scope.mjs`、`pre-tool-write.mjs`、`pre-tool-bash.mjs`（Claude/Codex `Bash` 租约守卫）、`stop-gate.mjs`。
3. **科研账本、认知蒸馏、资源管家、顶刊双引擎绘图与角色铸造**：`research-ledger-cli.mjs`（含 `viz-check`、`retro`、`decision` 与 `lib-evolution-core.mjs`）、`resource-steward-cli.mjs`、`forge-agent-cli.mjs`、`eureka_viz.py` + `styles/eureka-nature.mplstyle`、`plot_evolution.py`。

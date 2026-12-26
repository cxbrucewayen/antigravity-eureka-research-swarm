# 四象限清爽目录、结题全览图与顶刊配图三沙箱、双模决策门、双层科学家认知库与轮末净室裁剪手册（Project Layout, Memory & Two-Layer Wisdom · v3.1）

本手册定义 Eureka Research Swarm `v3.1.0` 的**四象限零膨胀目录契约（含 `work/overview/**`、`work/figures/**` 与 `work/visual-reviews/**` 三向零信任隔离区，以及 `~/.eureka-research-swarm/image-provider.json` `0600` 无密钥污染存储）**、**跨会话双层科学家认知库（`~/.eureka-research-swarm/wisdom/`）**、**Phase 0 开题确认硬门禁（`kickoff`）**、**双模交互档位与 7 类计划外变更硬件决策门（`lib-decision-gate.mjs`）**、**`@res-curator` 双模经验蒸馏与 180 天鲜活度复验机制**、**轮末 `prune-round` 净室物理裁剪**及零依赖控制面 `research-ledger-cli.mjs`（含 `viz-check`、`hero-viz-check` 与 `image-config`）。
*（路径约定：`<plugin-root>` 取自当前所加载 `SKILL.md` 绝对路径向上两级目录，切勿在终端命令中使用未注入的 `PLUGIN_ROOT` 环境变量。）*

---

## 一、项目四象限极简目录树与跨项目双层认知中枢（0 新增顶层项目目录）

`v2.3.0` 坚守项目内顶层四象限 **0 新增目录**：《开题调研与 Swarm 作战简报》复用 `work/PORTFOLIO.md`（`<=80` 行），一页计划外决策卡寄宿在 `work/plan/DECISION_BRIEF.md`（`<=35` 行），一页经验蒸馏审核报告寄宿在 `work/plan/RETRO_REPORT.md`（`<=55` 行）；跨项目长寿经验统一沉淀在用户主目录 `~/.eureka-research-swarm/wisdom/`（**独立于 `install-receipt.json`，插件升级或普通 `uninstall.mjs` 永久保留，仅传 `--purge-wisdom` 才清除**）：

```text
<workspace>/                                # 【单项目工作区：每轮 P3 封板自动裁剪，仅留几 MB 轻量源码与纯文本记录】
├── PROJECT_STRUCTURE.md                    # [开局自动生成 <=55行] 目录导航图（mount 模式下移入 work/ 防污染原仓）
├── .gitignore                              # [greenfield 自动生成] 忽略原始大数据、模型权重、大缓存与临时沙箱
├── .eureka-research-swarm/                 # 【象限 1：AI 隐身控制与毫秒级双池记忆区】
│   ├── project.json                        # kickoffRequired / kickoffApproved / interactionMode ("interactive"|"autonomous") /
│   │                                       #   retroMode ("manual"|"auto"|"off") / pendingUserDecision / pendingRetroApproval
│   ├── ownership.json / resource-state.json / budget.json / ledger.jsonl / cache-index.json
│   ├── board/ & worktrees/ & custom-skills/
│   └── memory/
│       ├── portfolio.json & decisions.jsonl & retro-harvest.json & retro-proposal.json & retro-history.jsonl
│       └── topics/<T>/{baselines.json, blackboard.json, challenges.jsonl, rounds.jsonl, candidates.jsonl, donors/, experience-board.md, events.jsonl}
└── work/                                   # 【象限 2~4：人类可见科研工作区 —— 一尘不染！】
    ├── PORTFOLIO.md                        # [人读 <=80行] Phase 0《开题调研与 Swarm 作战简报》（含活路线声明）
    ├── data/ & literature/ & framework/ & baselines/   # 【象限 2：R0 锁死后整树只读；diagnostics/ 含 Q2 去捷径与 M1 替换探针】
    ├── plan/                                           # 【思考卡片、计划外决策卡与经验蒸馏报告寄宿区 —— 0 新增顶层目录】
    │   ├── DECISION_BRIEF.md                           # [人读 <=35行，零黑话] 计划外变更 4 段大白话决策卡
    │   ├── RETRO_REPORT.md                             # [人读 <=55行，零黑话] @res-curator 双层经验蒸馏提案报告（A/B/C 审核）
    │   ├── problem-sheet.md & method-protocol.md & paradigm-escape-G<N>.md & claim-matrix.md & evolution/ & schedule/cleanup-report.md
    ├── topics/<T>/{TOPIC.md, rounds/round-01..XX.md, methods/r01..rXX/}  # 每题 <=4 轮 search + 按需 evidence；仅留胜出源码，淘汰 b*/ 已删净
    ├── experiments/<T>/r01..rXX/{raw/{metrics,branches-summary}.json, figures/} # artifacts/** 每轮结束即物理清空
    ├── overview/<T>/{blueprint,assets,preview,export}/ # @res-illustrator 结题专属写沙箱（overview-blueprint.json, style-dna.json, 6层 .svg/.drawio/.pdf/.png/*_gray.png, overview-manifest.json）
    ├── theory/<T>/                                     # @res-theorist 三时机（结题/写论文/用户指定）专属写沙箱（THEORY_ANALYSIS.md <=90L, theory-manifest.json, verify_theory.py, verification-report.json）
    ├── figures/<T>/{contracts,src,preview,export}/     # @res-visualizer 独占写沙箱（figure-contract.json, Draw.io/Python 源, PDF/SVG/PNG/*_gray.png, figure-manifest.json）
    ├── reviews/ & visual-reviews/ & repro-reports/ & extensions/ # 四大互不相交双向零信任硬隔离区（visual-reviews/ <=25L 归 @res-art-critic 唯读盲审独占）
    └── deliverables/paper-kit/                         # [终局四大件] code/ + results/ + [可选] method_and_experiments_draft.md + MANIFEST & refs.bib
```

### 跨会话双层科学家认知中枢（`~/.eureka-research-swarm/wisdom/`）与双时间戳鲜活契约

```text
~/.eureka-research-swarm/wisdom/            # [跨项目持久化；支持 EUREKA_WISDOM_DIR 沙箱覆盖；wisdom.lock 并发互斥]
├── MANIFEST.md                             # [第 1 级全景 <=60行] 当前代数 gen-XXX、更新时间、第一层 6 轴高分榜、第二层 6 域课题树
├── index.json                              # <5ms 内存缓存检索索引（freshnessDays: 180、倒排词典、同构关系签名索引、课题别名表）
├── utility-ledger.jsonl & deprecated.jsonl # 实战计分牌（UPVOTE/DOWNVOTE/RENEW）与退役废止墓碑库（防 import 时僵尸旧卡复活）
├── snapshots/gen-001..N/                   # 每次入库前的原子快照，支持 1 秒级 retro rollback 无损回滚
├── 01-methodology/                         # 【第一层：有界精选通用科研思考招式（6 轴固定文件，每轴 <=6 条、总计 <=36 条，100% 大白话）】
│   ├── 01-see-big-from-small.md            # 以小见大（开箱预置 M-01..M-03：微测试抓主矛盾、撬最惨 5% 错例、1%->5% 两级放大验真）
│   ├── 02-cross-domain-transfer.md         # 跨界借招（M-04..M-06：去黑话抽关系骨架、借非相邻学科成熟老招、核查 3 个水土不服点）
│   ├── 03-fierce-self-falsification.md     # 狠心证伪（M-07..M-09：拉最平庸解释同台打擂、跑预测相反的找茬实验、基线未调通禁吹负结果）
│   ├── 04-break-deadlocks.md               # 死局换维（M-10..M-12：连卡两轮反试隐含死规矩、正面不动改数据/残差/不变量、异常毛刺做分流开关）
│   ├── 05-simplify-and-find-limits.md      # 跑赢做减法（M-13..M-15：赢后逐个拆零件瘦身、主动加噪砍预算逼出失效线、确定性算式替黑盒）
│   └── 06-research-taste-and-alignment.md  # 品味与对齐（M-16..M-18：烧算力前三角互怼、换壳包装立止损、用户历次拍板偏好最高权重）
└── 02-knowledge-base/                      # 【第二层：无上限四级摘要金字塔 + 卡片盒双向链接 + 三分类死路标签】
    ├── {ai-ml,systems-net,se-pl,sec-privacy,theory-algo,hci-empirical}/
    │   ├── _domain-map.md                  # [第 2 级 <=30行] 该领域已积累课题族地图
    │   └── <topic-family-slug>/            # 自动按别名/词元相似度归并同类课题，越跑越厚实
    │       ├── _overview.md                # [第 3 级 <=20行] 创建/更新时间、核心问题门道、已验证真招速览、头号避坑警示
    │       └── {foundations,verified-insights,pitfalls-and-dead-ends}.md  # [第 4 级] 7~10 行 KB-xxxx 卡片
    └── role-tactics/<role>.md              # 各角色专属实战技巧卡
```

- **双时间戳与 `180` 天陈旧防过时机制（`createdAt` + `updatedAt`）**：每条 `M-xx` 与 `KB-xxxx` 均记录首次创建时间 `createdAt` 与最后验证/合并时间 `updatedAt`。当 `nowDate - updatedAt > 180` 天时，`retro query` 与 Worker 自动认知注入（`<=42` 行）自动冠以醒目警示 **`[⏳ 陈旧待复验：上次更新于 YYYY-MM-DD（距今 N 天），请先查最新文献或花 5 分钟小实验核实是否已过时，切勿盲信]`**；复验仍成立调 `retro vote --id <ID> --vote renew`（或 `up`）刷新 `updatedAt` 续期，已过时则由 `@res-curator` 走 `DELETE/SUPERSEDE` 移入 `deprecated.jsonl`。
- **入库硬校验四道锁**：① 第一层出现具体数据集/基准/库版本号/路径立即拒入（`TASK_SPECIFIC_DEMOTE_TO_KB`），满 6 条未淘汰低分卡拒入（`AXIS_CAPACITY_EXCEEDED`）；② 第二层全卡片必填**生效前提锁 `validWhen` 与 `invalidWhen`**（缺失拦 `MISSING_PRECONDITION_LOCK`）及 `relationalSignature`（`诱因 -> 瓶颈症状 -> 破局动作`）；③ `pitfalls-and-dead-ends` 必填三分类死路标签 `THEORETICAL_DEAD_END`（`[原理死路]`）| `DATA_OR_EVAL_TRAP`（`[数据/评测陷阱]`）| `ENV_OR_CONFIG_PITFALL`（`[环境/配置暗坑]`）（缺失拦 `MISSING_PITFALL_TAXONOMY`）；④ 同课题同类别相似度 `>=0.62` 的重复卡拒走 `ADD`（`DUPLICATE_KB_ENTRY_MUST_MERGE`），强制走 `UPDATE` 合并浓缩；卡片盒 `links`（`relatedCards`、`isomorphicCards`）自动维护双向回链。

---

## 二、开题硬门禁、双模计划外变更决策门、`@res-curator` 双模审核门与防同回合自批

1. **Phase 0 开题确认硬门禁（`kickoff`）与双模自动默认绑定**：
   - `project-init` 默认传 `--require-kickoff --interaction-mode interactive`（未传 `--retro-mode` 时自动绑定：`interactive -> manual`，`autonomous -> auto`；传 `--retro-mode off` 可关闭经验蒸馏）。未 `kickoff approve` 前硬拦实验/代码区写入与重算力分配（`KICKOFF_APPROVAL_REQUIRED`）。
2. **8 类计划外变更硬件决策门（`DECISION_BRIEF.md <=35` 行）与 `@res-curator` 经验审核门（`RETRO_REPORT.md <=55` 行）**：
   - **8 类计划外变更触发器**：① `TACTICAL_PIVOT`、② `TOPIC_SWITCH`、③ `PARADIGM_ESCAPE`（连续 3 个 `Ti` 同底座见顶触发双引擎破框，默认推荐 `C` 顶刊异构新架构 + 从 0 重构同轮实证 PK）、④ `STRATEGIC_REFRAME`（双档均必停！）、⑤ `NOVELTY_COLLISION`、⑥ `PROTOCOL_CHANGE` / `BASELINE_SUBSTITUTION`、⑦ `UNPLANNED_ROLE_FORGE`、⑧ `BUDGET_ESCALATION` / `STRIKE_ESCALATION`。`interactive` 档挂锁 `pendingUserDecision`（`USER_DECISION_REQUIRED`），`swarm_wait` `0ms` 返回 `userDecisionRequired: true` 并冻结后台 CLI 子进程零空耗。
   - **`@res-curator` 双模审核门**：在 `manual` 档（或用户主动要求“总结本次科研经验”）下，`retro propose` 写入 `<=55` 行大白话 `work/plan/RETRO_REPORT.md` 并置 `pendingRetroApproval`（`awaitingTurnYield: true`），`swarm_wait` `0ms` 返回 `retroApprovalRequired: true`；在 `auto` 档下，`@res-curator` 直接运行 `retro apply --auto` 先备份 `snapshots/gen-XXX` 再原子入库（注：`manual` 档下严禁传 `--auto` 绕锁，硬拦 `MANUAL_RETRO_APPROVAL_REQUIRED`）。
   - **三环防越权与防同回合自批（Turn-Yield Anti-Self-Approval）**：任何后台 Worker 越权调 `decision approve`、`decision policy`、`kickoff approve` 或 `retro apply` 一律硬拒 **`FORBIDDEN_WORKER_GOVERNANCE_APPROVAL`**；主控在同一回合未停表交还输入框前若企图自调 `decision approve` 或 `manual` `retro apply` 一律硬拒 **`SELF_APPROVAL_SAME_TURN_BLOCKED`**（伪造 `Bash` 管道跑 `stop-gate.mjs` 亦被会话与进程树双重识破拦截），必须向用户展示 `A / B / C` 选项并结束当前回合（由真实宿主 `Stop` 钩子翻转 `awaitingTurnYield = false`）后，下一回合凭用户回复执行解锁！
3. **防虚报涨分与每轮封板净室双清（`prune-round`）**：`memory record-round --beat-sota true` 检出失衡涨分硬拒 `UNFAIR_GAIN_REJECTED`；封板前物理删净淘汰分支 `methods/rXX/b*/` 并清空 `experiments/<T>/rXX/artifacts/**` 全部大权重/大缓存。

---

## 三、`research-ledger-cli.mjs` 全量命令速查表（v3.0）

```bash
# 1) 开局建项（默认 interactive -> retro-mode manual）、开题放行、双模计划外变更决策门、净室巡检、顶刊图表门禁与文档纯净度门禁
node "<plugin-root>/hooks/research-ledger-cli.mjs" project-init \
  --mode <auto|greenfield|mount|fast-track> --domain <cs-domain> --preset <lite|standard|full> \
  [--max-opt-rounds-per-topic 4] [--paradigm-stagnation-topics 3] [--incubation-topics-per-gen 3] [--paradigm-family "<slug>"] \
  --topic "T1" --title "<标题>" --require-kickoff --interaction-mode <interactive|autonomous> [--retro-mode <manual|auto|off>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" kickoff <status|approve> --cwd <dir> [--note "<user tweaks>"] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" decision <status|request|approve|policy> --cwd <dir> [...] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" brainstorm record --cwd <dir> [--scope <topic|paradigm>] [...] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" ultra-probe record --cwd <dir> --topic "T1" [--probe-scope <micro|architecture>] [...] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" layout-check [--cwd <dir>] [--strict] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" viz-check [--cwd <dir>] [--topic "T1"] [--strict] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" hero-viz-check [--cwd <dir>] [--topic "T1"] [--strict] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" theory-check [--cwd <dir>] [--topic "T1"] [--authorize --trigger <finalization|paper-draft|user-requested>] [--strict] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" image-config <set|status|test|set-policy|clear> [--cwd <dir>] [--topic "T1"] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" doc check [--cwd <dir>] [--topic "T1"] [--deliverables] [--paper-kit] [--json]

# 2) P1 多分支提案（predictedMetrics: null）、1 波去重冻结矩阵、一线实证吹哨与主控独立四问裁决
node "<plugin-root>/hooks/research-ledger-cli.mjs" evolution propose --cwd <dir> --topic "T1" --round <1..XX> --branch <b1..bk> \
  --operator <local_mutation|compatible_crossover|simplify_replace|novel_exploration|paradigm_rebuild> --modality <code-plugin|data-pipeline|config-override|source-patch|standalone-arch> \
  [--site "<位点>"] [--paradigm-family "<slug>"] [--escape-engine <top_venue_paradigm|zero_base_design>] [--parent <R0|rXX>] [--data-parent <R0|rXX>] [--donors "d1"] [--layer <L1|L2|L3|L4>] --hypothesis "<原因假设>" [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" evolution freeze-matrix --cwd <dir> --topic "T1" --round <1..XX> [--mode <search|evidence|correction>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" evolution challenge --cwd <dir> --topic "T1" [--round <r>] --role <res-specialist|fw-integrator|res-evolver|res-reviewer> \
  --kind <BOTTLENECK_MISMATCH|CEILING_LOCKED|FRAMEWORK_LOCAL_OPTIMUM|EVAL_FLAW|SERENDIPITY> --claim "<text>" --evidence-refs "<work/rel>" --sanity-checked true --proposed-action "<text>" [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" evolution audit-challenge --cwd <dir> --topic "T1" --challenge-id <CH-xxx> \
  --verdict <REJECT_SLOPPY_TRY|APPROVE_TACTICAL_PIVOT|EARLY_STOP_SWITCH_TOPIC|APPROVE_PARADIGM_ESCAPE|ESCALATE_STRATEGIC_REFRAME> \
  --q1-impl-clean <true|false> --q2-fairness-checked <true|false> --q3-sunk-cost-checked <true|false> [--reviewer-ref "work/reviews/<f>.md"] --rationale "<依据>" [--json]

# 3) R0 基线锁死、五通道查重、单轮防虚报入账（自动 prune-round）、历史复盘、血缘导出与结题
node "<plugin-root>/hooks/research-ledger-cli.mjs" memory lock-baselines --cwd <dir> --topic "T1" --canonical-test-count <int> --canonical-test-ids-sha256 "<hex>" [--substituted <true|false>] --baselines '<json>' [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" memory check-novelty --cwd <dir> --topic "T1" --stage <init|method|final> --file "work/literature/novelty-T1.md" --status <CLEAR|OVERLAP_ADDED_BASELINE|COLLISION_SWITCH> [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" memory record-round --cwd <dir> --topic "T1" --round <1..10> --parent <R0|rXX> --site "<位点>" --modality <...> --kind <...> --beat-sota <true|false> --metrics '<json>' --summary "<结论>" [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" memory <query|replay|export-lineage|conclude-topic> --cwd <dir> [--topic "T1"] [--json]

# 4) 双层科学家认知库与 @res-curator 经验蒸馏命令族（retro：<5ms 检索、对比信号采集、双模提案入库、体检续期、快照回滚与跨机迁移）
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro <init|status|tree> [--cwd <dir>] [--home <dir>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro query [--domain <cs-domain>] [--topic-family <slug>] --query "<关键词或瓶颈症状>" [--phase <P0|P1|P2|P3>] [--role <role>] [--transfer] [--limit 5] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro harvest --cwd <dir> [--topic "T1"] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro <validate|propose> --cwd <dir> --file "work/plan/retro-proposal-draft.json" [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro apply --cwd <dir> [--choice <A|B|C> [--only-ids "M-19,KB-0001"] [--note "<意见>"] | --auto] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro vote --id <M-xx|KB-xxxx> --vote <up|down|renew> [--topic "T1"] [--note "<复验结果>"] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro policy --cwd <dir> --mode <manual|auto|off> [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro rollback [--to-gen <gen-XXX>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro export --out <bundle.json> [--domain <cs-domain>] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro import --in <bundle.json> [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" retro promote --id <M-xx> --to-plugin [--json]
```

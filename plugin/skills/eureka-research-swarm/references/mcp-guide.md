# 跨宿主看板 MCP、启动极速查更与一键自升级续跑、多端原生决策交互、CS 全领域 MCP Server 与控制面 CLI 指南（MCP & Tooling Guide · v2.7）

> **全局命名空间与宿主隔离硬约束**：
> 1. **Antigravity 原生插件严禁挂载便携看板 MCP**：Google Antigravity 2.0 内置原生 `/swarm`（`swarm` / `post_message` / `read_board` / `swarm_wait`），因此 `plugin/mcp_config.json` **严禁注册 `eureka-research-swarm-board`** 以免同名工具冲突；所有非 Antigravity 宿主（Claude Code、OpenAI Codex CLI、Gemini CLI、Cursor、VS Code Copilot `"servers"`、Windsurf、OpenCode `"mcp"`、Roo Code）均由 `node install.mjs` 自动注册 `eureka-research-swarm-board`（启动命令 `node "<hooksDir>/swarm-mcp-server.mjs" --mcp`）。
> 2. **全局域名前缀校验**：用户在复制 `plugin/mcp_config.example.json` 为 `plugin/mcp_config.json` 启用外部学术/工具链 MCP 时，**每一个 Server 键名必须保留 `eureka-research-swarm-` 前缀**（`npm run validate` 与 `forge-agent-cli.mjs` 强制校验）。

---

## v3.2 便携看板控制速查

- **并行执行，合并决策（v3.2.2-R1）**：同一决策的 `add` 传相同且唯一的 `roundId`，`dispatch/talk` 也可先指定。复用已有成员，由主控 `post_message({roundId:"review-2", text:"@res-reviewer …"})` 明确派发。Worker 自动继承，终态用 `roundStatus:done|ready|blocked|failed|cancelled` 或 `[done]/[blocked]/[failed]`，保留各自角色的交付契约。`[ask]` 只用于阻塞性求助。无轮次的对话保持事件驱动。
- CLI 主控直接读 `DecisionPacket`。原生子代理由宿主调用 `swarm_wait({as:"res-controller",since:上次游标})` 获取 `decisionPacket`，心跳按 `next_call` 续等；普通 `read_board` 仅查询原文。`roundDeadlineAt` 为可选绝对时间（含时区），到期仍缺席则 `incomplete`。用 `status.round` 看缺谁。每轮更换 ID；不能把协调中断、失败或超时当作肯定结论。
- 普通外部证据用 `inject`。仅需要强制候选评测流程时才用 [v3.2.1 候选协议](experiment.md) 注册候选，让归档程序直接上报 `experiment --receipt <path>`。只有 `SCORED` 回执会触发官方反馈门，`inject` 与文本帖子不改变候选状态。

- 控制走 `swarm({action:"pause"})`，无需排在 `talk` 后。已在开工前连接的前台 MCP、激活过的用户会话、或预绑定 CLI 可在后台忙时操作。单独终端先在空闲期设置随机 `EUREKA_SWARM_CONTROL_KEY`（至少 32 字符）并运行 `node "<hooksDir>/swarm-mcp-server.mjs" control-bind --cwd "<main-cwd>"`；之后从同一环境执行控制命令。密钥不要写进消息或参数。
- `pause` 中断 CLI 并保留未消费任务；`drain` 只允许在途交付；`stop` 中断并跳过当时已排队的 CLI 消息。仅 `resume` 重新放行，治理审批和收敛熔断仍有效。已激活的用户输入 Hook 支持整句“暂停”“恢复”“停止”。`swarm_wait` 返回 `control` 时停止串联等待。
- `control-status` 查询逐成员状态；宿主原生子代理需在宿主实际停止后，用 `swarm({action:"control-ack",name,turnId})` 确认。恢复后重新唤醒原生代理，从 `status` 获取新 `turnId` 随交付传回。Antigravity 原生看板由宿主控制。
- `swarm({action:"inject",message:"官方结果与证据路径"})` 或 `reprioritize` 仅投给主控，暂停期间只入队。精确补取 `read_board({seqs:[42]})`，按成员翻页 `read_board({target:"res-dev",since:42,limit:10})`。用返回的末条序号翻页而非全局 `head`。

## 一、内置便携看板 MCP + 10 大标准 `eureka-research-swarm-*` 领域 MCP 服务清单

| 标准 MCP 服务键名 | 启动方式与开源包 | 核心科研与协同能力（v2.7 关键应用场景） | 适用平台 / 方向 | 凭据要求 |
| :--- | :--- | :--- | :--- | :--- |
| `eureka-research-swarm-board` | `node "<hooksDir>/swarm-mcp-server.mjs" --mcp` | **内置零依赖跨平台 `/swarm` 看板、双治理门中断、双层认知自动注入、常驻 stdio MCP 热转发与并发调度引擎**：同名暴露 `swarm`（外环 `dispatch` / `talk` / `handover`）/ `post_message` / `read_board` / `swarm_wait`（`milestone_only: true` 仅在里程碑唤醒；挂锁时 **`0ms` 瞬时中断返回 `userDecisionRequired: true` / `DECISION_BRIEF.md` 或 `retroApprovalRequired: true` / `RETRO_REPORT.md`**，自动冻结后台 CLI 子进程零空耗，为各 CLI Worker 自动注入 `<=42` 行触发式双层认知摘要，解锁后自动 `--resume` 无损续跑；**v2.7 内置磁盘脚本 SHA-256 变更自检热转发**：会话中途执行一键自升级后，旧常驻 stdio MCP 自动将 `tools/call` 透明代理转发至新版脚本进程执行，免重启零旧逻辑残留） | Claude / Codex / Gemini / 全系列 IDE | 免密钥（纯本地） |
| `eureka-research-swarm-arxiv` | `uvx arxiv-mcp-server --storage-path .eureka-research-swarm/papers` | 拉取预印本**作者原始 LaTeX `.tex` 源码**（`1+2+1` 解剖表格/附录超参与定理公式，零 PDF 解析错位） | CS 全领域 | 免密钥 |
| `eureka-research-swarm-semantic-scholar` | `uvx semantic-scholar-mcp` | 2亿+ 文献元数据、**拉取开源 SOTA 正向施引图谱（Citing Papers）执行五通道去黑话查重第 5 通道过滤** | CS 全领域 | 可选 API Key |
| `eureka-research-swarm-openalex` | `npx -y @cyanheads/openalex-mcp-server` | 开放学术知识图谱、正向施引交叉补全、跨领域同构机制检索与论文撤稿核验 | CS 全领域 | 免密钥 |
| `eureka-research-swarm-dblp-crossref` | `npx -y @cyanheads/crossref-mcp-server` | CS 顶会顶刊（STOC/OSDI/SOSP/PLDI/NeurIPS/ICML/S&P/CHI 等）权威元数据与真实 DOI 防幻觉核验 | CS 全领域 | 免密钥 |
| `eureka-research-swarm-zotero` | `npx -y mcp-zotero` | 对接本地 Zotero 文献库，检索已有 PDF 批注、页码锚点与私有文献集合 | 起点 A/B 课题 | 本地 Zotero |
| `eureka-research-swarm-github` | `npx -y @modelcontextprotocol/server-github` | 筛选官方开源可跑 SOTA 仓库（核查 Commit、License、AE 脚本与 Issue），锁定 `UPSTREAM_LOCK.json` | 系统、SE/PL、AI/ML、安全 | `GITHUB_PERSONAL_ACCESS_TOKEN` |
| `eureka-research-swarm-lean-lsp` | `uvx lean-lsp-mcp` | 对接 Lean 4 编译器 LSP：实时读取证明目标与编译诊断，以零 `sorry` 作为 `theory` 贡献铁证 | 理论与算法、PL、安全 | 本地 `elan`/`lean` |
| `eureka-research-swarm-smt-solver` | `uvx mcp-solver` | 对接 Z3 SMT / SAT / MiniZinc：极值坏实例穷举、构造最小反例、核验 `Alive2`/符号语义等价（`#case-15`） | 理论、SE/PL、系统、安全 | 本地 Python/Z3 |
| `eureka-research-swarm-semgrep` | `uvx semgrep-mcp` | 静态 AST 扫描：辅助软件工程模式挖掘、安全审计及排查方法/数据管线偷读 `splits/test` | 安全与隐私、软件工程 | 本地 `semgrep` |
| `eureka-research-swarm-playwright` | `npx -y @playwright/mcp` | 无头浏览器可访问性树交互与高分渲染截图：用于 HCI/Web 原型评测与可视化报表核验 | 人机交互（HCI）、Web 系统 | 免密钥 |

---

## 二、`18 + 1` 角色 × MCP 与 v3.1 零依赖控制面 CLI 精确绑定矩阵

> **上下文精简与 `<plugin-root>` 路径原则**：按岗位职责精确选用工具；调用本插件脚本时，`<plugin-root>` 取自当前所加载 `SKILL.md` 绝对路径向上两级目录（切勿在终端命令中使用未注入的 `PLUGIN_ROOT` 环境变量）。

| 角色名称 | 推荐 `eureka-research-swarm-*` MCP | 本插件控制面 CLI（`<plugin-root>/hooks/`）与按需脚本 | 角色工具与清盘红线 |
| :--- | :--- | :--- | :--- |
| `coordinator` / `@user-liaison` | 非 Antigravity 下挂 `board` | Step 0 启动查更/一键升级 `self-update-cli.mjs <check\|upgrade\|snooze\|handoff-status>`；分流后经 `swarm({ action: "dispatch" \| "talk" \| "handover" })` 与 `@res-controller` 外环多轮对话、`swarm_wait({ milestone_only: true })` 挂起 | 派单后 `clusterLeaseActive` 租约期间禁亲手写 `work/**` 或跑实验（`Bash` 守卫硬拦） |
| `res-controller` | 非 Antigravity 下挂 `board` | `swarm-mcp-server.mjs add / post / read / wait`、`research-ledger-cli.mjs project-init / retro query / doc check / decision status` | 只编排质询不写代码；禁自调 `kickoff approve` / `decision approve` / `retro apply`；只向 `@user-liaison` 报里程碑 |
| `coordinator` / `@user-liaison`（治理审批） | 原生 `/swarm` 或 `board` | `research-ledger-cli.mjs project-init / kickoff / decision <status\|request\|approve\|policy> / retro <query\|apply\|policy\|rollback\|export\|import\|promote> / layout-check / memory / doc check`、`resource-steward-cli.mjs probe / cleanup-sweep`、`swarm-mcp-server.mjs` | 禁同回合自批 `decision approve` 或 `retro apply`；禁亲自跑长实验或代审签核 |
| `res-lead` | `openalex`、`semantic-scholar` | `research-ledger-cli.mjs memory <add-topic\|query\|conclude-topic>`、`retro <query\|vote>`、`evolution audit-challenge`、`decision <status\|request>`、`doc check` | 禁调 `decision approve`/`retro apply`；禁改源码、`raw/` 或交付物 |
| `res-librarian` | `arxiv`、`semantic-scholar`、`openalex`、`dblp-crossref`、`zotero`、`github` | `research-ledger-cli.mjs memory check-novelty`、`retro <query\|vote>`（用最新文献核验 `>180d` 陈旧卡）、内置联网检索工具 | 禁手搓闭源基线；引文必核真实 DOI/arXiv |
| `res-methodologist` | `arxiv`、`github`、`smt-solver` | `research-ledger-cli.mjs memory query <brief\|blacklist\|checklist>`、`retro query [--transfer]`、`evolution freeze-matrix` | 禁碰 `splits/test`；`search` 轮仅 1 波去重即冻结 |
| `res-specialist` | 按领域：`lean-lsp`、`smt-solver`、`semgrep`、`playwright`、`github` | `research-ledger-cli.mjs evolution <propose\|challenge> / smoke-gate / memory <lock-baselines\|query best> / layout-check / doc check`、`resource-steward-cli.mjs run-managed / release` | `P1` 禁抢跑编造预测分；禁删测试样本或覆写 `raw/` |
| `res-synthesizer` | `dblp-crossref`（`refs.bib` 复核） | `research-ledger-cli.mjs memory <query matrix\|query best\|export-lineage>`、`doc check --deliverables --paper-kit`、按需 `scripts/plot_evolution.py` | 禁写独立 Intro/Related Work；平时不乱画图 |
| `res-reviewer` | `arxiv`、`semantic-scholar`、`dblp-crossref`、`lean-lsp`（只读） | 只读核对图表与 `raw/`、`layout-check --strict`、`doc check --deliverables`、`evolution challenge` | 严禁任何写操作修改代码、实验记录或报告 |
| `res-evolver` | `semantic-scholar`（检索正交机制） | `research-ledger-cli.mjs memory <query\|record-round\|replay\|conclude-topic>`、`retro <query\|vote>`、`evolution challenge`、`doc check` | 单写者更新 `experience-board.md`；禁事后逐样本包络 |
| `res-curator` | 无需外部网络 MCP | `research-ledger-cli.mjs retro <status\|tree\|query\|harvest\|validate\|propose\|apply>`（`apply --auto` 仅限 `auto` 档）、`doc check` | `manual` 档严禁调 `retro apply`；全员大白话、零个人主目录路径与密钥 |
| `res-scheduler` | 无需外部网络 MCP | `resource-steward-cli.mjs probe / recommend-branches / allocate / release / prune-round / gc / cleanup-sweep`、`research-ledger-cli.mjs schedule-approve / slot-release / queue-status` | 严禁手敲裸 `rm -rf`；每轮清零淘汰分支与大结果文件 |
| `fw-architect` / `dev` / `integrator` | `github`、`semgrep` | `layout-check --strict`、原生单测工具（`node --test`、`pytest`、`cargo test`）、15 分钟 `--smoke` | `base_pipeline` 禁命 `*_v0`；`diagnostics/` 禁读 `splits/test` |
| `fw-reproducer` | `lean-lsp`、`smt-solver` | `research-ledger-cli.mjs memory query best`、Clean-Room 从封存源码独立盲跑脚本 | 失败如实报 `NON_REPRODUCIBLE`，严禁代修源码 |
| `res-illustrator` | 无需外部 MCP（可选本机 `0600` `/v1` 生图中转站） | `eureka_overview_composer.py init-blueprint / compile / matte-icon / probe`、`research-ledger-cli.mjs hero-viz-check --strict` | 仅 Phase 3 结题激活；独占 `work/overview/**`；零 `<foreignObject>`、零整图 `vtracer`、零明文 `apiKey` |
| `res-visualizer` | 无需外部 MCP | `eureka_viz.py export-diagram`、`research-ledger-cli.mjs viz-check --strict` | 独占 `work/figures/**`；禁 Type-3 字体、禁保留字 `mxCell id`、禁个人路径 |
| `res-art-critic` | 无需外部 MCP（多模态 `read_file`） | `research-ledger-cli.mjs viz-check / hero-viz-check --strict` | `readonly: true` 双向锁死仅写 `work/visual-reviews/**`（`<=25L` 双检 `*_gray.png`） |
| `role-foundry` | 无需外部 MCP | `forge-agent-cli.mjs check-reuse / forge / validate` | `--mcps` 必须全带 `eureka-research-swarm-` 前缀 |

---

## 三、全平台计划外变更与经验蒸馏审核原生交互协议（`userDecisionRequired` & `retroApprovalRequired`）

当 `swarm_wait` 在 `0ms` 内返回 `userDecisionRequired: true`（附 `work/plan/DECISION_BRIEF.md <=35L`）或 **`retroApprovalRequired: true`**（附 `@res-curator` 产出的 `work/plan/RETRO_REPORT.md <=55L`，后台 Reactor 同步冻结执行类子进程并激活 `SELF_APPROVAL_SAME_TURN_BLOCKED` 防自批锁）时（CLI/IDE 宿主下由 `@res-controller` 经外环回报、前台 `@user-liaison` 附参谋利弊分析后呈交），Coordinator / Liaison 按宿主执行原生交互并交还输入框；用户追问或打回经 `swarm({ action: "talk", message: "..." })` 多轮直达 `@res-controller`（`--resume` 续跑）：

| 宿主环境 | 总控（Coordinator）原生交互呈交方式（路线决策卡 & 经验入库提案通用） | 话筒交接认证（Turn-Yield）与拍板解锁续跑 |
| :--- | :--- | :--- |
| **Google Antigravity** | 展示 `DECISION_BRIEF.md`（4 段摘要）或 `RETRO_REPORT.md`（新增/合并/退役条目），调用原生 `ask_question` 选择器（`A / B / C`）后**立即结束本回合** | 根级 `hooks.json` `Stop` 钩子核验交接；下回合按用户回复调 `decision approve` 或 `retro apply --choice <A\|B\|C>` |
| **Claude Code CLI (`claude`)** | 展示摘要，优先调用原生方向键菜单 **`AskUserQuestion`**（`A / B / C` 及指定编号输入）后**立即结束本回合** | `hooks/hooks.json` `Stop` 钩子翻转 `awaitingTurnYield = false`；解锁后自动唤醒 `claude -p --resume <session_id>` |
| **OpenAI Codex CLI (`codex` / GPT)** | 若当前会话可用 `request_user_input` 则弹出原生单选框；否则打印 `<=35L` / `<=55L` `A / B / C` 终端卡片并**立即结束本回合交还提示符**（严禁同回合再调 `swarm_wait` 或自批！） | `~/.codex/hooks.json` `Stop` 钩子完成交接盖章；下一回合解锁后自动唤醒 `codex exec resume -- <thread_id>` |
| **Gemini CLI / Cursor / VS Code / Windsurf / OpenCode / Roo** | 输出清爽 `A / B / C` 决策/审核卡并立即结束回合等待用户输入（`watch` 直播面板同步高亮暂停状态） | `AfterAgent` / `stop` 钩子（或无钩子宿主下一回合交互）解锁后恢复执行 |

---

## 四、外部 MCP 或本地环境受限时的三级优雅降级守则（零伪造输出）

1. **Level 1 — 等价无损替代（自主降级并记入说明）**：未挂载看板 MCP 时自动降级调 `node "<plugin-root>/hooks/swarm-mcp-server.mjs" <subcommand>`；未装外部 CLI 的纯编辑器自动切内置 Subagent 模式；未挂载学术 MCP 时用联网检索核验 `arxiv.org / dblp.org / openreview.net / github.com`；无 `matplotlib` 时 `plot_evolution.py` 零依赖直出 `.svg`；无 NVIDIA GPU 时 `allocate` 自动降级 `CPU_ONLY_APPROVED`。
2. **Level 2 — 单机/单卡算力受限时的「保瓶颈等比缩尺」**：单 GPU 跑 `heavy-train` 时 `recommend-branches` 自动收为 `k=1` 避免串行拖慢 3 倍耗时，锁死核心物理比例同底座重跑全部开源 SOTA 公平对比，在「适用条件」透明声明规模边界。
3. **Level 3 — 核心证明编译器或专用硬件硬缺失（立即阻断，严禁心算脑补）**：缺 `lean`/`z3` 编译器、特定硬件（RDMA/TEE）或私有受限数据时，**绝对禁止用大模型心算冒充实机输出**，立即报 `*_STATUS: BLOCKED`（或 `MISSING_REQUIRED_HARDWARE`）并发帖 `@coordinator [escalate]`。

---

## 五、`v2.7.0` 启动极速双指纹查更、一键安全自升级与多宿主自动重启 / 免重打字续跑协议

1. **双指纹极速查更（`Commit SHA + Version` · 断网静默零阻塞）**：
   - `node install.mjs` 安装时在 `~/.eureka-research-swarm/install-receipt.json` 中烙印 `gitCommitSha`（40 位小写 `HEAD` SHA）与 `sourceRepoDir`。
   - 新会话首次唤醒 `eureka-research-swarm` 时，`pre-prompt-sticky.mjs` 调用 `lib-self-update.mjs` 比对本机 `gitCommitSha` 与远端 `origin/main`（`15` 分钟 `update-state.json` 缓存 `<1ms`；冷查 `1200ms` 硬超时，离线/超时自动静默放行并写 `3` 分钟退避缓存；本地开发分支超前远端时自动识别 `aheadOfRemote: true` 零误报；后台 15 个子 Agent 进程与普通非科研对话 `0ms` 永不触发）。
2. **一键无损自升级与脏开发目录保护**：
   - 用户选择 **A（推荐升级）** 时，前台参谋执行：`node "<plugin-root>/hooks/self-update-cli.mjs" upgrade --cwd "<project-cwd>" --handoff-prompt "<用户刚才的原话>" --json`（选 **C** 则执行 `self-update-cli.mjs snooze --commit "<sha>" --json`）。
   - 升级统一在独立源码目录 `~/.eureka-research-swarm-src` 拉取并执行 `node install.mjs --target all --skip-tests` 十端同步，**100% 无损保留** `~/.eureka-research-swarm/{wisdom,diagnostics,www}/` 与 `portal-host.json`，且若自定义开发目录含未提交改动（`DIRTY_DEV_REPO_PROTECTED`）严禁执行 `reset --hard`。
3. **跨宿主分级自动重启与零重打字无缝接棒**：
   - **Google Antigravity**：`self-update-cli.mjs` 直接调用本机回环 `ConversationService/CreateConversation` RPC，**全自动创建全新对话并投递原科研指令开跑**，旧对话输出 `[👉 点击跳转已升级的新对话](conversation://<new-id>)` 后安静收尾。
   - **终端自动重启启动器 `eureka <claude|codex|gemini>`（`~/.eureka-research-swarm/bin`）**：全局安装自动生成跨平台 `eureka` / `eureka.cmd` / `eureka.ps1` 启动器；升级写入经 `fs.lstatSync` 防软链校验的 `EUREKA_RESTART_SIGNAL_FILE` 后，启动器在同一终端**全自动重启全新 `claude` / `codex` / `gemini -i` 会话并自动喂入原任务续跑**（连续自动重启上限 `MAX_AUTO_RESTARTS = 3`）。
   - **裸敲 CLI 或 IDE 面板（Cursor / VS Code / Windsurf / OpenCode / Roo）双保险**：① 升级自动保存 `15` 分钟有效、防重放脱敏的 `pending-handoff` 交接单，新开对话首轮由 `pre-prompt-sticky.mjs` 自动认领并注入 `[eureka-research-swarm post-upgrade task handoff]` 免重打字直接开跑；② 即便不关当前对话直接继续，前台重读新版 `SKILL.md`，且 `swarm-mcp-server.mjs` 常驻 stdio MCP 自动检测磁盘 SHA-256 变更并热转发至新版脚本进程！

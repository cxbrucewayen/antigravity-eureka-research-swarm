# 两段式极简科研交付：`<=20/25/35/40/50/55/80` 行精炼简报模板、顶刊矢量配图清单与唯一赢家精简 `paper-kit/` 手册（Pure Report & Lean Paper-Kit Templates · v3.0）

本手册定义 Eureka Research Swarm `v3.0.0` 的**两段式极简科研与省 Token 交付协议（砍掉 65%～75% 无效文档与打包开销，100% 保留考卷守恒、防泄漏与公平基线严谨度）**：
1. **默认探索/迭代期极简两件套（`CONTROLLER_STATUS: MILESTONE_READY`，严禁调 `conclude-topic` 封死活跃课题！）**：除非用户显式要求*“正式结题 / 导出 `paper-kit` / 打包最终成果”*，否则跑完一个探索批次**必须保持当前课题 `<T>` 处于 `ACTIVE` 未封存状态（严禁在 `MILESTONE_READY` 调用 `memory conclude-topic` 只读锁死课题目录！）**，以便下一轮既可无缝在同课题续跑纵向方法自迭代（`r(X+1)`），也可按需横向切换正交备选课题 `T2`；本阶段**仅呈交**：① **`0-Token` 自动刷新的实时交互面板链接**（`.eureka-research-swarm/portal/index.html` 或在线 `portalUrl#topic=<T>`）；② 一页 **`<=50` 行 `work/topics/<T>/TOPIC.md` 进展卡**（核心指标、结论三要素、以及双维无偏「纵向方法自迭代 vs 横向课题拓展/收官」建议）。**探索期及早停淘汰课题严禁**：拉起 `@res-visualizer`/`@res-art-critic`（用户点名出图除外）、拉起 `@res-synthesizer` 拷贝 `paper-kit/code/`、写 `method_and_experiments_draft.md` 或手抄重复 `.md` 对照表、跑 `@fw-reproducer` 从零重训盲测或中途跑 `@res-curator` `RETRO_REPORT.md`！
2. **显式正式结题期唯一赢家精简 `paper-kit/`（`CONTROLLER_STATUS: COMPLETED`，仅用户明确拍板结题时运行 `1` 次）**：对唯一胜出课题并行执行 1 次 `@fw-reproducer` 从零盲测与 `@res-visualizer <-> @res-art-critic` 顶刊配图盲审闭环（过 `viz-check --strict` 达 `ART_VERDICT: PASS`）+ 精简 `work/deliverables/paper-kit/`（展平 `code/` + 纯 `.csv/.json` 结果表 + 盲审通过 `results/figures/` + `0-Token` `results/explore.html` & `work/deliverables/portal/index.html`［内置前端 JS 一键复制 LaTeX `tabular`/Markdown/CSV，**零重复手抄 `.md` 表**］+ 可选 `<=40` 行 `domain_insights.json` + `MANIFEST.md` & `refs.bib`；**`method_and_experiments_draft.md` 默认关闭 OFF**，仅用户点名 `--with-paper-draft` 时按需生成）+ `@res-reviewer` `<=30` 行终审签字（含图文表码 1:1 核验）+ 整场收官 1 次 `@res-curator` 经验蒸馏。
3. **永久硬禁 `.zip` 压缩包与 `HANDOFF-*.md` 冗余交接文档**：除非用户显式要求打包下载，全流程严禁创建 `.zip / .tar.gz`（如 `T9-paper-kit.zip`）或临场加戏写 `HANDOFF-*.md / SUMMARY-*.md`（`layout-check --strict` 硬拦 `UNREQUESTED_ARCHIVE_FILE` 与 `REDUNDANT_HANDOFF_DOC`）。
*（路径约定：`<plugin-root>` 取自当前所加载 `SKILL.md` 绝对路径向上两级目录，切勿使用未注入的 `PLUGIN_ROOT` 环境变量。）*

---

## 一、双层纯净门禁契约（`doc check` 压实过程简报/决策卡 vs. 精简 `paper-kit/` 终局交付）

所有 AI 内部思考草稿与机器控制字段严格留存于 `work/plan/**` 与 `.eureka-research-swarm/memory/`；人类阅读文档通过 `doc check` 与 `layout-check --strict` 自动执行分层校验：
```bash
node "<plugin-root>/hooks/research-ledger-cli.mjs" doc check [--topic <T>] [--deliverables] [--paper-kit] [--with-paper-draft] [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" viz-check [--topic <T>] --strict [--json]
node "<plugin-root>/hooks/research-ledger-cli.mjs" layout-check --strict
```

1. **全面压实的过程简报、用户决策卡、核验条、视觉盲审单与经验蒸馏报告层**：
   - **目标篇幅与硬门禁上限**：
     - `work/reviews/round-<n>-review.md`：目标 **`<= 20` 行防作弊核验回执**（终局 `paper-kit/` 签字单 **`<= 30` 行**，严禁写长篇评审散文！）；
     - `work/visual-reviews/<T>-strike-<1..3>.md`：严格 **`<= 25` 行独立视觉盲审单**（必含彩色 `.png` 与灰度 `*_gray.png` 双模态实看结论及 `Rule #1..#12` 定位）；
     - `work/plan/DECISION_BRIEF.md`：严格 **`<= 35` 行**（代码块 `<= 6` 行）；
     - `work/topics/<T>/rounds/round-01..XX.md`：目标 **`<= 40` 行三点式子弹头卡片**（硬门禁 `<= 100` 行，单段代码块 `<= 8` 行；每课题最多 `4` 轮 `search` 优化，`beatSota` 后可按需追加 `evidence/correction` 轮）；
     - `work/topics/<T>/TOPIC.md`：目标 **`<= 50` 行一页进展卡**（硬门禁 `<= 100` 行，单段代码块 `<= 8` 行）；
     - `work/plan/RETRO_REPORT.md`：严格 **`<= 55` 行**（代码块 `<= 6` 行）；
     - `work/PORTFOLIO.md` & `work/data/DATA_PROFILE.md`：严格 **`<= 80` 行**（单段代码块 `<= 8` 行，零软链接）；
   - **零内部机器黑话拦截（`BANNED_DOC_JARGON_PATTERNS`）**：严禁在人读文档中出现 `passedGuardrails`、`configFingerprint`、`mechanismId`、`effectiveRounds`、`DIMINISHING_RETURNS`、`att1..3`、`STAGE: SCOPED`、`Gate N1..N3`、`HARD_COLLISION`、`Tier-1..4`、`Skeleton(I,O,L,B)`，`donorRefs`、`complementaryArchive`、`experienceRevision`、`epistemicFocus`、`protocolRevision`、`predictedMetrics`、`costTier`、`kickoffApproved`、`challengeId`、`auditVerdict`、`sanityChecked`、`earlyStopAuthorized`、`pendingUserDecision`、`interactionMode`、`decisionId`、`approvedDecisionTokens`、`awaitingTurnYield`、`pendingRetroApproval`、`retroMode`、`relationalSignature`、`isomorphicCards`、`explorationAdvisor`、`recommendedAxis`、`paradigmFamily`、`archGeneration`、`exhaustedParadigms`、`PARADIGM_ARCHITECTURE_ESCAPE`、`PARADIGM_ESCAPE`、`standalone-arch`、`paradigm_rebuild`、`OPT_CAP_REACHED`、`SUPERSEDED_BY_PARADIGM_ESCAPE`（一律转化为直白同行中文）；
   - **锁死相对链接**：`TOPIC.md` 内写 `./methods/rXX/`、`./rounds/round-XX.md`、`../../baselines/<slug>/`；`round-XX.md` 内写 `../methods/rXX/`、`../../../experiments/<T>/rXX/raw/metrics.json`（及 `branches-summary.json`）。
2. **显式结题精简交付层（`work/deliverables/paper-kit/`）**：
   - **零黑话、零软链、零 `.zip`、零 `HANDOFF-*.md`、零垃圾文件名**：严禁软链接、`*_v0 / *_v2 / *_final` 后缀、未授权 `.zip / .tar.gz` 或 `HANDOFF-*.md / SUMMARY-*.md`；
   - **论文初稿按需可选（`--with-paper-draft` 默认关闭）**：`doc check --paper-kit` 默认**不要求** `method_and_experiments_draft.md`；仅当传 `--with-paper-draft`（或该文件存在）时才解除 100 行上限并机械拦截独立的 `Abstract / 摘要`、`Introduction / 引言 / 研究背景`、`Related Work / 相关工作 / 文献综述` 场面话标题；
   - **平时每轮 `0-Token` 自动刷新实时门户，显式结题一键导出血缘 `.csv`、按需折线图与零 CDN 离线交互面板**：
     ```bash
     node "<plugin-root>/hooks/research-ledger-cli.mjs" memory export-lineage --cwd <dir> --topic <T> --out-dir work/deliverables/paper-kit/results
     python "<plugin-root>/skills/eureka-research-swarm/scripts/plot_evolution.py" --cwd <dir> --topic <T> --out-dir work/deliverables/paper-kit/results/figures
     node "<plugin-root>/hooks/research-ledger-cli.mjs" portal build --cwd <dir> --topic <T>
     ```

---

## 二、标准模板 0a/0b：计划外决策卡 `DECISION_BRIEF.md`（`<= 35` 行）与经验蒸馏提案 `RETRO_REPORT.md`（`<= 55` 行）

### 模板 0a：一页大白话计划外变更决策卡 `work/plan/DECISION_BRIEF.md`（`<= 35` 行）
```markdown
# 科研路线决策请示：<一句话直白说明需要拍板的事>

## 1. 原定计划
原本打算在 `<课题/轮次>` 采用 `<原定技术路线、基线或评测口径>` 提升 `<目标指标>`。

## 2. 实测发生了什么
实测发现 `<1~2句大白话说明瓶颈错位、天花板已满、查重撞车或基线故障>`（实测依据见 `work/<真实证据路径>`）。

## 3. 可选方案与利弊
- **方案 A（推荐）**：<直白动作描述> —— **利**：<核心收益>；**弊**：<代价或风险>。
- **方案 B**：<备选动作描述，如切换备选课题或增补对照基线> —— **利**：<收益>；**弊**：<代价>。
- **方案 C**：<保守/收尾动作，如封存当前证据输出诚实负结果报告> —— **利**：<零额外算力消耗>；**弊**：<停止继续刷分>。

## 4. 请你拍板
请直接回复 **`A` / `B` / `C`**，或输入您的自定义新思路（若希望后续常规改道自动推进，可顺带说“后面切低交互自动跑”）。
```

### 模板 0b：一页大白话科研经验蒸馏提案 `work/plan/RETRO_REPORT.md`（`<= 55` 行，仅整场项目收官或用户点名时由 `@res-curator` 生成 1 次）
```markdown
# 本次科研经验复盘与双层认知入库提案（共 <N> 条精选更新）

## 1. 本次成败反差与核心收获
- **用户品味对齐**：您在本课题拍板倾向于 `<大白话总结用户选了什么、否了什么花架子>`。
- **实战破局 vs 碰壁反差**：前期在 `<弯路>` 连卡 `<k>` 轮，最终靠 `<真招>` 破局（依据见 `work/<真实路径>`）。

## 2. 第一层：通用科研思考招式提案（跨领域通用 · 每轴最多 6 条）
- **[新增/更新] `M-19`（死局换维 · 创建 `YYYY-MM-DD` / 更新 `YYYY-MM-DD`）**：<一句大白话讲清遇到什么卡点、该怎么换角度想、怎么花 10 分钟做小实验验真、什么时候别硬套>。

## 3. 第二层：本领域知识与避坑卡提案（归入 `<领域>/<课题族>`）
- **[新增真招] `KB-0012`（创建 `YYYY-MM-DD` / 更新 `YYYY-MM-DD`）**：<直白总结管用招式> —— **生效前提**：`<满足什么条件管用>`；**失效边界**：`<什么情况下别用>`。
- **[新增避坑 · `[原理死路 | 数据/评测陷阱 | 环境/配置暗坑]`] `KB-0013`**：<直白写清踩了什么坑及为什么不通，防下次重踩>。
- **[合并/退役/续期] `KB-0004`**：<与既有旧卡合并刷新更新时间 / 因被新实测推翻移入废止库 / 复验超半年老卡仍成立予以续期>。

## 4. 请你审核拍板
- **选项 A（推荐）**：全部采纳入库（自动留存历史快照，随时可一键回滚）。
- **选项 B**：仅采纳您指定的条目编号（如回复“B，只留 KB-0012 和 KB-0013”）。
- **选项 C**：本次跳过，不修改跨项目认知库。
```

- **全平台总控呈交与交还话筒硬规（严禁同回合自调 `decision approve` 或 `retro apply`）**：**Google Antigravity** 调 `ask_question`、**Claude Code CLI** 调原生 **`AskUserQuestion`**、**OpenAI Codex CLI / Gemini CLI / IDEs** 调 `request_user_input` 或打印上述 `A / B / C` 卡片后**立即结束当前回合交还提示符**；下一回合凭用户回复调 `decision approve` 或 `retro apply --cwd <dir> --choice <A|B|C>` 解锁！

---

## 三、标准模板 1：开题调研与 Swarm 作战简报 / 多课题总览 `work/PORTFOLIO.md`（`<= 80` 行）

Phase 0 由 `@res-lead` 汇总 `@res-librarian` 与 `@res-methodologist` 摸底产出本文件（报 `LEAD_STATUS: KICKOFF_READY` 供用户确认；跑进 Phase 2~3 后原位刷新课题进度）。**严守纵横双轴正交边界**：
- **横轴 · 课题广度（`T1..Tk`）与跨代架构破框**：代表正交的科学问题视角、核心机理假说或连续 `3` 个 `Ti` 底座见顶后的异构新一代底座（每代架构配额 `3` 个孵化课题）；
- **纵轴 · 单课题方法自迭代（每课题最多 `4` 轮 `search` 优化 + 破基线后按需 `evidence` 轮）**：同一底座下的模块改进、损失设计、数据清洗管线、互补融合、奥卡姆瘦身与换层探索留在当前 `T` 内做纵向多轮自迭代，满 `4` 轮 `search` 未突破则果断横向切题，连续 `3` 题同底座见顶即触发双引擎跨代破框！

```markdown
# 开题调研与 Swarm 作战简报（Research Portfolio）

- **总目标与裁判指标**：围绕 `<具体科研目标>`，以固定测试集 `<主指标 ↑ / 最弱子群指标 ↑ / 开销上限 ↓>` 为唯一客观裁判。
- **活路线与对称迭代声明（防计划绑架与局部最优）**：**本简报仅锁定研究大目标与评测裁判标准；每代架构最多孵化 3 个正交课题假说、每课题最多执行 4 轮方法优化（破基线后补证据轮不占上限）；若同一底层架构连续 3 个课题见顶，立即隔离旧底座并启动「顶刊顶会异构新架构 + 从 0 第一性原理重构」双引擎破框！**

## 1. 初步论文、历史经验库与官方开源 SOTA 摸底
- **近两年研究进展与痛点**：主流顶会工作已在 `<标准场景>` 达到 `<水平>`，但在 `<具体边界/脏数据/长尾分布>` 下普遍存在 `<核心短板>`（文献溯源见 [`./literature/eval-conventions.md`](./literature/eval-conventions.md)；超半年历史经验卡已对照最新文献核验）。
- **拟对比官方开源基线**：选定 `<经典锚点>` + `<开源 SOTA 1>`、`<开源 SOTA 2>`（清单见 [`./literature/open-sota-catalog.md`](./literature/open-sota-catalog.md)，跑不通 15 分钟冒烟时按协作档位请示或顺延替补基线）。

## 2. 头脑风暴正交候选课题（限 1~3 个正交科学假说）与首轮纵向试探思路
| 课题编号 | 正交科学假说与首轮纵向试探切口 | 当前进度 | 参比开源 SOTA | 最优实测 | 状态与实证结论 | 课题详情 |
| :-: | :--- | :-: | :---: | :---: | :--- | :-: |
| **`T1`** | **<主推正交假说：如局部信息瓶颈重标定 + 训练集自适应去噪>** | `待开跑 / 第X轮` | `待R0锁分` | `—` | 同课题内多轮纵向打磨、分支融合与换层探索 | [TOPIC.md](./topics/T1/TOPIC.md) |
| `T2` | <正交备选假说：与 T1 核心物理/统计机理完全不同的重形式化视角> | `候补就绪` | `共享底座` | `—` | 仅当 `T1` 实锤上限锁死或多层试透连滞时横向切入 | — |

## 3. 后续各 Agent 分工排期
- **阶段 1（底座锁死）**：框架与专项组做原始数据体检、防评测捷径探针与开源 SOTA 15 分钟验活，锁死测试集样本数只读；
- **阶段 2（同课题纵向自迭代 × 横向止损平衡 · 默认停靠 `MILESTONE_READY`）**：保持当前课题未封存活跃态，每轮并行 `1~3` 个互补分支并维护弱切片优势分支池供后续融合，默认只交 **`0-Token` 实时交互面板 + `<=50` 行双维建议 `TOPIC.md`** 等您决定继续纵向深挖、横向换题或结题；
- **阶段 3（唯一赢家显式结题 · `COMPLETED`）**：仅在您拍板正式结题后，对唯一胜出课题跑 1 次无预存权重盲测，交付精简 [`./deliverables/paper-kit/`](./deliverables/paper-kit/)（论文初稿默认关闭，按需开启），并在项目收官提炼 1 次双层科研经验。

## 4. 潜在风险预案与跨课题认知沉淀
- **风险与纵横/跨代转弯预案**：若首轮局部改法没打准瓶颈位置，在当前课题 `<=4` 轮优化上限内换层或融合互补分支纵向自迭代；若满 `4` 轮未破基线或证实局部上限锁死，立即横向切入下一正交课题；若同一底座连续 `3` 个课题见顶，启动顶刊异构新架构与从零重构双路同台比拼（淘汰课题零盲测重训、零 `paper-kit` 打包浪费）。
- **阶段性沉淀（运行中更新）**：**支撑依据**：`<实测归因>` ｜ **适用条件**：`<生效边界>` ｜ **未决问题**：`<开放方向>`。
```

---

## 四、标准模板 2 & 3：一页课题进展卡 `TOPIC.md`（目标 `<= 50` 行）与三点式单轮卡片 `round-01..10.md`（目标 `<= 40` 行）

### 模板 2：一页课题进展卡 `work/topics/<T>/TOPIC.md`（**目标 `<= 50` 行**，硬门禁 `<= 100` 行；`MILESTONE_READY` 默认主交付文档，严禁含任何机器英文控制字段！）
```markdown
# `<T>`：<课题标题>（状态：`<探索中 R0X / 已验证突破 / 已证实死路早停>`）

- **一句话核心进展**：在测试集样本数守恒（`N=<count>`）与同算力公平配方下，当前最优 [`./methods/rXX/`](./methods/rXX/) 相比最强增强开源基线 [`../../baselines/<slug>/`](../../baselines/<slug>/) 主指标 **`<+X.X%>`**、最弱切片 **`<+Y.Y%>`**（查重见 [`../../literature/novelty-<T>.md`](../../literature/novelty-<T>.md)）。

## 1. 核心指标对比（考卷守恒 · 同条件增强基线 · 多随机种子）
| 方案 | 主指标 (`均值±标准差`) | 最弱切片 (`E3`) | 相对开销 | 关键演进锚点 |
| :--- | :---: | :---: | :---: | :--- |
| 初始底座 / 最强增强开源基线 (`E1`) | `...` | `...` | `1.00x` | `../../baselines/<slug>/` |
| **当前最优 (`rXX`)** | **`...`** | **`...`** | **`1.03x`** | [`./rounds/round-XX.md`](./rounds/round-XX.md) |

## 2. 结论三要素（正负结果必填）
- **支撑依据**：<1~2 句指向关键分歧消融或反例实测数据>。
- **适用条件与成立边界**：<明确在何种负载、分布或规模下成立，何处退化>。
- **未决问题**：<尚未覆盖的边界或下一轮待解疑问>。

## 3. 下一步纵横推进建议（供您决定纵向深挖方法、横向拓展课题或正式结题）
- **🔬 纵向方法自迭代（<当前主推 / 备选>）**：<具体写出下一轮 r(X+1) 拟基于当前最优与互补分支做何种机制改进、分支融合或换层突破，预期改善哪块短板>。
- **🧭 横向课题拓展 / 收官（<当前主推 / 备选>）**：<说明当前是否值得切入正交备选课题 T2（或为何暂不建议过早切题），或已达标可下令正式导出 paper-kit/>。
```

### 模板 3：三点式子弹头单轮卡 `work/topics/<T>/rounds/round-01..10.md`（**目标 `<= 40` 行**，硬门禁 `<= 100` 行）
- **严禁写长篇流水账或重复抄大表**，仅保留 **3 条精炼子弹头要点**：
```markdown
# Round `XX`（基准：`rYY` → 胜出：`b1` / `none`）

- **1. 本轮改了什么（What Changed）**：针对 `<具体瓶颈>`，并行试探 `b1`（`<机制改动 1>`，代码 [`../methods/rXX/`](../methods/rXX/)）与 `b2`（`<机制改动 2>`）；原始指标见 [`../../../experiments/<T>/rXX/raw/metrics.json`](../../../experiments/<T>/rXX/raw/metrics.json) 与 `branches-summary.json`。
- **2. 核心指标、最弱切片涨跌与开销（Primary + Weakest-Slice Delta & Cost）**：`b1` 主指标 `<val> (<+delta>)`、最弱切片 `<val> (<+delta>)`、耗时/显存 `<1.02x>`；`b2` 主指标 `<val> (<-delta>)`、最弱切片掉分 `<val>`。
- **3. 留淘原因与下一动作（Why Kept/Pruned & Next）**：选留 `b1` 晋级（消除 `<具体退化根因>` 且同算力占优），淘汰并物理清理 `b2`（`<失败机理>`）；下一轮计划 `<一句话动作>`。
```

---

## 五、显式结题唯一赢家精简 `work/deliverables/` 结构与按需两章模板（仅 `COMPLETED` 时供 `@res-synthesizer` 运行 1 次）

```text
work/deliverables/                           # [严禁生成任何 .zip/.tar.gz 压缩包或 HANDOFF-*.md / SUMMARY-*.md！]
├── portal/
│   └── index.html                           # 全项目多课题零 CDN 离线交互总门户（T1..Tn 秒切、演化散点图、A/B Diff、前端 JS 一键复制 LaTeX tabular / Markdown / CSV）
└── paper-kit/                               # [仅对用户显式确认正式结题的唯一胜出课题生成 1 份！]
    ├── code/                                # (a) 展平自包含源码包（method/ + data_pipeline/ + framework/ + clean.patch[mount] + reproduce.{sh,ps1}）
    ├── results/                             # (b) 纯 .csv/.json 结构化结果表（严禁手抄重复 .md 对照表！网页端 JS 0-Token 渲染排序表与一键转 LaTeX）
    │   ├── main_comparison.csv              #     含 E1 增强最近基线、E3 最弱切片与 >=3 种子均值±标准差
    │   ├── ablation_study.csv               #     含竞争解释分歧消融与 data_pipeline_variants.csv / boundary_and_overhead.csv / all_candidates_lineage.csv
    │   ├── explore.html                     #     单课题零 CDN 离线交互式结果面板（含 Layer 1.5 Hero Overview Studio；memory export-lineage / portal build 自动生成，严禁手搓 HTML！）
    │   ├── domain_insights.json             #     [可选 <=40 行] @res-synthesizer 产出的学科专属因果洞察与定制微图结构化数据（支持 bar/grouped-bar/line/waterfall/pareto/lollipop）
    │   ├── overview/                        #     work/overview/<T>/export/* 结题 Figure 1 方法技术路线全览图（fig1_method_overview.{svg,drawio,pdf,png} + overview-manifest.json）
    │   └── figures/                         #     work/figures/<T>/export/* 盲审通过顶刊矢量图集（figN_<slug>.{pdf,svg,png,drawio} + figure-manifest.json）与 evolution_overview.{svg,pdf,png}
    ├── MANIFEST.md & refs.bib               # (c) 主张—证据审计映射单（含 E1 对齐、三段式题注索引与结论三要素）+ 真实核验 BibTeX 引文库
    └── [可选 --with-paper-draft，默认不生成] method_and_experiments_draft.md  # (d) 仅用户显式要求写论文初稿时才生成（严禁写 Abstract/Intro/Related Work！）
```

- **可选 `results/domain_insights.json`（`<= 40` 行，供 `@res-synthesizer` 注入学科专属故事线与微图，替代手写 HTML）**：
  ```json
  {
    "summary": "一句话学科专属因果主线：明确哪个核心机制消除了哪类场景瓶颈及其统计/系统根因。",
    "highlights": [
      {
        "title": "最弱短板子群破局",
        "detail": "在高偏斜长尾切片上相对同算力增强基线提升 +4.2%，归因于局部方差重标定消除了激活饱和。",
        "evidence": "results/ablation_study.csv"
      }
    ],
    "charts": [
      {
        "title": "各负载切片吞吐对比",
        "type": "bar",
        "unit": "req/s",
        "labels": ["8k", "32k", "64k"],
        "series": [
          { "name": "同算力增强基线", "values": [142, 61, 24] },
          { "name": "本课题胜出方案", "values": [148, 94, 53] }
        ]
      }
    ]
  }
  ```

- **按需 `method_and_experiments_draft.md` 固定两章骨架（默认 OFF 不写；仅 `--with-paper-draft` 时启用）**：**`## 1. 方法描述`**（1.1 问题形式化、无泄漏约束 $x'=T(x;\theta_{\text{train}})$ 与符号表；1.2 端到端数据-算法协同流程；1.3 核心模块数学公式、完整算法伪代码与复杂度）+ **`## 2. 实验设置、结果分析与核心结论`**（2.1 `DATA_PROFILE.md` 清洗流程、硬件规格与 `E1` 增强开源基线设置；2.2 主结果与部署切片剖析；2.3 竞争解释分歧消融、`A3` 数据变体旁损与极端压测分析；2.4 核心结论——强制写清**支撑依据、适用条件与成立边界、未决问题**；若全部假设被干净实验证伪，实事求是按五要素输出负结果/反例边界报告）。

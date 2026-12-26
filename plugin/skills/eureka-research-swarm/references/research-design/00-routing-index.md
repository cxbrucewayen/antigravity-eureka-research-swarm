# `research-design` 认识论路由总索引、`lite / standard / ultra` 三档思考模式与客观审稿契约（Routing Index · v2.9.1）

把已有观察与约束转化为下一项有依据的科学决策：**问题或机会 → 关键未知（Route-Determining Unknown）→ 设计分支 → 辨别证据 → 结论与下一步**。`v2.9.1` 重构为鼓励多探索、可随时无缝切换的 **`--thinking-mode <lite|standard|ultra>`（默认 `standard`）**、**分阶段六座证据桥完备性雷达（`B1..B6`）** 与 **客观无偏审稿机制**。各角色从当前待作决定直接切入，按需只读 1~2 份规则与 1~2 张案例卡（单次注入 `<1.2K tokens`），严禁把整库塞入常驻上下文或填造未跑数据（缺材料显式标 `待补充：<具体材料>`）。

## 零、`lite / standard / ultra` 三档思考模式、客观无偏审稿与分阶段六桥雷达（`B1..B6`）

- **`lite` 模式（高自由度轻装多探索 · 大胆试错不怕失败）**：沿用最轻快的探索节奏，仅保留防作弊硬底线（测试集 `n_test === canonicalTestCount` 不缩水、零偷看测试集、并行分支反同质化不撞车），**零额外前置设计门槛**，鼓励多路大胆试探、快速败、快速换招，最快跑出多组真实实验信号。
- **`standard` 模式（默认均衡档 · 前松后实）**：**未破基线探索期与 `lite` 同样放开手脚**、不设前置繁文缛节；先跑最小探针诊断真病根（`M1`），`Q1~Q4 / M2~M7` 仅作纯启发灵感库，并行 `search` 轮由 `freeze-matrix` 拦同层同位点换皮微调（`HOMOGENEOUS_SEARCH_BRANCHES_REJECTED`）并写实三态反事实路由；**在 `R0` 底座切分与破基线（`beatSota`）收敛期**温柔补齐关键实验完备性：**切分单元对齐（`splitUnit`：样本级 vs 同实体/同源/跨时间隔离）、有效分母透明（披露弃答/超时/解析失败率）、全调用链资源账单（含重试/多轮上下文/峰值显存）与最简基线对照**；工程经验选择**鼓励坦诚标为启发式（`heuristic`）**，绝不逼事后硬编伪数学理由。
- **`ultra` 模式（跨学科源头创新 · 「理论引路、实测为王（以实际情况为准）」）**：支持全自动寻宝与 `--user-seed` 用户半句直觉双入口：脱壳还原纯数学/结构矛盾 → `2~3` 路背靠背错位盲想（`math_foundation` + `cross_science` + `user_seed`）→ 全学科 100% 无界准入显式方程/定理（一票否决无方程伪仿生）→ `@res-librarian` 限额查重（`2~3` 次精搜、读 `3~5` 篇）+ `1~3` 轮二阶打磨 + 自由结合 3 问 → `@res-specialist` `5` 分钟 `<=100` 行微探针（`ultra-probe`）与 `3~4` 行**《废案打捞箱》**。**核心铁律：理论只管给跨界灵感，成败 100% 以实际实验与微探针结果为准**——现实数据/离散代码与理想定理假设有偏差完全正常：① **实测有效绝不因纸面假设不完美而否定**，如实记录理论与实际的偏差（`assumptionDeviations / empiricalTakeaway`）本身即是科学发现；② **公式再美实测无效也果断认账转向**，绝不拿理论硬拗。`lite / standard` 连滞 `2~3` 轮时决策卡仅作温和升档提示，对话中途随时一句话自由升降三档。
- **分阶段六座证据桥雷达（`B1..B6`）与客观无偏 `@res-reviewer`**：未破基线前仅守 `Q2` 防捷径底线；`beatSota` 后动态扫描 `B1(Q1/Q2)`、`B2(E1 增强基线)`、`B3(A2 等容量消融/A3 旁损)`、`B4(R1 多籽守恒)`、`B5(E2/E4 全周期成本)`、`B6(E3/R2 最弱子群与反转线)`。`@res-reviewer` 彻底摒弃角色扮演找茬偏见——**无硬伤直通 `VERDICT: PASS`，中性结果/合理折中/坦诚 `heuristic`/干净负结果一律客观平视放行**，顺手细节提醒走 1 行非阻断 `[ADVISORY]`，纠偏严守「`0` 算力修呈现 → `0` 算力 `DOWNGRADE_CLAIM` → 唯一单变量 `NEEDS_MORE_EVIDENCE`」，且 [`07-reviewer-subtrack-checks.md`](./07-reviewer-subtrack-checks.md) **8 类赛道微卡仅挂在 `@res-reviewer` 侧按需核对**，绝不捆绑前方探索团队。

## 一、Swarm 决策节点 × 规则文件 × 后台卡片寄宿路由表

| 当前科学决策节点 | 主责角色 | 按需读取文件 | 后台认识论卡片与物理寄宿处（前台简报零填表感） |
| :--- | :--- | :--- | :--- |
| 什么值得研究，目标与评测如何定义并防捷径 | `@res-lead` / `@fw-architect` | [`01-problem-framing.md`](./01-problem-framing.md) | **① 研究问题卡** → `work/plan/problem-sheet.md` |
| 选哪一层创新（目标/信息接口/中间对象与数据/流程重排） | `@res-methodologist` / `@res-specialist` | [`02-method-innovation.md`](./02-method-innovation.md) | **② 方法假设卡** → `work/plan/method-protocol.md` & `proposal.json` |
| 怎样相对增强最近基线（`E1`）设计公平主实验与成本切片 | `@res-methodologist` / `@res-reviewer` | [`03-main-experiments.md`](./03-main-experiments.md) | **③ 主张—证据表** → `work/plan/claim-matrix.md` → `paper-kit/MANIFEST.md` |
| 哪种交叉对照能区分竞争解释并剥离行动旁损 | `@res-evolver` / `@res-methodologist` | [`04-ablation-mechanisms.md`](./04-ablation-mechanisms.md) | **④ 假设—对照表** → `work/plan/evolution/round-XX-spec.md` (`evidence` 轮) |
| 结果支持到哪座证据桥，负结果或反转后如何转向 | `@res-evolver` / `@res-reviewer` | [`05-result-interpretation.md`](./05-result-interpretation.md) | **⑤ 下一步验证卡** → `round-XX-spec.md` & `blackboard.json` |
| 理论/基准/数据/系统/学习方法各自该交哪种直接证据 | `@res-methodologist` / `@res-reviewer` | [`06-domain-adaptation.md`](./06-domain-adaptation.md) | 五类主贡献自适应 Checklist（`memory query --type checklist`） |
| **8 类高频细分赛道收敛期客观防漏核对（审稿人专属）** | **仅 `@res-reviewer` 按需查阅** | [`07-reviewer-subtrack-checks.md`](./07-reviewer-subtrack-checks.md) | `rigor-check --subtrack <tag>`（前方探索角色零负担，不读此卡） |
| **结题 / 写论文 / 用户指定时的源码锚定数学理论与复杂度验真** | **`@res-theorist` / `@res-reviewer`** | [`08-mathematical-analysis-playbook.md`](./08-mathematical-analysis-playbook.md) | `work/theory/<T>/` + `theory-check --strict`（探索期 0-Token 物理休眠） |
| 查找具象顶会对照设计、证据边界与反面教训 | 按需全角色（单次读 1~2 张） | [`case-cards.md`](./case-cards.md) | 16 张 16 行全 CS 案例短卡（`#case-01` .. `#case-16`） |

> **前台纯净门禁铁律**：规则代号（`Q1..T2`、`L1..L4`）与卡片槽位仅用于 `work/plan/**`、`work/reviews/**` 及后台记忆推理；写入人类阅读文档（`PORTFOLIO.md`、`TOPIC.md`、`rounds/round-XX.md`、`DATA_PROFILE.md`、`paper-kit/*.md`）时必须转化为同行自然学术语言，确保 `doc check` 零黑话绿灯。

## 二、CS 六大子领域 × 领域标签 × 技术范式 × 优先规则与案例路由

- **领域标签（10 类）**：`OPT`（优化与搜索）、`CV-MM`（视觉与多模态）、`NLP-LLM`（语言与大模型）、`RL`（强化学习与序列决策）、`GRAPH`（图与几何）、`GEN`（生成建模）、`THEORY`（理论与统计学习）、`TRUST`（可信安全与校准）、`SYS`（系统网络与编译器运行时）、`DATA-CAUSAL`（数据评测、程序分析与因果）。
- **技术范式（8 类，与领域正交多选）**：`ML-CORE`（`Q1,Q4,M2,E1,A1,R1,R3,T2`）｜`DEEP`（`M1,M3,M4,E1,E3,A2,A3,R1`）｜`FOUNDATION`（`Q2,Q3,M3,M4,M6,M7,E2,E3,R2`）｜`MULTIMODAL`（`Q2,M1,M4,E3,A3`）｜`RL`（`M2,M3,M5,M7,E2,E3,E4,R2`）｜`GEN`（`M2,M3,M5,A2`）｜`SYSTEM`（`M1,M4,M5,M7,E2,E4,R1,T1`）｜`EVALUATION`（`Q1,Q2,Q4,M6,M7,E3,E4,A3,T1`）。

| CS 子领域 (`--domain`) | 映射领域标签与范式 | 高频必查规则 | 优先参照案例卡（[`case-cards.md`](./case-cards.md)） |
| :--- | :--- | :--- | :--- |
| **`theory-algo`** | `THEORY, OPT` × `ML-CORE` | `Q4, M2, R1, R3, T2` | `09`（NGCA 放松证明控制对象）、`08`（结果层级分离）、`03`（分布中间对象） |
| **`systems-net`** | `SYS, OPT` × `SYSTEM` | `Q3, M5, E2, E3, R1, R2` | **`14`（系统尾延迟与负载反转）**、`12`（ALAM 依赖与活跃集）、`05`（全周期成本） |
| **`se-pl`** | `DATA-CAUSAL, SYS` × `SYSTEM, EVALUATION` | `Q2, M1, M3, M7, A3, T1` | **`15`（程序修复测试通过但语义捷径）**、`10`（CodeIt 失败执行重标） |
| **`ai-ml`** | `CV-MM, NLP-LLM, RL, GEN` × `DEEP, FOUNDATION` | `Q2, M1..M7, E1..E3, A1..A3` | `02`（信息×接口交叉）、`04`（ASIF）、`06`（ConStruct）、`07`（LEMoN 数据旁损）、`13` |
| **`sec-privacy`** | `TRUST, SYS` × `EVALUATION, SYSTEM` | `Q1, Q2, E3, A1, A3, T1` | **`16`（安全防御梯度掩码与白盒自适应攻击）**、`11`（批次条件化保证） |
| **`hci-empirical`** | `TRUST, DATA-CAUSAL` × `EVALUATION, ML-CORE` | `Q1, Q2, E3, E4, R1, T1` | `01`（人机事前信息条件校准）、`11`（联合流程分母）、`02`（共源代理） |

## 三、原子规则「7 维溯源头 + 6 元操作体」调用规约与跨领域迁移四前提

1. **每条规则固定微结构**：
   - **7 维溯源头**：`经验层级（跨领域共性/迁移/重点）`、`领域标签`、`技术范式`、`主要贡献类型`、`主要证据`、`代表案例`、**`迁移前提`**。
   - **6 元执行体**：**何时使用**（触发症状）→ **看什么**（可观测量与分母）→ **怎么判断**（固定什么、改变什么的正交对照）→ **下一步**（具体工程/数学动作）→ **通过标准**（过关判据与必报旁损）→ **适用边界**（防过度外推护栏）。
2. **跨领域/跨范式迁移四前提（采用任何外域经验前强制重验）**：
   - ① **目标与证据单位**：区分平均、条件、整批与全过程；区分预测、排序、行为与机制；区分可行、有效与实际有用；
   - ② **可用信息与支持覆盖**：核对推理期真实可见信息、数据支持重叠度及可合法干预的变量；
   - ③ **误差放大与逆映射敏感度**：局部代理指标下降不等于下游决策改善，严查误差传播链；
   - ④ **全周期稀缺预算与复用次数**：重新计量准备、训练、重复推理、缓存维护与失败恢复总账。
3. **四重证据边界铁律**：
   - 分开标注「已获实测结果」、「据论文终稿重建的研究逻辑（非 `author_account` 绝不冒充作者发现顺序）」与「待执行验证」；
   - 分别标明「理论证明 / 受控经验结果 / 机制解释 / 固定 Commit 代码核对」各自的有效射程；
   - **案例数字零挪用禁令**：[`case-cards.md`](./case-cards.md) 仅用于解释规则和提示核对条件，**绝对禁止将案例中的数值、数据集或结论当作当前课题证据**；
   - **干净负结果与精度确认同为一等成果**：只要排除了竞争假设或锁定了失效边界，计划即告完成并有据转向另一分支。

# 顶刊顶会数学理论正确性与形式化优势分析手册（Mathematical Analysis & Anti-Mathiness Playbook · v3.3.0）

本手册仅由 **`@res-theorist`**（及结题/专项核验时的 **`@res-reviewer`**）按需读取，日常探索角色 **0 读取开销**。目标是回答顶刊顶会（NeurIPS / ICML / ICLR / JMLR / TPAMI / STOC / FOCS / OSDI / SOSP / PLDI / POPL / IEEE S&P）审稿人最看重的两个核心问题：**① 方法在数学/逻辑上为什么是对的（良定性、守恒/不变性、收敛/安全性）？② 相比最近基线，优势的精确数学来源与失效边界在哪里？**

---

## 一、五大顶刊高价值数学分析范式（`THEOREM_PROVEN` 克制精选 `1~2` 项，上限 `<=4`）

| `archetype` 标识 | 适用方法与学科 | 核心要证明/推导的实质内容（拒绝空话，直击机制） |
| :--- | :--- | :--- |
| **`equivalence_or_invariance`** | 表征学习 / 图与几何 / 算子重构 / 物理 AI | **良定性、精确等价与对称不变性**：证明新算子目标等价于某正则化变分问题、满足置换/正交/尺度群等变性 $f(g\cdot x)=g\cdot f(x)$，或给出近似误差紧上下界 $L \le \mathcal{E}(x) \le U$。 |
| **`comparative_advantage_decomposition`** | 改进型算法 / 估计器 / 蒸馏 / 采样与检索 | **相对基线优势精确分解（顶会最高加分项）**：推导 $\Delta = \mathcal{R}(\hat{f}_{\text{base}}) - \mathcal{R}(\hat{f}_{\text{ours}}) = \text{Gain}(\theta) - \text{BiasPenalty}(\theta)$，给出**当且仅当何种信噪比/谱分布条件成立时 $\Delta > 0$**（同时自然导出退化边界 $\Delta \le 0$）。 |
| **`convergence_or_stability`** | 优化器 / 强化学习 / 双层博弈 / 迭代求解器 | **数值稳定性与非渐近收敛率**：证明谱半径 $\rho(J)<1$、梯度方差上界、李雅普诺夫单调下降或 $O(1/T)$ / $O(1/\sqrt{T})$ 非渐近率，说明消除了基线哪一处发散/病态条件数项。 |
| **`complexity_and_lower_bound`** | 高效注意力 / 索引 / 近似算法 / 图与序列加速 | **精确渐近+常数因子复杂度与紧性下界**：给出时间/空间/I-O/通信复杂度相对基线的严格降阶（如 $O(N^2 d) \to O(N k d)$），并构造最坏输入族或信息论下界说明近似比/阶数不可再无损压缩。 |
| **`formal_system_or_security_guarantee`** | 系统网络 (`systems-net`) / 软工 (`se-pl`) / 安全 (`sec-privacy`) | **系统活性/无死锁不变式、类型/语义保持与可证明安全**：队列稳定性与有界尾延迟、锁序有向无环无死锁、程序变换 Soundness、差分隐私 $(\varepsilon,\delta)$-DP 组合定理或自适应攻击预算下界。 |

> **诚实工程兜底轨道（`mode: "HONEST_COMPLEXITY_ONLY"`，`archetype: "honest_complexity_and_boundary"`）**：
> 若胜出方法本质是**多阶段工程流水线、数据清洗策略或启发式规则组合**，强行包装“泛化上界定理”会沦为顶会审稿人最反感的 **伪数学（Mathiness，Lipton & Steinhardt）**！此时必须坦诚选择 `HONEST_COMPLEXITY_ONLY`：交付锚定源码的精确时空/通信复杂度账单（`complexityBill`）、数值稳定性说明与至少 1 条定量退化边界（`failureBoundaries`）。`@res-reviewer` 对此客观平视直通 `VERDICT: PASS`。

---

## 二、反伪数学（Anti-Mathiness）四条红线（`theory-check --strict` 硬件强验）

1. **禁止“定理证 A、代码跑 B”**：每条 `claims[]` 必填 `codeAnchor: { file, symbol, lineStart, lineEnd }`，指向 `work/topics/<T>/methods/` 或 `work/framework/` 真实源码切片。
2. **强制披露《假设—代码实现差距表（`assumptionVsCodeGap`）》**：如定理假设连续凸函数/精确归一化，而代码用了离散 ReLU + Mini-batch EMA + `eps=1e-6` 截断，必须在 `assumptionVsCodeGap` 与 `THEORY_ANALYSIS.md` 中诚实写明差距及实测影响（现实数据偏离理想假设但实测有效完全正常，坦诚披露反而大幅增加审稿可信度！）。
3. **禁止无失效边界的“全宇宙最优”吹嘘**：硬拦 `unconditionally optimal`、`universally dominates`、`zero error guaranteed` 等空洞黑话；必须在 `failureBoundaries[]` 给出至少 1 条具体的优势消失或开销反超临界条件（如“当序列长度 $N < 128$ 或有效秩 $r > 0.4 d$ 时常数开销反超基线”）。
4. **禁止无脚本验真的手推空口证明**：`THEOREM_PROVEN` 必须由 `verify_theory.py` 实跑生成 `verification-report.json`，校验 `scriptSha256` 完全一致、`allChecksPassed: true`、`counterexamplesFound: 0` 且 `randomTrials >= 200`（或形式化证明器 `solverVerified: true` 且零 `sorry`/`admit`）。

---

## 三、`theory-manifest.json` 与自包含 `verify_theory.py` 标准范式

```json
{
  "schemaVersion": "1.0",
  "topicId": "T1",
  "mode": "THEOREM_PROVEN",
  "verificationScript": "verify_theory.py",
  "complexityBill": {
    "time": "O(N r d + r^3) per step (vs baseline O(N^2 d))",
    "space": "O(N r + r d) activation memory",
    "communication": "N/A (single-node)"
  },
  "claims": [
    {
      "id": "THM-1",
      "archetype": "comparative_advantage_decomposition",
      "title": "Variance Reduction Criterion of Orthogonal Residual Projection",
      "statement": "Under isotropic noise variance sigma^2 and subspace leakage eta, MSE(f_base) - MSE(f_ours) = (d - r)*sigma^2/n - eta^2, strictly positive iff eta < sqrt((d - r)/n)*sigma.",
      "assumptions": ["A1: Additive zero-mean noise with bounded covariance", "A2: Signal energy outside rank-r subspace <= eta^2"],
      "assumptionVsCodeGap": "Code estimates the rank-r projector via 2-step power iteration with float32 eps=1e-6 clamping instead of exact SVD; verified in verify_theory.py with <1.2e-5 gap.",
      "codeAnchor": { "file": "work/topics/T1/methods/r03/model.py", "symbol": "orthogonal_residual_step", "lineStart": 18, "lineEnd": 52 }
    }
  ],
  "failureBoundaries": [
    "When subspace leakage eta >= sqrt((d - r)/n)*sigma (isotropic high-rank signal), projection bias exceeds variance savings and delta <= 0.",
    "When sequence length N < 96, r^3 projector setup constant exceeds O(N^2 d) dense baseline."
  ]
}
```

- **`verify_theory.py` 编写要点（支持 `SymPy` 优先 + 纯标准库自动回退）**：
  1. 用 `hashlib.sha256(Path(__file__).read_bytes()).hexdigest()` 动态计算当前脚本 `scriptSha256`；
  2. 先跑代数恒等/导数符号核验（`try: import sympy`；无 `sympy` 时用高精度浮点/`fractions.Fraction` 差分恒等核验）；
  3. 固定随机种子跑 `>= 500` 组覆盖**常规区间 + 病态边界（极小样本、奇异共线、重尾噪声、零方差）**的蒙特卡洛测试统计 `counterexamplesFound`，并额外构造 1 组**违背假设的紧性反例**（`tightnessVerified: true`，证明假设非多余装饰），最后原子写入 `verification-report.json`。

/**
 * Eureka Research Swarm v2.9.1 — 3-Tier Experimental Rigor, Reality-First Alignment & Objective Reviewer Triage Engine.
 * High-cohesion Layer-1 domain module (zero external npm dependencies, Node.js >= 20; imports ONLY node:* and ./lib-swarm-scope.mjs).
 */
import * as os from 'node:os';
import { FORBIDDEN_OBJECT_KEYS, isPlainObject, safeOwnGet } from './lib-swarm-scope.mjs';

export const THINKING_MODE_RIGOR_PROFILES = Object.freeze({
  lite: Object.freeze({
    mode: 'lite', labelZh: '轻装多探索模式', explorationFreedom: 'maximum',
    earlyPhaseBlocking: false, convergenceBlocking: false, modePolicy: 'explore_freely',
    allowHonestHeuristic: true, realityFirst: true,
    summaryZh: '高自由度大胆多路试错，失败与负结果均属正常科研信号；仅守住防偷看真值底线，零额外前置实验门槛。',
  }),
  standard: Object.freeze({
    mode: 'standard', labelZh: '前松后实均衡模式', explorationFreedom: 'high_early_rigorous_convergence',
    earlyPhaseBlocking: false, convergenceBlocking: true, modePolicy: 'explore_then_rigor',
    allowHonestHeuristic: true, realityFirst: true,
    summaryZh: '早期探索放开手脚零阻断；破基线收敛期补齐泛化切分对齐、全分母透明、全调用链成本，并正面接纳坦诚的启发式（heuristic）设计。',
  }),
  ultra: Object.freeze({
    mode: 'ultra', labelZh: '跨界源头创新（理论引路，实测为王）', explorationFreedom: 'cross_domain_reality_first',
    earlyPhaseBlocking: false, convergenceBlocking: true, modePolicy: 'theory_guides_empirical_decides',
    allowHonestHeuristic: true, realityFirst: true,
    summaryZh: '数学与全学科硬理论仅作灵感引路，成败 100% 由微探针与真实跑分裁决；如实记录理论与现实偏差，收敛期补齐完备证据。',
  }),
});

export const REVIEWER_SUBTRACK_IDS = Object.freeze([
  'llm-agent', 'search-evo-mo', 'rare-event-uncertainty', 'physics-ai4sci',
  'multimodal-gen-video', 'graph-equivariance', 'rl-multiagent-online', 'trust-privacy-unlearning',
]);

export const REVIEWER_SUBTRACK_MATERIALITY_RULE =
  '仅核查与当前核心主张直接相关的条目，严禁照单全收强行索要无关实验';

function freezeSubtrackCard(id, title, whenApplicable, checks) {
  return Object.freeze({ id, title, whenApplicable, checks: Object.freeze(checks) });
}

export const REVIEWER_SUBTRACK_CARDS = Object.freeze({
  'llm-agent': freezeSubtrackCard('llm-agent', '大模型与智能体（LLM & Agent）', '涉及大模型提示/微调、工具调用、多轮推理、Best-of-N 采样或大模型裁判（LLM-as-a-Judge）的课题', [
    '底座与环境锁定：核查对比方法是否锁定同一底座模型版本、系统提示词、工具权限与解码采样参数。',
    '全调用链 Token 账单：核查重试（retry）、Best-of-N 候选采样与多轮历史重填（prefill）Token 是否全额计入总成本。',
    '防裁判偏见（Judge Bias）：若采用大模型打分，核查是否做位置交换消偏、长度偏好校准或确定性/人工抽检锚定。',
    '解析失败与弃答全分母：格式解析失败、超时或拒答样本须留在总分母中如实计分，不可静默剔除。',
  ]),
  'search-evo-mo': freezeSubtrackCard('search-evo-mo', '进化搜索、黑盒优化与多目标寻优（Search / Evolutionary / Multi-Objective）', '涉及进化算法、组合搜索、架构/超参黑盒优化或多目标帕累托（Pareto）寻优的课题', [
    '总评估预算对齐：核查是否按目标函数/梯度总评估次数（含种群规模、热启动预筛与失败重启）同预算对比，而非仅看迭代代数。',
    '帕累托非支配前沿：多目标主张须报告非支配解集或超体积（HV/IGD），避免仅靠单一主观加权和掩盖分项退化。',
    '硬可行性与软惩罚分离：明确披露严格满足硬约束的可行解比例，不可将越界软惩罚得分混充合法可行解。',
  ]),
  'rare-event-uncertainty': freezeSubtrackCard('rare-event-uncertainty', '低发生率检测与不确定性预测区间（Rare Event & Uncertainty）', '涉及异常/故障/欺诈等极低正例率检测、概率校准或预测区间（prediction interval）的课题', [
    '低发生率误报透明：类别极度偏斜时不能只报整体 Accuracy，须披露低假阳率（low-FPR）工作点召回率或 PR-AUC。',
    '覆盖率与区间宽度并列：预测区间/共形预测必须同时汇报经验覆盖率（coverage）与区间宽度（width），防靠无限放宽区间凑满覆盖率。',
    '长尾子群条件校准：若宣称分布外或高风险子群可靠度，核查稀缺子群上的条件覆盖率是否塌缩。',
  ]),
  'physics-ai4sci': freezeSubtrackCard('physics-ai4sci', '物理建模、偏微分方程与科学反演（Physics & AI4Science）', '涉及物理场预测、PDE 神经算子、动力学仿真或物理参数反演（inverse problem）的课题', [
    '前向拟合不等于参数物理真值：未经独立可辨识性校准或参数真值对比前，不可仅凭轨迹预测误差低就宣称反演出真实物理常数。',
    '守恒量与长时外推残差：多步动力学递推须核查能量/质量/动量等守恒律残差漂移，而非仅报单步拟合误差。',
    '同精度数值基线计时：与传统数值求解器比速度时，须对齐离散网格精度容限（accuracy-matched）后再比耗时。',
  ]),
  'multimodal-gen-video': freezeSubtrackCard('multimodal-gen-video', '多模态对齐、图像视频与时序音画生成（Multimodal / Gen / Video）', '涉及图文音视频跨模态对齐、可控生成、视频编辑或音画同步合成的课题', [
    '同实体配对与跨实体非配对区分：明确测试集属于同实体/同场景配对重构还是未见实体组合泛化，防身份记忆误充泛化。',
    '跨帧时序连贯与音画同步：视频/音频任务不能仅报单帧静态质量分，须核查跨帧时序稳定性、运动连贯或音画同步指标。',
    '定性展示含真实失败案例：可视化定性对比除代表性成功样例外应包含典型失效/伪影边界，避免纯挑最优样本。',
  ]),
  'graph-equivariance': freezeSubtrackCard('graph-equivariance', '图学习、几何结构与对称等变（Graph & Equivariance）', '涉及图神经网络、分子/点云三维几何等变算子或拓扑关系推理的课题', [
    '直推式与归纳式边可见性：明确训练期是否可见测试节点拓扑连边或全局统计量，防直推（transductive）设定下误发未见图归纳主张。',
    '置换与填充不变性作用范围：宣称节点置换或旋转等变时，核查批处理补零（padding）、邻居截断采样或位置编码是否破坏等变范围。',
    '有效传播跳数与节点规模解耦：区分增益源于多跳关系传播（hop distance）还是单纯节点度统计捷径。',
  ]),
  'rl-multiagent-online': freezeSubtrackCard('rl-multiagent-online', '强化学习、多智能体与在线流式学习（RL / Multi-Agent / Online）', '涉及环境交互强化学习、多智能体协作博弈（MARL）或在线流式适应的课题', [
    '总环境交互预算对齐：对比须对齐环境总交互步数（含预热探索、离线预训练与失败轨迹），不可仅对齐策略更新步。',
    '训练随机种子与评估回合方差分离：须汇报多个独立训练种子（train seeds）间方差，不可拿单权重多次评估回合（eval episodes）方差替代。',
    'CTDE 执行期观测隔离与流式遍数：核查分散执行期未偷用集中训练全局状态；在线流式学习须写清真单遍（1-pass）还是多遍回放。',
  ]),
  'trust-privacy-unlearning': freezeSubtrackCard('trust-privacy-unlearning', '对抗鲁棒、隐私保护与机器遗忘（Trustworthy / Privacy / Unlearning）', '涉及对抗鲁棒防御、差分隐私/防记忆或机器遗忘（machine unlearning）的课题', [
    '自适应白盒攻击排除梯度掩码：鲁棒防御须经知晓防御机制的自适应白盒或无梯度攻击检验，排除梯度掩码（gradient masking）假象。',
    '直接输出泄漏核查：隐私或知识擦除主张不能仅看表征投影不可分，须核查改写提问、前缀续写或成员推断下的直接输出泄漏。',
    '从头重训基准与近邻样本保留：机器遗忘须对照剔除数据从头重训（retrain parity），并核查与遗忘集相近的保留样本是否被连带误伤。',
  ]),
});

export const VALID_DESIGN_RATIONALE_TYPES = Object.freeze(new Set(['theoretical', 'diagnostic', 'heuristic']));
export const VALID_OUTCOME_KINDS = Object.freeze(
  new Set(['positive', 'neutral_tradeoff', 'clean_negative', 'honest_heuristic', 'partial_domain_gain'])
);
export const VALID_CLAIM_TONES = Object.freeze(new Set(['observed', 'hypothesized', 'proved']));
export const VALID_REVIEWER_CORRECTION_TIERS = Object.freeze(
  new Set(['NONE', 'FIX_PRESENTATION', 'DOWNGRADE_CLAIM', 'NEEDS_MORE_EVIDENCE'])
);

const TONE_STRENGTH_RANK = Object.freeze({ observed: 1, hypothesized: 2, proved: 3 });

const BOILERPLATE_FUTURE_SCALE_RE =
  /(?:未来|后续|下一步|将来).{0,18}(?:扩大|扩展|增加|提升|放宽).{0,18}(?:模型|参数|数据|算力)(?:和|与|及|、)?(?:数据|模型|参数)?规模|\b(?:future\s+work.{0,28}scale\s+up\s+(?:model|data)|scaling\s+up\s+(?:the\s+)?model\s+and\s+data\s+(?:size|scale)\s+in\s+future\s+work)\b/i;

const VAGUE_NITPICK_RE =
  /(?:需要|建议|请|进一步|还需|应当)?(?:加强|丰富|完善|充实|深化)(?:一下)?实验|(?:补充|增加|多做)(?:更多|一些|若干)?消融(?:实验)?|(?:多跑|补充|增加|扩展到)(?:几个|更多|其他|若干)(?:数据集|基准|场景|任务)|实验(?:结果)?不够(?:充分|全面|扎实)|说服力不足|缺乏更多对比|\b(?:strengthen\s+(?:the\s+)?experiments?|add\s+more\s+(?:ablations?|datasets?|experiments?|baselines?)|run\s+(?:on\s+)?more\s+(?:datasets?|benchmarks?)|more\s+comprehensive\s+(?:evaluation|experiments?)|needs?\s+more\s+experiments?)\b/i;

const CONCRETE_CONTROL_MARKER_RE =
  /(?:[a-zA-Z_][a-zA-Z0-9_.-]*\s*(?:=|!=|<=|>=|<|>)\s*\S+|(?:固定|锁定|控制|保持|对齐|替换|切换|隔离|固定住)\s*[^\s，,。；;]{2,}|\b(?:fix(?:ing)?|lock(?:ing)?|control(?:ling)?\s+for|hold(?:ing)?\s+constant|replace|swap|isolate|under\s+matched)\b)/i;

function makeError(code, message) {
  return Object.assign(new Error(message), { code });
}

function cleanRigorText(raw, maxLen = 320) {
  if (raw === undefined || raw === null) return '';
  let text = String(raw);
  const home = os.homedir();
  if (home && home.length > 3) text = text.split(home).join('~');
  text = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length <= maxLen ? text : `${text.slice(0, maxLen - 1).trimEnd()}…`;
}

function resolveRigorThinkingMode(mode, fallback = 'standard') {
  const fb = typeof fallback === 'string' && fallback.trim() ? fallback.trim().toLowerCase() : 'standard';
  if (!Object.hasOwn(THINKING_MODE_RIGOR_PROFILES, fb)) {
    throw makeError('INVALID_THINKING_MODE', `Invalid fallback thinking mode "${fallback}" (expected "lite", "standard", or "ultra").`);
  }
  if (mode === undefined || mode === null) return fb;
  if (typeof mode !== 'string') {
    throw makeError('INVALID_THINKING_MODE', `--thinking-mode must be "lite", "standard", or "ultra" (got ${typeof mode}).`);
  }
  const norm = mode.trim().toLowerCase();
  if (!norm) return fb;
  if (!Object.hasOwn(THINKING_MODE_RIGOR_PROFILES, norm)) {
    throw makeError('INVALID_THINKING_MODE', `Unknown thinking mode "${mode}" (expected "lite", "standard", or "ultra").`);
  }
  return norm;
}

export function queryReviewerSubtrackChecklist(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const rawRole = Object.hasOwn(opts, 'role') ? safeOwnGet(opts, 'role') : 'res-reviewer';
  const normRole = String(rawRole ?? '').trim().replace(/^@+/, '').toLowerCase().replace(/-\d+$/, '');
  const rawSubtrack = safeOwnGet(opts, 'subtrack') ?? safeOwnGet(opts, 'tag') ?? '';
  const normTag = String(rawSubtrack ?? '').trim().toLowerCase();

  if (normRole !== 'res-reviewer' && normRole !== 'reviewer') {
    return {
      ok: true, scopedToReviewerOnly: true, activeForCaller: false, subtrack: normTag, checks: [],
      note: '细分赛道防漏微卡仅挂载于 @res-reviewer 按需核对，探索与研发角色零额外负担。',
    };
  }

  if (!normTag || normTag === 'list' || normTag === 'all') {
    return {
      ok: true, scopedToReviewerOnly: true, activeForCaller: true, subtrack: normTag || 'list',
      availableSubtracks: REVIEWER_SUBTRACK_IDS,
      ...(normTag === 'all' ? { cards: REVIEWER_SUBTRACK_IDS.map((id) => REVIEWER_SUBTRACK_CARDS[id]) } : {}),
      checks: [], materialityRule: REVIEWER_SUBTRACK_MATERIALITY_RULE,
    };
  }

  if (FORBIDDEN_OBJECT_KEYS.has(normTag) || !Object.hasOwn(REVIEWER_SUBTRACK_CARDS, normTag)) {
    throw makeError(
      'INVALID_REVIEWER_SUBTRACK',
      `Unknown reviewer subtrack "${rawSubtrack}" (expected one of: ${REVIEWER_SUBTRACK_IDS.join(', ')}, or "list"/"all").`
    );
  }

  const card = REVIEWER_SUBTRACK_CARDS[normTag];
  return {
    ok: true, scopedToReviewerOnly: true, activeForCaller: true, subtrack: card.id, id: card.id,
    title: card.title, whenApplicable: card.whenApplicable, checks: [...card.checks], card,
    materialityRule: REVIEWER_SUBTRACK_MATERIALITY_RULE,
  };
}

export function evaluateExperimentalSetupCompleteness(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const thinkingMode = resolveRigorThinkingMode(safeOwnGet(opts, 'thinkingMode'), 'standard');
  const profile = THINKING_MODE_RIGOR_PROFILES[thinkingMode];
  const beatSota = Boolean(safeOwnGet(opts, 'beatSota'));
  const rawPhase = String(safeOwnGet(opts, 'phase') || '').trim().toLowerCase();
  const phase = beatSota || rawPhase === 'convergence' ? 'convergence' : 'exploration';

  const usesOraclePrior = safeOwnGet(opts, 'usesUnobservableOraclePrior') === true;
  const rawRationale = String(safeOwnGet(opts, 'designRationaleType') || '').trim().toLowerCase();
  if (rawRationale && !VALID_DESIGN_RATIONALE_TYPES.has(rawRationale)) {
    throw makeError(
      'INVALID_DESIGN_RATIONALE_TYPE',
      `Invalid designRationaleType "${rawRationale}" (expected "theoretical", "diagnostic", or "heuristic").`
    );
  }

  const honestHeuristicAccepted = !usesOraclePrior;
  const honestHeuristicNote =
    rawRationale === 'heuristic' && !usesOraclePrior
      ? '已坦诚标注为经验启发式（heuristic）设计：真实科研完全接纳诚实工程取舍，无需事后硬编伪数学理由。'
      : null;

  const findings = [];
  if (usesOraclePrior) {
    findings.push({
      code: 'ORACLE_PRIOR_LEAKAGE',
      dimension: 'design_honesty',
      message: '实验设计或超参依赖部署期不可观测的测试集真值/未来先验（ORACLE_PRIOR_LEAKAGE），违反防泄漏底线。',
    });
  }

  if (thinkingMode === 'lite') {
    return {
      ok: true, thinkingMode, phase, beatSota, modePolicy: 'explore_freely', blocking: false,
      complete: findings.length === 0, honestHeuristicAccepted, honestHeuristicNote,
      designRationaleType: rawRationale || null, flaggedCodes: findings.map((f) => f.code),
      issues: findings, advisories: findings.map((f) => f.message),
    };
  }

  const splitUnit = String(safeOwnGet(opts, 'splitUnit') || '').trim().toLowerCase();
  const claimScope = String(safeOwnGet(opts, 'generalizationClaimScope') || '').trim().toLowerCase();
  const isSampleSplit = splitUnit === 'sample' || splitUnit === 'random' || splitUnit === 'instance';
  const claimsHigherIsolation =
    /^(?:entity|cross[-_]?entity|unseen[-_]?entity|source|cross[-_]?source|cross[-_]?domain|ood|temporal|cross[-_]?time|future)/.test(claimScope);
  const entityClaimingTimeOrSource =
    splitUnit === 'entity' && /^(?:temporal|cross[-_]?time|future|source|cross[-_]?source)/.test(claimScope);

  if ((isSampleSplit && claimsHigherIsolation) || entityClaimingTimeOrSource) {
    findings.push({
      code: 'SPLIT_SCOPE_MISMATCH',
      dimension: 'split_independence',
      message: `数据切分粒度（splitUnit="${splitUnit}"）低于泛化主张范围（generalizationClaimScope="${claimScope}"）：样本随机切分不可直接宣称跨实体/跨源/跨时间泛化，请按对应隔离粒度切分或收窄主张范围。`,
    });
  }

  const rawCanonical = safeOwnGet(opts, 'canonicalTestCount');
  const rawEvaluated = safeOwnGet(opts, 'evaluatedCount');
  const rawAbstain = safeOwnGet(opts, 'abstainOrFailCount');
  const fullDenomReported = safeOwnGet(opts, 'fullDenominatorScoreReported');
  const abstainCount = rawAbstain !== undefined && rawAbstain !== null && rawAbstain !== '' ? Math.max(0, Number(rawAbstain) || 0) : 0;

  let denomShrinkage = false;
  if (rawCanonical !== undefined && rawCanonical !== null && rawCanonical !== '') {
    const canonicalCount = Number(rawCanonical);
    if (Number.isFinite(canonicalCount) && canonicalCount > 0) {
      const evaluatedCount =
        rawEvaluated !== undefined && rawEvaluated !== null && rawEvaluated !== '' ? Number(rawEvaluated) : canonicalCount;
      if (!Number.isFinite(evaluatedCount) || evaluatedCount < 0) {
        denomShrinkage = true;
      } else if (evaluatedCount < canonicalCount) {
        if (evaluatedCount + abstainCount < canonicalCount || fullDenomReported !== true) denomShrinkage = true;
      } else if (abstainCount > 0 && fullDenomReported === false) {
        denomShrinkage = true;
      }
    }
  } else if (abstainCount > 0 && fullDenomReported === false) {
    denomShrinkage = true;
  }

  if (denomShrinkage) {
    findings.push({
      code: 'IMPLICIT_DENOMINATOR_SHRINKAGE',
      dimension: 'denominator_integrity',
      message: '检出隐式评测分母缩水（IMPLICIT_DENOMINATOR_SHRINKAGE）：弃答、超时或格式解析失败样本必须显式披露并保留在锁定全分母（canonicalTestCount）中汇报总分。',
    });
  }

  const missingCostDimensions = [];
  if (safeOwnGet(opts, 'retriesAndHistoryAccounted') === false) missingCostDimensions.push('retriesAndHistoryAccounted');
  if (safeOwnGet(opts, 'savedSizeVsPeakRamSeparated') === false) missingCostDimensions.push('savedSizeVsPeakRamSeparated');
  if (safeOwnGet(opts, 'earlyCurveVsFinalSeparated') === false) missingCostDimensions.push('earlyCurveVsFinalSeparated');

  if (missingCostDimensions.length > 0) {
    findings.push({
      code: 'INCOMPLETE_FULL_CHAIN_COST_ACCOUNTING',
      dimension: 'full_chain_cost',
      missingCostDimensions,
      message: `全调用链成本账单尚未补齐（${missingCostDimensions.join(', ')}）：收敛对比时请计入重试与多轮上下文开销，区分静态权重体积与运行期峰值显存/内存，并区分前期收敛速度与最终收敛上限。`,
    });
  }

  const blocking = phase === 'convergence' && findings.length > 0;
  return {
    ok: !blocking, thinkingMode, phase, beatSota, modePolicy: profile.modePolicy, blocking,
    complete: findings.length === 0, honestHeuristicAccepted, honestHeuristicNote,
    designRationaleType: rawRationale || null, missingCostDimensions,
    flaggedCodes: findings.map((f) => f.code), issues: blocking ? findings : [],
    advisories: findings.map((f) => (phase === 'exploration' ? `【探索期非阻断提醒·收敛前补齐即可】${f.message}` : f.message)),
  };
}

export function evaluateTheoryRealityAlignment(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const rawPassed = safeOwnGet(opts, 'empiricalPassed') ?? safeOwnGet(opts, 'probePassed') ?? safeOwnGet(opts, 'passed');
  const rawDev =
    safeOwnGet(opts, 'assumptionDeviations') ?? safeOwnGet(opts, 'theoryDeviationNote') ?? safeOwnGet(opts, 'brokenAssumptions') ?? '';
  const deviationNote = Array.isArray(rawDev)
    ? cleanRigorText(rawDev.map((x) => cleanRigorText(x, 160)).filter(Boolean).join('；'), 320)
    : cleanRigorText(rawDev, 320);
  const hasDeviation = Boolean(deviationNote) || safeOwnGet(opts, 'assumptionsViolated') === true;

  const rawTone = String(safeOwnGet(opts, 'claimTone') || safeOwnGet(opts, 'claimStrength') || '').trim().toLowerCase();
  const isStrictProofClaim = safeOwnGet(opts, 'claimsStrictProof') === true || rawTone === 'proved' || rawTone === 'strict_proof';
  const strictBackingComplete =
    rawPassed === true && safeOwnGet(opts, 'varianceVerified') === true && safeOwnGet(opts, 'modifiedProofVerified') === true;
  const baseOut = {
    ok: true, principle: 'THEORY_GUIDES_EMPIRICAL_DECIDES', zeroComputeFix: true,
    computeCost: 0, hasAssumptionDeviations: hasDeviation, deviationNote,
  };

  if (rawPassed === false) {
    return {
      ...baseOut, status: 'EMPIRICAL_REALITY_FALSIFIED', verdict: 'EMPIRICAL_REALITY_FALSIFIED', keepMechanism: false,
      guidance: '理论引路，实测为王：无论原领域纸面公式多漂亮，真实微探针/实验已给出证伪结果；请果断认账淘汰或转入废案打捞箱改道，绝不用理想理论硬拗。',
    };
  }

  if (isStrictProofClaim && hasDeviation && !strictBackingComplete) {
    return {
      ...baseOut, status: 'DOWNGRADE_CLAIM', verdict: 'DOWNGRADE_CLAIM', correctionTier: 'DOWNGRADE_CLAIM',
      keepMechanism: rawPassed === true, suggestedClaimTone: rawPassed === true ? 'observed' : 'hypothesized',
      guidance: '0 算力分寸校准（DOWNGRADE_CLAIM）：离散实现/真实分布偏离了原定理严格前提且缺乏修正证明与方差支撑，不可宣称「已严格数学证明（proved）」；请将表述下调为「受该理论启发，在实测条件下观察到有效/推测机制成立」并如实披露假设偏差。',
    };
  }

  if (rawPassed === true) {
    return {
      ...baseOut, status: 'EMPIRICAL_WIN_VALIDATED', verdict: 'EMPIRICAL_WIN_VALIDATED',
      keepMechanism: true, deviationRecordedAsFinding: hasDeviation,
      suggestedClaimTone: hasDeviation && isStrictProofClaim ? 'observed' : rawTone || 'observed',
      guidance: hasDeviation
        ? `理论引路，实测为王（EMPIRICAL_WIN_VALIDATED）：真实实验已确认有效！绝不因现实代码与理想定理存在假设偏差（${deviationNote || '离散近似松弛'}）而否定成果——如实记录「为何偏离假设仍能奏效」本身就是高价值科学发现。`
        : '理论引路，实测为王（EMPIRICAL_WIN_VALIDATED）：跨界机制已通过真实实验/微探针正向验证，可推进收敛闭环。',
    };
  }

  return {
    ...baseOut, status: 'PENDING_EMPIRICAL_VERIFICATION', verdict: 'PENDING_EMPIRICAL_VERIFICATION', keepMechanism: true,
    guidance: '跨界理论候选已就绪（有假设近似偏差完全正常），请先跑 5 分钟微探针以真实实测信号一锤定音。',
  };
}

export function detectPercentagePointAmbiguity(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const rawBase = safeOwnGet(opts, 'baselinePct');
  const rawCurr = safeOwnGet(opts, 'currentPct');
  const rawRel = safeOwnGet(opts, 'reportedRelativeGainPct');
  const rawPp = safeOwnGet(opts, 'reportedPpDelta');
  const claimText = cleanRigorText(safeOwnGet(opts, 'claimText') || '', 320);

  const isNum = (v) => v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v));
  if (!isNum(rawBase) || !isNum(rawCurr)) {
    return { ambiguous: false, reasonCode: null, truePpDelta: null, trueRelativeGainPct: null, suggestion: null };
  }

  const base = Number(rawBase);
  const curr = Number(rawCurr);
  const truePpDelta = Number((curr - base).toFixed(4));
  const trueRelativeGainPct = base !== 0 ? Number((((curr - base) / Math.abs(base)) * 100).toFixed(4)) : null;
  const suggestion = `请区分绝对百分点（${truePpDelta >= 0 ? '+' : ''}${truePpDelta} pp）与相对变化率（${trueRelativeGainPct !== null ? `${trueRelativeGainPct >= 0 ? '+' : ''}${trueRelativeGainPct}%` : 'N/A'}），推荐并列汇报防歧义。`;
  const flag = (reasonCode) => ({ ambiguous: true, reasonCode, truePpDelta, trueRelativeGainPct, suggestion });

  if (isNum(rawPp) && Math.abs(Number(rawPp) - truePpDelta) > 0.15) return flag('PP_VS_RELATIVE_PCT_CONFUSED');
  if (isNum(rawRel) && trueRelativeGainPct !== null && Math.abs(Number(rawRel) - trueRelativeGainPct) > 0.25) {
    return flag('RELATIVE_PCT_MISMATCH');
  }
  if (isNum(rawRel) && !isNum(rawPp) && Math.abs(base) > 0 && Math.abs(base) <= 10 && Math.abs(Number(rawRel)) >= 20) {
    return flag('SMALL_BASE_RELATIVE_GAIN_WITHOUT_PP');
  }
  if (
    claimText && Math.abs(base - 100) > 1e-6 &&
    /(?:提升|提高|涨了|增长|下降|降低|gain(?:ed)?|improv(?:ed|ement)|drop(?:ped)?)\s*(?:了\s*)?[+-]?\d+(?:\.\d+)?\s*%/.test(claimText) &&
    !/(?:百分点|\bpp\b|percentage\s*points?|相对|relative)/i.test(claimText)
  ) {
    return flag('UNQUALIFIED_PERCENT_CLAIM');
  }

  return { ambiguous: false, reasonCode: null, truePpDelta, trueRelativeGainPct, suggestion: null };
}

export function validateConcreteEvidenceRequest(rawFixes) {
  const list = Array.isArray(rawFixes) ? rawFixes : rawFixes !== undefined && rawFixes !== null ? [rawFixes] : [];
  if (list.length === 0) {
    throw makeError(
      'VAGUE_REVIEW_NITPICK_FORBIDDEN',
      'NEEDS_MORE_EVIDENCE requires a concrete single-variable control experiment request; empty or vague requests are forbidden.'
    );
  }

  const normalizedFixes = [];
  for (const item of list) {
    let text = '';
    let controlVar = '';
    if (typeof item === 'string') {
      text = cleanRigorText(item, 320);
    } else if (isPlainObject(item)) {
      controlVar = cleanRigorText(safeOwnGet(item, 'controlVariable') || safeOwnGet(item, 'variable') || '', 120);
      const body = cleanRigorText(
        safeOwnGet(item, 'request') || safeOwnGet(item, 'experiment') || safeOwnGet(item, 'action') ||
          safeOwnGet(item, 'description') || safeOwnGet(item, 'question') || '',
        280
      );
      text = controlVar && body ? `[控制变量: ${controlVar}] ${body}` : body || controlVar;
    }

    if (!text || FORBIDDEN_OBJECT_KEYS.has(text)) {
      throw makeError('VAGUE_REVIEW_NITPICK_FORBIDDEN', 'Evidence request entry cannot be empty.');
    }

    const hasExplicitControlVar = Boolean(controlVar) && !VAGUE_NITPICK_RE.test(controlVar);
    const hasConcreteMarker = hasExplicitControlVar || CONCRETE_CONTROL_MARKER_RE.test(text);
    if (VAGUE_NITPICK_RE.test(text) && !hasConcreteMarker) {
      throw makeError(
        'VAGUE_REVIEW_NITPICK_FORBIDDEN',
        `Forbidden vague reviewer nitpick "${text}": @res-reviewer must specify an exact single control variable and falsifiable comparison instead of generic "加强实验 / 补充更多消融 / 多跑几个数据集" boilerplate.`
      );
    }
    if (text.length < 8 && !hasExplicitControlVar) {
      throw makeError(
        'VAGUE_REVIEW_NITPICK_FORBIDDEN',
        `Evidence request "${text}" is too vague; name the exact variable, baseline parity setting, or ablation control to isolate.`
      );
    }
    normalizedFixes.push(text);
  }

  return { ok: true, normalizedFixes };
}

export function evaluateObjectiveReviewerTriage(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const rawOutcome = String(safeOwnGet(opts, 'outcomeKind') || 'positive').trim().toLowerCase();
  if (!VALID_OUTCOME_KINDS.has(rawOutcome)) {
    throw makeError(
      'INVALID_REVIEW_OUTCOME_KIND',
      `Invalid outcomeKind "${rawOutcome}" (expected positive, neutral_tradeoff, clean_negative, honest_heuristic, or partial_domain_gain).`
    );
  }

  const examIntegrityOk = safeOwnGet(opts, 'examIntegrityOk') !== false;
  const leakageDetected = safeOwnGet(opts, 'leakageDetected') === true;
  const coreClaimInvalidated = safeOwnGet(opts, 'coreClaimInvalidated') === true;

  const rawAdvisories = Array.isArray(safeOwnGet(opts, 'advisoryNotes')) ? opts.advisoryNotes : [];
  const advisoryNotes = rawAdvisories.map((n) => cleanRigorText(n, 240)).filter((n) => n.length > 0 && !FORBIDDEN_OBJECT_KEYS.has(n));
  const formattedAdvisories = advisoryNotes.map((n) => (n.startsWith('[ADVISORY]') ? n : `[ADVISORY] ${n}`));

  const rawFixes = safeOwnGet(opts, 'fixes') ?? safeOwnGet(opts, 'evidenceRequests');
  if (rawFixes !== undefined && rawFixes !== null && (!Array.isArray(rawFixes) || rawFixes.length > 0)) {
    validateConcreteEvidenceRequest(rawFixes);
  }

  if (coreClaimInvalidated || !examIntegrityOk || leakageDetected) {
    const validatedFixes =
      coreClaimInvalidated || rawFixes !== undefined
        ? validateConcreteEvidenceRequest(rawFixes).normalizedFixes
        : [
            leakageDetected
              ? '[控制变量: data_split_isolation] 消除训练/评测信息泄漏并在锁定全量测试集上重测核心指标'
              : '[控制变量: canonical_test_set] 恢复锁定 canonicalTestCount 全量测试集完整性后重新核验结果',
          ];
    return {
      ok: true, verdict: 'NEEDS_MORE_EVIDENCE', correctionTier: 'NEEDS_MORE_EVIDENCE',
      promptBiasGuard: 'IMPARTIAL_NO_NITPICK', outcomeKind: rawOutcome, blocking: true,
      zeroComputeFix: false, computeCost: 1, requiresExperimentRerun: true,
      concreteFixes: validatedFixes, advisoryNotes, formattedAdvisories,
    };
  }

  const pctSource = isPlainObject(safeOwnGet(opts, 'percentageCheck')) ? opts.percentageCheck : opts;
  const ppCheck = detectPercentagePointAmbiguity(pctSource);
  const missingUnits =
    safeOwnGet(opts, 'missingTableUnitsOrDirections') === true || safeOwnGet(opts, 'tableUnitsAndDirectionsComplete') === false;
  const mixedRow = safeOwnGet(opts, 'mixedConfigInSingleRow') === true;
  const extraPres = (Array.isArray(safeOwnGet(opts, 'presentationIssues')) ? opts.presentationIssues : [])
    .map((x) => cleanRigorText(x, 220))
    .filter(Boolean);

  const presentationFixes = [];
  if (ppCheck.ambiguous && ppCheck.suggestion) presentationFixes.push(ppCheck.suggestion);
  if (missingUnits) presentationFixes.push('补齐表格各指标量纲单位与优劣方向标记（↑ / ↓）及误差条口径（如 ±std / 95% CI）。');
  if (mixedRow) presentationFixes.push('拆分同一表格行中混拼的不同训练预算/配置结果，确保同行指标出自同一冻结运行。');
  presentationFixes.push(...extraPres);

  const rawClaimTone = String(safeOwnGet(opts, 'claimTone') || '').trim().toLowerCase();
  if (rawClaimTone && !VALID_CLAIM_TONES.has(rawClaimTone)) {
    throw makeError('INVALID_CLAIM_TONE', `Invalid claimTone "${rawClaimTone}" (expected "observed", "hypothesized", or "proved").`);
  }
  const rawSupportedTone = String(safeOwnGet(opts, 'supportedClaimTone') || '').trim().toLowerCase();
  if (rawSupportedTone && !VALID_CLAIM_TONES.has(rawSupportedTone)) {
    throw makeError('INVALID_CLAIM_TONE', `Invalid supportedClaimTone "${rawSupportedTone}" (expected "observed", "hypothesized", or "proved").`);
  }

  const toneOverreach =
    Boolean(rawClaimTone && rawSupportedTone) && TONE_STRENGTH_RANK[rawClaimTone] > TONE_STRENGTH_RANK[rawSupportedTone];
  const futureWorkText = cleanRigorText(safeOwnGet(opts, 'futureWorkText') || safeOwnGet(opts, 'limitationText') || '', 320);
  const concreteBoundary = cleanRigorText(safeOwnGet(opts, 'concreteBoundary') || '', 240);
  const boilerplateFutureWorkDetected = BOILERPLATE_FUTURE_SCALE_RE.test(futureWorkText) && !concreteBoundary;
  const claimOverreach = safeOwnGet(opts, 'claimOverreach') === true || toneOverreach || boilerplateFutureWorkDetected;

  const claimCalibrationFixes = [];
  if (toneOverreach || safeOwnGet(opts, 'claimOverreach') === true) {
    const targetTone = rawSupportedTone || 'observed';
    claimCalibrationFixes.push(
      `0 算力校准结论语气至 "${targetTone}"（严格区分「本次条件下观察到 observed」「推测机制解释 hypothesized」与「假设下已理论证明 proved」），无需补跑实验。`
    );
  }
  if (boilerplateFutureWorkDetected) {
    claimCalibrationFixes.push('替换空泛套话「未来扩大模型和数据规模」，改为具体写明本次实测观察到的适用前提与收益消失/反转边界。');
  }

  const baseZeroCompute = {
    ok: true, promptBiasGuard: 'IMPARTIAL_NO_NITPICK', outcomeKind: rawOutcome,
    blocking: false, zeroComputeFix: true, computeCost: 0, requiresExperimentRerun: false,
    percentagePointCheck: ppCheck, advisoryNotes, formattedAdvisories,
  };

  if (claimOverreach) {
    return {
      ...baseZeroCompute, verdict: 'DOWNGRADE_CLAIM', correctionTier: 'DOWNGRADE_CLAIM',
      activeTiers: presentationFixes.length > 0 ? ['DOWNGRADE_CLAIM', 'FIX_PRESENTATION'] : ['DOWNGRADE_CLAIM'],
      recommendedClaimTone: rawSupportedTone || 'observed', boilerplateFutureWorkDetected,
      claimCalibrationFixes, presentationFixes,
    };
  }

  if (presentationFixes.length > 0) {
    return {
      ...baseZeroCompute, verdict: 'FIX_PRESENTATION', correctionTier: 'FIX_PRESENTATION',
      activeTiers: ['FIX_PRESENTATION'], presentationFixes,
    };
  }

  return {
    ...baseZeroCompute, verdict: 'PASS', correctionTier: 'NONE', activeTiers: [],
    neutralOrNegativeRespected: rawOutcome !== 'positive',
  };
}

export const VALID_ABLATION_ROLES = Object.freeze(
  new Set([
    'full_champion',
    'remove_component',
    'design_choice',
    'iso_capacity_replace',
    'stepwise_or_interaction',
    'auxiliary_analysis',
  ])
);

export const COMPONENT_PRUNING_DEFAULTS = Object.freeze({
  occamNoiseToleranceUnit: 0.0015,
  occamNoiseTolerancePctScale: 0.15,
  worstSliceGuardMultiplier: 2.0,
});

export function resolveEffectiveOccamTolerance({ fullScore = 0, std = 0, occamTolerance } = {}) {
  if (occamTolerance !== undefined && occamTolerance !== null && occamTolerance !== '') {
    const num = Number(occamTolerance);
    if (Number.isFinite(num) && num >= 0) return num;
  }
  const numStd = Number(std);
  const baseScaleTol =
    Math.abs(Number(fullScore) || 0) > 2.0
      ? COMPONENT_PRUNING_DEFAULTS.occamNoiseTolerancePctScale
      : COMPONENT_PRUNING_DEFAULTS.occamNoiseToleranceUnit;
  if (Number.isFinite(numStd) && numStd > 0) return Math.max(baseScaleTol, 0.5 * numStd);
  return baseScaleTol;
}

export function inventoryChampionComponents({ champion = null, rounds = [], blackboard = null } = {}) {
  const explicitRaw =
    (isPlainObject(champion) && Array.isArray(safeOwnGet(champion, 'components')) && champion.components) ||
    (isPlainObject(blackboard) && Array.isArray(safeOwnGet(blackboard, 'componentInventory')) && blackboard.componentInventory) ||
    null;
  if (Array.isArray(explicitRaw) && explicitRaw.length > 0) {
    const norm = [];
    for (let i = 0; i < explicitRaw.length; i++) {
      const item = explicitRaw[i];
      if (typeof item === 'string' && item.trim()) {
        norm.push({ componentId: `COMP-${i + 1}`, label: cleanRigorText(item, 120), originRoundId: champion?.roundId || 'r01', site: '', codeAnchor: '' });
      } else if (isPlainObject(item)) {
        const cid = cleanRigorText(safeOwnGet(item, 'componentId') || safeOwnGet(item, 'id') || `COMP-${i + 1}`, 40);
        const label = cleanRigorText(safeOwnGet(item, 'label') || safeOwnGet(item, 'name') || safeOwnGet(item, 'title') || cid, 140);
        norm.push({
          componentId: cid,
          label,
          originRoundId: cleanRigorText(safeOwnGet(item, 'originRoundId') || safeOwnGet(item, 'roundId') || champion?.roundId || 'r01', 20),
          site: cleanRigorText(safeOwnGet(item, 'site') || '', 80),
          codeAnchor: cleanRigorText(safeOwnGet(item, 'codeAnchor') || '', 160),
        });
      }
    }
    return { components: norm, componentCount: norm.length, multiComponent: norm.length >= 2 };
  }

  const safeRounds = (Array.isArray(rounds) ? rounds : []).filter(isPlainObject);
  const byRoundId = new Map();
  for (const r of safeRounds) {
    const rid = String(safeOwnGet(r, 'roundId') || '').trim();
    if (rid) byRoundId.set(rid, r);
  }
  const startId = String(safeOwnGet(champion, 'roundId') || (safeRounds[safeRounds.length - 1]?.roundId ?? '')).trim();
  const chain = [];
  const visited = new Set();
  let curId = startId;
  while (curId && curId.toUpperCase() !== 'R0' && !visited.has(curId) && byRoundId.has(curId)) {
    visited.add(curId);
    const r = byRoundId.get(curId);
    chain.unshift(r);
    curId = String(safeOwnGet(r, 'parent') || 'R0').trim();
  }
  const components = [];
  const seenKeys = new Set();
  for (const r of chain) {
    const kind = String(safeOwnGet(r, 'kind') || 'explore').trim().toLowerCase();
    if (/^(?:lean-down|ablation|stress|scaling|multiseed)$/.test(kind)) continue;
    const rid = String(safeOwnGet(r, 'roundId') || '').trim();
    const site = cleanRigorText(safeOwnGet(r, 'site') || 'core', 80);
    const op = cleanRigorText(safeOwnGet(r, 'operator') || 'local_mutation', 40);
    const key = `${site}::${rid}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      components.push({
        componentId: `COMP-${components.length + 1}`,
        label: cleanRigorText(safeOwnGet(r, 'componentLabel') || safeOwnGet(r, 'summary') || `${site} (${op})`, 140),
        originRoundId: rid,
        site,
        operator: op,
        codeAnchor: cleanRigorText(safeOwnGet(r, 'codeAnchor') || '', 160),
      });
    }
    const donors = Array.isArray(safeOwnGet(r, 'donors')) ? r.donors : [];
    for (const d of donors) {
      const dStr = cleanRigorText(d, 64);
      if (dStr && !seenKeys.has(`donor::${dStr}`)) {
        seenKeys.add(`donor::${dStr}`);
        components.push({
          componentId: `COMP-${components.length + 1}`,
          label: `融合供体组件 ${dStr}`,
          originRoundId: rid,
          site: `donor:${dStr}`,
          operator: 'compatible_crossover',
          codeAnchor: '',
        });
      }
    }
  }
  return { components, componentCount: components.length, multiComponent: components.length >= 2 };
}

export function evaluateComponentPruningSweep({
  fullScore,
  fullWorstSlice = null,
  higherIsBetter = true,
  std = 0,
  occamTolerance,
  components = [],
  branches = [],
} = {}) {
  const numFull = Number(fullScore);
  if (!Number.isFinite(numFull)) {
    throw makeError('INVALID_PRUNING_FULL_SCORE', `evaluateComponentPruningSweep requires a finite "fullScore" (got "${fullScore}").`);
  }
  const dir = higherIsBetter !== false ? 1 : -1;
  const tol = resolveEffectiveOccamTolerance({ fullScore: numFull, std, occamTolerance });
  const sliceTol = tol * COMPONENT_PRUNING_DEFAULTS.worstSliceGuardMultiplier;
  const numFullSlice = fullWorstSlice !== null && fullWorstSlice !== undefined && Number.isFinite(Number(fullWorstSlice)) ? Number(fullWorstSlice) : null;

  const compList = (Array.isArray(components) ? components : []).map((c, idx) =>
    typeof c === 'string'
      ? { componentId: c.trim() || `COMP-${idx + 1}`, label: cleanRigorText(c, 120), originRoundId: '', site: '' }
      : {
          componentId: cleanRigorText(safeOwnGet(c, 'componentId') || safeOwnGet(c, 'id') || `COMP-${idx + 1}`, 40),
          label: cleanRigorText(safeOwnGet(c, 'label') || safeOwnGet(c, 'name') || `COMP-${idx + 1}`, 120),
          originRoundId: cleanRigorText(safeOwnGet(c, 'originRoundId') || '', 24),
          site: cleanRigorText(safeOwnGet(c, 'site') || '', 80),
        }
  );
  const resolveCompAlias = (tok) => {
    const low = String(tok || '').trim().toLowerCase();
    const hit = compList.find((c) => c.componentId.toLowerCase() === low || (c.originRoundId && (c.originRoundId.toLowerCase() === low || `comp-${c.originRoundId.toLowerCase()}` === low)) || (c.site && c.site.toLowerCase() === low));
    return hit ? hit.componentId : tok;
  };
  const totalComps = Math.max(compList.length, 1);

  const normBranches = (Array.isArray(branches) ? branches : []).filter(isPlainObject).map((b, idx) => {
    const branchId = cleanRigorText(safeOwnGet(b, 'branchId') || safeOwnGet(b, 'id') || `b${idx + 1}`, 32);
    const score = Number(safeOwnGet(b, 'primaryMetric') ?? safeOwnGet(b, 'score'));
    if (!Number.isFinite(score)) throw makeError('INVALID_PRUNING_BRANCH_SCORE', `Pruning branch "${branchId}" lacks finite primaryMetric.`);
    const rawStripped = safeOwnGet(b, 'strippedComponents') ?? safeOwnGet(b, 'prunedComponents') ?? [];
    const stripped = (Array.isArray(rawStripped) ? rawStripped : String(rawStripped).split(','))
      .map((s) => resolveCompAlias(cleanRigorText(s, 48)))
      .filter(Boolean);
    const wsRaw = safeOwnGet(b, 'worstSlice') ?? safeOwnGet(b.metrics, 'worstSlice');
    const ws = wsRaw !== undefined && wsRaw !== null && Number.isFinite(Number(wsRaw)) ? Number(wsRaw) : null;
    const costRatioRaw = Number(safeOwnGet(b, 'costRatio') ?? 1);
    const costRatio = Number.isFinite(costRatioRaw) && costRatioRaw > 0 ? costRatioRaw : Math.max(0.2, 1 - (stripped.length / (totalComps + 1)) * 0.5);
    const favDelta = (score - numFull) * dir;
    const favSliceDelta = numFullSlice !== null && ws !== null ? (ws - numFullSlice) * dir : 0;
    return {
      branchId,
      label: cleanRigorText(safeOwnGet(b, 'label') || (stripped.length > 0 ? `Pruned (-${stripped.join(',')})` : 'Full Unpruned'), 140),
      strippedComponents: stripped,
      retainedCount: Math.max(0, totalComps - stripped.length),
      primaryMetric: score,
      worstSlice: ws,
      costRatio,
      complexitySavedRatio: Math.max(0, Math.min(0.95, 1 - costRatio)),
      favorableDeltaVsFull: Number(favDelta.toFixed(6)),
      favorableWorstSliceDelta: Number(favSliceDelta.toFixed(6)),
    };
  });

  const componentVerdicts = compList.map((c) => {
    const single = normBranches.find((b) => b.strippedComponents.length === 1 && b.strippedComponents[0] === c.componentId);
    if (!single) {
      return { ...c, testedAlone: false, verdict: 'ESSENTIAL', favorableDeltaWhenRemoved: null, actionZh: '未单独剥离实测，暂按核心组件保留' };
    }
    const dMain = single.favorableDeltaVsFull;
    const dSlice = single.favorableWorstSliceDelta;
    if (dMain >= 0 && dSlice >= -tol) {
      return { ...c, testedAlone: true, verdict: 'NEGATIVE_DRAG', favorableDeltaWhenRemoved: dMain, actionZh: '剥离后主指标反升或持平，属负累赘必砍组件' };
    }
    if (dMain >= -tol && dSlice >= -sliceTol) {
      return { ...c, testedAlone: true, verdict: 'REDUNDANT_BLOAT', favorableDeltaWhenRemoved: dMain, actionZh: '剥离后波动处于随机噪声带内，建议按奥卡姆剃刀裁剪精简' };
    }
    return { ...c, testedAlone: true, verdict: 'ESSENTIAL', favorableDeltaWhenRemoved: dMain, actionZh: '剥离后指标显著下滑，属核心正贡献必留组件（晋升论文创新点主张）' };
  });

  const negativeDragIds = new Set(componentVerdicts.filter((v) => v.verdict === 'NEGATIVE_DRAG').map((v) => v.componentId));
  const redundantIds = new Set(componentVerdicts.filter((v) => v.verdict === 'REDUNDANT_BLOAT').map((v) => v.componentId));
  const essentialComponents = componentVerdicts.filter((v) => v.verdict === 'ESSENTIAL');

  const fullEntry = {
    branchId: 'full',
    label: 'Full Unpruned (剪枝前完整原分支)',
    strippedComponents: [],
    retainedCount: totalComps,
    primaryMetric: numFull,
    worstSlice: numFullSlice,
    costRatio: 1,
    complexitySavedRatio: 0,
    favorableDeltaVsFull: 0,
    favorableWorstSliceDelta: 0,
  };
  const allCandidates = [...normBranches, ...(normBranches.some((b) => b.strippedComponents.length === 0) ? [] : [fullEntry])].map((b) => {
    const strippedSet = new Set(b.strippedComponents);
    const strippedEssCount = essentialComponents.filter((e) => strippedSet.has(e.componentId)).length;
    const retainedDragCount = [...negativeDragIds].filter((id) => !strippedSet.has(id)).length;
    const strippedBloatCount = [...redundantIds].filter((id) => strippedSet.has(id)).length + [...negativeDragIds].filter((id) => strippedSet.has(id)).length;
    const withinNoiseAndValid = b.favorableDeltaVsFull >= -tol && b.favorableWorstSliceDelta >= -sliceTol && strippedEssCount === 0;
    const occamBonus = withinNoiseAndValid ? tol * (0.6 * strippedBloatCount + 0.5 * b.complexitySavedRatio) : 0;
    const dragPenalty = retainedDragCount * tol * 0.8;
    const slicePenalty = b.favorableWorstSliceDelta < -sliceTol ? Math.abs(b.favorableWorstSliceDelta) : 0;
    const paretoScore = Number((b.favorableDeltaVsFull + occamBonus - dragPenalty - slicePenalty).toFixed(6));
    return { ...b, withinNoiseAndValid, retainedDragCount, strippedBloatCount, paretoScore };
  });

  const rankedBranches = [...allCandidates].sort((a, b) => b.paretoScore - a.paretoScore || b.favorableDeltaVsFull - a.favorableDeltaVsFull || a.retainedCount - b.retainedCount);
  const peakScoreBranch = [...allCandidates].sort((a, b) => b.favorableDeltaVsFull - a.favorableDeltaVsFull || a.retainedCount - b.retainedCount)[0];
  const recommendedBranch = rankedBranches[0];

  return {
    ok: true,
    higherIsBetter: higherIsBetter !== false,
    effectiveTolerance: tol,
    componentVerdicts,
    essentialComponents,
    prunedComponentIds: [...negativeDragIds, ...redundantIds],
    negativeDragIds: [...negativeDragIds],
    redundantBloatIds: [...redundantIds],
    recommendedBranch,
    peakScoreBranch,
    rankedBranches,
  };
}

export function validateObjectiveClaimAblationPlan({
  claims = [],
  variants = [],
  fullScore = null,
  higherIsBetter = true,
  std = 0,
  occamTolerance,
  checkResults = false,
} = {}) {
  const cleanClaims = (Array.isArray(claims) ? claims : []).filter(isPlainObject).map((c, idx) => {
    const claimId = cleanRigorText(safeOwnGet(c, 'claimId') || safeOwnGet(c, 'id') || `C${idx + 1}`, 24).toUpperCase();
    return {
      claimId,
      title: cleanRigorText(safeOwnGet(c, 'title') || safeOwnGet(c, 'claimTitle') || claimId, 180),
      methodSection: cleanRigorText(safeOwnGet(c, 'methodSection') || `§3.${idx + 1}`, 32),
      codeAnchor: cleanRigorText(safeOwnGet(c, 'codeAnchor') || '', 160),
      componentIds: (Array.isArray(safeOwnGet(c, 'componentIds')) ? c.componentIds : [claimId]).map((x) => cleanRigorText(x, 40)).filter(Boolean),
      hasExtraParamsOrBudget: Boolean(safeOwnGet(c, 'hasExtraParamsOrBudget')),
      targetMetrics: (Array.isArray(safeOwnGet(c, 'targetMetrics')) ? c.targetMetrics : ['primary']).map((x) => cleanRigorText(x, 48)).filter(Boolean),
    };
  });
  if (cleanClaims.length === 0) {
    throw makeError('EMPTY_INNOVATION_CLAIMS', 'Claim-aligned ablation plan requires at least 1 core innovation claim (e.g. C1).');
  }

  const cleanVariants = (Array.isArray(variants) ? variants : []).filter(isPlainObject).map((v, idx) => {
    const branchId = cleanRigorText(safeOwnGet(v, 'branchId') || safeOwnGet(v, 'id') || `b${idx + 1}`, 32);
    const rawRole = String(safeOwnGet(v, 'ablationRole') || safeOwnGet(v, 'role') || 'remove_component').trim().toLowerCase();
    if (!VALID_ABLATION_ROLES.has(rawRole)) {
      throw makeError('INVALID_ABLATION_ROLE', `Variant "${branchId}" has unknown ablationRole "${rawRole}" (expected ${[...VALID_ABLATION_ROLES].join(', ')}).`);
    }
    const rawClaimField = safeOwnGet(v, 'claimIds') ?? safeOwnGet(v, 'claimId') ?? (rawRole === 'auxiliary_analysis' ? 'AUX' : '');
    const claimRefs = (Array.isArray(rawClaimField) ? rawClaimField : String(rawClaimField).split(/[+,;/\s]+/))
      .map((s) => cleanRigorText(s, 24).toUpperCase())
      .filter(Boolean);
    const effectiveRefs = claimRefs.length > 0 ? claimRefs : rawRole === 'full_champion' ? ['ALL'] : ['AUX'];
    const paperRowLabel = cleanRigorText(
      safeOwnGet(v, 'paperRowLabel') || safeOwnGet(v, 'label') || `${rawRole === 'remove_component' ? 'w/o ' : ''}[${effectiveRefs.join('+')}] ${branchId}`,
      140
    );
    const sectionGroup =
      rawRole === 'full_champion'
        ? 'Ours (Final Pruned)'
        : rawRole === 'stepwise_or_interaction' || (effectiveRefs.length > 1 && !effectiveRefs.includes('AUX'))
          ? 'Synergy & Stepwise Progression'
          : effectiveRefs[0] === 'AUX' || rawRole === 'auxiliary_analysis'
            ? 'Design Choices & Sensitivity Analysis'
            : `Claim ${effectiveRefs[0]}`;
    const rawScore = safeOwnGet(v, 'primaryMetric') ?? safeOwnGet(v, 'score');
    const primaryMetric = rawScore !== undefined && rawScore !== null && rawScore !== '' && Number.isFinite(Number(rawScore)) ? Number(rawScore) : null;
    const rawCost = Number(safeOwnGet(v, 'costRatio') ?? 1);
    return {
      branchId,
      ablationRole: rawRole,
      claimRefs: effectiveRefs,
      paperRowLabel,
      sectionGroup,
      rqLabel: cleanRigorText(safeOwnGet(v, 'rqLabel') || (effectiveRefs[0] !== 'AUX' && effectiveRefs[0] !== 'ALL' ? `RQ-${effectiveRefs[0]}` : 'RQ-Analysis'), 32),
      primaryMetric,
      costRatio: Number.isFinite(rawCost) && rawCost > 0 ? rawCost : 1,
    };
  });

  const uncoveredClaims = [];
  const isoCapacityAdvisories = [];
  for (const c of cleanClaims) {
    const covering = cleanVariants.filter((v) => v.ablationRole !== 'full_champion' && v.claimRefs.includes(c.claimId));
    if (covering.length === 0) uncoveredClaims.push(c.claimId);
    if (c.hasExtraParamsOrBudget && !covering.some((v) => v.ablationRole === 'iso_capacity_replace')) {
      isoCapacityAdvisories.push(`Claim ${c.claimId} 引入了额外参数或算力预算，建议按需补充 1 项等容量/最简平庸替代变体（iso_capacity_replace）排除容量混杂。`);
    }
  }

  const selfDefeatingSubsets = [];
  const betterDesignCandidates = [];
  const weakClaims = [];
  const hasFull = fullScore !== null && fullScore !== undefined && fullScore !== '' && Number.isFinite(Number(fullScore));
  const numFull = hasFull ? Number(fullScore) : null;
  const tol = resolveEffectiveOccamTolerance({ fullScore: numFull ?? 0, std, occamTolerance });
  const dir = higherIsBetter !== false ? 1 : -1;

  if ((checkResults || cleanVariants.some((v) => v.primaryMetric !== null)) && numFull !== null) {
    for (const v of cleanVariants) {
      if (v.primaryMetric === null || v.ablationRole === 'full_champion') continue;
      const favDelta = (v.primaryMetric - numFull) * dir;
      v.deltaVsFull = Number((v.primaryMetric - numFull).toFixed(6));
      v.favorableDeltaVsFull = Number(favDelta.toFixed(6));
      if (['remove_component', 'iso_capacity_replace', 'stepwise_or_interaction'].includes(v.ablationRole) && favDelta > tol) {
        selfDefeatingSubsets.push({
          branchId: v.branchId,
          paperRowLabel: v.paperRowLabel,
          ablationRole: v.ablationRole,
          primaryMetric: v.primaryMetric,
          fullScore: numFull,
          favorableDeltaVsFull: v.favorableDeltaVsFull,
        });
      } else if (['design_choice', 'auxiliary_analysis'].includes(v.ablationRole) && favDelta > tol && v.costRatio <= 1.05) {
        betterDesignCandidates.push({
          branchId: v.branchId,
          paperRowLabel: v.paperRowLabel,
          primaryMetric: v.primaryMetric,
          costRatio: v.costRatio,
          favorableDeltaVsFull: v.favorableDeltaVsFull,
        });
      }
    }
    for (const c of cleanClaims) {
      const direct = cleanVariants.filter(
        (v) => v.primaryMetric !== null && ['remove_component', 'iso_capacity_replace'].includes(v.ablationRole) && v.claimRefs.includes(c.claimId)
      );
      if (direct.length > 0 && direct.every((v) => Math.abs(v.favorableDeltaVsFull ?? 0) <= tol)) {
        weakClaims.push(c.claimId);
      }
    }
  }

  const ok = uncoveredClaims.length === 0 && selfDefeatingSubsets.length === 0;
  return {
    ok,
    code: uncoveredClaims.length > 0 ? 'UNCOVERED_INNOVATION_CLAIM' : selfDefeatingSubsets.length > 0 ? 'ABLATION_SUBSET_OUTPERFORMS_CHAMPION' : 'CLAIM_ABLATION_ALIGNED',
    effectiveTolerance: tol,
    claimCount: cleanClaims.length,
    variantCount: cleanVariants.length,
    claims: cleanClaims,
    variants: cleanVariants,
    uncoveredClaims,
    selfDefeatingSubsets,
    betterDesignCandidates,
    weakClaims,
    isoCapacityAdvisories,
  };
}

function coerceCliBool(v, flagName) {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  throw makeError('INVALID_BOOLEAN_FLAG', `Invalid boolean value "${v}" for --${flagName}.`);
}

function coerceCliItems(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (Array.isArray(v)) return v;
  const s = String(v).trim();
  if (!s) return [];
  if (s.startsWith('[') || s.startsWith('{')) {
    const parsed = JSON.parse(s);
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  return [s];
}

const RIGOR_STR_FLAG_MAP = Object.freeze([
  ['phase', ['phase']], ['subtrack', ['subtrack', 'tag']], ['role', ['role']], ['splitUnit', ['split-unit']],
  ['generalizationClaimScope', ['claim-scope', 'generalization-claim-scope']],
  ['evaluatedCount', ['evaluated-count']], ['abstainOrFailCount', ['abstain-count', 'abstain-or-fail-count']],
  ['designRationaleType', ['design-rationale', 'design-rationale-type']],
  ['theoryDeviationNote', ['theory-deviation-note']], ['outcomeKind', ['outcome-kind']],
  ['baselinePct', ['baseline-pct']], ['currentPct', ['current-pct']],
  ['reportedRelativeGainPct', ['reported-relative-gain-pct']], ['reportedPpDelta', ['reported-pp-delta']],
  ['claimText', ['claim-text']], ['claimTone', ['claim-tone']], ['supportedClaimTone', ['supported-claim-tone']],
  ['futureWorkText', ['future-work-text']], ['concreteBoundary', ['concrete-boundary']],
]);
const RIGOR_BOOL_FLAG_MAP = Object.freeze([
  ['fullDenominatorScoreReported', ['full-denominator-reported', 'full-denominator-score-reported']],
  ['retriesAndHistoryAccounted', ['retries-accounted', 'retries-and-history-accounted']],
  ['savedSizeVsPeakRamSeparated', ['peak-ram-separated', 'saved-size-vs-peak-ram-separated']],
  ['earlyCurveVsFinalSeparated', ['curve-vs-final-separated', 'early-curve-vs-final-separated']],
  ['usesUnobservableOraclePrior', ['uses-oracle-prior', 'uses-unobservable-oracle-prior']],
  ['empiricalPassed', ['empirical-passed', 'probe-passed', 'passed']],
  ['assumptionsViolated', ['assumptions-violated']], ['claimsStrictProof', ['claims-strict-proof']],
  ['varianceVerified', ['variance-verified']], ['modifiedProofVerified', ['modified-proof-verified']],
  ['examIntegrityOk', ['exam-integrity-ok']], ['leakageDetected', ['leakage-detected']],
  ['coreClaimInvalidated', ['core-claim-invalidated']],
  ['missingTableUnitsOrDirections', ['missing-table-units', 'missing-table-units-or-directions']],
  ['mixedConfigInSingleRow', ['mixed-config-row', 'mixed-config-in-single-row']], ['claimOverreach', ['claim-overreach']],
]);

export function runExperimentalRigorCheck(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const flags = isPlainObject(safeOwnGet(opts, 'flags')) ? opts.flags : {};
  const filePayload = isPlainObject(safeOwnGet(opts, 'filePayload')) ? opts.filePayload : {};
  const merged = Object.create(null);
  for (const src of [filePayload, opts]) {
    for (const k of Object.keys(src)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && k !== 'flags' && k !== 'filePayload') merged[k] = src[k];
    }
  }
  const pickFlag = (names) => { for (const n of names) { if (Object.hasOwn(flags, n) && flags[n] !== undefined) return flags[n]; } return undefined; };
  merged.thinkingMode = pickFlag(['thinking-mode', 'thinking', 'mode']) ?? merged.thinkingMode ?? opts.defaultThinkingMode ?? 'standard';
  const bsVal = coerceCliBool(pickFlag(['beat-sota']), 'beat-sota') ?? merged.beatSota ?? opts.defaultBeatSota;
  if (bsVal !== undefined) merged.beatSota = bsVal;
  const canonCnt = pickFlag(['canonical-test-count']) ?? merged.canonicalTestCount ?? opts.defaultCanonicalTestCount;
  if (canonCnt !== undefined) merged.canonicalTestCount = canonCnt;
  for (const [field, names] of RIGOR_STR_FLAG_MAP) { const v = pickFlag(names); if (v !== undefined) merged[field] = v; }
  for (const [field, names] of RIGOR_BOOL_FLAG_MAP) { const v = coerceCliBool(pickFlag(names), names[0]); if (v !== undefined) merged[field] = v; }
  for (const [field, names] of [['assumptionDeviations', ['assumption-deviations']], ['advisoryNotes', ['advisory-notes', 'advisory']], ['fixes', ['fixes', 'evidence-requests']]]) {
    const v = coerceCliItems(pickFlag(names));
    if (v !== undefined) merged[field] = v;
  }

  const rawCheck = String(flags.check ?? merged.check ?? '').trim().toLowerCase();
  const aliasMap = {
    triage: 'reviewer-triage', reviewer_triage: 'reviewer-triage',
    theory: 'theory-reality', theory_reality: 'theory-reality',
    prune: 'pruning', component_pruning: 'pruning',
    ablation: 'claim-ablation', claim_ablation: 'claim-ablation',
  };
  let kind = aliasMap[rawCheck] || rawCheck;
  if (kind && !['setup', 'theory-reality', 'reviewer-triage', 'subtrack', 'pruning', 'claim-ablation'].includes(kind)) {
    throw makeError('INVALID_RIGOR_CHECK_KIND', `Unknown --check "${rawCheck}" (expected setup, theory-reality, reviewer-triage, subtrack, pruning, or claim-ablation).`);
  }
  if (!kind) {
    const hasAny = (keys) => keys.some((k) => merged[k] !== undefined && merged[k] !== null && merged[k] !== '');
    if (hasAny(['claims']) && hasAny(['variants'])) kind = 'claim-ablation';
    else if (hasAny(['fullScore']) && hasAny(['branches'])) kind = 'pruning';
    else if (hasAny(['outcomeKind', 'fixes', 'evidenceRequests', 'advisoryNotes', 'baselinePct', 'currentPct', 'claimOverreach', 'futureWorkText', 'coreClaimInvalidated', 'leakageDetected', 'examIntegrityOk', 'missingTableUnitsOrDirections', 'mixedConfigInSingleRow'])) kind = 'reviewer-triage';
    else if (hasAny(['empiricalPassed', 'probePassed', 'passed', 'claimsStrictProof', 'assumptionsViolated', 'modifiedProofVerified', 'assumptionDeviations', 'theoryDeviationNote'])) kind = 'theory-reality';
    else if (hasAny(['subtrack', 'tag']) && !hasAny(['splitUnit', 'generalizationClaimScope', 'evaluatedCount', 'abstainOrFailCount', 'fullDenominatorScoreReported', 'retriesAndHistoryAccounted', 'savedSizeVsPeakRamSeparated', 'earlyCurveVsFinalSeparated', 'designRationaleType', 'usesUnobservableOraclePrior'])) kind = 'subtrack';
    else kind = 'setup';
  }
  const resolvedMode = resolveRigorThinkingMode(merged.thinkingMode, 'standard');
  const topicMeta = merged.topicId ? { topicId: String(merged.topicId) } : {};
  const subChecklist = merged.subtrack ? queryReviewerSubtrackChecklist(merged) : null;
  if (kind === 'subtrack') {
    return { check: 'subtrack', ...topicMeta, thinkingMode: resolvedMode, rigorProfile: THINKING_MODE_RIGOR_PROFILES[resolvedMode], ...queryReviewerSubtrackChecklist(merged) };
  }
  const res =
    kind === 'pruning'
      ? evaluateComponentPruningSweep(merged)
      : kind === 'claim-ablation'
        ? validateObjectiveClaimAblationPlan(merged)
        : kind === 'theory-reality'
          ? evaluateTheoryRealityAlignment(merged)
          : kind === 'reviewer-triage'
            ? evaluateObjectiveReviewerTriage(merged)
            : evaluateExperimentalSetupCompleteness(merged);
  return { check: kind, ...topicMeta, ...res, ...(subChecklist ? { subtrackChecklist: subChecklist } : {}) };
}

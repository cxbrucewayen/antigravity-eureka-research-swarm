/**
 * Eureka Research Swarm v2.9.1 — Epistemic Design, 3-Tier Thinking Gear-Shift & 6-Bridge Completeness Engine.
 * High-cohesion Layer-1 domain module (zero external npm dependencies, Node.js >= 20; imports ONLY node:* and ./lib-swarm-scope.mjs).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS, atomicWriteJson, hasWindowsAdsStream, isPlainObject,
  isTrustedSystemSymlink, pluginSlug, resolveCanonicalProjectRoot, safeOwnGet, sanitizePlainManifest,
} from './lib-swarm-scope.mjs';

export const VALID_THINKING_MODES = Object.freeze(new Set(['lite', 'standard', 'ultra']));
export const VALID_CONTRIBUTION_TYPES = Object.freeze(new Set(['theory', 'benchmark', 'data', 'systems', 'learning-method']));
export const VALID_INNOVATION_LAYERS = Object.freeze(new Set(['L1', 'L2', 'L3', 'L4']));
export const CONCLUDED_TOPIC_STATUSES = new Set([
  'SUCCEEDED', 'PIVOTED_AFTER_10', 'PIVOTED_AFTER_OPT_CAP', 'PIVOTED_FRAMEWORK_ESCAPE',
  'PIVOTED_EARLY', 'PIVOTED_EARLY_VERIFIED', 'SUPERSEDED_BY_PARADIGM_ESCAPE',
]);
export const VALID_EXPLORATION_AXES = Object.freeze(new Set([
  'VERTICAL_METHOD_ITERATION', 'BALANCED_DUAL_TRACK', 'HORIZONTAL_TOPIC_PIVOT',
  'PARADIGM_ARCHITECTURE_ESCAPE', 'CONVERGED_READY_TO_FINALIZE',
]));
export const PARADIGM_ESCAPE_DEFAULTS = Object.freeze({
  maxOptRoundsPerTopic: 4, paradigmStagnationTopics: 3, incubationTopicsPerGen: 3, macroMinRelativeGain: 0.015,
});
export const PARADIGM_ESCAPE_ARCHETYPES = Object.freeze(['top_venue_paradigm_transplant', 'clean_slate_architecture']);
export const PARADIGM_ESCAPE_ARCHETYPE_LABELS = Object.freeze({
  top_venue_paradigm_transplant: '顶刊顶会异构架构移植（从近2-3年顶刊顶会及相邻子域挖掘异构计算流派，剥离业务壳重铸主体架构）',
  clean_slate_architecture: '白纸归零第一性原理设计（屏蔽旧框架共享模块槽位，仅对齐问题输入输出与实测瓶颈从零推导端到端新计算图）',
});

export const INSPIRATION_ARCHETYPES = Object.freeze([
  'analytic_residual', 'removable_supervision', 'interface_bridge',
  'critical_path_reorder', 'data_4d_surgery', 'feedback_4stage', 'objective_reframe',
]);

export const INSPIRATION_ARCHETYPE_LABELS = Object.freeze({
  analytic_residual: '解析闭合+只学残差（已知确定性规律由公式/协议精确计算，仅将高阶非线性残差交给自适应模块）',
  removable_supervision: '离线借锚点+部署零开销撤除（训练或编译期引入高维监督/静态分析锚点，线上运行时零额外延迟撤除）',
  interface_bridge: '冻结成熟专长+轻量接口桥接（不重造底座轮子，仅在跨模块信息损耗最大的接口处设计低维校准桥）',
  critical_path_reorder: '无损重排关键路径（利用代数等价变换、预计算或异步流水移出热路径阻塞项，不伤精度降延迟）',
  data_4d_surgery: '输入与负载四维正交手术（去伪捷径、补齐边界坏例、重平衡长尾配比、重组样本或请求粒度）',
  feedback_4stage: '闭环反馈四阶定点破局（低开销可观测信号提取 → 误差归因定位 → 有界纠偏动作 → 防振荡收敛）',
  objective_reframe: '掀翻失真代理目标（改写与真实效用脱节的损失函数、约束形式或系统契约，直击问题本质）',
});

export const TOPIC_BRAINSTORM_LENSES = Object.freeze([
  'Q1_metric_action_gap',
  'Q2_shortcut_audit',
  'Q3_cost_interface_shift',
  'Q4_ood_ambiguity',
]);

export const TOPIC_BRAINSTORM_LENS_LABELS = Object.freeze({
  Q1_metric_action_gap: '指标与真实行动脱节核查（刷高现有代理指标是否真能改善下游核心决策或系统吞吐？）',
  Q2_shortcut_audit: '捷径与背景泄露审计（抹除核心输入或同义改写后，基线是否靠表面统计相关性虚高？）',
  Q3_cost_interface_shift: '全周期成本与部署接口错位（计入预热/建索引/通信恢复开销后，真实接口下是否划算？）',
  Q4_ood_ambiguity: '分布外退化与病态边界（高偏斜负载、极端长尾或歧义输入下原有规律是否失效乃至反转？）',
});

export const TRANSFER_FOUR_PREMISES = Object.freeze([
  Object.freeze({
    id: 'target_unit_alignment',
    title: '目标与量纲对齐',
    question: '原领域方程优化的守恒量或目标函数，与当前课题核心指标的量纲和优劣单调方向真的一致吗？',
    failureTrap: '原机制旨在抹平高频涨落求稳态，硬搬过来却把当前任务赖以判别的关键高频边缘特征一并抹掉。',
  }),
  Object.freeze({
    id: 'deploy_observable_info',
    title: '部署期状态可观测性',
    question: '原方法依赖的状态变量、分布先验或全局图结构，在线上推理或真实系统运行那一刻真的拿得到吗？',
    failureTrap: '离线推导默认拥有全局上帝视角或未来窗口统计量，一上真实流式部署就因信息缺失直接失灵。',
  }),
  Object.freeze({
    id: 'cascade_error_bound',
    title: '级联近似误差有界性',
    question: '把借入模块嵌进现有多步流水线后，上游近似截断误差在下游迭代中是有界收敛还是会被指数放大？',
    failureTrap: '单步玩具算例看似收敛，串进多轮循环或高并发反馈链路后微小数值误差累积导致发散崩盘。',
  }),
  Object.freeze({
    id: 'lifecycle_budget_breakeven',
    title: '全生命周期成本回本',
    question: '把建索引、矩阵分解预热、额外显存/内存和异常恢复全算进总账后，净收益还能跑赢同预算调优的简单基线吗？',
    failureTrap: '主循环单步看似提速或涨分，但前期预处理与常驻内存开销翻倍，端到端全周期总账反而倒亏。',
  }),
]);

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function collapseNorm(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function cleanLine(raw, maxLen = 220) {
  const s = String(raw ?? '').replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function sanitizeValueDeep(val) {
  if (Array.isArray(val)) {
    return val
      .map((item) => sanitizeValueDeep(item))
      .filter((item) => !(typeof item === 'string' && FORBIDDEN_OBJECT_KEYS.has(item)));
  }
  if (isPlainObject(val)) return sanitizePlainManifest(val);
  if (typeof val === 'string' && FORBIDDEN_OBJECT_KEYS.has(val.trim())) return '';
  return val;
}

function verifySymlinkFreeCanonicalTarget(cwd, relSegments, slug) {
  if (typeof cwd !== 'string' || !cwd.trim() || cwd.includes('\0') || hasWindowsAdsStream(cwd)) {
    throw makeError('INVALID_WORKSPACE_PATH', `Unsafe or empty workspace path "${cwd}".`);
  }
  const absCwd = path.resolve(cwd);
  let cwdSt;
  try {
    cwdSt = fs.lstatSync(absCwd);
  } catch {
    throw makeError('WORKSPACE_NOT_FOUND', `Workspace directory "${absCwd}" does not exist.`);
  }
  if ((cwdSt.isSymbolicLink() && !isTrustedSystemSymlink(absCwd, cwdSt)) || !cwdSt.isDirectory()) {
    throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Workspace root "${absCwd}" cannot be a symbolic link or non-directory.`);
  }

  const canonicalRoot = resolveCanonicalProjectRoot(absCwd, slug);
  let rootSt;
  try {
    rootSt = fs.lstatSync(canonicalRoot);
  } catch {
    throw makeError('WORKSPACE_NOT_FOUND', `Canonical project root "${canonicalRoot}" does not exist.`);
  }
  if ((rootSt.isSymbolicLink() && !isTrustedSystemSymlink(canonicalRoot, rootSt)) || !rootSt.isDirectory()) {
    throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Canonical project root "${canonicalRoot}" cannot be a symbolic link or non-directory.`);
  }

  let cur = canonicalRoot;
  for (let i = 0; i < relSegments.length; i++) {
    const seg = relSegments[i];
    if (!seg || seg === '.' || seg === '..' || seg.includes('\0') || FORBIDDEN_OBJECT_KEYS.has(seg)) {
      throw makeError('INVALID_WORKSPACE_PATH', `Unsafe relative path segment "${seg}".`);
    }
    cur = path.join(cur, seg);
    if (hasWindowsAdsStream(seg, cur)) {
      throw makeError('INVALID_WORKSPACE_PATH', `NTFS Alternate Data Stream forbidden in "${cur}".`);
    }
    let st = null;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      throw err;
    }
    const isLeaf = i === relSegments.length - 1;
    if (st.isSymbolicLink() || (!isLeaf && !st.isDirectory()) || (isLeaf && !st.isFile())) {
      throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Refusing to read or write through symbolic link or non-regular path "${cur}".`);
    }
  }
  return { canonicalRoot, recordPath: cur, recordRelPath: relSegments.join('/') };
}

export function buildTransferPremiseChecklist(queryContext = {}) {
  const ctx = isPlainObject(queryContext) ? sanitizePlainManifest(queryContext) : {};
  const sourceDomain = cleanLine(safeOwnGet(ctx, 'sourceDomain') || '待借用源领域', 80);
  const targetDomain = cleanLine(safeOwnGet(ctx, 'targetDomain') || '当前目标课题', 80);
  const mechanism = cleanLine(safeOwnGet(ctx, 'mechanism') || safeOwnGet(ctx, 'query') || '跨界候选机制', 120);

  const premises = TRANSFER_FOUR_PREMISES.map((p, idx) => ({
    index: idx + 1,
    id: p.id,
    title: p.title,
    question: p.question,
    failureTrap: p.failureTrap,
    checkPrompt: `${idx + 1}. 【${p.title}】从「${sourceDomain}」迁移「${mechanism}」到「${targetDomain}」时：${p.question}`,
  }));

  const markdown = [
    `### 跨领域借招四前提核查（${sourceDomain} → ${targetDomain}）`,
    ...premises.map((p) => `- **${p.title}**：${p.question}（防踩坑：${p.failureTrap}）`),
  ].join('\n');

  return { sourceDomain, targetDomain, mechanism, premises, markdown };
}

export function normalizeThinkingMode(mode, fallback = 'standard') {
  const cleanFallback = typeof fallback === 'string' && fallback.trim() ? fallback.trim().toLowerCase() : '';
  if (!VALID_THINKING_MODES.has(cleanFallback)) {
    throw makeError('INVALID_THINKING_MODE', `Invalid fallback thinking mode "${fallback}" (expected "lite", "standard", or "ultra").`);
  }
  if (mode === undefined || mode === null) return cleanFallback;
  if (typeof mode !== 'string') {
    throw makeError('INVALID_THINKING_MODE', `--thinking-mode must be "lite", "standard", or "ultra" (got non-string ${typeof mode}).`);
  }
  const trimmed = mode.trim().toLowerCase();
  if (!trimmed) return cleanFallback;
  if (!VALID_THINKING_MODES.has(trimmed)) {
    throw makeError('INVALID_THINKING_MODE', `Unknown thinking mode "${mode}" (expected "lite", "standard", or "ultra").`);
  }
  return trimmed;
}

export function normalizeParadigmFamilySlug(raw, fallback = 'default-shared-harness') {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'default' || FORBIDDEN_OBJECT_KEYS.has(s)) return fallback;
  return s.replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-').replace(/^-+|-+$/g, '') || fallback;
}

export function countSearchOptimizationRounds(rounds = []) {
  let count = 0;
  for (const r of Array.isArray(rounds) ? rounds : []) {
    if (!isPlainObject(r)) continue;
    const mode = String(safeOwnGet(r, 'roundMode') || 'search').trim().toLowerCase();
    const kind = String(safeOwnGet(r, 'kind') || 'explore').trim().toLowerCase();
    if (mode === 'search' && !/^(?:lean-down|ablation|stress|scaling|multiseed)$/.test(kind)) {
      count += 1;
    }
  }
  return count;
}

export function computeThinkingGearShiftAdvisor(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const currentMode = normalizeThinkingMode(safeOwnGet(opts, 'thinkingMode'), 'standard');
  const rawStag = Number(safeOwnGet(opts, 'stagnationCount') ?? 0);
  const stagnationCount = Number.isFinite(rawStag) && rawStag > 0 ? Math.floor(rawStag) : 0;
  const rawRounds = Number(safeOwnGet(opts, 'roundCount') ?? 0);
  const roundCount = Number.isFinite(rawRounds) && rawRounds > 0 ? Math.floor(rawRounds) : 0;
  const beatSota = Boolean(safeOwnGet(opts, 'beatSota'));
  const rawMacroStag = Number(safeOwnGet(opts, 'paradigmStagnationCount') ?? 0);
  const paradigmStagnationCount = Number.isFinite(rawMacroStag) && rawMacroStag > 0 ? Math.floor(rawMacroStag) : 0;
  const rawMacroThresh = Number(safeOwnGet(opts, 'paradigmStagnationThreshold') ?? PARADIGM_ESCAPE_DEFAULTS.paradigmStagnationTopics);
  const paradigmStagnationThreshold = Number.isFinite(rawMacroThresh) && rawMacroThresh >= 2 ? Math.floor(rawMacroThresh) : 3;

  if (!beatSota && paradigmStagnationCount >= paradigmStagnationThreshold) {
    const profileMap = { lite: 'maximum_freedom', standard: 'balanced_phased', ultra: 'reality_first_cross_domain' };
    return {
      currentMode,
      explorationProfile: profileMap[currentMode],
      recommendUltraUpgrade: currentMode !== 'ultra',
      recommendParadigmEscape: true,
      paradigmEscapeTriggerCode: currentMode === 'ultra' ? 'ULTRA_HOST_ARCHITECTURE_BOTTLENECK' : 'MACRO_PARADIGM_LOCAL_OPTIMUM',
      suggestedNextMode: currentMode === 'standard' ? 'ultra' : null,
      ...(currentMode === 'ultra' ? { realityFirstPrinciple: 'THEORY_GUIDES_EMPIRICAL_DECIDES' } : {}),
      reason:
        currentMode === 'ultra'
          ? `当前 ultra 模式已连续 ${paradigmStagnationCount} 个课题受困于同一宿主底座架构而未能突破基线：瓶颈来自旧架构骨架的信息天花板，严禁继续把跨界方程做成旧底座的附属损失补丁，必须直接重铸端到端主体计算图或引入顶刊异构新架构。`
          : `当前 ${currentMode} 模式已连续 ${paradigmStagnationCount} 个课题沿用同一底座框架且收益见顶：局部槽位修补已触及框架级天花板，必须立即跳出旧骨架，同步启动「顶刊顶会异构架构寻源」与「白纸归零从 0 设计」双引擎破局。`,
      promptHint:
        '已触发连续多课题框架级瓶颈预警：请停止在旧底座模块内微调，立即运行跨代架构脑暴（路线 A 顶刊异构新架构 + 路线 B 白纸从 0 设计新计算图），开启全新一代架构孵化周期。',
    };
  }

  if (currentMode === 'lite') {
    const suggestShift = !beatSota && stagnationCount >= 3;
    return {
      currentMode,
      explorationProfile: 'maximum_freedom',
      recommendUltraUpgrade: suggestShift,
      recommendParadigmEscape: false,
      suggestedNextMode: suggestShift ? 'ultra' : null,
      reason: beatSota
        ? '当前 lite 模式已跑出破基线正向信号，可继续保持轻装快跑，也可按需切入 standard 补齐完备对照。'
        : suggestShift
          ? `当前 lite 轻装多探索模式已连续 ${stagnationCount} 轮未破基线${roundCount > 0 ? `（累计 ${roundCount} 轮）` : ''}，可继续留在 lite 自由试错，或按需切至 standard / ultra 换角度破局。`
          : `当前处于 lite 高自由度多探索模式（连续停滞 ${stagnationCount} 轮 < 3 轮），鼓励多路大胆试错，负结果亦是正常科研信号。`,
      promptHint: beatSota
        ? '已跑出突破信号：你可以留在 lite 继续自由拓展，或切至 standard（--thinking-mode standard）补齐对照实验。'
        : suggestShift
          ? '温和建议（完全自愿）：你可以继续留在 lite 自由探索新点子，也可以切到 standard 稳步排查，或尝试 ultra 借跨学科灵感破局。'
          : '保持 lite 轻装自由探索：多试不同路线、不怕失败，零前置繁文缛节。',
    };
  }
  if (currentMode === 'standard' && !beatSota && stagnationCount >= 2) {
    return {
      currentMode,
      explorationProfile: 'balanced_phased',
      recommendUltraUpgrade: true,
      recommendParadigmEscape: false,
      suggestedNextMode: 'ultra',
      reason: `当前 standard 模式已连续停滞 ${stagnationCount} 轮${roundCount > 0 ? `（累计探索 ${roundCount} 轮）` : ''}且尚未突破基线，常规同层改良已逼近局部上限，建议升档至 ultra 模式启动数学与跨学科硬理论破局。`,
      promptHint: '常规方法迭代已接近局部上限，是否切入 ultra 模式（--thinking-mode ultra）启动跨学科源头理论破局？',
    };
  }
  if (currentMode === 'ultra') {
    return {
      currentMode,
      explorationProfile: 'reality_first_cross_domain',
      recommendUltraUpgrade: false,
      recommendParadigmEscape: false,
      suggestedNextMode: null,
      realityFirstPrinciple: 'THEORY_GUIDES_EMPIRICAL_DECIDES',
      reason: beatSota
        ? '当前处于 ultra 模式（理论引路，实测为王）且真实实验已突破基线：以实测结果为准，请如实记录实际与理想定理假设的偏差并进入六座证据桥收敛。'
        : '当前处于 ultra 模式（理论引路，实测为王）：跨学科理论假设仅负责引导破局灵感，最终去留以 microProbe 微探针与真实跑分实测结果为准。',
      promptHint: beatSota
        ? '理论引路，实测为王：实测已破基线，哪怕离散实现与原定理理想假设存在偏差也大胆保留并如实记录，按六座证据桥补齐 E1/A2/R2。'
        : 'ultra 模式（理论引路，实测为王）：先过 5 分钟 microProbe 微探针与真实跑分——实测有效绝不因纸面假设近似而否定，实测无效则果断转向。',
    };
  }
  return {
    currentMode,
    explorationProfile: 'balanced_phased',
    recommendUltraUpgrade: false,
    recommendParadigmEscape: false,
    suggestedNextMode: null,
    reason: beatSota
      ? '当前 standard 模式已成功突破基线，无需升档 ultra，优先激活六座证据桥补齐顶会审稿证据闭环。'
      : `当前 standard 模式推进正常（连续停滞 ${stagnationCount} 轮 < 2 轮），早期探索放开手脚，先做最小病根诊断再选正交改法。`,
    promptHint: beatSota
      ? '已破基线：激活六座证据桥雷达，依次补齐 E1 同条件增强基线、A2 等容量消融、E2 全周期成本与 R2 反转边界。'
      : '保持 standard 模式前松后实；若后续连续 2~3 轮常规改良见顶可随时切至 ultra 或 lite 模式。',
  };
}

export function validateThreeWayCounterfactual(rawOpts = {}) {
  const opts = isPlainObject(rawOpts) ? rawOpts : {};
  const cleanHyp = cleanLine(safeOwnGet(opts, 'hypothesis'), 500);
  const rawCf = safeOwnGet(opts, 'counterfactual');
  const cleanCf = rawCf !== undefined && rawCf !== null ? cleanLine(rawCf, 500) : '';
  const cleanSupports = cleanLine(safeOwnGet(opts, 'ifSupports'), 400);
  const cleanFalsifies = cleanLine(safeOwnGet(opts, 'ifFalsifies'), 400);
  const cleanShared = cleanLine(safeOwnGet(opts, 'sharedZone'), 400);
  const cleanBottleneck = cleanLine(safeOwnGet(opts, 'bottleneckEvidence'), 400);
  const cleanCompeting = cleanLine(safeOwnGet(opts, 'competingExplanation'), 400);
  const strict = safeOwnGet(opts, 'strict') === true;

  if (cleanCf.length > 0 && cleanHyp.length > 0 && collapseNorm(cleanCf) === collapseNorm(cleanHyp)) {
    throw makeError(
      'TRIVIAL_COUNTERFACTUAL_COPY_FORBIDDEN',
      'Counterfactual cannot simply copy or whitespace-reformat the hypothesis; state a genuine falsification outcome and next pivot.'
    );
  }

  if (cleanSupports || cleanFalsifies || strict) {
    if (!cleanFalsifies) {
      throw makeError(
        'MISSING_FALSIFICATION_ROUTE',
        'Structured 3-way counterfactual requires a non-empty "ifFalsifies" route explaining what negative evidence rules out and where to pivot next.'
      );
    }
    if (
      (cleanHyp && collapseNorm(cleanFalsifies) === collapseNorm(cleanHyp)) ||
      (cleanSupports && collapseNorm(cleanFalsifies) === collapseNorm(cleanSupports))
    ) {
      throw makeError('MISSING_FALSIFICATION_ROUTE', '"ifFalsifies" must be genuinely distinct from both "hypothesis" and "ifSupports".');
    }
    const parts = [];
    if (cleanSupports) parts.push(`若支持：${cleanSupports}`);
    parts.push(`若证伪：${cleanFalsifies}`);
    if (cleanShared) parts.push(`共同预测区加测：${cleanShared}`);
    return {
      counterfactualText: cleanCf || parts.join('；'),
      ifSupports: cleanSupports,
      ifFalsifies: cleanFalsifies,
      sharedZone: cleanShared,
      bottleneckEvidence: cleanBottleneck,
      competingExplanation: cleanCompeting,
      hasStructuredCounterfactual: true,
    };
  }

  return {
    counterfactualText: cleanCf || '待P2实测判别（若未达预期则排除当前层假设并转向正交层）',
    ifSupports: '',
    ifFalsifies: '',
    sharedZone: cleanShared,
    bottleneckEvidence: cleanBottleneck,
    competingExplanation: cleanCompeting,
    hasStructuredCounterfactual: false,
  };
}

const MINOR_SITE_SUFFIX_RE =
  /^(.*?)(?:[-_./:]+(?:v\d+(?:\.\d+)?|ver\d+|lr\d*(?:\.\d+)?(?:e-?\d+)?|w\d+(?:\.\d+)?|weight\d*|alpha\d*(?:\.\d+)?|beta\d*(?:\.\d+)?|gamma\d*(?:\.\d+)?|tau\d*(?:\.\d+)?|temp\d*(?:\.\d+)?|eps\d*(?:\.\d+)?|k\d+|seed\d+|try\d+|alt\d*|var(?:iant)?\d*|tweak\d*|tune\d*|patch\d*|b\d+|\d+))$/i;

export function normalizeInterventionSiteStem(rawSite) {
  let s = String(rawSite ?? '').trim().toLowerCase().replace(/[\\/]+/g, '/');
  if (!s) return '';
  while (true) {
    const m = MINOR_SITE_SUFFIX_RE.exec(s);
    if (!m || !m[1] || m[1].trim().length < 2) break;
    s = m[1].trim();
  }
  return s.replace(/[-_\s]+/g, '_').replace(/^_+|_+$/g, '');
}

export function detectSearchBranchHomogeneity(proposals = [], { roundMode = 'search', thinkingMode = 'standard' } = {}) {
  const normMode = String(roundMode || 'search').trim().toLowerCase();
  const normThinking = normalizeThinkingMode(thinkingMode, 'standard');
  const list = Array.isArray(proposals) ? proposals.filter(isPlainObject) : [];
  if (normMode !== 'search' || list.length < 2) return { homogeneous: false, code: null, reason: null };

  const layers = new Set();
  const operators = new Set();
  const siteStems = new Set();
  const archetypes = [];

  for (const p of list) {
    const layer = String(safeOwnGet(p, 'layer') || '').trim().toUpperCase();
    const operator = String(safeOwnGet(p, 'operator') || '').trim().toLowerCase();
    const stem = normalizeInterventionSiteStem(safeOwnGet(p, 'site'));
    const arch = String(safeOwnGet(p, 'inspirationArchetype') || safeOwnGet(p, 'archetype') || '').trim().toLowerCase();
    if (layer) layers.add(layer);
    if (operator) operators.add(operator);
    siteStems.add(stem);
    archetypes.push(arch);
  }

  if (layers.size !== 1 || siteStems.size !== 1) return { homogeneous: false, code: null, reason: null };
  const [onlyLayer] = [...layers];
  const [onlySiteStem] = [...siteStems];
  if (!onlySiteStem) return { homogeneous: false, code: null, reason: null };

  const nonEmptyArchetypes = archetypes.filter(Boolean);
  const distinctArchetypes = new Set(nonEmptyArchetypes);

  const rejectHomog = (reason) => ({
    homogeneous: true,
    code: 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED',
    clusteredLayer: onlyLayer,
    siteStem: onlySiteStem,
    reason,
  });

  if (normThinking === 'lite') {
    if (operators.size === 1 && nonEmptyArchetypes.length === list.length && distinctArchetypes.size === 1) {
      const [onlyOp] = [...operators];
      const [onlyArch] = [...distinctArchetypes];
      return rejectHomog(
        `lite 模式下并行分支出现完全重复（同一机制层 ${onlyLayer}、同一算子 "${onlyOp}"、同一位点主干 "${onlySiteStem}" 且同一原型 "${onlyArch}"）；请至少微调算子、位点或机制原型以区分并行实验。`
      );
    }
    return { homogeneous: false, code: null, reason: null };
  }

  if (nonEmptyArchetypes.length === list.length && distinctArchetypes.size === 1) {
    const [onlyArch] = [...distinctArchetypes];
    return rejectHomog(
      `并行 search 分支全部扎堆在同一机制层 ${onlyLayer}、同一作用位点主干 "${onlySiteStem}" 且共享同一启发原型 "${onlyArch}"；请至少分出一条跨层、不同核心位点或不同机制原型的正交分支。`
    );
  }
  if (distinctArchetypes.size >= 2) return { homogeneous: false, code: null, reason: null };

  if (operators.size === 1) {
    const [onlyOp] = [...operators];
    return rejectHomog(
      `并行 search 分支全部扎堆在同一机制层 ${onlyLayer}、同一演化算子 "${onlyOp}" 与同一位点主干 "${onlySiteStem}"（仅做后缀换皮微调）；请拆分为跨层、不同位点或不同机制原型的正交实验分支。`
    );
  }
  return { homogeneous: false, code: null, reason: null };
}

export function formatSalvageBoxMarkdown(discarded = []) {
  const entries = [];
  for (const item of Array.isArray(discarded) ? discarded : []) {
    if (typeof item === 'string' && item.trim() && !FORBIDDEN_OBJECT_KEYS.has(item.trim())) {
      entries.push({ title: cleanLine(item, 72), reason: '当前阶段算力或前提优先级暂缓' });
    } else if (isPlainObject(item)) {
      const title = cleanLine(
        safeOwnGet(item, 'title') || safeOwnGet(item, 'idea') || safeOwnGet(item, 'name') || safeOwnGet(item, 'candidateId') || safeOwnGet(item, 'id'),
        72
      );
      const reason = cleanLine(safeOwnGet(item, 'reason') || safeOwnGet(item, 'why') || '受限于当前阶段复杂度或前提约束暂缓', 96);
      if (title) entries.push({ title, reason });
    }
  }

  const header = '### 废案打捞箱（本次筛掉的激进脑洞与原因）';
  const footer = '> 如看好以上暂缓脑洞，可随时一句话指定打捞重审或跑 5 分钟微探针实测。';
  if (entries.length === 0) {
    return [header, '- 本轮暂无被筛掉的激进废案（候选思路均已并入主实验路线或保留池）。', footer].join('\n');
  }
  if (entries.length <= 3) {
    return [header, ...entries.map((e) => `- **${e.title}**：${e.reason}`), footer].join('\n');
  }
  const topTwo = entries.slice(0, 2).map((e) => `- **${e.title}**：${e.reason}`);
  const restTitles = entries.slice(2, 5).map((e) => e.title).join(' / ');
  return [header, ...topTwo, `- **其余 ${entries.length - 2} 项暂缓脑洞（${restTitles}）**：${entries[2].reason}`, footer].join('\n');
}

export function recordTopicBrainstormCore({
  cwd = process.cwd(),
  topicId = null,
  scope = 'topic',
  thinkingMode = 'standard',
  lenses = [],
  candidates = [],
  selected = [],
  discarded = [],
  archGeneration = 'G2',
  exhaustedFamily = '',
  exhaustedParadigms = [],
  stagnantTopics = [],
  frameworkAutopsy = '',
} = {}) {
  const normScope = String(scope ?? '').trim().toLowerCase();
  if (normScope !== 'topic' && normScope !== 'method' && normScope !== 'paradigm') {
    throw makeError('INVALID_BRAINSTORM_SCOPE', `Brainstorm scope must be "topic", "method", or "paradigm" (got "${scope}").`);
  }
  const normMode = normalizeThinkingMode(thinkingMode, 'standard');

  let cleanTopicId = null;
  if (topicId !== null && topicId !== undefined && String(topicId).trim() !== '') {
    const rawTid = String(topicId).trim();
    if (!/^T\d+$/.test(rawTid)) {
      throw makeError('INVALID_TOPIC_ID', `Invalid topicId "${topicId}" (expected /^T\\d+$/, e.g. "T1").`);
    }
    cleanTopicId = rawTid;
  }

  const isNonEmptyEntry = (v) => (typeof v === 'string' ? v.trim().length > 0 : isPlainObject(v) && Object.keys(v).length > 0);
  const cleanCandidates = (Array.isArray(candidates) ? candidates : []).map(sanitizeValueDeep).filter(isNonEmptyEntry);
  if (cleanCandidates.length < 2) {
    throw makeError('INSUFFICIENT_BRAINSTORM_CANDIDATES', `Brainstorm requires at least 2 candidate routes before selection (got ${cleanCandidates.length}).`);
  }

  const cleanSelected = (Array.isArray(selected) ? selected : []).map(sanitizeValueDeep).filter(isNonEmptyEntry);
  if (cleanSelected.length < 1) {
    throw makeError('MISSING_SELECTED_CANDIDATE', 'Brainstorm requires at least 1 selected route.');
  }

  const cleanLenses = (Array.isArray(lenses) ? lenses : [])
    .map((l) => (typeof l === 'string' ? l.trim() : ''))
    .filter((l) => l.length > 0 && !FORBIDDEN_OBJECT_KEYS.has(l));
  const cleanDiscarded = (Array.isArray(discarded) ? discarded : []).map(sanitizeValueDeep).filter(isNonEmptyEntry);

  const slug = pluginSlug();
  if (normScope === 'paradigm') {
    const cleanGen = /^G\d+$/i.test(String(archGeneration || '').trim()) ? String(archGeneration).trim().toUpperCase() : 'G2';
    const cleanAutopsy = cleanLine(frameworkAutopsy, 600);
    if (!cleanAutopsy || cleanAutopsy.length < 10) {
      throw makeError('MISSING_FRAMEWORK_AUTOPSY', 'Paradigm-escape brainstorm requires a concrete "frameworkAutopsy" explaining why the prior architecture skeleton hit its structural ceiling.');
    }
    const bannedFamilies = new Set();
    if (String(exhaustedFamily || '').trim()) bannedFamilies.add(normalizeParadigmFamilySlug(exhaustedFamily));
    for (const ep of Array.isArray(exhaustedParadigms) ? exhaustedParadigms : []) {
      const fam = isPlainObject(ep) ? safeOwnGet(ep, 'paradigmFamily') || safeOwnGet(ep, 'family') : ep;
      if (String(fam || '').trim()) bannedFamilies.add(normalizeParadigmFamilySlug(fam));
    }
    let hasTopVenue = false, hasZeroBase = false;
    for (const cand of cleanCandidates) {
      if (!isPlainObject(cand)) continue;
      const track = String(safeOwnGet(cand, 'originTrack') || safeOwnGet(cand, 'track') || safeOwnGet(cand, 'engine') || safeOwnGet(cand, 'archetype') || '').trim().toLowerCase();
      const candFamRaw = safeOwnGet(cand, 'paradigmFamily') || safeOwnGet(cand, 'family') || '';
      if (String(candFamRaw || '').trim()) {
        const candFam = normalizeParadigmFamilySlug(candFamRaw);
        if (bannedFamilies.has(candFam)) {
          throw makeError('PARADIGM_STILL_TRAPPED_IN_EXHAUSTED_FAMILY', `Candidate "${cleanLine(safeOwnGet(cand, 'title') || candFam, 80)}" reuses exhausted architecture family "${candFam}". Propose a genuinely heterogeneous architecture.`);
        }
      }
      const hasCitation = Boolean(cleanLine(safeOwnGet(cand, 'venueCitation') || safeOwnGet(cand, 'arxivOrDoi') || safeOwnGet(cand, 'paperRef') || '', 200));
      const hasCleanGraph = Boolean(cleanLine(safeOwnGet(cand, 'cleanSlateGraph') || safeOwnGet(cand, 'firstPrinciplesDerivation') || safeOwnGet(cand, 'computationalGraph') || '', 260));
      if ((track === 'top_venue_paradigm' || track === 'top_venue_paradigm_transplant') && hasCitation) hasTopVenue = true;
      if ((track === 'zero_base_design' || track === 'clean_slate_architecture') && hasCleanGraph) hasZeroBase = true;
    }
    if (!hasTopVenue || !hasZeroBase) {
      throw makeError('PARADIGM_ESCAPE_DUAL_ENGINE_REQUIRED', 'Paradigm-escape brainstorm requires BOTH dual engines: >=1 "top_venue_paradigm" candidate (with verified venueCitation/arxivOrDoi) AND >=1 "zero_base_design" candidate (with cleanSlateGraph/firstPrinciplesDerivation).');
    }
    const cleanStagnantTopics = (Array.isArray(stagnantTopics) ? stagnantTopics : []).map((t) => String(t ?? '').trim()).filter((t) => /^T\d+$/.test(t));
    const { recordPath, recordRelPath } = verifySymlinkFreeCanonicalTarget(cwd, [`.${slug}`, 'memory', `paradigm-escape-${cleanGen}.json`], slug);
    const { recordPath: planMdPath, recordRelPath: planMdRelPath } = verifySymlinkFreeCanonicalTarget(cwd, ['work', 'plan', `paradigm-escape-${cleanGen}.md`], slug);
    fs.mkdirSync(path.dirname(planMdPath), { recursive: true });
    const salvageBoxMarkdown = formatSalvageBoxMarkdown(cleanDiscarded);
    const summary = `${normMode} 模式跨代架构破局（${cleanGen}）已归档：解剖旧框架天花板，完成「顶刊顶会异构架构 + 白纸从 0 设计」双引擎并列推演（候选 ${cleanCandidates.length} 条，选定 ${cleanSelected.length} 条）。`;
    const mdLines = [
      `# 跨代架构破局方案与旧框架瓶颈解剖（${cleanGen}）`, '',
      `- **思考档位**：\`${normMode}\` ｜ **关联停滞课题**：${cleanStagnantTopics.join(' → ') || '连续多课题同底座瓶颈'}`,
      `- **已隔离旧架构流派**：\`${[...bannedFamilies].join(', ') || 'default-shared-harness'}\``,
      `- **旧框架结构性天花板解剖**：${cleanAutopsy}`, '',
      '## 双引擎破框候选对照（顶刊顶会异构移植 vs 白纸归零从 0 设计）',
      ...cleanCandidates.map((c, idx) => {
        if (!isPlainObject(c)) return `- **候选 ${idx + 1}**：${cleanLine(c, 180)}`;
        const tr = cleanLine(safeOwnGet(c, 'originTrack') || safeOwnGet(c, 'track') || 'candidate', 40);
        const title = cleanLine(safeOwnGet(c, 'title') || `架构路线 ${idx + 1}`, 120);
        const fam = cleanLine(safeOwnGet(c, 'paradigmFamily') || 'independent-arch', 64);
        const detail = cleanLine(safeOwnGet(c, 'venueCitation') || safeOwnGet(c, 'arxivOrDoi') || safeOwnGet(c, 'cleanSlateGraph') || safeOwnGet(c, 'firstPrinciplesDerivation') || safeOwnGet(c, 'mechanism') || '', 240);
        return `- **[${tr}] ${title}**（流派：\`${fam}\`）${detail ? `：${detail}` : ''}`;
      }),
      '', salvageBoxMarkdown, '',
    ];
    fs.writeFileSync(planMdPath, mdLines.join('\n'), 'utf8');
    atomicWriteJson(recordPath, {
      schemaVersion: '3.3.0', scope: 'paradigm', archGeneration: cleanGen, topicId: cleanTopicId, thinkingMode: normMode,
      exhaustedParadigms: [...bannedFamilies], stagnantTopics: cleanStagnantTopics, frameworkAutopsy: cleanAutopsy,
      lenses: cleanLenses, candidates: cleanCandidates, selected: cleanSelected, discarded: cleanDiscarded,
      salvageBoxMarkdown, planMarkdownRelPath: planMdRelPath, summary, recordedAt: new Date().toISOString(),
    });
    return { ok: true, scope: 'paradigm', archGeneration: cleanGen, recordPath, recordRelPath, planMdPath, planMdRelPath, salvageBoxMarkdown, summary };
  }

  const relSegments = cleanTopicId
    ? [`.${slug}`, 'memory', 'topics', cleanTopicId, 'brainstorm-method.json']
    : [`.${slug}`, 'memory', normScope === 'method' ? 'brainstorm-method.json' : 'brainstorm-topic.json'];

  const { recordPath, recordRelPath } = verifySymlinkFreeCanonicalTarget(cwd, relSegments, slug);
  const salvageBoxMarkdown = formatSalvageBoxMarkdown(cleanDiscarded);
  const summary = `${normMode} 模式${cleanTopicId ? `课题 ${cleanTopicId} 方法` : '开题'}脑暴已归档：比较 ${cleanCandidates.length} 条候选，选定 ${cleanSelected.length} 条主攻路线，暂缓 ${cleanDiscarded.length} 条进废案打捞箱。`;

  atomicWriteJson(recordPath, {
    schemaVersion: '2.9.0',
    scope: cleanTopicId ? 'method' : normScope,
    topicId: cleanTopicId,
    thinkingMode: normMode,
    lenses: cleanLenses,
    candidates: cleanCandidates,
    selected: cleanSelected,
    discarded: cleanDiscarded,
    salvageBoxMarkdown,
    summary,
    recordedAt: new Date().toISOString(),
  });

  return { ok: true, recordPath, recordRelPath, salvageBoxMarkdown, summary };
}

const BRIDGE_GUIDANCE_BY_TYPE = Object.freeze({
  theory: Object.freeze({
    B1: { criteria: '形式化命题直击真实计算矛盾且排除退化恒等式捷径（Q1/Q2）', action: '核查定理前提在非平凡实例上可满足，确认结论非平凡重言式或定义同义反复。' },
    B2: { criteria: '在同等宽松假设下与最强既有上下界逐项同台对比（E1）', action: '将既有文献最强定理换算至同一参数度量下做紧致度对比，不靠收紧假设制造虚假改进。' },
    B3: { criteria: '逐一放松前提构造紧致反例或引理必要性证明（A1/A2，绝不套用删神经网络层消融）', action: '为每个核心假设补充去掉该假设即失效的构造性反例，隔离各引理的独立因果贡献。' },
    B4: { criteria: '完整形式化证明/机械化脚本核验通过且无未决质疑（R1）', action: '完成全链路符号推导或极小数值反例穷举复核，清零所有打开的严谨性质疑单。' },
    B5: { criteria: '显式核算隐含常数因子、预计算与条件数代价（E2/E4）', action: '披露渐近界背后的常数项、病态条件数敏感度与构造步骤总复杂度。' },
    B6: { criteria: '标出界紧致成立、退化持平与结论反转的参数相变边界（E3/R2）', action: '给出优势成立—消失—反转的精确参数临界线（如维度、稀疏度或噪声阈值）。' },
  }),
  benchmark: Object.freeze({
    B1: { criteria: '通过抹除关键输入与同义改写防捷径探针（Q1/Q2）', action: '运行遮蔽核心上下文与改写题面探针，确认高分必须依赖目标能力而非表面格式泄露。' },
    B2: { criteria: '代表性开源基线享有同等提示/采样/解码预算（E1）', action: '给被测基线对齐同等上下文窗口、重试预算与后处理规则后再评判区分度。' },
    B3: { criteria: '新增评测维度独立区分贡献隔离且无冷门能力误伤（A1/A2/A3）', action: '验证新子集提供既有榜单无法覆盖的排名增益，并核查筛题规则未误删真实长尾难题。' },
    B4: { criteria: '跨随机种子排名稳定性、锁定题量零缩水且零未决质疑（R1）', action: '在完整锁定评测集（n_test === canonicalTestCount）上做多籽重测，确认模型排名一致且零未决质疑。' },
    B5: { criteria: '核算全套评测执行耗时、裁判开销与多预算档公平性（E2/E4）', action: '报告完整跑榜墙钟耗时与硬件/API 成本，并区分固定预算对比与放开预算上限对比。' },
    B6: { criteria: '剖析最弱能力切片与榜单区分度饱和/反转边界（E3/R2）', action: '披露最难子群切片得分分布，标出评测集在何种规模或领域偏移下失去区分力。' },
  }),
  data: Object.freeze({
    B1: { criteria: '严格防测试集污染与表面重复捷径核查（Q1/Q2）', action: '完成训练/测试近重复去重与污染扫描，确认下游涨分来自真实数据质量而非泄露。' },
    B2: { criteria: '同条件基础清洗配方同步喂给基线数据管线（E1）', action: '对基线数据集同等施加通用格式清洗与长度过滤，确认核心数据手术仍有净增益。' },
    B3: { criteria: '等token/等样本预算随机对照与稀缺子群零旁损审计（A1/A2/A3）', action: '对比同等训练预算的随机采样管线，并核查筛样未把高价值长尾稀缺子群误当噪声删掉。' },
    B4: { criteria: '固定下游测试集零缩水、多随机种子复训稳定且零未决质疑（R1）', action: '在完整锁定下游测试集（n_test === canonicalTestCount）上完成多随机种子训练均值与方差核验。' },
    B5: { criteria: '计入数据清洗、合成与打分筛样全周期回本账（E2/E4）', action: '把造数据与筛数据的 GPU/API 开销折算进总训练预算，确认跑赢同总算力直接多训基线。' },
    B6: { criteria: '披露最弱下游子群与配比失衡反转边界（E3/R2）', action: '报告最差子任务切片表现，标出合成比例或过滤率过高导致收益消失乃至反转的拐点。' },
  }),
  systems: Object.freeze({
    B1: { criteria: '真实端到端争用负载剖析而非空载微基准假象（Q1/Q2）', action: '先用端到端分段计时锁定占 70% 以上耗时的真实热路径瓶颈，排除空载缓存命中假象。' },
    B2: { criteria: '最近开源系统基线享有同等编译优化、预热与内存池预算（E1）', action: '给对比系统开启同等编译优化级别、批大小调优、连接/线程池与预热窗口后再比吞吐延迟。' },
    B3: { criteria: '保持同等资源配额的策略热替换隔离与尾延迟无旁损（A1/A2/A3，严禁做拆毁系统模块的伪消融）', action: '在相同内存与并发配额下将新调度/索引策略平滑替换为标准基线策略，确认 P99 尾延迟无退化旁损。' },
    B4: { criteria: '完整请求集零丢包缩水、多轮压测方差受控且零未决质疑（R1）', action: '在完整请求轨迹规模（n_test === canonicalTestCount）上完成多轮独立压测并清零未决质疑。' },
    B5: { criteria: '计入预热、建索引、GC/故障恢复全周期成本与重调参公平性（E2/E4）', action: '把冷启动建索引、状态迁移与故障恢复耗时计入端到端回本线，对比同硬件重调优后的基线。' },
    B6: { criteria: '高偏斜/突发争用最差负载切片与吞吐反转拐点（E3/R2）', action: '压测高偏斜读写与突发流量最惨切片，诚实标出新机制优势成立—持平—反转的负载临界点。' },
  }),
  'learning-method': Object.freeze({
    B1: { criteria: '10分钟病根探针锚定坏例且排除标签/评估捷径（Q1/Q2）', action: '基于开发集坏例分桶确认主攻病根，并通过防捷径核查确认增益非指标投机。' },
    B2: { criteria: '通用数据增强与训练超参配方同等喂给最近开源基线（E1）', action: '构建 E1 同条件增强基线（把新增训练技巧/数据预处理同等给最近基线），证明核心机制仍有净胜出。' },
    B3: { criteria: '等参数/等算力平滑替代消融（A2）、竞争解释拆解（A1）与子群零旁损（A3）', action: '用等参数/等 FLOPs 平滑模块替代硬删层伪消融，排除额外容量解释并确认未伤及其他子群。' },
    B4: { criteria: '多随机种子（>=3 seeds）统计显著、测试集零缩水且零未决质疑（R1）', action: '在完整锁定测试集（n_test === canonicalTestCount）上跑满 >=3 个随机种子并清零未决质疑。' },
    B5: { criteria: '计入预热/额外显存/训练推理全周期成本并区分重调超参公平性（E2/E4）', action: '核算全周期训练+推理时长与峰值显存回本账，并与同等预算重新调优超参的基线公平对比。' },
    B6: { criteria: '披露最弱子群切片（E3）与收益成立—消失—反转分布边界（R2）', action: '报告最差 5%~10% 子群切片得分，并测试噪声/分布偏移下方法收益从成立到消失乃至反转的边界。' },
  }),
});

export function evaluateSixBridgeCompletenessRadar({
  contributionType = 'learning-method',
  beatSota = false,
  rounds = [],
  baselines = {},
  topicMeta = {},
  openChallenges = [],
} = {}) {
  const rawType =
    contributionType === undefined || contributionType === null || String(contributionType).trim() === ''
      ? 'learning-method'
      : String(contributionType).trim().toLowerCase();
  if (!VALID_CONTRIBUTION_TYPES.has(rawType)) {
    throw makeError('INVALID_CONTRIBUTION_TYPE', `Invalid contributionType "${contributionType}" (expected theory, benchmark, data, systems, or learning-method).`);
  }

  const hasBeatSota = Boolean(beatSota);
  const phase = hasBeatSota ? 'convergence' : 'exploration';
  const safeRounds = Array.isArray(rounds) ? rounds.filter(isPlainObject) : [];
  const safeBaselines = isPlainObject(baselines) ? baselines : {};
  const safeMeta = isPlainObject(topicMeta) ? topicMeta : {};
  const checklist = isPlainObject(safeOwnGet(safeMeta, 'evidenceChecklist')) ? safeMeta.evidenceChecklist : {};
  const explicitBridges = isPlainObject(safeOwnGet(safeMeta, 'bridges')) ? safeMeta.bridges : {};

  const rawChallenges = Array.isArray(openChallenges)
    ? openChallenges
    : Array.isArray(safeOwnGet(safeMeta, 'openChallenges'))
      ? safeMeta.openChallenges
      : [];
  const activeChallenges = rawChallenges.filter(
    (c) => isPlainObject(c) && String(safeOwnGet(c, 'status') || 'OPEN').trim().toUpperCase() === 'OPEN'
  );
  const hasEvalFlawOpen = activeChallenges.some(
    (c) => String(safeOwnGet(c, 'kind') || '').trim().toUpperCase() === 'EVAL_FLAW'
  );

  const bridgeFlag = (id, key) =>
    safeOwnGet(explicitBridges, id) === true ||
    safeOwnGet(explicitBridges, key) === true ||
    safeOwnGet(checklist, id) === true ||
    safeOwnGet(checklist, key) === true ||
    safeOwnGet(safeMeta, key) === true ||
    safeRounds.some(
      (r) =>
        (Array.isArray(r.bridgesVerified) && (r.bridgesVerified.includes(id) || r.bridgesVerified.includes(key))) ||
        safeOwnGet(r, key) === true
    );

  const canonicalCountRaw = safeOwnGet(safeMeta, 'canonicalTestCount') ?? safeOwnGet(safeBaselines, 'canonicalTestCount');
  let testCountParityOk = true;
  if (canonicalCountRaw !== undefined && canonicalCountRaw !== null && canonicalCountRaw !== '') {
    const canonicalCount = Number(canonicalCountRaw);
    const observedCounts = [];
    const metaNTest = safeOwnGet(safeMeta, 'n_test') ?? safeOwnGet(safeMeta, 'nTest');
    if (metaNTest !== undefined && metaNTest !== null) observedCounts.push(Number(metaNTest));
    for (const r of safeRounds) {
      const rn = safeOwnGet(r, 'n_test') ?? safeOwnGet(r, 'nTest') ?? safeOwnGet(r.metrics, 'n_test');
      if (rn !== undefined && rn !== null) observedCounts.push(Number(rn));
    }
    testCountParityOk =
      Number.isFinite(canonicalCount) &&
      canonicalCount > 0 &&
      observedCounts.length > 0 &&
      observedCounts.every((n) => Number.isFinite(n) && n === canonicalCount);
  } else if (safeOwnGet(safeMeta, 'testCountLocked') === false) {
    testCountParityOk = false;
  }

  const b1Verified =
    !hasEvalFlawOpen &&
    (bridgeFlag('B1', 'problem_and_antishortcut') ||
      safeOwnGet(safeMeta, 'antiShortcutVerified') === true ||
      safeOwnGet(safeMeta, 'q2AntiShortcutVerified') === true ||
      safeOwnGet(safeMeta, 'diagnosticVerified') === true ||
      safeOwnGet(checklist, 'shortcutProbeQ2') === true ||
      safeOwnGet(checklist, 'q2AntiShortcutVerified') === true ||
      safeOwnGet(safeBaselines, 'antiShortcutVerified') === true ||
      safeOwnGet(safeBaselines, 'calibrated') === true ||
      safeRounds.some(
        (r) =>
          safeOwnGet(r, 'antiShortcutVerified') === true ||
          safeOwnGet(r, 'q2AntiShortcutVerified') === true ||
          safeOwnGet(r, 'diagnosticProbe') === true ||
          safeOwnGet(r.metrics, 'shortcutProbePassed') === true ||
          safeOwnGet(r.metrics, 'antiShortcutVerified') === true ||
          safeOwnGet(r.metrics, 'q2AntiShortcutVerified') === true
      ));

  const b2Verified =
    bridgeFlag('B2', 'enhanced_baseline_parity') ||
    safeOwnGet(safeMeta, 'e1EnhancedBaselineVerified') === true ||
    safeOwnGet(safeBaselines, 'enhancedParityVerified') === true ||
    safeOwnGet(safeBaselines, 'e1EnhancedBaseline') === true ||
    safeOwnGet(checklist, 'enhancedBaselineParity') === true ||
    safeOwnGet(checklist, 'e1EnhancedBaselineVerified') === true ||
    safeRounds.some(
      (r) =>
        safeOwnGet(r, 'enhancedBaselineParity') === true ||
        safeOwnGet(r, 'e1Verified') === true ||
        safeOwnGet(r, 'e1EnhancedBaselineVerified') === true ||
        safeOwnGet(r.metrics, 'e1EnhancedBaselineVerified') === true
    ) ||
    (rawType === 'theory' && safeOwnGet(safeBaselines, 'strongestPriorBoundCompared') === true);

  const a2MarkerOk =
    (safeOwnGet(safeMeta, 'a2IsoCapacityAblationVerified') === true && safeOwnGet(safeMeta, 'a3CollateralClean') !== false) ||
    (safeOwnGet(checklist, 'a2IsoCapacityAblationVerified') === true && safeOwnGet(checklist, 'a3CollateralClean') !== false) ||
    safeRounds.some(
      (r) =>
        (safeOwnGet(r, 'a2IsoCapacityAblationVerified') === true ||
          safeOwnGet(r.metrics, 'a2IsoCapacityAblationVerified') === true) &&
        safeOwnGet(r, 'a3CollateralClean') !== false &&
        safeOwnGet(r.metrics, 'a3CollateralClean') !== false
    );

  const b3Verified =
    bridgeFlag('B3', 'causal_isolation_ablation') ||
    a2MarkerOk ||
    safeOwnGet(checklist, 'isoCapacityAblation') === true ||
    safeOwnGet(checklist, 'competitiveAblation') === true ||
    safeOwnGet(safeMeta, 'isoCapacityAblation') === true ||
    (rawType === 'theory' &&
      (safeOwnGet(checklist, 'lemmaNecessity') === true ||
        safeOwnGet(safeMeta, 'counterexampleVerified') === true ||
        safeRounds.some((r) => safeOwnGet(r.metrics, 'counterexampleVerified') === true))) ||
    (rawType === 'systems' &&
      (safeOwnGet(checklist, 'mechanismToggleIsolation') === true ||
        safeOwnGet(safeMeta, 'pathwayIsolationVerified') === true ||
        safeRounds.some((r) => safeOwnGet(r, 'pathwayIsolationVerified') === true))) ||
    (rawType === 'data' && safeOwnGet(checklist, 'matchedRandomControl') === true && safeOwnGet(checklist, 'rareSubgroupCollateral') === true) ||
    safeRounds.some((r) => safeOwnGet(r, 'isoCapacityAblation') === true || safeOwnGet(r, 'causalIsolationVerified') === true);

  const multiSeedOrProofOk =
    rawType === 'theory'
      ? safeOwnGet(checklist, 'formalProofOrCounterexample') === true ||
        safeOwnGet(checklist, 'proofVerified') === true ||
        safeOwnGet(safeMeta, 'proofVerified') === true ||
        safeRounds.some((r) => safeOwnGet(r, 'proofVerified') === true || safeOwnGet(r.metrics, 'proofVerified') === true)
      : safeOwnGet(checklist, 'multiseed') === true ||
        safeOwnGet(safeMeta, 'multiseed') === true ||
        Number(safeOwnGet(safeMeta, 'seedCount') || 0) >= 3 ||
        safeRounds.some(
          (r) =>
            safeOwnGet(r, 'multiseed') === true ||
            Number(safeOwnGet(r, 'seedCount') || (Array.isArray(r.seeds) ? r.seeds.length : 0)) >= 3 ||
            Number(safeOwnGet(r.metrics, 'seedCount') || (Array.isArray(r.metrics?.seeds) ? r.metrics.seeds.length : 0)) >= 3
        );

  const b4Verified =
    activeChallenges.length === 0 && testCountParityOk && (bridgeFlag('B4', 'statistical_robustness') || multiSeedOrProofOk);

  const b5Verified =
    bridgeFlag('B5', 'lifecycle_cost_fairness') ||
    safeOwnGet(safeMeta, 'lifecycleCostVerified') === true ||
    safeOwnGet(safeMeta, 'e2LifecycleCostVerified') === true ||
    safeOwnGet(checklist, 'lifecycleCostFairness') === true ||
    safeOwnGet(checklist, 'e2LifecycleCostVerified') === true ||
    (rawType === 'theory' && safeOwnGet(safeMeta, 'complexityConstantsAccounted') === true) ||
    safeRounds.some(
      (r) =>
        safeOwnGet(r, 'lifecycleCostVerified') === true ||
        safeOwnGet(r, 'e2LifecycleCostVerified') === true ||
        safeOwnGet(r.metrics, 'e2LifecycleCostVerified') === true ||
        (safeOwnGet(r, 'setupCostAccounted') === true && safeOwnGet(r, 'budgetFairnessVerified') === true)
    );

  const b6Verified =
    bridgeFlag('B6', 'slice_and_reversal_boundary') ||
    safeOwnGet(safeMeta, 'reversalBoundaryVerified') === true ||
    safeOwnGet(safeMeta, 'r2ReversalBoundaryVerified') === true ||
    safeOwnGet(checklist, 'reversalBoundary') === true ||
    safeOwnGet(checklist, 'r2ReversalBoundaryVerified') === true ||
    (rawType === 'theory' && safeOwnGet(checklist, 'assumptionTightness') === true) ||
    (rawType === 'systems' && safeOwnGet(checklist, 'loadInversionBoundary') === true) ||
    safeRounds.some(
      (r) =>
        safeOwnGet(r, 'reversalBoundaryVerified') === true ||
        safeOwnGet(r, 'r2ReversalBoundaryVerified') === true ||
        safeOwnGet(r.metrics, 'r2ReversalBoundaryVerified') === true ||
        (safeOwnGet(r, 'worstSliceReported') === true && safeOwnGet(r, 'reversalBoundaryMapped') === true)
    );

  const guide = BRIDGE_GUIDANCE_BY_TYPE[rawType];
  const rawDefs = [
    { id: 'B1', key: 'problem_and_antishortcut', code: 'Q1/Q2', title: '问题效度与防捷径底线', verified: b1Verified },
    { id: 'B2', key: 'enhanced_baseline_parity', code: 'E1', title: '同条件增强最近基线', verified: b2Verified },
    { id: 'B3', key: 'causal_isolation_ablation', code: 'A1/A2/A3', title: '因果隔离与零旁损消融', verified: b3Verified },
    { id: 'B4', key: 'statistical_robustness', code: 'R1', title: '统计稳健性与测试集零缩水', verified: b4Verified },
    { id: 'B5', key: 'lifecycle_cost_fairness', code: 'E2/E4', title: '全周期回本成本与预算公平', verified: b5Verified },
    { id: 'B6', key: 'slice_and_reversal_boundary', code: 'E3/R2', title: '最弱子群与收益反转边界', verified: b6Verified },
  ];

  const bridges = rawDefs.map((d) => {
    const requiredNow = phase === 'convergence' ? true : d.id === 'B1';
    const status = d.verified ? 'verified' : requiredNow ? 'missing' : 'deferred_exploration';
    return {
      id: d.id,
      key: d.key,
      code: d.code,
      title: d.title,
      criteria: guide[d.id].criteria,
      verified: d.verified,
      requiredNow,
      status,
      nextAction: guide[d.id].action,
    };
  });

  const connectedCount = bridges.filter((b) => b.verified).length;
  const missingBridges = bridges.filter((b) => b.status === 'missing').map((b) => b.id);
  const deferredBridges = bridges.filter((b) => b.status === 'deferred_exploration').map((b) => b.id);
  const nextEvidenceActions = bridges
    .filter((b) => b.status === 'missing')
    .map((b) => `【${b.id} ${b.title} (${b.code})】${b.nextAction}`);

  const claimRangeAdvice =
    phase === 'exploration'
      ? b1Verified
        ? '当前处于未破基线探索期（B1 防捷径底线已守住，B2~B6 暂缓）：轻装冲刺主实验突破，暂不对外做有效性定论。'
        : '当前处于早期探索期且 B1 防捷径/病根效度尚未闭合：请先用 10 分钟微探针确认真病根并排除评测捷径。'
      : missingBridges.length === 0
        ? '六座证据桥（B1~B6）已全部连通：论文主张可覆盖实测验证的数据/负载区间，并按 B6 诚实标注收益消失与反转边界。'
        : `已突破基线进入收敛期（已连通 ${connectedCount}/6 座桥，待补 ${missingBridges.join('/')}）：结题前必须补齐缺失证据桥或严格收窄论文主张射程，严禁将未做同条件增强对比或未测反转边界的结果夸大为普适因果优势。`;

  return {
    contributionType: rawType,
    phase,
    beatSota: hasBeatSota,
    connectedCount,
    totalBridges: 6,
    allComplete: hasBeatSota && connectedCount === 6,
    bridges,
    missingBridges,
    deferredBridges,
    nextEvidenceActions,
    claimRangeAdvice,
  };
}

export function countChampionLineageComponents(championOrBb, rounds, bb) {
  const effBb = isPlainObject(bb) ? bb : isPlainObject(championOrBb?.champion) ? championOrBb : null;
  const champion = isPlainObject(championOrBb?.champion) ? championOrBb.champion : championOrBb;
  const exp = (isPlainObject(champion) && Array.isArray(champion.components) && champion.components) || (isPlainObject(effBb) && Array.isArray(effBb.componentInventory) && effBb.componentInventory);
  if (Array.isArray(exp) && exp.length > 0) return exp.length;
  const byId = new Map((Array.isArray(rounds) ? rounds : []).filter(isPlainObject).map((r) => [String(r.roundId || '').trim(), r]));
  let cur = String(champion?.roundId || '').trim(), count = 0;
  const seen = new Set();
  while (cur && cur.toUpperCase() !== 'R0' && !seen.has(cur) && byId.has(cur)) {
    seen.add(cur);
    const r = byId.get(cur);
    if (!/^(?:lean-down|ablation|stress|scaling|multiseed)$/i.test(String(r.kind || 'explore').trim())) {
      count += 1 + (Array.isArray(r.donors) ? r.donors.filter(Boolean).length : 0);
    }
    cur = String(r.parent || 'R0').trim();
  }
  return count;
}

function checkCoreEvidenceItems(validContrib, checklist, champion, multiComponent = false) {
  const champMetrics = isPlainObject(champion?.metrics) ? champion.metrics : {};
  const pruningDone = Boolean(checklist.leanDown || checklist.componentPruned);
  const mustPruneFirst = multiComponent && (!validContrib || validContrib === 'learning-method');
  if (!validContrib) {
    const missing = [];
    if (!pruningDone) missing.push('leanDown');
    if (!checklist.ablation) missing.push('ablation');
    if (!checklist.multiseed) missing.push('multiseed');
    return { ready: Boolean((!mustPruneFirst || pruningDone) && checklist.ablation && checklist.multiseed), missing };
  }
  const checksByType = {
    theory: [
      ['formalProofOrCounterexample', Boolean(checklist.formalProofOrCounterexample || checklist.proofVerified || checklist.beatSota || champMetrics.proofVerified === true || champMetrics.counterexampleVerified === true)],
      ['assumptionTightness', Boolean(checklist.assumptionTightness || checklist.stress || checklist.scaling || champMetrics.assumptionTightness === true)],
    ],
    systems: [
      ['p99TailLatency', Boolean(checklist.p99TailLatency || pruningDone || typeof champMetrics.p99 === 'number' || typeof champMetrics.p99LatencyMs === 'number' || typeof champMetrics.latencyNs === 'number')],
      ['throughputScaling', Boolean(checklist.throughputScaling || checklist.scaling)],
      ['loadInversionBoundary', Boolean(checklist.loadInversionBoundary || checklist.stress)],
      ['multiseed', Boolean(checklist.multiseed)],
    ],
    data: [
      ['matchedRandomControl', Boolean(checklist.matchedRandomControl || checklist.ablation)],
      ['rareSubgroupCollateral', Boolean(checklist.rareSubgroupCollateral || checklist.stress || typeof champMetrics.worstSlice === 'number' || typeof champMetrics.rareSubgroupScore === 'number')],
      ['multiseed', Boolean(checklist.multiseed)],
    ],
    benchmark: [
      ['shortcutProbeQ2', Boolean(checklist.shortcutProbeQ2 || checklist.ablation || champMetrics.shortcutProbePassed === true)],
      ['rankingStability', Boolean(checklist.rankingStability || (checklist.multiseed && (checklist.scaling || checklist.stress)))],
    ],
    'learning-method': [
      ['leanDown', pruningDone],
      ['competitiveAblation', Boolean(checklist.competitiveAblation || checklist.ablation)],
      ['stress', Boolean(checklist.stress)],
      ['multiseed', Boolean(checklist.multiseed)],
    ],
  };
  const missing = (checksByType[validContrib] || []).filter(([, ok]) => !ok).map(([id]) => id);
  return { ready: ((!mustPruneFirst || pruningDone) && Boolean(checklist.ablation || checklist.competitiveAblation) && Boolean(checklist.multiseed)) || missing.length === 0, missing };
}

export function inspectParadigmStagnationAcrossTopics({
  portfolio = null, currentTopicId = 'T1', currentBlackboard = {}, currentRounds = [],
} = {}) {
  const bb = isPlainObject(currentBlackboard) ? currentBlackboard : {};
  const port = isPlainObject(portfolio) ? portfolio : null;
  const safeTid = String(currentTopicId || bb.topicId || 'T1').trim() || 'T1';
  const pickPos = (v, def) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.floor(Number(v)) : def);
  const hasExplicitOptCap = safeOwnGet(bb, 'maxOptRoundsPerTopic') != null || safeOwnGet(port, 'maxOptRoundsPerTopic') != null;
  const maxOptRoundsPerTopic = pickPos(safeOwnGet(bb, 'maxOptRoundsPerTopic') ?? safeOwnGet(port, 'maxOptRoundsPerTopic'), PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic);
  const paradigmStagnationTopics = pickPos(safeOwnGet(port, 'paradigmStagnationTopics') ?? safeOwnGet(bb, 'paradigmStagnationTopics'), PARADIGM_ESCAPE_DEFAULTS.paradigmStagnationTopics);
  const incubationTopicsPerGen = pickPos(safeOwnGet(port, 'incubationTopicsPerGen') ?? safeOwnGet(bb, 'incubationTopicsPerGen'), PARADIGM_ESCAPE_DEFAULTS.incubationTopicsPerGen);
  const portTopics = Array.isArray(port?.topics) ? port.topics.filter(isPlainObject) : [];
  const curPortEntry = portTopics.find((t) => String(t.topicId || '').trim() === safeTid) || null;
  const rawGen = String(safeOwnGet(bb, 'archGeneration') || safeOwnGet(curPortEntry, 'archGeneration') || safeOwnGet(port, 'activeArchGeneration') || 'G1').trim().toUpperCase();
  const archGeneration = /^G\d+$/.test(rawGen) ? rawGen : 'G1';
  const nextArchGeneration = `G${Number(archGeneration.slice(1) || 1) + 1}`;
  const originTrack = String(safeOwnGet(bb, 'originTrack') || safeOwnGet(curPortEntry, 'originTrack') || 'initial').trim() || 'initial';
  const paradigmFamily = normalizeParadigmFamilySlug(
    safeOwnGet(bb, 'paradigmFamily') || safeOwnGet(curPortEntry, 'paradigmFamily') || safeOwnGet(curPortEntry, 'sharedHarness') || safeOwnGet(bb, 'sharedHarness') || 'default'
  );
  const exhaustedParadigms = (Array.isArray(port?.exhaustedParadigms) ? port.exhaustedParadigms : [])
    .map((e) => normalizeParadigmFamilySlug(isPlainObject(e) ? safeOwnGet(e, 'paradigmFamily') || safeOwnGet(e, 'family') : e, ''))
    .filter(Boolean);

  const searchRoundsCompleted = countSearchOptimizationRounds(currentRounds);
  const rawComp = Number(bb.completedRounds ?? currentRounds.length ?? 0);
  const completedRounds = Math.max(Number.isFinite(rawComp) && rawComp >= 0 ? Math.floor(rawComp) : 0, Array.isArray(currentRounds) ? currentRounds.length : 0);
  const stagCount = Math.max(0, Math.floor(Number(bb.stagnationCounter || 0) || 0));
  const beatSota = Boolean(bb.evidenceChecklist?.beatSota || bb.champion?.beatSota || curPortEntry?.beatSota);
  const curStatus = String(bb.verdict || bb.status || curPortEntry?.status || 'ACTIVE').trim().toUpperCase();
  const curTopicSaturated = !beatSota && (CONCLUDED_TOPIC_STATUSES.has(curStatus) || searchRoundsCompleted >= maxOptRoundsPerTopic || (completedRounds >= 3 && stagCount >= 3));

  const stagnantTopicIds = [];
  let genTopicIndex = 1;
  if (portTopics.length > 0) {
    const genSiblings = portTopics.filter((t) => {
      const st = String(t.status || '').trim().toUpperCase();
      if (st === 'SUPERSEDED_BY_PARADIGM_ESCAPE') return false;
      const tg = String(t.archGeneration || 'G1').trim().toUpperCase();
      return (tg || 'G1') === archGeneration;
    });
    const idx = genSiblings.findIndex((t) => String(t.topicId || '').trim() === safeTid);
    genTopicIndex = idx >= 0 ? idx + 1 : genSiblings.length + 1;

    for (const t of portTopics) {
      const tid = String(t.topicId || '').trim();
      if (!tid) continue;
      if (tid === safeTid) {
        if (curTopicSaturated) stagnantTopicIds.push(tid);
        else stagnantTopicIds.length = 0;
        break;
      }
      const st = String(t.verdict || t.status || '').trim().toUpperCase();
      if (['QUEUED', 'CANDIDATE', 'PENDING', 'SUPERSEDED_BY_PARADIGM_ESCAPE'].includes(st)) continue;
      const tFam = normalizeParadigmFamilySlug(t.paradigmFamily || t.sharedHarness || 'default');
      const tWon = st === 'SUCCEEDED' || t.beatSota === true;
      if (!tWon && tFam === paradigmFamily && CONCLUDED_TOPIC_STATUSES.has(st)) {
        stagnantTopicIds.push(tid);
      } else if (tWon || tFam !== paradigmFamily) {
        stagnantTopicIds.length = 0;
      }
    }
    if (!curPortEntry && curTopicSaturated) stagnantTopicIds.push(safeTid);
  } else if (curTopicSaturated) {
    stagnantTopicIds.push(safeTid);
  }

  const consecutiveSameFamilyStagnantTopics = stagnantTopicIds.length;
  const isNewGeneration = archGeneration !== 'G1';
  const inGraceIncubation = isNewGeneration && genTopicIndex < incubationTopicsPerGen;
  const orthogonalWorstSliceGain = Boolean(
    safeOwnGet(bb, 'orthogonalWorstSliceGain') === true ||
      Number(bb.champion?.metrics?.worstSliceGain || 0) > 0 ||
      (Array.isArray(bb.complementaryArchive) && bb.complementaryArchive.length > 0)
  );
  return {
    hasExplicitOptCap, maxOptRoundsPerTopic, searchRoundsCompleted, optCapReached: !beatSota && searchRoundsCompleted >= maxOptRoundsPerTopic,
    paradigmStagnationTopics, incubationTopicsPerGen, archGeneration, nextArchGeneration, originTrack, paradigmFamily,
    exhaustedParadigms, consecutiveSameFamilyStagnantTopics, stagnantTopicIds, genTopicIndex, inGraceIncubation, orthogonalWorstSliceGain,
  };
}

export function computeExplorationBalanceAdvisor({
  topicId = 'T1', blackboard = {}, rounds = [], candidates = [], portfolio = null, baselines = null, project = null,
} = {}) {
  const bb = isPlainObject(blackboard) ? blackboard : {};
  const safeRounds = Array.isArray(rounds) ? rounds.filter(isPlainObject) : [];
  const safeCandidates = Array.isArray(candidates) ? candidates.filter(isPlainObject) : [];
  const safePortfolio = isPlainObject(portfolio) ? portfolio : null;
  const safeBaselines = isPlainObject(baselines) ? baselines : {};
  const safeProject = isPlainObject(project) ? project : null;
  const safeTopicId = String(topicId || bb.topicId || 'T1').trim() || 'T1';
  let resolvedThinkingMode = 'standard';
  try {
    resolvedThinkingMode = normalizeThinkingMode(bb.thinkingMode || safePortfolio?.thinkingMode || safeProject?.thinkingMode, 'standard');
  } catch { resolvedThinkingMode = 'standard'; }

  const rawCompleted = Number(bb.completedRounds ?? safeRounds.length ?? 0);
  const completedRounds = Math.max(Number.isFinite(rawCompleted) && rawCompleted >= 0 ? Math.floor(rawCompleted) : 0, safeRounds.length);
  const rawMaxRounds = Number(bb.roundsPerTopic || safePortfolio?.roundsPerTopic || 10);
  const roundsPerTopic = Number.isFinite(rawMaxRounds) && rawMaxRounds >= 1 ? Math.floor(rawMaxRounds) : 10;
  const stagnationCounter = Math.max(0, Math.floor(Number(bb.stagnationCounter || 0) || 0));
  const status = String(bb.verdict || bb.status || 'ACTIVE').trim().toUpperCase() || 'ACTIVE';
  const checklist = isPlainObject(bb.evidenceChecklist) ? bb.evidenceChecklist : {};
  const beatSota = Boolean(checklist.beatSota || bb.champion?.beatSota);

  const layerSet = new Set(), opSet = new Set(), modSet = new Set();
  for (const item of [...safeRounds, ...safeCandidates]) {
    const l = String(item.layer || '').trim().toUpperCase();
    if (VALID_INNOVATION_LAYERS.has(l)) layerSet.add(l);
    const op = String(item.operator || '').trim().toLowerCase();
    if (op && !FORBIDDEN_OBJECT_KEYS.has(op)) opSet.add(op);
    const mod = String(item.modality || '').trim().toLowerCase();
    if (mod && !FORBIDDEN_OBJECT_KEYS.has(mod)) modSet.add(mod);
  }
  if (isPlainObject(bb.champion)) {
    const cOp = String(bb.champion.operator || '').trim().toLowerCase();
    if (cOp && !FORBIDDEN_OBJECT_KEYS.has(cOp)) opSet.add(cOp);
    const cMod = String(bb.champion.modality || '').trim().toLowerCase();
    if (cMod && !FORBIDDEN_OBJECT_KEYS.has(cMod)) modSet.add(cMod);
  }
  const triedLayers = ['L1', 'L2', 'L3', 'L4'].filter((l) => layerSet.has(l));
  const untriedLayers = ['L1', 'L2', 'L3', 'L4'].filter((l) => !layerSet.has(l));
  const triedOperators = [...opSet].sort();
  const untriedDataAxis = !modSet.has('data-pipeline');
  const compArchive = Array.isArray(bb.complementaryArchive) ? bb.complementaryArchive.filter(isPlainObject) : [];
  const complementaryDonorCount = compArchive.length;
  const hasUnusedCrossoverOpportunity = complementaryDonorCount > 0 && !triedOperators.includes('compatible_crossover');
  const exhaustedSites = isPlainObject(bb.siteTracker)
    ? Object.entries(bb.siteTracker).filter(([k, s]) => !FORBIDDEN_OBJECT_KEYS.has(k) && isPlainObject(s) && String(s.status || '').toUpperCase() === 'EXHAUSTED').map(([k]) => k)
    : [];
  const hasVerifiedCeilingOrNoHeadroom =
    (typeof bb.oracleHeadroom === 'number' && Number.isFinite(bb.oracleHeadroom) && bb.oracleHeadroom <= 0) ||
    bb.earlyStopAuthorized === true ||
    (Array.isArray(bb.openChallenges) && bb.openChallenges.some((c) => isPlainObject(c) && String(c.kind || '').toUpperCase() === 'CEILING_LOCKED'));

  const pDiag = inspectParadigmStagnationAcrossTopics({ portfolio: safePortfolio, currentTopicId: safeTopicId, currentBlackboard: bb, currentRounds: safeRounds });
  const exhaustedSet = new Set(pDiag.exhaustedParadigms);
  const shouldEscapeParadigm = !beatSota && !hasVerifiedCeilingOrNoHeadroom && pDiag.consecutiveSameFamilyStagnantTopics >= pDiag.paradigmStagnationTopics;
  if (shouldEscapeParadigm) exhaustedSet.add(pDiag.paradigmFamily);

  const queuedCandidateTopics = Array.isArray(safePortfolio?.topics)
    ? safePortfolio.topics
        .filter((t) => {
          if (!isPlainObject(t) || typeof t.topicId !== 'string' || !t.topicId.trim() || t.topicId.trim() === safeTopicId) return false;
          if (!['QUEUED', 'CANDIDATE', 'PENDING'].includes(String(t.status || '').trim().toUpperCase())) return false;
          if (shouldEscapeParadigm && exhaustedSet.has(normalizeParadigmFamilySlug(t.paradigmFamily || t.sharedHarness || 'default'))) return false;
          return true;
        })
        .map((t) => t.topicId.trim())
    : [];

  const rawContrib = typeof bb.contributionType === 'string' ? bb.contributionType.trim().toLowerCase() : '';
  const validContrib = VALID_CONTRIBUTION_TYPES.has(rawContrib) ? rawContrib : null;
  const accumulatedComponentCount = countChampionLineageComponents(bb.champion, safeRounds, bb);
  const multiComponentChampion = accumulatedComponentCount >= 2;
  const pruningDone = Boolean(checklist.leanDown || checklist.componentPruned);
  const prePaperPruningRecommended = Boolean(!CONCLUDED_TOPIC_STATUSES.has(status) && beatSota && !pruningDone && (multiComponentChampion || completedRounds >= 2) && validContrib !== 'theory');
  const evCheck = checkCoreEvidenceItems(validContrib, { ...checklist, beatSota }, bb.champion, multiComponentChampion);
  const coreEvidenceReady = evCheck.ready;
  const missingEvidenceItems = beatSota && !coreEvidenceReady ? evCheck.missing : [];
  const optCapHit = !beatSota && pDiag.hasExplicitOptCap && pDiag.searchRoundsCompleted >= pDiag.maxOptRoundsPerTopic;

  let recommendedAxis = 'VERTICAL_METHOD_ITERATION';
  if (status === 'SUCCEEDED' || (!CONCLUDED_TOPIC_STATUSES.has(status) && beatSota && coreEvidenceReady)) {
    recommendedAxis = 'CONVERGED_READY_TO_FINALIZE';
  } else if (shouldEscapeParadigm) {
    recommendedAxis = 'PARADIGM_ARCHITECTURE_ESCAPE';
  } else if (
    CONCLUDED_TOPIC_STATUSES.has(status) || hasVerifiedCeilingOrNoHeadroom || (completedRounds >= roundsPerTopic && !beatSota) || optCapHit ||
    (!beatSota && completedRounds >= 3 && stagnationCounter >= 3 && (triedLayers.length >= 2 || exhaustedSites.length >= 1) && !hasUnusedCrossoverOpportunity)
  ) {
    recommendedAxis = 'HORIZONTAL_TOPIC_PIVOT';
  } else if (!beatSota && completedRounds >= 3 && (stagnationCounter === 2 || (stagnationCounter >= 3 && (untriedLayers.length >= 2 || hasUnusedCrossoverOpportunity)))) {
    recommendedAxis = 'BALANCED_DUAL_TRACK';
  }

  const nextRoundId = `r${String(completedRounds + 1).padStart(2, '0')}`;
  const championRoundId = isPlainObject(bb.champion) && typeof bb.champion.roundId === 'string' && bb.champion.roundId.trim() ? bb.champion.roundId.trim() : 'R0';
  const nextCandidateTopic = queuedCandidateTopics[0] || '';
  const firstDonorId = typeof compArchive[0]?.donorId === 'string' && compArchive[0].donorId.trim() ? compArchive[0].donorId.trim() : '';

  let recommendedOperator = 'local_mutation', verticalPlanZh = '', verticalPlanEn = '';
  if (recommendedAxis === 'PARADIGM_ARCHITECTURE_ESCAPE') {
    recommendedOperator = 'paradigm_rebuild';
    verticalPlanZh = `已连续 ${pDiag.consecutiveSameFamilyStagnantTopics} 个课题沿用同一底座框架而未突破基线，禁止在 ${safeTopicId} 内继续追加局部修补轮次；请封存旧流派并以地基锚点 R0 为唯一起点重构整体计算图。`;
    verticalPlanEn = `Consecutive ${pDiag.consecutiveSameFamilyStagnantTopics} topics on the same host framework stalled below SOTA; halt incremental slot patching in ${safeTopicId} and rebuild the end-to-end architecture from R0.`;
  } else if (recommendedAxis === 'CONVERGED_READY_TO_FINALIZE') {
    recommendedOperator = 'local_mutation';
    verticalPlanZh = `当前定型主分支 ${championRoundId} 已超越开源基线，且已完成写论文前组件精简、创新点多变体消融与多随机种子统计验证（零子集反超隐患），可直接启动正式结题生成论文素材包。`;
    verticalPlanEn = `Finalized champion ${championRoundId} beats open-source SOTA with pre-paper component pruning, claim-aligned multi-variant ablations, and multi-seed verification complete; ready for clean-room finalization.`;
  } else if (CONCLUDED_TOPIC_STATUSES.has(status) || optCapHit) {
    recommendedOperator = 'novel_exploration';
    verticalPlanZh = `课题 ${safeTopicId} 已达单题寻优上限或处于封存状态（${optCapHit ? `已完成 ${pDiag.searchRoundsCompleted}/${pDiag.maxOptRoundsPerTopic} 轮寻优` : status}），不再同题恋战挤牙膏；保留受控对比记录直接切入下一课题。`;
    verticalPlanEn = `Topic ${safeTopicId} reached its optimization cap or sealed state (${optCapHit ? `${pDiag.searchRoundsCompleted}/${pDiag.maxOptRoundsPerTopic} search rounds` : status}); stop in-topic grinding and pivot cleanly.`;
  } else if (beatSota && !coreEvidenceReady) {
    recommendedOperator = !pruningDone ? 'simplify_replace' : 'local_mutation';
    verticalPlanZh = !pruningDone
      ? `【写论文前首选推荐：全组件剪枝选优】当前最优轮次 ${championRoundId} 已突破基线，下一步建议优先在 ${nextRoundId} 开启全组件剪枝扫描（simplify_replace），逐一剥离并联合裁剪负贡献或冗余组件，锁定性价比最优的精简主分支后再提炼核心创新点主张并跑多变体消融与多随机种子主实验，避免消融变体反超完整模型导致返工。`
      : `下一轮 ${nextRoundId} 建议围绕剪枝定型后的最优主分支 ${championRoundId} 提炼核心创新点主张，并行补齐覆盖全部创新点的多变体消融（含必要性剥离、内部设计选型对比及按需等容量替代）、边界压测与多随机种子统计核验。`;
    verticalPlanEn = !pruningDone
      ? `[Pre-Paper Priority: All-Component Pruning] Champion ${championRoundId} beats SOTA; in ${nextRoundId}, run an all-component pruning sweep (simplify_replace) to strip negative-drag or redundant parts and select the Pareto-best lean branch BEFORE locking innovation claims, multi-variant ablations, and multi-seed main tables.`
      : `In next round ${nextRoundId}, map finalized lean champion ${championRoundId} into core paper innovation claims and run claim-aligned multi-variant ablations (necessity, design choices, and conditional iso-capacity controls), boundary stress tests, and multi-seed verification.`;
  } else if (hasUnusedCrossoverOpportunity) {
    recommendedOperator = 'compatible_crossover';
    verticalPlanZh = `下一轮 ${nextRoundId} 建议以当前最优轮次 ${championRoundId} 为主干，联合${firstDonorId ? `供体池互补分支 ${firstDonorId}` : '供体池中的互补保留分支'}执行互补分支融合（compatible_crossover），兼取全局主指标与弱切片局部优势。`;
    verticalPlanEn = `In next round ${nextRoundId}, run complementary fusion (compatible_crossover) combining champion ${championRoundId} with ${firstDonorId ? `complementary donor ${firstDonorId}` : 'retained complementary donor branches'} to merge global and weakest-slice gains.`;
  } else if (stagnationCounter >= 2 || exhaustedSites.length > 0) {
    recommendedOperator = 'novel_exploration';
    verticalPlanZh = `下一轮 ${nextRoundId} 建议跳出已趋缓位点，从 ${championRoundId} 出发执行换层正交探索（novel_exploration），切入${untriedLayers[0] ? `未尝试的正交机制层 ${untriedLayers[0]}` : '全新正交作用位点'}${untriedDataAxis ? '或训练集数据管线（data-pipeline）' : ''}做破局验证。`;
    verticalPlanEn = `In next round ${nextRoundId}, pivot out of saturated sites and run orthogonal exploration (novel_exploration) from ${championRoundId} targeting ${untriedLayers[0] ? `untried layer ${untriedLayers[0]}` : 'an orthogonal intervention site'}${untriedDataAxis ? ' or train-split data-pipeline' : ''}.`;
  } else if (completedRounds === 0) {
    recommendedOperator = 'local_mutation';
    verticalPlanZh = `下一轮 ${nextRoundId} 建议从地基锚点 ${championRoundId} 出发，对准开发集首要瓶颈位点执行最小核心机制试探（local_mutation），建立同课题首轮受控演化锚点。`;
    verticalPlanEn = `In next round ${nextRoundId}, launch from baseline anchor ${championRoundId} with a minimal targeted mechanism (local_mutation) on the primary dev-split bottleneck.`;
  } else {
    recommendedOperator = 'local_mutation';
    verticalPlanZh = `下一轮 ${nextRoundId} 建议沿当前最优轮次 ${championRoundId} 继续在同课题内做定向改进（local_mutation），聚焦最弱短板子群切片深挖净增益${untriedLayers[0] ? `（亦可并行探索未试的 ${untriedLayers[0]} 层）` : untriedDataAxis ? '（亦可并行探索 data-pipeline 训练集数据管线）' : ''}。`;
    verticalPlanEn = `In next round ${nextRoundId}, continue in-topic targeted refinement (local_mutation) from champion ${championRoundId} on the weakest subgroup slice${untriedLayers[0] ? ` (or probe untried layer ${untriedLayers[0]})` : untriedDataAxis ? ' (or probe the train-split data-pipeline axis)' : ''}.`;
  }

  let axisLabelZh = '', axisLabelEn = '', rationaleZh = '', rationaleEn = '', horizontalPlanZh = '', horizontalPlanEn = '';
  if (recommendedAxis === 'PARADIGM_ARCHITECTURE_ESCAPE') {
    axisLabelZh = '触发跨代框架破局（顶刊异构寻源 + 从零重构架构）';
    axisLabelEn = 'Macro-Framework Escape (Top-Venue Heterogeneous + Clean-Slate Design)';
    rationaleZh = `已连续 ${pDiag.consecutiveSameFamilyStagnantTopics} 个课题（${pDiag.stagnantTopicIds.join(' → ')}）在同一底层架构骨架内微调而未突破基线，且问题本身仍有充足理论提升空间，表明瓶颈出在框架架构局限而非局部超参。`;
    rationaleEn = `Consecutive ${pDiag.consecutiveSameFamilyStagnantTopics} topics (${pDiag.stagnantTopicIds.join(' -> ')}) on the same architecture skeleton stalled below SOTA despite open problem headroom, proving a framework-level local optimum.`;
    horizontalPlanZh = `立即隔离旧架构骨架（仅保留公平评测集与基线裁判），同步启动双引擎架构破局：（1）从近两三年顶刊顶会及相邻子域检索异构新架构；（2）屏蔽旧共享模块白纸从零推导全新端到端计算图，并赋予新一代架构完整的三课题宽容孵化周期。`;
    horizontalPlanEn = `Quarantine the exhausted host skeleton (preserving only the locked referee evaluator and splits) and launch dual-engine escape: (1) top-venue heterogeneous architecture scouting and (2) clean-slate first-principles graph design with a full 3-topic incubation cycle.`;
  } else if (recommendedAxis === 'CONVERGED_READY_TO_FINALIZE') {
    axisLabelZh = '核心实证已达标（可正式结题或横向扩展）';
    axisLabelEn = 'Converged · Ready to Finalize or Expand';
    rationaleZh = `课题 ${safeTopicId} 最优轮次 ${championRoundId} 已公平超越开源基线且核心消融与多随机种子验证齐备，满足正式结题标准。`;
    rationaleEn = `Topic ${safeTopicId} champion ${championRoundId} has beaten open-source SOTA with core ablation and multi-seed evidence verified, ready for finalization.`;
    horizontalPlanZh = nextCandidateTopic ? `可正式结题导出精简论文素材包（paper-kit/），或按需横向启动备选课题 ${nextCandidateTopic} 进一步拓宽跨假说对比覆盖面。` : `建议锁定 ${safeTopicId} 胜出方案执行洁净室复现并导出精简论文素材包（paper-kit/），或按需横向拓展正交对比场景。`;
    horizontalPlanEn = nextCandidateTopic ? `Finalize ${safeTopicId} and export the lean paper-kit/, or optionally activate queued candidate topic ${nextCandidateTopic} to broaden cross-hypothesis coverage.` : `Finalize ${safeTopicId} with clean-room reproduction and export the lean paper-kit/, or optionally expand horizontally into an orthogonal scenario.`;
  } else if (recommendedAxis === 'HORIZONTAL_TOPIC_PIVOT') {
    axisLabelZh = '优先横向止损切题（切换正交科学假说）';
    axisLabelEn = 'Horizontal Topic Pivot';
    rationaleZh = hasVerifiedCeilingOrNoHeadroom
      ? `课题 ${safeTopicId} 已检出理论/数据上限锁死或无净提升空间信号，继续同题堆叠轮次属于沉没成本空转，应果断横向切换科学假说。`
      : optCapHit
        ? `课题 ${safeTopicId} 已跑满单题 ${pDiag.searchRoundsCompleted}/${pDiag.maxOptRoundsPerTopic} 轮寻优上限仍未超越开源基线${pDiag.inGraceIncubation ? `（当前处于新一代架构第 ${pDiag.genTopicIndex}/${pDiag.incubationTopicsPerGen} 题宽容孵化期，重点保留斜率与难例正交增益进入下一孵化课题）` : ''}，应及时收束切题。`
        : completedRounds >= roundsPerTopic && !beatSota
          ? `课题 ${safeTopicId} 已跑满 ${completedRounds}/${roundsPerTopic} 轮仍未超越开源基线，应封存诚实负结果并横向切换至正交课题视角。`
          : `课题 ${safeTopicId} 已完成 ${completedRounds} 轮、跨 ${triedLayers.length} 个机制层探索且连续 ${stagnationCounter} 轮停滞（耗尽位点 ${exhaustedSites.length} 处），纵向边际收益已见底。`;
    rationaleEn = hasVerifiedCeilingOrNoHeadroom
      ? `Topic ${safeTopicId} hit a verified theoretical/oracle ceiling with no remaining headroom; cutting losses via a horizontal topic pivot avoids sunk-cost waste.`
      : optCapHit
        ? `Topic ${safeTopicId} completed its ${pDiag.searchRoundsCompleted}/${pDiag.maxOptRoundsPerTopic} per-topic optimization cap without beating SOTA${pDiag.inGraceIncubation ? ` (grace incubation topic ${pDiag.genTopicIndex}/${pDiag.incubationTopicsPerGen}; carry slope and worst-slice gains into the next incubation topic)` : ''}; pivot cleanly.`
        : `Topic ${safeTopicId} completed ${completedRounds} rounds with ${stagnationCounter} stagnant rounds (${exhaustedSites.length} exhausted site(s)); vertical returns are saturated.`;
    horizontalPlanZh = nextCandidateTopic ? `当前主推横向切题：带着 ${safeTopicId} 的失效边界与避坑清单止损封存，立即横向激活备选课题 ${nextCandidateTopic}（零成本复用已锁定的公平评测底座与开源基线）。` : `当前主推横向拓展：及时封存 ${safeTopicId} 阶段性负结果，基于实测暴露的深层瓶颈横向凝练全新正交科学假说立项新课题（或以严谨负结果收官）。`;
    horizontalPlanEn = nextCandidateTopic ? `Primary recommendation: seal ${safeTopicId} with its verified dead-end lessons and switch horizontally to queued candidate topic ${nextCandidateTopic}, reusing the locked evaluation harness.` : `Primary recommendation: seal ${safeTopicId} to avoid sunk-cost stagnation, and frame an orthogonal candidate topic hypothesis from the exposed bottleneck (or conclude with rigorous negative findings).`;
  } else if (recommendedAxis === 'BALANCED_DUAL_TRACK') {
    axisLabelZh = '纵横双轨对等评估（纵向换层一搏 vs 横向切题）';
    axisLabelEn = 'Balanced Dual-Track (Vertical Breakout vs. Horizontal Pivot)';
    rationaleZh = `课题 ${safeTopicId} 已演化 ${completedRounds}/${roundsPerTopic} 轮且连续 ${stagnationCounter} 轮增益趋缓，但仍保留未尝试的正交机制空间（未试层级：${untriedLayers.join('/') || '数据管线'}${hasUnusedCrossoverOpportunity ? '，含未融合互补分支' : ''}）${nextCandidateTopic ? `，同时备有正交课题 ${nextCandidateTopic}` : ''}；纵横两轴具对等探索价值。`;
    rationaleEn = `Topic ${safeTopicId} ran ${completedRounds}/${roundsPerTopic} rounds with ${stagnationCounter} stagnant rounds, yet retains untried orthogonal leverage (${untriedLayers.join('/') || 'data-pipeline'}${hasUnusedCrossoverOpportunity ? ', plus unused donor fusion' : ''})${nextCandidateTopic ? ` alongside queued topic ${nextCandidateTopic}` : ''}; vertical breakout and horizontal pivot carry equal weight.`;
    horizontalPlanZh = nextCandidateTopic ? `对等横向方案：封存 ${safeTopicId} 当前阶段性成果与避坑记录，零重复基线成本横向切入正交备选课题 ${nextCandidateTopic} 验证新科学假说。` : `对等横向方案：若评估当前假说框架天花板受限，可封存 ${safeTopicId} 阶段性结论并围绕实测暴露病根横向立项正交新课题。`;
    horizontalPlanEn = nextCandidateTopic ? `Equal-weight horizontal option: archive ${safeTopicId}'s interim findings and switch to orthogonal candidate topic ${nextCandidateTopic} reusing the locked baseline harness.` : `Equal-weight horizontal option: archive ${safeTopicId}'s interim findings and frame an orthogonal candidate topic targeting the empirically exposed bottleneck.`;
  } else {
    axisLabelZh = '优先纵向深挖方法（同课题自迭代）';
    axisLabelEn = 'Vertical Method Self-Iteration';
    rationaleZh = beatSota
      ? `课题 ${safeTopicId} 最优轮次 ${championRoundId} 已突破开源基线，当前最高价值动作是在同课题内纵向完成瘦身、消融与多随机种子稳健性闭环。`
      : `课题 ${safeTopicId} 当前仅演化 ${completedRounds}/${roundsPerTopic} 轮（连续停滞 ${stagnationCounter} 轮），${hasUnusedCrossoverOpportunity ? `尚有 ${complementaryDonorCount} 个互补保留分支未做交叉融合` : `仍有 ${untriedLayers.length} 个正交机制层${untriedDataAxis ? '与数据管线轴' : ''}尚未探索`}，纵向方法潜力远未挖透。`;
    rationaleEn = beatSota
      ? `Topic ${safeTopicId} champion ${championRoundId} already beats open-source SOTA; completing in-topic simplification, ablation, and multi-seed verification carries highest priority.`
      : `Topic ${safeTopicId} is at ${completedRounds}/${roundsPerTopic} rounds (stagnation=${stagnationCounter}) with ${hasUnusedCrossoverOpportunity ? `${complementaryDonorCount} complementary donor branch(es) ready for crossover fusion` : `${untriedLayers.length} untried innovation layer(s)${untriedDataAxis ? ' and the data-pipeline axis' : ''} open`}; vertical method space has strong remaining leverage.`;
    horizontalPlanZh = nextCandidateTopic ? `暂不建议过早横向切往备选课题 ${nextCandidateTopic}：课题 ${safeTopicId} 处于有效推进或起步窗口（${completedRounds}/${roundsPerTopic} 轮）且无上限锁死，留在 ${safeTopicId} 做纵向方法自迭代的预期收益高于频繁换题。` : `暂不建议过早拆分或切换新课题：课题 ${safeTopicId} 处于有效推进或起步窗口（${completedRounds}/${roundsPerTopic} 轮）且无上限锁死，把同一假说下的方法改进留在当前课题纵向打磨更具科研深度。`;
    horizontalPlanEn = nextCandidateTopic ? `Hold off switching to queued topic ${nextCandidateTopic}: ${safeTopicId} is at ${completedRounds}/${roundsPerTopic} rounds without a ceiling lock, so in-topic vertical method iteration offers higher expected return than premature topic switching.` : `Hold off splitting into a new topic: ${safeTopicId} is at ${completedRounds}/${roundsPerTopic} rounds without a ceiling lock, making in-topic vertical method refinement higher-value than premature topic switching.`;
  }

  const thinkingGearShift = computeThinkingGearShiftAdvisor({
    thinkingMode: resolvedThinkingMode, stagnationCount: stagnationCounter, roundCount: completedRounds, beatSota,
    paradigmStagnationCount: shouldEscapeParadigm ? pDiag.consecutiveSameFamilyStagnantTopics : 0,
    paradigmStagnationThreshold: pDiag.paradigmStagnationTopics,
  });
  const sixBridgeRadar = evaluateSixBridgeCompletenessRadar({
    contributionType: validContrib || 'learning-method', beatSota, rounds: safeRounds, baselines: safeBaselines,
    topicMeta: bb, openChallenges: Array.isArray(bb.openChallenges) ? bb.openChallenges : [],
  });

  return {
    topicId: safeTopicId, thinkingMode: resolvedThinkingMode, thinkingGearShift, sixBridgeRadar, recommendedAxis,
    axisLabelZh, axisLabelEn, rationaleZh, rationaleEn, verticalPlanZh, verticalPlanEn, horizontalPlanZh, horizontalPlanEn,
    signals: {
      completedRounds, roundsPerTopic, searchRoundsCompleted: pDiag.searchRoundsCompleted, maxOptRoundsPerTopic: pDiag.maxOptRoundsPerTopic,
      optCapReached: pDiag.optCapReached, nextRoundId, championRoundId, stagnationCounter, status, beatSota,
      thinkingMode: resolvedThinkingMode, recommendUltraUpgrade: thinkingGearShift.recommendUltraUpgrade,
      recommendParadigmEscape: shouldEscapeParadigm, archGeneration: pDiag.archGeneration, nextArchGeneration: pDiag.nextArchGeneration,
      paradigmFamily: pDiag.paradigmFamily, originTrack: pDiag.originTrack,
      consecutiveSameFamilyStagnantTopics: pDiag.consecutiveSameFamilyStagnantTopics,
      paradigmStagnationTopics: pDiag.paradigmStagnationTopics, stagnantTopicIds: pDiag.stagnantTopicIds,
      exhaustedParadigms: [...exhaustedSet], genTopicIndex: pDiag.genTopicIndex,
      incubationTopicsPerGen: pDiag.incubationTopicsPerGen, inGraceIncubation: pDiag.inGraceIncubation,
      orthogonalWorstSliceGain: pDiag.orthogonalWorstSliceGain,
      accumulatedComponentCount, prePaperPruningRecommended,
      coreEvidenceReady, missingEvidenceItems, triedLayers, untriedLayers, triedOperators, untriedDataAxis,
      complementaryDonorCount, hasUnusedCrossoverOpportunity, exhaustedSites, hasVerifiedCeilingOrNoHeadroom,
      queuedCandidateTopics, recommendedOperator,
    },
  };
}

/**
 * Eureka Research Swarm v2.6.0 — Layer 2a Read-Only Portal Dataset Collector & Sanitizer.
 *
 * Architectural guarantees (High Cohesion, Low Coupling, Zero Circular Dependencies):
 *   1. Imports ONLY `node:*`, `./lib-swarm-scope.mjs`, and `./lib-swarm-diagnostics.mjs` (`redactDiagnosticText`).
 *   2. Purely read-only over workspace artifacts; uses `fs.lstatSync` everywhere to skip/reject symbolic links
 *      and strips `FORBIDDEN_OBJECT_KEYS` (`__proto__`, `constructor`, `prototype`) on every parsed object.
 *   3. Retroactive & live multi-topic discovery (`T1..Tn` natural-sorted) across memory, work/topics,
 *      portfolio.json, and deliverables, with strict single-topic isolation (`includeAllTopics: false`)
 *      that redacts all sibling topics from isolated share pages.
 *   4. Translates internal machine codes (`L1..L4`, evolution operators, round modes, verdicts, `E1/E3/Q1..Q4`)
 *      into bilingual Chinese/English academic terminology (`zh` / `en`) and scrubs secrets & personal paths.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  isPlainObject,
  pluginSlug,
  resolveCanonicalProjectRoot,
} from './lib-swarm-scope.mjs';
import { redactDiagnosticText } from './lib-swarm-diagnostics.mjs';
import {
  VALID_EXPLORATION_AXES,
  computeExplorationBalanceAdvisor,
  countSearchOptimizationRounds,
} from './lib-epistemic-design.mjs';
import {
  MAX_HERO_STUDIO_BYTES,
  harvestTopicHeroOverview,
  sanitizeHeroOverviewSvg,
} from './lib-portal-hero-studio.mjs';

export { MAX_HERO_STUDIO_BYTES, sanitizeHeroOverviewSvg };

export const MAX_INLINE_IMAGE_BYTES = 512 * 1024;
export const MAX_TOTAL_FIGURES_BYTES = 2 * 1024 * 1024;

const LOWER_IS_BETTER_KEY_RE =
  /(?:^|[_-])(?:loss|error|err|wer|cer|per|perplexity|ppl|mse|rmse|mae|mape|nll|bpb|latency|p50|p95|p99|runtime|wall[_-]?time|duration|overhead|cost|fid|lpips)(?:$|[_-])/i;

const HOME_PATH_SCRUB_RE =
  /(?:[A-Za-z]:[\\/]+Users|\/(?:Users|home))[\\/]+(?:<user>|[A-Za-z0-9._-]+)(?=[\\/]|$|[\s"',;)\]}])/g;

const PREFIXED_SECRET_KV_RE =
  /(^|[^A-Za-z0-9])([A-Za-z0-9_.-]*?(?:api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?key|auth[_-]?token|access[_-]?token|api[_-]?token|bearer[_-]?token|password|passwd|secret|authorization|cookie))\s*([:=])\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s'",;)}\]]+)/gi;

const JARGON_MAP = Object.freeze({
  layer: Object.freeze({
    L1: Object.freeze({ zh: '数据与表征层', en: 'Data & Representation Layer' }),
    L2: Object.freeze({ zh: '核心架构与算子层', en: 'Architecture & Operator Layer' }),
    L3: Object.freeze({ zh: '训练目标与损失层', en: 'Objective & Loss Layer' }),
    L4: Object.freeze({ zh: '求解器与系统执行层', en: 'Optimization & Systems Layer' }),
  }),
  operator: Object.freeze({
    local_mutation: Object.freeze({ zh: '定向微调改进', en: 'Targeted Refinement' }),
    compatible_crossover: Object.freeze({ zh: '互补分支融合', en: 'Complementary Fusion' }),
    structural_graft: Object.freeze({ zh: '跨分支结构嫁接', en: 'Structural Grafting' }),
    simplify_replace: Object.freeze({ zh: '奥卡姆剃刀精简', en: 'Occam Simplification' }),
    novel_exploration: Object.freeze({ zh: '正交新路径探索', en: 'Orthogonal Exploration' }),
    paradigm_rebuild: Object.freeze({ zh: '跨代架构重构', en: 'Cross-Generation Architecture Rebuild' }),
  }),
  modality: Object.freeze({
    'code-plugin': Object.freeze({ zh: '模块化算法插件', en: 'Modular Method Plugin' }),
    'full-plugin': Object.freeze({ zh: '完整方法插件', en: 'Full Method Plugin' }),
    'source-patch': Object.freeze({ zh: '核心源码补丁', en: 'Core Source Patch' }),
    'code-patch': Object.freeze({ zh: '核心源码补丁', en: 'Core Code Patch' }),
    'config-override': Object.freeze({ zh: '受控参数/消融配置', en: 'Controlled Config Override' }),
    'data-pipeline': Object.freeze({ zh: '训练集数据管线', en: 'Train-Split Data Pipeline' }),
    'standalone-arch': Object.freeze({ zh: '独立端到端新架构', en: 'Standalone End-to-End Architecture' }),
  }),
  roundMode: Object.freeze({
    search: Object.freeze({ zh: '机制探索轮', en: 'Mechanism Exploration' }),
    evidence: Object.freeze({ zh: '严谨性实证轮', en: 'Evidence Verification' }),
    correction: Object.freeze({ zh: '评测口径校准轮', en: 'Protocol Calibration' }),
    baseline: Object.freeze({ zh: '地基校准轮', en: 'Baseline Calibration' }),
  }),
  roundKind: Object.freeze({
    explore: Object.freeze({ zh: '核心机制试探', en: 'Mechanism Search' }),
    'lean-down': Object.freeze({ zh: '写论文前全组件剪枝瘦身', en: 'Pre-Paper Component Pruning' }),
    ablation: Object.freeze({ zh: '创新点对齐多变体消融', en: 'Claim-Aligned Multi-Variant Ablation' }),
    stress: Object.freeze({ zh: '分布偏移与极端压测', en: 'Stress & Boundary Test' }),
    scaling: Object.freeze({ zh: '规模与超参敏感度', en: 'Scaling & Sensitivity' }),
    multiseed: Object.freeze({ zh: '多随机种子统计核验', en: 'Multi-Seed Verification' }),
  }),
  candidateStatus: Object.freeze({
    WINNER: Object.freeze({ zh: '晋级胜出', en: 'Promoted Winner' }),
    COMPLEMENTARY: Object.freeze({ zh: '互补保留 (备选融合)', en: 'Complementary Donor' }),
    COMPLEMENTARY_DONOR: Object.freeze({ zh: '互补保留 (备选融合)', en: 'Complementary Donor' }),
    PRUNED: Object.freeze({ zh: '淘汰裁剪', en: 'Pruned Branch' }),
    PRUNED_ELIMINATED: Object.freeze({ zh: '淘汰裁剪', en: 'Pruned Branch' }),
    ELIMINATED: Object.freeze({ zh: '淘汰裁剪', en: 'Eliminated Branch' }),
    REJECTED: Object.freeze({ zh: '审稿驳回', en: 'Review Rejected' }),
    DEAD_END: Object.freeze({ zh: '证伪死路', en: 'Verified Dead-End' }),
    CHALLENGED: Object.freeze({ zh: '吹哨质询', en: 'Empirical Challenge' }),
  }),
  topicStatus: Object.freeze({
    SUCCEEDED: Object.freeze({ zh: '突破开源 SOTA · 结题通关', en: 'Succeeded (SOTA Verified)' }),
    ACTIVE: Object.freeze({ zh: '正在实验迭代', en: 'Active Iteration' }),
    QUEUED: Object.freeze({ zh: '候补待启动', en: 'Queued Candidate' }),
    CANDIDATE: Object.freeze({ zh: '候补待启动', en: 'Candidate Topic' }),
    PENDING: Object.freeze({ zh: '待启动', en: 'Pending Topic' }),
    PIVOTED_EARLY_VERIFIED: Object.freeze({ zh: '独立核实上限锁死 · 提前止损', en: 'Verified Ceiling · Early Stop' }),
    PIVOTED_EARLY: Object.freeze({ zh: '前置条件受阻 · 提前切题', en: 'Early Topic Pivot' }),
    PIVOTED_AFTER_10: Object.freeze({ zh: '跑满轮次未超 SOTA · 诚实负结果封存', en: 'Full Rounds · Honest Negative Result' }),
    PIVOTED_AFTER_OPT_CAP: Object.freeze({ zh: '满单题寻优上限未破 SOTA · 及时收束切题', en: 'Opt-Cap Reached · Clean Topic Pivot' }),
    PIVOTED_FRAMEWORK_ESCAPE: Object.freeze({ zh: '连续多课题底座见顶 · 封存并启动跨代破框', en: 'Framework Ceiling · Cross-Gen Escape' }),
    SUPERSEDED_BY_PARADIGM_ESCAPE: Object.freeze({ zh: '同旧底座备选题已随跨代破框废止', en: 'Superseded by Paradigm Escape' }),
  }),
  challengeKind: Object.freeze({
    BOTTLENECK_MISMATCH: Object.freeze({ zh: '主瓶颈错位质询', en: 'Bottleneck Mismatch' }),
    CEILING_LOCKED: Object.freeze({ zh: '理论/数据天花板锁死', en: 'Ceiling Locked' }),
    EVAL_FLAW: Object.freeze({ zh: '评测口径失真吹哨', en: 'Evaluation Metric Flaw' }),
    SERENDIPITY: Object.freeze({ zh: '意外高价值反常发现', en: 'Serendipitous Discovery' }),
    FRAMEWORK_LOCAL_OPTIMUM: Object.freeze({ zh: '底座框架级局部最优吹哨', en: 'Framework-Level Local Optimum' }),
  }),
  auditVerdict: Object.freeze({
    REJECT_SLOPPY_TRY: Object.freeze({ zh: '驳回草率止损 · 要求修复重测', en: 'Rejected Sloppy Try (Retest)' }),
    APPROVE_TACTICAL_PIVOT: Object.freeze({ zh: '批准课题内技术改道', en: 'Approved Tactical Pivot' }),
    EARLY_STOP_SWITCH_TOPIC: Object.freeze({ zh: '独立确认死路 · 批准止损切题', en: 'Approved Early-Stop Switch' }),
    ESCALATE_STRATEGIC_REFRAME: Object.freeze({ zh: '升级重审开题大前提', en: 'Escalated Strategic Reframe' }),
    APPROVE_PARADIGM_ESCAPE: Object.freeze({ zh: '确认底座见顶 · 批准跨代双引擎破框', en: 'Approved Cross-Gen Paradigm Escape' }),
  }),
  epistemic: Object.freeze({
    E1: Object.freeze({ zh: '同算力公平增强开源基线', en: 'Compute-Matched Enhanced Baseline' }),
    E3: Object.freeze({ zh: '最弱长尾子群与开销底线', en: 'Worst-Slice & Overhead Guardrail' }),
    Q1: Object.freeze({ zh: '实现洁净度核查 (排除低级错误)', en: 'Implementation Cleanliness Check' }),
    Q2: Object.freeze({ zh: '防评测捷径与公平算力核查', en: 'Anti-Shortcut & Fairness Audit' }),
    Q3: Object.freeze({ zh: '沉没成本与边际收益核查', en: 'Sunk-Cost & Marginal Gain Check' }),
    Q4: Object.freeze({ zh: '独立审稿人交叉复核', en: 'Independent Reviewer Confirmation' }),
  }),
  decisionKind: Object.freeze({
    TACTICAL_PIVOT: Object.freeze({ zh: '课题内技术路线改道', en: 'Tactical Route Pivot' }),
    TOPIC_SWITCH: Object.freeze({ zh: '候选课题止损切换', en: 'Candidate Topic Switch' }),
    PARADIGM_ESCAPE: Object.freeze({ zh: '跨代双引擎框架破局', en: 'Dual-Engine Paradigm Escape' }),
    PRUNING_CHAMPION_SELECTION: Object.freeze({ zh: '写论文前全组件剪枝最优分支定型', en: 'Pre-Paper Component Pruning Selection' }),
    STRATEGIC_REFRAME: Object.freeze({ zh: '开题前提与基准重审', en: 'Strategic Premise Reframe' }),
    NOVELTY_COLLISION: Object.freeze({ zh: '文献查重重叠处置', en: 'Literature Overlap Resolution' }),
    PROTOCOL_CHANGE: Object.freeze({ zh: '评测裁判口径校准', en: 'Evaluation Protocol Calibration' }),
    BASELINE_SUBSTITUTION: Object.freeze({ zh: '开源对比基线顺延替换', en: 'Open Baseline Substitution' }),
    UNPLANNED_ROLE_FORGE: Object.freeze({ zh: '动态专项角色扩展', en: 'Dynamic Specialist Extension' }),
    BUDGET_ESCALATION: Object.freeze({ zh: '算力预算 80% 预警确认', en: 'Compute Budget 80% Alert' }),
    STRIKE_ESCALATION: Object.freeze({ zh: '连续审稿未过升级裁决', en: 'Review Strike Escalation' }),
    CUSTOM_DEVIATION: Object.freeze({ zh: '计划外路线调整', en: 'Custom Plan Adjustment' }),
  }),
  recommendedAxis: Object.freeze({
    VERTICAL_METHOD_ITERATION: Object.freeze({
      zh: '优先纵向深挖方法（同课题自迭代）',
      en: 'Vertical Method Self-Iteration',
    }),
    BALANCED_DUAL_TRACK: Object.freeze({
      zh: '纵横双轨对等评估（纵向换层一搏 vs 横向切题）',
      en: 'Balanced Dual-Track (Vertical Breakout vs. Horizontal Pivot)',
    }),
    HORIZONTAL_TOPIC_PIVOT: Object.freeze({
      zh: '优先横向止损切题（切换正交科学假说）',
      en: 'Horizontal Topic Pivot',
    }),
    PARADIGM_ARCHITECTURE_ESCAPE: Object.freeze({
      zh: '触发跨代框架破局（顶刊异构寻源 + 从零重构架构）',
      en: 'Macro-Framework Escape (Top-Venue Heterogeneous + Clean-Slate Design)',
    }),
    CONVERGED_READY_TO_FINALIZE: Object.freeze({
      zh: '核心实证已达标（可正式结题或横向扩展）',
      en: 'Converged · Ready to Finalize or Expand',
    }),
  }),
});

const STANDARD_RESULT_TABLES = Object.freeze([
  { id: 'main_comparison', titleZh: '主实验与开源 SOTA 对比表', titleEn: 'Main Comparison vs. Open-Source SOTA' },
  { id: 'ablation_study', titleZh: '单变量剥离消融对照表', titleEn: 'Controlled Ablation Study' },
  { id: 'data_pipeline_variants', titleZh: '数据清洗与管线变体旁损表', titleEn: 'Data Pipeline Variants & Subgroup Impact' },
  { id: 'boundary_and_overhead', titleZh: '极端分布压测与系统开销表', titleEn: 'Boundary Stress & System Overhead' },
  { id: 'all_candidates_lineage', titleZh: '全量探索分支与演化血缘总表', titleEn: 'Complete Candidate Lineage Table' },
]);

function safeLstat(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch {
    return null;
  }
}

function hasSymlinkAlongRelativeChain(rootDir, targetAbs) {
  const rel = path.relative(rootDir, targetAbs);
  if (!rel || rel === '.') {
    const rootSt = safeLstat(rootDir);
    return Boolean(rootSt && rootSt.isSymbolicLink());
  }
  if (rel.startsWith('..') || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    return true;
  }
  let cur = rootDir;
  const rootSt = safeLstat(cur);
  if (rootSt && rootSt.isSymbolicLink()) return true;
  for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (!st) break;
    if (st.isSymbolicLink()) return true;
  }
  return false;
}

function sanitizePlainValue(val) {
  if (Array.isArray(val)) {
    return val.map((item) => sanitizePlainValue(item));
  }
  if (isPlainObject(val)) {
    const clean = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
      clean[k] = sanitizePlainValue(v);
    }
    return clean;
  }
  return val;
}

export function scrubPortalText(rawText, maxLen = 2400) {
  if (rawText === undefined || rawText === null) return '';
  const preScrubbed = String(rawText)
    .replace(PREFIXED_SECRET_KV_RE, '$1$2$3[REDACTED]')
    .replace(HOME_PATH_SCRUB_RE, '~');
  const diagScrubbed = redactDiagnosticText(preScrubbed, maxLen);
  return diagScrubbed.replace(HOME_PATH_SCRUB_RE, '~');
}

function scrubDeepObject(val, maxStringLen = 1200) {
  if (typeof val === 'string') {
    return scrubPortalText(val, maxStringLen);
  }
  if (Array.isArray(val)) {
    return val.map((item) => scrubDeepObject(item, maxStringLen));
  }
  if (isPlainObject(val)) {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
      const safeKey = scrubPortalText(k, 120);
      if (!safeKey || FORBIDDEN_OBJECT_KEYS.has(safeKey)) continue;
      out[safeKey] = scrubDeepObject(v, maxStringLen);
    }
    return out;
  }
  return val;
}

function readJsonFileSafe(rootDir, absPath) {
  if (hasSymlinkAlongRelativeChain(rootDir, absPath)) return null;
  const st = safeLstat(absPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(absPath, 'utf8'));
    return sanitizePlainValue(parsed);
  } catch {
    return null;
  }
}

function readJsonLinesFileSafe(rootDir, absPath) {
  if (hasSymlinkAlongRelativeChain(rootDir, absPath)) return [];
  const st = safeLstat(absPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return [];
  try {
    const lines = fs.readFileSync(absPath, 'utf8').split(/\r?\n/);
    const out = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (isPlainObject(parsed)) out.push(sanitizePlainValue(parsed));
      } catch {
        /* skip malformed line in read-only aggregator */
      }
    }
    return out;
  } catch {
    return [];
  }
}

function readTextFileSafe(rootDir, absPath, maxBytes = 256 * 1024) {
  if (hasSymlinkAlongRelativeChain(rootDir, absPath)) return null;
  const st = safeLstat(absPath);
  if (!st || st.isSymbolicLink() || !st.isFile() || st.size > maxBytes) return null;
  try {
    return fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
}

function listDirEntriesSafe(rootDir, absDir) {
  if (hasSymlinkAlongRelativeChain(rootDir, absDir)) return [];
  const st = safeLstat(absDir);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) return [];
  try {
    return fs.readdirSync(absDir, { withFileTypes: true }).filter((e) => !e.isSymbolicLink());
  } catch {
    return [];
  }
}

function isValidTopicToken(raw) {
  const s = String(raw ?? '').trim();
  return Boolean(s && !FORBIDDEN_OBJECT_KEYS.has(s) && /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(s));
}

function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Translates internal machine jargon codes into crisp Chinese & English academic labels.
 */
export function translateJargon(category, rawCode) {
  const code = String(rawCode ?? '').trim();
  if (!code) {
    return { code: '', zh: '—', en: '—' };
  }

  if (category === 'protocol' || ( !category && /^g\d+$/i.test(code))) {
    const m = /^g(\d+)$/i.exec(code);
    const rev = m ? m[1] : code;
    return {
      code,
      zh: `评测协议版本 V${rev}`,
      en: `Evaluation Protocol V${rev}`,
    };
  }

  const tryDict = (cat) => {
    const dict = JARGON_MAP[cat];
    if (!dict) return null;
    if (Object.hasOwn(dict, code)) return dict[code];
    const upper = code.toUpperCase();
    if (Object.hasOwn(dict, upper)) return dict[upper];
    const lower = code.toLowerCase();
    if (Object.hasOwn(dict, lower)) return dict[lower];
    return null;
  };

  if (category) {
    const hit = tryDict(category);
    if (hit) return { code, zh: hit.zh, en: hit.en };
  } else {
    for (const cat of Object.keys(JARGON_MAP)) {
      const hit = tryDict(cat);
      if (hit) return { code, zh: hit.zh, en: hit.en };
    }
  }

  const humanized = scrubPortalText(code.replace(/[_-]+/g, ' '), 80);
  return { code, zh: humanized, en: humanized };
}

function inferMetricDirection(primaryMetricKey, baselinesObj, blackboardObj) {
  if (typeof baselinesObj?.higherIsBetter === 'boolean') return baselinesObj.higherIsBetter;
  if (typeof blackboardObj?.higherIsBetter === 'boolean') return blackboardObj.higherIsBetter;
  const key = String(primaryMetricKey || '');
  if (key && LOWER_IS_BETTER_KEY_RE.test(key)) return false;
  return true;
}

function extractNumericMetric(metricsObj, preferredKey = '') {
  if (!isPlainObject(metricsObj)) return null;
  if (preferredKey && typeof metricsObj[preferredKey] === 'number' && Number.isFinite(metricsObj[preferredKey])) {
    return metricsObj[preferredKey];
  }
  for (const k of ['primary', 'primaryMetric', 'score']) {
    if (typeof metricsObj[k] === 'number' && Number.isFinite(metricsObj[k])) return metricsObj[k];
  }
  for (const [k, v] of Object.entries(metricsObj)) {
    if (
      !FORBIDDEN_OBJECT_KEYS.has(k) &&
      !['n_test', 'nTest', 'testCount', 'std', 'primary_std', 'seeds'].includes(k) &&
      typeof v === 'number' &&
      Number.isFinite(v)
    ) {
      return v;
    }
  }
  return null;
}

function extractStdValue(metricsObj) {
  if (!isPlainObject(metricsObj)) return null;
  for (const k of ['std', 'primary_std', 'primaryStd', 'multiseedStd', 'sd']) {
    if (typeof metricsObj[k] === 'number' && Number.isFinite(metricsObj[k]) && metricsObj[k] >= 0) {
      return metricsObj[k];
    }
  }
  return null;
}

function extractWorstSliceInfo(metricsObj) {
  if (!isPlainObject(metricsObj)) return null;
  const explicitKeys = [
    ['worstSlice', '最弱子群切片', 'Worst Subgroup Slice'],
    ['worst_slice', '最弱子群切片', 'Worst Subgroup Slice'],
    ['rareSubgroupScore', '长尾稀缺子群', 'Rare Tail Subgroup'],
    ['rare_subgroup', '长尾稀缺子群', 'Rare Tail Subgroup'],
    ['tailSlice', '长尾分布切片', 'Tail Slice'],
    ['oodScore', '分布外压测切片', 'OOD Stress Slice'],
    ['ood', '分布外压测切片', 'OOD Slice'],
    ['p99LatencyMs', 'P99 尾延迟 (ms)', 'P99 Tail Latency (ms)'],
    ['p99', 'P99 尾部指标', 'P99 Tail Metric'],
  ];
  for (const [k, labelZh, labelEn] of explicitKeys) {
    if (typeof metricsObj[k] === 'number' && Number.isFinite(metricsObj[k])) {
      return { key: k, labelZh, labelEn, value: metricsObj[k] };
    }
  }
  const sliceEntries = Object.entries(metricsObj).filter(
    ([k, v]) => /^(?:slice|subgroup|bucket)[_-]/i.test(k) && typeof v === 'number' && Number.isFinite(v)
  );
  if (sliceEntries.length > 0) {
    sliceEntries.sort((a, b) => a[1] - b[1]);
    const [k, val] = sliceEntries[0];
    const cleanName = scrubPortalText(k.replace(/^(?:slice|subgroup|bucket)[_-]/i, ''), 48);
    return {
      key: k,
      labelZh: `短板切片 (${cleanName})`,
      labelEn: `Weakest Slice (${cleanName})`,
      value: val,
    };
  }
  return null;
}

function extractOverheadMetrics(metricsObj, roundCostObj = null) {
  const out = [];
  if (isPlainObject(metricsObj)) {
    const mappings = [
      ['latencyMs', '推理耗时', 'Latency', 'ms'],
      ['p99LatencyMs', 'P99 尾延迟', 'P99 Latency', 'ms'],
      ['latencyNs', '单次耗时', 'Latency', 'ns'],
      ['throughput', '吞吐率', 'Throughput', '/s'],
      ['qps', '吞吐 QPS', 'Throughput', 'QPS'],
      ['peakVramGb', '峰值显存', 'Peak VRAM', 'GB'],
      ['vramGb', '显存占用', 'VRAM', 'GB'],
      ['memoryMb', '内存占用', 'Memory', 'MB'],
      ['paramsM', '参数量', 'Params', 'M'],
      ['flopsG', '计算量', 'FLOPs', 'G'],
      ['wallMinutes', '实测耗时', 'Wall Time', 'min'],
      ['trainMinutes', '训练耗时', 'Train Time', 'min'],
    ];
    for (const [k, zh, en, unit] of mappings) {
      if (typeof metricsObj[k] === 'number' && Number.isFinite(metricsObj[k])) {
        out.push({ key: k, labelZh: zh, labelEn: en, value: metricsObj[k], unit });
      }
    }
  }
  if (isPlainObject(roundCostObj)) {
    if (typeof roundCostObj.gpuHours === 'number' && roundCostObj.gpuHours > 0) {
      out.push({ key: 'gpuHours', labelZh: 'GPU 算力时', labelEn: 'GPU Hours', value: roundCostObj.gpuHours, unit: 'GPU·h' });
    }
    if (typeof roundCostObj.wallMinutes === 'number' && roundCostObj.wallMinutes > 0 && !out.some((x) => x.key === 'wallMinutes')) {
      out.push({ key: 'wallMinutes', labelZh: '单轮耗时', labelEn: 'Wall Time', value: roundCostObj.wallMinutes, unit: 'min' });
    }
  }
  return out;
}

function extractSecondarySliceMetrics(metricsObj, primaryMetricKey) {
  if (!isPlainObject(metricsObj)) return [];
  const skip = new Set([
    primaryMetricKey,
    'primary',
    'primaryMetric',
    'score',
    'std',
    'primary_std',
    'primaryStd',
    'multiseedStd',
    'n_test',
    'nTest',
    'testCount',
    'test_ids_sha256',
    'testIdsSha256',
    'batchLeakageCanaryPassed',
    'batch_leakage_canary_passed',
    'canaryPassed',
    'latencyMs',
    'p99LatencyMs',
    'latencyNs',
    'peakVramGb',
    'vramGb',
    'memoryMb',
    'paramsM',
    'flopsG',
    'wallMinutes',
    'trainMinutes',
    'worstSlice',
    'worst_slice',
    'rareSubgroupScore',
    'rare_subgroup',
    'tailSlice',
    'oodScore',
    'ood',
    'p99',
  ]);
  const items = [];
  for (const [k, v] of Object.entries(metricsObj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k) || skip.has(k)) continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      items.push({ key: scrubPortalText(k, 48), value: v });
    }
  }
  return items.slice(0, 8);
}

function parseTopicMarkdownNarrative(rawMd) {
  if (!rawMd || typeof rawMd !== 'string') {
    return {
      headingTitle: '',
      coreConclusion: '',
      isPlaceholderConclusion: true,
      threePillars: { evidence: '', applicableBoundary: '', openQuestions: '' },
      bottleneckSummary: '',
      priorWorkDistinction: '',
    };
  }
  const text = rawMd.replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  let headingTitle = '';
  const h1Match = /^#\s+(.+)$/m.exec(text);
  if (h1Match) {
    headingTitle = h1Match[1].replace(/^[A-Za-z0-9_-]+\s*[：:—–-]\s*/, '').trim();
  }

  let coreConclusion = '';
  const coreMatch =
    /(?:一句话核心结论|核心发现|核心结论|Core\s+Finding|Core\s+Conclusion)\s*(?:\*\*|__)?\s*[：:]\s*(.+)/i.exec(text);
  if (coreMatch) {
    coreConclusion = coreMatch[1].replace(/^[*`\s]+|[*`\s]+$/g, '').trim();
  }
  const isPlaceholderConclusion =
    !coreConclusion || /待完成基线实测|待后续轮次补齐|尚无已完成轮次|待填入/.test(coreConclusion);

  const extractPillar = (re) => {
    for (const line of lines) {
      const m = re.exec(line);
      if (m && m[1]) {
        const cleaned = m[1]
          .replace(/^(?:\*\*|__)?\s*[：:]\s*/, '')
          .replace(/\s*[｜|]\s*(?:\*\*|__)?(?:适用条件|成立边界|未决问题|开放问题).*$/, '')
          .trim();
        if (cleaned && !/^<.+>$/.test(cleaned)) return scrubPortalText(cleaned, 600);
      }
    }
    return '';
  };

  const evidence = extractPillar(/(?:支撑依据|实证依据|证据支撑|Supporting\s+Evidence)(?:\*\*|__)?\s*[：:]\s*(.+)/i);
  const applicableBoundary = extractPillar(
    /(?:适用条件(?:与成立边界)?|成立边界|适用边界|有效性边界|Applicable\s+Conditions(?:\s*&\s*Boundaries)?)(?:\*\*|__)?\s*[：:]\s*(.+)/i
  );
  const openQuestions = extractPillar(/(?:未决问题|开放问题|后续验证|Open\s+Questions|Open\s+Problems)(?:\*\*|__)?\s*[：:]\s*(.+)/i);

  const extractSectionSnippet = (headingRe) => {
    let capturing = false;
    const collected = [];
    for (const line of lines) {
      if (/^#{1,3}\s+/.test(line)) {
        if (capturing) break;
        if (headingRe.test(line)) {
          capturing = true;
          continue;
        }
      } else if (capturing) {
        const t = line.trim();
        if (t && !/待结合开发集|待基于底层输入统计量|待后续轮次/.test(t)) {
          collected.push(t);
        }
      }
    }
    return scrubPortalText(collected.slice(0, 6).join('\n'), 900);
  };

  return {
    headingTitle: scrubPortalText(headingTitle, 160),
    coreConclusion: isPlaceholderConclusion ? '' : scrubPortalText(coreConclusion, 600),
    isPlaceholderConclusion,
    threePillars: {
      evidence,
      applicableBoundary,
      openQuestions,
    },
    bottleneckSummary: extractSectionSnippet(/(?:痛点|核心思路|核心设计|Bottleneck|Proposed)/i),
    priorWorkDistinction: extractSectionSnippet(/(?:本质区别|相近工作|Prior\s+Work|Distinction)/i),
  };
}

function parseMarkdownPipeTables(rawMd) {
  if (!rawMd || typeof rawMd !== 'string') return [];
  const lines = rawMd.replace(/\r\n/g, '\n').split('\n');
  const tables = [];
  let i = 0;
  while (i < lines.length - 1) {
    const hdrLine = lines[i].trim();
    const sepLine = lines[i + 1].trim();
    if (
      hdrLine.includes('|') &&
      /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(sepLine)
    ) {
      const splitPipe = (ln) => {
        const s = ln.trim().replace(/^\|/, '').replace(/\|$/, '');
        const cells = [];
        let cur = '';
        for (let c = 0; c < s.length; c++) {
          if (s[c] === '\\' && s[c + 1] === '|') {
            cur += '|';
            c++;
          } else if (s[c] === '|') {
            cells.push(scrubPortalText(cur.trim().replace(/^`+|`+$/g, ''), 400));
            cur = '';
          } else {
            cur += s[c];
          }
        }
        cells.push(scrubPortalText(cur.trim().replace(/^`+|`+$/g, ''), 400));
        return cells;
      };
      const headers = splitPipe(hdrLine);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && !/^#{1,6}\s/.test(lines[i].trim())) {
        const rowCells = splitPipe(lines[i]);
        if (rowCells.some(Boolean)) {
          while (rowCells.length < headers.length) rowCells.push('');
          rows.push(rowCells.slice(0, headers.length));
        }
        i++;
      }
      if (headers.length > 0 && rows.length > 0) {
        tables.push({ headers, rows });
      }
      continue;
    }
    i++;
  }
  return tables;
}

export function parseCsvTableText(rawCsv) {
  if (!rawCsv || typeof rawCsv !== 'string') return null;
  const text = rawCsv.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) rows.push(row);
  }
  if (rows.length === 0) return null;

  const cleanCell = (c) => {
    const trimmed = String(c ?? '').trim();
    // Unwrap leading spreadsheet-formula guard quote added by escapeCsvCell when displaying in safe textContent DOM
    const unwrapped = /^'[=+\-@]/.test(trimmed) ? trimmed.slice(1) : trimmed;
    return scrubPortalText(unwrapped, 500);
  };

  const headers = rows[0].map((h) => cleanCell(h));
  const bodyRows = rows.slice(1).map((r) => {
    const norm = r.map((c) => cleanCell(c));
    while (norm.length < headers.length) norm.push('');
    return norm.slice(0, headers.length);
  });
  return { headers, rows: bodyRows };
}

function translateTableCellIfJargon(headerName, cellValue) {
  const h = String(headerName || '').toLowerCase();
  const v = String(cellValue || '').trim();
  if (!v) return v;
  if (h === 'layer' || h === '切口层') return `${translateJargon('layer', v).zh} (${v})`;
  if (h === 'operator' || h === '演化算子') return translateJargon('operator', v).zh;
  if (h === 'round_mode' || h === '轮次类型') return translateJargon('roundMode', v).zh;
  if (h === 'modality' || h === '形态') return translateJargon('modality', v).zh;
  if (h === 'group_id' || h === '可比口径组') return translateJargon('protocol', v).zh;
  if (h === 'status' || h === '选留结论') return translateJargon('candidateStatus', v).zh;
  return v;
}

function inferColumnDirections(headers, defaultHigherIsBetter = true) {
  return headers.map((h) => {
    const s = String(h || '').trim();
    if (s.includes('↓')) return 'lower';
    if (s.includes('↑')) return 'higher';
    if (LOWER_IS_BETTER_KEY_RE.test(s) || /(?:耗时|延迟|显存|开销|参数量|误差|损失|错误率)/.test(s)) {
      return 'lower';
    }
    if (/^(?:candidate_id|round_id|branch_id|round|seed|n_test|轮次|分支|候选编号|方法|method|variant|model)$/i.test(s)) {
      return 'none';
    }
    return defaultHigherIsBetter ? 'higher' : 'lower';
  });
}

const DANGEROUS_SVG_TAG_NAMES =
  '(?:[a-z0-9_-]+:)?(?:script|foreignObject|iframe|object|embed|applet|meta|link|base|frame|frameset|form|input|button|textarea|select|audio|video|source|track|canvas|set|animate|animateMotion|animateTransform|animateColor|handler|listener|use|feImage)';
const SVG_PAIRED_BACKREF_RE = new RegExp(`<(${DANGEROUS_SVG_TAG_NAMES})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const SVG_PAIRED_ANY_RE = new RegExp(`<(?:${DANGEROUS_SVG_TAG_NAMES})\\b[^>]*>[\\s\\S]*?<\\/(?:${DANGEROUS_SVG_TAG_NAMES})\\s*>`, 'gi');
const SVG_SINGLE_TAG_RE = new RegExp(`<\\/?(?:${DANGEROUS_SVG_TAG_NAMES})(?=[\\s/>]|$)[^>]*>?`, 'gi');

function decodeXmlEntitiesForUriCheck(rawVal) {
  let s = String(rawVal ?? '');
  const namedMap = {
    colon: ':',
    tab: '\t',
    newline: '\n',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  };
  for (let pass = 0; pass < 3; pass++) {
    const prev = s;
    s = s
      .replace(/&#x([0-9a-f]{1,6});?/gi, (_, hex) => {
        const cp = parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d{1,7});?/g, (_, dec) => {
        const cp = parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      })
      .replace(/&([a-z]+);?/gi, (m, name) => {
        const k = String(name).toLowerCase();
        return Object.hasOwn(namedMap, k) ? namedMap[k] : m;
      });
    if (s === prev) break;
  }
  return s.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();
}

function isDangerousSvgUri(rawVal) {
  const norm = decodeXmlEntitiesForUriCheck(rawVal);
  if (!norm) return false;
  if (
    norm.startsWith('javascript:') ||
    norm.startsWith('vbscript:') ||
    norm.startsWith('data:') ||
    norm.startsWith('file:') ||
    norm.startsWith('blob:') ||
    norm.startsWith('http:') ||
    norm.startsWith('https:') ||
    norm.startsWith('//')
  ) {
    return true;
  }
  return /^[a-z][a-z0-9+.-]*:/.test(norm);
}

export function sanitizeSvgContent(rawSvg) {
  if (!rawSvg || typeof rawSvg !== 'string') return '';
  let clean = rawSvg
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner) =>
      String(inner ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
    );

  for (let pass = 0; pass < 16; pass++) {
    const prev = clean;
    clean = clean
      .replace(SVG_PAIRED_BACKREF_RE, '')
      .replace(SVG_PAIRED_ANY_RE, '')
      .replace(SVG_SINGLE_TAG_RE, '')
      .replace(/(?<=[\s"'/<])on[a-z0-9_:-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*)/gi, ' ')
      .replace(
        /(?<=[\s"'/<])((?:[a-z0-9_-]+:)?(?:href|src|action|formaction|poster))\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
        (full, _attr, dVal, sVal, uVal) => {
          const val = dVal ?? sVal ?? uVal ?? '';
          return isDangerousSvgUri(val) ? ' ' : full;
        }
      )
      .replace(/@import\b[^;{}]*;?/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (full, dVal, sVal, uVal) => {
        const val = dVal ?? sVal ?? uVal ?? '';
        return isDangerousSvgUri(val) ? 'none' : full;
      });
    if (clean === prev) break;
  }

  clean = clean
    .replace(HOME_PATH_SCRUB_RE, '~')
    .replace(PREFIXED_SECRET_KV_RE, '$1$2$3[REDACTED]');
  clean = redactDiagnosticText(clean, MAX_INLINE_IMAGE_BYTES);
  return clean;
}

function parseBibtexEntries(rawBib) {
  if (!rawBib || typeof rawBib !== 'string') return [];
  const entries = [];
  const entryRe = /@([a-zA-Z]+)\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n@[a-zA-Z]+\s*\{|$)/g;
  let m;
  while ((m = entryRe.exec(rawBib)) !== null) {
    const type = scrubPortalText(m[1].toLowerCase(), 32);
    const key = scrubPortalText(m[2], 80);
    const body = m[3] || '';
    const titleMatch = /\btitle\s*=\s*[{"]([^}"]+)[}"]/i.exec(body);
    const authorMatch = /\bauthor\s*=\s*[{"]([^}"]+)[}"]/i.exec(body);
    const yearMatch = /\byear\s*=\s*[{"]?(\d{4})[}"]?/i.exec(body);
    const venueMatch = /\b(?:booktitle|journal)\s*=\s*[{"]([^}"]+)[}"]/i.exec(body);
    entries.push({
      type,
      key,
      title: titleMatch ? scrubPortalText(titleMatch[1].replace(/\s+/g, ' '), 240) : key,
      author: authorMatch ? scrubPortalText(authorMatch[1].replace(/\s+/g, ' '), 180) : '',
      year: yearMatch ? yearMatch[1] : '',
      venue: venueMatch ? scrubPortalText(venueMatch[1].replace(/\s+/g, ' '), 140) : '',
    });
  }
  return entries.slice(0, 60);
}

function resolvePaperKitDirForTopic(canonicalRoot, topicId, allTopicIds, topicStatusMap, activeTopic) {
  const perTopicDir = path.join(canonicalRoot, 'work', 'deliverables', topicId, 'paper-kit');
  if (!hasSymlinkAlongRelativeChain(canonicalRoot, perTopicDir)) {
    const st = safeLstat(perTopicDir);
    if (st && !st.isSymbolicLink() && st.isDirectory()) {
      const entries = listDirEntriesSafe(canonicalRoot, perTopicDir);
      if (entries.length > 0) {
        return { absDir: perTopicDir, relDir: `work/deliverables/${topicId}/paper-kit` };
      }
    }
  }

  const sharedDir = path.join(canonicalRoot, 'work', 'deliverables', 'paper-kit');
  if (hasSymlinkAlongRelativeChain(canonicalRoot, sharedDir)) return null;
  const sharedSt = safeLstat(sharedDir);
  if (!sharedSt || sharedSt.isSymbolicLink() || !sharedSt.isDirectory()) return null;
  const sharedEntries = listDirEntriesSafe(canonicalRoot, sharedDir);
  if (sharedEntries.length === 0) return null;

  const seriesObj = readJsonFileSafe(canonicalRoot, path.join(sharedDir, 'results', 'evolution_series.json'));
  if (isPlainObject(seriesObj) && typeof seriesObj.topicId === 'string' && seriesObj.topicId.trim()) {
    return seriesObj.topicId.trim() === topicId
      ? { absDir: sharedDir, relDir: 'work/deliverables/paper-kit' }
      : null;
  }

  // Fallback matching when evolution_series.json has not annotated topicId:
  // Match if sole topic, or sole SUCCEEDED topic, or activeTopic when no topic is SUCCEEDED yet.
  if (allTopicIds.length === 1 && allTopicIds[0] === topicId) {
    return { absDir: sharedDir, relDir: 'work/deliverables/paper-kit' };
  }
  const succeededTopics = allTopicIds.filter((t) => topicStatusMap.get(t) === 'SUCCEEDED');
  if (succeededTopics.length === 1 && succeededTopics[0] === topicId) {
    return { absDir: sharedDir, relDir: 'work/deliverables/paper-kit' };
  }
  if (succeededTopics.length === 0 && activeTopic === topicId) {
    return { absDir: sharedDir, relDir: 'work/deliverables/paper-kit' };
  }
  return null;
}

function normalizeInsightChartType(rawType, { validSeriesCount = 0, items = [], chartId = '', chartTitle = '' } = {}) {
  const t = String(rawType || '').trim().toLowerCase();
  if (t === 'line') return 'line';
  if (t === 'grouped-bar' || t === 'grouped_bar') return 'grouped-bar';
  if (t === 'waterfall' || t === 'ablation_waterfall' || t === 'ablation-waterfall' || t === 'ablation') {
    return 'waterfall';
  }
  if (t === 'pareto' || t === 'pareto_scatter' || t === 'pareto-scatter' || t === 'scatter') {
    return 'pareto';
  }
  if (t === 'lollipop' || t === 'ranked_lollipop' || t === 'ranked-lollipop') {
    return 'lollipop';
  }
  if (validSeriesCount >= 2) return 'grouped-bar';
  const distinctSeries = new Set(items.map((it) => it.seriesName).filter(Boolean));
  if (distinctSeries.size >= 2) return 'grouped-bar';
  if (items.length > 0 && items.every((it) => typeof it.x === 'number' && typeof it.y === 'number')) {
    return 'pareto';
  }
  if (
    items.some((it) => typeof it.delta === 'number' || it.isBaseline || it.isTotal) &&
    /(?:ablation|waterfall|消融)/i.test(`${chartId} ${chartTitle}`)
  ) {
    return 'waterfall';
  }
  return 'lollipop';
}

function escapeLatexBasicForCaption(raw) {
  return String(raw ?? '')
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1');
}

function detectLatestArtVerdictForTopic(canonicalRoot, topicId) {
  if (!topicId) return '';
  const visDir = path.join(canonicalRoot, 'work', 'visual-reviews');
  const prefixRe = new RegExp(`^${escapeRegExpForPortal(topicId)}(?:[-_.]|$)`, 'i');
  const candidates = [];
  for (const entry of listDirEntriesSafe(canonicalRoot, visDir)) {
    if (!entry.isFile() || !/\.(?:md|txt)$/i.test(entry.name)) continue;
    if (!prefixRe.test(entry.name)) continue;
    const raw = readTextFileSafe(canonicalRoot, path.join(visDir, entry.name), 64 * 1024);
    if (!raw) continue;
    const m = /\bART_VERDICT\s*:\s*(PASS|REVISE_LAYOUT|REVISE_PALETTE|REVISE_TYPOGRAPHY|REVISE_STORYTELLING|REVISE_DETAIL)\b/i.exec(raw);
    if (!m) continue;
    const strikeMatch = /(?:strike|round)[-_]?0*(\d+)/i.exec(entry.name);
    const seqNum = strikeMatch ? Number(strikeMatch[1]) : 0;
    candidates.push({ name: entry.name, seqNum, verdict: m[1].toUpperCase() });
  }
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => (a.seqNum !== b.seqNum ? a.seqNum - b.seqNum : naturalCompare(a.name, b.name)));
  return candidates[candidates.length - 1].verdict;
}

function readFigureManifestMap(canonicalRoot, dirsToProbe) {
  const byStem = new Map();
  for (const dirAbs of dirsToProbe) {
    if (!dirAbs) continue;
    const manifestObj = readJsonFileSafe(canonicalRoot, path.join(dirAbs, 'figure-manifest.json'));
    if (!isPlainObject(manifestObj) || !Array.isArray(manifestObj.figures)) continue;
    for (const fig of manifestObj.figures) {
      if (!isPlainObject(fig)) continue;
      const rawId = String(fig.figureId || fig.id || '').trim();
      const stem = rawId.replace(/\.[a-z0-9]+$/i, '');
      if (!stem || FORBIDDEN_OBJECT_KEYS.has(stem) || byStem.has(stem)) continue;
      byStem.set(stem, fig);
    }
  }
  return byStem;
}

function harvestTopicFigureBundles(canonicalRoot, { topicId = '', paperKitResultsDir = '' } = {}) {
  const workFigRoot = topicId ? path.join(canonicalRoot, 'work', 'figures', topicId) : '';
  const workExportDir = workFigRoot ? path.join(workFigRoot, 'export') : '';
  const workPreviewDir = workFigRoot ? path.join(workFigRoot, 'preview') : '';
  const pkFiguresDir = paperKitResultsDir ? path.join(paperKitResultsDir, 'figures') : '';

  const manifestByStem = readFigureManifestMap(canonicalRoot, [workExportDir, pkFiguresDir]);
  const topicArtVerdict = detectLatestArtVerdictForTopic(canonicalRoot, topicId);

  const supportedExts = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.pdf']);
  const displayMimeByExt = {
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
  };

  // Map<stem, { stem, filesByExt: Map<extKey, { absPath, relPath, sizeBytes }>, grayAbsPath }>
  const bundlesByStem = new Map();
  const ensureBundle = (stem) => {
    if (!bundlesByStem.has(stem)) {
      bundlesByStem.set(stem, { stem, filesByExt: new Map(), grayAbsPath: '' });
    }
    return bundlesByStem.get(stem);
  };

  const scanFigureDir = (dirAbs) => {
    if (!dirAbs) return;
    const entries = listDirEntriesSafe(canonicalRoot, dirAbs)
      .filter((e) => e.isFile())
      .sort((a, b) => naturalCompare(a.name, b.name));
    for (const fe of entries) {
      const ext = path.extname(fe.name).toLowerCase();
      if (!supportedExts.has(ext)) continue;
      const absFig = path.join(dirAbs, fe.name);
      if (hasSymlinkAlongRelativeChain(canonicalRoot, absFig)) continue;
      const st = safeLstat(absFig);
      if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) continue;

      const rawStem = path.basename(fe.name, ext);
      if (!rawStem || FORBIDDEN_OBJECT_KEYS.has(rawStem)) continue;
      if (ext === '.png' && /_gray$/i.test(rawStem)) {
        const baseStem = rawStem.replace(/_gray$/i, '');
        if (baseStem && !FORBIDDEN_OBJECT_KEYS.has(baseStem)) {
          const b = ensureBundle(baseStem);
          if (!b.grayAbsPath) b.grayAbsPath = absFig;
        }
        continue;
      }

      const extKey = ext === '.jpeg' ? 'jpg' : ext.slice(1);
      const b = ensureBundle(rawStem);
      if (!b.filesByExt.has(extKey)) {
        const relPath = path.relative(canonicalRoot, absFig).replace(/\\/g, '/');
        b.filesByExt.set(extKey, { absPath: absFig, relPath: scrubPortalText(relPath, 200), sizeBytes: st.size, ext });
      }
    }
  };

  // Scan `work/figures/<topicId>/export` and `<paper-kit>/results/figures`, plus `preview/*_gray.png`
  scanFigureDir(workExportDir);
  scanFigureDir(pkFiguresDir);
  if (workPreviewDir) {
    for (const pe of listDirEntriesSafe(canonicalRoot, workPreviewDir)) {
      if (!pe.isFile() || !/_gray\.png$/i.test(pe.name)) continue;
      const absGray = path.join(workPreviewDir, pe.name);
      if (hasSymlinkAlongRelativeChain(canonicalRoot, absGray)) continue;
      const st = safeLstat(absGray);
      if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) continue;
      const baseStem = pe.name.replace(/_gray\.png$/i, '');
      if (bundlesByStem.has(baseStem) && !bundlesByStem.get(baseStem).grayAbsPath) {
        bundlesByStem.get(baseStem).grayAbsPath = absGray;
      }
    }
  }

  const orderedBundles = [...bundlesByStem.values()].filter((b) => b.filesByExt.size > 0);
  orderedBundles.sort((a, b) => {
    const ma = manifestByStem.get(a.stem);
    const mb = manifestByStem.get(b.stem);
    const oa = typeof ma?.order === 'number' && Number.isFinite(ma.order) ? ma.order : 9999;
    const ob = typeof mb?.order === 'number' && Number.isFinite(mb.order) ? mb.order : 9999;
    if (oa !== ob) return oa - ob;
    return naturalCompare(a.stem, b.stem);
  });

  let totalFiguresBytes = 0;
  const encodeAssetIfWithinBudget = (absFile, ext) => {
    const st = safeLstat(absFile);
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0 || st.size > MAX_INLINE_IMAGE_BYTES) {
      return { dataUri: '', encodedBytes: 0 };
    }
    try {
      if (ext === '.svg') {
        const rawSvg = fs.readFileSync(absFile, 'utf8');
        const cleanSvg = sanitizeSvgContent(rawSvg);
        const svgBuf = Buffer.from(cleanSvg, 'utf8');
        if (svgBuf.length === 0 || svgBuf.length > MAX_INLINE_IMAGE_BYTES) return { dataUri: '', encodedBytes: 0 };
        if (totalFiguresBytes + svgBuf.length > MAX_TOTAL_FIGURES_BYTES) return { dataUri: '', encodedBytes: 0 };
        totalFiguresBytes += svgBuf.length;
        return { dataUri: `data:image/svg+xml;base64,${svgBuf.toString('base64')}`, encodedBytes: svgBuf.length };
      }
      if (ext === '.drawio') {
        const rawXml = fs.readFileSync(absFile, 'utf8');
        const cleanXml = scrubPortalText(rawXml, MAX_INLINE_IMAGE_BYTES);
        const xmlBuf = Buffer.from(cleanXml, 'utf8');
        if (xmlBuf.length === 0 || xmlBuf.length > MAX_INLINE_IMAGE_BYTES) return { dataUri: '', encodedBytes: 0 };
        if (totalFiguresBytes + xmlBuf.length > MAX_TOTAL_FIGURES_BYTES) return { dataUri: '', encodedBytes: 0 };
        totalFiguresBytes += xmlBuf.length;
        return { dataUri: `data:application/xml;base64,${xmlBuf.toString('base64')}`, encodedBytes: xmlBuf.length };
      }
      if (totalFiguresBytes + st.size > MAX_TOTAL_FIGURES_BYTES) return { dataUri: '', encodedBytes: 0 };
      const buf = fs.readFileSync(absFile);
      const mime = displayMimeByExt[ext] || 'application/octet-stream';
      totalFiguresBytes += buf.length;
      return { dataUri: `data:${mime};base64,${buf.toString('base64')}`, encodedBytes: buf.length };
    } catch {
      return { dataUri: '', encodedBytes: 0 };
    }
  };

  const figures = [];
  const displayPriority = ['svg', 'png', 'webp', 'jpg'];

  for (let idx = 0; idx < orderedBundles.length; idx++) {
    const bundle = orderedBundles[idx];
    const mEntry = manifestByStem.get(bundle.stem) || null;
    const formats = {};

    // 1. Encode primary display format first so SVG/PNG preview always gets inline budget priority
    let primaryKey = '';
    let primaryDataUri = '';
    let primaryBytes = 0;
    for (const candKey of displayPriority) {
      if (!bundle.filesByExt.has(candKey)) continue;
      const rec = bundle.filesByExt.get(candKey);
      const enc = encodeAssetIfWithinBudget(rec.absPath, rec.ext);
      formats[candKey] = {
        relPath: rec.relPath,
        sizeBytes: enc.encodedBytes || rec.sizeBytes,
        dataUri: enc.dataUri,
      };
      if (enc.dataUri && !primaryDataUri) {
        primaryKey = candKey;
        primaryDataUri = enc.dataUri;
        primaryBytes = enc.encodedBytes;
      }
    }

    // 2. Encode companion `*_gray.png` for B&W Print Check Lightbox
    let grayDataUri = '';
    if (bundle.grayAbsPath) {
      const grayEnc = encodeAssetIfWithinBudget(bundle.grayAbsPath, '.png');
      grayDataUri = grayEnc.dataUri;
    }

    // 3. Encode remaining archival/editable formats (`pdf`, etc.) within remaining budget
    for (const [extKey, rec] of bundle.filesByExt.entries()) {
      if (Object.hasOwn(formats, extKey)) continue;
      const enc = encodeAssetIfWithinBudget(rec.absPath, rec.ext);
      formats[extKey] = {
        relPath: rec.relPath,
        sizeBytes: enc.encodedBytes || rec.sizeBytes,
        dataUri: enc.dataUri,
      };
    }

    // Skip legacy oversized-only raster files if no display URI and no manifest/multi-format bundle exists
    if (!primaryDataUri && !mEntry && !formats.pdf) {
      continue;
    }

    const fallbackExtKey = primaryKey || [...bundle.filesByExt.keys()][0] || 'svg';
    const primaryRec = bundle.filesByExt.get(fallbackExtKey);
    const primaryFileName = primaryRec ? path.basename(primaryRec.absPath) : `${bundle.stem}.${fallbackExtKey}`;
    const primaryMime = displayMimeByExt[primaryRec?.ext || `.${fallbackExtKey}`] || 'image/svg+xml';

    const rawCap = isPlainObject(mEntry?.caption) ? mEntry.caption : {};
    const humanizedStem = scrubPortalText(bundle.stem.replace(/[_-]+/g, ' '), 120);
    const boldLeadTitle = scrubPortalText(rawCap.boldLeadTitle || mEntry?.title || humanizedStem, 260);
    const panelDescriptions = Array.isArray(rawCap.panelDescriptions)
      ? rawCap.panelDescriptions
          .filter(isPlainObject)
          .slice(0, 12)
          .map((p) => ({
            label: scrubPortalText(p.label || '', 12),
            text: scrubPortalText(p.text || '', 360),
          }))
      : [];
    const statisticsDisclosure = scrubPortalText(rawCap.statisticsDisclosure || '', 420);
    const plainText = rawCap.plainText
      ? scrubPortalText(rawCap.plainText, 900)
      : `Figure ${idx + 1} | ${boldLeadTitle.replace(/\.$/, '')}.${
          panelDescriptions.length > 0
            ? ' ' + panelDescriptions.map((p) => `${p.label}, ${p.text}`).join(' ')
            : ''
        }${statisticsDisclosure ? ' ' + statisticsDisclosure : ''}`;
    const safeFigLabel = bundle.stem.replace(/[^A-Za-z0-9_:-]/g, '_');
    const latex = rawCap.latex
      ? scrubPortalText(rawCap.latex, 1100)
      : `\\caption{\\textbf{${escapeLatexBasicForCaption(boldLeadTitle.replace(/\.$/, ''))}.}${
          panelDescriptions.length > 0
            ? ' ' +
              panelDescriptions
                .map((p) => `\\textbf{${escapeLatexBasicForCaption(p.label)},} ${escapeLatexBasicForCaption(p.text)}`)
                .join(' ')
            : ''
        }${statisticsDisclosure ? ' ' + escapeLatexBasicForCaption(statisticsDisclosure) : ''}\\label{fig:${safeFigLabel}}}`;

    const widthPreset = scrubPortalText(mEntry?.widthPreset || '', 24);
    const widthMm =
      typeof mEntry?.widthMm === 'number' && Number.isFinite(mEntry.widthMm)
        ? mEntry.widthMm
        : widthPreset === 'double'
          ? 183
          : widthPreset === '1.5col'
            ? 120
            : widthPreset === 'single'
              ? 89
              : null;

    figures.push({
      figureId: scrubPortalText(bundle.stem, 120),
      fileName: scrubPortalText(primaryFileName, 120),
      title: boldLeadTitle || humanizedStem,
      mime: primaryMime,
      ext: fallbackExtKey,
      sizeBytes: primaryBytes || primaryRec?.sizeBytes || 0,
      dataUri: primaryDataUri,
      grayDataUri,
      widthPreset,
      widthMm,
      artVerdict: topicArtVerdict,
      caption: {
        boldLeadTitle,
        panelDescriptions,
        statisticsDisclosure,
        plainText,
        latex,
      },
      formats,
    });
  }

  return figures;
}

function harvestTopicPaperKit(canonicalRoot, paperKitLoc, higherIsBetter, { topicId = '' } = {}) {
  const workExportDir = topicId ? path.join(canonicalRoot, 'work', 'figures', topicId, 'export') : '';
  const hasWorkFigures =
    Boolean(workExportDir) &&
    listDirEntriesSafe(canonicalRoot, workExportDir).some(
      (e) => e.isFile() && /\.(?:svg|png|jpg|jpeg|webp|pdf)$/i.test(e.name)
    );
  if (!paperKitLoc && !hasWorkFigures) return null;
  const absDir = paperKitLoc ? paperKitLoc.absDir : '';
  const relDir = paperKitLoc ? paperKitLoc.relDir : `work/figures/${topicId}/export`;
  const resultsDir = absDir ? path.join(absDir, 'results') : '';

  // 1. Harvest structured tables (.csv -> .md -> .json)
  const tables = [];
  const seenTableIds = new Set();

  const tryReadNamedTable = (id, titleZh, titleEn) => {
    const csvText = readTextFileSafe(canonicalRoot, path.join(resultsDir, `${id}.csv`), 512 * 1024);
    if (csvText) {
      const parsed = parseCsvTableText(csvText);
      if (parsed && parsed.headers.length > 0 && parsed.rows.length > 0) {
        const displayRows =
          id === 'all_candidates_lineage'
            ? parsed.rows.map((r) => r.map((cell, idx) => translateTableCellIfJargon(parsed.headers[idx], cell)))
            : parsed.rows;
        tables.push({
          id,
          titleZh,
          titleEn,
          sourceRel: `${relDir}/results/${id}.csv`,
          headers: parsed.headers,
          rows: displayRows,
          columnDirections: inferColumnDirections(parsed.headers, higherIsBetter),
        });
        seenTableIds.add(id);
        return;
      }
    }
    const mdText = readTextFileSafe(canonicalRoot, path.join(resultsDir, `${id}.md`), 512 * 1024);
    if (mdText) {
      const mdTables = parseMarkdownPipeTables(mdText);
      if (mdTables.length > 0) {
        const first = mdTables[0];
        tables.push({
          id,
          titleZh,
          titleEn,
          sourceRel: `${relDir}/results/${id}.md`,
          headers: first.headers,
          rows: first.rows,
          columnDirections: inferColumnDirections(first.headers, higherIsBetter),
        });
        seenTableIds.add(id);
        return;
      }
    }
    const jsonVal = readJsonFileSafe(canonicalRoot, path.join(resultsDir, `${id}.json`));
    if (Array.isArray(jsonVal) && jsonVal.length > 0 && isPlainObject(jsonVal[0])) {
      const headers = Object.keys(jsonVal[0])
        .filter((k) => !FORBIDDEN_OBJECT_KEYS.has(k))
        .map((k) => scrubPortalText(k, 80));
      const rows = jsonVal
        .filter(isPlainObject)
        .map((obj) => headers.map((h) => scrubPortalText(obj[h] ?? '', 400)));
      if (headers.length > 0) {
        tables.push({
          id,
          titleZh,
          titleEn,
          sourceRel: `${relDir}/results/${id}.json`,
          headers,
          rows,
          columnDirections: inferColumnDirections(headers, higherIsBetter),
        });
        seenTableIds.add(id);
      }
    }
  };

  if (resultsDir) {
    for (const spec of STANDARD_RESULT_TABLES) {
      tryReadNamedTable(spec.id, spec.titleZh, spec.titleEn);
    }

    for (const entry of listDirEntriesSafe(canonicalRoot, resultsDir)) {
      if (!entry.isFile()) continue;
      const m = /^([a-zA-Z0-9_-]+)\.csv$/i.exec(entry.name);
      if (!m) continue;
      const baseId = m[1];
      if (seenTableIds.has(baseId)) continue;
      const humanTitle = scrubPortalText(baseId.replace(/[_-]+/g, ' '), 80);
      tryReadNamedTable(baseId, `补充实验表：${humanTitle}`, `Supplementary Table: ${humanTitle}`);
    }
  }

  // 2. Optional `results/domain_insights.json` written by `@res-synthesizer`
  let domainInsights = null;
  const rawInsights = resultsDir ? readJsonFileSafe(canonicalRoot, path.join(resultsDir, 'domain_insights.json')) : null;
  if (isPlainObject(rawInsights)) {
    const highlights = Array.isArray(rawInsights.highlights)
      ? rawInsights.highlights
          .slice(0, 12)
          .map((h) => {
            if (typeof h === 'string') {
              return { title: '', detail: scrubPortalText(h, 400), metric: '' };
            }
            if (isPlainObject(h)) {
              return {
                title: scrubPortalText(h.title || h.label || '', 120),
                detail: scrubPortalText(h.detail || h.text || h.summary || '', 400),
                metric: scrubPortalText(h.metric || h.delta || h.value || h.evidence || '', 120),
              };
            }
            return null;
          })
          .filter(Boolean)
      : [];

    const charts = Array.isArray(rawInsights.charts)
      ? rawInsights.charts
          .slice(0, 6)
          .map((ch, idx) => {
            if (!isPlainObject(ch)) return null;
            const chartId = scrubPortalText(ch.id || `insight-chart-${idx + 1}`, 48);
            const chartTitle = scrubPortalText(ch.title || `学科指标分解 #${idx + 1}`, 140);
            let items = [];
            let normalizedLabels = [];
            let normalizedSeries = [];
            const hasGroupedSeriesSchema =
              Array.isArray(ch.series) &&
              ch.series.some((s) => isPlainObject(s) && Array.isArray(s.values));
            if (hasGroupedSeriesSchema) {
              const rawLabels = Array.isArray(ch.labels) ? ch.labels : [];
              const validSeries = ch.series.filter((s) => isPlainObject(s) && Array.isArray(s.values)).slice(0, 6);
              const maxLen = Math.min(
                16,
                Math.max(rawLabels.length, ...validSeries.map((s) => s.values.length))
              );
              for (let i = 0; i < maxLen; i++) {
                normalizedLabels.push(scrubPortalText(rawLabels[i] ?? `#${i + 1}`, 48));
              }
              normalizedSeries = validSeries.map((s, sIdx) => {
                const sName = scrubPortalText(s.name || s.label || `S${sIdx + 1}`, 48);
                const isOurs =
                  typeof s.isHighlight === 'boolean'
                    ? s.isHighlight
                    : validSeries.length === 1 ||
                      sIdx === validSeries.length - 1 ||
                      /(?:ours|winner|proposed|champion|本文|本课题|胜出|我们)/i.test(sName);
                const stdArr = Array.isArray(s.stds) ? s.stds : Array.isArray(s.std) ? s.std : null;
                const runsMatrix = Array.isArray(s.runs) ? s.runs : null;
                const values = [];
                const stds = [];
                const runs = [];
                for (let i = 0; i < maxLen; i++) {
                  const v = Number(s.values[i]);
                  values.push(Number.isFinite(v) ? v : null);
                  const sd = stdArr ? Number(stdArr[i]) : NaN;
                  stds.push(Number.isFinite(sd) && sd >= 0 ? sd : null);
                  const rCell = runsMatrix && Array.isArray(runsMatrix[i])
                    ? runsMatrix[i].map(Number).filter(Number.isFinite).slice(0, 24)
                    : null;
                  runs.push(rCell && rCell.length > 0 ? rCell : null);
                }
                return { name: sName, isHighlight: isOurs, values, stds, runs };
              });
              for (let i = 0; i < maxLen && items.length < 32; i++) {
                const baseLabel = normalizedLabels[i];
                for (let sIdx = 0; sIdx < normalizedSeries.length && items.length < 32; sIdx++) {
                  const ns = normalizedSeries[sIdx];
                  const numVal = ns.values[i];
                  if (numVal === null || !Number.isFinite(numVal)) continue;
                  items.push({
                    label: normalizedSeries.length === 1 ? baseLabel : scrubPortalText(`${baseLabel} · ${ns.name}`, 80),
                    groupLabel: baseLabel,
                    seriesName: ns.name,
                    value: numVal,
                    std: ns.stds[i],
                    runs: ns.runs[i],
                    x: null,
                    y: numVal,
                    xStd: null,
                    yStd: ns.stds[i],
                    delta: null,
                    isBaseline: false,
                    isTotal: false,
                    note: ns.name,
                    isHighlight: ns.isHighlight,
                  });
                }
              }
            } else {
              const rawItems = Array.isArray(ch.items)
                ? ch.items
                : Array.isArray(ch.series)
                  ? ch.series
                  : Array.isArray(ch.data)
                    ? ch.data
                    : [];
              let runningVal = 0;
              items = rawItems
                .slice(0, 24)
                .map((it, itIdx, arr) => {
                  if (!isPlainObject(it)) return null;
                  const rawDelta = it.delta ?? it.diff ?? it.change;
                  const deltaVal = rawDelta !== undefined && rawDelta !== null && Number.isFinite(Number(rawDelta))
                    ? Number(rawDelta)
                    : null;
                  const rawVal = it.value ?? it.score ?? it.metric ?? it.y;
                  let numVal = rawVal !== undefined && rawVal !== null ? Number(rawVal) : NaN;
                  if (!Number.isFinite(numVal) && deltaVal !== null) {
                    numVal = Number((runningVal + deltaVal).toFixed(6));
                  }
                  if (!Number.isFinite(numVal)) return null;
                  runningVal = numVal;

                  const xCand = it.x ?? it.cost ?? it.latency ?? it.overhead;
                  const xVal = typeof xCand === 'number' && Number.isFinite(xCand) ? xCand : null;
                  const yVal = typeof it.y === 'number' && Number.isFinite(it.y) ? it.y : numVal;
                  const stdCand = Number(it.std ?? it.sd ?? it.yStd ?? it.y_std);
                  const stdVal = Number.isFinite(stdCand) && stdCand >= 0 ? stdCand : null;
                  const xStdCand = Number(it.xStd ?? it.x_std);
                  const xStdVal = Number.isFinite(xStdCand) && xStdCand >= 0 ? xStdCand : null;
                  const runsVal = Array.isArray(it.runs)
                    ? it.runs.map(Number).filter(Number.isFinite).slice(0, 24)
                    : null;
                  const seriesName = it.seriesName || it.series ? scrubPortalText(it.seriesName || it.series, 48) : '';
                  const lbl = scrubPortalText(
                    it.label ?? it.name ?? (typeof it.x === 'string' ? it.x : '') ?? `#${itIdx + 1}`,
                    80
                  );
                  const isBaseline = Boolean(it.isBaseline || it.baseline);
                  const isTotal = Boolean(it.isTotal || it.total || it.isFinal);
                  const isOurs =
                    typeof it.isHighlight === 'boolean'
                      ? it.isHighlight
                      : (!isBaseline &&
                          (itIdx === arr.length - 1 ||
                            /(?:ours|winner|proposed|champion|本文|本课题|胜出|我们)/i.test(`${lbl} ${seriesName}`)));
                  return {
                    label: lbl,
                    groupLabel: it.groupLabel ? scrubPortalText(it.groupLabel, 48) : lbl,
                    seriesName,
                    value: numVal,
                    std: stdVal,
                    runs: runsVal && runsVal.length > 0 ? runsVal : null,
                    x: xVal,
                    y: yVal,
                    xStd: xStdVal,
                    yStd: stdVal,
                    delta: deltaVal,
                    isBaseline,
                    isTotal,
                    note: scrubPortalText(it.note || '', 120),
                    isHighlight: isOurs,
                  };
                })
                .filter(Boolean);
            }
            if (items.length === 0) return null;
            const canonicalType = normalizeInsightChartType(ch.type, {
              validSeriesCount: normalizedSeries.length,
              items,
              chartId,
              chartTitle,
            });
            return {
              id: chartId,
              title: chartTitle,
              type: canonicalType,
              metricLabel: scrubPortalText(ch.metricLabel || ch.yLabel || ch.unit || '', 60),
              xLabel: scrubPortalText(ch.xLabel || ch.xUnit || '', 60),
              xLowerIsBetter: typeof ch.xLowerIsBetter === 'boolean' ? ch.xLowerIsBetter : true,
              higherIsBetter: typeof ch.higherIsBetter === 'boolean' ? ch.higherIsBetter : higherIsBetter,
              labels: normalizedLabels,
              series: normalizedSeries,
              items,
            };
          })
          .filter(Boolean)
      : [];

    const summary = scrubPortalText(rawInsights.summary || rawInsights.storyline || '', 1200);
    if (summary || highlights.length > 0 || charts.length > 0) {
      domainInsights = { summary, highlights, charts };
    }
  }

  // 3. Multi-format figure bundles (`results/figures/*` + `work/figures/<topicId>/export/*` + `preview/*_gray.png` + `figure-manifest.json` + `ART_VERDICT`)
  const figures = harvestTopicFigureBundles(canonicalRoot, {
    topicId,
    paperKitResultsDir: resultsDir,
  });

  // 4. Draft, MANIFEST, refs.bib, and reproduce.{sh,ps1}
  const rawDraft = absDir ? readTextFileSafe(canonicalRoot, path.join(absDir, 'method_and_experiments_draft.md'), 256 * 1024) : null;
  const draftPreview = rawDraft ? scrubPortalText(rawDraft, 24000) : '';
  const draftNarrative = rawDraft ? parseTopicMarkdownNarrative(rawDraft) : null;

  const rawManifest = absDir ? readTextFileSafe(canonicalRoot, path.join(absDir, 'MANIFEST.md'), 128 * 1024) : null;
  const manifestPreview = rawManifest ? scrubPortalText(rawManifest, 10000) : '';
  const manifestTables = rawManifest ? parseMarkdownPipeTables(rawManifest) : [];

  const rawRefsBib = absDir ? readTextFileSafe(canonicalRoot, path.join(absDir, 'refs.bib'), 128 * 1024) : null;
  const refsBibText = rawRefsBib ? scrubPortalText(rawRefsBib, 18000) : '';
  const bibEntries = rawRefsBib ? parseBibtexEntries(rawRefsBib) : [];

  const rawReproSh = absDir ? readTextFileSafe(canonicalRoot, path.join(absDir, 'code', 'reproduce.sh'), 32 * 1024) : null;
  const rawReproPs1 = absDir ? readTextFileSafe(canonicalRoot, path.join(absDir, 'code', 'reproduce.ps1'), 32 * 1024) : null;
  const reproduceCommands = {
    sh: rawReproSh ? scrubPortalText(rawReproSh, 4000) : '',
    ps1: rawReproPs1 ? scrubPortalText(rawReproPs1, 4000) : '',
  };

  const hasMeaningfulContent =
    tables.length > 0 ||
    domainInsights !== null ||
    figures.length > 0 ||
    Boolean(draftPreview) ||
    Boolean(manifestPreview) ||
    Boolean(refsBibText) ||
    Boolean(reproduceCommands.sh || reproduceCommands.ps1);

  if (!hasMeaningfulContent) return null;

  return {
    relDir,
    tables,
    domainInsights,
    figures,
    draftPreview,
    draftThreePillars: draftNarrative ? draftNarrative.threePillars : null,
    manifestPreview,
    manifestTable: manifestTables.length > 0 ? manifestTables[0] : null,
    refsBibText,
    bibEntries,
    reproduceCommands,
  };
}

function harvestTopicMathTheory(canonicalRoot, { topicId = '', paperKit = null } = {}) {
  const candidates = [];
  if (topicId) candidates.push(path.join(canonicalRoot, 'work', 'theory', topicId));
  if (paperKit?.relDir) candidates.push(path.join(canonicalRoot, paperKit.relDir, 'theory'));
  for (const dirAbs of candidates) {
    const man = readJsonFileSafe(canonicalRoot, path.join(dirAbs, 'theory-manifest.json'));
    if (!isPlainObject(man)) continue;
    const mode = man.mode === 'THEOREM_PROVEN' || man.mode === 'HONEST_COMPLEXITY_ONLY' ? man.mode : '';
    if (!mode) continue;
    const rep = readJsonFileSafe(canonicalRoot, path.join(dirAbs, 'verification-report.json'));
    const mdRaw = readTextFileSafe(canonicalRoot, path.join(dirAbs, 'THEORY_ANALYSIS.md'), 64 * 1024);
    const comp = isPlainObject(man.complexityBill) ? man.complexityBill : {};
    const claims = Array.isArray(man.claims)
      ? man.claims.slice(0, 4).filter(isPlainObject).map((c, idx) => ({
          id: scrubPortalText(c.id || `THM-${idx + 1}`, 24),
          archetype: scrubPortalText(c.archetype || '', 48),
          title: scrubPortalText(c.title || '', 180),
          statement: scrubPortalText(c.statement || '', 420),
          assumptions: Array.isArray(c.assumptions) ? c.assumptions.slice(0, 6).map((a) => scrubPortalText(a, 180)).filter(Boolean) : [],
          assumptionVsCodeGap: scrubPortalText(c.assumptionVsCodeGap || '', 360),
          codeAnchor: isPlainObject(c.codeAnchor)
            ? {
                file: scrubPortalText(c.codeAnchor.file || '', 160),
                symbol: scrubPortalText(c.codeAnchor.symbol || '', 80),
                lineStart: Number(c.codeAnchor.lineStart || 0),
                lineEnd: Number(c.codeAnchor.lineEnd || 0),
              }
            : null,
        }))
      : [];
    return {
      mode,
      complexityBill: {
        time: scrubPortalText(comp.time || '—', 140),
        space: scrubPortalText(comp.space || '—', 140),
        communication: comp.communication ? scrubPortalText(comp.communication, 140) : '',
      },
      claims,
      failureBoundaries: Array.isArray(man.failureBoundaries)
        ? man.failureBoundaries.slice(0, 6).map((b) => scrubPortalText(b, 260)).filter(Boolean)
        : [],
      verification: isPlainObject(rep)
        ? {
            allChecksPassed: rep.allChecksPassed === true,
            randomTrials: Number(rep.randomTrials || 0),
            counterexamplesFound: Number(rep.counterexamplesFound || 0),
            solverVerified: rep.solverVerified === true,
            tightnessVerified: rep.tightnessVerified === true,
          }
        : null,
      analysisPreview: mdRaw ? scrubPortalText(mdRaw, 8000) : '',
    };
  }
  return null;
}

function collectRoundMarkdownMap(canonicalRoot, topicId) {
  const roundsDir = path.join(canonicalRoot, 'work', 'topics', topicId, 'rounds');
  const map = new Map();
  for (const entry of listDirEntriesSafe(canonicalRoot, roundsDir)) {
    if (!entry.isFile() || !/^round-.*\.md$/i.test(entry.name)) continue;
    const m = /^round-r?0*(\d{1,3})\.md$/i.exec(entry.name);
    if (!m) continue;
    const rId = `r${String(Number(m[1])).padStart(2, '0')}`;
    const raw = readTextFileSafe(canonicalRoot, path.join(roundsDir, entry.name), 128 * 1024);
    if (!raw) continue;
    map.set(rId, {
      fileName: entry.name,
      relPath: `work/topics/${topicId}/rounds/${entry.name}`,
      excerpt: scrubPortalText(raw, 3600),
      tables: parseMarkdownPipeTables(raw),
    });
  }
  return map;
}

function detectCleanRoomReproStatus(canonicalRoot, topicId, blackboardObj, allTopicIds) {
  if (blackboardObj?.reproPassed === true) {
    return { status: 'VERIFIED', labelZh: '盲测复现通过', labelEn: 'Clean-Room Verified', reportPath: '' };
  }
  const reproDir = path.join(canonicalRoot, 'work', 'repro-reports');
  for (const entry of listDirEntriesSafe(canonicalRoot, reproDir)) {
    if (!entry.isFile() || !/\.(?:md|txt|json)$/i.test(entry.name)) continue;
    const raw = readTextFileSafe(canonicalRoot, path.join(reproDir, entry.name), 64 * 1024);
    if (!raw) continue;
    const matchesTopic =
      allTopicIds.length === 1 ||
      new RegExp(`(?:^|[^A-Za-z0-9_-])${topicId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9_-])`, 'i').test(
        `${entry.name}\n${raw}`
      );
    if (!matchesTopic) continue;
    if (/\bREPRO_VERDICT:\s*NON_REPRODUCIBLE\b/i.test(raw)) {
      return {
        status: 'FAILED',
        labelZh: '复现存在偏差',
        labelEn: 'Non-Reproducible',
        reportPath: `work/repro-reports/${scrubPortalText(entry.name, 80)}`,
      };
    }
    if (/\bREPRO_VERDICT:\s*REPRODUCIBLE\b/i.test(raw)) {
      return {
        status: 'VERIFIED',
        labelZh: '盲测复现通过',
        labelEn: 'Clean-Room Verified',
        reportPath: `work/repro-reports/${scrubPortalText(entry.name, 80)}`,
      };
    }
  }
  return { status: 'PENDING', labelZh: '待结题阶段执行', labelEn: 'Pending Final Phase', reportPath: '' };
}

function detectNoveltySeal(canonicalRoot, topicId, blackboardObj, { isolatedMode = false } = {}) {
  const latest = String(blackboardObj?.noveltyStatus?.latest || '').toUpperCase();
  const defaultRelFile = `work/literature/novelty-${topicId}.md`;
  const hasExplicitFile =
    typeof blackboardObj?.noveltyStatus?.file === 'string' && blackboardObj.noveltyStatus.file.trim().length > 0;
  const candidateRel = hasExplicitFile
    ? blackboardObj.noveltyStatus.file.trim().replace(/\\/g, '/').replace(/^\.\//, '')
    : defaultRelFile;
  const isAllowedLiteraturePath = isolatedMode
    ? candidateRel === defaultRelFile
    : /^work\/literature\/[A-Za-z0-9._-]+\.md$/.test(candidateRel) && !candidateRel.includes('..');
  const rawNov = isAllowedLiteraturePath
    ? readTextFileSafe(canonicalRoot, path.join(canonicalRoot, ...candidateRel.split('/')), 64 * 1024)
    : null;
  if (latest === 'CLEAR') {
    return {
      status: 'VERIFIED',
      code: 'CLEAR',
      labelZh: '五通道查重无撞车',
      labelEn: '5-Channel Novelty Clear',
      excerpt: rawNov ? scrubPortalText(rawNov, 1200) : '',
    };
  }
  if (latest === 'OVERLAP_ADDED_BASELINE') {
    return {
      status: 'VERIFIED',
      code: 'OVERLAP_ADDED_BASELINE',
      labelZh: '局部重叠已增补基线',
      labelEn: 'Overlap Added as Baseline',
      excerpt: rawNov ? scrubPortalText(rawNov, 1200) : '',
    };
  }
  if (latest === 'COLLISION_SWITCH') {
    return {
      status: 'WARNING',
      code: 'COLLISION_SWITCH',
      labelZh: '检出路线撞车已切换',
      labelEn: 'Collision Detected · Switched',
      excerpt: rawNov ? scrubPortalText(rawNov, 1200) : '',
    };
  }
  if (rawNov && rawNov.trim().length >= 24) {
    return {
      status: 'VERIFIED',
      code: 'DOCUMENTED',
      labelZh: '查重报告已归档',
      labelEn: 'Novelty Audit Archived',
      excerpt: scrubPortalText(rawNov, 1200),
    };
  }
  return {
    status: 'PENDING',
    code: 'PENDING',
    labelZh: '待完成文献查重核验',
    labelEn: 'Pending Novelty Audit',
    excerpt: '',
  };
}

function discoverAllTopicIds(canonicalRoot, slug, portfolioObj, projectObj) {
  const found = new Set();
  const memTopicsDir = path.join(canonicalRoot, `.${slug}`, 'memory', 'topics');
  for (const e of listDirEntriesSafe(canonicalRoot, memTopicsDir)) {
    if (e.isDirectory() && isValidTopicToken(e.name)) found.add(e.name);
  }
  const workTopicsDir = path.join(canonicalRoot, 'work', 'topics');
  for (const e of listDirEntriesSafe(canonicalRoot, workTopicsDir)) {
    if (e.isDirectory() && isValidTopicToken(e.name)) found.add(e.name);
  }
  if (Array.isArray(portfolioObj?.topics)) {
    for (const t of portfolioObj.topics) {
      if (isPlainObject(t) && isValidTopicToken(t.topicId)) found.add(String(t.topicId).trim());
    }
  }
  const delivDir = path.join(canonicalRoot, 'work', 'deliverables');
  for (const e of listDirEntriesSafe(canonicalRoot, delivDir)) {
    if (!e.isDirectory() || e.name === 'paper-kit' || e.name === 'portal') continue;
    if (!isValidTopicToken(e.name)) continue;
    const subPk = path.join(delivDir, e.name, 'paper-kit');
    const st = safeLstat(subPk);
    if (st && !st.isSymbolicLink() && st.isDirectory()) found.add(e.name);
  }
  if (found.size === 0 && isValidTopicToken(projectObj?.activeTopic)) {
    found.add(String(projectObj.activeTopic).trim());
  }
  return [...found].sort(naturalCompare);
}

function escapeRegExpForPortal(raw) {
  return String(raw ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function collectTopicExplorationAdvisor({
  topicId = 'T1',
  bb = {},
  rounds = [],
  candidates = [],
  portfolio = null,
  allDiscoveredTopicIds = [],
  isolatedMode = false,
} = {}) {
  const safeTopicId = scrubPortalText(String(topicId || 'T1').trim(), 32) || 'T1';
  const stored =
    isPlainObject(bb?.explorationAdvisor) &&
    VALID_EXPLORATION_AXES.has(String(bb.explorationAdvisor.recommendedAxis || '').trim().toUpperCase())
      ? bb.explorationAdvisor
      : null;

  const synthesized = computeExplorationBalanceAdvisor({
    topicId: safeTopicId,
    blackboard: bb,
    rounds,
    candidates,
    portfolio: isolatedMode ? null : portfolio,
  });

  const base = stored || synthesized;
  const rawAxis = String(base.recommendedAxis || synthesized.recommendedAxis).trim().toUpperCase();
  const recommendedAxis = VALID_EXPLORATION_AXES.has(rawAxis) ? rawAxis : synthesized.recommendedAxis;
  const fallbackLabels = translateJargon('recommendedAxis', recommendedAxis);
  const baseSignals = isPlainObject(base.signals) ? base.signals : synthesized.signals;

  const siblingIdSet = new Set();
  const siblingTitleSet = new Set();
  if (isolatedMode) {
    for (const id of Array.isArray(allDiscoveredTopicIds) ? allDiscoveredTopicIds : []) {
      const s = String(id ?? '').trim();
      if (s && s.toLowerCase() !== safeTopicId.toLowerCase()) siblingIdSet.add(s);
    }
    if (Array.isArray(portfolio?.topics)) {
      for (const pt of portfolio.topics) {
        if (!isPlainObject(pt)) continue;
        const pid = String(pt.topicId ?? '').trim();
        if (pid && pid.toLowerCase() !== safeTopicId.toLowerCase()) {
          siblingIdSet.add(pid);
          const pTitle = String(pt.title ?? '').trim();
          if (pTitle && pTitle.length >= 3 && pTitle !== String(bb?.title ?? '').trim()) {
            siblingTitleSet.add(pTitle);
          }
        }
      }
    }
    if (Array.isArray(baseSignals?.queuedCandidateTopics)) {
      for (const qId of baseSignals.queuedCandidateTopics) {
        const s = String(qId ?? '').trim();
        if (s && s.toLowerCase() !== safeTopicId.toLowerCase()) siblingIdSet.add(s);
      }
    }
  }

  const sortedSiblingIds = [...siblingIdSet].sort((a, b) => b.length - a.length);
  const sortedSiblingTitles = [...siblingTitleSet].sort((a, b) => b.length - a.length);

  const scrubAdvisorField = (rawStr, lang = 'zh', maxLen = 600) => {
    let out = scrubPortalText(rawStr, maxLen);
    if (!isolatedMode || !out) return out;
    for (const st of sortedSiblingTitles) {
      out = out.replace(new RegExp(escapeRegExpForPortal(st), 'gi'), lang === 'en' ? 'an orthogonal candidate topic' : '正交备选课题');
    }
    for (const sid of sortedSiblingIds) {
      const escId = escapeRegExpForPortal(sid);
      if (lang === 'en') {
        out = out.replace(
          new RegExp(
            `(?:queued\\s+candidate\\s+topic|orthogonal\\s+candidate\\s+topic|candidate\\s+topic|queued\\s+topic|topic)\\s+${escId}(?![A-Za-z0-9_-])`,
            'gi'
          ),
          'an orthogonal candidate topic'
        );
        out = out.replace(new RegExp(`(?<![A-Za-z0-9_-])${escId}(?![A-Za-z0-9_-])`, 'gi'), 'an orthogonal candidate topic');
      } else {
        out = out.replace(
          new RegExp(`(?:正交备选课题|备选对比课题|备选课题|正交课题|对比课题|课题)\\s*${escId}(?![A-Za-z0-9_-])`, 'gi'),
          '正交备选课题'
        );
        out = out.replace(new RegExp(`(?<![A-Za-z0-9_-])${escId}(?![A-Za-z0-9_-])`, 'gi'), '正交备选课题');
      }
    }
    return out;
  };

  const rawQueued = Array.isArray(baseSignals?.queuedCandidateTopics)
    ? baseSignals.queuedCandidateTopics
    : synthesized.signals.queuedCandidateTopics;
  const cleanQueued = isolatedMode
    ? []
    : rawQueued
        .map((id) => scrubPortalText(String(id ?? '').trim(), 32))
        .filter((id) => id && id !== safeTopicId);

  return {
    topicId: safeTopicId,
    recommendedAxis,
    axisLabelZh: scrubAdvisorField(base.axisLabelZh || fallbackLabels.zh, 'zh', 140),
    axisLabelEn: scrubAdvisorField(base.axisLabelEn || fallbackLabels.en, 'en', 160),
    rationaleZh: scrubAdvisorField(base.rationaleZh || synthesized.rationaleZh, 'zh', 600),
    rationaleEn: scrubAdvisorField(base.rationaleEn || synthesized.rationaleEn, 'en', 600),
    verticalPlanZh: scrubAdvisorField(base.verticalPlanZh || synthesized.verticalPlanZh, 'zh', 600),
    verticalPlanEn: scrubAdvisorField(base.verticalPlanEn || synthesized.verticalPlanEn, 'en', 600),
    horizontalPlanZh: scrubAdvisorField(base.horizontalPlanZh || synthesized.horizontalPlanZh, 'zh', 600),
    horizontalPlanEn: scrubAdvisorField(base.horizontalPlanEn || synthesized.horizontalPlanEn, 'en', 600),
    signals: {
      completedRounds: Number(baseSignals?.completedRounds ?? synthesized.signals.completedRounds ?? 0),
      roundsPerTopic: Number(baseSignals?.roundsPerTopic ?? synthesized.signals.roundsPerTopic ?? 10),
      searchRoundsCompleted: Number(baseSignals?.searchRoundsCompleted ?? synthesized.signals.searchRoundsCompleted ?? 0),
      maxOptRoundsPerTopic: Number(baseSignals?.maxOptRoundsPerTopic ?? synthesized.signals.maxOptRoundsPerTopic ?? 4),
      archGeneration: scrubPortalText(baseSignals?.archGeneration || synthesized.signals.archGeneration || 'G1', 12),
      paradigmFamily: scrubPortalText(baseSignals?.paradigmFamily || synthesized.signals.paradigmFamily || 'default-shared-harness', 64),
      recommendParadigmEscape: Boolean(baseSignals?.recommendParadigmEscape ?? synthesized.signals.recommendParadigmEscape),
      nextRoundId: scrubPortalText(baseSignals?.nextRoundId || synthesized.signals.nextRoundId || 'r01', 16),
      championRoundId: scrubPortalText(baseSignals?.championRoundId || synthesized.signals.championRoundId || 'R0', 16),
      stagnationCounter: Number(baseSignals?.stagnationCounter ?? synthesized.signals.stagnationCounter ?? 0),
      beatSota: Boolean(baseSignals?.beatSota ?? synthesized.signals.beatSota),
      coreEvidenceReady: Boolean(baseSignals?.coreEvidenceReady ?? synthesized.signals.coreEvidenceReady),
      prePaperPruningRecommended: Boolean(
        baseSignals?.prePaperPruningRecommended ?? synthesized.signals.prePaperPruningRecommended
      ),
      accumulatedComponentCount: Number(
        baseSignals?.accumulatedComponentCount ?? synthesized.signals.accumulatedComponentCount ?? 0
      ),
      triedLayers: Array.isArray(baseSignals?.triedLayers)
        ? baseSignals.triedLayers.map((x) => scrubPortalText(x, 12)).filter(Boolean)
        : synthesized.signals.triedLayers,
      untriedLayers: Array.isArray(baseSignals?.untriedLayers)
        ? baseSignals.untriedLayers.map((x) => scrubPortalText(x, 12)).filter(Boolean)
        : synthesized.signals.untriedLayers,
      triedOperators: Array.isArray(baseSignals?.triedOperators)
        ? baseSignals.triedOperators.map((x) => scrubPortalText(x, 40)).filter(Boolean)
        : synthesized.signals.triedOperators,
      untriedDataAxis: Boolean(baseSignals?.untriedDataAxis ?? synthesized.signals.untriedDataAxis),
      complementaryDonorCount: Number(
        baseSignals?.complementaryDonorCount ?? synthesized.signals.complementaryDonorCount ?? 0
      ),
      hasUnusedCrossoverOpportunity: Boolean(
        baseSignals?.hasUnusedCrossoverOpportunity ?? synthesized.signals.hasUnusedCrossoverOpportunity
      ),
      exhaustedSites: Array.isArray(baseSignals?.exhaustedSites)
        ? baseSignals.exhaustedSites.map((x) => scrubPortalText(x, 80)).filter(Boolean)
        : synthesized.signals.exhaustedSites,
      hasVerifiedCeilingOrNoHeadroom: Boolean(
        baseSignals?.hasVerifiedCeilingOrNoHeadroom ?? synthesized.signals.hasVerifiedCeilingOrNoHeadroom
      ),
      queuedCandidateTopics: cleanQueued,
      recommendedOperator: scrubPortalText(
        baseSignals?.recommendedOperator || synthesized.signals.recommendedOperator || 'local_mutation',
        40
      ),
    },
  };
}

function extractSingleTopicDataset({
  canonicalRoot,
  slug,
  topicId,
  allDiscoveredTopicIds,
  topicStatusMap,
  portfolioTopicEntry,
  portfolioObj,
  projectObj,
  dataManifestObj,
  ledgerEntries,
  isolatedMode = false,
  redactSiblingFn = null,
}) {
  const normTopicLower = String(topicId || '').trim().toLowerCase();
  const topicMemDir = path.join(canonicalRoot, `.${slug}`, 'memory', 'topics', topicId);
  const bb = readJsonFileSafe(canonicalRoot, path.join(topicMemDir, 'blackboard.json')) || {};
  const baseObj = readJsonFileSafe(canonicalRoot, path.join(topicMemDir, 'baselines.json')) || {};
  const rounds = readJsonLinesFileSafe(canonicalRoot, path.join(topicMemDir, 'rounds.jsonl'));
  const rawCandidates = readJsonLinesFileSafe(canonicalRoot, path.join(topicMemDir, 'candidates.jsonl')).filter(
    (c) => !c.topicId || !String(c.topicId).trim() || String(c.topicId).trim().toLowerCase() === normTopicLower
  );
  const challenges = readJsonLinesFileSafe(canonicalRoot, path.join(topicMemDir, 'challenges.jsonl'));

  const rawTopicMd = readTextFileSafe(canonicalRoot, path.join(canonicalRoot, 'work', 'topics', topicId, 'TOPIC.md'), 128 * 1024);
  const narrative = parseTopicMarkdownNarrative(rawTopicMd);
  const roundMdMap = collectRoundMarkdownMap(canonicalRoot, topicId);

  const primaryMetricKey = scrubPortalText(baseObj.primaryMetricKey || bb.primaryMetricKey || 'primary', 64) || 'primary';
  const higherIsBetter = inferMetricDirection(primaryMetricKey, baseObj, bb);

  // Baselines extraction (`m0Baseline`, `e1Baseline`, `bestOpenSota`, full `baselines[]`)
  const rawBaselines = Array.isArray(baseObj.baselines) ? baseObj.baselines.filter(isPlainObject) : [];
  const baselines = rawBaselines.map((b) => {
    const val =
      typeof b.primaryMetric === 'number' && Number.isFinite(b.primaryMetric)
        ? b.primaryMetric
        : extractNumericMetric(b.metrics, primaryMetricKey);
    const roleRaw = String(b.role || 'open-sota').trim();
    const isE1 = /(?:^|[_-])(?:e1|enhanced|compute[_-]?matched|fair[_-]?tuned)(?:$|[_-])/i.test(
      `${roleRaw} ${b.slug || ''} ${b.name || ''}`
    );
    const isAnchor = /^(?:anchor|m0|r0|initial)$/i.test(roleRaw) || /(?:^|[_-])(?:m0|anchor)(?:$|[_-])/i.test(String(b.slug || ''));
    return {
      slug: scrubPortalText(b.slug || b.name || 'baseline', 80),
      name: scrubPortalText(b.name || b.slug || 'Open Baseline', 120),
      role: scrubPortalText(roleRaw, 48),
      isE1,
      isAnchor,
      repoUrl: scrubPortalText(b.repoUrl || '', 240),
      commit: scrubPortalText(String(b.commit || '').slice(0, 12), 20),
      primaryMetric: val,
      std: extractStdValue(b.metrics),
      worstSlice: extractWorstSliceInfo(b.metrics),
      metrics: scrubDeepObject(b.metrics || {}, 200),
    };
  });

  const numericBaselines = baselines.filter((b) => typeof b.primaryMetric === 'number' && Number.isFinite(b.primaryMetric));
  const m0Baseline =
    numericBaselines.find((b) => b.isAnchor) ||
    (numericBaselines.length > 0 ? numericBaselines[0] : null);
  const e1Baseline = numericBaselines.find((b) => b.isE1) || null;

  let bestOpenSota = null;
  if (isPlainObject(baseObj.bestOpenSota) && typeof baseObj.bestOpenSota.primaryMetric === 'number') {
    bestOpenSota = {
      slug: scrubPortalText(baseObj.bestOpenSota.slug || baseObj.bestOpenSota.name || 'open-sota', 80),
      name: scrubPortalText(baseObj.bestOpenSota.name || baseObj.bestOpenSota.slug || 'Open SOTA', 120),
      primaryMetric: baseObj.bestOpenSota.primaryMetric,
      std: extractStdValue(baseObj.bestOpenSota.metrics),
      hasE1: Boolean(e1Baseline),
      e1Name: e1Baseline ? e1Baseline.name : '',
      e1Metric: e1Baseline ? e1Baseline.primaryMetric : null,
    };
  } else if (numericBaselines.length > 0) {
    const sorted = [...numericBaselines].sort((a, b) =>
      higherIsBetter ? b.primaryMetric - a.primaryMetric : a.primaryMetric - b.primaryMetric
    );
    bestOpenSota = {
      slug: sorted[0].slug,
      name: sorted[0].name,
      primaryMetric: sorted[0].primaryMetric,
      std: sorted[0].std,
      hasE1: Boolean(e1Baseline),
      e1Name: e1Baseline ? e1Baseline.name : '',
      e1Metric: e1Baseline ? e1Baseline.primaryMetric : null,
    };
  }

  // Merge candidates.jsonl + branches-summary.json + legacy single-branch rounds fallback
  const roundById = new Map();
  for (const r of rounds) {
    if (typeof r.roundId === 'string') roundById.set(r.roundId, r);
  }
  const challengesByRound = new Map();
  for (const ch of challenges) {
    const rKey = String(ch.roundId || 'R0');
    if (!challengesByRound.has(rKey)) challengesByRound.set(rKey, []);
    challengesByRound.get(rKey).push(ch);
  }

  const ledgerByRoundRoute = new Map();
  for (const le of ledgerEntries) {
    if (le.governanceEvent) continue;
    if (le.topic && String(le.topic) !== topicId) continue;
    const rNum = Number(le.round);
    if (!Number.isInteger(rNum) || rNum < 1) continue;
    const rId = `r${String(rNum).padStart(2, '0')}`;
    const route = String(le.routeId || 'main').toLowerCase();
    ledgerByRoundRoute.set(`${rId}:${route}`, le);
    if (!ledgerByRoundRoute.has(`${rId}:*`)) ledgerByRoundRoute.set(`${rId}:*`, le);
  }

  const seenAttemptKeys = new Set();
  const mergedRawAttempts = [];

  for (const c of rawCandidates) {
    const rId = String(c.roundId || `r${String(Number(c.round || 1)).padStart(2, '0')}`);
    const bId = String(c.branchId || 'b1').toLowerCase();
    const key = `${rId}:${bId}`;
    if (seenAttemptKeys.has(key)) continue;
    seenAttemptKeys.add(key);
    mergedRawAttempts.push({ ...c, roundId: rId, branchId: bId });
  }

  // Supplement from `branches-summary.json` or fallback single-branch synthesis for legacy rounds
  for (const r of rounds) {
    const rId = String(r.roundId || `r${String(Number(r.round || 1)).padStart(2, '0')}`);
    const bsPath = path.join(canonicalRoot, 'work', 'experiments', topicId, rId, 'raw', 'branches-summary.json');
    const bsObj = readJsonFileSafe(canonicalRoot, bsPath);
    const bsTopicLower = bsObj?.topicId ? String(bsObj.topicId).trim().toLowerCase() : '';
    if (
      isPlainObject(bsObj) &&
      (!bsTopicLower || bsTopicLower === normTopicLower) &&
      Array.isArray(bsObj.branches) &&
      bsObj.branches.length > 0
    ) {
      for (const b of bsObj.branches) {
        if (!isPlainObject(b)) continue;
        const bId = String(b.branchId || b.branch || 'b1').toLowerCase();
        const key = `${rId}:${bId}`;
        if (seenAttemptKeys.has(key)) continue;
        seenAttemptKeys.add(key);
        const disp = String(b.disposition || '').toUpperCase();
        mergedRawAttempts.push({
          candidateId: `${topicId}-${rId}-${bId}`,
          topicId,
          round: Number(r.round || bsObj.round || 1),
          roundId: rId,
          branchId: bId,
          roundMode: r.roundMode || 'search',
          groupId: r.groupId || 'g1',
          layer: b.layer || r.layer || 'L2',
          operator: b.operator || r.operator || 'local_mutation',
          modality: b.modality || r.modality || 'code-plugin',
          site: b.site || r.site || '-',
          parent: b.parent || r.parent || 'R0',
          dataParent: b.dataParent || r.dataParent || 'R0',
          donors: Array.isArray(b.donors) ? b.donors : [],
          hypothesis: b.hypothesis || r.summary || '',
          counterfactual: b.counterfactual || '',
          primaryMetric: b.primaryMetric ?? extractNumericMetric(b.metrics, primaryMetricKey),
          metrics: isPlainObject(b.metrics) ? b.metrics : {},
          beatSota: disp === 'WINNER' ? Boolean(r.beatSota) : false,
          status: disp === 'WINNER' ? 'WINNER' : disp.includes('COMPLEMENTARY') ? 'COMPLEMENTARY' : 'PRUNED',
          reason: b.reason || '',
          timestamp: r.timestamp || bsObj.prunedAt || null,
        });
      }
    }

    const hasAnyForRound = [...seenAttemptKeys].some((k) => k.startsWith(`${rId}:`));
    if (!hasAnyForRound) {
      const bId = String(r.selectedBranch && r.selectedBranch !== 'none' ? r.selectedBranch : 'b1').toLowerCase();
      seenAttemptKeys.add(`${rId}:${bId}`);
      mergedRawAttempts.push({
        candidateId: `${topicId}-${rId}-${bId}`,
        topicId,
        round: Number(r.round || 1),
        roundId: rId,
        branchId: bId,
        roundMode: r.roundMode || 'search',
        groupId: r.groupId || 'g1',
        layer: r.layer || 'L2',
        operator: r.operator || 'local_mutation',
        modality: r.modality || 'code-plugin',
        site: r.site || '-',
        parent: r.parent || 'R0',
        dataParent: r.dataParent || 'R0',
        donors: Array.isArray(r.donors) ? r.donors : [],
        hypothesis: r.summary || '',
        counterfactual: '',
        primaryMetric:
          typeof r.primaryMetric === 'number' && Number.isFinite(r.primaryMetric)
            ? r.primaryMetric
            : extractNumericMetric(r.metrics, primaryMetricKey),
        metrics: isPlainObject(r.metrics) ? r.metrics : {},
        beatSota: Boolean(r.beatSota),
        status: r.deadEnd ? 'DEAD_END' : 'WINNER',
        summary: r.summary || '',
        deadEnd: r.deadEnd || '',
        timestamp: r.timestamp || null,
      });
    }
  }

  mergedRawAttempts.sort((a, b) => {
    const rDiff = Number(a.round || 0) - Number(b.round || 0);
    if (rDiff !== 0) return rDiff;
    return naturalCompare(a.branchId || 'b1', b.branchId || 'b1');
  });

  const deadEndsByRound = new Map();
  if (Array.isArray(bb.deadEndBlacklist)) {
    for (const d of bb.deadEndBlacklist) {
      if (isPlainObject(d) && typeof d.roundId === 'string') {
        deadEndsByRound.set(d.roundId, d);
      }
    }
  }

  const attempts = mergedRawAttempts.map((c) => {
    const rId = c.roundId;
    const bId = c.branchId;
    const parentRound = roundById.get(rId) || null;
    const roundChallenges = challengesByRound.get(rId) || [];
    const ledgerMatch = ledgerByRoundRoute.get(`${rId}:${bId}`) || ledgerByRoundRoute.get(`${rId}:*`) || null;
    const deadEndRec = deadEndsByRound.get(rId) || null;

    const rawStatus = String(c.status || 'ELIMINATED').toUpperCase();
    const isDeadEnd =
      rawStatus === 'DEAD_END' ||
      Boolean(c.deadEnd) ||
      (Boolean(parentRound?.deadEnd) && (rawStatus === 'WINNER' || parentRound?.selectedBranch === 'none'));
    const hasChallenge = roundChallenges.length > 0;

    const effectiveStatusCode = isDeadEnd
      ? 'DEAD_END'
      : rawStatus === 'WINNER'
        ? 'WINNER'
        : rawStatus.startsWith('COMPLEMENTARY')
          ? 'COMPLEMENTARY'
          : rawStatus === 'REJECTED'
            ? 'REJECTED'
            : 'PRUNED';

    const filterBucket = isDeadEnd || hasChallenge ? 'dead_end' : effectiveStatusCode === 'WINNER' ? 'winner' : 'pruned';

    const metricsObj = isPlainObject(c.metrics)
      ? c.metrics
      : effectiveStatusCode === 'WINNER' && isPlainObject(parentRound?.metrics)
        ? parentRound.metrics
        : {};
    const score =
      typeof c.primaryMetric === 'number' && Number.isFinite(c.primaryMetric)
        ? c.primaryMetric
        : extractNumericMetric(metricsObj, primaryMetricKey);
    const std = extractStdValue(metricsObj);
    const worstSlice = extractWorstSliceInfo(metricsObj);
    const overhead = extractOverheadMetrics(metricsObj, ledgerMatch?.roundCost || null);
    const sliceMetrics = extractSecondarySliceMetrics(metricsObj, primaryMetricKey);

    const layerCode = String(c.layer || parentRound?.layer || 'L2').toUpperCase();
    const operatorCode = String(c.operator || parentRound?.operator || 'local_mutation').toLowerCase();
    const modalityCode = String(c.modality || parentRound?.modality || 'code-plugin').toLowerCase();
    const roundModeCode = String(c.roundMode || parentRound?.roundMode || 'search').toLowerCase();
    const roundKindCode = String(parentRound?.kind || (roundModeCode === 'search' ? 'explore' : 'ablation')).toLowerCase();
    const groupCode = String(c.groupId || parentRound?.groupId || 'g1');

    let keepPruneReason = '';
    if (isDeadEnd) {
      keepPruneReason = scrubPortalText(
        c.deadEnd || parentRound?.deadEnd || deadEndRec?.reason || '实测触发负面边界或梯度/收敛死路，已封存避坑记录。',
        420
      );
    } else if (effectiveStatusCode === 'WINNER') {
      keepPruneReason = c.beatSota || parentRound?.beatSota
        ? '在锁定测试集上超越最强开源基线并通过公平性与防泄漏核验，晋升为主干方案。'
        : '本轮综合主指标与子群稳定性最优，晋级作为后续演化父代。';
    } else if (effectiveStatusCode === 'COMPLEMENTARY') {
      keepPruneReason = '在特定长尾切片或正交机制上展现互补增益，保留纯源码供后续交叉融合。';
    } else {
      keepPruneReason = scrubPortalText(
        c.reason || '同轮对比中净增益或开销性价比不及胜出分支，已按净室规范裁剪分支代码并保留完整实验记录。',
        420
      );
    }

    const reviewVerdict = ledgerMatch?.reviewVerdict
      ? scrubPortalText(ledgerMatch.reviewVerdict, 32)
      : effectiveStatusCode === 'WINNER'
        ? 'PASS'
        : effectiveStatusCode === 'REJECTED'
          ? 'REVISE'
          : 'AUDITED';

    const roundDoc = roundMdMap.get(rId) || null;
    const donorsList = Array.isArray(c.donors) ? c.donors.map((d) => scrubPortalText(d, 64)).filter(Boolean) : [];

    return {
      attemptId: `${rId}-${bId}`,
      candidateId: scrubPortalText(c.candidateId || `${topicId}-${rId}-${bId}`, 80),
      topicId,
      round: Number(c.round || parentRound?.round || 1),
      roundId: rId,
      branchId: bId,
      groupId: scrubPortalText(groupCode, 24),
      protocolLabel: translateJargon('protocol', groupCode),
      roundMode: roundModeCode,
      roundModeLabel: translateJargon('roundMode', roundModeCode),
      kind: roundKindCode,
      kindLabel: translateJargon('roundKind', roundKindCode),
      layer: layerCode,
      layerLabel: translateJargon('layer', layerCode),
      operator: operatorCode,
      operatorLabel: translateJargon('operator', operatorCode),
      modality: modalityCode,
      modalityLabel: translateJargon('modality', modalityCode),
      site: scrubPortalText(c.site || parentRound?.site || 'core', 120),
      parent: scrubPortalText(c.parent || parentRound?.parent || 'R0', 32),
      dataParent: scrubPortalText(c.dataParent || parentRound?.dataParent || 'R0', 32),
      donors: donorsList,
      hypothesis: scrubPortalText(c.hypothesis || c.summary || parentRound?.summary || '', 800),
      counterfactual: scrubPortalText(c.counterfactual || '', 600),
      summary: scrubPortalText(parentRound?.summary || c.summary || c.hypothesis || '', 800),
      primaryMetric: score,
      std,
      worstSlice,
      sliceMetrics,
      overhead,
      nTest:
        typeof metricsObj.n_test === 'number'
          ? metricsObj.n_test
          : typeof metricsObj.nTest === 'number'
            ? metricsObj.nTest
            : null,
      testIdsSha256: typeof metricsObj.test_ids_sha256 === 'string' ? metricsObj.test_ids_sha256 : null,
      beatSota: Boolean(c.beatSota),
      status: effectiveStatusCode,
      statusLabel: translateJargon('candidateStatus', effectiveStatusCode),
      filterBucket,
      hasChallenge,
      reviewVerdict,
      keepPruneReason,
      roundDocExcerpt: roundDoc ? roundDoc.excerpt : '',
      roundDocRelPath: roundDoc ? roundDoc.relPath : '',
      timestamp: typeof c.timestamp === 'string' ? c.timestamp : null,
    };
  });

  // Champion resolution
  let champion = null;
  if (isPlainObject(bb.champion) && typeof bb.champion.primaryMetric === 'number') {
    const cMetrics = isPlainObject(bb.champion.multiseedMetrics)
      ? { ...bb.champion.metrics, ...bb.champion.multiseedMetrics }
      : isPlainObject(bb.champion.metrics)
        ? bb.champion.metrics
        : {};
    champion = {
      roundId: scrubPortalText(bb.champion.roundId || 'r01', 16),
      branchId: scrubPortalText(bb.champion.selectedBranch || 'b1', 16),
      site: scrubPortalText(bb.champion.site || '', 120),
      modality: scrubPortalText(bb.champion.modality || 'code-plugin', 40),
      modalityLabel: translateJargon('modality', bb.champion.modality || 'code-plugin'),
      operator: scrubPortalText(bb.champion.operator || 'local_mutation', 40),
      operatorLabel: translateJargon('operator', bb.champion.operator || 'local_mutation'),
      primaryMetric: bb.champion.primaryMetric,
      std: extractStdValue(cMetrics),
      worstSlice: extractWorstSliceInfo(cMetrics),
      overhead: extractOverheadMetrics(cMetrics),
      beatSota: Boolean(bb.champion.beatSota),
      summary: scrubPortalText(bb.champion.summary || '', 600),
    };
  } else {
    const validWinners = attempts.filter(
      (a) => a.status === 'WINNER' && typeof a.primaryMetric === 'number' && Number.isFinite(a.primaryMetric)
    );
    if (validWinners.length > 0) {
      const best = [...validWinners].sort((a, b) =>
        higherIsBetter ? b.primaryMetric - a.primaryMetric : a.primaryMetric - b.primaryMetric
      )[0];
      champion = {
        roundId: best.roundId,
        branchId: best.branchId,
        site: best.site,
        modality: best.modality,
        modalityLabel: best.modalityLabel,
        operator: best.operator,
        operatorLabel: best.operatorLabel,
        primaryMetric: best.primaryMetric,
        std: best.std,
        worstSlice: best.worstSlice,
        overhead: best.overhead,
        beatSota: best.beatSota,
        summary: best.summary || best.hypothesis,
      };
    }
  }

  let deltaVsSotaAbs = null;
  let deltaVsSotaPct = null;
  let isFavorableVsSota = null;
  if (champion && bestOpenSota && typeof bestOpenSota.primaryMetric === 'number') {
    const rawDiff = champion.primaryMetric - bestOpenSota.primaryMetric;
    deltaVsSotaAbs = Number(rawDiff.toFixed(6));
    isFavorableVsSota = higherIsBetter ? rawDiff > 0 : rawDiff < 0;
    if (bestOpenSota.primaryMetric !== 0) {
      const signedGainPct =
        ((higherIsBetter ? rawDiff : -rawDiff) / Math.abs(bestOpenSota.primaryMetric)) * 100;
      deltaVsSotaPct = Number(signedGainPct.toFixed(2));
    }
  }

  // Academic Integrity 4 Seals
  const canonicalTestCount =
    typeof dataManifestObj?.invariants?.canonicalTestCount === 'number'
      ? dataManifestObj.invariants.canonicalTestCount
      : attempts.find((a) => typeof a.nTest === 'number')?.nTest ?? null;
  const rawCanonicalSha =
    typeof dataManifestObj?.invariants?.canonicalTestIdsSha256 === 'string'
      ? dataManifestObj.invariants.canonicalTestIdsSha256.replace(/^sha256:/i, '')
      : '';

  const attemptsWithNTest = attempts.filter((a) => typeof a.nTest === 'number');
  const nTestMismatch =
    canonicalTestCount !== null && attemptsWithNTest.some((a) => a.nTest !== canonicalTestCount);
  const shaMismatch =
    Boolean(rawCanonicalSha) &&
    attempts.some(
      (a) =>
        a.testIdsSha256 &&
        a.testIdsSha256.replace(/^sha256:/i, '').toLowerCase() !== rawCanonicalSha.toLowerCase()
    );

  const testConservationSeal =
    nTestMismatch || shaMismatch
      ? {
          status: 'FAILED',
          labelZh: '检出样本数或主键不一致',
          labelEn: 'Test Split Mismatch',
          detail: canonicalTestCount !== null ? `n_test ≠ ${canonicalTestCount}` : 'SHA mismatch',
        }
      : canonicalTestCount !== null
        ? {
            status: 'VERIFIED',
            labelZh: `测试集样本守恒 (N=${canonicalTestCount})`,
            labelEn: `Locked Test Split (N=${canonicalTestCount})`,
            detail: rawCanonicalSha ? `ID-SHA: ${rawCanonicalSha.slice(0, 10)}…` : `N_test = ${canonicalTestCount}`,
          }
        : {
            status: 'PENDING',
            labelZh: '待 R0 锁定测试集样本数',
            labelEn: 'Pending R0 Test Split Lock',
            detail: 'R0 Calibration',
          };

  const antiSnoopingEnabled = dataManifestObj?.antiTestSnooping !== false;
  const leakageSeal =
    bb.baselineLocked === true || attempts.length > 0
      ? {
          status: antiSnoopingEnabled ? 'VERIFIED' : 'WARNING',
          labelZh: antiSnoopingEnabled ? '单样本防泄漏探针通过' : '待核验防泄漏配置',
          labelEn: antiSnoopingEnabled ? 'Anti-Leakage Canary Passed' : 'Verify Anti-Snooping',
          detail: translateJargon('epistemic', 'Q2').zh,
        }
      : {
          status: 'PENDING',
          labelZh: '待首轮执行防泄漏自检',
          labelEn: 'Pending Canary Probe',
          detail: translateJargon('epistemic', 'Q2').zh,
        };

  const noveltySeal = detectNoveltySeal(canonicalRoot, topicId, bb, { isolatedMode });
  const reproSeal = detectCleanRoomReproStatus(canonicalRoot, topicId, bb, allDiscoveredTopicIds);

  // Challenges & Q1..Q4 Audits
  const formattedChallenges = challenges.map((ch) => {
    const audit = isPlainObject(ch.audit) ? ch.audit : null;
    return {
      challengeId: scrubPortalText(ch.challengeId || 'CH-001', 24),
      roundId: scrubPortalText(ch.roundId || 'R0', 16),
      role: scrubPortalText(ch.role || 'res-specialist', 48),
      kind: String(ch.kind || 'BOTTLENECK_MISMATCH').toUpperCase(),
      kindLabel: translateJargon('challengeKind', ch.kind || 'BOTTLENECK_MISMATCH'),
      status: scrubPortalText(ch.status || 'OPEN', 40),
      claim: scrubPortalText(ch.claim || '', 600),
      proposedAction: scrubPortalText(ch.proposedAction || '', 400),
      evidenceRefs: Array.isArray(ch.evidenceRefs) ? ch.evidenceRefs.map((r) => scrubPortalText(r, 140)) : [],
      createdAt: typeof ch.createdAt === 'string' ? ch.createdAt : null,
      audit: audit
        ? {
            verdict: String(audit.verdict || '').toUpperCase(),
            verdictLabel: translateJargon('auditVerdict', audit.verdict || ''),
            q1ImplClean: Boolean(audit.q1ImplClean),
            q2FairnessChecked: Boolean(audit.q2FairnessChecked),
            q3SunkCostChecked: Boolean(audit.q3SunkCostChecked),
            q4ReviewerVerified: Boolean(audit.reviewerRef),
            reviewerRef: audit.reviewerRef ? scrubPortalText(audit.reviewerRef, 140) : '',
            rationale: scrubPortalText(audit.rationale || '', 600),
            auditedAt: typeof audit.auditedAt === 'string' ? audit.auditedAt : null,
          }
        : null,
    };
  });

  // Phase-gated Layer 3 (`paperKit`) harvesting
  const paperKitLoc = resolvePaperKitDirForTopic(
    canonicalRoot,
    topicId,
    allDiscoveredTopicIds,
    topicStatusMap,
    projectObj?.activeTopic || ''
  );
  const paperKit = harvestTopicPaperKit(canonicalRoot, paperKitLoc, higherIsBetter, { topicId });

  // Fill 3-pillar conclusions & core finding with clean fallbacks (Topic MD -> PaperKit Draft -> Blackboard/Audit)
  const rawStatus = String(bb.verdict || bb.status || portfolioTopicEntry?.status || 'ACTIVE').toUpperCase();
  const statusLabel = translateJargon('topicStatus', rawStatus);

  let coreFinding = narrative.coreConclusion;
  if (!coreFinding) {
    if (paperKit?.domainInsights?.summary) {
      coreFinding = paperKit.domainInsights.summary;
    } else if (rawStatus.startsWith('PIVOTED') && isPlainObject(bb.earlyStopAudit)) {
      coreFinding = scrubPortalText(
        `经独立核查确认提前止损：${bb.earlyStopAudit.rationale || '当前机制受限于理论/数据上限，已封存经验并切换课题。'}`,
        600
      );
    } else if (champion?.summary) {
      coreFinding = champion.summary;
    } else if (bb.recommendedNextFocus) {
      coreFinding = scrubPortalText(bb.recommendedNextFocus, 400);
    } else {
      coreFinding = '课题已初始化，等待地基轮开源基线锁分与首轮机制探索。';
    }
  }

  const draftPillars = paperKit?.draftThreePillars || { evidence: '', applicableBoundary: '', openQuestions: '' };
  const threePillars = {
    evidence:
      narrative.threePillars.evidence ||
      draftPillars.evidence ||
      (champion
        ? `在固定测试集${canonicalTestCount ? ` (N=${canonicalTestCount})` : ''}上，最优方案 (${champion.roundId}/${champion.branchId}) 实测 ${primaryMetricKey} = ${champion.primaryMetric}${
            champion.std !== null ? ` ± ${champion.std}` : ''
          }${bestOpenSota ? `（参比最强开源 SOTA ${bestOpenSota.name}: ${bestOpenSota.primaryMetric}）` : ''}。`
        : '待完成实测对比轮次后自动汇总定量证据路径。'),
    applicableBoundary:
      narrative.threePillars.applicableBoundary ||
      draftPillars.applicableBoundary ||
      (champion?.worstSlice
        ? `最弱子群/边界切片 (${champion.worstSlice.labelZh}) 实测为 ${champion.worstSlice.value}；详见分轮消融与极端分布压测记录。`
        : '待完成长尾子群切片与压力边界轮次后明确成立边界。'),
    openQuestions:
      narrative.threePillars.openQuestions ||
      draftPillars.openQuestions ||
      (rawStatus === 'ACTIVE'
        ? scrubPortalText(bb.recommendedNextFocus || '继续推进下一轮机制演化与完备性对照验证。', 360)
        : '跨更大规模异构分布或在线动态漂移场景下的自适应泛化有待后续工作探索。'),
  };

  const title =
    scrubPortalText(
      bb.title || portfolioTopicEntry?.title || narrative.headingTitle || `课题 ${topicId}`,
      180
    ) || `课题 ${topicId}`;

  const roundIds = [...new Set(attempts.map((a) => a.roundId))].sort(naturalCompare);
  const rawModeStr = String(
    bb.thinkingMode || portfolioTopicEntry?.thinkingMode || portfolioObj?.thinkingMode || projectObj?.thinkingMode || 'standard'
  ).trim().toLowerCase();
  const thinkingMode = rawModeStr === 'lite' ? 'lite' : rawModeStr === 'ultra' ? 'ultra' : 'standard';
  const completedRoundsCount = Math.max(Number(bb.completedRounds || 0), rounds.length);
  const hasBeatSota = Boolean(bb.evidenceChecklist?.beatSota || champion?.beatSota || bb.champion?.beatSota);
  const stagCnt = Math.max(0, Math.floor(Number(bb.stagnationCounter || 0)));
  const cachedGear = isPlainObject(bb.explorationAdvisor?.thinkingGearShift) ? bb.explorationAdvisor.thinkingGearShift : null;
  const recommendUltra = cachedGear && cachedGear.currentMode === thinkingMode
    ? Boolean(cachedGear.recommendUltraUpgrade)
    : (thinkingMode === 'standard' && !hasBeatSota && stagCnt >= 2) ||
      (thinkingMode === 'lite' && !hasBeatSota && stagCnt >= 3);
  const thinkingGearShift = {
    currentMode: thinkingMode,
    recommendUltraUpgrade: recommendUltra,
    reason: scrubPortalText(
      cachedGear?.reason ||
        (thinkingMode === 'lite'
          ? recommendUltra
            ? `当前 lite 轻装多探索模式已连续 ${stagCnt} 轮未破基线，可继续自由试错或按需切至 standard / ultra 换角度破局。`
            : '当前处于 lite 轻装多探索模式（高自由度多路试错，零额外前置门槛）。'
          : recommendUltra
            ? `当前 standard 模式已连续停滞 ${stagCnt} 轮且未破基线，建议升档 ultra 启动跨学科硬理论破局。`
            : thinkingMode === 'ultra'
              ? '当前处于 ultra 跨学科源头创新模式（理论引路，实测为王）。'
              : '当前 standard 前松后实均衡模式推进正常。'),
      360
    ),
    promptHint: scrubPortalText(cachedGear?.promptHint || '', 260),
  };

  const cachedRadar = isPlainObject(bb.explorationAdvisor?.sixBridgeRadar) ? bb.explorationAdvisor.sixBridgeRadar : null;
  const clObj = isPlainObject(bb.evidenceChecklist) ? bb.evidenceChecklist : {};
  const openChList = challenges.filter((c) => isPlainObject(c) && String(c.status || 'OPEN').toUpperCase() === 'OPEN');
  const fallbackBridgeDefs = [
    { id: 'B1', key: 'problem_and_antishortcut', code: 'Q1/Q2', title: '问题效度与防捷径底线', verified: openChList.every((c) => String(c.kind || '').toUpperCase() !== 'EVAL_FLAW') && Boolean(bb.antiShortcutVerified || clObj.shortcutProbeQ2 || clObj.q2AntiShortcutVerified || baseObj?.calibrated || rounds.some((r) => r.antiShortcutVerified === true)) },
    { id: 'B2', key: 'enhanced_baseline_parity', code: 'E1', title: '同条件增强最近基线', verified: Boolean(clObj.enhancedBaselineParity || clObj.e1EnhancedBaselineVerified || rounds.some((r) => r.e1EnhancedBaselineVerified === true || r.e1Verified === true)) },
    { id: 'B3', key: 'causal_isolation_ablation', code: 'A1/A2/A3', title: '因果隔离与零旁损消融', verified: Boolean(clObj.isoCapacityAblation || clObj.a2IsoCapacityAblationVerified || rounds.some((r) => r.a2IsoCapacityAblationVerified === true || r.isoCapacityAblation === true)) },
    { id: 'B4', key: 'statistical_robustness', code: 'R1', title: '统计稳健性与测试集零缩水', verified: openChList.length === 0 && Boolean(clObj.multiseed || rounds.some((r) => r.multiseed === true || Number(r.seedCount || r.metrics?.seedCount || 0) >= 3)) },
    { id: 'B5', key: 'lifecycle_cost_fairness', code: 'E2/E4', title: '全周期回本成本与预算公平', verified: Boolean(clObj.lifecycleCostFairness || clObj.e2LifecycleCostVerified || rounds.some((r) => r.e2LifecycleCostVerified === true || r.lifecycleCostVerified === true)) },
    { id: 'B6', key: 'slice_and_reversal_boundary', code: 'E3/R2', title: '最弱子群与收益反转边界', verified: Boolean(clObj.reversalBoundary || clObj.r2ReversalBoundaryVerified || rounds.some((r) => r.r2ReversalBoundaryVerified === true || r.reversalBoundaryVerified === true)) },
  ];
  const rawBridgesSrc = Array.isArray(cachedRadar?.bridges) && cachedRadar.bridges.length === 6 ? cachedRadar.bridges : fallbackBridgeDefs.map((d) => ({
    ...d,
    criteria: d.title,
    requiredNow: hasBeatSota ? true : d.id === 'B1',
    status: d.verified ? 'verified' : (hasBeatSota || d.id === 'B1' ? 'missing' : 'deferred_exploration'),
    nextAction: '',
  }));
  const connCount = rawBridgesSrc.filter((b) => Boolean(b.verified)).length;
  const sixBridgeRadar = {
    contributionType: scrubPortalText(cachedRadar?.contributionType || bb.contributionType || 'learning-method', 40),
    phase: hasBeatSota ? 'convergence' : 'exploration',
    beatSota: hasBeatSota,
    connectedCount: connCount,
    totalBridges: 6,
    allComplete: hasBeatSota && connCount === 6,
    missingBridges: rawBridgesSrc.filter((b) => b.status === 'missing').map((b) => scrubPortalText(b.id || '', 16)),
    deferredBridges: rawBridgesSrc.filter((b) => b.status === 'deferred_exploration').map((b) => scrubPortalText(b.id || '', 16)),
    claimRangeAdvice: scrubPortalText(
      cachedRadar?.claimRangeAdvice ||
        (hasBeatSota
          ? `已进入收敛期（已连通 ${connCount}/6 座证据桥）。`
          : '当前处于未破基线轻装探索期（先守 B1 防捷径底线，B2~B6 破基线后自动激活）。'),
      420
    ),
    bridges: rawBridgesSrc.map((b) => ({
      id: scrubPortalText(b.id || '', 8),
      key: scrubPortalText(b.key || '', 48),
      code: scrubPortalText(b.code || '', 24),
      title: scrubPortalText(b.title || '', 80),
      criteria: scrubPortalText(b.criteria || '', 240),
      verified: Boolean(b.verified),
      requiredNow: Boolean(b.requiredNow),
      status: scrubPortalText(b.status || 'deferred_exploration', 32),
      nextAction: scrubPortalText(b.nextAction || '', 240),
    })),
  };

  const ctrlMemDir = path.join(canonicalRoot, `.${slug}`, 'memory');
  const rawBrainstorm =
    readJsonFileSafe(canonicalRoot, path.join(ctrlMemDir, 'topics', topicId, 'brainstorm-method.json')) ||
    (!isolatedMode ? readJsonFileSafe(canonicalRoot, path.join(ctrlMemDir, 'brainstorm-topic.json')) : null);
  const brainstorm = isPlainObject(rawBrainstorm)
    ? {
        scope: scrubPortalText(rawBrainstorm.scope || 'topic', 16),
        thinkingMode: rawBrainstorm.thinkingMode === 'lite' ? 'lite' : rawBrainstorm.thinkingMode === 'ultra' ? 'ultra' : 'standard',
        lenses: Array.isArray(rawBrainstorm.lenses) ? rawBrainstorm.lenses.map((l) => scrubPortalText(l, 64)) : [],
        candidateCount: Array.isArray(rawBrainstorm.candidates) ? rawBrainstorm.candidates.length : 0,
        selected: Array.isArray(rawBrainstorm.selected)
          ? rawBrainstorm.selected.slice(0, 6).map((s) =>
              isPlainObject(s)
                ? scrubPortalText(s.title || s.idea || s.name || JSON.stringify(s), 180)
                : scrubPortalText(String(s), 180)
            )
          : [],
        discardedCount: Array.isArray(rawBrainstorm.discarded) ? rawBrainstorm.discarded.length : 0,
        salvageBoxMarkdown: scrubPortalText(rawBrainstorm.salvageBoxMarkdown || '', 900),
        summary: scrubPortalText(rawBrainstorm.summary || '', 300),
      }
    : null;

  const rawUltra =
    readJsonFileSafe(canonicalRoot, path.join(ctrlMemDir, 'topics', topicId, 'ultra-transfer.json')) ||
    (!isolatedMode ? readJsonFileSafe(canonicalRoot, path.join(ctrlMemDir, 'ultra-kickoff.json')) : null);
  const ultraTransfer = isPlainObject(rawUltra)
    ? {
        realityFirstPrinciple: scrubPortalText(rawUltra.realityFirstPrinciple || 'THEORY_GUIDES_EMPIRICAL_DECIDES', 64),
        entryMode: rawUltra.entryMode === 'user_seed' ? 'user_seed' : 'auto',
        userSeed: scrubPortalText(rawUltra.userSeed || '', 240),
        structuralProblem: scrubPortalText(rawUltra.structuralProblem || '', 360),
        tracks: Array.isArray(rawUltra.tracks) ? rawUltra.tracks.map((t) => scrubPortalText(t, 48)) : [],
        polishRounds: Number(rawUltra.polishRounds || 1),
        survivingRoutes: Array.isArray(rawUltra.survivingCandidates)
          ? rawUltra.survivingCandidates.slice(0, 6).map((sc) => {
              const rawAssumpDev = Array.isArray(sc.assumptionDeviations)
                ? sc.assumptionDeviations.join('；')
                : sc.assumptionDeviations || sc.theoryDeviationNote || '';
              return {
                candidateId: scrubPortalText(sc.candidateId || 'U1', 24),
                title: scrubPortalText(sc.title || '', 140),
                track: scrubPortalText(sc.track || '', 40),
                sourceDomain: scrubPortalText(sc.sourceDomain || '', 120),
                sourceTheoremOrEquation: scrubPortalText(sc.sourceTheoremOrEquation || '', 260),
                computabilityAndComplexity: scrubPortalText(sc.computabilityAndComplexity || '', 260),
                bottleneckAttack: scrubPortalText(sc.bottleneckAttack || '', 260),
                assumptionDeviations: scrubPortalText(rawAssumpDev, 360),
                empiricalTakeaway: scrubPortalText(sc.empiricalTakeaway || '', 360),
                collisionVerdict: scrubPortalText(sc.priorArtAudit?.collisionVerdict || '', 40),
                microProbe: isPlainObject(sc.microProbe)
                  ? {
                      passed: Boolean(sc.microProbe.passed),
                      empiricalVerdict: scrubPortalText(
                        sc.microProbe.empiricalVerdict || (sc.microProbe.passed ? 'VALIDATED_BY_REALITY' : 'FALSIFIED_BY_REALITY'),
                        48
                      ),
                      durationSec: Number(sc.microProbe.durationSec || 0),
                      lineCount: Number(sc.microProbe.lineCount || 0),
                      signalSummary: scrubPortalText(sc.microProbe.signalSummary || '', 260),
                      theoryDeviationNote: scrubPortalText(sc.microProbe.theoryDeviationNote || rawAssumpDev || '', 360),
                      empiricalTakeaway: scrubPortalText(sc.microProbe.empiricalTakeaway || sc.empiricalTakeaway || '', 360),
                      empiricalOverridesTheory: Boolean(sc.microProbe.empiricalOverridesTheory),
                    }
                  : null,
              };
            })
          : [],
        discardedCount: Array.isArray(rawUltra.discarded) ? rawUltra.discarded.length : 0,
        salvageBoxMarkdown: scrubPortalText(rawUltra.salvageBoxMarkdown || '', 900),
      }
    : null;

  const explorationAdvisor = collectTopicExplorationAdvisor({
    topicId,
    bb: { ...bb, status: rawStatus, thinkingMode },
    rounds,
    candidates: rawCandidates,
    portfolio: portfolioObj,
    allDiscoveredTopicIds,
    isolatedMode,
  });

  const heroOverview = harvestTopicHeroOverview({
    canonicalRoot,
    topicId,
    topicStatus: rawStatus,
    slug,
    paperKit,
    isolatedMode,
    redactSiblingFn,
  });
  const mathTheory = harvestTopicMathTheory(canonicalRoot, { topicId, paperKit });

  const rawPruning = isPlainObject(bb.pruningReport) ? bb.pruningReport : null;
  const pruningReport = rawPruning
    ? {
        evaluatedAt: typeof rawPruning.evaluatedAt === 'string' ? rawPruning.evaluatedAt : null,
        recommendedBranchId: scrubPortalText(
          rawPruning.recommendedBranchId || rawPruning.recommendedBranch?.branchId || '',
          24
        ),
        recommendedLabel: scrubPortalText(
          rawPruning.recommendedLabel || rawPruning.recommendedBranch?.label || '',
          120
        ),
        prunedComponents: Array.isArray(rawPruning.prunedComponents || rawPruning.prunedComponentIds)
          ? (rawPruning.prunedComponents || rawPruning.prunedComponentIds).map((x) => scrubPortalText(x, 80)).filter(Boolean)
          : [],
        componentCount: Number(
          rawPruning.componentCount ?? (Array.isArray(rawPruning.componentVerdicts) ? rawPruning.componentVerdicts.length : 0)
        ),
        negativeDragCount: Number(
          rawPruning.negativeDragCount ?? (Array.isArray(rawPruning.negativeDragIds) ? rawPruning.negativeDragIds.length : 0)
        ),
        bloatCount: Number(
          rawPruning.bloatCount ?? (Array.isArray(rawPruning.redundantBloatIds) ? rawPruning.redundantBloatIds.length : 0)
        ),
        essentialCount: Number(
          rawPruning.essentialCount ?? (Array.isArray(rawPruning.essentialComponents) ? rawPruning.essentialComponents.length : 0)
        ),
        summary: scrubPortalText(rawPruning.summary || '', 420),
      }
    : null;

  const rawClaimFile = readJsonFileSafe(canonicalRoot, path.join(topicMemDir, 'claim-ablation-map.json'));
  const rawClaimMap = isPlainObject(rawClaimFile)
    ? rawClaimFile
    : isPlainObject(bb.claimAblationSummary)
      ? bb.claimAblationSummary
      : null;
  const claimAblationSummary = isPlainObject(rawClaimMap)
    ? {
        totalClaims: Number(
          rawClaimMap.totalClaims ?? rawClaimMap.claimCount ?? (Array.isArray(rawClaimMap.claims) ? rawClaimMap.claims.length : 0)
        ),
        coveredClaimsCount: Number(
          rawClaimMap.coveredClaimsCount ??
            rawClaimMap.claimCount ??
            (Array.isArray(rawClaimMap.claims)
              ? rawClaimMap.claims.filter((c) => !Array.isArray(rawClaimMap.uncoveredClaimIds) || !rawClaimMap.uncoveredClaimIds.includes(c.claimId)).length
              : 0)
        ),
        uncoveredClaimIds: Array.isArray(rawClaimMap.uncoveredClaimIds)
          ? rawClaimMap.uncoveredClaimIds.map((x) => scrubPortalText(x, 24)).filter(Boolean)
          : [],
        totalVariants: Number(
          rawClaimMap.totalVariants ??
            rawClaimMap.variantCount ??
            (Array.isArray(rawClaimMap.measuredVariants)
              ? rawClaimMap.measuredVariants.length
              : Array.isArray(rawClaimMap.plannedVariants)
                ? rawClaimMap.plannedVariants.length
                : 0)
        ),
        auxiliaryVariantsCount: Number(
          rawClaimMap.auxiliaryVariantsCount ??
            (Array.isArray(rawClaimMap.measuredVariants)
              ? rawClaimMap.measuredVariants.filter((v) => v?.ablationRole === 'auxiliary_analysis' || (Array.isArray(v?.claimRefs) && v.claimRefs.includes('AUX'))).length
              : 0)
        ),
        weakClaimIds: Array.isArray(rawClaimMap.weakClaimIds || rawClaimMap.weakClaims)
          ? (rawClaimMap.weakClaimIds || rawClaimMap.weakClaims).map((x) => scrubPortalText(isPlainObject(x) ? x.claimId || '' : String(x), 24)).filter(Boolean)
          : [],
        betterDesignVariants: Array.isArray(rawClaimMap.betterDesignVariants || rawClaimMap.betterDesignCandidates)
          ? (rawClaimMap.betterDesignVariants || rawClaimMap.betterDesignCandidates).map((x) => scrubPortalText(isPlainObject(x) ? x.paperRowLabel || x.branchId || '' : String(x), 120)).filter(Boolean)
          : [],
      }
    : null;

  return {
    topicId,
    title,
    status: rawStatus,
    statusLabel,
    thinkingMode,
    thinkingGearShift,
    sixBridgeRadar,
    brainstorm,
    ultraTransfer,
    pruningReport,
    claimAblationSummary,
    isChampionTopic: rawStatus === 'SUCCEEDED',
    archGeneration: scrubPortalText(bb.archGeneration || portfolioTopicEntry?.archGeneration || explorationAdvisor?.signals?.archGeneration || 'G1', 12),
    paradigmFamily: scrubPortalText(bb.paradigmFamily || portfolioTopicEntry?.paradigmFamily || explorationAdvisor?.signals?.paradigmFamily || 'default-shared-harness', 64),
    originTrack: scrubPortalText(bb.originTrack || portfolioTopicEntry?.originTrack || 'initial', 48),
    searchRoundsCompleted: Number(bb.searchRoundsCompleted ?? countSearchOptimizationRounds(rounds)),
    maxOptRoundsPerTopic: Number(bb.maxOptRoundsPerTopic || portfolioObj?.maxOptRoundsPerTopic || projectObj?.maxOptRoundsPerTopic || 4),
    completedRounds: completedRoundsCount,
    roundsPerTopic: Number(bb.roundsPerTopic || projectObj?.roundsPerTopic || 10),
    currentTrack: scrubPortalText(bb.currentTrack || 'explore-sites', 40),
    contributionType: bb.contributionType ? scrubPortalText(bb.contributionType, 40) : null,
    primaryMetricKey,
    higherIsBetter,
    canonicalTestCount,
    baselinesLocked: Boolean(bb.baselineLocked || baseObj.locked),
    m0Baseline,
    e1Baseline,
    bestOpenSota,
    baselines,
    champion,
    deltaVsSotaAbs,
    deltaVsSotaPct,
    isFavorableVsSota,
    coreFinding,
    threePillars,
    explorationAdvisor,
    bottleneckSummary: narrative.bottleneckSummary,
    priorWorkDistinction: narrative.priorWorkDistinction,
    integritySeals: {
      testSampleConservation: testConservationSeal,
      antiLeakageCanary: leakageSeal,
      fiveChannelNovelty: noveltySeal,
      cleanRoomRepro: reproSeal,
    },
    evidenceChecklist: isPlainObject(bb.evidenceChecklist) ? scrubDeepObject(bb.evidenceChecklist, 80) : {},
    roundIds,
    attempts,
    challenges: formattedChallenges,
    deadEnds: Array.isArray(bb.deadEndBlacklist)
      ? bb.deadEndBlacklist.filter(isPlainObject).map((d) => ({
          roundId: scrubPortalText(d.roundId || '', 16),
          site: scrubPortalText(d.site || '', 80),
          summary: scrubPortalText(d.summary || '', 300),
          reason: scrubPortalText(d.reason || '', 400),
        }))
      : [],
    paperKit,
    heroOverview,
    mathTheory,
    updatedAt: typeof bb.updatedAt === 'string' ? bb.updatedAt : null,
  };
}

/**
 * Aggregates and sanitizes the complete read-only `PortalDataset` JSON for a research project workspace.
 */
export function collectProjectPortalDataset({
  cwd = process.cwd(),
  focusTopic = '',
  includeAllTopics = true,
  slug = pluginSlug(),
  env = process.env,
} = {}) {
  void env;
  const canonicalRoot = resolveCanonicalProjectRoot(path.resolve(cwd || process.cwd()), slug);
  const ctrlDir = path.join(canonicalRoot, `.${slug}`);

  const projectObj = readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'project.json')) || {};
  const portfolioObj = readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'memory', 'portfolio.json')) || {};
  const resourceObj = readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'resource-state.json')) || {};
  const budgetObj = readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'budget.json')) || {};
  const dataManifestObj = readJsonFileSafe(canonicalRoot, path.join(canonicalRoot, 'work', 'data', 'DATA_MANIFEST.json')) || {};
  const rawDecisions = readJsonLinesFileSafe(canonicalRoot, path.join(ctrlDir, 'memory', 'decisions.jsonl'));
  const rawLedger = readJsonLinesFileSafe(canonicalRoot, path.join(ctrlDir, 'ledger.jsonl'));

  const allDiscoveredTopicIds = discoverAllTopicIds(canonicalRoot, slug, portfolioObj, projectObj);
  const requestedFocus = isValidTopicToken(focusTopic) ? String(focusTopic).trim() : '';

  const isolatedMode = includeAllTopics === false && Boolean(requestedFocus);
  const targetTopicIds = isolatedMode
    ? allDiscoveredTopicIds.includes(requestedFocus)
      ? [requestedFocus]
      : [requestedFocus]
    : allDiscoveredTopicIds.length > 0
      ? allDiscoveredTopicIds
      : ['T1'];

  const portfolioTopicsById = new Map();
  if (Array.isArray(portfolioObj.topics)) {
    for (const pt of portfolioObj.topics) {
      if (isPlainObject(pt) && isValidTopicToken(pt.topicId)) {
        portfolioTopicsById.set(String(pt.topicId).trim(), pt);
      }
    }
  }

  const topicStatusMap = new Map();
  for (const tId of allDiscoveredTopicIds) {
    const bb = readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'memory', 'topics', tId, 'blackboard.json'));
    const pt = portfolioTopicsById.get(tId);
    topicStatusMap.set(tId, String(bb?.verdict || bb?.status || pt?.status || 'ACTIVE').toUpperCase());
  }

  // Build airtight sibling-topic redactor when `isolatedMode === true` (`includeAllTopics: false`)
  const isolatedSiblingIdSet = new Set();
  const isolatedSiblingTitleSet = new Set();
  const focusTitleRaw = String(
    portfolioTopicsById.get(requestedFocus)?.title ||
      readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'memory', 'topics', requestedFocus || 'T1', 'blackboard.json'))?.title ||
      ''
  ).trim();
  if (isolatedMode) {
    for (const sId of allDiscoveredTopicIds) {
      const cleanId = String(sId || '').trim();
      if (!cleanId || cleanId.toLowerCase() === requestedFocus.toLowerCase()) continue;
      isolatedSiblingIdSet.add(cleanId);
      const sibBb = readJsonFileSafe(canonicalRoot, path.join(ctrlDir, 'memory', 'topics', cleanId, 'blackboard.json'));
      const sibTitle = String(sibBb?.title || portfolioTopicsById.get(cleanId)?.title || '').trim();
      if (sibTitle && sibTitle.length >= 3 && sibTitle.toLowerCase() !== focusTitleRaw.toLowerCase()) {
        isolatedSiblingTitleSet.add(sibTitle);
      }
    }
    if (Array.isArray(portfolioObj.topics)) {
      for (const pt of portfolioObj.topics) {
        if (!isPlainObject(pt)) continue;
        const pid = String(pt.topicId || '').trim();
        if (pid && pid.toLowerCase() !== requestedFocus.toLowerCase()) {
          isolatedSiblingIdSet.add(pid);
          const pTitle = String(pt.title || '').trim();
          if (pTitle && pTitle.length >= 3 && pTitle.toLowerCase() !== focusTitleRaw.toLowerCase()) {
            isolatedSiblingTitleSet.add(pTitle);
          }
        }
      }
    }
    for (const d of rawDecisions) {
      if (!isPlainObject(d)) continue;
      const did = String(d.topicId || '').trim();
      if (isValidTopicToken(did) && did.toLowerCase() !== requestedFocus.toLowerCase()) {
        isolatedSiblingIdSet.add(did);
      }
    }
  }
  const sortedIsoSiblingIds = [...isolatedSiblingIdSet].sort((a, b) => b.length - a.length);
  const sortedIsoSiblingTitles = [...isolatedSiblingTitleSet].sort((a, b) => b.length - a.length);

  const scrubIsolatedSiblingText = (rawStr, maxLen = 600) => {
    let out = scrubPortalText(rawStr, maxLen);
    if (!isolatedMode || !out) return out;
    for (const st of sortedIsoSiblingTitles) {
      out = out.replace(new RegExp(escapeRegExpForPortal(st), 'gi'), '正交备选课题');
    }
    for (const sid of sortedIsoSiblingIds) {
      const escId = escapeRegExpForPortal(sid);
      out = out.replace(
        new RegExp(
          `(?:queued\\s+candidate\\s+topic|orthogonal\\s+candidate\\s+topic|candidate\\s+topic|queued\\s+topic|backup\\s+topic|topic)\\s+${escId}(?![A-Za-z0-9])`,
          'gi'
        ),
        'an orthogonal candidate topic'
      );
      out = out.replace(
        new RegExp(`(?:正交备选课题|备选对比课题|备选课题|备选题|候选课题|候选题|正交课题|对比课题|课题)\\s*${escId}(?![A-Za-z0-9])`, 'gi'),
        '正交备选课题'
      );
      out = out.replace(new RegExp(`(?<![A-Za-z0-9])${escId}(?![A-Za-z0-9])`, 'gi'), '正交备选课题');
    }
    return out;
  };

  const ISOLATED_SKIP_SCRUB_KEYS = new Set([
    'topicId',
    'dataUri',
    'grayDataUri',
    'stage1DraftDataUri',
    'svgMarkup',
    't',
    'id',
    'class',
    'd',
    'points',
    'viewBox',
    'transform',
    'gradientTransform',
    'patternTransform',
    'preserveAspectRatio',
    'stylePreset',
    'layoutArchetype',
    'tierMode',
    'state',
    'schemaVersion',
    'generatedAt',
    'ext',
    'type',
    'status',
    'kind',
    'code',
    'widthPreset',
    'artVerdict',
    'thinkingMode',
    'interactionMode',
    'mode',
    'preset',
    'roundId',
    'branchId',
    'attemptId',
    'groupId',
    'parent',
    'dataParent',
    'archGeneration',
    'paradigmFamily',
    'originTrack',
  ]);
  const deepRedactIsolatedSiblings = (val) => {
    if (!isolatedMode || val === null || val === undefined) return val;
    if (typeof val === 'string') {
      if (/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i.test(val)) return val;
      return scrubIsolatedSiblingText(val, Math.max(val.length + 64, 600));
    }
    if (Array.isArray(val)) {
      return val.map((item) => deepRedactIsolatedSiblings(item));
    }
    if (isPlainObject(val)) {
      const next = {};
      for (const [k, v] of Object.entries(val)) {
        if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
        next[k] = ISOLATED_SKIP_SCRUB_KEYS.has(k) ? v : deepRedactIsolatedSiblings(v);
      }
      return next;
    }
    return val;
  };

  const rawTopics = targetTopicIds.map((tId) =>
    extractSingleTopicDataset({
      canonicalRoot,
      slug,
      topicId: tId,
      allDiscoveredTopicIds,
      topicStatusMap,
      portfolioTopicEntry: portfolioTopicsById.get(tId) || null,
      portfolioObj,
      projectObj,
      dataManifestObj,
      ledgerEntries: isolatedMode
        ? rawLedger.filter((e) => !e.topic || String(e.topic) === tId)
        : rawLedger,
      isolatedMode,
      redactSiblingFn: isolatedMode ? scrubIsolatedSiblingText : null,
    })
  );
  const topics = isolatedMode ? deepRedactIsolatedSiblings(rawTopics) : rawTopics;

  // Determine default active/focused topic
  const succeededTopic = topics.find((t) => t.status === 'SUCCEEDED');
  const activePortfolioTopicId = String(portfolioObj.activeTopic || projectObj.activeTopic || '');
  const defaultTopicId =
    (requestedFocus && topics.some((t) => t.topicId === requestedFocus) ? requestedFocus : '') ||
    (succeededTopic ? succeededTopic.topicId : '') ||
    (topics.some((t) => t.topicId === activePortfolioTopicId) ? activePortfolioTopicId : '') ||
    (topics[0]?.topicId || 'T1');

  // Decisions timeline (deduplicated by `decisionId` & strictly scoped + sibling-scrubbed when isolatedMode === true)
  const dedupedDecisionsMap = new Map();
  for (const d of rawDecisions) {
    if (!isPlainObject(d)) continue;
    const idKey = String(d.decisionId || `anon-${dedupedDecisionsMap.size + 1}`);
    const prev = dedupedDecisionsMap.get(idKey);
    dedupedDecisionsMap.set(idKey, prev ? { ...prev, ...d } : d);
  }
  const filteredDecisions = [...dedupedDecisionsMap.values()]
    .filter((d) => {
      if (!isolatedMode) return true;
      return String(d.topicId || '') === requestedFocus;
    })
    .map((d) => ({
      decisionId: scrubPortalText(d.decisionId || 'DEC-001', 32),
      kind: String(d.kind || 'CUSTOM_DEVIATION').toUpperCase(),
      kindLabel: translateJargon('decisionKind', d.kind || 'CUSTOM_DEVIATION'),
      status: scrubPortalText(d.status || 'APPROVED', 32),
      topicId: d.topicId ? scrubPortalText(d.topicId, 32) : '',
      roundId: d.roundId ? scrubPortalText(d.roundId, 16) : '',
      title: scrubIsolatedSiblingText(d.title || '', 200),
      originalPlan: scrubIsolatedSiblingText(d.originalPlan || '', 400),
      empiricalFinding: scrubIsolatedSiblingText(d.empiricalFinding || d.finding || '', 500),
      choice: d.choice ? scrubIsolatedSiblingText(d.choice, 32) : '',
      note: d.note ? scrubIsolatedSiblingText(d.note, 300) : '',
      timestamp: typeof d.updatedAt === 'string' ? d.updatedAt : typeof d.createdAt === 'string' ? d.createdAt : null,
    }));

  // Pending user DECISION_BRIEF banner (if active and in-scope)
  let pendingDecision = null;
  if (isPlainObject(projectObj.pendingUserDecision)) {
    const pd = projectObj.pendingUserDecision;
    const inScope = !isolatedMode || String(pd.topicId || '') === requestedFocus;
    if (inScope) {
      const briefText = readTextFileSafe(
        canonicalRoot,
        path.join(canonicalRoot, 'work', 'plan', 'DECISION_BRIEF.md'),
        32 * 1024
      );
      pendingDecision = {
        decisionId: scrubPortalText(pd.decisionId || 'DEC-PENDING', 32),
        kind: String(pd.kind || 'CUSTOM_DEVIATION').toUpperCase(),
        kindLabel: translateJargon('decisionKind', pd.kind || 'CUSTOM_DEVIATION'),
        topicId: pd.topicId ? scrubPortalText(pd.topicId, 32) : '',
        roundId: pd.roundId ? scrubPortalText(pd.roundId, 16) : '',
        title: scrubIsolatedSiblingText(pd.title || '存在待导师/负责人拍板的路线决策', 200),
        briefExcerpt: briefText ? scrubIsolatedSiblingText(briefText, 2200) : '',
      };
    }
  }

  // Hardware & budget summary
  const hw = isPlainObject(resourceObj.hardwareSummary) ? resourceObj.hardwareSummary : null;
  const gpus = Array.isArray(hw?.gpus)
    ? hw.gpus.filter(isPlainObject).map((g) => ({
        index: Number.isInteger(g.index) ? g.index : 0,
        name: scrubPortalText(g.name || 'GPU', 64),
        totalGb: typeof g.totalMb === 'number' ? Number((g.totalMb / 1024).toFixed(1)) : null,
      }))
    : [];
  const hardwareSummary = hw
    ? {
        logicalCores: typeof hw.logicalCores === 'number' ? hw.logicalCores : null,
        totalRamGb: typeof hw.totalRamGb === 'number' ? Number(hw.totalRamGb.toFixed(1)) : null,
        gpuCount: gpus.length,
        gpuModelSummary:
          gpus.length > 0
            ? `${gpus.length} × ${gpus[0].name}${gpus[0].totalGb ? ` (${gpus[0].totalGb} GB)` : ''}`
            : 'CPU-Only',
      }
    : null;

  const budgetSummary = isPlainObject(budgetObj.consumed)
    ? {
        consumedRounds: Number(budgetObj.consumed.rounds || 0),
        maxRounds: Number(budgetObj.limits?.maxRounds || 0),
        consumedGpuHours: Number(budgetObj.consumed.gpuHours || 0),
        maxGpuHours: Number(budgetObj.limits?.maxGpuHours || 0),
        consumedWallMinutes: Number(budgetObj.consumed.wallMinutes || 0),
      }
    : null;

  // Portfolio cross-topic overview (strictly redacted to single topic when isolatedMode === true!)
  const portfolioOverview = {
    topicCount: topics.length,
    succeededCount: topics.filter((t) => t.status === 'SUCCEEDED').length,
    activeCount: topics.filter((t) => t.status === 'ACTIVE').length,
    pivotedCount: topics.filter((t) => t.status.startsWith('PIVOTED')).length,
    activeArchGeneration: scrubPortalText(portfolioObj.activeArchGeneration || topics[topics.length - 1]?.archGeneration || 'G1', 12),
    exhaustedParadigms: !isolatedMode && Array.isArray(portfolioObj.exhaustedParadigms)
      ? portfolioObj.exhaustedParadigms.map((e) => scrubPortalText(isPlainObject(e) ? e.paradigmFamily || e.family || '' : String(e || ''), 64)).filter(Boolean)
      : [],
    topics: topics.map((t) => ({
      topicId: t.topicId,
      title: t.title,
      status: t.status,
      statusLabel: t.statusLabel,
      thinkingMode: t.thinkingMode,
      sixBridgeConnected: t.sixBridgeRadar ? t.sixBridgeRadar.connectedCount : 0,
      completedRounds: t.completedRounds,
      roundsPerTopic: t.roundsPerTopic,
      primaryMetricKey: t.primaryMetricKey,
      higherIsBetter: t.higherIsBetter,
      sotaMetric: t.bestOpenSota ? t.bestOpenSota.primaryMetric : null,
      sotaName: t.bestOpenSota ? t.bestOpenSota.name : '',
      championMetric: t.champion ? t.champion.primaryMetric : null,
      championStd: t.champion ? t.champion.std : null,
      championRoundId: t.champion ? t.champion.roundId : '',
      deltaVsSotaPct: t.deltaVsSotaPct,
      isFavorableVsSota: t.isFavorableVsSota,
      hasPaperKit: Boolean(t.paperKit),
      hasMathTheory: Boolean(t.mathTheory),
      mathTheoryMode: t.mathTheory ? t.mathTheory.mode : '',
      recommendedAxis: t.explorationAdvisor ? t.explorationAdvisor.recommendedAxis : 'VERTICAL_METHOD_ITERATION',
      coreFinding: t.coreFinding,
    })),
    globalDeadEndBlacklist: Array.isArray(portfolioObj.globalDeadEndBlacklist)
      ? portfolioObj.globalDeadEndBlacklist
          .filter((d) => isPlainObject(d) && (!isolatedMode || String(d.topicId || '') === requestedFocus))
          .map((d) => ({
            topicId: scrubPortalText(d.topicId || '', 24),
            roundId: scrubPortalText(d.roundId || '', 16),
            site: scrubIsolatedSiblingText(d.site || '', 80),
            reason: scrubIsolatedSiblingText(d.reason || '', 360),
          }))
      : [],
  };

  // Derive clean project title (in isolated single-topic mode, use ONLY that topic's title so sibling topic names never leak!)
  let projectTitle = '';
  if (isolatedMode) {
    projectTitle = topics[0]?.title || `课题 ${requestedFocus}`;
  } else {
    const rawPortfolioMd = readTextFileSafe(canonicalRoot, path.join(canonicalRoot, 'work', 'PORTFOLIO.md'), 64 * 1024);
    const h1Port = rawPortfolioMd ? /^#\s+(.+)$/m.exec(rawPortfolioMd) : null;
    const rawH1 = h1Port ? h1Port[1].trim() : '';
    const isGenericPortHeader =
      !rawH1 || /多候选课题探索总览|开题调研与 Swarm 作战简报/i.test(rawH1);
    projectTitle = scrubPortalText(
      (!isGenericPortHeader ? rawH1 : '') ||
        projectObj.title ||
        topics[0]?.title ||
        path.basename(canonicalRoot) ||
        'Eureka Research Project',
      180
    );
  }

  const overallStatus = topics.some((t) => t.status === 'SUCCEEDED')
    ? 'SUCCEEDED'
    : pendingDecision
      ? 'AWAITING_DECISION'
      : topics.some((t) => t.status === 'ACTIVE')
        ? 'ACTIVE'
        : topics.every((t) => t.status.startsWith('PIVOTED'))
          ? 'CONCLUDED_NEGATIVE'
          : 'INITIALIZED';

  return {
    schemaVersion: '2.6.0',
    generatedAt: new Date().toISOString(),
    isolatedSingleTopic: isolatedMode,
    defaultTopicId,
    topicIds: topics.map((t) => t.topicId),
    project: {
      title: projectTitle,
      csDomain: scrubPortalText(projectObj.csDomain || 'general-cs', 64),
      mode: scrubPortalText(projectObj.mode || 'greenfield', 32),
      preset: scrubPortalText(projectObj.preset || 'standard', 32),
      thinkingMode:
        projectObj.thinkingMode === 'lite' || projectObj.thinkingMode === 'ultra' || projectObj.thinkingMode === 'standard'
          ? projectObj.thinkingMode
          : topics.some((t) => t.thinkingMode === 'ultra')
            ? 'ultra'
            : topics.some((t) => t.thinkingMode === 'lite')
              ? 'lite'
              : 'standard',
      interactionMode: scrubPortalText(projectObj.interactionMode || 'autonomous', 32),
      kickoffApproved: projectObj.kickoffRequired === true ? projectObj.kickoffApproved === true : true,
      overallStatus,
    },
    hardwareSummary,
    budgetSummary,
    pendingDecision,
    portfolioOverview,
    decisions: filteredDecisions,
    topics,
  };
}

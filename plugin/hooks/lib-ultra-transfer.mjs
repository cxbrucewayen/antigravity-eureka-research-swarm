/**
 * Eureka Research Swarm v2.9.1 — `ultra` Reality-First Cross-Domain Hard-Mechanism Transfer & Micro-Probe Engine.
 * High-cohesion Layer-1 domain module (zero external npm dependencies, Node.js >= 20; imports ONLY node:* and ./lib-swarm-scope.mjs).
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS, atomicWriteJson, hasWindowsAdsStream, homeDir as resolveDefaultHomeDir,
  isPlainObject, isTrustedSystemSymlink, pluginSlug, resolveCanonicalProjectRoot, safeOwnGet, sanitizePlainManifest,
} from './lib-swarm-scope.mjs';

export const ULTRA_REALITY_FIRST_PRINCIPLE = 'THEORY_GUIDES_EMPIRICAL_DECIDES';

export const ULTRA_SEARCH_CAP_DEFAULTS = Object.freeze({
  maxQueriesPerCandidate: 3,
  maxPapersPerCandidate: 5,
  maxPolishRounds: 3,
  microProbeMaxSeconds: 300,
  microProbeMaxLines: 100,
  archProbeMaxSeconds: 600,
  archProbeMaxLines: 250,
});
export const VALID_ULTRA_PROBE_SCOPES = Object.freeze(new Set(['micro', 'architecture']));
const LEGACY_LOSS_PATCH_ONLY_RE =
  /(?:\b(?:only|merely|just)\s+(?:an?\s+)?(?:aux(?:iliary)?\s+)?(?:loss|regulariz(?:er|ation)|penalty)\s+(?:term|patch|addon)\b|仅作为旧框架附属\s*(?:loss|损失|正则)|只加附属\s*(?:loss|损失|正则))/i;

export const VALID_ULTRA_ENTRY_MODES = Object.freeze(new Set(['auto', 'user_seed']));
export const VALID_COLLISION_VERDICTS = Object.freeze(new Set(['green_ocean', 'second_order_breakthrough', 'saturated_reject']));
export const VALID_EMPIRICAL_VERDICTS = Object.freeze(new Set(['VALIDATED_BY_REALITY', 'FALSIFIED_BY_REALITY']));

const PSEUDO_BIONIC_METAPHOR_RE =
  /\b(?:gr[ae]y\s*wolf|wolf\s*pack\s*hunting|whale\s*(?:optimization|hunting|foraging)|bubble[- ]net\s*(?:hunting|foraging|attacking)|bat\s*(?:foraging|hunting|echolocation\s+metaphor)|water[- ]drop\s*(?:foraging|hunting|optimization)|intelligent\s+water\s+drops?|firefly\s+courtship|cuckoo\s+(?:brood|nest\s+hunting)|harris\s+hawks?|dung\s+beetle|pelican\s+hunting|chameleon\s+hunting|slime\s+mould\s+foraging|aquila\s+hunting)\b|(?:灰狼|头狼围猎|狼群捕食|鲸鱼(?:优化|捕食|气泡网)|气泡网捕食|蝙蝠(?:觅食|捕食)|(?:智能)?水滴(?:觅食|寻路|算法)|萤火虫求偶|布谷鸟寻巢|哈里斯鹰|蜣螂滚球|鹈鹕捕食|粘菌觅食)|(?:模仿|模拟).{0,10}(?:捕食|觅食|围猎|求偶|寻巢)/i;

const EXPLICIT_MATH_SYNTAX_RE =
  /(?:<=|>=|!=|==|->|↦|≤|≥|≈|≡|∈|∉|⊂|⊆|∑|∏|∫|∮|∂|∇|∆|Δ|⊗|⊕|\|\|[^|]+\|\||\\(?:frac|sum|prod|int|nabla|partial|inf|sup|min|max|mathcal|mathbb|norm|theta|lambda|psi|phi)\b|\b(?:exp|log|ln|det|tr|rank|argmin|argmax|sup|inf)\s*\(|\b[OΘΩ]\s*\([^)]+\)|\b[a-zA-Z0-9_)\]]+\s*(?:=|<|>)\s*[-+a-zA-Z0-9_(\\|]|\bd[a-zA-Z]\s*\/\s*d[t x s]\b|\^[{-]?[a-zA-Z0-9]+)/;

const FORMAL_THEOREM_CONCEPT_RE =
  /\b(?:theorem|lemma|corollary|proposition|inequality|equation|conservation\s+law|invariance|invariant|bound|variational|hamiltonian|lagrangian|lyapunov|fokker[- ]planck|navier[- ]stokes|helmholtz|eikonal|wasserstein|martingale|stopping\s+time|lundberg|cramer|galerkin|noether|renormalization|ergodic|banach|hilbert|sobolev|kolmogorov|ito|riccati|bellman|kkt|saddle[- ]point|spectral|fourier|laplace|green'?s\s+function|lippmann[- ]schwinger|bragg|ewald|patterson|kramers[- ]kronig|huygens|fresnel|gibbs|boltzmann|carnot|legendre|bregman|sinkhorn|hodge|stokes|gauss|cauchy|chebyshev|chernoff|hoeffding|azuma|pinsker|fano)\b|(?:定理|引理|推论|不等式|方程|守恒律|守恒量|不变量|对称性|形式界|上界|下界|误差界|收敛界|破产(?:概率)?界|变分|哈密顿|拉格朗日|李雅普诺夫|鞅|最优停时|算子|本征|谱分解|格林函数|相移|衍射积分|色散关系|反演|同调|对偶|勒让德|布雷格曼|最优传输)/i;

const UNSTRIPPED_CS_BUZZWORD_RE =
  /\b(?:pytorch|tensorflow|huggingface|langchain|llamaindex|deepspeed|megatron(?:-lm)?|vllm|flash-?attention|cudnn|cifar(?:-?\d+)?|imagenet(?:-?\d*k)?|mnist|gsm8k|swe-bench|swebench|humaneval|mmlu|qlora|lora|rlhf|resnet(?:-?\d+)?|bert-base|gpt-?4o?)\b/i;

const WIN_HOME_RE = new RegExp('[A-Za-z]:(?:\\\\\\\\|\\\\|/)(?:Users)(?:\\\\\\\\|\\\\|/)[A-Za-z0-9._-]+', 'gi');
const POSIX_HOME_RE = new RegExp('/(?:Users|home)/[A-Za-z0-9._-]+', 'gi');
const SECRET_TOKEN_PATTERNS = [
  /\bsk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_-]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9_]{16,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{16,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g,
  /\bglpat-[A-Za-z0-9_-]{16,}\b/g,
  /\bhf_[A-Za-z0-9]{16,}\b/g,
];

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sanitizeUltraText(rawText, maxLen = 360) {
  if (rawText === undefined || rawText === null) return '';
  let out = String(rawText);
  const homes = new Set([os.homedir(), resolveDefaultHomeDir()].filter(Boolean));
  const flags = process.platform === 'win32' ? 'gi' : 'g';
  for (const h of homes) {
    const cleanH = String(h).trim().replace(/[\\/]+$/, '');
    if (cleanH.length > 3) {
      out = out.replace(new RegExp(escapeRegExp(cleanH.replace(/\//g, '\\')), flags), '~');
      out = out.replace(new RegExp(escapeRegExp(cleanH.replace(/\\/g, '/')), flags), '~');
    }
  }
  out = out.replace(WIN_HOME_RE, '~').replace(POSIX_HOME_RE, '~');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/gi, 'Bearer [REDACTED]');
  for (const re of SECRET_TOKEN_PATTERNS) out = out.replace(re, '[REDACTED]');
  out = out.replace(/```+/g, '').replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
  return out.length <= maxLen ? out : `${out.slice(0, maxLen - 1).trimEnd()}…`;
}

function normalizeDeviationText(rawVal, maxLen = 360) {
  if (Array.isArray(rawVal)) {
    return sanitizeUltraText(rawVal.map((item) => sanitizeUltraText(item, 200)).filter(Boolean).join('；'), maxLen);
  }
  return sanitizeUltraText(rawVal, maxLen);
}

function resolveEffectiveCaps(caps) {
  const raw = isPlainObject(caps) ? caps : {};
  const pickPosInt = (key, defVal) => {
    const v = safeOwnGet(raw, key);
    if (v === undefined || v === null || v === '') return defVal;
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : defVal;
  };
  return {
    maxQueriesPerCandidate: pickPosInt('maxQueriesPerCandidate', ULTRA_SEARCH_CAP_DEFAULTS.maxQueriesPerCandidate),
    maxPapersPerCandidate: pickPosInt('maxPapersPerCandidate', ULTRA_SEARCH_CAP_DEFAULTS.maxPapersPerCandidate),
    maxPolishRounds: pickPosInt('maxPolishRounds', ULTRA_SEARCH_CAP_DEFAULTS.maxPolishRounds),
    microProbeMaxSeconds: pickPosInt('microProbeMaxSeconds', ULTRA_SEARCH_CAP_DEFAULTS.microProbeMaxSeconds),
    microProbeMaxLines: pickPosInt('microProbeMaxLines', ULTRA_SEARCH_CAP_DEFAULTS.microProbeMaxLines),
    archProbeMaxSeconds: pickPosInt('archProbeMaxSeconds', ULTRA_SEARCH_CAP_DEFAULTS.archProbeMaxSeconds),
    archProbeMaxLines: pickPosInt('archProbeMaxLines', ULTRA_SEARCH_CAP_DEFAULTS.archProbeMaxLines),
  };
}

function verifySymlinkFreeTarget(cwd, relSegments, slug) {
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

function normalizeOptionalTopicId(topicId) {
  if (topicId === null || topicId === undefined || String(topicId).trim() === '') return null;
  const clean = String(topicId).trim();
  if (!/^T\d+$/.test(clean)) {
    throw makeError('INVALID_TOPIC_ID', `Invalid topicId "${topicId}" (expected /^T\\d+$/, e.g. "T1").`);
  }
  return clean;
}

function toSafeTopicFamilySlug(raw, fallback = 'cross-domain-transfer') {
  return (
    sanitizeUltraText(raw || fallback, 48)
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || fallback
  );
}

function formatUltraSalvageBox(discarded = []) {
  const entries = [];
  for (const item of Array.isArray(discarded) ? discarded : []) {
    if (typeof item === 'string' && item.trim() && !FORBIDDEN_OBJECT_KEYS.has(item.trim())) {
      entries.push({ title: sanitizeUltraText(item, 72), reason: '受限于当前阶段算力或前提约束暂缓' });
    } else if (isPlainObject(item)) {
      const title = sanitizeUltraText(
        safeOwnGet(item, 'title') || safeOwnGet(item, 'candidateId') || safeOwnGet(item, 'id') || safeOwnGet(item, 'sourceDomain') || safeOwnGet(item, 'idea'),
        72
      );
      const reason = sanitizeUltraText(safeOwnGet(item, 'reason') || safeOwnGet(item, 'why') || '文献撞车或微探针代价偏高暂缓', 96);
      if (title) entries.push({ title, reason });
    }
  }

  const header = '### 废案打捞箱（本次筛掉的激进脑洞与原因）';
  const footer = '> 如看好以上被筛跨界想法，可随时一句话指定捞回做二阶改造或 5 分钟微探针实测。';
  if (entries.length === 0) {
    return [header, '- 本轮暂无被筛掉的激进跨界废案（全部有效候选均已列入幸存路线）。', footer].join('\n');
  }
  if (entries.length <= 3) {
    return [header, ...entries.map((e) => `- **${e.title}**：${e.reason}`), footer].join('\n');
  }
  const topTwo = entries.slice(0, 2).map((e) => `- **${e.title}**：${e.reason}`);
  const restNames = entries.slice(2, 5).map((e) => e.title).join(' / ');
  return [header, ...topTwo, `- **其余 ${entries.length - 2} 项暂缓脑洞（${restNames}）**：${entries[2].reason}`, footer].join('\n');
}

export function validateHardMechanismSource(candidate = {}) {
  if (!isPlainObject(candidate)) {
    throw makeError('MISSING_HARD_THEOREM_OR_EQUATION', 'Ultra candidate must be a plain JSON object.');
  }
  const sourceDomain = sanitizeUltraText(safeOwnGet(candidate, 'sourceDomain') || 'pure-and-applied-mathematics', 140);
  const rawTheorem = safeOwnGet(candidate, 'sourceTheoremOrEquation');
  const cleanTheorem = sanitizeUltraText(rawTheorem, 420);
  const titleText = sanitizeUltraText(safeOwnGet(candidate, 'title') || '', 180);
  const combText = sanitizeUltraText(safeOwnGet(candidate, 'combinationDesign') || '', 320);

  const hasExplicitEquation = EXPLICIT_MATH_SYNTAX_RE.test(String(rawTheorem ?? ''));
  const hasFormalConcept = FORMAL_THEOREM_CONCEPT_RE.test(String(rawTheorem ?? ''));
  const combinedNarrative = `${sourceDomain} ${titleText} ${cleanTheorem} ${combText}`;

  if (PSEUDO_BIONIC_METAPHOR_RE.test(combinedNarrative) && !hasExplicitEquation) {
    throw makeError(
      'PSEUDO_BIONIC_METAPHOR_REJECTED',
      'Superficial equation-free animal/nature foraging metaphors (e.g. grey wolf / whale / bat / water-drop hunting analogies without formal equations or bounds) are strictly rejected in ultra mode.'
    );
  }
  if (!cleanTheorem || cleanTheorem.length < 4 || (!hasExplicitEquation && !hasFormalConcept)) {
    throw makeError(
      'MISSING_HARD_THEOREM_OR_EQUATION',
      'Ultra mode welcomes ALL human disciplines without any whitelist, but requires an explicit theorem, equation, conservation law, invariance, or formal bound in "sourceTheoremOrEquation".'
    );
  }
  return { ok: true, sourceDomain, sourceTheoremOrEquation: cleanTheorem, hasExplicitEquation };
}

export function validateFreeCombinationThreeQuestions(candidate = {}) {
  if (!isPlainObject(candidate)) {
    throw makeError('ULTRA_MAPPING_PREMISE_UNANSWERED', 'Ultra candidate must be a plain JSON object.');
  }
  const nested = isPlainObject(safeOwnGet(candidate, 'threeQuestions'))
    ? candidate.threeQuestions
    : isPlainObject(safeOwnGet(candidate, 'outcomeAnswers'))
      ? candidate.outcomeAnswers
      : {};

  const combinationDesign = sanitizeUltraText(safeOwnGet(candidate, 'combinationDesign') || '', 420);
  const mappingAndPremises = sanitizeUltraText(
    safeOwnGet(candidate, 'mappingAndPremises') ?? safeOwnGet(nested, 'mappingAndPremises'),
    420
  );
  if (!mappingAndPremises) {
    throw makeError(
      'ULTRA_MAPPING_PREMISE_UNANSWERED',
      'Free combination check #1 unanswered ("mappingAndPremises"): explain exact variable correspondence and relaxed premise safeguards.'
    );
  }
  const computabilityAndComplexity = sanitizeUltraText(
    safeOwnGet(candidate, 'computabilityAndComplexity') ?? safeOwnGet(nested, 'computabilityAndComplexity'),
    420
  );
  if (!computabilityAndComplexity) {
    throw makeError(
      'ULTRA_COMPUTABILITY_UNANSWERED',
      'Free combination check #2 unanswered ("computabilityAndComplexity"): state time/space complexity and approximation/precomputation strategy.'
    );
  }
  const bottleneckAttack = sanitizeUltraText(
    safeOwnGet(candidate, 'bottleneckAttack') ?? safeOwnGet(nested, 'bottleneckAttack'),
    420
  );
  if (!bottleneckAttack) {
    throw makeError(
      'ULTRA_BOTTLENECK_LINK_UNANSWERED',
      'Free combination check #3 unanswered ("bottleneckAttack"): explain why this synthesized mechanism directly eliminates the baseline bottleneck.'
    );
  }
  return { ok: true, combinationDesign, mappingAndPremises, computabilityAndComplexity, bottleneckAttack };
}

export function validateCappedPriorArtAudit(audit = {}, caps = ULTRA_SEARCH_CAP_DEFAULTS) {
  if (!isPlainObject(audit)) {
    throw makeError('INVALID_PRIOR_ART_AUDIT', 'Prior-art audit must be a plain JSON object.');
  }
  const effCaps = resolveEffectiveCaps(caps);
  const rawQueries = safeOwnGet(audit, 'queries');
  if (!Array.isArray(rawQueries)) {
    throw makeError('MISSING_PRIOR_ART_QUERIES', 'Prior-art audit requires a non-empty "queries" array.');
  }
  if (rawQueries.length > effCaps.maxQueriesPerCandidate) {
    throw makeError(
      'ULTRA_SEARCH_CAP_EXCEEDED',
      `Agent semantic search cap exceeded: ${rawQueries.length} queries > max ${effCaps.maxQueriesPerCandidate} targeted queries per candidate.`
    );
  }
  const queries = rawQueries
    .map((q) => sanitizeUltraText(q, 180))
    .filter((q) => q.length > 0 && !FORBIDDEN_OBJECT_KEYS.has(q));
  if (queries.length < 1) {
    throw makeError('MISSING_PRIOR_ART_QUERIES', 'Prior-art audit requires at least 1 non-empty semantic query.');
  }

  const rawPapers = safeOwnGet(audit, 'closestPapers') ?? [];
  if (!Array.isArray(rawPapers)) {
    throw makeError('INVALID_PRIOR_ART_AUDIT', '"closestPapers" must be an array when provided.');
  }
  if (rawPapers.length > effCaps.maxPapersPerCandidate) {
    throw makeError(
      'ULTRA_PAPER_READ_CAP_EXCEEDED',
      `Deep paper inspection cap exceeded: ${rawPapers.length} papers > max ${effCaps.maxPapersPerCandidate} closest papers per candidate.`
    );
  }
  const closestPapers = rawPapers
    .map((p) => (typeof p === 'string' ? sanitizeUltraText(p, 220) : isPlainObject(p) ? sanitizePlainManifest(p) : null))
    .filter(Boolean);

  const collisionVerdict = String(safeOwnGet(audit, 'collisionVerdict') ?? '').trim().toLowerCase();
  if (!VALID_COLLISION_VERDICTS.has(collisionVerdict)) {
    throw makeError(
      'INVALID_COLLISION_VERDICT',
      `Invalid collisionVerdict "${safeOwnGet(audit, 'collisionVerdict')}" (expected "green_ocean", "second_order_breakthrough", or "saturated_reject").`
    );
  }
  const priorLimitationBroken = sanitizeUltraText(safeOwnGet(audit, 'priorLimitationBroken') || '', 360);
  if (collisionVerdict === 'second_order_breakthrough' && !priorLimitationBroken) {
    throw makeError(
      'MISSING_PRIOR_LIMITATION_BROKEN',
      'collisionVerdict="second_order_breakthrough" requires a non-empty "priorLimitationBroken" stating which prior assumption or scaling bottleneck is overcome.'
    );
  }

  return {
    ok: true,
    queries,
    queryCount: queries.length,
    closestPapers,
    paperCount: closestPapers.length,
    collisionVerdict,
    priorLimitationBroken,
  };
}

export function recordUltraTransferSessionCore({
  cwd = process.cwd(),
  topicId = null,
  entryMode = 'auto',
  userSeed = '',
  structuralProblem,
  tracks = [],
  candidates = [],
  polishRounds = 1,
  discarded = [],
  caps = ULTRA_SEARCH_CAP_DEFAULTS,
} = {}) {
  const effCaps = resolveEffectiveCaps(caps);
  const cleanTopicId = normalizeOptionalTopicId(topicId);
  const normEntryMode = String(entryMode ?? 'auto').trim().toLowerCase();
  if (!VALID_ULTRA_ENTRY_MODES.has(normEntryMode)) {
    throw makeError('INVALID_ULTRA_ENTRY_MODE', `Invalid ultra entryMode "${entryMode}" (expected "auto" or "user_seed").`);
  }
  const cleanUserSeed = sanitizeUltraText(userSeed, 320);
  if (normEntryMode === 'user_seed' && !cleanUserSeed) {
    throw makeError('MISSING_ULTRA_USER_SEED', 'entryMode="user_seed" requires a non-empty "userSeed" describing the user intuition.');
  }

  const cleanProblem = sanitizeUltraText(structuralProblem, 460);
  if (!cleanProblem) {
    throw makeError('MISSING_STRUCTURAL_PROBLEM', 'Ultra transfer requires a non-empty de-jargonized "structuralProblem" statement.');
  }
  const buzzMatch = UNSTRIPPED_CS_BUZZWORD_RE.exec(cleanProblem);
  if (buzzMatch) {
    throw makeError(
      'STRUCTURAL_PROBLEM_CONTAINS_CS_JARGON',
      `De-jargon abstraction required: strip CS framework/dataset buzzword "${buzzMatch[0]}" from "structuralProblem" and state bare structural contradiction.`
    );
  }

  const numPolish = Number(polishRounds);
  if (!Number.isInteger(numPolish) || numPolish < 1) {
    throw makeError('INVALID_POLISH_ROUNDS', `"polishRounds" must be a positive integer >= 1 (got "${polishRounds}").`);
  }
  if (numPolish > effCaps.maxPolishRounds) {
    throw makeError('ULTRA_POLISH_ROUNDS_EXCEEDED', `Constructive polishing rounds (${numPolish}) exceed cap ${effCaps.maxPolishRounds}.`);
  }

  const rawCandidates = Array.isArray(candidates) ? candidates.filter(isPlainObject) : [];
  if (rawCandidates.length === 0) {
    throw makeError('NO_SURVIVING_ULTRA_CANDIDATES', 'Ultra transfer session requires at least 1 candidate proposal.');
  }

  const normalizedTracks = [];
  for (const t of Array.isArray(tracks) ? tracks : []) {
    const tName =
      typeof t === 'string'
        ? t.trim().toLowerCase()
        : isPlainObject(t)
          ? String(safeOwnGet(t, 'trackId') || safeOwnGet(t, 'id') || safeOwnGet(t, 'name') || '').trim().toLowerCase()
          : '';
    if (tName && !FORBIDDEN_OBJECT_KEYS.has(tName) && !normalizedTracks.includes(tName)) normalizedTracks.push(tName);
  }

  const candidateTracks = new Set();
  for (const c of rawCandidates) {
    const ct = String(safeOwnGet(c, 'track') || '').trim().toLowerCase();
    if (ct && !FORBIDDEN_OBJECT_KEYS.has(ct)) candidateTracks.add(ct);
  }

  const effectiveDistinctTracks = normalizedTracks.length > 0 ? new Set(normalizedTracks) : candidateTracks;
  const allCandidatesSingleTrack =
    rawCandidates.length >= 2 &&
    candidateTracks.size === 1 &&
    rawCandidates.every((c) => Boolean(String(safeOwnGet(c, 'track') || '').trim()));

  if (rawCandidates.length >= 2 && (effectiveDistinctTracks.size < 2 || allCandidatesSingleTrack)) {
    throw makeError(
      'ULTRA_SINGLE_TRACK_COLLAPSE',
      'Back-to-back ideation requires >= 2 distinct tracks (e.g. "math_foundation" + "cross_science" + optional "user_seed") when evaluating >= 2 candidates.'
    );
  }

  const mergedDiscarded = (Array.isArray(discarded) ? discarded : [])
    .map((d) => (isPlainObject(d) ? sanitizePlainManifest(d) : typeof d === 'string' ? d.trim() : null))
    .filter(Boolean);

  const survivingCandidates = [];
  const usedIds = new Set();

  for (let i = 0; i < rawCandidates.length; i++) {
    const c = sanitizePlainManifest(rawCandidates[i]);
    let candId = String(safeOwnGet(c, 'candidateId') || safeOwnGet(c, 'id') || `U${i + 1}`).trim();
    if (!candId || FORBIDDEN_OBJECT_KEYS.has(candId) || usedIds.has(candId)) candId = `U${i + 1}`;
    usedIds.add(candId);

    const validAudit = validateCappedPriorArtAudit(safeOwnGet(c, 'priorArtAudit') ?? safeOwnGet(c, 'audit') ?? {}, effCaps);
    if (validAudit.collisionVerdict === 'saturated_reject') {
      mergedDiscarded.push({
        candidateId: candId,
        title: sanitizeUltraText(safeOwnGet(c, 'title') || safeOwnGet(c, 'sourceDomain') || candId, 90),
        collisionVerdict: 'saturated_reject',
        reason: sanitizeUltraText(safeOwnGet(c, 'rejectReason') || '限额语义查重检出底层公式已被既有文献充分覆盖（saturated_reject）', 140),
      });
      continue;
    }

    const hardSource = validateHardMechanismSource(c);
    const freeComb = validateFreeCombinationThreeQuestions(c);
    const assumptionDeviations = normalizeDeviationText(safeOwnGet(c, 'assumptionDeviations') ?? safeOwnGet(c, 'theoryDeviationNote') ?? '', 360);
    const empiricalTakeaway = sanitizeUltraText(safeOwnGet(c, 'empiricalTakeaway') || '', 360);
    const rawProbe = isPlainObject(safeOwnGet(c, 'microProbe')) ? sanitizePlainManifest(c.microProbe) : null;
    const existingProbe = rawProbe && typeof rawProbe.passed === 'boolean'
      ? {
          ...rawProbe,
          empiricalVerdict: rawProbe.passed ? 'VALIDATED_BY_REALITY' : 'FALSIFIED_BY_REALITY',
          theoryDeviationNote: normalizeDeviationText(rawProbe.theoryDeviationNote ?? assumptionDeviations, 360),
          empiricalOverridesTheory:
            rawProbe.empiricalOverridesTheory !== undefined
              ? Boolean(rawProbe.empiricalOverridesTheory)
              : Boolean(rawProbe.theoryDeviationNote || assumptionDeviations) || !rawProbe.passed,
        }
      : rawProbe;

    survivingCandidates.push({
      candidateId: candId,
      title: sanitizeUltraText(safeOwnGet(c, 'title') || `${hardSource.sourceDomain} 跨界路线 ${candId}`, 140),
      track: String(safeOwnGet(c, 'track') || normalizedTracks[i % Math.max(1, normalizedTracks.length)] || 'math_foundation').trim(),
      targetDomain: sanitizeUltraText(safeOwnGet(c, 'targetDomain') || 'ai-ml', 48),
      topicFamily: sanitizeUltraText(safeOwnGet(c, 'topicFamily') || cleanTopicId || 'ultra-transfer', 48),
      sourceDomain: hardSource.sourceDomain,
      sourceTheoremOrEquation: hardSource.sourceTheoremOrEquation,
      combinationDesign: freeComb.combinationDesign,
      mappingAndPremises: freeComb.mappingAndPremises,
      computabilityAndComplexity: freeComb.computabilityAndComplexity,
      bottleneckAttack: freeComb.bottleneckAttack,
      assumptionDeviations,
      empiricalTakeaway,
      priorArtAudit: {
        queries: validAudit.queries,
        closestPapers: validAudit.closestPapers,
        collisionVerdict: validAudit.collisionVerdict,
        priorLimitationBroken: validAudit.priorLimitationBroken,
      },
      microProbe: existingProbe,
    });
  }

  if (survivingCandidates.length === 0) {
    throw makeError('NO_SURVIVING_ULTRA_CANDIDATES', 'All ultra candidates were rejected as saturated prior-art collisions.');
  }

  const slug = pluginSlug();
  const relSegments = cleanTopicId
    ? [`.${slug}`, 'memory', 'topics', cleanTopicId, 'ultra-transfer.json']
    : [`.${slug}`, 'memory', 'ultra-kickoff.json'];
  const { recordPath, recordRelPath } = verifySymlinkFreeTarget(cwd, relSegments, slug);

  const salvageBoxMarkdown = formatUltraSalvageBox(mergedDiscarded);
  const decisionCardMarkdown = [
    `## Ultra 跨学科源头创新决策卡${cleanTopicId ? `（课题 ${cleanTopicId}）` : '（开题寻宝）'}`,
    `- **脱壳结构矛盾**：${cleanProblem} ｜ **裁决铁律**：理论引路，实测为王（\`${ULTRA_REALITY_FIRST_PRINCIPLE}\`）`,
    `- **启动入口**：${normEntryMode === 'user_seed' ? `顺着用户灵感深推（${cleanUserSeed}）` : '全自动跨学科寻宝'} ｜ **研讨打磨轮次**：${numPolish}/${effCaps.maxPolishRounds}`,
    ...survivingCandidates.map((sc) => {
      const verdictZh =
        sc.priorArtAudit.collisionVerdict === 'green_ocean'
          ? '绿海无人区'
          : `二阶破局（打破前人局限：${sc.priorArtAudit.priorLimitationBroken}）`;
      const probeZh = sc.microProbe
        ? sc.microProbe.passed
          ? `实测通过（${sc.microProbe.signalSummary || '信号正向'}）`
          : `实测证伪（${sc.microProbe.signalSummary || '待转向'}）`
        : '待跑 5 分钟百行微探针';
      const devLine = sc.assumptionDeviations ? ` ｜ 理论与现实偏差：${sc.assumptionDeviations}` : '';
      return `- **[${sc.candidateId}] ${sc.title}**（源领域：${sc.sourceDomain}；硬定理/方程：\`${sc.sourceTheoremOrEquation}\`）\n  - 自由结合与可计算性：${sc.computabilityAndComplexity} ｜ 直击病根：${sc.bottleneckAttack}${devLine}\n  - 查重结论（${sc.priorArtAudit.queries.length} 次精搜 / ${sc.priorArtAudit.closestPapers.length} 篇深读）：${verdictZh} ｜ 验真状态：${probeZh}`;
    }),
    salvageBoxMarkdown,
  ].join('\n');

  atomicWriteJson(recordPath, {
    schemaVersion: '2.9.0',
    realityFirstPrinciple: ULTRA_REALITY_FIRST_PRINCIPLE,
    topicId: cleanTopicId,
    entryMode: normEntryMode,
    userSeed: cleanUserSeed,
    structuralProblem: cleanProblem,
    tracks: [...effectiveDistinctTracks],
    polishRounds: numPolish,
    caps: effCaps,
    survivingCandidates,
    discarded: mergedDiscarded,
    salvageBoxMarkdown,
    decisionCardMarkdown,
    recordedAt: new Date().toISOString(),
  });

  return { ok: true, realityFirstPrinciple: ULTRA_REALITY_FIRST_PRINCIPLE, recordPath, recordRelPath, survivingCandidates, decisionCardMarkdown, salvageBoxMarkdown };
}

export function recordUltraMicroProbeCore({
  cwd = process.cwd(), topicId = null, candidateId, scriptRelPath = '', durationSec = 0, lineCount = 0,
  passed = false, signalSummary = '', theoryDeviationNote = '', assumptionDeviations = '', empiricalTakeaway = '',
  empiricalOverridesTheory, probeScope = 'micro', hostDependency = '', caps = ULTRA_SEARCH_CAP_DEFAULTS,
} = {}) {
  const effCaps = resolveEffectiveCaps(caps);
  const normScope = String(probeScope ?? 'micro').trim().toLowerCase() || 'micro';
  if (!VALID_ULTRA_PROBE_SCOPES.has(normScope)) {
    throw makeError('INVALID_ULTRA_PROBE_SCOPE', `Invalid probeScope "${probeScope}" (expected "micro" or "architecture").`);
  }
  if (normScope === 'architecture' && (String(hostDependency || '').trim().toLowerCase() === 'legacy_framework_loss_patch' || LEGACY_LOSS_PATCH_ONLY_RE.test(String(signalSummary ?? '')))) {
    throw makeError('ULTRA_PARADIGM_ESCAPE_REQUIRES_STANDALONE_ARCH', 'Architecture-scope ultra probe cannot degrade into an auxiliary loss/regularizer patch attached to an exhausted host framework.');
  }
  const maxAllowedSec = normScope === 'architecture' ? effCaps.archProbeMaxSeconds : effCaps.microProbeMaxSeconds;
  const maxAllowedLines = normScope === 'architecture' ? effCaps.archProbeMaxLines : effCaps.microProbeMaxLines;
  const cleanTopicId = normalizeOptionalTopicId(topicId);
  const cleanCandidateId = String(candidateId ?? '').trim();
  if (!cleanCandidateId || FORBIDDEN_OBJECT_KEYS.has(cleanCandidateId)) {
    throw makeError('MISSING_CANDIDATE_ID', 'Micro-probe recording requires a valid non-empty "candidateId".');
  }

  const numDuration = Number(durationSec);
  if (!Number.isFinite(numDuration) || numDuration < 0) {
    throw makeError('INVALID_MICRO_PROBE_METRICS', `"durationSec" must be a non-negative number (got "${durationSec}").`);
  }
  if (numDuration > maxAllowedSec) {
    throw makeError('ULTRA_MICRO_PROBE_TIMEOUT_EXCEEDED', `Micro-probe duration (${numDuration}s) exceeds ${maxAllowedSec}s ceiling.`);
  }

  const numLines = Number(lineCount);
  if (!Number.isFinite(numLines) || numLines < 0) {
    throw makeError('INVALID_MICRO_PROBE_METRICS', `"lineCount" must be a non-negative number (got "${lineCount}").`);
  }
  if (numLines > maxAllowedLines) {
    throw makeError('ULTRA_MICRO_PROBE_BLOAT_EXCEEDED', `Micro-probe script lineCount (${numLines}) exceeds ${maxAllowedLines}-line ceiling.`);
  }

  const cleanSignal = sanitizeUltraText(signalSummary, 360);
  if (!cleanSignal) {
    throw makeError('MISSING_MICRO_PROBE_SIGNAL', 'Micro-probe recording requires a non-empty "signalSummary".');
  }

  let cleanScriptRel = '';
  if (scriptRelPath !== undefined && scriptRelPath !== null && String(scriptRelPath).trim() !== '') {
    const rawRel = String(scriptRelPath).trim().replace(/\\/g, '/');
    if (
      rawRel.includes('\0') ||
      hasWindowsAdsStream(rawRel) ||
      path.isAbsolute(rawRel) ||
      /^[a-zA-Z]:/.test(rawRel) ||
      rawRel.split('/').some((seg) => seg === '..' || FORBIDDEN_OBJECT_KEYS.has(seg))
    ) {
      throw makeError('INVALID_MICRO_PROBE_SCRIPT_PATH', `Unsafe micro-probe scriptRelPath "${scriptRelPath}".`);
    }
    cleanScriptRel = rawRel;
  }

  const slug = pluginSlug();
  const relSegments = cleanTopicId
    ? [`.${slug}`, 'memory', 'topics', cleanTopicId, 'ultra-transfer.json']
    : [`.${slug}`, 'memory', 'ultra-kickoff.json'];
  const { canonicalRoot, recordPath, recordRelPath } = verifySymlinkFreeTarget(cwd, relSegments, slug);

  if (cleanScriptRel) {
    const scriptAbs = path.join(canonicalRoot, cleanScriptRel);
    try {
      if (fs.lstatSync(scriptAbs).isSymbolicLink()) {
        throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Micro-probe script "${scriptAbs}" cannot be a symbolic link.`);
      }
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
  }

  if (!fs.existsSync(recordPath)) {
    throw makeError('ULTRA_SESSION_NOT_FOUND', `Ultra transfer session file not found at "${recordRelPath}".`);
  }

  let stored;
  try {
    stored = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  } catch (err) {
    throw makeError('CORRUPT_ULTRA_SESSION_JSON', `Corrupt JSON in "${recordRelPath}": ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isPlainObject(stored) || !Array.isArray(stored.survivingCandidates)) {
    throw makeError('CORRUPT_ULTRA_SESSION_JSON', `Invalid session schema in "${recordRelPath}".`);
  }

  const session = sanitizePlainManifest(stored);
  const targetIdx = session.survivingCandidates.findIndex((c) => isPlainObject(c) && String(c.candidateId || '') === cleanCandidateId);
  if (targetIdx < 0) {
    throw makeError('UNKNOWN_ULTRA_CANDIDATE', `Candidate "${cleanCandidateId}" was not found in "${recordRelPath}".`);
  }

  const nowIso = new Date().toISOString();
  const boolPassed = Boolean(passed);
  const targetCand = session.survivingCandidates[targetIdx];
  const cleanDeviation = normalizeDeviationText(
    theoryDeviationNote || assumptionDeviations || safeOwnGet(targetCand, 'assumptionDeviations') || '',
    360
  );
  const cleanTakeaway = sanitizeUltraText(empiricalTakeaway || safeOwnGet(targetCand, 'empiricalTakeaway') || '', 360);
  const empiricalVerdict = boolPassed ? 'VALIDATED_BY_REALITY' : 'FALSIFIED_BY_REALITY';
  const resolvedOverrides =
    empiricalOverridesTheory !== undefined ? Boolean(empiricalOverridesTheory) : Boolean(cleanDeviation) || !boolPassed;

  if (cleanDeviation && !targetCand.assumptionDeviations) targetCand.assumptionDeviations = cleanDeviation;
  if (cleanTakeaway) targetCand.empiricalTakeaway = cleanTakeaway;
  targetCand.microProbe = {
    verified: boolPassed, passed: boolPassed, probeScope: normScope, empiricalVerdict, theoryDeviationNote: cleanDeviation,
    empiricalTakeaway: cleanTakeaway, empiricalOverridesTheory: resolvedOverrides,
    realityFirstPrinciple: ULTRA_REALITY_FIRST_PRINCIPLE, scriptRelPath: cleanScriptRel,
    durationSec: numDuration, lineCount: Math.floor(numLines), signalSummary: cleanSignal, recordedAt: nowIso,
  };
  session.updatedAt = nowIso;
  atomicWriteJson(recordPath, session);

  return {
    ok: true, candidateId: cleanCandidateId, probeScope: normScope, microProbeVerified: boolPassed, empiricalVerdict,
    theoryDeviationNote: cleanDeviation, empiricalTakeaway: cleanTakeaway,
    empiricalOverridesTheory: resolvedOverrides, realityFirstPrinciple: ULTRA_REALITY_FIRST_PRINCIPLE,
    recordPath, recordRelPath,
  };
}

export function distillUltraWisdomCards(ultraSession = {}, { topicId = '', nowIso = new Date().toISOString() } = {}) {
  if (!isPlainObject(ultraSession)) return [];
  const cleanNow = sanitizeUltraText(nowIso, 40) || new Date().toISOString();
  const resolvedTopicId = sanitizeUltraText(topicId || safeOwnGet(ultraSession, 'topicId') || '', 24);
  const structuralProblem = sanitizeUltraText(safeOwnGet(ultraSession, 'structuralProblem') || '结构化资源与精度约束矛盾', 180);

  const cards = [];
  const rawSurvivors = Array.isArray(safeOwnGet(ultraSession, 'survivingCandidates'))
    ? ultraSession.survivingCandidates
    : Array.isArray(safeOwnGet(ultraSession, 'candidates')) ? ultraSession.candidates : [];

  for (const rawCand of rawSurvivors) {
    if (!isPlainObject(rawCand)) continue;
    const probe = isPlainObject(safeOwnGet(rawCand, 'microProbe')) ? rawCand.microProbe : null;
    const explicitlyVerified = safeOwnGet(rawCand, 'verified') === true || (probe && probe.passed === true);
    const explicitlyFalsified = safeOwnGet(rawCand, 'falsified') === true || (probe && probe.passed === false);
    if (!explicitlyVerified && !explicitlyFalsified) continue;

    const candId = sanitizeUltraText(safeOwnGet(rawCand, 'candidateId') || safeOwnGet(rawCand, 'id') || 'U1', 32);
    const sourceDomain = sanitizeUltraText(safeOwnGet(rawCand, 'sourceDomain') || 'mathematics', 90);
    const theorem = sanitizeUltraText(safeOwnGet(rawCand, 'sourceTheoremOrEquation') || '形式方程约束', 160);
    const mapping = sanitizeUltraText(safeOwnGet(rawCand, 'mappingAndPremises') || '满足源定理松弛映射前提', 180);
    const computability = sanitizeUltraText(safeOwnGet(rawCand, 'computabilityAndComplexity') || '复杂度可控', 160);
    const bottleneck = sanitizeUltraText(safeOwnGet(rawCand, 'bottleneckAttack') || '消除基线关键瓶颈', 160);
    const signal = sanitizeUltraText(probe?.signalSummary || safeOwnGet(rawCand, 'falsificationReason') || '', 160);
    const deviation = normalizeDeviationText(
      probe?.theoryDeviationNote || safeOwnGet(rawCand, 'assumptionDeviations') || safeOwnGet(rawCand, 'theoryDeviationNote') || '',
      180
    );
    const takeaway = sanitizeUltraText(probe?.empiricalTakeaway || safeOwnGet(rawCand, 'empiricalTakeaway') || '', 140);
    const empiricalVerdict = explicitlyVerified ? 'VALIDATED_BY_REALITY' : 'FALSIFIED_BY_REALITY';
    const domain = sanitizeUltraText(safeOwnGet(rawCand, 'targetDomain') || 'ai-ml', 32) || 'ai-ml';
    const topicFamily = toSafeTopicFamilySlug(safeOwnGet(rawCand, 'topicFamily') || resolvedTopicId);
    const baseCard = {
      op: 'ADD', layer: 'knowledge-base', domain, topicFamily, topicId: resolvedTopicId || null,
      candidateId: candId, sourceDomain, sourceTheoremOrEquation: theorem, empiricalVerdict,
      assumptionDeviations: deviation, theoryDeviationNote: deviation, empiricalTakeaway: takeaway,
      realityFirstPrinciple: ULTRA_REALITY_FIRST_PRINCIPLE, createdAt: cleanNow, updatedAt: cleanNow,
    };

    cards.push(
      explicitlyVerified
        ? {
            ...baseCard,
            kind: 'verified_mechanism',
            category: 'verified-insights',
            failureCategory: null,
            title: sanitizeUltraText(`[跨界同构·${sourceDomain}] ${safeOwnGet(rawCand, 'title') || theorem}`, 110),
            summary: sanitizeUltraText(
              `借「${sourceDomain}」硬机制（${theorem}）破解「${structuralProblem}」：${bottleneck}（可计算性：${computability}${signal ? `；实测：${signal}` : ''}${deviation ? `；理论与现实偏差仍奏效：${deviation}` : ''}${takeaway ? `；经验：${takeaway}` : ''}）。`,
              280
            ),
            relationalSignature: sanitizeUltraText(`结构矛盾(${structuralProblem}) -> 跨界同构(${sourceDomain}: ${theorem}) -> 破局(${bottleneck})`, 180),
            validWhen: sanitizeUltraText(deviation ? `${mapping}（实测容忍偏差：${deviation}）` : mapping, 180),
            invalidWhen: sanitizeUltraText(safeOwnGet(rawCand, 'invalidWhen') || `违反「${mapping}」或开销超出「${computability}」边界时失效`, 180),
          }
        : {
            ...baseCard,
            kind: 'falsified_pitfall',
            category: 'pitfalls-and-dead-ends',
            failureCategory: 'THEORETICAL_DEAD_END',
            title: sanitizeUltraText(`[跨界避坑·${sourceDomain}] ${safeOwnGet(rawCand, 'title') || theorem}`, 110),
            summary: sanitizeUltraText(
              `尝试从「${sourceDomain}」迁移「${theorem}」求解「${structuralProblem}」被微探针/实测证伪：${signal || '数值发散或前提假设在目标分布下失配'}${deviation ? `（理论与现实偏差根因：${deviation}）` : ''}${takeaway ? `；启示：${takeaway}` : ''}。`,
              280
            ),
            relationalSignature: sanitizeUltraText(`结构矛盾(${structuralProblem}) -x-> 失配机制(${sourceDomain}: ${theorem})`, 180),
            validWhen: sanitizeUltraText(`仅在严格满足原领域理想假设（${mapping}）的玩具退化情形下成立`, 180),
            invalidWhen: sanitizeUltraText(deviation ? `${signal || '实测负迁移'}（偏差：${deviation}）` : signal || `目标场景不满足「${mapping}」导致发散或负迁移`, 180),
          }
    );
  }

  const rawDiscarded = Array.isArray(safeOwnGet(ultraSession, 'discarded')) ? ultraSession.discarded : [];
  for (let i = 0; i < rawDiscarded.length; i++) {
    const d = rawDiscarded[i];
    if (!isPlainObject(d)) continue;
    if (String(safeOwnGet(d, 'collisionVerdict') || '').toLowerCase() === 'saturated_reject') continue;
    if (safeOwnGet(d, 'distill') === false) continue;
    const reason = sanitizeUltraText(safeOwnGet(d, 'reason') || safeOwnGet(d, 'why') || '', 180);
    const titleRaw = sanitizeUltraText(safeOwnGet(d, 'title') || safeOwnGet(d, 'idea') || safeOwnGet(d, 'sourceTheoremOrEquation') || '', 90);
    if (!titleRaw || !reason) continue;
    const srcDom = sanitizeUltraText(safeOwnGet(d, 'sourceDomain') || 'cross-science', 80);

    cards.push({
      op: 'ADD',
      layer: 'knowledge-base',
      kind: 'falsified_pitfall',
      domain: sanitizeUltraText(safeOwnGet(d, 'targetDomain') || 'ai-ml', 32) || 'ai-ml',
      topicFamily: toSafeTopicFamilySlug(safeOwnGet(d, 'topicFamily') || resolvedTopicId),
      topicId: resolvedTopicId || null,
      candidateId: sanitizeUltraText(safeOwnGet(d, 'candidateId') || `DISC-${i + 1}`, 32),
      category: 'pitfalls-and-dead-ends',
      failureCategory: 'THEORETICAL_DEAD_END',
      sourceDomain: srcDom,
      sourceTheoremOrEquation: sanitizeUltraText(safeOwnGet(d, 'sourceTheoremOrEquation') || titleRaw, 160),
      title: sanitizeUltraText(`[跨界前提锁·${srcDom}] ${titleRaw}`, 110),
      summary: sanitizeUltraText(`针对「${structuralProblem}」评估「${titleRaw}」时因前提或复杂度锁止筛除：${reason}。`, 280),
      relationalSignature: sanitizeUltraText(`结构矛盾(${structuralProblem}) -x-> 前提受阻(${srcDom}: ${titleRaw})`, 180),
      validWhen: sanitizeUltraText(safeOwnGet(d, 'validWhen') || '仅在原领域严格可观测与无预算瓶颈前提下适用', 180),
      invalidWhen: reason,
      createdAt: cleanNow,
      updatedAt: cleanNow,
    });
  }

  return cards;
}

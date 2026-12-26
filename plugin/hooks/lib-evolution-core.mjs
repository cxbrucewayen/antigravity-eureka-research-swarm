/**
 * Eureka Research Swarm v1.3.0 — Modular Evolution Control Plane, Cleanroom Pruning & Dream-RSI Core.
 *
 * Zero external dependencies (Node.js >= 20). Keeps `research-ledger-cli.mjs` and
 * `resource-steward-cli.mjs` concise and cycle-free:
 *   - Adaptive parallel branch sizing (`recommendBranchesCore`)
 *   - Round-end cleanroom branch & heavy-artifact pruning (`pruneRoundCore`)
 *   - P1 `evolution propose` (predictedMetrics: null) & 1-wave `evolution freeze-matrix`
 *   - Dual-pool selection (`champion` + `complementaryArchive <= 6`), anti-envelope guard,
 *     single-writer versioned `experience-board.md`, `candidates.jsonl` & `BigInt` rational `events.jsonl`
 *   - Adaptive 5-contribution-type evidence checklist (`theory|benchmark|data|systems|learning-method`)
 *   - Dream-RSI zero-hallucination / zero-future-leakage historical `memory replay` & `export-lineage`
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { scanCanonicalWorkspaceViolations } from './lib-canonical-paths.mjs';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  baseShardRole,
  hasWindowsAdsStream,
  isPlainObject,
  pluginSlug,
  readProjectConfig,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  safeOwnGet,
} from './lib-swarm-scope.mjs';
import {
  assertCoordinatorGovernanceAuthority,
  assertUserGovernanceClear,
  consumeApprovedDecisionToken,
  findUnconsumedDecisionToken,
  nudgeSwarmBoardOnGovernanceUnlock,
  requestOrRecordDecision,
  resolveStrategicDecisionOnKickoffApprove,
  writeDecisionGovernanceSeal,
} from './lib-decision-gate.mjs';
import { autoRefreshProjectPortalSafe } from './lib-portal-renderer.mjs';
import {
  VALID_ABLATION_ROLES,
  validateObjectiveClaimAblationPlan,
} from './lib-experimental-rigor.mjs';
import {
  CONCLUDED_TOPIC_STATUSES,
  PARADIGM_ESCAPE_DEFAULTS,
  computeExplorationBalanceAdvisor,
  computeThinkingGearShiftAdvisor,
  countSearchOptimizationRounds,
  detectSearchBranchHomogeneity,
  evaluateSixBridgeCompletenessRadar,
  normalizeParadigmFamilySlug,
  normalizeThinkingMode,
  validateThreeWayCounterfactual,
} from './lib-epistemic-design.mjs';

export { CONCLUDED_TOPIC_STATUSES, computeExplorationBalanceAdvisor };

export const VALID_CHALLENGE_ROLES = new Set(['res-specialist', 'fw-integrator', 'res-evolver', 'res-reviewer']);
export const VALID_CHALLENGE_KINDS = new Set([
  'BOTTLENECK_MISMATCH',
  'CEILING_LOCKED',
  'EVAL_FLAW',
  'SERENDIPITY',
  'FRAMEWORK_LOCAL_OPTIMUM',
]);
export const VALID_AUDIT_VERDICTS = new Set([
  'REJECT_SLOPPY_TRY',
  'APPROVE_TACTICAL_PIVOT',
  'EARLY_STOP_SWITCH_TOPIC',
  'ESCALATE_STRATEGIC_REFRAME',
  'APPROVE_PARADIGM_ESCAPE',
]);
export const BANNED_DOC_JARGON_PATTERNS = [
  { label: 'passedGuardrails', re: /\bpassedGuardrails\b/ },
  { label: 'configFingerprint', re: /\bconfigFingerprint\b/ },
  { label: 'STAGE:*', re: /\bSTAGE:\s*[A-Z_]+\b/ },
  { label: 'Gate N*', re: /\bGate\s+N\d+\b/i },
  { label: 'HARD_COLLISION', re: /\bHARD_COLLISION\b/ },
  { label: 'PARTIAL_OVERLAP', re: /\bPARTIAL_OVERLAP\b/ },
  { label: 'NOVELTY_CLEAR', re: /\bNOVELTY_CLEAR\b/ },
  { label: 'Tier-1..4', re: /\bTier-[1-4]\b/i },
  { label: 'mechanismId', re: /\bmechanismId\b/ },
  { label: 'att1..9', re: /\batt[1-9]\b/ },
  { label: 'DIMINISHING_RETURNS', re: /\bDIMINISHING_RETURNS\b/ },
  { label: 'FINISHER_EXTENSION', re: /\bFINISHER_EXTENSION\b/ },
  { label: 'SUB_SOTA_ATTACK', re: /\bSUB_SOTA_ATTACK\b/ },
  { label: 'POST_SOTA_EVIDENCE', re: /\bPOST_SOTA_EVIDENCE\b/ },
  { label: 'Skeleton(I,O,L,B)', re: /Skeleton\s*\(\s*I\s*,/i },
  { label: 'effectiveRounds', re: /\beffectiveRounds\b/ },
  { label: 'debugDepth', re: /\bdebugDepth\b/ },
  { label: 'donorRefs', re: /\bdonorRefs\b/ },
  { label: 'complementaryArchive', re: /\bcomplementaryArchive\b/ },
  { label: 'experienceRevision', re: /\bexperienceRevision\b/ },
  { label: 'epistemicFocus', re: /\bepistemicFocus\b/ },
  { label: 'protocolRevision', re: /\bprotocolRevision\b/ },
  { label: 'predictedMetrics', re: /\bpredictedMetrics\b/ },
  { label: 'costTier', re: /\bcostTier\b/ },
  { label: 'kickoffApproved', re: /\bkickoffApproved\b/ },
  { label: 'challengeId', re: /\bchallengeId\b/ },
  { label: 'auditVerdict', re: /\bauditVerdict\b/ },
  { label: 'sanityChecked', re: /\bsanityChecked\b/ },
  { label: 'earlyStopAuthorized', re: /\bearlyStopAuthorized\b/ },
  { label: 'pendingUserDecision', re: /\bpendingUserDecision\b/ },
  { label: 'interactionMode', re: /\binteractionMode\b/ },
  { label: 'decisionId', re: /\bdecisionId\b/ },
  { label: 'approvedDecisionTokens', re: /\bapprovedDecisionTokens\b/ },
  { label: 'awaitingTurnYield', re: /\bawaitingTurnYield\b/ },
  { label: 'explorationAdvisor', re: /\bexplorationAdvisor\b/ },
  { label: 'recommendedAxis', re: /\brecommendedAxis\b/ },
  { label: 'thinkingMode', re: /\bthinkingMode\b/ },
  { label: 'recommendUltraUpgrade', re: /\brecommendUltraUpgrade\b/ },
  { label: 'recommendParadigmEscape', re: /\brecommendParadigmEscape\b/ },
  { label: 'paradigmFamily', re: /\bparadigmFamily\b/ },
  { label: 'archGeneration', re: /\barchGeneration\b/ },
  { label: 'exhaustedParadigms', re: /\bexhaustedParadigms\b/ },
  { label: 'maxOptRoundsPerTopic', re: /\bmaxOptRoundsPerTopic\b/ },
  { label: 'paradigmStagnationTopics', re: /\bparadigmStagnationTopics\b/ },
  { label: 'incubationTopicsPerGen', re: /\bincubationTopicsPerGen\b/ },
  { label: 'PARADIGM_ESCAPE', re: /\bPARADIGM_ESCAPE\b/ },
  { label: 'PARADIGM_ARCHITECTURE_ESCAPE', re: /\bPARADIGM_ARCHITECTURE_ESCAPE\b/ },
  { label: 'FRAMEWORK_LOCAL_OPTIMUM', re: /\bFRAMEWORK_LOCAL_OPTIMUM\b/ },
  { label: 'APPROVE_PARADIGM_ESCAPE', re: /\bAPPROVE_PARADIGM_ESCAPE\b/ },
  { label: 'PRUNING_CHAMPION_SELECTION', re: /\bPRUNING_CHAMPION_SELECTION\b/ },
  { label: 'prePaperPruningRecommended', re: /\bprePaperPruningRecommended\b/ },
  { label: 'ABLATION_SUBSET_OUTPERFORMS_CHAMPION', re: /\bABLATION_SUBSET_OUTPERFORMS_CHAMPION\b/ },
  { label: 'UNCOVERED_INNOVATION_CLAIM', re: /\bUNCOVERED_INNOVATION_CLAIM\b/ },
  { label: 'ablationRole', re: /\bablationRole\b/ },
  { label: 'paperRowLabel', re: /\bpaperRowLabel\b/ },
];

export const VALID_ROUND_MODES = new Set(['search', 'evidence', 'correction']);
export const VALID_INNOVATION_LAYERS = new Set(['L1', 'L2', 'L3', 'L4']);
export const VALID_EVOLUTION_OPERATORS = new Set([
  'local_mutation',
  'compatible_crossover',
  'simplify_replace',
  'novel_exploration',
  'paradigm_rebuild',
]);
export const VALID_CONTRIBUTION_TYPES = new Set([
  'theory',
  'benchmark',
  'data',
  'systems',
  'learning-method',
]);
export const VALID_EXPERIENCE_STATUSES = new Set(['supported', 'challenged', 'unverified']);
export const VALID_V13_MODALITIES = new Set([
  'code-plugin',
  'full-plugin',
  'source-patch',
  'code-patch',
  'config-override',
  'data-pipeline',
  'standalone-arch',
]);

export const HEAVY_OR_BINARY_EXT_RE =
  /\.(?:pt|pth|safetensors|ckpt|bin|onnx|gguf|npy|npz|parquet|arrow|feather|h5|hdf5|pkl|pickle|joblib|tar|gz|tgz|bz2|xz|zip|7z|rar|whl|so|dll|dylib|exe|o|a|lmdb|db|sqlite)$/i;

export const MAX_RAW_OR_METHOD_FILE_BYTES = 512 * 1024;
export const MAX_BRANCHES_SUMMARY_BYTES = 64 * 1024;
export const MAX_DONOR_BACKUP_BYTES = 256 * 1024;
export const MAX_COMPLEMENTARY_PER_ROUND = 2;
export const MAX_COMPLEMENTARY_POOL_SIZE = 6;

function makeError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function safeLstat(absPath) {
  try {
    return fs.lstatSync(absPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function sanitizeObj(obj) {
  const clean = {};
  if (!isPlainObject(obj)) return clean;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
    clean[k] = isPlainObject(v)
      ? sanitizeObj(v)
      : Array.isArray(v)
        ? v.map((x) => (isPlainObject(x) ? sanitizeObj(x) : x))
        : v;
  }
  return clean;
}

export function parseCsvList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      } catch {
        /* fall through to comma split */
      }
    }
    return trimmed
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function validateTopicIdStrict(rawTopic) {
  const t = String(rawTopic ?? '').trim();
  if (!t || FORBIDDEN_OBJECT_KEYS.has(t) || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(t)) {
    throw makeError('INVALID_TOPIC_ID', `Invalid topic identifier "${rawTopic}".`);
  }
  return t;
}

export function normalizePositiveRound(rawRound, maxRounds = 99) {
  const s = String(rawRound ?? '').trim();
  const m = /^r?(\d{1,3})$/i.exec(s);
  if (!m) {
    throw makeError('INVALID_ROUND_NUMBER', `Invalid round "${rawRound}" (expected positive integer or r01..r99).`);
  }
  const num = Number(m[1]);
  if (!Number.isInteger(num) || num < 1 || num > maxRounds) {
    throw makeError('INVALID_ROUND_NUMBER', `--round must be between 1 and ${maxRounds} (got "${rawRound}").`);
  }
  return { roundNum: num, roundId: `r${String(num).padStart(2, '0')}` };
}

export function validateBranchId(rawBranch) {
  const b = String(rawBranch ?? '').trim().toLowerCase();
  if (!b || FORBIDDEN_OBJECT_KEYS.has(b) || !/^b[1-9]\d*$/.test(b)) {
    throw makeError('INVALID_BRANCH_ID', `Invalid branch ID "${rawBranch}" (expected "b1".."b9").`);
  }
  return b;
}

export function normalizeRoundMode(rawMode, fallback = 'search') {
  if (rawMode === undefined || rawMode === null || rawMode === '') return fallback;
  const m = String(rawMode).trim().toLowerCase();
  if (!VALID_ROUND_MODES.has(m)) {
    throw makeError('INVALID_ROUND_MODE', `Round mode must be search, evidence, or correction (got "${rawMode}").`);
  }
  return m;
}

export function normalizeContributionType(rawType, fallback = null) {
  if (rawType === undefined || rawType === null || rawType === '') return fallback;
  const c = String(rawType).trim().toLowerCase();
  if (!VALID_CONTRIBUTION_TYPES.has(c)) {
    throw makeError(
      'INVALID_CONTRIBUTION_TYPE',
      `--contribution-type must be theory, benchmark, data, systems, or learning-method (got "${rawType}").`
    );
  }
  return c;
}

export function candidatesFilePath(cwd, topicId) {
  return path.join(path.resolve(cwd), `.${pluginSlug()}`, 'memory', 'topics', validateTopicIdStrict(topicId), 'candidates.jsonl');
}

export function eventsFilePath(cwd, topicId) {
  return path.join(path.resolve(cwd), `.${pluginSlug()}`, 'memory', 'topics', validateTopicIdStrict(topicId), 'events.jsonl');
}

export function experienceBoardFilePath(cwd, topicId) {
  return path.join(
    path.resolve(cwd),
    `.${pluginSlug()}`,
    'memory',
    'topics',
    validateTopicIdStrict(topicId),
    'experience-board.md'
  );
}

export function donorsRootDirPath(cwd, topicId) {
  return path.join(path.resolve(cwd), `.${pluginSlug()}`, 'memory', 'topics', validateTopicIdStrict(topicId), 'donors');
}

export function challengesFilePath(cwd, topicId) {
  return path.join(
    path.resolve(cwd),
    `.${pluginSlug()}`,
    'memory',
    'topics',
    validateTopicIdStrict(topicId),
    'challenges.jsonl'
  );
}

function readJsonLinesSafe(filePath, errCode) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) return [];
  const out = [];
  for (const [idx, line] of raw.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!isPlainObject(parsed)) throw new Error('Entry must be an object');
      out.push(sanitizeObj(parsed));
    } catch (err) {
      throw makeError(errCode, `Corrupt JSONL at "${filePath}" line ${idx + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return out;
}

// ============================================================================
// 1. Exact BigInt Rational Arithmetic (Dream-RSI Budget & Cost Accounting)
// ============================================================================

function gcdBigInt(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function hasUnfairGainFlag(obj) {
  if (!isPlainObject(obj)) return false;
  const isTruthyFlag = (v) =>
    v === true || v === 1 || (typeof v === 'string' && ['true', '1', 'yes'].includes(v.trim().toLowerCase()));
  if (
    isTruthyFlag(obj.fairnessAuditFailed) ||
    isTruthyFlag(obj.fairness_audit_failed) ||
    isTruthyFlag(obj.uncontrolledComputeInflation) ||
    isTruthyFlag(obj.uncontrolled_compute_inflation)
  ) {
    return true;
  }
  if (isPlainObject(obj.fairness) && hasUnfairGainFlag(obj.fairness)) {
    return true;
  }
  return false;
}

export function hasExplicitBeatSotaClaim(obj) {
  if (!isPlainObject(obj)) return false;
  const isTruthyFlag = (v) =>
    v === true || v === 1 || (typeof v === 'string' && ['true', '1', 'yes'].includes(v.trim().toLowerCase()));
  return isTruthyFlag(obj.beatSota) || isTruthyFlag(obj.beat_sota);
}

export function isKickoffApprovalPending(project) {
  return Boolean(isPlainObject(project) && project.kickoffRequired === true && project.kickoffApproved !== true);
}

export function assertKickoffApproved(resolvedCwd, slug = pluginSlug()) {
  const projState = readProjectConfig(path.resolve(resolvedCwd), slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  if (projState.exists && isKickoffApprovalPending(projState.project)) {
    throw makeError(
      'KICKOFF_APPROVAL_REQUIRED',
      'Phase 0 kickoff brief ("work/PORTFOLIO.md") has not been approved yet. Present work/PORTFOLIO.md to the user and run "research-ledger-cli.mjs kickoff approve" before starting heavy compute, locking baselines, or recording rounds.'
    );
  }
  return projState;
}

export function hasForbiddenEnvelopeFlag(obj) {
  if (!isPlainObject(obj)) return false;
  const isTruthyFlag = (v) =>
    v === true || (typeof v === 'string' && ['true', '1', 'yes'].includes(v.trim().toLowerCase()));
  if (
    isTruthyFlag(obj.perSampleEnvelope) ||
    isTruthyFlag(obj.per_sample_envelope) ||
    isTruthyFlag(obj.postHocEnvelope) ||
    isTruthyFlag(obj.post_hoc_envelope) ||
    isTruthyFlag(obj.oracle_envelope) ||
    isTruthyFlag(obj.oracleEnvelope) ||
    isTruthyFlag(obj.per_sample_max) ||
    isTruthyFlag(obj.perSampleMax) ||
    String(obj.kind || '').trim().toLowerCase() === 'envelope' ||
    String(obj.aggregation || '').trim().toLowerCase() === 'per_sample_max'
  ) {
    return true;
  }
  if (Array.isArray(obj.branches)) {
    for (const b of obj.branches) {
      if (isPlainObject(b) && (hasForbiddenEnvelopeFlag(b) || hasForbiddenEnvelopeFlag(b.metrics))) {
        return true;
      }
    }
  }
  return false;
}

export function reduceRationalBigInt(num, den) {
  if (den <= 0n) {
    throw makeError('INVALID_COST_RATIONAL', `Rational denominator must be > 0 (got ${den.toString()}).`);
  }
  if (num < 0n) {
    throw makeError('INVALID_COST_RATIONAL', `Rational cost/budget must be non-negative (got ${num.toString()}/${den.toString()}).`);
  }
  if (num === 0n) return { num: 0n, den: 1n, str: '0/1', floatVal: 0 };
  const g = gcdBigInt(num, den);
  const rNum = num / g;
  const rDen = den / g;
  const direct = Number(rNum) / Number(rDen);
  let floatVal;
  if (Number.isFinite(direct)) {
    floatVal = direct;
  } else {
    const SCALE = 1_000_000_000_000n;
    const q = rNum / rDen;
    const rem = rNum % rDen;
    const qNum = Number(q);
    const fracNum = Number((rem * SCALE) / rDen) / 1e12;
    floatVal = Number.isFinite(qNum) ? qNum + fracNum : Number.MAX_VALUE;
  }
  return {
    num: rNum,
    den: rDen,
    str: `${rNum.toString()}/${rDen.toString()}`,
    floatVal,
  };
}

export function parseRationalBigInt(raw, defaultStr = '1/1') {
  if (raw === undefined || raw === null || raw === '') {
    return parseRationalBigInt(defaultStr, '1/1');
  }
  if (typeof raw === 'boolean') {
    throw makeError('INVALID_COST_RATIONAL', `Cost/budget cannot be a boolean ("${raw}").`);
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) {
      throw makeError('INVALID_COST_RATIONAL', `Cost/budget must be a finite non-negative number (got "${raw}").`);
    }
    return parseRationalBigInt(raw.toFixed(6), defaultStr);
  }
  const s = String(raw).trim();
  if (!s) return parseRationalBigInt(defaultStr, '1/1');
  if (s.length > 132) {
    throw makeError('INVALID_COST_RATIONAL', `Rational cost/budget string exceeds maximum 64-digit component cap (length=${s.length}).`);
  }

  if (s.includes('/')) {
    const parts = s.split('/');
    if (parts.length !== 2 || !/^\d{1,64}$/.test(parts[0].trim()) || !/^\d{1,64}$/.test(parts[1].trim())) {
      throw makeError('INVALID_COST_RATIONAL', `Invalid rational "${raw}" (expected non-negative 1..64 digit "num/den" or decimal).`);
    }
    const num = BigInt(parts[0].trim());
    const den = BigInt(parts[1].trim());
    return reduceRationalBigInt(num, den);
  }

  const decMatch = /^(\d{1,64})(?:\.(\d{1,64}))?$/.exec(s);
  if (!decMatch) {
    throw makeError('INVALID_COST_RATIONAL', `Invalid cost/budget "${raw}" (expected non-negative <=64-digit "num/den" or decimal).`);
  }
  const intPart = decMatch[1];
  const fracPart = (decMatch[2] || '').slice(0, 9);
  const scale = 10n ** BigInt(fracPart.length);
  const num = BigInt(intPart) * scale + (fracPart ? BigInt(fracPart) : 0n);
  return reduceRationalBigInt(num, scale);
}

export function addRationalBigInt(a, b) {
  return reduceRationalBigInt(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function compareRationalBigInt(a, b) {
  const lhs = a.num * b.den;
  const rhs = b.num * a.den;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

export function deriveCostTier(rationalObj) {
  if (rationalObj.floatVal <= 0.5) return 'low';
  if (rationalObj.floatVal <= 2.0) return 'medium';
  return 'high';
}

// ============================================================================
// 2. Hardware- & Mode-Adaptive Branch Sizing (DP-1)
// ============================================================================

export function recommendBranchesCore({
  preset = 'standard',
  roundMode = 'search',
  workload = 'general',
  branchesPerRound = 'auto',
  hardwareSummary,
  eligibleGpuCount = 0,
  explicitCpuOnly = false,
} = {}) {
  const normPreset = String(preset || 'standard').trim().toLowerCase();
  if (!['lite', 'standard', 'full'].includes(normPreset)) {
    throw makeError('INVALID_PRESET', `preset must be lite, standard, or full (got "${preset}").`);
  }
  const normMode = normalizeRoundMode(roundMode, 'search');
  const normWorkload = String(workload || 'general').trim().toLowerCase();

  if (branchesPerRound !== undefined && branchesPerRound !== null && branchesPerRound !== '') {
    const rawStr = String(branchesPerRound).trim().toLowerCase();
    if (rawStr !== 'auto') {
      const n = Number(rawStr);
      if (!Number.isInteger(n) || n < 1 || n > 3) {
        throw makeError(
          'INVALID_BRANCHES_PER_ROUND',
          `--branches-per-round must be 1, 2, 3, or "auto" (got "${branchesPerRound}").`
        );
      }
      return {
        recommendedBranches: n,
        preset: normPreset,
        roundMode: normMode,
        workload: normWorkload,
        eligibleGpuCount,
        reason: 'EXPLICIT_OVERRIDE',
      };
    }
  }

  if (normPreset === 'lite') {
    return {
      recommendedBranches: 1,
      preset: normPreset,
      roundMode: normMode,
      workload: normWorkload,
      eligibleGpuCount,
      reason: 'LITE_PRESET_SINGLE_BRANCH',
    };
  }
  if (normMode === 'correction') {
    return {
      recommendedBranches: 1,
      preset: normPreset,
      roundMode: normMode,
      workload: normWorkload,
      eligibleGpuCount,
      reason: 'CORRECTION_MODE_SINGLE_BRANCH',
    };
  }

  const hw = hardwareSummary || {};
  const gpuCount = explicitCpuOnly ? 0 : Number(hw.gpuCount || 0);
  const cpuBusyPct = Number(hw.cpuBusyPct ?? 50);
  const availableRamGb = Number(hw.availableRamGb ?? 8);

  let recommended = 1;
  let reason = 'CONSERVATIVE_SINGLE_BRANCH';

  if (eligibleGpuCount >= 3) {
    recommended = 3;
    reason = 'ELIGIBLE_GPUS_3_PLUS';
  } else if (gpuCount === 0 && cpuBusyPct < 65 && availableRamGb >= 8 && normWorkload !== 'heavy-train') {
    recommended = 3;
    reason = 'CPU_LIGHTWEIGHT_PARALLEL';
  } else if (eligibleGpuCount === 2) {
    recommended = 2;
    reason = 'ELIGIBLE_GPUS_2';
  } else if (eligibleGpuCount === 1) {
    if (normWorkload === 'heavy-train') {
      recommended = 1;
      reason = 'SINGLE_GPU_HEAVY_TRAIN_ANTI_QUEUE';
    } else {
      recommended = 2;
      reason = 'SINGLE_GPU_MODERATE_WORKLOAD';
    }
  } else {
    recommended = 1;
    reason = gpuCount > 0 ? 'NO_ELIGIBLE_FREE_GPU' : 'CPU_HEAVY_OR_CONSTRAINED';
  }

  return {
    recommendedBranches: recommended,
    preset: normPreset,
    roundMode: normMode,
    workload: normWorkload,
    eligibleGpuCount,
    reason,
  };
}

// ============================================================================
// 3. P1 Proposal & 1-Wave Deduplication Matrix Freeze (DP-2)
// ============================================================================

function assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, targetAbs, errCode = 'SYMLINK_FORBIDDEN_IN_GC') {
  if (hasWindowsAdsStream(targetAbs)) {
    throw makeError('NEVER_TOUCH_ADS_STREAM', `NTFS Alternate Data Stream path "${targetAbs}" is forbidden.`);
  }
  const checkChain = (anchor) => {
    const rel = path.relative(anchor, targetAbs);
    if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    let cur = anchor;
    for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
      cur = path.join(cur, seg);
      const st = safeLstat(cur);
      if (!st) break;
      if (st.isSymbolicLink()) {
        throw makeError(errCode, `Symbolic link or directory junction "${cur}" is forbidden.`);
      }
    }
    return true;
  };
  if (!checkChain(resolvedCwd) && !checkChain(realCwd)) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `Target "${targetAbs}" escapes workspace "${resolvedCwd}".`);
  }

  const walkCheck = (dir) => {
    const st = safeLstat(dir);
    if (!st) return;
    if (st.isSymbolicLink()) {
      throw makeError(errCode, `Symbolic link or directory junction "${dir}" is forbidden.`);
    }
    if (!st.isDirectory()) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw makeError(errCode, `Symbolic link or directory junction "${full}" is forbidden.`);
      }
      if (entry.isDirectory()) walkCheck(full);
    }
  };
  walkCheck(targetAbs);
}

function normalizeProtectedRelPattern(rawEntry) {
  const s = String(rawEntry ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/(?:\/\*\*|\/\*)+$/g, '')
    .replace(/^(?:\.\/)+/g, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();
  return s === '.' || s === '**' || s === '*' ? '' : s;
}

function pathsOverlapProtected(targetRelPosix, rawProtectedEntry) {
  const target = normalizeProtectedRelPattern(targetRelPosix);
  const prot = normalizeProtectedRelPattern(rawProtectedEntry);
  if (!prot) return true;
  if (!target) return true;
  return target === prot || target.startsWith(`${prot}/`) || prot.startsWith(`${target}/`);
}

function expandSealedPatterns(project) {
  const rawList = Array.isArray(project?.sealedPaths) ? project.sealedPaths : [];
  const out = [];
  for (const raw of rawList) {
    const norm = normalizeProtectedRelPattern(raw);
    out.push(norm);
    const rm = /^work\/topics\/([^/]+)\/methods\/(r\d{2,})$/i.exec(norm);
    if (rm) out.push(`work/experiments/${rm[1]}/${rm[2]}`.toLowerCase());
    const tm = /^work\/topics\/([^/]+)$/i.exec(norm);
    if (tm) out.push(`work/experiments/${tm[1]}`.toLowerCase());
  }
  return out;
}

function isRoundSealedInProject(project, topicId, roundId) {
  const expanded = expandSealedPatterns(project);
  const mPath = `work/topics/${topicId}/methods/${roundId}`.toLowerCase();
  const ePath = `work/experiments/${topicId}/${roundId}`.toLowerCase();
  return expanded.some((prot) => pathsOverlapProtected(mPath, prot) || pathsOverlapProtected(ePath, prot));
}

function assertTopicNotConcluded(resolvedCwd, slug, topicId) {
  const bbFile = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  const st = safeLstat(bbFile);
  if (!st || st.isSymbolicLink() || !st.isFile()) return;
  let bb;
  try {
    bb = JSON.parse(fs.readFileSync(bbFile, 'utf8'));
  } catch {
    return;
  }
  if (isPlainObject(bb) && CONCLUDED_TOPIC_STATUSES.has(String(bb.status || '').toUpperCase())) {
    throw makeError(
      'TOPIC_ALREADY_CONCLUDED',
      `Topic "${topicId}" is already concluded with status "${bb.status}" and sealed read-only.`
    );
  }
}

function assertWritableExportDir(resolvedCwd, realBase, slug, outDir) {
  const rawOut = String(outDir || '').trim();
  if (!rawOut || rawOut.includes('\0') || hasWindowsAdsStream(rawOut)) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `Invalid --out-dir "${outDir}".`);
  }
  const absOut = resolveDeepestRealPath(path.resolve(realBase, rawOut));
  const relOut = path.relative(realBase, absOut).replace(/\\/g, '/').replace(/\/+$/g, '');
  if (!relOut || relOut === '.' || relOut === '..' || relOut.startsWith('../') || path.isAbsolute(relOut) || /^[a-zA-Z]:/.test(relOut)) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `--out-dir "${outDir}" escapes workspace "${resolvedCwd}".`);
  }
  assertNoSymlinksAlongOrInside(resolvedCwd, realBase, absOut, 'SYMLINK_FORBIDDEN_IN_WORKSPACE');

  const lowerRel = relOut.toLowerCase();
  if (
    lowerRel.startsWith('.') ||
    ['work/data', 'work/reviews', 'work/repro-reports'].some((p) => pathsOverlapProtected(lowerRel, p)) ||
    /^work\/experiments\/[^/]+\/[^/]+\/raw(?:\/|$)/i.test(lowerRel)
  ) {
    throw makeError('PROTECTED_EXPORT_OUT_DIR', `--out-dir "${relOut}" targets a protected control, data, review, or raw evidence zone.`);
  }

  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  const project = projState.project;
  if (project) {
    if (
      project.baselineLocked === true &&
      ['work/baselines', 'work/framework/evaluator', 'work/framework/loader'].some((p) => pathsOverlapProtected(lowerRel, p))
    ) {
      throw makeError('PROTECTED_EXPORT_OUT_DIR', `--out-dir "${relOut}" overlaps R0 baseline-locked directory.`);
    }
    const mounted = Array.isArray(project.mountedReadOnlyPaths) ? project.mountedReadOnlyPaths : [];
    for (const m of mounted) {
      if (pathsOverlapProtected(lowerRel, m)) {
        throw makeError('NEVER_TOUCH_MOUNTED_READONLY', `--out-dir "${relOut}" overlaps mounted read-only path "${m}".`);
      }
    }
    for (const prot of expandSealedPatterns(project)) {
      if (pathsOverlapProtected(lowerRel, prot)) {
        throw makeError('ROUND_ALREADY_SEALED', `--out-dir "${relOut}" overlaps permanently sealed path "${prot}".`);
      }
    }
  }
  return { absOut, relOut };
}

function isBinaryContentBuffer(buf) {
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

export function evolutionPropose({
  cwd = process.cwd(),
  topic = 'T1',
  round = 1,
  roundMode = 'search',
  branch = 'b1',
  layer = 'L3',
  operator = 'local_mutation',
  modality = 'code-patch',
  site = '',
  parent = 'R0',
  dataParent = '',
  donors = [],
  hypothesis = '',
  counterfactual = '',
  ifSupports = '',
  ifFalsifies = '',
  sharedZone = '',
  bottleneckEvidence = '',
  competingExplanation = '',
  inspirationArchetype = '',
  paradigmFamily = '',
  originTrack = '',
  strippedComponents = [],
  claimId = '',
  ablationRole = '',
  paperRowLabel = '',
  rqLabel = '',
  costRatio,
  predictedMetrics = null,
  mechanisms = [],
  innovationCount,
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  const canonicalCwd = resolveCanonicalProjectRoot(resolvedCwd, slug);
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const project = projState.project;
  const topicId = validateTopicIdStrict(topic || project?.activeTopic || 'T1');
  const maxRounds = Number(project?.roundsPerTopic || 99);
  const { roundNum, roundId } = normalizePositiveRound(round, maxRounds);
  const normRoundMode = normalizeRoundMode(roundMode, 'search');
  const branchId = validateBranchId(branch);

  assertTopicNotConcluded(resolvedCwd, slug, topicId);
  if (isRoundSealedInProject(project, topicId, roundId)) {
    throw makeError('ROUND_ALREADY_SEALED', `Round "${topicId}/${roundId}" is already Round-Seal locked.`);
  }

  const normLayer = String(layer || '').trim().toUpperCase();
  if (!VALID_INNOVATION_LAYERS.has(normLayer)) {
    throw makeError('INVALID_INNOVATION_LAYER', `--layer must be L1, L2, L3, or L4 (got "${layer}").`);
  }
  const normOperator = String(operator || '').trim().toLowerCase();
  if (!VALID_EVOLUTION_OPERATORS.has(normOperator)) {
    throw makeError(
      'INVALID_EVOLUTION_OPERATOR',
      `--operator must be local_mutation, compatible_crossover, simplify_replace, novel_exploration, or paradigm_rebuild (got "${operator}").`
    );
  }
  const normModality = String(modality || '').trim().toLowerCase();
  if (!VALID_V13_MODALITIES.has(normModality)) {
    throw makeError(
      'INVALID_MODALITY',
      `--modality must be one of [${[...VALID_V13_MODALITIES].join(', ')}] (got "${modality}").`
    );
  }

  const bbPath = path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  const portPath = path.join(canonicalCwd, `.${slug}`, 'memory', 'portfolio.json');
  let bbObj = null, portObj = null;
  try {
    const bSt = safeLstat(bbPath);
    if (bSt && !bSt.isSymbolicLink() && bSt.isFile()) bbObj = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
  } catch { bbObj = null; }
  try {
    const pSt = safeLstat(portPath);
    if (pSt && !pSt.isSymbolicLink() && pSt.isFile()) portObj = JSON.parse(fs.readFileSync(portPath, 'utf8'));
  } catch { portObj = null; }
  const portTopic = Array.isArray(portObj?.topics) ? portObj.topics.find((t) => isPlainObject(t) && t.topicId === topicId) : null;

  if (normRoundMode === 'search') {
    const beatSota = Boolean(bbObj?.evidenceChecklist?.beatSota || bbObj?.champion?.beatSota || portTopic?.beatSota);
    const rawOptCap = bbObj?.maxOptRoundsPerTopic ?? portObj?.maxOptRoundsPerTopic ?? project?.maxOptRoundsPerTopic;
    const maxOptCap = Number.isFinite(Number(rawOptCap)) && Number(rawOptCap) >= 1
      ? Math.floor(Number(rawOptCap))
      : PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic;
    let priorSearchRounds = 0;
    try {
      const existingRounds = readJsonLinesSafe(
        path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'rounds.jsonl'),
        'CORRUPT_ROUNDS_JSONL'
      ).filter((r) => Number(r.round) !== roundNum);
      priorSearchRounds = countSearchOptimizationRounds(existingRounds);
    } catch { priorSearchRounds = 0; }
    if (!beatSota && priorSearchRounds >= maxOptCap) {
      throw makeError(
        'TOPIC_SEARCH_OPT_CAP_EXCEEDED',
        `Topic "${topicId}" has already completed ${priorSearchRounds}/${maxOptCap} search optimization rounds without beating SOTA. Stop grinding inside "${topicId}" and run "memory conclude-topic --topic ${topicId} --early-reason OPT_CAP_REACHED" (post-SOTA "--round-mode evidence" rounds remain open once SOTA is beaten).`
      );
    }
  }

  const isStandaloneOrRebuild = normModality === 'standalone-arch' || normOperator === 'paradigm_rebuild';
  const resolvedFamilyRaw = String(paradigmFamily || bbObj?.paradigmFamily || portTopic?.paradigmFamily || '').trim();
  const cleanOriginTrack = String(originTrack || bbObj?.originTrack || portTopic?.originTrack || '').trim();
  const rawSite = String(site ?? '').trim();
  const normSite = rawSite || (isStandaloneOrRebuild ? `arch:${normalizeParadigmFamilySlug(resolvedFamilyRaw, 'clean-slate')}` : '');
  if (!normSite || FORBIDDEN_OBJECT_KEYS.has(normSite)) {
    throw makeError('MISSING_INTERVENTION_SITE', 'A non-empty --site is required for evolution propose.');
  }
  const normParent = String(parent ?? 'R0').trim();
  if (!normParent || FORBIDDEN_OBJECT_KEYS.has(normParent)) {
    throw makeError('INVALID_PARENT_ID', `Invalid --parent "${parent}".`);
  }
  if ((normOperator === 'paradigm_rebuild' || (normModality === 'standalone-arch' && roundNum === 1)) && normParent.toUpperCase() !== 'R0') {
    throw makeError(
      'PARADIGM_REBUILD_REQUIRES_CLEAN_PARENT_R0',
      `paradigm_rebuild (and Round-1 standalone-arch) must anchor strictly on "--parent R0" to break away from legacy framework patches (got "--parent ${normParent}").`
    );
  }
  const exhaustedList = (Array.isArray(portObj?.exhaustedParadigms) ? portObj.exhaustedParadigms : [])
    .map((e) => normalizeParadigmFamilySlug(isPlainObject(e) ? e.paradigmFamily || e.family : e, ''))
    .filter(Boolean);
  if (exhaustedList.length > 0 && (resolvedFamilyRaw || isStandaloneOrRebuild)) {
    const checkFam = normalizeParadigmFamilySlug(resolvedFamilyRaw || portTopic?.sharedHarness || bbObj?.sharedHarness || 'default');
    if (exhaustedList.includes(checkFam)) {
      throw makeError(
        'PARADIGM_STILL_TRAPPED_IN_EXHAUSTED_FAMILY',
        `Architecture family "${checkFam}" has been quarantined in portfolio.exhaustedParadigms[]. Propose a genuinely heterogeneous architecture (top-venue transplant or clean-slate 0->1 design).`
      );
    }
  }
  const normDataParent = String(dataParent || normParent).trim();
  if (!normDataParent || FORBIDDEN_OBJECT_KEYS.has(normDataParent)) {
    throw makeError('INVALID_PARENT_ID', `Invalid --data-parent "${dataParent}".`);
  }
  const cleanHyp = String(hypothesis ?? '').trim();
  if (!cleanHyp) {
    throw makeError('MISSING_HYPOTHESIS', 'A non-empty --hypothesis is required for evolution propose.');
  }
  const validatedCf = validateThreeWayCounterfactual({
    hypothesis: cleanHyp,
    counterfactual,
    ifSupports,
    ifFalsifies,
    sharedZone,
    bottleneckEvidence,
    competingExplanation,
  });
  const cleanCf = validatedCf.counterfactualText;
  const rawArchetype = String(inspirationArchetype ?? '').replace(/\r?\n+/g, ' ').trim();
  const cleanArchetype = rawArchetype && !FORBIDDEN_OBJECT_KEYS.has(rawArchetype) ? rawArchetype : '';

  // Hard P1 Anti-Fabrication Invariant: `predictedMetrics` MUST be strictly null!
  if (
    predictedMetrics !== null &&
    predictedMetrics !== undefined &&
    String(predictedMetrics).trim() !== '' &&
    String(predictedMetrics).trim().toLowerCase() !== 'null'
  ) {
    throw makeError(
      'FABRICATED_PREDICTION_FORBIDDEN',
      'P1 proposals must set predictedMetrics: null; fabricating unmeasured metric numbers before P2 execution is forbidden.'
    );
  }

  const mechList = parseCsvList(mechanisms);
  const numInnovations =
    innovationCount !== undefined && innovationCount !== null && innovationCount !== ''
      ? Number(innovationCount)
      : mechList.length > 0
        ? mechList.length
        : 1;
  if (!Number.isFinite(numInnovations) || numInnovations < 0 || numInnovations > 3) {
    throw makeError(
      'MAX_INNOVATION_MODULES_EXCEEDED',
      `Single candidate may introduce at most 3 new mechanisms relative to base (got ${numInnovations}).`
    );
  }

  const donorList = parseCsvList(donors);
  const bbFile = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  let experienceRevision = 0;
  if (fs.existsSync(bbFile)) {
    try {
      const bb = JSON.parse(fs.readFileSync(bbFile, 'utf8'));
      if (isPlainObject(bb) && Number.isInteger(bb.experienceRevision)) {
        experienceRevision = bb.experienceRevision;
      }
    } catch {
      /* ignore optional blackboard read */
    }
  }

  const branchDir = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId, branchId);
  const rawBranchDir = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'raw', branchId);
  const artBranchDir = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'artifacts', branchId);
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, branchDir, 'SYMLINK_FORBIDDEN_IN_WORKSPACE');
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, rawBranchDir, 'SYMLINK_FORBIDDEN_IN_WORKSPACE');
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, artBranchDir, 'SYMLINK_FORBIDDEN_IN_WORKSPACE');
  fs.mkdirSync(rawBranchDir, { recursive: true });
  fs.mkdirSync(artBranchDir, { recursive: true });
  const proposalPath = path.join(branchDir, 'proposal.json');
  const proposalRel = `work/topics/${topicId}/methods/${roundId}/${branchId}/proposal.json`;

  const cleanStripped = (Array.isArray(strippedComponents) ? strippedComponents : parseCsvList(strippedComponents)).filter((s) => !FORBIDDEN_OBJECT_KEYS.has(s));
  const cleanClaimId = String(claimId ?? '').trim();
  const cleanAblationRole = String(ablationRole ?? '').trim().toLowerCase();
  if (cleanAblationRole && !VALID_ABLATION_ROLES.has(cleanAblationRole)) {
    throw makeError('INVALID_ABLATION_ROLE', `--ablation-role must be one of [${[...VALID_ABLATION_ROLES].join(', ')}] (got "${ablationRole}").`);
  }
  const cleanPaperRowLabel = String(paperRowLabel ?? '').replace(/\r?\n+/g, ' ').trim();
  const cleanRqLabel = String(rqLabel ?? '').replace(/\r?\n+/g, ' ').trim();
  const numCostRatio = costRatio !== undefined && costRatio !== null && costRatio !== '' && Number.isFinite(Number(costRatio)) && Number(costRatio) > 0 ? Number(costRatio) : undefined;

  const proposal = {
    schemaVersion: '1.3',
    topicId,
    round: roundNum,
    roundId,
    branch: branchId,
    layer: normLayer,
    operator: normOperator,
    modality: normModality,
    site: normSite,
    parent: normParent,
    dataParent: normDataParent,
    donors: donorList,
    hypothesis: cleanHyp,
    counterfactual: cleanCf,
    ifSupports: validatedCf.ifSupports,
    ifFalsifies: validatedCf.ifFalsifies,
    sharedZone: validatedCf.sharedZone,
    bottleneckEvidence: validatedCf.bottleneckEvidence,
    competingExplanation: validatedCf.competingExplanation,
    hasStructuredCounterfactual: validatedCf.hasStructuredCounterfactual,
    ...(cleanArchetype ? { inspirationArchetype: cleanArchetype } : {}),
    ...(resolvedFamilyRaw ? { paradigmFamily: normalizeParadigmFamilySlug(resolvedFamilyRaw) } : {}),
    ...(cleanOriginTrack ? { originTrack: cleanOriginTrack } : {}),
    ...(cleanStripped.length > 0 ? { strippedComponents: cleanStripped } : {}),
    ...(cleanClaimId ? { claimId: cleanClaimId } : {}),
    ...(cleanAblationRole ? { ablationRole: cleanAblationRole } : {}),
    ...(cleanPaperRowLabel ? { paperRowLabel: cleanPaperRowLabel } : {}),
    ...(cleanRqLabel ? { rqLabel: cleanRqLabel } : {}),
    ...(numCostRatio !== undefined ? { costRatio: numCostRatio } : {}),
    roundMode: normRoundMode,
    mechanisms: mechList,
    innovationCount: numInnovations,
    predictedMetrics: null,
    experienceRevision,
    createdAt: new Date().toISOString(),
  };

  atomicWriteJson(proposalPath, proposal);
  return {
    ok: true,
    topicId,
    round: roundNum,
    roundId,
    branch: branchId,
    proposalPath: proposalRel,
    methodBranchDir: `work/topics/${topicId}/methods/${roundId}/${branchId}`,
    rawBranchDir: `work/experiments/${topicId}/${roundId}/raw/${branchId}`,
    artifactBranchDir: `work/experiments/${topicId}/${roundId}/artifacts/${branchId}`,
    proposal,
  };
}

export function evolutionFreezeMatrix({
  cwd = process.cwd(),
  topic = 'T1',
  round = 1,
  mode = 'search',
  kind = '',
  claims = null,
  claimsJson = null,
  feedbackSummary = '',
  waves,
  thinkingMode,
} = {}) {
  const effectiveClaims = claims ?? claimsJson;
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  const canonicalCwd = resolveCanonicalProjectRoot(resolvedCwd, slug);
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const project = projState.project;
  const topicId = validateTopicIdStrict(topic || project?.activeTopic || 'T1');
  const maxRounds = Number(project?.roundsPerTopic || 99);
  const { roundNum, roundId } = normalizePositiveRound(round, maxRounds);
  const normMode = normalizeRoundMode(mode, 'search');
  let resolvedThinkingMode = 'standard';
  if (thinkingMode !== undefined && thinkingMode !== null && String(thinkingMode).trim() !== '') {
    resolvedThinkingMode = normalizeThinkingMode(thinkingMode, 'standard');
  } else {
    try {
      const bbFile = path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
      const portFile = path.join(canonicalCwd, `.${slug}`, 'memory', 'portfolio.json');
      const bbSt = safeLstat(bbFile);
      const bb = bbSt && !bbSt.isSymbolicLink() && bbSt.isFile() ? JSON.parse(fs.readFileSync(bbFile, 'utf8')) : null;
      const pSt = safeLstat(portFile);
      const port = pSt && !pSt.isSymbolicLink() && pSt.isFile() ? JSON.parse(fs.readFileSync(portFile, 'utf8')) : null;
      const tEntry = Array.isArray(port?.topics) ? port.topics.find((t) => isPlainObject(t) && t.topicId === topicId) : null;
      resolvedThinkingMode = normalizeThinkingMode(
        bb?.thinkingMode || tEntry?.thinkingMode || port?.thinkingMode || project?.thinkingMode,
        'standard'
      );
    } catch {
      resolvedThinkingMode = 'standard';
    }
  }

  assertTopicNotConcluded(resolvedCwd, slug, topicId);
  if (isRoundSealedInProject(project, topicId, roundId)) {
    throw makeError('ROUND_ALREADY_SEALED', `Round "${topicId}/${roundId}" is already Round-Seal locked.`);
  }
  if (normMode === 'search') {
    let fBb = null, fPort = null;
    try {
      const bSt = safeLstat(path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json'));
      if (bSt && !bSt.isSymbolicLink() && bSt.isFile()) fBb = JSON.parse(fs.readFileSync(path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json'), 'utf8'));
      const pSt = safeLstat(path.join(canonicalCwd, `.${slug}`, 'memory', 'portfolio.json'));
      if (pSt && !pSt.isSymbolicLink() && pSt.isFile()) fPort = JSON.parse(fs.readFileSync(path.join(canonicalCwd, `.${slug}`, 'memory', 'portfolio.json'), 'utf8'));
    } catch { /* ignore */ }
    const fBeat = Boolean(fBb?.evidenceChecklist?.beatSota || fBb?.champion?.beatSota);
    const rawCap = fBb?.maxOptRoundsPerTopic ?? fPort?.maxOptRoundsPerTopic ?? project?.maxOptRoundsPerTopic;
    const fMaxOpt = Number.isFinite(Number(rawCap)) && Number(rawCap) >= 1 ? Math.floor(Number(rawCap)) : PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic;
    let fPriorSearch = 0;
    try {
      const rList = readJsonLinesSafe(path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'rounds.jsonl'), 'CORRUPT_ROUNDS_JSONL').filter((r) => Number(r.round) !== roundNum);
      fPriorSearch = countSearchOptimizationRounds(rList);
    } catch { fPriorSearch = 0; }
    if (!fBeat && fPriorSearch >= fMaxOpt) {
      throw makeError(
        'TOPIC_SEARCH_OPT_CAP_EXCEEDED',
        `Cannot freeze search matrix for "${topicId}/${roundId}": topic has already completed ${fPriorSearch}/${fMaxOpt} search optimization rounds without beating SOTA.`
      );
    }
  }

  const expectedMaxWaves = normMode === 'search' ? 1 : 0;
  const critiqueWaves =
    waves !== undefined && waves !== null && waves !== '' ? Number(waves) : expectedMaxWaves;
  if (!Number.isInteger(critiqueWaves) || critiqueWaves < 0 || critiqueWaves > expectedMaxWaves) {
    throw makeError(
      'INVALID_CRITIQUE_WAVES',
      `Mode "${normMode}" allows at most ${expectedMaxWaves} centralized critique wave (got "${waves}").`
    );
  }

  const roundMethodsDir = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId);
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, roundMethodsDir, 'SYMLINK_FORBIDDEN_IN_WORKSPACE');

  const proposals = [];
  if (fs.existsSync(roundMethodsDir)) {
    const entries = fs
      .readdirSync(roundMethodsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^b[1-9]\d*$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    for (const bDir of entries) {
      const pFile = path.join(roundMethodsDir, bDir.name, 'proposal.json');
      if (!fs.existsSync(pFile)) continue;
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(pFile, 'utf8'));
      } catch (err) {
        throw makeError('CORRUPT_PROPOSAL_JSON', `Invalid JSON in "${pFile}": ${err instanceof Error ? err.message : String(err)}`);
      }
      if (!isPlainObject(parsed)) {
        throw makeError('CORRUPT_PROPOSAL_JSON', `Proposal "${pFile}" must be a JSON object.`);
      }
      if (parsed.predictedMetrics !== null && parsed.predictedMetrics !== undefined) {
        throw makeError(
          'FABRICATED_PREDICTION_FORBIDDEN',
          `Branch "${bDir.name}" proposal.json contains non-null predictedMetrics (unmeasured predictions are forbidden).`
        );
      }
      const innovCount = Number(parsed.innovationCount ?? (Array.isArray(parsed.mechanisms) ? parsed.mechanisms.length : 1));
      if (innovCount > 3) {
        throw makeError(
          'MAX_INNOVATION_MODULES_EXCEEDED',
          `Branch "${bDir.name}" exceeds maximum innovation module limit of 3.`
        );
      }
      proposals.push({
        branch: bDir.name.toLowerCase(),
        layer: String(parsed.layer || 'L3').toUpperCase(),
        operator: String(parsed.operator || 'local_mutation').toLowerCase(),
        modality: String(parsed.modality || 'code-patch').toLowerCase(),
        site: String(parsed.site || '').trim(),
        parent: String(parsed.parent || 'R0').trim(),
        dataParent: String(parsed.dataParent || parsed.parent || 'R0').trim(),
        donors: Array.isArray(parsed.donors) ? parsed.donors.map(String) : [],
        hypothesis: String(parsed.hypothesis || '').trim(),
        counterfactual: String(parsed.counterfactual || '').trim(),
        ...(parsed.ifSupports ? { ifSupports: String(parsed.ifSupports).trim() } : {}),
        ...(parsed.ifFalsifies ? { ifFalsifies: String(parsed.ifFalsifies).trim() } : {}),
        ...(parsed.sharedZone ? { sharedZone: String(parsed.sharedZone).trim() } : {}),
        ...(parsed.bottleneckEvidence ? { bottleneckEvidence: String(parsed.bottleneckEvidence).trim() } : {}),
        ...(parsed.competingExplanation ? { competingExplanation: String(parsed.competingExplanation).trim() } : {}),
        ...(parsed.inspirationArchetype || parsed.archetype
          ? { inspirationArchetype: String(parsed.inspirationArchetype || parsed.archetype).trim() }
          : {}),
        ...(Array.isArray(parsed.strippedComponents) && parsed.strippedComponents.length > 0
          ? { strippedComponents: parsed.strippedComponents.map(String) }
          : {}),
        ...(parsed.claimId ? { claimId: String(parsed.claimId).trim() } : {}),
        ...(parsed.ablationRole ? { ablationRole: String(parsed.ablationRole).trim().toLowerCase() } : {}),
        ...(parsed.paperRowLabel ? { paperRowLabel: String(parsed.paperRowLabel).trim() } : {}),
        ...(parsed.rqLabel ? { rqLabel: String(parsed.rqLabel).trim() } : {}),
        ...(typeof parsed.costRatio === 'number' && Number.isFinite(parsed.costRatio) ? { costRatio: parsed.costRatio } : {}),
        predictedMetrics: null,
        experienceRevision: Number(parsed.experienceRevision || 0),
      });
    }
  }

  let claimAblationPlan = null;
  const claimMapAbs = path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'claim-ablation-map.json');
  let parsedClaims = null;
  if (effectiveClaims !== null && effectiveClaims !== undefined && effectiveClaims !== '') {
    parsedClaims = typeof effectiveClaims === 'string' ? JSON.parse(effectiveClaims) : effectiveClaims;
  } else if ((String(kind || '').toLowerCase() === 'ablation' || proposals.some((p) => p.ablationRole || p.claimId)) && fs.existsSync(claimMapAbs)) {
    try {
      const cm = JSON.parse(fs.readFileSync(claimMapAbs, 'utf8'));
      if (Array.isArray(cm?.claims) && cm.claims.length > 0) parsedClaims = cm.claims;
    } catch { /* ignore */ }
  }
  if (Array.isArray(parsedClaims) && parsedClaims.length > 0 && proposals.length > 0) {
    claimAblationPlan = validateObjectiveClaimAblationPlan({
      claims: parsedClaims,
      variants: proposals.map((p) => ({ ...p, branchId: p.branch })),
      checkResults: false,
    });
    if (claimAblationPlan.uncoveredClaims.length > 0) {
      throw makeError(
        'UNCOVERED_INNOVATION_CLAIM',
        `Ablation matrix for "${topicId}/${roundId}" leaves core innovation claim(s) [${claimAblationPlan.uncoveredClaims.join(', ')}] uncovered. Every core paper claim must have >=1 direct ablation variant (1:N multi-variant and AUX analysis variants are freely allowed).`
      );
    }
    fs.mkdirSync(path.dirname(claimMapAbs), { recursive: true });
    atomicWriteJson(claimMapAbs, {
      schemaVersion: '1.0',
      topicId,
      roundId,
      claims: claimAblationPlan.claims,
      plannedVariants: claimAblationPlan.variants,
      isoCapacityAdvisories: claimAblationPlan.isoCapacityAdvisories,
      updatedAt: new Date().toISOString(),
    });
  }

  if (normMode === 'search' && proposals.length === 0) {
    throw makeError(
      'MISSING_BRANCH_PROPOSALS',
      `Cannot freeze search matrix for "${topicId}/${roundId}": no branch proposal.json files found under work/topics/${topicId}/methods/${roundId}/b*/.`
    );
  }

  if (normMode === 'search') {
    const seenMechanismKeys = new Map();
    for (const p of proposals) {
      const canonMod =
        p.modality === 'full-plugin'
          ? 'code-plugin'
          : p.modality === 'code-patch'
            ? 'source-patch'
            : p.modality;
      const key = `${canonMod}::${p.site.toLowerCase()}::${p.operator}`;
      if (seenMechanismKeys.has(key)) {
        const prevBranch = seenMechanismKeys.get(key);
        throw makeError(
          'DUPLICATE_BRANCH_MECHANISM',
          `Search branches "${prevBranch}" and "${p.branch}" collide on identical (modality="${p.modality}", site="${p.site}", operator="${p.operator}"). Deduplicate or differentiate before freezing.`
        );
      }
      seenMechanismKeys.set(key, p.branch);
    }
    const homog = detectSearchBranchHomogeneity(proposals, { roundMode: normMode, thinkingMode: resolvedThinkingMode });
    if (homog.homogeneous) {
      throw makeError(homog.code || 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED', homog.reason);
    }
  }

  const matrixDir = path.join(resolvedCwd, 'work', 'plan', 'evolution');
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, matrixDir, 'SYMLINK_FORBIDDEN_IN_WORKSPACE');
  const matrixRel = `work/plan/evolution/${roundId}-matrix.json`;
  const matrixAbs = path.join(matrixDir, `${roundId}-matrix.json`);
  const topicMatrixRel = `work/plan/evolution/${topicId}-${roundId}-matrix.json`;
  const topicMatrixAbs = path.join(matrixDir, `${topicId}-${roundId}-matrix.json`);

  let decisionInfo = null;
  if (normMode === 'correction' && projState.exists && project) {
    if (findUnconsumedDecisionToken(project, { kind: 'PROTOCOL_CHANGE', topicId, roundId })) {
      consumeApprovedDecisionToken({ cwd: resolvedCwd, kind: 'PROTOCOL_CHANGE', topicId, roundId, slug });
    } else {
      decisionInfo = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'PROTOCOL_CHANGE',
        topicId,
        roundId,
        title: `启动评测口径纠偏轮 (${topicId}/${roundId})`,
        originalPlan: '保持既定评测协议与主指标口径不变完成对比',
        empiricalFinding:
          String(feedbackSummary || '').trim() ||
          '实测发现当前评测脚本或指标口径存在失真，需启动纠偏轮修正裁判口径',
        throwOnLock: true,
      });
    }
  }

  const matrix = {
    schemaVersion: '1.3',
    topicId,
    round: roundNum,
    roundId,
    mode: normMode,
    roundMode: normMode,
    thinkingMode: resolvedThinkingMode,
    critiqueWaves,
    wavesUsed: critiqueWaves,
    feedbackSummary:
      String(feedbackSummary || '').trim() ||
      (normMode === 'search'
        ? '1-wave centralized deduplication and cross-branch boundary pollination completed.'
        : '0-wave deterministic freeze for evidence/correction round.'),
    branchCount: proposals.length,
    branches: proposals,
    ...(claimAblationPlan ? { claimAblationPlan } : {}),
    frozenAt: new Date().toISOString(),
  };

  atomicWriteJson(matrixAbs, matrix);
  atomicWriteJson(topicMatrixAbs, matrix);
  return {
    ok: true,
    topicId,
    round: roundNum,
    roundId,
    mode: normMode,
    roundMode: normMode,
    ...(claimAblationPlan ? { claimAblationPlan } : {}),
    thinkingMode: resolvedThinkingMode,
    critiqueWaves,
    wavesUsed: critiqueWaves,
    branchCount: proposals.length,
    matrixPath: matrixRel,
    topicMatrixPath: topicMatrixRel,
    matrix,
    ...(decisionInfo ? { decisionId: decisionInfo.decisionId, decisionStatus: decisionInfo.status } : {}),
  };
}

// ============================================================================
// 4. Round-End Cleanroom Branch & Heavy-File Pruning (`pruneRoundCore`, DP-5)
// ============================================================================

function collectTreeFilesNoSymlink(dirAbs, relPrefix = '') {
  const out = [];
  const st = safeLstat(dirAbs);
  if (!st || !st.isDirectory()) return out;
  for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) {
      throw makeError('SYMLINK_FORBIDDEN_IN_GC', `Symbolic link "${path.join(dirAbs, entry.name)}" is forbidden.`);
    }
    const full = path.join(dirAbs, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...collectTreeFilesNoSymlink(full, rel));
    } else if (entry.isFile()) {
      out.push({ full, rel, name: entry.name, size: fs.statSync(full).size });
    }
  }
  return out;
}

function treeTotalBytesNoSymlink(targetAbs) {
  const st = safeLstat(targetAbs);
  if (!st || st.isSymbolicLink()) return 0;
  if (st.isFile()) return st.size;
  if (st.isDirectory()) {
    let sum = 0;
    for (const e of fs.readdirSync(targetAbs, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      sum += treeTotalBytesNoSymlink(path.join(targetAbs, e.name));
    }
    return sum;
  }
  return 0;
}

export function harvestRoundBranchesSnapshot({
  resolvedCwd,
  topicId,
  roundNum,
  roundId,
  winner = '',
  complementary = [],
}) {
  const methodsRoundDir = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId);
  const expRoundDir = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId);
  const rawRoundDir = path.join(expRoundDir, 'raw');
  const artRoundDir = path.join(expRoundDir, 'artifacts');

  const branchSet = new Set();
  for (const parentDir of [methodsRoundDir, rawRoundDir, artRoundDir]) {
    const st = safeLstat(parentDir);
    if (st && !st.isSymbolicLink() && st.isDirectory()) {
      for (const e of fs.readdirSync(parentDir, { withFileTypes: true })) {
        if (!e.isSymbolicLink() && e.isDirectory() && /^b[1-9]\d*$/i.test(e.name)) {
          branchSet.add(e.name.toLowerCase());
        }
      }
    }
  }

  const normTopicLower = String(topicId || '').trim().toLowerCase();
  const candidateMatrixPaths = [
    path.join(resolvedCwd, 'work', 'plan', 'evolution', `${topicId}-${roundId}-matrix.json`),
    path.join(resolvedCwd, 'work', 'plan', 'evolution', `${roundId}-matrix.json`),
  ];
  const matrixByBranch = new Map();
  for (const candidateMatrixAbs of candidateMatrixPaths) {
    const matrixStat = safeLstat(candidateMatrixAbs);
    if (!matrixStat || matrixStat.isSymbolicLink() || !matrixStat.isFile()) continue;
    try {
      const mObj = JSON.parse(fs.readFileSync(candidateMatrixAbs, 'utf8'));
      const rawMatrixTopic =
        mObj?.topicId !== undefined && mObj?.topicId !== null ? String(mObj.topicId).trim().toLowerCase() : '';
      if (rawMatrixTopic && rawMatrixTopic !== normTopicLower) {
        continue;
      }
      if (Array.isArray(mObj?.branches)) {
        for (const b of mObj.branches) {
          if (isPlainObject(b) && typeof b.branch === 'string' && /^b[1-9]\d*$/i.test(b.branch)) {
            const bId = b.branch.toLowerCase();
            branchSet.add(bId);
            matrixByBranch.set(bId, sanitizeObj(b));
          }
        }
        break;
      }
    } catch {
      /* optional matrix read */
    }
  }

  // Idempotent 2-step SOP fallback: read prior `raw/branches-summary.json` if `prune-round` already ran
  const priorSummaryAbs = path.join(rawRoundDir, 'branches-summary.json');
  const priorByBranch = new Map();
  let priorWinner = '';
  let priorComplementary = [];
  let priorTopUnfairGain = false;
  const priorStat = safeLstat(priorSummaryAbs);
  if (priorStat) {
    if (priorStat.isSymbolicLink() || !priorStat.isFile()) {
      throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Symbolic link or non-file "${priorSummaryAbs}" is forbidden.`);
    }
    let parsedSummary;
    try {
      parsedSummary = JSON.parse(fs.readFileSync(priorSummaryAbs, 'utf8'));
    } catch (err) {
      throw makeError(
        'CORRUPT_BRANCHES_SUMMARY',
        `Invalid JSON in "${priorSummaryAbs}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
    if (!isPlainObject(parsedSummary)) {
      throw makeError('CORRUPT_BRANCHES_SUMMARY', `"${priorSummaryAbs}" root must be a JSON object.`);
    }
    if (hasForbiddenEnvelopeFlag(parsedSummary)) {
      throw makeError(
        'POST_HOC_ENVELOPE_FORBIDDEN',
        `"${priorSummaryAbs}" contains forbidden post-hoc per-sample oracle envelope marker.`
      );
    }
    priorTopUnfairGain = hasUnfairGainFlag(parsedSummary);
    if (typeof parsedSummary.winner === 'string') {
      const pw = parsedSummary.winner.trim().toLowerCase();
      if (pw === 'none' || /^b[1-9]\d*$/i.test(pw)) priorWinner = pw;
    }
    if (Array.isArray(parsedSummary.complementary)) {
      priorComplementary = parsedSummary.complementary
        .filter((x) => typeof x === 'string' && /^b[1-9]\d*$/i.test(x.trim()))
        .map((x) => x.trim().toLowerCase());
    }
    if (Array.isArray(parsedSummary.branches)) {
      for (const b of parsedSummary.branches) {
        if (!isPlainObject(b)) continue;
        const rawBId = b.branchId ?? b.branch;
        if (typeof rawBId === 'string' && /^b[1-9]\d*$/i.test(rawBId.trim())) {
          const bId = rawBId.trim().toLowerCase();
          branchSet.add(bId);
          priorByBranch.set(bId, sanitizeObj(b));
        }
      }
    }
  }

  const compSet = new Set(complementary.map((c) => c.toLowerCase()));
  const normWin = winner && winner !== 'none' ? winner.toLowerCase() : 'none';
  const sortedBranches = [...branchSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const branchRecords = [];
  for (const bId of sortedBranches) {
    const prior = priorByBranch.get(bId) || null;
    let proposal = matrixByBranch.get(bId) || prior || null;
    const propAbs = path.join(methodsRoundDir, bId, 'proposal.json');
    const propSt = safeLstat(propAbs);
    if (propSt && !propSt.isSymbolicLink() && propSt.isFile()) {
      try {
        const p = JSON.parse(fs.readFileSync(propAbs, 'utf8'));
        if (isPlainObject(p)) proposal = sanitizeObj(p);
      } catch {
        /* ignore malformed branch proposal during harvest */
      }
    }

    let manifest = null;
    const manAbs = path.join(methodsRoundDir, bId, 'manifest.json');
    const manSt = safeLstat(manAbs);
    if (manSt && !manSt.isSymbolicLink() && manSt.isFile()) {
      try {
        const m = JSON.parse(fs.readFileSync(manAbs, 'utf8'));
        if (isPlainObject(m)) manifest = sanitizeObj(m);
      } catch {
        /* ignore */
      }
    }

    const priorHadUnfair = Boolean(prior && (prior.unfairGain === true || hasUnfairGainFlag(prior) || hasUnfairGainFlag(prior.metrics)));
    let metrics = isPlainObject(prior?.metrics) ? sanitizeObj(prior.metrics) : null;
    if (priorHadUnfair && metrics && !hasUnfairGainFlag(metrics)) {
      metrics = { ...metrics, fairnessAuditFailed: true };
    }
    const metAbs = path.join(rawRoundDir, bId, 'metrics.json');
    const metSt = safeLstat(metAbs);
    if (metSt) {
      if (metSt.isSymbolicLink() || !metSt.isFile()) {
        throw makeError('CORRUPT_RAW_METRICS', `Branch raw metrics "${metAbs}" cannot be a symbolic link or non-file.`);
      }
      let mt;
      try {
        mt = JSON.parse(fs.readFileSync(metAbs, 'utf8'));
      } catch (err) {
        throw makeError(
          'CORRUPT_RAW_METRICS',
          `Invalid JSON in branch raw metrics "${metAbs}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
      if (!isPlainObject(mt)) {
        throw makeError('CORRUPT_RAW_METRICS', `Branch raw metrics "${metAbs}" root must be a JSON object.`);
      }
      metrics = sanitizeObj(mt);
    }

    const primaryScore =
      metrics && typeof metrics.primary === 'number'
        ? metrics.primary
        : metrics && typeof metrics.primaryMetric === 'number'
          ? metrics.primaryMetric
          : metrics && typeof metrics.score === 'number'
            ? metrics.score
            : metrics
              ? (Object.values(metrics).find((v) => typeof v === 'number' && Number.isFinite(v)) ??
                (typeof prior?.primaryMetric === 'number' && Number.isFinite(prior.primaryMetric) ? prior.primaryMetric : null))
              : typeof prior?.primaryMetric === 'number' && Number.isFinite(prior.primaryMetric)
                ? prior.primaryMetric
                : null;

    const disposition =
      bId === normWin ? 'WINNER' : compSet.has(bId) ? 'COMPLEMENTARY_DONOR' : 'PRUNED_ELIMINATED';
    const dispositionReason =
      disposition === 'WINNER'
        ? 'Selected as round winning branch; pure source promoted flat into methods/rXX/.'
        : disposition === 'COMPLEMENTARY_DONOR'
          ? 'Backed up pure code (<=256KB) into hidden donors memory for future crossover; temporary branch folder deleted.'
          : 'Eliminated branch; code directory physically deleted while retaining full plain-text lineage record.';

    branchRecords.push({
      branchId: bId,
      topicId,
      round: roundNum,
      roundId,
      hasExplicitMeta: Boolean(proposal || manifest),
      layer: proposal?.layer || manifest?.layer ? String(proposal?.layer || manifest?.layer) : null,
      operator: proposal?.operator || manifest?.operator ? String(proposal?.operator || manifest?.operator) : null,
      modality: proposal?.modality || manifest?.modality ? String(proposal?.modality || manifest?.modality) : null,
      site: proposal?.site || manifest?.site ? String(proposal?.site || manifest?.site) : '',
      parent: proposal?.parent || manifest?.parent ? String(proposal?.parent || manifest?.parent) : null,
      dataParent: proposal?.dataParent || manifest?.dataParent || null,
      donors: Array.isArray(proposal?.donors) ? proposal.donors.map(String) : null,
      hypothesis: String(proposal?.hypothesis || '').slice(0, 600),
      counterfactual: String(proposal?.counterfactual || '').slice(0, 600),
      ...(Array.isArray(proposal?.strippedComponents) ? { strippedComponents: proposal.strippedComponents.map(String) } : {}),
      ...(proposal?.claimId ? { claimId: String(proposal.claimId) } : {}),
      ...(proposal?.ablationRole ? { ablationRole: String(proposal.ablationRole) } : {}),
      ...(proposal?.paperRowLabel ? { paperRowLabel: String(proposal.paperRowLabel) } : {}),
      ...(proposal?.rqLabel ? { rqLabel: String(proposal.rqLabel) } : {}),
      ...(typeof proposal?.costRatio === 'number' && Number.isFinite(proposal.costRatio) ? { costRatio: proposal.costRatio } : {}),
      primaryMetric: primaryScore,
      metrics: metrics || null,
      unfairGain: Boolean(priorTopUnfairGain || priorHadUnfair || hasUnfairGainFlag(metrics)),
      disposition,
      reason: dispositionReason,
    });
  }

  return { sortedBranches, branchRecords, priorWinner, priorComplementary, priorTopUnfairGain };
}

export function pruneRoundCore({
  cwd = process.cwd(),
  topic = 'T1',
  round = 1,
  winner = '',
  complementary = [],
  dryRun = false,
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  dryRun = parseStrictBoolFlag(dryRun, 'dry-run', false);

  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const project = projState.project;
  const topicId = validateTopicIdStrict(topic || project?.activeTopic || 'T1');
  const maxRounds = Number(project?.roundsPerTopic || 99);
  const { roundNum, roundId } = normalizePositiveRound(round, maxRounds);

  assertTopicNotConcluded(resolvedCwd, slug, topicId);
  if (isRoundSealedInProject(project, topicId, roundId)) {
    throw makeError(
      'ROUND_ALREADY_SEALED',
      `Cannot prune "${topicId}/${roundId}": round is already permanently sealed in project.json.`
    );
  }

  // Guard mounted read-only paths with bidirectional segment-boundary overlap
  const mountedList = Array.isArray(project?.mountedReadOnlyPaths) ? project.mountedReadOnlyPaths : [];
  const targetMethodRel = `work/topics/${topicId}/methods/${roundId}`;
  const targetExpRel = `work/experiments/${topicId}/${roundId}`;
  for (const m of mountedList) {
    if (pathsOverlapProtected(targetMethodRel, m) || pathsOverlapProtected(targetExpRel, m)) {
      throw makeError('NEVER_TOUCH_MOUNTED_READONLY', `Mounted read-only path "${m}" overlaps target round.`);
    }
  }

  const methodsRoundDir = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId);
  const expRoundDir = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId);
  const rawRoundDir = path.join(expRoundDir, 'raw');
  const artRoundDir = path.join(expRoundDir, 'artifacts');
  const donorsDir = donorsRootDirPath(resolvedCwd, topicId);

  // Strict lstatSync anti-symlink / anti-junction sweep BEFORE any copy or rmSync
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, methodsRoundDir, 'SYMLINK_FORBIDDEN_IN_GC');
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, expRoundDir, 'SYMLINK_FORBIDDEN_IN_GC');
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, donorsDir, 'SYMLINK_FORBIDDEN_IN_GC');

  const rawWinnerStr = String(winner ?? '').trim().toLowerCase();
  let effectiveWinner = '';
  if (rawWinnerStr === 'none') {
    effectiveWinner = 'none';
  } else if (rawWinnerStr) {
    effectiveWinner = validateBranchId(rawWinnerStr);
  } else {
    const topManifest = path.join(methodsRoundDir, 'manifest.json');
    const tmSt = safeLstat(topManifest);
    if (tmSt && tmSt.isFile()) {
      try {
        const tm = JSON.parse(fs.readFileSync(topManifest, 'utf8'));
        if (typeof tm?.selectedBranch === 'string' && /^b[1-9]\d*$/i.test(tm.selectedBranch.trim())) {
          effectiveWinner = tm.selectedBranch.trim().toLowerCase();
        }
      } catch {
        /* ignore */
      }
    }
  }

  const compIds = parseCsvList(complementary).map((b) => validateBranchId(b));
  const uniqueCompIds = [...new Set(compIds)];
  if (uniqueCompIds.length > MAX_COMPLEMENTARY_PER_ROUND) {
    throw makeError(
      'COMPLEMENTARY_LIMIT_EXCEEDED',
      `At most ${MAX_COMPLEMENTARY_PER_ROUND} complementary branches may be archived per round (got ${uniqueCompIds.length}).`
    );
  }

  const preHarvest = harvestRoundBranchesSnapshot({
    resolvedCwd,
    topicId,
    roundNum,
    roundId,
    winner: effectiveWinner || 'none',
    complementary: uniqueCompIds,
  });

  if (uniqueCompIds.length === 0 && preHarvest.priorComplementary.length > 0) {
    for (const pc of preHarvest.priorComplementary) {
      if (!uniqueCompIds.includes(pc)) uniqueCompIds.push(pc);
    }
  }
  if (!effectiveWinner && preHarvest.priorWinner) {
    effectiveWinner = preHarvest.priorWinner;
  }
  if (!effectiveWinner) {
    if (preHarvest.sortedBranches.length === 1 && !uniqueCompIds.includes(preHarvest.sortedBranches[0])) {
      effectiveWinner = preHarvest.sortedBranches[0];
    } else if (preHarvest.sortedBranches.length >= 2) {
      throw makeError(
        'MISSING_WINNER_BRANCH',
        `Multiple branches (${preHarvest.sortedBranches.join(', ')}) exist in "${topicId}/${roundId}"; pass --winner <b1..bk|none> explicitly before pruning.`
      );
    } else {
      effectiveWinner = 'none';
    }
  }

  if (effectiveWinner !== 'none' && uniqueCompIds.includes(effectiveWinner)) {
    throw makeError(
      'WINNER_IN_COMPLEMENTARY',
      `Winning branch "${effectiveWinner}" is already promoted to methods/${roundId}/ and must not be duplicated in --complementary.`
    );
  }

  const needsReharvest =
    (effectiveWinner !== 'none' && preHarvest.branchRecords.every((b) => b.disposition !== 'WINNER')) ||
    uniqueCompIds.some((c) => preHarvest.branchRecords.find((b) => b.branchId === c)?.disposition !== 'COMPLEMENTARY_DONOR');
  const { sortedBranches, branchRecords } = needsReharvest
    ? harvestRoundBranchesSnapshot({
        resolvedCwd,
        topicId,
        roundNum,
        roundId,
        winner: effectiveWinner,
        complementary: uniqueCompIds,
      })
    : preHarvest;

  if (effectiveWinner !== 'none' && !sortedBranches.includes(effectiveWinner)) {
    throw makeError(
      'UNKNOWN_WINNER_BRANCH',
      `Winner branch "${effectiveWinner}" was not found under methods/${roundId}/ or experiments/${topicId}/${roundId}/raw/.`
    );
  }
  for (const cId of uniqueCompIds) {
    if (!sortedBranches.includes(cId)) {
      throw makeError('UNKNOWN_COMPLEMENTARY_BRANCH', `Complementary branch "${cId}" was not found in ${topicId}/${roundId}.`);
    }
  }

  // Block post-hoc per-sample oracle envelope across branch & top-level raw metrics before any promotion
  for (const bRec of branchRecords) {
    if (hasForbiddenEnvelopeFlag(bRec.metrics)) {
      throw makeError('POST_HOC_ENVELOPE_FORBIDDEN', `Branch "${bRec.branchId}" metrics contain forbidden post-hoc per-sample envelope.`);
    }
  }
  const existingTopMetricsAbs = path.join(rawRoundDir, 'metrics.json');
  const topMetSt = safeLstat(existingTopMetricsAbs);
  if (topMetSt) {
    if (topMetSt.isSymbolicLink() || !topMetSt.isFile()) {
      throw makeError('CORRUPT_RAW_METRICS', `On-disk "${existingTopMetricsAbs}" cannot be a symbolic link or non-file.`);
    }
    let topParsed;
    try {
      topParsed = JSON.parse(fs.readFileSync(existingTopMetricsAbs, 'utf8'));
    } catch (err) {
      throw makeError(
        'CORRUPT_RAW_METRICS',
        `Invalid JSON in "${existingTopMetricsAbs}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
    if (!isPlainObject(topParsed)) {
      throw makeError('CORRUPT_RAW_METRICS', `On-disk "${existingTopMetricsAbs}" root must be a JSON object.`);
    }
    if (hasForbiddenEnvelopeFlag(topParsed)) {
      throw makeError('POST_HOC_ENVELOPE_FORBIDDEN', `On-disk "${topicId}/${roundId}/raw/metrics.json" contains forbidden post-hoc per-sample envelope.`);
    }
  }

  const nowIso = new Date().toISOString();
  const promotedFiles = [];
  const backedUpDonors = [];
  const deletedBranchDirs = [];
  const purgedHeavyFiles = [];
  let reclaimedBytes = 0;

  // Step 1: Write compact `branches-summary.json` (<=64KB) & promote winner `metrics.json` -> `raw/metrics.json`
  const summaryRel = `work/experiments/${topicId}/${roundId}/raw/branches-summary.json`;
  const summaryAbs = path.join(rawRoundDir, 'branches-summary.json');
  let summaryPayload = {
    schemaVersion: '1.3',
    topicId,
    round: roundNum,
    roundId,
    winner: effectiveWinner,
    complementary: uniqueCompIds,
    branchCount: branchRecords.length,
    branches: branchRecords,
    prunedAt: nowIso,
  };
  let serializedSummary = JSON.stringify(summaryPayload, null, 2);
  if (Buffer.byteLength(serializedSummary, 'utf8') > MAX_BRANCHES_SUMMARY_BYTES) {
    summaryPayload = {
      ...summaryPayload,
      branches: branchRecords.map((b) => ({
        ...b,
        hypothesis: String(b.hypothesis || '').slice(0, 160),
        counterfactual: String(b.counterfactual || '').slice(0, 160),
        metrics:
          b.primaryMetric !== null || isPlainObject(b.metrics)
            ? {
                ...(b.primaryMetric !== null ? { primary: b.primaryMetric } : {}),
                ...(b.metrics?.n_test !== undefined ? { n_test: b.metrics.n_test } : {}),
                ...(b.metrics?.test_ids_sha256 !== undefined ? { test_ids_sha256: b.metrics.test_ids_sha256 } : {}),
                ...(b.unfairGain === true || hasUnfairGainFlag(b) || hasUnfairGainFlag(b.metrics) ? { fairnessAuditFailed: true } : {}),
              }
            : null,
      })),
    };
    serializedSummary = JSON.stringify(summaryPayload, null, 2);
  }
  if (Buffer.byteLength(serializedSummary, 'utf8') > MAX_BRANCHES_SUMMARY_BYTES) {
    throw makeError('BRANCHES_SUMMARY_OVERSIZED', `branches-summary.json exceeds 64KB cap.`);
  }

  if (!dryRun && (sortedBranches.length > 0 || !fs.existsSync(summaryAbs))) {
    atomicWriteJson(summaryAbs, summaryPayload);
  }

  if (effectiveWinner !== 'none') {
    const winMetricsAbs = path.join(rawRoundDir, effectiveWinner, 'metrics.json');
    const topMetricsAbs = path.join(rawRoundDir, 'metrics.json');
    if (fs.existsSync(winMetricsAbs)) {
      const winMetBuf = fs.readFileSync(winMetricsAbs);
      if (winMetBuf.length <= MAX_RAW_OR_METHOD_FILE_BYTES && !isBinaryContentBuffer(winMetBuf)) {
        if (!dryRun) {
          fs.mkdirSync(rawRoundDir, { recursive: true });
          fs.writeFileSync(topMetricsAbs, winMetBuf);
        }
        promotedFiles.push(`work/experiments/${topicId}/${roundId}/raw/metrics.json`);
      }
    }
    const winSmokeAbs = path.join(rawRoundDir, effectiveWinner, 'smoke.json');
    const topSmokeAbs = path.join(rawRoundDir, 'smoke.json');
    if (fs.existsSync(winSmokeAbs) && !fs.existsSync(topSmokeAbs)) {
      const smBuf = fs.readFileSync(winSmokeAbs);
      if (smBuf.length <= MAX_RAW_OR_METHOD_FILE_BYTES && !isBinaryContentBuffer(smBuf)) {
        if (!dryRun) fs.writeFileSync(topSmokeAbs, smBuf);
      }
    }
  }

  // Step 2a: Promote `--winner` pure text source & lightweight config flat into `work/topics/<T>/methods/rXX/`
  if (effectiveWinner !== 'none') {
    const winMethodDir = path.join(methodsRoundDir, effectiveWinner);
    if (fs.existsSync(winMethodDir)) {
      const winFiles = collectTreeFilesNoSymlink(winMethodDir);
      for (const f of winFiles) {
        if (HEAVY_OR_BINARY_EXT_RE.test(f.name) || f.size > MAX_RAW_OR_METHOD_FILE_BYTES) continue;
        const buf = fs.readFileSync(f.full);
        if (isBinaryContentBuffer(buf)) continue;
        const flatRel = f.rel.includes('/') ? f.rel.replace(/\//g, '__') : f.rel;
        const dstAbs = path.join(methodsRoundDir, flatRel);
        if (!dryRun) {
          fs.mkdirSync(methodsRoundDir, { recursive: true });
          fs.writeFileSync(dstAbs, buf);
        }
        promotedFiles.push(`work/topics/${topicId}/methods/${roundId}/${flatRel}`);
      }
    }
    const topManAbs = path.join(methodsRoundDir, 'manifest.json');
    let mergedManifest = {
      schemaVersion: '1.3',
      topic: topicId,
      round: roundId,
      selectedBranch: effectiveWinner,
      prunedAt: nowIso,
    };
    if (fs.existsSync(topManAbs)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(topManAbs, 'utf8'));
        if (isPlainObject(parsed)) {
          mergedManifest = { ...sanitizeObj(parsed), selectedBranch: effectiveWinner, prunedAt: nowIso };
        }
      } catch {
        /* overwrite malformed manifest */
      }
    }
    if (!dryRun) {
      atomicWriteJson(topManAbs, mergedManifest);
    }
  }

  // Step 2b: Back up `--complementary` pure-code small files (<=256KB, zero binaries) to hidden `donors/<T>-<rXX>-<bId>/` (idempotent if already backed up)
  for (const cId of uniqueCompIds) {
    const compMethodDir = path.join(methodsRoundDir, cId);
    const donorId = `${topicId}-${roundId}-${cId}`;
    const dstDonorDir = path.join(donorsDir, donorId);
    const textFiles = [];
    let totalDonorBytes = 0;
    let sawBinaryOnly = false;

    if (fs.existsSync(compMethodDir)) {
      const files = collectTreeFilesNoSymlink(compMethodDir);
      for (const f of files) {
        if (HEAVY_OR_BINARY_EXT_RE.test(f.name)) {
          sawBinaryOnly = true;
          continue;
        }
        const buf = fs.readFileSync(f.full);
        if (isBinaryContentBuffer(buf)) {
          sawBinaryOnly = true;
          continue;
        }
        totalDonorBytes += buf.length;
        if (totalDonorBytes > MAX_DONOR_BACKUP_BYTES) {
          throw makeError(
            'DONOR_SIZE_LIMIT_EXCEEDED',
            `Complementary donor "${donorId}" pure-code files exceed 256KB limit (${totalDonorBytes} bytes).`
          );
        }
        textFiles.push({ rel: f.rel, buf });
      }

      if (textFiles.length === 0 && sawBinaryOnly) {
        throw makeError(
          'DONOR_BINARY_FORBIDDEN',
          `Complementary donor "${donorId}" contains binary/weight files with zero pure-code text files.`
        );
      }

      if (!dryRun) {
        fs.rmSync(dstDonorDir, { recursive: true, force: true });
        fs.mkdirSync(dstDonorDir, { recursive: true });
        for (const tf of textFiles) {
          const outAbs = path.join(dstDonorDir, tf.rel);
          fs.mkdirSync(path.dirname(outAbs), { recursive: true });
          fs.writeFileSync(outAbs, tf.buf);
        }
      }
      backedUpDonors.push({
        donorId,
        branchId: cId,
        bytes: totalDonorBytes,
        fileCount: textFiles.length,
        donorRelPath: `.${slug}/memory/topics/${topicId}/donors/${donorId}`,
      });
    } else if (fs.existsSync(dstDonorDir)) {
      // Idempotent second-pass preservation (`prune-round` -> `memory record-round`): retain existing verified pure-code backup
      const existingFiles = collectTreeFilesNoSymlink(dstDonorDir);
      for (const f of existingFiles) {
        const buf = fs.readFileSync(f.full);
        if (HEAVY_OR_BINARY_EXT_RE.test(f.name) || isBinaryContentBuffer(buf)) {
          throw makeError('DONOR_BINARY_FORBIDDEN', `Existing donor directory "${donorId}" contains forbidden binary/weight file "${f.rel}".`);
        }
        totalDonorBytes += buf.length;
        if (totalDonorBytes > MAX_DONOR_BACKUP_BYTES) {
          throw makeError('DONOR_SIZE_LIMIT_EXCEEDED', `Existing donor "${donorId}" exceeds 256KB limit (${totalDonorBytes} bytes).`);
        }
      }
      backedUpDonors.push({
        donorId,
        branchId: cId,
        bytes: totalDonorBytes,
        fileCount: existingFiles.length,
        donorRelPath: `.${slug}/memory/topics/${topicId}/donors/${donorId}`,
      });
    } else {
      if (!dryRun) {
        fs.mkdirSync(dstDonorDir, { recursive: true });
      }
      backedUpDonors.push({
        donorId,
        branchId: cId,
        bytes: 0,
        fileCount: 0,
        donorRelPath: `.${slug}/memory/topics/${topicId}/donors/${donorId}`,
      });
    }
  }

  // Enforce donor pool cap <= 6 under `.eureka-research-swarm/memory/topics/<T>/donors/`
  if (!dryRun && fs.existsSync(donorsDir)) {
    const donorEntries = fs
      .readdirSync(donorsDir, { withFileTypes: true })
      .filter((e) => !e.isSymbolicLink() && e.isDirectory())
      .map((e) => {
        const full = path.join(donorsDir, e.name);
        return { name: e.name, full, mtimeMs: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
    while (donorEntries.length > MAX_COMPLEMENTARY_POOL_SIZE) {
      const oldest = donorEntries.shift();
      fs.rmSync(oldest.full, { recursive: true, force: true });
    }
  }

  // Step 3: Physically delete ALL subdirectories (`b1..bk`, `b0`, `b_leftover`, `b_failed`, `branch*`, etc.) under `methods/rXX/` and `raw/`
  for (const [parentAbs, relBase] of [
    [methodsRoundDir, `work/topics/${topicId}/methods/${roundId}`],
    [rawRoundDir, `work/experiments/${topicId}/${roundId}/raw`],
  ]) {
    if (!fs.existsSync(parentAbs)) continue;
    for (const entry of fs.readdirSync(parentAbs, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const target = path.join(parentAbs, entry.name);
        reclaimedBytes += treeTotalBytesNoSymlink(target);
        if (!dryRun) {
          fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        }
        deletedBranchDirs.push(`${relBase}/${entry.name}`);
      }
    }
  }

  // Step 4a: Unconditionally wipe ALL files & subdirectories under `work/experiments/<T>/rXX/artifacts/**`
  if (fs.existsSync(artRoundDir)) {
    for (const entry of fs.readdirSync(artRoundDir, { withFileTypes: true })) {
      const target = path.join(artRoundDir, entry.name);
      reclaimedBytes += treeTotalBytesNoSymlink(target);
      if (!dryRun) {
        fs.rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      }
      purgedHeavyFiles.push(`work/experiments/${topicId}/${roundId}/artifacts/${entry.name}`);
    }
  }

  // Step 4b: Sweep `raw/**` and `methods/rXX/**` for any residual weight/binary extension or >512KB file
  for (const [scanRoot, relPrefix] of [
    [rawRoundDir, `work/experiments/${topicId}/${roundId}/raw`],
    [methodsRoundDir, `work/topics/${topicId}/methods/${roundId}`],
  ]) {
    if (!fs.existsSync(scanRoot)) continue;
    for (const f of collectTreeFilesNoSymlink(scanRoot)) {
      if (HEAVY_OR_BINARY_EXT_RE.test(f.name) || f.size > MAX_RAW_OR_METHOD_FILE_BYTES) {
        reclaimedBytes += f.size;
        if (!dryRun) {
          fs.rmSync(f.full, { force: true });
        }
        purgedHeavyFiles.push(`${relPrefix}/${f.rel}`);
      }
    }
  }

  return {
    ok: true,
    dryRun: Boolean(dryRun),
    topicId,
    round: roundNum,
    roundId,
    winner: effectiveWinner,
    complementary: uniqueCompIds,
    branchesSummaryPath: summaryRel,
    promotedFiles,
    backedUpDonors,
    deletedBranchDirs,
    purgedHeavyFiles,
    reclaimedBytes,
    reclaimedGb: Number((reclaimedBytes / 1024 ** 3).toFixed(6)),
  };
}

// ============================================================================
// 5. Experience Board, Candidates/Events Append & Adaptive 5-Type Checklist
// ============================================================================

export function validateExperienceItemsPreWrite(resolvedCwd, newItems = [], allowPromotedRoundRawRef = '') {
  const realBase = resolveDeepestRealPath(resolvedCwd);
  const normalized = [];
  for (const rawItem of newItems) {
    if (!isPlainObject(rawItem)) {
      throw makeError('INVALID_EXPERIENCE_ITEM', 'Each experience item must be a JSON object.');
    }
    const id = rawItem.id !== undefined && rawItem.id !== null ? String(rawItem.id).trim() : '';
    const status = String(rawItem.status || '').trim().toLowerCase();
    if (!VALID_EXPERIENCE_STATUSES.has(status)) {
      throw makeError(
        'INVALID_EXPERIENCE_STATUS',
        `Experience status must be supported, challenged, or unverified (got "${rawItem.status}").`
      );
    }
    const factKind = String(rawItem.factKind || 'measured').trim().toLowerCase();
    const scope = String(rawItem.scope || '').trim();
    const claim = String(rawItem.claim || rawItem.summary || '').trim();
    if (!claim) {
      throw makeError('MISSING_EXPERIENCE_CLAIM', 'Experience item requires non-empty "claim" or "summary".');
    }
    const refs = parseCsvList(rawItem.evidenceRefs || rawItem.evidence || []);
    if (status === 'supported' || status === 'challenged') {
      if (!scope) {
        throw makeError('MISSING_EXPERIENCE_SCOPE', `Experience item (${status}) requires non-empty "scope".`);
      }
      if (refs.length === 0) {
        throw makeError(
          'MISSING_EXPERIENCE_EVIDENCE',
          `Experience item (${status}) requires at least one on-disk "evidenceRefs" path.`
        );
      }
      for (const ref of refs) {
        const normRefPosix = String(ref).replace(/\\/g, '/').replace(/^\/+/, '');
        if (allowPromotedRoundRawRef && normRefPosix === allowPromotedRoundRawRef) {
          continue;
        }
        const absRef = resolveDeepestRealPath(path.resolve(realBase, ref));
        const rel = path.relative(realBase, absRef);
        if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel)) {
          throw makeError('OUTSIDE_WORKSPACE_PATH', `Experience evidenceRef "${ref}" escapes workspace.`);
        }
        const st = safeLstat(absRef);
        if (!st || st.isSymbolicLink() || (!st.isFile() && !st.isDirectory())) {
          throw makeError(
            'MISSING_EXPERIENCE_EVIDENCE',
            `Experience evidenceRef "${ref}" does not exist on disk (hallucinated evidenceRefs are forbidden).`
          );
        }
      }
    }
    normalized.push({
      ...(id ? { id } : {}),
      status,
      factKind,
      scope: scope || 'unscoped-hypothesis',
      claim,
      evidenceRefs: refs,
    });
  }
  return normalized;
}

export function publishExperienceBoard({
  resolvedCwd,
  topicId,
  roundId,
  prevRevision = 0,
  champion,
  complementaryArchive = [],
  newItems = [],
}) {
  const boardAbs = experienceBoardFilePath(resolvedCwd, topicId);
  const metaJsonAbs = path.join(path.dirname(boardAbs), 'experience-items.json');

  let storedItems = [];
  if (fs.existsSync(metaJsonAbs)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(metaJsonAbs, 'utf8'));
      if (Array.isArray(parsed)) storedItems = parsed.filter(isPlainObject).map(sanitizeObj);
    } catch {
      storedItems = [];
    }
  }

  const validated = validateExperienceItemsPreWrite(resolvedCwd, newItems);
  const nowIso = new Date().toISOString();
  for (const item of validated) {
    const entry = {
      ...(item.id ? { id: item.id } : {}),
      roundId,
      status: item.status,
      factKind: item.factKind,
      scope: item.scope,
      claim: item.claim,
      evidenceRefs: item.evidenceRefs,
      recordedAt: nowIso,
    };
    if (item.id) {
      const prevIdx = storedItems.findIndex((x) => x.id === item.id);
      if (prevIdx >= 0) storedItems[prevIdx] = entry;
      else storedItems.push(entry);
    } else {
      storedItems.push(entry);
    }
  }

  const nextRevision = Number(prevRevision || 0) + 1;
  atomicWriteJson(metaJsonAbs, storedItems);

  const renderSection = (targetStatus) => {
    const matching = storedItems.filter((x) => x.status === targetStatus);
    if (matching.length === 0) return ['- (none recorded yet)'];
    return matching.map(
      (x) =>
        `- **[${x.id ? `${x.id} · ` : ''}${x.roundId} · ${x.factKind}]** ${x.claim} *(scope: ${x.scope}${x.evidenceRefs.length ? `; refs: ${x.evidenceRefs.join(', ')}` : ''})*`
    );
  };

  const champLine = champion
    ? `${champion.roundId} (metric=${champion.primaryMetric ?? '-'}, site=${champion.site || '-'})`
    : 'none';
  const donorLine =
    complementaryArchive.length > 0
      ? complementaryArchive.map((d) => `${d.donorId}(${d.site || d.operator})`).join(', ')
      : 'none';

  const bodyLines = [
    `# Topic ${topicId} Single-Writer Experience Board`,
    '',
    `- **Revision**: \`${nextRevision}\` | **Champion**: \`${champLine}\` | **Complementary Donors**: \`${donorLine}\``,
    '',
    '## 1. Supported Empirical Findings (`supported`)',
    ...renderSection('supported'),
    '',
    '## 2. Challenged or Falsified Hypotheses (`challenged`)',
    ...renderSection('challenged'),
    '',
    '## 3. Open / Unverified Questions (`unverified`)',
    ...renderSection('unverified'),
    '',
  ];
  const markdown = bodyLines.join('\n');
  const sha256 = crypto.createHash('sha256').update(markdown, 'utf8').digest('hex');
  fs.mkdirSync(path.dirname(boardAbs), { recursive: true });
  fs.writeFileSync(boardAbs, markdown, 'utf8');

  return {
    experienceRevision: nextRevision,
    experienceSha256: sha256,
    boardPath: boardAbs,
    itemCount: storedItems.length,
    items: storedItems,
  };
}

export function evaluateAdaptiveChecklist({
  contributionType = null,
  checklist = {},
  noveltyStatus = {},
  reproPassed = false,
  champion = null,
} = {}) {
  const noveltyOk = ['CLEAR', 'OVERLAP_ADDED_BASELINE'].includes(String(noveltyStatus?.latest || ''));
  const boolRepro = Boolean(reproPassed);

  if (!contributionType) {
    const missingItems = [];
    if (!checklist.beatSota) missingItems.push('beatSota');
    if (!checklist.leanDown) missingItems.push('leanDown');
    if (!checklist.ablation) missingItems.push('ablation');
    if (!checklist.stress) missingItems.push('stress');
    if (!checklist.scaling) missingItems.push('scaling');
    if (!checklist.multiseed) missingItems.push('multiseed');
    if (!noveltyOk) missingItems.push('noveltyClear');
    return {
      contributionType: null,
      missingItems,
      readyForSucceeded: Boolean(checklist.beatSota && checklist.ablation && checklist.multiseed && noveltyOk && boolRepro),
    };
  }

  const cType = normalizeContributionType(contributionType);
  const champMetrics = isPlainObject(champion?.metrics) ? champion.metrics : {};

  const bridgeSpecs = {
    theory: [
      {
        id: 'formalProofOrCounterexample',
        description: 'Formal proof verification or constructive counterexample check (no neural module stripping forced)',
        satisfied: Boolean(
          checklist.formalProofOrCounterexample ||
            checklist.proofVerified ||
            checklist.beatSota ||
            champMetrics.proofVerified === true ||
            champMetrics.counterexampleVerified === true
        ),
      },
      {
        id: 'assumptionTightness',
        description: 'Tightness of assumptions / necessity boundary when relaxing each premise',
        satisfied: Boolean(
          checklist.assumptionTightness || checklist.stress || checklist.scaling || champMetrics.assumptionTightness === true
        ),
      },
      { id: 'noveltyClear', description: '5-channel novelty & prior theorem check', satisfied: noveltyOk },
      { id: 'reproPassed', description: 'Independent proof / mechanized script verification', satisfied: boolRepro },
    ],
    systems: [
      { id: 'beatSota', description: 'Beats open-source system baseline under matched hardware', satisfied: Boolean(checklist.beatSota) },
      {
        id: 'p99TailLatency',
        description: 'P99 tail-latency & memory/CPU overhead accounting',
        satisfied: Boolean(
          checklist.p99TailLatency ||
            checklist.leanDown ||
            typeof champMetrics.p99 === 'number' ||
            typeof champMetrics.p99LatencyMs === 'number' ||
            typeof champMetrics.latencyNs === 'number'
        ),
      },
      {
        id: 'throughputScaling',
        description: 'Concurrency / data scale throughput curve',
        satisfied: Boolean(checklist.throughputScaling || checklist.scaling),
      },
      {
        id: 'loadInversionBoundary',
        description: 'High-skew / burst contention load-inversion boundary test',
        satisfied: Boolean(checklist.loadInversionBoundary || checklist.stress),
      },
      { id: 'multiseed', description: 'Multi-run variance stability', satisfied: Boolean(checklist.multiseed) },
      { id: 'noveltyClear', description: '5-channel novelty verification', satisfied: noveltyOk },
      { id: 'reproPassed', description: 'Clean-room reproduction', satisfied: boolRepro },
    ],
    data: [
      { id: 'beatSota', description: 'Downstream gain on locked canonical test split', satisfied: Boolean(checklist.beatSota) },
      {
        id: 'matchedRandomControl',
        description: 'Equal-budget random intervention / v0 base pipeline control',
        satisfied: Boolean(checklist.matchedRandomControl || checklist.ablation),
      },
      {
        id: 'rareSubgroupCollateral',
        description: 'A3 rare/tail subgroup collateral damage audit (no cherry-picking via hard-sample drop)',
        satisfied: Boolean(
          checklist.rareSubgroupCollateral ||
            checklist.stress ||
            typeof champMetrics.worstSlice === 'number' ||
            typeof champMetrics.rareSubgroupScore === 'number'
        ),
      },
      { id: 'multiseed', description: 'Multi-seed downstream stability', satisfied: Boolean(checklist.multiseed) },
      { id: 'noveltyClear', description: '5-channel novelty verification', satisfied: noveltyOk },
      { id: 'reproPassed', description: 'Clean-room pipeline reproduction', satisfied: boolRepro },
    ],
    benchmark: [
      {
        id: 'shortcutProbeQ2',
        description: 'Q2 key-input removal & paraphrase anti-shortcut diagnostic probe',
        satisfied: Boolean(checklist.shortcutProbeQ2 || checklist.ablation || champMetrics.shortcutProbePassed === true),
      },
      {
        id: 'rankingStability',
        description: 'Cross-seed / weakest-slice model ranking stability & discriminative spread',
        satisfied: Boolean(checklist.rankingStability || (checklist.multiseed && (checklist.scaling || checklist.stress))),
      },
      { id: 'noveltyClear', description: '5-channel benchmark novelty verification', satisfied: noveltyOk },
      { id: 'reproPassed', description: 'Clean-room evaluation harness reproduction', satisfied: boolRepro },
    ],
    'learning-method': [
      { id: 'beatSota', description: 'Beats E1 Enhanced Baseline on locked test split', satisfied: Boolean(checklist.beatSota) },
      { id: 'leanDown', description: 'Complexity / overhead Occam razor check', satisfied: Boolean(checklist.leanDown) },
      {
        id: 'competitiveAblation',
        description: 'A1/A2 competing-explanation discriminative ablation',
        satisfied: Boolean(checklist.competitiveAblation || checklist.ablation),
      },
      { id: 'stress', description: 'Distribution shift / worst-slice stress boundary', satisfied: Boolean(checklist.stress) },
      { id: 'multiseed', description: 'Multi-seed statistical verification (>=3 seeds)', satisfied: Boolean(checklist.multiseed) },
      { id: 'noveltyClear', description: '5-channel novelty verification', satisfied: noveltyOk },
      { id: 'reproPassed', description: 'Clean-room reproduction', satisfied: boolRepro },
    ],
  };

  const requiredChecks = bridgeSpecs[cType];
  const missingItems = requiredChecks.filter((c) => !c.satisfied).map((c) => c.id);
  return {
    contributionType: cType,
    requiredChecks,
    missingItems,
    readyForSucceeded: missingItems.length === 0,
  };
}

// `computeExplorationBalanceAdvisor` is consolidated in Layer-1 `./lib-epistemic-design.mjs` (SSOT) and re-exported above.

function refreshBlackboardExplorationAdvisor(resolvedCwd, slug, topicId, bb) {
  const topicMemDir = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId);
  const portPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'portfolio.json');
  let rounds = [];
  let candidates = [];
  let portfolio = null;
  try {
    rounds = readJsonLinesSafe(path.join(topicMemDir, 'rounds.jsonl'), 'CORRUPT_ROUNDS_JSONL');
  } catch {
    rounds = [];
  }
  try {
    candidates = readJsonLinesSafe(candidatesFilePath(resolvedCwd, topicId), 'CORRUPT_CANDIDATES_JSONL');
  } catch {
    candidates = [];
  }
  try {
    const pSt = safeLstat(portPath);
    if (pSt && !pSt.isSymbolicLink() && pSt.isFile()) {
      const parsed = JSON.parse(fs.readFileSync(portPath, 'utf8'));
      if (isPlainObject(parsed)) portfolio = sanitizeObj(parsed);
    }
  } catch {
    portfolio = null;
  }
  const advisor = computeExplorationBalanceAdvisor({
    topicId,
    blackboard: bb,
    rounds,
    candidates,
    portfolio,
  });
  bb.explorationAdvisor = advisor;
  return advisor;
}

// ============================================================================
// 6. Dream-RSI Historical Replay (`memoryReplay`) & Lineage Export (DP-4)
// ============================================================================

function chooseBlindSubset(policyName, roundActions, knownParentScores, higherIsBetter, roundBudget) {
  // Strictly blind to current/future round scores! Uses ONLY pre-run attributes + prior rounds' parent scores.
  const annotated = roundActions.map((act, idx) => {
    const cost = parseRationalBigInt(`${act.costNum}/${act.costDen}`);
    const pScore = knownParentScores.has(act.parent) ? knownParentScores.get(act.parent) : 0;
    return { act, idx, cost, pScore };
  });

  if (policyName === 'cost_ascending') {
    annotated.sort((a, b) => compareRationalBigInt(a.cost, b.cost) || a.idx - b.idx);
  } else if (policyName === 'best_parent') {
    annotated.sort((a, b) => {
      const diff = higherIsBetter ? b.pScore - a.pScore : a.pScore - b.pScore;
      if (diff !== 0) return diff;
      return compareRationalBigInt(a.cost, b.cost) || a.idx - b.idx;
    });
  } else if (policyName === 'balanced_complement') {
    // Interleave data vs algorithm axes & distinct operators first
    const picked = [];
    const remaining = [...annotated];
    const usedAxes = new Set();
    const usedOps = new Set();
    while (remaining.length > 0) {
      let bestPos = 0;
      let bestRank = -1;
      for (let i = 0; i < remaining.length; i++) {
        const item = remaining[i];
        const noveltyBonus = (!usedAxes.has(item.act.axis) ? 2 : 0) + (!usedOps.has(item.act.operator) ? 1 : 0);
        if (noveltyBonus > bestRank) {
          bestRank = noveltyBonus;
          bestPos = i;
        }
      }
      const [chosen] = remaining.splice(bestPos, 1);
      usedAxes.add(chosen.act.axis);
      usedOps.add(chosen.act.operator);
      picked.push(chosen);
    }
    annotated.splice(0, annotated.length, ...picked);
  }

  const selected = [];
  let spent = reduceRationalBigInt(0n, 1n);
  for (const item of annotated) {
    const nextSpent = addRationalBigInt(spent, item.cost);
    if (roundBudget === null || compareRationalBigInt(nextSpent, roundBudget) <= 0 || selected.length === 0) {
      if (roundBudget !== null && compareRationalBigInt(nextSpent, roundBudget) > 0) continue;
      selected.push(item.act);
      spent = nextSpent;
    }
  }
  return { selected, spent };
}

export function memoryReplay({
  cwd = process.cwd(),
  topic = 'T1',
  budget,
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realBase = resolveDeepestRealPath(resolvedCwd);
  const topicId = validateTopicIdStrict(topic);

  const bbPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  if (!fs.existsSync(bbPath)) {
    throw makeError('UNKNOWN_TOPIC', `Topic "${topicId}" is not initialized in memory.`);
  }
  const bb = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
  const higherIsBetter = bb.higherIsBetter !== false;
  const baseScore = typeof bb.bestOpenSota?.primaryMetric === 'number' ? bb.bestOpenSota.primaryMetric : 0;

  const rawEvents = readJsonLinesSafe(eventsFilePath(resolvedCwd, topicId), 'CORRUPT_EVENTS_JSONL');
  const roundsPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'rounds.jsonl');
  const rawRounds = readJsonLinesSafe(roundsPath, 'CORRUPT_ROUNDS_JSONL');

  // Validate 100% real empirical provenance on all events (zero hallucination / simulated scores, confined inside workspace)
  for (const ev of rawEvents) {
    if (ev.source !== 'real' || ev.status !== 'completed' || typeof ev.score !== 'number' || !Number.isFinite(ev.score)) {
      throw makeError(
        'UNVERIFIED_REPLAY_OBSERVATION',
        `Replay event "${ev.eventId || ev.roundId}" violates real-only observation rule (source="${ev.source}", status="${ev.status}").`
      );
    }
    if (Array.isArray(ev.evidenceRefs) && ev.evidenceRefs.length > 0) {
      for (const ref of ev.evidenceRefs) {
        const rawRef = String(ref ?? '').trim();
        if (!rawRef || rawRef.includes('\0') || hasWindowsAdsStream(rawRef)) {
          throw makeError('OUTSIDE_WORKSPACE_PATH', `Replay evidenceRef "${ref}" is invalid or uses NTFS ADS.`);
        }
        const absRef = resolveDeepestRealPath(path.resolve(realBase, rawRef));
        const relRef = path.relative(realBase, absRef);
        if (!relRef || relRef === '..' || relRef.startsWith(`..${path.sep}`) || relRef.startsWith('../') || path.isAbsolute(relRef) || /^[a-zA-Z]:/.test(relRef)) {
          throw makeError('OUTSIDE_WORKSPACE_PATH', `Replay evidenceRef "${ref}" escapes workspace "${resolvedCwd}".`);
        }
        assertNoSymlinksAlongOrInside(resolvedCwd, realBase, absRef, 'UNVERIFIED_REPLAY_OBSERVATION');
        const st = safeLstat(absRef);
        if (!st || st.isSymbolicLink() || (!st.isFile() && !st.isDirectory())) {
          throw makeError(
            'UNVERIFIED_REPLAY_OBSERVATION',
            `Replay event "${ev.eventId || ev.roundId}" references missing on-disk evidence "${ref}".`
          );
        }
      }
    }
  }

  // Merge fallback view for rounds recorded without events.jsonl
  const coveredRounds = new Set(rawEvents.map((e) => Number(e.round)));
  const allObservations = [...rawEvents];
  for (const r of rawRounds) {
    if (coveredRounds.has(Number(r.round)) || typeof r.primaryMetric !== 'number') continue;
    allObservations.push({
      eventId: `${topicId}-${r.roundId}-main`,
      topicId,
      round: Number(r.round),
      roundId: r.roundId,
      roundMode: r.roundMode || 'search',
      groupId: r.groupId || 'g1',
      branchId: r.selectedBranch || 'b1',
      source: 'real',
      status: 'completed',
      axis: r.modality === 'data-pipeline' ? 'data' : 'algorithm',
      operator: r.operator || 'local_mutation',
      parent: r.parent || 'R0',
      parentType: (r.parent || 'R0') === 'R0' ? 'baseline' : 'champion',
      costTier: 'medium',
      costNum: '1',
      costDen: '1',
      score: r.primaryMetric,
      beatSota: Boolean(r.beatSota),
      evidenceRefs: [],
    });
  }

  // Pool same-generation prior topic real observations when current topic has < 3 distinct rounds
  const localDistinctRounds = [...new Set(allObservations.map((o) => Number(o.round)).filter((n) => n >= 1))].sort((a, b) => a - b);
  if (localDistinctRounds.length < 3) {
    try {
      const portPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'portfolio.json');
      const pSt = safeLstat(portPath);
      const port = pSt && !pSt.isSymbolicLink() && pSt.isFile() ? JSON.parse(fs.readFileSync(portPath, 'utf8')) : null;
      const pTopics = Array.isArray(port?.topics) ? port.topics.filter(isPlainObject) : [];
      const curEntry = pTopics.find((t) => t.topicId === topicId);
      const curGen = String(bb.archGeneration || curEntry?.archGeneration || 'G1').trim().toUpperCase() || 'G1';
      let pseudoRoundCursor = 1;
      const priorObs = [];
      for (const sib of pTopics) {
        const sId = String(sib.topicId || '').trim();
        if (!sId || sId === topicId) break;
        const sGen = String(sib.archGeneration || 'G1').trim().toUpperCase() || 'G1';
        if (sGen !== curGen) continue;
        const sibRounds = readJsonLinesSafe(path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', sId, 'rounds.jsonl'), 'CORRUPT_ROUNDS_JSONL');
        for (const sr of sibRounds) {
          if (typeof sr.primaryMetric !== 'number' || !Number.isFinite(sr.primaryMetric)) continue;
          priorObs.push({
            eventId: `${sId}-${sr.roundId}-genpool`, topicId: sId, round: pseudoRoundCursor++, roundId: `${sId}-${sr.roundId}`,
            roundMode: sr.roundMode || 'search', groupId: `${sId}-${sr.groupId || 'g1'}`, branchId: sr.selectedBranch || 'b1',
            source: 'real', status: 'completed', axis: sr.modality === 'data-pipeline' ? 'data' : 'algorithm',
            operator: sr.operator || 'local_mutation', parent: 'R0', parentType: 'baseline',
            costTier: 'medium', costNum: '1', costDen: '1', score: sr.primaryMetric, beatSota: Boolean(sr.beatSota), evidenceRefs: [],
          });
        }
      }
      if (priorObs.length > 0) {
        for (const curO of allObservations) curO.round = pseudoRoundCursor + (Number(curO.round) - 1);
        allObservations.unshift(...priorObs);
      }
    } catch { /* ignore optional cross-topic replay pooling */ }
  }

  const distinctRounds = [...new Set(allObservations.map((o) => Number(o.round)).filter((n) => n >= 1))].sort(
    (a, b) => a - b
  );
  const completedCount = Math.max(Number(bb.completedRounds || 0), localDistinctRounds.length);
  const multiBranchEarlyReady = distinctRounds.length >= 2 && allObservations.length >= 3;

  if (!multiBranchEarlyReady && (completedCount < 3 || distinctRounds.length < 3)) {
    return {
      ok: true,
      topicId,
      status: 'COLD_START',
      completedRounds: completedCount,
      minRequiredRounds: 2,
      automaticPromotion: false,
      requiresOnlineConfirmation: true,
      rankedBuckets: [],
      recommendedAllocation: null,
      reason: 'Cold-start phase (<3 real branch observations across topic/generation): accumulate >=2 multi-branch rounds or >=3 observations before meta-policy replay.',
    };
  }

  const parsedBudget =
    budget !== undefined && budget !== null && budget !== '' ? parseRationalBigInt(budget) : null;

  // Strict chronological prefix split: max(devRounds) < min(valRounds); holdout `valRounds` NEVER used to fit buckets/policy!
  const devRounds = distinctRounds.slice(0, -1);
  const valRounds = distinctRounds.slice(-1);
  const devRoundSet = new Set(devRounds);

  const obsByRound = new Map();
  for (const rNum of distinctRounds) {
    obsByRound.set(
      rNum,
      allObservations.filter((o) => Number(o.round) === rNum)
    );
  }

  // Evaluate meta-policies chronologically on `devRounds` ONLY (holdout `valRounds` evaluated separately)
  const policyComparison = {};
  const validationHoldout = {};
  for (const policy of ['balanced_complement', 'best_parent', 'cost_ascending', 'listed']) {
    const knownParentScores = new Map([['R0', baseScore]]);
    let totalSpent = reduceRationalBigInt(0n, 1n);
    let bestAchieved = null;
    let activeGroup = 'g1';
    let selectedCount = 0;

    for (const rNum of devRounds) {
      const roundObs = obsByRound.get(rNum) || [];
      // Strip `score` & `beatSota` before invoking blind selector to enforce zero future/current leakage!
      const maskedActions = roundObs.map((o) => ({
        eventId: o.eventId,
        round: o.round,
        roundId: o.roundId,
        branchId: o.branchId,
        axis: o.axis || 'algorithm',
        operator: o.operator || 'local_mutation',
        parent: o.parent || 'R0',
        parentType: o.parentType || 'champion',
        costNum: o.costNum || '1',
        costDen: o.costDen || '1',
      }));

      const { selected, spent } = chooseBlindSubset(
        policy,
        maskedActions,
        knownParentScores,
        higherIsBetter,
        parsedBudget
      );
      totalSpent = addRationalBigInt(totalSpent, spent);
      selectedCount += selected.length;

      // Reveal true recorded outcomes AFTER blind selection; reset comparable best when protocol `groupId` shifts (`correction`)
      const selectedIds = new Set(selected.map((s) => s.eventId));
      let roundBest = null;
      const roundGroup = String(roundObs[0]?.groupId || activeGroup);
      const isCorrectionRound = roundObs.some((o) => String(o.roundMode || '') === 'correction');
      if (roundGroup !== activeGroup) {
        activeGroup = roundGroup;
        bestAchieved = null;
      }
      for (const realObs of roundObs) {
        if (!selectedIds.has(realObs.eventId)) continue;
        if (
          roundBest === null ||
          (higherIsBetter ? realObs.score > roundBest : realObs.score < roundBest)
        ) {
          roundBest = realObs.score;
        }
        if (
          !isCorrectionRound &&
          (bestAchieved === null ||
            (higherIsBetter ? realObs.score > bestAchieved : realObs.score < bestAchieved))
        ) {
          bestAchieved = realObs.score;
        }
      }
      if (roundBest !== null) {
        knownParentScores.set(`r${String(rNum).padStart(2, '0')}`, roundBest);
      }
    }

    let valSpent = reduceRationalBigInt(0n, 1n);
    let valBest = null;
    let valSelected = 0;
    for (const rNum of valRounds) {
      const roundObs = obsByRound.get(rNum) || [];
      const maskedActions = roundObs.map((o) => ({
        eventId: o.eventId,
        round: o.round,
        roundId: o.roundId,
        branchId: o.branchId,
        axis: o.axis || 'algorithm',
        operator: o.operator || 'local_mutation',
        parent: o.parent || 'R0',
        parentType: o.parentType || 'champion',
        costNum: o.costNum || '1',
        costDen: o.costDen || '1',
      }));
      const { selected, spent } = chooseBlindSubset(policy, maskedActions, knownParentScores, higherIsBetter, parsedBudget);
      valSpent = addRationalBigInt(valSpent, spent);
      valSelected += selected.length;
      const selectedIds = new Set(selected.map((s) => s.eventId));
      for (const realObs of roundObs) {
        if (!selectedIds.has(realObs.eventId)) continue;
        if (valBest === null || (higherIsBetter ? realObs.score > valBest : realObs.score < valBest)) {
          valBest = realObs.score;
        }
      }
    }

    policyComparison[policy] = {
      selectedActions: selectedCount,
      totalCostRational: totalSpent.str,
      totalCostFloat: Number(totalSpent.floatVal.toFixed(6)),
      bestScore: bestAchieved,
    };
    validationHoldout[policy] = {
      selectedActions: valSelected,
      totalCostRational: valSpent.str,
      bestScore: valBest,
    };
  }

  // Aggregate structured action feature buckets on `devRounds` ONLY, skipping cross-protocol `correction` calibration jumps!
  const roundMetaById = new Map([['R0', { score: baseScore, groupId: 'g1', roundMode: 'baseline' }]]);
  const groupAnchorByGroup = new Map([['g1', baseScore]]);
  for (const r of rawRounds) {
    if (!devRoundSet.has(Number(r.round)) || typeof r.primaryMetric !== 'number') continue;
    const gId = String(r.groupId || 'g1');
    roundMetaById.set(r.roundId, { score: r.primaryMetric, groupId: gId, roundMode: r.roundMode || 'search' });
    if (r.roundMode === 'correction' || !groupAnchorByGroup.has(gId)) {
      groupAnchorByGroup.set(gId, r.primaryMetric);
    }
  }
  for (const rNum of devRounds) {
    const rId = `r${String(rNum).padStart(2, '0')}`;
    if (roundMetaById.has(rId)) continue;
    const rObs = obsByRound.get(rNum) || [];
    if (rObs.length === 0) continue;
    const bestScore = rObs.reduce((acc, o) => (acc === null || (higherIsBetter ? o.score > acc : o.score < acc) ? o.score : acc), null);
    const gId = String(rObs[0]?.groupId || 'g1');
    const rMode = String(rObs[0]?.roundMode || 'search');
    roundMetaById.set(rId, { score: bestScore, groupId: gId, roundMode: rMode });
    if (rMode === 'correction' || !groupAnchorByGroup.has(gId)) {
      groupAnchorByGroup.set(gId, bestScore);
    }
  }

  const bucketMap = new Map();
  for (const obs of allObservations) {
    if (!devRoundSet.has(Number(obs.round))) continue;
    const obsMode = String(obs.roundMode || roundMetaById.get(obs.roundId)?.roundMode || 'search');
    if (obsMode === 'correction') continue;
    const obsGroup = String(obs.groupId || roundMetaById.get(obs.roundId)?.groupId || 'g1');
    const parentMeta = roundMetaById.get(obs.parent);
    let refScore = null;
    if (parentMeta && parentMeta.groupId === obsGroup && typeof parentMeta.score === 'number') {
      refScore = parentMeta.score;
    } else if (groupAnchorByGroup.has(obsGroup)) {
      refScore = groupAnchorByGroup.get(obsGroup);
    }
    if (refScore === null || !Number.isFinite(refScore)) continue;

    const axis = obs.axis || (obs.modality === 'data-pipeline' ? 'data' : 'algorithm');
    const operator = obs.operator || 'local_mutation';
    const parentType = obs.parentType || ((obs.parent || 'R0') === 'R0' ? 'baseline' : 'champion');
    const costRat = parseRationalBigInt(`${obs.costNum || '1'}/${obs.costDen || '1'}`);
    const costTier = obs.costTier || deriveCostTier(costRat);
    const bucketKey = `${axis}|${operator}|${parentType}|${costTier}`;

    const rawDelta = higherIsBetter ? obs.score - refScore : refScore - obs.score;
    const posGain = Math.max(0, rawDelta);

    const cur = bucketMap.get(bucketKey) || {
      bucketKey,
      axis,
      operator,
      parentType,
      costTier,
      trials: 0,
      positiveCount: 0,
      beatSotaCount: 0,
      totalGain: 0,
      totalCost: reduceRationalBigInt(0n, 1n),
    };
    cur.trials += 1;
    if (rawDelta > 0) cur.positiveCount += 1;
    if (obs.beatSota) cur.beatSotaCount += 1;
    cur.totalGain += posGain;
    cur.totalCost = addRationalBigInt(cur.totalCost, costRat);
    bucketMap.set(bucketKey, cur);
  }

  const rankedBuckets = [...bucketMap.values()]
    .map((b) => {
      const denom = b.totalCost.floatVal > 0 ? b.totalCost.floatVal : 1;
      return {
        bucketKey: b.bucketKey,
        axis: b.axis,
        operator: b.operator,
        parentType: b.parentType,
        costTier: b.costTier,
        trials: b.trials,
        positiveCount: b.positiveCount,
        beatSotaCount: b.beatSotaCount,
        meanGain: Number((b.totalGain / b.trials).toFixed(6)),
        totalCostRational: b.totalCost.str,
        roi: Number((b.totalGain / denom).toFixed(6)),
      };
    })
    .sort((a, b) => b.roi - a.roi || b.beatSotaCount - a.beatSotaCount || b.meanGain - a.meanGain || a.bucketKey.localeCompare(b.bucketKey));

  const topBucket = rankedBuckets[0] || null;
  const bestPolicyEntry = Object.entries(policyComparison).sort(([, a], [, b]) => {
    if (a.bestScore !== b.bestScore && a.bestScore !== null && b.bestScore !== null) {
      return higherIsBetter ? b.bestScore - a.bestScore : a.bestScore - b.bestScore;
    }
    return a.totalCostFloat - b.totalCostFloat;
  })[0];

  return {
    ok: true,
    topicId,
    status: 'READY',
    completedRounds: completedCount,
    totalObservations: allObservations.length,
    automaticPromotion: false,
    requiresOnlineConfirmation: true,
    temporalSplit: {
      developmentRounds: devRounds,
      validationRounds: valRounds,
      zeroFutureLeakageVerified: Math.max(...devRounds) < Math.min(...valRounds),
    },
    budgetRational: parsedBudget ? parsedBudget.str : null,
    policyComparison,
    validationHoldout,
    rankedBuckets,
    recommendedAllocation: {
      recommendedPolicy: bestPolicyEntry ? bestPolicyEntry[0] : 'balanced_complement',
      primaryBucket: topBucket ? topBucket.bucketKey : null,
      primaryAxis: topBucket ? topBucket.axis : 'algorithm',
      primaryOperator: topBucket ? topBucket.operator : 'local_mutation',
      orthogonalExploreOperator:
        Number(bb.stagnationCounter || 0) >= 3 ? 'novel_exploration' : 'compatible_crossover',
    },
  };
}

function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  const rawStr = String(val);
  const s = rawStr.replace(/\r?\n+/g, ' ').trim();
  if (!s) return '';
  const isPureFiniteNumber = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(s);
  const hasFormulaPrefix = /^[=+\-@]/.test(s) || /^[\t\r]/.test(rawStr);
  const safeStr = !isPureFiniteNumber && hasFormulaPrefix ? `'${s}` : s;
  if (/[",']/.test(safeStr) || safeStr !== s) {
    return `"${safeStr.replace(/"/g, '""')}"`;
  }
  return safeStr;
}

function escapeMdCell(val) {
  return String(val ?? '-')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim() || '-';
}

export function memoryExportLineage({
  cwd = process.cwd(),
  topic = 'T1',
  outDir = 'work/deliverables/paper-kit/results',
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realBase = resolveDeepestRealPath(resolvedCwd);
  const topicId = validateTopicIdStrict(topic);

  const { absOut, relOut } = assertWritableExportDir(
    resolvedCwd,
    realBase,
    slug,
    outDir || 'work/deliverables/paper-kit/results'
  );

  const tMemDir = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId);
  const bb = fs.existsSync(path.join(tMemDir, 'blackboard.json'))
    ? JSON.parse(fs.readFileSync(path.join(tMemDir, 'blackboard.json'), 'utf8'))
    : {};
  const baseData = fs.existsSync(path.join(tMemDir, 'baselines.json'))
    ? JSON.parse(fs.readFileSync(path.join(tMemDir, 'baselines.json'), 'utf8'))
    : { baselines: [], bestOpenSota: null };
  const rounds = readJsonLinesSafe(path.join(tMemDir, 'rounds.jsonl'), 'CORRUPT_ROUNDS_JSONL');
  const candidates = readJsonLinesSafe(candidatesFilePath(resolvedCwd, topicId), 'CORRUPT_CANDIDATES_JSONL');

  // Synthesize candidate rows for any legacy single-branch rounds missing from candidates.jsonl
  const roundHasCandidates = new Set(candidates.map((c) => c.roundId));
  const mergedCandidates = [...candidates];
  for (const r of rounds) {
    if (roundHasCandidates.has(r.roundId)) continue;
    mergedCandidates.push({
      candidateId: `${topicId}-${r.roundId}-b1`,
      topicId,
      round: r.round,
      roundId: r.roundId,
      branchId: r.selectedBranch || 'b1',
      roundMode: r.roundMode || 'search',
      groupId: r.groupId || 'g1',
      layer: r.layer || 'L3',
      operator: r.operator || 'local_mutation',
      modality: r.modality || 'code-plugin',
      site: r.site || '-',
      parent: r.parent || 'R0',
      dataParent: r.dataParent || 'R0',
      donors: Array.isArray(r.donors) ? r.donors : [],
      primaryMetric: r.primaryMetric ?? null,
      beatSota: Boolean(r.beatSota),
      status: 'WINNER',
      summary: r.summary || '',
    });
  }

  fs.mkdirSync(absOut, { recursive: true });

  // 1. `all_candidates_lineage.csv`
  const csvHeaders = [
    'candidate_id',
    'round_id',
    'branch_id',
    'round_mode',
    'group_id',
    'layer',
    'operator',
    'modality',
    'site',
    'parent',
    'data_parent',
    'donors',
    'primary_metric',
    'beat_sota',
    'status',
    'summary',
  ];
  const csvRows = [csvHeaders.join(',')];
  for (const c of mergedCandidates) {
    csvRows.push(
      [
        c.candidateId,
        c.roundId,
        c.branchId || 'b1',
        c.roundMode || 'search',
        c.groupId || 'g1',
        c.layer || 'L3',
        c.operator || 'local_mutation',
        c.modality || 'code-plugin',
        c.site || '',
        c.parent || 'R0',
        c.dataParent || 'R0',
        Array.isArray(c.donors) ? c.donors.join(';') : '',
        c.primaryMetric ?? '',
        Boolean(c.beatSota),
        c.status || 'ELIMINATED',
        c.summary || c.hypothesis || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  const csvPath = path.join(absOut, 'all_candidates_lineage.csv');
  fs.writeFileSync(csvPath, csvRows.join('\n') + '\n', 'utf8');

  // 2. `all_candidates_lineage.md` (strictly zero banned internal jargon so `doc check --deliverables` stays 100% green!)
  const mdLines = [
    `# ${topicId} 全量探索分支与演化血缘总表（Candidate Lineage）`,
    '',
    '| 候选编号 | 轮次 | 分支 | 轮次类型 | 可比口径组 | 切口层 | 演化算子 | 形态 | 作用位置 | 主父代 | 交叉来源 | 主指标 | 选留结论 |',
    '| :--- | :-: | :-: | :-: | :-: | :-: | :--- | :--- | :--- | :-: | :--- | :-: | :-: |',
    ...mergedCandidates.map((c) => {
      const donorStr = Array.isArray(c.donors) && c.donors.length > 0 ? c.donors.join(', ') : '-';
      return `| \`${escapeMdCell(c.candidateId)}\` | ${escapeMdCell(c.roundId)} | ${escapeMdCell(c.branchId)} | ${escapeMdCell(c.roundMode || 'search')} | ${escapeMdCell(c.groupId || 'g1')} | ${escapeMdCell(c.layer || 'L3')} | ${escapeMdCell(c.operator || 'local_mutation')} | ${escapeMdCell(c.modality)} | ${escapeMdCell(c.site)} | ${escapeMdCell(c.parent)} | ${escapeMdCell(donorStr)} | ${c.primaryMetric ?? '-'} | ${escapeMdCell(c.status)} |`;
    }),
    '',
  ];
  const mdPath = path.join(absOut, 'all_candidates_lineage.md');
  fs.writeFileSync(mdPath, mdLines.join('\n'), 'utf8');

  // 3. `evolution_series.json` (grouped by `groupId` for broken-line plotting in `plot_evolution.py`)
  const baselinesList = Array.isArray(baseData?.baselines) ? baseData.baselines : [];
  const m0Anchor =
    baselinesList.find((b) => b.role === 'anchor' && typeof b.primaryMetric === 'number')?.primaryMetric ??
    baselinesList.find((b) => typeof b.primaryMetric === 'number')?.primaryMetric ??
    null;
  const sotaMetric = typeof baseData?.bestOpenSota?.primaryMetric === 'number' ? baseData.bestOpenSota.primaryMetric : null;

  const points = rounds.map((r) => ({
    round: Number(r.round),
    roundId: r.roundId,
    roundMode: r.roundMode || 'search',
    groupId: r.groupId || 'g1',
    protocolRevision: Number(r.protocolRevision || 1),
    selectedBranch: r.selectedBranch || 'b1',
    primaryMetric: typeof r.primaryMetric === 'number' ? r.primaryMetric : null,
    std: typeof r.metrics?.std === 'number' ? r.metrics.std : 0,
    beatSota: Boolean(r.beatSota),
  }));

  const groups = [];
  for (const pt of points) {
    if (pt.primaryMetric === null) continue;
    const lastGrp = groups[groups.length - 1];
    if (!lastGrp || lastGrp.groupId !== pt.groupId) {
      groups.push({ groupId: pt.groupId, protocolRevision: pt.protocolRevision, points: [pt] });
    } else {
      lastGrp.points.push(pt);
    }
  }

  const seriesObj = {
    schemaVersion: '1.3',
    topicId,
    title: bb.title || `Topic ${topicId}`,
    primaryMetricKey: baseData?.primaryMetricKey || bb.primaryMetricKey || 'primary',
    higherIsBetter: bb.higherIsBetter !== false,
    m0Baseline: m0Anchor,
    bestOpenSota: sotaMetric,
    candidatesCount: mergedCandidates.length,
    points,
    groups,
    exportedAt: new Date().toISOString(),
  };
  const seriesPath = path.join(absOut, 'evolution_series.json');
  atomicWriteJson(seriesPath, seriesObj);

  let ablationCsvRel = null;
  let claimSummaryRel = null;
  const claimMapFile = path.join(tMemDir, 'claim-ablation-map.json');
  if (fs.existsSync(claimMapFile)) {
    try {
      const cm = JSON.parse(fs.readFileSync(claimMapFile, 'utf8'));
      const measured = Array.isArray(cm?.measuredVariants) && cm.measuredVariants.length > 0 ? cm.measuredVariants : Array.isArray(cm?.plannedVariants) ? cm.plannedVariants : [];
      if (Array.isArray(cm?.claims) && cm.claims.length > 0 && measured.length > 0) {
        const champScore = typeof bb.champion?.primaryMetric === 'number' ? bb.champion.primaryMetric : null;
        const champStd = typeof bb.champion?.multiseedMetrics?.std === 'number' ? bb.champion.multiseedMetrics.std : typeof bb.champion?.metrics?.std === 'number' ? bb.champion.metrics.std : null;
        const fmtScore = (sc, sd) => (sc === null || sc === undefined ? '' : sd ? `${sc} ± ${sd}` : String(sc));
        const ablCsvAbs = path.join(absOut, 'ablation_study.csv');
        if (!fs.existsSync(ablCsvAbs) || Array.isArray(cm?.measuredVariants)) {
          const ablRows = [['paper_variant', 'primary_metric', 'delta_vs_ours', 'claim_group', 'rq_label', 'ablation_role', 'relative_cost'].join(',')];
          if (champScore !== null) {
            ablRows.push(['Ours (Final Pruned)', fmtScore(champScore, champStd), '0.0000', 'Ours (Final Pruned)', 'Full', 'full_champion', '1.00x'].map(escapeCsvCell).join(','));
          }
          for (const v of measured) {
            if (v.ablationRole === 'full_champion') continue;
            const dStr = typeof v.deltaVsFull === 'number' ? `${v.deltaVsFull > 0 ? '+' : ''}${v.deltaVsFull.toFixed(4)}` : '';
            ablRows.push([v.paperRowLabel, v.primaryMetric ?? '', dStr, v.sectionGroup || `Claim ${(v.claimRefs || ['AUX']).join('+')}`, v.rqLabel || 'RQ', v.ablationRole, `${Number(v.costRatio || 1).toFixed(2)}x`].map(escapeCsvCell).join(','));
          }
          fs.writeFileSync(ablCsvAbs, ablRows.join('\n') + '\n', 'utf8');
        }
        ablationCsvRel = `${relOut}/ablation_study.csv`;
        atomicWriteJson(path.join(absOut, 'claim_ablation_summary.json'), cm);
        claimSummaryRel = `${relOut}/claim_ablation_summary.json`;
      }
    } catch { /* ignore optional claim-ablation export */ }
  }

  const isDeliverablesTarget = /^work\/deliverables(?:\/|$)/i.test(relOut);
  const portalRes = autoRefreshProjectPortalSafe(resolvedCwd, {
    includeDeliverables: isDeliverablesTarget,
    outExplorerPath: path.join(absOut, 'explore.html'),
    focusTopic: topicId,
  });

  return {
    ok: true,
    topicId,
    outDir: relOut,
    candidatesCount: mergedCandidates.length,
    groupCount: groups.length,
    csvPath: `${relOut}/all_candidates_lineage.csv`,
    markdownPath: `${relOut}/all_candidates_lineage.md`,
    seriesPath: `${relOut}/evolution_series.json`,
    explorerPath: `${relOut}/explore.html`,
    ...(ablationCsvRel ? { ablationCsvPath: ablationCsvRel } : {}),
    ...(claimSummaryRel ? { claimSummaryPath: claimSummaryRel } : {}),
    ...(portalRes?.controlPortalPath ? { controlPortalPath: portalRes.controlPortalPath } : {}),
    ...(portalRes?.portalUrl ? { portalUrl: portalRes.portalUrl } : {}),
    series: seriesObj,
  };
}

// ============================================================================
// 7. Sealed-Round Cleanroom Violations Check (`layout-check` & `stop-gate.mjs`)
// ============================================================================

function hasLegacyFinalSweepChampionExemption(resolvedCwd, slug, topicId, roundId) {
  const resStatePath = path.join(resolvedCwd, `.${slug}`, 'resource-state.json');
  const bbPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  if (!fs.existsSync(resStatePath) || !fs.existsSync(bbPath)) return false;
  try {
    const st = JSON.parse(fs.readFileSync(resStatePath, 'utf8'));
    const bb = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
    const hasFinalSweep =
      Array.isArray(st?.gcHistory) && st.gcHistory.some((h) => isPlainObject(h) && h.kind === 'cleanup-sweep:final');
    if (!hasFinalSweep) return false;
    const champ = bb?.champion;
    return isPlainObject(champ) && (champ.roundId === roundId || champ.multiseedRoundId === roundId);
  } catch {
    return false;
  }
}

export function checkRoundCleanroomViolations(resolvedCwd) {
  const slug = pluginSlug();
  const violations = [];

  // Preload SOTA-claiming / champion rounds per topic so `layout-check` & `stop-gate` catch post-record unfair raw metrics
  const sotaRoundsByTopic = new Map();
  const memTopicsDirPre = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics');
  const memPreStat = safeLstat(memTopicsDirPre);
  if (memPreStat && !memPreStat.isSymbolicLink() && memPreStat.isDirectory()) {
    for (const tDir of fs.readdirSync(memTopicsDirPre, { withFileTypes: true })) {
      if (tDir.isSymbolicLink() || !tDir.isDirectory()) continue;
      const tId = tDir.name;
      const rMap = new Map();
      const rJsonl = path.join(memTopicsDirPre, tId, 'rounds.jsonl');
      if (fs.existsSync(rJsonl)) {
        try {
          for (const rRec of readJsonLinesSafe(rJsonl, 'CORRUPT_ROUNDS_JSONL')) {
            if (rRec.beatSota === true && typeof rRec.roundId === 'string') {
              rMap.set(rRec.roundId.toLowerCase(), String(rRec.selectedBranch || '').trim().toLowerCase());
            }
          }
        } catch {
          /* handled in round loop below */
        }
      }
      const bbAbs = path.join(memTopicsDirPre, tId, 'blackboard.json');
      if (fs.existsSync(bbAbs)) {
        try {
          const bbObj = JSON.parse(fs.readFileSync(bbAbs, 'utf8'));
          const champ = bbObj?.champion;
          if (isPlainObject(champ) && typeof champ.roundId === 'string' && champ.roundId) {
            const key = champ.roundId.toLowerCase();
            if (!rMap.has(key)) {
              rMap.set(key, String(champ.selectedBranch || '').trim().toLowerCase());
            }
          }
        } catch {
          /* ignore */
        }
      }
      if (rMap.size > 0) sotaRoundsByTopic.set(tId, rMap);
    }
  }

  // 1. Check all `work/experiments/<T>/<rXX>/raw/**` for binary weights, >512KB files, envelope flags, and unfair SOTA gains
  const expRoot = path.join(resolvedCwd, 'work', 'experiments');
  const expStat = safeLstat(expRoot);
  if (expStat && !expStat.isSymbolicLink() && expStat.isDirectory()) {
    for (const tEntry of fs.readdirSync(expRoot, { withFileTypes: true })) {
      if (tEntry.isSymbolicLink() || !tEntry.isDirectory() || tEntry.name === 'baselines') continue;
      const tExpDir = path.join(expRoot, tEntry.name);
      const topicSotaMap = sotaRoundsByTopic.get(tEntry.name) || null;
      for (const rEntry of fs.readdirSync(tExpDir, { withFileTypes: true })) {
        if (rEntry.isSymbolicLink() || !rEntry.isDirectory() || !/^r\d{2,}$/i.test(rEntry.name)) continue;
        const roundKeyLower = rEntry.name.toLowerCase();
        const isSotaRound = Boolean(topicSotaMap && topicSotaMap.has(roundKeyLower));
        const recordedWinBranch = isSotaRound ? topicSotaMap.get(roundKeyLower) || '' : '';
        const rawDir = path.join(tExpDir, rEntry.name, 'raw');
        const rawStat = safeLstat(rawDir);
        if (!rawStat || rawStat.isSymbolicLink() || !rawStat.isDirectory()) continue;
        const walkRaw = (dir, relBase) => {
          for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
            if (item.isSymbolicLink()) continue;
            const full = path.join(dir, item.name);
            const rel = `${relBase}/${item.name}`;
            if (item.isDirectory()) {
              walkRaw(full, rel);
            } else if (item.isFile()) {
              const sz = fs.statSync(full).size;
              if (HEAVY_OR_BINARY_EXT_RE.test(item.name) || sz > MAX_RAW_OR_METHOD_FILE_BYTES) {
                violations.push({
                  rule: 'OVERSIZED_OR_BINARY_RAW_FILE',
                  path: rel,
                  sizeBytes: sz,
                  detail: `"${rel}" (${sz} bytes) violates plain-text raw retention rule (binary weights/caches and >512KB dumps are forbidden in raw/).`,
                });
              } else if (item.name.toLowerCase().endsWith('.json')) {
                try {
                  const parsedRaw = JSON.parse(fs.readFileSync(full, 'utf8'));
                  if (hasForbiddenEnvelopeFlag(parsedRaw)) {
                    violations.push({
                      rule: 'POST_HOC_ENVELOPE_FORBIDDEN',
                      path: rel,
                      detail: `"${rel}" contains forbidden post-hoc per-sample oracle envelope marker.`,
                    });
                  }
                  if (item.name === 'branches-summary.json' && isPlainObject(parsedRaw)) {
                    const effWin = recordedWinBranch || String(parsedRaw.winner || '').trim().toLowerCase();
                    let bsUnfair = (isSotaRound || hasExplicitBeatSotaClaim(parsedRaw)) && hasUnfairGainFlag(parsedRaw);
                    if (!bsUnfair && Array.isArray(parsedRaw.branches)) {
                      for (const b of parsedRaw.branches) {
                        if (!isPlainObject(b)) continue;
                        const bId = String(b.branchId ?? b.branch ?? '').trim().toLowerCase();
                        const bUnfair = b.unfairGain === true || hasUnfairGainFlag(b) || hasUnfairGainFlag(b.metrics);
                        if (!bUnfair) continue;
                        const bClaimsSota =
                          hasExplicitBeatSotaClaim(b) ||
                          hasExplicitBeatSotaClaim(b.metrics) ||
                          (isSotaRound && (effWin && effWin !== 'none' ? bId === effWin : parsedRaw.branches.length === 1));
                        if (bClaimsSota) {
                          bsUnfair = true;
                          break;
                        }
                      }
                    }
                    if (bsUnfair) {
                      violations.push({
                        rule: 'UNFAIR_GAIN_REJECTED',
                        path: rel,
                        detail: `"${rel}" claims SOTA/champion status while carrying fairnessAuditFailed or uncontrolledComputeInflation.`,
                      });
                    }
                  } else if (isPlainObject(parsedRaw) && hasUnfairGainFlag(parsedRaw)) {
                    const relSub = rel.slice(`work/experiments/${tEntry.name}/${rEntry.name}/raw/`.length);
                    const isTopMetrics = relSub.toLowerCase() === 'metrics.json';
                    const isWinBranchMetrics =
                      Boolean(recordedWinBranch && recordedWinBranch !== 'none') &&
                      relSub.toLowerCase() === `${recordedWinBranch}/metrics.json`;
                    if (hasExplicitBeatSotaClaim(parsedRaw) || (isSotaRound && (isTopMetrics || isWinBranchMetrics))) {
                      violations.push({
                        rule: 'UNFAIR_GAIN_REJECTED',
                        path: rel,
                        detail: `"${rel}" claims beatSota/champion status while reporting fairnessAuditFailed or uncontrolledComputeInflation.`,
                      });
                    }
                  }
                } catch {
                  /* JSON syntax checked in checkWorkspaceLayout */
                }
              }
            }
          }
        };
        walkRaw(rawDir, `work/experiments/${tEntry.name}/${rEntry.name}/raw`);
      }
    }
  }

  // 2. For every recorded & sealed round in `.eureka-research-swarm/memory/topics/<T>/rounds.jsonl`:
  //    enforce zero residual subdirectories (`UNPRUNED_BRANCH_DIR`) and empty `artifacts/` (`UNPRUNED_HEAVY_ARTIFACT`)
  const memTopicsDir = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics');
  const memStat = safeLstat(memTopicsDir);
  if (memStat && !memStat.isSymbolicLink() && memStat.isDirectory()) {
    for (const tDir of fs.readdirSync(memTopicsDir, { withFileTypes: true })) {
      if (tDir.isSymbolicLink() || !tDir.isDirectory()) continue;
      const topicId = tDir.name;
      const rJsonl = path.join(memTopicsDir, topicId, 'rounds.jsonl');
      if (!fs.existsSync(rJsonl)) continue;
      let rounds = [];
      try {
        rounds = readJsonLinesSafe(rJsonl, 'CORRUPT_ROUNDS_JSONL');
      } catch {
        continue;
      }

      for (const rRec of rounds) {
        const roundId = String(rRec.roundId || '');
        if (!/^r\d{2,}$/i.test(roundId)) continue;

        const mDir = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId);
        const mStat = safeLstat(mDir);
        if (mStat && !mStat.isSymbolicLink() && mStat.isDirectory()) {
          for (const e of fs.readdirSync(mDir, { withFileTypes: true })) {
            if (e.isDirectory() || e.isSymbolicLink()) {
              const rel = `work/topics/${topicId}/methods/${roundId}/${e.name}`;
              violations.push({
                rule: 'UNPRUNED_BRANCH_DIR',
                path: rel,
                detail: `Sealed round "${topicId}/${roundId}" retains unpruned branch/subdirectory "${rel}". Run prune-round before sealing.`,
              });
            }
          }
        }

        const rawSubDir = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'raw');
        const rawSubStat = safeLstat(rawSubDir);
        if (rawSubStat && !rawSubStat.isSymbolicLink() && rawSubStat.isDirectory()) {
          for (const e of fs.readdirSync(rawSubDir, { withFileTypes: true })) {
            if (e.isDirectory() || e.isSymbolicLink()) {
              const rel = `work/experiments/${topicId}/${roundId}/raw/${e.name}`;
              violations.push({
                rule: 'UNPRUNED_BRANCH_DIR',
                path: rel,
                detail: `Sealed round "${topicId}/${roundId}" retains unpruned raw branch/subdirectory "${rel}".`,
              });
            }
          }
        }

        const artDir = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'artifacts');
        const artStat = safeLstat(artDir);
        if (artStat && !artStat.isSymbolicLink() && artStat.isDirectory()) {
          const artEntries = fs.readdirSync(artDir);
          if (artEntries.length > 0) {
            const exemptLegacyFinal =
              rRec.legacyV12Unpruned === true &&
              hasLegacyFinalSweepChampionExemption(resolvedCwd, slug, topicId, roundId);
            if (!exemptLegacyFinal) {
              const rel = `work/experiments/${topicId}/${roundId}/artifacts`;
              violations.push({
                rule: 'UNPRUNED_HEAVY_ARTIFACT',
                path: rel,
                detail: `Sealed round "${topicId}/${roundId}" retains non-empty "${rel}/" (${artEntries.length} item(s)); wipe heavy weights/caches at round close.`,
              });
            }
          }
        }
      }
    }
  }

  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && !projState.corrupt && isPlainObject(projState.project)) {
    if (Number(projState.project.canonicalLayoutVersion || 0) >= 1) {
      for (const dv of scanCanonicalWorkspaceViolations(resolvedCwd, {
        slug,
        project: projState.project,
        includeDocZoneScripts: false,
      })) {
        violations.push(dv);
      }
    }
  }

  return violations;
}

// ============================================================================
// 8. v1.4.0 Phase 0 Kickoff Gate, Empirical Challenge Whistleblowing &
//    4-Question Objective Audit Engine (`kickoff`, `challenge`, `audit-challenge`)
// ============================================================================

export function parseCommonMarkFenceLine(lineText) {
  const m = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(lineText);
  if (!m) return null;
  const marker = m[1];
  const ch = marker[0];
  const len = marker.length;
  const rest = m[2] || '';
  return {
    ch,
    len,
    rest,
    canOpen: ch === '~' || !rest.includes('`'),
    canClose: /^\s*$/.test(rest),
  };
}

export function inspectSingleHumanMarkdown(absPath, relPosix, maxLines, maxCodeBlockLines = 8) {
  const fileViolations = [];
  const raw = fs.readFileSync(absPath, 'utf8').replace(/\r\n/g, '\n');
  const trimmedTrailing = raw.endsWith('\n') ? raw.slice(0, -1) : raw;
  const lines = trimmedTrailing.length === 0 ? [] : trimmedTrailing.split('\n');

  if (lines.length > maxLines) {
    fileViolations.push({
      file: relPosix,
      rule: 'MAX_LINES_EXCEEDED',
      line: maxLines + 1,
      actualLines: lines.length,
      maxLines,
      detail: `"${relPosix}" has ${lines.length} lines (exceeds hard limit of <= ${maxLines} lines).`,
    });
  }

  let inFence = false;
  let fenceMarker = '';
  let openFenceLen = 0;
  let fenceStartLine = 0;
  let fenceBodyLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    const lineNo = i + 1;

    const fenceInfo = parseCommonMarkFenceLine(lineText);
    if (!inFence && fenceInfo && fenceInfo.canOpen) {
      inFence = true;
      fenceMarker = fenceInfo.ch;
      openFenceLen = fenceInfo.len;
      fenceStartLine = lineNo;
      fenceBodyLines = 0;
    } else if (inFence && fenceInfo && fenceInfo.ch === fenceMarker && fenceInfo.len >= openFenceLen && fenceInfo.canClose) {
      if (fenceBodyLines > maxCodeBlockLines) {
        fileViolations.push({
          file: relPosix,
          rule: 'CODE_BLOCK_TOO_LONG',
          line: fenceStartLine,
          blockLines: fenceBodyLines,
          maxCodeBlockLines,
          detail: `"${relPosix}:${fenceStartLine}" contains a ${fenceBodyLines}-line code block (limit <= ${maxCodeBlockLines} lines; link raw logs/code instead).`,
        });
      }
      inFence = false;
      fenceMarker = '';
      openFenceLen = 0;
    } else if (inFence) {
      fenceBodyLines++;
    }

    for (const pat of BANNED_DOC_JARGON_PATTERNS) {
      const m = pat.re.exec(lineText);
      if (m) {
        fileViolations.push({
          file: relPosix,
          rule: 'MACHINE_JARGON_FORBIDDEN',
          term: m[0],
          line: lineNo,
          detail: `"${relPosix}:${lineNo}" contains forbidden internal machine jargon "${m[0]}".`,
        });
      }
    }
  }

  if (inFence) {
    fileViolations.push({
      file: relPosix,
      rule: 'UNCLOSED_CODE_BLOCK',
      line: fenceStartLine,
      detail: `"${relPosix}:${fenceStartLine}" has an unclosed fenced code block.`,
    });
  }

  return fileViolations;
}

function atomicWriteText(targetPath, text) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmpPath, text, 'utf8');
  try {
    fs.renameSync(tmpPath, targetPath);
  } catch {
    fs.copyFileSync(tmpPath, targetPath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
  }
}

function parseStrictBoolFlag(val, name, defaultVal = false) {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  throw makeError('INVALID_BOOLEAN_PARAM', `Invalid boolean value "${val}" for "${name}" (expected true or false).`);
}

function verifyWorkspaceSubdirRegularFile(resolvedCwd, realCwd, rawRef, requiredPrefixPosix, missingErrCode) {
  const trimmed = String(rawRef ?? '').trim();
  if (!trimmed) {
    throw makeError(missingErrCode, `Missing required file path under "${requiredPrefixPosix}/".`);
  }
  if (trimmed.includes('\0') || /^(?:\\\\|\/\/)/.test(trimmed) || hasWindowsAdsStream(trimmed)) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `Path "${rawRef}" is invalid or contains forbidden NTFS ADS stream.`);
  }
  const lexAbs = path.resolve(resolvedCwd, trimmed);
  if (hasWindowsAdsStream(trimmed, lexAbs)) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `Path "${rawRef}" contains forbidden NTFS ADS stream.`);
  }
  const lexRel = path.relative(resolvedCwd, lexAbs);
  if (
    !lexRel ||
    lexRel === '.' ||
    lexRel === '..' ||
    lexRel.startsWith(`..${path.sep}`) ||
    lexRel.startsWith('../') ||
    path.isAbsolute(lexRel) ||
    /^[a-zA-Z]:/.test(lexRel)
  ) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `Path "${rawRef}" escapes workspace "${resolvedCwd}".`);
  }

  // Walk every segment from workspace root via lstatSync to block symlinks & junctions
  let cur = resolvedCwd;
  for (const seg of lexRel.split(/[\\/]+/).filter(Boolean)) {
    cur = path.join(cur, seg);
    const segStat = safeLstat(cur);
    if (!segStat) break;
    if (segStat.isSymbolicLink()) {
      const realDest = resolveDeepestRealPath(lexAbs);
      const destRel = path.relative(realCwd, realDest);
      if (
        !destRel ||
        destRel === '..' ||
        destRel.startsWith(`..${path.sep}`) ||
        destRel.startsWith('../') ||
        path.isAbsolute(destRel) ||
        /^[a-zA-Z]:/.test(destRel)
      ) {
        throw makeError('OUTSIDE_WORKSPACE_PATH', `Symbolic link "${rawRef}" escapes workspace "${resolvedCwd}".`);
      }
      throw makeError(missingErrCode, `Symbolic link or directory junction "${rawRef}" is forbidden.`);
    }
  }

  const lexRelPosix = lexRel.replace(/\\/g, '/').replace(/\/+$/, '');
  const lowerRel = lexRelPosix.toLowerCase();
  const reqLower = requiredPrefixPosix.toLowerCase().replace(/\/+$/, '');
  if (reqLower === 'work') {
    if (lowerRel === 'work') {
      throw makeError(missingErrCode, `"${rawRef}" is a directory, not a regular evidence file under work/.`);
    }
    if (!lowerRel.startsWith('work/')) {
      throw makeError('OUTSIDE_WORKSPACE_PATH', `Evidence file "${rawRef}" must reside strictly under "<cwd>/work/".`);
    }
  } else if (!lowerRel.startsWith(`${reqLower}/`)) {
    throw makeError(
      missingErrCode,
      `File "${rawRef}" ("${lexRelPosix}") must reside strictly under "${requiredPrefixPosix}/".`
    );
  }

  const realTarget = resolveDeepestRealPath(lexAbs);
  const realPrefixAbs = path.join(realCwd, ...requiredPrefixPosix.split('/'));
  const relToPrefix = path.relative(realPrefixAbs, realTarget);
  if (
    !relToPrefix ||
    relToPrefix === '.' ||
    relToPrefix === '..' ||
    relToPrefix.startsWith(`..${path.sep}`) ||
    relToPrefix.startsWith('../') ||
    path.isAbsolute(relToPrefix) ||
    /^[a-zA-Z]:/.test(relToPrefix)
  ) {
    throw makeError(missingErrCode, `Resolved path "${rawRef}" is outside "${requiredPrefixPosix}/".`);
  }

  const st = safeLstat(lexAbs);
  if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) {
    throw makeError(missingErrCode, `Required evidence/review file "${lexRelPosix}" does not exist or is empty.`);
  }
  const buf = fs.readFileSync(lexAbs);
  if (buf.length === 0 || isBinaryContentBuffer(buf) || buf.toString('utf8').trim().length === 0) {
    throw makeError(missingErrCode, `Required evidence/review file "${lexRelPosix}" cannot be empty, whitespace-only, or binary.`);
  }

  return lexRelPosix;
}

function escapeLiteralRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function verifyEarlyStopReviewReport(resolvedCwd, realCwd, rawRef, topicId, errCode) {
  const relPosix = verifyWorkspaceSubdirRegularFile(resolvedCwd, realCwd, rawRef, 'work/reviews', errCode);
  const absPath = path.resolve(resolvedCwd, relPosix);
  const buf = fs.readFileSync(absPath);
  if (isBinaryContentBuffer(buf)) {
    throw makeError(errCode, `Reviewer report "${relPosix}" must be a plain-text UTF-8 Markdown review file, not binary.`);
  }
  const text = buf.toString('utf8');
  if (
    /\b(?:RES_REVIEW_)?VERDICT:\s*(?:REVISE|REWORK_IMPL|NEEDS_MORE_EVIDENCE|DOWNGRADE_CLAIM)\b/i.test(text) ||
    /\bSLOPPY_IMPL_REJECT\b/i.test(text)
  ) {
    throw makeError(
      errCode,
      `Reviewer report "${relPosix}" contains a rejection verdict (REVISE/REWORK_IMPL/SLOPPY_IMPL_REJECT) and cannot authorize early stop.`
    );
  }
  if (!/\b(?:RES_REVIEW_)?VERDICT:\s*PASS\b/i.test(text) && !/\bVERIFIED_DEAD_END\b/i.test(text)) {
    throw makeError(
      errCode,
      `Reviewer report "${relPosix}" must contain an explicit positive confirmation ("VERDICT: PASS" or "VERIFIED_DEAD_END").`
    );
  }

  // Anti-cross-topic spoofing: reject review reports explicitly scoped to a different topic (e.g. T1 report used for T2)
  const normTopic = String(topicId || '').trim().toLowerCase();
  if (normTopic) {
    const baseName = path.posix.basename(relPosix);
    const fileTopicTokens = [...baseName.matchAll(/(?:^|[_-])(t[1-9]\d*)(?=$|[._-])/gi)].map((m) => m[1].toLowerCase());
    if (fileTopicTokens.length > 0 && !fileTopicTokens.includes(normTopic)) {
      throw makeError(
        errCode,
        `Reviewer report "${relPosix}" is scoped to topic "${fileTopicTokens[0].toUpperCase()}", which does not match target topic "${topicId}".`
      );
    }

    const explicitHeaderMatches = [
      ...text.matchAll(/(?:^|\n)\s*(?:[-*#>]+\s*)?(?:\*\*|__)?(?:topic|topicId|课题|子课题)(?:\*\*|__)?\s*[:：=]\s*`?([A-Za-z0-9][A-Za-z0-9_-]{0,31})`?/gi),
    ].map((m) => m[1].toLowerCase());
    if (explicitHeaderMatches.length > 0 && !explicitHeaderMatches.includes(normTopic)) {
      throw makeError(
        errCode,
        `Reviewer report "${relPosix}" declares Topic "${explicitHeaderMatches[0]}", which does not match target topic "${topicId}".`
      );
    }

    const strippedEpistemicRules = text.replace(/\b(?:E[1-3]|R[1-3]|Q[1-2])\s*(?:\/|\.\.|~|-)\s*(?:[A-Z]\d+\s*(?:\/|\.\.|~|-)\s*)*T[12]\b/gi, ' ');
    const bodyNumericTopics = [...new Set([...strippedEpistemicRules.matchAll(/\b(t[1-9]\d*)\b/gi)].map((m) => m[1].toLowerCase()))];
    const mentionsCurrentTopic = new RegExp(`(?:^|[^A-Za-z0-9_-])${escapeLiteralRegExp(topicId)}(?=$|[^A-Za-z0-9_-])`, 'i').test(
      strippedEpistemicRules
    );
    if (bodyNumericTopics.length > 0 && !mentionsCurrentTopic) {
      throw makeError(
        errCode,
        `Reviewer report "${relPosix}" references topic "${bodyNumericTopics[0].toUpperCase()}" without confirming target topic "${topicId}".`
      );
    }
  }

  return relPosix;
}

export function kickoffStatus({ cwd = process.cwd() } = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  if (!projState.exists || !projState.project) {
    throw makeError('PROJECT_MANIFEST', `project.json not found at "${projState.path}". Run "project-init" first.`);
  }
  const project = projState.project;
  const kickoffRequired = Boolean(project.kickoffRequired === true);
  const kickoffApproved = kickoffRequired ? project.kickoffApproved === true : project.kickoffApproved !== false;
  const status = kickoffRequired && !kickoffApproved ? 'AWAITING_USER_APPROVAL' : 'APPROVED';
  return {
    ok: true,
    kickoffRequired,
    kickoffApproved,
    livingHypothesisOnly: project.livingHypothesisOnly !== false,
    tacticsLocked: false,
    strategicReframePending: Boolean(project.strategicReframePending === true),
    status,
    briefPath: 'work/PORTFOLIO.md',
    kickoffApprovedAt: project.kickoffApprovedAt || null,
    kickoffNote: project.kickoffNote ?? null,
  };
}

export function kickoffApprove({ cwd = process.cwd(), note = '', extraDocCheck = null } = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  assertCoordinatorGovernanceAuthority(resolvedCwd, slug);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  if (!projState.exists || !projState.project) {
    throw makeError('PROJECT_MANIFEST', `project.json not found at "${projState.path}". Run "project-init" first.`);
  }

  const workDirAbs = path.join(resolvedCwd, 'work');
  const workSt = safeLstat(workDirAbs);
  if (!workSt || workSt.isSymbolicLink() || !workSt.isDirectory()) {
    throw makeError('INVALID_KICKOFF_BRIEF', 'Kickoff brief check failed: "work/" directory is missing or a symbolic link.');
  }

  const briefRel = 'work/PORTFOLIO.md';
  const briefAbs = path.join(workDirAbs, 'PORTFOLIO.md');
  if (hasWindowsAdsStream(briefRel, briefAbs)) {
    throw makeError('INVALID_KICKOFF_BRIEF', 'Kickoff brief path contains forbidden NTFS ADS stream.');
  }
  const briefSt = safeLstat(briefAbs);
  if (!briefSt || briefSt.isSymbolicLink() || !briefSt.isFile() || briefSt.size === 0) {
    throw makeError(
      'INVALID_KICKOFF_BRIEF',
      'Kickoff brief "work/PORTFOLIO.md" is missing, empty, or a symbolic link (write <=80-line plain-language kickoff brief first).'
    );
  }
  const realBrief = resolveDeepestRealPath(briefAbs);
  const relCheck = path.relative(realCwd, realBrief);
  if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck) || /^[a-zA-Z]:/.test(relCheck)) {
    throw makeError('INVALID_KICKOFF_BRIEF', 'Kickoff brief "work/PORTFOLIO.md" resolves outside workspace.');
  }
  const briefBuf = fs.readFileSync(briefAbs);
  if (isBinaryContentBuffer(briefBuf) || briefBuf.toString('utf8').trim().length === 0) {
    throw makeError('INVALID_KICKOFF_BRIEF', 'Kickoff brief "work/PORTFOLIO.md" must be a non-empty plain-text Markdown file.');
  }

  const briefViolations = inspectSingleHumanMarkdown(briefAbs, briefRel, 80, 8);
  if (briefViolations.length > 0) {
    const first = briefViolations[0];
    throw makeError('INVALID_KICKOFF_BRIEF', `Kickoff brief purity check failed (${first.rule}): ${first.detail}`);
  }

  if (typeof extraDocCheck === 'function') {
    const docRes = extraDocCheck(resolvedCwd);
    if (docRes && docRes.ok === false && Array.isArray(docRes.violations) && docRes.violations.length > 0) {
      const first = docRes.violations[0];
      throw makeError('INVALID_KICKOFF_BRIEF', `Human doc purity check failed (${first.rule}): ${first.detail}`);
    }
  }

  const now = new Date().toISOString();
  const cleanNote = String(note ?? '').replace(/\r?\n+/g, ' ').trim();
  const updatedProject = {
    ...projState.project,
    kickoffApproved: true,
    livingHypothesisOnly: true,
    tacticsLocked: false,
    strategicReframePending: false,
    kickoffApprovedAt: now,
    kickoffNote: cleanNote,
    updatedAt: now,
  };
  resolveStrategicDecisionOnKickoffApprove(resolvedCwd, projState.project, updatedProject, cleanNote, slug);
  atomicWriteJson(projState.path, updatedProject);
  writeDecisionGovernanceSeal(resolvedCwd, updatedProject, slug);
  nudgeSwarmBoardOnGovernanceUnlock(resolvedCwd, slug);

  // Append immutable kickoff approval audit record to ledger.jsonl
  const ledgerPath = path.join(resolvedCwd, `.${slug}`, 'ledger.jsonl');
  const ledgerSt = safeLstat(ledgerPath);
  if (ledgerSt && ledgerSt.isSymbolicLink()) {
    throw makeError('CORRUPT_LEDGER_JSONL', `ledger.jsonl ("${ledgerPath}") cannot be a symbolic link.`);
  }
  const existingEntries = readJsonLinesSafe(ledgerPath, 'CORRUPT_LEDGER_JSONL');
  let seq = 1;
  while (existingEntries.some((e) => e.entryId === `kickoff-approve-${seq}`)) {
    seq += 1;
  }
  const ledgerEntry = {
    entryId: `kickoff-approve-${seq}`,
    governanceEvent: true,
    event: 'KICKOFF_APPROVED',
    round: 0,
    parentId: null,
    routeId: 'kickoff',
    csDomain: String(updatedProject.csDomain || 'general-cs'),
    hypothesis: 'Phase 0 living kickoff brief approved; heavy compute and R0+ experimentation unlocked (tacticsLocked=false).',
    rationaleFromPrev: cleanNote || 'User reviewed and approved work/PORTFOLIO.md.',
    atomicChange: 'kickoffApproved=true, tacticsLocked=false',
    dataProvenance: { dataVersion: 'phase0-kickoff', selectionRationale: 'User kickoff gate approval' },
    roundCost: { gpuHours: 0, wallMinutes: 0, apiUsd: 0, tokens: 0 },
    configFingerprint: '',
    smokePassed: true,
    metrics: {},
    deltaFromParent: 0,
    outcomeType: 'POSITIVE',
    reviewVerdict: 'PASS',
    evolveDecision: 'KEEP',
    debugDepth: 0,
    evidencePaths: [briefRel],
    kickoffNote: cleanNote,
    timestamp: now,
  };
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, JSON.stringify(ledgerEntry) + '\n', 'utf8');

  const portalRes = autoRefreshProjectPortalSafe(resolvedCwd, { includeDeliverables: false });

  return {
    ok: true,
    status: 'APPROVED',
    kickoffRequired: Boolean(updatedProject.kickoffRequired === true),
    kickoffApproved: true,
    livingHypothesisOnly: true,
    tacticsLocked: false,
    strategicReframePending: false,
    kickoffApprovedAt: now,
    kickoffNote: cleanNote,
    briefPath: briefRel,
    ledgerEntryId: ledgerEntry.entryId,
    ...(portalRes?.controlPortalPath ? { controlPortalPath: portalRes.controlPortalPath } : {}),
    ...(portalRes?.portalUrl ? { portalUrl: portalRes.portalUrl } : {}),
    project: updatedProject,
  };
}

export function readTopicChallenges(cwd, topicId) {
  const cPath = challengesFilePath(cwd, topicId);
  const st = safeLstat(cPath);
  if (!st) return [];
  if (st.isSymbolicLink() || !st.isFile()) {
    throw makeError('CORRUPT_CHALLENGES_JSONL', `challenges.jsonl ("${cPath}") cannot be a symbolic link or non-file.`);
  }
  return readJsonLinesSafe(cPath, 'CORRUPT_CHALLENGES_JSONL');
}

export function readOpenChallenges(cwd, topicId) {
  return readTopicChallenges(cwd, topicId).filter((c) => String(c.status || '').toUpperCase() === 'OPEN');
}

function normalizeChallengeRound(rawRound, maxRounds, fallbackCompleted = 0) {
  if (rawRound === undefined || rawRound === null || String(rawRound).trim() === '') {
    const rNum = Math.max(0, Math.floor(Number(fallbackCompleted || 0)));
    return { roundNum: rNum, roundId: rNum === 0 ? 'R0' : `r${String(rNum).padStart(2, '0')}` };
  }
  const s = String(rawRound).trim();
  if (/^r?0$/i.test(s)) {
    return { roundNum: 0, roundId: 'R0' };
  }
  return normalizePositiveRound(s, maxRounds);
}

export function evolutionChallenge({
  cwd = process.cwd(),
  topic = 'T1',
  round,
  role = '',
  kind = '',
  claim = '',
  evidenceRefs: rawEvidenceRefs,
  evidence,
  sanityChecked = false,
  proposedAction: rawProposedAction,
  action,
} = {}) {
  const evidenceRefs = rawEvidenceRefs ?? evidence ?? [];
  const proposedAction = rawProposedAction ?? action ?? '';
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const project = projState.project;
  const topicId = validateTopicIdStrict(topic || project?.activeTopic || 'T1');

  assertTopicNotConcluded(resolvedCwd, slug, topicId);

  const bbPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  const bbStat = safeLstat(bbPath);
  if (!bbStat) {
    throw makeError('UNKNOWN_TOPIC', `Topic "${topicId}" is not initialized in memory. Run "project-init" or "memory add-topic" first.`);
  }
  if (bbStat.isSymbolicLink() || !bbStat.isFile()) {
    throw makeError('CORRUPT_BLACKBOARD_JSON', `blackboard.json ("${bbPath}") cannot be a symbolic link or non-file.`);
  }
  let bb;
  try {
    bb = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
  } catch (err) {
    throw makeError('CORRUPT_BLACKBOARD_JSON', `Invalid JSON in "${bbPath}": ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isPlainObject(bb)) {
    throw makeError('CORRUPT_BLACKBOARD_JSON', `blackboard.json ("${bbPath}") must be a JSON object.`);
  }
  bb = sanitizeObj(bb);

  const maxRounds = Number(bb.roundsPerTopic || project?.roundsPerTopic || 99);
  const roundInfo = normalizeChallengeRound(round, maxRounds, bb.completedRounds);

  const cleanRole = String(role ?? '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const normBaseRole = baseShardRole(cleanRole);
  if (!cleanRole || !VALID_CHALLENGE_ROLES.has(normBaseRole)) {
    throw makeError(
      'INVALID_CHALLENGE_ROLE',
      `--role must be res-specialist, fw-integrator, res-evolver, or res-reviewer (got "${role}").`
    );
  }

  const normKind = String(kind ?? '').trim().toUpperCase();
  if (!VALID_CHALLENGE_KINDS.has(normKind)) {
    throw makeError(
      'INVALID_CHALLENGE_KIND',
      `--kind must be BOTTLENECK_MISMATCH, CEILING_LOCKED, EVAL_FLAW, or SERENDIPITY (got "${kind}").`
    );
  }

  const cleanClaim = String(claim ?? '').replace(/\r?\n+/g, ' ').trim();
  if (!cleanClaim) {
    throw makeError('MISSING_CHALLENGE_CLAIM', 'A non-empty --claim is required for evolution challenge.');
  }

  const cleanAction = String(proposedAction ?? '').replace(/\r?\n+/g, ' ').trim();
  if (!cleanAction) {
    throw makeError('MISSING_PROPOSED_ACTION', 'A non-empty --proposed-action is required for evolution challenge.');
  }

  const boolSanity = parseStrictBoolFlag(sanityChecked, 'sanity-checked', false);
  if (!boolSanity) {
    throw makeError(
      'SANITY_CHECK_REQUIRED',
      '--sanity-checked must be explicitly true (confirming low-level implementation bugs, normalization, learning rate, and toy-sample checks have been ruled out before challenging direction).'
    );
  }

  const rawRefs = parseCsvList(evidenceRefs);
  if (rawRefs.length === 0) {
    throw makeError(
      'MISSING_CHALLENGE_EVIDENCE',
      '--evidence-refs must provide at least one real non-empty evidence file under "<cwd>/work/".'
    );
  }
  const verifiedRefs = [];
  for (const ref of rawRefs) {
    const relPosix = verifyWorkspaceSubdirRegularFile(resolvedCwd, realCwd, ref, 'work', 'MISSING_CHALLENGE_EVIDENCE');
    if (!verifiedRefs.includes(relPosix)) {
      verifiedRefs.push(relPosix);
    }
  }

  const existing = readTopicChallenges(resolvedCwd, topicId);
  let seq = existing.length + 1;
  while (existing.some((c) => String(c.challengeId || '').toUpperCase() === `CH-${String(seq).padStart(3, '0')}`)) {
    seq += 1;
  }
  const challengeId = `CH-${String(seq).padStart(3, '0')}`;
  const now = new Date().toISOString();

  const challengeRecord = {
    schemaVersion: '1.4',
    challengeId,
    topicId,
    round: roundInfo.roundNum,
    roundId: roundInfo.roundId,
    role: cleanRole,
    baseRole: normBaseRole,
    kind: normKind,
    status: 'OPEN',
    claim: cleanClaim,
    evidenceRefs: verifiedRefs,
    sanityChecked: true,
    proposedAction: cleanAction,
    createdAt: now,
    audit: null,
  };

  const cFile = challengesFilePath(resolvedCwd, topicId);
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, path.dirname(cFile), 'SYMLINK_FORBIDDEN_IN_WORKSPACE');
  fs.mkdirSync(path.dirname(cFile), { recursive: true });
  fs.appendFileSync(cFile, JSON.stringify(challengeRecord) + '\n', 'utf8');

  const openChallenges = [...existing.filter((c) => c.status === 'OPEN'), challengeRecord];
  bb.openChallenges = openChallenges;
  refreshBlackboardExplorationAdvisor(resolvedCwd, slug, topicId, bb);
  bb.updatedAt = now;
  atomicWriteJson(bbPath, bb);

  return {
    ok: true,
    challengeId,
    topicId,
    round: roundInfo.roundNum,
    roundId: roundInfo.roundId,
    status: 'OPEN',
    kind: normKind,
    role: cleanRole,
    evidenceRefs: verifiedRefs,
    challenge: challengeRecord,
    challengesPath: `.${slug}/memory/topics/${topicId}/challenges.jsonl`,
    openChallengesCount: openChallenges.length,
  };
}

export function evolutionAuditChallenge({
  cwd = process.cwd(),
  topic = 'T1',
  challengeId: rawChallengeId,
  id,
  verdict = '',
  q1ImplClean: rawQ1,
  q1,
  q2FairnessChecked: rawQ2,
  q2,
  q3SunkCostChecked: rawQ3,
  q3,
  reviewerRef: rawReviewerRef,
  reviewer,
  reopenKickoff = false,
  rationale: rawRationale,
  reason,
} = {}) {
  const challengeId = rawChallengeId || id || '';
  const q1ImplClean = rawQ1 !== undefined ? rawQ1 : (q1 ?? false);
  const q2FairnessChecked = rawQ2 !== undefined ? rawQ2 : (q2 ?? false);
  const q3SunkCostChecked = rawQ3 !== undefined ? rawQ3 : (q3 ?? false);
  const reviewerRef = rawReviewerRef || reviewer || '';
  const rationale = rawRationale || reason || '';
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const topicId = validateTopicIdStrict(topic || projState.project?.activeTopic || 'T1');

  assertTopicNotConcluded(resolvedCwd, slug, topicId);

  const normVerdict = String(verdict ?? '').trim().toUpperCase();
  if (!VALID_AUDIT_VERDICTS.has(normVerdict)) {
    throw makeError(
      'INVALID_AUDIT_VERDICT',
      `--verdict must be REJECT_SLOPPY_TRY, APPROVE_TACTICAL_PIVOT, EARLY_STOP_SWITCH_TOPIC, ESCALATE_STRATEGIC_REFRAME, or APPROVE_PARADIGM_ESCAPE (got "${verdict}").`
    );
  }

  const normChId = String(challengeId ?? '').trim().toUpperCase();
  const challenges = readTopicChallenges(resolvedCwd, topicId);
  const idx = challenges.findIndex((c) => String(c.challengeId || '').toUpperCase() === normChId);
  if (!normChId || idx < 0 || String(challenges[idx].status || '').toUpperCase() !== 'OPEN') {
    throw makeError(
      'UNKNOWN_OR_CLOSED_CHALLENGE',
      `Challenge "${challengeId}" does not exist or is no longer OPEN for topic "${topicId}".`
    );
  }

  const cleanRationale = String(rationale ?? '').replace(/\r?\n+/g, ' ').trim();
  if (cleanRationale.length < 10) {
    throw makeError(
      'INVALID_AUDIT_RATIONALE',
      `--rationale must provide objective reasoning of at least 10 characters (got ${cleanRationale.length}).`
    );
  }

  const boolQ1 = parseStrictBoolFlag(q1ImplClean, 'q1-impl-clean', false);
  const boolQ2 = parseStrictBoolFlag(q2FairnessChecked, 'q2-fairness-checked', false);
  const boolQ3 = parseStrictBoolFlag(q3SunkCostChecked, 'q3-sunk-cost-checked', false);
  const boolReopenKickoff = parseStrictBoolFlag(reopenKickoff, 'reopen-kickoff', false);

  const bbPath = path.join(resolvedCwd, `.${slug}`, 'memory', 'topics', topicId, 'blackboard.json');
  const bbStat = safeLstat(bbPath);
  if (!bbStat || bbStat.isSymbolicLink() || !bbStat.isFile()) {
    throw makeError('UNKNOWN_TOPIC', `Topic "${topicId}" blackboard.json is missing or invalid.`);
  }
  const bb = sanitizeObj(JSON.parse(fs.readFileSync(bbPath, 'utf8')));
  const target = challenges[idx];

  let verifiedReviewerRel = null;
  let nextChallengeStatus = 'CLOSED';

  if (normVerdict === 'REJECT_SLOPPY_TRY') {
    nextChallengeStatus = 'REJECTED';
  } else if (normVerdict === 'APPROVE_TACTICAL_PIVOT') {
    if (!boolQ1 || !boolQ3) {
      throw makeError(
        'UNVERIFIED_CHALLENGE_ACCEPTANCE',
        'APPROVE_TACTICAL_PIVOT requires both --q1-impl-clean true and --q3-sunk-cost-checked true (never accept a pivot without verifying implementation cleanliness and sunk-cost discipline).'
      );
    }
    nextChallengeStatus = 'APPROVED_TACTICAL_PIVOT';
  } else if (normVerdict === 'EARLY_STOP_SWITCH_TOPIC') {
    const completedRounds = Number(bb.completedRounds || 0);
    if (
      (target.kind === 'BOTTLENECK_MISMATCH' || target.kind === 'SERENDIPITY' || target.kind === 'EVAL_FLAW') &&
      completedRounds < 2
    ) {
      throw makeError(
        'PREMATURE_TOPIC_SWITCH_NEEDS_METHOD_ITERATION',
        `Topic "${topicId}" has completed only ${completedRounds} round(s) and challenge "${target.challengeId}" is "${target.kind}" (an in-topic method/evaluation signal, not a proven ceiling). Run in-topic vertical method iteration via "--verdict APPROVE_TACTICAL_PIVOT" before switching topics.`
      );
    }
    if (!boolQ1 || !boolQ2 || !boolQ3) {
      throw makeError(
        'UNVERIFIED_CHALLENGE_ACCEPTANCE',
        'EARLY_STOP_SWITCH_TOPIC requires --q1-impl-clean true, --q2-fairness-checked true, and --q3-sunk-cost-checked true.'
      );
    }
    verifiedReviewerRel = verifyEarlyStopReviewReport(
      resolvedCwd,
      realCwd,
      reviewerRef,
      topicId,
      'REVIEWER_CONFIRMATION_REQUIRED'
    );
    nextChallengeStatus = 'APPROVED_EARLY_STOP';
  } else if (normVerdict === 'ESCALATE_STRATEGIC_REFRAME') {
    if (!boolQ1) {
      throw makeError(
        'UNVERIFIED_CHALLENGE_ACCEPTANCE',
        'ESCALATE_STRATEGIC_REFRAME requires --q1-impl-clean true before escalating fundamental premise/dataset flaws to the user.'
      );
    }
    nextChallengeStatus = 'ESCALATED_STRATEGIC_REFRAME';
  } else if (normVerdict === 'APPROVE_PARADIGM_ESCAPE') {
    if (!boolQ1 || !boolQ3) {
      throw makeError(
        'UNVERIFIED_CHALLENGE_ACCEPTANCE',
        'APPROVE_PARADIGM_ESCAPE requires both --q1-impl-clean true and --q3-sunk-cost-checked true before quarantining the current host architecture.'
      );
    }
    nextChallengeStatus = 'APPROVED_PARADIGM_ESCAPE';
  }

  const now = new Date().toISOString();

  const auditObj = {
    verdict: normVerdict,
    q1ImplClean: boolQ1,
    q2FairnessChecked: boolQ2,
    q3SunkCostChecked: boolQ3,
    reviewerRef: verifiedReviewerRel,
    reopenKickoff: normVerdict === 'ESCALATE_STRATEGIC_REFRAME' ? boolReopenKickoff : false,
    retestRequired: normVerdict === 'REJECT_SLOPPY_TRY',
    rationale: cleanRationale,
    auditedAt: now,
  };

  const updatedChallenge = {
    ...target,
    status: nextChallengeStatus,
    audit: auditObj,
    updatedAt: now,
  };
  challenges[idx] = updatedChallenge;

  const cFile = challengesFilePath(resolvedCwd, topicId);
  assertNoSymlinksAlongOrInside(resolvedCwd, realCwd, path.dirname(cFile), 'SYMLINK_FORBIDDEN_IN_WORKSPACE');
  const serializedChallenges = challenges.map((c) => JSON.stringify(c)).join('\n') + '\n';
  atomicWriteText(cFile, serializedChallenges);

  // Apply verdict side-effects to blackboard.json & project.json
  if (normVerdict === 'REJECT_SLOPPY_TRY') {
    bb.lastRejectedChallenge = {
      challengeId: target.challengeId,
      roundId: target.roundId,
      rationale: cleanRationale,
      retestRequired: true,
      rejectedAt: now,
    };
  } else if (normVerdict === 'APPROVE_TACTICAL_PIVOT') {
    const nextRev = Number(bb.livingHypothesisRevision || 0) + 1;
    bb.livingHypothesisRevision = nextRev;
    bb.activeTacticalPivot = {
      challengeId: target.challengeId,
      roundId: target.roundId,
      kind: target.kind,
      claim: target.claim,
      proposedAction: target.proposedAction,
      rationale: cleanRationale,
      livingHypothesisRevision: nextRev,
      approvedAt: now,
    };
    bb.recommendedNextFocus = `TACTICAL_PIVOT (${target.challengeId}): ${target.proposedAction}`;
  } else if (normVerdict === 'EARLY_STOP_SWITCH_TOPIC') {
    bb.earlyStopAuthorized = true;
    bb.earlyStopAudit = {
      challengeId: target.challengeId,
      roundId: target.roundId,
      kind: target.kind,
      reviewerRef: verifiedReviewerRel,
      rationale: cleanRationale,
      authorizedAt: now,
    };
    const deadEnds = Array.isArray(bb.deadEndBlacklist) ? [...bb.deadEndBlacklist] : [];
    if (!deadEnds.some((d) => d.challengeId === target.challengeId)) {
      deadEnds.push({
        topicId,
        round: target.round,
        roundId: target.roundId,
        challengeId: target.challengeId,
        site: target.kind,
        summary: target.claim,
        reason: cleanRationale,
      });
    }
    bb.deadEndBlacklist = deadEnds;
    bb.recommendedNextFocus = `EARLY_STOP_AUTHORIZED (${target.challengeId}): run memory conclude-topic --topic ${topicId} --early-reason VERIFIED_DEAD_END to seal "${topicId}" and switch to next candidate topic.`;
  } else if (normVerdict === 'ESCALATE_STRATEGIC_REFRAME') {
    bb.strategicReframePending = true;
    bb.lastStrategicReframe = {
      challengeId: target.challengeId,
      roundId: target.roundId,
      kind: target.kind,
      rationale: cleanRationale,
      reopenKickoff: boolReopenKickoff,
      escalatedAt: now,
    };
  } else if (normVerdict === 'APPROVE_PARADIGM_ESCAPE') {
    bb.paradigmEscapeAuthorized = true;
    bb.earlyStopAuthorized = true;
    bb.recommendedNextFocus = `PARADIGM_ESCAPE_AUTHORIZED (${target.challengeId}): run brainstorm --scope paradigm and memory conclude-topic --topic ${topicId} --early-reason FRAMEWORK_ESCAPE.`;
  }

  bb.openChallenges = challenges.filter((c) => c.status === 'OPEN');
  const explorationAdvisor = refreshBlackboardExplorationAdvisor(resolvedCwd, slug, topicId, bb);
  bb.updatedAt = now;
  atomicWriteJson(bbPath, bb);

  let decRes = null;
  if (projState.exists && projState.project) {
    if (normVerdict === 'APPROVE_TACTICAL_PIVOT') {
      decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'TACTICAL_PIVOT',
        topicId,
        roundId: target.roundId,
        title: `课题 ${topicId} 技术路线改道`,
        originalPlan: '按当前轮次原定机制与作用位点继续探索',
        empiricalFinding: `${target.claim}（拟调整：${target.proposedAction}）`,
        evidenceRefs: target.evidenceRefs,
        context: { challengeId: target.challengeId },
      });
    } else if (normVerdict === 'EARLY_STOP_SWITCH_TOPIC') {
      decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'TOPIC_SWITCH',
        topicId,
        roundId: target.roundId,
        title: `提前止损封存 ${topicId} 并切换课题`,
        originalPlan: `继续在课题 ${topicId} 完成剩余探索轮次`,
        empiricalFinding: `${target.claim}（独立评审已核实上限锁死）`,
        evidenceRefs: [
          ...(Array.isArray(target.evidenceRefs) ? target.evidenceRefs : []),
          ...(verifiedReviewerRel ? [verifiedReviewerRel] : []),
        ],
        context: { challengeId: target.challengeId, alreadyConcluded: false },
      });
    } else if (normVerdict === 'ESCALATE_STRATEGIC_REFRAME') {
      decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'STRATEGIC_REFRAME',
        topicId,
        roundId: target.roundId,
        title: `开题大前提或基准集硬伤重审 (${topicId})`,
        originalPlan: '基于原定基准数据集与评估前提推进实验',
        empiricalFinding: `${target.claim}（核查说明：${cleanRationale}）`,
        evidenceRefs: target.evidenceRefs,
        context: { challengeId: target.challengeId, reopenKickoff: boolReopenKickoff },
      });
      const postDecProj = readProjectConfig(resolvedCwd, slug);
      const baseProj = postDecProj.exists && postDecProj.project ? postDecProj.project : projState.project;
      const updatedProj = {
        ...baseProj,
        strategicReframePending: true,
        ...(boolReopenKickoff ? { kickoffRequired: true, kickoffApproved: false } : {}),
        updatedAt: now,
      };
      atomicWriteJson(projState.path, updatedProj);
      writeDecisionGovernanceSeal(resolvedCwd, updatedProj, slug);
    } else if (normVerdict === 'APPROVE_PARADIGM_ESCAPE') {
      decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'PARADIGM_ESCAPE',
        topicId,
        roundId: target.roundId,
        title: `连续多课题底座框架见顶 · 启动跨代双引擎破框 (${topicId})`,
        originalPlan: '继续沿用既有共享底座模块进行局部槽位微调',
        empiricalFinding: `${target.claim}（核查结论：${cleanRationale}）`,
        evidenceRefs: target.evidenceRefs,
        context: { challengeId: target.challengeId, exhaustedFamily: bb.paradigmFamily || bb.sharedHarness || 'default' },
      });
    }
  }

  return {
    ok: true,
    topicId,
    challengeId: target.challengeId,
    verdict: normVerdict,
    status: nextChallengeStatus,
    audit: auditObj,
    challenge: updatedChallenge,
    livingHypothesisRevision: Number(bb.livingHypothesisRevision || 0),
    activeTacticalPivot: bb.activeTacticalPivot || null,
    earlyStopAuthorized: Boolean(bb.earlyStopAuthorized === true),
    strategicReframePending: Boolean(bb.strategicReframePending === true),
    reopenKickoff: normVerdict === 'ESCALATE_STRATEGIC_REFRAME' ? boolReopenKickoff : false,
    explorationAdvisor,
    ...(decRes
      ? {
          decisionId: decRes.decisionId,
          decisionStatus: decRes.status,
          userDecisionRequired: Boolean(decRes.userDecisionRequired),
          pendingUserDecision: decRes.pendingUserDecision || null,
        }
      : {}),
  };
}

export function assertVerifiedEarlyStop(resolvedCwd, topicId, bb) {
  const absCwd = path.resolve(resolvedCwd);
  const realCwd = resolveDeepestRealPath(absCwd);
  const expectedChallengeId =
    isPlainObject(bb) &&
    bb.earlyStopAuthorized === true &&
    isPlainObject(bb.earlyStopAudit) &&
    typeof bb.earlyStopAudit.challengeId === 'string' &&
    bb.earlyStopAudit.challengeId.trim().length > 0
      ? bb.earlyStopAudit.challengeId.trim().toUpperCase()
      : '';
  if (!expectedChallengeId) {
    throw makeError(
      'UNAUDITED_EARLY_STOP',
      `Cannot conclude topic "${topicId}" early with VERIFIED_DEAD_END: no approved "evolution audit-challenge --verdict EARLY_STOP_SWITCH_TOPIC" authorization exists.`
    );
  }
  const challenges = readTopicChallenges(absCwd, topicId);
  const matchingAudit = challenges.find(
    (c) =>
      String(c.topicId || '') === topicId &&
      String(c.challengeId || '').trim().toUpperCase() === expectedChallengeId &&
      String(c.status || '').toUpperCase() === 'APPROVED_EARLY_STOP' &&
      c.sanityChecked === true &&
      Array.isArray(c.evidenceRefs) &&
      c.evidenceRefs.length > 0 &&
      isPlainObject(c.audit) &&
      c.audit.verdict === 'EARLY_STOP_SWITCH_TOPIC' &&
      c.audit.q1ImplClean === true &&
      c.audit.q2FairnessChecked === true &&
      c.audit.q3SunkCostChecked === true &&
      typeof c.audit.reviewerRef === 'string' &&
      c.audit.reviewerRef.trim().length > 0
  );
  if (!matchingAudit) {
    throw makeError(
      'UNAUDITED_EARLY_STOP',
      `Cannot conclude topic "${topicId}" early with VERIFIED_DEAD_END: missing verified EARLY_STOP_SWITCH_TOPIC challenge record ("${expectedChallengeId}") in challenges.jsonl.`
    );
  }
  for (const evRef of matchingAudit.evidenceRefs) {
    verifyWorkspaceSubdirRegularFile(absCwd, realCwd, evRef, 'work', 'UNAUDITED_EARLY_STOP');
  }
  verifyEarlyStopReviewReport(absCwd, realCwd, matchingAudit.audit.reviewerRef, topicId, 'UNAUDITED_EARLY_STOP');
  return matchingAudit;
}

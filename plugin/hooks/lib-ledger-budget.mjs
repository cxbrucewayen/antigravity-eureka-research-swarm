/**
 * Eureka Research Swarm v2.8.0 — Shared Ledger Workspace Helpers, Budget Gate,
 * ARIS Smoke Gate, Stage 2 Config Fingerprint Cache, Concurrency Queue & Run Ledger.
 *
 * Layering guarantee (Strict One-Way Acyclic Dependency Graph):
 *   - Imports ONLY `node:*` built-ins and lower-level hooks (`lib-swarm-scope.mjs`,
 *     `lib-evolution-core.mjs`, `lib-decision-gate.mjs`, `lib-portal-renderer.mjs`).
 *   - NEVER imports `lib-workspace-layout.mjs`, `lib-topic-memory.mjs`,
 *     `research-ledger-cli.mjs`, or `swarm-mcp-server.mjs`.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  hasWindowsAdsStream,
  isPlainObject,
  pluginSlug,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  safeOwnGet,
  validateProjectManifestObject,
} from './lib-swarm-scope.mjs';
import {
  VALID_V13_MODALITIES,
  candidatesFilePath as candidatesFilePathCore,
  challengesFilePath as challengesFilePathCore,
  donorsRootDirPath as donorsRootDirPathCore,
  eventsFilePath as eventsFilePathCore,
  experienceBoardFilePath as experienceBoardFilePathCore,
  readOpenChallenges as readOpenChallengesCore,
  readTopicChallenges as readTopicChallengesCore,
} from './lib-evolution-core.mjs';
import {
  DECISION_BRIEF_REL_PATH,
  assertUserGovernanceClear,
  consumeApprovedDecisionToken,
  requestOrRecordDecision,
} from './lib-decision-gate.mjs';
import { autoRefreshProjectPortalSafe } from './lib-portal-renderer.mjs';

export function attachLivePortalMeta(resultObj, targetCwd, focusTopic = '') {
  const portalRes = autoRefreshProjectPortalSafe(targetCwd, {
    includeDeliverables: false,
    ...(focusTopic ? { focusTopic } : {}),
  });
  if (!portalRes) return resultObj;
  return {
    ...resultObj,
    controlPortalPath: portalRes.controlPortalPath,
    ...(portalRes.portalUrl ? { portalUrl: portalRes.portalUrl } : {}),
  };
}

export function candidatesFilePath(cwd, topicId) {
  return candidatesFilePathCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export function challengesFilePath(cwd, topicId) {
  return challengesFilePathCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export function donorsRootDirPath(cwd, topicId) {
  return donorsRootDirPathCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export function eventsFilePath(cwd, topicId) {
  return eventsFilePathCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export function experienceBoardFilePath(cwd, topicId) {
  return experienceBoardFilePathCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export function readOpenChallenges(cwd, topicId) {
  return readOpenChallengesCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export function readTopicChallenges(cwd, topicId) {
  return readTopicChallengesCore(resolveCanonicalProjectRoot(cwd), topicId);
}

export const VALID_OUTCOME_TYPES = new Set([
  'POSITIVE',
  'NEGATIVE',
  'COUNTEREXAMPLE',
  'INSUFFICIENT_EVIDENCE',
  'IMPL_ERROR',
  'TRANSIENT_INFRA',
]);
export const VALID_REVIEW_VERDICTS = new Set(['PASS', 'REVISE']);
export const VALID_EVOLVE_DECISIONS = new Set([
  'DRAFT',
  'DEBUG',
  'KEEP',
  'MODIFY',
  'BRANCH',
  'PRUNE',
  'CONCLUDE',
]);
export const VALID_FAILURE_KINDS = new Set(['TRANSIENT', 'IMPL_BUG', 'SCIENTIFIC_NEGATIVE']);

export function makeError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

export function controlDir(cwd) {
  return path.join(resolveCanonicalProjectRoot(cwd || process.cwd()), `.${pluginSlug()}`);
}

export function budgetFilePath(cwd) {
  return path.join(controlDir(cwd), 'budget.json');
}

export function ledgerFilePath(cwd) {
  return path.join(controlDir(cwd), 'ledger.jsonl');
}

export function cacheFilePath(cwd) {
  return path.join(controlDir(cwd), 'cache-index.json');
}

export function hasNonEmptyArtifact(targetPath) {
  if (!targetPath || !fs.existsSync(targetPath)) return false;
  try {
    const lst = fs.lstatSync(targetPath);
    if (lst.isSymbolicLink()) return false;
    if (lst.isFile()) return lst.size > 0;
    if (lst.isDirectory()) {
      for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        if (hasNonEmptyArtifact(path.join(targetPath, entry.name))) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function resolveInsideWorkspace(resolvedCwd, target, label = 'artifact') {
  const slug = pluginSlug();
  const raw = String(target ?? '').trim();
  if (!raw || raw.includes('\0') || /^(?:\\\\|\/\/)/.test(raw) || hasWindowsAdsStream(raw)) {
    throw makeError(
      'OUTSIDE_WORKSPACE_PATH',
      `${label} "${target}" must be a valid path strictly inside the project workspace.`
    );
  }
  const realBase = resolveDeepestRealPath(path.resolve(resolvedCwd));
  const candidateAbs = path.resolve(realBase, raw);
  if (hasWindowsAdsStream(raw, candidateAbs)) {
    throw makeError('OUTSIDE_WORKSPACE_PATH', `${label} "${target}" contains forbidden NTFS stream colon.`);
  }
  const realTarget = resolveDeepestRealPath(candidateAbs);
  const rawRel = path.relative(realBase, realTarget);
  if (
    !rawRel ||
    rawRel === '.' ||
    rawRel === '..' ||
    rawRel.startsWith(`..${path.sep}`) ||
    rawRel.startsWith('../') ||
    path.isAbsolute(rawRel) ||
    /^[a-zA-Z]:/.test(rawRel)
  ) {
    throw makeError(
      'OUTSIDE_WORKSPACE_PATH',
      `${label} "${target}" escapes the project workspace "${resolvedCwd}".`
    );
  }
  const relPosix = rawRel.replace(/\\/g, '/').replace(/\/+$/g, '');
  const lower = relPosix.toLowerCase();
  const ctrlPrefix = `.${slug.toLowerCase()}`;
  if (lower === ctrlPrefix || lower.startsWith(`${ctrlPrefix}/`) || lower === '.git' || lower.startsWith('.git/')) {
    throw makeError(
      'OUTSIDE_WORKSPACE_PATH',
      `${label} "${target}" cannot target protected control directory "${relPosix}".`
    );
  }
  return { absPath: realTarget, relPosix };
}

export function requireNonNegativeFinite(val, name) {
  if (typeof val === 'boolean' || val === null || val === '') {
    throw makeError('INVALID_NUMERIC_PARAM', `"${name}" must be a finite non-negative number (got "${val}").`);
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) {
    throw makeError('INVALID_NUMERIC_PARAM', `"${name}" must be a finite non-negative number (got "${val}").`);
  }
  return n;
}

export function requireFiniteNumber(val, name) {
  if (typeof val === 'boolean' || val === null || val === '') {
    throw makeError('INVALID_NUMERIC_PARAM', `"${name}" must be a finite number (got "${val}").`);
  }
  const n = Number(val);
  if (!Number.isFinite(n)) {
    throw makeError('INVALID_NUMERIC_PARAM', `"${name}" must be a finite number (got "${val}").`);
  }
  return n;
}

export function canonicalizeSpec(value) {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeSpec(item));
  }
  if (value !== null && typeof value === 'object') {
    const sorted = Object.create(null);
    for (const key of Object.keys(value).sort()) {
      if (FORBIDDEN_OBJECT_KEYS.has(key)) continue;
      sorted[key] = canonicalizeSpec(value[key]);
    }
    return sorted;
  }
  return value;
}

export function parseJsonParam(raw, fallback = {}) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch (err) {
    throw makeError('INVALID_JSON_PARAM', `Failed to parse JSON parameter: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function computeConfigFingerprint({
  codeHash = '',
  datasetVersion = '',
  methodParams = {},
  envSpec = '',
  seed = '',
} = {}) {
  const parsedMethod = typeof methodParams === 'string' ? parseJsonParam(methodParams, {}) : methodParams;
  const normalizedSpec = canonicalizeSpec({
    codeHash: String(codeHash ?? ''),
    datasetVersion: String(datasetVersion ?? ''),
    envSpec: String(envSpec ?? ''),
    methodParams: parsedMethod ?? {},
    seed: String(seed ?? ''),
  });
  const hex = crypto.createHash('sha256').update(JSON.stringify(normalizedSpec), 'utf8').digest('hex');
  return {
    fingerprint: `sha256:${hex}`,
    normalizedSpec,
  };
}

function readBudgetOrThrow(cwd) {
  const p = budgetFilePath(cwd);
  if (!fs.existsSync(p)) {
    throw makeError('BUDGET_UNINITIALIZED', `Budget file "${p}" not found. Run "research-ledger-cli.mjs init" first.`);
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!isPlainObject(parsed)) {
      throw new Error('Root must be a JSON object');
    }
    return parsed;
  } catch (err) {
    throw makeError('CORRUPT_BUDGET_JSON', `Corrupt budget.json at "${p}": ${err instanceof Error ? err.message : String(err)}`);
  }
}

function readOrInitCacheIndex(cwd) {
  const p = cacheFilePath(cwd);
  if (!fs.existsSync(p)) {
    return { schemaVersion: 1, entries: Object.create(null) };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!isPlainObject(parsed) || !isPlainObject(parsed.entries)) {
      throw new Error('Missing plain entries object');
    }
    const safeEntries = Object.create(null);
    for (const [k, v] of Object.entries(parsed.entries)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && isPlainObject(v)) {
        safeEntries[k] = v;
      }
    }
    parsed.entries = safeEntries;
    return parsed;
  } catch (err) {
    throw makeError('CORRUPT_CACHE_INDEX', `Corrupt cache-index.json at "${p}": ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function initResearchWorkspace({
  cwd = process.cwd(),
  entryType = 'C',
  preset = 'standard',
  maxRounds = 5,
  maxGpuHours = 8,
  maxWallMinutes = 240,
  maxApiUsd = 20,
  maxTokens = 2000000,
  maxActiveSlots = 2,
  minSignificantDelta = 0.005,
  diminishingReturnsLimit = 3,
  overwrite = false,
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const dir = controlDir(resolvedCwd);
  fs.mkdirSync(dir, { recursive: true });

  const entry = String(entryType || 'C').toUpperCase();
  if (!['A', 'B', 'C'].includes(entry)) {
    throw makeError('INVALID_ENTRY_TYPE', `entryType must be A, B, or C (got "${entryType}").`);
  }
  const normPreset = String(preset || 'standard').toLowerCase();
  if (!['lite', 'standard', 'full'].includes(normPreset)) {
    throw makeError('INVALID_PRESET', `preset must be lite, standard, or full (got "${preset}").`);
  }

  const numMaxRounds = requireNonNegativeFinite(maxRounds, 'maxRounds');
  const numMaxGpuHours = requireNonNegativeFinite(maxGpuHours, 'maxGpuHours');
  const numMaxWallMinutes = requireNonNegativeFinite(maxWallMinutes, 'maxWallMinutes');
  const numMaxApiUsd = requireNonNegativeFinite(maxApiUsd, 'maxApiUsd');
  const numMaxTokens = requireNonNegativeFinite(maxTokens, 'maxTokens');
  const numMaxSlots = Math.floor(requireNonNegativeFinite(maxActiveSlots, 'maxActiveSlots'));
  const numMinDelta = requireNonNegativeFinite(minSignificantDelta, 'minSignificantDelta');
  const numDimLimit = requireNonNegativeFinite(diminishingReturnsLimit, 'diminishingReturnsLimit');

  const now = new Date().toISOString();
  const budgetPath = budgetFilePath(resolvedCwd);
  const ledgerPath = ledgerFilePath(resolvedCwd);
  const cachePath = cacheFilePath(resolvedCwd);

  const budget = {
    schemaVersion: 1,
    plugin: slug,
    entryType: entry,
    preset: normPreset,
    limits: {
      maxRounds: numMaxRounds,
      maxGpuHours: numMaxGpuHours,
      maxWallMinutes: numMaxWallMinutes,
      maxApiUsd: numMaxApiUsd,
      maxTokens: numMaxTokens,
      maxActiveSlots: numMaxSlots,
    },
    consumed: {
      rounds: 0,
      gpuHours: 0,
      wallMinutes: 0,
      apiUsd: 0,
      tokens: 0,
    },
    convergence: {
      minSignificantDelta: numMinDelta,
      diminishingReturnsLimit: numDimLimit,
    },
    smokeGates: {},
    activeRuns: {},
    readyQueue: [],
    updatedAt: now,
  };

  if (overwrite || !fs.existsSync(budgetPath)) {
    atomicWriteJson(budgetPath, budget);
  }
  if (overwrite || !fs.existsSync(ledgerPath)) {
    fs.writeFileSync(ledgerPath, '', 'utf8');
  }
  if (overwrite || !fs.existsSync(cachePath)) {
    atomicWriteJson(cachePath, { schemaVersion: 1, entries: {} });
  }

  const activeBudget = JSON.parse(fs.readFileSync(budgetPath, 'utf8'));
  return {
    ok: true,
    budgetPath,
    ledgerPath,
    cachePath,
    budget: activeBudget,
  };
}

function evaluateBudgetRatios(budget) {
  const pairs = [
    ['rounds', budget?.consumed?.rounds ?? 0, budget?.limits?.maxRounds ?? 0],
    ['gpuHours', budget?.consumed?.gpuHours ?? 0, budget?.limits?.maxGpuHours ?? 0],
    ['wallMinutes', budget?.consumed?.wallMinutes ?? 0, budget?.limits?.maxWallMinutes ?? 0],
    ['apiUsd', budget?.consumed?.apiUsd ?? 0, budget?.limits?.maxApiUsd ?? 0],
    ['tokens', budget?.consumed?.tokens ?? 0, budget?.limits?.maxTokens ?? 0],
  ];
  const ratios = {};
  let maxRatio = 0;
  for (const [dim, used, limit] of pairs) {
    if (Number(limit) > 0) {
      const r = Number((Number(used) / Number(limit)).toFixed(9));
      ratios[dim] = r;
      if (r > maxRatio) maxRatio = r;
    } else {
      ratios[dim] = 0;
    }
  }
  let status = 'OK';
  if (maxRatio >= 1) status = 'BUDGET_EXHAUSTED';
  else if (maxRatio >= 0.8) status = 'SOFT_WARN_80';

  return {
    status,
    maxRatio,
    ratios,
    limits: budget.limits,
    consumed: budget.consumed,
    budget,
  };
}

export function getBudgetStatus({ cwd = process.cwd() } = {}) {
  const budget = readBudgetOrThrow(cwd);
  return evaluateBudgetRatios(budget);
}

export function consumeBudget({
  cwd = process.cwd(),
  rounds = 0,
  gpuHours = 0,
  wallMinutes = 0,
  apiUsd = 0,
  tokens = 0,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const slug = pluginSlug();
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  const deltaRounds = requireNonNegativeFinite(rounds ?? 0, 'rounds');
  const deltaGpu = requireNonNegativeFinite(gpuHours ?? 0, 'gpuHours');
  const deltaWall = requireNonNegativeFinite(wallMinutes ?? 0, 'wallMinutes');
  const deltaUsd = requireNonNegativeFinite(apiUsd ?? 0, 'apiUsd');
  const deltaTokens = requireNonNegativeFinite(tokens ?? 0, 'tokens');

  const budget = readBudgetOrThrow(resolvedCwd);
  const prevEval = evaluateBudgetRatios(budget);
  const prevRounds = requireNonNegativeFinite(budget.consumed?.rounds ?? 0, 'consumed.rounds');
  const prevGpu = requireNonNegativeFinite(budget.consumed?.gpuHours ?? 0, 'consumed.gpuHours');
  const prevWall = requireNonNegativeFinite(budget.consumed?.wallMinutes ?? 0, 'consumed.wallMinutes');
  const prevUsd = requireNonNegativeFinite(budget.consumed?.apiUsd ?? 0, 'consumed.apiUsd');
  const prevTokens = requireNonNegativeFinite(budget.consumed?.tokens ?? 0, 'consumed.tokens');

  budget.consumed = {
    rounds: Number((prevRounds + deltaRounds).toFixed(6)),
    gpuHours: Number((prevGpu + deltaGpu).toFixed(6)),
    wallMinutes: Number((prevWall + deltaWall).toFixed(6)),
    apiUsd: Number((prevUsd + deltaUsd).toFixed(6)),
    tokens: Math.round(prevTokens + deltaTokens),
  };
  budget.updatedAt = new Date().toISOString();
  atomicWriteJson(budgetFilePath(resolvedCwd), budget);
  const nextEval = evaluateBudgetRatios(budget);

  let decRes = null;
  if (prevEval.maxRatio < 0.8 && nextEval.maxRatio >= 0.8 && !budget.softAlert80Triggered) {
    budget.softAlert80Triggered = true;
    atomicWriteJson(budgetFilePath(resolvedCwd), budget);
    if (projState.exists && projState.project) {
      const budgetTopicId = projState.project.activeTopic || null;
      if (!consumeApprovedDecisionToken({ cwd: resolvedCwd, kind: 'BUDGET_ESCALATION', topicId: budgetTopicId, slug })) {
        decRes = requestOrRecordDecision({
          cwd: resolvedCwd,
          kind: 'BUDGET_ESCALATION',
          topicId: budgetTopicId,
          title: '累计实验资源消耗已达 80% 预警线',
          originalPlan: '在预设资源额度内完成多轮探索与完备性实验',
          empiricalFinding: `当前资源最大使用率已达 ${(nextEval.maxRatio * 100).toFixed(1)}%，首次跨过 80% 预算预警线`,
        });
      }
    }
  }

  return {
    ...nextEval,
    ...(decRes
      ? {
          decisionId: decRes.decisionId,
          decisionStatus: decRes.status,
          userDecisionRequired: Boolean(decRes.userDecisionRequired),
          pendingUserDecision: decRes.pendingUserDecision || null,
          briefPath: DECISION_BRIEF_REL_PATH,
        }
      : {}),
  };
}

export function recordSmokeGate({
  cwd = process.cwd(),
  round = 1,
  route = 'main',
  passed = false,
  artifact = '',
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const numRound = requireNonNegativeFinite(round, 'round');
  const normRoute = String(route || 'main').trim();
  if (!normRoute || FORBIDDEN_OBJECT_KEYS.has(normRoute)) {
    throw makeError('INVALID_ROUTE_KEY', `Invalid route key "${route}".`);
  }
  const budget = readBudgetOrThrow(resolvedCwd);
  const boolPassed =
    typeof passed === 'string' && passed.trim().toLowerCase() === 'passed'
      ? true
      : parseStrictBoolean(passed, 'passed', false);

  const rawArtifact = String(artifact || '').trim();
  let safeArtifactRel = '';
  if (rawArtifact) {
    safeArtifactRel = resolveInsideWorkspace(resolvedCwd, rawArtifact, 'smoke-gate artifact').relPosix;
  } else if (boolPassed) {
    throw makeError('MISSING_SMOKE_ARTIFACT', 'A workspace-relative --artifact path is required when recording passed=true.');
  }

  const key = `${numRound}:${normRoute}`;
  if (FORBIDDEN_OBJECT_KEYS.has(key)) {
    throw makeError('INVALID_ROUTE_KEY', `Forbidden smoke-gate key "${key}".`);
  }
  const safeGates = Object.create(null);
  if (isPlainObject(budget.smokeGates)) {
    for (const [k, v] of Object.entries(budget.smokeGates)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && isPlainObject(v)) safeGates[k] = v;
    }
  }
  safeGates[key] = {
    passed: boolPassed,
    artifact: safeArtifactRel,
    updatedAt: new Date().toISOString(),
  };
  budget.smokeGates = safeGates;
  budget.updatedAt = new Date().toISOString();
  atomicWriteJson(budgetFilePath(resolvedCwd), budget);
  return { ok: true, key, gate: safeGates[key] };
}

export function lookupCache({ cwd = process.cwd(), fingerprint } = {}) {
  const resolvedCwd = path.resolve(cwd);
  const fp = String(fingerprint || '').trim();
  if (!fp) {
    return { hit: false, reason: 'EMPTY_FINGERPRINT' };
  }
  if (FORBIDDEN_OBJECT_KEYS.has(fp)) {
    return { hit: false, reason: 'CACHE_MISS' };
  }
  const cache = readOrInitCacheIndex(resolvedCwd);
  const entry = safeOwnGet(cache.entries, fp);
  if (!entry) {
    return { hit: false, reason: 'CACHE_MISS' };
  }
  if (entry.status !== 'VALID') {
    return { hit: false, reason: `ENTRY_STATUS_${entry.status}`, entry };
  }

  let absArtifact = '';
  const canonicalCwd = resolveCanonicalProjectRoot(resolvedCwd);
  if (typeof entry.artifactDir === 'string' && entry.artifactDir.trim()) {
    try {
      absArtifact = resolveInsideWorkspace(resolvedCwd, entry.artifactDir, 'cache artifactDir').absPath;
    } catch {
      absArtifact = '';
    }
    if ((!absArtifact || !hasNonEmptyArtifact(absArtifact)) && canonicalCwd !== resolvedCwd) {
      try {
        absArtifact = resolveInsideWorkspace(canonicalCwd, entry.artifactDir, 'cache artifactDir').absPath;
      } catch {
        absArtifact = '';
      }
    }
  }
  if (!absArtifact || !hasNonEmptyArtifact(absArtifact)) {
    entry.status = 'STALE_MISSING';
    entry.updatedAt = new Date().toISOString();
    atomicWriteJson(cacheFilePath(resolvedCwd), cache);
    return { hit: false, reason: 'STALE_ARTIFACT_MISSING', entry };
  }

  entry.hitCount = (entry.hitCount || 0) + 1;
  entry.updatedAt = new Date().toISOString();
  atomicWriteJson(cacheFilePath(resolvedCwd), cache);
  return { hit: true, reason: 'VALID_CACHE_HIT', entry };
}

export function recordCacheSuccess({
  cwd = process.cwd(),
  fingerprint,
  normalizedSpec = null,
  artifactDir,
  metrics = {},
  round = 1,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const fp = String(fingerprint || '').trim();
  if (!fp) throw makeError('MISSING_FINGERPRINT', 'fingerprint is required for cache record-success.');
  if (FORBIDDEN_OBJECT_KEYS.has(fp)) {
    throw makeError('INVALID_FINGERPRINT', `Forbidden reserved key "${fp}" for fingerprint.`);
  }
  if (!artifactDir) throw makeError('MISSING_ARTIFACT_DIR', 'artifactDir is required for cache record-success.');
  const safeArtifact = resolveInsideWorkspace(resolvedCwd, artifactDir, 'artifactDir');
  const numRound = requireNonNegativeFinite(round, 'round');

  const cache = readOrInitCacheIndex(resolvedCwd);
  const prev = safeOwnGet(cache.entries, fp);
  const parsedMetrics = typeof metrics === 'string' ? parseJsonParam(metrics, {}) : metrics;
  const now = new Date().toISOString();

  cache.entries[fp] = {
    fingerprint: fp,
    normalizedSpec: normalizedSpec ?? prev?.normalizedSpec ?? null,
    status: 'VALID',
    artifactDir: safeArtifact.relPosix,
    metrics: parsedMetrics ?? {},
    createdRound: numRound,
    hitCount: prev?.hitCount ?? 0,
    transientRetries: prev?.transientRetries ?? 0,
    maxTransientRetries: prev?.maxTransientRetries ?? 2,
    lastError: null,
    updatedAt: now,
  };
  atomicWriteJson(cacheFilePath(resolvedCwd), cache);
  return { ok: true, entry: cache.entries[fp] };
}

export function recordCacheFailure({
  cwd = process.cwd(),
  fingerprint,
  failureKind,
  error = '',
  maxRetries = 2,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const fp = String(fingerprint || '').trim();
  if (!fp) throw makeError('MISSING_FINGERPRINT', 'fingerprint is required for cache record-failure.');
  if (FORBIDDEN_OBJECT_KEYS.has(fp)) {
    throw makeError('INVALID_FINGERPRINT', `Forbidden reserved key "${fp}" for fingerprint.`);
  }
  const kind = String(failureKind || '').trim().toUpperCase();
  if (!VALID_FAILURE_KINDS.has(kind)) {
    throw makeError(
      'INVALID_FAILURE_KIND',
      `failureKind must be TRANSIENT, IMPL_BUG, or SCIENTIFIC_NEGATIVE (got "${failureKind}").`
    );
  }

  let budgetExhausted = false;
  if (fs.existsSync(budgetFilePath(resolvedCwd))) {
    budgetExhausted = getBudgetStatus({ cwd: resolvedCwd }).status === 'BUDGET_EXHAUSTED';
  }

  const cache = readOrInitCacheIndex(resolvedCwd);
  const prev = safeOwnGet(cache.entries, fp) || {
    fingerprint: fp,
    normalizedSpec: null,
    artifactDir: null,
    metrics: {},
    createdRound: 1,
    hitCount: 0,
    transientRetries: 0,
  };
  const limit = requireNonNegativeFinite(maxRetries ?? prev.maxTransientRetries ?? 2, 'maxRetries');
  const now = new Date().toISOString();

  if (kind === 'TRANSIENT') {
    const retries = (prev.transientRetries || 0) + 1;
    const canRetry = retries <= limit && !budgetExhausted;
    const action = canRetry ? 'RETRY_ALLOWED' : 'RETRY_EXHAUSTED_ESCALATE';
    const backoffMs = canRetry ? 1000 * 2 ** (retries - 1) : 0;
    cache.entries[fp] = {
      ...prev,
      status: canRetry ? 'TRANSIENT_RETRYING' : 'TRANSIENT_EXHAUSTED',
      transientRetries: retries,
      maxTransientRetries: limit,
      lastError: String(error || 'Transient infrastructure failure'),
      updatedAt: now,
    };
    atomicWriteJson(cacheFilePath(resolvedCwd), cache);
    return {
      ok: true,
      failureKind: kind,
      action,
      transientRetries: retries,
      maxRetries: limit,
      backoffMs,
      entry: cache.entries[fp],
    };
  }

  if (kind === 'IMPL_BUG') {
    cache.entries[fp] = {
      ...prev,
      status: 'IMPL_BUG',
      maxTransientRetries: limit,
      lastError: String(error || 'Deterministic implementation bug'),
      updatedAt: now,
    };
    atomicWriteJson(cacheFilePath(resolvedCwd), cache);
    return {
      ok: true,
      failureKind: kind,
      action: 'ROUTE_TO_3_STRIKE_FIX',
      transientRetries: prev.transientRetries || 0,
      backoffMs: 0,
      entry: cache.entries[fp],
    };
  }

  // SCIENTIFIC_NEGATIVE -> zero infra retries; seal directly as first-class scientific evidence
  cache.entries[fp] = {
    ...prev,
    status: 'SCIENTIFIC_NEGATIVE',
    transientRetries: 0,
    maxTransientRetries: limit,
    lastError: error ? String(error) : null,
    updatedAt: now,
  };
  atomicWriteJson(cacheFilePath(resolvedCwd), cache);
  return {
    ok: true,
    failureKind: kind,
    action: 'SEAL_AS_VALID_EVIDENCE',
    transientRetries: 0,
    backoffMs: 0,
    entry: cache.entries[fp],
  };
}

function normalizeBudgetConcurrency(budget) {
  const rawMax = budget?.limits?.maxActiveSlots ?? budget?.maxActiveSlots ?? 2;
  const maxActiveSlots = Number.isFinite(Number(rawMax)) && Number(rawMax) >= 0 ? Math.floor(Number(rawMax)) : 2;

  const activeRuns = Object.create(null);
  if (isPlainObject(budget?.activeRuns)) {
    for (const [k, v] of Object.entries(budget.activeRuns)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && isPlainObject(v)) {
        activeRuns[k] = { ...v };
      }
    }
  }

  const readyQueue = [];
  if (Array.isArray(budget?.readyQueue)) {
    for (const item of budget.readyQueue) {
      if (isPlainObject(item) && typeof item.key === 'string' && item.key && !FORBIDDEN_OBJECT_KEYS.has(item.key)) {
        readyQueue.push({
          key: item.key,
          round: Number(item.round ?? 1),
          route: String(item.route || 'main'),
          priority: Number.isFinite(Number(item.priority)) ? Number(item.priority) : 0,
          fingerprint: String(item.fingerprint || ''),
          enqueuedAt: String(item.enqueuedAt || new Date(0).toISOString()),
        });
      }
    }
  }
  sortReadyQueue(readyQueue);
  return { maxActiveSlots, activeRuns, readyQueue };
}

function sortReadyQueue(queue) {
  queue.sort((a, b) => {
    const prioDiff = Number(b.priority || 0) - Number(a.priority || 0);
    if (prioDiff !== 0) return prioDiff;
    return String(a.enqueuedAt || '').localeCompare(String(b.enqueuedAt || ''));
  });
  return queue;
}

export function getQueueStatus({ cwd = process.cwd() } = {}) {
  const resolvedCwd = path.resolve(cwd);
  const budget = readBudgetOrThrow(resolvedCwd);
  const { maxActiveSlots, activeRuns, readyQueue } = normalizeBudgetConcurrency(budget);
  return {
    ok: true,
    maxActiveSlots,
    activeSlotsUsed: Object.keys(activeRuns).length,
    queueLength: readyQueue.length,
    nextReady: readyQueue.length > 0 ? readyQueue[0] : null,
    activeRuns,
    readyQueue,
  };
}

export function releaseSlot({
  cwd = process.cwd(),
  round = 1,
  route = 'main',
  promoteNext = false,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const numRound = requireNonNegativeFinite(round, 'round');
  const normRoute = String(route || 'main').trim();
  if (!normRoute || FORBIDDEN_OBJECT_KEYS.has(normRoute)) {
    throw makeError('INVALID_ROUTE_KEY', `Invalid route key "${route}".`);
  }
  const key = `${numRound}:${normRoute}`;
  const budget = readBudgetOrThrow(resolvedCwd);
  const { maxActiveSlots, activeRuns, readyQueue } = normalizeBudgetConcurrency(budget);

  const released = Object.hasOwn(activeRuns, key);
  if (released) {
    delete activeRuns[key];
  }

  let promoted = false;
  const nextReady = readyQueue.length > 0 ? { ...readyQueue[0] } : null;
  if (
    Boolean(promoteNext) &&
    nextReady &&
    (maxActiveSlots === 0 || Object.keys(activeRuns).length < maxActiveSlots)
  ) {
    readyQueue.shift();
    activeRuns[nextReady.key] = {
      round: nextReady.round,
      route: nextReady.route,
      priority: nextReady.priority,
      startedAt: new Date().toISOString(),
      slotCost: 1,
    };
    promoted = true;
  }

  budget.activeRuns = activeRuns;
  budget.readyQueue = readyQueue;
  budget.updatedAt = new Date().toISOString();
  atomicWriteJson(budgetFilePath(resolvedCwd), budget);

  return {
    ok: true,
    key,
    released,
    promoted,
    nextReady,
    activeSlotsUsed: Object.keys(activeRuns).length,
    maxActiveSlots,
    queueLength: readyQueue.length,
    activeRuns,
    readyQueue,
  };
}

export function approveSchedule({
  cwd = process.cwd(),
  round = 1,
  route = 'main',
  fingerprint = '',
  priority = 0,
  slotCost = 1,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const numRound = requireNonNegativeFinite(round, 'round');
  const numPriority = requireFiniteNumber(priority ?? 0, 'priority');
  const numSlotCost = requireNonNegativeFinite(slotCost ?? 1, 'slotCost');
  const normRoute = String(route || 'main').trim();
  if (!normRoute || FORBIDDEN_OBJECT_KEYS.has(normRoute)) {
    throw makeError('INVALID_ROUTE_KEY', `Invalid route key "${route}".`);
  }
  const key = `${numRound}:${normRoute}`;
  if (FORBIDDEN_OBJECT_KEYS.has(key)) {
    throw makeError('INVALID_ROUTE_KEY', `Forbidden schedule key "${key}".`);
  }

  // 1. Check Stage 2 valid fingerprint cache hit first
  if (fingerprint && String(fingerprint).trim()) {
    const cacheCheck = lookupCache({ cwd: resolvedCwd, fingerprint });
    if (cacheCheck.hit) {
      if (fs.existsSync(budgetFilePath(resolvedCwd))) {
        const b = readBudgetOrThrow(resolvedCwd);
        const conc = normalizeBudgetConcurrency(b);
        const filtered = conc.readyQueue.filter((item) => item.key !== key);
        if (filtered.length !== conc.readyQueue.length) {
          b.activeRuns = conc.activeRuns;
          b.readyQueue = filtered;
          b.updatedAt = new Date().toISOString();
          atomicWriteJson(budgetFilePath(resolvedCwd), b);
        }
      }
      return {
        ok: true,
        status: 'CACHE_HIT',
        scheduleStatus: 'CACHE_HIT',
        statusLine: 'SCHEDULE_STATUS: CACHE_HIT',
        fingerprint: cacheCheck.entry.fingerprint,
        artifactDir: cacheCheck.entry.artifactDir,
        hitCount: cacheCheck.entry.hitCount,
        entry: cacheCheck.entry,
      };
    }
  }

  // 2. Check 100% hard budget ceiling
  const bStatus = getBudgetStatus({ cwd: resolvedCwd });
  if (bStatus.status === 'BUDGET_EXHAUSTED') {
    return {
      ok: true,
      status: 'BUDGET_EXHAUSTED',
      scheduleStatus: 'BUDGET_EXHAUSTED',
      statusLine: 'SCHEDULE_STATUS: BUDGET_EXHAUSTED',
      maxRatio: bStatus.maxRatio,
      ratios: bStatus.ratios,
    };
  }

  // 3. Enforce ARIS Smoke-Test Gate (`round:route` passed + non-empty in-workspace artifact on disk)
  const gate = safeOwnGet(bStatus.budget?.smokeGates, key);
  const canonicalCwd = resolveCanonicalProjectRoot(resolvedCwd);
  let artifactAbs = '';
  if (isPlainObject(gate) && typeof gate.artifact === 'string' && gate.artifact.trim()) {
    try {
      artifactAbs = resolveInsideWorkspace(resolvedCwd, gate.artifact, 'smoke-gate artifact').absPath;
    } catch {
      artifactAbs = '';
    }
    if ((!artifactAbs || !hasNonEmptyArtifact(artifactAbs)) && canonicalCwd !== resolvedCwd) {
      try {
        artifactAbs = resolveInsideWorkspace(canonicalCwd, gate.artifact, 'smoke-gate artifact').absPath;
      } catch {
        artifactAbs = '';
      }
    }
  }
  if (!isPlainObject(gate) || gate.passed !== true || !artifactAbs || !hasNonEmptyArtifact(artifactAbs)) {
    return {
      ok: false,
      code: 'SMOKE_GATE_REQUIRED',
      status: 'BLOCKED',
      scheduleStatus: 'BLOCKED',
      statusLine: 'SCHEDULE_STATUS: BLOCKED',
      reason: `SMOKE_GATE_REQUIRED: Round ${numRound} route "${normRoute}" has not passed smoke-gate with a verified non-empty artifact on disk.`,
    };
  }

  // 4. Stage 2 Concurrency Slot & Priority Ready-Queue Gate
  const budget = bStatus.budget;
  const { maxActiveSlots, activeRuns, readyQueue } = normalizeBudgetConcurrency(budget);
  const now = new Date().toISOString();

  if (Object.hasOwn(activeRuns, key)) {
    const cleanedQueue = readyQueue.filter((item) => item.key !== key);
    if (cleanedQueue.length !== readyQueue.length) {
      budget.activeRuns = activeRuns;
      budget.readyQueue = cleanedQueue;
      budget.updatedAt = now;
      atomicWriteJson(budgetFilePath(resolvedCwd), budget);
    }
    return {
      ok: true,
      status: 'APPROVED',
      scheduleStatus: 'APPROVED',
      statusLine: 'SCHEDULE_STATUS: APPROVED',
      key,
      activeSlotsUsed: Object.keys(activeRuns).length,
      maxActiveSlots,
      queueLength: cleanedQueue.length,
      budgetStatus: bStatus.status,
      maxRatio: bStatus.maxRatio,
    };
  }

  if (maxActiveSlots > 0 && Object.keys(activeRuns).length >= maxActiveSlots) {
    const existingIdx = readyQueue.findIndex((item) => item.key === key);
    if (existingIdx >= 0) {
      readyQueue[existingIdx] = {
        ...readyQueue[existingIdx],
        priority: Math.max(readyQueue[existingIdx].priority, numPriority),
        fingerprint: String(fingerprint || readyQueue[existingIdx].fingerprint || '').trim(),
      };
    } else {
      readyQueue.push({
        key,
        round: numRound,
        route: normRoute,
        priority: numPriority,
        fingerprint: String(fingerprint || '').trim(),
        enqueuedAt: now,
      });
    }
    sortReadyQueue(readyQueue);
    budget.activeRuns = activeRuns;
    budget.readyQueue = readyQueue;
    budget.updatedAt = now;
    atomicWriteJson(budgetFilePath(resolvedCwd), budget);

    const queuePosition = readyQueue.findIndex((item) => item.key === key) + 1;
    return {
      ok: true,
      status: 'QUEUED',
      scheduleStatus: 'QUEUED',
      statusLine: 'SCHEDULE_STATUS: QUEUED',
      key,
      queuePosition,
      queueLength: readyQueue.length,
      activeSlotsUsed: Object.keys(activeRuns).length,
      maxActiveSlots,
      activeRuns,
      readyQueue,
      budgetStatus: bStatus.status,
      maxRatio: bStatus.maxRatio,
    };
  }

  // Slot is available -> dequeue if previously queued, allocate active slot, and approve!
  const remainingQueue = readyQueue.filter((item) => item.key !== key);
  activeRuns[key] = {
    round: numRound,
    route: normRoute,
    priority: numPriority,
    startedAt: now,
    slotCost: numSlotCost,
  };
  budget.activeRuns = activeRuns;
  budget.readyQueue = remainingQueue;
  budget.updatedAt = now;
  atomicWriteJson(budgetFilePath(resolvedCwd), budget);

  return {
    ok: true,
    status: 'APPROVED',
    scheduleStatus: 'APPROVED',
    statusLine: 'SCHEDULE_STATUS: APPROVED',
    key,
    activeSlotsUsed: Object.keys(activeRuns).length,
    maxActiveSlots,
    queueLength: remainingQueue.length,
    budgetStatus: bStatus.status,
    maxRatio: bStatus.maxRatio,
  };
}

export function readLedgerEntries({ cwd = process.cwd() } = {}) {
  const p = ledgerFilePath(cwd);
  if (!fs.existsSync(p)) return [];
  const raw = fs.readFileSync(p, 'utf8').trim();
  if (!raw) return [];
  const entries = [];
  for (const [idx, line] of raw.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!isPlainObject(parsed)) {
        throw new Error('JSONL entry must be an object');
      }
      entries.push(parsed);
    } catch (err) {
      throw makeError(
        'CORRUPT_LEDGER_JSONL',
        `Corrupt JSONL at "${p}" line ${idx + 1}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return entries;
}

function sanitizeMdCell(val, fallback = '-') {
  const s = String(val ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
  return s || fallback;
}

export function appendLedgerEntry({
  cwd = process.cwd(),
  entryId,
  round = 1,
  parentId = null,
  routeId = 'main',
  csDomain = 'general-cs',
  hypothesis = '',
  rationaleFromPrev,
  rationale = '',
  atomicChange = '',
  dataVersion = '',
  selectionRationale = '',
  dataProvenance = null,
  roundCost = null,
  cost = null,
  costGpuHours,
  costWallMinutes,
  costApiUsd,
  costTokens,
  configFingerprint = '',
  smokePassed = true,
  metrics = {},
  deltaFromParent = 0,
  outcomeType = 'POSITIVE',
  reviewVerdict = 'PASS',
  evolveDecision = 'KEEP',
  debugDepth,
  evidencePaths = [],
  externalBlocker = false,
  topic = '',
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const slug = pluginSlug();
  const projState = assertUserGovernanceClear(resolvedCwd, slug);
  externalBlocker = parseStrictBoolean(externalBlocker, 'external-blocker', false);
  smokePassed = parseStrictBoolean(smokePassed, 'smoke-passed', true);
  const id = String(entryId || '').trim();
  if (!id) throw makeError('MISSING_ENTRY_ID', 'entryId (--id) is required when appending to ledger.jsonl.');
  if (FORBIDDEN_OBJECT_KEYS.has(id)) {
    throw makeError('INVALID_ENTRY_ID', `Forbidden reserved entryId "${id}".`);
  }
  const numRound = requireNonNegativeFinite(round, 'round');
  const numDelta = requireFiniteNumber(deltaFromParent ?? 0, 'deltaFromParent');

  const normOutcome = String(outcomeType || '').trim().toUpperCase();
  if (!VALID_OUTCOME_TYPES.has(normOutcome)) {
    throw makeError('INVALID_OUTCOME_TYPE', `Unsupported outcomeType "${outcomeType}".`);
  }

  const normVerdict = String(reviewVerdict || '').trim().toUpperCase();
  if (!VALID_REVIEW_VERDICTS.has(normVerdict)) {
    throw makeError('INVALID_REVIEW_VERDICT', `Unsupported reviewVerdict "${reviewVerdict}" (expected PASS or REVISE).`);
  }

  const normDecision = String(evolveDecision || '').trim().toUpperCase();
  if (!VALID_EVOLVE_DECISIONS.has(normDecision)) {
    throw makeError('INVALID_EVOLVE_DECISION', `Unsupported evolveDecision "${evolveDecision}".`);
  }

  // Hard Kernel State-Machine Invariant: NEVER allow IMPL_ERROR or TRANSIENT_INFRA to be logged as PASS!
  if ((normOutcome === 'IMPL_ERROR' || normOutcome === 'TRANSIENT_INFRA') && normVerdict === 'PASS') {
    throw makeError(
      'FORBIDDEN_PASS_ON_FAULT',
      `outcomeType="${normOutcome}" cannot be recorded with reviewVerdict="PASS". Fix implementation/infra defects before sealing scientific verdicts.`
    );
  }

  const existing = readLedgerEntries({ cwd: resolvedCwd });
  const byId = new Map(existing.map((e) => [e.entryId, e]));
  if (byId.has(id)) {
    throw makeError('DUPLICATE_LEDGER_ENTRY_ID', `Ledger entry "${id}" already exists in ledger.jsonl.`);
  }

  const normParent = parentId && String(parentId).trim() && String(parentId).trim() !== 'null' ? String(parentId).trim() : null;
  const parentEntry = normParent ? byId.get(normParent) : null;
  const normRoute = String(routeId || 'main').trim();

  // Compute AIDE debugDepth (caps consecutive/chained DEBUG retries at <= 3)
  let computedDebugDepth = debugDepth !== undefined ? requireNonNegativeFinite(debugDepth, 'debugDepth') : 0;
  if (normDecision === 'DEBUG') {
    const chainedDepth = parentEntry ? (Number(parentEntry.debugDepth) || 0) + 1 : 1;
    let routeTrailingDebugs = 0;
    for (let i = existing.length - 1; i >= 0; i--) {
      if ((existing[i].routeId || 'main') !== normRoute) continue;
      if (existing[i].evolveDecision === 'DEBUG') routeTrailingDebugs++;
      else break;
    }
    computedDebugDepth = Math.max(computedDebugDepth, chainedDepth, routeTrailingDebugs + 1);
  }
  if (computedDebugDepth > 3) {
    throw makeError(
      'MAX_DEBUG_DEPTH_EXCEEDED',
      `AIDE debugDepth (${computedDebugDepth}) exceeds maximum limit of 3 on route "${normRoute}". Prune this branch or escalate.`
    );
  }

  const parsedMetrics = typeof metrics === 'string' ? parseJsonParam(metrics, {}) : metrics;
  const rawCostObj = roundCost ?? cost;
  const parsedCost =
    rawCostObj !== null && rawCostObj !== undefined && rawCostObj !== ''
      ? typeof rawCostObj === 'string'
        ? parseJsonParam(rawCostObj, {})
        : isPlainObject(rawCostObj)
          ? rawCostObj
          : {}
      : {};
  const normCost = {
    gpuHours: Number(
      requireNonNegativeFinite(costGpuHours ?? parsedCost.gpuHours ?? 0, 'roundCost.gpuHours').toFixed(6)
    ),
    wallMinutes: Number(
      requireNonNegativeFinite(costWallMinutes ?? parsedCost.wallMinutes ?? 0, 'roundCost.wallMinutes').toFixed(6)
    ),
    apiUsd: Number(requireNonNegativeFinite(costApiUsd ?? parsedCost.apiUsd ?? 0, 'roundCost.apiUsd').toFixed(6)),
    tokens: Math.round(requireNonNegativeFinite(costTokens ?? parsedCost.tokens ?? 0, 'roundCost.tokens')),
  };

  const normRationale = String(rationaleFromPrev ?? rationale ?? '').trim();
  const normDataProv = {
    dataVersion: String(dataVersion || dataProvenance?.dataVersion || '').trim(),
    selectionRationale: String(selectionRationale || dataProvenance?.selectionRationale || '').trim(),
  };

  const normEvidence = Array.isArray(evidencePaths)
    ? evidencePaths.map((p) => String(p).trim()).filter(Boolean)
    : typeof evidencePaths === 'string' && evidencePaths.trim()
      ? evidencePaths
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const entry = {
    entryId: id,
    round: numRound,
    parentId: normParent,
    routeId: normRoute,
    csDomain: String(csDomain || 'general-cs').trim(),
    hypothesis: String(hypothesis || '').trim(),
    rationaleFromPrev: normRationale,
    atomicChange: String(atomicChange || '').trim(),
    dataProvenance: normDataProv,
    roundCost: normCost,
    configFingerprint: String(configFingerprint || '').trim(),
    smokePassed: typeof smokePassed === 'boolean' ? smokePassed : String(smokePassed).toLowerCase() !== 'false',
    metrics: parsedMetrics ?? {},
    deltaFromParent: numDelta,
    outcomeType: normOutcome,
    reviewVerdict: normVerdict,
    evolveDecision: normDecision,
    debugDepth: computedDebugDepth,
    evidencePaths: normEvidence,
    ...(externalBlocker ? { externalBlocker: true } : {}),
    timestamp: new Date().toISOString(),
  };

  const p = ledgerFilePath(resolvedCwd);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.appendFileSync(p, JSON.stringify(entry) + '\n', 'utf8');

  let decRes = null;
  if (computedDebugDepth === 3 && projState.exists && projState.project) {
    const strikeTopicId =
      topic !== undefined && topic !== null && String(topic).trim() !== ''
        ? String(topic).trim()
        : projState.project.activeTopic || null;
    const strikeRoundId = numRound === 0 ? 'R0' : `r${String(Math.floor(numRound)).padStart(2, '0')}`;
    if (
      !consumeApprovedDecisionToken({
        cwd: resolvedCwd,
        kind: 'STRIKE_ESCALATION',
        topicId: strikeTopicId,
        roundId: strikeRoundId,
        slug,
      })
    ) {
      const safeRefs = [];
      for (const ref of normEvidence) {
        try {
          const resolved = resolveInsideWorkspace(resolvedCwd, ref, 'ledger evidence');
          if (resolved.relPosix.toLowerCase().startsWith('work/')) {
            safeRefs.push(resolved.relPosix);
          }
        } catch {
          /* skip non-work ref */
        }
      }
      decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'STRIKE_ESCALATION',
        topicId: strikeTopicId,
        roundId: strikeRoundId,
        title: `路线 ${normRoute} 连续 3 次排障失败触发熔断`,
        originalPlan: `在路线 ${normRoute} 修复实现缺陷并跑通实验`,
        empiricalFinding: `路线 ${normRoute} 已连续 3 次排障仍未跑通（${
          String(hypothesis || atomicChange || id).trim()
        }），触及三次失败止损红线`,
        evidenceRefs: safeRefs,
      });
    }
  }

  return {
    ok: true,
    entry,
    ledgerPath: p,
    ...(decRes
      ? {
          decisionId: decRes.decisionId,
          decisionStatus: decRes.status,
          userDecisionRequired: Boolean(decRes.userDecisionRequired),
          pendingUserDecision: decRes.pendingUserDecision || null,
          briefPath: DECISION_BRIEF_REL_PATH,
        }
      : {}),
  };
}

export function summarizeLedger({ cwd = process.cwd(), format = 'json' } = {}) {
  const resolvedCwd = path.resolve(cwd);
  const entries = readLedgerEntries({ cwd: resolvedCwd });

  let minDelta = 0.005;
  let diminishingLimit = 3;
  let budgetStatus = 'UNINITIALIZED';
  let maxBudgetRatio = 0;

  if (fs.existsSync(budgetFilePath(resolvedCwd))) {
    const b = getBudgetStatus({ cwd: resolvedCwd });
    budgetStatus = b.status;
    maxBudgetRatio = b.maxRatio;
    minDelta = Number(b.budget?.convergence?.minSignificantDelta ?? 0.005);
    diminishingLimit = Number(b.budget?.convergence?.diminishingReturnsLimit ?? 3);
  }

  const triggeredCriteria = [];

  // Criterion 1: Explicit CONCLUDE or verified COUNTEREXAMPLE/Falsification conclusion
  if (entries.some((e) => e.evolveDecision === 'CONCLUDE')) {
    triggeredCriteria.push('CONCLUDE_DECISION_RECORDED');
  }

  // Criterion 2: Diminishing returns across consecutive PASS evolution steps across ALL active routes
  const nonGovEntries = entries.filter((e) => e.governanceEvent !== true && e.routeId !== 'kickoff');
  const parentRefs = new Set(nonGovEntries.map((e) => e.parentId).filter(Boolean));
  const unexploredBranches = nonGovEntries.filter(
    (e) => (e.evolveDecision === 'BRANCH' || e.evolveDecision === 'DRAFT') && !parentRefs.has(e.entryId)
  );

  const byRoute = new Map();
  nonGovEntries.forEach((e, globalIdx) => {
    const r = e.routeId || 'main';
    if (!byRoute.has(r)) byRoute.set(r, []);
    byRoute.get(r).push({ ...e, _globalIdx: globalIdx });
  });

  if (unexploredBranches.length === 0 && diminishingLimit > 0) {
    const activeRouteLists = [...byRoute.values()].filter((list) => {
      const last = list[list.length - 1];
      return last && last.evolveDecision !== 'PRUNE';
    });
    if (activeRouteLists.length > 0) {
      const allActiveRoutesPlateaued = activeRouteLists.every((routeNodes) => {
        const passEvoSteps = routeNodes.filter(
          (e, idx) =>
            e.reviewVerdict === 'PASS' &&
            e.evolveDecision !== 'DEBUG' &&
            typeof e.deltaFromParent === 'number' &&
            !(idx === 0 && e.parentId === null && e.deltaFromParent === 0)
        );
        if (passEvoSteps.length < diminishingLimit) return false;
        const tail = passEvoSteps.slice(-diminishingLimit);
        return tail.every((e) => Number(e.deltaFromParent) < minDelta);
      });
      if (allActiveRoutesPlateaued) {
        triggeredCriteria.push('DIMINISHING_RETURNS');
      }
    }
  }

  // Criterion 3: Hard budget ceiling reached
  if (budgetStatus === 'BUDGET_EXHAUSTED') {
    triggeredCriteria.push('BUDGET_CEILING_REACHED');
  }

  // Criterion 4: Hard external blocker recorded
  if (entries.some((e) => e.externalBlocker === true)) {
    triggeredCriteria.push('HARD_EXTERNAL_BLOCKER');
  }

  const shouldConclude = triggeredCriteria.length > 0;
  const prunedDeadEnds = entries
    .filter((e) => e.evolveDecision === 'PRUNE')
    .map((e) => ({ entryId: e.entryId, round: e.round, routeId: e.routeId, hypothesis: e.hypothesis, outcomeType: e.outcomeType }));

  const latestRound = entries.reduce((acc, e) => Math.max(acc, Number(e.round) || 0), 0);
  const routes = {};
  for (const [routeName, list] of byRoute.entries()) {
    const last = list[list.length - 1];
    routes[routeName] = {
      count: list.length,
      latestEntryId: last.entryId,
      latestDecision: last.evolveDecision,
      latestOutcome: last.outcomeType,
    };
  }

  const formatCostCell = (rc) => {
    if (!isPlainObject(rc)) return '-';
    const parts = [];
    if (Number(rc.gpuHours) > 0) parts.push(`${rc.gpuHours}gh`);
    if (Number(rc.wallMinutes) > 0) parts.push(`${rc.wallMinutes}m`);
    if (Number(rc.apiUsd) > 0) parts.push(`$${rc.apiUsd}`);
    if (Number(rc.tokens) > 0) parts.push(`${rc.tokens}tok`);
    return parts.length > 0 ? parts.join('/') : '-';
  };

  const mdLines = [
    '# Eureka Cross-Round Evolution Ledger Summary',
    '',
    `- **Total Entries**: ${entries.length} | **Latest Round**: ${latestRound}`,
    `- **Budget Status**: \`${budgetStatus}\` (max usage ratio: ${(maxBudgetRatio * 100).toFixed(1)}%)`,
    `- **Should Conclude**: \`${shouldConclude}\`${triggeredCriteria.length ? ` (Triggered: \`${triggeredCriteria.join('`, `')}\`)` : ''}`,
    '',
    '| Entry ID | Round | Parent | Route | Outcome | Verdict | Decision | Delta | Rationale | Atomic Change | Data Version | Cost |',
    '| :--- | :---: | :--- | :--- | :--- | :---: | :---: | :---: | :--- | :--- | :--- | :--- |',
    ...entries.map((e) => {
      const parentCell = e.parentId ? `\`${sanitizeMdCell(e.parentId)}\`` : '-';
      const rationaleCell = sanitizeMdCell(e.rationaleFromPrev, '-');
      const changeCell = sanitizeMdCell(e.atomicChange || e.hypothesis, '-');
      const dataVerCell = sanitizeMdCell(e.dataProvenance?.dataVersion, '-');
      const costCell = formatCostCell(e.roundCost);
      return `| \`${e.entryId}\` | ${e.round} | ${parentCell} | \`${e.routeId}\` | \`${e.outcomeType}\` | \`${e.reviewVerdict}\` | \`${e.evolveDecision}\` | ${e.deltaFromParent} | ${rationaleCell} | ${changeCell} | ${dataVerCell} | ${costCell} |`;
    }),
  ];
  const dataSelections = entries.filter((e) => e.dataProvenance?.selectionRationale);
  if (dataSelections.length > 0) {
    mdLines.push(
      '',
      '## Data & Feature Selection Provenance',
      ...dataSelections.map(
        (e) =>
          `- \`${e.entryId}\` (\`${sanitizeMdCell(e.dataProvenance?.dataVersion, 'unspecified')}\`): ${sanitizeMdCell(e.dataProvenance.selectionRationale)}`
      )
    );
  }
  if (prunedDeadEnds.length > 0) {
    mdLines.push('', '## Pruned Dead-Ends (Do Not Repeat)', ...prunedDeadEnds.map((d) => `- \`${d.entryId}\`: ${d.hypothesis} (${d.outcomeType})`));
  }
  const markdown = mdLines.join('\n') + '\n';

  const result = {
    totalEntries: entries.length,
    latestRound,
    budgetStatus,
    maxBudgetRatio,
    shouldConclude,
    triggeredCriteria,
    unexploredBranchCount: unexploredBranches.length,
    routes,
    prunedDeadEnds,
    entries,
    markdown,
  };

  return format === 'markdown' ? markdown : result;
}

export { consumeBudget as budgetConsume, recordSmokeGate as smokeGate, appendLedgerEntry as ledgerAppend };

export const VALID_PROJECT_MODES = new Set(['auto', 'greenfield', 'mount', 'fast-track']);
export const VALID_METHOD_MODALITIES = VALID_V13_MODALITIES;
export const VALID_ROUND_KINDS = new Set(['explore', 'lean-down', 'ablation', 'stress', 'scaling', 'multiseed']);
export const VALID_EARLY_REASONS = new Set([
  'NONE',
  'OPT_CAP_REACHED',
  'FRAMEWORK_ESCAPE',
  'ORACLE_NO_HEADROOM',
  'ALL_MECHANISMS_COLLIDED',
  'MISSING_REQUIRED_HARDWARE',
  'VERIFIED_DEAD_END',
]);
export const VALID_NOVELTY_STAGES = new Set(['init', 'method', 'final']);
export const VALID_NOVELTY_STATUSES = new Set(['CLEAR', 'OVERLAP_ADDED_BASELINE', 'COLLISION_SWITCH']);
export const VALID_MEMORY_QUERIES = new Set([
  'brief',
  'full',
  'advisor',
  'best',
  'blacklist',
  'matrix',
  'checklist',
  'donors',
  'experience',
  'challenges',
]);

export function memoryDirPath(cwd) {
  return path.join(controlDir(cwd), 'memory');
}

export function portfolioFilePath(cwd) {
  return path.join(memoryDirPath(cwd), 'portfolio.json');
}

export function topicMemoryDirPath(cwd, topicId) {
  return path.join(memoryDirPath(cwd), 'topics', validateTopicId(topicId));
}

export function baselinesFilePath(cwd, topicId) {
  return path.join(topicMemoryDirPath(cwd, topicId), 'baselines.json');
}

export function roundsFilePath(cwd, topicId) {
  return path.join(topicMemoryDirPath(cwd, topicId), 'rounds.jsonl');
}

export function blackboardFilePath(cwd, topicId) {
  return path.join(topicMemoryDirPath(cwd, topicId), 'blackboard.json');
}

export function validateTopicId(rawTopic) {
  const t = String(rawTopic ?? '').trim();
  if (!t || FORBIDDEN_OBJECT_KEYS.has(t) || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(t)) {
    throw makeError('INVALID_TOPIC_ID', `Invalid topic identifier "${rawTopic}" (expected alphanumeric ID such as "T1").`);
  }
  return t;
}

export function parseStrictBoolean(val, name, defaultVal = undefined) {
  if (val === undefined || val === null || val === '') {
    if (defaultVal !== undefined) return defaultVal;
    throw makeError('INVALID_BOOLEAN_PARAM', `Missing required boolean parameter "${name}" (expected true or false).`);
  }
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  throw makeError('INVALID_BOOLEAN_PARAM', `Invalid boolean value "${val}" for "${name}" (expected true or false).`);
}

export function parseCsvStrings(raw) {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function sanitizePlainObject(obj) {
  const clean = {};
  if (!isPlainObject(obj)) return clean;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
    clean[k] = isPlainObject(v)
      ? sanitizePlainObject(v)
      : Array.isArray(v)
        ? v.map((x) => (isPlainObject(x) ? sanitizePlainObject(x) : x))
        : v;
  }
  return clean;
}

export function safeLstat(absPath) {
  try {
    return fs.lstatSync(absPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

export function isValidOpenSourceProvenance(repoUrl, commit) {
  const r = String(repoUrl || '').trim();
  const c = String(commit || '').trim();
  const validUrl =
    /^(?:https?:\/\/[a-z0-9.-]+\.[a-z]{2,}\/\S+|git@[a-z0-9.-]+:\S+|ssh:\/\/[a-z0-9.@:-]+\/\S+)$/i.test(r) &&
    !/\b(?:closed[-_]?source|hand[-_]?rolled|pseudocode|unavailable|none|placeholder|todo|tbd|example\.com)\b/i.test(r) &&
    !/\.{3,}/.test(r);
  const validCommit =
    c.length >= 4 &&
    c.length <= 64 &&
    /^[a-z0-9][a-z0-9._-]{3,63}$/i.test(c) &&
    /[a-z0-9]{4,}/i.test(c) &&
    !/^(?:none|null|undefined|todo|tbd|placeholder|unknown|fake|n\/a|na)$/i.test(c);
  return validUrl && validCommit;
}

export function readProjectManifestStrict(projPath, slug = pluginSlug()) {
  const lst = safeLstat(projPath);
  if (!lst) {
    throw makeError('PROJECT_MANIFEST', `project.json not found at "${projPath}". Run "project-init" first.`);
  }
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', `project.json ("${projPath}") cannot be a symbolic link or non-file.`);
  }
  const parsed = readJsonPlainOrThrow(projPath, 'PROJECT_MANIFEST', 'project.json');
  const check = validateProjectManifestObject(parsed, projPath, slug);
  if (!check.ok) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', check.reason);
  }
  return parsed;
}

export function extractPrimaryMetricValue(metricsObj, preferredKey = '') {
  if (!isPlainObject(metricsObj)) return null;
  if (preferredKey && Object.hasOwn(metricsObj, preferredKey)) {
    const v = Number(metricsObj[preferredKey]);
    if (Number.isFinite(v)) return v;
  }
  const priorityKeys = [
    'primary',
    'primaryMetric',
    'score',
    'mean',
    'acc',
    'accuracy',
    'acc_mean',
    'f1',
    'hitRate',
    'hit_rate',
    'throughput',
    'ops',
    'qps',
    'passRate',
    'pass_rate',
    'auc',
  ];
  for (const k of priorityKeys) {
    if (Object.hasOwn(metricsObj, k) && typeof metricsObj[k] !== 'boolean') {
      const n = Number(metricsObj[k]);
      if (Number.isFinite(n)) return n;
    }
  }
  for (const [k, val] of Object.entries(metricsObj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k) || typeof val === 'boolean') continue;
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function normalizeSha256Token(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/^sha256:/i, '')
    .toLowerCase();
}

export function hasBatchLeakageMarker(obj) {
  if (!isPlainObject(obj)) return false;
  return (
    obj.batchStatLeakage === true ||
    obj.batch_stat_leakage === true ||
    obj.batchLeakageCanaryPassed === false ||
    obj.batch_leakage_canary_passed === false ||
    obj.canaryPassed === false ||
    obj.error === 'BATCH_STAT_LEAKAGE_DETECTED'
  );
}

export function extractRawNTest(obj) {
  if (!isPlainObject(obj)) return undefined;
  if (Object.hasOwn(obj, 'n_test')) return obj.n_test;
  if (Object.hasOwn(obj, 'nTest')) return obj.nTest;
  if (Object.hasOwn(obj, 'testCount')) return obj.testCount;
  return undefined;
}

export function extractRawTestSha(obj) {
  if (!isPlainObject(obj)) return undefined;
  if (Object.hasOwn(obj, 'test_ids_sha256')) return obj.test_ids_sha256;
  if (Object.hasOwn(obj, 'testIdsSha256')) return obj.testIdsSha256;
  return undefined;
}

export function parseDataManifestInvariantsStrict(dmObj) {
  if (!isPlainObject(dmObj)) {
    return { ok: false, detail: 'work/data/DATA_MANIFEST.json root must be a JSON object.' };
  }
  if (dmObj.invariants === undefined) {
    return { ok: true, canonicalTestCount: null, canonicalTestIdsSha256: null };
  }
  if (!isPlainObject(dmObj.invariants)) {
    return { ok: false, detail: 'work/data/DATA_MANIFEST.json "invariants" must be a JSON object.' };
  }
  const rawCnt = safeOwnGet(dmObj.invariants, 'canonicalTestCount');
  let canonicalTestCount = null;
  if (rawCnt !== undefined && rawCnt !== null) {
    if (typeof rawCnt !== 'number' || !Number.isSafeInteger(rawCnt) || rawCnt < 0) {
      return {
        ok: false,
        detail: `work/data/DATA_MANIFEST.json "invariants.canonicalTestCount" must be null or a non-negative integer (got ${JSON.stringify(rawCnt)}).`,
      };
    }
    canonicalTestCount = rawCnt;
  }

  const rawSha = safeOwnGet(dmObj.invariants, 'canonicalTestIdsSha256');
  let canonicalTestIdsSha256 = null;
  if (rawSha !== undefined && rawSha !== null && rawSha !== '') {
    if (typeof rawSha !== 'string' || !/^(?:sha256:)?[a-f0-9]{8,64}$/i.test(rawSha.trim())) {
      return {
        ok: false,
        detail: `work/data/DATA_MANIFEST.json "invariants.canonicalTestIdsSha256" must be null or an 8..64 char hex digest (got ${JSON.stringify(rawSha)}).`,
      };
    }
    canonicalTestIdsSha256 = rawSha.trim();
  }

  return { ok: true, canonicalTestCount, canonicalTestIdsSha256 };
}

const plainJsonStatCache = new Map();

export function readJsonPlainOrThrow(filePath, code, label) {
  let lst = null;
  try {
    lst = fs.lstatSync(filePath, { bigint: true });
  } catch {
    lst = null;
  }
  if (!lst) {
    throw makeError(code, `${label} not found at "${filePath}". Run "project-init" first.`);
  }
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw makeError(`CORRUPT_${code}`, `${label} ("${filePath}") cannot be a symbolic link or non-file.`);
  }
  const absKey = path.resolve(filePath);
  const statKey = `${lst.ino}\0${lst.size}\0${lst.mtimeNs}\0${lst.ctimeNs}`;
  const prev = plainJsonStatCache.get(absKey);
  if (prev && prev.statKey === statKey) {
    return structuredClone(prev.parsed);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw makeError(`CORRUPT_${code}`, `Invalid JSON in ${label} ("${filePath}"): ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isPlainObject(parsed)) {
    throw makeError(`CORRUPT_${code}`, `${label} ("${filePath}") must be a JSON object.`);
  }
  if (plainJsonStatCache.size > 128) plainJsonStatCache.clear();
  plainJsonStatCache.set(absKey, { statKey, parsed: structuredClone(parsed) });
  return parsed;
}

export function readJsonPlainOptional(filePath, code, label) {
  const lst = safeLstat(filePath);
  if (!lst) return null;
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw makeError(`CORRUPT_${code}`, `${label} ("${filePath}") cannot be a symbolic link or non-file.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw makeError(`CORRUPT_${code}`, `Invalid JSON in ${label} ("${filePath}"): ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isPlainObject(parsed)) {
    throw makeError(`CORRUPT_${code}`, `${label} ("${filePath}") must be a JSON object.`);
  }
  return parsed;
}

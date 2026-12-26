/**
 * Eureka Research Swarm v2.8.0 — Dual-Track 10-Round Topic Memory Lifecycle,
 * O(1) Hot-Path Memory Query & Evolution Challenge / Lineage Integration Glue.
 *
 * Layering guarantee (Strict One-Way Acyclic Dependency Graph):
 *   - Imports ONLY `node:*` built-ins, lower-level hooks, `./lib-ledger-budget.mjs`,
 *     and `./lib-workspace-layout.mjs`.
 *   - NEVER imports `research-ledger-cli.mjs` or `swarm-mcp-server.mjs`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  isPlainObject,
  isValidBaselineSlug,
  pluginSlug,
  readProjectConfig,
  resolveCanonicalProjectRoot,
} from './lib-swarm-scope.mjs';
import {
  PARADIGM_ESCAPE_DEFAULTS,
  computeThinkingGearShiftAdvisor,
  countSearchOptimizationRounds,
  evaluateSixBridgeCompletenessRadar,
  inspectParadigmStagnationAcrossTopics,
  normalizeParadigmFamilySlug,
  normalizeThinkingMode,
  recordTopicBrainstormCore,
} from './lib-epistemic-design.mjs';
import {
  recordUltraMicroProbeCore,
  recordUltraTransferSessionCore,
} from './lib-ultra-transfer.mjs';
import {
  THINKING_MODE_RIGOR_PROFILES,
  evaluateComponentPruningSweep,
  inventoryChampionComponents,
  queryReviewerSubtrackChecklist,
  resolveEffectiveOccamTolerance,
  runExperimentalRigorCheck,
  validateObjectiveClaimAblationPlan,
} from './lib-experimental-rigor.mjs';
import { writeRetroGovernanceSeal } from './lib-retro-curator.mjs';
import {
  CONCLUDED_TOPIC_STATUSES,
  MAX_COMPLEMENTARY_POOL_SIZE,
  VALID_EVOLUTION_OPERATORS,
  assertVerifiedEarlyStop,
  computeExplorationBalanceAdvisor,
  deriveCostTier,
  evaluateAdaptiveChecklist,
  evolutionAuditChallenge as evolutionAuditChallengeCore,
  evolutionChallenge as evolutionChallengeCore,
  harvestRoundBranchesSnapshot,
  hasForbiddenEnvelopeFlag,
  hasUnfairGainFlag,
  memoryExportLineage as memoryExportLineageCore,
  memoryReplay as memoryReplayCore,
  normalizeContributionType,
  normalizeRoundMode,
  parseCsvList,
  parseRationalBigInt,
  pruneRoundCore,
  publishExperienceBoard,
  readOpenChallenges as readOpenChallengesCore,
  validateBranchId,
  validateExperienceItemsPreWrite,
} from './lib-evolution-core.mjs';
import {
  DECISION_BRIEF_REL_PATH,
  assertUserGovernanceClear,
  consumeApprovedDecisionToken,
  findUnconsumedDecisionToken,
  requestOrRecordDecision,
  writeDecisionGovernanceSeal,
} from './lib-decision-gate.mjs';
import {
  VALID_EARLY_REASONS,
  VALID_MEMORY_QUERIES,
  VALID_METHOD_MODALITIES,
  VALID_ROUND_KINDS,
  attachLivePortalMeta,
  baselinesFilePath,
  blackboardFilePath,
  budgetFilePath,
  candidatesFilePath,
  eventsFilePath,
  experienceBoardFilePath,
  extractPrimaryMetricValue,
  extractRawNTest,
  extractRawTestSha,
  hasBatchLeakageMarker,
  isValidOpenSourceProvenance,
  makeError,
  normalizeSha256Token,
  parseDataManifestInvariantsStrict,
  parseJsonParam,
  parseStrictBoolean,
  readJsonPlainOptional,
  readJsonPlainOrThrow,
  readProjectManifestStrict,
  readTopicChallenges,
  requireFiniteNumber,
  requireNonNegativeFinite,
  resolveInsideWorkspace,
  roundsFilePath,
  safeLstat,
  sanitizePlainObject,
  validateTopicId,
} from './lib-ledger-budget.mjs';
import {
  ensureTopicRegistered,
  normalizeCliAcceptedPaths,
  readOrEnsureProjectAndPortfolio,
} from './lib-workspace-layout.mjs';
import { commitAcceptedWorkspaceState } from './lib-worktree-guard.mjs';

export function evolutionChallenge({ cwd = process.cwd(), ...rest } = {}) {
  const resolvedLocal = path.resolve(cwd);
  const canonical = resolveCanonicalProjectRoot(resolvedLocal);
  if (canonical !== resolvedLocal) {
    // Sync only missing verified raw evidence files referenced by whistleblowing challenge into mainRoot
    const rawRefs = parseCsvList(rest.evidenceRefs ?? rest.evidence);
    for (const ref of rawRefs) {
      try {
        const localSafe = resolveInsideWorkspace(resolvedLocal, ref, 'evidenceRef');
        const mainTarget = path.join(canonical, ...localSafe.relPosix.split('/'));
        if (fs.existsSync(localSafe.absPath) && !fs.existsSync(mainTarget)) {
          fs.mkdirSync(path.dirname(mainTarget), { recursive: true });
          fs.copyFileSync(localSafe.absPath, mainTarget);
        }
      } catch {
        /* let evolutionChallengeCore validate and reject bad refs */
      }
    }
  }
  return evolutionChallengeCore({ cwd: canonical, ...rest });
}

export function evolutionAuditChallenge({ cwd = process.cwd(), ...rest } = {}) {
  return evolutionAuditChallengeCore({ cwd: resolveCanonicalProjectRoot(cwd), ...rest });
}

export function memoryReplay({ cwd = process.cwd(), ...rest } = {}) {
  return memoryReplayCore({ cwd: resolveCanonicalProjectRoot(cwd), ...rest });
}

export function memoryExportLineage({ cwd = process.cwd(), ...rest } = {}) {
  const canonical = resolveCanonicalProjectRoot(cwd);
  const slug = pluginSlug();
  const res = memoryExportLineageCore({ cwd: canonical, ...rest });
  if (res && res.ok) {
    const candidates = [
      res.csvPath,
      res.markdownPath,
      res.seriesPath,
      res.explorerPath,
      res.outDir ? `${res.outDir}/lineage_summary.csv` : '',
      res.outDir ? `${res.outDir}/lineage.json` : '',
      'work/deliverables/portal/index.html',
      'work/deliverables/paper-kit/results/explore.html',
      `.${slug}/portal-config.json`,
      `.${slug}/portal/index.html`,
      res.controlPortalPath || '',
    ];
    const ctrlTopicsDir = path.join(canonical, `.${slug}`, 'portal', 'topics');
    const ctrlTopicsSt = safeLstat(ctrlTopicsDir);
    if (ctrlTopicsSt && !ctrlTopicsSt.isSymbolicLink() && ctrlTopicsSt.isDirectory()) {
      for (const ent of fs.readdirSync(ctrlTopicsDir, { withFileTypes: true })) {
        if (!ent.isSymbolicLink() && ent.isDirectory()) {
          candidates.push(`.${slug}/portal/topics/${ent.name}/explore.html`);
        }
      }
    }
    const delivDir = path.join(canonical, 'work', 'deliverables');
    const delivSt = safeLstat(delivDir);
    if (delivSt && !delivSt.isSymbolicLink() && delivSt.isDirectory()) {
      for (const ent of fs.readdirSync(delivDir, { withFileTypes: true })) {
        if (!ent.isSymbolicLink() && ent.isDirectory() && ent.name !== 'portal' && ent.name !== 'paper-kit') {
          candidates.push(`work/deliverables/${ent.name}/paper-kit/results/explore.html`);
        }
      }
    }
    const onlyPaths = normalizeCliAcceptedPaths(canonical, candidates);
    if (onlyPaths.length > 0) {
      try {
        commitAcceptedWorkspaceState(canonical, { slug, onlyPaths });
      } catch {
        /* non-fatal if symlink guard rejects external path */
      }
    }
  }
  return res;
}

function readTopicRoundsJsonl(resolvedCwd, topicId) {
  const p = roundsFilePath(resolvedCwd, topicId);
  if (!fs.existsSync(p)) return [];
  const raw = fs.readFileSync(p, 'utf8').trim();
  if (!raw) return [];
  const out = [];
  for (const [idx, line] of raw.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (!isPlainObject(obj)) throw new Error('Round entry must be an object');
      out.push(obj);
    } catch (err) {
      throw makeError(
        'CORRUPT_ROUNDS_JSONL',
        `Corrupt rounds.jsonl at "${p}" line ${idx + 1}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return out;
}

function readTopicCandidatesJsonlSafe(resolvedCwd, topicId) {
  const p = candidatesFilePath(resolvedCwd, topicId);
  const st = safeLstat(p);
  if (!st || st.isSymbolicLink() || !st.isFile()) return [];
  const raw = fs.readFileSync(p, 'utf8').trim();
  if (!raw) return [];
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (isPlainObject(obj)) out.push(sanitizePlainObject(obj));
    } catch {
      /* ignore malformed candidate line in read-only advisor helper */
    }
  }
  return out;
}

export function memoryAddTopic(opts = {}) {
  return ensureTopicRegistered(opts);
}

function anchorWorkspacePathsSafe(canonicalCwd, slug, relOrAbsPaths = []) {
  const onlyPaths = normalizeCliAcceptedPaths(canonicalCwd, relOrAbsPaths);
  if (onlyPaths.length === 0) return;
  try {
    commitAcceptedWorkspaceState(canonicalCwd, { slug, onlyPaths });
  } catch {
    /* non-fatal if symlink guard rejects external path */
  }
}

function readCanonicalTestCountOptional(canonicalCwd) {
  const dmPath = path.join(canonicalCwd, 'work', 'data', 'DATA_MANIFEST.json');
  const dmObj = readJsonPlainOptional(dmPath, 'DATA_MANIFEST', 'DATA_MANIFEST.json');
  const rawCnt = dmObj?.invariants?.canonicalTestCount;
  return typeof rawCnt === 'number' && Number.isFinite(rawCnt) && rawCnt > 0 ? rawCnt : null;
}

function buildTopicThinkingAndRadarSnapshot({
  canonicalCwd,
  slug,
  portfolio,
  topicId,
  bb,
  rounds = null,
  baseData = null,
  openChallenges = null,
  contributionType = '',
}) {
  const topicPortEntry = Array.isArray(portfolio?.topics) ? portfolio.topics.find((t) => t.topicId === topicId) : null;
  let rawMode = bb?.thinkingMode || topicPortEntry?.thinkingMode || portfolio?.thinkingMode || '';
  let project = null;
  if (!rawMode) {
    project = readJsonPlainOptional(path.join(canonicalCwd, `.${slug}`, 'project.json'), 'PROJECT_JSON', 'project.json');
    rawMode = project?.thinkingMode || 'standard';
  }
  let thinkingMode = 'standard';
  try {
    thinkingMode = normalizeThinkingMode(rawMode, 'standard');
  } catch {
    thinkingMode = 'standard';
  }
  const hasCompletedRounds = Number(bb?.completedRounds || 0) > 0;
  const resolvedRounds = Array.isArray(rounds)
    ? rounds
    : hasCompletedRounds
      ? readTopicRoundsJsonl(canonicalCwd, topicId)
      : [];
  const resolvedBase =
    baseData ||
    (bb?.baselineLocked
      ? readJsonPlainOptional(
          path.join(canonicalCwd, `.${slug}`, 'memory', 'topics', topicId, 'baselines.json'),
          'BASELINES_JSON',
          'baselines.json'
        )
      : null) ||
    {};
  const resolvedChallenges = Array.isArray(openChallenges)
    ? openChallenges
    : Array.isArray(bb?.openChallenges)
      ? bb.openChallenges
      : readOpenChallengesCore(canonicalCwd, topicId);
  const beatSota = Boolean(bb?.evidenceChecklist?.beatSota || bb?.champion?.beatSota);
  const roundCount = Math.max(Number(bb?.completedRounds || 0), resolvedRounds.length);
  const pDiag = inspectParadigmStagnationAcrossTopics({
    portfolio,
    currentTopicId: topicId,
    currentBlackboard: bb,
    currentRounds: resolvedRounds,
  });
  const hasCeiling =
    (typeof bb?.oracleHeadroom === 'number' && Number.isFinite(bb.oracleHeadroom) && bb.oracleHeadroom <= 0) ||
    bb?.earlyStopAuthorized === true ||
    resolvedChallenges.some((c) => isPlainObject(c) && String(c.kind || '').toUpperCase() === 'CEILING_LOCKED');
  const thinkingGearShift = computeThinkingGearShiftAdvisor({
    thinkingMode,
    stagnationCount: Number(bb?.stagnationCounter || 0),
    roundCount,
    beatSota,
    paradigmStagnationCount: !beatSota && !hasCeiling && pDiag.consecutiveSameFamilyStagnantTopics >= pDiag.paradigmStagnationTopics
      ? pDiag.consecutiveSameFamilyStagnantTopics
      : 0,
    paradigmStagnationThreshold: pDiag.paradigmStagnationTopics,
  });
  const canonicalTestCount = hasCompletedRounds || bb?.baselineLocked ? readCanonicalTestCountOptional(canonicalCwd) : null;
  const effectiveContrib = contributionType || bb?.contributionType || 'learning-method';
  const sixBridgeRadar = evaluateSixBridgeCompletenessRadar({
    contributionType: effectiveContrib,
    beatSota,
    rounds: resolvedRounds,
    baselines: resolvedBase,
    topicMeta: {
      ...bb,
      ...(canonicalTestCount !== null && bb?.canonicalTestCount === undefined ? { canonicalTestCount } : {}),
    },
    openChallenges: resolvedChallenges,
  });
  return {
    project,
    thinkingMode,
    thinkingGearShift,
    sixBridgeRadar,
    rounds: resolvedRounds,
    baseData: resolvedBase,
    openChallenges: resolvedChallenges,
  };
}

export function setThinkingMode({
  cwd = process.cwd(),
  topicId = null,
  topic = null,
  thinkingMode,
  mode,
  userSeed = '',
} = {}) {
  const rawMode = thinkingMode !== undefined ? thinkingMode : mode;
  if (rawMode === undefined || rawMode === null || (typeof rawMode === 'string' && !rawMode.trim())) {
    throw makeError('INVALID_THINKING_MODE', '--thinking-mode / --mode must be "standard" or "ultra".');
  }
  const normMode = normalizeThinkingMode(rawMode, 'standard');
  const cleanSeed = String(userSeed ?? '').replace(/\r?\n+/g, ' ').trim();
  const slug = pluginSlug();
  const canonicalCwd = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const rawTopicArg = topicId !== null && topicId !== undefined && String(topicId).trim() !== '' ? topicId : topic;
  const hasExplicitTopic = rawTopicArg !== null && rawTopicArg !== undefined && String(rawTopicArg).trim() !== '';
  const fallbackTopic = hasExplicitTopic ? validateTopicId(rawTopicArg) : 'T1';
  const { project, portfolio, projPath, portPath } = readOrEnsureProjectAndPortfolio(canonicalCwd, fallbackTopic);
  const targetTopicId = hasExplicitTopic
    ? validateTopicId(rawTopicArg)
    : validateTopicId(portfolio.activeTopic || project.activeTopic || portfolio.topics?.[0]?.topicId || 'T1');

  if (!safeLstat(blackboardFilePath(canonicalCwd, targetTopicId))) {
    ensureTopicRegistered({ cwd: canonicalCwd, topic: targetTopicId, title: `Topic ${targetTopicId}` });
  }
  const bbFile = blackboardFilePath(canonicalCwd, targetTopicId);
  const bb = readJsonPlainOrThrow(bbFile, 'BLACKBOARD_JSON', 'blackboard.json');
  const previousMode = normalizeThinkingMode(
    bb.thinkingMode || project.thinkingMode || portfolio.thinkingMode || 'standard',
    'standard'
  );
  const now = new Date().toISOString();
  const accepted = [portPath, bbFile, `.${slug}/portal/index.html`, `.${slug}/portal/topics/${targetTopicId}/explore.html`];

  if (!hasExplicitTopic) {
    project.thinkingMode = normMode;
    if (cleanSeed) project.userSeed = cleanSeed;
    project.updatedAt = now;
    atomicWriteJson(projPath, project);
    writeDecisionGovernanceSeal(canonicalCwd, project, slug);
    writeRetroGovernanceSeal(canonicalCwd, project, slug);
    portfolio.thinkingMode = normMode;
    accepted.push(projPath);
  }

  if (Array.isArray(portfolio.topics)) {
    const tEntry = portfolio.topics.find((t) => t.topicId === targetTopicId);
    if (tEntry) tEntry.thinkingMode = normMode;
  }
  portfolio.updatedAt = now;
  atomicWriteJson(portPath, portfolio);

  bb.thinkingMode = normMode;
  if (cleanSeed) bb.userSeed = cleanSeed;
  const rounds = readTopicRoundsJsonl(canonicalCwd, targetTopicId);
  const baseData = readJsonPlainOptional(baselinesFilePath(canonicalCwd, targetTopicId), 'BASELINES_JSON', 'baselines.json') || {};
  bb.explorationAdvisor = computeExplorationBalanceAdvisor({
    topicId: targetTopicId,
    blackboard: bb,
    rounds,
    candidates: readTopicCandidatesJsonlSafe(canonicalCwd, targetTopicId),
    portfolio,
    baselines: baseData,
    project,
  });
  bb.updatedAt = now;
  atomicWriteJson(bbFile, bb);

  const out = attachLivePortalMeta(
    {
      ok: true,
      topicId: targetTopicId,
      scope: hasExplicitTopic ? 'topic' : 'project',
      previousMode,
      thinkingMode: normMode,
      projectThinkingMode: project.thinkingMode || 'standard',
      userSeed: cleanSeed || bb.userSeed || project.userSeed || '',
      thinkingGearShift: bb.explorationAdvisor.thinkingGearShift,
      sixBridgeRadar: bb.explorationAdvisor.sixBridgeRadar,
    },
    canonicalCwd,
    targetTopicId
  );
  anchorWorkspacePathsSafe(canonicalCwd, slug, accepted);
  return out;
}

export function recordTopicBrainstorm({ cwd = process.cwd(), topicId = null, topic = null, thinkingMode, ...rest } = {}) {
  const slug = pluginSlug();
  const canonicalCwd = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const effTopic = topicId ?? topic ?? null;
  let resolvedMode = thinkingMode;
  if (resolvedMode === undefined || resolvedMode === null || String(resolvedMode).trim() === '') {
    const projState = readProjectConfig(canonicalCwd, slug);
    const cleanTid = effTopic && /^T\d+$/.test(String(effTopic).trim()) ? String(effTopic).trim() : '';
    const bb = cleanTid ? readJsonPlainOptional(blackboardFilePath(canonicalCwd, cleanTid), 'BLACKBOARD_JSON', 'blackboard.json') : null;
    resolvedMode = bb?.thinkingMode || (projState.exists && !projState.corrupt ? projState.project?.thinkingMode : '') || 'standard';
  }
  const portObj = rest.scope === 'paradigm' && rest.exhaustedParadigms === undefined ? readJsonPlainOptional(path.join(canonicalCwd, `.${slug}`, 'memory', 'portfolio.json'), 'PORTFOLIO_JSON', 'portfolio.json') : null;
  const effRest = portObj && Array.isArray(portObj.exhaustedParadigms) ? { exhaustedParadigms: portObj.exhaustedParadigms, ...rest } : rest;
  const res = recordTopicBrainstormCore({ cwd: canonicalCwd, topicId: effTopic, thinkingMode: resolvedMode, ...effRest });
  const focus = effTopic && /^T\d+$/.test(String(effTopic).trim()) ? String(effTopic).trim() : '';
  const out = attachLivePortalMeta(res, canonicalCwd, focus);
  anchorWorkspacePathsSafe(canonicalCwd, slug, [
    res.recordRelPath,
    ...(res.planMdRelPath ? [res.planMdRelPath] : []),
    `.${slug}/portal/index.html`,
    ...(focus ? [`.${slug}/portal/topics/${focus}/explore.html`] : []),
  ]);
  return out;
}

export function recordUltraTransferSession({ cwd = process.cwd(), topicId = null, topic = null, entryMode, userSeed = '', ...rest } = {}) {
  const slug = pluginSlug();
  const canonicalCwd = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const effTopic = topicId ?? topic ?? null;
  const effEntryMode =
    entryMode !== undefined && entryMode !== null && String(entryMode).trim() !== ''
      ? entryMode
      : String(userSeed ?? '').trim()
        ? 'user_seed'
        : 'auto';
  const res = recordUltraTransferSessionCore({
    cwd: canonicalCwd,
    topicId: effTopic,
    entryMode: effEntryMode,
    userSeed,
    ...rest,
  });
  const focus = effTopic && /^T\d+$/.test(String(effTopic).trim()) ? String(effTopic).trim() : '';
  const out = attachLivePortalMeta(res, canonicalCwd, focus);
  anchorWorkspacePathsSafe(canonicalCwd, slug, [
    res.recordRelPath,
    ...(res.planMdRelPath ? [res.planMdRelPath] : []),
    `.${slug}/portal/index.html`,
    ...(focus ? [`.${slug}/portal/topics/${focus}/explore.html`] : []),
  ]);
  return out;
}

export function recordUltraMicroProbe({ cwd = process.cwd(), topicId = null, topic = null, ...rest } = {}) {
  const slug = pluginSlug();
  const canonicalCwd = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const effTopic = topicId ?? topic ?? null;
  const res = recordUltraMicroProbeCore({ cwd: canonicalCwd, topicId: effTopic, ...rest });
  const focus = effTopic && /^T\d+$/.test(String(effTopic).trim()) ? String(effTopic).trim() : '';
  const out = attachLivePortalMeta(res, canonicalCwd, focus);
  anchorWorkspacePathsSafe(canonicalCwd, slug, [
    res.recordRelPath,
    ...(res.planMdRelPath ? [res.planMdRelPath] : []),
    `.${slug}/portal/index.html`,
    ...(focus ? [`.${slug}/portal/topics/${focus}/explore.html`] : []),
  ]);
  return out;
}

export function memoryLockBaselines({
  cwd = process.cwd(),
  topic,
  baselines,
  skipped = [],
  oracleHeadroom,
  primaryMetricKey = '',
  higherIsBetter,
  canonicalTestCount,
  canonicalTestIdsSha256,
  substituted = false,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const slug = pluginSlug();
  assertUserGovernanceClear(resolvedCwd, slug);
  const boolSubstituted =
    substituted !== undefined && substituted !== null && substituted !== ''
      ? parseStrictBoolean(substituted, 'substituted', false)
      : false;
  const { project, portfolio, projPath } = readOrEnsureProjectAndPortfolio(resolvedCwd, topic || 'T1');
  const topicId = validateTopicId(topic || portfolio.activeTopic || project.activeTopic || 'T1');

  let validatedTestCount = undefined;
  if (canonicalTestCount !== undefined && canonicalTestCount !== null && canonicalTestCount !== '') {
    const numCnt = requireNonNegativeFinite(canonicalTestCount, 'canonicalTestCount');
    if (!Number.isInteger(numCnt)) {
      throw makeError(
        'INVALID_CANONICAL_TEST_COUNT',
        `--canonical-test-count must be a non-negative integer (got "${canonicalTestCount}").`
      );
    }
    validatedTestCount = numCnt;
  }

  let validatedTestIdsSha = undefined;
  if (canonicalTestIdsSha256 !== undefined && canonicalTestIdsSha256 !== null && canonicalTestIdsSha256 !== '') {
    const cleanSha = String(canonicalTestIdsSha256).trim();
    if (!/^(?:sha256:)?[a-f0-9]{8,64}$/i.test(cleanSha)) {
      throw makeError(
        'INVALID_TEST_IDS_SHA256',
        `--canonical-test-ids-sha256 must be an 8..64 char hex digest (optionally prefixed with "sha256:"), got "${canonicalTestIdsSha256}".`
      );
    }
    validatedTestIdsSha = cleanSha;
  }

  if (!safeLstat(blackboardFilePath(resolvedCwd, topicId))) {
    memoryAddTopic({ cwd: resolvedCwd, topic: topicId, title: `Topic ${topicId}` });
  }

  const baseFile = baselinesFilePath(resolvedCwd, topicId);
  const existingBase = safeLstat(baseFile)
    ? readJsonPlainOrThrow(baseFile, 'BASELINES_JSON', 'baselines.json')
    : null;
  if (existingBase) {
    if (existingBase.baselines !== undefined && !Array.isArray(existingBase.baselines)) {
      throw makeError('CORRUPT_BASELINES_JSON', `baselines.json ("${baseFile}") "baselines" must be an array.`);
    }
    if (existingBase.skippedBaselines !== undefined && !Array.isArray(existingBase.skippedBaselines)) {
      throw makeError('CORRUPT_BASELINES_JSON', `baselines.json ("${baseFile}") "skippedBaselines" must be an array.`);
    }
  }

  const bbPath = blackboardFilePath(resolvedCwd, topicId);
  const bb = readJsonPlainOrThrow(bbPath, 'BLACKBOARD_JSON', 'blackboard.json');
  if (CONCLUDED_TOPIC_STATUSES.has(String(bb.status || '').toUpperCase())) {
    throw makeError(
      'TOPIC_ALREADY_CONCLUDED',
      `Topic "${topicId}" is already concluded with status "${bb.status}" and sealed read-only.`
    );
  }

  const rawPrimaryKey = String(primaryMetricKey || '').trim();
  if (rawPrimaryKey && FORBIDDEN_OBJECT_KEYS.has(rawPrimaryKey)) {
    throw makeError('INVALID_METRIC_KEY', `Forbidden reserved key "${rawPrimaryKey}" for --primary-metric.`);
  }

  const parsedBaselines = typeof baselines === 'string' ? parseJsonParam(baselines, null) : baselines;
  if (!Array.isArray(parsedBaselines)) {
    throw makeError('INVALID_BASELINES_PARAM', '--baselines must be a JSON array of open-source baseline records.');
  }
  const parsedSkippedRaw = typeof skipped === 'string' ? parseJsonParam(skipped, []) : Array.isArray(skipped) ? skipped : [];
  const parsedSkipped = parsedSkippedRaw.map((s) => (isPlainObject(s) ? sanitizePlainObject(s) : s));

  const effectiveHeadroom =
    oracleHeadroom !== undefined && oracleHeadroom !== null && oracleHeadroom !== ''
      ? requireFiniteNumber(oracleHeadroom, 'oracleHeadroom')
      : typeof existingBase?.oracleHeadroom === 'number' && Number.isFinite(existingBase.oracleHeadroom)
        ? existingBase.oracleHeadroom
        : null;

  const boolHigher =
    higherIsBetter !== undefined && higherIsBetter !== null && higherIsBetter !== ''
      ? parseStrictBoolean(higherIsBetter, 'higherIsBetter', true)
      : typeof existingBase?.higherIsBetter === 'boolean'
        ? existingBase.higherIsBetter
        : true;

  const mergedBySlug = new Map();
  const slugSet = new Set(
    (Array.isArray(project.lockedBaselines) ? project.lockedBaselines : []).filter((s) => isValidBaselineSlug(s))
  );
  if (Array.isArray(existingBase?.baselines)) {
    for (const prev of existingBase.baselines) {
      if (!isPlainObject(prev) || !isValidBaselineSlug(prev.slug)) {
        throw makeError('CORRUPT_BASELINES_JSON', `baselines.json ("${baseFile}") contains an invalid baseline record.`);
      }
      slugSet.add(prev.slug);
      mergedBySlug.set(prev.slug, {
        ...prev,
        metrics: sanitizePlainObject(prev.metrics),
      });
    }
  }

  let inferredMetricKey =
    rawPrimaryKey ||
    (mergedBySlug.size > 0 && typeof existingBase?.primaryMetricKey === 'string' && !FORBIDDEN_OBJECT_KEYS.has(existingBase.primaryMetricKey)
      ? existingBase.primaryMetricKey
      : '');

  for (const item of parsedBaselines) {
    if (!isPlainObject(item)) {
      throw makeError('INVALID_BASELINES_PARAM', 'Each baseline entry must be a JSON object.');
    }
    const rawSlug = String(item.slug ?? item.id ?? item.name ?? '').trim();
    if (
      !rawSlug ||
      /[\\/\0]/.test(rawSlug) ||
      rawSlug === '.' ||
      rawSlug === '..' ||
      rawSlug.includes('..') ||
      FORBIDDEN_OBJECT_KEYS.has(rawSlug)
    ) {
      throw makeError('INVALID_BASELINE_SLUG', `Baseline entry has an invalid or unsafe slug "${rawSlug}".`);
    }
    const bSlug = rawSlug.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    if (!isValidBaselineSlug(bSlug)) {
      throw makeError('INVALID_BASELINE_SLUG', `Baseline entry has an invalid slug "${rawSlug}".`);
    }
    const repoUrl = String(item.repoUrl || item.repo || item.url || '').trim();
    const commit = String(item.commit || item.commitSha || '').trim();
    if (!isValidOpenSourceProvenance(repoUrl, commit)) {
      throw makeError(
        'CLOSED_OR_INVALID_BASELINE',
        `Baseline "${bSlug}" violates open-source SOTA rule: valid open-source "repoUrl" and non-placeholder "commit" are mandatory.`
      );
    }

    const rawMetricsObj = sanitizePlainObject(item.metrics);
    if (!inferredMetricKey) {
      for (const k of Object.keys(rawMetricsObj)) {
        if (!FORBIDDEN_OBJECT_KEYS.has(k) && typeof rawMetricsObj[k] === 'number' && Number.isFinite(rawMetricsObj[k])) {
          inferredMetricKey = k;
          break;
        }
      }
    }
    const pVal =
      item.primaryMetric !== undefined && item.primaryMetric !== null
        ? requireFiniteNumber(item.primaryMetric, `baseline.${bSlug}.primaryMetric`)
        : item.primary !== undefined && item.primary !== null
          ? requireFiniteNumber(item.primary, `baseline.${bSlug}.primary`)
          : item.score !== undefined && item.score !== null
            ? requireFiniteNumber(item.score, `baseline.${bSlug}.score`)
            : extractPrimaryMetricValue(rawMetricsObj, inferredMetricKey);
    const metricsObj =
      Object.keys(rawMetricsObj).length > 0
        ? rawMetricsObj
        : pVal !== null
          ? { [inferredMetricKey || 'primary']: pVal }
          : {};

    slugSet.add(bSlug);
    mergedBySlug.set(bSlug, {
      slug: bSlug,
      name: String(item.name || rawSlug),
      role: String(item.role || 'open-sota'),
      repoUrl,
      commit,
      primaryMetric: pVal,
      metrics: metricsObj,
    });
  }

  const normalizedBaselines = [...mergedBySlug.values()];
  if (normalizedBaselines.length === 0 && (effectiveHeadroom === null || effectiveHeadroom > 0)) {
    throw makeError('EMPTY_BASELINES_LIST', 'At least one open-source baseline is required when locking baselines.');
  }

  let decisionInfo = null;
  if (boolSubstituted) {
    if (findUnconsumedDecisionToken(project, { kind: 'BASELINE_SUBSTITUTION', topicId })) {
      const consumedTok = consumeApprovedDecisionToken({
        cwd: resolvedCwd,
        kind: 'BASELINE_SUBSTITUTION',
        topicId,
        slug,
      });
      if (consumedTok) {
        project.approvedDecisionTokens = readProjectManifestStrict(projPath, slug).approvedDecisionTokens || [];
      }
    } else {
      decisionInfo = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: 'BASELINE_SUBSTITUTION',
        topicId,
        roundId: 'R0',
        title: `替换故障开源基线并锁定裁判底座 (${topicId})`,
        originalPlan: '使用开题原定的首选开源仓库完成地基轮基线校准',
        empiricalFinding:
          parsedSkipped.length > 0
            ? '原定开源基线存在环境或代码缺失故障，拟顺延采用跑通冒烟的同档官方开源替补基线'
            : '拟替换原定对比基线并锁定当前实测跑通的开源基线仓库',
        throwOnLock: true,
      });
    }
  }

  for (const b of normalizedBaselines) {
    // Ensure `work/baselines/<bSlug>/UPSTREAM_LOCK.json` exists inside confined baseline directory
    const bDir = path.join(resolvedCwd, 'work', 'baselines', b.slug);
    fs.mkdirSync(bDir, { recursive: true });
    const lockFile = path.join(bDir, 'UPSTREAM_LOCK.json');
    if (!safeLstat(lockFile)) {
      atomicWriteJson(lockFile, {
        slug: b.slug,
        role: String(b.role || 'open-sota'),
        repoUrl: b.repoUrl,
        commit: b.commit,
        lockedAt: new Date().toISOString(),
      });
    }
  }

  // Also include any pre-existing valid subdirectories in `work/baselines/` that have valid UPSTREAM_LOCK.json
  const bRoot = path.join(resolvedCwd, 'work', 'baselines');
  const bRootStat = safeLstat(bRoot);
  if (bRootStat && !bRootStat.isSymbolicLink() && bRootStat.isDirectory()) {
    for (const d of fs.readdirSync(bRoot, { withFileTypes: true })) {
      if (!d.isSymbolicLink() && d.isDirectory() && isValidBaselineSlug(d.name)) {
        const lockSt = safeLstat(path.join(bRoot, d.name, 'UPSTREAM_LOCK.json'));
        if (lockSt && !lockSt.isSymbolicLink() && lockSt.isFile()) {
          slugSet.add(d.name);
        }
      }
    }
  }

  const mergedSkipped = Array.isArray(existingBase?.skippedBaselines)
    ? existingBase.skippedBaselines.map((s) => (isPlainObject(s) ? sanitizePlainObject(s) : s))
    : [];
  const seenSkippedKeys = new Set(mergedSkipped.map((s) => JSON.stringify(s)));
  for (const sk of parsedSkipped) {
    const key = JSON.stringify(sk);
    if (!seenSkippedKeys.has(key)) {
      seenSkippedKeys.add(key);
      mergedSkipped.push(sk);
    }
  }

  let bestOpenSota = null;
  for (const b of normalizedBaselines) {
    if (typeof b.primaryMetric !== 'number' || !Number.isFinite(b.primaryMetric)) continue;
    if (
      bestOpenSota === null ||
      (boolHigher ? b.primaryMetric > bestOpenSota.primaryMetric : b.primaryMetric < bestOpenSota.primaryMetric)
    ) {
      bestOpenSota = { slug: b.slug, name: b.name, primaryMetric: b.primaryMetric, metrics: b.metrics };
    }
  }

  const now = new Date().toISOString();
  const baseRecord = {
    schemaVersion: '1.1',
    topicId,
    locked: true,
    oracleHeadroom: effectiveHeadroom,
    primaryMetricKey: inferredMetricKey || 'primary',
    higherIsBetter: boolHigher,
    bestOpenSota,
    baselines: normalizedBaselines,
    skippedBaselines: mergedSkipped,
    updatedAt: now,
  };
  atomicWriteJson(baseFile, baseRecord);

  bb.baselineLocked = true;
  bb.oracleHeadroom = effectiveHeadroom;
  bb.bestOpenSota = bestOpenSota;
  bb.higherIsBetter = boolHigher;
  bb.primaryMetricKey = inferredMetricKey || 'primary';
  if (!(Number(bb.completedRounds) > 0)) {
    bb.recommendedNextFocus =
      effectiveHeadroom !== null && effectiveHeadroom <= 0
        ? 'ORACLE_NO_HEADROOM detected in R0: conclude topic early with --early-reason ORACLE_NO_HEADROOM.'
        : 'Start R01 minimal core mechanism targeting top dev-split bottleneck.';
  }
  const explorationAdvisor = computeExplorationBalanceAdvisor({
    topicId,
    blackboard: bb,
    rounds: readTopicRoundsJsonl(resolvedCwd, topicId),
    candidates: readTopicCandidatesJsonlSafe(resolvedCwd, topicId),
    portfolio,
    baselines: baseRecord,
    project,
  });
  bb.explorationAdvisor = explorationAdvisor;
  bb.updatedAt = now;
  atomicWriteJson(bbPath, bb);

  // Persist `DATA_MANIFEST.json -> invariants` (`canonicalTestCount`, `canonicalTestIdsSha256`) before locking `work/data/**`
  const dataManifestPath = path.join(resolvedCwd, 'work', 'data', 'DATA_MANIFEST.json');
  let manifestInvariants = {
    canonicalTestCount: validatedTestCount !== undefined ? validatedTestCount : null,
    canonicalTestIdsSha256: validatedTestIdsSha !== undefined ? validatedTestIdsSha : null,
  };
  if (safeLstat(dataManifestPath) || validatedTestCount !== undefined || validatedTestIdsSha !== undefined) {
    const existingManifest = safeLstat(dataManifestPath)
      ? readJsonPlainOrThrow(dataManifestPath, 'DATA_MANIFEST', 'DATA_MANIFEST.json')
      : {
          schemaVersion: '1.2',
          mode: project.mode || 'greenfield',
          mountedReadOnlySources: project.mountedReadOnlyPaths || [],
          splits: {
            train: 'work/data/splits/train',
            dev: 'work/data/splits/dev',
            test: 'work/data/splits/test',
            smoke: 'work/data/smoke',
          },
          antiTestSnooping: true,
          createdAt: now,
        };
    const prevInv = isPlainObject(existingManifest.invariants) ? sanitizePlainObject(existingManifest.invariants) : {};
    manifestInvariants = {
      allowTestRowDrop: false,
      allowTestLabelMutation: false,
      transductiveGraphDeclared: false,
      ...prevInv,
      canonicalTestCount:
        validatedTestCount !== undefined ? validatedTestCount : (prevInv.canonicalTestCount ?? null),
      canonicalTestIdsSha256:
        validatedTestIdsSha !== undefined ? validatedTestIdsSha : (prevInv.canonicalTestIdsSha256 ?? null),
    };
    existingManifest.schemaVersion = '1.2';
    existingManifest.invariants = manifestInvariants;
    existingManifest.updatedAt = now;
    atomicWriteJson(dataManifestPath, existingManifest);
  }

  project.baselineLocked = true;
  project.lockedBaselines = [...slugSet];
  project.updatedAt = now;
  atomicWriteJson(projPath, project);
  writeDecisionGovernanceSeal(resolvedCwd, project, slug);

  return attachLivePortalMeta(
    {
      ok: true,
      topicId,
      baselineLocked: true,
      lockedBaselines: project.lockedBaselines,
      bestOpenSota,
      baselines: normalizedBaselines,
      skippedBaselines: mergedSkipped,
      invariants: manifestInvariants,
      explorationAdvisor,
      ...(decisionInfo ? { decisionId: decisionInfo.decisionId, decisionStatus: decisionInfo.status } : {}),
    },
    resolvedCwd,
    topicId
  );
}

function normalizeParentRef(rawParent, currentRound) {
  const s = String(rawParent ?? 'R0').trim();
  if (!s || /^r?0$/i.test(s) || /^baseline$/i.test(s)) return 'R0';
  const m = /^r?(\d{1,2})$/i.exec(s);
  if (!m) {
    throw makeError('INVALID_PARENT_ROUND', `Invalid --parent "${rawParent}" (expected "R0" or "r01".."r10").`);
  }
  const pNum = Number(m[1]);
  if (pNum < 1 || pNum >= currentRound) {
    throw makeError(
      'INVALID_PARENT_ROUND',
      `Parent round "r${String(pNum).padStart(2, '0')}" must precede current round ${currentRound}.`
    );
  }
  return `r${String(pNum).padStart(2, '0')}`;
}

function normalizeDataParentRef(rawDataParent, currentRound) {
  const s = String(rawDataParent ?? '').trim();
  if (!s || /^r?0$/i.test(s) || /^baseline$/i.test(s) || /^v0(?:-base)?$/i.test(s)) return 'R0';
  const m = /^r?(\d{1,2})$/i.exec(s);
  if (!m) {
    throw makeError('INVALID_DATA_PARENT_ROUND', `Invalid --data-parent "${rawDataParent}" (expected "R0" or "r01".."r10").`);
  }
  const pNum = Number(m[1]);
  if (pNum < 1 || pNum > currentRound) {
    throw makeError(
      'INVALID_DATA_PARENT_ROUND',
      `Data parent round "r${String(pNum).padStart(2, '0')}" must be between r01 and current round r${String(currentRound).padStart(2, '0')}.`
    );
  }
  return `r${String(pNum).padStart(2, '0')}`;
}

export function memoryRecordRound({
  cwd = process.cwd(),
  topic,
  round,
  parent = 'R0',
  dataParent,
  dataPipeline = '',
  site,
  modality = 'code-plugin',
  kind = 'explore',
  roundMode,
  mode,
  contributionType,
  winner,
  selectedBranch,
  complementary,
  operator,
  layer,
  donors,
  cost,
  experienceItems,
  experienceUpdates,
  perSampleEnvelope,
  checklistItems,
  antiShortcutVerified,
  q2AntiShortcutVerified,
  e1EnhancedBaselineVerified,
  a2IsoCapacityAblationVerified,
  a3CollateralClean,
  e2LifecycleCostVerified,
  r2ReversalBoundaryVerified,
  bridgesVerified,
  occamTolerance,
  claims = null,
  claimsJson = null,
  requestPruningDecision = false,
  prune,
  beatSota,
  metrics = {},
  summary = '',
  deadEnd = '',
  strict = false,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const { project, portfolio, projPath, portPath } = readOrEnsureProjectAndPortfolio(resolvedCwd, topic || 'T1');
  const topicId = validateTopicId(topic || portfolio.activeTopic || project.activeTopic || 'T1');

  const bbPath = blackboardFilePath(resolvedCwd, topicId);
  if (!safeLstat(bbPath)) {
    throw makeError('UNKNOWN_TOPIC', `Topic "${topicId}" is not initialized in memory. Run "memory add-topic" or "project-init".`);
  }
  const bb = readJsonPlainOrThrow(bbPath, 'BLACKBOARD_JSON', 'blackboard.json');
  if (CONCLUDED_TOPIC_STATUSES.has(String(bb.status || '').toUpperCase())) {
    throw makeError(
      'TOPIC_ALREADY_CONCLUDED',
      `Topic "${topicId}" is already concluded with status "${bb.status}" and sealed read-only.`
    );
  }
  const roundsPerTopic = Number(bb.roundsPerTopic || portfolio.roundsPerTopic || project.roundsPerTopic || 10);

  const rawRound = requireNonNegativeFinite(round, 'round');
  const numRound = Math.floor(rawRound);
  if (numRound < 1 || numRound > roundsPerTopic || numRound !== rawRound) {
    throw makeError(
      'INVALID_ROUND_NUMBER',
      `--round must be an integer between 1 and ${roundsPerTopic} (got "${round}").`
    );
  }
  const roundId = `r${String(numRound).padStart(2, '0')}`;

  if (
    perSampleEnvelope !== undefined &&
    perSampleEnvelope !== null &&
    perSampleEnvelope !== '' &&
    parseStrictBoolean(perSampleEnvelope, 'per-sample-envelope') === true
  ) {
    throw makeError(
      'POST_HOC_ENVELOPE_FORBIDDEN',
      'Post-hoc per-sample oracle envelope across branches cannot be recorded as a single method score.'
    );
  }

  const rawWinnerArg = winner ?? selectedBranch ?? '';
  let normWinner = '';
  if (rawWinnerArg !== undefined && rawWinnerArg !== null && String(rawWinnerArg).trim() !== '') {
    const wTrim = String(rawWinnerArg).trim().toLowerCase();
    normWinner = wTrim === 'none' ? 'none' : validateBranchId(wTrim);
  } else {
    const topManPath = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId, 'manifest.json');
    const topManSt = safeLstat(topManPath);
    if (topManSt && !topManSt.isSymbolicLink() && topManSt.isFile()) {
      try {
        const tm = JSON.parse(fs.readFileSync(topManPath, 'utf8'));
        if (isPlainObject(tm) && typeof tm.selectedBranch === 'string' && /^b[1-9]\d*$/i.test(tm.selectedBranch.trim())) {
          normWinner = tm.selectedBranch.trim().toLowerCase();
        }
      } catch {
        /* ignore malformed optional manifest */
      }
    }
  }
  const compIds = parseCsvList(complementary).map((b) => validateBranchId(b));

  let harvested = harvestRoundBranchesSnapshot({
    resolvedCwd,
    topicId,
    roundNum: numRound,
    roundId,
    winner: normWinner || 'none',
    complementary: compIds,
  });

  if (compIds.length === 0 && harvested.priorComplementary.length > 0) {
    for (const pc of harvested.priorComplementary) {
      if (!compIds.includes(pc)) compIds.push(pc);
    }
  }
  if (!normWinner && harvested.priorWinner) {
    normWinner = String(deadEnd || '').trim() !== '' ? 'none' : harvested.priorWinner;
  }
  if (!normWinner) {
    if (String(deadEnd || '').trim() !== '') {
      normWinner = 'none';
    } else if (harvested.sortedBranches.length === 1 && !compIds.includes(harvested.sortedBranches[0])) {
      normWinner = harvested.sortedBranches[0];
    } else if (harvested.sortedBranches.length >= 2) {
      throw makeError(
        'MISSING_WINNER_BRANCH',
        `Multiple branches (${harvested.sortedBranches.join(', ')}) exist in "${topicId}/${roundId}"; pass --winner <b1..bk|none> explicitly before recording round.`
      );
    }
  }

  const needsReharvest =
    (normWinner && normWinner !== 'none' && harvested.branchRecords.every((b) => b.disposition !== 'WINNER')) ||
    compIds.some((c) => harvested.branchRecords.find((b) => b.branchId === c)?.disposition !== 'COMPLEMENTARY_DONOR');
  if (needsReharvest) {
    harvested = harvestRoundBranchesSnapshot({
      resolvedCwd,
      topicId,
      roundNum: numRound,
      roundId,
      winner: normWinner || 'none',
      complementary: compIds,
    });
  }

  const winRecord =
    normWinner && normWinner !== 'none'
      ? harvested.branchRecords.find((b) => b.branchId === normWinner) || null
      : null;

  const normParent = normalizeParentRef(parent || winRecord?.parent || 'R0', numRound);

  const normModality = String(modality || winRecord?.modality || 'code-plugin').trim().toLowerCase();
  if (!VALID_METHOD_MODALITIES.has(normModality)) {
    throw makeError(
      'INVALID_MODALITY',
      `--modality must be one of [${[...VALID_METHOD_MODALITIES].join(', ')}] (got "${modality}").`
    );
  }

  const normKind = String(kind || 'explore').trim().toLowerCase();
  if (!VALID_ROUND_KINDS.has(normKind)) {
    throw makeError(
      'INVALID_ROUND_KIND',
      `--kind must be explore, lean-down, ablation, stress, scaling, or multiseed (got "${kind}").`
    );
  }

  const normRoundMode = normalizeRoundMode(
    roundMode ?? mode,
    normKind === 'explore' ? 'search' : 'evidence'
  );
  const normContribType = normalizeContributionType(contributionType, bb.contributionType || null);
  const normOperator = String(operator || winRecord?.operator || 'local_mutation').trim().toLowerCase();
  if (!VALID_EVOLUTION_OPERATORS.has(normOperator)) {
    throw makeError(
      'INVALID_EVOLUTION_OPERATOR',
      `--operator must be local_mutation, compatible_crossover, simplify_replace, novel_exploration, or paradigm_rebuild (got "${operator}").`
    );
  }
  const isStandaloneOrRebuild = normModality === 'standalone-arch' || normOperator === 'paradigm_rebuild';
  if ((normOperator === 'paradigm_rebuild' || (normModality === 'standalone-arch' && numRound === 1)) && normParent.toUpperCase() !== 'R0') {
    throw makeError(
      'PARADIGM_REBUILD_REQUIRES_CLEAN_PARENT_R0',
      `paradigm_rebuild (and Round-1 standalone-arch) must anchor strictly on "--parent R0" (got "--parent ${normParent}").`
    );
  }
  const rawSite = String(site ?? winRecord?.site ?? '').trim();
  const normSite = rawSite || (isStandaloneOrRebuild ? `arch:${normalizeParadigmFamilySlug(bb.paradigmFamily || 'clean-slate')}` : '');
  if (!normSite || FORBIDDEN_OBJECT_KEYS.has(normSite)) {
    throw makeError('MISSING_INTERVENTION_SITE', 'A non-empty --site "<intervention-site>" is required for record-round.');
  }
  const normLayer = String(layer || winRecord?.layer || 'L3').trim().toUpperCase();
  const donorList = donors !== undefined && donors !== null && donors !== ''
    ? parseCsvList(donors)
    : Array.isArray(winRecord?.donors)
      ? winRecord.donors
      : [];
  const parsedCost = parseRationalBigInt(cost, '1/1');

  const boolBeatSota = parseStrictBoolean(beatSota, 'beat-sota');
  const rawParsedMetrics = typeof metrics === 'string' ? parseJsonParam(metrics, {}) : metrics;
  if (!isPlainObject(rawParsedMetrics)) {
    throw makeError('INVALID_METRICS_JSON', '--metrics must be a JSON object.');
  }
  let parsedMetrics = sanitizePlainObject(rawParsedMetrics);
  if (Object.keys(parsedMetrics).length === 0 && isPlainObject(winRecord?.metrics)) {
    parsedMetrics = sanitizePlainObject(winRecord.metrics);
  }

  if (hasForbiddenEnvelopeFlag(parsedMetrics)) {
    throw makeError(
      'POST_HOC_ENVELOPE_FORBIDDEN',
      'Post-hoc per-sample oracle envelope across branches cannot be recorded as a single method score.'
    );
  }

  const existingRounds = readTopicRoundsJsonl(resolvedCwd, topicId);
  if (existingRounds.some((r) => Number(r.round) === numRound)) {
    throw makeError('DUPLICATE_ROUND_RECORD', `Round ${roundId} is already recorded for topic "${topicId}".`);
  }
  const explicitOptCapRaw = bb.maxOptRoundsPerTopic ?? portfolio.maxOptRoundsPerTopic ?? project.maxOptRoundsPerTopic;
  if (
    explicitOptCapRaw !== undefined &&
    explicitOptCapRaw !== null &&
    normRoundMode === 'search' &&
    normKind === 'explore' &&
    !Boolean(bb.evidenceChecklist?.beatSota || bb.champion?.beatSota)
  ) {
    const maxOptCap = Math.max(1, Math.floor(Number(explicitOptCapRaw) || PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic));
    const priorSearchRounds = countSearchOptimizationRounds(existingRounds);
    if (priorSearchRounds >= maxOptCap) {
      throw makeError(
        'TOPIC_SEARCH_OPT_CAP_EXCEEDED',
        `Topic "${topicId}" has already completed ${priorSearchRounds}/${maxOptCap} search optimization rounds without beating SOTA. Conclude "${topicId}" via "--early-reason OPT_CAP_REACHED" instead of grinding round ${roundId}.`
      );
    }
  }

  // Validate branch-level `raw/b*/metrics.json` before pruning so no branch can smuggle envelope/leakage/row-drop
  const branchDiskMetrics = harvested.branchRecords.map((b) => b.metrics).filter(isPlainObject);
  for (const bm of branchDiskMetrics) {
    if (hasForbiddenEnvelopeFlag(bm)) {
      throw makeError('POST_HOC_ENVELOPE_FORBIDDEN', 'Branch metrics contain forbidden post-hoc per-sample envelope.');
    }
    if (hasBatchLeakageMarker(bm)) {
      throw makeError('BATCH_STAT_LEAKAGE_DETECTED', `Branch metrics in ${topicId}/${roundId} failed batch leakage canary.`);
    }
  }

  // Inspect optional on-disk `raw/metrics.json` & enforce `DATA_MANIFEST.json -> invariants` anti-row-drop guards
  const rawMetricsAbs = path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'raw', 'metrics.json');
  let diskMetrics = null;
  let diskMetricsParseFailed = false;
  const rawMetricsStat = safeLstat(rawMetricsAbs);
  if (rawMetricsStat) {
    if (rawMetricsStat.isSymbolicLink() || !rawMetricsStat.isFile()) {
      throw makeError(
        'CORRUPT_RAW_METRICS',
        `On-disk raw metrics "${rawMetricsAbs}" cannot be a symbolic link or non-file.`
      );
    }
    try {
      const dm = JSON.parse(fs.readFileSync(rawMetricsAbs, 'utf8'));
      if (isPlainObject(dm)) diskMetrics = sanitizePlainObject(dm);
      else diskMetricsParseFailed = true;
    } catch {
      diskMetricsParseFailed = true;
    }
    if (diskMetricsParseFailed) {
      throw makeError(
        'CORRUPT_RAW_METRICS',
        `On-disk raw metrics "${rawMetricsAbs}" contains invalid JSON or non-object root.`
      );
    }
  }

  if (hasForbiddenEnvelopeFlag(diskMetrics)) {
    throw makeError(
      'POST_HOC_ENVELOPE_FORBIDDEN',
      `On-disk raw metrics in ${topicId}/${roundId} contain forbidden post-hoc per-sample oracle envelope (CLI --metrics cannot mask on-disk raw metrics).`
    );
  }

  if (hasBatchLeakageMarker(parsedMetrics) || hasBatchLeakageMarker(diskMetrics)) {
    throw makeError(
      'BATCH_STAT_LEAKAGE_DETECTED',
      `Round ${topicId}/${roundId} failed the 10ms single-sample transform_eval canary (test-batch statistic leakage detected).`
    );
  }

  // v1.4 Objective Skepticism on Positive Claims: reject unfair SOTA gain (`fairnessAuditFailed` / `uncontrolledComputeInflation`)
  // and reject claiming `--beat-sota true` when `--winner none` is passed.
  const unfairGainDetected =
    hasUnfairGainFlag(parsedMetrics) ||
    hasUnfairGainFlag(diskMetrics) ||
    Boolean(harvested.priorTopUnfairGain) ||
    Boolean(winRecord?.unfairGain) ||
    hasUnfairGainFlag(winRecord) ||
    hasUnfairGainFlag(winRecord?.metrics) ||
    (normWinner === 'none' && branchDiskMetrics.some((bm) => hasUnfairGainFlag(bm)));
  if (boolBeatSota && (unfairGainDetected || normWinner === 'none')) {
    throw makeError(
      'UNFAIR_GAIN_REJECTED',
      normWinner === 'none' && !unfairGainDetected
        ? `Round ${topicId}/${roundId} cannot claim --beat-sota true when --winner is "none".`
        : `Round ${topicId}/${roundId} claims --beat-sota true, but metrics report fairnessAuditFailed or uncontrolledComputeInflation; unfair SOTA gains cannot be crowned champion.`
    );
  }

  const dmPath = path.join(resolvedCwd, 'work', 'data', 'DATA_MANIFEST.json');
  const dmStat = safeLstat(dmPath);
  if (dmStat) {
    const dmObj = readJsonPlainOrThrow(dmPath, 'DATA_MANIFEST', 'DATA_MANIFEST.json');
    const invCheck = parseDataManifestInvariantsStrict(dmObj);
    if (!invCheck.ok) {
      throw makeError('CORRUPT_DATA_MANIFEST', invCheck.detail);
    }
    const { canonicalTestCount, canonicalTestIdsSha256 } = invCheck;

    if ((canonicalTestCount !== null && canonicalTestCount > 0) || canonicalTestIdsSha256) {
      if (diskMetricsParseFailed) {
        throw makeError(
          'CORRUPT_RAW_METRICS',
          `On-disk raw metrics "${rawMetricsAbs}" contains invalid JSON under locked DATA_MANIFEST invariants.`
        );
      }
    }

    if (canonicalTestCount !== null && canonicalTestCount > 0) {
      for (const bRec of harvested.branchRecords) {
        if (typeof bRec.primaryMetric === 'number' && !isPlainObject(bRec.metrics)) {
          throw makeError(
            'TEST_SAMPLE_COUNT_MISMATCH',
            `Branch "${bRec.branchId}" in ${topicId}/${roundId} reports primaryMetric without verifiable metrics/n_test under locked DATA_MANIFEST.`
          );
        }
      }
      for (const checkObj of [diskMetrics, ...branchDiskMetrics]) {
        if (checkObj !== null) {
          const diskN = extractRawNTest(checkObj);
          if (typeof diskN !== 'number' || !Number.isSafeInteger(diskN) || diskN !== canonicalTestCount) {
            throw makeError(
              'TEST_SAMPLE_COUNT_MISMATCH',
              `On-disk raw metrics test sample count mismatch in ${topicId}/${roundId}: n_test=${JSON.stringify(diskN)} !== canonicalTestCount=${canonicalTestCount} (CLI --metrics cannot mask on-disk raw metrics).`
            );
          }
        }
      }
      const cliN = extractRawNTest(parsedMetrics);
      if (typeof cliN !== 'number' || !Number.isSafeInteger(cliN) || cliN !== canonicalTestCount) {
        throw makeError(
          'TEST_SAMPLE_COUNT_MISMATCH',
          `Test sample count mismatch or missing integer n_test in ${topicId}/${roundId}: n_test=${JSON.stringify(cliN)} !== canonicalTestCount=${canonicalTestCount} (dropping difficult test samples, omitting n_test, or non-integer coercion is strictly forbidden).`
        );
      }
    }

    if (canonicalTestIdsSha256) {
      for (const checkObj of [diskMetrics, ...branchDiskMetrics]) {
        if (checkObj !== null) {
          const diskSha = extractRawTestSha(checkObj);
          if (
            typeof diskSha !== 'string' ||
            !diskSha.trim() ||
            normalizeSha256Token(diskSha) !== normalizeSha256Token(canonicalTestIdsSha256)
          ) {
            throw makeError(
              'TEST_IDS_TAMPERED',
              `On-disk raw metrics test sample IDs SHA-256 mismatch or missing in ${topicId}/${roundId}: got ${JSON.stringify(diskSha)}, expected "${canonicalTestIdsSha256}".`
            );
          }
        }
      }
      const cliSha = extractRawTestSha(parsedMetrics);
      if (
        typeof cliSha !== 'string' ||
        !cliSha.trim() ||
        normalizeSha256Token(cliSha) !== normalizeSha256Token(canonicalTestIdsSha256)
      ) {
        throw makeError(
          'TEST_IDS_TAMPERED',
          `Test sample IDs SHA-256 mismatch or missing in ${topicId}/${roundId}: got ${JSON.stringify(cliSha)}, expected "${canonicalTestIdsSha256}".`
        );
      }
    }
  }

  // Parse optional experience items BEFORE mutating disk so invalid items fail atomically
  const rawExpItems = experienceItems ?? experienceUpdates;
  const parsedExpItems =
    rawExpItems !== undefined && rawExpItems !== null && rawExpItems !== ''
      ? typeof rawExpItems === 'string'
        ? parseJsonParam(rawExpItems, [])
        : rawExpItems
      : null;
  if (parsedExpItems !== null && !Array.isArray(parsedExpItems)) {
    throw makeError('INVALID_EXPERIENCE_ITEMS', '--experience-items must be a JSON array of experience objects.');
  }
  if (parsedExpItems !== null) {
    const willPromoteRaw =
      normWinner &&
      normWinner !== 'none' &&
      fs.existsSync(path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'raw', normWinner, 'metrics.json'))
        ? `work/experiments/${topicId}/${roundId}/raw/metrics.json`
        : '';
    validateExperienceItemsPreWrite(resolvedCwd, parsedExpItems, willPromoteRaw);
  }

  const higherIsBetter = bb.higherIsBetter !== false;
  const primaryMetric = extractPrimaryMetricValue(parsedMetrics, bb.primaryMetricKey || '');
  const cleanSummary = String(summary || '').replace(/\r?\n+/g, ' ').trim();
  const cleanDeadEnd = String(deadEnd || '').replace(/\r?\n+/g, ' ').trim();
  const preSelectedBranch = normWinner || (harvested.sortedBranches.length === 1 ? harvested.sortedBranches[0] : 'b1');
  const effOccamTol = resolveEffectiveOccamTolerance({
    fullScore: bb.champion?.primaryMetric ?? primaryMetric ?? 0,
    std: bb.champion?.multiseedMetrics?.std ?? bb.champion?.metrics?.std ?? parsedMetrics?.std ?? 0,
    occamTolerance,
  });

  // Pre-mutation atomic validation for `lean-down` & `ablation` BEFORE `pruneRoundCore` or JSONL appends!
  const preRoundWarnings = [];
  let pruningReport = null;
  let pruningDecisionInfo = null;
  if (normKind === 'lean-down' && !cleanDeadEnd && typeof bb.champion?.primaryMetric === 'number') {
    const compInv = inventoryChampionComponents({ champion: bb.champion, rounds: existingRounds, blackboard: bb });
    const rawPruneBranches =
      harvested.branchRecords.length > 0
        ? harvested.branchRecords
            .filter((b) => typeof b.primaryMetric === 'number' && Number.isFinite(b.primaryMetric))
            .map((b) => ({
              branchId: b.branchId,
              label: b.paperRowLabel || b.site || b.branchId,
              primaryMetric: b.primaryMetric,
              worstSlice: b.metrics?.worstSlice,
              strippedComponents: Array.isArray(b.strippedComponents) ? b.strippedComponents : [],
              costRatio: typeof b.costRatio === 'number' ? b.costRatio : undefined,
            }))
        : primaryMetric !== null
          ? [{ branchId: preSelectedBranch, label: normSite, primaryMetric, worstSlice: parsedMetrics?.worstSlice, strippedComponents: [] }]
          : [];
    if (rawPruneBranches.length > 0) {
      pruningReport = evaluateComponentPruningSweep({
        fullScore: bb.champion.primaryMetric,
        fullWorstSlice: bb.champion.metrics?.worstSlice ?? null,
        higherIsBetter,
        std: bb.champion.metrics?.std ?? 0,
        occamTolerance: effOccamTol,
        components: compInv.components,
        branches: rawPruneBranches,
      });
    }
  }

  let claimAblationEval = null;
  const claimMapAbs = path.join(resolvedCwd, `.${pluginSlug()}`, 'memory', 'topics', topicId, 'claim-ablation-map.json');
  if (normKind === 'ablation' && !cleanDeadEnd) {
    let resolvedClaims = null;
    const effClaimsArg = claims ?? claimsJson;
    if (effClaimsArg !== null && effClaimsArg !== undefined && effClaimsArg !== '') {
      resolvedClaims = typeof effClaimsArg === 'string' ? parseJsonParam(effClaimsArg, null) : effClaimsArg;
    } else if (fs.existsSync(claimMapAbs)) {
      const existingCm = readJsonPlainOptional(claimMapAbs, 'CLAIM_ABLATION_MAP', 'claim-ablation-map.json');
      if (Array.isArray(existingCm?.claims) && existingCm.claims.length > 0) resolvedClaims = existingCm.claims;
    }
    const ablBranches =
      harvested.branchRecords.length > 0
        ? harvested.branchRecords
            .filter((b) => typeof b.primaryMetric === 'number' && Number.isFinite(b.primaryMetric))
            .map((b) => ({
              branchId: b.branchId,
              ablationRole: b.ablationRole || 'remove_component',
              claimId: b.claimId || '',
              paperRowLabel: b.paperRowLabel || b.site || b.branchId,
              rqLabel: b.rqLabel || '',
              primaryMetric: b.primaryMetric,
              costRatio: typeof b.costRatio === 'number' ? b.costRatio : 1,
            }))
        : primaryMetric !== null
          ? [{
              branchId: preSelectedBranch,
              ablationRole: winRecord?.ablationRole || 'remove_component',
              claimId: winRecord?.claimId || '',
              paperRowLabel: winRecord?.paperRowLabel || normSite,
              primaryMetric,
              costRatio: typeof winRecord?.costRatio === 'number' ? winRecord.costRatio : 1,
            }]
          : [];

    if (Array.isArray(resolvedClaims) && resolvedClaims.length > 0 && ablBranches.length > 0) {
      claimAblationEval = validateObjectiveClaimAblationPlan({
        claims: resolvedClaims,
        variants: ablBranches,
        fullScore: bb.champion?.primaryMetric ?? null,
        higherIsBetter,
        std: bb.champion?.metrics?.std ?? 0,
        occamTolerance: effOccamTol,
        checkResults: true,
      });
      if (claimAblationEval.uncoveredClaims.length > 0) {
        throw makeError(
          'UNCOVERED_INNOVATION_CLAIM',
          `Ablation round "${topicId}/${roundId}" leaves core paper claim(s) [${claimAblationEval.uncoveredClaims.join(', ')}] uncovered.`
        );
      }
      if (claimAblationEval.selfDefeatingSubsets.length > 0) {
        const s0 = claimAblationEval.selfDefeatingSubsets[0];
        throw makeError(
          'ABLATION_SUBSET_OUTPERFORMS_CHAMPION',
          `Ablation subset variant "${s0.paperRowLabel}" (${s0.primaryMetric}) outperforms full champion (${s0.fullScore}) beyond noise tolerance (${effOccamTol}). Prune the negative-drag component and promote the leaner variant as champion before signing off ablations!`
        );
      }
      for (const bd of claimAblationEval.betterDesignCandidates) {
        preRoundWarnings.push(`BETTER_DESIGN_VARIANT_DISCOVERED: equal-cost design variant "${bd.paperRowLabel}" (${bd.primaryMetric}) outperformed current champion (+${bd.favorableDeltaVsFull}); consider adopting it as the finalized method.`);
      }
      if (claimAblationEval.weakClaims.length > 0) {
        preRoundWarnings.push(`CLAIM_EMPIRICALLY_WEAK: claim(s) [${claimAblationEval.weakClaims.join(', ')}] showed <= noise difference (${effOccamTol}) under removal/replacement; consider pruning the redundant part or downgrading the claim at 0 compute.`);
      }
      fs.mkdirSync(path.dirname(claimMapAbs), { recursive: true });
      atomicWriteJson(claimMapAbs, {
        schemaVersion: '1.0',
        topicId,
        roundId,
        championRoundId: bb.champion?.roundId || roundId,
        championPrimaryMetric: bb.champion?.primaryMetric ?? null,
        effectiveTolerance: effOccamTol,
        claims: claimAblationEval.claims,
        measuredVariants: claimAblationEval.variants,
        weakClaims: claimAblationEval.weakClaims,
        betterDesignCandidates: claimAblationEval.betterDesignCandidates,
        isoCapacityAdvisories: claimAblationEval.isoCapacityAdvisories,
        updatedAt: new Date().toISOString(),
      });
    } else if (typeof bb.champion?.primaryMetric === 'number' && ablBranches.length > 0) {
      const dir = higherIsBetter ? 1 : -1;
      for (const ab of ablBranches) {
        const role = String(ab.ablationRole || 'remove_component').toLowerCase();
        const favDelta = (ab.primaryMetric - bb.champion.primaryMetric) * dir;
        if (['remove_component', 'iso_capacity_replace', 'stepwise_or_interaction'].includes(role) && favDelta > effOccamTol) {
          throw makeError(
            'ABLATION_SUBSET_OUTPERFORMS_CHAMPION',
            `Ablation subset variant "${ab.paperRowLabel}" (${ab.primaryMetric}) outperforms full champion (${bb.champion.primaryMetric}) beyond noise tolerance (${effOccamTol}). Prune the negative-drag module first!`
          );
        }
        if (['design_choice', 'auxiliary_analysis'].includes(role) && favDelta > effOccamTol && (ab.costRatio ?? 1) <= 1.05) {
          preRoundWarnings.push(`BETTER_DESIGN_VARIANT_DISCOVERED: design variant "${ab.paperRowLabel}" (${ab.primaryMetric}) outperformed champion (+${favDelta.toFixed(4)}).`);
        }
      }
    }
  }

  // Auto-prune eliminated branch folders (`methods/rXX/b*`, `raw/b*`) & heavy `artifacts/**` BEFORE `Round-Seal`!
  const hasV13Flag = [
    roundMode,
    mode,
    contributionType,
    winner,
    selectedBranch,
    complementary,
    operator,
    layer,
    donors,
    cost,
    experienceItems,
    experienceUpdates,
    perSampleEnvelope,
  ].some((v) => v !== undefined && v !== null && v !== '');
  const shouldAutoPrune =
    prune !== undefined && prune !== null && prune !== ''
      ? parseStrictBoolean(prune, 'prune')
      : hasV13Flag || harvested.sortedBranches.length > 0;

  let pruneResult = null;
  if (shouldAutoPrune) {
    pruneResult = pruneRoundCore({
      cwd: resolvedCwd,
      topic: topicId,
      round: numRound,
      winner: normWinner,
      complementary: compIds,
      dryRun: false,
    });
  }

  // Resolve orthogonal `dataParent` & `dataPipeline` axis
  const methodManifestAbs = path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId, 'manifest.json');
  let methodManifest = null;
  const mmStat = safeLstat(methodManifestAbs);
  if (mmStat && !mmStat.isSymbolicLink() && mmStat.isFile()) {
    try {
      const mm = JSON.parse(fs.readFileSync(methodManifestAbs, 'utf8'));
      if (isPlainObject(mm)) methodManifest = sanitizePlainObject(mm);
    } catch {
      /* ignore optional manifest.json parse */
    }
  }

  const rawPipelineStr = String(dataPipeline || methodManifest?.dataPipeline || '').trim();
  let normDataParent = 'R0';
  if (dataParent !== undefined && dataParent !== null && String(dataParent).trim() !== '') {
    normDataParent = normalizeDataParentRef(dataParent, numRound);
  } else if (methodManifest?.dataParent !== undefined && methodManifest?.dataParent !== null && String(methodManifest.dataParent).trim() !== '') {
    normDataParent = normalizeDataParentRef(methodManifest.dataParent, numRound);
  } else if (rawPipelineStr) {
    const relPipeMatch = /\.\.\/(r\d{1,2})\//i.exec(rawPipelineStr);
    if (/^(?:v0|v0-base|base_pipeline)/i.test(rawPipelineStr)) {
      normDataParent = 'R0';
    } else if (relPipeMatch) {
      normDataParent = normalizeDataParentRef(relPipeMatch[1], numRound);
    } else if (rawPipelineStr.startsWith('./') || /data_pipeline/i.test(rawPipelineStr)) {
      normDataParent = roundId;
    }
  } else if (normModality === 'data-pipeline') {
    normDataParent = roundId;
  } else if (normParent !== 'R0') {
    const parentRec = existingRounds.find((r) => r.roundId === normParent);
    normDataParent = parentRec?.dataParent ? String(parentRec.dataParent) : 'R0';
  }

  const effectiveDataPipeline =
    rawPipelineStr ||
    (normDataParent === 'R0'
      ? 'v0'
      : normDataParent === roundId
        ? './data_pipeline.py'
        : `../${normDataParent}/data_pipeline.py`);

  const methodRelPath = `./methods/${roundId}`;
  const workspaceMethodPath = `work/topics/${topicId}/methods/${roundId}`;
  const now = new Date().toISOString();

  const prevProtocolRev = Number(bb.protocolRevision || 1);
  const nextProtocolRevision = normRoundMode === 'correction' ? prevProtocolRev + 1 : prevProtocolRev;
  const groupId = `g${nextProtocolRevision}`;

  const resolveOptBridgeBool = (paramVal, flagName, metricKey) => {
    if (paramVal !== undefined && paramVal !== null && paramVal !== '') {
      return parseStrictBoolean(paramVal, flagName);
    }
    if (typeof parsedMetrics?.[metricKey] === 'boolean') return parsedMetrics[metricKey];
    if (typeof diskMetrics?.[metricKey] === 'boolean') return diskMetrics[metricKey];
    return undefined;
  };
  const b1AntiShortcut =
    resolveOptBridgeBool(antiShortcutVerified ?? q2AntiShortcutVerified, 'anti-shortcut-verified', 'antiShortcutVerified') ??
    resolveOptBridgeBool(undefined, 'q2-anti-shortcut-verified', 'q2AntiShortcutVerified');
  const b2E1Verified = resolveOptBridgeBool(e1EnhancedBaselineVerified, 'e1-enhanced-baseline-verified', 'e1EnhancedBaselineVerified');
  const b3A2Verified = resolveOptBridgeBool(a2IsoCapacityAblationVerified, 'a2-iso-capacity-ablation-verified', 'a2IsoCapacityAblationVerified');
  const b3A3Clean = resolveOptBridgeBool(a3CollateralClean, 'a3-collateral-clean', 'a3CollateralClean');
  const b5E2Verified = resolveOptBridgeBool(e2LifecycleCostVerified, 'e2-lifecycle-cost-verified', 'e2LifecycleCostVerified');
  const b6R2Verified = resolveOptBridgeBool(r2ReversalBoundaryVerified, 'r2-reversal-boundary-verified', 'r2ReversalBoundaryVerified');
  const explicitBridgesList = [
    ...parseCsvList(bridgesVerified),
    ...(Array.isArray(parsedMetrics?.bridgesVerified) ? parsedMetrics.bridgesVerified.map(String) : []),
  ].filter((x) => x && !FORBIDDEN_OBJECT_KEYS.has(x));

  const roundEntry = {
    topicId,
    round: numRound,
    roundId,
    roundMode: normRoundMode,
    protocolRevision: nextProtocolRevision,
    groupId,
    selectedBranch: normWinner || (harvested.sortedBranches.length === 1 ? harvested.sortedBranches[0] : 'b1'),
    complementary: compIds,
    layer: normLayer,
    operator: normOperator,
    donors: donorList,
    costRational: parsedCost.str,
    parent: normParent,
    dataParent: normDataParent,
    dataPipeline: effectiveDataPipeline,
    site: normSite,
    modality: normModality,
    kind: normKind,
    beatSota: boolBeatSota,
    primaryMetric,
    metrics: parsedMetrics,
    ...(b1AntiShortcut !== undefined ? { antiShortcutVerified: b1AntiShortcut } : {}),
    ...(b2E1Verified !== undefined ? { e1EnhancedBaselineVerified: b2E1Verified } : {}),
    ...(b3A2Verified !== undefined ? { a2IsoCapacityAblationVerified: b3A2Verified } : {}),
    ...(b3A3Clean !== undefined ? { a3CollateralClean: b3A3Clean } : {}),
    ...(b5E2Verified !== undefined ? { e2LifecycleCostVerified: b5E2Verified } : {}),
    ...(b6R2Verified !== undefined ? { r2ReversalBoundaryVerified: b6R2Verified } : {}),
    ...(explicitBridgesList.length > 0 ? { bridgesVerified: explicitBridgesList } : {}),
    methodPath: methodRelPath,
    workspaceMethodPath,
    rawMetricsPath: `work/experiments/${topicId}/${roundId}/raw/metrics.json`,
    summary: cleanSummary,
    deadEnd: cleanDeadEnd || null,
    ...(!shouldAutoPrune && prune === undefined ? { legacyV12Unpruned: true } : {}),
    timestamp: now,
  };

  fs.appendFileSync(roundsFilePath(resolvedCwd, topicId), JSON.stringify(roundEntry) + '\n', 'utf8');

  // Append full candidate DAG lineage (`candidates.jsonl`, retaining eliminated/pruned branches!) & `events.jsonl`
  const candFile = candidatesFilePath(resolvedCwd, topicId);
  const evFile = eventsFilePath(resolvedCwd, topicId);
  const onDiskRawRel = `work/experiments/${topicId}/${roundId}/raw/metrics.json`;
  const hasRawOnDisk = fs.existsSync(path.join(resolvedCwd, 'work', 'experiments', topicId, roundId, 'raw', 'metrics.json'));

  if (harvested.branchRecords.length > 0) {
    for (const bRec of harvested.branchRecords) {
      const isWin = normWinner && normWinner !== 'none' ? bRec.branchId === normWinner : false;
      const isComp = compIds.includes(bRec.branchId);
      const bStatus = isWin ? 'WINNER' : isComp ? 'COMPLEMENTARY' : 'ELIMINATED';
      const bScore = isWin && primaryMetric !== null ? primaryMetric : bRec.primaryMetric;
      const effLayer = bRec.layer || (isWin ? normLayer : 'L3');
      const effOp = bRec.operator || (isWin ? normOperator : 'local_mutation');
      const effMod = bRec.modality || (isWin ? normModality : 'code-plugin');
      const effSite = bRec.site || normSite;
      const effParent = bRec.parent || (isWin ? normParent : 'R0');
      const effDonors = Array.isArray(bRec.donors) ? bRec.donors : isWin ? donorList : [];
      const candObj = {
        candidateId: `${topicId}-${roundId}-${bRec.branchId}`,
        topicId,
        round: numRound,
        roundId,
        branchId: bRec.branchId,
        roundMode: normRoundMode,
        protocolRevision: nextProtocolRevision,
        groupId,
        layer: effLayer,
        operator: effOp,
        modality: effMod,
        site: effSite,
        parent: effParent,
        dataParent: bRec.dataParent || normDataParent,
        donors: effDonors,
        hypothesis: bRec.hypothesis || cleanSummary,
        counterfactual: bRec.counterfactual || '',
        primaryMetric: bScore,
        metrics: isWin ? parsedMetrics : bRec.metrics,
        beatSota: isWin ? boolBeatSota : false,
        status: bStatus,
        prunedCode: !isWin,
        timestamp: now,
      };
      fs.appendFileSync(candFile, JSON.stringify(candObj) + '\n', 'utf8');

      if (typeof bScore === 'number' && Number.isFinite(bScore)) {
        const evObj = {
          eventId: `${topicId}-${roundId}-${bRec.branchId}`,
          topicId,
          round: numRound,
          roundId,
          branchId: bRec.branchId,
          roundMode: normRoundMode,
          protocolRevision: nextProtocolRevision,
          groupId,
          source: 'real',
          status: 'completed',
          axis: effMod === 'data-pipeline' ? 'data' : 'algorithm',
          modality: effMod,
          site: effSite,
          operator: effOp,
          parent: effParent,
          parentType: effParent === 'R0' ? 'baseline' : effDonors.length > 0 ? 'crossover-donor' : 'champion',
          donors: effDonors,
          costNum: parsedCost.num.toString(),
          costDen: parsedCost.den.toString(),
          costRational: parsedCost.str,
          costTier: deriveCostTier(parsedCost),
          score: bScore,
          beatSota: isWin ? boolBeatSota : false,
          evidenceRefs: hasRawOnDisk ? [onDiskRawRel] : [],
          timestamp: now,
        };
        fs.appendFileSync(evFile, JSON.stringify(evObj) + '\n', 'utf8');
      }
    }
  } else {
    const singleBranchId = normWinner && normWinner !== 'none' ? normWinner : 'b1';
    fs.appendFileSync(
      candFile,
      JSON.stringify({
        candidateId: `${topicId}-${roundId}-${singleBranchId}`,
        topicId,
        round: numRound,
        roundId,
        branchId: singleBranchId,
        roundMode: normRoundMode,
        protocolRevision: nextProtocolRevision,
        groupId,
        layer: normLayer,
        operator: normOperator,
        modality: normModality,
        site: normSite,
        parent: normParent,
        dataParent: normDataParent,
        donors: donorList,
        hypothesis: cleanSummary,
        primaryMetric,
        metrics: parsedMetrics,
        beatSota: boolBeatSota,
        status: cleanDeadEnd ? 'ELIMINATED' : 'WINNER',
        prunedCode: false,
        timestamp: now,
      }) + '\n',
      'utf8'
    );
    if (typeof primaryMetric === 'number' && Number.isFinite(primaryMetric)) {
      fs.appendFileSync(
        evFile,
        JSON.stringify({
          eventId: `${topicId}-${roundId}-${singleBranchId}`,
          topicId,
          round: numRound,
          roundId,
          branchId: singleBranchId,
          roundMode: normRoundMode,
          protocolRevision: nextProtocolRevision,
          groupId,
          source: 'real',
          status: 'completed',
          axis: normModality === 'data-pipeline' ? 'data' : 'algorithm',
          modality: normModality,
          site: normSite,
          operator: normOperator,
          parent: normParent,
          parentType: normParent === 'R0' ? 'baseline' : donorList.length > 0 ? 'crossover-donor' : 'champion',
          donors: donorList,
          costNum: parsedCost.num.toString(),
          costDen: parsedCost.den.toString(),
          costRational: parsedCost.str,
          costTier: deriveCostTier(parsedCost),
          score: primaryMetric,
          beatSota: boolBeatSota,
          evidenceRefs: hasRawOnDisk ? [onDiskRawRel] : [],
          timestamp: now,
        }) + '\n',
        'utf8'
      );
    }
  }

  // Update `blackboard.json` O(1) snapshot
  const siteTracker = Object.create(null);
  if (isPlainObject(bb.siteTracker)) {
    for (const [k, v] of Object.entries(bb.siteTracker)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && isPlainObject(v)) siteTracker[k] = { ...v };
    }
  }
  const prevSite = siteTracker[normSite] || {
    tries: 0,
    nonSotaTries: 0,
    beatSotaCount: 0,
    status: 'ACTIVE',
    rounds: [],
  };
  const countSearchTry = normRoundMode === 'search';
  const nextSite = {
    tries: (Number(prevSite.tries) || 0) + (countSearchTry ? 1 : 0),
    nonSotaTries: (Number(prevSite.nonSotaTries) || 0) + (countSearchTry && !boolBeatSota ? 1 : 0),
    beatSotaCount: (Number(prevSite.beatSotaCount) || 0) + (boolBeatSota ? 1 : 0),
    status: prevSite.status === 'EXHAUSTED' ? 'EXHAUSTED' : 'ACTIVE',
    rounds: [...(Array.isArray(prevSite.rounds) ? prevSite.rounds : []), roundId],
  };

  const roundWarnings = [...preRoundWarnings];
  if (nextSite.nonSotaTries >= 3 && nextSite.beatSotaCount === 0) {
    nextSite.status = 'EXHAUSTED';
    roundWarnings.push(
      `SITE_EXHAUSTED: Intervention site "${normSite}" has ${nextSite.nonSotaTries} unsuccessful attempts without beating open-source SOTA — switch to an orthogonal site!`
    );
  }
  siteTracker[normSite] = nextSite;

  // 3-Mode `stagnationCounter` (`evidence` & `correction` freeze patience counter!)
  let minSignificantDelta = 0.005;
  if (fs.existsSync(budgetFilePath(resolvedCwd))) {
    try {
      const bObj = JSON.parse(fs.readFileSync(budgetFilePath(resolvedCwd), 'utf8'));
      if (Number.isFinite(Number(bObj?.convergence?.minSignificantDelta))) {
        minSignificantDelta = Number(bObj.convergence.minSignificantDelta);
      }
    } catch {
      /* fallback 0.005 */
    }
  }

  let nextStagnationCounter = Number(bb.stagnationCounter || 0);
  if (normRoundMode === 'correction') {
    nextStagnationCounter = 0;
  } else if (normRoundMode === 'search') {
    const prevChampMetric =
      isPlainObject(bb.champion) && typeof bb.champion.primaryMetric === 'number' ? bb.champion.primaryMetric : null;
    const improvedOverChamp =
      prevChampMetric !== null && primaryMetric !== null
        ? higherIsBetter
          ? primaryMetric - prevChampMetric >= minSignificantDelta
          : prevChampMetric - primaryMetric >= minSignificantDelta
        : false;
    const firstTimeBeatSota = boolBeatSota && !Boolean(bb.evidenceChecklist?.beatSota);
    if ((prevChampMetric === null && boolBeatSota) || firstTimeBeatSota || improvedOverChamp) {
      nextStagnationCounter = 0;
    } else {
      nextStagnationCounter += 1;
    }
    if (nextStagnationCounter >= 3) {
      roundWarnings.push(
        `STAGNATION_PATIENCE_REACHED: ${nextStagnationCounter} consecutive search rounds without significant gain — allocate a novel_exploration slot in the next round!`
      );
    }
  }

  // Champion maintenance: never let degraded rounds, dead-ends, `winner=none`, or ablation/stress/scaling sweeps clobber best round!
  let nextChampion = isPlainObject(bb.champion) ? { ...bb.champion } : null;
  const canCompeteForChampion =
    !cleanDeadEnd &&
    !unfairGainDetected &&
    normWinner !== 'none' &&
    (harvested.sortedBranches.length === 0 || Boolean(normWinner)) &&
    (['explore', 'lean-down', 'multiseed'].includes(normKind) || normRoundMode === 'correction');
  if (canCompeteForChampion) {
    const candidateChampion = {
      round: numRound,
      roundId,
      selectedBranch: roundEntry.selectedBranch,
      groupId,
      protocolRevision: nextProtocolRevision,
      parent: normParent,
      dataParent: normDataParent,
      dataPipeline: effectiveDataPipeline,
      methodPath: methodRelPath,
      workspaceMethodPath,
      configPath: `${workspaceMethodPath}/config.json`,
      site: normSite,
      modality: normModality,
      operator: normOperator,
      kind: normKind,
      beatSota: boolBeatSota,
      primaryMetric,
      metrics: parsedMetrics,
      summary: cleanSummary,
      ...(pruningReport?.essentialComponents?.length ? { components: pruningReport.essentialComponents } : {}),
    };

    if (!nextChampion || normRoundMode === 'correction') {
      nextChampion = candidateChampion;
    } else if (boolBeatSota && !nextChampion.beatSota) {
      nextChampion = candidateChampion;
    } else if (!boolBeatSota && nextChampion.beatSota) {
      // Never overwrite a SOTA-beating champion with a non-SOTA round
    } else if (primaryMetric !== null && typeof nextChampion.primaryMetric === 'number') {
      const tolMargin = normKind === 'lean-down' ? effOccamTol : 0;
      const allowTieUpdate = normKind === 'lean-down' || normKind === 'multiseed';
      const isBetter = higherIsBetter
        ? allowTieUpdate
          ? primaryMetric >= nextChampion.primaryMetric - tolMargin
          : primaryMetric > nextChampion.primaryMetric
        : allowTieUpdate
          ? primaryMetric <= nextChampion.primaryMetric + tolMargin
          : primaryMetric < nextChampion.primaryMetric;
      if (isBetter) {
        nextChampion = candidateChampion;
      } else if (normKind === 'multiseed' && boolBeatSota) {
        nextChampion = {
          ...nextChampion,
          multiseedRoundId: roundId,
          multiseedMetrics: parsedMetrics,
        };
      }
    }
  }

  // Update Complementary Archive (`<= 6` empirical donor pool)
  const slug = pluginSlug();
  let compArchive = Array.isArray(bb.complementaryArchive)
    ? bb.complementaryArchive.filter(isPlainObject).map(sanitizePlainObject)
    : [];
  for (const cId of compIds) {
    const cRec = harvested.branchRecords.find((b) => b.branchId === cId);
    const donorId = `${topicId}-${roundId}-${cId}`;
    compArchive = compArchive.filter((d) => d.donorId !== donorId);
    compArchive.push({
      donorId,
      topicId,
      round: numRound,
      roundId,
      branchId: cId,
      donorPath: `.${slug}/memory/topics/${topicId}/donors/${donorId}`,
      site: cRec?.site || normSite,
      modality: cRec?.modality || normModality,
      operator: cRec?.operator || normOperator,
      primaryMetric: cRec?.primaryMetric ?? null,
      metrics: cRec?.metrics || null,
      addedAt: now,
    });
  }
  if (compArchive.length > MAX_COMPLEMENTARY_POOL_SIZE) {
    compArchive = compArchive.slice(-MAX_COMPLEMENTARY_POOL_SIZE);
  }

  // Dual-track transition (`explore-sites` -> `paper-evidence`) & `evidenceChecklist`
  const checklist = {
    ...(isPlainObject(bb.evidenceChecklist) ? sanitizePlainObject(bb.evidenceChecklist) : {}),
    beatSota: Boolean(bb.evidenceChecklist?.beatSota),
    leanDown: Boolean(bb.evidenceChecklist?.leanDown),
    ablation: Boolean(bb.evidenceChecklist?.ablation),
    stress: Boolean(bb.evidenceChecklist?.stress),
    scaling: Boolean(bb.evidenceChecklist?.scaling),
    multiseed: Boolean(bb.evidenceChecklist?.multiseed),
  };
  let nextTrack = bb.currentTrack || 'explore-sites';
  if (boolBeatSota) {
    checklist.beatSota = true;
    if (nextTrack === 'explore-sites') {
      nextTrack = 'paper-evidence';
    }
  }
  if (normKind === 'lean-down') {
    checklist.leanDown = true;
    checklist.componentPruned = true;
  }
  if (pruningReport) bb.pruningReport = pruningReport;
  if (claimAblationEval) {
    bb.claimAblationSummary = {
      roundId,
      claimCount: claimAblationEval.claimCount,
      variantCount: claimAblationEval.variantCount,
      weakClaims: claimAblationEval.weakClaims,
      betterDesignCandidates: claimAblationEval.betterDesignCandidates,
    };
  }
  if (pruningReport && parseStrictBoolean(requestPruningDecision, 'request-pruning-decision', false)) {
    const recB = pruningReport.recommendedBranch;
    const peakB = pruningReport.peakScoreBranch;
    pruningDecisionInfo = requestOrRecordDecision({
      cwd: resolvedCwd,
      kind: 'PRUNING_CHAMPION_SELECTION',
      topicId,
      roundId,
      recommended: 'A',
      title: `课题 ${topicId} 写论文前全组件剪枝完成，请确认最终精简主分支`,
      originalPlan: '基于探索期叠加的全部组件直接推进多随机种子主实验与正式消融表',
      empiricalFinding: `已完成全组件剥离与联合精简比拼：推荐分支 ${recB.branchId}（主指标 ${recB.primaryMetric}，剔除累赘/冗余组件 ${pruningReport.prunedComponentIds.length} 项，保留核心组件 ${pruningReport.essentialComponents.length} 项）`,
      context: {
        recommendedBranchId: recB.branchId,
        recommendedBranchLabel: `${recB.branchId}: ${recB.primaryMetric}`,
        peakBranchId: peakB?.branchId || recB.branchId,
        peakBranchLabel: peakB ? `${peakB.branchId}: ${peakB.primaryMetric}` : '',
        prunedComponentIds: pruningReport.prunedComponentIds,
      },
      throwOnLock: false,
    });
  }
  if (normKind === 'ablation') checklist.ablation = true;
  if (normKind === 'stress') checklist.stress = true;
  if (normKind === 'scaling') checklist.scaling = true;
  if (normKind === 'multiseed') checklist.multiseed = true;
  if (checklistItems !== undefined && checklistItems !== null && checklistItems !== '') {
    for (const cKey of parseCsvList(checklistItems)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(cKey)) checklist[cKey] = true;
    }
  }
  if (b1AntiShortcut === true) {
    checklist.shortcutProbeQ2 = true;
    checklist.q2AntiShortcutVerified = true;
  }
  if (b2E1Verified === true) {
    checklist.enhancedBaselineParity = true;
    checklist.e1EnhancedBaselineVerified = true;
  }
  if (b3A2Verified === true) {
    checklist.a2IsoCapacityAblationVerified = true;
    if (b3A3Clean !== false) checklist.isoCapacityAblation = true;
  }
  if (b3A3Clean !== undefined) {
    checklist.a3CollateralClean = b3A3Clean;
    if (b3A3Clean === true) {
      checklist.rareSubgroupCollateral = true;
      if (b3A2Verified === true) checklist.matchedRandomControl = true;
    }
  }
  if (b5E2Verified === true) {
    checklist.lifecycleCostFairness = true;
    checklist.e2LifecycleCostVerified = true;
  }
  if (b6R2Verified === true) {
    checklist.reversalBoundary = true;
    checklist.r2ReversalBoundaryVerified = true;
  }
  for (const bId of explicitBridgesList) {
    checklist[bId] = true;
  }

  // Dead-end blacklist tracking
  const deadEndList = Array.isArray(bb.deadEndBlacklist) ? [...bb.deadEndBlacklist] : [];
  if (cleanDeadEnd) {
    deadEndList.push({
      topicId,
      round: numRound,
      roundId,
      site: normSite,
      summary: cleanSummary,
      reason: cleanDeadEnd,
    });
  } else if (
    nextSite.status === 'EXHAUSTED' &&
    !deadEndList.some((d) => d.site === normSite && /exhausted/i.test(String(d.reason || '')))
  ) {
    deadEndList.push({
      topicId,
      round: numRound,
      roundId,
      site: normSite,
      summary: cleanSummary,
      reason: `Site "${normSite}" exhausted after ${nextSite.nonSotaTries} attempts without beating open-source SOTA`,
    });
  }

  const completedRounds = existingRounds.length + 1;
  const allTopicRounds = [...existingRounds, roundEntry];
  const searchRoundsNow = countSearchOptimizationRounds(allTopicRounds);
  const effMaxOptNow = Math.max(
    1,
    Math.floor(Number(bb.maxOptRoundsPerTopic ?? portfolio.maxOptRoundsPerTopic ?? project.maxOptRoundsPerTopic ?? PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic) || 4)
  );
  const hasExplicitOptCapNow = (bb.maxOptRoundsPerTopic ?? portfolio.maxOptRoundsPerTopic ?? project.maxOptRoundsPerTopic) != null;
  let recommendedNextFocus = '';
  if (completedRounds >= roundsPerTopic) {
    recommendedNextFocus = 'All rounds completed: run novelty-check (final) and memory conclude-topic.';
  } else if (nextTrack === 'paper-evidence') {
    if (!checklist.leanDown) recommendedNextFocus = 'RUN_LEAN_DOWN: compress latency/memory overhead and prune weak branches.';
    else if (!checklist.ablation) recommendedNextFocus = 'RUN_ABLATION: strip core components one-by-one via config-override.';
    else if (!checklist.stress) recommendedNextFocus = 'RUN_STRESS_TEST: evaluate high-skew, OOD, or adaptive attack boundary.';
    else if (!checklist.scaling) recommendedNextFocus = 'RUN_SCALING_SENSITIVITY: sweep hyperparameter sensitivity and scale curve.';
    else if (!checklist.multiseed) recommendedNextFocus = 'RUN_MULTISEED: lock >=3 random seeds on final champion.';
    else recommendedNextFocus = 'EVIDENCE_COMPLETE: verify final multiseed and clean-room reproduction.';
  } else if (hasExplicitOptCapNow && searchRoundsNow >= effMaxOptNow) {
    recommendedNextFocus = `OPT_CAP_REACHED (${searchRoundsNow}/${effMaxOptNow} search rounds): run memory conclude-topic --topic ${topicId} --early-reason OPT_CAP_REACHED.`;
  } else if (nextSite.status === 'EXHAUSTED') {
    recommendedNextFocus = `SWITCH_ORTHOGONAL_SITE: site "${normSite}" is EXHAUSTED; diagnose dev buckets and attack an orthogonal site.`;
  } else {
    recommendedNextFocus = 'EXPLORE_SITES: iterate on dev-split bottleneck toward beating all open-source SOTA baselines.';
  }

  const mergedWarnings = [...(Array.isArray(bb.warnings) ? bb.warnings : [])];
  for (const w of roundWarnings) {
    if (!mergedWarnings.includes(w)) mergedWarnings.push(w);
  }

  // Single-writer versioned `experience-board.md` publication
  let expPublication = null;
  if (parsedExpItems !== null || hasV13Flag || harvested.sortedBranches.length > 0) {
    const autoItems =
      parsedExpItems !== null
        ? parsedExpItems
        : hasRawOnDisk
          ? [
              {
                status: cleanDeadEnd ? 'challenged' : 'supported',
                factKind: 'measured',
                scope: `${normModality} @ ${normSite} (${groupId})`,
                claim:
                  cleanSummary ||
                  `Round ${roundId} (${normRoundMode}) observed primaryMetric=${primaryMetric ?? 'n/a'} on ${normSite}.`,
                evidenceRefs: [onDiskRawRel],
              },
            ]
          : [
              {
                status: 'unverified',
                factKind: 'measured',
                scope: `${normModality} @ ${normSite} (${groupId})`,
                claim:
                  cleanSummary ||
                  `Round ${roundId} (${normRoundMode}) recorded primaryMetric=${primaryMetric ?? 'n/a'} on ${normSite}.`,
                evidenceRefs: [],
              },
            ];
    expPublication = publishExperienceBoard({
      resolvedCwd,
      topicId,
      roundId,
      prevRevision: Number(bb.experienceRevision || 0),
      champion: nextChampion,
      complementaryArchive: compArchive,
      newItems: autoItems,
    });
  }

  bb.completedRounds = completedRounds;
  bb.currentTrack = nextTrack;
  bb.roundMode = normRoundMode;
  bb.protocolRevision = nextProtocolRevision;
  bb.groupId = groupId;
  bb.stagnationCounter = nextStagnationCounter;
  bb.contributionType = normContribType;
  bb.champion = nextChampion;
  bb.complementaryArchive = compArchive;
  if (expPublication) {
    bb.experienceRevision = expPublication.experienceRevision;
    bb.experienceSha256 = expPublication.experienceSha256;
  }
  bb.siteTracker = siteTracker;
  bb.deadEndBlacklist = deadEndList;
  bb.evidenceChecklist = checklist;
  bb.warnings = mergedWarnings;
  bb.searchRoundsCompleted = searchRoundsNow;
  const baseDataForRound =
    readJsonPlainOptional(baselinesFilePath(resolvedCwd, topicId), 'BASELINES_JSON', 'baselines.json') || {};
  const explorationAdvisor = computeExplorationBalanceAdvisor({
    topicId,
    blackboard: bb,
    rounds: allTopicRounds,
    candidates: readTopicCandidatesJsonlSafe(resolvedCwd, topicId),
    portfolio,
    baselines: baseDataForRound,
    project,
  });
  bb.recommendedNextFocus =
    explorationAdvisor.recommendedAxis === 'PARADIGM_ARCHITECTURE_ESCAPE'
      ? `PARADIGM_ARCHITECTURE_ESCAPE: consecutive ${explorationAdvisor.signals.consecutiveSameFamilyStagnantTopics} topics stalled on family "${explorationAdvisor.signals.paradigmFamily}"; run brainstorm --scope paradigm and conclude-topic --early-reason FRAMEWORK_ESCAPE.`
      : hasExplicitOptCapNow && searchRoundsNow >= effMaxOptNow && nextTrack !== 'paper-evidence'
        ? recommendedNextFocus
        : nextStagnationCounter >= 3 && nextTrack !== 'paper-evidence'
          ? `NOVEL_EXPLORATION_REQUIRED: ${nextStagnationCounter} stagnant search rounds; allocate a novel_exploration branch on an orthogonal L1..L4 layer.`
          : recommendedNextFocus;
  const snapAfterRound = buildTopicThinkingAndRadarSnapshot({
    canonicalCwd: resolvedCwd,
    slug,
    portfolio,
    topicId,
    bb,
    rounds: allTopicRounds,
    baseData: baseDataForRound,
    contributionType: normContribType || '',
  });
  bb.thinkingMode = snapAfterRound.thinkingMode;
  bb.explorationAdvisor = {
    ...explorationAdvisor,
    thinkingMode: snapAfterRound.thinkingMode,
    thinkingGearShift: snapAfterRound.thinkingGearShift,
    sixBridgeRadar: snapAfterRound.sixBridgeRadar,
  };
  bb.updatedAt = now;
  atomicWriteJson(bbPath, bb);

  // Round-Seal Hard Immutability Lock: immediately seal `work/topics/<T>/methods/rXX` in `project.json`!
  if (project.mode !== 'fast-track') {
    fs.mkdirSync(path.join(resolvedCwd, 'work', 'topics', topicId, 'methods', roundId), { recursive: true });
  }
  const latestProj = pruningDecisionInfo
    ? readJsonPlainOptional(projPath, 'PROJECT_JSON', 'project.json') || project
    : project;
  const sealedSet = new Set(Array.isArray(latestProj.sealedPaths) ? latestProj.sealedPaths : []);
  sealedSet.add(workspaceMethodPath);
  latestProj.sealedPaths = [...sealedSet];
  latestProj.updatedAt = now;
  atomicWriteJson(projPath, latestProj);
  writeDecisionGovernanceSeal(resolvedCwd, latestProj, pluginSlug());

  // Sync `completedRounds` & `beatSota` in `portfolio.json`
  if (Array.isArray(portfolio.topics)) {
    const tObj = portfolio.topics.find((t) => t.topicId === topicId);
    if (tObj) {
      tObj.completedRounds = completedRounds;
      tObj.searchRoundsCompleted = searchRoundsNow;
      tObj.beatSota = Boolean(checklist.beatSota || nextChampion?.beatSota);
    }
    portfolio.updatedAt = now;
    atomicWriteJson(portPath, portfolio);
  }

  return attachLivePortalMeta(
    {
      ok: true,
      topicId,
      round: numRound,
      roundId,
      roundMode: normRoundMode,
      searchRoundsCompleted: searchRoundsNow,
      protocolRevision: nextProtocolRevision,
      groupId,
      stagnationCounter: nextStagnationCounter,
      sealedPath: workspaceMethodPath,
      currentTrack: nextTrack,
      thinkingMode: snapAfterRound.thinkingMode,
      thinkingGearShift: snapAfterRound.thinkingGearShift,
      sixBridgeRadar: snapAfterRound.sixBridgeRadar,
      champion: nextChampion,
      complementaryArchive: compArchive,
      experienceRevision: bb.experienceRevision ?? 0,
      experienceSha256: bb.experienceSha256 ?? null,
      experienceBoard: expPublication,
      pruneResult,
      ...(pruningReport ? { pruningReport } : {}),
      ...(pruningDecisionInfo
        ? {
            pruningDecision: pruningDecisionInfo,
            decisionId: pruningDecisionInfo.decisionId,
            decisionStatus: pruningDecisionInfo.status,
            userDecisionRequired: Boolean(pruningDecisionInfo.userDecisionRequired),
            pendingUserDecision: pruningDecisionInfo.pendingUserDecision || null,
          }
        : {}),
      ...(claimAblationEval ? { claimAblationPlan: claimAblationEval } : {}),
      siteStatus: nextSite,
      evidenceChecklist: checklist,
      warnings: roundWarnings,
      recommendedNextFocus: bb.recommendedNextFocus,
      explorationAdvisor: bb.explorationAdvisor,
      blackboard: bb,
    },
    resolvedCwd,
    topicId
  );
}

function bottleneckRelevanceScore(candidateBottleneck, exposedTokens) {
  const target = String(candidateBottleneck || '').toLowerCase().trim();
  if (!target) return 0;
  let hits = 0;
  for (const tok of exposedTokens) {
    if (tok.length >= 3 && target.includes(tok)) hits++;
  }
  return hits > 0 ? 20 + hits : 5;
}

export function memoryConcludeTopic({
  cwd = process.cwd(),
  topic,
  reproPassed,
  noveltyClear,
  earlyReason = 'NONE',
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const slug = pluginSlug();
  assertUserGovernanceClear(resolvedCwd, slug);
  const { project, portfolio, projPath, portPath } = readOrEnsureProjectAndPortfolio(resolvedCwd, topic || 'T1');
  const topicId = validateTopicId(topic || portfolio.activeTopic || project.activeTopic || 'T1');
  const bbPath = blackboardFilePath(resolvedCwd, topicId);
  const bb = readJsonPlainOrThrow(bbPath, 'BLACKBOARD_JSON', 'blackboard.json');

  const normEarly = String(earlyReason || 'NONE').trim().toUpperCase();
  if (!VALID_EARLY_REASONS.has(normEarly)) {
    throw makeError(
      'INVALID_EARLY_REASON',
      `--early-reason must be NONE, OPT_CAP_REACHED, FRAMEWORK_ESCAPE, ORACLE_NO_HEADROOM, ALL_MECHANISMS_COLLIDED, MISSING_REQUIRED_HARDWARE, or VERIFIED_DEAD_END (got "${earlyReason}").`
    );
  }

  if (normEarly === 'VERIFIED_DEAD_END') {
    assertVerifiedEarlyStop(resolvedCwd, topicId, bb);
  }

  const roundsPerTopic = Number(bb.roundsPerTopic || portfolio.roundsPerTopic || project.roundsPerTopic || 10);
  const completedRounds = Number(bb.completedRounds || 0);
  const topicRounds = readTopicRoundsJsonl(resolvedCwd, topicId);
  const searchRoundsCompleted = countSearchOptimizationRounds(topicRounds);
  const rawExplicitOptCap = bb.maxOptRoundsPerTopic ?? portfolio.maxOptRoundsPerTopic ?? project.maxOptRoundsPerTopic;
  const maxOptRoundsPerTopic = Math.max(
    1,
    Math.floor(Number(rawExplicitOptCap ?? PARADIGM_ESCAPE_DEFAULTS.maxOptRoundsPerTopic) || 4)
  );
  const beatSotaNow = Boolean(bb.evidenceChecklist?.beatSota || bb.champion?.beatSota);
  const reachedExplicitOptCap = rawExplicitOptCap != null && !beatSotaNow && searchRoundsCompleted >= maxOptRoundsPerTopic;

  if (normEarly === 'OPT_CAP_REACHED' && searchRoundsCompleted < maxOptRoundsPerTopic) {
    throw makeError(
      'PREMATURE_TOPIC_CONCLUSION',
      `Cannot conclude topic "${topicId}" with --early-reason OPT_CAP_REACHED at ${searchRoundsCompleted}/${maxOptRoundsPerTopic} search optimization rounds.`
    );
  }

  if (normEarly === 'NONE' && completedRounds < roundsPerTopic && !reachedExplicitOptCap) {
    throw makeError(
      'PREMATURE_TOPIC_CONCLUSION',
      `Cannot conclude topic "${topicId}" at round ${completedRounds}/${roundsPerTopic} when --early-reason is NONE. Complete all ${roundsPerTopic} rounds (or ${maxOptRoundsPerTopic} search optimization rounds via --early-reason OPT_CAP_REACHED) first!`
    );
  }

  const boolRepro =
    reproPassed !== undefined && reproPassed !== null && reproPassed !== ''
      ? parseStrictBoolean(reproPassed, 'repro-passed')
      : Boolean(bb.reproPassed);
  const defaultNoveltyOk = ['CLEAR', 'OVERLAP_ADDED_BASELINE'].includes(String(bb.noveltyStatus?.latest || ''));
  const boolNovelty =
    noveltyClear !== undefined && noveltyClear !== null && noveltyClear !== ''
      ? parseStrictBoolean(noveltyClear, 'novelty-clear')
      : defaultNoveltyOk;

  const cl = bb.evidenceChecklist || {};
  let isSucceeded = false;
  if (normEarly === 'NONE') {
    if (bb.contributionType) {
      const adaptive = evaluateAdaptiveChecklist({
        contributionType: bb.contributionType,
        checklist: cl,
        noveltyStatus: { latest: boolNovelty ? 'CLEAR' : 'NONE' },
        reproPassed: boolRepro,
        champion: bb.champion,
      });
      isSucceeded = adaptive.readyForSucceeded;
    } else {
      isSucceeded =
        Boolean(cl.multiseed) &&
        Boolean(cl.ablation) &&
        Boolean(cl.beatSota) &&
        boolRepro &&
        boolNovelty;
    }
  }

  let preDiag = inspectParadigmStagnationAcrossTopics({
    portfolio,
    currentTopicId: topicId,
    currentBlackboard: { ...bb, status: isSucceeded ? 'SUCCEEDED' : 'PIVOTED_AFTER_OPT_CAP' },
    currentRounds: topicRounds,
  });
  const hasCeilingOnConclude =
    normEarly === 'ORACLE_NO_HEADROOM' ||
    (typeof bb.oracleHeadroom === 'number' && Number.isFinite(bb.oracleHeadroom) && bb.oracleHeadroom <= 0);
  const triggeredFrameworkEscape =
    !isSucceeded &&
    !hasCeilingOnConclude &&
    (normEarly === 'FRAMEWORK_ESCAPE' || preDiag.consecutiveSameFamilyStagnantTopics >= preDiag.paradigmStagnationTopics);

  const verdict = isSucceeded
    ? 'SUCCEEDED'
    : triggeredFrameworkEscape
      ? 'PIVOTED_FRAMEWORK_ESCAPE'
      : normEarly === 'OPT_CAP_REACHED' || (normEarly === 'NONE' && reachedExplicitOptCap && completedRounds < roundsPerTopic)
        ? 'PIVOTED_AFTER_OPT_CAP'
        : normEarly === 'NONE'
          ? 'PIVOTED_AFTER_10'
          : normEarly === 'VERIFIED_DEAD_END'
            ? 'PIVOTED_EARLY_VERIFIED'
            : 'PIVOTED_EARLY';
  const now = new Date().toISOString();

  const topics = Array.isArray(portfolio.topics) ? portfolio.topics : [];
  const currentTopicEntry = topics.find((t) => t.topicId === topicId);
  if (currentTopicEntry) {
    currentTopicEntry.status = verdict;
    currentTopicEntry.verdict = verdict;
    currentTopicEntry.completedRounds = completedRounds;
    currentTopicEntry.searchRoundsCompleted = searchRoundsCompleted;
    currentTopicEntry.beatSota = isSucceeded || Boolean(cl.beatSota);
  }

  const supersededTopics = [];
  if (triggeredFrameworkEscape) {
    const curFam = preDiag.paradigmFamily;
    const exh = Array.isArray(portfolio.exhaustedParadigms) ? [...portfolio.exhaustedParadigms] : [];
    if (!exh.some((e) => normalizeParadigmFamilySlug(isPlainObject(e) ? e.paradigmFamily || e.family : e, '') === curFam)) {
      exh.push({
        paradigmFamily: curFam,
        archGeneration: preDiag.archGeneration,
        stagnantTopics: preDiag.stagnantTopicIds,
        quarantinedAt: now,
      });
    }
    portfolio.exhaustedParadigms = exh;
    portfolio.activeArchGeneration = preDiag.nextArchGeneration;
    for (const qt of topics) {
      if (!isPlainObject(qt) || qt.topicId === topicId) continue;
      if (!['QUEUED', 'CANDIDATE', 'PENDING'].includes(String(qt.status || '').trim().toUpperCase())) continue;
      const qFam = normalizeParadigmFamilySlug(qt.paradigmFamily || qt.sharedHarness || 'default');
      if (qFam === curFam) {
        qt.status = 'SUPERSEDED_BY_PARADIGM_ESCAPE';
        qt.verdict = 'SUPERSEDED_BY_PARADIGM_ESCAPE';
        supersededTopics.push(qt.topicId);
        const qBbPath = blackboardFilePath(resolvedCwd, qt.topicId);
        if (fs.existsSync(qBbPath)) {
          try {
            const qBb = readJsonPlainOrThrow(qBbPath, 'BLACKBOARD_JSON', 'blackboard.json');
            qBb.status = 'SUPERSEDED_BY_PARADIGM_ESCAPE';
            qBb.verdict = 'SUPERSEDED_BY_PARADIGM_ESCAPE';
            qBb.updatedAt = now;
            atomicWriteJson(qBbPath, qBb);
          } catch { /* ignore */ }
        }
      }
    }
  }

  bb.reproPassed = boolRepro;
  bb.status = verdict;
  bb.verdict = verdict;
  bb.earlyReason = triggeredFrameworkEscape && normEarly === 'OPT_CAP_REACHED' ? 'FRAMEWORK_ESCAPE' : normEarly;
  bb.searchRoundsCompleted = searchRoundsCompleted;
  bb.explorationAdvisor = computeExplorationBalanceAdvisor({
    topicId,
    blackboard: bb,
    rounds: topicRounds,
    candidates: readTopicCandidatesJsonlSafe(resolvedCwd, topicId),
    portfolio,
    project,
  });
  bb.updatedAt = now;
  atomicWriteJson(bbPath, bb);

  let activatedNextTopic = null;

  // Permanently seal `work/topics/<T>` for BOTH `SUCCEEDED` and `PIVOTED_*` so concluded topics cannot be mutated
  const sealedSet = new Set(Array.isArray(project.sealedPaths) ? project.sealedPaths : []);
  sealedSet.add(`work/topics/${topicId}`);
  project.sealedPaths = [...sealedSet];

  if (!isSucceeded) {
    // Merge dead-end blacklist & exposed bottlenecks into `portfolio.json`
    const globalBlacklist = Array.isArray(portfolio.globalDeadEndBlacklist) ? [...portfolio.globalDeadEndBlacklist] : [];
    for (const item of Array.isArray(bb.deadEndBlacklist) ? bb.deadEndBlacklist : []) {
      const exists = globalBlacklist.some(
        (g) => g.topicId === topicId && g.roundId === item.roundId && g.reason === item.reason
      );
      if (!exists) globalBlacklist.push({ ...item, topicId });
    }
    portfolio.globalDeadEndBlacklist = globalBlacklist;

    const exposedSet = new Set(Array.isArray(portfolio.exposedBottlenecks) ? portfolio.exposedBottlenecks : []);
    for (const siteKey of Object.keys(bb.siteTracker || {})) exposedSet.add(siteKey);
    if (currentTopicEntry?.bottleneckTarget) exposedSet.add(currentTopicEntry.bottleneckTarget);
    portfolio.exposedBottlenecks = [...exposedSet];

    const exposedTokens = [...exposedSet]
      .flatMap((s) => String(s).toLowerCase().split(/[^a-z0-9\u4e00-\u9fa5]+/))
      .filter(Boolean);
    for (const d of Array.isArray(bb.deadEndBlacklist) ? bb.deadEndBlacklist : []) {
      for (const tok of `${d.site || ''} ${d.reason || ''} ${d.summary || ''}`
        .toLowerCase()
        .split(/[^a-z0-9\u4e00-\u9fa5]+/)) {
        if (tok) exposedTokens.push(tok);
      }
    }

    // 3. Select & activate next candidate topic:
    //    - In normal same-generation pivots: reuse shared evaluator/harness (`+100` referee reuse).
    //    - Under `triggeredFrameworkEscape`: exhausted family topics were already quarantined above; prohibit legacy harness skeleton bias and reuse ONLY referee splits/baselines!
    const curHarness = currentTopicEntry?.sharedHarness || 'default';
    const exhaustedSet = new Set(
      (Array.isArray(portfolio.exhaustedParadigms) ? portfolio.exhaustedParadigms : [])
        .map((e) => normalizeParadigmFamilySlug(isPlainObject(e) ? e.paradigmFamily || e.family : e, ''))
        .filter(Boolean)
    );
    const candidates = topics
      .map((t, idx) => ({ t, idx }))
      .filter(({ t }) => {
        if (t.topicId === topicId || !['QUEUED', 'CANDIDATE', 'PENDING'].includes(t.status)) return false;
        const candFam = normalizeParadigmFamilySlug(t.paradigmFamily || t.sharedHarness || 'default');
        return !exhaustedSet.has(candFam);
      });

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (!triggeredFrameworkEscape) {
          const harnessA = (a.t.sharedHarness || 'default') === curHarness ? 100 : 0;
          const harnessB = (b.t.sharedHarness || 'default') === curHarness ? 100 : 0;
          if (harnessA !== harnessB) return harnessB - harnessA;
        }
        const botA = bottleneckRelevanceScore(a.t.bottleneckTarget, exposedTokens);
        const botB = bottleneckRelevanceScore(b.t.bottleneckTarget, exposedTokens);
        if (botA !== botB) return botB - botA;
        return a.idx - b.idx;
      });
    }

    const candidateWinner = candidates.length > 0 ? candidates[0].t : null;
    const reusedHarness = !triggeredFrameworkEscape && candidateWinner ? (candidateWinner.sharedHarness || 'default') === curHarness : false;
    const decisionKind = triggeredFrameworkEscape ? 'PARADIGM_ESCAPE' : 'TOPIC_SWITCH';
    const switchTok =
      consumeApprovedDecisionToken({ cwd: resolvedCwd, kind: decisionKind, topicId, slug }) ||
      (triggeredFrameworkEscape ? consumeApprovedDecisionToken({ cwd: resolvedCwd, kind: 'TOPIC_SWITCH', topicId, slug }) : null);
    if (switchTok) {
      project.approvedDecisionTokens = readProjectManifestStrict(projPath, slug).approvedDecisionTokens || [];
    }

    const activateWinnerHelper = (winner, allowHarnessReuse) => {
      winner.status = 'ACTIVE';
      portfolio.activeTopic = winner.topicId;
      project.activeTopic = winner.topicId;
      activatedNextTopic = winner.topicId;

      const srcBaseFile = baselinesFilePath(resolvedCwd, topicId);
      const dstBaseFile = baselinesFilePath(resolvedCwd, winner.topicId);
      const dstBbFile = blackboardFilePath(resolvedCwd, winner.topicId);

      if (fs.existsSync(dstBbFile)) {
        const dstBb = readJsonPlainOrThrow(dstBbFile, 'BLACKBOARD_JSON', 'blackboard.json');
        dstBb.status = 'ACTIVE';
        if ((triggeredFrameworkEscape || (allowHarnessReuse && reusedHarness)) && fs.existsSync(srcBaseFile)) {
          const srcBase = readJsonPlainOrThrow(srcBaseFile, 'BASELINES_JSON', 'baselines.json');
          if (srcBase.locked === true) {
            atomicWriteJson(dstBaseFile, {
              ...srcBase,
              topicId: winner.topicId,
              reusedFromTopic: topicId,
              refereeOnlyReuse: triggeredFrameworkEscape,
              updatedAt: now,
            });
            dstBb.baselineLocked = true;
            dstBb.bestOpenSota = srcBase.bestOpenSota;
            dstBb.primaryMetricKey = srcBase.primaryMetricKey;
            dstBb.higherIsBetter = srcBase.higherIsBetter;
            if (!triggeredFrameworkEscape) dstBb.reusedHarnessFrom = topicId;
            dstBb.reusedRefereeFrom = topicId;
            dstBb.recommendedNextFocus = triggeredFrameworkEscape
              ? `Start R01 on new-generation "${winner.topicId}" (--modality standalone-arch --operator paradigm_rebuild --parent R0) reusing ONLY the locked referee baselines/splits from "${topicId}" (legacy host modules quarantined).`
              : `Start R01 on "${winner.topicId}" directly reusing locked shared harness and open-source SOTA baselines from "${topicId}".`;
          }
        }
        dstBb.updatedAt = now;
        atomicWriteJson(dstBbFile, dstBb);
      }
    };

    const findingText = triggeredFrameworkEscape
      ? `连续 ${preDiag.consecutiveSameFamilyStagnantTopics} 个课题沿用同一底座架构而未破基线，旧流派已隔离封存，请启动顶刊异构寻源与白纸从零设计双引擎破局`
      : `课题 ${topicId} 已封存（结论：${
          verdict === 'PIVOTED_AFTER_10' || verdict === 'PIVOTED_AFTER_OPT_CAP'
            ? '跑满单题寻优上限未超越最强开源基线'
            : '实测确认当前切口无净提升空间'
        }）`;

    if (switchTok) {
      const tokChoice = String(switchTok.choice || 'A').trim().toUpperCase();
      if ((!triggeredFrameworkEscape && tokChoice === 'C') || !candidateWinner) {
        portfolio.activeTopic = null;
        activatedNextTopic = null;
      } else {
        activateWinnerHelper(candidateWinner, tokChoice !== 'B');
      }
    } else if ((project.interactionMode || 'autonomous') === 'interactive') {
      portfolio.activeTopic = null;
      project.updatedAt = now;
      portfolio.updatedAt = now;
      atomicWriteJson(projPath, project);
      atomicWriteJson(portPath, portfolio);
      writeDecisionGovernanceSeal(resolvedCwd, project, slug);

      const decRes = requestOrRecordDecision({
        cwd: resolvedCwd,
        kind: decisionKind,
        topicId,
        roundId: completedRounds > 0 ? `r${String(completedRounds).padStart(2, '0')}` : 'R0',
        recommended: triggeredFrameworkEscape ? 'C' : 'A',
        title: triggeredFrameworkEscape
          ? `连续 ${preDiag.consecutiveSameFamilyStagnantTopics} 个课题底座见顶，确认新一代架构（${preDiag.nextArchGeneration}）破局路线`
          : candidateWinner
            ? `课题 ${topicId} 未达目标，确认是否切换至备选题 ${candidateWinner.topicId}`
            : `课题 ${topicId} 未达目标并已封存，确认后续结题方式`,
        originalPlan: triggeredFrameworkEscape
          ? '继续沿用初始共享底座模块进行同流派改良'
          : `在课题 ${topicId} 突破开源基线并完成验证`,
        empiricalFinding: findingText,
        context: {
          alreadyConcluded: true,
          paradigmEscape: triggeredFrameworkEscape,
          nextArchGeneration: preDiag.nextArchGeneration,
          exhaustedFamily: preDiag.paradigmFamily,
          supersededTopics,
          candidateNextTopicId: candidateWinner ? candidateWinner.topicId : null,
          reusedHarness,
        },
      });

      return attachLivePortalMeta(
        {
          ok: true, topicId, status: verdict, verdict, earlyReason: bb.earlyReason, completedRounds, searchRoundsCompleted, maxOptRoundsPerTopic,
          roundsPerTopic, paradigmEscapeTriggered: triggeredFrameworkEscape,
          nextArchGeneration: triggeredFrameworkEscape ? preDiag.nextArchGeneration : preDiag.archGeneration,
          supersededTopics, reproPassed: boolRepro, noveltyClear: boolNovelty, evidenceChecklist: cl,
          sealedPaths: project.sealedPaths, nextActiveTopic: null,
          candidateNextTopic: candidateWinner ? candidateWinner.topicId : null,
          userDecisionRequired: Boolean(decRes.userDecisionRequired), decisionId: decRes.decisionId,
          decisionStatus: decRes.status, pendingUserDecision: decRes.pendingUserDecision || null,
          briefPath: DECISION_BRIEF_REL_PATH, portfolio,
        },
        resolvedCwd,
        topicId
      );
    } else {
      requestOrRecordDecision({
        cwd: resolvedCwd, kind: decisionKind, topicId,
        roundId: completedRounds > 0 ? `r${String(completedRounds).padStart(2, '0')}` : 'R0',
        recommended: triggeredFrameworkEscape ? 'C' : 'A',
        title: triggeredFrameworkEscape
          ? `连续 ${preDiag.consecutiveSameFamilyStagnantTopics} 个课题底座见顶，自动启动 ${preDiag.nextArchGeneration} 双引擎跨代破框`
          : candidateWinner ? `课题 ${topicId} 未达目标，自动切换至备选题 ${candidateWinner.topicId}` : `课题 ${topicId} 未达目标并已封存`,
        originalPlan: triggeredFrameworkEscape ? '继续沿用初始共享底座模块进行同流派改良' : `在课题 ${topicId} 突破开源基线并完成验证`,
        empiricalFinding: findingText,
        context: {
          alreadyConcluded: true, paradigmEscape: triggeredFrameworkEscape, nextArchGeneration: preDiag.nextArchGeneration,
          exhaustedFamily: preDiag.paradigmFamily, supersededTopics,
          candidateNextTopicId: candidateWinner ? candidateWinner.topicId : null, reusedHarness,
        },
      });
      if (candidateWinner) activateWinnerHelper(candidateWinner, true);
      else portfolio.activeTopic = null;
    }
  }

  project.updatedAt = now;
  portfolio.updatedAt = now;
  atomicWriteJson(projPath, project);
  atomicWriteJson(portPath, portfolio);
  writeDecisionGovernanceSeal(resolvedCwd, project, slug);

  return attachLivePortalMeta(
    {
      ok: true, topicId, status: verdict, verdict, earlyReason: bb.earlyReason, completedRounds, searchRoundsCompleted, maxOptRoundsPerTopic,
      roundsPerTopic, paradigmEscapeTriggered: triggeredFrameworkEscape,
      nextArchGeneration: triggeredFrameworkEscape ? preDiag.nextArchGeneration : preDiag.archGeneration,
      supersededTopics, reproPassed: boolRepro, noveltyClear: boolNovelty, evidenceChecklist: cl,
      sealedPaths: project.sealedPaths, nextActiveTopic: activatedNextTopic, portfolio,
    },
    resolvedCwd,
    activatedNextTopic || topicId
  );
}

export function memoryQuery({
  cwd = process.cwd(),
  mode = 'brief',
  type = '',
  topic = '',
  contributionType = '',
  subtrack = '',
  role = 'res-reviewer',
  allTopics = false,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const normMode = String(type || mode || 'brief').trim().toLowerCase();
  if (!VALID_MEMORY_QUERIES.has(normMode)) {
    throw makeError(
      'INVALID_MEMORY_QUERY',
      `Unknown memory query "${type || mode}" (expected brief, best, blacklist, matrix, checklist, donors, or experience).`
    );
  }

  const slug = pluginSlug();
  const canonicalCwd = resolveCanonicalProjectRoot(resolvedCwd, slug);
  const memDir = path.join(canonicalCwd, `.${slug}`, 'memory');
  const topicMemPath = (tId, fileName) => path.join(memDir, 'topics', validateTopicId(tId), fileName);

  const portPath = path.join(memDir, 'portfolio.json');
  const portfolio = readJsonPlainOrThrow(portPath, 'PORTFOLIO_MEMORY', 'portfolio.json');
  const topicId = validateTopicId(topic || portfolio.activeTopic || portfolio.topics?.[0]?.topicId || 'T1');
  const bb = readJsonPlainOrThrow(topicMemPath(topicId, 'blackboard.json'), 'BLACKBOARD_JSON', 'blackboard.json');

  const exhaustedSites = Object.entries(bb.siteTracker || {})
    .filter(([, s]) => isPlainObject(s) && s.status === 'EXHAUSTED')
    .map(([name, s]) => ({ site: name, tries: s.tries, nonSotaTries: s.nonSotaTries }));

  if (normMode === 'brief' || normMode === 'advisor' || normMode === 'full') {
    const openChallenges = Array.isArray(bb.openChallenges)
      ? bb.openChallenges
      : readOpenChallengesCore(canonicalCwd, topicId);
    const topicPortEntry = Array.isArray(portfolio?.topics) ? portfolio.topics.find((t) => t.topicId === topicId) : null;
    const rawFastMode = bb.thinkingMode || topicPortEntry?.thinkingMode || portfolio?.thinkingMode || '';
    const fastThinkingMode =
      rawFastMode === 'lite' || rawFastMode === 'standard' || rawFastMode === 'ultra' ? rawFastMode : '';
    const currentQueuedTopics = Array.isArray(portfolio?.topics)
      ? portfolio.topics
          .filter(
            (t) =>
              isPlainObject(t) &&
              typeof t.topicId === 'string' &&
              t.topicId.trim() &&
              t.topicId.trim() !== topicId &&
              ['QUEUED', 'CANDIDATE', 'PENDING'].includes(String(t.status || '').trim().toUpperCase())
          )
          .map((t) => t.topicId.trim())
      : [];
    const cachedAdv = isPlainObject(bb.explorationAdvisor) ? bb.explorationAdvisor : null;
    const cachedSig = isPlainObject(cachedAdv?.signals) ? cachedAdv.signals : null;
    const cachedValid =
      normMode !== 'full' &&
      !contributionType &&
      Boolean(cachedAdv && cachedSig) &&
      isPlainObject(cachedAdv.thinkingGearShift) &&
      isPlainObject(cachedAdv.sixBridgeRadar) &&
      (!fastThinkingMode || String(cachedAdv.thinkingMode || 'standard') === fastThinkingMode) &&
      Number(cachedSig.completedRounds) === Number(bb.completedRounds || 0) &&
      String(cachedSig.status || '').toUpperCase() === String(bb.verdict || bb.status || 'ACTIVE').toUpperCase() &&
      Number(cachedSig.stagnationCounter ?? 0) === Number(bb.stagnationCounter || 0) &&
      Boolean(cachedSig.hasVerifiedCeilingOrNoHeadroom) ===
        Boolean(
          (typeof bb.oracleHeadroom === 'number' && bb.oracleHeadroom <= 0) ||
            bb.earlyStopAuthorized === true ||
            openChallenges.some((c) => isPlainObject(c) && String(c.kind || '').toUpperCase() === 'CEILING_LOCKED')
        ) &&
      Array.isArray(cachedSig.queuedCandidateTopics) &&
      cachedSig.queuedCandidateTopics.length === currentQueuedTopics.length &&
      cachedSig.queuedCandidateTopics.every((id, i) => id === currentQueuedTopics[i]);

    let effThinkingMode;
    let effGearShift;
    let effRadar;
    let explorationAdvisor;
    let snap = null;

    if (cachedValid) {
      effThinkingMode = normalizeThinkingMode(cachedAdv.thinkingMode, 'standard');
      effGearShift = cachedAdv.thinkingGearShift;
      effRadar = cachedAdv.sixBridgeRadar;
      explorationAdvisor = cachedAdv;
    } else {
      snap = buildTopicThinkingAndRadarSnapshot({
        canonicalCwd,
        slug,
        portfolio,
        topicId,
        bb,
        openChallenges,
        contributionType,
      });
      effThinkingMode = snap.thinkingMode;
      effGearShift = snap.thinkingGearShift;
      effRadar = snap.sixBridgeRadar;
      const baseAdvisor = computeExplorationBalanceAdvisor({
        topicId,
        blackboard: { ...bb, thinkingMode: snap.thinkingMode, openChallenges },
        rounds: snap.rounds,
        candidates: snap.rounds.length > 0 ? readTopicCandidatesJsonlSafe(canonicalCwd, topicId) : [],
        portfolio,
        baselines: snap.baseData,
        project: snap.project,
      });
      explorationAdvisor = {
        ...baseAdvisor,
        thinkingMode: snap.thinkingMode,
        thinkingGearShift: snap.thinkingGearShift,
        sixBridgeRadar: snap.sixBridgeRadar,
      };
    }

    if (normMode === 'advisor') {
      return {
        ok: true,
        query: 'advisor',
        topicId,
        thinkingMode: effThinkingMode,
        thinkingGearShift: effGearShift,
        sixBridgeRadar: effRadar,
        explorationAdvisor,
      };
    }
    const briefPayload = {
      ok: true,
      query: normMode,
      topicId,
      title: bb.title,
      status: bb.status,
      thinkingMode: effThinkingMode,
      thinkingGearShift: effGearShift,
      sixBridgeRadar: effRadar,
      completedRounds: bb.completedRounds,
      roundsPerTopic: bb.roundsPerTopic,
      currentTrack: bb.currentTrack,
      baselineLocked: bb.baselineLocked,
      bestOpenSota: bb.bestOpenSota,
      champion: bb.champion,
      livingHypothesisRevision: Number(bb.livingHypothesisRevision || 0),
      activeTacticalPivot: bb.activeTacticalPivot || null,
      earlyStopAuthorized: Boolean(bb.earlyStopAuthorized === true),
      openChallenges,
      exhaustedSites,
      siteTracker: bb.siteTracker,
      deadEndCount: Array.isArray(bb.deadEndBlacklist) ? bb.deadEndBlacklist.length : 0,
      deadEndBlacklist: bb.deadEndBlacklist || [],
      evidenceChecklist: bb.evidenceChecklist,
      noveltyStatus: bb.noveltyStatus,
      warnings: bb.warnings || [],
      recommendedNextFocus: bb.recommendedNextFocus,
      explorationAdvisor,
    };
    if (normMode === 'full') {
      const brainstormMethod = readJsonPlainOptional(topicMemPath(topicId, 'brainstorm-method.json'), 'BRAINSTORM_JSON', 'brainstorm-method.json');
      const brainstormTopic = readJsonPlainOptional(path.join(memDir, 'brainstorm-topic.json'), 'BRAINSTORM_JSON', 'brainstorm-topic.json');
      const ultraTopic = readJsonPlainOptional(topicMemPath(topicId, 'ultra-transfer.json'), 'ULTRA_JSON', 'ultra-transfer.json');
      const ultraKickoff = readJsonPlainOptional(path.join(memDir, 'ultra-kickoff.json'), 'ULTRA_JSON', 'ultra-kickoff.json');
      return {
        ...briefPayload,
        baselines: snap.baseData.baselines || [],
        skippedBaselines: snap.baseData.skippedBaselines || [],
        rounds: snap.rounds,
        candidates: readTopicCandidatesJsonlSafe(canonicalCwd, topicId),
        complementaryArchive: bb.complementaryArchive || [],
        brainstorm: brainstormMethod || brainstormTopic || null,
        ultraTransfer: ultraTopic || ultraKickoff || null,
      };
    }
    return briefPayload;
  }

  if (normMode === 'best') {
    return {
      ok: true,
      query: 'best',
      topicId,
      bestOpenSota: bb.bestOpenSota,
      hasChampion: Boolean(bb.champion),
      champion: bb.champion,
    };
  }

  if (normMode === 'blacklist') {
    if (Boolean(allTopics)) {
      const combinedDeadEnds = [...(Array.isArray(portfolio.globalDeadEndBlacklist) ? portfolio.globalDeadEndBlacklist : [])];
      const seenDeadEndKeys = new Set(combinedDeadEnds.map((g) => `${g.topicId}\0${g.roundId}\0${g.reason}`));
      const combinedSkipped = [];
      for (const t of Array.isArray(portfolio.topics) ? portfolio.topics : []) {
        let tBb = t.topicId === topicId ? bb : null;
        if (!tBb) {
          tBb = readJsonPlainOptional(topicMemPath(t.topicId, 'blackboard.json'), 'BLACKBOARD_JSON', 'blackboard.json');
        }
        if (tBb) {
          for (const item of Array.isArray(tBb.deadEndBlacklist) ? tBb.deadEndBlacklist : []) {
            const dk = `${t.topicId}\0${item.roundId}\0${item.reason}`;
            if (!seenDeadEndKeys.has(dk)) {
              seenDeadEndKeys.add(dk);
              combinedDeadEnds.push({ ...item, topicId: t.topicId });
            }
          }
        }
        const tBase = readJsonPlainOptional(topicMemPath(t.topicId, 'baselines.json'), 'BASELINES_JSON', 'baselines.json');
        if (tBase) {
          for (const sk of Array.isArray(tBase.skippedBaselines) ? tBase.skippedBaselines : []) {
            combinedSkipped.push({ topicId: t.topicId, ...(isPlainObject(sk) ? sk : { entry: sk }) });
          }
        }
      }
      return {
        ok: true,
        query: 'blacklist',
        topicId,
        allTopics: true,
        deadEndBlacklist: combinedDeadEnds,
        exhaustedSites,
        skippedBaselines: combinedSkipped,
      };
    }

    const baseData = readJsonPlainOptional(topicMemPath(topicId, 'baselines.json'), 'BASELINES_JSON', 'baselines.json') || {
      skippedBaselines: [],
    };
    return {
      ok: true,
      query: 'blacklist',
      topicId,
      allTopics: false,
      deadEndBlacklist: bb.deadEndBlacklist || [],
      exhaustedSites,
      skippedBaselines: baseData.skippedBaselines || [],
    };
  }

  if (normMode === 'matrix') {
    const baseData = readJsonPlainOptional(topicMemPath(topicId, 'baselines.json'), 'BASELINES_JSON', 'baselines.json') || {
      baselines: [],
      bestOpenSota: null,
    };
    const rounds = readTopicRoundsJsonl(canonicalCwd, topicId);
    return {
      ok: true,
      query: 'matrix',
      topicId,
      primaryMetricKey: baseData.primaryMetricKey || bb.primaryMetricKey || 'primary',
      bestOpenSota: baseData.bestOpenSota,
      baselines: baseData.baselines || [],
      rounds,
      champion: bb.champion,
    };
  }

  if (normMode === 'donors') {
    return {
      ok: true,
      query: 'donors',
      topicId,
      champion: bb.champion,
      complementaryCount: Array.isArray(bb.complementaryArchive) ? bb.complementaryArchive.length : 0,
      complementaryArchive: bb.complementaryArchive || [],
    };
  }

  if (normMode === 'experience') {
    const expPath = experienceBoardFilePath(resolvedCwd, topicId);
    const markdown = fs.existsSync(expPath) ? fs.readFileSync(expPath, 'utf8') : '';
    return {
      ok: true,
      query: 'experience',
      topicId,
      experienceRevision: Number(bb.experienceRevision || 0),
      experienceSha256: bb.experienceSha256 || null,
      markdown,
    };
  }

  if (normMode === 'challenges') {
    const challenges = readTopicChallenges(resolvedCwd, topicId);
    const openChallenges = challenges.filter((c) => String(c.status || '').toUpperCase() === 'OPEN');
    return {
      ok: true,
      query: 'challenges',
      topicId,
      openCount: openChallenges.length,
      totalCount: challenges.length,
      openChallenges,
      challenges,
    };
  }

  // `checklist` (100% legacy compatible when contributionType is unset; adaptive 5-contribution-type bridge when set)
  const cl = bb.evidenceChecklist || {};
  const effectiveContrib = contributionType || bb.contributionType || null;
  const evalRes = evaluateAdaptiveChecklist({
    contributionType: effectiveContrib,
    checklist: cl,
    noveltyStatus: bb.noveltyStatus,
    reproPassed: Boolean(bb.reproPassed),
    champion: bb.champion,
  });
  const cachedClAdv = isPlainObject(bb.explorationAdvisor) ? bb.explorationAdvisor : null;
  const targetRadarContrib = String(effectiveContrib || 'learning-method').trim().toLowerCase();
  const canReuseChecklistRadar =
    Boolean(cachedClAdv && isPlainObject(cachedClAdv.sixBridgeRadar) && isPlainObject(cachedClAdv.thinkingGearShift)) &&
    cachedClAdv.sixBridgeRadar.contributionType === targetRadarContrib &&
    Number(cachedClAdv.signals?.completedRounds) === Number(bb.completedRounds || 0) &&
    Array.isArray(bb.openChallenges) &&
    bb.openChallenges.length === 0;
  const snapChecklist = canReuseChecklistRadar
    ? {
        thinkingMode: normalizeThinkingMode(cachedClAdv.thinkingMode, 'standard'),
        thinkingGearShift: cachedClAdv.thinkingGearShift,
        sixBridgeRadar: cachedClAdv.sixBridgeRadar,
      }
    : buildTopicThinkingAndRadarSnapshot({
        canonicalCwd,
        slug,
        portfolio,
        topicId,
        bb,
        contributionType: effectiveContrib || '',
      });
  const cleanSubtrack = String(subtrack ?? '').trim();
  const subtrackChecklist = cleanSubtrack
    ? queryReviewerSubtrackChecklist({ subtrack: cleanSubtrack, role: role || 'res-reviewer' })
    : undefined;

  return {
    ok: true,
    query: 'checklist',
    topicId,
    thinkingMode: snapChecklist.thinkingMode,
    rigorProfile: THINKING_MODE_RIGOR_PROFILES[snapChecklist.thinkingMode] || THINKING_MODE_RIGOR_PROFILES.standard,
    thinkingGearShift: snapChecklist.thinkingGearShift,
    sixBridgeRadar: snapChecklist.sixBridgeRadar,
    ...(subtrackChecklist ? { subtrackChecklist } : {}),
    ...(evalRes.contributionType
      ? { contributionType: evalRes.contributionType, requiredChecks: evalRes.requiredChecks }
      : {}),
    completedRounds: bb.completedRounds,
    roundsPerTopic: bb.roundsPerTopic,
    currentTrack: bb.currentTrack,
    evidenceChecklist: cl,
    noveltyStatus: bb.noveltyStatus,
    reproPassed: Boolean(bb.reproPassed),
    missingItems: evalRes.missingItems,
    readyForSucceeded: evalRes.readyForSucceeded,
  };
}

export function runWorkspaceRigorCheck({
  cwd = process.cwd(),
  topic = '',
  check = '',
  flags = {},
  filePayload = null,
} = {}) {
  const slug = pluginSlug();
  const canonicalCwd = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const projState = readProjectConfig(canonicalCwd, slug);
  const project = projState.exists && !projState.corrupt ? projState.project : null;
  const memDir = path.join(canonicalCwd, `.${slug}`, 'memory');
  const portfolio = readJsonPlainOptional(path.join(memDir, 'portfolio.json'), 'PORTFOLIO_MEMORY', 'portfolio.json');
  const rawTopic = String(topic || filePayload?.topicId || portfolio?.activeTopic || project?.activeTopic || '').trim();
  const topicId = /^T\d+$/.test(rawTopic) ? rawTopic : '';
  const bb = topicId
    ? readJsonPlainOptional(path.join(memDir, 'topics', topicId, 'blackboard.json'), 'BLACKBOARD_JSON', 'blackboard.json')
    : null;
  const baseData = topicId
    ? readJsonPlainOptional(path.join(memDir, 'topics', topicId, 'baselines.json'), 'BASELINES_JSON', 'baselines.json')
    : null;
  const topicEntry = topicId && Array.isArray(portfolio?.topics) ? portfolio.topics.find((t) => t.topicId === topicId) : null;
  const defaultThinkingMode =
    bb?.thinkingMode || topicEntry?.thinkingMode || portfolio?.thinkingMode || project?.thinkingMode || 'standard';
  const defaultBeatSota =
    bb ? Boolean(bb.evidenceChecklist?.beatSota || bb.champion?.beatSota) : undefined;
  const defaultCanonicalTestCount =
    baseData?.canonicalTestCount ?? bb?.canonicalTestCount ?? project?.canonicalTestCount;

  return runExperimentalRigorCheck({
    check,
    ...(topicId ? { topicId } : {}),
    flags,
    filePayload,
    defaultThinkingMode,
    defaultBeatSota,
    defaultCanonicalTestCount,
  });
}

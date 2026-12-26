#!/usr/bin/env node
/**
 * Zero-dependency Cross-Round Evolution Ledger, Workspace Layout, Topic Memory & Portal CLI Facade.
 *
 * Thin CLI entrypoint & 100% backward-compatible public symbol re-export facade over:
 *   1. `./lib-ledger-budget.mjs`    — Budget, ARIS smoke gates, fingerprint cache, queue & run ledger
 *   2. `./lib-workspace-layout.mjs` — 4-quadrant project scaffolder, layout/novelty/human-doc gates
 *   3. `./lib-topic-memory.mjs`     — Dual-track 10-round topic memory, O(1) brief query & lineage glue
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDirectExecution, isPlainObject, parseSafeFlags, projectFilePath } from './lib-swarm-scope.mjs';
import {
  INSPIRATION_ARCHETYPES, INSPIRATION_ARCHETYPE_LABELS, TOPIC_BRAINSTORM_LENSES, TOPIC_BRAINSTORM_LENS_LABELS,
  TRANSFER_FOUR_PREMISES, VALID_THINKING_MODES, buildTransferPremiseChecklist, computeThinkingGearShiftAdvisor,
  detectSearchBranchHomogeneity, evaluateSixBridgeCompletenessRadar, formatSalvageBoxMarkdown,
  normalizeInterventionSiteStem, normalizeThinkingMode, recordTopicBrainstormCore, validateThreeWayCounterfactual,
} from './lib-epistemic-design.mjs';
import {
  ULTRA_REALITY_FIRST_PRINCIPLE, ULTRA_SEARCH_CAP_DEFAULTS, VALID_COLLISION_VERDICTS, VALID_ULTRA_ENTRY_MODES,
  distillUltraWisdomCards, recordUltraMicroProbeCore, recordUltraTransferSessionCore, validateCappedPriorArtAudit,
  validateFreeCombinationThreeQuestions, validateHardMechanismSource,
} from './lib-ultra-transfer.mjs';
import {
  REVIEWER_SUBTRACK_CARDS, REVIEWER_SUBTRACK_IDS, REVIEWER_SUBTRACK_MATERIALITY_RULE, THINKING_MODE_RIGOR_PROFILES,
  VALID_CLAIM_TONES, VALID_DESIGN_RATIONALE_TYPES, VALID_OUTCOME_KINDS, VALID_REVIEWER_CORRECTION_TIERS,
  detectPercentagePointAmbiguity, evaluateExperimentalSetupCompleteness, evaluateObjectiveReviewerTriage,
  evaluateTheoryRealityAlignment, queryReviewerSubtrackChecklist, runExperimentalRigorCheck, validateConcreteEvidenceRequest,
} from './lib-experimental-rigor.mjs';
import { BANNED_DOC_JARGON_PATTERNS, computeExplorationBalanceAdvisor, evolutionFreezeMatrix, evolutionPropose } from './lib-evolution-core.mjs';
import { decisionStatus, readDecisionHistory, requestOrRecordDecision, setDecisionPolicy } from './lib-decision-gate.mjs';
import {
  applyRetro, buildWorkerWisdomInjection, ensureWisdomInitialized, exportWisdomBundle,
  getRetroStatus, harvestSessionSignals, importWisdomBundle, inspectWisdomHealth,
  markRetroTurnYielded, promoteMethodologyToPlugin, proposeRetro, queryWisdom,
  readRetroProposalFileSafe, renderWisdomTree, resolveWisdomDir, rollbackWisdom,
  sanitizeWisdomText, setRetroPolicy, validateRetroProposal, voteWisdom,
} from './lib-retro-curator.mjs';
import { promoteRecentWorkspaceStickySession } from './lib-sticky-session.mjs';
import { recordUnexpectedCliException } from './lib-swarm-diagnostics.mjs';
import { collectProjectPortalDataset, translateJargon } from './lib-portal-collector.mjs';
import {
  autoRefreshProjectPortalSafe, configurePortalHost, ensureProjectPortalConfig,
  getPortalStatus, readPortalHostConfig, renderPortalHtml, resolvePortalHostConfigPath, startPortalHttpServer,
} from './lib-portal-renderer.mjs';
import {
  VALID_EARLY_REASONS, VALID_EVOLVE_DECISIONS, VALID_FAILURE_KINDS, VALID_MEMORY_QUERIES,
  VALID_METHOD_MODALITIES, VALID_NOVELTY_STAGES, VALID_NOVELTY_STATUSES, VALID_OUTCOME_TYPES,
  VALID_PROJECT_MODES, VALID_REVIEW_VERDICTS, VALID_ROUND_KINDS,
  appendLedgerEntry, approveSchedule, baselinesFilePath, blackboardFilePath, budgetConsume,
  budgetFilePath, cacheFilePath, candidatesFilePath, canonicalizeSpec, challengesFilePath,
  computeConfigFingerprint, consumeBudget, donorsRootDirPath, eventsFilePath, experienceBoardFilePath,
  getBudgetStatus, getQueueStatus, initResearchWorkspace, ledgerAppend, ledgerFilePath,
  lookupCache, makeError, memoryDirPath, parseJsonParam, parseStrictBoolean, portfolioFilePath,
  readLedgerEntries, readOpenChallenges, readTopicChallenges, recordCacheFailure, recordCacheSuccess,
  recordSmokeGate, releaseSlot, resolveInsideWorkspace, roundsFilePath, smokeGate, summarizeLedger,
  topicMemoryDirPath,
} from './lib-ledger-budget.mjs';
import {
  approveDecision, buildProjectPortal, checkHumanDocs, checkNoveltyAudit, checkWorkspaceLayout,
  initHumanDocs, initProjectWorkspace, kickoffApprove, kickoffStatus,
} from './lib-workspace-layout.mjs';
import {
  evolutionAuditChallenge, evolutionChallenge, memoryAddTopic, memoryConcludeTopic,
  memoryExportLineage, memoryLockBaselines, memoryQuery, memoryRecordRound, memoryReplay,
  recordTopicBrainstorm, recordUltraMicroProbe, recordUltraTransferSession, runWorkspaceRigorCheck, setThinkingMode,
} from './lib-topic-memory.mjs';
import {
  DRAWIO_RESERVED_JS_PROTOTYPE_IDS, VIZ_LINT_RULES, lintWorkspaceFigures,
  runVizCheck, verifyArtCriticTurnArtifacts, verifyVisualizerTurnArtifacts,
} from './lib-figure-lint.mjs';
import {
  OVERVIEW_IMAGE_POLICIES, clearImageProviderConfig, evaluateIllustratorLaunchGate, maskApiKey,
  normalizeRelayBaseUrl, probeImageProviderConnectivity, readTopicOverviewPolicy,
  resolveEffectiveImageProvider, resolveImageProviderConfigPath, runImageConfigCliCommand,
  saveImageProviderConfig, setTopicOverviewPolicy,
} from './lib-image-provider.mjs';
import {
  DEFAULT_OVERVIEW_STYLE, HERO_VIZ_LINT_RULES, OVERVIEW_STYLE_PRESETS,
  lintWorkspaceHeroOverviews, runHeroVizCheck, verifyIllustratorTurnArtifacts,
} from './lib-hero-overview-lint.mjs';
import {
  THEORY_ANALYSIS_MODES, THEORY_ARCHETYPES, THEORY_LINT_RULES, THEORY_WAKE_TRIGGERS,
  authorizeTopicTheoryAnalysis, evaluateTheoristLaunchGate, inspectTopicTheoryEligibility,
  lintWorkspaceTheory, readTopicTheoryPolicy, resolveTopicTheoryPolicyPath,
  runTheoryCheck, verifyTheoristTurnArtifacts,
} from './lib-math-theory-lint.mjs';

export {
  BANNED_DOC_JARGON_PATTERNS, DEFAULT_OVERVIEW_STYLE, DRAWIO_RESERVED_JS_PROTOTYPE_IDS, HERO_VIZ_LINT_RULES,
  INSPIRATION_ARCHETYPES, INSPIRATION_ARCHETYPE_LABELS, OVERVIEW_IMAGE_POLICIES, OVERVIEW_STYLE_PRESETS,
  REVIEWER_SUBTRACK_CARDS, REVIEWER_SUBTRACK_IDS, REVIEWER_SUBTRACK_MATERIALITY_RULE,
  THEORY_ANALYSIS_MODES, THEORY_ARCHETYPES, THEORY_LINT_RULES, THEORY_WAKE_TRIGGERS,
  THINKING_MODE_RIGOR_PROFILES, TOPIC_BRAINSTORM_LENSES, TOPIC_BRAINSTORM_LENS_LABELS, TRANSFER_FOUR_PREMISES,
  ULTRA_REALITY_FIRST_PRINCIPLE, ULTRA_SEARCH_CAP_DEFAULTS,
  VALID_CLAIM_TONES, VALID_COLLISION_VERDICTS, VALID_DESIGN_RATIONALE_TYPES, VALID_EARLY_REASONS, VALID_EVOLVE_DECISIONS,
  VALID_FAILURE_KINDS, VALID_MEMORY_QUERIES, VALID_METHOD_MODALITIES, VALID_NOVELTY_STAGES, VALID_NOVELTY_STATUSES,
  VALID_OUTCOME_KINDS, VALID_OUTCOME_TYPES, VALID_PROJECT_MODES, VALID_REVIEWER_CORRECTION_TIERS, VALID_REVIEW_VERDICTS,
  VALID_ROUND_KINDS, VALID_THINKING_MODES, VALID_ULTRA_ENTRY_MODES, VIZ_LINT_RULES,
  appendLedgerEntry, applyRetro, approveDecision, approveSchedule, authorizeTopicTheoryAnalysis, autoRefreshProjectPortalSafe,
  baselinesFilePath, blackboardFilePath, budgetConsume, budgetFilePath, buildProjectPortal,
  buildTransferPremiseChecklist, buildWorkerWisdomInjection, cacheFilePath, candidatesFilePath, canonicalizeSpec, challengesFilePath,
  checkHumanDocs, checkNoveltyAudit, checkWorkspaceLayout, clearImageProviderConfig, collectProjectPortalDataset,
  computeConfigFingerprint, computeExplorationBalanceAdvisor, computeThinkingGearShiftAdvisor, configurePortalHost, consumeBudget,
  decisionStatus, detectPercentagePointAmbiguity, detectSearchBranchHomogeneity, distillUltraWisdomCards, donorsRootDirPath,
  ensureProjectPortalConfig, ensureWisdomInitialized, evaluateExperimentalSetupCompleteness, evaluateIllustratorLaunchGate,
  evaluateObjectiveReviewerTriage, evaluateSixBridgeCompletenessRadar, evaluateTheoristLaunchGate, evaluateTheoryRealityAlignment,
  eventsFilePath, evolutionAuditChallenge, evolutionChallenge,
  evolutionFreezeMatrix, evolutionPropose, experienceBoardFilePath, exportWisdomBundle, formatSalvageBoxMarkdown,
  getBudgetStatus, getPortalStatus, getQueueStatus, getRetroStatus, harvestSessionSignals, importWisdomBundle, initHumanDocs,
  initProjectWorkspace, initResearchWorkspace, inspectTopicTheoryEligibility, inspectWisdomHealth, kickoffApprove, kickoffStatus,
  ledgerAppend, ledgerFilePath, lintWorkspaceFigures, lintWorkspaceHeroOverviews, lintWorkspaceTheory, lookupCache, markRetroTurnYielded, maskApiKey,
  memoryAddTopic, memoryConcludeTopic, memoryDirPath, memoryExportLineage, memoryLockBaselines, memoryQuery,
  memoryRecordRound, memoryReplay, normalizeInterventionSiteStem, normalizeRelayBaseUrl, normalizeThinkingMode, portfolioFilePath,
  probeImageProviderConnectivity, projectFilePath, promoteMethodologyToPlugin,
  proposeRetro, queryReviewerSubtrackChecklist, queryWisdom, readDecisionHistory, readLedgerEntries, readOpenChallenges,
  readPortalHostConfig, readTopicChallenges, readTopicOverviewPolicy, readTopicTheoryPolicy, recordCacheFailure, recordCacheSuccess, recordSmokeGate,
  recordTopicBrainstorm, recordTopicBrainstormCore, recordUltraMicroProbe, recordUltraMicroProbeCore,
  recordUltraTransferSession, recordUltraTransferSessionCore,
  releaseSlot, renderPortalHtml, renderWisdomTree, requestOrRecordDecision, resolveEffectiveImageProvider,
  resolveImageProviderConfigPath, resolveInsideWorkspace, resolvePortalHostConfigPath, resolveTopicTheoryPolicyPath, resolveWisdomDir,
  rollbackWisdom, roundsFilePath, runExperimentalRigorCheck, runHeroVizCheck, runImageConfigCliCommand, runTheoryCheck,
  runVizCheck, runWorkspaceRigorCheck, sanitizeWisdomText, saveImageProviderConfig,
  setDecisionPolicy, setRetroPolicy, setThinkingMode, setTopicOverviewPolicy, smokeGate,
  startPortalHttpServer, summarizeLedger, topicMemoryDirPath, translateJargon, validateCappedPriorArtAudit,
  validateConcreteEvidenceRequest, validateFreeCombinationThreeQuestions, validateHardMechanismSource,
  validateRetroProposal, validateThreeWayCounterfactual, verifyArtCriticTurnArtifacts, verifyIllustratorTurnArtifacts,
  verifyTheoristTurnArtifacts, verifyVisualizerTurnArtifacts, voteWisdom,
};

const KNOWN_CLI_BOOLEAN_FLAGS = new Set([
  'json', 'force', 'strict', 'all-topics', 'promote-next', 'external-blocker', 'deliverables', 'paper-kit',
  'with-paper-draft', 'require-paper-draft', 'data-profile', 'per-sample-envelope', 'prune', 'require-kickoff',
  'auto-approve-kickoff', 'sanity-checked', 'sanity', 'q1-impl-clean', 'q2-fairness-checked', 'q3-sunk-cost-checked',
  'q1', 'q2', 'q3', 'reopen-kickoff', 'substituted', 'transfer', 'auto', 'to-plugin', 'retro-report', 'disable',
  'rotate-token', 'no-deliverables', 'no-web-sync', 'passed', 'anti-shortcut-verified', 'q2-anti-shortcut-verified',
  'e1-enhanced-baseline-verified', 'a2-iso-capacity-ablation-verified', 'a3-collateral-clean',
  'e2-lifecycle-cost-verified', 'r2-reversal-boundary-verified', 'beat-sota', 'full-denominator-reported',
  'full-denominator-score-reported', 'retries-accounted', 'retries-and-history-accounted', 'peak-ram-separated',
  'saved-size-vs-peak-ram-separated', 'curve-vs-final-separated', 'early-curve-vs-final-separated',
  'uses-oracle-prior', 'uses-unobservable-oracle-prior', 'empirical-passed', 'probe-passed', 'assumptions-violated',
  'claims-strict-proof', 'variance-verified', 'modified-proof-verified', 'exam-integrity-ok', 'leakage-detected',
  'core-claim-invalidated', 'missing-table-units', 'missing-table-units-or-directions', 'mixed-config-row',
  'mixed-config-in-single-row', 'claim-overreach', 'empirical-overrides-theory', 'probe-quick', 'quick', 'authorize',
]);

const KNOWN_POSITIONAL_CMDS = new Set([
  'init', 'project-init', 'init-project', 'thinking-mode', 'brainstorm', 'ultra-transfer', 'ultra-probe', 'rigor-check',
  'kickoff', 'decision', 'retro', 'portal', 'layout-check', 'viz-check', 'hero-viz-check', 'theory-check', 'image-config',
  'evolution', 'memory', 'novelty-check', 'doc', 'budget',
  'smoke-gate', 'schedule-approve', 'slot-release', 'queue-status', 'ledger', 'cache',
]);

const KNOWN_POSITIONAL_SUBS = new Set([
  'status', 'set', 'lite', 'standard', 'ultra', 'topic', 'method', 'thinking-mode', 'approve', 'request', 'policy',
  'propose', 'freeze-matrix', 'challenge', 'audit-challenge', 'init', 'add-topic', 'lock-baselines', 'record-round',
  'conclude-topic', 'query', 'replay', 'export-lineage', 'check-novelty', 'check', 'consume', 'append', 'summary',
  'fingerprint', 'lookup', 'record-success', 'record-failure', 'tree', 'harvest', 'validate', 'apply', 'vote',
  'rollback', 'export', 'import', 'promote', 'host-config', 'config', 'build', 'serve', 'setup', 'theory-reality',
  'reviewer-triage', 'subtrack', 'test', 'set-policy', 'clear',
]);

function parseCliPositionalsAndFlags(argv) {
  const positionals = [];
  const flagTokens = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (typeof tok === 'string' && tok.startsWith('--')) {
      const eqIdx = tok.indexOf('=');
      if (eqIdx > 2) {
        flagTokens.push(tok.slice(0, eqIdx), tok.slice(eqIdx + 1));
        continue;
      }
      const key = tok.slice(2);
      const next = argv[i + 1];
      flagTokens.push(tok);
      const isUpcomingPositional =
        next !== undefined &&
        ((positionals.length === 0 && KNOWN_POSITIONAL_CMDS.has(next)) ||
          (positionals.length === 1 && KNOWN_POSITIONAL_SUBS.has(next)) ||
          (positionals.length === 2 &&
            positionals[0] === 'memory' &&
            positionals[1] === 'query' &&
            VALID_MEMORY_QUERIES.has(next.toLowerCase())));
      if (
        next !== undefined &&
        !next.startsWith('--') &&
        (!KNOWN_CLI_BOOLEAN_FLAGS.has(key) || /^(?:true|false|1|0|yes|no)$/i.test(next) || !isUpcomingPositional)
      ) {
        flagTokens.push(next);
        i++;
      }
    } else if (typeof tok === 'string') {
      positionals.push(tok);
    }
  }
  return { positionals, flags: parseSafeFlags(flagTokens) };
}

function readWorkspaceJsonPayloadFlag(cwd, rawFile) {
  if (!rawFile) return null;
  const resolved = resolveInsideWorkspace(path.resolve(cwd), String(rawFile), 'json payload file');
  const parsed = JSON.parse(fs.readFileSync(resolved.absPath, 'utf8'));
  if (!isPlainObject(parsed)) {
    throw makeError('INVALID_JSON_PAYLOAD_FILE', `JSON payload file "${rawFile}" must contain a JSON object.`);
  }
  return parsed;
}

function parseListFlagParam(rawVal) {
  if (rawVal === undefined || rawVal === null || rawVal === '') return [];
  if (Array.isArray(rawVal)) return rawVal;
  const s = String(rawVal).trim();
  if (!s) return [];
  if (s.startsWith('[')) {
    const parsed = parseJsonParam(s, null);
    if (!Array.isArray(parsed)) throw makeError('INVALID_JSON_ARRAY_PARAM', `Expected JSON array, got: ${s}`);
    return parsed;
  }
  return s.split(',').map((item) => item.trim()).filter(Boolean);
}

function enrichUltraCandidatesWithFlags(rawCandidates, flags) {
  const list = Array.isArray(rawCandidates) ? rawCandidates : [];
  const devFlag = flags['assumption-deviations'] ?? flags['theory-deviation-note'];
  const takeFlag = flags['empirical-takeaway'];
  if (devFlag === undefined && takeFlag === undefined) return list;
  return list.map((c) => {
    if (!isPlainObject(c)) return c;
    return {
      ...c,
      ...(devFlag !== undefined && c.assumptionDeviations === undefined && c.theoryDeviationNote === undefined ? { assumptionDeviations: devFlag } : {}),
      ...(takeFlag !== undefined && c.empiricalTakeaway === undefined ? { empiricalTakeaway: takeFlag } : {}),
    };
  });
}

const isMain = isDirectExecution(import.meta.filename);
if (isMain) {
  const { positionals, flags } = parseCliPositionalsAndFlags(process.argv.slice(2));
  const [cmd, sub, arg3] = positionals;
  let asJson = flags.json === true || /^(?:true|1|yes)$/i.test(String(flags.json ?? ''));
  const cwd = flags.cwd ? String(flags.cwd) : process.cwd();

  try {
    asJson = parseStrictBoolean(flags.json, 'json', false);
    if (cmd === 'init') {
      const res = initResearchWorkspace({
        cwd,
        entryType: flags.entry || 'C',
        preset: flags.preset || 'standard',
        maxRounds: flags['max-rounds'] ?? 5,
        maxGpuHours: flags['max-gpu-hours'] ?? 8,
        maxWallMinutes: flags['max-wall-minutes'] ?? 240,
        maxApiUsd: flags['max-api-usd'] ?? 20,
        maxTokens: flags['max-tokens'] ?? 2000000,
        maxActiveSlots: flags['max-active-slots'] ?? 2,
        minSignificantDelta: flags['min-delta'] ?? 0.005,
        diminishingReturnsLimit: flags['diminishing-limit'] ?? 3,
        overwrite: parseStrictBoolean(flags.force, 'force', false),
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : `LEDGER_INIT: ${res.budgetPath}`);
    } else if (cmd === 'project-init' || cmd === 'init-project') {
      const res = initProjectWorkspace({
        cwd, mode: flags.mode || 'auto', csDomain: flags.domain || 'general-cs', preset: flags.preset || 'standard',
        entryType: flags.entry || 'C', roundsPerTopic: flags['rounds-per-topic'] ?? 10,
        maxOptRoundsPerTopic: flags['max-opt-rounds-per-topic'] ?? flags['max-opt-rounds'],
        paradigmStagnationTopics: flags['paradigm-stagnation-topics'],
        incubationTopicsPerGen: flags['incubation-topics'] ?? flags['incubation-topics-per-gen'],
        mountPaths: flags['mount-paths'] || '', mountData: flags['mount-data'] || '', mountCode: flags['mount-code'] || '',
        topic: flags.topic || 'T1', topics: flags.topics || '', title: flags.title || 'Primary Research Topic',
        maxRounds: flags['max-rounds'], maxGpuHours: flags['max-gpu-hours'] ?? 8, maxWallMinutes: flags['max-wall-minutes'] ?? 240,
        maxApiUsd: flags['max-api-usd'] ?? 20, maxTokens: flags['max-tokens'] ?? 2000000, maxActiveSlots: flags['max-active-slots'] ?? 2,
        minSignificantDelta: flags['min-delta'] ?? 0.005, diminishingReturnsLimit: flags['diminishing-limit'] ?? 0,
        requireKickoff: flags['require-kickoff'], kickoffGate: flags['kickoff-gate'] || '',
        autoApproveKickoff: flags['auto-approve-kickoff'], interactionMode: flags['interaction-mode'] || 'autonomous',
        retroMode: flags['retro-mode'] || '', thinkingMode: flags['thinking-mode'] || flags.thinking || 'standard',
        userSeed: flags['user-seed'] || '', force: parseStrictBoolean(flags.force, 'force', false),
      });
      promoteRecentWorkspaceStickySession(cwd, { source: 'ledger:project-init' });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `PROJECT_INIT: mode=${res.mode} thinkingMode=${res.thinkingMode} interactionMode=${res.interactionMode} retroMode=${res.retroMode} domain=${res.csDomain} activeTopic=${res.activeTopic} kickoffApproved=${res.project.kickoffApproved} (${res.projectPath})`
      );
    } else if (cmd === 'thinking-mode' || (cmd === 'memory' && sub === 'thinking-mode')) {
      const targetFlagMode =
        flags['thinking-mode'] ??
        flags.mode ??
        (cmd === 'thinking-mode' && (sub === 'lite' || sub === 'standard' || sub === 'ultra') ? sub : arg3);
      if (cmd === 'thinking-mode' && sub === 'status' && !flags['thinking-mode'] && !flags.mode) {
        const res = memoryQuery({ cwd, mode: 'advisor', topic: flags.topic || '' });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `THINKING_MODE_STATUS [${res.topicId}]: mode=${res.thinkingMode} recommendUltraUpgrade=${res.thinkingGearShift.recommendUltraUpgrade}`
        );
      } else {
        const res = setThinkingMode({
          cwd,
          topic: flags.topic || '',
          thinkingMode: targetFlagMode,
          userSeed: flags['user-seed'] || '',
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `THINKING_MODE_UPDATED [${res.topicId}]: ${res.previousMode} -> ${res.thinkingMode} (scope=${res.scope})`
        );
      }
    } else if (cmd === 'brainstorm') {
      const filePayload = readWorkspaceJsonPayloadFlag(cwd, flags.file);
      const isUltraSessionPayload = Boolean(
        filePayload?.structuralProblem || flags['structural-problem']
      );
      if (isUltraSessionPayload) {
        const rawCands = flags.candidates !== undefined ? parseListFlagParam(flags.candidates) : filePayload?.candidates || [];
        const res = recordUltraTransferSession({
          cwd,
          topicId: flags.topic || filePayload?.topicId || null,
          entryMode: flags['entry-mode'] || filePayload?.entryMode,
          userSeed: flags['user-seed'] ?? filePayload?.userSeed ?? '',
          structuralProblem: flags['structural-problem'] ?? filePayload?.structuralProblem,
          tracks: flags.tracks !== undefined ? parseListFlagParam(flags.tracks) : filePayload?.tracks || [],
          candidates: enrichUltraCandidatesWithFlags(rawCands, flags),
          polishRounds: flags['polish-rounds'] ?? filePayload?.polishRounds ?? 1,
          discarded: flags.discarded !== undefined ? parseListFlagParam(flags.discarded) : filePayload?.discarded || [],
          caps: filePayload?.caps,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `ULTRA_BRAINSTORM_RECORDED: routes=${res.survivingCandidates.length} (${res.recordRelPath})`
        );
      } else {
        const scopeVal =
          (sub === 'topic' || sub === 'method' || sub === 'paradigm' ? sub : '') ||
          flags.scope ||
          filePayload?.scope ||
          (flags.topic || filePayload?.topicId ? 'method' : 'topic');
        const res = recordTopicBrainstorm({
          cwd,
          topicId: flags.topic || filePayload?.topicId || null,
          scope: scopeVal,
          thinkingMode: flags['thinking-mode'] || flags.mode || filePayload?.thinkingMode,
          lenses: flags.lenses !== undefined ? parseListFlagParam(flags.lenses) : filePayload?.lenses || [],
          candidates: flags.candidates !== undefined ? parseListFlagParam(flags.candidates) : filePayload?.candidates || [],
          selected: flags.selected !== undefined ? parseListFlagParam(flags.selected) : filePayload?.selected || [],
          discarded: flags.discarded !== undefined ? parseListFlagParam(flags.discarded) : filePayload?.discarded || [],
          archGeneration: flags['arch-generation'] || flags.generation || filePayload?.archGeneration || 'G2',
          exhaustedFamily: flags['exhausted-family'] || filePayload?.exhaustedFamily || '',
          exhaustedParadigms: flags['exhausted-paradigms'] !== undefined ? parseListFlagParam(flags['exhausted-paradigms']) : filePayload?.exhaustedParadigms || [],
          stagnantTopics: flags['stagnant-topics'] !== undefined ? parseListFlagParam(flags['stagnant-topics']) : filePayload?.stagnantTopics || [],
          frameworkAutopsy: flags['framework-autopsy'] || flags.autopsy || filePayload?.frameworkAutopsy || '',
        });
        console.log(asJson ? JSON.stringify(res, null, 2) : `BRAINSTORM_RECORDED: ${res.summary} (${res.recordRelPath})`);
      }
    } else if (cmd === 'ultra-transfer') {
      const filePayload = readWorkspaceJsonPayloadFlag(cwd, flags.file);
      const rawCands = flags.candidates !== undefined ? parseListFlagParam(flags.candidates) : filePayload?.candidates || [];
      const res = recordUltraTransferSession({
        cwd,
        topicId: flags.topic || filePayload?.topicId || null,
        entryMode: flags['entry-mode'] || filePayload?.entryMode,
        userSeed: flags['user-seed'] ?? filePayload?.userSeed ?? '',
        structuralProblem: flags['structural-problem'] ?? filePayload?.structuralProblem,
        tracks: flags.tracks !== undefined ? parseListFlagParam(flags.tracks) : filePayload?.tracks || [],
        candidates: enrichUltraCandidatesWithFlags(rawCands, flags),
        polishRounds: flags['polish-rounds'] ?? filePayload?.polishRounds ?? 1,
        discarded: flags.discarded !== undefined ? parseListFlagParam(flags.discarded) : filePayload?.discarded || [],
        caps: filePayload?.caps,
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `ULTRA_TRANSFER_RECORDED: routes=${res.survivingCandidates.length} (${res.recordRelPath})`
      );
    } else if (cmd === 'ultra-probe') {
      const filePayload = readWorkspaceJsonPayloadFlag(cwd, flags.file);
      const res = recordUltraMicroProbe({
        cwd,
        topicId: flags.topic || filePayload?.topicId || null,
        candidateId: flags.candidate || flags['candidate-id'] || sub || filePayload?.candidateId || '',
        scriptRelPath: flags.script || flags['script-path'] || flags['script-rel-path'] || filePayload?.scriptRelPath || '',
        durationSec: flags['duration-sec'] ?? flags.duration ?? filePayload?.durationSec ?? 0,
        lineCount: flags.lines ?? flags['line-count'] ?? filePayload?.lineCount ?? 0,
        passed: flags.passed !== undefined ? parseStrictBoolean(flags.passed, 'passed', false) : Boolean(filePayload?.passed),
        signalSummary: flags.signal || flags['signal-summary'] || filePayload?.signalSummary || '',
        theoryDeviationNote: flags['theory-deviation-note'] ?? flags['assumption-deviations'] ?? filePayload?.theoryDeviationNote ?? '',
        assumptionDeviations: flags['assumption-deviations'] ?? filePayload?.assumptionDeviations ?? '',
        empiricalTakeaway: flags['empirical-takeaway'] ?? filePayload?.empiricalTakeaway ?? '',
        probeScope: flags['probe-scope'] || flags.scope || filePayload?.probeScope || 'micro',
        hostDependency: flags['host-dependency'] || filePayload?.hostDependency || '',
        empiricalOverridesTheory:
          flags['empirical-overrides-theory'] !== undefined
            ? parseStrictBoolean(flags['empirical-overrides-theory'], 'empirical-overrides-theory', true)
            : filePayload?.empiricalOverridesTheory,
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `ULTRA_MICRO_PROBE_RECORDED: candidate=${res.candidateId} verified=${res.microProbeVerified} verdict=${res.empiricalVerdict} (${res.recordRelPath})`
      );
    } else if (cmd === 'rigor-check') {
      const filePayload = readWorkspaceJsonPayloadFlag(cwd, flags.file);
      const res = runWorkspaceRigorCheck({ cwd, topic: flags.topic || '', check: flags.check || sub || '', flags, filePayload });
      console.log(asJson ? JSON.stringify(res, null, 2) : `RIGOR_CHECK [${res.check}]: ${res.verdict || (res.ok ? 'PASS' : 'BLOCK')}`);
      if (!res.ok) process.exit(2);
    } else if (cmd === 'decision' && (sub === 'status' || !sub)) {
      const res = decisionStatus({ cwd });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `DECISION_STATUS: ${res.status} (interactionMode=${res.interactionMode} pending=${
              res.pendingUserDecision ? `${res.pendingUserDecision.decisionId}:${res.pendingUserDecision.kind}` : 'none'
            })`
      );
    } else if (cmd === 'decision' && sub === 'request') {
      const res = requestOrRecordDecision({
        cwd,
        kind: flags.kind || '',
        topic: flags.topic,
        round: flags.round,
        title: flags.title || '',
        originalPlan: flags['original-plan'] || flags.plan || '',
        finding: flags.finding || flags['empirical-finding'] || '',
        evidenceRefs: flags['evidence-refs'] ?? flags['evidence-ref'] ?? flags.evidence ?? '',
        options: flags.options,
        recommended: flags.recommended || 'A',
        targetSlug: flags['target-slug'] || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `DECISION_${res.status}: ${res.decisionId} kind=${res.kind} mode=${res.interactionMode}${
              res.userDecisionRequired ? ` brief=${res.briefPath}` : ''
            }`
      );
    } else if (cmd === 'decision' && sub === 'approve') {
      const res = approveDecision({
        cwd,
        id: flags.id || flags['decision-id'] || '',
        choice: flags.choice || '',
        note: flags.note || '',
        switchMode: flags['switch-mode'] || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `DECISION_APPROVED: ${res.decisionId} choice=${res.choice} mode=${res.interactionMode}${
              res.activatedNextTopic ? ` nextTopic=${res.activatedNextTopic}` : ''
            }`
      );
    } else if (cmd === 'decision' && sub === 'policy') {
      const res = setDecisionPolicy({
        cwd,
        mode: flags.mode || flags['interaction-mode'] || '',
        note: flags.note || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `DECISION_POLICY_UPDATED: ${res.previousMode} -> ${res.interactionMode} (${res.decisionId})`
      );
    } else if (cmd === 'kickoff' && (sub === 'status' || !sub)) {
      const res = kickoffStatus({ cwd });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `KICKOFF_STATUS: ${res.status} (kickoffRequired=${res.kickoffRequired} kickoffApproved=${res.kickoffApproved} brief=${res.briefPath})`
      );
    } else if (cmd === 'kickoff' && sub === 'approve') {
      const res = kickoffApprove({
        cwd,
        note: flags.note || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `KICKOFF_APPROVED: brief=${res.briefPath} tacticsLocked=${res.tacticsLocked} ledger=${res.ledgerEntryId}`
      );
    } else if (cmd === 'layout-check') {
      const res = checkWorkspaceLayout({ cwd, strict: parseStrictBoolean(flags.strict, 'strict', false) });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.ok) {
        console.log(`LAYOUT_CHECK: PASS (${res.checkedDir})`);
      } else {
        console.error(
          `LAYOUT_CHECK: FAIL (${res.violationCount} violation(s))\n` +
            res.violations.map((v) => `  - [${v.rule}] ${v.detail}`).join('\n')
        );
      }
      process.exit(res.ok ? 0 : 2);
    } else if (cmd === 'evolution' && sub === 'propose') {
      const res = evolutionPropose({
        cwd,
        topic: flags.topic || 'T1',
        round: flags.round ?? 1,
        roundMode: flags['round-mode'] || flags.mode || 'search',
        branch: flags.branch || 'b1',
        layer: flags.layer || 'L3',
        operator: flags.operator || 'local_mutation',
        modality: flags.modality || 'code-patch',
        site: flags.site || '',
        parent: flags.parent || 'R0',
        dataParent: flags['data-parent'] || '',
        donors: flags.donors || '',
        hypothesis: flags.hypothesis || '',
        counterfactual: flags.counterfactual,
        ifSupports: flags['if-supports'] || '',
        ifFalsifies: flags['if-falsifies'] || '',
        sharedZone: flags['shared-zone'] || '',
        bottleneckEvidence: flags['bottleneck-evidence'] || '',
        competingExplanation: flags['competing-explanation'] || '',
        inspirationArchetype: flags['inspiration-archetype'] || flags.archetype || '',
        paradigmFamily: flags['paradigm-family'] || '',
        originTrack: flags['origin-track'] || '',
        strippedComponents: flags['stripped-components'] || flags['pruned-components'] || '',
        claimId: flags['claim-id'] || flags['claim-ids'] || '',
        ablationRole: flags['ablation-role'] || '',
        paperRowLabel: flags['paper-row-label'] || '',
        rqLabel: flags['rq-label'] || '',
        costRatio: flags['cost-ratio'],
        predictedMetrics: flags['predicted-metrics'] ?? null,
        mechanisms: flags.mechanisms || '',
        innovationCount: flags['innovation-count'],
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `EVOLUTION_PROPOSED: ${res.topicId}/${res.roundId}/${res.branchId} op=${res.proposal.operator} (${res.proposalPath})`
      );
    } else if (cmd === 'evolution' && sub === 'freeze-matrix') {
      const res = evolutionFreezeMatrix({
        cwd,
        topic: flags.topic || 'T1',
        round: flags.round ?? 1,
        mode: flags.mode || flags['round-mode'] || 'search',
        kind: flags.kind || '',
        claims: flags.claims ?? null,
        feedbackSummary: flags['feedback-summary'] || flags.feedback || '',
        waves: flags.waves,
        thinkingMode: flags['thinking-mode'] || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `EVOLUTION_MATRIX_FROZEN: ${res.topicId}/${res.roundId} mode=${res.roundMode} branches=${res.branchCount} (${res.matrixPath})`
      );
    } else if (cmd === 'evolution' && sub === 'challenge') {
      const res = evolutionChallenge({
        cwd,
        topic: flags.topic || 'T1',
        round: flags.round,
        role: flags.role || '',
        kind: flags.kind || '',
        claim: flags.claim || '',
        evidenceRefs: flags['evidence-refs'] ?? flags['evidence-ref'] ?? flags.evidence ?? '',
        sanityChecked: flags['sanity-checked'] ?? flags.sanity,
        proposedAction: flags['proposed-action'] || flags.action || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `EVOLUTION_CHALLENGE_FILED: ${res.challengeId} (${res.topicId}/${res.roundId} kind=${res.kind} role=${res.role})`
      );
    } else if (cmd === 'evolution' && sub === 'audit-challenge') {
      const res = evolutionAuditChallenge({
        cwd,
        topic: flags.topic || 'T1',
        challengeId: flags['challenge-id'] || flags.challenge || flags.id || '',
        verdict: flags.verdict || '',
        q1ImplClean: flags['q1-impl-clean'] ?? flags.q1,
        q2FairnessChecked: flags['q2-fairness-checked'] ?? flags.q2,
        q3SunkCostChecked: flags['q3-sunk-cost-checked'] ?? flags.q3,
        reviewerRef: flags['reviewer-ref'] || flags.reviewer || '',
        reopenKickoff: flags['reopen-kickoff'],
        rationale: flags.rationale || flags.reason || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `EVOLUTION_CHALLENGE_AUDITED: ${res.challengeId} verdict=${res.verdict} status=${res.status}`
      );
    } else if (cmd === 'memory' && (sub === 'add-topic' || sub === 'init')) {
      const res = memoryAddTopic({
        cwd,
        topic: sub === 'init' ? flags.topic || 'T1' : flags.topic,
        title: flags.title || '',
        sharedHarness: flags['shared-harness'] || 'default',
        bottleneckTarget: flags['bottleneck-target'] || '',
        thinkingMode: flags['thinking-mode'] || flags.mode,
        userSeed: flags['user-seed'] || '',
        archGeneration: flags['arch-generation'] || flags.generation || '',
        paradigmFamily: flags['paradigm-family'] || '',
        originTrack: flags['origin-track'] || '',
        maxOptRoundsPerTopic: flags['max-opt-rounds-per-topic'] ?? flags['max-opt-rounds'],
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : `MEMORY_TOPIC_ADDED: ${res.topicId} (${res.status} thinkingMode=${res.thinkingMode})`);
    } else if (cmd === 'memory' && sub === 'lock-baselines') {
      const res = memoryLockBaselines({
        cwd,
        topic: flags.topic,
        baselines: flags.baselines,
        skipped: flags.skipped || '[]',
        oracleHeadroom: flags['oracle-headroom'],
        primaryMetricKey: flags['primary-metric'] || '',
        higherIsBetter: flags['higher-is-better'],
        canonicalTestCount: flags['canonical-test-count'],
        canonicalTestIdsSha256: flags['canonical-test-ids-sha256'],
        substituted: flags.substituted,
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `MEMORY_BASELINES_LOCKED: topic=${res.topicId} locked=[${res.lockedBaselines.join(', ')}]`
      );
    } else if (cmd === 'memory' && sub === 'record-round') {
      const res = memoryRecordRound({
        cwd,
        topic: flags.topic,
        round: flags.round,
        parent: flags.parent || 'R0',
        dataParent: flags['data-parent'],
        dataPipeline: flags['data-pipeline'] || '',
        site: flags.site,
        modality: flags.modality || 'code-plugin',
        kind: flags.kind || 'explore',
        beatSota: flags['beat-sota'],
        metrics: flags.metrics || '{}',
        summary: flags.summary || '',
        deadEnd: flags['dead-end'] || '',
        strict: parseStrictBoolean(flags.strict, 'strict', false),
        roundMode: flags['round-mode'] || flags.mode,
        contributionType: flags['contribution-type'],
        winner: flags.winner ?? flags['selected-branch'],
        complementary: flags.complementary,
        operator: flags.operator,
        layer: flags.layer,
        donors: flags.donors,
        cost: flags.cost,
        experienceItems: flags['experience-items'] ?? flags['experience-updates'],
        perSampleEnvelope: flags['per-sample-envelope'],
        checklistItems: flags['checklist-items'],
        antiShortcutVerified: flags['anti-shortcut-verified'],
        q2AntiShortcutVerified: flags['q2-anti-shortcut-verified'],
        e1EnhancedBaselineVerified: flags['e1-enhanced-baseline-verified'],
        a2IsoCapacityAblationVerified: flags['a2-iso-capacity-ablation-verified'],
        a3CollateralClean: flags['a3-collateral-clean'],
        e2LifecycleCostVerified: flags['e2-lifecycle-cost-verified'],
        r2ReversalBoundaryVerified: flags['r2-reversal-boundary-verified'],
        bridgesVerified: flags['bridges-verified'],
        occamTolerance: flags['occam-tolerance'],
        claims: flags.claims ?? null,
        requestPruningDecision: flags['request-pruning-decision'],
        prune: flags.prune !== undefined ? flags.prune : true,
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        const warnSuffix = res.warnings.length > 0 ? `\nWARNINGS:\n  - ${res.warnings.join('\n  - ')}` : '';
        console.log(
          `MEMORY_ROUND_RECORDED: ${res.topicId}/${res.roundId} track=${res.currentTrack} sealed=${res.sealedPath}${warnSuffix}`
        );
      }
    } else if (cmd === 'memory' && sub === 'conclude-topic') {
      const res = memoryConcludeTopic({
        cwd,
        topic: flags.topic,
        reproPassed: flags['repro-passed'],
        noveltyClear: flags['novelty-clear'],
        earlyReason: flags['early-reason'] || 'NONE',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `TOPIC_CONCLUDED: ${res.topicId} verdict=${res.verdict}${res.nextActiveTopic ? ` nextTopic=${res.nextActiveTopic}` : ''}`
      );
    } else if (cmd === 'memory' && sub === 'query') {
      const qMode = arg3 || flags.type || flags.mode || 'brief';
      const res = memoryQuery({
        cwd,
        mode: qMode,
        type: flags.type || '',
        topic: flags.topic || '',
        allTopics: parseStrictBoolean(flags['all-topics'], 'all-topics', false),
        contributionType: flags['contribution-type'] || '',
        subtrack: flags.subtrack || '',
        role: flags.role || 'res-reviewer',
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.query === 'brief') {
        const champTxt = res.champion ? `${res.champion.roundId} (${res.champion.methodPath})` : 'none';
        console.log(
          `MEMORY_BRIEF [${res.topicId}]: rounds=${res.completedRounds}/${res.roundsPerTopic} track=${res.currentTrack} champion=${champTxt} focus="${res.recommendedNextFocus}"`
        );
      } else if (res.query === 'best') {
        console.log(
          res.champion
            ? `MEMORY_BEST [${res.topicId}]: ${res.champion.roundId} path=${res.champion.methodPath} metric=${res.champion.primaryMetric}`
            : `MEMORY_BEST [${res.topicId}]: none`
        );
      } else {
        console.log(JSON.stringify(res, null, 2));
      }
    } else if (cmd === 'memory' && sub === 'replay') {
      const res = memoryReplay({
        cwd,
        topic: flags.topic || 'T1',
        budget: flags.budget ?? flags['max-cost'],
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `MEMORY_REPLAY [${res.topicId}]: status=${res.status} completedRounds=${res.completedRounds}`
      );
    } else if (cmd === 'memory' && sub === 'export-lineage') {
      const res = memoryExportLineage({
        cwd,
        topic: flags.topic || 'T1',
        outDir: flags['out-dir'] || flags.out || 'work/deliverables/paper-kit/results',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `LINEAGE_EXPORTED [${res.topicId}]: candidates=${res.candidatesCount} csv=${res.csvPath} series=${res.seriesPath}`
      );
    } else if (cmd === 'novelty-check' || (cmd === 'memory' && sub === 'check-novelty')) {
      const res = checkNoveltyAudit({
        cwd,
        topic: flags.topic,
        stage: flags.stage || 'init',
        file: flags.file,
        status: flags.status || 'CLEAR',
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.ok) {
        console.log(`NOVELTY_CHECK: PASS (${res.topicId} stage=${res.stage} status=${res.status})`);
      } else {
        console.error(`NOVELTY_CHECK: FAIL (${res.code})\n  - ${res.errors.join('\n  - ')}`);
      }
      process.exit(res.ok ? 0 : 2);
    } else if (cmd === 'doc' && sub === 'init') {
      const res = initHumanDocs({
        cwd,
        topic: flags.topic || '',
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `DOC_INIT: created=${res.createdFiles.length} existing=${res.existingFiles.length}`
      );
    } else if (cmd === 'doc' && sub === 'check') {
      const boolPaperKit = parseStrictBoolean(flags['paper-kit'], 'paper-kit', false);
      const boolPaperDraft =
        flags['with-paper-draft'] !== undefined
          ? parseStrictBoolean(flags['with-paper-draft'], 'with-paper-draft', false)
          : parseStrictBoolean(flags['require-paper-draft'], 'require-paper-draft', false);
      const boolDataProfile = parseStrictBoolean(flags['data-profile'], 'data-profile', false);
      const boolRetroReport = parseStrictBoolean(flags['retro-report'], 'retro-report', false);
      const targetDocFile = flags.file ? String(flags.file) : '';
      const explicitDeliverables =
        flags.deliverables !== undefined ? parseStrictBoolean(flags.deliverables, 'deliverables', true) : undefined;
      const res = checkHumanDocs({
        cwd,
        topic: flags.topic || '',
        requireTopicDoc:
          !boolPaperKit &&
          !boolPaperDraft &&
          !Boolean(explicitDeliverables) &&
          !boolDataProfile &&
          !boolRetroReport &&
          !targetDocFile,
        checkDeliverables: explicitDeliverables !== false,
        requirePaperKit: boolPaperKit,
        requirePaperDraft: boolPaperDraft,
        requireDataProfile: boolDataProfile,
        requireRetroReport: boolRetroReport,
        targetFile: targetDocFile,
      });
      if (asJson) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.ok) {
        console.log(`DOC_CHECK: PASS (${res.checkedFiles.length} file(s) verified)`);
      } else {
        console.error(
          `DOC_CHECK: FAIL (${res.violationCount} violation(s))\n` +
            res.violations.map((v) => `  - [${v.rule}] ${v.detail}`).join('\n')
        );
      }
      process.exit(res.ok ? 0 : 2);
    } else if (cmd === 'budget' && sub === 'status') {
      const res = getBudgetStatus({ cwd });
      console.log(
        asJson
          ? JSON.stringify({ status: res.status, maxRatio: res.maxRatio, ratios: res.ratios, limits: res.limits, consumed: res.consumed }, null, 2)
          : `BUDGET_STATUS: ${res.status} (maxRatio=${res.maxRatio})`
      );
    } else if (cmd === 'budget' && sub === 'consume') {
      const res = consumeBudget({
        cwd,
        rounds: flags.rounds ?? 0,
        gpuHours: flags['gpu-hours'] ?? 0,
        wallMinutes: flags['wall-minutes'] ?? 0,
        apiUsd: flags['api-usd'] ?? 0,
        tokens: flags.tokens ?? 0,
      });
      console.log(
        asJson
          ? JSON.stringify(
              {
                status: res.status,
                maxRatio: res.maxRatio,
                ratios: res.ratios,
                consumed: res.consumed,
                ...(res.decisionId
                  ? {
                      decisionId: res.decisionId,
                      decisionStatus: res.decisionStatus,
                      userDecisionRequired: res.userDecisionRequired,
                      pendingUserDecision: res.pendingUserDecision,
                      briefPath: res.briefPath,
                    }
                  : {}),
              },
              null,
              2
            )
          : `BUDGET_STATUS: ${res.status} (maxRatio=${res.maxRatio})`
      );
    } else if (cmd === 'smoke-gate') {
      const res = recordSmokeGate({
        cwd,
        round: flags.round ?? 1,
        route: flags.route || 'main',
        passed: flags.passed,
        artifact: flags.artifact || '',
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : `SMOKE_GATE_RECORDED: ${res.key} passed=${res.gate.passed}`);
    } else if (cmd === 'schedule-approve') {
      const res = approveSchedule({
        cwd,
        round: flags.round ?? 1,
        route: flags.route || 'main',
        fingerprint: flags.fingerprint || '',
        priority: flags.priority ?? 0,
        slotCost: flags['slot-cost'] ?? 1,
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : res.statusLine + (res.reason ? ` (${res.reason})` : ''));
      process.exit(res.ok ? 0 : 3);
    } else if (cmd === 'slot-release') {
      const res = releaseSlot({
        cwd,
        round: flags.round ?? 1,
        route: flags.route || 'main',
        promoteNext: parseStrictBoolean(flags['promote-next'], 'promote-next', false),
      });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `SLOT_RELEASED: ${res.key} (released=${res.released}, nextReady=${res.nextReady ? res.nextReady.key : 'none'})`
      );
    } else if (cmd === 'queue-status') {
      const res = getQueueStatus({ cwd });
      console.log(
        asJson
          ? JSON.stringify(res, null, 2)
          : `QUEUE_STATUS: active=${res.activeSlotsUsed}/${res.maxActiveSlots === 0 ? 'unlimited' : res.maxActiveSlots}, queued=${res.queueLength}, nextReady=${res.nextReady ? res.nextReady.key : 'none'}`
      );
    } else if (cmd === 'ledger' && sub === 'append') {
      const res = appendLedgerEntry({
        cwd,
        entryId: flags.id,
        round: flags.round ?? 1,
        parentId: flags.parent ?? null,
        routeId: flags.route || 'main',
        csDomain: flags.domain || 'general-cs',
        hypothesis: flags.hypothesis || '',
        rationale: flags.rationale || '',
        atomicChange: flags.change || '',
        dataVersion: flags['data-version'] || '',
        selectionRationale: flags['selection-rationale'] || '',
        cost: flags.cost ?? null,
        costGpuHours: flags['cost-gpu-hours'],
        costWallMinutes: flags['cost-wall-minutes'],
        costApiUsd: flags['cost-api-usd'],
        costTokens: flags['cost-tokens'],
        configFingerprint: flags.fingerprint || '',
        smokePassed: flags['smoke-passed'] ?? true,
        metrics: flags.metrics || '{}',
        deltaFromParent: flags.delta ?? 0,
        outcomeType: flags.outcome || 'POSITIVE',
        reviewVerdict: flags.verdict || 'PASS',
        evolveDecision: flags.decision || 'KEEP',
        debugDepth: flags['debug-depth'],
        evidencePaths: flags.evidence || '',
        externalBlocker: parseStrictBoolean(flags['external-blocker'], 'external-blocker', false),
        topic: flags.topic || '',
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : `LEDGER_APPENDED: ${res.entry.entryId} (${res.entry.evolveDecision})`);
    } else if (cmd === 'ledger' && sub === 'summary') {
      const fmt = String(flags.format || (asJson ? 'json' : 'markdown')).toLowerCase();
      const res = summarizeLedger({ cwd, format: fmt === 'markdown' ? 'markdown' : 'json' });
      console.log(typeof res === 'string' ? res.trimEnd() : JSON.stringify(res, null, 2));
    } else if (cmd === 'cache' && sub === 'fingerprint') {
      const res = computeConfigFingerprint({
        codeHash: flags['code-hash'] || '',
        datasetVersion: flags.dataset || '',
        methodParams: flags.method || '{}',
        envSpec: flags.env || '',
        seed: flags.seed || '',
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : res.fingerprint);
    } else if (cmd === 'cache' && sub === 'lookup') {
      const res = lookupCache({ cwd, fingerprint: flags.fingerprint });
      console.log(asJson ? JSON.stringify(res, null, 2) : `CACHE_HIT: ${res.hit} (${res.reason})`);
    } else if (cmd === 'cache' && sub === 'record-success') {
      const res = recordCacheSuccess({
        cwd,
        fingerprint: flags.fingerprint,
        artifactDir: flags['artifact-dir'],
        metrics: flags.metrics || '{}',
        round: flags.round ?? 1,
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : `CACHE_RECORDED: ${res.entry.fingerprint}`);
    } else if (cmd === 'cache' && sub === 'record-failure') {
      const res = recordCacheFailure({
        cwd,
        fingerprint: flags.fingerprint,
        failureKind: flags['failure-kind'],
        error: flags.error || '',
        maxRetries: flags['max-retries'] ?? 2,
      });
      console.log(asJson ? JSON.stringify(res, null, 2) : `CACHE_FAILURE_ACTION: ${res.action}`);
    } else if (cmd === 'retro') {
      const wisdomDirFlag = flags['wisdom-dir'] || flags.wisdom || undefined;
      const homeDirFlag = flags.home || flags['home-dir'] || undefined;
      const nowDateFlag = flags.now || flags['now-date'] || undefined;

      if (sub === 'init') {
        const res = ensureWisdomInitialized({
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_WISDOM_READY: ${res.wisdomDir} (gen=${res.generation} M=${res.methodologyCount} KB=${res.cardCount})`
        );
      } else if (sub === 'status' || !sub) {
        const res = getRetroStatus({
          cwd,
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_STATUS: healthy=${res.wisdom.healthy} gen=${res.wisdom.generation || 'uninitialized'} M=${res.wisdom.methodologyCount} KB=${res.wisdom.cardCount} stale=${res.wisdom.staleCardCount}${
                res.project
                  ? ` projectMode=${res.project.retroMode} pending=${res.project.pendingRetroApproval ? res.project.pendingRetroApproval.retroId : 'none'}`
                  : ''
              }`
        );
      } else if (sub === 'tree') {
        const res = renderWisdomTree({
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          domain: flags.domain || '',
          nowDate: nowDateFlag,
        });
        console.log(asJson ? JSON.stringify(res, null, 2) : res.formatted);
      } else if (sub === 'query') {
        const qStr = arg3 || flags.query || flags.q || '';
        const res = queryWisdom({
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          domain: flags.domain || '',
          topicFamily: flags['topic-family'] || flags.topic || '',
          query: qStr,
          phase: flags.phase || '',
          role: flags.role || '',
          transfer: parseStrictBoolean(flags.transfer, 'transfer', false),
          limit: flags.limit ?? 5,
          freshnessDays: flags['freshness-days'],
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_QUERY (${res.elapsedMs}ms, gen=${res.generation}, transfer=${res.transfer}):\n${res.formatted || '(no matching entries)'}`
        );
      } else if (sub === 'harvest') {
        const res = harvestSessionSignals({
          cwd,
          topicId: flags.topic || '',
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_HARVESTED [${res.harvest.topicId}]: userDecisions=${res.harvest.contrastivePairA.userDecisionCount} wins=${res.harvest.contrastivePairB.breakthroughRounds.length} fails=${res.harvest.contrastivePairB.failedOrDeadEndRounds.length} (${res.harvestPath})`
        );
      } else if (sub === 'validate') {
        const propFile = flags['proposal-file'] || flags.file || '';
        const propObj = propFile
          ? readRetroProposalFileSafe(cwd, String(propFile))
          : parseJsonParam(flags.proposal, null);
        const res = validateRetroProposal({
          proposal: propObj,
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_PROPOSAL_VALID: ops=${res.opCount} baseGen=${res.currentGeneration}`
        );
      } else if (sub === 'propose') {
        const propFile = flags['proposal-file'] || flags.file || '';
        const propObj = propFile ? null : parseJsonParam(flags.proposal, null);
        const res = proposeRetro({
          cwd,
          proposal: propObj,
          proposalFile: propFile ? String(propFile) : '',
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_PROPOSED: ${res.retroId} status=${res.status} mode=${res.retroMode} ops=${res.opCount} report=${res.reportPath}`
        );
      } else if (sub === 'apply') {
        const res = applyRetro({
          cwd,
          choice: flags.choice || 'A',
          onlyIds: flags['only-ids'] || flags.only || '',
          note: flags.note || '',
          auto: parseStrictBoolean(flags.auto, 'auto', false),
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_${res.status}: ${res.retroId} choice=${res.choice} applied=${res.appliedCount}${res.generation ? ` gen=${res.generation}` : ''}`
        );
      } else if (sub === 'vote') {
        const res = voteWisdom({
          cwd,
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          id: flags.id || '',
          vote: flags.vote || 'up',
          topicId: flags.topic || '',
          note: flags.note || '',
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_VOTE: ${res.id} action=${res.action} updatedAt=${res.updatedAt}`
        );
      } else if (sub === 'rollback') {
        const res = rollbackWisdom({
          cwd,
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          toGen: flags['to-gen'] || flags.to || flags.gen || arg3 || '',
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_ROLLBACK: restored=${res.restoredGeneration} M=${res.methodologyCount} KB=${res.cardCount}`
        );
      } else if (sub === 'policy') {
        const res = setRetroPolicy({
          cwd,
          mode: flags.mode || flags['retro-mode'] || arg3 || '',
          note: flags.note || '',
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_POLICY_UPDATED: ${res.previousMode} -> ${res.retroMode} (${res.retroId})`
        );
      } else if (sub === 'export') {
        const res = exportWisdomBundle({
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          outPath: flags.out || flags['out-path'] || '',
          domain: flags.domain || '',
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_EXPORTED: M=${res.methodologyCount} KB=${res.cardCount} deprecated=${res.deprecatedCount}${res.outPath ? ` -> ${res.outPath}` : ''}`
        );
      } else if (sub === 'import') {
        const res = importWisdomBundle({
          cwd,
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          inPath: flags.in || flags['in-path'] || flags.file || '',
          nowDate: nowDateFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_IMPORTED: gen=${res.generation} importedM=${res.importedMethodology} importedKB=${res.importedCards} mergedKB=${res.mergedCards} skippedDeprecated=${res.skippedDeprecated.length}`
        );
      } else if (sub === 'promote') {
        const res = promoteMethodologyToPlugin({
          cwd,
          wisdomDir: wisdomDirFlag,
          homeDir: homeDirFlag,
          id: flags.id || arg3 || '',
          pluginDir: flags['plugin-dir'] || '',
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RETRO_PROMOTED: ${res.id} -> ${res.targetPath} (total=${res.totalPromoted})`
        );
      } else {
        throw makeError(
          'UNKNOWN_RETRO_SUBCOMMAND',
          `Unknown retro subcommand "${sub}" (expected init, status, tree, query, harvest, validate, propose, apply, vote, rollback, policy, export, import, or promote).`
        );
      }
    } else if (cmd === 'portal') {
      if (sub === 'host-config') {
        const disableFlag = parseStrictBoolean(flags.disable, 'disable', false);
        const enabledFlag =
          flags.enabled !== undefined ? parseStrictBoolean(flags.enabled, 'enabled', true) : !disableFlag;
        const res = configurePortalHost({
          ...(flags['base-url'] !== undefined ? { baseUrl: String(flags['base-url']) } : {}),
          ...(flags['web-root'] !== undefined ? { webRoot: String(flags['web-root']) } : {}),
          ...(flags.prefix !== undefined ? { prefix: String(flags.prefix) } : {}),
          enabled: enabledFlag,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `PORTAL_HOST_CONFIG: enabled=${res.enabled} baseUrl=${res.baseUrl || 'none'} webRoot=${res.webRoot || 'none'} prefix=${res.prefix}`
        );
      } else if (sub === 'config') {
        const rotateToken = parseStrictBoolean(flags['rotate-token'], 'rotate-token', false);
        const rawTokenFlag = flags.token ?? flags['token-mode'];
        const tokenMode =
          rawTokenFlag !== undefined && rawTokenFlag !== true ? String(rawTokenFlag) : '';
        const res = ensureProjectPortalConfig(cwd, {
          slugName: flags.slug ? String(flags.slug) : '',
          tokenMode,
          rotateToken,
        });
        const refreshed = autoRefreshProjectPortalSafe(cwd, { includeDeliverables: false });
        const out = {
          ok: true,
          configPath: res.configPath,
          projectSlug: res.projectSlug,
          tokenMode: res.tokenMode,
          token: res.token,
          projectUrlKey: res.projectUrlKey,
          portalUrl: refreshed?.portalUrl ?? res.urls.portalUrl,
          topicUrls:
            refreshed?.topicUrls && Object.keys(refreshed.topicUrls).length > 0
              ? refreshed.topicUrls
              : res.urls.topicUrls,
          isolatedTopicUrls:
            refreshed?.isolatedTopicUrls && Object.keys(refreshed.isolatedTopicUrls).length > 0
              ? refreshed.isolatedTopicUrls
              : res.urls.isolatedTopicUrls,
          ...(refreshed?.controlPortalPath ? { controlPortalPath: refreshed.controlPortalPath } : {}),
          ...(refreshed?.webProjectDir ? { webProjectDir: refreshed.webProjectDir } : {}),
        };
        console.log(
          asJson
            ? JSON.stringify(out, null, 2)
            : `PORTAL_CONFIG: key=${out.projectUrlKey} tokenMode=${out.tokenMode} url=${out.portalUrl || 'local-only'}`
        );
      } else if (sub === 'build') {
        const noDeliverables = parseStrictBoolean(flags['no-deliverables'], 'no-deliverables', false);
        const includeDeliverables =
          flags.deliverables !== undefined
            ? parseStrictBoolean(flags.deliverables, 'deliverables', true)
            : !noDeliverables;
        const noWebSync = parseStrictBoolean(flags['no-web-sync'], 'no-web-sync', false);
        const res = buildProjectPortal({
          cwd,
          includeDeliverables,
          focusTopic: flags.topic ? String(flags.topic) : '',
          syncWeb: !noWebSync,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `PORTAL_BUILT: topics=[${res.topicIds.join(', ')}] control=${res.controlPortalPath}${
                res.deliverablePortalPath ? ` deliverables=${res.deliverablePortalPath}` : ''
              }${res.portalUrl ? ` url=${res.portalUrl}` : ''}`
        );
      } else if (sub === 'status' || !sub) {
        const res = getPortalStatus({ cwd });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `PORTAL_STATUS: key=${res.project?.projectUrlKey || 'uninitialized'} url=${res.project?.portalUrl || 'none'} webRoot=${res.host.webRoot || 'none'}`
        );
      } else if (sub === 'serve') {
        startPortalHttpServer({
          webRoot: flags['web-root'] ? String(flags['web-root']) : '',
          host: flags.host ? String(flags.host) : '127.0.0.1',
          port: flags.port !== undefined ? flags.port : 8788,
          ...(flags.prefix !== undefined ? { prefix: String(flags.prefix) } : {}),
        }).then((srv) => {
          const payload = { ok: true, host: srv.host, port: srv.port, prefix: srv.prefix, webRoot: srv.webRoot, baseUrl: srv.baseUrl };
          console.log(asJson ? JSON.stringify(payload) : `PORTAL_SERVING: ${srv.baseUrl}/ -> ${srv.webRoot} (read-only GET/HEAD, autoindex=off)`);
          const shutdown = () => srv.close().then(() => process.exit(0));
          process.once('SIGINT', shutdown);
          process.once('SIGTERM', shutdown);
        }).catch((srvErr) => {
          recordUnexpectedCliException(cwd, 'research-ledger-cli.mjs', srvErr);
          const code = srvErr?.code || 'PORTAL_SERVE_ERROR', message = srvErr instanceof Error ? srvErr.message : String(srvErr);
          if (asJson) console.log(JSON.stringify({ ok: false, code, error: message }, null, 2));
          else console.error(message);
          process.exit(2);
        });
      } else {
        throw makeError('UNKNOWN_PORTAL_SUBCOMMAND', `Unknown portal subcommand "${sub}" (expected host-config, config, build, status, or serve).`);
      }
    } else if (cmd === 'viz-check') {
      const res = runVizCheck({ cwd, topic: flags.topic ? String(flags.topic) : '', dir: flags.dir ? String(flags.dir) : sub && !sub.startsWith('--') ? String(sub) : '', style: flags.style ? String(flags.style) : 'nature', strict: parseStrictBoolean(flags.strict, 'strict', false) });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else if (res.ok) console.log(res.summary);
      else console.error(`${res.summary}\n${[...res.errors, ...(res.strict ? res.warnings : [])].map((e) => `  - [${e.rule}] ${e.file}:${e.line} ${e.detail}`).join('\n')}`);
      process.exit(res.ok ? 0 : 1);
    } else if (cmd === 'hero-viz-check') {
      const res = runHeroVizCheck({ cwd, topic: flags.topic ? String(flags.topic) : '', dir: flags.dir ? String(flags.dir) : sub && !sub.startsWith('--') ? String(sub) : '', strict: parseStrictBoolean(flags.strict, 'strict', false) });
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else if (res.ok) console.log(res.summary);
      else console.error(`${res.summary}\n${res.errors.map((e) => `  - [${e.rule}] ${e.file}:${e.line} ${e.detail}`).join('\n')}`);
      process.exit(res.ok ? 0 : 1);
    } else if (cmd === 'theory-check') {
      if (parseStrictBoolean(flags.authorize, 'authorize', false)) {
        const res = authorizeTopicTheoryAnalysis(cwd, { topic: flags.topic ? String(flags.topic) : '', trigger: flags.trigger ? String(flags.trigger) : 'user-requested', note: flags.note ? String(flags.note) : '' });
        console.log(asJson ? JSON.stringify(res, null, 2) : `THEORY_AUTHORIZED [${res.topicId}]: trigger=${res.trigger} (${res.policyPath})`);
      } else {
        const res = runTheoryCheck({ cwd, topic: flags.topic ? String(flags.topic) : '', dir: flags.dir ? String(flags.dir) : sub && !sub.startsWith('--') ? String(sub) : '', strict: parseStrictBoolean(flags.strict, 'strict', false) });
        if (asJson) console.log(JSON.stringify(res, null, 2));
        else if (res.ok) console.log(res.summary);
        else console.error(`${res.summary}\n${res.errors.map((e) => `  - [${e.rule}] ${e.file}:${e.line} ${e.detail}`).join('\n')}`);
        process.exit(res.ok ? 0 : 1);
      }
    } else if (cmd === 'image-config') {
      runImageConfigCliCommand({ sub: sub || 'status', flags, cwd, asJson }).then(({ exitCode }) => process.exit(exitCode)).catch((icErr) => {
        recordUnexpectedCliException(cwd, 'research-ledger-cli.mjs', icErr);
        console.log(asJson ? JSON.stringify({ ok: false, code: icErr?.code || 'IMAGE_CONFIG_ERROR', error: icErr.message }, null, 2) : icErr.message);
        process.exit(2);
      });
    } else {
      console.log(
        'Commands: project-init | thinking-mode [<lite|standard|ultra|status>] | brainstorm [topic|method] | ultra-transfer | ultra-probe | rigor-check [setup|theory-reality|reviewer-triage|subtrack] | kickoff <status|approve> | decision <status|request|approve|policy> | retro <init|status|tree|query|harvest|validate|propose|apply|vote|rollback|policy|export|import|promote> | portal <host-config|config|build|status|serve> | layout-check | viz-check | hero-viz-check | theory-check | image-config <set|status|test|set-policy|clear> | evolution <propose|freeze-matrix|challenge|audit-challenge> | memory <init|add-topic|thinking-mode|lock-baselines|record-round|conclude-topic|query|replay|export-lineage|check-novelty> | novelty-check | doc <init|check> | init | budget <status|consume> | smoke-gate | schedule-approve | slot-release | queue-status | ledger <append|summary> | cache <fingerprint|lookup|record-success|record-failure>'
      );
      process.exit(cmd ? 2 : 0);
    }
  } catch (err) {
    recordUnexpectedCliException(cwd, 'research-ledger-cli.mjs', err);
    const code = err?.code || 'LEDGER_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    if (asJson) {
      if (isPlainObject(err?.details)) {
        console.log(JSON.stringify(err.details, null, 2));
      } else {
        console.log(JSON.stringify({ ok: false, code, error: message }, null, 2));
      }
    } else {
      console.error(message);
    }
    process.exit(2);
  }
}

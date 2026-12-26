import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import * as ledgerFacade from '../plugin/hooks/research-ledger-cli.mjs';
import {
  approveDecision,
  buildProjectPortal,
  checkHumanDocs,
  collectProjectPortalDataset,
  evolutionFreezeMatrix,
  evolutionPropose,
  initProjectWorkspace,
  kickoffApprove,
  memoryExportLineage,
  memoryLockBaselines,
  memoryQuery,
  memoryRecordRound,
} from '../plugin/hooks/research-ledger-cli.mjs';
import {
  VALID_ABLATION_ROLES,
  evaluateComponentPruningSweep,
  inventoryChampionComponents,
  resolveEffectiveOccamTolerance,
  validateObjectiveClaimAblationPlan,
} from '../plugin/hooks/lib-experimental-rigor.mjs';
import { countChampionLineageComponents } from '../plugin/hooks/lib-epistemic-design.mjs';
import { markDecisionTurnYielded } from '../plugin/hooks/lib-decision-gate.mjs';
import { VALID_DECISION_KINDS, pluginSlug } from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  HOOK_MODULE_LINE_CEILINGS,
  validateHooksArchitectureContract,
  validatePlugin,
} from '../scripts/validate-plugin.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = pluginSlug();
const TEST_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function makeSandbox(prefix = 'eureka-v332-prune-ablation-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(root, 'ws');
  const state = path.join(root, 'state');
  const home = path.join(root, 'home');
  const wisdom = path.join(home, `.${SLUG}`, 'wisdom');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const prevEnv = {
    SWARM_STATE_ROOT: process.env.SWARM_STATE_ROOT,
    EUREKA_USER_HOME: process.env.EUREKA_USER_HOME,
    EUREKA_WISDOM_DIR: process.env.EUREKA_WISDOM_DIR,
    EUREKA_DISABLE_DETACHED_REACTOR: process.env.EUREKA_DISABLE_DETACHED_REACTOR,
    EUREKA_SWARM_ROLE: process.env.EUREKA_SWARM_ROLE,
    EUREKA_SWARM_WORKER_MODE: process.env.EUREKA_SWARM_WORKER_MODE,
  };
  process.env.SWARM_STATE_ROOT = state;
  process.env.EUREKA_USER_HOME = home;
  process.env.EUREKA_WISDOM_DIR = wisdom;
  process.env.EUREKA_DISABLE_DETACHED_REACTOR = '1';
  delete process.env.EUREKA_SWARM_ROLE;
  delete process.env.EUREKA_SWARM_WORKER_MODE;

  return {
    ws,
    cleanup() {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

function writeCleanPortfolioBrief(ws) {
  const portMd = path.join(ws, 'work', 'PORTFOLIO.md');
  fs.mkdirSync(path.dirname(portMd), { recursive: true });
  fs.writeFileSync(
    portMd,
    [
      '# 开题调研与 Swarm 作战简报（Research Portfolio）',
      '',
      '- **总目标与裁判指标**：围绕长尾序列预测，以盲测准确率与最弱切片得分为客观裁判。',
      '- **活路线声明**：突破基线后先做全组件剪枝定型最优精简分支，再开展创新点对齐多变体消融。',
      '',
    ].join('\n'),
    'utf8'
  );
}

function seedLockedBaselines(ws, topicId = 'T1') {
  const baseDir = path.join(ws, 'work', 'baselines', 'sota-anchor');
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(
    path.join(baseDir, 'UPSTREAM_LOCK.json'),
    JSON.stringify({
      slug: 'sota-anchor',
      name: 'sota-anchor',
      role: 'open-sota',
      repoUrl: 'https://github.com/state-spaces/mamba',
      commit: '8c9732e72d12a7e4a47b74a8739e231c9a0e4b1c',
      license: 'Apache-2.0',
    }),
    'utf8'
  );
  return memoryLockBaselines({
    cwd: ws,
    topic: topicId,
    primaryMetricKey: 'acc',
    higherIsBetter: true,
    canonicalTestCount: 500,
    canonicalTestIdsSha256: TEST_SHA,
    baselines: [
      {
        slug: 'sota-anchor',
        name: 'sota-anchor',
        role: 'open-sota',
        repoUrl: 'https://github.com/state-spaces/mamba',
        commit: '8c9732e72d12a7e4a47b74a8739e231c9a0e4b1c',
        primaryMetric: 0.85,
        metrics: { acc: 0.85, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.72 },
      },
    ],
  });
}

function runSingleSearchStep(ws, { topicId = 'T1', round, site, layer, acc, worstSlice = 0.74, beatSota = false, parent }) {
  const rTag = `r${String(round).padStart(2, '0')}`;
  const effParent = parent || (round === 1 ? 'R0' : `r${String(round - 1).padStart(2, '0')}`);
  const bDir = path.join(ws, 'work', 'topics', topicId, 'methods', rTag, 'b1');
  fs.mkdirSync(bDir, { recursive: true });
  fs.writeFileSync(path.join(bDir, 'impl.py'), `def comp_${round}(x):\n    return x\n`, 'utf8');
  evolutionPropose({
    cwd: ws,
    topic: topicId,
    round,
    branch: 'b1',
    operator: 'local_mutation',
    modality: 'code-plugin',
    site,
    parent: effParent,
    layer,
    hypothesis: `Introduce ${site} at ${layer} to mitigate feature degradation`,
    ifSupports: 'Retain module and verify downstream interaction',
    ifFalsifies: 'Discard local module and pivot to orthogonal layer',
    sharedZone: 'Run controlled synthetic probe on boundary bucket',
  });
  const rawDir = path.join(ws, 'work', 'experiments', topicId, rTag, 'raw', 'b1');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.writeFileSync(
    path.join(rawDir, 'metrics.json'),
    JSON.stringify({ acc, n_test: 500, testIdsSha256: TEST_SHA, worstSlice }),
    'utf8'
  );
  evolutionFreezeMatrix({
    cwd: ws,
    topic: topicId,
    round,
    mode: 'search',
    feedbackSummary: `Freeze ${rTag} search step`,
  });
  return memoryRecordRound({
    cwd: ws,
    topic: topicId,
    round,
    roundMode: 'search',
    winner: 'b1',
    operator: 'local_mutation',
    modality: 'code-plugin',
    site,
    parent: effParent,
    kind: 'explore',
    beatSota,
    metrics: { acc, n_test: 500, testIdsSha256: TEST_SHA, worstSlice },
    summary: `Round ${rTag} added ${site} (${acc})`,
  });
}

test('T332-01. [Architecture & Facade Contract] 55 hook modules, 0 cycles, 183 frozen CLI exports, and strict line ceilings', () => {
  assert.equal(VALID_DECISION_KINDS.has('PRUNING_CHAMPION_SELECTION'), true);
  assert.equal(VALID_ABLATION_ROLES.has('remove_component'), true);
  assert.equal(VALID_ABLATION_ROLES.has('design_choice'), true);
  assert.equal(VALID_ABLATION_ROLES.has('iso_capacity_replace'), true);
  assert.equal(VALID_ABLATION_ROLES.has('stepwise_or_interaction'), true);
  assert.equal(VALID_ABLATION_ROLES.has('auxiliary_analysis'), true);
  assert.equal(Object.keys(ledgerFacade).length, 183);

  const heroLines = fs
    .readFileSync(path.join(PLUGIN_DIR, 'hooks', 'lib-portal-hero-studio.mjs'), 'utf8')
    .replace(/\r?\n$/, '')
    .split(/\r?\n/).length;
  assert.ok(heroLines <= HOOK_MODULE_LINE_CEILINGS['lib-portal-hero-studio.mjs'], `Hero studio lines ${heroLines} > 950`);

  const archErrors = [];
  const archRes = validateHooksArchitectureContract(PLUGIN_DIR, archErrors);
  assert.deepEqual(archErrors, []);
  assert.deepEqual(archRes.cycles, []);
  assert.equal(archRes.checkedModules, RELEASE_HOOK_COUNT);

  const plugRes = validatePlugin(PLUGIN_DIR);
  assert.equal(plugRes.ok, true, `validatePlugin failed: ${plugRes.errors.join('; ')}`);
});

test('T332-02. [Layer-1 Component Pruning Engine] scale-aware Occam tolerance, 3-tier classification, worst-slice guard, and Pareto ranking', () => {
  assert.equal(resolveEffectiveOccamTolerance({ fullScore: 0.88, std: 0 }), 0.0015);
  assert.equal(resolveEffectiveOccamTolerance({ fullScore: 88.0, std: 0 }), 0.15);
  assert.equal(resolveEffectiveOccamTolerance({ fullScore: 0.88, std: 0.006 }), 0.003);

  const sweep = evaluateComponentPruningSweep({
    fullScore: 0.88,
    fullWorstSlice: 0.75,
    higherIsBetter: true,
    components: [
      { componentId: 'COMP-C1', label: 'Spectral Gate' },
      { componentId: 'COMP-C2', label: 'Early Warmup Loss' },
      { componentId: 'COMP-C3', label: 'Redundant Aux MLP' },
      { componentId: 'COMP-C4', label: 'Tail Subgroup Guard' },
    ],
    branches: [
      { branchId: 'b1', strippedComponents: ['COMP-C1'], primaryMetric: 0.825, worstSlice: 0.70, costRatio: 0.88 },
      { branchId: 'b2', strippedComponents: ['COMP-C2'], primaryMetric: 0.883, worstSlice: 0.752, costRatio: 0.9 },
      { branchId: 'b3', strippedComponents: ['COMP-C3'], primaryMetric: 0.8791, worstSlice: 0.749, costRatio: 0.86 },
      // Stripping C4 barely changes main score (-0.0005) but collapses worstSlice by -0.025 -> MUST remain ESSENTIAL!
      { branchId: 'b4', strippedComponents: ['COMP-C4'], primaryMetric: 0.8795, worstSlice: 0.725, costRatio: 0.92 },
      // Combined lean candidate stripping C2 (drag) + C3 (bloat)
      { branchId: 'b5', strippedComponents: ['COMP-C2', 'COMP-C3'], primaryMetric: 0.8824, worstSlice: 0.751, costRatio: 0.74 },
    ],
  });

  const byId = Object.fromEntries(sweep.componentVerdicts.map((v) => [v.componentId, v.verdict]));
  assert.equal(byId['COMP-C1'], 'ESSENTIAL');
  assert.equal(byId['COMP-C2'], 'NEGATIVE_DRAG');
  assert.equal(byId['COMP-C3'], 'REDUNDANT_BLOAT');
  assert.equal(byId['COMP-C4'], 'ESSENTIAL');
  assert.deepEqual(sweep.prunedComponentIds.sort(), ['COMP-C2', 'COMP-C3']);
  assert.equal(sweep.recommendedBranch.branchId, 'b5');
  assert.equal(sweep.peakScoreBranch.branchId, 'b2');
});

test('T332-03. [Layer-1 Flexible 1:N Claim-Ablation Validator] allows 1:N + AUX variants, enforces claim coverage, and performs role-aware dominance checks', () => {
  const claims = [
    { claimId: 'C1', title: 'Spectral Gate for high-frequency noise suppression', hasExtraParamsOrBudget: true },
    { claimId: 'C2', title: 'Tail Subgroup Reweighting without denominator loss', hasExtraParamsOrBudget: false },
  ];

  // 1) Missing coverage for C2 -> uncoveredClaims = ['C2']
  const missingPlan = validateObjectiveClaimAblationPlan({
    claims,
    variants: [
      { branchId: 'b1', claimId: 'C1', ablationRole: 'remove_component', paperRowLabel: 'w/o Spectral Gate' },
      { branchId: 'b2', claimId: 'AUX', ablationRole: 'auxiliary_analysis', paperRowLabel: 'Sensitivity: tau=0.5' },
    ],
  });
  assert.equal(missingPlan.ok, false);
  assert.deepEqual(missingPlan.uncoveredClaims, ['C2']);

  // 2) Flexible 1:N (2 claims -> 6 variants including 3 for C1, 1 for C2, 1 stepwise C1+C2, 1 AUX, plus higher-cost design choice)
  const validPlan = validateObjectiveClaimAblationPlan({
    claims,
    fullScore: 0.882,
    higherIsBetter: true,
    checkResults: true,
    variants: [
      { branchId: 'b1', claimId: 'C1', ablationRole: 'remove_component', paperRowLabel: 'w/o Spectral Gate', primaryMetric: 0.835, costRatio: 0.88 },
      { branchId: 'b2', claimId: 'C1', ablationRole: 'iso_capacity_replace', paperRowLabel: 'w/ Iso-Param Conv', primaryMetric: 0.848, costRatio: 1.0 },
      { branchId: 'b3', claimId: 'C1', ablationRole: 'design_choice', paperRowLabel: 'w/ Heavy Full-Attention (1.4x cost)', primaryMetric: 0.887, costRatio: 1.4 },
      { branchId: 'b4', claimId: 'C2', ablationRole: 'remove_component', paperRowLabel: 'w/o Tail Reweighting', primaryMetric: 0.861, costRatio: 0.98 },
      { branchId: 'b5', claimIds: ['C1', 'C2'], ablationRole: 'stepwise_or_interaction', paperRowLabel: 'Base + Spectral Gate only', primaryMetric: 0.861, costRatio: 0.9 },
      { branchId: 'b6', claimId: 'AUX', ablationRole: 'auxiliary_analysis', paperRowLabel: 'Window size k=16 (equal cost)', primaryMetric: 0.886, costRatio: 1.0 },
    ],
  });
  assert.equal(validPlan.ok, true);
  assert.deepEqual(validPlan.uncoveredClaims, []);
  assert.deepEqual(validPlan.selfDefeatingSubsets, []);
  assert.equal(validPlan.isoCapacityAdvisories.length, 0);
  // b3 had higher cost (1.4x) so it is NOT flagged, whereas b6 had equal cost (1.0x) and beat 0.882 -> flagged in betterDesignCandidates!
  assert.equal(validPlan.betterDesignCandidates.length, 1);
  assert.equal(validPlan.betterDesignCandidates[0].branchId, 'b6');

  // 3) Self-defeating subset (remove_component beats Full beyond noise tolerance) + empirically weak claim
  const brokenEval = validateObjectiveClaimAblationPlan({
    claims,
    fullScore: 0.882,
    higherIsBetter: true,
    checkResults: true,
    variants: [
      { branchId: 'b1', claimId: 'C1', ablationRole: 'remove_component', paperRowLabel: 'w/o Spectral Gate', primaryMetric: 0.891, costRatio: 0.88 },
      { branchId: 'b2', claimId: 'C2', ablationRole: 'remove_component', paperRowLabel: 'w/o Tail Reweighting', primaryMetric: 0.8825, costRatio: 0.98 },
    ],
  });
  assert.equal(brokenEval.ok, false);
  assert.equal(brokenEval.selfDefeatingSubsets.length, 1);
  assert.equal(brokenEval.selfDefeatingSubsets[0].branchId, 'b1');
  // b2 (+0.0005) is within 0.0015 noise tolerance -> not self-defeating, but C2 is empirically weak!
  assert.deepEqual(brokenEval.weakClaims, ['C2']);
});

test('T332-04. [End-to-End Phase 2.5 Pruning + Phase 2.6 1:N Claim Ablation + Hero Studio C-06 + Portal LaTeX Grouping]', () => {
  const sb = makeSandbox();
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topic: 'T1',
      title: 'Spectral-Tail Adaptive Sequence Modeling',
      requireKickoff: true,
      interactionMode: 'interactive',
    });
    writeCleanPortfolioBrief(sb.ws);
    markDecisionTurnYielded({ cwd: sb.ws });
    kickoffApprove({ cwd: sb.ws, note: 'Approved kickoff' });
    seedLockedBaselines(sb.ws, 'T1');

    // Single-component beatSota (r01) should NOT force multi-component pruning
    runSingleSearchStep(sb.ws, {
      topicId: 'T1',
      round: 1,
      site: 'backbone.spectral_gate',
      layer: 'L2',
      acc: 0.858,
      worstSlice: 0.74,
      beatSota: true,
    });
    const briefAfter1 = memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' });
    assert.equal(briefAfter1.explorationAdvisor.signals.accumulatedComponentCount, 1);
    assert.equal(briefAfter1.explorationAdvisor.signals.prePaperPruningRecommended, false);

    // Accumulate 2 more components (r02 drag/bloat, r03 core tail guard) -> 3 components total on champion lineage
    runSingleSearchStep(sb.ws, {
      topicId: 'T1',
      round: 2,
      site: 'head.aux_mlp_regularizer',
      layer: 'L3',
      acc: 0.862,
      worstSlice: 0.741,
      beatSota: true,
    });
    runSingleSearchStep(sb.ws, {
      topicId: 'T1',
      round: 3,
      site: 'loss.tail_reweight',
      layer: 'L1',
      acc: 0.884,
      worstSlice: 0.765,
      beatSota: true,
    });

    const bbPath = path.join(sb.ws, `.${SLUG}`, 'memory', 'topics', 'T1', 'blackboard.json');
    const roundsJsonl = path.join(sb.ws, `.${SLUG}`, 'memory', 'topics', 'T1', 'rounds.jsonl');
    const roundsList = fs
      .readFileSync(roundsJsonl, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    const bbBeforePrune = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
    assert.equal(countChampionLineageComponents(bbBeforePrune, roundsList), 3);
    const inv = inventoryChampionComponents({ blackboard: bbBeforePrune, rounds: roundsList });
    assert.equal(inv.componentCount, 3);

    // Conflict C-01 & C-02 verification: multi-component beatSota recommends pre-paper pruning FIRST
    const briefBeforePrune = memoryQuery({ cwd: sb.ws, mode: 'full', topic: 'T1', contributionType: 'learning-method' });
    assert.equal(briefBeforePrune.explorationAdvisor.signals.prePaperPruningRecommended, true);
    assert.equal(briefBeforePrune.explorationAdvisor.signals.coreEvidenceReady, false);
    assert.notEqual(briefBeforePrune.explorationAdvisor.recommendedAxis, 'CONVERGED_READY_TO_FINALIZE');
    assert.match(briefBeforePrune.explorationAdvisor.verticalPlanZh, /全组件剪枝/);

    // Phase 2.5 Round r04: `roundMode: 'evidence', kind: 'lean-down'` (0 search quota consumed!)
    // b1 strips r01 (drops to 0.832 -> ESSENTIAL)
    // b2 strips r02 (0.8832 -> -0.0008 within 0.0015 Occam noise tolerance, costRatio 0.82 -> REDUNDANT_BLOAT, Pareto #1!)
    // b3 strips r03 (drops to 0.861 -> ESSENTIAL)
    const r04Branches = [
      { b: 'b1', stripped: ['COMP-R01'], acc: 0.832, ws: 0.72, cost: 0.88 },
      { b: 'b2', stripped: ['COMP-R02'], acc: 0.8832, ws: 0.764, cost: 0.82 },
      { b: 'b3', stripped: ['COMP-R03'], acc: 0.861, ws: 0.74, cost: 0.9 },
    ];
    for (const item of r04Branches) {
      const mDir = path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r04', item.b);
      fs.mkdirSync(mDir, { recursive: true });
      fs.writeFileSync(path.join(mDir, 'prune.json'), JSON.stringify({ stripped: item.stripped }), 'utf8');
      evolutionPropose({
        cwd: sb.ws,
        topic: 'T1',
        round: 4,
        branch: item.b,
        operator: 'simplify_replace',
        modality: 'config-override',
        site: `prune.${item.b}`,
        parent: 'r03',
        layer: 'L3',
        strippedComponents: item.stripped,
        costRatio: item.cost,
        hypothesis: `Strip ${item.stripped.join(',')} to verify net contribution`,
      });
      const rawDir = path.join(sb.ws, 'work', 'experiments', 'T1', 'r04', 'raw', item.b);
      fs.mkdirSync(rawDir, { recursive: true });
      fs.writeFileSync(
        path.join(rawDir, 'metrics.json'),
        JSON.stringify({ acc: item.acc, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: item.ws }),
        'utf8'
      );
    }
    evolutionFreezeMatrix({
      cwd: sb.ws,
      topic: 'T1',
      round: 4,
      mode: 'evidence',
      kind: 'lean-down',
      feedbackSummary: 'Pre-paper all-component pruning sweep',
    });

    const pruneRec = memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 4,
      roundMode: 'evidence',
      contributionType: 'learning-method',
      winner: 'b2',
      operator: 'simplify_replace',
      modality: 'config-override',
      site: 'prune.b2',
      parent: 'r03',
      kind: 'lean-down',
      beatSota: true,
      requestPruningDecision: true,
      metrics: { acc: 0.8832, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.764 },
      summary: 'Pruned redundant COMP-R02 auxiliary MLP while preserving peak accuracy within noise tolerance',
    });

    // Conflict C-03 verified: b2 (0.8832 vs 0.8840, -0.0008 <= 0.0015 tol) IS crowned as new lean champion!
    assert.equal(pruneRec.champion.roundId, 'r04');
    assert.equal(pruneRec.champion.selectedBranch, 'b2');
    assert.equal(pruneRec.champion.primaryMetric, 0.8832);
    assert.equal(pruneRec.searchRoundsCompleted, 3); // 0 search quota consumed!
    assert.equal(pruneRec.userDecisionRequired, true);
    assert.equal(pruneRec.pendingUserDecision.kind, 'PRUNING_CHAMPION_SELECTION');

    // Verify DECISION_BRIEF.md passes strict zero-jargon human doc check
    const docAfterPrune = checkHumanDocs({ cwd: sb.ws, topic: 'T1' });
    assert.equal(docAfterPrune.ok, true, `Human doc check failed: ${JSON.stringify(docAfterPrune.violations)}`);

    markDecisionTurnYielded({ cwd: sb.ws });
    approveDecision({ cwd: sb.ws, choice: 'A', note: 'Adopt Pareto-optimal pruned branch b2' });

    // Phase 2.6 Round r05: Flexible 1:N Claim-Aligned Multi-Variant Ablation
    // 2 surviving core claims (C1: Spectral Gate, C2: Tail Reweight) -> 4 variants (2 for C1, 1 for C2, 1 AUX)
    const coreClaims = [
      { claimId: 'C1', title: 'Spectral Gate suppresses high-frequency corruption', componentIds: ['COMP-R01'] },
      { claimId: 'C2', title: 'Tail Subgroup Reweighting lifts worst-slice accuracy', componentIds: ['COMP-R03'] },
    ];

    // Put `design_choice` BEFORE `remove_component` on C1 to also test Hero Studio C-06 priority matching!
    const r05Variants = [
      { b: 'b1', claimId: 'C1', role: 'design_choice', label: 'w/ Linear Gate (Spectral Gate alt.)', acc: 0.887, ws: 0.766, cost: 1.0 },
      { b: 'b2', claimId: 'C1', role: 'remove_component', label: 'w/o Spectral Gate', acc: 0.834, ws: 0.722, cost: 0.88 },
      { b: 'b3', claimId: 'C2', role: 'remove_component', label: 'w/o Tail Reweight', acc: 0.859, ws: 0.735, cost: 0.96 },
      { b: 'b4', claimId: 'AUX', role: 'auxiliary_analysis', label: 'Sensitivity: gate temp=2.0', acc: 0.879, ws: 0.76, cost: 1.0 },
    ];
    for (const v of r05Variants) {
      const mDir = path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r05', v.b);
      fs.mkdirSync(mDir, { recursive: true });
      fs.writeFileSync(path.join(mDir, 'ablation.json'), JSON.stringify(v), 'utf8');
      evolutionPropose({
        cwd: sb.ws,
        topic: 'T1',
        round: 5,
        branch: v.b,
        operator: 'simplify_replace',
        modality: 'config-override',
        site: `ablation.${v.b}`,
        parent: 'r04',
        layer: 'L2',
        claimId: v.claimId,
        ablationRole: v.role,
        paperRowLabel: v.label,
        costRatio: v.cost,
        hypothesis: `Evaluate ${v.label} for ${v.claimId}`,
      });
      const rawDir = path.join(sb.ws, 'work', 'experiments', 'T1', 'r05', 'raw', v.b);
      fs.mkdirSync(rawDir, { recursive: true });
      fs.writeFileSync(
        path.join(rawDir, 'metrics.json'),
        JSON.stringify({ acc: v.acc, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: v.ws }),
        'utf8'
      );
    }

    // Pre-freeze check: if C3 were declared without any covering variant, freeze-matrix rejects with UNCOVERED_INNOVATION_CLAIM
    assert.throws(
      () =>
        evolutionFreezeMatrix({
          cwd: sb.ws,
          topic: 'T1',
          round: 5,
          mode: 'evidence',
          kind: 'ablation',
          claimsJson: [...coreClaims, { claimId: 'C3', title: 'Uncovered phantom claim' }],
          feedbackSummary: 'Should fail on uncovered C3',
        }),
      (err) => err && err.code === 'UNCOVERED_INNOVATION_CLAIM'
    );

    // Valid 1:N freeze (2 claims covered by 3 direct variants + 1 AUX variant)
    const freezeAbl = evolutionFreezeMatrix({
      cwd: sb.ws,
      topic: 'T1',
      round: 5,
      mode: 'evidence',
      kind: 'ablation',
      claimsJson: coreClaims,
      feedbackSummary: '1:N claim-aligned ablation matrix frozen',
    });
    assert.equal(freezeAbl.ok, true);

    // Conflict C-04 check: if b2 (remove_component) had beaten champion 0.8832 (e.g. 0.895), record-round MUST block!
    const b2MetricsPath = path.join(sb.ws, 'work', 'experiments', 'T1', 'r05', 'raw', 'b2', 'metrics.json');
    fs.writeFileSync(
      b2MetricsPath,
      JSON.stringify({ acc: 0.895, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.77 }),
      'utf8'
    );
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 5,
          roundMode: 'evidence',
          contributionType: 'learning-method',
          winner: 'none',
          operator: 'simplify_replace',
          modality: 'config-override',
          site: 'ablation.matrix',
          parent: 'r04',
          kind: 'ablation',
          beatSota: false,
          metrics: { acc: 0.8832, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.764 },
          summary: 'Should block self-defeating removal subset',
        }),
      (err) => err && err.code === 'ABLATION_SUBSET_OUTPERFORMS_CHAMPION'
    );

    // Restore b2's genuine drop (0.834), while b1 (equal-cost design_choice = 0.887 > 0.8832) emits non-blocking warning
    fs.writeFileSync(
      b2MetricsPath,
      JSON.stringify({ acc: 0.834, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.722 }),
      'utf8'
    );
    const ablRec = memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 5,
      roundMode: 'evidence',
      contributionType: 'learning-method',
      winner: 'none',
      operator: 'simplify_replace',
      modality: 'config-override',
      site: 'ablation.matrix',
      parent: 'r04',
      kind: 'ablation',
      beatSota: false,
      metrics: { acc: 0.8832, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.764 },
      summary: 'Verified 1:N claim-aligned multi-variant ablation across C1, C2, and AUX',
    });
    assert.equal(ablRec.ok, true);
    assert.ok(
      Array.isArray(ablRec.warnings) && ablRec.warnings.some((w) => w.includes('BETTER_DESIGN_VARIANT_DISCOVERED')),
      `Expected BETTER_DESIGN_VARIANT_DISCOVERED warning, got ${JSON.stringify(ablRec.warnings)}`
    );

    // Export lineage + claim-grouped ablation_study.csv into paper-kit/results
    const expRes = memoryExportLineage({
      cwd: sb.ws,
      topic: 'T1',
      outDir: 'work/deliverables/paper-kit/results',
    });
    assert.equal(expRes.ok, true);
    const ablCsvPath = path.join(sb.ws, 'work', 'deliverables', 'paper-kit', 'results', 'ablation_study.csv');
    assert.equal(fs.existsSync(ablCsvPath), true);
    const ablCsvText = fs.readFileSync(ablCsvPath, 'utf8');
    assert.match(ablCsvText, /claim_group/);
    assert.match(ablCsvText, /Claim C1/);
    assert.match(ablCsvText, /Claim C2/);

    // Seed minimal Figure 1 Hero Overview SVG + blueprint with `mod_c1` pointing to Spectral Gate / C1
    const ovDir = path.join(sb.ws, 'work', 'overview', 'T1');
    fs.mkdirSync(path.join(ovDir, 'blueprint'), { recursive: true });
    fs.mkdirSync(path.join(ovDir, 'export'), { recursive: true });
    fs.writeFileSync(
      path.join(ovDir, 'blueprint', 'overview-blueprint.json'),
      JSON.stringify({
        topicId: 'T1',
        modules: [
          {
            id: 'mod_c1',
            label: 'Spectral Gate',
            claimId: 'C1',
            ablationRef: 'Spectral Gate',
          },
        ],
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(ovDir, 'export', 'fig1_method_overview.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><g id="layer_03_modules"><g class="overview-module" data-module-id="mod_c1"><rect x="10" y="10" width="120" height="60" fill="#eef4fa"/></g></g></svg>',
      'utf8'
    );

    const ds = collectProjectPortalDataset({ cwd: sb.ws, focusTopic: 'T1' });
    const t1 = ds.topics.find((t) => t.topicId === 'T1');
    assert.ok(t1);
    assert.equal(t1.pruningReport.recommendedBranchId, 'b2');
    assert.deepEqual(t1.pruningReport.prunedComponents, ['COMP-2']);
    assert.equal(t1.claimAblationSummary.totalClaims, 2);
    assert.equal(t1.claimAblationSummary.totalVariants, 4);
    assert.equal(t1.claimAblationSummary.auxiliaryVariantsCount, 1);

    // Conflict C-06 verified: even though `w/ Linear Gate (Spectral Gate alt.)` appeared FIRST in ablation_study.csv,
    // Hero Studio prioritized primary removal `w/o Spectral Gate` and noted `(+1 variants)`!
    const modC1 = t1.heroOverview.modules.find((m) => m.id === 'mod_c1');
    assert.ok(modC1, 'Expected mod_c1 in heroOverview.modules');
    assert.match(modC1.ablationDelta, /^w\/o Spectral Gate:/);
    assert.match(modC1.ablationDelta, /\(\+1 variants\)/);

    // Verify Portal HTML renderer embeds claim_group \midrule logic & pruning banner cleanly
    const portalBuild = buildProjectPortal({ cwd: sb.ws, topic: 'T1', includeDeliverables: true });
    assert.equal(portalBuild.ok, true);
    const portalHtmlPath = path.resolve(sb.ws, portalBuild.controlPortalPath || `.${SLUG}/portal/index.html`);
    const html = fs.readFileSync(portalHtmlPath, 'utf8');
    assert.match(html, /claimGroupIdx/);
    assert.match(html, /prevCg !== curCg/);
    assert.match(html, /写论文前全组件剪枝/);
    assert.match(html, /创新点消融对齐/);
  } finally {
    sb.cleanup();
  }
});

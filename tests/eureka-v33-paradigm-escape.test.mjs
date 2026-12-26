import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import {
  approveDecision,
  buildProjectPortal,
  checkHumanDocs,
  collectProjectPortalDataset,
  computeExplorationBalanceAdvisor,
  computeThinkingGearShiftAdvisor,
  evolutionFreezeMatrix,
  evolutionPropose,
  initProjectWorkspace,
  kickoffApprove,
  memoryAddTopic,
  memoryConcludeTopic,
  memoryLockBaselines,
  memoryQuery,
  memoryRecordRound,
  memoryReplay,
  projectFilePath,
  recordTopicBrainstorm,
  recordUltraMicroProbe,
  recordUltraTransferSession,
} from '../plugin/hooks/research-ledger-cli.mjs';
import {
  PARADIGM_ESCAPE_DEFAULTS,
  VALID_EXPLORATION_AXES,
  computeExplorationBalanceAdvisor as epistemicAdvisorSSOT,
} from '../plugin/hooks/lib-epistemic-design.mjs';
import { markDecisionTurnYielded } from '../plugin/hooks/lib-decision-gate.mjs';
import { computeExplorationBalanceAdvisor as evolutionAdvisorReExport } from '../plugin/hooks/lib-evolution-core.mjs';
import { pluginSlug } from '../plugin/hooks/lib-swarm-scope.mjs';
import { validateHooksArchitectureContract, validatePlugin } from '../scripts/validate-plugin.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = pluginSlug();

function makeSandbox(prefix = 'eureka-v33-escape-') {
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
      '- **总目标与裁判指标**：围绕高噪声序列建模，以固定测试集准确率与最弱子群得分为客观裁判。',
      '- **活路线声明**：每代架构最多孵化 3 个课题、每题最多 4 轮方法优化；连续 3 题同底座见顶即启动双引擎重构。',
      '',
    ].join('\n'),
    'utf8'
  );
}

const TEST_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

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

function runAndRecordSearchRound(ws, { topicId, round, acc = 0.82, beatSota = false, modality = 'code-plugin', operator = 'local_mutation', parent, branches = ['b1'] }) {
  const rTag = `r${String(round).padStart(2, '0')}`;
  const effParent = parent || (round === 1 ? 'R0' : `r${String(round - 1).padStart(2, '0')}`);
  for (let i = 0; i < branches.length; i++) {
    const b = branches[i];
    const bDir = path.join(ws, 'work', 'topics', topicId, 'methods', rTag, b);
    fs.mkdirSync(bDir, { recursive: true });
    fs.writeFileSync(path.join(bDir, 'impl.py'), `# ${topicId} ${rTag} ${b}\ndef solve(x): return x\n`, 'utf8');
    evolutionPropose({
      cwd: ws,
      topic: topicId,
      round,
      branch: b,
      operator: i === 0 ? operator : 'novel_exploration',
      modality,
      ...(modality === 'standalone-arch' ? {} : { site: `module.block_${i + 1}` }),
      parent: effParent,
      layer: `L${(i % 4) + 1}`,
      hypothesis: `Hypothesis for ${topicId} ${rTag} ${b} targeting representational bottleneck`,
      ifSupports: 'Keep champion and test complementary ablation on weakest subgroup',
      ifFalsifies: 'Falsifies local smoothness explanation; switch to orthogonal structural layer',
      sharedZone: 'Run synthetic controlled perturbation probe on ambiguous boundary cases',
    });
    const rawDir = path.join(ws, 'work', 'experiments', topicId, rTag, 'raw', b);
    fs.mkdirSync(rawDir, { recursive: true });
    fs.writeFileSync(
      path.join(rawDir, 'metrics.json'),
      JSON.stringify({ acc: acc - i * 0.01, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.70 - i * 0.01 }),
      'utf8'
    );
  }
  evolutionFreezeMatrix({ cwd: ws, topic: topicId, round, mode: 'search' });
  const rawRoot = path.join(ws, 'work', 'experiments', topicId, rTag, 'raw');
  fs.mkdirSync(rawRoot, { recursive: true });
  fs.writeFileSync(path.join(rawRoot, 'metrics.json'), JSON.stringify({ acc, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.70 }), 'utf8');
  return memoryRecordRound({
    cwd: ws,
    topic: topicId,
    round,
    roundMode: 'search',
    winner: branches[0],
    operator,
    parent: effParent,
    site: modality === 'standalone-arch' ? 'arch:clean-graph' : 'module.block_1',
    modality,
    kind: 'explore',
    beatSota,
    metrics: { acc, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.70 },
    summary: `Round ${round} empirical check completed with acc=${acc}`,
  });
}

test('T400. [v3.3.1 Zero-New-Module Architecture & SSOT Advisor Deduplication] Keeps 54 acyclic hook modules and single computeExplorationBalanceAdvisor SSOT', () => {
  const archErrors = [];
  const archRes = validateHooksArchitectureContract(PLUGIN_DIR, archErrors);
  assert.deepEqual(archErrors, []);
  assert.deepEqual(archRes.cycles, []);
  assert.equal(archRes.checkedModules, RELEASE_HOOK_COUNT);

  const val = validatePlugin(PLUGIN_DIR);
  assert.equal(val.ok, true, val.errors.join('; '));
  assert.equal(val.warnings.length, 0, val.warnings.join('; '));

  assert.equal(computeExplorationBalanceAdvisor, epistemicAdvisorSSOT);
  assert.equal(evolutionAdvisorReExport, epistemicAdvisorSSOT);
  assert.equal(VALID_EXPLORATION_AXES.has('PARADIGM_ARCHITECTURE_ESCAPE'), true);
  assert.deepEqual(PARADIGM_ESCAPE_DEFAULTS, {
    maxOptRoundsPerTopic: 4,
    paradigmStagnationTopics: 3,
    incubationTopicsPerGen: 3,
    macroMinRelativeGain: 0.015,
  });

  const collectorSrc = fs.readFileSync(path.join(PLUGIN_DIR, 'hooks', 'lib-portal-collector.mjs'), 'utf8');
  assert.equal(collectorSrc.includes('function synthesizePortalExplorationAdvisor'), false);
  assert.equal(collectorSrc.includes("from './lib-epistemic-design.mjs'"), true);
});

test('T401. [v3.3.1 Per-Topic 4-Round Search Cap & Unblocked Evidence Rounds] Blocks 5th search round, allows clean OPT_CAP_REACHED conclude, and permits r05+ evidence rounds after beatSota', () => {
  const sb = makeSandbox('eureka-t401-opt-cap-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topic: 'T1',
      title: 'Initial hypothesis under G1',
      paradigmFamily: 'legacy-transformer-backbone',
      maxOptRoundsPerTopic: 4,
      requireKickoff: true,
      interactionMode: 'autonomous',
    });
    memoryAddTopic({
      cwd: sb.ws,
      topic: 'T2',
      title: 'Breakthrough topic needing post-beatSota evidence round 5',
      paradigmFamily: 'legacy-transformer-backbone',
    });
    writeCleanPortfolioBrief(sb.ws);
    kickoffApprove({ cwd: sb.ws, note: 'Approved kickoff for 4-round search cap test' });
    seedLockedBaselines(sb.ws, 'T1');

    // Premature OPT_CAP_REACHED before 4 search rounds must be rejected
    runAndRecordSearchRound(sb.ws, { topicId: 'T1', round: 1, acc: 0.80 });
    runAndRecordSearchRound(sb.ws, { topicId: 'T1', round: 2, acc: 0.81 });
    assert.throws(
      () => memoryConcludeTopic({ cwd: sb.ws, topic: 'T1', earlyReason: 'OPT_CAP_REACHED', verdict: 'Too early' }),
      (err) => err && err.code === 'PREMATURE_TOPIC_CONCLUSION'
    );

    runAndRecordSearchRound(sb.ws, { topicId: 'T1', round: 3, acc: 0.812 });
    const r4 = runAndRecordSearchRound(sb.ws, { topicId: 'T1', round: 4, acc: 0.815 });
    assert.equal(r4.explorationAdvisor.recommendedAxis, 'HORIZONTAL_TOPIC_PIVOT');

    // 5th `search` proposal, freeze-matrix, and record-round are all hard-blocked
    assert.throws(
      () =>
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 5,
          branch: 'b1',
          operator: 'local_mutation',
          modality: 'code-plugin',
          site: 'module.block_1',
          parent: 'r04',
          layer: 'L1',
          hypothesis: 'Trying to sneak a 5th search round on dead topic',
        }),
      (err) => err && err.code === 'TOPIC_SEARCH_OPT_CAP_EXCEEDED'
    );
    assert.throws(
      () => evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T1', round: 5, mode: 'search' }),
      (err) => err && err.code === 'TOPIC_SEARCH_OPT_CAP_EXCEEDED'
    );
    assert.throws(
      () =>
        memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 5,
          roundMode: 'search',
          winner: 'none',
          parent: 'r04',
          site: 'module.block_1',
          modality: 'code-plugin',
          kind: 'explore',
          beatSota: false,
          metrics: { acc: 0.815, n_test: 500 },
          summary: 'Illegal 5th search round',
        }),
      (err) => err && err.code === 'TOPIC_SEARCH_OPT_CAP_EXCEEDED'
    );

    // Clean conclusion via OPT_CAP_REACHED without spoofing a dead-end reviewer report
    const concluded = memoryConcludeTopic({
      cwd: sb.ws,
      topic: 'T1',
      earlyReason: 'OPT_CAP_REACHED',
      verdict: 'Reached 4-round search optimization cap without beating SOTA; pivoting cleanly.',
    });
    assert.equal(concluded.status, 'PIVOTED_AFTER_OPT_CAP');
    assert.equal(concluded.nextActiveTopic, 'T2');

    // Post-beatSota `evidence` round 5+ on T2 must remain 100% open!
    seedLockedBaselines(sb.ws, 'T2');
    runAndRecordSearchRound(sb.ws, { topicId: 'T2', round: 1, acc: 0.83 });
    runAndRecordSearchRound(sb.ws, { topicId: 'T2', round: 2, acc: 0.84 });
    runAndRecordSearchRound(sb.ws, { topicId: 'T2', round: 3, acc: 0.845 });
    runAndRecordSearchRound(sb.ws, { topicId: 'T2', round: 4, acc: 0.875, beatSota: true });

    const evMatrix = evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T2', round: 5, mode: 'evidence' });
    assert.equal(evMatrix.mode, 'evidence');
    const r05Dir = path.join(sb.ws, 'work', 'topics', 'T2', 'methods', 'r05', 'b1');
    const r05Raw = path.join(sb.ws, 'work', 'experiments', 'T2', 'r05', 'raw');
    fs.mkdirSync(r05Dir, { recursive: true });
    fs.mkdirSync(r05Raw, { recursive: true });
    fs.writeFileSync(path.join(r05Dir, 'impl.py'), '# multi-seed evidence\n', 'utf8');
    fs.writeFileSync(path.join(r05Raw, 'metrics.json'), JSON.stringify({ acc: 0.874, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.78 }), 'utf8');
    const evRec = memoryRecordRound({
      cwd: sb.ws,
      topic: 'T2',
      round: 5,
      roundMode: 'evidence',
      winner: 'b1',
      parent: 'r04',
      site: 'module.block_1',
      modality: 'config-override',
      kind: 'multiseed',
      beatSota: true,
      metrics: { acc: 0.874, n_test: 500, testIdsSha256: TEST_SHA, worstSlice: 0.78 },
      summary: '5-seed fairness and ablation evidence round after beating SOTA',
    });
    assert.equal(evRec.ok, true);
  } finally {
    sb.cleanup();
  }
});

test('T402. [v3.3.1 3-Topic Macro-Framework Escape Across lite/standard/ultra + Dual-Engine Rebuild + G2 Incubation] Quarantines stagnant family, supersedes queued clones, enforces dual-engine brainstorm & standalone-arch, and renders G2 portal badges', () => {
  // 1. Verify all 3 thinking modes (`lite`, `standard`, `ultra`) trigger PARADIGM_ARCHITECTURE_ESCAPE
  for (const mode of ['lite', 'standard', 'ultra']) {
    const gear = computeThinkingGearShiftAdvisor({
      thinkingMode: mode,
      stagnationCount: 2,
      roundCount: 4,
      beatSota: false,
      paradigmStagnationCount: 3,
      paradigmStagnationThreshold: 3,
    });
    assert.equal(gear.recommendParadigmEscape, true, `mode=${mode} must flag recommendParadigmEscape`);
    if (mode === 'ultra') {
      assert.equal(gear.paradigmEscapeTriggerCode, 'ULTRA_HOST_ARCHITECTURE_BOTTLENECK');
    } else {
      assert.equal(gear.paradigmEscapeTriggerCode, 'MACRO_PARADIGM_LOCAL_OPTIMUM');
    }
  }

  // 2. End-to-end 3-Ti stagnation -> quarantine -> queued supersede -> PARADIGM_ESCAPE decision -> G2 dual-engine launch
  const sb = makeSandbox('eureka-t402-paradigm-escape-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topic: 'T1',
      title: 'G1 Topic 1 local attention tweak',
      paradigmFamily: 'legacy-transformer-backbone',
      maxOptRoundsPerTopic: 4,
      paradigmStagnationTopics: 3,
      incubationTopicsPerGen: 3,
      requireKickoff: true,
      interactionMode: 'interactive',
    });
    for (const [id, title] of [
      ['T2', 'G1 Topic 2 token pruning tweak'],
      ['T3', 'G1 Topic 3 layer norm tweak'],
      ['T4', 'G1 Topic 4 queued same-backbone tweak'],
    ]) {
      memoryAddTopic({
        cwd: sb.ws,
        topic: id,
        title,
        paradigmFamily: 'legacy-transformer-backbone',
        sharedHarness: 'legacy-transformer-backbone',
      });
    }
    writeCleanPortfolioBrief(sb.ws);
    kickoffApprove({ cwd: sb.ws, note: 'Start G1 topics' });
    seedLockedBaselines(sb.ws, 'T1');

    // Conclude T1 and T2 after 4 search rounds each without beating SOTA
    for (const tid of ['T1', 'T2']) {
      if (tid !== 'T1') seedLockedBaselines(sb.ws, tid);
      for (let r = 1; r <= 4; r++) {
        runAndRecordSearchRound(sb.ws, { topicId: tid, round: r, acc: 0.80 + r * 0.004 });
      }
      const res = memoryConcludeTopic({
        cwd: sb.ws,
        topic: tid,
        earlyReason: 'OPT_CAP_REACHED',
        verdict: `${tid} finished 4 search rounds at ~0.816 (<0.85 SOTA)`,
      });
      assert.equal(Boolean(res.paradigmEscapeTriggered), false);
      const projAfter = JSON.parse(fs.readFileSync(projectFilePath(sb.ws, SLUG), 'utf8'));
      if (projAfter.pendingUserDecision) {
        markDecisionTurnYielded(sb.ws);
        approveDecision({ cwd: sb.ws, choice: 'A', note: 'Proceed to next G1 topic' });
      }
    }

    // Conclude T3 (3rd consecutive stagnant topic on `legacy-transformer-backbone`) -> triggers PARADIGM_ESCAPE!
    seedLockedBaselines(sb.ws, 'T3');
    for (let r = 1; r <= 4; r++) {
      runAndRecordSearchRound(sb.ws, { topicId: 'T3', round: r, acc: 0.81 + r * 0.002 });
    }
    const c3 = memoryConcludeTopic({
      cwd: sb.ws,
      topic: 'T3',
      earlyReason: 'OPT_CAP_REACHED',
      verdict: 'T3 plateaued at 0.818; 3 consecutive topics trapped by legacy-transformer-backbone.',
    });
    assert.equal(c3.paradigmEscapeTriggered, true);
    assert.notEqual(c3.nextActiveTopic, 'T4');

    const t4Entry = c3.portfolio.topics.find((t) => t.topicId === 'T4');
    assert.equal(t4Entry.status, 'SUPERSEDED_BY_PARADIGM_ESCAPE');
    assert.equal(
      c3.portfolio.exhaustedParadigms.some((e) => (e.paradigmFamily || e) === 'legacy-transformer-backbone'),
      true
    );

    // Inspect PARADIGM_ESCAPE DECISION_BRIEF.md: A/B/C with C recommended, <=35 lines, 0 banned jargon
    const projEsc = JSON.parse(fs.readFileSync(projectFilePath(sb.ws, SLUG), 'utf8'));
    assert.equal(projEsc.pendingUserDecision.kind, 'PARADIGM_ESCAPE');
    const decisionMd = fs.readFileSync(path.join(sb.ws, 'work', 'plan', 'DECISION_BRIEF.md'), 'utf8');
    assert.ok(decisionMd.split(/\r?\n/).length <= 35);
    assert.ok(decisionMd.includes('C'));
    const docRes = checkHumanDocs({ cwd: sb.ws });
    assert.equal(docRes.ok, true, JSON.stringify(docRes.errors));

    // Yield turn and approve Choice C (Dual-Engine Parallel PK)
    markDecisionTurnYielded(sb.ws);
    const approved = approveDecision({ cwd: sb.ws, choice: 'C', note: 'Run Top-Venue || Zero-Base dual-engine PK' });
    assert.equal(approved.ok, true);

    // 3. Dual-Engine `brainstorm --scope paradigm` validation gates
    assert.throws(
      () =>
        recordTopicBrainstorm({
          cwd: sb.ws,
          scope: 'paradigm',
          archGeneration: 'G2',
          candidates: [
            { title: 'Route A', originTrack: 'top_venue_paradigm' },
            { title: 'Route B', originTrack: 'zero_base_design' },
          ],
          selected: ['Route A'],
        }),
      (err) => err && err.code === 'MISSING_FRAMEWORK_AUTOPSY'
    );

    const validAutopsy =
      'Quadratic token mixer collapses high-frequency local phase boundaries across T1..T3 regardless of loss or module tweaks.';

    // Reject single-engine brainstorm missing `zero_base_design`
    assert.throws(
      () =>
        recordTopicBrainstorm({
          cwd: sb.ws,
          scope: 'paradigm',
          archGeneration: 'G2',
          frameworkAutopsy: validAutopsy,
          candidates: [
            {
              originTrack: 'top_venue_paradigm',
              paradigmFamily: 'selective-state-space-mamba',
              title: 'Selective State-Space Continuous Scan',
              venueCitation: 'ICML 2024 Mamba-2',
              arxivOrDoi: 'arXiv:2405.21060',
            },
            {
              originTrack: 'top_venue_paradigm',
              paradigmFamily: 'rwkv-linear-rnn',
              title: 'Linear Recurrence Variant',
              venueCitation: 'ICLR 2024',
              arxivOrDoi: 'arXiv:2404.00001',
            },
          ],
          selected: ['Selective State-Space Continuous Scan'],
        }),
      (err) => err && err.code === 'PARADIGM_ESCAPE_DUAL_ENGINE_REQUIRED'
    );

    // Reject disguised same-family proposal (automatically inherits portfolio.exhaustedParadigms)
    assert.throws(
      () =>
        recordTopicBrainstorm({
          cwd: sb.ws,
          scope: 'paradigm',
          archGeneration: 'G2',
          frameworkAutopsy: validAutopsy,
          candidates: [
            {
              originTrack: 'top_venue_paradigm',
              paradigmFamily: 'legacy-transformer-backbone',
              title: 'Another Transformer Variant',
              venueCitation: 'NeurIPS 2024',
              arxivOrDoi: 'arXiv:2401.00001',
            },
            {
              originTrack: 'zero_base_design',
              paradigmFamily: 'continuous-wavelet-graph',
              title: 'Clean-slate Multi-Scale Wavelet Operator Graph',
              cleanSlateGraph: 'Raw input -> lifting wavelet decomposition -> sparse cross-band solver -> evaluator',
            },
          ],
          selected: ['Clean-slate Multi-Scale Wavelet Operator Graph'],
        }),
      (err) => err && err.code === 'PARADIGM_STILL_TRAPPED_IN_EXHAUSTED_FAMILY'
    );

    // Valid Dual-Engine Paradigm Escape Brainstorm succeeds and writes G2 artifacts
    const bs = recordTopicBrainstorm({
      cwd: sb.ws,
      scope: 'paradigm',
      archGeneration: 'G2',
      stagnantTopics: ['T1', 'T2', 'T3'],
      frameworkAutopsy: validAutopsy,
      candidates: [
        {
          originTrack: 'top_venue_paradigm',
          paradigmFamily: 'selective-state-space-mamba',
          title: 'Route A: State-Space Dual Selective Scan Architecture',
          venueCitation: 'ICML 2024 State Space Duality',
          arxivOrDoi: 'arXiv:2405.21060',
        },
        {
          originTrack: 'zero_base_design',
          paradigmFamily: 'continuous-wavelet-graph',
          title: 'Route B: Clean-Slate Lifting Wavelet Operator Network',
          cleanSlateGraph: 'Splits loader -> invertible lifting operator -> sparse band solver -> locked evaluator',
        },
      ],
      selected: [
        'Route A: State-Space Dual Selective Scan Architecture',
        'Route B: Clean-Slate Lifting Wavelet Operator Network',
      ],
    });
    assert.equal(bs.ok, true);
    assert.equal(fs.existsSync(path.join(sb.ws, 'work', 'plan', 'paradigm-escape-G2.md')), true);

    // Registering a new topic under exhausted family is blocked; registering G2 topic succeeds
    assert.throws(
      () =>
        memoryAddTopic({
          cwd: sb.ws,
          topic: 'T5',
          title: 'Retry old family',
          paradigmFamily: 'legacy-transformer-backbone',
        }),
      (err) => err && err.code === 'PARADIGM_STILL_TRAPPED_IN_EXHAUSTED_FAMILY'
    );

    const g2Topic = memoryAddTopic({
      cwd: sb.ws,
      topic: 'T5',
      title: 'G2 Dual-Engine Heterogeneous Architecture Incubation',
      archGeneration: 'G2',
      paradigmFamily: 'continuous-wavelet-graph',
      originTrack: 'paradigm_escape',
    });
    assert.equal(g2Topic.archGeneration, 'G2');
    seedLockedBaselines(sb.ws, 'T5');

    // 4. `standalone-arch` + `paradigm_rebuild` & `ultra-probe --probe-scope architecture` guards
    assert.throws(
      () =>
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T5',
          round: 1,
          branch: 'b1',
          operator: 'paradigm_rebuild',
          modality: 'standalone-arch',
          parent: 'r01',
          layer: 'L3',
          hypothesis: 'Dirty parent rebuild attempt',
        }),
      (err) => err && err.code === 'PARADIGM_REBUILD_REQUIRES_CLEAN_PARENT_R0'
    );

    assert.throws(
      () =>
        recordUltraMicroProbe({
          cwd: sb.ws,
          topic: 'T5',
          candidateId: 'U-ARCH-PATCH',
          probeScope: 'architecture',
          scriptRelPath: 'work/topics/T5/methods/probe.py',
          durationSec: 420,
          lineCount: 180,
          passed: true,
          signalSummary: 'Attached auxiliary loss to legacy framework backbone',
          hostDependency: 'legacy_framework_loss_patch',
        }),
      (err) => err && err.code === 'ULTRA_PARADIGM_ESCAPE_REQUIRES_STANDALONE_ARCH'
    );

    recordUltraTransferSession({
      cwd: sb.ws,
      topic: 'T5',
      structuralProblem: 'Quadratic global mixing destroys high-frequency phase localization across dyadic boundaries',
      tracks: ['math_foundation', 'cross_science'],
      polishRounds: 1,
      candidates: [
        {
          candidateId: 'U-ARCH-CLEAN',
          track: 'math_foundation',
          title: 'Invertible Lifting Wavelet Operator Network',
          sourceDomain: '调和分析与多分辨小波理论',
          sourceTheoremOrEquation: 'Sweldens lifting factorization P(z) = \\prod_i [1, s_i(z); 0, 1][1, 0; t_i(z), 1] with det P(z) = 1',
          combinationDesign: '用严格保相可逆提升小波算子直接替代旧注意力主干计算图',
          mappingAndPremises: '序列局部奇异边界映射为多尺度提升预测残差，非线性阈值截断重尾噪声',
          computabilityAndComplexity: 'O(N) 线性原地金字塔分解，零二次矩阵开销',
          bottleneckAttack: '消除旧注意力主干对高频边界相位的平滑坍缩',
          priorArtAudit: {
            queries: ['invertible lifting wavelet operator sequence backbone', 'Sweldens lifting neural operator'],
            closestPapers: ['Wavelet Neural Operator (2022)'],
            collisionVerdict: 'green_ocean',
          },
        },
        {
          candidateId: 'U-CROSS-2',
          track: 'cross_science',
          title: '色散群速度延迟算子',
          sourceDomain: '非线性光学',
          sourceTheoremOrEquation: 'Dispersion equation \\partial_z A + i(\\beta_2/2)\\partial_t^2 A = i\\gamma |A|^2 A',
          combinationDesign: '孤子色散平衡主干',
          mappingAndPremises: '包络相位映射特征传播',
          computabilityAndComplexity: 'O(N log N) 分步傅里叶求解',
          bottleneckAttack: '保持长程脉冲边界锐度',
          priorArtAudit: {
            queries: ['soliton dispersion neural sequence operator'],
            closestPapers: ['Fourier Neural Operator (2021)'],
            collisionVerdict: 'green_ocean',
          },
        },
      ],
    });

    const archProbe = recordUltraMicroProbe({
      cwd: sb.ws,
      topic: 'T5',
      candidateId: 'U-ARCH-CLEAN',
      probeScope: 'architecture',
      scriptRelPath: 'work/topics/T5/methods/clean_wavelet_arch.py',
      durationSec: 420,
      lineCount: 195,
      passed: true,
      signalSummary: 'Clean-slate wavelet operator graph converges stably on worst-slice cases in 7m',
    });
    assert.equal(archProbe.ok, true);

    // 5. Run 2 multi-branch (`b1` || `b2`) standalone-arch rounds in G2 -> verify Grace Incubation, early memoryReplay, and Portal UI badges
    const r1G2 = runAndRecordSearchRound(sb.ws, {
      topicId: 'T5',
      round: 1,
      acc: 0.835,
      modality: 'standalone-arch',
      operator: 'paradigm_rebuild',
      parent: 'R0',
      branches: ['b1', 'b2'],
    });
    assert.equal(r1G2.explorationAdvisor.signals.inGraceIncubation, true);
    assert.equal(r1G2.explorationAdvisor.recommendedAxis, 'VERTICAL_METHOD_ITERATION');

    runAndRecordSearchRound(sb.ws, {
      topicId: 'T5',
      round: 2,
      acc: 0.848,
      modality: 'standalone-arch',
      operator: 'local_mutation',
      parent: 'r01',
      branches: ['b1', 'b2'],
    });

    // `memoryReplay` activates at round 2 because multi-branch observations >= 3!
    const replay = memoryReplay({ cwd: sb.ws, topic: 'T5' });
    assert.notEqual(replay.status, 'COLD_START');
    assert.ok(replay.totalObservations >= 3);

    const brief = memoryQuery({ cwd: sb.ws, topic: 'T5', query: 'brief' });
    assert.equal(brief.explorationAdvisor.signals.archGeneration, 'G2');
    assert.equal(brief.explorationAdvisor.signals.searchRoundsCompleted, 2);
    assert.equal(brief.explorationAdvisor.signals.maxOptRoundsPerTopic, 4);

    // Portal dataset & rendered HTML parity
    const ds = collectProjectPortalDataset({ cwd: sb.ws });
    const t5Portal = ds.topics.find((t) => t.topicId === 'T5');
    assert.equal(t5Portal.archGeneration, 'G2');
    assert.equal(t5Portal.searchRoundsCompleted, 2);
    assert.equal(t5Portal.maxOptRoundsPerTopic, 4);
    assert.equal(ds.portfolioOverview.exhaustedParadigms.includes('legacy-transformer-backbone'), true);

    const portalRes = buildProjectPortal({ cwd: sb.ws, focusTopic: 'T5', syncWeb: false });
    const portalHtml = fs.readFileSync(portalRes.controlPortalPath, 'utf8');
    assert.equal(portalHtml.includes('Arch Gen'), true);
    assert.equal(portalHtml.includes('Search Opt'), true);
    assert.equal(portalHtml.includes('"archGeneration":"G2"'), true);
    assert.equal(portalHtml.includes('"searchRoundsCompleted":2'), true);
  } finally {
    sb.cleanup();
  }
});

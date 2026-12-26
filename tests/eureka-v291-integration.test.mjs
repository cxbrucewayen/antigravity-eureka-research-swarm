import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import {
  REVIEWER_SUBTRACK_CARDS,
  REVIEWER_SUBTRACK_IDS,
  THINKING_MODE_RIGOR_PROFILES,
  ULTRA_REALITY_FIRST_PRINCIPLE,
  VALID_CLAIM_TONES,
  VALID_DESIGN_RATIONALE_TYPES,
  VALID_OUTCOME_KINDS,
  VALID_REVIEWER_CORRECTION_TIERS,
  VALID_THINKING_MODES,
  applyRetro,
  buildProjectPortal,
  collectProjectPortalDataset,
  detectPercentagePointAmbiguity,
  evaluateExperimentalSetupCompleteness,
  evaluateObjectiveReviewerTriage,
  evaluateTheoryRealityAlignment,
  harvestSessionSignals,
  proposeRetro,
  queryReviewerSubtrackChecklist,
  runExperimentalRigorCheck,
  runWorkspaceRigorCheck,
  validateConcreteEvidenceRequest,
} from '../plugin/hooks/research-ledger-cli.mjs';
import { pluginSlug } from '../plugin/hooks/lib-swarm-scope.mjs';
import { capturePreTurnSnapshot, verifyAndRollbackPostTurn } from '../plugin/hooks/lib-worktree-guard.mjs';
import {
  FOUNDATION_HOOK_MODULES,
  HOOK_MODULE_LINE_CEILINGS,
  validateHooksArchitectureContract,
  validatePlugin,
} from '../scripts/validate-plugin.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const LEDGER_CLI = path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs');
const SLUG = pluginSlug();

function makeSandbox(prefix = 'eureka-v291-int-') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(root, 'ws');
  const state = path.join(root, 'state');
  const home = path.join(root, 'home');
  const wisdom = path.join(home, `.${SLUG}`, 'wisdom');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const env = {
    ...process.env,
    SWARM_STATE_ROOT: state,
    EUREKA_USER_HOME: home,
    EUREKA_WISDOM_DIR: wisdom,
    EUREKA_DISABLE_DETACHED_REACTOR: '1',
    PLUGIN_ROOT: PLUGIN_DIR,
  };
  delete env.EUREKA_SWARM_ROLE;
  delete env.EUREKA_SWARM_WORKER_MODE;
  delete env.EUREKA_SWARM_CWD;
  delete env.EUREKA_SWARM_MAIN_ROOT;
  delete env.EUREKA_SWARM_ACTIVE;
  delete env.EUREKA_SWARM_TURN_TOKEN;

  const prevEnv = {
    SWARM_STATE_ROOT: process.env.SWARM_STATE_ROOT,
    EUREKA_USER_HOME: process.env.EUREKA_USER_HOME,
    EUREKA_WISDOM_DIR: process.env.EUREKA_WISDOM_DIR,
    EUREKA_DISABLE_DETACHED_REACTOR: process.env.EUREKA_DISABLE_DETACHED_REACTOR,
    PLUGIN_ROOT: process.env.PLUGIN_ROOT,
    EUREKA_SWARM_ROLE: process.env.EUREKA_SWARM_ROLE,
  };

  process.env.SWARM_STATE_ROOT = state;
  process.env.EUREKA_USER_HOME = home;
  process.env.EUREKA_WISDOM_DIR = wisdom;
  process.env.EUREKA_DISABLE_DETACHED_REACTOR = '1';
  process.env.PLUGIN_ROOT = PLUGIN_DIR;
  delete process.env.EUREKA_SWARM_ROLE;

  const cleanup = () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 });
    } catch {
      /* best-effort Windows temp cleanup */
    }
  };

  return { root, ws, state, home, wisdom, env, cleanup };
}

function runLedgerCli(args, env) {
  const proc = spawnSync(process.execPath, [LEDGER_CLI, ...args], {
    encoding: 'utf8',
    env,
    timeout: 20000,
  });
  let json = null;
  const trimmed = (proc.stdout || '').trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      json = JSON.parse(trimmed);
    } catch {
      json = null;
    }
  }
  return { status: proc.status, stdout: proc.stdout || '', stderr: proc.stderr || '', json };
}

test('T320. [v2.9.1 Facade & 33-Module Architecture Gate] lib-experimental-rigor registration, <=1300L CLI ceiling, and full public symbol re-exports', () => {
  assert.equal(FOUNDATION_HOOK_MODULES.has('lib-experimental-rigor.mjs'), true);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-experimental-rigor.mjs'], 1050);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['research-ledger-cli.mjs'], 1300);

  const cliLines = fs.readFileSync(LEDGER_CLI, 'utf8').replace(/\r?\n$/, '').split(/\r?\n/).length;
  assert.ok(cliLines <= 1300, `research-ledger-cli.mjs exceeded 1300 lines (${cliLines})`);

  const archErrors = [];
  const archRes = validateHooksArchitectureContract(PLUGIN_DIR, archErrors);
  assert.deepEqual(archErrors, []);
  assert.deepEqual(archRes.cycles, []);
  const expectedHookModules = RELEASE_HOOK_COUNT;
  assert.equal(archRes.checkedModules, expectedHookModules);

  const val = validatePlugin(PLUGIN_DIR);
  assert.equal(val.ok, true, val.errors.join('; '));
  assert.equal(val.warnings.length, 0, val.warnings.join('; '));

  assert.deepEqual([...VALID_THINKING_MODES].sort(), ['lite', 'standard', 'ultra']);
  assert.equal(ULTRA_REALITY_FIRST_PRINCIPLE, 'THEORY_GUIDES_EMPIRICAL_DECIDES');
  assert.equal(REVIEWER_SUBTRACK_IDS.length, 8);
  assert.equal(Object.keys(REVIEWER_SUBTRACK_CARDS).length, 8);
  assert.equal(Object.keys(THINKING_MODE_RIGOR_PROFILES).length, 3);
  assert.equal(VALID_DESIGN_RATIONALE_TYPES.has('heuristic'), true);
  assert.equal(VALID_OUTCOME_KINDS.has('neutral_tradeoff'), true);
  assert.equal(VALID_CLAIM_TONES.has('observed'), true);
  assert.equal(VALID_REVIEWER_CORRECTION_TIERS.has('FIX_PRESENTATION'), true);
  assert.equal(typeof queryReviewerSubtrackChecklist, 'function');
  assert.equal(typeof evaluateExperimentalSetupCompleteness, 'function');
  assert.equal(typeof evaluateTheoryRealityAlignment, 'function');
  assert.equal(typeof evaluateObjectiveReviewerTriage, 'function');
  assert.equal(typeof detectPercentagePointAmbiguity, 'function');
  assert.equal(typeof validateConcreteEvidenceRequest, 'function');
  assert.equal(typeof runExperimentalRigorCheck, 'function');
  assert.equal(typeof runWorkspaceRigorCheck, 'function');
});

test('T321. [v2.9.1 3-Tier Thinking Lifecycle & Lite Exploration Latitude] init-project --thinking-mode lite -> rapid multi-branch freeze-matrix -> seamless standard & ultra gear-shifts', () => {
  const sb = makeSandbox('eureka-t321-lite-tiers-');
  try {
    // 1. Initialize workspace in `lite` mode via CLI
    const initCli = runLedgerCli(
      [
        'init-project',
        '--cwd', sb.ws,
        '--mode', 'greenfield',
        '--domain', 'ai-ml',
        '--thinking-mode', 'lite',
        '--interaction-mode', 'autonomous',
        '--auto-approve-kickoff',
        '--topic', 'T1',
        '--title', 'Lite Rapid Multi-Branch Exploration',
        '--json',
      ],
      sb.env
    );
    assert.equal(initCli.status, 0, initCli.stderr || initCli.stdout);
    assert.equal(initCli.json.thinkingMode, 'lite');
    assert.equal(initCli.json.project.thinkingMode, 'lite');

    // `layout-check --strict` and `memory query` accept `lite` project manifest & topic state
    const layoutCli = runLedgerCli(['layout-check', '--cwd', sb.ws, '--strict', '--json'], sb.env);
    assert.equal(layoutCli.status, 0, layoutCli.stderr || layoutCli.stdout);
    assert.equal(layoutCli.json.ok, true);

    const briefLite = runLedgerCli(['memory', 'query', 'brief', '--cwd', sb.ws, '--topic', 'T1', '--json'], sb.env);
    assert.equal(briefLite.status, 0, briefLite.stderr || briefLite.stdout);
    assert.equal(briefLite.json.thinkingMode, 'lite');
    assert.equal(briefLite.json.thinkingGearShift.explorationProfile, 'maximum_freedom');
    assert.equal(briefLite.json.thinkingGearShift.recommendUltraUpgrade, false);

    // Topic T2 inherits `lite`; Topic T3 explicitly overrides to `standard`
    const addT2 = runLedgerCli(['memory', 'add-topic', '--cwd', sb.ws, '--topic', 'T2', '--title', 'Inherited Lite Topic', '--json'], sb.env);
    assert.equal(addT2.status, 0, addT2.stderr || addT2.stdout);
    assert.equal(addT2.json.thinkingMode, 'lite');

    const addT3 = runLedgerCli(
      ['memory', 'add-topic', '--cwd', sb.ws, '--topic', 'T3', '--title', 'Override Standard Topic', '--thinking-mode', 'standard', '--json'],
      sb.env
    );
    assert.equal(addT3.status, 0, addT3.stderr || addT3.stdout);
    assert.equal(addT3.json.thinkingMode, 'standard');

    // 2. Rapid variant sweep on same layer/operator/site-stem is ALLOWED in `lite` (`freeze-matrix` succeeds!)
    for (const [branch, site] of [['b1', 'attention_kernel-v1'], ['b2', 'attention_kernel_lr2']]) {
      const prop = runLedgerCli(
        [
          'evolution', 'propose',
          '--cwd', sb.ws, '--topic', 'T1', '--round', '1', '--branch', branch,
          '--layer', 'L3', '--operator', 'local_mutation', '--modality', 'code-patch',
          '--site', site,
          '--hypothesis', `快速试探 ${site} 在长上下文尾部的注意力熵稳定性`,
          '--if-supports', '长尾样本困惑度下降超过 5% 则保留并继续深挖该核变体',
          '--if-falsifies', '若梯度范数震荡或无增益则立刻换用跨层路由路线',
          '--shared-zone', '若仅短序列微涨而长尾持平，则结合稀疏门控做二次甄别',
          '--json',
        ],
        sb.env
      );
      assert.equal(prop.status, 0, prop.stderr || prop.stdout);
    }

    const freezeLite = runLedgerCli(
      ['evolution', 'freeze-matrix', '--cwd', sb.ws, '--topic', 'T1', '--round', '1', '--mode', 'search', '--json'],
      sb.env
    );
    assert.equal(freezeLite.status, 0, freezeLite.stderr || freezeLite.stdout);
    assert.equal(freezeLite.json.ok, true);
    assert.equal(freezeLite.json.thinkingMode, 'lite');
    assert.equal(freezeLite.json.branchCount, 2);

    // 3. Seamless gear-shift `lite` -> `standard` -> `ultra` -> positional `lite`
    const shiftStd = runLedgerCli(['thinking-mode', '--cwd', sb.ws, '--topic', 'T1', '--mode', 'standard', '--json'], sb.env);
    assert.equal(shiftStd.status, 0, shiftStd.stderr || shiftStd.stdout);
    assert.equal(shiftStd.json.previousMode, 'lite');
    assert.equal(shiftStd.json.thinkingMode, 'standard');

    // Under `standard`, the same suffix-only cluster on round 2 IS blocked by anti-homogeneity gate!
    for (const [branch, site] of [['b1', 'attention_kernel-v1'], ['b2', 'attention_kernel_lr2']]) {
      const prop2 = runLedgerCli(
        [
          'evolution', 'propose',
          '--cwd', sb.ws, '--topic', 'T1', '--round', '2', '--branch', branch,
          '--layer', 'L3', '--operator', 'local_mutation', '--modality', 'code-patch',
          '--site', site,
          '--hypothesis', `标准模式下复测 ${site}`,
          '--if-supports', '长尾样本困惑度下降超过 5% 则推进收敛',
          '--if-falsifies', '无增益则淘汰该局部微调',
          '--shared-zone', '区间重叠时补充细粒度子群分析',
          '--json',
        ],
        sb.env
      );
      assert.equal(prop2.status, 0, prop2.stderr || prop2.stdout);
    }
    const freezeStdBlock = runLedgerCli(
      ['evolution', 'freeze-matrix', '--cwd', sb.ws, '--topic', 'T1', '--round', '2', '--mode', 'search', '--json'],
      sb.env
    );
    assert.equal(freezeStdBlock.status, 2);
    assert.equal(freezeStdBlock.json.code, 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED');

    // Shift to `ultra`, then positional `lite`, then back to `ultra`
    const shiftUltra = runLedgerCli(['thinking-mode', '--cwd', sb.ws, '--topic', 'T1', '--mode', 'ultra', '--json'], sb.env);
    assert.equal(shiftUltra.status, 0, shiftUltra.stderr || shiftUltra.stdout);
    assert.equal(shiftUltra.json.previousMode, 'standard');
    assert.equal(shiftUltra.json.thinkingMode, 'ultra');

    const shiftPosLite = runLedgerCli(['thinking-mode', 'lite', '--cwd', sb.ws, '--topic', 'T1', '--json'], sb.env);
    assert.equal(shiftPosLite.status, 0, shiftPosLite.stderr || shiftPosLite.stdout);
    assert.equal(shiftPosLite.json.previousMode, 'ultra');
    assert.equal(shiftPosLite.json.thinkingMode, 'lite');
  } finally {
    sb.cleanup();
  }
});

test('T322. [v2.9.1 Reality-First Ultra CLI & Wisdom Harvest] ultra-transfer + ultra-probe with assumptionDeviations & theoryDeviationNote -> VALIDATED_BY_REALITY & retro harvest', () => {
  const sb = makeSandbox('eureka-t322-ultra-reality-');
  try {
    runLedgerCli(
      [
        'project-init', '--cwd', sb.ws, '--mode', 'greenfield', '--domain', 'systems-net',
        '--thinking-mode', 'ultra', '--interaction-mode', 'autonomous', '--retro-mode', 'auto',
        '--auto-approve-kickoff', '--topic', 'T1', '--title', 'Reality-First Tail Latency Control', '--json',
      ],
      sb.env
    );

    const sessionPayloadPath = path.join(sb.ws, 'work', 'plan', 'ultra-reality-session.json');
    fs.writeFileSync(
      sessionPayloadPath,
      JSON.stringify(
        {
          topicId: 'T1',
          entryMode: 'user_seed',
          userSeed: '借鉴最优停时或流体背压控制突发队列尾延迟',
          structuralProblem: '重尾突发到达下固定阈值丢包引发吞吐塌缩与 P99 排队抖动的对偶矛盾',
          tracks: ['user_seed', 'math_foundation'],
          candidates: [
            {
              candidateId: 'UR1',
              track: 'user_seed',
              targetDomain: 'systems-net',
              topicFamily: 'tail-latency-backpressure',
              title: 'Snell 包络离散最优停时主动卸荷',
              sourceDomain: '随机过程最优停时理论',
              sourceTheoremOrEquation: 'Snell envelope V_t = max(g(X_t), E[V_{t+1} | F_t])',
              combinationDesign: '用滑动分位数近似条件期望阈值，在队列拐点前提前分流重尾慢请求',
              mappingAndPremises: '队列等待代价映射为停时收益，连续马氏链离散化为微秒级采样窗口',
              computabilityAndComplexity: 'O(1) 环形缓冲查表，单包开销 < 40ns',
              bottleneckAttack: '消除固定队列水位线在重尾突发下的滞后雪崩',
              assumptionDeviations: '真实 RPC 流量具有强自相似突发（Hurst > 0.8），违背原定理独立同分布马氏到达假设',
              empiricalTakeaway: '短窗口指数遗忘分位数足以吸收非马氏突发漂移',
              priorArtAudit: {
                queries: ['Snell envelope optimal stopping RPC tail latency shedding'],
                closestPapers: ['CoDel Queue Management (2012)'],
                collisionVerdict: 'second_order_breakthrough',
                priorLimitationBroken: '无需固定驻留时间魔法常数，按实时到达偏度动态收缩停时边界',
              },
            },
            {
              candidateId: 'UR2',
              track: 'math_foundation',
              targetDomain: 'systems-net',
              topicFamily: 'tail-latency-backpressure',
              title: '理想不可压缩欧拉势流均衡路由',
              sourceDomain: '经典流体力学',
              sourceTheoremOrEquation: 'Bernoulli invariant p/\\rho + v^2/2 + \\Phi = const',
              combinationDesign: '将节点负载视作势能按伯努利守恒分配流量',
              mappingAndPremises: '要求各工作节点处理速率连续无粘滞且零状态切换延迟',
              computabilityAndComplexity: 'O(M) 节点扫描',
              bottleneckAttack: '试图平滑热点节点队列堆积',
              priorArtAudit: {
                queries: ['Bernoulli potential flow load balancing lossless'],
                closestPapers: [],
                collisionVerdict: 'green_ocean',
              },
            },
          ],
        },
        null,
        2
      ),
      'utf8'
    );

    const utCli = runLedgerCli(
      ['ultra-transfer', '--cwd', sb.ws, '--topic', 'T1', '--file', 'work/plan/ultra-reality-session.json', '--json'],
      sb.env
    );
    assert.equal(utCli.status, 0, utCli.stderr || utCli.stdout);
    assert.equal(utCli.json.ok, true);
    assert.equal(utCli.json.realityFirstPrinciple, 'THEORY_GUIDES_EMPIRICAL_DECIDES');
    assert.match(utCli.json.survivingCandidates[0].assumptionDeviations, /Hurst > 0\.8/);

    // UR1: Empirical win DESPITE broken i.i.d. Markov assumption -> `VALIDATED_BY_REALITY`!
    const probeWin = runLedgerCli(
      [
        'ultra-probe',
        '--cwd', sb.ws, '--topic', 'T1', '--candidate', 'UR1',
        '--duration-sec', '150', '--lines', '74', '--passed', 'true',
        '--signal', 'Pareto(alpha=1.2) 突发仿真下 P99 尾延迟降低 43%，吞吐无损',
        '--theory-deviation-note', '即便违背独立马氏到达与无限视距假设，4ms 指数遗忘窗口下停时阈值依然稳定收敛',
        '--empirical-takeaway', '离散近似局部单调性比全局马氏平稳性更关键',
        '--json',
      ],
      sb.env
    );
    assert.equal(probeWin.status, 0, probeWin.stderr || probeWin.stdout);
    assert.equal(probeWin.json.microProbeVerified, true);
    assert.equal(probeWin.json.empiricalVerdict, 'VALIDATED_BY_REALITY');
    assert.equal(probeWin.json.empiricalOverridesTheory, true);
    assert.match(probeWin.json.theoryDeviationNote, /违背独立马氏到达/);

    // UR2: Elegant paper equation FALSIFIED by discrete reality -> `FALSIFIED_BY_REALITY`!
    const probeFail = runLedgerCli(
      [
        'ultra-probe',
        '--cwd', sb.ws, '--topic', 'T1', '--candidate', 'UR2',
        '--duration-sec', '65', '--lines', '52', '--passed', 'false',
        '--signal', '离散批量调度延迟导致势流反相自激振荡，P99 恶化 2.4x',
        '--theory-deviation-note', '连续无粘滞假设在毫秒级状态反馈延迟下彻底失效',
        '--json',
      ],
      sb.env
    );
    assert.equal(probeFail.status, 0, probeFail.stderr || probeFail.stdout);
    assert.equal(probeFail.json.microProbeVerified, false);
    assert.equal(probeFail.json.empiricalVerdict, 'FALSIFIED_BY_REALITY');

    // `retro harvest` preserves deviation notes & `VALIDATED_BY_REALITY` on distilled wisdom cards
    const harvestCli = runLedgerCli(['retro', 'harvest', '--cwd', sb.ws, '--topic', 'T1', '--json'], sb.env);
    assert.equal(harvestCli.status, 0, harvestCli.stderr || harvestCli.stdout);
    const harvested = harvestSessionSignals({ cwd: sb.ws, topicId: 'T1' });
    const verifiedCard = harvested.harvest.ultraWisdomCards.find((c) => c.candidateId === 'UR1');
    const pitfallCard = harvested.harvest.ultraWisdomCards.find((c) => c.candidateId === 'UR2');
    assert.ok(verifiedCard);
    assert.equal(verifiedCard.empiricalVerdict, 'VALIDATED_BY_REALITY');
    assert.match(verifiedCard.theoryDeviationNote, /违背独立马氏到达/);
    assert.match(verifiedCard.empiricalTakeaway, /离散近似局部单调性/);
    assert.match(verifiedCard.summary, /理论与现实偏差仍奏效/);
    assert.match(verifiedCard.validWhen, /实测容忍偏差/);

    assert.ok(pitfallCard);
    assert.equal(pitfallCard.empiricalVerdict, 'FALSIFIED_BY_REALITY');
    assert.match(pitfallCard.summary, /理论与现实偏差根因/);

    const retroRes = proposeRetro({
      cwd: sb.ws,
      wisdomDir: sb.wisdom,
      proposal: {
        summary: '沉淀理论引路实测为王跨界同构与偏差边界卡片',
        operations: [verifiedCard, pitfallCard],
      },
    });
    assert.equal(retroRes.ok, true);
    if (retroRes.status !== 'APPLIED') {
      const app = applyRetro({ cwd: sb.ws, wisdomDir: sb.wisdom, choice: 'A', auto: true });
      assert.equal(app.ok, true);
    }
  } finally {
    sb.cleanup();
  }
});

test('T323. [v2.9.1 rigor-check CLI: 3-Tier Setup, Honest Heuristic & Theory-Reality] lite non-blocking, standard exploration vs convergence gates, and reality-first alignment', () => {
  const sb = makeSandbox('eureka-t323-rigor-setup-');
  try {
    runLedgerCli(
      [
        'project-init', '--cwd', sb.ws, '--mode', 'greenfield', '--domain', 'ai-ml',
        '--thinking-mode', 'lite', '--interaction-mode', 'autonomous', '--auto-approve-kickoff',
        '--topic', 'T1', '--title', 'Rigor Check CLI Matrix', '--json',
      ],
      sb.env
    );

    // 1. `lite` mode: completely non-blocking (`exit=0, blocking=false`) even when split/cost are loose
    const liteSetup = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--topic', 'T1', '--check', 'setup',
        '--beat-sota', 'true', '--split-unit', 'sample', '--claim-scope', 'cross-entity',
        '--retries-accounted', 'false', '--design-rationale', 'heuristic', '--json',
      ],
      sb.env
    );
    assert.equal(liteSetup.status, 0, liteSetup.stderr || liteSetup.stdout);
    assert.equal(liteSetup.json.thinkingMode, 'lite');
    assert.equal(liteSetup.json.blocking, false);
    assert.equal(liteSetup.json.modePolicy, 'explore_freely');
    assert.equal(liteSetup.json.honestHeuristicAccepted, true);

    // 2. Switch to `standard`: early exploration (`beatSota=false`) is STILL non-blocking (`exit=0`), issuing gentle advisories
    runLedgerCli(['thinking-mode', 'standard', '--cwd', sb.ws, '--topic', 'T1', '--json'], sb.env);
    const stdEarly = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--topic', 'T1', '--check', 'setup',
        '--phase', 'exploration', '--split-unit', 'sample', '--claim-scope', 'cross-entity',
        '--canonical-test-count', '1000', '--evaluated-count', '940', '--abstain-count', '60',
        '--full-denominator-reported', 'false', '--json',
      ],
      sb.env
    );
    assert.equal(stdEarly.status, 0, stdEarly.stderr || stdEarly.stdout);
    assert.equal(stdEarly.json.thinkingMode, 'standard');
    assert.equal(stdEarly.json.phase, 'exploration');
    assert.equal(stdEarly.json.blocking, false);
    assert.equal(stdEarly.json.ok, true);
    assert.ok(stdEarly.json.flaggedCodes.includes('SPLIT_SCOPE_MISMATCH'));
    assert.ok(stdEarly.json.flaggedCodes.includes('IMPLICIT_DENOMINATOR_SHRINKAGE'));
    assert.match(stdEarly.json.advisories[0], /探索期非阻断提醒/);

    // 3. `standard` convergence (`--beat-sota true`): blocks `SPLIT_SCOPE_MISMATCH` & `IMPLICIT_DENOMINATOR_SHRINKAGE` (`exit=2`)
    const stdConvBlock = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--topic', 'T1', '--check', 'setup',
        '--beat-sota', 'true', '--split-unit', 'sample', '--claim-scope', 'cross-entity',
        '--canonical-test-count', '1000', '--evaluated-count', '940', '--full-denominator-reported', 'false',
        '--json',
      ],
      sb.env
    );
    assert.equal(stdConvBlock.status, 2);
    assert.equal(stdConvBlock.json.ok, false);
    assert.equal(stdConvBlock.json.blocking, true);
    assert.deepEqual(stdConvBlock.json.flaggedCodes, ['SPLIT_SCOPE_MISMATCH', 'IMPLICIT_DENOMINATOR_SHRINKAGE']);

    // 4. `standard` convergence with aligned split, full denominator & honest `heuristic` rationale PASSES cleanly (`exit=0`)!
    const stdConvHeuristicOk = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--topic', 'T1', '--check', 'setup',
        '--beat-sota', 'true', '--split-unit', 'entity', '--claim-scope', 'cross-entity',
        '--canonical-test-count', '1000', '--evaluated-count', '960', '--abstain-count', '40',
        '--full-denominator-reported', 'true', '--retries-accounted', 'true',
        '--peak-ram-separated', 'true', '--curve-vs-final-separated', 'true',
        '--design-rationale', 'heuristic', '--json',
      ],
      sb.env
    );
    assert.equal(stdConvHeuristicOk.status, 0, stdConvHeuristicOk.stderr || stdConvHeuristicOk.stdout);
    assert.equal(stdConvHeuristicOk.json.ok, true);
    assert.equal(stdConvHeuristicOk.json.blocking, false);
    assert.equal(stdConvHeuristicOk.json.honestHeuristicAccepted, true);
    assert.match(stdConvHeuristicOk.json.honestHeuristicNote, /heuristic/);

    // 5. `theory-reality` CLI check: empirical win overrides violated assumptions (`EMPIRICAL_WIN_VALIDATED`), overclaimed proof -> `DOWNGRADE_CLAIM`
    const trWin = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--check', 'theory-reality',
        '--passed', 'true', '--assumptions-violated', 'true',
        '--theory-deviation-note', '小批量离散梯度存在非零噪声，违背连续确定性流假设但实测收敛更快',
        '--claim-tone', 'observed', '--json',
      ],
      sb.env
    );
    assert.equal(trWin.status, 0, trWin.stderr || trWin.stdout);
    assert.equal(trWin.json.verdict, 'EMPIRICAL_WIN_VALIDATED');
    assert.equal(trWin.json.keepMechanism, true);
    assert.equal(trWin.json.deviationRecordedAsFinding, true);

    const trOverclaim = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--check', 'theory-reality',
        '--passed', 'true', '--assumptions-violated', 'true',
        '--claim-tone', 'proved', '--json',
      ],
      sb.env
    );
    assert.equal(trOverclaim.status, 0, trOverclaim.stderr || trOverclaim.stdout);
    assert.equal(trOverclaim.json.verdict, 'DOWNGRADE_CLAIM');
    assert.equal(trOverclaim.json.zeroComputeFix, true);
    assert.equal(trOverclaim.json.keepMechanism, true);
  } finally {
    sb.cleanup();
  }
});

test('T324. [v2.9.1 Objective @res-reviewer Triage & Reviewer-Only 8-Subtrack Scoping] neutral/negative PASS + [ADVISORY], pp vs % FIX_PRESENTATION, anti-nitpick block, and zero explorer burden', () => {
  const sb = makeSandbox('eureka-t324-reviewer-triage-');
  try {
    runLedgerCli(
      [
        'project-init', '--cwd', sb.ws, '--mode', 'greenfield', '--domain', 'ai-ml',
        '--thinking-mode', 'standard', '--interaction-mode', 'autonomous', '--auto-approve-kickoff',
        '--topic', 'T1', '--title', 'Objective Reviewer Calibration', '--json',
      ],
      sb.env
    );

    // 1. Neutral trade-off & clean negative results pass directly with `VERDICT: PASS` + non-blocking `[ADVISORY]`
    const neutralPass = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--check', 'reviewer-triage',
        '--outcome-kind', 'neutral_tradeoff',
        '--advisory', '顺手在表 2 补充 P99 延迟列单位 ms 即可',
        '--json',
      ],
      sb.env
    );
    assert.equal(neutralPass.status, 0, neutralPass.stderr || neutralPass.stdout);
    assert.equal(neutralPass.json.verdict, 'PASS');
    assert.equal(neutralPass.json.blocking, false);
    assert.equal(neutralPass.json.requiresExperimentRerun, false);
    assert.equal(neutralPass.json.neutralOrNegativeRespected, true);
    assert.equal(neutralPass.json.formattedAdvisories[0], '[ADVISORY] 顺手在表 2 补充 P99 延迟列单位 ms 即可');

    const negativePass = runLedgerCli(
      ['rigor-check', '--cwd', sb.ws, '--check', 'reviewer-triage', '--outcome-kind', 'clean_negative', '--json'],
      sb.env
    );
    assert.equal(negativePass.status, 0, negativePass.stderr || negativePass.stdout);
    assert.equal(negativePass.json.verdict, 'PASS');
    assert.equal(negativePass.json.neutralOrNegativeRespected, true);

    // 2. `pp` vs `%` confusion triggers 0-compute `FIX_PRESENTATION` (`requiresExperimentRerun: false`)
    const ppFix = runLedgerCli(
      [
        'rigor-check', '--cwd', sb.ws, '--check', 'reviewer-triage',
        '--baseline-pct', '50', '--current-pct', '55', '--reported-pp-delta', '10',
        '--json',
      ],
      sb.env
    );
    assert.equal(ppFix.status, 0, ppFix.stderr || ppFix.stdout);
    assert.equal(ppFix.json.verdict, 'FIX_PRESENTATION');
    assert.equal(ppFix.json.zeroComputeFix, true);
    assert.equal(ppFix.json.requiresExperimentRerun, false);
    assert.equal(ppFix.json.percentagePointCheck.reasonCode, 'PP_VS_RELATIVE_PCT_CONFUSED');

    // 3. Vague fault-finding nitpick `"需要加强实验"` is hard-blocked (`VAGUE_REVIEW_NITPICK_FORBIDDEN`, `exit=2`)
    const vaguePayloadRel = 'work/plan/vague-review.json';
    fs.writeFileSync(
      path.join(sb.ws, vaguePayloadRel),
      JSON.stringify({ check: 'reviewer-triage', coreClaimInvalidated: true, fixes: ['需要加强实验，建议多跑几个数据集'] }),
      'utf8'
    );
    const vagueBlocked = runLedgerCli(['rigor-check', '--cwd', sb.ws, '--file', vaguePayloadRel, '--json'], sb.env);
    assert.equal(vagueBlocked.status, 2);
    assert.equal(vagueBlocked.json.ok, false);
    assert.equal(vagueBlocked.json.code, 'VAGUE_REVIEW_NITPICK_FORBIDDEN');

    // Concrete single-variable control request succeeds cleanly
    const concreteFileRel = 'work/plan/concrete-review.json';
    fs.writeFileSync(
      path.join(sb.ws, concreteFileRel),
      JSON.stringify({
        check: 'reviewer-triage',
        coreClaimInvalidated: true,
        fixes: [{ controlVariable: 'max_tool_retries=3', experiment: '锁定 max_tool_retries=3 与同一采样温度，隔离测试单步反思带来的净增益' }],
      }),
      'utf8'
    );
    const concreteOk = runLedgerCli(['rigor-check', '--cwd', sb.ws, '--file', concreteFileRel, '--json'], sb.env);
    assert.equal(concreteOk.status, 0, concreteOk.stderr || concreteOk.stdout);
    assert.equal(concreteOk.json.verdict, 'NEEDS_MORE_EVIDENCE');
    assert.match(concreteOk.json.concreteFixes[0], /max_tool_retries=3/);

    // 4. Reviewer-only 8-subtrack scoping: active for `res-reviewer`, zero-burden inactive for `res-specialist` & `res-lead`
    const revSub = runLedgerCli(
      ['rigor-check', '--cwd', sb.ws, '--topic', 'T1', '--thinking-mode', 'standard', '--subtrack', 'llm-agent', '--role', 'res-reviewer', '--json'],
      sb.env
    );
    assert.equal(revSub.status, 0, revSub.stderr || revSub.stdout);
    assert.equal(revSub.json.scopedToReviewerOnly, true);
    assert.equal(revSub.json.activeForCaller, true);
    assert.equal(revSub.json.subtrack, 'llm-agent');
    assert.equal(revSub.json.checks.length, 4);

    const specSub = runLedgerCli(
      ['rigor-check', '--cwd', sb.ws, '--topic', 'T1', '--subtrack', 'llm-agent', '--role', 'res-specialist', '--json'],
      sb.env
    );
    assert.equal(specSub.status, 0, specSub.stderr || specSub.stdout);
    assert.equal(specSub.json.scopedToReviewerOnly, true);
    assert.equal(specSub.json.activeForCaller, false);
    assert.deepEqual(specSub.json.checks, []);

    // Also verify `memory query --type checklist --subtrack ... --role ...` integration
    const memClRev = runLedgerCli(
      ['memory', 'query', '--cwd', sb.ws, '--type', 'checklist', '--topic', 'T1', '--contribution-type', 'learning-method', '--subtrack', 'rare-event-uncertainty', '--role', 'res-reviewer', '--json'],
      sb.env
    );
    assert.equal(memClRev.status, 0, memClRev.stderr || memClRev.stdout);
    assert.equal(memClRev.json.rigorProfile.mode, 'standard');
    assert.equal(memClRev.json.subtrackChecklist.activeForCaller, true);
    assert.equal(memClRev.json.subtrackChecklist.subtrack, 'rare-event-uncertainty');

    const memClSpec = runLedgerCli(
      ['memory', 'query', '--cwd', sb.ws, '--type', 'checklist', '--topic', 'T1', '--subtrack', 'rare-event-uncertainty', '--role', 'res-specialist-1', '--json'],
      sb.env
    );
    assert.equal(memClSpec.status, 0, memClSpec.stderr || memClSpec.stdout);
    assert.equal(memClSpec.json.subtrackChecklist.activeForCaller, false);
    assert.deepEqual(memClSpec.json.subtrackChecklist.checks, []);
  } finally {
    sb.cleanup();
  }
});

test('T325. [v2.9.1 Offline Portal 3-Tier Badges & XSS-Safe Reality-Deviation Notes] renders LITE / STANDARD / ULTRA badges, VALIDATED_BY_REALITY notes, 0 CDN, and 0 TCB rollbacks', () => {
  const sb = makeSandbox('eureka-t325-portal-tiers-');
  try {
    const xssPayload = '<script>window.__v291_pwned=1</script><img src=x onerror=alert(7)>';
    runLedgerCli(
      [
        'project-init', '--cwd', sb.ws, '--mode', 'greenfield', '--domain', 'ai-ml',
        '--thinking-mode', 'lite', '--interaction-mode', 'autonomous', '--auto-approve-kickoff',
        '--topic', 'T1', '--title', 'Lite Exploration Topic', '--json',
      ],
      sb.env
    );
    runLedgerCli(
      ['memory', 'add-topic', '--cwd', sb.ws, '--topic', 'T2', '--title', 'Standard Balanced Topic', '--thinking-mode', 'standard', '--json'],
      sb.env
    );
    runLedgerCli(
      ['memory', 'add-topic', '--cwd', sb.ws, '--topic', 'T3', '--title', 'Ultra Reality-First Topic', '--thinking-mode', 'ultra', '--json'],
      sb.env
    );

    // 1. Verify `LITE` badge in static `<noscript>` & live dataset when T1 (`lite`) is primary
    const liteDataset = collectProjectPortalDataset({ cwd: sb.ws });
    assert.equal(liteDataset.project.thinkingMode, 'lite');
    assert.deepEqual(
      liteDataset.topics.map((t) => [t.topicId, t.thinkingMode]),
      [['T1', 'lite'], ['T2', 'standard'], ['T3', 'ultra']]
    );

    const litePortal = buildProjectPortal({ cwd: sb.ws, includeDeliverables: false, syncWeb: false });
    const liteHtml = fs.readFileSync(litePortal.controlPortalPath, 'utf8');
    assert.match(liteHtml, /badge-thinking-lite/);
    assert.match(liteHtml, /badge-thinking-standard/);
    assert.match(liteHtml, /badge-thinking-ultra/);
    assert.match(liteHtml, />LITE<\/span>/);

    // 2. Record Ultra session + micro-probe with XSS-laced `assumptionDeviations` & `theoryDeviationNote` on T1 after upgrading T1 -> `ultra`
    runLedgerCli(['thinking-mode', 'ultra', '--cwd', sb.ws, '--topic', 'T1', '--json'], sb.env);
    const utPath = path.join(sb.ws, 'work', 'plan', 'portal-ultra.json');
    fs.writeFileSync(
      utPath,
      JSON.stringify({
        topicId: 'T1',
        structuralProblem: `非平稳流式特征协方差漂移与低秩更新数值失稳矛盾 ${xssPayload}`,
        tracks: ['math_foundation', 'cross_science'],
        candidates: [
          {
            candidateId: 'UP1',
            track: 'math_foundation',
            title: '黎曼流形测地线重正交追踪',
            sourceDomain: '微分几何 Grassmann 流形',
            sourceTheoremOrEquation: 'Grassmann exponential map Exp_U(\\Delta) = U V cos(\\Sigma) V^T + Q sin(\\Sigma) V^T',
            combinationDesign: '单步秩-1 切空间投影替代全矩阵奇异值重分解',
            mappingAndPremises: '局部曲率有界且步长满足单射半径约束',
            computabilityAndComplexity: 'O(d r) 线性复杂度',
            bottleneckAttack: '消除欧氏直接相加引发的列空间坍缩',
            assumptionDeviations: `量化半精度 FP16 下切向量正交残差约 1e-3 ${xssPayload}`,
            empiricalTakeaway: `每 32 步轻量 Householder 校准即可彻底吸收离散舍入漂移 ${xssPayload}`,
            priorArtAudit: { queries: ['Grassmann geodesic streaming low rank FP16'], closestPapers: [], collisionVerdict: 'green_ocean' },
          },
          {
            candidateId: 'UP2',
            track: 'cross_science',
            title: '卡尔曼平方根信息滤波跟踪',
            sourceDomain: '航天导航控制',
            sourceTheoremOrEquation: 'SRIF QR update [R_{k-1}; H_k] -> R_k',
            combinationDesign: 'Cholesky 因子增量三角旋转',
            mappingAndPremises: '高斯观测白噪声',
            computabilityAndComplexity: 'O(r^2 d)',
            bottleneckAttack: '保持半正定数值稳定',
            priorArtAudit: { queries: ['SRIF square root filter feature covariance'], closestPapers: [], collisionVerdict: 'green_ocean' },
          },
        ],
      }),
      'utf8'
    );
    const utRes = runLedgerCli(['ultra-transfer', '--cwd', sb.ws, '--topic', 'T1', '--file', 'work/plan/portal-ultra.json', '--json'], sb.env);
    assert.equal(utRes.status, 0, utRes.stderr || utRes.stdout);

    const upRes = runLedgerCli(
      [
        'ultra-probe', '--cwd', sb.ws, '--topic', 'T1', '--candidate', 'UP1',
        '--duration-sec', '95', '--lines', '64', '--passed', 'true',
        '--signal', '10k 步流式跟踪子空间夹角误差降低 68%',
        '--theory-deviation-note', `FP16 离散舍入违背精确流形切空间正交前提但实测依然收敛 ${xssPayload}`,
        '--json',
      ],
      sb.env
    );
    assert.equal(upRes.status, 0, upRes.stderr || upRes.stdout);

    const snapBefore = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-controller',
      instanceId: 'inst-v291-portal',
      turnId: 'turn-v291-1',
    });
    const buildCli = runLedgerCli(['portal', 'build', '--cwd', sb.ws, '--no-web-sync', '--json'], sb.env);
    assert.equal(buildCli.status, 0, buildCli.stderr || buildCli.stdout);

    const guardAfter = verifyAndRollbackPostTurn({
      snapshotId: snapBefore.snapshotId,
      cwd: sb.ws,
      role: 'res-controller',
      expectedInstanceId: 'inst-v291-portal',
      expectedTurnId: 'turn-v291-1',
    });
    assert.equal(guardAfter.ok, true);
    assert.deepEqual(guardAfter.rolledBackFiles, []);

    const ultraHtml = fs.readFileSync(litePortal.controlPortalPath, 'utf8');
    assert.match(ultraHtml, />ULTRA<\/span>/);
    assert.match(ultraHtml, /VALIDATED_BY_REALITY/);
    assert.match(ultraHtml, /reality-deviation-note/);
    assert.match(ultraHtml, /理论与现实偏差实录/);
    assert.match(ultraHtml, /FP16 离散舍入违背精确流形切空间正交前提/);

    // Zero external CDN & strict HTML/JSON XSS escaping
    assert.equal(/<(?:script|link|img)\b[^>]*\b(?:src|href)=["']https?:\/\//i.test(ultraHtml), false);
    assert.equal(ultraHtml.includes('<script>window.__v291_pwned=1</script>'), false);
    assert.equal(ultraHtml.includes('<img src=x onerror=alert(7)>'), false);
  } finally {
    sb.cleanup();
  }
});

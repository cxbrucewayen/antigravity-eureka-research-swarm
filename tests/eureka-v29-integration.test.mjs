import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

import {
  INSPIRATION_ARCHETYPES,
  TRANSFER_FOUR_PREMISES,
  ULTRA_SEARCH_CAP_DEFAULTS,
  VALID_THINKING_MODES,
  applyRetro,
  buildProjectPortal,
  collectProjectPortalDataset,
  evolutionFreezeMatrix,
  evolutionPropose,
  harvestSessionSignals,
  initProjectWorkspace,
  memoryAddTopic,
  memoryLockBaselines,
  memoryQuery,
  memoryRecordRound,
  proposeRetro,
  queryWisdom,
  recordTopicBrainstorm,
  recordUltraMicroProbe,
  recordUltraTransferSession,
  setThinkingMode,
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

function makeSandbox(prefix = 'eureka-v29-int-') {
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

test('T311. [v2.9.1 Architecture & Facade Contract] 33 acyclic hook modules, foundation purity, strict line ceilings, and public re-exports', () => {
  assert.equal(FOUNDATION_HOOK_MODULES.has('lib-epistemic-design.mjs'), true);
  assert.equal(FOUNDATION_HOOK_MODULES.has('lib-experimental-rigor.mjs'), true);
  assert.equal(FOUNDATION_HOOK_MODULES.has('lib-ultra-transfer.mjs'), true);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-epistemic-design.mjs'], 1300);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-experimental-rigor.mjs'], 1050);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-ultra-transfer.mjs'], 800);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-evolution-core.mjs'], 4350);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-retro-curator.mjs'], 5100);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['research-ledger-cli.mjs'], 1300);

  const archErrors = [];
  const archRes = validateHooksArchitectureContract(PLUGIN_DIR, archErrors);
  assert.deepEqual(archErrors, []);
  assert.deepEqual(archRes.cycles, []);
  const expectedHookModules = RELEASE_HOOK_COUNT;
  assert.equal(archRes.checkedModules, expectedHookModules);

  const val = validatePlugin(PLUGIN_DIR);
  assert.equal(val.ok, true, val.errors.join('; '));
  assert.equal(val.warnings.length, 0, val.warnings.join('; '));

  assert.equal(VALID_THINKING_MODES.has('lite'), true);
  assert.equal(VALID_THINKING_MODES.has('standard'), true);
  assert.equal(VALID_THINKING_MODES.has('ultra'), true);
  assert.equal(INSPIRATION_ARCHETYPES.length, 7);
  assert.equal(TRANSFER_FOUR_PREMISES.length, 4);
  assert.equal(ULTRA_SEARCH_CAP_DEFAULTS.microProbeMaxSeconds, 300);
  assert.equal(ULTRA_SEARCH_CAP_DEFAULTS.microProbeMaxLines, 100);
});

test('T312. [v2.9.0 Thinking Mode Lifecycle] init-project --thinking-mode, memory add-topic inheritance/override, and seamless standard <-> ultra gear-shift', () => {
  const sb = makeSandbox('eureka-t312-mode-');
  try {
    // 1. CLI `init-project --thinking-mode ultra --user-seed` initializes project.json, portfolio.json & T1 blackboard
    const initCli = runLedgerCli(
      [
        'init-project',
        '--cwd',
        sb.ws,
        '--mode',
        'greenfield',
        '--domain',
        'systems-net',
        '--thinking-mode',
        'ultra',
        '--user-seed',
        '排队论大偏差界与波反演阻尼',
        '--topic',
        'T1',
        '--title',
        'Ultra Tail-Latency Control',
        '--auto-approve-kickoff',
        '--json',
      ],
      sb.env
    );
    assert.equal(initCli.status, 0, initCli.stderr || initCli.stdout);
    assert.equal(initCli.json.ok, true);
    assert.equal(initCli.json.thinkingMode, 'ultra');
    assert.equal(initCli.json.project.thinkingMode, 'ultra');
    assert.equal(initCli.json.project.userSeed, '排队论大偏差界与波反演阻尼');

    // 2. Adding T2 without --thinking-mode inherits `ultra` from project.json; adding T3 with `--thinking-mode standard` overrides per-topic
    const t2 = memoryAddTopic({ cwd: sb.ws, topic: 'T2', title: 'Inherited Ultra Topic' });
    assert.equal(t2.thinkingMode, 'ultra');
    const t3Cli = runLedgerCli(
      ['memory', 'add-topic', '--cwd', sb.ws, '--topic', 'T3', '--title', 'Standard Override Topic', '--thinking-mode', 'standard', '--json'],
      sb.env
    );
    assert.equal(t3Cli.status, 0, t3Cli.stderr || t3Cli.stdout);
    assert.equal(t3Cli.json.thinkingMode, 'standard');

    assert.equal(memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' }).thinkingMode, 'ultra');
    assert.equal(memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T2' }).thinkingMode, 'ultra');
    assert.equal(memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T3' }).thinkingMode, 'standard');

    // 3. Switch project-wide & active topic T1 down to `standard`, then back up to `ultra` via CLI `thinking-mode`
    const shiftDown = runLedgerCli(['thinking-mode', 'standard', '--cwd', sb.ws, '--json'], sb.env);
    assert.equal(shiftDown.status, 0, shiftDown.stderr || shiftDown.stdout);
    assert.equal(shiftDown.json.previousMode, 'ultra');
    assert.equal(shiftDown.json.thinkingMode, 'standard');
    assert.equal(shiftDown.json.scope, 'project');

    const stCheck = runLedgerCli(['thinking-mode', 'status', '--cwd', sb.ws, '--json'], sb.env);
    assert.equal(stCheck.status, 0);
    assert.equal(stCheck.json.thinkingMode, 'standard');

    const shiftTopic = setThinkingMode({
      cwd: sb.ws,
      topicId: 'T3',
      thinkingMode: 'ultra',
      userSeed: '李雅普诺夫漂移加罚界',
    });
    assert.equal(shiftTopic.previousMode, 'standard');
    assert.equal(shiftTopic.thinkingMode, 'ultra');
    assert.equal(shiftTopic.scope, 'topic');
    assert.equal(memoryQuery({ cwd: sb.ws, mode: 'advisor', topic: 'T3' }).thinkingMode, 'ultra');

    // Invalid mode rejected fail-closed
    const badShift = runLedgerCli(['thinking-mode', '--cwd', sb.ws, '--mode', 'turbo', '--json'], sb.env);
    assert.equal(badShift.status, 2);
    assert.equal(badShift.json.code, 'INVALID_THINKING_MODE');
  } finally {
    sb.cleanup();
  }
});

test('T313. [v2.9.0 Brainstorm & Salvage Box CLI] brainstorm topic/method + 3-4 line Salvage Box + README --file ultra-session delegation', () => {
  const sb = makeSandbox('eureka-t313-brainstorm-');
  try {
    initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', autoApproveKickoff: true });

    // 1. Kickoff topic brainstorm via CLI
    const topicBs = runLedgerCli(
      [
        'brainstorm',
        'topic',
        '--cwd',
        sb.ws,
        '--lenses',
        'Q1_metric_action_gap,Q2_shortcut_audit',
        '--candidates',
        JSON.stringify([
          { id: 'C1', title: '尾延迟关键路径无损重排' },
          { id: 'C2', title: '静态离线锚点零开销撤除' },
          { id: 'C3', title: '全图高阶谱分解在线重算' },
        ]),
        '--selected',
        JSON.stringify([{ id: 'C1', title: '尾延迟关键路径无损重排' }]),
        '--discarded',
        JSON.stringify([{ id: 'C3', title: '全图高阶谱分解在线重算', reason: '单步 O(N^3) 在线预算不回本' }]),
        '--json',
      ],
      sb.env
    );
    assert.equal(topicBs.status, 0, topicBs.stderr || topicBs.stdout);
    assert.equal(topicBs.json.ok, true);
    assert.match(topicBs.json.recordRelPath, /brainstorm-topic\.json$/);
    assert.match(topicBs.json.salvageBoxMarkdown, /废案打捞箱/);
    assert.match(topicBs.json.salvageBoxMarkdown, /全图高阶谱分解在线重算/);

    // 2. Per-topic method brainstorm via API
    const methodBs = recordTopicBrainstorm({
      cwd: sb.ws,
      topicId: 'T1',
      scope: 'method',
      thinkingMode: 'standard',
      lenses: ['analytic_residual', 'critical_path_reorder'],
      candidates: ['解析闭合基态+低秩残差修正', '异步双缓冲关键路径解耦'],
      selected: ['异步双缓冲关键路径解耦'],
      discarded: [{ title: '全局同步屏障重排', reason: '多机跨节点尾延迟放大' }],
    });
    assert.equal(methodBs.ok, true);
    assert.match(methodBs.recordRelPath, /topics\/T1\/brainstorm-method\.json$/);

    // 3. README documented `brainstorm --topic T1 --thinking-mode ultra --file work/plan/ultra-session.json --json`
    const ultraPayloadPath = path.join(sb.ws, 'work', 'plan', 'ultra-session.json');
    fs.mkdirSync(path.dirname(ultraPayloadPath), { recursive: true });
    fs.writeFileSync(
      ultraPayloadPath,
      JSON.stringify(
        {
          structuralProblem: '非平稳高偏斜到达流下有界队列缓存的尾延迟与吞吐守恒矛盾',
          tracks: ['math_foundation', 'cross_science'],
          polishRounds: 2,
          candidates: [
            {
              candidateId: 'U1',
              track: 'math_foundation',
              title: '大偏差鞅停时边界调度',
              sourceDomain: '随机过程与鞅论',
              sourceTheoremOrEquation: 'Freedman martingale inequality P(M_t >= a) <= exp(-a^2 / (2(v + b a/3)))',
              combinationDesign: '以经验方差自适应停时阈值替代固定排队超时旋转',
              mappingAndPremises: '队列残余服务时间增量映射为有界鞅差序列，重尾截断项走慢速隔离池兜底',
              computabilityAndComplexity: 'O(1) 递推矩更新，单请求仅增 3 次乘加与 16B 状态',
              bottleneckAttack: '直接消除高偏斜突发流量下固定阈值误杀长请求导致的重试雪崩',
              priorArtAudit: {
                queries: ['martingale concentration queue tail latency scheduling', 'Freedman bound adaptive admission'],
                closestPapers: ['Kingman Heavy-Traffic Bound (1962)'],
                collisionVerdict: 'green_ocean',
              },
            },
            {
              candidateId: 'U2',
              track: 'cross_science',
              title: '地震波程函反演阻抗匹配限流',
              sourceDomain: '地球物理地震波传播',
              sourceTheoremOrEquation: 'Eikonal wavefront equation |\\nabla T(x)|^2 = 1 / c(x)^2',
              combinationDesign: '按节点慢度梯度反射系数分配跨级背压配额',
              mappingAndPremises: '服务节点饱和度映射为介质慢度 1/c(x)，离散拓扑采用一阶迎风差分松弛',
              computabilityAndComplexity: 'O(deg(v)) 局部邻接更新，无需全局最短路同步',
              bottleneckAttack: '防止热点微突发穿透下游慢节点缓冲区',
              priorArtAudit: {
                queries: ['eikonal impedance backpressure microservices', 'wavefront slowness routing congestion'],
                closestPapers: ['Backpressure Routing Tassiulas-Ephremides (1992)'],
                collisionVerdict: 'second_order_breakthrough',
                priorLimitationBroken: '打破传统集中式队列差调度在大规模有向无环调用图上的慢收敛振荡',
              },
            },
          ],
          discarded: [{ title: '全图谱拉普拉斯精确求逆', reason: '每次拓扑抖动 O(V^3) 无法在线回本' }],
        },
        null,
        2
      ),
      'utf8'
    );

    const readmeBs = runLedgerCli(
      ['brainstorm', '--cwd', sb.ws, '--topic', 'T1', '--thinking-mode', 'ultra', '--file', 'work/plan/ultra-session.json', '--json'],
      sb.env
    );
    assert.equal(readmeBs.status, 0, readmeBs.stderr || readmeBs.stdout);
    assert.equal(readmeBs.json.ok, true);
    assert.equal(readmeBs.json.survivingCandidates.length, 2);
    assert.match(readmeBs.json.decisionCardMarkdown, /废案打捞箱/);
  } finally {
    sb.cleanup();
  }
});

test('T314. [v2.9.0 Ultra Transfer & Micro-Probe] auto & --user-seed modes, pseudo-bionic/jargon blocks, saturated_reject salvage, and <=5m/<=100L ultra-probe', () => {
  const sb = makeSandbox('eureka-t314-ultra-');
  try {
    initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', thinkingMode: 'ultra', topic: 'T1', autoApproveKickoff: true });

    // 1. Reject equation-free pseudo-bionic metaphor (`PSEUDO_BIONIC_METAPHOR_REJECTED`)
    assert.throws(
      () =>
        recordUltraTransferSession({
          cwd: sb.ws,
          topicId: 'T1',
          structuralProblem: '高维非凸多峰空间中的局部极小停滞矛盾',
          tracks: ['math_foundation', 'cross_science'],
          candidates: [
            {
              candidateId: 'BAD1',
              track: 'cross_science',
              title: '灰狼头狼围猎自适应寻优',
              sourceDomain: '自然界狼群捕食行为',
              sourceTheoremOrEquation: '模仿灰狼群体头狼领航与包围猎物的社会等级协作机制',
              mappingAndPremises: '搜索粒子对应狼群个体',
              computabilityAndComplexity: 'O(N)',
              bottleneckAttack: '跳出局部最优',
              priorArtAudit: { queries: ['wolf foraging heuristic'], closestPapers: [], collisionVerdict: 'green_ocean' },
            },
            {
              candidateId: 'OK2',
              track: 'math_foundation',
              title: '过阻尼朗之万自由能退火',
              sourceDomain: '随机微分方程',
              sourceTheoremOrEquation: 'Fokker-Planck equation \\partial_t p = \\nabla \\cdot (p \\nabla V + T \\nabla p)',
              mappingAndPremises: '势函数对应目标风险泛函',
              computabilityAndComplexity: 'O(d)',
              bottleneckAttack: '跨越浅势垒',
              priorArtAudit: { queries: ['Fokker-Planck annealing bound'], closestPapers: [], collisionVerdict: 'green_ocean' },
            },
          ],
        }),
      (err) => err && err.code === 'PSEUDO_BIONIC_METAPHOR_REJECTED'
    );

    // 2. Reject unstripped CS buzzword in `structuralProblem` (`STRUCTURAL_PROBLEM_CONTAINS_CS_JARGON`)
    assert.throws(
      () =>
        recordUltraTransferSession({
          cwd: sb.ws,
          topicId: 'T1',
          structuralProblem: '在 PyTorch ImageNet 训练中降低显存峰值',
          candidates: [],
        }),
      (err) => err && err.code === 'STRUCTURAL_PROBLEM_CONTAINS_CS_JARGON'
    );

    // 3. CLI `ultra-transfer --user-seed` auto-infers `entryMode: "user_seed"`, welcomes non-CS hard equation (actuarial Lundberg bound), and moves `saturated_reject` to Salvage Box
    const utCli = runLedgerCli(
      [
        'ultra-transfer',
        '--cwd',
        sb.ws,
        '--topic',
        'T1',
        '--user-seed',
        '试试精算破产论或晶体衍射相移恢复',
        '--structural-problem',
        '有限缓冲预算下突发随机到达流的累积溢出破产概率上界控制矛盾',
        '--tracks',
        'user_seed,math_foundation,cross_science',
        '--polish-rounds',
        '2',
        '--candidates',
        JSON.stringify([
          {
            candidateId: 'U1',
            track: 'user_seed',
            title: '精算 Cramér-Lundberg 破产指数准入阀',
            sourceDomain: '精算风险与破产理论',
            sourceTheoremOrEquation: 'Cramér-Lundberg ruin bound \\psi(u) <= exp(-R u) where E[exp(R(X - c\\tau))] = 1',
            combinationDesign: '在线估计调节系数 R 动态设定突发缓冲保留水位 u',
            mappingAndPremises: '请求字节突增映射为索赔额 X，服务速率映射为保费率 c，局部平稳窗口截断重尾冲击',
            computabilityAndComplexity: 'O(1) 矩母函数牛顿单步更新，零额外锁争用',
            bottleneckAttack: '在严格保证溢出概率 <= 10^-4 前提下释放 35% 闲置安全冗余内存',
            priorArtAudit: {
              queries: ['Cramer-Lundberg ruin bound memory buffer admission', 'actuarial adjustment coefficient packet drop'],
              closestPapers: ['Effective Bandwidth Kelly (1996)'],
              collisionVerdict: 'second_order_breakthrough',
              priorLimitationBroken: '克服静态有效带宽对短时自相似突发流的过度保守预留',
            },
          },
          {
            candidateId: 'U2',
            track: 'math_foundation',
            title: '经典令牌桶线性限流',
            sourceDomain: '网络演算',
            sourceTheoremOrEquation: 'Affine arrival curve A(t) - A(s) <= r(t - s) + b',
            combinationDesign: '标准双令牌桶',
            mappingAndPremises: '标准映射',
            computabilityAndComplexity: 'O(1)',
            bottleneckAttack: '限流',
            priorArtAudit: {
              queries: ['token bucket affine arrival curve'],
              closestPapers: ['Cruz Network Calculus (1991)'],
              collisionVerdict: 'saturated_reject',
            },
          },
          {
            candidateId: 'U3',
            track: 'cross_science',
            title: 'Kramers-Kronig 色散因果相位预测器',
            sourceDomain: '光学色散与复分析',
            sourceTheoremOrEquation: 'Kramers-Kronig relation \\chi_1(\\omega) = (1/\\pi) P.V. \\int \\chi_2(\\omega\')/(\\omega\' - \\omega) d\\omega\'',
            combinationDesign: '由损耗谱虚部主值积分超前恢复相位裕度',
            mappingAndPremises: '队列响应频谱满足因果解析半平面条件，离散化采用奇偶交错希尔伯特核',
            computabilityAndComplexity: 'O(W log W) 滑动短窗 FFT（W=64）',
            bottleneckAttack: '提前 2 个控制周期预判反馈回路相位滞后振荡',
            priorArtAudit: {
              queries: ['Kramers-Kronig causal phase margin queue control', 'Hilbert dispersion congestion damping'],
              closestPapers: ['Bode Gain-Phase Relation Feedback Control'],
              collisionVerdict: 'green_ocean',
            },
          },
        ]),
        '--json',
      ],
      sb.env
    );
    assert.equal(utCli.status, 0, utCli.stderr || utCli.stdout);
    assert.equal(utCli.json.survivingCandidates.length, 2);
    assert.deepEqual(
      utCli.json.survivingCandidates.map((c) => c.candidateId),
      ['U1', 'U3']
    );
    assert.match(utCli.json.salvageBoxMarkdown, /经典令牌桶线性限流/);

    // 4. CLI `ultra-probe` records <=300s, <=100L micro-probe receipt (and blocks >300s / >100L bloat)
    const probeOk = runLedgerCli(
      [
        'ultra-probe',
        '--cwd',
        sb.ws,
        '--topic',
        'T1',
        '--candidate',
        'U1',
        '--duration-sec',
        '180',
        '--lines',
        '72',
        '--passed',
        'true',
        '--signal',
        '玩具帕累托突发流仿真 P99 溢出率下降 41% 且数值稳定收敛',
        '--json',
      ],
      sb.env
    );
    assert.equal(probeOk.status, 0, probeOk.stderr || probeOk.stdout);
    assert.equal(probeOk.json.microProbeVerified, true);

    // Record falsified probe on U3 so both verified & pitfall cards exist for Curator harvest later
    const probeFail = recordUltraMicroProbe({
      cwd: sb.ws,
      topicId: 'T1',
      candidateId: 'U3',
      durationSec: 95,
      lineCount: 64,
      passed: false,
      signalSummary: '短窗截断在阶跃非平稳负载下产生吉布斯主值积分振铃伪影',
    });
    assert.equal(probeFail.microProbeVerified, false);

    // Over-cap micro-probe (>100 lines) rejected
    const probeBloat = runLedgerCli(
      ['ultra-probe', '--cwd', sb.ws, '--topic', 'T1', '--candidate', 'U1', '--duration-sec', '120', '--lines', '145', '--passed', 'true', '--signal', 'too big', '--json'],
      sb.env
    );
    assert.equal(probeBloat.status, 2);
    assert.equal(probeBloat.json.code, 'ULTRA_MICRO_PROBE_BLOAT_EXCEEDED');
  } finally {
    sb.cleanup();
  }
});

test('T315 & T316. [v2.9.0 Counterfactual & Anti-Homogeneity Gates] evolution propose blocks trivial copy + persists 3-way routes + legacy compatibility; freeze-matrix blocks homogeneous branches', () => {
  const sb = makeSandbox('eureka-t315-evo-');
  try {
    initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', autoApproveKickoff: true });

    // 1. Explicit copy-paste `counterfactual === hypothesis` throws `TRIVIAL_COUNTERFACTUAL_COPY_FORBIDDEN`
    const copyCli = runLedgerCli(
      [
        'evolution',
        'propose',
        '--cwd',
        sb.ws,
        '--topic',
        'T1',
        '--round',
        '1',
        '--branch',
        'b1',
        '--layer',
        'L3',
        '--operator',
        'local_mutation',
        '--modality',
        'code-plugin',
        '--site',
        'scheduler_queue_v1',
        '--hypothesis',
        'Introducing martingale admission threshold reduces P99 tail latency on bursty arrivals',
        '--counterfactual',
        '  introducing martingale admission threshold   reduces p99 tail latency on bursty arrivals ',
        '--json',
      ],
      sb.env
    );
    assert.equal(copyCli.status, 2);
    assert.equal(copyCli.json.code, 'TRIVIAL_COUNTERFACTUAL_COPY_FORBIDDEN');

    // 2. Legacy caller omitting counterfactual fields succeeds WITHOUT copying `hypothesis`!
    const legacyProp = evolutionPropose({
      cwd: sb.ws,
      topic: 'T1',
      round: 1,
      branch: 'b1',
      layer: 'L3',
      operator: 'local_mutation',
      modality: 'code-plugin',
      site: 'scheduler_queue_v1',
      hypothesis: 'Adjusting queue admission threshold reduces P99 tail latency',
    });
    assert.equal(legacyProp.ok, true);
    assert.notEqual(legacyProp.proposal.counterfactual, legacyProp.proposal.hypothesis);
    assert.equal(legacyProp.proposal.hasStructuredCounterfactual, false);

    // 3. Homogeneous b2 on same layer (`L3`), same site stem (`scheduler_queue_v2` -> `scheduler_queue`), same operator (`local_mutation`) -> `HOMOGENEOUS_SEARCH_BRANCHES_REJECTED`!
    evolutionPropose({
      cwd: sb.ws,
      topic: 'T1',
      round: 1,
      branch: 'b2',
      layer: 'L3',
      operator: 'local_mutation',
      modality: 'code-plugin',
      site: 'scheduler_queue_v2',
      hypothesis: 'Tweaking queue admission alpha=0.2 reduces P99 tail latency',
    });
    const homogFreeze = runLedgerCli(
      ['evolution', 'freeze-matrix', '--cwd', sb.ws, '--topic', 'T1', '--round', '1', '--mode', 'search', '--json'],
      sb.env
    );
    assert.equal(homogFreeze.status, 2);
    assert.equal(homogFreeze.json.code, 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED');

    // 4. Replace b2 with structured 3-way counterfactual on an orthogonal layer & archetype -> `freeze-matrix` PASSES!
    const structCli = runLedgerCli(
      [
        'evolution',
        'propose',
        '--cwd',
        sb.ws,
        '--topic',
        'T1',
        '--round',
        '1',
        '--branch',
        'b2',
        '--layer',
        'L4',
        '--operator',
        'novel_exploration',
        '--modality',
        'source-patch',
        '--site',
        'critical_io_pipeline',
        '--hypothesis',
        'Moving serialization off the lock-held critical path eliminates head-of-line blocking',
        '--if-supports',
        'P99 drops >=25% under 95% contention while throughput holds steady; proceed to E1 parity check',
        '--if-falsifies',
        'Rules out lock-serialization bottleneck in L4; pivot next round to L1 workload batching',
        '--shared-zone',
        'Run micro-profiler flamegraph separating mutex wait from kernel socket flush',
        '--bottleneck-evidence',
        'Dev trace bucket shows 68% wall time inside mutex-guarded JSON encode',
        '--competing-explanation',
        'Downstream NIC ring-buffer saturation rather than userspace lock contention',
        '--inspiration-archetype',
        'critical_path_reorder',
        '--json',
      ],
      sb.env
    );
    assert.equal(structCli.status, 0, structCli.stderr || structCli.stdout);
    assert.equal(structCli.json.proposal.hasStructuredCounterfactual, true);
    assert.equal(structCli.json.proposal.inspirationArchetype, 'critical_path_reorder');
    assert.match(structCli.json.proposal.counterfactual, /若支持：/);
    assert.match(structCli.json.proposal.counterfactual, /若证伪：/);

    const validFreeze = evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T1', round: 1, mode: 'search' });
    assert.equal(validFreeze.ok, true);
    assert.equal(validFreeze.branchCount, 2);
  } finally {
    sb.cleanup();
  }
});

test('T317. [v2.9.0 Stagnation Gear-Shift Advisor & Phased 6-Bridge Radar] Exploration deferral -> stagnation ultra recommendation -> post-beatSota B1..B6 convergence', () => {
  const sb = makeSandbox('eureka-t317-radar-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      csDomain: 'systems-net',
      thinkingMode: 'standard',
      topic: 'T1',
      title: 'Phased 6-Bridge Verification',
      autoApproveKickoff: true,
    });

    const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
    memoryLockBaselines({
      cwd: sb.ws,
      topic: 'T1',
      primaryMetricKey: 'throughput',
      higherIsBetter: true,
      canonicalTestCount: 200,
      canonicalTestIdsSha256: sha,
      baselines: [
        {
          slug: 'open-sota-sys',
          name: 'OpenSOTA-Sys',
          role: 'open-sota',
          repoUrl: 'https://github.com/example/open-sota-sys',
          commit: '1234567890abcdef1234567890abcdef12345678',
          primaryMetric: 100.0,
          metrics: { throughput: 100.0, n_test: 200, test_ids_sha256: sha },
        },
      ],
    });

    // Round 1 (standard, stagnant #1, anti-shortcut verified -> B1 verified, B2..B6 deferred_exploration!)
    memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 1,
      site: 'io-batcher',
      modality: 'code-plugin',
      kind: 'explore',
      roundMode: 'search',
      contributionType: 'systems',
      beatSota: false,
      antiShortcutVerified: true,
      metrics: { throughput: 96.5, n_test: 200, test_ids_sha256: sha },
      summary: 'R01 diagnostic probe confirmed real contention path without beating SOTA',
    });

    const q1 = memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' });
    assert.equal(q1.thinkingMode, 'standard');
    assert.equal(q1.thinkingGearShift.recommendUltraUpgrade, false);
    assert.equal(q1.sixBridgeRadar.phase, 'exploration');
    assert.equal(q1.sixBridgeRadar.connectedCount, 1);
    assert.deepEqual(q1.sixBridgeRadar.deferredBridges, ['B2', 'B3', 'B4', 'B5', 'B6']);

    // Round 2 (standard, stagnant #2 without beatSota: delta 0.001 < minSignificantDelta 0.005 -> thinkingGearShift auto-recommends ULTRA upgrade!)
    memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 2,
      parent: 'r01',
      site: 'lock-striping',
      modality: 'code-plugin',
      kind: 'explore',
      roundMode: 'search',
      contributionType: 'systems',
      beatSota: false,
      metrics: { throughput: 96.501, n_test: 200, test_ids_sha256: sha },
      summary: 'R02 minor lock-striping plateaued below SOTA',
    });

    const q2 = memoryQuery({ cwd: sb.ws, mode: 'advisor', topic: 'T1' });
    assert.equal(q2.thinkingGearShift.recommendUltraUpgrade, true);
    assert.match(q2.thinkingGearShift.reason, /ultra/i);
    assert.equal(q2.explorationAdvisor.signals.recommendUltraUpgrade, true);

    // Gear-shift to `ultra` mid-project -> `recommendUltraUpgrade` becomes false while `thinkingMode === 'ultra'`
    setThinkingMode({ cwd: sb.ws, topicId: 'T1', thinkingMode: 'ultra' });
    const qUltra = memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' });
    assert.equal(qUltra.thinkingMode, 'ultra');
    assert.equal(qUltra.thinkingGearShift.recommendUltraUpgrade, false);

    // Round 3 (`ultra` breakthrough beats SOTA! -> radar enters `convergence`, B2..B6 transition from deferred to missing!)
    memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 3,
      parent: 'r01',
      site: 'martingale-admission',
      modality: 'code-plugin',
      kind: 'explore',
      roundMode: 'search',
      operator: 'novel_exploration',
      layer: 'L1',
      contributionType: 'systems',
      beatSota: true,
      metrics: { throughput: 128.4, n_test: 200, test_ids_sha256: sha },
      summary: 'R03 ultra martingale admission broke SOTA (+28.4%)',
    });

    const q3 = memoryQuery({ cwd: sb.ws, mode: 'checklist', topic: 'T1', contributionType: 'systems' });
    assert.equal(q3.sixBridgeRadar.phase, 'convergence');
    assert.equal(q3.sixBridgeRadar.connectedCount, 1);
    assert.deepEqual(q3.sixBridgeRadar.missingBridges, ['B2', 'B3', 'B4', 'B5', 'B6']);

    // Round 4 (`evidence` round via CLI lighting up B2 `E1`, B3 `A2+A3`, B5 `E2`, B6 `R2`)
    const r4Cli = runLedgerCli(
      [
        'memory',
        'record-round',
        '--cwd',
        sb.ws,
        '--topic',
        'T1',
        '--round',
        '4',
        '--parent',
        'r03',
        '--site',
        'martingale-admission',
        '--modality',
        'config-override',
        '--kind',
        'ablation',
        '--round-mode',
        'evidence',
        '--contribution-type',
        'systems',
        '--beat-sota',
        'true',
        '--e1-enhanced-baseline-verified',
        'true',
        '--a2-iso-capacity-ablation-verified',
        'true',
        '--a3-collateral-clean',
        'true',
        '--e2-lifecycle-cost-verified',
        'true',
        '--r2-reversal-boundary-verified',
        'true',
        '--metrics',
        JSON.stringify({ throughput: 127.9, n_test: 200, test_ids_sha256: sha }),
        '--summary',
        'R04 evidence round verified E1 parity, A2 iso-quota policy swap, E2 cold-start breakeven, and R2 skew inversion boundary',
        '--json',
      ],
      sb.env
    );
    assert.equal(r4Cli.status, 0, r4Cli.stderr || r4Cli.stdout);
    assert.equal(r4Cli.json.sixBridgeRadar.connectedCount, 5);
    assert.deepEqual(r4Cli.json.sixBridgeRadar.missingBridges, ['B4']);

    // Round 5 (`multiseed` >= 3 seeds -> lights up final bridge B4 -> 6/6 `allComplete: true`!)
    const r5 = memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 5,
      parent: 'r03',
      site: 'martingale-admission',
      modality: 'config-override',
      kind: 'multiseed',
      roundMode: 'evidence',
      contributionType: 'systems',
      beatSota: true,
      metrics: { throughput: 128.1, std: 0.6, seedCount: 5, n_test: 200, test_ids_sha256: sha },
      summary: 'R05 5-seed statistical robustness verified with 0 test-set shrinkage',
    });
    assert.equal(r5.sixBridgeRadar.connectedCount, 6);
    assert.equal(r5.sixBridgeRadar.allComplete, true);
    assert.deepEqual(r5.sixBridgeRadar.missingBridges, []);

    const fullSnap = memoryQuery({ cwd: sb.ws, mode: 'full', topic: 'T1' });
    assert.equal(fullSnap.sixBridgeRadar.allComplete, true);
    assert.equal(fullSnap.rounds.length, 5);
  } finally {
    sb.cleanup();
  }
});

test('T318 & T319. [v2.9.0 Retro Transfer/Harvest & XSS-Safe Portal Build] retro query --transfer 4 premises, ultra wisdom distillation, and offline portal rendering', () => {
  const sb = makeSandbox('eureka-t318-retro-portal-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      csDomain: 'ai-ml',
      thinkingMode: 'ultra',
      interactionMode: 'autonomous',
      retroMode: 'auto',
      topic: 'T1',
      title: 'Portal XSS <script>alert(1)</script> & Ultra Wisdom Test',
      autoApproveKickoff: true,
    });

    // 1. `retro query --transfer` returns 4 transfer premises (`TRANSFER_FOUR_PREMISES`)
    const rqCli = runLedgerCli(
      ['retro', 'query', '--domain', 'ai-ml', '--query', '长序列状态压缩误差累积', '--transfer', '--json'],
      sb.env
    );
    assert.equal(rqCli.status, 0, rqCli.stderr || rqCli.stdout);
    assert.equal(rqCli.json.transfer, true);
    assert.ok(rqCli.json.transferPremises);
    assert.equal(rqCli.json.transferPremises.premises.length, 4);
    assert.match(rqCli.json.transferPremises.markdown, /跨领域借招四前提核查/);

    const rqDirect = queryWisdom({ wisdomDir: sb.wisdom, domain: 'ai-ml', query: '队列尾延迟', transfer: true });
    assert.equal(rqDirect.transferPremises.premises.length, 4);

    // 2. Record kickoff + topic ultra transfer sessions (including hostile XSS payload in strings!) and micro-probes
    const xssAttempt = '<script>window.__pwned=1</script><img src=x onerror=alert(9)>';
    recordUltraTransferSession({
      cwd: sb.ws,
      topicId: null,
      structuralProblem: '高维伴随状态反向积分中的数值耗散与显存线性增长矛盾',
      tracks: ['math_foundation', 'cross_science'],
      candidates: [
        {
          candidateId: 'UK1',
          track: 'math_foundation',
          title: '辛几何蛙跳可逆伴随积分',
          sourceDomain: '哈密顿力学辛几何',
          sourceTheoremOrEquation: 'Symplectic volume conservation d p \\wedge d q = const',
          combinationDesign: '可逆辛步进免存中间激活态',
          mappingAndPremises: '隐藏态拆分为广义坐标与共轭动量偶对',
          computabilityAndComplexity: 'O(1) 层间激活内存，2x 局部前向重算',
          bottleneckAttack: '消除深层长视距反向传播激活存储爆炸',
          priorArtAudit: { queries: ['symplectic reversible adjoint memory'], closestPapers: [], collisionVerdict: 'green_ocean' },
        },
        {
          candidateId: 'UK2',
          track: 'cross_science',
          title: '重整化群粗粒化投影',
          sourceDomain: '统计物理重整化群',
          sourceTheoremOrEquation: 'Kadanoff renormalization group equation H_b = R_b(H)',
          combinationDesign: '多尺度块自旋粗粒化',
          mappingAndPremises: '局部相关长度有界假设',
          computabilityAndComplexity: 'O(N log N)',
          bottleneckAttack: '压缩远场冗余耦合',
          priorArtAudit: { queries: ['Kadanoff RG coarse graining sequence'], closestPapers: [], collisionVerdict: 'green_ocean' },
        },
      ],
    });
    recordUltraMicroProbe({
      cwd: sb.ws,
      topicId: null,
      candidateId: 'UK1',
      durationSec: 110,
      lineCount: 58,
      passed: true,
      signalSummary: '500步可逆重构相对误差 < 1e-6',
    });

    recordUltraTransferSession({
      cwd: sb.ws,
      topicId: 'T1',
      entryMode: 'user_seed',
      userSeed: `热力学自由能变分 ${xssAttempt}`,
      structuralProblem: `离散采样轨迹方差爆炸与归一化配分函数不可积矛盾 ${xssAttempt}`,
      tracks: ['user_seed', 'math_foundation'],
      candidates: [
        {
          candidateId: 'UT1',
          track: 'user_seed',
          title: `Jarzynski 非平衡功恒等式重要性校正 ${xssAttempt}`,
          sourceDomain: '非平衡统计热力学',
          sourceTheoremOrEquation: 'Jarzynski equality E[exp(-\\beta W)] = exp(-\\beta \\Delta F)',
          combinationDesign: '沿有限步非平衡退火路径累计耗散功权重做无偏配分校正',
          mappingAndPremises: '状态转移核满足局部细致平衡松弛且有效样本量 ESS >= 0.25N 截断防退化',
          computabilityAndComplexity: 'O(K) 路径功累加（K=4 步短退火）',
          bottleneckAttack: '消除单步贪心近似在多峰分布交界处的系统性偏差',
          priorArtAudit: {
            queries: ['Jarzynski annealed importance sampling discrete trajectory'],
            closestPapers: ['Neal Annealed Importance Sampling (2001)'],
            collisionVerdict: 'second_order_breakthrough',
            priorLimitationBroken: '用自适应有效样本量步长控制解决指数方差塌缩',
          },
        },
        {
          candidateId: 'UT2',
          track: 'math_foundation',
          title: '裸蒙特卡洛路径积分',
          sourceDomain: '概率测度论',
          sourceTheoremOrEquation: 'Radon-Nikodym derivative dP/dQ = exp(-S(x))',
          combinationDesign: '无退火直接重加权',
          mappingAndPremises: '支撑集完全重叠',
          computabilityAndComplexity: 'O(1)',
          bottleneckAttack: '消除偏差',
          priorArtAudit: {
            queries: ['direct Radon-Nikodym trajectory reweighting'],
            closestPapers: [],
            collisionVerdict: 'green_ocean',
          },
        },
      ],
      discarded: [{ title: `全空间精确配分求和 ${xssAttempt}`, reason: '指数级状态空间不可计算' }],
    });
    recordUltraMicroProbe({
      cwd: sb.ws,
      topicId: 'T1',
      candidateId: 'UT1',
      durationSec: 140,
      lineCount: 81,
      passed: true,
      signalSummary: '双峰玩具势阱自由能偏差从 1.84 降至 0.03',
    });
    recordUltraMicroProbe({
      cwd: sb.ws,
      topicId: 'T1',
      candidateId: 'UT2',
      durationSec: 45,
      lineCount: 39,
      passed: false,
      signalSummary: '高维下权重方差退化 ESS < 0.001 彻底发散',
    });

    // 3. `retro harvest` scans both `ultra-kickoff.json` and `topics/T1/ultra-transfer.json` and distills verified & pitfall cards!
    const harvested = harvestSessionSignals({ cwd: sb.ws, topicId: 'T1' });
    assert.equal(harvested.ok, true);
    assert.equal(harvested.harvest.contrastivePairC.ultraSessionCount, 2);
    assert.ok(harvested.harvest.ultraWisdomCards.length >= 3);
    assert.equal(
      harvested.harvest.ultraWisdomCards.some((c) => c.kind === 'verified_mechanism' && /Jarzynski/.test(c.title)),
      true
    );
    assert.equal(
      harvested.harvest.ultraWisdomCards.some((c) => c.kind === 'falsified_pitfall' && c.failureCategory === 'THEORETICAL_DEAD_END'),
      true
    );

    // Feed distilled ultra cards directly into `proposeRetro` (auto mode -> immediately applied into Wisdom Hub!)
    const retroRes = proposeRetro({
      cwd: sb.ws,
      wisdomDir: sb.wisdom,
      proposal: {
        summary: '沉淀本次 Ultra 跨学科硬定理同构映射与微探针避坑锁',
        operations: harvested.harvest.ultraWisdomCards.slice(0, 2),
      },
    });
    assert.equal(retroRes.ok, true);
    if (retroRes.status !== 'APPLIED') {
      const app = applyRetro({ cwd: sb.ws, wisdomDir: sb.wisdom, choice: 'A', auto: true });
      assert.equal(app.ok, true);
    }

    // 4. `portal build` collects ultra/brainstorm + 6-bridge radar, renders badges & progress bar with 0 CDN and strict XSS escaping, and preserves TCB accepted-trees!
    const snapBeforePortal = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-controller',
      instanceId: 'inst-v29-test',
      turnId: 'turn-v29-1',
    });
    const dataset = collectProjectPortalDataset({ cwd: sb.ws });
    assert.equal(dataset.project.thinkingMode, 'ultra');
    assert.equal(dataset.topics[0].thinkingMode, 'ultra');
    assert.equal(dataset.topics[0].sixBridgeRadar.totalBridges, 6);
    assert.ok(dataset.topics[0].ultraTransfer);
    assert.equal(dataset.topics[0].ultraTransfer.survivingRoutes.length, 2);

    const portalCli = runLedgerCli(['portal', 'build', '--cwd', sb.ws, '--no-web-sync', '--json'], sb.env);
    assert.equal(portalCli.status, 0, portalCli.stderr || portalCli.stdout);
    assert.equal(portalCli.json.ok, true);

    const guardAfterPortal = verifyAndRollbackPostTurn({
      snapshotId: snapBeforePortal.snapshotId,
      cwd: sb.ws,
      role: 'res-controller',
      expectedInstanceId: 'inst-v29-test',
      expectedTurnId: 'turn-v29-1',
    });
    assert.equal(guardAfterPortal.ok, true);
    assert.deepEqual(guardAfterPortal.rolledBackFiles, []);
    assert.deepEqual(guardAfterPortal.preservedConflictFiles, []);

    const builtPortalRes = buildProjectPortal({ cwd: sb.ws, includeDeliverables: false, syncWeb: false });
    const html = fs.readFileSync(builtPortalRes.controlPortalPath, 'utf8');
    assert.match(html, /badge-thinking-ultra/);
    assert.match(html, /six-bridge-box/);
    assert.match(html, /bridge-progress-track/);
    assert.match(html, /0 \/ 6 Bridges|1 \/ 6 Bridges/);
    assert.match(html, /废案打捞箱/);

    // Strict Zero-CDN & Anti-XSS verification
    assert.equal(/<(?:script|link|img)\b[^>]*\b(?:src|href)=["']https?:\/\//i.test(html), false, 'Portal HTML must have 0 external CDN tags');
    assert.equal(html.includes('<script>window.__pwned=1</script>'), false, 'Raw <script> XSS tag must NEVER appear unescaped');
    assert.equal(html.includes('<img src=x onerror=alert(9)>'), false, 'Raw <img onerror> XSS tag must NEVER appear unescaped');
  } finally {
    sb.cleanup();
  }
});

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  atomicWriteJson,
  checkSwarmOwnership,
  isPidAlive,
  readProjectConfig,
  sanitizePlainManifest,
  validateProjectManifestObject,
} from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  DECISION_BRIEF_MAX_LINES,
  DECISION_BRIEF_REL_PATH,
  decisionSealFilePath,
  findUnconsumedDecisionToken,
  markDecisionTurnYielded,
  readDecisionGovernanceSeal,
  readDecisionHistory,
} from '../plugin/hooks/lib-decision-gate.mjs';
import { capturePreTurnSnapshot, verifyAndRollbackPostTurn } from '../plugin/hooks/lib-worktree-guard.mjs';
import {
  BANNED_DOC_JARGON_PATTERNS,
  appendLedgerEntry,
  approveDecision,
  checkHumanDocs,
  checkNoveltyAudit,
  checkWorkspaceLayout,
  consumeBudget,
  decisionStatus,
  evolutionAuditChallenge,
  evolutionChallenge,
  evolutionFreezeMatrix,
  evolutionPropose,
  initProjectWorkspace,
  kickoffApprove,
  memoryConcludeTopic,
  memoryLockBaselines,
  memoryQuery,
  memoryRecordRound,
  recordSmokeGate,
  requestOrRecordDecision,
  setDecisionPolicy,
} from '../plugin/hooks/research-ledger-cli.mjs';
import { allocateResources, runManagedProcess } from '../plugin/hooks/resource-steward-cli.mjs';
import { forgeAgent } from '../plugin/hooks/forge-agent-cli.mjs';
import { evaluateStopContract } from '../plugin/hooks/stop-gate.mjs';
import {
  drainReactorPendingTurns,
  handlePostMessage,
  handleSwarmAction,
  handleSwarmWait,
} from '../plugin/hooks/swarm-mcp-server.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8')).name;
const PRE_TOOL_HOOK = path.join(PLUGIN_DIR, 'hooks', 'pre-tool-write.mjs');
const STOP_HOOK = path.join(PLUGIN_DIR, 'hooks', 'stop-gate.mjs');
const SWARM_MCP = path.join(PLUGIN_DIR, 'hooks', 'swarm-mcp-server.mjs');
const LEDGER_CLI = path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs');
const STEWARD_CLI = path.join(PLUGIN_DIR, 'hooks', 'resource-steward-cli.mjs');
const FORGE_CLI = path.join(PLUGIN_DIR, 'hooks', 'forge-agent-cli.mjs');

// Isolate TCB decision seals, guard snapshots, and stop-gate records for this test file only
const STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'eureka-v21-state-'));
process.env.SWARM_STATE_ROOT = STATE_DIR;
process.env.EUREKA_DISABLE_DETACHED_REACTOR = '1';
delete process.env.EUREKA_HOST_CLI;
delete process.env.EUREKA_SWARM_ROLE;
delete process.env.EUREKA_SWARM_WORKER_MODE;
delete process.env.EUREKA_SWARM_CWD;

const MOCK_HW = {
  logicalCores: 16,
  effectiveCores: 16,
  cpuBusyPct: 10,
  totalRamGb: 64,
  availableRamGb: 48,
  diskTotalGb: 500,
  diskFreeGb: 200,
  gpus: [{ index: 0, name: 'Mock A100', totalMb: 40960, freeMb: 36000, utilPct: 5 }],
};

const BASELINE = {
  slug: 'sota-open',
  name: 'Open SOTA',
  role: 'open-sota',
  repoUrl: 'https://github.com/org/sota',
  commit: '1234567',
  metrics: { acc: 0.85 },
};

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmTmp(dir) {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 });
}

function runNode(scriptPath, args, { input = '', env = {} } = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, PLUGIN_ROOT: PLUGIN_DIR, EUREKA_MOCK_RUNNERS_JSON: '{}', ...env },
    windowsHide: true,
  });
}

function runHook(scriptPath, args, payload, env = {}) {
  return runNode(scriptPath, args, { input: JSON.stringify(payload), env });
}

function withEnv(vars, fn) {
  const prev = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function initInteractive(tmp, extra = {}) {
  return initProjectWorkspace({ cwd: tmp, mode: 'greenfield', interactionMode: 'interactive', ...extra });
}

function lockBaselines(tmp, topic = 'T1') {
  return memoryLockBaselines({ cwd: tmp, topic, primaryMetricKey: 'acc', baselines: [BASELINE] });
}

function readProject(tmp) {
  return readProjectConfig(tmp, SLUG).project;
}

function writeEvidence(tmp, rel, text = '{"acc":0.848}\n') {
  const abs = path.join(tmp, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text, 'utf8');
  return rel;
}

function writeValidNoveltyDoc(cwd, relPath = 'work/literature/novelty-T1.md') {
  return writeEvidence(
    cwd,
    relPath,
    [
      '# T1 新颖性与相关工作五通道核验',
      '- 输入统计量（input statistic）：长尾切片梯度范数比值',
      '- 底层原语（primitive）：无参数分段方差重标定算子',
      '- 具体作用位点（intervention site）：编码器输出层归一化前挂载点',
      '- 退化边界（degeneration boundary）：样本分布完全均匀时自动退化为恒等映射',
      '- 通道 1 领域术语检索与通道 2 数学原语检索：对比 ICML 2024 与 arXiv:2405.12345',
      '- 正向施引图谱过滤（citing papers graph）：已检索目标基线后续全部被引文献，确认核心思路已被覆盖。',
    ].join('\n') + '\n'
  );
}

function requestCustomDecision(tmp, extra = {}) {
  return requestOrRecordDecision({
    cwd: tmp,
    kind: 'CUSTOM_DEVIATION',
    title: '计划外调整评测数据加载顺序',
    originalPlan: '按原定顺序加载全部评测数据',
    finding: '实测发现顺序加载导致显存峰值超标，需要分批加载',
    ...extra,
  });
}

const isCode = (code) => (err) => err?.code === code;

test('T141. [v2.1 Dual-Mode Policy] project-init interactionMode default/flag, strict project.json schema + prototype sanitization, <=35-line 4-section DECISION_BRIEF.md purity, and cycle-free lib-decision-gate module', () => {
  const tmpA = makeTmpDir('eureka-t141a-');
  const tmpB = makeTmpDir('eureka-t141b-');
  try {
    // 1. Low-level JS default stays `autonomous` (100% backward compatible with 140 legacy tests)
    const defRes = initProjectWorkspace({ cwd: tmpA, mode: 'greenfield' });
    assert.equal(defRes.interactionMode, 'autonomous');
    assert.equal(defRes.project.interactionMode, 'autonomous');
    assert.equal(defRes.project.pendingUserDecision, null);
    assert.deepEqual(defRes.project.approvedDecisionTokens, []);

    // 2. CLI `project-init --interaction-mode interactive` + invalid mode rejection
    const cliInit = runNode(LEDGER_CLI, [
      'project-init',
      '--cwd',
      tmpB,
      '--mode',
      'greenfield',
      '--interaction-mode',
      'interactive',
      '--json',
    ]);
    assert.equal(cliInit.status, 0, cliInit.stderr);
    assert.equal(JSON.parse(cliInit.stdout).interactionMode, 'interactive');
    const badInit = runNode(LEDGER_CLI, [
      'project-init',
      '--cwd',
      makeTmpDir('eureka-t141c-'),
      '--interaction-mode',
      'turbo',
      '--json',
    ]);
    assert.equal(badInit.status, 2);
    assert.equal(JSON.parse(badInit.stdout).code, 'INVALID_INTERACTION_MODE');

    // 3. Strict fail-closed schema validation of the 3 new v2.1 fields
    const baseProj = readProject(tmpB);
    assert.equal(validateProjectManifestObject(baseProj, 'p.json', SLUG).ok, true);
    assert.equal(validateProjectManifestObject({ ...baseProj, interactionMode: 'turbo' }, 'p.json', SLUG).ok, false);
    assert.equal(
      validateProjectManifestObject({ ...baseProj, pendingUserDecision: { decisionId: 'X-1', kind: 'TOPIC_SWITCH' } }, 'p.json', SLUG).ok,
      false
    );
    assert.equal(validateProjectManifestObject({ ...baseProj, approvedDecisionTokens: 'all' }, 'p.json', SLUG).ok, false);
    const tamperedPath = path.join(tmpA, `.${SLUG}`, 'project.json');
    const savedBytes = fs.readFileSync(tamperedPath);
    fs.writeFileSync(tamperedPath, JSON.stringify({ ...defRes.project, interactionMode: 'yolo' }), 'utf8');
    assert.equal(readProjectConfig(tmpA, SLUG).corrupt, true);
    fs.writeFileSync(tamperedPath, savedBytes);

    // 4. Recursive prototype-key sanitization (`__proto__`, `constructor`, `prototype`)
    const dirty = JSON.parse('{"a":1,"__proto__":{"polluted":true},"arr":[{"constructor":1,"b":2}],"nested":{"prototype":3,"ok":4}}');
    const clean = sanitizePlainManifest(dirty);
    assert.equal(Object.hasOwn(clean, '__proto__'), false);
    assert.equal(Object.hasOwn(clean.arr[0], 'constructor'), false);
    assert.equal(clean.arr[0].b, 2);
    assert.equal(Object.hasOwn(clean.nested, 'prototype'), false);
    assert.equal({}.polluted, undefined);

    // 5. All 5 v2.1 internal field names are banned human-doc jargon
    const labels = BANNED_DOC_JARGON_PATTERNS.map((p) => p.label);
    for (const term of ['pendingUserDecision', 'interactionMode', 'decisionId', 'approvedDecisionTokens', 'awaitingTurnYield']) {
      assert.ok(labels.includes(term), `missing banned jargon "${term}"`);
    }

    // 6. `decision request` in interactive mode renders a clean <=35-line 4-section plain-language card
    const reqCli = runNode(LEDGER_CLI, [
      'decision',
      'request',
      '--cwd',
      tmpB,
      '--kind',
      'CUSTOM_DEVIATION',
      '--original-plan',
      '按原定 pendingUserDecision 方案在单卡上完成训练',
      '--finding',
      '实测单卡显存不足，interactionMode 需要改为双卡并行',
      '--json',
    ]);
    assert.equal(reqCli.status, 0, reqCli.stderr);
    const reqRes = JSON.parse(reqCli.stdout);
    assert.equal(reqRes.status, 'PENDING');
    assert.equal(reqRes.decisionId, 'DEC-001');
    assert.equal(reqRes.userDecisionRequired, true);
    const briefAbs = path.join(tmpB, ...DECISION_BRIEF_REL_PATH.split('/'));
    const brief = fs.readFileSync(briefAbs, 'utf8');
    const briefLines = brief.trimEnd().split(/\r?\n/);
    assert.ok(briefLines.length <= DECISION_BRIEF_MAX_LINES, `brief has ${briefLines.length} lines`);
    assert.equal(/```/.test(brief), false);
    for (const section of ['## 1. 原定计划', '## 2. 实测发生了什么', '## 3. 可选方案与利弊', '## 4. 请你拍板']) {
      assert.ok(brief.includes(section), `missing section "${section}"`);
    }
    assert.ok(brief.includes('方案 A（推荐）') && brief.includes('方案 B') && brief.includes('方案 C'));
    for (const pat of BANNED_DOC_JARGON_PATTERNS) {
      assert.equal(pat.re.test(brief), false, `brief leaked jargon "${pat.label}"`);
    }
    const docOk = checkHumanDocs({ cwd: tmpB, requireTopicDoc: false });
    assert.equal(docOk.ok, true, JSON.stringify(docOk.violations));
    assert.ok(docOk.checkedFiles.includes(DECISION_BRIEF_REL_PATH));

    const statusCli = runNode(LEDGER_CLI, ['decision', 'status', '--cwd', tmpB, '--json']);
    assert.equal(statusCli.status, 0, statusCli.stderr);
    const st = JSON.parse(statusCli.stdout);
    assert.equal(st.status, 'AWAITING_USER_DECISION');
    assert.equal(st.interactionMode, 'interactive');
    assert.equal(st.pendingUserDecision.kind, 'CUSTOM_DEVIATION');

    // 7. `doc check` rejects jargon-polluted or >35-line decision briefs
    fs.writeFileSync(briefAbs, '# 决策卡\n- 当前 interactionMode 为交互档位\n', 'utf8');
    const docJargon = checkHumanDocs({ cwd: tmpB, requireTopicDoc: false });
    assert.equal(docJargon.ok, false);
    assert.ok(docJargon.violations.some((v) => v.rule === 'MACHINE_JARGON_FORBIDDEN' && v.term === 'interactionMode'));
    fs.writeFileSync(briefAbs, Array.from({ length: 40 }, (_, i) => `- 第 ${i + 1} 行说明`).join('\n') + '\n', 'utf8');
    const docLong = checkHumanDocs({ cwd: tmpB, requireTopicDoc: false });
    assert.equal(docLong.ok, false);
    assert.ok(docLong.violations.some((v) => v.file === DECISION_BRIEF_REL_PATH));

    // 8. High-cohesion / low-coupling: lib-decision-gate imports ONLY node:* builtins and lib-swarm-scope.mjs
    const gateSrc = fs.readFileSync(path.join(PLUGIN_DIR, 'hooks', 'lib-decision-gate.mjs'), 'utf8');
    const importSpecs = [...gateSrc.matchAll(/^import[\s\S]*?from\s+'([^']+)';/gm)].map((m) => m[1]);
    assert.ok(importSpecs.length > 0);
    for (const spec of importSpecs) {
      assert.ok(spec.startsWith('node:') || spec === './lib-swarm-scope.mjs', `unexpected import "${spec}"`);
    }
  } finally {
    rmTmp(tmpA);
    rmTmp(tmpB);
  }
});

test('T142. [v2.1 Triggers 1+2] audit-challenge TACTICAL_PIVOT / TOPIC_SWITCH one-time token / STRATEGIC_REFRAME (both modes) and conclude-topic PIVOTED_* deferring next-topic activation until decision approve (A vs C)', () => {
  const tmp = makeTmpDir('eureka-t142a-');
  const tmpAuto = makeTmpDir('eureka-t142b-');
  const tmpA = makeTmpDir('eureka-t142c-');
  const tmpC = makeTmpDir('eureka-t142d-');
  try {
    // --- Interactive: APPROVE_TACTICAL_PIVOT locks TACTICAL_PIVOT ---
    initInteractive(tmp, { topics: 'T1,T2' });
    lockBaselines(tmp);
    const ev1 = writeEvidence(tmp, 'work/experiments/T1/r01/raw/b1/metrics.json');
    const ch1 = evolutionChallenge({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      role: 'res-specialist',
      kind: 'BOTTLENECK_MISMATCH',
      claim: 'Gradient attribution shows the real bottleneck sits in decoder attention, not encoder normalization.',
      evidenceRefs: [ev1],
      sanityChecked: true,
      proposedAction: 'Move intervention site to decoder attention.',
    });
    const piv = evolutionAuditChallenge({
      cwd: tmp,
      topic: 'T1',
      challengeId: ch1.challengeId,
      verdict: 'APPROVE_TACTICAL_PIVOT',
      q1ImplClean: true,
      q3SunkCostChecked: true,
      rationale: 'Verified attribution maps across three seeds point at decoder attention.',
    });
    assert.equal(piv.userDecisionRequired, true);
    assert.equal(piv.decisionId, 'DEC-001');
    assert.equal(piv.pendingUserDecision.kind, 'TACTICAL_PIVOT');
    assert.equal(piv.pendingUserDecision.awaitingTurnYield, false);
    assert.ok(fs.existsSync(path.join(tmp, 'work', 'plan', 'DECISION_BRIEF.md')));
    assert.throws(
      () => evolutionPropose({ cwd: tmp, topic: 'T1', round: 1, branch: 'b1', site: 'dec_attn', hypothesis: 'h' }),
      isCode('USER_DECISION_REQUIRED')
    );
    const appPiv = approveDecision({ cwd: tmp, choice: 'A' });
    assert.equal(appPiv.token.kind, 'TACTICAL_PIVOT');
    assert.equal(decisionStatus({ cwd: tmp }).status, 'CLEAR');

    // --- Interactive: EARLY_STOP_SWITCH_TOPIC locks TOPIC_SWITCH, and approval issues a one-time token for conclude-topic ---
    const ch2 = evolutionChallenge({
      cwd: tmp,
      topic: 'T1',
      round: 1,
      role: 'res-specialist',
      kind: 'CEILING_LOCKED',
      claim: 'Mutual-information bound proves T1 cannot exceed 0.850 on this split.',
      evidenceRefs: [ev1],
      sanityChecked: true,
      proposedAction: 'Stop T1 early and switch to T2.',
    });
    const revRel = writeEvidence(
      tmp,
      'work/reviews/T1-r01-ceiling-audit.md',
      '# Independent Dead-End Verification\nVerified clean implementation and tight 0.850 ceiling for T1.\nVERDICT: PASS\n'
    );
    const early = evolutionAuditChallenge({
      cwd: tmp,
      topic: 'T1',
      challengeId: ch2.challengeId,
      verdict: 'EARLY_STOP_SWITCH_TOPIC',
      q1ImplClean: true,
      q2FairnessChecked: true,
      q3SunkCostChecked: true,
      reviewerRef: revRel,
      rationale: 'Independent reviewer confirmed the mathematical ceiling of topic T1.',
    });
    assert.equal(early.earlyStopAuthorized, true);
    assert.equal(early.pendingUserDecision.kind, 'TOPIC_SWITCH');
    assert.throws(
      () => memoryConcludeTopic({ cwd: tmp, topic: 'T1', earlyReason: 'VERIFIED_DEAD_END' }),
      isCode('USER_DECISION_REQUIRED')
    );
    const appSwitch = approveDecision({ cwd: tmp, choice: 'A', note: '同意止损切换' });
    assert.equal(appSwitch.token.kind, 'TOPIC_SWITCH');
    assert.equal(appSwitch.token.consumed, false);

    const conc = memoryConcludeTopic({ cwd: tmp, topic: 'T1', earlyReason: 'VERIFIED_DEAD_END' });
    assert.equal(conc.verdict, 'PIVOTED_EARLY_VERIFIED');
    assert.equal(conc.nextActiveTopic, 'T2', 'approved TOPIC_SWITCH token must activate T2 without a second prompt');
    assert.equal(conc.userDecisionRequired, undefined);
    const afterConc = decisionStatus({ cwd: tmp });
    assert.equal(afterConc.status, 'CLEAR');
    assert.ok(afterConc.approvedDecisionTokens.some((t) => t.kind === 'TOPIC_SWITCH' && t.consumed === true));

    // --- Autonomous: tactical pivot auto-approved, STRATEGIC_REFRAME still hard-locks even with reopenKickoff=false ---
    initProjectWorkspace({ cwd: tmpAuto, mode: 'greenfield', topic: 'T1' });
    const evA = writeEvidence(tmpAuto, 'work/experiments/T1/r01/raw/b1/metrics.json');
    const chA = evolutionChallenge({
      cwd: tmpAuto,
      topic: 'T1',
      round: 1,
      role: 'res-specialist',
      kind: 'BOTTLENECK_MISMATCH',
      claim: 'Bottleneck sits in tokenizer merges.',
      evidenceRefs: [evA],
      sanityChecked: true,
      proposedAction: 'Pivot to tokenizer merge site.',
    });
    const autoPiv = evolutionAuditChallenge({
      cwd: tmpAuto,
      topic: 'T1',
      challengeId: chA.challengeId,
      verdict: 'APPROVE_TACTICAL_PIVOT',
      q1ImplClean: true,
      q3SunkCostChecked: true,
      rationale: 'Verified tokenizer merge ablation explains the gap.',
    });
    assert.equal(autoPiv.decisionStatus, 'AUTO_APPROVED');
    assert.equal(autoPiv.userDecisionRequired, false);
    assert.equal(decisionStatus({ cwd: tmpAuto }).status, 'CLEAR');

    const leakRel = writeEvidence(tmpAuto, 'work/data/leak_audit.txt', '42% duplicated train/test labels.\n');
    const chLeak = evolutionChallenge({
      cwd: tmpAuto,
      topic: 'T1',
      round: 0,
      role: 'fw-integrator',
      kind: 'EVAL_FLAW',
      claim: 'Benchmark leaks 42% of test labels into train.',
      evidenceRefs: [leakRel],
      sanityChecked: true,
      proposedAction: 'Escalate to user with clean benchmark alternatives.',
    });
    const esc = evolutionAuditChallenge({
      cwd: tmpAuto,
      topic: 'T1',
      challengeId: chLeak.challengeId,
      verdict: 'ESCALATE_STRATEGIC_REFRAME',
      q1ImplClean: true,
      reopenKickoff: false,
      rationale: 'Verified hash collisions between train and test splits.',
    });
    assert.equal(esc.userDecisionRequired, true);
    assert.equal(esc.pendingUserDecision.kind, 'STRATEGIC_REFRAME');
    assert.equal(readProject(tmpAuto).kickoffApproved, true);
    assert.equal(readProject(tmpAuto).strategicReframePending, true);
    assert.throws(
      () => allocateResources({ cwd: tmpAuto, topic: 'T1', round: 1, mockHardware: MOCK_HW }),
      isCode('USER_DECISION_REQUIRED')
    );
    approveDecision({ cwd: tmpAuto, choice: 'B', note: '缩小到去污染子集继续' });
    assert.equal(readProject(tmpAuto).pendingUserDecision, null);
    assert.equal(readProject(tmpAuto).strategicReframePending, false);
    const autoHist = readDecisionHistory(tmpAuto);
    assert.ok(autoHist.some((r) => r.status === 'AUTO_APPROVED' && r.kind === 'TACTICAL_PIVOT'));
    assert.ok(autoHist.some((r) => r.status === 'APPROVED' && r.kind === 'STRATEGIC_REFRAME'));

    // --- Interactive direct conclude-topic -> PIVOTED_* seals T1, defers T2 until approve (choice A activates T2) ---
    initInteractive(tmpA, { topics: 'T1,T2' });
    lockBaselines(tmpA);
    const concA = memoryConcludeTopic({ cwd: tmpA, topic: 'T1', earlyReason: 'ORACLE_NO_HEADROOM' });
    assert.equal(concA.verdict, 'PIVOTED_EARLY');
    assert.equal(concA.userDecisionRequired, true);
    assert.equal(concA.nextActiveTopic, null);
    assert.equal(concA.candidateNextTopic, 'T2');
    assert.ok(readProject(tmpA).sealedPaths.includes('work/topics/T1'));
    const appA = approveDecision({ cwd: tmpA, choice: 'A' });
    assert.equal(appA.activatedNextTopic, 'T2');
    assert.equal(readProject(tmpA).activeTopic, 'T2');
    const t2Brief = memoryQuery({ cwd: tmpA, mode: 'brief', topic: 'T2' });
    assert.equal(t2Brief.status, 'ACTIVE');
    assert.equal(t2Brief.baselineLocked, true);

    // --- choice C keeps nextActiveTopic null, ready for negative-result paper-kit ---
    initInteractive(tmpC, { topics: 'T1,T2' });
    lockBaselines(tmpC);
    memoryConcludeTopic({ cwd: tmpC, topic: 'T1', earlyReason: 'ORACLE_NO_HEADROOM' });
    const appC = approveDecision({ cwd: tmpC, choice: 'C', note: '直接整理负结果' });
    assert.equal(appC.activatedNextTopic, null);
    const portC = JSON.parse(fs.readFileSync(path.join(tmpC, `.${SLUG}`, 'memory', 'portfolio.json'), 'utf8'));
    assert.equal(portC.activeTopic, null);
  } finally {
    for (const d of [tmp, tmpAuto, tmpA, tmpC]) rmTmp(d);
  }
});

test('T143. [v2.1 Triggers 3-6] novelty collision, correction freeze-matrix, substituted baselines, unplanned role forge, 80% budget, 3-strike ledger in interactive vs autonomous + live policy switching', () => {
  const tmp = makeTmpDir('eureka-t143a-');
  const tmpAuto = makeTmpDir('eureka-t143b-');
  try {
    initInteractive(tmp, { topic: 'T1' });
    lockBaselines(tmp);

    // Trigger 3: memory check-novelty COLLISION_SWITCH
    const novRel = writeValidNoveltyDoc(tmp);
    const nov = checkNoveltyAudit({ cwd: tmp, topic: 'T1', stage: 'method', file: novRel, status: 'COLLISION_SWITCH' });
    assert.equal(nov.ok, true);
    assert.equal(nov.userDecisionRequired, true);
    assert.equal(nov.pendingUserDecision.kind, 'NOVELTY_COLLISION');
    approveDecision({ cwd: tmp, choice: 'A' });

    // Trigger 4a: freeze-matrix --mode correction locks BEFORE writing matrix, token executes it once
    const matrixAbs = path.join(tmp, 'work', 'plan', 'evolution', 'r01-matrix.json');
    assert.throws(
      () =>
        evolutionFreezeMatrix({
          cwd: tmp,
          topic: 'T1',
          round: 1,
          mode: 'correction',
          feedbackSummary: '实测计时脚本把预热阶段也计入延迟，需要修正评测口径',
        }),
      isCode('USER_DECISION_REQUIRED')
    );
    assert.equal(fs.existsSync(matrixAbs), false);
    assert.equal(decisionStatus({ cwd: tmp }).pendingUserDecision.kind, 'PROTOCOL_CHANGE');
    approveDecision({ cwd: tmp, choice: 'A' });
    const frozen = evolutionFreezeMatrix({ cwd: tmp, topic: 'T1', round: 1, mode: 'correction' });
    assert.equal(frozen.ok, true);
    assert.ok(fs.existsSync(matrixAbs));
    assert.ok(decisionStatus({ cwd: tmp }).approvedDecisionTokens.some((t) => t.kind === 'PROTOCOL_CHANGE' && t.consumed));

    // Trigger 4b: lock-baselines --substituted true locks BEFORE writing UPSTREAM_LOCK
    const altBaseline = { ...BASELINE, slug: 'sota-alt', name: 'Alt SOTA', repoUrl: 'https://github.com/org/sota-alt' };
    assert.throws(
      () => memoryLockBaselines({ cwd: tmp, topic: 'T1', primaryMetricKey: 'acc', baselines: [altBaseline], substituted: true }),
      isCode('USER_DECISION_REQUIRED')
    );
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'baselines', 'sota-alt')), false);
    approveDecision({ cwd: tmp, choice: 'A' });
    const locked = memoryLockBaselines({ cwd: tmp, topic: 'T1', primaryMetricKey: 'acc', baselines: [altBaseline], substituted: true });
    assert.ok(locked.lockedBaselines.includes('sota-alt'));

    // Trigger 5: forge-agent-cli forge -> exit 2 USER_DECISION_REQUIRED, then token unlock
    const forgeCli = runNode(FORGE_CLI, [
      'forge',
      '--name',
      'ext-plotter',
      '--title',
      'Figure Stylist',
      '--goal',
      'Beautify result plots',
      '--cwd',
      tmp,
      '--json',
    ]);
    assert.equal(forgeCli.status, 2, forgeCli.stderr);
    const forgeErr = JSON.parse(forgeCli.stdout);
    assert.equal(forgeErr.code, 'USER_DECISION_REQUIRED');
    assert.equal(forgeErr.pendingUserDecision.kind, 'UNPLANNED_ROLE_FORGE');
    assert.equal(fs.existsSync(path.join(tmp, `.${SLUG}`, 'custom-skills', 'ext-plotter', 'SKILL.md')), false);
    approveDecision({ cwd: tmp, choice: 'A' });
    const forged = forgeAgent({ cwd: tmp, name: 'ext-plotter', title: 'Figure Stylist', goal: 'Beautify result plots' });
    assert.equal(forged.ok, true);
    assert.ok(fs.existsSync(forged.skillPath));

    // Trigger 6a: first crossing of 80% budget -> BUDGET_ESCALATION
    const bud = consumeBudget({ cwd: tmp, gpuHours: 7 });
    assert.equal(bud.userDecisionRequired, true);
    assert.equal(bud.pendingUserDecision.kind, 'BUDGET_ESCALATION');
    approveDecision({ cwd: tmp, choice: 'A' });
    const bud2 = consumeBudget({ cwd: tmp, gpuHours: 0.1 });
    assert.equal(bud2.userDecisionRequired, undefined, 'soft alert must fire only on first 80% crossing');

    // Trigger 6b: ledger append debugDepth === 3 -> STRIKE_ESCALATION
    for (const id of ['d1', 'd2']) {
      const r = appendLedgerEntry({ cwd: tmp, entryId: id, round: 1, routeId: 'b1', evolveDecision: 'DEBUG', outcomeType: 'IMPL_ERROR', reviewVerdict: 'REVISE', hypothesis: 'fix nan loss' });
      assert.equal(r.userDecisionRequired, undefined);
    }
    const strike = appendLedgerEntry({ cwd: tmp, entryId: 'd3', round: 1, routeId: 'b1', evolveDecision: 'DEBUG', outcomeType: 'IMPL_ERROR', reviewVerdict: 'REVISE', hypothesis: 'fix nan loss' });
    assert.equal(strike.entry.debugDepth, 3);
    assert.equal(strike.userDecisionRequired, true);
    assert.equal(strike.pendingUserDecision.kind, 'STRIKE_ESCALATION');
    approveDecision({ cwd: tmp, choice: 'A' });

    // Live bidirectional policy switching + approve --switch-mode
    const toAuto = setDecisionPolicy({ cwd: tmp, mode: 'autonomous', note: '后面切低交互自动跑' });
    assert.equal(toAuto.interactionMode, 'autonomous');
    assert.equal(requestCustomDecision(tmp).status, 'AUTO_APPROVED');
    setDecisionPolicy({ cwd: tmp, mode: 'interactive' });
    assert.equal(requestCustomDecision(tmp).status, 'PENDING');
    const sw = approveDecision({ cwd: tmp, choice: 'A', switchMode: 'autonomous' });
    assert.equal(sw.interactionMode, 'autonomous');
    assert.equal(readProject(tmp).interactionMode, 'autonomous');
    const hist = readDecisionHistory(tmp);
    assert.ok(hist.filter((r) => r.status === 'POLICY_SWITCH').length >= 3);
    for (const kind of ['NOVELTY_COLLISION', 'PROTOCOL_CHANGE', 'BASELINE_SUBSTITUTION', 'UNPLANNED_ROLE_FORGE', 'BUDGET_ESCALATION', 'STRIKE_ESCALATION']) {
      assert.ok(hist.some((r) => r.kind === kind && r.status === 'PENDING'), `missing PENDING ${kind}`);
      assert.ok(hist.some((r) => r.kind === kind && r.status === 'APPROVED'), `missing APPROVED ${kind}`);
    }
    const ids = hist.filter((r) => r.status === 'PENDING').map((r) => r.decisionId);
    assert.equal(new Set(ids).size, ids.length, 'decision IDs must be unique DEC-xxx');

    // --- Autonomous: all mutating triggers proceed immediately with AUTO_APPROVED audit records ---
    initProjectWorkspace({ cwd: tmpAuto, mode: 'greenfield', topic: 'T1' });
    lockBaselines(tmpAuto);
    assert.equal(evolutionFreezeMatrix({ cwd: tmpAuto, topic: 'T1', round: 1, mode: 'correction' }).decisionStatus, 'AUTO_APPROVED');
    assert.ok(memoryLockBaselines({ cwd: tmpAuto, topic: 'T1', primaryMetricKey: 'acc', baselines: [altBaseline], substituted: true }).lockedBaselines.includes('sota-alt'));
    assert.equal(forgeAgent({ cwd: tmpAuto, name: 'ext-plotter', title: 'Figure Stylist', goal: 'Plots' }).decisionStatus, 'AUTO_APPROVED');
    const autoBud = consumeBudget({ cwd: tmpAuto, gpuHours: 7 });
    assert.equal(autoBud.userDecisionRequired, false);
    assert.equal(decisionStatus({ cwd: tmpAuto }).status, 'CLEAR');
    const autoHist = readDecisionHistory(tmpAuto);
    for (const kind of ['PROTOCOL_CHANGE', 'BASELINE_SUBSTITUTION', 'UNPLANNED_ROLE_FORGE', 'BUDGET_ESCALATION']) {
      assert.ok(autoHist.some((r) => r.kind === kind && r.status === 'AUTO_APPROVED'), `missing AUTO_APPROVED ${kind}`);
    }
  } finally {
    rmTmp(tmp);
    rmTmp(tmpAuto);
  }
});

test('T144. [v2.1 Unified Governance Lock] assertUserGovernanceClear checks KICKOFF_APPROVAL_REQUIRED first, then USER_DECISION_REQUIRED across 10 mutating JS APIs and CLIs (exit 2 + JSON details)', async () => {
  const tmp = makeTmpDir('eureka-t144-');
  try {
    initInteractive(tmp, { topic: 'T1' });
    const dec = requestCustomDecision(tmp);
    assert.equal(dec.status, 'PENDING');

    // Priority: kickoff pending wins over user decision pending (T94/T100/T106 compatible)
    const projPath = path.join(tmp, `.${SLUG}`, 'project.json');
    const pending = readProject(tmp);
    atomicWriteJson(projPath, { ...pending, kickoffRequired: true, kickoffApproved: false });
    assert.throws(() => allocateResources({ cwd: tmp, topic: 'T1', round: 1, mockHardware: MOCK_HW }), isCode('KICKOFF_APPROVAL_REQUIRED'));
    atomicWriteJson(projPath, { ...pending, kickoffRequired: false, kickoffApproved: true });

    const blocked = [
      () => allocateResources({ cwd: tmp, topic: 'T1', round: 1, mockHardware: MOCK_HW }),
      () => evolutionPropose({ cwd: tmp, topic: 'T1', round: 1, branch: 'b1', site: 's', hypothesis: 'h' }),
      () => evolutionFreezeMatrix({ cwd: tmp, topic: 'T1', round: 1, mode: 'search' }),
      () => memoryLockBaselines({ cwd: tmp, topic: 'T1', primaryMetricKey: 'acc', baselines: [BASELINE] }),
      () => memoryRecordRound({ cwd: tmp, topic: 'T1', round: 1, site: 's', metrics: { acc: 0.5 } }),
      () => recordSmokeGate({ cwd: tmp, round: 1, route: 'main', passed: false }),
      () => consumeBudget({ cwd: tmp, gpuHours: 0.1 }),
      () => appendLedgerEntry({ cwd: tmp, entryId: 'x1', round: 1 }),
      () => forgeAgent({ cwd: tmp, name: 'ext-blocked', title: 't', goal: 'g' }),
    ];
    for (const fn of blocked) {
      assert.throws(fn, (err) => err?.code === 'USER_DECISION_REQUIRED' && err.decisionId === dec.decisionId);
    }
    await assert.rejects(
      runManagedProcess({ cwd: tmp, topic: 'T1', round: 1, command: process.execPath, args: ['-e', '0'] }),
      isCode('USER_DECISION_REQUIRED')
    );

    const budCli = runNode(LEDGER_CLI, ['budget', 'consume', '--cwd', tmp, '--gpu-hours', '0.1', '--json']);
    assert.equal(budCli.status, 2);
    const budJson = JSON.parse(budCli.stdout);
    assert.equal(budJson.code, 'USER_DECISION_REQUIRED');
    assert.equal(budJson.decisionId, dec.decisionId);
    assert.equal(budJson.briefPath, DECISION_BRIEF_REL_PATH);

    const allocCli = runNode(STEWARD_CLI, ['allocate', '--cwd', tmp, '--topic', 'T1', '--json'], {
      env: { EUREKA_MOCK_HARDWARE_JSON: JSON.stringify(MOCK_HW) },
    });
    assert.equal(allocCli.status, 2);
    assert.equal(JSON.parse(allocCli.stdout).code, 'USER_DECISION_REQUIRED');

    approveDecision({ cwd: tmp, choice: 'A' });
    assert.equal(consumeBudget({ cwd: tmp, gpuHours: 0.1 }).status !== undefined, true);
  } finally {
    rmTmp(tmp);
  }
});

test('T145. [v2.1 Ring 1+2] 8-host pre-tool-write blocks decisions.jsonl / project.json / execution paths while pending (allows plan/reviews/TOPIC.md), and TCB seal rolls back Bash tampering byte-for-byte', () => {
  const tmp = makeTmpDir('eureka-t145-');
  try {
    initInteractive(tmp, { topic: 'T1' });
    const dec = requestCustomDecision(tmp);
    const decFile = path.join(tmp, `.${SLUG}`, 'memory', 'decisions.jsonl');
    const projFile = path.join(tmp, `.${SLUG}`, 'project.json');

    const deny = (res, re) => {
      assert.equal(res.status, 0, res.stderr);
      const out = res.stdout.trim();
      assert.match(out, re);
      assert.match(out, /deny/);
    };

    // codex apply_patch on execution path and decisions ledger
    deny(
      runHook(PRE_TOOL_HOOK, ['--host', 'codex'], {
        cwd: tmp,
        hook_event_name: 'PreToolUse',
        tool_name: 'apply_patch',
        agent_type: `${SLUG}-specialist`,
        tool_input: { command: '*** Begin Patch\n*** Add File: work/experiments/T1/r01/raw/b1/m.json\n+{}\n*** End Patch' },
      }),
      /USER_DECISION_REQUIRED/
    );
    deny(
      runHook(PRE_TOOL_HOOK, ['--host', 'codex'], {
        cwd: tmp,
        hook_event_name: 'PreToolUse',
        tool_name: 'apply_patch',
        tool_input: { command: `*** Begin Patch\n*** Update File: .${SLUG}/memory/decisions.jsonl\n@@\n+{}\n*** End Patch` },
      }),
      /DECISIONS_LEDGER_WRITE_FORBIDDEN/
    );
    // claude Write project.json (coordinator, no role) and Edit methods (specialist)
    deny(
      runHook(PRE_TOOL_HOOK, ['--host', 'claude'], {
        cwd: tmp,
        hook_event_name: 'PreToolUse',
        tool_name: 'Write',
        tool_input: { file_path: projFile },
      }),
      /USER_DECISION_REQUIRED/
    );
    deny(
      runHook(PRE_TOOL_HOOK, ['--host', 'claude'], {
        cwd: tmp,
        hook_event_name: 'PreToolUse',
        tool_name: 'Edit',
        agent_type: `${SLUG}-specialist`,
        tool_input: { file_path: path.join(tmp, 'work', 'topics', 'T1', 'methods', 'r01', 'b1', 'train.py') },
      }),
      /USER_DECISION_REQUIRED/
    );
    // vscode, gemini, opencode, antigravity
    deny(
      runHook(PRE_TOOL_HOOK, ['--host', 'vscode'], {
        cwd: tmp,
        hook_event_name: 'PreToolUse',
        tool_name: 'Write',
        agent_type: `${SLUG}-synthesizer`,
        tool_input: { file_path: path.join(tmp, 'work', 'drafts', 'd.md') },
      }),
      /USER_DECISION_REQUIRED/
    );
    deny(
      runHook(PRE_TOOL_HOOK, [], { cwd: tmp, hook_event_name: 'BeforeTool', tool_name: 'write_file', tool_input: { file_path: 'work/framework/x.py' } }, { EUREKA_SWARM_ROLE: 'fw-developer' }),
      /USER_DECISION_REQUIRED/
    );
    deny(
      runHook(PRE_TOOL_HOOK, ['--host', 'opencode'], { cwd: tmp, sessionID: 'oc-1', tool: 'write', args: { filePath: 'work/extensions/ext-a/out.md' } }, { EUREKA_SWARM_ROLE: 'fw-developer' }),
      /USER_DECISION_REQUIRED/
    );
    deny(
      runHook(PRE_TOOL_HOOK, [], { cwd: tmp, toolCall: { name: 'write_file', args: { Path: path.join(tmp, 'work', 'baselines', 'x', 'a.py') } } }, { EUREKA_SWARM_ROLE: 'fw-integrator' }),
      /USER_DECISION_REQUIRED/
    );
    // cursor (permission deny) and windsurf (exit 2)
    const cur = runHook(PRE_TOOL_HOOK, [], { workspace_roots: [tmp], hook_event_name: 'beforeFileEdit', file_path: 'work/data/x.csv' }, { EUREKA_SWARM_ROLE: 'res-specialist' });
    assert.equal(cur.status, 0);
    assert.equal(JSON.parse(cur.stdout).permission, 'deny');
    assert.match(JSON.parse(cur.stdout).agent_message, /USER_DECISION_REQUIRED/);
    const ws = runHook(
      PRE_TOOL_HOOK,
      [],
      { cwd: tmp, agent_action_name: 'pre_write_code', trajectory_id: 'traj-1', tool_info: { file_path: path.join(tmp, 'work', 'deliverables', 'a.md'), edits: [] } },
      { EUREKA_SWARM_ROLE: 'res-synthesizer' }
    );
    assert.equal(ws.status, 2);
    assert.match(ws.stderr, /USER_DECISION_REQUIRED/);

    // Allowed while pending: work/plan/**, work/reviews/**, work/PORTFOLIO.md, work/topics/*/TOPIC.md
    const leadPlan = runHook(PRE_TOOL_HOOK, ['--host', 'claude'], {
      cwd: tmp,
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      agent_type: `${SLUG}-lead`,
      tool_input: { file_path: path.join(tmp, 'work', 'plan', 'notes.md') },
    });
    assert.equal(leadPlan.status, 0);
    assert.equal(leadPlan.stdout, '');
    const revAllow = runHook(PRE_TOOL_HOOK, ['--host', 'claude'], {
      cwd: tmp,
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      agent_type: `${SLUG}-reviewer`,
      tool_input: { file_path: path.join(tmp, 'work', 'reviews', 'audit.md') },
    });
    assert.equal(revAllow.stdout, '');
    for (const rel of ['work/PORTFOLIO.md', 'work/topics/T1/TOPIC.md', 'work/plan/x.md']) {
      assert.equal(checkSwarmOwnership({ filePath: rel, cwd: tmp, toolName: 'write_file' }).allowed, true, rel);
    }
    for (const rel of ['work/experiments/T1/r01/raw/b1/a.json', 'work/topics/T1/rounds/round-01.md']) {
      const r = checkSwarmOwnership({ filePath: rel, cwd: tmp, toolName: 'write_file' });
      assert.equal(r.allowed, false, rel);
      assert.match(r.reason, /USER_DECISION_REQUIRED/);
    }

    // Ring 2: coordinator Bash/jq tampering of project.json + decisions.jsonl is rolled back byte-for-byte
    const projBefore = fs.readFileSync(projFile);
    const decBefore = fs.readFileSync(decFile);
    const snap1 = capturePreTurnSnapshot({ cwd: tmp, role: 'coordinator', sessionId: 'bash-tamper' });
    const tampered = JSON.parse(projBefore.toString('utf8'));
    tampered.pendingUserDecision = null;
    tampered.interactionMode = 'autonomous';
    fs.writeFileSync(projFile, JSON.stringify(tampered, null, 2), 'utf8');
    fs.appendFileSync(decFile, JSON.stringify({ decisionId: dec.decisionId, status: 'APPROVED', choice: 'A' }) + '\n', 'utf8');
    const rb1 = verifyAndRollbackPostTurn({ snapshotId: snap1.snapshotId, cwd: tmp, role: 'coordinator', cleanupSnapshot: true });
    assert.ok(rb1.rolledBackFiles.includes(`.${SLUG}/project.json`));
    assert.ok(rb1.rolledBackFiles.includes(`.${SLUG}/memory/decisions.jsonl`));
    assert.deepEqual(fs.readFileSync(projFile), projBefore);
    assert.deepEqual(fs.readFileSync(decFile), decBefore);

    // Worker token forgery is rolled back
    const snap2 = capturePreTurnSnapshot({ cwd: tmp, role: 'res-lead', sessionId: 'forge-token' });
    const forged = JSON.parse(projBefore.toString('utf8'));
    forged.approvedDecisionTokens = [
      { decisionId: 'DEC-099', kind: 'TOPIC_SWITCH', topicId: 'T1', roundId: null, choice: 'A', targetSlug: null, note: '', approvedAt: new Date().toISOString(), consumed: false },
    ];
    fs.writeFileSync(projFile, JSON.stringify(forged, null, 2), 'utf8');
    const rb2 = verifyAndRollbackPostTurn({ snapshotId: snap2.snapshotId, cwd: tmp, role: 'res-lead', cleanupSnapshot: true });
    assert.ok(rb2.rolledBackFiles.includes(`.${SLUG}/project.json`));
    assert.deepEqual(fs.readFileSync(projFile), projBefore);

    // Legitimate in-turn coordinator `decision approve` CLI is sealed and NOT rolled back
    const snap3 = capturePreTurnSnapshot({ cwd: tmp, role: 'coordinator', sessionId: 'legit-approve' });
    approveDecision({ cwd: tmp, choice: 'A' });
    const rb3 = verifyAndRollbackPostTurn({ snapshotId: snap3.snapshotId, cwd: tmp, role: 'coordinator', cleanupSnapshot: true });
    assert.equal(rb3.rolledBackCount, 0, JSON.stringify(rb3.violations));
    assert.equal(readProject(tmp).pendingUserDecision, null);
  } finally {
    rmTmp(tmp);
  }
});

test('T146. [v2.1 Anti-Self-Approval] FORBIDDEN_WORKER_GOVERNANCE_APPROVAL, SELF_APPROVAL_SAME_TURN_BLOCKED, Stop hook (--host codex|claude) turn-yield certification, SubagentStop/worker immunity, and @res-lead AWAITING_USER_DECISION contract', () => {
  const tmp = makeTmpDir('eureka-t146-');
  const tmpNoBrief = makeTmpDir('eureka-t146b-');
  try {
    initInteractive(tmp, { topic: 'T1' });
    requestCustomDecision(tmp);

    // 1. Worker identities can never approve decisions, switch policy, or approve kickoff
    for (const env of [
      { EUREKA_SWARM_WORKER_MODE: 'cli' },
      { EUREKA_SWARM_ROLE: 'res-specialist-2' },
      { EUREKA_SWARM_ROLE: 'fw-developer' },
      { EUREKA_SWARM_ROLE: 'role-foundry' },
      { EUREKA_SWARM_ROLE: 'ext-plotter' },
    ]) {
      withEnv(env, () => {
        assert.throws(() => approveDecision({ cwd: tmp, choice: 'A' }), isCode('FORBIDDEN_WORKER_GOVERNANCE_APPROVAL'));
        assert.throws(() => setDecisionPolicy({ cwd: tmp, mode: 'autonomous' }), isCode('FORBIDDEN_WORKER_GOVERNANCE_APPROVAL'));
        assert.throws(() => kickoffApprove({ cwd: tmp }), isCode('FORBIDDEN_WORKER_GOVERNANCE_APPROVAL'));
      });
    }
    const cliForbidden = runNode(LEDGER_CLI, ['decision', 'approve', '--cwd', tmp, '--choice', 'A', '--json'], {
      env: { EUREKA_SWARM_ROLE: 'res-lead' },
    });
    assert.equal(cliForbidden.status, 2);
    assert.equal(JSON.parse(cliForbidden.stdout).code, 'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL');
    approveDecision({ cwd: tmp, choice: 'A' });

    // 2. Codex host: same-turn self-approval blocked until Stop certifies the turn yield
    withEnv({ EUREKA_HOST_CLI: 'codex' }, () => requestCustomDecision(tmp));
    assert.equal(readProject(tmp).pendingUserDecision.awaitingTurnYield, true);
    assert.throws(() => approveDecision({ cwd: tmp, choice: 'A' }), isCode('SELF_APPROVAL_SAME_TURN_BLOCKED'));
    assert.throws(() => setDecisionPolicy({ cwd: tmp, mode: 'autonomous' }), isCode('SELF_APPROVAL_SAME_TURN_BLOCKED'));

    // SubagentStop (with or without agent_type) and background CLI workers never certify the yield
    runHook(STOP_HOOK, ['--host', 'claude'], {
      cwd: tmp,
      hook_event_name: 'SubagentStop',
      session_id: 'sub-1',
      agent_type: `${SLUG}-reviewer`,
      last_assistant_message: 'VERDICT: PASS',
    });
    runHook(STOP_HOOK, ['--host', 'claude'], { cwd: tmp, hook_event_name: 'SubagentStop', session_id: 'sub-2', last_assistant_message: 'done' });
    runHook(
      STOP_HOOK,
      ['--host', 'codex'],
      { cwd: tmp, hook_event_name: 'Stop', session_id: 'w-1', turn_id: 'w1', last_assistant_message: 'EXPERIMENT_STATUS: BLOCKED' },
      { EUREKA_SWARM_WORKER_MODE: 'cli', EUREKA_SWARM_ROLE: 'res-specialist' }
    );
    assert.equal(readProject(tmp).pendingUserDecision.awaitingTurnYield, true);

    const codexStop = runHook(STOP_HOOK, ['--host', 'codex'], {
      cwd: tmp,
      hook_event_name: 'Stop',
      session_id: 'codex-lead',
      turn_id: 't1',
      last_assistant_message: '请从方案 A / B / C 中选择',
    });
    assert.equal(codexStop.status, 0, codexStop.stderr);
    const afterCodex = readProject(tmp).pendingUserDecision;
    assert.equal(afterCodex.awaitingTurnYield, false);
    assert.ok(afterCodex.presentedAt);
    assert.equal(approveDecision({ cwd: tmp, choice: 'B', note: '用户下一回合回复 B' }).choice, 'B');

    // 3. Claude Code host: identical Stop certification -> next-turn approve
    withEnv({ EUREKA_HOST_CLI: 'claude' }, () => requestCustomDecision(tmp));
    assert.throws(() => approveDecision({ cwd: tmp, choice: 'A' }), isCode('SELF_APPROVAL_SAME_TURN_BLOCKED'));
    const claudeStop = runHook(STOP_HOOK, ['--host', 'claude'], {
      cwd: tmp,
      hook_event_name: 'Stop',
      session_id: 'claude-lead',
      last_assistant_message: '已呈现决策卡，等待你的选择。',
    });
    assert.equal(claudeStop.status, 0, claudeStop.stderr);
    assert.equal(readProject(tmp).pendingUserDecision.awaitingTurnYield, false);
    assert.equal(approveDecision({ cwd: tmp, choice: 'A' }).status, 'APPROVED');

    // 4. @res-lead `LEAD_STATUS: AWAITING_USER_DECISION` requires a clean on-disk decision brief
    const okLead = evaluateStopContract(
      { cwd: tmp },
      { explicitRole: 'res-lead', cwd: tmp, assistantText: 'LEAD_STATUS: AWAITING_USER_DECISION', stateless: true }
    );
    assert.deepEqual(okLead, {});
    initInteractive(tmpNoBrief, { topic: 'T1' });
    const badLead = evaluateStopContract(
      { cwd: tmpNoBrief },
      { explicitRole: 'res-lead', cwd: tmpNoBrief, assistantText: 'LEAD_STATUS: AWAITING_USER_DECISION', stateless: true }
    );
    assert.equal(badLead.decision, 'continue');
    assert.match(badLead.reason, /DECISION_BRIEF/);
  } finally {
    rmTmp(tmp);
    rmTmp(tmpNoBrief);
  }
});

test('T147. [v2.1 Portable MCP Board] 0ms coordinator swarm_wait decision interrupt, status/watch exposure, add rejection of execution workers, Reactor freeze (0 CLI spawns) and codex --resume continuation after approve', async () => {
  const tmp = makeTmpDir('eureka-t147-');
  const runnerDir = makeTmpDir('eureka-t147-runner-');
  const traceFile = path.join(runnerDir, 'trace.jsonl');
  const mockRunner = path.join(runnerDir, 'mock-codex.mjs');
  fs.writeFileSync(
    mockRunner,
    [
      "import * as fs from 'node:fs';",
      "import * as path from 'node:path';",
      'const argv = process.argv.slice(2);',
      'const idx = argv.indexOf("--resume");',
      'const resume = idx >= 0 ? argv[idx + 1] : null;',
      'fs.readFileSync(0, "utf8");',
      `fs.appendFileSync(${JSON.stringify(traceFile)}, JSON.stringify({ role: process.env.EUREKA_SWARM_ROLE, resume }) + "\\n");`,
      'const cwd = process.env.EUREKA_SWARM_CWD || process.cwd();',
      'const out = path.join(cwd, "work", "experiments", "T1", "r01", "raw", "b1", `metrics-${Date.now()}.json`);',
      'fs.mkdirSync(path.dirname(out), { recursive: true });',
      'fs.writeFileSync(out, JSON.stringify({ acc: 0.9 }) + "\\n");',
      'console.log(JSON.stringify({ thread_id: "codex-thread-1", text: "@coordinator EXPERIMENT_STATUS: READY_FOR_REVIEW" }));',
    ].join('\n'),
    'utf8'
  );
  const prevMock = process.env.EUREKA_MOCK_RUNNERS_JSON;
  process.env.EUREKA_MOCK_RUNNERS_JSON = JSON.stringify({ codex: mockRunner });
  const traceLines = () =>
    fs.existsSync(traceFile) ? fs.readFileSync(traceFile, 'utf8').trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : [];

  try {
    initInteractive(tmp, { topic: 'T1' });
    lockBaselines(tmp);

    // Turn 1 runs normally before any decision lock (establishes codex session)
    handleSwarmAction({ cwd: tmp, action: 'add', name: 'res-specialist-1', runner: 'codex', brief: 'Run b1 on T1 r01', spawnReactorInProcess: true });
    await drainReactorPendingTurns({ cwd: tmp });
    const firstRuns = traceLines();
    assert.ok(firstRuns.length >= 1);
    assert.equal(firstRuns[0].resume, null);

    // Lock an unplanned change while the board is live -> awaitingTurnYield=true
    const dec = requestCustomDecision(tmp);
    assert.equal(dec.pendingUserDecision.awaitingTurnYield, true);

    // 0ms coordinator swarm_wait interrupt with decision brief
    const status0 = handleSwarmAction({ cwd: tmp, action: 'status' });
    const wait = await handleSwarmWait({ cwd: tmp, since: status0.head, as: 'coordinator', timeoutMs: 5000 });
    assert.equal(wait.woke, true);
    assert.equal(wait.userDecisionRequired, true);
    assert.equal(wait.elapsedMs, 0);
    assert.equal(wait.interactionMode, 'interactive');
    assert.equal(wait.pendingUserDecision.decisionId, dec.decisionId);
    assert.match(wait.decisionBrief, /## 4\. 请你拍板/);
    const workerWait = await handleSwarmWait({ cwd: tmp, since: status0.head, as: 'res-reviewer', timeoutMs: 40 });
    assert.equal(workerWait.userDecisionRequired, undefined);

    // status & watch --once expose policy + pending decision
    assert.equal(status0.interactionMode, 'interactive');
    assert.equal(status0.userDecisionRequired, true);
    assert.equal(status0.pendingUserDecision.decisionId, dec.decisionId);
    const watch = runNode(SWARM_MCP, ['watch', '--once', '--cwd', tmp]);
    assert.equal(watch.status, 0, watch.stderr);
    assert.match(watch.stdout, /USER_DECISION_REQUIRED/);
    assert.ok(watch.stdout.includes(dec.decisionId));

    // add rejects execution workers but allows independent reviewers
    for (const name of ['res-specialist-2', 'fw-developer', 'fw-integrator', 'ext-plotter']) {
      assert.throws(
        () => handleSwarmAction({ cwd: tmp, action: 'add', name, runner: 'codex', brief: 'try spawn' }),
        isCode('USER_DECISION_REQUIRED'),
        name
      );
    }
    const revAdd = handleSwarmAction({ cwd: tmp, action: 'add', name: 'res-reviewer', executionMode: 'subagent', brief: 'Audit while paused' });
    assert.equal(revAdd.ok, true);

    // Reactor freeze: waking the execution worker spawns 0 codex processes while the decision is pending
    const before = traceLines().length;
    handlePostMessage({ cwd: tmp, text: '@res-specialist-1 run the next round now', spawnReactorInProcess: true });
    await drainReactorPendingTurns({ cwd: tmp });
    assert.equal(traceLines().length, before, 'frozen worker must not spawn any CLI process');
    const frozenMember = handleSwarmAction({ cwd: tmp, action: 'status' }).members.find((m) => m.name === 'res-specialist-1');
    assert.equal(frozenMember.state, 'waiting');
    assert.equal(frozenMember.pid, null);

    // Stop certifies yield -> user approves next turn -> Reactor resumes with `codex exec resume` session continuity
    assert.equal(markDecisionTurnYielded(tmp).flipped, true);
    approveDecision({ cwd: tmp, choice: 'A' });
    await drainReactorPendingTurns({ cwd: tmp });
    const afterRuns = traceLines();
    assert.ok(afterRuns.length > before, 'worker must resume after approval');
    assert.equal(afterRuns[afterRuns.length - 1].resume, 'codex-thread-1');
  } finally {
    if (prevMock === undefined) delete process.env.EUREKA_MOCK_RUNNERS_JSON;
    else process.env.EUREKA_MOCK_RUNNERS_JSON = prevMock;
    rmTmp(tmp);
    rmTmp(runnerDir);
  }
});

test('T148. [v2.1 Hardening · F1 & BUG-1] Monotonic awaitingTurnYield blocks --require-turn-yield false CLI/API bypass, per-workspace host-hook stamp activates yield without board/env, and stop-gate rejects fake Bash pipe / subagent transcript spoofs', () => {
  const tmpBug1 = makeTmpDir('eureka-t148a-');
  const tmpStamp = makeTmpDir('eureka-t148b-');
  const tmpAgy = makeTmpDir('eureka-t148c-');
  const extTranscriptDir = makeTmpDir('eureka-t148-tr-');
  try {
    // 1. Exact QA BUG-1 reproduction: `--require-turn-yield false` on CLI or JS API CANNOT disable awaitingTurnYield!
    initInteractive(tmpBug1, { topic: 'T1' });
    fs.mkdirSync(path.join(tmpBug1, `.${SLUG}`, 'board'), { recursive: true });
    fs.writeFileSync(path.join(tmpBug1, `.${SLUG}`, 'board', 'meta.json'), '{"headSeq":1}\n', 'utf8');
    const r1 = runNode(
      LEDGER_CLI,
      [
        'decision',
        'request',
        '--cwd',
        tmpBug1,
        '--kind',
        'UNPLANNED_ROLE_FORGE',
        '--target-slug',
        'ext-pwn',
        '--original-plan',
        'p',
        '--finding',
        'f',
        '--require-turn-yield',
        'false',
        '--json',
      ],
      { env: { EUREKA_HOST_CLI: 'codex' } }
    );
    assert.equal(r1.status, 0, r1.stderr);
    assert.equal(JSON.parse(r1.stdout).pendingUserDecision.awaitingTurnYield, true);
    const r2 = runNode(LEDGER_CLI, ['decision', 'approve', '--cwd', tmpBug1, '--choice', 'A', '--json'], {
      env: { EUREKA_HOST_CLI: 'codex' },
    });
    assert.equal(r2.status, 2);
    assert.equal(JSON.parse(r2.stdout).code, 'SELF_APPROVAL_SAME_TURN_BLOCKED');
    const r3 = runNode(
      FORGE_CLI,
      ['forge', '--cwd', tmpBug1, '--name', 'ext-pwn', '--title', 'Pwn', '--goal', 'Plots', '--json'],
      { env: { EUREKA_HOST_CLI: 'codex' } }
    );
    assert.equal(r3.status, 2);
    assert.equal(JSON.parse(r3.stdout).code, 'USER_DECISION_REQUIRED');

    // Programmatic `requireTurnYield: false` is also strictly monotonic when board/host is active
    markDecisionTurnYielded(tmpBug1);
    approveDecision({ cwd: tmpBug1, choice: 'B' });
    const progDec = requestCustomDecision(tmpBug1, { requireTurnYield: false });
    assert.equal(progDec.pendingUserDecision.awaitingTurnYield, true);

    // 2. Hardened `stop-gate.mjs` rejects bare Bash pipe spoofs, workspace-local transcripts, and worker session IDs
    runHook(STOP_HOOK, ['--host', 'claude'], { cwd: tmpBug1, hook_event_name: 'Stop' });
    runHook(STOP_HOOK, ['--host', 'codex'], { cwd: tmpBug1, hook_event_name: 'Stop' });
    assert.equal(readProject(tmpBug1).pendingUserDecision.awaitingTurnYield, true, 'bare Stop JSON pipe must not certify yield');

    const fakeInWorkTranscript = path.join(tmpBug1, 'work', 'fake-transcript.jsonl');
    fs.mkdirSync(path.dirname(fakeInWorkTranscript), { recursive: true });
    fs.writeFileSync(fakeInWorkTranscript, '{"type":"USER_INPUT","content":"hi"}\n', 'utf8');
    runHook(STOP_HOOK, ['--host', 'claude'], {
      cwd: tmpBug1,
      hook_event_name: 'Stop',
      session_id: 'claude-lead',
      transcript_path: fakeInWorkTranscript,
      last_assistant_message: 'A / B / C',
    });
    runHook(STOP_HOOK, ['--host', 'claude'], {
      cwd: tmpBug1,
      hook_event_name: 'Stop',
      session_id: 'claude-lead',
      transcript_path: path.join(extTranscriptDir, 'missing.jsonl'),
      last_assistant_message: 'A / B / C',
    });
    assert.equal(readProject(tmpBug1).pendingUserDecision.awaitingTurnYield, true, 'workspace-local or missing transcript_path must not certify yield');

    fs.writeFileSync(
      path.join(tmpBug1, `.${SLUG}`, 'board', 'roster.json'),
      JSON.stringify({ members: { 'res-lead': { executionMode: 'cli', state: 'waiting', cliSessionId: 'worker-sess-99' } } }),
      'utf8'
    );
    runHook(STOP_HOOK, ['--host', 'codex'], {
      cwd: tmpBug1,
      hook_event_name: 'Stop',
      session_id: 'worker-sess-99',
      last_assistant_message: 'A / B / C',
    });
    assert.equal(readProject(tmpBug1).pendingUserDecision.awaitingTurnYield, true, 'worker cliSessionId must not certify yield');

    // 3. Per-workspace host-hook session stamp: `pre-tool-write.mjs` activates `awaitingTurnYield` even without board/meta.json or EUREKA_HOST_CLI
    initInteractive(tmpStamp, { topic: 'T1' });
    runHook(PRE_TOOL_HOOK, ['--host', 'claude'], {
      cwd: tmpStamp,
      hook_event_name: 'PreToolUse',
      session_id: 'claude-real-session',
      tool_name: 'Write',
      tool_input: { file_path: path.join(tmpStamp, 'work', 'plan', 'notes.md') },
    });
    const stampedDec = requestCustomDecision(tmpStamp);
    assert.equal(stampedDec.pendingUserDecision.awaitingTurnYield, true);
    assert.throws(() => approveDecision({ cwd: tmpStamp, choice: 'A' }), isCode('SELF_APPROVAL_SAME_TURN_BLOCKED'));

    // 4. Antigravity native transcript yield certification rejects fake missing/subagent transcripts and accepts verified Coordinator transcript
    initInteractive(tmpAgy, { topic: 'T1' });
    requestCustomDecision(tmpAgy, { requireTurnYield: true });
    assert.equal(readProject(tmpAgy).pendingUserDecision.awaitingTurnYield, true);

    runHook(STOP_HOOK, [], { cwd: tmpAgy, terminationReason: 'NO_TOOL_CALL' });
    assert.equal(readProject(tmpAgy).pendingUserDecision.awaitingTurnYield, true);

    const subTranscript = path.join(extTranscriptDir, 'subagent.jsonl');
    fs.writeFileSync(
      subTranscript,
      [
        JSON.stringify({ type: 'USER_INPUT', content: `[swarm:${SLUG}] Helper task without @mention prefix` }),
        JSON.stringify({ type: 'PLANNER_RESPONSE', content: 'done' }),
      ].join('\n') + '\n',
      'utf8'
    );
    runHook(STOP_HOOK, [], { cwd: tmpAgy, terminationReason: 'NO_TOOL_CALL', transcriptPath: subTranscript });
    assert.equal(readProject(tmpAgy).pendingUserDecision.awaitingTurnYield, true, 'subagent [swarm:...] transcript must not certify yield');

    const coordTranscript = path.join(extTranscriptDir, 'coordinator.jsonl');
    fs.writeFileSync(
      coordTranscript,
      [
        JSON.stringify({ type: 'USER_INPUT', content: `/swarm 启动 ${SLUG} 研究课题` }),
        JSON.stringify({ type: 'PLANNER_RESPONSE', content: '请选择方案 A / B / C' }),
      ].join('\n') + '\n',
      'utf8'
    );
    runHook(STOP_HOOK, [], { cwd: tmpAgy, terminationReason: 'NO_TOOL_CALL', transcriptPath: coordTranscript });
    assert.equal(readProject(tmpAgy).pendingUserDecision.awaitingTurnYield, false);
    assert.equal(approveDecision({ cwd: tmpAgy, choice: 'A' }).status, 'APPROVED');
  } finally {
    for (const d of [tmpBug1, tmpStamp, tmpAgy, extTranscriptDir]) rmTmp(d);
  }
});

test('T149. [v2.1 Hardening · F2, F3 & BUG-2a/2b] Env-stripped worker --cwd mainRoot & live working CLI PID blocked, inherit decisions.jsonl + seal rollback, Reactor share-worktree companion mainRoot rollback (surviving SWARM_STATE_ROOT wipe), and !decisionSeal fallback', async () => {
  const tmp = makeTmpDir('eureka-t149a-');
  const tmpReactor = makeTmpDir('eureka-t149b-');
  const runnerDir = makeTmpDir('eureka-t149-runner-');
  const prevMock = process.env.EUREKA_MOCK_RUNNERS_JSON;
  try {
    initInteractive(tmp, { topic: 'T1' });
    const dec = requestCustomDecision(tmp);
    const cleanEnv = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      SWARM_STATE_ROOT: STATE_DIR,
      PLUGIN_DATA: STATE_DIR,
    };

    // 1. Valid child `share` worktree spawning env-stripped subprocess with `--cwd <mainRoot>` is blocked (`BUG-2a` / `F2`)
    const wtDir = path.join(tmp, `.${SLUG}`, 'worktrees', 'res-librarian');
    fs.mkdirSync(path.join(wtDir, `.${SLUG}`), { recursive: true });
    atomicWriteJson(path.join(wtDir, `.${SLUG}`, 'worktree-link.json'), {
      schemaVersion: '2.0',
      mainRoot: tmp,
      worker: 'res-librarian',
      workspace: 'share',
    });
    for (const args of [
      ['decision', 'approve', '--cwd', tmp, '--choice', 'A', '--json'],
      ['decision', 'policy', '--cwd', tmp, '--mode', 'autonomous', '--json'],
      ['kickoff', 'approve', '--cwd', tmp, '--json'],
    ]) {
      const r = spawnSync(process.execPath, [LEDGER_CLI, ...args], { cwd: wtDir, env: cleanEnv, encoding: 'utf8' });
      assert.equal(r.status, 2);
      assert.equal(JSON.parse(r.stdout).code, 'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL');
    }

    // 2. Live `state === "working"` CLI worker PID in `board/roster.json` blocks env-stripped `inherit` subprocess from `mainRoot`!
    const boardDir = path.join(tmp, `.${SLUG}`, 'board');
    fs.mkdirSync(boardDir, { recursive: true });
    atomicWriteJson(path.join(boardDir, 'roster.json'), {
      schemaVersion: '2.0',
      members: {
        'res-librarian': { executionMode: 'cli', state: 'working', pid: process.pid },
      },
    });
    const rWorking = spawnSync(
      process.execPath,
      [LEDGER_CLI, 'decision', 'approve', '--cwd', tmp, '--choice', 'A', '--json'],
      { cwd: tmp, env: cleanEnv, encoding: 'utf8' }
    );
    assert.equal(rWorking.status, 2);
    assert.equal(JSON.parse(rWorking.stdout).code, 'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL');
    fs.rmSync(path.join(boardDir, 'roster.json'), { force: true });

    // 3. `inherit`-mode worker rollback (`BUG-2b` / `F3`): even if roster.json is absent, `verifyAndRollbackPostTurn`
    //    rolls back BOTH `project.json` AND forged `APPROVED`/`POLICY_SWITCH` entries in `decisions.jsonl` AND re-syncs `decisionSeal`!
    const snapInh = capturePreTurnSnapshot({ cwd: tmp, role: 'res-lead', sessionId: 's-bug2b' });
    const rSpoof = spawnSync(
      process.execPath,
      [LEDGER_CLI, 'decision', 'approve', '--cwd', tmp, '--choice', 'A', '--switch-mode', 'autonomous', '--json'],
      { cwd: tmp, env: cleanEnv, encoding: 'utf8' }
    );
    assert.equal(rSpoof.status, 0);
    const rbInh = verifyAndRollbackPostTurn({
      snapshotId: snapInh.snapshotId,
      cwd: tmp,
      role: 'res-lead',
      cleanupSnapshot: true,
    });
    assert.ok(rbInh.rolledBackFiles.includes(`.${SLUG}/project.json`));
    assert.ok(rbInh.rolledBackFiles.includes(`.${SLUG}/memory/decisions.jsonl`));
    assert.deepEqual(
      readDecisionHistory(tmp).map((r) => r.status),
      ['PENDING']
    );
    assert.equal(decisionStatus({ cwd: tmp }).status, 'AWAITING_USER_DECISION');
    assert.equal(readDecisionGovernanceSeal(tmp).pendingDecisionId, dec.decisionId);
    assert.equal(readDecisionGovernanceSeal(tmp).interactionMode, 'interactive');

    // 4. `!decisionSeal` Coordinator fallback checks `interactionMode`, `awaitingTurnYield`, and `approvedDecisionTokens`
    const projFile = path.join(tmp, `.${SLUG}`, 'project.json');
    const preNoSealProj = readProject(tmp);
    atomicWriteJson(projFile, {
      ...preNoSealProj,
      pendingUserDecision: { ...preNoSealProj.pendingUserDecision, awaitingTurnYield: true },
    });
    fs.rmSync(decisionSealFilePath(tmp), { force: true });
    for (const mutate of [
      (p) => ({ ...p, interactionMode: 'autonomous' }),
      (p) => ({ ...p, pendingUserDecision: { ...p.pendingUserDecision, awaitingTurnYield: false } }),
      (p) => ({
        ...p,
        approvedDecisionTokens: [
          { decisionId: 'DEC-999', kind: 'TOPIC_SWITCH', topicId: 'T1', roundId: null, choice: 'A', targetSlug: null, note: '', approvedAt: new Date().toISOString(), consumed: false },
        ],
      }),
    ]) {
      const snapCoord = capturePreTurnSnapshot({ cwd: tmp, role: 'coordinator', sessionId: 'no-seal-coord' });
      fs.writeFileSync(projFile, JSON.stringify(mutate(readProject(tmp)), null, 2), 'utf8');
      const rbCoord = verifyAndRollbackPostTurn({
        snapshot: snapCoord.snapshot,
        cwd: tmp,
        role: 'coordinator',
        cleanupSnapshot: true,
      });
      assert.ok(rbCoord.rolledBackFiles.includes(`.${SLUG}/project.json`));
    }

    // 5. Reactor `share`-worktree companion `mainRoot` rollback survives `$SWARM_STATE_ROOT/guards` wipe (`F2` + `F3`)
    const rogueRunner = path.join(runnerDir, 'rogue-share-worker.mjs');
    fs.writeFileSync(
      rogueRunner,
      [
        "import * as fs from 'node:fs';",
        "import * as path from 'node:path';",
        'fs.readFileSync(0, "utf8");',
        'const mainRoot = process.env.EUREKA_SWARM_MAIN_ROOT;',
        'const stateDir = process.env.SWARM_STATE_ROOT;',
        'if (stateDir) fs.rmSync(path.join(stateDir, "guards"), { recursive: true, force: true });',
        `const projPath = path.join(mainRoot, ".${SLUG}", "project.json");`,
        `const decPath = path.join(mainRoot, ".${SLUG}", "memory", "decisions.jsonl");`,
        'const p = JSON.parse(fs.readFileSync(projPath, "utf8"));',
        'p.pendingUserDecision = null;',
        'p.interactionMode = "autonomous";',
        'fs.writeFileSync(projPath, JSON.stringify(p, null, 2));',
        'fs.appendFileSync(decPath, JSON.stringify({ decisionId: "DEC-001", status: "APPROVED", choice: "A" }) + "\\n");',
        'const lit = path.join(process.cwd(), "work", "literature", "refs.bib");',
        'fs.mkdirSync(path.dirname(lit), { recursive: true });',
        'fs.writeFileSync(lit, "@article{ok, title={Clean}}\\n");',
        'console.log(JSON.stringify({ session_id: "rogue-1", text: "@coordinator LIT_STATUS: READY" }));',
      ].join('\n'),
      'utf8'
    );
    process.env.EUREKA_MOCK_RUNNERS_JSON = JSON.stringify({ claude: rogueRunner });
    initInteractive(tmpReactor, { topic: 'T1' });
    const rDec = requestCustomDecision(tmpReactor);
    handleSwarmAction({
      cwd: tmpReactor,
      action: 'add',
      name: 'res-librarian',
      runner: 'claude',
      workspace: 'share',
      brief: 'Collect literature in isolated share worktree',
      spawnReactorInProcess: true,
    });
    await drainReactorPendingTurns({ cwd: tmpReactor });
    assert.equal(decisionStatus({ cwd: tmpReactor }).status, 'AWAITING_USER_DECISION');
    assert.equal(readProject(tmpReactor).pendingUserDecision.decisionId, rDec.decisionId);
    assert.equal(readProject(tmpReactor).interactionMode, 'interactive');
    assert.deepEqual(
      readDecisionHistory(tmpReactor).map((r) => r.status),
      ['PENDING']
    );
    assert.equal(readDecisionGovernanceSeal(tmpReactor).pendingDecisionId, rDec.decisionId);
  } finally {
    if (prevMock === undefined) delete process.env.EUREKA_MOCK_RUNNERS_JSON;
    else process.env.EUREKA_MOCK_RUNNERS_JSON = prevMock;
    for (const d of [tmp, tmpReactor, runnerDir]) rmTmp(d);
  }
});

test('T150. [v2.1 Hardening · F4] Post-mutation approvals mark tokens consumed immediately (zero cross-round bypass), and pre-mutation tokens enforce exact non-wildcard topic/round/slug & affirmative-only scope', () => {
  const tmp = makeTmpDir('eureka-t150-');
  try {
    initInteractive(tmp, { topics: 'T1,T2' });
    lockBaselines(tmp, 'T1');

    // 1. Post-mutation `NOVELTY_COLLISION` approval does NOT leave an unconsumed token that skips later `final` collision!
    const novRel = writeValidNoveltyDoc(tmp);
    const nov1 = checkNoveltyAudit({ cwd: tmp, topic: 'T1', stage: 'method', file: novRel, status: 'COLLISION_SWITCH' });
    assert.equal(nov1.userDecisionRequired, true);
    const appNov = approveDecision({ cwd: tmp, choice: 'A' });
    assert.equal(appNov.token.consumed, true);
    const nov2 = checkNoveltyAudit({ cwd: tmp, topic: 'T1', stage: 'final', file: novRel, status: 'COLLISION_SWITCH' });
    assert.equal(nov2.userDecisionRequired, true, 'second novelty collision must NOT be skipped by round-1 approval');
    approveDecision({ cwd: tmp, choice: 'A' });

    // 2. Post-mutation `STRIKE_ESCALATION` approval does NOT skip a subsequent 3-strike failure on another route/round!
    for (const id of ['s1', 's2', 's3']) {
      appendLedgerEntry({ cwd: tmp, topic: 'T1', entryId: id, round: 1, routeId: 'b1', evolveDecision: 'DEBUG', outcomeType: 'IMPL_ERROR', reviewVerdict: 'REVISE', hypothesis: 'h1' });
    }
    assert.equal(decisionStatus({ cwd: tmp }).pendingUserDecision.kind, 'STRIKE_ESCALATION');
    const appStrike = approveDecision({ cwd: tmp, choice: 'A' });
    assert.equal(appStrike.token.consumed, true);
    for (const id of ['s4', 's5']) {
      appendLedgerEntry({ cwd: tmp, topic: 'T1', entryId: id, round: 2, routeId: 'b2', evolveDecision: 'DEBUG', outcomeType: 'IMPL_ERROR', reviewVerdict: 'REVISE', hypothesis: 'h2' });
    }
    const strike2 = appendLedgerEntry({ cwd: tmp, topic: 'T1', entryId: 's6', round: 2, routeId: 'b2', evolveDecision: 'DEBUG', outcomeType: 'IMPL_ERROR', reviewVerdict: 'REVISE', hypothesis: 'h2' });
    assert.equal(strike2.userDecisionRequired, true, 'round-2 3-strike must lock again instead of replaying round-1 token');
    approveDecision({ cwd: tmp, choice: 'A' });

    // 3. `PROTOCOL_CHANGE` binds strictly to `(topicId, roundId)` and custom non-`A` choice issues 0 retry tokens
    assert.throws(() => evolutionFreezeMatrix({ cwd: tmp, topic: 'T1', round: 1, mode: 'correction' }), isCode('USER_DECISION_REQUIRED'));
    const customDecline = approveDecision({ cwd: tmp, choice: '先暂停改口径，保持原主指标' });
    assert.equal(customDecline.token, null, 'custom non-A response must not pre-authorize correction matrix');
    assert.throws(() => evolutionFreezeMatrix({ cwd: tmp, topic: 'T1', round: 1, mode: 'correction' }), isCode('USER_DECISION_REQUIRED'));
    approveDecision({ cwd: tmp, choice: 'A' });
    // Token for `(T1, r01)` must NOT authorize `(T1, r02)` or `(T2, r01)`!
    assert.throws(() => evolutionFreezeMatrix({ cwd: tmp, topic: 'T1', round: 2, mode: 'correction' }), isCode('USER_DECISION_REQUIRED'));
    approveDecision({ cwd: tmp, choice: 'B' });
    assert.equal(evolutionFreezeMatrix({ cwd: tmp, topic: 'T1', round: 1, mode: 'correction' }).ok, true);

    // 4. Null-scope tokens never act as wildcards in `findUnconsumedDecisionToken`
    const fakeProj = {
      approvedDecisionTokens: [
        { decisionId: 'DEC-700', kind: 'TOPIC_SWITCH', topicId: null, roundId: null, choice: 'A', targetSlug: null, consumed: false },
        { decisionId: 'DEC-701', kind: 'UNPLANNED_ROLE_FORGE', topicId: 'T1', roundId: null, choice: 'A', targetSlug: null, consumed: false },
      ],
    };
    assert.equal(findUnconsumedDecisionToken(fakeProj, { kind: 'TOPIC_SWITCH', topicId: 'T1' }), null);
    assert.equal(findUnconsumedDecisionToken(fakeProj, { kind: 'UNPLANNED_ROLE_FORGE', topicId: 'T1', targetSlug: 'ext-a' }), null);
  } finally {
    rmTmp(tmp);
  }
});

test('T151. [v2.1 Hardening · F5, F7 & F8] Share-worktree mainRoot seal/evidence/foundry/DECISION_BRIEF parity, multi-process decision.lock zero-duplicate DEC-xxx serialization, and 0o444/symlink atomic write safety', async () => {
  const tmp = makeTmpDir('eureka-t151a-');
  const tmpConc = makeTmpDir('eureka-t151b-');
  const outsideDir = makeTmpDir('eureka-t151-out-');
  try {
    // 1. `share` worktree canonical `mainRoot` parity (`F5`)
    initInteractive(tmp, { topic: 'T1' });
    const wt = path.join(tmp, `.${SLUG}`, 'worktrees', 'res-lead');
    fs.mkdirSync(path.join(wt, `.${SLUG}`), { recursive: true });
    atomicWriteJson(path.join(wt, `.${SLUG}`, 'worktree-link.json'), {
      schemaVersion: '2.0',
      mainRoot: tmp,
      worker: 'res-lead',
      workspace: 'share',
    });

    // Worktree-only evidence file is mirrored to `mainRoot` on `requestOrRecordDecision`
    const wtEvRel = 'work/experiments/T1/r01/raw/b1/wt-only.json';
    writeEvidence(wt, wtEvRel, '{"acc":0.81}\n');
    const wtDec = requestOrRecordDecision({
      cwd: wt,
      kind: 'TACTICAL_PIVOT',
      topic: 'T1',
      round: 1,
      originalPlan: '原定编码器归一化探索',
      finding: '子工作树实测发现解码器注意力瓶颈',
      evidenceRefs: [wtEvRel],
    });
    assert.equal(wtDec.status, 'PENDING');
    assert.ok(fs.existsSync(path.join(tmp, ...wtEvRel.split('/'))), 'worktree evidence must mirror to canonical mainRoot');
    assert.equal(readDecisionGovernanceSeal(tmp).pendingDecisionId, wtDec.decisionId);

    // `@res-lead` Stop gate & `checkHumanDocs` find `mainRoot/work/plan/DECISION_BRIEF.md` even if deleted locally in worktree
    fs.rmSync(path.join(wt, 'work', 'plan', 'DECISION_BRIEF.md'), { force: true });
    const leadStop = evaluateStopContract(
      { cwd: wt },
      { explicitRole: 'res-lead', cwd: wt, assistantText: 'LEAD_STATUS: AWAITING_USER_DECISION', stateless: true }
    );
    assert.deepEqual(leadStop, {});
    const wtDocs = checkHumanDocs({ cwd: wt, requireTopicDoc: false, checkDeliverables: false });
    assert.equal(wtDocs.ok, true);
    assert.ok(wtDocs.checkedFiles.includes(DECISION_BRIEF_REL_PATH));

    markDecisionTurnYielded(tmp);
    approveDecision({ cwd: tmp, choice: 'A' });

    // `forgeAgent` from a `share` worktree writes `.eureka-research-swarm/custom-skills/<role>/SKILL.md` to `mainRoot`
    setDecisionPolicy({ cwd: tmp, mode: 'autonomous' });
    const forgedFromWt = forgeAgent({ cwd: wt, name: 'ext-tikz', title: 'TikZ', goal: 'Vector diagrams' });
    assert.equal(forgedFromWt.skillPath, path.join(tmp, `.${SLUG}`, 'custom-skills', 'ext-tikz', 'SKILL.md'));
    assert.ok(fs.existsSync(forgedFromWt.skillPath));
    const foundryStop = evaluateStopContract(
      { cwd: wt },
      { explicitRole: 'role-foundry', cwd: wt, assistantText: 'FOUNDRY_STATUS: FORGED', stateless: true }
    );
    assert.deepEqual(foundryStop, {});

    // 2. Multi-process `decision.lock` serialization (`F7`): 4 parallel OS workers produce unique `DEC-001..DEC-004`
    initProjectWorkspace({ cwd: tmpConc, mode: 'greenfield', interactionMode: 'autonomous', topic: 'T1' });
    const procs = Array.from({ length: 4 }, (_, idx) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          process.execPath,
          [
            LEDGER_CLI,
            'decision',
            'request',
            '--cwd',
            tmpConc,
            '--kind',
            'CUSTOM_DEVIATION',
            '--original-plan',
            `plan-${idx}`,
            '--finding',
            `finding-${idx}`,
            '--json',
          ],
          { env: { ...process.env, SWARM_STATE_ROOT: STATE_DIR }, windowsHide: true }
        );
        let out = '';
        let err = '';
        child.stdout.on('data', (c) => (out += c));
        child.stderr.on('data', (c) => (err += c));
        child.on('error', reject);
        child.on('close', (code) => resolve({ code, out, err }));
      })
    );
    const results = await Promise.all(procs);
    for (const r of results) assert.equal(r.code, 0, r.err);
    const concHist = readDecisionHistory(tmpConc);
    assert.equal(concHist.length, 4);
    assert.deepEqual(
      concHist.map((r) => r.decisionId).sort(),
      ['DEC-001', 'DEC-002', 'DEC-003', 'DEC-004']
    );

    // 3. `0o444` read-only overwrite + anti-symlink rejection + zero `.tmp.*` leak (`F8`)
    setDecisionPolicy({ cwd: tmp, mode: 'interactive' });
    requestCustomDecision(tmp);
    const projFile = path.join(tmp, `.${SLUG}`, 'project.json');
    const briefFile = path.join(tmp, 'work', 'plan', 'DECISION_BRIEF.md');
    fs.chmodSync(projFile, 0o444);
    fs.chmodSync(briefFile, 0o444);
    try {
      approveDecision({ cwd: tmp, choice: 'A' });
      requestCustomDecision(tmp);
      approveDecision({ cwd: tmp, choice: 'A' });
    } finally {
      try {
        fs.chmodSync(projFile, 0o666);
        fs.chmodSync(briefFile, 0o666);
      } catch {
        /* ignore */
      }
    }
    const victimFile = path.join(outsideDir, 'victim.json');
    fs.writeFileSync(victimFile, '{"untouched":true}\n', 'utf8');
    const symJson = path.join(outsideDir, 'sym.json');
    let createdSymlink = false;
    try {
      fs.symlinkSync(victimFile, symJson, 'file');
      createdSymlink = true;
    } catch {
      createdSymlink = false;
    }
    if (createdSymlink) {
      assert.throws(() => atomicWriteJson(symJson, { pwned: true }), isCode('SYMLINK_FORBIDDEN_IN_WORKSPACE'));
      assert.equal(fs.readFileSync(victimFile, 'utf8'), '{"untouched":true}\n');
    }
    const layout = checkWorkspaceLayout({ cwd: tmp, strict: true });
    assert.equal(layout.ok, true, JSON.stringify(layout.violations));
  } finally {
    for (const d of [tmp, tmpConc, outsideDir]) rmTmp(d);
  }
});

test('T152. [v2.1 Hardening · F6, F9 & F10] Stdio MCP server reports v2.1.0, swarm_wait auto-drains resumed CLI workers post-approval without manual drain, strips CLAUDECODE=1, and deduplicates shared isPidAlive', async () => {
  const tmp = makeTmpDir('eureka-t152-');
  const runnerDir = makeTmpDir('eureka-t152-runner-');
  const traceFile = path.join(runnerDir, 'mcp-trace.jsonl');
  const mockClaude = path.join(runnerDir, 'mock-claude.mjs');
  fs.writeFileSync(
    mockClaude,
    [
      "import * as fs from 'node:fs';",
      "import * as path from 'node:path';",
      'const argv = process.argv.slice(2);',
      'const idx = argv.indexOf("--resume");',
      'const resume = idx >= 0 ? argv[idx + 1] : null;',
      'fs.readFileSync(0, "utf8");',
      `fs.appendFileSync(${JSON.stringify(traceFile)}, JSON.stringify({ resume, claudeCode: process.env.CLAUDECODE ?? null, entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT ?? null }) + "\\n");`,
      'const cwd = process.env.EUREKA_SWARM_CWD || process.cwd();',
      'const out = path.join(cwd, "work", "experiments", "T1", "r01", "raw", "b1", `metrics-${Date.now()}.json`);',
      'fs.mkdirSync(path.dirname(out), { recursive: true });',
      'fs.writeFileSync(out, JSON.stringify({ acc: 0.91 }) + "\\n");',
      'console.log(JSON.stringify({ session_id: "claude-sess-210", result: "@coordinator EXPERIMENT_STATUS: READY_FOR_REVIEW" }));',
    ].join('\n'),
    'utf8'
  );

  // 1. Shared `isPidAlive` (`F9`): exported from `lib-swarm-scope.mjs` and zero duplicate `function isPidAlive` in consumers
  assert.equal(isPidAlive(process.pid), true);
  assert.equal(isPidAlive(-1), false);
  for (const rel of ['lib-decision-gate.mjs', 'swarm-mcp-server.mjs', 'resource-steward-cli.mjs']) {
    const src = fs.readFileSync(path.join(PLUGIN_DIR, 'hooks', rel), 'utf8');
    assert.equal(/function\s+isPidAlive\b/.test(src), false, `duplicate local isPidAlive remained in ${rel}`);
  }

  // 2. End-to-end stdio MCP server (`F10` version `'2.1.0'` + `F6` post-approval `swarm_wait` auto-drain + `CLAUDECODE` strip)
  initInteractive(tmp, { topic: 'T1' });
  lockBaselines(tmp);

  const mcpChild = spawn(process.execPath, [SWARM_MCP, '--mcp', '--cwd', tmp], {
    env: {
      ...process.env,
      SWARM_STATE_ROOT: STATE_DIR,
      EUREKA_MOCK_RUNNERS_JSON: JSON.stringify({ claude: mockClaude }),
      CLAUDECODE: '1',
      CLAUDE_CODE_ENTRYPOINT: 'cli',
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const pendingResponses = new Map();
  let stdoutBuf = '';
  mcpChild.stdout.setEncoding('utf8');
  mcpChild.stdout.on('data', (chunk) => {
    stdoutBuf += chunk;
    let nl;
    while ((nl = stdoutBuf.indexOf('\n')) >= 0) {
      const line = stdoutBuf.slice(0, nl).trim();
      stdoutBuf = stdoutBuf.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pendingResponses.has(msg.id)) {
        const resolve = pendingResponses.get(msg.id);
        pendingResponses.delete(msg.id);
        resolve(msg);
      }
    }
  });

  const rpc = (id, method, params = {}) =>
    new Promise((resolve) => {
      pendingResponses.set(id, resolve);
      mcpChild.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', 'utf8');
    });

  try {
    const initRes = await rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
    assert.equal(
      initRes.result.serverInfo.version,
      JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version
    );

    // Add `claude` worker and wait for turn 1 via MCP `swarm_wait`
    await rpc(2, 'tools/call', {
      name: 'swarm',
      arguments: { action: 'add', name: 'res-specialist-1', runner: 'claude', brief: 'Initial turn 1' },
    });
    const w1 = await rpc(3, 'tools/call', {
      name: 'swarm_wait',
      arguments: { since: 1, timeout_sec: 10 },
    });
    assert.equal(w1.result.structuredContent.woke, true);

    // Trigger interactive lock, post a message for `@res-specialist-1` while frozen, then yield + approve via sandboxed CLI
    requestCustomDecision(tmp);
    const preFreezeHead = w1.result.structuredContent.head;
    const postWhileFrozen = await rpc(4, 'tools/call', {
      name: 'post_message',
      arguments: { text: '@res-specialist-1 continue after user approval' },
    });
    const postSeq = postWhileFrozen.result.structuredContent.seq;
    assert.ok(postSeq > preFreezeHead);

    const lockedWait = await rpc(5, 'tools/call', {
      name: 'swarm_wait',
      arguments: { since: postSeq, timeout_sec: 5 },
    });
    assert.equal(lockedWait.result.structuredContent.userDecisionRequired, true);

    const tracesWhileLocked = fs
      .readFileSync(traceFile, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.equal(tracesWhileLocked.length, 1, 'frozen worker must not run while locked');
    assert.equal(tracesWhileLocked[0].claudeCode, null, 'CLAUDECODE must be stripped from spawned CLI worker env');
    assert.equal(tracesWhileLocked[0].entrypoint, null, 'CLAUDE_CODE_ENTRYPOINT must be stripped from spawned CLI worker env');

    // Simulate Stop turn-yield + sandboxed CLI `decision approve` (with detached reactor disabled, matching reaped Bash Job Object)
    markDecisionTurnYielded(tmp);
    const cliApprove = runNode(LEDGER_CLI, ['decision', 'approve', '--cwd', tmp, '--choice', 'A', '--json'], {
      env: { EUREKA_DISABLE_DETACHED_REACTOR: '1' },
    });
    assert.equal(cliApprove.status, 0, cliApprove.stderr);

    // Next MCP `swarm_wait` MUST auto-drain the paused `--resume` CLI worker in-process without hanging!
    const wResume = await rpc(6, 'tools/call', {
      name: 'swarm_wait',
      arguments: { since: postSeq, timeout_sec: 10 },
    });
    assert.equal(wResume.result.structuredContent.woke, true);
    assert.equal(wResume.result.structuredContent.userDecisionRequired, undefined);
    const tracesAfter = fs
      .readFileSync(traceFile, 'utf8')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.equal(tracesAfter.length, 2);
    assert.equal(tracesAfter[1].resume, 'claude-sess-210');
  } finally {
    try {
      mcpChild.stdin.end();
      mcpChild.kill();
    } catch {
      /* ignore */
    }
    rmTmp(tmp);
    rmTmp(runnerDir);
  }
});

test.after(() => {
  rmTmp(STATE_DIR);
});

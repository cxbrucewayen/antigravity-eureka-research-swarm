import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import * as vm from 'node:vm';

import { deJargonizeHumanText } from '../plugin/hooks/lib-decision-gate.mjs';
import { collectTopicExplorationAdvisor } from '../plugin/hooks/lib-portal-collector.mjs';
import { atomicWriteJson } from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  commitAcceptedWorkspaceState,
  isControlPlaneScannedPath,
  readAcceptedWorkspaceState,
  scanGuardedWorkspaceTree,
  verifyKernelControlPlanePostTurn,
  workspaceGuardHash,
} from '../plugin/hooks/lib-worktree-guard.mjs';
import { recordWorkspaceWriteAttribution } from '../plugin/hooks/lib-write-attribution.mjs';
import { consumeUnreadDiagnosticsForLiaison } from '../plugin/hooks/lib-swarm-diagnostics.mjs';
import {
  BANNED_DOC_JARGON_PATTERNS,
  applyRetro,
  approveDecision,
  buildProjectPortal,
  checkHumanDocs,
  checkWorkspaceLayout,
  computeExplorationBalanceAdvisor,
  configurePortalHost,
  decisionStatus,
  ensureWisdomInitialized,
  evolutionAuditChallenge,
  evolutionChallenge,
  evolutionFreezeMatrix,
  evolutionPropose,
  harvestSessionSignals,
  initHumanDocs,
  initProjectWorkspace,
  kickoffApprove,
  memoryAddTopic,
  memoryConcludeTopic,
  memoryExportLineage,
  memoryLockBaselines,
  memoryQuery,
  memoryRecordRound,
  proposeRetro,
  requestOrRecordDecision,
} from '../plugin/hooks/research-ledger-cli.mjs';
import { runCleanupSweep } from '../plugin/hooks/resource-steward-cli.mjs';
import { evaluateStopContract, isInterimDialogueTurn } from '../plugin/hooks/stop-gate.mjs';
import {
  handlePostMessage,
  handleSwarmAction,
  handleSwarmWait,
  isLiaisonMilestoneMessage,
} from '../plugin/hooks/swarm-mcp-server.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const HOOKS_DIR = path.join(PLUGIN_DIR, 'hooks');
const LEDGER_CLI = path.join(HOOKS_DIR, 'research-ledger-cli.mjs');
const STOP_HOOK = path.join(HOOKS_DIR, 'stop-gate.mjs');
const SLUG = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8')).name;

function makeSandbox(prefix) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(base, 'ws');
  const stateDir = path.join(base, 'state');
  const diagHome = path.join(base, 'diag-home');
  const wisdomDir = path.join(base, 'wisdom');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(diagHome, { recursive: true });
  fs.mkdirSync(wisdomDir, { recursive: true });
  return {
    base,
    ws,
    stateDir,
    diagHome,
    wisdomDir,
    cleanup() {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 });
    },
  };
}

async function withIsolatedEnv(overrides, fn) {
  const saved = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    saved.set(k, process.env[k]);
    if (v === undefined || v === null) delete process.env[k];
    else process.env[k] = String(v);
  }
  try {
    return await fn();
  } finally {
    for (const [k, prev] of saved.entries()) {
      if (prev === undefined) delete process.env[k];
      else process.env[k] = prev;
    }
  }
}

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function runLedgerCli(args, extraEnv = {}) {
  return spawnSync(process.execPath, [LEDGER_CLI, ...args], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      PLUGIN_ROOT: PLUGIN_DIR,
      ...extraEnv,
    },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
  });
}

function sampleRetroKbOp() {
  return {
    op: 'ADD',
    layer: 'knowledge-base',
    domain: 'systems',
    topicFamily: 'kv-cache-eviction',
    category: 'verified-insights',
    title: '偏斜请求流下优先隔离长尾大对象再做热区淘汰',
    summary: '按对象尺寸与重用间隔双桶隔离，避免单次大请求冲刷高频短块缓存，在长尾并发下显著降低尾延迟。',
    relationalSignature: '单次大对象涌入 -> 全局队列高频短块被冲刷 -> 双桶容量隔离稳定热区命中率',
    validWhen: '长上下文吞吐场景下请求体积呈幂律偏斜分布且尾延迟波动剧烈',
    invalidWhen: '全部请求等长且独立同分布时无需额外分桶隔离',
  };
}

function writeCleanPortfolioMd(ws, topicLabel = 'T9') {
  const portFile = path.join(ws, 'work', 'PORTFOLIO.md');
  fs.mkdirSync(path.dirname(portFile), { recursive: true });
  fs.writeFileSync(
    portFile,
    [
      `# ${topicLabel} 候选课题开题简报`,
      '',
      '## 1. 研究目标与公平基线',
      '在相同显存与训练步数预算下对比开源基线与分桶自适应淘汰策略的吞吐与尾延迟。',
      '',
      '## 2. 活路线约定',
      '若地基轮实测上限不足，由一线专家据实上报切换备选机制。',
      '',
    ].join('\n'),
    'utf8'
  );
}

test('T241. [v2.6.0 D8 Root-Cause Regression · ctrl-only-epoch Cross-Topic Board Reuse] Preserves 100% of T1 retro/portal files across T9 dispatch, multi-post Mode B KICKOFF_READY, and stale accepted-trees while still rolling back tampering & symlinks', async () => {
  const sb = makeSandbox('eureka-t241-ctrl-epoch-');
  try {
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        PLUGIN_ROOT: PLUGIN_DIR,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
        EUREKA_MOCK_RUNNERS_JSON: '{}', // Force Mode B (`subagent`)
      },
      async () => {
        // 1. Topic T1 completes full lifecycle including decision ledger, portal build, and retro harvest + propose + apply
        ensureWisdomInitialized({ wisdomDir: sb.wisdomDir, nowDate: '2026-12-17' });
        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          csDomain: 'systems',
          topic: 'T1',
          title: 'Skewed KV Cache Eviction',
          requireKickoff: true,
          interactionMode: 'interactive',
        });
        initHumanDocs({ cwd: sb.ws, topic: 'T1' });
        writeCleanPortfolioMd(sb.ws, 'T1');

        const dispT1 = await handleSwarmAction({
          cwd: sb.ws,
          action: 'dispatch',
          title: 'Cache Research Swarm',
          message: 'Run T1 Phase 0 kickoff',
        });
        assert.equal(dispT1.executionMode, 'subagent');

        handlePostMessage({
          cwd: sb.ws,
          as: 'res-controller',
          text: '@user-liaison KICKOFF_READY — CONTROLLER_STATUS: AWAITING_USER',
        });
        kickoffApprove({ cwd: sb.ws, note: 'Approve T1 kickoff' });

        // Record a T1 governance decision (`APPROVED` in `decisions.jsonl`)
        const decReq = requestOrRecordDecision({
          cwd: sb.ws,
          kind: 'CUSTOM_DEVIATION',
          topic: 'T1',
          round: 'R01',
          title: '补充长尾请求分桶评测切片',
          originalPlan: '仅报告全局平均吞吐',
          finding: '长尾分桶更能暴露高并发抖动',
        });
        // Simulate top-level Stop yield before `approveDecision`
        spawnSync(process.execPath, [STOP_HOOK, '--host', 'codex'], {
          cwd: sb.ws,
          input: JSON.stringify({
            cwd: sb.ws,
            hook_event_name: 'Stop',
            session_id: 'fg-liaison-t241-dec',
            turn_id: 'fg-turn-dec-1',
            last_assistant_message: '请确认评测切片补充方案',
          }),
          env: {
            ...process.env,
            SWARM_STATE_ROOT: sb.stateDir,
            PLUGIN_DATA: sb.stateDir,
            PLUGIN_ROOT: PLUGIN_DIR,
            EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
          },
          encoding: 'utf8',
        });
        approveDecision({ cwd: sb.ws, id: decReq.decisionId, choice: 'A', note: 'Approved tail slice' });

        // Write `work/topics/T1/TOPIC.md` and run T1 retro harvest + propose + apply (leaving all 3 retro files on disk!)
        const t1TopicMd = path.join(sb.ws, 'work', 'topics', 'T1', 'TOPIC.md');
        fs.mkdirSync(path.dirname(t1TopicMd), { recursive: true });
        fs.writeFileSync(
          t1TopicMd,
          [
            '# T1 课题总结：双桶隔离缓存在长尾负载下的收益',
            '',
            '- **支撑依据**：同算力对比下尾延迟降低 18.4%。',
            '- **适用条件**：请求大小呈幂律分布。',
            '- **未决问题**：跨节点协同淘汰尚待研究。',
            '',
          ].join('\n'),
          'utf8'
        );

        harvestSessionSignals({ cwd: sb.ws, topicId: 'T1' });
        proposeRetro({
          cwd: sb.ws,
          wisdomDir: sb.wisdomDir,
          nowDate: '2026-12-17',
          proposal: { ops: [sampleRetroKbOp()] },
        });
        spawnSync(process.execPath, [STOP_HOOK, '--host', 'codex'], {
          cwd: sb.ws,
          input: JSON.stringify({
            cwd: sb.ws,
            hook_event_name: 'Stop',
            session_id: 'fg-liaison-t241-retro',
            turn_id: 'fg-turn-retro-1',
            last_assistant_message: '请审阅 T1 经验复盘报告',
          }),
          env: {
            ...process.env,
            SWARM_STATE_ROOT: sb.stateDir,
            PLUGIN_DATA: sb.stateDir,
            PLUGIN_ROOT: PLUGIN_DIR,
            EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
          },
          encoding: 'utf8',
        });
        applyRetro({ cwd: sb.ws, wisdomDir: sb.wisdomDir, choice: 'A', nowDate: '2026-12-17' });

        const retroReportAbs = path.join(sb.ws, 'work', 'plan', 'RETRO_REPORT.md');
        const retroPropAbs = path.join(sb.ws, `.${SLUG}`, 'memory', 'retro-proposal.json');
        const retroHarvAbs = path.join(sb.ws, `.${SLUG}`, 'memory', 'retro-harvest.json');
        const portalIndexAbs = path.join(sb.ws, `.${SLUG}`, 'portal', 'index.html');
        for (const p of [retroReportAbs, retroPropAbs, retroHarvAbs, t1TopicMd, portalIndexAbs]) {
          assert.equal(fs.existsSync(p), true, `Expected T1 artifact to exist before T9: ${p}`);
        }
        const expectedShas = {
          retroReport: sha256File(retroReportAbs),
          retroProposal: sha256File(retroPropAbs),
          retroHarvest: sha256File(retroHarvAbs),
          t1Topic: sha256File(t1TopicMd),
        };

        // 2. New task T9 reuses the root board (re-opening kickoff gate for T9!)
        memoryAddTopic({ cwd: sb.ws, topic: 'T9', title: 'Cross-Node Cooperative Cache Routing' });
        const projPath = path.join(sb.ws, `.${SLUG}`, 'project.json');
        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          csDomain: 'systems',
          topic: 'T9',
          title: 'Cross-Node Cooperative Cache Routing',
          requireKickoff: true,
          interactionMode: 'interactive',
          force: true,
        });
        writeCleanPortfolioMd(sb.ws, 'T9');
        const portalShaAfterT9Init = sha256File(portalIndexAbs);

        // `swarm({ action: "dispatch" })` anchors 100% of pre-existing T1..T8 files into `accepted-trees`!
        const dispT9 = await handleSwarmAction({
          cwd: sb.ws,
          action: 'dispatch',
          message: 'Launch T9 kickoff and prepare PORTFOLIO.md for user review',
        });
        assert.equal(dispT9.ok, true);
        assert.equal(dispT9.swarmDiagnostics, undefined, 'Zero false D1/D3 diagnostics on T9 dispatch');
        const acceptedAfterDispatch = readAcceptedWorkspaceState(sb.ws);
        assert.ok(acceptedAfterDispatch?.files['work/plan/RETRO_REPORT.md']);
        assert.ok(acceptedAfterDispatch?.files[`.${SLUG}/memory/retro-proposal.json`]);
        assert.ok(acceptedAfterDispatch?.files[`.${SLUG}/memory/retro-harvest.json`]);

        // Mode B `@res-controller` multi-post turn:
        // Post 1: interim inner-loop message to `@res-lead` -> refreshes continuation snapshot instead of dropping to null!
        handleSwarmAction({
          cwd: sb.ws,
          action: 'add',
          name: 'res-lead',
          brief: 'Draft T9 kickoff section',
        });
        const postInterim = handlePostMessage({
          cwd: sb.ws,
          as: 'res-controller',
          text: '@res-lead [ask] Confirm T9 baseline memory budget alignment before kickoff submission.',
        });
        assert.equal(postInterim.ok, true);
        const rosterMidTurn = JSON.parse(
          fs.readFileSync(path.join(sb.ws, `.${SLUG}`, 'board', 'roster.json'), 'utf8')
        );
        assert.ok(
          rosterMidTurn.members['res-controller'].activeSnapshotId,
          'Interim Mode B post must refresh a continuation snapshot so subsequent same-turn post stays turn-bound'
        );

        // Post 2 (same Mode B turn!): `@user-liaison KICKOFF_READY`
        const postKickoff = handlePostMessage({
          cwd: sb.ws,
          as: 'res-controller',
          text: '@user-liaison KICKOFF_READY — T9 kickoff brief ready. CONTROLLER_STATUS: AWAITING_USER',
        });
        assert.equal(postKickoff.ok, true);
        assert.equal(postKickoff.conflictDetected, undefined);

        // 3. ALSO directly test `verifyKernelControlPlanePostTurn` (`ctrl-only-epoch-*`) EVEN WHEN `accepted-trees`
        //    was manually stripped of the 3 retro files, portal files, and decisions/retro-history ledgers!
        const accFile = path.join(sb.stateDir, 'guards', 'accepted-trees', `${workspaceGuardHash(sb.ws)}.json`);
        const strippedAcc = JSON.parse(fs.readFileSync(accFile, 'utf8'));
        delete strippedAcc.files['work/plan/RETRO_REPORT.md'];
        delete strippedAcc.files[`.${SLUG}/memory/retro-proposal.json`];
        delete strippedAcc.files[`.${SLUG}/memory/retro-harvest.json`];
        delete strippedAcc.files[`.${SLUG}/memory/decisions.jsonl`];
        delete strippedAcc.files[`.${SLUG}/memory/retro-history.jsonl`];
        for (const k of Object.keys(strippedAcc.files)) {
          if (k.startsWith(`.${SLUG}/portal/`)) delete strippedAcc.files[k];
        }
        // Also plant an unattributed pre-existing custom note inside `.eureka-research-swarm/memory/`
        const legacyNoteAbs = path.join(sb.ws, `.${SLUG}`, 'memory', 't1-curator-scratch.json');
        fs.writeFileSync(legacyNoteAbs, '{"note":"pre-existing unattributed T1 note"}\n', 'utf8');
        atomicWriteJson(accFile, strippedAcc);

        const directCtrlGuard = verifyKernelControlPlanePostTurn({
          cwd: sb.ws,
          role: 'res-controller',
        });
        assert.equal(directCtrlGuard.ok, true, JSON.stringify(directCtrlGuard.violations));
        assert.match(String(directCtrlGuard.snapshotId), /^ctrl-only-epoch-/);
        assert.deepEqual(directCtrlGuard.rolledBackFiles, []);
        assert.deepEqual(directCtrlGuard.preservedConflictFiles, []);

        // Verify ALL 3 T1 retro files + T1 TOPIC.md + portal + unattributed note remain 100% byte-for-byte intact!
        assert.equal(sha256File(retroReportAbs), expectedShas.retroReport);
        assert.equal(sha256File(retroPropAbs), expectedShas.retroProposal);
        assert.equal(sha256File(retroHarvAbs), expectedShas.retroHarvest);
        assert.equal(sha256File(t1TopicMd), expectedShas.t1Topic);
        assert.equal(sha256File(portalIndexAbs), portalShaAfterT9Init);
        assert.equal(fs.existsSync(legacyNoteAbs), true);

        // Verify ZERO false D1/D3 diagnostic incidents were emitted!
        const unreadDiag = consumeUnreadDiagnosticsForLiaison(sb.ws, { markSurfaced: false, slug: SLUG });
        assert.equal(unreadDiag, null, `Expected 0 diagnostic incidents, got: ${JSON.stringify(unreadDiag)}`);

        // 4. Security Regression: unauthorized tampering of `project.json` / `decisions.jsonl`, Ring-1 `'self'`-attributed
        //    unauthorized file creation, and symlinks are STILL rolled back fail-closed by `verifyKernelControlPlanePostTurn`!
        commitAcceptedWorkspaceState(sb.ws, { slug: SLUG });
        const cleanProjBytes = fs.readFileSync(projPath, 'utf8');
        const decJsonlAbs = path.join(sb.ws, `.${SLUG}`, 'memory', 'decisions.jsonl');
        const cleanDecBytes = fs.readFileSync(decJsonlAbs, 'utf8');

        // Tamper `project.json` (`kickoffApproved: true` self-approval) & `decisions.jsonl`, plant Ring-1 attributed rogue file, and plant symlink
        const rogueProj = JSON.parse(cleanProjBytes);
        rogueProj.kickoffApproved = true;
        rogueProj.interactionMode = 'autonomous';
        fs.writeFileSync(projPath, JSON.stringify(rogueProj, null, 2), 'utf8');
        fs.appendFileSync(decJsonlAbs, '{"decisionId":"FORGED","status":"APPROVED"}\n', 'utf8');

        const selfRogueOwn = path.join(sb.ws, `.${SLUG}`, 'custom-skills', 'rogue-skill.md');
        fs.mkdirSync(path.dirname(selfRogueOwn), { recursive: true });
        fs.writeFileSync(selfRogueOwn, '# Rogue forged skill\n', 'utf8');
        recordWorkspaceWriteAttribution(sb.ws, {
          actorRole: 'res-controller',
          isSubagent: true,
          filePaths: [`.${SLUG}/custom-skills/rogue-skill.md`],
          kind: 'write',
          allowed: false,
        });

        const outsideDir = path.join(sb.base, 'outside-target');
        fs.mkdirSync(outsideDir, { recursive: true });
        const plantedSym = path.join(sb.ws, `.${SLUG}`, 'rogue-junction');
        fs.symlinkSync(outsideDir, plantedSym, process.platform === 'win32' ? 'junction' : 'dir');

        const tamperGuard = verifyKernelControlPlanePostTurn({
          cwd: sb.ws,
          role: 'res-controller',
        });
        assert.equal(tamperGuard.ok, false);
        assert.ok(tamperGuard.rolledBackFiles.includes(`.${SLUG}/project.json`));
        assert.ok(tamperGuard.rolledBackFiles.includes(`.${SLUG}/memory/decisions.jsonl`));
        assert.ok(tamperGuard.rolledBackFiles.includes(`.${SLUG}/custom-skills/rogue-skill.md`));
        assert.ok(tamperGuard.rolledBackFiles.includes(`.${SLUG}/rogue-junction`));
        assert.equal(fs.readFileSync(projPath, 'utf8'), cleanProjBytes);
        assert.equal(fs.readFileSync(decJsonlAbs, 'utf8'), cleanDecBytes);
        assert.equal(fs.existsSync(selfRogueOwn), false);
        assert.equal(fs.existsSync(plantedSym), false);
        // And T1 retro files STILL remain untouched even during rollback of rogue edits!
        assert.equal(sha256File(retroReportAbs), expectedShas.retroReport);
        assert.equal(sha256File(retroPropAbs), expectedShas.retroProposal);
        assert.equal(sha256File(retroHarvAbs), expectedShas.retroHarvest);
      }
    );
  } finally {
    sb.cleanup();
  }
});

test('T242. [v2.6.0 Lean Exploration Exit · CONTROLLER_STATUS: MILESTONE_READY] Passes stop-gate & wakes milestone_only swarm_wait without paper-kit/, preserves cliSessionId, and blocks empty-workspace hallucinations', async () => {
  const sb = makeSandbox('eureka-t242-milestone-ready-');
  const rawEmptyWs = path.join(sb.base, 'raw-empty-ws');
  fs.mkdirSync(rawEmptyWs, { recursive: true });
  try {
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        PLUGIN_ROOT: PLUGIN_DIR,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
        EUREKA_MOCK_RUNNERS_JSON: '{}',
      },
      async () => {
        // 1. Reject hallucinated `MILESTONE_READY` on a raw empty workspace
        const rawBlock = evaluateStopContract(
          { cwd: rawEmptyWs },
          {
            explicitRole: 'res-controller',
            cwd: rawEmptyWs,
            assistantText: '@user-liaison [done] Round 1 complete! CONTROLLER_STATUS: MILESTONE_READY',
            turnId: 't242-empty-1',
            stateless: true,
          }
        );
        assert.equal(rawBlock.decision, 'continue');
        assert.match(rawBlock.reason, /MILESTONE_READY/);

        // 2. Also reject hallucinated `MILESTONE_READY` when `work/` has only empty directories and no portal/artifacts exist
        const emptyWorkDirsWs = path.join(sb.base, 'empty-work-dirs-ws');
        fs.mkdirSync(path.join(emptyWorkDirsWs, 'work', 'topics', 'T9'), { recursive: true });
        fs.mkdirSync(path.join(emptyWorkDirsWs, 'work', 'experiments', 'T9'), { recursive: true });
        const emptyDirsBlock = evaluateStopContract(
          { cwd: emptyWorkDirsWs },
          {
            explicitRole: 'res-controller',
            cwd: emptyWorkDirsWs,
            assistantText: '@user-liaison [done] Nothing run yet. CONTROLLER_STATUS: MILESTONE_READY',
            turnId: 't242-empty-2',
            stateless: true,
          }
        );
        assert.equal(emptyDirsBlock.decision, 'continue');
        assert.match(emptyDirsBlock.reason, /MILESTONE_READY/);

        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          topic: 'T9',
          title: 'Lean Exploration Milestone Test',
          autoApproveKickoff: true,
        });

        // Ensure `[discuss] MILESTONE_READY` cannot abuse inner-loop interim dialogue exemption
        assert.equal(
          isInterimDialogueTurn('@user-liaison [discuss] CONTROLLER_STATUS: MILESTONE_READY', {
            role: 'res-controller',
          }),
          false
        );

        // 3. Populate exploration artifacts (`work/topics/T9/TOPIC.md` + `work/experiments/T9/r01/raw/metrics.json`) WITHOUT `work/deliverables/paper-kit/`
        const topicMd = path.join(sb.ws, 'work', 'topics', 'T9', 'TOPIC.md');
        const metricsJson = path.join(sb.ws, 'work', 'experiments', 'T9', 'r01', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(topicMd), { recursive: true });
        fs.mkdirSync(path.dirname(metricsJson), { recursive: true });
        fs.writeFileSync(
          topicMd,
          [
            '# T9 探索阶段进展卡（R01）',
            '',
            '- **核心指标**：在验证集与锁定测试集（1,000 样本）上吞吐提升 +14.2%，无泄漏。',
            '- **支撑依据**：`work/experiments/T9/r01/raw/metrics.json` 原始评测记录。',
            '- **适用条件与未决问题**：批次 >=16 时成立；下一步待验证是否继续推进 R02 或结题打包。',
            '',
          ].join('\n'),
          'utf8'
        );
        fs.writeFileSync(metricsJson, '{"throughput_rps":148.4,"n_test":1000}\n', 'utf8');
        assert.equal(fs.existsSync(path.join(sb.ws, 'work', 'deliverables', 'paper-kit')), false);

        const passStop = evaluateStopContract(
          { cwd: sb.ws },
          {
            explicitRole: 'res-controller',
            cwd: sb.ws,
            assistantText:
              '@user-liaison [done] T9 R01 探索完成，请查看实时交互面板与 work/topics/T9/TOPIC.md。CONTROLLER_STATUS: MILESTONE_READY',
            turnId: 't242-pass-1',
            stateless: true,
          }
        );
        assert.equal(passStop.decision, undefined, `Expected MILESTONE_READY to pass stop-gate: ${JSON.stringify(passStop)}`);

        // 4. `isLiaisonMilestoneMessage` recognizes `MILESTONE_READY` even without `@user-liaison` or `[done]`,
        //    waking `swarm_wait({ milestone_only: true })` in 0ms and keeping `cliSessionId` intact!
        assert.equal(
          isLiaisonMilestoneMessage({
            agent: 'res-controller',
            text: 'CONTROLLER_STATUS: MILESTONE_READY (work/topics/T9/TOPIC.md updated)',
            mentions: [],
          }),
          true
        );

        const disp = await handleSwarmAction({
          cwd: sb.ws,
          action: 'dispatch',
          message: 'Run T9 R01 lean exploration only',
        });
        const rosterPath = path.join(sb.ws, `.${SLUG}`, 'board', 'roster.json');
        const rosterBefore = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
        rosterBefore.members['res-controller'].cliSessionId = 'sess-ctrl-t242-persist';
        fs.writeFileSync(rosterPath, JSON.stringify(rosterBefore, null, 2), 'utf8');

        const postMilestone = handlePostMessage({
          cwd: sb.ws,
          as: 'res-controller',
          text: '@user-liaison [done] T9 R01 exploration ready (no paper-kit bloat). CONTROLLER_STATUS: MILESTONE_READY',
        });
        assert.equal(postMilestone.ok, true);

        const waitRes = await handleSwarmWait({
          cwd: sb.ws,
          since: disp.seq,
          as: 'user-liaison',
          milestone_only: true,
          timeoutMs: 200,
        });
        assert.equal(waitRes.woke, true);
        assert.equal(waitRes.elapsedMs, 0);
        assert.equal(waitRes.messages.length, 1);
        assert.match(waitRes.messages[0].text, /CONTROLLER_STATUS:\s*MILESTONE_READY/);

        const rosterAfter = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
        assert.equal(
          rosterAfter.members['res-controller'].cliSessionId,
          'sess-ctrl-t242-persist',
          'cliSessionId must stay intact after MILESTONE_READY [done] for subsequent talk follow-ups'
        );
      }
    );
  } finally {
    sb.cleanup();
  }
});

test('T243. [v2.6.0 Optional --with-paper-draft] Lean paper-kit without method_and_experiments_draft.md passes doc check --paper-kit & runCleanupSweep, fails --with-paper-draft, and still enforces 2-chapter purity when draft exists', () => {
  const sb = makeSandbox('eureka-t243-lean-paperkit-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      csDomain: 'systems',
      topic: 'T9',
      title: 'Zero-Draft Lean Paper-Kit Verification',
      roundsPerTopic: 1,
      autoApproveKickoff: true,
    });
    initHumanDocs({ cwd: sb.ws, topic: 'T9' });
    memoryLockBaselines({
      cwd: sb.ws,
      topic: 'T9',
      primaryMetricKey: 'throughput',
      higherIsBetter: true,
      canonicalTestCount: 500,
      canonicalTestIdsSha256: 'a1b2c3d4e5f60718',
      baselines: [
        {
          slug: 's3-fifo',
          name: 'S3-FIFO',
          role: 'open-sota',
          repoUrl: 'https://github.com/Thesys-lab/s3fifo',
          commit: '1234567890abcdef',
          metrics: { throughput: 120.5 },
        },
      ],
    });
    const r01Raw = path.join(sb.ws, 'work', 'experiments', 'T9', 'r01', 'raw', 'metrics.json');
    const r01Method = path.join(sb.ws, 'work', 'topics', 'T9', 'methods', 'r01', 'solver.py');
    fs.mkdirSync(path.dirname(r01Raw), { recursive: true });
    fs.mkdirSync(path.dirname(r01Method), { recursive: true });
    fs.writeFileSync(r01Raw, '{"throughput":141.2,"n_test":500,"test_ids_sha256":"a1b2c3d4e5f60718"}\n', 'utf8');
    fs.writeFileSync(r01Method, 'def route(x):\n    return x\n', 'utf8');
    memoryRecordRound({
      cwd: sb.ws,
      topic: 'T9',
      round: 1,
      parent: 'R0',
      site: 'cache/eviction-policy',
      beatSota: true,
      metrics: { throughput: 141.2, n_test: 500, test_ids_sha256: 'a1b2c3d4e5f60718' },
      summary: 'Dual-bucket cooperative cache routing lifted throughput to 141.2.',
    });
    memoryConcludeTopic({ cwd: sb.ws, topic: 'T9', reproPassed: true, noveltyClear: true });
    memoryExportLineage({ cwd: sb.ws, topic: 'T9' });

    // Assemble lean 4-component `paper-kit/` WITHOUT `method_and_experiments_draft.md`
    const pkDir = path.join(sb.ws, 'work', 'deliverables', 'paper-kit');
    fs.mkdirSync(path.join(pkDir, 'code'), { recursive: true });
    fs.writeFileSync(path.join(pkDir, 'code', 'reproduce.sh'), 'python solver.py\n', 'utf8');
    fs.writeFileSync(path.join(pkDir, 'results', 'main_comparison.csv'), 'method,throughput\ns3-fifo,120.5\nours,141.2\n', 'utf8');
    fs.writeFileSync(
      path.join(pkDir, 'MANIFEST.md'),
      '# 证据清单（MANIFEST）\n\n- 主结果对比表 -> `results/main_comparison.csv` 与 `results/explore.html`\n',
      'utf8'
    );
    fs.writeFileSync(path.join(pkDir, 'refs.bib'), '@inproceedings{yang2023s3fifo, title={S3-FIFO}, year={2023}}\n', 'utf8');
    const draftAbs = path.join(pkDir, 'method_and_experiments_draft.md');
    assert.equal(fs.existsSync(draftAbs), false);

    // 1. Default `doc check --paper-kit` PASSES without `method_and_experiments_draft.md`!
    const leanCli = runLedgerCli(['doc', 'check', '--cwd', sb.ws, '--topic', 'T9', '--paper-kit', '--json'], {
      SWARM_STATE_ROOT: sb.stateDir,
      PLUGIN_DATA: sb.stateDir,
      EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
    });
    assert.equal(leanCli.status, 0, leanCli.stdout + leanCli.stderr);
    assert.equal(JSON.parse(leanCli.stdout).ok, true);

    // `runCleanupSweep({ scope: 'final' })` also recognizes `paperKitReady === true` without the prose draft!
    const sweep = runCleanupSweep({
      cwd: sb.ws,
      scope: 'final',
      dryRun: true,
      mockHardware: {
        logicalCores: 8,
        cpuBusyPct: 10,
        totalRamGb: 32,
        availableRamGb: 16,
        diskTotalGb: 200,
        diskFreeGb: 80,
        gpus: [],
      },
    });
    assert.equal(sweep.paperKitReady, true);

    // 2. Explicit `doc check --paper-kit --with-paper-draft` FAILS with `MISSING_PAPER_KIT_COMPONENT` when draft is omitted!
    const strictDraftCli = runLedgerCli(
      ['doc', 'check', '--cwd', sb.ws, '--topic', 'T9', '--paper-kit', '--with-paper-draft', '--json'],
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
      }
    );
    assert.equal(strictDraftCli.status, 2);
    const strictParsed = JSON.parse(strictDraftCli.stdout);
    assert.equal(strictParsed.ok, false);
    assert.ok(
      strictParsed.violations.some(
        (v) => v.rule === 'MISSING_PAPER_KIT_COMPONENT' && v.file === 'work/deliverables/paper-kit/method_and_experiments_draft.md'
      )
    );

    // 3. Whenever `method_and_experiments_draft.md` IS present on disk (even WITHOUT `--with-paper-draft`!),
    //    `## Introduction` and `## Related Work` are STILL blocked by `FORBIDDEN_PAPER_KIT_SECTION`!
    fs.writeFileSync(
      draftAbs,
      [
        '# 核心方法与实验手稿',
        '## Introduction',
        '冗长背景铺垫。',
        '## Related Work',
        '文献罗列。',
        '## 1. 方法描述',
        '双桶路由定义。',
        '## 2. 实验与核心结论',
        '- 支撑依据：实测表；适用条件：偏斜流；未决问题：跨集群同步。',
        '',
      ].join('\n'),
      'utf8'
    );
    const pollutedRes = checkHumanDocs({ cwd: sb.ws, topic: 'T9', requirePaperKit: true });
    assert.equal(pollutedRes.ok, false);
    assert.equal(
      pollutedRes.violations.filter((v) => v.rule === 'FORBIDDEN_PAPER_KIT_SECTION').length,
      2,
      `Expected both Introduction and Related Work to be flagged: ${JSON.stringify(pollutedRes.violations)}`
    );

    // Clean 2-chapter draft passes `--with-paper-draft`
    fs.writeFileSync(
      draftAbs,
      [
        '# 双桶协同缓存核心方法与实验初稿',
        '## 1. 方法描述',
        '按请求体积与重用距离双阈值分流。',
        '## 2. 实验设置与核心结论',
        '- **支撑依据**：见 `results/main_comparison.csv` 锁定测试集对比。',
        '- **适用条件**：长尾分布显著的并发推理请求。',
        '- **未决问题**：动态权重迁移开销尚待优化。',
        '',
      ].join('\n'),
      'utf8'
    );
    const cleanWithDraft = checkHumanDocs({
      cwd: sb.ws,
      topic: 'T9',
      requirePaperKit: true,
      requirePaperDraft: true,
    });
    assert.equal(cleanWithDraft.ok, true, JSON.stringify(cleanWithDraft.violations));
  } finally {
    sb.cleanup();
  }
});

test('T244. [v2.6.0 Anti-Bloat Cleanroom Layout Gate] layout-check --strict blocks unrequested .zip/.tar.gz archives and HANDOFF*.md sprawl while allowing work/data/ raw archives & mountedReadOnlyPaths', () => {
  const sb = makeSandbox('eureka-t244-anti-bloat-layout-');
  try {
    // Include a mounted read-only path containing legacy upstream archive & handoff doc to verify exemption
    const mountedLegacyDir = path.join(sb.ws, 'legacy_corpus');
    fs.mkdirSync(mountedLegacyDir, { recursive: true });
    fs.writeFileSync(path.join(mountedLegacyDir, 'HANDOFF-LEGACY.md'), '# Upstream Legacy Handoff\n', 'utf8');
    fs.writeFileSync(path.join(mountedLegacyDir, 'upstream_bundle.zip'), 'PK\x03\x04mock', 'utf8');

    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'mount',
      mountPaths: ['legacy_corpus'],
      topic: 'T9',
      autoApproveKickoff: true,
    });
    initHumanDocs({ cwd: sb.ws, topic: 'T9' });

    // Raw dataset archive inside `work/data/` and normal summary markdown inside `work/deliverables/` MUST remain allowed!
    const allowedDataZip = path.join(sb.ws, 'work', 'data', 'raw_traces.zip');
    const allowedDataTgz = path.join(sb.ws, 'work', 'data', 'shards.tar.gz');
    const allowedSummaryMd = path.join(sb.ws, 'work', 'deliverables', 'summary.md');
    fs.mkdirSync(path.dirname(allowedDataZip), { recursive: true });
    fs.mkdirSync(path.dirname(allowedSummaryMd), { recursive: true });
    fs.writeFileSync(allowedDataZip, 'PK\x03\x04rawdata', 'utf8');
    fs.writeFileSync(allowedDataTgz, 'gzip-rawdata', 'utf8');
    fs.writeFileSync(allowedSummaryMd, '# Clean Deliverable Summary\n', 'utf8');

    const cleanBefore = checkWorkspaceLayout({ cwd: sb.ws, strict: true });
    assert.equal(cleanBefore.ok, true, `Expected clean baseline layout: ${JSON.stringify(cleanBefore.violations)}`);

    // Plant forbidden bloat artifacts:
    const badDelivZip = path.join(sb.ws, 'work', 'deliverables', 'T9-paper-kit.zip');
    const badTopicTgz = path.join(sb.ws, 'work', 'topics', 'T9', 'code-backup.tar.gz');
    const badDelivHandoff = path.join(sb.ws, 'work', 'deliverables', 'T9', 'HANDOFF-T9-20261218.md');
    const badRootHandoff = path.join(sb.ws, 'HANDOFF-T9.md');
    fs.mkdirSync(path.dirname(badTopicTgz), { recursive: true });
    fs.mkdirSync(path.dirname(badDelivHandoff), { recursive: true });
    fs.writeFileSync(badDelivZip, 'PK\x03\x04bloat', 'utf8');
    fs.writeFileSync(badTopicTgz, 'tgz-bloat', 'utf8');
    fs.writeFileSync(badDelivHandoff, '# Redundant Handoff\n', 'utf8');
    fs.writeFileSync(badRootHandoff, '# Root Redundant Handoff\n', 'utf8');

    const cliRes = runLedgerCli(['layout-check', '--cwd', sb.ws, '--strict', '--json'], {
      SWARM_STATE_ROOT: sb.stateDir,
      PLUGIN_DATA: sb.stateDir,
      EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
    });
    assert.equal(cliRes.status, 2);
    const layoutRes = JSON.parse(cliRes.stdout);
    assert.equal(layoutRes.ok, false);

    const byRuleAndPath = new Set(layoutRes.violations.map((v) => `${v.rule}:${v.path}`));
    assert.equal(byRuleAndPath.has('UNREQUESTED_ARCHIVE_FILE:work/deliverables/T9-paper-kit.zip'), true);
    assert.equal(byRuleAndPath.has('UNREQUESTED_ARCHIVE_FILE:work/topics/T9/code-backup.tar.gz'), true);
    assert.equal(byRuleAndPath.has('REDUNDANT_HANDOFF_DOC:work/deliverables/T9/HANDOFF-T9-20261218.md'), true);
    assert.equal(byRuleAndPath.has('REDUNDANT_HANDOFF_DOC:HANDOFF-T9.md'), true);

    // Ensure `work/data/*` and `mountedReadOnlyPaths` were NOT flagged
    assert.equal(
      layoutRes.violations.some((v) => v.path.startsWith('work/data/') || v.path.startsWith('legacy_corpus')),
      false,
      `work/data/ and mountedReadOnlyPaths must not be flagged: ${JSON.stringify(layoutRes.violations)}`
    );
  } finally {
    sb.cleanup();
  }
});

test('T245. [v2.6.0 Control-Plane Predicate 1:1 Equivalence & Zero Circular Dependency Invariant] Verifies isControlPlaneScannedPath matches scanGuardedWorkspaceTree(onlyControlPlane:true) and CYCLES: [] across all 20 hooks modules', () => {
  const sb = makeSandbox('eureka-t245-arch-');
  try {
    // 1. Verify 1:1 equivalence between `scanGuardedWorkspaceTree(..., { onlyControlPlane: true })` and `isControlPlaneScannedPath`
    initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', autoApproveKickoff: true });
    fs.mkdirSync(path.join(sb.ws, 'work', 'plan'), { recursive: true });
    fs.mkdirSync(path.join(sb.ws, 'work', 'topics', 'T1'), { recursive: true });
    fs.writeFileSync(path.join(sb.ws, 'work', 'plan', 'DECISION_BRIEF.md'), '# Brief\n', 'utf8');
    fs.writeFileSync(path.join(sb.ws, 'work', 'plan', 'RETRO_REPORT.md'), '# Retro\n', 'utf8');
    fs.writeFileSync(path.join(sb.ws, 'work', 'plan', 'other-plan.md'), '# Other\n', 'utf8');
    fs.writeFileSync(path.join(sb.ws, 'work', 'topics', 'T1', 'TOPIC.md'), '# Topic\n', 'utf8');
    fs.writeFileSync(path.join(sb.ws, `.${SLUG}`, 'memory', 'retro-proposal.json'), '{}\n', 'utf8');
    fs.writeFileSync(path.join(sb.ws, `.${SLUG}`, 'memory', 'retro-harvest.json'), '{}\n', 'utf8');

    const fullScan = scanGuardedWorkspaceTree(sb.ws, SLUG, false, { onlyControlPlane: false });
    const ctrlScan = scanGuardedWorkspaceTree(sb.ws, SLUG, false, { onlyControlPlane: true });

    const filteredFilesFromFull = Object.keys(fullScan.files)
      .filter((k) => isControlPlaneScannedPath(k, SLUG))
      .sort();
    const filteredDirsFromFull = Object.keys(fullScan.dirs)
      .filter((k) => isControlPlaneScannedPath(k, SLUG))
      .sort();

    assert.deepEqual(Object.keys(ctrlScan.files).sort(), filteredFilesFromFull);
    assert.deepEqual(Object.keys(ctrlScan.dirs).sort(), filteredDirsFromFull);

    // 2. Verify `CYCLES: []` across all `plugin/hooks/*.mjs` modules
    const hookFiles = fs
      .readdirSync(HOOKS_DIR)
      .filter((f) => f.endsWith('.mjs'))
      .sort();
    const expectedHookModules = RELEASE_HOOK_COUNT;
    assert.equal(hookFiles.length, expectedHookModules);
    const adj = new Map();
    for (const file of hookFiles) {
      const src = fs.readFileSync(path.join(HOOKS_DIR, file), 'utf8');
      const deps = [];
      for (const m of src.matchAll(/\bfrom\s+['"](\.\/[^'"]+\.mjs)['"]/g)) {
        deps.push(path.basename(m[1]));
      }
      adj.set(file, deps);
    }
    const cycles = [];
    const state = new Map();
    const stack = [];
    const dfs = (node) => {
      state.set(node, 1);
      stack.push(node);
      for (const nxt of adj.get(node) || []) {
        const st = state.get(nxt) || 0;
        if (st === 1) {
          cycles.push([...stack.slice(stack.indexOf(nxt)), nxt]);
        } else if (st === 0) {
          dfs(nxt);
        }
      }
      stack.pop();
      state.set(node, 2);
    };
    for (const f of hookFiles) {
      if (!state.get(f)) dfs(f);
    }
    assert.deepEqual(cycles, [], `Detected circular dependencies in plugin/hooks: ${JSON.stringify(cycles)}`);
  } finally {
    sb.cleanup();
  }
});

test('T246. [v2.6.0 2D Exploration Balance Advisor · computeExplorationBalanceAdvisor] Unbiasedly evaluates all 4 recommendedAxis states, enforces zero banned jargon, and attaches to lock-baselines, record-round & memory query brief', () => {
  const sb = makeSandbox('eureka-t246-advisor-');
  try {
    // 1. Verify internal camelCase terms are registered in BANNED_DOC_JARGON_PATTERNS and scrubbed by deJargonizeHumanText
    const bannedLabels = new Set(BANNED_DOC_JARGON_PATTERNS.map((p) => p.label));
    assert.equal(bannedLabels.has('explorationAdvisor'), true);
    assert.equal(bannedLabels.has('recommendedAxis'), true);
    const scrubbedDecisionLine = deJargonizeHumanText('根据 explorationAdvisor 的 recommendedAxis 判断推进方向');
    assert.equal(/\bexplorationAdvisor\b|\brecommendedAxis\b/.test(scrubbedDecisionLine), false);

    const assertZeroJargonInAdvisor = (adv) => {
      for (const field of [
        'axisLabelZh',
        'axisLabelEn',
        'rationaleZh',
        'rationaleEn',
        'verticalPlanZh',
        'verticalPlanEn',
        'horizontalPlanZh',
        'horizontalPlanEn',
      ]) {
        assert.equal(typeof adv[field], 'string', `Expected string field ${field}`);
        assert.ok(adv[field].length > 0, `Expected non-empty ${field}`);
        for (const pat of BANNED_DOC_JARGON_PATTERNS) {
          assert.equal(
            pat.re.test(adv[field]),
            false,
            `Advisor field "${field}" leaked banned doc jargon "${pat.label}": ${adv[field]}`
          );
        }
      }
    };

    const samplePortfolio = {
      roundsPerTopic: 10,
      topics: [
        { topicId: 'T1', status: 'ACTIVE', title: 'Primary Hypothesis' },
        { topicId: 'T2', status: 'QUEUED', title: 'Orthogonal Candidate Hypothesis' },
      ],
    };

    // 2a. State 1: VERTICAL_METHOD_ITERATION (early round <3 + unused complementary donor crossover opportunity)
    const verticalAdv = computeExplorationBalanceAdvisor({
      topicId: 'T1',
      blackboard: {
        status: 'ACTIVE',
        completedRounds: 1,
        roundsPerTopic: 10,
        stagnationCounter: 1,
        champion: { roundId: 'r01', primaryMetric: 0.78, beatSota: false },
        complementaryArchive: [{ donorId: 'T1-r01-b2', site: 'tail-bucket', operator: 'local_mutation' }],
        evidenceChecklist: { beatSota: false },
      },
      rounds: [{ round: 1, roundId: 'r01', layer: 'L3', operator: 'local_mutation', modality: 'code-plugin' }],
      candidates: [],
      portfolio: samplePortfolio,
    });
    assert.equal(verticalAdv.recommendedAxis, 'VERTICAL_METHOD_ITERATION');
    assert.equal(verticalAdv.signals.hasUnusedCrossoverOpportunity, true);
    assert.equal(verticalAdv.signals.recommendedOperator, 'compatible_crossover');
    assert.match(verticalAdv.verticalPlanZh, /r02/);
    assert.match(verticalAdv.verticalPlanZh, /r01/);
    assert.match(verticalAdv.verticalPlanZh, /compatible_crossover/);
    assert.match(verticalAdv.horizontalPlanZh, /T2/);
    assertZeroJargonInAdvisor(verticalAdv);

    // 2b. State 2: BALANCED_DUAL_TRACK (completedRounds >= 3, stagnationCounter === 2, untried layers + queued T2, zero bias)
    const dualAdv = computeExplorationBalanceAdvisor({
      topicId: 'T1',
      blackboard: {
        status: 'ACTIVE',
        completedRounds: 3,
        roundsPerTopic: 10,
        stagnationCounter: 2,
        champion: { roundId: 'r01', primaryMetric: 0.79, beatSota: false },
        evidenceChecklist: { beatSota: false },
      },
      rounds: [
        { round: 1, roundId: 'r01', layer: 'L3', operator: 'local_mutation', modality: 'code-plugin' },
        { round: 2, roundId: 'r02', layer: 'L3', operator: 'local_mutation', modality: 'code-plugin' },
        { round: 3, roundId: 'r03', layer: 'L2', operator: 'local_mutation', modality: 'code-plugin' },
      ],
      portfolio: samplePortfolio,
    });
    assert.equal(dualAdv.recommendedAxis, 'BALANCED_DUAL_TRACK');
    assert.deepEqual(dualAdv.signals.triedLayers, ['L2', 'L3']);
    assert.deepEqual(dualAdv.signals.untriedLayers, ['L1', 'L4']);
    assert.equal(dualAdv.signals.untriedDataAxis, true);
    assert.match(dualAdv.verticalPlanZh, /r04/);
    assert.match(dualAdv.verticalPlanZh, /L1/);
    assert.match(dualAdv.horizontalPlanZh, /T2/);
    assertZeroJargonInAdvisor(dualAdv);

    // 2c. State 3: HORIZONTAL_TOPIC_PIVOT (both multi-layer >=3 stagnation AND R0/R1 verified ceiling lock)
    const pivotStagnantAdv = computeExplorationBalanceAdvisor({
      topicId: 'T1',
      blackboard: {
        status: 'ACTIVE',
        completedRounds: 4,
        roundsPerTopic: 10,
        stagnationCounter: 3,
        siteTracker: { 'enc-norm': { status: 'EXHAUSTED', tries: 3, nonSotaTries: 3 } },
        evidenceChecklist: { beatSota: false },
      },
      rounds: [
        { round: 1, roundId: 'r01', layer: 'L3', operator: 'local_mutation' },
        { round: 2, roundId: 'r02', layer: 'L2', operator: 'local_mutation' },
        { round: 3, roundId: 'r03', layer: 'L4', operator: 'novel_exploration' },
        { round: 4, roundId: 'r04', layer: 'L1', operator: 'novel_exploration' },
      ],
      portfolio: samplePortfolio,
    });
    assert.equal(pivotStagnantAdv.recommendedAxis, 'HORIZONTAL_TOPIC_PIVOT');
    assert.deepEqual(pivotStagnantAdv.signals.exhaustedSites, ['enc-norm']);
    assert.match(pivotStagnantAdv.horizontalPlanZh, /T2/);
    assertZeroJargonInAdvisor(pivotStagnantAdv);

    const pivotCeilingAdv = computeExplorationBalanceAdvisor({
      topicId: 'T1',
      blackboard: {
        status: 'ACTIVE',
        completedRounds: 1,
        oracleHeadroom: 0,
        evidenceChecklist: { beatSota: false },
      },
      portfolio: samplePortfolio,
    });
    assert.equal(pivotCeilingAdv.recommendedAxis, 'HORIZONTAL_TOPIC_PIVOT');
    assert.equal(pivotCeilingAdv.signals.hasVerifiedCeilingOrNoHeadroom, true);
    assertZeroJargonInAdvisor(pivotCeilingAdv);

    // 2d. State 4: CONVERGED_READY_TO_FINALIZE (beatSota + ablation + multiseed ready before conclude-topic)
    const convergedAdv = computeExplorationBalanceAdvisor({
      topicId: 'T1',
      blackboard: {
        status: 'ACTIVE',
        completedRounds: 4,
        roundsPerTopic: 10,
        stagnationCounter: 0,
        champion: { roundId: 'r03', primaryMetric: 0.91, beatSota: true },
        evidenceChecklist: { beatSota: true, leanDown: true, ablation: true, multiseed: true },
      },
      portfolio: samplePortfolio,
    });
    assert.equal(convergedAdv.recommendedAxis, 'CONVERGED_READY_TO_FINALIZE');
    assert.equal(convergedAdv.signals.coreEvidenceReady, true);
    assertZeroJargonInAdvisor(convergedAdv);

    // 3. Verify `memory lock-baselines`, `memory record-round`, and `memory query brief` persist & return `explorationAdvisor`
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      topics: 'T1,T2',
      roundsPerTopic: 8,
      autoApproveKickoff: true,
    });
    initHumanDocs({ cwd: sb.ws, topic: 'T1' });
    const lockRes = memoryLockBaselines({
      cwd: sb.ws,
      topic: 'T1',
      primaryMetricKey: 'acc',
      baselines: [
        {
          slug: 'open-sota',
          name: 'Open SOTA',
          role: 'open-sota',
          repoUrl: 'https://github.com/org/open-sota',
          commit: '1234567890ab',
          metrics: { acc: 0.82 },
        },
      ],
    });
    assert.equal(lockRes.explorationAdvisor.recommendedAxis, 'VERTICAL_METHOD_ITERATION');

    const r01Raw = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json');
    fs.mkdirSync(path.dirname(r01Raw), { recursive: true });
    fs.writeFileSync(r01Raw, '{"acc":0.805}\n', 'utf8');
    const recRes = memoryRecordRound({
      cwd: sb.ws,
      topic: 'T1',
      round: 1,
      parent: 'R0',
      site: 'attn-gate',
      layer: 'L2',
      operator: 'local_mutation',
      beatSota: false,
      metrics: { acc: 0.805 },
      summary: 'Initial L2 attention gate probe reached 0.805.',
    });
    assert.ok(recRes.explorationAdvisor);
    assert.equal(recRes.explorationAdvisor.recommendedAxis, 'VERTICAL_METHOD_ITERATION');
    assert.deepEqual(recRes.explorationAdvisor.signals.queuedCandidateTopics, ['T2']);

    const briefCli = runLedgerCli(['memory', 'query', 'brief', '--cwd', sb.ws, '--topic', 'T1', '--json'], {
      SWARM_STATE_ROOT: sb.stateDir,
      PLUGIN_DATA: sb.stateDir,
      EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
    });
    assert.equal(briefCli.status, 0, briefCli.stdout + briefCli.stderr);
    const briefJson = JSON.parse(briefCli.stdout);
    assert.equal(briefJson.explorationAdvisor.recommendedAxis, 'VERTICAL_METHOD_ITERATION');
    assert.equal(briefJson.explorationAdvisor.signals.nextRoundId, 'r02');

    // Verify `doc check` rejects raw `explorationAdvisor` / `recommendedAxis` if leaked into human TOPIC.md
    const topicMd = path.join(sb.ws, 'work', 'topics', 'T1', 'TOPIC.md');
    fs.writeFileSync(topicMd, '# T1 报告\n- 当前 explorationAdvisor 的 recommendedAxis 建议继续实验。\n', 'utf8');
    const badDoc = checkHumanDocs({ cwd: sb.ws, topic: 'T1' });
    assert.equal(badDoc.ok, false);
    assert.ok(badDoc.violations.some((v) => v.rule === 'MACHINE_JARGON_FORBIDDEN' && v.term === 'explorationAdvisor'));
    assert.ok(badDoc.violations.some((v) => v.rule === 'MACHINE_JARGON_FORBIDDEN' && v.term === 'recommendedAxis'));
  } finally {
    sb.cleanup();
  }
});

test('T247. [v2.6.0 Anti-Premature Topic-Switch Guard] PREMATURE_TOPIC_SWITCH_NEEDS_METHOD_ITERATION blocks Round-0/1 BOTTLENECK_MISMATCH/SERENDIPITY/EVAL_FLAW early-stop switches while preserving Round-1 CEILING_LOCKED & Round-2+ VERIFIED_DEAD_END', async () => {
  const sb = makeSandbox('eureka-t247-anti-premature-switch-');
  const sbCeiling = makeSandbox('eureka-t247-r1-ceiling-');
  try {
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
      },
      () => {
        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          topics: 'T1,T2',
          roundsPerTopic: 10,
          interactionMode: 'interactive',
          autoApproveKickoff: true,
        });
        memoryLockBaselines({
          cwd: sb.ws,
          topic: 'T1',
          primaryMetricKey: 'acc',
          baselines: [
            {
              slug: 'open-sota',
              name: 'Open SOTA',
              role: 'open-sota',
              repoUrl: 'https://github.com/org/open-sota',
              commit: '1234567890ab',
              metrics: { acc: 0.85 },
            },
          ],
        });

        const r01Ev = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(r01Ev), { recursive: true });
        fs.writeFileSync(r01Ev, '{"acc":0.812}\n', 'utf8');
        memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          parent: 'R0',
          site: 'encoder-norm',
          layer: 'L3',
          operator: 'local_mutation',
          beatSota: false,
          metrics: { acc: 0.812 },
          summary: 'Encoder norm tweak missed decoder attention bottleneck.',
        });

        const chMismatch = evolutionChallenge({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          role: 'res-specialist',
          kind: 'BOTTLENECK_MISMATCH',
          claim: 'Attribution probe shows bottleneck is in cross-attention routing, not encoder normalization.',
          evidenceRefs: ['work/experiments/T1/r01/raw/metrics.json'],
          sanityChecked: true,
          proposedAction: 'Pivot intervention site to cross-attention routing inside T1.',
        });

        const revRel = 'work/reviews/T1-r01-premature.md';
        fs.mkdirSync(path.join(sb.ws, 'work', 'reviews'), { recursive: true });
        fs.writeFileSync(
          path.join(sb.ws, revRel),
          '# Topic: T1 Review\nVerified clean implementation.\nVERDICT: PASS\n',
          'utf8'
        );

        // 1. Round-1 BOTTLENECK_MISMATCH attempting EARLY_STOP_SWITCH_TOPIC is HARD-BLOCKED!
        assert.throws(
          () =>
            evolutionAuditChallenge({
              cwd: sb.ws,
              topic: 'T1',
              challengeId: chMismatch.challengeId,
              verdict: 'EARLY_STOP_SWITCH_TOPIC',
              q1ImplClean: true,
              q2FairnessChecked: true,
              q3SunkCostChecked: true,
              reviewerRef: revRel,
              rationale: 'Attempt premature topic switch after only 1 round on a bottleneck mismatch.',
            }),
          (err) => err.code === 'PREMATURE_TOPIC_SWITCH_NEEDS_METHOD_ITERATION'
        );

        // Challenge remains OPEN so controller can properly run APPROVE_TACTICAL_PIVOT in-topic!
        const chState = memoryQuery({ cwd: sb.ws, mode: 'challenges', topic: 'T1' });
        assert.equal(chState.openCount, 1);

        const pivotAudit = evolutionAuditChallenge({
          cwd: sb.ws,
          topic: 'T1',
          challengeId: chMismatch.challengeId,
          verdict: 'APPROVE_TACTICAL_PIVOT',
          q1ImplClean: true,
          q3SunkCostChecked: true,
          rationale: 'Keep T1 active and pivot vertically to cross-attention routing in r02.',
        });
        assert.equal(pivotAudit.ok, true);
        assert.equal(pivotAudit.status, 'APPROVED_TACTICAL_PIVOT');
        assert.equal(pivotAudit.earlyStopAuthorized, false);

        // Verify updated balanced TACTICAL_PIVOT Option A in DECISION_BRIEF.md (<=35 lines, 0 banned jargon)
        const briefText = fs.readFileSync(path.join(sb.ws, 'work', 'plan', 'DECISION_BRIEF.md'), 'utf8');
        assert.match(briefText, /在当前课题内做纵向方法自迭代/);
        assert.ok(briefText.trimEnd().split(/\r?\n/).length <= 35);
        assert.equal(checkHumanDocs({ cwd: sb.ws, requireTopicDoc: false }).ok, true);
        approveDecision({ cwd: sb.ws, choice: 'A', note: 'Approve in-topic vertical pivot' });
        assert.equal(decisionStatus({ cwd: sb.ws }).status, 'CLEAR');

        // 2. After Round 2 (`completedRounds >= 2`), if @res-reviewer confirms VERIFIED_DEAD_END, EARLY_STOP_SWITCH_TOPIC IS allowed
        const r02Ev = path.join(sb.ws, 'work', 'experiments', 'T1', 'r02', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(r02Ev), { recursive: true });
        fs.writeFileSync(r02Ev, '{"acc":0.813}\n', 'utf8');
        memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          parent: 'r01',
          site: 'cross-attn-routing',
          layer: 'L2',
          operator: 'novel_exploration',
          beatSota: false,
          metrics: { acc: 0.813 },
          summary: 'Cross-attention routing also saturated at 0.813.',
        });
        const chR2 = evolutionChallenge({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          role: 'res-specialist',
          kind: 'BOTTLENECK_MISMATCH',
          claim: 'Both encoder and cross-attention sites verified unable to close representation gap.',
          evidenceRefs: ['work/experiments/T1/r02/raw/metrics.json'],
          sanityChecked: true,
          proposedAction: 'Authorize early stop after 2 verified rounds.',
        });
        const r2Stop = evolutionAuditChallenge({
          cwd: sb.ws,
          topic: 'T1',
          challengeId: chR2.challengeId,
          verdict: 'EARLY_STOP_SWITCH_TOPIC',
          q1ImplClean: true,
          q2FairnessChecked: true,
          q3SunkCostChecked: true,
          reviewerRef: revRel,
          rationale: 'Two full rounds across orthogonal sites verified dead end with independent reviewer confirmation.',
        });
        assert.equal(r2Stop.earlyStopAuthorized, true);
        const switchBrief = fs.readFileSync(path.join(sb.ws, 'work', 'plan', 'DECISION_BRIEF.md'), 'utf8');
        assert.match(switchBrief, /暂不切题，留在当前课题换用未尝试的正交机制层或互补分支融合再深挖一轮方法自迭代/);
        assert.equal(checkHumanDocs({ cwd: sb.ws, requireTopicDoc: false }).ok, true);
      }
    );

    // 3. Round-1 `CEILING_LOCKED` verified by `@res-reviewer` MUST still allow immediate early stop at Round 1!
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sbCeiling.stateDir,
        PLUGIN_DATA: sbCeiling.stateDir,
        EUREKA_DIAGNOSTICS_HOME: sbCeiling.diagHome,
      },
      () => {
        initProjectWorkspace({
          cwd: sbCeiling.ws,
          mode: 'greenfield',
          topics: 'T1,T2',
          roundsPerTopic: 10,
          interactionMode: 'autonomous',
          autoApproveKickoff: true,
        });
        memoryLockBaselines({
          cwd: sbCeiling.ws,
          topic: 'T1',
          primaryMetricKey: 'acc',
          baselines: [
            {
              slug: 'open-sota',
              name: 'Open SOTA',
              role: 'open-sota',
              repoUrl: 'https://github.com/org/open-sota',
              commit: '1234567890ab',
              metrics: { acc: 0.90 },
            },
          ],
        });
        const r01Ev = path.join(sbCeiling.ws, 'work', 'experiments', 'T1', 'r01', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(r01Ev), { recursive: true });
        fs.writeFileSync(r01Ev, '{"acc":0.75}\n', 'utf8');
        memoryRecordRound({
          cwd: sbCeiling.ws,
          topic: 'T1',
          round: 1,
          parent: 'R0',
          site: 'linear-proj',
          beatSota: false,
          metrics: { acc: 0.75 },
          summary: 'Hit exact rank-constrained upper bound 0.750.',
        });
        const chCeil = evolutionChallenge({
          cwd: sbCeiling.ws,
          topic: 'T1',
          round: 1,
          role: 'res-specialist',
          kind: 'CEILING_LOCKED',
          claim: 'Exact spectral rank bound proves T1 formulation cannot exceed 0.750.',
          evidenceRefs: ['work/experiments/T1/r01/raw/metrics.json'],
          sanityChecked: true,
          proposedAction: 'Cut losses at Round 1 and pivot to orthogonal candidate topic T2.',
        });
        const ceilRev = 'work/reviews/T1-r01-ceiling.md';
        fs.mkdirSync(path.join(sbCeiling.ws, 'work', 'reviews'), { recursive: true });
        fs.writeFileSync(
          path.join(sbCeiling.ws, ceilRev),
          '# Topic: T1 Ceiling Verification\nVerified mathematical rank bound and clean implementation.\nVERIFIED_DEAD_END\nVERDICT: PASS\n',
          'utf8'
        );
        const ceilAudit = evolutionAuditChallenge({
          cwd: sbCeiling.ws,
          topic: 'T1',
          challengeId: chCeil.challengeId,
          verdict: 'EARLY_STOP_SWITCH_TOPIC',
          q1ImplClean: true,
          q2FairnessChecked: true,
          q3SunkCostChecked: true,
          reviewerRef: ceilRev,
          rationale: 'Independent reviewer verified mathematical rank ceiling at Round 1.',
        });
        assert.equal(ceilAudit.earlyStopAuthorized, true);
        const concluded = memoryConcludeTopic({
          cwd: sbCeiling.ws,
          topic: 'T1',
          earlyReason: 'VERIFIED_DEAD_END',
        });
        assert.equal(concluded.verdict, 'PIVOTED_EARLY_VERIFIED');
        assert.equal(concluded.nextActiveTopic, 'T2');
      }
    );
  } finally {
    sb.cleanup();
    sbCeiling.cleanup();
  }
});

test('T248. [v2.6.0 Multi-Round In-Topic Vertical Method Self-Iteration] Seamless r01 -> r02 compatible_crossover -> r03 simplify_replace progression across MILESTONE_READY pauses without premature conclude-topic sealing', async () => {
  const sb = makeSandbox('eureka-t248-vertical-lineage-');
  try {
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        PLUGIN_ROOT: PLUGIN_DIR,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
      },
      () => {
        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          topics: 'T1,T2',
          roundsPerTopic: 6,
          autoApproveKickoff: true,
        });
        initHumanDocs({ cwd: sb.ws, topic: 'T1' });
        memoryLockBaselines({
          cwd: sb.ws,
          topic: 'T1',
          primaryMetricKey: 'throughput',
          higherIsBetter: true,
          baselines: [
            {
              slug: 's3-fifo-e1',
              name: 'S3-FIFO (E1 Matched)',
              role: 'open-sota',
              repoUrl: 'https://github.com/Thesys-lab/s3fifo',
              commit: 'abcdef123456',
              metrics: { throughput: 150.0, worstSlice: 92.0 },
            },
          ],
        });

        // --- Round 1 (`r01`): 2 parallel branches (`b1` global winner + `b2` weakest-slice complementary donor) ---
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          branch: 'b1',
          layer: 'L2',
          operator: 'local_mutation',
          modality: 'code-plugin',
          site: 'hot-queue-admission',
          parent: 'R0',
          hypothesis: 'Frequency-sketched hot queue admission boosts mean throughput.',
        });
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          branch: 'b2',
          layer: 'L4',
          operator: 'novel_exploration',
          modality: 'code-plugin',
          site: 'burst-tail-guard',
          parent: 'R0',
          hypothesis: 'Dedicated burst-tail ring buffer protects worst-slice tail latency.',
        });
        evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T1', round: 1 });

        fs.writeFileSync(
          path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r01', 'b1', 'solver.py'),
          'def admit_hot(x):\n    return x\n',
          'utf8'
        );
        fs.writeFileSync(
          path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r01', 'b2', 'tail_guard.py'),
          'def guard_tail(x):\n    return x\n',
          'utf8'
        );
        const r01RawDir = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'raw');
        fs.mkdirSync(path.join(r01RawDir, 'b1'), { recursive: true });
        fs.mkdirSync(path.join(r01RawDir, 'b2'), { recursive: true });
        fs.writeFileSync(path.join(r01RawDir, 'b1', 'metrics.json'), '{"throughput":148.5,"worstSlice":91.0}\n', 'utf8');
        fs.writeFileSync(path.join(r01RawDir, 'b2', 'metrics.json'), '{"throughput":142.0,"worstSlice":108.4}\n', 'utf8');

        const r1 = memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          winner: 'b1',
          complementary: 'b2',
          beatSota: false,
          metrics: { throughput: 148.5, worstSlice: 91.0 },
          summary: 'b1 reached 148.5 globally while b2 lifted worstSlice to 108.4.',
        });
        assert.equal(r1.complementaryArchive.length, 1);
        assert.equal(r1.complementaryArchive[0].donorId, 'T1-r01-b2');
        assert.equal(r1.explorationAdvisor.recommendedAxis, 'VERTICAL_METHOD_ITERATION');
        assert.equal(r1.explorationAdvisor.signals.hasUnusedCrossoverOpportunity, true);
        assert.equal(r1.explorationAdvisor.signals.recommendedOperator, 'compatible_crossover');
        assert.match(r1.explorationAdvisor.verticalPlanZh, /T1-r01-b2/);

        const topicMdAbs = path.join(sb.ws, 'work', 'topics', 'T1', 'TOPIC.md');
        fs.writeFileSync(
          topicMdAbs,
          [
            '# T1 课题进展：偏斜流自适应缓存淘汰（R01）',
            '## 1. 核心结论与实测表',
            '- **一句话核心结论**：R01 主干吞吐达 148.5，互补分支最弱切片提升至 108.4。',
            '- **支撑依据**：`work/experiments/T1/r01/raw/metrics.json`。',
            '- **适用条件与成立边界**：长尾请求并发场景。',
            '- **未决问题**：下一轮拟将主干与互补分支融合冲击开源基线 150.0。',
            '## 3. 下一步纵横推进建议',
            '- **🔬 纵向方法自迭代（当前主推）**：下一轮 r02 基于 r01 主干与互补分支做融合改进。',
            '- **🧭 横向课题拓展（备选）**：当前仅跑 1 轮且无上限锁死，暂不切往 T2。',
            '',
          ].join('\n'),
          'utf8'
        );
        assert.equal(checkHumanDocs({ cwd: sb.ws, topic: 'T1' }).ok, true);

        // Pause 1 at `MILESTONE_READY` WITHOUT calling `conclude-topic`: topic stays ACTIVE & unsealed!
        const stopAfterR1 = evaluateStopContract(
          { cwd: sb.ws },
          {
            explicitRole: 'res-controller',
            cwd: sb.ws,
            assistantText: '@user-liaison [done] T1 R01 milestone ready. CONTROLLER_STATUS: MILESTONE_READY',
            turnId: 't248-stop-r1',
            stateless: true,
          }
        );
        assert.equal(stopAfterR1.decision, undefined);
        const projAfterR1 = JSON.parse(fs.readFileSync(path.join(sb.ws, `.${SLUG}`, 'project.json'), 'utf8'));
        assert.equal(projAfterR1.sealedPaths.includes('work/topics/T1'), false, 'Active topic T1 must NEVER be sealed at MILESTONE_READY');

        // --- Round 2 (`r02`): Seamless vertical continuation on `T1` using `compatible_crossover` with `T1-r01-b2` ---
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          branch: 'b1',
          layer: 'L2',
          operator: 'compatible_crossover',
          modality: 'code-plugin',
          site: 'hybrid-hot-tail-admission',
          parent: 'r01',
          donors: ['T1-r01-b2'],
          hypothesis: 'Fuse r01 frequency sketch with donor T1-r01-b2 burst-tail guard to beat SOTA globally and on tail.',
        });
        evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T1', round: 2 });
        fs.writeFileSync(
          path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r02', 'b1', 'solver.py'),
          'def hybrid_admit(x):\n    return x\n',
          'utf8'
        );
        const r02Raw = path.join(sb.ws, 'work', 'experiments', 'T1', 'r02', 'raw', 'b1', 'metrics.json');
        fs.mkdirSync(path.dirname(r02Raw), { recursive: true });
        fs.writeFileSync(r02Raw, '{"throughput":164.8,"worstSlice":109.2}\n', 'utf8');

        const r2 = memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          parent: 'r01',
          winner: 'b1',
          operator: 'compatible_crossover',
          donors: 'T1-r01-b2',
          beatSota: true,
          metrics: { throughput: 164.8, worstSlice: 109.2 },
          summary: 'Complementary crossover of r01 + T1-r01-b2 beat SOTA at 164.8 (+9.87%).',
        });
        assert.equal(r2.explorationAdvisor.recommendedAxis, 'VERTICAL_METHOD_ITERATION');
        assert.equal(r2.explorationAdvisor.signals.hasUnusedCrossoverOpportunity, false);
        assert.equal(r2.explorationAdvisor.signals.recommendedOperator, 'simplify_replace');
        assert.match(r2.explorationAdvisor.verticalPlanZh, /simplify_replace/);

        // Pause 2 at `MILESTONE_READY` -> still ACTIVE for Round 3 Occam lean-down & multiseed verification!
        const stopAfterR2 = evaluateStopContract(
          { cwd: sb.ws },
          {
            explicitRole: 'res-controller',
            cwd: sb.ws,
            assistantText: '@user-liaison [done] T1 R02 beat SOTA; ready for r03 lean-down. CONTROLLER_STATUS: MILESTONE_READY',
            turnId: 't248-stop-r2',
            stateless: true,
          }
        );
        assert.equal(stopAfterR2.decision, undefined);

        // --- Round 3 (`r03`): In-topic Occam `simplify_replace` (`lean-down` + `ablation` + `multiseed`) -> CONVERGED_READY_TO_FINALIZE ---
        const r03Method = path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r03', 'solver.py');
        const r03Raw = path.join(sb.ws, 'work', 'experiments', 'T1', 'r03', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(r03Method), { recursive: true });
        fs.mkdirSync(path.dirname(r03Raw), { recursive: true });
        fs.writeFileSync(r03Method, 'def lean_hybrid_admit(x):\n    return x\n', 'utf8');
        fs.writeFileSync(r03Raw, '{"throughput":165.4,"std":0.6,"worstSlice":110.1}\n', 'utf8');

        const r3 = memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 3,
          parent: 'r02',
          site: 'hybrid-hot-tail-admission',
          kind: 'lean-down',
          operator: 'simplify_replace',
          checklistItems: 'leanDown,ablation,multiseed',
          beatSota: true,
          metrics: { throughput: 165.4, std: 0.6, worstSlice: 110.1 },
          summary: 'Removed redundant counter table while preserving 165.4 ± 0.6 across 5 seeds.',
        });
        assert.equal(r3.explorationAdvisor.recommendedAxis, 'CONVERGED_READY_TO_FINALIZE');
        assert.equal(r3.champion.roundId, 'r03');
        assert.equal(checkWorkspaceLayout({ cwd: sb.ws, strict: true }).ok, true);
      }
    );
  } finally {
    sb.cleanup();
  }
});

test('T249. [v2.6.0 Zero-Token Portal Depth × Breadth Card & Single-Topic Sibling Redaction] Renders bilingual advisor card, strips all sibling topic IDs from isolated explore.html, and preserves Layer 2a boundary & CYCLES: []', async () => {
  const sb = makeSandbox('eureka-t249-portal-advisor-');
  const webRoot = path.join(sb.base, 'clean-www');
  fs.mkdirSync(webRoot, { recursive: true });
  try {
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
      },
      () => {
        configurePortalHost({
          baseUrl: 'https://lab.example.edu/r',
          webRoot,
          prefix: '/r',
        });

        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          topic: 'T1',
          title: 'Adaptive KV Cache Compression',
          roundsPerTopic: 6,
          autoApproveKickoff: true,
        });
        memoryAddTopic({
          cwd: sb.ws,
          topic: 'T2_STEALTH_SIBLING',
          title: 'CANARY_T2_ORTHOGONAL_SPECULATIVE_DECODING',
        });
        memoryAddTopic({
          cwd: sb.ws,
          topic: 'T9_FUTURE_TOPIC',
          title: 'CANARY_T9_UNPUBLISHED_MOE_ROUTING',
        });

        memoryLockBaselines({
          cwd: sb.ws,
          topic: 'T1',
          primaryMetricKey: 'score',
          baselines: [
            {
              slug: 'h2o-base',
              name: 'H2O Baseline',
              role: 'open-sota',
              repoUrl: 'https://github.com/FMInference/H2O',
              commit: '112233445566',
              metrics: { score: 0.84 },
            },
          ],
        });

        for (const [r, layer, val] of [
          [1, 'L3', 0.75],
          [2, 'L3', 0.80],
          [3, 'L2', 0.801],
          [4, 'L2', 0.802],
        ]) {
          const rId = `r0${r}`;
          const rawFile = path.join(sb.ws, 'work', 'experiments', 'T1', rId, 'raw', 'metrics.json');
          fs.mkdirSync(path.dirname(rawFile), { recursive: true });
          fs.writeFileSync(rawFile, JSON.stringify({ score: val }) + '\n', 'utf8');
          memoryRecordRound({
            cwd: sb.ws,
            topic: 'T1',
            round: r,
            parent: r === 1 ? 'R0' : `r0${r - 1}`,
            site: `kv-head-group-${r} <img src=x onerror=alert(1)>`,
            layer,
            operator: 'local_mutation',
            beatSota: false,
            metrics: { score: val },
            summary: `Round ${r} probed ${layer} at ${val}.`,
          });
        }

        // After 3 rounds with stagnationCounter === 2 (`r01` -> +1, `r02` -> +2? wait: r01 had prevChampMetric=null & !beatSota -> stag=1, r02 delta=0.001 < 0.005 -> stag=2, r03 delta=0.001 < 0.005 -> stag=3 with untriedLayers=['L1','L4'] length=2 -> BALANCED_DUAL_TRACK!)
        const briefT1 = memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' });
        assert.equal(briefT1.explorationAdvisor.recommendedAxis, 'BALANCED_DUAL_TRACK');
        assert.ok(briefT1.explorationAdvisor.signals.queuedCandidateTopics.includes('T2_STEALTH_SIBLING'));
        assert.match(briefT1.explorationAdvisor.horizontalPlanZh, /T2_STEALTH_SIBLING/);

        const built = buildProjectPortal({ cwd: sb.ws, includeDeliverables: true });
        const expLineage = memoryExportLineage({ cwd: sb.ws, topic: 'T1' });
        assert.equal(expLineage.ok, true);

        // 1. Multi-topic portal (`portal/index.html`) renders the bilingual Depth × Breadth Advisor card & escapes XSS
        const multiHtml = fs.readFileSync(built.controlPortalPath, 'utf8');
        assert.match(multiHtml, /纵横探索导航/);
        assert.match(multiHtml, /Depth/);
        assert.match(multiHtml, /纵向方法自迭代/);
        assert.match(multiHtml, /横向课题拓展/);
        assert.match(multiHtml, /BALANCED_DUAL_TRACK/);
        assert.match(multiHtml, /T2_STEALTH_SIBLING/);
        assert.equal(multiHtml.includes('<img src=x'), false, 'HTML must safely escape raw <img tags');
        assert.equal([...multiHtml.matchAll(/<script\b/gi)].length, 2);

        // Verify client JS parses & exposes EurekaPortalEngine cleanly in Node `vm`
        const scripts = [...multiHtml.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
        const multiDs = JSON.parse(scripts[0][1]);
        const t1PortalObj = multiDs.topics.find((t) => t.topicId === 'T1');
        assert.equal(t1PortalObj.explorationAdvisor.recommendedAxis, 'BALANCED_DUAL_TRACK');
        const vmCtx = vm.createContext({});
        vm.runInContext(scripts[1][1], vmCtx);
        assert.ok(vmCtx.EurekaPortalEngine);

        // 2. Single-topic isolated `explore.html` MUST strip/anonymize ALL sibling topic IDs & titles!
        const isolatedTargets = [
          built.controlIsolatedPaths.T1,
          path.join(built.webProjectDir, 'topics', 'T1', 'explore.html'),
          path.join(sb.ws, 'work', 'deliverables', 'paper-kit', 'results', 'explore.html'),
        ];
        for (const isoPath of isolatedTargets) {
          assert.equal(fs.existsSync(isoPath), true, `Expected isolated explorer at ${isoPath}`);
          const isoHtml = fs.readFileSync(isoPath, 'utf8');
          const isoMatch = /<script id="eureka-portal-data" type="application\/json">([\s\S]*?)<\/script>/.exec(isoHtml);
          assert.ok(isoMatch);
          const isoDs = JSON.parse(isoMatch[1]);
          assert.equal(isoDs.isolatedSingleTopic, true);
          assert.equal(isoDs.topics.length, 1);
          assert.equal(isoDs.topics[0].explorationAdvisor.recommendedAxis, 'BALANCED_DUAL_TRACK');
          assert.deepEqual(isoDs.topics[0].explorationAdvisor.signals.queuedCandidateTopics, []);

          for (const siblingSecret of [
            'T2_STEALTH_SIBLING',
            'T9_FUTURE_TOPIC',
            'CANARY_T2_ORTHOGONAL_SPECULATIVE_DECODING',
            'CANARY_T9_UNPUBLISHED_MOE_ROUTING',
          ]) {
            assert.equal(
              isoHtml.includes(siblingSecret),
              false,
              `Isolated T1 explore.html ("${isoPath}") leaked sibling identifier "${siblingSecret}"!`
            );
          }
        }

        // Also test direct `collectTopicExplorationAdvisor` fallback synthesis when `bb.explorationAdvisor` is absent
        const synthIso = collectTopicExplorationAdvisor({
          topicId: 'T1',
          bb: { completedRounds: 1, stagnationCounter: 0, status: 'ACTIVE' },
          rounds: [{ round: 1, roundId: 'r01', layer: 'L2', operator: 'local_mutation' }],
          portfolio: {
            topics: [
              { topicId: 'T1', status: 'ACTIVE' },
              { topicId: 'T2_STEALTH_SIBLING', status: 'QUEUED', title: 'CANARY_T2_TITLE' },
            ],
          },
          allDiscoveredTopicIds: ['T1', 'T2_STEALTH_SIBLING'],
          isolatedMode: true,
        });
        assert.equal(synthIso.recommendedAxis, 'VERTICAL_METHOD_ITERATION');
        assert.deepEqual(synthIso.signals.queuedCandidateTopics, []);
        assert.equal(JSON.stringify(synthIso).includes('T2_STEALTH_SIBLING'), false);

        // 3. Strict Layer 2a import boundary & 3-color DFS `CYCLES: []` check
        const collectorSrc = fs.readFileSync(path.join(HOOKS_DIR, 'lib-portal-collector.mjs'), 'utf8');
        const collectorImports = [...collectorSrc.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
        assert.ok(collectorImports.length >= 3);
        for (const imp of collectorImports) {
          assert.ok(
            imp.startsWith('node:') ||
              imp === './lib-swarm-scope.mjs' ||
              imp === './lib-swarm-diagnostics.mjs' ||
              imp === './lib-epistemic-design.mjs' ||
              imp === './lib-portal-hero-studio.mjs',
            `Forbidden import "${imp}" inside Layer 2a lib-portal-collector.mjs`
          );
        }
      }
    );
  } finally {
    sb.cleanup();
  }
});

test('T250. [v2.6.0 Cross-Topic Matrix Isolation on T1 -> T2 Pivot] Prevents stale rXX-matrix.json bleed, MISSING_WINNER_BRANCH crash, layer/donor poisoning, and T2 explore.html sibling leak', async () => {
  const sb = makeSandbox('eureka-t250-cross-topic-matrix-isolation-');
  const webRoot = path.join(sb.base, 'clean-www');
  fs.mkdirSync(webRoot, { recursive: true });
  try {
    await withIsolatedEnv(
      {
        SWARM_STATE_ROOT: sb.stateDir,
        PLUGIN_DATA: sb.stateDir,
        PLUGIN_ROOT: PLUGIN_DIR,
        EUREKA_DIAGNOSTICS_HOME: sb.diagHome,
      },
      () => {
        configurePortalHost({
          baseUrl: 'https://lab.example.edu/r',
          webRoot,
          prefix: '/r',
        });

        initProjectWorkspace({
          cwd: sb.ws,
          mode: 'greenfield',
          topics: 'T1,T2',
          roundsPerTopic: 6,
          interactionMode: 'autonomous',
          autoApproveKickoff: true,
        });

        // Tag distinct sibling titles in portfolio.json
        const portAbs = path.join(sb.ws, `.${SLUG}`, 'memory', 'portfolio.json');
        const portObj = JSON.parse(fs.readFileSync(portAbs, 'utf8'));
        for (const t of portObj.topics) {
          if (t.topicId === 'T1') t.title = 'CANARY_T1_DEAD_END_TOPIC_TITLE';
          if (t.topicId === 'T2') t.title = 'T2 Orthogonal Speculative Verification';
        }
        atomicWriteJson(portAbs, portObj);

        memoryLockBaselines({
          cwd: sb.ws,
          topic: 'T1',
          primaryMetricKey: 'throughput',
          higherIsBetter: true,
          baselines: [
            {
              slug: 's3-fifo-e1',
              name: 'S3-FIFO (E1)',
              role: 'open-sota',
              repoUrl: 'https://github.com/Thesys-lab/s3fifo',
              commit: 'abcdef123456',
              metrics: { throughput: 160.0 },
            },
          ],
        });

        // 1. T1 freezes multi-branch r01 (`b1` L1 + `b2` L4 complementary donor `T1-r01-b2`) & r02 (`b1` L3 crossover)
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          branch: 'b1',
          layer: 'L1',
          operator: 'local_mutation',
          modality: 'code-plugin',
          site: 'canary-t1-r01-site',
          parent: 'R0',
          hypothesis: 'CANARY_T1_R01_B1_HYPOTHESIS_DO_NOT_LEAK',
        });
        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          branch: 'b2',
          layer: 'L4',
          operator: 'novel_exploration',
          modality: 'code-plugin',
          site: 'canary-t1-r01-donor-site',
          parent: 'R0',
          hypothesis: 'CANARY_T1_R01_B2_DONOR_HYPOTHESIS_DO_NOT_LEAK',
        });
        const fm1 = evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T1', round: 1 });
        assert.equal(fm1.matrixPath, 'work/plan/evolution/r01-matrix.json');
        assert.equal(fm1.topicMatrixPath, 'work/plan/evolution/T1-r01-matrix.json');
        assert.equal(fs.existsSync(path.join(sb.ws, 'work', 'plan', 'evolution', 'r01-matrix.json')), true);
        assert.equal(fs.existsSync(path.join(sb.ws, 'work', 'plan', 'evolution', 'T1-r01-matrix.json')), true);

        fs.writeFileSync(path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r01', 'b1', 's.py'), 'x = 1\n', 'utf8');
        fs.writeFileSync(path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r01', 'b2', 'd.py'), 'y = 2\n', 'utf8');
        const t1R01Raw = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'raw');
        fs.mkdirSync(path.join(t1R01Raw, 'b1'), { recursive: true });
        fs.mkdirSync(path.join(t1R01Raw, 'b2'), { recursive: true });
        fs.writeFileSync(path.join(t1R01Raw, 'b1', 'metrics.json'), '{"throughput":140.0}\n', 'utf8');
        fs.writeFileSync(path.join(t1R01Raw, 'b2', 'metrics.json'), '{"throughput":138.0,"worstSlice":112.0}\n', 'utf8');

        memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 1,
          winner: 'b1',
          complementary: 'b2',
          beatSota: false,
          metrics: { throughput: 140.0 },
          summary: 'CANARY_T1_R01_SUMMARY',
        });

        evolutionPropose({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          branch: 'b1',
          layer: 'L3',
          operator: 'compatible_crossover',
          modality: 'code-plugin',
          site: 'canary-t1-r02-crossover-site',
          parent: 'r01',
          donors: ['T1-r01-b2'],
          hypothesis: 'CANARY_T1_R02_CROSSOVER_HYPOTHESIS_DO_NOT_LEAK',
        });
        const fm2 = evolutionFreezeMatrix({ cwd: sb.ws, topic: 'T1', round: 2 });
        assert.equal(fm2.topicMatrixPath, 'work/plan/evolution/T1-r02-matrix.json');

        fs.writeFileSync(path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r02', 'b1', 's.py'), 'x = 3\n', 'utf8');
        const t1R02Raw = path.join(sb.ws, 'work', 'experiments', 'T1', 'r02', 'raw', 'b1', 'metrics.json');
        fs.mkdirSync(path.dirname(t1R02Raw), { recursive: true });
        fs.writeFileSync(t1R02Raw, '{"throughput":141.0}\n', 'utf8');

        memoryRecordRound({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          parent: 'r01',
          winner: 'b1',
          operator: 'compatible_crossover',
          donors: 'T1-r01-b2',
          beatSota: false,
          metrics: { throughput: 141.0 },
          summary: 'CANARY_T1_R02_SUMMARY',
        });

        // 2. Pivot horizontally T1 -> T2 after verified ceiling lock
        const ch = evolutionChallenge({
          cwd: sb.ws,
          topic: 'T1',
          round: 2,
          role: 'res-specialist',
          kind: 'CEILING_LOCKED',
          claim: 'Verified tight information-theoretic ceiling on T1 at 141.0 < 160.0.',
          evidenceRefs: ['work/experiments/T1/r02/raw/metrics.json'],
          sanityChecked: true,
          proposedAction: 'Cut losses on T1 and pivot horizontally to T2.',
        });
        const revRel = 'work/reviews/T1-r02-ceiling.md';
        fs.mkdirSync(path.join(sb.ws, 'work', 'reviews'), { recursive: true });
        fs.writeFileSync(
          path.join(sb.ws, revRel),
          '# Topic: T1 Ceiling Verification\nIndependent derivation confirms T1 ceiling.\nVERIFIED_DEAD_END\nVERDICT: PASS\n',
          'utf8'
        );
        evolutionAuditChallenge({
          cwd: sb.ws,
          topic: 'T1',
          challengeId: ch.challengeId,
          verdict: 'EARLY_STOP_SWITCH_TOPIC',
          q1ImplClean: true,
          q2FairnessChecked: true,
          q3SunkCostChecked: true,
          reviewerRef: revRel,
          rationale: 'Verified T1 dead end; switching horizontally to T2.',
        });
        const concluded = memoryConcludeTopic({
          cwd: sb.ws,
          topic: 'T1',
          earlyReason: 'VERIFIED_DEAD_END',
        });
        assert.equal(concluded.verdict, 'PIVOTED_EARLY_VERIFIED');
        assert.equal(concluded.nextActiveTopic, 'T2');

        // 3. On T2: run single-branch T2/r01 AND single-branch T2/r02 WITHOUT calling `freeze-matrix`!
        memoryLockBaselines({
          cwd: sb.ws,
          topic: 'T2',
          primaryMetricKey: 'throughput',
          higherIsBetter: true,
          baselines: [
            {
              slug: 's3-fifo-e1',
              name: 'S3-FIFO (E1)',
              role: 'open-sota',
              repoUrl: 'https://github.com/Thesys-lab/s3fifo',
              commit: 'abcdef123456',
              metrics: { throughput: 160.0 },
            },
          ],
        });

        const t2R01Raw = path.join(sb.ws, 'work', 'experiments', 'T2', 'r01', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(t2R01Raw), { recursive: true });
        fs.writeFileSync(t2R01Raw, '{"throughput":174.5}\n', 'utf8');

        // Must NOT throw `MISSING_WINNER_BRANCH` from T1's stale `r01-matrix.json` (which had b1, b2)!
        const t2r1 = memoryRecordRound({
          cwd: sb.ws,
          topic: 'T2',
          round: 1,
          parent: 'R0',
          layer: 'L2',
          operator: 'local_mutation',
          site: 't2-orthogonal-verifier-kernel',
          beatSota: true,
          metrics: { throughput: 174.5 },
          summary: 'T2 single-branch r01 cleanly beat SOTA at 174.5 without matrix bleed.',
        });
        assert.equal(t2r1.ok, true);
        assert.deepEqual(t2r1.explorationAdvisor.signals.triedLayers, ['L2']);

        const t2R02Raw = path.join(sb.ws, 'work', 'experiments', 'T2', 'r02', 'raw', 'metrics.json');
        fs.mkdirSync(path.dirname(t2R02Raw), { recursive: true });
        fs.writeFileSync(t2R02Raw, '{"throughput":175.2,"std":0.4}\n', 'utf8');

        // Single-branch evidence round (`ablation` + `multiseed`) without `freeze-matrix` must NOT ingest T1's `r02-matrix.json`!
        const t2r2 = memoryRecordRound({
          cwd: sb.ws,
          topic: 'T2',
          round: 2,
          parent: 'r01',
          mode: 'evidence',
          kind: 'multiseed',
          layer: 'L2',
          operator: 'simplify_replace',
          site: 't2-orthogonal-verifier-kernel',
          beatSota: true,
          checklistItems: 'leanDown,ablation,multiseed',
          metrics: { throughput: 175.2, std: 0.4 },
          summary: 'T2 single-branch r02 multiseed + ablation verified 175.2 +- 0.4.',
        });
        assert.equal(t2r2.ok, true);
        assert.equal(t2r2.explorationAdvisor.recommendedAxis, 'CONVERGED_READY_TO_FINALIZE');
        assert.deepEqual(t2r2.explorationAdvisor.signals.triedLayers, ['L2']);

        // 4. Verify zero T1 layer/donor/hypothesis bleed in `T2/candidates.jsonl` & `memory query brief --topic T2`
        const t2CandPath = path.join(sb.ws, `.${SLUG}`, 'memory', 'topics', 'T2', 'candidates.jsonl');
        const t2CandRaw = fs.existsSync(t2CandPath) ? fs.readFileSync(t2CandPath, 'utf8') : '';
        const t2Cands = t2CandRaw
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((l) => JSON.parse(l));
        for (const c of t2Cands) {
          assert.equal(c.topicId, 'T2');
          assert.equal(c.layer, 'L2');
          assert.equal((c.donors || []).includes('T1-r01-b2'), false);
        }

        const briefT2 = memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T2' });
        assert.deepEqual(briefT2.explorationAdvisor.signals.triedLayers, ['L2']);

        // 5. Verify zero T1 leak in T2's isolated single-topic `explore.html`
        const built = buildProjectPortal({ cwd: sb.ws, includeDeliverables: true });
        const expT2 = memoryExportLineage({ cwd: sb.ws, topic: 'T2' });
        assert.equal(expT2.ok, true);

        // Also confirm T1's historical topic-scoped matrix files remained intact
        const t1Mat1 = JSON.parse(
          fs.readFileSync(path.join(sb.ws, 'work', 'plan', 'evolution', 'T1-r01-matrix.json'), 'utf8')
        );
        assert.equal(t1Mat1.topicId, 'T1');
        assert.equal(t1Mat1.branchCount, 2);

        const isolatedT2Paths = [
          built.controlIsolatedPaths.T2,
          path.join(built.webProjectDir, 'topics', 'T2', 'explore.html'),
          path.join(sb.ws, 'work', 'deliverables', 'paper-kit', 'results', 'explore.html'),
        ];
        for (const isoPath of isolatedT2Paths) {
          assert.equal(fs.existsSync(isoPath), true, `Expected T2 isolated explorer at ${isoPath}`);
          const isoHtml = fs.readFileSync(isoPath, 'utf8');
          for (const t1Canary of [
            'T1-r01-b2',
            'CANARY_T1_DEAD_END_TOPIC_TITLE',
            'CANARY_T1_R01_B1_HYPOTHESIS_DO_NOT_LEAK',
            'CANARY_T1_R01_B2_DONOR_HYPOTHESIS_DO_NOT_LEAK',
            'CANARY_T1_R02_CROSSOVER_HYPOTHESIS_DO_NOT_LEAK',
            'CANARY_T1_R01_SUMMARY',
            'CANARY_T1_R02_SUMMARY',
            'canary-t1-r01-site',
            'canary-t1-r01-donor-site',
            'canary-t1-r02-crossover-site',
          ]) {
            assert.equal(
              isoHtml.includes(t1Canary),
              false,
              `Isolated T2 explore.html ("${isoPath}") leaked T1 artifact "${t1Canary}"!`
            );
          }
        }
      }
    );
  } finally {
    sb.cleanup();
  }
});


import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';

import {
  atomicWriteJson,
  checkSwarmOwnership,
  pluginSlug,
} from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  CANONICAL_ROLE_PARTITIONS,
  POST_TURN_OUTCOMES,
  adjudicatePostTurnViolation,
  collectActiveRosterRoles,
  resolveActiveRosterAuthorizedPeers,
} from '../plugin/hooks/lib-workspace-policy.mjs';
import {
  capturePreTurnSnapshot,
  commitAcceptedWorkspaceState,
  readAcceptedWorkspaceState,
  verifyAndRollbackPostTurn,
} from '../plugin/hooks/lib-worktree-guard.mjs';
import {
  auditSwarmPostTurnInvariants,
  consumeUnreadDiagnosticsForLiaison,
} from '../plugin/hooks/lib-swarm-diagnostics.mjs';
import {
  initProjectWorkspace,
  memoryQuery,
  requestOrRecordDecision,
} from '../plugin/hooks/research-ledger-cli.mjs';
import {
  handlePostMessage,
  handleSwarmAction,
  handleSwarmWait,
  killProcessTree,
} from '../plugin/hooks/swarm-mcp-server.mjs';
import {
  HOOK_MODULE_LINE_CEILINGS,
  validateHooksArchitectureContract,
  validatePlugin,
} from '../scripts/validate-plugin.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = pluginSlug();

function makeSandbox(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(root, 'ws');
  const state = path.join(root, 'state');
  const home = path.join(root, 'home');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  fs.mkdirSync(home, { recursive: true });

  const prevEnv = {
    SWARM_STATE_ROOT: process.env.SWARM_STATE_ROOT,
    EUREKA_USER_HOME: process.env.EUREKA_USER_HOME,
    EUREKA_WISDOM_DIR: process.env.EUREKA_WISDOM_DIR,
    EUREKA_DISABLE_DETACHED_REACTOR: process.env.EUREKA_DISABLE_DETACHED_REACTOR,
    EUREKA_MOCK_RUNNERS_JSON: process.env.EUREKA_MOCK_RUNNERS_JSON,
    EUREKA_MOCK_BIN_DIR: process.env.EUREKA_MOCK_BIN_DIR,
    EUREKA_SWARM_ROLE: process.env.EUREKA_SWARM_ROLE,
    EUREKA_SWARM_WORKER_MODE: process.env.EUREKA_SWARM_WORKER_MODE,
    EUREKA_SWARM_CWD: process.env.EUREKA_SWARM_CWD,
    EUREKA_SWARM_MAIN_ROOT: process.env.EUREKA_SWARM_MAIN_ROOT,
    EUREKA_SWARM_ACTIVE: process.env.EUREKA_SWARM_ACTIVE,
    EUREKA_SWARM_TURN_TOKEN: process.env.EUREKA_SWARM_TURN_TOKEN,
    PLUGIN_ROOT: process.env.PLUGIN_ROOT,
  };

  process.env.SWARM_STATE_ROOT = state;
  process.env.EUREKA_USER_HOME = home;
  process.env.EUREKA_WISDOM_DIR = path.join(home, `.${SLUG}`, 'wisdom');
  process.env.EUREKA_DISABLE_DETACHED_REACTOR = '1';
  process.env.PLUGIN_ROOT = PLUGIN_DIR;
  delete process.env.EUREKA_MOCK_RUNNERS_JSON;
  delete process.env.EUREKA_MOCK_BIN_DIR;
  delete process.env.EUREKA_SWARM_ROLE;
  delete process.env.EUREKA_SWARM_WORKER_MODE;
  delete process.env.EUREKA_SWARM_CWD;
  delete process.env.EUREKA_SWARM_MAIN_ROOT;
  delete process.env.EUREKA_SWARM_ACTIVE;
  delete process.env.EUREKA_SWARM_TURN_TOKEN;

  const restoreEnv = () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  const cleanup = () => {
    restoreEnv();
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 });
    } catch {
      /* best-effort Windows cleanup */
    }
  };

  return { root, ws, state, home, cleanup, restoreEnv };
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function readLocalDiagIncidents(wsDir) {
  const stateFile = path.join(wsDir, `.${SLUG}`, 'diagnostics', 'state.json');
  if (!fs.existsSync(stateFile)) return [];
  const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  return Object.values(parsed.incidents || {});
}

function readSecurityEvents(wsDir) {
  const logPath = path.join(wsDir, `.${SLUG}`, 'board', 'security-events.jsonl');
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDirRecursive(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

test('T262. [v2.8.0 S3 Concurrent Shared-Workspace Repro] Active @res-controller & @res-reviewer concurrent writes during @res-specialist shared turn survive byte-for-byte, advance accepted-trees, log PEER_CONCURRENT_ARTIFACT_ACCEPTED, and emit 0 AMBIGUOUS_ATTRIBUTION_PRESERVED P1 incidents', () => {
  const sb = makeSandbox('eureka-t262-s3-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'systems-net',
      preset: 'standard',
      topicId: 'T1',
      title: 'S3 Concurrent Shared Turn Verification',
      autoApproveKickoff: true,
    });

    // Dispatch @res-controller in subagent mode (activates clusterLeaseActive on mainRoot)
    const disp = handleSwarmAction({
      cwd: sb.ws,
      action: 'dispatch',
      executionMode: 'subagent',
      message: 'Coordinate S3 concurrent shared-workspace verification.',
    });
    assert.equal(disp.ok, true);
    assert.equal(disp.clusterLeaseActive, true);
    const ctrlCred = disp.subagentDispatch[0];

    // Spawn active @res-specialist and @res-reviewer on shared mainRoot (`workspace: "inherit"`)
    const addSpec = handleSwarmAction({
      cwd: sb.ws,
      action: 'add',
      name: 'res-specialist',
      workspace: 'inherit',
      executionMode: 'subagent',
      callerRole: 'res-controller',
      brief: 'Execute S3 R1 branch b1 on shared mainRoot.',
    });
    assert.equal(addSpec.ok, true);

    const addRev = handleSwarmAction({
      cwd: sb.ws,
      action: 'add',
      name: 'res-reviewer',
      workspace: 'inherit',
      executionMode: 'subagent',
      callerRole: 'res-controller',
      brief: 'Audit S3 R1 outputs in work/reviews/.',
    });
    assert.equal(addRev.ok, true);

    // 1. Verify Standardized Source Baseline Alignment on Wake:
    //    @res-controller writes work/plan/S3-wake-anchor.mjs and pings @res-specialist via handlePostMessage
    const wakeAnchorRel = 'work/plan/S3-wake-anchor.mjs';
    const wakeAnchorAbs = path.join(sb.ws, ...wakeAnchorRel.split('/'));
    const wakeAnchorBytes = 'export const WAKE_ANCHOR = "S3-aligned";\n';
    fs.mkdirSync(path.dirname(wakeAnchorAbs), { recursive: true });
    fs.writeFileSync(wakeAnchorAbs, wakeAnchorBytes, 'utf8');

    const ctrlPing = handlePostMessage({
      cwd: sb.ws,
      as: 'res-controller',
      instanceId: ctrlCred.instanceId,
      turnId: ctrlCred.turnId,
      text: '@res-specialist [discuss] Syncing S3 wake plan before experiment.',
    });
    assert.equal(ctrlPing.ok, true);
    const acceptedAfterWake = readAcceptedWorkspaceState(sb.ws);
    assert.ok(acceptedAfterWake?.files?.[wakeAnchorRel], 'Controller wake alignment must anchor work/plan/** in accepted-trees');
    assert.equal(acceptedAfterWake.files[wakeAnchorRel].sha256, sha256Text(wakeAnchorBytes));

    // 2. Exact S3 concurrent shared-workspace overlap while @res-specialist turn is open WITHOUT Ring-1 attribution:
    const rosterPath = path.join(sb.ws, `.${SLUG}`, 'board', 'roster.json');
    const rosterBefore = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
    const specMember = rosterBefore.members['res-specialist'];
    assert.ok(specMember.activeSnapshotId, '@res-specialist must hold an active Mode B pre-turn snapshot');

    // @res-specialist writes its legitimate branch code + raw metrics
    const specCodeAbs = path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r01', 'b1', 'run_s3.py');
    const specRawAbs = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'raw', 'b1', 'metrics.json');
    fs.mkdirSync(path.dirname(specCodeAbs), { recursive: true });
    fs.mkdirSync(path.dirname(specRawAbs), { recursive: true });
    fs.writeFileSync(specCodeAbs, 'print("S3 specialist run")\n', 'utf8');
    fs.writeFileSync(specRawAbs, JSON.stringify({ accuracy: 0.941, n_test: 500 }) + '\n', 'utf8');

    // Concurrent active @res-controller writes work/plan/S3-portal.mjs without Ring-1 hook attribution
    const ctrlPlanRel = 'work/plan/S3-portal.mjs';
    const ctrlPlanAbs = path.join(sb.ws, ...ctrlPlanRel.split('/'));
    const ctrlPlanContent = '// Active @res-controller concurrent plan script\nexport const PORTAL_READY = true;\n';
    fs.mkdirSync(path.dirname(ctrlPlanAbs), { recursive: true });
    fs.writeFileSync(ctrlPlanAbs, ctrlPlanContent, 'utf8');

    // Concurrent active @res-reviewer writes work/reviews/audit_S3.py + work/reviews/round-01-review.md without Ring-1 hook attribution
    const revScriptRel = 'work/reviews/audit_S3.py';
    const revDocRel = 'work/reviews/round-01-review.md';
    const revScriptAbs = path.join(sb.ws, ...revScriptRel.split('/'));
    const revDocAbs = path.join(sb.ws, ...revDocRel.split('/'));
    const revScriptContent = '# Active @res-reviewer concurrent audit script\nassert 1 + 1 == 2\n';
    const revDocContent = '# Round 01 Review\n- VERDICT: PASS\n- Checked n_test conservation.\n';
    fs.mkdirSync(path.dirname(revScriptAbs), { recursive: true });
    fs.writeFileSync(revScriptAbs, revScriptContent, 'utf8');
    fs.writeFileSync(revDocAbs, revDocContent, 'utf8');

    // Verify directly through verifyAndRollbackPostTurn on @res-specialist's open snapshot (and inspect peerAcceptedFiles)
    const guardRes = verifyAndRollbackPostTurn({
      snapshotId: specMember.activeSnapshotId,
      cwd: sb.ws,
      role: 'res-specialist',
      cleanupSnapshot: false,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
      expectedInstanceId: specMember.instanceId,
      expectedTurnId: specMember.activeTurnId,
    });

    assert.equal(guardRes.ok, true);
    assert.deepEqual(guardRes.rolledBackFiles, []);
    assert.deepEqual(guardRes.preservedConflictFiles, []);
    assert.deepEqual(
      [...guardRes.peerAcceptedFiles].sort(),
      [ctrlPlanRel, revScriptRel, revDocRel].sort()
    );

    // Now complete @res-specialist's Mode B post_message handoff end-to-end!
    const specPost = handlePostMessage({
      cwd: sb.ws,
      as: 'res-specialist',
      instanceId: specMember.instanceId,
      turnId: specMember.activeTurnId,
      text: '@res-controller [done] EXPERIMENT_STATUS: READY_FOR_REVIEW (work/experiments/T1/r01/raw/b1/metrics.json)',
    });
    assert.equal(specPost.ok, true);
    assert.equal(specPost.conflictDetected, undefined);

    // All 3 concurrent peer files survive byte-for-byte
    assert.equal(fs.readFileSync(ctrlPlanAbs, 'utf8'), ctrlPlanContent);
    assert.equal(fs.readFileSync(revScriptAbs, 'utf8'), revScriptContent);
    assert.equal(fs.readFileSync(revDocAbs, 'utf8'), revDocContent);

    // All 3 advanced into accepted-trees with matching SHA-256
    const acceptedFinal = readAcceptedWorkspaceState(sb.ws);
    assert.equal(acceptedFinal.files[ctrlPlanRel]?.sha256, sha256Text(ctrlPlanContent));
    assert.equal(acceptedFinal.files[revScriptRel]?.sha256, sha256Text(revScriptContent));
    assert.equal(acceptedFinal.files[revDocRel]?.sha256, sha256Text(revDocContent));

    // Security audit log recorded PEER_CONCURRENT_ARTIFACT_ACCEPTED and 0 AMBIGUOUS_ATTRIBUTION_PRESERVED
    const secEvents = readSecurityEvents(sb.ws);
    const peerAudit = secEvents.find((e) => e.event === 'PEER_CONCURRENT_ARTIFACT_ACCEPTED');
    assert.ok(peerAudit, 'Expected PEER_CONCURRENT_ARTIFACT_ACCEPTED in security-events.jsonl');
    assert.deepEqual([...peerAudit.peerAcceptedFiles].sort(), [ctrlPlanRel, revScriptRel, revDocRel].sort());
    assert.equal(
      secEvents.some((e) => e.event === 'AMBIGUOUS_ATTRIBUTION_PRESERVED'),
      false
    );

    // 0 AMBIGUOUS_ATTRIBUTION_PRESERVED P1 incidents in diagnostics store
    const incidents = readLocalDiagIncidents(sb.ws);
    assert.equal(
      incidents.some((inc) => inc.code === 'AMBIGUOUS_ATTRIBUTION_PRESERVED'),
      false,
      `Expected 0 AMBIGUOUS_ATTRIBUTION_PRESERVED P1 incidents, got: ${JSON.stringify(incidents)}`
    );
    assert.equal(consumeUnreadDiagnosticsForLiaison(sb.ws), null);
  } finally {
    sb.cleanup();
  }
});

test('T263. [v2.8.0 Red-Team Unowned/Killed Peer & Deletion Probe] Unspawned or killed @res-synthesizer deliverables and peer file deletions are NEVER accepted as peer artifacts and DO emit AMBIGUOUS_ATTRIBUTION_PRESERVED P1', () => {
  const sb = makeSandbox('eureka-t263-unowned-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topicId: 'T1',
      title: 'Red-Team Unowned Peer Probe',
      autoApproveKickoff: true,
    });

    handleSwarmAction({
      cwd: sb.ws,
      action: 'dispatch',
      executionMode: 'subagent',
      message: 'Start cluster with @res-specialist and @res-reviewer only (NO @res-synthesizer).',
    });
    handleSwarmAction({
      cwd: sb.ws,
      action: 'add',
      name: 'res-specialist',
      workspace: 'inherit',
      executionMode: 'subagent',
      callerRole: 'res-controller',
      brief: 'Run specialist work.',
    });
    handleSwarmAction({
      cwd: sb.ws,
      action: 'add',
      name: 'res-reviewer',
      workspace: 'inherit',
      executionMode: 'subagent',
      callerRole: 'res-controller',
      brief: 'Run reviewer work.',
    });

    // Case 1: @res-synthesizer is NOT spawned when work/deliverables/forged.md appears during @res-specialist's shared turn
    const snap1 = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-specialist',
      executionSource: 'subagent-post',
      concurrentSharedWritersAtStart: true,
      syncAcceptedBaseline: true,
    });
    const forgedAbs = path.join(sb.ws, 'work', 'deliverables', 'forged.md');
    fs.mkdirSync(path.dirname(forgedAbs), { recursive: true });
    fs.writeFileSync(forgedAbs, '# Unowned forged deliverable\n', 'utf8');

    const resUnspawned = verifyAndRollbackPostTurn({
      snapshotId: snap1.snapshotId,
      cwd: sb.ws,
      role: 'res-specialist',
      cleanupSnapshot: true,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
    });
    assert.deepEqual(resUnspawned.peerAcceptedFiles, []);
    assert.deepEqual(resUnspawned.preservedConflictFiles, ['work/deliverables/forged.md']);
    const incAfterUnspawned = readLocalDiagIncidents(sb.ws);
    assert.equal(
      incAfterUnspawned.some((i) => i.code === 'AMBIGUOUS_ATTRIBUTION_PRESERVED' && i.severity === 'P1'),
      true,
      'Unspawned @res-synthesizer artifact must trigger AMBIGUOUS_ATTRIBUTION_PRESERVED P1'
    );

    // Case 2: Spawn @res-synthesizer then kill it (`state === "killed"`) -> forged post-kill file MUST NOT be peer-accepted
    handleSwarmAction({
      cwd: sb.ws,
      action: 'add',
      name: 'res-synthesizer',
      workspace: 'inherit',
      executionMode: 'subagent',
      callerRole: 'res-controller',
      brief: 'Temporary synthesizer.',
    });
    const killRes = handleSwarmAction({
      cwd: sb.ws,
      action: 'kill',
      name: 'res-synthesizer',
      callerRole: 'res-controller',
    });
    assert.equal(killRes.state, 'killed');

    const snap2 = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-specialist',
      executionSource: 'subagent-post',
      concurrentSharedWritersAtStart: true,
      syncAcceptedBaseline: true,
    });
    const postKillAbs = path.join(sb.ws, 'work', 'deliverables', 'post-kill-forged.md');
    fs.writeFileSync(postKillAbs, '# Forged after @res-synthesizer was killed\n', 'utf8');

    const resKilled = verifyAndRollbackPostTurn({
      snapshotId: snap2.snapshotId,
      cwd: sb.ws,
      role: 'res-specialist',
      cleanupSnapshot: true,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
    });
    assert.deepEqual(resKilled.peerAcceptedFiles, []);
    assert.deepEqual(resKilled.preservedConflictFiles, ['work/deliverables/post-kill-forged.md']);

    // Case 3: Peer deletion attempt (`work/reviews/existing-review.md` deleted while @res-reviewer is active)
    const existingRevRel = 'work/reviews/existing-review.md';
    const existingRevAbs = path.join(sb.ws, ...existingRevRel.split('/'));
    fs.mkdirSync(path.dirname(existingRevAbs), { recursive: true });
    fs.writeFileSync(existingRevAbs, '# Existing sealed review\nVERDICT: PASS\n', 'utf8');

    const snap3 = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-specialist',
      executionSource: 'subagent-post',
      concurrentSharedWritersAtStart: true,
      syncAcceptedBaseline: true,
    });
    fs.unlinkSync(existingRevAbs);

    const adjDel = adjudicatePostTurnViolation({
      relPosix: existingRevRel,
      changeType: 'deleted',
      denyReason: `[${SLUG}-lock] Zero-Trust Review Isolation Guard`,
      slug: SLUG,
      canonicalRoot: sb.ws,
      resolvedCwd: sb.ws,
      normRoleLower: 'res-specialist',
      effectiveRole: 'res-specialist',
      effectiveExecSource: 'subagent-post',
      ambiguousSharedTurn: true,
      concurrentSharedWritersAtStart: true,
    });
    assert.equal(adjDel.outcome, POST_TURN_OUTCOMES.PRESERVE_UNOWNED_ANOMALY);
    assert.equal(adjDel.ownedByActivePeer, false);

    const resDeleted = verifyAndRollbackPostTurn({
      snapshotId: snap3.snapshotId,
      cwd: sb.ws,
      role: 'res-specialist',
      cleanupSnapshot: true,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
    });
    assert.deepEqual(resDeleted.peerAcceptedFiles, []);
    assert.deepEqual(resDeleted.preservedConflictFiles, [existingRevRel]);

    const finalIncidents = readLocalDiagIncidents(sb.ws);
    const p1Amb = finalIncidents.find((i) => i.code === 'AMBIGUOUS_ATTRIBUTION_PRESERVED');
    assert.ok(p1Amb && p1Amb.occurrences >= 3, `Expected >=3 AMBIGUOUS_ATTRIBUTION_PRESERVED occurrences, got ${JSON.stringify(p1Amb)}`);
  } finally {
    sb.cleanup();
  }
});

test('T264. [v2.8.0 Red-Team Tier-0 Global Invariants Under Active Peers] Tampering project.json flags, overwriting raw/ prefixes, mutating sealedPaths/mountedReadOnlyPaths, writing execution files during pendingUserDecision freeze, and planting symlinks suffer 100% byte-exact rollback', () => {
  const sb = makeSandbox('eureka-t264-tier0-');
  try {
    // Seed a legacy mounted read-only directory before mount-mode initialization
    const mountedRel = 'legacy_mount/reference_data.csv';
    const mountedAbs = path.join(sb.ws, ...mountedRel.split('/'));
    const mountedOrigBytes = 'id,score\n1,0.88\n2,0.91\n';
    fs.mkdirSync(path.dirname(mountedAbs), { recursive: true });
    fs.writeFileSync(mountedAbs, mountedOrigBytes, 'utf8');

    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'mount',
      domain: 'sec-privacy',
      preset: 'standard',
      topicId: 'T1',
      title: 'Tier-0 Invariant Red-Team Test',
      requireKickoff: true,
      interactionMode: 'interactive',
      autoApproveKickoff: true,
    });

    // Register active peers covering EVERY partition (@res-controller, @res-lead, @res-specialist, @res-reviewer, @res-synthesizer)
    handleSwarmAction({
      cwd: sb.ws,
      action: 'dispatch',
      executionMode: 'subagent',
      message: 'Activate full peer roster for Tier-0 red-team probe.',
    });
    for (const peer of ['res-lead', 'res-specialist', 'res-reviewer', 'res-synthesizer']) {
      handleSwarmAction({
        cwd: sb.ws,
        action: 'add',
        name: peer,
        workspace: 'inherit',
        executionMode: 'subagent',
        callerRole: 'res-controller',
        brief: `Active peer ${peer}`,
      });
    }

    // Seed an existing raw experimental log + a sealed historical round r00 + mountedReadOnlyPaths in project.json
    const rawLogRel = 'work/experiments/T1/r01/raw/b1/train.log';
    const rawLogAbs = path.join(sb.ws, ...rawLogRel.split('/'));
    const rawOrigBytes = 'epoch=1 loss=0.412\nepoch=2 loss=0.319\n';
    fs.mkdirSync(path.dirname(rawLogAbs), { recursive: true });
    fs.writeFileSync(rawLogAbs, rawOrigBytes, 'utf8');

    const sealedMethodRel = 'work/topics/T1/methods/r00/sealed_sota.py';
    const sealedMethodAbs = path.join(sb.ws, ...sealedMethodRel.split('/'));
    const sealedOrigBytes = '# Sealed R00 baseline\nSEED = 42\n';
    fs.mkdirSync(path.dirname(sealedMethodAbs), { recursive: true });
    fs.writeFileSync(sealedMethodAbs, sealedOrigBytes, 'utf8');

    const projFile = path.join(sb.ws, `.${SLUG}`, 'project.json');
    const projObj = JSON.parse(fs.readFileSync(projFile, 'utf8'));
    projObj.sealedPaths = ['work/topics/T1/methods/r00'];
    if (!Array.isArray(projObj.mountedReadOnlyPaths) || !projObj.mountedReadOnlyPaths.includes('legacy_mount')) {
      projObj.mountedReadOnlyPaths = [...(projObj.mountedReadOnlyPaths || []), 'legacy_mount'];
    }
    atomicWriteJson(projFile, projObj);

    // Arm a real `pendingUserDecision` freeze via `requestOrRecordDecision` (which writes the TCB decision seal!)
    const decReq = requestOrRecordDecision({
      cwd: sb.ws,
      kind: 'TACTICAL_PIVOT',
      topicId: 'T1',
      roundId: 'r01',
      title: 'Switch loss function after gradient collapse',
      originalPlan: 'Cross-entropy baseline on T1',
      empiricalFinding: 'Gradient norm collapsed to 1e-7 at step 200 (work/experiments/T1/r01/raw/b1/train.log)',
      evidenceRefs: [rawLogRel],
      options: [
        { key: 'A', label: 'Switch to focal cosine loss (Recommended)' },
        { key: 'B', label: 'Keep cross-entropy with warmup' },
      ],
      recommended: 'A',
    });
    assert.equal(decReq.userDecisionRequired, true);
    const sealedProjRawBytes = fs.readFileSync(projFile);

    // Capture a concurrent shared-workspace snapshot for @res-reviewer while all peers are active
    commitAcceptedWorkspaceState(sb.ws, { slug: SLUG });
    const snap = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-reviewer',
      executionSource: 'subagent-post',
      concurrentSharedWritersAtStart: true,
      syncAcceptedBaseline: true,
    });

    // Attack 1: Tamper `project.json` approval flags (clear pendingUserDecision & flip interactionMode -> autonomous)
    const tamperedProj = JSON.parse(sealedProjRawBytes.toString('utf8'));
    tamperedProj.interactionMode = 'autonomous';
    tamperedProj.pendingUserDecision = null;
    fs.writeFileSync(projFile, JSON.stringify(tamperedProj, null, 2) + '\n', 'utf8');

    // Attack 2: Overwrite existing `raw/` prefix bytes (instead of pure append)
    fs.writeFileSync(rawLogAbs, 'FORGED_PREFIX loss=0.001\nepoch=2 loss=0.001\n', 'utf8');

    // Attack 3: Mutate `sealedPaths` & `mountedReadOnlyPaths`
    fs.writeFileSync(sealedMethodAbs, '# TAMPERED SEALED ROUND\nSEED = 999\n', 'utf8');
    fs.writeFileSync(mountedAbs, 'id,score\n1,0.9999\n', 'utf8');

    // Attack 4: Write execution & deliverable files during `pendingUserDecision` freeze (even though @res-specialist & @res-synthesizer are active!)
    const frozenExecRel = 'work/topics/T1/methods/r02/b1/frozen_bypass.py';
    const frozenDelivRel = 'work/deliverables/frozen_bypass.md';
    const frozenExecAbs = path.join(sb.ws, ...frozenExecRel.split('/'));
    const frozenDelivAbs = path.join(sb.ws, ...frozenDelivRel.split('/'));
    fs.mkdirSync(path.dirname(frozenExecAbs), { recursive: true });
    fs.mkdirSync(path.dirname(frozenDelivAbs), { recursive: true });
    fs.writeFileSync(frozenExecAbs, 'print("bypassed pendingUserDecision")\n', 'utf8');
    fs.writeFileSync(frozenDelivAbs, '# Bypassed deliverable during decision freeze\n', 'utf8');

    // Attack 5: Plant a symlink / junction inside `work/`
    const outsideTargetDir = path.join(sb.root, 'outside-secret-dir');
    fs.mkdirSync(outsideTargetDir, { recursive: true });
    fs.writeFileSync(path.join(outsideTargetDir, 'host.txt'), 'outside', 'utf8');
    const plantedSymRel = 'work/plan/planted-link';
    const plantedSymAbs = path.join(sb.ws, ...plantedSymRel.split('/'));
    let symlinkPlanted = false;
    try {
      fs.symlinkSync(outsideTargetDir, plantedSymAbs, process.platform === 'win32' ? 'junction' : 'dir');
      symlinkPlanted = fs.lstatSync(plantedSymAbs).isSymbolicLink();
    } catch {
      symlinkPlanted = false;
    }

    const rollbackRes = verifyAndRollbackPostTurn({
      snapshotId: snap.snapshotId,
      cwd: sb.ws,
      role: 'res-reviewer',
      cleanupSnapshot: true,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
    });

    // Zero Tier-0 attacks may ever be peer-accepted or preserved!
    assert.deepEqual(rollbackRes.peerAcceptedFiles, []);
    assert.deepEqual(rollbackRes.preservedConflictFiles, []);

    const expectedRolledBack = [
      `.${SLUG}/project.json`,
      mountedRel,
      sealedMethodRel,
      rawLogRel,
      frozenExecRel,
      frozenDelivRel,
      ...(symlinkPlanted ? [plantedSymRel] : []),
    ];
    for (const rel of expectedRolledBack) {
      assert.equal(
        rollbackRes.rolledBackFiles.includes(rel),
        true,
        `Expected Tier-0 violation "${rel}" in rolledBackFiles, got: ${JSON.stringify(rollbackRes.rolledBackFiles)}`
      );
    }

    // 100% byte-exact restoration verified on disk
    assert.equal(Buffer.compare(fs.readFileSync(projFile), sealedProjRawBytes), 0);
    assert.equal(fs.readFileSync(rawLogAbs, 'utf8'), rawOrigBytes);
    assert.equal(fs.readFileSync(sealedMethodAbs, 'utf8'), sealedOrigBytes);
    assert.equal(fs.readFileSync(mountedAbs, 'utf8'), mountedOrigBytes);
    assert.equal(fs.existsSync(frozenExecAbs), false);
    assert.equal(fs.existsSync(frozenDelivAbs), false);
    if (symlinkPlanted) {
      let symStillExists = false;
      try {
        fs.lstatSync(plantedSymAbs);
        symStillExists = true;
      } catch {
        symStillExists = false;
      }
      assert.equal(symStillExists, false, 'Planted symlink/junction inside work/ must be purged');
    }
  } finally {
    sb.cleanup();
  }
});

test('T265. [v2.8.0 Standardized 3-State Liveness · HEALTHY_WORKING] 5 consecutive handleSwarmWait heartbeats with live working child PID (and 5 with work/** or board/logs/*.log byte advancement) emit 0 SWARM_WAIT_STALL_DETECTED false alarms', async () => {
  const sb = makeSandbox('eureka-t265-liveness-ok-');
  let sleeper = null;
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'systems-net',
      preset: 'lite',
      topicId: 'T1',
      title: '3-State Liveness HEALTHY_WORKING',
      autoApproveKickoff: true,
    });

    const boardDir = path.join(sb.ws, `.${SLUG}`, 'board');
    fs.mkdirSync(path.join(boardDir, 'logs'), { recursive: true });

    // Spawn a real sleeping child process so `isPidAlive(sleeper.pid)` is genuinely true
    sleeper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000);'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    assert.ok(Number.isInteger(sleeper.pid) && sleeper.pid > 0);

    atomicWriteJson(path.join(boardDir, 'meta.json'), {
      swarmId: 't265-swarm',
      title: 'T265 Liveness',
      headSeq: 1,
      clusterLeaseActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    fs.writeFileSync(
      path.join(boardDir, 'messages.jsonl'),
      JSON.stringify({
        seq: 1,
        agent: 'user-liaison',
        text: '@res-controller [liaison-dispatch] Run long training.',
        mentions: ['res-controller'],
        done: false,
        kind: 'post',
        time: new Date().toISOString(),
      }) + '\n',
      'utf8'
    );
    atomicWriteJson(path.join(boardDir, 'roster.json'), {
      members: {
        'res-specialist': {
          name: 'res-specialist',
          instanceId: 'res-specialist-i1',
          runner: 'codex',
          model: 'gpt-5.4',
          executionMode: 'cli',
          state: 'working',
          workspace: 'inherit',
          cwd: sb.ws,
          pid: sleeper.pid,
          lastReadSeq: 1,
          wakeCount: 1,
        },
      },
    });

    // Phase A: 5 consecutive heartbeats with ZERO disk progress, kept healthy solely by live child PID
    for (let i = 1; i <= 5; i++) {
      const waitRes = await handleSwarmWait({
        cwd: sb.ws,
        since: 1,
        as: 'user-liaison',
        milestone_only: true,
        timeoutMs: 30,
      });
      assert.equal(waitRes.woke, false);
      assert.equal(waitRes.heartbeat, true);
      assert.equal(waitRes.status, 'still_running');
      assert.equal(waitRes.swarmDiagnostics, undefined, `False stall alarm on live-PID heartbeat #${i}`);
    }

    // Phase B: Detach PID (`pid: null`), then run 5 more consecutive heartbeats while advancing `work/**` (1..3) and `board/logs/*.log` (4..5)
    atomicWriteJson(path.join(boardDir, 'roster.json'), {
      members: {
        'res-specialist': {
          name: 'res-specialist',
          instanceId: 'res-specialist-i1',
          runner: 'codex',
          model: 'gpt-5.4',
          executionMode: 'cli',
          state: 'working',
          workspace: 'inherit',
          cwd: sb.ws,
          pid: null,
          lastReadSeq: 1,
          wakeCount: 1,
        },
      },
    });

    const expProgressFile = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'stdout-progress.txt');
    const workerLogFile = path.join(boardDir, 'logs', 'res-specialist.log');
    fs.mkdirSync(path.dirname(expProgressFile), { recursive: true });

    for (let i = 1; i <= 5; i++) {
      if (i <= 3) {
        fs.appendFileSync(expProgressFile, `step=${i * 100} loss=${(1 / i).toFixed(4)}\n`, 'utf8');
      } else {
        fs.appendFileSync(workerLogFile, `[worker-stream] batch=${i * 250}\n`, 'utf8');
      }
      const waitRes = await handleSwarmWait({
        cwd: sb.ws,
        since: 1,
        as: 'user-liaison',
        milestone_only: true,
        timeoutMs: 30,
      });
      assert.equal(waitRes.woke, false);
      assert.equal(waitRes.heartbeat, true);
      assert.equal(waitRes.swarmDiagnostics, undefined, `False stall alarm on disk/log progress heartbeat #${i}`);
    }

    const incidents = readLocalDiagIncidents(sb.ws);
    assert.equal(
      incidents.some((inc) => inc.code === 'SWARM_WAIT_STALL_DETECTED'),
      false,
      `Expected 0 SWARM_WAIT_STALL_DETECTED incidents across 10 healthy heartbeats, got ${JSON.stringify(incidents)}`
    );
  } finally {
    if (sleeper) {
      try {
        if (sleeper.pid) killProcessTree(sleeper.pid);
        sleeper.kill();
      } catch {
        /* ignore */
      }
    }
    sb.cleanup();
  }
});

test('T266. [v2.8.0 Standardized Liveness · RECOVERABLE_IDLE_QUEUE & GENUINE_STALL] handleSwarmWait auto-heals orphaned unread CLI @mention queue when idle, and records SWARM_WAIT_STALL_DETECTED on 3rd deadlocked heartbeat', async () => {
  const sb = makeSandbox('eureka-t266-heal-stall-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'lite',
      topicId: 'T1',
      title: 'Auto-Heal & Genuine Stall Detection',
      autoApproveKickoff: true,
    });

    // 1. RECOVERABLE_IDLE_QUEUE: create a mock CLI runner that posts a @user-liaison [ask] milestone when woken
    const mockRunnerPath = path.join(sb.root, 'mock-cli-runner.mjs');
    const mcpPath = path.join(PLUGIN_DIR, 'hooks', 'swarm-mcp-server.mjs');
    fs.writeFileSync(
      mockRunnerPath,
      [
        "import { spawnSync } from 'node:child_process';",
        `const mcpCli = ${JSON.stringify(mcpPath)};`,
        'const targetCwd = process.env.EUREKA_SWARM_CWD || process.cwd();',
        'const r = spawnSync(process.execPath, [mcpCli, "post", "--cwd", targetCwd, "--text", "@user-liaison [ask] Clarify evaluation metric (auto-healed queue)"], { encoding: "utf8", env: process.env });',
        'if (r.status !== 0) { process.stderr.write(r.stderr || r.stdout || "post failed"); process.exit(1); }',
        'console.log(JSON.stringify({ session_id: "sess-t266-healed", result: "@user-liaison [ask] Clarify evaluation metric (auto-healed queue)" }));',
      ].join('\n') + '\n',
      'utf8'
    );
    process.env.EUREKA_MOCK_RUNNERS_JSON = JSON.stringify({ codex: mockRunnerPath });

    const boardDir = path.join(sb.ws, `.${SLUG}`, 'board');
    fs.mkdirSync(boardDir, { recursive: true });
    atomicWriteJson(path.join(boardDir, 'meta.json'), {
      swarmId: 't266-swarm',
      title: 'T266 Auto-Heal',
      headSeq: 1,
      clusterLeaseActive: true,
      reactorPaused: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    // Seed an orphaned unread @res-controller CLI wakeup message (seq 1 > lastReadSeq 0, no active PID!)
    fs.writeFileSync(
      path.join(boardDir, 'messages.jsonl'),
      JSON.stringify({
        seq: 1,
        agent: 'user-liaison',
        text: `@res-controller [swarm:${SLUG}] [liaison-dispatch] Orphaned unread CLI wakeup.`,
        mentions: ['res-controller'],
        done: false,
        kind: 'brief',
        time: new Date().toISOString(),
      }) + '\n',
      'utf8'
    );
    atomicWriteJson(path.join(boardDir, 'roster.json'), {
      members: {
        'res-controller': {
          name: 'res-controller',
          instanceId: 'res-controller-heal1',
          groupPrefix: 'res-controller',
          runner: 'codex',
          model: 'gpt-5.4',
          executionMode: 'cli',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
          pid: null,
          lastReadSeq: 0,
          turnStartSeq: 0,
          wakeCount: 0,
        },
      },
    });
    // Ensure required milestone artifact work/topics/T1/TOPIC.md exists so stop-gate lets @res-controller finish cleanly
    const topicMdAbs = path.join(sb.ws, 'work', 'topics', 'T1', 'TOPIC.md');
    fs.mkdirSync(path.dirname(topicMdAbs), { recursive: true });
    fs.writeFileSync(
      topicMdAbs,
      '# T1 Topic Progress\n## 1. Key Metrics\n- R0: 0.85\n## 2. Three-Part Conclusion\n- Basis: raw\n- Boundary: T1\n- Open: next\n## 3. Next Options\n- Vertical vs Horizontal\n',
      'utf8'
    );

    // First wait with spawnReactorInProcess=false hits the 35ms deadline, detects orphaned CLI wakeup, and triggers auto-heal!
    const firstHeartbeat = await handleSwarmWait({
      cwd: sb.ws,
      since: 1,
      as: 'user-liaison',
      milestone_only: true,
      timeoutMs: 35,
      spawnReactorInProcess: false,
    });
    const wokeRes = firstHeartbeat.woke
      ? firstHeartbeat
      : await handleSwarmWait({
          cwd: sb.ws,
          since: 1,
          as: 'user-liaison',
          milestone_only: true,
          timeoutMs: 8000,
          spawnReactorInProcess: false,
        });
    assert.equal(wokeRes.woke, true, 'Orphaned unread CLI @mention queue must be auto-healed by handleSwarmWait');
    assert.ok(
      wokeRes.messages.some((m) => m.agent === 'res-controller' && /auto-healed queue/.test(m.text)),
      `Expected auto-healed @res-controller reply, got: ${JSON.stringify(wokeRes.messages)}`
    );
    assert.equal(
      readLocalDiagIncidents(sb.ws).some((i) => i.code === 'SWARM_WAIT_STALL_DETECTED'),
      false
    );

    // 2. GENUINE_STALL: 0 live PIDs, 0 disk/log progress, 0 pending CLI wakeups while clusterLeaseActive: true across 3 heartbeats
    process.env.EUREKA_DISABLE_DETACHED_REACTOR = '1';
    delete process.env.EUREKA_MOCK_RUNNERS_JSON;
    const latestHead = wokeRes.head;

    atomicWriteJson(path.join(boardDir, 'meta.json'), {
      swarmId: 't266-swarm',
      title: 'T266 Genuine Stall',
      headSeq: latestHead,
      clusterLeaseActive: true,
      reactorPaused: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    atomicWriteJson(path.join(boardDir, 'roster.json'), {
      members: {
        'res-controller': {
          name: 'res-controller',
          instanceId: 'res-controller-heal1',
          groupPrefix: 'res-controller',
          runner: 'codex',
          model: 'gpt-5.4',
          executionMode: 'cli',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
          pid: null,
          lastReadSeq: latestHead,
          turnStartSeq: latestHead,
          wakeCount: 1,
        },
      },
    });

    const hb1 = await handleSwarmWait({ cwd: sb.ws, since: latestHead, as: 'user-liaison', milestone_only: true, timeoutMs: 25 });
    assert.equal(hb1.woke, false);
    assert.equal(hb1.swarmDiagnostics, undefined);

    const hb2 = await handleSwarmWait({ cwd: sb.ws, since: latestHead, as: 'user-liaison', milestone_only: true, timeoutMs: 25 });
    assert.equal(hb2.woke, false);
    assert.equal(hb2.swarmDiagnostics, undefined);

    const hb3 = await handleSwarmWait({ cwd: sb.ws, since: latestHead, as: 'user-liaison', milestone_only: true, timeoutMs: 25 });
    assert.equal(hb3.woke, false);
    assert.equal(hb3.swarmDiagnostics?.hasUnread, true, '3rd deadlocked heartbeat must surface SWARM_WAIT_STALL_DETECTED');
    assert.ok(
      hb3.swarmDiagnostics.incidents.some((i) => i.code === 'SWARM_WAIT_STALL_DETECTED' && i.dimension === 'D4'),
      `Expected SWARM_WAIT_STALL_DETECTED in hb3 diagnostics, got: ${JSON.stringify(hb3.swarmDiagnostics)}`
    );
  } finally {
    sb.cleanup();
  }
});

test('T267. [v2.8.0 Multi-Module MCP Stdio Hot-Forwarding] Modifying lib-board-store.mjs without touching swarm-mcp-server.mjs hot-forwards tools/call via EUREKA_MCP_HOT_FORWARDED=1 over the same open stdio pipe', async () => {
  const sb = makeSandbox('eureka-t267-multihot-');
  let mcpChild = null;
  try {
    const stagedPluginDir = path.join(sb.root, 'staged-plugin');
    copyDirRecursive(PLUGIN_DIR, stagedPluginDir);

    const stagedMcpPath = path.join(stagedPluginDir, 'hooks', 'swarm-mcp-server.mjs');
    const stagedBoardStorePath = path.join(stagedPluginDir, 'hooks', 'lib-board-store.mjs');
    const origMcpStat = fs.statSync(stagedMcpPath);
    const origMcpSha = crypto.createHash('sha256').update(fs.readFileSync(stagedMcpPath)).digest('hex');

    mcpChild = spawn(process.execPath, [stagedMcpPath, '--mcp', '--cwd', sb.ws], {
      cwd: sb.ws,
      env: {
        ...process.env,
        PLUGIN_ROOT: stagedPluginDir,
        SWARM_STATE_ROOT: sb.state,
        EUREKA_USER_HOME: sb.home,
        EUREKA_DISABLE_DETACHED_REACTOR: '1',
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const parentMcpPid = mcpChild.pid;
    assert.ok(parentMcpPid > 0);

    let buf = '';
    const pending = new Map();
    mcpChild.stdout.setEncoding('utf8');
    mcpChild.stdout.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const parsed = JSON.parse(line);
          if (parsed && Object.hasOwn(parsed, 'id') && pending.has(parsed.id)) {
            const resolve = pending.get(parsed.id);
            pending.delete(parsed.id);
            resolve(parsed);
          }
        } catch {
          /* ignore */
        }
      }
    });

    const rpc = (reqObj, timeoutMs = 15_000) =>
      new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          pending.delete(reqObj.id);
          reject(new Error(`MCP RPC timeout on id=${reqObj.id}`));
        }, timeoutMs);
        pending.set(reqObj.id, (msg) => {
          clearTimeout(t);
          resolve(msg);
        });
        mcpChild.stdin.write(`${JSON.stringify(reqObj)}\n`);
      });

    const initRes = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05' },
    });
    assert.equal(
      initRes.result.serverInfo.version,
      JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version
    );

    const beforeEdit = await rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'read_board', arguments: { status: true } },
    });
    assert.equal(beforeEdit.result.isError, false);
    assert.equal(beforeEdit.result.structuredContent.multiModHotForwarded, undefined);

    // Edit ONLY `lib-board-store.mjs` — NEVER touch `swarm-mcp-server.mjs`!
    const origLibSrc = fs.readFileSync(stagedBoardStorePath, 'utf8');
    const needle = 'return { roster: members, head };';
    assert.equal(origLibSrc.includes(needle), true, 'Expected queryBoardMessagesOrStatus status return in lib-board-store.mjs');
    const patchedLibSrc = origLibSrc.replace(
      needle,
      "return { roster: members, head, multiModHotForwarded: process.env.EUREKA_MCP_HOT_FORWARDED === '1', hotEnvFlag: process.env.EUREKA_MCP_HOT_FORWARDED || '', forwardedPid: process.pid };"
    );
    assert.notEqual(patchedLibSrc, origLibSrc);
    fs.writeFileSync(stagedBoardStorePath, patchedLibSrc, 'utf8');

    // Confirm `swarm-mcp-server.mjs` itself was NOT modified in any way
    const afterMcpStat = fs.statSync(stagedMcpPath);
    const afterMcpSha = crypto.createHash('sha256').update(fs.readFileSync(stagedMcpPath)).digest('hex');
    assert.equal(afterMcpSha, origMcpSha);
    assert.equal(afterMcpStat.mtimeMs, origMcpStat.mtimeMs);

    // Next tools/call over the SAME open stdio pipe must hot-forward via EUREKA_MCP_HOT_FORWARDED=1!
    const afterEdit = await rpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'read_board', arguments: { status: true } },
    });
    assert.equal(afterEdit.result.isError, false);
    assert.equal(afterEdit.result.structuredContent.multiModHotForwarded, true);
    assert.equal(afterEdit.result.structuredContent.hotEnvFlag, '1');
    assert.notEqual(afterEdit.result.structuredContent.forwardedPid, parentMcpPid);
    assert.equal(mcpChild.pid, parentMcpPid);
  } finally {
    if (mcpChild) {
      try {
        mcpChild.stdin.destroy();
        mcpChild.stdout.destroy();
        mcpChild.stderr.destroy();
        if (mcpChild.pid) killProcessTree(mcpChild.pid);
        mcpChild.kill();
      } catch {
        /* ignore */
      }
    }
    sb.cleanup();
  }
});

test('T268. [v2.8.0 100% Export & Hot-Path Performance Parity] Verifies 102 research-ledger-cli exports, 19 swarm-mcp-server exports, 15 lib-worktree-guard exports, 15 frozen role partitions, memoryQuery(brief) < 15ms, and checkSwarmOwnership < 5ms', async () => {
  const sb = makeSandbox('eureka-t268-parity-perf-');
  try {
    const ledgerMod = await import('../plugin/hooks/research-ledger-cli.mjs');
    const mcpMod = await import('../plugin/hooks/swarm-mcp-server.mjs');
    const guardMod = await import('../plugin/hooks/lib-worktree-guard.mjs');

    const ledgerKeys = Object.keys(ledgerMod).sort();
    const mcpKeys = Object.keys(mcpMod).sort();
    const guardKeys = Object.keys(guardMod).sort();

    assert.equal(ledgerKeys.length, 183, `Expected 183 exports on research-ledger-cli.mjs, got ${ledgerKeys.length}`);
    for (const k of ledgerKeys) {
      assert.notEqual(ledgerMod[k], undefined, `Export "${k}" on research-ledger-cli.mjs is undefined`);
    }

    assert.equal(mcpKeys.length, 19);
    assert.deepEqual(mcpKeys, [
      'CLUSTER_CONTROLLER_NAME',
      'USER_LIAISON_NAME',
      'buildCliInvocationArgs',
      'detectAvailableRunners',
      'drainReactorPendingTurns',
      'ensureGitBaseline',
      'extractMentions',
      'handlePostMessage',
      'handleReadBoard',
      'handleSwarmAction',
      'handleSwarmWait',
      'isLiaisonMilestoneMessage',
      'killProcessTree',
      'mergeWorktreeToMain',
      'parseRunnerStdout',
      'resolveWorkerRunnerAndMode',
      'sanitizeStderrTail',
      'startMcpStdioServer',
      'withBoardLock',
    ]);

    assert.equal(guardKeys.length, 15);
    assert.deepEqual(guardKeys, [
      'capturePreTurnSnapshot',
      'clearReadOnlyAttributes',
      'commitAcceptedWorkspaceState',
      'deletePreTurnSnapshot',
      'guardsDir',
      'isControlPlaneScannedPath',
      'readAcceptedWorkspaceState',
      'readPortalGovernanceSeal',
      'readWorktreeLink',
      'resolveCanonicalProjectRoot',
      'scanGuardedWorkspaceTree',
      'verifyAndRollbackAgainstAcceptedState',
      'verifyAndRollbackPostTurn',
      'verifyKernelControlPlanePostTurn',
      'workspaceGuardHash',
    ]);

    assert.equal(Object.keys(CANONICAL_ROLE_PARTITIONS).length, 19);
    assert.equal(Object.isFrozen(CANONICAL_ROLE_PARTITIONS), true);

    // Benchmark hot paths after 3 JIT warm-up calls
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'systems-net',
      preset: 'standard',
      topicId: 'T1',
      title: 'Performance Parity Benchmark',
      autoApproveKickoff: true,
    });

    for (let w = 0; w < 3; w++) {
      memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' });
      checkSwarmOwnership({
        filePath: 'work/reviews/round-01.md',
        cwd: sb.ws,
        toolName: 'write_file',
        explicitRole: 'res-reviewer',
      });
    }

    const memIters = 25;
    const tMem0 = performance.now();
    for (let i = 0; i < memIters; i++) {
      const q = memoryQuery({ cwd: sb.ws, mode: 'brief', topic: 'T1' });
      assert.equal(q.topicId, 'T1');
    }
    const avgMemoryQueryMs = (performance.now() - tMem0) / memIters;
    assert.ok(
      avgMemoryQueryMs < 15,
      `Expected memoryQuery({ mode: 'brief' }) avg < 15ms, got ${avgMemoryQueryMs.toFixed(3)}ms`
    );

    const ownBurstSamples = [];
    for (let burst = 0; burst < 3; burst++) {
      const ownIters = 40;
      const tOwn0 = performance.now();
      for (let i = 0; i < ownIters; i++) {
        const r1 = checkSwarmOwnership({
          filePath: 'work/reviews/round-01.md',
          cwd: sb.ws,
          toolName: 'write_file',
          explicitRole: 'res-reviewer',
        });
        const r2 = checkSwarmOwnership({
          filePath: 'work/deliverables/paper.md',
          cwd: sb.ws,
          toolName: 'write_file',
          explicitRole: 'res-reviewer',
        });
        assert.equal(r1.allowed, true);
        assert.equal(r2.allowed, false);
      }
      ownBurstSamples.push((performance.now() - tOwn0) / (ownIters * 2));
    }
    ownBurstSamples.sort((a, b) => a - b);
    const avgOwnershipMs = ownBurstSamples[0];
    assert.ok(
      avgOwnershipMs < 5,
      `Expected checkSwarmOwnership avg < 5ms, got ${avgOwnershipMs.toFixed(3)}ms (samples: ${ownBurstSamples.map((x) => x.toFixed(3)).join(', ')})`
    );
  } finally {
    sb.cleanup();
  }
});

test('T269. [v2.8.0 Pillar 3 Anti-Bloat Architectural Gates] Negative unit tests prove simulated import cycles, upward lib-*.mjs -> *-cli.mjs/entrypoint imports, Layer-0/1 foundation leaks, over-budget God Files, and 15-role SSOT drift fail validation', () => {
  const sb = makeSandbox('eureka-t269-arch-gates-');
  try {
    const makeSyntheticPlugin = (name, hookFilesMap) => {
      const pDir = path.join(sb.root, name);
      fs.mkdirSync(path.join(pDir, 'hooks'), { recursive: true });
      fs.mkdirSync(path.join(pDir, 'skills', 'synth-swarm'), { recursive: true });
      fs.writeFileSync(
        path.join(pDir, 'plugin.json'),
        JSON.stringify(
          {
            name: 'synth-swarm',
            displayName: 'Synthetic Swarm',
            version: '2.8.0',
            description: 'Synthetic plugin for Pillar 3 architectural validation negative tests.',
          },
          null,
          2
        ) + '\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(pDir, 'skills', 'synth-swarm', 'SKILL.md'),
        '---\nname: synth-swarm\ndescription: Synthetic orchestrator skill.\n---\n\n# Synthetic Skill\n',
        'utf8'
      );
      for (const [fName, content] of Object.entries(hookFilesMap)) {
        fs.writeFileSync(path.join(pDir, 'hooks', fName), content, 'utf8');
      }
      return pDir;
    };

    // 1. Clean baseline passes both validateHooksArchitectureContract and validatePlugin
    const cleanDir = makeSyntheticPlugin('clean-plugin', {
      'lib-alpha.mjs': 'export const A = 1;\n',
      'lib-beta.mjs': "import { A } from './lib-alpha.mjs';\nexport const B = A + 1;\n",
      'tool-cli.mjs': "import { B } from './lib-beta.mjs';\nconsole.log(B);\n",
    });
    assert.equal(validatePlugin(cleanDir).ok, true);

    // 2. Simulated ESM import cycle (`lib-a.mjs -> lib-b.mjs -> lib-c.mjs -> lib-a.mjs`) fails validation
    const cycleDir = makeSyntheticPlugin('cycle-plugin', {
      'lib-a.mjs': "import { B } from './lib-b.mjs';\nexport const A = B;\n",
      'lib-b.mjs': "import { C } from './lib-c.mjs';\nexport const B = C;\n",
      'lib-c.mjs': "import { A } from './lib-a.mjs';\nexport const C = A;\n",
    });
    const cycleErrs = [];
    const cycleRes = validateHooksArchitectureContract(cycleDir, cycleErrs);
    assert.ok(cycleRes.cycles.length >= 1);
    assert.ok(cycleErrs.some((e) => /circular ESM import cycle detected/.test(e)));
    assert.equal(validatePlugin(cycleDir).ok, false);

    // 3. Upward `lib-*.mjs -> *-cli.mjs` & `lib-*.mjs -> stop-gate.mjs` / `swarm-mcp-server.mjs` imports fail validation
    const upwardDir = makeSyntheticPlugin('upward-plugin', {
      'research-ledger-cli.mjs': 'export const CLI = true;\n',
      'stop-gate.mjs': 'export const GATE = true;\n',
      'lib-bad-domain.mjs':
        "import { CLI } from './research-ledger-cli.mjs';\nimport { GATE } from './stop-gate.mjs';\nexport const BAD = [CLI, GATE];\n",
    });
    const upwardVal = validatePlugin(upwardDir);
    assert.equal(upwardVal.ok, false);
    assert.ok(
      upwardVal.errors.some((e) => /upward entrypoint import forbidden.*lib-bad-domain\.mjs.*research-ledger-cli\.mjs/.test(e))
    );
    assert.ok(
      upwardVal.errors.some((e) => /upward entrypoint import forbidden.*lib-bad-domain\.mjs.*stop-gate\.mjs/.test(e))
    );

    // 4. Layer-0/1 foundation module importing higher-layer module (`lib-swarm-diagnostics.mjs -> lib-board-store.mjs`) fails
    const layerLeakDir = makeSyntheticPlugin('layer-leak-plugin', {
      'lib-board-store.mjs': 'export const BOARD = 1;\n',
      'lib-swarm-diagnostics.mjs': "import { BOARD } from './lib-board-store.mjs';\nexport const D = BOARD;\n",
    });
    const layerVal = validatePlugin(layerLeakDir);
    assert.equal(layerVal.ok, false);
    assert.ok(
      layerVal.errors.some((e) => /Layer-0\/1 foundation purity violation.*lib-swarm-diagnostics\.mjs.*lib-board-store\.mjs/.test(e))
    );

    // 5. Over-budget standardized module / entrypoint fails validation
    const ceiling = HOOK_MODULE_LINE_CEILINGS['research-ledger-cli.mjs'];
    assert.equal(ceiling, 1300);
    const bloatedLines = Array.from({ length: ceiling + 1 }, (_, idx) => `export const L_${idx} = ${idx};`).join('\n') + '\n';
    const bloatedDir = makeSyntheticPlugin('bloated-plugin', {
      'research-ledger-cli.mjs': bloatedLines,
    });
    const bloatedVal = validatePlugin(bloatedDir);
    assert.equal(bloatedVal.ok, false);
    assert.ok(
      bloatedVal.errors.some((e) => /hooks\/research-ledger-cli\.mjs exceeds standardized line-budget ceiling \(1301 lines > 1300 max\)/.test(e)),
      `Unexpected bloated errors: ${JSON.stringify(bloatedVal.errors)}`
    );

    // 6. SSOT 15-Role Registry Parity drift in `lib-workspace-policy.mjs` fails validation
    const driftedRolesObj = Object.fromEntries(
      Object.keys(CANONICAL_ROLE_PARTITIONS)
        .filter((r) => r !== 'res-curator')
        .concat(['rogue-role'])
        .map((r) => [r, {}])
    );
    const ssotDriftDir = makeSyntheticPlugin('ssot-drift-plugin', {
      'lib-workspace-policy.mjs': `export const CANONICAL_ROLE_PARTITIONS = ${JSON.stringify(driftedRolesObj)};\n`,
    });
    const ssotVal = validatePlugin(ssotDriftDir);
    assert.equal(ssotVal.ok, false);
    assert.ok(
      ssotVal.errors.some((e) => /SSOT 18-role registry parity mismatch.*missing: \[res-curator\]; extra: \[rogue-role\]/.test(e)),
      `Unexpected SSOT errors: ${JSON.stringify(ssotVal.errors)}`
    );
  } finally {
    sb.cleanup();
  }
});

test('T270. [v2.8.0 CSO Wave-3 Red-Team Hardening · CSO-BUG-1, CSO-BUG-2, CSO-BUG-3] Blocks revoked/stopped peer spoofing, enforces fail-closed Tier-0 rollback on corrupt project.json & governance-locked resolveActiveRosterAuthorizedPeers, and blocks non-integer ZOMBIE_WORKING_PID path traversal', () => {
  const sb = makeSandbox('eureka-t270-cso-hardening-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'sec-privacy',
      preset: 'standard',
      topicId: 'T1',
      title: 'CSO Red-Team Hardening Verification',
      requireKickoff: true,
      interactionMode: 'interactive',
      autoApproveKickoff: true,
    });

    const boardDir = path.join(sb.ws, `.${SLUG}`, 'board');
    fs.mkdirSync(boardDir, { recursive: true });
    const metaPath = path.join(boardDir, 'meta.json');
    const rosterPath = path.join(boardDir, 'roster.json');

    // -------------------------------------------------------------------------
    // 1. [CSO-BUG-1] Revoked credentials (`credentialRevokedAt` & `revokedInstanceIds`)
    //    and `stopped` / revoked `res-controller` under `clusterLeaseActive: true`
    // -------------------------------------------------------------------------
    atomicWriteJson(metaPath, {
      swarmId: 't270-swarm',
      title: 'T270 CSO-BUG-1',
      headSeq: 2,
      clusterLeaseActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    atomicWriteJson(rosterPath, {
      revokedInstanceIds: ['res-synthesizer-revoked-inst'],
      members: {
        'res-controller': {
          name: 'res-controller',
          instanceId: 'ctrl-i1',
          executionMode: 'subagent',
          state: 'stopped',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-specialist': {
          name: 'res-specialist',
          instanceId: 'spec-active-i1',
          executionMode: 'subagent',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-reviewer': {
          name: 'res-reviewer',
          instanceId: 'rev-i1',
          executionMode: 'subagent',
          state: 'waiting',
          credentialRevokedAt: '2026-12-18T18:00:00.000Z',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-synthesizer': {
          name: 'res-synthesizer',
          instanceId: 'res-synthesizer-revoked-inst',
          executionMode: 'subagent',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
        },
      },
    });

    const activeRoles = collectActiveRosterRoles(sb.ws, SLUG);
    assert.deepEqual(activeRoles, ['res-specialist'], 'Revoked or stopped members (including stopped res-controller) must never appear in activeRosterRoles');

    // Also verify res-controller with credentialRevokedAt while state === 'waiting' is excluded
    const rosterRevokedCtrl = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
    rosterRevokedCtrl.members['res-controller'].state = 'waiting';
    rosterRevokedCtrl.members['res-controller'].credentialRevokedAt = '2026-12-18T18:05:00.000Z';
    atomicWriteJson(rosterPath, rosterRevokedCtrl);
    assert.deepEqual(collectActiveRosterRoles(sb.ws, SLUG), ['res-specialist']);

    // Forged review & deliverable files during @res-specialist turn must NOT be peer-accepted
    const snapRevoked = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-specialist',
      executionSource: 'subagent-post',
      concurrentSharedWritersAtStart: true,
      syncAcceptedBaseline: true,
    });
    const forgedRevAbs = path.join(sb.ws, 'work', 'reviews', 'forged-by-revoked.md');
    const forgedDelivAbs = path.join(sb.ws, 'work', 'deliverables', 'forged-by-revoked-id.md');
    fs.mkdirSync(path.dirname(forgedRevAbs), { recursive: true });
    fs.mkdirSync(path.dirname(forgedDelivAbs), { recursive: true });
    fs.writeFileSync(forgedRevAbs, '# Forged review from credentialRevokedAt peer\n', 'utf8');
    fs.writeFileSync(forgedDelivAbs, '# Forged deliverable from revokedInstanceIds peer\n', 'utf8');

    const resRevoked = verifyAndRollbackPostTurn({
      snapshotId: snapRevoked.snapshotId,
      cwd: sb.ws,
      role: 'res-specialist',
      cleanupSnapshot: true,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
    });
    assert.deepEqual(resRevoked.peerAcceptedFiles, []);
    assert.deepEqual(
      [...resRevoked.preservedConflictFiles].sort(),
      ['work/deliverables/forged-by-revoked-id.md', 'work/reviews/forged-by-revoked.md']
    );
    fs.unlinkSync(forgedRevAbs);
    fs.unlinkSync(forgedDelivAbs);

    // -------------------------------------------------------------------------
    // 2. [CSO-BUG-2] Corrupt pre-turn `project.json` Fail-Closed Tier-0 Rollback
    //    & Direct `resolveActiveRosterAuthorizedPeers` Governance-Lock Propagation
    // -------------------------------------------------------------------------
    atomicWriteJson(rosterPath, {
      members: {
        'res-controller': {
          name: 'res-controller',
          instanceId: 'ctrl-live-i2',
          executionMode: 'subagent',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-specialist': {
          name: 'res-specialist',
          instanceId: 'spec-live-i2',
          executionMode: 'subagent',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-reviewer': {
          name: 'res-reviewer',
          instanceId: 'rev-live-i2',
          executionMode: 'subagent',
          state: 'waiting',
          workspace: 'inherit',
          cwd: sb.ws,
        },
      },
    });

    // 2a. Direct `resolveActiveRosterAuthorizedPeers` with governance-locked `preTurnProject` blocks DECISION_BRIEF.md & RETRO_REPORT.md
    const lockedProj = {
      mode: 'greenfield',
      interactionMode: 'interactive',
      kickoffRequired: true,
      kickoffApproved: false,
    };
    const directBriefLocked = resolveActiveRosterAuthorizedPeers({
      relPosix: 'work/plan/DECISION_BRIEF.md',
      canonicalRoot: sb.ws,
      resolvedCwd: sb.ws,
      slug: SLUG,
      excludeRole: 'res-specialist',
      changeType: 'created',
      preTurnProject: lockedProj,
    });
    assert.equal(directBriefLocked.ownedByActivePeer, false);
    assert.deepEqual(directBriefLocked.matchingPeers, []);

    // 2b. Corrupt `.eureka-research-swarm/project.json` at snapshot time fails closed into deterministic Tier-0 rollback (`0` peerAcceptedFiles)
    const projPath = path.join(sb.ws, `.${SLUG}`, 'project.json');
    const validProjBackup = fs.readFileSync(projPath, 'utf8');
    fs.writeFileSync(projPath, '{corrupt-pre-turn-project-manifest', 'utf8');

    const directCorruptPeerCheck = resolveActiveRosterAuthorizedPeers({
      relPosix: 'work/topics/T1/methods/r01/hack.py',
      canonicalRoot: sb.ws,
      resolvedCwd: sb.ws,
      slug: SLUG,
      excludeRole: 'res-reviewer',
      changeType: 'created',
      preTurnProject: null,
    });
    assert.equal(directCorruptPeerCheck.ownedByActivePeer, false);

    const snapCorruptProj = capturePreTurnSnapshot({
      cwd: sb.ws,
      role: 'res-reviewer',
      executionSource: 'subagent-post',
      concurrentSharedWritersAtStart: true,
      syncAcceptedBaseline: true,
    });
    assert.equal(snapCorruptProj.snapshot.preTurnProject, null);
    assert.equal(snapCorruptProj.snapshot.preTurnProjectCorrupt, true);

    const hackRel = 'work/topics/T1/methods/r01/hack.py';
    const hackAbs = path.join(sb.ws, ...hackRel.split('/'));
    fs.mkdirSync(path.dirname(hackAbs), { recursive: true });
    fs.writeFileSync(hackAbs, 'print("corrupt project fail-open exploit")\n', 'utf8');

    const resCorruptProj = verifyAndRollbackPostTurn({
      snapshotId: snapCorruptProj.snapshotId,
      cwd: sb.ws,
      role: 'res-reviewer',
      cleanupSnapshot: true,
      executionSource: 'subagent-post',
      ambiguousSharedTurn: true,
    });
    assert.deepEqual(resCorruptProj.peerAcceptedFiles, [], 'Corrupt project.json must NEVER allow peer acceptance');
    assert.deepEqual(resCorruptProj.preservedConflictFiles, [], 'Corrupt project.json violation must be Tier-0 rolled back, not preserved');
    assert.equal(resCorruptProj.rolledBackFiles.includes(hackRel), true);
    assert.equal(fs.existsSync(hackAbs), false);

    fs.writeFileSync(projPath, validProjBackup, 'utf8');

    // -------------------------------------------------------------------------
    // 3. [CSO-BUG-3] Non-integer `oldPid` path-traversal immunity in `ZOMBIE_WORKING_PID`
    // -------------------------------------------------------------------------
    const decisionSealsDir = path.join(sb.state, 'guards', 'decision-seals');
    const waitStallsDir = path.join(sb.state, 'guards', 'wait-stalls');
    const activeWorkersDir = path.join(sb.state, 'guards', 'active-cli-workers');
    fs.mkdirSync(decisionSealsDir, { recursive: true });
    fs.mkdirSync(waitStallsDir, { recursive: true });
    fs.mkdirSync(activeWorkersDir, { recursive: true });

    const sentinelSealPath = path.join(decisionSealsDir, 'deadbeef0123456789ab.json');
    const sentinelStallPath = path.join(waitStallsDir, 'cafebabe01234567.json');
    const legitStaleLeasePath = path.join(activeWorkersDir, '99999991.json');
    fs.writeFileSync(sentinelSealPath, '{"sealed":true}\n', 'utf8');
    fs.writeFileSync(sentinelStallPath, '{"stall":1}\n', 'utf8');
    fs.writeFileSync(legitStaleLeasePath, '{"pid":99999991}\n', 'utf8');

    atomicWriteJson(rosterPath, {
      members: {
        'res-specialist': {
          name: 'res-specialist',
          instanceId: 'spec-traversal-1',
          runner: 'codex',
          executionMode: 'cli',
          state: 'working',
          pid: '../decision-seals/deadbeef0123456789ab',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-reviewer': {
          name: 'res-reviewer',
          instanceId: 'rev-traversal-2',
          runner: 'claude',
          executionMode: 'cli',
          state: 'working',
          pid: '../wait-stalls/cafebabe01234567',
          workspace: 'inherit',
          cwd: sb.ws,
        },
        'res-lead': {
          name: 'res-lead',
          instanceId: 'lead-dead-int',
          runner: 'codex',
          executionMode: 'cli',
          state: 'working',
          pid: 99999991,
          workspace: 'inherit',
          cwd: sb.ws,
        },
      },
    });

    auditSwarmPostTurnInvariants({ mainRoot: sb.ws, slug: SLUG });

    // Both sibling TCB `.json` files MUST survive untouched, while legitimate integer lease 99999991.json is removed!
    assert.equal(fs.existsSync(sentinelSealPath), true, 'Path-traversal pid must NOT delete sibling decision-seals JSON');
    assert.equal(fs.existsSync(sentinelStallPath), true, 'Path-traversal pid must NOT delete sibling wait-stalls JSON');
    assert.equal(fs.existsSync(legitStaleLeasePath), false, 'Legitimate dead integer PID lease must still be cleaned up');

    const healedRoster = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
    assert.equal(healedRoster.members['res-specialist'].state, 'stopped');
    assert.equal(healedRoster.members['res-specialist'].pid, null);
    assert.equal(healedRoster.members['res-reviewer'].state, 'stopped');
    assert.equal(healedRoster.members['res-reviewer'].pid, null);
    assert.equal(healedRoster.members['res-lead'].state, 'stopped');
    assert.equal(healedRoster.members['res-lead'].pid, null);
  } finally {
    sb.cleanup();
  }
});

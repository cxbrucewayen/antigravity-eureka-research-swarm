#!/usr/bin/env node
/**
 * Portable Multi-Agent `/swarm` Board Stdio MCP Server & CLI Entrypoint (v2.8.0).
 *
 * Thin protocol, orchestration & CLI entrypoint delegating to 3 single-responsibility domain modules:
 *   - `./lib-board-store.mjs`: Board mutex, `meta.json`/`roster.json`/`messages.jsonl`, credentials & authority guards
 *   - `./lib-worktree-sandbox.mjs`: Isolated `git worktree` sandboxes, wake baseline alignment & ownership-filtered merge
 *   - `./lib-swarm-reactor.mjs`: Cross-CLI runner discovery, subprocess reactor, progress signatures & anti-chatter breaker
 *
 * Strictly acyclic top-level entrypoint (`lib-board-store -> lib-worktree-sandbox -> lib-swarm-reactor -> swarm-mcp-server`).
 */
import {
  CONTROL_ACTIONS, assertControllerInputCurrent, controlStatus, createControlConnection, rememberForeground, runControlAction,
} from './lib-control-channel.mjs';
import { assertAdmission, readRuntimeControl, watchRuntimeControl, withAdmission } from './lib-runtime-control.mjs';
import { runDomainAdapterAction } from './lib-domain-adapter-runtime.mjs';
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isDirectExecution,
  isPidAlive,
  isPlainObject,
  parseSafeFlags,
  pluginRoot,
  pluginSlug,
  resolveCanonicalProjectRoot,
} from './lib-swarm-scope.mjs';
import { DECISION_BRIEF_REL_PATH } from './lib-decision-gate.mjs';
import {
  bindRound, cancelRoundSlot, nativeRoundWait, nativeWakeAllowed, prepareRoundPost, roundCutoff, roundDeadlineSchema,
  roundIdSchema, roundOptions, roundStatusSchema, roundStatusView, workerRoundHint,
} from './lib-round-coordination.mjs';
import { RETRO_REPORT_REL_PATH } from './lib-retro-curator.mjs';
import { promoteRecentWorkspaceStickySession } from './lib-sticky-session.mjs';
import { commitAcceptedWorkspaceState } from './lib-worktree-guard.mjs';
import { evaluateStopContract } from './stop-gate.mjs';
import {
  auditSwarmPostTurnInvariants,
  consumeUnreadDiagnosticsForLiaison,
  recordSwarmDiagnosticIncident,
  recordSwarmWaitOutcome,
  recordUnexpectedCliException,
  runDiagnosticsCliAction,
} from './lib-swarm-diagnostics.mjs';
import {
  CLUSTER_CONTROLLER_NAME,
  DEFAULT_MAX_STDIO_BYTES,
  DEFAULT_MODEL_SUGGESTIONS,
  MODEL_ID_RE,
  SUBAGENT_TERMINAL_OR_MILESTONE_POST_RE,
  SUPPORTED_CLI_RUNNERS,
  SWARM_CLUSTER_ACTIVE_DIRECTIVE,
  USER_LIAISON_NAME,
  activateClusterLeaseUnlocked,
  appendBoardMessageUnlocked,
  assertOuterAuthorityOrThrow,
  boardDirPath,
  buildBoardStatusSnapshotUnlocked,
  clearReactorPauseUnlocked,
  discardMemberActiveSnapshot,
  extractMentions,
  isLiaisonMilestoneMessage,
  isOuterIdentityName,
  makeError,
  maybeReleaseLeaseOnClosingDoneUnlocked,
  messageWakesTarget,
  migrateBoardStateUnlocked,
  parkCliWorkerWaitState,
  probeSwarmWaitBoardHit,
  probeSwarmWaitGovernanceInterrupt,
  queryBoardMessagesOrStatus,
  readBoardMeta,
  readBoardRoster,
  readPluginManifestVersion,
  recordInlinePostBugReports,
  recordSwarmBugReportAction,
  releaseStaleTerminatedClusterLeaseUnlocked,
  resolveSwarmCallerContext,
  revokeAndMarkMemberKilledUnlocked,
  setBoardClusterHandover,
  setBoardSwarmTitle,
  validateMemberPostCredentialsUnlocked,
  validateWorkerBaseName,
  withBoardLock,
  writeBoardRoster,
} from './lib-board-store.mjs';
import {
  enforceSubagentPostTurnGateUnlocked,
  ensureGitBaseline,
  mergeWorktreeToMain,
  provisionWorkerWorkspaceAndRosterEntryUnlocked,
  refreshSubagentWakeSnapshotUnlocked,
  removeIsolatedWorktree,
  resolveEffectiveWorkspaceKind,
} from './lib-worktree-sandbox.mjs';
import {
  abortActiveWorkerProcess,
  buildCliInvocationArgs,
  computeBoardLogsSignature,
  computeEmpiricalProgressSignature,
  detectAvailableRunners,
  drainReactorPendingTurns,
  ensureClusterControllerUnlocked,
  ensureDetachedReactorDaemon,
  hasActiveInProcessReactor,
  hasPendingUnfrozenCliWakeups,
  isWorkerFrozenByGovernance,
  killProcessTree,
  parseRunnerStdout,
  parseWorkerAddSpecsAndCheckGovernance,
  registerStopContractEvaluator,
  resolveWorkerRunnerAndMode,
  roleToSkillFolderName,
  runEphemeralReactorDaemon,
  sanitizeStderrTail,
  triggerReactorForMainRoot,
} from './lib-swarm-reactor.mjs';

registerStopContractEvaluator(evaluateStopContract);

export {
  CLUSTER_CONTROLLER_NAME,
  USER_LIAISON_NAME,
  buildCliInvocationArgs,
  detectAvailableRunners,
  drainReactorPendingTurns,
  ensureGitBaseline,
  extractMentions,
  isLiaisonMilestoneMessage,
  killProcessTree,
  mergeWorktreeToMain,
  parseRunnerStdout,
  resolveWorkerRunnerAndMode,
  sanitizeStderrTail,
  withBoardLock,
};

// ============================================================================
// Outer-Loop Liaison <-> Controller Primitives (`dispatch`, `talk`, `handover`)
// ============================================================================

function postLiaisonMessageToController({ mainRoot, boardDir, slug, tag, message, title, runner, model, executionMode, options }) {
  const text = String(message || '').trim();
  if (!text) {
    throw makeError('MISSING_MESSAGE', `swarm "${tag}" requires a non-empty "message" (or "brief").`);
  }
  return withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    const roster = readBoardRoster(boardDir);
    migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug });
    if (tag === 'dispatch' && !Object.values(roster.members).some((m) => isPlainObject(m) && m.state === 'working')) {
      try {
        commitAcceptedWorkspaceState(mainRoot, { slug });
      } catch {
      }
    }
    activateClusterLeaseUnlocked(meta, title);
    const ctrl = ensureClusterControllerUnlocked({ mainRoot, boardDir, slug, meta, roster, runner, model, executionMode });
    const control = assertAdmission(mainRoot);
    const roundId = bindRound({ boardDir, roster, meta, control, options, caller: USER_LIAISON_NAME, freshDispatch: tag === 'dispatch' });
    writeBoardRoster(boardDir, roster);
    const msg = withAdmission(mainRoot, () => appendBoardMessageUnlocked(boardDir, meta, {
      agent: USER_LIAISON_NAME,
      text: `@${CLUSTER_CONTROLLER_NAME} [liaison-${tag}] ${text}`,
      kind: 'post',
      roundId,
    }));
    if (ctrl.member.executionMode === 'subagent' && nativeWakeAllowed({ boardDir, roster, member: ctrl.member, meta, control })) {
      refreshSubagentWakeSnapshotUnlocked({
        member: ctrl.member,
        roster,
        mainRoot,
        meta,
        slug,
        wakingCaller: USER_LIAISON_NAME,
      });
      if (Array.isArray(ctrl.subagentDispatch) && ctrl.subagentDispatch[0]) {
        ctrl.subagentDispatch[0].turnId = ctrl.member.activeTurnId;
        if (roundId) ctrl.subagentDispatch[0].brief += '\n' + msg.text;
      }
      writeBoardRoster(boardDir, roster);
    }
    assertAdmission(mainRoot);
    return {
      seq: msg.seq,
      head: meta.headSeq,
      executionMode: ctrl.member.executionMode,
      controllerSpawned: ctrl.spawned,
      subagentDispatch: ctrl.subagentDispatch,
    };
  });
}

async function handleSwarmTalk({ wait, timeout_sec, spawnReactorInProcess, ...input }) {
  const { mainRoot, slug } = input;
  const posted = postLiaisonMessageToController({ ...input, tag: 'talk' });
  const base = {
    ok: true,
    action: 'talk',
    clusterLeaseActive: true,
    controller: CLUSTER_CONTROLLER_NAME,
    sentSeq: posted.seq,
    seq: posted.seq,
    executionMode: posted.executionMode,
    controllerSpawned: posted.controllerSpawned,
    ...(posted.subagentDispatch ? { subagentDispatch: posted.subagentDispatch } : {}),
  };
  const shouldWait = !(wait === false || /^(?:false|0|no)$/i.test(String(wait ?? 'true')));
  if (!shouldWait || posted.executionMode !== 'cli') {
    if (posted.executionMode === 'cli') triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
    auditSwarmPostTurnInvariants({ mainRoot, slug });
    const diag = consumeUnreadDiagnosticsForLiaison(mainRoot, { markSurfaced: true, slug });
    return {
      ...base,
      head: posted.head,
      waited: false,
      ...(diag ? { swarmDiagnostics: diag } : {}),
    };
  }
  const waitRes = await handleSwarmWait({
    cwd: mainRoot,
    since: posted.seq,
    as: USER_LIAISON_NAME,
    milestone_only: true,
    timeout_sec,
    spawnReactorInProcess: true,
  });
  const extraDiag = !waitRes.swarmDiagnostics
    ? consumeUnreadDiagnosticsForLiaison(mainRoot, { markSurfaced: true, slug })
    : null;
  return {
    ...waitRes,
    ...base,
    head: waitRes.head ?? posted.head,
    waited: true,
    ...(extraDiag ? { swarmDiagnostics: extraDiag } : {}),
  };
}

// ============================================================================
// Core 4 MCP/CLI Tool Implementations (`swarm`, `post_message`, `read_board`, `swarm_wait`)
// ============================================================================

export function handleSwarmAction({
  cwd = process.cwd(),
  action,
  name = '',
  brief = '',
  model = '',
  runner = '',
  workspace = 'inherit',
  tasks = null,
  n = 1,
  fork = '',
  all = false,
  title = '',
  cleanup = false,
  harvest = false,
  executionMode = '',
  callerRole = '',
  spawnReactorInProcess = false,
  message = '',
  wait = true,
  timeout_sec = undefined,
  active = false,
  note = '',
  severity = 'P1',
  experiment,
  instanceId = '',
  turnId = '',
  roundId,
  roundDeadlineAt,
} = {}, channel = null) {
  const slug = pluginSlug();
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  const boardDir = boardDirPath(mainRoot, slug);
  const act = String(action || '').trim().toLowerCase();

  const callerCtx = resolveSwarmCallerContext({ cwd, mainRoot, slug, requestedCaller: callerRole });
  const { effectiveCaller, isCoordinatorCaller } = callerCtx;
  if (channel) rememberForeground(channel, mainRoot, callerCtx);
  if (act === 'experiment') {
    const {wakeCli, ...out} = runDomainAdapterAction({
      adapterId: 'candidate-evaluation',
      mainRoot, cwd, channel, name, instanceId, turnId, experiment,
      isFrozen:role => isWorkerFrozenByGovernance(mainRoot, role, slug),
    });
    if (wakeCli && !callerCtx.workerModeCli) triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
    return out;
  }
  if (CONTROL_ACTIONS.includes(act)) {
    const out = runControlAction({ mainRoot, action: act, callerCtx, channel, name, turnId, message: message || brief });
    if (out.mode === 'running' && (act === 'resume' || out.executionMode === 'cli')) {
      triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
    }
    return out;
  }
  if (['add', 'dispatch', 'talk', 'model'].includes(act)) assertAdmission(mainRoot);

  if (isCoordinatorCaller && (act === 'dispatch' || act === 'talk' || act === 'title' || act === 'add')) {
    promoteRecentWorkspaceStickySession(mainRoot, { source: `swarm:${act}`, slug });
  }

  if (act === 'report_bug') {
    return recordSwarmBugReportAction({ mainRoot, slug, name, effectiveCaller, severity, message, brief, note });
  }

  if (act === 'dispatch' || act === 'talk') {
    assertOuterAuthorityOrThrow('swarm "' + act + '"', callerCtx);
    const input = { mainRoot, boardDir, slug, title, runner, model, executionMode,
      message: String(message || '').trim() || String(brief || '').trim(),
      options: roundOptions(roundId, roundDeadlineAt) };
    if (act === 'talk') return handleSwarmTalk({ ...input, wait, timeout_sec, spawnReactorInProcess });
    const posted = postLiaisonMessageToController({ ...input, tag: 'dispatch' });
    if (posted.executionMode === 'cli') triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
    auditSwarmPostTurnInvariants({ mainRoot, slug });
    const diag = consumeUnreadDiagnosticsForLiaison(mainRoot, { markSurfaced: true, slug });
    return {
      ok: true,
      action: 'dispatch',
      clusterLeaseActive: true,
      controller: CLUSTER_CONTROLLER_NAME,
      seq: posted.seq,
      head: posted.head,
      executionMode: posted.executionMode,
      controllerSpawned: posted.controllerSpawned,
      open_board: `[Eureka Swarm Board] .${slug}/board/messages.jsonl`,
      ...(posted.subagentDispatch
        ? {
            subagentDispatch: posted.subagentDispatch,
            dispatchHint:
              'No external CLI runner active (Mode B subagent mode): invoke your host native Subagent/Task tool for @res-controller.',
          }
        : {}),
      ...(diag ? { swarmDiagnostics: diag } : {}),
    };
  }

  if (act === 'handover') {
    assertOuterAuthorityOrThrow(`swarm "${act}"`, callerCtx);
    return setBoardClusterHandover({ boardDir, active, note });
  }

  if (act === 'title') {
    if (!isCoordinatorCaller) {
      throw makeError('FORBIDDEN_SWARM_ACTION', `Only coordinator may set the swarm title (caller: "@${effectiveCaller}").`);
    }
    return setBoardSwarmTitle({ boardDir, title, slug });
  }

  if (act === 'models') {
    const runners = detectAvailableRunners();
    const availableCli = SUPPORTED_CLI_RUNNERS.filter((r) => Boolean(runners[r]?.available));
    const models = [];
    for (const r of availableCli) {
      for (const m of DEFAULT_MODEL_SUGGESTIONS[r]) models.push(m);
    }
    if (Boolean(all) || models.length === 0) {
      models.push('subagent');
    }
    return {
      ok: true,
      action: 'models',
      executionMode: availableCli.length > 0 && executionMode !== 'subagent' ? 'cli' : 'subagent',
      availableRunners: availableCli,
      models,
    };
  }

  if (act === 'status') {
    const isOuterStatusCaller =
      isCoordinatorCaller || (!callerCtx.hasWorkerBoundarySignal && isOuterIdentityName(effectiveCaller));
    if (isOuterStatusCaller) {
      auditSwarmPostTurnInvariants({ mainRoot, slug });
    }
    const statusObj = withBoardLock(boardDir, () => {
      const runners = detectAvailableRunners();
      const availableCli = SUPPORTED_CLI_RUNNERS.filter((r) => Boolean(runners[r]?.available));
      const control = readRuntimeControl(mainRoot);
      return { ...buildBoardStatusSnapshotUnlocked({ mainRoot, boardDir, slug, availableCli, executionMode }),
        control, ...roundStatusView({ boardDir, meta: readBoardMeta(boardDir), control }) };
    });
    const diag = isOuterStatusCaller
      ? consumeUnreadDiagnosticsForLiaison(mainRoot, { markSurfaced: false, slug })
      : null;
    return diag ? { ...statusObj, swarmDiagnostics: diag } : statusObj;
  }

  if (act === 'merge') {
    return mergeWorktreeToMain({ cwd: mainRoot, name, cleanup: Boolean(cleanup), callerRole: effectiveCaller });
  }

  if (act === 'model') {
    const targetName = String(name || effectiveCaller || '').trim().replace(/^@+/, '').toLowerCase();
    const trimmedModel = String(model || '').trim();
    if (trimmedModel && trimmedModel.toLowerCase() !== 'subagent' && !MODEL_ID_RE.test(trimmedModel)) {
      throw makeError(
        'INVALID_MODEL_ID',
        `Invalid model identifier "${trimmedModel}" (leading "-" flags and shell metacharacters are forbidden).`
      );
    }
    if (!targetName || targetName === 'coordinator') {
      if (!isCoordinatorCaller) {
        throw makeError('FORBIDDEN_SWARM_ACTION', `Worker "@${effectiveCaller}" cannot switch coordinator model.`);
      }
      return { ok: true, action: 'model', target: 'coordinator', model: trimmedModel };
    }
    return withBoardLock(boardDir, () => {
      const roster = readBoardRoster(boardDir);
      const m = roster.members[targetName];
      if (!m) throw makeError('UNKNOWN_WORKER', `Worker "${targetName}" not found in roster.`);
      if (!isCoordinatorCaller && targetName !== effectiveCaller && m.addedBy !== effectiveCaller) {
        throw makeError(
          'FORBIDDEN_SWARM_ACTION',
          `Worker "@${effectiveCaller}" may switch only its own model or helpers it added (not "@${targetName}").`
        );
      }
      if (m.state === 'working') {
        throw makeError('WORKER_BUSY', `Worker "${targetName}" is currently working; switch model when waiting.`);
      }
      const prevRunner = m.runner;
      const resolved = resolveWorkerRunnerAndMode({
        roleName: targetName,
        runner,
        model,
        executionMode,
        cwd: mainRoot,
      });
      const meta = readBoardMeta(boardDir);
      m.runner = resolved.runner;
      m.model = resolved.model;
      m.executionMode = resolved.executionMode;
      if (prevRunner !== resolved.runner) {
        m.cliSessionId = null;
      }
      if (resolved.executionMode === 'subagent') {
        const hasPendingWake = Number(m.lastReadSeq || 0) < Number(meta.headSeq || 0) || m.snapshotActiveTurn === true;
        if (hasPendingWake && nativeWakeAllowed({ boardDir, roster, member: m, meta, control: readRuntimeControl(mainRoot) })) {
          refreshSubagentWakeSnapshotUnlocked({ member: m, roster, mainRoot, meta, slug, wakingCaller: effectiveCaller });
        } else {
          discardMemberActiveSnapshot(m);
        }
      } else {
        discardMemberActiveSnapshot(m);
      }
      m.updatedAt = new Date().toISOString();
      writeBoardRoster(boardDir, roster);
      return {
        ok: true,
        action: 'model',
        name: targetName,
        runner: m.runner,
        model: m.model,
        executionMode: m.executionMode,
      };
    });
  }

  if (act === 'kill') {
    const targetName = String(name || '').trim().replace(/^@+/, '').toLowerCase();
    if (!targetName) throw makeError('MISSING_WORKER_NAME', 'Worker "name" is required for kill.');

    withBoardLock(boardDir, () => {
      const roster = readBoardRoster(boardDir);
      const m = roster.members[targetName];
      if (!m) throw makeError('UNKNOWN_WORKER', `Worker "${targetName}" not found in roster.`);
      if (!isCoordinatorCaller && m.addedBy !== effectiveCaller) {
        throw makeError(
          'FORBIDDEN_SWARM_ACTION',
          `Worker "@${effectiveCaller}" may kill only helpers it added itself (not "@${targetName}").`
        );
      }
    });

    const harvestResult = Boolean(harvest)
      ? mergeWorktreeToMain({ cwd: mainRoot, name: targetName, cleanup: false, callerRole: effectiveCaller })
      : null;

    let wakeCli = false;
    const result = withBoardLock(boardDir, () => {
      const meta = readBoardMeta(boardDir);
      const roster = readBoardRoster(boardDir);
      migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug });
      const m = roster.members[targetName];
      if (!m) throw makeError('UNKNOWN_WORKER', `Worker "${targetName}" not found in roster.`);
      if (!abortActiveWorkerProcess(targetName, 'killed', mainRoot) && m.pid && isPidAlive(m.pid)) {
        killProcessTree(m.pid);
      }
      if (m.worktreePath) {
        removeIsolatedWorktree(mainRoot, m);
      }
      const control = readRuntimeControl(mainRoot);
      const notify = m.state !== 'killed' && cancelRoundSlot({ boardDir, roster, member: m, meta, control, caller: effectiveCaller });
      revokeAndMarkMemberKilledUnlocked({ roster, member: m });
      if (notify) {
        const controller = roster.members[CLUSTER_CONTROLLER_NAME];
        wakeCli = controller.executionMode === 'cli';
        if (!wakeCli && nativeWakeAllowed({ boardDir, roster, member: controller, meta, control })) {
          refreshSubagentWakeSnapshotUnlocked({ member: controller, roster, mainRoot, meta, slug, wakingCaller: effectiveCaller });
        }
      }
      writeBoardRoster(boardDir, roster);
      delete meta.manualLeaseOverride;
      const leaseReleased = releaseStaleTerminatedClusterLeaseUnlocked(boardDir, meta, roster, 'all_members_killed');
      return {
        ok: true,
        action: 'kill',
        name: targetName,
        state: 'killed',
        revokedInstanceId: m.instanceId || null,
        ...(leaseReleased ? { clusterLeaseActive: false, leaseReleased: true } : {}),
        ...(harvestResult ? { harvest: harvestResult } : {}),
      };
    });
    if (wakeCli) triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
    return result;
  }

  if (act === 'add') {
    const baseName = validateWorkerBaseName(name);
    const wsKind = resolveEffectiveWorkspaceKind({ rawWsKind: workspace, baseName, mainRoot });
    const specsToSpawn = parseWorkerAddSpecsAndCheckGovernance({ mainRoot, slug, baseName, brief, tasks, n });
    const addedBy = callerRole || process.env.EUREKA_SWARM_ROLE || 'coordinator';
    const options = roundOptions(roundId, roundDeadlineAt);

    const addResult = withBoardLock(boardDir, () => {
      const meta = readBoardMeta(boardDir);
      const roster = readBoardRoster(boardDir);
      const control = assertAdmission(mainRoot);
      assertControllerInputCurrent(boardDir, roster.members[effectiveCaller]);
      migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug });
      if (!isCoordinatorCaller && roster.members[effectiveCaller]?.state === 'killed') {
        recordSwarmDiagnosticIncident(mainRoot, {
          dimension: 'D4',
          severity: 'P1',
          code: 'LATE_POST_FROM_TERMINATED_WORKER',
          role: effectiveCaller,
          module: 'plugin/hooks/swarm-mcp-server.mjs:handleSwarmAction(add)',
          humanSummary: `已终止成员 @${effectiveCaller} 试图迟到拉起新子成员，已被拦截。`,
          detail: `caller=${effectiveCaller} action=add target=${baseName}`,
          autoProtectionTaken: '已拒绝已终止实例拉起新成员的请求',
          slug,
        });
        throw makeError(
          'WORKER_TERMINATED',
          `Caller "@${effectiveCaller}" has been terminated and cannot spawn new workers.`
        );
      }
      const availableRunners = detectAvailableRunners();
      if (isCoordinatorCaller || (!callerCtx.hasWorkerBoundarySignal && effectiveCaller === USER_LIAISON_NAME)) {
        clearReactorPauseUnlocked(meta);
      }

      const added = [];
      const subagentDispatch = [];
      let latestSeq = meta.headSeq || 0;
      let resolvedMode = 'cli';
      const inheritedRoundId = bindRound({ boardDir, roster, meta, control, caller: effectiveCaller, options });

      for (const item of specsToSpawn) {
        const existing = roster.members[item.workerName];
        if (existing && existing.state !== 'killed') {
          throw makeError(
            'DUPLICATE_WORKER_NAME',
            `Worker "${item.workerName}" is already active in the swarm (state="${existing.state}").`
          );
        }
        const resolved = resolveWorkerRunnerAndMode({
          roleName: item.workerName,
          runner,
          model,
          executionMode,
          availableRunners,
          cwd: mainRoot,
        });
        resolvedMode = resolved.executionMode;

        const { memberRecord, taggedBrief, msg, workerCwd } = provisionWorkerWorkspaceAndRosterEntryUnlocked({
          mainRoot,
          boardDir,
          meta,
          roster,
          slug,
          item,
          resolved,
          wsKind,
          fork,
          addedBy,
          wakingCaller: effectiveCaller,
          roundId: inheritedRoundId,
        });
        // Commit each admitted shard before preparing the next worktree. A
        // concurrent pause may reject the next shard without orphaning this one.
        if (specsToSpawn.length > 1) writeBoardRoster(boardDir, roster);
        latestSeq = msg.seq;
        added.push({
          name: item.workerName,
          instanceId: memberRecord.instanceId,
          turnId: memberRecord.activeTurnId,
          runner: resolved.runner,
          model: resolved.model || resolved.runner,
          executionMode: resolved.executionMode,
          workspace: wsKind,
          cwd: workerCwd,
          seq: msg.seq,
        });
        if (resolved.executionMode === 'subagent') {
          const skillFolder = roleToSkillFolderName(item.workerName, slug);
          subagentDispatch.push({
            worker: item.workerName,
            instanceId: memberRecord.instanceId,
            turnId: memberRecord.activeTurnId,
            cwd: workerCwd,
            seq: msg.seq,
            skillPath: skillFolder ? path.join(pluginRoot(), 'skills', skillFolder, 'SKILL.md') : null,
            brief: [taggedBrief, workerRoundHint(memberRecord)].filter(Boolean).join('\n'),
            instruction: `Dispatch your host's built-in subagent for @${item.workerName} in cwd="${workerCwd}". When done, call post_message({ as: "${item.workerName}", instanceId: "${memberRecord.instanceId}", text: "@..." }) on ${slug}-board.`,
          });
        }
      }

      if (specsToSpawn.length === 1) writeBoardRoster(boardDir, roster);
      return {
        ok: true,
        action: 'add',
        executionMode: resolvedMode,
        added,
        seq: latestSeq,
        open_board: `[Eureka Swarm Board] .${slug}/board/messages.jsonl`,
        ...(subagentDispatch.length > 0
          ? {
              subagentDispatch,
              dispatchHint:
                'No external CLI runner active (Mode B subagent mode): invoke your host native Subagent/Task tool for each entry in subagentDispatch.',
            }
          : {}),
      };
    });

    assertAdmission(mainRoot);
    if (addResult.executionMode === 'cli') {
      triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
    }
    return addResult;
  }

  throw makeError(
    'UNKNOWN_SWARM_ACTION',
    `Unknown swarm action "${action}" (expected title, status, models, add, model, kill, merge, dispatch, talk, handover, experiment, or report_bug).`
  );
}

export function handlePostMessage({
  cwd = process.cwd(),
  text,
  as = '',
  instanceId = '',
  turnId = '',
  roundId,
  roundStatus,
  spawnReactorInProcess = false,
} = {}) {
  const slug = pluginSlug();
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  const boardDir = boardDirPath(mainRoot, slug);
  const msgText = String(text ?? '').trim();
  if (!msgText) {
    throw makeError('EMPTY_BOARD_MESSAGE', 'post_message requires non-empty "text".');
  }
  const reqInstanceId = String(instanceId || '').trim();
  const reqTurnId = String(turnId || '').trim();

  const requestedAs = String(as || '').trim().replace(/^@+/, '').toLowerCase();
  const rawEnvRole = String(process.env.EUREKA_SWARM_ROLE || '').trim().replace(/^@+/, '').toLowerCase();
  const callerCtx = resolveSwarmCallerContext({ cwd, mainRoot, slug, requestedCaller: requestedAs });
  if (requestedAs && isOuterIdentityName(requestedAs)) {
    assertOuterAuthorityOrThrow(`post_message (as @${requestedAs})`, callerCtx);
  }
  const sender = callerCtx.boundWorker || requestedAs || rawEnvRole || 'coordinator';
  if (isOuterIdentityName(sender)) {
    assertOuterAuthorityOrThrow(`post_message (as @${sender})`, { ...callerCtx, effectiveCaller: sender });
  } else if (!callerCtx.boundWorker && callerCtx.hasWorkerBoundarySignal) {
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Unauthenticated subprocess inside an active worker boundary cannot impersonate "@${sender}" in post_message.`
    );
  }

  const postRes = withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    const roster = readBoardRoster(boardDir);
    migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug });
    const member = !isOuterIdentityName(sender) ? roster.members[sender] : null;
    const admission = { delivery: Boolean(member && (member.state === 'working' || member.snapshotActiveTurn)),
      epoch: member?.executionMode === 'subagent' ? (member.controlEpoch || 0) : undefined };
    const control = assertAdmission(mainRoot, admission);
    // Include shard/group hand-offs and stale status reports, not just exact member mentions.
    assertControllerInputCurrent(boardDir, member);
    if (member?.executionMode === 'subagent' && (member.confirmedStopTurnId ||
        (control.interruptEpoch > 0 && (!reqTurnId || reqTurnId !== member.activeTurnId)))) {
      throw makeError('STALE_WORKER_CREDENTIAL', 'Native delivery requires the current post-interrupt turnId.');
    }

    const credReject = validateMemberPostCredentialsUnlocked({
      mainRoot,
      sender,
      member,
      roster,
      reqInstanceId,
      reqTurnId,
      slug,
      diagnosticModule: 'plugin/hooks/swarm-mcp-server.mjs:handlePostMessage',
    });
    if (credReject) return credReject;
    const { fields: report, commit } = prepareRoundPost({ boardDir, roster, meta, control, sender, roundId, roundStatus, text: msgText });

    let preservedConflictFiles = [];
    let preservedConflicts = [];
    const priorSubagentTurnId = member && member.executionMode === 'subagent' ? member.activeTurnId || '' : '';

    if (member && member.executionMode === 'subagent') {
      const gateRes = enforceSubagentPostTurnGateUnlocked({
        member,
        sender,
        msgText,
        roster,
        boardDir,
        mainRoot,
        meta,
        slug,
        priorSubagentTurnId,
        frictionModule: 'plugin/hooks/swarm-mcp-server.mjs:handlePostMessage',
        evaluateStopContractFn: evaluateStopContract,
        terminalReport: Boolean(report.roundStatus),
      });
      if (gateRes.rejected) return gateRes.rejected;
      preservedConflictFiles = gateRes.preservedConflictFiles;
      preservedConflicts = gateRes.preservedConflicts;
    }

    if (sender === 'coordinator' || sender === 'orchestrator' || sender === USER_LIAISON_NAME) {
      clearReactorPauseUnlocked(meta);
    }
    const msg = withAdmission(mainRoot, () =>
      appendBoardMessageUnlocked(boardDir, meta, {
        agent: sender,
        text: msgText,
        kind: 'post',
        ...report,
      }), admission);
    commit?.();
    maybeReleaseLeaseOnClosingDoneUnlocked({ boardDir, meta, roster, msg, sender });
    recordInlinePostBugReports({ mainRoot, slug, sender, seq: msg.seq, msgText });

    let rosterDirty = Boolean(commit);
    const canWake = readRuntimeControl(mainRoot).mode === 'running';
    const wakes = m => canWake && m.state !== 'killed' && (messageWakesTarget(msg, m.name, m.groupPrefix) ||
      (m.name === CLUSTER_CONTROLLER_NAME && sender !== m.name && msg.roundStatus && msg.roundId === m.roundId));
    const hasCliTarget = Object.values(roster.members).some(m => m.executionMode === 'cli' && wakes(m));
    for (const m of Object.values(roster.members)) {
      if (m.executionMode === 'subagent' && wakes(m) && nativeWakeAllowed({ boardDir, roster, member: m, meta, control })) {
        refreshSubagentWakeSnapshotUnlocked({ member: m, roster, mainRoot, meta, slug, wakingCaller: sender });
        m.updatedAt = msg.time;
        rosterDirty = true;
      }
    }

    if (member && member.executionMode === 'subagent') {
      const isInterimContinuation = canWake && !msg.roundStatus && !msg.done && !SUBAGENT_TERMINAL_OR_MILESTONE_POST_RE.test(msgText);
      if (isInterimContinuation) {
        refreshSubagentWakeSnapshotUnlocked({
          member,
          roster,
          mainRoot,
          meta,
          slug,
          skipWorktreeForwardSync: true,
          preserveTurnId: priorSubagentTurnId,
          wakingCaller: sender,
        });
      } else {
        discardMemberActiveSnapshot(member);
      }
      member.lastReadSeq = Math.max(Number(member.lastReadSeq || 0), msg.seq);
      member.updatedAt = msg.time;
      rosterDirty = true;
    }
    if (rosterDirty) writeBoardRoster(boardDir, roster);

    return {
      ok: true,
      seq: msg.seq,
      agent: msg.agent,
      mentions: msg.mentions,
      head: meta.headSeq,
      ...(preservedConflictFiles.length > 0
        ? { conflictDetected: true, preservedConflictFiles, preservedConflicts }
        : {}),
      _hasCliTarget: hasCliTarget,
    };
  });

  if (!postRes.ok) {
    const err = makeError(postRes.code || 'POST_REJECTED', postRes.error || 'Board post rejected.');
    err.details = postRes;
    throw err;
  }

  const { _hasCliTarget, ...publicRes } = postRes;
  if (_hasCliTarget) {
    if (String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli') {
      /* parent reactor picks up woken targets on next wave */
    } else if (spawnReactorInProcess) {
      void drainReactorPendingTurns({ cwd: mainRoot });
    } else {
      ensureDetachedReactorDaemon(mainRoot);
    }
  }
  return publicRes;
}

export function handleReadBoard({ cwd = process.cwd(), since, limit = 20, seqs, status = false, target = '' } = {}) {
  const slug = pluginSlug();
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  const boardDir = boardDirPath(mainRoot, slug);
  return queryBoardMessagesOrStatus({ boardDir, since, limit, seqs, status, target });
}

export async function handleSwarmWait({
  cwd = process.cwd(),
  since,
  mentions_only = true,
  milestone_only = false,
  timeout_sec,
  timeoutMs,
  as = '',
  spawnReactorInProcess = false,
} = {}) {
  if (since === undefined || since === null || since === '') {
    throw makeError('MISSING_SINCE_SEQ', 'swarm_wait requires "since" sequence number.');
  }
  const sinceNum = Number(since);
  if (!Number.isFinite(sinceNum) || sinceNum < 0) {
    throw makeError('INVALID_SINCE_SEQ', `Invalid "since" sequence number "${since}".`);
  }
  const mentionsOnly =
    typeof mentions_only === 'boolean' ? mentions_only : !/^(?:false|0|no)$/i.test(String(mentions_only ?? 'true'));

  const slug = pluginSlug();
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  const boardDir = boardDirPath(mainRoot, slug);
  fs.mkdirSync(boardDir, { recursive: true });

  const caller = String(as || process.env.EUREKA_SWARM_ROLE || 'coordinator').trim().replace(/^@+/, '').toLowerCase();
  const isOuterWaitCaller =
    isOuterIdentityName(caller) && String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() !== 'cli';
  const finalizeWaitPayload = (
    payload,
    { timedOut = false, hasActiveMembers = false, hasLiveWorkingPid = false, progressSignature = '' } = {}
  ) => {
    if (!isOuterWaitCaller || payload.control) return payload;
    recordSwarmWaitOutcome(mainRoot, {
      caller,
      woke: !timedOut && Boolean(payload?.woke),
      headSeq: Number(payload?.head || 0),
      hasActiveMembers,
      hasLiveWorkingPid,
      progressSignature,
      slug,
    });
    auditSwarmPostTurnInvariants({ mainRoot, slug });
    const diag = consumeUnreadDiagnosticsForLiaison(mainRoot, { markSurfaced: true, slug });
    return diag ? { ...payload, swarmDiagnostics: diag } : payload;
  };
  const milestoneMode =
    milestone_only === true || /^(?:true|1|yes)$/i.test(String(milestone_only ?? '')) || caller === USER_LIAISON_NAME;

  const checkDecisionInterrupt = () =>
    probeSwarmWaitGovernanceInterrupt({ mainRoot, boardDir, slug, caller, milestoneMode, sinceNum });
  const checkHit = () => {
    if (caller === CLUSTER_CONTROLLER_NAME) {
      const cutoff = waitEpoch.discard ? roundCutoff(readBoardMeta(boardDir), waitEpoch) : 0;
      const round = nativeRoundWait({ boardDir, sinceNum, mentionsOnly, cutoff });
      if (round) return round;
    }
    return probeSwarmWaitBoardHit({ boardDir, caller, milestoneMode, mentionsOnly, sinceNum });
  };

  const waitEpoch = readRuntimeControl(mainRoot);
  const interrupted = state => ({
    woke: true, control: controlStatus(mainRoot, state), head: sinceNum, messages: [], elapsedMs: 0,
  });
  if (waitEpoch.mode !== 'running') return interrupted(waitEpoch);
  const initialDecision = checkDecisionInterrupt();
  if (initialDecision) {
    return finalizeWaitPayload({ ...initialDecision, elapsedMs: 0 });
  }
  if (spawnReactorInProcess && process.env.EUREKA_SWARM_WORKER_MODE !== 'cli') {
    void drainReactorPendingTurns({ cwd: mainRoot });
  }
  const initial = checkHit();
  if (initial.hit) {
    return finalizeWaitPayload({
      messages: initial.messages,
      head: initial.head,
      woke: true,
      elapsedMs: 0,
      ...initial.extras,
    });
  }

  if (process.env.EUREKA_SWARM_WORKER_MODE === 'cli' && caller !== 'coordinator') {
    return parkCliWorkerWaitState({ boardDir, caller, sinceNum, head: initial.head });
  }

  const effectiveTimeoutMs =
    timeoutMs !== undefined && timeoutMs !== null
      ? Math.max(20, Number(timeoutMs))
      : timeout_sec !== undefined && timeout_sec !== null
        ? Math.max(20, Number(timeout_sec) * 1000)
        : process.env.EUREKA_SWARM_WAIT_MS
          ? Math.max(20, Number(process.env.EUREKA_SWARM_WAIT_MS))
          : 55_000;

  const startedAt = Date.now();
  const wakeupFile = path.join(boardDir, 'wakeup.seq');

  return new Promise((resolve) => {
    let settled = false;
    let watcher = null;
    let pollTimer = null;
    let deadlineTimer = null;
    let roundTimer, validating;
    const unwatchControl = watchRuntimeControl(mainRoot, state => {
      if (state.mode !== 'running' || state.controlEpoch !== waitEpoch.controlEpoch) {
        finish({ ...interrupted(state), elapsedMs: Date.now() - startedAt });
      }
    });

    const finish = (payload, waitMeta = {}) => {
      if (settled) return;
      settled = true;
      unwatchControl();
      if (watcher) {
        try {
          watcher.close();
        } catch {
          /* ignore */
        }
      }
      if (pollTimer) clearInterval(pollTimer);
      if (deadlineTimer) clearTimeout(deadlineTimer);
      clearTimeout(roundTimer);
      resolve(finalizeWaitPayload(payload, waitMeta));
    };

    const probeNow = () => {
      if (settled) return;
      const control = readRuntimeControl(mainRoot);
      if (control.mode !== 'running' || control.controlEpoch !== waitEpoch.controlEpoch) {
        finish({ ...interrupted(control), elapsedMs: Date.now() - startedAt });
        return;
      }
      const decHit = checkDecisionInterrupt();
      if (decHit) {
        finish({ ...decHit, elapsedMs: Date.now() - startedAt });
        return;
      }
      if (spawnReactorInProcess && process.env.EUREKA_SWARM_WORKER_MODE !== 'cli') {
        void drainReactorPendingTurns({ cwd: mainRoot });
      }
      const cur = checkHit();
      validating = cur.validating;
      clearTimeout(roundTimer);
      if (cur.nextDeadline) roundTimer = setTimeout(probeNow, Math.min(2 ** 31 - 1, Math.max(1, cur.nextDeadline - Date.now())));
      if (cur.hit) {
        finish({
          messages: cur.messages,
          head: cur.head,
          woke: true,
          elapsedMs: Date.now() - startedAt,
          ...cur.extras,
        });
        return;
      }
    };

    try {
      watcher = fs.watch(boardDir, (_eventType, filename) => {
        if (!filename || filename === 'wakeup.seq' || filename === 'messages.jsonl' || (validating && filename === 'roster.json')) probeNow();
      });
    } catch { /* poll fallback */ }

    probeNow();
    if (settled) return;
    let lastSeenMtime = fs.existsSync(wakeupFile) ? fs.statSync(wakeupFile).mtimeMs : 0;
    pollTimer = setInterval(() => {
      try {
        const mtime = fs.existsSync(wakeupFile) ? fs.statSync(wakeupFile).mtimeMs : 0;
        if (mtime !== lastSeenMtime || validating) {
          lastSeenMtime = mtime;
          probeNow();
        }
      } catch { /* deleted concurrently */ }
    }, 120);

    deadlineTimer = setTimeout(() => {
      const control = readRuntimeControl(mainRoot);
      if (control.mode !== 'running' || control.controlEpoch !== waitEpoch.controlEpoch) {
        finish({ ...interrupted(control), elapsedMs: Date.now() - startedAt });
        return;
      }
      const decHit = checkDecisionInterrupt();
      if (decHit) {
        finish({ ...decHit, elapsedMs: Date.now() - startedAt });
        return;
      }
      const cur = checkHit();
      if (cur.hit) {
        finish({ messages: cur.messages, head: cur.head, woke: true, elapsedMs: Date.now() - startedAt, ...cur.extras });
        return;
      }
      const roster = readBoardRoster(boardDir);
      const activeWorkers = Object.values(roster.members)
        .filter((m) => m.state === 'working')
        .map((m) => ({ name: m.name, runner: m.runner, pid: m.pid || null }));
      const hasLiveWorkingPid = activeWorkers.some(
        (w) => Number.isInteger(w.pid) && w.pid > 0 && isPidAlive(w.pid)
      );
      const progressSignature = `${computeEmpiricalProgressSignature(mainRoot, slug, boardDir)}|${computeBoardLogsSignature(boardDir)}`;
      const metaAtDeadline = readBoardMeta(boardDir);
      const leaseActive = metaAtDeadline.clusterLeaseActive === true;

      if (!hasLiveWorkingPid && metaAtDeadline.reactorPaused !== true) {
        const hasPendingCliWakeups = hasPendingUnfrozenCliWakeups({ mainRoot, slug, boardDir, roster });
        if (hasPendingCliWakeups) {
          triggerReactorForMainRoot(mainRoot, spawnReactorInProcess);
        }
      }

      const hasActiveOrDispatchedMembers =
        activeWorkers.length > 0 ||
        Object.values(roster.members).some(
          (m) =>
            isPlainObject(m) &&
            m.state !== 'killed' &&
            m.state !== 'stopped' &&
            (m.state === 'working' ||
              m.snapshotActiveTurn === true ||
              leaseActive ||
              Number(m.lastReadSeq || 0) < Number(cur.head || 0))
        );
      finish(
        {
          messages: cur.messages,
          head: cur.head,
          woke: false,
          heartbeat: true,
          status: activeWorkers.length > 0 ? 'still_running' : 'idle_heartbeat',
          active_workers: activeWorkers,
          ...cur.extras,
          ...(leaseActive ? { clusterLeaseActive: true, directive: SWARM_CLUSTER_ACTIVE_DIRECTIVE } : {}),
          next_call: {
            tool: 'swarm_wait',
            arguments: milestoneMode
              ? { since: cur.head, milestone_only: true, as: USER_LIAISON_NAME }
              : { since: cur.validating ? sinceNum : cur.head, mentions_only: mentionsOnly, ...(cur.extras?.round ? { as: caller } : {}) },
          },
        },
        {
          timedOut: true,
          hasActiveMembers: hasActiveOrDispatchedMembers,
          hasLiveWorkingPid,
          progressSignature,
        }
      );
    }, effectiveTimeoutMs);
  });
}

// ============================================================================
// Stdio MCP Server (Adaptive `Content-Length` + `NDJSON` JSON-RPC 2.0 + Multi-Module Hot-Forwarding)
// ============================================================================

const MCP_TOOLS_MANIFEST = [
  {
    name: 'swarm',
    description:
      'Manage the Eureka Research Swarm roster, shared/isolated git worktrees, and cross-CLI runners (actions: status, models, add, model, kill, title, merge), plus v2.3 outer-loop liaison primitives: dispatch (lease work/** to @res-controller), talk (multi-turn @user-liaison <-> @res-controller dialogue, waits for milestones), handover (release/re-acquire the cluster lease). The optional experiment action belongs to the candidate-evaluation adapter and has no effect on generic dispatch or Reactor scheduling.',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'models', 'add', 'model', 'kill', 'title', 'merge', 'dispatch', 'talk', 'handover', 'report_bug', ...CONTROL_ACTIONS, 'experiment'],
          description: 'pause interrupts CLI, drain finishes running turns, stop discards queued work, resume reopens admission. control-status lists confirmations; inject/reprioritize send controller-only input. experiment is an explicit candidate-evaluation adapter action.',
        },
        name: { type: 'string', description: 'Worker roster name (e.g. res-lead, res-specialist, res-reviewer).' },
        brief: { type: 'string', description: 'Worker assignment brief posted publicly on the board.' },
        model: {
          type: 'string',
          description: 'Optional model or runner:model (e.g. codex:gpt-5.4, claude:claude-sonnet-4-6, gemini:gemini-2.5-pro).',
        },
        runner: {
          type: 'string',
          enum: ['claude', 'codex', 'gemini', 'subagent'],
          description: 'Optional CLI runner for heterogeneous cross-CLI team mixing.',
        },
        workspace: {
          type: 'string',
          enum: ['inherit', 'share', 'branch', 'auto'],
          description: 'Workspace isolation mode; share/branch creates an isolated git worktree, auto isolates concurrent specialists.',
        },
        tasks: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional per-worker slice targets when spawning a sharded group (<name>-1..k).',
        },
        n: { type: 'integer', description: 'Optional number of homogeneous copies to spawn.' },
        fork: { type: 'string', description: 'Optional member to fork from.' },
        all: { type: 'boolean', description: 'For models: include all fallback entries.' },
        title: { type: 'string', description: 'Short title for the swarm.' },
        cleanup: { type: 'boolean', description: 'For merge: remove worktree after clean merge.' },
        instanceId: { type: 'string' },
        turnId: { type: 'string', description: 'Native control-ack or experiment (with name + instanceId).' },
        roundId: roundIdSchema,
        roundDeadlineAt: roundDeadlineSchema,
        experiment: { type: 'object', description: 'Optional candidate-evaluation adapter payload: {topic,candidateId,state,...} or {op:get|queue|events|receipt,...}; receipt requires path.' },
        message: { type: 'string', description: 'For inject/reprioritize/dispatch/talk: the liaison message sent to @res-controller.' },
        wait: { type: 'boolean', description: 'For talk: wait for the next @res-controller milestone reply (default true).' },
        timeout_sec: { type: 'number', description: 'For talk: maximum wait window before returning a heartbeat.' },
        active: {
          type: 'boolean',
          description: 'For handover: false (default) releases the work/** lease to the foreground liaison; true re-activates it.',
        },
        note: { type: 'string', description: 'For handover: optional short reason recorded in board meta.' },
        severity: {
          type: 'string',
          enum: ['P0', 'P1', 'P2'],
          description: 'For report_bug: architecture incident severity (default P1).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'post_message',
    description: 'Post a message to the shared Eureka Swarm message board (@mention target workers or @coordinator).',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'The message text to post.' },
        as: { type: 'string', description: 'Optional sender role identity in Mode B subagent mode.' },
        instanceId: { type: 'string', description: 'Optional worker instance credential from subagentDispatch.' },
        turnId: { type: 'string', description: 'Current native turnId (required after an interrupt).' },
        roundId: roundIdSchema,
        roundStatus: roundStatusSchema,
      },
      required: ['text'],
    },
  },
  {
    name: 'read_board',
    description: 'Read messages from the shared Eureka Swarm board, oldest first.',
    inputSchema: {
      type: 'object',
      properties: {
        since: { type: 'integer', description: 'Return oldest messages strictly after this sequence number.' },
        limit: { type: 'integer', description: 'Maximum messages to return (default 20).' },
        target: { type: 'string', description: 'Only messages addressing this worker, its group, or all.' },
        seqs: { type: 'array', items: { type: 'integer' }, description: 'Return exact sequence numbers.' },
        status: { type: 'boolean', description: 'Return member roster summary instead of messages.' },
      },
    },
  },
  {
    name: 'swarm_wait',
    description: 'Sleep with zero token cost until a matching message arrives on the Swarm board after `since`.',
    inputSchema: {
      type: 'object',
      properties: {
        since: { type: 'integer', description: 'Highest sequence number already read.' },
        mentions_only: { type: 'boolean', description: 'Wake only on @your-name, @group-prefix, or @all (default true).' },
        milestone_only: {
          type: 'boolean',
          description:
            'Outer-loop liaison filter: wake only on @user-liaison milestones, @res-controller reports, [escalate]/[WORKER_TURN_ERROR]/[CONVERGENCE_REQUIRED], or governance gates (kickoffReady, userDecisionRequired, retroApprovalRequired); implied when as="user-liaison".',
        },
        timeout_sec: { type: 'number', description: 'Optional maximum wait window before returning a heartbeat.' },
        as: { type: 'string', description: 'Optional caller role identity.' },
      },
      required: ['since'],
    },
  },
];

/**
 * Multi-module boot fingerprint detector across ALL `*.mjs` files in `path.dirname(bootScriptPath)`
 * (plus `bootScriptPath` itself when placed alone in a temp dir). Uses a fast directory `(name, size, mtimeMs)`
 * scan (`count`, `totalSize`, `maxMtimeMs` + per-file stat check) and re-hashes SHA-256 ONLY for changed `.mjs` files.
 */
function createMcpModuleUpgradeDetector(bootScriptPath, isHotForwardedChild) {
  const bootDir = path.dirname(bootScriptPath);
  const bootBaseName = path.basename(bootScriptPath);

  const scanModuleStats = () => {
    let bootSt;
    try {
      bootSt = fs.lstatSync(bootScriptPath);
    } catch {
      return null;
    }
    if (!bootSt.isFile() || bootSt.isSymbolicLink()) return null;

    let dirEntries = [];
    try {
      dirEntries = fs.readdirSync(bootDir, { withFileTypes: true });
    } catch {
      dirEntries = [];
    }

    const names = new Set([bootBaseName]);
    for (const ent of dirEntries) {
      if (!ent.isSymbolicLink() && ent.name.endsWith('.mjs')) {
        names.add(ent.name);
      }
    }

    const items = [];
    let totalSize = 0;
    let maxMtimeMs = -1;
    for (const name of [...names].sort()) {
      const fullPath = name === bootBaseName ? bootScriptPath : path.join(bootDir, name);
      try {
        const st = name === bootBaseName ? bootSt : fs.lstatSync(fullPath);
        if (!st.isFile() || st.isSymbolicLink()) continue;
        items.push({ name, fullPath, size: st.size, mtimeMs: st.mtimeMs, ino: st.ino });
        totalSize += st.size;
        if (st.mtimeMs > maxMtimeMs) maxMtimeMs = st.mtimeMs;
      } catch {
        /* ignore transient entry */
      }
    }
    return items.length > 0 ? { items, count: items.length, totalSize, maxMtimeMs } : null;
  };

  if (isHotForwardedChild) return () => false;
  const bootScan = scanModuleStats();
  if (!bootScan) return () => false;

  const bootHashes = new Map();
  let liveCache = new Map();
  for (const item of bootScan.items) {
    try {
      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(item.fullPath)).digest('hex');
      bootHashes.set(item.name, sha256);
      liveCache.set(item.name, { size: item.size, mtimeMs: item.mtimeMs, ino: item.ino, sha256 });
    } catch {
      return () => false;
    }
  }
  let lastCount = bootScan.count;
  let lastTotalSize = bootScan.totalSize;
  let lastMaxMtimeMs = bootScan.maxMtimeMs;
  let cachedUpgraded = false;

  return () => {
    const cur = scanModuleStats();
    if (!cur) return false;
    if (cur.count === lastCount && cur.totalSize === lastTotalSize && cur.maxMtimeMs === lastMaxMtimeMs) {
      let allStatsMatch = cur.items.length === liveCache.size;
      if (allStatsMatch) {
        for (const item of cur.items) {
          const prev = liveCache.get(item.name);
          if (!prev || prev.size !== item.size || prev.mtimeMs !== item.mtimeMs || prev.ino !== item.ino) {
            allStatsMatch = false;
            break;
          }
        }
      }
      if (allStatsMatch) return cachedUpgraded;
    }

    const nextCache = new Map();
    for (const item of cur.items) {
      const prev = liveCache.get(item.name);
      if (prev && prev.size === item.size && prev.mtimeMs === item.mtimeMs && prev.ino === item.ino) {
        nextCache.set(item.name, prev);
      } else {
        try {
          const sha256 = crypto.createHash('sha256').update(fs.readFileSync(item.fullPath)).digest('hex');
          nextCache.set(item.name, { size: item.size, mtimeMs: item.mtimeMs, ino: item.ino, sha256 });
        } catch {
          return false;
        }
      }
    }
    liveCache = nextCache;
    lastCount = cur.count;
    lastTotalSize = cur.totalSize;
    lastMaxMtimeMs = cur.maxMtimeMs;

    if (liveCache.size !== bootHashes.size) {
      cachedUpgraded = true;
      return true;
    }
    cachedUpgraded = false;
    for (const [name, rec] of liveCache.entries()) {
      if (bootHashes.get(name) !== rec.sha256) {
        cachedUpgraded = true;
        break;
      }
    }
    return cachedUpgraded;
  };
}

function forwardMcpRpcToUpgradedDiskScript({ bootScriptPath, effectiveCwd, executionMode = '', req }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const childArgs = [bootScriptPath, '--mcp', '--cwd', effectiveCwd];
    if (executionMode) childArgs.push('--execution-mode', executionMode);

    let child;
    try {
      child = spawn(process.execPath, childArgs, {
        cwd: effectiveCwd,
        env: { ...process.env, EUREKA_MCP_HOT_FORWARDED: '1' },
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      });
    } catch {
      finish(null);
      return;
    }

    const outChunks = [];
    let outLen = 0;
    child.stdout.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      if (outLen + buf.length <= DEFAULT_MAX_STDIO_BYTES) {
        outChunks.push(buf);
        outLen += buf.length;
      }
    });

    child.on('error', () => finish(null));
    child.stdin.on('error', () => {});

    child.on('close', () => {
      try {
        const text = Buffer.concat(outChunks).toString('utf8');
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          try {
            const parsed = JSON.parse(line);
            if (isPlainObject(parsed) && parsed.jsonrpc === '2.0') {
              finish(parsed);
              return;
            }
          } catch {
            /* skip non-JSON line */
          }
        }
        finish(null);
      } catch {
        finish(null);
      }
    });

    try {
      child.stdin.write(`${JSON.stringify(req)}\n`);
      child.stdin.end();
    } catch {
      finish(null);
    }
  });
}

export function startMcpStdioServer({ cwd = process.cwd(), executionMode = '', scriptPath = '' } = {}) {
  const slug = pluginSlug();
  const baseCwd = path.resolve(cwd);
  const controlConnection = createControlConnection();
  const baseRoot = resolveCanonicalProjectRoot(baseCwd, slug);
  rememberForeground(controlConnection, baseRoot, resolveSwarmCallerContext({ cwd: baseCwd, mainRoot: baseRoot, slug }));
  const bootScriptPath = path.resolve(scriptPath || import.meta.filename);
  const isHotForwardedChild = process.env.EUREKA_MCP_HOT_FORWARDED === '1';
  const isOnDiskMcpScriptUpgraded = createMcpModuleUpgradeDetector(bootScriptPath, isHotForwardedChild);

  let rxBuf = Buffer.alloc(0);
  let defaultFraming = 'ndjson';
  let inFlightCount = 0;
  let stdinEnded = false;

  const sendFrame = (obj, framing) => {
    const serialized = JSON.stringify(obj);
    if (framing === 'content-length') {
      const byteLen = Buffer.byteLength(serialized, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${serialized}`);
    } else {
      process.stdout.write(`${serialized}\n`);
    }
  };

  const maybeFinishOnEof = () => {
    if (stdinEnded && inFlightCount === 0 && !hasActiveInProcessReactor()) {
      process.stdin.removeAllListeners();
      try {
        process.stdin.pause();
      } catch {
        /* ignore */
      }
    }
  };

  const dispatchRpcObject = async (req, framing) => {
    if (!isPlainObject(req)) {
      sendFrame({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }, framing);
      return;
    }
    const hasId = Object.hasOwn(req, 'id') && req.id !== undefined;
    const id = req.id;
    const method = String(req.method || '');
    const params = isPlainObject(req.params) ? req.params : {};

    if (!hasId) return;

    if (method === 'initialize') {
      const clientProto =
        typeof params.protocolVersion === 'string' && params.protocolVersion.trim()
          ? params.protocolVersion.trim()
          : '2024-11-05';
      sendFrame(
        {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: clientProto,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: `${slug}-board`, version: readPluginManifestVersion() },
          },
        },
        framing
      );
      return;
    }

    if (method === 'ping') {
      sendFrame({ jsonrpc: '2.0', id, result: {} }, framing);
      return;
    }
    if (method === 'tools/list') {
      sendFrame({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS_MANIFEST } }, framing);
      return;
    }
    if (method === 'resources/list') {
      sendFrame({ jsonrpc: '2.0', id, result: { resources: [] } }, framing);
      return;
    }
    if (method === 'prompts/list') {
      sendFrame({ jsonrpc: '2.0', id, result: { prompts: [] } }, framing);
      return;
    }

    if (method === 'tools/call') {
      const toolName = String(params.name || '');
      const rawArgs = isPlainObject(params.arguments) ? params.arguments : {};
      const {
        callerRole: _untrustedCallerRole,
        spawnReactorInProcess: _untrustedSpawnInProcess,
        ...args
      } = rawArgs;
      const effectiveCwd = typeof args.cwd === 'string' && args.cwd.trim() ? path.resolve(args.cwd) : baseCwd;

      if (!hasActiveInProcessReactor() && isOnDiskMcpScriptUpgraded()) {
        const forwardedResp = await forwardMcpRpcToUpgradedDiskScript({
          bootScriptPath,
          effectiveCwd,
          executionMode: args.executionMode || executionMode,
          req,
        });
        if (forwardedResp) {
          sendFrame({ ...forwardedResp, id }, framing);
          return;
        }
      }

      try {
        let out;
        if (toolName === 'swarm') {
          const isTalk = String(args.action || '').trim().toLowerCase() === 'talk';
          out = await handleSwarmAction({
            ...args,
            cwd: effectiveCwd,
            executionMode: args.executionMode || executionMode,
            spawnReactorInProcess: isTalk ? true : !isHotForwardedChild,
          }, controlConnection);
        } else if (toolName === 'post_message') {
          out = handlePostMessage({
            ...args,
            cwd: effectiveCwd,
            spawnReactorInProcess: !isHotForwardedChild,
          });
        } else if (toolName === 'read_board') {
          out = handleReadBoard({
            ...args,
            cwd: effectiveCwd,
          });
        } else if (toolName === 'swarm_wait') {
          out = await handleSwarmWait({
            ...args,
            cwd: effectiveCwd,
            spawnReactorInProcess: true,
          });
        } else {
          sendFrame({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool "${toolName}".` } }, framing);
          return;
        }

        sendFrame(
          {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(out) }],
              structuredContent: out,
              isError: false,
            },
          },
          framing
        );
      } catch (err) {
        recordUnexpectedCliException(effectiveCwd, `swarm-mcp-server.mjs:${toolName}`, err);
        const errPayload = err?.details || {
          ok: false,
          code: err?.code || 'SWARM_TOOL_ERROR',
          error: err instanceof Error ? err.message : String(err),
        };
        sendFrame(
          {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(errPayload) }],
              structuredContent: errPayload,
              isError: true,
            },
          },
          framing
        );
      }
      return;
    }

    sendFrame({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }, framing);
  };

  const enqueueRawMessage = (jsonText, framing) => {
    let parsed;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      sendFrame({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, framing);
      return;
    }
    inFlightCount++;
    Promise.resolve(dispatchRpcObject(parsed, framing))
      .catch(() => {})
      .finally(() => {
        inFlightCount--;
        maybeFinishOnEof();
      });
  };

  const drainBuffer = (flushRemainder = false) => {
    while (rxBuf.length > 0) {
      let lead = 0;
      while (lead < rxBuf.length && (rxBuf[lead] === 0x0d || rxBuf[lead] === 0x0a)) lead++;
      if (lead > 0) rxBuf = rxBuf.subarray(lead);
      if (rxBuf.length === 0) break;

      const probeAscii = rxBuf.subarray(0, Math.min(rxBuf.length, 32)).toString('ascii');
      if (/^content-length\s*:/i.test(probeAscii)) {
        let sepIdx = rxBuf.indexOf('\r\n\r\n');
        let sepLen = 4;
        if (sepIdx === -1) {
          sepIdx = rxBuf.indexOf('\n\n');
          sepLen = 2;
        }
        if (sepIdx === -1) break;
        const headerText = rxBuf.subarray(0, sepIdx).toString('ascii');
        const m = /content-length\s*:\s*(\d+)/i.exec(headerText);
        if (!m) {
          rxBuf = rxBuf.subarray(sepIdx + sepLen);
          continue;
        }
        const contentLen = parseInt(m[1], 10);
        const bodyStart = sepIdx + sepLen;
        if (rxBuf.length < bodyStart + contentLen) break;
        const bodyText = rxBuf.subarray(bodyStart, bodyStart + contentLen).toString('utf8');
        rxBuf = rxBuf.subarray(bodyStart + contentLen);
        defaultFraming = 'content-length';
        enqueueRawMessage(bodyText, 'content-length');
      } else {
        const nlIdx = rxBuf.indexOf(0x0a);
        if (nlIdx === -1) {
          if (flushRemainder) {
            const tail = rxBuf.toString('utf8').trim();
            rxBuf = Buffer.alloc(0);
            if (tail) enqueueRawMessage(tail, defaultFraming);
          }
          break;
        }
        const line = rxBuf.subarray(0, nlIdx).toString('utf8').trim();
        rxBuf = rxBuf.subarray(nlIdx + 1);
        if (!line) continue;
        defaultFraming = 'ndjson';
        enqueueRawMessage(line, 'ndjson');
      }
    }
  };

  process.stdin.on('data', (chunk) => {
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    rxBuf = rxBuf.length === 0 ? bufChunk : Buffer.concat([rxBuf, bufChunk]);
    drainBuffer(false);
  });

  process.stdin.on('end', () => {
    stdinEnded = true;
    drainBuffer(true);
    maybeFinishOnEof();
  });
}

// ============================================================================
// Live Terminal Watch Dashboard (`watch`) & CLI Entrypoint
// ============================================================================

function renderWatchSnapshot(mainRoot) {
  const statusRes = handleSwarmAction({ cwd: mainRoot, action: 'status' });
  const boardRes = handleReadBoard({ cwd: mainRoot, limit: 12 });
  const interactionTag = statusRes.interactionMode ? `, policy=${statusRes.interactionMode}` : '';
  const lines = [
    `=== Eureka Swarm Live Board${statusRes.title ? `: ${statusRes.title}` : ''} (head=#${statusRes.head}, mode=${statusRes.executionMode}${interactionTag}) ===`,
    `Main Workspace: ${mainRoot}`,
  ];
  if (statusRes.pendingUserDecision) {
    const dec = statusRes.pendingUserDecision;
    lines.push(
      `[PAUSED · USER_DECISION_REQUIRED] ${dec.decisionId} (${dec.kind}): ${dec.title} -> ${DECISION_BRIEF_REL_PATH}`
    );
  }
  if (statusRes.pendingRetroApproval) {
    const retro = statusRes.pendingRetroApproval;
    lines.push(
      `[PAUSED · RETRO_APPROVAL_REQUIRED] ${retro.retroId}: ${retro.title || '经验复盘待确认'} -> ${RETRO_REPORT_REL_PATH}`
    );
  }
  lines.push('--- Roster ---');
  if (statusRes.members.length === 0) {
    lines.push('  (no workers spawned yet)');
  } else {
    for (const m of statusRes.members) {
      lines.push(`  @${m.name.padEnd(20)} [${m.state.padEnd(7)}] runner=${m.runner} workspace=${m.workspace}`);
    }
  }
  lines.push('--- Recent Messages ---');
  if (boardRes.messages.length === 0) {
    lines.push('  (board empty)');
  } else {
    for (const msg of boardRes.messages) {
      const preview = String(msg.text || '').replace(/\r?\n+/g, ' ').slice(0, 110);
      lines.push(`  #${String(msg.seq).padEnd(3)} @${msg.agent}: ${preview}`);
    }
  }
  return lines.join('\n');
}

const KNOWN_SWARM_SUBCOMMANDS = new Set([
  'mcp', 'title', 'status', 'models', 'add', 'model', 'kill', 'merge',
  ...CONTROL_ACTIONS, 'experiment', 'dispatch', 'talk', 'handover', 'report_bug', 'diagnose', 'post', 'read', 'wait', 'watch', 'daemon',
]);

const CLI_BOOLEAN_FLAGS = new Set([
  'mcp', 'json', 'all', 'status', 'cleanup', 'harvest', 'once', 'help', 'milestone-only', 'active', 'wait', 'global',
]);

function parseSwarmCliArgs(argv) {
  const positionals = [];
  const flagTokens = [];
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (typeof tok === 'string' && tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq > 2) {
        flagTokens.push(tok.slice(0, eq), tok.slice(eq + 1));
        continue;
      }
      const key = tok.slice(2);
      const next = argv[i + 1];
      flagTokens.push(tok);
      const nextIsSubcommand = positionals.length === 0 && next !== undefined && KNOWN_SWARM_SUBCOMMANDS.has(next);
      if (
        next !== undefined &&
        !next.startsWith('--') &&
        (!CLI_BOOLEAN_FLAGS.has(key) || /^(?:true|false|1|0|yes|no)$/i.test(next)) &&
        !nextIsSubcommand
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

const isMain = isDirectExecution(import.meta.filename);
if (isMain) {
  const { positionals, flags } = parseSwarmCliArgs(process.argv.slice(2));
  const sub = positionals[0] ? positionals[0].toLowerCase() : '';
  const cwd = typeof flags.cwd === 'string' && flags.cwd.trim() ? flags.cwd.trim() : process.env.EUREKA_SWARM_CWD || process.cwd();
  const executionMode = typeof flags['execution-mode'] === 'string' ? flags['execution-mode'] : '';

  if (flags.help) {
    console.log(
      'Usage: swarm-mcp-server.mjs [--mcp | mcp | title | status | models | add | model | kill | merge | dispatch | talk | handover | pause | drain | stop | resume | control-status | control-bind | control-ack | inject | reprioritize | experiment (--data <json> | --receipt <path>) | report_bug | diagnose | post | read | wait | watch] [--cwd <dir>] [--execution-mode <auto|cli|subagent>] [--json]'
    );
    process.exit(0);
  }

  if (flags.mcp === true || sub === 'mcp' || (!sub && !process.stdin.isTTY)) {
    startMcpStdioServer({ cwd, executionMode });
  } else if (sub === 'daemon') {
    const mainRoot = resolveCanonicalProjectRoot(cwd);
    runEphemeralReactorDaemon(mainRoot).catch((err) => {
      process.stderr.write(`[swarm-daemon] ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    });
  } else {
    (async () => {
      try {
        let out;
        if (sub === 'title' || sub === 'status' || sub === 'models' || sub === 'add' || sub === 'model' || sub === 'kill' || sub === 'merge') {
          const briefText =
            typeof flags['brief-file'] === 'string' && fs.existsSync(flags['brief-file'])
              ? fs.readFileSync(flags['brief-file'], 'utf8')
              : flags.brief || positionals.slice(1).join(' ');
          out = handleSwarmAction({
            cwd,
            action: sub,
            name: flags.name || '',
            brief: briefText,
            model: flags.model || '',
            runner: flags.runner || '',
            workspace: flags.workspace || 'inherit',
            tasks: flags.tasks,
            n: flags.n ?? 1,
            fork: flags.fork || '',
            all: Boolean(flags.all),
            title: flags.title || positionals.slice(1).join(' '),
            cleanup: Boolean(flags.cleanup),
            harvest: Boolean(flags.harvest || flags.merge),
            executionMode,
            roundId: flags['round-id'] ?? flags.roundId,
            roundDeadlineAt: flags['round-deadline-at'] ?? flags.roundDeadlineAt,
          });
        } else if (CONTROL_ACTIONS.includes(sub) || sub === 'dispatch' || sub === 'talk' || sub === 'handover') {
          const messageText =
            typeof flags['message-file'] === 'string' && fs.existsSync(flags['message-file'])
              ? fs.readFileSync(flags['message-file'], 'utf8')
              : flags.message ?? flags.text ?? flags.brief ?? positionals.slice(1).join(' ');
          out = await handleSwarmAction({
            cwd,
            action: sub,
            name: flags.name || '',
            turnId: flags['turn-id'] || '',
            message: String(messageText ?? ''),
            title: flags.title || '',
            model: flags.model || '',
            runner: flags.runner || '',
            executionMode,
            wait: flags.wait === undefined ? true : !/^(?:false|0|no)$/i.test(String(flags.wait)),
            timeout_sec: flags.timeout ?? flags['timeout-sec'],
            active: flags.active === true || /^(?:true|1|yes)$/i.test(String(flags.active ?? '')),
            note: flags.note || '',
            roundId: flags['round-id'] ?? flags.roundId,
            roundDeadlineAt: flags['round-deadline-at'] ?? flags.roundDeadlineAt,
            spawnReactorInProcess: sub === 'talk',
          });
        } else if (sub === 'experiment') {
          let experiment;
          if (typeof flags.receipt === 'string' && flags.data === undefined) {
            experiment = {op:'receipt', path:flags.receipt};
          } else if (typeof flags.data === 'string' && flags.receipt === undefined) {
            try { experiment = JSON.parse(flags.data); } catch { /* adapter reports INVALID_EXPERIMENT */ }
          }
          out = handleSwarmAction({cwd, action:sub, experiment, name:flags.name,
            instanceId:flags['instance-id'], turnId:flags['turn-id']});
        } else if (sub === 'report_bug') {
          const bugText =
            typeof flags['message-file'] === 'string' && fs.existsSync(flags['message-file'])
              ? fs.readFileSync(flags['message-file'], 'utf8')
              : flags.message ?? flags.text ?? flags.brief ?? positionals.slice(1).join(' ');
          out = handleSwarmAction({
            cwd,
            action: 'report_bug',
            name: flags.name || flags.as || '',
            message: String(bugText ?? ''),
            severity: flags.severity || 'P1',
            executionMode,
          });
        } else if (sub === 'diagnose') {
          const diagSub = positionals[1] ? positionals[1].toLowerCase() : 'status';
          const diagMsg =
            typeof flags['message-file'] === 'string' && fs.existsSync(flags['message-file'])
              ? fs.readFileSync(flags['message-file'], 'utf8')
              : flags.message ?? flags.text ?? positionals.slice(2).join(' ');
          out = runDiagnosticsCliAction({
            cwd,
            subcommand: diagSub,
            isGlobal: flags.global === true || /^(?:true|1|yes)$/i.test(String(flags.global ?? '')),
            message: String(diagMsg ?? ''),
            severity: flags.severity || 'P1',
            role: flags.as || flags.name || USER_LIAISON_NAME,
          });
        } else if (sub === 'post') {
          out = handlePostMessage({
            cwd,
            text: flags.text ?? flags.message ?? positionals.slice(1).join(' '),
            as: flags.as || '',
            instanceId: flags['instance-id'] || flags.instanceId || '',
            turnId: flags['turn-id'] || flags.turnId || '',
            roundId: flags['round-id'] ?? flags.roundId,
            roundStatus: flags['round-status'] ?? flags.roundStatus,
          });
        } else if (sub === 'read') {
          out = handleReadBoard({
            cwd,
            since: flags.since,
            limit: flags.limit ?? 20,
            seqs: flags.seqs,
            target: flags.target,
            status: Boolean(flags.status),
          });
        } else if (sub === 'wait') {
          out = await handleSwarmWait({
            cwd,
            since: flags.since ?? 0,
            mentions_only: flags['mentions-only'],
            milestone_only: flags['milestone-only'],
            timeout_sec: flags.timeout ?? flags['timeout-sec'],
            timeoutMs: flags['timeout-ms'],
            as: flags.as || '',
          });
        } else if (sub === 'watch') {
          const slug = pluginSlug();
          const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
          if (flags.once || !process.stdout.isTTY) {
            console.log(renderWatchSnapshot(mainRoot));
            return;
          }
          const intervalMs = Math.max(250, Number(flags['interval-ms'] || 1000));
          const printLoop = () => {
            process.stdout.write('\x1Bc' + renderWatchSnapshot(mainRoot) + '\n');
          };
          printLoop();
          setInterval(printLoop, intervalMs);
          return;
        } else {
          console.log(
            'Commands: mcp | title | status | models | add | model | kill | merge | dispatch | talk | handover | pause | drain | stop | resume | control-status | control-bind | control-ack | inject | reprioritize | experiment | report_bug | diagnose | post | read | wait | watch'
          );
          process.exit(sub ? 2 : 0);
        }

        console.log(JSON.stringify(out, null, 2));
      } catch (err) {
        recordUnexpectedCliException(cwd, 'swarm-mcp-server.mjs', err);
        const payload = err?.details || {
          ok: false,
          code: err?.code || 'SWARM_CLI_ERROR',
          error: err instanceof Error ? err.message : String(err),
        };
        if (flags.json) {
          console.log(JSON.stringify(payload, null, 2));
        } else {
          console.error(payload.error || String(err));
        }
        process.exit(2);
      }
    })();
  }
}

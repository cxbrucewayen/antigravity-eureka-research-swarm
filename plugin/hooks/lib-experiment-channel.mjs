/** Portable experiment use case. No runner imports: return scheduling hints to the adapter. */
import { isPlainObject, baseShardRole, pluginSlug } from './lib-swarm-scope.mjs';
import {
  appendBoardMessageUnlocked,
  boardDirPath,
  CLUSTER_CONTROLLER_NAME as CTRL,
  makeError,
  readBoardMeta,
  readBoardRoster,
  resolveAuthenticatedCliWorkerLease,
  resolveSwarmCallerContext,
  USER_LIAISON_NAME as OUTER,
  validateMemberPostCredentialsUnlocked,
  withBoardLock,
  writeBoardRoster,
} from './lib-board-store.mjs';
import { readMessageWindow } from './lib-message-index.mjs';
import { assertControllerInputCurrent, assertForegroundAuthority } from './lib-control-channel.mjs';
import { assertAdmission, readRuntimeControl, withAdmission } from './lib-runtime-control.mjs';
import { refreshSubagentWakeSnapshotUnlocked } from './lib-worktree-sandbox.mjs';
import { prepareEvidence, storeArtifact, verifyArtifact } from './lib-experiment-evidence.mjs';
import { readExperiments, recordExperimentUnlocked } from './lib-experiment-journal.mjs';
import { assertFeedbackCurrent } from './lib-feedback-gate.mjs';
import { nativeWakeAllowed } from './lib-round-coordination.mjs';
import { syncExperimentRoster } from './lib-domain-adapter-binding.mjs';

const builders = new Set(['fw-developer', 'fw-integrator', 'res-specialist', 'res-evolver', 'res-dev']);
const evaluators = new Set(['res-specialist', 'fw-reproducer']);
const denied = (message) => makeError('FORBIDDEN_SWARM_ACTION', message);

function identify({ mainRoot, cwd, channel, name, instanceId, turnId }, roster) {
  const ctx = resolveSwarmCallerContext({ mainRoot, cwd, slug: pluginSlug() });
  if (!name && !instanceId && !turnId && !ctx.boundWorker) {
    assertForegroundAuthority(mainRoot, 'experiment', ctx, channel);
    return { actor: OUTER, workspace: mainRoot };
  }
  const actor = ctx.boundWorker || name;
  const member = roster.members[actor];
  if (!actor || !member || (name && name !== actor)) throw denied('Expected a live bound experiment worker');
  const rejected = validateMemberPostCredentialsUnlocked({
    mainRoot,
    sender: actor,
    member,
    roster,
    reqInstanceId: instanceId,
    reqTurnId: turnId,
    diagnosticModule: 'lib-experiment-channel',
  });
  if (rejected) throw makeError(rejected.code, rejected.error);
  if (member.executionMode === 'cli') {
    const lease = resolveAuthenticatedCliWorkerLease(mainRoot);
    if (!lease || lease.name !== actor || lease.pid !== member.pid || member.state !== 'working') {
      throw denied('Experiment writes require the current CLI turn lease');
    }
  } else {
    if (ctx.activeCliWorker) assertForegroundAuthority(mainRoot, 'native experiment', ctx, channel);
    if (
      ctx.workerModeCli ||
      ctx.hasTurnToken ||
      !member.snapshotActiveTurn ||
      !instanceId ||
      !turnId ||
      member.confirmedStopTurnId ||
      member.instanceId !== instanceId ||
      member.activeTurnId !== turnId
    ) {
      throw denied('Use the live native name, instanceId and turnId');
    }
  }
  return { actor, member, workspace: member.cwd || mainRoot };
}

function authorize(actor, cmd, index) {
  if (actor === OUTER) return;
  switch (cmd.state) {
    case 'DRAFT':
    case 'FROZEN':
      if (builders.has(baseShardRole(actor)) || (actor === CTRL && cmd.state === 'DRAFT')) return;
      break;
    case 'EVALUATING':
    case 'EVALUATED':
      if (evaluators.has(baseShardRole(actor)) && index.query({ ...cmd, op: 'get' }).candidate.evaluator === actor) return;
      break;
    case 'EVAL_QUEUED':
    case 'SUBMIT_READY':
    case 'ANALYZED':
      if (actor === CTRL) return;
      break;
  }
  throw denied('No permission for this candidate transition');
}

function checkPrerequisites({ mainRoot, isFrozen }, roster, index, cmd) {
  const { state, evaluator } = cmd;
  if (state === 'EVAL_QUEUED' || state === 'EVALUATING') {
    assertFeedbackCurrent(mainRoot, { topic: cmd.topic });
    if (isFrozen('res-specialist')) throw denied('Resolve research governance before evaluating');
  }
  if (state === 'EVAL_QUEUED' && evaluator !== OUTER) {
    const target = roster.members[evaluator];
    if (!target || !evaluators.has(baseShardRole(evaluator)) || ['killed', 'stopped'].includes(target.state)) {
      throw makeError('UNKNOWN_WORKER', 'Assign a live res-specialist, fw-reproducer or user-liaison');
    }
  }
  if (state !== 'DRAFT' && state !== 'FROZEN') {
    const { candidate } = index.query({ ...cmd, op: 'get' });
    verifyArtifact(mainRoot, candidate.source);
    if (state === 'SUBMIT_READY' || state === 'SUBMITTED') verifyArtifact(mainRoot, candidate.evaluation);
    if (state === 'SCORED') verifyArtifact(mainRoot, candidate.submission);
    if (state === 'ANALYZED') verifyArtifact(mainRoot, candidate.official);
  }
}

function notification(event) {
  const { state, data, actor, comparison: c } = event;
  if (state === 'SCORED') {
    return {
      target: CTRL,
      kind: 'score',
      detail:
        c.objective +
        ' score=' +
        data.score +
        ' parentΔ=' +
        (c.parentDelta ?? '?') +
        ' bestΔ=' +
        (c.championDelta ?? '?') +
        (c.newRecord ? ' RECORD' : '') +
        (c.localReversal ? ' LOCAL_REVERSAL' : '') +
        ' scoreSeq=' +
        event.seq,
    };
  }
  if (state === 'EVAL_QUEUED' && data.evaluator !== OUTER) {
    return {
      target: data.evaluator,
      detail: 'run=' + data.runId + ' → experiment op:get (frozen source/SHA-256), EVALUATING, EVALUATED receipt',
    };
  }
  if (state === 'EVALUATED' && actor !== OUTER) return { target: CTRL };
  if (state === 'SUBMIT_READY' && actor !== OUTER) return { target: OUTER };
}

// Notifications are compact pointers. The journal, not the presence or consumption
// of this message, fences dispatch. Re-sending a receipt repairs a failed publication.
function publish(args, roster, event, duplicate) {
  const notice = notification(event);
  if (!notice) return {};
  const { boardDir, mainRoot } = args;
  const { target, kind = 'experiment', detail = '' } = notice;
  const marker = '[exp#' + event.seq + '] ' + event.topic + '/' + event.candidateId + ' ' + event.state;
  if (duplicate) {
    if (readExperiments(mainRoot).query({ ...event, op: 'get' }).candidate.seq !== event.seq) return {};
    if (readMessageWindow(boardDir).messages.some((m) => m.kind === kind && m.text.includes(marker))) return {};
  }
  const meta = readBoardMeta(boardDir);
  const message = appendBoardMessageUnlocked(boardDir, meta, {
    agent: kind === 'score' ? OUTER : 'experiment-journal',
    interrupt: kind === 'score', // pending acknowledgement blocks workers; allow coordination, not a strategy decision
    kind,
    target,
    text: ('@' + target + ' ' + marker + ' ' + detail).trim(),
  });
  const member = roster.members[target];
  const hint = { boardSeq: message.seq, target };
  if (readRuntimeControl(mainRoot).mode !== 'running' || !member || ['killed', 'stopped'].includes(member.state))
    return hint;
  if (member.executionMode === 'cli') return { ...hint, wakeCli: true };
  if (!nativeWakeAllowed({ boardDir, roster, member, meta, control: readRuntimeControl(mainRoot) })) return hint;
  if (!member.snapshotActiveTurn) {
    refreshSubagentWakeSnapshotUnlocked({ member, roster, mainRoot, meta, slug: pluginSlug(), wakingCaller: event.actor });
    writeBoardRoster(boardDir, roster);
  }
  if (event.actor !== CTRL && event.actor !== OUTER) return hint;
  return { ...hint, nativeTurn: { name: target, instanceId: member.instanceId, turnId: member.activeTurnId } };
}

export function runExperimentAction(args) {
  const { mainRoot, experiment: input } = args;
  if (!isPlainObject(input)) throw makeError('INVALID_EXPERIMENT', 'Provide an experiment object');
  const boardDir = boardDirPath(mainRoot);
  return withBoardLock(boardDir, () => {
    const index = readExperiments(mainRoot);
    const result = { ok: true, action: 'experiment' };
    if (['get', 'queue', 'events'].includes(input.op)) {
      const read = index.query(input);
      const source = read.candidate?.source;
      if (source) source.artifactPath = verifyArtifact(mainRoot, source);
      return { ...result, ...read };
    }
    if (input.op !== undefined && !['advance', 'receipt'].includes(input.op)) {
      throw makeError('INVALID_EXPERIMENT', 'Unknown experiment operation');
    }
    const roster = readBoardRoster(boardDir);
    const { actor, member, workspace } = identify(args, roster);
    const evidence = prepareEvidence(workspace, input);
    const { cmd, proof } = evidence;
    authorize(actor, cmd, index);
    const externalReceipt = actor === OUTER && ['SCORED', 'SUBMITTED', 'EVALUATED'].includes(cmd.state);
    const admission = { delivery: cmd.state === 'EVALUATED', epoch: member?.controlEpoch };
    if (!externalReceipt) assertAdmission(mainRoot, admission);
    if (member && ['EVAL_QUEUED', 'SUBMIT_READY', 'ANALYZED'].includes(cmd.state)) {
      assertControllerInputCurrent(boardDir, member);
    }
    const { event, duplicate, summary } = recordExperimentUnlocked(mainRoot, {
      actor,
      cmd,
      proof,
      prepare: () => {
        checkPrerequisites(args, roster, index, cmd);
        storeArtifact(mainRoot, evidence);
      },
      admit: (fn) => (externalReceipt ? fn() : withAdmission(mainRoot, fn, admission)),
    });
    const currentExperiments = readExperiments(mainRoot);
    const rosterDirty = syncExperimentRoster({
      roster,
      experiments: currentExperiments,
      cmd,
      actor,
      member,
      outer: OUTER,
    });
    if (rosterDirty) writeBoardRoster(boardDir, roster);
    const hint = publish({ boardDir, mainRoot }, roster, event, duplicate);
    const release =
      event.state === 'ANALYZED' &&
      !duplicate &&
      !summary.pendingCount &&
      Object.values(roster.members).some((m) => m.executionMode === 'cli' && m.state === 'waiting');
    return {
      ...result,
      seq: event.seq,
      state: event.state,
      duplicate,
      ...hint,
      ...(event.data.source ? { sha256: event.data.source.sha256 } : {}),
      ...(event.comparison ? { comparison: event.comparison } : {}),
      ...(release ? { wakeCli: true } : {}),
    };
  });
}

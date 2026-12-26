/** Board adapter for the round protocol. CLI scans, atomic claims and native
 * waits use the same eligibility test. Roster mutations require the board lock. */
import {
  appendBoardMessageUnlocked, CLUSTER_CONTROLLER_NAME as CTRL, isOuterIdentityName, makeError, messageWakesTarget, readBoardRoster,
} from './lib-board-store.mjs';
import { readMessageWindow } from './lib-message-index.mjs';
import { buildDecisionPacket } from './lib-decision-packet.mjs';
import {
  barrierHasProtocol, deriveRoundBarrier, inferRoundStatus, isUrgentRoundMessage, messageRoundId,
  normalizeRoundId, normalizeRoundStatus, ROUND_ID_PATTERN, ROUND_STATUSES,
} from './lib-round-barrier.mjs';

export const roundIdSchema = { type: 'string', pattern: ROUND_ID_PATTERN, description: 'Shared ID for one decision cohort.' };
export const roundStatusSchema = { type: 'string', enum: ROUND_STATUSES, description: 'Terminal report, not interim progress.' };
export const roundDeadlineSchema = { type: 'string', format: 'date-time', description: 'Optional absolute round deadline with timezone.' };

function validDeadline(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return false;
  return Number.isFinite(Date.parse(value)) &&
    new Date(value.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) === value.slice(0, 10);
}

export function roundOptions(roundId, deadlineAt) {
  if (roundId !== undefined && !normalizeRoundId(roundId))
    throw makeError('INVALID_ROUND_ID', 'Use 1–64 letters, digits, dot, colon, underscore or dash; start with a letter or digit.');
  if (deadlineAt !== undefined && (!roundId || !validDeadline(deadlineAt)))
    throw makeError('INVALID_ROUND_DEADLINE', 'Provide roundId and an ISO-8601 timestamp with timezone.');
  return { roundId, deadlineAt };
}

// Stop discards outstanding assignments. Pause preserves them across resume.
export function roundCutoff(meta, control) {
  return control?.discard?.swarmId === meta.swarmId ? Number(control?.discard?.seq || 0) : 0;
}

function activeId(member, cutoff) {
  return Number(member?.roundOpenedSeq ?? member?.roundJoinedSeq ?? 0) < cutoff ? '' : messageRoundId(member);
}

export function bindRound({ roster, meta, control, caller, options, freshDispatch = false, boardDir }) {
  const { roundId, deadlineAt } = options;
  const cutoff = roundCutoff(meta, control);
  const controller = roster.members[CTRL];
  const parent = roster.members[caller];
  if (caller !== CTRL && !isOuterIdentityName(caller)) {
    const inherited = activeId(parent, cutoff);
    if (roundId && roundId !== inherited) throw makeError('ROUND_MISMATCH', 'Only the controller opens new rounds.');
    return inherited;
  }
  if (!controller || controller.state === 'killed') return roundId || '';
  const current = activeId(controller, cutoff);
  const next = roundId || (freshDispatch ? '' : current);
  if (current !== next && current) {
    const state = controllerRound({ boardDir, roster, since: meta.headSeq, cutoff });
    if (state?.held) throw makeError('ROUND_PENDING', 'Collect missing reports first: ' + state.barrier.missingAgents.join(', '));
  }
  if (current !== next || (controller.roundId && controller.roundId !== next)) {
    controller.roundId = next || null;
    controller.roundOpenedSeq = Number(meta.headSeq || 0);
    controller.roundDeadlineAt = null;
    delete controller.roundDeadlineDelivered;
  }
  if (deadlineAt && deadlineAt !== controller.roundDeadlineAt) {
    controller.roundDeadlineAt = deadlineAt;
    delete controller.roundDeadlineDelivered;
  }
  return next;
}

export function prepareRoundPost({ boardDir, roster, meta, control, sender, roundId, roundStatus, text }) {
  const member = roster.members[sender];
  const options = roundOptions(roundId);
  if (roundStatus !== undefined && !normalizeRoundStatus(roundStatus))
    throw makeError('INVALID_ROUND_STATUS', 'Expected: ' + ROUND_STATUSES.join(', '));
  const current = activeId(member, roundCutoff(meta, control));
  const id = roundId || current;
  if (roundStatus && !id) throw makeError('INVALID_ROUND_ID', 'A terminal round report requires a bound round.');
  if (!id) return { fields: {} };
  if (sender !== CTRL && !isOuterIdentityName(sender) && id !== current)
    throw makeError('ROUND_MISMATCH', 'Report only for the worker’s assigned round.');
  // An explicit controller assignment can reuse existing workers in a new
  // round. Mere references in reports must never change anyone's membership.
  const fields = { roundId: id, roundStatus: inferRoundStatus({ text }, roundStatus) };
  if (member && sender === CTRL && roundId) {
    const targets = Object.values(roster.members).filter(m => m.state !== 'killed' &&
      messageWakesTarget({ agent: sender, text }, m.name, m.groupPrefix) && messageRoundId(m) !== id);
    if (targets.some(m => m.state === 'working' || (m.snapshotActiveTurn && m.roundId)))
      throw makeError('WORKER_BUSY', 'Wait for active workers before changing their round.');
    // A rejected native stop gate persists its own retry snapshot. Do not let
    // the proposed assignment leak into that write before publication.
    const next = { ...member };
    bindRound({ boardDir, roster: { members: { ...roster.members, [CTRL]: next } }, meta, control, caller: sender, options });
    const joined = Number(meta.headSeq || 0);
    return { fields, commit() {
      member.roundId = next.roundId;
      member.roundOpenedSeq = next.roundOpenedSeq;
      member.roundDeadlineAt = next.roundDeadlineAt;
      member.roundDeadlineDelivered = next.roundDeadlineDelivered;
      for (const m of targets) {
        m.roundId = id;
        m.roundJoinedSeq = joined;
      }
    } };
  }
  return { fields };
}

export function controllerRound({ boardDir, roster, since = 0, cutoff = 0, mentionsOnly = true }) {
  const member = roster.members[CTRL];
  const roundId = activeId(member, cutoff);
  if (!roundId || member.state === 'killed') return null;
  const openedAtSeq = Math.max(cutoff, Number(member.roundOpenedSeq ?? member.turnStartSeq ?? 0));
  // A control-only wake advances the delivery cursor, NOT the evidence cursor.
  const { messages, head } = readMessageWindow(boardDir, { since: Math.max(cutoff, Math.min(since, openedAtSeq)) });
  const barrier = deriveRoundBarrier({
    roundId, members: Object.values(roster.members), messages, openedAtSeq,
    deadlineAt: member.roundDeadlineAt, head,
  });
  const participates = barrierHasProtocol(barrier);
  const held = participates && !barrier.ready && !barrier.expired;
  const wake = messages.find(m => {
    if (m.seq <= since || m.agent === CTRL) return false;
    if (m.roundId && m.roundId !== roundId) return false;
    const direct = messageWakesTarget(m, CTRL, member.groupPrefix, mentionsOnly);
    if (direct && isUrgentRoundMessage(m)) return true;
    if (held) return false;
    return direct || barrier.reports[m.agent]?.seq === m.seq;
  });
  const deadlineDue = participates && !barrier.ready && barrier.expired && !member.roundDeadlineDelivered;
  const nextDeadline = held && barrier.deadlineAt ? Date.parse(barrier.deadlineAt) : null;
  return {
    barrier, held, nextDeadline, head, deadlineDue,
    wakeSeq: wake?.seq ?? (deadlineDue ? head : null),
    packet: () => buildDecisionPacket({ messages, round: barrier, since: openedAtSeq, head }),
  };
}

export function roundStatusView({ boardDir, meta, control }) {
  const roster = readBoardRoster(boardDir);
  const view = controllerRound({ boardDir, roster, since: meta.headSeq, cutoff: roundCutoff(meta, control) });
  if (!view) return {};
  const { roundId, expectedAgents, completedAgents, missingAgents, status, deadlineAt } = view.barrier;
  return { round: { roundId, expectedAgents, completedAgents, missingAgents, status, deadlineAt } };
}

export function nativeRoundWait({ boardDir, sinceNum, mentionsOnly, cutoff }) {
  const roster = readBoardRoster(boardDir);
  const view = controllerRound({ boardDir, roster, since: sinceNum, mentionsOnly, cutoff });
  if (!view) return null;
  const { roundId, missingAgents, status, validatingAgents } = view.barrier;
  const extras = { round: { roundId, status, missingAgents } };
  const hit = view.wakeSeq !== null;
  // One rendered copy, never both a raw message list and the same packet.
  if (hit) extras.decisionPacket = view.packet().rendered;
  return { hit, head: view.head, messages: [], extras, nextDeadline: view.nextDeadline, validating: validatingAgents.length > 0 };
}

export function nativeWakeAllowed({ boardDir, roster, member, meta, control }) {
  if (member.name !== CTRL || !member.roundId) return true;
  const view = controllerRound({ boardDir, roster, since: meta.headSeq - 1, cutoff: roundCutoff(meta, control) });
  return !view || view.wakeSeq !== null;
}

// Preserve the cancelled slot: removing it could make the remaining
// reports look unanimously successful, or make the last worker vanish.
export function cancelRoundSlot({ boardDir, roster, member, meta, control, caller }) {
  const controller = roster.members[CTRL];
  if (!member.roundId || member === controller || controller?.roundId !== member.roundId) return false;
  const view = controllerRound({ boardDir, roster, since: meta.headSeq, cutoff: roundCutoff(meta, control) });
  if (!view?.barrier.missingAgents.includes(member.name)) return false;
  appendBoardMessageUnlocked(boardDir, meta, {
    agent: member.name, kind: 'error', target: CTRL, roundId: member.roundId,
    roundStatus: 'cancelled', text: '[cancelled] Worker terminated by ' + caller,
  });
  return control.mode === 'running';
}

export function workerRoundHint(member) {
  if (!member.roundId || member.name === CTRL) return '';
  return 'Round ' + member.roundId + ': report to @res-controller with [done], [blocked] or [failed]. Use [ask] only for clarification.';
}

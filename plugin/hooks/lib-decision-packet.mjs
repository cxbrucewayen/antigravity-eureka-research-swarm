/** Pure controller context projection. No model, file access or score semantics. */
import {
  createRoundBarrier, inferRoundStatus, isUrgentRoundMessage, messageRoundId,
  normalizeRoundId, observeRoundBarrier, uniqueRoles,
} from './lib-round-barrier.mjs';

export const DECISION_PACKET_VERSION = '1';
export const DEFAULT_DECISION_PACKET_BUDGET = 12000; // UTF-16 characters, not tokens

const CRITICAL_TEXT = /\b(?:BLOCKED|ERROR|FAIL(?:ED|URE)?|NEGATIVE|COUNTEREXAMPLE|CONTRADICTION|DECISION_REQUIRED|RESULT|VERDICT|[A-Z_]+_STATUS|EVOLVE_DECISION)\b|阻塞|失败|反例|矛盾|冲突|负结果/i;

function seqOf(message) {
  const seq = Number(message?.seq);
  return Number.isSafeInteger(seq) && seq > 0 ? seq : 0;
}

export function classifyDecisionMessage(message, { roundId = '', since = 0, target = 'res-controller' } = {}) {
  const current = roundId ? messageRoundId(message) === roundId : seqOf(message) > since;
  const terminal = Boolean(inferRoundStatus(message));
  const urgent = isUrgentRoundMessage(message);
  const direct = message?.mentions?.some(name => name === target || name === 'all') ||
    message?.agent === 'user-liaison' || /(?:^|\s)@(?:res-controller|all)\b/i.test(message?.text || '');
  const result = terminal || CRITICAL_TEXT.test(message?.text || '');
  const critical = Boolean(current || urgent || result || direct || (message?.kind && message.kind !== 'post'));
  return {
    current, critical, result, urgent, terminal, relevant: critical,
    reason: current ? 'current-round' : urgent ? 'urgent' : result ? 'result' : critical ? 'critical' : 'historical',
  };
}

function fullLine(message, roundId) {
  const status = inferRoundStatus(message);
  const source = message.roundId && message.roundId !== roundId ? ' [other round:' + message.roundId + ']' : '';
  const label = source + (status ? ' [' + status + ']' : '');
  return '[#' + seqOf(message) + '] ' + (message.agent || 'unknown') + label + ': ' + (message.text || '');
}

// Compact contiguous ranges; keep the complete index on the packet even when
// sparse historical chatter would cost more than the evidence itself.
function referenceLine(seqs) {
  if (!seqs.length) return '';
  const ranges = [];
  for (let i = 0; i < seqs.length; i++) {
    const start = seqs[i];
    while (seqs[i + 1] === seqs[i] + 1) i++;
    ranges.push(start === seqs[i] ? start : start + '-' + seqs[i]);
    if (ranges.length === 40 && i < seqs.length - 1) {
      ranges.push('… page read_board({since:' + seqs[i] + '}) through #' + seqs.at(-1));
      break;
    }
  }
  return 'Deferred seqs (' + seqs.length + '): ' + ranges.join(',') +
    '. Retrieve relevant history with read_board({seqs:[...]}) before deciding.';
}

function budgetOf(value) {
  return Math.max(1, Number(value) || DEFAULT_DECISION_PACKET_BUDGET);
}

export function renderDecisionPacket(packet, { budget = packet.budget, target = 'res-controller' } = {}) {
  const p = packet;
  const parts = [
    '[DecisionPacket v' + DECISION_PACKET_VERSION + '] target:' + target,
    'round:' + (p.roundId || 'legacy') + ' complete:' + p.complete + ' status:' + p.status + ' head:#' + p.head,
    'expected:' + (p.expectedAgents.join(',') || '-') + ' completed:' + (p.completedAgents.join(',') || '-') +
      ' missing:' + (p.missingAgents.join(',') || '-'),
  ];
  if (p.status === 'waiting') parts.push('Coordination only. Resolve interruptions; wait for missing reports before deciding.');
  if (p.status === 'incomplete') parts.push('Deadline reached. State missing evidence and uncertainty; do not assume success.');
  if (p.status === 'complete') parts.push('All reported, not necessarily successful. Check contradictions and limitations.');
  for (const message of p.requiredMessages) parts.push(fullLine(message, p.roundId));
  parts.push(referenceLine(p.deferredSeqs));
  const text = parts.filter(Boolean).join('\n');
  return text.length <= budgetOf(budget) ? text : text + '\n[budgetExceeded: required evidence retained in full]';
}

export function buildDecisionPacket({
  messages = [], round = null, roundId, expectedAgents, completedAgents, missingAgents,
  since = 0, head = 0, budget = DEFAULT_DECISION_PACKET_BUDGET,
} = {}) {
  const id = normalizeRoundId(roundId ?? round?.roundId);
  const expected = uniqueRoles(expectedAgents ?? round?.expectedAgents);
  const observed = round || (id && observeRoundBarrier(createRoundBarrier({ roundId: id, expectedAgents: expected }), messages));
  const completedSet = new Set(uniqueRoles(completedAgents ?? observed?.completedAgents));
  const explicitMissing = new Set(uniqueRoles(missingAgents ?? round?.missingAgents));
  const completed = expected.filter(agent => completedSet.has(agent) && !explicitMissing.has(agent));
  const missing = expected.filter(agent => !completed.includes(agent));
  const complete = !id || (expected.length > 0 && missing.length === 0);
  const status = complete ? 'complete' : !expected.length ? 'planning' : observed?.expired ? 'incomplete' : 'waiting';
  const requiredMessages = [];
  const deferredSeqs = [];
  let current = 0;
  let latest = Number(head || observed?.head) || 0;
  for (const message of [...messages].sort((a, b) => seqOf(a) - seqOf(b))) {
    const seq = seqOf(message);
    latest = Math.max(latest, seq);
    const cls = classifyDecisionMessage(message, { roundId: id, since });
    if (cls.current) current++;
    if (cls.critical) requiredMessages.push(message);
    else if (seq) deferredSeqs.push(seq);
  }
  const packet = {
    version: DECISION_PACKET_VERSION,
    roundId: id || null,
    since: Math.max(0, Number(since) || 0),
    head: latest,
    complete, status,
    expectedAgents: expected, completedAgents: completed, missingAgents: missing,
    requiredMessages, deferredSeqs,
    metrics: { current, required: requiredMessages.length, deferred: deferredSeqs.length },
    budget: budgetOf(budget),
  };
  packet.rendered = renderDecisionPacket(packet);
  packet.renderedBytes = Buffer.byteLength(packet.rendered, 'utf8');
  packet.budgetExceeded = packet.rendered.length > packet.budget;
  return packet;
}

export function formatDecisionPacket(packet, options = {}) {
  if ((!options.target || options.target === 'res-controller') &&
      (options.budget ?? packet.budget) === packet.budget) return packet.rendered;
  return renderDecisionPacket(packet, options);
}

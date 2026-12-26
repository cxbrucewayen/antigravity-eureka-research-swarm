/** Pure round policy. A round groups participants, not a research methodology.
 * Terminal means "reported", not "successful". Progress cannot close a slot. */
export const ROUND_ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$';
const ROUND_ID_RE = new RegExp(ROUND_ID_PATTERN);
export const ROUND_STATUSES = Object.freeze(['done', 'ready', 'blocked', 'failed', 'cancelled']);
const ALIASES = new Map([['complete', 'done'], ['completed', 'done'], ['canceled', 'cancelled']]);
const TERMINAL_TAG = /\[\s*(done|round[_ -]?done|report[_ -]?ready|blocked|failed|cancelled|canceled)\s*\]|\b(?:ROUND_DONE|REPORT_READY|ROUND_COMPLETE)\b/i;

export function normalizeRoundId(value) {
  return typeof value === 'string' && ROUND_ID_RE.test(value) ? value : '';
}

export function messageRoundId(message) {
  return normalizeRoundId(message?.roundId);
}

export function normalizeRoundStatus(value) {
  if (typeof value !== 'string') return '';
  const status = value.toLowerCase();
  return ROUND_STATUSES.includes(status) ? status : ALIASES.get(status) || '';
}

export function inferRoundStatus(message, explicit = '') {
  if (message?.kind && !['post', 'error'].includes(message.kind)) return '';
  if (explicit || message?.roundStatus) return normalizeRoundStatus(explicit || message.roundStatus);
  const text = String(message?.text || '');
  if (/^\s*(?:@[\w-]+\s+)*\[\s*(?:ask|discuss|clarify|challenge|revise)\s*\]/i.test(text)) return '';
  const tag = TERMINAL_TAG.exec(text);
  if (tag) return normalizeRoundStatus(tag[1]) || 'done';
  return message?.done === true ? 'done' : '';
}

export function isRoundCompletionMessage(message) {
  return Boolean(inferRoundStatus(message));
}

export function isUrgentRoundMessage(message) {
  // A request for clarification can block the very report we are waiting for.
  if (message?.kind === 'control' || message?.escalate === true || message?.interrupt === true) return true;
  if (message?.kind && message.kind !== 'post') return false;
  return /^\s*(?:@[\w-]+\s+)*\[\s*(?:ask|urgent|pause|stop|interrupt|escalate|convergence_required)\s*\]/i.test(message?.text || '');
}

export function roundRole(value) {
  return String(value ?? '').trim().replace(/^@+/, '').toLowerCase();
}

export function uniqueRoles(values) {
  return [...new Set((Array.isArray(values) ? values : []).map(roundRole).filter(Boolean))];
}

export function createRoundBarrier({ roundId, expectedAgents, openedAtSeq = 0, deadlineAt = null } = {}) {
  const id = normalizeRoundId(roundId);
  if (!id) return null;
  return {
    roundId: id,
    expectedAgents: uniqueRoles(expectedAgents),
    openedAtSeq: Math.max(0, Number(openedAtSeq) || 0),
    deadlineAt: deadlineAt || null,
  };
}

export function observeRoundBarrier(barrier, messages = [], { head = 0, now = Date.now() } = {}) {
  if (!barrier?.roundId) return null;
  const expected = uniqueRoles(barrier.expectedAgents);
  const pending = new Set(expected);
  const validating = new Set(barrier.validatingAgents || []);
  const validatingAgents = new Set();
  const reports = new Map();
  const relevantSeqs = [];
  let latest = Number(head) || 0;
  for (const message of messages) {
    if (messageRoundId(message) !== barrier.roundId) continue;
    const seq = Number(message.seq);
    if (!Number.isSafeInteger(seq) || seq <= barrier.openedAtSeq) continue;
    const agent = roundRole(message.agent);
    if (seq <= (barrier.joinedAfter?.[agent] ?? 0)) continue;
    relevantSeqs.push(seq);
    latest = Math.max(latest, seq);
    if (!pending.has(agent) && !reports.has(agent)) continue;
    const status = inferRoundStatus(message);
    if (status && validating.has(agent)) { validatingAgents.add(agent); continue; }
    if (status && seq > (reports.get(agent)?.seq || 0)) {
      reports.set(agent, { seq, status });
      pending.delete(agent);
    }
  }
  const ready = expected.length > 0 && pending.size === 0;
  const expired = Boolean(barrier.deadlineAt) && Number(now) >= Date.parse(barrier.deadlineAt);
  return {
    ...barrier,
    expectedAgents: expected,
    completedAgents: expected.filter(agent => reports.has(agent)),
    missingAgents: [...pending],
    reports: Object.fromEntries(reports),
    validatingAgents: [...validatingAgents],
    relevantSeqs,
    head: latest,
    expired,
    ready,
    status: !expected.length ? 'planning' : ready ? 'ready' : expired ? 'incomplete' : 'waiting',
  };
}

export function deriveRoundBarrier({
  roundId, members = [], messages = [], openedAtSeq, deadlineAt, head, now,
} = {}) {
  const id = normalizeRoundId(roundId);
  if (!id) return null;
  const workers = members.filter(m => messageRoundId(m) === id && roundRole(m.name) !== 'res-controller' &&
    (m.roundJoinedSeq === undefined || m.roundJoinedSeq >= (openedAtSeq || 0)));
  const barrier = createRoundBarrier({ roundId: id, expectedAgents: workers.map(m => m.name), openedAtSeq, deadlineAt });
  // A CLI worker may post before its subprocess exits and its delivery guard runs.
  barrier.validatingAgents = workers.filter(m => m.executionMode === 'cli' && m.state === 'working').map(m => roundRole(m.name));
  // Replacing a worker with the same name must not reuse the old instance's receipt.
  barrier.joinedAfter = Object.fromEntries(workers.map(m => [roundRole(m.name), Number(m.roundJoinedSeq || 0)]));
  return observeRoundBarrier(barrier, messages, { head, now });
}

export function barrierHasProtocol(barrier) {
  return Boolean(barrier?.roundId && barrier.expectedAgents?.length);
}

/** Pure candidate lifecycle. No board, clock, file, runner or model access.
 * A topic identifies one comparable evaluation protocol. Ids never get recycled. */
import { FORBIDDEN_OBJECT_KEYS, isPlainObject } from './lib-swarm-scope.mjs';

export const CANDIDATE_STATES = Object.freeze([
  'DRAFT',
  'FROZEN',
  'EVAL_QUEUED',
  'EVALUATING',
  'EVALUATED',
  'SUBMIT_READY',
  'SUBMITTED',
  'SCORED',
  'ANALYZED',
]);
export const RECEIPT_STATES = Object.freeze(['EVALUATED', 'SUBMITTED', 'SCORED']);

function requireValue(ok, message, code = 'INVALID_EXPERIMENT') {
  if (!ok) throw Object.assign(new Error(code + ': ' + message), { code });
}

function id(value, label) {
  requireValue(
    typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value) && !FORBIDDEN_OBJECT_KEYS.has(value),
    'Invalid ' + label
  );
  return value;
}

function text(value, label) {
  requireValue(typeof value === 'string' && value.trim() && value.length <= 480, label + ' required (1..480 chars)');
  return value.trim();
}

function match(actual, expected, label) {
  requireValue(actual === expected, label + ' does not match the frozen handoff', 'EVIDENCE_MISMATCH');
}

function finite(value) {
  requireValue(Number.isFinite(value), 'Expected finite numeric score');
  return value;
}

function difference(value, reference) {
  // Remove subtraction noise in reported deltas, preserving raw scores separately.
  return Number(finite(value - reference).toPrecision(14));
}

function measurements(rows, hasParent) {
  requireValue(Array.isArray(rows) && rows.length >= 1 && rows.length <= 32, 'Expected 1..32 measurements');
  const seen = new Set();
  return rows.map((row) => {
    const site = id(row?.site, 'site');
    requireValue(!seen.has(site), 'Duplicate site');
    seen.add(site);
    requireValue(Number.isSafeInteger(row.samples) && row.samples > 0, 'Positive sample count required');
    return {
      site,
      samples: row.samples,
      score: finite(row.score),
      ...(hasParent ? { parentScore: finite(row.parentScore), parentDelta: difference(row.score, row.parentScore) } : {}),
    };
  });
}

function normalizeData(cmd, candidate, parent, proof) {
  const { state } = cmd;
  if (RECEIPT_STATES.includes(state)) {
    requireValue(proof, 'Load an evidence file with op:receipt');
    match(cmd.sourceSha256, candidate?.source?.sha256, 'sourceSha256');
    if (cmd.objective !== undefined) match(cmd.objective, candidate.objective, 'objective');
  }
  switch (state) {
    case 'DRAFT': {
      const objective = cmd.objective ?? parent?.objective ?? 'max';
      requireValue(['min', 'max'].includes(objective), 'objective must be min or max');
      if (cmd.parentId !== undefined) requireValue(parent?.source, 'Parent must already be frozen');
      return {
        hypothesis: text(cmd.hypothesis, 'hypothesis'),
        objective,
        ...(parent ? { parentId: parent.candidateId } : {}),
      };
    }
    case 'FROZEN':
      requireValue(proof, 'Source file required');
      return { source: proof };
    case 'EVAL_QUEUED':
      return { evaluator: id(cmd.evaluator, 'evaluator'), runId: id(cmd.runId, 'runId') };
    case 'EVALUATING':
      match(cmd.runId, candidate.runId, 'runId');
      return { runId: candidate.runId };
    case 'EVALUATED':
      match(cmd.runId, candidate.runId, 'runId');
      if (parent) match(cmd.parentSha256, parent.source.sha256, 'parentSha256');
      return { evaluation: proof, measurements: measurements(cmd.measurements, !!parent) };
    case 'SUBMIT_READY':
      return {};
    case 'SUBMITTED':
      return { submission: proof, submissionId: id(cmd.submissionId, 'submissionId') };
    case 'SCORED':
      match(cmd.submissionId, candidate.submissionId, 'submissionId');
      return { official: proof, score: finite(cmd.score) };
    case 'ANALYZED': {
      requireValue(cmd.scoreSeq === candidate.scoreSeq, 'Supply the exact scoreSeq for this candidate', 'STALE_SCORE');
      requireValue(['adopt', 'defer'].includes(cmd.decision), 'decision must be adopt or defer');
      const data = { scoreSeq: cmd.scoreSeq, decision: cmd.decision, reason: text(cmd.reason, 'reason') };
      if (!candidate.comparison.newRecord || candidate.comparison.localReversal || cmd.lessons !== undefined) {
        data.lessons = {};
        for (const key of ['cause', 'useful', 'conditions', 'nextTest']) data.lessons[key] = text(cmd.lessons?.[key], key);
      }
      return data;
    }
  }
}

// Delta always means child - reference. Only the improvement flags change for losses.
function comparison(candidate, parent, best, score) {
  const direction = candidate.objective === 'min' ? -1 : 1;
  const delta = (ref) => (ref?.score === undefined ? null : difference(score, ref.score));
  const parentDelta = delta(parent);
  const championDelta = delta(best);
  return {
    objective: candidate.objective,
    parentId: candidate.parentId ?? null,
    championId: best?.candidateId ?? null,
    parentDelta,
    championDelta,
    beatParent: parentDelta === null ? null : parentDelta * direction > 0,
    newRecord: championDelta === null || championDelta * direction > 0,
    localReversal:
      parentDelta !== null &&
      candidate.measurements.some((m) => Math.sign(m.parentDelta) * Math.sign(parentDelta) < 0),
  };
}

function keyOf({ topic, candidateId }) {
  requireValue(
    typeof topic === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(topic) && !FORBIDDEN_OBJECT_KEYS.has(topic),
    'Invalid topic'
  );
  return topic + '/' + id(candidateId, 'candidateId');
}

function brief(c) {
  const { seq, topic, candidateId, state, evaluator, runId, score, scoreSeq, comparison, decision } = c;
  return { seq, topic, candidateId, state, evaluator, runId, score, scoreSeq, comparison, decision };
}

/** Private replay projection; all mutations are through monotone events only. */
export function createExperimentIndex() {
  const events = [];
  const byStep = new Map();
  const current = new Map();
  const best = new Map();
  const submissions = new Set();
  const objectives = new Map();
  const pending = new Map();
  const jobs = new Map();
  let latestScoreSeq = 0;

  function checkNext(key, event) {
    const prev = current.get(key);
    const expected = CANDIDATE_STATES[prev ? CANDIDATE_STATES.indexOf(prev.state) + 1 : 0];
    requireValue(
      expected && event.state === expected,
      key + ' expected ' + (expected || 'no further transitions'),
      'INVALID_CANDIDATE_TRANSITION'
    );
  }

  function plan(cmd, actor, proof) {
    const key = keyOf(cmd);
    const { topic, candidateId, state } = cmd;
    const existing = byStep.get(key + '/' + state);
    if (!existing) checkNext(key, cmd);
    const c = current.get(key);
    const parentId = state === 'DRAFT' ? cmd.parentId : c?.parentId;
    const parent = parentId === undefined ? null : current.get(keyOf({ topic, candidateId: parentId }));
    requireValue(!parent || parent.candidateId !== candidateId, 'Self-parent not allowed');
    const data = normalizeData(cmd, c, parent, proof);
    if (existing) {
      requireValue(
        JSON.stringify(existing.data) === JSON.stringify(data),
        key + ' already has different ' + state,
        'EXPERIMENT_CONFLICT'
      );
      return { event: existing, duplicate: true };
    }
    if (state === 'DRAFT' && objectives.has(topic)) {
      requireValue(objectives.get(topic) === data.objective, 'Change topic when the objective changes');
    }
    if (state === 'SUBMITTED') {
      requireValue(!submissions.has(topic + '/' + data.submissionId), 'Submission already linked', 'EXPERIMENT_CONFLICT');
    }
    const event = { seq: events.length + 1, topic, candidateId, state, actor, data };
    if (state === 'SCORED') event.comparison = comparison(c, parent, best.get(topic), data.score);
    return { event, duplicate: false };
  }

  function apply(event) {
    const key = keyOf(event);
    checkNext(key, event);
    const { seq, topic, candidateId, state, data } = event;
    requireValue(seq === events.length + 1 && isPlainObject(data), 'Broken event sequence');
    const c = { ...current.get(key), ...data, topic, candidateId, state, seq };
    if (state === 'DRAFT') objectives.set(topic, data.objective);
    if (state === 'SUBMITTED') submissions.add(topic + '/' + data.submissionId);
    if (state === 'EVAL_QUEUED') jobs.set(key, c);
    if (state === 'EVALUATED') jobs.delete(key);
    if (state === 'SCORED') {
      c.scoreSeq = latestScoreSeq = seq;
      c.comparison = event.comparison;
      pending.set(key, c);
      if (c.comparison.newRecord) best.set(topic, c);
    }
    if (state === 'ANALYZED') pending.delete(key);
    current.set(key, c);
    byStep.set(key + '/' + state, event);
    events.push(event);
  }

  function query({ op, topic, candidateId, state, since = 0, limit = 8 }) {
    if (op === 'get') {
      const candidate = current.get(keyOf({ topic, candidateId }));
      requireValue(candidate, 'Unknown candidate', 'UNKNOWN_CANDIDATE');
      return { candidate };
    }
    requireValue(op === 'queue' || op === 'events', 'Expected get, queue or events');
    requireValue(
      Number.isSafeInteger(since) && since >= 0 && Number.isSafeInteger(limit) && limit >= 1 && limit <= 20,
      'since must be a nonnegative integer and limit 1..20'
    );
    if (state !== undefined) requireValue(CANDIDATE_STATES.includes(state), 'Invalid state filter');
    const items = [];
    let cursor = since;
    for (; cursor < events.length && items.length < limit; cursor++) {
      const row = events[cursor];
      if (
        (topic && row.topic !== topic) ||
        (candidateId && row.candidateId !== candidateId) ||
        (state && row.state !== state)
      )
        continue;
      if (op === 'events') items.push(row);
      else {
        const c = current.get(keyOf(row));
        if (row.seq === c.seq) items.push(brief(c));
      }
    }
    return { items, nextSince: cursor, head: events.length };
  }

  const read = {
    query: (options) => structuredClone(query(options)),
    summary: ({ topic } = {}) => {
      const pendingItems = topic === undefined
        ? [...pending.values()]
        : [...pending.values()].filter((candidate) => candidate.topic === topic);
      const first = pendingItems[0];
      return {
        head: events.length,
        latestScoreSeq,
        pendingCount: pendingItems.length,
        ...(first ? { firstPending: structuredClone(brief(first)) } : {}),
      };
    },
    pendingEvaluation: (actor) => {
      for (const [key, c] of jobs) if (c.evaluator === actor) return key;
    },
  };
  return { plan, apply, read };
}

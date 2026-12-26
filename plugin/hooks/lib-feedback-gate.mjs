/** Candidate-evaluation adapter gates.
 * Generic Swarm dispatch, Reactor claims and board posts stay outside this
 * module; only explicit experiment transitions and the narrow candidate Stop
 * check use these helpers. Critical callers hold the board mutex, the same
 * ordering point as SCORED. */
import { CLUSTER_CONTROLLER_NAME, extractMentions, isOuterIdentityName, makeError } from './lib-board-store.mjs';
import { readExperiments } from './lib-experiment-journal.mjs';

export function feedbackStatus(mainRoot, { topic } = {}) {
  const experiments = readExperiments(mainRoot).summary({ topic });
  return experiments.head ? { experiments } : {};
}

export function assertFeedbackCurrent(mainRoot, { topic } = {}) {
  const { pendingCount, firstPending: f } = readExperiments(mainRoot).summary({ topic });
  if (pendingCount)
    throw makeError(
      'OFFICIAL_FEEDBACK_PENDING',
      pendingCount +
        ' score(s) awaiting ANALYZED; ' +
        f.topic +
        '/' +
        f.candidateId +
        ' scoreSeq=' +
        f.scoreSeq +
        '. Use experiment {op:"queue",state:"SCORED"}; adopt or defer with reason before dispatch.'
    );
}

export function feedbackBlocksWorker(mainRoot, name, { topic } = {}) {
  // Kept as an adapter-local compatibility helper. The generic Reactor no
  // longer calls this project/topic gate.
  if (name === CLUSTER_CONTROLLER_NAME) return false;
  try {
    return readExperiments(mainRoot).summary({ topic }).pendingCount > 0;
  } catch (err) {
    // A speculative scan can see an in-progress external append. Do not run
    // or crash a fire-and-forget reactor. The next board wake rechecks it.
    if (err.code === 'EXPERIMENT_LOG_DAMAGED') return true;
    throw err;
  }
}

export function assertEvaluationReady(mainRoot, sender, text) {
  const ready =
    /\b(?:EXPERIMENT_STATUS|DELIVERABLE_STATUS|EXT_DELIVERABLE_STATUS|RUN_STATUS)\s*:\s*(?:READY(?:_FOR_REVIEW|_FOR_AUDIT)?|REVISED)\b/i;
  if (!ready.test(text) && (!/\bREADY_FOR_REVIEW\b|\[done\]/i.test(text) || /STATUS:\s*BLOCKED\b/i.test(text))) return;
  const key = readExperiments(mainRoot).pendingEvaluation(sender);
  if (key) throw makeError('EVALUATION_EVIDENCE_PENDING', key + ' needs a matching EVALUATED receipt before READY.');
}

export function assertExperimentPost(mainRoot, sender, text) {
  // Compatibility entry point for callers that explicitly opt into the
  // candidate adapter. Core board posts do not invoke it.
  assertEvaluationReady(mainRoot, sender, text);
  // Replies to the controller / liaison remain possible, including BLOCKED reports.
  if (extractMentions(text).some((name) => !isOuterIdentityName(name) && name !== CLUSTER_CONTROLLER_NAME)) {
    assertFeedbackCurrent(mainRoot);
  }
}

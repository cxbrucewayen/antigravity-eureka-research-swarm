/**
 * Turn-scoped optional domain-adapter binding for roster members.
 *
 * The generic runtime must not infer a domain from role names or message text.
 * An adapter is active only after an explicit adapter action touches a worker,
 * and only for that worker's current turn marker.  This keeps candidate
 * evidence checks local to candidate work without making the roster itself
 * domain-specific.
 */

export const DOMAIN_ADAPTER_BINDING_KEY = 'domainAdapterBinding';

function finiteWakeCount(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Mark a member as participating in an adapter during its current turn. */
export function bindDomainAdapterTurn(member, adapterId) {
  if (!member || typeof member !== 'object' || !String(adapterId || '').trim()) return false;
  const existing = member[DOMAIN_ADAPTER_BINDING_KEY];
  if (existing?.mode === 'assignment' && existing.adapterId === String(adapterId).trim()) return false;
  const binding = { adapterId: String(adapterId).trim() };
  if (typeof member.activeTurnId === 'string' && member.activeTurnId.trim()) {
    binding.turnId = member.activeTurnId.trim();
  } else {
    const wakeCount = finiteWakeCount(member.wakeCount);
    if (wakeCount !== null) binding.wakeCount = wakeCount;
  }
  const previous = member[DOMAIN_ADAPTER_BINDING_KEY];
  if (JSON.stringify(previous) === JSON.stringify(binding)) return false;
  member[DOMAIN_ADAPTER_BINDING_KEY] = binding;
  return true;
}

/** Keep an explicitly assigned adapter active until its handoff is consumed. */
export function bindDomainAdapterAssignment(member, adapterId) {
  if (!member || typeof member !== 'object' || !String(adapterId || '').trim()) return false;
  const binding = { adapterId: String(adapterId).trim(), mode: 'assignment' };
  if (JSON.stringify(member[DOMAIN_ADAPTER_BINDING_KEY]) === JSON.stringify(binding)) return false;
  member[DOMAIN_ADAPTER_BINDING_KEY] = binding;
  return true;
}

/** Release an assignment after its adapter-local pending work is gone. */
export function clearDomainAdapterAssignment(member, adapterId) {
  const binding = member?.[DOMAIN_ADAPTER_BINDING_KEY];
  if (!binding || binding.mode !== 'assignment' || binding.adapterId !== adapterId) return false;
  delete member[DOMAIN_ADAPTER_BINDING_KEY];
  return true;
}

/** Resolve the adapter that is active for this member's current turn. */
export function activeDomainAdapterId(member) {
  if (!member || typeof member !== 'object') return null;
  const binding = member[DOMAIN_ADAPTER_BINDING_KEY];
  if (!binding || typeof binding !== 'object' || typeof binding.adapterId !== 'string') return null;
  if (binding.mode === 'assignment') return binding.adapterId;
  if (binding.turnId !== undefined) {
    return binding.turnId && binding.turnId === member.activeTurnId ? binding.adapterId : null;
  }
  if (binding.wakeCount !== undefined) {
    const wakeCount = finiteWakeCount(member.wakeCount);
    return wakeCount !== null && wakeCount === binding.wakeCount ? binding.adapterId : null;
  }
  return null;
}

/** Apply the smallest roster mutation required by one experiment transition. */
export function syncExperimentRoster({ roster, experiments, cmd, actor, member, outer }) {
  let dirty = false;
  if (member) {
    if (cmd.state === 'EVALUATED' && !experiments.pendingEvaluation(actor)) {
      dirty = clearDomainAdapterAssignment(member, 'candidate-evaluation') || dirty;
    } else {
      dirty = bindDomainAdapterTurn(member, 'candidate-evaluation') || dirty;
    }
  }

  // A foreground service may write EVALUATED on behalf of the assigned worker.
  // Resolve the evaluator from the candidate record instead of the caller so
  // the handoff clears the correct assignment and never leaves stale state.
  if (cmd.state === 'EVALUATED') {
    const candidate = experiments.query({ op: 'get', topic: cmd.topic, candidateId: cmd.candidateId }).candidate;
    const evaluatorMember = candidate?.evaluator ? roster.members[candidate.evaluator] : null;
    if (evaluatorMember && !experiments.pendingEvaluation(candidate.evaluator)) {
      dirty = clearDomainAdapterAssignment(evaluatorMember, 'candidate-evaluation') || dirty;
    }
  }

  if (cmd.state === 'EVAL_QUEUED' && cmd.evaluator !== outer) {
    dirty = bindDomainAdapterAssignment(roster.members[cmd.evaluator], 'candidate-evaluation') || dirty;
  }
  return dirty;
}


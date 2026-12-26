/**
 * Thin boundary between the generic Swarm runtime and optional domain
 * adapters.  The core only knows an adapter id and a small lifecycle surface;
 * candidate-evaluation semantics stay in the adapter modules.
 */
import { makeError } from './lib-board-store.mjs';
import { runExperimentAction } from './lib-experiment-channel.mjs';
import { assertEvaluationReady } from './lib-feedback-gate.mjs';
export {
  activeDomainAdapterId,
  bindDomainAdapterAssignment,
  bindDomainAdapterTurn,
  clearDomainAdapterAssignment,
} from './lib-domain-adapter-binding.mjs';

export const DOMAIN_ADAPTER_IDS = Object.freeze(['candidate-evaluation']);

function assertAdapterId(adapterId) {
  if (!DOMAIN_ADAPTER_IDS.includes(adapterId)) {
    throw makeError('UNKNOWN_DOMAIN_ADAPTER', `Unknown domain adapter: ${adapterId || '(empty)'}`);
  }
}

/** Execute an explicitly requested domain-adapter action. */
export function runDomainAdapterAction({ adapterId, ...args } = {}) {
  assertAdapterId(adapterId);
  if (adapterId === 'candidate-evaluation') return runExperimentAction(args);
  throw makeError('UNKNOWN_DOMAIN_ADAPTER', adapterId);
}

/**
 * Optional Stop-contract check.  A missing candidate journal is the normal
 * path for general research and returns immediately without loading any
 * candidate state.  When a candidate evaluation is active, the adapter keeps
 * the exact evidence handoff check that v3.2.1 provided.
 */
export function runDomainAdapterStopCheck({ adapterId, mainRoot, workerRole, text } = {}) {
  if (adapterId !== 'candidate-evaluation' || !mainRoot || !workerRole) return null;
  try {
    assertEvaluationReady(mainRoot, workerRole, text || '');
    return null;
  } catch (err) {
    return { ok: false, detail: err?.message || String(err) };
  }
}


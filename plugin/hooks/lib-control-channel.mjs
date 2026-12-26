/** Foreground-only control adapter. It deliberately grants no governance,
 * handover, post-as or roster privileges to a bound channel. */
import {
  assertOuterAuthorityOrThrow, appendBoardMessageUnlocked, boardDirPath, CLUSTER_CONTROLLER_NAME,
  isOuterIdentityName, makeError, readBoardMeta, readBoardRoster, resolveSwarmCallerContext,
  USER_LIAISON_NAME, withBoardLock, writeBoardRoster,
} from './lib-board-store.mjs';
import {
  bindControlCredential, changeRuntimeControl, controlCredentialMatches, readRuntimeControl,
} from './lib-runtime-control.mjs';
import { readMessageWindow } from './lib-message-index.mjs';
import { pluginSlug, resolveCanonicalProjectRoot } from './lib-swarm-scope.mjs';

export const CONTROL_ACTIONS = Object.freeze([
  'control-status', 'control-bind', 'control-ack', 'drain', 'pause', 'stop', 'resume', 'inject', 'reprioritize',
]);

const bindings = new WeakMap();

// Object identity is minted by the stdio adapter, never deserialized from RPC.
export function createControlConnection() {
  const channel = {};
  bindings.set(channel, new Set());
  return channel;
}

function cleanForeground(ctx) {
  return !ctx.boundWorker && !ctx.workerModeCli && !ctx.hasTurnToken && !ctx.swarmActiveFlag &&
    !ctx.wtCwd.isWorktree && !ctx.wtProc.isWorktree;
}

export function rememberForeground(channel, mainRoot, ctx) {
  if (cleanForeground(ctx) && !ctx.activeCliWorker && isOuterIdentityName(ctx.effectiveCaller)) {
    bindings.get(channel)?.add(mainRoot);
  }
}

export function assertForegroundAuthority(mainRoot, action, ctx, channel, session) {
  const trusted = bindings.get(channel)?.has(mainRoot) ||
    controlCredentialMatches(mainRoot, 'cli', process.env.EUREKA_SWARM_CONTROL_KEY) ||
    controlCredentialMatches(mainRoot, 'hook', session);
  if (action !== 'control-bind' && trusted && cleanForeground(ctx) &&
      (isOuterIdentityName(ctx.effectiveCaller) || ctx.effectiveCaller === ctx.activeCliWorker?.name)) return;
  assertOuterAuthorityOrThrow(action, ctx);
}

export function controlStatus(mainRoot, state = readRuntimeControl(mainRoot)) {
  const { members } = readBoardRoster(boardDirPath(mainRoot));
  const workers = Object.create(null);
  for (const [name, m] of Object.entries(members)) {
    let status = 'idle';
    if (m.state === 'killed' || m.state === 'stopped') status = m.state;
    else if (m.executionMode === 'subagent' && m.snapshotActiveTurn) {
      status = m.confirmedStopTurnId === m.activeTurnId && m.activeTurnId ? 'host_confirmed' :
        (state.mode === 'running' && (m.controlEpoch || 0) >= state.interruptEpoch ? 'host_managed' : 'host_confirmation_required');
    } else if (m.state === 'working') {
      status = state.mode === 'running' ? 'working' : 'pending';
    } else if (state.mode !== 'running' && state.controlEpoch && m.controlAckEpoch === state.controlEpoch) status = 'acknowledged';
    workers[name] = status;
  }
  return { ...state, workers };
}

// Called under the board mutex: no stale controller turn may dispatch new
// research after foreground evidence or a new priority has already arrived.
export function pendingControllerInput(boardDir, controller) {
  if (controller?.name !== CLUSTER_CONTROLLER_NAME || controller.executionMode !== 'cli' ||
      controller.state !== 'working') return;
  const { messages } = readMessageWindow(boardDir, { since: Number(controller.turnStartSeq || 0) });
  return messages.find(m => (m.kind === 'control' || m.kind === 'score') && m.agent === USER_LIAISON_NAME);
}

export function assertControllerInputCurrent(boardDir, controller) {
  const pending = pendingControllerInput(boardDir, controller);
  if (pending) throw makeError('CONTROL_INPUT_PENDING',
    `New foreground input #${pending.seq}. End this turn; resume with the new evidence before dispatching.`);
}

export function runControlAction({ mainRoot, action, callerCtx, channel, session, message, name, turnId }) {
  const boardDir = boardDirPath(mainRoot);
  const result = { ok: true, action };
  if (action === 'control-status') return { ...result, ...controlStatus(mainRoot) };
  assertForegroundAuthority(mainRoot, action, callerCtx, channel, session);
  if (action === 'control-bind') {
    const key = process.env.EUREKA_SWARM_CONTROL_KEY;
    if (!key || key.length < 32) throw makeError('CONTROL_KEY_REQUIRED', 'Set a random EUREKA_SWARM_CONTROL_KEY (>=32 characters) in the foreground environment.');
    bindControlCredential(mainRoot, 'cli', key);
    return result;
  }
  if (action === 'control-ack') {
    return withBoardLock(boardDir, () => {
      const roster = readBoardRoster(boardDir);
      const m = roster.members[name];
      if (m?.executionMode !== 'subagent' || !m.snapshotActiveTurn || !turnId || m.activeTurnId !== turnId ||
          readRuntimeControl(mainRoot).mode === 'running') {
        throw makeError('STALE_WORKER_CREDENTIAL', 'Provide the current native worker name and turnId after host cancellation.');
      }
      m.confirmedStopTurnId = turnId;
      writeBoardRoster(boardDir, roster);
      return { ...result, name, confirmed: true };
    });
  }
  if (action === 'inject' || action === 'reprioritize') {
    if (!String(message || '').trim()) throw makeError('MISSING_MESSAGE', 'Provide a control message.');
    return withBoardLock(boardDir, () => {
      const controller = readBoardRoster(boardDir).members[CLUSTER_CONTROLLER_NAME];
      if (!controller || ['killed', 'stopped'].includes(controller.state)) {
        throw makeError('UNKNOWN_WORKER', 'Dispatch a controller before sending research input.');
      }
      const msg = appendBoardMessageUnlocked(boardDir, readBoardMeta(boardDir), {
        agent: USER_LIAISON_NAME, kind: 'control', target: CLUSTER_CONTROLLER_NAME,
        text: `@${CLUSTER_CONTROLLER_NAME} [${action}] ${String(message).trim()}`,
      });
      return { ...result, seq: msg.seq, executionMode: controller.executionMode, mode: readRuntimeControl(mainRoot).mode };
    });
  }
  const state = changeRuntimeControl(mainRoot, action, () => {
    const meta = readBoardMeta(boardDir);
    return { swarmId: meta.swarmId, seq: Number(meta.headSeq || 0) };
  });
  return { ...result, ...controlStatus(mainRoot, state) };
}

/** Only explicit commands from a previously activated host session. No NLP
 * guesses, quoted examples, forwarded worker messages or mid-turn re-binding. */
export function promptControl({ cwd, host, sessionKeys, isExplicit, active, prompt, slug = pluginSlug() }) {
  if (typeof prompt !== 'string' || !sessionKeys?.[0] || !(active || isExplicit)) return null;
  const command = /^(?:[/$]?(?:eureka-research-swarm|swarm)\s+)?(pause|resume|stop|drain|control-status|暂停|恢复|停止)(?:\s*(?:科研\s*swarm|swarm|研究|任务))?[。！!]?$/i.exec(prompt.trim());
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  if (!command && readRuntimeControl(mainRoot).mode !== 'running') {
    return { action: 'control-status', ...controlStatus(mainRoot) };
  }
  if (!command && !isExplicit) return null;
  const session = JSON.stringify([host, sessionKeys[0]]);
  const ctx = resolveSwarmCallerContext({ cwd, mainRoot, slug });
  if (!cleanForeground(ctx)) return null;
  if (isExplicit && !ctx.activeCliWorker) bindControlCredential(mainRoot, 'hook', session);
  if (!command) return null;
  const verb = command[1].toLowerCase();
  const action = ({ '暂停': 'pause', '恢复': 'resume', '停止': 'stop' })[verb] || verb;
  return runControlAction({ mainRoot, action, callerCtx: ctx, session });
}

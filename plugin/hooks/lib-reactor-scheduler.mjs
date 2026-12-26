/** Completion-driven CLI scheduling. The board transaction in claim is the
 * final arbiter (also across processes); this scan only selects candidates. */
import fs from 'node:fs';
import path from 'node:path';
import { CLUSTER_CONTROLLER_NAME, messageWakesTarget, readBoardMeta, readBoardRoster, withBoardLock, writeBoardRoster } from './lib-board-store.mjs';
import { readMessageWindow } from './lib-message-index.mjs';
import { routeWorkerContext } from './lib-context-router.mjs';
import { controllerRound, roundCutoff } from './lib-round-coordination.mjs';
import { cursorAfterStop, readRuntimeControl, watchRuntimeControl, withAdmission } from './lib-runtime-control.mjs';

function checkout(cwd) {
  const p = path.resolve(cwd);
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

function busyCheckouts(roster, root) {
  const busy = new Set();
  for (const m of Object.values(roster.members)) {
    if (m.executionMode === 'cli' && m.state === 'working') busy.add(checkout(m.cwd || root));
  }
  return busy;
}

export function scanRunnable({ mainRoot, boardDir, isFrozen, roster, onDeadline }) {
  const control = readRuntimeControl(mainRoot);
  const meta = readBoardMeta(boardDir);
  const { swarmId, reactorPaused } = meta;
  if (control.mode !== 'running' || reactorPaused) return [];
  const members = roster || readBoardRoster(boardDir);
  const busy = busyCheckouts(members, mainRoot);
  const candidates = [];
  const waiting = [];
  for (const [name, m] of Object.entries(members.members)) {
    if (m.executionMode !== 'cli' || m.state !== 'waiting') continue;
    const cwd = checkout(m.cwd || mainRoot);
    if (busy.has(cwd)) continue;
    const since = cursorAfterStop(control, swarmId, m.lastReadSeq);
    waiting.push({ name, cwd, since, group: m.groupPrefix });
  }
  if (!waiting.length) return [];
  const { messages } = readMessageWindow(boardDir, { since: Math.min(...waiting.map(w => w.since)) });
  for (const { name, cwd, since, group } of waiting) {
    const round = name === CLUSTER_CONTROLLER_NAME &&
      controllerRound({ boardDir, roster: members, since, cutoff: roundCutoff(meta, control) });
    if (round?.nextDeadline) onDeadline?.(round.nextDeadline);
    const seq = round ? round.wakeSeq : messages.find(msg => msg.seq > since && messageWakesTarget(msg, name, group))?.seq;
    if (seq == null || isFrozen(name)) continue;
    candidates.push({ name, cwd, seq });
  }
  // Oldest pending wake wins on a shared checkout. No head-of-line blocking between checkouts.
  return candidates.sort((a,b) => a.seq - b.seq).filter(({cwd}) => {
    if (busy.has(cwd)) return false;
    busy.add(cwd);
    return true;
  }).map(m => m.name);
}

export function claimPendingTurn({ mainRoot, boardDir, workerName, isFrozen }) {
  return withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    if (meta.reactorPaused || isFrozen(workerName)) return null;
    const roster = readBoardRoster(boardDir);
    const member = roster.members[workerName];
    if (member?.executionMode !== 'cli' || member.state !== 'waiting' ||
        busyCheckouts(roster, mainRoot).has(checkout(member.cwd || mainRoot))) return null;
    const state = readRuntimeControl(mainRoot);
    if (state.mode !== 'running') return null;
    const since = cursorAfterStop(state, meta.swarmId, member.lastReadSeq);
    const cutoff = roundCutoff(meta, state);
    const round = workerName === CLUSTER_CONTROLLER_NAME && controllerRound({ boardDir, roster, since, cutoff });
    if (round && round.wakeSeq === null) return null;
    const { messages, head } = round || readMessageWindow(boardDir, { since });
    const unreadSlice = round ? [] : routeWorkerContext(messages, member);
    if (!round && !unreadSlice.length) return null;
    const decisionPacket = round ? round.packet() : null;
    return withAdmission(mainRoot, live => {
      if (live.controlEpoch !== state.controlEpoch) return null;
      const convergenceNudge = member.pendingConvergenceNudge || '';
      delete member.pendingConvergenceNudge;
      if (Number(member.roundOpenedSeq ?? member.roundJoinedSeq ?? 0) < cutoff) delete member.roundId;
      member.controlEpoch = live.controlEpoch;
      member.state = 'working';
      member.turnStartSeq = head;
      member.wakeCount = Number(member.wakeCount || 0) + 1;
      member.updatedAt = new Date().toISOString();
      writeBoardRoster(boardDir, roster);
      return {
        swarmId: meta.swarmId,
        member: { ...member },
        unreadSlice,
        decisionPacket,
        roundBarrier: round?.barrier,
        headAtClaim: head,
        convergenceNudge,
      };
    });
  });
}

/** Re-scan on a completion, an explicit nudge or an external board append.
 * At most one notification is outstanding. No repeated Promise.race chains
 * attached to slow workers, no model polling, no spin on a full checkout. */
export async function scheduleReadyTurns({ mainRoot, boardDir, state, maxWaves, scan, run, onBatch }) {
  const running = new Map();
  let watcher, timer, resolveNext, dirty = true, firstError, blocked = false;
  let waves = 0;
  let lastWake = '';
  let deadlineTimer, unwatch;
  const signal = () => {
    dirty = true;
    resolveNext?.();
  };
  state.signal = signal;
  const probe = () => {
    try {
      const wake = fs.readFileSync(path.join(boardDir, 'wakeup.seq'), 'utf8');
      if (lastWake !== wake) { lastWake = wake; signal(); }
    } catch { /* no messages yet */ }
  };
  try {
    if (!fs.existsSync(path.join(boardDir, 'roster.json'))) return;
    try {
      watcher = fs.watch(boardDir, (_, file) => {
        if (!file || file === 'wakeup.seq' || file === 'messages.jsonl') signal();
      });
      watcher.on('error', () => watcher.close());
    } catch { /* polling fallback */ }
    probe();
    timer = setInterval(probe, 250);
    while (true) {
      dirty = false;
      clearTimeout(deadlineTimer);
      let deadline;
      if (!blocked && !firstError && waves < maxWaves) {
        const ready = scan(at => { deadline = at; }).filter(name => !running.has(name));
        if (ready.length && onBatch(waves) !== false) {
          waves++;
          for (const name of ready) {
            const task = run(name).catch(err => { firstError ??= err; }).finally(() => {
              running.delete(name);
              signal();
            });
            running.set(name, task);
          }
        } else if (ready.length) blocked = true;
      }
      if (deadline && !blocked && !firstError && waves < maxWaves) {
        // No model heartbeat: one timer, interruptible even if no CLI is running.
        if (mainRoot) unwatch ??= watchRuntimeControl(mainRoot, live => { if (live.mode !== 'running') signal(); });
        deadlineTimer = setTimeout(signal, Math.min(2 ** 31 - 1, Math.max(1, deadline - Date.now())));
      } else if (!running.size && !dirty) break;
      if (!dirty) await new Promise(resolve => { resolveNext = resolve; });
      resolveNext = null;
    }
    if (firstError) throw firstError;
  } finally {
    clearTimeout(deadlineTimer);
    unwatch?.();
    clearInterval(timer);
    watcher?.close();
    state.signal = null;
    await Promise.allSettled(running.values());
  }
}

/**
 * User control state is outside the checkout, in the same trust domain as CLI
 * leases. No board imports: this lock never waits on a board or worktree lock.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { atomicWriteJson, projectGuardDir, resolveCanonicalProjectRoot } from './lib-swarm-scope.mjs';
import { withStateLock } from './lib-state-lock.mjs';

const initial = Object.freeze({ mode: 'running', controlEpoch: 0, interruptEpoch: 0 });
const modes = new Set(['running', 'pause', 'stop', 'drain']);
const hash = value => createHash('sha256').update(value).digest('hex');

function fileFor(mainRoot, name = 'state') {
  return path.join(projectGuardDir(mainRoot, 'runtime-control'), name + '.json');
}

function load(file, fallback) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Unsafe runtime control file');
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

export function readRuntimeControl(mainRoot) {
  try {
    const s = load(fileFor(mainRoot), initial);
    if (modes.has(s?.mode) && Number.isSafeInteger(s.controlEpoch) && s.controlEpoch >= 0 &&
        Number.isSafeInteger(s.interruptEpoch) && s.interruptEpoch >= 0 && s.interruptEpoch <= s.controlEpoch) return s;
  } catch { /* malformed/unreadable state is not permission to run */ }
  return { ...initial, mode: 'fault', error: 'CONTROL_STATE_UNREADABLE' };
}

export function changeRuntimeControl(mainRoot, action, getStopBoundary = null) {
  const mode = action === 'resume' ? 'running' : action;
  if (!modes.has(mode)) throw new Error('Invalid runtime control transition');
  const file = fileFor(mainRoot);
  return withStateLock(file, () => {
    const prev = readRuntimeControl(mainRoot);
    if (prev.mode === 'fault') throw blocked(prev);
    if (prev.mode === mode) return prev;
    // A drain cannot weaken an interrupt; resume is always explicit.
    if (mode === 'drain' && prev.mode !== 'running') throw blocked(prev);
    const controlEpoch = prev.controlEpoch + 1;
    const next = { ...prev, mode, controlEpoch, requestedAt: new Date().toISOString() };
    if (mode === 'pause' || mode === 'stop') next.interruptEpoch = controlEpoch;
    if (mode === 'stop') next.discard = getStopBoundary();
    atomicWriteJson(file, next);
    return next;
  });
}

export function cursorAfterStop(control, swarmId, lastReadSeq) {
  const cutoff = control.discard?.swarmId === swarmId ? control.discard?.seq : 0;
  return Math.max(Number(lastReadSeq || 0), Number(cutoff || 0));
}

export function turnInterrupted(control, epoch) {
  return !['running', 'drain'].includes(control.mode) || Number(epoch || 0) < control.interruptEpoch;
}

function blocked(control) {
  return Object.assign(new Error(`SWARM_CONTROL_BLOCKED: ${control.mode} (epoch ${control.controlEpoch})`),
    { code: 'SWARM_CONTROL_BLOCKED' });
}

export function assertAdmission(mainRoot, { delivery = false, epoch } = {}) {
  const s = readRuntimeControl(mainRoot);
  const workerEpoch = process.env.EUREKA_SWARM_WORKER_MODE === 'cli'
    ? Number(process.env.EUREKA_SWARM_CONTROL_EPOCH || 0) : undefined;
  const captured = epoch ?? workerEpoch;
  if ((s.mode !== 'running' && !(delivery && s.mode === 'drain')) ||
      (captured !== undefined && (!Number.isSafeInteger(captured) || captured < s.interruptEpoch))) throw blocked(s);
  return s;
}

// Serialize the short commit/spawn edge, never the preparation, model or experiment.
export function withAdmission(mainRoot, fn, options) {
  return withStateLock(fileFor(mainRoot), () => fn(assertAdmission(mainRoot, options)));
}

export function resourceAdmission(cwd, fn, epoch) {
  const root = resolveCanonicalProjectRoot(cwd);
  return fn ? withAdmission(root, fn, { epoch }) : assertAdmission(root);
}

// Per-project subscriptions: one bounded poll per active project, no extra model turns.
const observers = new Map();
export function watchRuntimeControl(mainRoot, listener) {
  const key = fileFor(mainRoot);
  let group = observers.get(key);
  if (!group) {
    const listeners = new Set();
    const timer = setInterval(() => {
      const state = readRuntimeControl(mainRoot);
      for (const cb of listeners) cb(state);
    }, 120);
    timer.unref();
    group = { timer, listeners };
    observers.set(key, group);
  }
  group.listeners.add(listener);
  return () => {
    group.listeners.delete(listener);
    if (!group.listeners.size) {
      clearInterval(group.timer);
      observers.delete(key);
    }
  };
}

// The foreground environment key is never a tool argument or board credential.
export function bindControlCredential(mainRoot, kind, secret) {
  const file = fileFor(mainRoot, 'bindings');
  const digest = hash(kind + ':' + secret);
  withStateLock(file, () => {
    const bindings = load(file, {});
    if (bindings[kind] !== digest) atomicWriteJson(file, { ...bindings, [kind]: digest });
  });
}

export function controlCredentialMatches(mainRoot, kind, secret) {
  if (!secret) return false;
  try {
    return load(fileFor(mainRoot, 'bindings'), {})[kind] === hash(kind + ':' + secret);
  } catch { return false; }
}

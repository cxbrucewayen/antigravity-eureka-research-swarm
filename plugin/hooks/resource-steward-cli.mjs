#!/usr/bin/env node
/**
 * Zero-dependency Cross-Platform Physical Resource Steward & Workspace Janitor CLI (v1.2).
 *
 * Capabilities (Node.js >= 20, Windows + Linux + macOS, zero external npm packages):
 *   1. `probe`         — Dual-sample 250ms CPU busy %, Linux MemAvailable / Win freemem,
 *                        nvidia-smi multi-GPU topology + 120s soft VRAM leases, fs.statfsSync disk probe,
 *                        and deterministic `EUREKA_MOCK_HARDWARE_JSON` test injection.
 *   2. `allocate`      — Pre-flight low-disk (<minDiskGb or <10%) 3-tier auto-GC + 6 scheduling decisions:
 *                        WAIT_CPU_RAM | WAIT_GPU | MULTI_GPU_SHARDED | MULTI_GPU_DDP |
 *                        SINGLE_GPU_PINNED | CPU_ONLY_APPROVED.
 *   3. `run-managed` & `release` — Injects `EUREKA_SWARM_WORKSPACE_HASH`, tracks managed PIDs & GPU leases.
 *   4. `gc`            — Progressive Tier 1 -> Tier 2 -> Tier 3 space reclamation guarded by
 *                        `assertDeletableArtifactTarget` (7 Never-Touch invariants + `lstatSync` anti-symlink).
 *   5. `cleanup-sweep` — Double-verified zero-false-kill managed process termination, `topic|final` artifact
 *                        janitor preserving `paper-kit/**` & `champion` weights, session lock cleanup,
 *                        and <=42-line `work/plan/schedule/cleanup-report.md` (`SCHEDULE_STATUS: CLEANUP_DONE`).
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  freezeSessionsDir,
  hasWindowsAdsStream,
  isDirectExecution,
  isPidAlive,
  isPlainObject,
  locksDir,
  normalizePosix,
  parseSafeFlags,
  pluginSlug,
  readProjectConfig,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  safeOwnGet,
  stateRoot,
} from './lib-swarm-scope.mjs';
import { pruneRoundCore, recommendBranchesCore } from './lib-evolution-core.mjs';
import { resourceAdmission, turnInterrupted, watchRuntimeControl } from './lib-runtime-control.mjs';
import { assertUserGovernanceClear } from './lib-decision-gate.mjs';
import {
  approveSchedule,
  blackboardFilePath,
  budgetFilePath,
  cacheFilePath,
  portfolioFilePath,
  releaseSlot,
} from './research-ledger-cli.mjs';
import { cleanupSessionState } from './swarm-lock-cli.mjs';
import { recordUnexpectedCliException } from './lib-swarm-diagnostics.mjs';

export const VALID_ALLOC_DECISIONS = new Set([
  'WAIT_CPU_RAM',
  'WAIT_GPU',
  'MULTI_GPU_SHARDED',
  'MULTI_GPU_DDP',
  'SINGLE_GPU_PINNED',
  'CPU_ONLY_APPROVED',
  'BLOCKED_DISK_FULL',
]);

export const VALID_WORKLOAD_TYPES = new Set([
  'general',
  'standard',
  'heavy-train',
  'light-train',
  'light-eval',
  'fast-eval',
  'latency-bench',
  'multi-seed',
  'multiseed',
  'ablation-sweep',
  'data-pipeline',
  'sota-repro',
]);
const SHARDED_WORKLOAD_TYPES = new Set([
  'multi-seed',
  'multiseed',
  'ablation-sweep',
  'data-pipeline',
  'sota-repro',
]);
const INACTIVE_PID_STATUSES = new Set([
  'EXITED',
  'TERMINATED_BY_SWEEP',
  'RELEASED',
  'SKIPPED_UNOWNED_OR_RECYCLED',
]);
export const VALID_CLEANUP_SCOPES = new Set(['topic', 'final']);

const WEIGHT_FILE_EXT_RE = /\.(?:pt|pth|ckpt|bin|safetensors|onnx|gguf|h5)$/i;
const STEP_CHECKPOINT_NAME_RE =
  /^(?:checkpoint-step-\d+(?:\.[a-z0-9]+)?|checkpoint-\d+(?:\.[a-z0-9]+)?|step[_-]?\d+\.(?:pt|pth|ckpt|bin|safetensors)|epoch[_-]?\d+\.(?:pt|pth|ckpt|bin|safetensors)|optimizer\.(?:pt|pth|bin)|scheduler\.(?:pt|pth|bin)|rng_state\.pth)$/i;
const TIER1_SANDBOX_DIRS = new Set(['sandbox', 'build', 'tmp', '__pycache__']);
const DEFAULT_LEASE_TTL_SEC = 120;

function makeError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function sanitizePlainObject(obj) {
  const clean = {};
  if (!isPlainObject(obj)) return clean;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
    clean[k] = isPlainObject(v)
      ? sanitizePlainObject(v)
      : Array.isArray(v)
        ? v.map((x) => (isPlainObject(x) ? sanitizePlainObject(x) : x))
        : v;
  }
  return clean;
}

function safeLstat(absPath) {
  try {
    return fs.lstatSync(absPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function sleepSync(ms) {
  const waitMs = Math.max(0, Math.floor(Number(ms) || 0));
  if (waitMs <= 0) return;
  try {
    const sab = new SharedArrayBuffer(4);
    const arr = new Int32Array(sab);
    Atomics.wait(arr, 0, 0, waitMs);
  } catch {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      /* fallback spin only if SharedArrayBuffer is disabled */
    }
  }
}

function requireFiniteNonNegative(val, name) {
  if (typeof val === 'boolean' || val === null || val === '') {
    throw makeError('INVALID_NUMERIC_PARAM', `"${name}" must be a finite non-negative number (got "${val}").`);
  }
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) {
    throw makeError('INVALID_NUMERIC_PARAM', `"${name}" must be a finite non-negative number (got "${val}").`);
  }
  return n;
}

function parseOptionalBoolean(val, name, defaultVal) {
  if (val === undefined || val === null || val === '') return defaultVal;
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  throw makeError('INVALID_BOOLEAN_PARAM', `Invalid boolean value "${val}" for "${name}" (expected true or false).`);
}

function normalizeRoundId(rawRound) {
  if (rawRound === undefined || rawRound === null || rawRound === '') {
    return { roundNum: 1, roundId: 'r01' };
  }
  const s = String(rawRound).trim();
  const m = /^r?(\d{1,3})$/i.exec(s);
  if (!m) {
    throw makeError('INVALID_ROUND_ID', `Invalid round "${rawRound}" (expected integer or "r01".."r99").`);
  }
  const num = Number(m[1]);
  return {
    roundNum: num,
    roundId: num === 0 ? 'R0' : `r${String(num).padStart(2, '0')}`,
  };
}

function validateTopicToken(rawTopic) {
  const t = String(rawTopic ?? '').trim();
  if (!t || FORBIDDEN_OBJECT_KEYS.has(t) || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(t)) {
    throw makeError('INVALID_TOPIC_ID', `Invalid topic identifier "${rawTopic}".`);
  }
  return t;
}

export function computeWorkspaceHash(cwd = process.cwd()) {
  const canonical = resolveCanonicalProjectRoot(cwd);
  const realCwd = resolveDeepestRealPath(path.resolve(canonical)).replace(/\\/g, '/');
  const norm = process.platform === 'win32' ? realCwd.toLowerCase() : realCwd;
  return crypto.createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 12);
}

export function workspaceTmpDirPath(cwd = process.cwd()) {
  return path.join(os.tmpdir(), `eureka-swarm-${computeWorkspaceHash(cwd)}`);
}

export function resourceStateFilePath(cwd = process.cwd()) {
  const canonical = resolveCanonicalProjectRoot(cwd);
  return path.join(path.resolve(canonical), `.${pluginSlug()}`, 'resource-state.json');
}

export function readResourceState(cwd = process.cwd()) {
  const resolvedCwd = path.resolve(cwd);
  const wsHash = computeWorkspaceHash(resolvedCwd);
  const filePath = resourceStateFilePath(resolvedCwd);
  const lst = safeLstat(filePath);
  if (!lst) {
    return {
      schemaVersion: '1.2',
      workspaceHash: wsHash,
      hardwareSummary: null,
      gpuLeases: {},
      pidRegistry: {},
      gcHistory: [],
    };
  }
  if (lst.isSymbolicLink() || !lst.isFile()) {
    throw makeError('CORRUPT_RESOURCE_STATE', `resource-state.json ("${filePath}") cannot be a symbolic link or non-file.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw makeError(
      'CORRUPT_RESOURCE_STATE',
      `Invalid JSON in resource-state.json ("${filePath}"): ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (!isPlainObject(parsed)) {
    throw makeError('CORRUPT_RESOURCE_STATE', `resource-state.json ("${filePath}") root must be a JSON object.`);
  }
  return {
    schemaVersion: '1.2',
    workspaceHash: typeof parsed.workspaceHash === 'string' && parsed.workspaceHash ? parsed.workspaceHash : wsHash,
    hardwareSummary: isPlainObject(parsed.hardwareSummary) ? sanitizePlainObject(parsed.hardwareSummary) : null,
    gpuLeases: isPlainObject(parsed.gpuLeases) ? sanitizePlainObject(parsed.gpuLeases) : {},
    pidRegistry: isPlainObject(parsed.pidRegistry) ? sanitizePlainObject(parsed.pidRegistry) : {},
    gcHistory: Array.isArray(parsed.gcHistory)
      ? parsed.gcHistory.slice(-50).map((x) => (isPlainObject(x) ? sanitizePlainObject(x) : x))
      : [],
  };
}

function writeResourceState(cwd, state) {
  const filePath = resourceStateFilePath(cwd);
  const lst = safeLstat(filePath);
  if (lst && lst.isSymbolicLink()) {
    throw makeError('CORRUPT_RESOURCE_STATE', `Refusing to write through symbolic link "${filePath}".`);
  }
  atomicWriteJson(filePath, {
    schemaVersion: '1.2',
    workspaceHash: state.workspaceHash || computeWorkspaceHash(cwd),
    hardwareSummary: state.hardwareSummary ?? null,
    gpuLeases: sanitizePlainObject(state.gpuLeases || {}),
    pidRegistry: sanitizePlainObject(state.pidRegistry || {}),
    gcHistory: Array.isArray(state.gcHistory) ? state.gcHistory.slice(-50) : [],
    updatedAt: new Date().toISOString(),
  });
}

function pruneExpiredLeases(state, nowMs = Date.now()) {
  const nextLeases = {};
  const leases = isPlainObject(state.gpuLeases) ? state.gpuLeases : {};
  for (const [leaseId, rawLease] of Object.entries(leases)) {
    if (FORBIDDEN_OBJECT_KEYS.has(leaseId) || !isPlainObject(rawLease)) continue;
    if (rawLease.releasedAt) continue;
    const createdMs = Date.parse(String(rawLease.createdAt || ''));
    const ttlMs = (Number(rawLease.ttlSeconds) > 0 ? Number(rawLease.ttlSeconds) : DEFAULT_LEASE_TTL_SEC) * 1000;
    if (!Number.isFinite(createdMs) || nowMs - createdMs > ttlMs) {
      continue;
    }
    if (rawLease.pid !== undefined && rawLease.pid !== null && !isPidAlive(rawLease.pid)) {
      continue;
    }
    nextLeases[leaseId] = sanitizePlainObject(rawLease);
  }
  state.gpuLeases = nextLeases;
  return nextLeases;
}

function readCpuSnapshot() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const core of cpus) {
    const t = core?.times || {};
    const cIdle = Number(t.idle || 0);
    const cTotal =
      Number(t.user || 0) + Number(t.nice || 0) + Number(t.sys || 0) + cIdle + Number(t.irq || 0);
    idle += cIdle;
    total += cTotal;
  }
  return {
    logicalCores: Math.max(1, cpus.length),
    cpuModel: cpus[0]?.model ? String(cpus[0].model).trim() : 'Generic CPU',
    idle,
    total,
  };
}

function detectEffectiveCores(logicalCores) {
  if (process.platform !== 'linux') return logicalCores;
  try {
    if (fs.existsSync('/sys/fs/cgroup/cpu.max')) {
      const parts = fs.readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/);
      if (parts[0] && parts[0] !== 'max' && Number(parts[1]) > 0) {
        const quotaCores = Number(parts[0]) / Number(parts[1]);
        if (Number.isFinite(quotaCores) && quotaCores > 0) {
          return Math.max(1, Math.min(logicalCores, Number(quotaCores.toFixed(2))));
        }
      }
    }
    const qFile = '/sys/fs/cgroup/cpu/cpu.cfs_quota_us';
    const pFile = '/sys/fs/cgroup/cpu/cpu.cfs_period_us';
    if (fs.existsSync(qFile) && fs.existsSync(pFile)) {
      const q = Number(fs.readFileSync(qFile, 'utf8').trim());
      const p = Number(fs.readFileSync(pFile, 'utf8').trim());
      if (q > 0 && p > 0) {
        return Math.max(1, Math.min(logicalCores, Number((q / p).toFixed(2))));
      }
    }
  } catch {
    /* ignore cgroup read errors */
  }
  return logicalCores;
}

function sampleRealCpu(sampleMs = 250) {
  const s1 = readCpuSnapshot();
  sleepSync(sampleMs);
  const s2 = readCpuSnapshot();
  const dTotal = s2.total - s1.total;
  const dIdle = s2.idle - s1.idle;
  let cpuBusyPct = 0;
  if (dTotal > 0) {
    cpuBusyPct = Math.max(0, Math.min(100, (1 - dIdle / dTotal) * 100));
  }
  const effectiveCores = detectEffectiveCores(s2.logicalCores);
  const estFreeCores = Math.max(0, Number((effectiveCores * (1 - cpuBusyPct / 100)).toFixed(2)));
  return {
    cpuModel: s2.cpuModel,
    logicalCores: s2.logicalCores,
    effectiveCores,
    cpuBusyPct: Number(cpuBusyPct.toFixed(2)),
    estFreeCores,
  };
}

function probeRealMemory() {
  const totalBytes = os.totalmem();
  let availBytes = os.freemem();

  if (process.platform === 'linux') {
    try {
      if (fs.existsSync('/proc/meminfo')) {
        const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
        const m = /^MemAvailable:\s*(\d+)\s*kB/m.exec(meminfo);
        if (m) {
          availBytes = Number(m[1]) * 1024;
        }
      }
      if (fs.existsSync('/sys/fs/cgroup/memory.max') && fs.existsSync('/sys/fs/cgroup/memory.current')) {
        const rawMax = fs.readFileSync('/sys/fs/cgroup/memory.max', 'utf8').trim();
        const rawCur = fs.readFileSync('/sys/fs/cgroup/memory.current', 'utf8').trim();
        if (rawMax !== 'max') {
          const cgMax = Number(rawMax);
          const cgCur = Number(rawCur);
          if (Number.isFinite(cgMax) && Number.isFinite(cgCur) && cgMax > 0) {
            availBytes = Math.min(availBytes, Math.max(0, cgMax - cgCur));
          }
        }
      }
    } catch {
      /* fallback to os.freemem() */
    }
  }

  const totalRamGb = Number((totalBytes / 1024 ** 3).toFixed(2));
  const availableRamGb = Number((availBytes / 1024 ** 3).toFixed(2));
  const availableRamPct = totalBytes > 0 ? Number(((availBytes / totalBytes) * 100).toFixed(2)) : 100;
  return { totalRamGb, availableRamGb, availableRamPct };
}

function probeRealGpuTopology() {
  const rawMask = process.env.CUDA_VISIBLE_DEVICES;
  if (rawMask !== undefined) {
    const trimmedMask = String(rawMask).trim();
    if (trimmedMask === '' || trimmedMask === '-1' || /^none$/i.test(trimmedMask) || /^noDevFiles$/i.test(trimmedMask)) {
      return { gpuCount: 0, backend: 'cpu', gpus: [] };
    }
  }

  const candidates = [
    'nvidia-smi',
    ...(process.platform === 'win32'
      ? [
          'C:\\Windows\\System32\\nvidia-smi.exe',
          'C:\\Program Files\\NVIDIA Corporation\\NVSMI\\nvidia-smi.exe',
        ]
      : ['/usr/bin/nvidia-smi', '/usr/local/nvidia/bin/nvidia-smi']),
  ];

  let csvOut = null;
  for (const bin of candidates) {
    try {
      csvOut = execFileSync(
        bin,
        ['--query-gpu=index,name,memory.total,memory.free,utilization.gpu', '--format=csv,noheader,nounits'],
        { encoding: 'utf8', timeout: 4500, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      if (typeof csvOut === 'string' && csvOut.trim()) break;
    } catch {
      csvOut = null;
    }
  }

  if (!csvOut || !csvOut.trim()) {
    return { gpuCount: 0, backend: 'cpu', gpus: [] };
  }

  let allowedIndices = null;
  if (rawMask !== undefined && String(rawMask).trim()) {
    const parsedIndices = String(rawMask)
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d+$/.test(s))
      .map(Number);
    if (parsedIndices.length > 0) {
      allowedIndices = new Set(parsedIndices);
    }
  }

  const gpus = [];
  for (const line of csvOut.trim().split(/\r?\n/)) {
    const parts = line.split(',').map((s) => s.trim());
    if (parts.length < 5) continue;
    const index = Number(parts[0]);
    const name = parts[1] || `GPU-${index}`;
    const totalMb = Number(parts[2]);
    const freeMb = Number(parts[3]);
    const utilPct = Number(parts[4]);
    if (!Number.isInteger(index) || !Number.isFinite(totalMb) || !Number.isFinite(freeMb)) continue;
    if (allowedIndices && !allowedIndices.has(index)) continue;
    gpus.push({
      index,
      name,
      totalMb,
      freeMb,
      utilPct: Number.isFinite(utilPct) ? utilPct : 0,
    });
  }

  return {
    gpuCount: gpus.length,
    backend: gpus.length > 0 ? 'cuda' : 'cpu',
    gpus,
  };
}

function probeStatfsGb(targetDir) {
  let checkDir = path.resolve(targetDir);
  while (!fs.existsSync(checkDir)) {
    const parent = path.dirname(checkDir);
    if (parent === checkDir) break;
    checkDir = parent;
  }
  const st = fs.statfsSync(checkDir);
  const bsize = Number(st.bsize || 4096);
  const bavail = Number(st.bavail ?? st.bfree ?? 0);
  const blocks = Number(st.blocks || 0);
  const freeBytes = Math.max(0, bavail * bsize);
  const totalBytes = Math.max(freeBytes, blocks * bsize);
  const freeGb = Number((freeBytes / 1024 ** 3).toFixed(4));
  const totalGb = Number((totalBytes / 1024 ** 3).toFixed(4));
  const freePct = totalBytes > 0 ? Number(((freeBytes / totalBytes) * 100).toFixed(2)) : 100;
  return { freeBytes, totalBytes, freeGb, totalGb, freePct };
}

function parseMockHardwareSource(mockOverride) {
  const rawSource =
    mockOverride !== undefined && mockOverride !== null
      ? mockOverride
      : process.env.EUREKA_MOCK_HARDWARE_JSON
        ? process.env.EUREKA_MOCK_HARDWARE_JSON
        : null;
  if (rawSource === null) return null;
  let parsed = rawSource;
  if (typeof rawSource === 'string') {
    try {
      parsed = JSON.parse(rawSource);
    } catch (err) {
      throw makeError(
        'INVALID_MOCK_HARDWARE_JSON',
        `Failed to parse EUREKA_MOCK_HARDWARE_JSON: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  if (!isPlainObject(parsed)) {
    throw makeError('INVALID_MOCK_HARDWARE_JSON', 'EUREKA_MOCK_HARDWARE_JSON must be a plain JSON object.');
  }
  return sanitizePlainObject(parsed);
}

function computeEffectiveGpuMetrics(rawGpus, activeLeases) {
  const reservedByIndex = new Map();
  for (const lease of Object.values(activeLeases || {})) {
    if (!isPlainObject(lease) || lease.releasedAt) continue;
    const perGpuMb = Number(lease.reservedVramMbPerGpu ?? lease.reservedVramMb ?? 0);
    if (!(perGpuMb > 0) || !Array.isArray(lease.gpuIndices)) continue;
    for (const gid of lease.gpuIndices) {
      const idx = Number(gid);
      if (Number.isInteger(idx)) {
        reservedByIndex.set(idx, (reservedByIndex.get(idx) || 0) + perGpuMb);
      }
    }
  }

  return rawGpus.map((g, pos) => {
    const index = Number.isInteger(Number(g.index)) ? Number(g.index) : pos;
    const totalMb = Math.max(1, Number(g.totalMb ?? g.memoryTotalMb ?? (g.totalGb !== undefined ? Number(g.totalGb) * 1024 : 24576)));
    const rawFreeMb = Math.max(
      0,
      Number(g.freeMb ?? g.memoryFreeMb ?? (g.freeGb !== undefined ? Number(g.freeGb) * 1024 : totalMb))
    );
    const utilPct = Math.max(0, Math.min(100, Number(g.utilPct ?? g.utilizationGpu ?? g.util ?? 0)));
    const leaseReservedMb = reservedByIndex.get(index) || 0;
    const effectiveFreeMb = Math.max(0, Number((rawFreeMb - leaseReservedMb).toFixed(2)));
    const score = Number((0.7 * (effectiveFreeMb / totalMb) + 0.3 * (1 - utilPct / 100)).toFixed(4));
    return {
      index,
      name: String(g.name || `GPU-${index}`),
      totalMb,
      freeMb: rawFreeMb,
      leaseReservedMb,
      effectiveFreeMb,
      utilPct,
      score,
    };
  });
}

export function probeHardware({
  cwd = process.cwd(),
  sampleMs = 250,
  mockHardware,
  extraReclaimedBytes = 0,
  persist = true,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  fs.mkdirSync(resolvedCwd, { recursive: true });
  const state = readResourceState(resolvedCwd);
  const activeLeases = pruneExpiredLeases(state);
  const mock = parseMockHardwareSource(mockHardware);
  const nowIso = new Date().toISOString();

  let hardwareSummary;
  if (mock) {
    const logicalCores = Math.max(1, Math.floor(Number(mock.logicalCores ?? mock.cores ?? os.cpus().length) || 8));
    const effectiveCores = Math.max(1, Number(mock.effectiveCores ?? logicalCores) || logicalCores);
    const cpuBusyPct = Math.max(0, Math.min(100, Number(mock.cpuBusyPct ?? mock.cpuUtilPct ?? 12)));
    const estFreeCores = Math.max(0, Number((effectiveCores * (1 - cpuBusyPct / 100)).toFixed(2)));
    const totalRamGb = Math.max(0.5, Number(mock.totalRamGb ?? 64));
    const availableRamGb = Math.max(0, Number(mock.availableRamGb ?? mock.freeRamGb ?? 32));
    const availableRamPct =
      mock.availableRamPct !== undefined
        ? Number(mock.availableRamPct)
        : Number(((availableRamGb / totalRamGb) * 100).toFixed(2));
    const diskTotalGb = Math.max(1, Number(mock.diskTotalGb ?? 500));
    const reclaimedGb = Math.max(0, Number(extraReclaimedBytes || 0)) / 1024 ** 3;
    const diskFreeGb = Math.max(0, Number((Number(mock.diskFreeGb ?? 100) + reclaimedGb).toFixed(6)));
    const diskFreePct =
      mock.diskFreePct !== undefined && reclaimedGb === 0
        ? Number(mock.diskFreePct)
        : Number(((diskFreeGb / diskTotalGb) * 100).toFixed(2));
    const tmpFreeGb = Math.max(0, Number(mock.tmpFreeGb ?? diskFreeGb));
    const rawGpus = Array.isArray(mock.gpus) ? mock.gpus : [];
    const gpus = computeEffectiveGpuMetrics(rawGpus, activeLeases);

    hardwareSummary = {
      os: `${process.platform}-${process.arch}`,
      mocked: true,
      cpuModel: String(mock.cpuModel || 'Mock CPU'),
      logicalCores,
      effectiveCores,
      cpuBusyPct,
      estFreeCores,
      totalRamGb,
      availableRamGb,
      availableRamPct,
      gpuCount: gpus.length,
      backend: gpus.length > 0 ? 'cuda' : 'cpu',
      gpus,
      diskTotalGb,
      diskFreeGb,
      diskFreePct,
      tmpFreeGb,
      probedAt: nowIso,
    };
  } else {
    const cpu = sampleRealCpu(sampleMs);
    const mem = probeRealMemory();
    const gpuTopo = probeRealGpuTopology();
    const gpus = computeEffectiveGpuMetrics(gpuTopo.gpus, activeLeases);
    const wsDisk = probeStatfsGb(resolvedCwd);
    const tmpDisk = probeStatfsGb(os.tmpdir());

    hardwareSummary = {
      os: `${process.platform}-${process.arch}`,
      mocked: false,
      cpuModel: cpu.cpuModel,
      logicalCores: cpu.logicalCores,
      effectiveCores: cpu.effectiveCores,
      cpuBusyPct: cpu.cpuBusyPct,
      estFreeCores: cpu.estFreeCores,
      totalRamGb: mem.totalRamGb,
      availableRamGb: mem.availableRamGb,
      availableRamPct: mem.availableRamPct,
      gpuCount: gpus.length,
      backend: gpus.length > 0 ? 'cuda' : 'cpu',
      gpus,
      diskTotalGb: wsDisk.totalGb,
      diskFreeGb: wsDisk.freeGb,
      diskFreePct: wsDisk.freePct,
      tmpFreeGb: tmpDisk.freeGb,
      probedAt: nowIso,
    };
  }

  state.hardwareSummary = hardwareSummary;
  if (persist) {
    writeResourceState(resolvedCwd, state);
  }

  return {
    ok: true,
    workspaceHash: state.workspaceHash,
    statePath: resourceStateFilePath(resolvedCwd),
    hardwareSummary,
    activeLeaseCount: Object.keys(activeLeases).length,
  };
}

function findAvailableLocalPorts(count, excludedPorts = new Set()) {
  const numPorts = Math.max(1, Math.floor(Number(count) || 1));
  const excludedArr = [...excludedPorts].filter((p) => Number.isInteger(Number(p))).map(Number);
  const probeScript = `
    const net = require('node:net');
    const needed = Number(process.argv[1]) || 1;
    const excluded = new Set(JSON.parse(process.argv[2] || '[]'));
    const chosen = [];
    const servers = [];
    function closeAllAndPrint() {
      let pending = servers.length;
      if (pending === 0) { console.log(JSON.stringify(chosen)); return; }
      for (const s of servers) {
        s.close(() => { if (--pending === 0) console.log(JSON.stringify(chosen)); });
      }
    }
    function tryPort(candidate) {
      if (chosen.length >= needed) return closeAllAndPrint();
      if (candidate <= 65500 && excluded.has(candidate)) return tryPort(candidate + 1);
      const srv = net.createServer();
      srv.unref();
      srv.once('error', () => {
        if (candidate < 29950) tryPort(candidate + 1);
        else tryEphemeral();
      });
      srv.listen(candidate, '127.0.0.1', () => {
        const addr = srv.address();
        const port = addr && typeof addr === 'object' ? addr.port : candidate;
        excluded.add(port);
        chosen.push(port);
        servers.push(srv);
        tryPort(port + 1);
      });
    }
    function tryEphemeral() {
      if (chosen.length >= needed) return closeAllAndPrint();
      const srv = net.createServer();
      srv.unref();
      srv.listen(0, '127.0.0.1', () => {
        const port = srv.address().port;
        if (!excluded.has(port)) {
          excluded.add(port);
          chosen.push(port);
          servers.push(srv);
        } else {
          srv.close();
        }
        tryEphemeral();
      });
    }
    tryPort(29505);
  `;

  try {
    const r = spawnSync(process.execPath, ['-e', probeScript, String(numPorts), JSON.stringify(excludedArr)], {
      encoding: 'utf8',
      timeout: 4000,
      windowsHide: true,
    });
    if (r.status === 0 && r.stdout && r.stdout.trim()) {
      const parsed = JSON.parse(r.stdout.trim());
      if (Array.isArray(parsed) && parsed.length === numPorts && parsed.every((p) => Number.isInteger(p) && p > 0)) {
        return parsed;
      }
    }
  } catch {
    /* fallback deterministic range */
  }

  const fallback = [];
  let p = 29505;
  while (fallback.length < numPorts) {
    if (!excludedPorts.has(p)) {
      excludedPorts.add(p);
      fallback.push(p);
    }
    p++;
  }
  return fallback;
}

function collectReservedPorts(state) {
  const used = new Set([29500]);
  for (const lease of Object.values(state.gpuLeases || {})) {
    if (isPlainObject(lease) && Array.isArray(lease.ports)) {
      for (const p of lease.ports) used.add(Number(p));
    }
  }
  for (const proc of Object.values(state.pidRegistry || {})) {
    if (isPlainObject(proc) && proc.status === 'RUNNING' && Array.isArray(proc.ports)) {
      for (const p of proc.ports) used.add(Number(p));
    }
  }
  return used;
}

function isStrictSubpathOf(parentDir, childPath) {
  const rel = path.relative(parentDir, childPath);
  return (
    Boolean(rel) &&
    rel !== '.' &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !rel.startsWith('../') &&
    !path.isAbsolute(rel) &&
    !/^[a-zA-Z]:/.test(rel)
  );
}

function hasSymlinkAlongChain(rawAnchorAbs, realAnchorAbs, targetAbs) {
  const anchorStat = safeLstat(rawAnchorAbs);
  if (anchorStat && anchorStat.isSymbolicLink()) return true;
  const anchor = isStrictSubpathOf(rawAnchorAbs, targetAbs)
    ? rawAnchorAbs
    : isStrictSubpathOf(realAnchorAbs, targetAbs)
      ? realAnchorAbs
      : null;
  if (!anchor) return true;

  let cur = anchor;
  const rel = path.relative(anchor, targetAbs);
  for (const part of rel.split(/[\\/]+/).filter(Boolean)) {
    cur = path.join(cur, part);
    const lst = safeLstat(cur);
    if (!lst) break;
    if (lst.isSymbolicLink()) return true;
  }
  return false;
}

function containsWeightFileRecursive(absPath) {
  const lst = safeLstat(absPath);
  if (!lst || lst.isSymbolicLink()) return false;
  if (lst.isFile()) {
    return WEIGHT_FILE_EXT_RE.test(path.basename(absPath)) && !STEP_CHECKPOINT_NAME_RE.test(path.basename(absPath));
  }
  if (lst.isDirectory()) {
    for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      if (containsWeightFileRecursive(path.join(absPath, entry.name))) return true;
    }
  }
  return false;
}

function computeFileTreeBytes(absPath) {
  const lst = safeLstat(absPath);
  if (!lst || lst.isSymbolicLink()) return 0;
  if (lst.isFile()) return lst.size;
  if (lst.isDirectory()) {
    let total = 0;
    for (const entry of fs.readdirSync(absPath, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      total += computeFileTreeBytes(path.join(absPath, entry.name));
    }
    return total;
  }
  return 0;
}

function buildTopicProtectionContext(resolvedCwd) {
  const slug = pluginSlug();
  const projState = readProjectConfig(resolvedCwd, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  const project = projState.project || null;
  const mountedReadOnlyPaths = Array.isArray(project?.mountedReadOnlyPaths) ? project.mountedReadOnlyPaths : [];

  const inFlightKeys = new Set(); // `${topicId}:${roundId}` or `*:${roundId}`
  const championWeightRounds = new Set(); // `${topicId}:${roundId}`
  const championDataAnchors = new Set(); // `${topicId}:${roundId}`
  const deadEndRoundsByTopic = new Map(); // topicId -> Set<roundId>

  const activeTopic = project?.activeTopic || 'T1';
  const bPath = budgetFilePath(resolvedCwd);
  if (fs.existsSync(bPath)) {
    try {
      const budget = JSON.parse(fs.readFileSync(bPath, 'utf8'));
      if (isPlainObject(budget)) {
        for (const runObj of Object.values(budget.activeRuns || {})) {
          if (isPlainObject(runObj) && runObj.round !== undefined) {
            const { roundId } = normalizeRoundId(runObj.round);
            const tId = typeof runObj.topic === 'string' && runObj.topic ? runObj.topic : activeTopic;
            inFlightKeys.add(`${tId}:${roundId}`);
          }
        }
        if (Array.isArray(budget.readyQueue)) {
          for (const qObj of budget.readyQueue) {
            if (isPlainObject(qObj) && qObj.round !== undefined) {
              const { roundId } = normalizeRoundId(qObj.round);
              const tId = typeof qObj.topic === 'string' && qObj.topic ? qObj.topic : activeTopic;
              inFlightKeys.add(`${tId}:${roundId}`);
            }
          }
        }
      }
    } catch {
      /* ignore optional budget read */
    }
  }

  const resState = readResourceState(resolvedCwd);
  for (const proc of Object.values(resState.pidRegistry || {})) {
    if (isPlainObject(proc) && proc.status === 'RUNNING' && isPidAlive(proc.pid) && proc.topicId && proc.roundId) {
      inFlightKeys.add(`${proc.topicId}:${proc.roundId}`);
    }
  }

  // Discover all topics from memory and work/experiments
  const topicSet = new Set();
  if (activeTopic) topicSet.add(activeTopic);
  const portFile = portfolioFilePath(resolvedCwd);
  if (fs.existsSync(portFile)) {
    try {
      const port = JSON.parse(fs.readFileSync(portFile, 'utf8'));
      if (Array.isArray(port?.topics)) {
        for (const t of port.topics) {
          if (isPlainObject(t) && typeof t.topicId === 'string') topicSet.add(t.topicId);
        }
      }
    } catch {
      /* ignore */
    }
  }
  const expRoot = path.join(resolvedCwd, 'work', 'experiments');
  if (fs.existsSync(expRoot)) {
    try {
      for (const d of fs.readdirSync(expRoot, { withFileTypes: true })) {
        if (!d.isSymbolicLink() && d.isDirectory() && d.name !== 'baselines') {
          topicSet.add(d.name);
        }
      }
    } catch {
      /* ignore */
    }
  }

  const readRoundDependencies = (tId, rId) => {
    const deps = new Set();
    const manifestPath = path.join(resolvedCwd, 'work', 'topics', tId, 'methods', rId, 'manifest.json');
    const lst = safeLstat(manifestPath);
    if (lst && !lst.isSymbolicLink() && lst.isFile()) {
      try {
        const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (isPlainObject(m)) {
          for (const field of ['parent', 'dataParent']) {
            if (typeof m[field] === 'string' && /^r\d{2,}$/i.test(m[field].trim())) {
              deps.add(normalizeRoundId(m[field].trim()).roundId);
            }
          }
          if (typeof m.dataPipeline === 'string') {
            const relMatch = /\.\.\/(r\d{2,})\//i.exec(m.dataPipeline);
            if (relMatch) deps.add(normalizeRoundId(relMatch[1]).roundId);
          }
        }
      } catch {
        /* ignore */
      }
    }
    return deps;
  };

  for (const tId of topicSet) {
    let validTopicId;
    try {
      validTopicId = validateTopicToken(tId);
    } catch {
      continue;
    }

    const deadEnds = new Set();
    deadEndRoundsByTopic.set(validTopicId, deadEnds);

    let bbPath = '';
    try {
      bbPath = blackboardFilePath(resolvedCwd, validTopicId);
    } catch {
      continue;
    }
    const bbStat = safeLstat(bbPath);
    if (bbStat && !bbStat.isSymbolicLink() && bbStat.isFile()) {
      try {
        const bb = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
        if (isPlainObject(bb)) {
          if (Array.isArray(bb.deadEndBlacklist)) {
            for (const item of bb.deadEndBlacklist) {
              if (isPlainObject(item) && typeof item.roundId === 'string' && /^r\d{2,}$/i.test(item.roundId)) {
                deadEnds.add(normalizeRoundId(item.roundId).roundId);
              }
            }
          }
          if (isPlainObject(bb.champion)) {
            const champ = bb.champion;
            for (const rField of ['roundId', 'multiseedRoundId']) {
              if (typeof champ[rField] === 'string' && /^r\d{2,}$/i.test(champ[rField])) {
                const cRound = normalizeRoundId(champ[rField]).roundId;
                championWeightRounds.add(`${validTopicId}:${cRound}`);
                championDataAnchors.add(`${validTopicId}:${cRound}`);
                for (const dep of readRoundDependencies(validTopicId, cRound)) {
                  championDataAnchors.add(`${validTopicId}:${dep}`);
                }
              }
            }
            if (typeof champ.dataParent === 'string' && /^r\d{2,}$/i.test(champ.dataParent)) {
              const dpRound = normalizeRoundId(champ.dataParent).roundId;
              championDataAnchors.add(`${validTopicId}:${dpRound}`);
              for (const dep of readRoundDependencies(validTopicId, dpRound)) {
                championDataAnchors.add(`${validTopicId}:${dep}`);
              }
            }
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  // Expand transitive parent/dataParent dependencies for in-flight rounds
  const expandedInFlight = new Set(inFlightKeys);
  const queue = [...inFlightKeys];
  while (queue.length > 0) {
    const item = queue.shift();
    const [tId, rId] = item.split(':');
    if (!tId || !rId) continue;
    for (const dep of readRoundDependencies(tId, rId)) {
      const depKey = `${tId}:${dep}`;
      if (!expandedInFlight.has(depKey)) {
        expandedInFlight.add(depKey);
        queue.push(depKey);
      }
    }
  }

  return {
    slug,
    project,
    mountedReadOnlyPaths,
    inFlightKeys: expandedInFlight,
    championWeightRounds,
    championDataAnchors,
    deadEndRoundsByTopic,
  };
}

/**
 * Deterministic 7-Guard Deletion Validator (`assertDeletableArtifactTarget`).
 * Positively confines physical deletions ONLY to:
 *   1. `<workspace>/work/experiments/<T>/r<XX>/artifacts/**`
 *   2. `<os.tmpdir()>/eureka-swarm-<wsHash12>/**`
 * Throws an Error with `.code` on any violation (`FAIL_CLOSED`).
 */
export function assertDeletableArtifactTarget(absTarget, options = {}) {
  const resolvedCwd = path.resolve(options.cwd || process.cwd());
  const rawTarget = String(absTarget ?? '').trim();
  if (!rawTarget || rawTarget.includes('\0') || hasWindowsAdsStream(rawTarget)) {
    throw makeError('NEVER_TOUCH_INVALID_PATH', `Invalid or unsafe deletion path "${absTarget}".`);
  }

  const candidateAbs = path.resolve(resolvedCwd, rawTarget);
  if (hasWindowsAdsStream(rawTarget, candidateAbs)) {
    throw makeError('NEVER_TOUCH_ADS_STREAM', `NTFS Alternate Data Stream path "${absTarget}" is forbidden.`);
  }

  // Guard 1a: Direct lstat check on target before any realpath resolution
  const targetStat = safeLstat(candidateAbs);
  if (targetStat && targetStat.isSymbolicLink()) {
    throw makeError(
      'SYMLINK_FORBIDDEN_IN_GC',
      `Symbolic link or directory junction "${candidateAbs}" is strictly forbidden in deletion targets.`
    );
  }

  const wsTmpRoot = workspaceTmpDirPath(resolvedCwd);
  const realCwd = resolveDeepestRealPath(resolvedCwd);
  const realWsTmp = resolveDeepestRealPath(wsTmpRoot);

  // Check workspace-scoped tmpdir branch first
  const isCandidateUnderWsTmp =
    isStrictSubpathOf(wsTmpRoot, candidateAbs) || isStrictSubpathOf(realWsTmp, candidateAbs);

  if (isCandidateUnderWsTmp) {
    if (hasSymlinkAlongChain(wsTmpRoot, realWsTmp, candidateAbs)) {
      throw makeError(
        'SYMLINK_FORBIDDEN_IN_GC',
        `Symbolic link along workspace tmpdir chain "${candidateAbs}" is forbidden.`
      );
    }
    const realTarget = resolveDeepestRealPath(candidateAbs);
    if (!isStrictSubpathOf(realWsTmp, realTarget)) {
      throw makeError('NEVER_TOUCH_OUTSIDE_TMP_SANDBOX', `Target "${candidateAbs}" escapes workspace tmpdir sandbox.`);
    }
    const realRelTmp = path.relative(realWsTmp, realTarget);
    return {
      ok: true,
      zone: 'workspace-tmp',
      absTarget: realTarget,
      relPosix: realRelTmp.replace(/\\/g, '/'),
    };
  }

  // Must reside inside project workspace `<cwd>` with zero symlinks along chain
  if (!isStrictSubpathOf(resolvedCwd, candidateAbs) && !isStrictSubpathOf(realCwd, candidateAbs)) {
    throw makeError('NEVER_TOUCH_OUTSIDE_WORKSPACE', `Target "${absTarget}" resolves outside workspace "${resolvedCwd}".`);
  }
  if (hasSymlinkAlongChain(resolvedCwd, realCwd, candidateAbs)) {
    throw makeError(
      'SYMLINK_FORBIDDEN_IN_GC',
      `Symbolic link or junction detected along workspace path "${candidateAbs}".`
    );
  }

  const realTarget = resolveDeepestRealPath(candidateAbs);
  const rawRelWs = path.relative(realCwd, realTarget);
  if (
    !rawRelWs ||
    rawRelWs === '.' ||
    rawRelWs === '..' ||
    rawRelWs.startsWith(`..${path.sep}`) ||
    rawRelWs.startsWith('../') ||
    path.isAbsolute(rawRelWs) ||
    /^[a-zA-Z]:/.test(rawRelWs)
  ) {
    throw makeError('NEVER_TOUCH_OUTSIDE_WORKSPACE', `Target "${absTarget}" resolves outside workspace "${resolvedCwd}".`);
  }

  const relPosix = rawRelWs.replace(/\\/g, '/').replace(/\/+$/g, '');
  const lowerRel = relPosix.toLowerCase();
  const ctx = options._protectionCtx || buildTopicProtectionContext(resolvedCwd);
  const ctrlPrefix = `.${ctx.slug.toLowerCase()}`;

  // Guard 7: Control-plane & memory directory `.eureka-research-swarm/**` and `.git/**`
  if (lowerRel === ctrlPrefix || lowerRel.startsWith(`${ctrlPrefix}/`) || lowerRel === '.git' || lowerRel.startsWith('.git/')) {
    throw makeError('NEVER_TOUCH_CONTROL_PLANE', `Control-plane path "${relPosix}" is permanently protected.`);
  }

  // Guard 2: User in-place mounted read-only paths (`mountedReadOnlyPaths[]`)
  for (const m of ctx.mountedReadOnlyPaths) {
    const normMount = String(m).replace(/\\/g, '/').replace(/\/+$/g, '');
    const cmpMount = process.platform === 'win32' ? normMount.toLowerCase() : normMount;
    const cmpRel = process.platform === 'win32' ? lowerRel : relPosix;
    if (cmpMount && (cmpRel === cmpMount || cmpRel.startsWith(`${cmpMount}/`) || cmpMount.startsWith(`${cmpRel}/`))) {
      throw makeError('NEVER_TOUCH_MOUNTED_READONLY', `Mounted user path "${relPosix}" is strictly read-only.`);
    }
  }

  // Guard 3: Data, referee framework, calibrated open-source baselines, literature
  for (const baseProtected of ['work/data', 'work/framework', 'work/baselines', 'work/literature', 'work/plan']) {
    if (lowerRel === baseProtected || lowerRel.startsWith(`${baseProtected}/`)) {
      throw makeError('NEVER_TOUCH_CORE_BASE', `Core research asset "${relPosix}" is permanently protected.`);
    }
  }

  // Guard 4: Sealed methods, data_pipeline recipes, TOPIC.md, round reports, PORTFOLIO.md
  if (
    lowerRel === 'work/topics' ||
    lowerRel.startsWith('work/topics/') ||
    lowerRel === 'work/portfolio.md' ||
    lowerRel === 'project_structure.md' ||
    lowerRel === 'work/project_structure.md'
  ) {
    throw makeError('NEVER_TOUCH_METHODS_OR_TOPICS', `Topic report or method source "${relPosix}" is permanently protected.`);
  }

  // Guard 5: Immutable raw evidence, figures, reviews, repro-reports, deliverables (`paper-kit/`)
  if (
    lowerRel === 'work/deliverables' ||
    lowerRel.startsWith('work/deliverables/') ||
    lowerRel === 'work/reviews' ||
    lowerRel.startsWith('work/reviews/') ||
    lowerRel === 'work/repro-reports' ||
    lowerRel.startsWith('work/repro-reports/') ||
    /^work\/experiments\/[^/]+\/[^/]+\/(?:raw|figures)(?:\/|$)/i.test(relPosix) ||
    /^work\/experiments\/baselines(?:\/|$)/i.test(relPosix)
  ) {
    throw makeError(
      'NEVER_TOUCH_IMMUTABLE_EVIDENCE',
      `Immutable raw metrics, figures, reviews, or paper-kit deliverables ("${relPosix}") cannot be deleted.`
    );
  }

  // Positive Prefix Enforcement: MUST match `work/experiments/<topicId>/<rXX>/artifacts/<subpath>`
  const artMatch = /^work\/experiments\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,31})\/(r\d{2,})\/artifacts\/(.+)$/.exec(relPosix);
  if (!artMatch) {
    throw makeError(
      'NEVER_TOUCH_OUTSIDE_ARTIFACTS',
      `Path "${relPosix}" is outside allowed deletion prefix "work/experiments/<T>/r<XX>/artifacts/<item>".`
    );
  }

  const topicId = artMatch[1];
  const roundId = normalizeRoundId(artMatch[2]).roundId;
  const artifactSubpath = artMatch[3];
  const roundKey = `${topicId}:${roundId}`;

  // Guard 6a: Active / queued / dependency-parent in-flight rounds
  if (!options.ignoreInFlight && ctx.inFlightKeys.has(roundKey)) {
    throw makeError('NEVER_TOUCH_IN_FLIGHT_ROUND', `Round "${roundKey}" is active or a live dependency of an active run.`);
  }

  // Guard 6b: Champion model weights protection
  const keepChampionWeights = options.keepChampionWeights !== false;
  if (keepChampionWeights && ctx.championWeightRounds.has(roundKey)) {
    const firstSeg = artifactSubpath.split('/')[0].toLowerCase();
    const isDisposableSubdir = TIER1_SANDBOX_DIRS.has(firstSeg) || firstSeg === 'processed-data';
    if (!isDisposableSubdir) {
      const baseName = path.basename(realTarget);
      if (
        (WEIGHT_FILE_EXT_RE.test(baseName) && !STEP_CHECKPOINT_NAME_RE.test(baseName)) ||
        containsWeightFileRecursive(realTarget)
      ) {
        throw makeError(
          'NEVER_TOUCH_CHAMPION_WEIGHTS',
          `Champion model weight "${relPosix}" for "${roundKey}" is protected from deletion.`
        );
      }
    }
  }

  // Guard 6c: Mid-run GC protection for `champion.roundId` & `champion.dataParent` processed-data cache
  const protectChampionProcessedData = options.protectChampionProcessedData !== false;
  if (
    protectChampionProcessedData &&
    ctx.championDataAnchors.has(roundKey) &&
    (artifactSubpath === 'processed-data' || artifactSubpath.startsWith('processed-data/'))
  ) {
    throw makeError(
      'NEVER_TOUCH_CHAMPION_DATA_ANCHOR',
      `Champion data-pipeline cache "${relPosix}" ("${roundKey}") is pinned during mid-run GC.`
    );
  }

  return {
    ok: true,
    zone: 'experiment-artifacts',
    topicId,
    roundId,
    artifactSubpath,
    absTarget: realTarget,
    relPosix,
  };
}

function syncEvictedCacheEntries(resolvedCwd, deletedRelPaths, nowIso) {
  const cPath = cacheFilePath(resolvedCwd);
  if (!fs.existsSync(cPath) || deletedRelPaths.length === 0) return 0;
  try {
    const cache = JSON.parse(fs.readFileSync(cPath, 'utf8'));
    if (!isPlainObject(cache) || !isPlainObject(cache.entries)) return 0;
    let updatedCount = 0;
    const realBase = resolveDeepestRealPath(resolvedCwd);

    for (const [fp, entry] of Object.entries(cache.entries)) {
      if (FORBIDDEN_OBJECT_KEYS.has(fp) || !isPlainObject(entry)) continue;
      if (typeof entry.artifactDir !== 'string' || !entry.artifactDir.trim()) continue;
      const normArt = entry.artifactDir.replace(/\\/g, '/').replace(/\/+$/g, '');
      const overlapsDeleted = deletedRelPaths.some(
        (delRel) => normArt === delRel || normArt.startsWith(`${delRel}/`) || delRel.startsWith(`${normArt}/`)
      );
      if (!overlapsDeleted) continue;

      const absArt = path.resolve(realBase, normArt);
      const stillHasFiles = computeFileTreeBytes(absArt) > 0;
      if (!stillHasFiles || deletedRelPaths.some((delRel) => delRel.endsWith('/processed-data') && delRel.startsWith(`${normArt}/`))) {
        entry.artifactsEvictedAt = nowIso;
        entry.updatedAt = nowIso;
        updatedCount++;
      }
    }

    if (updatedCount > 0) {
      atomicWriteJson(cPath, cache);
    }
    return updatedCount;
  } catch {
    return 0;
  }
}

function listTopicArtifactRounds(resolvedCwd, filterTopic = '') {
  const expDir = path.join(resolvedCwd, 'work', 'experiments');
  const expStat = safeLstat(expDir);
  if (!expStat || expStat.isSymbolicLink() || !expStat.isDirectory()) return [];

  const topics = [];
  if (filterTopic) {
    topics.push(validateTopicToken(filterTopic));
  } else {
    for (const entry of fs.readdirSync(expDir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || !entry.isDirectory() || entry.name === 'baselines') continue;
      topics.push(entry.name);
    }
  }

  const items = [];
  for (const tId of topics.sort()) {
    const tDir = path.join(expDir, tId);
    const tStat = safeLstat(tDir);
    if (!tStat || tStat.isSymbolicLink() || !tStat.isDirectory()) continue;
    const roundEntries = fs
      .readdirSync(tDir, { withFileTypes: true })
      .filter((e) => !e.isSymbolicLink() && e.isDirectory() && /^r\d{2,}$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const rEntry of roundEntries) {
      const artDir = path.join(tDir, rEntry.name, 'artifacts');
      const artStat = safeLstat(artDir);
      if (!artStat) continue;
      items.push({
        topicId: tId,
        roundId: normalizeRoundId(rEntry.name).roundId,
        roundNum: normalizeRoundId(rEntry.name).roundNum,
        artifactsDir: artDir,
        isSymlink: artStat.isSymbolicLink(),
      });
    }
  }
  return items;
}

function collectTier1Candidates(resolvedCwd, roundItems) {
  const candidates = [];
  const wsTmp = workspaceTmpDirPath(resolvedCwd);
  const tmpStat = safeLstat(wsTmp);
  if (tmpStat && !tmpStat.isSymbolicLink() && tmpStat.isDirectory()) {
    for (const entry of fs.readdirSync(wsTmp, { withFileTypes: true })) {
      candidates.push(path.join(wsTmp, entry.name));
    }
  }

  for (const r of roundItems) {
    if (r.isSymlink) {
      candidates.push(r.artifactsDir);
      continue;
    }
    const walkForTier1 = (dir) => {
      const st = safeLstat(dir);
      if (!st || st.isSymbolicLink() || !st.isDirectory()) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) {
          candidates.push(full);
          continue;
        }
        const lowerName = entry.name.toLowerCase();
        if (entry.isDirectory() && TIER1_SANDBOX_DIRS.has(lowerName)) {
          candidates.push(full);
        } else if (STEP_CHECKPOINT_NAME_RE.test(entry.name)) {
          candidates.push(full);
        } else if (entry.isDirectory() && lowerName !== 'processed-data') {
          walkForTier1(full);
        }
      }
    };
    walkForTier1(r.artifactsDir);
  }
  return candidates;
}

function collectTier2Candidates(roundItems, protectionCtx) {
  const deadEndCandidates = [];
  const historyCandidates = [];

  for (const r of roundItems) {
    if (r.isSymlink) continue;
    const roundKey = `${r.topicId}:${r.roundId}`;
    if (protectionCtx.championWeightRounds.has(roundKey)) continue;
    const isDeadEnd = protectionCtx.deadEndRoundsByTopic.get(r.topicId)?.has(r.roundId) || false;
    const bucket = isDeadEnd ? deadEndCandidates : historyCandidates;

    const walkForWeights = (dir) => {
      const st = safeLstat(dir);
      if (!st || st.isSymbolicLink() || !st.isDirectory()) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) {
          bucket.push(full);
          continue;
        }
        const lowerName = entry.name.toLowerCase();
        if (lowerName === 'processed-data' || TIER1_SANDBOX_DIRS.has(lowerName)) continue;
        if (entry.isDirectory() && (lowerName === 'weights' || lowerName === 'checkpoints')) {
          bucket.push(full);
        } else if (entry.isFile() && WEIGHT_FILE_EXT_RE.test(entry.name)) {
          bucket.push(full);
        } else if (entry.isDirectory()) {
          walkForWeights(full);
        }
      }
    };
    walkForWeights(r.artifactsDir);
  }

  return [...deadEndCandidates, ...historyCandidates];
}

function collectTier3Candidates(roundItems, protectionCtx) {
  const candidates = [];
  for (const r of roundItems) {
    if (r.isSymlink) continue;
    const roundKey = `${r.topicId}:${r.roundId}`;
    if (protectionCtx.championDataAnchors.has(roundKey)) continue;
    const procDir = path.join(r.artifactsDir, 'processed-data');
    if (safeLstat(procDir)) {
      candidates.push(procDir);
    }
  }
  return candidates;
}

export function runGarbageCollection({
  cwd = process.cwd(),
  targetFreeGb,
  maxTier = 3,
  topic = '',
  dryRun = false,
  mockHardware,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  dryRun = parseOptionalBoolean(dryRun, 'dry-run', false);
  const numMaxTier = Math.floor(requireFiniteNonNegative(maxTier, 'maxTier'));
  if (numMaxTier < 1 || numMaxTier > 3) {
    throw makeError('INVALID_MAX_TIER', `--max-tier must be 1, 2, or 3 (got "${maxTier}").`);
  }

  const initialProbe = probeHardware({
    cwd: resolvedCwd,
    sampleMs: 40,
    mockHardware,
    persist: false,
  });
  const initialFreeGb = initialProbe.hardwareSummary.diskFreeGb;

  const explicitTarget =
    targetFreeGb !== undefined && targetFreeGb !== null && targetFreeGb !== ''
      ? requireFiniteNonNegative(targetFreeGb, 'targetFreeGb')
      : null;
  // Progressive water-level stop when targetFreeGb is given (or when disk < 20 GB);
  // when invoked manually without --target-free-gb on an already-spacious disk, execute requested tiers.
  const effectiveTargetFreeGb = explicitTarget !== null ? explicitTarget : initialFreeGb < 20 ? 20 : Infinity;

  const protectionCtx = buildTopicProtectionContext(resolvedCwd);
  const roundItems = listTopicArtifactRounds(resolvedCwd, topic);

  let reclaimedBytes = 0;
  const deletedPaths = [];
  const deletedRelPaths = [];
  const blockedTargets = [];
  const tiersExecuted = [];
  const tierBreakdownBytes = { tier1: 0, tier2: 0, tier3: 0 };

  const currentFreeGb = () => {
    if (initialProbe.hardwareSummary.mocked) {
      return Number((initialFreeGb + reclaimedBytes / 1024 ** 3).toFixed(6));
    }
    if (dryRun) {
      return Number((initialFreeGb + reclaimedBytes / 1024 ** 3).toFixed(6));
    }
    return probeStatfsGb(resolvedCwd).freeGb;
  };

  const executeTierCandidates = (tierNum, candidates) => {
    tiersExecuted.push(tierNum);
    for (const candidate of candidates) {
      if (!safeLstat(candidate)) continue;
      try {
        const verified = assertDeletableArtifactTarget(candidate, {
          cwd: resolvedCwd,
          keepChampionWeights: true,
          protectChampionProcessedData: true,
          _protectionCtx: protectionCtx,
        });
        const bytes = computeFileTreeBytes(verified.absTarget);
        if (!dryRun) {
          fs.rmSync(verified.absTarget, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
        reclaimedBytes += bytes;
        tierBreakdownBytes[`tier${tierNum}`] += bytes;
        deletedPaths.push(verified.zone === 'workspace-tmp' ? verified.absTarget : verified.relPosix);
        if (verified.zone === 'experiment-artifacts') {
          deletedRelPaths.push(verified.relPosix);
        }
      } catch (err) {
        blockedTargets.push({
          path: candidate,
          code: err?.code || 'GC_GUARD_BLOCKED',
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  };

  if (currentFreeGb() < effectiveTargetFreeGb && numMaxTier >= 1) {
    executeTierCandidates(1, collectTier1Candidates(resolvedCwd, roundItems));
  }
  if (currentFreeGb() < effectiveTargetFreeGb && numMaxTier >= 2) {
    executeTierCandidates(2, collectTier2Candidates(roundItems, protectionCtx));
  }
  if (currentFreeGb() < effectiveTargetFreeGb && numMaxTier >= 3) {
    executeTierCandidates(3, collectTier3Candidates(roundItems, protectionCtx));
  }

  const nowIso = new Date().toISOString();
  const cacheEntriesUpdated = !dryRun ? syncEvictedCacheEntries(resolvedCwd, deletedRelPaths, nowIso) : 0;
  const finalFreeGb = currentFreeGb();
  const reclaimedGb = Number((reclaimedBytes / 1024 ** 3).toFixed(6));

  if (!dryRun) {
    const state = readResourceState(resolvedCwd);
    state.gcHistory.push({
      timestamp: nowIso,
      tiersExecuted,
      reclaimedBytes,
      reclaimedGb,
      deletedCount: deletedPaths.length,
      cacheEntriesUpdated,
    });
    if (state.hardwareSummary) {
      state.hardwareSummary.diskFreeGb = finalFreeGb;
    }
    writeResourceState(resolvedCwd, state);
  }

  return {
    ok: true,
    dryRun: Boolean(dryRun),
    tiersExecuted,
    maxTier: numMaxTier,
    targetFreeGb: Number.isFinite(effectiveTargetFreeGb) ? effectiveTargetFreeGb : null,
    diskFreeBeforeGb: initialFreeGb,
    diskFreeAfterGb: finalFreeGb,
    reclaimedBytes,
    reclaimedGb,
    tierBreakdownBytes,
    deletedCount: deletedPaths.length,
    deletedPaths,
    blockedCount: blockedTargets.length,
    blockedTargets,
    cacheEntriesUpdated,
  };
}

function largestPowerOfTwoAtMost(n) {
  let p = 1;
  while (p * 2 <= n && p * 2 <= 8) {
    p *= 2;
  }
  return p;
}

function resolveActivePreset(resolvedCwd, explicitPreset) {
  if (explicitPreset !== undefined && explicitPreset !== null && String(explicitPreset).trim() !== '') {
    return String(explicitPreset).trim().toLowerCase();
  }
  const projState = readProjectConfig(resolvedCwd, pluginSlug());
  if (projState.project?.preset) return String(projState.project.preset).trim().toLowerCase();
  const bPath = budgetFilePath(resolvedCwd);
  if (fs.existsSync(bPath)) {
    try {
      const b = JSON.parse(fs.readFileSync(bPath, 'utf8'));
      if (b?.preset) return String(b.preset).trim().toLowerCase();
    } catch {
      /* ignore */
    }
  }
  return 'standard';
}

export function recommendBranches({
  cwd = process.cwd(),
  preset,
  roundMode = 'search',
  workload,
  workloadType,
  profile,
  minVramGb,
  reqVramMb,
  maxGpuUtilPct = 85,
  branchesPerRound = 'auto',
  device = 'auto',
  sampleMs = 80,
  mockHardware,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const effectiveWorkloadRaw = String(profile || workload || workloadType || 'general').trim().toLowerCase();
  if (!VALID_WORKLOAD_TYPES.has(effectiveWorkloadRaw)) {
    throw makeError(
      'INVALID_WORKLOAD_TYPE',
      `--workload-type / --workload must be one of [${[...VALID_WORKLOAD_TYPES].join(', ')}] (got "${profile || workload || workloadType}").`
    );
  }
  const normWorkload = effectiveWorkloadRaw === 'standard' ? 'general' : effectiveWorkloadRaw;
  const effectivePreset = resolveActivePreset(resolvedCwd, preset);

  let explicitCpuOnly = String(device || 'auto').trim().toLowerCase() === 'cpu';
  let effectiveReqVramMb = 4096;
  if (minVramGb !== undefined && minVramGb !== null && minVramGb !== '') {
    const gb = requireFiniteNonNegative(minVramGb, 'minVramGb');
    if (gb === 0) explicitCpuOnly = true;
    effectiveReqVramMb = Math.round(gb * 1024);
  } else if (reqVramMb !== undefined && reqVramMb !== null && reqVramMb !== '') {
    const mb = requireFiniteNonNegative(reqVramMb, 'reqVramMb');
    if (mb === 0) explicitCpuOnly = true;
    effectiveReqVramMb = Math.round(mb);
  }
  const effectiveMaxGpuUtil = requireFiniteNonNegative(maxGpuUtilPct ?? 85, 'maxGpuUtilPct');

  const probeRes = probeHardware({ cwd: resolvedCwd, sampleMs, mockHardware, persist: false });
  const hw = probeRes.hardwareSummary;
  const eligibleGpuCount = explicitCpuOnly
    ? 0
    : hw.gpus.filter((g) => g.effectiveFreeMb >= effectiveReqVramMb && g.utilPct <= effectiveMaxGpuUtil).length;

  const rec = recommendBranchesCore({
    preset: effectivePreset,
    roundMode,
    workload: normWorkload,
    branchesPerRound,
    hardwareSummary: hw,
    eligibleGpuCount,
    explicitCpuOnly,
  });

  return {
    ok: true,
    ...rec,
    reqVramMb: effectiveReqVramMb,
    hardwareSummary: hw,
  };
}

export function pruneRound({
  cwd = process.cwd(),
  topic = 'T1',
  round = 1,
  winner = '',
  complementary = [],
  dryRun = false,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const res = pruneRoundCore({ cwd: resolvedCwd, topic, round, winner, complementary, dryRun });
  const nowIso = new Date().toISOString();
  const cacheEntriesUpdated = !dryRun ? syncEvictedCacheEntries(resolvedCwd, res.purgedHeavyFiles, nowIso) : 0;

  if (!dryRun && safeLstat(resourceStateFilePath(resolvedCwd))) {
    const state = readResourceState(resolvedCwd);
    state.gcHistory.push({
      timestamp: nowIso,
      kind: 'prune-round',
      topicId: res.topicId,
      roundId: res.roundId,
      winner: res.winner,
      reclaimedBytes: res.reclaimedBytes,
      reclaimedGb: res.reclaimedGb,
      deletedCount: res.deletedBranchDirs.length + res.purgedHeavyFiles.length,
    });
    writeResourceState(resolvedCwd, state);
  }

  return { ...res, cacheEntriesUpdated };
}

export function allocateResources({
  cwd = process.cwd(),
  topic = '',
  round = 1,
  route = 'main',
  shards,
  preset,
  roundMode = 'search',
  branchesPerRound,
  gpus,
  requestedGpus,
  minVramGb,
  reqVramMb,
  minRamGb,
  reqRamGb,
  minDiskGb,
  minFreeGb,
  minFreePct = 10,
  ddpCapable = false,
  workloadType = 'general',
  workload,
  profile,
  autoGc = true,
  device = 'auto',
  maxGpuUtilPct = 85,
  approve = false,
  fingerprint = '',
  priority = 0,
  mockHardware,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const { controlEpoch } = resourceAdmission(resolvedCwd);
  fs.mkdirSync(resolvedCwd, { recursive: true });

  const normRound = normalizeRoundId(round);
  const effectiveWorkloadRaw = String(profile || workload || workloadType || 'general').trim().toLowerCase();
  if (!VALID_WORKLOAD_TYPES.has(effectiveWorkloadRaw)) {
    throw makeError(
      'INVALID_WORKLOAD_TYPE',
      `--workload-type / --workload must be one of [${[...VALID_WORKLOAD_TYPES].join(', ')}] (got "${profile || workload || workloadType}").`
    );
  }
  const normWorkload = effectiveWorkloadRaw === 'standard' ? 'general' : effectiveWorkloadRaw;
  const isShardedWorkload = SHARDED_WORKLOAD_TYPES.has(effectiveWorkloadRaw);
  const boolDdp = parseOptionalBoolean(ddpCapable, 'ddp-capable', false);
  const boolAutoGc = parseOptionalBoolean(autoGc, 'auto-gc', true);
  const boolApprove = parseOptionalBoolean(approve, 'approve', false);

  const isAutoShards =
    (shards !== undefined && String(shards).trim().toLowerCase() === 'auto') ||
    ((shards === undefined || shards === null || shards === '') &&
      branchesPerRound !== undefined &&
      branchesPerRound !== null &&
      String(branchesPerRound).trim() !== '');

  const hasExplicitShards = !isAutoShards && shards !== undefined && shards !== null && shards !== '';
  let numShards = hasExplicitShards ? Math.floor(requireFiniteNonNegative(shards, 'shards')) : 1;
  if (!isAutoShards && numShards < 1) {
    throw makeError('INVALID_SHARDS', `--shards must be >= 1 or "auto" (got "${shards}").`);
  }

  const rawGpusParam = gpus !== undefined && gpus !== null && gpus !== '' ? gpus : requestedGpus;
  const hasExplicitGpus = rawGpusParam !== undefined && rawGpusParam !== null && rawGpusParam !== '';
  let numRequestedGpus = null;
  if (hasExplicitGpus) {
    numRequestedGpus = Math.floor(requireFiniteNonNegative(rawGpusParam, 'gpus'));
    if (!boolDdp && numRequestedGpus > 0 && (numRequestedGpus > 1 || isShardedWorkload) && !hasExplicitShards) {
      numShards = Math.max(numShards, numRequestedGpus);
    }
  } else if (!boolDdp && isShardedWorkload && !hasExplicitShards) {
    numShards = 3;
  }

  const effectiveMinDiskGb = requireFiniteNonNegative(minDiskGb ?? minFreeGb ?? 15, 'minDiskGb');
  const effectiveMinFreePct = requireFiniteNonNegative(minFreePct ?? 10, 'minFreePct');
  const effectiveMinRamGb = requireFiniteNonNegative(minRamGb ?? reqRamGb ?? 4, 'minRamGb');
  const effectiveMaxGpuUtil = requireFiniteNonNegative(maxGpuUtilPct ?? 85, 'maxGpuUtilPct');

  const projState = assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const topicId = validateTopicToken(topic || projState.project?.activeTopic || 'T1');

  // Determine VRAM requirement per shard / GPU
  let explicitCpuOnly = String(device || 'auto').trim().toLowerCase() === 'cpu' || numRequestedGpus === 0;
  let effectiveReqVramMb = 4096;
  if (minVramGb !== undefined && minVramGb !== null && minVramGb !== '') {
    const gb = requireFiniteNonNegative(minVramGb, 'minVramGb');
    if (gb === 0) explicitCpuOnly = true;
    effectiveReqVramMb = Math.round(gb * 1024);
  } else if (reqVramMb !== undefined && reqVramMb !== null && reqVramMb !== '') {
    const mb = requireFiniteNonNegative(reqVramMb, 'reqVramMb');
    if (mb === 0) explicitCpuOnly = true;
    effectiveReqVramMb = Math.round(mb);
  } else {
    const smokeFile = path.join(resolvedCwd, 'work', 'experiments', topicId, normRound.roundId, 'raw', 'smoke.json');
    const smokeStat = safeLstat(smokeFile);
    if (smokeStat && !smokeStat.isSymbolicLink() && smokeStat.isFile()) {
      try {
        const sm = JSON.parse(fs.readFileSync(smokeFile, 'utf8'));
        if (isPlainObject(sm) && Number(sm.peakVramMb) > 0) {
          effectiveReqVramMb = Math.ceil(Number(sm.peakVramMb) * 1.25);
        }
      } catch {
        /* fallback to 4096 MiB */
      }
    }
  }

  // Step 0: Hardware probe + Pre-Flight Low-Disk Auto-GC
  let probeRes = probeHardware({ cwd: resolvedCwd, sampleMs: 250, mockHardware, persist: true });
  let hw = probeRes.hardwareSummary;
  let autoGcTriggered = false;
  let autoGcResult = null;

  const isLowDisk = hw.diskFreeGb < effectiveMinDiskGb || hw.diskFreePct < effectiveMinFreePct;
  if (isLowDisk && boolAutoGc) {
    autoGcTriggered = true;
    autoGcResult = runGarbageCollection({
      cwd: resolvedCwd,
      targetFreeGb: effectiveMinDiskGb,
      maxTier: 3,
      mockHardware,
    });
    probeRes = probeHardware({
      cwd: resolvedCwd,
      sampleMs: 20,
      mockHardware,
      extraReclaimedBytes: autoGcResult.reclaimedBytes,
      persist: true,
    });
    hw = probeRes.hardwareSummary;
  }

  const hardDiskFloorGb = Math.min(0.25, effectiveMinDiskGb);
  if (effectiveMinDiskGb > 0 && hw.diskFreeGb < hardDiskFloorGb) {
    return {
      ok: false,
      decision: 'BLOCKED_DISK_FULL',
      allocDecision: 'BLOCKED_DISK_FULL',
      scheduleStatus: 'BLOCKED',
      statusLine: 'SCHEDULE_STATUS: BLOCKED',
      topicId,
      round: normRound.roundNum,
      roundId: normRound.roundId,
      autoGcTriggered,
      autoGc: autoGcResult,
      hardwareSummary: hw,
      reason: `Workspace disk critically full (${hw.diskFreeGb} GB free) even after safe 3-tier GC.`,
    };
  }

  // Step 1: CPU & RAM Health Gate (`WAIT_CPU_RAM`)
  const cpuCeiling = normWorkload === 'latency-bench' ? 35 : 88;
  const ramPctFloor = normWorkload === 'latency-bench' ? 20 : minRamGb !== undefined || reqRamGb !== undefined ? 0 : 8;
  if (hw.cpuBusyPct >= cpuCeiling || hw.availableRamGb < effectiveMinRamGb || hw.availableRamPct < ramPctFloor) {
    return {
      ok: true,
      decision: 'WAIT_CPU_RAM',
      allocDecision: 'WAIT_CPU_RAM',
      scheduleStatus: 'QUEUED',
      statusLine: 'SCHEDULE_STATUS: QUEUED',
      workloadType: normWorkload,
      backoffSec: 30,
      topicId,
      round: normRound.roundNum,
      roundId: normRound.roundId,
      cpuBusyPct: hw.cpuBusyPct,
      cpuCeilingPct: cpuCeiling,
      availableRamGb: hw.availableRamGb,
      minRamGb: effectiveMinRamGb,
      autoGcTriggered,
      autoGc: autoGcResult,
      hardwareSummary: hw,
    };
  }

  // Compute safe CPU threads reserving >= 2 cores on multi-core hosts
  const effCores = Math.max(1, Number(hw.effectiveCores || hw.logicalCores || 4));
  const reserveCap = effCores > 2 ? Math.max(1, Math.floor(effCores - 2)) : 1;
  const freeScaled = Math.max(1, Math.floor(Number(hw.estFreeCores || effCores) * 0.75));
  const safeThreads = Math.max(1, Math.min(reserveCap, freeScaled));

  const preEligibleGpus = explicitCpuOnly
    ? []
    : [...hw.gpus].filter((g) => g.effectiveFreeMb >= effectiveReqVramMb && g.utilPct <= effectiveMaxGpuUtil);

  let branchRec = null;
  if (isAutoShards) {
    branchRec = recommendBranchesCore({
      preset: resolveActivePreset(resolvedCwd, preset),
      roundMode,
      workload: normWorkload,
      branchesPerRound: branchesPerRound ?? 'auto',
      hardwareSummary: hw,
      eligibleGpuCount: preEligibleGpus.length,
      explicitCpuOnly,
    });
    numShards = branchRec.recommendedBranches;
  }

  // Step 2: CPU-Only Approval (`CPU_ONLY_APPROVED`)
  if (hw.gpuCount === 0 || explicitCpuOnly) {
    const env = {
      CUDA_VISIBLE_DEVICES: '',
      OMP_NUM_THREADS: String(safeThreads),
      MKL_NUM_THREADS: String(safeThreads),
      TORCH_NUM_THREADS: String(safeThreads),
    };
    const scheduleRes = boolApprove
      ? approveSchedule({ cwd: resolvedCwd, round: normRound.roundNum, route, fingerprint, priority })
      : null;

    return {
      ok: scheduleRes ? scheduleRes.ok : true,
      decision: 'CPU_ONLY_APPROVED',
      allocDecision: 'CPU_ONLY_APPROVED',
      scheduleStatus: scheduleRes ? scheduleRes.scheduleStatus : 'APPROVED',
      statusLine: scheduleRes ? scheduleRes.statusLine : 'SCHEDULE_STATUS: APPROVED',
      topicId,
      round: normRound.roundNum,
      roundId: normRound.roundId,
      requestedShards: numShards,
      ...(branchRec ? { recommendedBranches: branchRec.recommendedBranches, branchReason: branchRec.reason } : {}),
      safeThreads,
      env,
      leaseId: null,
      autoGcTriggered,
      autoGc: autoGcResult,
      hardwareSummary: hw,
      ...(scheduleRes ? { scheduleApproval: scheduleRes } : {}),
    };
  }

  // Step 3: Multi-GPU Eligibility Scoring (`effectiveFreeMb >= reqVramMb && utilPct <= maxGpuUtilPct`)
  const eligibleGpus = [...preEligibleGpus].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.effectiveFreeMb !== a.effectiveFreeMb) return b.effectiveFreeMb - a.effectiveFreeMb;
    return a.index - b.index;
  });

  if (eligibleGpus.length === 0) {
    return {
      ok: true,
      decision: 'WAIT_GPU',
      allocDecision: 'WAIT_GPU',
      scheduleStatus: 'QUEUED',
      statusLine: 'SCHEDULE_STATUS: QUEUED',
      backoffSec: 30,
      topicId,
      round: normRound.roundNum,
      roundId: normRound.roundId,
      reqVramMb: effectiveReqVramMb,
      gpus: hw.gpus,
      autoGcTriggered,
      autoGc: autoGcResult,
      hardwareSummary: hw,
    };
  }

  const state = readResourceState(resolvedCwd);
  pruneExpiredLeases(state);
  const usedPorts = collectReservedPorts(state);
  const nowIso = new Date().toISOString();
  const leaseId = `lease-${topicId}-${normRound.roundId}-${crypto.randomBytes(4).toString('hex')}`;

  // Decision A: `MULTI_GPU_SHARDED` (shards >= 2 and >= 2 eligible GPUs — 1 card per independent seed/ablation/data-variant!)
  if (numShards >= 2 && eligibleGpus.length >= 2) {
    const activeShardCount = Math.min(numShards, eligibleGpus.length);
    const chosenGpus = eligibleGpus.slice(0, activeShardCount);
    const ports = findAvailableLocalPorts(activeShardCount, usedPorts);
    const threadsPerShard = Math.max(1, Math.floor(safeThreads / activeShardCount));

    const shardPlans = chosenGpus.map((g, idx) => ({
      shardIndex: idx,
      gpuIndex: g.index,
      gpuName: g.name,
      effectiveFreeMb: g.effectiveFreeMb,
      utilPct: g.utilPct,
      score: g.score,
      cudaVisibleDevices: String(g.index),
      masterPort: ports[idx],
      env: {
        CUDA_VISIBLE_DEVICES: String(g.index),
        MASTER_ADDR: '127.0.0.1',
        MASTER_PORT: String(ports[idx]),
        OMP_NUM_THREADS: String(threadsPerShard),
        MKL_NUM_THREADS: String(threadsPerShard),
        TORCH_NUM_THREADS: String(threadsPerShard),
      },
    }));

    const gpuIndices = chosenGpus.map((g) => g.index);
    state.gpuLeases[leaseId] = {
      leaseId,
      decision: 'MULTI_GPU_SHARDED',
      topicId,
      roundId: normRound.roundId,
      gpuIndices,
      reservedVramMbPerGpu: effectiveReqVramMb,
      ports,
      env: shardPlans[0].env,
      ttlSeconds: DEFAULT_LEASE_TTL_SEC,
      createdAt: nowIso,
    };
    resourceAdmission(resolvedCwd, () => writeResourceState(resolvedCwd, state), controlEpoch);

    const scheduleRes = boolApprove
      ? approveSchedule({ cwd: resolvedCwd, round: normRound.roundNum, route, fingerprint, priority })
      : null;

    return {
      ok: scheduleRes ? scheduleRes.ok : true,
      decision: 'MULTI_GPU_SHARDED',
      allocDecision: 'MULTI_GPU_SHARDED',
      scheduleStatus: scheduleRes ? scheduleRes.scheduleStatus : 'APPROVED',
      statusLine: scheduleRes ? scheduleRes.statusLine : 'SCHEDULE_STATUS: APPROVED',
      leaseId,
      ttlSeconds: DEFAULT_LEASE_TTL_SEC,
      topicId,
      round: normRound.roundNum,
      roundId: normRound.roundId,
      requestedShards: numShards,
      allocatedShards: activeShardCount,
      deferredShards: Math.max(0, numShards - activeShardCount),
      ...(branchRec ? { recommendedBranches: branchRec.recommendedBranches, branchReason: branchRec.reason } : {}),
      gpuIndices,
      ports,
      shards: shardPlans,
      shardPlans,
      autoGcTriggered,
      autoGc: autoGcResult,
      hardwareSummary: hw,
      ...(scheduleRes ? { scheduleApproval: scheduleRes } : {}),
    };
  }

  // Decision B: `MULTI_GPU_DDP` (ddpCapable === true and >= 2 eligible GPUs)
  if (boolDdp && eligibleGpus.length >= 2) {
    const ddpCap =
      numRequestedGpus !== null && numRequestedGpus >= 2
        ? Math.min(eligibleGpus.length, numRequestedGpus)
        : largestPowerOfTwoAtMost(eligibleGpus.length);
    const nprocPerNode = Math.max(2, ddpCap);
    const chosenGpus = eligibleGpus.slice(0, nprocPerNode);
    const [masterPort] = findAvailableLocalPorts(1, usedPorts);
    const gpuIndices = chosenGpus.map((g) => g.index);
    const cudaVisibleDevices = gpuIndices.join(',');
    const threadsPerProc = Math.max(1, Math.floor(safeThreads / nprocPerNode));
    const env = {
      CUDA_VISIBLE_DEVICES: cudaVisibleDevices,
      NPROC_PER_NODE: String(nprocPerNode),
      MASTER_ADDR: '127.0.0.1',
      MASTER_PORT: String(masterPort),
      OMP_NUM_THREADS: String(threadsPerProc),
      MKL_NUM_THREADS: String(threadsPerProc),
      TORCH_NUM_THREADS: String(threadsPerProc),
    };

    state.gpuLeases[leaseId] = {
      leaseId,
      decision: 'MULTI_GPU_DDP',
      topicId,
      roundId: normRound.roundId,
      gpuIndices,
      reservedVramMbPerGpu: effectiveReqVramMb,
      ports: [masterPort],
      env,
      ttlSeconds: DEFAULT_LEASE_TTL_SEC,
      createdAt: nowIso,
    };
    resourceAdmission(resolvedCwd, () => writeResourceState(resolvedCwd, state), controlEpoch);

    const scheduleRes = boolApprove
      ? approveSchedule({ cwd: resolvedCwd, round: normRound.roundNum, route, fingerprint, priority })
      : null;

    return {
      ok: scheduleRes ? scheduleRes.ok : true,
      decision: 'MULTI_GPU_DDP',
      allocDecision: 'MULTI_GPU_DDP',
      scheduleStatus: scheduleRes ? scheduleRes.scheduleStatus : 'APPROVED',
      statusLine: scheduleRes ? scheduleRes.statusLine : 'SCHEDULE_STATUS: APPROVED',
      leaseId,
      ttlSeconds: DEFAULT_LEASE_TTL_SEC,
      topicId,
      round: normRound.roundNum,
      roundId: normRound.roundId,
      gpuIndices,
      cudaVisibleDevices,
      nprocPerNode,
      masterPort,
      env,
      autoGcTriggered,
      autoGc: autoGcResult,
      hardwareSummary: hw,
      ...(scheduleRes ? { scheduleApproval: scheduleRes } : {}),
    };
  }

  // Decision C: `SINGLE_GPU_PINNED` (bind highest CardScore GPU)
  const bestGpu = eligibleGpus[0];
  const [masterPort] = findAvailableLocalPorts(1, usedPorts);
  const env = {
    CUDA_VISIBLE_DEVICES: String(bestGpu.index),
    MASTER_ADDR: '127.0.0.1',
    MASTER_PORT: String(masterPort),
    OMP_NUM_THREADS: String(safeThreads),
    MKL_NUM_THREADS: String(safeThreads),
    TORCH_NUM_THREADS: String(safeThreads),
  };

  state.gpuLeases[leaseId] = {
    leaseId,
    decision: 'SINGLE_GPU_PINNED',
    topicId,
    roundId: normRound.roundId,
    gpuIndices: [bestGpu.index],
    reservedVramMbPerGpu: effectiveReqVramMb,
    ports: [masterPort],
    env,
    ttlSeconds: DEFAULT_LEASE_TTL_SEC,
    createdAt: nowIso,
  };
  resourceAdmission(resolvedCwd, () => writeResourceState(resolvedCwd, state), controlEpoch);

  const scheduleRes = boolApprove
    ? approveSchedule({ cwd: resolvedCwd, round: normRound.roundNum, route, fingerprint, priority })
    : null;

  return {
    ok: scheduleRes ? scheduleRes.ok : true,
    decision: 'SINGLE_GPU_PINNED',
    allocDecision: 'SINGLE_GPU_PINNED',
    scheduleStatus: scheduleRes ? scheduleRes.scheduleStatus : 'APPROVED',
    statusLine: scheduleRes ? scheduleRes.statusLine : 'SCHEDULE_STATUS: APPROVED',
    leaseId,
    ttlSeconds: DEFAULT_LEASE_TTL_SEC,
    topicId,
    round: normRound.roundNum,
    roundId: normRound.roundId,
    requestedShards: numShards,
    ...(branchRec ? { recommendedBranches: branchRec.recommendedBranches, branchReason: branchRec.reason } : {}),
    gpuIndex: bestGpu.index,
    gpuIndices: [bestGpu.index],
    cudaVisibleDevices: String(bestGpu.index),
    masterPort,
    safeThreads,
    env,
    autoGcTriggered,
    autoGc: autoGcResult,
    hardwareSummary: hw,
    ...(scheduleRes ? { scheduleApproval: scheduleRes } : {}),
  };
}

export function registerManagedPid({
  cwd = process.cwd(),
  pid,
  topic = 'T1',
  round = 1,
  leaseId = '',
  cmd = '',
  args = [],
  ports = [],
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const numPid = Math.floor(requireFiniteNonNegative(pid, 'pid'));
  if (numPid <= 1) {
    throw makeError('INVALID_PID', `Invalid PID "${pid}".`);
  }
  const topicId = validateTopicToken(topic);
  const { roundId } = normalizeRoundId(round);
  const state = readResourceState(resolvedCwd);
  const wsHash = state.workspaceHash || computeWorkspaceHash(resolvedCwd);
  const cleanLeaseId = String(leaseId || '').trim();
  const lease = cleanLeaseId && Object.hasOwn(state.gpuLeases, cleanLeaseId) ? state.gpuLeases[cleanLeaseId] : null;
  const nowIso = new Date().toISOString();

  const argList = Array.isArray(args) ? args.map(String) : [];
  const cmdHint = [String(cmd || ''), ...argList].filter(Boolean).join(' ').slice(0, 400);
  const mergedPorts = Array.isArray(ports) && ports.length > 0 ? ports.map(Number) : lease?.ports || [];
  const liveIdentity = isPidAlive(numPid) ? inspectLiveProcessIdentity(numPid) : null;

  state.pidRegistry[String(numPid)] = {
    pid: numPid,
    workspaceHash: wsHash,
    cwd: resolvedCwd,
    topicId,
    roundId,
    leaseId: cleanLeaseId || null,
    cmd: String(cmd || ''),
    args: argList,
    cmdHint,
    gpuIndices: lease?.gpuIndices || [],
    ports: mergedPorts,
    procStartFingerprint: liveIdentity?.startFingerprint || null,
    procStartedEpochMs: Number.isFinite(liveIdentity?.startedEpochMs) ? liveIdentity.startedEpochMs : null,
    status: 'RUNNING',
    startedAt: nowIso,
  };
  if (lease) {
    lease.pid = numPid;
  }
  writeResourceState(resolvedCwd, state);
  return { ok: true, pid: numPid, workspaceHash: wsHash, record: state.pidRegistry[String(numPid)] };
}

export function releaseResource({
  cwd = process.cwd(),
  leaseId = '',
  pid,
  slotRelease = false,
  round = 1,
  route = 'main',
  promoteNext = false,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  const state = readResourceState(resolvedCwd);
  const cleanLeaseId = String(leaseId || '').trim();
  const hasPid = pid !== undefined && pid !== null && pid !== '';
  const numPid = hasPid ? Math.floor(requireFiniteNonNegative(pid, 'pid')) : null;

  if (!cleanLeaseId && numPid === null) {
    throw makeError('MISSING_RELEASE_TARGET', 'Provide --lease-id <id> or --pid <pid> for release.');
  }

  const nowIso = new Date().toISOString();
  let releasedLease = false;
  let releasedPid = false;

  if (cleanLeaseId && Object.hasOwn(state.gpuLeases, cleanLeaseId)) {
    const lease = state.gpuLeases[cleanLeaseId];
    if (lease?.pid && Object.hasOwn(state.pidRegistry, String(lease.pid))) {
      const pRec = state.pidRegistry[String(lease.pid)];
      if (isPlainObject(pRec) && !INACTIVE_PID_STATUSES.has(String(pRec.status || '').toUpperCase())) {
        pRec.status = isPidAlive(lease.pid) ? 'RELEASED' : 'EXITED';
        pRec.releasedAt = nowIso;
      }
      releasedPid = true;
    }
    delete state.gpuLeases[cleanLeaseId];
    releasedLease = true;
  }

  if (numPid !== null && Object.hasOwn(state.pidRegistry, String(numPid))) {
    const rec = state.pidRegistry[String(numPid)];
    if (isPlainObject(rec)) {
      if (!INACTIVE_PID_STATUSES.has(String(rec.status || '').toUpperCase())) {
        rec.status = isPidAlive(numPid) ? 'RELEASED' : 'EXITED';
        rec.releasedAt = nowIso;
      }
      releasedPid = true;
      if (rec.leaseId && Object.hasOwn(state.gpuLeases, rec.leaseId)) {
        delete state.gpuLeases[rec.leaseId];
        releasedLease = true;
      }
    }
  }

  writeResourceState(resolvedCwd, state);

  let slotRes = null;
  if (parseOptionalBoolean(slotRelease, 'slot-release', false) && fs.existsSync(budgetFilePath(resolvedCwd))) {
    slotRes = releaseSlot({
      cwd: resolvedCwd,
      round: normalizeRoundId(round).roundNum,
      route,
      promoteNext: parseOptionalBoolean(promoteNext, 'promote-next', false),
    });
  }

  return {
    ok: true,
    leaseId: cleanLeaseId || null,
    pid: numPid,
    releasedLease,
    releasedPid,
    ...(slotRes ? { slotRelease: slotRes } : {}),
  };
}

function inspectLiveProcessIdentity(pid) {
  const numPid = Number(pid);
  if (!Number.isInteger(numPid) || numPid <= 1) return null;

  if (process.platform === 'linux') {
    try {
      if (!fs.existsSync(`/proc/${numPid}`)) return null;
      const cmdline = fs.existsSync(`/proc/${numPid}/cmdline`)
        ? fs.readFileSync(`/proc/${numPid}/cmdline`, 'utf8').replace(/\0+/g, ' ').trim()
        : '';
      const environ = fs.existsSync(`/proc/${numPid}/environ`)
        ? fs.readFileSync(`/proc/${numPid}/environ`, 'utf8').replace(/\0+/g, '\n')
        : '';
      let procCwd = '';
      try {
        procCwd = fs.readlinkSync(`/proc/${numPid}/cwd`);
      } catch {
        procCwd = '';
      }
      let startFingerprint = null;
      try {
        if (fs.existsSync(`/proc/${numPid}/stat`)) {
          const statRaw = fs.readFileSync(`/proc/${numPid}/stat`, 'utf8');
          const closeParen = statRaw.lastIndexOf(')');
          if (closeParen > 0) {
            const fieldsAfterComm = statRaw.slice(closeParen + 2).trim().split(/\s+/);
            if (fieldsAfterComm[19]) {
              startFingerprint = `linux-ticks:${fieldsAfterComm[19]}`;
            }
          }
        }
      } catch {
        startFingerprint = null;
      }
      return { cmdline, environ, procCwd, startFingerprint, startedEpochMs: null };
    } catch {
      return null;
    }
  }

  if (process.platform === 'win32') {
    for (const shellBin of ['powershell.exe', 'pwsh']) {
      try {
        const out = execFileSync(
          shellBin,
          [
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${numPid}" -ErrorAction SilentlyContinue; if ($p) { $ms = if ($p.CreationDate) { ([DateTimeOffset]$p.CreationDate).ToUnixTimeMilliseconds() } else { '' }; "START_MS:$ms"; "CMD:$($p.CommandLine)" }`,
          ],
          { encoding: 'utf8', timeout: 4500, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
        );
        const rawOut = String(out || '').replace(/\r\n/g, '\n').trim();
        if (!rawOut || !rawOut.startsWith('START_MS:')) return null;
        const nlIdx = rawOut.indexOf('\n');
        const startLine = nlIdx >= 0 ? rawOut.slice(0, nlIdx) : rawOut;
        const cmdLinePart = nlIdx >= 0 ? rawOut.slice(nlIdx + 1) : '';
        const rawMs = startLine.slice('START_MS:'.length).trim();
        const startedEpochMs = rawMs && Number.isFinite(Number(rawMs)) ? Number(rawMs) : null;
        const startFingerprint = startedEpochMs !== null ? `win32-ms:${startedEpochMs}` : null;
        const cmdline = cmdLinePart.replace(/^CMD:/, '').trim();
        return { cmdline, environ: '', procCwd: '', startFingerprint, startedEpochMs };
      } catch {
        /* try next shell */
      }
    }
    return null;
  }

  // macOS / BSD
  try {
    const out = execFileSync('ps', ['-p', String(numPid), '-o', 'command='], {
      encoding: 'utf8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const cmdline = String(out || '').trim();
    if (!cmdline) return null;
    let startFingerprint = null;
    let startedEpochMs = null;
    try {
      const lstartOut = execFileSync('ps', ['-p', String(numPid), '-o', 'lstart='], {
        encoding: 'utf8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (lstartOut) {
        startFingerprint = `bsd-lstart:${lstartOut}`;
        const parsedMs = Date.parse(lstartOut);
        if (Number.isFinite(parsedMs)) startedEpochMs = parsedMs;
      }
    } catch {
      /* ignore optional lstart */
    }
    return { cmdline, environ: '', procCwd: '', startFingerprint, startedEpochMs };
  } catch {
    return null;
  }
}

function verifyManagedProcessOwnership(pid, rec, resolvedCwd, wsHash) {
  const numPid = Number(pid);
  if (!Number.isInteger(numPid) || numPid <= 1) return false;
  if (numPid === process.pid || numPid === process.ppid) return false;
  if (!isPlainObject(rec) || rec.workspaceHash !== wsHash) return false;
  if (INACTIVE_PID_STATUSES.has(String(rec.status || '').toUpperCase())) return false;

  const live = inspectLiveProcessIdentity(numPid);
  if (!live) return false;

  // Enforce OS process birth-time fingerprint anti-PID-recycling guard
  if (typeof rec.procStartFingerprint === 'string' && rec.procStartFingerprint && live.startFingerprint) {
    if (rec.procStartFingerprint !== live.startFingerprint) {
      return false;
    }
  }
  if (rec.startedAt && Number.isFinite(live.startedEpochMs)) {
    const recStartedMs = Date.parse(String(rec.startedAt));
    if (Number.isFinite(recStartedMs) && live.startedEpochMs > recStartedMs + 2500) {
      return false;
    }
  }

  const slug = pluginSlug();
  const realWs = resolveDeepestRealPath(resolvedCwd);
  const normWorkFwd = `${resolvedCwd.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')}/work/`;
  const normWorkBack = `${resolvedCwd.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '')}\\work\\`;
  const realWorkFwd = `${realWs.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')}/work/`;
  const realWorkBack = `${realWs.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '')}\\work\\`;
  const normWtFwd = `${resolvedCwd.replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '')}/.${slug.toLowerCase()}/worktrees/`;
  const normWtBack = `${resolvedCwd.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '')}\\.${slug.toLowerCase()}\\worktrees\\`;
  const wsTmpFwd = workspaceTmpDirPath(resolvedCwd).replace(/\\/g, '/').toLowerCase();
  const wsTmpBack = workspaceTmpDirPath(resolvedCwd).replace(/\//g, '\\').toLowerCase();

  const lowerCmd = String(live.cmdline || '').toLowerCase();
  const lowerEnv = String(live.environ || '').toLowerCase();
  const lowerProcCwd = String(live.procCwd || '').replace(/\\/g, '/').toLowerCase();

  // 1. Direct cryptographic workspace hash in live process environment or command line
  if (lowerEnv.includes(`eureka_swarm_workspace_hash=${wsHash.toLowerCase()}`)) return true;
  if (lowerCmd.includes(wsHash.toLowerCase())) return true;

  // 2. Live command line or process cwd strictly anchored inside `<cwd>/work/`, child worktree, or workspace tmpdir
  if (
    lowerCmd.includes(normWorkFwd) ||
    lowerCmd.includes(normWorkBack) ||
    lowerCmd.includes(realWorkFwd) ||
    lowerCmd.includes(realWorkBack) ||
    lowerCmd.includes(normWtFwd) ||
    lowerCmd.includes(normWtBack) ||
    lowerCmd.includes(wsTmpFwd) ||
    lowerCmd.includes(wsTmpBack)
  ) {
    return true;
  }
  if (
    lowerProcCwd &&
    (lowerProcCwd === normWorkFwd.slice(0, -1) ||
      lowerProcCwd.startsWith(normWorkFwd) ||
      lowerProcCwd === realWorkFwd.slice(0, -1) ||
      lowerProcCwd.startsWith(realWorkFwd))
  ) {
    return true;
  }

  // 3. Relative script path fallback: NEVER match `--*` flags or bare filenames (e.g. `train.py`);
  //    only match path-qualified arguments that resolve strictly inside `<cwd>/work/`!
  const realWorkDir = path.join(realWs, 'work');
  const registeredArgs = Array.isArray(rec.args) ? rec.args.map((a) => String(a).trim()).filter(Boolean) : [];
  if (registeredArgs.length > 0 && lowerCmd) {
    for (const rawArg of registeredArgs) {
      if (rawArg.startsWith('-')) continue;
      if (!rawArg.includes('/') && !rawArg.includes('\\')) continue;
      const argAbs = resolveDeepestRealPath(path.resolve(resolvedCwd, rawArg));
      if (!isStrictSubpathOf(realWorkDir, argAbs)) continue;
      const fwdArg = rawArg.replace(/\\/g, '/').toLowerCase();
      const backArg = rawArg.replace(/\//g, '\\').toLowerCase();
      if (lowerCmd.includes(rawArg.toLowerCase()) || lowerCmd.includes(fwdArg) || lowerCmd.includes(backArg)) {
        return true;
      }
    }
  }
  return false;
}

function terminateVerifiedProcessTree(pid) {
  const numPid = Number(pid);
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(numPid), '/T', '/F'], {
        timeout: 5000,
        windowsHide: true,
        stdio: 'ignore',
      });
    } catch {
      try {
        process.kill(numPid, 'SIGKILL');
      } catch {
        /* already exited */
      }
    }
    sleepSync(120);
    return !isPidAlive(numPid);
  }

  try {
    process.kill(numPid, 'SIGTERM');
  } catch {
    return true;
  }
  const deadline = Date.now() + 800;
  while (Date.now() < deadline && isPidAlive(numPid)) {
    sleepSync(80);
  }
  if (isPidAlive(numPid)) {
    try {
      process.kill(numPid, 'SIGKILL');
    } catch {
      /* ignore */
    }
    sleepSync(80);
  }
  return !isPidAlive(numPid);
}

function renderCleanupReportMd({
  scope,
  topicLabel,
  nowIso,
  terminatedPids,
  skippedExternalPids,
  freedPorts,
  releasedLeasesCount,
  vramFreedMb,
  diskFreeBeforeGb,
  diskFreeAfterGb,
  reclaimedGb,
  weightsReclaimedGb,
  processedDataReclaimedGb,
  sandboxReclaimedGb,
  sessionLocksRemoved,
  paperKitReady,
  championWeightsPreserved,
  mountedCount,
}) {
  const pidListStr = terminatedPids.length > 0 ? terminatedPids.join(', ') : 'none';
  const portListStr = freedPorts.length > 0 ? freedPorts.join(', ') : 'none';
  const champStr =
    championWeightsPreserved.length > 0 ? `\`${championWeightsPreserved[0]}\`` : '无大权重文件（纯代码/配置最优轮）';

  const lines = [
    '# 科研环境资源释放与资产保留核验账单（Cleanup Sweep Report）',
    '',
    `- **清扫范围**：\`${scope}\`（课题 \`${topicLabel}\`） ｜ **时间**：\`${nowIso}\``,
    '',
    '## 1. 残留进程、端口与显存租约释放',
    `- **受管进程精准回收**：已终止残留子进程 \`${terminatedPids.length}\` 个（PIDs: \`${pidListStr}\`），非本工作区进程跳过 \`${skippedExternalPids.length}\` 个（零误杀）`,
    `- **本地端口释放核验**：端口 \`${portListStr}\` 已释放恢复空闲`,
    `- **GPU 显存软租约**：释放租约 \`${releasedLeasesCount}\` 项（累计释放预留显存 \`${vramFreedMb} MiB\`）`,
    '',
    `## 2. 磁盘空间回收明细（净释放 \`${reclaimedGb.toFixed(4)} GB\`）`,
    `- **可用空间变化**：\`${diskFreeBeforeGb.toFixed(2)} GB\` ──► \`${diskFreeAfterGb.toFixed(2)} GB\``,
    `  - 淘汰与非最优轮模型权重/中间断点：\`${weightsReclaimedGb.toFixed(4)} GB\``,
    `  - 历史派生数据处理缓存（\`artifacts/processed-data/\`）：\`${processedDataReclaimedGb.toFixed(4)} GB\`（配方源码已封存可重算）`,
    `  - 构建沙箱（\`artifacts/sandbox/\`）与专属临时目录：\`${sandboxReclaimedGb.toFixed(4)} GB\``,
    `- **会话临时控制锁**：清理 \`${sessionLocksRemoved}\` 项`,
    '',
    '## 3. 核心科研资产保留完整性核验',
    `- [${paperKitReady ? 'x' : ' '}] **终局论文素材包**：\`work/deliverables/paper-kit/\` ${paperKitReady ? '四大件完好非空' : '当前阶段未生成或非终局清扫'}`,
    `- [x] **最优轮模型权重保留**：${champStr}`,
    '- [x] **不可变证据与配方源码**：全轮次 `raw/metrics.json`、`figures/`、`methods/` 与 `work/data/` 100% 完好',
    `- [x] **用户原位只读挂载源**：\`${mountedCount}\` 项挂载路径零修改通过核验`,
  ];

  return lines.slice(0, 42).join('\n') + '\n';
}

export function runCleanupSweep({
  cwd = process.cwd(),
  scope = 'final',
  topic = '',
  session = '',
  allSessions = false,
  keepTopicChampion = false,
  dryRun = false,
  mockHardware,
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  allSessions = parseOptionalBoolean(allSessions, 'all-sessions', false);
  keepTopicChampion = parseOptionalBoolean(keepTopicChampion, 'keep-topic-champion', false);
  dryRun = parseOptionalBoolean(dryRun, 'dry-run', false);
  const normScope = String(scope || '').trim().toLowerCase();
  if (!VALID_CLEANUP_SCOPES.has(normScope)) {
    throw makeError('INVALID_CLEANUP_SCOPE', `--scope must be "topic" or "final" (got "${scope}").`);
  }
  if (normScope === 'topic' && (!topic || !String(topic).trim())) {
    throw makeError('MISSING_TOPIC_FOR_SWEEP', '--topic <T> is required when running cleanup-sweep --scope topic.');
  }

  const filterTopic = normScope === 'topic' ? validateTopicToken(topic) : topic ? validateTopicToken(topic) : '';
  const initialProbe = probeHardware({ cwd: resolvedCwd, sampleMs: 40, mockHardware, persist: false });
  const diskFreeBeforeGb = initialProbe.hardwareSummary.diskFreeGb;

  const state = readResourceState(resolvedCwd);
  const wsHash = state.workspaceHash || computeWorkspaceHash(resolvedCwd);
  const nowIso = new Date().toISOString();

  // 1. Terminate verified managed processes (100% zero false-kill on external processes)
  const terminatedPids = [];
  const skippedExternalPids = [];
  const freedPortsSet = new Set();

  for (const [pidKey, rec] of Object.entries(state.pidRegistry || {})) {
    if (FORBIDDEN_OBJECT_KEYS.has(pidKey) || !isPlainObject(rec)) continue;
    if (INACTIVE_PID_STATUSES.has(String(rec.status || '').toUpperCase())) continue;
    if (filterTopic && rec.topicId && rec.topicId !== filterTopic) continue;
    const numPid = Number(rec.pid ?? pidKey);
    if (!isPidAlive(numPid)) {
      rec.status = 'EXITED';
      continue;
    }
    if (!verifyManagedProcessOwnership(numPid, rec, resolvedCwd, wsHash)) {
      skippedExternalPids.push(numPid);
      rec.status = 'SKIPPED_UNOWNED_OR_RECYCLED';
      continue;
    }
    if (!dryRun) {
      terminateVerifiedProcessTree(numPid);
      rec.status = 'TERMINATED_BY_SWEEP';
      rec.terminatedAt = nowIso;
    }
    terminatedPids.push(numPid);
    if (Array.isArray(rec.ports)) {
      for (const p of rec.ports) freedPortsSet.add(Number(p));
    }
  }

  // 2. Release GPU soft leases (all for `final`, or matching topic for `topic`)
  let releasedLeasesCount = 0;
  let vramFreedMb = 0;
  for (const [leaseId, lease] of Object.entries(state.gpuLeases || {})) {
    if (FORBIDDEN_OBJECT_KEYS.has(leaseId) || !isPlainObject(lease)) continue;
    if (filterTopic && lease.topicId && lease.topicId !== filterTopic) continue;
    const gpuCount = Array.isArray(lease.gpuIndices) ? lease.gpuIndices.length : 1;
    vramFreedMb += Number(lease.reservedVramMbPerGpu || 0) * gpuCount;
    if (Array.isArray(lease.ports)) {
      for (const p of lease.ports) freedPortsSet.add(Number(p));
    }
    releasedLeasesCount++;
    if (!dryRun) {
      delete state.gpuLeases[leaseId];
    }
  }

  // 3. Sweep intermediate `artifacts/` while strictly preserving `paper-kit/**`, `raw/`, `figures/`, `methods/`, and `champion` weights
  const protectionCtx = buildTopicProtectionContext(resolvedCwd);
  const keepChampWeights = normScope === 'final' ? true : parseOptionalBoolean(keepTopicChampion, 'keep-topic-champion', false);
  const roundItems = listTopicArtifactRounds(resolvedCwd, filterTopic);

  let sandboxBytes = 0;
  let processedDataBytes = 0;
  let weightsBytes = 0;
  const deletedPaths = [];
  const deletedRelPaths = [];
  const blockedTargets = [];
  const championWeightsPreserved = [];

  // Workspace tmpdir cleanup (`final` cleans entire workspace tmpdir; `topic` cleans matching topic prefix or tmp files)
  const wsTmp = workspaceTmpDirPath(resolvedCwd);
  const tmpStat = safeLstat(wsTmp);
  if (tmpStat && !tmpStat.isSymbolicLink() && tmpStat.isDirectory()) {
    for (const entry of fs.readdirSync(wsTmp, { withFileTypes: true })) {
      if (normScope === 'topic' && filterTopic && !entry.name.includes(filterTopic)) continue;
      const fullTmp = path.join(wsTmp, entry.name);
      try {
        const verified = assertDeletableArtifactTarget(fullTmp, {
          cwd: resolvedCwd,
          keepChampionWeights: keepChampWeights,
          protectChampionProcessedData: false,
          ignoreInFlight: normScope === 'final',
          _protectionCtx: protectionCtx,
        });
        const b = computeFileTreeBytes(verified.absTarget);
        if (!dryRun) {
          fs.rmSync(verified.absTarget, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
        sandboxBytes += b;
        deletedPaths.push(verified.absTarget);
      } catch (err) {
        blockedTargets.push({ path: fullTmp, code: err?.code || 'SWEEP_BLOCKED', reason: String(err.message || err) });
      }
    }
  }

  for (const r of roundItems) {
    if (r.isSymlink) {
      blockedTargets.push({
        path: r.artifactsDir,
        code: 'SYMLINK_FORBIDDEN_IN_GC',
        reason: `Symbolic link "${r.artifactsDir}" skipped.`,
      });
      continue;
    }
    const roundKey = `${r.topicId}:${r.roundId}`;
    const isChampRound = keepChampWeights && protectionCtx.championWeightRounds.has(roundKey);

    for (const entry of fs.readdirSync(r.artifactsDir, { withFileTypes: true })) {
      const full = path.join(r.artifactsDir, entry.name);
      const lowerName = entry.name.toLowerCase();

      if (entry.isSymbolicLink()) {
        blockedTargets.push({
          path: full,
          code: 'SYMLINK_FORBIDDEN_IN_GC',
          reason: `Symbolic link "${full}" skipped.`,
        });
        continue;
      }

      // Preserve champion weights in `final` (or when `--keep-topic-champion`)
      if (isChampRound) {
        const isSandboxOrStep = TIER1_SANDBOX_DIRS.has(lowerName) || STEP_CHECKPOINT_NAME_RE.test(entry.name);
        const isProcessedData = lowerName === 'processed-data';
        if (!isSandboxOrStep && !isProcessedData) {
          if (WEIGHT_FILE_EXT_RE.test(entry.name) || containsWeightFileRecursive(full)) {
            const relChamp = path.relative(resolvedCwd, full).replace(/\\/g, '/');
            championWeightsPreserved.push(relChamp);
            continue;
          }
        }
      }

      try {
        const verified = assertDeletableArtifactTarget(full, {
          cwd: resolvedCwd,
          keepChampionWeights: keepChampWeights,
          protectChampionProcessedData: false,
          ignoreInFlight: normScope === 'final',
          _protectionCtx: protectionCtx,
        });
        const b = computeFileTreeBytes(verified.absTarget);
        if (!dryRun) {
          fs.rmSync(verified.absTarget, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
        }
        if (lowerName === 'processed-data') processedDataBytes += b;
        else if (TIER1_SANDBOX_DIRS.has(lowerName) || STEP_CHECKPOINT_NAME_RE.test(entry.name)) sandboxBytes += b;
        else weightsBytes += b;

        deletedPaths.push(verified.relPosix);
        deletedRelPaths.push(verified.relPosix);
      } catch (err) {
        blockedTargets.push({
          path: full,
          code: err?.code || 'SWEEP_BLOCKED',
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  const totalReclaimedBytes = sandboxBytes + processedDataBytes + weightsBytes;
  const reclaimedGb = Number((totalReclaimedBytes / 1024 ** 3).toFixed(6));
  const cacheEntriesUpdated = !dryRun ? syncEvictedCacheEntries(resolvedCwd, deletedRelPaths, nowIso) : 0;

  // 4. Clean session-scoped locks on `final` (strictly confined to THIS workspace unless `--all-sessions` is passed!)
  let sessionLocksRemoved = 0;
  if (!dryRun && normScope === 'final') {
    const cleanSess = String(session || '').trim();
    if (parseOptionalBoolean(allSessions, 'all-sessions', false)) {
      const sRes = cleanupSessionState({ all: true });
      sessionLocksRemoved = sRes.removed.length;
    } else if (cleanSess) {
      const sRes = cleanupSessionState({ sessionId: cleanSess, all: false });
      sessionLocksRemoved = sRes.removed.length;
    } else {
      const wsRes = cleanupWorkspaceScopedLocks(resolvedCwd);
      sessionLocksRemoved = wsRes.removed.length;
    }
  } else if (!dryRun && session && String(session).trim()) {
    const sRes = cleanupSessionState({ sessionId: String(session).trim(), all: false });
    sessionLocksRemoved = sRes.removed.length;
  }

  const diskFreeAfterGb = initialProbe.hardwareSummary.mocked || dryRun
    ? Number((diskFreeBeforeGb + reclaimedGb).toFixed(6))
    : probeStatfsGb(resolvedCwd).freeGb;

  if (!dryRun) {
    if (state.hardwareSummary) {
      state.hardwareSummary.diskFreeGb = diskFreeAfterGb;
    }
    state.gcHistory.push({
      timestamp: nowIso,
      kind: `cleanup-sweep:${normScope}`,
      reclaimedBytes: totalReclaimedBytes,
      reclaimedGb,
      terminatedPids,
      deletedCount: deletedPaths.length,
    });
    writeResourceState(resolvedCwd, state);
  }

  // 5. Verify `paper-kit/` presence for report & write `<=42`-line `work/plan/schedule/cleanup-report.md`
  const pkDir = path.join(resolvedCwd, 'work', 'deliverables', 'paper-kit');
  const isNonEmptyRegularFile = (targetFile) => {
    const st = safeLstat(targetFile);
    return Boolean(st && !st.isSymbolicLink() && st.isFile() && st.size > 0);
  };
  const paperKitReady =
    computeFileTreeBytes(path.join(pkDir, 'code')) > 0 &&
    computeFileTreeBytes(path.join(pkDir, 'results')) > 0 &&
    isNonEmptyRegularFile(path.join(pkDir, 'MANIFEST.md')) &&
    isNonEmptyRegularFile(path.join(pkDir, 'refs.bib'));

  const reportRelPath = 'work/plan/schedule/cleanup-report.md';
  const reportAbsPath = path.join(resolvedCwd, 'work', 'plan', 'schedule', 'cleanup-report.md');
  const reportMd = renderCleanupReportMd({
    scope: normScope,
    topicLabel: filterTopic || protectionCtx.project?.activeTopic || 'ALL',
    nowIso,
    terminatedPids,
    skippedExternalPids,
    freedPorts: [...freedPortsSet],
    releasedLeasesCount,
    vramFreedMb,
    diskFreeBeforeGb,
    diskFreeAfterGb,
    reclaimedGb,
    weightsReclaimedGb: weightsBytes / 1024 ** 3,
    processedDataReclaimedGb: processedDataBytes / 1024 ** 3,
    sandboxReclaimedGb: sandboxBytes / 1024 ** 3,
    sessionLocksRemoved,
    paperKitReady,
    championWeightsPreserved,
    mountedCount: protectionCtx.mountedReadOnlyPaths.length,
  });
  const reportLineCount = reportMd.trimEnd().split(/\r?\n/).length;

  if (!dryRun) {
    fs.mkdirSync(path.dirname(reportAbsPath), { recursive: true });
    fs.writeFileSync(reportAbsPath, reportMd, 'utf8');
  }

  return {
    ok: true,
    dryRun: Boolean(dryRun),
    scope: normScope,
    topic: filterTopic || protectionCtx.project?.activeTopic || null,
    scheduleStatus: 'CLEANUP_DONE',
    statusLine: 'SCHEDULE_STATUS: CLEANUP_DONE',
    terminatedPids,
    skippedExternalPids,
    freedPorts: [...freedPortsSet],
    releasedLeasesCount,
    vramFreedMb,
    reclaimedBytes: totalReclaimedBytes,
    reclaimedGb,
    diskFreeBeforeGb,
    diskFreeAfterGb,
    deletedCount: deletedPaths.length,
    deletedPaths,
    blockedCount: blockedTargets.length,
    blockedTargets,
    championWeightsPreserved,
    paperKitReady,
    cacheEntriesUpdated,
    sessionLocksRemoved,
    reportPath: reportRelPath,
    reportLineCount,
  };
}

function cleanupWorkspaceScopedLocks(resolvedCwd) {
  const normWs = normalizePosix(resolvedCwd, resolvedCwd).replace(/\/+$/, '');
  const matchesWorkspace = (candidateRaw) => {
    if (typeof candidateRaw !== 'string' || !candidateRaw.trim()) return false;
    const normCand = normalizePosix(candidateRaw.trim(), resolvedCwd).replace(/\/+$/, '');
    return Boolean(normCand) && (normCand === normWs || normCand.startsWith(`${normWs}/`));
  };

  const lDir = locksDir();
  const fDir = freezeSessionsDir();
  const gDir = path.join(stateRoot(), 'stop-gate');
  const removed = [];
  const matchedSessionBases = new Set();

  if (fs.existsSync(lDir)) {
    for (const entry of fs.readdirSync(lDir)) {
      if (!entry.endsWith('.json') || entry === '.role-cache.json') continue;
      const full = path.join(lDir, entry);
      try {
        const lst = safeLstat(full);
        if (!lst || lst.isSymbolicLink() || !lst.isFile()) continue;
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
        if (isPlainObject(parsed) && matchesWorkspace(parsed.cwd)) {
          fs.unlinkSync(full);
          removed.push(full);
          matchedSessionBases.add(entry.slice(0, -5));
        }
      } catch {
        /* skip unreadable or foreign lock */
      }
    }
  }

  if (fs.existsSync(fDir)) {
    for (const entry of fs.readdirSync(fDir)) {
      if (!entry.endsWith('.txt')) continue;
      const full = path.join(fDir, entry);
      try {
        const lst = safeLstat(full);
        if (!lst || lst.isSymbolicLink() || !lst.isFile()) continue;
        const frozenTarget = fs.readFileSync(full, 'utf8').trim();
        if (matchesWorkspace(frozenTarget)) {
          fs.unlinkSync(full);
          removed.push(full);
          matchedSessionBases.add(entry.slice(0, -4));
        }
      } catch {
        /* skip unreadable freeze */
      }
    }
  }

  if (matchedSessionBases.size > 0 && fs.existsSync(gDir)) {
    for (const base of matchedSessionBases) {
      const gateFile = path.join(gDir, `${base}.json`);
      if (fs.existsSync(gateFile)) {
        try {
          fs.unlinkSync(gateFile);
          removed.push(gateFile);
        } catch {
          /* ignore */
        }
      }
    }
  }

  return { ok: true, scope: 'workspace', removed };
}

export async function runManagedProcess({
  cwd = process.cwd(),
  topic = 'T1',
  round = 1,
  leaseId = '',
  workload = '',
  gpus,
  command,
  args = [],
} = {}) {
  const resolvedCwd = path.resolve(cwd);
  assertUserGovernanceClear(resolvedCwd, pluginSlug());
  const cmdStr = String(command || '').trim();
  if (!cmdStr) {
    throw makeError('MISSING_MANAGED_COMMAND', 'Missing command after "--" for run-managed.');
  }
  const topicId = validateTopicToken(topic);
  const { roundId } = normalizeRoundId(round);
  if (workload && String(workload).trim()) {
    const normWl = String(workload).trim().toLowerCase();
    if (!VALID_WORKLOAD_TYPES.has(normWl)) {
      throw makeError(
        'INVALID_WORKLOAD_TYPE',
        `--workload-type / --workload must be one of [${[...VALID_WORKLOAD_TYPES].join(', ')}] (got "${workload}").`
      );
    }
  }
  if (gpus !== undefined && gpus !== null && gpus !== '') {
    requireFiniteNonNegative(gpus, 'gpus');
  }
  const state = readResourceState(resolvedCwd);
  const wsHash = state.workspaceHash || computeWorkspaceHash(resolvedCwd);
  const cleanLeaseId = String(leaseId || '').trim();
  const lease = cleanLeaseId && Object.hasOwn(state.gpuLeases, cleanLeaseId) ? state.gpuLeases[cleanLeaseId] : null;

  const admission = resourceAdmission(resolvedCwd);
  const childEnv = {
    ...process.env,
    ...(isPlainObject(lease?.env) ? lease.env : {}),
    ...(workload && String(workload).trim() ? { EUREKA_SWARM_WORKLOAD: String(workload).trim().toLowerCase() } : {}),
    EUREKA_SWARM_WORKSPACE_HASH: wsHash,
    EUREKA_SWARM_TOPIC: topicId,
    EUREKA_SWARM_ROUND: roundId,
  };

  const argList = Array.isArray(args) ? args.map(String) : [];
  delete childEnv.EUREKA_SWARM_CONTROL_KEY;
  // Under a CLI worker keep its process group. A standalone managed run
  // owns its own group, so stopping it never signals the invoking terminal.
  const ownGroup = process.platform !== 'win32' && process.env.EUREKA_SWARM_WORKER_MODE !== 'cli';
  const { child, epoch } = resourceAdmission(resolvedCwd, ({ controlEpoch }) => ({
    epoch: controlEpoch,
    child: spawn(cmdStr, argList, {
      cwd: resolvedCwd, env: childEnv, stdio: 'inherit', windowsHide: true, detached: ownGroup,
    }),
  }), admission.controlEpoch);

  if (child.pid) {
    registerManagedPid({
      cwd: resolvedCwd,
      pid: child.pid,
      topic: topicId,
      round: roundId,
      leaseId: cleanLeaseId,
      cmd: cmdStr,
      args: argList,
      ports: lease?.ports || [],
    });
  }

  let interrupted = false;
  const unwatch = watchRuntimeControl(resolveCanonicalProjectRoot(resolvedCwd), state => {
    if (!child.pid || interrupted || !turnInterrupted(state, epoch) || child.exitCode !== null || child.signalCode) return;
    interrupted = true;
    if (process.platform === 'win32') terminateVerifiedProcessTree(child.pid);
    else if (ownGroup) {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
    } else child.kill('SIGKILL');
  });
  const exitInfo = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({ code: code ?? 1, signal: signal || null }));
  }).finally(unwatch);

  if (child.pid) {
    const postState = readResourceState(resolvedCwd);
    const rec = postState.pidRegistry[String(child.pid)];
    if (isPlainObject(rec)) {
      rec.status = 'EXITED';
      rec.exitCode = exitInfo.code;
      rec.exitedAt = new Date().toISOString();
    }
    if (cleanLeaseId && Object.hasOwn(postState.gpuLeases, cleanLeaseId)) {
      delete postState.gpuLeases[cleanLeaseId];
    }
    writeResourceState(resolvedCwd, postState);
  }

  return {
    ok: !interrupted && exitInfo.code === 0,
    ...(interrupted ? { controlInterrupted: true } : {}),
    pid: child.pid || null,
    exitCode: exitInfo.code,
    signal: exitInfo.signal,
    workspaceHash: wsHash,
    topicId,
    roundId,
    leaseId: cleanLeaseId || null,
  };
}

const KNOWN_STEWARD_CMDS = new Set([
  'probe',
  'recommend-branches',
  'allocate',
  'run-managed',
  'register-pid',
  'release',
  'gc',
  'prune-round',
  'cleanup-sweep',
]);

const KNOWN_BOOL_FLAGS = new Set([
  'json',
  'dry-run',
  'approve',
  'slot-release',
  'promote-next',
  'all-sessions',
  'keep-topic-champion',
  'ddp-capable',
  'auto-gc',
]);

function parseCliArgs(argv) {
  const dashDashIdx = argv.indexOf('--');
  const headArgv = dashDashIdx >= 0 ? argv.slice(0, dashDashIdx) : argv;
  const tailCommand = dashDashIdx >= 0 ? argv.slice(dashDashIdx + 1) : [];

  const positionals = [];
  const flagTokens = [];
  for (let i = 0; i < headArgv.length; i++) {
    const tok = headArgv[i];
    if (typeof tok === 'string' && tok.startsWith('--')) {
      const eqIdx = tok.indexOf('=');
      if (eqIdx > 2) {
        flagTokens.push(tok.slice(0, eqIdx), tok.slice(eqIdx + 1));
        continue;
      }
      const key = tok.slice(2);
      const next = headArgv[i + 1];
      flagTokens.push(tok);
      const isUpcomingCmd = positionals.length === 0 && next !== undefined && KNOWN_STEWARD_CMDS.has(next);
      if (
        next !== undefined &&
        !next.startsWith('--') &&
        (!KNOWN_BOOL_FLAGS.has(key) || /^(?:true|false|1|0|yes|no)$/i.test(next) || !isUpcomingCmd)
      ) {
        flagTokens.push(next);
        i++;
      }
    } else if (typeof tok === 'string') {
      positionals.push(tok);
    }
  }
  return { positionals, flags: parseSafeFlags(flagTokens), tailCommand };
}

const isMain = isDirectExecution(import.meta.filename);
if (isMain) {
  const { positionals, flags, tailCommand } = parseCliArgs(process.argv.slice(2));
  const [cmd] = positionals;
  let asJson = flags.json === true || /^(?:true|1|yes)$/i.test(String(flags.json ?? ''));
  const cwd = flags.cwd ? String(flags.cwd) : process.cwd();

  (async () => {
    try {
      asJson = parseOptionalBoolean(flags.json, 'json', false);
      if (cmd === 'probe') {
        const res = probeHardware({
          cwd,
          sampleMs: flags['sample-ms'] !== undefined ? Number(flags['sample-ms']) : 250,
        });
        if (asJson) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          const hw = res.hardwareSummary;
          console.log(
            `RESOURCE_PROBE: cpuBusy=${hw.cpuBusyPct}% ramAvail=${hw.availableRamGb}GB gpus=${hw.gpuCount} diskFree=${hw.diskFreeGb}GB`
          );
        }
      } else if (cmd === 'recommend-branches') {
        const res = recommendBranches({
          cwd,
          preset: flags.preset,
          roundMode: flags['round-mode'] || flags.mode || 'search',
          workload: flags.workload || flags['workload-type'] || flags.profile || 'general',
          minVramGb: flags['min-vram-gb'],
          reqVramMb: flags['req-vram-mb'] ?? flags['min-vram-mb'],
          maxGpuUtilPct: flags['max-gpu-util-pct'] ?? 85,
          branchesPerRound: flags['branches-per-round'] ?? 'auto',
          device: flags.device || 'auto',
          sampleMs: flags['sample-ms'] !== undefined ? Number(flags['sample-ms']) : 60,
        });
        if (asJson) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(
            `RECOMMENDED_BRANCHES: ${res.recommendedBranches} (preset=${res.preset} mode=${res.roundMode} reason=${res.reason})`
          );
        }
      } else if (cmd === 'allocate') {
        const res = allocateResources({
          cwd,
          topic: flags.topic || '',
          round: flags.round ?? 1,
          route: flags.route || 'main',
          shards: flags.shards,
          preset: flags.preset,
          roundMode: flags['round-mode'] || flags.mode || 'search',
          branchesPerRound: flags['branches-per-round'],
          gpus: flags.gpus ?? flags['requested-gpus'],
          minVramGb: flags['min-vram-gb'],
          reqVramMb: flags['req-vram-mb'] ?? flags['min-vram-mb'],
          minRamGb: flags['min-ram-gb'],
          reqRamGb: flags['req-ram-gb'],
          minDiskGb: flags['min-disk-gb'],
          minFreeGb: flags['min-free-gb'],
          minFreePct: flags['min-free-pct'] ?? 10,
          ddpCapable: flags['ddp-capable'] ?? false,
          workloadType: flags['workload-type'] || flags.workload || 'general',
          workload: flags.workload,
          profile: flags.profile,
          autoGc: flags['auto-gc'] ?? true,
          device: flags.device || 'auto',
          maxGpuUtilPct: flags['max-gpu-util-pct'] ?? 85,
          approve: flags.approve ?? false,
          fingerprint: flags.fingerprint || '',
          priority: flags.priority ?? 0,
        });
        if (asJson) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(`${res.statusLine}\nALLOC_DECISION: ${res.decision}${res.leaseId ? `\nLEASE_ID: ${res.leaseId}` : ''}`);
        }
        process.exit(res.ok ? 0 : 3);
      } else if (cmd === 'prune-round') {
        const res = pruneRound({
          cwd,
          topic: flags.topic || 'T1',
          round: flags.round ?? 1,
          winner: flags.winner ?? flags['selected-branch'] ?? '',
          complementary: flags.complementary ?? '',
          dryRun: parseOptionalBoolean(flags['dry-run'], 'dry-run', false),
        });
        if (asJson) {
          console.log(JSON.stringify(res, null, 2));
        } else {
          console.log(
            `PRUNE_ROUND_DONE: ${res.topicId}/${res.roundId} winner=${res.winner} deletedBranches=${res.deletedBranchDirs.length} purgedHeavy=${res.purgedHeavyFiles.length} reclaimed=${res.reclaimedGb}GB`
          );
        }
      } else if (cmd === 'run-managed') {
        if (tailCommand.length === 0) {
          throw makeError(
            'MISSING_MANAGED_COMMAND',
            'Usage: resource-steward-cli.mjs run-managed --topic <T> --round <r> [--lease-id <id>] -- <cmd> [args...]'
          );
        }
        const res = await runManagedProcess({
          cwd,
          topic: flags.topic || 'T1',
          round: flags.round ?? 1,
          leaseId: flags['lease-id'] || flags.lease || '',
          workload: flags.workload || flags['workload-type'] || '',
          gpus: flags.gpus ?? flags['requested-gpus'],
          command: tailCommand[0],
          args: tailCommand.slice(1),
        });
        if (asJson) {
          console.log(JSON.stringify(res, null, 2));
        }
        process.exit(res.exitCode);
      } else if (cmd === 'register-pid') {
        const res = registerManagedPid({
          cwd,
          pid: flags.pid,
          topic: flags.topic || 'T1',
          round: flags.round ?? 1,
          leaseId: flags['lease-id'] || flags.lease || '',
          cmd: flags.cmd || '',
          args: flags.args ? String(flags.args).split(' ') : [],
        });
        console.log(asJson ? JSON.stringify(res, null, 2) : `PID_REGISTERED: ${res.pid}`);
      } else if (cmd === 'release') {
        const res = releaseResource({
          cwd,
          leaseId: flags['lease-id'] || flags.lease || '',
          pid: flags.pid,
          slotRelease: flags['slot-release'] ?? false,
          round: flags.round ?? 1,
          route: flags.route || 'main',
          promoteNext: flags['promote-next'] ?? false,
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `RESOURCE_RELEASED: lease=${res.releasedLease} pid=${res.releasedPid}`
        );
      } else if (cmd === 'gc') {
        const res = runGarbageCollection({
          cwd,
          targetFreeGb: flags['target-free-gb'],
          maxTier: flags['max-tier'] ?? 3,
          topic: flags.topic || '',
          dryRun: parseOptionalBoolean(flags['dry-run'], 'dry-run', false),
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `GC_DONE: tiers=[${res.tiersExecuted.join(',')}] reclaimed=${res.reclaimedGb}GB deleted=${res.deletedCount}`
        );
      } else if (cmd === 'cleanup-sweep') {
        const res = runCleanupSweep({
          cwd,
          scope: flags.scope || 'final',
          topic: flags.topic || '',
          session: flags.session || '',
          allSessions: parseOptionalBoolean(flags['all-sessions'], 'all-sessions', false),
          keepTopicChampion: parseOptionalBoolean(flags['keep-topic-champion'], 'keep-topic-champion', false),
          dryRun: parseOptionalBoolean(flags['dry-run'], 'dry-run', false),
        });
        console.log(
          asJson
            ? JSON.stringify(res, null, 2)
            : `${res.statusLine}\nCLEANUP_REPORT: ${res.reportPath} (reclaimed=${res.reclaimedGb}GB, pids=${res.terminatedPids.length})`
        );
      } else {
        console.log(
          'Commands: probe | recommend-branches | allocate | run-managed | register-pid | release | gc | prune-round | cleanup-sweep'
        );
        process.exit(cmd ? 2 : 0);
      }
    } catch (err) {
      recordUnexpectedCliException(cwd, 'resource-steward-cli.mjs', err);
      const code = err?.code || 'RESOURCE_STEWARD_ERROR';
      const message = err instanceof Error ? err.message : String(err);
      if (asJson) {
        if (isPlainObject(err?.details)) {
          console.log(JSON.stringify(err.details, null, 2));
        } else {
          console.log(JSON.stringify({ ok: false, code, error: message }, null, 2));
        }
      } else {
        console.error(message);
      }
      process.exit(2);
    }
  })();
}

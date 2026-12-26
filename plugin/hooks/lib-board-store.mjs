/**
 * Eureka Research Swarm v2.8.0 — Shared Board Store, Atomic Mutex, Roster Credentials & Caller Authority Guards.
 *
 * Single-responsibility foundational domain module for the Swarm Board (`<mainRoot>/.<slug>/board/`):
 *   1. Shared board & dual-loop protocol constants, regexes, and typed error builder (`makeError`).
 *   2. Cross-platform `mkdir` atomic board mutex (`withBoardLock`) with dead-PID stale lock recovery.
 *   3. `meta.json`, `roster.json`, and `messages.jsonl` persistence, `@mention` parsing, wakeup matching,
 *      liaison milestone filtering, credential minting/revocation, and pre-v2.4.2 seamless state migration.
 *   4. Active CLI worker PID lease registry (`registerActiveCliWorkerLease`, `unregisterActiveCliWorkerLease`,
 *      `resolveAuthenticatedCliWorkerLease`, `findActiveWorkingCliWorker`) and Zero-Trust caller authority
 *      guards (`isOuterIdentityName`, `resolveSwarmCallerContext`, `assertOuterAuthorityOrThrow`).
 *
 * Strictly acyclic Layer-1/2 board store: ZERO imports from `lib-worktree-sandbox.mjs`,
 * `lib-swarm-reactor.mjs`, or `swarm-mcp-server.mjs`.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  areAllRosterMembersTerminated,
  atomicWriteJson,
  baseShardRole,
  isPidAlive,
  isPlainObject,
  pluginRoot,
  pluginSlug,
  readProjectConfig,
  readWorktreeLink,
  sleepSyncMs,
} from './lib-swarm-scope.mjs';
import { boardMessageHead, readMessageWindow } from './lib-message-index.mjs';
import {
  findActiveWorkingCliWorker,
  isKickoffApprovalPending,
  isUserDecisionPending,
  registerActiveCliWorkerLease,
  resolveAuthenticatedCliWorkerLease,
  unregisterActiveCliWorkerLease,
} from './lib-decision-gate.mjs';
import {
  isRetroApprovalPending,
  resolveEffectiveRetroMode,
} from './lib-retro-curator.mjs';
import {
  commitAcceptedWorkspaceState,
  deletePreTurnSnapshot,
  readAcceptedWorkspaceState,
} from './lib-worktree-guard.mjs';
import {
  extractInlineSwarmBugReports,
  recordSwarmDiagnosticIncident,
} from './lib-swarm-diagnostics.mjs';

export {
  findActiveWorkingCliWorker,
  registerActiveCliWorkerLease,
  resolveAuthenticatedCliWorkerLease,
  unregisterActiveCliWorkerLease,
};

export const SUPPORTED_CLI_RUNNERS = ['claude', 'codex', 'gemini'];
export const RESERVED_WORKER_NAMES = new Set(['all', 'coordinator', 'narrator', 'monitor', 'user-liaison']);
export const WORKER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,23}$/;
export const MODEL_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]{0,127}$/;
export const SESSION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
export const DEFAULT_TURN_TIMEOUT_MS = 600_000;
export const DEFAULT_MAX_STDIO_BYTES = 8 * 1024 * 1024;

// v2.3 Dual-Loop Dialogue Reactor identities & anti-chatter thresholds
export const CLUSTER_CONTROLLER_NAME = 'res-controller';
export const USER_LIAISON_NAME = 'user-liaison';
export const DEFAULT_MAX_REACTOR_WAVES = 64;
export const CONVERGENCE_NUDGE_STREAK = 5;
export const CONVERGENCE_BREAKER_STREAK = 8;
export const CONVERGENCE_NUDGE_TEXT =
  '[CONVERGENCE_NUDGE] Inner-loop discussion has reached 5 consecutive pure-dialogue waves without new empirical artifacts. Converge now: run a 10-minute crucial probe, require final [done] artifact delivery, or escalate the decision to @user-liaison.';
export const CONVERGENCE_REQUIRED_TEXT =
  '@user-liaison [CONVERGENCE_REQUIRED] Inner-loop discussion exceeded 8 pure-dialogue waves without new empirical progress; pausing for liaison/user guidance.';
export const SWARM_CLUSTER_ACTIVE_DIRECTIVE =
  'SWARM_CLUSTER_ACTIVE_DO_NOT_DO_WORK_YOURSELF: Background Swarm cluster is actively executing. Do NOT edit work/**, do NOT run experiments yourself, and do NOT emit intermediate status narration to the user — immediately chain next_call (swarm_wait) in silence until woke=true on a real milestone.';
export const TERMINAL_STATUS_RE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_STATUS\s*:|\b(?:REPRO_|ART_)?VERDICT\s*:|\bEVOLVE_DECISION\s*:/;
export const SUBAGENT_TERMINAL_OR_MILESTONE_POST_RE =
  /\b(?:KICKOFF_READY|AWAITING_USER|AWAITING_USER_DECISION|USER_DECISION_REQUIRED|RETRO_APPROVAL_REQUIRED|MILESTONE_READY|COMPLETED|ESCALATED|READY_FOR_REVIEW|READY_FOR_AUDIT|READY_FOR_CRITIQUE|VERDICT|REPRO_VERDICT|ART_VERDICT|VISUAL_STATUS|HERO_VISUAL_STATUS|THEORY_STATUS|EVOLVE_DECISION|CURATOR_STATUS)\b/i;

export const DEFAULT_MODEL_SUGGESTIONS = {
  claude: ['claude:claude-sonnet-4-6', 'claude:claude-opus-4-6'],
  codex: ['codex:gpt-5.4', 'codex:o3'],
  gemini: ['gemini:gemini-2.5-pro', 'gemini:gemini-2.5-flash'],
  subagent: ['subagent'],
};

export function makeError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

export function validateWorkerBaseName(rawName) {
  const clean = String(rawName || '').trim().toLowerCase();
  if (!clean || !WORKER_NAME_RE.test(clean)) {
    throw makeError(
      'INVALID_WORKER_NAME',
      `Invalid worker name "${rawName}" (must match ^[a-z0-9][a-z0-9_-]{0,23}$).`
    );
  }
  if (RESERVED_WORKER_NAMES.has(clean) || clean.startsWith('coordinator-')) {
    throw makeError('RESERVED_WORKER_NAME', `Worker name "${clean}" is reserved.`);
  }
  return clean;
}

let cachedPluginManifestRoot = null;
let cachedPluginManifestVersion = null;
export function readPluginManifestVersion() {
  const root = pluginRoot();
  if (cachedPluginManifestVersion && cachedPluginManifestRoot === root) return cachedPluginManifestVersion;
  try {
    const manifestPath = path.join(root, 'plugin.json');
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (isPlainObject(parsed) && typeof parsed.version === 'string' && parsed.version.trim()) {
      cachedPluginManifestRoot = root;
      cachedPluginManifestVersion = parsed.version.trim();
      return cachedPluginManifestVersion;
    }
  } catch {
    /* fallback below */
  }
  cachedPluginManifestRoot = root;
  cachedPluginManifestVersion = '3.4.0';
  return cachedPluginManifestVersion;
}

export function boardDirPath(mainRoot, slug = pluginSlug()) {
  return path.join(mainRoot, `.${slug}`, 'board');
}

/**
 * Cross-platform `mkdir` atomic mutex lock with dead-PID stale lock recovery.
 */
export function withBoardLock(boardDir, fn, timeoutMs = 8000) {
  fs.mkdirSync(boardDir, { recursive: true });
  const lockDir = path.join(boardDir, '.lock');
  const ownerFile = path.join(lockDir, 'owner.json');
  const deadline = Date.now() + timeoutMs;
  let delay = 6;
  let brokeStaleLockDetail = '';

  while (true) {
    try {
      fs.mkdirSync(lockDir);
      try {
        fs.writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
      } catch {
        /* ignore */
      }
      break;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      try {
        if (fs.existsSync(ownerFile)) {
          const owner = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
          const age = Date.now() - Number(owner?.ts || 0);
          const ownerDead = Boolean(owner?.pid && !isPidAlive(owner.pid));
          if (ownerDead || age > 60_000) {
            brokeStaleLockDetail = `ownerPid=${owner?.pid ?? 'unknown'} ownerDead=${ownerDead} ageMs=${age}`;
            fs.rmSync(lockDir, { recursive: true, force: true });
            continue;
          }
        } else {
          const st = fs.statSync(lockDir);
          const age = Date.now() - st.mtimeMs;
          if (age > 60_000) {
            brokeStaleLockDetail = `ownerFile=missing ageMs=${Math.round(age)}`;
            fs.rmSync(lockDir, { recursive: true, force: true });
            continue;
          }
        }
      } catch {
        /* retry */
      }
      if (Date.now() >= deadline) {
        throw makeError('BOARD_LOCK_TIMEOUT', `Timed out acquiring swarm board lock at "${lockDir}".`);
      }
      sleepSyncMs(delay);
      delay = Math.min(60, Math.ceil(delay * 1.6));
    }
  }

  if (brokeStaleLockDetail) {
    const inferredMainRoot = path.dirname(path.dirname(path.resolve(boardDir)));
    recordSwarmDiagnosticIncident(inferredMainRoot, {
      dimension: 'D5',
      severity: 'P2',
      code: 'STALE_BOARD_LOCK_BROKEN',
      role: 'system',
      module: 'plugin/hooks/lib-board-store.mjs:withBoardLock',
      humanSummary: '检测到看板互斥锁 (.lock) 持有进程已消亡或超过 60s 残留，已自动强拆恢复并发可用性。',
      detail: brokeStaleLockDetail,
      autoProtectionTaken: '已自动清理残留看板互斥锁并继续执行当前看板事务',
    });
  }

  try {
    return fn();
  } finally {
    try {
      fs.rmSync(lockDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

export function readBoardMeta(boardDir) {
  const p = path.join(boardDir, 'meta.json');
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (isPlainObject(parsed)) return parsed;
    } catch {
      /* re-init below */
    }
  }
  const now = new Date().toISOString();
  return {
    schemaVersion: '2.0',
    swarmId: `swarm-${crypto.randomBytes(4).toString('hex')}`,
    title: '',
    headSeq: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function mintMemberInstanceId(workerName) {
  return `inst-${String(workerName || 'worker')}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function mintMemberTurnId(workerName, seq = 0) {
  return `turn-${String(workerName || 'worker')}-s${Number(seq || 0)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function readBoardRoster(boardDir) {
  const p = path.join(boardDir, 'roster.json');
  if (fs.existsSync(p)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
      if (isPlainObject(parsed) && isPlainObject(parsed.members)) {
        const cleanMembers = Object.create(null);
        for (const [k, v] of Object.entries(parsed.members)) {
          if (!FORBIDDEN_OBJECT_KEYS.has(k) && isPlainObject(v)) cleanMembers[k] = v;
        }
        const revokedInstanceIds = Array.isArray(parsed.revokedInstanceIds)
          ? parsed.revokedInstanceIds.filter((x) => typeof x === 'string' && x.trim())
          : [];
        return {
          schemaVersion: typeof parsed.schemaVersion === 'string' ? parsed.schemaVersion : '2.0',
          members: cleanMembers,
          revokedInstanceIds,
        };
      }
    } catch {
      /* re-init below */
    }
  }
  return { schemaVersion: '2.4.2', members: Object.create(null), revokedInstanceIds: [] };
}

export function writeBoardRoster(boardDir, roster) {
  const revoked = Array.isArray(roster.revokedInstanceIds) ? [...new Set(roster.revokedInstanceIds)].slice(-200) : [];
  atomicWriteJson(path.join(boardDir, 'roster.json'), {
    schemaVersion: '2.4.2',
    members: roster.members,
    ...(revoked.length > 0 ? { revokedInstanceIds: revoked } : {}),
    updatedAt: new Date().toISOString(),
  });
}

export function clearReactorPauseUnlocked(meta) {
  if (!meta || meta.reactorPaused !== true) return false;
  delete meta.reactorPaused;
  delete meta.reactorPausedAt;
  delete meta.reactorPausedReason;
  return true;
}

export function activateClusterLeaseUnlocked(meta, title = '') {
  meta.clusterLeaseActive = true;
  delete meta.manualLeaseOverride;
  delete meta.manualHandover;
  delete meta.leaseReleasedReason;
  meta.clusterController = CLUSTER_CONTROLLER_NAME;
  meta.leaseUpdatedAt = new Date().toISOString();
  clearReactorPauseUnlocked(meta);
  const cleanTitle = String(title || '').trim();
  if (cleanTitle) meta.title = cleanTitle;
}

export function releaseStaleTerminatedClusterLeaseUnlocked(boardDir, meta, roster, reason = 'all_members_killed') {
  if (!isPlainObject(meta) || meta.clusterLeaseActive !== true || meta.manualLeaseOverride === true) {
    return false;
  }
  if (!areAllRosterMembersTerminated(roster)) return false;
  const nowIso = new Date().toISOString();
  meta.clusterLeaseActive = false;
  meta.leaseReleasedReason = reason;
  meta.leaseUpdatedAt = nowIso;
  meta.updatedAt = nowIso;
  clearReactorPauseUnlocked(meta);
  if (fs.existsSync(path.join(boardDir, 'meta.json'))) {
    atomicWriteJson(path.join(boardDir, 'meta.json'), meta);
  }
  return true;
}

export function discardMemberActiveSnapshot(member) {
  if (!isPlainObject(member)) return;
  if (member.activeSnapshotId) {
    deletePreTurnSnapshot(member.activeSnapshotId);
  }
  member.activeSnapshotId = null;
  member.activeSnapshotSeq = null;
  member.activeSnapshotEpoch = null;
  member.activeTurnId = null;
  member.snapshotActiveTurn = false;
  member.hadConcurrentSharedOverlap = false;
}

/**
 * Seamlessly migrates legacy pre-v2.4.2 boards (`schemaVersion < "2.4.2"`):
 *   1. Seeds `accepted-trees` from current `mainRoot` disk state so pre-upgrade research deliverables are protected.
 *   2. Assigns `instanceId` to every member and revokes credentials on already-`killed` entries.
 *   3. Purges any legacy sleep-captured / unbound Mode B `activeSnapshotId` so stale pre-upgrade snapshots
 *      can NEVER execute a global rollback on resume.
 *   4. Auto-releases stale `clusterLeaseActive === true` when 100% of roster members are already `killed`.
 */
export function migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug }) {
  const releasedStaleLease = releaseStaleTerminatedClusterLeaseUnlocked(
    boardDir,
    meta,
    roster,
    'legacy_all_members_killed'
  );
  if (!roster || roster.schemaVersion === '2.4.2') return releasedStaleLease;
  if (!readAcceptedWorkspaceState(mainRoot)) {
    try {
      commitAcceptedWorkspaceState(mainRoot, { slug });
    } catch {
      /* non-fatal baseline seed */
    }
  }
  if (!Array.isArray(roster.revokedInstanceIds)) roster.revokedInstanceIds = [];
  const headSeq = Number(meta?.headSeq || 0);
  const nowIso = new Date().toISOString();

  for (const [mName, m] of Object.entries(roster.members)) {
    if (!isPlainObject(m)) continue;
    if (!m.instanceId) {
      m.instanceId = mintMemberInstanceId(mName);
    }
    if (m.state === 'killed') {
      discardMemberActiveSnapshot(m);
      m.credentialRevokedAt = m.credentialRevokedAt || m.updatedAt || nowIso;
      if (!roster.revokedInstanceIds.includes(m.instanceId)) {
        roster.revokedInstanceIds.push(m.instanceId);
      }
      continue;
    }
    if (
      m.executionMode === 'subagent' &&
      m.activeSnapshotId &&
      (m.snapshotActiveTurn !== true || !m.activeTurnId || headSeq > Number(m.turnStartSeq || 0))
    ) {
      discardMemberActiveSnapshot(m);
    }
  }
  roster.schemaVersion = '2.4.2';
  if (fs.existsSync(path.join(boardDir, 'roster.json'))) {
    writeBoardRoster(boardDir, roster);
  }
  return true;
}

export function readAllMessages(boardDir) {
  return readMessageWindow(boardDir).messages;
}

export function extractMentions(text) {
  if (typeof text !== 'string' || !text) return [];
  const found = new Set();
  const re = /(?:^|[^a-zA-Z0-9._-])@([a-z0-9][a-z0-9_-]{0,23})\b/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    found.add(m[1].toLowerCase());
  }
  return [...found];
}

export function appendBoardMessageUnlocked(boardDir, meta, {
  agent,
  text,
  kind = 'post',
  target = '',
  roundId = '',
  roundStatus = '',
  interrupt = false,
} = {}) {
  const cleanText = String(text ?? '');
  const { head, needsLF } = boardMessageHead(boardDir);
  const nextSeq = Math.max(Number(meta.headSeq || 0), head) + 1;
  const mentions = target ? [target] : extractMentions(cleanText);
  const done = /(?:^|\s)\[done\]/i.test(cleanText);
  const escalate = /\[escalate\]/i.test(cleanText);
  const msg = {
    seq: nextSeq,
    agent: String(agent || 'coordinator'),
    text: cleanText,
    mentions,
    done,
    ...(escalate ? { escalate: true } : {}),
    ...(interrupt ? { interrupt: true } : {}),
    ...(kind && kind !== 'post' ? { kind } : {}),
    ...(String(roundId || '').trim() ? { roundId: String(roundId).trim() } : {}),
    ...(String(roundStatus || '').trim() ? { roundStatus: String(roundStatus).trim().toLowerCase() } : {}),
    time: new Date().toISOString(),
  };

  fs.mkdirSync(boardDir, { recursive: true });
  fs.appendFileSync(path.join(boardDir, 'messages.jsonl'), (needsLF ? '\n' : '') + JSON.stringify(msg) + '\n', 'utf8');
  meta.headSeq = nextSeq;
  meta.updatedAt = msg.time;
  atomicWriteJson(path.join(boardDir, 'meta.json'), meta);
  fs.writeFileSync(path.join(boardDir, 'wakeup.seq'), `${nextSeq}\n`, 'utf8');
  return msg;
}

export function messageWakesTarget(msg, targetRole, groupPrefix = null, mentionsOnly = true) {
  if (!isPlainObject(msg)) return false;
  const target = String(targetRole || 'coordinator').toLowerCase();
  if (String(msg.agent || '').toLowerCase() === target) return false;
  if (!mentionsOnly) return true;

  const mentions = Array.isArray(msg.mentions) ? msg.mentions.map((x) => String(x).toLowerCase()) : extractMentions(msg.text);
  // Experiment assignments name exactly one evaluator, never its group or shards.
  if (msg.kind === 'experiment' || msg.kind === 'score') return mentions.includes(target);
  if (mentions.includes(target) || mentions.includes('all')) return true;
  if (groupPrefix && mentions.includes(String(groupPrefix).toLowerCase())) return true;
  const shardBase = baseShardRole(target);
  if (shardBase && shardBase !== target && mentions.includes(shardBase)) return true;
  return false;
}

/**
 * v2.3 Outer-Loop milestone filter for the foreground `@user-liaison`: wakes only on messages addressing
 * `@user-liaison` / `@all`, `@coordinator` reports or `[done]` from `@res-controller`, and `[escalate]`,
 * `[WORKER_TURN_ERROR]`, `[CONVERGENCE_REQUIRED]` interrupts — never on internal worker-to-worker chatter.
 */
export function isLiaisonMilestoneMessage(msg) {
  if (!isPlainObject(msg)) return false;
  const agent = String(msg.agent || '').toLowerCase();
  if (agent === USER_LIAISON_NAME) return false;
  const text = String(msg.text || '');
  const mentions = Array.isArray(msg.mentions) ? msg.mentions.map((x) => String(x).toLowerCase()) : extractMentions(text);
  if (mentions.includes(USER_LIAISON_NAME) || mentions.includes('all')) return true;
  if (msg.escalate === true || /\[(?:escalate|WORKER_TURN_ERROR|CONVERGENCE_REQUIRED)\]/i.test(text)) return true;
  if (
    agent === CLUSTER_CONTROLLER_NAME &&
    (mentions.includes('coordinator') ||
      msg.done === true ||
      /\[done\]/i.test(text) ||
      /\bMILESTONE_READY\b/i.test(text))
  ) {
    return true;
  }
  return false;
}

export function queryBoardMessagesOrStatus({ boardDir, since, limit = 20, seqs, status = false, target = '' } = {}) {
  const meta = readBoardMeta(boardDir);
  const maxLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 20)));
  const hasSeqs = seqs !== undefined && seqs !== null && seqs !== '';
  const hasSince = since !== undefined && since !== null && since !== '';
  const role = String(target || '').replace(/^@/, '').trim().toLowerCase();
  const { messages: rows, head: lastSeq } = readMessageWindow(boardDir,
    status || hasSeqs ? {} : { since: hasSince ? Number(since) : undefined, limit: role ? Infinity : maxLimit, tail: !hasSince });
  let allMsgs = rows;
  if (!status && role) {
    const group = readBoardRoster(boardDir).members[role]?.groupPrefix;
    allMsgs = rows.filter(m => messageWakesTarget(m, role, group));
    if (!hasSeqs) allMsgs = hasSince ? allMsgs.slice(0, maxLimit) : allMsgs.slice(-maxLimit);
  }
  const head = lastSeq || Number(meta.headSeq || 0);

  if (Boolean(status)) {
    const roster = readBoardRoster(boardDir);
    const members = Object.values(roster.members).map((m) => {
      const lastPost = allMsgs.findLast((msg) => msg.agent === m.name) || null;
      return {
        name: m.name,
        state: m.state,
        runner: m.runner,
        model: m.model || m.runner,
        parkedSince: m.parkedSince ?? m.lastReadSeq ?? 0,
        lastPost: lastPost ? { seq: lastPost.seq, time: lastPost.time, text: lastPost.text.slice(0, 160) } : null,
      };
    });
    return { roster: members, head };
  }

  if (hasSeqs) {
    const rawArr = Array.isArray(seqs)
      ? seqs
      : String(seqs)
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    const wanted = new Set(rawArr.map(Number).filter((n) => Number.isInteger(n) && n > 0));
    return { messages: allMsgs.filter((m) => wanted.has(Number(m.seq))), head };
  }

  return { messages: allMsgs, head };
}

/**
 * P1 Terminated & Stale Credential Gate: rejects late posts from killed/stopped/revoked members
 * BEFORE running any snapshot rollback or modifying the board.
 */
export function validateMemberPostCredentialsUnlocked({
  mainRoot,
  sender,
  member,
  roster,
  reqInstanceId = '',
  reqTurnId = '',
  slug = pluginSlug(),
  diagnosticModule = 'plugin/hooks/swarm-mcp-server.mjs:handlePostMessage',
}) {
  const revokedIds = Array.isArray(roster?.revokedInstanceIds) ? roster.revokedInstanceIds : [];
  const rejectLateWorkerPost = (rejCode, rejError) => {
    recordSwarmDiagnosticIncident(mainRoot, {
      dimension: 'D4',
      severity: 'P1',
      code: 'LATE_POST_FROM_TERMINATED_WORKER',
      role: sender,
      module: diagnosticModule,
      humanSummary: `已终止或凭据过期的成员 @${sender} 试图发迟到消息 (${rejCode})，已被安全拒止。`,
      detail: rejError,
      autoProtectionTaken: '已拦截迟到发帖并跳过快照回滚，保护当前工作区最新状态',
      slug,
    });
    return { ok: false, code: rejCode, sender, error: rejError };
  };

  if (reqInstanceId && revokedIds.includes(reqInstanceId)) {
    return rejectLateWorkerPost(
      'WORKER_TERMINATED',
      `WORKER_TERMINATED: Worker instance "${reqInstanceId}" ("@${sender}") was terminated and its credentials are revoked.`
    );
  }
  if (member && (member.state === 'killed' || member.state === 'stopped' || Boolean(member.credentialRevokedAt))) {
    return rejectLateWorkerPost(
      'WORKER_TERMINATED',
      `WORKER_TERMINATED: Worker "@${sender}" is ${member.state} and cannot post late messages or trigger workspace rollbacks.`
    );
  }
  if (reqInstanceId && member && member.instanceId && reqInstanceId !== member.instanceId) {
    return rejectLateWorkerPost(
      'STALE_WORKER_CREDENTIAL',
      `STALE_WORKER_CREDENTIAL: Worker "@${sender}" instanceId "${reqInstanceId}" does not match active instance "${member.instanceId}".`
    );
  }
  if (reqTurnId && member && member.activeTurnId && reqTurnId !== member.activeTurnId) {
    return rejectLateWorkerPost(
      'STALE_WORKER_CREDENTIAL',
      `STALE_WORKER_CREDENTIAL: Worker "@${sender}" turnId "${reqTurnId}" does not match active turn "${member.activeTurnId}".`
    );
  }
  return null;
}

export function isOuterIdentityName(roleStr) {
  return roleStr === 'coordinator' || roleStr === 'orchestrator' || roleStr === USER_LIAISON_NAME;
}

function readWorktreeIdentitySafe(targetCwd, slug) {
  try {
    return readWorktreeLink(path.resolve(targetCwd), slug);
  } catch {
    return { isWorktree: true, worker: 'corrupt-worktree', mainRoot: path.resolve(targetCwd) };
  }
}

/**
 * Resolves caller identity with Zero-Trust binding priority:
 *   1. Authenticated `EUREKA_SWARM_TURN_TOKEN` PID lease
 *   2. Isolated worker `worktree-link.json` (`cwd` or `process.cwd()`)
 *   3. Non-outer `EUREKA_SWARM_ROLE` env var
 *   4. Fallback `requestedCaller` / outer identity
 * Also reports whether ANY background worker signal or active CLI worker PID lease is present so
 * workers can NEVER escalate to `coordinator` / `orchestrator` / `user-liaison`.
 */
export function resolveSwarmCallerContext({ cwd, mainRoot, slug, requestedCaller = '' }) {
  const req = String(requestedCaller || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const envRole = String(process.env.EUREKA_SWARM_ROLE || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const workerModeCli = String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli';
  const swarmActiveFlag = String(process.env.EUREKA_SWARM_ACTIVE || '').trim() === '1';
  const rawTurnToken = String(process.env.EUREKA_SWARM_TURN_TOKEN || '').trim();
  const tokenLease = rawTurnToken ? resolveAuthenticatedCliWorkerLease(mainRoot, rawTurnToken, slug) : null;
  const wtCwd = readWorktreeIdentitySafe(cwd, slug);
  const wtProc = readWorktreeIdentitySafe(process.cwd(), slug);
  const activeCliWorker = findActiveWorkingCliWorker(mainRoot, slug);

  const boundWorker =
    (tokenLease && tokenLease.name ? String(tokenLease.name).trim().toLowerCase() : '') ||
    (wtCwd.isWorktree && wtCwd.worker ? String(wtCwd.worker).trim().toLowerCase() : '') ||
    (wtProc.isWorktree && wtProc.worker ? String(wtProc.worker).trim().toLowerCase() : '') ||
    (envRole && !isOuterIdentityName(envRole) ? envRole : '');

  const hasWorkerBoundarySignal =
    Boolean(boundWorker) ||
    workerModeCli ||
    swarmActiveFlag ||
    Boolean(rawTurnToken) ||
    wtCwd.isWorktree ||
    wtProc.isWorktree ||
    Boolean(activeCliWorker);

  const effectiveCaller =
    boundWorker ||
    req ||
    envRole ||
    (activeCliWorker ? String(activeCliWorker.name).trim().toLowerCase() : workerModeCli ? 'cli-worker' : 'coordinator');

  const isCoordinatorCaller =
    !hasWorkerBoundarySignal && (effectiveCaller === 'coordinator' || effectiveCaller === 'orchestrator');

  return {
    effectiveCaller,
    isCoordinatorCaller,
    boundWorker,
    workerModeCli,
    swarmActiveFlag,
    hasTurnToken: Boolean(rawTurnToken),
    wtCwd,
    wtProc,
    activeCliWorker,
    hasWorkerBoundarySignal,
  };
}

export function assertOuterAuthorityOrThrow(actionLabel, callerCtx) {
  if (callerCtx.workerModeCli) {
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Background CLI swarm workers cannot execute "${actionLabel}" (caller "@${callerCtx.effectiveCaller}").`
    );
  }
  if (callerCtx.boundWorker) {
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Worker "@${callerCtx.boundWorker}" is forbidden from executing outer-loop/liaison action "${actionLabel}".`
    );
  }
  if (callerCtx.wtCwd.isWorktree || callerCtx.wtProc.isWorktree) {
    const wtOwner = callerCtx.wtCwd.worker || callerCtx.wtProc.worker || 'worktree-worker';
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Isolated worker worktree ("@${wtOwner}") cannot execute outer-loop/liaison action "${actionLabel}".`
    );
  }
  if (callerCtx.swarmActiveFlag || callerCtx.hasTurnToken) {
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Active background worker environment cannot execute outer-loop/liaison action "${actionLabel}".`
    );
  }
  if (callerCtx.activeCliWorker) {
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Outer-loop/liaison action "${actionLabel}" rejected while background CLI worker "@${callerCtx.activeCliWorker.name}" (pid=${callerCtx.activeCliWorker.pid}) is actively executing a turn.`
    );
  }
  if (!isOuterIdentityName(callerCtx.effectiveCaller)) {
    throw makeError(
      'FORBIDDEN_SWARM_ACTION',
      `Only the foreground @${USER_LIAISON_NAME} / coordinator may execute "${actionLabel}" (caller "@${callerCtx.effectiveCaller}").`
    );
  }
}

// ============================================================================
// High-Cohesion Board Store Transactions & Wait-Queue Probes
// ============================================================================

export function recordSwarmBugReportAction({ mainRoot, slug, name, effectiveCaller, severity, message, brief, note }) {
  const bugSummary = String(message || '').trim() || String(brief || '').trim() || String(note || '').trim();
  if (!bugSummary) {
    throw makeError('MISSING_BUG_MESSAGE', 'swarm "report_bug" requires a non-empty "message" (or "brief").');
  }
  const reporter = String(name || effectiveCaller || USER_LIAISON_NAME)
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  const rec = recordSwarmDiagnosticIncident(mainRoot, {
    dimension: 'D8',
    severity: String(severity || 'P1').trim().toUpperCase(),
    code: 'AGENT_REPORTED_SWARM_BUG',
    role: reporter,
    module: 'swarm:report_bug',
    humanSummary: bugSummary,
    detail: bugSummary,
    autoProtectionTaken: '已登记 Agent 主动上报的 Swarm 架构异常并生成双端脱敏修复工单',
    forceCreateLocal: true,
    slug,
  });
  return {
    ok: true,
    action: 'report_bug',
    incident: rec?.incident || null,
    projectReportPath: rec?.projectReportPath || null,
    globalReportPath: rec?.globalReportPath || null,
  };
}

export function setBoardClusterHandover({ boardDir, active, note }) {
  const reactivate = active === true || /^(?:true|1|yes)$/i.test(String(active ?? ''));
  const cleanNote = String(note || '').trim().slice(0, 500);
  return withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    meta.clusterLeaseActive = reactivate;
    if (reactivate) {
      meta.manualLeaseOverride = true;
      delete meta.manualHandover;
    } else {
      delete meta.manualLeaseOverride;
      meta.manualHandover = true;
    }
    delete meta.leaseReleasedReason;
    meta.clusterController = CLUSTER_CONTROLLER_NAME;
    meta.leaseUpdatedAt = new Date().toISOString();
    if (cleanNote) meta.handoverNote = cleanNote;
    else delete meta.handoverNote;
    meta.updatedAt = meta.leaseUpdatedAt;
    atomicWriteJson(path.join(boardDir, 'meta.json'), meta);
    return {
      ok: true,
      action: 'handover',
      clusterLeaseActive: reactivate,
      controller: CLUSTER_CONTROLLER_NAME,
      note: cleanNote,
      directEditAllowed: !reactivate,
    };
  });
}

export function setBoardSwarmTitle({ boardDir, title, slug }) {
  const cleanTitle = String(title || '').trim();
  return withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    meta.title = cleanTitle;
    meta.updatedAt = new Date().toISOString();
    atomicWriteJson(path.join(boardDir, 'meta.json'), meta);
    return {
      ok: true,
      action: 'title',
      title: cleanTitle,
      swarmId: meta.swarmId,
      open_board: `[Eureka Swarm Board] .${slug}/board/messages.jsonl`,
    };
  });
}

export function buildBoardStatusSnapshotUnlocked({ mainRoot, boardDir, slug, availableCli, executionMode }) {
  const meta = readBoardMeta(boardDir);
  const roster = readBoardRoster(boardDir);
  migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug });
  const projState = readProjectConfig(mainRoot, slug);
  const interactionMode =
    projState.exists && !projState.corrupt ? projState.project.interactionMode || 'autonomous' : null;
  const retroMode =
    projState.exists && !projState.corrupt ? resolveEffectiveRetroMode(projState.project) : null;
  const pendingUserDecision =
    projState.exists && !projState.corrupt && isUserDecisionPending(projState.project)
      ? projState.project.pendingUserDecision
      : null;
  const pendingRetroApproval =
    projState.exists && !projState.corrupt && isRetroApprovalPending(projState.project)
      ? projState.project.pendingRetroApproval
      : null;
  const members = Object.values(roster.members).map((m) => ({
    name: m.name,
    state: m.state,
    runner: m.runner,
    model: m.model || m.runner,
    executionMode: m.executionMode,
    workspace: m.workspace,
    cwd: m.cwd,
    pid: m.pid || null,
    lastReadSeq: m.lastReadSeq ?? 0,
    ...(m.activeTurnId && m.executionMode === 'subagent' ? { turnId: m.activeTurnId } : {}),
  }));
  return {
    ok: true,
    action: 'status',
    swarmId: meta.swarmId,
    title: meta.title || '',
    head: meta.headSeq || 0,
    executionMode: availableCli.length > 0 && executionMode !== 'subagent' ? 'cli' : 'subagent',
    availableRunners: availableCli,
    interactionMode,
    retroMode,
    userDecisionRequired: Boolean(pendingUserDecision),
    pendingUserDecision,
    retroApprovalRequired: Boolean(pendingRetroApproval),
    pendingRetroApproval,
    clusterLeaseActive: meta.clusterLeaseActive === true,
    clusterController: meta.clusterController || null,
    reactorPaused: meta.reactorPaused === true,
    open_board: `[Eureka Swarm Board] .${slug}/board/messages.jsonl`,
    members,
  };
}

export function revokeAndMarkMemberKilledUnlocked({ roster, member, nowIso = new Date().toISOString() }) {
  if (member.instanceId) {
    if (!Array.isArray(roster.revokedInstanceIds)) roster.revokedInstanceIds = [];
    if (!roster.revokedInstanceIds.includes(member.instanceId)) {
      roster.revokedInstanceIds.push(member.instanceId);
    }
  }
  discardMemberActiveSnapshot(member);
  member.state = 'killed';
  member.pid = null;
  member.cliSessionId = null;
  member.worktreePath = null;
  member.credentialRevokedAt = nowIso;
  member.updatedAt = nowIso;
}

export function maybeReleaseLeaseOnClosingDoneUnlocked({ boardDir, meta, roster, msg, sender }) {
  if (
    meta.clusterLeaseActive === true &&
    msg.done === true &&
    Array.isArray(msg.mentions) &&
    msg.mentions.length === 0 &&
    (sender === 'coordinator' ||
      sender === 'orchestrator' ||
      sender === USER_LIAISON_NAME ||
      sender === CLUSTER_CONTROLLER_NAME) &&
    !Object.values(roster.members).some((m) => isPlainObject(m) && m.state === 'working')
  ) {
    meta.clusterLeaseActive = false;
    delete meta.manualLeaseOverride;
    meta.leaseReleasedReason = 'closing_done';
    meta.leaseUpdatedAt = msg.time;
    meta.updatedAt = msg.time;
    clearReactorPauseUnlocked(meta);
    atomicWriteJson(path.join(boardDir, 'meta.json'), meta);
  }
}

export function recordInlinePostBugReports({ mainRoot, slug, sender, seq, msgText }) {
  for (const bugSummary of extractInlineSwarmBugReports(msgText)) {
    recordSwarmDiagnosticIncident(mainRoot, {
      dimension: 'D8',
      severity: 'P1',
      code: 'AGENT_REPORTED_SWARM_BUG',
      role: sender,
      module: 'post_message:inline-tag',
      humanSummary: bugSummary,
      detail: `seq=#${seq} sender=@${sender} summary=${bugSummary}`,
      autoProtectionTaken: '已从看板消息自动提取 [swarm-bug] 吹哨标签并生成修复工单，原消息正常投递',
      forceCreateLocal: true,
      slug,
    });
  }
}

export function probeSwarmWaitGovernanceInterrupt({ mainRoot, boardDir, slug, caller, milestoneMode, sinceNum }) {
  if (caller !== 'coordinator' && caller !== 'orchestrator' && !milestoneMode) return null;
  const projState = readProjectConfig(mainRoot, slug);
  if (!projState.exists || projState.corrupt) return null;

  const visibleMessages = (msgs) => (milestoneMode ? msgs.filter(isLiaisonMilestoneMessage) : msgs);
  const milestoneExtras = (msgs) =>
    milestoneMode ? { milestoneOnly: true, internalMessageCount: msgs.length - visibleMessages(msgs).length } : {};

  if (isUserDecisionPending(projState.project)) {
    const pending = projState.project.pendingUserDecision;
    const briefAbs = path.join(mainRoot, 'work', 'plan', 'DECISION_BRIEF.md');
    let decisionBrief = null;
    try {
      if (fs.existsSync(briefAbs) && !fs.lstatSync(briefAbs).isSymbolicLink()) {
        decisionBrief = fs.readFileSync(briefAbs, 'utf8');
      }
    } catch {
      decisionBrief = null;
    }
    const { messages: after, head } = readMessageWindow(boardDir, { since: sinceNum });
    return {
      woke: true,
      userDecisionRequired: true,
      interactionMode: projState.project.interactionMode || 'interactive',
      pendingUserDecision: pending,
      decisionBrief,
      messages: visibleMessages(after),
      head,
      ...milestoneExtras(after),
    };
  }

  if (isRetroApprovalPending(projState.project)) {
    const pending = projState.project.pendingRetroApproval;
    const reportAbs = path.join(mainRoot, 'work', 'plan', 'RETRO_REPORT.md');
    let retroReport = null;
    try {
      if (fs.existsSync(reportAbs) && !fs.lstatSync(reportAbs).isSymbolicLink()) {
        retroReport = fs.readFileSync(reportAbs, 'utf8');
      }
    } catch {
      retroReport = null;
    }
    const { messages: after, head } = readMessageWindow(boardDir, { since: sinceNum });
    return {
      woke: true,
      retroApprovalRequired: true,
      retroMode: resolveEffectiveRetroMode(projState.project),
      pendingRetroApproval: pending,
      retroReport,
      messages: visibleMessages(after),
      head,
      ...milestoneExtras(after),
    };
  }

  if (!milestoneMode || !isKickoffApprovalPending(projState.project)) return null;
  const portfolioAbs = path.join(mainRoot, 'work', 'PORTFOLIO.md');
  let portfolio = null;
  try {
    const st = fs.lstatSync(portfolioAbs);
    if (st.isSymbolicLink() || !st.isFile() || st.size === 0) return null;
    portfolio = fs.readFileSync(portfolioAbs, 'utf8');
  } catch {
    return null;
  }
  const { messages: after, head } = readMessageWindow(boardDir, { since: sinceNum });
  const signal = after.some((m) => {
    if (String(m.agent || '').toLowerCase() === USER_LIAISON_NAME) return false;
    const mentions = Array.isArray(m.mentions) ? m.mentions.map((x) => String(x).toLowerCase()) : extractMentions(m.text);
    return /KICKOFF_READY/.test(String(m.text || '')) || mentions.includes(USER_LIAISON_NAME);
  });
  if (!signal) return null;
  return {
    woke: true,
    kickoffReady: true,
    portfolioPath: 'work/PORTFOLIO.md',
    portfolio,
    messages: visibleMessages(after),
    head,
    ...milestoneExtras(after),
  };
}

export function probeSwarmWaitBoardHit({ boardDir, caller, milestoneMode, mentionsOnly, sinceNum }) {
  const visibleMessages = (msgs) => (milestoneMode ? msgs.filter(isLiaisonMilestoneMessage) : msgs);
  const milestoneExtras = (msgs) =>
    milestoneMode ? { milestoneOnly: true, internalMessageCount: msgs.length - visibleMessages(msgs).length } : {};
  const { messages: after, head } = readMessageWindow(boardDir, { since: sinceNum });
  if (after.length === 0) return { hit: false, messages: [], head, extras: milestoneExtras(after) };

  if (milestoneMode) {
    const visible = visibleMessages(after);
    return { hit: visible.length > 0, messages: visible, head, extras: milestoneExtras(after) };
  }
  const roster = readBoardRoster(boardDir);
  const groupPrefix = roster.members[caller]?.groupPrefix || null;
  const matching = after.filter((m) => messageWakesTarget(m, caller, groupPrefix, mentionsOnly));
  return { hit: matching.length > 0, messages: mentionsOnly ? matching : after, head, extras: {} };
}

export function parkCliWorkerWaitState({ boardDir, caller, sinceNum, head }) {
  withBoardLock(boardDir, () => {
    const roster = readBoardRoster(boardDir);
    if (roster.members[caller]) {
      roster.members[caller].parkedSince = sinceNum;
      roster.members[caller].lastReadSeq = Math.max(Number(roster.members[caller].lastReadSeq || 0), sinceNum);
      writeBoardRoster(boardDir, roster);
    }
  });
  return {
    messages: [],
    head,
    woke: false,
    parked: true,
    instruction: 'Unread queue is empty. End your turn now; the Swarm Reactor will resume you on the next @mention.',
  };
}


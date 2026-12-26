/**
 * Session-Sticky Swarm Auto-Recall & Live Pending-Gate Context Engine (`lib-sticky-session.mjs` v2.4.0).
 *
 * Single-responsibility domain module (zero external npm dependencies, Node.js >= 20):
 *   1. Tracks per-conversation Eureka Research Swarm activation stamps in `<stateRoot>/sticky-sessions/`
 *      (keyed by SHA-256 of `<host>:<sessionKey>`, covering both `thread_id` and `session_id` aliases).
 *   2. Supports dual-channel activation:
 *      - Prompt activation when `$eureka-research-swarm` / `/eureka-research-swarm` is mentioned;
 *      - Tool/CLI fallback promotion (`promoteRecentWorkspaceStickySession`) when an implicit natural-language
 *        turn launches `swarm dispatch/talk/title/add` or `research-ledger-cli.mjs init`.
 *   3. Inspects live workspace research state (`AWAITING_USER_DECISION`, `KICKOFF_PENDING`,
 *      `AWAITING_RETRO_APPROVAL`, `CLUSTER_ACTIVE`, `PROJECT_IDLE`) in <2ms so follow-up turns without `$e`
 *      (e.g. replying `"选 B"` or starting Topic 2 or resuming after context compaction) automatically receive
 *      a concise <=7-line `@user-liaison` reminder with exact pending gate IDs while keeping Step 0 Triage.
 *   4. Enforces 4 non-intrusion guardrails: `<1ms` silent no-op on ordinary coding sessions, background worker
 *      process isolation, automatic per-turn yield to foreign swarms (`$gstack`, `/gstack-swarm`), and explicit
 *      natural-language opt-out (`"退出科研 swarm"` / `"eureka sticky off"`).
 */
import { promptControl } from './lib-control-channel.mjs';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildCanonicalCoordinatesLockLines } from './lib-canonical-paths.mjs';
import { DECISION_BRIEF_REL_PATH, isKickoffApprovalPending, isUserDecisionPending } from './lib-decision-gate.mjs';
import { extractPromptHookContext, normalizeAgentTypeToRole, normalizeHostDialect } from './lib-hook-adapter.mjs';
import { RETRO_REPORT_REL_PATH, isRetroApprovalPending } from './lib-retro-curator.mjs';
import {
  atomicWriteJson,
  homeDir,
  inspectTranscriptSubagentIdentity,
  isPlainObject,
  isSwarmClusterLeaseActive,
  pluginRoot,
  pluginSlug,
  readProjectConfig,
  readWorktreeLink,
  stateRoot,
} from './lib-swarm-scope.mjs';
import {
  checkRemoteUpdateFast,
  consumePendingUpgradeHandoff,
  peekPendingUpgradeHandoff,
} from './lib-self-update.mjs';
import { peekUnreadDiagnosticsSummary } from './lib-swarm-diagnostics.mjs';

export const STICKY_RECENT_CWD_TTL_MS = 15 * 60 * 1000;
export const STICKY_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_STICKY_FILES = 256;

function toPosix(p) {
  return String(p || '').replace(/\\/g, '/');
}

function sha256Short(input) {
  return crypto.createHash('sha256').update(String(input || ''), 'utf8').digest('hex').slice(0, 32);
}

function normalizePathKey(absPath) {
  const resolved = path.resolve(String(absPath || process.cwd()));
  let real = resolved;
  try {
    real = fs.realpathSync(resolved);
  } catch {
    real = resolved;
  }
  const posix = toPosix(real).replace(/\/+$/, '');
  return process.platform === 'win32' ? posix.toLowerCase() : posix;
}

function sanitizeInlineSummary(raw, maxLen = 110) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 3)}...` : cleaned;
}

function readJsonSafeNonSymlink(filePath) {
  try {
    const lst = fs.lstatSync(filePath);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function stickySessionsRootDir({ env = process.env, slug = pluginSlug() } = {}) {
  const custom = typeof env?.EUREKA_STICKY_SESSIONS_DIR === 'string' ? env.EUREKA_STICKY_SESSIONS_DIR.trim() : '';
  const base = custom
    ? path.resolve(custom)
    : env?.SWARM_STATE_ROOT
      ? path.join(path.resolve(env.SWARM_STATE_ROOT), 'sticky-sessions')
      : env?.PLUGIN_DATA
        ? path.join(path.resolve(env.PLUGIN_DATA), 'sticky-sessions')
        : path.join(stateRoot(), 'sticky-sessions');
  void slug;
  try {
    const st = fs.lstatSync(base);
    if (st.isSymbolicLink()) {
      const e = new Error(`SYMLINK_FORBIDDEN_IN_STICKY_STORE: "${base}" cannot be a symbolic link.`);
      e.code = 'SYMLINK_FORBIDDEN_IN_STICKY_STORE';
      throw e;
    }
  } catch (err) {
    if (err && err.code === 'SYMLINK_FORBIDDEN_IN_STICKY_STORE') throw err;
  }
  fs.mkdirSync(base, { recursive: true });
  return base;
}

function stickySessionFilePath(rootDir, host, sessionKey) {
  const dialect = normalizeHostDialect(host) || 'antigravity';
  const digest = sha256Short(`${dialect}:${String(sessionKey || '').trim()}`);
  return path.join(rootDir, `${dialect}-${digest}.json`);
}

function recentCwdFilePath(rootDir, cwd) {
  const recDir = path.join(rootDir, '_recent-cwd');
  fs.mkdirSync(recDir, { recursive: true });
  return path.join(recDir, `${sha256Short(normalizePathKey(cwd))}.json`);
}

function pruneStaleStickyFilesOpportunistic(rootDir, nowMs = Date.now()) {
  try {
    const entries = fs
      .readdirSync(rootDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.json'));
    if (entries.length <= MAX_STICKY_FILES) return;
    const withStat = [];
    for (const entry of entries) {
      const full = path.join(rootDir, entry.name);
      try {
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        if (nowMs - st.mtimeMs > STICKY_SESSION_MAX_AGE_MS) {
          fs.unlinkSync(full);
          continue;
        }
        withStat.push({ full, mtimeMs: st.mtimeMs });
      } catch {
        /* ignore */
      }
    }
    if (withStat.length > MAX_STICKY_FILES) {
      withStat.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const excess = withStat.length - MAX_STICKY_FILES;
      for (let i = 0; i < excess; i++) {
        try {
          fs.unlinkSync(withStat[i].full);
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* best-effort cleanup */
  }
}

export function isInternalOrSystemPrompt(prompt, slug = pluginSlug()) {
  const t = String(prompt || '').trim();
  if (!t) return false;
  if (
    t.startsWith('<SYSTEM_MESSAGE>') ||
    t.includes('<cross-session-message') ||
    t.includes('<agent-message') ||
    t.includes('<teammate-message')
  ) {
    return true;
  }
  const normSlug = String(slug || 'eureka-research-swarm').trim().toLowerCase();
  if (t.toLowerCase().includes(`[swarm:${normSlug}]`) && /\byou are @[a-z0-9][a-z0-9_-]*/i.test(t)) {
    return true;
  }
  return false;
}

export function detectStickyOptOut(prompt, slug = pluginSlug()) {
  const t = String(prompt || '').trim();
  if (!t) return false;
  const escapedSlug = String(slug || 'eureka-research-swarm').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cnOptOutRe = new RegExp(
    `(?:退出|关闭|停用|取消|结束|不用|别用|停止(?:使用)?)\\s*(?:本轮|当前)?\\s*(?:科研\\s*swarm|[$/]?${escapedSlug}|[$/]?eureka(?:\\s+swarm)?)`,
    'i'
  );
  if (cnOptOutRe.test(t)) return true;
  const enOptOutRe = new RegExp(
    `\\b(?:quit|exit|disable|deactivate|stop\\s+using|turn\\s+off)\\s+(?:the\\s+)?(?:[$/]?${escapedSlug}|eureka\\s+swarm|research\\s+swarm)\\b`,
    'i'
  );
  if (enOptOutRe.test(t)) return true;
  if (new RegExp(`\\b(?:${escapedSlug}|eureka)\\s+sticky\\s+off\\b`, 'i').test(t)) return true;
  return false;
}

export function detectExplicitEurekaActivation(prompt, slug = pluginSlug()) {
  const t = String(prompt || '').trim();
  if (!t) return false;
  if (isInternalOrSystemPrompt(t, slug)) return false;
  if (detectStickyOptOut(t, slug)) return false;
  const escapedSlug = String(slug || 'eureka-research-swarm').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Match `$eureka-research-swarm`, `/eureka-research-swarm`, `/eureka-research-swarm:swarm`, or standalone slug token
  const prefixInvokeRe = new RegExp(`(?:^|[\\s([{"'“‘])[$/]${escapedSlug}(?:[:/\\s)\\]}.,"'”’!?]|$)`, 'i');
  if (prefixInvokeRe.test(t)) return true;
  const wordTokenRe = new RegExp(`(?:^|[^a-z0-9_-])${escapedSlug}(?:$|[^a-z0-9_-])`, 'i');
  return wordTokenRe.test(t);
}

export function detectForeignSwarmYield(prompt, slug = pluginSlug()) {
  const t = String(prompt || '').trim();
  if (!t) return false;
  if (detectExplicitEurekaActivation(t, slug)) return false;
  if (/(?:^|[\s([{"'“‘])[$/]gstack(?:-[a-z0-9-]+)?\b/i.test(t)) return true;
  if (/(?:使用|启动|调用|切换到?)\s*gstack(?:-swarm)?\b/i.test(t)) return true;
  const slashSwarmMatch = /(?:^|\s)\/swarm\b[^\n]{0,100}?\b([a-z0-9][a-z0-9-]*-swarm)\b/i.exec(t);
  if (slashSwarmMatch && slashSwarmMatch[1].toLowerCase() !== String(slug || '').toLowerCase()) {
    return true;
  }
  return false;
}

export function isStickyBackgroundWorker({
  env = process.env,
  cwd = process.cwd(),
  agentType = '',
  transcriptPath = '',
  payload = null,
  prompt = '',
  slug = pluginSlug(),
} = {}) {
  if (String(env?.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli') return true;
  if (String(env?.EUREKA_SWARM_TURN_TOKEN || '').trim().length > 0) return true;
  const envRole = String(env?.EUREKA_SWARM_ROLE || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (envRole && envRole !== 'coordinator' && envRole !== 'orchestrator' && envRole !== 'user-liaison') return true;
  if (agentType && normalizeAgentTypeToRole(agentType, slug).role) return true;
  if (isPlainObject(payload) && (payload.parent_thread_id || payload.parent_session_id || payload.subagent_type)) {
    return true;
  }
  if (transcriptPath) {
    const subInfo = inspectTranscriptSubagentIdentity(transcriptPath, slug);
    if (subInfo.isSubagent || subInfo.role) return true;
  }
  if (prompt && isInternalOrSystemPrompt(prompt, slug)) {
    const normSlug = String(slug || 'eureka-research-swarm').trim().toLowerCase();
    if (String(prompt).toLowerCase().includes(`[swarm:${normSlug}]`)) return true;
  }
  try {
    if (readWorktreeLink(path.resolve(cwd), slug).isWorktree) return true;
  } catch {
    return false;
  }
  return false;
}

export function readStickySession(host, sessionKeys = [], { env = process.env, slug = pluginSlug(), nowMs = Date.now() } = {}) {
  const keys = [...new Set((Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys]).map((k) => String(k || '').trim()).filter(Boolean))];
  if (keys.length === 0) return null;
  let rootDir;
  try {
    rootDir = stickySessionsRootDir({ env, slug });
  } catch {
    return null;
  }
  for (const key of keys) {
    const file = stickySessionFilePath(rootDir, host, key);
    const rec = readJsonSafeNonSymlink(file);
    if (!rec) continue;
    const updatedMs = Date.parse(String(rec.updatedAt || rec.activatedAt || ''));
    if (Number.isFinite(updatedMs) && nowMs - updatedMs > STICKY_SESSION_MAX_AGE_MS) {
      continue;
    }
    return rec;
  }
  return null;
}

export function writeStickySession(
  host,
  sessionKeys = [],
  record = {},
  { env = process.env, slug = pluginSlug(), nowMs = Date.now() } = {}
) {
  const dialect = normalizeHostDialect(host) || 'antigravity';
  const keys = [...new Set((Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys]).map((k) => String(k || '').trim()).filter(Boolean))];
  if (keys.length === 0) return null;
  const rootDir = stickySessionsRootDir({ env, slug });
  const isoNow = new Date(nowMs).toISOString();
  const payload = {
    schemaVersion: 1,
    host: dialect,
    primarySessionHash: sha256Short(`${dialect}:${keys[0]}`),
    aliasCount: keys.length,
    active: Boolean(record.active),
    activatedBy: String(record.activatedBy || 'prompt'),
    activatedAt: String(record.activatedAt || isoNow),
    updatedAt: isoNow,
    ...(record.deactivatedAt ? { deactivatedAt: String(record.deactivatedAt) } : {}),
    ...(record.cwd ? { cwd: toPosix(path.resolve(String(record.cwd))) } : {}),
    ...(record.lastPromptedRemoteCommit
      ? { lastPromptedRemoteCommit: String(record.lastPromptedRemoteCommit).trim().toLowerCase() }
      : {}),
  };
  for (const key of keys) {
    atomicWriteJson(stickySessionFilePath(rootDir, dialect, key), payload);
  }
  pruneStaleStickyFilesOpportunistic(rootDir, nowMs);
  return payload;
}

export function recordRecentPromptSession({
  host,
  sessionKeys = [],
  cwd = process.cwd(),
  env = process.env,
  slug = pluginSlug(),
  nowMs = Date.now(),
} = {}) {
  const dialect = normalizeHostDialect(host) || 'antigravity';
  const keys = [...new Set((Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys]).map((k) => String(k || '').trim()).filter(Boolean))];
  if (keys.length === 0) return null;
  const rootDir = stickySessionsRootDir({ env, slug });
  const recPath = recentCwdFilePath(rootDir, cwd);
  const rec = {
    schemaVersion: 1,
    host: dialect,
    sessionKeys: keys.slice(0, 4),
    cwd: toPosix(path.resolve(cwd)),
    recordedAtMs: nowMs,
    recordedAt: new Date(nowMs).toISOString(),
  };
  atomicWriteJson(recPath, rec);
  return rec;
}

/**
 * Promotes the most recent foreground prompt session in `cwd` (within 15m TTL) into an active sticky
 * session when `swarm dispatch/talk/title/add` or `research-ledger-cli.mjs init` runs implicitly.
 */
export function promoteRecentWorkspaceStickySession(
  cwd = process.cwd(),
  { source = 'tool', env = process.env, slug = pluginSlug(), nowMs = Date.now() } = {}
) {
  try {
    if (isStickyBackgroundWorker({ env, cwd, slug })) return { promoted: false, reason: 'background-worker' };
    const rootDir = stickySessionsRootDir({ env, slug });
    let promoted = false;

    const envSession = typeof env?.EUREKA_SWARM_SESSION_ID === 'string' ? env.EUREKA_SWARM_SESSION_ID.trim() : '';
    const envHost = normalizeHostDialect(env?.EUREKA_HOST_CLI || env?.EUREKA_HOST || '') || 'codex';
    if (envSession) {
      const prev = readStickySession(envHost, [envSession], { env, slug, nowMs });
      writeStickySession(
        envHost,
        [envSession],
        {
          active: true,
          activatedBy: prev?.activatedBy || source,
          activatedAt: prev?.activatedAt || new Date(nowMs).toISOString(),
          cwd,
        },
        { env, slug, nowMs }
      );
      promoted = true;
    }

    const rec = readJsonSafeNonSymlink(recentCwdFilePath(rootDir, cwd));
    if (rec && Array.isArray(rec.sessionKeys) && rec.sessionKeys.length > 0) {
      const age = nowMs - Number(rec.recordedAtMs || 0);
      if (age >= 0 && age <= STICKY_RECENT_CWD_TTL_MS) {
        const host = normalizeHostDialect(rec.host) || envHost;
        const prev = readStickySession(host, rec.sessionKeys, { env, slug, nowMs });
        writeStickySession(
          host,
          rec.sessionKeys,
          {
            active: true,
            activatedBy: prev?.activatedBy || source,
            activatedAt: prev?.activatedAt || new Date(nowMs).toISOString(),
            cwd,
          },
          { env, slug, nowMs }
        );
        promoted = true;
      }
    }
    return { promoted };
  } catch {
    return { promoted: false, reason: 'error' };
  }
}

function findNearestEurekaProjectRoot(startCwd, slug = pluginSlug()) {
  const stopTmp = path.resolve(os.tmpdir());
  const stopHome = path.resolve(homeDir());
  let cur = path.resolve(startCwd || process.cwd());
  for (let depth = 0; depth < 6; depth++) {
    const ctrlDir = path.join(cur, `.${slug}`);
    try {
      const st = fs.lstatSync(ctrlDir);
      if (st.isDirectory() && !st.isSymbolicLink()) {
        const hasProject = fs.existsSync(path.join(ctrlDir, 'project.json'));
        const hasBoard = fs.existsSync(path.join(ctrlDir, 'board', 'meta.json'));
        const isWt = fs.existsSync(path.join(ctrlDir, 'worktree-link.json'));
        if (!isWt && (hasProject || hasBoard)) {
          return cur;
        }
      }
    } catch {
      /* continue walking up */
    }
    const parent = path.dirname(cur);
    if (parent === cur || cur === stopTmp || cur === stopHome) break;
    cur = parent;
  }
  return null;
}

export function inspectWorkspaceResearchState(cwd = process.cwd(), slug = pluginSlug()) {
  const projectRoot = findNearestEurekaProjectRoot(cwd, slug);
  if (!projectRoot) {
    return {
      hasProject: false,
      projectRoot: null,
      phaseStatus: 'NO_PROJECT',
      hasActiveGateOrLease: false,
      clusterLeaseActive: false,
      decisionId: null,
      decisionKind: null,
      decisionSummary: '',
      activeTopic: '',
      interactionMode: 'interactive',
    };
  }

  let proj = null;
  try {
    const cfg = readProjectConfig(projectRoot, slug);
    if (cfg.exists && !cfg.corrupt && isPlainObject(cfg.project)) {
      proj = cfg.project;
    }
  } catch {
    proj = null;
  }

  let leaseActive = false;
  try {
    leaseActive = isSwarmClusterLeaseActive(projectRoot, slug);
  } catch {
    leaseActive = false;
  }

  let decisionPending = false;
  try {
    decisionPending = Boolean(proj && isUserDecisionPending(proj));
  } catch {
    decisionPending = false;
  }

  let kickoffPending = false;
  try {
    kickoffPending = Boolean(proj && isKickoffApprovalPending(proj));
  } catch {
    kickoffPending = false;
  }

  let retroPending = false;
  try {
    retroPending = Boolean(proj && isRetroApprovalPending(proj));
  } catch {
    retroPending = false;
  }

  const pendingObj = isPlainObject(proj?.pendingUserDecision) ? proj.pendingUserDecision : null;
  const decisionId =
    decisionPending && typeof pendingObj?.decisionId === 'string' && /^DEC-\d+$/i.test(pendingObj.decisionId.trim())
      ? pendingObj.decisionId.trim()
      : null;
  const decisionKind =
    decisionPending && typeof pendingObj?.kind === 'string' ? sanitizeInlineSummary(pendingObj.kind, 40) : null;
  const decisionSummary =
    decisionPending && typeof pendingObj?.title === 'string'
      ? sanitizeInlineSummary(pendingObj.title, 100)
      : decisionPending && typeof pendingObj?.summary === 'string'
        ? sanitizeInlineSummary(pendingObj.summary, 100)
        : '';

  let phaseStatus = 'NO_PROJECT';
  if (decisionPending) phaseStatus = 'AWAITING_USER_DECISION';
  else if (kickoffPending) phaseStatus = 'KICKOFF_PENDING';
  else if (retroPending) phaseStatus = 'AWAITING_RETRO_APPROVAL';
  else if (leaseActive) phaseStatus = 'CLUSTER_ACTIVE';
  else if (proj) phaseStatus = 'PROJECT_IDLE';

  const hasActiveGateOrLease =
    phaseStatus === 'AWAITING_USER_DECISION' ||
    phaseStatus === 'KICKOFF_PENDING' ||
    phaseStatus === 'AWAITING_RETRO_APPROVAL' ||
    phaseStatus === 'CLUSTER_ACTIVE';

  return {
    hasProject: Boolean(proj) || leaseActive,
    projectRoot,
    phaseStatus,
    hasActiveGateOrLease,
    clusterLeaseActive: leaseActive,
    decisionId,
    decisionKind,
    decisionSummary,
    activeTopic: typeof proj?.activeTopic === 'string' ? sanitizeInlineSummary(proj.activeTopic, 32) : '',
    interactionMode: proj?.interactionMode === 'autonomous' ? 'autonomous' : 'interactive',
  };
}

export function buildStickyAutoRecallMessage({
  slug = pluginSlug(),
  pluginDir = pluginRoot(),
  wsState,
} = {}) {
  const rootPosix = toPosix(path.resolve(pluginDir));
  const skillMdPath = `${rootPosix}/skills/${slug}/SKILL.md`;
  const ledgerCliPath = `${rootPosix}/hooks/research-ledger-cli.mjs`;
  const projDir = wsState?.projectRoot ? toPosix(wsState.projectRoot) : '.';
  const lines = [
    `[${slug} session auto-recall] This conversation has "${slug}" active as foreground @user-liaison (skill: "${skillMdPath}", MCP: "${slug}-board").`,
    `Even without "$${slug}" in the user's message, stay in @user-liaison role with Step 0 Smart Intent Triage (DIRECT_HANDLE quick Q&A/small edits yourself; route research follow-ups, approvals, or new research tasks through the swarm):`,
  ];

  switch (wsState?.phaseStatus) {
    case 'AWAITING_USER_DECISION': {
      const idFlag = wsState.decisionId ? ` --id ${wsState.decisionId}` : '';
      const label = wsState.decisionId
        ? `${wsState.decisionId}${wsState.decisionKind ? ` (${wsState.decisionKind})` : ''}`
        : 'PENDING_DECISION';
      const extra = wsState.decisionSummary ? ` — "${wsState.decisionSummary}"` : '';
      lines.push(
        `- LIVE GATE: AWAITING_USER_DECISION [${label}]${extra} (brief: "${DECISION_BRIEF_REL_PATH}").`,
        `- If the user is choosing/approving an option, run: node "${ledgerCliPath}" decision approve --cwd "${projDir}"${idFlag} --choice "<A|B|C|custom>" --note "<user note>" --json, then relay via swarm({ action: "talk", message: "..." }).`,
        `- If the user is asking a question or challenging an option first, do NOT approve yet — query @res-controller via swarm({ action: "talk" }) and report back.`
      );
      break;
    }
    case 'KICKOFF_PENDING':
      lines.push(
        `- LIVE GATE: KICKOFF_PENDING (brief: "work/PORTFOLIO.md" awaits user confirmation before Phase 1-3 experiments).`,
        `- If the user confirms kickoff, run: node "${ledgerCliPath}" kickoff approve --cwd "${projDir}" --note "<user note>" --json, then resume @res-controller via swarm({ action: "talk" }). If the user asks for revisions, relay via swarm({ action: "talk" }) without approving yet.`
      );
      break;
    case 'AWAITING_RETRO_APPROVAL':
      lines.push(
        `- LIVE GATE: AWAITING_RETRO_APPROVAL (proposal: "${RETRO_REPORT_REL_PATH}" awaits user wisdom curation choice A/B/C).`,
        `- When the user responds, apply their choice via: node "${ledgerCliPath}" retro apply --cwd "${projDir}" --choice <A|B|C> [--only-ids "..."] --note "<user note>" --json.`
      );
      break;
    case 'CLUSTER_ACTIVE':
      lines.push(
        `- LIVE STATE: CLUSTER_ACTIVE (@res-controller holds the work/** lease${wsState.activeTopic ? ` on topic ${wsState.activeTopic}` : ''}).`,
        `- Relay research steering, critiques, or status questions via swarm({ action: "talk", message: "..." }) (and swarm_wait({ milestone_only: true })); never hand-edit work/** unless the user explicitly asks you to take over via swarm({ action: "handover" }).`
      );
      break;
    default:
      lines.push(
        `- LIVE STATE: ${wsState?.phaseStatus === 'PROJECT_IDLE' ? 'PROJECT_IDLE (ready for follow-up or next topic)' : 'SESSION_READY'}.`,
        `- For fuzzy research ideas run REFINE_THEN_SWARM (1-2 turns + retro query); for systematic CS research or follow-up experiments read "${skillMdPath}" (if not in context) and delegate to @res-controller via swarm({ action: "dispatch" | "talk" }).`
      );
      break;
  }

  if (wsState?.hasProject && wsState?.projectRoot) {
    for (const coordLine of buildCanonicalCoordinatesLockLines(wsState.projectRoot, { slug })) {
      lines.push(coordLine);
    }
  }

  const unreadDiag = wsState?.projectRoot ? peekUnreadDiagnosticsSummary(wsState.projectRoot, { slug }) : null;
  if (unreadDiag && unreadDiag.hasHighPriority) {
    const mcpCliPath = `${rootPosix}/hooks/swarm-mcp-server.mjs`;
    lines.push(
      `- SWARM SELF-DIAGNOSTICS [${unreadDiag.highestSeverity} x${unreadDiag.unreadCount}]: Unread framework bug report at "${unreadDiag.projectReportRelPath}" (${unreadDiag.codes.join(', ')}). Mention its summary card at the end of your reply and run: node "${mcpCliPath}" diagnose ack --cwd "${projDir}" --json.`
    );
  }

  return lines.join('\n');
}

export function isExplicitContinueTurn(prompt) {
  const t = String(prompt || '').trim();
  if (!t || t.length > 64) return false;
  return /^(?:(?:\$|\/)?[a-z0-9-]+\s+)?(?:继续|接着(?:跑|做|继续|推进)?|continue|resume)(?:吧|呢|刚才的任务|刚才的科研任务|[!！.。~\s])*$/i.test(
    t
  );
}

export function buildUpgradeHandoffContext({
  slug = pluginSlug(),
  pluginDir = pluginRoot(),
  cwd = process.cwd(),
  wsState = null,
  handoff,
} = {}) {
  const rootPosix = toPosix(path.resolve(pluginDir));
  const skillMdPath = `${rootPosix}/skills/${slug}/SKILL.md`;
  const projDir = toPosix(wsState?.projectRoot || path.resolve(cwd));
  const toVer = handoff?.toVersion ? `v${String(handoff.toVersion).replace(/^v/i, '')}` : 'latest';
  const toSha = typeof handoff?.toCommit === 'string' && handoff.toCommit.length >= 7 ? handoff.toCommit.slice(0, 7) : '';
  const fromVer = handoff?.fromVersion ? `v${String(handoff.fromVersion).replace(/^v/i, '')}` : '';
  const fromSha =
    typeof handoff?.fromCommit === 'string' && handoff.fromCommit.length >= 7 ? handoff.fromCommit.slice(0, 7) : '';
  const fromLabel = [fromVer, fromSha ? `(${fromSha})` : ''].filter(Boolean).join(' ');
  const toLabel = [toVer, toSha ? `(${toSha})` : ''].filter(Boolean).join(' ');
  const transitionText = fromLabel ? `from ${fromLabel} to ${toLabel}` : `to ${toLabel}`;

  return [
    `[${slug} post-upgrade task handoff] Upgraded ${transitionText} in workspace "${projDir}".`,
    `This session has claimed the user's saved pre-upgrade research request and is active as foreground @user-liaison:`,
    `1. Immediately read the newly updated orchestrator skill at "${skillMdPath}" (do NOT rely on old cached skill text).`,
    `2. Proceed directly with the handed-off research request below without asking the user to re-type it or prompting to upgrade again:`,
    `--- BEGIN HANDED-OFF USER REQUEST ---`,
    String(handoff?.handoffPrompt || '').trim(),
    `--- END HANDED-OFF USER REQUEST ---`,
  ].join('\n');
}

export function buildUpdateAvailableContext({
  slug = pluginSlug(),
  pluginDir = pluginRoot(),
  cwd = process.cwd(),
  wsState = null,
  updateInfo,
} = {}) {
  const rootPosix = toPosix(path.resolve(pluginDir));
  const selfUpdateCliPath = `${rootPosix}/hooks/self-update-cli.mjs`;
  const projDir = toPosix(wsState?.projectRoot || path.resolve(cwd));
  const ver = String(updateInfo?.installedVersion || 'unknown').replace(/^v/i, '');
  const localSha = updateInfo?.shortInstalledSha || 'unknown';
  const remoteSha = updateInfo?.shortRemoteSha || String(updateInfo?.remoteCommitSha || '').slice(0, 7) || 'latest';
  const fullRemoteSha = updateInfo?.remoteCommitSha || remoteSha;

  return [
    `[${slug} update available] Local v${ver} (${localSha}) is behind GitHub origin/main (${remoteSha}).`,
    `PAUSE before launching heavy research or spawning workers, and ask the user (via ask_question / AskUserQuestion or A/B/C choice, recommending Option A):`,
    `- Option A (Recommended - 1-Click Self-Upgrade & Auto-Resume): Run: node "${selfUpdateCliPath}" upgrade --cwd "${projDir}" --handoff-prompt "<user's exact research prompt>" --json`,
    `  (If restartAction.conversationLink is returned, present a clickable link to the auto-started new conversation and stop; otherwise tell the user to open a new chat and type "继续" or continue in place.)`,
    `- Option B (Continue Now): Proceed immediately with local v${ver} (${localSha}) right now (sticky stamp is active; no repeat update prompt will fire in this conversation).`,
    `- Option C (Snooze Commit): Run: node "${selfUpdateCliPath}" snooze --commit "${fullRemoteSha}" --json, then proceed with the research request.`,
  ].join('\n');
}

export function evaluatePrePromptSticky(payload = {}, options = {}) {
  const env = options.env || process.env;
  const slug = options.slug || pluginSlug();
  const pluginDir = options.pluginDir || pluginRoot();
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();

  if (!isPlainObject(payload)) {
    return { inject: false, skipped: true, reason: 'non-object-payload' };
  }

  const ctx = extractPromptHookContext(payload, options.argv || [], options.host || null);
  const host = ctx.host;
  const cwd = path.resolve(options.cwd || ctx.cwd || process.cwd());
  const prompt = typeof options.prompt === 'string' ? options.prompt : ctx.prompt;
  const hookEventName = options.hookEventName || ctx.hookEventName;
  const sessionKeys = Array.isArray(options.sessionKeys) ? options.sessionKeys : ctx.sessionKeys;

  // 1. Strict background worker / subagent isolation (<0.5ms)
  if (
    isStickyBackgroundWorker({
      env,
      cwd,
      agentType: ctx.agentType,
      transcriptPath: ctx.transcriptPath,
      payload,
      prompt,
      slug,
    })
  ) {
    return { inject: false, skipped: true, worker: true, host, hookEventName, reason: 'background-worker' };
  }

  // 2. Skip synthetic system / cross-agent handoff envelopes
  if (prompt && isInternalOrSystemPrompt(prompt, slug)) {
    return { inject: false, skipped: true, host, hookEventName, reason: 'system-envelope' };
  }

  // 3. Explicit user opt-out ("退出科研 swarm" / "eureka sticky off")
  if (prompt && detectStickyOptOut(prompt, slug)) {
    if (sessionKeys.length > 0) {
      try {
        writeStickySession(
          host,
          sessionKeys,
          { active: false, activatedBy: 'user-opt-out', deactivatedAt: new Date(nowMs).toISOString(), cwd },
          { env, slug, nowMs }
        );
      } catch {
        /* ignore */
      }
    }
    try {
      const rootDir = stickySessionsRootDir({ env, slug });
      const recFile = recentCwdFilePath(rootDir, cwd);
      if (fs.existsSync(recFile)) fs.unlinkSync(recFile);
    } catch {
      /* ignore */
    }
    return { inject: false, action: 'deactivated', stickyActive: false, host, hookEventName, reason: 'user-opt-out' };
  }

  // 4. Yield cleanly when user explicitly invokes another swarm/plugin ($gstack / /gstack-swarm)
  if (prompt && detectForeignSwarmYield(prompt, slug)) {
    return { inject: false, action: 'yielded', host, hookEventName, reason: 'foreign-swarm' };
  }

  // 5. Check explicit invocation on this turn & existing session stickiness
  const isExplicit = Boolean(prompt && detectExplicitEurekaActivation(prompt, slug));
  const existing = readStickySession(host, sessionKeys, { env, slug, nowMs });
  const wasAlreadyStickyActive = Boolean(existing?.active === true);
  const wasExplicitlyOptedOut = Boolean(existing && existing.active === false && existing.deactivatedAt);

  if (hookEventName !== 'SessionStart' && env.EUREKA_SWARM_ACTIVE !== '1') {
    try {
      const control = promptControl({ cwd, host, sessionKeys, isExplicit, active: wasAlreadyStickyActive, prompt, slug });
      if (control) return {
        inject: true, host, hookEventName, action: 'runtime-control', control,
        context: 'Swarm runtime state: ' + JSON.stringify(control) +
          '. No polling or redispatch. Resume only on an explicit user request.',
      };
    } catch (err) {
      if (err.code === 'FORBIDDEN_SWARM_ACTION' || err.code === 'SWARM_CONTROL_BLOCKED') {
        return { inject: true, host, hookEventName, action: 'control-denied',
          context: 'Swarm control not applied: ' + err.code + '. Check control-status in the bound foreground session.' };
      }
    }
  }

  // 5A. Post-upgrade pending handoff auto-claim for a brand-new conversation in `cwd`
  // (or an explicit `"继续"` / `"continue"` turn in place after self-upgrade).
  const allowSameSessionContinue = isExplicitContinueTurn(prompt);
  if (!wasExplicitlyOptedOut && (!wasAlreadyStickyActive || allowSameSessionContinue)) {
    try {
      const peeked = peekPendingUpgradeHandoff({
        cwd,
        sessionKeys,
        allowSameSession: allowSameSessionContinue,
        env,
        slug,
        nowMs,
      });
      if (peeked && peeked.available) {
        const claimed = consumePendingUpgradeHandoff({
          cwd,
          sessionKey: sessionKeys[0] || `${host}:upgrade-handoff`,
          sessionKeys,
          allowSameSession: allowSameSessionContinue,
          env,
          slug,
          nowMs,
        });
        if (claimed && claimed.consumed && claimed.handoff) {
          if (sessionKeys.length > 0) {
            try {
              writeStickySession(
                host,
                sessionKeys,
                {
                  active: true,
                  activatedBy: 'upgrade-handoff',
                  activatedAt: wasAlreadyStickyActive ? existing.activatedAt : new Date(nowMs).toISOString(),
                  cwd,
                },
                { env, slug, nowMs }
              );
              recordRecentPromptSession({ host, sessionKeys, cwd, env, slug, nowMs });
            } catch {
              /* ignore */
            }
          }
          const handoffWsState = inspectWorkspaceResearchState(cwd, slug);
          const handoffContext = buildUpgradeHandoffContext({
            slug,
            pluginDir,
            cwd,
            wsState: handoffWsState,
            handoff: claimed.handoff,
          });
          return {
            inject: true,
            action: 'upgrade_handoff_resumed',
            stickyActive: true,
            handoffResumed: true,
            host,
            hookEventName,
            phaseStatus: handoffWsState.phaseStatus,
            handoff: claimed.handoff,
            context: handoffContext,
          };
        }
      }
    } catch {
      /* fail-open on transient handoff I/O error */
    }
  }

  if (isExplicit && sessionKeys.length > 0) {
    try {
      writeStickySession(
        host,
        sessionKeys,
        {
          active: true,
          activatedBy: 'prompt',
          activatedAt: existing?.active ? existing.activatedAt : new Date(nowMs).toISOString(),
          cwd,
          lastPromptedRemoteCommit: existing?.lastPromptedRemoteCommit,
        },
        { env, slug, nowMs }
      );
      if (hookEventName !== 'SessionStart') {
        recordRecentPromptSession({ host, sessionKeys, cwd, env, slug, nowMs });
      }
    } catch {
      /* fail-open on disk write error */
    }
  } else if (!isExplicit && !wasExplicitlyOptedOut && sessionKeys.length > 0 && hookEventName !== 'SessionStart') {
    // Record short-TTL recent session pointer so implicit tool invocation on Turn 1 can promote it
    try {
      recordRecentPromptSession({ host, sessionKeys, cwd, env, slug, nowMs });
    } catch {
      /* ignore */
    }
  }

  const wsState = inspectWorkspaceResearchState(cwd, slug);
  const isSessionStickyActive = isExplicit || wasAlreadyStickyActive;
  const unreadHighDiag = wsState.hasProject ? peekUnreadDiagnosticsSummary(wsState.projectRoot, { slug }) : null;
  const hasUnreadHighDiag = Boolean(unreadHighDiag && unreadHighDiag.hasHighPriority);

  // If user explicitly opted out earlier in this session and did not re-invoke $eureka-research-swarm, stay silent
  if (wasExplicitlyOptedOut && !isExplicit) {
    return {
      inject: false,
      stickyActive: false,
      host,
      hookEventName,
      phaseStatus: wsState.phaseStatus,
      reason: 'opted-out-session',
    };
  }

  // Ordinary non-research session with no open gate/lease/unread-P0-P1 -> <1ms silent exit
  if (!isSessionStickyActive && !wsState.hasActiveGateOrLease && !hasUnreadHighDiag) {
    return {
      inject: false,
      stickyActive: false,
      host,
      hookEventName,
      phaseStatus: wsState.phaseStatus,
      reason: 'inactive-session',
    };
  }

  // Refresh session timestamp when recalling an active sticky session
  if (!isExplicit && wasAlreadyStickyActive && sessionKeys.length > 0) {
    try {
      writeStickySession(
        host,
        sessionKeys,
        {
          active: true,
          activatedBy: existing.activatedBy || 'prompt',
          activatedAt: existing.activatedAt,
          cwd,
          lastPromptedRemoteCommit: existing.lastPromptedRemoteCommit,
        },
        { env, slug, nowMs }
      );
    } catch {
      /* ignore */
    }
  }

  // 5B. Startup & TTL-refreshed remote update check (<0.05ms unconfigured skip, <0.5ms warm cache, <=4.5s cold)
  // Fires on Turn 1 activation OR when a long-lived sticky session discovers a brand-new upstream commit not yet prompted in this chat.
  if (
    isSessionStickyActive &&
    !wsState.hasActiveGateOrLease &&
    !hasUnreadHighDiag &&
    hookEventName !== 'SessionStart'
  ) {
    try {
      const upd = checkRemoteUpdateFast({
        homeDir: options.homeDir,
        hubRoot: options.hubRoot,
        remoteUrl: options.remoteUrl,
        cwd,
        pluginDir,
        slug,
        env,
        nowMs,
      });
      const alreadyPromptedThisCommit =
        wasAlreadyStickyActive &&
        Boolean(
          upd?.remoteCommitSha &&
            existing?.lastPromptedRemoteCommit &&
            String(existing.lastPromptedRemoteCommit).toLowerCase() === String(upd.remoteCommitSha).toLowerCase()
        );
      // If an already-active sticky session had no prior prompt stamp (e.g. session existed before remote check),
      // still avoid re-nagging within the same conversation once stamped.
      if (upd && upd.updateAvailable === true && !alreadyPromptedThisCommit) {
        if (sessionKeys.length > 0 && upd.remoteCommitSha) {
          try {
            writeStickySession(
              host,
              sessionKeys,
              {
                active: true,
                activatedBy: existing?.activatedBy || 'prompt',
                activatedAt: existing?.active ? existing.activatedAt : new Date(nowMs).toISOString(),
                cwd,
                lastPromptedRemoteCommit: upd.remoteCommitSha,
              },
              { env, slug, nowMs }
            );
          } catch {
            /* ignore */
          }
        }
        return {
          inject: true,
          action: 'activated_update_available',
          stickyActive: true,
          updateAvailable: true,
          updateInfo: upd,
          host,
          hookEventName,
          phaseStatus: wsState.phaseStatus,
          context: buildUpdateAvailableContext({
            slug,
            pluginDir,
            cwd,
            wsState,
            updateInfo: upd,
          }),
        };
      }
    } catch {
      /* fail-open: never block user chat on update check failure */
    }
  }

  // On Turn 1 when user already typed $eureka-research-swarm and no pre-existing gate/lease/unread-P0-P1 is open,
  // stamp is saved for Turn 2..N without duplicating the skill prompt on Turn 1.
  if (isExplicit && !wsState.hasActiveGateOrLease && !hasUnreadHighDiag && hookEventName !== 'SessionStart') {
    return {
      inject: false,
      action: 'activated',
      stickyActive: true,
      host,
      hookEventName,
      phaseStatus: wsState.phaseStatus,
      reason: 'explicit-turn-stamped',
    };
  }

  const context = buildStickyAutoRecallMessage({
    slug,
    pluginDir,
    wsState,
  });

  return {
    inject: true,
    action: isExplicit ? 'activated_with_gate' : 'recalled',
    stickyActive: isSessionStickyActive,
    host,
    hookEventName,
    phaseStatus: wsState.phaseStatus,
    decisionId: wsState.decisionId,
    context,
  };
}

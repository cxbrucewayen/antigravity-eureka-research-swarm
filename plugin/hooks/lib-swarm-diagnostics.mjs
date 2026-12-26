/**
 * Eureka Research Swarm v2.5.0 — Silent 8-Dimension Swarm Architecture Self-Diagnostics Blackbox.
 *
 * Architectural guarantees (Node.js >= 20 built-ins only, zero external npm dependencies):
 *   1. Strictly one-way dependency on `./lib-swarm-scope.mjs` + `node:*` (zero circular dependencies).
 *   2. Silent-Until-Broken & Fail-Safe Non-Intrusion: every public function wraps I/O in `try/catch`
 *      so diagnostics can NEVER crash a hook, CLI, or MCP call; 0 unread incidents -> <1ms, `null` output.
 *   3. Dual Storage Isolation (zero unrelated workspace or unit-test home pollution):
 *      - Project-local: `<canonicalProjectRoot>/.<slug>/diagnostics/` (written ONLY when `.<slug>` already
 *        exists or `forceCreateLocal === true`).
 *      - Global hub: `EUREKA_DIAGNOSTICS_HOME` -> `<stateRoot()>/global-diagnostics` (under test sandboxes)
 *        -> `~/.<slug>/diagnostics/` (real user sessions).
 *   4. Three-tier secret & privacy redaction (`redactDiagnosticText`, key-only `extractPayloadKeySkeleton`)
 *      and 12-char SHA-256 fingerprint deduplication with unread surfacing/ack cursor.
 */
import { readMessageWindow } from './lib-message-index.mjs';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  areAllRosterMembersTerminated,
  atomicWriteJson,
  clearReadOnlyAttributes,
  homeDir,
  isPidAlive,
  isPlainObject,
  pluginRoot,
  pluginSlug,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  sleepSyncMs,
  stateRoot,
  validateProjectManifestObject,
} from './lib-swarm-scope.mjs';

export const DIAGNOSTIC_DIMENSIONS = Object.freeze({
  D1: { id: 'D1', code: 'SNAPSHOT_AND_OWNERSHIP', label: '快照、归属与工作树合入' },
  D2: { id: 'D2', code: 'HOOK_IDENTITY_AND_LEASE', label: '钩子误拦与运行异常' },
  D3: { id: 'D3', code: 'PROMPT_OR_GATE_FRICTION', label: '提示词与门禁左右互搏' },
  D4: { id: 'D4', code: 'REACTOR_AND_PROCESS', label: '调度器、子进程与迟到凭据' },
  D5: { id: 'D5', code: 'POST_TURN_INVARIANT_DRIFT', label: '回合末状态机静默失步' },
  D6: { id: 'D6', code: 'UNHANDLED_RUNTIME_EXCEPTION', label: 'CLI/MCP 未预期内部异常' },
  D7: { id: 'D7', code: 'HOST_SCHEMA_OR_VERSION_DRIFT', label: '宿主协议漂移与版本撕裂' },
  D8: { id: 'D8', code: 'AGENT_REPORTED_SWARM_BUG', label: 'Agent 主动吹哨上报' },
});

export const VALID_DIAGNOSTIC_SEVERITIES = new Set(['P0', 'P1', 'P2']);

const SEVERITY_RANK = Object.freeze({ P0: 3, P1: 2, P2: 1 });

const EXPECTED_GOVERNANCE_OR_VALIDATION_EXACT = new Set([
  'KICKOFF_APPROVAL_REQUIRED',
  'USER_DECISION_REQUIRED',
  'RETRO_APPROVAL_REQUIRED',
  'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL',
  'FORBIDDEN_WORKER_RETRO_PROPOSAL',
  'SELF_APPROVAL_SAME_TURN_BLOCKED',
  'FORBIDDEN_SWARM_ACTION',
  'HOST_HOOK_VERIFICATION_REQUIRED',
  'DELIVERY_CONTRACT_UNMET',
  'OWNERSHIP_VIOLATION_ROLLED_BACK',
  'WORKER_TERMINATED',
  'STALE_WORKER_CREDENTIAL',
  'DUPLICATE_WORKER_NAME',
  'UNKNOWN_WORKER',
  'WORKER_BUSY',
  'RESERVED_WORKER_NAME',
  'EMPTY_BOARD_MESSAGE',
  'UNKNOWN_SWARM_ACTION',
  'NO_CLI_RUNNER_AVAILABLE',
  'RUNNER_NOT_INSTALLED',
  'UNSUPPORTED_RUNNER',
  'UNSAFE_CMD_ARGUMENT',
  'SMOKE_GATE_REQUIRED',
  'UNFAIR_GAIN_REJECTED',
  'TASK_SPECIFIC_DEMOTE_TO_KB',
  'TOPIC_ALREADY_CONCLUDED',
  'UNAUDITED_EARLY_STOP',
  'SYMLINK_FORBIDDEN_IN_WORKSPACE',
  'SYMLINK_FORBIDDEN_IN_WORKTREE_LINK',
  'SYMLINK_FORBIDDEN_IN_MERGE',
  'SYMLINK_FORBIDDEN_IN_STICKY_STORE',
  'DECISION_GOVERNANCE_TAMPERED',
  'DECISION_TOKEN_TAMPERED',
  'RETRO_GOVERNANCE_TAMPERED',
  'OUTSIDE_WORKTREE_ROOT',
  'OUTSIDE_ASSIGNED_WORKSPACE',
]);

const EXPECTED_VALIDATION_PREFIX_RE =
  /^(?:MISSING_(?!WORKTREE_BASE_RECORD\b)|INVALID_|UNKNOWN_|EMPTY_|DUPLICATE_|CLOSED_|UNPREFIXED_|FORBIDDEN_|COLLISION_|PERSONAL_PATH_|BUDGET_)/;

const UNEXPECTED_INFRA_CODES = new Set([
  'GIT_WORKTREE_ERROR',
  'MERGE_IO_ERROR',
  'BOARD_LOCK_TIMEOUT',
  'EXPERIMENT_LOG_DAMAGED',
  'DECISION_LOCK_TIMEOUT',
  'RETRO_LOCK_TIMEOUT',
  'WISDOM_LOCK_TIMEOUT',
  'MISSING_WORKTREE_BASE_RECORD',
  'WORKTREE_MISSING',
  'ROLLBACK_RESTORE_FAILED',
]);

const GENERIC_CLI_WRAPPER_CODES = new Set([
  'LEDGER_ERROR',
  'RESOURCE_STEWARD_ERROR',
  'FOUNDRY_ERROR',
  'SWARM_CLI_ERROR',
  'SWARM_TOOL_ERROR',
]);

const OS_SYSCALL_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES', 'ENOSPC', 'EMFILE', 'ENFILE', 'EIO', 'EROFS']);

const HOME_USER_SEGMENT_RE = new RegExp('([A-Za-z]:\\\\Users\\\\|/(?:Users|home)/)[A-Za-z0-9._-]+(?=[\\\\/])', 'g');

function safeLstat(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch {
    return null;
  }
}

function resolveCanonicalSafe(cwd, slug = pluginSlug()) {
  const base = path.resolve(cwd || process.cwd());
  try {
    return resolveCanonicalProjectRoot(base, slug);
  } catch {
    return base;
  }
}

function workspaceDiagKey(canonicalRoot) {
  const realRoot = resolveDeepestRealPath(path.resolve(canonicalRoot)).replace(/\\/g, '/');
  const norm = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  return crypto.createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 16);
}

function workspaceSealKey20(canonicalRoot) {
  const realRoot = resolveDeepestRealPath(path.resolve(canonicalRoot)).replace(/\\/g, '/');
  const norm = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  return crypto.createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 20);
}

function computeFileSha256Safe(absPath) {
  const st = safeLstat(absPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
  } catch {
    return null;
  }
}

function atomicWriteTextSafe(targetPath, content) {
  const dir = path.dirname(targetPath);
  const dirSt = safeLstat(dir);
  if (dirSt && dirSt.isSymbolicLink()) return false;
  fs.mkdirSync(dir, { recursive: true });
  const preSt = safeLstat(targetPath);
  if (preSt && (preSt.isSymbolicLink() || !preSt.isFile())) return false;
  if (preSt) {
    try {
      fs.chmodSync(targetPath, 0o666);
    } catch {
      /* ignore */
    }
  }
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmpPath, String(content ?? ''), 'utf8');
  try {
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch {
      const curSt = safeLstat(targetPath);
      if (curSt && (curSt.isSymbolicLink() || !curSt.isFile())) return false;
      fs.copyFileSync(tmpPath, targetPath);
    }
    return true;
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
  }
}

function appendJsonlLineSafe(targetPath, obj) {
  const dir = path.dirname(targetPath);
  const dirSt = safeLstat(dir);
  if (dirSt && dirSt.isSymbolicLink()) return false;
  fs.mkdirSync(dir, { recursive: true });
  const st = safeLstat(targetPath);
  if (st && (st.isSymbolicLink() || !st.isFile())) return false;
  fs.appendFileSync(targetPath, JSON.stringify(obj) + '\n', 'utf8');
  return true;
}

function readJsonObjectSafe(targetPath) {
  const st = safeLstat(targetPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readPluginVersionSafe(rootDir = pluginRoot()) {
  const p = path.join(path.resolve(rootDir), 'plugin.json');
  const parsed = readJsonObjectSafe(p);
  return typeof parsed?.version === 'string' && parsed.version.trim() ? parsed.version.trim() : 'unknown';
}

function normalizeDimension(rawDim) {
  const key = String(rawDim || 'D6').trim().toUpperCase();
  if (Object.hasOwn(DIAGNOSTIC_DIMENSIONS, key)) return DIAGNOSTIC_DIMENSIONS[key];
  for (const d of Object.values(DIAGNOSTIC_DIMENSIONS)) {
    if (d.code === key) return d;
  }
  return DIAGNOSTIC_DIMENSIONS.D6;
}

function normalizeSeverity(rawSev, fallback = 'P1') {
  const s = String(rawSev || fallback).trim().toUpperCase();
  return VALID_DIAGNOSTIC_SEVERITIES.has(s) ? s : fallback;
}

/**
 * Scrubs API keys, GitHub/AWS/Slack/Bearer tokens, key-value secrets, 32+ hex credentials,
 * control chars, and personal home directory usernames; caps output cleanly at `maxLen`.
 */
export function redactDiagnosticText(rawText, maxLen = 600) {
  if (rawText === undefined || rawText === null) return '';
  let s = String(rawText)
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ');

  const currentHome = homeDir();
  if (currentHome && currentHome.length > 3) {
    const escapedHome = currentHome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(escapedHome, 'gi'), '~');
    const posixHome = currentHome.replace(/\\/g, '/');
    const escapedPosixHome = posixHome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(escapedPosixHome, 'gi'), '~');
  }
  s = s.replace(HOME_USER_SEGMENT_RE, '$1<user>');

  s = s
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [REDACTED]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}\b/g, '[REDACTED]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{8,}\b/g, '[REDACTED]')
    .replace(/\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bA[KS]IA[0-9A-Z]{16}\b/g, '[REDACTED]')
    .replace(/\bxox[abprs]-[A-Za-z0-9-]{8,}\b/g, '[REDACTED]')
    .replace(
      /"(api[_-]?key|token|secret|password|passwd|authorization|cookie|client[_-]?secret|access[_-]?key)"\s*:\s*"[^"]*"/gi,
      '"$1":"[REDACTED]"'
    )
    .replace(
      /\b(api[_-]?key|token|secret|password|passwd|authorization|cookie|client[_-]?secret|access[_-]?key)\s*([:=])\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s'",;)}\]]+)/gi,
      '$1$2[REDACTED]'
    )
    .replace(/\b[0-9a-f]{32,}\b/gi, '[REDACTED]')
    .trim();

  const cap = Math.max(32, Math.floor(Number(maxLen) || 600));
  if (s.length > cap) {
    s = `${s.slice(0, cap - 3)}...`;
  }
  return s;
}

/**
 * Extracts ONLY JSON key names at top level and tool-input sub-objects (never values/prompts/code)
 * for D7 host protocol drift diagnostics.
 */
export function extractPayloadKeySkeleton(payload) {
  if (!isPlainObject(payload)) {
    return `type=${Array.isArray(payload) ? 'array' : typeof payload}`;
  }
  const topKeys = Object.keys(payload)
    .filter((k) => !FORBIDDEN_OBJECT_KEYS.has(k))
    .slice(0, 24);
  const parts = [`keys=[${topKeys.join(',')}]`];
  for (const subField of ['tool_input', 'toolInput', 'input', 'toolCall', 'args', 'arguments']) {
    const sub = payload[subField];
    if (isPlainObject(sub)) {
      const subKeys = Object.keys(sub)
        .filter((k) => !FORBIDDEN_OBJECT_KEYS.has(k))
        .slice(0, 24);
      parts.push(`${subField}=[${subKeys.join(',')}]`);
      if (isPlainObject(sub.args)) {
        parts.push(`${subField}.args=[${Object.keys(sub.args).slice(0, 16).join(',')}]`);
      }
      if (isPlainObject(sub.arguments)) {
        parts.push(`${subField}.arguments=[${Object.keys(sub.arguments).slice(0, 16).join(',')}]`);
      }
    }
  }
  return parts.join(' ');
}

/**
 * Extracts inline `[swarm-bug: <summary>]` or `[swarm-bug] <summary>` whistleblower tags from board messages.
 */
export function extractInlineSwarmBugReports(text) {
  if (typeof text !== 'string' || !text.includes('[')) return [];
  const results = [];
  const colonRe = /\[swarm-bug\s*:\s*([^\]]+)\]/gi;
  let m;
  while ((m = colonRe.exec(text)) !== null) {
    const summary = redactDiagnosticText(m[1].replace(/\s+/g, ' '), 240);
    if (summary) results.push(summary);
  }
  const bracketRe = /\[swarm-bug\]\s*([^\r\n]+)/gi;
  while ((m = bracketRe.exec(text)) !== null) {
    const summary = redactDiagnosticText(m[1].replace(/\s+/g, ' '), 240);
    if (summary && !results.includes(summary)) results.push(summary);
  }
  return results;
}

export function computeIncidentFingerprint({ dimension = 'D6', code = 'UNKNOWN', role = 'system', module = '', rootCause = '' } = {}) {
  const dim = normalizeDimension(dimension);
  const normCode = String(code || 'UNKNOWN').trim().toUpperCase();
  const normRole = String(role || 'system').trim().replace(/^@+/, '').toLowerCase() || 'system';
  const normMod = String(module || '').trim();
  const raw = `${dim.id}:${normCode}:${normRole}:${normMod}` + (rootCause ? ':' + rootCause : '');
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 12);
}

/**
 * Resolves the global cross-project diagnostics hub without polluting real `~/.<slug>/diagnostics/`
 * during `SWARM_STATE_ROOT` / `PLUGIN_DATA` sandboxed test runs.
 */
export function resolveGlobalDiagnosticsDir({ env = process.env, slug = pluginSlug() } = {}) {
  const explicitHome = typeof env?.EUREKA_DIAGNOSTICS_HOME === 'string' ? env.EUREKA_DIAGNOSTICS_HOME.trim() : '';
  if (explicitHome) {
    return path.resolve(explicitHome);
  }
  if (env?.EUREKA_FORCE_GLOBAL_DIAGNOSTICS !== '1') {
    if (env?.SWARM_STATE_ROOT || env?.PLUGIN_DATA) {
      return path.join(path.resolve(stateRoot()), 'global-diagnostics');
    }
    if (env?.NODE_TEST_CONTEXT || env?.npm_lifecycle_event === 'test') {
      return path.join(os.tmpdir(), `${slug}-test-global-diagnostics`);
    }
  }
  return path.join(path.resolve(homeDir()), `.${slug}`, 'diagnostics');
}

/**
 * Resolves `<canonicalRoot>/.<slug>/diagnostics` ONLY when `.<slug>` already exists as a non-symlink directory
 * or `forceCreateLocal === true`, guaranteeing zero pollution of unrelated non-Eureka directories.
 */
export function resolveProjectDiagnosticsDir(
  cwd = process.cwd(),
  { slug = pluginSlug(), forceCreateLocal = false } = {}
) {
  const canonicalRoot = resolveCanonicalSafe(cwd, slug);
  const ctrlDir = path.join(canonicalRoot, `.${slug}`);
  const ctrlSt = safeLstat(ctrlDir);
  if (ctrlSt) {
    if (ctrlSt.isSymbolicLink() || !ctrlSt.isDirectory()) return null;
  } else if (!forceCreateLocal) {
    return null;
  }
  const diagDir = path.join(ctrlDir, 'diagnostics');
  const diagSt = safeLstat(diagDir);
  if (diagSt && (diagSt.isSymbolicLink() || !diagSt.isDirectory())) return null;
  return { canonicalRoot, ctrlDir, diagDir };
}

function readLocalDiagState(diagDir) {
  const stateFile = path.join(diagDir, 'state.json');
  const parsed = readJsonObjectSafe(stateFile);
  if (parsed && isPlainObject(parsed.incidents)) {
    const clean = Object.create(null);
    for (const [fp, item] of Object.entries(parsed.incidents)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(fp) && isPlainObject(item)) clean[fp] = item;
    }
    return {
      schemaVersion: '2.5.0',
      headSeq: Number.isInteger(parsed.headSeq) && parsed.headSeq >= 0 ? parsed.headSeq : 0,
      incidents: clean,
    };
  }
  return { schemaVersion: '2.5.0', headSeq: 0, incidents: Object.create(null) };
}

function readLocalDiagCursor(diagDir) {
  const cursorFile = path.join(diagDir, 'cursor.json');
  const parsed = readJsonObjectSafe(cursorFile);
  return {
    lastSurfacedSeq:
      Number.isInteger(parsed?.lastSurfacedSeq) && parsed.lastSurfacedSeq >= 0 ? parsed.lastSurfacedSeq : 0,
    lastAckedSeq: Number.isInteger(parsed?.lastAckedSeq) && parsed.lastAckedSeq >= 0 ? parsed.lastAckedSeq : 0,
    updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null,
  };
}

function sortedIncidentsList(incidentsMap) {
  return Object.values(incidentsMap).sort((a, b) => {
    const rDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
    if (rDiff !== 0) return rDiff;
    return Number(b.seq || 0) - Number(a.seq || 0);
  });
}

function computeHighestSeverity(incidents) {
  let best = null;
  let bestRank = 0;
  for (const inc of incidents) {
    const r = SEVERITY_RANK[inc?.severity] || 0;
    if (r > bestRank) {
      bestRank = r;
      best = inc.severity;
    }
  }
  return best;
}

function collectMinimalBoardSnapshot(canonicalRoot, slug) {
  const boardDir = path.join(canonicalRoot, `.${slug}`, 'board');
  const rosterObj = readJsonObjectSafe(path.join(boardDir, 'roster.json'));
  const metaObj = readJsonObjectSafe(path.join(boardDir, 'meta.json'));
  const membersSummary = [];
  let executionMode = process.env.EUREKA_EXECUTION_MODE || 'auto';

  if (rosterObj && isPlainObject(rosterObj.members)) {
    for (const [mName, m] of Object.entries(rosterObj.members)) {
      if (FORBIDDEN_OBJECT_KEYS.has(mName) || !isPlainObject(m)) continue;
      if (m.executionMode) executionMode = m.executionMode;
      membersSummary.push(
        `@${mName} | state=${m.state || 'unknown'} | mode=${m.executionMode || 'auto'} | runner=${m.runner || '-'} | ws=${m.workspace || 'inherit'}`
      );
    }
  }

  const recentMessages = [];
  const msgPath = path.join(boardDir, 'messages.jsonl');
  const msgSt = safeLstat(msgPath);
  if (msgSt && !msgSt.isSymbolicLink() && msgSt.isFile()) {
    try {
      const lines = fs.readFileSync(msgPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
      const tail = lines.slice(-5);
      for (const line of tail) {
        try {
          const m = JSON.parse(line);
          if (!isPlainObject(m)) continue;
          const rawTxt = String(m.text || '').replace(/\s+/g, ' ').trim();
          const statusMatch =
            /\b([A-Z][A-Z0-9_]*_STATUS:\s*[A-Z_]+|(?:REPRO_)?VERDICT:\s*[A-Z_]+|EVOLVE_DECISION:\s*[A-Z_]+|KICKOFF_READY|USER_DECISION_REQUIRED|RETRO_APPROVAL_REQUIRED)\b/.exec(
              rawTxt
            ) || /(\[(?:done|ask|discuss|clarify|revise|challenge|escalate|WORKER_TURN_ERROR|CONVERGENCE_REQUIRED)\])/i.exec(rawTxt);
          const statusTag = statusMatch ? statusMatch[1] : '-';
          const mentions = Array.isArray(m.mentions) && m.mentions.length > 0 ? m.mentions.map((x) => `@${x}`).join(',') : '-';
          const snippet = redactDiagnosticText(rawTxt, 120);
          recentMessages.push(`#${m.seq} | @${m.agent || 'unknown'} | mentions=${mentions} | tag=${statusTag} | ${snippet}`);
        } catch {
          /* skip malformed line */
        }
      }
    } catch {
      /* ignore */
    }
  }

  return {
    executionMode,
    clusterLeaseActive: metaObj?.clusterLeaseActive === true,
    reactorPaused: metaObj?.reactorPaused === true,
    headSeq: Number(metaObj?.headSeq || 0),
    membersSummary,
    recentMessages,
  };
}

export function renderSwarmBugReportMarkdown({
  canonicalRoot,
  incidents,
  slug = pluginSlug(),
  projectReportPath = '',
  globalReportPath = '',
  env = process.env,
}) {
  const version = readPluginVersionSafe();
  const hostDialect = redactDiagnosticText(
    env?.EUREKA_HOST_CLI || env?.EUREKA_HOST || (env?.CODEX_CI ? 'codex' : env?.CLAUDE_CONFIG_DIR ? 'claude' : 'auto-detected'),
    40
  );
  const wsName = redactDiagnosticText(path.basename(canonicalRoot || process.cwd()) || 'workspace', 64);
  const wsKey = workspaceDiagKey(canonicalRoot || process.cwd());
  const ctxSnap = collectMinimalBoardSnapshot(canonicalRoot, slug);
  const highest = computeHighestSeverity(incidents) || 'P2';
  const nowIso = new Date().toISOString();

  const lines = [
    `# Eureka Research Swarm 架构自诊断修复工单 (\`SWARM_BUG_REPORT.md\`)`,
    '',
    `> 生成时间：\`${nowIso}\` · 最高级别：**\`${highest}\`** · 去重异常数：**\`${incidents.length}\`**（已自动清洗敏感密钥与隐私正文）`,
    '',
    '## 1. 环境与版本指纹',
    `- **Swarm 插件版本**：\`v${version}\` (\`${slug}\`)`,
    `- **宿主方言与运行模式**：host=\`${hostDialect}\` · executionMode=\`${ctxSnap.executionMode}\` · leaseActive=\`${ctxSnap.clusterLeaseActive}\` · reactorPaused=\`${ctxSnap.reactorPaused}\``,
    `- **操作系统与 Node.js**：\`${process.platform}-${process.arch} (${os.release()})\` · Node \`${process.version}\``,
    `- **工作区标识**：\`${wsName}\` (hash=\`${wsKey}\`, boardHead=\`#${ctxSnap.headSeq}\`)`,
    ...(projectReportPath ? [`- **项目内工单路径**：\`${redactDiagnosticText(projectReportPath, 200)}\``] : []),
    ...(globalReportPath ? [`- **本机全局工单路径**：\`${redactDiagnosticText(globalReportPath, 200)}\``] : []),
    '',
    '## 2. 去重异常清单',
  ];

  for (const inc of incidents) {
    lines.push(
      `### [${inc.severity} · ${inc.dimension} ${inc.dimensionCode}] \`${inc.code}\` (fp=\`${inc.fingerprint}\`, 累计 \`${inc.occurrences}\` 次)`,
      `- **维度说明**：${inc.dimensionLabel}`,
      `- **人话摘要**：${inc.humanSummary}`,
      `- **源码模块与角色**：\`${inc.module || 'unknown'}\` · 触发角色：\`@${inc.role || 'system'}\``,
      `- **首次 / 末次时间**：\`${inc.firstSeenAt}\` / \`${inc.lastSeenAt}\``,
      `- **已执行的自动保护**：${inc.autoProtectionTaken || '已安全隔离异常，未破坏科研文件'}`,
      ''
    );
  }

  lines.push('## 3. 最小复现上下文');
  lines.push('### 3.1 看板最近 5 条消息元数据（已截断脱敏）');
  if (ctxSnap.recentMessages.length === 0) {
    lines.push('- `(暂无看板消息记录)`');
  } else {
    for (const mLine of ctxSnap.recentMessages) {
      lines.push(`- \`${mLine}\``);
    }
  }
  lines.push('', '### 3.2 活跃成员状态表 (`roster.json`)');
  if (ctxSnap.membersSummary.length === 0) {
    lines.push('- `(暂无活跃成员记录)`');
  } else {
    for (const rLine of ctxSnap.membersSummary) {
      lines.push(`- \`${rLine}\``);
    }
  }
  lines.push('', '### 3.3 脱敏错误详情与调用栈摘要');
  for (const inc of incidents) {
    lines.push(`- **\`${inc.code}\` (\`${inc.fingerprint}\`)**：\`${inc.latestDetail || '(无附加栈信息)'}\``);
  }

  const topCodes = incidents
    .slice(0, 4)
    .map((i) => `[${i.severity}/${i.dimension}] ${i.code} (${i.module || 'plugin/hooks'})`)
    .join('; ');
  lines.push(
    '',
    '## 4. 一键复制给 Eureka Research Swarm 源码仓库的修复提示词',
    '```text',
    `请读取本机 ~/.${slug}/diagnostics/latest.md（或本工单内容），定位并修复 Eureka Research Swarm (v${version}) 捕获的以下架构异常：`,
    `异常摘要：${topCodes}`,
    '要求：保持零外部依赖与高内聚低耦合架构，补充对应回归测试（npm test & npm run validate 100% 通过），修复后运行 install.mjs --target all 同步本机宿主。',
    '```',
    ''
  );

  return lines.join('\n');
}

function buildBriefCard({ unreadIncidents, slug, hasLocalReport }) {
  const highest = computeHighestSeverity(unreadIncidents) || 'P2';
  const primary = unreadIncidents[0];
  const localHint = hasLocalReport ? `.${slug}/diagnostics/SWARM_BUG_REPORT.md` : `(仅全局留档)`;
  const globalHint = `~/.${slug}/diagnostics/latest.md`;
  const lines = [
    '---',
    `🛠️ **Swarm 架构自诊提醒（捕获 ${unreadIncidents.length} 项最高 ${highest} 级框架异常，科研文件已自动保护）**`,
    `- **最高级别**：\`[${primary.severity} · ${primary.dimension} ${primary.dimensionLabel}]\` \`${primary.code}\`（累计 ${primary.occurrences} 次）`,
    `- **人话说明**：${primary.humanSummary}`,
    `- **涉及模块**：\`${primary.module || 'plugin/hooks'}\`（角色：\`@${primary.role || 'system'}\`）`,
  ];
  if (unreadIncidents.length > 1) {
    const extra = unreadIncidents
      .slice(1, 3)
      .map((i) => `\`[${i.severity}·${i.dimension}] ${i.code}\``)
      .join('、');
    const more = unreadIncidents.length > 3 ? ` 等共 ${unreadIncidents.length} 项` : '';
    lines.push(`- **其余异常**：${extra}${more}`);
  }
  lines.push(`- **修复工单**：项目内 \`${localHint}\` | 本机全局 \`${globalHint}\`（同机切回 Swarm 源码仓可直接让 AI 读取修复）`);
  return lines.slice(0, 12).join('\n');
}

/**
 * Records a deduplicated, secret-redacted Swarm architecture diagnostic incident (`D1..D8`)
 * to both project-local (when `.<slug>` exists or `forceCreateLocal`) and global diagnostics stores.
 * Fail-safe: NEVER throws.
 */
export function recordSwarmDiagnosticIncident(cwd = process.cwd(), event = {}) {
  try {
    if (!isPlainObject(event)) return null;
    const env = isPlainObject(event.env) ? event.env : process.env;
    const slug = typeof event.slug === 'string' && event.slug.trim() ? event.slug.trim() : pluginSlug();
    const canonicalRoot = resolveCanonicalSafe(cwd, slug);
    const dim = normalizeDimension(event.dimension);
    const code =
      redactDiagnosticText(String(event.code || 'UNCLASSIFIED_SWARM_INCIDENT').trim().toUpperCase(), 80).replace(
        /[^A-Z0-9_.-]/g,
        '_'
      ) || 'UNCLASSIFIED_SWARM_INCIDENT';
    const severity = normalizeSeverity(event.severity, 'P1');
    const role = redactDiagnosticText(String(event.role || 'system').trim().replace(/^@+/, '').toLowerCase() || 'system', 48);
    const moduleName = redactDiagnosticText(String(event.module || 'plugin/hooks').trim(), 140);
    const humanSummary =
      redactDiagnosticText(event.humanSummary || event.message || `${dim.label} (${code})`, 260) ||
      `${dim.label} (${code})`;
    const detail = redactDiagnosticText(event.detail || event.stack || event.message || '', 900);
    const autoProtectionTaken = redactDiagnosticText(
      event.autoProtectionTaken || '已自动隔离异常并保护当前科研工作区文件',
      200
    );
    const fingerprint = computeIncidentFingerprint({ dimension: dim.id, code, role, module: moduleName, rootCause: event.rootCause });
    const nowIso = new Date().toISOString();

    const localTarget = resolveProjectDiagnosticsDir(canonicalRoot, {
      slug,
      forceCreateLocal: Boolean(event.forceCreateLocal),
    });
    const globalDir = resolveGlobalDiagnosticsDir({ env, slug });
    const globalLatestPath = path.join(globalDir, 'latest.md');

    let incidentRecord = null;
    let allLocalIncidents = [];
    let projectReportPath = null;

    if (localTarget) {
      const { diagDir } = localTarget;
      fs.mkdirSync(diagDir, { recursive: true });
      const state = readLocalDiagState(diagDir);
      const cursor = readLocalDiagCursor(diagDir);
      const existing = Object.hasOwn(state.incidents, fingerprint) ? state.incidents[fingerprint] : null;

      if (existing) {
        const wasAcked = Number(existing.seq || 0) <= Number(cursor.lastAckedSeq || 0);
        const upgraded = SEVERITY_RANK[severity] > SEVERITY_RANK[existing.severity];
        // Persistent conditions are polled, not separate incidents. Ack is not resolution.
        const changed = event.persistent && detail !== existing.latestDetail;
        if (event.persistent && !changed && !upgraded) return { recorded: false, incident: existing };
        const resurface = wasAcked || upgraded || changed;
        const nextSeq = resurface ? state.headSeq + 1 : Number(existing.seq || state.headSeq || 1);
        if (resurface) state.headSeq = nextSeq;
        const upgradedSev =
          (SEVERITY_RANK[severity] || 0) > (SEVERITY_RANK[existing.severity] || 0) ? severity : existing.severity;
        incidentRecord = {
          ...existing,
          seq: nextSeq,
          severity: upgradedSev,
          occurrences: Number(existing.occurrences || 1) + 1,
          lastSeenAt: nowIso,
          humanSummary,
          latestDetail: detail || existing.latestDetail || '',
          autoProtectionTaken,
        };
      } else {
        state.headSeq += 1;
        incidentRecord = {
          seq: state.headSeq,
          fingerprint,
          severity,
          dimension: dim.id,
          dimensionCode: dim.code,
          dimensionLabel: dim.label,
          code,
          role,
          module: moduleName,
          occurrences: 1,
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
          humanSummary,
          latestDetail: detail,
          autoProtectionTaken,
        };
      }

      state.incidents[fingerprint] = incidentRecord;
      atomicWriteJson(path.join(diagDir, 'state.json'), state);
      appendJsonlLineSafe(path.join(diagDir, 'incidents.jsonl'), {
        ...incidentRecord,
        recordedAt: nowIso,
      });

      allLocalIncidents = sortedIncidentsList(state.incidents);
      projectReportPath = path.join(diagDir, 'SWARM_BUG_REPORT.md');
      const reportMd = renderSwarmBugReportMarkdown({
        canonicalRoot,
        incidents: allLocalIncidents,
        slug,
        projectReportPath,
        globalReportPath: globalLatestPath,
        env,
      });
      atomicWriteTextSafe(projectReportPath, reportMd);
    } else {
      incidentRecord = {
        seq: 1,
        fingerprint,
        severity,
        dimension: dim.id,
        dimensionCode: dim.code,
        dimensionLabel: dim.label,
        code,
        role,
        module: moduleName,
        occurrences: 1,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        humanSummary,
        latestDetail: detail,
        autoProtectionTaken,
      };
      allLocalIncidents = [incidentRecord];
    }

    // Dual-write to global diagnostics hub (sandbox-redirected during unit tests)
    let globalReportPath = null;
    const globalSt = safeLstat(globalDir);
    if (!globalSt || (!globalSt.isSymbolicLink() && globalSt.isDirectory())) {
      fs.mkdirSync(path.join(globalDir, 'reports'), { recursive: true });
      const dateTag = nowIso.slice(0, 10);
      const safeProjName =
        path
          .basename(canonicalRoot)
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 32) || 'workspace';
      const perIncidentReportPath = path.join(globalDir, 'reports', `${dateTag}-${safeProjName}-${fingerprint}.md`);
      const globalMd = renderSwarmBugReportMarkdown({
        canonicalRoot,
        incidents: allLocalIncidents,
        slug,
        projectReportPath: projectReportPath || '',
        globalReportPath: globalLatestPath,
        env,
      });
      atomicWriteTextSafe(perIncidentReportPath, globalMd);
      atomicWriteTextSafe(globalLatestPath, globalMd);
      appendJsonlLineSafe(path.join(globalDir, 'index.jsonl'), {
        timestamp: nowIso,
        projectHash: workspaceDiagKey(canonicalRoot),
        projectName: safeProjName,
        fingerprint: incidentRecord.fingerprint,
        seq: incidentRecord.seq,
        severity: incidentRecord.severity,
        dimension: incidentRecord.dimension,
        code: incidentRecord.code,
        role: incidentRecord.role,
        module: incidentRecord.module,
        occurrences: incidentRecord.occurrences,
        humanSummary: incidentRecord.humanSummary,
        reportFile: path.basename(perIncidentReportPath),
      });
      globalReportPath = globalLatestPath;
    }

    return {
      recorded: true,
      incident: incidentRecord,
      projectReportPath,
      globalReportPath,
    };
  } catch {
    return null;
  }
}

/**
 * D3 Prompt/Gate Friction Tracker:
 *   - Single normal gate reminder does NOT create an incident (`escalated: false`).
 *   - Escalates to `P2` ONLY when:
 *     (a) same `(role, gateCode, turnMarker)` hits `>= 2` times, OR
 *     (b) `DELIVERY_CONTRACT_UNMET` fired solely on missing status token regex while expected disk artifact already exists!
 */
export function recordGateFriction(
  cwd = process.cwd(),
  {
    role = 'worker',
    gateCode = 'DELIVERY_CONTRACT_UNMET',
    turnMarker = 'default',
    detail = '',
    artifactAlreadyOnDisk = false,
    module = 'plugin/hooks/stop-gate.mjs',
    slug = pluginSlug(),
    env = process.env,
  } = {}
) {
  try {
    const canonicalRoot = resolveCanonicalSafe(cwd, slug);
    const normRole = String(role || 'worker').trim().replace(/^@+/, '').toLowerCase() || 'worker';
    const normGate = String(gateCode || 'DELIVERY_CONTRACT_UNMET').trim().toUpperCase();
    const normTurn = String(turnMarker || 'default').trim().slice(0, 80);
    const key = `${normRole}:${normGate}:${normTurn}`;

    const frictionDir = path.join(stateRoot(), 'guards', 'gate-friction');
    fs.mkdirSync(frictionDir, { recursive: true });
    const frictionFile = path.join(frictionDir, `${workspaceDiagKey(canonicalRoot)}.json`);
    const existingObj = readJsonObjectSafe(frictionFile);
    const counters = isPlainObject(existingObj?.counters) ? { ...existingObj.counters } : {};
    const prevEntry = isPlainObject(counters[key]) ? counters[key] : { count: 0 };
    const nextCount = Number(prevEntry.count || 0) + 1;

    counters[key] = {
      count: nextCount,
      updatedAt: new Date().toISOString(),
    };
    const keys = Object.keys(counters);
    if (keys.length > 200) {
      for (const oldKey of keys.slice(0, keys.length - 200)) delete counters[oldKey];
    }
    atomicWriteJson(frictionFile, { schemaVersion: '2.5.0', counters });

    if (normGate === 'DELIVERY_CONTRACT_UNMET' && artifactAlreadyOnDisk === true) {
      const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
        dimension: 'D3',
        severity: 'P2',
        code: 'CONTRACT_REGEX_ARTIFACT_MISMATCH',
        role: normRole,
        module,
        humanSummary: `@${normRole} 已在磁盘写入非空目标产物，但因汇报状态码正则未匹配触发门禁打回（提示词模板与门禁正则存在摩擦）。`,
        detail: `turn=${normTurn} count=${nextCount} detail=${detail}`,
        autoProtectionTaken: '门禁已单次提醒补齐状态标签，磁盘既有产物完好保留',
        slug,
        env,
      });
      return { escalated: true, reason: 'artifact-regex-mismatch', count: nextCount, incident: rec?.incident || null };
    }

    if (nextCount >= 2) {
      const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
        dimension: 'D3',
        severity: 'P2',
        code: 'GATE_RETRY_FRICTION',
        role: normRole,
        module,
        humanSummary: `@${normRole} 在同一回合窗口内连续 ${nextCount} 次触发 ${normGate} 打回（SKILL 提示词指引与硬门禁规则疑似左右互搏）。`,
        detail: `gate=${normGate} turn=${normTurn} count=${nextCount} detail=${detail}`,
        autoProtectionTaken: '已记录门禁高频拉锯热点供精简对齐 SKILL.md 与门禁提示语',
        slug,
        env,
      });
      return { escalated: true, reason: 'repeated-gate-friction', count: nextCount, incident: rec?.incident || null };
    }

    return { escalated: false, count: nextCount, incident: null };
  } catch {
    return { escalated: false, count: 0, incident: null };
  }
}

export const recordGateFrictionAndMaybeEscalate = recordGateFriction;

/**
 * D4 Standardized 3-State `swarm_wait` Liveness Adjudicator:
 *   - `IDLE_OR_WOKE`: caller woke on board message or no active cluster members remain -> reset streak.
 *   - `HEALTHY_WORKING`: live CLI worker PID holds turn lease OR empirical `work/**` / `board/logs/*.log`
 *     `progressSignature` advanced on disk -> reset streak (`0` false P1 alarms on long experiments).
 *   - `GENUINE_STALL`: `>= 3` consecutive timeouts with `hasLiveWorkingPid === false`, unchanged `headSeq`,
 *     and zero disk/log progress while active members exist -> record `SWARM_WAIT_STALL_DETECTED`.
 */
export function recordSwarmWaitOutcome(
  cwd = process.cwd(),
  {
    caller = 'user-liaison',
    woke = false,
    headSeq = 0,
    hasActiveMembers = false,
    hasLiveWorkingPid = false,
    progressSignature = '',
    slug = pluginSlug(),
    env = process.env,
  } = {}
) {
  try {
    const canonicalRoot = resolveCanonicalSafe(cwd, slug);
    const stallDir = path.join(stateRoot(), 'guards', 'wait-stalls');
    const stallFile = path.join(stallDir, `${workspaceDiagKey(canonicalRoot)}.json`);
    const normCaller = String(caller || 'user-liaison').trim().replace(/^@+/, '').toLowerCase() || 'user-liaison';

    if (woke || !hasActiveMembers) {
      if (fs.existsSync(stallFile)) {
        const cur = readJsonObjectSafe(stallFile);
        if (isPlainObject(cur?.callers) && cur.callers[normCaller]) {
          delete cur.callers[normCaller];
          atomicWriteJson(stallFile, cur);
        }
      }
      return { stalled: false, consecutiveTimeouts: 0, livenessState: 'IDLE_OR_WOKE' };
    }

    fs.mkdirSync(stallDir, { recursive: true });
    const cur = readJsonObjectSafe(stallFile) || { schemaVersion: '2.8.0', callers: {} };
    const callers = isPlainObject(cur.callers) ? { ...cur.callers } : {};
    const prev = isPlainObject(callers[normCaller]) ? callers[normCaller] : null;
    const normSig = typeof progressSignature === 'string' ? progressSignature : String(progressSignature || '');
    const prevSig = typeof prev?.progressSignature === 'string' ? prev.progressSignature : '';
    const progressAdvanced = Boolean(normSig && prevSig && normSig !== prevSig);
    const mergedSig = normSig || prevSig || '';
    const nowIso = new Date().toISOString();

    if (Boolean(hasLiveWorkingPid) || progressAdvanced) {
      callers[normCaller] = {
        headSeq: Number(headSeq || 0),
        consecutiveTimeouts: 0,
        progressSignature: mergedSig,
        updatedAt: nowIso,
      };
      atomicWriteJson(stallFile, { schemaVersion: '2.8.0', callers });
      return { stalled: false, consecutiveTimeouts: 0, livenessState: 'HEALTHY_WORKING' };
    }

    const sameHead = prev && Number(prev.headSeq) === Number(headSeq);
    const streak = sameHead ? Number(prev.consecutiveTimeouts || 0) + 1 : 1;

    callers[normCaller] = {
      headSeq: Number(headSeq || 0),
      consecutiveTimeouts: streak,
      progressSignature: mergedSig,
      updatedAt: nowIso,
    };
    atomicWriteJson(stallFile, { schemaVersion: '2.8.0', callers });

    if (streak >= 3) {
      const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
        dimension: 'D4',
        severity: 'P1',
        code: 'SWARM_WAIT_STALL_DETECTED',
        role: normCaller,
        module: 'plugin/hooks/swarm-mcp-server.mjs:handleSwarmWait',
        humanSummary: `@${normCaller} 连续 ${streak} 次调用 swarm_wait 超时且看板序号 (#${headSeq}) 与磁盘产物零推进、无存活工作进程，后台活跃成员疑似卡死或失联。`,
        detail: `caller=${normCaller} headSeq=${headSeq} consecutiveTimeouts=${streak} hasLiveWorkingPid=false progressAdvanced=false`,
        autoProtectionTaken: '已返回心跳状态提示参谋检查成员存活状态或切换执行模式',
        slug,
        env,
      });
      return {
        stalled: true,
        consecutiveTimeouts: streak,
        livenessState: 'GENUINE_STALL',
        incident: rec?.incident || null,
      };
    }
    return { stalled: false, consecutiveTimeouts: streak, livenessState: 'AWAITING_PROGRESS' };
  } catch {
    return { stalled: false, consecutiveTimeouts: 0, livenessState: 'IDLE_OR_WOKE' };
  }
}

/**
 * D6 Top-Level CLI & MCP Unexpected Exception Filter:
 * Ignores expected governance pauses (`KICKOFF_APPROVAL_REQUIRED`, `USER_DECISION_REQUIRED`, etc.) and normal
 * parameter/rule validation errors, while recording genuine crashes (`TypeError`, `CORRUPT_*`, `GIT_WORKTREE_ERROR`,
 * OS `EPERM/EBUSY`, lock timeouts, and untyped internal exceptions).
 */
export function recordUnexpectedCliException(cwd = process.cwd(), cliName = 'cli', err = null, extra = {}) {
  try {
    if (!err) return null;
    const rawCode = typeof err?.code === 'string' ? err.code.trim() : '';
    const upperCode = rawCode.toUpperCase();

    if (upperCode && EXPECTED_GOVERNANCE_OR_VALIDATION_EXACT.has(upperCode)) return null;
    if (upperCode && EXPECTED_VALIDATION_PREFIX_RE.test(upperCode)) return null;

    let shouldRecord = false;
    let severity = 'P1';
    let diagCode = upperCode || 'UNHANDLED_INTERNAL_ERROR';

    if (
      err instanceof TypeError ||
      err instanceof ReferenceError ||
      err instanceof SyntaxError ||
      err instanceof RangeError ||
      err instanceof URIError
    ) {
      shouldRecord = true;
      severity = 'P0';
      diagCode = upperCode || `UNHANDLED_${err.name.toUpperCase()}`;
    } else if (upperCode.startsWith('CORRUPT_')) {
      shouldRecord = true;
      severity = 'P1';
      diagCode = upperCode;
    } else if (UNEXPECTED_INFRA_CODES.has(upperCode)) {
      shouldRecord = true;
      severity = upperCode === 'ROLLBACK_RESTORE_FAILED' ? 'P0' : 'P1';
      diagCode = upperCode;
    } else if (OS_SYSCALL_ERROR_CODES.has(upperCode) || typeof err?.syscall === 'string') {
      shouldRecord = true;
      severity = 'P1';
      diagCode = `FS_${upperCode || 'IO_ERROR'}`;
    } else if (!upperCode || GENERIC_CLI_WRAPPER_CODES.has(upperCode)) {
      shouldRecord = true;
      severity = 'P1';
      diagCode = upperCode || 'UNHANDLED_INTERNAL_ERROR';
    }

    if (!shouldRecord) return null;

    const msg = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error && err.stack ? err.stack : msg;
    return recordSwarmDiagnosticIncident(cwd, {
      dimension: 'D6',
      severity,
      code: diagCode,
      role: extra.role || process.env.EUREKA_SWARM_ROLE || 'system',
      module: extra.module || `plugin/hooks/${cliName}`,
      humanSummary: `${cliName} 捕获未预期运行或状态损坏异常 (${diagCode})：${redactDiagnosticText(msg, 150)}`,
      detail: stack,
      autoProtectionTaken: `${cliName} 已按 Fail-Closed 拦截异常退出，防止脏数据写入状态账本`,
      slug: extra.slug,
      env: extra.env,
    });
  } catch {
    return null;
  }
}

function tryWithBoardLockQuick(boardDir, fn, timeoutMs = 400) {
  const lockDir = path.join(boardDir, '.lock');
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      fs.mkdirSync(lockDir);
      break;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') return null;
      if (Date.now() >= deadline) return null;
      sleepSyncMs(8);
    }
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

function collectUnmergedWorkFilesQuick(worktreePath, baseFilesMap, mainRoot) {
  const workDir = path.join(worktreePath, 'work');
  const st = safeLstat(workDir);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) return [];
  const unmerged = [];
  let visited = 0;
  const MAX_VISITS = 4000;

  const walk = (absDir, relPrefix) => {
    if (visited >= MAX_VISITS || unmerged.length >= 20) return;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (++visited > MAX_VISITS || unmerged.length >= 20) break;
      if (ent.name === '__pycache__' || ent.isSymbolicLink()) continue;
      const relPosix = `${relPrefix}/${ent.name}`;
      if (/^work\/experiments\/[^/]+\/[^/]+\/artifacts(?:\/|$)/i.test(relPosix)) continue;
      const full = path.join(absDir, ent.name);
      if (ent.isDirectory()) {
        walk(full, relPosix);
      } else if (ent.isFile()) {
        const wtSha = computeFileSha256Safe(full);
        if (!wtSha) continue;
        if (baseFilesMap) {
          const baseEntry = Object.hasOwn(baseFilesMap, relPosix) ? baseFilesMap[relPosix] : null;
          if (baseEntry && baseEntry.sha256 === wtSha) continue;
        }
        const mainAbs = path.join(mainRoot, ...relPosix.split('/'));
        const mainSha = computeFileSha256Safe(mainAbs);
        if (mainSha && mainSha === wtSha) continue;
        unmerged.push(relPosix);
      }
    }
  };

  walk(workDir, 'work');
  return unmerged;
}

function doesProjectMatchDecisionGovernanceFields(project, decSeal) {
  if (!isPlainObject(project) || !isPlainObject(decSeal)) return false;
  const sealPending = isPlainObject(decSeal.pendingUserDecision) ? decSeal.pendingUserDecision : null;
  const diskPending = isPlainObject(project.pendingUserDecision) ? project.pendingUserDecision : null;
  const sealDecId = decSeal.pendingDecisionId || sealPending?.decisionId || null;
  const diskDecId = diskPending?.decisionId || null;

  if (sealPending?.awaitingTurnYield === true) {
    if (!diskPending || diskDecId !== sealDecId || diskPending.awaitingTurnYield !== true) return false;
  }
  if (diskDecId !== sealDecId) return false;

  const sealMode = decSeal.interactionMode || 'autonomous';
  const diskMode = project.interactionMode || 'autonomous';
  if (typeof decSeal.interactionMode === 'string' && diskMode !== sealMode) return false;

  if (typeof decSeal.kickoffRequired === 'boolean' && Boolean(project.kickoffRequired === true) !== decSeal.kickoffRequired) {
    return false;
  }
  if (typeof decSeal.kickoffApproved === 'boolean' && Boolean(project.kickoffApproved !== false) !== decSeal.kickoffApproved) {
    return false;
  }
  if (Array.isArray(decSeal.approvedDecisionTokens)) {
    const sealTokensJson = JSON.stringify(decSeal.approvedDecisionTokens);
    const diskTokensJson = JSON.stringify(Array.isArray(project.approvedDecisionTokens) ? project.approvedDecisionTokens : []);
    if (diskTokensJson !== sealTokensJson) return false;
  }
  return true;
}

function doesProjectMatchRetroGovernanceFields(project, retroSeal) {
  if (!isPlainObject(project) || !isPlainObject(retroSeal) || typeof retroSeal.retroMode !== 'string') return true;
  const sealPending = isPlainObject(retroSeal.pendingRetroApproval) ? retroSeal.pendingRetroApproval : null;
  const diskPending = isPlainObject(project.pendingRetroApproval) ? project.pendingRetroApproval : null;
  const sealRetroId = retroSeal.pendingRetroId || sealPending?.retroId || null;
  const diskRetroId = diskPending?.retroId || null;

  if (sealPending?.awaitingTurnYield === true) {
    if (!diskPending || diskRetroId !== sealRetroId || diskPending.awaitingTurnYield !== true) return false;
  }
  if (diskRetroId !== sealRetroId) return false;

  const diskRetroMode =
    typeof project.retroMode === 'string' && ['manual', 'auto', 'off'].includes(project.retroMode)
      ? project.retroMode
      : project.interactionMode === 'interactive'
        ? 'manual'
        : 'auto';
  if (diskRetroMode !== retroSeal.retroMode) return false;
  if (sealPending?.proposalSha256 && diskPending?.proposalSha256 !== sealPending.proposalSha256) return false;
  return true;
}

function retireAutoHealedDiagnosticCode(canonicalRoot, targetCode, { slug = pluginSlug(), env = process.env, resolved = null } = {}) {
  try {
    const localTarget = resolveProjectDiagnosticsDir(canonicalRoot, { slug, forceCreateLocal: false });
    if (!localTarget) return false;
    const { diagDir } = localTarget;
    const statePath = path.join(diagDir, 'state.json');
    if (!fs.existsSync(statePath)) return false;

    const state = readLocalDiagState(diagDir);
    const removedFps = [];
    for (const [fp, inc] of Object.entries(state.incidents)) {
      if (isPlainObject(inc) && inc.code === targetCode && (!resolved || resolved.has(fp))) {
        removedFps.push(fp);
        delete state.incidents[fp];
      }
    }
    if (removedFps.length === 0) return false;

    atomicWriteJson(statePath, state);
    const remaining = sortedIncidentsList(state.incidents);
    const projectReportPath = path.join(diagDir, 'SWARM_BUG_REPORT.md');
    const globalDir = resolveGlobalDiagnosticsDir({ env, slug });
    const globalLatestPath = path.join(globalDir, 'latest.md');

    if (remaining.length === 0) {
      if (fs.existsSync(projectReportPath)) {
        clearReadOnlyAttributes(projectReportPath);
        fs.rmSync(projectReportPath, { force: true });
      }
    } else {
      const reportMd = renderSwarmBugReportMarkdown({
        canonicalRoot,
        incidents: remaining,
        slug,
        projectReportPath,
        globalReportPath: globalLatestPath,
        env,
      });
      atomicWriteTextSafe(projectReportPath, reportMd);
    }

    const gSt = safeLstat(globalDir);
    if (gSt && !gSt.isSymbolicLink() && gSt.isDirectory()) {
      const projHash = workspaceDiagKey(canonicalRoot);
      const removedSet = new Set(removedFps);
      const reportsDir = path.join(globalDir, 'reports');
      const rSt = safeLstat(reportsDir);
      if (rSt && !rSt.isSymbolicLink() && rSt.isDirectory()) {
        for (const fName of fs.readdirSync(reportsDir)) {
          if (removedFps.some((fp) => fName.endsWith(`-${fp}.md`))) {
            const p = path.join(reportsDir, fName);
            clearReadOnlyAttributes(p);
            fs.rmSync(p, { force: true });
          }
        }
      }
      const idxPath = path.join(globalDir, 'index.jsonl');
      const existingEntries = readGlobalIndexEntries(globalDir);
      const keptEntries = existingEntries.filter(
        (e) => !(e.projectHash === projHash && ((!resolved && e.code === targetCode) || removedSet.has(e.fingerprint)))
      );
      if (keptEntries.length !== existingEntries.length) {
        if (keptEntries.length === 0) {
          for (const p of [idxPath, globalLatestPath]) {
            if (fs.existsSync(p)) {
              clearReadOnlyAttributes(p);
              fs.rmSync(p, { force: true });
            }
          }
        } else {
          atomicWriteTextSafe(idxPath, keptEntries.map((e) => JSON.stringify(e)).join('\n') + '\n');
          if (remaining.length > 0) {
            const globalMd = renderSwarmBugReportMarkdown({
              canonicalRoot,
              incidents: remaining,
              slug,
              projectReportPath,
              globalReportPath: globalLatestPath,
              env,
            });
            atomicWriteTextSafe(globalLatestPath, globalMd);
          }
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * D5 (<3ms) Post-Turn Silent State-Machine Invariant Audit + D7 Runtime Version Drift Probe:
 *   1. `ZOMBIE_WORKING_PID` (`P1` + auto-heal `state = 'stopped', pid = null` + dead lease cleanup)
 *   2. `UNMERGED_DONE_WORKTREE` (`P1` when a `share`/`branch` member reported `[done]` with unmerged `work/**` files)
 *   3. `GOVERNANCE_SEAL_DESYNC` (`P1` when `project.json` SHA-256 diverges from `decisionSeal.projectSha256` while idle)
 *   4. `RUNTIME_VERSION_DRIFT` (`D7` / `P2` when central `runtime/plugin.json` version differs from active `plugin.json`)
 */
export function auditSwarmPostTurnInvariants({ mainRoot = process.cwd(), slug = pluginSlug(), env = process.env } = {}) {
  const findings = [];
  try {
    const canonicalRoot = resolveCanonicalSafe(mainRoot, slug);
    const ctrlDir = path.join(canonicalRoot, `.${slug}`);
    const ctrlSt = safeLstat(ctrlDir);

    // D7 Runtime Version Drift Probe (runs when EUREKA_RUNTIME_ROOT is explicitly set, or in real non-test user sessions)
    const explicitRuntimeRoot = typeof env?.EUREKA_RUNTIME_ROOT === 'string' ? env.EUREKA_RUNTIME_ROOT.trim() : '';
    const isTestSandbox = Boolean(env?.SWARM_STATE_ROOT || env?.PLUGIN_DATA);
    if (explicitRuntimeRoot || (!isTestSandbox && ctrlSt && !ctrlSt.isSymbolicLink() && ctrlSt.isDirectory())) {
      const runtimeManifestPath = explicitRuntimeRoot
        ? path.join(path.resolve(explicitRuntimeRoot), 'plugin.json')
        : path.join(path.resolve(homeDir()), `.${slug}`, 'runtime', 'plugin.json');
      const runtimeManifest = readJsonObjectSafe(runtimeManifestPath);
      if (runtimeManifest && typeof runtimeManifest.version === 'string' && runtimeManifest.version.trim()) {
        const activeVer = readPluginVersionSafe();
        const runtimeVer = runtimeManifest.version.trim();
        if (activeVer !== 'unknown' && runtimeVer !== activeVer) {
          const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
            dimension: 'D7',
            severity: 'P2',
            code: 'RUNTIME_VERSION_DRIFT',
            role: 'system',
            module: 'install.mjs:central-runtime-hub',
            humanSummary: `当前加载插件版本 (v${activeVer}) 与本机中央运行时版本 (v${runtimeVer}) 不一致（半升级状态）。`,
            detail: `activePluginVersion=${activeVer} runtimeHubVersion=${runtimeVer}`,
            autoProtectionTaken: '建议重新执行 node install.mjs --target all 统一同步全宿主钩子与运行时版本',
            slug,
            env,
          });
          if (rec?.incident) findings.push(rec.incident);
        }
      }
    }

    if (!ctrlSt || ctrlSt.isSymbolicLink() || !ctrlSt.isDirectory()) {
      return findings;
    }

    const boardDir = path.join(ctrlDir, 'board');
    const rosterPath = path.join(boardDir, 'roster.json');
    let rosterObj = readJsonObjectSafe(rosterPath);
    const metaPath = path.join(boardDir, 'meta.json');
    const metaObj = readJsonObjectSafe(metaPath);
    let anyActiveCliWorking = false;

    // 0. Auto-release stale `clusterLeaseActive === true` when 100% of roster members are already `killed`
    if (
      metaObj &&
      metaObj.clusterLeaseActive === true &&
      metaObj.manualLeaseOverride !== true &&
      areAllRosterMembersTerminated(rosterObj)
    ) {
      tryWithBoardLockQuick(boardDir, () => {
        const freshMeta = readJsonObjectSafe(metaPath);
        const freshRoster = readJsonObjectSafe(rosterPath);
        if (
          freshMeta &&
          freshMeta.clusterLeaseActive === true &&
          freshMeta.manualLeaseOverride !== true &&
          areAllRosterMembersTerminated(freshRoster)
        ) {
          const nowIso = new Date().toISOString();
          freshMeta.clusterLeaseActive = false;
          freshMeta.leaseReleasedReason = 'all_members_killed';
          freshMeta.leaseUpdatedAt = nowIso;
          freshMeta.updatedAt = nowIso;
          delete freshMeta.reactorPaused;
          delete freshMeta.reactorPausedAt;
          delete freshMeta.reactorPausedReason;
          atomicWriteJson(metaPath, freshMeta);
        }
      });
    }

    if (rosterObj && isPlainObject(rosterObj.members)) {
      const deadWorkingNames = [];
      const shareCandidates = [];

      for (const [mName, m] of Object.entries(rosterObj.members)) {
        if (FORBIDDEN_OBJECT_KEYS.has(mName) || !isPlainObject(m)) continue;
        if (m.executionMode === 'cli' && m.state === 'working') {
          if (m.pid && !isPidAlive(m.pid)) {
            deadWorkingNames.push({ name: mName, deadPid: m.pid });
          } else {
            anyActiveCliWorking = true;
          }
        }
        if (
          (m.workspace === 'share' || m.workspace === 'branch') &&
          m.state !== 'killed' &&
          m.state !== 'working' &&
          typeof m.worktreePath === 'string' &&
          m.worktreePath.trim()
        ) {
          const wtSt = safeLstat(m.worktreePath);
          if (wtSt && !wtSt.isSymbolicLink() && wtSt.isDirectory()) {
            shareCandidates.push({ name: mName, member: m });
          }
        }
      }

      // 1. ZOMBIE_WORKING_PID detection & atomic auto-heal
      if (deadWorkingNames.length > 0) {
        const healed = tryWithBoardLockQuick(boardDir, () => {
          const fresh = readJsonObjectSafe(rosterPath);
          if (!fresh || !isPlainObject(fresh.members)) return [];
          const list = [];
          const nowIso = new Date().toISOString();
          for (const item of deadWorkingNames) {
            const target = fresh.members[item.name];
            if (isPlainObject(target) && target.executionMode === 'cli' && target.state === 'working' && target.pid && !isPidAlive(target.pid)) {
              const oldPid = target.pid;
              target.state = 'stopped';
              target.pid = null;
              target.updatedAt = nowIso;
              list.push({ name: item.name, deadPid: oldPid });
              if (Number.isInteger(oldPid) && oldPid > 0) {
                const leaseFile = path.join(stateRoot(), 'guards', 'active-cli-workers', `${oldPid}.json`);
                try {
                  if (fs.existsSync(leaseFile)) fs.rmSync(leaseFile, { force: true });
                } catch {
                  /* ignore */
                }
              }
            }
          }
          if (list.length > 0) {
            fresh.updatedAt = nowIso;
            atomicWriteJson(rosterPath, fresh);
            rosterObj = fresh;
          }
          return list;
        });

        for (const h of Array.isArray(healed) ? healed : []) {
          const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
            dimension: 'D5',
            severity: 'P1',
            code: 'ZOMBIE_WORKING_PID',
            role: h.name,
            module: 'plugin/hooks/swarm-mcp-server.mjs:roster',
            humanSummary: `后台成员 @${h.name} 状态卡在 working，但对应进程 (PID=${h.deadPid}) 已消亡，已自动复位为 stopped。`,
            detail: `worker=${h.name} deadPid=${h.deadPid} autoHealedState=stopped`,
            autoProtectionTaken: '已自动将该成员复位为 stopped 并清理残留 PID 租约锁，解除看板阻塞',
            slug,
            env,
          });
          if (rec?.incident) findings.push(rec.incident);
        }
      }

      // 2. UNMERGED_DONE_WORKTREE detection
      if (shareCandidates.length > 0) {
        const msgPath = path.join(boardDir, 'messages.jsonl');
        const msgSt = safeLstat(msgPath);
        if (msgSt && !msgSt.isSymbolicLink() && msgSt.isFile()) {
          const lastMsgByAgent = new Map();
          let controllerCompleted = false;
          for (const m of readMessageWindow(boardDir).messages) {
            if (typeof m.agent !== 'string') continue;
            lastMsgByAgent.set(m.agent.toLowerCase(), m);
            if (m.agent.toLowerCase() === 'res-controller' && /\bCONTROLLER_STATUS:\s*COMPLETED\b/i.test(String(m.text || ''))) {
              controllerCompleted = true;
            }
          }
          const resolved = new Set();
          const swarmId = typeof metaObj?.swarmId === 'string' ? metaObj.swarmId : '';
          for (const { name: wName, member } of shareCandidates) {
            const lastMsg = lastMsgByAgent.get(wName.toLowerCase());
            const workerReportedDone = Boolean(
              lastMsg && (lastMsg.done === true || /(?:^|\s)\[done\]/i.test(String(lastMsg.text || '')))
            );
            if (!workerReportedDone && !controllerCompleted) continue;

            const safeKey = `${swarmId}-${wName}`.replace(/[^a-zA-Z0-9_-]/g, '_');
            const baseRecPath = path.join(stateRoot(), 'guards', 'worktree-bases', `${safeKey}.json`);
            const baseRec = readJsonObjectSafe(baseRecPath);
            const baseFiles = isPlainObject(baseRec?.files) ? baseRec.files : null;
            const unmergedFiles = collectUnmergedWorkFilesQuick(member.worktreePath, baseFiles, canonicalRoot);

            const condition = {
              dimension: 'D5', code: 'UNMERGED_DONE_WORKTREE', role: wName,
              module: 'plugin/hooks/swarm-mcp-server.mjs:mergeWorktreeToMain',
              rootCause: JSON.stringify([swarmId, member.instanceId || '', member.worktreePath]),
            };
            if (unmergedFiles.length > 0) {
              const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
                ...condition,
                severity: 'P1',
                persistent: true,
                humanSummary: `@${wName} 在独立工作树 (${member.workspace}) 已报 [done]，但主控尚未调用 swarm merge 合回 ${unmergedFiles.length} 个变更文件 (${unmergedFiles.slice(0, 3).join(', ')})。`,
                detail: `worker=${wName} workspace=${member.workspace} unmergedCount=${unmergedFiles.length} files=[${unmergedFiles.join(', ')}]`,
                autoProtectionTaken: '产物仍完好保存在独立工作树目录，提醒主控立即调用 swarm({ action: "merge" }) 合入主目录',
                slug,
                env,
              });
              if (rec?.recorded) findings.push(rec.incident);
            } else resolved.add(computeIncidentFingerprint(condition));
          }
          if (resolved.size) retireAutoHealedDiagnosticCode(canonicalRoot, 'UNMERGED_DONE_WORKTREE', { slug, env, resolved });
        }
      }
    }

    // 4. GOVERNANCE_SEAL_DESYNC check (only when idle & neither decision.lock nor retro.lock is mid-write)
    //    Single-buffer read of project.json avoids double NTFS file open; benign byte drift (e.g. git checkout/restore
    //    or CRLF conversion where 100% of governance fields still match external TCB seals) auto-heals `projectSha256`.
    if (!anyActiveCliWorking) {
      const decLockExists = Boolean(safeLstat(path.join(ctrlDir, 'decision.lock')));
      const retroLockExists = Boolean(safeLstat(path.join(ctrlDir, 'retro.lock')));
      if (!decLockExists && !retroLockExists) {
        const projFile = path.join(ctrlDir, 'project.json');
        const projSt = safeLstat(projFile);
        if (projSt && !projSt.isSymbolicLink() && projSt.isFile()) {
          let projBuf = null;
          let parsedProj = null;
          try {
            projBuf = fs.readFileSync(projFile);
            const cand = JSON.parse(projBuf.toString('utf8'));
            if (validateProjectManifestObject(cand, projFile, slug).ok) {
              parsedProj = cand;
            }
          } catch {
            parsedProj = null;
          }
          if (projBuf && parsedProj) {
            const sealKeyFile = `${workspaceSealKey20(canonicalRoot)}.json`;
            const sealPath = path.join(stateRoot(), 'guards', 'decision-seals', sealKeyFile);
            const decSeal = readJsonObjectSafe(sealPath);
            if (decSeal && typeof decSeal.projectSha256 === 'string' && decSeal.projectSha256.trim()) {
              const liveProjSha = crypto.createHash('sha256').update(projBuf).digest('hex');
              if (liveProjSha !== decSeal.projectSha256.trim()) {
                const retroSealPath = path.join(stateRoot(), 'guards', 'retro-seals', sealKeyFile);
                const retroSeal = readJsonObjectSafe(retroSealPath);
                const decFieldsMatch = doesProjectMatchDecisionGovernanceFields(parsedProj, decSeal);
                const retroFieldsMatch = doesProjectMatchRetroGovernanceFields(parsedProj, retroSeal);
                if (decFieldsMatch && retroFieldsMatch) {
                  const nowIso = new Date().toISOString();
                  try {
                    atomicWriteJson(sealPath, { ...decSeal, projectSha256: liveProjSha, updatedAt: nowIso });
                    if (retroSeal && typeof retroSeal.projectSha256 === 'string') {
                      atomicWriteJson(retroSealPath, { ...retroSeal, projectSha256: liveProjSha, updatedAt: nowIso });
                    }
                  } catch {
                    /* ignore read-only stateRoot */
                  }
                  retireAutoHealedDiagnosticCode(canonicalRoot, 'GOVERNANCE_SEAL_DESYNC', { slug, env });
                } else {
                  const rec = recordSwarmDiagnosticIncident(canonicalRoot, {
                    dimension: 'D5',
                    severity: 'P1',
                    code: 'GOVERNANCE_SEAL_DESYNC',
                    role: 'system',
                    module: 'plugin/hooks/lib-decision-gate.mjs:decisionSeal',
                    humanSummary:
                      '检测到 project.json 核心治理字段与外部 TCB 治理印章 (decisionSeal) 失步，发生了绕过治理 CLI 的越权篡改。',
                    detail: `sealSha=${decSeal.projectSha256.slice(0, 12)} liveSha=${liveProjSha.slice(0, 12)}`,
                    autoProtectionTaken: '外部 TCB 治理印章已在下一回合保持强校验，拦截未授权治理字段篡改',
                    slug,
                    env,
                  });
                  if (rec?.incident) findings.push(rec.incident);
                }
              } else {
                retireAutoHealedDiagnosticCode(canonicalRoot, 'GOVERNANCE_SEAL_DESYNC', { slug, env });
              }
            }
          }
        }
      }
    }
  } catch {
    /* non-fatal post-turn audit */
  }
  return findings;
}

/**
 * Fast (<0.2ms when clean) unread diagnostics consumer for `@user-liaison` (`dispatch` / `talk` / `swarm_wait` / `status`).
 * Returns `null` when 0 unread incidents exist so normal returns stay 100% untouched.
 */
export function consumeUnreadDiagnosticsForLiaison(
  mainRoot = process.cwd(),
  { markSurfaced = true, slug = pluginSlug(), env = process.env } = {}
) {
  try {
    const localTarget = resolveProjectDiagnosticsDir(mainRoot, { slug, forceCreateLocal: false });
    if (!localTarget) return null;
    const { canonicalRoot, diagDir } = localTarget;
    const stateFile = path.join(diagDir, 'state.json');
    if (!fs.existsSync(stateFile)) return null;

    const state = readLocalDiagState(diagDir);
    const cursor = readLocalDiagCursor(diagDir);
    const allIncidents = sortedIncidentsList(state.incidents);
    if (allIncidents.length === 0) return null;

    const unread = allIncidents.filter(
      (inc) => Number(inc.seq || 0) > cursor.lastSurfacedSeq && Number(inc.seq || 0) > cursor.lastAckedSeq
    );
    if (unread.length === 0) return null;

    const globalDir = resolveGlobalDiagnosticsDir({ env, slug });
    const projectReportPath = path.join(diagDir, 'SWARM_BUG_REPORT.md');
    const globalReportPath = path.join(globalDir, 'latest.md');

    const reportMd = renderSwarmBugReportMarkdown({
      canonicalRoot,
      incidents: allIncidents,
      slug,
      projectReportPath,
      globalReportPath,
      env,
    });
    atomicWriteTextSafe(projectReportPath, reportMd);
    const globalSt = safeLstat(globalDir);
    if (!globalSt || (!globalSt.isSymbolicLink() && globalSt.isDirectory())) {
      atomicWriteTextSafe(globalReportPath, reportMd);
    }

    if (markSurfaced) {
      const maxSeq = Math.max(
        cursor.lastSurfacedSeq,
        ...unread.map((inc) => (Number.isInteger(inc.seq) ? inc.seq : 0)),
        state.headSeq
      );
      atomicWriteJson(path.join(diagDir, 'cursor.json'), {
        lastSurfacedSeq: maxSeq,
        lastAckedSeq: cursor.lastAckedSeq,
        updatedAt: new Date().toISOString(),
      });
    }

    const highestSeverity = computeHighestSeverity(unread) || 'P2';
    const briefCard = buildBriefCard({
      unreadIncidents: unread,
      slug,
      hasLocalReport: true,
    });

    return {
      hasUnread: true,
      unreadCount: unread.length,
      highestSeverity,
      incidents: unread,
      briefCard,
      projectReportPath,
      globalReportPath,
    };
  } catch {
    return null;
  }
}

/**
 * Pure read-only (<0.2ms) peek for `lib-sticky-session.mjs` (`pre-prompt-sticky`) without mutating cursor or files.
 * Checks incidents not yet acknowledged (`seq > lastAckedSeq` AND `seq > lastSurfacedSeq`).
 */
export function peekUnreadDiagnosticsSummary(mainRoot, { slug = pluginSlug() } = {}) {
  try {
    if (!mainRoot) return null;
    const localTarget = resolveProjectDiagnosticsDir(mainRoot, { slug, forceCreateLocal: false });
    if (!localTarget) return null;
    const { diagDir } = localTarget;
    if (!fs.existsSync(path.join(diagDir, 'state.json'))) return null;

    const state = readLocalDiagState(diagDir);
    const cursor = readLocalDiagCursor(diagDir);
    const unackedUnsurfaced = sortedIncidentsList(state.incidents).filter(
      (inc) => Number(inc.seq || 0) > cursor.lastAckedSeq && Number(inc.seq || 0) > cursor.lastSurfacedSeq
    );
    if (unackedUnsurfaced.length === 0) return null;

    const highestSeverity = computeHighestSeverity(unackedUnsurfaced) || 'P2';
    return {
      hasUnread: true,
      hasHighPriority: highestSeverity === 'P0' || highestSeverity === 'P1',
      unreadCount: unackedUnsurfaced.length,
      highestSeverity,
      codes: unackedUnsurfaced.slice(0, 3).map((i) => i.code),
      projectReportRelPath: `.${slug}/diagnostics/SWARM_BUG_REPORT.md`,
    };
  } catch {
    return null;
  }
}

function readGlobalIndexEntries(globalDir) {
  const idxPath = path.join(globalDir, 'index.jsonl');
  const st = safeLstat(idxPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return [];
  const out = [];
  try {
    for (const line of fs.readFileSync(idxPath, 'utf8').trim().split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      try {
        const obj = JSON.parse(t);
        if (isPlainObject(obj)) out.push(obj);
      } catch {
        /* skip */
      }
    }
  } catch {
    return [];
  }
  return out;
}

/**
 * Implements `swarm-mcp-server.mjs diagnose [status | latest | list | report | ack | clear]`.
 */
export function runDiagnosticsCliAction({
  cwd = process.cwd(),
  subcommand = 'status',
  isGlobal = false,
  message = '',
  severity = 'P1',
  role = 'user-liaison',
  slug = pluginSlug(),
  env = process.env,
} = {}) {
  const sub = String(subcommand || 'status').trim().toLowerCase();
  const canonicalRoot = resolveCanonicalSafe(cwd, slug);
  const globalDir = resolveGlobalDiagnosticsDir({ env, slug });
  const globalReportPath = path.join(globalDir, 'latest.md');
  const localTarget = resolveProjectDiagnosticsDir(canonicalRoot, { slug, forceCreateLocal: false });
  const projectDiagDir = localTarget ? localTarget.diagDir : path.join(canonicalRoot, `.${slug}`, 'diagnostics');
  const projectReportPath = path.join(projectDiagDir, 'SWARM_BUG_REPORT.md');

  if (sub === 'report') {
    const cleanMsg = String(message || '').trim();
    if (!cleanMsg) {
      const err = new Error('MISSING_BUG_MESSAGE: diagnose report requires a non-empty --message.');
      err.code = 'MISSING_BUG_MESSAGE';
      throw err;
    }
    const res = recordSwarmDiagnosticIncident(canonicalRoot, {
      dimension: 'D8',
      severity: normalizeSeverity(severity, 'P1'),
      code: 'AGENT_REPORTED_SWARM_BUG',
      role: role || 'user-liaison',
      module: 'swarm-mcp-server.mjs:diagnose-report',
      humanSummary: cleanMsg,
      detail: cleanMsg,
      autoProtectionTaken: '已通过 diagnose report 主动登记架构异常并刷新双端工单',
      forceCreateLocal: true,
      slug,
      env,
    });
    return {
      ok: true,
      action: 'diagnose',
      subcommand: 'report',
      incident: res?.incident || null,
      projectReportPath: res?.projectReportPath || projectReportPath,
      globalReportPath: res?.globalReportPath || globalReportPath,
    };
  }

  if (sub === 'ack') {
    let ackedSeq = 0;
    let cursor = { lastSurfacedSeq: 0, lastAckedSeq: 0, updatedAt: new Date().toISOString() };
    if (localTarget && fs.existsSync(path.join(localTarget.diagDir, 'state.json'))) {
      const state = readLocalDiagState(localTarget.diagDir);
      ackedSeq = state.headSeq;
      cursor = {
        lastSurfacedSeq: state.headSeq,
        lastAckedSeq: state.headSeq,
        updatedAt: new Date().toISOString(),
      };
      atomicWriteJson(path.join(localTarget.diagDir, 'cursor.json'), cursor);
    }
    return {
      ok: true,
      action: 'diagnose',
      subcommand: 'ack',
      ackedSeq,
      cursor,
      projectReportPath,
      globalReportPath,
    };
  }

  if (sub === 'clear') {
    const removed = [];
    if (isGlobal) {
      const gSt = safeLstat(globalDir);
      if (gSt && !gSt.isSymbolicLink() && gSt.isDirectory()) {
        for (const f of ['index.jsonl', 'latest.md', 'reports']) {
          const p = path.join(globalDir, f);
          if (fs.existsSync(p)) {
            clearReadOnlyAttributes(p);
            fs.rmSync(p, { recursive: true, force: true });
            removed.push(p);
          }
        }
      }
    } else if (localTarget && fs.existsSync(localTarget.diagDir)) {
      for (const f of ['state.json', 'incidents.jsonl', 'cursor.json', 'SWARM_BUG_REPORT.md']) {
        const p = path.join(localTarget.diagDir, f);
        if (fs.existsSync(p)) {
          clearReadOnlyAttributes(p);
          fs.rmSync(p, { force: true });
          removed.push(p);
        }
      }
    }
    return {
      ok: true,
      action: 'diagnose',
      subcommand: 'clear',
      scope: isGlobal ? 'global' : 'project',
      cleared: true,
      removedCount: removed.length,
    };
  }

  if (isGlobal) {
    const entries = readGlobalIndexEntries(globalDir);
    if (sub === 'list') {
      return {
        ok: true,
        action: 'diagnose',
        subcommand: 'list',
        scope: 'global',
        globalDiagnosticsDir: globalDir,
        globalReportPath,
        count: entries.length,
        incidents: entries,
      };
    }
    if (sub === 'latest') {
      const exists = Boolean(safeLstat(globalReportPath)?.isFile());
      const markdown = exists ? fs.readFileSync(globalReportPath, 'utf8') : '';
      return {
        ok: true,
        action: 'diagnose',
        subcommand: 'latest',
        scope: 'global',
        exists,
        reportPath: globalReportPath,
        incident: entries.length > 0 ? entries[entries.length - 1] : null,
        markdown,
      };
    }
    if (sub === 'status') {
      return {
        ok: true,
        action: 'diagnose',
        subcommand: 'status',
        scope: 'global',
        totalCount: entries.length,
        highestSeverity: computeHighestSeverity(entries),
        globalDiagnosticsDir: globalDir,
        globalReportPath,
        hasLatestReport: Boolean(safeLstat(globalReportPath)?.isFile()),
        incidents: entries.slice(-20),
      };
    }
  } else {
    const hasLocal = Boolean(localTarget && fs.existsSync(path.join(localTarget.diagDir, 'state.json')));
    const state = hasLocal ? readLocalDiagState(localTarget.diagDir) : { headSeq: 0, incidents: {} };
    const cursor = hasLocal ? readLocalDiagCursor(localTarget.diagDir) : { lastSurfacedSeq: 0, lastAckedSeq: 0, updatedAt: null };
    const incidents = sortedIncidentsList(state.incidents);
    const unread = incidents.filter(
      (inc) => Number(inc.seq || 0) > cursor.lastSurfacedSeq && Number(inc.seq || 0) > cursor.lastAckedSeq
    );
    const unacked = incidents.filter((inc) => Number(inc.seq || 0) > cursor.lastAckedSeq);

    if (sub === 'list') {
      return {
        ok: true,
        action: 'diagnose',
        subcommand: 'list',
        scope: 'project',
        count: incidents.length,
        unreadCount: unread.length,
        unackedCount: unacked.length,
        projectReportPath,
        globalReportPath,
        incidents,
      };
    }
    if (sub === 'latest') {
      const exists = Boolean(safeLstat(projectReportPath)?.isFile());
      const markdown = exists ? fs.readFileSync(projectReportPath, 'utf8') : '';
      const latestBySeq = [...incidents].sort((a, b) => Number(b.seq || 0) - Number(a.seq || 0))[0] || null;
      return {
        ok: true,
        action: 'diagnose',
        subcommand: 'latest',
        scope: 'project',
        exists,
        reportPath: projectReportPath,
        globalReportPath,
        incident: latestBySeq,
        markdown,
      };
    }
    if (sub === 'status') {
      return {
        ok: true,
        action: 'diagnose',
        subcommand: 'status',
        scope: 'project',
        hasUnread: unread.length > 0,
        unreadCount: unread.length,
        unackedCount: unacked.length,
        totalCount: incidents.length,
        highestSeverity: computeHighestSeverity(unacked.length > 0 ? unacked : incidents),
        cursor,
        projectDiagnosticsDir: projectDiagDir,
        globalDiagnosticsDir: globalDir,
        projectReportPath,
        globalReportPath,
        incidents,
      };
    }
  }

  const err = new Error(
    `INVALID_DIAGNOSE_SUBCOMMAND: Unknown diagnose subcommand "${subcommand}" (expected status, latest, list, report, ack, or clear).`
  );
  err.code = 'INVALID_DIAGNOSE_SUBCOMMAND';
  throw err;
}

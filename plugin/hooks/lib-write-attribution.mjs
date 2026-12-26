/**
 * TCB Turn Write-Attribution Ledger & Portable Subagent Identity Bridge (`lib-write-attribution.mjs` v2.4.2).
 *
 * Single Responsibility (Layer 1 -> depends only on `lib-swarm-scope.mjs`, zero circular imports):
 *   1. Re-exports `inspectTranscriptSubagentIdentity` (with O(1) disk caching) as `inspectPortableSubagentTranscript`.
 *   2. Records per-workspace Ring-1 hook write & shell-execution attribution in external TCB state
 *      (`<stateRoot()>/guards/write-attribution/<wsHash>.json`) so Ring-2 post-turn verification never
 *      destructively rolls back files authored by other concurrent members, the user, or external scripts.
 */
import { withStateLock } from './lib-state-lock.mjs';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  inspectTranscriptSubagentIdentity,
  isPlainObject,
  pluginSlug,
  stateRoot,
} from './lib-swarm-scope.mjs';

const MAX_ATTRIBUTION_ENTRIES = 600;
const ATTRIBUTION_RETENTION_MS = 6 * 3600 * 1000;

export function inspectPortableSubagentTranscript(transcriptPath, slug = pluginSlug(), preloadedPrefix = null) {
  return inspectTranscriptSubagentIdentity(transcriptPath, slug, preloadedPrefix);
}

function workspaceAttributionHash(resolvedCwd) {
  const abs = path.resolve(resolvedCwd || process.cwd());
  const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
  return crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
}

function attributionDir() {
  const d = path.join(stateRoot(), 'guards', 'write-attribution');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function attributionFilePath(resolvedCwd) {
  return path.join(attributionDir(), `${workspaceAttributionHash(resolvedCwd)}.json`);
}

function normalizeRelWorkspacePath(canonicalRoot, rawFilePath) {
  if (typeof rawFilePath !== 'string' || !rawFilePath.trim()) return null;
  const abs = path.resolve(canonicalRoot, rawFilePath);
  const rel = path.relative(canonicalRoot, abs);
  if (!rel || rel === '.' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

export function readWorkspaceWriteAttribution(cwd = process.cwd(), slug = pluginSlug()) {
  const canonicalRoot = path.resolve(cwd);
  const file = attributionFilePath(canonicalRoot);
  try {
    const lst = fs.lstatSync(file);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isPlainObject(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function recordWorkspaceWriteAttribution(
  cwd,
  {
    actorRole = null,
    isForeground = false,
    isSubagent = false,
    sessionId = '',
    filePaths = [],
    kind = 'write',
    allowed = true,
    slug = pluginSlug(),
    nowMs = Date.now(),
  } = {}
) {
  const canonicalRoot = path.resolve(cwd || process.cwd());
  const normActor = actorRole
    ? String(actorRole).trim().replace(/^@+/, '').toLowerCase()
    : isForeground
      ? '__foreground__'
      : isSubagent
        ? '__unmapped_subagent__'
        : '__unknown__';

  try {
    withStateLock(attributionFilePath(canonicalRoot), () => {
      const existing = readWorkspaceWriteAttribution(canonicalRoot, slug);
      const cutoff = nowMs - ATTRIBUTION_RETENTION_MS;
      const prevEvents = Array.isArray(existing?.events)
        ? existing.events.filter((e) => isPlainObject(e) && Number(e.ts || 0) >= cutoff)
        : [];

      const relList = [];
      for (const fp of Array.isArray(filePaths) ? filePaths : []) {
        const rel = normalizeRelWorkspacePath(canonicalRoot, fp);
        if (rel && !FORBIDDEN_OBJECT_KEYS.has(rel)) relList.push(rel);
      }

      prevEvents.push({
        actor: normActor,
        sessionId: String(sessionId || '').slice(0, 96),
        kind: kind === 'bash' ? 'bash' : 'write',
        allowed: Boolean(allowed),
        paths: relList,
        ts: nowMs,
      });

      const trimmedEvents =
        prevEvents.length > MAX_ATTRIBUTION_ENTRIES
          ? prevEvents.slice(prevEvents.length - MAX_ATTRIBUTION_ENTRIES)
          : prevEvents;

      atomicWriteJson(attributionFilePath(canonicalRoot), {
        schemaVersion: '2.4.2',
        workspaceRoot: canonicalRoot,
        updatedAtMs: nowMs,
        events: trimmedEvents,
      });
    });
  } catch {
    /* non-fatal attribution ledger write */
  }
}

/**
 * A path-specific write, including a blocked self-write followed by a real
 * mutation of the protected path, is evidence. Shell activity alone never is.
 */
export function queryPathWriteAttribution(attrState, relPosix, targetRole, sinceMs = 0) {
  if (!Array.isArray(attrState?.events)) return 'unknown';
  const role = String(targetRole || '').trim().replace(/^@+/, '').toLowerCase();
  const norm = p => process.platform === 'win32' ? String(p).toLowerCase() : p;
  let latest = -1;
  let result = 'unknown';
  for (const ev of attrState.events) {
    if (ev?.kind !== 'write' || !ev.actor || !Array.isArray(ev.paths)) continue;
    if (ev.allowed === false && ev.actor !== role) continue;
    const ts = Number(ev.ts);
    if (!Number.isFinite(ts) || ts < sinceMs || ts < latest || !ev.paths.some(p => norm(p) === norm(relPosix))) continue;
    const writer = ev.actor === role ? 'self' : 'other';
    result = ts === latest && result !== writer ? 'other' : writer;
    latest = ts;
  }
  return result;
}

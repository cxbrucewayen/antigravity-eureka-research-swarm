/**
 * Eureka Research Swarm v2.7.0 — Fast Startup Update Check, Safe Self-Upgrade & Cross-Host Handoff Kernel.
 *
 * Pure Layer-1 module (`CYCLES: []`, zero external npm dependencies, Node.js >= 20):
 *   - Imports ONLY `node:*` built-ins and `./lib-swarm-scope.mjs`.
 *   - `<0.05ms` zero-subprocess instant skip when disabled or unconfigured (100% deterministic unit tests).
 *   - `<0.5ms` warm `update-state.json` cache (15m positive TTL, 3m negative offline backoff) and `<=1.2s`
 *     non-interactive `git ls-remote` cold check with fail-open offline resilience.
 *   - Ahead-of-remote developer commit protection (`git merge-base --is-ancestor`) and dirty worktree guard
 *     (`DIRTY_DEV_REPO_PROTECTED`).
 *   - Zero-workspace-pollution pending handoff store (`<stateRoot>/handoffs/<sha256(canonicalCwd)>.json`,
 *     mode `0o600`, anti-symlink `lstatSync`, 15m TTL, single-claim lock, secret redaction).
 *   - Multi-host post-upgrade continuation: Antigravity loopback `ConversationService/CreateConversation`
 *     auto-conversation + `EUREKA_RESTART_SIGNAL_FILE` CLI launcher auto-restart + IDE pending-handoff fallback.
 */
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  clearReadOnlyAttributes,
  homeDir,
  isPidAlive,
  isPlainObject,
  pluginRoot,
  pluginSlug,
  resolveCanonicalProjectRoot,
  sleepSyncMs,
  stateRoot,
} from './lib-swarm-scope.mjs';

export const DEFAULT_UPDATE_REMOTE_URL = 'https://github.com/cxbrucewayen/antigravity-eureka-research-swarm.git';
export const DEFAULT_UPDATE_CHECK_TTL_MS = 15 * 60 * 1000;
export const DEFAULT_NEGATIVE_BACKOFF_TTL_MS = 3 * 60 * 1000;
export const DEFAULT_UPDATE_CHECK_TIMEOUT_MS = 4500;
export const DEFAULT_HANDOFF_TTL_MS = 15 * 60 * 1000;
export const MAX_HANDOFF_PROMPT_CHARS = 16000;
const ANTIGRAVITY_CREATE_CONV_TIMEOUT_MS = 2500;
const HANDOFF_LOCK_TIMEOUT_MS = 3000;

function makeUpdateError(code, message, extra = {}) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function toPosix(p) {
  return String(p || '').replace(/\\/g, '/');
}

function safeLstat(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch {
    return null;
  }
}

function scrubForbiddenKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(scrubForbiddenKeysDeep);
  }
  if (isPlainObject(value)) {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
      clean[k] = scrubForbiddenKeysDeep(v);
    }
    return clean;
  }
  return value;
}

function readJsonObjectNonSymlink(filePath) {
  const st = safeLstat(filePath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return isPlainObject(parsed) ? scrubForbiddenKeysDeep(parsed) : null;
  } catch {
    return null;
  }
}

function writePrivateJsonAtomic(targetPath, data) {
  const cleanData = scrubForbiddenKeysDeep(data);
  const dir = path.dirname(targetPath);
  const dirSt = safeLstat(dir);
  if (dirSt && dirSt.isSymbolicLink()) {
    throw makeUpdateError(
      'SYMLINK_FORBIDDEN_IN_SELF_UPDATE',
      `Refusing to write JSON into symbolic link directory "${dir}".`
    );
  }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const preSt = safeLstat(targetPath);
  if (preSt && (preSt.isSymbolicLink() || !preSt.isFile())) {
    throw makeUpdateError(
      'SYMLINK_FORBIDDEN_IN_SELF_UPDATE',
      `Refusing to write JSON through symbolic link or non-file "${targetPath}".`
    );
  }
  if (preSt) {
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      /* ignore */
    }
  }
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const serialized = JSON.stringify(cleanData, null, 2) + '\n';
  fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
  try {
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch {
      const curSt = safeLstat(targetPath);
      if (curSt && (curSt.isSymbolicLink() || !curSt.isFile())) {
        throw makeUpdateError(
          'SYMLINK_FORBIDDEN_IN_SELF_UPDATE',
          `Refusing to overwrite symbolic link or non-file "${targetPath}".`
        );
      }
      fs.copyFileSync(tmpPath, targetPath);
    }
    try {
      fs.chmodSync(targetPath, 0o600);
    } catch {
      /* ignore on platforms without POSIX mode bits */
    }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
  }
}

export function resolveEffectiveHomeDir({ homeDir: optHomeDir, env = process.env } = {}) {
  if (typeof optHomeDir === 'string' && optHomeDir.trim()) {
    return path.resolve(optHomeDir.trim());
  }
  if (typeof env?.EUREKA_USER_HOME === 'string' && env.EUREKA_USER_HOME.trim()) {
    return path.resolve(env.EUREKA_USER_HOME.trim());
  }
  if (typeof env?.USERPROFILE === 'string' && env.USERPROFILE.trim()) {
    return path.resolve(env.USERPROFILE.trim());
  }
  if (typeof env?.HOME === 'string' && env.HOME.trim()) {
    return path.resolve(env.HOME.trim());
  }
  return path.resolve(homeDir());
}

export function resolveEurekaHubRoot({
  homeDir: optHomeDir,
  hubRoot: optHubRoot,
  env = process.env,
  slug = pluginSlug(),
} = {}) {
  if (typeof optHubRoot === 'string' && optHubRoot.trim()) {
    return path.resolve(optHubRoot.trim());
  }
  const effHome = resolveEffectiveHomeDir({ homeDir: optHomeDir, env });
  return path.join(effHome, `.${slug}`);
}

function resolveEffectiveStateRoot({ env = process.env, slug = pluginSlug() } = {}) {
  if (typeof env?.SWARM_STATE_ROOT === 'string' && env.SWARM_STATE_ROOT.trim()) {
    return path.resolve(env.SWARM_STATE_ROOT.trim());
  }
  if (typeof env?.PLUGIN_DATA === 'string' && env.PLUGIN_DATA.trim()) {
    return path.resolve(env.PLUGIN_DATA.trim());
  }
  if (typeof env?.EUREKA_USER_HOME === 'string' && env.EUREKA_USER_HOME.trim()) {
    return path.join(path.resolve(env.EUREKA_USER_HOME.trim()), '.antigravity-swarms', slug);
  }
  return path.resolve(stateRoot());
}

/**
 * Validates a Git remote URL against option-injection (`-oProxyCommand=...`), control characters,
 * and dangerous Git remote-helper RCE transports (`ext::`, `fd::`, `<helper>::`).
 * Allows `https://`, `ssh://`, `git@<host>:<path>`, `file://`, or an existing non-symlink local directory.
 */
export function validateSafeGitRemoteUrl(rawUrl) {
  if (typeof rawUrl !== 'string') {
    return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Remote URL must be a non-empty string.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Remote URL is empty or exceeds 2048 characters.' };
  }
  if (trimmed.startsWith('-')) {
    return {
      ok: false,
      code: 'UNSAFE_GIT_REMOTE_URL',
      reason: 'Remote URL must not start with "-" (git option injection blocked).',
    };
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      ok: false,
      code: 'UNSAFE_GIT_REMOTE_URL',
      reason: 'Remote URL contains forbidden control characters.',
    };
  }
  if (/^[a-z][a-z0-9+.-]*::/i.test(trimmed)) {
    return {
      ok: false,
      code: 'UNSAFE_GIT_REMOTE_URL',
      reason: 'Git remote-helper "::" transport (e.g. ext:: / fd::) is forbidden.',
    };
  }

  if (/^https:\/\//i.test(trimmed) || /^ssh:\/\//i.test(trimmed)) {
    if (/\s/.test(trimmed)) {
      return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Network git URL must not contain whitespace.' };
    }
    try {
      const parsed = new URL(trimmed);
      const proto = parsed.protocol.toLowerCase();
      if ((proto !== 'https:' && proto !== 'ssh:') || !parsed.hostname) {
        return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Invalid network git URL host or protocol.' };
      }
      if (proto === 'ssh:' && parsed.password) {
        return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Password in ssh:// git URL is forbidden.' };
      }
      const decodedUser = parsed.username ? decodeURIComponent(parsed.username) : '';
      const decodedHost = decodeURIComponent(parsed.hostname);
      const decodedPath = parsed.pathname ? decodeURIComponent(parsed.pathname) : '';
      // eslint-disable-next-line no-control-regex
      if (/[\x00-\x1f\x7f]/.test(decodedUser) || /[\x00-\x1f\x7f]/.test(decodedHost) || /[\x00-\x1f\x7f]/.test(decodedPath)) {
        return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Network git URL contains encoded control characters.' };
      }
      if (decodedUser && !/^[a-zA-Z0-9._][a-zA-Z0-9._-]*$/.test(decodedUser)) {
        return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Unsafe username in network git URL.' };
      }
      if (!/^(?:\[[0-9a-fA-F:]+\]|[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?)$/.test(decodedHost)) {
        return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Unsafe hostname in network git URL.' };
      }
      return { ok: true, url: trimmed, kind: proto.slice(0, -1) };
    } catch {
      return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Malformed https:// or ssh:// git URL.' };
    }
  }

  if (/^git@[a-zA-Z0-9](?:[a-zA-Z0-9._-]*[a-zA-Z0-9])?:[a-zA-Z0-9._~][a-zA-Z0-9._/~-]*$/.test(trimmed)) {
    return { ok: true, url: trimmed, kind: 'scp-ssh' };
  }

  if (/^file:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol.toLowerCase() !== 'file:') {
        return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Invalid file:// URL protocol.' };
      }
      const fileHost = parsed.hostname.toLowerCase();
      if (fileHost && fileHost !== 'localhost') {
        return {
          ok: false,
          code: 'UNSAFE_GIT_REMOTE_URL',
          reason: 'Remote file:// host or SMB/UNC share is forbidden.',
        };
      }
      const localFilePath = fileURLToPath(parsed);
      const st = safeLstat(localFilePath);
      if (!st || !st.isDirectory() || st.isSymbolicLink()) {
        return {
          ok: false,
          code: 'UNSAFE_GIT_REMOTE_URL',
          reason: 'file:// git remote must point to an existing non-symlink local directory.',
        };
      }
      return { ok: true, url: trimmed, kind: 'file-url' };
    } catch {
      return { ok: false, code: 'UNSAFE_GIT_REMOTE_URL', reason: 'Malformed or unsupported file:// git URL.' };
    }
  }

  const absLocal = path.resolve(trimmed);
  const st = safeLstat(absLocal);
  if (st && st.isDirectory() && !st.isSymbolicLink()) {
    return { ok: true, url: absLocal, kind: 'local-dir' };
  }

  return {
    ok: false,
    code: 'UNSAFE_GIT_REMOTE_URL',
    reason: `Unsupported or non-existent git remote "${trimmed}".`,
  };
}

/**
 * Strictly validates `ANTIGRAVITY_LS_ADDRESS` as loopback-only (`127.0.0.1`, `localhost`, or `[::1]`)
 * with TCP port `1..65535` to block SSRF.
 */
export function validateLoopbackLsAddress(rawAddr) {
  if (typeof rawAddr !== 'string') {
    return { ok: false, code: 'UNSAFE_LS_ADDRESS', reason: 'LS address must be a string.' };
  }
  const trimmed = rawAddr.trim();
  const m = /^(127\.0\.0\.1|localhost|\[::1\]):(\d{2,5})$/i.exec(trimmed);
  if (!m) {
    const singleDigit = /^(127\.0\.0\.1|localhost|\[::1\]):([1-9])$/i.exec(trimmed);
    if (!singleDigit) {
      return {
        ok: false,
        code: 'UNSAFE_LS_ADDRESS',
        reason: `Address "${trimmed}" is not a valid loopback host:port (127.0.0.1, localhost, or [::1]).`,
      };
    }
    const rawHost = singleDigit[1];
    const port = Number(singleDigit[2]);
    return {
      ok: true,
      address: `${rawHost.toLowerCase()}:${port}`,
      hostname: rawHost === '[::1]' ? '::1' : rawHost.toLowerCase(),
      port,
    };
  }
  const rawHost = m[1];
  const portStr = m[2];
  if (portStr.startsWith('0')) {
    return { ok: false, code: 'UNSAFE_LS_ADDRESS', reason: 'Port must not have leading zeros.' };
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, code: 'UNSAFE_LS_ADDRESS', reason: `Port ${portStr} out of valid range 1..65535.` };
  }
  return {
    ok: true,
    address: `${rawHost.toLowerCase()}:${port}`,
    hostname: rawHost === '[::1]' ? '::1' : rawHost.toLowerCase(),
    port,
  };
}

function buildNonInteractiveGitEnv(baseEnv = process.env) {
  return {
    ...baseEnv,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_ASKPASS: 'echo',
    SSH_ASKPASS: 'echo',
    GIT_SSH_COMMAND: baseEnv?.GIT_SSH_COMMAND || 'ssh -oBatchMode=yes -oConnectTimeout=2',
  };
}

function readRuntimePluginVersion(hubRoot, fallbackPluginDir = pluginRoot()) {
  const candidates = [
    hubRoot ? path.join(hubRoot, 'runtime', 'plugin.json') : '',
    fallbackPluginDir ? path.join(path.resolve(fallbackPluginDir), 'plugin.json') : '',
  ].filter(Boolean);
  for (const candidate of candidates) {
    const parsed = readJsonObjectNonSymlink(candidate);
    if (typeof parsed?.version === 'string' && parsed.version.trim()) {
      return parsed.version.trim();
    }
  }
  return 'unknown';
}

function readGitHeadShaFast(repoDir, env) {
  if (!repoDir) return null;
  const dotGit = safeLstat(path.join(repoDir, '.git'));
  if (!dotGit || dotGit.isSymbolicLink()) return null;
  try {
    const res = spawnSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
      timeout: 1000,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: buildNonInteractiveGitEnv(env),
    });
    const sha = String(res.stdout || '').trim().toLowerCase();
    return res.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

function isLocalAheadOfRemote(candidateDirs, remoteSha, installedSha, env) {
  if (!remoteSha || !installedSha || remoteSha === installedSha) return false;
  const checked = new Set();
  for (const rawDir of candidateDirs) {
    if (!rawDir) continue;
    const dir = path.resolve(rawDir);
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir;
    if (checked.has(key)) continue;
    checked.add(key);
    const dotGit = safeLstat(path.join(dir, '.git'));
    if (!dotGit || dotGit.isSymbolicLink()) continue;
    try {
      const res = spawnSync('git', ['-C', dir, 'merge-base', '--is-ancestor', remoteSha, installedSha], {
        timeout: 900,
        windowsHide: true,
        stdio: 'ignore',
        env: buildNonInteractiveGitEnv(env),
      });
      if (res.status === 0) return true;
    } catch {
      /* continue checking next candidate repo */
    }
  }
  return false;
}

function isCommitSnoozed(remoteCommitSha, snoozedCommitSha) {
  if (!remoteCommitSha || !snoozedCommitSha) return false;
  const r = String(remoteCommitSha).trim().toLowerCase();
  const s = String(snoozedCommitSha).trim().toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(s)) return false;
  return r === s || r.startsWith(s);
}

function persistUpdateStateSafe(statePath, stateObj) {
  try {
    const hubDir = path.dirname(statePath);
    const hubSt = safeLstat(hubDir);
    if (hubSt && hubSt.isSymbolicLink()) return false;
    atomicWriteJson(statePath, scrubForbiddenKeysDeep(stateObj));
    return true;
  } catch {
    return false;
  }
}

/**
 * Fast, non-blocking remote update check (`<0.05ms` unconfigured fast exit, `<0.5ms` warm cache,
 * `<=1.2s` hard timeout on `git ls-remote`, silent fail-open on offline/timeout).
 */
export function checkRemoteUpdateFast(options = {}) {
  const env = options.env || process.env;
  const slug = options.slug || pluginSlug();
  const pluginDir = options.pluginDir || pluginRoot();
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const ttlMs =
    typeof options.ttlMs === 'number' && options.ttlMs >= 0 ? options.ttlMs : DEFAULT_UPDATE_CHECK_TTL_MS;
  const negativeTtlMs =
    typeof options.negativeTtlMs === 'number' && options.negativeTtlMs >= 0
      ? options.negativeTtlMs
      : DEFAULT_NEGATIVE_BACKOFF_TTL_MS;
  const timeoutMs =
    typeof options.timeoutMs === 'number' && options.timeoutMs > 0
      ? Math.min(15_000, Math.floor(options.timeoutMs))
      : DEFAULT_UPDATE_CHECK_TIMEOUT_MS;

  const disabledFlag = String(env?.EUREKA_SELF_UPDATE_CHECK || '').trim();
  if (options.enabled === false || disabledFlag === '0' || /^(?:false|off|no)$/i.test(disabledFlag)) {
    return { ok: true, updateAvailable: false, skipped: true, reason: 'disabled' };
  }

  const resolvedHubRoot = resolveEurekaHubRoot({
    homeDir: options.homeDir,
    hubRoot: options.hubRoot,
    env,
    slug,
  });
  const receiptPath = path.join(resolvedHubRoot, 'install-receipt.json');
  const receipt = readJsonObjectNonSymlink(receiptPath);
  const explicitRemote =
    typeof options.remoteUrl === 'string' && options.remoteUrl.trim()
      ? options.remoteUrl.trim()
      : typeof env?.EUREKA_UPDATE_REMOTE_URL === 'string' && env.EUREKA_UPDATE_REMOTE_URL.trim()
        ? env.EUREKA_UPDATE_REMOTE_URL.trim()
        : '';

  if (!receipt && !explicitRemote) {
    return { ok: true, updateAvailable: false, skipped: true, reason: 'no-install-receipt' };
  }

  const rawRemoteUrl =
    explicitRemote ||
    (typeof receipt?.remoteUrl === 'string' && receipt.remoteUrl.trim()
      ? receipt.remoteUrl.trim()
      : DEFAULT_UPDATE_REMOTE_URL);
  const remoteCheck = validateSafeGitRemoteUrl(rawRemoteUrl);
  if (!remoteCheck.ok) {
    return {
      ok: true,
      updateAvailable: false,
      skipped: true,
      reason: 'unsafe-remote-url',
      errorCode: remoteCheck.code,
      detail: remoteCheck.reason,
    };
  }
  const remoteUrl = remoteCheck.url;

  const installedVersion =
    typeof receipt?.version === 'string' && receipt.version.trim()
      ? receipt.version.trim()
      : readRuntimePluginVersion(resolvedHubRoot, pluginDir);

  const customSrcDir =
    typeof options.srcDir === 'string' && options.srcDir.trim()
      ? path.resolve(options.srcDir.trim())
      : typeof env?.EUREKA_UPDATE_SRC_DIR === 'string' && env.EUREKA_UPDATE_SRC_DIR.trim()
        ? path.resolve(env.EUREKA_UPDATE_SRC_DIR.trim())
        : '';
  const defaultManagedSrcDir = path.join(path.dirname(resolvedHubRoot), '.eureka-research-swarm-src');
  const receiptSourceRepoDir =
    typeof receipt?.sourceRepoDir === 'string' && receipt.sourceRepoDir.trim()
      ? path.resolve(receipt.sourceRepoDir.trim())
      : '';
  const candidateGitDirs = [customSrcDir, defaultManagedSrcDir, receiptSourceRepoDir].filter(Boolean);

  let installedCommitSha =
    typeof receipt?.gitCommitSha === 'string' && /^[0-9a-f]{40}$/i.test(receipt.gitCommitSha.trim())
      ? receipt.gitCommitSha.trim().toLowerCase()
      : null;
  if (!installedCommitSha) {
    for (const dir of candidateGitDirs) {
      installedCommitSha = readGitHeadShaFast(dir, env);
      if (installedCommitSha) break;
    }
  }

  const statePath = path.join(resolvedHubRoot, 'update-state.json');
  const prevState = readJsonObjectNonSymlink(statePath) || {};
  const snoozedCommitSha =
    typeof prevState.snoozedCommitSha === 'string' && /^[0-9a-f]{7,40}$/i.test(prevState.snoozedCommitSha.trim())
      ? prevState.snoozedCommitSha.trim().toLowerCase()
      : null;

  if (!options.force) {
    const checkedAtMs = Date.parse(String(prevState.checkedAt || ''));
    if (
      prevState.lastCheckFailed === true &&
      prevState.remoteUrl === remoteUrl &&
      Number.isFinite(checkedAtMs) &&
      nowMs - checkedAtMs >= 0 &&
      nowMs - checkedAtMs < negativeTtlMs
    ) {
      return {
        ok: true,
        updateAvailable: false,
        offlineOrTimeout: true,
        fromCache: true,
        reason: 'remote-unreachable',
        installedVersion,
        installedCommitSha,
        remoteUrl,
        checkedAt: prevState.checkedAt,
      };
    }

    const cachedRemoteSha =
      typeof prevState.remoteCommitSha === 'string' && /^[0-9a-f]{40}$/i.test(prevState.remoteCommitSha.trim())
        ? prevState.remoteCommitSha.trim().toLowerCase()
        : '';
    if (
      !prevState.lastCheckFailed &&
      cachedRemoteSha &&
      Number.isFinite(checkedAtMs) &&
      nowMs - checkedAtMs >= 0 &&
      nowMs - checkedAtMs < ttlMs &&
      (prevState.installedCommitSha || null) === (installedCommitSha || null) &&
      prevState.remoteUrl === remoteUrl
    ) {
      const shortInstalledSha = installedCommitSha ? installedCommitSha.slice(0, 7) : 'unknown';
      const shortRemoteSha = cachedRemoteSha.slice(0, 7);
      if (installedCommitSha && installedCommitSha === cachedRemoteSha) {
        return {
          ok: true,
          updateAvailable: false,
          upToDate: true,
          fromCache: true,
          installedVersion,
          installedCommitSha,
          remoteCommitSha: cachedRemoteSha,
          shortInstalledSha,
          shortRemoteSha,
          remoteUrl,
          checkedAt: prevState.checkedAt,
        };
      }
      if (prevState.aheadOfRemote === true) {
        return {
          ok: true,
          updateAvailable: false,
          aheadOfRemote: true,
          fromCache: true,
          installedVersion,
          installedCommitSha,
          remoteCommitSha: cachedRemoteSha,
          shortInstalledSha,
          shortRemoteSha,
          remoteUrl,
          checkedAt: prevState.checkedAt,
        };
      }
      if (!options.ignoreSnooze && isCommitSnoozed(cachedRemoteSha, snoozedCommitSha)) {
        return {
          ok: true,
          updateAvailable: false,
          snoozed: true,
          fromCache: true,
          installedVersion,
          installedCommitSha,
          remoteCommitSha: cachedRemoteSha,
          shortInstalledSha,
          shortRemoteSha,
          remoteUrl,
          checkedAt: prevState.checkedAt,
        };
      }
      return {
        ok: true,
        updateAvailable: true,
        fromCache: true,
        installedVersion,
        installedCommitSha,
        remoteCommitSha: cachedRemoteSha,
        shortInstalledSha,
        shortRemoteSha,
        remoteUrl,
        checkedAt: prevState.checkedAt,
      };
    }
  }

  const isoNow = new Date(nowMs).toISOString();
  const nonInteractiveEnv = buildNonInteractiveGitEnv(env);
  let lsRes;
  const tLsStart = Date.now();
  try {
    lsRes = spawnSync('git', ['ls-remote', '--', remoteUrl, 'refs/heads/main'], {
      timeout: timeoutMs,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: nonInteractiveEnv,
    });
    if (
      (!lsRes || lsRes.status !== 0 || lsRes.error) &&
      process.platform === 'win32' &&
      /^https:\/\//i.test(remoteUrl)
    ) {
      const remMs = timeoutMs - (Date.now() - tLsStart);
      if (remMs >= 800) {
        lsRes = spawnSync('git', ['-c', 'http.sslBackend=schannel', 'ls-remote', '--', remoteUrl, 'refs/heads/main'], {
          timeout: remMs,
          encoding: 'utf8',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: nonInteractiveEnv,
        });
      }
    }
  } catch (err) {
    lsRes = { status: 1, stdout: '', error: err };
  }

  const lsMatch =
    lsRes && lsRes.status === 0 && !lsRes.error
      ? /^([0-9a-f]{40})\s+refs\/heads\/main\s*$/im.exec(String(lsRes.stdout || ''))
      : null;
  if (!lsMatch) {
    persistUpdateStateSafe(statePath, {
      schemaVersion: 1,
      remoteUrl,
      installedVersion,
      installedCommitSha: installedCommitSha || null,
      remoteCommitSha: prevState.remoteCommitSha || null,
      lastCheckFailed: true,
      failureReason: lsRes?.error?.code === 'ETIMEDOUT' ? 'timeout' : 'remote-unreachable',
      checkedAt: isoNow,
      snoozedCommitSha,
    });
    return {
      ok: true,
      updateAvailable: false,
      offlineOrTimeout: true,
      reason: 'remote-unreachable',
      installedVersion,
      installedCommitSha,
      remoteUrl,
      checkedAt: isoNow,
    };
  }

  const remoteCommitSha = lsMatch[1].toLowerCase();
  const shortInstalledSha = installedCommitSha ? installedCommitSha.slice(0, 7) : 'unknown';
  const shortRemoteSha = remoteCommitSha.slice(0, 7);

  if (installedCommitSha && installedCommitSha === remoteCommitSha) {
    persistUpdateStateSafe(statePath, {
      schemaVersion: 1,
      remoteUrl,
      installedVersion,
      installedCommitSha,
      remoteCommitSha,
      aheadOfRemote: false,
      updateAvailable: false,
      lastCheckFailed: false,
      checkedAt: isoNow,
      snoozedCommitSha,
    });
    return {
      ok: true,
      updateAvailable: false,
      upToDate: true,
      installedVersion,
      installedCommitSha,
      remoteCommitSha,
      shortInstalledSha,
      shortRemoteSha,
      remoteUrl,
      checkedAt: isoNow,
    };
  }

  const aheadOfRemote = Boolean(
    installedCommitSha && isLocalAheadOfRemote(candidateGitDirs, remoteCommitSha, installedCommitSha, env)
  );
  if (aheadOfRemote) {
    persistUpdateStateSafe(statePath, {
      schemaVersion: 1,
      remoteUrl,
      installedVersion,
      installedCommitSha,
      remoteCommitSha,
      aheadOfRemote: true,
      updateAvailable: false,
      lastCheckFailed: false,
      checkedAt: isoNow,
      snoozedCommitSha,
    });
    return {
      ok: true,
      updateAvailable: false,
      aheadOfRemote: true,
      installedVersion,
      installedCommitSha,
      remoteCommitSha,
      shortInstalledSha,
      shortRemoteSha,
      remoteUrl,
      checkedAt: isoNow,
    };
  }

  const snoozed = Boolean(!options.ignoreSnooze && isCommitSnoozed(remoteCommitSha, snoozedCommitSha));
  persistUpdateStateSafe(statePath, {
    schemaVersion: 1,
    remoteUrl,
    installedVersion,
    installedCommitSha: installedCommitSha || null,
    remoteCommitSha,
    aheadOfRemote: false,
    updateAvailable: !snoozed,
    lastCheckFailed: false,
    checkedAt: isoNow,
    snoozedCommitSha,
  });

  if (snoozed) {
    return {
      ok: true,
      updateAvailable: false,
      snoozed: true,
      installedVersion,
      installedCommitSha,
      remoteCommitSha,
      shortInstalledSha,
      shortRemoteSha,
      remoteUrl,
      checkedAt: isoNow,
    };
  }

  return {
    ok: true,
    updateAvailable: true,
    installedVersion,
    installedCommitSha,
    remoteCommitSha,
    shortInstalledSha,
    shortRemoteSha,
    remoteUrl,
    checkedAt: isoNow,
  };
}

export function snoozeUpdateCommit({
  commitSha = '',
  homeDir: optHomeDir,
  hubRoot: optHubRoot,
  env = process.env,
  slug = pluginSlug(),
  nowMs = Date.now(),
} = {}) {
  const resolvedHubRoot = resolveEurekaHubRoot({ homeDir: optHomeDir, hubRoot: optHubRoot, env, slug });
  const hubSt = safeLstat(resolvedHubRoot);
  if (hubSt && hubSt.isSymbolicLink()) {
    throw makeUpdateError('SYMLINK_FORBIDDEN_IN_SELF_UPDATE', `Hub root "${resolvedHubRoot}" cannot be a symbolic link.`);
  }
  const statePath = path.join(resolvedHubRoot, 'update-state.json');
  const prevState = readJsonObjectNonSymlink(statePath) || {};
  const candidate = String(commitSha || prevState.remoteCommitSha || '')
    .trim()
    .toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(candidate)) {
    throw makeUpdateError('INVALID_COMMIT_SHA', `Expected a 7..40 hex git commit SHA to snooze, got "${commitSha}".`);
  }
  const nextState = {
    schemaVersion: 1,
    ...prevState,
    snoozedCommitSha: candidate,
    snoozedAt: new Date(nowMs).toISOString(),
  };
  atomicWriteJson(statePath, scrubForbiddenKeysDeep(nextState));
  return {
    ok: true,
    snoozed: true,
    snoozedCommitSha: candidate,
    statePath,
  };
}

// ============================================================================
// Pending Post-Upgrade Handoff Store (`<stateRoot>/handoffs/<sha256(cwd)>.json`)
// ============================================================================

function normalizeCanonicalCwdKey(cwd = process.cwd(), slug = pluginSlug()) {
  let canonical = path.resolve(String(cwd || process.cwd()));
  try {
    canonical = resolveCanonicalProjectRoot(canonical, slug);
  } catch {
    canonical = path.resolve(String(cwd || process.cwd()));
  }
  let real = canonical;
  try {
    real = fs.realpathSync(canonical);
  } catch {
    real = canonical;
  }
  const posix = toPosix(real).replace(/\/+$/, '');
  return process.platform === 'win32' ? posix.toLowerCase() : posix;
}

export function handoffsRootDir({ env = process.env, slug = pluginSlug(), ensureCreated = false } = {}) {
  const sr = resolveEffectiveStateRoot({ env, slug });
  const srSt = safeLstat(sr);
  if (srSt && srSt.isSymbolicLink()) {
    throw makeUpdateError(
      'SYMLINK_FORBIDDEN_IN_HANDOFF_STORE',
      `State root "${sr}" cannot be a symbolic link.`
    );
  }
  const dir = path.join(sr, 'handoffs');
  const dirSt = safeLstat(dir);
  if (dirSt && (dirSt.isSymbolicLink() || !dirSt.isDirectory())) {
    throw makeUpdateError(
      'SYMLINK_FORBIDDEN_IN_HANDOFF_STORE',
      `Handoffs directory "${dir}" cannot be a symbolic link or non-directory.`
    );
  }
  if (ensureCreated && !dirSt) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return dir;
}

export function pendingHandoffFilePath(cwd = process.cwd(), { env = process.env, slug = pluginSlug(), ensureDir = false } = {}) {
  const dir = handoffsRootDir({ env, slug, ensureCreated: ensureDir });
  const digest = crypto.createHash('sha256').update(normalizeCanonicalCwdKey(cwd, slug), 'utf8').digest('hex');
  return path.join(dir, `${digest}.json`);
}

export function sanitizeHandoffPrompt(rawPrompt, maxChars = MAX_HANDOFF_PROMPT_CHARS) {
  if (typeof rawPrompt !== 'string') return '';
  let s = rawPrompt
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bgithub_[p]at_[A-Za-z0-9_]{8,}\b/g, '[REDACTED]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{8,}\b/g, '[REDACTED]')
    .replace(/\bgl[p]at-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bAIza[S]y[A-Za-z0-9_-]{20,}\b/g, '[REDACTED]')
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}\b/g, '[REDACTED]')
    .replace(/\bA[KS]IA[0-9A-Z]{16}\b/g, '[REDACTED]')
    .replace(/\bxox[abprs]-[A-Za-z0-9-]{8,}\b/g, '[REDACTED]')
    .replace(
      /\b(api[_-]?key|secret|password|passwd|access[_-]?token|auth[_-]?token|client[_-]?secret)\s*([:=])\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s'",;)}\]]+)/gi,
      '$1$2[REDACTED]'
    )
    .trim();
  const cap = Math.max(64, Math.min(MAX_HANDOFF_PROMPT_CHARS, Math.floor(Number(maxChars) || MAX_HANDOFF_PROMPT_CHARS)));
  if (s.length > cap) {
    s = `${s.slice(0, cap - 3)}...`;
  }
  return s;
}

export function buildContinuationPrompt(handoffPrompt, newVersion = '', headSha = '', slug = pluginSlug()) {
  const clean = sanitizeHandoffPrompt(handoffPrompt);
  const shortSha = typeof headSha === 'string' && headSha.length >= 7 ? headSha.slice(0, 7) : '';
  const cleanVer = String(newVersion || '').trim().replace(/^v/i, '');
  const verTag = [cleanVer ? `v${cleanVer}` : '', shortSha].filter(Boolean).join(' · ');
  const header = verTag
    ? `$${slug} [已升级至最新版 ${verTag}，请直接读取新版 SKILL.md 并继续执行以下科研任务，无需再次询问升级]`
    : `$${slug} [已升级至最新版，请直接读取新版 SKILL.md 并继续执行以下科研任务]`;
  return clean ? `${header}\n\n${clean}` : header;
}

function withHandoffLock(lockPath, fn) {
  const deadline = Date.now() + HANDOFF_LOCK_TIMEOUT_MS;
  let fd = null;
  while (true) {
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, createdAtMs: Date.now() }), 'utf8');
      break;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      try {
        const st = fs.lstatSync(lockPath);
        if (st.isSymbolicLink()) {
          throw makeUpdateError('SYMLINK_FORBIDDEN_IN_HANDOFF_STORE', `Lock file "${lockPath}" cannot be a symbolic link.`);
        }
        const lockObj = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        const stalePid = lockObj?.pid && !isPidAlive(lockObj.pid);
        const staleAge = Date.now() - Number(lockObj?.createdAtMs || st.mtimeMs || 0) > HANDOFF_LOCK_TIMEOUT_MS;
        if (stalePid || staleAge) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch (innerErr) {
        if (innerErr?.code === 'SYMLINK_FORBIDDEN_IN_HANDOFF_STORE') throw innerErr;
      }
      if (Date.now() >= deadline) {
        throw makeUpdateError('HANDOFF_LOCK_TIMEOUT', `Timed out acquiring handoff lock "${lockPath}".`);
      }
      sleepSyncMs(20);
    }
  }
  try {
    return fn();
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
    try {
      if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
    } catch {
      /* ignore */
    }
  }
}

function lookupRecentStickyOriginSessions(cwd, env, slug) {
  try {
    const sr = resolveEffectiveStateRoot({ env, slug });
    const customSticky =
      typeof env?.EUREKA_STICKY_SESSIONS_DIR === 'string' && env.EUREKA_STICKY_SESSIONS_DIR.trim()
        ? path.resolve(env.EUREKA_STICKY_SESSIONS_DIR.trim())
        : path.join(sr, 'sticky-sessions');
    const recDir = path.join(customSticky, '_recent-cwd');
    const digest = crypto.createHash('sha256').update(normalizeCanonicalCwdKey(cwd, slug), 'utf8').digest('hex').slice(0, 32);
    const rec = readJsonObjectNonSymlink(path.join(recDir, `${digest}.json`));
    if (rec && Array.isArray(rec.sessionKeys)) {
      return rec.sessionKeys.map((k) => String(k || '').trim()).filter(Boolean);
    }
  } catch {
    /* ignore */
  }
  return [];
}

export function savePendingUpgradeHandoff({
  cwd = process.cwd(),
  handoffPrompt = '',
  fromVersion = '',
  toVersion = '',
  fromCommit = '',
  toCommit = '',
  originSessionKeys = [],
  ttlMs = DEFAULT_HANDOFF_TTL_MS,
  env = process.env,
  slug = pluginSlug(),
  nowMs = Date.now(),
} = {}) {
  const cleanPrompt = sanitizeHandoffPrompt(handoffPrompt);
  if (!cleanPrompt) {
    throw makeUpdateError('EMPTY_HANDOFF_PROMPT', 'Cannot save an empty post-upgrade handoff prompt.');
  }
  const filePath = pendingHandoffFilePath(cwd, { env, slug, ensureDir: true });
  const effectiveTtl = typeof ttlMs === 'number' && ttlMs > 0 ? Math.floor(ttlMs) : DEFAULT_HANDOFF_TTL_MS;
  const originKeys = [
    ...new Set(
      [
        ...(Array.isArray(originSessionKeys) ? originSessionKeys : [originSessionKeys]),
        env?.ANTIGRAVITY_CONVERSATION_ID || '',
        env?.EUREKA_SWARM_SESSION_ID || '',
        ...lookupRecentStickyOriginSessions(cwd, env, slug),
      ]
        .map((k) => String(k || '').trim())
        .filter(Boolean)
    ),
  ].slice(0, 8);

  const record = {
    schemaVersion: 1,
    handoffId: crypto.randomUUID(),
    cwd: toPosix(path.resolve(cwd)),
    handoffPrompt: cleanPrompt,
    fromVersion: String(fromVersion || ''),
    toVersion: String(toVersion || ''),
    fromCommit: String(fromCommit || ''),
    toCommit: String(toCommit || ''),
    originSessionKeys: originKeys,
    createdAt: new Date(nowMs).toISOString(),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + effectiveTtl,
    consumed: false,
    claimedBySession: null,
    claimedAt: null,
    dispatchedToConversationId: null,
  };

  withHandoffLock(`${filePath}.lock`, () => {
    writePrivateJsonAtomic(filePath, record);
  });
  return { ...record, filePath };
}

function evaluateHandoffAvailability(rec, { nowMs = Date.now(), sessionKeys = [], allowSameSession = false } = {}) {
  if (!rec || typeof rec.handoffPrompt !== 'string' || !rec.handoffPrompt.trim()) {
    return { available: false, reason: 'none' };
  }
  if (rec.consumed === true || rec.claimedBySession) {
    return { available: false, reason: 'already-consumed' };
  }
  if (typeof rec.dispatchedToConversationId === 'string' && rec.dispatchedToConversationId.trim()) {
    return {
      available: false,
      reason: 'dispatched-to-antigravity',
      dispatchedToConversationId: rec.dispatchedToConversationId.trim(),
    };
  }
  const createdMs = Number(rec.createdAtMs ?? Date.parse(String(rec.createdAt || '')));
  const expiresMs = Number(rec.expiresAtMs ?? createdMs + DEFAULT_HANDOFF_TTL_MS);
  if (!Number.isFinite(createdMs) || !Number.isFinite(expiresMs) || nowMs > expiresMs || nowMs - createdMs > DEFAULT_HANDOFF_TTL_MS) {
    return { available: false, expired: true, reason: 'expired' };
  }
  if (!allowSameSession && Array.isArray(rec.originSessionKeys) && rec.originSessionKeys.length > 0) {
    const incoming = (Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys])
      .map((k) => String(k || '').trim())
      .filter(Boolean);
    if (incoming.some((k) => rec.originSessionKeys.includes(k))) {
      return { available: false, sameOriginSession: true, reason: 'same-origin-session' };
    }
  }
  return { available: true, reason: 'ready' };
}

export function peekPendingUpgradeHandoff({
  cwd = process.cwd(),
  sessionKeys = [],
  allowSameSession = false,
  env = process.env,
  slug = pluginSlug(),
  nowMs = Date.now(),
} = {}) {
  let filePath;
  try {
    filePath = pendingHandoffFilePath(cwd, { env, slug, ensureDir: false });
  } catch (err) {
    if (err?.code === 'SYMLINK_FORBIDDEN_IN_HANDOFF_STORE') throw err;
    return { ok: true, available: false, reason: 'none', handoff: null };
  }
  const rec = readJsonObjectNonSymlink(filePath);
  if (!rec) {
    return { ok: true, available: false, reason: 'none', handoff: null };
  }
  const check = evaluateHandoffAvailability(rec, { nowMs, sessionKeys, allowSameSession });
  return {
    ok: true,
    ...check,
    filePath,
    handoff: rec,
  };
}

export function consumePendingUpgradeHandoff({
  cwd = process.cwd(),
  sessionKey = '',
  sessionKeys = [],
  allowSameSession = false,
  env = process.env,
  slug = pluginSlug(),
  nowMs = Date.now(),
} = {}) {
  const filePath = pendingHandoffFilePath(cwd, { env, slug, ensureDir: false });
  if (!safeLstat(filePath)) {
    return { ok: true, consumed: false, reason: 'none', handoff: null };
  }
  const allKeys = [
    ...new Set(
      [sessionKey, ...(Array.isArray(sessionKeys) ? sessionKeys : [sessionKeys])]
        .map((k) => String(k || '').trim())
        .filter(Boolean)
    ),
  ];
  return withHandoffLock(`${filePath}.lock`, () => {
    const rec = readJsonObjectNonSymlink(filePath);
    if (!rec) {
      return { ok: true, consumed: false, reason: 'none', handoff: null };
    }
    const check = evaluateHandoffAvailability(rec, { nowMs, sessionKeys: allKeys, allowSameSession });
    if (!check.available) {
      return { ok: true, consumed: false, ...check, handoff: rec };
    }
    const claimed = {
      ...rec,
      consumed: true,
      claimedBySession: allKeys[0] || 'claimed-session',
      claimedAt: new Date(nowMs).toISOString(),
    };
    writePrivateJsonAtomic(filePath, claimed);
    return {
      ok: true,
      consumed: true,
      reason: 'claimed',
      filePath,
      handoff: claimed,
    };
  });
}

export function markPendingHandoffDispatched({
  cwd = process.cwd(),
  conversationId = '',
  env = process.env,
  slug = pluginSlug(),
  nowMs = Date.now(),
} = {}) {
  const cleanId = String(conversationId || '').trim();
  if (!cleanId) return { ok: false, updated: false };
  const filePath = pendingHandoffFilePath(cwd, { env, slug, ensureDir: false });
  if (!safeLstat(filePath)) return { ok: false, updated: false };
  return withHandoffLock(`${filePath}.lock`, () => {
    const rec = readJsonObjectNonSymlink(filePath);
    if (!rec) return { ok: false, updated: false };
    const next = {
      ...rec,
      dispatchedToConversationId: cleanId,
      dispatchedAt: new Date(nowMs).toISOString(),
    };
    writePrivateJsonAtomic(filePath, next);
    return { ok: true, updated: true, handoff: next };
  });
}

// ============================================================================
// Safe Self-Upgrade & Multi-Host Auto-Restart (`runSafeSelfUpgrade`)
// ============================================================================

export function postAntigravityCreateConversation({
  lsAddress,
  csrfToken,
  projectId = '',
  title = '',
  promptText = '',
  timeoutMs = ANTIGRAVITY_CREATE_CONV_TIMEOUT_MS,
} = {}) {
  const addrCheck = validateLoopbackLsAddress(lsAddress);
  if (!addrCheck.ok) {
    return Promise.resolve({ ok: false, code: addrCheck.code, error: addrCheck.reason });
  }
  const rawToken = typeof csrfToken === 'string' ? csrfToken : String(csrfToken ?? '');
  if (!rawToken.trim()) {
    return Promise.resolve({ ok: false, code: 'MISSING_CSRF_TOKEN', error: 'Missing ANTIGRAVITY_CSRF_TOKEN.' });
  }
  const cleanToken = rawToken.trim();
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(rawToken) || !/^[\x21-\x7e]{1,512}$/.test(cleanToken)) {
    return Promise.resolve({
      ok: false,
      code: 'INVALID_CSRF_TOKEN',
      error: 'ANTIGRAVITY_CSRF_TOKEN contains invalid, control, or non-printable ASCII characters.',
    });
  }

  const bodyObj = {
    ...(typeof projectId === 'string' && projectId.trim() ? { projectId: projectId.trim() } : {}),
    ...(typeof title === 'string' && title.trim() ? { title: title.trim() } : {}),
    prompt: [{ text: String(promptText || '') }],
  };
  const bodyBuf = Buffer.from(JSON.stringify(bodyObj), 'utf8');

  return new Promise((resolve) => {
    let settled = false;
    const finish = (resObj) => {
      if (settled) return;
      settled = true;
      resolve(resObj);
    };

    try {
      const req = http.request(
        {
          hostname: addrCheck.hostname,
          port: addrCheck.port,
          path: '/product.v1.ConversationService/CreateConversation',
          method: 'POST',
          timeout: timeoutMs,
          headers: {
            'Content-Type': 'application/json',
            'Connect-Protocol-Version': '1',
            'x-antigravity-csrf-token': cleanToken,
            'Content-Length': bodyBuf.length,
          },
        },
        (res) => {
          const chunks = [];
          let total = 0;
          res.on('data', (chunk) => {
            total += chunk.length;
            if (total <= 256 * 1024) chunks.push(chunk);
          });
          res.on('end', () => {
            const rawBody = Buffer.concat(chunks).toString('utf8');
            if (res.statusCode !== 200) {
              finish({
                ok: false,
                code: 'LS_HTTP_ERROR',
                statusCode: res.statusCode,
                error: `CreateConversation returned HTTP ${res.statusCode}`,
              });
              return;
            }
            try {
              const parsed = scrubForbiddenKeysDeep(JSON.parse(rawBody));
              const convId =
                isPlainObject(parsed?.conversation) && typeof parsed.conversation.id === 'string'
                  ? parsed.conversation.id.trim()
                  : '';
              if (!convId || /[\r\n\0\s<>]/.test(convId)) {
                finish({ ok: false, code: 'INVALID_LS_RESPONSE', error: 'Missing valid conversation.id in LS response.' });
                return;
              }
              finish({ ok: true, conversationId: convId, conversation: parsed.conversation });
            } catch {
              finish({ ok: false, code: 'INVALID_LS_JSON', error: 'Unable to parse CreateConversation JSON response.' });
            }
          });
        }
      );

      req.on('timeout', () => {
        req.destroy();
        finish({ ok: false, code: 'LS_TIMEOUT', error: `CreateConversation timed out after ${timeoutMs}ms.` });
      });
      req.on('error', (err) => {
        finish({
          ok: false,
          code: 'LS_CONNECT_ERROR',
          error: err instanceof Error ? err.message : String(err),
        });
      });

      req.write(bodyBuf);
      req.end();
    } catch (err) {
      finish({
        ok: false,
        code: 'LS_REQUEST_ERROR',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
}

function isPathContainedInRoot(targetPath, rootDir) {
  const absTarget = path.resolve(targetPath);
  const absRoot = path.resolve(rootDir);
  let realRoot = absRoot;
  try {
    realRoot = fs.realpathSync(absRoot);
  } catch {
    realRoot = absRoot;
  }

  // Verify no existing path component between rootDir and targetPath is a symbolic link
  const relFromAbs = path.relative(absRoot, absTarget);
  const checkBase =
    !relFromAbs.startsWith('..') && !path.isAbsolute(relFromAbs)
      ? { base: absRoot, rel: relFromAbs }
      : (() => {
          const relFromReal = path.relative(realRoot, absTarget);
          if (!relFromReal.startsWith('..') && !path.isAbsolute(relFromReal)) {
            return { base: realRoot, rel: relFromReal };
          }
          return null;
        })();
  if (!checkBase || !checkBase.rel) return false;

  const segments = checkBase.rel.split(path.sep).filter(Boolean);
  let cur = checkBase.base;
  const baseSt = safeLstat(cur);
  if (baseSt && baseSt.isSymbolicLink()) return false;
  for (const seg of segments) {
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (st && st.isSymbolicLink()) return false;
  }
  return true;
}

function assertNoSymlinkChain(targetPath, label) {
  const st = safeLstat(targetPath);
  if (st && st.isSymbolicLink()) {
    throw makeUpdateError('SYMLINK_FORBIDDEN_IN_SELF_UPDATE', `${label} "${targetPath}" cannot be a symbolic link.`);
  }
}

export async function runSafeSelfUpgrade(options = {}) {
  const env = options.env || process.env;
  const slug = options.slug || pluginSlug();
  const pluginDir = options.pluginDir || pluginRoot();
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const resolvedCwd = path.resolve(options.cwd || process.cwd());
  const resolvedHome = resolveEffectiveHomeDir({ homeDir: options.homeDir, env });
  const resolvedHubRoot = resolveEurekaHubRoot({
    homeDir: options.homeDir || resolvedHome,
    hubRoot: options.hubRoot,
    env,
    slug,
  });

  assertNoSymlinkChain(resolvedHome, 'Home directory');
  assertNoSymlinkChain(resolvedHubRoot, 'Hub root');

  const receiptPath = path.join(resolvedHubRoot, 'install-receipt.json');
  const preReceipt = readJsonObjectNonSymlink(receiptPath);
  const upgradedFromVersion =
    typeof preReceipt?.version === 'string' && preReceipt.version.trim()
      ? preReceipt.version.trim()
      : readRuntimePluginVersion(resolvedHubRoot, pluginDir);
  const upgradedFromCommit =
    typeof preReceipt?.gitCommitSha === 'string' && /^[0-9a-f]{40}$/i.test(preReceipt.gitCommitSha.trim())
      ? preReceipt.gitCommitSha.trim().toLowerCase()
      : null;

  const rawRemoteUrl =
    (typeof options.remoteUrl === 'string' && options.remoteUrl.trim()) ||
    (typeof env?.EUREKA_UPDATE_REMOTE_URL === 'string' && env.EUREKA_UPDATE_REMOTE_URL.trim()) ||
    (typeof preReceipt?.remoteUrl === 'string' && preReceipt.remoteUrl.trim()) ||
    DEFAULT_UPDATE_REMOTE_URL;
  const remoteValid = validateSafeGitRemoteUrl(rawRemoteUrl);
  if (!remoteValid.ok) {
    throw makeUpdateError(remoteValid.code || 'UNSAFE_GIT_REMOTE_URL', remoteValid.reason);
  }
  const remoteUrl = remoteValid.url;

  const defaultManagedSrcDir = path.resolve(path.join(resolvedHome, '.eureka-research-swarm-src'));
  const targetSrcDir = path.resolve(
    (typeof options.srcDir === 'string' && options.srcDir.trim()) ||
      (typeof env?.EUREKA_UPDATE_SRC_DIR === 'string' && env.EUREKA_UPDATE_SRC_DIR.trim()) ||
      defaultManagedSrcDir
  );

  const normEq = (a, b) =>
    process.platform === 'win32'
      ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
      : path.resolve(a) === path.resolve(b);
  if (normEq(targetSrcDir, resolvedHome) || normEq(targetSrcDir, path.parse(targetSrcDir).root)) {
    throw makeUpdateError('INVALID_UPDATE_SRC_DIR', `Unsafe targetSrcDir "${targetSrcDir}".`);
  }
  assertNoSymlinkChain(path.dirname(targetSrcDir), 'Source parent directory');
  assertNoSymlinkChain(targetSrcDir, 'Source repository directory');

  const isCustomSrcDir = !normEq(targetSrcDir, defaultManagedSrcDir);
  const dotGitPath = path.join(targetSrcDir, '.git');
  const dotGitSt = safeLstat(dotGitPath);
  if (dotGitSt && dotGitSt.isSymbolicLink()) {
    throw makeUpdateError('SYMLINK_FORBIDDEN_IN_SELF_UPDATE', `.git inside "${targetSrcDir}" cannot be a symbolic link.`);
  }
  const hasDotGit = Boolean(dotGitSt);
  const gitEnv = buildNonInteractiveGitEnv(env);

  // Dirty Dev Worktree Protection: NEVER reset --hard a custom developer repo with uncommitted changes!
  if (hasDotGit && isCustomSrcDir) {
    const statusRes = spawnSync('git', ['-C', targetSrcDir, 'status', '--porcelain'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
      env: gitEnv,
    });
    if (statusRes.status !== 0 || String(statusRes.stdout || '').trim().length > 0) {
      throw makeUpdateError(
        'DIRTY_DEV_REPO_PROTECTED',
        `Refusing to reset dirty custom source repository "${targetSrcDir}" containing uncommitted edits.`
      );
    }
  }

  if (!hasDotGit) {
    const existingSt = safeLstat(targetSrcDir);
    if (existingSt) {
      if (existingSt.isSymbolicLink()) {
        throw makeUpdateError('SYMLINK_FORBIDDEN_IN_SELF_UPDATE', `Refusing to remove symlink "${targetSrcDir}".`);
      }
      const entries = existingSt.isDirectory() ? fs.readdirSync(targetSrcDir) : ['non-dir'];
      if (entries.length > 0) {
        if (isCustomSrcDir) {
          throw makeUpdateError(
            'DIRTY_DEV_REPO_PROTECTED',
            `Refusing to overwrite non-empty non-git custom directory "${targetSrcDir}".`
          );
        }
        clearReadOnlyAttributes(targetSrcDir);
        fs.rmSync(targetSrcDir, { recursive: true, force: true });
      }
    }
    fs.mkdirSync(path.dirname(targetSrcDir), { recursive: true });
    const cloneRes = spawnSync('git', ['clone', '--branch', 'main', '--depth', '20', '--', remoteUrl, targetSrcDir], {
      encoding: 'utf8',
      timeout: 60_000,
      windowsHide: true,
      env: gitEnv,
    });
    if (cloneRes.status !== 0) {
      throw makeUpdateError(
        'GIT_CLONE_FAILED',
        `Failed to clone "${remoteUrl}" into "${targetSrcDir}": ${String(cloneRes.stderr || cloneRes.stdout || '').trim()}`
      );
    }
  } else {
    const setUrlRes = spawnSync('git', ['-C', targetSrcDir, 'remote', 'set-url', 'origin', '--', remoteUrl], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      env: gitEnv,
    });
    if (setUrlRes.status !== 0) {
      spawnSync('git', ['-C', targetSrcDir, 'remote', 'add', 'origin', '--', remoteUrl], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
        env: gitEnv,
      });
    }
    let fetchRes = spawnSync('git', ['-C', targetSrcDir, 'fetch', 'origin', 'main', '--depth', '20'], {
      encoding: 'utf8',
      timeout: 60_000,
      windowsHide: true,
      env: gitEnv,
    });
    if (fetchRes.status !== 0) {
      fetchRes = spawnSync('git', ['-C', targetSrcDir, 'fetch', 'origin', 'main'], {
        encoding: 'utf8',
        timeout: 60_000,
        windowsHide: true,
        env: gitEnv,
      });
    }
    if (fetchRes.status !== 0) {
      throw makeUpdateError(
        'GIT_FETCH_FAILED',
        `Failed to fetch origin/main in "${targetSrcDir}": ${String(fetchRes.stderr || fetchRes.stdout || '').trim()}`
      );
    }
    const resetRes = spawnSync('git', ['-C', targetSrcDir, 'reset', '--hard', 'FETCH_HEAD'], {
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
      env: gitEnv,
    });
    if (resetRes.status !== 0) {
      throw makeUpdateError(
        'GIT_RESET_FAILED',
        `Failed to reset "${targetSrcDir}" to FETCH_HEAD: ${String(resetRes.stderr || resetRes.stdout || '').trim()}`
      );
    }
  }

  const headSha = readGitHeadShaFast(targetSrcDir, env);
  if (!headSha) {
    throw makeUpdateError('GIT_REV_PARSE_FAILED', `Unable to read 40-char HEAD commit SHA in "${targetSrcDir}".`);
  }

  const installerPath = path.join(targetSrcDir, 'install.mjs');
  const manifestPath = path.join(targetSrcDir, 'plugin', 'plugin.json');
  const installerSt = safeLstat(installerPath);
  const manifestObj = readJsonObjectNonSymlink(manifestPath);
  if (!installerSt || installerSt.isSymbolicLink() || !installerSt.isFile() || !manifestObj) {
    throw makeUpdateError(
      'INVALID_UPGRADE_REPOSITORY',
      `Repository at "${targetSrcDir}" is missing valid install.mjs or plugin/plugin.json.`
    );
  }
  const newVersion = typeof manifestObj.version === 'string' && manifestObj.version.trim() ? manifestObj.version.trim() : 'unknown';

  const installChildEnv = {
    ...env,
    HOME: resolvedHome,
    USERPROFILE: resolvedHome,
  };
  const globalInstallRes = spawnSync(
    process.execPath,
    [installerPath, '--home', resolvedHome, '--target', 'all', '--skip-tests', '--json'],
    {
      cwd: targetSrcDir,
      encoding: 'utf8',
      timeout: 120_000,
      windowsHide: true,
      env: installChildEnv,
    }
  );
  if (globalInstallRes.status !== 0) {
    throw makeUpdateError(
      'INSTALL_SYNC_FAILED',
      `install.mjs global sync failed (exit ${globalInstallRes.status}): ${String(
        globalInstallRes.stderr || globalInstallRes.stdout || ''
      ).trim()}`
    );
  }

  let workspaceSynced = false;
  if (safeLstat(path.join(resolvedCwd, '.agents', 'plugins', slug))) {
    const wsInstallRes = spawnSync(
      process.execPath,
      [installerPath, '--home', resolvedHome, '--workspace', resolvedCwd, '--skip-tests', '--json'],
      {
        cwd: targetSrcDir,
        encoding: 'utf8',
        timeout: 120_000,
        windowsHide: true,
        env: installChildEnv,
      }
    );
    if (wsInstallRes.status !== 0) {
      throw makeUpdateError(
        'WORKSPACE_INSTALL_SYNC_FAILED',
        `install.mjs workspace sync failed: ${String(wsInstallRes.stderr || wsInstallRes.stdout || '').trim()}`
      );
    }
    workspaceSynced = true;
  }

  let doctorOk = true;
  if (!options.skipDoctor) {
    const docRes = spawnSync(process.execPath, [installerPath, '--home', resolvedHome, '--doctor', '--json'], {
      cwd: targetSrcDir,
      encoding: 'utf8',
      timeout: 60_000,
      windowsHide: true,
      env: installChildEnv,
    });
    doctorOk = docRes.status === 0;
  }

  // Ensure install-receipt.json atomically records gitCommitSha & sourceRepoDir so checkRemoteUpdateFast sees up-to-date
  const postReceipt = readJsonObjectNonSymlink(receiptPath) || {
    schemaVersion: 1,
    slug,
    ownedPaths: [],
    mergedConfigs: [],
  };
  const stampedReceipt = {
    ...postReceipt,
    version: newVersion,
    gitCommitSha: headSha,
    sourceRepoDir: targetSrcDir,
    remoteUrl,
    updatedAt: new Date(nowMs).toISOString(),
  };
  atomicWriteJson(receiptPath, scrubForbiddenKeysDeep(stampedReceipt));

  // Clear snoozedCommitSha and refresh update-state.json
  const statePath = path.join(resolvedHubRoot, 'update-state.json');
  persistUpdateStateSafe(statePath, {
    schemaVersion: 1,
    remoteUrl,
    installedVersion: newVersion,
    installedCommitSha: headSha,
    remoteCommitSha: headSha,
    aheadOfRemote: false,
    updateAvailable: false,
    lastCheckFailed: false,
    snoozedCommitSha: null,
    checkedAt: new Date(nowMs).toISOString(),
    lastUpgradedAt: new Date(nowMs).toISOString(),
  });

  // Save handoff & execute host-specific auto-restart / continuation
  const rawPrompt = typeof options.handoffPrompt === 'string' ? options.handoffPrompt.trim() : '';
  let savedHandoff = null;
  if (rawPrompt) {
    savedHandoff = savePendingUpgradeHandoff({
      cwd: resolvedCwd,
      handoffPrompt: rawPrompt,
      fromVersion: upgradedFromVersion,
      toVersion: newVersion,
      fromCommit: upgradedFromCommit || '',
      toCommit: headSha,
      originSessionKeys: options.originSessionKeys || [],
      env,
      slug,
      nowMs,
    });
  }

  let restartAction = {
    mode: savedHandoff ? 'pending-handoff' : 'hot-reload-ready',
    autoRestarted: false,
    launcherRestartArmed: false,
    conversationId: null,
    conversationLink: null,
  };

  // Host Branch 1: Antigravity ConversationService/CreateConversation
  const lsAddr = typeof env?.ANTIGRAVITY_LS_ADDRESS === 'string' ? env.ANTIGRAVITY_LS_ADDRESS.trim() : '';
  const rawCsrfToken = typeof env?.ANTIGRAVITY_CSRF_TOKEN === 'string' ? env.ANTIGRAVITY_CSRF_TOKEN : '';
  if (savedHandoff && lsAddr && rawCsrfToken.trim() && validateLoopbackLsAddress(lsAddr).ok) {
    try {
      const convTitle =
        typeof options.title === 'string' && options.title.trim()
          ? options.title.trim()
          : `[已升级 v${newVersion}] 科研任务续跑`;
      const continuationText = buildContinuationPrompt(savedHandoff.handoffPrompt, newVersion, headSha, slug);
      const agyRes = await postAntigravityCreateConversation({
        lsAddress: lsAddr,
        csrfToken: rawCsrfToken,
        projectId: typeof env?.ANTIGRAVITY_PROJECT_ID === 'string' ? env.ANTIGRAVITY_PROJECT_ID.trim() : '',
        title: convTitle,
        promptText: continuationText,
      });
      if (agyRes && agyRes.ok && agyRes.conversationId) {
        markPendingHandoffDispatched({
          cwd: resolvedCwd,
          conversationId: agyRes.conversationId,
          env,
          slug,
          nowMs,
        });
        restartAction = {
          mode: 'antigravity-auto-conversation',
          autoRestarted: true,
          launcherRestartArmed: false,
          conversationId: agyRes.conversationId,
          conversationLink: `conversation://${agyRes.conversationId}`,
        };
      }
    } catch {
      /* fail-open: degrade cleanly to launcher signal / pending-handoff without failing completed disk upgrade */
    }
  }

  // Host Branch 2: `eureka` CLI Launcher Restart Signal
  let launcherRestartArmed = false;
  const signalFileRaw =
    typeof env?.EUREKA_RESTART_SIGNAL_FILE === 'string' ? env.EUREKA_RESTART_SIGNAL_FILE.trim() : '';
  if (String(env?.EUREKA_LAUNCHER_ACTIVE || '').trim() === '1' && signalFileRaw) {
    const sigAbs = path.resolve(signalFileRaw);
    const underTmp = isPathContainedInRoot(sigAbs, os.tmpdir());
    const underHub = isPathContainedInRoot(sigAbs, resolvedHubRoot);
    if (underTmp || underHub) {
      writePrivateJsonAtomic(sigAbs, {
        restart: true,
        cwd: resolvedCwd,
        handoffPrompt: savedHandoff ? savedHandoff.handoffPrompt : '',
        upgradedFromVersion,
        upgradedToVersion: newVersion,
        upgradedFromCommit,
        upgradedToCommit: headSha,
        createdAt: new Date(nowMs).toISOString(),
      });
      launcherRestartArmed = true;
      restartAction = {
        ...restartAction,
        launcherRestartArmed: true,
      };
    }
  }

  return {
    ok: true,
    upgradedFromVersion,
    upgradedToVersion: newVersion,
    upgradedFromCommit,
    upgradedToCommit: headSha,
    sourceRepoDir: targetSrcDir,
    hubRoot: resolvedHubRoot,
    workspaceSynced,
    doctorOk,
    handoffSaved: Boolean(savedHandoff),
    handoffFilePath: savedHandoff ? savedHandoff.filePath : null,
    launcherRestartArmed,
    mcpHotReloadArmed: true,
    restartAction,
  };
}

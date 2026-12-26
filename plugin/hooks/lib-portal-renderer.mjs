/**
 * Eureka Research Swarm v2.6.0 — Layer 2b Zero-CDN Interactive Portal Renderer, Clean-Room Web Sync & Read-Only Server.
 *
 * Architectural guarantees (High Cohesion, Low Coupling, Zero Circular Dependencies):
 *   1. Imports ONLY `node:*`, `./lib-swarm-scope.mjs`, `./lib-swarm-diagnostics.mjs`, and `./lib-portal-collector.mjs`.
 *   2. Zero external CDN/font/script dependencies: self-contained single-file HTML/CSS/SVG/JS (`<50ms` offline `file://`
 *      and mobile WeChat / desktop responsive) with strict XSS-proof JSON embedding (`\u003c`, `\u003e`, `\u0026`)
 *      and safe `createElement` / `textContent` client DOM construction.
 *   3. Unlisted capability-token URLs (`/<prefix>/<projectSlug>--<8charToken>/`) with CSPRNG token persistence,
 *      rotation, `--token off` short-slug support, `robots.txt` (`Disallow: /`), and non-enumerating root `index.html`.
 *   4. Hardened read-only `startPortalHttpServer` (`GET`/`HEAD` only, strict `realpathSync` containment, anti-symlink,
 *      dotfile blocking, `autoindex` off, CSP, and `X-Robots-Tag`).
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  hasWindowsAdsStream,
  homeDir,
  isPlainObject,
  isTrustedSystemSymlink,
  pluginSlug,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  stateRoot,
} from './lib-swarm-scope.mjs';
import { redactDiagnosticText } from './lib-swarm-diagnostics.mjs';
import { collectProjectPortalDataset, scrubPortalText } from './lib-portal-collector.mjs';
import { buildHeroStudioClientScriptChunk, buildHeroStudioStyles } from './lib-portal-hero-studio.mjs';

const TOKEN_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const TOKEN_MAX_UNBIASED_BYTE = 252; // 36 * 7 = 252 (zero modulo bias)

export const ROBOTS_TXT_DISALLOW_ALL = 'User-agent: *\nDisallow: /\n';

const PORTAL_HTML_CSP_HEADER =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'";
const PORTAL_ASSET_CSP_HEADER =
  "default-src 'none'; style-src 'unsafe-inline'; sandbox";

function sanitizeParsedJson(val) {
  if (Array.isArray(val)) {
    return val.map(sanitizeParsedJson);
  }
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
      out[k] = sanitizeParsedJson(v);
    }
    return out;
  }
  return val;
}

export function computePortalWorkspaceId(canonicalRoot) {
  const absRoot = path.resolve(canonicalRoot || process.cwd());
  const wsKey = process.platform === 'win32' ? absRoot.toLowerCase() : absRoot;
  return crypto.createHash('sha256').update(wsKey, 'utf8').digest('hex').slice(0, 16);
}

function extractPortalWorkspaceIdFromHtml(htmlSnippet) {
  const m = /<meta\s+name="eureka-workspace-id"\s+content="([a-f0-9]{16})"\s*>/i.exec(String(htmlSnippet || ''));
  return m ? m[1].toLowerCase() : '';
}

function readHtmlHeadSnippetSafe(filePath, maxBytes = 4096) {
  const st = safeLstat(filePath);
  if (!st || st.isSymbolicLink() || !st.isFile() || st.size <= 0) return '';
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const len = Math.min(st.size, maxBytes);
    const buf = Buffer.alloc(len);
    const bytesRead = fs.readSync(fd, buf, 0, len, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

function discoverWorkspaceTopicIdsQuick(canonicalRoot, slug = pluginSlug()) {
  const found = new Set();
  for (const dirAbs of [
    path.join(canonicalRoot, `.${slug}`, 'memory', 'topics'),
    path.join(canonicalRoot, 'work', 'topics'),
  ]) {
    const dSt = safeLstat(dirAbs);
    if (!dSt || dSt.isSymbolicLink() || !dSt.isDirectory()) continue;
    try {
      for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
        if (!e.isSymbolicLink() && e.isDirectory() && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(e.name)) {
          found.add(e.name);
        }
      }
    } catch {
      /* ignore */
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

function makePortalError(code, message) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  return err;
}

function safeLstat(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch {
    return null;
  }
}

function resolveHomeForEnv(env = process.env) {
  if (typeof env?.USERPROFILE === 'string' && env.USERPROFILE.trim()) return path.resolve(env.USERPROFILE.trim());
  if (typeof env?.HOME === 'string' && env.HOME.trim()) return path.resolve(env.HOME.trim());
  return path.resolve(homeDir());
}

function resolveStateRootForEnv(env = process.env) {
  if (typeof env?.SWARM_STATE_ROOT === 'string' && env.SWARM_STATE_ROOT.trim()) {
    return path.resolve(env.SWARM_STATE_ROOT.trim());
  }
  if (typeof env?.PLUGIN_DATA === 'string' && env.PLUGIN_DATA.trim()) {
    return path.resolve(env.PLUGIN_DATA.trim());
  }
  return path.resolve(stateRoot());
}

function assertNoSymlinkChain(anchorDir, targetAbs, errCode = 'SYMLINK_FORBIDDEN_IN_PORTAL') {
  if (hasWindowsAdsStream(targetAbs)) {
    throw makePortalError(errCode, `NTFS Alternate Data Stream path "${targetAbs}" is forbidden.`);
  }
  const anchorSt = safeLstat(anchorDir);
  if (anchorSt && anchorSt.isSymbolicLink()) {
    throw makePortalError(errCode, `Anchor directory "${anchorDir}" cannot be a symbolic link.`);
  }
  const rel = path.relative(anchorDir, targetAbs);
  if (rel.startsWith('..') || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    throw makePortalError('OUTSIDE_PORTAL_ROOT', `Target "${targetAbs}" escapes root "${anchorDir}".`);
  }
  if (!rel || rel === '.') return;
  let cur = anchorDir;
  for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (!st) break;
    if (st.isSymbolicLink()) {
      throw makePortalError(errCode, `Symbolic link "${cur}" is forbidden in portal output tree.`);
    }
  }
}

function isStrictlyInsideDir(rootAbs, targetAbs) {
  const rel = path.relative(rootAbs, targetAbs);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel) && !/^[A-Za-z]:/.test(rel);
}

/**
 * Re-expresses `targetAbs` under `rootAbs` when both name the same place on disk but are spelled
 * differently, e.g. macOS `/var/...` vs `/private/var/...` or Windows 8.3 short names (`RUNNER~1`).
 * A target that really lies outside the root is returned unchanged, so callers' guards still reject it.
 */
export function rebaseOntoProjectRoot(rootAbs, targetAbs) {
  const normRoot = path.resolve(rootAbs);
  const normTarget = path.resolve(targetAbs);
  if (isStrictlyInsideDir(normRoot, normTarget)) return normTarget;
  const realRoot = resolveDeepestRealPath(normRoot);
  const realTarget = resolveDeepestRealPath(normTarget);
  if (!isStrictlyInsideDir(realRoot, realTarget)) return normTarget;
  return path.join(normRoot, path.relative(realRoot, realTarget));
}

function assertExistingAncestorsNotSymlink(absTarget, errCode = 'SYMLINK_FORBIDDEN_IN_WEB_ROOT') {
  const resolved = path.resolve(absTarget);
  const parsed = path.parse(resolved);
  let cur = parsed.root;
  const rel = resolved.slice(parsed.root.length);
  for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (!st) break;
    if (st.isSymbolicLink()) {
      // OS-owned links such as macOS /var -> /private/var cannot be planted by the user or an agent.
      if (isTrustedSystemSymlink(cur, st)) continue;
      throw makePortalError(errCode, `Path segment "${cur}" cannot be a symbolic link.`);
    }
  }
}

function atomicWriteTextNoSymlink(anchorDir, targetPath, content, errCode = 'SYMLINK_FORBIDDEN_IN_PORTAL') {
  assertNoSymlinkChain(anchorDir, targetPath, errCode);
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const preSt = safeLstat(targetPath);
  if (preSt && (preSt.isSymbolicLink() || !preSt.isFile())) {
    throw makePortalError(errCode, `Refusing to overwrite symbolic link or non-file "${targetPath}".`);
  }
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmpPath, String(content ?? ''), 'utf8');
  try {
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch {
      const curSt = safeLstat(targetPath);
      if (curSt && (curSt.isSymbolicLink() || !curSt.isFile())) {
        throw makePortalError(errCode, `Refusing to copy over symbolic link or non-file "${targetPath}".`);
      }
      fs.copyFileSync(tmpPath, targetPath);
    }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore tmp cleanup error */
    }
  }
}

// ============================================================================
// 1. Host & Project Configuration + Unlisted Capability-Token URL Suffix
// ============================================================================

export function resolvePortalHostConfigPath({ env = process.env, slug = pluginSlug() } = {}) {
  const explicit = typeof env?.EUREKA_PORTAL_HOST_CONFIG === 'string' ? env.EUREKA_PORTAL_HOST_CONFIG.trim() : '';
  if (explicit) {
    return path.resolve(explicit);
  }
  if (env?.SWARM_STATE_ROOT || env?.PLUGIN_DATA) {
    return path.join(resolveStateRootForEnv(env), 'portal-host.json');
  }
  const resolvedHome = resolveHomeForEnv(env);
  const realOsHome = path.resolve(os.homedir());
  const isRealHome =
    process.platform === 'win32'
      ? resolvedHome.toLowerCase() === realOsHome.toLowerCase()
      : resolvedHome === realOsHome;
  if (isRealHome && env?.EUREKA_FORCE_HOME_PORTAL !== '1' && (env?.NODE_TEST_CONTEXT || env?.npm_lifecycle_event === 'test')) {
    return path.join(os.tmpdir(), `${slug}-test-portal-host-${process.pid}.json`);
  }
  return path.join(resolvedHome, `.${slug}`, 'portal-host.json');
}

export function normalizePortalPrefix(rawPrefix = '/r') {
  const s = String(rawPrefix ?? '/r').trim();
  if (!s || s === '/') return '';
  if (s.includes('\0') || s.includes('\\') || s.includes('?') || s.includes('#') || /(?:^|\/)\.\.(?:\/|$)/.test(s)) {
    throw makePortalError('INVALID_PORTAL_PREFIX', `Invalid portal URL prefix "${rawPrefix}".`);
  }
  const withLead = s.startsWith('/') ? s : `/${s}`;
  const normalized = withLead.replace(/\/+$/g, '');
  if (!/^\/[A-Za-z0-9._/-]+$/.test(normalized)) {
    throw makePortalError('INVALID_PORTAL_PREFIX', `Portal prefix "${rawPrefix}" contains unsupported characters.`);
  }
  return normalized;
}

export function normalizePortalBaseUrl(rawBaseUrl = '') {
  const s = String(rawBaseUrl ?? '').trim();
  if (!s) return '';
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?(?:\/[A-Za-z0-9._~:/-]*)?$/i.test(s)) {
    throw makePortalError(
      'INVALID_PORTAL_BASE_URL',
      `Invalid --base-url "${rawBaseUrl}" (expected http:// or https:// URL without query/fragment).`
    );
  }
  return s.replace(/\/+$/g, '');
}

export function validateSafeWebRoot(rawWebRoot, slug = pluginSlug()) {
  const trimmed = String(rawWebRoot ?? '').trim();
  if (!trimmed || trimmed.includes('\0') || hasWindowsAdsStream(trimmed)) {
    throw makePortalError('INVALID_PORTAL_WEB_ROOT', `Invalid --web-root "${rawWebRoot}".`);
  }
  const absWebRoot = path.resolve(trimmed);
  assertExistingAncestorsNotSymlink(absWebRoot, 'SYMLINK_FORBIDDEN_IN_WEB_ROOT');

  const st = safeLstat(absWebRoot);
  if (st) {
    if (st.isSymbolicLink()) {
      throw makePortalError('SYMLINK_FORBIDDEN_IN_WEB_ROOT', `webRoot "${absWebRoot}" cannot be a symbolic link.`);
    }
    if (!st.isDirectory()) {
      throw makePortalError('INVALID_PORTAL_WEB_ROOT', `webRoot "${absWebRoot}" exists and is not a directory.`);
    }
  }

  const checkWorkspaceCollision = (dirToCheck) => {
    const manifestCandidate = path.join(dirToCheck, `.${slug}`, 'project.json');
    if (safeLstat(manifestCandidate)) {
      throw makePortalError(
        'WEB_ROOT_IS_PROJECT_WORKSPACE',
        `Refusing to use research project workspace "${dirToCheck}" (containing .${slug}/project.json) as public webRoot; choose an isolated clean-room directory such as ~/.${slug}/www.`
      );
    }
  };

  checkWorkspaceCollision(absWebRoot);
  if (st) {
    try {
      const realWeb = fs.realpathSync(absWebRoot);
      checkWorkspaceCollision(realWeb);
    } catch {
      /* handled above */
    }
  }
  return absWebRoot;
}

export function renderNonEnumeratingRootHtml() {
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow, noarchive">',
    '<title>Eureka Research Portal</title>',
    '<style>',
    'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FAF9F6;color:#18181B;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;}',
    '.box{max-width:460px;margin:24px;padding:28px 32px;background:#FFFFFF;border:1px solid #E6E4DD;border-top:2px solid #18181B;}',
    '.tag{display:inline-block;font-size:11px;font-weight:600;letter-spacing:.08em;color:#3F3F46;background:#F4F3EE;border:1px solid #DCD9D0;padding:2px 8px;border-radius:2px;margin-bottom:12px;}',
    'h1{font-family:"Source Serif 4",Charter,Georgia,"Noto Serif CJK SC",serif;font-size:18px;margin:0 0 8px;font-weight:600;letter-spacing:-0.01em;}',
    'p{font-size:13.5px;line-height:1.65;color:#3F3F46;margin:0;}',
    '</style>',
    '</head>',
    '<body>',
    '<main class="box">',
    '<span class="tag">EUREKA RESEARCH PORTAL</span>',
    '<h1>Direct Project Link Required · 请通过课题专属链接访问</h1>',
    '<p>为保护未发表科研实验数据与双盲审稿隐私，本门户已关闭根目录索引。请使用包含项目防猜令牌的完整链接打开对应实验面板。</p>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

export function ensureCleanRoomWebRootIndex(webRoot, slug = pluginSlug()) {
  const absWebRoot = validateSafeWebRoot(webRoot, slug);
  fs.mkdirSync(absWebRoot, { recursive: true });
  atomicWriteTextNoSymlink(absWebRoot, path.join(absWebRoot, 'robots.txt'), ROBOTS_TXT_DISALLOW_ALL, 'SYMLINK_FORBIDDEN_IN_WEB_ROOT');
  atomicWriteTextNoSymlink(absWebRoot, path.join(absWebRoot, 'index.html'), renderNonEnumeratingRootHtml(), 'SYMLINK_FORBIDDEN_IN_WEB_ROOT');
  return absWebRoot;
}

export function readPortalHostConfig({ env = process.env, slug = pluginSlug() } = {}) {
  const configPath = resolvePortalHostConfigPath({ env, slug });
  let stored = null;
  const st = safeLstat(configPath);
  if (st) {
    if (st.isSymbolicLink() || !st.isFile()) {
      throw makePortalError('CORRUPT_PORTAL_HOST_CONFIG', `Portal host config "${configPath}" cannot be a symbolic link or non-file.`);
    }
    try {
      const parsed = sanitizeParsedJson(JSON.parse(fs.readFileSync(configPath, 'utf8')));
      if (!isPlainObject(parsed)) throw new Error('Root must be an object');
      stored = parsed;
    } catch (err) {
      throw makePortalError(
        'CORRUPT_PORTAL_HOST_CONFIG',
        `Invalid JSON in portal host config "${configPath}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const envWebRoot = typeof env?.EUREKA_PORTAL_WEB_ROOT === 'string' ? env.EUREKA_PORTAL_WEB_ROOT.trim() : '';
  const envBaseUrl = typeof env?.EUREKA_PORTAL_BASE_URL === 'string' ? env.EUREKA_PORTAL_BASE_URL.trim() : '';
  const envPrefix = typeof env?.EUREKA_PORTAL_PREFIX === 'string' ? env.EUREKA_PORTAL_PREFIX.trim() : '';

  const rawWebRoot = envWebRoot || (typeof stored?.webRoot === 'string' ? stored.webRoot.trim() : '');
  const rawBaseUrl = envBaseUrl || (typeof stored?.baseUrl === 'string' ? stored.baseUrl.trim() : '');
  const rawPrefix = envPrefix || (typeof stored?.prefix === 'string' ? stored.prefix : '/r');
  const enabled = stored ? stored.enabled !== false : Boolean(rawWebRoot || rawBaseUrl);

  const webRoot = rawWebRoot ? validateSafeWebRoot(rawWebRoot, slug) : '';
  const baseUrl = rawBaseUrl ? normalizePortalBaseUrl(rawBaseUrl) : '';
  const prefix = normalizePortalPrefix(rawPrefix);

  return {
    exists: Boolean(stored),
    configPath,
    enabled,
    baseUrl,
    webRoot,
    prefix: prefix || '/r',
    updatedAt: typeof stored?.updatedAt === 'string' ? stored.updatedAt : null,
  };
}

export function configurePortalHost({
  baseUrl,
  webRoot,
  prefix,
  enabled = true,
  env = process.env,
  slug = pluginSlug(),
} = {}) {
  const configPath = resolvePortalHostConfigPath({ env, slug });
  assertExistingAncestorsNotSymlink(configPath, 'SYMLINK_FORBIDDEN_IN_PORTAL');
  const prev = readPortalHostConfig({ env: { ...env, EUREKA_PORTAL_WEB_ROOT: '', EUREKA_PORTAL_BASE_URL: '' }, slug });

  const nextBaseUrl =
    baseUrl !== undefined ? normalizePortalBaseUrl(baseUrl) : prev.baseUrl;
  const nextWebRoot =
    webRoot !== undefined
      ? String(webRoot).trim()
        ? validateSafeWebRoot(webRoot, slug)
        : ''
      : prev.webRoot;
  const nextPrefix =
    prefix !== undefined ? normalizePortalPrefix(prefix) || '/' : prev.prefix || '/r';
  const nextEnabled = Boolean(enabled);
  const now = new Date().toISOString();

  const record = {
    schemaVersion: '2.6.0',
    enabled: nextEnabled,
    baseUrl: nextBaseUrl,
    webRoot: nextWebRoot,
    prefix: nextPrefix === '/' ? '/' : nextPrefix,
    updatedAt: now,
  };

  atomicWriteJson(configPath, record);
  if (nextEnabled && nextWebRoot) {
    ensureCleanRoomWebRootIndex(nextWebRoot, slug);
  }

  return {
    ok: true,
    configPath,
    ...record,
  };
}

export function generateCapabilityToken(length = 8) {
  const chars = [];
  while (chars.length < length) {
    const buf = crypto.randomBytes(length * 2);
    for (let i = 0; i < buf.length && chars.length < length; i++) {
      if (buf[i] < TOKEN_MAX_UNBIASED_BYTE) {
        chars.push(TOKEN_ALPHABET[buf[i] % TOKEN_ALPHABET.length]);
      }
    }
  }
  return chars.join('');
}

export function deriveProjectAsciiSlug(rawCandidate, canonicalRoot, strictExplicit = false) {
  const shortHash = crypto
    .createHash('sha256')
    .update(path.resolve(canonicalRoot || process.cwd()), 'utf8')
    .digest('hex')
    .slice(0, 6);

  const cleaned = String(rawCandidate ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');

  if (strictExplicit) {
    const capped = cleaned.slice(0, 40).replace(/-+$/g, '');
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(capped)) {
      throw makePortalError(
        'INVALID_PORTAL_SLUG',
        `Invalid project portal slug "${rawCandidate}" (expected 2..40 lowercase ASCII alphanumeric/hyphen characters).`
      );
    }
    return capped;
  }

  if (!cleaned || cleaned.length < 2) {
    return `research-${shortHash}`;
  }
  if (/^(?:work|tmp|temp|test|proj|project|topic|t\d+)$/.test(cleaned)) {
    return `${cleaned}-${shortHash}`.slice(0, 40).replace(/-+$/g, '');
  }
  const capped = cleaned.slice(0, 40).replace(/-+$/g, '');
  return /^[a-z0-9][a-z0-9-]{1,39}$/.test(capped) ? capped : `research-${shortHash}`;
}

export function buildProjectPortalUrls(baseUrl, projectUrlKey, topicIds = []) {
  const cleanBase = baseUrl ? String(baseUrl).replace(/\/+$/g, '') : '';
  if (!cleanBase || !projectUrlKey) {
    return {
      portalUrl: null,
      topicUrls: {},
      isolatedTopicUrls: {},
      topicHashUrl: () => null,
      isolatedTopicUrl: () => null,
    };
  }
  const portalUrl = `${cleanBase}/${projectUrlKey}/`;
  const topicHashUrl = (topicId, roundId = '', branchId = '') => {
    const parts = [];
    if (topicId) parts.push(`topic=${encodeURIComponent(topicId)}`);
    if (roundId) parts.push(`round=${encodeURIComponent(roundId)}`);
    if (branchId) parts.push(`branch=${encodeURIComponent(branchId)}`);
    return parts.length > 0 ? `${portalUrl}#${parts.join('&')}` : portalUrl;
  };
  const isolatedTopicUrl = (topicId) =>
    `${portalUrl}topics/${encodeURIComponent(topicId)}/explore.html`;

  const topicUrls = {};
  const isolatedTopicUrls = {};
  for (const tId of topicIds) {
    if (FORBIDDEN_OBJECT_KEYS.has(tId)) continue;
    topicUrls[tId] = topicHashUrl(tId);
    isolatedTopicUrls[tId] = isolatedTopicUrl(tId);
  }
  return {
    portalUrl,
    topicUrls,
    isolatedTopicUrls,
    topicHashUrl,
    isolatedTopicUrl,
  };
}

export function ensureProjectPortalConfig(
  cwd = process.cwd(),
  {
    slugName = '',
    tokenMode = '',
    rotateToken = false,
    title = '',
    topicIds = [],
    slug = pluginSlug(),
    env = process.env,
  } = {}
) {
  const canonicalRoot = resolveCanonicalProjectRoot(path.resolve(cwd || process.cwd()), slug);
  const ctrlDir = path.join(canonicalRoot, `.${slug}`);
  assertNoSymlinkChain(canonicalRoot, ctrlDir, 'SYMLINK_FORBIDDEN_IN_PORTAL');
  fs.mkdirSync(ctrlDir, { recursive: true });

  const configPath = path.join(ctrlDir, 'portal-config.json');
  const st = safeLstat(configPath);
  let existing = null;
  if (st) {
    if (st.isSymbolicLink() || !st.isFile()) {
      throw makePortalError('CORRUPT_PORTAL_CONFIG', `portal-config.json ("${configPath}") cannot be a symbolic link or non-file.`);
    }
    try {
      const parsed = sanitizeParsedJson(JSON.parse(fs.readFileSync(configPath, 'utf8')));
      if (isPlainObject(parsed)) existing = parsed;
    } catch (err) {
      throw makePortalError(
        'CORRUPT_PORTAL_CONFIG',
        `Invalid JSON in "${configPath}": ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const rawMode = String(tokenMode ?? '').trim().toLowerCase();
  if (rawMode && !['auto', 'off'].includes(rawMode)) {
    throw makePortalError('INVALID_PORTAL_TOKEN_MODE', `--token must be "auto" or "off" (got "${tokenMode}").`);
  }
  const effectiveTokenMode = rawMode || (existing?.tokenMode === 'off' ? 'off' : 'auto');

  let seedTitle = title;
  if (!seedTitle && !existing?.projectSlug) {
    const portJsonPath = path.join(ctrlDir, 'memory', 'portfolio.json');
    const portSt = safeLstat(portJsonPath);
    if (portSt && !portSt.isSymbolicLink() && portSt.isFile()) {
      try {
        const pObj = sanitizeParsedJson(JSON.parse(fs.readFileSync(portJsonPath, 'utf8')));
        if (typeof pObj?.topics?.[0]?.title === 'string' && !/^Primary Research Topic$/i.test(pObj.topics[0].title.trim())) {
          seedTitle = pObj.topics[0].title.trim();
        }
      } catch {
        /* ignore */
      }
    }
  }

  const existingValidSlug =
    typeof existing?.projectSlug === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(existing.projectSlug)
      ? existing.projectSlug
      : '';
  const existingValidToken =
    typeof existing?.token === 'string' && /^[a-z0-9]{8}$/.test(existing.token) ? existing.token : '';

  const projectSlug = slugName
    ? deriveProjectAsciiSlug(slugName, canonicalRoot, true)
    : existingValidSlug
      ? existingValidSlug
      : deriveProjectAsciiSlug(seedTitle || path.basename(canonicalRoot), canonicalRoot, false);

  let token = existingValidToken;
  if (effectiveTokenMode === 'off') {
    if (rotateToken) token = generateCapabilityToken(8);
  } else if (rotateToken || !token) {
    let candidate = generateCapabilityToken(8);
    while (rotateToken && candidate === token) {
      candidate = generateCapabilityToken(8);
    }
    token = candidate;
  }

  const projectUrlKey = effectiveTokenMode === 'off' ? projectSlug : `${projectSlug}--${token}`;
  const isConsistentPreviousKey =
    Boolean(existingValidSlug) &&
    typeof existing?.projectUrlKey === 'string' &&
    (existing.projectUrlKey === existingValidSlug ||
      (Boolean(existingValidToken) && existing.projectUrlKey === `${existingValidSlug}--${existingValidToken}`));
  const previousUrlKey =
    isConsistentPreviousKey && existing.projectUrlKey !== projectUrlKey
      ? existing.projectUrlKey
      : null;

  const needsWrite =
    !existing ||
    existing.projectSlug !== projectSlug ||
    existing.tokenMode !== effectiveTokenMode ||
    existing.token !== token ||
    existing.projectUrlKey !== projectUrlKey;

  const now = new Date().toISOString();
  const savedRecord = {
    schemaVersion: '2.6.0',
    projectSlug,
    tokenMode: effectiveTokenMode,
    token,
    projectUrlKey,
    createdAt: typeof existing?.createdAt === 'string' ? existing.createdAt : now,
    updatedAt: needsWrite ? now : existing.updatedAt || now,
  };

  if (needsWrite) {
    atomicWriteJson(configPath, savedRecord);
    writePortalGovernanceSealSafe(canonicalRoot, [configPath], env, slug);
  }

  const effectiveTopicIds =
    Array.isArray(topicIds) && topicIds.length > 0 ? topicIds : discoverWorkspaceTopicIdsQuick(canonicalRoot, slug);
  const hostCfg = readPortalHostConfig({ env, slug });
  const urls = buildProjectPortalUrls(hostCfg.enabled ? hostCfg.baseUrl : '', projectUrlKey, effectiveTopicIds);

  // Revoke stale URL directory in clean-room webRoot ONLY when structurally & cryptographically owned by this workspace
  if (previousUrlKey && hostCfg.webRoot && /^[a-z0-9][a-z0-9-]{1,52}$/.test(previousUrlKey)) {
    const staleDir = path.join(hostCfg.webRoot, previousUrlKey);
    const staleSt = safeLstat(staleDir);
    if (staleSt && !staleSt.isSymbolicLink() && staleSt.isDirectory()) {
      let safeToDelete = false;
      try {
        const realWebRoot = fs.realpathSync(hostCfg.webRoot);
        const realStaleDir = fs.realpathSync(staleDir);
        if (realStaleDir !== realWebRoot && isRealPathInside(realWebRoot, realStaleDir)) {
          const headSnippet = readHtmlHeadSnippetSafe(path.join(staleDir, 'index.html'));
          const ownerWsId = extractPortalWorkspaceIdFromHtml(headSnippet);
          if (ownerWsId && ownerWsId === computePortalWorkspaceId(canonicalRoot)) {
            safeToDelete = true;
          }
        }
      } catch {
        safeToDelete = false;
      }
      if (safeToDelete) {
        fs.rmSync(staleDir, { recursive: true, force: true });
      }
    }
  }

  return {
    ok: true,
    canonicalRoot,
    configPath,
    ...savedRecord,
    previousUrlKey,
    hostConfig: hostCfg,
    urls,
  };
}

// ============================================================================
// 2. Zero-CDN Self-Contained Interactive HTML/SVG Renderer (`renderPortalHtml`)
// ============================================================================

export function escapeHtmlText(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeSerializeJsonForHtmlScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildInlinePortalStyles() {
  return [
    ':root {',
    '  --bg: #FAF9F6; --surface: #FFFFFF; --surface-subtle: #F4F3EE; --surface-active: #EBE9E2;',
    '  --border: #E6E4DD; --border-strong: #CFCBC2; --rule-heavy: #18181B;',
    '  --ink: #18181B; --ink-secondary: #3F3F46; --ink-muted: #63636B;',
    '  --btn-primary-bg: #18181B; --btn-primary-ink: #FAF9F6;',
    '  --data-ours: #0072B2; --data-ours-ribbon: rgba(0, 114, 178, 0.16);',
    '  --data-ours-microbar: rgba(0, 114, 178, 0.24); --data-ours-microbar-best: rgba(0, 114, 178, 0.52);',
    '  --data-sota: #D55E00; --data-donor: #009E73; --data-ablation: #E69F00;',
    '  --data-aux: #CC79A7; --data-sky: #56B4E9; --data-pruned: #8C8C94; --chart-grid: #EAE8E1;',
    '  --status-pos-ink: #14532D; --status-pos-bg: #EEF6F0; --status-pos-border: #BBD8C4;',
    '  --status-warn-ink: #78350F; --status-warn-bg: #FAF3E3; --status-warn-border: #E5CE9C;',
    '  --status-neg-ink: #7F1D1D; --status-neg-bg: #FAF0EF; --status-neg-border: #E5C2BE;',
    '  --status-neu-ink: #3F3F46; --status-neu-bg: #F4F3EE; --status-neu-border: #DCD9D0;',
    '  --font-serif: "Source Serif 4", Charter, "Bitstream Charter", Georgia, "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", serif;',
    '  --font-sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;',
    '  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;',
    '}',
    '[data-theme="dark"] {',
    '  --bg: #090D16; --surface: #111827; --surface-subtle: #172033; --surface-active: #1E293B;',
    '  --border: #1F2937; --border-strong: #374151; --rule-heavy: #E5E7EB;',
    '  --ink: #F3F4F6; --ink-secondary: #CBD5E1; --ink-muted: #94A3B8;',
    '  --btn-primary-bg: #F3F4F6; --btn-primary-ink: #090D16;',
    '  --data-ours: #56B4E9; --data-ours-ribbon: rgba(86, 180, 233, 0.18);',
    '  --data-ours-microbar: rgba(86, 180, 233, 0.24); --data-ours-microbar-best: rgba(86, 180, 233, 0.50);',
    '  --data-sota: #E69F00; --data-donor: #2DD4BF; --data-ablation: #F0E442;',
    '  --data-aux: #E899C8; --data-sky: #7DD3FC; --data-pruned: #64748B; --chart-grid: #1B2436;',
    '  --status-pos-ink: #86EFAC; --status-pos-bg: rgba(20, 83, 45, 0.36); --status-pos-border: rgba(134, 239, 172, 0.28);',
    '  --status-warn-ink: #FCD34D; --status-warn-bg: rgba(120, 53, 15, 0.36); --status-warn-border: rgba(252, 211, 77, 0.28);',
    '  --status-neg-ink: #FCA5A5; --status-neg-bg: rgba(127, 29, 29, 0.36); --status-neg-border: rgba(252, 165, 165, 0.28);',
    '  --status-neu-ink: #CBD5E1; --status-neu-bg: #172033; --status-neu-border: #334155;',
    '}',
    '*, *::before, *::after { box-sizing: border-box; }',
    'html, body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--font-sans); font-size: 14px; line-height: 1.6; -webkit-font-smoothing: antialiased; overflow-x: clip; }',
    '.num, .kpi-val-lead, .kpi-val, table.acad-table th.num-col, table.acad-table td.num-col { font-family: var(--font-mono); font-variant-numeric: tabular-nums; font-feature-settings: "tnum" 1; }',
    '.shell { max-width: 1280px; margin: 0 auto; padding: 0 24px 72px; }',
    '.topbar { position: sticky; top: 0; z-index: 30; background: var(--bg); border-bottom: 1px solid var(--border); padding: 10px 24px; }',
    '.topbar-inner { max-width: 1280px; margin: 0 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }',
    '.brand { display: flex; align-items: center; gap: 10px; min-width: 0; }',
    '.brand-emblem { width: 22px; height: 22px; color: var(--ink); display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }',
    '.brand-title { font-family: var(--font-serif); font-size: 18px; font-weight: 600; line-height: 1.3; letter-spacing: -0.015em; margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 540px; }',
    '.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',
    '.btn { appearance: none; border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink-secondary); font-family: var(--font-sans); font-size: 12px; font-weight: 500; padding: 4px 10px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; text-decoration: none; transition: border-color .12s, background .12s, color .12s; }',
    '.btn:hover { border-color: var(--ink); color: var(--ink); background: var(--surface-subtle); }',
    '.btn-active { background: var(--btn-primary-bg); border-color: var(--btn-primary-bg); color: var(--btn-primary-ink); font-weight: 600; }',
    '.btn-active:hover { background: var(--btn-primary-bg); color: var(--btn-primary-ink); }',
    '.seg-switch { display: inline-flex; align-items: center; border: 1px solid var(--border-strong); border-radius: 2px; overflow: hidden; background: var(--surface); }',
    '.seg-opt { appearance: none; border: none; border-right: 1px solid var(--border); background: transparent; color: var(--ink-secondary); font-family: var(--font-sans); font-size: 11.5px; font-weight: 500; padding: 3px 9px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }',
    '.seg-opt:last-child { border-right: none; }',
    '.seg-opt:hover { color: var(--ink); background: var(--surface-subtle); }',
    '.seg-opt.active { background: var(--btn-primary-bg); color: var(--btn-primary-ink); font-weight: 600; }',
    '.badge { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; padding: 1px 7px; border-radius: 2px; border: 1px solid var(--status-neu-border); background: var(--status-neu-bg); color: var(--status-neu-ink); white-space: nowrap; }',
    '.badge-pos { background: var(--status-pos-bg); border-color: var(--status-pos-border); color: var(--status-pos-ink); }',
    '.badge-warn { background: var(--status-warn-bg); border-color: var(--status-warn-border); color: var(--status-warn-ink); }',
    '.badge-neg { background: var(--status-neg-bg); border-color: var(--status-neg-border); color: var(--status-neg-ink); }',
    '.badge-thinking-ultra { background: var(--btn-primary-bg); border-color: var(--btn-primary-bg); color: var(--btn-primary-ink); }',
    '.badge-thinking-lite { background: var(--status-pos-bg); border-color: var(--status-pos-border); color: var(--status-pos-ink); }',
    '.badge-thinking-standard { background: var(--status-neu-bg); border-color: var(--status-neu-border); color: var(--status-neu-ink); }',
    '.topic-bar { background: var(--bg); border-bottom: 1px solid var(--border); padding: 0 24px; overflow-x: auto; }',
    '.topic-bar-inner { max-width: 1280px; margin: 0 auto; display: flex; align-items: stretch; gap: 18px; min-height: 40px; }',
    '.topic-tab { appearance: none; border: none; border-bottom: 2px solid transparent; background: transparent; color: var(--ink-muted); padding: 9px 2px 8px; font-family: var(--font-sans); font-size: 12.5px; font-weight: 500; cursor: pointer; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }',
    '.topic-tab:hover { color: var(--ink); }',
    '.topic-tab.active { color: var(--ink); font-weight: 600; border-bottom-color: var(--rule-heavy); }',
    '.layer-section { margin-top: 32px; }',
    '.layer-header { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 14px; padding-bottom: 8px; border-bottom: 1px solid var(--rule-heavy); }',
    '.layer-tag { font-size: 11px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--ink-muted); }',
    '.layer-title { font-family: var(--font-serif); font-size: 19px; font-weight: 600; line-height: 1.3; letter-spacing: -0.01em; margin: 3px 0 0; color: var(--ink); }',
    '.panel { background: var(--surface); border: 1px solid var(--border); border-radius: 0; padding: 16px 18px; }',
    '.callout-decision { background: var(--status-warn-bg); border: 1px solid var(--status-warn-border); border-left: 3px solid var(--status-warn-ink); padding: 13px 16px; margin-bottom: 16px; }',
    '.kpi-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); background: transparent; margin-bottom: 16px; }',
    '.kpi-cell { padding: 16px 20px 16px 0; border-right: 1px solid var(--border); display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }',
    '.kpi-cell:not(:first-child) { padding-left: 20px; }',
    '.kpi-cell:last-child { border-right: none; padding-right: 0; }',
    '.kpi-label { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-muted); margin-bottom: 6px; display: flex; align-items: center; justify-content: space-between; gap: 6px; }',
    '.kpi-val-lead { font-size: 30px; font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; color: var(--ink); }',
    '.kpi-val { font-size: 22px; font-weight: 400; line-height: 1.15; letter-spacing: -0.015em; color: var(--ink); }',
    '.kpi-std { font-size: 13px; font-weight: 400; color: var(--ink-muted); margin-left: 5px; }',
    '.kpi-foot { font-size: 12px; color: var(--ink-secondary); margin-top: 8px; display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }',
    '.seals-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--border); padding-bottom: 14px; margin-bottom: 18px; gap: 12px; }',
    '.seal-item { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding-right: 10px; }',
    '.seal-name { font-size: 12px; font-weight: 600; color: var(--ink); }',
    '.seal-detail { font-size: 11.5px; color: var(--ink-muted); margin-top: 2px; }',
    '.finding-section { padding: 4px 0 16px; border-bottom: 1px solid var(--border); }',
    '.finding-headline { font-family: var(--font-serif); font-size: 17px; font-weight: 600; color: var(--ink); margin: 0 0 14px; line-height: 1.5; max-width: 74ch; }',
    '.pillars-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; border-top: 1px solid var(--border); padding-top: 12px; }',
    '.pillar-col { min-width: 0; }',
    '.pillar-title { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-muted); margin-bottom: 4px; }',
    '.pillar-body { font-size: 13.5px; color: var(--ink-secondary); margin: 0; line-height: 1.6; }',
    '.advisor-nav-box, .six-bridge-box, .ideation-box { border-top: 1px solid var(--border); padding: 14px 0 4px; margin-top: 14px; }',
    '.advisor-nav-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }',
    '.advisor-nav-title { font-family: var(--font-serif); font-size: 14.5px; font-weight: 600; color: var(--ink); display: flex; align-items: center; gap: 8px; }',
    '.advisor-rationale { font-size: 13px; color: var(--ink-secondary); margin: 0 0 10px; line-height: 1.6; max-width: 78ch; }',
    '.advisor-axes-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }',
    '.advisor-axis-card { border-left: 2px solid var(--border-strong); padding: 4px 0 4px 12px; }',
    '.advisor-axis-card.axis-primary { border-left-color: var(--data-ours); }',
    '.advisor-axis-head { font-size: 12.5px; font-weight: 600; color: var(--ink); margin-bottom: 4px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }',
    '.advisor-axis-body { font-size: 12.5px; color: var(--ink-secondary); margin: 0; line-height: 1.55; }',
    '.reality-deviation-note { margin-top: 5px !important; font-size: 12px !important; color: var(--ink-secondary) !important; border-left: 2px solid var(--data-ours); padding-left: 8px; }',
    '.bridge-progress-track { width: 100%; height: 4px; background: var(--surface-subtle); border: none; overflow: hidden; margin: 8px 0 10px; }',
    '.bridge-progress-fill { height: 100%; background: var(--data-ours); }',
    '.bridges-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 8px; }',
    '.bridge-chip { border: 1px solid var(--border); background: var(--surface); padding: 8px 10px; font-size: 12px; }',
    '.bridge-chip.bridge-verified { border-left: 2px solid var(--status-pos-ink); }',
    '.bridge-chip.bridge-missing { border-left: 2px solid var(--status-warn-ink); }',
    '.salvage-pre { background: var(--surface-subtle); border-left: 2px solid var(--border-strong); padding: 9px 12px; font-family: var(--font-mono); font-size: 12px; white-space: pre-wrap; word-break: break-word; margin: 8px 0 0; }',
    '.evo-observatory { background: var(--surface); border: 1px solid var(--border); padding: 14px 16px; }',
    '.evo-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding-bottom: 10px; margin-bottom: 8px; border-bottom: 1px solid var(--border); }',
    '.chart-legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11.5px; color: var(--ink-secondary); align-items: center; }',
    '.legend-item { display: inline-flex; align-items: center; gap: 5px; }',
    '.scale-guard-note { font-size: 11.5px; color: var(--status-warn-ink); background: var(--status-warn-bg); border: 1px solid var(--status-warn-border); padding: 4px 9px; margin-bottom: 8px; }',
    '.chart-wrap { position: relative; overflow-x: auto; padding-bottom: 2px; }',
    '.chart-svg { width: 100%; min-width: 600px; height: auto; display: block; user-select: none; }',
    '.svg-tooltip { position: fixed; z-index: 80; pointer-events: none; background: var(--surface); color: var(--ink); border: 1px solid var(--rule-heavy); padding: 8px 11px; font-size: 12px; max-width: 310px; display: none; }',
    '.filter-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin: 16px 0 12px; padding-bottom: 10px; border-bottom: 1px solid var(--border); }',
    '.pill-group { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }',
    '.filter-pill { appearance: none; border: 1px solid var(--border); background: var(--surface); color: var(--ink-secondary); font-size: 11.5px; padding: 3px 9px; border-radius: 2px; cursor: pointer; display: inline-flex; align-items: center; gap: 4px; }',
    '.filter-pill:hover { border-color: var(--border-strong); color: var(--ink); }',
    '.filter-pill.active { background: var(--btn-primary-bg); border-color: var(--btn-primary-bg); color: var(--btn-primary-ink); font-weight: 600; }',
    '.search-input { border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink); font-size: 12px; padding: 4px 10px; border-radius: 2px; min-width: 210px; }',
    '.attempts-list { display: flex; flex-direction: column; border-top: 1px solid var(--border); }',
    '.attempt-card { background: var(--surface); border-bottom: 1px solid var(--border); border-left: 2px solid transparent; padding: 14px 16px; }',
    '.attempt-card.selected { border-left-color: var(--data-ours); background: var(--surface-subtle); }',
    '.attempt-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }',
    '.meta-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }',
    '.attempt-hyp { font-size: 13.5px; color: var(--ink); margin: 0 0 8px; line-height: 1.55; max-width: 78ch; }',
    '.metrics-strip { display: flex; flex-wrap: wrap; gap: 16px; padding: 6px 0; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); font-size: 12px; margin-bottom: 8px; }',
    '.verdict-line { font-size: 12.5px; color: var(--ink-secondary); margin: 0; }',
    'details.doc-drawer { margin-top: 8px; padding-top: 6px; }',
    'details.doc-drawer summary { cursor: pointer; font-size: 12px; font-weight: 600; color: var(--data-ours); }',
    '.pre-clean { background: var(--surface-subtle); border: 1px solid var(--border); padding: 11px 13px; font-family: var(--font-mono); font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; overflow-x: auto; max-height: 420px; margin: 8px 0 0; }',
    '.table-card { margin-bottom: 20px; }',
    '.table-head-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }',
    '.table-wrap { overflow-x: auto; background: var(--surface); }',
    'table.acad-table { width: 100%; border-collapse: collapse; font-size: 13px; }',
    'table.acad-table thead th { border-top: 1.5px solid var(--rule-heavy); border-bottom: 1px solid var(--rule-heavy); padding: 8px 12px; text-align: left; font-weight: 600; color: var(--ink); cursor: pointer; white-space: nowrap; user-select: none; background: var(--surface); }',
    'table.acad-table thead th.num-col, table.acad-table tbody td.num-col { text-align: right; }',
    'table.acad-table tbody td { padding: 7px 12px 9px; border-bottom: 1px solid var(--border); color: var(--ink-secondary); vertical-align: top; position: relative; }',
    'table.acad-table tbody tr:last-child td { border-bottom: 1.5px solid var(--rule-heavy); }',
    'table.acad-table tbody tr:hover td { background: var(--surface-subtle); }',
    '.cell-microbar { position: absolute; left: 12px; bottom: 0; height: 2px; background: var(--data-ours-microbar); pointer-events: none; }',
    'td.rank-best .cell-microbar { background: var(--data-ours-microbar-best); }',
    '.rank-best { font-weight: 700; color: var(--ink); }',
    '.rank-second { text-decoration: underline; text-underline-offset: 3px; }',
    '.delta-good { color: var(--status-pos-ink); font-weight: 600; }',
    '.delta-bad { color: var(--status-neg-ink); font-weight: 600; }',
    '.insights-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; margin-top: 10px; }',
    '.insight-card { background: var(--surface); border: 1px solid var(--border); padding: 12px 14px; }',
    '.insight-title { font-size: 12.5px; font-weight: 600; color: var(--ink); margin-bottom: 6px; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }',
    '.figures-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }',
    '.figure-card { background: var(--surface); border: 1px solid var(--border); padding: 12px; display: flex; flex-direction: column; gap: 8px; }',
    '.figure-mat-thumb { background: #FFFFFF; border: 1px solid var(--border); padding: 8px; display: flex; align-items: center; justify-content: center; }',
    '.figure-card img { width: 100%; max-height: 260px; object-fit: contain; background: #FFFFFF; cursor: zoom-in; display: block; }',
    '.timeline-list { display: flex; flex-direction: column; border-top: 1px solid var(--border); }',
    '.timeline-item { border-bottom: 1px solid var(--border); border-left: 2px solid var(--data-ours); padding: 10px 14px; background: var(--surface); }',
    '.lightbox { position: fixed; inset: 0; z-index: 100; background: rgba(9, 13, 22, 0.84); display: none; align-items: center; justify-content: center; padding: 20px; }',
    '.lightbox.open { display: flex; }',
    '.lightbox-inner { width: min(1040px, 95vw); max-height: 92vh; overflow-y: auto; background: var(--surface); border: 1px solid var(--border-strong); padding: 16px 18px; display: flex; flex-direction: column; gap: 12px; }',
    '.lightbox-print-mat { background: #FFFFFF; border: 1px solid var(--border-strong); padding: 16px; display: flex; align-items: center; justify-content: center; min-height: 220px; overflow: auto; }',
    '.lightbox-print-mat img { max-width: 100%; max-height: 62vh; object-fit: contain; background: #FFFFFF; display: block; }',
    '.lightbox-print-mat.is-bw-fallback img { filter: grayscale(100%); }',
    '.lightbox-caption-box { border-top: 1px solid var(--border); padding-top: 10px; font-size: 12.5px; color: var(--ink-secondary); line-height: 1.55; }',
    '.toast { position: fixed; bottom: 20px; right: 20px; z-index: 110; background: var(--rule-heavy); color: var(--bg); padding: 7px 13px; border-radius: 2px; font-size: 12px; font-weight: 500; display: none; }',
    '@media (max-width: 960px) {',
    '  .kpi-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
    '  .kpi-cell:nth-child(1), .kpi-cell:nth-child(2) { border-bottom: 1px solid var(--border); }',
    '  .kpi-cell:nth-child(2) { border-right: none; padding-right: 0; }',
    '  .kpi-cell:nth-child(3) { padding-left: 0; }',
    '  .seals-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
    '  .pillars-grid, .advisor-axes-grid, .bridges-grid { grid-template-columns: 1fr; }',
    '}',
    '@media (max-width: 640px) {',
    '  .shell { padding: 0 14px 52px; }',
    '  .topbar { padding: 8px 14px; }',
    '  .topic-bar { padding: 0 14px; }',
    '  .brand-title { max-width: 210px; font-size: 15.5px; }',
    '  .kpi-cell { padding: 12px 10px 12px 0; }',
    '  .kpi-cell:nth-child(2), .kpi-cell:nth-child(4) { padding-left: 10px; }',
    '  .kpi-val-lead { font-size: 24px; }',
    '  .kpi-val { font-size: 18px; }',
    '  .seals-strip, .insights-grid, .figures-grid { grid-template-columns: 1fr; }',
    '  .search-input { width: 100%; min-width: 0; }',
    '  table.acad-table th:first-child, table.acad-table td:first-child { position: sticky; left: 0; z-index: 2; background: var(--surface); }',
    '}',
    '@media (prefers-reduced-motion: reduce) {',
    '  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }',
    '}',
    '@media print {',
    '  :root, [data-theme="dark"] { --bg: #FFFFFF; --surface: #FFFFFF; --surface-subtle: #F7F7F7; --ink: #000000; --ink-secondary: #222222; --ink-muted: #555555; --border: #CCCCCC; --rule-heavy: #000000; --data-ours: #0072B2; --data-sota: #D55E00; --data-donor: #009E73; }',
    '  body { background: #FFFFFF !important; color: #000000 !important; font-size: 10.5pt; }',
    '  .topbar, .topic-bar, .toolbar, .evo-toolbar .seg-switch, .evo-toolbar .btn, .filter-bar, .lightbox, .toast { display: none !important; }',
    '  .shell { max-width: 100%; padding: 0; }',
    '  .evo-observatory, .table-card, .figure-card, .insight-card { break-inside: avoid; page-break-inside: avoid; border-color: #CCCCCC; }',
    '}',
    buildHeroStudioStyles(),
  ].join('\n');
}

function buildInlinePortalClientScript() {
  return [
    '(function() {',
    '  "use strict";',
    '  var BS = String.fromCharCode(92);',
    '  var SVG_NS = "http://www.w3.org/2000/svg";',
    '',
    '  function parseLeadingNumeric(rawCell) {',
    '    if (rawCell === null || rawCell === undefined) return null;',
    '    if (typeof rawCell === "number") return isFinite(rawCell) ? rawCell : null;',
    '    var s = String(rawCell).trim().replace(/^\\*\\*|\\*\\*$/g, "").replace(/^`|`$/g, "").trim();',
    '    if (!s || s === "-" || s === "—" || /^(?:true|false|n\\/a|none)$/i.test(s)) return null;',
    '    if (/^(?:r\\d+|b\\d+|g\\d+|t\\d+|L[1-4])$/i.test(s)) return null;',
    '    var m = /^([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?)(?:\\s*(?:%|\\u00b1|\\+-|\\+\\/-|\\(|ms|s|GB|MB|M|G))?$/i.exec(s);',
    '    if (!m) {',
    '      var pm = /^([-+]?(?:\\d+\\.?\\d*|\\.\\d+))\\s*(?:\\u00b1|\\+\\/-|\\+-)\\s*(?:\\d+\\.?\\d*|\\.\\d+)%?$/i.exec(s);',
    '      if (!pm) return null;',
    '      var pv = Number(pm[1]);',
    '      return isFinite(pv) ? pv : null;',
    '    }',
    '    var val = Number(m[1]);',
    '    return isFinite(val) ? val : null;',
    '  }',
    '',
    '  function splitMeanAndStdCell(rawCell) {',
    '    var s = String(rawCell === null || rawCell === undefined ? "" : rawCell).replace(/\\r?\\n+/g, " ").trim();',
    '    var pm = /^([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?%?)\\s*(?:\\u00b1|\\+\\/-|\\+-)\\s*([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?%?)$/i.exec(s);',
    '    if (pm) return { meanStr: pm[1].trim(), stdStr: pm[2].trim(), hasStd: true };',
    '    var paren = /^([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?%?)\\s*\\(([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?%?)\\)$/i.exec(s);',
    '    if (paren) return { meanStr: paren[1].trim(), stdStr: paren[2].trim(), hasStd: true };',
    '    return { meanStr: s, stdStr: "", hasStd: false };',
    '  }',
    '',
    '  function computeTableColumnRanks(table) {',
    '    var headers = Array.isArray(table && table.headers) ? table.headers : [];',
    '    var rows = Array.isArray(table && table.rows) ? table.rows : [];',
    '    var dirs = Array.isArray(table && table.columnDirections) ? table.columnDirections : [];',
    '    var colMeta = [];',
    '    for (var c = 0; c < headers.length; c++) {',
    '      var dir = dirs[c] || "none";',
    '      var vals = [];',
    '      var numericHits = 0;',
    '      for (var r = 0; r < rows.length; r++) {',
    '        var nv = parseLeadingNumeric(rows[r] ? rows[r][c] : null);',
    '        if (nv !== null) {',
    '          numericHits++;',
    '          vals.push(nv);',
    '        }',
    '      }',
    '      var isNumeric = numericHits > 0 && numericHits >= Math.ceil(rows.length * 0.5);',
    '      var best = null, second = null, min = null, max = null;',
    '      if (vals.length > 0) {',
    '        min = Math.min.apply(null, vals);',
    '        max = Math.max.apply(null, vals);',
    '      }',
    '      if (isNumeric && dir !== "none" && c > 0 && rows.length >= 2) {',
    '        var uniq = [];',
    '        for (var u = 0; u < vals.length; u++) {',
    '          if (uniq.indexOf(vals[u]) === -1) uniq.push(vals[u]);',
    '        }',
    '        uniq.sort(function(a, b) { return dir === "lower" ? a - b : b - a; });',
    '        if (uniq.length >= 1) best = uniq[0];',
    '        if (uniq.length >= 2) second = uniq[1];',
    '      }',
    '      colMeta.push({ isNumeric: isNumeric, direction: dir, best: best, second: second, min: min, max: max });',
    '    }',
    '    return colMeta;',
    '  }',
    '',
    '  function escapeLatexCell(raw) {',
    '    var s = String(raw === null || raw === undefined ? "" : raw).replace(/\\r?\\n+/g, " ").trim();',
    '    var out = "";',
    '    for (var i = 0; i < s.length; i++) {',
    '      var ch = s[i];',
    '      if (ch === BS) out += BS + "textbackslash{}";',
    '      else if (ch === "&" || ch === "%" || ch === "$" || ch === "#" || ch === "_" || ch === "{" || ch === "}") out += BS + ch;',
    '      else if (ch === "~") out += BS + "textasciitilde{}";',
    '      else if (ch === "^") out += BS + "textasciicircum{}";',
    '      else if (ch === "\\u00b1") out += "$" + BS + "pm$";',
    '      else if (ch === "\\u2191") out += "$" + BS + "uparrow$";',
    '      else if (ch === "\\u2193") out += "$" + BS + "downarrow$";',
    '      else out += ch;',
    '    }',
    '    return out || "---";',
    '  }',
    '',
    '  function convertTableToLatexTabular(table, opts) {',
    '    var mode = opts && opts.mode === "multirow" ? "multirow" : "single";',
    '    var headers = Array.isArray(table && table.headers) ? table.headers : [];',
    '    var rows = Array.isArray(table && table.rows) ? table.rows : [];',
    '    var meta = computeTableColumnRanks(table);',
    '    var claimGroupIdx = -1;',
    '    for (var hc = 0; hc < headers.length; hc++) {',
    '      if (/^claim[_-\\s]?group$/i.test(String(headers[hc] || "").trim())) { claimGroupIdx = hc; break; }',
    '    }',
    '    if (mode === "multirow" && headers.length >= 2) {',
    '      var mAlign = ["l", "l"];',
    '      for (var mc = 1; mc < headers.length; mc++) {',
    '        mAlign.push(meta[mc] && meta[mc].isNumeric ? "r" : "l");',
    '      }',
    '      var mHead = [escapeLatexCell(headers[0]), "Stat."];',
    '      for (var mh = 1; mh < headers.length; mh++) mHead.push(escapeLatexCell(headers[mh]));',
    '      var mLines = [];',
    '      mLines.push("% Requires: " + BS + "usepackage{booktabs, multirow}");',
    '      mLines.push(BS + "begin{tabular}{" + mAlign.join("") + "}");',
    '      mLines.push(BS + "toprule");',
    '      mLines.push(mHead.join(" & ") + " " + BS + BS);',
    '      mLines.push(BS + "midrule");',
    '      for (var mr = 0; mr < rows.length; mr++) {',
    '        if (mr > 0 && claimGroupIdx >= 0) {',
    '          var prevMg = String((rows[mr - 1] && rows[mr - 1][claimGroupIdx]) || "").trim();',
    '          var curMg = String((rows[mr] && rows[mr][claimGroupIdx]) || "").trim();',
    '          if (prevMg && curMg && prevMg !== curMg) {',
    '            if (mLines[mLines.length - 1] === BS + "addlinespace") mLines.pop();',
    '            mLines.push(BS + "midrule");',
    '          }',
    '        }',
    '        var methodRaw = rows[mr] && rows[mr][0] !== undefined ? rows[mr][0] : "";',
    '        var meanCells = [BS + "multirow{2}{*}{" + escapeLatexCell(methodRaw) + "}", "Mean"];',
    '        var stdCells = ["", "Std"];',
    '        for (var mj = 1; mj < headers.length; mj++) {',
    '          var cellRaw = rows[mr] && rows[mr][mj] !== undefined ? rows[mr][mj] : "";',
    '          var sp = splitMeanAndStdCell(cellRaw);',
    '          var meanEsc = escapeLatexCell(sp.meanStr);',
    '          var numV = parseLeadingNumeric(cellRaw);',
    '          if (numV !== null && meta[mj] && meta[mj].best !== null && numV === meta[mj].best) {',
    '            meanEsc = BS + "textbf{" + meanEsc + "}";',
    '          } else if (numV !== null && meta[mj] && meta[mj].second !== null && numV === meta[mj].second) {',
    '            meanEsc = BS + "underline{" + meanEsc + "}";',
    '          }',
    '          meanCells.push(meanEsc);',
    '          stdCells.push(sp.hasStd ? escapeLatexCell(sp.stdStr) : "---");',
    '        }',
    '        mLines.push(meanCells.join(" & ") + " " + BS + BS);',
    '        mLines.push(stdCells.join(" & ") + " " + BS + BS);',
    '        if (mr < rows.length - 1) mLines.push(BS + "addlinespace");',
    '      }',
    '      mLines.push(BS + "bottomrule");',
    '      mLines.push(BS + "end{tabular}");',
    '      return mLines.join("\\n");',
    '    }',
    '    var align = [];',
    '    for (var c = 0; c < headers.length; c++) {',
    '      align.push(c === 0 ? "l" : (meta[c] && meta[c].isNumeric ? "r" : "l"));',
    '    }',
    '    var lines = [];',
    '    lines.push(BS + "begin{tabular}{" + (align.join("") || "l") + "}");',
    '    lines.push(BS + "toprule");',
    '    lines.push(headers.map(escapeLatexCell).join(" & ") + " " + BS + BS);',
    '    lines.push(BS + "midrule");',
    '    for (var r = 0; r < rows.length; r++) {',
    '      if (r > 0 && claimGroupIdx >= 0) {',
    '        var prevCg = String((rows[r - 1] && rows[r - 1][claimGroupIdx]) || "").trim();',
    '        var curCg = String((rows[r] && rows[r][claimGroupIdx]) || "").trim();',
    '        if (prevCg && curCg && prevCg !== curCg) lines.push(BS + "midrule");',
    '      }',
    '      var cells = [];',
    '      for (var j = 0; j < headers.length; j++) {',
    '        var rawVal = rows[r] && rows[r][j] !== undefined ? rows[r][j] : "";',
    '        var esc = escapeLatexCell(rawVal);',
    '        var numVal = parseLeadingNumeric(rawVal);',
    '        if (numVal !== null && meta[j] && meta[j].best !== null && numVal === meta[j].best) {',
    '          esc = BS + "textbf{" + esc + "}";',
    '        } else if (numVal !== null && meta[j] && meta[j].second !== null && numVal === meta[j].second) {',
    '          esc = BS + "underline{" + esc + "}";',
    '        }',
    '        cells.push(esc);',
    '      }',
    '      lines.push(cells.join(" & ") + " " + BS + BS);',
    '    }',
    '    lines.push(BS + "bottomrule");',
    '    lines.push(BS + "end{tabular}");',
    '    return lines.join("\\n");',
    '  }',
    '',
    '  function convertTableToMarkdown(table) {',
    '    var headers = Array.isArray(table && table.headers) ? table.headers : [];',
    '    var rows = Array.isArray(table && table.rows) ? table.rows : [];',
    '    var meta = computeTableColumnRanks(table);',
    '    var escMd = function(v) { return String(v === null || v === undefined ? "" : v).replace(/\\|/g, BS + "|").replace(/\\r?\\n+/g, " ").trim() || "-"; };',
    '    var sep = headers.map(function(_, idx) { return idx > 0 && meta[idx] && meta[idx].isNumeric ? "---:" : ":---"; });',
    '    var lines = [',
    '      "| " + headers.map(escMd).join(" | ") + " |",',
    '      "| " + sep.join(" | ") + " |"',
    '    ];',
    '    for (var r = 0; r < rows.length; r++) {',
    '      var cells = [];',
    '      for (var c = 0; c < headers.length; c++) {',
    '        var rawVal = rows[r] && rows[r][c] !== undefined ? rows[r][c] : "";',
    '        var txt = escMd(rawVal);',
    '        var nv = parseLeadingNumeric(rawVal);',
    '        if (nv !== null && meta[c] && meta[c].best !== null && nv === meta[c].best) txt = "**" + txt + "**";',
    '        cells.push(txt);',
    '      }',
    '      lines.push("| " + cells.join(" | ") + " |");',
    '    }',
    '    return lines.join("\\n");',
    '  }',
    '',
    '  function convertTableToCsv(table) {',
    '    var headers = Array.isArray(table && table.headers) ? table.headers : [];',
    '    var rows = Array.isArray(table && table.rows) ? table.rows : [];',
    '    var escCsv = function(v) {',
    '      if (v === null || v === undefined) return "";',
    '      if (typeof v === "number" || typeof v === "boolean") return String(v);',
    '      var rawStr = String(v);',
    '      var s = rawStr.replace(/\\r?\\n+/g, " ").trim();',
    '      if (!s) return "";',
    '      var isPureNum = /^[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?$/i.test(s);',
    '      var hasFormulaPrefix = /^[=+\\-@]/.test(s) || /^[\\t\\r]/.test(rawStr);',
    '      var safeStr = !isPureNum && hasFormulaPrefix ? "\'" + s : s;',
    '      if (safeStr.indexOf(",") !== -1 || safeStr.indexOf("\\"") !== -1 || safeStr.indexOf("\'") !== -1 || safeStr !== s) {',
    '        return "\\"" + safeStr.replace(/\\"/g, "\\"\\"") + "\\"";',
    '      }',
    '      return safeStr;',
    '    };',
    '    var out = [headers.map(escCsv).join(",")];',
    '    for (var r = 0; r < rows.length; r++) {',
    '      var line = [];',
    '      for (var c = 0; c < headers.length; c++) {',
    '        line.push(escCsv(rows[r] && rows[r][c] !== undefined ? rows[r][c] : ""));',
    '      }',
    '      out.push(line.join(","));',
    '    }',
    '    return out.join("\\n");',
    '  }',
    '',
    '  function parseHashRoute(hashStr) {',
    '    var clean = String(hashStr || "").replace(/^#+/, "").trim();',
    '    var out = {};',
    '    if (!clean) return out;',
    '    var parts = clean.split("&");',
    '    for (var i = 0; i < parts.length; i++) {',
    '      var kv = parts[i].split("=");',
    '      if (kv.length >= 2) {',
    '        var k = decodeURIComponent(kv[0]).trim().toLowerCase();',
    '        var v = decodeURIComponent(kv.slice(1).join("=")).trim();',
    '        if (k === "topic" || k === "round" || k === "branch" || k === "scale" || k === "pruned" || k === "latex" || k === "heromod") {',
    '          out[k === "heromod" ? "heroMod" : k] = v;',
    '        }',
    '      }',
    '    }',
    '    return out;',
    '  }',
    '',
    '  function formatHashRoute(state) {',
    '    var p = [];',
    '    if (state && state.topic) p.push("topic=" + encodeURIComponent(state.topic));',
    '    if (state && state.round) p.push("round=" + encodeURIComponent(state.round));',
    '    if (state && state.branch) p.push("branch=" + encodeURIComponent(state.branch));',
    '    if (state && state.scale === "log") p.push("scale=log");',
    '    if (state && (state.pruned === "0" || state.showPruned === false)) p.push("pruned=0");',
    '    if (state && state.latex === "multirow") p.push("latex=multirow");',
    '    if (state && state.heroMod) p.push("heroMod=" + encodeURIComponent(state.heroMod));',
    '    return p.length ? "#" + p.join("&") : "";',
    '  }',
    '',
    '  function traceAncestorLineage(attempts, targetId) {',
    '    var list = Array.isArray(attempts) ? attempts : [];',
    '    var byId = {};',
    '    var byRoundWinner = {};',
    '    for (var i = 0; i < list.length; i++) {',
    '      var a = list[i];',
    '      if (!a) continue;',
    '      var aid = a.attemptId || (a.roundId + "-" + a.branchId);',
    '      byId[aid] = a;',
    '      if (a.roundId && a.branchId) {',
    '        byId[a.roundId + "-" + a.branchId] = a;',
    '        byId[a.roundId + "/" + a.branchId] = a;',
    '      }',
    '      if (a.roundId && (!byRoundWinner[a.roundId] || a.status === "WINNER")) {',
    '        byRoundWinner[a.roundId] = a;',
    '      }',
    '    }',
    '    function resolveRef(ref) {',
    '      var key = String(ref || "").trim();',
    '      if (!key || key === "R0") return null;',
    '      return byId[key] || byRoundWinner[key] || null;',
    '    }',
    '    var start = resolveRef(targetId);',
    '    if (!start) return { nodeIds: [], primaryEdges: [], donorEdges: [], reachesR0: false };',
    '    var visited = {};',
    '    var nodeIds = [];',
    '    var primaryEdges = [];',
    '    var donorEdges = [];',
    '    var reachesR0 = false;',
    '    var queue = [start];',
    '    while (queue.length > 0) {',
    '      var cur = queue.shift();',
    '      var cid = cur.attemptId || (cur.roundId + "-" + cur.branchId);',
    '      if (visited[cid]) continue;',
    '      visited[cid] = true;',
    '      nodeIds.push(cid);',
    '      var pRef = String(cur.parent || "R0").trim();',
    '      if (!pRef || pRef === "R0") {',
    '        reachesR0 = true;',
    '        primaryEdges.push({ from: "R0", to: cid });',
    '      } else {',
    '        var pNode = resolveRef(pRef);',
    '        if (pNode) {',
    '          var pid = pNode.attemptId || (pNode.roundId + "-" + pNode.branchId);',
    '          primaryEdges.push({ from: pid, to: cid });',
    '          if (!visited[pid]) queue.push(pNode);',
    '        } else {',
    '          reachesR0 = true;',
    '          primaryEdges.push({ from: "R0", to: cid });',
    '        }',
    '      }',
    '      var donorRefs = Array.isArray(cur.donors) ? cur.donors.slice() : [];',
    '      if (cur.dataParent && cur.dataParent !== "R0" && cur.dataParent !== cur.parent) {',
    '        donorRefs.push(cur.dataParent);',
    '      }',
    '      for (var d = 0; d < donorRefs.length; d++) {',
    '        var dNode = resolveRef(donorRefs[d]);',
    '        if (dNode) {',
    '          var did = dNode.attemptId || (dNode.roundId + "-" + dNode.branchId);',
    '          donorEdges.push({ from: did, to: cid });',
    '          if (!visited[did]) queue.push(dNode);',
    '        }',
    '      }',
    '    }',
    '    return { nodeIds: nodeIds, primaryEdges: primaryEdges, donorEdges: donorEdges, reachesR0: reachesR0 };',
    '  }',
    '',
    '  function escapeXmlText(raw) {',
    '    return String(raw === null || raw === undefined ? "" : raw)',
    '      .replace(/&/g, "&amp;")',
    '      .replace(/</g, "&lt;")',
    '      .replace(/>/g, "&gt;")',
    '      .replace(/"/g, "&quot;");',
    '  }',
    '',
    '  function fmtNum(n, digits) {',
    '    if (typeof n !== "number" || !isFinite(n)) return "—";',
    '    if (digits !== undefined) return n.toFixed(digits);',
    '    if (Math.abs(n) >= 100 && Math.floor(n) === n) return String(n);',
    '    return Number(n.toFixed(4)).toString();',
    '  }',
    '',
    '  function buildCleanNatureEvolutionSvg(topic) {',
    '    var W = 518.7, H = 192.8;',
    '    var padL = 48, padR = 24, padT = 14, padB = 30;',
    '    var plotW = W - padL - padR, plotH = H - padT - padB;',
    '    var attempts = Array.isArray(topic && topic.attempts) ? topic.attempts : [];',
    '    var roundIds = Array.isArray(topic && topic.roundIds) ? topic.roundIds : [];',
    '    var xSlots = ["R0"].concat(roundIds);',
    '    var vals = [];',
    '    if (topic && topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number" && isFinite(topic.m0Baseline.primaryMetric)) vals.push(topic.m0Baseline.primaryMetric);',
    '    if (topic && topic.bestOpenSota && typeof topic.bestOpenSota.primaryMetric === "number" && isFinite(topic.bestOpenSota.primaryMetric)) vals.push(topic.bestOpenSota.primaryMetric);',
    '    for (var i = 0; i < attempts.length; i++) {',
    '      var av = attempts[i].primaryMetric;',
    '      if (typeof av === "number" && isFinite(av)) {',
    '        var sd = typeof attempts[i].std === "number" && isFinite(attempts[i].std) ? attempts[i].std : 0;',
    '        vals.push(av - sd, av + sd);',
    '      }',
    '    }',
    '    if (vals.length === 0) vals = [0, 1];',
    '    var minV = Math.min.apply(null, vals), maxV = Math.max.apply(null, vals);',
    '    var span = maxV - minV;',
    '    if (span <= 0) span = Math.abs(maxV) * 0.1 || 1;',
    '    var yMin = minV - span * 0.14, yMax = maxV + span * 0.16;',
    '    var xAt = function(idx) { return xSlots.length <= 1 ? padL + plotW / 2 : padL + (idx / (xSlots.length - 1)) * plotW; };',
    '    var yAt = function(v) { return padT + (1 - (v - yMin) / (yMax - yMin)) * plotH; };',
    '    var out = [];',
    '    out.push("<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"183mm\\" height=\\"68mm\\" viewBox=\\"0 0 " + W + " " + H + "\\">");',
    '    out.push("  <rect width=\\"" + W + "\\" height=\\"" + H + "\\" fill=\\"#FFFFFF\\"/>");',
    '    for (var g = 0; g <= 4; g++) {',
    '      var gv = yMin + (g / 4) * (yMax - yMin);',
    '      var gy = yAt(gv).toFixed(2);',
    '      if (g > 0) out.push("  <line x1=\\"" + padL + "\\" y1=\\"" + gy + "\\" x2=\\"" + (W - padR) + "\\" y2=\\"" + gy + "\\" stroke=\\"#EAE8E1\\" stroke-width=\\"0.45\\"/>");',
    '      out.push("  <line x1=\\"" + (padL - 3.2).toFixed(1) + "\\" y1=\\"" + gy + "\\" x2=\\"" + padL + "\\" y2=\\"" + gy + "\\" stroke=\\"#222222\\" stroke-width=\\"0.55\\"/>");',
    '      out.push("  <text x=\\"" + (padL - 5) + "\\" y=\\"" + (Number(gy) + 2.6).toFixed(2) + "\\" text-anchor=\\"end\\" fill=\\"#222222\\" font-family=\\"Helvetica, Arial, sans-serif\\" font-size=\\"7.5\\">" + escapeXmlText(fmtNum(gv, 3)) + "</text>");',
    '    }',
    '    out.push("  <line x1=\\"" + padL + "\\" y1=\\"" + padT + "\\" x2=\\"" + padL + "\\" y2=\\"" + (H - padB) + "\\" stroke=\\"#222222\\" stroke-width=\\"0.6\\"/>");',
    '    out.push("  <line x1=\\"" + padL + "\\" y1=\\"" + (H - padB) + "\\" x2=\\"" + (W - padR) + "\\" y2=\\"" + (H - padB) + "\\" stroke=\\"#222222\\" stroke-width=\\"0.6\\"/>");',
    '    for (var si = 0; si < xSlots.length; si++) {',
    '      var sx = xAt(si).toFixed(2);',
    '      out.push("  <line x1=\\"" + sx + "\\" y1=\\"" + (H - padB) + "\\" x2=\\"" + sx + "\\" y2=\\"" + (H - padB + 3.2).toFixed(1) + "\\" stroke=\\"#222222\\" stroke-width=\\"0.55\\"/>");',
    '      out.push("  <text x=\\"" + sx + "\\" y=\\"" + (H - padB + 11.5) + "\\" text-anchor=\\"middle\\" fill=\\"#222222\\" font-family=\\"Helvetica, Arial, sans-serif\\" font-size=\\"7.5\\">" + escapeXmlText(xSlots[si]) + "</text>");',
    '    }',
    '    var yAxisTitle = escapeXmlText((topic && topic.primaryMetricKey) || "Primary metric");',
    '    out.push("  <text x=\\"12\\" y=\\"" + (padT + plotH / 2).toFixed(1) + "\\" text-anchor=\\"middle\\" fill=\\"#222222\\" font-family=\\"Helvetica, Arial, sans-serif\\" font-size=\\"8\\" transform=\\"rotate(-90 12 " + (padT + plotH / 2).toFixed(1) + ")\\">" + yAxisTitle + "</text>");',
    '    out.push("  <text x=\\"" + (padL + plotW / 2).toFixed(1) + "\\" y=\\"" + (H - 5) + "\\" text-anchor=\\"middle\\" fill=\\"#222222\\" font-family=\\"Helvetica, Arial, sans-serif\\" font-size=\\"8\\">Evolution round</text>");',
    '    var hasM0Exp = Boolean(topic && topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number");',
    '    var hasSoExp = Boolean(topic && topic.bestOpenSota && typeof topic.bestOpenSota.primaryMetric === "number");',
    '    var m0yNum = hasM0Exp ? yAt(topic.m0Baseline.primaryMetric) : null;',
    '    var soyNum = hasSoExp ? yAt(topic.bestOpenSota.primaryMetric) : null;',
    '    var closeExpRef = hasM0Exp && hasSoExp && Math.abs(soyNum - m0yNum) < 10;',
    '    if (hasM0Exp) {',
    '      var m0y = m0yNum.toFixed(2), m0LblY = (closeExpRef ? (m0yNum >= soyNum ? m0yNum + 8.5 : m0yNum - 3) : m0yNum - 2.5).toFixed(2);',
    '      out.push("  <line x1=\\"" + padL + "\\" y1=\\"" + m0y + "\\" x2=\\"" + (W - padR) + "\\" y2=\\"" + m0y + "\\" stroke=\\"#666666\\" stroke-width=\\"0.6\\" stroke-dasharray=\\"3 2 1 2\\"/>");',
    '      out.push("  <text x=\\"" + (W - padR - 2) + "\\" y=\\"" + m0LblY + "\\" text-anchor=\\"end\\" fill=\\"#666666\\" font-family=\\"Helvetica, Arial, sans-serif\\" font-size=\\"7\\">R0 (" + escapeXmlText(fmtNum(topic.m0Baseline.primaryMetric)) + ")</text>");',
    '    }',
    '    if (hasSoExp) {',
    '      var soy = soyNum.toFixed(2), soLblY = (closeExpRef ? (soyNum <= m0yNum ? soyNum - 3.2 : soyNum + 8.5) : soyNum - 2.8).toFixed(2);',
    '      out.push("  <line x1=\\"" + padL + "\\" y1=\\"" + soy + "\\" x2=\\"" + (W - padR) + "\\" y2=\\"" + soy + "\\" stroke=\\"#D55E00\\" stroke-width=\\"0.85\\" stroke-dasharray=\\"4 2\\"/>");',
    '      out.push("  <text x=\\"" + (W - padR - 2) + "\\" y=\\"" + soLblY + "\\" text-anchor=\\"end\\" fill=\\"#D55E00\\" font-family=\\"Helvetica, Arial, sans-serif\\" font-size=\\"7.2\\" font-weight=\\"bold\\">Open SOTA (" + escapeXmlText(fmtNum(topic.bestOpenSota.primaryMetric)) + ")</text>");',
    '    }',
    '    var byRound = {}, roundGroup = {};',
    '    for (var k = 0; k < attempts.length; k++) {',
    '      var at = attempts[k];',
    '      if (!byRound[at.roundId]) byRound[at.roundId] = [];',
    '      byRound[at.roundId].push(at);',
    '      if (!roundGroup[at.roundId]) roundGroup[at.roundId] = at.groupId || "g1";',
    '    }',
    '    var prevG = null;',
    '    for (var rg = 0; rg < roundIds.length; rg++) {',
    '      var gCur = roundGroup[roundIds[rg]];',
    '      if (prevG && gCur && gCur !== prevG) {',
    '        var dx = ((xAt(rg) + xAt(rg + 1)) / 2).toFixed(2);',
    '        out.push("  <line x1=\\"" + dx + "\\" y1=\\"" + padT + "\\" x2=\\"" + dx + "\\" y2=\\"" + (H - padB) + "\\" stroke=\\"#666666\\" stroke-width=\\"0.6\\" stroke-dasharray=\\"2 2\\"/>");',
    '      }',
    '      if (gCur) prevG = gCur;',
    '    }',
    '    var segs = [], curSeg = [], curG = "g1";',
    '    if (topic && topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number") {',
    '      curSeg.push({ x: xAt(0), v: topic.m0Baseline.primaryMetric, sd: 0 });',
    '    }',
    '    for (var ri = 0; ri < roundIds.length; ri++) {',
    '      var rList = byRound[roundIds[ri]] || [];',
    '      var win = null;',
    '      for (var wi = 0; wi < rList.length; wi++) {',
    '        if (rList[wi].status === "WINNER" && typeof rList[wi].primaryMetric === "number") { win = rList[wi]; break; }',
    '      }',
    '      if (!win) continue;',
    '      var wg = win.groupId || "g1";',
    '      if (wg !== curG) {',
    '        if (curSeg.length >= 2) segs.push(curSeg);',
    '        curSeg = [];',
    '        curG = wg;',
    '      }',
    '      curSeg.push({ x: xAt(ri + 1), v: win.primaryMetric, sd: typeof win.std === "number" ? win.std : 0 });',
    '    }',
    '    if (curSeg.length >= 2) segs.push(curSeg);',
    '    for (var ps = 0; ps < segs.length; ps++) {',
    '      var sg = segs[ps];',
    '      var hasSd = sg.some(function(p) { return p.sd > 0; });',
    '      if (hasSd) {',
    '        var upper = sg.map(function(p) { return p.x.toFixed(2) + "," + yAt(p.v + p.sd).toFixed(2); });',
    '        var lower = sg.slice().reverse().map(function(p) { return p.x.toFixed(2) + "," + yAt(p.v - p.sd).toFixed(2); });',
    '        out.push("  <path d=\\"M" + upper.concat(lower).join(" L") + " Z\\" fill=\\"rgba(0,114,178,0.18)\\" stroke=\\"none\\"/>");',
    '      }',
    '      var pts = sg.map(function(p) { return p.x.toFixed(2) + "," + yAt(p.v).toFixed(2); }).join(" ");',
    '      out.push("  <polyline points=\\"" + pts + "\\" fill=\\"none\\" stroke=\\"#0072B2\\" stroke-width=\\"1.35\\"/>");',
    '    }',
    '    for (var rj = 0; rj < roundIds.length; rj++) {',
    '      var sAtts = byRound[roundIds[rj]] || [];',
    '      var bx = xAt(rj + 1);',
    '      for (var bi = 0; bi < sAtts.length; bi++) {',
    '        var it = sAtts[bi];',
    '        if (typeof it.primaryMetric !== "number" || !isFinite(it.primaryMetric)) continue;',
    '        var jit = it.status === "WINNER" ? 0 : (bi - (sAtts.length - 1) / 2) * 5.5;',
    '        var cx = (bx + jit).toFixed(2), cy = yAt(it.primaryMetric).toFixed(2);',
    '        if (typeof it.std === "number" && it.std > 0) {',
    '          var yt = yAt(it.primaryMetric + it.std).toFixed(2), yb = yAt(it.primaryMetric - it.std).toFixed(2);',
    '          out.push("  <line x1=\\"" + cx + "\\" y1=\\"" + yt + "\\" x2=\\"" + cx + "\\" y2=\\"" + yb + "\\" stroke=\\"#555555\\" stroke-width=\\"0.55\\"/>");',
    '        }',
    '        if (it.status === "WINNER") {',
    '          if (it.beatSota) out.push("  <circle cx=\\"" + cx + "\\" cy=\\"" + cy + "\\" r=\\"4.3\\" fill=\\"none\\" stroke=\\"#0072B2\\" stroke-width=\\"0.7\\"/>");',
    '          out.push("  <circle cx=\\"" + cx + "\\" cy=\\"" + cy + "\\" r=\\"2.7\\" fill=\\"#0072B2\\" stroke=\\"#FFFFFF\\" stroke-width=\\"0.5\\"/>");',
    '        } else if (it.status === "COMPLEMENTARY") {',
    '          var nx = Number(cx), ny = Number(cy);',
    '          out.push("  <polygon points=\\"" + nx + "," + (ny - 2.8).toFixed(2) + " " + (nx + 2.8).toFixed(2) + "," + ny + " " + nx + "," + (ny + 2.8).toFixed(2) + " " + (nx - 2.8).toFixed(2) + "," + ny + "\\" fill=\\"#FFFFFF\\" stroke=\\"#009E73\\" stroke-width=\\"0.9\\"/>");',
    '        } else {',
    '          out.push("  <circle cx=\\"" + cx + "\\" cy=\\"" + cy + "\\" r=\\"2.1\\" fill=\\"#FFFFFF\\" stroke=\\"#8C8C94\\" stroke-width=\\"0.75\\"/>");',
    '        }',
    '      }',
    '    }',
    '    out.push("</svg>");',
    '    return out.join("\\n");',
    '  }',
    '',
    '  globalThis.EurekaPortalEngine = {',
    '    parseLeadingNumeric: parseLeadingNumeric,',
    '    splitMeanAndStdCell: splitMeanAndStdCell,',
    '    computeTableColumnRanks: computeTableColumnRanks,',
    '    escapeLatexCell: escapeLatexCell,',
    '    convertTableToLatexTabular: convertTableToLatexTabular,',
    '    convertTableToMarkdown: convertTableToMarkdown,',
    '    convertTableToCsv: convertTableToCsv,',
    '    parseHashRoute: parseHashRoute,',
    '    formatHashRoute: formatHashRoute,',
    '    traceAncestorLineage: traceAncestorLineage,',
    '    buildCleanNatureEvolutionSvg: buildCleanNatureEvolutionSvg',
    '  };',
    '',
    '  if (typeof document === "undefined" || !document || typeof document.getElementById !== "function") {',
    '    return;',
    '  }',
    '',
    '  var dataNode = document.getElementById("eureka-portal-data");',
    '  if (!dataNode) return;',
    '  var DATASET = null;',
    '  try { DATASET = JSON.parse(dataNode.textContent || "{}"); } catch (e) { return; }',
    '  if (!DATASET || !Array.isArray(DATASET.topics) || DATASET.topics.length === 0) return;',
    '',
    '  var UI = {',
    '    lang: "zh",',
    '    theme: "light",',
    '    showOverviewMatrix: false,',
    '    topicId: DATASET.defaultTopicId || DATASET.topics[0].topicId,',
    '    roundFilter: "ALL",',
    '    statusFilter: "ALL",',
    '    searchQuery: "",',
    '    selectedRound: "",',
    '    selectedBranch: "",',
    '    hoveredAttemptId: "",',
    '    evoScale: "linear",',
    '    showPruned: true,',
    '    latexMode: "single",',
    '    compareIds: [],',
    '    tableSort: {}',
    '  };',
    '',
    '  var LB_STATE = { open: false, list: [], index: 0, bw: false };',
    '',
    '  function persistUiPrefs() {',
    '    try {',
    '      if (window.localStorage) {',
    '        window.localStorage.setItem("eureka_portal_theme", UI.theme);',
    '        window.localStorage.setItem("eureka_portal_prefs_v3", JSON.stringify({',
    '          theme: UI.theme,',
    '          lang: UI.lang,',
    '          latexMode: UI.latexMode,',
    '          showPruned: UI.showPruned',
    '        }));',
    '      }',
    '    } catch (e) {}',
    '  }',
    '',
    '  try {',
    '    var savedTheme = window.localStorage && window.localStorage.getItem("eureka_portal_theme");',
    '    if (savedTheme === "dark" || savedTheme === "light") UI.theme = savedTheme;',
    '    var rawPrefs = window.localStorage && window.localStorage.getItem("eureka_portal_prefs_v3");',
    '    if (rawPrefs) {',
    '      var pp = JSON.parse(rawPrefs);',
    '      if (pp && (pp.theme === "dark" || pp.theme === "light") && !savedTheme) UI.theme = pp.theme;',
    '      if (pp && (pp.lang === "zh" || pp.lang === "en")) UI.lang = pp.lang;',
    '      if (pp && (pp.latexMode === "single" || pp.latexMode === "multirow")) UI.latexMode = pp.latexMode;',
    '      if (pp && typeof pp.showPruned === "boolean") UI.showPruned = pp.showPruned;',
    '    }',
    '  } catch (e) {}',
    '',
    '  function tr(zh, en) { return UI.lang === "en" ? en : zh; }',
    '  function trObj(labelObj, fallback) {',
    '    if (!labelObj) return fallback || "—";',
    '    return (UI.lang === "en" ? labelObj.en : labelObj.zh) || labelObj.zh || labelObj.code || fallback || "—";',
    '  }',
    '',
    '  function el(tag, attrs, children) {',
    '    var node = document.createElement(tag);',
    '    if (attrs) {',
    '      var keys = Object.keys(attrs);',
    '      for (var i = 0; i < keys.length; i++) {',
    '        var k = keys[i];',
    '        var v = attrs[k];',
    '        if (v === null || v === undefined || v === false) continue;',
    '        if (k === "className") node.className = String(v);',
    '        else if (k === "text") node.textContent = String(v);',
    '        else if (k === "onclick" && typeof v === "function") node.addEventListener("click", v);',
    '        else if (k === "oninput" && typeof v === "function") node.addEventListener("input", v);',
    '        else if (k === "onchange" && typeof v === "function") node.addEventListener("change", v);',
    '        else if (k === "checked") node.checked = Boolean(v);',
    '        else if (k === "open") { if (v) node.setAttribute("open", ""); }',
    '        else if (k === "src") {',
    '          var sv = String(v);',
    '          if (/^data:image\\/(?:svg\\+xml|png|jpeg|webp);base64,/i.test(sv)) node.setAttribute("src", sv);',
    '        }',
    '        else if (k === "href") {',
    '          var hv = String(v);',
    '          if (/^(?:https?:\\/\\/|blob:|data:(?:image\\/(?:svg\\+xml|png|jpeg|webp)|application\\/(?:pdf|xml));base64,)/i.test(hv)) {',
    '            node.setAttribute("href", hv);',
    '          }',
    '        }',
    '        else if (!/^on/i.test(k)) node.setAttribute(k, String(v));',
    '      }',
    '    }',
    '    if (Array.isArray(children)) {',
    '      for (var c = 0; c < children.length; c++) {',
    '        var ch = children[c];',
    '        if (ch === null || ch === undefined || ch === false) continue;',
    '        if (typeof ch === "string" || typeof ch === "number") node.appendChild(document.createTextNode(String(ch)));',
    '        else node.appendChild(ch);',
    '      }',
    '    } else if (typeof children === "string" || typeof children === "number") {',
    '      node.textContent = String(children);',
    '    }',
    '    return node;',
    '  }',
    '',
    '  function svgEl(tag, attrs, children) {',
    '    var node = document.createElementNS(SVG_NS, tag);',
    '    if (attrs) {',
    '      var keys = Object.keys(attrs);',
    '      for (var i = 0; i < keys.length; i++) {',
    '        var k = keys[i];',
    '        var v = attrs[k];',
    '        if (v !== null && v !== undefined && !/^on/i.test(k)) node.setAttribute(k, String(v));',
    '      }',
    '    }',
    '    if (Array.isArray(children)) {',
    '      for (var c = 0; c < children.length; c++) {',
    '        if (children[c]) node.appendChild(children[c]);',
    '      }',
    '    } else if (typeof children === "string") {',
    '      node.textContent = children;',
    '    }',
    '    return node;',
    '  }',
    '',
    '  function svgIcon(kind, size) {',
    '    var sz = size || 12;',
    '    if (kind === "emblem") return svgEl("svg", { viewBox: "0 0 22 22", width: 22, height: 22, fill: "none", stroke: "currentColor", "stroke-width": "1.35", "aria-hidden": "true" }, [svgEl("circle", { cx: 11, cy: 11, r: 8.5, "stroke-opacity": "0.45" }), svgEl("line", { x1: 3.5, y1: 15.5, x2: 18.5, y2: 15.5, "stroke-width": "1.1" }), svgEl("polyline", { points: "5.5,14 9.5,10.5 13,11.8 16.8,6.2", "stroke-width": "1.5" }), svgEl("circle", { cx: 16.8, cy: 6.2, r: 1.7, fill: "currentColor", stroke: "none" })]);',
    '    if (kind === "diamond") return svgEl("svg", { viewBox: "0 0 12 12", width: sz, height: sz, fill: "currentColor", "aria-hidden": "true" }, [svgEl("polygon", { points: "6,1.2 10.8,6 6,10.8 1.2,6" })]);',
    '    if (kind === "check") return svgEl("svg", { viewBox: "0 0 14 14", width: sz, height: sz, fill: "none", stroke: "currentColor", "stroke-width": "1.8", "aria-hidden": "true" }, [svgEl("polyline", { points: "2.5,7.4 5.6,10.5 11.5,3.8" })]);',
    '    if (kind === "cross") return svgEl("svg", { viewBox: "0 0 14 14", width: sz, height: sz, fill: "none", stroke: "currentColor", "stroke-width": "1.7", "aria-hidden": "true" }, [svgEl("line", { x1: 3.5, y1: 3.5, x2: 10.5, y2: 10.5 }), svgEl("line", { x1: 10.5, y1: 3.5, x2: 3.5, y2: 10.5 })]);',
    '    if (kind === "alert") return svgEl("svg", { viewBox: "0 0 14 14", width: sz, height: sz, fill: "none", stroke: "currentColor", "stroke-width": "1.5", "aria-hidden": "true" }, [svgEl("polygon", { points: "7,2 12.5,11.8 1.5,11.8" }), svgEl("line", { x1: 7, y1: 5.5, x2: 7, y2: 8.6 }), svgEl("circle", { cx: 7, cy: 10.3, r: 0.6, fill: "currentColor", stroke: "none" })]);',
    '    return svgEl("svg", { viewBox: "0 0 12 12", width: sz, height: sz, fill: "none", stroke: "currentColor", "stroke-width": "1.5", "aria-hidden": "true" }, [svgEl("circle", { cx: 6, cy: 6, r: 3.4 })]);',
    '  }',
    '',
    '  var toastTimer = null;',
    '  function showToast(msg) {',
    '    var t = document.getElementById("portal-toast");',
    '    if (!t) return;',
    '    t.textContent = msg; t.style.display = "block";',
    '    if (toastTimer) clearTimeout(toastTimer);',
    '    toastTimer = setTimeout(function() { t.style.display = "none"; }, 2200);',
    '  }',
    '  function copyTextToClipboard(text, label) {',
    '    var done = function() { showToast(tr("已复制：", "Copied: ") + label); };',
    '    if (typeof navigator !== "undefined" && navigator && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {',
    '      navigator.clipboard.writeText(text).then(done, function() { fallbackCopy(text, done); });',
    '    } else { fallbackCopy(text, done); }',
    '  }',
    '  function fallbackCopy(text, cb) {',
    '    var ta = el("textarea", { style: "position:fixed;left:-9999px;top:0;" });',
    '    ta.value = text; document.body.appendChild(ta);',
    '    if (typeof ta.select === "function") ta.select();',
    '    try { document.execCommand("copy"); if (cb) cb(); } catch (e) {}',
    '    document.body.removeChild(ta);',
    '  }',
    '  function triggerTextBlobDownload(content, mimeType, fileName) {',
    '    if (typeof Blob === "function" && typeof URL !== "undefined" && URL && typeof URL.createObjectURL === "function") {',
    '      var blob = new Blob([content], { type: mimeType }), url = URL.createObjectURL(blob);',
    '      var a = el("a", { href: url, download: fileName, style: "display:none;" });',
    '      document.body.appendChild(a); if (typeof a.click === "function") a.click(); document.body.removeChild(a);',
    '      setTimeout(function() { try { URL.revokeObjectURL(url); } catch (e) {} }, 250);',
    '      showToast(tr("已导出：", "Exported: ") + fileName);',
    '    } else { copyTextToClipboard(content, fileName); }',
    '  }',
    '  function getCurrentTopic() {',
    '    for (var i = 0; i < DATASET.topics.length; i++) if (DATASET.topics[i].topicId === UI.topicId) return DATASET.topics[i];',
    '    return DATASET.topics[0];',
    '  }',
    '  function syncHashFromState(replaceOnly) {',
    '    var nextHash = formatHashRoute({ topic: UI.topicId, round: UI.selectedRound, branch: UI.selectedBranch, scale: UI.evoScale, showPruned: UI.showPruned, latex: UI.latexMode, heroMod: UI.heroMod });',
    '    if (window.location.hash === nextHash) return;',
    '    if (replaceOnly && window.history && typeof window.history.replaceState === "function") window.history.replaceState(null, "", nextHash || window.location.pathname);',
    '    else window.location.hash = nextHash;',
    '  }',
    '  function applyHashToState() {',
    '    var parsed = parseHashRoute(window.location.hash);',
    '    if (parsed.topic) {',
    '      for (var i = 0; i < DATASET.topics.length; i++) {',
    '        if (DATASET.topics[i].topicId.toLowerCase() === parsed.topic.toLowerCase()) {',
    '          if (UI.topicId !== DATASET.topics[i].topicId) { UI.topicId = DATASET.topics[i].topicId; UI.roundFilter = "ALL"; UI.compareIds = []; }',
    '          break;',
    '        }',
    '      }',
    '    }',
    '    UI.selectedRound = parsed.round || ""; UI.selectedBranch = parsed.branch || "";',
    '    if (parsed.scale === "log" || parsed.scale === "linear") UI.evoScale = parsed.scale;',
    '    if (parsed.pruned === "0") UI.showPruned = false; else if (parsed.pruned === "1") UI.showPruned = true;',
    '    if (parsed.latex === "multirow" || parsed.latex === "single") UI.latexMode = parsed.latex;',
    '    UI.heroMod = parsed.heroMod || "";',
    '    if (typeof HERO_UI !== "undefined" && HERO_UI) HERO_UI.pinnedModuleId = UI.heroMod;',
    '  }',
    '  function statusBadgeClass(status) {',
    '    var s = String(status || "").toUpperCase();',
    '    if (s === "SUCCEEDED" || s === "WINNER" || s === "VERIFIED" || s === "PASS") return "badge badge-pos";',
    '    if (s === "AWAITING_DECISION" || s === "PENDING" || s === "WARNING" || s.indexOf("REVISE") === 0) return "badge badge-warn";',
    '    if (s.indexOf("PIVOTED") === 0 || s === "DEAD_END" || s === "FAILED" || s === "REJECTED" || s === "PRUNED") return "badge badge-neg";',
    '    return "badge";',
    '  }',
    '  function renderHeaderAndTopicBar(root, topic) {',
    '    var overallMap = { SUCCEEDED: { zh: "已突破开源 SOTA", en: "SOTA Verified" }, AWAITING_DECISION: { zh: "等待决策拍板", en: "Decision Required" }, ACTIVE: { zh: "实验演进中", en: "Active Iteration" }, CONCLUDED_NEGATIVE: { zh: "诚实负结果封存", en: "Concluded (Negative)" }, INITIALIZED: { zh: "已初始化", en: "Initialized" } };',
    '    var ov = overallMap[DATASET.project.overallStatus] || overallMap.ACTIVE;',
    '    var brandChildren = [el("span", { className: "brand-emblem", "aria-hidden": "true" }, [svgIcon("emblem", 22)]), el("h1", { className: "brand-title", text: DATASET.project.title }), el("span", { className: statusBadgeClass(DATASET.project.overallStatus), text: tr(ov.zh, ov.en) })];',
    '    if (DATASET.hardwareSummary && DATASET.hardwareSummary.gpuModelSummary) brandChildren.push(el("span", { className: "badge num", text: DATASET.hardwareSummary.gpuModelSummary }));',
    '    var tools = [];',
    '    if (!DATASET.isolatedSingleTopic && DATASET.topics.length > 1) tools.push(el("button", { type: "button", className: "btn" + (UI.showOverviewMatrix ? " btn-active" : ""), text: tr("课题总表 (" + DATASET.topics.length + ")", "Portfolio (" + DATASET.topics.length + ")"), onclick: function() { UI.showOverviewMatrix = !UI.showOverviewMatrix; renderAll(); } }));',
    '    tools.push(el("button", { type: "button", className: "btn", "data-action": "toggle-theme", text: UI.theme === "dark" ? tr("浅色纸面", "Paper Light") : tr("深色观测", "Observatory Dark"), onclick: function() { UI.theme = UI.theme === "dark" ? "light" : "dark"; persistUiPrefs(); renderAll(); } }));',
    '    tools.push(el("button", { type: "button", className: "btn", "data-action": "toggle-lang", text: UI.lang === "zh" ? "中 / EN" : "EN / 中文", onclick: function() { UI.lang = UI.lang === "zh" ? "en" : "zh"; persistUiPrefs(); renderAll(); } }));',
    '    tools.push(el("button", { type: "button", className: "btn", text: tr("复制视图链接", "Copy Link"), onclick: function() { syncHashFromState(false); copyTextToClipboard(window.location.href, tr("当前视图深链接", "View Deep Link")); } }));',
    '    root.appendChild(el("header", { className: "topbar" }, [el("div", { className: "topbar-inner" }, [el("div", { className: "brand" }, brandChildren), el("div", { className: "toolbar" }, tools)])]));',
    '    if (DATASET.isolatedSingleTopic && DATASET.topics.length === 1) {',
    '      root.appendChild(el("nav", { className: "topic-bar" }, [el("div", { className: "topic-bar-inner", style: "align-items:center;" }, [el("span", { className: "badge", text: tr("独立课题视图 · " + topic.topicId, "Isolated Topic · " + topic.topicId) }), el("span", { style: "font-size:12.5px;color:var(--ink-secondary);", text: topic.title })])]));',
    '    } else {',
    '      var tabs = DATASET.topics.map(function(t) {',
    '        var isAct = t.topicId === topic.topicId;',
    '        var statusSuffix = t.status === "SUCCEEDED" ? " · SOTA" : (t.status.indexOf("PIVOTED") === 0 ? " · " + tr("止损", "Stopped") : " · R" + t.completedRounds);',
    '        return el("button", { type: "button", className: "topic-tab" + (isAct ? " active" : ""), onclick: function() { UI.topicId = t.topicId; UI.roundFilter = "ALL"; UI.selectedRound = ""; UI.selectedBranch = ""; UI.hoveredAttemptId = ""; UI.compareIds = []; syncHashFromState(false); renderAll(); } }, [t.status === "SUCCEEDED" ? svgIcon("diamond", 10) : null, el("span", { className: "num", text: t.topicId + statusSuffix }), el("span", { text: t.title.slice(0, 22) + (t.title.length > 22 ? "…" : "") })]);',
    '      });',
    '      root.appendChild(el("nav", { className: "topic-bar" }, [el("div", { className: "topic-bar-inner" }, tabs)]));',
    '    }',
    '  }',
    '  function renderPortfolioOverviewMatrix(shell) {',
    '    if (!UI.showOverviewMatrix || DATASET.isolatedSingleTopic) return;',
    '    var ov = DATASET.portfolioOverview;',
    '    if (!ov || !Array.isArray(ov.topics)) return;',
    '    var rows = ov.topics.map(function(t) {',
    '      var deltaStr = typeof t.deltaVsSotaPct === "number" ? (t.deltaVsSotaPct >= 0 ? "+" : "") + t.deltaVsSotaPct.toFixed(2) + "%" : "—";',
    '      return el("tr", {}, [el("td", {}, [el("button", { type: "button", className: "btn num", onclick: function() { UI.topicId = t.topicId; UI.showOverviewMatrix = false; syncHashFromState(false); renderAll(); } }, [t.status === "SUCCEEDED" ? svgIcon("diamond", 9) : null, t.topicId])]), el("td", { text: t.title }), el("td", {}, [el("span", { className: statusBadgeClass(t.status), text: trObj(t.statusLabel, t.status) })]), el("td", { className: "num-col", text: t.completedRounds + " / " + t.roundsPerTopic }), el("td", { text: t.primaryMetricKey + (t.higherIsBetter ? " \\u2191" : " \\u2193") }), el("td", { className: "num-col", text: fmtNum(t.sotaMetric) }), el("td", { className: "num-col", text: t.championMetric !== null ? fmtNum(t.championMetric) + (t.championStd !== null ? " \\u00b1 " + fmtNum(t.championStd) : "") : "—" }), el("td", { className: "num-col " + (t.isFavorableVsSota === true ? "delta-good" : (t.isFavorableVsSota === false ? "delta-bad" : "")), text: deltaStr }), el("td", { text: t.coreFinding.slice(0, 72) + (t.coreFinding.length > 72 ? "…" : "") })]);',
    '    });',
    '    shell.appendChild(el("section", { className: "layer-section" }, [el("div", { className: "layer-header" }, [el("div", {}, [el("div", { className: "layer-tag", text: "PORTFOLIO OVERVIEW" }), el("h2", { className: "layer-title", text: tr("多候选课题全局对比总表", "Multi-Topic Research Portfolio Matrix") })])]), el("div", { className: "table-wrap" }, [el("table", { className: "acad-table" }, [el("thead", {}, [el("tr", {}, [el("th", { text: tr("课题", "Topic") }), el("th", { text: tr("研究命题", "Title") }), el("th", { text: tr("当前状态", "Status") }), el("th", { className: "num-col", text: tr("轮次", "Rounds") }), el("th", { text: tr("主指标", "Metric") }), el("th", { className: "num-col", text: tr("开源 SOTA", "Open SOTA") }), el("th", { className: "num-col", text: tr("课题最优", "Champion") }), el("th", { className: "num-col", text: tr("相对提升", "Gain %") }), el("th", { text: tr("阶段结论摘要", "Core Takeaway") })])]), el("tbody", {}, rows)])])]));',
    '  }',
    '',
    '  function renderLayer1Advisor(shell, topic) {',
    '    if (DATASET.pendingDecision) {',
    '      var pd = DATASET.pendingDecision;',
    '      var calloutKids = [',
    '        el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:6px;" }, [',
    '          el("span", { className: "badge badge-warn", text: pd.decisionId + " · " + trObj(pd.kindLabel, pd.kind) }),',
    '          el("strong", { text: pd.title })',
    '        ]),',
    '        el("p", { style: "margin:0;font-size:13px;color:var(--ink-secondary);", text: tr("当前实验处于计划外路线决策门禁挂起状态，请查阅决策简报并回复 A / B / C 拍板解锁。", "Experiment paused awaiting advisor/lead decision approval on DECISION_BRIEF.md.") })',
    '      ];',
    '      if (pd.briefExcerpt) {',
    '        calloutKids.push(el("details", { className: "doc-drawer" }, [',
    '          el("summary", { text: tr("展开查看一页决策请示卡 (DECISION_BRIEF.md)", "Expand DECISION_BRIEF.md") }),',
    '          el("pre", { className: "pre-clean", text: pd.briefExcerpt })',
    '        ]));',
    '      }',
    '      shell.appendChild(el("div", { className: "callout-decision" }, calloutKids));',
    '    }',
    '',
    '    var dirHint = topic.higherIsBetter ? tr("\\u2191 越高越好", "\\u2191 Higher is better") : tr("\\u2193 越低越好", "\\u2193 Lower is better");',
    '    var m0 = topic.m0Baseline;',
    '    var sota = topic.bestOpenSota;',
    '    var champ = topic.champion;',
    '',
    '    var deltaBadge = null;',
    '    if (typeof topic.deltaVsSotaPct === "number") {',
    '      var sign = topic.deltaVsSotaPct >= 0 ? "+" : "";',
    '      deltaBadge = el("span", {',
    '        className: (topic.isFavorableVsSota ? "badge badge-pos" : "badge badge-neg") + " num",',
    '        text: "vs SOTA " + sign + topic.deltaVsSotaPct.toFixed(2) + "%"',
    '      });',
    '    }',
    '',
    '    var worstValStr = champ && champ.worstSlice ? fmtNum(champ.worstSlice.value) : (sota && m0 && m0.worstSlice ? fmtNum(m0.worstSlice.value) : "—");',
    '    var worstLabelStr = champ && champ.worstSlice ? tr(champ.worstSlice.labelZh, champ.worstSlice.labelEn) : tr("最弱短板切片", "Weakest Slice");',
    '    var overheadStr = champ && Array.isArray(champ.overhead) && champ.overhead.length > 0',
    '      ? champ.overhead.slice(0, 2).map(function(o) { return tr(o.labelZh, o.labelEn) + ": " + fmtNum(o.value) + o.unit; }).join(" · ")',
    '      : tr("开销受控于同算力基线预算", "Within matched compute budget");',
    '',
    '    var kpiCells = [',
    '      el("div", { className: "kpi-cell" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "kpi-label" }, [',
    '            el("span", { text: tr("当前最优 Champion", "Current Champion") }),',
    '            deltaBadge',
    '          ]),',
    '          el("div", { className: "kpi-val-lead num" }, [',
    '            el("span", { text: champ ? fmtNum(champ.primaryMetric) : "—" }),',
    '            champ && champ.std !== null ? el("span", { className: "kpi-std", text: "\\u00b1" + fmtNum(champ.std) }) : null',
    '          ])',
    '        ]),',
    '        el("div", { className: "kpi-foot" }, [',
    '          el("span", { text: champ ? champ.roundId + "/" + champ.branchId + " · " + trObj(champ.operatorLabel, "") + " @ " + champ.site : tr("尚无晋级轮次", "No completed round yet") })',
    '        ])',
    '      ]),',
    '      el("div", { className: "kpi-cell" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "kpi-label" }, [',
    '            el("span", { text: tr("最强开源 SOTA", "Best Open SOTA") }),',
    '            el("span", { text: dirHint })',
    '          ]),',
    '          el("div", { className: "kpi-val num", text: sota ? fmtNum(sota.primaryMetric) : "—" })',
    '        ]),',
    '        el("div", { className: "kpi-foot" }, [',
    '          el("span", { text: sota ? sota.name + (sota.hasE1 ? " · " + tr("同算力增强 ", "Matched ") + fmtNum(sota.e1Metric) : "") : tr("待锁定开源基线", "Pending Open SOTA") })',
    '        ])',
    '      ]),',
    '      el("div", { className: "kpi-cell" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "kpi-label" }, [',
    '            el("span", { text: tr("R0 初始锚点", "R0 Anchor") }),',
    '            el("span", { className: "num", text: topic.primaryMetricKey })',
    '          ]),',
    '          el("div", { className: "kpi-val num", text: m0 ? fmtNum(m0.primaryMetric) : "—" })',
    '        ]),',
    '        el("div", { className: "kpi-foot" }, [',
    '          el("span", { text: m0 ? m0.name + (m0.commit ? " (" + m0.commit + ")" : "") : tr("待 R0 封存", "Pending R0 Lock") })',
    '        ])',
    '      ]),',
    '      el("div", { className: "kpi-cell" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "kpi-label" }, [',
    '            el("span", { text: worstLabelStr }),',
    '            el("span", { text: tr("稳健性底线", "Guardrail") })',
    '          ]),',
    '          el("div", { className: "kpi-val num", text: worstValStr })',
    '        ]),',
    '        el("div", { className: "kpi-foot" }, [el("span", { text: overheadStr })])',
    '      ])',
    '    ];',
    '',
    '    var sealsSpec = [',
    '      { titleZh: "测试集样本守恒", titleEn: "Test Split Conservation", data: topic.integritySeals.testSampleConservation },',
    '      { titleZh: "防数据泄漏探针", titleEn: "Anti-Leakage Canary", data: topic.integritySeals.antiLeakageCanary },',
    '      { titleZh: "五通道文献查重", titleEn: "5-Channel Novelty", data: topic.integritySeals.fiveChannelNovelty },',
    '      { titleZh: "无权重洁净室盲测复现", titleEn: "Clean-Room Blind Repro", data: topic.integritySeals.cleanRoomRepro }',
    '    ];',
    '    var sealNodes = sealsSpec.map(function(s) {',
    '      var st = s.data ? s.data.status : "PENDING";',
    '      var iconKind = st === "VERIFIED" ? "check" : (st === "FAILED" ? "cross" : (st === "WARNING" ? "alert" : "dot"));',
    '      return el("div", { className: "seal-item" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "seal-name", text: tr(s.titleZh, s.titleEn) }),',
    '          el("div", { className: "seal-detail", text: s.data ? tr(s.data.labelZh, s.data.labelEn) + (s.data.detail ? " · " + s.data.detail : "") : "—" })',
    '        ]),',
    '        el("span", { className: statusBadgeClass(st) }, [svgIcon(iconKind, 11), el("span", { text: st })])',
    '      ]);',
    '    });',
    '',
    '    var findingSection = el("div", { className: "finding-section" }, [',
    '      el("p", { className: "finding-headline", text: topic.coreFinding }),',
    '      el("div", { className: "pillars-grid" }, [',
    '        el("div", { className: "pillar-col" }, [',
    '          el("div", { className: "pillar-title", text: tr("01 · 支撑依据 (Supporting Evidence)", "01 · Supporting Evidence") }),',
    '          el("p", { className: "pillar-body", text: topic.threePillars.evidence })',
    '        ]),',
    '        el("div", { className: "pillar-col" }, [',
    '          el("div", { className: "pillar-title", text: tr("02 · 适用条件与成立边界 (Applicable Boundaries)", "02 · Applicable Boundaries") }),',
    '          el("p", { className: "pillar-body", text: topic.threePillars.applicableBoundary })',
    '        ]),',
    '        el("div", { className: "pillar-col" }, [',
    '          el("div", { className: "pillar-title", text: tr("03 · 未决问题 (Open Questions)", "03 · Open Questions") }),',
    '          el("p", { className: "pillar-body", text: topic.threePillars.openQuestions })',
    '        ])',
    '      ])',
    '    ]);',
    '',
    '    var advisorNavBox = null;',
    '    if (topic.explorationAdvisor && topic.explorationAdvisor.recommendedAxis) {',
    '      var adv = topic.explorationAdvisor;',
    '      var ax = String(adv.recommendedAxis || "VERTICAL_METHOD_ITERATION").toUpperCase();',
    '      var axBadgeCls = ax === "CONVERGED_READY_TO_FINALIZE" ? "badge badge-pos" : (ax === "HORIZONTAL_TOPIC_PIVOT" || ax === "PARADIGM_ARCHITECTURE_ESCAPE" ? "badge badge-neg" : (ax === "BALANCED_DUAL_TRACK" ? "badge badge-warn" : "badge"));',
    '      var vPrimary = ax === "VERTICAL_METHOD_ITERATION" || ax === "BALANCED_DUAL_TRACK";',
    '      var hPrimary = ax === "HORIZONTAL_TOPIC_PIVOT" || ax === "PARADIGM_ARCHITECTURE_ESCAPE" || ax === "BALANCED_DUAL_TRACK" || ax === "CONVERGED_READY_TO_FINALIZE";',
    '      var vRoleText = ax === "VERTICAL_METHOD_ITERATION" ? tr("当前主推", "Primary") : (ax === "BALANCED_DUAL_TRACK" ? tr("对等双选", "Equal Option") : (ax === "PARADIGM_ARCHITECTURE_ESCAPE" ? tr("禁止同框恋战", "Halt Old Skeleton") : tr("备选参考", "Alternative")));',
    '      var hRoleText = ax === "PARADIGM_ARCHITECTURE_ESCAPE" ? tr("跨代双引擎破框", "Dual-Engine Escape") : (ax === "HORIZONTAL_TOPIC_PIVOT" ? tr("当前主推", "Primary") : (ax === "BALANCED_DUAL_TRACK" ? tr("对等双选", "Equal Option") : (ax === "CONVERGED_READY_TO_FINALIZE" ? tr("结题 / 扩展", "Finalize / Expand") : tr("备选参考", "Alternative"))));',
    '      advisorNavBox = el("div", { className: "advisor-nav-box", id: "topic-exploration-advisor" }, [',
    '        el("div", { className: "advisor-nav-head" }, [',
    '          el("div", { className: "advisor-nav-title" }, [',
    '            el("span", { text: tr("纵横探索导航 / Depth \\u00d7 Breadth Advisor", "Depth \\u00d7 Breadth Advisor / 纵横探索导航") })',
    '          ]),',
    '          el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:6px;" }, [',
    '            el("span", { className: axBadgeCls, text: tr(adv.axisLabelZh || ax, adv.axisLabelEn || ax) }),',
    '            el("span", { className: "badge num", text: ax })',
    '          ])',
    '        ]),',
    '        el("p", { className: "advisor-rationale", text: tr(adv.rationaleZh || "", adv.rationaleEn || adv.rationaleZh || "") }),',
    '        el("div", { className: "advisor-axes-grid" }, [',
    '          el("div", { className: "advisor-axis-card" + (vPrimary ? " axis-primary" : "") }, [',
    '            el("div", { className: "advisor-axis-head" }, [',
    '              el("span", { text: tr("AXIS I \\u00b7 纵向方法自迭代", "AXIS I \\u00b7 Vertical Method Self-Iteration") }),',
    '              el("span", { className: vPrimary ? "badge badge-pos" : "badge", text: vRoleText })',
    '            ]),',
    '            el("p", { className: "advisor-axis-body", text: tr(adv.verticalPlanZh || "", adv.verticalPlanEn || adv.verticalPlanZh || "") })',
    '          ]),',
    '          el("div", { className: "advisor-axis-card" + (hPrimary ? " axis-primary" : "") }, [',
    '            el("div", { className: "advisor-axis-head" }, [',
    '              el("span", { text: tr("AXIS II \\u00b7 横向课题拓展", "AXIS II \\u00b7 Horizontal Topic Breadth") }),',
    '              el("span", { className: hPrimary ? "badge badge-pos" : "badge", text: hRoleText })',
    '            ]),',
    '            el("p", { className: "advisor-axis-body", text: tr(adv.horizontalPlanZh || "", adv.horizontalPlanEn || adv.horizontalPlanZh || "") })',
    '          ])',
    '        ])',
    '      ]);',
    '    }',
    '',
    '    var tMode = topic.thinkingMode === "lite" ? "lite" : (topic.thinkingMode === "ultra" ? "ultra" : "standard");',
    '    var tModeBadge = el("span", {',
    '      className: "badge " + (tMode === "ultra" ? "badge-thinking-ultra" : (tMode === "lite" ? "badge-thinking-lite" : "badge-thinking-standard")),',
    '      text: tMode === "ultra" ? tr("ULTRA 理论引路·实测为王", "ULTRA Reality-First Mode") : (tMode === "lite" ? tr("LITE 轻装多探索", "LITE Exploration Mode") : tr("STANDARD 前松后实", "STANDARD Balanced Mode"))',
    '    });',
    '    var gearBadge = (topic.thinkingGearShift && topic.thinkingGearShift.recommendParadigmEscape)',
    '      ? el("span", { className: "badge badge-neg", text: tr("触发跨代破框", "Paradigm Escape") })',
    '      : ((topic.thinkingGearShift && topic.thinkingGearShift.recommendUltraUpgrade)',
    '        ? el("span", { className: "badge badge-warn", text: tr("建议升档 ULTRA", "Recommend ULTRA Upgrade") })',
    '        : null);',
    '    var genBadge = el("span", { className: "badge num", text: tr("架构代 ", "Arch Gen ") + (topic.archGeneration || "G1") });',
    '    var optCapBadge = el("span", { className: "badge num", text: tr("寻优 ", "Search Opt ") + Number(topic.searchRoundsCompleted || 0) + " / " + Number(topic.maxOptRoundsPerTopic || 4) });',
    '',
    '    var sixBridgeBox = null;',
    '    if (topic.sixBridgeRadar && Array.isArray(topic.sixBridgeRadar.bridges)) {',
    '      var sbr = topic.sixBridgeRadar;',
    '      var connCnt = Number(sbr.connectedCount || 0);',
    '      var totCnt = Math.max(1, Number(sbr.totalBridges || 6));',
    '      var pctWidth = Math.min(100, Math.max(0, Math.round((connCnt / totCnt) * 100))) + "%";',
    '      var phaseBadgeCls = sbr.phase === "convergence" ? (sbr.allComplete ? "badge badge-pos" : "badge badge-warn") : "badge";',
    '      var phaseText = sbr.phase === "convergence" ? tr("收敛完备期 (Convergence)", "Convergence Phase") : tr("轻装探索期 (Exploration)", "Exploration Phase");',
    '      var bridgeNodes = sbr.bridges.map(function(b) {',
    '        var bCls = "bridge-chip" + (b.verified ? " bridge-verified" : (b.status === "missing" ? " bridge-missing" : ""));',
    '        var bPrefix = b.verified ? "[PASS] " : (b.status === "missing" ? "[MISS] " : "");',
    '        return el("div", { className: bCls }, [',
    '          el("div", { style: "display:flex;justify-content:space-between;gap:6px;font-weight:600;" }, [',
    '            el("span", { text: bPrefix + b.id + " " + b.title }),',
    '            el("span", { className: "num", text: b.code })',
    '          ]),',
    '          el("div", { style: "color:var(--ink-secondary);margin-top:3px;font-size:11.5px;", text: b.criteria })',
    '        ]);',
    '      });',
    '      sixBridgeBox = el("div", { className: "six-bridge-box", id: "topic-six-bridge-radar" }, [',
    '        el("div", { className: "advisor-nav-head" }, [',
    '          el("div", { className: "advisor-nav-title" }, [',
    '            el("span", { text: tr("六座证据桥系统完备性雷达 / 6-Bridge Epistemic Completeness Radar", "6-Bridge Epistemic Completeness Radar") })',
    '          ]),',
    '          el("div", { style: "display:flex;align-items:center;gap:6px;flex-wrap:wrap;" }, [',
    '            el("span", { className: phaseBadgeCls, text: phaseText }),',
    '            el("span", { className: "badge num", text: connCnt + " / " + totCnt + " Bridges" })',
    '          ])',
    '        ]),',
    '        el("div", { className: "bridge-progress-track", role: "progressbar" }, [',
    '          el("div", { className: "bridge-progress-fill", style: "width:" + pctWidth + ";" })',
    '        ]),',
    '        el("p", { className: "advisor-rationale", text: sbr.claimRangeAdvice || "" }),',
    '        el("div", { className: "bridges-grid" }, bridgeNodes)',
    '      ]);',
    '    }',
    '',
    '    var ideationBox = null;',
    '    if (topic.ultraTransfer || topic.brainstorm) {',
    '      var ut = topic.ultraTransfer;',
    '      var bs = topic.brainstorm;',
    '      var idChildren = [',
    '        el("div", { className: "advisor-nav-head" }, [',
    '          el("div", { className: "advisor-nav-title" }, [',
    '            el("span", { text: ut ? tr("Ultra 跨学科硬定理迁移与微探针验真", "Ultra Hard-Theorem Transfer & Micro-Probes") : tr("认识论脑暴与路线筛选", "Epistemic Brainstorm & Route Selection") })',
    '          ]),',
    '          tModeBadge.cloneNode(true)',
    '        ])',
    '      ];',
    '      if (ut) {',
    '        if (ut.structuralProblem) idChildren.push(el("p", { className: "advisor-rationale", text: tr("脱壳结构矛盾（理论引路，实测为王）：", "De-jargonized Structural Contradiction (Reality-First): ") + ut.structuralProblem }));',
    '        var routeItems = (Array.isArray(ut.survivingRoutes) ? ut.survivingRoutes : []).map(function(sr) {',
    '          var probeTxt = sr.microProbe ? (sr.microProbe.passed ? (sr.microProbe.empiricalVerdict || "VALIDATED_BY_REALITY") + " (" + sr.microProbe.durationSec + "s/" + sr.microProbe.lineCount + "L)" : (sr.microProbe.empiricalVerdict || "FALSIFIED_BY_REALITY")) : "Micro-Probe Pending";',
    '          var devTxt = (sr.microProbe && sr.microProbe.theoryDeviationNote) || sr.assumptionDeviations || "";',
    '          var takeTxt = (sr.microProbe && sr.microProbe.empiricalTakeaway) || sr.empiricalTakeaway || "";',
    '          var cardKids = [',
    '            el("div", { className: "advisor-axis-head" }, [',
    '              el("span", { text: "[" + sr.candidateId + "] " + sr.title + " (" + sr.sourceDomain + ")" }),',
    '              el("span", { className: sr.microProbe && sr.microProbe.passed ? "badge badge-pos" : "badge", text: probeTxt })',
    '            ]),',
    '            el("p", { className: "advisor-axis-body", text: sr.sourceTheoremOrEquation + (sr.microProbe && sr.microProbe.signalSummary ? " · " + sr.microProbe.signalSummary : "") })',
    '          ];',
    '          if (devTxt) cardKids.push(el("p", { className: "advisor-axis-body reality-deviation-note", text: tr("理论与现实偏差实录：", "Theory-vs-Reality Deviation: ") + devTxt + (takeTxt ? " · " + takeTxt : "") }));',
    '          return el("div", { className: "advisor-axis-card", style: "margin-bottom:8px;" }, cardKids);',
    '        });',
    '        for (var ri = 0; ri < routeItems.length; ri++) idChildren.push(routeItems[ri]);',
    '        if (ut.salvageBoxMarkdown) idChildren.push(el("div", { className: "salvage-pre", text: ut.salvageBoxMarkdown }));',
    '      } else if (bs) {',
    '        if (bs.summary) idChildren.push(el("p", { className: "advisor-rationale", text: bs.summary }));',
    '        if (bs.salvageBoxMarkdown) idChildren.push(el("div", { className: "salvage-pre", text: bs.salvageBoxMarkdown }));',
    '      }',
    '      ideationBox = el("div", { className: "ideation-box", id: "topic-ideation-box" }, idChildren);',
    '    }',
    '',
    '    var mathTheoryBox = null;',
    '    if (topic.mathTheory) {',
    '      var mt = topic.mathTheory;',
    '      var isProven = mt.mode === "THEOREM_PROVEN";',
    '      var verifBadge = isProven && mt.verification && mt.verification.allChecksPassed',
    '        ? el("span", { className: "badge badge-pos num", text: mt.verification.solverVerified ? "THEOREM_PROVEN · Solver Verified" : ("THEOREM_PROVEN · " + (mt.verification.randomTrials || 0) + " Trials · 0 Counterexamples") })',
    '        : el("span", { className: "badge num", text: isProven ? "THEOREM_PROVEN" : "HONEST_COMPLEXITY_ONLY" });',
    '      var claimCards = (mt.claims || []).map(function(cl) {',
    '        var anchorTxt = cl.codeAnchor && cl.codeAnchor.file ? (cl.codeAnchor.file + ":" + cl.codeAnchor.lineStart + "-" + cl.codeAnchor.lineEnd + " (" + cl.codeAnchor.symbol + ")") : "";',
    '        var cKids = [',
    '          el("div", { className: "advisor-axis-head" }, [',
    '            el("span", { text: "[" + cl.id + "] " + cl.title }),',
    '            anchorTxt ? el("span", { className: "badge num", text: anchorTxt }) : null',
    '          ])',
    '        ];',
    '        if (cl.statement) cKids.push(el("p", { className: "advisor-axis-body", text: cl.statement }));',
    '        if (cl.assumptionVsCodeGap) cKids.push(el("p", { className: "advisor-axis-body reality-deviation-note", text: tr("假设与代码差距：", "Assumption-vs-Code Gap: ") + cl.assumptionVsCodeGap }));',
    '        return el("div", { className: "advisor-axis-card", style: "margin-bottom:8px;" }, cKids);',
    '      });',
    '      var mtKids = [',
    '        el("div", { className: "advisor-nav-head" }, [',
    '          el("span", { className: "advisor-nav-title", text: tr("数学理论保证与复杂度账单 (@res-theorist)", "Mathematical Guarantees & Complexity Bill (@res-theorist)") }),',
    '          verifBadge',
    '        ]),',
    '        el("p", { className: "advisor-rationale num", text: tr("时间复杂度：", "Time: ") + (mt.complexityBill && mt.complexityBill.time || "—") + "  |  " + tr("空间复杂度：", "Space: ") + (mt.complexityBill && mt.complexityBill.space || "—") + (mt.complexityBill && mt.complexityBill.communication ? ("  |  Comm: " + mt.complexityBill.communication) : "") })',
    '      ].concat(claimCards);',
    '      if (Array.isArray(mt.failureBoundaries) && mt.failureBoundaries.length > 0) {',
    '        mtKids.push(el("p", { className: "advisor-axis-body", style: "margin-top:4px;", text: tr("理论失效/退化边界：", "Failure Boundaries: ") + mt.failureBoundaries.join(" ; ") }));',
    '      }',
    '      if (mt.analysisPreview) {',
    '        mtKids.push(el("details", { className: "doc-drawer" }, [el("summary", { text: tr("展开完整数学推导 (THEORY_ANALYSIS.md)", "Expand THEORY_ANALYSIS.md") }), el("pre", { className: "pre-clean", text: mt.analysisPreview })]));',
    '      }',
    '      mathTheoryBox = el("div", { className: "ideation-box", id: "topic-math-theory-box" }, mtKids);',
    '    }',
    '',
    '    shell.appendChild(el("section", { className: "layer-section", id: "layer-1-advisor" }, [',
    '      el("div", { className: "layer-header" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "layer-tag", text: tr("LAYER 1 · 学术观测摘要与可信度核验", "LAYER 1 · EXECUTIVE SUMMARY & CREDIBILITY SEALS") }),',
    '          el("h2", { className: "layer-title", text: topic.topicId + " · " + topic.title })',
    '        ]),',
    '        el("div", { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;" }, [',
    '          genBadge,',
    '          optCapBadge,',
    '          tModeBadge,',
    '          gearBadge,',
    '          el("span", { className: statusBadgeClass(topic.status), text: trObj(topic.statusLabel, topic.status) }),',
    '          el("span", { className: "badge num", text: tr("进度 ", "Rounds ") + topic.completedRounds + " / " + topic.roundsPerTopic })',
    '        ])',
    '      ]),',
    '      el("div", { className: "kpi-strip" }, kpiCells),',
    '      el("div", { className: "seals-strip" }, sealNodes),',
    '      findingSection,',
    '      sixBridgeBox,',
    '      mathTheoryBox,',
    '      ideationBox,',
    '      advisorNavBox',
    '    ]));',
    '  }',
    '',
    '  function renderEvolutionSvgChart(topic) {',
    '    var attempts = Array.isArray(topic.attempts) ? topic.attempts : [];',
    '    var roundIds = Array.isArray(topic.roundIds) ? topic.roundIds : [];',
    '    var xSlots = ["R0"].concat(roundIds);',
    '    var prunedTotal = 0;',
    '    for (var pi = 0; pi < attempts.length; pi++) {',
    '      if (attempts[pi].status !== "WINNER" && attempts[pi].status !== "COMPLEMENTARY") prunedTotal++;',
    '    }',
    '    var visibleAttempts = attempts.filter(function(a) {',
    '      if (UI.showPruned) return true;',
    '      return a.status === "WINNER" || a.status === "COMPLEMENTARY";',
    '    });',
    '    var rawVals = [];',
    '    if (topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number" && isFinite(topic.m0Baseline.primaryMetric)) rawVals.push(topic.m0Baseline.primaryMetric);',
    '    if (topic.bestOpenSota && typeof topic.bestOpenSota.primaryMetric === "number" && isFinite(topic.bestOpenSota.primaryMetric)) rawVals.push(topic.bestOpenSota.primaryMetric);',
    '    for (var i = 0; i < visibleAttempts.length; i++) {',
    '      var a = visibleAttempts[i];',
    '      if (typeof a.primaryMetric === "number" && isFinite(a.primaryMetric)) {',
    '        var sd = typeof a.std === "number" && isFinite(a.std) ? a.std : 0;',
    '        rawVals.push(a.primaryMetric - sd, a.primaryMetric, a.primaryMetric + sd);',
    '      }',
    '    }',
    '    if (rawVals.length === 0) {',
    '      return el("div", { className: "evo-observatory", style: "color:var(--ink-muted);text-align:center;padding:28px;", text: tr("暂无已完成实测指标点，完成首轮实验记账后自动绘制演化轨迹图。", "No empirical metric points recorded yet.") });',
    '    }',
    '    var hasNonPositive = rawVals.some(function(v) { return v <= 0; });',
    '    var logFallback = UI.evoScale === "log" && hasNonPositive;',
    '    var useLog = UI.evoScale === "log" && !hasNonPositive;',
    '    var txVal = function(v) { return useLog ? Math.log10(Math.max(1e-12, v)) : v; };',
    '    var txList = rawVals.map(txVal);',
    '    var minV = Math.min.apply(null, txList), maxV = Math.max.apply(null, txList);',
    '    var span = maxV - minV;',
    '    if (span <= 0) span = Math.abs(maxV) * 0.1 || 1;',
    '    var yMin = minV - span * 0.15, yMax = maxV + span * 0.17;',
    '',
    '    var W = Math.max(760, xSlots.length * 90 + 120), H = 304;',
    '    var padL = 68, padR = 36, padT = 20, padB = 42;',
    '    var plotW = W - padL - padR, plotH = H - padT - padB;',
    '    var xForSlot = function(idx) { return xSlots.length <= 1 ? padL + plotW / 2 : padL + (idx / (xSlots.length - 1)) * plotW; };',
    '    var yForRaw = function(v) { return padT + (1 - (txVal(v) - yMin) / (yMax - yMin)) * plotH; };',
    '',
    '    var svgKids = [];',
    '    for (var g = 0; g <= 4; g++) {',
    '      var gt = yMin + (g / 4) * (yMax - yMin);',
    '      var gy = padT + (1 - g / 4) * plotH;',
    '      var dispVal = useLog ? Math.pow(10, gt) : gt;',
    '      if (g > 0) svgKids.push(svgEl("line", { x1: padL, y1: gy, x2: W - padR, y2: gy, stroke: "var(--chart-grid)", "stroke-width": 1 }));',
    '      svgKids.push(svgEl("line", { x1: padL - 4, y1: gy, x2: padL, y2: gy, stroke: "var(--ink-secondary)", "stroke-width": 1 }));',
    '      svgKids.push(svgEl("text", { x: padL - 8, y: gy + 4, "text-anchor": "end", fill: "var(--ink-muted)", "font-size": 11, "font-family": "var(--font-mono)" }, fmtNum(dispVal, 3)));',
    '    }',
    '    svgKids.push(svgEl("line", { x1: padL, y1: padT, x2: padL, y2: H - padB, stroke: "var(--ink-secondary)", "stroke-width": 1.1 }));',
    '    svgKids.push(svgEl("line", { x1: padL, y1: H - padB, x2: W - padR, y2: H - padB, stroke: "var(--ink-secondary)", "stroke-width": 1.1 }));',
    '    for (var sIdx = 0; sIdx < xSlots.length; sIdx++) {',
    '      var sx = xForSlot(sIdx);',
    '      svgKids.push(svgEl("line", { x1: sx, y1: H - padB, x2: sx, y2: H - padB + 4, stroke: "var(--ink-secondary)", "stroke-width": 1 }));',
    '      svgKids.push(svgEl("text", { x: sx, y: H - 14, "text-anchor": "middle", fill: "var(--ink-secondary)", "font-size": 11.5, "font-family": "var(--font-mono)", "font-weight": 600 }, xSlots[sIdx]));',
    '    }',
    '',
    '    var hasM0Ref = Boolean(topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number");',
    '    var hasSotaRef = Boolean(topic.bestOpenSota && typeof topic.bestOpenSota.primaryMetric === "number");',
    '    var m0Y = hasM0Ref ? yForRaw(topic.m0Baseline.primaryMetric) : null;',
    '    var sotaY = hasSotaRef ? yForRaw(topic.bestOpenSota.primaryMetric) : null;',
    '    var closeRefLines = hasM0Ref && hasSotaRef && Math.abs(sotaY - m0Y) < 15;',
    '    if (hasM0Ref) {',
    '      var m0TextY = closeRefLines ? (m0Y >= sotaY ? m0Y + 13 : m0Y - 6) : m0Y - 5;',
    '      svgKids.push(svgEl("line", { x1: padL, y1: m0Y, x2: W - padR, y2: m0Y, stroke: "var(--ink-muted)", "stroke-width": 1.1, "stroke-dasharray": "4 3 1 3" }));',
    '      svgKids.push(svgEl("text", { x: W - padR - 4, y: m0TextY, "text-anchor": "end", fill: "var(--ink-muted)", "font-size": 10.5 }, "R0 (" + fmtNum(topic.m0Baseline.primaryMetric) + ")"));',
    '    }',
    '    if (hasSotaRef) {',
    '      var sotaTextY = closeRefLines ? (sotaY <= m0Y ? sotaY - 6 : sotaY + 13) : sotaY - 5;',
    '      svgKids.push(svgEl("line", { x1: padL, y1: sotaY, x2: W - padR, y2: sotaY, stroke: "var(--data-sota)", "stroke-width": 1.4, "stroke-dasharray": "6 3" }));',
    '      svgKids.push(svgEl("text", { x: W - padR - 4, y: sotaTextY, "text-anchor": "end", fill: "var(--data-sota)", "font-size": 11, "font-weight": 600 }, "Open SOTA (" + fmtNum(topic.bestOpenSota.primaryMetric) + ")"));',
    '    }',
    '',
    '    var roundGroupMap = {}, byRound = {};',
    '    for (var k = 0; k < attempts.length; k++) {',
    '      var att = attempts[k];',
    '      if (!roundGroupMap[att.roundId]) roundGroupMap[att.roundId] = { groupId: att.groupId, label: att.protocolLabel };',
    '    }',
    '    for (var vk = 0; vk < visibleAttempts.length; vk++) {',
    '      var vAtt = visibleAttempts[vk];',
    '      if (!byRound[vAtt.roundId]) byRound[vAtt.roundId] = [];',
    '      byRound[vAtt.roundId].push(vAtt);',
    '    }',
    '',
    '    var prevGroup = null;',
    '    for (var rIdx = 0; rIdx < roundIds.length; rIdx++) {',
    '      var gInfo = roundGroupMap[roundIds[rIdx]];',
    '      if (prevGroup && gInfo && gInfo.groupId !== prevGroup) {',
    '        var divX = (xForSlot(rIdx) + xForSlot(rIdx + 1)) / 2;',
    '        svgKids.push(svgEl("line", { class: "protocol-divider", x1: divX, y1: padT, x2: divX, y2: H - padB, stroke: "var(--ink-muted)", "stroke-width": 1.2, "stroke-dasharray": "3 3" }));',
    '        svgKids.push(svgEl("text", { x: divX + 5, y: padT + 11, fill: "var(--ink-secondary)", "font-size": 10.5, "font-weight": 600 }, trObj(gInfo.label, gInfo.groupId)));',
    '      }',
    '      if (gInfo) prevGroup = gInfo.groupId;',
    '    }',
    '',
    '    var segs = [], curSeg = [], curSegGroup = "g1";',
    '    if (topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number") {',
    '      curSeg.push({ x: xForSlot(0), v: topic.m0Baseline.primaryMetric, sd: 0 });',
    '    }',
    '    for (var ri = 0; ri < roundIds.length; ri++) {',
    '      var rAtts = byRound[roundIds[ri]] || [];',
    '      var winAtt = null;',
    '      for (var wi = 0; wi < rAtts.length; wi++) {',
    '        if (rAtts[wi].status === "WINNER" && typeof rAtts[wi].primaryMetric === "number") { winAtt = rAtts[wi]; break; }',
    '      }',
    '      if (!winAtt) continue;',
    '      if (winAtt.groupId !== currentSegGroupOrDefault(winAtt, curSegGroup) || (winAtt.groupId && winAtt.groupId !== curSegGroup)) {',
    '        if (curSeg.length >= 2) segs.push(curSeg);',
    '        curSeg = [];',
    '        curSegGroup = winAtt.groupId || "g1";',
    '      }',
    '      curSeg.push({ x: xForSlot(ri + 1), v: winAtt.primaryMetric, sd: typeof winAtt.std === "number" ? winAtt.std : 0 });',
    '    }',
    '    function currentSegGroupOrDefault(w, defG) { return w.groupId || defG; }',
    '    if (curSeg.length >= 2) segs.push(curSeg);',
    '    for (var ps = 0; ps < segs.length; ps++) {',
    '      var sg = segs[ps];',
    '      if (sg.some(function(p) { return p.sd > 0; })) {',
    '        var upPts = sg.map(function(p) { return p.x.toFixed(1) + "," + yForRaw(p.v + p.sd).toFixed(1); });',
    '        var dnPts = sg.slice().reverse().map(function(p) { return p.x.toFixed(1) + "," + yForRaw(p.v - p.sd).toFixed(1); });',
    '        svgKids.push(svgEl("path", { class: "confidence-ribbon", d: "M" + upPts.concat(dnPts).join(" L") + " Z", fill: "var(--data-ours-ribbon)", stroke: "none" }));',
    '      }',
    '      var polyPts = sg.map(function(p) { return p.x.toFixed(1) + "," + yForRaw(p.v).toFixed(1); }).join(" ");',
    '      svgKids.push(svgEl("polyline", { points: polyPts, fill: "none", stroke: "var(--data-ours)", "stroke-width": 2 }));',
    '    }',
    '',
    '    var coordById = {};',
    '    if (topic.m0Baseline && typeof topic.m0Baseline.primaryMetric === "number") {',
    '      coordById.R0 = { x: xForSlot(0), y: yForRaw(topic.m0Baseline.primaryMetric) };',
    '    }',
    '    var plottedNodes = [];',
    '    for (var rj = 0; rj < roundIds.length; rj++) {',
    '      var slotAtts = byRound[roundIds[rj]] || [];',
    '      var baseCx = xForSlot(rj + 1);',
    '      for (var bi = 0; bi < slotAtts.length; bi++) {',
    '        var item = slotAtts[bi];',
    '        if (typeof item.primaryMetric !== "number" || !isFinite(item.primaryMetric)) continue;',
    '        var jitter = item.status === "WINNER" ? 0 : (bi - (slotAtts.length - 1) / 2) * 11;',
    '        if (jitter === 0 && item.status !== "WINNER" && slotAtts.length > 1) jitter = 11;',
    '        var cx = baseCx + jitter, cy = yForRaw(item.primaryMetric);',
    '        var aid = item.attemptId || (item.roundId + "-" + item.branchId);',
    '        coordById[aid] = { x: cx, y: cy };',
    '        plottedNodes.push({ item: item, aid: aid, cx: cx, cy: cy });',
    '      }',
    '    }',
    '',
    '    var focusTargetId = UI.hoveredAttemptId || (UI.selectedRound && UI.selectedBranch ? (UI.selectedRound + "-" + UI.selectedBranch) : "");',
    '    var activeLineage = focusTargetId ? traceAncestorLineage(attempts, focusTargetId) : null;',
    '    var hasActiveLineage = Boolean(activeLineage && activeLineage.nodeIds.length > 0);',
    '    if (hasActiveLineage) {',
    '      var linKids = [];',
    '      for (var pe = 0; pe < activeLineage.primaryEdges.length; pe++) {',
    '        var ed = activeLineage.primaryEdges[pe];',
    '        var cFrom = coordById[ed.from], cTo = coordById[ed.to];',
    '        if (cFrom && cTo) linKids.push(svgEl("line", { x1: cFrom.x, y1: cFrom.y, x2: cTo.x, y2: cTo.y, stroke: "var(--data-ours)", "stroke-width": 2.4 }));',
    '      }',
    '      for (var de = 0; de < activeLineage.donorEdges.length; de++) {',
    '        var ded = activeLineage.donorEdges[de];',
    '        var dFrom = coordById[ded.from], dTo = coordById[ded.to];',
    '        if (dFrom && dTo) {',
    '          var midX = (dFrom.x + dTo.x) / 2, midY = Math.min(dFrom.y, dTo.y) - 18;',
    '          linKids.push(svgEl("path", { d: "M" + dFrom.x.toFixed(1) + "," + dFrom.y.toFixed(1) + " Q" + midX.toFixed(1) + "," + midY.toFixed(1) + " " + dTo.x.toFixed(1) + "," + dTo.y.toFixed(1), fill: "none", stroke: "var(--data-donor)", "stroke-width": 1.8, "stroke-dasharray": "4 3" }));',
    '        }',
    '      }',
    '      svgKids.push(svgEl("g", { class: "lineage-overlay" }, linKids));',
    '    }',
    '',
    '    var tooltip = document.getElementById("portal-svg-tooltip");',
    '    var attachPointEvents = function(ptNode, aItem, aid) {',
    '      ptNode.style.cursor = "pointer";',
    '      ptNode.addEventListener("mouseenter", function(ev) {',
    '        if (!tooltip) return;',
    '        tooltip.replaceChildren(',
    '          el("div", { style: "font-weight:700;margin-bottom:2px;", text: aItem.roundId + " / " + aItem.branchId + " · " + trObj(aItem.statusLabel, aItem.status) }),',
    '          el("div", { className: "num", style: "color:var(--data-ours);font-weight:600;", text: topic.primaryMetricKey + " = " + fmtNum(aItem.primaryMetric) + (aItem.std !== null ? " \\u00b1 " + fmtNum(aItem.std) : "") }),',
    '          el("div", { style: "color:var(--ink-secondary);margin-top:3px;", text: trObj(aItem.operatorLabel, aItem.operator) + " @ " + aItem.site }),',
    '          el("div", { className: "num", style: "color:var(--ink-muted);margin-top:2px;font-size:11px;", text: "Parent: " + aItem.parent + (aItem.donors && aItem.donors.length ? " · Donors: " + aItem.donors.join(",") : "") })',
    '        );',
    '        tooltip.style.display = "block";',
    '        tooltip.style.left = Math.min(window.innerWidth - 310, ev.clientX + 12) + "px";',
    '        tooltip.style.top = Math.max(12, ev.clientY - 24) + "px";',
    '      });',
    '      ptNode.addEventListener("mousemove", function(ev) {',
    '        if (!tooltip) return;',
    '        tooltip.style.left = Math.min(window.innerWidth - 310, ev.clientX + 12) + "px";',
    '        tooltip.style.top = Math.max(12, ev.clientY - 24) + "px";',
    '      });',
    '      ptNode.addEventListener("mouseleave", function() { if (tooltip) tooltip.style.display = "none"; });',
    '      ptNode.addEventListener("click", function() {',
    '        if (tooltip) tooltip.style.display = "none";',
    '        UI.roundFilter = "ALL";',
    '        UI.statusFilter = "ALL";',
    '        if (UI.selectedRound === aItem.roundId && UI.selectedBranch === aItem.branchId) {',
    '          UI.selectedRound = "";',
    '          UI.selectedBranch = "";',
    '        } else {',
    '          UI.selectedRound = aItem.roundId;',
    '          UI.selectedBranch = aItem.branchId;',
    '        }',
    '        syncHashFromState(false);',
    '        renderAll();',
    '        if (UI.selectedRound) {',
    '          var cardEl = document.getElementById("attempt-card-" + aItem.roundId + "-" + aItem.branchId);',
    '          if (cardEl && typeof cardEl.scrollIntoView === "function") cardEl.scrollIntoView({ behavior: "smooth", block: "center" });',
    '        }',
    '      });',
    '    };',
    '',
    '    for (var pn = 0; pn < plottedNodes.length; pn++) {',
    '      var nd = plottedNodes[pn], itm = nd.item;',
    '      var inLin = !hasActiveLineage || activeLineage.nodeIds.indexOf(nd.aid) !== -1;',
    '      var opAttr = inLin ? "1" : "0.22";',
    '      if (typeof itm.std === "number" && itm.std > 0) {',
    '        var yTop = yForRaw(itm.primaryMetric + itm.std), yBot = yForRaw(itm.primaryMetric - itm.std);',
    '        svgKids.push(svgEl("line", { x1: nd.cx, y1: yTop, x2: nd.cx, y2: yBot, stroke: "var(--ink-muted)", "stroke-width": 1.1, opacity: opAttr }));',
    '        svgKids.push(svgEl("line", { x1: nd.cx - 3.5, y1: yTop, x2: nd.cx + 3.5, y2: yTop, stroke: "var(--ink-muted)", "stroke-width": 1.1, opacity: opAttr }));',
    '        svgKids.push(svgEl("line", { x1: nd.cx - 3.5, y1: yBot, x2: nd.cx + 3.5, y2: yBot, stroke: "var(--ink-muted)", "stroke-width": 1.1, opacity: opAttr }));',
    '      }',
    '      var isSel = UI.selectedRound === itm.roundId && UI.selectedBranch === itm.branchId;',
    '      if (isSel || (itm.status === "WINNER" && itm.beatSota)) {',
    '        svgKids.push(svgEl("circle", { cx: nd.cx, cy: nd.cy, r: isSel ? 9.5 : 8, fill: "none", stroke: "var(--data-ours)", "stroke-width": isSel ? 1.8 : 1.2, opacity: opAttr }));',
    '      }',
    '      var pt = null;',
    '      if (itm.status === "COMPLEMENTARY") {',
    '        pt = svgEl("polygon", {',
    '          points: nd.cx + "," + (nd.cy - 5.5) + " " + (nd.cx + 5.5) + "," + nd.cy + " " + nd.cx + "," + (nd.cy + 5.5) + " " + (nd.cx - 5.5) + "," + nd.cy,',
    '          fill: "var(--surface)",',
    '          stroke: "var(--data-donor)",',
    '          "stroke-width": 1.8,',
    '          opacity: opAttr,',
    '          "data-attempt-id": nd.aid,',
    '          "data-round": itm.roundId,',
    '          "data-branch": itm.branchId',
    '        });',
    '      } else {',
    '        var isWin = itm.status === "WINNER";',
    '        pt = svgEl("circle", {',
    '          cx: nd.cx,',
    '          cy: nd.cy,',
    '          r: isWin ? 5.2 : 4.3,',
    '          fill: isWin ? "var(--data-ours)" : "var(--surface)",',
    '          stroke: isWin ? "var(--surface)" : "var(--data-pruned)",',
    '          "stroke-width": isWin ? 1.2 : 1.6,',
    '          opacity: opAttr,',
    '          "data-attempt-id": nd.aid,',
    '          "data-round": itm.roundId,',
    '          "data-branch": itm.branchId',
    '        });',
    '      }',
    '      attachPointEvents(pt, itm, nd.aid);',
    '      svgKids.push(pt);',
    '    }',
    '',
    '    var legendBar = el("div", { className: "chart-legend" }, [',
    '      el("span", { className: "legend-item" }, [',
    '        svgEl("svg", { width: 14, height: 14, viewBox: "0 0 14 14" }, [',
    '          svgEl("circle", { cx: 7, cy: 7, r: 5.5, fill: "none", stroke: "var(--data-ours)", "stroke-width": 1.1 }),',
    '          svgEl("circle", { cx: 7, cy: 7, r: 3.2, fill: "var(--data-ours)" })',
    '        ]),',
    '        tr("突破 SOTA 晋级点 (±1 SD 置信带)", "SOTA-Beating Winner (±1 SD Ribbon)")',
    '      ]),',
    '      el("span", { className: "legend-item" }, [',
    '        svgEl("svg", { width: 12, height: 12, viewBox: "0 0 12 12" }, [svgEl("polygon", { points: "6,1 11,6 6,11 1,6", fill: "var(--surface)", stroke: "var(--data-donor)", "stroke-width": 1.5 })]),',
    '        tr("互补供体分支", "Complementary Donor")',
    '      ]),',
    '      el("span", { className: "legend-item" }, [',
    '        svgEl("svg", { width: 12, height: 12, viewBox: "0 0 12 12" }, [svgEl("circle", { cx: 6, cy: 6, r: 3.6, fill: "var(--surface)", stroke: "var(--data-pruned)", "stroke-width": 1.5 })]),',
    '        tr("淘汰分支 (点击节点追溯祖先血缘)", "Pruned (Click node to trace lineage)")',
    '      ])',
    '    ]);',
    '',
    '    var controlsBar = el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:6px;" }, [',
    '      el("div", { className: "seg-switch" }, [',
    '        el("button", {',
    '          type: "button",',
    '          className: "seg-opt" + (UI.evoScale === "linear" ? " active" : ""),',
    '          "data-scale": "linear",',
    '          text: "Linear",',
    '          onclick: function() { UI.evoScale = "linear"; syncHashFromState(true); renderAll(); }',
    '        }),',
    '        el("button", {',
    '          type: "button",',
    '          className: "seg-opt" + (UI.evoScale === "log" ? " active" : ""),',
    '          "data-scale": "log",',
    '          text: "Log10",',
    '          onclick: function() { UI.evoScale = "log"; syncHashFromState(true); renderAll(); }',
    '        })',
    '      ]),',
    '      el("button", {',
    '        type: "button",',
    '        className: "btn" + (UI.showPruned ? "" : " btn-active"),',
    '        "data-action": "toggle-pruned",',
    '        text: UI.showPruned ? tr("隐藏淘汰 (" + prunedTotal + ")", "Hide Pruned (" + prunedTotal + ")") : tr("显示淘汰 (" + prunedTotal + ")", "Show Pruned (" + prunedTotal + ")"),',
    '        onclick: function() { UI.showPruned = !UI.showPruned; persistUiPrefs(); syncHashFromState(true); renderAll(); }',
    '      }),',
    '      el("button", {',
    '        type: "button",',
    '        className: "btn",',
    '        "data-action": "export-nature-svg",',
    '        text: tr("导出 Nature .svg", "Export Nature .svg"),',
    '        onclick: function() {',
    '          var cleanXml = buildCleanNatureEvolutionSvg(topic);',
    '          triggerTextBlobDownload(cleanXml, "image/svg+xml;charset=utf-8", topic.topicId + "_evolution_nature.svg");',
    '        }',
    '      })',
    '    ]);',
    '',
    '    var svg = svgEl("svg", { class: "chart-svg", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Evolution Trajectory" }, svgKids);',
    '    return el("div", { className: "evo-observatory" }, [',
    '      el("div", { className: "evo-toolbar" }, [legendBar, controlsBar]),',
    '      logFallback ? el("div", { className: "scale-guard-note", text: tr("指标域包含 <= 0 数值，已自动锁定为 Linear 线性坐标轴以防对数畸变。", "Metric domain contains values <= 0; safely displaying linear scale.") }) : null,',
    '      el("div", { className: "chart-wrap" }, [svg])',
    '    ]);',
    '  }',
    '',
    '  function renderDiffWorkbench(topic) {',
    '    var attempts = Array.isArray(topic.attempts) ? topic.attempts : [];',
    '    var selected = [];',
    '    for (var i = 0; i < UI.compareIds.length; i++) {',
    '      for (var j = 0; j < attempts.length; j++) {',
    '        if (attempts[j].attemptId === UI.compareIds[i]) { selected.push(attempts[j]); break; }',
    '      }',
    '    }',
    '    var headerActions = [];',
    '    if (attempts.length >= 2 && selected.length < 2) {',
    '      headerActions.push(el("button", {',
    '        type: "button",',
    '        className: "btn",',
    '        text: tr("首轮尝试 vs 最优尝试", "Compare First vs Best"),',
    '        onclick: function() {',
    '          var first = attempts[0], best = attempts[attempts.length - 1];',
    '          for (var k = 0; k < attempts.length; k++) {',
    '            if (topic.champion && attempts[k].roundId === topic.champion.roundId && attempts[k].branchId === topic.champion.branchId) { best = attempts[k]; break; }',
    '          }',
    '          UI.compareIds = first.attemptId === best.attemptId && attempts.length > 1 ? [attempts[0].attemptId, attempts[1].attemptId] : [first.attemptId, best.attemptId];',
    '          renderAll();',
    '        }',
    '      }));',
    '    }',
    '    if (selected.length > 0) {',
    '      headerActions.push(el("button", {',
    '        type: "button",',
    '        className: "btn",',
    '        text: tr("清空对比", "Clear Diff"),',
    '        onclick: function() { UI.compareIds = []; renderAll(); }',
    '      }));',
    '    }',
    '    if (selected.length < 2) {',
    '      return el("div", { className: "panel", style: "margin-top:12px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;" }, [',
    '        el("span", { style: "font-size:12.5px;color:var(--ink-muted);", text: tr("A/B 尝试对照台：勾选下方任意两张尝试档案卡 (已选 " + selected.length + "/2)，并排核对机制改动与细分指标涨跌。", "A/B Diff Workbench: select any 2 attempt cards below (" + selected.length + "/2 selected) for side-by-side mechanism & metric comparison.") }),',
    '        el("div", { style: "display:flex;gap:6px;" }, headerActions)',
    '      ]);',
    '    }',
    '    var A = selected[0], B = selected[1];',
    '    var rawDiff = (typeof A.primaryMetric === "number" && typeof B.primaryMetric === "number") ? (B.primaryMetric - A.primaryMetric) : null;',
    '    var goodDiff = rawDiff !== null ? (topic.higherIsBetter ? rawDiff > 0 : rawDiff < 0) : null;',
    '    var diffStr = rawDiff !== null ? (rawDiff >= 0 ? "+" : "") + fmtNum(rawDiff, 4) : "—";',
    '    var buildRow = function(label, valA, valB, deltaCell) {',
    '      var changed = valA !== valB;',
    '      return el("tr", {}, [',
    '        el("td", { style: "font-weight:600;width:156px;", text: label }),',
    '        el("td", { text: valA }),',
    '        el("td", { style: changed ? "font-weight:600;color:var(--ink);" : "", text: valB }),',
    '        deltaCell || el("td", { text: changed ? tr("已变更", "Changed") : tr("一致", "Same") })',
    '      ]);',
    '    };',
    '    return el("div", { className: "panel", style: "margin-top:12px;" }, [',
    '      el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;" }, [',
    '        el("strong", { text: tr("A/B 并排对照：", "A/B Diff: ") + A.attemptId + "  vs  " + B.attemptId }),',
    '        el("div", { style: "display:flex;gap:6px;" }, headerActions)',
    '      ]),',
    '      el("div", { className: "table-wrap" }, [',
    '        el("table", { className: "acad-table" }, [',
    '          el("thead", {}, [el("tr", {}, [',
    '            el("th", { text: tr("对照维度", "Dimension") }),',
    '            el("th", { text: "A: " + A.roundId + " / " + A.branchId + " (" + trObj(A.statusLabel, A.status) + ")" }),',
    '            el("th", { text: "B: " + B.roundId + " / " + B.branchId + " (" + trObj(B.statusLabel, B.status) + ")" }),',
    '            el("th", { text: tr("净涨跌 (B - A)", "Delta (B - A)") })',
    '          ])]),',
    '          el("tbody", {}, [',
    '            buildRow(tr("父代与数据血缘", "Lineage"), "Parent " + A.parent + " · Data " + A.dataParent, "Parent " + B.parent + " · Data " + B.dataParent),',
    '            buildRow(tr("切入层级", "Layer"), trObj(A.layerLabel, A.layer), trObj(B.layerLabel, B.layer)),',
    '            buildRow(tr("演化算子与部位", "Operator & Site"), trObj(A.operatorLabel, A.operator) + " @ " + A.site, trObj(B.operatorLabel, B.operator) + " @ " + B.site),',
    '            buildRow(tr("主指标 (" + topic.primaryMetricKey + ")", "Primary (" + topic.primaryMetricKey + ")"), fmtNum(A.primaryMetric) + (A.std !== null ? " \\u00b1 " + fmtNum(A.std) : ""), fmtNum(B.primaryMetric) + (B.std !== null ? " \\u00b1 " + fmtNum(B.std) : ""), el("td", { className: "num-col " + (goodDiff === true ? "delta-good" : (goodDiff === false ? "delta-bad" : "")), text: diffStr })),',
    '            buildRow(tr("最弱短板子群", "Weakest Slice"), A.worstSlice ? fmtNum(A.worstSlice.value) : "—", B.worstSlice ? fmtNum(B.worstSlice.value) : "—"),',
    '            buildRow(tr("核心假设", "Hypothesis"), A.hypothesis || "—", B.hypothesis || "—"),',
    '            buildRow(tr("留淘判词", "Disposition"), A.keepPruneReason, B.keepPruneReason)',
    '          ])',
    '        ])',
    '      ])',
    '    ]);',
    '  }',
    '',
    '  function renderLayer2Explorer(shell, topic) {',
    '    var attempts = Array.isArray(topic.attempts) ? topic.attempts : [];',
    '    var winCount = 0, prunedCount = 0, deadCount = 0;',
    '    for (var i = 0; i < attempts.length; i++) {',
    '      if (attempts[i].filterBucket === "winner") winCount++;',
    '      else if (attempts[i].filterBucket === "dead_end") deadCount++;',
    '      else prunedCount++;',
    '    }',
    '    var roundPills = [',
    '      el("button", { type: "button", className: "filter-pill" + (UI.roundFilter === "ALL" ? " active" : ""), text: tr("全部轮次", "All Rounds"), onclick: function() { UI.roundFilter = "ALL"; renderAll(); } }),',
    '      el("button", { type: "button", className: "filter-pill" + (UI.roundFilter === "R0" ? " active" : ""), text: "R0 (" + topic.baselines.length + ")", onclick: function() { UI.roundFilter = "R0"; renderAll(); } })',
    '    ];',
    '    for (var r = 0; r < topic.roundIds.length; r++) {',
    '      (function(rId) {',
    '        roundPills.push(el("button", { type: "button", className: "filter-pill" + (UI.roundFilter === rId ? " active" : ""), text: rId, onclick: function() { UI.roundFilter = rId; renderAll(); } }));',
    '      })(topic.roundIds[r]);',
    '    }',
    '    var statusSpecs = [',
    '      { id: "ALL", zh: "全部 (" + attempts.length + ")", en: "All (" + attempts.length + ")" },',
    '      { id: "winner", zh: "晋级胜出 (" + winCount + ")", en: "Winners (" + winCount + ")" },',
    '      { id: "pruned", zh: "淘汰裁剪 (" + prunedCount + ")", en: "Pruned (" + prunedCount + ")" },',
    '      { id: "dead_end", zh: "吹哨/死路 (" + deadCount + ")", en: "Dead-End (" + deadCount + ")" }',
    '    ];',
    '    var statusPills = statusSpecs.map(function(sp) {',
    '      return el("button", { type: "button", className: "filter-pill" + (UI.statusFilter === sp.id ? " active" : ""), text: tr(sp.zh, sp.en), onclick: function() { UI.statusFilter = sp.id; renderAll(); } });',
    '    });',
    '    var searchBox = el("input", {',
    '      type: "search",',
    '      className: "search-input",',
    '      value: UI.searchQuery,',
    '      placeholder: tr("检索假设、部位、算子或判词…", "Filter hypothesis, site, operator…"),',
    '      oninput: function(ev) { UI.searchQuery = ev.target.value || ""; renderCardsOnly(cardsContainer, topic); }',
    '    });',
    '    var cardsContainer = el("div", { className: "attempts-list" });',
    '    renderCardsOnly(cardsContainer, topic);',
    '',
    '    var topicDecisions = DATASET.decisions.filter(function(d) { return !d.topicId || d.topicId === topic.topicId; });',
    '    var timelineNodes = [];',
    '    for (var chIdx = 0; chIdx < topic.challenges.length; chIdx++) {',
    '      var ch = topic.challenges[chIdx];',
    '      timelineNodes.push(el("div", { className: "timeline-item", style: "border-left-color:var(--status-warn-ink);" }, [',
    '        el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px;" }, [',
    '          el("span", { className: "badge badge-warn num", text: ch.challengeId + " · " + ch.roundId }),',
    '          el("strong", { text: trObj(ch.kindLabel, ch.kind) }),',
    '          ch.audit ? el("span", { className: "badge", text: trObj(ch.audit.verdictLabel, ch.audit.verdict) }) : null',
    '        ]),',
    '        el("div", { style: "font-size:13px;color:var(--ink);", text: ch.claim }),',
    '        ch.audit ? el("div", { style: "font-size:12px;color:var(--ink-muted);margin-top:4px;", text: tr("四问客观核查结论：", "4-Question Audit: ") + ch.audit.rationale }) : null',
    '      ]));',
    '    }',
    '    for (var dIdx = 0; dIdx < topicDecisions.length; dIdx++) {',
    '      var dc = topicDecisions[dIdx];',
    '      timelineNodes.push(el("div", { className: "timeline-item" }, [',
    '        el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:4px;" }, [',
    '          el("span", { className: "badge num", text: dc.decisionId + (dc.roundId ? " · " + dc.roundId : "") }),',
    '          el("strong", { text: dc.title || trObj(dc.kindLabel, dc.kind) }),',
    '          el("span", { className: "badge", text: dc.status + (dc.choice ? " (" + dc.choice + ")" : "") })',
    '        ]),',
    '        dc.empiricalFinding ? el("div", { style: "font-size:12.5px;color:var(--ink-secondary);", text: dc.empiricalFinding }) : null',
    '      ]));',
    '    }',
    '',
    '    var secKids = [',
    '      el("div", { className: "layer-header" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "layer-tag", text: tr("LAYER 2 · 演化轨迹观测台与全分支试错档案", "LAYER 2 · EVOLUTION OBSERVATORY & BRANCH ARCHIVES") }),',
    '          el("h2", { className: "layer-title", text: tr("演化主画布 (置信色带 / 祖先血缘照明 / 净版导出) 与并排对照", "Evolution Trajectory Observatory, Ancestor Lineage & A/B Diff") })',
    '        ])',
    '      ]),',
    '      renderEvolutionSvgChart(topic),',
    '      renderDiffWorkbench(topic),',
    '      el("div", { className: "filter-bar" }, [el("div", { className: "pill-group" }, roundPills), el("div", { className: "pill-group" }, statusPills), searchBox]),',
    '      cardsContainer',
    '    ];',
    '    if (timelineNodes.length > 0) {',
    '      secKids.push(el("div", { style: "margin-top:18px;" }, [',
    '        el("h3", { style: "font-family:var(--font-serif);font-size:15px;margin:0 0 8px;", text: tr("路线转折与实证吹哨时间线", "Route Pivots & Empirical Audits Timeline") }),',
    '        el("div", { className: "timeline-list" }, timelineNodes)',
    '      ]));',
    '    }',
    '    shell.appendChild(el("section", { className: "layer-section", id: "layer-2-explorer" }, secKids));',
    '  }',
    '',
    '  function renderCardsOnly(container, topic) {',
    '    if (UI.roundFilter === "R0") {',
    '      var baseCards = topic.baselines.map(function(b) {',
    '        return el("div", { className: "attempt-card" }, [',
    '          el("div", { className: "attempt-top" }, [',
    '            el("div", { style: "display:flex;gap:8px;align-items:center;" }, [',
    '              el("span", { className: "badge num", text: "R0 · " + b.slug }),',
    '              el("strong", { text: b.name }),',
    '              b.isE1 ? el("span", { className: "badge badge-pos", text: tr("同算力公平增强基线", "Compute-Matched Enhanced Baseline") }) : null',
    '            ]),',
    '            el("span", { className: "num", style: "font-weight:700;font-size:14.5px;", text: topic.primaryMetricKey + " = " + fmtNum(b.primaryMetric) })',
    '          ]),',
    '          el("div", { style: "font-size:12.5px;color:var(--ink-muted);" }, [',
    '            b.repoUrl ? el("a", { href: b.repoUrl, target: "_blank", rel: "noopener noreferrer", style: "color:var(--data-ours);", text: b.repoUrl }) : el("span", { text: "—" }),',
    '            b.commit ? el("span", { className: "num", text: " @ " + b.commit }) : null',
    '          ])',
    '        ]);',
    '      });',
    '      container.replaceChildren.apply(container, baseCards.length > 0 ? baseCards : [el("div", { className: "panel", text: tr("R0 暂无已锁定开源基线记录。", "No locked R0 baselines recorded yet.") })]);',
    '      return;',
    '    }',
    '    var q = UI.searchQuery.trim().toLowerCase();',
    '    var filtered = topic.attempts.filter(function(a) {',
    '      if (UI.roundFilter !== "ALL" && a.roundId !== UI.roundFilter) return false;',
    '      if (UI.statusFilter !== "ALL" && a.filterBucket !== UI.statusFilter) return false;',
    '      if (q) {',
    '        var hay = [a.attemptId, a.site, a.hypothesis, a.summary, a.keepPruneReason, a.layerLabel.zh, a.layerLabel.en, a.operatorLabel.zh, a.operatorLabel.en, a.roundDocExcerpt].join(" ").toLowerCase();',
    '        if (hay.indexOf(q) === -1) return false;',
    '      }',
    '      return true;',
    '    });',
    '    if (filtered.length === 0) {',
    '      container.replaceChildren(el("div", { className: "panel", style: "color:var(--ink-muted);", text: tr("当前筛选条件下无匹配实验尝试。", "No experiment attempts match current filters.") }));',
    '      return;',
    '    }',
    '    var nodes = filtered.map(function(a) {',
    '      var isSel = UI.selectedRound === a.roundId && UI.selectedBranch === a.branchId;',
    '      var isCompared = UI.compareIds.indexOf(a.attemptId) !== -1;',
    '      var metricChips = [',
    '        el("span", {}, [el("strong", { text: topic.primaryMetricKey + ": " }), el("span", { className: "num", text: fmtNum(a.primaryMetric) + (a.std !== null ? " \\u00b1 " + fmtNum(a.std) : "") })])',
    '      ];',
    '      if (a.worstSlice) metricChips.push(el("span", {}, [el("span", { style: "color:var(--ink-muted);", text: tr(a.worstSlice.labelZh, a.worstSlice.labelEn) + ": " }), el("span", { className: "num", text: fmtNum(a.worstSlice.value) })]));',
    '      for (var sm = 0; sm < a.sliceMetrics.length && sm < 3; sm++) metricChips.push(el("span", {}, [el("span", { style: "color:var(--ink-muted);", text: a.sliceMetrics[sm].key + ": " }), el("span", { className: "num", text: fmtNum(a.sliceMetrics[sm].value) })]));',
    '      for (var oh = 0; oh < a.overhead.length && oh < 2; oh++) metricChips.push(el("span", {}, [el("span", { style: "color:var(--ink-muted);", text: tr(a.overhead[oh].labelZh, a.overhead[oh].labelEn) + ": " }), el("span", { className: "num", text: fmtNum(a.overhead[oh].value) + a.overhead[oh].unit })]));',
    '      var lineageText = tr("父代 ", "Parent ") + a.parent + (a.dataParent && a.dataParent !== "R0" ? " · " + tr("数据管线 ", "Data ") + a.dataParent : "") + (a.donors.length ? " · " + tr("融合 ", "Donors ") + a.donors.join(",") : "");',
    '      return el("article", { id: "attempt-card-" + a.roundId + "-" + a.branchId, className: "attempt-card" + (isSel ? " selected" : "") }, [',
    '        el("div", { className: "attempt-top" }, [',
    '          el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;" }, [',
    '            el("button", {',
    '              type: "button",',
    '              className: "btn num",',
    '              style: "font-weight:700;padding:2px 8px;",',
    '              text: a.roundId + " · " + a.branchId,',
    '              onclick: function() { UI.selectedRound = a.roundId; UI.selectedBranch = a.branchId; syncHashFromState(false); renderAll(); }',
    '            }),',
    '            el("span", { className: statusBadgeClass(a.status), text: trObj(a.statusLabel, a.status) }),',
    '            a.beatSota ? el("span", { className: "badge badge-pos" }, [svgIcon("diamond", 9), el("span", { text: tr("超越开源 SOTA", "Beats Open SOTA") })]) : null,',
    '            el("span", { className: "badge", text: trObj(a.roundModeLabel, a.roundMode) + " · " + trObj(a.kindLabel, a.kind) })',
    '          ]),',
    '          el("label", { style: "display:inline-flex;align-items:center;gap:5px;font-size:12px;cursor:pointer;color:var(--ink-secondary);" }, [',
    '            el("input", {',
    '              type: "checkbox",',
    '              checked: isCompared,',
    '              onchange: function(ev) {',
    '                if (ev.target.checked) {',
    '                  if (UI.compareIds.length >= 2) UI.compareIds.shift();',
    '                  if (UI.compareIds.indexOf(a.attemptId) === -1) UI.compareIds.push(a.attemptId);',
    '                } else {',
    '                  UI.compareIds = UI.compareIds.filter(function(x) { return x !== a.attemptId; });',
    '                }',
    '                renderAll();',
    '              }',
    '            }),',
    '            tr("加入对比", "Compare")',
    '          ])',
    '        ]),',
    '        el("div", { className: "meta-row" }, [',
    '          el("span", { className: "badge", text: trObj(a.layerLabel, a.layer) }),',
    '          el("span", { className: "badge", text: trObj(a.operatorLabel, a.operator) }),',
    '          el("span", { className: "badge", text: trObj(a.modalityLabel, a.modality) + " @ " + a.site }),',
    '          el("span", { className: "badge num", text: lineageText }),',
    '          el("span", { className: "badge", text: trObj(a.protocolLabel, a.groupId) })',
    '        ]),',
    '        a.hypothesis ? el("p", { className: "attempt-hyp", text: a.hypothesis }) : null,',
    '        el("div", { className: "metrics-strip" }, metricChips),',
    '        el("p", { className: "verdict-line" }, [el("strong", { text: tr("独立评审与留淘结论 (" + a.reviewVerdict + ")：", "Review & Disposition (" + a.reviewVerdict + "): ") }), a.keepPruneReason]),',
    '        a.roundDocExcerpt ? el("details", { className: "doc-drawer", open: isSel }, [',
    '          el("summary", { text: tr("展开本轮实验电子笔记 (" + a.roundDocRelPath + ")", "Expand Round Brief (" + a.roundDocRelPath + ")") }),',
    '          el("pre", { className: "pre-clean", text: a.roundDocExcerpt })',
    '        ]) : null',
    '      ]);',
    '    });',
    '    container.replaceChildren.apply(container, nodes);',
    '  }',
    '',
    '  function renderInsightChartSvg(chart) {',
    '    var cType = String((chart && chart.type) || "lollipop");',
    '    var items = Array.isArray(chart && chart.items) ? chart.items : [];',
    '    var series = Array.isArray(chart && chart.series) ? chart.series : [];',
    '    var labels = Array.isArray(chart && chart.labels) ? chart.labels : [];',
    '    var unitSuffix = chart && chart.unit ? " (" + chart.unit + ")" : "";',
    '    var headNode = el("div", { className: "insight-title" }, [',
    '      el("span", { text: chart.title + (chart.metricLabel ? " · " + chart.metricLabel : unitSuffix) }),',
    '      el("span", { className: "badge num", text: cType })',
    '    ]);',
    '',
    '    if (cType === "grouped-bar") {',
    '      if (series.length === 0 && items.length > 0) {',
    '        labels = items.map(function(it) { return it.label; });',
    '        series = [{ name: chart.metricLabel || "Value", values: items.map(function(it) { return it.value; }), stds: items.map(function(it) { return it.std; }), runs: items.map(function(it) { return it.runs || []; }) }];',
    '      }',
    '      if (series.length === 0 || labels.length === 0) return null;',
    '      var gbVals = [0];',
    '      for (var si = 0; si < series.length; si++) {',
    '        var sv = series[si].values || [], ss = series[si].stds || [], sr = series[si].runs || [];',
    '        for (var li = 0; li < labels.length; li++) {',
    '          var v0 = typeof sv[li] === "number" ? sv[li] : 0;',
    '          var sd0 = typeof ss[li] === "number" ? ss[li] : 0;',
    '          gbVals.push(v0 + sd0, v0 - sd0);',
    '          if (Array.isArray(sr[li])) for (var r0 = 0; r0 < sr[li].length; r0++) gbVals.push(sr[li][r0]);',
    '        }',
    '      }',
    '      var gbMin = Math.min(0, Math.min.apply(null, gbVals)), gbMax = Math.max.apply(null, gbVals);',
    '      var gbSpan = (gbMax - gbMin) || 1;',
    '      gbMax = gbMax + gbSpan * 0.14;',
    '      var gW = 480, gH = 224, gPadL = 48, gPadR = 18, gPadT = 22, gPadB = 34;',
    '      var gPlotW = gW - gPadL - gPadR, gPlotH = gH - gPadT - gPadB;',
    '      var gyAt = function(v) { return gPadT + (1 - (v - gbMin) / (gbMax - gbMin)) * gPlotH; };',
    '      var gZeroY = gyAt(0);',
    '      var palette = ["var(--ink-muted)", "var(--data-ours)", "var(--data-sota)", "var(--data-donor)", "var(--data-aux)"];',
    '      var sColor = function(idx, sName) {',
    '        if (/ours|eureka|champion|proposed/i.test(String(sName || "")) || (series.length >= 2 && idx === series.length - 1)) return "var(--data-ours)";',
    '        return palette[idx % palette.length];',
    '      };',
    '      var gKids = [];',
    '      for (var gg = 0; gg <= 3; gg++) {',
    '        var gv = gbMin + (gg / 3) * (gbMax - gbMin), gy = gyAt(gv);',
    '        if (gg > 0) gKids.push(svgEl("line", { x1: gPadL, y1: gy, x2: gW - gPadR, y2: gy, stroke: "var(--chart-grid)", "stroke-width": 1 }));',
    '        gKids.push(svgEl("text", { x: gPadL - 6, y: gy + 3.5, "text-anchor": "end", fill: "var(--ink-muted)", "font-size": 10, "font-family": "var(--font-mono)" }, fmtNum(gv, 1)));',
    '      }',
    '      gKids.push(svgEl("line", { x1: gPadL, y1: gPadT, x2: gPadL, y2: gH - gPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }));',
    '      gKids.push(svgEl("line", { x1: gPadL, y1: gZeroY, x2: gW - gPadR, y2: gZeroY, stroke: "var(--ink-secondary)", "stroke-width": 1 }));',
    '      var groupSlotW = gPlotW / labels.length;',
    '      var clusterW = Math.min(groupSlotW * 0.72, series.length * 26);',
    '      var colW = Math.max(8, (clusterW - (series.length - 1) * 4) / series.length);',
    '      for (var gl = 0; gl < labels.length; gl++) {',
    '        var gCenter = gPadL + (gl + 0.5) * groupSlotW;',
    '        var cStart = gCenter - clusterW / 2;',
    '        gKids.push(svgEl("text", { x: gCenter, y: gH - 12, "text-anchor": "middle", fill: "var(--ink-secondary)", "font-size": 10.5 }, String(labels[gl]).slice(0, 18)));',
    '        for (var gs = 0; gs < series.length; gs++) {',
    '          var val = series[gs].values && typeof series[gs].values[gl] === "number" ? series[gs].values[gl] : 0;',
    '          var bx = cStart + gs * (colW + 4), by = gyAt(Math.max(0, val)), bh = Math.max(1.5, Math.abs(gyAt(val) - gZeroY));',
    '          var colFill = sColor(gs, series[gs].name);',
    '          gKids.push(svgEl("rect", { x: bx, y: val >= 0 ? by : gZeroY, width: colW, height: bh, fill: colFill, "fill-opacity": colFill === "var(--data-ours)" ? "0.88" : "0.52" }));',
    '          var sdVal = series[gs].stds && typeof series[gs].stds[gl] === "number" ? series[gs].stds[gl] : 0;',
    '          var midX = bx + colW / 2;',
    '          if (sdVal > 0) {',
    '            var wyT = gyAt(val + sdVal), wyB = gyAt(val - sdVal);',
    '            gKids.push(svgEl("line", { class: "error-whisker", x1: midX, y1: wyT, x2: midX, y2: wyB, stroke: "var(--ink)", "stroke-width": 1.1 }));',
    '            gKids.push(svgEl("line", { class: "error-whisker", x1: midX - 3, y1: wyT, x2: midX + 3, y2: wyT, stroke: "var(--ink)", "stroke-width": 1.1 }));',
    '            gKids.push(svgEl("line", { class: "error-whisker", x1: midX - 3, y1: wyB, x2: midX + 3, y2: wyB, stroke: "var(--ink)", "stroke-width": 1.1 }));',
    '          }',
    '          var runArr = series[gs].runs && Array.isArray(series[gs].runs[gl]) ? series[gs].runs[gl] : [];',
    '          if (runArr.length >= 3 && runArr.length <= 15) {',
    '            for (var rn = 0; rn < runArr.length; rn++) {',
    '              var jx = midX + (rn - (runArr.length - 1) / 2) * Math.min(3.2, (colW * 0.65) / runArr.length);',
    '              gKids.push(svgEl("circle", { class: "run-scatter-dot", cx: jx, cy: gyAt(runArr[rn]), r: 1.9, fill: "var(--surface)", stroke: "var(--ink)", "stroke-width": 0.9 }));',
    '            }',
    '          }',
    '        }',
    '      }',
    '      for (var lg = 0; lg < series.length; lg++) {',
    '        var lx = gPadL + lg * 112;',
    '        gKids.push(svgEl("rect", { x: lx, y: 4, width: 8, height: 8, fill: sColor(lg, series[lg].name) }));',
    '        gKids.push(svgEl("text", { x: lx + 12, y: 11.5, fill: "var(--ink-secondary)", "font-size": 10 }, String(series[lg].name || "").slice(0, 16)));',
    '      }',
    '      return el("div", { className: "insight-card", "data-insight-type": "grouped-bar" }, [',
    '        headNode,',
    '        svgEl("svg", { viewBox: "0 0 " + gW + " " + gH, style: "width:100%;height:auto;display:block;" }, gKids)',
    '      ]);',
    '    }',
    '',
    '    if (cType === "waterfall" && items.length > 0) {',
    '      var steps = [], running = 0, wfVals = [];',
    '      for (var wi = 0; wi < items.length; wi++) {',
    '        var wit = items[wi];',
    '        var isBase = Boolean(wit.isBaseline) || (wi === 0 && typeof wit.delta !== "number");',
    '        var isTot = Boolean(wit.isTotal);',
    '        var sV = 0, eV = wit.value, dV = 0;',
    '        if (isBase) { sV = 0; eV = wit.value; running = eV; dV = eV; }',
    '        else if (isTot) { sV = 0; eV = typeof wit.value === "number" ? wit.value : running; dV = eV; }',
    '        else {',
    '          dV = typeof wit.delta === "number" ? wit.delta : (wit.value - running);',
    '          sV = running; eV = running + dV; running = eV;',
    '        }',
    '        steps.push({ label: wit.label, sV: sV, eV: eV, dV: dV, isBase: isBase, isTot: isTot });',
    '        wfVals.push(eV);',
    '        if (!isBase && !isTot) wfVals.push(sV);',
    '      }',
    '      var wfRawMin = Math.min.apply(null, wfVals), wfRawMax = Math.max.apply(null, wfVals);',
    '      var wfSpan = (wfRawMax - wfRawMin) || Math.abs(wfRawMax) * 0.2 || 1;',
    '      var wfFloor = wfRawMin > 0 ? Math.max(0, wfRawMin - wfSpan * 0.35) : wfRawMin - wfSpan * 0.15;',
    '      var wfCeil = wfRawMax + wfSpan * 0.22;',
    '      var wW = 480, wH = 220, wPadL = 48, wPadR = 16, wPadT = 18, wPadB = 38;',
    '      var wPlotW = wW - wPadL - wPadR, wPlotH = wH - wPadT - wPadB;',
    '      var wyAt = function(v) { return wPadT + (1 - (v - wfFloor) / (wfCeil - wfFloor)) * wPlotH; };',
    '      var wKids = [];',
    '      wKids.push(svgEl("line", { x1: wPadL, y1: wPadT, x2: wPadL, y2: wH - wPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }));',
    '      wKids.push(svgEl("line", { x1: wPadL, y1: wH - wPadB, x2: wW - wPadR, y2: wH - wPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }));',
    '      var slotW = wPlotW / steps.length, bW = Math.min(38, slotW * 0.58);',
    '      for (var ws = 0; ws < steps.length; ws++) {',
    '        var stp = steps[ws];',
    '        var sx = wPadL + (ws + 0.5) * slotW - bW / 2;',
    '        var baseVal = (stp.isBase || stp.isTot) ? wfFloor : stp.sV;',
    '        var y1 = wyAt(baseVal), y2 = wyAt(stp.eV);',
    '        var rectY = Math.min(y1, y2), rectH = Math.max(2, Math.abs(y2 - y1));',
    '        var goodDelta = (chart.higherIsBetter !== false) ? stp.dV >= 0 : stp.dV <= 0;',
    '        var fill = stp.isBase ? "var(--ink-muted)" : (stp.isTot ? "var(--data-ours)" : (goodDelta ? "var(--data-ours)" : "var(--data-sota)"));',
    '        if (ws > 0) {',
    '          var prevY = wyAt(steps[ws - 1].eV);',
    '          var prevX = wPadL + (ws - 0.5) * slotW + bW / 2;',
    '          wKids.push(svgEl("line", { x1: prevX, y1: prevY, x2: sx, y2: prevY, stroke: "var(--border-strong)", "stroke-width": 1, "stroke-dasharray": "2 2" }));',
    '        }',
    '        wKids.push(svgEl("rect", { x: sx, y: rectY, width: bW, height: rectH, fill: fill }));',
    '        var lblTxt = (stp.isBase || stp.isTot) ? fmtNum(stp.eV, 2) : ((stp.dV >= 0 ? "+" : "") + fmtNum(stp.dV, 2));',
    '        wKids.push(svgEl("text", { x: sx + bW / 2, y: rectY - 4, "text-anchor": "middle", fill: "var(--ink)", "font-size": 10, "font-family": "var(--font-mono)" }, lblTxt));',
    '        wKids.push(svgEl("text", { x: sx + bW / 2, y: wH - 14, "text-anchor": "middle", fill: "var(--ink-secondary)", "font-size": 9.8 }, String(stp.label || "").slice(0, 14)));',
    '      }',
    '      return el("div", { className: "insight-card", "data-insight-type": "waterfall" }, [',
    '        headNode,',
    '        svgEl("svg", { viewBox: "0 0 " + wW + " " + wH, style: "width:100%;height:auto;display:block;" }, wKids)',
    '      ]);',
    '    }',
    '',
    '    if (cType === "pareto" && items.length > 0) {',
    '      var pts = [];',
    '      for (var pi = 0; pi < items.length; pi++) {',
    '        var pit = items[pi];',
    '        var px = typeof pit.x === "number" ? pit.x : pi + 1;',
    '        var py = typeof pit.y === "number" ? pit.y : pit.value;',
    '        if (typeof px === "number" && isFinite(px) && typeof py === "number" && isFinite(py)) {',
    '          pts.push({ label: pit.label, x: px, y: py, xStd: pit.xStd || 0, yStd: pit.yStd || 0, isHighlight: Boolean(pit.isHighlight) });',
    '        }',
    '      }',
    '      if (pts.length === 0) return null;',
    '      var xLow = chart.xLowerIsBetter !== false, yHigh = chart.higherIsBetter !== false;',
    '      for (var aIdx = 0; aIdx < pts.length; aIdx++) {',
    '        var dom = false;',
    '        for (var bIdx = 0; bIdx < pts.length; bIdx++) {',
    '          if (aIdx === bIdx) continue;',
    '          var A = pts[aIdx], B = pts[bIdx];',
    '          var bBetterOrEqX = xLow ? B.x <= A.x : B.x >= A.x;',
    '          var bBetterOrEqY = yHigh ? B.y >= A.y : B.y <= A.y;',
    '          var bStrict = (xLow ? B.x < A.x : B.x > A.x) || (yHigh ? B.y > A.y : B.y < A.y);',
    '          if (bBetterOrEqX && bBetterOrEqY && bStrict) { dom = true; break; }',
    '        }',
    '        pts[aIdx].onFrontier = !dom;',
    '      }',
    '      var xs = pts.map(function(p) { return p.x; }), ys = pts.map(function(p) { return p.y; });',
    '      var xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);',
    '      var yMin = Math.min.apply(null, ys), yMax = Math.max.apply(null, ys);',
    '      var xSp = (xMax - xMin) || 1, ySp = (yMax - yMin) || 1;',
    '      xMin -= xSp * 0.14; xMax += xSp * 0.22; yMin -= ySp * 0.16; yMax += ySp * 0.18;',
    '      var pW = 480, pH = 228, pPadL = 50, pPadR = 20, pPadT = 16, pPadB = 34;',
    '      var pxAt = function(v) { return pPadL + ((v - xMin) / (xMax - xMin)) * (pW - pPadL - pPadR); };',
    '      var pyAt = function(v) { return pPadT + (1 - (v - yMin) / (yMax - yMin)) * (pH - pPadT - pPadB); };',
    '      var pKids = [',
    '        svgEl("line", { x1: pPadL, y1: pPadT, x2: pPadL, y2: pH - pPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }),',
    '        svgEl("line", { x1: pPadL, y1: pH - pPadB, x2: pW - pPadR, y2: pH - pPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }),',
    '        svgEl("text", { x: (pPadL + pW - pPadR) / 2, y: pH - 6, "text-anchor": "middle", fill: "var(--ink-muted)", "font-size": 10 }, (chart.xLabel || "Overhead") + (xLow ? " \\u2193" : " \\u2191"))',
    '      ];',
    '      var front = pts.filter(function(p) { return p.onFrontier; }).sort(function(a, b) { return a.x - b.x; });',
    '      if (front.length >= 1) {',
    '        var dParts = ["M" + pxAt(front[0].x).toFixed(1) + "," + pyAt(front[0].y).toFixed(1)];',
    '        for (var fi = 1; fi < front.length; fi++) {',
    '          dParts.push("L" + pxAt(front[fi].x).toFixed(1) + "," + pyAt(front[fi - 1].y).toFixed(1));',
    '          dParts.push("L" + pxAt(front[fi].x).toFixed(1) + "," + pyAt(front[fi].y).toFixed(1));',
    '        }',
    '        pKids.push(svgEl("path", { class: "pareto-frontier", d: dParts.join(" "), fill: "none", stroke: "var(--data-ours)", "stroke-width": 1.5, "stroke-dasharray": "5 3" }));',
    '      }',
    '      var usedLabelYs = [];',
    '      for (var pj = 0; pj < pts.length; pj++) {',
    '        var pt = pts[pj], cx = pxAt(pt.x), cy = pyAt(pt.y);',
    '        if (pt.xStd > 0) pKids.push(svgEl("line", { class: "error-whisker", x1: pxAt(pt.x - pt.xStd), y1: cy, x2: pxAt(pt.x + pt.xStd), y2: cy, stroke: "var(--ink-muted)", "stroke-width": 1 }));',
    '        if (pt.yStd > 0) pKids.push(svgEl("line", { class: "error-whisker", x1: cx, y1: pyAt(pt.y + pt.yStd), x2: cx, y2: pyAt(pt.y - pt.yStd), stroke: "var(--ink-muted)", "stroke-width": 1 }));',
    '        if (pt.isHighlight) {',
    '          pKids.push(svgEl("circle", { cx: cx, cy: cy, r: 6.5, fill: "none", stroke: "var(--data-ours)", "stroke-width": 1.2 }));',
    '          pKids.push(svgEl("circle", { cx: cx, cy: cy, r: 3.8, fill: "var(--data-ours)" }));',
    '        } else if (pt.onFrontier) {',
    '          pKids.push(svgEl("rect", { x: cx - 3.4, y: cy - 3.4, width: 6.8, height: 6.8, fill: "var(--data-sota)" }));',
    '        } else {',
    '          pKids.push(svgEl("circle", { cx: cx, cy: cy, r: 3.4, fill: "var(--surface)", stroke: "var(--data-pruned)", "stroke-width": 1.4 }));',
    '        }',
    '        var ly = cy - 7;',
    '        for (var uy = 0; uy < usedLabelYs.length; uy++) {',
    '          if (Math.abs(usedLabelYs[uy].x - cx) < 64 && Math.abs(usedLabelYs[uy].y - ly) < 11) ly = usedLabelYs[uy].y + 12;',
    '        }',
    '        usedLabelYs.push({ x: cx, y: ly });',
    '        pKids.push(svgEl("text", { x: cx + 6, y: ly, fill: pt.isHighlight ? "var(--ink)" : "var(--ink-secondary)", "font-size": 9.8, "font-weight": pt.isHighlight ? 600 : 400 }, String(pt.label || "").slice(0, 18)));',
    '      }',
    '      return el("div", { className: "insight-card", "data-insight-type": "pareto" }, [',
    '        headNode,',
    '        svgEl("svg", { viewBox: "0 0 " + pW + " " + pH, style: "width:100%;height:auto;display:block;" }, pKids)',
    '      ]);',
    '    }',
    '',
    '    if (cType === "line" && items.length > 0) {',
    '      var lVals = items.map(function(x) { return x.value; });',
    '      var lMin = Math.min.apply(null, lVals), lMax = Math.max.apply(null, lVals);',
    '      var lSp = (lMax - lMin) || 1; lMin -= lSp * 0.2; lMax += lSp * 0.2;',
    '      var lW = 460, lH = 180, lPadL = 46, lPadR = 20, lPadT = 16, lPadB = 30;',
    '      var lxAt = function(idx) { return items.length <= 1 ? (lPadL + lW - lPadR) / 2 : lPadL + (idx / (items.length - 1)) * (lW - lPadL - lPadR); };',
    '      var lyAt = function(v) { return lPadT + (1 - (v - lMin) / (lMax - lMin)) * (lH - lPadT - lPadB); };',
    '      var lKids = [',
    '        svgEl("line", { x1: lPadL, y1: lPadT, x2: lPadL, y2: lH - lPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }),',
    '        svgEl("line", { x1: lPadL, y1: lH - lPadB, x2: lW - lPadR, y2: lH - lPadB, stroke: "var(--ink-secondary)", "stroke-width": 1 }),',
    '        svgEl("polyline", { points: items.map(function(it, idx) { return lxAt(idx).toFixed(1) + "," + lyAt(it.value).toFixed(1); }).join(" "), fill: "none", stroke: "var(--data-ours)", "stroke-width": 1.8 })',
    '      ];',
    '      for (var li2 = 0; li2 < items.length; li2++) {',
    '        var lcx = lxAt(li2), lcy = lyAt(items[li2].value);',
    '        lKids.push(svgEl("circle", { cx: lcx, cy: lcy, r: 3.5, fill: "var(--data-ours)" }));',
    '        lKids.push(svgEl("text", { x: lcx, y: lcy - 6, "text-anchor": "middle", fill: "var(--ink)", "font-size": 10, "font-family": "var(--font-mono)" }, fmtNum(items[li2].value)));',
    '        lKids.push(svgEl("text", { x: lcx, y: lH - 10, "text-anchor": "middle", fill: "var(--ink-secondary)", "font-size": 10 }, String(items[li2].label || "").slice(0, 12)));',
    '      }',
    '      return el("div", { className: "insight-card", "data-insight-type": "line" }, [',
    '        headNode,',
    '        svgEl("svg", { viewBox: "0 0 " + lW + " " + lH, style: "width:100%;height:auto;display:block;" }, lKids)',
    '      ]);',
    '    }',
    '',
    '    if (items.length === 0) return null;',
    '    var vals = items.map(function(x) { return x.value + (typeof x.std === "number" ? x.std : 0); });',
    '    var maxV = Math.max.apply(null, vals);',
    '    var minV = Math.min(0, Math.min.apply(null, items.map(function(x) { return x.value; })));',
    '    var span = (maxV - minV) || 1;',
    '    var W = 470, H = Math.max(118, items.length * 28 + 24);',
    '    var padL = 148, padR = 82, padT = 10;',
    '    var trackW = W - padL - padR;',
    '    var kids = [svgEl("line", { x1: padL, y1: padT - 2, x2: padL, y2: H - 12, stroke: "var(--border-strong)", "stroke-width": 1 })];',
    '    for (var i = 0; i < items.length; i++) {',
    '      var it = items[i];',
    '      var y = padT + i * 27 + 11;',
    '      var headX = padL + Math.max(3, ((it.value - minV) / span) * trackW);',
    '      var hi = typeof it.isHighlight === "boolean" ? it.isHighlight : i === items.length - 1;',
    '      var col = hi ? "var(--data-ours)" : "var(--ink-muted)";',
    '      kids.push(svgEl("text", { x: padL - 8, y: y + 3.5, "text-anchor": "end", fill: hi ? "var(--ink)" : "var(--ink-secondary)", "font-size": 11, "font-weight": hi ? 600 : 400 }, String(it.label || "").slice(0, 22)));',
    '      kids.push(svgEl("line", { x1: padL, y1: y, x2: headX, y2: y, stroke: col, "stroke-width": hi ? 2 : 1.4 }));',
    '      if (typeof it.std === "number" && it.std > 0) {',
    '        var wx1 = padL + Math.max(0, ((it.value - it.std - minV) / span) * trackW);',
    '        var wx2 = padL + Math.min(trackW + 8, ((it.value + it.std - minV) / span) * trackW);',
    '        kids.push(svgEl("line", { class: "error-whisker", x1: wx1, y1: y, x2: wx2, y2: y, stroke: "var(--ink)", "stroke-width": 1 }));',
    '      }',
    '      kids.push(svgEl("circle", { cx: headX, cy: y, r: hi ? 4.3 : 3.4, fill: col }));',
    '      var valLbl = fmtNum(it.value) + (typeof it.std === "number" && it.std > 0 ? " \\u00b1 " + fmtNum(it.std) : "");',
    '      kids.push(svgEl("text", { x: W - 6, y: y + 3.5, "text-anchor": "end", fill: "var(--ink)", "font-size": 10.5, "font-family": "var(--font-mono)" }, valLbl));',
    '    }',
    '    return el("div", { className: "insight-card", "data-insight-type": "lollipop" }, [',
    '      headNode,',
    '      svgEl("svg", { viewBox: "0 0 " + W + " " + H, style: "width:100%;height:auto;display:block;" }, kids)',
    '    ]);',
    '  }',
    '',
    '  function renderInteractiveTableCard(table, topicId) {',
    '    var sortKey = topicId + ":" + table.id;',
    '    var sortState = UI.tableSort[sortKey] || { col: -1, asc: false };',
    '    var meta = computeTableColumnRanks(table);',
    '    var rows = table.rows.slice();',
    '    if (sortState.col >= 0 && sortState.col < table.headers.length) {',
    '      var sc = sortState.col;',
    '      rows.sort(function(ra, rb) {',
    '        var na = parseLeadingNumeric(ra[sc]), nb = parseLeadingNumeric(rb[sc]);',
    '        if (na !== null && nb !== null) return sortState.asc ? na - nb : nb - na;',
    '        return sortState.asc ? String(ra[sc] || "").localeCompare(String(rb[sc] || "")) : String(rb[sc] || "").localeCompare(String(ra[sc] || ""));',
    '      });',
    '    }',
    '    var workingTable = { headers: table.headers, rows: rows, columnDirections: table.columnDirections };',
    '    var ths = table.headers.map(function(h, idx) {',
    '      var arrow = sortState.col === idx ? (sortState.asc ? " \\u25b2" : " \\u25bc") : "";',
    '      return el("th", {',
    '        className: idx > 0 && meta[idx] && meta[idx].isNumeric ? "num-col" : "",',
    '        text: h + arrow,',
    '        onclick: function() {',
    '          if (sortState.col === idx) UI.tableSort[sortKey] = { col: idx, asc: !sortState.asc };',
    '          else UI.tableSort[sortKey] = { col: idx, asc: meta[idx] && meta[idx].direction === "lower" };',
    '          renderAll();',
    '        }',
    '      });',
    '    });',
    '    var trs = rows.map(function(r) {',
    '      var tds = table.headers.map(function(_, cIdx) {',
    '        var val = r[cIdx] !== undefined ? r[cIdx] : "";',
    '        var nv = parseLeadingNumeric(val);',
    '        var cm = meta[cIdx];',
    '        var cls = [];',
    '        if (cIdx > 0 && cm && cm.isNumeric) cls.push("num-col");',
    '        if (nv !== null && cm && cm.best !== null && nv === cm.best) cls.push("rank-best");',
    '        else if (nv !== null && cm && cm.second !== null && nv === cm.second) cls.push("rank-second");',
    '        var tdKids = [String(val || "—")];',
    '        if (cIdx > 0 && cm && cm.isNumeric && cm.direction !== "none" && nv !== null && nv !== 0 && cm.min !== null && cm.max !== null) {',
    '          var cSpan = cm.max - cm.min;',
    '          var norm = cSpan > 0 ? (cm.direction === "lower" ? (cm.max - nv) / cSpan : (nv - cm.min) / cSpan) : 0.5;',
    '          var wPct = Math.round(10 + Math.max(0, Math.min(1, norm)) * 62);',
    '          tdKids.push(el("span", { className: "cell-microbar", style: "width:" + wPct + "%;", "aria-hidden": "true" }));',
    '        }',
    '        return el("td", { className: cls.join(" ") }, tdKids);',
    '      });',
    '      return el("tr", {}, tds);',
    '    });',
    '',
    '    return el("div", { className: "table-card" }, [',
    '      el("div", { className: "table-head-bar" }, [',
    '        el("div", {}, [',
    '          el("strong", { style: "font-family:var(--font-serif);font-size:15px;", text: tr(table.titleZh, table.titleEn) }),',
    '          el("span", { className: "num", style: "font-size:11.5px;color:var(--ink-muted);margin-left:8px;", text: table.sourceRel })',
    '        ]),',
    '        el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:6px;" }, [',
    '          el("div", { className: "seg-switch" }, [',
    '            el("button", {',
    '              type: "button",',
    '              className: "seg-opt" + (UI.latexMode === "single" ? " active" : ""),',
    '              "data-latex-mode": "single",',
    '              text: "a \\u00b1 b",',
    '              onclick: function() { UI.latexMode = "single"; persistUiPrefs(); syncHashFromState(true); renderAll(); }',
    '            }),',
    '            el("button", {',
    '              type: "button",',
    '              className: "seg-opt" + (UI.latexMode === "multirow" ? " active" : ""),',
    '              "data-latex-mode": "multirow",',
    '              text: "Mean / Std",',
    '              onclick: function() { UI.latexMode = "multirow"; persistUiPrefs(); syncHashFromState(true); renderAll(); }',
    '            })',
    '          ]),',
    '          el("button", {',
    '            type: "button",',
    '            className: "btn",',
    '            "data-action": "copy-table-latex",',
    '            text: tr("复制 Booktabs LaTeX", "Copy Booktabs LaTeX"),',
    '            onclick: function() { copyTextToClipboard(convertTableToLatexTabular(workingTable, { mode: UI.latexMode }), "LaTeX (" + UI.latexMode + ")"); }',
    '          }),',
    '          el("button", { type: "button", className: "btn", text: "Markdown", onclick: function() { copyTextToClipboard(convertTableToMarkdown(workingTable), "Markdown (" + table.id + ")"); } }),',
    '          el("button", { type: "button", className: "btn", text: "CSV", onclick: function() { copyTextToClipboard(convertTableToCsv(workingTable), "CSV (" + table.id + ")"); } })',
    '        ])',
    '      ]),',
    '      el("div", { className: "table-wrap" }, [',
    '        el("table", { className: "acad-table" }, [el("thead", {}, [el("tr", {}, ths)]), el("tbody", {}, trs)])',
    '      ])',
    '    ]);',
    '  }',
    '',
    '  function renderLayer3PaperKit(shell, topic) {',
    '    var pk = topic.paperKit;',
    '    if (!pk) return;',
    '    var kids = [',
    '      el("div", { className: "layer-header" }, [',
    '        el("div", {}, [',
    '          el("div", { className: "layer-tag", text: tr("LAYER 3 · 出版级论文图表与三线表提取台", "LAYER 3 · PUBLICATION FIGURES, BOOKTABS TABLES & REPRO KIT") }),',
    '          el("h2", { className: "layer-title", text: tr("Booktabs 学术三线表 (单双行 LaTeX)、四图型因果洞察与审图灯箱", "Booktabs Tables, 4-Archetype Domain Insights & Figure Inspector") })',
    '        ]),',
    '        el("span", { className: "badge badge-pos num", text: pk.relDir })',
    '      ])',
    '    ];',
    '    if (topic.pruningReport || topic.claimAblationSummary) {',
    '      var rigPills = [];',
    '      if (topic.pruningReport) {',
    '        var pr = topic.pruningReport;',
    '        var prunedCnt = Array.isArray(pr.prunedComponents) ? pr.prunedComponents.length : 0;',
    '        rigPills.push(el("span", { className: "badge badge-pos num", text: tr("写论文前全组件剪枝 · 优选分支 " + (pr.recommendedBranchId || "Full") + " · 剔除冗余 " + prunedCnt + " 项", "Pre-Paper Pruning · Best Branch " + (pr.recommendedBranchId || "Full") + " · Pruned " + prunedCnt) }));',
    '      }',
    '      if (topic.claimAblationSummary) {',
    '        var ca = topic.claimAblationSummary;',
    '        rigPills.push(el("span", { className: "badge num", text: tr("创新点消融对齐 " + (ca.coveredClaimsCount || 0) + "/" + (ca.totalClaims || 0) + " · 变体 " + (ca.totalVariants || 0) + " 组", "Claim Ablation " + (ca.coveredClaimsCount || 0) + "/" + (ca.totalClaims || 0) + " · " + (ca.totalVariants || 0) + " Variants") }));',
    '      }',
    '      kids.push(el("div", { style: "display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px;" }, rigPills));',
    '    }',
    '    if (pk.domainInsights) {',
    '      var di = pk.domainInsights;',
    '      var hlNodes = (di.highlights || []).map(function(h) {',
    '        return el("div", { className: "pillar-col" }, [',
    '          h.title || h.metric ? el("div", { className: "pillar-title", text: (h.title || "") + (h.metric ? " · " + h.metric : "") }) : null,',
    '          el("p", { className: "pillar-body", text: h.detail })',
    '        ]);',
    '      });',
    '      var chartNodes = (di.charts || []).map(renderInsightChartSvg).filter(Boolean);',
    '      kids.push(el("div", { style: "margin-bottom:20px;" }, [',
    '        el("div", { style: "font-family:var(--font-serif);font-size:15px;font-weight:600;margin-bottom:4px;", text: tr("学科专属定量剖析 (4 类原生矢量图型)", "Domain Quantitative Breakdown (4 Native Vector Archetypes)") }),',
    '        di.summary ? el("p", { style: "margin:0 0 10px;color:var(--ink-secondary);font-size:13px;", text: di.summary }) : null,',
    '        hlNodes.length > 0 ? el("div", { className: "pillars-grid", style: "margin-bottom:12px;" }, hlNodes) : null,',
    '        chartNodes.length > 0 ? el("div", { className: "insights-grid" }, chartNodes) : null',
    '      ]));',
    '    }',
    '    if (Array.isArray(pk.tables)) {',
    '      for (var t = 0; t < pk.tables.length; t++) kids.push(renderInteractiveTableCard(pk.tables[t], topic.topicId));',
    '    }',
    '    if (Array.isArray(pk.figures) && pk.figures.length > 0) {',
    '      var figCards = pk.figures.map(function(fg, fIdx) {',
    '        var fmtKeys = fg.formats ? Object.keys(fg.formats) : [fg.ext];',
    '        return el("div", { className: "figure-card" }, [',
    '          el("div", { className: "figure-mat-thumb" }, [',
    '            el("img", { src: fg.dataUri, alt: fg.title || fg.fileName, onclick: function() { openLightbox(fg, fIdx, pk.figures); } })',
    '          ]),',
    '          el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;" }, [',
    '            el("span", { className: "num", style: "font-size:12px;font-weight:600;", text: fg.figureId || fg.fileName }),',
    '            el("div", { style: "display:flex;gap:4px;align-items:center;" }, [',
    '              fg.artVerdict && fg.artVerdict !== "UNREVIEWED" ? el("span", { className: statusBadgeClass(fg.artVerdict), text: fg.artVerdict }) : null,',
    '              el("span", { className: "badge num", text: fmtKeys.map(function(x) { return "." + x; }).join(" ") })',
    '            ])',
    '          ]),',
    '          fg.caption && fg.caption.boldLeadTitle ? el("p", { style: "margin:0;font-size:12px;color:var(--ink-secondary);line-height:1.45;", text: fg.caption.boldLeadTitle }) : null',
    '        ]);',
    '      });',
    '      kids.push(el("div", { style: "margin-bottom:18px;" }, [',
    '        el("h3", { style: "font-family:var(--font-serif);font-size:15px;margin:0 0 8px;", text: tr("出版级图表画廊 (点击进入审图灯箱：黑白灰度打印核验 / 多格式下载 / Nature 题注复制)", "Publication Figures Gallery (Click for B&W Print Check Lightbox & Nature \\caption)") }),',
    '        el("div", { className: "figures-grid" }, figCards)',
    '      ]));',
    '    }',
    '    var assetPanels = [];',
    '    if (pk.draftPreview) {',
    '      assetPanels.push(el("div", { className: "panel" }, [',
    '        el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;" }, [',
    '          el("strong", { text: tr("核心方法与实验两章手稿 (method_and_experiments_draft.md)", "Core 2-Chapter Manuscript Draft") }),',
    '          el("button", { type: "button", className: "btn", text: tr("复制全文", "Copy Draft"), onclick: function() { copyTextToClipboard(pk.draftPreview, "method_and_experiments_draft.md"); } })',
    '        ]),',
    '        el("details", { className: "doc-drawer" }, [el("summary", { text: tr("展开阅读全文", "Expand Draft") }), el("pre", { className: "pre-clean", text: pk.draftPreview })])',
    '      ]));',
    '    }',
    '    if (pk.manifestPreview) {',
    '      assetPanels.push(el("div", { className: "panel" }, [',
    '        el("strong", { text: tr("主张—原始证据审计映射单 (MANIFEST.md)", "Claim-to-Evidence Audit Manifest (MANIFEST.md)") }),',
    '        el("details", { className: "doc-drawer" }, [el("summary", { text: tr("展开核对路径映射", "Expand Manifest") }), el("pre", { className: "pre-clean", text: pk.manifestPreview })])',
    '      ]));',
    '    }',
    '    if (pk.refsBibText) {',
    '      assetPanels.push(el("div", { className: "panel" }, [',
    '        el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;" }, [',
    '          el("strong", { text: tr("已核验 BibTeX 参考文献库 (refs.bib · " + pk.bibEntries.length + " 篇)", "Verified BibTeX References (refs.bib · " + pk.bibEntries.length + ")") }),',
    '          el("button", { type: "button", className: "btn", text: tr("复制 BibTeX", "Copy BibTeX"), onclick: function() { copyTextToClipboard(pk.refsBibText, "refs.bib"); } })',
    '        ]),',
    '        el("details", { className: "doc-drawer" }, [el("summary", { text: tr("展开预览 BibTeX", "Expand BibTeX") }), el("pre", { className: "pre-clean", text: pk.refsBibText })])',
    '      ]));',
    '    }',
    '    var reproCmd = pk.reproduceCommands && (pk.reproduceCommands.sh || pk.reproduceCommands.ps1);',
    '    if (reproCmd) {',
    '      assetPanels.push(el("div", { className: "panel" }, [',
    '        el("div", { style: "display:flex;align-items:center;justify-content:space-between;gap:8px;" }, [',
    '          el("strong", { text: tr("洁净室一键复跑命令锚点 (code/reproduce.sh)", "Clean-Room Reproduction Command") }),',
    '          el("button", { type: "button", className: "btn", text: tr("复制命令", "Copy Repro Script"), onclick: function() { copyTextToClipboard(reproCmd, "reproduce command"); } })',
    '        ]),',
    '        el("pre", { className: "pre-clean", text: reproCmd })',
    '      ]));',
    '    }',
    '    if (assetPanels.length > 0) kids.push(el("div", { style: "display:grid;grid-template-columns:1fr;gap:12px;" }, assetPanels));',
    '    shell.appendChild(el("section", { className: "layer-section", id: "layer-3-paperkit" }, kids));',
    '  }',
    '',
    '  function buildLatexFigureEnvironment(fg) {',
    '    var figId = fg.figureId || String(fg.fileName || "fig1").replace(/\\.[a-z0-9]+$/i, "");',
    '    var widthExpr = fg.widthPreset === "double" || fg.widthMm >= 160 ? BS + "textwidth" : BS + "columnwidth";',
    '    var capLine = (fg.caption && fg.caption.latex)',
    '      ? fg.caption.latex',
    '      : (BS + "caption{" + BS + "textbf{" + escapeLatexCell(fg.title || figId) + ".}" + BS + "label{fig:" + figId + "}}");',
    '    return [',
    '      BS + "begin{figure}[t]",',
    '      "  " + BS + "centering",',
    '      "  " + BS + "includegraphics[width=" + widthExpr + "]{figures/" + figId + ".pdf}",',
    '      "  " + capLine,',
    '      BS + "end{figure}"',
    '    ].join("\\n");',
    '  }',
    '',
    '  function closeLightbox() {',
    '    LB_STATE.open = false;',
    '    var lb = document.getElementById("portal-lightbox");',
    '    if (lb) lb.classList.remove("open");',
    '  }',
    '',
    '  function renderLightboxContents() {',
    '    var lb = document.getElementById("portal-lightbox");',
    '    if (!lb || !LB_STATE.open || !LB_STATE.list.length) return;',
    '    var fg = LB_STATE.list[LB_STATE.index] || LB_STATE.list[0];',
    '    var useRealGray = Boolean(LB_STATE.bw && fg.grayDataUri);',
    '    var useCssGray = Boolean(LB_STATE.bw && !fg.grayDataUri);',
    '    var activeSrc = useRealGray ? fg.grayDataUri : fg.dataUri;',
    '    var fmtOrder = ["svg", "pdf", "png"];',
    '    var fmtBtns = [];',
    '    for (var fi = 0; fi < fmtOrder.length; fi++) {',
    '      var ext = fmtOrder[fi];',
    '      var fInfo = fg.formats && fg.formats[ext];',
    '      if (!fInfo) continue;',
    '      (function(eName, info) {',
    '        if (info.dataUri) {',
    '          fmtBtns.push(el("a", { className: "btn num", href: info.dataUri, download: info.fileName || ((fg.figureId || "figure") + "." + eName), text: "." + eName }));',
    '        } else if (info.relPath) {',
    '          fmtBtns.push(el("button", { type: "button", className: "btn num", text: "." + eName + " (" + tr("复制路径", "Copy Path") + ")", onclick: function() { copyTextToClipboard(info.relPath, info.relPath); } }));',
    '        }',
    '      })(ext, fInfo);',
    '    }',
    '    if (fmtBtns.length === 0 && fg.dataUri) {',
    '      fmtBtns.push(el("a", { className: "btn num", href: fg.dataUri, download: fg.fileName, text: "." + (fg.ext || "svg") }));',
    '    }',
    '    var plainCap = (fg.caption && fg.caption.plainText) || (fg.caption && fg.caption.boldLeadTitle) || fg.title || fg.fileName;',
    '    lb.replaceChildren(el("div", { className: "lightbox-inner" }, [',
    '      el("div", { style: "display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;" }, [',
    '        el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:8px;" }, [',
    '          el("strong", { className: "num", text: fg.figureId || fg.fileName }),',
    '          fg.artVerdict ? el("span", { className: statusBadgeClass(fg.artVerdict), text: "ART_VERDICT: " + fg.artVerdict }) : null,',
    '          fg.widthMm ? el("span", { className: "badge num", text: fg.widthMm + " mm · " + (fg.widthPreset || "single") }) : null',
    '        ]),',
    '        el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:6px;" }, [',
    '          el("button", {',
    '            type: "button",',
    '            className: "btn" + (LB_STATE.bw ? " btn-active" : ""),',
    '            "data-action": "toggle-bw-check",',
    '            text: LB_STATE.bw ? tr("退出黑白打印核验 (B&W ON)", "B&W Print Check: ON") : tr("黑白打印核验 (B&W Print Check)", "B&W Print Check"),',
    '            onclick: function() { LB_STATE.bw = !LB_STATE.bw; renderLightboxContents(); }',
    '          }),',
    '          LB_STATE.list.length > 1 ? el("button", { type: "button", className: "btn", text: "\\u2190", onclick: function() { LB_STATE.index = (LB_STATE.index - 1 + LB_STATE.list.length) % LB_STATE.list.length; renderLightboxContents(); } }) : null,',
    '          LB_STATE.list.length > 1 ? el("button", { type: "button", className: "btn", text: "\\u2192", onclick: function() { LB_STATE.index = (LB_STATE.index + 1) % LB_STATE.list.length; renderLightboxContents(); } }) : null,',
    '          el("button", { type: "button", className: "btn", "data-action": "close-lightbox", text: tr("关闭 (Esc)", "Close (Esc)"), onclick: closeLightbox })',
    '        ])',
    '      ]),',
    '      el("div", {',
    '        className: "lightbox-print-mat" + (useCssGray ? " is-bw-fallback" : ""),',
    '        style: useCssGray ? "filter:grayscale(100%);" : ""',
    '      }, [el("img", { src: activeSrc, alt: fg.title || fg.fileName })]),',
    '      el("div", { style: "display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;" }, [',
    '        el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;" }, [el("span", { style: "font-size:11.5px;color:var(--ink-muted);", text: tr("多格式源文件：", "Source formats:") })].concat(fmtBtns)),',
    '        el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;" }, [',
    '          el("button", { type: "button", className: "btn", text: tr("复制纯文本题注", "Copy Plain Caption"), onclick: function() { copyTextToClipboard(plainCap, "Figure caption"); } }),',
    '          el("button", { type: "button", className: "btn", "data-action": "copy-latex-caption", text: tr("复制 Nature LaTeX figure", "Copy LaTeX \\\\caption{}"), onclick: function() { copyTextToClipboard(buildLatexFigureEnvironment(fg), "LaTeX figure"); } })',
    '        ])',
    '      ]),',
    '      el("div", { className: "lightbox-caption-box", text: plainCap })',
    '    ]));',
    '  }',
    '',
    '  function openLightbox(fg, idx, allList) {',
    '    LB_STATE.list = Array.isArray(allList) && allList.length > 0 ? allList : [fg];',
    '    LB_STATE.index = typeof idx === "number" ? idx : 0;',
    '    LB_STATE.bw = false;',
    '    LB_STATE.open = true;',
    '    var lb = document.getElementById("portal-lightbox");',
    '    if (!lb) return;',
    '    renderLightboxContents();',
    '    lb.classList.add("open");',
    '  }',
    '',
    '  document.addEventListener("keydown", function(ev) {',
    '    if (ev && ev.key === "Escape" && !LB_STATE.open && typeof HERO_UI !== "undefined" && HERO_UI.pinnedModuleId) {',
    '      HERO_UI.pinnedModuleId = ""; UI.heroMod = ""; syncHashFromState(true); renderAll(); return;',
    '    }',
    '    if (!LB_STATE.open) return;',
    '    var key = ev && ev.key;',
    '    if (key === "Escape") closeLightbox();',
    '    else if (key === "ArrowLeft" && LB_STATE.list.length > 1) { LB_STATE.index = (LB_STATE.index - 1 + LB_STATE.list.length) % LB_STATE.list.length; renderLightboxContents(); }',
    '    else if (key === "ArrowRight" && LB_STATE.list.length > 1) { LB_STATE.index = (LB_STATE.index + 1) % LB_STATE.list.length; renderLightboxContents(); }',
    '  });',
    '',
  buildHeroStudioClientScriptChunk(),
  '  function renderAll() {',
  '    document.documentElement.setAttribute("data-theme", UI.theme);',
  '    document.documentElement.setAttribute("lang", UI.lang === "en" ? "en" : "zh-CN");',
  '    var root = document.getElementById("portal-app");',
  '    if (!root) return;',
  '    root.replaceChildren();',
  '    var topic = getCurrentTopic();',
  '    renderHeaderAndTopicBar(root, topic);',
  '    var shell = el("main", { className: "shell" });',
  '    renderPortfolioOverviewMatrix(shell);',
  '    renderLayer1Advisor(shell, topic);',
  '    renderLayer1_5HeroStudio(shell, topic);',
  '    renderLayer2Explorer(shell, topic);',
  '    renderLayer3PaperKit(shell, topic);',
  '    root.appendChild(shell);',
  '  }',
    '',
    '  applyHashToState();',
    '  window.addEventListener("hashchange", function() { applyHashToState(); renderAll(); });',
    '  renderAll();',
    '})();',
  ].join('\n');
}

export function renderPortalHtml(dataset, { mode = 'portal', focusTopic = '', workspaceId = '' } = {}) {
  const safeDataset = isPlainObject(dataset) ? { ...dataset } : { topics: [] };
  if (mode === 'topic' && safeDataset.topics?.length === 1) {
    safeDataset.isolatedSingleTopic = true;
  }
  if (focusTopic && Array.isArray(safeDataset.topics) && safeDataset.topics.some((t) => t.topicId === focusTopic)) {
    safeDataset.defaultTopicId = focusTopic;
  }

  const rawTitle =
    safeDataset.isolatedSingleTopic && safeDataset.topics?.[0]
      ? `${safeDataset.topics[0].topicId} · ${safeDataset.topics[0].title} — Eureka Experiment Explorer`
      : `${safeDataset.project?.title || 'Eureka Research Project'} — Experiment Portal`;

  const esc = escapeHtmlText;
  const safeTitle = esc(scrubPortalText(rawTitle, 180));
  const cleanWsId = /^[a-f0-9]{16}$/i.test(String(workspaceId || '')) ? String(workspaceId).toLowerCase() : '';
  const serializedJson = safeSerializeJsonForHtmlScript(safeDataset);

  const primaryTopic =
    Array.isArray(safeDataset.topics) && safeDataset.topics.length > 0
      ? safeDataset.topics.find((t) => t.topicId === safeDataset.defaultTopicId) || safeDataset.topics[0]
      : null;
  const noscriptAdvisor =
    primaryTopic && isPlainObject(primaryTopic.explorationAdvisor) ? primaryTopic.explorationAdvisor : null;
  const nsMode = primaryTopic?.thinkingMode === 'lite' ? 'lite' : primaryTopic?.thinkingMode === 'ultra' ? 'ultra' : 'standard';
  const nsModeBadgeCls =
    nsMode === 'ultra' ? 'badge-thinking-ultra' : nsMode === 'lite' ? 'badge-thinking-lite' : 'badge-thinking-standard';
  const nsModeBadgeLabel = nsMode === 'ultra' ? 'ULTRA' : nsMode === 'lite' ? 'LITE' : 'STANDARD';
  const nsRadar = primaryTopic && isPlainObject(primaryTopic.sixBridgeRadar) ? primaryTopic.sixBridgeRadar : null;
  const nsConn = nsRadar ? Math.max(0, Math.min(6, Number(nsRadar.connectedCount || 0))) : 0;
  const nsPct = Math.round((nsConn / 6) * 100);
  const nsUltra = primaryTopic && isPlainObject(primaryTopic.ultraTransfer) ? primaryTopic.ultraTransfer : null;
  const nsBrain = primaryTopic && isPlainObject(primaryTopic.brainstorm) ? primaryTopic.brainstorm : null;
  const nsRadarHtml = nsRadar
    ? [
        '<div class="six-bridge-box">',
        `<div class="advisor-nav-head"><span class="advisor-nav-title">六座证据桥系统完备性雷达</span><span class="badge ${nsModeBadgeCls}">${nsModeBadgeLabel}</span><span class="badge num">${nsConn} / 6 Bridges</span></div>`,
        `<div class="bridge-progress-track" role="progressbar"><div class="bridge-progress-fill" style="width:${nsPct}%;"></div></div>`,
        `<div class="bridges-grid">${(Array.isArray(nsRadar.bridges) ? nsRadar.bridges : [])
          .map((b) => `<div class="bridge-chip${b.verified ? ' bridge-verified' : ''}"><span class="num">${esc(scrubPortalText(b.id || '', 8))}</span> ${esc(scrubPortalText(b.title || '', 80))} (${esc(scrubPortalText(b.code || '', 24))})</div>`)
          .join('')}</div>`,
        '</div>',
      ].join('')
    : '';
  const nsUltraDevHtml = nsUltra && Array.isArray(nsUltra.survivingRoutes)
    ? nsUltra.survivingRoutes
        .map((sr) => {
          const dev = scrubPortalText(sr?.microProbe?.theoryDeviationNote || sr?.assumptionDeviations || '', 360);
          return dev ? `<p class="advisor-axis-body reality-deviation-note">理论与现实偏差实录 [${esc(scrubPortalText(sr?.candidateId || 'U1', 24))}]：${esc(dev)}</p>` : '';
        })
        .filter(Boolean)
        .join('')
    : '';
  const nsIdeationHtml =
    nsUltra || nsBrain
      ? `<div class="ideation-box">${
          nsUltra
            ? `<p class="advisor-rationale">${esc(scrubPortalText(nsUltra.structuralProblem || '', 360))}</p>${nsUltraDevHtml}<div class="salvage-pre">${esc(scrubPortalText(nsUltra.salvageBoxMarkdown || '', 900))}</div>`
            : `<p class="advisor-rationale">${esc(scrubPortalText(nsBrain.summary || '', 300))}</p><div class="salvage-pre">${esc(scrubPortalText(nsBrain.salvageBoxMarkdown || '', 900))}</div>`
        }</div>`
      : '';
  const noscriptBlock = noscriptAdvisor
    ? [
        '<noscript><section class="shell">',
        nsRadarHtml,
        nsIdeationHtml,
        '<div class="advisor-nav-box">',
        '<div class="advisor-nav-head">',
        '<span class="advisor-nav-title">纵横探索导航 / Depth &times; Breadth Advisor</span>',
        `<span class="badge num">${esc(scrubPortalText(noscriptAdvisor.recommendedAxis || '', 64))}</span>`,
        '</div>',
        `<p class="advisor-rationale">${esc(scrubPortalText(noscriptAdvisor.rationaleZh || noscriptAdvisor.rationaleEn || '', 600))}</p>`,
        '<div class="advisor-axes-grid">',
        `<div class="advisor-axis-card"><div class="advisor-axis-head"><span>AXIS I &middot; 纵向方法自迭代</span></div><p class="advisor-axis-body">${esc(
          scrubPortalText(noscriptAdvisor.verticalPlanZh || noscriptAdvisor.verticalPlanEn || '', 600)
        )}</p></div>`,
        `<div class="advisor-axis-card"><div class="advisor-axis-head"><span>AXIS II &middot; 横向课题拓展</span></div><p class="advisor-axis-body">${esc(
          scrubPortalText(noscriptAdvisor.horizontalPlanZh || noscriptAdvisor.horizontalPlanEn || '', 600)
        )}</p></div>`,
        '</div></div></section></noscript>',
      ].join('')
    : nsRadarHtml || nsIdeationHtml
      ? `<noscript><section class="shell">${nsRadarHtml}${nsIdeationHtml}</section></noscript>`
      : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN" data-theme="light">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex, nofollow, noarchive">',
    ...(cleanWsId ? [`<meta name="eureka-workspace-id" content="${cleanWsId}">`] : []),
    `<title>${safeTitle}</title>`,
    '<style>',
    buildInlinePortalStyles(),
    '</style>',
    '</head>',
    '<body>',
    `<div id="portal-app">${noscriptBlock}</div>`,
    '<div id="portal-svg-tooltip" class="svg-tooltip"></div>',
    '<div id="portal-lightbox" class="lightbox"></div>',
    '<div id="portal-toast" class="toast"></div>',
    `<script id="eureka-portal-data" type="application/json">${serializedJson}</script>`,
    '<script>',
    buildInlinePortalClientScript(),
    '</script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

// ============================================================================
// 3. Dual-Track Build & Clean-Room Web Publish (`buildProjectPortal`)
// ============================================================================

function writePortalGovernanceSealSafe(canonicalRoot, absFilePaths, env = process.env, slug = pluginSlug()) {
  try {
    const absRoot = path.resolve(canonicalRoot);
    const wsKey = process.platform === 'win32' ? absRoot.toLowerCase() : absRoot;
    const wsHash = crypto.createHash('sha256').update(wsKey, 'utf8').digest('hex').slice(0, 16);
    const sealsDir = path.join(resolveStateRootForEnv(env), 'guards', 'portal-seals');
    fs.mkdirSync(sealsDir, { recursive: true });
    const sealPath = path.join(sealsDir, `${wsHash}.json`);

    let filesMap = {};
    let dirsMap = {};
    const existingSt = safeLstat(sealPath);
    if (existingSt && !existingSt.isSymbolicLink() && existingSt.isFile()) {
      try {
        const prev = sanitizeParsedJson(JSON.parse(fs.readFileSync(sealPath, 'utf8')));
        if (isPlainObject(prev?.files)) filesMap = { ...prev.files };
        if (isPlainObject(prev?.dirs)) dirsMap = { ...prev.dirs };
      } catch {
        filesMap = {};
        dirsMap = {};
      }
    }

    const ctrlConfigRel = `.${slug}/portal-config.json`;
    const ctrlPortalPrefix = `.${slug}/portal/`;
    const ctrlPortalDir = `.${slug}/portal`;
    let mutated = false;

    for (const absFile of absFilePaths) {
      const lst = safeLstat(absFile);
      if (!lst || lst.isSymbolicLink() || !lst.isFile()) continue;
      const relPosix = path.relative(absRoot, absFile).replace(/\\/g, '/');
      if (!relPosix || relPosix.startsWith('..') || FORBIDDEN_OBJECT_KEYS.has(relPosix)) continue;
      if (relPosix !== ctrlConfigRel && !relPosix.startsWith(ctrlPortalPrefix)) continue;

      const sha256 = crypto.createHash('sha256').update(fs.readFileSync(absFile)).digest('hex');
      filesMap[relPosix] = sha256;

      const parts = relPosix.split('/');
      let curDir = '';
      for (let i = 0; i < parts.length - 1; i++) {
        curDir = curDir ? `${curDir}/${parts[i]}` : parts[i];
        if (
          !FORBIDDEN_OBJECT_KEYS.has(curDir) &&
          (curDir === ctrlPortalDir || curDir.startsWith(ctrlPortalPrefix))
        ) {
          dirsMap[curDir] = true;
        }
      }
      mutated = true;
    }

    if (mutated) {
      atomicWriteJson(sealPath, {
        schemaVersion: '2.6.0',
        updatedAt: new Date().toISOString(),
        files: filesMap,
        dirs: dirsMap,
      });
    }
  } catch {
    /* non-fatal portal seal sync */
  }
}

export function buildProjectPortal({
  cwd = process.cwd(),
  includeDeliverables = false,
  outExplorerPath = '',
  focusTopic = '',
  syncWeb = true,
  slug = pluginSlug(),
  env = process.env,
} = {}) {
  const canonicalRoot = resolveCanonicalProjectRoot(path.resolve(cwd || process.cwd()), slug);
  const fullDataset = collectProjectPortalDataset({
    cwd: canonicalRoot,
    focusTopic,
    includeAllTopics: true,
    slug,
    env,
  });

  const portalCfg = ensureProjectPortalConfig(canonicalRoot, {
    title: fullDataset.project?.title || '',
    topicIds: fullDataset.topicIds || [],
    slug,
    env,
  });

  const workspaceId = computePortalWorkspaceId(canonicalRoot);
  const effectiveFocus = focusTopic || fullDataset.defaultTopicId || fullDataset.topicIds?.[0] || 'T1';
  const multiTopicPortalHtml = renderPortalHtml(fullDataset, {
    mode: 'portal',
    focusTopic: effectiveFocus,
    workspaceId,
  });

  // Render strictly isolated single-topic pages (`includeAllTopics: false`) for `/topics/<T>/explore.html` & per-topic `paper-kit/results/explore.html`
  const isolatedHtmlByTopic = new Map();
  for (const tId of fullDataset.topicIds || []) {
    const isolatedDataset = collectProjectPortalDataset({
      cwd: canonicalRoot,
      focusTopic: tId,
      includeAllTopics: false,
      slug,
      env,
    });
    isolatedHtmlByTopic.set(
      tId,
      renderPortalHtml(isolatedDataset, {
        mode: 'topic',
        focusTopic: tId,
        workspaceId,
      })
    );
  }

  // Track 1 (Always): Control-plane live copies (`.eureka-research-swarm/portal/**`)
  const controlPortalDir = path.join(canonicalRoot, `.${slug}`, 'portal');
  const controlPortalIndexPath = path.join(controlPortalDir, 'index.html');
  atomicWriteTextNoSymlink(canonicalRoot, controlPortalIndexPath, multiTopicPortalHtml);

  const controlIsolatedPaths = {};
  for (const [tId, html] of isolatedHtmlByTopic.entries()) {
    const tOut = path.join(controlPortalDir, 'topics', tId, 'explore.html');
    atomicWriteTextNoSymlink(canonicalRoot, tOut, html);
    controlIsolatedPaths[tId] = tOut;
  }

  writePortalGovernanceSealSafe(
    canonicalRoot,
    [portalCfg.configPath, controlPortalIndexPath, ...Object.values(controlIsolatedPaths)],
    env,
    slug
  );

  // Track 2 (Deliverables phase / retroactive `portal build` ONLY — never touches `work/deliverables/**` during live round recording!)
  let deliverablePortalPath = null;
  const deliverableExplorerPaths = [];
  const writtenSet = new Set();
  const writeExplorerTarget = (targetAbs, topicToFocus) => {
    const normAbs = path.resolve(targetAbs);
    if (writtenSet.has(normAbs)) return;
    assertNoSymlinkChain(canonicalRoot, normAbs, 'SYMLINK_FORBIDDEN_IN_PORTAL');
    const focusId = topicToFocus || effectiveFocus;
    let explorerHtml = isolatedHtmlByTopic.get(focusId);
    if (!explorerHtml) {
      const isolatedFallback = collectProjectPortalDataset({
        cwd: canonicalRoot,
        focusTopic: focusId,
        includeAllTopics: false,
        slug,
        env,
      });
      explorerHtml = renderPortalHtml(isolatedFallback, {
        mode: 'topic',
        focusTopic: focusId,
        workspaceId,
      });
    }
    atomicWriteTextNoSymlink(canonicalRoot, normAbs, explorerHtml);
    writtenSet.add(normAbs);
    deliverableExplorerPaths.push(normAbs);
  };

  if (outExplorerPath && String(outExplorerPath).trim()) {
    const absOut = rebaseOntoProjectRoot(canonicalRoot, path.resolve(canonicalRoot, String(outExplorerPath).trim()));
    writeExplorerTarget(absOut, effectiveFocus);
  }

  if (includeDeliverables === true) {
    deliverablePortalPath = path.join(canonicalRoot, 'work', 'deliverables', 'portal', 'index.html');
    atomicWriteTextNoSymlink(canonicalRoot, deliverablePortalPath, multiTopicPortalHtml);

    const sharedPkDir = path.join(canonicalRoot, 'work', 'deliverables', 'paper-kit');
    const sharedPkSt = safeLstat(sharedPkDir);
    if (sharedPkSt && !sharedPkSt.isSymbolicLink() && sharedPkSt.isDirectory()) {
      let sharedTopic = effectiveFocus;
      const seriesPath = path.join(sharedPkDir, 'results', 'evolution_series.json');
      const serSt = safeLstat(seriesPath);
      if (serSt && !serSt.isSymbolicLink() && serSt.isFile()) {
        try {
          const serObj = sanitizeParsedJson(JSON.parse(fs.readFileSync(seriesPath, 'utf8')));
          if (typeof serObj?.topicId === 'string' && serObj.topicId.trim()) {
            sharedTopic = serObj.topicId.trim();
          }
        } catch {
          /* ignore */
        }
      }
      writeExplorerTarget(path.join(sharedPkDir, 'results', 'explore.html'), sharedTopic);
    }

    for (const tId of fullDataset.topicIds || []) {
      const perTopicPkDir = path.join(canonicalRoot, 'work', 'deliverables', tId, 'paper-kit');
      const ptSt = safeLstat(perTopicPkDir);
      if (ptSt && !ptSt.isSymbolicLink() && ptSt.isDirectory()) {
        writeExplorerTarget(path.join(perTopicPkDir, 'results', 'explore.html'), tId);
      }
    }
  }

  // Track 3 (Clean-room `webRoot` atomic sync when configured)
  let webSynced = false;
  let webProjectDir = null;
  const hostCfg = portalCfg.hostConfig;
  if (syncWeb !== false && hostCfg.enabled && hostCfg.webRoot) {
    const cleanWebRoot = ensureCleanRoomWebRootIndex(hostCfg.webRoot, slug);
    webProjectDir = path.join(cleanWebRoot, portalCfg.projectUrlKey);
    const existingWebIndex = path.join(webProjectDir, 'index.html');
    const existingSnippet = readHtmlHeadSnippetSafe(existingWebIndex);
    const existingOwnerWsId = extractPortalWorkspaceIdFromHtml(existingSnippet);
    if (existingOwnerWsId && existingOwnerWsId !== workspaceId) {
      throw makePortalError(
        'PORTAL_WEB_SLUG_COLLISION',
        `Refusing to overwrite webRoot directory "${webProjectDir}" owned by a different workspace (${existingOwnerWsId} != ${workspaceId}).`
      );
    }
    atomicWriteTextNoSymlink(cleanWebRoot, path.join(webProjectDir, 'robots.txt'), ROBOTS_TXT_DISALLOW_ALL, 'SYMLINK_FORBIDDEN_IN_WEB_ROOT');
    atomicWriteTextNoSymlink(cleanWebRoot, path.join(webProjectDir, 'index.html'), multiTopicPortalHtml, 'SYMLINK_FORBIDDEN_IN_WEB_ROOT');
    for (const [tId, singleHtml] of isolatedHtmlByTopic.entries()) {
      atomicWriteTextNoSymlink(
        cleanWebRoot,
        path.join(webProjectDir, 'topics', tId, 'explore.html'),
        singleHtml,
        'SYMLINK_FORBIDDEN_IN_WEB_ROOT'
      );
    }
    webSynced = true;
  }

  return {
    ok: true,
    canonicalRoot,
    topicIds: fullDataset.topicIds,
    defaultTopicId: effectiveFocus,
    projectSlug: portalCfg.projectSlug,
    tokenMode: portalCfg.tokenMode,
    projectUrlKey: portalCfg.projectUrlKey,
    portalUrl: portalCfg.urls.portalUrl,
    topicUrls: portalCfg.urls.topicUrls,
    isolatedTopicUrls: portalCfg.urls.isolatedTopicUrls,
    controlPortalPath: controlPortalIndexPath,
    controlIsolatedPaths,
    deliverablePortalPath,
    deliverableExplorerPaths,
    webSynced,
    webRoot: hostCfg.webRoot || null,
    webProjectDir,
  };
}

/**
 * Fail-safe non-intrusive live portal refresh wrapper (`never throws`).
 */
export function autoRefreshProjectPortalSafe(cwd = process.cwd(), opts = {}) {
  try {
    const slug = opts?.slug || pluginSlug();
    const canonicalRoot = resolveCanonicalProjectRoot(path.resolve(cwd || process.cwd()), slug);
    const projFile = path.join(canonicalRoot, `.${slug}`, 'project.json');
    const st = safeLstat(projFile);
    if (!st || st.isSymbolicLink() || !st.isFile()) {
      return null;
    }
    return buildProjectPortal({
      cwd: canonicalRoot,
      includeDeliverables: false,
      ...opts,
    });
  } catch {
    return null;
  }
}

export function getPortalStatus({ cwd = process.cwd(), slug = pluginSlug(), env = process.env } = {}) {
  const canonicalRoot = resolveCanonicalProjectRoot(path.resolve(cwd || process.cwd()), slug);
  const hostCfg = readPortalHostConfig({ env, slug });
  const projConfigPath = path.join(canonicalRoot, `.${slug}`, 'portal-config.json');
  const projJsonExists = Boolean(safeLstat(path.join(canonicalRoot, `.${slug}`, 'project.json'))?.isFile());
  const cfgSt = safeLstat(projConfigPath);
  if (cfgSt && (cfgSt.isSymbolicLink() || !cfgSt.isFile())) {
    throw makePortalError('CORRUPT_PORTAL_CONFIG', `portal-config.json ("${projConfigPath}") cannot be a symbolic link or non-file.`);
  }

  let projectCfg = null;
  if (projJsonExists || cfgSt?.isFile()) {
    const tIds = discoverWorkspaceTopicIdsQuick(canonicalRoot, slug);
    let storedCfg = null;
    if (cfgSt?.isFile()) {
      try {
        const parsed = sanitizeParsedJson(JSON.parse(fs.readFileSync(projConfigPath, 'utf8')));
        if (isPlainObject(parsed)) storedCfg = parsed;
      } catch (err) {
        throw makePortalError(
          'CORRUPT_PORTAL_CONFIG',
          `Invalid JSON in "${projConfigPath}": ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
    const validSlug =
      typeof storedCfg?.projectSlug === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(storedCfg.projectSlug)
        ? storedCfg.projectSlug
        : deriveProjectAsciiSlug(path.basename(canonicalRoot), canonicalRoot, false);
    const tokenMode = storedCfg?.tokenMode === 'off' ? 'off' : 'auto';
    const validToken =
      typeof storedCfg?.token === 'string' && /^[a-z0-9]{8}$/.test(storedCfg.token) ? storedCfg.token : '';
    const expectedUrlKey = tokenMode === 'off' ? validSlug : validToken ? `${validSlug}--${validToken}` : null;
    const projectUrlKey =
      expectedUrlKey && (!storedCfg?.projectUrlKey || storedCfg.projectUrlKey === expectedUrlKey)
        ? expectedUrlKey
        : expectedUrlKey;
    const urls = buildProjectPortalUrls(
      hostCfg.enabled && projectUrlKey ? hostCfg.baseUrl : '',
      projectUrlKey || '',
      tIds
    );
    projectCfg = {
      configured: Boolean(storedCfg && projectUrlKey),
      configPath: projConfigPath,
      projectSlug: validSlug,
      tokenMode,
      projectUrlKey,
      portalUrl: urls.portalUrl,
      topicUrls: urls.topicUrls,
      isolatedTopicUrls: urls.isolatedTopicUrls,
    };
  }

  const controlPortalPath = path.join(canonicalRoot, `.${slug}`, 'portal', 'index.html');
  const deliverablePortalPath = path.join(canonicalRoot, 'work', 'deliverables', 'portal', 'index.html');

  return {
    ok: true,
    canonicalRoot,
    host: hostCfg,
    project: projectCfg,
    files: {
      controlPortalExists: Boolean(safeLstat(controlPortalPath)?.isFile()),
      controlPortalPath,
      deliverablePortalExists: Boolean(safeLstat(deliverablePortalPath)?.isFile()),
      deliverablePortalPath,
      webPublishedExists:
        Boolean(hostCfg.webRoot && projectCfg?.projectUrlKey) &&
        Boolean(safeLstat(path.join(hostCfg.webRoot, projectCfg.projectUrlKey, 'index.html'))?.isFile()),
    },
  };
}

// ============================================================================
// 4. Hardened Read-Only Static HTTP Server (`startPortalHttpServer`)
// ============================================================================

const CONTENT_TYPES_BY_EXT = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
});

function setHardenedPortalHeaders(res, contentType = 'text/plain; charset=utf-8') {
  const isHtml = String(contentType || '').trim().toLowerCase().startsWith('text/html');
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Security-Policy', isHtml ? PORTAL_HTML_CSP_HEADER : PORTAL_ASSET_CSP_HEADER);
}

function sendErrorResponse(req, res, statusCode, message) {
  setHardenedPortalHeaders(res, 'text/plain; charset=utf-8');
  if (statusCode === 405) {
    res.setHeader('Allow', 'GET, HEAD');
  }
  const body = Buffer.from(`${statusCode} ${message}\n`, 'utf8');
  res.setHeader('Content-Length', body.length);
  res.writeHead(statusCode);
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

function isRealPathInside(realRoot, realCandidate) {
  const normRoot = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  const normCand = process.platform === 'win32' ? realCandidate.toLowerCase() : realCandidate;
  const rel = path.relative(normRoot, normCand);
  return Boolean(rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel) && !/^[a-zA-Z]:/.test(rel)));
}

export function startPortalHttpServer({
  webRoot = '',
  host = '127.0.0.1',
  port = 8788,
  prefix = '/r',
  slug = pluginSlug(),
  env = process.env,
} = {}) {
  const hostCfg = readPortalHostConfig({ env, slug });
  const rawRoot =
    String(webRoot || '').trim() ||
    hostCfg.webRoot ||
    path.join(resolveHomeForEnv(env), `.${slug}`, 'www');

  const safeWebRoot = ensureCleanRoomWebRootIndex(rawRoot, slug);
  const realWebRoot = fs.realpathSync(safeWebRoot);
  const normPrefix = normalizePortalPrefix(prefix !== undefined ? prefix : hostCfg.prefix || '/r');
  const numPort = Number(port);
  if (!Number.isInteger(numPort) || numPort < 0 || numPort > 65535) {
    throw makePortalError('INVALID_PORTAL_PORT', `--port must be an integer between 0 and 65535 (got "${port}").`);
  }
  const bindHost = String(host || '127.0.0.1').trim() || '127.0.0.1';

  const server = http.createServer((req, res) => {
    try {
      const method = String(req.method || '').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        return sendErrorResponse(req, res, 405, 'Method Not Allowed');
      }

      const rawUrl = String(req.url || '/');
      const qIdx = rawUrl.search(/[?#]/);
      const rawPathname = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;

      if (!rawPathname.startsWith('/') || rawPathname.includes('\0') || /%00/i.test(rawPathname)) {
        return sendErrorResponse(req, res, 400, 'Bad Request');
      }
      if (rawPathname.includes('\\') || /%5c/i.test(rawPathname) || /(?:^|\/)(?:\.\.|%2e%2e|%2e\.|\.%2e)(?:\/|$)/i.test(rawPathname)) {
        return sendErrorResponse(req, res, 403, 'Forbidden');
      }

      let decodedPath;
      try {
        decodedPath = decodeURIComponent(rawPathname);
      } catch {
        return sendErrorResponse(req, res, 400, 'Malformed URI');
      }
      if (decodedPath.includes('\0')) {
        return sendErrorResponse(req, res, 400, 'Bad Request');
      }
      if (decodedPath.includes('\\')) {
        return sendErrorResponse(req, res, 403, 'Forbidden');
      }

      const rawCheckSegs = decodedPath.split('/').filter(Boolean);
      if (rawCheckSegs.some((s) => s === '.' || s === '..')) {
        return sendErrorResponse(req, res, 403, 'Forbidden');
      }

      let subPath = '';
      if (decodedPath === '/robots.txt') {
        subPath = '/robots.txt';
      } else if (!normPrefix) {
        subPath = decodedPath;
      } else if (decodedPath === normPrefix || decodedPath === `${normPrefix}/`) {
        subPath = '/';
      } else if (decodedPath.startsWith(`${normPrefix}/`)) {
        subPath = decodedPath.slice(normPrefix.length);
      } else {
        return sendErrorResponse(req, res, 404, 'Not Found');
      }

      const segments = subPath.split('/').filter(Boolean);
      for (const seg of segments) {
        if (seg === '.' || seg === '..' || seg.startsWith('.') || hasWindowsAdsStream(seg)) {
          return sendErrorResponse(req, res, 403, 'Forbidden');
        }
      }

      // Walk segments strictly via `lstatSync` to block all symlinks & NTFS junctions (`403`)
      let curAbs = realWebRoot;
      for (const seg of segments) {
        curAbs = path.join(curAbs, seg);
        const st = safeLstat(curAbs);
        if (!st) {
          return sendErrorResponse(req, res, 404, 'Not Found');
        }
        if (st.isSymbolicLink()) {
          return sendErrorResponse(req, res, 403, 'Forbidden');
        }
      }

      const targetSt = safeLstat(curAbs);
      if (!targetSt) {
        return sendErrorResponse(req, res, 404, 'Not Found');
      }
      if (targetSt.isSymbolicLink()) {
        return sendErrorResponse(req, res, 403, 'Forbidden');
      }

      let fileToServe = curAbs;
      if (targetSt.isDirectory()) {
        // Strictly `autoindex off`: serve `index.html` ONLY if regular non-symlink file exists
        const indexCandidate = path.join(curAbs, 'index.html');
        const idxSt = safeLstat(indexCandidate);
        if (!idxSt) {
          return sendErrorResponse(req, res, 404, 'Not Found');
        }
        if (idxSt.isSymbolicLink()) {
          return sendErrorResponse(req, res, 403, 'Forbidden');
        }
        if (!idxSt.isFile()) {
          return sendErrorResponse(req, res, 404, 'Not Found');
        }
        fileToServe = indexCandidate;
      } else if (!targetSt.isFile()) {
        return sendErrorResponse(req, res, 404, 'Not Found');
      }

      let realFile;
      try {
        realFile = fs.realpathSync(fileToServe);
      } catch {
        return sendErrorResponse(req, res, 404, 'Not Found');
      }
      if (!isRealPathInside(realWebRoot, realFile)) {
        return sendErrorResponse(req, res, 403, 'Forbidden');
      }

      const ext = path.extname(realFile).toLowerCase();
      const contentType = Object.hasOwn(CONTENT_TYPES_BY_EXT, ext)
        ? CONTENT_TYPES_BY_EXT[ext]
        : 'application/octet-stream';
      const body = fs.readFileSync(realFile);

      setHardenedPortalHeaders(res, contentType);
      res.setHeader('Content-Length', body.length);
      res.writeHead(200);
      if (method === 'HEAD') res.end();
      else res.end(body);
    } catch (err) {
      void redactDiagnosticText(err instanceof Error ? err.message : String(err), 120);
      return sendErrorResponse(req, res, 500, 'Internal Server Error');
    }
  });

  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : numPort;
      const displayHost = bindHost.includes(':') && !bindHost.startsWith('[') ? `[${bindHost}]` : bindHost;
      resolve({
        ok: true,
        server,
        host: bindHost,
        port: actualPort,
        prefix: normPrefix || '/',
        webRoot: realWebRoot,
        baseUrl: `http://${displayHost}:${actualPort}${normPrefix}`,
        close: () =>
          new Promise((resClose) => {
            server.close(() => resClose());
          }),
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(numPort, bindHost);
  });
}

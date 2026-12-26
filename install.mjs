#!/usr/bin/env node
/**
 * Cross-Platform Multi-Host Installer & Health Doctor for Eureka Research Swarm (v2.8.0).
 *
 * Usage:
 *   node install.mjs                                   # Auto-detects installed CLIs/IDEs and configures all
 *   node install.mjs --workspace /path/to/project      # Configures workspace IDE & .agents shells
 *   node install.mjs --target claude,codex,gemini      # Configures explicit target hosts
 *   node install.mjs --target all                      # Configures all global host shells
 *   node install.mjs --doctor [--json]                 # Verifies runtime, hooks, MCP & host isolation
 *   node install.mjs --home /tmp/sandbox --dry-run     # Isolated sandbox / zero-mutation dry run
 */
import { spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  SUPPORTED_HOSTS,
  buildClaudeShellSpecs,
  buildCodexShellSpecs,
  buildCursorSpecs,
  buildGeminiExtensionSpecs,
  buildOpenCodeSpecs,
  buildRooSpecs,
  buildVscodeSpecs,
  buildWindsurfSpecs,
  copyTreeSync,
  linkOrCopyDir,
  mergeCodexConfigToml,
  mergeHooksJson,
  mergeRoomodesJson,
  readPluginMetadata,
  removePathForce,
  sanitizePlainObject,
  toPosixPath,
} from './scripts/host-adapters.mjs';
import { validatePlugin } from './scripts/validate-plugin.mjs';

const FORBIDDEN_ARG_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const REPO_ROOT = path.resolve(import.meta.dirname);
const PLUGIN_SRC = path.join(REPO_ROOT, 'plugin');

const HOST_ALIASES = Object.freeze({
  agy: 'antigravity',
  antigravity: 'antigravity',
  claude: 'claude',
  'claude-code': 'claude',
  codex: 'codex',
  'codex-cli': 'codex',
  gemini: 'gemini',
  'gemini-cli': 'gemini',
  cursor: 'cursor',
  agents: 'agents',
  '.agents': 'agents',
  vscode: 'vscode',
  'vscode-copilot': 'vscode',
  copilot: 'vscode',
  windsurf: 'windsurf',
  opencode: 'opencode',
  roo: 'roo',
  'roo-code': 'roo',
  cline: 'roo',
});

const DEFAULT_WORKSPACE_TARGETS = Object.freeze([
  'antigravity',
  'agents',
  'cursor',
  'vscode',
  'windsurf',
  'opencode',
  'roo',
]);

export function parseCliArgs(argv) {
  const out = Object.create(null);
  for (let i = 0; i < argv.length; i++) {
    const token = String(argv[i] || '');
    if (token === '-h') {
      out.help = true;
      continue;
    }
    if (!token.startsWith('--')) continue;
    const eqIdx = token.indexOf('=');
    const rawKey = eqIdx >= 0 ? token.slice(2, eqIdx) : token.slice(2);
    if (!rawKey || FORBIDDEN_ARG_KEYS.has(rawKey)) continue;
    if (eqIdx >= 0) {
      out[rawKey] = token.slice(eqIdx + 1);
      continue;
    }
    const next = argv[i + 1];
    if (!next || String(next).startsWith('--')) {
      out[rawKey] = true;
    } else {
      out[rawKey] = next;
      i++;
    }
  }
  return out;
}

export function normalizeTargetList(rawTarget, { hasWorkspace = false } = {}) {
  if (!rawTarget || rawTarget === true) return null;
  const trimmed = String(rawTarget).trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed === 'all') {
    return hasWorkspace
      ? ['antigravity', 'agents', 'cursor', 'vscode', 'windsurf', 'opencode', 'roo', 'claude', 'codex']
      : [...SUPPORTED_HOSTS];
  }
  const items = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const resolved = [];
  for (const item of items) {
    const mapped = HOST_ALIASES[item];
    if (!mapped) {
      throw new Error(
        `Unknown --target "${item}". Supported targets: all, ${SUPPORTED_HOSTS.join(', ')}`
      );
    }
    if (!resolved.includes(mapped)) resolved.push(mapped);
  }
  return resolved;
}

function findExecutableInDirs(binName, dirs) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1', ''] : [''];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, `${binName}${ext}`);
      try {
        const st = fs.statSync(candidate);
        if (st.isFile()) return candidate;
      } catch {
        /* continue */
      }
    }
  }
  return null;
}

export function detectAvailableCliRunners({ scanSystemPath = true, mockBinDir = '' } = {}) {
  const dirs = [];
  if (mockBinDir) dirs.push(...String(mockBinDir).split(path.delimiter).filter(Boolean));
  if (scanSystemPath && process.env.PATH) {
    dirs.push(...process.env.PATH.split(path.delimiter).filter(Boolean));
  }
  const runners = [];
  for (const cli of ['claude', 'codex', 'gemini']) {
    if (findExecutableInDirs(cli, dirs)) runners.push(cli);
  }
  return runners;
}

export function detectInstalledHosts({ homeDir, customHomeProvided = false, mockBinDir = '' } = {}) {
  const resolvedHome = path.resolve(homeDir || os.homedir());
  const scanSystemPath = !customHomeProvided || process.env.EUREKA_SCAN_SYSTEM_PATH === '1';
  const binDirs = [];
  if (mockBinDir) binDirs.push(...String(mockBinDir).split(path.delimiter).filter(Boolean));
  if (scanSystemPath && process.env.PATH) {
    binDirs.push(...process.env.PATH.split(path.delimiter).filter(Boolean));
  }

  const detected = [];
  const add = (h) => {
    if (!detected.includes(h)) detected.push(h);
  };

  if (
    fs.existsSync(path.join(resolvedHome, '.gemini', 'antigravity')) ||
    fs.existsSync(path.join(resolvedHome, '.gemini', 'config')) ||
    findExecutableInDirs('agy', binDirs)
  ) {
    add('antigravity');
  }
  if (
    fs.existsSync(path.join(resolvedHome, '.claude')) ||
    fs.existsSync(path.join(resolvedHome, '.claude.json')) ||
    findExecutableInDirs('claude', binDirs)
  ) {
    add('claude');
  }
  if (fs.existsSync(path.join(resolvedHome, '.codex')) || findExecutableInDirs('codex', binDirs)) {
    add('codex');
  }
  if (
    fs.existsSync(path.join(resolvedHome, '.gemini', 'extensions')) ||
    fs.existsSync(path.join(resolvedHome, '.gemini', 'GEMINI.md')) ||
    fs.existsSync(path.join(resolvedHome, '.gemini', 'skills')) ||
    findExecutableInDirs('gemini', binDirs)
  ) {
    add('gemini');
  }
  if (fs.existsSync(path.join(resolvedHome, '.cursor')) || findExecutableInDirs('cursor', binDirs)) {
    add('cursor');
  }
  if (fs.existsSync(path.join(resolvedHome, '.agents'))) {
    add('agents');
  }
  if (fs.existsSync(path.join(resolvedHome, '.copilot'))) {
    add('vscode');
  }
  if (fs.existsSync(path.join(resolvedHome, '.codeium', 'windsurf')) || findExecutableInDirs('windsurf', binDirs)) {
    add('windsurf');
  }
  if (fs.existsSync(path.join(resolvedHome, '.config', 'opencode')) || findExecutableInDirs('opencode', binDirs)) {
    add('opencode');
  }
  if (fs.existsSync(path.join(resolvedHome, '.roo'))) {
    add('roo');
  }

  if (detected.length === 0) {
    add('antigravity');
    add('agents');
  }
  return detected;
}

function resolveRepoGitState(repoRoot) {
  let sha = null;
  let dirty = false;
  try {
    const resolvedRepo = path.resolve(repoRoot);
    if (!fs.existsSync(path.join(resolvedRepo, '.git'))) return { sha: null, dirty: false };
    const gitEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
    const res = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: resolvedRepo,
      encoding: 'utf8',
      timeout: 1500,
      windowsHide: true,
      env: gitEnv,
    });
    if (res.status === 0 && typeof res.stdout === 'string') {
      const cand = res.stdout.trim().toLowerCase();
      if (/^[0-9a-f]{40}$/.test(cand)) sha = cand;
    }
    const stRes = spawnSync(
      'git',
      ['status', '--porcelain', '--', 'plugin', 'package.json', 'install.mjs', 'uninstall.mjs', 'scripts'],
      {
        cwd: resolvedRepo,
        encoding: 'utf8',
        timeout: 2000,
        windowsHide: true,
        env: gitEnv,
      }
    );
    if (stRes.status === 0 && typeof stRes.stdout === 'string' && stRes.stdout.trim().length > 0) {
      dirty = true;
    }
  } catch {
    /* git unavailable or non-git archive -> fallback */
  }
  return { sha, dirty };
}

function sha256FileHex(filePath) {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return null;
    const normalized = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
    return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
  } catch {
    return null;
  }
}

function hasAnyUncommittedGitChanges(repoDir) {
  try {
    const resolvedRepo = path.resolve(repoDir);
    if (!fs.existsSync(path.join(resolvedRepo, '.git'))) return false;
    const stRes = spawnSync('git', ['status', '--porcelain'], {
      cwd: resolvedRepo,
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return stRes.status !== 0 || (typeof stRes.stdout === 'string' && stRes.stdout.trim().length > 0);
  } catch {
    return true;
  }
}

function cleanStaleManagedSelfUpdateClone({ resolvedHome, repoRoot, meta, detectedCommitSha, dryRun }) {
  if (dryRun) return false;
  const managedSrcDir = path.join(resolvedHome, `.${meta.slug}-src`);
  const sameDir =
    process.platform === 'win32'
      ? path.resolve(repoRoot).toLowerCase() === path.resolve(managedSrcDir).toLowerCase()
      : path.resolve(repoRoot) === path.resolve(managedSrcDir);
  if (sameDir || !fs.existsSync(managedSrcDir)) return false;
  try {
    const lst = fs.lstatSync(managedSrcDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) return false;
    // Safety guard: NEVER delete managedSrcDir if it has uncommitted or untracked git changes!
    if (fs.existsSync(path.join(managedSrcDir, '.git')) && hasAnyUncommittedGitChanges(managedSrcDir)) {
      return false;
    }
    let stale = false;
    const srcManifestPath = path.join(managedSrcDir, 'plugin', 'plugin.json');
    if (fs.existsSync(srcManifestPath)) {
      const parsed = sanitizePlainObject(JSON.parse(fs.readFileSync(srcManifestPath, 'utf8')));
      if (String(parsed.version || '').trim() !== meta.version) stale = true;
    } else {
      stale = true;
    }
    if (!stale && detectedCommitSha && fs.existsSync(path.join(managedSrcDir, '.git'))) {
      const srcGit = resolveRepoGitState(managedSrcDir);
      if (!srcGit.sha || srcGit.sha !== detectedCommitSha) stale = true;
    }
    if (stale) {
      removePathForce(managedSrcDir);
      return true;
    }
  } catch {
    /* best-effort cleanup */
  }
  return false;
}

function refreshHubUpdateStateOnInstall({ hubRoot, meta, gitCommitSha, gitWorktreeDirty, dryRun }) {
  if (dryRun) return;
  const statePath = path.join(hubRoot, 'update-state.json');
  let prev = {};
  if (fs.existsSync(statePath)) {
    try {
      const lst = fs.lstatSync(statePath);
      if (lst.isSymbolicLink() || !lst.isFile()) return;
      prev = sanitizePlainObject(JSON.parse(fs.readFileSync(statePath, 'utf8')));
    } catch {
      prev = {};
    }
  } else if (!gitCommitSha) {
    return;
  }
  const nextState = {
    schemaVersion: 1,
    remoteUrl:
      typeof prev.remoteUrl === 'string' && prev.remoteUrl.trim()
        ? prev.remoteUrl.trim()
        : 'https://github.com/cxbrucewayen/antigravity-eureka-research-swarm.git',
    installedVersion: meta.version,
    installedCommitSha: gitWorktreeDirty ? null : gitCommitSha || null,
    remoteCommitSha: null,
    aheadOfRemote: false,
    updateAvailable: false,
    lastCheckFailed: false,
    snoozedCommitSha: typeof prev.snoozedCommitSha === 'string' ? prev.snoozedCommitSha : null,
    checkedAt: null,
    installedAt: new Date().toISOString(),
  };
  writeFileAtomic(statePath, JSON.stringify(nextState, null, 2) + '\n', false);
}

function syncClaudePluginCacheAndRegistry({ resolvedHome, runtimeDir, claudeHostDir, meta, dryRun }) {
  if (dryRun) return;
  const claudePluginsDir = path.join(resolvedHome, '.claude', 'plugins');
  if (!fs.existsSync(claudePluginsDir)) return;
  const mktKey = `${meta.slug}-local`;
  const pluginKey = `${meta.slug}@${mktKey}`;
  const cacheMktRoot = path.join(claudePluginsDir, 'cache', mktKey, meta.slug);
  const cacheVerDir = path.join(cacheMktRoot, meta.version);
  const nowIso = new Date().toISOString();

  // 1. Inspect whether installed_plugins.json tracks <slug>@<slug>-local (or cacheMktRoot already exists)
  const instPlugPath = path.join(claudePluginsDir, 'installed_plugins.json');
  let shouldPopulateCache = fs.existsSync(cacheMktRoot);
  let parsedInstObj = null;
  if (fs.existsSync(instPlugPath)) {
    try {
      const lst = fs.lstatSync(instPlugPath);
      if (!lst.isSymbolicLink() && lst.isFile()) {
        const cand = sanitizePlainObject(JSON.parse(fs.readFileSync(instPlugPath, 'utf8')));
        if (cand.plugins && typeof cand.plugins === 'object' && Array.isArray(cand.plugins[pluginKey])) {
          shouldPopulateCache = true;
          parsedInstObj = cand;
        }
      }
    } catch {
      /* preserve file untouched if malformed */
    }
  }

  // 2. Stage and atomically swap new cacheVerDir FIRST before updating registry or purging older version folders!
  if (shouldPopulateCache) {
    fs.mkdirSync(cacheMktRoot, { recursive: true });
    const tmpCache = `${cacheVerDir}.staging-${process.pid}-${Date.now()}`;
    removePathForce(tmpCache);
    fs.mkdirSync(tmpCache, { recursive: true });
    for (const sub of ['.claude-plugin', 'agents', 'commands', 'hooks']) {
      const srcSub = path.join(claudeHostDir, sub);
      if (fs.existsSync(srcSub)) {
        copyTreeSync(srcSub, path.join(tmpCache, sub));
      }
    }
    const mcpSrc = path.join(claudeHostDir, '.mcp.json');
    if (fs.existsSync(mcpSrc)) {
      fs.copyFileSync(mcpSrc, path.join(tmpCache, '.mcp.json'));
    }
    linkOrCopyDir(path.join(runtimeDir, 'skills'), path.join(tmpCache, 'skills'), meta.version);
    removePathForce(cacheVerDir);
    fs.renameSync(tmpCache, cacheVerDir);

    // Only remove older Eureka cache versions AFTER the new version cache is safely on disk
    try {
      for (const ent of fs.readdirSync(cacheMktRoot, { withFileTypes: true })) {
        if (ent.name !== meta.version) {
          removePathForce(path.join(cacheMktRoot, ent.name));
        }
      }
    } catch {
      /* ignore */
    }
  }

  // 3. Back up (.eureka.bak once) and update ONLY Eureka's entry in installed_plugins.json
  if (parsedInstObj) {
    ensureBackupIfExisting(instPlugPath, false);
    parsedInstObj.plugins[pluginKey] = parsedInstObj.plugins[pluginKey].map((item) => {
      if (!item || typeof item !== 'object') return item;
      return {
        ...item,
        installPath: cacheVerDir,
        version: meta.version,
        lastUpdated: nowIso,
      };
    });
    writeFileAtomic(instPlugPath, JSON.stringify(parsedInstObj, null, 2) + '\n', false);
  }

  // 4. Back up (.eureka.bak once) and keep known_marketplaces.json pointing cleanly at claudeHostDir if present
  const knownMktPath = path.join(claudePluginsDir, 'known_marketplaces.json');
  if (fs.existsSync(knownMktPath)) {
    try {
      const lst = fs.lstatSync(knownMktPath);
      if (!lst.isSymbolicLink() && lst.isFile()) {
        const mktObj = sanitizePlainObject(JSON.parse(fs.readFileSync(knownMktPath, 'utf8')));
        if (mktObj[mktKey] && typeof mktObj[mktKey] === 'object') {
          ensureBackupIfExisting(knownMktPath, false);
          mktObj[mktKey] = {
            ...mktObj[mktKey],
            source: { source: 'directory', path: claudeHostDir },
            installLocation: claudeHostDir,
            lastUpdated: nowIso,
          };
          writeFileAtomic(knownMktPath, JSON.stringify(mktObj, null, 2) + '\n', false);
        }
      }
    } catch {
      /* ignore */
    }
  }
}

function readExistingReceipt(receiptPath, meta) {
  if (!fs.existsSync(receiptPath)) {
    return {
      schemaVersion: 1,
      slug: meta.slug,
      version: meta.version,
      gitCommitSha: null,
      sourceRepoDir: null,
      updatedAt: new Date().toISOString(),
      ownedPaths: [],
      mergedConfigs: [],
    };
  }
  try {
    const raw = sanitizePlainObject(JSON.parse(fs.readFileSync(receiptPath, 'utf8')));
    const rawSha = typeof raw.gitCommitSha === 'string' ? raw.gitCommitSha.trim().toLowerCase() : '';
    return {
      schemaVersion: 1,
      slug: meta.slug,
      version: meta.version,
      gitCommitSha: /^[0-9a-f]{40}$/.test(rawSha) ? rawSha : null,
      sourceRepoDir: typeof raw.sourceRepoDir === 'string' && raw.sourceRepoDir.trim() ? raw.sourceRepoDir.trim() : null,
      updatedAt: new Date().toISOString(),
      ownedPaths: Array.isArray(raw.ownedPaths) ? raw.ownedPaths : [],
      mergedConfigs: Array.isArray(raw.mergedConfigs) ? raw.mergedConfigs : [],
    };
  } catch {
    return {
      schemaVersion: 1,
      slug: meta.slug,
      version: meta.version,
      gitCommitSha: null,
      sourceRepoDir: null,
      updatedAt: new Date().toISOString(),
      ownedPaths: [],
      mergedConfigs: [],
    };
  }
}

function recordOwnedPath(receipt, entry) {
  const normPath = path.resolve(entry.path);
  const idx = receipt.ownedPaths.findIndex(
    (p) => path.resolve(p.path) === normPath && p.scope === entry.scope && p.target === entry.target
  );
  const cleanEntry = { ...entry, path: normPath };
  if (idx >= 0) receipt.ownedPaths[idx] = cleanEntry;
  else receipt.ownedPaths.push(cleanEntry);
}

function recordMergedConfig(receipt, entry) {
  const normPath = path.resolve(entry.path);
  const idx = receipt.mergedConfigs.findIndex(
    (m) => path.resolve(m.path) === normPath && m.scope === entry.scope && m.target === entry.target
  );
  if (idx >= 0) {
    // Preserve original existedBefore from the very first install so re-running install.mjs stays idempotent!
    const prev = receipt.mergedConfigs[idx];
    receipt.mergedConfigs[idx] = {
      ...entry,
      path: normPath,
      existedBefore: prev.existedBefore,
      preExistingTopKeys: prev.preExistingTopKeys || entry.preExistingTopKeys || [],
    };
  } else {
    receipt.mergedConfigs.push({ ...entry, path: normPath });
  }
}

function ensureBackupIfExisting(filePath, dryRun) {
  const abs = path.resolve(filePath);
  const backupPath = `${abs}.eureka.bak`;
  const existed = fs.existsSync(abs);
  if (existed && !fs.existsSync(backupPath) && !dryRun) {
    fs.copyFileSync(abs, backupPath);
  }
  return { existed, backupPath };
}

function writeFileAtomic(filePath, content, dryRun) {
  if (dryRun) return;
  const abs = path.resolve(filePath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const tmp = `${abs}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, content, 'utf8');
  fs.renameSync(tmp, abs);
}

function mergeJsonKeyPairs({ filePath, pairs, defaultTopProps = {}, scope, workspace, target, receipt, dryRun }) {
  const abs = path.resolve(filePath);
  const { existed, backupPath } = ensureBackupIfExisting(abs, dryRun);
  let baseObj = {};
  let preExistingTopKeys = [];
  if (existed) {
    const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    baseObj = sanitizePlainObject(parsed);
    preExistingTopKeys = Object.keys(baseObj);
  } else {
    baseObj = { ...defaultTopProps };
  }

  const keyPaths = [];
  for (const [topKey, subKey, val] of pairs) {
    const prevTop =
      baseObj[topKey] && typeof baseObj[topKey] === 'object' && !Array.isArray(baseObj[topKey])
        ? { ...baseObj[topKey] }
        : {};
    prevTop[subKey] = val;
    baseObj[topKey] = prevTop;
    keyPaths.push([topKey, subKey]);
  }

  writeFileAtomic(abs, JSON.stringify(baseObj, null, 2) + '\n', dryRun);
  recordMergedConfig(receipt, {
    path: abs,
    backupPath,
    format: 'json-keys',
    scope,
    workspace: workspace || null,
    target,
    existedBefore: existed,
    preExistingTopKeys,
    keyPaths,
    updatedAt: new Date().toISOString(),
  });
}

function mergeManagedHooksFile({ filePath, incomingSpec, slug, hookCommands, scope, workspace, target, receipt, dryRun }) {
  const abs = path.resolve(filePath);
  const { existed, backupPath } = ensureBackupIfExisting(abs, dryRun);
  let existingObj = {};
  if (existed) {
    existingObj = sanitizePlainObject(JSON.parse(fs.readFileSync(abs, 'utf8')));
  }
  const merged = mergeHooksJson(existingObj, incomingSpec, { slug, commands: hookCommands });
  writeFileAtomic(abs, JSON.stringify(merged, null, 2) + '\n', dryRun);
  recordMergedConfig(receipt, {
    path: abs,
    backupPath,
    format: 'hooks-json',
    scope,
    workspace: workspace || null,
    target,
    existedBefore: existed,
    hookCommands,
    updatedAt: new Date().toISOString(),
  });
}

function isEurekaManagedDir(dirPath, slug) {
  try {
    const lst = fs.lstatSync(dirPath);
    if (lst.isSymbolicLink()) {
      const target = toPosixPath(fs.readlinkSync(dirPath));
      return target.includes(`.${slug}/`) || target.includes(`/${slug}/`);
    }
    if (lst.isDirectory()) {
      return fs.existsSync(path.join(dirPath, '.eureka-shell-version.json'));
    }
  } catch {
    return false;
  }
  return false;
}

function syncSideBySideSkillsAndHooks({
  runtimeDir,
  destParentDir,
  meta,
  scope,
  workspace,
  target,
  receipt,
  dryRun,
}) {
  const runtimeSkills = path.join(runtimeDir, 'skills');
  const runtimeHooks = path.join(runtimeDir, 'hooks');

  // 1. Link each individual skill folder under <destParentDir>/skills/<skillFolder>
  for (const sk of meta.skills) {
    const srcSkill = path.join(runtimeSkills, sk.folderName);
    const dstSkill = path.join(destParentDir, 'skills', sk.folderName);
    if (!dryRun) {
      linkOrCopyDir(srcSkill, dstSkill, meta.version);
    }
    recordOwnedPath(receipt, {
      path: dstSkill,
      kind: 'dir',
      scope,
      workspace: workspace || null,
      target,
    });
  }

  // 2. Ensure <destParentDir>/hooks exists side-by-side with <destParentDir>/skills so ../../hooks/ resolves!
  const dstHooks = path.join(destParentDir, 'hooks');
  const hooksExistedNonEureka = fs.existsSync(dstHooks) && !isEurekaManagedDir(dstHooks, meta.slug);
  if (!hooksExistedNonEureka) {
    if (!dryRun) {
      linkOrCopyDir(runtimeHooks, dstHooks, meta.version);
    }
    recordOwnedPath(receipt, {
      path: dstHooks,
      kind: 'dir',
      scope,
      workspace: workspace || null,
      target,
    });
  } else if (!dryRun) {
    // User already had a custom hooks/ directory; copy our *.mjs scripts into it individually without clobbering!
    for (const entry of fs.readdirSync(runtimeHooks, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const dstScript = path.join(dstHooks, entry.name);
      fs.copyFileSync(path.join(runtimeHooks, entry.name), dstScript);
      recordOwnedPath(receipt, {
        path: dstScript,
        kind: 'file',
        scope,
        workspace: workspace || null,
        target,
      });
    }
  }
}

function populateHostDedicatedHooksAndSkills({ runtimeDir, shellDir, hooksJsonObj, meta, dryRun }) {
  if (dryRun) return;
  fs.mkdirSync(shellDir, { recursive: true });
  // Side-by-side skills/ (junction/symlink to runtime/skills) + dedicated hooks/ (with host-specific hooks.json)
  linkOrCopyDir(path.join(runtimeDir, 'skills'), path.join(shellDir, 'skills'), meta.version);
  const shellHooks = path.join(shellDir, 'hooks');
  removePathForce(shellHooks);
  copyTreeSync(path.join(runtimeDir, 'hooks'), shellHooks);
  if (hooksJsonObj) {
    writeFileAtomic(path.join(shellHooks, 'hooks.json'), JSON.stringify(hooksJsonObj, null, 2) + '\n', false);
  }
}

export function installEurekaSwarm({
  repoRoot = REPO_ROOT,
  pluginDir = PLUGIN_SRC,
  homeDir,
  workspaceDir = '',
  targets: rawTargets,
  dryRun = false,
  skipTests = false,
  mockBinDir = '',
} = {}) {
  const customHomeProvided = Boolean(homeDir && path.resolve(homeDir) !== path.resolve(os.homedir()));
  const resolvedHome = path.resolve(homeDir || os.homedir());
  const resolvedWorkspace = workspaceDir ? path.resolve(workspaceDir) : '';
  const hasWorkspace = Boolean(resolvedWorkspace);
  const scope = hasWorkspace ? 'workspace' : 'global';

  // 1. Validate source plugin spec first
  const validation = validatePlugin(pluginDir);
  if (!validation.ok) {
    throw new Error(`Plugin spec validation failed:\n  - ${validation.errors.join('\n  - ')}`);
  }

  const meta = readPluginMetadata(pluginDir);
  const explicitTargets = normalizeTargetList(rawTargets, { hasWorkspace });
  const selectedTargets =
    explicitTargets ||
    (hasWorkspace
      ? [...DEFAULT_WORKSPACE_TARGETS]
      : detectInstalledHosts({ homeDir: resolvedHome, customHomeProvided, mockBinDir }));

  const hubRoot = path.join(resolvedHome, `.${meta.slug}`);
  const runtimeDir = path.join(hubRoot, 'runtime');
  const runtimeHooksDir = path.join(runtimeDir, 'hooks');
  const launcherBinDir = path.join(hubRoot, 'bin');
  const wisdomDir = path.join(hubRoot, 'wisdom');
  const diagnosticsDir = path.join(hubRoot, 'diagnostics');
  const portalWebDir = path.join(hubRoot, 'www');
  const portalHostConfigPath = path.join(hubRoot, 'portal-host.json');
  const receiptPath = path.join(hubRoot, 'install-receipt.json');
  const receipt = readExistingReceipt(receiptPath, meta);
  const repoGitState = resolveRepoGitState(repoRoot);
  const detectedCommitSha = repoGitState.sha;
  receipt.version = meta.version;
  receipt.gitCommitSha = detectedCommitSha || receipt.gitCommitSha || null;
  receipt.gitWorktreeDirty = Boolean(repoGitState.dirty);
  receipt.sourceRepoDir = path.resolve(repoRoot);
  receipt.updatedAt = new Date().toISOString();

  // 2. Sync Central Runtime Hub (<home>/.<slug>/runtime/{hooks,skills,rules,assets,plugin.json})
  if (!dryRun) {
    fs.mkdirSync(hubRoot, { recursive: true });
    const tmpRuntime = `${runtimeDir}.staging-${process.pid}-${Date.now()}`;
    removePathForce(tmpRuntime);
    copyTreeSync(pluginDir, tmpRuntime);
    // Embed Codex OpenAI Agent Skills YAML metadata directly into the single-source runtime/skills/* folders
    // so Codex (`~/.codex/skills/*` & `hosts/codex/skills`) junctions to `runtime/skills` with ZERO duplicate copies!
    const runtimeCodexSpecs = buildCodexShellSpecs({ meta, hooksDir: runtimeHooksDir });
    for (const sk of meta.skills) {
      const yamlContent = runtimeCodexSpecs.openAiYamls[sk.folderName];
      if (yamlContent) {
        writeFileAtomic(path.join(tmpRuntime, 'skills', sk.folderName, 'agents', 'openai.yaml'), yamlContent, false);
      }
    }
    removePathForce(runtimeDir);
    fs.renameSync(tmpRuntime, runtimeDir);

    if (!hasWorkspace) {
      cleanStaleManagedSelfUpdateClone({
        resolvedHome,
        repoRoot,
        meta,
        detectedCommitSha: receipt.gitCommitSha,
        dryRun: false,
      });
      refreshHubUpdateStateOnInstall({
        hubRoot,
        meta,
        gitCommitSha: receipt.gitCommitSha,
        gitWorktreeDirty: receipt.gitWorktreeDirty,
        dryRun: false,
      });
    }

    // Non-destructively initialize persistent Two-Layer Scientist Wisdom Hub (<home>/.<slug>/wisdom).
    // CRITICAL: NEVER pass wisdomDir to recordOwnedPath(receipt, ...), so wisdom/ survives upgrades & normal uninstalls!
    let wisdomIsSymlink = false;
    try {
      wisdomIsSymlink = fs.lstatSync(wisdomDir).isSymbolicLink();
    } catch {
      wisdomIsSymlink = false;
    }
    if (wisdomIsSymlink) {
      throw new Error(`Refusing symlinked wisdom directory: ${wisdomDir}`);
    }
    fs.mkdirSync(wisdomDir, { recursive: true });
    if (fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-retro-curator.mjs'))) {
      const initRes = spawnSync(
        process.execPath,
        [path.join(runtimeDir, 'hooks', 'research-ledger-cli.mjs'), 'retro', 'init', '--home', resolvedHome, '--json'],
        {
          cwd: repoRoot,
          encoding: 'utf8',
          env: { ...process.env, EUREKA_WISDOM_DIR: wisdomDir },
        }
      );
      if (initRes.status !== 0) {
        throw new Error(
          `Wisdom Hub initialization failed (exit ${initRes.status}):\n${initRes.stderr || initRes.stdout || 'unknown error'}`
        );
      }
    }

    // Non-destructively initialize persistent Swarm Self-Diagnostics Blackbox (<home>/.<slug>/diagnostics/reports) on global install.
    // CRITICAL: NEVER pass diagnosticsDir to recordOwnedPath(receipt, ...), so diagnostics/ survives upgrades & normal uninstalls!
    if (!hasWorkspace) {
      const diagnosticsReportsDir = path.join(diagnosticsDir, 'reports');
      let diagIsSymlink = false;
      try {
        diagIsSymlink = fs.lstatSync(diagnosticsDir).isSymbolicLink();
      } catch {
        diagIsSymlink = false;
      }
      if (!diagIsSymlink) {
        try {
          diagIsSymlink = fs.lstatSync(diagnosticsReportsDir).isSymbolicLink();
        } catch {
          diagIsSymlink = false;
        }
      }
      if (diagIsSymlink) {
        throw new Error(`Refusing symlinked diagnostics directory: ${diagnosticsDir}`);
      }
      fs.mkdirSync(diagnosticsReportsDir, { recursive: true });

      // Non-destructively initialize persistent Interactive Research Web Portal Hub (<home>/.<slug>/www) on global install.
      // CRITICAL: NEVER pass portalWebDir or portalHostConfigPath to recordOwnedPath(receipt, ...),
      // so published research portals & host config survive upgrades & normal uninstalls 100% losslessly!
      let portalWebStat = null;
      try {
        portalWebStat = fs.lstatSync(portalWebDir);
      } catch (err) {
        if (err && err.code !== 'ENOENT') throw err;
      }
      if (portalWebStat && (portalWebStat.isSymbolicLink() || !portalWebStat.isDirectory())) {
        throw new Error(`Refusing symlinked or non-directory portal web directory: ${portalWebDir}`);
      }
      let portalHostStat = null;
      try {
        portalHostStat = fs.lstatSync(portalHostConfigPath);
      } catch (err) {
        if (err && err.code !== 'ENOENT') throw err;
      }
      if (portalHostStat && (portalHostStat.isSymbolicLink() || !portalHostStat.isFile())) {
        throw new Error(`Refusing symlinked or non-file portal-host.json: ${portalHostConfigPath}`);
      }
      fs.mkdirSync(portalWebDir, { recursive: true });

      // Install cross-platform `eureka <claude|codex|gemini>` auto-restart CLI launcher shims under <hubRoot>/bin
      let binStat = null;
      try {
        binStat = fs.lstatSync(launcherBinDir);
      } catch (err) {
        if (err && err.code !== 'ENOENT') throw err;
      }
      if (binStat && (binStat.isSymbolicLink() || !binStat.isDirectory())) {
        throw new Error(`Refusing symlinked or non-directory launcher bin directory: ${launcherBinDir}`);
      }
      fs.mkdirSync(launcherBinDir, { recursive: true });
      const repoLauncherPath = path.join(path.resolve(repoRoot), 'scripts', 'eureka-launcher.mjs');
      const launcherSrcPath = fs.existsSync(repoLauncherPath)
        ? repoLauncherPath
        : path.join(REPO_ROOT, 'scripts', 'eureka-launcher.mjs');
      const dstLauncherPath = path.join(launcherBinDir, 'eureka-launcher.mjs');
      fs.copyFileSync(launcherSrcPath, dstLauncherPath);
      fs.chmodSync(dstLauncherPath, 0o755);

      const posixShimPath = path.join(launcherBinDir, 'eureka');
      writeFileAtomic(
        posixShimPath,
        '#!/usr/bin/env sh\nexec node "$(dirname "$0")/eureka-launcher.mjs" "$@"\n',
        false
      );
      fs.chmodSync(posixShimPath, 0o755);

      writeFileAtomic(
        path.join(launcherBinDir, 'eureka.cmd'),
        '@echo off\r\nnode "%~dp0eureka-launcher.mjs" %*\r\n',
        false
      );
      writeFileAtomic(
        path.join(launcherBinDir, 'eureka.ps1'),
        '& node "$PSScriptRoot/eureka-launcher.mjs" @args\nexit $LASTEXITCODE\n',
        false
      );
    }
  }

  if (!hasWorkspace) {
    recordOwnedPath(receipt, {
      path: launcherBinDir,
      kind: 'dir',
      scope: 'global',
      workspace: null,
      target: 'runtime-bin',
    });
  }

  const deployedSummary = [];

  // 3. Configure each target host
  for (const target of selectedTargets) {
    if (target === 'antigravity') {
      const agyDest = hasWorkspace
        ? path.join(resolvedWorkspace, '.agents', 'plugins', meta.slug)
        : path.join(resolvedHome, '.gemini', 'config', 'plugins', meta.slug);
      if (!dryRun) {
        fs.mkdirSync(path.dirname(agyDest), { recursive: true });
        const tmpAgy = `${agyDest}.staging-${process.pid}-${Date.now()}`;
        removePathForce(tmpAgy);
        copyTreeSync(pluginDir, tmpAgy);
        removePathForce(agyDest);
        fs.renameSync(tmpAgy, agyDest);
      }
      recordOwnedPath(receipt, { path: agyDest, kind: 'dir', scope, workspace: resolvedWorkspace || null, target });
      deployedSummary.push({ target: 'antigravity', scope, location: agyDest });
    } else if (target === 'claude') {
      const claudeHostDir = path.join(hubRoot, 'hosts', 'claude');
      const specs = buildClaudeShellSpecs({ meta, claudeHostDir });
      populateHostDedicatedHooksAndSkills({
        runtimeDir,
        shellDir: claudeHostDir,
        hooksJsonObj: specs.hooksJson,
        meta,
        dryRun,
      });
      writeFileAtomic(
        path.join(claudeHostDir, '.claude-plugin', 'plugin.json'),
        JSON.stringify(specs.pluginJson, null, 2) + '\n',
        dryRun
      );
      writeFileAtomic(
        path.join(claudeHostDir, '.claude-plugin', 'marketplace.json'),
        JSON.stringify(specs.marketplaceJson, null, 2) + '\n',
        dryRun
      );
      writeFileAtomic(path.join(claudeHostDir, '.mcp.json'), JSON.stringify(specs.mcpJson, null, 2) + '\n', dryRun);
      writeFileAtomic(path.join(claudeHostDir, 'commands', 'swarm.md'), specs.commandSwarmMd, dryRun);
      for (const [agentFile, agentBody] of Object.entries(specs.agents)) {
        writeFileAtomic(path.join(claudeHostDir, 'agents', agentFile), agentBody, dryRun);
      }
      if (!hasWorkspace) {
        syncClaudePluginCacheAndRegistry({
          resolvedHome,
          runtimeDir,
          claudeHostDir,
          meta,
          dryRun,
        });
      }
      recordOwnedPath(receipt, { path: claudeHostDir, kind: 'dir', scope: 'global', workspace: null, target: 'claude' });

      const claudeSettingsPath = hasWorkspace
        ? path.join(resolvedWorkspace, '.claude', 'settings.json')
        : path.join(resolvedHome, '.claude', 'settings.json');
      mergeJsonKeyPairs({
        filePath: claudeSettingsPath,
        pairs: [
          ['extraKnownMarketplaces', specs.settingsPatch.marketplaceKey, specs.settingsPatch.marketplaceEntry],
          ['enabledPlugins', specs.settingsPatch.pluginKey, true],
        ],
        scope,
        workspace: resolvedWorkspace || null,
        target: 'claude',
        receipt,
        dryRun,
      });
      if (hasWorkspace) {
        mergeJsonKeyPairs({
          filePath: path.join(resolvedWorkspace, '.mcp.json'),
          pairs: [['mcpServers', meta.mcpServerName, specs.mcpJson.mcpServers[meta.mcpServerName]]],
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'claude',
          receipt,
          dryRun,
        });
      }
      deployedSummary.push({ target: 'claude', scope, location: claudeHostDir, settings: claudeSettingsPath });
    } else if (target === 'codex') {
      const codexHostDir = path.join(hubRoot, 'hosts', 'codex');
      const specs = buildCodexShellSpecs({ meta, hooksDir: runtimeHooksDir });
      if (!dryRun) {
        removePathForce(codexHostDir);
        fs.mkdirSync(codexHostDir, { recursive: true });
        linkOrCopyDir(runtimeHooksDir, path.join(codexHostDir, 'hooks'), meta.version);
        linkOrCopyDir(path.join(runtimeDir, 'skills'), path.join(codexHostDir, 'skills'), meta.version);
      }
      writeFileAtomic(path.join(codexHostDir, 'plugin.json'), JSON.stringify(specs.pluginJson, null, 2) + '\n', dryRun);
      writeFileAtomic(
        path.join(codexHostDir, '.agents', 'plugins', 'marketplace.json'),
        JSON.stringify(specs.marketplaceJson, null, 2) + '\n',
        dryRun
      );
      recordOwnedPath(receipt, { path: codexHostDir, kind: 'dir', scope: 'global', workspace: null, target: 'codex' });

      const codexBaseDir = hasWorkspace ? path.join(resolvedWorkspace, '.codex') : path.join(resolvedHome, '.codex');
      for (const sk of meta.skills) {
        const codexSkillLink = path.join(codexBaseDir, 'skills', sk.folderName);
        if (!dryRun) {
          linkOrCopyDir(path.join(runtimeDir, 'skills', sk.folderName), codexSkillLink, meta.version);
        }
        recordOwnedPath(receipt, {
          path: codexSkillLink,
          kind: 'dir',
          scope,
          workspace: resolvedWorkspace || null,
          target: 'codex',
        });
      }
      if (!hasWorkspace && !dryRun) {
        const codexCacheMkt = path.join(resolvedHome, '.codex', 'plugins', 'cache', `${meta.slug}-local`, meta.slug);
        if (fs.existsSync(codexCacheMkt)) {
          try {
            for (const ent of fs.readdirSync(codexCacheMkt, { withFileTypes: true })) {
              if (ent.name !== meta.version) {
                removePathForce(path.join(codexCacheMkt, ent.name));
              }
            }
          } catch {
            /* ignore */
          }
        }
      }
      const codexHooksLink = path.join(codexBaseDir, 'hooks');
      if (!fs.existsSync(codexHooksLink) || isEurekaManagedDir(codexHooksLink, meta.slug)) {
        if (!dryRun) linkOrCopyDir(runtimeHooksDir, codexHooksLink, meta.version);
        recordOwnedPath(receipt, {
          path: codexHooksLink,
          kind: 'dir',
          scope,
          workspace: resolvedWorkspace || null,
          target: 'codex',
        });
      }

      const codexTomlPath = path.join(codexBaseDir, 'config.toml');
      const { existed: tomlExisted, backupPath: tomlBak } = ensureBackupIfExisting(codexTomlPath, dryRun);
      const prevToml = tomlExisted ? fs.readFileSync(codexTomlPath, 'utf8') : '';
      const mergedToml = mergeCodexConfigToml(prevToml, { meta, hooksDir: runtimeHooksDir });
      writeFileAtomic(codexTomlPath, mergedToml, dryRun);
      recordMergedConfig(receipt, {
        path: codexTomlPath,
        backupPath: tomlBak,
        format: 'toml',
        scope,
        workspace: resolvedWorkspace || null,
        target: 'codex',
        existedBefore: tomlExisted,
        sectionKey: `mcp_servers."${meta.mcpServerName}"`,
        updatedAt: new Date().toISOString(),
      });

      const codexHooksJsonPath = path.join(codexBaseDir, 'hooks.json');
      mergeManagedHooksFile({
        filePath: codexHooksJsonPath,
        incomingSpec: specs.hooksJson,
        slug: meta.slug,
        hookCommands: specs.hookCommands,
        scope,
        workspace: resolvedWorkspace || null,
        target: 'codex',
        receipt,
        dryRun,
      });
      deployedSummary.push({ target: 'codex', scope, location: codexBaseDir });
    } else if (target === 'gemini') {
      // Strictly isolated under <home>/.gemini/extensions/<slug>/ — NEVER touch <home>/.gemini/settings.json!
      const extDir = path.join(resolvedHome, '.gemini', 'extensions', meta.slug);
      const specs = buildGeminiExtensionSpecs({ meta, extDir });
      populateHostDedicatedHooksAndSkills({
        runtimeDir,
        shellDir: extDir,
        hooksJsonObj: specs.hooksJson,
        meta,
        dryRun,
      });
      writeFileAtomic(
        path.join(extDir, 'gemini-extension.json'),
        JSON.stringify(specs.extensionJson, null, 2) + '\n',
        dryRun
      );
      writeFileAtomic(path.join(extDir, 'GEMINI.md'), specs.geminiMd, dryRun);
      writeFileAtomic(path.join(extDir, 'commands', `${meta.slug}.toml`), specs.commandToml, dryRun);
      for (const [agentFile, agentBody] of Object.entries(specs.agents)) {
        writeFileAtomic(path.join(extDir, 'agents', agentFile), agentBody, dryRun);
      }
      recordOwnedPath(receipt, { path: extDir, kind: 'dir', scope: 'global', workspace: null, target: 'gemini' });
      deployedSummary.push({ target: 'gemini', scope: 'global', location: extDir });
    } else if (target === 'cursor') {
      const cursorRoot = hasWorkspace ? path.join(resolvedWorkspace, '.cursor') : path.join(resolvedHome, '.cursor');
      const specs = buildCursorSpecs({ meta, hooksDir: runtimeHooksDir });
      syncSideBySideSkillsAndHooks({
        runtimeDir,
        destParentDir: cursorRoot,
        meta,
        scope,
        workspace: resolvedWorkspace || null,
        target: 'cursor',
        receipt,
        dryRun,
      });
      mergeJsonKeyPairs({
        filePath: path.join(cursorRoot, 'mcp.json'),
        pairs: [['mcpServers', meta.mcpServerName, specs.mcpJson.mcpServers[meta.mcpServerName]]],
        scope,
        workspace: resolvedWorkspace || null,
        target: 'cursor',
        receipt,
        dryRun,
      });
      mergeManagedHooksFile({
        filePath: path.join(cursorRoot, 'hooks.json'),
        incomingSpec: specs.hooksJson,
        slug: meta.slug,
        hookCommands: specs.hookCommands,
        scope,
        workspace: resolvedWorkspace || null,
        target: 'cursor',
        receipt,
        dryRun,
      });
      const cmdPath = path.join(cursorRoot, 'commands', `${meta.slug}.md`);
      writeFileAtomic(cmdPath, specs.commandMd, dryRun);
      recordOwnedPath(receipt, {
        path: cmdPath,
        kind: 'file',
        scope,
        workspace: resolvedWorkspace || null,
        target: 'cursor',
      });
      for (const [agentFile, agentBody] of Object.entries(specs.agents)) {
        const agentPath = path.join(cursorRoot, 'agents', agentFile);
        writeFileAtomic(agentPath, agentBody, dryRun);
        recordOwnedPath(receipt, {
          path: agentPath,
          kind: 'file',
          scope,
          workspace: resolvedWorkspace || null,
          target: 'cursor',
        });
      }
      deployedSummary.push({ target: 'cursor', scope, location: cursorRoot });
    } else if (target === 'agents') {
      const agentsRoot = hasWorkspace ? path.join(resolvedWorkspace, '.agents') : path.join(resolvedHome, '.agents');
      syncSideBySideSkillsAndHooks({
        runtimeDir,
        destParentDir: agentsRoot,
        meta,
        scope,
        workspace: resolvedWorkspace || null,
        target: 'agents',
        receipt,
        dryRun,
      });
      deployedSummary.push({ target: 'agents', scope, location: agentsRoot });
    } else if (target === 'vscode') {
      const baseRoot = hasWorkspace ? resolvedWorkspace : path.join(hubRoot, 'hosts', 'vscode');
      const specs = buildVscodeSpecs({ meta, hooksDir: runtimeHooksDir });
      if (hasWorkspace) {
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: path.join(resolvedWorkspace, '.agents'),
          meta,
          scope,
          workspace: resolvedWorkspace,
          target: 'vscode',
          receipt,
          dryRun,
        });
      } else {
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: path.join(resolvedHome, '.copilot'),
          meta,
          scope: 'global',
          workspace: null,
          target: 'vscode',
          receipt,
          dryRun,
        });
        recordOwnedPath(receipt, { path: baseRoot, kind: 'dir', scope: 'global', workspace: null, target: 'vscode' });
      }
      mergeJsonKeyPairs({
        filePath: path.join(baseRoot, '.vscode', 'mcp.json'),
        pairs: [['servers', meta.mcpServerName, specs.mcpJson.servers[meta.mcpServerName]]],
        scope,
        workspace: resolvedWorkspace || null,
        target: 'vscode',
        receipt,
        dryRun,
      });
      const ghHookFile = path.join(baseRoot, '.github', 'hooks', `${meta.slug}.json`);
      writeFileAtomic(ghHookFile, JSON.stringify(specs.hooksJson, null, 2) + '\n', dryRun);
      recordOwnedPath(receipt, {
        path: ghHookFile,
        kind: 'file',
        scope,
        workspace: resolvedWorkspace || null,
        target: 'vscode',
      });
      const ghPromptFile = path.join(baseRoot, '.github', 'prompts', `${meta.slug}.prompt.md`);
      writeFileAtomic(ghPromptFile, specs.promptMd, dryRun);
      recordOwnedPath(receipt, {
        path: ghPromptFile,
        kind: 'file',
        scope,
        workspace: resolvedWorkspace || null,
        target: 'vscode',
      });
      deployedSummary.push({ target: 'vscode', scope, location: path.join(baseRoot, '.vscode') });
    } else if (target === 'windsurf') {
      const specs = buildWindsurfSpecs({ meta, hooksDir: runtimeHooksDir });
      if (hasWorkspace) {
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: path.join(resolvedWorkspace, '.agents'),
          meta,
          scope,
          workspace: resolvedWorkspace,
          target: 'windsurf',
          receipt,
          dryRun,
        });
        const wsWindsurf = path.join(resolvedWorkspace, '.windsurf');
        mergeManagedHooksFile({
          filePath: path.join(wsWindsurf, 'hooks.json'),
          incomingSpec: specs.hooksJson,
          slug: meta.slug,
          hookCommands: specs.hookCommands,
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'windsurf',
          receipt,
          dryRun,
        });
        const wfPath = path.join(wsWindsurf, 'workflows', `${meta.slug}.md`);
        writeFileAtomic(wfPath, specs.workflowMd, dryRun);
        recordOwnedPath(receipt, {
          path: wfPath,
          kind: 'file',
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'windsurf',
        });
        deployedSummary.push({ target: 'windsurf', scope: 'workspace', location: wsWindsurf });
      } else {
        const globalWindsurf = path.join(resolvedHome, '.codeium', 'windsurf');
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: globalWindsurf,
          meta,
          scope: 'global',
          workspace: null,
          target: 'windsurf',
          receipt,
          dryRun,
        });
        mergeJsonKeyPairs({
          filePath: path.join(globalWindsurf, 'mcp_config.json'),
          pairs: [['mcpServers', meta.mcpServerName, specs.mcpJson.mcpServers[meta.mcpServerName]]],
          scope: 'global',
          workspace: null,
          target: 'windsurf',
          receipt,
          dryRun,
        });
        mergeManagedHooksFile({
          filePath: path.join(globalWindsurf, 'hooks.json'),
          incomingSpec: specs.hooksJson,
          slug: meta.slug,
          hookCommands: specs.hookCommands,
          scope: 'global',
          workspace: null,
          target: 'windsurf',
          receipt,
          dryRun,
        });
        deployedSummary.push({ target: 'windsurf', scope: 'global', location: globalWindsurf });
      }
    } else if (target === 'opencode') {
      const specs = buildOpenCodeSpecs({ meta, hooksDir: runtimeHooksDir });
      if (hasWorkspace) {
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: path.join(resolvedWorkspace, '.agents'),
          meta,
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'opencode',
          receipt,
          dryRun,
        });
        mergeJsonKeyPairs({
          filePath: path.join(resolvedWorkspace, 'opencode.json'),
          pairs: [['mcp', meta.mcpServerName, specs.opencodeJson.mcp[meta.mcpServerName]]],
          defaultTopProps: { $schema: 'https://opencode.ai/config.json' },
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'opencode',
          receipt,
          dryRun,
        });
        const guardPath = path.join(resolvedWorkspace, '.opencode', 'plugins', 'eureka-guard.js');
        writeFileAtomic(guardPath, specs.guardPluginJs, dryRun);
        recordOwnedPath(receipt, {
          path: guardPath,
          kind: 'file',
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'opencode',
        });
        deployedSummary.push({ target: 'opencode', scope: 'workspace', location: path.join(resolvedWorkspace, 'opencode.json') });
      } else {
        const globalOpenCode = path.join(resolvedHome, '.config', 'opencode');
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: globalOpenCode,
          meta,
          scope: 'global',
          workspace: null,
          target: 'opencode',
          receipt,
          dryRun,
        });
        mergeJsonKeyPairs({
          filePath: path.join(globalOpenCode, 'opencode.json'),
          pairs: [['mcp', meta.mcpServerName, specs.opencodeJson.mcp[meta.mcpServerName]]],
          defaultTopProps: { $schema: 'https://opencode.ai/config.json' },
          scope: 'global',
          workspace: null,
          target: 'opencode',
          receipt,
          dryRun,
        });
        const guardPath = path.join(globalOpenCode, 'plugins', 'eureka-guard.js');
        writeFileAtomic(guardPath, specs.guardPluginJs, dryRun);
        recordOwnedPath(receipt, {
          path: guardPath,
          kind: 'file',
          scope: 'global',
          workspace: null,
          target: 'opencode',
        });
        deployedSummary.push({ target: 'opencode', scope: 'global', location: globalOpenCode });
      }
    } else if (target === 'roo') {
      const specs = buildRooSpecs({ meta, hooksDir: runtimeHooksDir });
      const baseRoot = hasWorkspace ? resolvedWorkspace : path.join(hubRoot, 'hosts', 'roo');
      if (hasWorkspace) {
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: path.join(resolvedWorkspace, '.agents'),
          meta,
          scope: 'workspace',
          workspace: resolvedWorkspace,
          target: 'roo',
          receipt,
          dryRun,
        });
      } else {
        syncSideBySideSkillsAndHooks({
          runtimeDir,
          destParentDir: path.join(resolvedHome, '.roo'),
          meta,
          scope: 'global',
          workspace: null,
          target: 'roo',
          receipt,
          dryRun,
        });
        recordOwnedPath(receipt, { path: baseRoot, kind: 'dir', scope: 'global', workspace: null, target: 'roo' });
      }
      mergeJsonKeyPairs({
        filePath: path.join(baseRoot, '.roo', 'mcp.json'),
        pairs: [['mcpServers', meta.mcpServerName, specs.mcpJson.mcpServers[meta.mcpServerName]]],
        scope,
        workspace: resolvedWorkspace || null,
        target: 'roo',
        receipt,
        dryRun,
      });
      const roomodesPath = path.join(baseRoot, '.roomodes');
      const { existed: rmExisted, backupPath: rmBak } = ensureBackupIfExisting(roomodesPath, dryRun);
      const prevRoomodes = rmExisted ? sanitizePlainObject(JSON.parse(fs.readFileSync(roomodesPath, 'utf8'))) : {};
      const mergedRoomodes = mergeRoomodesJson(prevRoomodes, specs.roomodesJson.customModes, {
        modeSlugs: specs.modeSlugs,
        slug: meta.slug,
      });
      writeFileAtomic(roomodesPath, JSON.stringify(mergedRoomodes, null, 2) + '\n', dryRun);
      recordMergedConfig(receipt, {
        path: roomodesPath,
        backupPath: rmBak,
        format: 'roomodes',
        scope,
        workspace: resolvedWorkspace || null,
        target: 'roo',
        existedBefore: rmExisted,
        modeSlugs: specs.modeSlugs,
        updatedAt: new Date().toISOString(),
      });
      deployedSummary.push({ target: 'roo', scope, location: roomodesPath });
    }
  }

  // 4. Persist install-receipt.json
  writeFileAtomic(receiptPath, JSON.stringify(receipt, null, 2) + '\n', dryRun);

  // 5. Run automated test suite unless --skip-tests or --dry-run
  let testsPassed = null;
  if (!skipTests && !dryRun) {
    const testFiles = fs
      .readdirSync(path.join(repoRoot, 'tests'))
      .filter((f) => f.endsWith('.test.mjs'))
      .map((f) => path.join('tests', f));
    const testRun = spawnSync(process.execPath, ['--test', '--test-concurrency=2', ...testFiles], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    if (testRun.status !== 0) {
      throw new Error(`Automated test suite failed (exit ${testRun.status}):\n${testRun.stdout}\n${testRun.stderr}`);
    }
    testsPassed = true;
  }

  return {
    ok: true,
    dryRun,
    slug: meta.slug,
    version: meta.version,
    gitCommitSha: receipt.gitCommitSha,
    sourceRepoDir: receipt.sourceRepoDir,
    scope,
    homeDir: resolvedHome,
    workspaceDir: resolvedWorkspace || null,
    runtimeDir,
    launcherBinDir,
    wisdomDir,
    diagnosticsDir,
    portalWebDir,
    receiptPath,
    installedTargets: selectedTargets,
    deployed: deployedSummary,
    testsPassed,
  };
}

function inspectDiagnosticsHubHealth(hubRoot) {
  const diagnosticsDir = path.join(hubRoot, 'diagnostics');
  const reportsDir = path.join(diagnosticsDir, 'reports');
  const indexPath = path.join(diagnosticsDir, 'index.jsonl');
  try {
    let diagStat = null;
    try {
      diagStat = fs.lstatSync(diagnosticsDir);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }

    if (!diagStat) {
      if (fs.existsSync(hubRoot)) {
        const hubStat = fs.lstatSync(hubRoot);
        if (hubStat.isSymbolicLink() || !hubStat.isDirectory()) {
          return {
            ok: false,
            incidentCount: 0,
            detail: `Diagnostics hub parent is invalid or symlinked at ${hubRoot}`,
          };
        }
      }
      return {
        ok: true,
        incidentCount: 0,
        detail: `Swarm Diagnostics Hub creatable at ${diagnosticsDir} (0 recorded incidents)`,
      };
    }

    if (diagStat.isSymbolicLink() || !diagStat.isDirectory()) {
      return {
        ok: false,
        incidentCount: 0,
        detail: `Invalid or symlinked diagnostics directory at ${diagnosticsDir}`,
      };
    }

    let reportsStat = null;
    try {
      reportsStat = fs.lstatSync(reportsDir);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
    if (reportsStat && (reportsStat.isSymbolicLink() || !reportsStat.isDirectory())) {
      return {
        ok: false,
        incidentCount: 0,
        detail: `Invalid or symlinked diagnostics reports directory at ${reportsDir}`,
      };
    }

    let incidentCount = 0;
    let indexStat = null;
    try {
      indexStat = fs.lstatSync(indexPath);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
    if (indexStat) {
      if (indexStat.isSymbolicLink() || !indexStat.isFile()) {
        return {
          ok: false,
          incidentCount: 0,
          detail: `Invalid or symlinked diagnostics index at ${indexPath}`,
        };
      }
      const rawLines = fs
        .readFileSync(indexPath, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      incidentCount = rawLines.length;
    }

    return {
      ok: true,
      incidentCount,
      detail: `Swarm Diagnostics Hub ready at ${diagnosticsDir} (${incidentCount} recorded incident(s))`,
    };
  } catch (err) {
    return {
      ok: false,
      incidentCount: 0,
      detail: `Diagnostics hub check failed at ${diagnosticsDir}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function inspectPortalHubHealth(hubRoot) {
  const portalWebDir = path.join(hubRoot, 'www');
  const hostConfigPath = path.join(hubRoot, 'portal-host.json');
  try {
    let wwwStat = null;
    try {
      wwwStat = fs.lstatSync(portalWebDir);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
    if (wwwStat && (wwwStat.isSymbolicLink() || !wwwStat.isDirectory())) {
      return {
        ok: false,
        publishedProjects: 0,
        detail: `Invalid or symlinked portal web directory at ${portalWebDir}`,
      };
    }

    let cfgStat = null;
    try {
      cfgStat = fs.lstatSync(hostConfigPath);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
    let configuredBaseUrl = '';
    if (cfgStat) {
      if (cfgStat.isSymbolicLink() || !cfgStat.isFile()) {
        return {
          ok: false,
          publishedProjects: 0,
          detail: `Invalid or symlinked portal-host.json at ${hostConfigPath}`,
        };
      }
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(hostConfigPath, 'utf8'));
      } catch (err) {
        return {
          ok: false,
          publishedProjects: 0,
          detail: `Corrupt portal-host.json at ${hostConfigPath}: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return {
          ok: false,
          publishedProjects: 0,
          detail: `Invalid portal-host.json at ${hostConfigPath}: expected a plain JSON object`,
        };
      }
      const cleanCfg = sanitizePlainObject(parsed);
      if (cleanCfg.baseUrl !== undefined && typeof cleanCfg.baseUrl !== 'string') {
        return {
          ok: false,
          publishedProjects: 0,
          detail: `Invalid portal-host.json at ${hostConfigPath}: "baseUrl" must be a string`,
        };
      }
      if (cleanCfg.webRoot !== undefined && typeof cleanCfg.webRoot !== 'string') {
        return {
          ok: false,
          publishedProjects: 0,
          detail: `Invalid portal-host.json at ${hostConfigPath}: "webRoot" must be a string`,
        };
      }
      configuredBaseUrl = typeof cleanCfg.baseUrl === 'string' ? cleanCfg.baseUrl.trim() : '';
    }

    if (!wwwStat && !cfgStat) {
      if (fs.existsSync(hubRoot)) {
        const hubStat = fs.lstatSync(hubRoot);
        if (hubStat.isSymbolicLink() || !hubStat.isDirectory()) {
          return {
            ok: false,
            publishedProjects: 0,
            detail: `Portal hub parent is invalid or symlinked at ${hubRoot}`,
          };
        }
      }
      return {
        ok: true,
        publishedProjects: 0,
        detail: `Interactive Portal Hub creatable at ${portalWebDir} (0 published portals)`,
      };
    }

    let publishedProjects = 0;
    if (wwwStat) {
      for (const entry of fs.readdirSync(portalWebDir, { withFileTypes: true })) {
        if (entry.isDirectory()) publishedProjects++;
      }
    }
    const hostSuffix = cfgStat
      ? `, portal-host.json valid${configuredBaseUrl ? ` (${configuredBaseUrl})` : ''}`
      : '';
    return {
      ok: true,
      publishedProjects,
      detail: `Interactive Portal Hub ready at ${portalWebDir} (${publishedProjects} published portal(s)${hostSuffix})`,
    };
  } catch (err) {
    return {
      ok: false,
      publishedProjects: 0,
      detail: `Portal hub check failed at ${portalWebDir}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function inspectInstalledVersionAlignment({ meta, hubRoot, runtimeDir, resolvedHome, resolvedWorkspace }) {
  const runtimeManifestPath = path.join(runtimeDir, 'plugin.json');
  if (!fs.existsSync(runtimeManifestPath)) {
    return {
      ok: false,
      runtimeVersion: null,
      detail: `Missing runtime plugin manifest at ${runtimeManifestPath}`,
    };
  }

  let runtimeVersion = '';
  try {
    const parsed = sanitizePlainObject(JSON.parse(fs.readFileSync(runtimeManifestPath, 'utf8')));
    runtimeVersion = typeof parsed.version === 'string' ? parsed.version.trim() : '';
  } catch (err) {
    return {
      ok: false,
      runtimeVersion: null,
      detail: `Corrupt runtime plugin.json at ${runtimeManifestPath}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!runtimeVersion) {
    return {
      ok: false,
      runtimeVersion: null,
      detail: `Missing "version" in ${runtimeManifestPath}`,
    };
  }

  const mismatches = [];
  const aligned = [];
  if (runtimeVersion !== meta.version) {
    mismatches.push(`source(${meta.version}) != runtime(${runtimeVersion})`);
  } else {
    aligned.push('source');
  }

  const candidateManifests = [
    {
      label: 'antigravity',
      filePath: path.join(resolvedHome, '.gemini', 'config', 'plugins', meta.slug, 'plugin.json'),
    },
    {
      label: 'claude',
      filePath: path.join(hubRoot, 'hosts', 'claude', '.claude-plugin', 'plugin.json'),
    },
    {
      label: 'codex',
      filePath: path.join(hubRoot, 'hosts', 'codex', 'plugin.json'),
    },
    {
      label: 'gemini',
      filePath: path.join(resolvedHome, '.gemini', 'extensions', meta.slug, 'gemini-extension.json'),
    },
  ];
  if (resolvedWorkspace) {
    candidateManifests.push({
      label: 'antigravity-workspace',
      filePath: path.join(resolvedWorkspace, '.agents', 'plugins', meta.slug, 'plugin.json'),
    });
  }

  for (const cand of candidateManifests) {
    if (!fs.existsSync(cand.filePath)) continue;
    try {
      const parsed = sanitizePlainObject(JSON.parse(fs.readFileSync(cand.filePath, 'utf8')));
      const hostVer = typeof parsed.version === 'string' ? parsed.version.trim() : '';
      if (hostVer !== runtimeVersion) {
        mismatches.push(`${cand.label}(${hostVer || 'missing'}) != runtime(${runtimeVersion})`);
      } else {
        aligned.push(cand.label);
      }
    } catch (err) {
      mismatches.push(`${cand.label}(corrupt: ${err instanceof Error ? err.message : String(err)})`);
    }
  }

  // Verify orchestrator SKILL.md content-hash parity across all installed skill entrypoints
  const runtimeOrchSkillHash = sha256FileHex(path.join(runtimeDir, 'skills', meta.slug, 'SKILL.md'));
  if (runtimeOrchSkillHash) {
    const skillEntryCandidates = [
      ['antigravity-skill', path.join(resolvedHome, '.gemini', 'config', 'plugins', meta.slug, 'skills', meta.slug, 'SKILL.md')],
      ['claude-skill', path.join(hubRoot, 'hosts', 'claude', 'skills', meta.slug, 'SKILL.md')],
      ['codex-skill', path.join(resolvedHome, '.codex', 'skills', meta.slug, 'SKILL.md')],
      ['gemini-skill', path.join(resolvedHome, '.gemini', 'extensions', meta.slug, 'skills', meta.slug, 'SKILL.md')],
      ['agents-skill', path.join(resolvedHome, '.agents', 'skills', meta.slug, 'SKILL.md')],
      ['cursor-skill', path.join(resolvedHome, '.cursor', 'skills', meta.slug, 'SKILL.md')],
    ];
    for (const [label, skPath] of skillEntryCandidates) {
      if (!fs.existsSync(skPath)) continue;
      const h = sha256FileHex(skPath);
      if (h && h !== runtimeOrchSkillHash) {
        mismatches.push(`${label}(hash:${h.slice(0, 8)}) != runtime(hash:${runtimeOrchSkillHash.slice(0, 8)})`);
      }
    }
  }

  // Flag stale ~/.eureka-research-swarm-src clone or stale ~/.claude/plugins/installed_plugins.json entry
  const managedSrcManifest = path.join(resolvedHome, `.${meta.slug}-src`, 'plugin', 'plugin.json');
  if (fs.existsSync(managedSrcManifest)) {
    try {
      const srcParsed = sanitizePlainObject(JSON.parse(fs.readFileSync(managedSrcManifest, 'utf8')));
      const srcVer = String(srcParsed.version || '').trim();
      if (srcVer && srcVer !== runtimeVersion) {
        mismatches.push(`stale-managed-src(${srcVer}) != runtime(${runtimeVersion})`);
      }
    } catch {
      mismatches.push('stale-managed-src(corrupt)');
    }
  }
  const claudeInstPlugPath = path.join(resolvedHome, '.claude', 'plugins', 'installed_plugins.json');
  if (fs.existsSync(claudeInstPlugPath)) {
    try {
      const instObj = sanitizePlainObject(JSON.parse(fs.readFileSync(claudeInstPlugPath, 'utf8')));
      const entries = instObj?.plugins?.[`${meta.slug}@${meta.slug}-local`];
      if (Array.isArray(entries)) {
        for (const ent of entries) {
          const cv = String(ent?.version || '').trim();
          if (cv && cv !== runtimeVersion) {
            mismatches.push(`claude-installed-cache(${cv}) != runtime(${runtimeVersion})`);
          }
        }
      }
    } catch {
      /* ignore */
    }
  }

  if (mismatches.length > 0) {
    return {
      ok: false,
      runtimeVersion,
      detail: `Version drift detected: ${mismatches.join('; ')}`,
    };
  }
  return {
    ok: true,
    runtimeVersion,
    detail: `version v${runtimeVersion} aligned across [${aligned.join(', ')}]`,
  };
}

export function runEurekaDoctor({ pluginDir = PLUGIN_SRC, homeDir, workspaceDir = '', mockBinDir = '' } = {}) {
  const customHomeProvided = Boolean(homeDir && path.resolve(homeDir) !== path.resolve(os.homedir()));
  const resolvedHome = path.resolve(homeDir || os.homedir());
  const resolvedWorkspace = workspaceDir ? path.resolve(workspaceDir) : '';
  const meta = readPluginMetadata(pluginDir);
  const validation = validatePlugin(pluginDir);

  const nodeMajor = Number(process.versions.node.split('.')[0]);
  const checks = [];
  checks.push({
    check: 'node-version',
    ok: nodeMajor >= 20,
    detail: `Node.js ${process.versions.node} (requires >= 20.0.0)`,
  });
  checks.push({
    check: 'plugin-spec-validation',
    ok: validation.ok && validation.warnings.length === 0,
    detail: validation.ok ? `0 errors, ${validation.warnings.length} warnings` : validation.errors.join('; '),
  });

  const detectedHosts = detectInstalledHosts({ homeDir: resolvedHome, customHomeProvided, mockBinDir });
  const availableCliRunners = detectAvailableCliRunners({
    scanSystemPath: !customHomeProvided || process.env.EUREKA_SCAN_SYSTEM_PATH === '1',
    mockBinDir,
  });

  const hubRoot = path.join(resolvedHome, `.${meta.slug}`);
  const runtimeDir = path.join(hubRoot, 'runtime');
  const launcherBinDir = path.join(hubRoot, 'bin');
  const receiptPath = path.join(hubRoot, 'install-receipt.json');
  const portableBoardMcpReady = fs.existsSync(path.join(runtimeDir, 'hooks', 'swarm-mcp-server.mjs'));
  const sourceHookFiles = fs.existsSync(path.join(pluginDir, 'hooks'))
    ? fs
        .readdirSync(path.join(pluginDir, 'hooks'), { withFileTypes: true })
        .filter((ent) => ent.isFile() && ent.name.endsWith('.mjs'))
        .map((ent) => ent.name)
    : [];
  const allSourceHooksInstalled = sourceHookFiles.every((f) => fs.existsSync(path.join(runtimeDir, 'hooks', f)));
  const selfUpdateExpected = fs.existsSync(path.join(pluginDir, 'hooks', 'lib-self-update.mjs'));
  const selfUpdateInstalled =
    !selfUpdateExpected ||
    (fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-self-update.mjs')) &&
      fs.existsSync(path.join(runtimeDir, 'hooks', 'self-update-cli.mjs')));
  const runtimeInstalled =
    fs.existsSync(path.join(runtimeDir, 'plugin.json')) &&
    allSourceHooksInstalled &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'pre-prompt-sticky.mjs')) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-sticky-session.mjs')) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-swarm-diagnostics.mjs')) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-write-attribution.mjs')) &&
    ['runtime-control', 'control-channel', 'state-lock', 'message-index', 'reactor-scheduler', 'context-router',
      'round-barrier', 'decision-packet', 'round-coordination',
      'candidate-lifecycle', 'experiment-evidence', 'experiment-journal', 'experiment-channel', 'feedback-gate']
      .every(name => fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-' + name + '.mjs'))) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-portal-collector.mjs')) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-portal-renderer.mjs')) &&
    selfUpdateInstalled &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'pre-tool-write.mjs')) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'pre-tool-bash.mjs')) &&
    fs.existsSync(path.join(runtimeDir, 'hooks', 'stop-gate.mjs')) &&
    portableBoardMcpReady &&
    fs.existsSync(path.join(runtimeDir, 'skills', meta.slug, 'SKILL.md'));

  const receiptExists = fs.existsSync(receiptPath);
  const receipt = receiptExists ? readExistingReceipt(receiptPath, meta) : null;
  if (receiptExists) {
    const versionAlignment = inspectInstalledVersionAlignment({
      meta,
      hubRoot,
      runtimeDir,
      resolvedHome,
      resolvedWorkspace,
    });
    const centralHubOk = runtimeInstalled && versionAlignment.ok;
    checks.push({
      check: 'central-runtime-hub',
      ok: centralHubOk,
      detail: !runtimeInstalled
        ? `Missing core hooks/skills (incl. swarm-mcp-server.mjs, lib-swarm-diagnostics.mjs, lib-write-attribution.mjs, lib-portal-collector.mjs, lib-portal-renderer.mjs, or plugin.json) in ${runtimeDir}`
        : !versionAlignment.ok
          ? versionAlignment.detail
          : `Runtime ready at ${runtimeDir} (portable MCP script present: ${portableBoardMcpReady}; ${versionAlignment.detail})`,
    });

    if (fs.existsSync(path.join(runtimeDir, 'hooks', 'lib-retro-curator.mjs'))) {
      const wisdomDir = path.join(hubRoot, 'wisdom');
      let wisdomHubReady = false;
      let wisdomDetail = `Missing or uninitialized wisdom hub at ${wisdomDir}`;
      try {
        const lst = fs.existsSync(wisdomDir) ? fs.lstatSync(wisdomDir) : null;
        const indexPath = path.join(wisdomDir, 'index.json');
        const methDir = path.join(wisdomDir, '01-methodology');
        const kbDir = path.join(wisdomDir, '02-knowledge-base');
        if (
          lst &&
          lst.isDirectory() &&
          !lst.isSymbolicLink() &&
          fs.existsSync(indexPath) &&
          fs.existsSync(methDir) &&
          fs.existsSync(kbDir)
        ) {
          const idx = sanitizePlainObject(JSON.parse(fs.readFileSync(indexPath, 'utf8')));
          if (Array.isArray(idx.methodology) && Array.isArray(idx.cards)) {
            wisdomHubReady = true;
            wisdomDetail = `Two-Layer Wisdom Hub ready at ${wisdomDir} (${idx.methodology.length} methodology rules, ${idx.cards.length} KB cards)`;
          }
        }
      } catch (err) {
        wisdomDetail = `Corrupt wisdom hub at ${wisdomDir}: ${err instanceof Error ? err.message : String(err)}`;
      }
      checks.push({
        check: 'wisdom-hub-ready',
        ok: wisdomHubReady,
        detail: wisdomDetail,
      });
    }

    const diagHealth = inspectDiagnosticsHubHealth(hubRoot);
    checks.push({
      check: 'diagnostics-hub-ready',
      ok: diagHealth.ok,
      detail: diagHealth.detail,
    });

    const portalHealth = inspectPortalHubHealth(hubRoot);
    checks.push({
      check: 'portal-hub-ready',
      ok: portalHealth.ok,
      detail: portalHealth.detail,
    });

    for (const m of receipt.mergedConfigs) {
      if (resolvedWorkspace && m.scope === 'workspace' && path.resolve(m.workspace || '') !== resolvedWorkspace) {
        continue;
      }
      const exists = fs.existsSync(m.path);
      checks.push({
        check: `merged-config:${m.target}:${path.basename(m.path)}`,
        ok: exists,
        detail: exists ? `Verified ${m.path}` : `Missing expected config ${m.path}`,
      });
    }
  } else {
    const diagHealth = inspectDiagnosticsHubHealth(hubRoot);
    checks.push({
      check: 'diagnostics-hub-ready',
      ok: diagHealth.ok,
      detail: diagHealth.detail,
    });

    const portalHealth = inspectPortalHubHealth(hubRoot);
    checks.push({
      check: 'portal-hub-ready',
      ok: portalHealth.ok,
      detail: portalHealth.detail,
    });
  }

  // Verify Gemini settings.json isolation invariant
  const geminiSettingsPath = path.join(resolvedHome, '.gemini', 'settings.json');
  let geminiSettingsClean = true;
  if (fs.existsSync(geminiSettingsPath)) {
    try {
      const raw = fs.readFileSync(geminiSettingsPath, 'utf8');
      if (raw.includes(meta.mcpServerName)) geminiSettingsClean = false;
    } catch {
      /* ignore unreadable user file */
    }
  }
  checks.push({
    check: 'gemini-settings-isolation',
    ok: geminiSettingsClean,
    detail: geminiSettingsClean
      ? '~/.gemini/settings.json is cleanly isolated from Antigravity/Gemini CLI cross-pollution'
      : `Unexpected ${meta.mcpServerName} reference inside ~/.gemini/settings.json`,
  });

  const ok = checks.every((c) => c.ok);
  return {
    ok,
    slug: meta.slug,
    version: meta.version,
    gitCommitSha: receipt?.gitCommitSha || null,
    nodeVersion: process.versions.node,
    homeDir: resolvedHome,
    workspaceDir: resolvedWorkspace || null,
    launcherBinDir,
    receiptInstalled: receiptExists,
    portableBoardMcpReady,
    executionModeDefault: availableCliRunners.length > 0 ? 'cli-concurrent' : 'ide-subagent',
    detectedHosts,
    availableCliRunners,
    checks,
  };
}

export const runDoctor = runEurekaDoctor;

function printHelp() {
  console.log(`Eureka Research Swarm Cross-Platform Installer (v2.8.0)

Usage:
  node install.mjs [options]

Options:
  --target <all|csv>      Target hosts: all, ${SUPPORTED_HOSTS.join(', ')}
  --workspace <dir>       Install workspace-scoped configs into <dir>
  --home <dir>            Override $HOME directory (for isolated testing/sandboxes)
  --dry-run               Preview targets and mutations without writing files
  --skip-tests            Skip post-install automated test suite execution
  --doctor                Run multi-host health & isolation diagnostics
  --json                  Emit structured JSON output
  --help, -h              Show this help message`);
}

const isMain =
  process.argv[1] &&
  (() => {
    const a = path.resolve(process.argv[1]);
    const b = path.resolve(import.meta.filename);
    if (a === b) return true;
    try {
      return fs.realpathSync(a) === fs.realpathSync(b);
    } catch {
      return false;
    }
  })();
if (isMain) {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    process.exit(0);
  }

  try {
    if (args.doctor) {
      const report = runEurekaDoctor({
        homeDir: typeof args.home === 'string' ? args.home : undefined,
        workspaceDir: typeof args.workspace === 'string' ? args.workspace : '',
        mockBinDir: process.env.EUREKA_MOCK_BIN_DIR || '',
      });
      if (args.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(`==> Eureka Research Swarm Doctor (${report.slug} v${report.version})`);
        console.log(`  Detected hosts       : ${report.detectedHosts.join(', ')}`);
        console.log(`  Available CLI runners: ${report.availableCliRunners.join(', ') || '(none -> IDE subagent mode)'}`);
        for (const c of report.checks) {
          console.log(`  [${c.ok ? 'PASS' : 'FAIL'}] ${c.check}: ${c.detail}`);
        }
      }
      process.exit(report.ok ? 0 : 1);
    }

    const res = installEurekaSwarm({
      homeDir: typeof args.home === 'string' ? args.home : undefined,
      workspaceDir: typeof args.workspace === 'string' ? args.workspace : '',
      targets: args.target,
      dryRun: Boolean(args['dry-run']),
      skipTests: Boolean(args['skip-tests']),
      mockBinDir: process.env.EUREKA_MOCK_BIN_DIR || '',
    });

    if (args.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      const modeTag = res.dryRun ? '[DRY-RUN] ' : '';
      console.log(`${modeTag}SUCCESS! Configured ${res.slug} v${res.version} (${res.scope}):`);
      for (const item of res.deployed) {
        console.log(`  - [${item.target}] -> ${item.location}`);
      }
      console.log(`Receipt recorded at: ${res.receiptPath}`);
    }
  } catch (err) {
    if (args.json) {
      console.log(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }, null, 2));
    } else {
      console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    }
    process.exit(1);
  }
}

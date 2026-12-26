#!/usr/bin/env node
/**
 * Lossless Receipt-Driven Uninstaller for Eureka Research Swarm (v2.8.0).
 *
 * Reads `<home>/.<slug>/install-receipt.json` to surgically strip ONLY Eureka's managed keys,
 * sections, hooks, custom modes, and shell directories while preserving 100% of user settings
 * (both pre-install and post-install edits), `<home>/.<slug>/wisdom/`, `<home>/.<slug>/diagnostics/`,
 * `<home>/.<slug>/www/`, and `<home>/.<slug>/portal-host.json` unless `--purge-wisdom`,
 * `--purge-diagnostics`, or `--purge-portal` is explicitly passed.
 */
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { normalizeTargetList, parseCliArgs } from './install.mjs';
import {
  readPluginMetadata,
  removePathForce,
  sanitizePlainObject,
  stripCodexConfigToml,
  stripHooksJson,
  stripRoomodesJson,
} from './scripts/host-adapters.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname);
const PLUGIN_SRC = path.join(REPO_ROOT, 'plugin');

function pruneEmptyLeafParent(filePath, stopDir) {
  let cur = path.dirname(path.resolve(filePath));
  const resolvedStop = stopDir ? path.resolve(stopDir) : '';
  for (let depth = 0; depth < 4; depth++) {
    if (!cur || cur === path.dirname(cur)) break;
    if (resolvedStop && (cur === resolvedStop || !cur.startsWith(resolvedStop))) break;
    try {
      const entries = fs.readdirSync(cur);
      if (entries.length === 0) {
        fs.rmdirSync(cur);
        cur = path.dirname(cur);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
}

function unmergeSingleConfig(entry, slug, dryRun) {
  const filePath = path.resolve(entry.path);
  const backupPath = entry.backupPath ? path.resolve(entry.backupPath) : `${filePath}.eureka.bak`;
  if (!fs.existsSync(filePath)) {
    if (!dryRun && fs.existsSync(backupPath)) removePathForce(backupPath);
    return { path: filePath, action: 'already-absent' };
  }

  let action = 'updated';
  if (entry.format === 'json-keys') {
    const rawObj = sanitizePlainObject(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    const preTopSet = new Set(Array.isArray(entry.preExistingTopKeys) ? entry.preExistingTopKeys : []);
    for (const kp of entry.keyPaths || []) {
      if (!Array.isArray(kp) || kp.length !== 2) continue;
      const [topKey, subKey] = kp;
      if (rawObj[topKey] && typeof rawObj[topKey] === 'object' && !Array.isArray(rawObj[topKey])) {
        const nextSub = { ...rawObj[topKey] };
        delete nextSub[subKey];
        if (Object.keys(nextSub).length === 0 && !preTopSet.has(topKey)) {
          delete rawObj[topKey];
        } else {
          rawObj[topKey] = nextSub;
        }
      }
    }
    const remainingUserKeys = Object.keys(rawObj).filter((k) => k !== '$schema');
    if (!entry.existedBefore && remainingUserKeys.length === 0) {
      if (!dryRun) removePathForce(filePath);
      action = 'deleted-empty';
    } else if (!dryRun) {
      fs.writeFileSync(filePath, JSON.stringify(rawObj, null, 2) + '\n', 'utf8');
    }
  } else if (entry.format === 'toml') {
    const prevText = fs.readFileSync(filePath, 'utf8');
    const stripped = stripCodexConfigToml(prevText, slug);
    if (!entry.existedBefore && !stripped.trim()) {
      if (!dryRun) removePathForce(filePath);
      action = 'deleted-empty';
    } else if (!dryRun) {
      fs.writeFileSync(filePath, stripped, 'utf8');
    }
  } else if (entry.format === 'hooks-json') {
    const rawObj = sanitizePlainObject(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    const stripped = stripHooksJson(rawObj, {
      slug,
      commands: Array.isArray(entry.hookCommands) ? entry.hookCommands : [],
    });
    const hasRemainingHooks = stripped.hooks && Object.keys(stripped.hooks).length > 0;
    const otherKeys = Object.keys(stripped).filter((k) => k !== 'hooks' && k !== 'version');
    if (!entry.existedBefore && !hasRemainingHooks && otherKeys.length === 0) {
      if (!dryRun) removePathForce(filePath);
      action = 'deleted-empty';
    } else if (!dryRun) {
      fs.writeFileSync(filePath, JSON.stringify(stripped, null, 2) + '\n', 'utf8');
    }
  } else if (entry.format === 'roomodes') {
    const rawObj = sanitizePlainObject(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    const stripped = stripRoomodesJson(rawObj, {
      modeSlugs: Array.isArray(entry.modeSlugs) ? entry.modeSlugs : [],
      slug,
    });
    const otherKeys = Object.keys(stripped).filter((k) => k !== 'customModes');
    if (!entry.existedBefore && stripped.customModes.length === 0 && otherKeys.length === 0) {
      if (!dryRun) removePathForce(filePath);
      action = 'deleted-empty';
    } else if (!dryRun) {
      fs.writeFileSync(filePath, JSON.stringify(stripped, null, 2) + '\n', 'utf8');
    }
  }

  if (!dryRun && fs.existsSync(backupPath)) {
    removePathForce(backupPath);
  }
  return { path: filePath, action };
}

export function uninstallEurekaSwarm({
  pluginDir = PLUGIN_SRC,
  homeDir,
  workspaceDir = '',
  targets: rawTargets,
  dryRun = false,
  purgeWisdom = false,
  purgeDiagnostics = false,
  purgePortal = false,
} = {}) {
  const resolvedHome = path.resolve(homeDir || os.homedir());
  const resolvedWorkspace = workspaceDir ? path.resolve(workspaceDir) : '';
  const hasWorkspace = Boolean(resolvedWorkspace);
  const meta = readPluginMetadata(pluginDir);
  const targetFilter = normalizeTargetList(rawTargets, { hasWorkspace });
  const targetSet = targetFilter ? new Set(targetFilter) : null;

  const hubRoot = path.join(resolvedHome, `.${meta.slug}`);
  const wisdomDir = path.resolve(hubRoot, 'wisdom');
  const diagnosticsDir = path.resolve(hubRoot, 'diagnostics');
  const portalWebDir = path.resolve(hubRoot, 'www');
  const portalHostConfigPath = path.resolve(hubRoot, 'portal-host.json');
  const imageProviderConfigPath = path.resolve(hubRoot, 'image-provider.json');
  const receiptPath = path.join(hubRoot, 'install-receipt.json');

  const removedPaths = [];
  const unmergedConfigs = [];

  const matchesSelection = (item) => {
    if (hasWorkspace) {
      if (item.scope !== 'workspace') return false;
      if (path.resolve(item.workspace || '') !== resolvedWorkspace) return false;
    } else if (item.scope !== 'global') {
      return false;
    }
    if (targetSet && !targetSet.has(item.target)) return false;
    return true;
  };

  if (fs.existsSync(receiptPath)) {
    const rawReceipt = sanitizePlainObject(JSON.parse(fs.readFileSync(receiptPath, 'utf8')));
    const allOwned = Array.isArray(rawReceipt.ownedPaths) ? rawReceipt.ownedPaths : [];
    const allMerged = Array.isArray(rawReceipt.mergedConfigs) ? rawReceipt.mergedConfigs : [];

    const matchedMerged = [];
    const remainingMerged = [];
    for (const m of allMerged) {
      if (matchesSelection(m)) matchedMerged.push(m);
      else remainingMerged.push(m);
    }

    // Deduplicate file unmerges by resolved path while combining keyPaths/hookCommands/modeSlugs if needed
    for (const m of matchedMerged) {
      const stillReferenced = remainingMerged.some((r) => path.resolve(r.path) === path.resolve(m.path));
      if (!stillReferenced) {
        unmergedConfigs.push(unmergeSingleConfig(m, meta.slug, dryRun));
      }
    }

    const matchedOwned = [];
    let remainingOwned = [];
    for (const o of allOwned) {
      if (matchesSelection(o)) matchedOwned.push(o);
      else remainingOwned.push(o);
    }

    // When all global host targets have been uninstalled (e.g. via `--target all` or removing the last remaining host),
    // automatically sweep shared global `runtime-bin` (`<hubRoot>/bin`) too.
    if (!hasWorkspace) {
      const hasRemainingGlobalHosts =
        remainingMerged.some((m) => m.scope === 'global') ||
        remainingOwned.some((o) => o.scope === 'global' && o.target !== 'runtime-bin');
      if (!hasRemainingGlobalHosts) {
        const nextRemaining = [];
        for (const o of remainingOwned) {
          if (o.scope === 'global' && o.target === 'runtime-bin') matchedOwned.push(o);
          else nextRemaining.push(o);
        }
        remainingOwned = nextRemaining;
      }
    }

    const remainingPathSet = new Set(remainingOwned.map((o) => path.resolve(o.path)));
    for (const o of matchedOwned) {
      const absPath = path.resolve(o.path);
      if (remainingPathSet.has(absPath)) continue;
      // Protect persistent Two-Layer Scientist Wisdom Hub unless --purge-wisdom is explicitly passed
      if (!purgeWisdom && (absPath === wisdomDir || absPath.startsWith(`${wisdomDir}${path.sep}`))) {
        continue;
      }
      // Protect persistent Swarm Self-Diagnostics Blackbox unless --purge-diagnostics is explicitly passed
      if (!purgeDiagnostics && (absPath === diagnosticsDir || absPath.startsWith(`${diagnosticsDir}${path.sep}`))) {
        continue;
      }
      // Never delete persistent user 0600 third-party image relay credentials (`image-provider.json`)
      if (absPath === imageProviderConfigPath) {
        continue;
      }
      // Protect persistent Interactive Research Web Portal Hub unless --purge-portal is explicitly passed
      if (
        !purgePortal &&
        (absPath === portalWebDir ||
          absPath.startsWith(`${portalWebDir}${path.sep}`) ||
          absPath === portalHostConfigPath)
      ) {
        continue;
      }
      if (fs.existsSync(absPath) || (() => { try { fs.lstatSync(absPath); return true; } catch { return false; } })()) {
        if (!dryRun) {
          removePathForce(absPath);
          pruneEmptyLeafParent(absPath, hasWorkspace ? resolvedWorkspace : resolvedHome);
        }
        removedPaths.push(absPath);
      }
    }

    // Clean Claude/Codex local plugin caches & installed_plugins.json / known_marketplaces.json entries on global uninstall
    if (!hasWorkspace && !dryRun) {
      if (!targetSet || targetSet.has('claude')) {
        const claudePluginsDir = path.join(resolvedHome, '.claude', 'plugins');
        const claudeCacheLocal = path.join(claudePluginsDir, 'cache', `${meta.slug}-local`);
        if (fs.existsSync(claudeCacheLocal)) {
          removePathForce(claudeCacheLocal);
          removedPaths.push(claudeCacheLocal);
        }
        const instPlugPath = path.join(claudePluginsDir, 'installed_plugins.json');
        if (fs.existsSync(instPlugPath)) {
          try {
            const instObj = sanitizePlainObject(JSON.parse(fs.readFileSync(instPlugPath, 'utf8')));
            const pKey = `${meta.slug}@${meta.slug}-local`;
            if (instObj.plugins && typeof instObj.plugins === 'object' && Object.hasOwn(instObj.plugins, pKey)) {
              delete instObj.plugins[pKey];
              fs.writeFileSync(instPlugPath, JSON.stringify(instObj, null, 2) + '\n', 'utf8');
            }
          } catch {
            /* ignore malformed third-party file */
          }
          if (fs.existsSync(`${instPlugPath}.eureka.bak`)) removePathForce(`${instPlugPath}.eureka.bak`);
        }
        const knownMktPath = path.join(claudePluginsDir, 'known_marketplaces.json');
        if (fs.existsSync(knownMktPath)) {
          try {
            const mktObj = sanitizePlainObject(JSON.parse(fs.readFileSync(knownMktPath, 'utf8')));
            const mKey = `${meta.slug}-local`;
            if (Object.hasOwn(mktObj, mKey)) {
              delete mktObj[mKey];
              fs.writeFileSync(knownMktPath, JSON.stringify(mktObj, null, 2) + '\n', 'utf8');
            }
          } catch {
            /* ignore malformed third-party file */
          }
          if (fs.existsSync(`${knownMktPath}.eureka.bak`)) removePathForce(`${knownMktPath}.eureka.bak`);
        }
      }
      if (!targetSet || targetSet.has('codex')) {
        const codexCacheLocal = path.join(resolvedHome, '.codex', 'plugins', 'cache', `${meta.slug}-local`);
        if (fs.existsSync(codexCacheLocal)) {
          removePathForce(codexCacheLocal);
          removedPaths.push(codexCacheLocal);
        }
      }
    }

    // Update or remove receipt & central runtime hub when nothing remains (preserving wisdom/ & image-provider.json)
    if (remainingOwned.length === 0 && remainingMerged.length === 0) {
      if (!dryRun) {
        removePathForce(path.join(hubRoot, 'runtime'));
        removePathForce(path.join(hubRoot, 'hosts'));
        removePathForce(path.join(hubRoot, 'update-state.json'));
        removePathForce(receiptPath);
        const managedSrcDir = path.join(resolvedHome, `.${meta.slug}-src`);
        try {
          if (fs.existsSync(managedSrcDir) && !fs.lstatSync(managedSrcDir).isSymbolicLink()) {
            let isDirtyGit = false;
            if (fs.existsSync(path.join(managedSrcDir, '.git'))) {
              const stRes = spawnSync('git', ['status', '--porcelain'], {
                cwd: managedSrcDir,
                encoding: 'utf8',
                timeout: 2000,
                windowsHide: true,
                env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
              });
              isDirtyGit = stRes.status !== 0 || Boolean(stRes.stdout && stRes.stdout.trim().length > 0);
            }
            if (!isDirtyGit) {
              removePathForce(managedSrcDir);
              removedPaths.push(managedSrcDir);
            }
          }
        } catch {
          /* ignore */
        }
        try {
          if (fs.existsSync(hubRoot) && fs.readdirSync(hubRoot).length === 0) {
            fs.rmdirSync(hubRoot);
          }
        } catch {
          /* keep hubRoot when wisdom/ or runtime state files exist */
        }
      }
      removedPaths.push(path.join(hubRoot, 'runtime'));
    } else if (!dryRun) {
      const rawSha = typeof rawReceipt.gitCommitSha === 'string' ? rawReceipt.gitCommitSha.trim().toLowerCase() : '';
      const nextReceipt = {
        schemaVersion: 1,
        slug: meta.slug,
        version: meta.version,
        gitCommitSha: /^[0-9a-f]{40}$/.test(rawSha) ? rawSha : null,
        sourceRepoDir:
          typeof rawReceipt.sourceRepoDir === 'string' && rawReceipt.sourceRepoDir.trim()
            ? rawReceipt.sourceRepoDir.trim()
            : null,
        updatedAt: new Date().toISOString(),
        ownedPaths: remainingOwned,
        mergedConfigs: remainingMerged,
      };
      fs.writeFileSync(receiptPath, JSON.stringify(nextReceipt, null, 2) + '\n', 'utf8');
    }
  } else {
    // Legacy v1.4.0 fallback when no install-receipt.json exists yet
    const legacyDest = hasWorkspace
      ? path.join(resolvedWorkspace, '.agents', 'plugins', meta.slug)
      : path.join(resolvedHome, '.gemini', 'config', 'plugins', meta.slug);
    if ((!targetSet || targetSet.has('antigravity')) && fs.existsSync(legacyDest)) {
      if (!dryRun) removePathForce(legacyDest);
      removedPaths.push(legacyDest);
    }
  }

  // Only remove <home>/.<slug>/wisdom when --purge-wisdom is explicitly passed
  if (purgeWisdom) {
    const wisdomExists =
      fs.existsSync(wisdomDir) ||
      (() => {
        try {
          fs.lstatSync(wisdomDir);
          return true;
        } catch {
          return false;
        }
      })();
    if (wisdomExists) {
      if (!dryRun) {
        removePathForce(wisdomDir);
        try {
          if (fs.existsSync(hubRoot) && fs.readdirSync(hubRoot).length === 0) {
            fs.rmdirSync(hubRoot);
          }
        } catch (err) {
          if (!err || !['ENOTEMPTY', 'ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
            throw err;
          }
        }
      }
      if (!removedPaths.includes(wisdomDir)) {
        removedPaths.push(wisdomDir);
      }
    }
  }

  // Only remove <home>/.<slug>/diagnostics when --purge-diagnostics is explicitly passed
  if (purgeDiagnostics) {
    const diagnosticsExists =
      fs.existsSync(diagnosticsDir) ||
      (() => {
        try {
          fs.lstatSync(diagnosticsDir);
          return true;
        } catch {
          return false;
        }
      })();
    if (diagnosticsExists) {
      if (!dryRun) {
        removePathForce(diagnosticsDir);
        try {
          if (fs.existsSync(hubRoot) && fs.readdirSync(hubRoot).length === 0) {
            fs.rmdirSync(hubRoot);
          }
        } catch (err) {
          if (!err || !['ENOTEMPTY', 'ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
            throw err;
          }
        }
      }
      if (!removedPaths.includes(diagnosticsDir)) {
        removedPaths.push(diagnosticsDir);
      }
    }
  }

  // Only remove <home>/.<slug>/www and <home>/.<slug>/portal-host.json when --purge-portal is explicitly passed
  if (purgePortal) {
    for (const portalPath of [portalWebDir, portalHostConfigPath]) {
      const portalExists =
        fs.existsSync(portalPath) ||
        (() => {
          try {
            fs.lstatSync(portalPath);
            return true;
          } catch {
            return false;
          }
        })();
      if (portalExists) {
        if (!dryRun) {
          removePathForce(portalPath);
        }
        if (!removedPaths.includes(portalPath)) {
          removedPaths.push(portalPath);
        }
      }
    }
    if (!dryRun) {
      try {
        if (fs.existsSync(hubRoot) && fs.readdirSync(hubRoot).length === 0) {
          fs.rmdirSync(hubRoot);
        }
      } catch (err) {
        if (!err || !['ENOTEMPTY', 'ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
          throw err;
        }
      }
    }
  }

  return {
    ok: true,
    dryRun,
    purgeWisdom: Boolean(purgeWisdom),
    purgeDiagnostics: Boolean(purgeDiagnostics),
    purgePortal: Boolean(purgePortal),
    slug: meta.slug,
    scope: hasWorkspace ? 'workspace' : 'global',
    homeDir: resolvedHome,
    workspaceDir: resolvedWorkspace || null,
    removedPaths,
    unmergedConfigs,
  };
}

function printHelp() {
  console.log(`Eureka Research Swarm Lossless Uninstaller (v2.8.0)

Usage:
  node uninstall.mjs [options]

Options:
  --target <all|csv>      Uninstall only specified target hosts
  --workspace <dir>       Uninstall workspace-scoped configs from <dir>
  --home <dir>            Override $HOME directory (for isolated testing/sandboxes)
  --purge-wisdom          Also delete persistent Two-Layer Scientist Wisdom Hub (<home>/.<slug>/wisdom)
  --purge-diagnostics     Also delete persistent Swarm Self-Diagnostics Blackbox (<home>/.<slug>/diagnostics)
  --purge-portal          Also delete persistent Interactive Web Portal Hub (<home>/.<slug>/www & portal-host.json)
  --dry-run               Preview removals without mutating disk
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
    const res = uninstallEurekaSwarm({
      homeDir: typeof args.home === 'string' ? args.home : undefined,
      workspaceDir: typeof args.workspace === 'string' ? args.workspace : '',
      targets: args.target,
      dryRun: Boolean(args['dry-run']),
      purgeWisdom: Boolean(args['purge-wisdom']),
      purgeDiagnostics: Boolean(args['purge-diagnostics']),
      purgePortal: Boolean(args['purge-portal']),
    });
    if (args.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      const modeTag = res.dryRun ? '[DRY-RUN] ' : '';
      if (res.removedPaths.length === 0 && res.unmergedConfigs.length === 0) {
        console.log(`${modeTag}Nothing to remove for '${res.slug}' (${res.scope}).`);
      } else {
        console.log(
          `${modeTag}Removed '${res.slug}' (${res.scope}): ${res.removedPaths.length} path(s) deleted, ${res.unmergedConfigs.length} config(s) cleanly unmerged.`
        );
      }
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

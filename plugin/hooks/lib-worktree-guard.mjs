/**
 * External TCB Workspace Snapshot & <10ms Byte-Exact Post-Turn Rollback Engine (v2.8.0).
 *
 * Delegates declarative role partitions, TCB seal/control-artifact verification, Tier-0 invariant
 * classification, and 3-outcome concurrent peer adjudication to `./lib-workspace-policy.mjs`.
 * All snapshots and content-addressed file blobs live strictly OUTSIDE the workspace inside `<stateRoot()>/guards/`.
 */
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  baseShardRole,
  checkSwarmOwnership,
  clearReadOnlyAttributes,
  isCuratorRole,
  isPlainObject,
  isReproducerRole,
  isVerifierRole,
  ownershipFilePath,
  pluginSlug,
  readProjectConfig,
  readWorktreeLink,
  resolveCanonicalProjectRoot,
  sanitizeAcceptedWorkspaceRelPath,
  stateRoot,
} from './lib-swarm-scope.mjs';
import {
  POST_TURN_OUTCOMES,
  adjudicatePostTurnViolation,
  collectActiveRosterRoles,
  readPrefixSha256,
  verifySealedControlArtifact,
} from './lib-workspace-policy.mjs';
import {
  computeFileSha256OrNull,
  readDecisionGovernanceSeal,
  writeDecisionGovernanceSeal,
} from './lib-decision-gate.mjs';
import {
  readRetroGovernanceSeal,
  writeRetroGovernanceSeal,
} from './lib-retro-curator.mjs';
import {
  queryPathWriteAttribution,
  readWorkspaceWriteAttribution,
} from './lib-write-attribution.mjs';
import { recordSwarmDiagnosticIncident } from './lib-swarm-diagnostics.mjs';

export { clearReadOnlyAttributes, readWorktreeLink, resolveCanonicalProjectRoot };

const MAX_BLOB_BACKUP_BYTES = 16 * 1024 * 1024;

const SKIPPED_ROOT_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', '__pycache__']);

export function guardsDir() {
  const d = path.join(stateRoot(), 'guards');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function snapshotsDir() {
  const d = path.join(guardsDir(), 'snapshots');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

function acceptedTreesDir() {
  const d = path.join(guardsDir(), 'accepted-trees');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function workspaceGuardHash(resolvedCwd) {
  const abs = path.resolve(resolvedCwd || process.cwd());
  const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
  return crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
}

function acceptedTreeFilePath(resolvedCwd) {
  return path.join(acceptedTreesDir(), `${workspaceGuardHash(resolvedCwd)}.json`);
}

export function readAcceptedWorkspaceState(cwd = process.cwd()) {
  const file = acceptedTreeFilePath(path.resolve(cwd));
  try {
    const lst = fs.lstatSync(file);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isPlainObject(parsed) || !isPlainObject(parsed.files)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function readPortalGovernanceSeal(cwd = process.cwd()) {
  const file = path.join(guardsDir(), 'portal-seals', `${workspaceGuardHash(path.resolve(cwd))}.json`);
  try {
    const lst = fs.lstatSync(file);
    if (lst.isSymbolicLink() || !lst.isFile()) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isPlainObject(parsed) || !isPlainObject(parsed.files)) return null;
    const files = {};
    for (const [k, v] of Object.entries(parsed.files)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && typeof v === 'string' && /^[a-f0-9]{64}$/i.test(v)) {
        files[k] = v.toLowerCase();
      }
    }
    const dirs = {};
    if (isPlainObject(parsed.dirs)) {
      for (const [k, v] of Object.entries(parsed.dirs)) {
        if (!FORBIDDEN_OBJECT_KEYS.has(k) && v === true) {
          dirs[k] = true;
        }
      }
    }
    return { files, dirs };
  } catch {
    return null;
  }
}

export function deletePreTurnSnapshot(snapshotId) {
  const id = String(snapshotId || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{8,96}$/.test(id)) return false;
  try {
    const p = path.join(snapshotsDir(), `${id}.json`);
    if (fs.existsSync(p)) {
      fs.rmSync(p, { force: true });
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

function readBoardHeadSeqSafe(resolvedCwd, slug) {
  let root = resolvedCwd;
  try {
    root = resolveCanonicalProjectRoot(resolvedCwd, slug);
  } catch {
    root = resolvedCwd;
  }
  const metaPath = path.join(root, `.${slug}`, 'board', 'meta.json');
  try {
    const lst = fs.lstatSync(metaPath);
    if (lst.isSymbolicLink() || !lst.isFile()) return 0;
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    return Number.isInteger(meta?.headSeq) && meta.headSeq >= 0 ? meta.headSeq : 0;
  } catch {
    return 0;
  }
}

function blobFilePath(sha256) {
  const clean = String(sha256 || '').toLowerCase();
  const shard = clean.slice(0, 2) || '00';
  return path.join(guardsDir(), 'blobs', shard, `${clean}.blob`);
}

function writeContentAddressedBlob(buf, sha256) {
  const target = blobFilePath(sha256);
  if (fs.existsSync(target)) return target;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmp, buf);
  try {
    fs.renameSync(tmp, target);
  } catch {
    fs.copyFileSync(tmp, target);
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
  }
  return target;
}

function shouldSkipRelativePath(relPosix, slug) {
  if (!relPosix) return false;
  const ctrlPrefix = `.${slug}`;
  for (const sub of ['board', 'worktrees', 'diagnostics', 'decision.lock', 'retro.lock']) {
    if (relPosix === `${ctrlPrefix}/${sub}` || relPosix.startsWith(`${ctrlPrefix}/${sub}/`)) return true;
  }
  return /^work\/experiments\/[^/]+\/[^/]+\/artifacts(?:\/|$)/i.test(relPosix);
}

function isInlineBackedControlFile(relPosix, slug) {
  return (
    relPosix.startsWith(`.${slug}/`) ||
    relPosix === 'work/plan/DECISION_BRIEF.md' ||
    relPosix === 'work/plan/RETRO_REPORT.md'
  );
}

function buildSingleFileGuardEntry(fullPath, relPosix, slug, storeBlobs = true, knownStat = null) {
  let lst = knownStat;
  if (!lst) {
    try {
      lst = fs.lstatSync(fullPath);
    } catch {
      return null;
    }
  }
  if (!lst.isFile() || lst.isSymbolicLink()) return null;
  const size = lst.size;
  const mode = lst.mode & 0o777;
  if (size <= MAX_BLOB_BACKUP_BYTES) {
    try {
      const buf = fs.readFileSync(fullPath);
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      if (storeBlobs) {
        writeContentAddressedBlob(buf, sha256);
      }
      const entryObj = {
        size,
        mode,
        mtimeMs: lst.mtimeMs,
        sha256,
        hasBlob: storeBlobs || fs.existsSync(blobFilePath(sha256)),
      };
      if (storeBlobs && size <= 256 * 1024 && isInlineBackedControlFile(relPosix, slug)) {
        entryObj.inlineBase64 = buf.toString('base64');
      }
      return entryObj;
    } catch {
      return null;
    }
  }
  return {
    size,
    mode,
    mtimeMs: lst.mtimeMs,
    sha256: null,
    hasBlob: false,
  };
}

/**
 * Single source-of-truth predicate matching 100% of paths walked by
 * `scanGuardedWorkspaceTree(..., { onlyControlPlane: true })`.
 */
export function isControlPlaneScannedPath(relPosix, slug = pluginSlug()) {
  if (typeof relPosix !== 'string' || !relPosix) return false;
  return (
    relPosix === `.${slug}` ||
    relPosix.startsWith(`.${slug}/`) ||
    relPosix === 'work' ||
    relPosix === 'work/plan' ||
    relPosix === 'work/plan/DECISION_BRIEF.md' ||
    relPosix === 'work/plan/RETRO_REPORT.md'
  );
}

/**
 * Scans workspace files, directories, and symlinks for guard diffing (`<10ms` typical latency).
 */
export function scanGuardedWorkspaceTree(
  resolvedCwd,
  slug = pluginSlug(),
  storeBlobs = false,
  { onlyControlPlane = false } = {}
) {
  const files = Object.create(null);
  const symlinks = Object.create(null);
  const dirs = Object.create(null);
  const absStateRoot = path.resolve(stateRoot());
  const cmpStateRoot = process.platform === 'win32' ? absStateRoot.toLowerCase() : absStateRoot;

  const recordSingleFile = (fullPath, relPosix, lst) => {
    const entry = buildSingleFileGuardEntry(fullPath, relPosix, slug, storeBlobs, lst);
    if (entry) files[relPosix] = entry;
  };

  const walk = (absDir, relPrefix) => {
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!relPrefix && SKIPPED_ROOT_DIRS.has(entry.name)) continue;
      if (entry.name === '__pycache__') continue;
      const fullPath = path.join(absDir, entry.name);
      const cmpFull = process.platform === 'win32' ? fullPath.toLowerCase() : fullPath;
      if (cmpFull === cmpStateRoot) continue;
      const relPosix = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (shouldSkipRelativePath(relPosix, slug)) continue;

      let lst;
      try {
        lst = fs.lstatSync(fullPath);
      } catch {
        continue;
      }

      if (lst.isSymbolicLink()) {
        symlinks[relPosix] = true;
      } else if (lst.isDirectory()) {
        dirs[relPosix] = lst.mode & 0o777;
        walk(fullPath, relPosix);
      } else if (lst.isFile()) {
        recordSingleFile(fullPath, relPosix, lst);
      }
    }
  };

  if (fs.existsSync(resolvedCwd)) {
    if (onlyControlPlane) {
      const ctrlRel = `.${slug}`;
      const ctrlAbs = path.join(resolvedCwd, ctrlRel);
      try {
        const ctrlSt = fs.lstatSync(ctrlAbs);
        if (ctrlSt.isSymbolicLink()) {
          symlinks[ctrlRel] = true;
        } else if (ctrlSt.isDirectory()) {
          dirs[ctrlRel] = ctrlSt.mode & 0o777;
          walk(ctrlAbs, ctrlRel);
        }
      } catch {
        /* control dir absent */
      }
      for (const relCheck of ['work', 'work/plan', 'work/plan/DECISION_BRIEF.md', 'work/plan/RETRO_REPORT.md']) {
        const absCheck = path.join(resolvedCwd, ...relCheck.split('/'));
        try {
          const st = fs.lstatSync(absCheck);
          if (st.isSymbolicLink()) {
            symlinks[relCheck] = true;
          } else if ((relCheck === 'work/plan/DECISION_BRIEF.md' || relCheck === 'work/plan/RETRO_REPORT.md') && st.isFile()) {
            recordSingleFile(absCheck, relCheck, st);
          } else if ((relCheck === 'work' || relCheck === 'work/plan') && st.isDirectory()) {
            dirs[relCheck] = st.mode & 0o777;
          }
        } catch {
          /* absent */
        }
      }
    } else {
      walk(resolvedCwd, '');
    }
  }
  return { files, symlinks, dirs };
}

function addParentDirsToKeepSet(relPosix, keepDirsSet) {
  if (!keepDirsSet || typeof relPosix !== 'string') return;
  const parts = relPosix.split('/');
  let acc = '';
  for (let i = 0; i < parts.length - 1; i++) {
    acc = acc ? `${acc}/${parts[i]}` : parts[i];
    keepDirsSet.add(acc);
  }
}

function pruneEmptyParentDirs(absFile, stopRoot, keepDirsSet = null) {
  const resolvedStop = path.resolve(stopRoot);
  let cur = path.dirname(path.resolve(absFile));
  while (cur !== resolvedStop && cur.startsWith(resolvedStop + path.sep)) {
    const relDir = path.relative(resolvedStop, cur).replace(/\\/g, '/');
    if (keepDirsSet && keepDirsSet.has(relDir)) break;
    try {
      const entries = fs.readdirSync(cur);
      if (entries.length > 0) break;
      clearReadOnlyAttributes(cur);
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch {
      break;
    }
  }
}

function placeRestoredTempFile(tmpPath, absTarget, oldEntry) {
  try {
    clearReadOnlyAttributes(absTarget);
    fs.renameSync(tmpPath, absTarget);
  } catch {
    clearReadOnlyAttributes(absTarget);
    fs.copyFileSync(tmpPath, absTarget);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
  }
  if (typeof oldEntry.mode === 'number') {
    try {
      fs.chmodSync(absTarget, oldEntry.mode);
    } catch {
      /* ignore */
    }
  }
  try {
    const verifySha = crypto.createHash('sha256').update(fs.readFileSync(absTarget)).digest('hex');
    return !oldEntry.sha256 || verifySha === oldEntry.sha256;
  } catch {
    return false;
  }
}

function restoreFileFromSnapshotEntry(resolvedCwd, relPosix, oldEntry) {
  const absTarget = path.join(resolvedCwd, ...relPosix.split('/'));
  try {
    const lst = fs.lstatSync(absTarget);
    if (lst.isSymbolicLink()) {
      fs.rmSync(absTarget, { recursive: true, force: true });
    } else if (lst.isDirectory()) {
      clearReadOnlyAttributes(absTarget);
      fs.rmSync(absTarget, { recursive: true, force: true });
    } else if (lst.isFile()) {
      clearReadOnlyAttributes(absTarget);
    }
  } catch {
    /* target was deleted */
  }

  const parentDir = path.dirname(absTarget);
  clearReadOnlyAttributes(parentDir);

  if (typeof oldEntry.inlineBase64 === 'string') {
    fs.mkdirSync(parentDir, { recursive: true });
    const tmp = `${absTarget}.guard-restore.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, Buffer.from(oldEntry.inlineBase64, 'base64'));
    if (placeRestoredTempFile(tmp, absTarget, oldEntry)) return true;
  }

  if (oldEntry.sha256) {
    const blobPath = blobFilePath(oldEntry.sha256);
    if (fs.existsSync(blobPath)) {
      fs.mkdirSync(parentDir, { recursive: true });
      const tmp = `${absTarget}.guard-restore.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
      fs.copyFileSync(blobPath, tmp);
      return placeRestoredTempFile(tmp, absTarget, oldEntry);
    }
  }

  // Fallback for oversized (>16MB) tracked files via `git checkout --`
  try {
    clearReadOnlyAttributes(absTarget);
    execFileSync('git', ['checkout', '--', relPosix], {
      cwd: resolvedCwd,
      windowsHide: true,
      stdio: 'ignore',
      timeout: 5000,
    });
    if (typeof oldEntry.mode === 'number' && fs.existsSync(absTarget)) {
      try {
        fs.chmodSync(absTarget, oldEntry.mode);
      } catch {
        /* ignore */
      }
    }
    return fs.existsSync(absTarget);
  } catch {
    return false;
  }
}

function appendSecurityAuditEvent(canonicalRoot, slug, eventObj) {
  try {
    const ctrlDir = path.join(canonicalRoot, `.${slug}`);
    if (!fs.existsSync(ctrlDir)) return;
    const boardDir = path.join(ctrlDir, 'board');
    fs.mkdirSync(boardDir, { recursive: true });
    const logPath = path.join(boardDir, 'security-events.jsonl');
    fs.appendFileSync(logPath, JSON.stringify({ ...eventObj, timestamp: new Date().toISOString() }) + '\n', 'utf8');
  } catch {
    /* non-fatal audit log */
  }
}

function readCurrentOwnershipMapSafe(resolvedCwd) {
  const ownPath = ownershipFilePath(resolvedCwd);
  if (!fs.existsSync(ownPath)) return null;
  try {
    const parsedOwn = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
    return isPlainObject(parsedOwn) ? parsedOwn : null;
  } catch {
    return null;
  }
}

function areGuardTreesEquivalent(aFiles, bFiles, aDirs, bDirs, aProj, bProj, aOwn, bOwn) {
  if (!isPlainObject(aFiles) || !isPlainObject(bFiles)) return false;
  const aKeys = Object.keys(aFiles);
  const bKeys = Object.keys(bFiles);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!Object.hasOwn(bFiles, k)) return false;
    const af = aFiles[k];
    const bf = bFiles[k];
    if (!af || !bf || af.sha256 !== bf.sha256 || af.size !== bf.size) return false;
  }
  const adKeys = Object.keys(isPlainObject(aDirs) ? aDirs : {});
  const bdKeys = Object.keys(isPlainObject(bDirs) ? bDirs : {});
  if (adKeys.length !== bdKeys.length) return false;
  for (const d of adKeys) {
    if (!Object.hasOwn(bDirs, d)) return false;
  }
  if (JSON.stringify(aProj ?? null) !== JSON.stringify(bProj ?? null)) return false;
  if (JSON.stringify(aOwn ?? null) !== JSON.stringify(bOwn ?? null)) return false;
  return true;
}

/**
 * Advances the TCB accepted-workspace epoch ledger (`<stateRoot()>/guards/accepted-trees/<wsHash>.json`).
 */
export function commitAcceptedWorkspaceState(
  cwd = process.cwd(),
  { slug = pluginSlug(), onlyPaths = null, onlyDirs = null, deletedPaths = null, preScanned = null } = {}
) {
  const resolvedCwd = path.resolve(cwd);
  const targetFile = acceptedTreeFilePath(resolvedCwd);
  const prev = readAcceptedWorkspaceState(resolvedCwd);
  try {
    if (fs.lstatSync(resolvedCwd).isSymbolicLink()) return prev;
  } catch {
    if (!Array.isArray(deletedPaths)) return prev;
  }
  const prevEpoch = typeof prev?.epoch === 'number' && prev.epoch >= 0 ? prev.epoch : 0;

  if (!Array.isArray(onlyPaths) && !Array.isArray(onlyDirs) && !Array.isArray(deletedPaths)) {
    const projState = readProjectConfig(resolvedCwd, slug);
    const preTurnProject =
      preScanned && Object.hasOwn(preScanned, 'preTurnProject')
        ? preScanned.preTurnProject
        : projState.exists && !projState.corrupt
          ? projState.project
          : null;
    const preTurnOwnershipMap =
      preScanned && Object.hasOwn(preScanned, 'preTurnOwnershipMap')
        ? preScanned.preTurnOwnershipMap
        : readCurrentOwnershipMapSafe(resolvedCwd);
    const scanned = preScanned?.files
      ? { files: preScanned.files, dirs: preScanned.dirs || {} }
      : scanGuardedWorkspaceTree(resolvedCwd, slug, true, { onlyControlPlane: false });

    if (
      prev &&
      areGuardTreesEquivalent(
        prev.files,
        scanned.files,
        prev.dirs,
        scanned.dirs,
        prev.preTurnProject,
        preTurnProject,
        prev.preTurnOwnershipMap,
        preTurnOwnershipMap
      )
    ) {
      return prev;
    }

    const record = {
      schemaVersion: '2.4.1',
      cwd: resolvedCwd,
      slug,
      epoch: prevEpoch + 1,
      updatedAt: new Date().toISOString(),
      preTurnProject,
      preTurnOwnershipMap,
      files: scanned.files,
      dirs: scanned.dirs,
    };
    atomicWriteJson(targetFile, record);
    return record;
  }

  const sanitizeUniqueList = (arr, opts) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      const clean = sanitizeAcceptedWorkspaceRelPath(resolvedCwd, item, opts);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  };
  const updList = sanitizeUniqueList(onlyPaths, { expectDir: false });
  const dirList = sanitizeUniqueList(onlyDirs, { expectDir: true });
  const delList = sanitizeUniqueList(deletedPaths, { allowMissingLeaf: true });
  if (updList.length === 0 && dirList.length === 0 && delList.length === 0) {
    return prev;
  }

  const nextFiles = Object.assign(Object.create(null), isPlainObject(prev?.files) ? prev.files : {});
  const nextDirs = Object.assign(Object.create(null), isPlainObject(prev?.dirs) ? prev.dirs : {});
  let changed = !prev;

  for (const dirRel of dirList) {
    if (shouldSkipRelativePath(dirRel, slug)) continue;
    try {
      const parts = dirRel.split('/');
      let accDir = '';
      for (let i = 0; i < parts.length; i++) {
        accDir = accDir ? `${accDir}/${parts[i]}` : parts[i];
        if (!Object.hasOwn(nextDirs, accDir)) {
          const dSt = fs.lstatSync(path.join(resolvedCwd, ...accDir.split('/')));
          if (dSt.isSymbolicLink() || !dSt.isDirectory()) break;
          nextDirs[accDir] = dSt.mode & 0o777;
          changed = true;
        }
      }
    } catch {
      /* ignore missing dir */
    }
  }

  for (const relPosix of delList) {
    if (Object.hasOwn(nextFiles, relPosix)) {
      delete nextFiles[relPosix];
      changed = true;
    }
  }

  for (const relPosix of updList) {
    if (shouldSkipRelativePath(relPosix, slug)) continue;
    const absTarget = path.join(resolvedCwd, ...relPosix.split('/'));
    const entry = buildSingleFileGuardEntry(absTarget, relPosix, slug, true);
    if (!entry) {
      if (Object.hasOwn(nextFiles, relPosix)) {
        delete nextFiles[relPosix];
        changed = true;
      }
      continue;
    }
    const prevEntry = Object.hasOwn(nextFiles, relPosix) ? nextFiles[relPosix] : null;
    if (!prevEntry || prevEntry.sha256 !== entry.sha256 || prevEntry.size !== entry.size) {
      changed = true;
    }
    nextFiles[relPosix] = entry;

    const parts = relPosix.split('/');
    let accDir = '';
    for (let i = 0; i < parts.length - 1; i++) {
      accDir = accDir ? `${accDir}/${parts[i]}` : parts[i];
      if (!Object.hasOwn(nextDirs, accDir)) {
        try {
          nextDirs[accDir] = fs.lstatSync(path.join(resolvedCwd, ...accDir.split('/'))).mode & 0o777;
        } catch {
          nextDirs[accDir] = 0o755;
        }
        changed = true;
      }
    }
  }

  for (const dirRel of Object.keys(nextDirs)) {
    const absDir = path.join(resolvedCwd, ...dirRel.split('/'));
    if (!fs.existsSync(absDir)) {
      delete nextDirs[dirRel];
      changed = true;
    }
  }

  let nextProject = prev?.preTurnProject ?? null;
  let nextOwnership = prev?.preTurnOwnershipMap ?? null;
  let canonicalRoot = resolvedCwd;
  try {
    canonicalRoot = resolveCanonicalProjectRoot(resolvedCwd, slug);
  } catch {
    canonicalRoot = resolvedCwd;
  }
  const projRel = `.${slug}/project.json`;
  const liveProjAbs = path.join(canonicalRoot, `.${slug}`, 'project.json');
  const liveProjSha = computeFileSha256OrNull(liveProjAbs);
  const decSeal = readDecisionGovernanceSeal(canonicalRoot, slug);
  const retSeal = readRetroGovernanceSeal(canonicalRoot, slug);
  if (
    updList.includes(projRel) ||
    (liveProjSha && (liveProjSha === decSeal?.projectSha256 || liveProjSha === retSeal?.projectSha256))
  ) {
    const projState = readProjectConfig(resolvedCwd, slug);
    if (projState.exists && !projState.corrupt) {
      if (JSON.stringify(nextProject) !== JSON.stringify(projState.project)) changed = true;
      nextProject = projState.project;
    }
  }
  if (updList.includes(`.${slug}/ownership.json`)) {
    const latestOwn = readCurrentOwnershipMapSafe(resolvedCwd);
    if (JSON.stringify(nextOwnership) !== JSON.stringify(latestOwn)) changed = true;
    nextOwnership = latestOwn;
  }

  if (!changed && prev) return prev;

  const record = {
    schemaVersion: '2.4.1',
    cwd: resolvedCwd,
    slug,
    epoch: prevEpoch + 1,
    updatedAt: new Date().toISOString(),
    preTurnProject: nextProject,
    preTurnOwnershipMap: nextOwnership,
    files: nextFiles,
    dirs: nextDirs,
  };
  atomicWriteJson(targetFile, record);
  return record;
}

/**
 * Verifies post-turn workspace directly against the latest TCB `accepted-trees` baseline.
 */
export function verifyAndRollbackAgainstAcceptedState({ cwd = process.cwd(), role = '' } = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const accepted = readAcceptedWorkspaceState(resolvedCwd);
  if (!accepted) {
    return {
      ok: true,
      snapshotId: null,
      role,
      checkedCount: 0,
      rolledBackCount: 0,
      rolledBackFiles: [],
      violations: [],
      peerAcceptedFiles: [],
      peerAcceptedArtifacts: [],
      preservedConflictFiles: [],
      preservedConflicts: [],
    };
  }
  const syntheticSnapshot = {
    schemaVersion: '2.4.1',
    snapshotId: `accepted-epoch-${accepted.epoch || 0}`,
    cwd: resolvedCwd,
    role: String(role || ''),
    sessionId: '',
    slug,
    onlyControlPlane: false,
    workspaceEpoch: accepted.epoch || 0,
    createdAt: accepted.updatedAt || new Date().toISOString(),
    preTurnProject: accepted.preTurnProject ?? null,
    preTurnOwnershipMap: accepted.preTurnOwnershipMap ?? null,
    files: accepted.files || {},
    symlinks: {},
    dirs: accepted.dirs || {},
  };
  return verifyAndRollbackPostTurn({
    snapshot: syntheticSnapshot,
    cwd: resolvedCwd,
    role,
    cleanupSnapshot: false,
  });
}

/**
 * Lightweight Kernel Control-Plane & Seal Integrity Check for unbound Mode B turns.
 */
export function verifyKernelControlPlanePostTurn({ cwd = process.cwd(), role = '' } = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  let canonicalRoot = resolvedCwd;
  try {
    canonicalRoot = resolveCanonicalProjectRoot(resolvedCwd, slug);
  } catch {
    canonicalRoot = resolvedCwd;
  }
  const accepted = readAcceptedWorkspaceState(canonicalRoot);
  if (!accepted || !isPlainObject(accepted.files)) {
    return {
      ok: true,
      snapshotId: null,
      role,
      checkedCount: 0,
      rolledBackCount: 0,
      rolledBackFiles: [],
      violations: [],
      peerAcceptedFiles: [],
      peerAcceptedArtifacts: [],
      preservedConflictFiles: [],
      preservedConflicts: [],
    };
  }

  const ctrlFilesOnly = {};
  for (const [k, v] of Object.entries(accepted.files)) {
    if (!FORBIDDEN_OBJECT_KEYS.has(k) && isControlPlaneScannedPath(k, slug) && !shouldSkipRelativePath(k, slug)) {
      ctrlFilesOnly[k] = v;
    }
  }
  const ctrlDirsOnly = {};
  if (isPlainObject(accepted.dirs)) {
    for (const [k, v] of Object.entries(accepted.dirs)) {
      if (!FORBIDDEN_OBJECT_KEYS.has(k) && isControlPlaneScannedPath(k, slug) && !shouldSkipRelativePath(k, slug)) {
        ctrlDirsOnly[k] = v;
      }
    }
  }
  const syntheticCtrlSnap = {
    schemaVersion: '2.4.2',
    snapshotId: `ctrl-only-epoch-${accepted.epoch || 0}`,
    cwd: canonicalRoot,
    role: String(role || ''),
    sessionId: '',
    slug,
    onlyControlPlane: true,
    unboundControlFallback: true,
    executionSource: 'subagent-post',
    workspaceEpoch: accepted.epoch || 0,
    createdAtMs: Date.now(),
    createdAt: new Date().toISOString(),
    preTurnProject: accepted.preTurnProject ?? null,
    preTurnOwnershipMap: accepted.preTurnOwnershipMap ?? null,
    files: ctrlFilesOnly,
    symlinks: {},
    dirs: ctrlDirsOnly,
  };
  return verifyAndRollbackPostTurn({
    snapshot: syntheticCtrlSnap,
    cwd: canonicalRoot,
    role,
    cleanupSnapshot: false,
    executionSource: 'subagent-post',
  });
}

/**
 * Captures a tamper-proof pre-turn workspace snapshot inside `<stateRoot()>/guards/`.
 */
export function capturePreTurnSnapshot({
  cwd = process.cwd(),
  role = '',
  sessionId = '',
  swarmId = '',
  instanceId = '',
  turnId = '',
  taskSeq = null,
  executionSource = 'direct-guard',
  concurrentSharedWritersAtStart = false,
  onlyControlPlane = false,
  boardHeadSeq = null,
  syncAcceptedBaseline = false,
} = {}) {
  const slug = pluginSlug();
  const resolvedCwd = path.resolve(cwd);
  const boolCtrlOnly = Boolean(onlyControlPlane);
  const wsHash = workspaceGuardHash(resolvedCwd);
  const nowMs = Date.now();
  const snapshotId = `${wsHash}-${nowMs}-${crypto.randomBytes(4).toString('hex')}`;

  let isIsolatedWt = false;
  try {
    isIsolatedWt = Boolean(readWorktreeLink(resolvedCwd, slug).isWorktree);
  } catch {
    isIsolatedWt = false;
  }

  const projState = readProjectConfig(resolvedCwd, slug);
  const preTurnProjectCorrupt = Boolean(projState.exists && projState.corrupt);
  const preTurnProject = projState.exists && !projState.corrupt ? projState.project : null;
  const preTurnOwnershipMap = readCurrentOwnershipMapSafe(resolvedCwd);

  const { files, symlinks, dirs } = scanGuardedWorkspaceTree(resolvedCwd, slug, true, {
    onlyControlPlane: boolCtrlOnly,
  });

  let workspaceEpoch = null;
  if (!boolCtrlOnly) {
    let accepted = readAcceptedWorkspaceState(resolvedCwd);
    if (!accepted || syncAcceptedBaseline) {
      accepted = commitAcceptedWorkspaceState(resolvedCwd, {
        slug,
        preScanned: { files, dirs, preTurnProject, preTurnOwnershipMap },
      });
    }
    workspaceEpoch = typeof accepted?.epoch === 'number' ? accepted.epoch : 0;
  }

  const effectiveBoardSeq =
    Number.isInteger(boardHeadSeq) && boardHeadSeq >= 0 ? boardHeadSeq : readBoardHeadSeqSafe(resolvedCwd, slug);

  const snapshotRecord = {
    schemaVersion: '2.4.2',
    snapshotId,
    swarmId: String(swarmId || ''),
    cwd: resolvedCwd,
    role: String(role || ''),
    instanceId: String(instanceId || ''),
    turnId: String(turnId || ''),
    taskSeq: Number.isInteger(taskSeq) ? taskSeq : effectiveBoardSeq,
    executionSource: String(executionSource || 'direct-guard'),
    isIsolatedWorktree: isIsolatedWt,
    concurrentSharedWritersAtStart: Boolean(concurrentSharedWritersAtStart),
    sessionId: String(sessionId || ''),
    slug,
    onlyControlPlane: boolCtrlOnly,
    workspaceEpoch,
    boardHeadSeq: effectiveBoardSeq,
    createdAtMs: nowMs,
    createdAt: new Date(nowMs).toISOString(),
    preTurnProject,
    preTurnProjectCorrupt,
    preTurnOwnershipMap,
    files,
    symlinks,
    dirs,
  };

  const snapFile = path.join(snapshotsDir(), `${snapshotId}.json`);
  atomicWriteJson(snapFile, snapshotRecord);

  return {
    snapshotId,
    snapshotPath: snapFile,
    cwd: resolvedCwd,
    role: snapshotRecord.role,
    instanceId: snapshotRecord.instanceId,
    turnId: snapshotRecord.turnId,
    workspaceEpoch,
    boardHeadSeq: effectiveBoardSeq,
    fileCount: Object.keys(files).length,
    snapshot: snapshotRecord,
  };
}

function loadSnapshotRecord(snapshotId, inlineSnapshot) {
  if (isPlainObject(inlineSnapshot) && isPlainObject(inlineSnapshot.files)) return inlineSnapshot;
  if (isPlainObject(inlineSnapshot) && isPlainObject(inlineSnapshot.snapshot)) return inlineSnapshot.snapshot;
  const id = String(snapshotId || (isPlainObject(inlineSnapshot) ? inlineSnapshot.snapshotId : '') || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{8,96}$/.test(id)) {
    const err = new Error(`INVALID_SNAPSHOT_ID: Invalid guard snapshot ID "${id}".`);
    err.code = 'INVALID_SNAPSHOT_ID';
    throw err;
  }
  const snapFile = path.join(snapshotsDir(), `${id}.json`);
  if (!fs.existsSync(snapFile)) {
    const err = new Error(`SNAPSHOT_NOT_FOUND: Guard snapshot "${id}" does not exist in TCB store.`);
    err.code = 'SNAPSHOT_NOT_FOUND';
    throw err;
  }
  return JSON.parse(fs.readFileSync(snapFile, 'utf8'));
}

/**
 * Diffs post-turn workspace against external TCB snapshot, enforces single-source declarative workspace
 * policy & TCB seals, accepts legitimate concurrent artifacts owned by active roster peers, preserves
 * unowned shared anomalies, and atomically rolls back confirmed violations.
 */
export function verifyAndRollbackPostTurn({
  snapshotId = '',
  snapshot = null,
  cwd,
  role,
  cleanupSnapshot = false,
  forbidStaleWorkRollback = false,
  executionSource = '',
  ambiguousSharedTurn = false,
  expectedInstanceId = '',
  expectedTurnId = '',
} = {}) {
  const snap = loadSnapshotRecord(snapshotId, snapshot);
  const slug = snap.slug || pluginSlug();
  const onlyControlPlane = Boolean(snap.onlyControlPlane);
  const unboundControlFallback = Boolean(snap.unboundControlFallback);
  const resolvedCwd = path.resolve(cwd || snap.cwd || process.cwd());
  const effectiveRole = role !== undefined && role !== null && String(role).trim() !== '' ? String(role).trim() : snap.role;
  const normRoleLower = String(effectiveRole || '').trim().replace(/^@+/, '').toLowerCase();
  const baseWorkerRole = baseShardRole(normRoleLower);
  const isWorkerRole = Boolean(
    normRoleLower && normRoleLower !== 'coordinator' && normRoleLower !== 'orchestrator' && normRoleLower !== 'user-liaison'
  );
  const isCuratorWorker = isCuratorRole(normRoleLower, baseWorkerRole);
  const isBlindAuditorWorker =
    isVerifierRole(normRoleLower, baseWorkerRole) || isReproducerRole(normRoleLower, baseWorkerRole);

  let isIsolatedWorktree = Boolean(snap.isIsolatedWorktree);
  if (!isIsolatedWorktree) {
    try {
      isIsolatedWorktree = Boolean(readWorktreeLink(resolvedCwd, slug).isWorktree);
    } catch {
      isIsolatedWorktree = false;
    }
  }
  const effectiveExecSource = String(executionSource || snap.executionSource || 'direct-guard');
  const attrState = readWorkspaceWriteAttribution(resolvedCwd, slug);
  const currentBoardHeadSeq = readBoardHeadSeqSafe(resolvedCwd, slug);
  const snapBoardSeq = typeof snap.boardHeadSeq === 'number' ? snap.boardHeadSeq : 0;
  const interveningBoardActivity = currentBoardHeadSeq > snapBoardSeq;
  const snapCreatedMs = typeof snap.createdAtMs === 'number' ? snap.createdAtMs : 0;
  const staleSharedSnapshotAge = snapCreatedMs > 0 ? Date.now() - snapCreatedMs > 15 * 60 * 1000 : true;
  const credentialMismatch = Boolean(
    (expectedInstanceId && snap.instanceId && expectedInstanceId !== snap.instanceId) ||
      (expectedTurnId && snap.turnId && expectedTurnId !== snap.turnId)
  );
  let canonicalRoot = resolvedCwd;
  try {
    canonicalRoot = resolveCanonicalProjectRoot(resolvedCwd, slug);
  } catch {
    canonicalRoot = resolvedCwd;
  }
  const decisionSeal = readDecisionGovernanceSeal(canonicalRoot, slug);
  const retroSeal = readRetroGovernanceSeal(canonicalRoot, slug);
  const portalSeal = readPortalGovernanceSeal(canonicalRoot);

  const accepted = !onlyControlPlane ? readAcceptedWorkspaceState(resolvedCwd) : null;
  const snapEpoch = typeof snap.workspaceEpoch === 'number' ? snap.workspaceEpoch : 0;
  const acceptedEpoch = typeof accepted?.epoch === 'number' ? accepted.epoch : 0;
  const epochAdvanced = Boolean(!onlyControlPlane && accepted && acceptedEpoch > snapEpoch);
  const acceptedFiles = epochAdvanced && isPlainObject(accepted.files) ? accepted.files : null;
  const acceptedDirs = epochAdvanced && isPlainObject(accepted.dirs) ? accepted.dirs : null;

  let effectivePreTurnProject = snap.preTurnProject;
  let effectivePreTurnOwnershipMap = snap.preTurnOwnershipMap;
  if (!onlyControlPlane || unboundControlFallback) {
    if (!onlyControlPlane) {
      if (epochAdvanced && accepted?.preTurnProject) effectivePreTurnProject = accepted.preTurnProject;
      if (epochAdvanced && accepted?.preTurnOwnershipMap !== undefined) effectivePreTurnOwnershipMap = accepted.preTurnOwnershipMap;
    }
    const liveProjAbs = path.join(canonicalRoot, `.${slug}`, 'project.json');
    const liveProjSha = computeFileSha256OrNull(liveProjAbs);
    if (liveProjSha && (liveProjSha === decisionSeal?.projectSha256 || liveProjSha === retroSeal?.projectSha256)) {
      const liveProjState = readProjectConfig(canonicalRoot, slug);
      if (liveProjState.exists && !liveProjState.corrupt && liveProjState.project) {
        const lp = liveProjState.project;
        const sp = effectivePreTurnProject;
        const unlockedByCoordinator =
          (sp?.kickoffApproved !== true && lp.kickoffApproved === true) ||
          (isPlainObject(sp?.pendingUserDecision) && !isPlainObject(lp.pendingUserDecision)) ||
          (isPlainObject(sp?.pendingRetroApproval) && !isPlainObject(lp.pendingRetroApproval));
        if ((unlockedByCoordinator && (epochAdvanced || forbidStaleWorkRollback || unboundControlFallback)) || unboundControlFallback) {
          effectivePreTurnProject = lp;
        }
      }
    }
  }

  const oldFiles = isPlainObject(snap.files) ? snap.files : {};
  const oldSymlinks = isPlainObject(snap.symlinks) ? snap.symlinks : {};
  const oldDirs = isPlainObject(snap.dirs) ? snap.dirs : {};
  const projManifestRel = `.${slug}/project.json`;
  const effectivePreTurnProjectCorrupt =
    !isPlainObject(effectivePreTurnProject) &&
    Boolean(
      snap.preTurnProjectCorrupt ||
        Object.hasOwn(oldFiles, projManifestRel) ||
        (acceptedFiles && Object.hasOwn(acceptedFiles, projManifestRel)) ||
        readProjectConfig(canonicalRoot, slug).corrupt
    );
  const effectivePreTurnProjectArg = effectivePreTurnProjectCorrupt ? undefined : effectivePreTurnProject;
  const oldDirSet = new Set(Object.keys(oldDirs));
  const effectiveKeepDirSet = acceptedDirs ? new Set([...oldDirSet, ...Object.keys(acceptedDirs)]) : new Set(oldDirSet);
  const current = scanGuardedWorkspaceTree(resolvedCwd, slug, false, { onlyControlPlane });
  const curFiles = current.files;
  const curSymlinks = current.symlinks;
  const curDirs = current.dirs;

  const rolledBackFiles = [];
  const violations = [];
  const unrecoveredErrors = [];
  const verifiedUpdatedPaths = [];
  const verifiedDeletedPaths = [];
  const protectedStalePaths = [];
  const peerAcceptedFiles = [];
  const peerAcceptedArtifacts = [];
  const preservedConflictFiles = [];
  const preservedConflicts = [];
  let cachedActiveRosterRoles = null;
  let checkedCount = 0;

  // 1. Immediately purge any newly created symlinks inside workspace/work
  for (const symRel of Object.keys(curSymlinks)) {
    if (FORBIDDEN_OBJECT_KEYS.has(symRel)) continue;
    if (!Object.hasOwn(oldSymlinks, symRel)) {
      checkedCount++;
      const absSym = path.join(resolvedCwd, ...symRel.split('/'));
      try {
        clearReadOnlyAttributes(path.dirname(absSym));
        try {
          fs.unlinkSync(absSym);
        } catch {
          fs.rmSync(absSym, { recursive: true, force: true });
        }
        pruneEmptyParentDirs(absSym, resolvedCwd, effectiveKeepDirSet);
      } catch (err) {
        unrecoveredErrors.push(`${symRel}: ${err instanceof Error ? err.message : String(err)}`);
      }
      const symRestoreTarget =
        acceptedFiles && Object.hasOwn(acceptedFiles, symRel)
          ? acceptedFiles[symRel]
          : Object.hasOwn(oldFiles, symRel)
            ? oldFiles[symRel]
            : null;
      if (symRestoreTarget) {
        if (!restoreFileFromSnapshotEntry(resolvedCwd, symRel, symRestoreTarget)) {
          unrecoveredErrors.push(`${symRel}: failed to restore pre-turn file over symlink`);
        }
      } else {
        try {
          fs.lstatSync(absSym);
          unrecoveredErrors.push(`${symRel}: unauthorized symlink still present after rmSync`);
        } catch {
          /* cleanly removed */
        }
      }
      rolledBackFiles.push(symRel);
      violations.push({
        filePath: symRel,
        changeType: 'symlink',
        reason: `[${slug}-guard] Symbolic link creation "${symRel}" is forbidden inside research workspace.`,
      });
    }
  }

  // 2. Collect file delta: CREATED, MODIFIED, DELETED
  const allPaths = new Set([...Object.keys(oldFiles), ...Object.keys(curFiles)]);
  const sortedPaths = [...allPaths].filter((p) => !FORBIDDEN_OBJECT_KEYS.has(p)).sort();

  for (const relPosix of sortedPaths) {
    if (rolledBackFiles.includes(relPosix)) continue;
    const oldEntry = Object.hasOwn(oldFiles, relPosix) ? oldFiles[relPosix] : null;
    const newEntry = Object.hasOwn(curFiles, relPosix) ? curFiles[relPosix] : null;

    let changeType = null;
    if (!oldEntry && newEntry) {
      changeType = 'created';
    } else if (oldEntry && !newEntry) {
      changeType = 'deleted';
    } else if (oldEntry && newEntry) {
      if (oldEntry.sha256 && newEntry.sha256) {
        if (oldEntry.sha256 !== newEntry.sha256) changeType = 'modified';
        else if (typeof oldEntry.mode === 'number' && typeof newEntry.mode === 'number' && oldEntry.mode !== newEntry.mode) {
          changeType = 'modified';
        }
      } else if (
        oldEntry.size !== newEntry.size ||
        oldEntry.mtimeMs !== newEntry.mtimeMs ||
        (typeof oldEntry.mode === 'number' && typeof newEntry.mode === 'number' && oldEntry.mode !== newEntry.mode)
      ) {
        changeType = 'modified';
      }
    }
    if (!changeType) continue;

    const accEntry = acceptedFiles && Object.hasOwn(acceptedFiles, relPosix) ? acceptedFiles[relPosix] : null;
    if (epochAdvanced && acceptedFiles) {
      if (newEntry && accEntry && newEntry.sha256 && newEntry.sha256 === accEntry.sha256) continue;
      if (!newEntry && !accEntry) continue;
    }

    checkedCount++;

    const absTarget = path.join(resolvedCwd, ...relPosix.split('/'));
    const isRawPath = /^work\/experiments\/[^/]+\/[^/]+\/raw\/.+$/i.test(relPosix);
    const baselineEntryForAppend = epochAdvanced && acceptedFiles ? accEntry : oldEntry;
    const preRetroLocked = isPlainObject(effectivePreTurnProject?.pendingRetroApproval);
    const preGovernanceLocked = Boolean(
      effectivePreTurnProjectCorrupt ||
        isPlainObject(effectivePreTurnProject?.pendingUserDecision) ||
        preRetroLocked ||
        (effectivePreTurnProject?.kickoffRequired === true && effectivePreTurnProject?.kickoffApproved !== true)
    );

    let initialDenyReason = null;
    let isPureRawAppend = false;

    if (!onlyControlPlane) {
      let toolName = 'write_file';
      let appendMode = false;
      let skipDiskRawExistCheck = false;
      const effectiveChangeType =
        epochAdvanced && acceptedFiles
          ? !accEntry && newEntry
            ? 'created'
            : accEntry && !newEntry
              ? 'deleted'
              : 'modified'
          : changeType;

      if (effectiveChangeType === 'deleted') {
        toolName = 'edit_file';
      } else if (effectiveChangeType === 'created') {
        skipDiskRawExistCheck = true;
      } else if (effectiveChangeType === 'modified') {
        if (isRawPath && baselineEntryForAppend && baselineEntryForAppend.size > 0 && baselineEntryForAppend.sha256) {
          if (newEntry.size >= baselineEntryForAppend.size && readPrefixSha256(absTarget, baselineEntryForAppend.size) === baselineEntryForAppend.sha256) {
            toolName = 'write_file';
            appendMode = true;
            skipDiskRawExistCheck = true;
            isPureRawAppend = true;
          } else {
            toolName = 'edit_file';
          }
        } else if (isRawPath && baselineEntryForAppend && baselineEntryForAppend.size === 0) {
          skipDiskRawExistCheck = true;
          isPureRawAppend = true;
        } else {
          toolName = 'edit_file';
        }
      }

      const ownRes = checkSwarmOwnership({
        conversationId: snap.sessionId || '',
        filePath: relPosix,
        cwd: resolvedCwd,
        toolName,
        appendMode,
        explicitRole: effectiveRole || 'coordinator',
        _preTurnProject: effectivePreTurnProjectArg,
        _preTurnOwnershipMap: effectivePreTurnOwnershipMap !== null ? effectivePreTurnOwnershipMap : undefined,
        _skipDiskRawExistCheck: skipDiskRawExistCheck,
        _skipCanonicalPathCheck: true,
      });
      initialDenyReason = ownRes.allowed ? null : ownRes.reason;
    }

    const ctrlRes = verifySealedControlArtifact({
      relPosix,
      absTarget,
      resolvedCwd,
      slug,
      changeType,
      onlyControlPlane,
      unboundControlFallback,
      initialDenyReason,
      oldEntry,
      newEntry,
      baselineEntryForAppend,
      effectiveRole,
      normRoleLower,
      baseWorkerRole,
      isWorkerRole,
      isCuratorWorker,
      preTurnProject: effectivePreTurnProject,
      preGovernanceLocked,
      preRetroLocked,
      snapCreatedMs,
      decisionSeal,
      retroSeal,
      portalSeal,
      attrState,
      queryPathWriteAttribution,
    });
    if (ctrlRes.skipUnattributedFallback) continue;
    const denyReason = ctrlRes.denyReason;

    if (denyReason) {
      if (cachedActiveRosterRoles === null) {
        cachedActiveRosterRoles = collectActiveRosterRoles(canonicalRoot, slug);
      }
      const adj = adjudicatePostTurnViolation({
        relPosix,
        changeType,
        denyReason,
        slug,
        canonicalRoot,
        resolvedCwd,
        normRoleLower,
        effectiveRole,
        isRawPath,
        isPureRawAppend,
        oldEntry,
        accEntry,
        preGovernanceLocked,
        preTurnProject: effectivePreTurnProjectArg,
        preTurnOwnershipMap: effectivePreTurnOwnershipMap,
        onlyControlPlane,
        isIsolatedWorktree,
        forbidStaleWorkRollback,
        effectiveExecSource,
        ambiguousSharedTurn,
        concurrentSharedWritersAtStart: Boolean(snap.concurrentSharedWritersAtStart),
        epochAdvanced,
        interveningBoardActivity,
        staleSharedSnapshotAge,
        credentialMismatch,
        hasTurnId: Boolean(snap.turnId),
        isBlindAuditorWorker,
        snapCreatedMs,
        attrState,
        queryPathWriteAttribution,
        activeRosterRoles: cachedActiveRosterRoles,
      });

      if (adj.outcome === POST_TURN_OUTCOMES.ACCEPT_ACTIVE_PEER_CONCURRENT_ARTIFACT) {
        addParentDirsToKeepSet(relPosix, effectiveKeepDirSet);
        peerAcceptedFiles.push(relPosix);
        peerAcceptedArtifacts.push({
          filePath: relPosix,
          changeType,
          attributionSource: adj.attributionSource,
          matchingPeers: adj.matchingPeers,
          reason: denyReason,
        });
        if (newEntry && !onlyControlPlane) verifiedUpdatedPaths.push(relPosix);
        continue;
      }

      if (!adj.confirmed) {
        addParentDirsToKeepSet(relPosix, effectiveKeepDirSet);
        if (forbidStaleWorkRollback) protectedStalePaths.push(relPosix);
        preservedConflictFiles.push(relPosix);
        preservedConflicts.push({
          filePath: relPosix,
          changeType,
          attributionSource: adj.attributionSource,
          reason: denyReason,
        });
        // Unattributed bytes are preserved, not certified as a peer's delivery.
        continue;
      }

      const restoreTargetEntry = epochAdvanced && acceptedFiles ? accEntry : oldEntry;
      if (!restoreTargetEntry) {
        if (fs.existsSync(absTarget)) {
          try {
            const targetStat = fs.lstatSync(absTarget);
            clearReadOnlyAttributes(absTarget);
            clearReadOnlyAttributes(path.dirname(absTarget));
            if (targetStat.isFile() || targetStat.isSymbolicLink()) {
              fs.unlinkSync(absTarget);
            } else if (targetStat.isDirectory() && fs.readdirSync(absTarget).length === 0) {
              fs.rmdirSync(absTarget);
            }
            pruneEmptyParentDirs(absTarget, resolvedCwd, effectiveKeepDirSet);
          } catch (err) {
            unrecoveredErrors.push(`${relPosix}: ${err instanceof Error ? err.message : String(err)}`);
          }
          if (fs.existsSync(absTarget)) {
            unrecoveredErrors.push(`${relPosix}: unauthorized created file still exists after unlink`);
          }
        }
      } else {
        let restored = false;
        try {
          restored = restoreFileFromSnapshotEntry(resolvedCwd, relPosix, restoreTargetEntry);
        } catch (err) {
          unrecoveredErrors.push(`${relPosix}: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (!restored) {
          unrecoveredErrors.push(`${relPosix}: failed to restore pre-turn file bytes`);
        }
      }
      rolledBackFiles.push(relPosix);
      violations.push({
        filePath: relPosix,
        changeType,
        outcome: adj.outcome,
        attributionSource: adj.attributionSource,
        reason: denyReason,
      });
    } else if (!onlyControlPlane) {
      if (!newEntry) verifiedDeletedPaths.push(relPosix);
      else verifiedUpdatedPaths.push(relPosix);
    }
  }

  // 3. Reconcile directory tampering (ONLY empty confirmed unauthorized dirs — NEVER recursive rmSync!)
  const skipSharedDirReconcile =
    !isIsolatedWorktree &&
    (effectiveExecSource === 'subagent-post' || effectiveExecSource === 'cli-turn' ||
      ambiguousSharedTurn ||
      Boolean(snap.concurrentSharedWritersAtStart) ||
      credentialMismatch);

  if (!onlyControlPlane && !skipSharedDirReconcile) {
    const preGovLockedForDir = Boolean(
      isPlainObject(effectivePreTurnProject?.pendingUserDecision) ||
        isPlainObject(effectivePreTurnProject?.pendingRetroApproval) ||
        (effectivePreTurnProject?.kickoffRequired === true && effectivePreTurnProject?.kickoffApproved !== true)
    );
    const newDirsDesc = Object.keys(curDirs)
      .filter((d) => !FORBIDDEN_OBJECT_KEYS.has(d) && !Object.hasOwn(oldDirs, d))
      .sort((a, b) => b.length - a.length);
    for (const dirRel of newDirsDesc) {
      if (
        epochAdvanced &&
        acceptedDirs &&
        (Object.hasOwn(acceptedDirs, dirRel) ||
          (acceptedFiles && Object.keys(acceptedFiles).some((f) => f.startsWith(`${dirRel}/`))))
      ) {
        continue;
      }
      if (forbidStaleWorkRollback && (dirRel === 'work' || dirRel.startsWith('work/'))) continue;
      if (
        !preGovLockedForDir &&
        (dirRel === `.${slug}/portal` || dirRel.startsWith(`.${slug}/portal/`)) &&
        portalSeal?.dirs &&
        Object.hasOwn(portalSeal.dirs, dirRel)
      ) {
        continue;
      }
      if (
        peerAcceptedFiles.some((f) => f === dirRel || f.startsWith(`${dirRel}/`)) ||
        preservedConflictFiles.some((f) => f === dirRel || f.startsWith(`${dirRel}/`)) ||
        protectedStalePaths.some((f) => f === dirRel || f.startsWith(`${dirRel}/`))
      ) {
        continue;
      }
      const dirAttr = queryPathWriteAttribution(attrState, `${dirRel}/.keep`, normRoleLower, snapCreatedMs);
      if (dirAttr === 'other') continue;

      const absDir = path.join(resolvedCwd, ...dirRel.split('/'));
      if (!fs.existsSync(absDir)) continue;
      const ownDir = checkSwarmOwnership({
        conversationId: snap.sessionId || '',
        filePath: `${dirRel}/.keep`,
        cwd: resolvedCwd,
        toolName: 'write_file',
        appendMode: false,
        explicitRole: effectiveRole || 'coordinator',
        _preTurnProject: effectivePreTurnProjectArg,
        _preTurnOwnershipMap: effectivePreTurnOwnershipMap !== null ? effectivePreTurnOwnershipMap : undefined,
        _skipDiskRawExistCheck: true,
        _skipCanonicalPathCheck: true,
      });
      if (!ownDir.allowed) {
        let remainingChildren = [];
        try {
          remainingChildren = fs.readdirSync(absDir);
        } catch {
          remainingChildren = [];
        }
        if (remainingChildren.length > 0) {
          preservedConflictFiles.push(dirRel);
          preservedConflicts.push({
            filePath: dirRel,
            changeType: 'created_dir_non_empty',
            attributionSource: 'non-empty-dir-preserved',
            reason: ownDir.reason,
          });
          continue;
        }
        checkedCount++;
        try {
          clearReadOnlyAttributes(absDir);
          clearReadOnlyAttributes(path.dirname(absDir));
          fs.rmdirSync(absDir);
          pruneEmptyParentDirs(absDir, resolvedCwd, effectiveKeepDirSet);
        } catch (err) {
          unrecoveredErrors.push(`${dirRel}: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (fs.existsSync(absDir)) {
          unrecoveredErrors.push(`${dirRel}: unauthorized empty directory still exists after rmdirSync`);
        }
        if (!rolledBackFiles.includes(dirRel)) rolledBackFiles.push(dirRel);
        violations.push({
          filePath: dirRel,
          changeType: 'created_dir',
          reason: ownDir.reason,
        });
      }
    }

    const deletedDirsAsc = Object.keys(oldDirs)
      .filter((d) => !FORBIDDEN_OBJECT_KEYS.has(d) && !Object.hasOwn(curDirs, d))
      .sort((a, b) => a.length - b.length);
    for (const dirRel of deletedDirsAsc) {
      if (epochAdvanced && acceptedDirs && !Object.hasOwn(acceptedDirs, dirRel)) continue;
      if (forbidStaleWorkRollback && (dirRel === 'work' || dirRel.startsWith('work/'))) continue;
      const absDir = path.join(resolvedCwd, ...dirRel.split('/'));
      if (fs.existsSync(absDir)) continue;
      const ownDir = checkSwarmOwnership({
        conversationId: snap.sessionId || '',
        filePath: `${dirRel}/.keep`,
        cwd: resolvedCwd,
        toolName: 'edit_file',
        appendMode: false,
        explicitRole: effectiveRole || 'coordinator',
        _preTurnProject: effectivePreTurnProjectArg,
        _preTurnOwnershipMap: effectivePreTurnOwnershipMap !== null ? effectivePreTurnOwnershipMap : undefined,
        _skipDiskRawExistCheck: true,
        _skipCanonicalPathCheck: true,
      });
      if (!ownDir.allowed) {
        checkedCount++;
        try {
          fs.mkdirSync(absDir, { recursive: true });
          if (typeof oldDirs[dirRel] === 'number') {
            try {
              fs.chmodSync(absDir, oldDirs[dirRel]);
            } catch {
              /* ignore */
            }
          }
        } catch (err) {
          unrecoveredErrors.push(`${dirRel}: ${err instanceof Error ? err.message : String(err)}`);
        }
        if (!fs.existsSync(absDir)) {
          unrecoveredErrors.push(`${dirRel}: failed to recreate deleted protected directory`);
        }
        if (!rolledBackFiles.includes(dirRel)) rolledBackFiles.push(dirRel);
        violations.push({
          filePath: dirRel,
          changeType: 'deleted_dir',
          reason: ownDir.reason,
        });
      }
    }
  }

  if (peerAcceptedFiles.length > 0) {
    appendSecurityAuditEvent(canonicalRoot, slug, {
      event: 'PEER_CONCURRENT_ARTIFACT_ACCEPTED',
      snapshotId: snap.snapshotId,
      role: effectiveRole || 'coordinator',
      cwd: resolvedCwd,
      peerAcceptedFiles,
      peerAcceptedArtifacts,
    });
  }

  if (protectedStalePaths.length > 0) {
    appendSecurityAuditEvent(canonicalRoot, slug, {
      event: 'STALE_SNAPSHOT_ROLLBACK_PREVENTED',
      snapshotId: snap.snapshotId,
      role: effectiveRole || 'coordinator',
      cwd: resolvedCwd,
      protectedFiles: protectedStalePaths,
    });
    recordSwarmDiagnosticIncident(canonicalRoot, {
      dimension: 'D1',
      severity: 'P1',
      code: 'STALE_SNAPSHOT_ROLLBACK_PREVENTED',
      role: effectiveRole || 'coordinator',
      module: 'plugin/hooks/lib-worktree-guard.mjs:verifyAndRollbackPostTurn',
      humanSummary: `拦截到陈旧快照试图回滚新近已提交的 ${protectedStalePaths.length} 个文件 (${protectedStalePaths.slice(0, 3).join(', ')})。`,
      detail: `snapshotId=${snap.snapshotId} protectedFiles=[${protectedStalePaths.join(', ')}]`,
      autoProtectionTaken: '已阻止旧快照覆盖磁盘最新科研产物',
      slug,
    });
  }
  if (preservedConflicts.length > 0) {
    appendSecurityAuditEvent(canonicalRoot, slug, {
      event: 'AMBIGUOUS_ATTRIBUTION_PRESERVED',
      snapshotId: snap.snapshotId,
      role: effectiveRole || 'coordinator',
      cwd: resolvedCwd,
      preservedConflictFiles,
      preservedConflicts,
    });
    recordSwarmDiagnosticIncident(canonicalRoot, {
      dimension: 'D1',
      severity: 'P1',
      code: 'AMBIGUOUS_ATTRIBUTION_PRESERVED',
      role: effectiveRole || 'coordinator',
      module: 'plugin/hooks/lib-worktree-guard.mjs:verifyAndRollbackPostTurn',
      humanSummary: `共享工作区检测到归属不明的文件变更 (${preservedConflictFiles.slice(0, 3).join(', ')})，已原样保留科研文件未做破坏性回滚。`,
      detail: JSON.stringify(preservedConflicts.slice(0, 5)),
      autoProtectionTaken: '已保留磁盘冲突文件并跳过回滚，防止误删并发成果',
      slug,
    });
  }

  if (rolledBackFiles.length > 0) {
    if (
      rolledBackFiles.includes(`.${slug}/project.json`) ||
      rolledBackFiles.includes(`.${slug}/memory/decisions.jsonl`) ||
      rolledBackFiles.includes(`.${slug}/memory/retro-history.jsonl`) ||
      rolledBackFiles.includes(`.${slug}/memory/retro-proposal.json`) ||
      rolledBackFiles.includes(`.${slug}/memory/retro-harvest.json`) ||
      rolledBackFiles.includes('work/plan/DECISION_BRIEF.md') ||
      rolledBackFiles.includes('work/plan/RETRO_REPORT.md')
    ) {
      const restoredProj = readProjectConfig(canonicalRoot, slug);
      if (restoredProj.exists && !restoredProj.corrupt && restoredProj.project) {
        writeDecisionGovernanceSeal(canonicalRoot, restoredProj.project, slug);
        writeRetroGovernanceSeal(canonicalRoot, restoredProj.project, slug);
      }
    }
    appendSecurityAuditEvent(canonicalRoot, slug, {
      event: 'POST_TURN_ROLLBACK',
      snapshotId: snap.snapshotId,
      role: effectiveRole || 'coordinator',
      cwd: resolvedCwd,
      rolledBackFiles,
      violations,
      ...(unrecoveredErrors.length > 0 ? { unrecoveredErrors } : {}),
    });
  }

  if (unrecoveredErrors.length > 0) {
    recordSwarmDiagnosticIncident(canonicalRoot, {
      dimension: 'D1',
      severity: 'P0',
      code: 'ROLLBACK_RESTORE_FAILED',
      role: effectiveRole || 'coordinator',
      module: 'plugin/hooks/lib-worktree-guard.mjs:verifyAndRollbackPostTurn',
      humanSummary: `TCB 快照回滚恢复失败（${unrecoveredErrors.length} 个受保护路径无法恢复原字节）。`,
      detail: unrecoveredErrors.join('; '),
      autoProtectionTaken: '已抛出 ROLLBACK_RESTORE_FAILED 中止当前回合，阻断脏状态扩散',
      slug,
    });
    const err = new Error(
      `ROLLBACK_RESTORE_FAILED: TCB guard failed to restore ${unrecoveredErrors.length} tampered path(s): ${unrecoveredErrors.join('; ')}`
    );
    err.code = 'ROLLBACK_RESTORE_FAILED';
    err.details = { snapshotId: snap.snapshotId, rolledBackFiles, unrecoveredErrors };
    throw err;
  }

  if (!onlyControlPlane && (verifiedUpdatedPaths.length > 0 || verifiedDeletedPaths.length > 0)) {
    try {
      commitAcceptedWorkspaceState(resolvedCwd, {
        slug,
        onlyPaths: verifiedUpdatedPaths,
        deletedPaths: verifiedDeletedPaths,
      });
    } catch {
      /* non-fatal accepted baseline advance */
    }
  }

  if (cleanupSnapshot && snap.snapshotId) {
    deletePreTurnSnapshot(snap.snapshotId);
  }

  return {
    ok: rolledBackFiles.length === 0,
    snapshotId: snap.snapshotId,
    role: effectiveRole,
    checkedCount,
    rolledBackCount: rolledBackFiles.length,
    rolledBackFiles,
    violations,
    peerAcceptedFiles,
    peerAcceptedArtifacts,
    preservedConflictFiles,
    preservedConflicts,
    ...(protectedStalePaths.length > 0 ? { protectedStalePaths } : {}),
  };
}

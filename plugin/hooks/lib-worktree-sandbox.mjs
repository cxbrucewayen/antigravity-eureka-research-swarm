/**
 * Eureka Research Swarm v2.8.0 — Isolated Git-Worktree Sandbox, Wake Baseline Sync & Ownership-Filtered Merge.
 *
 * Single-responsibility domain module owning:
 *   1. Lazy `git init` baseline & `share` / `branch` isolated git-worktree creation/teardown
 *      (`execGit`, `ensureGitBaseline`, `createIsolatedWorktree`, `removeIsolatedWorktree`,
 *      `resolveEffectiveWorkspaceKind`).
 *   2. Idle worktree forward-sync (`syncMainWorkToIdleWorktree`), shared-cwd concurrency overlap tracking
 *      (`sameResolvedDir`, `hasOtherActiveTurnOnCwd`, `discardMemberActiveSnapshot`,
 *      `markConcurrentSharedOverlapOnCwd`), and Mode B pre/post-turn TCB snapshot lifecycle
 *      (`refreshSubagentWakeSnapshotUnlocked` with standardized controller-owned baseline alignment on wake,
 *      plus `enforceSubagentPostTurnGateUnlocked`).
 *   3. Per-file `checkSwarmOwnership` + symlink-TOCTOU-hardened harvest (`mergeWorktreeToMain`).
 *
 * Strictly acyclic Layer-2 module: imports `./lib-board-store.mjs` and foundational guards only;
 * ZERO imports from `lib-swarm-reactor.mjs` or `swarm-mcp-server.mjs`.
 */
import { readRuntimeControl, withAdmission } from './lib-runtime-control.mjs';
import { execFileSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  atomicWriteJson,
  baseShardRole,
  checkSwarmOwnership,
  isPlainObject,
  pluginSlug,
  readWorktreeLink,
  resolveCanonicalProjectRoot,
} from './lib-swarm-scope.mjs';
import {
  DECISION_BRIEF_REL_PATH,
  computeFileSha256OrNull,
  readDecisionGovernanceSeal,
} from './lib-decision-gate.mjs';
import {
  RETRO_REPORT_REL_PATH,
  readRetroGovernanceSeal,
} from './lib-retro-curator.mjs';
import {
  capturePreTurnSnapshot,
  clearReadOnlyAttributes,
  commitAcceptedWorkspaceState,
  guardsDir,
  readAcceptedWorkspaceState,
  scanGuardedWorkspaceTree,
  verifyAndRollbackPostTurn,
  verifyKernelControlPlanePostTurn,
} from './lib-worktree-guard.mjs';
import {
  recordGateFriction,
  recordSwarmDiagnosticIncident,
} from './lib-swarm-diagnostics.mjs';
import { isStageAndBailTurnText } from './lib-evidence-policy.mjs';
import {
  CLUSTER_CONTROLLER_NAME,
  appendBoardMessageUnlocked,
  boardDirPath,
  discardMemberActiveSnapshot,
  extractMentions,
  isOuterIdentityName,
  makeError,
  migrateBoardStateUnlocked,
  mintMemberInstanceId,
  mintMemberTurnId,
  readBoardMeta,
  readBoardRoster,
  resolveSwarmCallerContext,
  withBoardLock,
  writeBoardRoster,
} from './lib-board-store.mjs';

export { discardMemberActiveSnapshot };

const CONTROL_PLANE_INHERIT_BASES = new Set([
  'res-controller',
  'res-lead',
  'res-evolver',
  'res-curator',
  'role-foundry',
]);

function worktreesDirPath(mainRoot, slug = pluginSlug()) {
  return path.join(mainRoot, `.${slug}`, 'worktrees');
}

function worktreeBaseRecordPath(swarmId, workerName) {
  const dir = path.join(guardsDir(), 'worktree-bases');
  fs.mkdirSync(dir, { recursive: true });
  const safeKey = `${swarmId}-${workerName}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(dir, `${safeKey}.json`);
}

function safeLstatOrNull(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch {
    return null;
  }
}

export function execGit(cwd, args, allowFailure = false) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15_000,
    }).trim();
  } catch (err) {
    if (allowFailure) return null;
    const stderr = err?.stderr ? String(err.stderr).trim() : err instanceof Error ? err.message : String(err);
    throw makeError('GIT_WORKTREE_ERROR', `git ${args[0]} failed in "${cwd}": ${stderr}`);
  }
}

export function resolveEffectiveWorkspaceKind({ rawWsKind, baseName, mainRoot }) {
  const clean = String(rawWsKind || 'inherit').trim().toLowerCase();
  if (!['inherit', 'share', 'branch', 'auto'].includes(clean)) {
    throw makeError(
      'INVALID_WORKSPACE_MODE',
      `Invalid workspace "${rawWsKind}" (expected inherit, share, branch, or auto).`
    );
  }
  if (clean !== 'auto') return clean;
  if (CONTROL_PLANE_INHERIT_BASES.has(baseShardRole(baseName))) return 'inherit';
  return execGit(mainRoot, ['--version'], true) ? 'share' : 'inherit';
}

function ensureGitExcludeEntries(mainRoot, slug) {
  const gitField = path.join(mainRoot, '.git');
  if (!fs.existsSync(gitField) || !fs.statSync(gitField).isDirectory()) return;
  const infoDir = path.join(gitField, 'info');
  fs.mkdirSync(infoDir, { recursive: true });
  const excludeFile = path.join(infoDir, 'exclude');
  const existing = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : '';
  const needed = [
    `.${slug}/board/`,
    `.${slug}/worktrees/`,
    `.${slug}/diagnostics/`,
    'work/experiments/**/artifacts/',
  ];
  const toAppend = needed.filter((line) => !existing.includes(line));
  if (toAppend.length > 0) {
    const prefix = existing && !existing.endsWith('\n') ? '\n' : '';
    fs.appendFileSync(excludeFile, `${prefix}${toAppend.join('\n')}\n`, 'utf8');
  }
}

export function ensureGitBaseline(mainRoot, slug = pluginSlug()) {
  const resolvedMain = path.resolve(mainRoot);
  fs.mkdirSync(resolvedMain, { recursive: true });

  const insideWorkTree = execGit(resolvedMain, ['rev-parse', '--is-inside-work-tree'], true);
  if (insideWorkTree !== 'true') {
    execGit(resolvedMain, ['init', '-q']);
  }
  ensureGitExcludeEntries(resolvedMain, slug);

  let headSha = execGit(resolvedMain, ['rev-parse', '--verify', 'HEAD'], true);
  if (!headSha) {
    execGit(resolvedMain, ['add', '-A'], true);
    execGit(resolvedMain, [
      '-c',
      'user.name=Eureka Swarm',
      '-c',
      'user.email=swarm@eureka.local',
      '-c',
      'core.autocrlf=false',
      'commit',
      '--allow-empty',
      '-q',
      '-m',
      'eureka-swarm-baseline',
    ]);
    headSha = execGit(resolvedMain, ['rev-parse', '--verify', 'HEAD']);
  }
  return headSha;
}

function syncUncommittedWorkDirToWorktree(mainRoot, worktreePath) {
  const srcWork = path.join(mainRoot, 'work');
  if (!fs.existsSync(srcWork)) return;

  const copyTreeFiltered = (srcDir, dstDir, relPrefix) => {
    const lst = fs.lstatSync(srcDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) return;
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (/^experiments\/[^/]+\/[^/]+\/artifacts(?:\/|$)/i.test(rel)) continue;
      const s = path.join(srcDir, entry.name);
      const d = path.join(dstDir, entry.name);
      if (entry.isDirectory()) {
        copyTreeFiltered(s, d, rel);
      } else if (entry.isFile()) {
        fs.copyFileSync(s, d);
      }
    }
  };
  copyTreeFiltered(srcWork, path.join(worktreePath, 'work'), '');
}

export function createIsolatedWorktree({ mainRoot, swarmId, workerName, workspaceKind, slug }) {
  const baseCommit = ensureGitBaseline(mainRoot, slug);
  const wtRoot = worktreesDirPath(mainRoot, slug);
  fs.mkdirSync(wtRoot, { recursive: true });
  const worktreePath = path.join(wtRoot, workerName);
  const branchName = `eureka-swarm/${workerName}-${swarmId.slice(-6)}`;

  if (fs.existsSync(worktreePath)) {
    execGit(mainRoot, ['worktree', 'remove', '--force', worktreePath], true);
    fs.rmSync(worktreePath, { recursive: true, force: true });
    execGit(mainRoot, ['worktree', 'prune'], true);
  }

  execGit(mainRoot, ['worktree', 'add', '--force', '-B', branchName, worktreePath, baseCommit]);
  syncUncommittedWorkDirToWorktree(mainRoot, worktreePath);

  // Write plain JSON `worktree-link.json` (strictly zero symlinks!)
  const wtCtrlDir = path.join(worktreePath, `.${slug}`);
  fs.mkdirSync(wtCtrlDir, { recursive: true });
  atomicWriteJson(path.join(wtCtrlDir, 'worktree-link.json'), {
    schemaVersion: '2.0',
    mainRoot,
    worker: workerName,
    workspace: workspaceKind,
    worktreeBranch: branchName,
    baseCommit,
    createdAt: new Date().toISOString(),
  });

  // Record initial worktree file hashes in external TCB store for exact merge diffing
  const initialTree = scanGuardedWorkspaceTree(worktreePath, slug, true);
  atomicWriteJson(worktreeBaseRecordPath(swarmId, workerName), {
    swarmId,
    workerName,
    mainRoot,
    worktreePath,
    baseCommit,
    files: initialTree.files,
    createdAt: new Date().toISOString(),
  });

  return {
    worktreePath,
    worktreeBranch: branchName,
    baseCommit,
  };
}

export function removeIsolatedWorktree(mainRoot, member) {
  if (!member?.worktreePath) return;
  const wtPath = member.worktreePath;
  execGit(mainRoot, ['worktree', 'remove', '--force', wtPath], true);
  if (fs.existsSync(wtPath)) {
    try {
      fs.rmSync(wtPath, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
    } catch {
      /* ignore */
    }
  }
  execGit(mainRoot, ['worktree', 'prune'], true);
  if (member.worktreeBranch) {
    execGit(mainRoot, ['branch', '-D', member.worktreeBranch], true);
  }
}

export function sameResolvedDir(a, b) {
  const ra = path.resolve(String(a || ''));
  const rb = path.resolve(String(b || ''));
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

export function hasOtherActiveTurnOnCwd(roster, targetCwd, excludeWorkerName = '') {
  if (!isPlainObject(roster?.members)) return false;
  const excl = String(excludeWorkerName || '').trim().toLowerCase();
  for (const [wName, m] of Object.entries(roster.members)) {
    if (!isPlainObject(m) || m.state === 'killed') continue;
    if (String(wName).toLowerCase() === excl) continue;
    if (!m.cwd || !sameResolvedDir(m.cwd, targetCwd)) continue;
    if (m.state === 'working') return true;
    if (m.executionMode === 'subagent' && m.snapshotActiveTurn === true && Boolean(m.activeSnapshotId)) {
      return true;
    }
  }
  return false;
}

export function markConcurrentSharedOverlapOnCwd(roster, targetCwd, excludeWorkerName = '') {
  if (!isPlainObject(roster?.members)) return false;
  const excl = String(excludeWorkerName || '').trim().toLowerCase();
  let foundOverlap = false;
  for (const [wName, m] of Object.entries(roster.members)) {
    if (!isPlainObject(m) || m.state === 'killed') continue;
    if (String(wName).toLowerCase() === excl) continue;
    if (!m.cwd || !sameResolvedDir(m.cwd, targetCwd)) continue;
    const isActive =
      m.state === 'working' ||
      (m.executionMode === 'subagent' && m.snapshotActiveTurn === true && Boolean(m.activeSnapshotId));
    if (isActive) {
      m.hadConcurrentSharedOverlap = true;
      foundOverlap = true;
    }
  }
  return foundOverlap;
}

function readPrefixHash(absPath, byteLen) {
  if (byteLen <= 0) return crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.alloc(byteLen);
    const n = fs.readSync(fd, buf, 0, byteLen, 0);
    return crypto.createHash('sha256').update(buf.subarray(0, n)).digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function assertSafeNonSymlinkAncestors(rootDir, relPosix, slug) {
  const parts = relPosix.split('/').filter(Boolean);
  let cur = path.resolve(rootDir);
  for (let i = 0; i < parts.length - 1; i++) {
    cur = path.join(cur, parts[i]);
    let st = null;
    try {
      st = fs.lstatSync(cur);
    } catch (err) {
      if (err && err.code === 'ENOENT') break;
      throw makeError('MERGE_IO_ERROR', `[${slug}-merge] Unable to stat directory "${cur}" during merge.`);
    }
    if (st && st.isSymbolicLink()) {
      throw makeError(
        'SYMLINK_FORBIDDEN_IN_MERGE',
        `[${slug}-merge] Ancestor directory "${cur}" cannot be a symbolic link during worktree merge.`
      );
    }
  }
}

/**
 * Forward-syncs newly merged/created `mainRoot/work/**` files (and clean-room pruned branch deletions)
 * into an idle `share`/`branch` worktree right before waking the worker for a new turn, touching ONLY
 * paths that have zero unmerged local edits relative to `worktreeBaseRecord` and updating the base record
 * in lockstep so subsequent `mergeWorktreeToMain` calls never misattribute `mainRoot` artifacts.
 */
export function syncMainWorkToIdleWorktree({ mainRoot, worktreePath, swarmId, workerName, slug }) {
  if (!worktreePath || sameResolvedDir(mainRoot, worktreePath)) return false;
  const baseRecFile = worktreeBaseRecordPath(swarmId, workerName);
  if (!fs.existsSync(baseRecFile)) return false;
  let parsedBase;
  try {
    parsedBase = JSON.parse(fs.readFileSync(baseRecFile, 'utf8'));
  } catch {
    return false;
  }
  if (!isPlainObject(parsedBase?.files)) return false;
  const wtStat = safeLstatOrNull(worktreePath);
  if (!wtStat || wtStat.isSymbolicLink() || !wtStat.isDirectory()) return false;

  const baseFiles = Object.assign(Object.create(null), parsedBase.files);
  const currentWt = scanGuardedWorkspaceTree(worktreePath, slug, false);
  const currentMain = scanGuardedWorkspaceTree(mainRoot, slug, true);
  let mutated = false;

  for (const [relPosix, mainEntry] of Object.entries(currentMain.files)) {
    if (!relPosix.startsWith('work/') || FORBIDDEN_OBJECT_KEYS.has(relPosix)) continue;
    const baseEntry = Object.hasOwn(baseFiles, relPosix) ? baseFiles[relPosix] : null;
    const wtEntry = Object.hasOwn(currentWt.files, relPosix) ? currentWt.files[relPosix] : null;
    const wtUnmodified =
      (!baseEntry && !wtEntry) || Boolean(baseEntry && wtEntry && baseEntry.sha256 === wtEntry.sha256);
    if (!wtUnmodified) continue;
    if (wtEntry && wtEntry.sha256 === mainEntry.sha256) {
      if (!baseEntry || baseEntry.sha256 !== mainEntry.sha256) {
        baseFiles[relPosix] = mainEntry;
        mutated = true;
      }
      continue;
    }
    const srcAbs = path.join(mainRoot, ...relPosix.split('/'));
    const dstAbs = path.join(worktreePath, ...relPosix.split('/'));
    try {
      assertSafeNonSymlinkAncestors(mainRoot, relPosix, slug);
      assertSafeNonSymlinkAncestors(worktreePath, relPosix, slug);
      const srcLst = fs.lstatSync(srcAbs);
      if (srcLst.isSymbolicLink() || !srcLst.isFile()) continue;
      const dstLst = safeLstatOrNull(dstAbs);
      if (dstLst && (dstLst.isSymbolicLink() || dstLst.isDirectory())) continue;
      fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
      clearReadOnlyAttributes(path.dirname(dstAbs));
      if (dstLst) clearReadOnlyAttributes(dstAbs);
      fs.copyFileSync(srcAbs, dstAbs);
      baseFiles[relPosix] = mainEntry;
      mutated = true;
    } catch {
      /* skip non-critical forward sync path */
    }
  }

  // Propagate clean-room pruned branch/raw deletions from `mainRoot` when unmodified in `worktreePath`
  for (const relPosix of Object.keys(baseFiles)) {
    if (!relPosix.startsWith('work/') || FORBIDDEN_OBJECT_KEYS.has(relPosix)) continue;
    if (Object.hasOwn(currentMain.files, relPosix)) continue;
    if (
      !/^work\/(?:topics\/[^/]+\/methods\/[^/]+\/b\d+\/|experiments\/[^/]+\/[^/]+\/raw\/b\d+\/)/i.test(relPosix)
    ) {
      continue;
    }
    const baseEntry = baseFiles[relPosix];
    const wtEntry = Object.hasOwn(currentWt.files, relPosix) ? currentWt.files[relPosix] : null;
    if (baseEntry && wtEntry && baseEntry.sha256 === wtEntry.sha256) {
      const dstAbs = path.join(worktreePath, ...relPosix.split('/'));
      try {
        clearReadOnlyAttributes(dstAbs);
        fs.rmSync(dstAbs, { force: true });
        delete baseFiles[relPosix];
        mutated = true;
      } catch {
        /* ignore */
      }
    }
  }

  if (mutated) {
    atomicWriteJson(baseRecFile, {
      ...parsedBase,
      files: baseFiles,
      updatedAt: new Date().toISOString(),
    });
  }
  return mutated;
}

function isControllerBaselineAlignCaller(rawCaller) {
  const norm = String(rawCaller || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  return norm === CLUSTER_CONTROLLER_NAME || isOuterIdentityName(norm);
}

/**
 * Inspects existing non-symlink regular files under `work/PORTFOLIO.md`, `work/plan/**`
 * (excluding unsealed `DECISION_BRIEF.md` / `RETRO_REPORT.md`), and `work/topics/<T>/TOPIC.md`
 * on `mainRoot` that pass `checkSwarmOwnership(..., explicitRole: 'res-controller')`.
 */
function collectControllerOwnedBaselinePaths(mainRoot, slug) {
  const resolvedMain = path.resolve(mainRoot);
  const workDir = path.join(resolvedMain, 'work');
  const workSt = safeLstatOrNull(workDir);
  if (!workSt || workSt.isSymbolicLink() || !workSt.isDirectory()) return [];

  let decSeal = null;
  let retSeal = null;
  let sealsLoaded = false;
  const loadSealsOnce = () => {
    if (sealsLoaded) return;
    sealsLoaded = true;
    decSeal = readDecisionGovernanceSeal(resolvedMain, slug);
    retSeal = readRetroGovernanceSeal(resolvedMain, slug);
  };

  const candidates = [];

  const portfolioAbs = path.join(workDir, 'PORTFOLIO.md');
  const portfolioSt = safeLstatOrNull(portfolioAbs);
  if (portfolioSt && !portfolioSt.isSymbolicLink() && portfolioSt.isFile()) {
    candidates.push('work/PORTFOLIO.md');
  }

  const walkPlanDir = (absDir, relPrefix) => {
    const dirSt = safeLstatOrNull(absDir);
    if (!dirSt || dirSt.isSymbolicLink() || !dirSt.isDirectory()) return;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const childAbs = path.join(absDir, entry.name);
      const childRel = `${relPrefix}/${entry.name}`;
      const st = safeLstatOrNull(childAbs);
      if (!st || st.isSymbolicLink()) continue;
      if (st.isDirectory()) {
        walkPlanDir(childAbs, childRel);
      } else if (st.isFile()) {
        if (childRel === DECISION_BRIEF_REL_PATH) {
          loadSealsOnce();
          if (!decSeal?.briefSha256 || computeFileSha256OrNull(childAbs) !== decSeal.briefSha256) continue;
        } else if (childRel === RETRO_REPORT_REL_PATH) {
          loadSealsOnce();
          if (!retSeal?.reportSha256 || computeFileSha256OrNull(childAbs) !== retSeal.reportSha256) continue;
        }
        candidates.push(childRel);
      }
    }
  };
  walkPlanDir(path.join(workDir, 'plan'), 'work/plan');

  const topicsDir = path.join(workDir, 'topics');
  const topicsSt = safeLstatOrNull(topicsDir);
  if (topicsSt && !topicsSt.isSymbolicLink() && topicsSt.isDirectory()) {
    let topicEntries = [];
    try {
      topicEntries = fs.readdirSync(topicsDir, { withFileTypes: true });
    } catch {
      topicEntries = [];
    }
    for (const entry of topicEntries) {
      if (entry.isSymbolicLink()) continue;
      const topicDirAbs = path.join(topicsDir, entry.name);
      const topicDirSt = safeLstatOrNull(topicDirAbs);
      if (!topicDirSt || topicDirSt.isSymbolicLink() || !topicDirSt.isDirectory()) continue;
      const topicMdAbs = path.join(topicDirAbs, 'TOPIC.md');
      const topicMdSt = safeLstatOrNull(topicMdAbs);
      if (topicMdSt && !topicMdSt.isSymbolicLink() && topicMdSt.isFile()) {
        candidates.push(`work/topics/${entry.name}/TOPIC.md`);
      }
    }
  }

  const controllerOwnedFiles = [];
  for (const relPosix of candidates) {
    const own = checkSwarmOwnership({
      filePath: relPosix,
      cwd: resolvedMain,
      toolName: 'write_file',
      explicitRole: CLUSTER_CONTROLLER_NAME,
    });
    if (own && own.allowed) {
      controllerOwnedFiles.push(relPosix);
    }
  }
  return controllerOwnedFiles;
}

export function refreshSubagentWakeSnapshotUnlocked({
  member,
  roster,
  mainRoot,
  meta,
  slug,
  skipWorktreeForwardSync = false,
  preserveTurnId = '',
  wakingCaller = '',
}) {
  const workerCwd = member.cwd || mainRoot;
  if (
    !skipWorktreeForwardSync &&
    member.worktreePath &&
    (member.workspace === 'share' || member.workspace === 'branch')
  ) {
    syncMainWorkToIdleWorktree({
      mainRoot,
      worktreePath: member.worktreePath,
      swarmId: meta.swarmId,
      workerName: member.name,
      slug,
    });
  }
  discardMemberActiveSnapshot(member);
  if (!member.instanceId) {
    member.instanceId = mintMemberInstanceId(member.name);
  }
  const headSeq = Number(meta.headSeq || 0);
  const keptTurnId = typeof preserveTurnId === 'string' && preserveTurnId.trim() ? preserveTurnId.trim() : '';
  const turnId = keptTurnId || mintMemberTurnId(member.name, headSeq);
  const concurrentAtStart = sameResolvedDir(workerCwd, mainRoot)
    ? markConcurrentSharedOverlapOnCwd(roster, workerCwd, member.name)
    : false;
  const syncAccepted = !concurrentAtStart && !hasOtherActiveTurnOnCwd(roster, workerCwd, member.name);

  // Standardized Source Baseline Alignment on Wake:
  // When `concurrentAtStart` is true and the waking caller is `res-controller` / `coordinator` / `user-liaison`,
  // anchor controller-owned files (`work/PORTFOLIO.md`, `work/plan/**`, `work/topics/*/TOPIC.md`) into
  // `accepted-trees` BEFORE `capturePreTurnSnapshot` so files `@res-controller` legitimately just wrote
  // are never rolled back when `@res-specialist` or `@res-reviewer` completes its turn.
  if (concurrentAtStart && isControllerBaselineAlignCaller(wakingCaller) && readAcceptedWorkspaceState(mainRoot)) {
    try {
      const controllerOwnedFiles = collectControllerOwnedBaselinePaths(mainRoot, slug);
      if (controllerOwnedFiles.length > 0) {
        commitAcceptedWorkspaceState(mainRoot, { slug, onlyPaths: controllerOwnedFiles });
      }
    } catch {
      /* non-fatal accepted baseline advance */
    }
  }

  const snap = capturePreTurnSnapshot({
    cwd: workerCwd,
    role: member.name,
    sessionId: `${meta.swarmId}:${member.name}`,
    swarmId: meta.swarmId,
    instanceId: member.instanceId,
    turnId,
    taskSeq: headSeq,
    executionSource: 'subagent-post',
    concurrentSharedWritersAtStart: concurrentAtStart,
    boardHeadSeq: headSeq,
    syncAcceptedBaseline: syncAccepted,
  });
  member.activeSnapshotId = snap.snapshotId;
  member.activeSnapshotSeq = headSeq;
  member.activeSnapshotEpoch = snap.workspaceEpoch;
  member.activeTurnId = turnId;
  if (!keptTurnId) {
    member.controlEpoch = readRuntimeControl(mainRoot).controlEpoch;
    delete member.confirmedStopTurnId;
  }
  member.snapshotActiveTurn = true;
  member.hadConcurrentSharedOverlap = concurrentAtStart;
  member.turnStartSeq = headSeq;
  return snap;
}

/**
 * Provisions a newly added worker's workspace (`inherit` | `share` | `branch`), posts its tagged `[swarm:<slug>]`
 * brief to the board, registers its `memberRecord` in `roster.members`, and captures its initial Mode B wake snapshot.
 */
export function provisionWorkerWorkspaceAndRosterEntryUnlocked({
  mainRoot,
  boardDir,
  meta,
  roster,
  slug,
  item,
  resolved,
  wsKind,
  fork,
  addedBy,
  wakingCaller,
  roundId = '',
}) {
  let workerCwd = mainRoot;
  let worktreePath = null;
  let worktreeBranch = null;
  let baseCommit = null;

  if (wsKind === 'share' || wsKind === 'branch') {
    const wt = createIsolatedWorktree({
      mainRoot,
      swarmId: meta.swarmId,
      workerName: item.workerName,
      workspaceKind: wsKind,
      slug,
    });
    workerCwd = wt.worktreePath;
    worktreePath = wt.worktreePath;
    worktreeBranch = wt.worktreeBranch;
    baseCommit = wt.baseCommit;
  }

  const preBriefSeq = meta.headSeq || 0;
  const taggedBrief = item.workerBrief.includes(`[swarm:${slug}]`)
    ? `@${item.workerName} ${item.workerBrief}`
    : `@${item.workerName} [swarm:${slug}] ${item.workerBrief}`;

  let msg;
  try {
    msg = withAdmission(mainRoot, () => appendBoardMessageUnlocked(boardDir, meta, {
      agent: addedBy, text: taggedBrief, kind: 'brief', roundId,
    }));
  } catch (err) {
    if (worktreePath && err.code === 'SWARM_CONTROL_BLOCKED') {
      removeIsolatedWorktree(mainRoot, { worktreePath, worktreeBranch });
    }
    throw err;
  }

  const instanceId = mintMemberInstanceId(item.workerName);
  const memberRecord = {
    name: item.workerName,
    instanceId,
    groupPrefix: item.groupPrefix,
    runner: resolved.runner,
    model: resolved.model,
    executionMode: resolved.executionMode,
    state: 'waiting',
    workspace: wsKind,
    cwd: workerCwd,
    worktreePath,
    worktreeBranch,
    baseCommit,
    fork: fork ? String(fork) : null,
    addedBy,
    ...(roundId ? { roundId, roundJoinedSeq: preBriefSeq } : {}),
    cliSessionId: null,
    pid: null,
    lastReadSeq: preBriefSeq,
    turnStartSeq: preBriefSeq,
    wakeCount: 0,
    activeSnapshotId: null,
    activeSnapshotSeq: null,
    activeSnapshotEpoch: null,
    activeTurnId: null,
    snapshotActiveTurn: false,
    hadConcurrentSharedOverlap: false,
    credentialRevokedAt: null,
    createdAt: msg.time,
    updatedAt: msg.time,
  };
  roster.members[item.workerName] = memberRecord;
  if (resolved.executionMode === 'subagent') {
    refreshSubagentWakeSnapshotUnlocked({
      member: memberRecord,
      roster,
      mainRoot,
      meta,
      slug,
      skipWorktreeForwardSync: true,
      wakingCaller,
    });
  }
  return { memberRecord, taggedBrief, msg, workerCwd };
}

/**
 * Mode B Transactional Post-Turn Gate: enforces TCB snapshot rollback (or kernel control-plane seals)
 * and `evaluateStopContract` BEFORE accepting a Mode B subagent's `post_message`.
 */
export function enforceSubagentPostTurnGateUnlocked({
  member,
  sender,
  msgText,
  roster,
  boardDir,
  mainRoot,
  meta,
  slug,
  priorSubagentTurnId = '',
  frictionModule = 'plugin/hooks/swarm-mcp-server.mjs:handlePostMessage',
  evaluateStopContractFn = null,
  terminalReport = false,
}) {
  const workerCwd = member.cwd || mainRoot;
  const isSharedMain = sameResolvedDir(workerCwd, mainRoot);
  const activeRosterCount = Object.values(roster.members).filter(
    (x) => isPlainObject(x) && x.state !== 'killed'
  ).length;
  let guardRes;
  if (member.activeSnapshotId) {
    const isLegacyStaleSleepSnap =
      member.snapshotActiveTurn !== true && Number(meta.headSeq || 0) > Number(member.turnStartSeq || 0);
    const ambiguousSharedTurn = !isSharedMain
      ? false
      : Boolean(
          isLegacyStaleSleepSnap ||
            member.hadConcurrentSharedOverlap ||
            hasOtherActiveTurnOnCwd(roster, workerCwd, sender) ||
            sender === CLUSTER_CONTROLLER_NAME ||
            (meta.clusterLeaseActive === true && activeRosterCount > 1)
        );
    guardRes = verifyAndRollbackPostTurn({
      snapshotId: member.activeSnapshotId,
      cwd: workerCwd,
      role: sender,
      cleanupSnapshot: true,
      forbidStaleWorkRollback: isLegacyStaleSleepSnap,
      executionSource: 'subagent-post',
      ambiguousSharedTurn,
      expectedInstanceId: member.instanceId || '',
      expectedTurnId: member.activeTurnId || '',
    });
    discardMemberActiveSnapshot(member);
  } else {
    guardRes = verifyKernelControlPlanePostTurn({ cwd: workerCwd, role: sender });
  }
  const preservedConflictFiles = Array.isArray(guardRes.preservedConflictFiles) ? guardRes.preservedConflictFiles : [];
  const preservedConflicts = Array.isArray(guardRes.preservedConflicts) ? guardRes.preservedConflicts : [];

  if (guardRes.rolledBackFiles.length > 0) {
    recordGateFriction(workerCwd, {
      role: sender,
      gateCode: 'OWNERSHIP_VIOLATION_ROLLED_BACK',
      turnMarker: `subagent-post-${meta.headSeq || 0}`,
      detail: guardRes.rolledBackFiles.join(', '),
      module: frictionModule,
      slug,
    });
    refreshSubagentWakeSnapshotUnlocked({
      member,
      roster,
      mainRoot,
      meta,
      slug,
      skipWorktreeForwardSync: true,
      preserveTurnId: priorSubagentTurnId,
      wakingCaller: sender,
    });
    writeBoardRoster(boardDir, roster);
    return {
      rejected: {
        ok: false,
        code: 'OWNERSHIP_VIOLATION_ROLLED_BACK',
        sender,
        rolledBackFiles: guardRes.rolledBackFiles,
        violations: guardRes.violations,
        error: `OWNERSHIP_VIOLATION_ROLLED_BACK: Reverted unauthorized edits [${guardRes.rolledBackFiles.join(', ')}] before board handoff.`,
      },
      preservedConflictFiles,
      preservedConflicts,
    };
  }

  const postMentions = extractMentions(msgText);
  const isHandoffOrFinalPost = terminalReport ||
    postMentions.length > 0 ||
    /\[done\]|(?:_STATUS|VERDICT|EVOLVE_DECISION)\s*:/i.test(msgText) ||
    isStageAndBailTurnText(msgText);

  if (isHandoffOrFinalPost && typeof evaluateStopContractFn === 'function') {
    const stopCheck = evaluateStopContractFn(
      { cwd: workerCwd },
      {
        explicitRole: sender,
        cwd: workerCwd,
        assistantText: msgText,
        turnId: `subagent-post-${meta.headSeq || 0}`,
        stateless: true,
      }
    );
    if (stopCheck.decision === 'continue') {
      refreshSubagentWakeSnapshotUnlocked({
        member,
        roster,
        mainRoot,
        meta,
        slug,
        skipWorktreeForwardSync: true,
        preserveTurnId: priorSubagentTurnId,
        wakingCaller: sender,
      });
      writeBoardRoster(boardDir, roster);
      return {
        rejected: {
          ok: false,
          code: 'DELIVERY_CONTRACT_UNMET',
          sender,
          error: stopCheck.reason,
        },
        preservedConflictFiles,
        preservedConflicts,
      };
    }
  }

  return { rejected: null, preservedConflictFiles, preservedConflicts };
}

/**
 * Harvests changes from a worker's `share` / `branch` git worktree into `<mainRoot>`,
 * validating EVERY changed file through `checkSwarmOwnership` and rejecting out-of-scope edits.
 */
export function mergeWorktreeToMain({
  cwd = process.cwd(),
  name,
  cleanup = false,
  callerRole = '',
} = {}) {
  const slug = pluginSlug();
  const mainRoot = resolveCanonicalProjectRoot(cwd, slug);
  const boardDir = boardDirPath(mainRoot, slug);
  const workerName = String(name || '').trim().toLowerCase();
  if (!workerName) {
    throw makeError('MISSING_WORKER_NAME', 'Worker "name" is required for merge.');
  }
  const callerCtx = resolveSwarmCallerContext({ cwd, mainRoot, slug, requestedCaller: callerRole });
  const { effectiveCaller, isCoordinatorCaller } = callerCtx;

  return withBoardLock(boardDir, () => {
    const meta = readBoardMeta(boardDir);
    const roster = readBoardRoster(boardDir);
    migrateBoardStateUnlocked({ mainRoot, boardDir, meta, roster, slug });
    const member = roster.members[workerName];
    if (!member) {
      throw makeError('UNKNOWN_WORKER', `Worker "${workerName}" is not registered on the swarm board.`);
    }
    if (member.state === 'killed') {
      recordSwarmDiagnosticIncident(mainRoot, {
        dimension: 'D4',
        severity: 'P1',
        code: 'LATE_POST_FROM_TERMINATED_WORKER',
        role: workerName,
        module: 'plugin/hooks/lib-worktree-sandbox.mjs:mergeWorktreeToMain',
        humanSummary: `已终止成员 @${workerName} 的工作树被迟到请求合入，已被安全拦截。`,
        detail: `caller=${effectiveCaller} worker=${workerName} state=killed`,
        autoProtectionTaken: '已拒绝已终止实例的迟到工作树合入操作',
        slug,
      });
      throw makeError(
        'WORKER_TERMINATED',
        `Worker "${workerName}" has already been terminated; late or post-kill merge is forbidden.`
      );
    }
    if (!isCoordinatorCaller && roster.members[effectiveCaller]?.state === 'killed') {
      recordSwarmDiagnosticIncident(mainRoot, {
        dimension: 'D4',
        severity: 'P1',
        code: 'LATE_POST_FROM_TERMINATED_WORKER',
        role: effectiveCaller,
        module: 'plugin/hooks/lib-worktree-sandbox.mjs:mergeWorktreeToMain',
        humanSummary: `已终止调用方 @${effectiveCaller} 试图执行迟到工作树合入，凭据已吊销。`,
        detail: `caller=${effectiveCaller} worker=${workerName}`,
        autoProtectionTaken: '已吊销已终止成员凭据并拦截合入请求',
        slug,
      });
      throw makeError(
        'WORKER_TERMINATED',
        `Caller "@${effectiveCaller}" has been terminated and its credentials are revoked.`
      );
    }
    if (!isCoordinatorCaller && member.addedBy !== effectiveCaller) {
      throw makeError(
        'FORBIDDEN_SWARM_ACTION',
        `Caller "@${effectiveCaller}" is not authorized to merge worker "@${workerName}" (owned by "@${member.addedBy || 'coordinator'}").`
      );
    }
    if (member.state === 'working') {
      throw makeError('WORKER_BUSY', `Worker "${workerName}" is currently working; wait until turn completes before merging.`);
    }
    if (!member.worktreePath || member.workspace === 'inherit') {
      return {
        ok: true,
        worker: workerName,
        workspace: member.workspace || 'inherit',
        mergedFiles: [],
        rejectedFiles: [],
        rolledBackFiles: [],
      };
    }
    const wtPath = member.worktreePath;
    const wtRootStat = safeLstatOrNull(wtPath);
    if (!wtRootStat || wtRootStat.isSymbolicLink() || !wtRootStat.isDirectory()) {
      throw makeError('WORKTREE_MISSING', `Worktree directory "${wtPath}" does not exist or is a symbolic link.`);
    }

    const wtLink = readWorktreeLink(wtPath, slug);
    if (!wtLink.isWorktree || wtLink.worker !== workerName) {
      throw makeError(
        'INVALID_WORKTREE_MAIN_ROOT',
        `Worktree "${wtPath}" failed worktree-link ownership verification for "@${workerName}".`
      );
    }

    let rolledBackFromSnapshot = [];
    if (member.activeSnapshotId) {
      const isLegacyStaleSleepSnap =
        member.snapshotActiveTurn !== true && Number(meta.headSeq || 0) > Number(member.turnStartSeq || 0);
      const snapRes = verifyAndRollbackPostTurn({
        snapshotId: member.activeSnapshotId,
        cwd: wtPath,
        role: workerName,
        cleanupSnapshot: true,
        forbidStaleWorkRollback: isLegacyStaleSleepSnap,
      });
      rolledBackFromSnapshot = snapRes.rolledBackFiles;
      discardMemberActiveSnapshot(member);
    }

    const baseRecFile = worktreeBaseRecordPath(meta.swarmId, workerName);
    if (!fs.existsSync(baseRecFile)) {
      throw makeError(
        'MISSING_WORKTREE_BASE_RECORD',
        `Missing TCB worktree base record "${baseRecFile}" for worker "${workerName}" (fail closed).`
      );
    }
    let parsedBase;
    try {
      parsedBase = JSON.parse(fs.readFileSync(baseRecFile, 'utf8'));
    } catch {
      throw makeError(
        'CORRUPT_WORKTREE_BASE_RECORD',
        `Corrupt TCB worktree base record "${baseRecFile}" for worker "${workerName}" (fail closed).`
      );
    }
    if (!isPlainObject(parsedBase?.files)) {
      throw makeError(
        'CORRUPT_WORKTREE_BASE_RECORD',
        `Invalid TCB worktree base record "${baseRecFile}": missing files map (fail closed).`
      );
    }
    const baseFiles = parsedBase.files;

    const currentWt = scanGuardedWorkspaceTree(wtPath, slug, false);
    const curFiles = currentWt.files;
    const mergedFiles = [];
    const rejectedFiles = [...rolledBackFromSnapshot];
    const rejectionDetails = [];

    for (const symRel of Object.keys(currentWt.symlinks)) {
      if (!rejectedFiles.includes(symRel)) rejectedFiles.push(symRel);
      rejectionDetails.push({
        filePath: symRel,
        reason: `[${slug}-merge] Symbolic link "${symRel}" cannot be merged into main workspace.`,
      });
    }

    const allCandidates = new Set([...Object.keys(baseFiles), ...Object.keys(curFiles)]);
    for (const relPosix of [...allCandidates].sort()) {
      if (FORBIDDEN_OBJECT_KEYS.has(relPosix)) continue;
      if (
        relPosix === `.${slug}/worktree-link.json` ||
        relPosix.startsWith(`.${slug}/board/`) ||
        relPosix.startsWith(`.${slug}/diagnostics/`)
      ) {
        continue;
      }

      const baseEntry = Object.hasOwn(baseFiles, relPosix) ? baseFiles[relPosix] : null;
      const curEntry = Object.hasOwn(curFiles, relPosix) ? curFiles[relPosix] : null;

      let op = null;
      if (!baseEntry && curEntry) op = 'created';
      else if (baseEntry && !curEntry) op = 'deleted';
      else if (baseEntry && curEntry && baseEntry.sha256 !== curEntry.sha256) op = 'modified';
      if (!op) continue;

      const mainTargetAbs = path.join(mainRoot, ...relPosix.split('/'));
      const wtSourceAbs = path.join(wtPath, ...relPosix.split('/'));
      const isRawPath = /^work\/experiments\/[^/]+\/[^/]+\/raw\/.+$/i.test(relPosix);

      assertSafeNonSymlinkAncestors(wtPath, relPosix, slug);
      assertSafeNonSymlinkAncestors(mainRoot, relPosix, slug);

      let toolName = op === 'created' ? 'write_file' : 'edit_file';
      let appendMode = false;
      let skipDiskRawExistCheck = false;

      if (isRawPath && op !== 'deleted') {
        if (fs.existsSync(mainTargetAbs)) {
          const mainStat = fs.statSync(mainTargetAbs);
          if (mainStat.size > 0 && curEntry.size >= mainStat.size) {
            const mainSha = crypto.createHash('sha256').update(fs.readFileSync(mainTargetAbs)).digest('hex');
            const wtPrefixSha = readPrefixHash(wtSourceAbs, mainStat.size);
            if (wtPrefixSha === mainSha) {
              toolName = 'write_file';
              appendMode = true;
              skipDiskRawExistCheck = true;
            } else {
              toolName = 'edit_file';
              appendMode = false;
            }
          } else if (mainStat.size === 0) {
            toolName = 'write_file';
            appendMode = false;
            skipDiskRawExistCheck = true;
          } else {
            toolName = 'edit_file';
            appendMode = false;
          }
        } else {
          toolName = 'write_file';
          appendMode = false;
          skipDiskRawExistCheck = true;
        }
      }

      const ownCheck = checkSwarmOwnership({
        filePath: relPosix,
        cwd: mainRoot,
        toolName,
        appendMode,
        explicitRole: workerName,
        _skipDiskRawExistCheck: skipDiskRawExistCheck,
      });

      if (!ownCheck.allowed) {
        if (!rejectedFiles.includes(relPosix)) rejectedFiles.push(relPosix);
        rejectionDetails.push({ filePath: relPosix, reason: ownCheck.reason });
        continue;
      }

      assertSafeNonSymlinkAncestors(wtPath, relPosix, slug);
      assertSafeNonSymlinkAncestors(mainRoot, relPosix, slug);

      let mainTargetLst = null;
      try {
        mainTargetLst = fs.lstatSync(mainTargetAbs);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          throw makeError('MERGE_IO_ERROR', `[${slug}-merge] Unable to stat target "${mainTargetAbs}".`);
        }
      }
      if (mainTargetLst && (mainTargetLst.isSymbolicLink() || mainTargetLst.isDirectory())) {
        throw makeError(
          'SYMLINK_FORBIDDEN_IN_MERGE',
          `[${slug}-merge] Target path "${mainTargetAbs}" in main workspace is a symbolic link or directory (refusing overwrite).`
        );
      }

      if (op === 'deleted') {
        if (mainTargetLst) {
          clearReadOnlyAttributes(mainTargetAbs);
          fs.rmSync(mainTargetAbs, { force: true });
          mergedFiles.push(relPosix);
        }
      } else {
        const wtSourceLst = fs.lstatSync(wtSourceAbs);
        if (wtSourceLst.isSymbolicLink() || !wtSourceLst.isFile()) {
          throw makeError(
            'SYMLINK_FORBIDDEN_IN_MERGE',
            `[${slug}-merge] Worktree source "${wtSourceAbs}" changed into a symbolic link or non-file (TOCTOU blocked).`
          );
        }
        fs.mkdirSync(path.dirname(mainTargetAbs), { recursive: true });
        clearReadOnlyAttributes(path.dirname(mainTargetAbs));
        if (mainTargetLst) clearReadOnlyAttributes(mainTargetAbs);
        const tmp = `${mainTargetAbs}.merge.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
        fs.copyFileSync(wtSourceAbs, tmp);
        try {
          fs.renameSync(tmp, mainTargetAbs);
        } catch {
          if (mainTargetLst) clearReadOnlyAttributes(mainTargetAbs);
          fs.copyFileSync(tmp, mainTargetAbs);
          try {
            fs.unlinkSync(tmp);
          } catch {
            /* ignore */
          }
        }
        mergedFiles.push(relPosix);
      }
    }

    if (rejectionDetails.length > 0) {
      const auditPath = path.join(boardDir, 'security-events.jsonl');
      fs.appendFileSync(
        auditPath,
        JSON.stringify({
          event: 'WORKTREE_MERGE_FILTERED',
          worker: workerName,
          rejectedFiles,
          rejectionDetails,
          timestamp: new Date().toISOString(),
        }) + '\n',
        'utf8'
      );
    }
    if (rejectedFiles.length > 0) {
      recordSwarmDiagnosticIncident(mainRoot, {
        dimension: 'D1',
        severity: 'P1',
        code: 'WORKTREE_MERGE_REJECTED',
        role: workerName,
        module: 'plugin/hooks/lib-worktree-sandbox.mjs:mergeWorktreeToMain',
        humanSummary: `@${workerName} 独立工作树合入主目录时有 ${rejectedFiles.length} 个越权文件被过滤拦截 (${rejectedFiles.slice(0, 3).join(', ')})。`,
        detail: JSON.stringify(rejectionDetails.length > 0 ? rejectionDetails.slice(0, 5) : rejectedFiles.slice(0, 10)),
        autoProtectionTaken: '仅合入符合角色归属契约的合法文件，越权变更已安全拒止',
        slug,
      });
    }

    if (cleanup) {
      discardMemberActiveSnapshot(member);
      removeIsolatedWorktree(mainRoot, member);
      member.state = 'killed';
      member.worktreePath = null;
    } else {
      const refreshedTree = scanGuardedWorkspaceTree(wtPath, slug, true);
      atomicWriteJson(baseRecFile, {
        swarmId: meta.swarmId,
        workerName,
        mainRoot,
        worktreePath: wtPath,
        baseCommit: member.baseCommit,
        files: refreshedTree.files,
        updatedAt: new Date().toISOString(),
      });
    }
    if (mergedFiles.length > 0) {
      const updatedInMain = [];
      const deletedInMain = [];
      for (const relPosix of mergedFiles) {
        if (fs.existsSync(path.join(mainRoot, ...relPosix.split('/')))) updatedInMain.push(relPosix);
        else deletedInMain.push(relPosix);
      }
      try {
        commitAcceptedWorkspaceState(mainRoot, {
          slug,
          onlyPaths: updatedInMain,
          deletedPaths: deletedInMain,
        });
      } catch {
        /* non-fatal accepted baseline advance */
      }
    }
    writeBoardRoster(boardDir, roster);

    return {
      ok: true,
      worker: workerName,
      workspace: member.workspace,
      mergedFiles,
      rejectedFiles,
      rolledBackFiles: rolledBackFromSnapshot,
      rejectionDetails,
      cleanedUp: Boolean(cleanup),
    };
  });
}

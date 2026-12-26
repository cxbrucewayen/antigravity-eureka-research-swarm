/**
 * Coexistence-safe Swarm Scope, Role Detection & Zero-Trust File-Ownership Engine (v1.0).
 *
 * Key architectural guarantees (zero external dependencies, Node.js >= 20):
 *   1. Uses Antigravity's injected `PLUGIN_ROOT` and `PLUGIN_DATA` environment variables.
 *   2. Fast-path isolation: returns `{ allowed: true, skipped: true }` in ~1ms for any
 *      conversation or workspace not belonging to THIS plugin (never blocks other Swarms!).
 *   3. Automatic `@role` extraction from Antigravity's `transcriptPath` with native shard
 *      normalization (`res-specialist-2` -> `res-specialist`, `producer-1` -> `producer`).
 *   4. Hard Kernel Invariants execute BEFORE `.eureka-research-swarm/ownership.json` so
 *      misconfigured ownership manifests can never grant reviewers/reproducers write access
 *      to deliverables or allow overwriting immutable raw experimental logs.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import {
  FOREGROUND_EXPERIMENT_WORK_SUBDIRS,
  inspectCanonicalProjectCoordinates,
  isExecutableResearchScriptPath,
  validateCanonicalWorkspacePath,
} from './lib-canonical-paths.mjs';
import { isExecutableScriptPath, isStagingPlaceholderJsonText } from './lib-evidence-policy.mjs';

export const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const VALID_INTERACTION_MODES = new Set(['interactive', 'autonomous']);

export const VALID_RETRO_MODES = new Set(['manual', 'auto', 'off']);

export const VALID_DECISION_KINDS = new Set([
  'TACTICAL_PIVOT',
  'TOPIC_SWITCH',
  'PARADIGM_ESCAPE',
  'PRUNING_CHAMPION_SELECTION',
  'STRATEGIC_REFRAME',
  'NOVELTY_COLLISION',
  'PROTOCOL_CHANGE',
  'BASELINE_SUBSTITUTION',
  'UNPLANNED_ROLE_FORGE',
  'BUDGET_ESCALATION',
  'STRIKE_ESCALATION',
  'CUSTOM_DEVIATION',
]);

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isDirectExecution(metaFilename) {
  if (!process.argv[1] || !metaFilename) return false;
  const argvAbs = path.resolve(process.argv[1]);
  const metaAbs = path.resolve(metaFilename);
  if (argvAbs === metaAbs) return true;
  try {
    return fs.realpathSync(argvAbs) === fs.realpathSync(metaAbs);
  } catch {
    return false;
  }
}

export function safeOwnGet(obj, key) {
  if (!isPlainObject(obj) || typeof key !== 'string' || FORBIDDEN_OBJECT_KEYS.has(key)) {
    return undefined;
  }
  return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

export function parseSafeFlags(argv) {
  const out = Object.create(null);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (typeof a === 'string' && a.startsWith('--')) {
      const eqIdx = a.indexOf('=');
      if (eqIdx > 2) {
        const k = a.slice(2, eqIdx);
        const v = a.slice(eqIdx + 1);
        if (!k || FORBIDDEN_OBJECT_KEYS.has(k)) continue;
        out[k] = v;
        continue;
      }
      const k = a.slice(2);
      const next = argv[i + 1];
      if (!k || FORBIDDEN_OBJECT_KEYS.has(k)) {
        if (next && !next.startsWith('--')) i++;
        continue;
      }
      if (!next || next.startsWith('--')) out[k] = true;
      else {
        out[k] = next;
        i++;
      }
    }
  }
  return out;
}

export function isVisualizerRole(role, baseRole = '') {
  const r = String(role || '').toLowerCase();
  const b = String(baseRole || '').toLowerCase() || r.replace(/-\d+$/, '');
  return r === 'res-visualizer' || b === 'res-visualizer' || r.endsWith('-visualizer') || b.endsWith('-visualizer');
}

export function isIllustratorRole(role, baseRole = '') {
  const r = String(role || '').toLowerCase();
  const b = String(baseRole || '').toLowerCase() || r.replace(/-\d+$/, '');
  return (
    r === 'res-illustrator' ||
    b === 'res-illustrator' ||
    r === 'illustrator' ||
    b === 'illustrator' ||
    r.endsWith('-illustrator') ||
    b.endsWith('-illustrator')
  );
}

export function isTheoristRole(role, baseRole = '') {
  const r = String(role || '').toLowerCase();
  const b = String(baseRole || '').toLowerCase() || r.replace(/-\d+$/, '');
  return (
    r === 'res-theorist' ||
    b === 'res-theorist' ||
    r === 'theorist' ||
    b === 'theorist' ||
    r.endsWith('-theorist') ||
    b.endsWith('-theorist')
  );
}

export function isArtCriticRole(role, baseRole = '') {
  const r = String(role || '').toLowerCase();
  const b = String(baseRole || '').toLowerCase() || r.replace(/-\d+$/, '');
  return (
    r === 'res-art-critic' ||
    b === 'res-art-critic' ||
    r === 'art-critic' ||
    b === 'art-critic' ||
    r.endsWith('-art-critic') ||
    b.endsWith('-art-critic')
  );
}

export function isVerifierRole(role, baseRole) {
  if (isArtCriticRole(role, baseRole)) return false;
  return (
    role === 'res-reviewer' ||
    baseRole === 'res-reviewer' ||
    role === 'auditor' ||
    baseRole === 'auditor' ||
    role === 'reviewer' ||
    baseRole === 'reviewer' ||
    role.endsWith('-reviewer') ||
    role.endsWith('-auditor') ||
    role.endsWith('-verifier') ||
    baseRole.endsWith('-reviewer') ||
    baseRole.endsWith('-auditor') ||
    baseRole.endsWith('-verifier')
  );
}

export function isReproducerRole(role, baseRole) {
  return (
    role === 'fw-reproducer' ||
    baseRole === 'fw-reproducer' ||
    role.endsWith('-reproducer') ||
    baseRole.endsWith('-reproducer')
  );
}

export function isCuratorRole(role, baseRole) {
  return (
    role === 'res-curator' ||
    baseRole === 'res-curator' ||
    role === 'curator' ||
    baseRole === 'curator' ||
    role.endsWith('-curator') ||
    baseRole.endsWith('-curator')
  );
}

/**
 * `@res-controller` is the internal Swarm cluster controller (v2.3 dual-loop dialogue reactor).
 * It is NOT the human-facing coordinator: governance approvals stay with the foreground liaison/user.
 */
export function isControllerRole(role, baseRole = '') {
  const r = String(role || '').toLowerCase();
  const b = String(baseRole || '').toLowerCase() || r.replace(/-\d+$/, '');
  return r === 'res-controller' || b === 'res-controller';
}

function isPlannerOrLeadRole(role, baseRole) {
  return (
    role === 'res-lead' ||
    baseRole === 'res-lead' ||
    role === 'res-methodologist' ||
    baseRole === 'res-methodologist' ||
    role === 'res-scheduler' ||
    baseRole === 'res-scheduler' ||
    role === 'lead-planner' ||
    baseRole === 'lead-planner' ||
    role.endsWith('-planner') ||
    baseRole.endsWith('-planner')
  );
}

/**
 * Built-in Zero-Trust role invariants (enforced BEFORE ownership.json when THIS plugin is active).
 */
export const BUILT_IN_INVARIANTS = [
  {
    name: 'verifier-no-deliverable-edits',
    matchRole: isVerifierRole,
    allowOnlyGlobs: ['work/reviews/**'],
    denyGlobs: [
      'work/topics/**',
      'work/baselines/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/experiments/**',
      'work/framework/**',
      'work/extensions/**',
      'work/plan/**',
      'work/literature/**',
      'work/repro-reports/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/visual-reviews/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Verifier Guard: "@${role}" is an independent verifier/reviewer and cannot edit "${filePath}". Write review reports under work/reviews/ only and @mention the owning worker on the swarm board.`,
  },
  {
    name: 'art-critic-visual-reviews-isolation',
    matchRole: isArtCriticRole,
    allowOnlyGlobs: ['work/visual-reviews/**'],
    denyGlobs: [
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/data/**',
      'work/topics/**',
      'work/baselines/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/experiments/**',
      'work/framework/**',
      'work/extensions/**',
      'work/plan/**',
      'work/literature/**',
      'work/reviews/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Art-Critic Guard: "@${role}" is a read-only blind visual auditor and cannot edit "${filePath}". Write <=25-line blind visual critiques under work/visual-reviews/ only and @mention @res-visualizer or @res-illustrator on the swarm board.`,
  },
  {
    name: 'visualizer-figures-sandbox-isolation',
    matchRole: isVisualizerRole,
    allowOnlyGlobs: ['work/figures/**'],
    denyGlobs: [
      'work/overview/**',
      'work/theory/**',
      'work/data/**',
      'work/topics/**',
      'work/baselines/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/experiments/**',
      'work/framework/**',
      'work/extensions/**',
      'work/plan/**',
      'work/literature/**',
      'work/reviews/**',
      'work/visual-reviews/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Visualizer Guard: "@${role}" may only write figure contracts, sources, previews, and exports under work/figures/** (blocked "${filePath}").`,
  },
  {
    name: 'illustrator-overview-sandbox-isolation',
    matchRole: isIllustratorRole,
    allowOnlyGlobs: ['work/overview/**'],
    denyGlobs: [
      'work/figures/**',
      'work/theory/**',
      'work/visual-reviews/**',
      'work/data/**',
      'work/topics/**',
      'work/baselines/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/experiments/**',
      'work/framework/**',
      'work/extensions/**',
      'work/plan/**',
      'work/literature/**',
      'work/reviews/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Illustrator Guard: "@${role}" may only write Hero Method Overview blueprints, assets, previews, and exports under work/overview/** (blocked "${filePath}").`,
  },
  {
    name: 'theorist-theory-sandbox-isolation',
    matchRole: isTheoristRole,
    allowOnlyGlobs: ['work/theory/**'],
    denyGlobs: [
      'work/figures/**',
      'work/overview/**',
      'work/visual-reviews/**',
      'work/data/**',
      'work/topics/**',
      'work/baselines/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/experiments/**',
      'work/framework/**',
      'work/extensions/**',
      'work/plan/**',
      'work/literature/**',
      'work/reviews/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Theorist Guard: "@${role}" may only write code-anchored mathematical proofs, verify_theory.py verification scripts, and complexity analyses under work/theory/** (blocked "${filePath}").`,
  },
  {
    name: 'reproducer-cleanroom-isolation',
    matchRole: isReproducerRole,
    allowOnlyGlobs: ['work/repro-reports/**'],
    denyGlobs: [
      'work/topics/**',
      'work/baselines/**',
      'work/framework/**',
      'work/experiments/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/extensions/**',
      'work/reviews/**',
      'work/visual-reviews/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/plan/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Reproducer Guard: "@${role}" is a clean-room reproducer and cannot modify "${filePath}". Write reproduction reports under work/repro-reports/ only.`,
  },
  {
    name: 'planner-lead-no-raw-or-deliverable-edits',
    matchRole: isPlannerOrLeadRole,
    denyGlobs: [
      'work/topics/*/methods/**',
      'work/baselines/**',
      'work/experiments/**',
      'work/framework/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/reviews/**',
      'work/visual-reviews/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Planner/Lead Guard: "@${role}" cannot directly edit raw experiments, framework code, figures, overviews, theory proofs, or final deliverables ("${filePath}").`,
  },
  {
    name: 'controller-portfolio-plan-and-control-plane-only',
    matchRole: isControllerRole,
    allowOnlyGlobs: ['work/PORTFOLIO.md', 'work/plan/**', 'work/topics/*/TOPIC.md', '.eureka-research-swarm/**'],
    denyGlobs: [
      'work/topics/*/methods/**',
      'work/experiments/**',
      'work/baselines/**',
      'work/framework/**',
      'work/deliverables/**',
      'work/drafts/**',
      'work/reviews/**',
      'work/visual-reviews/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Controller Guard: "@${role}" is the internal Swarm cluster controller and may only edit work/PORTFOLIO.md, work/plan/**, work/topics/*/TOPIC.md, and control-plane state (blocked "${filePath}"). Delegate methods, experiments, framework code, figures, overviews, theory, reviews, and deliverables to the owning specialist on the swarm board.`,
  },
  {
    name: 'curator-plan-and-memory-only',
    matchRole: isCuratorRole,
    allowOnlyGlobs: ['work/plan/**', '.eureka-research-swarm/memory/retro-*.json'],
    denyGlobs: [
      'work/deliverables/**',
      'work/drafts/**',
      'work/topics/**',
      'work/baselines/**',
      'work/framework/**',
      'work/reviews/**',
      'work/visual-reviews/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/repro-reports/**',
    ],
    message: (role, filePath) =>
      `Zero-Trust Curator Guard: "@${role}" is an experience distillation curator and cannot edit "${filePath}". Write retro reports under work/plan/ and harvest/proposal JSON artifacts under .eureka-research-swarm/memory/retro-*.json only.`,
  },
];

let cachedPluginSlugRoot = null;
let cachedPluginSlug = null;

export function pluginRoot() {
  return process.env.PLUGIN_ROOT || path.resolve(import.meta.dirname, '..');
}

export function pluginSlug() {
  if (process.env.SWARM_PLUGIN_SLUG) return process.env.SWARM_PLUGIN_SLUG.trim();
  const root = pluginRoot();
  if (cachedPluginSlug && cachedPluginSlugRoot === root) return cachedPluginSlug;

  const candidateManifests = [
    path.join(root, 'plugin.json'),
    path.join(root, '.claude-plugin', 'plugin.json'),
    path.join(root, 'gemini-extension.json'),
  ];
  for (const manifestPath of candidateManifests) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (typeof manifest?.name === 'string' && manifest.name.trim()) {
        cachedPluginSlugRoot = root;
        cachedPluginSlug = manifest.name.trim();
        return cachedPluginSlug;
      }
    } catch {
      /* try next manifest candidate */
    }
  }

  try {
    const skillsDir = path.join(root, 'skills');
    if (fs.existsSync(skillsDir)) {
      const dirs = fs
        .readdirSync(skillsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort((a, b) => a.length - b.length);
      const dirSet = new Set(dirs);
      for (const d of dirs) {
        if (dirSet.has(`${d}-reviewer`) || dirSet.has(`${d}-lead`)) {
          cachedPluginSlugRoot = root;
          cachedPluginSlug = d;
          return cachedPluginSlug;
        }
      }
    }
  } catch {
    /* ignore */
  }

  cachedPluginSlugRoot = root;
  const base = path.basename(root);
  const genericHostNames = new Set([
    'plugin',
    'runtime',
    'claude',
    'codex',
    'gemini',
    'cursor',
    'vscode',
    'windsurf',
    'opencode',
    'roo',
    'agents',
    '.agents',
    '.cursor',
    '.codex',
    '.copilot',
    '.roo',
  ]);
  cachedPluginSlug = base && !genericHostNames.has(base.toLowerCase()) ? base : 'eureka-research-swarm';
  return cachedPluginSlug;
}

export function homeDir() {
  return process.env.USERPROFILE || process.env.HOME || os.homedir();
}

export function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 1) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

export function sleepSyncMs(ms) {
  const wait = Math.max(1, Math.floor(Number(ms) || 1));
  try {
    const sab = new SharedArrayBuffer(4);
    Atomics.wait(new Int32Array(sab), 0, 0, wait);
  } catch {
    const end = Date.now() + wait;
    while (Date.now() < end) {
      /* spin fallback when SharedArrayBuffer is unavailable */
    }
  }
}

/**
 * Recursively clears Windows/POSIX read-only (`0o444`) attributes before overwrite or directory removal,
 * never following symbolic links.
 */
export function clearReadOnlyAttributes(targetPath) {
  let lst;
  try {
    lst = fs.lstatSync(targetPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    return;
  }
  if (lst.isSymbolicLink()) return;
  if (lst.isFile()) {
    if ((lst.mode & 0o200) === 0) {
      try {
        fs.chmodSync(targetPath, 0o666);
      } catch (err) {
        if (!err || !['ENOENT', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      }
    }
    return;
  }
  if (lst.isDirectory()) {
    if ((lst.mode & 0o200) === 0) {
      try {
        fs.chmodSync(targetPath, 0o777);
      } catch (err) {
        if (!err || !['ENOENT', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      }
    }
    let children = [];
    try {
      children = fs.readdirSync(targetPath);
    } catch (err) {
      if (err && ['ENOENT', 'EPERM', 'EACCES'].includes(err.code)) return;
      return;
    }
    for (const child of children) {
      clearReadOnlyAttributes(path.join(targetPath, child));
    }
  }
}

function assertNonSymlinkRegularTarget(targetPath) {
  let lst = null;
  try {
    lst = fs.lstatSync(targetPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  if (lst.isSymbolicLink() || !lst.isFile()) {
    const e = new Error(
      `SYMLINK_FORBIDDEN_IN_WORKSPACE: Refusing to write JSON through symbolic link or non-file "${targetPath}".`
    );
    e.code = 'SYMLINK_FORBIDDEN_IN_WORKSPACE';
    throw e;
  }
  return lst;
}

/**
 * Cross-platform atomic JSON writer (`tmp + rename` with copy+unlink fallback,
 * anti-symlink lstat check, Windows `0o444` read-only clear, and guaranteed tmp cleanup).
 */
export function atomicWriteJson(targetPath, data) {
  const dir = path.dirname(targetPath);
  try {
    const dirSt = fs.lstatSync(dir);
    if (dirSt.isSymbolicLink()) {
      const e = new Error(
        `SYMLINK_FORBIDDEN_IN_WORKSPACE: Refusing to write JSON into symbolic link directory "${dir}".`
      );
      e.code = 'SYMLINK_FORBIDDEN_IN_WORKSPACE';
      throw e;
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  fs.mkdirSync(dir, { recursive: true });
  const preSt = assertNonSymlinkRegularTarget(targetPath);
  if (preSt) {
    try {
      fs.chmodSync(targetPath, 0o666);
    } catch {
      /* ignore */
    }
  }
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  const serialized = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  try {
    try {
      fs.renameSync(tmpPath, targetPath);
    } catch {
      const curSt = assertNonSymlinkRegularTarget(targetPath);
      if (curSt) {
        try {
          fs.chmodSync(targetPath, 0o666);
        } catch {
          /* ignore */
        }
      }
      fs.copyFileSync(tmpPath, targetPath);
    }
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
  }
}

/**
 * Persistent state directory isolated strictly to THIS plugin.
 * Prefers Antigravity's `PLUGIN_DATA`, falling back to `~/.antigravity-swarms/<slug>`.
 */
export function stateRoot() {
  if (process.env.SWARM_STATE_ROOT) return process.env.SWARM_STATE_ROOT;
  if (process.env.PLUGIN_DATA) return process.env.PLUGIN_DATA;
  return path.join(homeDir(), '.antigravity-swarms', pluginSlug());
}

/** Private per-project namespaces shared by otherwise independent runtime services. */
export function projectGuardDir(mainRoot, domain) {
  const p = path.resolve(mainRoot);
  const key = pluginSlug() + ':' + (process.platform === 'win32' ? p.toLowerCase() : p);
  const id = createHash('sha256').update(key).digest('hex');
  return path.join(stateRoot(), 'guards', domain, id);
}

export function locksDir() {
  const d = path.join(stateRoot(), 'locks');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export function freezeSessionsDir() {
  const d = path.join(stateRoot(), 'freeze-sessions');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const worktreesPathReBySlug = new Map();
let cachedNoWorktreeCtrlKey = '';

export function readWorktreeLink(cwd = process.cwd(), slug = pluginSlug()) {
  const startAbs = path.resolve(cwd || process.cwd());
  const stopTmp = path.resolve(os.tmpdir());
  const stopHome = path.resolve(homeDir());
  let worktreesPathRe = worktreesPathReBySlug.get(slug);
  if (!worktreesPathRe) {
    const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    worktreesPathRe = new RegExp(`^(.*)[/\\\\]\\.${escapedSlug}[/\\\\]worktrees[/\\\\]([a-z0-9][a-z0-9_-]{0,23})$`, 'i');
    worktreesPathReBySlug.set(slug, worktreesPathRe);
  }
  let cur = startAbs;

  while (true) {
    const ctrlDir = path.join(cur, `.${slug}`);
    const linkPath = path.join(ctrlDir, 'worktree-link.json');
    let ctrlStat = null;
    try {
      ctrlStat = fs.lstatSync(ctrlDir, { bigint: true });
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        const e = new Error(`[${slug}-lock] Unreadable control directory "${ctrlDir}" (fail closed).`);
        e.code = 'CORRUPT_WORKTREE_LINK';
        throw e;
      }
    }

    if (ctrlStat) {
      if (ctrlStat.isSymbolicLink()) {
        const e = new Error(`[${slug}-lock] Control directory "${ctrlDir}" cannot be a symbolic link (fail closed).`);
        e.code = 'SYMLINK_FORBIDDEN_IN_WORKTREE_LINK';
        throw e;
      }
      const ctrlDirKey =
        ctrlStat.isDirectory() && !worktreesPathRe.test(cur)
          ? `${ctrlDir}\0${ctrlStat.ino}\0${ctrlStat.mtimeNs}\0${ctrlStat.ctimeNs}`
          : '';
      if (ctrlDirKey && ctrlDirKey === cachedNoWorktreeCtrlKey) {
        break;
      }
      let linkStat = null;
      try {
        linkStat = fs.lstatSync(linkPath);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          const e = new Error(`[${slug}-lock] Unreadable worktree-link.json "${linkPath}" (fail closed).`);
          e.code = 'CORRUPT_WORKTREE_LINK';
          throw e;
        }
      }

      if (linkStat) {
        if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
          const e = new Error(
            `[${slug}-lock] worktree-link.json ("${linkPath}") cannot be a symbolic link or non-file (fail closed).`
          );
          e.code = 'SYMLINK_FORBIDDEN_IN_WORKTREE_LINK';
          throw e;
        }
        let parsed;
        try {
          parsed = JSON.parse(fs.readFileSync(linkPath, 'utf8'));
        } catch {
          const e = new Error(`[${slug}-lock] Corrupt JSON in worktree-link.json ("${linkPath}") (fail closed).`);
          e.code = 'CORRUPT_WORKTREE_LINK';
          throw e;
        }
        if (!isPlainObject(parsed) || typeof parsed.mainRoot !== 'string' || !parsed.mainRoot.trim()) {
          const e = new Error(
            `[${slug}-lock] Invalid worktree-link.json ("${linkPath}"): non-empty string "mainRoot" is required.`
          );
          e.code = 'CORRUPT_WORKTREE_LINK';
          throw e;
        }
        const workerName = typeof parsed.worker === 'string' ? parsed.worker.trim().toLowerCase() : '';
        if (!workerName || !/^[a-z0-9][a-z0-9_-]{0,23}$/.test(workerName)) {
          const e = new Error(
            `[${slug}-lock] Invalid worktree-link.json ("${linkPath}"): valid "worker" identifier is required.`
          );
          e.code = 'CORRUPT_WORKTREE_LINK';
          throw e;
        }
        const rawMain = parsed.mainRoot.trim();
        if (rawMain.includes('\0') || hasWindowsAdsStream(rawMain)) {
          const e = new Error(`[${slug}-lock] Unsafe mainRoot "${rawMain}" in worktree-link.json.`);
          e.code = 'CORRUPT_WORKTREE_LINK';
          throw e;
        }
        const absMain = path.resolve(cur, rawMain);
        let mainStat = null;
        try {
          mainStat = fs.lstatSync(absMain);
        } catch {
          mainStat = null;
        }
        if (!mainStat || mainStat.isSymbolicLink() || !mainStat.isDirectory()) {
          const e = new Error(
            `[${slug}-lock] worktree-link.json mainRoot "${absMain}" does not exist or is a symbolic link / non-directory.`
          );
          e.code = 'INVALID_WORKTREE_MAIN_ROOT';
          throw e;
        }

        // Anti-pivot verification (C1 / QA-BUG-1): verify `<absMain>/.<slug>/worktrees/<worker>` is a real non-symlink
        // chain pointing to `cur`, and matches `EUREKA_SWARM_MAIN_ROOT` when present!
        const mainCtrlDir = path.join(absMain, `.${slug}`);
        const mainWorktreesDir = path.join(mainCtrlDir, 'worktrees');
        const expectedWtDir = path.join(mainWorktreesDir, workerName);
        for (const [checkLabel, checkPath] of [
          ['control dir', mainCtrlDir],
          ['worktrees dir', mainWorktreesDir],
          ['worker worktree', expectedWtDir],
        ]) {
          let st = null;
          try {
            st = fs.lstatSync(checkPath);
          } catch {
            st = null;
          }
          if (!st || st.isSymbolicLink() || !st.isDirectory()) {
            const e = new Error(
              `[${slug}-lock] Invalid worktree-link.json mainRoot "${absMain}": ${checkLabel} "${checkPath}" is missing or a symbolic link (cross-directory pivot blocked).`
            );
            e.code = 'INVALID_WORKTREE_MAIN_ROOT';
            throw e;
          }
        }

        let realCur = '';
        let realExpectedWt = '';
        let realAbsMain = '';
        try {
          realCur = fs.realpathSync(cur);
          realExpectedWt = fs.realpathSync(expectedWtDir);
          realAbsMain = fs.realpathSync(absMain);
        } catch {
          const e = new Error(`[${slug}-lock] Unable to resolve realpath for worktree "${cur}" or mainRoot "${absMain}".`);
          e.code = 'INVALID_WORKTREE_MAIN_ROOT';
          throw e;
        }
        const normEq = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
        if (!normEq(realCur, realExpectedWt)) {
          const e = new Error(
            `[${slug}-lock] Cross-directory worktree pivot blocked: worktree "${cur}" does not reside at "${expectedWtDir}".`
          );
          e.code = 'INVALID_WORKTREE_MAIN_ROOT';
          throw e;
        }
        const envMainRaw = typeof process.env.EUREKA_SWARM_MAIN_ROOT === 'string' ? process.env.EUREKA_SWARM_MAIN_ROOT.trim() : '';
        if (envMainRaw) {
          let realEnvMain = '';
          try {
            realEnvMain = fs.realpathSync(path.resolve(envMainRaw));
          } catch {
            realEnvMain = path.resolve(envMainRaw);
          }
          if (!normEq(realAbsMain, realEnvMain)) {
            const e = new Error(
              `[${slug}-lock] Worktree mainRoot "${absMain}" mismatches trusted EUREKA_SWARM_MAIN_ROOT "${envMainRaw}".`
            );
            e.code = 'INVALID_WORKTREE_MAIN_ROOT';
            throw e;
          }
        }

        return {
          isWorktree: true,
          worktreeRoot: cur,
          mainRoot: absMain,
          worker: workerName,
          baseCommit: typeof parsed.baseCommit === 'string' && parsed.baseCommit.trim() ? parsed.baseCommit.trim() : null,
          linkPath,
        };
      }

      if (worktreesPathRe.test(cur)) {
        const e = new Error(
          `[${slug}-lock] Missing required worktree-link.json inside isolated worktree "${cur}" (fail closed).`
        );
        e.code = 'CORRUPT_WORKTREE_LINK';
        throw e;
      }

      if (ctrlStat.isDirectory()) {
        // Already at a primary project root (`.${slug}` exists without `worktree-link.json`)
        if (ctrlDirKey) cachedNoWorktreeCtrlKey = ctrlDirKey;
        break;
      }
    } else if (worktreesPathRe.test(cur)) {
      const e = new Error(
        `[${slug}-lock] Missing control directory "${ctrlDir}" inside isolated worktree "${cur}" (fail closed).`
      );
      e.code = 'CORRUPT_WORKTREE_LINK';
      throw e;
    }

    const parent = path.dirname(cur);
    if (parent === cur || parent === stopTmp || parent === stopHome) {
      break;
    }
    cur = parent;
  }

  return {
    isWorktree: false,
    worktreeRoot: null,
    mainRoot: startAbs,
    worker: null,
    baseCommit: null,
    linkPath: null,
  };
}

export function resolveCanonicalProjectRoot(cwd = process.cwd(), slug = pluginSlug()) {
  return readWorktreeLink(cwd, slug).mainRoot;
}

// ============================================================================
// v2.3 Dynamic Swarm-Lease Guard (`board/meta.json` -> `clusterLeaseActive`)
// ============================================================================

export const SWARM_CLUSTER_ACTIVE_WRITE_CODE = 'SWARM_CLUSTER_ACTIVE_DELEGATE_VIA_CONTROLLER';
export const FOREGROUND_EXPERIMENT_WRITE_CODE = 'FOREGROUND_EXPERIMENT_DELEGATE_REQUIRED';

/**
 * Returns `true` iff `rosterObj.members` contains at least one plain-object member entry
 * AND every member entry has `state === 'killed'` (no live/waiting/working/stopped members left).
 */
export function areAllRosterMembersTerminated(rosterObj) {
  if (!isPlainObject(rosterObj) || !isPlainObject(rosterObj.members)) return false;
  const entries = [];
  for (const [k, v] of Object.entries(rosterObj.members)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k) || !isPlainObject(v)) continue;
    entries.push(v);
  }
  if (entries.length === 0) return false;
  return entries.every((m) => m.state === 'killed');
}

/**
 * Inspects `<canonicalRoot>/.<slug>/board/meta.json` with fail-closed semantics:
 *   - Missing (`ENOENT`) `.eureka-research-swarm`, `board`, or `meta.json` -> `{ active: false, corrupt: false, meta: null }`
 *   - Symlink, non-directory/non-file, corrupt JSON, non-object JSON, or corrupt `worktree-link.json`
 *     -> `{ active: true, corrupt: true, meta: null }` (fail closed!).
 *   - Stale post-termination lease (`clusterLeaseActive === true` without `manualLeaseOverride === true`,
 *     while a non-empty `roster.json` has 100% `killed` members) -> `{ active: false, staleTerminatedLease: true, corrupt: false, meta }`.
 */
export function inspectSwarmBoardLeaseState(baseDir = process.cwd(), slug = pluginSlug()) {
  let canonicalBaseDir;
  try {
    canonicalBaseDir = readWorktreeLink(baseDir, slug).mainRoot;
  } catch {
    return { active: true, corrupt: true, meta: null };
  }
  const ctrlDir = path.join(canonicalBaseDir, `.${slug}`);
  const boardDir = path.join(ctrlDir, 'board');
  const metaPath = path.join(boardDir, 'meta.json');
  for (const dirPath of [ctrlDir, boardDir]) {
    let st;
    try {
      st = fs.lstatSync(dirPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') return { active: false, corrupt: false, meta: null };
      return { active: true, corrupt: true, meta: null };
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
      return { active: true, corrupt: true, meta: null };
    }
  }
  let metaStat;
  try {
    metaStat = fs.lstatSync(metaPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return { active: false, corrupt: false, meta: null };
    return { active: true, corrupt: true, meta: null };
  }
  if (metaStat.isSymbolicLink() || !metaStat.isFile()) {
    return { active: true, corrupt: true, meta: null };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (!isPlainObject(parsed)) {
      return { active: true, corrupt: true, meta: null };
    }
    if (parsed.clusterLeaseActive === true && parsed.manualLeaseOverride !== true) {
      const rosterPath = path.join(boardDir, 'roster.json');
      let rosterStat = null;
      try {
        rosterStat = fs.lstatSync(rosterPath);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          return { active: true, corrupt: true, meta: null };
        }
      }
      if (rosterStat) {
        if (rosterStat.isSymbolicLink() || !rosterStat.isFile()) {
          return { active: true, corrupt: true, meta: null };
        }
        const rosterParsed = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
        if (!isPlainObject(rosterParsed)) {
          return { active: true, corrupt: true, meta: null };
        }
        if (areAllRosterMembersTerminated(rosterParsed)) {
          return { active: false, staleTerminatedLease: true, corrupt: false, meta: parsed };
        }
      }
    }
    return { active: parsed.clusterLeaseActive === true, corrupt: false, meta: parsed };
  } catch {
    return { active: true, corrupt: true, meta: null };
  }
}

/**
 * Safely reads `<canonicalRoot>/.<slug>/board/meta.json` (non-symlink regular file only).
 * Returns `null` when absent, unreadable, symlinked, or not a plain JSON object.
 */
export function readSwarmBoardMetaSafe(baseDir = process.cwd(), slug = pluginSlug()) {
  return inspectSwarmBoardLeaseState(baseDir, slug).meta;
}

/**
 * `true` iff the canonical project's swarm board currently leases `work/**` to the background
 * Swarm cluster (`meta.clusterLeaseActive === true`) OR `board/meta.json` is corrupt/symlinked (fail closed).
 */
export function isSwarmClusterLeaseActive(baseDir = process.cwd(), slug = pluginSlug()) {
  return inspectSwarmBoardLeaseState(baseDir, slug).active;
}

/**
 * `true` when an initialized Swarm research workspace is in `PROJECT_IDLE` between milestones
 * (`board/meta.json` exists, `meta.manualHandover !== true`, and `project.json` exists).
 */
export function isSwarmProjectIdleExperimentGuarded(baseDir = process.cwd(), slug = pluginSlug()) {
  const leaseState = inspectSwarmBoardLeaseState(baseDir, slug);
  if (leaseState.corrupt) return true;
  if (!isPlainObject(leaseState.meta) || leaseState.meta.manualHandover === true) return false;
  const projState = readProjectConfig(baseDir, slug);
  return projState.exists;
}

/**
 * Foreground (role-less) liaison write guard:
 *   1. Active cluster lease (`clusterLeaseActive === true`): all `work/**` is leased to `@res-controller`.
 *   2. Post-milestone `PROJECT_IDLE` (`board/meta.json` exists without `manualHandover`, `project.json` active):
 *      blocks ad-hoc/non-canonical paths, executable scripts, and direct writes into research execution trees,
 *      routing follow-up experiments back through `@res-controller` under canonical `Ti / rXX / b1..bk`.
 */
function enforceForegroundSwarmLease(normFile, filePath, canonicalBaseDir, slug, knownProjState = null, absCandidate = '') {
  let targetRoot = null;
  let mode = null;
  const directLease = inspectSwarmBoardLeaseState(canonicalBaseDir, slug);
  if (directLease.active) {
    targetRoot = canonicalBaseDir;
    mode = 'lease';
  } else if (isPlainObject(directLease.meta) && directLease.meta.manualHandover !== true) {
    const pState = knownProjState || readProjectConfig(canonicalBaseDir, slug);
    if (pState.exists) {
      targetRoot = canonicalBaseDir;
      mode = 'idle';
    }
  } else if (!directLease.meta && (!knownProjState || !knownProjState.exists)) {
    const ancestorWs = discoverTargetWorkspaceRoot(path.join(canonicalBaseDir, '__probe__'), slug);
    if (ancestorWs) {
      const ancLease = inspectSwarmBoardLeaseState(ancestorWs, slug);
      if (ancLease.active) {
        targetRoot = ancestorWs;
        mode = 'lease';
      } else if (isPlainObject(ancLease.meta) && ancLease.meta.manualHandover !== true && readProjectConfig(ancestorWs, slug).exists) {
        targetRoot = ancestorWs;
        mode = 'idle';
      }
    }
  }
  if (!targetRoot) return null;

  if (mode === 'lease') {
    const normWork = normalizePosix(path.join(targetRoot, 'work'), targetRoot).replace(/\/+$/g, '');
    if (normFile !== normWork && !normFile.startsWith(normWork + '/')) return null;
    return {
      allowed: false,
      code: SWARM_CLUSTER_ACTIVE_WRITE_CODE,
      reason: `[${slug}-lock] ${SWARM_CLUSTER_ACTIVE_WRITE_CODE}: Research work/** is currently leased to the active Swarm cluster (@res-controller). Do NOT write work/** directly from the foreground liaison session ("${filePath}") — communicate via swarm({ action: "talk" | "dispatch" }), or call swarm({ action: "handover" }) only when the user explicitly asks you to edit directly.`,
    };
  }

  const idleRoot = targetRoot;

  const normIdleRoot = normalizePosix(idleRoot, idleRoot).replace(/\/+$/g, '');
  if (normFile !== normIdleRoot && !normFile.startsWith(normIdleRoot + '/')) return null;
  const resolvedTarget = absCandidate || path.resolve(canonicalBaseDir, filePath);
  const casePreservingRel = path.relative(idleRoot, resolvedTarget).replace(/\\/g, '/').replace(/\/+$/g, '');
  if (!casePreservingRel || casePreservingRel.startsWith('..')) return null;

  const coords = inspectCanonicalProjectCoordinates(idleRoot, { slug });
  const canonRes = validateCanonicalOrOverviewPath({
    relPosix: casePreservingRel,
    projectRoot: idleRoot,
    slug,
    coords,
    enforceDocZoneScripts: true,
  });
  if (!canonRes.ok) {
    return {
      allowed: false,
      code: canonRes.code,
      reason: canonRes.reason,
    };
  }

  const segs = casePreservingRel.split('/');
  const isTopicDocOnly = segs[0] === 'work' && segs[1] === 'topics' && segs.length === 4 && segs[3] === 'TOPIC.md';
  const hitsProtectedWorkZone =
    segs[0] === 'work' &&
    segs.length >= 2 &&
    (FOREGROUND_EXPERIMENT_WORK_SUBDIRS.has(segs[1]) || segs[1] === 'overview') &&
    !isTopicDocOnly;
  if (hitsProtectedWorkZone || isExecutableResearchScriptPath(casePreservingRel)) {
    return {
      allowed: false,
      code: FOREGROUND_EXPERIMENT_WRITE_CODE,
      reason: `[${slug}-lock] ${FOREGROUND_EXPERIMENT_WRITE_CODE}: Active research project is in PROJECT_IDLE on topic "${coords.activeTopic}" (next canonical slot: ${coords.activeTopic} / ${coords.nextRoundId} / b1..bk). Do NOT hand-craft scripts or experiment outputs from the foreground liaison ("${filePath}") — delegate follow-up experiments via swarm({ action: "talk" | "dispatch" }) so @res-controller records them under "${coords.nextMethodsSlot}" & "${coords.nextRawMetricsSlot}" (or call swarm({ action: "handover" }) only if the user explicitly requested manual editing).`,
    };
  }
  return null;
}

export function ownershipFilePath(cwd) {
  const slug = pluginSlug();
  try {
    const wt = readWorktreeLink(cwd, slug);
    if (wt.isWorktree) {
      return path.join(wt.mainRoot, `.${slug}`, 'ownership.json');
    }
  } catch {
    /* fall back to local path so corrupt link fails closed in readProjectConfig/checkSwarmOwnership */
  }
  return path.join(cwd, `.${slug}`, 'ownership.json');
}

export function projectFilePath(cwd) {
  const slug = pluginSlug();
  const root = resolveCanonicalProjectRoot(cwd, slug);
  return path.join(root, `.${slug}`, 'project.json');
}

export function isValidBaselineSlug(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || FORBIDDEN_OBJECT_KEYS.has(s)) return false;
  if (s === '.' || s === '..' || s.includes('..') || s.endsWith('.')) return false;
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(s);
}

export function validateProjectManifestObject(parsed, filePath, slug = pluginSlug()) {
  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      reason: `[${slug}-lock] Corrupt project manifest ${filePath}: root must be a JSON object (fail closed).`,
    };
  }
  for (const boolField of [
    'baselineLocked',
    'kickoffRequired',
    'kickoffApproved',
    'livingHypothesisOnly',
    'tacticsLocked',
    'strategicReframePending',
  ]) {
    const bVal = safeOwnGet(parsed, boolField);
    if (bVal !== undefined && typeof bVal !== 'boolean') {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "${boolField}" must be a boolean (fail closed).`,
      };
    }
  }
  for (const optStrField of ['kickoffApprovedAt', 'kickoffNote', 'userSeed']) {
    const sVal = safeOwnGet(parsed, optStrField);
    if (sVal !== undefined && sVal !== null && typeof sVal !== 'string') {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "${optStrField}" must be a string or null (fail closed).`,
      };
    }
  }
  const tmVal = safeOwnGet(parsed, 'thinkingMode');
  if (tmVal !== undefined && (typeof tmVal !== 'string' || (tmVal !== 'lite' && tmVal !== 'standard' && tmVal !== 'ultra'))) {
    return {
      ok: false,
      reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "thinkingMode" must be "lite", "standard", or "ultra" (fail closed).`,
    };
  }
  const modeVal = safeOwnGet(parsed, 'mode');
  if (modeVal !== undefined && (typeof modeVal !== 'string' || !['greenfield', 'mount', 'fast-track'].includes(modeVal))) {
    return {
      ok: false,
      reason: `[${slug}-lock] Corrupt project manifest ${filePath}: invalid "mode" (fail closed).`,
    };
  }
  for (const pathArrField of ['mountedReadOnlyPaths', 'sealedPaths']) {
    const val = safeOwnGet(parsed, pathArrField);
    if (val !== undefined) {
      const validStrings =
        Array.isArray(val) &&
        val.every(
          (x) =>
            typeof x === 'string' &&
            x.trim().length > 0 &&
            !x.includes('\0') &&
            x.trim() !== '.' &&
            x.trim() !== '..' &&
            !x.split(/[\\/]+/).includes('..')
        );
      if (!validStrings) {
        return {
          ok: false,
          reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "${pathArrField}" must be an array of safe non-empty relative path strings (fail closed).`,
        };
      }
    }
  }
  const lbVal = safeOwnGet(parsed, 'lockedBaselines');
  if (lbVal !== undefined) {
    if (!Array.isArray(lbVal) || !lbVal.every((x) => isValidBaselineSlug(x))) {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "lockedBaselines" must be an array of valid baseline slugs (fail closed).`,
      };
    }
  }

  const imVal = safeOwnGet(parsed, 'interactionMode');
  if (imVal !== undefined && (typeof imVal !== 'string' || !VALID_INTERACTION_MODES.has(imVal))) {
    return {
      ok: false,
      reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "interactionMode" must be "interactive" or "autonomous" (fail closed).`,
    };
  }

  const rmVal = safeOwnGet(parsed, 'retroMode');
  if (rmVal !== undefined && (typeof rmVal !== 'string' || !VALID_RETRO_MODES.has(rmVal))) {
    return {
      ok: false,
      reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "retroMode" must be "manual", "auto", or "off" (fail closed).`,
    };
  }

  const praVal = safeOwnGet(parsed, 'pendingRetroApproval');
  if (praVal !== undefined && praVal !== null) {
    if (!isPlainObject(praVal)) {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "pendingRetroApproval" must be null or a JSON object (fail closed).`,
      };
    }
    const rId = safeOwnGet(praVal, 'retroId');
    const rPropAt = safeOwnGet(praVal, 'proposedAt');
    const rRepPath = safeOwnGet(praVal, 'reportPath');
    const rOpCount = safeOwnGet(praVal, 'opCount');
    const rYield = safeOwnGet(praVal, 'awaitingTurnYield');
    const rPresAt = safeOwnGet(praVal, 'presentedAt');
    const rPropSha = safeOwnGet(praVal, 'proposalSha256');
    const validRetroPending =
      typeof rId === 'string' &&
      /^RETRO-\d{3,}$/.test(rId) &&
      typeof rPropAt === 'string' &&
      rPropAt.trim().length > 0 &&
      rRepPath === 'work/plan/RETRO_REPORT.md' &&
      typeof rOpCount === 'number' &&
      Number.isInteger(rOpCount) &&
      rOpCount >= 0 &&
      typeof rYield === 'boolean' &&
      (rPresAt === undefined || rPresAt === null || typeof rPresAt === 'string') &&
      (rPropSha === undefined || rPropSha === null || (typeof rPropSha === 'string' && /^[0-9a-f]{64}$/i.test(rPropSha)));
    if (!validRetroPending) {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: invalid "pendingRetroApproval" schema (fail closed).`,
      };
    }
  }

  const pudVal = safeOwnGet(parsed, 'pendingUserDecision');
  if (pudVal !== undefined && pudVal !== null) {
    if (!isPlainObject(pudVal)) {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: "pendingUserDecision" must be null or a JSON object (fail closed).`,
      };
    }
    const decId = safeOwnGet(pudVal, 'decisionId');
    const decKind = safeOwnGet(pudVal, 'kind');
    const decTitle = safeOwnGet(pudVal, 'title');
    const decOrig = safeOwnGet(pudVal, 'originalPlan');
    const decFind = safeOwnGet(pudVal, 'empiricalFinding');
    const decRefs = safeOwnGet(pudVal, 'evidenceRefs');
    const decOpts = safeOwnGet(pudVal, 'options');
    const decRec = safeOwnGet(pudVal, 'recommended');
    const decBrief = safeOwnGet(pudVal, 'briefPath');
    const decYield = safeOwnGet(pudVal, 'awaitingTurnYield');
    const decReqAt = safeOwnGet(pudVal, 'requestedAt');
    const decTopic = safeOwnGet(pudVal, 'topicId');
    const decRound = safeOwnGet(pudVal, 'roundId');
    const decPresAt = safeOwnGet(pudVal, 'presentedAt');

    const validHeader =
      typeof decId === 'string' &&
      /^DEC-\d{3,}$/.test(decId) &&
      typeof decKind === 'string' &&
      VALID_DECISION_KINDS.has(decKind) &&
      (decTopic === undefined || decTopic === null || (typeof decTopic === 'string' && !decTopic.includes('\0'))) &&
      (decRound === undefined || decRound === null || (typeof decRound === 'string' && !decRound.includes('\0'))) &&
      typeof decTitle === 'string' &&
      decTitle.trim().length > 0 &&
      typeof decOrig === 'string' &&
      decOrig.trim().length > 0 &&
      typeof decFind === 'string' &&
      decFind.trim().length > 0 &&
      typeof decRec === 'string' &&
      decRec.trim().length > 0 &&
      decBrief === 'work/plan/DECISION_BRIEF.md' &&
      typeof decYield === 'boolean' &&
      typeof decReqAt === 'string' &&
      decReqAt.trim().length > 0 &&
      (decPresAt === undefined || decPresAt === null || typeof decPresAt === 'string');

    const validRefs =
      Array.isArray(decRefs) &&
      decRefs.every(
        (r) =>
          typeof r === 'string' &&
          r.trim().length > 0 &&
          !r.includes('\0') &&
          !r.split(/[\\/]+/).includes('..')
      );
    const validOpts =
      Array.isArray(decOpts) &&
      decOpts.length >= 2 &&
      decOpts.every(
        (o) =>
          isPlainObject(o) &&
          typeof safeOwnGet(o, 'key') === 'string' &&
          safeOwnGet(o, 'key').trim().length > 0 &&
          typeof safeOwnGet(o, 'label') === 'string' &&
          safeOwnGet(o, 'label').trim().length > 0
      );

    if (!validHeader || !validRefs || !validOpts) {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: invalid "pendingUserDecision" schema (fail closed).`,
      };
    }
  }

  const adtVal = safeOwnGet(parsed, 'approvedDecisionTokens');
  if (adtVal !== undefined) {
    const validTokens =
      Array.isArray(adtVal) &&
      adtVal.every((t) => {
        if (!isPlainObject(t)) return false;
        const tId = safeOwnGet(t, 'decisionId');
        const tKind = safeOwnGet(t, 'kind');
        const tTopic = safeOwnGet(t, 'topicId');
        const tRound = safeOwnGet(t, 'roundId');
        const tChoice = safeOwnGet(t, 'choice');
        const tSlug = safeOwnGet(t, 'targetSlug');
        const tNote = safeOwnGet(t, 'note');
        const tAppAt = safeOwnGet(t, 'approvedAt');
        const tConsumed = safeOwnGet(t, 'consumed');
        return (
          typeof tId === 'string' &&
          /^DEC-\d{3,}$/.test(tId) &&
          typeof tKind === 'string' &&
          VALID_DECISION_KINDS.has(tKind) &&
          (tTopic === undefined || tTopic === null || typeof tTopic === 'string') &&
          (tRound === undefined || tRound === null || typeof tRound === 'string') &&
          typeof tChoice === 'string' &&
          tChoice.trim().length > 0 &&
          (tSlug === undefined || tSlug === null || typeof tSlug === 'string') &&
          (tNote === undefined || tNote === null || typeof tNote === 'string') &&
          typeof tAppAt === 'string' &&
          tAppAt.trim().length > 0 &&
          typeof tConsumed === 'boolean'
        );
      });
    if (!validTokens) {
      return {
        ok: false,
        reason: `[${slug}-lock] Corrupt project manifest ${filePath}: invalid "approvedDecisionTokens" schema (fail closed).`,
      };
    }
  }

  return { ok: true };
}

function sanitizeArrayDeep(arr) {
  return arr.map((x) => (isPlainObject(x) ? sanitizePlainManifest(x) : Array.isArray(x) ? sanitizeArrayDeep(x) : x));
}

export function sanitizePlainManifest(obj) {
  const clean = {};
  if (!isPlainObject(obj)) return clean;
  for (const [k, v] of Object.entries(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(k)) continue;
    clean[k] = isPlainObject(v)
      ? sanitizePlainManifest(v)
      : Array.isArray(v)
        ? sanitizeArrayDeep(v)
        : v;
  }
  return clean;
}

let cachedProjKey = '';
let cachedProjSanitized = null;

export function readProjectConfig(baseDir, slug = pluginSlug(), _resolvedMainRoot = '') {
  let effectiveBase = _resolvedMainRoot || baseDir;
  if (!_resolvedMainRoot) {
    try {
      effectiveBase = resolveCanonicalProjectRoot(baseDir, slug);
    } catch (err) {
      const fallbackPath = path.join(baseDir, `.${slug}`, 'worktree-link.json');
      return {
        exists: true,
        corrupt: true,
        project: null,
        path: fallbackPath,
        reason: err instanceof Error ? err.message : `[${slug}-lock] Corrupt worktree-link.json (fail closed).`,
      };
    }
  }
  const p = path.join(effectiveBase, `.${slug}`, 'project.json');
  let lst;
  try {
    lst = fs.lstatSync(p, { bigint: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, corrupt: false, project: null, path: p };
    }
    return {
      exists: true,
      corrupt: true,
      project: null,
      path: p,
      reason: `[${slug}-lock] Unreadable project manifest ${p} (fail closed).`,
    };
  }
  if (lst.isSymbolicLink() || !lst.isFile()) {
    return {
      exists: true,
      corrupt: true,
      project: null,
      path: p,
      reason: `[${slug}-lock] Corrupt project manifest ${p}: symbolic links and non-files are forbidden (fail closed).`,
    };
  }
  const statKey = `${p}\0${lst.ino}\0${lst.size}\0${lst.mtimeNs}\0${lst.ctimeNs}`;
  if (statKey === cachedProjKey && cachedProjSanitized) {
    return { exists: true, corrupt: false, project: structuredClone(cachedProjSanitized), path: p };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return {
      exists: true,
      corrupt: true,
      project: null,
      path: p,
      reason: `[${slug}-lock] Corrupt project manifest ${p} (fail closed).`,
    };
  }
  const check = validateProjectManifestObject(parsed, p, slug);
  if (!check.ok) {
    return {
      exists: true,
      corrupt: true,
      project: null,
      path: p,
      reason: check.reason,
    };
  }
  const sanitized = sanitizePlainManifest(parsed);
  cachedProjKey = statKey;
  cachedProjSanitized = sanitized;
  return { exists: true, corrupt: false, project: structuredClone(sanitized), path: p };
}

export function sanitizeId(id) {
  return String(id || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
}

let activeSyncRealpathMemo = null;

export function resolveDeepestRealPath(absPath) {
  if (activeSyncRealpathMemo && activeSyncRealpathMemo.has(absPath)) {
    return activeSyncRealpathMemo.get(absPath);
  }
  const tail = [];
  let cur = absPath;
  while (true) {
    if (activeSyncRealpathMemo && activeSyncRealpathMemo.has(cur)) {
      const cachedCur = activeSyncRealpathMemo.get(cur);
      const out = tail.length > 0 ? path.join(cachedCur, ...tail) : cachedCur;
      activeSyncRealpathMemo.set(absPath, out);
      return out;
    }
    const base = path.basename(cur);
    const parent = path.dirname(cur);
    if (!/[*?]/.test(base)) {
      let lst = null;
      try {
        lst = fs.lstatSync(cur);
      } catch {
        lst = null;
      }
      if (lst) {
        let realCur = cur;
        if (
          process.platform === 'win32' &&
          !lst.isSymbolicLink() &&
          !base.includes('~') &&
          activeSyncRealpathMemo &&
          parent !== cur
        ) {
          realCur = path.join(resolveDeepestRealPath(parent), base);
        } else {
          try {
            realCur = fs.realpathSync.native ? fs.realpathSync.native(cur) : fs.realpathSync(cur);
          } catch {
            realCur = cur;
          }
        }
        if (activeSyncRealpathMemo) activeSyncRealpathMemo.set(cur, realCur);
        const out = tail.length > 0 ? path.join(realCur, ...tail) : realCur;
        if (activeSyncRealpathMemo) activeSyncRealpathMemo.set(absPath, out);
        return out;
      }
    }
    if (parent === cur) {
      return absPath;
    }
    tail.unshift(base);
    cur = parent;
  }
}

export function hasWindowsAdsStream(rawPath, resolvedPath = '') {
  if (process.platform !== 'win32') return false;
  const rawStripped = String(rawPath || '').replace(/^[a-zA-Z]:/, '');
  if (rawStripped.includes(':')) return true;
  const resStripped = String(resolvedPath || '').replace(/^[a-zA-Z]:/, '');
  return resStripped.includes(':');
}

/**
 * True when `absPath` is an operating-system symlink that neither the current
 * user nor any agent running as that user could have planted or redirected:
 * the link itself is owned by root, and it sits in a root-owned directory that
 * is not group- or world-writable. Typical cases are macOS `/var`, `/tmp` and
 * `/etc` (-> `/private/...`) and immutable-distro `/home` (-> `var/home`).
 *
 * Never trusted on Windows (no POSIX ownership) or when this process itself
 * runs as root, because root could have created any root-owned link.
 */
export function isTrustedSystemSymlink(absPath, linkStat = null) {
  if (process.platform === 'win32') return false;
  if (typeof process.getuid !== 'function' || process.getuid() === 0) return false;
  let st = linkStat;
  try {
    if (!st) st = fs.lstatSync(absPath);
  } catch {
    return false;
  }
  if (!st || !st.isSymbolicLink() || st.uid !== 0) return false;
  const parentDir = path.dirname(path.resolve(absPath));
  let parentSt = null;
  try {
    parentSt = fs.lstatSync(parentDir);
  } catch {
    return false;
  }
  if (!parentSt || !parentSt.isDirectory() || parentSt.uid !== 0) return false;
  return (parentSt.mode & 0o022) === 0;
}

export function normalizePosix(p, baseDir = process.cwd()) {
  const abs = path.resolve(baseDir, p);
  const realResolved = resolveDeepestRealPath(abs).replace(/\\/g, '/');
  return process.platform === 'win32' ? realResolved.toLowerCase() : realResolved;
}

const globTemplateRegexCache = new Map();
const globCompiledRegexCache = new Map();

export function globToRegExp(globPattern, baseDir = process.cwd()) {
  const regCacheKey = activeSyncRealpathMemo ? `re:${baseDir}\0${globPattern}` : '';
  if (regCacheKey && activeSyncRealpathMemo.has(regCacheKey)) {
    return activeSyncRealpathMemo.get(regCacheKey);
  }
  let g = String(globPattern || '').trim().replace(/\\/g, '/');
  if (!path.isAbsolute(g) && !/^[a-zA-Z]:\//.test(g) && !g.includes('..')) {
    const normBase = normalizePosix(baseDir, baseDir).replace(/\/+$/, '');
    const cleanRel = g.replace(/^(?:\.\/)+/, '');
    const normRel = process.platform === 'win32' ? cleanRel.toLowerCase() : cleanRel;
    const compiledKey = `${normBase}\0${normRel}`;
    const hitCompiled = globCompiledRegexCache.get(compiledKey);
    if (hitCompiled !== undefined) {
      if (regCacheKey) activeSyncRealpathMemo.set(regCacheKey, hitCompiled);
      return hitCompiled;
    }
    let tailSource = globTemplateRegexCache.get(normRel);
    if (tailSource === undefined) {
      const pat = normRel.endsWith('/') ? `${normRel}**` : normRel;
      tailSource = pat
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\/\*\*\//g, '___GLOBSTAR_SLASH___')
        .replace(/\*\*/g, '___GLOBSTAR___')
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '[^/]')
        .replace(/___GLOBSTAR_SLASH___/g, '/(?:.+/)?')
        .replace(/___GLOBSTAR___/g, '.*');
      if (globTemplateRegexCache.size > 512) globTemplateRegexCache.clear();
      globTemplateRegexCache.set(normRel, tailSource);
    }
    const baseEscaped = normBase.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const fullSource = tailSource ? `^${baseEscaped}/${tailSource}$` : `^${baseEscaped}$`;
    const compiled = new RegExp(fullSource, 'i');
    if (globCompiledRegexCache.size > 1024) globCompiledRegexCache.clear();
    globCompiledRegexCache.set(compiledKey, compiled);
    if (regCacheKey) activeSyncRealpathMemo.set(regCacheKey, compiled);
    return compiled;
  }
  if (!path.isAbsolute(g) && !/^[a-zA-Z]:\//.test(g)) {
    g = normalizePosix(path.join(baseDir, g), baseDir);
  } else {
    g = normalizePosix(g, baseDir);
  }
  if (g.endsWith('/')) g += '**';
  const escaped = g
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\/\*\*\//g, '___GLOBSTAR_SLASH___')
    .replace(/\*\*/g, '___GLOBSTAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/___GLOBSTAR_SLASH___/g, '/(?:.+/)?')
    .replace(/___GLOBSTAR___/g, '.*');
  const compiled = new RegExp(`^${escaped}$`, 'i');
  if (regCacheKey) activeSyncRealpathMemo.set(regCacheKey, compiled);
  return compiled;
}

function readTranscriptHead(transcriptPath, maxBytes = 262144) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return '';
  try {
    const lst = fs.lstatSync(transcriptPath);
    if (lst.isSymbolicLink() || !lst.isFile()) return '';
    const toRead = Math.min(maxBytes, Math.max(0, lst.size));
    if (toRead === 0) return '';
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      const buf = Buffer.alloc(toRead);
      const bytes = fs.readSync(fd, buf, 0, toRead, 0);
      return buf.subarray(0, bytes).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractMessageContentText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const item of content) {
    if (typeof item === 'string') parts.push(item);
    else if (isPlainObject(item)) {
      if (typeof item.text === 'string') parts.push(item.text);
      else if (typeof item.content === 'string') parts.push(item.content);
    }
  }
  return parts.join('\n');
}

function isHostBoilerplateUserBlock(text) {
  const t = String(text || '').trim();
  if (!t) return true;
  if (/^<environment_context>[\s\S]*<\/environment_context>$/i.test(t)) return true;
  if (/^<permissions instructions>[\s\S]*<\/permissions instructions>$/i.test(t)) return true;
  if (/^<collaboration_mode>[\s\S]*<\/collaboration_mode>$/i.test(t)) return true;
  if (/^#\s*AGENTS\.md instructions\b/i.test(t) && !/\[swarm:[a-z0-9_-]+\]/i.test(t)) return true;
  return false;
}

function stripLeadingHostBoilerplate(text) {
  return String(text || '')
    .replace(/^\s*<environment_context>[\s\S]*?<\/environment_context>\s*/gi, '')
    .replace(/^\s*<permissions instructions>[\s\S]*?<\/permissions instructions>\s*/gi, '')
    .trim();
}

function parseWorkerRoleFromBriefText(rawPrompt, fullHead, slug) {
  const cleaned = stripLeadingHostBoilerplate(rawPrompt);
  if (!cleaned) return null;
  if (/^\s*(?:<[^>]+>\s*)*\/swarm\b/i.test(cleaned)) return null;

  // Foreign Swarm Coexistence Guard: never claim workers explicitly tagged `[swarm:<other-swarm>]`!
  const explicitSwarmTag = /\[swarm:([a-z0-9_-]+)\]/i.exec(cleaned) || /\[swarm:([a-z0-9_-]+)\]/i.exec(fullHead);
  if (explicitSwarmTag && explicitSwarmTag[1].toLowerCase() !== String(slug || '').toLowerCase()) {
    return null;
  }

  const escapedSlug = escapeRegExp(slug);
  const candidates = [];

  const lineMention = /(?:^|\n)\s*(?:<[^>]+>\s*)*@([a-z0-9][a-z0-9_-]{1,23})\b/i.exec(cleaned);
  if (lineMention) candidates.push(lineMention[1].toLowerCase());

  const taggedBriefMention = new RegExp(
    `@([a-z0-9][a-z0-9_-]{1,23})\\s+\\[swarm:${escapedSlug}\\]`,
    'i'
  ).exec(cleaned);
  if (taggedBriefMention) candidates.push(taggedBriefMention[1].toLowerCase());

  const youAreMention = new RegExp(
    `\\[swarm:${escapedSlug}\\][^\\n]{0,120}?\\bYou are @?([a-z0-9][a-z0-9_-]{1,23})\\b`,
    'i'
  ).exec(cleaned);
  if (youAreMention) candidates.push(youAreMention[1].toLowerCase());

  const postAsMention = /post_message\(\s*\{\s*as:\s*["']([a-z0-9][a-z0-9_-]{1,23})["']/i.exec(cleaned);
  if (postAsMention) candidates.push(postAsMention[1].toLowerCase());

  const boardHeaderMention = /recorded on the board as #\d+ for @([a-z0-9][a-z0-9_-]{1,23})\b/i.exec(cleaned);
  if (boardHeaderMention) candidates.push(boardHeaderMention[1].toLowerCase());

  const skillRoleMatch = new RegExp(
    `[/\\\\]skills[/\\\\]${escapedSlug}-(controller|lead|librarian|methodologist|specialist|synthesizer|reviewer|evolver|scheduler|arch|dev|integrator|reproducer|foundry|curator|visualizer|art-critic|illustrator)[/\\\\]SKILL\\.md`,
    'i'
  ).exec(cleaned);
  if (skillRoleMatch) {
    const map = {
      controller: 'res-controller',
      lead: 'res-lead',
      librarian: 'res-librarian',
      methodologist: 'res-methodologist',
      specialist: 'res-specialist',
      synthesizer: 'res-synthesizer',
      reviewer: 'res-reviewer',
      evolver: 'res-evolver',
      scheduler: 'res-scheduler',
      arch: 'fw-architect',
      dev: 'fw-developer',
      integrator: 'fw-integrator',
      reproducer: 'fw-reproducer',
      foundry: 'role-foundry',
      curator: 'res-curator',
      visualizer: 'res-visualizer',
      'art-critic': 'res-art-critic',
      illustrator: 'res-illustrator',
    };
    const mapped = map[skillRoleMatch[1].toLowerCase()];
    if (mapped) candidates.push(mapped);
  }

  const looksLikeSwarm =
    transcriptMatchesThisPlugin(cleaned, slug) ||
    transcriptMatchesThisPlugin(fullHead, slug) ||
    /swarm_worker|read_board|post_message|-board\b|【任务目标】|【必读技能】|You own /i.test(cleaned);
  if (!looksLikeSwarm) return null;

  const reserved = new Set(['coordinator', 'orchestrator', 'user-liaison', 'all', 'narrator', 'monitor']);
  for (const c of candidates) {
    if (c && !reserved.has(c)) return c;
  }
  return null;
}

/**
 * Checks whether a transcript explicitly belongs to THIS swarm plugin
 * (via `[swarm:<slug>]` brief marker, built-in `skills/<slug>*`, or `.${slug}/custom-skills/ext-*`).
 */
export function transcriptMatchesThisPlugin(head, slug = pluginSlug()) {
  if (!head) return false;
  const escaped = escapeRegExp(slug);
  const markerRe = new RegExp(`\\[swarm:${escaped}\\]`, 'i');
  if (markerRe.test(head)) return true;
  const skillRe = new RegExp(`[/\\\\]skills[/\\\\]${escaped}(?:-[a-z0-9-]+)?[/\\\\]SKILL\\.md`, 'i');
  if (skillRe.test(head)) return true;
  const customSkillRe = new RegExp(`\\.${escaped}[/\\\\]custom-skills[/\\\\]ext-[a-z0-9-]+[/\\\\]SKILL\\.md`, 'i');
  return customSkillRe.test(head);
}

/**
 * Checks whether a transcript belongs to the Swarm Coordinator rather than a spawned worker.
 * Note: Codex/Claude subagent transcripts (`session_meta.payload.source.subagent` / `parent_thread_id` / `isSidechain`)
 * often inline global `AGENTS.md` mentioning `skills/<slug>/SKILL.md` in developer messages, so subagent
 * transcripts are NEVER classified as top-level Coordinator transcripts!
 */
export function isCoordinatorTranscript(head, slug = pluginSlug()) {
  if (!head) return false;
  const firstLines = head.split(/\r?\n/, 6);
  for (const raw of firstLines) {
    const t = raw.trim();
    if (!t.startsWith('{')) continue;
    try {
      const obj = JSON.parse(t);
      if (obj?.type === 'session_meta' && isPlainObject(obj.payload)) {
        if (
          (typeof obj.payload.parent_thread_id === 'string' && obj.payload.parent_thread_id.trim()) ||
          isPlainObject(obj.payload.source?.subagent) ||
          isPlainObject(obj.payload.thread_source?.subagent)
        ) {
          return false;
        }
      }
      if (obj?.isSidechain === true) return false;
    } catch {
      /* ignore */
    }
  }
  const escaped = escapeRegExp(slug);
  const orchSkillRe = new RegExp(`(?:[/\\\\]|\\\\\\\\)+skills(?:[/\\\\]|\\\\\\\\)+${escaped}(?:[/\\\\]|\\\\\\\\)+SKILL\\.md`, 'i');
  if (orchSkillRe.test(head)) {
    // Only treat as coordinator when the orchestrator SKILL.md was actually loaded or in a non-Codex-developer context
    if (!/"type"\s*:\s*"session_meta"/.test(head)) return true;
  }
  if (/# You are the swarm coordinator|(?:[/\\]|\\\\)+native_swarm(?:[/\\]|\\\\)+SKILL\.md/i.test(head)) return true;
  return false;
}

function extractCandidateUserPrompts(head) {
  const lines = head.split(/\r?\n/);
  const prompts = [];
  let parsedAnyJson = false;
  let isSubagentMeta = false;
  let parentThreadId = null;
  let hostHint = null;
  let codexRoleHint = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!trimmed.startsWith('{')) {
      prompts.push(head);
      break;
    }
    try {
      const obj = JSON.parse(trimmed);
      parsedAnyJson = true;
      if (obj?.type === 'session_meta' && isPlainObject(obj.payload)) {
        hostHint = 'codex';
        const p = obj.payload;
        if (typeof p.parent_thread_id === 'string' && p.parent_thread_id.trim()) {
          isSubagentMeta = true;
          parentThreadId = p.parent_thread_id.trim();
        }
        if (isPlainObject(p.source?.subagent) || isPlainObject(p.thread_source?.subagent)) {
          isSubagentMeta = true;
          const ts = p.source?.subagent?.thread_spawn;
          if (!parentThreadId && typeof ts?.parent_thread_id === 'string') {
            parentThreadId = ts.parent_thread_id.trim();
          }
        } else if (typeof p.thread_source === 'string' && p.thread_source.toLowerCase().includes('subagent')) {
          isSubagentMeta = true;
        }
        if (typeof p.agent_role === 'string' && p.agent_role.trim() && p.agent_role !== 'default') {
          codexRoleHint = p.agent_role.trim();
        } else if (typeof p.agent_nickname === 'string' && p.agent_nickname.trim()) {
          codexRoleHint = p.agent_nickname.trim();
        }
        continue;
      }
      if (obj?.type === 'response_item' && isPlainObject(obj.payload) && obj.payload.role === 'user') {
        hostHint = hostHint || 'codex';
        const txt = extractMessageContentText(obj.payload.content);
        if (txt && !isHostBoilerplateUserBlock(txt)) {
          prompts.push(txt);
          if (prompts.length >= 4) break;
        }
        continue;
      }
      if (obj?.type === 'USER_INPUT' && typeof obj.content === 'string') {
        hostHint = hostHint || 'antigravity';
        if (!isHostBoilerplateUserBlock(obj.content)) {
          prompts.push(obj.content);
          break;
        }
        continue;
      }
      if (obj?.isSidechain === true || (typeof obj?.parentUuid === 'string' && obj?.agentId)) {
        hostHint = hostHint || 'claude';
        isSubagentMeta = true;
      }
      if (obj?.type === 'user' || obj?.role === 'user' || obj?.message?.role === 'user') {
        hostHint = hostHint || 'claude';
        const txt = extractMessageContentText(obj.message?.content ?? obj.content);
        if (txt && !isHostBoilerplateUserBlock(txt)) {
          prompts.push(txt);
          if (prompts.length >= 3) break;
        }
        continue;
      }
      const upperType = String(obj?.type || '').toUpperCase();
      const lowerRole = String(obj?.role || obj?.payload?.role || '').toLowerCase();
      if (
        typeof obj?.content === 'string' &&
        obj.content.trim() &&
        !['PLANNER_RESPONSE', 'ASSISTANT', 'TOOL_CALL', 'TOOL_RESULT', 'SYSTEM'].includes(upperType) &&
        lowerRole !== 'assistant' &&
        lowerRole !== 'developer' &&
        !isHostBoilerplateUserBlock(obj.content)
      ) {
        prompts.push(obj.content);
        break;
      }
    } catch {
      const partialContent = /"(?:content|text)"\s*:\s*"((?:\\.|[^"\\])*)/.exec(trimmed);
      if (partialContent && partialContent[1]) {
        let decoded = '';
        try {
          decoded = JSON.parse(`"${partialContent[1]}"`);
        } catch {
          decoded = partialContent[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
        }
        if (decoded && !isHostBoilerplateUserBlock(decoded)) {
          prompts.push(decoded);
        }
      }
    }
  }

  return {
    prompts: prompts.length > 0 ? prompts : parsedAnyJson ? [] : [head],
    isSubagentMeta,
    parentThreadId,
    hostHint,
    codexRoleHint,
  };
}

/**
 * Inspects a host transcript JSONL (`transcriptPath` / `transcript_path`) across Antigravity, Codex CLI
 * (`rollout-*.jsonl` including >64KB developer preambles), and Claude Code CLI to accurately distinguish
 * built-in subagents from the foreground `@user-liaison` session.
 */
export function inspectTranscriptSubagentIdentity(transcriptPath, slug = pluginSlug(), preloadedHead = null) {
  const empty = {
    isSubagent: false,
    role: null,
    isCoordinator: false,
    belongsToThisPlugin: false,
    parentThreadId: null,
    hostHint: null,
  };
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) return empty;
  const head = preloadedHead || readTranscriptHead(transcriptPath);
  if (!head) return empty;

  const parsed = extractCandidateUserPrompts(head);
  if (!parsed.isSubagentMeta && isCoordinatorTranscript(head, slug)) {
    return {
      isSubagent: false,
      role: null,
      isCoordinator: true,
      belongsToThisPlugin: true,
      parentThreadId: null,
      hostHint: parsed.hostHint,
    };
  }

  let detectedRole = null;
  for (const pText of parsed.prompts) {
    detectedRole = parseWorkerRoleFromBriefText(pText, head, slug);
    if (detectedRole) break;
  }
  if (!detectedRole && parsed.isSubagentMeta && parsed.codexRoleHint) {
    const cleanHint = parsed.codexRoleHint.trim().replace(/^@+/, '').toLowerCase();
    if (/^(?:res-[a-z0-9_-]+|fw-[a-z0-9_-]+|role-foundry|ext-[a-z0-9_-]+)$/.test(cleanHint)) {
      detectedRole = cleanHint;
    }
  }

  const belongsToThisPlugin =
    Boolean(detectedRole) ||
    parsed.prompts.some((p) => transcriptMatchesThisPlugin(p, slug)) ||
    (!parsed.hostHint || parsed.hostHint !== 'codex' ? transcriptMatchesThisPlugin(head, slug) : /\[swarm:[a-z0-9_-]+\]/i.test(head));

  return {
    isSubagent: Boolean(parsed.isSubagentMeta || detectedRole),
    role: detectedRole,
    isCoordinator: false,
    belongsToThisPlugin,
    parentThreadId: parsed.parentThreadId,
    hostHint: parsed.hostHint,
  };
}

/**
 * Extracts worker roster name strictly from the worker's initial message in `transcriptPath`
 * (Antigravity `transcript.jsonl`, Codex `rollout-*.jsonl`, or Claude subagent JSONL),
 * while guaranteeing the top-level Swarm Coordinator is NEVER misclassified as a worker.
 */
export function detectSwarmWorkerRole(conversationId, transcriptPath, preloadedHead = null) {
  if (!conversationId || !transcriptPath || !fs.existsSync(transcriptPath)) return null;
  const head =
    typeof preloadedHead === 'string' && preloadedHead.length >= 65536
      ? preloadedHead
      : readTranscriptHead(transcriptPath);
  if (!head) return null;

  const slug = pluginSlug();
  const cacheFile = path.join(locksDir(), '.role-cache.json');
  const cache = Object.create(null);
  if (fs.existsSync(cacheFile)) {
    try {
      const parsedCache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (isPlainObject(parsedCache)) {
        for (const [k, v] of Object.entries(parsedCache)) {
          if (!FORBIDDEN_OBJECT_KEYS.has(k) && (v === null || typeof v === 'string')) {
            cache[k] = v;
          }
        }
      }
    } catch {
      for (const k of Object.keys(cache)) delete cache[k];
    }
  }

  const persistCache = () => {
    try {
      fs.writeFileSync(cacheFile, JSON.stringify(cache));
    } catch (err) {
      if (process.env.SWARM_DEBUG_HOOKS === '1') {
        process.stderr.write(`[swarm-cache] ${err instanceof Error ? err.message : String(err)}\n`);
      }
    }
  };

  const cacheKey = `id:${conversationId}`;
  const info = inspectTranscriptSubagentIdentity(transcriptPath, slug, head);

  // Coordinator safeguard always wins
  if (info.isCoordinator) {
    if (cache[cacheKey] !== null) {
      cache[cacheKey] = null;
      persistCache();
    }
    return null;
  }

  if (Object.hasOwn(cache, cacheKey) && (cache[cacheKey] !== null || !info.role)) return cache[cacheKey];
  if (!FORBIDDEN_OBJECT_KEYS.has(conversationId) && Object.hasOwn(cache, conversationId) && (cache[conversationId] !== null || !info.role)) {
    return cache[conversationId];
  }

  const detected = info.role;
  if (detected !== null || head.length >= 65536) {
    cache[cacheKey] = detected;
    try {
      const keys = Object.keys(cache);
      if (keys.length > 200) delete cache[keys[0]];
      fs.writeFileSync(cacheFile, JSON.stringify(cache));
    } catch {
      /* non-fatal cache write */
    }
  }
  return detected;
}

export function baseShardRole(role) {
  if (!role) return '';
  return role.replace(/-\d+$/, '');
}

function applyRule(rule, workerLabel, normFile, rawPath, baseDir, slug, options = {}) {
  const { trustRuleCwd = false, enforceInsideBase = true } = options;
  const ruleBase = trustRuleCwd && typeof rule.cwd === 'string' && rule.cwd.trim() ? rule.cwd : baseDir;
  const normBase = normalizePosix(ruleBase, ruleBase).replace(/\/+$/, '');

  if (enforceInsideBase && normFile !== normBase && !normFile.startsWith(normBase + '/')) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Blocked: "${rawPath}" resolves outside workspace root "${baseDir}".`,
    };
  }

  const denies = Array.isArray(rule.deny) ? rule.deny : [];
  for (const d of denies) {
    if (globToRegExp(d, ruleBase).test(normFile)) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Blocked: "@${workerLabel}" is forbidden from editing "${rawPath}" (matches deny "${d}"). Coordinate on the swarm board with the owning worker or @coordinator.`,
      };
    }
  }
  const allows = Array.isArray(rule.allow) ? rule.allow : [];
  if (allows.length > 0) {
    const matched = allows.some((a) => globToRegExp(a, ruleBase).test(normFile));
    if (!matched) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Blocked: "${rawPath}" is outside "@${workerLabel}"'s allowed paths [${allows.join(', ')}]. Coordinate via @coordinator on the swarm board.`,
      };
    }
  }
  return { allowed: true };
}

function matchesProtectedEntry(rawEntry, normFile, baseDir) {
  if (typeof rawEntry !== 'string') return false;
  const trimmed = rawEntry.trim();
  if (!trimmed) return false;
  const strippedGlob = trimmed.replace(/\/+\*\*$/g, '').replace(/\/+$/g, '');
  if (/[*?]/.test(strippedGlob)) {
    return globToRegExp(trimmed, baseDir).test(normFile);
  }
  const normTarget = normalizePosix(strippedGlob, baseDir).replace(/\/+$/g, '');
  if (!normTarget) return false;
  return normFile === normTarget || normFile.startsWith(normTarget + '/');
}

const PROTECTED_HOST_CONFIG_DIRS = new Set([
  '.claude',
  '.claude-plugin',
  '.codex',
  '.codex-plugin',
  '.gemini',
  '.cursor',
  '.agents',
  '.agent',
  '.vscode',
  '.windsurf',
  '.opencode',
  '.roo',
  '.github',
]);

const PROTECTED_HOST_ROOT_FILES = new Set(['.mcp.json', 'opencode.json', '.roomodes']);

function enforceHardControlFileLocks(
  normFile,
  filePath,
  ctrlDirBase,
  slug,
  allowInsideWorktreeRoot = null,
  { enforceHostConfigs = false } = {}
) {
  const wsRoot = normalizePosix(ctrlDirBase, ctrlDirBase).replace(/\/+$/g, '');
  if (enforceHostConfigs && (normFile === wsRoot || normFile.startsWith(wsRoot + '/'))) {
    const relWs = normFile === wsRoot ? '' : normFile.slice(wsRoot.length + 1);
    const firstSeg = relWs.split('/')[0].toLowerCase();
    if (PROTECTED_HOST_CONFIG_DIRS.has(firstSeg) || (!relWs.includes('/') && PROTECTED_HOST_ROOT_FILES.has(firstSeg))) {
      return {
        allowed: false,
        code: 'HOST_CONFIG_WRITE_FORBIDDEN',
        reason: `[${slug}-lock] Zero-Trust Host Config Guard: Swarm workers cannot create, modify, or delete host/hook/MCP/CI configuration "${filePath}".`,
      };
    }
  }

  const ctrlRoot = normalizePosix(path.join(ctrlDirBase, `.${slug}`), ctrlDirBase).replace(/\/+$/g, '');
  if (normFile !== ctrlRoot && !normFile.startsWith(ctrlRoot + '/')) return null;
  const sub = normFile === ctrlRoot ? '' : normFile.slice(ctrlRoot.length + 1).toLowerCase();

  if (sub === 'board' || sub.startsWith('board/')) {
    return {
      allowed: false,
      code: 'BOARD_DIRECT_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] Zero-Trust Swarm Board Guard: Direct write_file/edit_file access to "${filePath}" is forbidden; use swarm-mcp-server.mjs tools (post_message / swarm).`,
    };
  }
  if (sub === 'worktree-link.json') {
    return {
      allowed: false,
      code: 'WORKTREE_LINK_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] Zero-Trust Worktree Link Guard: Direct write_file/edit_file access to "${filePath}" is forbidden.`,
    };
  }
  if (sub === 'worktrees' || sub.startsWith('worktrees/')) {
    if (allowInsideWorktreeRoot) {
      const normWt = normalizePosix(allowInsideWorktreeRoot, allowInsideWorktreeRoot).replace(/\/+$/g, '');
      if (normFile === normWt || normFile.startsWith(normWt + '/')) {
        return null;
      }
    }
    return {
      allowed: false,
      code: 'WORKTREE_DIRECT_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] Zero-Trust Worktree Isolation Guard: Direct write_file/edit_file access into "${filePath}" is forbidden.`,
    };
  }
  if (sub === 'memory/decisions.jsonl') {
    return {
      allowed: false,
      code: 'DECISIONS_LEDGER_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] DECISIONS_LEDGER_WRITE_FORBIDDEN (Zero-Trust Decision Ledger Guard): Direct write_file/edit_file access to "${filePath}" is forbidden; use "research-ledger-cli.mjs decision <request|approve|policy>".`,
    };
  }
  if (sub === 'memory/retro-history.jsonl') {
    return {
      allowed: false,
      code: 'RETRO_HISTORY_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] RETRO_HISTORY_WRITE_FORBIDDEN (Zero-Trust Retro Governance Guard): Direct write_file/edit_file access to "${filePath}" is forbidden; use "research-ledger-cli.mjs retro <apply|policy>".`,
    };
  }
  if (/^memory\/topics\/[^/]+\/challenges\.jsonl$/i.test(sub)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Challenge Audit Guard: Direct write_file/edit_file access to "${filePath}" is forbidden; use "research-ledger-cli.mjs evolution challenge | audit-challenge".`,
    };
  }
  if (/^memory\/topics\/[^/]+\/overview-policy\.json$/i.test(sub)) {
    return {
      allowed: false,
      code: 'OVERVIEW_POLICY_DIRECT_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] OVERVIEW_POLICY_DIRECT_WRITE_FORBIDDEN (Zero-Trust Image Policy Guard): Direct write_file/edit_file access to "${filePath}" is forbidden; use "research-ledger-cli.mjs image-config set-policy".`,
    };
  }
  if (/^memory\/topics\/[^/]+\/theory-policy\.json$/i.test(sub)) {
    return {
      allowed: false,
      code: 'THEORY_POLICY_DIRECT_WRITE_FORBIDDEN',
      reason: `[${slug}-lock] THEORY_POLICY_DIRECT_WRITE_FORBIDDEN (Zero-Trust Theory Policy Guard): Direct write_file/edit_file access to "${filePath}" is forbidden; use "research-ledger-cli.mjs theory-check --authorize".`,
    };
  }
  return null;
}

function readControlJsonObjSafe(filePath) {
  try {
    const st = fs.lstatSync(filePath);
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function inspectTopicFinalizationEligibility(
  cwd = process.cwd(),
  { topic = '', slug = pluginSlug(), project = null } = {}
) {
  let canonicalRoot;
  try {
    canonicalRoot = resolveCanonicalProjectRoot(cwd, slug);
  } catch (err) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'CORRUPT_WORKTREE_LINK',
      topicId: String(topic || 'T1').trim() || 'T1',
      topicStatus: 'CORRUPT',
      reason: err instanceof Error ? err.message : `[${slug}-lock] Corrupt worktree-link.json.`,
    };
  }
  const projState = isPlainObject(project)
    ? { exists: true, corrupt: false, project }
    : readProjectConfig(canonicalRoot, slug, canonicalRoot);
  if (!projState.exists) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION',
      topicId: String(topic || 'T1').trim() || 'T1',
      topicStatus: 'UNINITIALIZED',
      reason: 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION: Research workspace project.json is not initialized yet.',
    };
  }
  if (projState.corrupt) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'CORRUPT_PROJECT_MANIFEST',
      topicId: String(topic || 'T1').trim() || 'T1',
      topicStatus: 'CORRUPT',
      reason: projState.reason,
    };
  }
  const projObj = projState.project;
  const ctrlMemDir = path.join(canonicalRoot, `.${slug}`, 'memory');
  const portfolio = readControlJsonObjSafe(path.join(ctrlMemDir, 'portfolio.json'));
  const topicId =
    String(topic || '').trim() ||
    String(projObj.activeTopic || portfolio?.activeTopic || 'T1').trim() ||
    'T1';

  if (projObj.kickoffRequired === true && projObj.kickoffApproved !== true) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION',
      topicId,
      topicStatus: 'KICKOFF_PENDING',
      reason: `HERO_OVERVIEW_RESERVED_FOR_FINALIZATION: Phase 0 kickoff has not been approved yet; @res-illustrator and work/overview/** remain in 0-Token hibernation until Phase 3 finalization.`,
    };
  }
  if (isPlainObject(projObj.pendingUserDecision)) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'USER_DECISION_REQUIRED',
      topicId,
      topicStatus: 'DECISION_PENDING',
      reason: `USER_DECISION_REQUIRED: Pending decision "${projObj.pendingUserDecision.decisionId}" blocks Phase 3 finalization.`,
    };
  }
  if (isPlainObject(projObj.pendingRetroApproval)) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'RETRO_APPROVAL_REQUIRED',
      topicId,
      topicStatus: 'RETRO_PENDING',
      reason: `RETRO_APPROVAL_REQUIRED: Pending retro "${projObj.pendingRetroApproval.retroId}" blocks Phase 3 finalization.`,
    };
  }

  const coords = inspectCanonicalProjectCoordinates(canonicalRoot, { slug, project: projObj });
  if (coords.hasProject && !coords.registeredTopicSet.has(topicId)) {
    return {
      eligible: false,
      isPivotedOrQueued: true,
      code: 'UNREGISTERED_TOPIC_PATH_FORBIDDEN',
      topicId,
      topicStatus: 'UNREGISTERED',
      reason: `UNREGISTERED_TOPIC_PATH_FORBIDDEN: Topic "${topicId}" is not registered in this workspace (registered: [${coords.registeredTopics.join(', ')}]).`,
    };
  }

  const bb = readControlJsonObjSafe(path.join(ctrlMemDir, 'topics', topicId, 'blackboard.json'));
  const portTopic = Array.isArray(portfolio?.topics)
    ? portfolio.topics.find((t) => isPlainObject(t) && t.topicId === topicId) || null
    : null;
  const ovPolicy = readControlJsonObjSafe(path.join(ctrlMemDir, 'topics', topicId, 'overview-policy.json'));

  const rawStatus = String(bb?.status || portTopic?.status || 'ACTIVE').trim().toUpperCase();
  const rawVerdict = String(bb?.verdict || portTopic?.verdict || '').trim().toUpperCase();
  const isPivotedOrQueued =
    /^(?:PIVOTED|ABANDONED|DEAD_END|REJECTED|QUEUED|CANCELLED|SUPERSEDED)/i.test(rawStatus) ||
    /^(?:PIVOTED|ABANDONED|DEAD_END|REJECTED|SUPERSEDED)/i.test(rawVerdict);
  if (isPivotedOrQueued) {
    return {
      eligible: false,
      isPivotedOrQueued: true,
      code: 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION',
      topicId,
      topicStatus: rawStatus || rawVerdict,
      reason: `HERO_OVERVIEW_RESERVED_FOR_FINALIZATION: Topic "${topicId}" has status "${rawStatus || rawVerdict}" — pivoted/abandoned/queued topics keep @res-illustrator in 0-Token hibernation; Hero Method Overview is reserved strictly for a finalizing winning topic.`,
    };
  }

  const finalStatusRe =
    /^(?:SUCCEEDED|CONCLUDED|FINALIZING|FINALIZED|COMPLETED|SOLVED|PROVEN|NEGATIVE_RESULT_VERIFIED|COUNTEREXAMPLE_FOUND|BOUNDARY_ESTABLISHED|READY_FOR_SYNTHESIS|SYNTHESIZING)$/i;
  const completedRounds = Number(bb?.completedRounds ?? portTopic?.completedRounds ?? 0);
  const plannedRounds = Math.max(1, Number(bb?.roundsPerTopic ?? projObj.roundsPerTopic ?? 10));
  const hasChampion = isPlainObject(bb?.champion);
  const hasExplicitPolicyAfterRound =
    isPlainObject(ovPolicy) &&
    typeof ovPolicy.policy === 'string' &&
    ['relay', 'tier3-approved', 'local-import'].includes(ovPolicy.policy) &&
    (completedRounds >= 1 || hasChampion || projObj.mode === 'fast-track');

  const isEligible =
    finalStatusRe.test(rawStatus) ||
    finalStatusRe.test(rawVerdict) ||
    finalStatusRe.test(String(projObj.phase || '').trim()) ||
    bb?.reproPassed === true ||
    bb?.finalizationAuthorized === true ||
    projObj.finalizationAuthorized === true ||
    (completedRounds >= plannedRounds && (hasChampion || completedRounds >= 1)) ||
    (bb?.earlyStopAuthorized === true && hasChampion) ||
    hasExplicitPolicyAfterRound;

  if (!isEligible) {
    return {
      eligible: false,
      isPivotedOrQueued: false,
      code: 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION',
      topicId,
      topicStatus: rawStatus,
      reason: `HERO_OVERVIEW_RESERVED_FOR_FINALIZATION: Topic "${topicId}" is currently in active exploration (${rawStatus}, completedRounds=${completedRounds}/${plannedRounds}). @res-illustrator and work/overview/** remain in 0-Token hibernation until Phase 3 finalization.`,
    };
  }

  return {
    eligible: true,
    isPivotedOrQueued: false,
    code: 'OK',
    topicId,
    topicStatus: rawStatus,
    reason: '',
  };
}

export function inspectTopicTheoryEligibility(
  baseDir = process.cwd(),
  { topic = '', slug = pluginSlug(), project = null } = {}
) {
  let canonicalRoot;
  try {
    canonicalRoot = readWorktreeLink(path.resolve(baseDir), slug).mainRoot;
  } catch {
    return {
      eligible: false,
      code: 'CORRUPT_WORKTREE_LINK',
      topicId: String(topic || 'T1').trim() || 'T1',
      trigger: null,
      reason: 'CORRUPT_WORKTREE_LINK: Unable to resolve canonical workspace root.',
    };
  }
  const projState = isPlainObject(project)
    ? { exists: true, corrupt: false, project }
    : readProjectConfig(canonicalRoot, slug);
  if (!projState.exists) {
    return {
      eligible: false,
      code: 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST',
      topicId: String(topic || 'T1').trim() || 'T1',
      trigger: null,
      reason: 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST: Research workspace project.json is not initialized yet.',
    };
  }
  if (projState.corrupt) {
    return {
      eligible: false,
      code: 'CORRUPT_PROJECT_MANIFEST',
      topicId: String(topic || 'T1').trim() || 'T1',
      trigger: null,
      reason: projState.reason,
    };
  }
  const projObj = projState.project;
  const ctrlMemDir = path.join(canonicalRoot, `.${slug}`, 'memory');
  const portfolio = readControlJsonObjSafe(path.join(ctrlMemDir, 'portfolio.json'));
  const topicId =
    String(topic || '').trim() ||
    String(projObj.activeTopic || portfolio?.activeTopic || 'T1').trim() ||
    'T1';

  if (projObj.kickoffRequired === true && projObj.kickoffApproved !== true) {
    return {
      eligible: false,
      code: 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST',
      topicId,
      trigger: null,
      reason: 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST: Phase 0 kickoff has not been approved yet; @res-theorist and work/theory/** remain in 0-Token hibernation.',
    };
  }
  if (isPlainObject(projObj.pendingUserDecision)) {
    return {
      eligible: false,
      code: 'USER_DECISION_REQUIRED',
      topicId,
      trigger: null,
      reason: `USER_DECISION_REQUIRED: Pending decision "${projObj.pendingUserDecision.decisionId}" blocks @res-theorist execution.`,
    };
  }
  if (isPlainObject(projObj.pendingRetroApproval)) {
    return {
      eligible: false,
      code: 'RETRO_APPROVAL_REQUIRED',
      topicId,
      trigger: null,
      reason: `RETRO_APPROVAL_REQUIRED: Pending retro "${projObj.pendingRetroApproval.retroId}" blocks @res-theorist execution.`,
    };
  }

  const coords = inspectCanonicalProjectCoordinates(canonicalRoot, { slug, project: projObj });
  if (coords.hasProject && !coords.registeredTopicSet.has(topicId)) {
    return {
      eligible: false,
      code: 'UNREGISTERED_TOPIC_PATH_FORBIDDEN',
      topicId,
      trigger: null,
      reason: `UNREGISTERED_TOPIC_PATH_FORBIDDEN: Topic "${topicId}" is not registered in this workspace (registered: [${coords.registeredTopics.join(', ')}]).`,
    };
  }

  const bb = readControlJsonObjSafe(path.join(ctrlMemDir, 'topics', topicId, 'blackboard.json'));
  const portTopic = Array.isArray(portfolio?.topics)
    ? portfolio.topics.find((t) => isPlainObject(t) && t.topicId === topicId) || null
    : null;
  const thPolicy = readControlJsonObjSafe(path.join(ctrlMemDir, 'topics', topicId, 'theory-policy.json'));
  const rawStatus = String(bb?.status || portTopic?.status || 'ACTIVE').trim().toUpperCase();
  const rawVerdict = String(bb?.verdict || portTopic?.verdict || '').trim().toUpperCase();
  const thinkingMode = String(bb?.thinkingMode || portTopic?.thinkingMode || projObj.thinkingMode || 'standard').trim().toLowerCase();
  const contributionType = String(bb?.contributionType || portTopic?.contributionType || projObj.contributionType || '').trim().toLowerCase();

  const isPivotedOrQueued =
    /^(?:PIVOTED|ABANDONED|DEAD_END|REJECTED|QUEUED|CANCELLED|SUPERSEDED|ELIMINATED|DROPPED|SKIPPED)/i.test(rawStatus) ||
    /^(?:PIVOTED|ABANDONED|DEAD_END|REJECTED|SUPERSEDED|ELIMINATED)/i.test(rawVerdict);

  if (
    isPlainObject(thPolicy) &&
    thPolicy.authorized === true &&
    ['finalization', 'paper-draft', 'user-requested'].includes(String(thPolicy.trigger || ''))
  ) {
    if (isPivotedOrQueued && thPolicy.trigger !== 'user-requested') {
      return {
        eligible: false,
        code: 'THEORY_FORBIDDEN_ON_ELIMINATED_TOPIC',
        topicId,
        trigger: null,
        reason: `THEORY_FORBIDDEN_ON_ELIMINATED_TOPIC: Topic "${topicId}" is inactive/pivoted (${rawStatus}); @res-theorist runs only on the winning finalization topic unless explicitly user-requested.`,
      };
    }
    return { eligible: true, code: 'OK', topicId, trigger: String(thPolicy.trigger), reason: '' };
  }

  if (isPivotedOrQueued) {
    return {
      eligible: false,
      code: 'THEORY_FORBIDDEN_ON_ELIMINATED_TOPIC',
      topicId,
      trigger: null,
      reason: `THEORY_FORBIDDEN_ON_ELIMINATED_TOPIC: Topic "${topicId}" has status "${rawStatus || rawVerdict}" — pivoted/eliminated topics keep @res-theorist in 0-Token hibernation.`,
    };
  }

  const paperDraftRequested =
    projObj.withPaperDraft === true ||
    projObj.paperDraftRequested === true ||
    bb?.withPaperDraft === true ||
    bb?.paperDraftRequested === true;
  if (paperDraftRequested) {
    return { eligible: true, code: 'OK', topicId, trigger: 'paper-draft', reason: '' };
  }

  if (contributionType === 'theory') {
    return { eligible: true, code: 'OK', topicId, trigger: 'user-requested', reason: '' };
  }

  const finalStatusRe =
    /^(?:SUCCEEDED|CONCLUDED|FINALIZING|FINALIZED|COMPLETED|SOLVED|PROVEN|NEGATIVE_RESULT_VERIFIED|COUNTEREXAMPLE_FOUND|BOUNDARY_ESTABLISHED|READY_FOR_SYNTHESIS|SYNTHESIZING)$/i;
  const isFinalizing =
    finalStatusRe.test(rawStatus) ||
    finalStatusRe.test(rawVerdict) ||
    finalStatusRe.test(String(projObj.phase || '').trim()) ||
    bb?.reproPassed === true ||
    bb?.finalizationAuthorized === true ||
    projObj.finalizationAuthorized === true;

  if (isFinalizing && thinkingMode !== 'lite') {
    return { eligible: true, code: 'OK', topicId, trigger: 'finalization', reason: '' };
  }

  return {
    eligible: false,
    code: 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST',
    topicId,
    trigger: null,
    reason: `THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST: Topic "${topicId}" is in "${rawStatus}" (thinkingMode=${thinkingMode}). @res-theorist and work/theory/** remain in 0-Token hibernation outside explicit Phase 3 finalization (COMPLETED), paper-draft writing (--with-paper-draft), or explicit user request (unlock via: research-ledger-cli.mjs theory-check --authorize --topic ${topicId} --trigger <finalization|paper-draft|user-requested>).`,
  };
}

function validateCanonicalOrOverviewPath(opts = {}) {
  return validateCanonicalWorkspacePath(opts);
}

function enforceRawAntiDeadlockPolicy(normFile, filePath, slug, proposedContent) {
  if (isExecutableScriptPath(normFile)) {
    return {
      allowed: false,
      code: 'RAW_DIR_FORBIDS_EXECUTABLE_SCRIPTS',
      reason: `[${slug}-lock] RAW_DIR_FORBIDS_EXECUTABLE_SCRIPTS: Executable script "${filePath}" cannot be placed inside immutable raw output directory "work/experiments/**/raw/**" (raw/ locks files read-only on first save). Place runner/experiment code in "work/topics/<T>/methods/**", "work/baselines/**", or "work/framework/**" instead.`,
    };
  }
  if (
    typeof proposedContent === 'string' &&
    /\.json$/i.test(normFile) &&
    isStagingPlaceholderJsonText(proposedContent)
  ) {
    return {
      allowed: false,
      code: 'RAW_DIR_FORBIDS_STAGING_PLACEHOLDER',
      reason: `[${slug}-lock] RAW_DIR_FORBIDS_STAGING_PLACEHOLDER: Do not pre-write STARTED/STAGED staging placeholder JSON "${filePath}" into immutable "work/experiments/**/raw/**" (which locks the path read-only before your run finishes). Execute --smoke / run-managed first and write final measured outputs, or write transient runtime state under "artifacts/".`,
    };
  }
  return null;
}

function enforceProjectDynamicGuards({
  project,
  normFile,
  filePath,
  baseDir,
  canonicalBaseDir = baseDir,
  slug,
  toolName,
  appendMode,
  role,
  baseRole,
  proposedContent = undefined,
  skipDiskRawExistCheck = false,
}) {
  // Protect `.eureka-research-swarm/project.json` from tampering by non-lead/non-evolver workers,
  // and prevent ANY write_file/edit_file session (even role === null subagents/coordinators) from
  // self-approving `project.json` without running `research-ledger-cli.mjs kickoff approve`!
  const normProjLocal = normalizePosix(path.join(baseDir, `.${slug}`, 'project.json'), baseDir);
  const normProjMain = normalizePosix(path.join(canonicalBaseDir, `.${slug}`, 'project.json'), canonicalBaseDir);
  const isProjTarget = normFile === normProjLocal || normFile === normProjMain;

  if (isProjTarget && project.kickoffRequired === true && project.kickoffApproved !== true) {
    return {
      allowed: false,
      code: 'KICKOFF_APPROVAL_REQUIRED',
      reason: `[${slug}-lock] KICKOFF_APPROVAL_REQUIRED: Direct modification of "${filePath}" via write_file/edit_file is forbidden while awaiting user kickoff approval; present work/PORTFOLIO.md and run "research-ledger-cli.mjs kickoff approve".`,
    };
  }
  if (isProjTarget && isPlainObject(project.pendingUserDecision)) {
    return {
      allowed: false,
      code: 'USER_DECISION_REQUIRED',
      reason: `[${slug}-lock] USER_DECISION_REQUIRED: Direct modification of "${filePath}" via write_file/edit_file is forbidden while user decision "${project.pendingUserDecision.decisionId}" (${project.pendingUserDecision.kind}) is pending; present work/plan/DECISION_BRIEF.md and run "research-ledger-cli.mjs decision approve".`,
    };
  }
  if (isProjTarget && isPlainObject(project.pendingRetroApproval)) {
    return {
      allowed: false,
      code: 'RETRO_APPROVAL_REQUIRED',
      reason: `[${slug}-lock] RETRO_APPROVAL_REQUIRED: Direct modification of "${filePath}" via write_file/edit_file is forbidden while retro proposal "${project.pendingRetroApproval.retroId}" awaits user confirmation; present work/plan/RETRO_REPORT.md and run "research-ledger-cli.mjs retro apply".`,
    };
  }
  if (role && isProjTarget) {
    if (baseRole !== 'res-lead' && baseRole !== 'res-evolver') {
      return {
        allowed: false,
        reason: `[${slug}-lock] Zero-Trust Project Manifest Guard: Worker "@${role}" cannot modify "${filePath}".`,
      };
    }
  }

  // Unconditionally block direct write_file/edit_file tampering with `board/**`, `worktree-link.json`, `worktrees/**`, and `challenges.jsonl`
  const localCtrlBlock = enforceHardControlFileLocks(normFile, filePath, baseDir, slug, null);
  if (localCtrlBlock) return localCtrlBlock;
  if (canonicalBaseDir !== baseDir) {
    const mainCtrlBlock = enforceHardControlFileLocks(normFile, filePath, canonicalBaseDir, slug, baseDir);
    if (mainCtrlBlock) return mainCtrlBlock;
  }

  // (0) Phase 0 Kickoff Hard Gate (`kickoffRequired === true && kickoffApproved !== true`):
  //     Block heavy code/experiment/framework/baseline/data/round/deliverable/extension/review writes while allowing
  //     Phase 0 scouting & brainstorming writes (`work/PORTFOLIO.md`, `work/literature/**`, `work/plan/**`, `work/topics/*/TOPIC.md`).
  if (project.kickoffRequired === true && project.kickoffApproved !== true) {
    const kickoffBlockedGlobs = [
      'work/topics/*/methods/**',
      'work/topics/*/rounds/**',
      'work/experiments/**',
      'work/baselines/**',
      'work/framework/**',
      'work/deliverables/**',
      'work/data/**',
      'work/drafts/**',
      'work/extensions/**',
      'work/repro-reports/**',
      'work/reviews/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/visual-reviews/**',
    ];
    const hitKickoffBlock = kickoffBlockedGlobs.some(
      (g) => globToRegExp(g, baseDir).test(normFile) || globToRegExp(g.replace(/\/\*\*$/, ''), baseDir).test(normFile)
    );
    if (hitKickoffBlock) {
      return {
        allowed: false,
        code: 'KICKOFF_APPROVAL_REQUIRED',
        reason: `[${slug}-lock] KICKOFF_APPROVAL_REQUIRED: Phase 0 kickoff brief ("work/PORTFOLIO.md") has not been approved yet; writing to "${filePath}" is blocked until user approval via "research-ledger-cli.mjs kickoff approve".`,
      };
    }
  }

  // (0b) Unplanned-Change User Decision Hard Gate (`isPlainObject(project.pendingUserDecision)`):
  //      Block execution/experiment/method/round/baseline/framework/deliverable/data/draft/extension/figure writes while
  //      allowing `work/plan/**` (including DECISION_BRIEF.md), `work/PORTFOLIO.md`, `work/topics/*/TOPIC.md`, and `work/reviews/**`.
  if (isPlainObject(project.pendingUserDecision)) {
    const decisionBlockedGlobs = [
      'work/topics/*/methods/**',
      'work/topics/*/rounds/**',
      'work/experiments/**',
      'work/baselines/**',
      'work/framework/**',
      'work/deliverables/**',
      'work/data/**',
      'work/drafts/**',
      'work/extensions/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
    ];
    const hitDecisionBlock = decisionBlockedGlobs.some(
      (g) => globToRegExp(g, baseDir).test(normFile) || globToRegExp(g.replace(/\/\*\*$/, ''), baseDir).test(normFile)
    );
    if (hitDecisionBlock) {
      return {
        allowed: false,
        code: 'USER_DECISION_REQUIRED',
        reason: `[${slug}-lock] USER_DECISION_REQUIRED: Unplanned change "${project.pendingUserDecision.decisionId}" (${project.pendingUserDecision.kind}) is awaiting user decision ("work/plan/DECISION_BRIEF.md"); writing to "${filePath}" is blocked until user approval via "research-ledger-cli.mjs decision approve".`,
      };
    }
  }

  // (0c) Experience Curation User Approval Hard Gate (`isPlainObject(project.pendingRetroApproval)`):
  //      Block execution writes while allowing `work/plan/**` (including RETRO_REPORT.md), `work/PORTFOLIO.md`, `work/topics/*/TOPIC.md`, and `work/reviews/**`.
  if (isPlainObject(project.pendingRetroApproval)) {
    const retroBlockedGlobs = [
      'work/topics/*/methods/**',
      'work/topics/*/rounds/**',
      'work/experiments/**',
      'work/baselines/**',
      'work/framework/**',
      'work/deliverables/**',
      'work/data/**',
      'work/drafts/**',
      'work/extensions/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
    ];
    const hitRetroBlock = retroBlockedGlobs.some(
      (g) => globToRegExp(g, baseDir).test(normFile) || globToRegExp(g.replace(/\/\*\*$/, ''), baseDir).test(normFile)
    );
    if (hitRetroBlock) {
      return {
        allowed: false,
        code: 'RETRO_APPROVAL_REQUIRED',
        reason: `[${slug}-lock] RETRO_APPROVAL_REQUIRED: Experience retro "${project.pendingRetroApproval.retroId}" is awaiting user approval ("work/plan/RETRO_REPORT.md"); writing to "${filePath}" is blocked until user confirmation via "research-ledger-cli.mjs retro apply".`,
      };
    }
  }

  // (0d) v3.1.0 Phase 3 Finalization-Only Hero Overview Hard Gate (`work/overview/**`):
  //      During Phase 0/1/2 active exploration or PIVOTED_* topics, writing into `work/overview/**` is hardware-blocked.
  if (globToRegExp('work/overview/**', baseDir).test(normFile) || globToRegExp('work/overview', baseDir).test(normFile)) {
    const relOverview = path.relative(baseDir, path.resolve(baseDir, filePath)).replace(/\\/g, '/');
    const overviewTopicSeg = /^work\/overview\/([^/]+)(?:\/|$)/.exec(relOverview)?.[1] || '';
    const elig = inspectTopicFinalizationEligibility(canonicalBaseDir, {
      topic: overviewTopicSeg,
      slug,
      project,
    });
    if (!elig.eligible && elig.code !== 'UNREGISTERED_TOPIC_PATH_FORBIDDEN') {
      return {
        allowed: false,
        code: elig.code || 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION',
        reason: `[${slug}-lock] ${elig.reason}`,
      };
    }
  }

  // (0e) v3.3.0 Strict 3-Trigger Mathematical Theory Hibernation Gate (`work/theory/**`):
  //      Wakes ONLY on explicit finalization (COMPLETED in standard/ultra), paper-draft writing, or explicit user request.
  if (globToRegExp('work/theory/**', baseDir).test(normFile) || globToRegExp('work/theory', baseDir).test(normFile)) {
    const relTheory = path.relative(baseDir, path.resolve(baseDir, filePath)).replace(/\\/g, '/');
    const theoryTopicSeg = /^work\/theory\/([^/]+)(?:\/|$)/.exec(relTheory)?.[1] || '';
    const elig = inspectTopicTheoryEligibility(canonicalBaseDir, {
      topic: theoryTopicSeg,
      slug,
      project,
    });
    if (!elig.eligible && elig.code !== 'UNREGISTERED_TOPIC_PATH_FORBIDDEN') {
      return {
        allowed: false,
        code: elig.code || 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST',
        reason: `[${slug}-lock] ${elig.reason}`,
      };
    }
  }

  // (a) `mountedReadOnlyPaths[]`: strictly read-only for ALL roles & sessions (zero mutation of user's original repo/data)
  const mountedList = Array.isArray(project.mountedReadOnlyPaths) ? project.mountedReadOnlyPaths : [];
  for (const rawMount of mountedList) {
    if (matchesProtectedEntry(rawMount, normFile, baseDir)) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Mounted Read-Only Guard: "${filePath}" is inside protected user path "${rawMount}" (mount mode forbids modifying original user data or source files).`,
      };
    }
  }

  // (b) `baselineLocked === true`: freeze referee (`evaluator/`, `loader/`), entire `work/data/**`, and locked `baselines/<slug>`
  if (project.baselineLocked === true) {
    const refereeGlobs = [
      'work/framework/evaluator/**',
      'work/framework/loader/**',
      'work/data/**',
    ];
    if (refereeGlobs.some((g) => globToRegExp(g, baseDir).test(normFile))) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Baseline & Referee Lock Guard: "${filePath}" is read-only after R0 baseline calibration (evaluator, loader, and work/data/** cannot be modified).`,
      };
    }

    if (Array.isArray(project.lockedBaselines)) {
      for (const bSlug of project.lockedBaselines) {
        if (isValidBaselineSlug(bSlug)) {
          if (matchesProtectedEntry(`work/baselines/${bSlug.trim()}`, normFile, baseDir)) {
            return {
              allowed: false,
              reason: `[${slug}-lock] Baseline Lock Guard: Locked open-source baseline "${bSlug.trim()}" ("${filePath}") is read-only after R0 calibration.`,
            };
          }
        }
      }
    } else if (globToRegExp('work/baselines/**', baseDir).test(normFile)) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Baseline Lock Guard: "work/baselines/**" ("${filePath}") is read-only after R0 calibration.`,
      };
    }
  }

  // (c) `sealedPaths[]`: freeze completed historical round trees (`methods/rXX/**` + `experiments/<T>/rXX/**`) and archived topics
  const sealedList = Array.isArray(project.sealedPaths) ? project.sealedPaths : [];
  for (const rawSeal of sealedList) {
    if (matchesProtectedEntry(rawSeal, normFile, baseDir)) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Round-Seal Immutability Guard: "${filePath}" is inside permanently sealed path "${rawSeal}". Develop in the next unsealed round directory (methods/rXX/) instead of overwriting sealed history.`,
      };
    }
    const cleanSeal = String(rawSeal || '').trim().replace(/\\/g, '/').replace(/\/+$/g, '');
    const roundSealMatch = /^work\/topics\/([^/]+)\/methods\/(r\d{2,})$/i.exec(cleanSeal);
    if (roundSealMatch) {
      const derivedExpRound = `work/experiments/${roundSealMatch[1]}/${roundSealMatch[2]}`;
      if (matchesProtectedEntry(derivedExpRound, normFile, baseDir)) {
        return {
          allowed: false,
          reason: `[${slug}-lock] Round-Seal Immutability Guard: "${filePath}" belongs to sealed round "${roundSealMatch[1]}/${roundSealMatch[2]}" ("${derivedExpRound}"). Write new experimental runs in the next unsealed round directory.`,
        };
      }
    } else {
      const topicSealMatch = /^work\/topics\/([^/]+)$/i.exec(cleanSeal);
      if (topicSealMatch) {
        const derivedExpTopic = `work/experiments/${topicSealMatch[1]}`;
        if (matchesProtectedEntry(derivedExpTopic, normFile, baseDir)) {
          return {
            allowed: false,
            reason: `[${slug}-lock] Round-Seal Immutability Guard: "${filePath}" belongs to permanently archived topic "${topicSealMatch[1]}" ("${derivedExpTopic}").`,
          };
        }
      }
    }
  }

  // (d) Raw experimental outputs append-only guard across all `work/experiments/**/raw/**` (even when invoked without worker role)
  if (globToRegExp('work/experiments/**/raw/**', baseDir).test(normFile)) {
    const antiDeadlock = enforceRawAntiDeadlockPolicy(normFile, filePath, slug, proposedContent);
    if (antiDeadlock) return antiDeadlock;
    const normalizedTool = String(toolName || '').toLowerCase();
    if (normalizedTool === 'edit_file') {
      return {
        allowed: false,
        reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Raw experimental record "${filePath}" is immutable once written ("edit_file" is forbidden under raw/).`,
      };
    }
    if (!skipDiskRawExistCheck) {
      const resolvedTarget = resolveDeepestRealPath(path.resolve(baseDir, filePath));
      if (fs.existsSync(resolvedTarget)) {
        try {
          const st = fs.statSync(resolvedTarget);
          if (st.isFile() && st.size > 0 && !appendMode) {
            return {
              allowed: false,
              reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Raw experimental record "${filePath}" is immutable once written (cannot overwrite existing non-empty raw log without Append: true).`,
            };
          }
        } catch {
          return {
            allowed: false,
            reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Unable to verify raw experimental record "${filePath}" (fail closed).`,
          };
        }
      }
    }
  }

  return null;
}

function enforceHardKernelInvariants({
  role,
  baseRole,
  normFile,
  filePath,
  baseDir,
  slug,
  toolName,
  appendMode,
  proposedContent = undefined,
  skipDiskRawExistCheck = false,
}) {
  // 1. Role-specific allowOnly / deny invariants (Verifier, Reproducer, Lead/Planner, Curator)
  for (const inv of BUILT_IN_INVARIANTS) {
    if (!inv.matchRole(role, baseRole)) continue;
    if (Array.isArray(inv.allowOnlyGlobs) && inv.allowOnlyGlobs.length > 0) {
      const expandedAllows = [];
      for (const g of inv.allowOnlyGlobs) {
        expandedAllows.push(g);
        if (g === '.eureka-research-swarm/**' && slug !== 'eureka-research-swarm') {
          expandedAllows.push(`.${slug}/**`);
        } else if (g.startsWith('.eureka-research-swarm/') && slug !== 'eureka-research-swarm') {
          expandedAllows.push(`.${slug}/${g.slice('.eureka-research-swarm/'.length)}`);
        }
      }
      const allowedByOnly = expandedAllows.some((g) => globToRegExp(g, baseDir).test(normFile));
      if (!allowedByOnly) {
        return {
          allowed: false,
          reason: `[${slug}-lock] ${inv.message(role, filePath)}`,
        };
      }
    }
    if (Array.isArray(inv.denyGlobs) && inv.denyGlobs.length > 0) {
      const hitDeny = inv.denyGlobs.some((g) => globToRegExp(g, baseDir).test(normFile));
      if (hitDeny) {
        return {
          allowed: false,
          reason: `[${slug}-lock] ${inv.message(role, filePath)}`,
        };
      }
    }
  }

  // 2. Reverse Anti-Self-Review, Anti-Forged-Visual-Review, Figures Sandbox & Anti-Forged-Repro Isolation Guards
  if (globToRegExp('work/reviews/**', baseDir).test(normFile) && !isVerifierRole(role, baseRole)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Review Isolation Guard: Only independent reviewer roles may write under "work/reviews/" (blocked "@${role}" targeting "${filePath}").`,
    };
  }
  if (globToRegExp('work/visual-reviews/**', baseDir).test(normFile) && !isArtCriticRole(role, baseRole)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Visual-Review Isolation Guard: Only independent "@res-art-critic" roles may write under "work/visual-reviews/" (blocked "@${role}" targeting "${filePath}").`,
    };
  }
  if (globToRegExp('work/figures/**', baseDir).test(normFile) && !isVisualizerRole(role, baseRole)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Figures Sandbox Guard: Only "@res-visualizer" may write under "work/figures/" (blocked "@${role}" targeting "${filePath}").`,
    };
  }
  if (globToRegExp('work/overview/**', baseDir).test(normFile) && !isIllustratorRole(role, baseRole)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Overview Sandbox Guard: Only "@res-illustrator" may write under "work/overview/" (blocked "@${role}" targeting "${filePath}").`,
    };
  }
  if (globToRegExp('work/theory/**', baseDir).test(normFile) && !isTheoristRole(role, baseRole)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Theory Sandbox Guard: Only "@res-theorist" may write under "work/theory/" (blocked "@${role}" targeting "${filePath}").`,
    };
  }
  if (globToRegExp('work/repro-reports/**', baseDir).test(normFile) && !isReproducerRole(role, baseRole)) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust Repro Isolation Guard: Only clean-room reproducer roles may write under "work/repro-reports/" (blocked "@${role}" targeting "${filePath}").`,
    };
  }

  // 3. Raw Experimental Evidence Immutability Guard (`work/experiments/**/raw/**`)
  if (globToRegExp('work/experiments/**/raw/**', baseDir).test(normFile)) {
    if (baseRole !== 'res-specialist') {
      return {
        allowed: false,
        reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Raw experimental record "${filePath}" is immutable once written and restricted exclusively to "@res-specialist" (blocked "@${role}").`,
      };
    }
    const antiDeadlock = enforceRawAntiDeadlockPolicy(normFile, filePath, slug, proposedContent);
    if (antiDeadlock) return antiDeadlock;
    const normalizedTool = String(toolName || '').toLowerCase();
    if (normalizedTool === 'edit_file') {
      return {
        allowed: false,
        reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Raw experimental record "${filePath}" is immutable once written ("edit_file" is forbidden under raw/; create a new run file or use write_file with Append: true).`,
      };
    }
    const resolvedTarget = resolveDeepestRealPath(path.resolve(baseDir, filePath));
    if (!skipDiskRawExistCheck && fs.existsSync(resolvedTarget)) {
      try {
        const st = fs.statSync(resolvedTarget);
        if (st.isFile() && st.size > 0 && !appendMode) {
          return {
            allowed: false,
            reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Raw experimental record "${filePath}" is immutable once written (cannot overwrite existing non-empty raw log without Append: true).`,
          };
        }
      } catch {
        return {
          allowed: false,
          reason: `[${slug}-lock] Zero-Trust Raw Evidence Guard: Unable to verify raw experimental record "${filePath}" (fail closed).`,
        };
      }
    }
  }

  // 3b. Control-Plane & Memory Hard Kernel Invariants (`.${slug}/**` protected even without ownership.json)
  const ctrlRoot = normalizePosix(path.join(baseDir, `.${slug}`), baseDir).replace(/\/+$/g, '');
  if (normFile === ctrlRoot || normFile.startsWith(ctrlRoot + '/')) {
    const ctrlSub = (normFile === ctrlRoot ? '' : normFile.slice(ctrlRoot.length + 1)).toLowerCase();
    const hardCtrlLock = enforceHardControlFileLocks(normFile, filePath, baseDir, slug, null);
    if (hardCtrlLock) return hardCtrlLock;
    const isLeadOrPlanner =
      baseRole === 'res-lead' ||
      baseRole === 'lead-planner' ||
      baseRole.endsWith('-planner') ||
      role === 'res-lead' ||
      role === 'lead-planner' ||
      isControllerRole(role, baseRole);
    const isFoundry = baseRole === 'role-foundry' || baseRole.endsWith('-foundry') || role === 'role-foundry';
    const isEvolver = baseRole === 'res-evolver' || baseRole.endsWith('-evolver') || role === 'res-evolver';
    const isScheduler = baseRole === 'res-scheduler' || baseRole.endsWith('-scheduler') || role === 'res-scheduler';
    const isCurator = isCuratorRole(role, baseRole);

    if (ctrlSub === 'ownership.json' || ctrlSub === 'custom-skills' || ctrlSub.startsWith('custom-skills/')) {
      if (!isLeadOrPlanner && !isFoundry) {
        return {
          allowed: false,
          reason: `[${slug}-lock] Zero-Trust Control-Plane Guard: Only "@res-lead" or "@role-foundry" may modify "${filePath}" (blocked "@${role}").`,
        };
      }
    } else if (ctrlSub === 'budget.json' || ctrlSub === 'cache-index.json' || ctrlSub === 'resource-state.json') {
      if (!isLeadOrPlanner && !isScheduler && !isEvolver) {
        return {
          allowed: false,
          reason: `[${slug}-lock] Zero-Trust Control-Plane Guard: Only "@res-lead", "@res-scheduler", or "@res-evolver" may modify "${filePath}" (blocked "@${role}").`,
        };
      }
    } else if (isCurator && /^memory\/retro-[a-z0-9_-]+\.json$/i.test(ctrlSub)) {
      /* allowed for @res-curator (retro-harvest.json, retro-proposal.json, etc.) */
    } else if (!isLeadOrPlanner && !isEvolver) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Zero-Trust Memory & Ledger Guard: Only "@res-lead" or "@res-evolver" may modify control-plane memory "${filePath}" (blocked "@${role}").`,
      };
    }
  }

  // 3c. Canonical Branch Subdirectory (`b1..bk` only) & Anti-Binary Guard under `methods/rXX/` and `raw/`
  const normWsBase = normalizePosix(baseDir, baseDir).replace(/\/+$/g, '');
  if (normFile.startsWith(normWsBase + '/')) {
    const relWs = normFile.slice(normWsBase.length + 1);
    const methodSubMatch = /^work\/topics\/[^/]+\/methods\/r\d{2,}\/([^/]+)\/(.+)$/i.exec(relWs);
    if (methodSubMatch && !/^b[1-9]\d*$/i.test(methodSubMatch[1])) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Cleanroom Branch Guard: Non-canonical subdirectory "${methodSubMatch[1]}" under methods/rXX/ is forbidden ("${filePath}"); use flat files or canonical b1..bk branch folders.`,
      };
    }
    const rawSubMatch = /^work\/experiments\/[^/]+\/r\d{2,}\/raw\/([^/]+)\/(.+)$/i.exec(relWs);
    if (rawSubMatch && !/^b[1-9]\d*$/i.test(rawSubMatch[1])) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Cleanroom Branch Guard: Non-canonical subdirectory "${rawSubMatch[1]}" under experiments/raw/ is forbidden ("${filePath}"); use canonical b1..bk branch folders.`,
      };
    }
    if (
      (/^work\/topics\/[^/]+\/methods\//i.test(relWs) || /^work\/experiments\/[^/]+\/r\d{2,}\/raw\//i.test(relWs)) &&
      /\.(?:pt|pth|safetensors|ckpt|bin|onnx|gguf|npy|npz|parquet|h5|hdf5)$/i.test(relWs)
    ) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Cleanroom Binary Guard: Heavy weights/arrays ("${filePath}") are forbidden under methods/ and raw/; store heavy outputs in experiments/<T>/rXX/artifacts/ only.`,
      };
    }
  }

  // 4. Dynamic Extension Role (`ext-*`) Mandatory Protected-Path Blacklist
  if (role.startsWith('ext-') || baseRole.startsWith('ext-')) {
    const extForbidden = [
      `.${slug}/**`,
      'work/topics/**',
      'work/baselines/**',
      'work/framework/**',
      'work/reviews/**',
      'work/visual-reviews/**',
      'work/figures/**',
      'work/overview/**',
      'work/theory/**',
      'work/repro-reports/**',
      'work/experiments/**/raw/**',
      'work/deliverables/**',
    ];
    if (extForbidden.some((g) => globToRegExp(g, baseDir).test(normFile))) {
      return {
        allowed: false,
        reason: `[${slug}-lock] Zero-Trust Extension Guard: Dynamic role "@${role}" is unregistered in ownership.json or outside its sandbox ("${filePath}" is a protected kernel path).`,
      };
    }
  }

  return null;
}

export const EXPLICIT_ROLE_SUFFIX_MAP = new Map([
  ['controller', 'res-controller'],
  ['lead', 'res-lead'],
  ['librarian', 'res-librarian'],
  ['methodologist', 'res-methodologist'],
  ['specialist', 'res-specialist'],
  ['synthesizer', 'res-synthesizer'],
  ['reviewer', 'res-reviewer'],
  ['evolver', 'res-evolver'],
  ['scheduler', 'res-scheduler'],
  ['arch', 'fw-architect'],
  ['architect', 'fw-architect'],
  ['dev', 'fw-developer'],
  ['developer', 'fw-developer'],
  ['integrator', 'fw-integrator'],
  ['reproducer', 'fw-reproducer'],
  ['foundry', 'role-foundry'],
  ['curator', 'res-curator'],
  ['visualizer', 'res-visualizer'],
  ['art-critic', 'res-art-critic'],
  ['illustrator', 'res-illustrator'],
  ['res-illustrator', 'res-illustrator'],
  ['theorist', 'res-theorist'],
  ['res-theorist', 'res-theorist'],
  ['planner', 'lead-planner'],
  ['producer', 'producer'],
  ['verifier', 'auditor'],
  ['auditor', 'auditor'],
]);

export const BUILTIN_ROSTER_BASE_SET = new Set([
  'res-controller',
  'res-lead',
  'res-librarian',
  'res-methodologist',
  'res-specialist',
  'res-synthesizer',
  'res-reviewer',
  'res-evolver',
  'res-scheduler',
  'res-curator',
  'res-visualizer',
  'res-art-critic',
  'res-illustrator',
  'res-theorist',
  'fw-architect',
  'fw-developer',
  'fw-integrator',
  'fw-reproducer',
  'role-foundry',
]);

export function parsePortableRoleIdentity(rawValue, slug = pluginSlug(), requirePluginPrefixForAliases = false) {
  if (typeof rawValue !== 'string' || !rawValue.trim()) {
    return { role: null, isCoordinator: false, matched: false };
  }
  let tok = rawValue.trim().replace(/^@+/, '').toLowerCase();
  const normSlug = slug.toLowerCase();
  let hadPluginPrefix = false;

  if (tok.includes(':')) {
    const [ns, rest] = tok.split(':', 2);
    if (ns !== normSlug && ns !== 'ers' && !ns.startsWith(`${normSlug}-`)) {
      return { role: null, isCoordinator: false, matched: false };
    }
    hadPluginPrefix = true;
    tok = rest;
  }

  if (
    tok === 'coordinator' ||
    tok === 'orchestrator' ||
    tok === 'user-liaison' ||
    tok === normSlug ||
    tok === `${normSlug}-swarm` ||
    tok === `${normSlug}-coordinator` ||
    tok === `${normSlug}-user-liaison` ||
    tok === 'ers-coordinator' ||
    tok === 'ers-user-liaison'
  ) {
    // Never grant coordinator/liaison immunity from untrusted stdin `agent_type` (`requirePluginPrefixForAliases === true`)
    if (!requirePluginPrefixForAliases) {
      return { role: null, isCoordinator: true, matched: true };
    }
    return { role: null, isCoordinator: false, matched: false };
  }

  if (tok.startsWith(`${normSlug}-`)) {
    hadPluginPrefix = true;
    tok = tok.slice(normSlug.length + 1);
  } else if (tok.startsWith('ers-')) {
    hadPluginPrefix = true;
    tok = tok.slice(4);
  }

  const shardMatch = /^(.+?)(-\d+)$/.exec(tok);
  const baseTok = shardMatch ? shardMatch[1] : tok;
  const shardSuffix = shardMatch ? shardMatch[2] : '';

  if (/^ext-[a-z0-9][a-z0-9-]{1,19}$/.test(baseTok)) {
    return { role: `${baseTok}${shardSuffix}`, isCoordinator: false, matched: true };
  }
  if (BUILTIN_ROSTER_BASE_SET.has(baseTok)) {
    return { role: `${baseTok}${shardSuffix}`, isCoordinator: false, matched: true };
  }
  if ((!requirePluginPrefixForAliases || hadPluginPrefix) && EXPLICIT_ROLE_SUFFIX_MAP.has(baseTok)) {
    return {
      role: `${EXPLICIT_ROLE_SUFFIX_MAP.get(baseTok)}${shardSuffix}`,
      isCoordinator: false,
      matched: true,
    };
  }
  if (!requirePluginPrefixForAliases && /^[a-z0-9][a-z0-9_-]{1,23}$/.test(tok)) {
    return { role: tok, isCoordinator: false, matched: true };
  }
  return { role: null, isCoordinator: false, matched: false };
}

function discoverTargetWorkspaceRoot(absCandidate, slug) {
  const stopTmp = path.resolve(os.tmpdir());
  const stopHome = path.resolve(homeDir());
  let cur = path.dirname(path.resolve(absCandidate));
  while (true) {
    const ctrlDir = path.join(cur, `.${slug}`);
    try {
      const st = fs.lstatSync(ctrlDir);
      if (st.isSymbolicLink() || st.isDirectory()) {
        return cur;
      }
    } catch {
      /* continue walking up */
    }
    const parent = path.dirname(cur);
    if (parent === cur || parent === stopTmp || parent === stopHome) {
      break;
    }
    cur = parent;
  }
  return null;
}

/**
 * Evaluates whether a `write_file` / `edit_file` target is allowed under THIS plugin's rules.
 * Strictly fast-path allows unrelated conversations so multiple Swarm plugins coexist safely.
 */
let cachedHomeRaw = '';
let cachedBrainNorm = '';
let cachedStateRaw = '';
let cachedStateNorm = '';

function resolveNormalizedBrainDir() {
  const rawHome = homeDir();
  if (rawHome === cachedHomeRaw && cachedBrainNorm) return cachedBrainNorm;
  cachedHomeRaw = rawHome;
  cachedBrainNorm = normalizePosix(path.join(rawHome, '.gemini', 'antigravity', 'brain')).replace(/\/+$/, '');
  return cachedBrainNorm;
}

function resolveNormalizedStateDir() {
  const rawState = stateRoot();
  if (rawState === cachedStateRaw && cachedStateNorm) return cachedStateNorm;
  const norm = normalizePosix(rawState).replace(/\/+$/, '');
  if (fs.existsSync(rawState)) {
    cachedStateRaw = rawState;
    cachedStateNorm = norm;
  }
  return norm;
}

const cachedBaseRealpathMap = new Map();
let cachedOwnershipStatKey = '';
let cachedOwnershipParsed = null;

function resolveFastBaseRealpath(baseDir) {
  const now = Date.now();
  const prev = cachedBaseRealpathMap.get(baseDir);
  if (prev && now - prev.ts < 250) {
    return prev.real;
  }
  try {
    const lst = fs.lstatSync(baseDir, { bigint: true });
    if (!lst.isSymbolicLink()) {
      if (prev && prev.ino === lst.ino && now - prev.ts < 5000) {
        prev.ts = now;
        return prev.real;
      }
      const real = fs.realpathSync.native ? fs.realpathSync.native(baseDir) : fs.realpathSync(baseDir);
      if (cachedBaseRealpathMap.size > 128) cachedBaseRealpathMap.clear();
      cachedBaseRealpathMap.set(baseDir, { ino: lst.ino, real, ts: now });
      return real;
    }
    cachedBaseRealpathMap.delete(baseDir);
    return fs.realpathSync.native ? fs.realpathSync.native(baseDir) : fs.realpathSync(baseDir);
  } catch {
    cachedBaseRealpathMap.delete(baseDir);
    return null;
  }
}

export function checkSwarmOwnership(opts = {}) {
  const prevMemo = activeSyncRealpathMemo;
  activeSyncRealpathMemo = prevMemo || new Map();
  try {
    return checkSwarmOwnershipImpl(opts);
  } finally {
    activeSyncRealpathMemo = prevMemo;
  }
}

function checkSwarmOwnershipImpl({
  conversationId,
  transcriptPath,
  filePath,
  cwd,
  toolName = '',
  appendMode = false,
  explicitRole = undefined,
  agentType = undefined,
  proposedContent = undefined,
  _preTurnProject = undefined,
  _preTurnOwnershipMap = undefined,
  _skipDiskRawExistCheck = false,
  _skipCanonicalPathCheck = false,
}) {
  if (!filePath) return { allowed: true, skipped: true };
  const slug = pluginSlug();
  let baseDir = path.resolve(cwd || process.cwd());
  if (activeSyncRealpathMemo && !activeSyncRealpathMemo.has(baseDir)) {
    const realBase = resolveFastBaseRealpath(baseDir);
    if (realBase) activeSyncRealpathMemo.set(baseDir, realBase);
  }
  const absCandidate = path.resolve(baseDir, filePath);
  let normFile = normalizePosix(filePath, baseDir);

  const brainDir = resolveNormalizedBrainDir();
  const ownStateDir = resolveNormalizedStateDir();
  const isOwnStateTarget = Boolean(ownStateDir) && (normFile === ownStateDir || normFile.startsWith(ownStateDir + '/'));
  const hasAdsStream = hasWindowsAdsStream(filePath, absCandidate);

  // Allow Antigravity brain/artifact writes ONLY when not targeting TCB plugin state and free of ADS streams
  if (!isOwnStateTarget && !hasAdsStream && (normFile === brainDir || normFile.startsWith(brainDir + '/'))) {
    return { allowed: true };
  }

  // Resolve linked child git-worktree metadata (fail-closed if symlinked or corrupt)
  let worktreeInfo;
  try {
    worktreeInfo = readWorktreeLink(baseDir, slug);
  } catch (err) {
    return {
      allowed: false,
      reason: err instanceof Error ? err.message : `[${slug}-lock] Corrupt worktree-link.json (fail closed).`,
    };
  }

  // Anti-CWD-spoof re-anchoring (C7 / QA-BUG-3): if `absCandidate` lies outside `baseDir` (and `baseDir` is not an
  // isolated child worktree, which fails closed below), check if `absCandidate` targets a real Eureka workspace!
  const normInitialBase = normalizePosix(baseDir, baseDir).replace(/\/+$/g, '');
  if (!worktreeInfo.isWorktree && normFile !== normInitialBase && !normFile.startsWith(normInitialBase + '/')) {
    const discoveredWs = discoverTargetWorkspaceRoot(absCandidate, slug);
    if (discoveredWs) {
      baseDir = discoveredWs;
      normFile = normalizePosix(absCandidate, baseDir);
      try {
        worktreeInfo = readWorktreeLink(baseDir, slug);
      } catch (err) {
        return {
          allowed: false,
          reason: err instanceof Error ? err.message : `[${slug}-lock] Corrupt worktree-link.json (fail closed).`,
        };
      }
    }
  }
  const canonicalBaseDir = worktreeInfo.mainRoot;

  // Hard Kernel Lock: NEVER allow direct write_file/edit_file access to `.${slug}/board/**`,
  // `.${slug}/worktree-link.json`, or `.${slug}/worktrees/**` even before project-init!
  const earlyLocalCtrlBlock = enforceHardControlFileLocks(normFile, filePath, baseDir, slug, null);
  if (earlyLocalCtrlBlock) return earlyLocalCtrlBlock;
  if (canonicalBaseDir !== baseDir) {
    const earlyMainCtrlBlock = enforceHardControlFileLocks(normFile, filePath, canonicalBaseDir, slug, baseDir);
    if (earlyMainCtrlBlock) return earlyMainCtrlBlock;
  }

  // If `cwd` is an isolated child `share` worktree, forbid escaping outside `worktreeRoot` (including into `mainRoot`!)
  if (worktreeInfo.isWorktree && worktreeInfo.worktreeRoot) {
    const normWtRoot = normalizePosix(worktreeInfo.worktreeRoot, worktreeInfo.worktreeRoot).replace(/\/+$/g, '');
    if (normFile !== normWtRoot && !normFile.startsWith(normWtRoot + '/')) {
      return {
        allowed: false,
        code: 'OUTSIDE_WORKTREE_ROOT',
        reason: `[${slug}-lock] Zero-Trust Worktree Escape Guard: "${filePath}" resolves outside isolated worktree "${worktreeInfo.worktreeRoot}".`,
      };
    }
  }

  // 1. Session-scoped freeze (`<stateRoot>/freeze-sessions/<conversationId>.txt`)
  if (conversationId) {
    const sessFreeze = path.join(stateRoot(), 'freeze-sessions', `${sanitizeId(conversationId)}.txt`);
    if (fs.existsSync(sessFreeze)) {
      if (hasAdsStream) {
        return {
          allowed: false,
          reason: `[${slug} session-freeze] Blocked NTFS Alternate Data Stream path "${filePath}".`,
        };
      }
      if (isOwnStateTarget) {
        return {
          allowed: false,
          reason: `[${slug} session-freeze] Zero-Trust TCB Guard: Frozen session "${conversationId}" cannot modify plugin state "${filePath}".`,
        };
      }
      const rawFreeze = fs.readFileSync(sessFreeze, 'utf8').trim();
      const frozenDir = rawFreeze ? normalizePosix(rawFreeze, baseDir).replace(/\/+$/, '') : '';
      if (!frozenDir || (normFile !== frozenDir && !normFile.startsWith(frozenDir + '/'))) {
        return {
          allowed: false,
          reason: `[${slug} session-freeze] Blocked: "${filePath}" is outside this session's frozen directory "${frozenDir || '<empty>'}".`,
        };
      }
    }
  }

  // 2. Explicit per-conversation lock (`<stateRoot>/locks/<conversationId>.json`)
  if (conversationId) {
    const lockFile = path.join(stateRoot(), 'locks', `${sanitizeId(conversationId)}.json`);
    if (fs.existsSync(lockFile)) {
      if (hasAdsStream) {
        return {
          allowed: false,
          reason: `[${slug}-lock] Blocked NTFS Alternate Data Stream path "${filePath}".`,
        };
      }
      if (isOwnStateTarget) {
        return {
          allowed: false,
          reason: `[${slug}-lock] Zero-Trust TCB Guard: Locked session "${conversationId}" cannot modify plugin state "${filePath}".`,
        };
      }
      let rule;
      try {
        rule = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      } catch {
        return {
          allowed: false,
          reason: `[${slug}-lock] Corrupt lock file ${lockFile} (fail closed).`,
        };
      }
      if (!isPlainObject(rule)) {
        return {
          allowed: false,
          reason: `[${slug}-lock] Corrupt lock file ${lockFile}: root must be a JSON object (fail closed).`,
        };
      }
      const workerName = typeof rule.worker === 'string' && rule.worker.trim() ? rule.worker.trim() : conversationId;
      return applyRule(rule, workerName, normFile, filePath, baseDir, slug, {
        trustRuleCwd: true,
        enforceInsideBase: false,
      });
    }
  }

  // Resolve Priority 1 (`explicitRole` / `EUREKA_SWARM_ROLE`) and Priority 2 (`worktreeInfo.worker` / `transcriptPath` / `agentType`)
  const rawExplicitRole =
    explicitRole !== undefined && explicitRole !== null
      ? String(explicitRole)
      : process.env.EUREKA_SWARM_ROLE || '';
  const parsedExplicit = parsePortableRoleIdentity(rawExplicitRole, slug, false);
  const parsedAgentType = !parsedExplicit.matched ? parsePortableRoleIdentity(agentType || '', slug, true) : null;
  const inPortableSwarm =
    parsedExplicit.matched ||
    Boolean(parsedAgentType && parsedAgentType.matched) ||
    process.env.EUREKA_SWARM_ACTIVE === '1' ||
    worktreeInfo.isWorktree;

  // 3. Multi-Swarm Coexistence Gate: check if THIS plugin owns this workspace or transcript
  const repoOwnership = worktreeInfo.isWorktree
    ? path.join(worktreeInfo.mainRoot, `.${slug}`, 'ownership.json')
    : path.join(baseDir, `.${slug}`, 'ownership.json');
  const projState =
    _preTurnProject !== undefined
      ? _preTurnProject
        ? { exists: true, corrupt: false, project: _preTurnProject, path: path.join(canonicalBaseDir, `.${slug}`, 'project.json') }
        : { exists: false, corrupt: false, project: null, path: path.join(canonicalBaseDir, `.${slug}`, 'project.json') }
      : readProjectConfig(baseDir, slug, canonicalBaseDir);
  let ownLst = undefined;
  const loadOwnLst = () => {
    if (ownLst !== undefined) return ownLst;
    if (_preTurnOwnershipMap !== undefined) {
      ownLst = null;
      return null;
    }
    try {
      ownLst = fs.lstatSync(repoOwnership, { bigint: true });
    } catch {
      ownLst = null;
    }
    return ownLst;
  };
  const head = transcriptPath ? readTranscriptHead(transcriptPath) : '';
  const transcriptIdentity = transcriptPath
    ? inspectTranscriptSubagentIdentity(transcriptPath, slug, head)
    : { isSubagent: false, role: null };
  const inThisTranscript = !inPortableSwarm
    ? Boolean(transcriptIdentity.role) || transcriptMatchesThisPlugin(head, slug)
    : false;

  if (!projState.exists && !inThisTranscript && !inPortableSwarm && !(_preTurnOwnershipMap !== undefined ? Boolean(_preTurnOwnershipMap) : Boolean(loadOwnLst()))) {
    // v2.3 Dynamic Swarm-Lease Guard still applies to the foreground liaison before project-init
    if (explicitRole === undefined && !transcriptIdentity.isSubagent) {
      const leaseBlock = enforceForegroundSwarmLease(normFile, filePath, canonicalBaseDir, slug);
      if (leaseBlock) return leaseBlock;
    }
    // Fast-path exit: unrelated chat or a different Swarm plugin is running
    return { allowed: true, skipped: true, resolvedRole: null, isSubagent: Boolean(transcriptIdentity.isSubagent) };
  }

  if (hasAdsStream) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Blocked NTFS Alternate Data Stream path "${filePath}" (fail closed).`,
    };
  }

  // Fail-closed if `.eureka-research-swarm/project.json` exists and is corrupt
  if (projState.exists && projState.corrupt) {
    return {
      allowed: false,
      reason: projState.reason,
    };
  }

  // Role resolution hierarchy (C7):
  //   1. Trusted explicit/env `EUREKA_SWARM_ROLE`
  //   2. Bound isolated worktree owner (`worktreeInfo.worker` — cannot be spoofed or omitted by GUI hosts!)
  //   3. Trusted host `transcriptPath` worker detection (Antigravity, Codex `rollout-*.jsonl`, Claude subagent JSONL)
  //   4. Normalized subagent `agent_type` (never grants coordinator privileges)
  const transcriptRole = transcriptPath
    ? detectSwarmWorkerRole(conversationId || transcriptPath, transcriptPath, head)
    : null;
  let role = null;
  if (parsedExplicit.matched) {
    role = parsedExplicit.isCoordinator ? null : parsedExplicit.role;
  } else if (worktreeInfo.isWorktree && worktreeInfo.worker) {
    role = worktreeInfo.worker;
  } else if (transcriptRole) {
    role = transcriptRole;
  } else if (parsedAgentType && parsedAgentType.matched) {
    role = parsedAgentType.role;
  }
  const baseRole = role ? baseShardRole(role) : '';
  const isSubagentCaller = Boolean(role || worktreeInfo.isWorktree || transcriptIdentity.isSubagent);

  // Dynamic Project Locks (`mountedReadOnlyPaths`, `baselineLocked`, `sealedPaths`, `experiments/**/raw/**`)
  // execute BEFORE `ownership.json` and hold unconditionally across roles and sessions
  if (projState.exists && projState.project) {
    const dynViolation = enforceProjectDynamicGuards({
      project: projState.project,
      normFile,
      filePath,
      baseDir,
      canonicalBaseDir,
      slug,
      toolName,
      appendMode,
      role,
      baseRole,
      proposedContent,
      skipDiskRawExistCheck: _skipDiskRawExistCheck,
    });
    if (dynViolation) return { ...dynViolation, resolvedRole: role, isSubagent: isSubagentCaller };

    if (!_skipCanonicalPathCheck && (role || parsedExplicit.isCoordinator)) {
      const canonCheck = validateCanonicalOrOverviewPath({
        filePath: absCandidate,
        projectRoot: canonicalBaseDir,
        slug,
        project: projState.project,
        enforceDocZoneScripts: true,
      });
      if (!canonCheck.ok) {
        return {
          allowed: false,
          code: canonCheck.code,
          reason: canonCheck.reason,
          resolvedRole: role,
          isSubagent: isSubagentCaller,
        };
      }
    }
  }

  if (!role) {
    // v2.3 Dynamic Swarm-Lease Guard: top-level foreground liaison session (not an authenticated worker,
    // subagent transcript, or worktree). Internal TCB/merge evaluations pass `explicitRole` and are exempt.
    if (explicitRole === undefined && !worktreeInfo.isWorktree && !transcriptIdentity.isSubagent) {
      const leaseBlock = enforceForegroundSwarmLease(normFile, filePath, canonicalBaseDir, slug, projState, absCandidate);
      if (leaseBlock) return leaseBlock;
    }
    return { allowed: true, resolvedRole: null, isSubagent: isSubagentCaller };
  }

  // Hard Host & CI Config Lock (`C5`): active workers can NEVER create, modify, or delete `.claude`, `.codex`,
  // `.gemini`, `.cursor`, `.agents`, `.vscode`, `.windsurf`, `.opencode`, `.roo`, `.github`, `.mcp.json`, `opencode.json`, `.roomodes`
  const workerHostCfgLock = enforceHardControlFileLocks(normFile, filePath, baseDir, slug, null, {
    enforceHostConfigs: true,
  });
  if (workerHostCfgLock) return workerHostCfgLock;
  if (canonicalBaseDir !== baseDir) {
    const mainHostCfgLock = enforceHardControlFileLocks(normFile, filePath, canonicalBaseDir, slug, baseDir, {
      enforceHostConfigs: true,
    });
    if (mainHostCfgLock) return mainHostCfgLock;
  }

  // If `EUREKA_SWARM_CWD` is set for a Mode A worker, forbid writing outside `EUREKA_SWARM_CWD`
  const envWorkerCwd = typeof process.env.EUREKA_SWARM_CWD === 'string' ? process.env.EUREKA_SWARM_CWD.trim() : '';
  if (envWorkerCwd && explicitRole === undefined) {
    const normEnvCwd = normalizePosix(path.resolve(envWorkerCwd), path.resolve(envWorkerCwd)).replace(/\/+$/g, '');
    if (normFile !== normEnvCwd && !normFile.startsWith(normEnvCwd + '/')) {
      return {
        allowed: false,
        code: 'OUTSIDE_ASSIGNED_WORKSPACE',
        reason: `[${slug}-lock] Zero-Trust Workspace Escape Guard: Worker "@${role}" cannot write "${filePath}" outside assigned workspace "${envWorkerCwd}".`,
      };
    }
  }

  // TCB Guard: Swarm workers can NEVER modify `<stateRoot>` (`locks/`, `freeze-sessions/`, `stop-gate/`, `guards/`)
  if (isOwnStateTarget) {
    return {
      allowed: false,
      reason: `[${slug}-lock] Zero-Trust TCB Guard: Worker "@${role}" is forbidden from modifying plugin control-plane state "${filePath}".`,
    };
  }

  // 4. Hard Kernel Invariants BEFORE `ownership.json` (cannot be overridden by declarative config)
  const hardViolation = enforceHardKernelInvariants({
    role,
    baseRole,
    normFile,
    filePath,
    baseDir,
    slug,
    toolName,
    appendMode,
    proposedContent,
    skipDiskRawExistCheck: _skipDiskRawExistCheck,
  });
  if (hardViolation) return { ...hardViolation, resolvedRole: role, isSubagent: isSubagentCaller };

  // 5. Declarative project-level ownership matrix (`.<slug>/ownership.json`)
  const isExtRole = role.startsWith('ext-') || baseRole.startsWith('ext-');
  const resolvedOwnLst = _preTurnOwnershipMap === undefined ? loadOwnLst() : null;
  const hasOwnershipFile = _preTurnOwnershipMap !== undefined ? Boolean(_preTurnOwnershipMap) : Boolean(resolvedOwnLst);
  if (hasOwnershipFile) {
    let map = _preTurnOwnershipMap;
    if (map === undefined) {
      if (resolvedOwnLst && !resolvedOwnLst.isSymbolicLink() && resolvedOwnLst.isFile()) {
        const ownKey = `${repoOwnership}\0${resolvedOwnLst.ino}\0${resolvedOwnLst.size}\0${resolvedOwnLst.mtimeNs}\0${resolvedOwnLst.ctimeNs}`;
        if (ownKey === cachedOwnershipStatKey && cachedOwnershipParsed) {
          map = cachedOwnershipParsed;
        } else {
          try {
            map = JSON.parse(fs.readFileSync(repoOwnership, 'utf8'));
            if (isPlainObject(map)) {
              cachedOwnershipStatKey = ownKey;
              cachedOwnershipParsed = map;
            }
          } catch {
            return {
              allowed: false,
              resolvedRole: role,
              isSubagent: isSubagentCaller,
              reason: `[${slug}-lock] Corrupt ownership manifest ${repoOwnership} (fail closed).`,
            };
          }
        }
      } else {
        try {
          map = JSON.parse(fs.readFileSync(repoOwnership, 'utf8'));
        } catch {
          return {
            allowed: false,
            resolvedRole: role,
            isSubagent: isSubagentCaller,
            reason: `[${slug}-lock] Corrupt ownership manifest ${repoOwnership} (fail closed).`,
          };
        }
      }
    }
    if (!isPlainObject(map)) {
      return {
        allowed: false,
        resolvedRole: role,
        isSubagent: isSubagentCaller,
        reason: `[${slug}-lock] Corrupt ownership manifest ${repoOwnership}: root must be a JSON object (fail closed).`,
      };
    }

    let matchedKey = null;
    let roleRule;
    for (const candidateKey of [role, `@${role}`, baseRole, `@${baseRole}`]) {
      if (!FORBIDDEN_OBJECT_KEYS.has(candidateKey) && Object.hasOwn(map, candidateKey)) {
        matchedKey = candidateKey;
        roleRule = map[candidateKey];
        break;
      }
    }

    if (matchedKey !== null) {
      if (!isPlainObject(roleRule)) {
        return {
          allowed: false,
          resolvedRole: role,
          isSubagent: isSubagentCaller,
          reason: `[${slug}-lock] Corrupt ownership rule for "${matchedKey}" in ${repoOwnership} (fail closed).`,
        };
      }
      if (isExtRole && (!Array.isArray(roleRule.allow) || roleRule.allow.length === 0)) {
        return {
          allowed: false,
          resolvedRole: role,
          isSubagent: isSubagentCaller,
          reason: `[${slug}-lock] Zero-Trust Extension Guard: Dynamic role "@${role}" is unregistered in ownership.json or outside its sandbox (missing explicit allow list).`,
        };
      }
      const ruleRes = applyRule(roleRule, role, normFile, filePath, baseDir, slug, {
        trustRuleCwd: false,
        enforceInsideBase: true,
      });
      return { ...ruleRes, resolvedRole: role, isSubagent: isSubagentCaller };
    }
  }

  // 6. Dynamic `ext-*` roles MUST be registered in `ownership.json` (Fail-Closed)
  if (isExtRole) {
    return {
      allowed: false,
      resolvedRole: role,
      isSubagent: isSubagentCaller,
      reason: `[${slug}-lock] Zero-Trust Extension Guard: Dynamic role "@${role}" is unregistered in ownership.json or outside its sandbox. Ask @role-foundry to register it via forge-agent-cli.mjs.`,
    };
  }

  return { allowed: true, resolvedRole: role, isSubagent: isSubagentCaller };
}

/**
 * Sanitizes a relative or absolute path against `resolvedCwd` for TCB `accepted-trees` anchoring.
 * Rejects symlinked workspace roots, `\0` bytes, `..` / external paths, prototype-pollution keys,
 * and ANY symlink/junction ancestor or leaf segment via step-by-step `fs.lstatSync`.
 */
export function sanitizeAcceptedWorkspaceRelPath(
  resolvedCwd,
  rawPath,
  { expectDir = false, allowMissingLeaf = false } = {}
) {
  if (typeof resolvedCwd !== 'string' || !resolvedCwd.trim() || typeof rawPath !== 'string') return null;
  if (resolvedCwd.includes('\0') || rawPath.includes('\0')) return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  const rootAbs = path.resolve(resolvedCwd);
  let rootSt;
  try {
    rootSt = fs.lstatSync(rootAbs);
  } catch {
    return null;
  }
  if (!rootSt || rootSt.isSymbolicLink() || !rootSt.isDirectory()) return null;

  const nativeInput = trimmed.replace(/[\\/]+/g, path.sep);
  const targetAbs = path.isAbsolute(nativeInput) ? path.resolve(nativeInput) : path.resolve(rootAbs, nativeInput);
  const rel = path.relative(rootAbs, targetAbs);
  if (!rel || rel === '.' || rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel)) {
    return null;
  }
  const relPosix = rel.replace(/\\/g, '/');
  const parts = relPosix.split('/');
  if (parts.some((seg) => !seg || seg === '.' || seg === '..' || FORBIDDEN_OBJECT_KEYS.has(seg))) {
    return null;
  }

  let curAbs = rootAbs;
  for (let i = 0; i < parts.length; i++) {
    curAbs = path.join(curAbs, parts[i]);
    const isLeaf = i === parts.length - 1;
    let st;
    try {
      st = fs.lstatSync(curAbs);
    } catch {
      return allowMissingLeaf ? relPosix : null;
    }
    if (!st || st.isSymbolicLink()) return null;
    if (!isLeaf) {
      if (!st.isDirectory()) return null;
    } else if (expectDir) {
      if (!st.isDirectory()) return null;
    } else if (!allowMissingLeaf && !st.isFile()) {
      return null;
    }
  }
  return relPosix;
}

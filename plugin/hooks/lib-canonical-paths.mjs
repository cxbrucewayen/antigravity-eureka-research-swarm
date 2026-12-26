/**
 * Canonical `Ti × rXX × b1..bk` Workspace Coordinate Grammar & 0-Token Drift Scanner (`lib-canonical-paths.mjs`).
 * Layer-0 Foundation module (Node.js >= 20 built-ins ONLY; zero higher-layer imports, `CYCLES: []`).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const CANONICAL_WORK_SUBDIRS = Object.freeze(
  new Set([
    'data', 'literature', 'plan', 'framework', 'baselines', 'topics', 'experiments',
    'figures', 'overview', 'theory', 'visual-reviews', 'reviews', 'repro-reports', 'extensions', 'deliverables', 'drafts',
  ])
);

export const CANONICAL_WORK_ROOT_FILES = Object.freeze(new Set(['PORTFOLIO.md', 'PROJECT_STRUCTURE.md']));
export const DOC_ONLY_WORK_SUBDIRS = Object.freeze(new Set(['plan', 'reviews', 'visual-reviews', 'literature', 'repro-reports']));
export const FOREGROUND_EXPERIMENT_WORK_SUBDIRS = Object.freeze(
  new Set(['topics', 'experiments', 'baselines', 'framework', 'data', 'figures', 'overview', 'theory', 'deliverables', 'drafts', 'extensions'])
);

const HOST_ROOT_EXEMPT_NAMES = new Set([
  '.git', '.gitignore', '.gitattributes', '.editorconfig', '.DS_Store', 'Thumbs.db', 'node_modules',
  'work', 'PROJECT_STRUCTURE.md', '.claude', '.claude-plugin', '.codex', '.codex-plugin', '.gemini',
  '.cursor', '.agents', '.agent', '.vscode', '.windsurf', '.opencode', '.roo', '.github',
  '.clinerules', '.cline', '.mcp.json', 'opencode.json', '.roomodes',
]);

const EXECUTABLE_CODE_EXT_RE =
  /\.(?:py|pyw|ipynb|sh|bash|zsh|ksh|ps1|psm1|bat|cmd|mjs|cjs|js|ts|tsx|jsx|rs|cpp|cc|cxx|c|h|hpp|go|java|kt|scala|rb|pl|php|r|jl|lua|cu|cuh)$/i;
const ADHOC_ROOT_EXPERIMENT_DIR_RE =
  /^(?:exp(?:eriments?)?|res(?:ults?)?|ablat(?:ions?)?|methods?|topics?|rounds?|runs?|outputs?|out|artifacts?|models?|checkpoints?|ckpts?|scripts?|src|code|eval(?:s|uation)?|bench(?:marks?)?|trials?|variants?|tmp|temp|[sStTrRbB]\d+)(?:[-_].*)?$/i;
const CANONICAL_ROUND_DIR_RE = /^(?:R0|r\d{2,})$/i;
const CANONICAL_METHOD_ROUND_RE = /^r\d{2,}$/;
const CANONICAL_ROUND_DOC_RE = /^round-\d{2,}\.md$/;
const CANONICAL_BRANCH_DIR_RE = /^b[1-9]\d*$/;
const CANONICAL_ARTIFACT_BUCKET_RE = /^(?:b[1-9]\d*|sandbox|weights|processed-data)$/;
const CANONICAL_EXP_SUBDIR_SET = new Set(['raw', 'artifacts', 'figures']);
const VALID_BASELINE_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

function isPlainObj(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function safeLstat(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function readJsonObjSafe(p) {
  const st = safeLstat(p);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return isPlainObj(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toRelPosix(rawPath, projectRoot) {
  const rootAbs = path.resolve(projectRoot);
  const targetAbs = path.isAbsolute(rawPath) ? path.resolve(rawPath) : path.resolve(rootAbs, rawPath);
  const rel = path.relative(rootAbs, targetAbs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.replace(/\\/g, '/').replace(/\/+$/g, '');
}

function buildMountedSet(project) {
  const out = new Set();
  if (Array.isArray(project?.mountedReadOnlyPaths)) {
    for (const raw of project.mountedReadOnlyPaths) {
      const clean = String(raw || '').trim().replace(/\\/g, '/').replace(/^\.\/+/g, '').replace(/\/+$/g, '');
      if (clean) out.add(clean);
    }
  }
  return out;
}

function isMountedPath(relPosix, mountedSet) {
  for (const m of mountedSet) {
    if (relPosix === m || relPosix.startsWith(`${m}/`)) return true;
  }
  return false;
}

export function isExecutableResearchScriptPath(relPosix) {
  return EXECUTABLE_CODE_EXT_RE.test(String(relPosix || ''));
}

const COORD_CACHE = new Map();

function statMtimeKey(p) {
  const st = safeLstat(p);
  return st ? `${st.size}:${st.mtimeMs}` : '0';
}

export function inspectCanonicalProjectCoordinates(projectRoot, { slug = 'eureka-research-swarm', project = null } = {}) {
  const rootAbs = path.resolve(projectRoot || process.cwd());
  const ctrlDir = path.join(rootAbs, `.${slug}`);
  const projPath = path.join(ctrlDir, 'project.json');
  const projObj = isPlainObj(project) ? project : readJsonObjSafe(projPath);
  if (!projObj) {
    return {
      hasProject: false,
      projectRoot: rootAbs,
      canonicalLayoutEnforced: false,
      activeTopic: '',
      registeredTopics: [],
      sealedRoundsByTopic: new Map(),
      completedRoundIds: [],
      championRoundId: '',
      nextRoundNum: 1,
      nextRoundId: 'r01',
      nextMethodsSlot: 'work/topics/T1/methods/r01/b1..bk/',
      nextRawMetricsSlot: 'work/experiments/T1/r01/raw/b1..bk/metrics.json',
      nextOrthogonalTopicId: 'T2',
    };
  }

  const hintActive = typeof projObj.activeTopic === 'string' && projObj.activeTopic.trim() ? projObj.activeTopic.trim() : 'T1';
  const memSig = [
    slug,
    projObj.activeTopic || '',
    Array.isArray(projObj.sealedPaths) ? projObj.sealedPaths.length : 0,
    Array.isArray(projObj.mountedReadOnlyPaths) ? projObj.mountedReadOnlyPaths.join('|') : '',
  ].join('::');
  const nowMs = Date.now();
  const hitCached = COORD_CACHE.get(rootAbs);
  if (hitCached && isPlainObj(project) && hitCached.memSig === memSig && nowMs - hitCached.ts < 50) {
    return hitCached.value;
  }
  const cacheSig = [
    memSig,
    statMtimeKey(projPath),
    statMtimeKey(path.join(ctrlDir, 'memory', 'portfolio.json')),
    statMtimeKey(path.join(ctrlDir, 'memory', 'topics')),
    statMtimeKey(path.join(ctrlDir, 'memory', 'topics', hintActive, 'rounds.jsonl')),
    statMtimeKey(path.join(ctrlDir, 'memory', 'topics', hintActive, 'blackboard.json')),
  ].join('::');
  if (hitCached && hitCached.sig === cacheSig) {
    hitCached.ts = nowMs;
    return hitCached.value;
  }

  const topicSet = new Set();
  const addTopic = (t) => {
    const clean = typeof t === 'string' ? t.trim() : '';
    if (clean && !FORBIDDEN_KEYS.has(clean) && !clean.includes('/') && !clean.includes('\\')) topicSet.add(clean);
  };
  addTopic(projObj.activeTopic);
  if (Array.isArray(projObj.topics)) {
    for (const t of projObj.topics) addTopic(typeof t === 'string' ? t : t?.topicId);
  }
  const portfolioObj = readJsonObjSafe(path.join(ctrlDir, 'memory', 'portfolio.json'));
  if (portfolioObj) {
    addTopic(portfolioObj.activeTopic);
    if (Array.isArray(portfolioObj.topics)) {
      for (const t of portfolioObj.topics) addTopic(typeof t === 'string' ? t : t?.topicId);
    }
  }
  const memTopicsDir = path.join(ctrlDir, 'memory', 'topics');
  const memTopicsStat = safeLstat(memTopicsDir);
  if (memTopicsStat && !memTopicsStat.isSymbolicLink() && memTopicsStat.isDirectory()) {
    for (const ent of fs.readdirSync(memTopicsDir, { withFileTypes: true })) {
      if (!ent.isSymbolicLink() && ent.isDirectory()) addTopic(ent.name);
    }
  }
  if (topicSet.size === 0) topicSet.add('T1');

  const registeredTopics = [...topicSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const activeTopic =
    (typeof projObj.activeTopic === 'string' && topicSet.has(projObj.activeTopic.trim()) && projObj.activeTopic.trim()) ||
    (typeof portfolioObj?.activeTopic === 'string' && topicSet.has(portfolioObj.activeTopic.trim()) && portfolioObj.activeTopic.trim()) ||
    registeredTopics[0];

  const sealedRoundsByTopic = new Map();
  const markSealed = (tId, rId) => {
    const rClean = String(rId || '').trim().toLowerCase();
    if (!tId || !/^r\d{2,}$/.test(rClean)) return;
    let set = sealedRoundsByTopic.get(tId);
    if (!set) {
      set = new Set();
      sealedRoundsByTopic.set(tId, set);
    }
    set.add(rClean);
  };

  if (Array.isArray(projObj.sealedPaths)) {
    for (const sp of projObj.sealedPaths) {
      const m = /^work\/(?:topics|experiments)\/([^/]+)\/(?:methods\/)?(r\d{2,})(?:\/|$)/i.exec(String(sp || '').trim());
      if (m) markSealed(m[1], m[2]);
    }
  }
  if (isPlainObj(projObj.sealedRounds)) {
    for (const [tId, arr] of Object.entries(projObj.sealedRounds)) {
      if (Array.isArray(arr)) for (const rId of arr) markSealed(tId, rId);
    }
  }
  for (const tId of registeredTopics) {
    const rJsonl = path.join(memTopicsDir, tId, 'rounds.jsonl');
    const rStat = safeLstat(rJsonl);
    if (!rStat || rStat.isSymbolicLink() || !rStat.isFile()) continue;
    try {
      for (const line of fs.readFileSync(rJsonl, 'utf8').split(/\r?\n/)) {
        const l = line.trim();
        if (!l) continue;
        const rec = JSON.parse(l);
        if (isPlainObj(rec) && typeof rec.roundId === 'string') markSealed(tId, rec.roundId);
      }
    } catch { /* ledger validator reports corruption */ }
  }

  const activeSealedSet = sealedRoundsByTopic.get(activeTopic) || new Set();
  const completedRoundIds = [...activeSealedSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  let maxRoundNum = 0;
  for (const rId of completedRoundIds) {
    const n = Number.parseInt(rId.slice(1), 10);
    if (Number.isInteger(n) && n > maxRoundNum) maxRoundNum = n;
  }

  const bbObj = readJsonObjSafe(path.join(memTopicsDir, activeTopic, 'blackboard.json'));
  const championRoundId = isPlainObj(bbObj?.champion) && typeof bbObj.champion.roundId === 'string' ? bbObj.champion.roundId.trim() : '';
  const nextRoundNum = maxRoundNum + 1;
  const nextRoundId = `r${String(nextRoundNum).padStart(2, '0')}`;

  let maxTopicIdx = 0;
  for (const tId of registeredTopics) {
    const m = /^T([1-9]\d*)$/.exec(tId);
    if (m) maxTopicIdx = Math.max(maxTopicIdx, Number.parseInt(m[1], 10));
  }
  const nextOrthogonalTopicId = `T${maxTopicIdx + 1}`;

  const resultObj = {
    hasProject: true,
    projectRoot: rootAbs,
    canonicalLayoutEnforced: Number(projObj.canonicalLayoutVersion || 0) >= 1,
    project: projObj,
    mountedSet: buildMountedSet(projObj),
    activeTopic,
    registeredTopics,
    registeredTopicSet: new Set(registeredTopics),
    sealedRoundsByTopic,
    completedRoundIds,
    championRoundId,
    nextRoundNum,
    nextRoundId,
    nextMethodsSlot: `work/topics/${activeTopic}/methods/${nextRoundId}/b1..bk/`,
    nextRawMetricsSlot: `work/experiments/${activeTopic}/${nextRoundId}/raw/b1..bk/metrics.json`,
    nextOrthogonalTopicId,
  };
  if (COORD_CACHE.size >= 32) COORD_CACHE.clear();
  COORD_CACHE.set(rootAbs, { memSig, sig: cacheSig, ts: nowMs, value: resultObj });
  return resultObj;
}

function formatSlotHint(coords) {
  const sealedDesc = coords.completedRoundIds.length > 0 ? `sealed: ${coords.completedRoundIds.join(', ')}` : 'no sealed rounds yet';
  return `Active topic is "${coords.activeTopic}" (${sealedDesc}); place next iteration code under "work/topics/${coords.activeTopic}/methods/${coords.nextRoundId}/b1/" and raw metrics under "work/experiments/${coords.activeTopic}/${coords.nextRoundId}/raw/b1/metrics.json" (or register orthogonal topic "${coords.nextOrthogonalTopicId}" via "research-ledger-cli.mjs memory add-topic" first).`;
}

export function validateCanonicalWorkspacePath({
  filePath,
  relPosix: explicitRelPosix = '',
  projectRoot = process.cwd(),
  slug = 'eureka-research-swarm',
  project = null,
  coords: precomputedCoords = null,
  enforceDocZoneScripts = true,
  isExistingSealedScan = false,
} = {}) {
  const rootAbs = precomputedCoords ? precomputedCoords.projectRoot : path.resolve(projectRoot);
  const relPosix = explicitRelPosix || toRelPosix(filePath || '', rootAbs);
  if (!relPosix || relPosix === `.${slug}` || relPosix.startsWith(`.${slug}/`)) return { ok: true };

  // Zero-I/O lexical fast-path when `project` is already loaded in memory
  if (!precomputedCoords && isPlainObj(project)) {
    const fastMounted = buildMountedSet(project);
    if (isMountedPath(relPosix, fastMounted)) return { ok: true };
    const fastSegs = relPosix.split('/').filter(Boolean);
    if (fastSegs[0] === 'work') {
      if (fastSegs.length === 1 || (fastSegs.length === 2 && CANONICAL_WORK_ROOT_FILES.has(fastSegs[1]))) return { ok: true };
      const wc = fastSegs[1];
      if (CANONICAL_WORK_SUBDIRS.has(wc) && wc !== 'topics' && wc !== 'experiments' && wc !== 'figures' && wc !== 'overview' && wc !== 'theory') {
        if (!enforceDocZoneScripts || !DOC_ONLY_WORK_SUBDIRS.has(wc) || !isExecutableResearchScriptPath(relPosix)) {
          return { ok: true };
        }
      }
    }
  }

  const coords = precomputedCoords || inspectCanonicalProjectCoordinates(rootAbs, { slug, project });
  if (!coords.hasProject) return { ok: true, skipped: true };
  if (isMountedPath(relPosix, coords.mountedSet)) return { ok: true };

  const segs = relPosix.split('/').filter(Boolean);
  if (segs.length === 0) return { ok: true };
  const top = segs[0];
  const deny = (code, detail) => ({
    ok: false,
    code,
    rule: code,
    path: relPosix,
    detail: `${detail} ${formatSlotHint(coords)}`,
    reason: `[${slug}-lock] ${code}: ${detail} ${formatSlotHint(coords)}`,
  });

  if (top !== 'work') {
    if (HOST_ROOT_EXEMPT_NAMES.has(top)) return { ok: true };
    if (ADHOC_ROOT_EXPERIMENT_DIR_RE.test(top)) {
      return deny('NON_CANONICAL_ROOT_PATH_FORBIDDEN', `Ad-hoc root folder/path "${relPosix}" is forbidden outside canonical "work/".`);
    }
    if (isExecutableResearchScriptPath(relPosix)) {
      return deny('NON_CANONICAL_ROOT_PATH_FORBIDDEN', `Executable research script "${relPosix}" cannot be scattered outside canonical "work/".`);
    }
    return { ok: true };
  }

  if (segs.length === 1) return { ok: true };
  const workChild = segs[1];
  if (segs.length === 2 && !CANONICAL_WORK_SUBDIRS.has(workChild)) {
    if (CANONICAL_WORK_ROOT_FILES.has(workChild)) return { ok: true };
    return deny(
      'NON_CANONICAL_WORK_SUBDIR_FORBIDDEN',
      `Non-canonical path "${relPosix}" directly under "work/" is forbidden (allowed docs: PORTFOLIO.md, PROJECT_STRUCTURE.md; allowed subdirs: ${[...CANONICAL_WORK_SUBDIRS].join(', ')}).`
    );
  }
  if (!CANONICAL_WORK_SUBDIRS.has(workChild)) {
    return deny(
      'NON_CANONICAL_WORK_SUBDIR_FORBIDDEN',
      `Ad-hoc directory "work/${workChild}" ("${relPosix}") violates the 4-quadrant layout (allowed subdirs: ${[...CANONICAL_WORK_SUBDIRS].join(', ')}).`
    );
  }

  if (enforceDocZoneScripts && DOC_ONLY_WORK_SUBDIRS.has(workChild) && isExecutableResearchScriptPath(relPosix)) {
    return deny('EXECUTABLE_SCRIPT_IN_DOC_ZONE_FORBIDDEN', `Executable script "${relPosix}" is forbidden inside documentation/review partition "work/${workChild}/".`);
  }

  if (workChild === 'topics' && segs.length >= 3) {
    const topicSeg = segs[2];
    if (!coords.registeredTopicSet.has(topicSeg)) {
      return deny('UNREGISTERED_TOPIC_PATH_FORBIDDEN', `Topic directory "work/topics/${topicSeg}" ("${relPosix}") is not a registered topic (registered: [${coords.registeredTopics.join(', ')}]).`);
    }
    if (segs.length === 3) return { ok: true };
    const topicSub = segs[3];
    if (topicSub === 'TOPIC.md' && segs.length === 4) return { ok: true };
    if (topicSub === 'rounds') {
      if (segs.length === 4 || (segs.length === 5 && CANONICAL_ROUND_DOC_RE.test(segs[4]))) return { ok: true };
      return deny('NON_CANONICAL_ROUND_PATH_FORBIDDEN', `Path "${relPosix}" under "work/topics/${topicSeg}/rounds/" must be "round-01.md".."round-NN.md".`);
    }
    if (topicSub === 'methods') {
      if (segs.length === 4) return { ok: true };
      const roundSeg = segs[4];
      if (!CANONICAL_METHOD_ROUND_RE.test(roundSeg)) {
        return deny('NON_CANONICAL_ROUND_PATH_FORBIDDEN', `Method directory "${relPosix}" must use canonical lowercase round folder "r01".."rNN" (got "${roundSeg}").`);
      }
      if (segs.length >= 7) {
        const isSealed = Boolean(coords.sealedRoundsByTopic.get(topicSeg)?.has(roundSeg.toLowerCase()));
        if (!isSealed && !isExistingSealedScan && segs[5] !== '__pycache__' && !CANONICAL_BRANCH_DIR_RE.test(segs[5])) {
          return deny(
            'NON_CANONICAL_BRANCH_PATH_FORBIDDEN',
            `Custom branch folder "${segs[5]}" in "${relPosix}" is forbidden; active unsealed round subdirectories under "methods/${roundSeg}/" must be "b1".."b9".`
          );
        }
      }
      return { ok: true };
    }
    return deny('NON_CANONICAL_ROUND_PATH_FORBIDDEN', `Non-canonical path "${relPosix}" under "work/topics/${topicSeg}/" (allowed: TOPIC.md, rounds/round-NN.md, methods/rNN/b1..bk/).`);
  }

  if (workChild === 'experiments' && segs.length >= 3) {
    const expTarget = segs[2];
    if (expTarget === 'baselines') {
      if (segs.length >= 4 && !VALID_BASELINE_SLUG_RE.test(segs[3])) {
        return deny('NON_CANONICAL_EXPERIMENT_PATH_FORBIDDEN', `Invalid baseline experiment directory "${relPosix}".`);
      }
      return { ok: true };
    }
    if (!coords.registeredTopicSet.has(expTarget)) {
      return deny('UNREGISTERED_TOPIC_PATH_FORBIDDEN', `Experiment directory "work/experiments/${expTarget}" ("${relPosix}") is not a registered topic (registered: [${coords.registeredTopics.join(', ')}], or shared "baselines/<slug>").`);
    }
    if (segs.length === 3) return { ok: true };
    const roundOrFigSeg = segs[3];
    if (roundOrFigSeg === 'figures') return { ok: true };
    if (!CANONICAL_ROUND_DIR_RE.test(roundOrFigSeg)) {
      return deny('NON_CANONICAL_ROUND_PATH_FORBIDDEN', `Experiment path "${relPosix}" must sit under canonical round folder "R0" or "r01".."rNN" (or "figures/"), got "${roundOrFigSeg}".`);
    }
    if (segs.length >= 6) {
      const bucketSeg = segs[4];
      if (!CANONICAL_EXP_SUBDIR_SET.has(bucketSeg)) {
        return deny('NON_CANONICAL_EXPERIMENT_PATH_FORBIDDEN', `Subdirectory "${bucketSeg}" in "${relPosix}" is forbidden; "work/experiments/${expTarget}/${roundOrFigSeg}/" allows only {raw, artifacts, figures}.`);
      }
      if (segs.length >= 7) {
        const subSeg = segs[5];
        const isSealed = Boolean(coords.sealedRoundsByTopic.get(expTarget)?.has(roundOrFigSeg.toLowerCase()));
        if (bucketSeg === 'raw' && !isSealed && !isExistingSealedScan && !CANONICAL_BRANCH_DIR_RE.test(subSeg)) {
          return deny('NON_CANONICAL_BRANCH_PATH_FORBIDDEN', `Custom raw branch folder "${subSeg}" in "${relPosix}" is forbidden; use canonical branch folders "b1".."b9".`);
        }
        if (bucketSeg === 'artifacts' && !CANONICAL_ARTIFACT_BUCKET_RE.test(subSeg)) {
          return deny('NON_CANONICAL_BRANCH_PATH_FORBIDDEN', `Custom artifact folder "${subSeg}" in "${relPosix}" is forbidden; use "b1".."b9" or {sandbox, weights, processed-data}.`);
        }
      }
    }
    return { ok: true };
  }

  if ((workChild === 'figures' || workChild === 'overview' || workChild === 'theory') && segs.length >= 3 && !coords.registeredTopicSet.has(segs[2])) {
    const label = workChild === 'figures' ? 'Figure' : workChild === 'overview' ? 'Overview' : 'Theory';
    return deny('UNREGISTERED_TOPIC_PATH_FORBIDDEN', `${label} directory "work/${workChild}/${segs[2]}" ("${relPosix}") is not a registered topic (registered: [${coords.registeredTopics.join(', ')}]).`);
  }
  return { ok: true };
}

export function scanCanonicalWorkspaceViolations(
  projectRoot,
  { slug = 'eureka-research-swarm', project = null, minMtimeMs = 0, includeDocZoneScripts = false, maxItems = 25 } = {}
) {
  const coords = inspectCanonicalProjectCoordinates(projectRoot, { slug, project });
  if (!coords.hasProject) return [];

  const violations = [];
  const seen = new Set();
  const recordIfInvalid = (relPosix, absPath) => {
    const cleanKey = relPosix.endsWith('/.keep') ? relPosix.slice(0, -6) : relPosix;
    if (violations.length >= maxItems || seen.has(cleanKey)) return;
    if (minMtimeMs > 0) {
      const st = safeLstat(absPath);
      if (!st || st.mtimeMs < minMtimeMs) return;
    }
    const res = validateCanonicalWorkspacePath({
      relPosix,
      projectRoot: coords.projectRoot,
      slug,
      coords,
      enforceDocZoneScripts: includeDocZoneScripts,
    });
    if (!res.ok) {
      const reportedPath = res.path.endsWith('/.keep') ? res.path.slice(0, -6) : res.path;
      seen.add(reportedPath);
      violations.push({ rule: res.rule, path: reportedPath, detail: res.detail });
    }
  };

  const readEntries = (absDir) => {
    const st = safeLstat(absDir);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) return [];
    try {
      return fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return [];
    }
  };

  for (const ent of readEntries(coords.projectRoot)) {
    if (ent.name === `.${slug}` || ent.name === 'work' || HOST_ROOT_EXEMPT_NAMES.has(ent.name)) continue;
    if (!isMountedPath(ent.name, coords.mountedSet)) {
      recordIfInvalid(ent.isDirectory() ? `${ent.name}/.keep` : ent.name, path.join(coords.projectRoot, ent.name));
    }
  }

  const workAbs = path.join(coords.projectRoot, 'work');
  for (const ent of readEntries(workAbs)) {
    const rel = `work/${ent.name}`;
    if (!isMountedPath(rel, coords.mountedSet) && !CANONICAL_WORK_SUBDIRS.has(ent.name)) {
      recordIfInvalid(ent.isDirectory() ? `${rel}/.keep` : rel, path.join(workAbs, ent.name));
    }
  }

  const topicsAbs = path.join(workAbs, 'topics');
  for (const tEnt of readEntries(topicsAbs)) {
    const tRel = `work/topics/${tEnt.name}`;
    if (isMountedPath(tRel, coords.mountedSet)) continue;
    const tAbs = path.join(topicsAbs, tEnt.name);
    if (!tEnt.isDirectory() || !coords.registeredTopicSet.has(tEnt.name)) {
      recordIfInvalid(tEnt.isDirectory() ? `${tRel}/.keep` : tRel, tAbs);
      continue;
    }
    for (const cEnt of readEntries(tAbs)) {
      const cRel = `${tRel}/${cEnt.name}`;
      const cAbs = path.join(tAbs, cEnt.name);
      if (cEnt.name === 'TOPIC.md' && cEnt.isFile()) continue;
      if (cEnt.name === 'rounds' && cEnt.isDirectory()) {
        for (const rDoc of readEntries(cAbs)) {
          recordIfInvalid(rDoc.isDirectory() ? `${cRel}/${rDoc.name}/.keep` : `${cRel}/${rDoc.name}`, path.join(cAbs, rDoc.name));
        }
        continue;
      }
      if (cEnt.name === 'methods' && cEnt.isDirectory()) {
        for (const rEnt of readEntries(cAbs)) {
          const rRel = `${cRel}/${rEnt.name}`;
          const rAbs = path.join(cAbs, rEnt.name);
          if (!rEnt.isDirectory() || !CANONICAL_METHOD_ROUND_RE.test(rEnt.name)) {
            recordIfInvalid(rEnt.isDirectory() ? `${rRel}/.keep` : rRel, rAbs);
            continue;
          }
          if (!coords.sealedRoundsByTopic.get(tEnt.name)?.has(rEnt.name.toLowerCase())) {
            for (const bEnt of readEntries(rAbs)) {
              if (bEnt.isDirectory() && bEnt.name !== '__pycache__') recordIfInvalid(`${rRel}/${bEnt.name}/.keep`, path.join(rAbs, bEnt.name));
            }
          }
        }
        continue;
      }
      recordIfInvalid(cEnt.isDirectory() ? `${cRel}/.keep` : cRel, cAbs);
    }
  }

  const expAbs = path.join(workAbs, 'experiments');
  for (const tEnt of readEntries(expAbs)) {
    const tRel = `work/experiments/${tEnt.name}`;
    if (isMountedPath(tRel, coords.mountedSet) || (tEnt.name === 'baselines' && tEnt.isDirectory())) continue;
    const tAbs = path.join(expAbs, tEnt.name);
    if (!tEnt.isDirectory() || !coords.registeredTopicSet.has(tEnt.name)) {
      recordIfInvalid(tEnt.isDirectory() ? `${tRel}/.keep` : tRel, tAbs);
      continue;
    }
    for (const rEnt of readEntries(tAbs)) {
      const rRel = `${tRel}/${rEnt.name}`;
      const rAbs = path.join(tAbs, rEnt.name);
      if (rEnt.name === 'figures' && rEnt.isDirectory()) continue;
      if (!rEnt.isDirectory() || !CANONICAL_ROUND_DIR_RE.test(rEnt.name)) {
        recordIfInvalid(rEnt.isDirectory() ? `${rRel}/.keep` : rRel, rAbs);
        continue;
      }
      const isSealed = Boolean(coords.sealedRoundsByTopic.get(tEnt.name)?.has(rEnt.name.toLowerCase()));
      for (const bktEnt of readEntries(rAbs)) {
        if (!bktEnt.isDirectory()) continue;
        const bktRel = `${rRel}/${bktEnt.name}`;
        const bktAbs = path.join(rAbs, bktEnt.name);
        if (!CANONICAL_EXP_SUBDIR_SET.has(bktEnt.name)) {
          recordIfInvalid(`${bktRel}/.keep`, bktAbs);
          continue;
        }
        if ((bktEnt.name === 'raw' && !isSealed) || bktEnt.name === 'artifacts') {
          for (const subEnt of readEntries(bktAbs)) {
            if (subEnt.isDirectory()) recordIfInvalid(`${bktRel}/${subEnt.name}/.keep`, path.join(bktAbs, subEnt.name));
          }
        }
      }
    }
  }

  for (const topicScopedSub of ['figures', 'overview', 'theory']) {
    for (const fEnt of readEntries(path.join(workAbs, topicScopedSub))) {
      const fRel = `work/${topicScopedSub}/${fEnt.name}`;
      if (!isMountedPath(fRel, coords.mountedSet)) {
        recordIfInvalid(fEnt.isDirectory() ? `${fRel}/.keep` : fRel, path.join(workAbs, topicScopedSub, fEnt.name));
      }
    }
  }

  if (includeDocZoneScripts) {
    for (const docSub of DOC_ONLY_WORK_SUBDIRS) {
      const walkDoc = (absDir, relBase, depth) => {
        if (depth > 4 || violations.length >= maxItems) return;
        for (const ent of readEntries(absDir)) {
          const rel = `${relBase}/${ent.name}`;
          if (isMountedPath(rel, coords.mountedSet)) continue;
          const abs = path.join(absDir, ent.name);
          if (ent.isDirectory()) walkDoc(abs, rel, depth + 1);
          else if (ent.isFile() && isExecutableResearchScriptPath(rel)) recordIfInvalid(rel, abs);
        }
      };
      walkDoc(path.join(workAbs, docSub), `work/${docSub}`, 0);
    }
  }
  return violations;
}

export function buildCanonicalCoordinatesLockLines(projectRoot, { slug = 'eureka-research-swarm', project = null } = {}) {
  const coords = inspectCanonicalProjectCoordinates(projectRoot, { slug, project });
  if (!coords.hasProject) return [];

  const sealedLabel = coords.completedRoundIds.length > 0 ? coords.completedRoundIds.join(', ') : 'none yet';
  const champLabel = coords.championRoundId ? ` (champion: ${coords.championRoundId})` : '';
  const lines = [
    `- CANONICAL COORDINATES LOCK: Active Topic = ${coords.activeTopic} (registered: ${coords.registeredTopics.join(', ')}) | Sealed Rounds = ${sealedLabel}${champLabel} | NEXT VALID SLOT = ${coords.activeTopic} / ${coords.nextRoundId} / b1..bk (Methods -> "${coords.nextMethodsSlot}", Raw Metrics -> "${coords.nextRawMetricsSlot}", or register orthogonal topic "${coords.nextOrthogonalTopicId}" via "memory add-topic"). Ad-hoc folder/script names & foreground direct experiments are HARDWARE-BLOCKED.`,
  ];

  const drift = scanCanonicalWorkspaceViolations(coords.projectRoot, { slug, project: coords.project, includeDocZoneScripts: true, maxItems: 4 });
  if (drift.length > 0) {
    const sample = drift.slice(0, 3).map((d) => d.path).join(', ');
    lines.push(
      `- [LAYOUT DRIFT DETECTED]: Non-canonical path(s) found (${sample}${drift.length > 3 ? ', ...' : ''}) — NEVER extend or mimic them; write all new iterations strictly under ${coords.activeTopic} / ${coords.nextRoundId} / b1..bk (do not move/delete legacy files unless user asks).`
    );
  }
  return lines;
}

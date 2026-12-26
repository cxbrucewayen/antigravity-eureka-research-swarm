/**
 * Eureka Research Swarm v2.1.0 — Dual-Mode Interaction Policy & Unplanned-Change Hardware Decision Gate.
 *
 * Single-responsibility domain module (zero external npm dependencies, Node.js >= 20):
 *   1. Manages `project.interactionMode` ("interactive" | "autonomous"), `project.pendingUserDecision`,
 *      and one-time `project.approvedDecisionTokens` in `.eureka-research-swarm/project.json`.
 *   2. Persists append-only decision audit records (`PENDING`, `APPROVED`, `AUTO_APPROVED`, `POLICY_SWITCH`)
 *      in `.eureka-research-swarm/memory/decisions.jsonl` (`DEC-001..`) with external TCB seal verification.
 *   3. Renders <=35-line (<=6 code-fence lines, zero internal jargon) plain-language decision cards to
 *      `work/plan/DECISION_BRIEF.md` with 4 crisp sections (原定计划 / 实测发生了什么 / 可选方案与利弊 / 请你拍板).
 *   4. Enforces multi-host Turn-Yield Anti-Self-Approval (`FORBIDDEN_WORKER_GOVERNANCE_APPROVAL` and
 *      `SELF_APPROVAL_SAME_TURN_BLOCKED` -> `Stop` hook certification) and nudges the CLI Reactor on unlock.
 */
import { spawn } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  VALID_DECISION_KINDS,
  VALID_INTERACTION_MODES,
  atomicWriteJson,
  baseShardRole,
  hasWindowsAdsStream,
  isPidAlive,
  isPlainObject,
  pluginSlug,
  projectFilePath,
  readProjectConfig,
  readWorktreeLink,
  resolveCanonicalProjectRoot,
  resolveDeepestRealPath,
  safeOwnGet,
  sanitizePlainManifest,
  stateRoot,
} from './lib-swarm-scope.mjs';

export { VALID_DECISION_KINDS, VALID_INTERACTION_MODES };

export const DECISION_BRIEF_REL_PATH = 'work/plan/DECISION_BRIEF.md';
export const DECISION_BRIEF_MAX_LINES = 35;
export const DECISION_BRIEF_MAX_CODE_LINES = 6;

const DECISION_JARGON_REPLACEMENTS = [
  [/\bpendingUserDecision\b/g, '待确认决策项'],
  [/\binteractionMode\b/g, '交互档位'],
  [/\bdecisionId\b/g, '决策编号'],
  [/\bapprovedDecisionTokens\b/g, '已批准放行凭证'],
  [/\bawaitingTurnYield\b/g, '等待回合交接'],
  [/\bpassedGuardrails\b/g, '通过安全护栏'],
  [/\bconfigFingerprint\b/g, '配置摘要'],
  [/\bSTAGE:\s*[A-Z_]+\b/g, '当前执行阶段'],
  [/\bGate\s+N\d+\b/gi, '查重核验关卡'],
  [/\bHARD_COLLISION\b/g, '核心思路与既有论文高度撞车'],
  [/\bPARTIAL_OVERLAP\b/g, '局部机制与既有工作重叠'],
  [/\bNOVELTY_CLEAR\b/g, '文献查重通过'],
  [/\bTier-[1-4]\b/gi, '清理层级'],
  [/\bmechanismId\b/g, '机制标识'],
  [/\batt[1-9]\b/g, '尝试批次'],
  [/\bDIMINISHING_RETURNS\b/g, '连续多轮边际收益递减'],
  [/\bFINISHER_EXTENSION\b/g, '收尾验证轮'],
  [/\bSUB_SOTA_ATTACK\b/g, '核心指标冲刺阶段'],
  [/\bPOST_SOTA_EVIDENCE\b/g, '破线后完备性实证阶段'],
  [/Skeleton\s*\(\s*I\s*,[^)]*\)/gi, '四要素结构拆解'],
  [/Skeleton\s*\(\s*I\s*,/gi, '结构拆解('],
  [/\beffectiveRounds\b/g, '有效探索轮数'],
  [/\bdebugDepth\b/g, '连续排障次数'],
  [/\bdonorRefs\b/g, '互补参考分支'],
  [/\bcomplementaryArchive\b/g, '互补备选代码库'],
  [/\bexperienceRevision\b/g, '经验记录版本'],
  [/\bepistemicFocus\b/g, '本轮验证重心'],
  [/\bprotocolRevision\b/g, '评测口径版本'],
  [/\bpredictedMetrics\b/g, '预估指标'],
  [/\bcostTier\b/g, '算力开销档位'],
  [/\bkickoffApproved\b/g, '开题确认状态'],
  [/\bchallengeId\b/g, '实测质疑编号'],
  [/\bauditVerdict\b/g, '独立核查结论'],
  [/\bsanityChecked\b/g, '基础排错核验'],
  [/\bearlyStopAuthorized\b/g, '提前止损许可'],
  [/\bexplorationAdvisor\b/g, '纵横探索态势诊断'],
  [/\brecommendedAxis\b/g, '当前推荐推进主轴'],
  [/\bthinkingMode\b/g, '思考档位'],
  [/\brecommendUltraUpgrade\b/g, '跨界升档建议'],
  [/\brecommendParadigmEscape\b/g, '跨代架构破局建议'],
  [/\bparadigmFamily\b/g, '底层架构流派'],
  [/\barchGeneration\b/g, '架构演化世代'],
  [/\bexhaustedParadigms\b/g, '已见顶旧架构流派'],
  [/\bmaxOptRoundsPerTopic\b/g, '单课题最大寻优轮数'],
  [/\bparadigmStagnationTopics\b/g, '连续同底座停滞课题阈值'],
  [/\bincubationTopicsPerGen\b/g, '新一代架构宽容孵化课题数'],
  [/\bPARADIGM_ESCAPE\b/g, '跨代框架破局决策'],
  [/\bPARADIGM_ARCHITECTURE_ESCAPE\b/g, '跨代框架破局'],
  [/\bFRAMEWORK_LOCAL_OPTIMUM\b/g, '框架级局部最优瓶颈'],
  [/\bAPPROVE_PARADIGM_ESCAPE\b/g, '批准跨代框架破局'],
  [/\bPRUNING_CHAMPION_SELECTION\b/g, '写论文前组件剪枝主分支选定'],
  [/\bprePaperPruningRecommended\b/g, '写论文前全组件剪枝建议'],
  [/\bABLATION_SUBSET_OUTPERFORMS_CHAMPION\b/g, '消融删减子集反超完整方案预警'],
  [/\bUNCOVERED_INNOVATION_CLAIM\b/g, '核心创新点缺少消融实证覆盖'],
  [/\bablationRole\b/g, '消融变体角色'],
  [/\bpaperRowLabel\b/g, '论文表格变体行名'],
];

const DECISION_KIND_LABELS = {
  TACTICAL_PIVOT: '技术路线改道',
  TOPIC_SWITCH: '放弃当前题并切换备选课题',
  PARADIGM_ESCAPE: '连续多课题底座框架见顶 · 跨代架构破局',
  PRUNING_CHAMPION_SELECTION: '写论文前全组件剪枝 · 推荐最优精简主分支确认',
  STRATEGIC_REFRAME: '开题大前提或基准数据集硬伤重审',
  NOVELTY_COLLISION: '文献查重撞车或需增补对比基线',
  PROTOCOL_CHANGE: '修改评测裁判规则或指标口径',
  BASELINE_SUBSTITUTION: '原定开源基线故障替换替补基线',
  UNPLANNED_ROLE_FORGE: '计划外新增特种扩展角色',
  BUDGET_ESCALATION: '累计资源消耗突破 80% 预警线',
  STRIKE_ESCALATION: '同一路线连续 3 次排障失败熔断',
  CUSTOM_DEVIATION: '计划外方案变更',
};

function makeError(code, message, extra = null) {
  const err = new Error(`${code}: ${message}`);
  err.code = code;
  if (isPlainObject(extra)) {
    Object.assign(err, extra);
  }
  return err;
}

function safeLstat(absPath) {
  try {
    return fs.lstatSync(absPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function parseStrictBool(val, name, defaultVal = undefined) {
  if (val === undefined || val === null || val === '') {
    if (defaultVal !== undefined) return defaultVal;
    throw makeError('INVALID_BOOLEAN_PARAM', `Missing boolean value for "${name}" (expected true or false).`);
  }
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(s)) return true;
  if (['false', '0', 'no'].includes(s)) return false;
  throw makeError('INVALID_BOOLEAN_PARAM', `Invalid boolean value "${val}" for "${name}" (expected true or false).`);
}

function sleepSyncMs(ms) {
  const wait = Math.max(1, Math.floor(Number(ms) || 1));
  try {
    const sab = new SharedArrayBuffer(4);
    Atomics.wait(new Int32Array(sab), 0, 0, wait);
  } catch {
    const end = Date.now() + wait;
    while (Date.now() < end) {
      /* spin fallback */
    }
  }
}

function resolveCanonicalSafe(cwdOrRoot, slug = pluginSlug()) {
  const base = path.resolve(cwdOrRoot || process.cwd());
  try {
    return resolveCanonicalProjectRoot(base, slug);
  } catch {
    return base;
  }
}

const activeDecisionLocks = new Set();

export function withDecisionLock(cwdOrRoot, slug = pluginSlug(), fn, timeoutMs = 8000) {
  const canonicalRoot = resolveCanonicalSafe(cwdOrRoot, slug);
  const ctrlDir = path.join(canonicalRoot, `.${slug}`);
  const ctrlSt = safeLstat(ctrlDir);
  if (ctrlSt && ctrlSt.isSymbolicLink()) {
    throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Control directory "${ctrlDir}" cannot be a symbolic link.`);
  }
  fs.mkdirSync(ctrlDir, { recursive: true });
  const lockDir = path.join(ctrlDir, 'decision.lock');
  const lockKey = process.platform === 'win32' ? lockDir.toLowerCase() : lockDir;
  if (activeDecisionLocks.has(lockKey)) {
    return fn(canonicalRoot);
  }

  const ownerFile = path.join(lockDir, 'owner.json');
  const deadline = Date.now() + timeoutMs;
  let delay = 6;

  while (true) {
    try {
      fs.mkdirSync(lockDir);
      try {
        fs.writeFileSync(ownerFile, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
      } catch {
        /* ignore */
      }
      break;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      try {
        const lockSt = safeLstat(lockDir);
        if (lockSt && lockSt.isSymbolicLink()) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
        if (fs.existsSync(ownerFile)) {
          const owner = JSON.parse(fs.readFileSync(ownerFile, 'utf8'));
          const age = Date.now() - Number(owner?.ts || 0);
          const ownerDead = Boolean(owner?.pid && !isPidAlive(owner.pid));
          if (ownerDead || age > 60_000) {
            fs.rmSync(lockDir, { recursive: true, force: true });
            continue;
          }
        } else if (lockSt && Date.now() - lockSt.mtimeMs > 60_000) {
          fs.rmSync(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        /* retry */
      }
      if (Date.now() >= deadline) {
        throw makeError('DECISION_LOCK_TIMEOUT', `Timed out acquiring decision governance lock at "${lockDir}".`);
      }
      sleepSyncMs(delay);
      delay = Math.min(60, Math.ceil(delay * 1.6));
    }
  }

  activeDecisionLocks.add(lockKey);
  try {
    return fn(canonicalRoot);
  } finally {
    activeDecisionLocks.delete(lockKey);
    try {
      fs.rmSync(lockDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

function singleCleanLine(raw, maxChars = 220) {
  let s = String(raw ?? '')
    .replace(/```+/g, '')
    .replace(/~~~+/g, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = deJargonizeHumanText(s);
  if (s.length > maxChars) {
    s = `${s.slice(0, maxChars - 1).trimEnd()}…`;
  }
  return s;
}

export function deJargonizeHumanText(rawText) {
  let out = String(rawText ?? '');
  for (const [re, replacement] of DECISION_JARGON_REPLACEMENTS) {
    out = out.replace(re, replacement);
  }
  return out;
}

export function normalizeInteractionMode(rawMode, fallback = 'autonomous') {
  if (rawMode === undefined || rawMode === null || String(rawMode).trim() === '') {
    return fallback;
  }
  const m = String(rawMode).trim().toLowerCase();
  if (!VALID_INTERACTION_MODES.has(m)) {
    throw makeError(
      'INVALID_INTERACTION_MODE',
      `--interaction-mode / --mode must be "interactive" or "autonomous" (got "${rawMode}").`
    );
  }
  return m;
}

export function normalizeDecisionKind(rawKind) {
  const k = String(rawKind ?? '').trim().toUpperCase();
  if (!k || !VALID_DECISION_KINDS.has(k)) {
    throw makeError(
      'INVALID_DECISION_KIND',
      `--kind must be one of [${[...VALID_DECISION_KINDS].join(', ')}] (got "${rawKind}").`
    );
  }
  return k;
}

export function decisionsFilePath(cwd = process.cwd(), slug = pluginSlug()) {
  const canonical = resolveCanonicalProjectRoot(cwd, slug);
  return path.join(canonical, `.${slug}`, 'memory', 'decisions.jsonl');
}

export function decisionBriefFilePath(cwd = process.cwd(), slug = pluginSlug()) {
  const canonical = resolveCanonicalProjectRoot(cwd, slug);
  return path.join(canonical, 'work', 'plan', 'DECISION_BRIEF.md');
}

function workspaceSealKey(canonicalRoot) {
  const realRoot = resolveDeepestRealPath(path.resolve(canonicalRoot)).replace(/\\/g, '/');
  const norm = process.platform === 'win32' ? realRoot.toLowerCase() : realRoot;
  return crypto.createHash('sha256').update(norm, 'utf8').digest('hex').slice(0, 20);
}

export function decisionSealFilePath(canonicalRoot, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const dir = path.join(stateRoot(), 'guards', 'decision-seals');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${workspaceSealKey(resolvedMain)}.json`);
}

export function hostHookSessionFilePath(canonicalRoot, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const dir = path.join(stateRoot(), 'guards', 'host-hook-sessions');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${workspaceSealKey(resolvedMain)}.json`);
}

export function recordHostHookSessionStamp(
  cwdOrRoot,
  { host = '', sessionId = '', transcriptPath = '' } = {},
  slug = pluginSlug()
) {
  if (String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli') return false;
  const resolvedMain = resolveCanonicalSafe(cwdOrRoot, slug);
  const projState = readProjectConfig(resolvedMain, slug);
  if (!projState.exists) return false;
  try {
    const stampPath = hostHookSessionFilePath(resolvedMain, slug);
    let prev = null;
    if (fs.existsSync(stampPath)) {
      try {
        const p = JSON.parse(fs.readFileSync(stampPath, 'utf8'));
        if (isPlainObject(p)) prev = sanitizePlainManifest(p);
      } catch {
        prev = null;
      }
    }
    atomicWriteJson(stampPath, {
      schemaVersion: '2.1',
      mainRoot: resolvedMain,
      host: String(host || prev?.host || 'unknown'),
      sessionId: String(sessionId || prev?.sessionId || ''),
      transcriptPath: String(transcriptPath || prev?.transcriptPath || ''),
      updatedAt: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

export function hasStampedHostHookSession(cwdOrRoot, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(cwdOrRoot, slug);
  const stampPath = path.join(stateRoot(), 'guards', 'host-hook-sessions', `${workspaceSealKey(resolvedMain)}.json`);
  const st = safeLstat(stampPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(stampPath, 'utf8'));
    return isPlainObject(parsed) && parsed.schemaVersion === '2.1';
  } catch {
    return false;
  }
}

export function computeFileSha256OrNull(absPath) {
  const lst = safeLstat(absPath);
  if (!lst || lst.isSymbolicLink() || !lst.isFile()) return null;
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
  } catch {
    return null;
  }
}

export function writeDecisionGovernanceSeal(canonicalRoot, project, slug = pluginSlug()) {
  if (!isPlainObject(project)) return null;
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const decFile = path.join(resolvedMain, `.${slug}`, 'memory', 'decisions.jsonl');
  const projFile = path.join(resolvedMain, `.${slug}`, 'project.json');
  const briefFile = path.join(resolvedMain, 'work', 'plan', 'DECISION_BRIEF.md');
  const seal = {
    schemaVersion: '2.1',
    mainRoot: resolvedMain,
    interactionMode: project.interactionMode || 'autonomous',
    kickoffRequired: Boolean(project.kickoffRequired === true),
    kickoffApproved: project.kickoffApproved !== false,
    pendingDecisionId: isPlainObject(project.pendingUserDecision) ? project.pendingUserDecision.decisionId : null,
    pendingUserDecision: isPlainObject(project.pendingUserDecision) ? sanitizePlainManifest(project.pendingUserDecision) : null,
    approvedDecisionTokens: Array.isArray(project.approvedDecisionTokens)
      ? project.approvedDecisionTokens.map((t) => (isPlainObject(t) ? sanitizePlainManifest(t) : t))
      : [],
    projectSha256: computeFileSha256OrNull(projFile),
    decisionsSha256: computeFileSha256OrNull(decFile),
    briefSha256: computeFileSha256OrNull(briefFile),
    updatedAt: new Date().toISOString(),
  };
  try {
    atomicWriteJson(decisionSealFilePath(resolvedMain, slug), seal);
  } catch {
    /* non-fatal if stateRoot is read-only */
  }
  return seal;
}

export function readDecisionGovernanceSeal(canonicalRoot, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const sealPath = decisionSealFilePath(resolvedMain, slug);
  if (!fs.existsSync(sealPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(sealPath, 'utf8'));
    return isPlainObject(parsed) ? sanitizePlainManifest(parsed) : null;
  } catch {
    return null;
  }
}

/**
 * Verifies that on-disk `project.json` decision governance fields match the external TCB `decisionSeal`,
 * blocking same-turn disk-flip + CLI seal-laundering attacks (`F10`).
 */
export function assertProjectMatchesDecisionSeal(canonicalRoot, project, slug = pluginSlug()) {
  if (!isPlainObject(project)) return;
  const seal = readDecisionGovernanceSeal(canonicalRoot, slug);
  if (!isPlainObject(seal)) return;

  const sealPending = isPlainObject(seal.pendingUserDecision) ? seal.pendingUserDecision : null;
  const diskPending = isPlainObject(project.pendingUserDecision) ? project.pendingUserDecision : null;
  const sealDecId = seal.pendingDecisionId || sealPending?.decisionId || null;
  const diskDecId = diskPending?.decisionId || null;

  if (sealPending?.awaitingTurnYield === true) {
    if (!diskPending || diskDecId !== sealDecId || diskPending.awaitingTurnYield !== true) {
      throw makeError(
        'SELF_APPROVAL_SAME_TURN_BLOCKED',
        `Direct disk tampering of pendingUserDecision ("${sealDecId}") detected before Stop-hook prompt handoff! Present "${DECISION_BRIEF_REL_PATH}" and end your turn before running governance commands.`
      );
    }
  }

  if (diskDecId !== sealDecId) {
    throw makeError(
      'DECISION_GOVERNANCE_TAMPERED',
      `On-disk project.json pendingUserDecision ("${diskDecId}") diverges from external TCB seal ("${sealDecId}").`
    );
  }

  const sealMode = seal.interactionMode || 'autonomous';
  const diskMode = project.interactionMode || 'autonomous';
  if (typeof seal.interactionMode === 'string' && diskMode !== sealMode) {
    throw makeError(
      'DECISION_GOVERNANCE_TAMPERED',
      `On-disk project.json interactionMode ("${diskMode}") diverges from external TCB seal ("${sealMode}").`
    );
  }

  if (seal.kickoffRequired === true && seal.kickoffApproved === false && project.kickoffApproved === true) {
    throw makeError(
      'DECISION_GOVERNANCE_TAMPERED',
      'On-disk project.json kickoffApproved was flipped to true outside "kickoff approve".'
    );
  }

  if (Array.isArray(seal.approvedDecisionTokens)) {
    const sealTokensJson = JSON.stringify(seal.approvedDecisionTokens);
    const diskTokensJson = JSON.stringify(Array.isArray(project.approvedDecisionTokens) ? project.approvedDecisionTokens : []);
    if (diskTokensJson !== sealTokensJson) {
      throw makeError(
        'DECISION_TOKEN_TAMPERED',
        'On-disk project.json approvedDecisionTokens diverge from external TCB seal.'
      );
    }
  }
}

/**
 * Updates ONLY `projectSha256` + `updatedAt` on an existing `decisionSeal` after verifying
 * that none of the decision governance fields were tampered on disk (`F10`).
 */
export function refreshDecisionSealProjectHashOnly(canonicalRoot, project, slug = pluginSlug()) {
  if (!isPlainObject(project)) return null;
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const existing = readDecisionGovernanceSeal(resolvedMain, slug);
  if (!isPlainObject(existing)) return null;
  assertProjectMatchesDecisionSeal(resolvedMain, project, slug);
  const projFile = path.join(resolvedMain, `.${slug}`, 'project.json');
  const updatedSeal = {
    ...existing,
    projectSha256: computeFileSha256OrNull(projFile),
    updatedAt: new Date().toISOString(),
  };
  try {
    atomicWriteJson(decisionSealFilePath(resolvedMain, slug), updatedSeal);
  } catch (err) {
    if (err && err.code && !['EACCES', 'EROFS', 'EPERM'].includes(err.code)) {
      throw err;
    }
  }
  return updatedSeal;
}

function extractBoardMentions(text) {
  if (typeof text !== 'string' || !text) return [];
  const found = new Set();
  const re = /(?:^|[^a-zA-Z0-9._-])@([a-z0-9][a-z0-9_-]{0,23})\b/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    found.add(m[1].toLowerCase());
  }
  return [...found];
}

function decisionMessageWakesWorker(msg, workerName, groupPrefix = null) {
  if (!isPlainObject(msg)) return false;
  const target = String(workerName || '').toLowerCase();
  if (!target || String(msg.agent || '').toLowerCase() === target) return false;
  const mentions = Array.isArray(msg.mentions)
    ? msg.mentions.map((x) => String(x).toLowerCase())
    : extractBoardMentions(msg.text);
  if (mentions.includes(target) || mentions.includes('all')) return true;
  if (groupPrefix && mentions.includes(String(groupPrefix).toLowerCase())) return true;
  const shardBase = baseShardRole(target);
  if (shardBase && shardBase !== target && mentions.includes(shardBase)) return true;
  return false;
}

export function touchBoardWakeupSeq(canonicalRoot, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const boardDir = path.join(resolvedMain, `.${slug}`, 'board');
  if (!fs.existsSync(boardDir)) return false;
  try {
    const lst = fs.lstatSync(boardDir);
    if (lst.isSymbolicLink() || !lst.isDirectory()) return false;
    const metaPath = path.join(boardDir, 'meta.json');
    let seqHint = Date.now();
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        seqHint = `${Number(meta?.headSeq || 0)}:${Date.now()}`;
      } catch {
        seqHint = Date.now();
      }
    }
    fs.writeFileSync(path.join(boardDir, 'wakeup.seq'), `${seqHint}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function nudgeSwarmBoardOnGovernanceUnlock(canonicalRoot, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  const touched = touchBoardWakeupSeq(resolvedMain, slug);
  if (!touched) return false;
  if (process.env.EUREKA_DISABLE_DETACHED_REACTOR === '1') return true;

  const boardDir = path.join(resolvedMain, `.${slug}`, 'board');
  const rosterFile = path.join(boardDir, 'roster.json');
  const messagesFile = path.join(boardDir, 'messages.jsonl');
  if (!fs.existsSync(rosterFile) || !fs.existsSync(messagesFile)) return true;

  let hasPendingCliWork = false;
  try {
    const roster = JSON.parse(fs.readFileSync(rosterFile, 'utf8'));
    const members = isPlainObject(roster?.members) ? roster.members : {};
    const parsedMsgs = [];
    for (const line of fs.readFileSync(messagesFile, 'utf8').trim().split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const m = JSON.parse(trimmed);
        if (isPlainObject(m)) parsedMsgs.push(m);
      } catch {
        /* skip malformed line */
      }
    }
    hasPendingCliWork = Object.entries(members).some(([wName, m]) => {
      if (FORBIDDEN_OBJECT_KEYS.has(wName) || !isPlainObject(m)) return false;
      if (m.executionMode !== 'cli' || m.state !== 'waiting') return false;
      const since = Number(m.lastReadSeq || 0);
      return parsedMsgs.some(
        (msg) => Number(msg.seq || 0) > since && decisionMessageWakesWorker(msg, wName, m.groupPrefix)
      );
    });
  } catch {
    hasPendingCliWork = false;
  }
  if (!hasPendingCliWork) return true;

  const daemonFile = path.join(boardDir, 'daemon.json');
  if (fs.existsSync(daemonFile)) {
    try {
      const info = JSON.parse(fs.readFileSync(daemonFile, 'utf8'));
      if (info?.pid && isPidAlive(info.pid)) {
        return true;
      }
    } catch {
      /* stale daemon.json */
    }
  }

  const mcpScript = path.join(import.meta.dirname, 'swarm-mcp-server.mjs');
  if (!fs.existsSync(mcpScript)) return true;
  try {
    const child = spawn(process.execPath, [mcpScript, 'daemon', '--cwd', resolvedMain], {
      cwd: os.tmpdir(),
      env: process.env,
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    /* caller or MCP server will drain in-process */
  }
  return true;
}

function activeCliWorkersLeaseDir() {
  return path.join(stateRoot(), 'guards', 'active-cli-workers');
}

export function registerActiveCliWorkerLease({
  pid,
  workerName,
  mainRoot,
  cwd = '',
  tokenSha256 = '',
  slug = pluginSlug(),
} = {}) {
  const numPid = Number(pid);
  if (!Number.isInteger(numPid) || numPid <= 1) return null;
  const dir = activeCliWorkersLeaseDir();
  const dirSt = safeLstat(dir);
  if (dirSt && dirSt.isSymbolicLink()) return null;
  fs.mkdirSync(dir, { recursive: true });
  const leasePath = path.join(dir, `${numPid}.json`);
  const cleanTokenSha =
    typeof tokenSha256 === 'string' && /^[0-9a-f]{64}$/i.test(tokenSha256.trim())
      ? tokenSha256.trim().toLowerCase()
      : null;
  atomicWriteJson(leasePath, {
    pid: numPid,
    name: String(workerName || 'cli-worker'),
    mainRoot: mainRoot ? path.resolve(mainRoot) : '',
    cwd: cwd ? path.resolve(cwd) : '',
    tokenSha256: cleanTokenSha,
    slug: String(slug || 'eureka-research-swarm'),
    startedAt: new Date().toISOString(),
  });
  return leasePath;
}

export function unregisterActiveCliWorkerLease(pid) {
  const numPid = Number(pid);
  if (!Number.isInteger(numPid) || numPid <= 1) return;
  const leasePath = path.join(activeCliWorkersLeaseDir(), `${numPid}.json`);
  try {
    if (fs.existsSync(leasePath)) {
      fs.rmSync(leasePath, { force: true });
    }
  } catch (err) {
    if (err && !['ENOENT', 'EPERM', 'EBUSY'].includes(err.code)) {
      throw err;
    }
  }
}

function listWorkingMembersInRosterRoot(resolvedMain, slug) {
  if (!resolvedMain) return [];
  const rosterFile = path.join(resolvedMain, `.${slug}`, 'board', 'roster.json');
  const st = safeLstat(rosterFile);
  if (!st || st.isSymbolicLink() || !st.isFile()) return [];
  try {
    const roster = JSON.parse(fs.readFileSync(rosterFile, 'utf8'));
    const members = isPlainObject(roster?.members) ? roster.members : null;
    if (!members) return [];
    const out = [];
    for (const [wName, m] of Object.entries(members)) {
      if (FORBIDDEN_OBJECT_KEYS.has(wName) || !isPlainObject(m)) continue;
      if (m.executionMode === 'cli' && m.state === 'working' && m.pid && isPidAlive(m.pid)) {
        out.push({ name: wName, pid: Number(m.pid), mainRoot: resolvedMain, tokenSha256: null });
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function listActiveWorkingCliWorkers(cwdOrRoot = process.cwd(), slug = pluginSlug()) {
  const normKey = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const callerMain = resolveCanonicalSafe(cwdOrRoot, slug);
  const callerCtrlSt = safeLstat(path.join(callerMain, `.${slug}`));
  const callerHasOwnProject = Boolean(callerCtrlSt && !callerCtrlSt.isSymbolicLink() && callerCtrlSt.isDirectory());

  const candidateRoots = [];
  const seenRoots = new Set();
  for (const rawCand of [
    cwdOrRoot,
    process.env.EUREKA_SWARM_MAIN_ROOT,
    process.env.EUREKA_SWARM_CWD,
    process.cwd(),
  ]) {
    if (typeof rawCand !== 'string' || !rawCand.trim()) continue;
    const resolvedCand = resolveCanonicalSafe(rawCand.trim(), slug);
    const k = normKey(resolvedCand);
    if (!seenRoots.has(k)) {
      seenRoots.add(k);
      candidateRoots.push(resolvedCand);
    }
  }

  const byPid = new Map();
  for (const candRoot of candidateRoots) {
    if (callerHasOwnProject && normKey(candRoot) !== normKey(callerMain)) continue;
    for (const hit of listWorkingMembersInRosterRoot(candRoot, slug)) {
      byPid.set(hit.pid, hit);
    }
  }

  // Merge external TCB active CLI worker PID leases (`<stateRoot()>/guards/active-cli-workers/<pid>.json`)
  const leaseDir = activeCliWorkersLeaseDir();
  const leaseDirSt = safeLstat(leaseDir);
  if (leaseDirSt && !leaseDirSt.isSymbolicLink() && leaseDirSt.isDirectory()) {
    let entries = [];
    try {
      entries = fs.readdirSync(leaseDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const ent of entries) {
      if (ent.isSymbolicLink() || !ent.isFile() || !ent.name.endsWith('.json')) continue;
      const leaseFile = path.join(leaseDir, ent.name);
      try {
        const lease = JSON.parse(fs.readFileSync(leaseFile, 'utf8'));
        const lPid = Number(lease?.pid);
        if (!Number.isInteger(lPid) || lPid <= 1 || !isPidAlive(lPid)) {
          unregisterActiveCliWorkerLease(lPid || Number.parseInt(ent.name, 10));
          continue;
        }
        if (lease?.slug && String(lease.slug) !== slug) continue;
        const leaseMain = typeof lease?.mainRoot === 'string' && lease.mainRoot ? path.resolve(lease.mainRoot) : '';
        if (callerHasOwnProject && leaseMain && normKey(leaseMain) !== normKey(callerMain)) {
          continue;
        }
        if (leaseMain) {
          const rosterFile = path.join(leaseMain, `.${slug}`, 'board', 'roster.json');
          const rSt = safeLstat(rosterFile);
          if (rSt && !rSt.isSymbolicLink() && rSt.isFile()) {
            const roster = JSON.parse(fs.readFileSync(rosterFile, 'utf8'));
            const m = isPlainObject(roster?.members) ? safeOwnGet(roster.members, String(lease.name || '')) : null;
            if (isPlainObject(m) && m.state !== 'working') {
              unregisterActiveCliWorkerLease(lPid);
              byPid.delete(lPid);
              continue;
            }
          }
        }
        const tokSha =
          typeof lease?.tokenSha256 === 'string' && /^[0-9a-f]{64}$/i.test(lease.tokenSha256)
            ? lease.tokenSha256.toLowerCase()
            : null;
        const existing = byPid.get(lPid);
        if (existing) {
          existing.tokenSha256 = tokSha || existing.tokenSha256 || null;
          if (!existing.mainRoot && leaseMain) existing.mainRoot = leaseMain;
        } else {
          byPid.set(lPid, {
            name: String(lease?.name || 'cli-worker'),
            pid: lPid,
            mainRoot: leaseMain,
            tokenSha256: tokSha,
          });
        }
      } catch {
        continue;
      }
    }
  }
  return [...byPid.values()];
}

export function resolveAuthenticatedCliWorkerLease(
  cwdOrRoot = process.cwd(),
  rawToken = process.env.EUREKA_SWARM_TURN_TOKEN,
  slug = pluginSlug()
) {
  if (typeof rawToken !== 'string' || !/^[0-9a-f]{32,128}$/i.test(rawToken.trim())) {
    return null;
  }
  const candBuf = Buffer.from(
    crypto.createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex'),
    'hex'
  );
  for (const w of listActiveWorkingCliWorkers(cwdOrRoot, slug)) {
    if (typeof w.tokenSha256 === 'string' && /^[0-9a-f]{64}$/i.test(w.tokenSha256)) {
      const targetBuf = Buffer.from(w.tokenSha256, 'hex');
      if (targetBuf.length === candBuf.length && crypto.timingSafeEqual(targetBuf, candBuf)) {
        return w;
      }
    }
  }
  return null;
}

export function findActiveWorkingCliWorker(cwdOrRoot = process.cwd(), slug = pluginSlug()) {
  const active = listActiveWorkingCliWorkers(cwdOrRoot, slug);
  return active.length > 0 ? { name: active[0].name, pid: active[0].pid } : null;
}

export function hasActiveWorkingCliWorker(cwdOrRoot = process.cwd(), slug = pluginSlug()) {
  return Boolean(findActiveWorkingCliWorker(cwdOrRoot, slug));
}

/**
 * Blocks any background CLI worker (`EUREKA_SWARM_WORKER_MODE === 'cli'`), worker role (`EUREKA_SWARM_ROLE`),
 * isolated worker git-worktree (`cwd` OR `process.cwd()`), or active mid-turn CLI worker subprocess
 * (stripping `EUREKA_SWARM_*` env vars) from running governance approvals (`decision approve`, `decision policy`, `kickoff approve`).
 */
export function assertCoordinatorGovernanceAuthority(cwd = process.cwd(), slug = pluginSlug()) {
  const workerMode = String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase();
  if (workerMode === 'cli') {
    throw makeError(
      'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL',
      'Background CLI swarm workers cannot approve user decisions, approve kickoff, or switch interaction policy. Report to @coordinator and let the user decide.'
    );
  }
  const rawRole = String(process.env.EUREKA_SWARM_ROLE || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (rawRole && rawRole !== 'coordinator' && rawRole !== 'orchestrator' && rawRole !== 'user-liaison') {
    throw makeError(
      'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL',
      `Worker role "@${rawRole}" is forbidden from approving user decisions, approving kickoff, or changing interaction policy.`
    );
  }
  const wt = readWorktreeLink(path.resolve(cwd), slug);
  if (wt.isWorktree) {
    throw makeError(
      'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL',
      `Isolated worker worktree ("@${wt.worker}") cannot execute user governance approvals.`
    );
  }
  const procWt = readWorktreeLink(path.resolve(process.cwd()), slug);
  if (procWt.isWorktree) {
    throw makeError(
      'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL',
      `Subprocess invoked from isolated worker worktree ("@${procWt.worker}") cannot execute user governance approvals.`
    );
  }
  const activeWorker = findActiveWorkingCliWorker(wt.mainRoot, slug);
  if (activeWorker) {
    throw makeError(
      'FORBIDDEN_WORKER_GOVERNANCE_APPROVAL',
      `Governance approval rejected while background CLI worker "@${activeWorker.name}" (pid=${activeWorker.pid}) is actively executing a turn.`
    );
  }
}

export function isKickoffApprovalPending(project) {
  return Boolean(isPlainObject(project) && project.kickoffRequired === true && project.kickoffApproved !== true);
}

export function isUserDecisionPending(project) {
  return Boolean(isPlainObject(project) && isPlainObject(project.pendingUserDecision));
}

/**
 * Unified 3-Stage Governance Gate:
 *   Stage 1: `isKickoffApprovalPending`             -> `KICKOFF_APPROVAL_REQUIRED` (100% backward-compatible with T94/T100/T106)
 *   Stage 2: `isUserDecisionPending`                -> `USER_DECISION_REQUIRED`
 *   Stage 3: `isPlainObject(pendingRetroApproval)`  -> `RETRO_APPROVAL_REQUIRED`
 */
export function assertUserGovernanceClear(resolvedCwd, slug = pluginSlug()) {
  const projState = readProjectConfig(path.resolve(resolvedCwd), slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  if (projState.exists && isKickoffApprovalPending(projState.project)) {
    throw makeError(
      'KICKOFF_APPROVAL_REQUIRED',
      'Phase 0 kickoff brief ("work/PORTFOLIO.md") has not been approved yet. Present work/PORTFOLIO.md to the user and run "research-ledger-cli.mjs kickoff approve" before starting heavy compute, locking baselines, or recording rounds.'
    );
  }
  if (projState.exists && isUserDecisionPending(projState.project)) {
    const pending = projState.project.pendingUserDecision;
    const msg = `Unplanned change "${pending.decisionId}" (${pending.kind}: ${pending.title}) requires user confirmation. Present "${DECISION_BRIEF_REL_PATH}" to the user, yield the turn, and run "research-ledger-cli.mjs decision approve --cwd <dir> --choice <A|B|C|custom>".`;
    throw makeError('USER_DECISION_REQUIRED', msg, {
      decisionId: pending.decisionId,
      pendingUserDecision: pending,
      briefPath: DECISION_BRIEF_REL_PATH,
      details: {
        ok: false,
        code: 'USER_DECISION_REQUIRED',
        decisionId: pending.decisionId,
        kind: pending.kind,
        briefPath: DECISION_BRIEF_REL_PATH,
        pendingUserDecision: pending,
        error: `USER_DECISION_REQUIRED: ${msg}`,
      },
    });
  }
  if (projState.exists && isPlainObject(projState.project?.pendingRetroApproval)) {
    const pendingRetro = projState.project.pendingRetroApproval;
    const reportPath =
      typeof pendingRetro.reportPath === 'string' && pendingRetro.reportPath.trim()
        ? pendingRetro.reportPath.trim()
        : 'work/plan/RETRO_REPORT.md';
    const msg = `Experience curation proposal "${pendingRetro.retroId}" requires user confirmation. Present "${reportPath}" to the user, yield the turn, and run "research-ledger-cli.mjs retro apply --cwd <dir> --choice <A|B|C>".`;
    throw makeError('RETRO_APPROVAL_REQUIRED', msg, {
      retroId: pendingRetro.retroId,
      pendingRetroApproval: pendingRetro,
      reportPath,
      details: {
        ok: false,
        code: 'RETRO_APPROVAL_REQUIRED',
        retroId: pendingRetro.retroId,
        reportPath,
        pendingRetroApproval: pendingRetro,
        error: `RETRO_APPROVAL_REQUIRED: ${msg}`,
      },
    });
  }
  return projState;
}

export function readDecisionHistory(cwd = process.cwd(), slug = pluginSlug()) {
  const decPath = decisionsFilePath(cwd, slug);
  const st = safeLstat(decPath);
  if (!st) return [];
  if (st.isSymbolicLink() || !st.isFile()) {
    throw makeError('CORRUPT_DECISIONS_JSONL', `decisions.jsonl ("${decPath}") cannot be a symbolic link or non-file.`);
  }
  const raw = fs.readFileSync(decPath, 'utf8').trim();
  if (!raw) return [];
  const entries = [];
  for (const [idx, line] of raw.split(/\r?\n/).entries()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!isPlainObject(parsed)) throw new Error('Entry must be a JSON object');
      entries.push(sanitizePlainManifest(parsed));
    } catch (err) {
      throw makeError(
        'CORRUPT_DECISIONS_JSONL',
        `Corrupt JSONL in "${decPath}" line ${idx + 1}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  return entries;
}

function appendDecisionRecord(canonicalRoot, record, slug = pluginSlug()) {
  const decPath = path.join(path.resolve(canonicalRoot), `.${slug}`, 'memory', 'decisions.jsonl');
  const dirPath = path.dirname(decPath);
  const dirSt = safeLstat(dirPath);
  if (dirSt && dirSt.isSymbolicLink()) {
    throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `Memory directory "${dirPath}" cannot be a symbolic link.`);
  }
  const fileSt = safeLstat(decPath);
  if (fileSt && (fileSt.isSymbolicLink() || !fileSt.isFile())) {
    throw makeError('CORRUPT_DECISIONS_JSONL', `decisions.jsonl ("${decPath}") cannot be a symbolic link or non-file.`);
  }
  fs.mkdirSync(dirPath, { recursive: true });
  const cleanRecord = sanitizePlainManifest(record);
  fs.appendFileSync(decPath, JSON.stringify(cleanRecord) + '\n', 'utf8');
  return cleanRecord;
}

function allocateNextDecisionId(history, project) {
  const usedIds = new Set();
  for (const item of history) {
    if (typeof item.decisionId === 'string' && item.decisionId) {
      usedIds.add(item.decisionId.toUpperCase());
    }
  }
  if (isPlainObject(project?.pendingUserDecision) && typeof project.pendingUserDecision.decisionId === 'string') {
    usedIds.add(project.pendingUserDecision.decisionId.toUpperCase());
  }
  if (Array.isArray(project?.approvedDecisionTokens)) {
    for (const tok of project.approvedDecisionTokens) {
      if (isPlainObject(tok) && typeof tok.decisionId === 'string') {
        usedIds.add(tok.decisionId.toUpperCase());
      }
    }
  }
  let seq = 1;
  while (usedIds.has(`DEC-${String(seq).padStart(3, '0')}`)) {
    seq += 1;
  }
  return `DEC-${String(seq).padStart(3, '0')}`;
}

function assertNoSymlinkAncestorsUnderRoot(rootAbs, targetDirAbs) {
  const resolvedRoot = path.resolve(rootAbs);
  const resolvedTarget = path.resolve(targetDirAbs);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel === '.') return;
  let cur = resolvedRoot;
  for (const seg of rel.split(path.sep)) {
    if (!seg || seg === '.') continue;
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (st && st.isSymbolicLink()) {
      throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `"${cur}" cannot be a symbolic link.`);
    }
  }
}

function normalizeSafeEvidenceRefs(canonicalRoot, localCwd, rawRefs) {
  let list = [];
  if (Array.isArray(rawRefs)) {
    list = rawRefs.map((x) => String(x ?? '').trim()).filter(Boolean);
  } else if (typeof rawRefs === 'string' && rawRefs.trim()) {
    const trimmed = rawRefs.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list = parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
      } catch {
        list = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
      }
    } else {
      list = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }

  const out = [];
  const resolvedMain = path.resolve(canonicalRoot);
  const resolvedLocal = path.resolve(localCwd || canonicalRoot);
  const realMain = resolveDeepestRealPath(resolvedMain);
  const realLocal = resolveDeepestRealPath(resolvedLocal);

  for (const ref of list) {
    if (ref.includes('\0') || /^(?:\\\\|\/\/)/.test(ref) || hasWindowsAdsStream(ref)) {
      throw makeError('OUTSIDE_WORKSPACE_PATH', `Invalid evidence reference "${ref}".`);
    }
    let relPosix = '';
    for (const anchor of [realLocal, realMain]) {
      const candAbs = path.resolve(anchor, ref);
      const realTarget = resolveDeepestRealPath(candAbs);
      const rel = path.relative(anchor, realTarget);
      if (
        rel &&
        rel !== '.' &&
        rel !== '..' &&
        !rel.startsWith(`..${path.sep}`) &&
        !rel.startsWith('../') &&
        !path.isAbsolute(rel) &&
        !/^[a-zA-Z]:/.test(rel)
      ) {
        const candidateRel = rel.replace(/\\/g, '/').replace(/\/+$/g, '');
        if (candidateRel.toLowerCase().startsWith('work/')) {
          relPosix = candidateRel;
          break;
        }
      }
    }
    if (!relPosix) {
      throw makeError('OUTSIDE_WORKSPACE_PATH', `Evidence reference "${ref}" must reside strictly under "work/".`);
    }
    if (resolvedLocal !== resolvedMain) {
      const srcAbs = path.join(resolvedLocal, ...relPosix.split('/'));
      const dstAbs = path.join(resolvedMain, ...relPosix.split('/'));
      const srcSt = safeLstat(srcAbs);
      if (srcSt && !srcSt.isSymbolicLink() && srcSt.isFile() && srcSt.size <= 16 * 1024 * 1024 && !safeLstat(dstAbs)) {
        assertNoSymlinkAncestorsUnderRoot(resolvedLocal, path.dirname(srcAbs));
        assertNoSymlinkAncestorsUnderRoot(resolvedMain, path.dirname(dstAbs));
        fs.mkdirSync(path.dirname(dstAbs), { recursive: true });
        fs.copyFileSync(srcAbs, dstAbs);
      }
    }
    if (!out.includes(relPosix)) out.push(relPosix);
  }
  return out;
}

function buildDefaultOptionsForKind(kind, context = {}) {
  const nextTopic = context?.candidateNextTopicId ? ` ${context.candidateNextTopicId}` : '';
  const roleLabel = context?.targetSlug ? ` @${context.targetSlug}` : '';
  switch (kind) {
    case 'TACTICAL_PIVOT':
      return [
        {
          key: 'A',
          label: '在当前课题内做纵向方法自迭代：转向实测新定位的瓶颈位点，结合最优分支与互补供体推进下一轮（收益：直击真实病根且不断血缘；代价：放弃旧局部设想）',
        },
        {
          key: 'B',
          label: '暂不改道，按原定方法再补做一轮严格受控对比实验（收益：延续原路线；代价：可能多消耗一轮算力）',
        },
        {
          key: 'C',
          label: '停止当前课题方法修补，直接切换备选课题或整理阶段性结论（收益：快速止损；代价：当前切口不再深挖）',
        },
      ];
    case 'TOPIC_SWITCH':
      return [
        {
          key: 'A',
          label: `封存当前课题并切换至备选课题${nextTopic}，直接复用共享评测底座与开源基线（收益：零重复基线成本；代价：换新切口从头演进）`,
        },
        {
          key: 'B',
          label:
            context?.alreadyConcluded === true
              ? `切换至备选课题${nextTopic}，但重新独立校准基线与评测范围（收益：基线更贴合新题；代价：额外一轮校准开销）`
              : '暂不切题，留在当前课题换用未尝试的正交机制层或互补分支融合再深挖一轮方法自迭代（收益：充分挖透纵向潜力；代价：多投入一轮预算）',
        },
        {
          key: 'C',
          label: '不再开启备选课题，直接基于现有实测负结果与失效边界整理交付论文素材包（收益：立刻收官；代价：以严谨负结果结题）',
        },
      ];
    case 'PARADIGM_ESCAPE':
      return [
        {
          key: 'A',
          label: `主攻顶刊顶会异构新架构${nextTopic}：隔离旧共享模块骨架，仅复用公平考卷与基线裁判，按近两三年顶刊异构计算流派重铸主体架构（利：理论与工程上限高；弊：需重写核心计算图）`,
        },
        {
          key: 'B',
          label: `主攻白纸归零从零设计新架构${nextTopic}：完全屏蔽旧框架槽位，仅围绕问题输入输出与实测瓶颈从第一性原理推导端到端新计算图（利：彻底摆脱路径依赖；弊：需完整三课题宽容孵化）`,
        },
        {
          key: 'C',
          label: `双引擎同轮并行打擂（推荐）：在新世代首课题中同时开设顶刊异构分支与白纸从零设计分支同台实测竞速，用真实跑分择优进入三课题孵化周期（利：不赌单一路径；弊：首轮并行跑两分支）`,
        },
      ];
    case 'PRUNING_CHAMPION_SELECTION': {
      const recLabel = safeOwnGet(context, 'recommendedBranchLabel') ? `（${singleCleanLine(safeOwnGet(context, 'recommendedBranchLabel'), 56)}）` : '';
      const peakLabel = safeOwnGet(context, 'peakBranchLabel') ? `（${singleCleanLine(safeOwnGet(context, 'peakBranchLabel'), 56)}）` : '';
      return [
        {
          key: 'A',
          label: `采纳帕累托最优精简主分支${recLabel}作为论文最终定型方案，剔除负累赘与微弱冗余组件后再跑多随机种子主实验与多变体消融（收益：每个保留组件均有坚实正贡献，零子集反超返工风险，故事更干净）`,
        },
        {
          key: 'B',
          label: `采纳原始最高分分支${peakLabel}推进正式实验（收益：保留微弱边缘增益冲击榜单最高分；代价：增加模块与调参复杂度）`,
        },
        {
          key: 'C',
          label: '维持剪枝前完整分支不变，直接进入多随机种子与消融验证（收益：不改动既有结构；代价：若含冗余零件可能在消融表中暴露零增益）',
        },
      ];
    }
    case 'STRATEGIC_REFRAME':
      return [
        {
          key: 'A',
          label: '暂停当前算力消耗，切换至无泄漏的干净基准数据或修正后的问题设定（收益：根基扎实可发论文；代价：需重锁数据基线）',
        },
        {
          key: 'B',
          label: '缩小问题范围，在已剔除污染样本的子集上重跑基线并继续（收益：保留部分前期工作；代价：样本规模缩减）',
        },
        {
          key: 'C',
          label: '终止原课题实验，直接将本次发现的基准集缺陷与审计证据整理成评测洞察报告（收益：零额外算力浪费；代价：转为基准审计结论）',
        },
      ];
    case 'NOVELTY_COLLISION':
      return [
        {
          key: 'A',
          label: '将新检出的高相关开源方法增补进对比基线，并在正交作用位置做差异化改进（收益：查重安全且对比充分；代价：增加基线校准）',
        },
        {
          key: 'B',
          label: '直接放弃撞车切口，切换到无重叠的备选课题方向（收益：彻底避开撞车风险；代价：放弃当前草稿机制）',
        },
        {
          key: 'C',
          label: '聚焦现有方法在极端长尾/资源受限场景下的失效边界做针对性突破（收益：切口更聚焦；代价：适用范围收窄）',
        },
      ];
    case 'PROTOCOL_CHANGE':
      return [
        {
          key: 'A',
          label: '批准启动评测纠偏轮，修正指标/计时口径并在新口径下统一对比（收益：消除评测失真；代价：新旧口径结果需分段展示）',
        },
        {
          key: 'B',
          label: '保持原定评测协议不变，仅将新口径作为辅助诊断参考（收益：全轮次历史分数完全连贯；代价：主指标保留原局限）',
        },
        {
          key: 'C',
          label: '暂停后续搜索轮，先由你指定明确的自定义评测标准后再继续（收益：完全贴合你的目标口径；代价：需补充口径要求）',
        },
      ];
    case 'BASELINE_SUBSTITUTION':
      return [
        {
          key: 'A',
          label: '批准采用跑通冒烟的同档官方开源替补基线并锁定裁判底座（收益：对比真实可复现；代价：替换了原定故障仓库）',
        },
        {
          key: 'B',
          label: '继续投入排障预算修复原定开源仓库的环境与依赖（收益：保留原定基线名；代价：可能消耗较多排障时间）',
        },
        {
          key: 'C',
          label: '暂缓锁定基线，改用你指定的其他开源仓库地址或本地代码作为对比基准（收益：由你指定权威参照；代价：需提供仓库信息）',
        },
      ];
    case 'UNPLANNED_ROLE_FORGE':
      return [
        {
          key: 'A',
          label: `批准按沙箱隔离规范临时铸造特种角色${roleLabel}并纳入独立评审（收益：补齐专业工具链；代价：增加一名专项成员开销）`,
        },
        {
          key: 'B',
          label: '不新增特种角色，交由现有内置实验员或框架开发角色完成该任务（收益：团队更精简；代价：不使用独立扩展沙箱）',
        },
        {
          key: 'C',
          label: '跳过该可选扩展环节，聚焦主线实验指标与核心论文产物（收益：节省时间与额度；代价：省略该附加模块）',
        },
      ];
    case 'BUDGET_ESCALATION':
      return [
        {
          key: 'A',
          label: '继续利用剩余 20% 预算完成最优方案的关键消融与多随机种子收尾验证（收益：证据链完整；代价：接近预算上限）',
        },
        {
          key: 'B',
          label: '立即停止新实验探索，直接基于当前已拿到的最优实测结果合成最终交付包（收益：零超支风险；代价：省略剩余附加实验）',
        },
        {
          key: 'C',
          label: '由你指定上调预算上限或聚焦单一最关键实验后再继续（收益：按需精准投入；代价：需确认新额度预期）',
        },
      ];
    case 'STRIKE_ESCALATION':
      return [
        {
          key: 'A',
          label: '立即剪枝放弃该连续报错分支，将算力集中到已跑通的健康分支继续推进（收益：止损不死磕；代价：舍弃该故障实现）',
        },
        {
          key: 'B',
          label: '简化该模块实现，退回最小可运行改动再做最后一次干净验证（收益：保留核心想法；代价：再花一次最小冒烟）',
        },
        {
          key: 'C',
          label: '切换作用位置或转入备选课题方向（收益：跳出工程泥潭；代价：调整当前探索切口）',
        },
      ];
    case 'CUSTOM_DEVIATION':
    default:
      return [
        {
          key: 'A',
          label: '批准按实测反馈调整当前执行方案并继续推进（收益：贴合最新实测证据；代价：偏离初始草稿设想）',
        },
        {
          key: 'B',
          label: '维持原定计划不变，在原框架内继续验证（收益：保持最初路线一致；代价：可能受限于当前实测阻力）',
        },
        {
          key: 'C',
          label: '暂停当前动作，按你回复的自定义新思路执行（收益：100% 按你的意图定制；代价：等待你的新指令）',
        },
      ];
  }
}

export function normalizeDecisionOptions(rawOptions, kind, recommended = 'A', context = {}) {
  const normRec = ['A', 'B', 'C'].includes(String(recommended || 'A').trim().toUpperCase())
    ? String(recommended || 'A').trim().toUpperCase()
    : 'A';

  let parsed = null;
  if (Array.isArray(rawOptions) && rawOptions.length > 0) {
    parsed = rawOptions;
  } else if (typeof rawOptions === 'string' && rawOptions.trim()) {
    const trimmed = rawOptions.trim();
    if (trimmed.startsWith('[')) {
      try {
        const j = JSON.parse(trimmed);
        if (!Array.isArray(j)) {
          throw makeError('INVALID_DECISION_OPTIONS', '--options JSON must be an array.');
        }
        parsed = j;
      } catch (err) {
        if (err?.code === 'INVALID_DECISION_OPTIONS') throw err;
        throw makeError(
          'INVALID_DECISION_OPTIONS',
          `Failed to parse --options JSON: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    } else {
      parsed = trimmed
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  const keys = ['A', 'B', 'C'];
  const defaults = buildDefaultOptionsForKind(kind, context);
  const items = [];

  if (!parsed || parsed.length === 0) {
    for (const d of defaults) {
      items.push({
        key: d.key,
        label: singleCleanLine(d.label, 180),
        recommended: d.key === normRec,
      });
    }
    return { options: items, recommended: normRec };
  }

  for (let i = 0; i < Math.min(parsed.length, 3); i++) {
    const entry = parsed[i];
    const fallbackKey = keys[i] || String.fromCharCode(65 + i);
    if (typeof entry === 'string') {
      const stripped = entry.replace(/^(?:方案\s*[ABC]|Option\s*[ABC]|[ABC])\s*(?:[（(]推荐[)）])?\s*[:：.-]\s*/i, '');
      const cleanLabel = singleCleanLine(stripped || entry, 180);
      if (cleanLabel) {
        items.push({
          key: fallbackKey,
          label: cleanLabel,
          recommended: fallbackKey === normRec,
        });
      }
    } else if (isPlainObject(entry)) {
      const rawK = String(safeOwnGet(entry, 'key') || fallbackKey).trim().toUpperCase();
      const k = keys.includes(rawK) ? rawK : fallbackKey;
      const baseText =
        safeOwnGet(entry, 'label') ||
        safeOwnGet(entry, 'summary') ||
        safeOwnGet(entry, 'title') ||
        defaults[i]?.label ||
        '备选方案';
      const pros = safeOwnGet(entry, 'pros') ? singleCleanLine(safeOwnGet(entry, 'pros'), 70) : '';
      const cons = safeOwnGet(entry, 'cons') ? singleCleanLine(safeOwnGet(entry, 'cons'), 70) : '';
      const suffix =
        pros && cons ? `（利：${pros}；弊：${cons}）` : pros ? `（利：${pros}）` : cons ? `（弊：${cons}）` : '';
      items.push({
        key: k,
        label: singleCleanLine(`${baseText}${suffix}`, 180),
        ...(pros ? { pros } : {}),
        ...(cons ? { cons } : {}),
        recommended: k === normRec,
      });
    }
  }

  while (items.length < 3) {
    const d = defaults[items.length];
    items.push({
      key: d.key,
      label: singleCleanLine(d.label, 180),
      recommended: d.key === normRec,
    });
  }

  return { options: items, recommended: normRec };
}

export function renderDecisionBriefMd(decision) {
  const kindLabel = DECISION_KIND_LABELS[decision.kind] || '计划外变更确认';
  const titleText = singleCleanLine(decision.title || kindLabel, 90);
  const scopeParts = [];
  if (decision.topicId) scopeParts.push(`课题 \`${singleCleanLine(decision.topicId, 24)}\``);
  if (decision.roundId) scopeParts.push(`轮次 \`${singleCleanLine(decision.roundId, 16)}\``);
  const scopeStr = scopeParts.length > 0 ? scopeParts.join(' · ') : '全局工作区';
  const recKey = ['A', 'B', 'C'].includes(String(decision.recommended || 'A').toUpperCase())
    ? String(decision.recommended || 'A').toUpperCase()
    : 'A';

  const refs = Array.isArray(decision.evidenceRefs) ? decision.evidenceRefs.slice(0, 3) : [];
  const refsLine =
    refs.length > 0 ? `- **实测证据文件**：\`${refs.join('`, `')}\`` : null;

  const optionLines = [];
  for (const opt of decision.options.slice(0, 3)) {
    const k = String(opt.key || 'A').toUpperCase();
    const recBadge = k === recKey ? '（推荐）' : '';
    optionLines.push(`- **方案 ${k}${recBadge}**：${singleCleanLine(opt.label, 185)}`);
  }

  const lines = [
    `# 计划外变更决策卡（${decision.decisionId} · ${titleText}）`,
    '',
    `- **触发类型**：${kindLabel} ｜ **关联位置**：${scopeStr} ｜ **建议选项**：\`方案 ${recKey}\``,
    '',
    '## 1. 原定计划',
    `- ${singleCleanLine(decision.originalPlan, 210)}`,
    '',
    '## 2. 实测发生了什么',
    `- ${singleCleanLine(decision.empiricalFinding, 210)}`,
    ...(refsLine ? [refsLine] : []),
    '',
    '## 3. 可选方案与利弊',
    ...optionLines,
    '',
    '## 4. 请你拍板',
    '- 请直接回复 **`A` / `B` / `C`**，或直接输入你的自定义新想法。',
    '- 若希望后续常规战术改道由系统自动推进免打扰，可顺带回复：**“后面切低交互自动跑”**。',
  ];

  return lines.slice(0, DECISION_BRIEF_MAX_LINES).join('\n') + '\n';
}

function normalizeOptionalRoundToken(rawRound) {
  if (rawRound === undefined || rawRound === null || String(rawRound).trim() === '') return null;
  const rStr = String(rawRound).trim();
  const m = /^r?(\d{1,3})$/i.exec(rStr);
  if (m) {
    const n = Number(m[1]);
    return n === 0 ? 'R0' : `r${String(n).padStart(2, '0')}`;
  }
  return rStr;
}

function writeDecisionBriefToWorkspace(canonicalRoot, localCwd, markdown) {
  const targets = [path.resolve(canonicalRoot)];
  if (localCwd && path.resolve(localCwd) !== path.resolve(canonicalRoot)) {
    targets.push(path.resolve(localCwd));
  }
  for (const root of targets) {
    const planDir = path.join(root, 'work', 'plan');
    const workSt = safeLstat(path.join(root, 'work'));
    if (workSt && workSt.isSymbolicLink()) {
      throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `"${path.join(root, 'work')}" cannot be a symbolic link.`);
    }
    const planSt = safeLstat(planDir);
    if (planSt && planSt.isSymbolicLink()) {
      throw makeError('SYMLINK_FORBIDDEN_IN_WORKSPACE', `"${planDir}" cannot be a symbolic link.`);
    }
    fs.mkdirSync(planDir, { recursive: true });
    const briefAbs = path.join(planDir, 'DECISION_BRIEF.md');
    const briefSt = safeLstat(briefAbs);
    if (briefSt && (briefSt.isSymbolicLink() || !briefSt.isFile())) {
      throw makeError(
        'SYMLINK_FORBIDDEN_IN_WORKSPACE',
        `"${briefAbs}" cannot be a symbolic link or non-file.`
      );
    }
    if (briefSt) {
      try {
        fs.chmodSync(briefAbs, 0o666);
      } catch {
        /* ignore */
      }
    }
    const tmp = `${briefAbs}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
    fs.writeFileSync(tmp, markdown, 'utf8');
    try {
      try {
        fs.renameSync(tmp, briefAbs);
      } catch {
        const curSt = safeLstat(briefAbs);
        if (curSt && (curSt.isSymbolicLink() || !curSt.isFile())) {
          throw makeError(
            'SYMLINK_FORBIDDEN_IN_WORKSPACE',
            `"${briefAbs}" cannot be a symbolic link or non-file.`
          );
        }
        if (curSt) {
          try {
            fs.chmodSync(briefAbs, 0o666);
          } catch {
            /* ignore */
          }
        }
        fs.copyFileSync(tmp, briefAbs);
      }
    } finally {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        /* ignore */
      }
    }
  }
}

function doesDecisionTokenMatchScope(
  tok,
  { kind, topicId = null, roundId = null, targetSlug = null } = {}
) {
  if (!isPlainObject(tok) || tok.consumed === true) return false;
  const normKind = String(kind || '').trim().toUpperCase();
  if (!normKind || tok.kind !== normKind) return false;

  const normTopic =
    topicId !== undefined && topicId !== null && String(topicId).trim() !== '' ? String(topicId).trim() : null;
  const tokTopic =
    tok.topicId !== undefined && tok.topicId !== null && String(tok.topicId).trim() !== ''
      ? String(tok.topicId).trim()
      : null;
  if (tokTopic !== normTopic) return false;

  const normRound = normalizeOptionalRoundToken(roundId);
  if (normRound !== null) {
    const tokRound = normalizeOptionalRoundToken(tok.roundId);
    if (tokRound !== normRound) return false;
  }

  const normSlug =
    targetSlug !== undefined && targetSlug !== null && String(targetSlug).trim() !== ''
      ? String(targetSlug).trim().toLowerCase()
      : null;
  const tokSlug =
    typeof tok.targetSlug === 'string' && tok.targetSlug.trim() ? tok.targetSlug.trim().toLowerCase() : null;
  if (normKind === 'UNPLANNED_ROLE_FORGE' || normSlug !== null) {
    if (!normSlug || !tokSlug || tokSlug === '*' || tokSlug !== normSlug) {
      return false;
    }
  }
  return true;
}

export function findUnconsumedDecisionToken(
  project,
  { kind, topicId = null, roundId = null, targetSlug = null } = {}
) {
  if (!isPlainObject(project) || !Array.isArray(project.approvedDecisionTokens)) return null;
  for (const tok of project.approvedDecisionTokens) {
    if (doesDecisionTokenMatchScope(tok, { kind, topicId, roundId, targetSlug })) {
      return tok;
    }
  }
  return null;
}

export function consumeApprovedDecisionToken({
  cwd = process.cwd(),
  kind,
  topicId = null,
  roundId = null,
  targetSlug = null,
  slug = pluginSlug(),
} = {}) {
  const canonicalRoot = resolveCanonicalProjectRoot(cwd, slug);
  return withDecisionLock(canonicalRoot, slug, () => {
    const projState = readProjectConfig(canonicalRoot, slug);
    if (!projState.exists || projState.corrupt || !projState.project) return null;

    const project = projState.project;
    const tokens = Array.isArray(project.approvedDecisionTokens) ? [...project.approvedDecisionTokens] : [];

    let matchedIdx = -1;
    for (let i = 0; i < tokens.length; i++) {
      if (doesDecisionTokenMatchScope(tokens[i], { kind, topicId, roundId, targetSlug })) {
        matchedIdx = i;
        break;
      }
    }

    if (matchedIdx < 0) return null;
    const now = new Date().toISOString();
    const consumedTok = {
      ...tokens[matchedIdx],
      consumed: true,
      consumedAt: now,
    };
    tokens[matchedIdx] = consumedTok;
    const updatedProject = {
      ...project,
      approvedDecisionTokens: tokens,
      updatedAt: now,
    };
    atomicWriteJson(projState.path, updatedProject);
    writeDecisionGovernanceSeal(canonicalRoot, updatedProject, slug);
    return consumedTok;
  });
}

export function decisionStatus({ cwd = process.cwd() } = {}) {
  const slug = pluginSlug();
  const canonicalRoot = resolveCanonicalProjectRoot(cwd, slug);
  const projState = readProjectConfig(canonicalRoot, slug);
  if (projState.exists && projState.corrupt) {
    throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
  }
  if (!projState.exists || !projState.project) {
    throw makeError('PROJECT_MANIFEST', `project.json not found at "${projState.path}". Run "project-init" first.`);
  }
  const project = projState.project;
  const interactionMode = project.interactionMode || 'autonomous';
  const pending = isPlainObject(project.pendingUserDecision) ? project.pendingUserDecision : null;
  const tokens = Array.isArray(project.approvedDecisionTokens) ? project.approvedDecisionTokens : [];
  const history = readDecisionHistory(canonicalRoot, slug);
  const briefAbs = path.join(canonicalRoot, 'work', 'plan', 'DECISION_BRIEF.md');
  const briefSt = safeLstat(briefAbs);
  const briefExists = Boolean(briefSt && !briefSt.isSymbolicLink() && briefSt.isFile() && briefSt.size > 0);
  const decisionBrief = briefExists ? fs.readFileSync(briefAbs, 'utf8') : null;

  return {
    ok: true,
    interactionMode,
    status: pending ? 'AWAITING_USER_DECISION' : 'CLEAR',
    userDecisionRequired: Boolean(pending),
    pendingUserDecision: pending,
    approvedDecisionTokens: tokens,
    unconsumedTokens: tokens.filter((t) => isPlainObject(t) && t.consumed === false),
    decisionHistoryCount: history.length,
    recentDecisions: history.slice(-10),
    briefPath: DECISION_BRIEF_REL_PATH,
    briefExists,
    decisionBrief,
  };
}

export function requestOrRecordDecision({
  cwd = process.cwd(),
  kind,
  topicId = null,
  topic = null,
  roundId = null,
  round = null,
  title = '',
  originalPlan = '',
  empiricalFinding = '',
  finding = '',
  evidenceRefs = [],
  options = null,
  recommended = 'A',
  requireTurnYield = undefined,
  targetSlug = null,
  context = null,
  throwOnLock = false,
  allowDuringKickoff = false,
} = {}) {
  const slug = pluginSlug();
  const localCwd = path.resolve(cwd);
  const canonicalRoot = resolveCanonicalProjectRoot(localCwd, slug);
  return withDecisionLock(canonicalRoot, slug, () => {
    let projState;
    if (allowDuringKickoff) {
      projState = readProjectConfig(canonicalRoot, slug);
      if (projState.exists && projState.corrupt) {
        throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
      }
      if (projState.exists && isUserDecisionPending(projState.project)) {
        assertUserGovernanceClear(canonicalRoot, slug);
      }
    } else {
      projState = assertUserGovernanceClear(canonicalRoot, slug);
    }
    if (!projState.exists || !projState.project) {
      throw makeError('PROJECT_MANIFEST', `project.json not found at "${projState.path}". Run "project-init" first.`);
    }

    const project = projState.project;
    const normKind = normalizeDecisionKind(kind);
    const interactionMode = normalizeInteractionMode(project.interactionMode, 'autonomous');

    const rawTopic = topicId ?? topic ?? project.activeTopic ?? null;
    const cleanTopicId = rawTopic !== null && String(rawTopic).trim() !== '' ? String(rawTopic).trim() : null;

    const cleanRoundId = normalizeOptionalRoundToken(roundId ?? round);

    const cleanPlan = String(originalPlan ?? '').replace(/\r?\n+/g, ' ').trim();
    const cleanFinding = String(empiricalFinding || finding || '').replace(/\r?\n+/g, ' ').trim();
    if (!cleanPlan || !cleanFinding) {
      throw makeError(
        'MISSING_DECISION_CONTEXT',
        'Both --original-plan and --finding are required when requesting or recording an unplanned-change decision.'
      );
    }

    const cleanRefs = normalizeSafeEvidenceRefs(canonicalRoot, localCwd, evidenceRefs);
    const cleanTargetSlug = targetSlug ? String(targetSlug).trim().toLowerCase() : null;
    const safeContext = isPlainObject(context) ? sanitizePlainManifest(context) : null;
    const mergedCtx = {
      ...(safeContext || {}),
      ...(cleanTargetSlug ? { targetSlug: cleanTargetSlug } : {}),
    };
    const { options: normalizedOptions, recommended: normRecommended } = normalizeDecisionOptions(
      options,
      normKind,
      recommended,
      mergedCtx
    );
    const cleanTitle = singleCleanLine(title || DECISION_KIND_LABELS[normKind] || normKind, 90);
    const history = readDecisionHistory(canonicalRoot, slug);
    const decisionId = allocateNextDecisionId(history, project);
    const now = new Date().toISOString();

    // Strategic reframes ALWAYS hard-lock in BOTH `interactive` and `autonomous` modes!
    const shouldLock = interactionMode === 'interactive' || normKind === 'STRATEGIC_REFRAME';

    if (!shouldLock) {
      const autoRecord = appendDecisionRecord(
        canonicalRoot,
        {
          schemaVersion: '2.1',
          decisionId,
          status: 'AUTO_APPROVED',
          event: 'AUTO_APPROVED',
          interactionMode,
          kind: normKind,
          topicId: cleanTopicId,
          roundId: cleanRoundId,
          title: cleanTitle,
          originalPlan: deJargonizeHumanText(cleanPlan),
          empiricalFinding: deJargonizeHumanText(cleanFinding),
          evidenceRefs: cleanRefs,
          recommended: normRecommended,
          choice: normRecommended,
          ...(cleanTargetSlug ? { targetSlug: cleanTargetSlug } : {}),
          ...(safeContext ? { context: safeContext } : {}),
          timestamp: now,
        },
        slug
      );
      writeDecisionGovernanceSeal(canonicalRoot, project, slug);
      return {
        ok: true,
        status: 'AUTO_APPROVED',
        locked: false,
        userDecisionRequired: false,
        interactionMode,
        decisionId,
        kind: normKind,
        choice: normRecommended,
        record: autoRecord,
      };
    }

    const boardMetaExists = fs.existsSync(path.join(canonicalRoot, `.${slug}`, 'board', 'meta.json'));
    const hasHostCliEnv = Boolean(
      typeof process.env.EUREKA_HOST_CLI === 'string' && process.env.EUREKA_HOST_CLI.trim()
    );
    const explicitProgTrue =
      requireTurnYield !== undefined && requireTurnYield !== null && requireTurnYield !== ''
        ? parseStrictBool(requireTurnYield, 'require-turn-yield') === true
        : false;
    const hasStampedHook = hasStampedHostHookSession(canonicalRoot, slug);
    // Strictly monotonic: callers may opt INTO turn-yield, NEVER disable it on an active board/host session!
    const awaitingTurnYield = Boolean(explicitProgTrue || boardMetaExists || hasHostCliEnv || hasStampedHook);

    const pendingObj = {
      decisionId,
      kind: normKind,
      topicId: cleanTopicId,
      roundId: cleanRoundId,
      title: cleanTitle,
      originalPlan: singleCleanLine(cleanPlan, 220),
      empiricalFinding: singleCleanLine(cleanFinding, 220),
      evidenceRefs: cleanRefs,
      options: normalizedOptions,
      recommended: normRecommended,
      briefPath: DECISION_BRIEF_REL_PATH,
      awaitingTurnYield,
      requestedAt: now,
      ...(cleanTargetSlug ? { targetSlug: cleanTargetSlug } : {}),
      ...(safeContext ? { context: safeContext } : {}),
    };

    const briefMarkdown = renderDecisionBriefMd(pendingObj);
    writeDecisionBriefToWorkspace(canonicalRoot, localCwd, briefMarkdown);

    appendDecisionRecord(
      canonicalRoot,
      {
        schemaVersion: '2.1',
        decisionId,
        status: 'PENDING',
        event: 'PENDING',
        interactionMode,
        kind: normKind,
        topicId: cleanTopicId,
        roundId: cleanRoundId,
        title: cleanTitle,
        originalPlan: pendingObj.originalPlan,
        empiricalFinding: pendingObj.empiricalFinding,
        evidenceRefs: cleanRefs,
        options: normalizedOptions,
        recommended: normRecommended,
        briefPath: DECISION_BRIEF_REL_PATH,
        awaitingTurnYield,
        ...(cleanTargetSlug ? { targetSlug: cleanTargetSlug } : {}),
        ...(safeContext ? { context: safeContext } : {}),
        timestamp: now,
      },
      slug
    );

    const updatedProject = {
      ...project,
      interactionMode,
      pendingUserDecision: pendingObj,
      approvedDecisionTokens: Array.isArray(project.approvedDecisionTokens) ? project.approvedDecisionTokens : [],
      updatedAt: now,
    };
    atomicWriteJson(projState.path, updatedProject);
    writeDecisionGovernanceSeal(canonicalRoot, updatedProject, slug);
    touchBoardWakeupSeq(canonicalRoot, slug);

    if (throwOnLock) {
      const msg = `Unplanned change "${decisionId}" (${normKind}: ${cleanTitle}) requires user approval in interactive mode. Present "${DECISION_BRIEF_REL_PATH}" to the user, end your turn, and after user reply run "research-ledger-cli.mjs decision approve --cwd <dir> --choice <A|B|C|custom>".`;
      throw makeError('USER_DECISION_REQUIRED', msg, {
        decisionId,
        pendingUserDecision: pendingObj,
        briefPath: DECISION_BRIEF_REL_PATH,
        details: {
          ok: false,
          code: 'USER_DECISION_REQUIRED',
          status: 'PENDING',
          userDecisionRequired: true,
          interactionMode,
          decisionId,
          kind: normKind,
          briefPath: DECISION_BRIEF_REL_PATH,
          pendingUserDecision: pendingObj,
          decisionBrief: briefMarkdown,
          error: `USER_DECISION_REQUIRED: ${msg}`,
        },
      });
    }

    return {
      ok: true,
      status: 'PENDING',
      locked: true,
      userDecisionRequired: true,
      interactionMode,
      decisionId,
      kind: normKind,
      briefPath: DECISION_BRIEF_REL_PATH,
      pendingUserDecision: pendingObj,
      decisionBrief: briefMarkdown,
    };
  });
}

/**
 * Atomically certifies that the Coordinator ended its turn and yielded the terminal/UI prompt
 * to the human user after presenting `work/plan/DECISION_BRIEF.md`.
 */
export function markDecisionTurnYielded(cwd = process.cwd(), slug = pluginSlug()) {
  if (String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli') {
    return { flipped: false, reason: 'cli-worker-mode' };
  }
  const rawRole = String(process.env.EUREKA_SWARM_ROLE || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (rawRole && rawRole !== 'coordinator' && rawRole !== 'orchestrator' && rawRole !== 'user-liaison') {
    return { flipped: false, reason: 'worker-role-env' };
  }

  let canonicalRoot;
  try {
    const wt = readWorktreeLink(path.resolve(cwd), slug);
    if (wt.isWorktree) return { flipped: false, reason: 'worker-worktree' };
    const procWt = readWorktreeLink(path.resolve(process.cwd()), slug);
    if (procWt.isWorktree) return { flipped: false, reason: 'worker-process-cwd' };
    canonicalRoot = wt.mainRoot;
  } catch {
    return { flipped: false, reason: 'invalid-worktree-link' };
  }

  if (hasActiveWorkingCliWorker(canonicalRoot, slug)) {
    return { flipped: false, reason: 'cli-worker-currently-working' };
  }

  return withDecisionLock(canonicalRoot, slug, () => {
    const projState = readProjectConfig(canonicalRoot, slug);
    if (!projState.exists || projState.corrupt || !projState.project) {
      return { flipped: false, reason: 'no-project' };
    }
    const pending = projState.project.pendingUserDecision;
    if (!isPlainObject(pending) || pending.awaitingTurnYield !== true) {
      return { flipped: false, reason: 'not-awaiting-yield' };
    }

    const now = new Date().toISOString();
    const updatedPending = {
      ...pending,
      awaitingTurnYield: false,
      presentedAt: now,
    };
    const updatedProject = {
      ...projState.project,
      pendingUserDecision: updatedPending,
      updatedAt: now,
    };
    atomicWriteJson(projState.path, updatedProject);
    writeDecisionGovernanceSeal(canonicalRoot, updatedProject, slug);
    return {
      flipped: true,
      decisionId: updatedPending.decisionId,
      presentedAt: now,
    };
  });
}

function activateCandidateTopicOnApproval(canonicalRoot, slug, project, pending, normChoice, now) {
  const ctx = isPlainObject(pending.context) ? pending.context : {};
  const nextTopicId = typeof ctx.candidateNextTopicId === 'string' && ctx.candidateNextTopicId.trim()
    ? ctx.candidateNextTopicId.trim()
    : null;
  const portPath = path.join(canonicalRoot, `.${slug}`, 'memory', 'portfolio.json');
  if (!fs.existsSync(portPath)) {
    return { activatedNextTopic: null };
  }
  let portfolio;
  try {
    portfolio = JSON.parse(fs.readFileSync(portPath, 'utf8'));
  } catch {
    return { activatedNextTopic: null };
  }
  if (!isPlainObject(portfolio)) return { activatedNextTopic: null };

  if ((pending.kind === 'TOPIC_SWITCH' && normChoice === 'C') || !nextTopicId) {
    portfolio.activeTopic = null;
    portfolio.updatedAt = now;
    atomicWriteJson(portPath, portfolio);
    return { activatedNextTopic: null };
  }

  const topics = Array.isArray(portfolio.topics) ? portfolio.topics : [];
  const winnerEntry = topics.find((t) => isPlainObject(t) && t.topicId === nextTopicId);
  if (winnerEntry) {
    winnerEntry.status = 'ACTIVE';
  }
  portfolio.activeTopic = nextTopicId;
  portfolio.updatedAt = now;
  atomicWriteJson(portPath, portfolio);

  project.activeTopic = nextTopicId;

  const fromTopicId = pending.topicId;
  const isParadigmEscape = pending.kind === 'PARADIGM_ESCAPE' || ctx.paradigmEscape === true;
  const reuseReferee = isParadigmEscape ? true : normChoice === 'A' && ctx.reusedHarness !== false;
  const dstBbFile = path.join(canonicalRoot, `.${slug}`, 'memory', 'topics', nextTopicId, 'blackboard.json');
  const dstBaseFile = path.join(canonicalRoot, `.${slug}`, 'memory', 'topics', nextTopicId, 'baselines.json');
  const srcBaseFile = fromTopicId
    ? path.join(canonicalRoot, `.${slug}`, 'memory', 'topics', fromTopicId, 'baselines.json')
    : '';

  if (fs.existsSync(dstBbFile)) {
    try {
      const dstBb = sanitizePlainManifest(JSON.parse(fs.readFileSync(dstBbFile, 'utf8')));
      dstBb.status = 'ACTIVE';
      if (isParadigmEscape) {
        dstBb.selectedEscapeChoice = normChoice;
        dstBb.originTrack = normChoice === 'A' ? 'top_venue_paradigm' : normChoice === 'B' ? 'zero_base_design' : 'dual_engine_pk';
      }
      if (reuseReferee && srcBaseFile && fs.existsSync(srcBaseFile)) {
        const srcBase = sanitizePlainManifest(JSON.parse(fs.readFileSync(srcBaseFile, 'utf8')));
        if (srcBase.locked === true) {
          atomicWriteJson(dstBaseFile, {
            ...srcBase,
            topicId: nextTopicId,
            reusedFromTopic: fromTopicId,
            refereeOnlyReuse: isParadigmEscape,
            updatedAt: now,
          });
          dstBb.baselineLocked = true;
          dstBb.bestOpenSota = srcBase.bestOpenSota;
          dstBb.primaryMetricKey = srcBase.primaryMetricKey;
          dstBb.higherIsBetter = srcBase.higherIsBetter;
          if (!isParadigmEscape) dstBb.reusedHarnessFrom = fromTopicId;
          dstBb.reusedRefereeFrom = fromTopicId;
          dstBb.recommendedNextFocus = isParadigmEscape
            ? `Start R01 on new-generation "${nextTopicId}" (--modality standalone-arch --operator paradigm_rebuild --parent R0) reusing ONLY the locked referee baselines/splits from "${fromTopicId}" (legacy host modules quarantined).`
            : `Start R01 on "${nextTopicId}" directly reusing locked shared harness and open-source SOTA baselines from "${fromTopicId}".`;
        }
      }
      dstBb.updatedAt = now;
      atomicWriteJson(dstBbFile, dstBb);
    } catch {
      /* ignore optional blackboard update */
    }
  }

  return { activatedNextTopic: nextTopicId };
}

function applyApprovalSideEffectsToBlackboard(canonicalRoot, slug, pending, normChoice, cleanNote, now) {
  if (!pending.topicId) return;
  const bbFile = path.join(canonicalRoot, `.${slug}`, 'memory', 'topics', pending.topicId, 'blackboard.json');
  if (!fs.existsSync(bbFile)) return;
  try {
    const bb = sanitizePlainManifest(JSON.parse(fs.readFileSync(bbFile, 'utf8')));
    let dirty = false;
    if (pending.kind === 'STRATEGIC_REFRAME' && bb.strategicReframePending === true) {
      bb.strategicReframePending = false;
      dirty = true;
    }
    if (pending.kind === 'TOPIC_SWITCH' && pending.context?.alreadyConcluded !== true && normChoice === 'B') {
      bb.earlyStopAuthorized = false;
      bb.recommendedNextFocus = `User declined early stop (${pending.decisionId}): run one additional controlled verification round on "${pending.topicId}".`;
      dirty = true;
    }
    if (pending.kind === 'TACTICAL_PIVOT' && normChoice === 'B') {
      bb.activeTacticalPivot = null;
      bb.recommendedNextFocus = `User kept original tactical plan (${pending.decisionId})${cleanNote ? `: ${cleanNote}` : '.'}`;
      dirty = true;
    } else if (cleanNote) {
      bb.lastUserDecision = {
        decisionId: pending.decisionId,
        kind: pending.kind,
        choice: normChoice,
        note: cleanNote,
        approvedAt: now,
      };
      dirty = true;
    }
    if (dirty) {
      bb.updatedAt = now;
      atomicWriteJson(bbFile, bb);
    }
  } catch {
    /* non-fatal blackboard sync */
  }
}

function normalizeUserChoiceInput(rawChoice) {
  const trimmed = String(rawChoice ?? '').replace(/\r?\n+/g, ' ').trim();
  if (!trimmed) {
    throw makeError(
      'MISSING_DECISION_CHOICE',
      'A non-empty --choice ("A", "B", "C", or custom user instruction) is required for "decision approve".'
    );
  }
  const singleMatch = /^(?:方案\s*|option\s*)?([abc])$/i.exec(trimmed);
  if (singleMatch) {
    return singleMatch[1].toUpperCase();
  }
  return trimmed;
}

export function approveDecision({
  cwd = process.cwd(),
  decisionId = '',
  id = '',
  choice = '',
  note = '',
  switchMode = '',
} = {}) {
  const slug = pluginSlug();
  assertCoordinatorGovernanceAuthority(cwd, slug);
  const canonicalRoot = resolveCanonicalProjectRoot(cwd, slug);
  const result = withDecisionLock(canonicalRoot, slug, () => {
    const projState = readProjectConfig(canonicalRoot, slug);
    if (projState.exists && projState.corrupt) {
      throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
    }
    if (!projState.exists || !projState.project) {
      throw makeError('PROJECT_MANIFEST', `project.json not found at "${projState.path}". Run "project-init" first.`);
    }

    const project = { ...projState.project };
    assertProjectMatchesDecisionSeal(canonicalRoot, project, slug);
    const pending = project.pendingUserDecision;
    if (!isPlainObject(pending)) {
      throw makeError('NO_PENDING_USER_DECISION', 'No pending user decision is currently active in project.json.');
    }

    const requestedId = String(decisionId || id || '').trim().toUpperCase();
    if (requestedId && requestedId !== String(pending.decisionId).toUpperCase()) {
      throw makeError(
        'DECISION_ID_MISMATCH',
        `Requested --id "${requestedId}" does not match active pendingUserDecision "${pending.decisionId}".`
      );
    }

    if (pending.awaitingTurnYield === true) {
      throw makeError(
        'SELF_APPROVAL_SAME_TURN_BLOCKED',
        `Same-turn self-approval of "${pending.decisionId}" is hardware-blocked! Present "${DECISION_BRIEF_REL_PATH}" (options A / B / C) to the user and end your current turn so the Stop hook certifies prompt handoff before running "decision approve".`
      );
    }

    const normChoice = normalizeUserChoiceInput(choice);
    const cleanNote = String(note ?? '').replace(/\r?\n+/g, ' ').trim();
    const prevMode = project.interactionMode || 'interactive';
    const hasSwitchMode = switchMode !== undefined && switchMode !== null && String(switchMode).trim() !== '';
    const nextInteractionMode = hasSwitchMode ? normalizeInteractionMode(switchMode) : prevMode;
    const now = new Date().toISOString();

    let activatedNextTopic = null;
    let shouldIssueToken = true;
    // By default, post-mutation records (`NOVELTY_COLLISION`, `STRIKE_ESCALATION`, `BUDGET_ESCALATION`,
    // `TACTICAL_PIVOT`, `STRATEGIC_REFRAME`, `CUSTOM_DEVIATION`) are pre-marked `consumed: true`
    // so they can NEVER sit unconsumed and auto-bypass future rounds!
    let tokenPreConsumed = true;

    if (pending.kind === 'TOPIC_SWITCH' || pending.kind === 'PARADIGM_ESCAPE') {
      if (pending.context?.alreadyConcluded === true) {
        const actRes = activateCandidateTopicOnApproval(canonicalRoot, slug, project, pending, normChoice, now);
        activatedNextTopic = actRes.activatedNextTopic;
        tokenPreConsumed = true;
      } else if (pending.kind === 'PARADIGM_ESCAPE' || normChoice === 'A' || normChoice === 'C') {
        shouldIssueToken = true;
        tokenPreConsumed = false;
      } else {
        shouldIssueToken = false;
      }
    } else if (
      pending.kind === 'UNPLANNED_ROLE_FORGE' ||
      pending.kind === 'PROTOCOL_CHANGE' ||
      pending.kind === 'BASELINE_SUBSTITUTION'
    ) {
      if (normChoice === 'A') {
        shouldIssueToken = true;
        tokenPreConsumed = false;
      } else {
        // User explicitly declined or gave custom alternative; unlock workspace without authorizing rejected mutation
        shouldIssueToken = false;
      }
    }

    if (pending.kind === 'STRATEGIC_REFRAME') {
      project.strategicReframePending = false;
    }

    applyApprovalSideEffectsToBlackboard(canonicalRoot, slug, pending, normChoice, cleanNote, now);

    const tokens = Array.isArray(project.approvedDecisionTokens) ? [...project.approvedDecisionTokens] : [];
    let issuedToken = null;
    if (shouldIssueToken) {
      issuedToken = {
        decisionId: pending.decisionId,
        kind: pending.kind,
        topicId: pending.topicId ?? null,
        roundId: pending.roundId ?? null,
        choice: normChoice,
        targetSlug: pending.targetSlug ?? pending.context?.targetSlug ?? null,
        note: cleanNote,
        approvedAt: now,
        consumed: tokenPreConsumed,
        ...(tokenPreConsumed ? { consumedAt: now } : {}),
      };
      tokens.push(issuedToken);
    }

    const approvedRecord = appendDecisionRecord(
      canonicalRoot,
      {
        schemaVersion: '2.1',
        decisionId: pending.decisionId,
        status: 'APPROVED',
        event: 'APPROVED',
        interactionMode: nextInteractionMode,
        kind: pending.kind,
        topicId: pending.topicId ?? null,
        roundId: pending.roundId ?? null,
        title: pending.title,
        choice: normChoice,
        note: cleanNote,
        ...(pending.targetSlug ? { targetSlug: pending.targetSlug } : {}),
        ...(activatedNextTopic ? { activatedNextTopic } : {}),
        ...(hasSwitchMode && nextInteractionMode !== prevMode
          ? { switchedInteractionModeFrom: prevMode, switchedInteractionModeTo: nextInteractionMode }
          : {}),
        timestamp: now,
      },
      slug
    );

    if (hasSwitchMode && nextInteractionMode !== prevMode) {
      appendDecisionRecord(
        canonicalRoot,
        {
          schemaVersion: '2.1',
          decisionId: pending.decisionId,
          status: 'POLICY_SWITCH',
          event: 'POLICY_SWITCH',
          previousMode: prevMode,
          interactionMode: nextInteractionMode,
          note: cleanNote || `Switched interaction mode during approval of ${pending.decisionId}.`,
          timestamp: now,
        },
        slug
      );
    }

    const updatedProject = {
      ...project,
      interactionMode: nextInteractionMode,
      pendingUserDecision: null,
      approvedDecisionTokens: tokens,
      updatedAt: now,
    };
    atomicWriteJson(projState.path, updatedProject);
    writeDecisionGovernanceSeal(canonicalRoot, updatedProject, slug);

    return {
      ok: true,
      status: 'APPROVED',
      decisionId: pending.decisionId,
      kind: pending.kind,
      choice: normChoice,
      note: cleanNote,
      interactionMode: nextInteractionMode,
      previousInteractionMode: prevMode,
      activatedNextTopic,
      nextActiveTopic: activatedNextTopic,
      token: issuedToken,
      pendingUserDecision: null,
      record: approvedRecord,
      project: updatedProject,
    };
  });

  // Trigger wakeup/reactor nudge right after releasing `decision.lock` so resumed workers never contend on it
  nudgeSwarmBoardOnGovernanceUnlock(canonicalRoot, slug);
  return result;
}

export function setDecisionPolicy({
  cwd = process.cwd(),
  mode,
  note = '',
} = {}) {
  const slug = pluginSlug();
  assertCoordinatorGovernanceAuthority(cwd, slug);
  const canonicalRoot = resolveCanonicalProjectRoot(cwd, slug);
  const out = withDecisionLock(canonicalRoot, slug, () => {
    const projState = readProjectConfig(canonicalRoot, slug);
    if (projState.exists && projState.corrupt) {
      throw makeError('CORRUPT_PROJECT_MANIFEST', projState.reason);
    }
    if (!projState.exists || !projState.project) {
      throw makeError('PROJECT_MANIFEST', `project.json not found at "${projState.path}". Run "project-init" first.`);
    }

    const project = projState.project;
    assertProjectMatchesDecisionSeal(canonicalRoot, project, slug);
    if (isPlainObject(project.pendingUserDecision) && project.pendingUserDecision.awaitingTurnYield === true) {
      throw makeError(
        'SELF_APPROVAL_SAME_TURN_BLOCKED',
        `Cannot switch interaction policy in the same turn while "${project.pendingUserDecision.decisionId}" has not been yielded to the user yet.`
      );
    }

    const normMode = normalizeInteractionMode(mode);
    const prevMode = project.interactionMode || 'autonomous';
    const cleanNote = String(note ?? '').replace(/\r?\n+/g, ' ').trim();
    const history = readDecisionHistory(canonicalRoot, slug);
    const switchId = allocateNextDecisionId(history, project);
    const now = new Date().toISOString();

    const record = appendDecisionRecord(
      canonicalRoot,
      {
        schemaVersion: '2.1',
        decisionId: switchId,
        status: 'POLICY_SWITCH',
        event: 'POLICY_SWITCH',
        previousMode: prevMode,
        interactionMode: normMode,
        note: cleanNote,
        timestamp: now,
      },
      slug
    );

    const updatedProject = {
      ...project,
      interactionMode: normMode,
      updatedAt: now,
    };
    atomicWriteJson(projState.path, updatedProject);
    writeDecisionGovernanceSeal(canonicalRoot, updatedProject, slug);

    return {
      ok: true,
      status: 'POLICY_SWITCH',
      decisionId: switchId,
      previousMode: prevMode,
      interactionMode: normMode,
      pendingUserDecision: updatedProject.pendingUserDecision || null,
      note: cleanNote,
      record,
      project: updatedProject,
    };
  });
  touchBoardWakeupSeq(canonicalRoot, slug);
  return out;
}

/**
 * Resolves an active `STRATEGIC_REFRAME` pending decision when `kickoffApprove()` runs (T100 compatible),
 * while enforcing coordinator authority and turn-yield anti-self-approval.
 */
export function resolveStrategicDecisionOnKickoffApprove(canonicalRoot, prevProject, updatedProject, cleanNote, slug = pluginSlug()) {
  const resolvedMain = resolveCanonicalSafe(canonicalRoot, slug);
  return withDecisionLock(resolvedMain, slug, () => {
    const pending = isPlainObject(prevProject?.pendingUserDecision) ? prevProject.pendingUserDecision : null;
    if (pending && pending.awaitingTurnYield === true) {
      throw makeError(
        'SELF_APPROVAL_SAME_TURN_BLOCKED',
        `Same-turn self-approval of "${pending.decisionId}" via kickoff approve is blocked until the Stop hook certifies prompt handoff.`
      );
    }

    if (pending && pending.kind === 'STRATEGIC_REFRAME') {
      const now = updatedProject.updatedAt || new Date().toISOString();
      appendDecisionRecord(
        resolvedMain,
        {
          schemaVersion: '2.1',
          decisionId: pending.decisionId,
          status: 'APPROVED',
          event: 'APPROVED',
          interactionMode: updatedProject.interactionMode || 'autonomous',
          kind: 'STRATEGIC_REFRAME',
          topicId: pending.topicId ?? null,
          roundId: pending.roundId ?? null,
          title: pending.title,
          choice: 'A',
          resolvedVia: 'kickoff-approve',
          note: cleanNote || 'Resolved via kickoff approve on updated work/PORTFOLIO.md.',
          timestamp: now,
        },
        slug
      );
      updatedProject.pendingUserDecision = null;
      if (pending.topicId) {
        const bbFile = path.join(resolvedMain, `.${slug}`, 'memory', 'topics', pending.topicId, 'blackboard.json');
        if (fs.existsSync(bbFile)) {
          try {
            const bb = sanitizePlainManifest(JSON.parse(fs.readFileSync(bbFile, 'utf8')));
            if (bb.strategicReframePending === true) {
              bb.strategicReframePending = false;
              bb.updatedAt = now;
              atomicWriteJson(bbFile, bb);
            }
          } catch {
            /* ignore */
          }
        }
      }
    }
  });
}

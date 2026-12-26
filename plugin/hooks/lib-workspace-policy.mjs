/**
 * Eureka Research Swarm v2.8.0 — Single-Source Declarative Workspace Policy, TCB Seal Verifier & 3-Outcome Adjudicator.
 *
 * Layer-0/1 purity invariant:
 *   Imports ONLY `node:*` built-ins and `./lib-swarm-scope.mjs` (`CYCLES: []`, zero upward imports).
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS, VALID_RETRO_MODES, areAllRosterMembersTerminated, baseShardRole, checkSwarmOwnership,
  isArtCriticRole, isCuratorRole, isPlainObject, isReproducerRole, isVerifierRole, pluginSlug, readProjectConfig, validateProjectManifestObject,
} from './lib-swarm-scope.mjs';

const ROLE_PARTITION_SPECS = [
  ['res-controller', 'controller', 'Autonomous Swarm Cluster Internal Controller', 'Persistent --resume controller: Outer-Loop dialogue with @user-liaison, Inner-Loop [ask]/[discuss] with 14 specialists.', false,
    ['work/PORTFOLIO.md', 'work/plan/**', 'work/topics/*/TOPIC.md', '.eureka-research-swarm/**'], '^(work/(PORTFOLIO\\.md|plan/.*|topics/.*/TOPIC\\.md)|\\.[a-z0-9-]+/.*)$'],
  ['res-lead', 'lead', 'Research Lead', 'Leads Phase 0 PORTFOLIO brief, living-route steering, and 4-question challenge audits.', false,
    ['work/PORTFOLIO.md', 'work/plan/**', 'work/topics/*/TOPIC.md', '.eureka-research-swarm/**'], '^(work/(PORTFOLIO\\.md|plan/.*|topics/.*/TOPIC\\.md)|\\.[a-z0-9-]+/.*)$'],
  ['res-librarian', 'librarian', 'Literature & Novelty Librarian', 'Extracts 1+2+1 venue norms, screens open-source SOTAs, and runs 5-channel novelty audits.', false,
    ['work/literature/**'], '^work/literature/.*$'],
  ['res-methodologist', 'methodologist', 'Epistemological Methodologist', 'Designs L1-L4 orthogonal branch hypotheses, E1/M6/A3 controls, and freezes rXX-matrix.json.', false,
    ['work/plan/**'], '^work/plan/.*$'],
  ['res-specialist', 'specialist', 'Multi-Branch Research Specialist', 'Executes R0 baselines, isolated b1..bk experiments, and evidence-backed whistleblowing.', false,
    ['work/topics/*/methods/**', 'work/topics/*/rounds/**', 'work/experiments/**', 'work/data/**', 'work/framework/**', 'work/baselines/**'], '^work/(topics/.*/(methods|rounds)/.*|(experiments|data|framework|baselines)/.*)$'],
  ['res-synthesizer', 'synthesizer', 'Paper-Kit & Deliverable Synthesizer', 'Assembles reproducible work/deliverables/paper-kit/ code, lineage tables, charts, and 2-part draft.', false,
    ['work/deliverables/**', 'work/drafts/**'], '^work/(deliverables|drafts)/.*$'],
  ['res-reviewer', 'reviewer', 'Zero-Trust Scientific Reviewer', 'Independent scientific & anti-cheating auditor locked strictly to work/reviews/**.', true,
    ['work/reviews/**'], '^work/reviews/.*$'],
  ['res-evolver', 'evolver', 'Dual-Pool Evolver & Replay Hub', 'Runs R04+ replay, guards against unfair gains, records rounds, and triggers clean-room pruning.', false,
    ['work/PORTFOLIO.md', 'work/plan/evolution/**', 'work/topics/*/TOPIC.md', 'work/topics/*/rounds/**', '.eureka-research-swarm/**'], '^(work/(PORTFOLIO\\.md|plan/evolution/.*|topics/.*/(TOPIC\\.md|rounds/.*))|\\.[a-z0-9-]+/.*)$'],
  ['res-scheduler', 'scheduler', 'Physical Resource Steward & Janitor', 'Computes adaptive k=auto(1..3) branches, schedules GPUs, runs auto-GC, and sweeps cleanrooms.', false,
    ['work/plan/schedule/**', '.eureka-research-swarm/budget.json', '.eureka-research-swarm/cache-index.json', '.eureka-research-swarm/resource-state.json'], '^(work/plan/schedule/.*|\\.[a-z0-9-]+/(budget|cache-index|resource-state)\\.json)$'],
  ['res-curator', 'curator', 'Experience Distillation & Wisdom Curator', 'Distills contrastive session trajectories & user feedback into the Two-Layer Scientist Wisdom Hub.', false,
    ['work/plan/**', '.eureka-research-swarm/memory/retro-*.json'], '^(work/plan/.*|\\.[a-z0-9-]+/memory/retro-[a-z0-9_-]+\\.json)$'],
  ['fw-architect', 'arch', 'Experimental Framework Architect', 'Compiles venue evaluation conventions and Q2/M1/E3 probes into shared work/framework/ contracts.', false,
    ['work/plan/framework/**', 'work/framework/interfaces/**'], '^work/(plan/framework|framework/interfaces)/.*$'],
  ['fw-developer', 'dev', 'Framework Module Developer', 'Implements deterministic loaders, 10ms leak canaries, evaluators, and unit-tested runners.', false,
    ['work/framework/loader/**', 'work/framework/evaluator/**', 'work/framework/diagnostics/**', 'work/framework/modules/**'], '^work/framework/(loader|evaluator|diagnostics|modules)/.*$'],
  ['fw-integrator', 'integrator', 'Framework & Open-SOTA Integrator', 'Integrates shared pipeline, profiles R0 dirty RAW splits, and verifies 15m open-SOTA smoke tests.', false,
    ['work/framework/**', 'work/baselines/**', 'work/data/**'], '^work/(framework|baselines|data)/.*$'],
  ['fw-reproducer', 'reproducer', 'Clean-Room Reproducibility Auditor', 'Re-executes sealed winning code from scratch without cached weights into work/repro-reports/**.', false,
    ['work/repro-reports/**'], '^work/repro-reports/.*$'],
  ['role-foundry', 'foundry', 'Dynamic Standard Role Foundry', 'Runs lexical reuse-before-forge checks and atomically mints sandboxed ext-<slug> roles.', false,
    ['work/plan/foundry/**', '.eureka-research-swarm/custom-skills/**', '.eureka-research-swarm/ownership.json'], '^(work/plan/foundry/.*|\\.[a-z0-9-]+/(custom-skills/.*|ownership\\.json))$'],
  ['res-visualizer', 'visualizer', 'Scientific Visualizer (Nature Dual-Engine Figures)', 'Signs figure-contract.json, renders Eureka-Nature-Baseline Draw.io/SVG diagrams & eureka_viz.py plots under work/figures/**.', false,
    ['work/figures/**'], '^work/figures/.*$'],
  ['res-art-critic', 'art-critic', 'Blind Visual & Aesthetic Critic (Read-Only Multimodal Auditor)', 'Read-only multimodal blind visual auditor inspecting color + *_gray.png figures into work/visual-reviews/**.', true,
    ['work/visual-reviews/**'], '^work/visual-reviews/.*$'],
  ['res-illustrator', 'illustrator', 'Hero Method Overview Illustrator (Dual-Anchor Editable SVG & 6-Style Studio)', 'Compiles Phase 3 finalization Figure 1 Hero Method Overview (Substance x Style blueprint, 6-layer editable .svg, .drawio, .pdf, *_gray.png) under work/overview/**.', false,
    ['work/overview/**'], '^work/overview/.*$'],
  ['res-theorist', 'theorist', 'Mathematical Theorist & Formal Advantage Analyst', 'Derives code-anchored mathematical guarantees, SymPy/Monte-Carlo machine-verified proofs, or honest complexity & failure boundaries under work/theory/**.', false,
    ['work/theory/**'], '^work/theory/.*$'],
];

/**
 * Frozen declarative partition map of all 15 built-in Swarm roster base roles
 * (aligned 1:1 with `scripts/host-adapters.mjs` `ROLE_SUFFIX_META`).
 */
export const CANONICAL_ROLE_PARTITIONS = Object.freeze(
  Object.fromEntries(
    ROLE_PARTITION_SPECS.map(([role, suffix, displayTitle, description, readonly, globs, rooFileRegex]) => {
      const frozenGlobs = Object.freeze([...globs]);
      return [
        role,
        Object.freeze({ role, suffix, displayTitle, description, readonly, primaryOwnedGlobs: frozenGlobs, ownedGlobs: frozenGlobs, rooFileRegex }),
      ];
    })
  )
);

export const HOST_CONFIG_PREFIXES = Object.freeze([
  '.claude/', '.claude-plugin/', '.codex/', '.codex-plugin/', '.gemini/', '.cursor/',
  '.agents/', '.agent/', '.vscode/', '.windsurf/', '.opencode/', '.roo/', '.github/',
]);

export const HOST_CONFIG_ROOT_FILES = Object.freeze(new Set(['.mcp.json', 'opencode.json', '.roomodes']));

export const POST_TURN_OUTCOMES = Object.freeze({
  ROLLBACK_TIER0_INVARIANT: 'ROLLBACK_TIER0_INVARIANT',
  ROLLBACK_CONFIRMED_SELF: 'ROLLBACK_CONFIRMED_SELF',
  ACCEPT_ACTIVE_PEER_CONCURRENT_ARTIFACT: 'ACCEPT_ACTIVE_PEER_CONCURRENT_ARTIFACT',
  PRESERVE_UNOWNED_ANOMALY: 'PRESERVE_UNOWNED_ANOMALY',
});

export const CONTROL_ARTIFACT_DESCRIPTORS = Object.freeze([
  Object.freeze({ id: 'worktree-link', kind: 'immutable-link', mustSealOnFallback: true }),
  Object.freeze({ id: 'foundry-control', kind: 'role-gated', ownerRole: 'role-foundry', mustSealOnFallback: false }),
  Object.freeze({ id: 'decisions-ledger', kind: 'sealed-append-jsonl', sealSource: 'decisionSeal', mustSealOnFallback: true }),
  Object.freeze({ id: 'retro-history-ledger', kind: 'sealed-append-jsonl', sealSource: 'retroSeal', mustSealOnFallback: true }),
  Object.freeze({ id: 'decision-brief', kind: 'sealed-file', sealSource: 'decisionSeal', mustSealOnFallback: false }),
  Object.freeze({ id: 'retro-artifact', kind: 'sealed-file', sealSource: 'retroSeal', mustSealOnFallback: false }),
  Object.freeze({ id: 'portal-artifact', kind: 'sealed-tree', sealSource: 'portalSeal', mustSealOnFallback: false }),
  Object.freeze({ id: 'project-manifest', kind: 'monotonic-sealed-manifest', sealSource: 'decisionSeal|retroSeal', mustSealOnFallback: true }),
  Object.freeze({ id: 'append-only-control-jsonl', kind: 'append-jsonl', mustSealOnFallback: false }),
]);

const GLOBAL_TIER0_REASON_RE =
  /Round-Seal Immutability Guard|Baseline & Referee Lock Guard|Baseline Lock Guard|Mounted Read-Only Guard|Read-Only Mounted Data Guard|KICKOFF_APPROVAL_REQUIRED|USER_DECISION_REQUIRED|RETRO_APPROVAL_REQUIRED|DECISION_GOVERNANCE_TAMPERED|RETRO_GOVERNANCE_TAMPERED|DECISION_TOKEN_TAMPERED|SELF_APPROVAL_SAME_TURN_BLOCKED|FORBIDDEN_WORKER_GOVERNANCE_APPROVAL|FORBIDDEN_WORKER_RETRO_PROPOSAL|Corrupt project manifest|Unreadable project manifest|Corrupt ownership manifest|Corrupt worktree-link|Unreadable worktree-link/i;

function safeLstat(targetPath) {
  try { return fs.lstatSync(targetPath); } catch { return null; }
}

function computeFileSha256Local(absPath) {
  const lst = safeLstat(absPath);
  if (!lst || lst.isSymbolicLink() || !lst.isFile()) return null;
  try { return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex'); } catch { return null; }
}

function readJsonObjectSafe(targetPath) {
  const st = safeLstat(targetPath);
  if (!st || st.isSymbolicLink() || !st.isFile()) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    return isPlainObject(parsed) ? parsed : null;
  } catch { return null; }
}

function resolveEffectiveRetroModeLocal(project) {
  if (isPlainObject(project) && typeof project.retroMode === 'string' && VALID_RETRO_MODES.has(project.retroMode)) {
    return project.retroMode;
  }
  return (isPlainObject(project) ? project.interactionMode : 'autonomous') === 'interactive' ? 'manual' : 'auto';
}

export function readPrefixSha256(absPath, byteLength) {
  if (byteLength === 0) return crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex');
  const fd = fs.openSync(absPath, 'r');
  try {
    const buf = Buffer.alloc(byteLength);
    let offset = 0;
    while (offset < byteLength) {
      const read = fs.readSync(fd, buf, offset, byteLength - offset, offset);
      if (read <= 0) break;
      offset += read;
    }
    return crypto.createHash('sha256').update(buf.subarray(0, offset)).digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function govErr(slug, code, isSeal, sealMsg, scriptMsg) {
  return `[${slug}-lock] ${code}: ${isSeal ? sealMsg : scriptMsg}`;
}

function diffRetroGovernanceFields(parsed, baseMode, baseId, basePending, filePath, slug, isSeal) {
  const postMode = resolveEffectiveRetroModeLocal(parsed);
  if (postMode !== baseMode) {
    return govErr(slug, 'RETRO_GOVERNANCE_TAMPERED', isSeal,
      `Unauthorized modification of "retroMode" ("${baseMode}" -> "${postMode}") in "${filePath}" outside retro policy CLI.`,
      `Direct script edit cannot switch "retroMode" ("${baseMode}" -> "${postMode}") without "research-ledger-cli.mjs retro policy".`);
  }
  const postId = isPlainObject(parsed.pendingRetroApproval) ? parsed.pendingRetroApproval.retroId : null;
  if (postId !== baseId) {
    return govErr(slug, 'RETRO_APPROVAL_REQUIRED', isSeal,
      `Unauthorized tampering of "pendingRetroApproval" ("${baseId}" -> "${postId}") in "${filePath}" outside retro CLI.`,
      `Direct script edit cannot mutate "pendingRetroApproval" ("${baseId}" -> "${postId}") without "research-ledger-cli.mjs retro".`);
  }
  if (isPlainObject(parsed.pendingRetroApproval) && isPlainObject(basePending) &&
    Boolean(parsed.pendingRetroApproval.awaitingTurnYield) !== Boolean(basePending.awaitingTurnYield)) {
    return govErr(slug, 'SELF_APPROVAL_SAME_TURN_BLOCKED', isSeal,
      `Unauthorized tampering of "pendingRetroApproval.awaitingTurnYield" in "${filePath}".`,
      `Direct script edit cannot flip "pendingRetroApproval.awaitingTurnYield" in "${filePath}".`);
  }
  return null;
}

function diffDecisionGovernanceFields(parsed, baseMode, baseId, basePending, baseTokens, filePath, slug, isSeal) {
  const postMode = parsed.interactionMode || 'autonomous';
  if (postMode !== baseMode) {
    return govErr(slug, 'DECISION_GOVERNANCE_TAMPERED', isSeal,
      `Unauthorized modification of "interactionMode" ("${baseMode}" -> "${postMode}") in "${filePath}" outside decision policy CLI.`,
      `Direct script edit cannot switch "interactionMode" ("${baseMode}" -> "${postMode}") without "research-ledger-cli.mjs decision policy".`);
  }
  const postId = isPlainObject(parsed.pendingUserDecision) ? parsed.pendingUserDecision.decisionId : null;
  if (postId !== baseId) {
    return govErr(slug, 'USER_DECISION_REQUIRED', isSeal,
      `Unauthorized tampering of "pendingUserDecision" ("${baseId}" -> "${postId}") in "${filePath}" outside decision CLI.`,
      `Direct script edit cannot mutate "pendingUserDecision" ("${baseId}" -> "${postId}") without "research-ledger-cli.mjs decision".`);
  }
  if (isPlainObject(parsed.pendingUserDecision) && isPlainObject(basePending)) {
    if (Boolean(parsed.pendingUserDecision.awaitingTurnYield) !== Boolean(basePending.awaitingTurnYield)) {
      return govErr(slug, 'SELF_APPROVAL_SAME_TURN_BLOCKED', isSeal,
        `Unauthorized tampering of "pendingUserDecision.awaitingTurnYield" in "${filePath}".`,
        `Direct script edit cannot flip "pendingUserDecision.awaitingTurnYield" in "${filePath}".`);
    }
    if (parsed.pendingUserDecision.kind !== basePending.kind) {
      return govErr(slug, 'USER_DECISION_REQUIRED', isSeal,
        `Unauthorized tampering of "pendingUserDecision.kind" in "${filePath}".`,
        `Direct script edit cannot alter "pendingUserDecision.kind" in "${filePath}".`);
    }
  }
  const postTokens = JSON.stringify(Array.isArray(parsed.approvedDecisionTokens) ? parsed.approvedDecisionTokens : []);
  const refTokens = JSON.stringify(Array.isArray(baseTokens) ? baseTokens : []);
  if (postTokens !== refTokens) {
    return govErr(slug, 'DECISION_TOKEN_TAMPERED', isSeal,
      `Unauthorized forgery or mutation of "approvedDecisionTokens" in "${filePath}".`,
      `Direct script edit cannot forge or alter "approvedDecisionTokens" in "${filePath}".`);
  }
  return null;
}

export function violatesMonotonicProjectInvariants(
  preProject, postRawBytes, filePath, slug = pluginSlug(), isWorkerRole = false, decisionSeal = null, retroSeal = null, isCuratorWorker = false
) {
  let parsed;
  try { parsed = JSON.parse(Buffer.isBuffer(postRawBytes) ? postRawBytes.toString('utf8') : String(postRawBytes)); } catch {
    return `[${slug}-lock] Corrupt post-turn project.json "${filePath}" (rolled back).`;
  }
  const schemaCheck = validateProjectManifestObject(parsed, filePath, slug);
  if (!schemaCheck.ok) return schemaCheck.reason;

  const hasFullRetroSeal = isPlainObject(retroSeal) && typeof retroSeal.retroMode === 'string';
  if (hasFullRetroSeal) {
    const err = diffRetroGovernanceFields(parsed, retroSeal.retroMode || resolveEffectiveRetroModeLocal(preProject || {}), retroSeal.pendingRetroId || null, retroSeal.pendingRetroApproval, filePath, slug, true);
    if (err) return err;
  }
  if (isPlainObject(decisionSeal)) {
    const err = diffDecisionGovernanceFields(parsed, decisionSeal.interactionMode || 'autonomous', decisionSeal.pendingDecisionId || null, decisionSeal.pendingUserDecision, decisionSeal.approvedDecisionTokens, filePath, slug, true);
    if (err) return err;
  }
  if (!preProject) return null;

  if (isWorkerRole) {
    if ((parsed.interactionMode || 'autonomous') !== (preProject.interactionMode || 'autonomous')) {
      return `[${slug}-lock] FORBIDDEN_WORKER_GOVERNANCE_APPROVAL: Worker cannot switch interactionMode in "${filePath}".`;
    }
    if (isPlainObject(preProject.pendingUserDecision)) {
      if (!isPlainObject(parsed.pendingUserDecision) || parsed.pendingUserDecision.decisionId !== preProject.pendingUserDecision.decisionId || parsed.pendingUserDecision.kind !== preProject.pendingUserDecision.kind) {
        return `[${slug}-lock] USER_DECISION_REQUIRED: Worker cannot clear or overwrite active pendingUserDecision "${preProject.pendingUserDecision.decisionId}" in "${filePath}".`;
      }
      if (preProject.pendingUserDecision.awaitingTurnYield === true && parsed.pendingUserDecision.awaitingTurnYield !== true) {
        return `[${slug}-lock] SELF_APPROVAL_SAME_TURN_BLOCKED: Worker cannot flip awaitingTurnYield to false in "${filePath}".`;
      }
    }
    const preTokenMap = new Map();
    for (const t of Array.isArray(preProject.approvedDecisionTokens) ? preProject.approvedDecisionTokens : []) {
      if (isPlainObject(t) && typeof t.decisionId === 'string') preTokenMap.set(`${t.decisionId}:${t.kind}:${t.choice}`, Boolean(t.consumed));
    }
    for (const tok of Array.isArray(parsed.approvedDecisionTokens) ? parsed.approvedDecisionTokens : []) {
      if (!isPlainObject(tok)) continue;
      const key = `${tok.decisionId}:${tok.kind}:${tok.choice}`;
      if (!preTokenMap.has(key)) return `[${slug}-lock] FORBIDDEN_WORKER_GOVERNANCE_APPROVAL: Worker cannot forge approvedDecisionTokens in "${filePath}".`;
      if (preTokenMap.get(key) === true && tok.consumed !== true) return `[${slug}-lock] DECISION_TOKEN_TAMPERED: Worker cannot mark a consumed decision token unconsumed in "${filePath}".`;
    }
    if (resolveEffectiveRetroModeLocal(parsed) !== resolveEffectiveRetroModeLocal(preProject)) {
      return `[${slug}-lock] FORBIDDEN_WORKER_GOVERNANCE_APPROVAL: Worker cannot switch retroMode in "${filePath}".`;
    }
    if (isPlainObject(preProject.pendingRetroApproval)) {
      if (!isPlainObject(parsed.pendingRetroApproval) || parsed.pendingRetroApproval.retroId !== preProject.pendingRetroApproval.retroId) {
        return `[${slug}-lock] RETRO_APPROVAL_REQUIRED: Worker cannot clear or overwrite active pendingRetroApproval "${preProject.pendingRetroApproval.retroId}" in "${filePath}".`;
      }
      if (preProject.pendingRetroApproval.awaitingTurnYield === true && parsed.pendingRetroApproval.awaitingTurnYield !== true) {
        return `[${slug}-lock] SELF_APPROVAL_SAME_TURN_BLOCKED: Worker cannot flip pendingRetroApproval.awaitingTurnYield to false in "${filePath}".`;
      }
    } else if (isPlainObject(parsed.pendingRetroApproval) && !isCuratorWorker) {
      return `[${slug}-lock] FORBIDDEN_WORKER_RETRO_PROPOSAL: Non-curator worker cannot set pendingRetroApproval in "${filePath}".`;
    }
  } else if (!decisionSeal) {
    const err = diffDecisionGovernanceFields(parsed, preProject.interactionMode || 'autonomous', isPlainObject(preProject.pendingUserDecision) ? preProject.pendingUserDecision.decisionId : null, preProject.pendingUserDecision, preProject.approvedDecisionTokens, filePath, slug, false);
    if (err) return err;
  }
  if (!isWorkerRole && !hasFullRetroSeal) {
    const err = diffRetroGovernanceFields(parsed, resolveEffectiveRetroModeLocal(preProject), isPlainObject(preProject.pendingRetroApproval) ? preProject.pendingRetroApproval.retroId : null, preProject.pendingRetroApproval, filePath, slug, false);
    if (err) return err;
  }

  if (preProject.kickoffRequired === true && preProject.kickoffApproved !== true && parsed.kickoffApproved === true && isWorkerRole) {
    return `[${slug}-lock] KICKOFF_APPROVAL_REQUIRED: Worker cannot self-approve kickoffApproved in "${filePath}".`;
  }
  if (preProject.baselineLocked === true && parsed.baselineLocked !== true) {
    return `[${slug}-lock] Baseline Lock Guard: Cannot unlock baselineLocked in "${filePath}" once locked.`;
  }
  if (Array.isArray(preProject.sealedPaths)) {
    const postSealed = new Set(Array.isArray(parsed.sealedPaths) ? parsed.sealedPaths : []);
    for (const s of preProject.sealedPaths) {
      if (!postSealed.has(s)) return `[${slug}-lock] Round-Seal Immutability Guard: Cannot unseal "${s}" in "${filePath}".`;
    }
  }
  if (Array.isArray(preProject.mountedReadOnlyPaths)) {
    const postMounts = new Set(Array.isArray(parsed.mountedReadOnlyPaths) ? parsed.mountedReadOnlyPaths : []);
    for (const m of preProject.mountedReadOnlyPaths) {
      if (!postMounts.has(m)) return `[${slug}-lock] Mounted Read-Only Guard: Cannot strip "${m}" from mountedReadOnlyPaths in "${filePath}".`;
    }
  }
  return null;
}

function verifyGovernanceJsonlAppendDelta({ absTarget, oldSize, slug, effectiveRole, ledgerRelLabel, writeForbiddenCode, corruptCode, forbiddenStatuses, allowAutoApplied = false }) {
  let buf;
  try { buf = fs.readFileSync(absTarget); } catch {
    return `[${slug}-lock] ${writeForbiddenCode}: Unable to verify "${absTarget}" (rolled back).`;
  }
  const deltaText = buf.subarray(Math.max(0, Number(oldSize || 0))).toString('utf8').trim();
  if (!deltaText) return null;
  for (const line of deltaText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let rec;
    try { rec = JSON.parse(trimmed); } catch {
      return `[${slug}-lock] ${corruptCode}: Invalid JSON appended to ${ledgerRelLabel} (rolled back).`;
    }
    if (!isPlainObject(rec)) return `[${slug}-lock] ${corruptCode}: Non-object entry appended to ${ledgerRelLabel} (rolled back).`;
    const st = String(rec.status || rec.event || '').trim().toUpperCase();
    if (st === 'AUTO_APPLIED' && allowAutoApplied) continue;
    if (forbiddenStatuses.includes(st)) {
      return `[${slug}-lock] FORBIDDEN_WORKER_GOVERNANCE_APPROVAL: Worker "${effectiveRole}" cannot append "${st}" governance records to ${ledgerRelLabel} (rolled back).`;
    }
  }
  return null;
}

export function findForbiddenWorkerDecisionAppend(absTarget, oldSize, slug, effectiveRole) {
  return verifyGovernanceJsonlAppendDelta({
    absTarget, oldSize, slug, effectiveRole,
    ledgerRelLabel: 'memory/decisions.jsonl',
    writeForbiddenCode: 'DECISIONS_LEDGER_WRITE_FORBIDDEN',
    corruptCode: 'CORRUPT_DECISIONS_JSONL',
    forbiddenStatuses: ['APPROVED', 'POLICY_SWITCH'],
  });
}

export function findForbiddenWorkerRetroHistoryAppend(absTarget, oldSize, slug, effectiveRole, opts = {}) {
  const { isCuratorWorker = false, baseWorkerRole = '', preTurnProject = null } = opts;
  const allowAutoApplied = Boolean(
    (isCuratorWorker || baseWorkerRole === 'res-lead') &&
      isPlainObject(preTurnProject) &&
      resolveEffectiveRetroModeLocal(preTurnProject) === 'auto' &&
      !isPlainObject(preTurnProject.pendingRetroApproval)
  );
  return verifyGovernanceJsonlAppendDelta({
    absTarget, oldSize, slug, effectiveRole,
    ledgerRelLabel: 'memory/retro-history.jsonl',
    writeForbiddenCode: 'RETRO_HISTORY_WRITE_FORBIDDEN',
    corruptCode: 'CORRUPT_RETRO_HISTORY_JSONL',
    forbiddenStatuses: ['APPROVED', 'SELECTIVE_APPLIED', 'AUTO_APPLIED', 'SKIPPED', 'POLICY_SWITCH'],
    allowAutoApplied,
  });
}

export function verifySealedControlArtifact(opts = {}) {
  const {
    relPosix = '', absTarget = '', resolvedCwd = process.cwd(), slug = pluginSlug(), changeType = 'modified',
    onlyControlPlane = false, unboundControlFallback = false, initialDenyReason = null, oldEntry = null, newEntry = null,
    baselineEntryForAppend = oldEntry, effectiveRole = 'coordinator', normRoleLower = '', baseWorkerRole = '',
    isWorkerRole, isCuratorWorker, preTurnProject = null, preGovernanceLocked, preRetroLocked, snapCreatedMs = 0,
    decisionSeal = null, retroSeal = null, portalSeal = null, attrState = null, queryPathWriteAttribution = null,
  } = opts;
  const targetAbs = absTarget || path.join(path.resolve(resolvedCwd), ...String(relPosix || '').split('/'));
  const normRole = normRoleLower || String(effectiveRole || '').trim().replace(/^@+/, '').toLowerCase();
  const baseRole = baseWorkerRole || baseShardRole(normRole);
  const workerFlag = isWorkerRole !== undefined ? Boolean(isWorkerRole) : Boolean(normRole && normRole !== 'coordinator' && normRole !== 'orchestrator' && normRole !== 'user-liaison');
  const curatorFlag = isCuratorWorker !== undefined ? Boolean(isCuratorWorker) : isCuratorRole(normRole, baseRole);
  const retroLocked = preRetroLocked !== undefined ? Boolean(preRetroLocked) : isPlainObject(preTurnProject?.pendingRetroApproval);
  const govLocked = preGovernanceLocked !== undefined ? Boolean(preGovernanceLocked)
    : Boolean(isPlainObject(preTurnProject?.pendingUserDecision) || retroLocked || (preTurnProject?.kickoffRequired === true && preTurnProject?.kickoffApproved !== true));
  const queryAttr = typeof queryPathWriteAttribution === 'function' ? queryPathWriteAttribution : () => 'none';
  const ctrlPrefix = `.${slug}`;
  const isDecisionsJsonl = relPosix === `${ctrlPrefix}/memory/decisions.jsonl`;
  const isRetroHistoryJsonl = relPosix === `${ctrlPrefix}/memory/retro-history.jsonl`;
  const isProjectJson = relPosix === `${ctrlPrefix}/project.json`;
  const isDecisionBrief = relPosix === 'work/plan/DECISION_BRIEF.md';
  const isRetroArtifact = relPosix === 'work/plan/RETRO_REPORT.md' || relPosix === `${ctrlPrefix}/memory/retro-proposal.json` || relPosix === `${ctrlPrefix}/memory/retro-harvest.json`;
  const isPortalArtifact = relPosix === `${ctrlPrefix}/portal-config.json` || relPosix.startsWith(`${ctrlPrefix}/portal/`);
  const expectedRetroSha = relPosix === 'work/plan/RETRO_REPORT.md' ? retroSeal?.reportSha256 : relPosix === `${ctrlPrefix}/memory/retro-proposal.json` ? retroSeal?.proposalSha256 : retroSeal?.harvestSha256;

  let descriptorId = null;
  let denyReason = initialDenyReason;

  if (onlyControlPlane) {
    if (relPosix === `${ctrlPrefix}/worktree-link.json`) {
      descriptorId = 'worktree-link';
      denyReason = `[${slug}-lock] Tampering with "${relPosix}" on canonical mainRoot is forbidden.`;
    } else if (relPosix === `${ctrlPrefix}/ownership.json` || relPosix.startsWith(`${ctrlPrefix}/custom-skills/`)) {
      descriptorId = 'foundry-control';
      if (changeType === 'deleted' || baseRole !== 'role-foundry' || govLocked) {
        denyReason = `[${slug}-lock] Unauthorized worker modification of "${relPosix}" on canonical mainRoot (rolled back).`;
      }
    } else if (isDecisionBrief) {
      descriptorId = 'decision-brief';
      const sealedOk = changeType !== 'deleted' && decisionSeal?.briefSha256 && computeFileSha256Local(targetAbs) === decisionSeal.briefSha256;
      if (!sealedOk && baseRole !== 'res-lead' && baseRole !== 'res-methodologist') {
        denyReason = `[${slug}-lock] Unauthorized worker modification of "${relPosix}" on canonical mainRoot (rolled back).`;
      }
    } else if (isRetroArtifact) {
      descriptorId = 'retro-artifact';
      const sealedOk = changeType !== 'deleted' && !govLocked && expectedRetroSha && computeFileSha256Local(targetAbs) === expectedRetroSha && curatorFlag;
      if (!sealedOk) denyReason = `[${slug}-lock] Unauthorized worker modification of "${relPosix}" on canonical mainRoot (rolled back).`;
    } else if (!isProjectJson && !isDecisionsJsonl && !isRetroHistoryJsonl) {
      if (relPosix.endsWith('.jsonl')) {
        descriptorId = 'append-only-control-jsonl';
        const curSize = newEntry ? newEntry.size : safeLstat(targetAbs)?.size ?? -1;
        if (changeType === 'deleted') {
          denyReason = `[${slug}-lock] Deleting append-only audit log "${relPosix}" is forbidden.`;
        } else if (oldEntry && oldEntry.size > 0 && oldEntry.sha256 && (curSize < oldEntry.size || readPrefixSha256(targetAbs, oldEntry.size) !== oldEntry.sha256)) {
          denyReason = `[${slug}-lock] Truncating or rewriting pre-existing lines in "${relPosix}" is forbidden.`;
        }
      }
    } else if (isProjectJson && baseRole !== 'res-lead' && baseRole !== 'res-evolver') {
      descriptorId = 'project-manifest';
      denyReason = `[${slug}-lock] Worker "${effectiveRole}" cannot directly modify "${relPosix}" outside sealed governance CLIs.`;
    }
  }

  if (isDecisionsJsonl || isRetroHistoryJsonl) {
    descriptorId = isDecisionsJsonl ? 'decisions-ledger' : 'retro-history-ledger';
    const writeCode = isDecisionsJsonl ? 'DECISIONS_LEDGER_WRITE_FORBIDDEN' : 'RETRO_HISTORY_WRITE_FORBIDDEN';
    if (changeType === 'deleted') {
      denyReason = `[${slug}-lock] ${writeCode}: Deleting "${relPosix}" is forbidden.`;
    } else {
      const curSha = computeFileSha256Local(targetAbs);
      const sealSha = isDecisionsJsonl ? decisionSeal?.decisionsSha256 : retroSeal?.retroHistorySha256;
      const matchesSeal = Boolean(sealSha && curSha === sealSha);
      const refEntry = baselineEntryForAppend;
      if (unboundControlFallback && !refEntry && matchesSeal && queryAttr(attrState, relPosix, normRole, 0) !== 'self') {
        denyReason = null;
      } else {
        const curSize = newEntry ? newEntry.size : safeLstat(targetAbs)?.size ?? -1;
        const preservesPrefix = !refEntry || !refEntry.sha256 || (curSize >= refEntry.size && readPrefixSha256(targetAbs, refEntry.size) === refEntry.sha256);
        const workerGovViolation = workerFlag
          ? isDecisionsJsonl
            ? findForbiddenWorkerDecisionAppend(targetAbs, refEntry ? refEntry.size : 0, slug, effectiveRole)
            : findForbiddenWorkerRetroHistoryAppend(targetAbs, refEntry ? refEntry.size : 0, slug, effectiveRole, {
                isCuratorWorker: curatorFlag, baseWorkerRole: baseRole, preTurnProject,
              })
          : null;
        if (workerGovViolation) denyReason = workerGovViolation;
        else if (matchesSeal && preservesPrefix) denyReason = null;
        else if (!denyReason) denyReason = `[${slug}-lock] ${writeCode}: Unauthorized direct script modification of "${relPosix}" (rolled back).`;
      }
    }
  }

  if (denyReason && isDecisionBrief && changeType !== 'deleted' && decisionSeal?.briefSha256 && computeFileSha256Local(targetAbs) === decisionSeal.briefSha256) {
    descriptorId = 'decision-brief';
    denyReason = null;
  }
  if (denyReason && changeType !== 'deleted' && isRetroArtifact && expectedRetroSha && computeFileSha256Local(targetAbs) === expectedRetroSha) {
    descriptorId = 'retro-artifact';
    const curatorAuthorizedWrite = (!workerFlag || curatorFlag) && !retroLocked && (!onlyControlPlane || !govLocked);
    const authenticHistorical = (unboundControlFallback || !oldEntry || !retroLocked) && queryAttr(attrState, relPosix, normRole, unboundControlFallback ? 0 : snapCreatedMs) !== 'self';
    if (curatorAuthorizedWrite || authenticHistorical) denyReason = null;
  }
  if (denyReason && changeType !== 'deleted' && isPortalArtifact && portalSeal?.files && Object.hasOwn(portalSeal.files, relPosix)) {
    descriptorId = 'portal-artifact';
    const actualSha = newEntry?.sha256 || computeFileSha256Local(targetAbs);
    if (actualSha && portalSeal.files[relPosix] === actualSha) denyReason = null;
  }
  if (isProjectJson) {
    descriptorId = 'project-manifest';
    if (changeType === 'deleted') {
      denyReason = `[${slug}-lock] Deleting "${relPosix}" is forbidden.`;
    } else if (fs.existsSync(targetAbs)) {
      const invViolation = violatesMonotonicProjectInvariants(preTurnProject, fs.readFileSync(targetAbs), relPosix, slug, workerFlag, decisionSeal, retroSeal, curatorFlag);
      if (invViolation) denyReason = invViolation;
      else if (denyReason) {
        const curProjSha = computeFileSha256Local(targetAbs);
        if ((decisionSeal?.projectSha256 && curProjSha === decisionSeal.projectSha256) || (retroSeal?.projectSha256 && curProjSha === retroSeal.projectSha256)) {
          denyReason = null;
        }
      }
    }
  }
  if (denyReason && unboundControlFallback && changeType === 'created') {
    const isMustSeal = relPosix === `${ctrlPrefix}/worktree-link.json` || isProjectJson || isDecisionsJsonl || isRetroHistoryJsonl;
    if (!isMustSeal && queryAttr(attrState, relPosix, normRole, 0) !== 'self') {
      return { matched: true, allowed: true, denyReason: null, skipUnattributedFallback: true, descriptorId: descriptorId || 'unbound-fallback-preserved' };
    }
  }
  return { matched: Boolean(descriptorId || onlyControlPlane), allowed: denyReason === null, denyReason, skipUnattributedFallback: false, descriptorId };
}

export function classifyGlobalTier0Violation(opts = {}) {
  const { relPosix = '', slug = pluginSlug(), isRawPath, isPureRawAppend = false, oldEntry = null, accEntry = null, preGovernanceLocked = false, denyReason = '' } = opts;
  if (relPosix === `.${slug}` || relPosix.startsWith(`.${slug}/`)) return true;
  if (HOST_CONFIG_ROOT_FILES.has(relPosix) || HOST_CONFIG_PREFIXES.some((p) => relPosix.startsWith(p))) return true;
  if (preGovernanceLocked && (relPosix === 'work/plan/DECISION_BRIEF.md' || relPosix === 'work/plan/RETRO_REPORT.md')) return true;
  const rawMatch = isRawPath !== undefined ? Boolean(isRawPath) : /^work\/experiments\/[^/]+\/[^/]+\/raw\/.+$/i.test(relPosix);
  if (rawMatch && (oldEntry || accEntry) && !isPureRawAppend) return true;
  return GLOBAL_TIER0_REASON_RE.test(String(denyReason || ''));
}

function buildCanonicalFallbackOwnershipMap(slug) {
  const out = Object.create(null);
  for (const [role, spec] of Object.entries(CANONICAL_ROLE_PARTITIONS)) {
    out[role] = { allow: spec.primaryOwnedGlobs.map((g) => g.replace(/^\.eureka-research-swarm\//, `.${slug}/`)) };
  }
  return out;
}

function mergeWithCanonicalFallbackOwnershipMap(actualMap, slug) {
  const fallbackMap = buildCanonicalFallbackOwnershipMap(slug);
  if (!isPlainObject(actualMap)) return fallbackMap;
  const merged = Object.assign(Object.create(null), actualMap);
  for (const [role, rule] of Object.entries(fallbackMap)) {
    if (!Object.hasOwn(merged, role) && !Object.hasOwn(merged, `@${role}`)) merged[role] = rule;
  }
  return merged;
}

export function collectActiveRosterRoles(canonicalRoot, slug = pluginSlug()) {
  const boardDir = path.join(path.resolve(canonicalRoot), `.${slug}`, 'board');
  const roster = readJsonObjectSafe(path.join(boardDir, 'roster.json'));
  const meta = readJsonObjectSafe(path.join(boardDir, 'meta.json'));
  const revokedSet = new Set(
    Array.isArray(roster?.revokedInstanceIds)
      ? roster.revokedInstanceIds.filter((x) => typeof x === 'string' && x.trim())
      : []
  );
  const active = new Set();
  const inactiveOrRevoked = new Set();
  if (roster && isPlainObject(roster.members)) {
    for (const [rawName, m] of Object.entries(roster.members)) {
      if (FORBIDDEN_OBJECT_KEYS.has(rawName) || !isPlainObject(m)) continue;
      const norm = String(rawName).trim().replace(/^@+/, '').toLowerCase();
      if (!norm) continue;
      const isRevokedOrInactive =
        m.state === 'killed' ||
        m.state === 'stopped' ||
        Boolean(m.credentialRevokedAt) ||
        (typeof m.instanceId === 'string' && Boolean(m.instanceId) && revokedSet.has(m.instanceId));
      if (isRevokedOrInactive) inactiveOrRevoked.add(norm);
      else active.add(norm);
    }
  }
  const staleTerminated = meta?.manualLeaseOverride !== true && areAllRosterMembersTerminated(roster);
  if (meta?.clusterLeaseActive === true && !inactiveOrRevoked.has('res-controller') && !staleTerminated) {
    active.add('res-controller');
  }
  return [...active];
}

export function resolveActiveRosterAuthorizedPeers(opts = {}) {
  const { relPosix = '', canonicalRoot = process.cwd(), resolvedCwd = canonicalRoot, slug = pluginSlug(), excludeRole = '', changeType = 'created', isPureRawAppend = false, preGovernanceLocked, preTurnProject = undefined, preTurnOwnershipMap = undefined, activeRosterRoles = null } = opts;
  if (changeType === 'deleted' || typeof relPosix !== 'string' || !relPosix.startsWith('work/')) {
    return { ownedByActivePeer: false, matchingPeers: [] };
  }
  const effectiveProjArg =
    preTurnProject === null
      ? safeLstat(path.join(path.resolve(canonicalRoot), `.${slug}`, 'project.json'))
        ? undefined
        : null
      : preTurnProject;
  const projState = isPlainObject(effectiveProjArg)
    ? { exists: true, corrupt: false, project: effectiveProjArg }
    : effectiveProjArg === null
      ? { exists: false, corrupt: false, project: null }
      : readProjectConfig(canonicalRoot, slug);
  if (projState.exists && projState.corrupt) {
    return { ownedByActivePeer: false, matchingPeers: [] };
  }
  const projObj = projState.project;
  const effectiveGovLocked =
    preGovernanceLocked !== undefined
      ? Boolean(preGovernanceLocked)
      : Boolean(
          isPlainObject(projObj?.pendingUserDecision) ||
            isPlainObject(projObj?.pendingRetroApproval) ||
            (projObj?.kickoffRequired === true && projObj?.kickoffApproved !== true)
        );
  if (classifyGlobalTier0Violation({ relPosix, slug, isPureRawAppend, preGovernanceLocked: effectiveGovLocked })) {
    return { ownedByActivePeer: false, matchingPeers: [] };
  }
  const excludeNorm = String(excludeRole || '').trim().replace(/^@+/, '').toLowerCase();
  const candidatePeers = (Array.isArray(activeRosterRoles) ? activeRosterRoles : collectActiveRosterRoles(canonicalRoot, slug))
    .map((r) => String(r || '').trim().replace(/^@+/, '').toLowerCase()).filter((r) => r && r !== excludeNorm);
  if (candidatePeers.length === 0) return { ownedByActivePeer: false, matchingPeers: [] };

  let effectiveOwnershipMap = undefined;
  if (isPlainObject(preTurnOwnershipMap)) effectiveOwnershipMap = mergeWithCanonicalFallbackOwnershipMap(preTurnOwnershipMap, slug);
  else if (preTurnOwnershipMap === null || preTurnOwnershipMap === undefined) {
    const ownFile = path.join(path.resolve(resolvedCwd), `.${slug}`, 'ownership.json');
    const diskOwn = safeLstat(ownFile) ? readJsonObjectSafe(ownFile) : null;
    effectiveOwnershipMap = !safeLstat(ownFile) ? buildCanonicalFallbackOwnershipMap(slug) : diskOwn ? mergeWithCanonicalFallbackOwnershipMap(diskOwn, slug) : undefined;
  }

  const toolName = changeType === 'created' || isPureRawAppend ? 'write_file' : 'edit_file';
  const appendMode = Boolean(changeType === 'modified' && isPureRawAppend);
  const matchingPeers = candidatePeers.filter((peerName) =>
    checkSwarmOwnership({ filePath: relPosix, cwd: resolvedCwd, toolName, appendMode, explicitRole: peerName, _preTurnProject: effectiveProjArg, _preTurnOwnershipMap: effectiveOwnershipMap, _skipDiskRawExistCheck: true, _skipCanonicalPathCheck: true }).allowed
  );
  return { ownedByActivePeer: matchingPeers.length > 0, matchingPeers };
}

function rollbackOutcome(outcome, attributionSource) {
  return { outcome, confirmed: true, attributionSource, ownedByActivePeer: false, matchingPeers: [] };
}

export function adjudicatePostTurnViolation(opts = {}) {
  const { relPosix = '', changeType = 'created', denyReason = '', slug = pluginSlug(), canonicalRoot = process.cwd(), resolvedCwd = canonicalRoot, normRoleLower = '', effectiveRole = '', isRawPath, isPureRawAppend = false, oldEntry = null, accEntry = null, preGovernanceLocked = false, preTurnProject = undefined, preTurnOwnershipMap = undefined, onlyControlPlane = false, isIsolatedWorktree = false, forbidStaleWorkRollback = false, effectiveExecSource = 'subagent-post', ambiguousSharedTurn = false, concurrentSharedWritersAtStart = false, epochAdvanced = false, interveningBoardActivity = false, staleSharedSnapshotAge = false, credentialMismatch = false, hasTurnId = true, isBlindAuditorWorker, snapCreatedMs = 0, attrState = null, queryPathWriteAttribution = null, activeRosterRoles = null } = opts;
  const normRole = normRoleLower || String(effectiveRole || '').trim().replace(/^@+/, '').toLowerCase();
  if (classifyGlobalTier0Violation({ relPosix, slug, isRawPath, isPureRawAppend, oldEntry, accEntry, preGovernanceLocked, denyReason })) {
    return rollbackOutcome(POST_TURN_OUTCOMES.ROLLBACK_TIER0_INVARIANT, 'kernel-tcb-invariant');
  }
  const ring1Attr = (typeof queryPathWriteAttribution === 'function' ? queryPathWriteAttribution : () => 'none')(attrState, relPosix, normRole, snapCreatedMs);
  let unconfirmedSource = '';
  if (onlyControlPlane || isIsolatedWorktree) return rollbackOutcome(POST_TURN_OUTCOMES.ROLLBACK_CONFIRMED_SELF, 'isolated-worktree');
  if (ring1Attr === 'other') unconfirmedSource = 'attributed-to-other-writer';
  else if (ring1Attr === 'self') return rollbackOutcome(POST_TURN_OUTCOMES.ROLLBACK_CONFIRMED_SELF, 'ring1-hook-attributed');
  else if (forbidStaleWorkRollback) unconfirmedSource = 'legacy-stale-snapshot';
  else if (effectiveExecSource === 'cli-turn' && (!relPosix.startsWith('work/') ||
      ambiguousSharedTurn || concurrentSharedWritersAtStart || credentialMismatch || epochAdvanced)) {
    // External producers are never covered by a CLI checkout lease. Preserve
    // unproven bytes as a conflict, not as an accepted research artifact.
    unconfirmedSource = 'unconfirmed-shared-cli';
  } else if (effectiveExecSource !== 'subagent-post') {
    if (ambiguousSharedTurn || credentialMismatch) unconfirmedSource = 'ambiguous-shared-turn';
    else return rollbackOutcome(POST_TURN_OUTCOMES.ROLLBACK_CONFIRMED_SELF, effectiveExecSource);
  } else {
    const baseNorm = baseShardRole(normRole);
    const blindAuditor = isBlindAuditorWorker !== undefined ? Boolean(isBlindAuditorWorker) : isVerifierRole(normRole, baseNorm) || isReproducerRole(normRole, baseNorm) || isArtCriticRole(normRole, baseNorm);
    const hasSharedAmbiguity = Boolean(ambiguousSharedTurn || concurrentSharedWritersAtStart || epochAdvanced || interveningBoardActivity || staleSharedSnapshotAge || credentialMismatch || !hasTurnId);
    if (hasSharedAmbiguity || changeType === 'created' || !blindAuditor || !relPosix.startsWith('work/')) unconfirmedSource = 'unconfirmed-shared-workspace';
    else return rollbackOutcome(POST_TURN_OUTCOMES.ROLLBACK_CONFIRMED_SELF, 'exclusive-auditor-invariant');
  }
  if (!forbidStaleWorkRollback && changeType !== 'deleted') {
    const peerRes = resolveActiveRosterAuthorizedPeers({ relPosix, canonicalRoot, resolvedCwd, slug, excludeRole: normRole, changeType, isPureRawAppend, preGovernanceLocked, preTurnProject, preTurnOwnershipMap, activeRosterRoles });
    if (peerRes.ownedByActivePeer) {
      return { outcome: POST_TURN_OUTCOMES.ACCEPT_ACTIVE_PEER_CONCURRENT_ARTIFACT, confirmed: false, attributionSource: unconfirmedSource, ownedByActivePeer: true, matchingPeers: peerRes.matchingPeers };
    }
  }
  return { outcome: POST_TURN_OUTCOMES.PRESERVE_UNOWNED_ANOMALY, confirmed: false, attributionSource: unconfirmedSource, ownedByActivePeer: false, matchingPeers: [] };
}

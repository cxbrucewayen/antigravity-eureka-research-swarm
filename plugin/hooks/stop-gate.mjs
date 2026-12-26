#!/usr/bin/env node
/**
 * Antigravity `Stop` hook -> Scoped Skill Delivery & Artifact Contract Gate (v3.3.0).
 * Scoped strictly to THIS plugin's 19 built-in role skills, 3 legacy aliases, and dynamic `ext-*` skills.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  detectHostDialect, encodeStopDecision, normalizeAgentTypeToRole, normalizeExplicitRoleEnv, normalizeStopInput, parseHostFlag,
} from './lib-hook-adapter.mjs';
import {
  FORBIDDEN_OBJECT_KEYS, baseShardRole, detectSwarmWorkerRole, inspectTranscriptSubagentIdentity, isArtCriticRole, isCuratorRole,
  isDirectExecution, isIllustratorRole, isPlainObject, isReproducerRole, isTheoristRole, isVerifierRole, isVisualizerRole,
  ownershipFilePath, parsePortableRoleIdentity, pluginRoot, pluginSlug, readProjectConfig, readWorktreeLink,
  resolveCanonicalProjectRoot, resolveDeepestRealPath, safeOwnGet, sanitizeId, stateRoot, transcriptMatchesThisPlugin,
} from './lib-swarm-scope.mjs';
import { BANNED_DOC_JARGON_PATTERNS, checkRoundCleanroomViolations, inspectSingleHumanMarkdown } from './lib-evolution-core.mjs';
import {
  DECISION_BRIEF_MAX_CODE_LINES, DECISION_BRIEF_MAX_LINES, DECISION_BRIEF_REL_PATH,
  hasActiveWorkingCliWorker, markDecisionTurnYielded, recordHostHookSessionStamp,
} from './lib-decision-gate.mjs';
import {
  RETRO_EXTRA_JARGON_PATTERNS, RETRO_REPORT_MAX_CODE_LINES, RETRO_REPORT_MAX_LINES, RETRO_REPORT_REL_PATH, markRetroTurnYielded,
} from './lib-retro-curator.mjs';
import { checkHumanDocs } from './research-ledger-cli.mjs';
import { recordGateFriction, recordSwarmDiagnosticIncident } from './lib-swarm-diagnostics.mjs';
import { isStageAndBailTurnText, verifySpecialistEmpiricalArtifacts } from './lib-evidence-policy.mjs';
import { activeDomainAdapterId, runDomainAdapterStopCheck } from './lib-domain-adapter-runtime.mjs';
import { verifyArtCriticTurnArtifacts, verifyVisualizerTurnArtifacts } from './lib-figure-lint.mjs';
import { verifyIllustratorTurnArtifacts } from './lib-hero-overview-lint.mjs';
import { verifyTheoristTurnArtifacts } from './lib-math-theory-lint.mjs';

export { BANNED_DOC_JARGON_PATTERNS };

const STAGE_BAIL_DETAIL =
  'STAGE_AND_BAIL_FORBIDDEN: Staging runner scripts or reporting STARTED/STAGED/IN_PROGRESS without executing the run is forbidden — execute the staged script (--smoke / run-managed) in THIS turn, write real measured metrics, and report your terminal READY status (or BLOCKED)';

function hasNonEmptyFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  try {
    const lst = fs.lstatSync(filePath);
    if (lst.isSymbolicLink()) return false;
    return lst.isFile() && lst.size > 0;
  } catch {
    return false;
  }
}

function hasNonEmptyFileIn(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return false;
  try {
    const lst = fs.lstatSync(dirPath);
    if (lst.isSymbolicLink()) return false;
    if (lst.isFile()) return lst.size > 0;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (hasNonEmptyFileIn(full)) return true;
      } else if (entry.isFile() && fs.statSync(full).size > 0) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function hasPluginExtSkill(slug) {
  const skillsDir = path.join(pluginRoot(), 'skills');
  if (!fs.existsSync(skillsDir)) return false;
  try {
    for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.toLowerCase().startsWith(`${slug.toLowerCase()}-ext-`)) {
        if (hasNonEmptyFile(path.join(skillsDir, entry.name, 'SKILL.md'))) return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function safeControlRoot(cwd, slug) {
  try {
    return resolveCanonicalProjectRoot(cwd, slug);
  } catch {
    return cwd;
  }
}

function hasNonEmptyMemoryRounds(cwd, slug) {
  const root = safeControlRoot(cwd, slug);
  const topicsDir = path.join(root, `.${slug}`, 'memory', 'topics');
  if (!fs.existsSync(topicsDir) || !fs.statSync(topicsDir).isDirectory()) return false;
  for (const entry of fs.readdirSync(topicsDir, { withFileTypes: true })) {
    if (entry.isDirectory() && hasNonEmptyFile(path.join(topicsDir, entry.name, 'rounds.jsonl'))) {
      return true;
    }
  }
  return false;
}

function hasExpectedRoleArtifactOnDisk(roleSuffix, ctx) {
  if (!ctx?.hasExplicitCwd || !ctx?.cwd || !roleSuffix) return false;
  const cwd = ctx.cwd;
  const ctrlRoot = safeControlRoot(cwd, ctx.slug);
  if (roleSuffix.startsWith('ext-')) {
    return hasNonEmptyFileIn(path.join(cwd, 'work', 'extensions', roleSuffix));
  }
  switch (roleSuffix) {
    case 'librarian':
      return hasNonEmptyFileIn(path.join(cwd, 'work', 'literature'));
    case 'methodologist':
      return hasNonEmptyFileIn(path.join(cwd, 'work', 'plan'));
    case 'specialist':
      return verifySpecialistEmpiricalArtifacts(cwd, ctx.slug).ok;
    case 'synthesizer':
    case 'producer':
      return (
        hasNonEmptyFileIn(path.join(cwd, 'work', 'deliverables')) ||
        hasNonEmptyFileIn(path.join(cwd, 'work', 'drafts'))
      );
    case 'reviewer':
    case 'verifier':
      return hasNonEmptyFileIn(path.join(cwd, 'work', 'reviews'));
    case 'reproducer':
      return hasNonEmptyFileIn(path.join(cwd, 'work', 'repro-reports'));
    case 'arch':
      return (
        hasNonEmptyFileIn(path.join(cwd, 'work', 'plan', 'framework')) ||
        hasNonEmptyFileIn(path.join(cwd, 'work', 'framework'))
      );
    case 'dev':
    case 'integrator':
      return hasNonEmptyFileIn(path.join(cwd, 'work', 'framework'));
    case 'lead':
    case 'planner':
      return (
        hasNonEmptyFile(path.join(cwd, 'work', 'PORTFOLIO.md')) ||
        hasNonEmptyFileIn(path.join(cwd, 'work', 'plan'))
      );
    case 'curator':
      return (
        hasNonEmptyFile(path.join(cwd, 'work', 'plan', 'RETRO_REPORT.md')) ||
        hasNonEmptyFile(path.join(ctrlRoot, 'work', 'plan', 'RETRO_REPORT.md'))
      );
    case 'evolver':
      return (
        hasNonEmptyFileIn(path.join(cwd, 'work', 'plan', 'evolution')) ||
        hasNonEmptyMemoryRounds(cwd, ctx.slug)
      );
    case 'visualizer':
      return verifyVisualizerTurnArtifacts({ cwd, status: 'READY_FOR_CRITIQUE' }).ok;
    case 'illustrator':
      return verifyIllustratorTurnArtifacts({ cwd, status: 'READY_FOR_CRITIQUE' }).ok;
    case 'theorist':
      return verifyTheoristTurnArtifacts({ cwd, status: 'REVISED' }).ok;
    case 'art-critic':
      return verifyArtCriticTurnArtifacts({ cwd, verdict: 'PASS' }).ok;
    default:
      return false;
  }
}

function maybeRecordStopGateFriction({ cwd, role, turnMarker, detail, roleSuffix, ctx, skip = false }) {
  if (skip) return;
  const detailStr = String(detail || '');
  const missingStatusRegexOnly = /^missing\b/i.test(detailStr);
  const artifactAlreadyOnDisk = Boolean(
    missingStatusRegexOnly && ctx?.hasExplicitCwd && hasExpectedRoleArtifactOnDisk(roleSuffix, ctx)
  );
  recordGateFriction(cwd, {
    role: role || roleSuffix || 'worker',
    gateCode: 'DELIVERY_CONTRACT_UNMET',
    turnMarker,
    detail: detailStr,
    artifactAlreadyOnDisk,
    module: 'plugin/hooks/stop-gate.mjs',
    slug: ctx?.slug,
  });
}

function verifyProjectDocPurityIfActive(ctx) {
  if (!ctx.hasExplicitCwd) return { ok: true };
  const projState = readProjectConfig(ctx.cwd, ctx.slug);
  if (!projState.exists) return { ok: true };
  if (projState.corrupt) return { ok: false, detail: projState.reason };
  const docRes = checkHumanDocs({ cwd: ctx.cwd, requireTopicDoc: false });
  if (!docRes.ok) {
    const first = docRes.violations[0];
    return {
      ok: false,
      detail: `human report purity check failed (${first.rule}): ${first.detail}`,
    };
  }
  return { ok: true };
}

function verifyRoundCleanroomIfActive(ctx) {
  if (!ctx.hasExplicitCwd) return { ok: true };
  const projState = readProjectConfig(ctx.cwd, ctx.slug);
  if (!projState.exists) return { ok: true };
  if (projState.corrupt) return { ok: false, detail: projState.reason };
  const cleanViolations = checkRoundCleanroomViolations(ctx.cwd).filter(
    (v) => !(v.rule === 'NON_CANONICAL_WORK_SUBDIR_FORBIDDEN' && v.path === 'work/overview')
  );
  if (cleanViolations.length > 0) {
    const first = cleanViolations[0];
    return {
      ok: false,
      detail: `round cleanroom check failed (${first.rule}): ${first.detail}`,
    };
  }
  return { ok: true };
}

export function buildExtRoleContract(extRoleName) {
  return {
    check: (text, ctx) => {
      const m = /EXT_DELIVERABLE_STATUS:\s*(READY_FOR_REVIEW|READY|REVISED|BLOCKED)/i.exec(text);
      if (!m) {
        return {
          ok: false,
          detail: `missing "EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW" (or READY/REVISED/BLOCKED) for dynamic role "${extRoleName}"`,
        };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const defaultSandbox = path.join(ctx.cwd, 'work', 'extensions', extRoleName);
        if (hasNonEmptyFileIn(defaultSandbox)) return { ok: true };

        const ownPath = ownershipFilePath(ctx.cwd);
        if (fs.existsSync(ownPath)) {
          try {
            const map = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
            const rule = safeOwnGet(map, extRoleName) ?? safeOwnGet(map, `@${extRoleName}`);
            const firstAllow =
              isPlainObject(rule) && Array.isArray(rule.allow) && rule.allow.length > 0 ? String(rule.allow[0]) : '';
            if (firstAllow) {
              const stripped = firstAllow.replace(/(?:\/\*\*|\/\*|\*\*|\*)+$/, '').replace(/\/+$/g, '');
              if (stripped) {
                const extRoot = resolveDeepestRealPath(path.resolve(ctx.cwd, 'work', 'extensions'));
                const candidateDir = resolveDeepestRealPath(path.resolve(ctx.cwd, stripped));
                const relToExtRoot = path.relative(extRoot, candidateDir);
                const isSafeExtSubdir =
                  Boolean(relToExtRoot) &&
                  relToExtRoot !== '.' &&
                  relToExtRoot !== '..' &&
                  !relToExtRoot.startsWith(`..${path.sep}`) &&
                  !relToExtRoot.startsWith('../') &&
                  !path.isAbsolute(relToExtRoot) &&
                  !/^[a-zA-Z]:/.test(relToExtRoot);
                if (isSafeExtSubdir && hasNonEmptyFileIn(candidateDir)) {
                  return { ok: true };
                }
              }
            }
          } catch {
            /* fall through to unmet */
          }
        }
        return {
          ok: false,
          detail: `claimed EXT_DELIVERABLE_STATUS is ready, but no non-empty artifact file exists under "work/extensions/${extRoleName}/" on disk`,
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || `Before finishing, write your artifact under work/extensions/${extRoleName}/ and include "EXT_DELIVERABLE_STATUS: READY_FOR_REVIEW" (or REVISED/BLOCKED).`}`,
  };
}

/**
 * Delivery contract checks keyed by role suffix (`<plugin-slug>-<suffix>`).
 * Covers all 13 Eureka CS research roles + 3 legacy template aliases (`planner`, `producer`, `verifier`).
 */
export const ROLE_CONTRACTS = {
  // --- v2.3 Internal Swarm Cluster Controller (`@res-controller`) ---
  controller: {
    check: (text, ctx) => {
      const mentionsUserLiaison = /(?:^|[^a-zA-Z0-9._-])@user-liaison\b/i.test(text);
      const mentionsInnerPeer =
        /(?:^|[^a-zA-Z0-9._-])@(?:res-[a-z0-9_-]+|fw-[a-z0-9_-]+|role-foundry|ext-[a-z0-9_-]+)\b/i.test(text);
      const claimsDone = /\[done\]/i.test(text);
      const claimsKickoff = /\bKICKOFF_READY\b/i.test(text);
      const claimsDecision = /\b(?:AWAITING_USER_DECISION|USER_DECISION_REQUIRED)\b/i.test(text);
      const claimsRetro = /\bRETRO_APPROVAL_REQUIRED\b/i.test(text);
      const hasAnyControllerStatus = /\bCONTROLLER_STATUS\s*:/i.test(text);

      // Inner-loop specialist dispatch/handoff without an outer-loop milestone or completion claim
      if (
        mentionsInnerPeer &&
        !mentionsUserLiaison &&
        !claimsDone &&
        !claimsKickoff &&
        !claimsDecision &&
        !claimsRetro &&
        !hasAnyControllerStatus
      ) {
        return { ok: true };
      }

      const m = /\bCONTROLLER_STATUS:\s*(DISPATCHED|AWAITING_USER|MILESTONE_READY|COMPLETED|ESCALATED)\b/i.exec(text);
      if (!m) {
        return {
          ok: false,
          detail:
            'missing valid "CONTROLLER_STATUS: DISPATCHED|AWAITING_USER|MILESTONE_READY|COMPLETED|ESCALATED" (or an inner-loop @res-* / @fw-* / @role-foundry / @ext-* handoff)',
        };
      }
      const status = m[1].toUpperCase();
      if (claimsDone && !['COMPLETED', 'MILESTONE_READY', 'ESCALATED'].includes(status)) {
        return {
          ok: false,
          detail: `claimed [done] with CONTROLLER_STATUS: ${status} — final [done] requires "CONTROLLER_STATUS: MILESTONE_READY" or "CONTROLLER_STATUS: COMPLETED" (or ESCALATED)`,
        };
      }

      if (ctx && ctx.hasExplicitCwd) {
        const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);

        if (claimsKickoff) {
          const localPortfolio = path.join(ctx.cwd, 'work', 'PORTFOLIO.md');
          const mainPortfolio = path.join(ctrlRoot, 'work', 'PORTFOLIO.md');
          const briefPath = hasNonEmptyFile(localPortfolio) ? localPortfolio : mainPortfolio;
          if (!hasNonEmptyFile(briefPath) || fs.readFileSync(briefPath, 'utf8').trim().length === 0) {
            return {
              ok: false,
              detail:
                'claimed KICKOFF_READY, but non-empty "work/PORTFOLIO.md" was not found on disk — write the <=80-line kickoff brief before reporting to @user-liaison',
            };
          }
          const projState = readProjectConfig(ctrlRoot, ctx.slug);
          if (projState.exists && projState.corrupt) {
            return { ok: false, detail: projState.reason };
          }
          const docRes = checkHumanDocs({ cwd: path.dirname(path.dirname(briefPath)), requireTopicDoc: false, checkDeliverables: false });
          if (!docRes.ok) {
            const first = docRes.violations[0];
            return {
              ok: false,
              detail: `human report purity check failed (${first.rule}): ${first.detail}`,
            };
          }
        }

        if (claimsDecision) {
          const localBriefAbs = path.join(ctx.cwd, 'work', 'plan', 'DECISION_BRIEF.md');
          const mainBriefAbs = path.join(ctrlRoot, 'work', 'plan', 'DECISION_BRIEF.md');
          const briefAbs = hasNonEmptyFile(localBriefAbs) ? localBriefAbs : mainBriefAbs;
          if (!hasNonEmptyFile(briefAbs) || fs.readFileSync(briefAbs, 'utf8').trim().length === 0) {
            return {
              ok: false,
              detail:
                'claimed AWAITING_USER_DECISION / USER_DECISION_REQUIRED, but non-empty "work/plan/DECISION_BRIEF.md" was not found on disk',
            };
          }
          const briefViolations = inspectSingleHumanMarkdown(
            briefAbs,
            DECISION_BRIEF_REL_PATH,
            DECISION_BRIEF_MAX_LINES,
            DECISION_BRIEF_MAX_CODE_LINES
          );
          if (briefViolations.length > 0) {
            const first = briefViolations[0];
            return {
              ok: false,
              detail: `decision brief purity check failed (${first.rule}): ${first.detail}`,
            };
          }
        }

        if (claimsRetro) {
          const localReport = path.join(ctx.cwd, 'work', 'plan', 'RETRO_REPORT.md');
          const mainReport = path.join(ctrlRoot, 'work', 'plan', 'RETRO_REPORT.md');
          const reportAbs = hasNonEmptyFile(localReport) ? localReport : mainReport;
          if (!hasNonEmptyFile(reportAbs) || fs.readFileSync(reportAbs, 'utf8').trim().length === 0) {
            return {
              ok: false,
              detail:
                'claimed RETRO_APPROVAL_REQUIRED, but non-empty "work/plan/RETRO_REPORT.md" was not found on disk',
            };
          }
          const retroViolations = inspectSingleHumanMarkdown(
            reportAbs,
            RETRO_REPORT_REL_PATH,
            RETRO_REPORT_MAX_LINES,
            RETRO_REPORT_MAX_CODE_LINES
          );
          if (retroViolations.length > 0) {
            const first = retroViolations[0];
            return {
              ok: false,
              detail: `retro report purity check failed (${first.rule}): ${first.detail}`,
            };
          }
          const lines = fs.readFileSync(reportAbs, 'utf8').replace(/\r\n/g, '\n').split('\n');
          for (let i = 0; i < lines.length; i++) {
            for (const re of RETRO_EXTRA_JARGON_PATTERNS) {
              const jm = re.exec(lines[i]);
              if (jm) {
                return {
                  ok: false,
                  detail: `retro report purity check failed (MACHINE_JARGON_FORBIDDEN): "${RETRO_REPORT_REL_PATH}:${i + 1}" contains forbidden internal retro jargon "${jm[0]}".`,
                };
              }
            }
          }
        }

        if (status === 'AWAITING_USER' && !claimsKickoff && !claimsDecision && !claimsRetro && !/\[clarify\]/i.test(text)) {
          const hasAnyGateDoc =
            hasNonEmptyFile(path.join(ctx.cwd, 'work', 'PORTFOLIO.md')) ||
            hasNonEmptyFile(path.join(ctrlRoot, 'work', 'PORTFOLIO.md')) ||
            hasNonEmptyFile(path.join(ctx.cwd, 'work', 'plan', 'DECISION_BRIEF.md')) ||
            hasNonEmptyFile(path.join(ctrlRoot, 'work', 'plan', 'DECISION_BRIEF.md')) ||
            hasNonEmptyFile(path.join(ctx.cwd, 'work', 'plan', 'RETRO_REPORT.md')) ||
            hasNonEmptyFile(path.join(ctrlRoot, 'work', 'plan', 'RETRO_REPORT.md'));
          if (!hasAnyGateDoc) {
            return {
              ok: false,
              detail:
                'claimed CONTROLLER_STATUS: AWAITING_USER without [clarify], but none of "work/PORTFOLIO.md", "work/plan/DECISION_BRIEF.md", or "work/plan/RETRO_REPORT.md" exists on disk',
            };
          }
        }

        if (status === 'MILESTONE_READY') {
          const explorationDirs = ['topics', 'experiments', 'literature', 'deliverables'];
          const hasExplorationWork = explorationDirs.some(
            (sub) =>
              hasNonEmptyFileIn(path.join(ctx.cwd, 'work', sub)) ||
              hasNonEmptyFileIn(path.join(ctrlRoot, 'work', sub))
          );
          const hasPortalIndex =
            hasNonEmptyFile(path.join(ctx.cwd, `.${ctx.slug}`, 'portal', 'index.html')) ||
            hasNonEmptyFile(path.join(ctrlRoot, `.${ctx.slug}`, 'portal', 'index.html'));
          if (!hasExplorationWork && !hasPortalIndex) {
            return {
              ok: false,
              detail:
                `claimed CONTROLLER_STATUS: MILESTONE_READY, but no non-empty exploration artifact exists under "work/{topics,experiments,literature,deliverables}/" or ".${ctx.slug}/portal/index.html" on disk`,
            };
          }
        } else if (status === 'COMPLETED' || (claimsDone && status !== 'ESCALATED')) {
          const artifactDirs = ['deliverables', 'drafts', 'literature', 'repro-reports'];
          const hasDeliveredArtifact = artifactDirs.some(
            (sub) =>
              hasNonEmptyFileIn(path.join(ctx.cwd, 'work', sub)) ||
              hasNonEmptyFileIn(path.join(ctrlRoot, 'work', sub))
          );
          if (!hasDeliveredArtifact) {
            return {
              ok: false,
              detail:
                'claimed CONTROLLER_STATUS: COMPLETED / [done], but no non-empty research artifact exists under "work/{deliverables,drafts,literature,repro-reports}/" on disk',
            };
          }
        }
      }

      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, address the next specialist (@res-*/@fw-*) or report to @user-liaison with valid "CONTROLLER_STATUS: DISPATCHED|AWAITING_USER|MILESTONE_READY|COMPLETED|ESCALATED" and verified on-disk artifacts.'}`,
  },

  // --- 13 Built-in CS Research Roles ---
  lead: {
    check: (text, ctx) => {
      const m = /(?:LEAD_STATUS|PLAN_STATUS):\s*(KICKOFF_READY|AWAITING_USER_DECISION|READY|CONCLUDE|NEEDS_INPUT)/i.exec(
        text
      );
      if (!m) {
        return {
          ok: false,
          detail:
            'missing "LEAD_STATUS: KICKOFF_READY", "LEAD_STATUS: AWAITING_USER_DECISION", or "LEAD_STATUS: READY" (or CONCLUDE / NEEDS_INPUT)',
        };
      }
      const status = m[1].toUpperCase();
      if (status === 'NEEDS_INPUT') return { ok: true };
      if (ctx.hasExplicitCwd) {
        if (status === 'AWAITING_USER_DECISION') {
          const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);
          const localBriefAbs = path.join(ctx.cwd, 'work', 'plan', 'DECISION_BRIEF.md');
          const mainBriefAbs = path.join(ctrlRoot, 'work', 'plan', 'DECISION_BRIEF.md');
          const briefAbs = hasNonEmptyFile(localBriefAbs) ? localBriefAbs : mainBriefAbs;
          if (!hasNonEmptyFile(briefAbs) || fs.readFileSync(briefAbs, 'utf8').trim().length === 0) {
            return {
              ok: false,
              detail:
                'claimed LEAD_STATUS: AWAITING_USER_DECISION, but non-empty "work/plan/DECISION_BRIEF.md" was not found on disk — generate or write the <=35-line decision brief first',
            };
          }
          const projState = readProjectConfig(ctrlRoot, ctx.slug);
          if (projState.exists && projState.corrupt) {
            return { ok: false, detail: projState.reason };
          }
          const briefTargets = [briefAbs];
          if (briefAbs !== mainBriefAbs && hasNonEmptyFile(mainBriefAbs)) {
            briefTargets.push(mainBriefAbs);
          }
          for (const targetBrief of briefTargets) {
            const briefViolations = inspectSingleHumanMarkdown(
              targetBrief,
              DECISION_BRIEF_REL_PATH,
              DECISION_BRIEF_MAX_LINES,
              DECISION_BRIEF_MAX_CODE_LINES
            );
            if (briefViolations.length > 0) {
              const first = briefViolations[0];
              return {
                ok: false,
                detail: `decision brief purity check failed (${first.rule}): ${first.detail}`,
              };
            }
          }
          return { ok: true };
        }
        if (status === 'KICKOFF_READY') {
          const briefPath = path.join(ctx.cwd, 'work', 'PORTFOLIO.md');
          if (!hasNonEmptyFile(briefPath) || fs.readFileSync(briefPath, 'utf8').trim().length === 0) {
            return {
              ok: false,
              detail: 'claimed LEAD_STATUS: KICKOFF_READY, but non-empty "work/PORTFOLIO.md" was not found on disk — write the <=80-line kickoff brief before finishing',
            };
          }
          const projState = readProjectConfig(ctx.cwd, ctx.slug);
          if (projState.exists && projState.corrupt) {
            return { ok: false, detail: projState.reason };
          }
          const docRes = checkHumanDocs({ cwd: ctx.cwd, requireTopicDoc: false, checkDeliverables: false });
          if (!docRes.ok) {
            const first = docRes.violations[0];
            return {
              ok: false,
              detail: `human report purity check failed (${first.rule}): ${first.detail}`,
            };
          }
          return { ok: true };
        }
        const projState = readProjectConfig(ctx.cwd, ctx.slug);
        if (projState.exists && projState.corrupt) {
          return { ok: false, detail: projState.reason };
        }
        if (
          (status === 'READY' || status === 'CONCLUDE') &&
          projState.exists &&
          projState.project?.kickoffRequired === true &&
          projState.project?.kickoffApproved !== true
        ) {
          return {
            ok: false,
            detail: `KICKOFF_APPROVAL_REQUIRED: Phase 0 kickoff brief ("work/PORTFOLIO.md") has not been approved yet — "@res-lead" cannot report LEAD_STATUS: ${status} before writing clean work/PORTFOLIO.md and reporting "LEAD_STATUS: KICKOFF_READY" (or NEEDS_INPUT)`,
          };
        }
        if (status === 'READY') {
          const ownPath = ownershipFilePath(ctx.cwd);
          if (!fs.existsSync(ownPath)) {
            return {
              ok: false,
              detail: `claimed LEAD_STATUS: READY, but "${ownPath}" was not found on disk — write ownership.json before finishing`,
            };
          }
          if (!hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'plan'))) {
            return {
              ok: false,
              detail: 'claimed LEAD_STATUS: READY, but no non-empty planning file exists under "work/plan/" on disk',
            };
          }
        } else if (status === 'CONCLUDE') {
          const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);
          const hasPlan = hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'plan'));
          const hasLedger = fs.existsSync(path.join(ctrlRoot, `.${ctx.slug}`, 'ledger.jsonl'));
          if (!hasPlan && !hasLedger) {
            return {
              ok: false,
              detail: `claimed LEAD_STATUS: CONCLUDE, but neither "work/plan/" artifacts nor ".${ctx.slug}/ledger.jsonl" exist on disk`,
            };
          }
        }
        const purity = verifyProjectDocPurityIfActive(ctx);
        if (!purity.ok) return purity;
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write work/PORTFOLIO.md (for KICKOFF_READY) or work/plan/ artifacts and ownership.json (for READY), and include "LEAD_STATUS: KICKOFF_READY|READY|CONCLUDE|NEEDS_INPUT".'}`,
  },

  librarian: {
    check: (text, ctx) => {
      const m = /LIT_STATUS:\s*(READY|BLOCKED)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "LIT_STATUS: READY" (or BLOCKED)' };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd && !hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'literature'))) {
        return {
          ok: false,
          detail: 'claimed LIT_STATUS: READY, but no non-empty literature synthesis file exists under "work/literature/" on disk',
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write cited literature notes under work/literature/ and include "LIT_STATUS: READY" (or BLOCKED).'}`,
  },

  methodologist: {
    check: (text, ctx) => {
      const m = /METHOD_STATUS:\s*(READY|BLOCKED)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "METHOD_STATUS: READY" (or BLOCKED)' };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd && !hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'plan'))) {
        return {
          ok: false,
          detail: 'claimed METHOD_STATUS: READY, but no non-empty methodology protocol exists under "work/plan/" on disk',
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write work/plan/method-protocol.md and include "METHOD_STATUS: READY" (or BLOCKED).'}`,
  },

  specialist: {
    check: (text, ctx) => {
      if (isStageAndBailTurnText(text)) {
        return { ok: false, detail: STAGE_BAIL_DETAIL };
      }
      const m = /(?:EXPERIMENT_STATUS|DELIVERABLE_STATUS):\s*(READY_FOR_REVIEW|READY_FOR_AUDIT|REVISED|BLOCKED)/i.exec(text);
      if (!m) {
        return {
          ok: false,
          detail: 'missing "EXPERIMENT_STATUS: READY_FOR_REVIEW" (or REVISED/BLOCKED)',
        };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const emp = verifySpecialistEmpiricalArtifacts(ctx.cwd, ctx.slug);
        if (!emp.ok) {
          return {
            ok: false,
            detail: emp.onlyScriptsOrPlaceholders ? `STAGE_AND_BAIL_FORBIDDEN: ${emp.detail}` : emp.detail,
          };
        }
        const purity = verifyProjectDocPurityIfActive(ctx);
        if (!purity.ok) return purity;
        const cleanroom = verifyRoundCleanroomIfActive(ctx);
        if (!cleanroom.ok) return cleanroom;
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write experimental artifacts under work/experiments/ and include "EXPERIMENT_STATUS: READY_FOR_REVIEW" (or REVISED/BLOCKED).'}`,
  },

  synthesizer: {
    check: (text, ctx) => {
      const m = /(?:SYNTHESIS_STATUS|DELIVERABLE_STATUS):\s*(READY_FOR_REVIEW|READY_FOR_AUDIT|REVISED|BLOCKED)/i.exec(text);
      if (!m) {
        return {
          ok: false,
          detail: 'missing "SYNTHESIS_STATUS: READY_FOR_REVIEW" (or REVISED/BLOCKED)',
        };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const hasOut =
          hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'deliverables')) ||
          hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'drafts'));
        if (!hasOut) {
          return {
            ok: false,
            detail: 'claimed SYNTHESIS_STATUS ready, but no non-empty deliverable exists under "work/deliverables/" or "work/drafts/" on disk',
          };
        }
        const projState = readProjectConfig(ctx.cwd, ctx.slug);
        if (projState.exists && projState.corrupt) {
          return { ok: false, detail: projState.reason };
        }
        const docRes = checkHumanDocs({ cwd: ctx.cwd, requireTopicDoc: false, checkDeliverables: true });
        if (!docRes.ok) {
          const first = docRes.violations[0];
          return {
            ok: false,
            detail: `human report purity check failed (${first.rule}): ${first.detail}`,
          };
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write synthesis deliverables under work/deliverables/ and include "SYNTHESIS_STATUS: READY_FOR_REVIEW" (or REVISED/BLOCKED).'}`,
  },

  reviewer: {
    check: (text, ctx) => {
      if (!/(?:RES_REVIEW_)?VERDICT:\s*(PASS|REVISE|NEEDS_MORE_EVIDENCE|REWORK_IMPL|DOWNGRADE_CLAIM)/i.test(text)) {
        return {
          ok: false,
          detail: 'missing explicit "VERDICT: PASS" or "VERDICT: REVISE" (or NEEDS_MORE_EVIDENCE / REWORK_IMPL / DOWNGRADE_CLAIM)',
        };
      }
      if (ctx.hasExplicitCwd && !hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'reviews'))) {
        return {
          ok: false,
          detail: 'declared VERDICT in text, but no non-empty review report file exists under "work/reviews/" on disk',
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write your review report under work/reviews/ and include "VERDICT: PASS" or "VERDICT: REVISE".'}`,
  },

  evolver: {
    check: (text, ctx) => {
      if (!/(?:RES_)?EVOLVE_DECISION:\s*(KEEP|MODIFY|BRANCH|PRUNE|CONCLUDE)/i.test(text)) {
        return {
          ok: false,
          detail: 'missing explicit "EVOLVE_DECISION: KEEP|MODIFY|BRANCH|PRUNE|CONCLUDE"',
        };
      }
      if (ctx.hasExplicitCwd) {
        const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);
        const hasLedger = hasNonEmptyFile(path.join(ctrlRoot, `.${ctx.slug}`, 'ledger.jsonl'));
        const hasEvoDoc = hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'plan', 'evolution'));
        const hasMemRounds = hasNonEmptyMemoryRounds(ctx.cwd, ctx.slug);
        if (!hasLedger && !hasEvoDoc && !hasMemRounds) {
          return {
            ok: false,
            detail: `declared EVOLVE_DECISION, but neither ".${ctx.slug}/ledger.jsonl", ".${ctx.slug}/memory/topics/*/rounds.jsonl", nor "work/plan/evolution/" has non-empty content on disk`,
          };
        }
        const purity = verifyProjectDocPurityIfActive(ctx);
        if (!purity.ok) return purity;
        const cleanroom = verifyRoundCleanroomIfActive(ctx);
        if (!cleanroom.ok) return cleanroom;
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, append to ledger.jsonl or work/plan/evolution/ and include "EVOLVE_DECISION: KEEP|MODIFY|BRANCH|PRUNE|CONCLUDE".'}`,
  },

  scheduler: {
    check: (text, ctx) => {
      const m = /SCHEDULE_STATUS:\s*(APPROVED|QUEUED|CACHE_HIT|BUDGET_EXHAUSTED|CLEANUP_DONE|BLOCKED)/i.exec(text);
      if (!m) {
        return {
          ok: false,
          detail: 'missing "SCHEDULE_STATUS: APPROVED|QUEUED|CACHE_HIT|BUDGET_EXHAUSTED|CLEANUP_DONE|BLOCKED"',
        };
      }
      const status = m[1].toUpperCase();
      if (status === 'BLOCKED') return { ok: true };
      if (status === 'CLEANUP_DONE') {
        if (ctx.hasExplicitCwd) {
          const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);
          const reportFile = path.join(ctx.cwd, 'work', 'plan', 'schedule', 'cleanup-report.md');
          if (!hasNonEmptyFile(reportFile)) {
            return {
              ok: false,
              detail: 'declared SCHEDULE_STATUS: CLEANUP_DONE, but non-empty "work/plan/schedule/cleanup-report.md" does not exist on disk',
            };
          }
          const resStateFile = path.join(ctrlRoot, `.${ctx.slug}`, 'resource-state.json');
          if (!hasNonEmptyFile(resStateFile)) {
            return {
              ok: false,
              detail: `declared SCHEDULE_STATUS: CLEANUP_DONE, but non-empty ".${ctx.slug}/resource-state.json" does not exist on disk`,
            };
          }
        }
        return { ok: true };
      }
      if (ctx.hasExplicitCwd && !fs.existsSync(path.join(safeControlRoot(ctx.cwd, ctx.slug), `.${ctx.slug}`, 'budget.json'))) {
        return {
          ok: false,
          detail: `declared SCHEDULE_STATUS, but ".${ctx.slug}/budget.json" does not exist on disk`,
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, ensure budget.json (or cleanup-report.md for CLEANUP_DONE) exists on disk and include "SCHEDULE_STATUS: APPROVED|QUEUED|CACHE_HIT|BUDGET_EXHAUSTED|CLEANUP_DONE".'}`,
  },

  arch: {
    check: (text, ctx) => {
      const m = /ARCH_STATUS:\s*(READY|BLOCKED)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "ARCH_STATUS: READY" (or BLOCKED)' };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const hasArch =
          hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'plan', 'framework')) ||
          hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'framework'));
        if (!hasArch) {
          return {
            ok: false,
            detail: 'claimed ARCH_STATUS: READY, but no non-empty interface/spec file exists under "work/plan/framework/" or "work/framework/" on disk',
          };
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write framework specs/interfaces under work/plan/framework/ or work/framework/ and include "ARCH_STATUS: READY".'}`,
  },

  dev: {
    check: (text, ctx) => {
      const m = /DEV_STATUS:\s*(READY_FOR_INTEGRATION|REVISED|BLOCKED)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "DEV_STATUS: READY_FOR_INTEGRATION" (or REVISED/BLOCKED)' };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd && !hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'framework'))) {
        return {
          ok: false,
          detail: 'claimed DEV_STATUS ready, but no non-empty module file exists under "work/framework/" on disk',
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write framework code under work/framework/ and include "DEV_STATUS: READY_FOR_INTEGRATION" (or REVISED/BLOCKED).'}`,
  },

  integrator: {
    check: (text, ctx) => {
      const m = /INTEGRATION_STATUS:\s*(PIPELINE_READY|REVISED|BLOCKED)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "INTEGRATION_STATUS: PIPELINE_READY" (or REVISED/BLOCKED)' };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd && !hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'framework'))) {
        return {
          ok: false,
          detail: 'claimed INTEGRATION_STATUS ready, but no non-empty pipeline file exists under "work/framework/" on disk',
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, assemble the smoke pipeline under work/framework/ and include "INTEGRATION_STATUS: PIPELINE_READY" (or REVISED/BLOCKED).'}`,
  },

  reproducer: {
    check: (text, ctx) => {
      if (!/REPRO_VERDICT:\s*(REPRODUCIBLE|NON_REPRODUCIBLE)/i.test(text)) {
        return {
          ok: false,
          detail: 'missing explicit "REPRO_VERDICT: REPRODUCIBLE" or "REPRO_VERDICT: NON_REPRODUCIBLE"',
        };
      }
      if (ctx.hasExplicitCwd && !hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'repro-reports'))) {
        return {
          ok: false,
          detail: 'declared REPRO_VERDICT in text, but no non-empty reproduction report exists under "work/repro-reports/" on disk',
        };
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write your clean-room verification report under work/repro-reports/ and include "REPRO_VERDICT: REPRODUCIBLE" or "NON_REPRODUCIBLE".'}`,
  },

  foundry: {
    check: (text, ctx) => {
      const m = /FOUNDRY_STATUS:\s*(FORGED|REUSED_EXISTING|BLOCKED)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "FOUNDRY_STATUS: FORGED|REUSED_EXISTING|BLOCKED"' };
      }
      const status = m[1].toUpperCase();
      if (status === 'REUSED_EXISTING' || status === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const ownPath = ownershipFilePath(ctx.cwd);
        if (!fs.existsSync(ownPath)) {
          return {
            ok: false,
            detail: `claimed FOUNDRY_STATUS: FORGED, but "${ownPath}" was not found on disk — run forge-agent-cli.mjs to register ownership`,
          };
        }
        const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);
        const hasWorkspaceSkill = hasNonEmptyFileIn(path.join(ctrlRoot, `.${ctx.slug}`, 'custom-skills'));
        const hasPkgSkill = hasPluginExtSkill(ctx.slug);
        if (!hasWorkspaceSkill && !hasPkgSkill) {
          return {
            ok: false,
            detail: `claimed FOUNDRY_STATUS: FORGED, but no forged SKILL.md was found under ".${ctx.slug}/custom-skills/" or plugin skills/`,
          };
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, run forge-agent-cli.mjs and include "FOUNDRY_STATUS: FORGED" or "FOUNDRY_STATUS: REUSED_EXISTING".'}`,
  },

  curator: {
    check: (text, ctx) => {
      const m = /CURATOR_STATUS:\s*(AWAITING_RETRO_APPROVAL|PROPOSED|APPLIED|AUTO_APPLIED|SKIPPED|READY|BLOCKED|NEEDS_INPUT)/i.exec(
        text
      );
      if (!m) {
        return {
          ok: false,
          detail:
            'missing "CURATOR_STATUS: AWAITING_RETRO_APPROVAL|PROPOSED|APPLIED|AUTO_APPLIED|SKIPPED|READY|BLOCKED"',
        };
      }
      const status = m[1].toUpperCase();
      if (status === 'BLOCKED' || status === 'NEEDS_INPUT') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const ctrlRoot = safeControlRoot(ctx.cwd, ctx.slug);
        const localReport = path.join(ctx.cwd, 'work', 'plan', 'RETRO_REPORT.md');
        const mainReport = path.join(ctrlRoot, 'work', 'plan', 'RETRO_REPORT.md');
        const hasLocalReport = hasNonEmptyFile(localReport) && fs.readFileSync(localReport, 'utf8').trim().length > 0;
        const hasMainReport = hasNonEmptyFile(mainReport) && fs.readFileSync(mainReport, 'utf8').trim().length > 0;
        const hasHistory = hasNonEmptyFile(path.join(ctrlRoot, `.${ctx.slug}`, 'memory', 'retro-history.jsonl'));

        if (status === 'AWAITING_RETRO_APPROVAL' || status === 'PROPOSED') {
          if (!hasLocalReport && !hasMainReport) {
            return {
              ok: false,
              detail: `claimed CURATOR_STATUS: ${status}, but non-empty "work/plan/RETRO_REPORT.md" was not found on disk — run "research-ledger-cli.mjs retro propose" first`,
            };
          }
        } else if (!hasLocalReport && !hasMainReport && !hasHistory) {
          return {
            ok: false,
            detail: `claimed CURATOR_STATUS: ${status}, but neither non-empty "work/plan/RETRO_REPORT.md" nor ".${ctx.slug}/memory/retro-history.jsonl" exists on disk`,
          };
        }

        const reportTargets = [];
        if (hasLocalReport) reportTargets.push(localReport);
        if (hasMainReport && mainReport !== localReport) reportTargets.push(mainReport);
        for (const targetReport of reportTargets) {
          const violations = inspectSingleHumanMarkdown(
            targetReport,
            RETRO_REPORT_REL_PATH,
            RETRO_REPORT_MAX_LINES,
            RETRO_REPORT_MAX_CODE_LINES
          );
          if (violations.length > 0) {
            const first = violations[0];
            return {
              ok: false,
              detail: `retro report purity check failed (${first.rule}): ${first.detail}`,
            };
          }
          const lines = fs.readFileSync(targetReport, 'utf8').replace(/\r\n/g, '\n').split('\n');
          for (let i = 0; i < lines.length; i++) {
            for (const re of RETRO_EXTRA_JARGON_PATTERNS) {
              const jm = re.exec(lines[i]);
              if (jm) {
                return {
                  ok: false,
                  detail: `retro report purity check failed (MACHINE_JARGON_FORBIDDEN): "${RETRO_REPORT_REL_PATH}:${i + 1}" contains forbidden internal retro jargon "${jm[0]}".`,
                };
              }
            }
          }
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, run "retro propose" to write plain-Chinese work/plan/RETRO_REPORT.md (<=55 lines) and include "CURATOR_STATUS: AWAITING_RETRO_APPROVAL|PROPOSED|APPLIED|BLOCKED".'}`,
  },

  visualizer: {
    check: (text, ctx) => {
      const m = /\bVISUAL_STATUS:\s*(READY_FOR_CRITIQUE|REVISED|BLOCKED)/i.exec(text);
      if (!m) return { ok: false, detail: 'missing "VISUAL_STATUS: READY_FOR_CRITIQUE|REVISED|BLOCKED"' };
      if (m[1].toUpperCase() === 'BLOCKED' || !ctx.hasExplicitCwd) return { ok: true };
      return verifyVisualizerTurnArtifacts({ cwd: ctx.cwd, status: m[1].toUpperCase() });
    },
    missingReason: (s, d) =>
      `DELIVERY_CONTRACT_UNMET (${s}): ${d || 'Before finishing, write contracts/figure-contract.json, export vectors + *_gray.png + figure-manifest.json under work/figures/<T>/, pass viz-check --strict, and include "VISUAL_STATUS: READY_FOR_CRITIQUE|REVISED|BLOCKED".'}`,
  },

  illustrator: {
    check: (text, ctx) => {
      const m = /\bHERO_VISUAL_STATUS:\s*(READY_FOR_CRITIQUE|REVISED|BLOCKED)/i.exec(text);
      if (!m) return { ok: false, detail: 'missing "HERO_VISUAL_STATUS: READY_FOR_CRITIQUE|REVISED|BLOCKED"' };
      if (m[1].toUpperCase() === 'BLOCKED' || !ctx.hasExplicitCwd) return { ok: true };
      return verifyIllustratorTurnArtifacts({ cwd: ctx.cwd, status: m[1].toUpperCase() });
    },
    missingReason: (s, d) =>
      `DELIVERY_CONTRACT_UNMET (${s}): ${d || 'Before finishing, compile or surgically refine 6-layer editable SVG + 1:1 PDF/PNG + *_gray.png + overview-manifest.json under work/overview/<T>/, pass hero-viz-check --strict, and include "HERO_VISUAL_STATUS: READY_FOR_CRITIQUE|REVISED|BLOCKED".'}`,
  },

  theorist: {
    check: (text, ctx) => {
      const m = /\bTHEORY_STATUS:\s*(VERIFIED|COMPLEXITY_AND_BOUNDARY_READY|REVISED|BLOCKED)/i.exec(text);
      if (!m) return { ok: false, detail: 'missing "THEORY_STATUS: VERIFIED|COMPLEXITY_AND_BOUNDARY_READY|REVISED|BLOCKED"' };
      if (m[1].toUpperCase() === 'BLOCKED' || !ctx.hasExplicitCwd) return { ok: true };
      return verifyTheoristTurnArtifacts({ cwd: ctx.cwd, status: m[1].toUpperCase() });
    },
    missingReason: (s, d) =>
      `DELIVERY_CONTRACT_UNMET (${s}): ${d || 'Before finishing, write THEORY_ANALYSIS.md (<=90 lines) + theory-manifest.json (+ verify_theory.py & verification-report.json for THEOREM_PROVEN) under work/theory/<T>/, pass theory-check --strict, and include "THEORY_STATUS: VERIFIED|COMPLEXITY_AND_BOUNDARY_READY|REVISED|BLOCKED".'}`,
  },

  'art-critic': {
    check: (text, ctx) => {
      const m = /ART_VERDICT:\s*(PASS|REVISE_LAYOUT|REVISE_PALETTE|REVISE_TYPOGRAPHY|REVISE_STORYTELLING|REVISE_DETAIL)/i.exec(text);
      if (!m) return { ok: false, detail: 'missing explicit "ART_VERDICT: PASS|REVISE_LAYOUT|REVISE_PALETTE|REVISE_TYPOGRAPHY|REVISE_STORYTELLING|REVISE_DETAIL"' };
      if (!ctx.hasExplicitCwd) return { ok: true };
      return verifyArtCriticTurnArtifacts({ cwd: ctx.cwd, verdict: m[1].toUpperCase(), turnStartMs: ctx.turnStartMs || 0 });
    },
    missingReason: (s, d) =>
      `DELIVERY_CONTRACT_UNMET (${s}): ${d || 'Before finishing, write a <=25-line blind visual critique (documenting color + *_gray.png + superiority/detail checks) under work/visual-reviews/ and include "ART_VERDICT: PASS|REVISE_LAYOUT|REVISE_PALETTE|REVISE_TYPOGRAPHY|REVISE_STORYTELLING|REVISE_DETAIL".'}`,
  },

  // --- 3 Legacy v0.2.0 Aliases (100% Backward Compatible) ---
  planner: {
    check: (text, ctx) => {
      const m = /PLAN_STATUS:\s*(READY|NEEDS_INPUT)/i.exec(text);
      if (!m) {
        return { ok: false, detail: 'missing "PLAN_STATUS: READY" (or NEEDS_INPUT)' };
      }
      if (m[1].toUpperCase() === 'NEEDS_INPUT') return { ok: true };
      if (!/ownership\.json/i.test(text)) {
        return { ok: false, detail: 'missing confirmation of ownership.json manifest path' };
      }
      if (ctx.hasExplicitCwd) {
        const ownPath = ownershipFilePath(ctx.cwd);
        if (!fs.existsSync(ownPath)) {
          return {
            ok: false,
            detail: `claimed PLAN_STATUS: READY, but "${ownPath}" was not found on disk — write it via write_file before finishing`,
          };
        }
        if (!hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'plan'))) {
          return {
            ok: false,
            detail: 'claimed PLAN_STATUS: READY, but no non-empty spec file exists under "work/plan/" on disk',
          };
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, include explicit "PLAN_STATUS: READY" (or NEEDS_INPUT) and write both work/plan/spec.md and ownership.json to disk.'}`,
  },

  producer: {
    check: (text, ctx) => {
      const m = /DELIVERABLE_STATUS:\s*(READY_FOR_AUDIT|REVISED|BLOCKED)/i.exec(text);
      if (!m) {
        return {
          ok: false,
          detail: 'missing "DELIVERABLE_STATUS: READY_FOR_AUDIT" (or REVISED/BLOCKED), output file paths, and self-check summary',
        };
      }
      if (m[1].toUpperCase() === 'BLOCKED') return { ok: true };
      if (ctx.hasExplicitCwd) {
        const hasOutput =
          hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'drafts')) ||
          hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'deliverables'));
        if (!hasOutput) {
          return {
            ok: false,
            detail: 'claimed deliverable is ready, but no non-empty file exists under "work/drafts/" or "work/deliverables/" on disk',
          };
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write your deliverable file and include "DELIVERABLE_STATUS: READY_FOR_AUDIT" (or REVISED/BLOCKED).'}`,
  },

  verifier: {
    check: (text, ctx) => {
      if (!/VERDICT:\s*(PASS|REVISE)/i.test(text)) {
        return {
          ok: false,
          detail: 'missing explicit "VERDICT: PASS" or "VERDICT: REVISE" (or 3-Strike "[escalate]" to @coordinator)',
        };
      }
      if (ctx.hasExplicitCwd) {
        if (!hasNonEmptyFileIn(path.join(ctx.cwd, 'work', 'reviews'))) {
          return {
            ok: false,
            detail: 'declared VERDICT in text, but no non-empty audit report file exists under "work/reviews/" on disk',
          };
        }
      }
      return { ok: true };
    },
    missingReason: (skillName, detail) =>
      `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail || 'Before finishing, write your structured report under work/reviews/ and include "VERDICT: PASS" or "VERDICT: REVISE".'}`,
  },
};

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const INTERIM_DIALOGUE_TAG_RE = /\[(?:ask|discuss|clarify|revise|challenge)\]/i;
const INTERIM_INNER_PEER_RE =
  /(?:^|[^a-zA-Z0-9._-])@(?:res-[a-z0-9_-]+|fw-[a-z0-9_-]+|ext-[a-z0-9_-]+|role-foundry|coordinator)\b/i;
const INTERIM_USER_LIAISON_RE = /(?:^|[^a-zA-Z0-9._-])@user-liaison\b/i;
const TERMINAL_ROLE_STATUS_RE =
  /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_STATUS\s*:|\b(?:REPRO_|ART_)?VERDICT\s*:|\bEVOLVE_DECISION\s*:|\b(?:KICKOFF_READY|AWAITING_USER_DECISION|USER_DECISION_REQUIRED|RETRO_APPROVAL_REQUIRED|MILESTONE_READY)\b/;

/**
 * v2.3 Inner-Loop Multi-Turn Dialogue Exemption: a worker turn whose output addresses an inner-loop peer
 * (`@res-controller`, `@coordinator`, `@res-*`, `@fw-*`, `@ext-*`; or `@user-liaison` strictly when the caller
 * is `@res-controller`) with an explicit interim dialogue tag (`[ask]`, `[discuss]`, `[clarify]`, `[revise]`,
 * `[challenge]`) — and does NOT claim `[done]`, a terminal `*_STATUS:` / `VERDICT:`, or an outer-loop
 * governance milestone (`KICKOFF_READY` / `AWAITING_USER_DECISION` / `USER_DECISION_REQUIRED` /
 * `RETRO_APPROVAL_REQUIRED`) — is an interim discussion turn and need not deliver final artifacts yet.
 */
export function isInterimDialogueTurn(texts, { role = '' } = {}) {
  const list = (Array.isArray(texts) ? texts : [texts]).filter((t) => typeof t === 'string' && t.trim());
  if (list.length === 0) return false;
  const joined = list.join('\n');
  if (/\[done\]/i.test(joined) || TERMINAL_ROLE_STATUS_RE.test(joined) || isStageAndBailTurnText(joined)) return false;
  const normRole = String(role || '').trim().replace(/^@+/, '').toLowerCase();
  const baseRole = baseShardRole(normRole);
  const canAddressLiaisonInterim = !normRole || baseRole === 'res-controller' || baseRole === 'controller';
  if (!canAddressLiaisonInterim && INTERIM_USER_LIAISON_RE.test(joined)) {
    return false;
  }
  return list.some(
    (t) =>
      INTERIM_DIALOGUE_TAG_RE.test(t) &&
      (INTERIM_INNER_PEER_RE.test(t) || (canAddressLiaisonInterim && INTERIM_USER_LIAISON_RE.test(t)))
  );
}

function expectedSuffixesForWorkerRole(workerRole) {
  const role = String(workerRole || '').toLowerCase();
  const base = baseShardRole(role);
  if (!role) return [];
  if (base === 'res-controller') return ['controller'];
  if (isVisualizerRole(role, base)) return ['visualizer'];
  if (isIllustratorRole(role, base)) return ['illustrator'];
  if (isTheoristRole(role, base)) return ['theorist'];
  if (isArtCriticRole(role, base)) return ['art-critic'];
  if (isVerifierRole(role, base)) return ['reviewer', 'verifier'];
  if (isReproducerRole(role, base)) return ['reproducer'];
  if (isCuratorRole(role, base)) return ['curator'];
  if (base === 'res-lead') return ['lead', 'planner'];
  if (base === 'lead-planner' || base.endsWith('-planner') || base === 'planner') return ['planner', 'lead'];
  if (base === 'res-librarian') return ['librarian'];
  if (base === 'res-methodologist') return ['methodologist'];
  if (base === 'res-specialist') return ['specialist'];
  if (base === 'producer' || base.endsWith('-producer')) return ['producer'];
  if (base === 'res-synthesizer') return ['synthesizer'];
  if (base === 'res-evolver') return ['evolver'];
  if (base === 'res-scheduler') return ['scheduler'];
  if (base === 'fw-architect') return ['arch'];
  if (base === 'fw-developer') return ['dev'];
  if (base === 'fw-integrator') return ['integrator'];
  if (base === 'role-foundry') return ['foundry'];
  if (base.startsWith('ext-')) return [base];
  return [];
}

function extractRoleFromInlineBriefOrText(text, slug) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const escapedSlug = escapeRegExp(slug);
  if (!new RegExp(`\\[swarm:${escapedSlug}\\]`, 'i').test(text)) return null;
  const m = /\bYou are\s+`?@?(res-[a-z0-9_-]+|fw-[a-z0-9_-]+|role-foundry|ext-[a-z0-9_-]+)`?(?=$|[^a-z0-9_-])/i.exec(
    text
  );
  return m ? m[1].toLowerCase() : null;
}

function evalContractWithStageGuard(contract, text, ctx) {
  if (isStageAndBailTurnText(text)) {
    return { ok: false, detail: STAGE_BAIL_DETAIL };
  }
  const wRole = String(ctx?.workerRole || '').toLowerCase();
  const adapterCheck = runDomainAdapterStopCheck({
    adapterId: ctx?.domainAdapterId,
    mainRoot: safeControlRoot(ctx.cwd, ctx.slug),
    workerRole: wRole,
    text,
  });
  if (adapterCheck && !adapterCheck.ok) return adapterCheck;
  const wBase = baseShardRole(wRole);
  if (wRole && wBase !== 'res-controller' && !isArtCriticRole(wRole, wBase) && /\bART_VERDICT\s*:\s*(?:PASS|REVISE_LAYOUT|REVISE_PALETTE|REVISE_TYPOGRAPHY|REVISE_STORYTELLING|REVISE_DETAIL)\b/i.test(text)) {
    return { ok: false, detail: `Zero-Trust Anti-Impersonation Guard: worker "@${wRole}" cannot issue or forge "ART_VERDICT:" (reserved exclusively for read-only "@res-art-critic")` };
  }
  if (wRole && wBase !== 'res-controller' && !isIllustratorRole(wRole, wBase) && /\bHERO_VISUAL_STATUS\s*:\s*(?:READY_FOR_CRITIQUE|REVISED|BLOCKED)\b/i.test(text)) {
    return { ok: false, detail: `Zero-Trust Anti-Impersonation Guard: worker "@${wRole}" cannot issue or forge "HERO_VISUAL_STATUS:" (reserved exclusively for "@res-illustrator")` };
  }
  if (wRole && wBase !== 'res-controller' && !isTheoristRole(wRole, wBase) && /\bTHEORY_STATUS\s*:\s*(?:VERIFIED|COMPLEXITY_AND_BOUNDARY_READY|REVISED|BLOCKED)\b/i.test(text)) {
    return { ok: false, detail: `Zero-Trust Anti-Impersonation Guard: worker "@${wRole}" cannot issue or forge "THEORY_STATUS:" (reserved exclusively for "@res-theorist")` };
  }
  const raw = contract.check(text, ctx);
  return typeof raw === 'boolean' ? { ok: raw } : raw;
}

function readPortableBoardContext(cwd, slug, workerRole, sessionId, { isSubagentStop = false } = {}) {
  const ctrlRoot = safeControlRoot(cwd, slug);
  const boardDir = path.join(ctrlRoot, `.${slug}`, 'board');
  const rosterPath = path.join(boardDir, 'roster.json');
  const messagesPath = path.join(boardDir, 'messages.jsonl');

  let rosterMembers = null;
  let revokedSet = new Set();
  if (fs.existsSync(rosterPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
      if (isPlainObject(parsed?.members)) {
        rosterMembers = parsed.members;
        if (Array.isArray(parsed.revokedInstanceIds)) {
          revokedSet = new Set(parsed.revokedInstanceIds.filter((x) => typeof x === 'string' && x.trim()));
        }
      } else if (isPlainObject(parsed)) {
        rosterMembers = parsed;
      }
    } catch {
      rosterMembers = null;
    }
  }

  let matchedRole = workerRole || null;
  let memberEntry = null;
  if (rosterMembers) {
    if (matchedRole && Object.hasOwn(rosterMembers, matchedRole) && isPlainObject(rosterMembers[matchedRole])) {
      memberEntry = rosterMembers[matchedRole];
    } else if (!matchedRole && sessionId) {
      for (const [mName, mVal] of Object.entries(rosterMembers)) {
        if (FORBIDDEN_OBJECT_KEYS.has(mName) || !isPlainObject(mVal)) continue;
        if (mVal.cliSessionId === sessionId || mVal.sessionId === sessionId) {
          matchedRole = mName;
          memberEntry = mVal;
          break;
        }
      }
    }
    if (!matchedRole && isSubagentStop) {
      const workingNonCtrl = [];
      const activeSnapNonCtrl = [];
      let workingCtrl = null;
      let activeSnapCtrl = null;
      for (const [mName, mVal] of Object.entries(rosterMembers)) {
        if (FORBIDDEN_OBJECT_KEYS.has(mName) || !isPlainObject(mVal)) continue;
        const isSubRunner = mVal.runner === 'subagent' || mVal.executionMode === 'subagent';
        const isRevoked =
          Boolean(mVal.credentialRevokedAt) ||
          (typeof mVal.instanceId === 'string' && Boolean(mVal.instanceId) && revokedSet.has(mVal.instanceId));
        if (!isSubRunner || mVal.snapshotActiveTurn !== true || isRevoked) continue;
        if (mVal.state === 'working') {
          if (mName === 'res-controller') workingCtrl = mVal;
          else workingNonCtrl.push([mName, mVal]);
        } else if (mVal.state === 'waiting') {
          if (mName === 'res-controller') activeSnapCtrl = mVal;
          else activeSnapNonCtrl.push([mName, mVal]);
        }
      }
      if (workingNonCtrl.length === 1 && activeSnapNonCtrl.length === 0) {
        [matchedRole, memberEntry] = workingNonCtrl[0];
      } else if (workingNonCtrl.length === 0 && workingCtrl && activeSnapNonCtrl.length === 0) {
        matchedRole = 'res-controller';
        memberEntry = workingCtrl;
      } else if (workingNonCtrl.length === 0 && activeSnapNonCtrl.length === 1) {
        [matchedRole, memberEntry] = activeSnapNonCtrl[0];
      } else if (workingNonCtrl.length === 0 && activeSnapNonCtrl.length === 0 && activeSnapCtrl) {
        matchedRole = 'res-controller';
        memberEntry = activeSnapCtrl;
      }
    }
  }

  const turnTexts = [];
  let lastWakeSeq = Number.isFinite(Number(memberEntry?.turnStartSeq)) ? Number(memberEntry.turnStartSeq) : -1;
  if (matchedRole && fs.existsSync(messagesPath)) {
    try {
      const rawLines = fs.readFileSync(messagesPath, 'utf8').trim().split(/\r?\n/).filter(Boolean);
      const parsedMsgs = [];
      for (const line of rawLines) {
        try {
          parsedMsgs.push(JSON.parse(line));
        } catch {
          /* skip malformed line */
        }
      }
      if (lastWakeSeq < 0) {
        const base = baseShardRole(matchedRole);
        for (const m of parsedMsgs) {
          if (!isPlainObject(m) || m.agent === matchedRole) continue;
          const mentions = Array.isArray(m.mentions) ? m.mentions : [];
          const txt = typeof m.text === 'string' ? m.text : '';
          const hit =
            mentions.includes(matchedRole) ||
            mentions.includes(base) ||
            mentions.includes('all') ||
            new RegExp(`@(?:${escapeRegExp(matchedRole)}|${escapeRegExp(base)}|all)\\b`, 'i').test(txt);
          if (hit && Number.isFinite(Number(m.seq))) {
            lastWakeSeq = Math.max(lastWakeSeq, Number(m.seq));
          }
        }
      }
      for (const m of parsedMsgs) {
        if (!isPlainObject(m) || m.agent !== matchedRole) continue;
        const seqNum = Number(m.seq ?? 0);
        if (lastWakeSeq < 0 || seqNum > lastWakeSeq) {
          if (typeof m.text === 'string' && m.text.trim()) {
            turnTexts.push(m.text);
          }
        }
      }
    } catch {
      /* ignore board read errors */
    }
  }

  return {
    matchedRole,
    memberEntry,
    lastWakeSeq,
    turnTexts,
  };
}

function isSubagentStopEvent(payload) {
  const ev = String(payload?.hook_event_name || payload?.hookEventName || payload?.event || '')
    .trim()
    .toLowerCase();
  return ev === 'subagentstop' || ev === 'subagent_stop';
}

function isTopLevelPortableStopEvent(payload) {
  if (isSubagentStopEvent(payload)) return false;
  const ev = String(payload?.hook_event_name || payload?.hookEventName || payload?.event || '')
    .trim()
    .toLowerCase();
  if (ev === 'stop' || ev === 'afteragent' || ev === 'after_agent' || ev === 'session.idle') {
    return true;
  }
  const act = String(payload?.agent_action_name || '')
    .trim()
    .toLowerCase();
  return act === 'post_cascade_response';
}

function isSubpathOrSame(baseAbs, targetAbs) {
  const rel = path.relative(baseAbs, targetAbs);
  if (!rel || rel === '.') return true;
  return !rel.startsWith(`..${path.sep}`) && rel !== '..' && !rel.startsWith('../') && !path.isAbsolute(rel) && !/^[a-zA-Z]:/.test(rel);
}

function isVerifiedExternalRegularTranscript(rawPath, canonicalRoot, slug) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return false;
  let lst = null;
  try {
    lst = fs.lstatSync(rawPath);
  } catch {
    return false;
  }
  if (!lst || lst.isSymbolicLink() || !lst.isFile() || lst.size === 0) return false;
  const realTp = resolveDeepestRealPath(path.resolve(rawPath));
  const realMain = resolveDeepestRealPath(path.resolve(canonicalRoot));
  if (isSubpathOrSame(path.join(realMain, 'work'), realTp)) return false;
  if (isSubpathOrSame(path.join(realMain, `.${slug}`), realTp)) return false;
  return true;
}

function isSessionBoundToSwarmWorker(canonicalRoot, slug, sessionId) {
  if (!sessionId) return false;
  const rosterPath = path.join(path.resolve(canonicalRoot), `.${slug}`, 'board', 'roster.json');
  if (!fs.existsSync(rosterPath)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(rosterPath, 'utf8'));
    const members = isPlainObject(parsed?.members) ? parsed.members : isPlainObject(parsed) ? parsed : null;
    if (!members) return false;
    const normSess = String(sessionId).trim();
    const lowerSess = normSess.toLowerCase();
    for (const [mName, mVal] of Object.entries(members)) {
      if (FORBIDDEN_OBJECT_KEYS.has(mName) || !isPlainObject(mVal)) continue;
      if (mName.toLowerCase() === lowerSess) return true;
      if (mVal.cliSessionId === normSess || mVal.sessionId === normSess) return true;
    }
  } catch {
    return false;
  }
  return false;
}

function tryCertifyTopLevelCoordinatorYield(
  resolvedCwd,
  payload,
  slug,
  { norm = null, isAntigravity = false, verifiedAntigravityCoordinator = false, stateless = false } = {}
) {
  if (stateless) return;
  if (isSubagentStopEvent(payload)) return;
  if (String(process.env.EUREKA_SWARM_WORKER_MODE || '').trim().toLowerCase() === 'cli') return;
  const rawEnvRole = String(process.env.EUREKA_SWARM_ROLE || '')
    .trim()
    .replace(/^@+/, '')
    .toLowerCase();
  if (rawEnvRole && rawEnvRole !== 'coordinator' && rawEnvRole !== 'orchestrator' && rawEnvRole !== 'user-liaison') return;
  if (payload?.subagent_type || payload?.parent_session_id || payload?.parent_tool_use_id || payload?.parent_thread_id) return;
  const rawTranscriptCandidate = String(payload?.transcript_path || payload?.transcriptPath || '').trim();
  if (rawTranscriptCandidate) {
    const subCheck = inspectTranscriptSubagentIdentity(rawTranscriptCandidate, slug);
    if (subCheck.isSubagent || subCheck.role) return;
  }
  if (payload?.agent_type || payload?.agent) {
    const ai = normalizeAgentTypeToRole(String(payload?.agent_type || payload?.agent), slug);
    if (!ai || !ai.isCoordinator) return;
  }

  let canonicalRoot;
  try {
    const wt = readWorktreeLink(path.resolve(resolvedCwd), slug);
    if (wt.isWorktree) return;
    const procWt = readWorktreeLink(path.resolve(process.cwd()), slug);
    if (procWt.isWorktree) return;
    canonicalRoot = wt.mainRoot;
  } catch {
    return;
  }

  if (hasActiveWorkingCliWorker(canonicalRoot, slug)) return;

  if (isAntigravity) {
    if (!verifiedAntigravityCoordinator) return;
    if (
      payload?.continuationActive === true ||
      payload?.terminationReason !== 'NO_TOOL_CALL' ||
      payload?.fullyIdle === false
    ) {
      return;
    }
    if (!isVerifiedExternalRegularTranscript(payload?.transcriptPath, canonicalRoot, slug)) {
      return;
    }
  } else {
    if (!isTopLevelPortableStopEvent(payload)) return;
    const rawTp = payload?.transcript_path ?? payload?.transcriptPath;
    let hasValidExternalTranscript = false;
    if (rawTp !== undefined && rawTp !== null && String(rawTp).trim() !== '') {
      if (!isVerifiedExternalRegularTranscript(String(rawTp), canonicalRoot, slug)) return;
      hasValidExternalTranscript = true;
    }
    const sessId = String(
      norm?.sessionId ||
        payload?.session_id ||
        payload?.conversation_id ||
        payload?.trajectory_id ||
        payload?.sessionID ||
        ''
    ).trim();
    if (sessId && isSessionBoundToSwarmWorker(canonicalRoot, slug, sessId)) return;
    if (!hasValidExternalTranscript) {
      if (sessId.length < 4 || !/^[a-zA-Z0-9._:-]+$/.test(sessId)) return;
      const assistantMsg = String(
        norm?.lastAssistantMessage ||
          payload?.last_assistant_message ||
          payload?.response ||
          payload?.assistant_message ||
          ''
      ).trim();
      if (!assistantMsg) return;
    }
  }

  try {
    recordHostHookSessionStamp(
      canonicalRoot,
      {
        host: norm?.host || (isAntigravity ? 'antigravity' : ''),
        sessionId: String(norm?.sessionId || payload?.conversationId || payload?.session_id || ''),
        transcriptPath: String(payload?.transcript_path || payload?.transcriptPath || ''),
      },
      slug
    );
    markDecisionTurnYielded(canonicalRoot, slug);
    markRetroTurnYielded(canonicalRoot, slug);
  } catch {
    /* non-fatal yield certification */
  }
}

function readStopGateRecord(sessionOrConvKey) {
  const gateDir = path.join(stateRoot(), 'stop-gate');
  fs.mkdirSync(gateDir, { recursive: true });
  const recordFile = path.join(gateDir, `${sanitizeId(sessionOrConvKey)}.json`);
  const rec = Object.create(null);
  if (fs.existsSync(recordFile)) {
    try {
      const parsedRec = JSON.parse(fs.readFileSync(recordFile, 'utf8'));
      if (isPlainObject(parsedRec)) {
        for (const [k, v] of Object.entries(parsedRec)) {
          if (!FORBIDDEN_OBJECT_KEYS.has(k) && typeof v === 'string') rec[k] = v;
        }
      }
    } catch { /* reset corrupt gate record */ }
  }
  return { rec, recordFile };
}

function evaluatePortableStopContract(payload, options, slug) {
  const norm = normalizeStopInput(payload, options.argv || [], options.host || null);
  const resolvedCwd = path.resolve(options.cwd || norm.cwd || process.cwd());
  const stateless = Boolean(options.stateless);

  // Priority 1: `options.explicitRole` or `process.env.EUREKA_SWARM_ROLE` (Mode A O(1))
  const rawExplicit = options.explicitRole ?? process.env.EUREKA_SWARM_ROLE ?? '';
  const portEnv = parsePortableRoleIdentity(String(rawExplicit), slug, false);
  const envRoleInfo = portEnv.matched ? { role: portEnv.role, isCoordinator: portEnv.isCoordinator, active: true } : normalizeExplicitRoleEnv(rawExplicit, slug);
  if (envRoleInfo.active && envRoleInfo.isCoordinator) {
    tryCertifyTopLevelCoordinatorYield(resolvedCwd, payload, slug, { norm, stateless });
    return {};
  }

  // Priority 2: Host `agent_type` (`eureka-research-swarm-reviewer` -> `res-reviewer`, `eureka-research-swarm-art-critic` -> `res-art-critic`)
  const rawAgentInfo = !envRoleInfo.active ? normalizeAgentTypeToRole(norm.agentType, slug) : null;
  const portAgent = !envRoleInfo.active && !rawAgentInfo?.matchedPlugin ? parsePortableRoleIdentity(norm.agentType, slug, true) : null;
  const agentRoleInfo = portAgent?.matched ? { role: portAgent.role, isCoordinator: portAgent.isCoordinator, matchedPlugin: true } : rawAgentInfo;
  if (agentRoleInfo && agentRoleInfo.isCoordinator) {
    tryCertifyTopLevelCoordinatorYield(resolvedCwd, payload, slug, { norm, stateless });
    return {};
  }

  const hasExplicitCwd =
    (typeof options.cwd === 'string' && options.cwd.trim().length > 0) ||
    Boolean(process.env.EUREKA_SWARM_CWD) ||
    (typeof payload?.cwd === 'string' && payload.cwd.trim().length > 0) ||
    (Array.isArray(payload?.workspace_roots) && payload.workspace_roots.length > 0);

  let worktreeWorker = null;
  try {
    const wt = readWorktreeLink(resolvedCwd, slug);
    if (wt.isWorktree && wt.worker) worktreeWorker = wt.worker;
  } catch {
    /* ignore */
  }

  // Priority: `EUREKA_SWARM_ROLE` -> bound `worktreeInfo.worker` -> portable `transcript_path` subagent -> `agent_type` -> inline `[swarm:<slug>]` brief -> board `roster.json`
  const isSubStop = isSubagentStopEvent(payload);
  const portableTranscriptPath = String(payload?.transcript_path || norm.transcriptPath || '').trim();
  const transcriptSubInfo =
    !envRoleInfo.active && !worktreeWorker && portableTranscriptPath
      ? inspectTranscriptSubagentIdentity(portableTranscriptPath, slug)
      : { isSubagent: false, role: null };
  const inlineBriefRole =
    !envRoleInfo.active &&
    !worktreeWorker &&
    !transcriptSubInfo.role &&
    !(agentRoleInfo && agentRoleInfo.matchedPlugin) &&
    (isSubStop || transcriptSubInfo.isSubagent)
      ? extractRoleFromInlineBriefOrText(norm.lastAssistantMessage, slug)
      : null;
  const prioritizedCandidate = envRoleInfo.active
    ? envRoleInfo.role
    : worktreeWorker ||
      transcriptSubInfo.role ||
      (agentRoleInfo && agentRoleInfo.matchedPlugin ? agentRoleInfo.role : null) ||
      inlineBriefRole;

  const isForeignNamespacedAgent = Boolean(
    norm.agentType && norm.agentType.includes(':') && (!agentRoleInfo || !agentRoleInfo.matchedPlugin)
  );
  const boardCtx = readPortableBoardContext(resolvedCwd, slug, prioritizedCandidate, norm.sessionId, {
    isSubagentStop: isSubStop && !isForeignNamespacedAgent,
  });
  const workerRole = prioritizedCandidate || boardCtx.matchedRole;
  if (!workerRole) {
    const hasSubagentHint = Boolean(
      (norm.agentType && norm.agentType.trim()) ||
        transcriptSubInfo.isSubagent ||
        payload?.parent_thread_id ||
        payload?.parent_session_id
    );
    const hasAntigravityTranscript =
      typeof payload?.transcriptPath === 'string' && fs.existsSync(payload.transcriptPath);
    if (!hasSubagentHint && !hasAntigravityTranscript) {
      tryCertifyTopLevelCoordinatorYield(resolvedCwd, payload, slug, { norm, stateless });
      return {};
    }
    if (transcriptSubInfo.isSubagent && !hasAntigravityTranscript) {
      return {};
    }
    return null; // Fall back to Priority 3 (Antigravity transcriptPath)
  }

  if (norm.reentered) {
    return {};
  }

  const expectedSuffixes = expectedSuffixesForWorkerRole(workerRole);
  if (expectedSuffixes.length === 0) {
    return {};
  }
  const loadedRoleSuffix = expectedSuffixes[0];
  const loadedSkill = loadedRoleSuffix.startsWith('ext-') ? loadedRoleSuffix : `${slug}-${loadedRoleSuffix}`;
  const contract = loadedRoleSuffix.startsWith('ext-')
    ? buildExtRoleContract(loadedRoleSuffix)
    : Object.hasOwn(ROLE_CONTRACTS, loadedRoleSuffix)
      ? ROLE_CONTRACTS[loadedRoleSuffix]
      : null;
  if (!contract) {
    return {};
  }

  const assistantText =
    typeof options.assistantText === 'string' ? options.assistantText : norm.lastAssistantMessage;
  const combinedParts = [];
  if (assistantText && assistantText.trim()) combinedParts.push(assistantText);
  for (const bt of boardCtx.turnTexts) combinedParts.push(bt);
  const combined = combinedParts.join('\n');
  const trimmedAssistant = (assistantText || boardCtx.turnTexts[boardCtx.turnTexts.length - 1] || '').trim();

  if (isInterimDialogueTurn(combinedParts, { role: workerRole })) {
    return {};
  }

  if (
    trimmedAssistant.endsWith('?') ||
    trimmedAssistant.endsWith('？') ||
    /NEEDS_INPUT|STATUS:\s*BLOCKED|\[escalate\]/i.test(combined) ||
    (loadedRoleSuffix !== 'lead' &&
      loadedRoleSuffix !== 'controller' &&
      /USER_DECISION_REQUIRED|AWAITING_USER_DECISION/i.test(combined) &&
      hasNonEmptyFile(path.join(safeControlRoot(resolvedCwd, slug), 'work', 'plan', 'DECISION_BRIEF.md')))
  ) {
    return {};
  }

  const sessionKey = norm.sessionId || `${workerRole}-${path.basename(resolvedCwd)}`;
  const turnMarker =
    options.turnId ||
    norm.turnId ||
    (boardCtx.lastWakeSeq >= 0 ? `seq${boardCtx.lastWakeSeq}` : `w${boardCtx.memberEntry?.wakeCount ?? 0}`);
  const frictionTurnMarker = options.frictionTurnMarker || turnMarker;
  const turnKey = `${turnMarker}:${loadedSkill}`;

  const effectiveWorkerCwd =
    typeof boardCtx.memberEntry?.cwd === 'string' && fs.existsSync(boardCtx.memberEntry.cwd)
      ? path.resolve(boardCtx.memberEntry.cwd)
      : resolvedCwd;

  const turnStartMs = Number(options.turnStartMs || payload?.turnStartMs || (boardCtx.memberEntry?.turnStartedAt ? Date.parse(boardCtx.memberEntry.turnStartedAt) : 0)) || 0;
  const ctx = {
    cwd: effectiveWorkerCwd,
    hasExplicitCwd,
    slug,
    workerRole,
    turnStartMs,
    domainAdapterId: activeDomainAdapterId(boardCtx.memberEntry),
  };

  let rec = null;
  let recordFile = '';
  if (!options.stateless) {
    ({ rec, recordFile } = readStopGateRecord(sessionKey));
    if (Object.hasOwn(rec, turnKey) && rec[turnKey]) {
      if (rec[turnKey] === 'blocked_once') {
        const reNorm = evalContractWithStageGuard(contract, combined, ctx);
        if (!reNorm?.ok) {
          maybeRecordStopGateFriction({ cwd: effectiveWorkerCwd, role: workerRole, turnMarker: frictionTurnMarker, detail: reNorm?.detail, roleSuffix: loadedRoleSuffix, ctx, skip: Boolean(options._skipGateFriction) });
        }
      }
      return {};
    }
  }

  const normalized = evalContractWithStageGuard(contract, combined, ctx);

  if (normalized?.ok) {
    if (rec && recordFile) {
      rec[turnKey] = 'met';
      fs.writeFileSync(recordFile, JSON.stringify(rec, null, 2));
    }
    return {};
  }

  maybeRecordStopGateFriction({ cwd: effectiveWorkerCwd, role: workerRole, turnMarker: frictionTurnMarker, detail: normalized?.detail, roleSuffix: loadedRoleSuffix, ctx, skip: Boolean(options._skipGateFriction) });

  if (rec && recordFile) {
    rec[turnKey] = 'blocked_once';
    fs.writeFileSync(recordFile, JSON.stringify(rec, null, 2));
  }
  return {
    decision: 'continue',
    reason: `${contract.missingReason(loadedSkill, normalized?.detail)} (This gate blocks at most once per turn.)`,
  };
}

export function evaluateStopContract(payload, options = {}) {
  const slug = pluginSlug();

  // Never let untrusted stdin `agent_type` bypass or override a genuine Antigravity `transcriptPath` payload (`C7`)
  const hasRealTranscriptPayload =
    !options.explicitRole &&
    !process.env.EUREKA_SWARM_ROLE &&
    typeof payload?.transcriptPath === 'string' &&
    fs.existsSync(payload.transcriptPath);

  const isNativeAntigravityPayload =
    hasRealTranscriptPayload ||
    (!options.explicitRole &&
      !process.env.EUREKA_SWARM_ROLE &&
      !payload?.agent_type &&
      !payload?.agent &&
      !payload?.subagent_type &&
      (payload?.terminationReason !== undefined || payload?.transcriptPath !== undefined));

  if (!isNativeAntigravityPayload) {
    const portableRes = evaluatePortableStopContract(payload || {}, options, slug);
    if (portableRes !== null) {
      return portableRes;
    }
  }

  // Priority 3: Native Antigravity `transcriptPath` JSONL evaluation (100% preserved)
  if (
    payload?.continuationActive === true ||
    payload?.terminationReason !== 'NO_TOOL_CALL' ||
    payload?.fullyIdle === false
  ) {
    return {};
  }

  const transcriptPath = payload?.transcriptPath;
  const convId = payload?.conversationId || 'unknown';
  const antigravityCwd = path.resolve(options.cwd || payload?.cwd || process.cwd());
  if (typeof transcriptPath !== 'string' || !fs.existsSync(transcriptPath)) {
    return {};
  }

  // (a) Non-Worker / Developer Chat & Initial Coordinator Immunity:
  // Ordinary user chats (e.g. inspecting repo SKILL.md files) and initial `/swarm` coordinators
  // do not have an `@<role>` Swarm worker dispatch as their first input.
  const roleLookupId = payload?.conversationId ? convId : transcriptPath;
  const workerRole = detectSwarmWorkerRole(roleLookupId, transcriptPath);

  let rawTranscript = '';
  try {
    const tLst = fs.lstatSync(transcriptPath);
    if (tLst.isSymbolicLink() || !tLst.isFile()) return {};
    rawTranscript = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return {};
  }
  const rawLines = rawTranscript.trim().split('\n').filter(Boolean);
  const steps = [];
  for (const line of rawLines) {
    try {
      steps.push(JSON.parse(line));
    } catch {
      /* skip malformed line */
    }
  }
  if (steps.length === 0) return {};

  const escapedSlug = escapeRegExp(slug);
  const skillPathRe = new RegExp(`[/\\\\]skills[/\\\\](${escapedSlug}-([a-z0-9-]+))[/\\\\]SKILL\\.md$`, 'i');
  const customExtSkillRe = new RegExp(
    `\\.${escapedSlug}[/\\\\]custom-skills[/\\\\](ext-[a-z0-9][a-z0-9-]{1,19})[/\\\\]SKILL\\.md$`,
    'i'
  );
  const orchSkillPathRe = new RegExp(`[/\\\\]skills[/\\\\]${escapedSlug}[/\\\\]SKILL\\.md$`, 'i');
  const nativeSwarmSkillRe = /[/\\]native_swarm[/\\]SKILL\.md$/i;

  // Foreign Swarm Guard: never intercept workers explicitly belonging to another Swarm plugin
  const firstInputStep = steps.find((s) => typeof s?.content === 'string' && s.content.trim());
  const hasWorkerSwarmBriefTag = Boolean(
    firstInputStep && /\[swarm:[a-z0-9-]+\]/i.test(String(firstInputStep.content))
  );
  if (firstInputStep) {
    const swarmTagMatch = /\[swarm:([a-z0-9-]+)\]/i.exec(firstInputStep.content);
    if (swarmTagMatch && swarmTagMatch[1].toLowerCase() !== slug.toLowerCase()) {
      return {};
    }
  }

  // 1. Scan full session history for THIS plugin's built-in or dynamic `ext-*` role skill,
  //    mid-session Coordinator markers, + latest wakeup boundary
  const loadedSkillHistory = [];
  let lastWakeIdx = -1;
  let isCoordinator = false;

  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    if (st.type === 'USER_INPUT' || st.type === 'SYSTEM_MESSAGE' || st.type === 'WAKEUP') {
      lastWakeIdx = i;
    }
    if (
      st.type === 'USER_INPUT' &&
      typeof st.content === 'string' &&
      /^\s*(?:<[^>]+>\s*)*\/swarm\b/i.test(st.content)
    ) {
      isCoordinator = true;
    }
    if (Array.isArray(st.tool_calls)) {
      for (const tc of st.tool_calls) {
        const tName = tc?.name || '';
        const action = tc?.args?.action || tc?.arguments?.action || '';
        // (b) Mid-session Coordinator Immunity: `swarm{action:"title"}` is strictly coordinator-only
        if (tName === 'swarm' && action === 'title') {
          isCoordinator = true;
        }
        // An earlier completed `swarm_wait` marks the end of the previous Swarm turn
        if (tName === 'swarm_wait' && i < steps.length - 1) {
          lastWakeIdx = Math.max(lastWakeIdx, i);
        }
        const p = tc?.args?.Path || tc?.arguments?.Path || '';
        if (typeof p === 'string' && p) {
          if (
            (tName === 'read_file' || tName === 'view_file' || !tName) &&
            (nativeSwarmSkillRe.test(p) || orchSkillPathRe.test(p))
          ) {
            isCoordinator = true;
          }
          const m = skillPathRe.exec(p);
          if (m) {
            loadedSkillHistory.push({
              skill: m[1].toLowerCase(),
              suffix: m[2].toLowerCase(),
            });
          } else {
            const cm = customExtSkillRe.exec(p);
            if (cm) {
              loadedSkillHistory.push({
                skill: cm[1].toLowerCase(),
                suffix: cm[1].toLowerCase(),
              });
            }
          }
        }
      }
    }
  }

  if (!workerRole) {
    // Only certify top-level user/coordinator transcript — never unrecognized subagents with `[swarm:...]` briefs
    // or subagents that loaded a worker role skill without explicit coordinator markers!
    if (!hasWorkerSwarmBriefTag && (isCoordinator || loadedSkillHistory.length === 0)) {
      tryCertifyTopLevelCoordinatorYield(antigravityCwd, payload, slug, {
        isAntigravity: true,
        verifiedAntigravityCoordinator: true,
        stateless: Boolean(options.stateless),
      });
    }
    return {};
  }

  if (isCoordinator) {
    tryCertifyTopLevelCoordinatorYield(antigravityCwd, payload, slug, {
      isAntigravity: true,
      verifiedAntigravityCoordinator: true,
      stateless: Boolean(options.stateless),
    });
    return {};
  }

  // Prefer the skill matching the worker's own roster identity when multiple skills were inspected
  const workerBaseRole = baseShardRole(workerRole);
  const expectedSuffixes = expectedSuffixesForWorkerRole(workerRole);
  let loadedSkill = null;
  let loadedRoleSuffix = null;

  for (const item of loadedSkillHistory) {
    if (expectedSuffixes.includes(item.suffix)) {
      loadedSkill = item.skill;
      loadedRoleSuffix = item.suffix;
    }
  }
  if (!loadedSkill && loadedSkillHistory.length > 0) {
    const latest = loadedSkillHistory[loadedSkillHistory.length - 1];
    loadedSkill = latest.skill;
    loadedRoleSuffix = latest.suffix;
  }

  // (c) Confirm session belongs to THIS plugin before enforcing role delivery contracts
  const belongsToPlugin =
    transcriptMatchesThisPlugin(rawTranscript, slug) || Boolean(loadedSkill && loadedRoleSuffix);
  if (!belongsToPlugin || !loadedSkill || !loadedRoleSuffix) {
    return {};
  }

  // Zero-Trust Anti-Self-Review & Anti-Impersonation Guard:
  // Non-verifier workers can NEVER pass Stop Gate using reviewer/verifier contracts,
  // and non-reproducer workers can NEVER pass Stop Gate using reproducer contracts.
  const impersonatingVerifier =
    (loadedRoleSuffix === 'reviewer' || loadedRoleSuffix === 'verifier') &&
    !isVerifierRole(workerRole, workerBaseRole);
  const impersonatingReproducer =
    loadedRoleSuffix === 'reproducer' && !isReproducerRole(workerRole, workerBaseRole);
  const impersonatingArtCritic =
    loadedRoleSuffix === 'art-critic' && !isArtCriticRole(workerRole, workerBaseRole);
  const impersonatingIllustrator =
    loadedRoleSuffix === 'illustrator' && !isIllustratorRole(workerRole, workerBaseRole);
  const impersonatingTheorist =
    loadedRoleSuffix === 'theorist' && !isTheoristRole(workerRole, workerBaseRole);

  let contract = null;
  if (impersonatingVerifier || impersonatingReproducer || impersonatingArtCritic || impersonatingIllustrator || impersonatingTheorist) {
    const ownPrimarySuffix = expectedSuffixes[0] || '';
    const ownSkillHint = ownPrimarySuffix.startsWith('ext-')
      ? `.${slug}/custom-skills/${ownPrimarySuffix}/SKILL.md`
      : ownPrimarySuffix
        ? `${slug}-${ownPrimarySuffix}`
        : `your assigned role skill`;
    contract = {
      check: () => ({
        ok: false,
        detail: `Zero-Trust Anti-Self-Review Guard: worker "@${workerRole}" cannot impersonate or satisfy Stop Gate via "${loadedSkill}". Load "${ownSkillHint}" and fulfill your own role's delivery contract instead of self-issuing review/repro verdicts`,
      }),
      missingReason: (skillName, detail) => `DELIVERY_CONTRACT_UNMET (${skillName}): ${detail}`,
    };
  } else if (loadedRoleSuffix.startsWith('ext-')) {
    contract = buildExtRoleContract(loadedRoleSuffix);
  } else if (Object.hasOwn(ROLE_CONTRACTS, loadedRoleSuffix)) {
    contract = ROLE_CONTRACTS[loadedRoleSuffix];
  }
  if (!contract) {
    return {};
  }

  // 2. Inspect ONLY the current turn's steps (after `lastWakeIdx`)
  const turnSteps = lastWakeIdx >= 0 ? steps.slice(lastWakeIdx + 1) : steps;
  let lastPlannerText = '';
  let lastBoardText = '';
  const allTexts = [];

  for (const st of turnSteps) {
    if (typeof st.content === 'string' && st.content) {
      allTexts.push(st.content);
      if (st.type === 'PLANNER_RESPONSE') lastPlannerText = st.content;
    }
    if (Array.isArray(st.tool_calls)) {
      for (const tc of st.tool_calls) {
        const tName = tc?.name || '';
        if (tName === 'ask_question' || tName === 'swarm_wait') {
          return {};
        }
        if (tName === 'post_message') {
          const boardMsg = tc?.args?.text || tc?.args?.message || tc?.arguments?.text || tc?.arguments?.message || '';
          if (typeof boardMsg === 'string' && boardMsg) {
            allTexts.push(boardMsg);
            lastBoardText = boardMsg;
          }
        }
      }
    }
  }

  const combined = allTexts.join('\n');
  const trimmedLast = (lastPlannerText || lastBoardText).trim();
  if (isInterimDialogueTurn(allTexts)) {
    return {};
  }
  if (
    !trimmedLast ||
    lastPlannerText.trim().endsWith('?') ||
    lastPlannerText.trim().endsWith('？') ||
    /NEEDS_INPUT|STATUS:\s*BLOCKED|\[escalate\]/i.test(combined)
  ) {
    return {};
  }

  const { rec, recordFile } = readStopGateRecord(convId);

  const boardSessionId =
    payload?.conversationId || payload?.session_id || payload?.sessionID || payload?.trajectory_id || convId;
  const boardCtx = readPortableBoardContext(antigravityCwd, slug, workerRole, boardSessionId, {
    isSubagentStop: false,
  });
  const ctx = {
    cwd: payload?.cwd ? path.resolve(payload.cwd) : process.cwd(),
    hasExplicitCwd: typeof payload?.cwd === 'string' && payload.cwd.trim().length > 0,
    slug,
    workerRole,
    turnStartMs: Number(options.turnStartMs || payload?.turnStartMs || 0) || 0,
    domainAdapterId: activeDomainAdapterId(boardCtx.memberEntry),
  };

  const turnKey = `${lastWakeIdx}:${loadedSkill}`;
  const agyTurnMarker = options.frictionTurnMarker || `agy-wake-${lastWakeIdx}`;
  if (Object.hasOwn(rec, turnKey) && rec[turnKey]) {
    if (rec[turnKey] === 'blocked_once') {
      const reNorm = evalContractWithStageGuard(contract, combined, ctx);
      if (!reNorm?.ok) {
        maybeRecordStopGateFriction({ cwd: ctx.cwd, role: workerRole, turnMarker: agyTurnMarker, detail: reNorm?.detail, roleSuffix: loadedRoleSuffix, ctx, skip: Boolean(options._skipGateFriction) });
      }
    }
    return {};
  }

  const normalized = evalContractWithStageGuard(contract, combined, ctx);

  if (normalized?.ok) {
    rec[turnKey] = 'met';
    fs.writeFileSync(recordFile, JSON.stringify(rec, null, 2));
    return {};
  }

  maybeRecordStopGateFriction({ cwd: ctx.cwd, role: workerRole, turnMarker: agyTurnMarker, detail: normalized?.detail, roleSuffix: loadedRoleSuffix, ctx, skip: Boolean(options._skipGateFriction) });

  rec[turnKey] = 'blocked_once';
  fs.writeFileSync(recordFile, JSON.stringify(rec, null, 2));
  return {
    decision: 'continue',
    reason: `${contract.missingReason(loadedSkill, normalized?.detail)} (This gate blocks at most once per turn.)`,
  };
}

const isMain = isDirectExecution(import.meta.filename);
if (isMain) {
  let raw = '';
  const argv = process.argv.slice(2);
  const explicitHost = parseHostFlag(argv);
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    raw += chunk;
  });
  process.stdin.on('end', () => {
    let payload = {};
    try {
      payload = JSON.parse(raw || '{}');
      const host = detectHostDialect(payload, argv, explicitHost);
      const result = evaluateStopContract(payload, { argv, host });
      const encoded = encodeStopDecision(host, result);
      if (encoded.stderr) process.stderr.write(encoded.stderr);
      if (encoded.stdout) process.stdout.write(encoded.stdout);
      if (encoded.exitCode !== 0) process.exit(encoded.exitCode);
    } catch (err) {
      const host = explicitHost || detectHostDialect(payload, argv) || 'antigravity';
      recordSwarmDiagnosticIncident(payload?.cwd || process.cwd(), {
        dimension: 'D2',
        severity: 'P1',
        code: 'HOOK_RUNTIME_ERROR',
        role: 'hook',
        module: 'plugin/hooks/stop-gate.mjs',
        humanSummary: `Stop 门禁钩子解析或执行异常：${err instanceof Error ? err.message : String(err)}`,
        detail: err instanceof Error ? err.stack || err.message : String(err),
        autoProtectionTaken: '已安全降级放行当前回合结束，避免阻塞宿主会话',
      });
      const encoded = encodeStopDecision(host, {});
      if (encoded.stdout) process.stdout.write(encoded.stdout);
    }
  });
}

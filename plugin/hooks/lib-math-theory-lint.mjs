/**
 * Eureka Research Swarm v3.3.0 — Mathematical Theory & Formal Advantage 7-Rule Static Gate (`lib-math-theory-lint.mjs`).
 *
 * Layer-0/1 foundation purity invariant: imports ONLY `node:crypto`, `node:fs`, `node:path`,
 * `./lib-swarm-scope.mjs`, and `./lib-figure-lint.mjs` (`CYCLES: []`, zero upward imports).
 *
 * Enforces:
 *   1. Strict 3-trigger hibernation (`COMPLETED` finalization in standard/ultra, `--with-paper-draft`, or explicit user request).
 *   2. Objective Anti-Mathiness dual-track (`THEOREM_PROVEN` vs `HONEST_COMPLEXITY_ONLY`).
 *   3. Exact AST/source `codeAnchor` binding, explicit `assumptionVsCodeGap`, `scriptSha256`-bound machine verification
 *      (`counterexamplesFound === 0`, `randomTrials >= 200` or zero-`sorry` formal solver), and failure boundary disclosure.
 */
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  atomicWriteJson,
  inspectTopicTheoryEligibility,
  isPlainObject,
  pluginSlug,
  readProjectConfig,
  resolveCanonicalProjectRoot,
} from './lib-swarm-scope.mjs';
import { HOST_PERSONAL_PATH_RE, ensureSafeInsideRoot, lineNumberAt } from './lib-figure-lint.mjs';

export { inspectTopicTheoryEligibility };

export const THEORY_ANALYSIS_MODES = Object.freeze(['THEOREM_PROVEN', 'HONEST_COMPLEXITY_ONLY']);
export const THEORY_WAKE_TRIGGERS = Object.freeze(['finalization', 'paper-draft', 'user-requested']);
export const THEORY_ARCHETYPES = Object.freeze([
  'equivalence_or_invariance',
  'comparative_advantage_decomposition',
  'convergence_or_stability',
  'complexity_and_lower_bound',
  'formal_system_or_security_guarantee',
  'honest_complexity_and_boundary',
]);

export const THEORY_LINT_RULES = Object.freeze({
  THEORY_MISSING_OR_INVALID_MANIFEST: 'THEORY_MISSING_OR_INVALID_MANIFEST',
  THEORY_CODE_ANCHOR_BROKEN: 'THEORY_CODE_ANCHOR_BROKEN',
  THEORY_ASSUMPTION_CODE_GAP_UNDECLARED: 'THEORY_ASSUMPTION_CODE_GAP_UNDECLARED',
  THEORY_UNVERIFIED_BY_SCRIPT: 'THEORY_UNVERIFIED_BY_SCRIPT',
  THEORY_MISSING_FAILURE_BOUNDARY: 'THEORY_MISSING_FAILURE_BOUNDARY',
  THEORY_VACUOUS_OR_HYPE_CLAIM: 'THEORY_VACUOUS_OR_HYPE_CLAIM',
  THEORY_LEAKED_PATH_OR_SECRET: 'THEORY_LEAKED_PATH_OR_SECRET',
});

const MODE_SET = new Set(THEORY_ANALYSIS_MODES);
const TRIGGER_SET = new Set(THEORY_WAKE_TRIGGERS);
const ARCHETYPE_SET = new Set(THEORY_ARCHETYPES);
const SECRET_API_KEY_RE = /\b(?:sk|rk)-[A-Za-z0-9_-]{12,}\b/;
const VACUOUS_MATH_HYPE_RE =
  /\b(?:unconditionally\s+optimal|universally\s+dominates(?:\s+all)?|zero\s+error\s+guaranteed|eliminates\s+all\s+(?:approximation\s+)?error|provably\s+optimal\s+under\s+all\s+distributions)\b/i;
const LEAN_SORRY_OR_ADMIT_RE = /(?:^|[^\w.])(?:sorry|admit)(?:$|[^\w.])/m;
const ALLOWED_CODE_ANCHOR_PREFIX_RE = /^work\/(?:topics\/[^/]+\/methods|framework|baselines|deliverables)\//;
const FINAL_STATUS_RE =
  /^(?:SUCCEEDED|CONCLUDED|FINALIZING|FINALIZED|COMPLETED|SOLVED|PROVEN|NEGATIVE_RESULT_VERIFIED|COUNTEREXAMPLE_FOUND|BOUNDARY_ESTABLISHED|READY_FOR_SYNTHESIS|SYNTHESIZING)$/i;
const PIVOTED_OR_INACTIVE_RE = /^(?:PIVOTED(?:_[A-Z0-9_]+)?|ELIMINATED|ABANDONED|DROPPED|SKIPPED|SUPERSEDED|QUEUED)$/i;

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
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function collectRegisteredTopics(rootAbs, slug, projObj) {
  const ctrlDir = path.join(rootAbs, `.${slug}`);
  const set = new Set();
  const add = (v) => {
    const s = typeof v === 'string' ? v.trim() : '';
    if (s && !s.includes('/') && !s.includes('\\') && s !== '__proto__' && s !== 'constructor' && s !== 'prototype') {
      set.add(s);
    }
  };
  add(projObj?.activeTopic);
  if (Array.isArray(projObj?.topics)) {
    for (const t of projObj.topics) add(typeof t === 'string' ? t : t?.topicId);
  }
  const port = readJsonObjSafe(path.join(ctrlDir, 'memory', 'portfolio.json'));
  if (port) {
    add(port.activeTopic);
    if (Array.isArray(port.topics)) for (const t of port.topics) add(typeof t === 'string' ? t : t?.topicId);
  }
  const memTopics = path.join(ctrlDir, 'memory', 'topics');
  const st = safeLstat(memTopics);
  if (st && !st.isSymbolicLink() && st.isDirectory()) {
    for (const ent of fs.readdirSync(memTopics, { withFileTypes: true })) {
      if (!ent.isSymbolicLink() && ent.isDirectory()) add(ent.name);
    }
  }
  if (set.size === 0 && projObj) set.add('T1');
  return { set, port, activeTopic: (typeof projObj?.activeTopic === 'string' && projObj.activeTopic.trim()) || [...set][0] || 'T1' };
}

export function resolveTopicTheoryPolicyPath(cwd = process.cwd(), topicId = 'T1', slug = pluginSlug()) {
  const rootAbs = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  return path.join(rootAbs, `.${slug}`, 'memory', 'topics', String(topicId || 'T1').trim(), 'theory-policy.json');
}

export function readTopicTheoryPolicy(cwd = process.cwd(), { topic = '', slug = pluginSlug() } = {}) {
  const rootAbs = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const projState = readProjectConfig(rootAbs, slug);
  const projObj = projState.exists && !projState.corrupt ? projState.project : null;
  const reg = collectRegisteredTopics(rootAbs, slug, projObj);
  const topicId = String(topic || reg.activeTopic || 'T1').trim();
  return readJsonObjSafe(resolveTopicTheoryPolicyPath(rootAbs, topicId, slug));
}

export function authorizeTopicTheoryAnalysis(
  cwd = process.cwd(),
  { topic = '', trigger = 'user-requested', note = '', slug = pluginSlug() } = {}
) {
  const rootAbs = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const projState = readProjectConfig(rootAbs, slug);
  if (!projState.exists || projState.corrupt || !isPlainObject(projState.project)) {
    const err = new Error(`Project manifest ".${slug}/project.json" is missing or corrupt.`);
    err.code = 'MISSING_PROJECT_MANIFEST';
    throw err;
  }
  const normTrigger = String(trigger || 'user-requested').trim().toLowerCase();
  if (!TRIGGER_SET.has(normTrigger)) {
    const err = new Error(`Invalid --trigger "${trigger}" (expected: ${THEORY_WAKE_TRIGGERS.join(' | ')}).`);
    err.code = 'INVALID_THEORY_TRIGGER';
    throw err;
  }
  const reg = collectRegisteredTopics(rootAbs, slug, projState.project);
  const topicId = String(topic || reg.activeTopic || 'T1').trim();
  if (!reg.set.has(topicId)) {
    const err = new Error(`Topic "${topicId}" is not registered (registered: [${[...reg.set].join(', ')}]).`);
    err.code = 'UNREGISTERED_TOPIC_PATH_FORBIDDEN';
    throw err;
  }
  const policyPath = resolveTopicTheoryPolicyPath(rootAbs, topicId, slug);
  fs.mkdirSync(path.dirname(policyPath), { recursive: true });
  const policy = {
    schemaVersion: '1.0',
    topicId,
    authorized: true,
    trigger: normTrigger,
    note: String(note || '').replace(/\r?\n+/g, ' ').trim().slice(0, 240),
    authorizedAt: new Date().toISOString(),
  };
  atomicWriteJson(policyPath, policy);
  return {
    ok: true,
    topicId,
    trigger: normTrigger,
    policyPath: path.relative(rootAbs, policyPath).replace(/\\/g, '/'),
    policy,
  };
}

export function evaluateTheoristLaunchGate(cwd = process.cwd(), { topic = '', slug = pluginSlug() } = {}) {
  const elig = inspectTopicTheoryEligibility(cwd, { topic, slug });
  return elig.eligible
    ? { ok: true, code: 'OK', topicId: elig.topicId, trigger: elig.trigger }
    : { ok: false, code: elig.code, topicId: elig.topicId, reason: elig.reason };
}

function scanSecretsPathsAndHype(rawText, relFile, pushError) {
  const lines = String(rawText || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (HOST_PERSONAL_PATH_RE.test(lines[i])) {
      pushError(THEORY_LINT_RULES.THEORY_LEAKED_PATH_OR_SECRET, relFile, i + 1, 'Hardcoded personal machine path detected in theory artifact.');
    }
    if (SECRET_API_KEY_RE.test(lines[i])) {
      pushError(THEORY_LINT_RULES.THEORY_LEAKED_PATH_OR_SECRET, relFile, i + 1, 'Plaintext API secret token (sk-...) detected in theory artifact.');
    }
    const hypeMatch = VACUOUS_MATH_HYPE_RE.exec(lines[i]);
    if (hypeMatch) {
      pushError(
        THEORY_LINT_RULES.THEORY_VACUOUS_OR_HYPE_CLAIM,
        relFile,
        i + 1,
        `Vacuous mathiness / unconditional hype phrase "${hypeMatch[0]}" is forbidden; state exact assumptions and failure boundaries instead.`
      );
    }
  }
}

function verifySingleCodeAnchor(rootAbs, anchor, label, relManifest, pushError) {
  if (!isPlainObject(anchor)) {
    pushError(THEORY_LINT_RULES.THEORY_CODE_ANCHOR_BROKEN, relManifest, 1, `Claim "${label}" is missing required codeAnchor { file, symbol, lineStart, lineEnd }.`);
    return;
  }
  const relFile = String(anchor.file || '').trim().replace(/\\/g, '/').replace(/^\.\/+/, '');
  const symbol = String(anchor.symbol || '').trim();
  const lineStart = Number(anchor.lineStart);
  const lineEnd = Number(anchor.lineEnd);
  if (!relFile || !ALLOWED_CODE_ANCHOR_PREFIX_RE.test(relFile) || !symbol || !Number.isInteger(lineStart) || !Number.isInteger(lineEnd) || lineStart < 1 || lineEnd < lineStart) {
    pushError(
      THEORY_LINT_RULES.THEORY_CODE_ANCHOR_BROKEN,
      relManifest,
      1,
      `Claim "${label}" has invalid codeAnchor (${JSON.stringify(anchor)}); must reference real winning code under work/topics/<T>/methods/ or work/framework/ with valid lineStart..lineEnd and symbol.`
    );
    return;
  }
  const candidateAbs = path.resolve(rootAbs, relFile);
  const safe = ensureSafeInsideRoot(rootAbs, candidateAbs);
  const st = safe.ok ? safeLstat(candidateAbs) : null;
  if (!safe.ok || !st || st.isSymbolicLink() || !st.isFile()) {
    pushError(THEORY_LINT_RULES.THEORY_CODE_ANCHOR_BROKEN, relManifest, 1, `Claim "${label}" codeAnchor file "${relFile}" does not exist as a regular file inside workspace.`);
    return;
  }
  const srcLines = fs.readFileSync(candidateAbs, 'utf8').split(/\r?\n/);
  if (lineEnd > srcLines.length) {
    pushError(THEORY_LINT_RULES.THEORY_CODE_ANCHOR_BROKEN, relManifest, 1, `Claim "${label}" codeAnchor lineEnd (${lineEnd}) exceeds "${relFile}" line count (${srcLines.length}).`);
    return;
  }
  const slice = srcLines.slice(lineStart - 1, lineEnd).join('\n');
  if (!slice.includes(symbol)) {
    pushError(THEORY_LINT_RULES.THEORY_CODE_ANCHOR_BROKEN, relManifest, 1, `Claim "${label}" codeAnchor symbol "${symbol}" was not found in "${relFile}" lines ${lineStart}..${lineEnd}.`);
  }
}

export function lintTopicTheoryBundle(rootAbs, topicDirAbs, topicId, { strict = false } = {}) {
  const errors = [];
  const warnings = [];
  const relBase = path.relative(rootAbs, topicDirAbs).replace(/\\/g, '/');
  const pushError = (rule, file, line, detail) => errors.push({ rule, path: file, file, line, detail });

  const mdRel = `${relBase}/THEORY_ANALYSIS.md`;
  const mdAbs = path.join(topicDirAbs, 'THEORY_ANALYSIS.md');
  const mdStat = safeLstat(mdAbs);
  if (!mdStat || mdStat.isSymbolicLink() || !mdStat.isFile()) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, mdRel, 1, `Missing required human-readable "${mdRel}" (<=90 lines).`);
  } else {
    const mdText = fs.readFileSync(mdAbs, 'utf8');
    const mdLines = mdText.replace(/\r?\n$/, '').split(/\r?\n/);
    if (!mdText.trim()) {
      pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, mdRel, 1, `"${mdRel}" cannot be empty.`);
    } else if (mdLines.length > 90) {
      pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, mdRel, 91, `"${mdRel}" exceeds 90-line conciseness ceiling (${mdLines.length} lines > 90).`);
    }
    scanSecretsPathsAndHype(mdText, mdRel, pushError);
  }

  const manRel = `${relBase}/theory-manifest.json`;
  const manAbs = path.join(topicDirAbs, 'theory-manifest.json');
  const manStat = safeLstat(manAbs);
  if (!manStat || manStat.isSymbolicLink() || !manStat.isFile()) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, manRel, 1, `Missing required structured "${manRel}".`);
    return { errors, warnings, mode: null };
  }

  const rawMan = fs.readFileSync(manAbs, 'utf8');
  scanSecretsPathsAndHype(rawMan, manRel, pushError);
  let man;
  try {
    man = JSON.parse(rawMan);
  } catch (e) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, manRel, 1, `Invalid JSON in "${manRel}": ${e.message}`);
    return { errors, warnings, mode: null };
  }
  if (!isPlainObject(man) || !MODE_SET.has(String(man.mode || ''))) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, manRel, 1, `"${manRel}" must declare mode as "THEOREM_PROVEN" or "HONEST_COMPLEXITY_ONLY".`);
    return { errors, warnings, mode: null };
  }
  if (topicId && typeof man.topicId === 'string' && man.topicId.trim() !== topicId) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, manRel, 1, `"${manRel}" topicId "${man.topicId}" mismatches directory topic "${topicId}".`);
  }

  const comp = man.complexityBill;
  if (!isPlainObject(comp) || typeof comp.time !== 'string' || !comp.time.trim() || typeof comp.space !== 'string' || !comp.space.trim()) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_FAILURE_BOUNDARY, manRel, 1, `"${manRel}" must include complexityBill { time, space } (e.g. "O(N log N)").`);
  }
  const boundaries = Array.isArray(man.failureBoundaries) ? man.failureBoundaries.filter((b) => typeof b === 'string' && b.trim().length >= 8) : [];
  if (boundaries.length === 0) {
    pushError(THEORY_LINT_RULES.THEORY_MISSING_FAILURE_BOUNDARY, manRel, 1, `"${manRel}" must disclose at least 1 concrete failure/degradation boundary in failureBoundaries[].`);
  }

  const claims = Array.isArray(man.claims) ? man.claims : [];
  if (claims.length === 0 || claims.length > 4) {
    pushError(
      THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST,
      manRel,
      1,
      `"${manRel}" claims[] must contain 1..4 focused claims/items (got ${claims.length}; avoid mathiness bloat).`
    );
  }

  let hasTheoremArchetype = false;
  for (let idx = 0; idx < claims.length; idx++) {
    const c = claims[idx];
    const cid = isPlainObject(c) && typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `claim[${idx}]`;
    if (!isPlainObject(c) || typeof c.title !== 'string' || !c.title.trim() || !ARCHETYPE_SET.has(String(c.archetype || ''))) {
      pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, manRel, 1, `Claim "${cid}" must specify non-empty title and valid archetype (${THEORY_ARCHETYPES.join(', ')}).`);
      continue;
    }
    if (c.archetype !== 'honest_complexity_and_boundary') hasTheoremArchetype = true;
    verifySingleCodeAnchor(rootAbs, c.codeAnchor, cid, manRel, pushError);

    if (man.mode === 'THEOREM_PROVEN' && c.archetype !== 'honest_complexity_and_boundary') {
      const assumps = Array.isArray(c.assumptions) ? c.assumptions.filter((a) => typeof a === 'string' && a.trim().length >= 4) : [];
      const gap = typeof c.assumptionVsCodeGap === 'string' ? c.assumptionVsCodeGap.trim() : '';
      if (assumps.length === 0 || gap.length < 10) {
        pushError(
          THEORY_LINT_RULES.THEORY_ASSUMPTION_CODE_GAP_UNDECLARED,
          manRel,
          1,
          `Theorem claim "${cid}" must declare non-empty assumptions[] AND assumptionVsCodeGap (>=10 chars explaining exact or approximate code realization).`
        );
      }
    }
  }

  if (man.mode === 'THEOREM_PROVEN') {
    if (!hasTheoremArchetype) {
      pushError(THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, manRel, 1, `mode="THEOREM_PROVEN" requires at least 1 claim with a theorem archetype (or use mode="HONEST_COMPLEXITY_ONLY").`);
    }
    const scriptName = typeof man.verificationScript === 'string' && man.verificationScript.trim() ? path.basename(man.verificationScript.trim()) : 'verify_theory.py';
    const scriptRel = `${relBase}/${scriptName}`;
    const scriptAbs = path.join(topicDirAbs, scriptName);
    const scriptStat = safeLstat(scriptAbs);
    let actualSha = '';
    if (!scriptStat || scriptStat.isSymbolicLink() || !scriptStat.isFile()) {
      pushError(THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT, scriptRel, 1, `mode="THEOREM_PROVEN" requires executable verification script "${scriptRel}".`);
    } else {
      const scriptBuf = fs.readFileSync(scriptAbs);
      const scriptText = scriptBuf.toString('utf8');
      actualSha = sha256Hex(scriptBuf);
      scanSecretsPathsAndHype(scriptText, scriptRel, pushError);
      if (/\.(?:lean|v)$/i.test(scriptName)) {
        const sorryHit = LEAN_SORRY_OR_ADMIT_RE.exec(scriptText);
        if (sorryHit) {
          pushError(THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT, scriptRel, lineNumberAt(scriptText, sorryHit.index), `Formal proof "${scriptRel}" contains forbidden placeholder sorry/admit.`);
        }
      }
    }

    const repRel = `${relBase}/verification-report.json`;
    const repAbs = path.join(topicDirAbs, 'verification-report.json');
    const repObj = readJsonObjSafe(repAbs);
    if (!repObj) {
      pushError(THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT, repRel, 1, `Missing or invalid "${repRel}" produced by running "${scriptName}".`);
    } else {
      if (actualSha && String(repObj.scriptSha256 || '').trim().toLowerCase() !== actualSha.toLowerCase()) {
        pushError(THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT, repRel, 1, `"${repRel}" scriptSha256 does not match current "${scriptName}" SHA-256 (re-run verification script after edits).`);
      }
      if (repObj.allChecksPassed !== true || Number(repObj.counterexamplesFound) !== 0) {
        pushError(THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT, repRel, 1, `"${repRel}" must confirm allChecksPassed === true and counterexamplesFound === 0.`);
      }
      const trials = Number(repObj.randomTrials || 0);
      const solverOk = repObj.solverVerified === true;
      if (!solverOk && (!Number.isInteger(trials) || trials < 200)) {
        pushError(THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT, repRel, 1, `"${repRel}" must run randomTrials >= 200 Monte-Carlo falsification checks (or solverVerified === true).`);
      }
    }
  } else if (strict && safeLstat(path.join(topicDirAbs, 'verify_theory.py'))) {
    scanSecretsPathsAndHype(fs.readFileSync(path.join(topicDirAbs, 'verify_theory.py'), 'utf8'), `${relBase}/verify_theory.py`, pushError);
  }

  return { errors, warnings, mode: man.mode };
}

export function runTheoryCheck({ cwd = process.cwd(), topic = '', dir = '', strict = false, slug = pluginSlug() } = {}) {
  const rootAbs = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const targets = [];
  if (dir) {
    const dirAbs = path.resolve(rootAbs, String(dir));
    const safe = ensureSafeInsideRoot(rootAbs, dirAbs);
    if (!safe.ok) {
      return { ok: false, code: 'OUTSIDE_WORKSPACE', strict, checkedTopics: [], errors: [{ rule: THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, path: String(dir), file: String(dir), line: 1, detail: safe.reason || 'Target directory escapes workspace root.' }], warnings: [], summary: 'THEORY_CHECK_FAILED: target escapes workspace.' };
    }
    targets.push({ topicId: path.basename(dirAbs), abs: dirAbs });
  } else if (topic) {
    const cleanT = String(topic).trim();
    const topicAbs = path.resolve(rootAbs, 'work', 'theory', cleanT);
    const safe = ensureSafeInsideRoot(rootAbs, topicAbs);
    if (!safe.ok || !safeLstat(topicAbs)) {
      return { ok: false, code: 'NO_THEORY_DIR', strict, checkedTopics: [], errors: [{ rule: THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, path: `work/theory/${cleanT}`, file: `work/theory/${cleanT}`, line: 1, detail: safe.ok ? `Theory bundle directory "work/theory/${cleanT}" does not exist.` : safe.reason }], warnings: [], summary: `THEORY_CHECK_FAILED: missing work/theory/${cleanT}` };
    }
    targets.push({ topicId: cleanT, abs: topicAbs });
  } else {
    const theoryRoot = path.join(rootAbs, 'work', 'theory');
    const st = safeLstat(theoryRoot);
    if (st && !st.isSymbolicLink() && st.isDirectory()) {
      for (const ent of fs.readdirSync(theoryRoot, { withFileTypes: true })) {
        if (!ent.isSymbolicLink() && ent.isDirectory()) targets.push({ topicId: ent.name, abs: path.join(theoryRoot, ent.name) });
      }
    }
  }

  if (targets.length === 0) {
    return { ok: !strict, code: strict ? 'NO_THEORY_DIR' : 'OK_EMPTY', strict, checkedTopics: [], errors: [], warnings: [], summary: strict ? 'THEORY_CHECK_FAILED: no work/theory/<T> bundle found.' : 'THEORY_CHECK_OK: no theory bundle present.' };
  }

  const errors = [];
  const warnings = [];
  const checkedTopics = [];
  const modes = {};
  for (const t of targets) {
    const st = safeLstat(t.abs);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) {
      errors.push({ rule: THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, path: `work/theory/${t.topicId}`, file: `work/theory/${t.topicId}`, line: 1, detail: 'Symlink or non-directory under work/theory/ is forbidden.' });
      continue;
    }
    checkedTopics.push(t.topicId);
    const res = lintTopicTheoryBundle(rootAbs, t.abs, dir ? '' : t.topicId, { strict });
    if (res.mode) modes[t.topicId] = res.mode;
    errors.push(...res.errors);
    warnings.push(...res.warnings);
  }
  const ok = errors.length === 0 && (!strict || warnings.length === 0);
  return {
    ok,
    code: ok ? 'OK' : 'THEORY_LINT_FAILED',
    strict,
    checkedTopics,
    modes,
    errors,
    warnings,
    summary: ok ? `THEORY_CHECK_PASSED: verified [${checkedTopics.join(', ')}] (${JSON.stringify(modes)}).` : `THEORY_CHECK_FAILED: ${errors.length} error(s) across [${checkedTopics.join(', ')}].`,
  };
}

export function lintWorkspaceTheory(cwd = process.cwd(), { strict = false, slug = pluginSlug() } = {}) {
  const rootAbs = resolveCanonicalProjectRoot(path.resolve(cwd), slug);
  const theoryRoot = path.join(rootAbs, 'work', 'theory');
  const st = safeLstat(theoryRoot);
  if (!st) return [];
  if (st.isSymbolicLink() || !st.isDirectory()) {
    return [{ rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE', path: 'work/theory', detail: 'work/theory must be a regular directory.' }];
  }
  const entries = fs.readdirSync(theoryRoot, { withFileTypes: true });
  if (entries.length === 0) return [];
  const violations = [];
  for (const ent of entries) {
    const rel = `work/theory/${ent.name}`;
    if (ent.isSymbolicLink() || !ent.isDirectory()) {
      violations.push({ rule: THEORY_LINT_RULES.THEORY_MISSING_OR_INVALID_MANIFEST, path: rel, detail: `"${rel}" under work/theory/ must be a topic directory.` });
      continue;
    }
    const hasCore = safeLstat(path.join(theoryRoot, ent.name, 'theory-manifest.json')) || safeLstat(path.join(theoryRoot, ent.name, 'THEORY_ANALYSIS.md'));
    if (!hasCore && !strict) continue;
    const res = lintTopicTheoryBundle(rootAbs, path.join(theoryRoot, ent.name), ent.name, { strict });
    for (const e of res.errors) violations.push({ rule: e.rule, path: e.path || e.file, detail: e.detail });
  }
  return violations;
}

export function verifyTheoristTurnArtifacts({ cwd = process.cwd(), status = 'VERIFIED', slug = pluginSlug() } = {}) {
  const res = runTheoryCheck({ cwd, strict: true, slug });
  if (!res.ok || res.checkedTopics.length === 0) {
    const first = res.errors[0];
    return {
      ok: false,
      detail: first ? `theory-check --strict failed (${first.rule} at ${first.file}:${first.line}): ${first.detail}` : 'missing work/theory/<T>/{THEORY_ANALYSIS.md, theory-manifest.json} artifacts on disk',
    };
  }
  const modeValues = Object.values(res.modes);
  if (status === 'VERIFIED' && !modeValues.includes('THEOREM_PROVEN')) {
    return {
      ok: false,
      detail: 'THEORY_STATUS: VERIFIED requires mode="THEOREM_PROVEN" backed by verify_theory.py & verification-report.json; for pure engineering complexity analysis report "THEORY_STATUS: COMPLEXITY_AND_BOUNDARY_READY" instead.',
    };
  }
  return { ok: true };
}

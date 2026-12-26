import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  BUILTIN_ROSTER_BASE_SET,
  EXPLICIT_ROLE_SUFFIX_MAP,
  checkSwarmOwnership,
  inspectTopicTheoryEligibility,
  isTheoristRole,
  parsePortableRoleIdentity,
} from '../plugin/hooks/lib-swarm-scope.mjs';
import { CANONICAL_ROLE_PARTITIONS } from '../plugin/hooks/lib-workspace-policy.mjs';
import {
  THEORY_ANALYSIS_MODES,
  THEORY_ARCHETYPES,
  THEORY_LINT_RULES,
  THEORY_WAKE_TRIGGERS,
  authorizeTopicTheoryAnalysis,
  evaluateTheoristLaunchGate,
  initProjectWorkspace,
  runTheoryCheck,
  verifyTheoristTurnArtifacts,
  buildProjectPortal,
  checkWorkspaceLayout,
} from '../plugin/hooks/research-ledger-cli.mjs';
import { evaluateStopContract } from '../plugin/hooks/stop-gate.mjs';
import { parseWorkerAddSpecsAndCheckGovernance, roleToSkillFolderName } from '../plugin/hooks/lib-swarm-reactor.mjs';
import { ROLE_SUFFIX_META, buildAllHostConfigs, parseSkillFrontmatter } from '../scripts/host-adapters.mjs';
import { HOOK_MODULE_LINE_CEILINGS, validateHooksArchitectureContract, validatePlugin } from '../scripts/validate-plugin.mjs';
import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const SLUG = 'eureka-research-swarm';

function makeTmpSandbox(prefix = 'eureka-v33-theory-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(dir, 'ws');
  const state = path.join(dir, 'state');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(state, { recursive: true });
  return {
    dir,
    ws,
    state,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function resolvePythonBin() {
  for (const bin of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
    try {
      execFileSync(bin, ['-c', 'import sys; assert sys.version_info >= (3, 8)'], { stdio: 'ignore' });
      return bin;
    } catch {
      /* continue */
    }
  }
  return null;
}

function markTopicStatus(ws, topicId, status, extraBb = {}) {
  const bbPath = path.join(ws, `.${SLUG}`, 'memory', 'topics', topicId, 'blackboard.json');
  const bb = fs.existsSync(bbPath) ? JSON.parse(fs.readFileSync(bbPath, 'utf8')) : { topicId };
  bb.status = status;
  Object.assign(bb, extraBb);
  fs.mkdirSync(path.dirname(bbPath), { recursive: true });
  fs.writeFileSync(bbPath, JSON.stringify(bb, null, 2), 'utf8');
}

test('T3301_V33. [v3.3.0 19-Role SSOT Parity, 55-Module Acyclic Graph & Line Ceilings] Verifies @res-theorist registration across all 9 hosts and zero cycles', () => {
  const val = validatePlugin(PLUGIN_DIR);
  assert.equal(val.ok, true, `validatePlugin errors: ${val.errors.join('; ')}`);
  assert.equal(val.warnings.length, 0, `validatePlugin warnings: ${val.warnings.join('; ')}`);
  const archErrors = [];
  const arch = validateHooksArchitectureContract(PLUGIN_DIR, archErrors);
  assert.deepEqual(archErrors, []);
  assert.equal(arch.checkedModules, RELEASE_HOOK_COUNT);
  assert.deepEqual(arch.cycles, []);

  for (const [modName, maxLines] of Object.entries(HOOK_MODULE_LINE_CEILINGS)) {
    const raw = fs.readFileSync(path.join(PLUGIN_DIR, 'hooks', modName), 'utf8');
    const lines = raw.replace(/\r?\n$/, '').split(/\r?\n/).length;
    assert.ok(lines <= maxLines, `${modName} has ${lines} lines (> ${maxLines} ceiling)`);
  }

  const thText = fs.readFileSync(path.join(PLUGIN_DIR, 'skills', `${SLUG}-theorist`, 'SKILL.md'), 'utf8');
  const thLines = thText.trimEnd().split(/\r?\n/).length;
  assert.ok(thLines >= 64 && thLines <= 84, `theorist/SKILL.md has ${thLines} lines (expected 64..84)`);
  const fm = parseSkillFrontmatter(thText);
  assert.equal(fm.ok, true);
  assert.match(fm.description, /Internal worker role spec/i);
  assert.equal(/\$PLUGIN_ROOT[\\/]/.test(thText), false);

  const playbookLines = fs
    .readFileSync(path.join(PLUGIN_DIR, 'skills', SLUG, 'references', 'research-design', '08-mathematical-analysis-playbook.md'), 'utf8')
    .trimEnd()
    .split(/\r?\n/).length;
  assert.ok(playbookLines <= 80, `08-mathematical-analysis-playbook.md has ${playbookLines} lines (expected <=80)`);

  assert.equal(isTheoristRole('res-theorist'), true);
  assert.equal(isTheoristRole('res-theorist-1'), true);
  assert.equal(isTheoristRole('res-reviewer'), false);
  assert.equal(BUILTIN_ROSTER_BASE_SET.has('res-theorist'), true);
  assert.equal(EXPLICIT_ROLE_SUFFIX_MAP.get('theorist'), 'res-theorist');
  assert.equal(parsePortableRoleIdentity('eureka-research-swarm-theorist', SLUG).role, 'res-theorist');
  assert.equal(roleToSkillFolderName('res-theorist', SLUG), `${SLUG}-theorist`);
  assert.deepEqual(CANONICAL_ROLE_PARTITIONS['res-theorist'].ownedGlobs, ['work/theory/**']);
  assert.equal(ROLE_SUFFIX_META.theorist.rosterName, 'res-theorist');

  const hostCfg = buildAllHostConfigs({ pluginDir: PLUGIN_DIR, runtimeDir: PLUGIN_DIR });
  assert.equal(Object.keys(hostCfg.claude.agents).length, 19);
  assert.ok(hostCfg.claude.agents['res-theorist.md']);
  assert.match(hostCfg.cursor.agents['res-theorist.md'], /readonly:\s*false/);
  assert.ok(hostCfg.roo.roomodesJson.customModes.some((m) => m.slug.endsWith('-theorist')));

  assert.deepEqual(THEORY_ANALYSIS_MODES, ['THEOREM_PROVEN', 'HONEST_COMPLEXITY_ONLY']);
  assert.deepEqual(THEORY_WAKE_TRIGGERS, ['finalization', 'paper-draft', 'user-requested']);
  assert.equal(THEORY_ARCHETYPES.length, 6);
});

test('T3302_V33. [Strict 3-Trigger Hibernation & Zero-Trust Sandbox] Blocks @res-theorist and work/theory/** during exploration, mid-run beatSota, pivoted topics, and lite finalization; unlocks ONLY on COMPLETED (standard/ultra), --with-paper-draft, or explicit user request', () => {
  const sb = makeTmpSandbox();
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      csDomain: 'ai-ml',
      preset: 'standard',
      thinkingMode: 'standard',
      topic: 'T1',
      title: 'Strict 3-Trigger Theory Hibernation Test',
      autoApproveKickoff: true,
    });

    const checkWrite = (role, relPath) =>
      checkSwarmOwnership({ cwd: sb.ws, filePath: relPath, toolName: 'write_file', explicitRole: role });

    // 1. Active exploration (even after mid-run beatSota at MILESTONE_READY): strictly hibernated!
    markTopicStatus(sb.ws, 'T1', 'ACTIVE', { completedRounds: 3, evidenceChecklist: { beatSota: true } });
    const exploreWrite = checkWrite('res-theorist', 'work/theory/T1/THEORY_ANALYSIS.md');
    assert.equal(exploreWrite.allowed, false);
    assert.equal(exploreWrite.code, 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST');
    assert.throws(
      () =>
        parseWorkerAddSpecsAndCheckGovernance({
          mainRoot: sb.ws,
          slug: SLUG,
          baseName: 'res-theorist',
          brief: '[swarm:eureka-research-swarm] Derive guarantees for T1',
        }),
      (err) => err?.code === 'THEORY_RESERVED_FOR_FINALIZATION_OR_REQUEST'
    );

    // 2. Lite mode even at COMPLETED stays silent by default (0-Token unless user asks or writing paper)
    markTopicStatus(sb.ws, 'T1', 'COMPLETED', { thinkingMode: 'lite' });
    assert.equal(inspectTopicTheoryEligibility(sb.ws, { topic: 'T1' }).eligible, false);

    // 3. Trigger #1: COMPLETED finalization in standard/ultra unlocks automatically
    markTopicStatus(sb.ws, 'T1', 'COMPLETED', { thinkingMode: 'standard' });
    assert.equal(evaluateTheoristLaunchGate(sb.ws, { topic: 'T1' }).ok, true);
    assert.equal(checkWrite('res-theorist', 'work/theory/T1/THEORY_ANALYSIS.md').allowed, true);
    // Unregistered topic under work/theory/T99 is still blocked by canonical topic lock
    const unregWrite = checkWrite('res-theorist', 'work/theory/T99/THEORY_ANALYSIS.md');
    assert.equal(unregWrite.allowed, false);
    assert.equal(unregWrite.code, 'UNREGISTERED_TOPIC_PATH_FORBIDDEN');
    // Disjoint sandbox: non-theorists cannot write work/theory/**, and @res-theorist cannot touch other directories
    for (const other of ['res-specialist', 'res-reviewer', 'res-synthesizer', 'res-controller', 'res-illustrator', 'ext-math']) {
      assert.equal(checkWrite(other, 'work/theory/T1/THEORY_ANALYSIS.md').allowed, false, `${other} must be blocked from work/theory/**`);
    }
    for (const denied of ['work/topics/T1/methods/r01/b1/model.py', 'work/reviews/r01.md', 'work/deliverables/paper-kit/MANIFEST.md', 'work/overview/T1/export/fig1.svg', `.${SLUG}/memory/topics/T1/theory-policy.json`]) {
      assert.equal(checkWrite('res-theorist', denied).allowed, false, `@res-theorist must be blocked from ${denied}`);
    }
    const ctrlPolicyTamper = checkWrite('res-controller', `.${SLUG}/memory/topics/T1/theory-policy.json`);
    assert.equal(ctrlPolicyTamper.allowed, false);
    assert.equal(ctrlPolicyTamper.code, 'THEORY_POLICY_DIRECT_WRITE_FORBIDDEN');

    // 4. Trigger #2: Paper-draft mode (--with-paper-draft) unlocks even before COMPLETED
    markTopicStatus(sb.ws, 'T1', 'ACTIVE', { thinkingMode: 'lite', withPaperDraft: true });
    const draftElig = inspectTopicTheoryEligibility(sb.ws, { topic: 'T1' });
    assert.equal(draftElig.eligible, true);
    assert.equal(draftElig.trigger, 'paper-draft');

    // 5. Trigger #3: Explicit user request (`theory-check --authorize --trigger user-requested`) unlocks on demand
    markTopicStatus(sb.ws, 'T1', 'ACTIVE', { thinkingMode: 'lite', withPaperDraft: false });
    assert.equal(inspectTopicTheoryEligibility(sb.ws, { topic: 'T1' }).eligible, false);
    const authRes = authorizeTopicTheoryAnalysis(sb.ws, { topic: 'T1', trigger: 'user-requested', note: 'User requested variance proof' });
    assert.equal(authRes.ok, true);
    assert.equal(evaluateTheoristLaunchGate(sb.ws, { topic: 'T1' }).ok, true);
    assert.equal(checkWrite('res-theorist', 'work/theory/T1/THEORY_ANALYSIS.md').allowed, true);

    // 6. Eliminated/pivoted topic blocks non-user-requested policy
    fs.rmSync(path.join(sb.ws, authRes.policyPath), { force: true });
    markTopicStatus(sb.ws, 'T1', 'PIVOTED_OPT_CAP');
    assert.equal(inspectTopicTheoryEligibility(sb.ws, { topic: 'T1' }).code, 'THEORY_FORBIDDEN_ON_ELIMINATED_TOPIC');
  } finally {
    sb.cleanup();
  }
});

test('T3303_V33. [Dual-Track Anti-Mathiness Lint, Real verify_theory.py SHA-256 Lock, Stop Gate & Observatory Card] Verifies THEOREM_PROVEN, HONEST_COMPLEXITY_ONLY, and all 7 static rules', () => {
  const pyBin = resolvePythonBin();
  const sb = makeTmpSandbox();
  const prevState = process.env.PLUGIN_DATA;
  process.env.PLUGIN_DATA = sb.state;
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      csDomain: 'ai-ml',
      preset: 'standard',
      thinkingMode: 'standard',
      topic: 'T1',
      title: 'Orthogonal Residual Projection Variance Reduction',
      autoApproveKickoff: true,
    });
    markTopicStatus(sb.ws, 'T1', 'COMPLETED');

    // Write winning method code to anchor against
    const methodDir = path.join(sb.ws, 'work', 'topics', 'T1', 'methods', 'r01', 'b1');
    fs.mkdirSync(methodDir, { recursive: true });
    fs.writeFileSync(
      path.join(methodDir, 'projector.py'),
      [
        'def orthogonal_shrinkage(x, proj_u, lam=0.5):',
        '    """Projects residual onto rank-r subspace with shrinkage."""',
        '    proj = proj_u @ (proj_u.T @ x)',
        '    return proj + (1.0 - lam) * (x - proj)',
        '',
      ].join('\n'),
      'utf8'
    );

    const theoryDir = path.join(sb.ws, 'work', 'theory', 'T1');
    fs.mkdirSync(theoryDir, { recursive: true });

    // Negative check: broken codeAnchor + vacuous hype + leaked secret + invalid claim + missing verification report (all 7 rules)
    fs.writeFileSync(
      path.join(theoryDir, 'THEORY_ANALYSIS.md'),
      '# Analysis\nOur method is unconditionally optimal. Token sk-testsecretkey12345678.\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(theoryDir, 'theory-manifest.json'),
      JSON.stringify({
        topicId: 'T1',
        mode: 'THEOREM_PROVEN',
        complexityBill: { time: 'O(N r d)', space: 'O(N r)' },
        failureBoundaries: [],
        claims: [
          {
            id: 'THM-1',
            archetype: 'comparative_advantage_decomposition',
            title: 'Broken Anchor Claim',
            assumptions: [],
            assumptionVsCodeGap: '',
            codeAnchor: { file: 'work/topics/T1/methods/r01/b1/projector.py', symbol: 'nonexistent_fn', lineStart: 1, lineEnd: 4 },
          },
          {
            id: 'THM-BAD',
            archetype: 'not_a_real_archetype',
            title: '',
          },
        ],
      }),
      'utf8'
    );
    const badCheck = runTheoryCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(badCheck.ok, false);
    const badRules = new Set(badCheck.errors.map((e) => e.rule));
    for (const ruleName of Object.values(THEORY_LINT_RULES)) {
      assert.equal(badRules.has(ruleName), true, `Expected negative bundle to trigger rule ${ruleName}`);
    }

    // Track A: Valid THEOREM_PROVEN with real verify_theory.py execution
    const verifyScriptPath = path.join(theoryDir, 'verify_theory.py');
    const scriptBody = [
      'import hashlib, json, random',
      'from pathlib import Path',
      'here = Path(__file__).resolve()',
      'sha = hashlib.sha256(here.read_bytes()).hexdigest()',
      'rng = random.Random(42)',
      'trials = 300',
      'ce = 0',
      'for _ in range(trials):',
      '    d, r = 8, 3',
      '    sigma2 = rng.uniform(0.05, 2.0)',
      '    lam = rng.uniform(0.1, 0.9)',
      '    eta2 = rng.uniform(0.0, 0.8 * (2.0 * lam - lam * lam) * (d - r) * sigma2)',
      '    mse_base = d * sigma2',
      '    mse_ours = r * sigma2 + ((1.0 - lam) ** 2) * (d - r) * sigma2 + (lam ** 2) * eta2',
      '    if not (mse_base - mse_ours > -1e-12):',
      '        ce += 1',
      '(here.parent / "verification-report.json").write_text(json.dumps({',
      '    "scriptSha256": sha,',
      '    "allChecksPassed": ce == 0,',
      '    "randomTrials": trials,',
      '    "counterexamplesFound": ce,',
      '    "tightnessVerified": True',
      '}, indent=2), encoding="utf-8")',
      '',
    ].join('\n');
    fs.writeFileSync(verifyScriptPath, scriptBody, 'utf8');
    if (pyBin) {
      execFileSync(pyBin, [verifyScriptPath], { cwd: sb.ws, stdio: 'pipe' });
    } else {
      const sha = crypto.createHash('sha256').update(fs.readFileSync(verifyScriptPath)).digest('hex');
      fs.writeFileSync(
        path.join(theoryDir, 'verification-report.json'),
        JSON.stringify({ scriptSha256: sha, allChecksPassed: true, randomTrials: 300, counterexamplesFound: 0, tightnessVerified: true }, null, 2),
        'utf8'
      );
    }

    fs.writeFileSync(
      path.join(theoryDir, 'THEORY_ANALYSIS.md'),
      [
        '# T1 数学理论与方差优势分解',
        '## 1. 相对基线均方误差分解 (THM-1)',
        '在正交子空间残差收缩算子下，$\\Delta_{\\text{MSE}} = (2\\lambda - \\lambda^2)(d-r)\\sigma^2 - \\lambda^2\\eta^2$。',
        '## 2. 假设与代码实现差距',
        '代码采用 2 步幂迭代近似正交投影基，蒙特卡洛 300 组含病态尺度实测 0 反例。',
        '## 3. 理论失效边界',
        '当子空间外信号能量 $\\eta^2 \\ge ((2-\\lambda)/\\lambda)(d-r)\\sigma^2$ 时收缩偏置反超方差收益。',
        '',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(
      path.join(theoryDir, 'theory-manifest.json'),
      JSON.stringify(
        {
          schemaVersion: '1.0',
          topicId: 'T1',
          mode: 'THEOREM_PROVEN',
          verificationScript: 'verify_theory.py',
          complexityBill: { time: 'O(N r d)', space: 'O(N r + r d)' },
          claims: [
            {
              id: 'THM-1',
              archetype: 'comparative_advantage_decomposition',
              title: 'MSE Advantage Decomposition of Orthogonal Shrinkage',
              statement: 'MSE(base) - MSE(ours) = (2*lam - lam^2)*(d - r)*sigma^2 - lam^2*eta^2 > 0 under bounded subspace leakage.',
              assumptions: ['Zero-mean isotropic noise variance sigma^2 in orthogonal complement', 'Out-of-subspace signal energy <= eta^2'],
              assumptionVsCodeGap: 'Code uses 2-step power-iteration orthonormalization in float32 rather than exact SVD.',
              codeAnchor: { file: 'work/topics/T1/methods/r01/b1/projector.py', symbol: 'orthogonal_shrinkage', lineStart: 1, lineEnd: 4 },
            },
          ],
          failureBoundaries: ['Advantage vanishes when out-of-subspace signal energy eta^2 >= ((2 - lam)/lam)*(d - r)*sigma^2.'],
        },
        null,
        2
      ),
      'utf8'
    );

    const okCheck = runTheoryCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(okCheck.ok, true, JSON.stringify(okCheck.errors));
    const cliOut = JSON.parse(
      execFileSync(
        process.execPath,
        [path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs'), 'theory-check', '--topic', 'T1', '--strict', '--json'],
        { cwd: sb.ws, encoding: 'utf8' }
      )
    );
    assert.equal(cliOut.ok, true);
    assert.equal(cliOut.modes.T1, 'THEOREM_PROVEN');
    assert.equal(verifyTheoristTurnArtifacts({ cwd: sb.ws, status: 'VERIFIED' }).ok, true);
    assert.equal(checkWorkspaceLayout({ cwd: sb.ws, strict: true }).ok, true);

    // Stop Gate: @res-theorist passes with THEORY_STATUS: VERIFIED, while non-theorist impersonation is blocked
    const passStop = evaluateStopContract(
      { hook_event_name: 'SubagentStop', cwd: sb.ws, last_assistant_message: 'Completed proof.\nTHEORY_STATUS: VERIFIED' },
      { explicitRole: 'res-theorist', stateless: true }
    );
    assert.deepEqual(passStop, {});

    const spoofStop = evaluateStopContract(
      { hook_event_name: 'SubagentStop', cwd: sb.ws, last_assistant_message: 'THEORY_STATUS: VERIFIED' },
      { explicitRole: 'res-specialist', stateless: true }
    );
    assert.equal(spoofStop.decision, 'continue');
    assert.match(spoofStop.reason, /Anti-Impersonation Guard/);

    // Observatory Portal renders the Mathematical Guarantees card when theory-manifest.json is present
    const portalRes = buildProjectPortal({ cwd: sb.ws, includeDeliverables: false, syncWeb: false });
    const portalHtml = fs.readFileSync(portalRes.controlPortalPath, 'utf8');
    assert.match(portalHtml, /THEOREM_PROVEN/);
    assert.match(portalHtml, /MSE Advantage Decomposition of Orthogonal Shrinkage/);

    // Tamper check: modifying verify_theory.py without re-running breaks scriptSha256 gate
    fs.appendFileSync(verifyScriptPath, '# unverified edit\n', 'utf8');
    const tamperedCheck = runTheoryCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(tamperedCheck.ok, false);
    assert.ok(tamperedCheck.errors.some((e) => e.rule === THEORY_LINT_RULES.THEORY_UNVERIFIED_BY_SCRIPT));

    // Track B: HONEST_COMPLEXITY_ONLY passes cleanly without fake theorems, and blocks claiming VERIFIED
    fs.rmSync(verifyScriptPath, { force: true });
    fs.rmSync(path.join(theoryDir, 'verification-report.json'), { force: true });
    fs.writeFileSync(
      path.join(theoryDir, 'theory-manifest.json'),
      JSON.stringify(
        {
          schemaVersion: '1.0',
          topicId: 'T1',
          mode: 'HONEST_COMPLEXITY_ONLY',
          complexityBill: { time: 'O(N r d)', space: 'O(N r)' },
          claims: [
            {
              id: 'COMP-1',
              archetype: 'honest_complexity_and_boundary',
              title: 'Exact Time & Memory Complexity of Two-Matmul Shrinkage',
              statement: 'Reduces dense O(N d^2) projection to two rank-r matmuls in O(N r d) FLOPs.',
              codeAnchor: { file: 'work/topics/T1/methods/r01/b1/projector.py', symbol: 'orthogonal_shrinkage', lineStart: 1, lineEnd: 4 },
            },
          ],
          failureBoundaries: ['When r > 0.45 * d, two-kernel launch overhead exceeds single dense GEMM on small batches.'],
        },
        null,
        2
      ),
      'utf8'
    );
    assert.equal(runTheoryCheck({ cwd: sb.ws, topic: 'T1', strict: true }).ok, true);
    assert.equal(verifyTheoristTurnArtifacts({ cwd: sb.ws, status: 'VERIFIED' }).ok, false);
    assert.equal(verifyTheoristTurnArtifacts({ cwd: sb.ws, status: 'COMPLEXITY_AND_BOUNDARY_READY' }).ok, true);
  } finally {
    if (prevState === undefined) delete process.env.PLUGIN_DATA;
    else process.env.PLUGIN_DATA = prevState;
    sb.cleanup();
  }
});

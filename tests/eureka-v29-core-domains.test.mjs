import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import {
  INSPIRATION_ARCHETYPES,
  INSPIRATION_ARCHETYPE_LABELS,
  TOPIC_BRAINSTORM_LENSES,
  TRANSFER_FOUR_PREMISES,
  VALID_THINKING_MODES,
  buildTransferPremiseChecklist,
  computeThinkingGearShiftAdvisor,
  detectSearchBranchHomogeneity,
  evaluateSixBridgeCompletenessRadar,
  normalizeThinkingMode,
  recordTopicBrainstormCore,
  validateThreeWayCounterfactual,
} from '../plugin/hooks/lib-epistemic-design.mjs';

import {
  ULTRA_SEARCH_CAP_DEFAULTS,
  distillUltraWisdomCards,
  recordUltraMicroProbeCore,
  recordUltraTransferSessionCore,
  validateCappedPriorArtAudit,
  validateFreeCombinationThreeQuestions,
  validateHardMechanismSource,
} from '../plugin/hooks/lib-ultra-transfer.mjs';

import { validatePlugin } from '../scripts/validate-plugin.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function makeTempWorkspace(prefix = 'eureka-v29-core-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeTempWorkspace(dir) {
  if (dir && fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('v2.9.0 Core Domain 1: lib-epistemic-design.mjs', () => {
  it('1. exports frozen thinking modes, advisory inspiration archetypes, topic lenses, and 4 transfer premises', () => {
    assert.equal(Object.isFrozen(VALID_THINKING_MODES), true);
    assert.equal(VALID_THINKING_MODES.has('lite'), true);
    assert.equal(VALID_THINKING_MODES.has('standard'), true);
    assert.equal(VALID_THINKING_MODES.has('ultra'), true);
    assert.equal(VALID_THINKING_MODES.size, 3);

    assert.equal(Object.isFrozen(INSPIRATION_ARCHETYPES), true);
    assert.deepEqual(INSPIRATION_ARCHETYPES, [
      'analytic_residual',
      'removable_supervision',
      'interface_bridge',
      'critical_path_reorder',
      'data_4d_surgery',
      'feedback_4stage',
      'objective_reframe',
    ]);
    for (const arch of INSPIRATION_ARCHETYPES) {
      assert.equal(typeof INSPIRATION_ARCHETYPE_LABELS[arch], 'string');
      assert.ok(INSPIRATION_ARCHETYPE_LABELS[arch].length > 8);
    }

    assert.deepEqual(TOPIC_BRAINSTORM_LENSES, [
      'Q1_metric_action_gap',
      'Q2_shortcut_audit',
      'Q3_cost_interface_shift',
      'Q4_ood_ambiguity',
    ]);

    assert.equal(Object.isFrozen(TRANSFER_FOUR_PREMISES), true);
    assert.deepEqual(
      TRANSFER_FOUR_PREMISES.map((p) => p.id),
      [
        'target_unit_alignment',
        'deploy_observable_info',
        'cascade_error_bound',
        'lifecycle_budget_breakeven',
      ]
    );

    const checklist = buildTransferPremiseChecklist({
      sourceDomain: '控制论卡尔曼滤波',
      targetDomain: '分布式微服务尾延迟调度',
      mechanism: '新息残差自适应增益更新',
    });
    assert.equal(checklist.premises.length, 4);
    assert.match(checklist.markdown, /跨领域借招四前提核查/);
    assert.match(checklist.premises[0].checkPrompt, /控制论卡尔曼滤波/);
  });

  it('2. normalizeThinkingMode handles nil, empty, case/whitespace, and rejects unknown modes with INVALID_THINKING_MODE', () => {
    assert.equal(normalizeThinkingMode(), 'standard');
    assert.equal(normalizeThinkingMode(null), 'standard');
    assert.equal(normalizeThinkingMode('   ', 'ultra'), 'ultra');
    assert.equal(normalizeThinkingMode('  LITE '), 'lite');
    assert.equal(normalizeThinkingMode('', 'lite'), 'lite');
    assert.equal(normalizeThinkingMode('  ULTRA '), 'ultra');
    assert.equal(normalizeThinkingMode('Standard'), 'standard');

    assert.throws(
      () => normalizeThinkingMode('hyper-mode'),
      (err) => err && err.code === 'INVALID_THINKING_MODE'
    );
    assert.throws(
      () => normalizeThinkingMode(123),
      (err) => err && err.code === 'INVALID_THINKING_MODE'
    );
    assert.throws(
      () => normalizeThinkingMode('', 'bogus'),
      (err) => err && err.code === 'INVALID_THINKING_MODE'
    );
  });

  it('3. computeThinkingGearShiftAdvisor recommends ultra upgrade strictly when standard, !beatSota, and stagnationCount >= 2', () => {
    const idle = computeThinkingGearShiftAdvisor({
      thinkingMode: 'standard',
      stagnationCount: 1,
      beatSota: false,
      roundCount: 1,
    });
    assert.equal(idle.currentMode, 'standard');
    assert.equal(idle.recommendUltraUpgrade, false);

    const stalled = computeThinkingGearShiftAdvisor({
      thinkingMode: 'standard',
      stagnationCount: 2,
      beatSota: false,
      roundCount: 3,
    });
    assert.equal(stalled.currentMode, 'standard');
    assert.equal(stalled.recommendUltraUpgrade, true);
    assert.match(stalled.promptHint, /ultra/);

    const alreadyWon = computeThinkingGearShiftAdvisor({
      thinkingMode: 'standard',
      stagnationCount: 4,
      beatSota: true,
      roundCount: 5,
    });
    assert.equal(alreadyWon.recommendUltraUpgrade, false);

    const alreadyUltra = computeThinkingGearShiftAdvisor({
      thinkingMode: 'ultra',
      stagnationCount: 3,
      beatSota: false,
      roundCount: 3,
    });
    assert.equal(alreadyUltra.currentMode, 'ultra');
    assert.equal(alreadyUltra.recommendUltraUpgrade, false);
    assert.match(alreadyUltra.reason, /理论引路，实测为王/);

    const liteFree = computeThinkingGearShiftAdvisor({
      thinkingMode: 'lite',
      stagnationCount: 2,
      beatSota: false,
      roundCount: 2,
    });
    assert.equal(liteFree.currentMode, 'lite');
    assert.equal(liteFree.explorationProfile, 'maximum_freedom');
    assert.equal(liteFree.recommendUltraUpgrade, false);

    const liteGentleShift = computeThinkingGearShiftAdvisor({
      thinkingMode: 'lite',
      stagnationCount: 3,
      beatSota: false,
      roundCount: 4,
    });
    assert.equal(liteGentleShift.currentMode, 'lite');
    assert.equal(liteGentleShift.explorationProfile, 'maximum_freedom');
    assert.equal(liteGentleShift.recommendUltraUpgrade, true);
    assert.equal(liteGentleShift.suggestedNextMode, 'ultra');
    assert.match(liteGentleShift.promptHint, /lite/);
    assert.match(liteGentleShift.promptHint, /standard/);
    assert.match(liteGentleShift.promptHint, /ultra/);

    const nilSafe = computeThinkingGearShiftAdvisor(null);
    assert.equal(nilSafe.currentMode, 'standard');
    assert.equal(nilSafe.recommendUltraUpgrade, false);
  });

  it('4. validateThreeWayCounterfactual fixes counterfactual || cleanHyp copy bug while preserving legacy callers', () => {
    const legacyFallback = validateThreeWayCounterfactual({
      hypothesis: 'Adding spectral gating reduces high-frequency drift.',
    });
    assert.equal(
      legacyFallback.counterfactualText,
      '待P2实测判别（若未达预期则排除当前层假设并转向正交层）'
    );
    assert.equal(legacyFallback.hasStructuredCounterfactual, false);
    assert.notEqual(
      legacyFallback.counterfactualText,
      'Adding spectral gating reduces high-frequency drift.'
    );

    const legacyDistinct = validateThreeWayCounterfactual({
      hypothesis: 'Spectral gating reduces drift.',
      counterfactual: 'If drift persists, spectral noise is not the root bottleneck; pivot to L1 data filtering.',
    });
    assert.equal(legacyDistinct.hasStructuredCounterfactual, false);
    assert.match(legacyDistinct.counterfactualText, /pivot to L1/);

    assert.throws(
      () =>
        validateThreeWayCounterfactual({
          hypothesis: '  Spectral   gating reduces drift. ',
          counterfactual: 'spectral gating reduces drift.',
        }),
      (err) => err && err.code === 'TRIVIAL_COUNTERFACTUAL_COPY_FORBIDDEN'
    );
  });

  it('5. validateThreeWayCounterfactual enforces structured falsification route when ifSupports/ifFalsifies/strict provided', () => {
    const structured = validateThreeWayCounterfactual({
      hypothesis: 'Queue tail latency comes from lock contention in shard allocator.',
      ifSupports: 'P99 drops >=25% under 64-thread contention; advance to full lifecycle E2 benchmark.',
      ifFalsifies: 'P99 unchanged (<3% delta); rules out allocator lock bottleneck and pivots to L2 network serialization.',
      sharedZone: 'If P99 drops 5%~10%, run lock-wait flamegraph probe to separate cache-line bouncing.',
      bottleneckEvidence: 'R0 profile shows 74% CPU cycles spinning in futex_wait.',
      competingExplanation: 'NUMA remote memory bandwidth saturation.',
      strict: true,
    });
    assert.equal(structured.hasStructuredCounterfactual, true);
    assert.match(structured.counterfactualText, /若支持/);
    assert.match(structured.counterfactualText, /若证伪/);
    assert.match(structured.counterfactualText, /共同预测区加测/);

    assert.throws(
      () =>
        validateThreeWayCounterfactual({
          hypothesis: 'Hypothesis A',
          ifSupports: 'Gain +3%',
        }),
      (err) => err && err.code === 'MISSING_FALSIFICATION_ROUTE'
    );

    assert.throws(
      () =>
        validateThreeWayCounterfactual({
          hypothesis: 'Hypothesis A',
          strict: true,
        }),
      (err) => err && err.code === 'MISSING_FALSIFICATION_ROUTE'
    );

    assert.throws(
      () =>
        validateThreeWayCounterfactual({
          hypothesis: 'Hypothesis A',
          ifSupports: 'Same text',
          ifFalsifies: '  same   text ',
        }),
      (err) => err && err.code === 'MISSING_FALSIFICATION_ROUTE'
    );
  });

  it('6. detectSearchBranchHomogeneity rejects cosmetic variant clustering and passes orthogonal layers, sites, or archetypes', () => {
    // Variant suffixes on same (layer, operator, site stem) -> rejected
    const cosmeticCluster = detectSearchBranchHomogeneity([
      { branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel-v1' },
      { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel_lr2' },
      { branch: 'b3', layer: 'L3', operator: 'local_mutation', site: 'attention-kernel_w3' },
    ]);
    assert.equal(cosmeticCluster.homogeneous, true);
    assert.equal(cosmeticCluster.code, 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED');

    // Same layer + same non-empty inspirationArchetype + same site stem across different operators -> rejected
    const sameArchetypeCluster = detectSearchBranchHomogeneity([
      {
        branch: 'b1',
        layer: 'L2',
        operator: 'local_mutation',
        site: 'kv_cache-v1',
        inspirationArchetype: 'analytic_residual',
      },
      {
        branch: 'b2',
        layer: 'L2',
        operator: 'simplify_replace',
        site: 'kv_cache_v2',
        inspirationArchetype: 'analytic_residual',
      },
    ]);
    assert.equal(sameArchetypeCluster.homogeneous, true);
    assert.equal(sameArchetypeCluster.code, 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED');

    // Orthogonal layers -> allowed
    const orthogonalLayers = detectSearchBranchHomogeneity([
      { branch: 'b1', layer: 'L1', operator: 'local_mutation', site: 'attention_kernel' },
      { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel' },
    ]);
    assert.equal(orthogonalLayers.homogeneous, false);
    assert.equal(orthogonalLayers.code, null);

    // Distinct sites -> allowed
    const distinctSites = detectSearchBranchHomogeneity([
      { branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel' },
      { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'kv_eviction' },
    ]);
    assert.equal(distinctSites.homogeneous, false);
    assert.equal(distinctSites.code, null);

    // Distinct archetypes -> allowed
    const distinctArchetypes = detectSearchBranchHomogeneity([
      {
        branch: 'b1',
        layer: 'L3',
        operator: 'local_mutation',
        site: 'attention_kernel-v1',
        inspirationArchetype: 'analytic_residual',
      },
      {
        branch: 'b2',
        layer: 'L3',
        operator: 'local_mutation',
        site: 'attention_kernel-v2',
        inspirationArchetype: 'critical_path_reorder',
      },
    ]);
    assert.equal(distinctArchetypes.homogeneous, false);
    assert.equal(distinctArchetypes.code, null);

    // Non-search mode or single branch -> inactive
    assert.equal(
      detectSearchBranchHomogeneity(
        [
          { branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel-v1' },
          { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel-v2' },
        ],
        { roundMode: 'evidence' }
      ).homogeneous,
      false
    );
    assert.equal(
      detectSearchBranchHomogeneity([{ branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'x' }]).homogeneous,
      false
    );

    // Lite mode: allows rapid variant sweeps & different operators, rejecting ONLY exact 4-coordinate duplicates
    assert.equal(
      detectSearchBranchHomogeneity(
        [
          { branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel-v1' },
          { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel_lr2' },
        ],
        { roundMode: 'search', thinkingMode: 'lite' }
      ).homogeneous,
      false
    );
    assert.equal(
      detectSearchBranchHomogeneity(
        [
          { branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel-v1', inspirationArchetype: 'analytic_residual' },
          { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'attention_kernel_v2', inspirationArchetype: 'analytic_residual' },
        ],
        { roundMode: 'search', thinkingMode: 'lite' }
      ).homogeneous,
      true
    );
  });

  it('7. recordTopicBrainstormCore persists topic & method brainstorms, enforces 3~5-line Salvage Box, and strips prototype pollution', () => {
    const tmp = makeTempWorkspace();
    try {
      const poisonedCandidate = JSON.parse(
        '{"id":"C1","title":"解析残差路由","__proto__":{"polluted":true},"constructor":"evil"}'
      );
      const topicRes = recordTopicBrainstormCore({
        cwd: tmp,
        scope: 'topic',
        thinkingMode: 'standard',
        lenses: ['Q1_metric_action_gap', 'Q2_shortcut_audit', '__proto__'],
        candidates: [poisonedCandidate, { id: 'C2', title: '无损重排关键路径' }],
        selected: [{ id: 'C1', title: '解析残差路由' }],
        discarded: [
          { title: '全图精确求逆', reason: 'O(N^3) 显存超预算' },
          { title: '全局双层元学习', reason: '二阶梯度在长序列不稳定' },
          { title: '离线蒙特卡洛穷举', reason: '预处理回本周期过长' },
          { title: '第四项超限脑洞', reason: '合并折叠测试' },
        ],
      });

      assert.equal(topicRes.ok, true);
      assert.match(topicRes.recordRelPath, /memory\/brainstorm-topic\.json$/);
      const boxLines = topicRes.salvageBoxMarkdown.split('\n');
      assert.ok(boxLines.length >= 3 && boxLines.length <= 5, `Expected 3~5 lines, got ${boxLines.length}`);

      const savedTopic = JSON.parse(fs.readFileSync(topicRes.recordPath, 'utf8'));
      assert.equal(Object.hasOwn(savedTopic.candidates[0], '__proto__'), false);
      assert.equal(Object.hasOwn(savedTopic.candidates[0], 'constructor'), false);
      assert.deepEqual(savedTopic.lenses, ['Q1_metric_action_gap', 'Q2_shortcut_audit']);
      assert.equal(({}).polluted, undefined);

      // Method scope with topicId T1 + empty discarded salvage box still 3~5 lines
      const methodRes = recordTopicBrainstormCore({
        cwd: tmp,
        topicId: 'T1',
        scope: 'method',
        thinkingMode: 'ultra',
        candidates: ['路线A：最优停时边界', '路线B：伴随态波动反演'],
        selected: ['路线A：最优停时边界'],
        discarded: [],
      });
      assert.equal(methodRes.ok, true);
      assert.match(methodRes.recordRelPath, /memory\/topics\/T1\/brainstorm-method\.json$/);
      const emptyBoxLines = methodRes.salvageBoxMarkdown.split('\n');
      assert.ok(emptyBoxLines.length >= 3 && emptyBoxLines.length <= 5);
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('8. recordTopicBrainstormCore validates scope, candidate/selection counts, topicId format, and blocks symlinked paths', () => {
    const tmp = makeTempWorkspace();
    try {
      assert.throws(
        () =>
          recordTopicBrainstormCore({
            cwd: tmp,
            scope: 'invalid',
            candidates: ['A', 'B'],
            selected: ['A'],
          }),
        (err) => err && err.code === 'INVALID_BRAINSTORM_SCOPE'
      );

      assert.throws(
        () =>
          recordTopicBrainstormCore({
            cwd: tmp,
            scope: 'topic',
            candidates: ['OnlyOne'],
            selected: ['OnlyOne'],
          }),
        (err) => err && err.code === 'INSUFFICIENT_BRAINSTORM_CANDIDATES'
      );

      assert.throws(
        () =>
          recordTopicBrainstormCore({
            cwd: tmp,
            scope: 'topic',
            candidates: ['A', 'B'],
            selected: [],
          }),
        (err) => err && err.code === 'MISSING_SELECTED_CANDIDATE'
      );

      assert.throws(
        () =>
          recordTopicBrainstormCore({
            cwd: tmp,
            topicId: '../escape',
            scope: 'method',
            candidates: ['A', 'B'],
            selected: ['A'],
          }),
        (err) => err && err.code === 'INVALID_TOPIC_ID'
      );

      // Symlinked memory directory check (when OS permits symlink/junction creation)
      const ctrlDir = path.join(tmp, '.eureka-research-swarm');
      const outsideDir = makeTempWorkspace('eureka-v29-outside-');
      fs.mkdirSync(ctrlDir, { recursive: true });
      const symMem = path.join(ctrlDir, 'memory');
      let symlinkCreated = false;
      try {
        fs.symlinkSync(outsideDir, symMem, process.platform === 'win32' ? 'junction' : 'dir');
        symlinkCreated = fs.lstatSync(symMem).isSymbolicLink();
      } catch {
        symlinkCreated = false;
      }
      if (symlinkCreated) {
        assert.throws(
          () =>
            recordTopicBrainstormCore({
              cwd: tmp,
              scope: 'topic',
              candidates: ['A', 'B'],
              selected: ['A'],
            }),
          (err) => err && err.code === 'SYMLINK_FORBIDDEN_IN_WORKSPACE'
        );
      }
      removeTempWorkspace(outsideDir);
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('9. evaluateSixBridgeCompletenessRadar enforces exploration vs convergence gating across all 5 CS contribution types', () => {
    // Phase 1: Exploration (!beatSota) -> only B1 required now, B2..B6 deferred_exploration
    const explore = evaluateSixBridgeCompletenessRadar({
      contributionType: 'learning-method',
      beatSota: false,
    });
    assert.equal(explore.phase, 'exploration');
    assert.equal(explore.totalBridges, 6);
    assert.deepEqual(explore.missingBridges, ['B1']);
    assert.deepEqual(explore.deferredBridges, ['B2', 'B3', 'B4', 'B5', 'B6']);
    assert.equal(explore.bridges.find((b) => b.id === 'B2').status, 'deferred_exploration');

    // Phase 2: Convergence across all 5 CS contribution types; verify theory/systems NEVER tell users to delete neural layers
    for (const cType of ['theory', 'benchmark', 'data', 'systems', 'learning-method']) {
      const partial = evaluateSixBridgeCompletenessRadar({
        contributionType: cType,
        beatSota: true,
        baselines: { calibrated: true, canonicalTestCount: 1000 },
        rounds: [{ n_test: 1000, seedCount: 3, proofVerified: true }],
        openChallenges: [],
      });
      assert.equal(partial.phase, 'convergence');
      assert.equal(partial.contributionType, cType);
      assert.equal(partial.bridges.find((b) => b.id === 'B1').verified, true);
      assert.equal(partial.bridges.find((b) => b.id === 'B4').verified, true);
      assert.deepEqual(partial.missingBridges, ['B2', 'B3', 'B5', 'B6']);
      assert.equal(partial.nextEvidenceActions.length, 4);

      if (cType === 'theory' || cType === 'systems') {
        const b3 = partial.bridges.find((b) => b.id === 'B3');
        assert.equal(/删掉神经网络层|删除第.*层网络/.test(b3.nextAction), false);
      }
    }
  });

  it('10. evaluateSixBridgeCompletenessRadar fails B4 on test-set shrinkage or open integrity challenges, and reaches 6/6 when complete', () => {
    // Shrunk n_test (950 !== 1000) -> B4 must fail!
    const shrunkTest = evaluateSixBridgeCompletenessRadar({
      contributionType: 'systems',
      beatSota: true,
      baselines: { calibrated: true, enhancedParityVerified: true, canonicalTestCount: 1000 },
      rounds: [
        {
          n_test: 950,
          seedCount: 5,
          pathwayIsolationVerified: true,
          lifecycleCostVerified: true,
          reversalBoundaryVerified: true,
        },
      ],
    });
    assert.equal(shrunkTest.bridges.find((b) => b.id === 'B4').verified, false);
    assert.ok(shrunkTest.missingBridges.includes('B4'));

    // Open challenge -> B4 must fail even when n_test === canonicalTestCount!
    const challenged = evaluateSixBridgeCompletenessRadar({
      contributionType: 'systems',
      beatSota: true,
      baselines: { calibrated: true, enhancedParityVerified: true, canonicalTestCount: 1000 },
      rounds: [
        {
          n_test: 1000,
          seedCount: 5,
          pathwayIsolationVerified: true,
          lifecycleCostVerified: true,
          reversalBoundaryVerified: true,
        },
      ],
      openChallenges: [{ challengeId: 'CH-001', status: 'OPEN', kind: 'BOTTLENECK_MISMATCH' }],
    });
    assert.equal(challenged.bridges.find((b) => b.id === 'B4').verified, false);

    // All 6 bridges connected -> 6/6 complete!
    const full = evaluateSixBridgeCompletenessRadar({
      contributionType: 'systems',
      beatSota: true,
      baselines: { calibrated: true, enhancedParityVerified: true, canonicalTestCount: 1000 },
      rounds: [
        {
          n_test: 1000,
          seedCount: 5,
          pathwayIsolationVerified: true,
          lifecycleCostVerified: true,
          reversalBoundaryVerified: true,
        },
      ],
      openChallenges: [],
    });
    assert.equal(full.connectedCount, 6);
    assert.equal(full.allComplete, true);
    assert.deepEqual(full.missingBridges, []);

    assert.throws(
      () => evaluateSixBridgeCompletenessRadar({ contributionType: 'astrology' }),
      (err) => err && err.code === 'INVALID_CONTRIBUTION_TYPE'
    );
  });
});

describe('v2.9.0 Core Domain 2: lib-ultra-transfer.mjs', () => {
  it('11. validateHardMechanismSource welcomes cold non-CS disciplines with hard equations/theorems (zero discipline whitelist)', () => {
    const coldSources = [
      {
        sourceDomain: 'Actuarial Ruin Theory (精算破产论)',
        sourceTheoremOrEquation: 'Cramer-Lundberg ruin probability inequality: psi(u) <= exp(-R * u)',
      },
      {
        sourceDomain: 'Exploration Seismology (地震波全波形反演)',
        sourceTheoremOrEquation: 'Adjoint-state Eikonal equation |nabla T(x)|^2 = s(x)^2',
      },
      {
        sourceDomain: 'X-ray Crystallography (晶体学相位恢复)',
        sourceTheoremOrEquation: 'Ewald sphere projection & Patterson autocorrelation invariance theorem',
      },
      {
        sourceDomain: 'Wave Optics (波动光学)',
        sourceTheoremOrEquation: 'Kramers-Kronig causal dispersion integral relation',
      },
      {
        sourceDomain: 'Mathematical Ecology (数学生态动力学)',
        sourceTheoremOrEquation: 'Lotka-Volterra competitive PDE dx/dt = x(r - a*x - b*y) with Lyapunov bound V <= C',
      },
      {
        sourceDomain: 'Algebraic Topology (代数拓扑)',
        sourceTheoremOrEquation: 'Hodge-Helmholtz orthogonal decomposition L2 = im(d) + ker(Delta) + im(d*)',
      },
    ];

    for (const candidate of coldSources) {
      const res = validateHardMechanismSource(candidate);
      assert.equal(res.ok, true, `Should accept cold hard-mechanism discipline: ${candidate.sourceDomain}`);
    }
  });

  it('12. validateHardMechanismSource rejects equation-free pseudo-bionic foraging metaphors and missing equations', () => {
    const pseudoBionics = [
      {
        sourceDomain: 'Swarm Bionics',
        sourceTheoremOrEquation: 'Inspired by grey wolf pack hunting hierarchy (alpha, beta, delta wolves encircling prey)',
      },
      {
        sourceDomain: 'Nature Metaphor',
        title: 'Bubble-net Whale Hunting Optimizer',
        sourceTheoremOrEquation: 'Mimics humpback whale foraging spiral metaphor',
      },
      {
        sourceDomain: '仿生启发式',
        sourceTheoremOrEquation: '模仿灰狼围猎与蝙蝠觅食的群体协同比喻',
      },
      {
        sourceDomain: 'Intelligent Water Drops',
        sourceTheoremOrEquation: 'Water-drop foraging path metaphor in riverbeds',
      },
    ];

    for (const bad of pseudoBionics) {
      assert.throws(
        () => validateHardMechanismSource(bad),
        (err) => err && err.code === 'PSEUDO_BIONIC_METAPHOR_REJECTED',
        `Should reject pseudo-bionic metaphor: ${bad.sourceDomain}`
      );
    }

    assert.throws(
      () => validateHardMechanismSource({ sourceDomain: 'Pure Math', sourceTheoremOrEquation: '' }),
      (err) => err && err.code === 'MISSING_HARD_THEOREM_OR_EQUATION'
    );
    assert.throws(
      () =>
        validateHardMechanismSource({
          sourceDomain: 'General Analogy',
          sourceTheoremOrEquation: 'Make representations cleaner and smoother dynamically',
        }),
      (err) => err && err.code === 'MISSING_HARD_THEOREM_OR_EQUATION'
    );
  });

  it('13. validateFreeCombinationThreeQuestions allows 100% unconstrained synthesis while enforcing all 3 outcome questions', () => {
    const ok = validateFreeCombinationThreeQuestions({
      combinationDesign: 'Custom hybrid symplectic-martingale stopping operator invented freely without any template',
      mappingAndPremises:
        'Surplus capital u maps to remaining KV-cache token slack; i.i.d. claim premise relaxed via sub-Gaussian martingale increment bound.',
      computabilityAndComplexity:
        'O(B * d) per step via incremental prefix-sum moment tracker; zero matrix inversion.',
      bottleneckAttack:
        'Eliminates bursty eviction cliff seen in greedy top-k baseline when long-range dependencies reappear.',
    });
    assert.equal(ok.ok, true);

    assert.throws(
      () =>
        validateFreeCombinationThreeQuestions({
          combinationDesign: 'Free synthesis',
          mappingAndPremises: '',
          computabilityAndComplexity: 'O(N)',
          bottleneckAttack: 'Fixes tail drop',
        }),
      (err) => err && err.code === 'ULTRA_MAPPING_PREMISE_UNANSWERED'
    );

    assert.throws(
      () =>
        validateFreeCombinationThreeQuestions({
          combinationDesign: 'Free synthesis',
          mappingAndPremises: 'Mapped cleanly',
          computabilityAndComplexity: '   ',
          bottleneckAttack: 'Fixes tail drop',
        }),
      (err) => err && err.code === 'ULTRA_COMPUTABILITY_UNANSWERED'
    );

    assert.throws(
      () =>
        validateFreeCombinationThreeQuestions({
          combinationDesign: 'Free synthesis',
          mappingAndPremises: 'Mapped cleanly',
          computabilityAndComplexity: 'O(N log N)',
          bottleneckAttack: '',
        }),
      (err) => err && err.code === 'ULTRA_BOTTLENECK_LINK_UNANSWERED'
    );
  });

  it('14. validateCappedPriorArtAudit enforces query cap (<=3), paper cap (<=5), and 2nd-order breakthrough delta', () => {
    assert.deepEqual(ULTRA_SEARCH_CAP_DEFAULTS, {
      maxQueriesPerCandidate: 3,
      maxPapersPerCandidate: 5,
      maxPolishRounds: 3,
      microProbeMaxSeconds: 300,
      microProbeMaxLines: 100,
      archProbeMaxSeconds: 600,
      archProbeMaxLines: 250,
    });

    const green = validateCappedPriorArtAudit({
      queries: ['Lundberg ruin bound streaming cache eviction', 'martingale stopping memory quota'],
      closestPapers: ['Paper A (2023)', 'Paper B (2024)'],
      collisionVerdict: 'green_ocean',
    });
    assert.equal(green.ok, true);
    assert.equal(green.collisionVerdict, 'green_ocean');

    const secondOrder = validateCappedPriorArtAudit({
      queries: ['adjoint eikonal routing', 'fast marching queue scheduling', 'wavefront load balancing'],
      closestPapers: ['P1', 'P2', 'P3', 'P4', 'P5'],
      collisionVerdict: 'second_order_breakthrough',
      priorLimitationBroken: 'Prior 2024 paper required static known arrival rates and O(N^2) grid solver; our local Lax-Friedrichs update runs online in O(deg(v)).',
    });
    assert.equal(secondOrder.ok, true);
    assert.equal(secondOrder.queryCount, 3);
    assert.equal(secondOrder.paperCount, 5);

    assert.throws(
      () =>
        validateCappedPriorArtAudit({
          queries: ['q1', 'q2', 'q3', 'q4'],
          closestPapers: [],
          collisionVerdict: 'green_ocean',
        }),
      (err) => err && err.code === 'ULTRA_SEARCH_CAP_EXCEEDED'
    );

    assert.throws(
      () =>
        validateCappedPriorArtAudit({
          queries: ['q1'],
          closestPapers: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
          collisionVerdict: 'green_ocean',
        }),
      (err) => err && err.code === 'ULTRA_PAPER_READ_CAP_EXCEEDED'
    );

    assert.throws(
      () =>
        validateCappedPriorArtAudit({
          queries: ['q1'],
          closestPapers: ['p1'],
          collisionVerdict: 'second_order_breakthrough',
          priorLimitationBroken: '',
        }),
      (err) => err && err.code === 'MISSING_PRIOR_LIMITATION_BROKEN'
    );
  });

  it('15. recordUltraTransferSessionCore enforces dual entrypoints, de-jargonized problem, >=2 tracks, <=3 polish rounds, and filters saturated_reject into Salvage Box', () => {
    const tmp = makeTempWorkspace();
    try {
      const candidateMath = {
        candidateId: 'U1',
        title: '鞅最优停时缓冲淘汰算子',
        track: 'math_foundation',
        sourceDomain: 'Stochastic Calculus & Optimal Stopping',
        sourceTheoremOrEquation: 'Doob optional stopping theorem: E[M_tau] <= M_0',
        combinationDesign: 'Online Snell-envelope stopping threshold for bounded state eviction',
        mappingAndPremises: 'State utility drift mapped to supermartingale increment; bounded horizon guarantees optional stopping.',
        computabilityAndComplexity: 'O(1) amortized update per arrival with scalar running envelope.',
        bottleneckAttack: 'Prevents premature eviction of delayed high-value dependency states.',
        priorArtAudit: {
          queries: ['Doob optional stopping online buffer eviction', 'Snell envelope streaming cache'],
          closestPapers: ['Optimal Stopping Cache (2022)'],
          collisionVerdict: 'second_order_breakthrough',
          priorLimitationBroken: '2022 paper required offline dynamic programming over full trace; ours is 1-pass O(1).',
        },
      };

      const candidateScience = {
        candidateId: 'U2',
        title: '精算破产界尾风险配额控制',
        track: 'cross_science',
        sourceDomain: 'Actuarial Ruin Theory',
        sourceTheoremOrEquation: 'Lundberg exponential bound psi(u) <= exp(-R * u)',
        combinationDesign: 'Dynamic reserve allocation solving empirical moment-generating root R',
        mappingAndPremises: 'Burst request spikes map to compound Poisson claim jumps; heavy-tail clipped via sub-exponential barrier.',
        computabilityAndComplexity: '2-step Newton update on 1D moment equation, <5us overhead.',
        bottleneckAttack: 'Cuts P99.9 buffer overflow cascade under skewed burst arrivals.',
        priorArtAudit: {
          queries: ['Cramer Lundberg ruin bound tail latency quota'],
          closestPapers: [],
          collisionVerdict: 'green_ocean',
        },
      };

      const candidateSaturated = {
        candidateId: 'U3',
        title: '常规滑动指数平滑',
        track: 'user_seed',
        sourceDomain: 'Control Theory',
        sourceTheoremOrEquation: 'EWMA recurrence s_t = alpha * x_t + (1 - alpha) * s_{t-1}',
        combinationDesign: 'Standard EWMA estimator',
        mappingAndPremises: 'Direct scalar smoothing',
        computabilityAndComplexity: 'O(1)',
        bottleneckAttack: 'Smooths jitter',
        priorArtAudit: {
          queries: ['EWMA buffer management'],
          closestPapers: ['Classic EWMA Queue (1998)'],
          collisionVerdict: 'saturated_reject',
        },
      };

      // Kickoff-level (`topicId: null`) in `auto` mode
      const kickoffRes = recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: null,
        entryMode: 'auto',
        structuralProblem: '非平稳突发到达流在固定容量上限下兼顾长期依赖保留与零溢出尾风险的结构矛盾',
        tracks: ['math_foundation', 'cross_science', 'user_seed'],
        candidates: [candidateMath, candidateScience, candidateSaturated],
        polishRounds: 2,
        discarded: [{ title: '全历史张量谱分解', reason: 'O(T^3) 无法在线实时运行' }],
      });

      assert.equal(kickoffRes.ok, true);
      assert.match(kickoffRes.recordRelPath, /memory\/ultra-kickoff\.json$/);
      assert.equal(kickoffRes.survivingCandidates.length, 2);
      assert.deepEqual(
        kickoffRes.survivingCandidates.map((c) => c.candidateId),
        ['U1', 'U2']
      );
      const salvageLines = kickoffRes.salvageBoxMarkdown.split('\n');
      assert.ok(salvageLines.length >= 3 && salvageLines.length <= 5);
      assert.match(kickoffRes.decisionCardMarkdown, /Ultra 跨学科源头创新决策卡/);

      // Topic-level (`topicId: 'T1'`) in `user_seed` mode
      const topicRes = recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: 'T1',
        entryMode: 'user_seed',
        userSeed: '试试从精算破产论或随机最优停时切入尾风险配额？',
        structuralProblem: '固定内存配额下突发脉冲流防溢出与高价值状态留存的对偶权衡',
        tracks: ['math_foundation', 'user_seed'],
        candidates: [candidateMath, candidateScience],
        polishRounds: 3,
      });
      assert.equal(topicRes.ok, true);
      assert.match(topicRes.recordRelPath, /memory\/topics\/T1\/ultra-transfer\.json$/);

      // Error gates: missing userSeed in user_seed mode, CS jargon in structuralProblem, polishRounds > 3, single-track collapse
      assert.throws(
        () =>
          recordUltraTransferSessionCore({
            cwd: tmp,
            entryMode: 'user_seed',
            userSeed: '',
            structuralProblem: '无行话结构矛盾描述',
            tracks: ['math_foundation', 'cross_science'],
            candidates: [candidateMath, candidateScience],
          }),
        (err) => err && err.code === 'MISSING_ULTRA_USER_SEED'
      );

      assert.throws(
        () =>
          recordUltraTransferSessionCore({
            cwd: tmp,
            entryMode: 'auto',
            structuralProblem: 'Improve PyTorch FlashAttention LoRA accuracy on GSM8K',
            tracks: ['math_foundation', 'cross_science'],
            candidates: [candidateMath, candidateScience],
          }),
        (err) => err && err.code === 'STRUCTURAL_PROBLEM_CONTAINS_CS_JARGON'
      );

      assert.throws(
        () =>
          recordUltraTransferSessionCore({
            cwd: tmp,
            entryMode: 'auto',
            structuralProblem: '无行话结构矛盾描述',
            tracks: ['math_foundation', 'cross_science'],
            candidates: [candidateMath, candidateScience],
            polishRounds: 4,
          }),
        (err) => err && err.code === 'ULTRA_POLISH_ROUNDS_EXCEEDED'
      );

      assert.throws(
        () =>
          recordUltraTransferSessionCore({
            cwd: tmp,
            entryMode: 'auto',
            structuralProblem: '无行话结构矛盾描述',
            tracks: ['math_foundation'],
            candidates: [
              { ...candidateMath, track: 'math_foundation' },
              { ...candidateScience, track: 'math_foundation' },
            ],
            polishRounds: 1,
          }),
        (err) => err && err.code === 'ULTRA_SINGLE_TRACK_COLLAPSE'
      );
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('16. recordUltraMicroProbeCore enforces <=300s & <=100-line ceilings, updates receipts, and distillUltraWisdomCards extracts sanitized wisdom cards', () => {
    const tmp = makeTempWorkspace();
    try {
      const c1 = {
        candidateId: 'U1',
        title: '精算破产界动态配额',
        track: 'cross_science',
        targetDomain: 'systems-net',
        topicFamily: 'tail-latency-quota',
        sourceDomain: 'Actuarial Ruin Theory',
        sourceTheoremOrEquation: 'Lundberg bound psi(u) <= exp(-R * u)',
        combinationDesign: 'Online Newton root-finding reserve controller',
        mappingAndPremises: 'Queue slack maps to surplus u; light-tail clipped barrier.',
        computabilityAndComplexity: 'O(1) per packet batch',
        bottleneckAttack: 'Prevents burst overflow drops',
        priorArtAudit: {
          queries: ['Lundberg ruin bound packet buffer'],
          closestPapers: [],
          collisionVerdict: 'green_ocean',
        },
      };
      const c2 = {
        candidateId: 'U2',
        title: '无阻尼高阶辛积分步长映射',
        track: 'math_foundation',
        targetDomain: 'systems-net',
        topicFamily: 'tail-latency-quota',
        sourceDomain: 'Symplectic Mechanics',
        sourceTheoremOrEquation: 'Hamiltonian conservation H(p, q) = T(p) + V(q)',
        combinationDesign: 'Leapfrog discrete queue momentum update',
        mappingAndPremises: 'Queue backlog q paired with arrival momentum p.',
        computabilityAndComplexity: 'O(1) leapfrog step',
        bottleneckAttack: 'Attempts zero-dissipation oscillation control',
        priorArtAudit: {
          queries: ['symplectic leapfrog queue congestion control'],
          closestPapers: [],
          collisionVerdict: 'green_ocean',
        },
      };

      recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: 'T1',
        entryMode: 'auto',
        structuralProblem: '高突发流量下有限缓冲区防溢出与高吞吐利用率的矛盾',
        tracks: ['cross_science', 'math_foundation'],
        candidates: [c1, c2],
        polishRounds: 2,
        discarded: [
          {
            sourceDomain: 'Nonlinear Optics',
            title: '孤子自聚焦方程无截断离散化',
            reason: '高偏斜离散网格下发生爆破奇点发散',
          },
        ],
      });

      // Timeout > 300s -> rejected
      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            topicId: 'T1',
            candidateId: 'U1',
            durationSec: 301,
            lineCount: 60,
            passed: true,
            signalSummary: 'Too slow',
          }),
        (err) => err && err.code === 'ULTRA_MICRO_PROBE_TIMEOUT_EXCEEDED'
      );

      // Bloat > 100 lines -> rejected
      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            topicId: 'T1',
            candidateId: 'U1',
            durationSec: 45,
            lineCount: 101,
            passed: true,
            signalSummary: 'Too bloated',
          }),
        (err) => err && err.code === 'ULTRA_MICRO_PROBE_BLOAT_EXCEEDED'
      );

      // Record passing probe on U1 and failing probe (with fake secret + personal path to verify sanitization!) on U2
      const fakeWinPath = ['C:', 'Users', 'alice_researcher', 'secret_trace.log'].join('\\');
      const fakeToken = `sk-proj-${'A1b2C3d4E5f6G7h8I9j0'}`;

      const p1 = recordUltraMicroProbeCore({
        cwd: tmp,
        topicId: 'T1',
        candidateId: 'U1',
        scriptRelPath: 'work/topics/T1/probe_u1.py',
        durationSec: 38,
        lineCount: 74,
        passed: true,
        signalSummary: '玩具突发流仿真下溢出率下降 62%，单步耗时 2.1us，数值单调收敛。',
      });
      assert.equal(p1.ok, true);
      assert.equal(p1.microProbeVerified, true);

      const p2 = recordUltraMicroProbeCore({
        cwd: tmp,
        topicId: 'T1',
        candidateId: 'U2',
        scriptRelPath: 'work/topics/T1/probe_u2.py',
        durationSec: 22,
        lineCount: 58,
        passed: false,
        signalSummary: `无耗散辛积分在阶跃脉冲负载下产生持续共振振荡 (log=${fakeWinPath}, key=${fakeToken})`,
      });
      assert.equal(p2.ok, true);
      assert.equal(p2.microProbeVerified, false);

      const storedSession = JSON.parse(fs.readFileSync(p2.recordPath, 'utf8'));
      const fixedNow = '2026-12-20T02:00:00.000Z';
      const cards = distillUltraWisdomCards(storedSession, { topicId: 'T1', nowIso: fixedNow });

      assert.equal(cards.length, 3);
      const verifiedCard = cards.find((c) => c.candidateId === 'U1');
      const failedProbeCard = cards.find((c) => c.candidateId === 'U2');
      const discardedCard = cards.find((c) => c.candidateId === 'DISC-1');

      assert.equal(verifiedCard.category, 'verified-insights');
      assert.equal(verifiedCard.failureCategory, null);
      assert.equal(verifiedCard.createdAt, fixedNow);
      assert.equal(verifiedCard.updatedAt, fixedNow);
      assert.ok(verifiedCard.validWhen.length > 0 && verifiedCard.invalidWhen.length > 0);

      assert.equal(failedProbeCard.category, 'pitfalls-and-dead-ends');
      assert.equal(failedProbeCard.failureCategory, 'THEORETICAL_DEAD_END');
      assert.equal(failedProbeCard.summary.includes('alice_researcher'), false);
      assert.equal(failedProbeCard.summary.includes('sk-proj-'), false);
      assert.match(failedProbeCard.summary, /\[REDACTED\]/);

      assert.equal(discardedCard.category, 'pitfalls-and-dead-ends');
      assert.equal(discardedCard.failureCategory, 'THEORETICAL_DEAD_END');
    } finally {
      removeTempWorkspace(tmp);
    }
  });
});

describe('v2.9.0 Layer-1 Architectural Purity & Ceiling Gate', () => {
  it('17. enforces Layer-1 line ceilings (<=1300L lib-epistemic-design, <=780L lib-ultra-transfer), strict Layer-1 imports (node:* + ./lib-swarm-scope.mjs only), and validatePlugin PASS', () => {
    for (const [modName, maxCeiling] of [
      ['lib-epistemic-design.mjs', 1300],
      ['lib-ultra-transfer.mjs', 780],
    ]) {
      const fullPath = path.join(REPO_ROOT, 'plugin', 'hooks', modName);
      const src = fs.readFileSync(fullPath, 'utf8');
      const lineCount = src.replace(/\r?\n$/, '').split(/\r?\n/).length;
      assert.ok(
        lineCount <= maxCeiling,
        `${modName} exceeded ${maxCeiling}-line hard ceiling (${lineCount} lines > ${maxCeiling})`
      );

      const importSpecs = [...src.matchAll(/(?:import|export)\s+(?:[^'"]*?\bfrom\s+)?['"]([^'"]+)['"]/g)].map(
        (m) => m[1]
      );
      assert.ok(importSpecs.length >= 2, `${modName} should have explicit ESM imports`);
      for (const spec of importSpecs) {
        assert.ok(
          spec.startsWith('node:') || spec === './lib-swarm-scope.mjs',
          `${modName} imported forbidden dependency "${spec}" (only node:* and ./lib-swarm-scope.mjs allowed)`
        );
      }
    }

    const pluginCheck = validatePlugin(path.join(REPO_ROOT, 'plugin'));
    assert.equal(
      pluginCheck.ok,
      true,
      `validatePlugin failed: ${pluginCheck.errors.join('; ')}`
    );
    assert.equal(pluginCheck.warnings.length, 0, `Unexpected warnings: ${pluginCheck.warnings.join('; ')}`);
  });

  it('18. handles nil/empty inputs gracefully across pure evaluators without crashing', () => {
    assert.equal(buildTransferPremiseChecklist(null).premises.length, 4);
    assert.equal(detectSearchBranchHomogeneity(null).homogeneous, false);
    assert.equal(evaluateSixBridgeCompletenessRadar().phase, 'exploration');
    assert.deepEqual(distillUltraWisdomCards(null), []);
    assert.deepEqual(distillUltraWisdomCards({}), []);
  });

  it('19. recordUltraMicroProbeCore rejects missing session, unknown candidateId, missing signal, and unsafe scriptRelPath', () => {
    const tmp = makeTempWorkspace();
    try {
      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            candidateId: 'U1',
            durationSec: 10,
            lineCount: 20,
            passed: true,
            signalSummary: 'ok',
          }),
        (err) => err && err.code === 'ULTRA_SESSION_NOT_FOUND'
      );

      recordUltraTransferSessionCore({
        cwd: tmp,
        structuralProblem: '高并发队列在有界缓冲下的吞吐与尾延迟权衡矛盾',
        tracks: ['math_foundation'],
        candidates: [
          {
            candidateId: 'U1',
            track: 'math_foundation',
            sourceDomain: 'Queueing Theory',
            sourceTheoremOrEquation: 'Kingman bound W_q <= (rho / (1 - rho)) * ((c_a^2 + c_s^2) / 2) * tau',
            combinationDesign: 'Variance-damped batch pacing controller',
            mappingAndPremises: 'Inter-arrival variance c_a^2 measured online over sliding window.',
            computabilityAndComplexity: 'O(1) Welford variance update',
            bottleneckAttack: 'Damps (c_a^2 + c_s^2) term directly before rho -> 1 cliff',
            priorArtAudit: {
              queries: ['Kingman bound online variance pacing'],
              closestPapers: [],
              collisionVerdict: 'green_ocean',
            },
          },
        ],
      });

      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            candidateId: '',
            durationSec: 10,
            lineCount: 20,
            passed: true,
            signalSummary: 'ok',
          }),
        (err) => err && err.code === 'MISSING_CANDIDATE_ID'
      );

      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            candidateId: 'U1',
            durationSec: 10,
            lineCount: 20,
            passed: true,
            signalSummary: '   ',
          }),
        (err) => err && err.code === 'MISSING_MICRO_PROBE_SIGNAL'
      );

      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            candidateId: 'U1',
            scriptRelPath: '../outside.py',
            durationSec: 10,
            lineCount: 20,
            passed: true,
            signalSummary: 'ok',
          }),
        (err) => err && err.code === 'INVALID_MICRO_PROBE_SCRIPT_PATH'
      );

      assert.throws(
        () =>
          recordUltraMicroProbeCore({
            cwd: tmp,
            candidateId: 'U999',
            durationSec: 10,
            lineCount: 20,
            passed: true,
            signalSummary: 'ok',
          }),
        (err) => err && err.code === 'UNKNOWN_ULTRA_CANDIDATE'
      );
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('20. recordUltraTransferSessionCore rejects when every candidate is saturated_reject (NO_SURVIVING_ULTRA_CANDIDATES)', () => {
    const tmp = makeTempWorkspace();
    try {
      assert.throws(
        () =>
          recordUltraTransferSessionCore({
            cwd: tmp,
            structuralProblem: '有界状态下在线近似误差累积上界控制矛盾',
            tracks: ['math_foundation'],
            candidates: [
              {
                candidateId: 'U1',
                track: 'math_foundation',
                sourceDomain: 'Linear Algebra',
                sourceTheoremOrEquation: 'Eckart-Young SVD truncation bound ||A - A_k||_2 = sigma_{k+1}',
                combinationDesign: 'Standard rank-k SVD truncation',
                mappingAndPremises: 'Matrix state low-rank decay',
                computabilityAndComplexity: 'O(m n k)',
                bottleneckAttack: 'Compresses memory',
                priorArtAudit: {
                  queries: ['SVD low rank state compression'],
                  closestPapers: ['Standard SVD Compression (2019)'],
                  collisionVerdict: 'saturated_reject',
                },
              },
            ],
          }),
        (err) => err && err.code === 'NO_SURVIVING_ULTRA_CANDIDATES'
      );
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('21. validateFreeCombinationThreeQuestions accepts nested threeQuestions object structure cleanly', () => {
    const res = validateFreeCombinationThreeQuestions({
      combinationDesign: 'Nested 3-questions free operator',
      threeQuestions: {
        mappingAndPremises: 'Mapped potential energy to token discrepancy with Lipschitz clamp',
        computabilityAndComplexity: 'Linear scan O(N) with 2KB scratch buffer',
        bottleneckAttack: 'Prevents gradient explosion on discontinuous boundary samples',
      },
    });
    assert.equal(res.ok, true);
    assert.match(res.computabilityAndComplexity, /O\(N\)/);
  });

  it('22. evaluateSixBridgeCompletenessRadar accepts explicit per-round bridgesVerified tags and theory-specific proof signals', () => {
    const radar = evaluateSixBridgeCompletenessRadar({
      contributionType: 'theory',
      beatSota: true,
      baselines: { strongestPriorBoundCompared: true },
      topicMeta: {
        antiShortcutVerified: true,
        counterexampleVerified: true,
        proofVerified: true,
        complexityConstantsAccounted: true,
        reversalBoundaryVerified: true,
      },
    });
    assert.equal(radar.phase, 'convergence');
    assert.equal(radar.connectedCount, 6);
    assert.equal(radar.allComplete, true);
  });
});

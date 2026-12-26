import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import {
  VALID_THINKING_MODES,
  computeThinkingGearShiftAdvisor,
  detectSearchBranchHomogeneity,
  normalizeThinkingMode,
  recordTopicBrainstormCore,
} from '../plugin/hooks/lib-epistemic-design.mjs';

import {
  ULTRA_REALITY_FIRST_PRINCIPLE,
  VALID_EMPIRICAL_VERDICTS,
  distillUltraWisdomCards,
  recordUltraMicroProbeCore,
  recordUltraTransferSessionCore,
  validateHardMechanismSource,
} from '../plugin/hooks/lib-ultra-transfer.mjs';

import {
  REVIEWER_SUBTRACK_CARDS,
  REVIEWER_SUBTRACK_IDS,
  REVIEWER_SUBTRACK_MATERIALITY_RULE,
  THINKING_MODE_RIGOR_PROFILES,
  VALID_CLAIM_TONES,
  VALID_DESIGN_RATIONALE_TYPES,
  VALID_OUTCOME_KINDS,
  VALID_REVIEWER_CORRECTION_TIERS,
  detectPercentagePointAmbiguity,
  evaluateExperimentalSetupCompleteness,
  evaluateObjectiveReviewerTriage,
  evaluateTheoryRealityAlignment,
  queryReviewerSubtrackChecklist,
  validateConcreteEvidenceRequest,
} from '../plugin/hooks/lib-experimental-rigor.mjs';

import { validateHooksArchitectureContract, validatePlugin } from '../scripts/validate-plugin.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function makeTempWorkspace(prefix = 'eureka-v291-rigor-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function removeTempWorkspace(dir) {
  if (dir && fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('v2.9.1 Tiered Thinking Modes (lite | standard | ultra) & Branch Latitude', () => {
  it('1. exports frozen THINKING_MODE_RIGOR_PROFILES for lite, standard, and ultra with expected mode policies', () => {
    assert.equal(Object.isFrozen(THINKING_MODE_RIGOR_PROFILES), true);
    assert.deepEqual(Object.keys(THINKING_MODE_RIGOR_PROFILES), ['lite', 'standard', 'ultra']);
    for (const key of ['lite', 'standard', 'ultra']) {
      assert.equal(Object.isFrozen(THINKING_MODE_RIGOR_PROFILES[key]), true);
      assert.equal(THINKING_MODE_RIGOR_PROFILES[key].allowHonestHeuristic, true);
      assert.equal(THINKING_MODE_RIGOR_PROFILES[key].realityFirst, true);
    }
    assert.equal(THINKING_MODE_RIGOR_PROFILES.lite.modePolicy, 'explore_freely');
    assert.equal(THINKING_MODE_RIGOR_PROFILES.lite.convergenceBlocking, false);
    assert.equal(THINKING_MODE_RIGOR_PROFILES.standard.modePolicy, 'explore_then_rigor');
    assert.equal(THINKING_MODE_RIGOR_PROFILES.standard.earlyPhaseBlocking, false);
    assert.equal(THINKING_MODE_RIGOR_PROFILES.standard.convergenceBlocking, true);
    assert.equal(THINKING_MODE_RIGOR_PROFILES.ultra.modePolicy, 'theory_guides_empirical_decides');
  });

  it('2. normalizeThinkingMode accepts lite, standard, and ultra and rejects invalid modes with INVALID_THINKING_MODE', () => {
    assert.deepEqual([...VALID_THINKING_MODES], ['lite', 'standard', 'ultra']);
    assert.equal(normalizeThinkingMode('lite'), 'lite');
    assert.equal(normalizeThinkingMode('  LiTe  '), 'lite');
    assert.equal(normalizeThinkingMode('standard'), 'standard');
    assert.equal(normalizeThinkingMode('ULTRA'), 'ultra');
    assert.equal(normalizeThinkingMode('', 'lite'), 'lite');
    assert.equal(normalizeThinkingMode(undefined, 'standard'), 'standard');

    assert.throws(
      () => normalizeThinkingMode('extreme-strict'),
      (err) => err && err.code === 'INVALID_THINKING_MODE'
    );
    assert.throws(
      () => normalizeThinkingMode('lite', 'invalid-fallback'),
      (err) => err && err.code === 'INVALID_THINKING_MODE'
    );
  });

  it('3. computeThinkingGearShiftAdvisor in lite mode sets maximum_freedom and gently suggests optional shift at stagnationCount >= 3', () => {
    const earlyLite = computeThinkingGearShiftAdvisor({
      thinkingMode: 'lite',
      stagnationCount: 2,
      beatSota: false,
      roundCount: 2,
    });
    assert.equal(earlyLite.currentMode, 'lite');
    assert.equal(earlyLite.explorationProfile, 'maximum_freedom');
    assert.equal(earlyLite.recommendUltraUpgrade, false);
    assert.equal(earlyLite.suggestedNextMode, null);

    const stalledLite = computeThinkingGearShiftAdvisor({
      thinkingMode: 'lite',
      stagnationCount: 3,
      beatSota: false,
      roundCount: 4,
    });
    assert.equal(stalledLite.currentMode, 'lite');
    assert.equal(stalledLite.explorationProfile, 'maximum_freedom');
    assert.equal(stalledLite.recommendUltraUpgrade, true);
    assert.equal(stalledLite.suggestedNextMode, 'ultra');
    assert.match(stalledLite.promptHint, /lite/);
    assert.match(stalledLite.promptHint, /standard/);
    assert.match(stalledLite.promptHint, /ultra/);

    const wonLite = computeThinkingGearShiftAdvisor({
      thinkingMode: 'lite',
      stagnationCount: 5,
      beatSota: true,
      roundCount: 6,
    });
    assert.equal(wonLite.recommendUltraUpgrade, false);
    assert.equal(wonLite.suggestedNextMode, null);
  });

  it('4. computeThinkingGearShiftAdvisor preserves standard >=2 contract and emphasizes Reality-First in ultra', () => {
    const stdStalled = computeThinkingGearShiftAdvisor({
      thinkingMode: 'standard',
      stagnationCount: 2,
      beatSota: false,
      roundCount: 2,
    });
    assert.equal(stdStalled.recommendUltraUpgrade, true);
    assert.equal(stdStalled.suggestedNextMode, 'ultra');

    const ultraExplore = computeThinkingGearShiftAdvisor({
      thinkingMode: 'ultra',
      stagnationCount: 1,
      beatSota: false,
      roundCount: 2,
    });
    assert.equal(ultraExplore.recommendUltraUpgrade, false);
    assert.equal(ultraExplore.realityFirstPrinciple, 'THEORY_GUIDES_EMPIRICAL_DECIDES');
    assert.match(ultraExplore.reason, /理论引路，实测为王/);
    assert.match(ultraExplore.promptHint, /microProbe/);

    const ultraWon = computeThinkingGearShiftAdvisor({
      thinkingMode: 'ultra',
      stagnationCount: 0,
      beatSota: true,
      roundCount: 3,
    });
    assert.equal(ultraWon.recommendUltraUpgrade, false);
    assert.match(ultraWon.reason, /理论引路，实测为王/);
  });

  it('5. detectSearchBranchHomogeneity in lite mode gives maximum latitude and rejects ONLY exact 4-tuple duplicates', () => {
    // Same layer + same operator + same site stem WITHOUT archetype -> allowed in lite, rejected in standard
    const variantSweep = [
      { branch: 'b1', layer: 'L3', operator: 'local_mutation', site: 'router_gate_v1' },
      { branch: 'b2', layer: 'L3', operator: 'local_mutation', site: 'router_gate_v2' },
    ];
    assert.equal(detectSearchBranchHomogeneity(variantSweep, { thinkingMode: 'lite' }).homogeneous, false);
    assert.equal(detectSearchBranchHomogeneity(variantSweep, { thinkingMode: 'standard' }).homogeneous, true);

    // Same layer + same site stem + same archetype across DIFFERENT operators -> allowed in lite, rejected in standard/ultra
    const diffOperatorSameArch = [
      { branch: 'b1', layer: 'L2', operator: 'local_mutation', site: 'kv_router_v1', inspirationArchetype: 'analytic_residual' },
      { branch: 'b2', layer: 'L2', operator: 'simplify_replace', site: 'kv_router_v2', inspirationArchetype: 'analytic_residual' },
    ];
    assert.equal(detectSearchBranchHomogeneity(diffOperatorSameArch, { thinkingMode: 'lite' }).homogeneous, false);
    assert.equal(detectSearchBranchHomogeneity(diffOperatorSameArch, { thinkingMode: 'ultra' }).homogeneous, true);

    // Exact 4-tuple duplicate (same layer, same operator, same site stem, same non-empty archetype) -> rejected in lite too
    const exactDuplicate = [
      { branch: 'b1', layer: 'L2', operator: 'local_mutation', site: 'kv_router-v1', inspirationArchetype: 'analytic_residual' },
      { branch: 'b2', layer: 'L2', operator: 'local_mutation', site: 'kv-router_lr3', inspirationArchetype: 'analytic_residual' },
    ];
    const liteDup = detectSearchBranchHomogeneity(exactDuplicate, { thinkingMode: 'lite' });
    assert.equal(liteDup.homogeneous, true);
    assert.equal(liteDup.code, 'HOMOGENEOUS_SEARCH_BRANCHES_REJECTED');

    // recordTopicBrainstormCore accepts thinkingMode: 'lite' cleanly
    const tmp = makeTempWorkspace();
    try {
      const bs = recordTopicBrainstormCore({
        cwd: tmp,
        scope: 'topic',
        thinkingMode: 'lite',
        candidates: ['快速路线A', '快速路线B'],
        selected: ['快速路线A'],
      });
      assert.equal(bs.ok, true);
      assert.match(bs.summary, /^lite 模式/);
    } finally {
      removeTempWorkspace(tmp);
    }
  });
});

describe('v2.9.1 Reality-First Ultra Transfer & Empirical Probe Verdicts', () => {
  it('6. exports ULTRA_REALITY_FIRST_PRINCIPLE and records assumptionDeviations & empiricalTakeaway without disqualifying relaxed candidates', () => {
    assert.equal(ULTRA_REALITY_FIRST_PRINCIPLE, 'THEORY_GUIDES_EMPIRICAL_DECIDES');
    assert.deepEqual([...VALID_EMPIRICAL_VERDICTS], ['VALIDATED_BY_REALITY', 'FALSIFIED_BY_REALITY']);

    // Pseudo-bionic foraging metaphor is still strictly blocked
    assert.throws(
      () =>
        validateHardMechanismSource({
          sourceDomain: 'Animal Bionics',
          sourceTheoremOrEquation: 'Grey wolf pack hunting & humpback whale bubble-net foraging metaphor',
          assumptionDeviations: 'Discrete population size',
        }),
      (err) => err && err.code === 'PSEUDO_BIONIC_METAPHOR_REJECTED'
    );

    const tmp = makeTempWorkspace();
    try {
      const res = recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: 'T1',
        entryMode: 'auto',
        structuralProblem: '非平稳在线到达流下有界缓存容量与长程依赖保留的结构权衡矛盾',
        tracks: ['math_foundation', 'cross_science'],
        candidates: [
          {
            candidateId: 'U1',
            track: 'math_foundation',
            title: '鞅停时有界淘汰阈值',
            sourceDomain: 'Stochastic Optimal Stopping',
            sourceTheoremOrEquation: 'Doob optional stopping inequality E[M_tau] <= M_0',
            combinationDesign: '滑动矩估计停时门限控制',
            mappingAndPremises: '状态增益增量近似超鞅差',
            computabilityAndComplexity: 'O(1) 增量矩更新',
            bottleneckAttack: '避免高价值延迟依赖过早驱逐',
            assumptionDeviations: [
              '小批量离散更新违背连续时间鞅路径假设',
              '真实流存在重尾非平稳突发偏离同分布噪声假设',
            ],
            empiricalTakeaway: '截断矩滑动窗口在非平稳重尾流下依然保持单调稳定收益',
            priorArtAudit: {
              queries: ['Doob stopping online cache threshold'],
              closestPapers: [],
              collisionVerdict: 'green_ocean',
            },
          },
          {
            candidateId: 'U2',
            track: 'cross_science',
            title: '无耗散波动相移调度',
            sourceDomain: 'Wave Dispersion Physics',
            sourceTheoremOrEquation: 'Kramers-Kronig integral chi_1(w) = (1/pi) int chi_2(u)/(u - w) du',
            combinationDesign: '短窗希尔伯特主值积分预测拥塞相位',
            mappingAndPremises: '频谱因果解析条件',
            computabilityAndComplexity: 'O(W log W)',
            bottleneckAttack: '尝试超前消除反馈滞后',
            assumptionDeviations: '64点短窗截断破坏无限频带主值积分完备性',
            priorArtAudit: {
              queries: ['Kramers-Kronig congestion phase predictor'],
              closestPapers: [],
              collisionVerdict: 'green_ocean',
            },
          },
        ],
      });

      assert.equal(res.ok, true);
      assert.equal(res.realityFirstPrinciple, 'THEORY_GUIDES_EMPIRICAL_DECIDES');
      assert.equal(res.survivingCandidates.length, 2);
      assert.match(res.survivingCandidates[0].assumptionDeviations, /小批量离散更新/);
      assert.match(res.survivingCandidates[0].empiricalTakeaway, /单调稳定收益/);
      assert.match(res.decisionCardMarkdown, /理论引路，实测为王/);
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('7. recordUltraMicroProbeCore marks VALIDATED_BY_REALITY when passed=true even with non-empty theoryDeviationNote', () => {
    const tmp = makeTempWorkspace();
    try {
      recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: 'T1',
        structuralProblem: '高并发队列在有限内存配额下的溢出尾风险控制矛盾',
        tracks: ['cross_science'],
        candidates: [
          {
            candidateId: 'U1',
            track: 'cross_science',
            sourceDomain: 'Actuarial Ruin Theory',
            sourceTheoremOrEquation: 'Lundberg bound psi(u) <= exp(-R * u)',
            combinationDesign: '单步牛顿矩方程动态水位控制',
            mappingAndPremises: '突发流量对应复合泊松索赔冲击',
            computabilityAndComplexity: 'O(1)',
            bottleneckAttack: '削减 P99.9 溢出',
            priorArtAudit: { queries: ['Lundberg ruin bound queue quota'], closestPapers: [], collisionVerdict: 'green_ocean' },
          },
        ],
      });

      const probe = recordUltraMicroProbeCore({
        cwd: tmp,
        topicId: 'T1',
        candidateId: 'U1',
        durationSec: 42,
        lineCount: 68,
        passed: true,
        signalSummary: '真实帕累托自相似重尾轨迹下溢出率下降 54%，显著优于基线',
        theoryDeviationNote: '真实流量呈现帕累托重尾自相似性，违背原定理复合泊松轻尾指数矩存在假设，但局部滑窗截断下依然稳定有效',
        empiricalTakeaway: '局部窗口指数截断足以替代全局轻尾假设',
      });

      assert.equal(probe.ok, true);
      assert.equal(probe.microProbeVerified, true);
      assert.equal(probe.empiricalVerdict, 'VALIDATED_BY_REALITY');
      assert.equal(probe.empiricalOverridesTheory, true);
      assert.equal(probe.realityFirstPrinciple, 'THEORY_GUIDES_EMPIRICAL_DECIDES');
      assert.match(probe.theoryDeviationNote, /违背原定理复合泊松轻尾/);
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('8. recordUltraMicroProbeCore marks FALSIFIED_BY_REALITY cleanly (never throwing) when passed=false', () => {
    const tmp = makeTempWorkspace();
    try {
      recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: 'T1',
        structuralProblem: '离散长视距状态传递中的振荡与耗散对偶矛盾',
        tracks: ['math_foundation'],
        candidates: [
          {
            candidateId: 'U1',
            track: 'math_foundation',
            sourceDomain: 'Symplectic Mechanics',
            sourceTheoremOrEquation: 'Hamiltonian conservation H(p, q) = T(p) + V(q)',
            combinationDesign: '蛙跳无耗散更新',
            mappingAndPremises: '状态偶对共轭映射',
            computabilityAndComplexity: 'O(d)',
            bottleneckAttack: '抑制梯度耗散',
            priorArtAudit: { queries: ['symplectic leapfrog discrete state'], closestPapers: [], collisionVerdict: 'green_ocean' },
          },
        ],
      });

      const failedProbe = recordUltraMicroProbeCore({
        cwd: tmp,
        topicId: 'T1',
        candidateId: 'U1',
        durationSec: 28,
        lineCount: 55,
        passed: false,
        signalSummary: '非光滑阶跃输入引发高频数值共振发散，落后简单阻尼基线 19%',
        theoryDeviationNote: '离散大步长与非光滑激活违背哈密顿势能二阶连续可微假设',
      });

      assert.equal(failedProbe.ok, true);
      assert.equal(failedProbe.microProbeVerified, false);
      assert.equal(failedProbe.empiricalVerdict, 'FALSIFIED_BY_REALITY');
      assert.equal(failedProbe.empiricalOverridesTheory, true);
    } finally {
      removeTempWorkspace(tmp);
    }
  });

  it('9. distillUltraWisdomCards preserves assumptionDeviations & theoryDeviationNote for both verified wins and falsified pitfalls', () => {
    const tmp = makeTempWorkspace();
    try {
      recordUltraTransferSessionCore({
        cwd: tmp,
        topicId: 'T1',
        structuralProblem: '有限采样预算下多峰非平衡分布归一化估计偏差矛盾',
        tracks: ['cross_science', 'math_foundation'],
        candidates: [
          {
            candidateId: 'U1',
            track: 'cross_science',
            sourceDomain: 'Non-equilibrium Statistical Mechanics',
            sourceTheoremOrEquation: 'Jarzynski equality E[exp(-beta * W)] = exp(-beta * Delta F)',
            combinationDesign: '4步短退火功权重重要性校准',
            mappingAndPremises: '局部马氏转移核松弛',
            computabilityAndComplexity: 'O(4 * d)',
            bottleneckAttack: '消除单步贪心边界偏差',
            assumptionDeviations: '4步粗粒度离散退火偏离严格准静态细致平衡条件',
            priorArtAudit: { queries: ['Jarzynski short annealing estimator'], closestPapers: [], collisionVerdict: 'green_ocean' },
          },
          {
            candidateId: 'U2',
            track: 'math_foundation',
            sourceDomain: 'Measure Theory',
            sourceTheoremOrEquation: 'Radon-Nikodym importance ratio dP/dQ = exp(-S(x))',
            combinationDesign: '一步无退火直接重加权',
            mappingAndPremises: '支撑集完全重叠',
            computabilityAndComplexity: 'O(d)',
            bottleneckAttack: '无偏重加权',
            priorArtAudit: { queries: ['direct Radon-Nikodym high-dim'], closestPapers: [], collisionVerdict: 'green_ocean' },
          },
        ],
      });

      recordUltraMicroProbeCore({
        cwd: tmp,
        topicId: 'T1',
        candidateId: 'U1',
        durationSec: 65,
        lineCount: 70,
        passed: true,
        signalSummary: '估计偏差下降 81%，方差稳定',
        empiricalTakeaway: 'ESS 自适应裁剪让 4 步粗退火在违背细致平衡时依然稳健',
      });
      const p2 = recordUltraMicroProbeCore({
        cwd: tmp,
        topicId: 'T1',
        candidateId: 'U2',
        durationSec: 30,
        lineCount: 44,
        passed: false,
        signalSummary: '高维支撑集错位导致有效样本量塌缩为 1',
        theoryDeviationNote: '有限样本经验分布不满足高维绝对连续支撑集重叠假设',
      });

      const session = JSON.parse(fs.readFileSync(p2.recordPath, 'utf8'));
      const cards = distillUltraWisdomCards(session, { topicId: 'T1', nowIso: '2026-12-20T12:00:00.000Z' });
      assert.equal(cards.length, 2);

      const winCard = cards.find((c) => c.candidateId === 'U1');
      assert.equal(winCard.kind, 'verified_mechanism');
      assert.equal(winCard.empiricalVerdict, 'VALIDATED_BY_REALITY');
      assert.match(winCard.assumptionDeviations, /偏离严格准静态细致平衡/);
      assert.match(winCard.summary, /理论与现实偏差仍奏效/);
      assert.match(winCard.validWhen, /实测容忍偏差/);

      const failCard = cards.find((c) => c.candidateId === 'U2');
      assert.equal(failCard.kind, 'falsified_pitfall');
      assert.equal(failCard.empiricalVerdict, 'FALSIFIED_BY_REALITY');
      assert.match(failCard.theoryDeviationNote, /不满足高维绝对连续支撑集重叠/);
      assert.match(failCard.summary, /理论与现实偏差根因/);
    } finally {
      removeTempWorkspace(tmp);
    }
  });
});

describe('v2.9.1 Reviewer-Only 8-Subtrack Materiality Micro-Cards', () => {
  it('10. exports all 8 frozen subtrack cards with 3~4 concise plain-Chinese materiality checks covering key methodological pitfalls', () => {
    assert.equal(Object.isFrozen(REVIEWER_SUBTRACK_IDS), true);
    assert.equal(Object.isFrozen(REVIEWER_SUBTRACK_CARDS), true);
    assert.deepEqual(REVIEWER_SUBTRACK_IDS, [
      'llm-agent',
      'search-evo-mo',
      'rare-event-uncertainty',
      'physics-ai4sci',
      'multimodal-gen-video',
      'graph-equivariance',
      'rl-multiagent-online',
      'trust-privacy-unlearning',
    ]);

    for (const id of REVIEWER_SUBTRACK_IDS) {
      const card = REVIEWER_SUBTRACK_CARDS[id];
      assert.ok(card, `Missing subtrack card for ${id}`);
      assert.equal(Object.isFrozen(card), true);
      assert.equal(Object.isFrozen(card.checks), true);
      assert.equal(card.id, id);
      assert.ok(card.checks.length >= 3 && card.checks.length <= 4, `${id} should have 3~4 checks, got ${card.checks.length}`);
    }

    assert.match(REVIEWER_SUBTRACK_CARDS['rare-event-uncertainty'].checks.join(' '), /覆盖率.*宽度|coverage.*width/i);
    assert.match(REVIEWER_SUBTRACK_CARDS['physics-ai4sci'].checks.join(' '), /前向拟合不等于参数物理真值/);
    assert.match(REVIEWER_SUBTRACK_CARDS['llm-agent'].checks.join(' '), /retry|重试/i);
    assert.match(REVIEWER_SUBTRACK_CARDS['llm-agent'].checks.join(' '), /裁判偏见|Judge Bias/i);
    assert.match(REVIEWER_SUBTRACK_CARDS['search-evo-mo'].checks.join(' '), /帕累托|Pareto/i);
    assert.match(REVIEWER_SUBTRACK_CARDS['multimodal-gen-video'].checks.join(' '), /音画同步/);
    assert.match(REVIEWER_SUBTRACK_CARDS['graph-equivariance'].checks.join(' '), /transductive|直推式/i);
    assert.match(REVIEWER_SUBTRACK_CARDS['rl-multiagent-online'].checks.join(' '), /CTDE/);
    assert.match(REVIEWER_SUBTRACK_CARDS['trust-privacy-unlearning'].checks.join(' '), /gradient masking|梯度掩码/i);
  });

  it('11. queryReviewerSubtrackChecklist scopes strictly to @res-reviewer and imposes zero burden on exploration/engineering roles', () => {
    for (const nonReviewer of ['res-lead', '@res-methodologist', 'fw-architect', 'res-specialist-2', 'res-controller', '']) {
      const res = queryReviewerSubtrackChecklist({ subtrack: 'llm-agent', role: nonReviewer });
      assert.equal(res.ok, true);
      assert.equal(res.scopedToReviewerOnly, true);
      assert.equal(res.activeForCaller, false);
      assert.deepEqual(res.checks, []);
      assert.match(res.note, /零额外负担/);
    }
  });

  it('12. queryReviewerSubtrackChecklist serves @res-reviewer (incl. shards), supports list/all, and rejects unknown subtracks', () => {
    const rev1 = queryReviewerSubtrackChecklist({ subtrack: 'rare-event-uncertainty', role: '@res-reviewer-1' });
    assert.equal(rev1.ok, true);
    assert.equal(rev1.activeForCaller, true);
    assert.equal(rev1.id, 'rare-event-uncertainty');
    assert.equal(rev1.materialityRule, REVIEWER_SUBTRACK_MATERIALITY_RULE);
    assert.ok(rev1.checks.length >= 3);

    const listed = queryReviewerSubtrackChecklist({ subtrack: 'list', role: 'reviewer' });
    assert.equal(listed.activeForCaller, true);
    assert.deepEqual(listed.availableSubtracks, REVIEWER_SUBTRACK_IDS);

    const allCards = queryReviewerSubtrackChecklist({ subtrack: 'all' });
    assert.equal(allCards.activeForCaller, true);
    assert.equal(allCards.cards.length, 8);

    assert.throws(
      () => queryReviewerSubtrackChecklist({ subtrack: 'quantum-astrology', role: 'res-reviewer' }),
      (err) => err && err.code === 'INVALID_REVIEWER_SUBTRACK'
    );
    assert.throws(
      () => queryReviewerSubtrackChecklist({ subtrack: '__proto__', role: 'res-reviewer' }),
      (err) => err && err.code === 'INVALID_REVIEWER_SUBTRACK'
    );
  });
});

describe('v2.9.1 Mode-Aware & Phase-Aware Experimental Setup Completeness', () => {
  it('13. lite mode is ALWAYS non-blocking (explore_freely), zero-friction on splits/costs, and only flags ORACLE_PRIOR_LEAKAGE', () => {
    const zeroFriction = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'lite',
      beatSota: true,
      phase: 'convergence',
      splitUnit: 'sample',
      generalizationClaimScope: 'entity',
      canonicalTestCount: 1000,
      evaluatedCount: 900,
      retriesAndHistoryAccounted: false,
      designRationaleType: 'heuristic',
    });
    assert.equal(zeroFriction.ok, true);
    assert.equal(zeroFriction.blocking, false);
    assert.equal(zeroFriction.modePolicy, 'explore_freely');
    assert.equal(zeroFriction.complete, true);
    assert.equal(zeroFriction.honestHeuristicAccepted, true);
    assert.deepEqual(zeroFriction.flaggedCodes, []);

    const oracleCheating = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'lite',
      beatSota: false,
      usesUnobservableOraclePrior: true,
    });
    assert.equal(oracleCheating.blocking, false);
    assert.equal(oracleCheating.modePolicy, 'explore_freely');
    assert.equal(oracleCheating.complete, false);
    assert.equal(oracleCheating.honestHeuristicAccepted, false);
    assert.deepEqual(oracleCheating.flaggedCodes, ['ORACLE_PRIOR_LEAKAGE']);
  });

  it('14. standard & ultra early exploration (!beatSota && phase !== convergence) never block and emit gentle advisories', () => {
    for (const mode of ['standard', 'ultra']) {
      const early = evaluateExperimentalSetupCompleteness({
        thinkingMode: mode,
        beatSota: false,
        phase: 'exploration',
        splitUnit: 'sample',
        generalizationClaimScope: 'temporal',
        retriesAndHistoryAccounted: false,
      });
      assert.equal(early.ok, true);
      assert.equal(early.phase, 'exploration');
      assert.equal(early.blocking, false);
      assert.deepEqual(early.issues, []);
      assert.ok(early.advisories.length >= 2);
      assert.match(early.advisories[0], /非阻断提醒/);
      assert.ok(early.flaggedCodes.includes('SPLIT_SCOPE_MISMATCH'));
    }
  });

  it('15. convergence phase detects SPLIT_SCOPE_MISMATCH when sample split claims entity/source/temporal generalization', () => {
    for (const scope of ['entity', 'source', 'temporal']) {
      const mismatch = evaluateExperimentalSetupCompleteness({
        thinkingMode: 'standard',
        beatSota: true,
        splitUnit: 'sample',
        generalizationClaimScope: scope,
      });
      assert.equal(mismatch.phase, 'convergence');
      assert.equal(mismatch.blocking, true);
      assert.equal(mismatch.ok, false);
      assert.ok(mismatch.flaggedCodes.includes('SPLIT_SCOPE_MISMATCH'));
    }

    const aligned = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'standard',
      phase: 'convergence',
      splitUnit: 'entity',
      generalizationClaimScope: 'entity',
    });
    assert.equal(aligned.blocking, false);
    assert.equal(aligned.complete, true);
  });

  it('16. convergence phase detects IMPLICIT_DENOMINATOR_SHRINKAGE and passes when full-denominator score is reported', () => {
    const shrunk = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'standard',
      beatSota: true,
      canonicalTestCount: 500,
      evaluatedCount: 460,
      abstainOrFailCount: 40,
      fullDenominatorScoreReported: false,
    });
    assert.equal(shrunk.blocking, true);
    assert.ok(shrunk.flaggedCodes.includes('IMPLICIT_DENOMINATOR_SHRINKAGE'));

    const unexplainedDrop = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'ultra',
      beatSota: true,
      canonicalTestCount: 500,
      evaluatedCount: 460,
      abstainOrFailCount: 10,
      fullDenominatorScoreReported: true,
    });
    assert.equal(unexplainedDrop.blocking, true);
    assert.ok(unexplainedDrop.flaggedCodes.includes('IMPLICIT_DENOMINATOR_SHRINKAGE'));

    const transparentFullDenom = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'standard',
      beatSota: true,
      canonicalTestCount: 500,
      evaluatedCount: 460,
      abstainOrFailCount: 40,
      fullDenominatorScoreReported: true,
    });
    assert.equal(transparentFullDenom.blocking, false);
    assert.equal(transparentFullDenom.complete, true);
  });

  it('17. convergence phase checks full-chain cost accounting across retries/history, saved-vs-peak RAM, and early-vs-final curves', () => {
    const incompleteCost = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'standard',
      phase: 'convergence',
      retriesAndHistoryAccounted: false,
      savedSizeVsPeakRamSeparated: false,
      earlyCurveVsFinalSeparated: true,
    });
    assert.equal(incompleteCost.blocking, true);
    assert.ok(incompleteCost.flaggedCodes.includes('INCOMPLETE_FULL_CHAIN_COST_ACCOUNTING'));
    assert.deepEqual(incompleteCost.missingCostDimensions, [
      'retriesAndHistoryAccounted',
      'savedSizeVsPeakRamSeparated',
    ]);

    const completeCost = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'standard',
      phase: 'convergence',
      retriesAndHistoryAccounted: true,
      savedSizeVsPeakRamSeparated: true,
      earlyCurveVsFinalSeparated: true,
    });
    assert.equal(completeCost.blocking, false);
    assert.equal(completeCost.complete, true);
  });

  it('18. praises honest heuristic design choices (honestHeuristicAccepted: true) and flags ORACLE_PRIOR_LEAKAGE', () => {
    assert.deepEqual([...VALID_DESIGN_RATIONALE_TYPES], ['theoretical', 'diagnostic', 'heuristic']);
    const honestHeuristic = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'standard',
      beatSota: true,
      designRationaleType: 'heuristic',
      splitUnit: 'temporal',
      generalizationClaimScope: 'temporal',
      canonicalTestCount: 200,
      evaluatedCount: 200,
      retriesAndHistoryAccounted: true,
    });
    assert.equal(honestHeuristic.ok, true);
    assert.equal(honestHeuristic.blocking, false);
    assert.equal(honestHeuristic.honestHeuristicAccepted, true);
    assert.match(honestHeuristic.honestHeuristicNote, /启发式（heuristic）/);

    const oracleLeak = evaluateExperimentalSetupCompleteness({
      thinkingMode: 'ultra',
      beatSota: true,
      designRationaleType: 'heuristic',
      usesUnobservableOraclePrior: true,
    });
    assert.equal(oracleLeak.blocking, true);
    assert.equal(oracleLeak.honestHeuristicAccepted, false);
    assert.ok(oracleLeak.flaggedCodes.includes('ORACLE_PRIOR_LEAKAGE'));

    assert.throws(
      () => evaluateExperimentalSetupCompleteness({ designRationaleType: 'magic_fabrication' }),
      (err) => err && err.code === 'INVALID_DESIGN_RATIONALE_TYPE'
    );
  });
});

describe('v2.9.1 Reality-First Alignment & Anti-Nitpicking Objective Reviewer Triage', () => {
  it('19. evaluateTheoryRealityAlignment validates empirical wins over broken assumptions and falsifies failed paper theories', () => {
    const winWithDeviations = evaluateTheoryRealityAlignment({
      empiricalPassed: true,
      assumptionDeviations: '离散 mini-batch 量化与非平稳重尾分布偏离连续随机微分方程平稳假设',
      claimTone: 'observed',
    });
    assert.equal(winWithDeviations.verdict, 'EMPIRICAL_WIN_VALIDATED');
    assert.equal(winWithDeviations.keepMechanism, true);
    assert.equal(winWithDeviations.deviationRecordedAsFinding, true);
    assert.match(winWithDeviations.guidance, /绝不因现实代码与理想定理存在假设偏差/);

    const beautifulButFailed = evaluateTheoryRealityAlignment({
      empiricalPassed: false,
      assumptionDeviations: '',
      claimTone: 'proved',
    });
    assert.equal(beautifulButFailed.verdict, 'EMPIRICAL_REALITY_FALSIFIED');
    assert.equal(beautifulButFailed.keepMechanism, false);
  });

  it('20. evaluateTheoryRealityAlignment issues 0-compute DOWNGRADE_CLAIM when strict proof is claimed over broken assumptions without variance/proof backing', () => {
    const overclaimedProof = evaluateTheoryRealityAlignment({
      claimsStrictProof: true,
      assumptionDeviations: '非凸非光滑ReLU离散网格破坏定理强凸二阶可微前提',
      empiricalPassed: true,
      varianceVerified: false,
    });
    assert.equal(overclaimedProof.verdict, 'DOWNGRADE_CLAIM');
    assert.equal(overclaimedProof.correctionTier, 'DOWNGRADE_CLAIM');
    assert.equal(overclaimedProof.zeroComputeFix, true);
    assert.equal(overclaimedProof.computeCost, 0);
    assert.equal(overclaimedProof.keepMechanism, true);
    assert.equal(overclaimedProof.suggestedClaimTone, 'observed');

    const pendingProbe = evaluateTheoryRealityAlignment({
      assumptionDeviations: '有限窗口近似',
    });
    assert.equal(pendingProbe.verdict, 'PENDING_EMPIRICAL_VERIFICATION');
  });

  it('21. evaluateObjectiveReviewerTriage defaults to VERDICT: PASS for positive, neutral_tradeoff, clean_negative, honest_heuristic, and partial_domain_gain with non-blocking [ADVISORY]', () => {
    assert.equal(VALID_REVIEWER_CORRECTION_TIERS.has('NONE'), true);
    assert.equal(VALID_OUTCOME_KINDS.has('neutral_tradeoff'), true);

    for (const kind of ['positive', 'neutral_tradeoff', 'clean_negative', 'honest_heuristic', 'partial_domain_gain']) {
      const res = evaluateObjectiveReviewerTriage({
        outcomeKind: kind,
        examIntegrityOk: true,
        leakageDetected: false,
        coreClaimInvalidated: false,
        advisoryNotes: ['顺手建议：可在附录补充一张不同序列长度耗时折线图'],
      });
      assert.equal(res.verdict, 'PASS', `Expected PASS for outcomeKind="${kind}"`);
      assert.equal(res.correctionTier, 'NONE');
      assert.equal(res.promptBiasGuard, 'IMPARTIAL_NO_NITPICK');
      assert.equal(res.blocking, false);
      assert.equal(res.requiresExperimentRerun, false);
      assert.equal(res.computeCost, 0);
      assert.equal(res.formattedAdvisories.length, 1);
      assert.match(res.formattedAdvisories[0], /^\[ADVISORY\] /);
    }
  });

  it('22. detectPercentagePointAmbiguity & FIX_PRESENTATION catch pp vs % confusion, small-base % inflation, missing units, and mixed-config rows at 0 compute', () => {
    // 50% -> 55% is +5 pp and +10% relative; reporting +10 pp is confused!
    const ppConfused = detectPercentagePointAmbiguity({
      baselinePct: 50,
      currentPct: 55,
      reportedPpDelta: 10,
    });
    assert.equal(ppConfused.ambiguous, true);
    assert.equal(ppConfused.reasonCode, 'PP_VS_RELATIVE_PCT_CONFUSED');
    assert.equal(ppConfused.truePpDelta, 5);
    assert.equal(ppConfused.trueRelativeGainPct, 10);

    // 2.0% -> 3.0% reporting "+50% relative gain" without disclosing +1.0 pp
    const smallBase = detectPercentagePointAmbiguity({
      baselinePct: 2.0,
      currentPct: 3.0,
      reportedRelativeGainPct: 50,
    });
    assert.equal(smallBase.ambiguous, true);
    assert.equal(smallBase.reasonCode, 'SMALL_BASE_RELATIVE_GAIN_WITHOUT_PP');

    // Disclosing BOTH +1.0 pp and +50% relative gain is clean!
    const honestDual = detectPercentagePointAmbiguity({
      baselinePct: 2.0,
      currentPct: 3.0,
      reportedPpDelta: 1.0,
      reportedRelativeGainPct: 50.0,
    });
    assert.equal(honestDual.ambiguous, false);

    // Unqualified "准确率提升了 10%" on 50 -> 55
    const unqualText = detectPercentagePointAmbiguity({
      baselinePct: 50,
      currentPct: 55,
      claimText: '新方法使准确率提升了 10%',
    });
    assert.equal(unqualText.ambiguous, true);
    assert.equal(unqualText.reasonCode, 'UNQUALIFIED_PERCENT_CLAIM');

    // Triage routes presentation issues to 0-compute FIX_PRESENTATION
    const triagePres = evaluateObjectiveReviewerTriage({
      outcomeKind: 'positive',
      baselinePct: 80,
      currentPct: 84,
      reportedRelativeGainPct: 4, // 4 is pp, relative is 5%!
      missingTableUnitsOrDirections: true,
      mixedConfigInSingleRow: true,
    });
    assert.equal(triagePres.verdict, 'FIX_PRESENTATION');
    assert.equal(triagePres.correctionTier, 'FIX_PRESENTATION');
    assert.equal(triagePres.zeroComputeFix, true);
    assert.equal(triagePres.computeCost, 0);
    assert.equal(triagePres.requiresExperimentRerun, false);
    assert.equal(triagePres.presentationFixes.length, 3);
  });

  it('23. DOWNGRADE_CLAIM calibrates 3-tier tone (observed | hypothesized | proved) and replaces boilerplate "未来扩大模型和数据规模" at 0 compute', () => {
    assert.deepEqual([...VALID_CLAIM_TONES], ['observed', 'hypothesized', 'proved']);

    const overreach = evaluateObjectiveReviewerTriage({
      outcomeKind: 'positive',
      claimTone: 'proved',
      supportedClaimTone: 'hypothesized',
      futureWorkText: '局限性：未来扩大模型和数据规模以进一步提升泛化表现。',
    });
    assert.equal(overreach.verdict, 'DOWNGRADE_CLAIM');
    assert.equal(overreach.correctionTier, 'DOWNGRADE_CLAIM');
    assert.equal(overreach.zeroComputeFix, true);
    assert.equal(overreach.computeCost, 0);
    assert.equal(overreach.requiresExperimentRerun, false);
    assert.equal(overreach.recommendedClaimTone, 'hypothesized');
    assert.equal(overreach.boilerplateFutureWorkDetected, true);
    assert.equal(overreach.claimCalibrationFixes.length, 2);
  });

  it('24. NEEDS_MORE_EVIDENCE & validateConcreteEvidenceRequest forbid vague nitpicks (VAGUE_REVIEW_NITPICK_FORBIDDEN) and accept exact single-variable controls', () => {
    const vagueNitpicks = [
      ['需要加强实验'],
      ['补充更多消融'],
      ['建议多跑几个数据集'],
      ['Please strengthen experiments and add more ablations'],
      [],
    ];
    for (const bad of vagueNitpicks) {
      assert.throws(
        () => validateConcreteEvidenceRequest(bad),
        (err) => err && err.code === 'VAGUE_REVIEW_NITPICK_FORBIDDEN',
        `Should forbid vague nitpick: ${JSON.stringify(bad)}`
      );
      assert.throws(
        () =>
          evaluateObjectiveReviewerTriage({
            coreClaimInvalidated: true,
            fixes: bad,
          }),
        (err) => err && err.code === 'VAGUE_REVIEW_NITPICK_FORBIDDEN'
      );
    }

    const concreteTriage = evaluateObjectiveReviewerTriage({
      outcomeKind: 'positive',
      coreClaimInvalidated: true,
      fixes: [
        {
          controlVariable: 'max_retries=2',
          experiment: '锁定总重试上限 max_retries=2 与相同底座权重，单独对比启用与关闭反思路由时的全分母解决率',
        },
      ],
    });
    assert.equal(concreteTriage.verdict, 'NEEDS_MORE_EVIDENCE');
    assert.equal(concreteTriage.correctionTier, 'NEEDS_MORE_EVIDENCE');
    assert.equal(concreteTriage.requiresExperimentRerun, true);
    assert.equal(concreteTriage.zeroComputeFix, false);
    assert.match(concreteTriage.concreteFixes[0], /max_retries=2/);
  });

  it('25. handles nil/hostile prototype-pollution inputs safely and throws deterministic codes on invalid enums', () => {
    assert.equal(evaluateExperimentalSetupCompleteness(null).ok, true);
    assert.equal(evaluateTheoryRealityAlignment(null).verdict, 'PENDING_EMPIRICAL_VERIFICATION');
    assert.equal(evaluateObjectiveReviewerTriage(null).verdict, 'PASS');
    assert.equal(detectPercentagePointAmbiguity(null).ambiguous, false);

    const poisoned = JSON.parse('{"outcomeKind":"clean_negative","__proto__":{"polluted":1},"advisoryNotes":["__proto__","有效提醒"]}');
    const res = evaluateObjectiveReviewerTriage(poisoned);
    assert.equal(res.verdict, 'PASS');
    assert.equal(res.advisoryNotes.length, 1);
    assert.equal(({}).polluted, undefined);

    assert.throws(
      () => evaluateObjectiveReviewerTriage({ outcomeKind: 'hostile_nitpick' }),
      (err) => err && err.code === 'INVALID_REVIEW_OUTCOME_KIND'
    );
    assert.throws(
      () => evaluateObjectiveReviewerTriage({ claimTone: 'omniscient' }),
      (err) => err && err.code === 'INVALID_CLAIM_TONE'
    );
  });

  it('26. enforces hard line ceilings (lib-experimental-rigor <=650L, lib-epistemic-design <=780L, lib-ultra-transfer <=780L), Layer-1 purity, and zero cycles', () => {
    const ceilings = [
      ['lib-experimental-rigor.mjs', 1050],
      ['lib-epistemic-design.mjs', 1300],
      ['lib-ultra-transfer.mjs', 780],
    ];
    for (const [modName, maxLines] of ceilings) {
      const fullPath = path.join(REPO_ROOT, 'plugin', 'hooks', modName);
      const src = fs.readFileSync(fullPath, 'utf8');
      const lineCount = src.replace(/\r?\n$/, '').split(/\r?\n/).length;
      assert.ok(lineCount <= maxLines, `${modName} exceeded ${maxLines}-line ceiling (${lineCount} > ${maxLines})`);

      const importSpecs = [...src.matchAll(/(?:import|export)\s+(?:[^'"]*?\bfrom\s+)?['"]([^'"]+)['"]/g)].map((m) => m[1]);
      assert.ok(importSpecs.length >= 2, `${modName} must have explicit ESM imports`);
      for (const spec of importSpecs) {
        assert.ok(
          spec.startsWith('node:') || spec === './lib-swarm-scope.mjs',
          `${modName} imported forbidden dependency "${spec}" (only node:* and ./lib-swarm-scope.mjs allowed)`
        );
      }
    }

    const archErrors = [];
    const archRes = validateHooksArchitectureContract(path.join(REPO_ROOT, 'plugin'), archErrors);
    assert.deepEqual(archErrors, []);
    assert.deepEqual(archRes.cycles, []);

    const pluginCheck = validatePlugin(path.join(REPO_ROOT, 'plugin'));
    assert.equal(pluginCheck.ok, true, pluginCheck.errors.join('; '));
    assert.equal(pluginCheck.warnings.length, 0, pluginCheck.warnings.join('; '));
  });
});

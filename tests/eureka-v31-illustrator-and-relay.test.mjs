import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  validatePlugin,
  validateHooksArchitectureContract,
  FOUNDATION_HOOK_MODULES,
  HOOK_MODULE_LINE_CEILINGS,
} from '../scripts/validate-plugin.mjs';
import { ROLE_SUFFIX_META, buildAllHostConfigs, parseSkillFrontmatter } from '../scripts/host-adapters.mjs';
import {
  BUILTIN_ROSTER_BASE_SET,
  EXPLICIT_ROLE_SUFFIX_MAP,
  checkSwarmOwnership,
  inspectTopicFinalizationEligibility,
  isArtCriticRole,
  isIllustratorRole,
  isVerifierRole,
  isVisualizerRole,
  parsePortableRoleIdentity,
} from '../plugin/hooks/lib-swarm-scope.mjs';
import {
  CANONICAL_ROLE_PARTITIONS,
  POST_TURN_OUTCOMES,
  adjudicatePostTurnViolation,
  resolveActiveRosterAuthorizedPeers,
} from '../plugin/hooks/lib-workspace-policy.mjs';
import {
  OVERVIEW_IMAGE_POLICIES,
  clearImageProviderConfig,
  evaluateIllustratorLaunchGate,
  maskApiKey,
  normalizeRelayBaseUrl,
  probeImageProviderConnectivity,
  readTopicOverviewPolicy,
  resolveEffectiveImageProvider,
  resolveImageProviderConfigPath,
  runImageConfigCliCommand,
  saveImageProviderConfig,
  setTopicOverviewPolicy,
} from '../plugin/hooks/lib-image-provider.mjs';
import {
  DEFAULT_OVERVIEW_STYLE,
  HERO_VIZ_LINT_RULES,
  OVERVIEW_STYLE_PRESETS,
  lintWorkspaceHeroOverviews,
  runHeroVizCheck,
  verifyIllustratorTurnArtifacts,
} from '../plugin/hooks/lib-hero-overview-lint.mjs';
import {
  checkWorkspaceLayout,
  initProjectWorkspace,
} from '../plugin/hooks/lib-workspace-layout.mjs';
import { evaluateStopContract } from '../plugin/hooks/stop-gate.mjs';
import { parseWorkerAddSpecsAndCheckGovernance } from '../plugin/hooks/lib-swarm-reactor.mjs';
import { requestOrRecordDecision } from '../plugin/hooks/lib-decision-gate.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const PLUGIN_DIR = path.join(REPO_ROOT, 'plugin');
const LEDGER_CLI = path.join(PLUGIN_DIR, 'hooks', 'research-ledger-cli.mjs');
const SLUG = 'eureka-research-swarm';

function makeTmpSandbox(prefix = 'eureka-v31-illustrator-') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(base, 'ws');
  const fakeHome = path.join(base, 'home');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(fakeHome, { recursive: true });
  return {
    base,
    ws,
    fakeHome,
    cleanup() {
      fs.rmSync(base, { recursive: true, force: true });
    },
  };
}

function buildCompliantPdfBytes(widthPt = 518, heightPt = 260, fontSubtype = '/Type1') {
  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
      `2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 ${widthPt} ${heightPt}] >> endobj`,
      '3 0 obj << /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> >> endobj',
      `4 0 obj << /Type /Font /Subtype ${fontSubtype} /BaseFont /Helvetica >> endobj`,
      '%%EOF',
    ].join('\n') + '\n',
    'latin1'
  );
}

function buildMinimalPngBytes() {
  return Buffer.from(
    '89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d240000001149444154789c63606060f80f0001040100765502180000000049454e44ae426082',
    'hex'
  );
}

function markTopicFinalizationState(wsDir, topicId = 'T1', status = 'COMPLETED') {
  const bbPath = path.join(wsDir, `.${SLUG}`, 'memory', 'topics', topicId, 'blackboard.json');
  const bb = JSON.parse(fs.readFileSync(bbPath, 'utf8'));
  bb.status = status;
  if (status === 'COMPLETED') {
    bb.rounds = [
      { roundId: 'r01', verdict: 'PASS', deltaPrimaryMetric: 4.2, summary: 'Verified sparse Sinkhorn routing gain' },
    ];
  }
  fs.writeFileSync(bbPath, JSON.stringify(bb, null, 2) + '\n', 'utf8');
  const idxPath = path.join(wsDir, `.${SLUG}`, 'memory', 'portfolio-index.json');
  if (fs.existsSync(idxPath)) {
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    if (Array.isArray(idx.topics)) {
      for (const t of idx.topics) {
        if (t.topicId === topicId) t.status = status;
      }
      fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2) + '\n', 'utf8');
    }
  }
}

function seedWinningMethodAndCompliantHeroBundle(wsDir, topic = 'T1', stylePreset = 'nature-gigapath') {
  const methodDir = path.join(wsDir, 'work', 'topics', topic, 'methods', 'r01');
  fs.mkdirSync(methodDir, { recursive: true });
  const methodPy = [
    '"""Winning method implementation for Hero Overview codeAnchor verification."""',
    'import math',
    '',
    'class GatedCrossAttention:',
    '    def __init__(self, hidden_dim: int = 256):',
    '        self.hidden_dim = hidden_dim',
    '',
    '    def forward_block(self, tokens):',
    '        scale = 1.0 / math.sqrt(max(1, self.hidden_dim))',
    '        return [t * scale for t in tokens]',
    '',
    'def sparse_sinkhorn_route(logits, iters: int = 4):',
    '    weights = [float(x) for x in logits]',
    '    total = sum(weights) or 1.0',
    '    return [w / total for w in weights]',
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(methodDir, 'gated_attention.py'), methodPy, 'utf8');

  const ovBase = path.join(wsDir, 'work', 'overview', topic);
  for (const sub of ['blueprint', 'assets', 'preview', 'export']) {
    fs.mkdirSync(path.join(ovBase, sub), { recursive: true });
  }

  const blueprint = {
    schemaVersion: '3.1.0',
    topicId: topic,
    figureId: 'fig1_method_overview',
    canvas: { preset: 'double', widthMm: 183, heightMm: 92 },
    macroStages: [
      { stageId: 'stage_encode', label: 'Stage 1 · Sparse Token Encoding' },
      { stageId: 'stage_route', label: 'Stage 2 · Sinkhorn Equilibrium Routing' },
    ],
    macroZones: [
      { zoneId: 'zone_macro', panelId: 'a', label: 'Macro Token Stream' },
      { zoneId: 'zone_micro', panelId: 'b', label: 'Micro Sinkhorn Operator' },
    ],
    modules: [
      {
        moduleId: 'mod_gated_attn',
        zoneId: 'zone_macro',
        label: 'Gated Cross-Attention',
        tensorShape: 'B × N × D',
        bbox: [24, 34, 180, 96],
        codeAnchor: {
          file: `work/topics/${topic}/methods/r01/gated_attention.py`,
          symbol: 'GatedCrossAttention.forward_block',
          lineStart: 4,
          lineEnd: 10,
        },
      },
      {
        moduleId: 'mod_sinkhorn_router',
        zoneId: 'zone_micro',
        label: 'Sparse Sinkhorn Router',
        tensorShape: 'B × K × N',
        bbox: [260, 34, 190, 96],
        codeAnchor: {
          file: `work/topics/${topic}/methods/r01/gated_attention.py`,
          symbol: 'sparse_sinkhorn_route',
          lineStart: 12,
          lineEnd: 15,
        },
      },
    ],
    edges: [
      {
        edgeId: 'edge_tokens_to_router',
        source: 'mod_gated_attn',
        target: 'mod_sinkhorn_router',
        tensorLabel: 'Z ∈ R^{B×N×D}',
      },
    ],
  };
  fs.writeFileSync(path.join(ovBase, 'blueprint', 'overview-blueprint.json'), JSON.stringify(blueprint, null, 2) + '\n', 'utf8');

  const styleDna = {
    schemaVersion: '3.1.0',
    stylePreset,
    subLayout: '15-SubA',
    palette: {
      zoneMacroFill: '#F4F6F9',
      zoneMicroFill: '#F8F5F0',
      primaryStroke: '#2E4057',
      accentStroke: '#0072B2',
    },
  };
  fs.writeFileSync(path.join(ovBase, 'blueprint', 'style-dna.json'), JSON.stringify(styleDna, null, 2) + '\n', 'utf8');

  const heroSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 518 260" width="183mm" height="92mm">',
    '  <g id="layer_01_zones">',
    '    <rect x="8" y="18" width="224" height="220" rx="6" fill="#F4F6F9" stroke="#CBD5E1" />',
    '    <rect x="244" y="18" width="262" height="220" rx="6" fill="#F8F5F0" stroke="#CBD5E1" />',
    '  </g>',
    '  <g id="layer_02_containers">',
    '    <g class="overview-module" data-module-id="mod_gated_attn" data-bbox="24,34,180,96">',
    '      <rect x="24" y="34" width="180" height="96" rx="5" fill="#FFFFFF" stroke="#2E4057" stroke-width="1.2" />',
    '    </g>',
    '    <g class="overview-module" data-module-id="mod_sinkhorn_router" data-bbox="260,34,190,96">',
    '      <polygon points="260,34 450,34 450,130 260,130" fill="#FFFFFF" stroke="#0072B2" stroke-width="1.2" />',
    '    </g>',
    '  </g>',
    '  <g id="layer_03_illustrations">',
    '    <polygon points="48,96 76,82 104,96 76,110" fill="#DCE7F3" stroke="#2E4057" stroke-width="0.8" />',
    '    <rect x="284" y="72" width="18" height="18" fill="#0072B2" opacity="0.85" />',
    '  </g>',
    '  <g id="layer_04_connectors">',
    '    <path data-edge-id="edge_tokens_to_router" data-source="mod_gated_attn" data-target="mod_sinkhorn_router" d="M 204 82 L 260 82" fill="none" stroke="#2E4057" stroke-width="1.4" />',
    '  </g>',
    '  <g id="layer_05_typography_and_math">',
    '    <text x="36" y="56" font-family="Helvetica, Arial, sans-serif" font-size="7pt" fill="#1E293B">Gated Cross-Attention (B x N x D)</text>',
    '    <text x="274" y="56" font-family="Helvetica, Arial, sans-serif" font-size="7pt" fill="#1E293B">Sparse Sinkhorn Router (B x K x N)</text>',
    '  </g>',
    '  <g id="layer_06_panel_annotations">',
    '    <text x="12" y="14" font-family="Helvetica, Arial, sans-serif" font-size="8pt" font-weight="bold" fill="#0F172A">a</text>',
    '    <text x="248" y="14" font-family="Helvetica, Arial, sans-serif" font-size="8pt" font-weight="bold" fill="#0F172A">b</text>',
    '  </g>',
    '</svg>',
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(ovBase, 'export', 'fig1_method_overview.svg'), heroSvg, 'utf8');

  const heroDrawio = [
    '<mxfile host="Electron" compressed="false" version="24.0.0">',
    '  <diagram id="hero_overview_1" name="Figure-1-Overview">',
    '    <mxGraphModel dx="900" dy="600" grid="1" shadow="0">',
    '      <root>',
    '        <mxCell id="0" />',
    '        <mxCell id="1" parent="0" />',
    '        <mxCell id="mod_gated_attn" value="Gated Cross-Attention" style="rounded=1;fillColor=#FFFFFF;strokeColor=#2E4057;shadow=0;" vertex="1" parent="1">',
    '          <mxGeometry x="24" y="34" width="180" height="96" as="geometry" />',
    '        </mxCell>',
    '        <mxCell id="mod_sinkhorn_router" value="Sparse Sinkhorn Router" style="rounded=1;fillColor=#FFFFFF;strokeColor=#0072B2;shadow=0;" vertex="1" parent="1">',
    '          <mxGeometry x="260" y="34" width="190" height="96" as="geometry" />',
    '        </mxCell>',
    '      </root>',
    '    </mxGraphModel>',
    '  </diagram>',
    '</mxfile>',
  ].join('\n') + '\n';
  fs.writeFileSync(path.join(ovBase, 'export', 'fig1_method_overview.pdf'), buildCompliantPdfBytes(518, 260, '/Type1'));
  fs.writeFileSync(path.join(ovBase, 'export', 'fig1_method_overview.png'), buildMinimalPngBytes());
  fs.writeFileSync(path.join(ovBase, 'preview', 'fig1_method_overview.png'), buildMinimalPngBytes());
  fs.writeFileSync(path.join(ovBase, 'preview', 'fig1_method_overview_gray.png'), buildMinimalPngBytes());

  const manifest = {
    schemaVersion: '3.1.0',
    topicId: topic,
    figureId: 'fig1_method_overview',
    stylePreset,
    subLayout: '15-SubA',
    imageMode: 'tier3-approved',
    boldLeadTitle: 'Architecture of the sparse Sinkhorn-routed gated cross-attention pipeline.',
    panelWalkthrough: 'a, Macro token stream and gated cross-attention encoding. b, Micro doubly-stochastic Sinkhorn routing operator.',
    statisticsOrNotationDisclosure: 'Tensor shapes denote batch size B, sequence length N, routed slots K, and channel width D.',
    moduleCodeIndex: blueprint.modules.map((m) => ({
      moduleId: m.moduleId,
      label: m.label,
      codeAnchor: m.codeAnchor,
    })),
  };
  fs.writeFileSync(path.join(ovBase, 'export', 'overview-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return ovBase;
}

function runLedgerCli(args, env = process.env) {
  return spawnSync(process.execPath, [LEDGER_CLI, ...args], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
  });
}

test('T3101_V31. [v3.1.0 18-Role SSOT Parity, Foundation Purity, Line Ceilings & 171 CLI Exports] Enforces 18-role parity, <=400L lib-image-provider, <=550L lib-hero-overview-lint, 0 cycles, and 171 CLI exports', async () => {
  const val = validatePlugin(PLUGIN_DIR);
  assert.equal(val.ok, true, `validatePlugin errors: ${val.errors.join('; ')}`);
  assert.equal(val.warnings.length, 0, `validatePlugin warnings: ${val.warnings.join('; ')}`);

  const archErrors = [];
  const archRes = validateHooksArchitectureContract(PLUGIN_DIR, archErrors);
  assert.deepEqual(archErrors, []);
  assert.deepEqual(archRes.cycles, []);
  const expectedHookModules = RELEASE_HOOK_COUNT;
  assert.equal(archRes.checkedModules, expectedHookModules);

  assert.equal(FOUNDATION_HOOK_MODULES.has('lib-image-provider.mjs'), true);
  assert.equal(FOUNDATION_HOOK_MODULES.has('lib-hero-overview-lint.mjs'), true);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-image-provider.mjs'], 400);
  assert.equal(HOOK_MODULE_LINE_CEILINGS['lib-hero-overview-lint.mjs'], 550);

  for (const [modName, maxLines] of [
    ['lib-image-provider.mjs', 400],
    ['lib-hero-overview-lint.mjs', 550],
    ['lib-figure-lint.mjs', 900],
    ['stop-gate.mjs', 2100],
    ['lib-workspace-layout.mjs', 2500],
    ['lib-workspace-policy.mjs', 650],
    ['research-ledger-cli.mjs', 1300],
  ]) {
    const raw = fs.readFileSync(path.join(PLUGIN_DIR, 'hooks', modName), 'utf8');
    const lines = raw.replace(/\r?\n$/, '').split(/\r?\n/).length;
    assert.ok(lines <= maxLines, `${modName} has ${lines} lines (> ${maxLines} ceiling)`);
  }

  const agentsBytes = Buffer.byteLength(fs.readFileSync(path.join(PLUGIN_DIR, 'rules', 'AGENTS.md'), 'utf8'), 'utf8');
  assert.ok(agentsBytes < 1024, `AGENTS.md must stay < 1024 bytes, got ${agentsBytes}`);

  const orchLines = fs.readFileSync(path.join(PLUGIN_DIR, 'skills', SLUG, 'SKILL.md'), 'utf8').trimEnd().split(/\r?\n/).length;
  assert.ok(orchLines >= 96 && orchLines <= 116, `Orchestrator SKILL.md has ${orchLines} lines (expected 96..116)`);

  const illSkillText = fs.readFileSync(path.join(PLUGIN_DIR, 'skills', `${SLUG}-illustrator`, 'SKILL.md'), 'utf8');
  const illSkillLines = illSkillText.trimEnd().split(/\r?\n/).length;
  assert.ok(illSkillLines >= 64 && illSkillLines <= 84, `illustrator/SKILL.md has ${illSkillLines} lines (expected 64..84)`);
  const illFm = parseSkillFrontmatter(illSkillText);
  assert.equal(illFm.ok, true);
  assert.match(illFm.description, /Internal worker role spec/i);

  const hostRoleNames = Object.values(ROLE_SUFFIX_META).map((m) => m.rosterName).sort();
  const policyRoleNames = Object.keys(CANONICAL_ROLE_PARTITIONS).sort();
  const exampleOwn = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'examples', 'swarm-ownership.example.json'), 'utf8'));
  const exampleBuiltinRoleNames = Object.keys(exampleOwn).filter((r) => !r.startsWith('ext-')).sort();
  assert.equal(hostRoleNames.length, 19);
  assert.deepEqual(policyRoleNames, hostRoleNames);
  assert.deepEqual(exampleBuiltinRoleNames, hostRoleNames);

  assert.equal(BUILTIN_ROSTER_BASE_SET.has('res-illustrator'), true);
  assert.equal(EXPLICIT_ROLE_SUFFIX_MAP.get('illustrator'), 'res-illustrator');
  assert.deepEqual(CANONICAL_ROLE_PARTITIONS['res-illustrator'].ownedGlobs, ['work/overview/**']);
  assert.equal(CANONICAL_ROLE_PARTITIONS['res-illustrator'].readonly, false);

  const hostCfg = buildAllHostConfigs({ pluginDir: PLUGIN_DIR, runtimeDir: PLUGIN_DIR });
  assert.equal(Object.keys(hostCfg.claude.agents).length, 19);
  assert.ok(hostCfg.claude.agents['res-illustrator.md']);
  assert.match(hostCfg.cursor.agents['res-illustrator.md'], /readonly:\s*false/);
  const rooIll = hostCfg.roo.roomodesJson.customModes.find((m) => m.slug.endsWith('-illustrator'));
  assert.ok(rooIll, 'Expected illustrator mode in .roomodes');

  const ledgerMod = await import('../plugin/hooks/research-ledger-cli.mjs');
  assert.equal(Object.keys(ledgerMod).length, 183);
  for (const sym of [
    'OVERVIEW_IMAGE_POLICIES',
    'resolveImageProviderConfigPath',
    'maskApiKey',
    'normalizeRelayBaseUrl',
    'resolveEffectiveImageProvider',
    'saveImageProviderConfig',
    'clearImageProviderConfig',
    'probeImageProviderConnectivity',
    'readTopicOverviewPolicy',
    'setTopicOverviewPolicy',
    'evaluateIllustratorLaunchGate',
    'runImageConfigCliCommand',
    'OVERVIEW_STYLE_PRESETS',
    'DEFAULT_OVERVIEW_STYLE',
    'HERO_VIZ_LINT_RULES',
    'runHeroVizCheck',
    'lintWorkspaceHeroOverviews',
    'verifyIllustratorTurnArtifacts',
  ]) {
    assert.notEqual(ledgerMod[sym], undefined, `Missing re-export ${sym} on research-ledger-cli.mjs`);
  }
});

test('T3102_V31. [v3.1.0 Disjoint work/overview/** Sandbox, overview-policy Direct-Write Lock, Unregistered Topic Guard & project.json decisionSeal Preservation]', () => {
  assert.equal(isIllustratorRole('res-illustrator'), true);
  assert.equal(isIllustratorRole('res-illustrator-2'), true);
  assert.equal(isIllustratorRole('res-visualizer'), false);
  assert.equal(isVisualizerRole('res-illustrator'), false);
  assert.equal(isArtCriticRole('res-illustrator'), false);
  assert.equal(isVerifierRole('res-illustrator', SLUG), false);
  assert.equal(parsePortableRoleIdentity('res-illustrator-1', SLUG).role, 'res-illustrator-1');

  const sb = makeTmpSandbox('eureka-v31-sandbox-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topicId: 'T1',
      title: 'Hero Overview Zero-Trust Sandbox Verification',
      autoApproveKickoff: true,
    });
    markTopicFinalizationState(sb.ws, 'T1', 'COMPLETED');

    const projPath = path.join(sb.ws, `.${SLUG}`, 'project.json');
    const projShaBefore = crypto.createHash('sha256').update(fs.readFileSync(projPath)).digest('hex');

    // Forged ext-plotter must also stay barred from work/overview/**
    const ownPath = path.join(sb.ws, `.${SLUG}`, 'ownership.json');
    const own = JSON.parse(fs.readFileSync(ownPath, 'utf8'));
    own['ext-plotter'] = {
      allow: ['work/extensions/ext-plotter/**', 'work/overview/**'],
      deny: ['work/deliverables/**'],
    };
    fs.writeFileSync(ownPath, JSON.stringify(own, null, 2) + '\n', 'utf8');

    const check = (role, relPath) =>
      checkSwarmOwnership({
        filePath: relPath,
        cwd: sb.ws,
        toolName: 'write_file',
        explicitRole: role,
      });

    // 1. @res-illustrator allowed ONLY inside work/overview/<registeredTopic>/**
    assert.equal(check('res-illustrator', 'work/overview/T1/blueprint/overview-blueprint.json').allowed, true);
    assert.equal(check('res-illustrator', 'work/overview/T1/export/fig1_method_overview.svg').allowed, true);
    assert.equal(check('res-illustrator-2', 'work/overview/T1/preview/fig1_method_overview_gray.png').allowed, true);

    for (const forbiddenTarget of [
      'work/figures/T1/export/fig1.svg',
      'work/visual-reviews/T1-strike-1.md',
      'work/reviews/round-01.md',
      'work/repro-reports/r01.md',
      'work/topics/T1/methods/gated_attention.py',
      'work/experiments/T1/r01/b1/raw/metrics.json',
      'work/deliverables/PAPER_DRAFT_EN.md',
      `.${SLUG}/project.json`,
      `.${SLUG}/memory/topics/T1/overview-policy.json`,
    ]) {
      const res = check('res-illustrator', forbiddenTarget);
      assert.equal(res.allowed, false, `@res-illustrator must be denied on ${forbiddenTarget}`);
    }

    // 2. Every other 18 built-in roles + ext-plotter are hardware-denied on work/overview/**
    const allOtherRoles = Object.keys(CANONICAL_ROLE_PARTITIONS)
      .filter((r) => r !== 'res-illustrator')
      .concat(['ext-plotter']);
    assert.equal(allOtherRoles.length, 19);
    for (const otherRole of allOtherRoles) {
      const res = check(otherRole, 'work/overview/T1/export/fig1_method_overview.svg');
      assert.equal(res.allowed, false, `${otherRole} must NOT be allowed to write work/overview/**`);
    }

    // 3. Direct write_file tampering with overview-policy.json is blocked even for @res-controller
    const policyTamper = check('res-controller', `.${SLUG}/memory/topics/T1/overview-policy.json`);
    assert.equal(policyTamper.allowed, false);
    assert.match(policyTamper.reason, /OVERVIEW_POLICY_DIRECT_WRITE_FORBIDDEN/);

    // 4. Unregistered topic T9 under work/overview/T9/** is blocked by canonical coordinate guard & checkWorkspaceLayout
    const unregWrite = check('res-illustrator', 'work/overview/T9/export/fig1_method_overview.svg');
    assert.equal(unregWrite.allowed, false);
    assert.match(unregWrite.reason, /UNREGISTERED_TOPIC_PATH_FORBIDDEN/);

    fs.mkdirSync(path.join(sb.ws, 'work', 'overview', 'T9'), { recursive: true });
    const strayLayout = checkWorkspaceLayout({ cwd: sb.ws });
    assert.equal(strayLayout.ok, false);
    assert.ok(strayLayout.violations.some((v) => v.rule === 'UNREGISTERED_TOPIC_PATH_FORBIDDEN' && v.path === 'work/overview/T9'));
    fs.rmSync(path.join(sb.ws, 'work', 'overview', 'T9'), { recursive: true, force: true });

    // 5. Post-turn workspace policy attribution recognizes @res-illustrator on work/overview/** and rolls back @res-art-critic
    const peerRes = resolveActiveRosterAuthorizedPeers({
      relPosix: 'work/overview/T1/export/fig1_method_overview.svg',
      canonicalRoot: sb.ws,
      resolvedCwd: sb.ws,
      slug: SLUG,
      excludeRole: 'res-visualizer',
      activeRosterRoles: ['res-visualizer', 'res-illustrator', 'res-art-critic'],
    });
    assert.equal(peerRes.ownedByActivePeer, true);
    assert.deepEqual(peerRes.matchingPeers, ['res-illustrator']);

    const badCriticOnOverview = adjudicatePostTurnViolation({
      relPosix: 'work/overview/T1/export/fig1_method_overview.svg',
      changeType: 'modified',
      effectiveRole: 'res-art-critic',
      canonicalRoot: sb.ws,
      resolvedCwd: sb.ws,
      slug: SLUG,
    });
    assert.equal(badCriticOnOverview.outcome, POST_TURN_OUTCOMES.ROLLBACK_CONFIRMED_SELF);

    // 6. Saving global image-provider.json and per-topic overview-policy.json preserves project.json SHA-256 byte-for-byte
    const testKey = ['sk', 'relaycheck', '1122334455aabb'].join('-');
    saveImageProviderConfig({
      baseUrl: 'https://relay.example.org/v1',
      apiKey: testKey,
      model: 'gpt-image-1.5',
      env: { EUREKA_USER_HOME: sb.fakeHome },
    });
    setTopicOverviewPolicy(sb.ws, { topic: 'T1', policy: 'tier3-approved', overviewStyle: 'systems-layered-stack' });
    const projShaAfter = crypto.createHash('sha256').update(fs.readFileSync(projPath)).digest('hex');
    assert.equal(projShaAfter, projShaBefore, 'project.json SHA-256 (and decisionSeal) must remain 100% untouched');
  } finally {
    sb.cleanup();
  }
});

test('T3103_V31. [v3.1.0 Finalization-Only Trigger Hard Gate · HERO_OVERVIEW_RESERVED_FOR_FINALIZATION] Blocks Phase 0/1/2 exploration and PIVOTED_* topics across write guard, launch gate, and swarm add', () => {
  const sb = makeTmpSandbox('eureka-v31-finalization-gate-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'systems-net',
      preset: 'standard',
      topicId: 'T1',
      title: 'Finalization-Only Gate Verification',
      kickoffRequired: true,
      autoApproveKickoff: false,
    });
    const env = { EUREKA_USER_HOME: sb.fakeHome };
    setTopicOverviewPolicy(sb.ws, { topic: 'T1', policy: 'tier3-approved', overviewStyle: 'nature-gigapath' });

    const projPath = path.join(sb.ws, `.${SLUG}`, 'project.json');
    const origProj = JSON.parse(fs.readFileSync(projPath, 'utf8'));
    fs.writeFileSync(projPath, JSON.stringify({ ...origProj, kickoffRequired: true, kickoffApproved: false }, null, 2) + '\n', 'utf8');

    // 1. Phase 0 unapproved kickoff: blocked by KICKOFF_APPROVAL_REQUIRED / HERO_OVERVIEW_RESERVED_FOR_FINALIZATION
    const p0Write = checkSwarmOwnership({
      filePath: 'work/overview/T1/blueprint/overview-blueprint.json',
      cwd: sb.ws,
      toolName: 'write_file',
      explicitRole: 'res-illustrator',
    });
    assert.equal(p0Write.allowed, false);
    assert.match(p0Write.reason, /KICKOFF_APPROVAL_REQUIRED/);

    const p0Gate = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env });
    assert.equal(p0Gate.ok, false);
    assert.equal(p0Gate.code, 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION');

    // Approve kickoff -> now in Phase 1/2 active exploration (status: ACTIVE, 0 completed finalization rounds)
    fs.writeFileSync(projPath, JSON.stringify({ ...origProj, kickoffRequired: true, kickoffApproved: true, kickoffApprovedAt: new Date().toISOString() }, null, 2) + '\n', 'utf8');

    // 2. Phase 1 R0 / Phase 2 active exploration (r01..r05 without finalization): hard-blocked!
    const p2Elig = inspectTopicFinalizationEligibility(sb.ws, { topic: 'T1' });
    assert.equal(p2Elig.eligible, false);
    assert.equal(p2Elig.code, 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION');

    const p2Write = checkSwarmOwnership({
      filePath: 'work/overview/T1/blueprint/overview-blueprint.json',
      cwd: sb.ws,
      toolName: 'write_file',
      explicitRole: 'res-illustrator',
    });
    assert.equal(p2Write.allowed, false);
    assert.equal(p2Write.code, 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION');

    assert.throws(
      () =>
        parseWorkerAddSpecsAndCheckGovernance({
          mainRoot: sb.ws,
          slug: SLUG,
          baseName: 'res-illustrator',
          brief: 'Attempt premature Figure 1 overview for topic T1 during active exploration',
        }),
      (err) => err.code === 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION'
    );

    // 3. Eliminated / queued topics (`PIVOTED_EARLY`, `PIVOTED_AFTER_10`, `QUEUED`) stay permanently 0-Token blocked!
    for (const deadStatus of ['PIVOTED_EARLY', 'PIVOTED_AFTER_10', 'QUEUED']) {
      markTopicFinalizationState(sb.ws, 'T1', deadStatus);
      const deadGate = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env });
      assert.equal(deadGate.ok, false);
      assert.equal(deadGate.code, 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION');
      assert.throws(
        () => setTopicOverviewPolicy(sb.ws, { topic: 'T1', policy: 'tier3-approved' }),
        (err) => err.code === 'HERO_OVERVIEW_RESERVED_FOR_FINALIZATION'
      );
    }

    // 4. Transition T1 to Phase 3 COMPLETED + verify Decision/Retro governance freezes still pause @res-illustrator
    markTopicFinalizationState(sb.ws, 'T1', 'COMPLETED');
    const readyGate = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env });
    assert.equal(readyGate.ok, true);
    assert.equal(readyGate.imageMode, 'tier3-approved');

    const spawnedSpecs = parseWorkerAddSpecsAndCheckGovernance({
      mainRoot: sb.ws,
      slug: SLUG,
      baseName: 'res-illustrator',
      brief: 'Compile Phase 3 Hero Method Overview for work/overview/T1/export',
    });
    assert.equal(spawnedSpecs.length, 1);
    assert.equal(spawnedSpecs[0].workerName, 'res-illustrator');

    const activeProj = JSON.parse(fs.readFileSync(projPath, 'utf8'));
    fs.writeFileSync(projPath, JSON.stringify({ ...activeProj, interactionMode: 'interactive' }, null, 2) + '\n', 'utf8');
    requestOrRecordDecision({
      cwd: sb.ws,
      kind: 'STRATEGIC_REFRAME',
      topicId: 'T1',
      title: 'Pause check on overview',
      originalPlan: 'Plan A',
      empiricalFinding: 'Decision lock check',
      throwOnLock: false,
    });
    const decPaused = checkSwarmOwnership({
      filePath: 'work/overview/T1/blueprint/overview-blueprint.json',
      cwd: sb.ws,
      toolName: 'write_file',
      explicitRole: 'res-illustrator',
    });
    assert.equal(decPaused.allowed, false);
    assert.match(decPaused.reason, /USER_DECISION_REQUIRED/);
  } finally {
    sb.cleanup();
  }
});

test('T3104_V31. [v3.1.0 OpenAI-Compatible /v1 Image Relay Config, 0600 Storage, 3-Tier Precedence, Secret Redaction & Live Mock Probe]', async () => {
  const sb = makeTmpSandbox('eureka-v31-relay-');
  let server = null;
  let serverMode = 'ok';
  const expectedSecret = ['sk', 'livecustom', '9988776655zzyy'].join('-');

  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topicId: 'T1',
      title: 'Image Relay & Reminder Gate Test',
      autoApproveKickoff: true,
    });
    markTopicFinalizationState(sb.ws, 'T1', 'COMPLETED');

    // 1. URL normalization & masking invariants
    assert.equal(OVERVIEW_IMAGE_POLICIES.length, 3);
    assert.equal(maskApiKey(expectedSecret), 'sk-****zzyy');
    assert.equal(maskApiKey(''), '');
    const n1 = normalizeRelayBaseUrl('https://api.custom-relay.org');
    const n2 = normalizeRelayBaseUrl('https://api.custom-relay.org/v1/');
    const n3 = normalizeRelayBaseUrl('https://api.custom-relay.org/v1/images/generations');
    assert.equal(n1.v1BaseUrl, 'https://api.custom-relay.org/v1');
    assert.equal(n2.v1BaseUrl, 'https://api.custom-relay.org/v1');
    assert.equal(n3.generationsUrl, 'https://api.custom-relay.org/v1/images/generations');
    assert.equal(n3.editsUrl, 'https://api.custom-relay.org/v1/images/edits');
    assert.throws(() => normalizeRelayBaseUrl('ftp://bad-scheme.example.com'), (e) => e.code === 'INVALID_IMAGE_BASE_URL');
    assert.throws(() => normalizeRelayBaseUrl(''), (e) => e.code === 'INVALID_IMAGE_BASE_URL');

    // 2. Unconfigured launch triggers IMAGE_PROVIDER_REMINDER_REQUIRED with options A / B / C
    const cleanEnv = { EUREKA_USER_HOME: sb.fakeHome, EUREKA_IMAGE_API_KEY: '', OPENAI_API_KEY: '' };
    const unconfGate = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env: cleanEnv });
    assert.equal(unconfGate.ok, false);
    assert.equal(unconfGate.code, 'IMAGE_PROVIDER_REMINDER_REQUIRED');
    assert.deepEqual(unconfGate.options, ['A', 'B', 'C']);
    assert.match(unconfGate.reminderCard, /\[A\][\s\S]*\[B\][\s\S]*\[C\]/);

    // 3. Start local mock OpenAI-compatible (/v1) image relay server
    server = http.createServer((req, res) => {
      const auth = req.headers.authorization || '';
      if (serverMode === 'unauthorized' || auth !== `Bearer ${expectedSecret}`) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `Invalid token ${expectedSecret} rejected by upstream` } }));
        return;
      }
      if (req.method === 'GET' && req.url === '/sub/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'gpt-image-1.5' }] }));
        return;
      }
      if (req.method === 'POST' && req.url === '/sub/v1/images/generations') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ created: 1735000000, data: [{ b64_json: buildMinimalPngBytes().toString('base64') }] }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const mockRelayUrl = `http://127.0.0.1:${port}/sub`;

    // 4. Save 0600 image-provider.json via CLI `image-config set` and verify zero plaintext secret leak
    const childEnv = {
      ...process.env,
      EUREKA_USER_HOME: sb.fakeHome,
      EUREKA_IMAGE_API_KEY: '',
      EUREKA_IMAGE_BASE_URL: '',
      OPENAI_API_KEY: '',
      OPENAI_BASE_URL: '',
    };
    const setCli = runLedgerCli(
      ['image-config', 'set', '--base-url', mockRelayUrl, '--api-key', expectedSecret, '--model', 'gpt-image-1.5', '--json'],
      childEnv
    );
    assert.equal(setCli.status, 0, setCli.stderr);
    assert.equal(setCli.stdout.includes(expectedSecret), false, 'CLI stdout must NEVER contain raw apiKey');
    const setOut = JSON.parse(setCli.stdout);
    assert.equal(setOut.baseUrl, `http://127.0.0.1:${port}/sub/v1`);
    assert.equal(setOut.maskedKey, 'sk-****zzyy');

    const cfgPath = resolveImageProviderConfigPath(cleanEnv);
    assert.equal(fs.existsSync(cfgPath), true);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(cfgPath).mode & 0o777, 0o600);
    }

    // 5. 3-tier precedence: EUREKA_IMAGE_* > image-provider.json > OPENAI_*
    const envTier1Key = ['sk', 'envtier1', '1234567890tier'].join('-');
    const oaTier3Key = ['sk', 'oatier03', '1234567890open'].join('-');
    const eff1 = resolveEffectiveImageProvider({
      env: { ...cleanEnv, EUREKA_IMAGE_API_KEY: envTier1Key, EUREKA_IMAGE_BASE_URL: 'https://tier1.example.com', OPENAI_API_KEY: oaTier3Key },
    });
    assert.equal(eff1.source, 'env:EUREKA_IMAGE');
    assert.equal(eff1.baseUrl, 'https://tier1.example.com/v1');
    assert.equal(eff1.apiKey, undefined, 'includeSecret defaults to false');

    const eff2 = resolveEffectiveImageProvider({ env: { ...cleanEnv, OPENAI_API_KEY: oaTier3Key } });
    assert.equal(eff2.source, 'config:image-provider.json');
    assert.equal(eff2.baseUrl, `http://127.0.0.1:${port}/sub/v1`);

    // 6. Live connectivity probe (`image-config test` -> 200 OK, then 401 ERROR with secret scrubbing)
    const okTest = await runImageConfigCliCommand({ sub: 'test', asJson: true, env: cleanEnv });
    assert.equal(okTest.exitCode, 0);
    assert.equal(okTest.result.ok, true);
    assert.equal(okTest.result.lastVerifyStatus, 'OK');

    const statusCli = runLedgerCli(['image-config', 'status', '--cwd', sb.ws, '--topic', 'T1', '--json'], childEnv);
    assert.equal(statusCli.status, 0, statusCli.stderr);
    assert.equal(statusCli.stdout.includes(expectedSecret), false);
    assert.equal(JSON.parse(statusCli.stdout).launchGate.ok, true);

    const gateAfterOk = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env: cleanEnv });
    assert.equal(gateAfterOk.ok, true);
    assert.equal(gateAfterOk.imageMode, 'relay');

    serverMode = 'unauthorized';
    const failProbe = await probeImageProviderConnectivity({ env: cleanEnv });
    assert.equal(failProbe.ok, false);
    assert.equal(failProbe.code, 'IMAGE_PROVIDER_PROBE_FAILED');
    assert.equal(failProbe.error.includes(expectedSecret), false, 'Echoed secret in upstream 401 body must be scrubbed!');
    assert.match(failProbe.error, /\[REDACTED\]/);

    // When persisted relay lastVerifyStatus === 'ERROR', launch gate requires user reminder again unless Option B/C policy is set!
    const gateAfterErr = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env: cleanEnv });
    assert.equal(gateAfterErr.ok, false);
    assert.equal(gateAfterErr.code, 'IMAGE_PROVIDER_REMINDER_REQUIRED');

    // Option B (`set-policy --policy tier3-approved`) unlocks launch without needing relay connectivity!
    const polCli = runLedgerCli(
      ['image-config', 'set-policy', '--cwd', sb.ws, '--topic', 'T1', '--policy', 'tier3-approved', '--overview-style', 'clean-swimlane-3d', '--json'],
      childEnv
    );
    assert.equal(polCli.status, 0, polCli.stderr);
    assert.equal(readTopicOverviewPolicy(sb.ws, 'T1').overviewStyle, 'clean-swimlane-3d');
    const gateOptionB = evaluateIllustratorLaunchGate(sb.ws, { topic: 'T1', env: cleanEnv });
    assert.equal(gateOptionB.ok, true);
    assert.equal(gateOptionB.imageMode, 'tier3-approved');
    assert.equal(gateOptionB.overviewStyle, 'clean-swimlane-3d');

    // Clear persisted config and confirm Tier-3 OPENAI_API_KEY fallback works
    const clr = clearImageProviderConfig({ env: cleanEnv });
    assert.equal(clr.cleared, true);
    const eff3 = resolveEffectiveImageProvider({ env: { ...cleanEnv, OPENAI_API_KEY: oaTier3Key, OPENAI_BASE_URL: 'https://oa-proxy.example.com/v1/' } });
    assert.equal(eff3.source, 'env:OPENAI');
    assert.equal(eff3.baseUrl, 'https://oa-proxy.example.com/v1');
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    sb.cleanup();
  }
});

test('T3105_V31. [v3.1.0 8-Rule Hero Overview Deterministic Lint Matrix, hero-viz-check CLI & Stop-Gate Anti-Impersonation] Covers Happy, Nil, Empty, and all 8 Error Rules', () => {
  assert.equal(DEFAULT_OVERVIEW_STYLE, 'nature-gigapath');
  assert.equal(OVERVIEW_STYLE_PRESETS.length, 6);
  assert.equal(Object.keys(HERO_VIZ_LINT_RULES).length, 10);

  const sb = makeTmpSandbox('eureka-v31-hero-lint-');
  try {
    initProjectWorkspace({
      cwd: sb.ws,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topicId: 'T1',
      title: 'Hero Overview 8-Rule Lint & Stop-Gate Suite',
      autoApproveKickoff: true,
    });
    markTopicFinalizationState(sb.ws, 'T1', 'COMPLETED');

    const evalStop = (roleName, assistantText) => {
      const res = evaluateStopContract(
        { cwd: sb.ws, last_assistant_message: assistantText },
        { cwd: sb.ws, explicitRole: roleName, assistantText, stateless: true, _skipGateFriction: true }
      );
      return { allowed: res.decision !== 'continue', reason: res.reason || '' };
    };

    // 1. NIL PATH: Workspace without `work/overview/` returns 0 violations and passes checkWorkspaceLayout
    assert.deepEqual(lintWorkspaceHeroOverviews(sb.ws), []);
    assert.equal(checkWorkspaceLayout({ cwd: sb.ws }).ok, true);

    // 2. EMPTY PATH: Empty `work/overview/T1/export/` blocks @res-illustrator READY_FOR_CRITIQUE stop-gate
    fs.mkdirSync(path.join(sb.ws, 'work', 'overview', 'T1', 'export'), { recursive: true });
    const emptyArt = verifyIllustratorTurnArtifacts({ cwd: sb.ws, topic: 'T1', status: 'READY_FOR_CRITIQUE' });
    assert.equal(emptyArt.ok, false);
    const emptyStop = evalStop('res-illustrator', '@res-art-critic [done] Compiled empty export.\nHERO_VISUAL_STATUS: READY_FOR_CRITIQUE');
    assert.equal(emptyStop.allowed, false);

    // Interim [ask]/[discuss] and HERO_VISUAL_STATUS: BLOCKED are permitted
    assert.equal(evalStop('res-illustrator', '@res-lead [ask] Should Stage 2 highlight Sinkhorn iteration K=4?').allowed, true);
    assert.equal(evalStop('res-illustrator', '@res-controller [done] Missing winning method source.\nHERO_VISUAL_STATUS: BLOCKED').allowed, true);

    // 3. HAPPY PATH: Compliant 6-layer Hero Overview passes all 8 rules + CLI `hero-viz-check --strict` + stop-gate!
    const ovBase = seedWinningMethodAndCompliantHeroBundle(sb.ws, 'T1', 'nature-gigapath');
    const t0 = performance.now();
    const happyRes = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    const elapsedMs = performance.now() - t0;
    assert.equal(happyRes.ok, true, JSON.stringify(happyRes.errors, null, 2));
    assert.equal(happyRes.errorCount, 0);
    assert.ok(elapsedMs < 250, `Expected fast deterministic lint, took ${elapsedMs.toFixed(1)}ms`);

    const cliOk = runLedgerCli(['hero-viz-check', '--cwd', sb.ws, '--topic', 'T1', '--strict', '--json']);
    assert.equal(cliOk.status, 0, cliOk.stderr || cliOk.stdout);
    assert.equal(JSON.parse(cliOk.stdout).ok, true);
    assert.equal(checkWorkspaceLayout({ cwd: sb.ws }).ok, true);

    const readyStop = evalStop('res-illustrator', '@res-art-critic [done] Figure 1 Hero Overview ready.\nHERO_VISUAL_STATUS: READY_FOR_CRITIQUE');
    assert.equal(readyStop.allowed, true, readyStop.reason);

    // Anti-impersonation: non-illustrator (`res-visualizer`) forging `HERO_VISUAL_STATUS:` is blocked!
    const forgedHero = evalStop('res-visualizer', 'HERO_VISUAL_STATUS: READY_FOR_CRITIQUE');
    assert.equal(forgedHero.allowed, false);
    assert.match(forgedHero.reason, /@res-illustrator/i);

    // 4. ERROR PATH MATRIX: Trigger and assert every one of the 8 rules deterministically
    const bpPath = path.join(ovBase, 'blueprint', 'overview-blueprint.json');
    const stylePath = path.join(ovBase, 'blueprint', 'style-dna.json');
    const svgPath = path.join(ovBase, 'export', 'fig1_method_overview.svg');
    const pdfPath = path.join(ovBase, 'export', 'fig1_method_overview.pdf');
    const drawioPath = path.join(ovBase, 'export', 'fig1_method_overview.drawio');
    const grayPath = path.join(ovBase, 'preview', 'fig1_method_overview_gray.png');
    const manPath = path.join(ovBase, 'export', 'overview-manifest.json');

    const origBp = fs.readFileSync(bpPath, 'utf8');
    const origStyle = fs.readFileSync(stylePath, 'utf8');
    const origSvg = fs.readFileSync(svgPath, 'utf8');
    const origPdf = fs.readFileSync(pdfPath);
    const origMan = fs.readFileSync(manPath, 'utf8');

    // Rule 1: HERO_MISSING_OR_INVALID_BLUEPRINT (hardcoded #RRGGBB in blueprint + invalid stylePreset)
    const hexBp = JSON.parse(origBp);
    hexBp.modules[0].illegalFill = '#3B82F6';
    fs.writeFileSync(bpPath, JSON.stringify(hexBp, null, 2));
    fs.writeFileSync(stylePath, JSON.stringify({ stylePreset: 'cyberpunk-neon-slop' }, null, 2));
    const r1 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r1.ok, false);
    assert.ok(r1.errors.filter((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT).length >= 2);
    fs.writeFileSync(bpPath, origBp);
    fs.writeFileSync(stylePath, origStyle);

    // Rule 2: HERO_CODE_ANCHOR_BROKEN (hallucinated symbol not in winning source)
    const fakeAnchorBp = JSON.parse(origBp);
    fakeAnchorBp.modules[1].codeAnchor.symbol = 'HallucinatedHyperTransformer';
    fs.writeFileSync(bpPath, JSON.stringify(fakeAnchorBp, null, 2));
    const r2 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r2.ok, false);
    assert.ok(r2.errors.some((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN));
    // Verify stop-gate also blocks @res-illustrator when hero-viz-check fails on disk!
    assert.equal(evalStop('res-illustrator', '@res-art-critic [done] Broken anchor.\nHERO_VISUAL_STATUS: REVISED').allowed, false);
    fs.writeFileSync(bpPath, origBp);

    // Rule 3: HERO_SVG_SEMANTIC_LAYER_MISSING (missing layer_04_connectors + <foreignObject>)
    const brokenLayerSvg = origSvg
      .replace('id="layer_04_connectors"', 'id="layer_broken_connectors"')
      .replace('</svg>', '  <foreignObject width="50" height="20"><div>bad</div></foreignObject>\n</svg>');
    fs.writeFileSync(svgPath, brokenLayerSvg);
    const r3 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r3.ok, false);
    assert.ok(r3.errors.filter((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING).length >= 2);
    fs.writeFileSync(svgPath, origSvg);

    // Rule 4: HERO_SHREDDED_PATH_PSEUDO_TEXT (> 1200 <path> elements simulating vtracer bitmap shredding)
    const shreddedPaths = Array.from({ length: 1205 }, (_, i) => `<path d="M ${i} 0 L ${i + 1} 1" />`).join('\n');
    fs.writeFileSync(svgPath, origSvg.replace('<g id="layer_03_illustrations">', `<g id="layer_03_illustrations">\n${shreddedPaths}`));
    const r4 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r4.ok, false);
    assert.ok(r4.errors.some((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_SHREDDED_PATH_PSEUDO_TEXT));
    fs.writeFileSync(svgPath, origSvg);

    // Rule 5: HERO_CONTAINER_NOT_PRIMITIVE (ragged >12-command traced path replacing clean <rect> container)
    const raggedD = Array.from({ length: 16 }, (_, i) => `${i === 0 ? 'M' : 'L'} ${24 + i} ${34 + (i % 3)}`).join(' ') + ' Z';
    const nonPrimSvg = origSvg.replace(
      '<rect x="24" y="34" width="180" height="96" rx="5" fill="#FFFFFF" stroke="#2E4057" stroke-width="1.2" />',
      `<path d="${raggedD}" fill="#FFFFFF" stroke="#2E4057" />`
    );
    fs.writeFileSync(svgPath, nonPrimSvg);
    const r5 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r5.ok, false);
    assert.ok(r5.errors.some((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_CONTAINER_NOT_PRIMITIVE));
    fs.writeFileSync(svgPath, origSvg);

    // Rule 6: HERO_INHERITED_NATURE_BASELINE + HERO_DRAWIO_RETIRED_PURE_SVG (PDF Type-3 font + retired .drawio + personal path + leaked sk- key)
    fs.writeFileSync(pdfPath, buildCompliantPdfBytes(518, 260, '/Type3'));
    fs.writeFileSync(drawioPath, '<mxfile compressed="false"><diagram id="d1"/></mxfile>', 'utf8');
    const syntheticHomePath = ['', 'Us' + 'ers', 'alice', 'secret_diagram.svg'].join('/');
    const syntheticLeakedKey = ['sk', 'leakedsecret', '1234567890abcd'].join('-');
    fs.writeFileSync(svgPath, origSvg.replace('</svg>', `<!-- ${syntheticHomePath} ${syntheticLeakedKey} -->\n</svg>`));
    const r6 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r6.ok, false);
    assert.ok(r6.errors.filter((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_INHERITED_NATURE_BASELINE).length >= 3);
    assert.ok(r6.errors.some((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_DRAWIO_RETIRED_PURE_SVG));
    fs.writeFileSync(pdfPath, origPdf);
    fs.unlinkSync(drawioPath);
    fs.writeFileSync(svgPath, origSvg);

    // Rule 7: HERO_UNDECLARED_CONTAINER_COLLISION (overlapping sibling bboxes in same zoneId, then exempted via allowOverlapWith)
    const collideBp = JSON.parse(origBp);
    collideBp.modules[1].zoneId = 'zone_macro';
    collideBp.modules[1].bbox = [100, 50, 180, 96]; // overlaps [24, 34, 180, 96]
    fs.writeFileSync(bpPath, JSON.stringify(collideBp, null, 2));
    const r7Fail = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r7Fail.ok, false);
    assert.ok(r7Fail.errors.some((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_UNDECLARED_CONTAINER_COLLISION));

    collideBp.modules[0].allowOverlapWith = ['mod_sinkhorn_router'];
    collideBp.modules[1].allowOverlapWith = ['mod_gated_attn'];
    fs.writeFileSync(bpPath, JSON.stringify(collideBp, null, 2));
    const r7Exempt = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r7Exempt.ok, true, JSON.stringify(r7Exempt.errors));
    fs.writeFileSync(bpPath, origBp);

    // Rule 8: HERO_MISSING_GRAY_OR_CAPTION_MANIFEST (missing *_gray.png + subjective hype word in boldLeadTitle)
    fs.unlinkSync(grayPath);
    const hypeMan = JSON.parse(origMan);
    hypeMan.boldLeadTitle = 'Revolutionary paradigm-shifting architecture that dramatically outperforms everything.';
    fs.writeFileSync(manPath, JSON.stringify(hypeMan, null, 2));
    const r8 = runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true });
    assert.equal(r8.ok, false);
    assert.ok(r8.errors.filter((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_MISSING_GRAY_OR_CAPTION_MANIFEST).length >= 2);

    // Restore clean bundle and confirm 100% green again
    fs.writeFileSync(grayPath, buildMinimalPngBytes());
    fs.writeFileSync(manPath, origMan);
    assert.equal(runHeroVizCheck({ cwd: sb.ws, topic: 'T1', strict: true }).ok, true);
  } finally {
    sb.cleanup();
  }
});

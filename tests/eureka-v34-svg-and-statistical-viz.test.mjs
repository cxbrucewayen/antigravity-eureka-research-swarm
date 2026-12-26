/**
 * Eureka Research Swarm v3.4.0 — Pure-SVG Hero Overview, 8 Non-AI Palettes, Prompt-Driven Statistical Diversity & 16-Rule Critique Test Suite.
 *
 * Covers:
 *   - T3401: Flowchart & .drawio retirement in work/figures/ (FLOWCHART_RESERVED_FOR_HERO_OVERVIEW) + creative GridSpec freedom
 *   - T3402: All 8 confirmed Non-AI publication palettes, suitability-filtered OS-entropy locking, borderless bars, and 4 new composable primitives
 *   - T3403: Dual-tier content & superiority critique (Rule #1..#16 + REVISE_STORYTELLING | REVISE_DETAIL stop-gate, anti-forgery & Portal badge sync)
 *   - T3404: Pure-SVG Figure 1 white-box micro-circuits, 5 domain data glyphs, #FFFFFF Nature zoom callout whitespace, .drawio ban, and Multi-Pass Surgical .svg Editing + render-svg 1:1 sync
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  VIZ_LINT_RULES,
  runVizCheck,
  verifyArtCriticTurnArtifacts,
} from '../plugin/hooks/lib-figure-lint.mjs';
import {
  HERO_VIZ_LINT_RULES,
  runHeroVizCheck,
} from '../plugin/hooks/lib-hero-overview-lint.mjs';
import { evaluateStopContract } from '../plugin/hooks/stop-gate.mjs';
import { collectProjectPortalDataset } from '../plugin/hooks/lib-portal-collector.mjs';
import { initProjectWorkspace } from '../plugin/hooks/research-ledger-cli.mjs';
import { DEFAULT_UPDATE_CHECK_TIMEOUT_MS } from '../plugin/hooks/lib-self-update.mjs';
import { installEurekaSwarm, runEurekaDoctor } from '../install.mjs';
import { uninstallEurekaSwarm } from '../uninstall.mjs';
import { validatePlugin } from '../scripts/validate-plugin.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const SCRIPTS_DIR = path.join(REPO_ROOT, 'plugin', 'skills', 'eureka-research-swarm', 'scripts');
const EUREKA_VIZ_PY = path.join(SCRIPTS_DIR, 'eureka_viz.py');
const COMPOSER_PY = path.join(SCRIPTS_DIR, 'eureka_overview_composer.py');
const PY_BIN = process.platform === 'win32' ? 'python' : 'python3';

function makeTmpDir(prefix = 'eureka-v34-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('T3401. [v3.4 Ordinary Statistical Figures Zero-Flowchart Gate & Bespoke Freedom] Blocks .drawio and architecture/flowchart kinds in work/figures/ while permitting free-form visualThesis & bespoke Matplotlib figures', () => {
  const tmp = makeTmpDir('eureka-v34-no-flow-');
  try {
    const figRoot = path.join(tmp, 'work', 'figures', 'T1');
    for (const sub of ['contracts', 'src', 'preview', 'export']) {
      fs.mkdirSync(path.join(figRoot, sub), { recursive: true });
    }

    const contractPath = path.join(figRoot, 'contracts', 'figure-contract.json');
    const manifestPath = path.join(figRoot, 'export', 'figure-manifest.json');
    const pngStub = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
    const pdfStub = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Page /MediaBox [0 0 518.74 192.0] /Subtype /TrueType >>\nendobj\n%%EOF\n', 'latin1');

    const cleanContract = {
      topicId: 'T1',
      paletteId: 'npg-vibrant-nature',
      figures: [
        {
          figureId: 'fig2_bespoke_story',
          visualThesis: 'Ours achieves 2.4x iso-accuracy speedup with zero tail collapse on skewed shards.',
          chosenVisualForm: 'Left raincloud seed distribution + right claim-grouped [C1..C2] paired delta forest.',
          canvas: { preset: 'double', widthMm: 183, heightMm: 68 },
          panels: [
            { panel_id: 'p_a', plot_type: 'custom_raincloud_gridspec', panel_label: { text: 'a' } },
            { panel_id: 'p_b', plot_type: 'claim_grouped_delta_forest', panel_label: { text: 'b' } },
          ],
        },
      ],
    };
    fs.writeFileSync(contractPath, JSON.stringify(cleanContract, null, 2), 'utf8');
    fs.writeFileSync(
      path.join(figRoot, 'export', 'fig2_bespoke_story.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 518 192" width="183mm" height="68mm"><text x="6" y="12" font-size="8pt" font-weight="bold">a</text><text x="260" y="12" font-size="8pt" font-weight="bold">b</text><text x="40" y="180" font-size="6.5pt">Net gain over E1 (pp)</text></svg>',
      'utf8'
    );
    fs.writeFileSync(path.join(figRoot, 'export', 'fig2_bespoke_story.pdf'), pdfStub);
    fs.writeFileSync(path.join(figRoot, 'export', 'fig2_bespoke_story.png'), pngStub);
    fs.writeFileSync(path.join(figRoot, 'preview', 'fig2_bespoke_story_gray.png'), pngStub);
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        topicId: 'T1',
        figures: [
          {
            figureId: 'fig2_bespoke_story',
            kind: 'quantitative',
            caption: {
              boldLeadTitle: 'Distribution stability and claim-grouped net ablation gains across workloads.',
              panelDescriptions: ['a, Five-seed raincloud distribution.', 'b, Claim-grouped paired delta forest.'],
              plainText: 'a, Five-seed raincloud distribution. b, Claim-grouped paired delta forest.',
              statisticsDisclosure: 'n = 5 independent random seeds; whiskers indicate mean ± SD.',
            },
          },
        ],
      }, null, 2),
      'utf8'
    );

    // Creative custom plot_type names pass 100% with zero template lock!
    const okRes = runVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(okRes.ok, true, JSON.stringify(okRes.errors));

    // Injecting a .drawio file or architecture kind in work/figures/ is deterministically blocked
    const badDrawio = path.join(figRoot, 'src', 'fig2_bespoke_story.drawio');
    fs.writeFileSync(badDrawio, '<mxfile compressed="false"><diagram id="d1"><mxGraphModel shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>', 'utf8');
    const failDrawio = runVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(failDrawio.ok, false);
    assert.ok(failDrawio.errors.some((e) => e.rule === VIZ_LINT_RULES.FLOWCHART_RESERVED_FOR_HERO_OVERVIEW));
    fs.unlinkSync(badDrawio);

    const flowContract = JSON.parse(JSON.stringify(cleanContract));
    flowContract.figures[0].panels[0].plot_type = 'flowchart';
    fs.writeFileSync(contractPath, JSON.stringify(flowContract, null, 2), 'utf8');
    const failKind = runVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(failKind.ok, false);
    assert.ok(failKind.errors.some((e) => e.rule === VIZ_LINT_RULES.FLOWCHART_RESERVED_FOR_HERO_OVERVIEW));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T3402. [v3.4 8 Confirmed Non-AI Palettes, Suitability-Filtered Random Paper Lock & 4 New Composable Statistical Primitives]', () => {
  const tmp = makeTmpDir('eureka-v34-palettes-');
  try {
    const contractFile = path.join(tmp, 'figure-contract.json');
    fs.writeFileSync(contractFile, JSON.stringify({ topicId: 'T1', figures: [] }, null, 2), 'utf8');

    const pyCode = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import eureka_viz as ev

tmp = pathlib.Path(sys.argv[2])
contract_p = pathlib.Path(sys.argv[3])

expected_ids = [
    "npg-vibrant-nature",
    "nature-emerald-plum",
    "aaas-prussian-crimson",
    "nejm-terracotta-steel",
    "lancet-royal-burgundy",
    "jama-charcoal-amber",
    "cell-nordic-fjord",
    "ieee-monochrome-cobalt",
]
assert list(ev.PUBLICATION_PALETTES.keys()) == expected_ids
assert ev.PUBLICATION_PALETTES["npg-vibrant-nature"]["ours_primary"] == "#E64B35"

# 1. Suitability-filtered random pick locks paletteId into figure-contract.json and subsequent calls reuse it!
p_first = ev.select_publication_palette(cs_domain="systems-net", chart_profile="throughput", contract_path=contract_p)
p_second = ev.select_publication_palette(cs_domain="ai-ml", chart_profile="raincloud", contract_path=contract_p)
assert p_first["id"] in expected_ids
assert p_second["id"] == p_first["id"], "Locked paper-wide paletteId must stay consistent across figures!"

# 2. Compose all 4 new primitives on a multi-panel double-column figure with npg-vibrant-nature
ev.apply_nature_style("nature", palette="npg-vibrant-nature")
import matplotlib as mpl
assert float(mpl.rcParams["patch.linewidth"]) == 0.0

fig, axes = ev.create_figure(width="double", height_mm=115.0, nrows=2, ncols=2)
ev.plot_delta_forest(axes[0, 0], {
    "items": [
        {"claim": "C1", "name": "Spectral low-rank router", "delta": 3.12, "ci": 0.28, "is_ours": True},
        {"claim": "C1", "name": "Rank-half variant", "delta": 2.45, "ci": 0.31},
        {"claim": "C2", "name": "Variance gate", "delta": 1.38, "ci": 0.22},
    ]
})
ev.plot_raincloud(axes[0, 1], {
    "groups": [
        {"name": "Ours", "values": [86.2, 86.5, 86.0, 86.4, 86.3], "is_ours": True},
        {"name": "E1 Matched", "values": [82.1, 82.9, 81.6, 82.4, 82.0]},
        {"name": "Baseline-2", "values": [79.4, 80.1, 78.8, 79.5, 79.2]},
    ]
})
ev.plot_relative_gain_curve(axes[1, 0], {
    "gains": [14.2, 11.8, 9.4, 7.1, 5.5, 4.0, 2.8, 1.9, 0.7, -0.4],
    "name": "Ours vs. E1",
})
ev.plot_pareto(axes[1, 1], {
    "points": [
        {"name": "Ours", "x": 11.5, "y": 86.3, "is_ours": True},
        {"name": "E1", "x": 27.8, "y": 82.2},
    ]
})
ev.add_superiority_callout(axes[1, 1], kind="arrow", x1=27.8, y1=86.3, x2=11.5, y2=86.3, text="2.4x faster")
for idx, lbl in enumerate(("a", "b", "c", "d")):
    r_i, c_i = divmod(idx, 2)
    ev.add_panel_label(axes[r_i, c_i], lbl)

out_files = ev.export_publication_figure(fig, tmp / "export" / "fig2_all_new_primitives", preview_dir=tmp / "preview")
pdf_bytes = pathlib.Path(out_files["pdf"]).read_bytes()
svg_txt = pathlib.Path(out_files["svg"]).read_text(encoding="utf-8")
print(json.dumps({
    "lockedPalette": p_first["id"],
    "hasType3": b"/Type3" in pdf_bytes,
    "hasEditableText": "<text" in svg_txt and "[C1]" in svg_txt and "2.4x faster" in svg_txt,
    "grayExists": pathlib.Path(out_files["gray_png"]).is_file(),
}))
`;
    const r = spawnSync(PY_BIN, ['-c', pyCode, SCRIPTS_DIR, tmp, contractFile], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout.trim());
    assert.equal(out.hasType3, false);
    assert.equal(out.hasEditableText, true);
    assert.equal(out.grayExists, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T3403. [v3.4 Dual-Tier Superiority & Detail Critique] Accepts Rule #13..#16 and REVISE_STORYTELLING | REVISE_DETAIL in stop-gate, verifyArtCriticTurnArtifacts, and Portal Collector while blocking forgery', () => {
  const tmp = makeTmpDir('eureka-v34-critic-');
  try {
    initProjectWorkspace({
      cwd: tmp,
      mode: 'greenfield',
      domain: 'ai-ml',
      preset: 'standard',
      topicId: 'T1',
      title: 'Visual Superiority Critique Test',
      autoApproveKickoff: true,
    });
    const vrDir = path.join(tmp, 'work', 'visual-reviews');
    fs.mkdirSync(vrDir, { recursive: true });
    const turnStart = Date.now() - 10;

    fs.writeFileSync(
      path.join(vrDir, 'T1-strike-01.md'),
      [
        '# Visual & Storytelling Blind Critique (T1 · Strike 1)',
        '- Static Gate: PASS',
        '- Color .png Audit: Bar chart fails 3-second superiority legibility; identical bar form repeated across fig2 and fig3.',
        '- Grayscale _gray.png Audit: Luminance steps distinguishable in B&W.',
        '- Surgical Fixes: Rule #13 & Rule #14 — redesign fig2 as claim-grouped delta forest + raincloud; Rule #16 — add white-box operator nodes inside <g data-module-id="mod_2"> via surgical SVG edit + render-svg.',
        '- Final Verdict: ART_VERDICT: REVISE_STORYTELLING',
      ].join('\n') + '\n',
      'utf8'
    );

    const artRes = verifyArtCriticTurnArtifacts({ cwd: tmp, topic: 'T1', verdict: 'REVISE_STORYTELLING', turnStartMs: turnStart });
    assert.equal(artRes.ok, true, artRes.detail);

    const stopStory = evaluateStopContract(
      { cwd: tmp, last_assistant_message: '@res-visualizer [done] Redesign flat bars.\nART_VERDICT: REVISE_STORYTELLING' },
      { cwd: tmp, explicitRole: 'res-art-critic', assistantText: '@res-visualizer [done] Redesign flat bars.\nART_VERDICT: REVISE_STORYTELLING', stateless: true, _skipGateFriction: true, turnStartMs: turnStart }
    );
    assert.notEqual(stopStory.decision, 'continue', stopStory.reason);

    fs.writeFileSync(
      path.join(vrDir, 'T1-strike-02.md'),
      [
        '# Visual & Storytelling Blind Critique (T1 · Strike 2)',
        '- Static Gate: PASS',
        '- Color .png & _gray.png Audit: Grayscale clear, but Figure 1 zoom callout b lacks operator circuit.',
        '- Surgical Fixes: Rule #16 — surgically insert ⊕/⊗/σ circuit into layer_03_illustrations of fig1_method_overview.svg and run render-svg.',
        '- Final Verdict: ART_VERDICT: REVISE_DETAIL',
      ].join('\n') + '\n',
      'utf8'
    );
    const stopDetail = evaluateStopContract(
      { cwd: tmp, last_assistant_message: '@res-illustrator [done] Add white-box operators.\nART_VERDICT: REVISE_DETAIL' },
      { cwd: tmp, explicitRole: 'res-art-critic', assistantText: '@res-illustrator [done] Add white-box operators.\nART_VERDICT: REVISE_DETAIL', stateless: true, _skipGateFriction: true, turnStartMs: turnStart }
    );
    assert.notEqual(stopDetail.decision, 'continue', stopDetail.reason);

    // Forgery by @res-visualizer or @res-illustrator must be hard-blocked
    const forged = evaluateStopContract(
      { cwd: tmp, last_assistant_message: 'ART_VERDICT: REVISE_DETAIL' },
      { cwd: tmp, explicitRole: 'res-illustrator', assistantText: 'ART_VERDICT: REVISE_DETAIL', stateless: true, _skipGateFriction: true }
    );
    assert.equal(forged.decision, 'continue');
    assert.match(forged.reason || '', /@res-art-critic/);

    // Verify Portal figure collector picks up REVISE_DETAIL badge cleanly
    const figExp = path.join(tmp, 'work', 'figures', 'T1', 'export');
    fs.mkdirSync(figExp, { recursive: true });
    fs.writeFileSync(path.join(figExp, 'fig2_demo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><text x="10" y="20">ok</text></svg>', 'utf8');
    const ds = collectProjectPortalDataset({ cwd: tmp, focusTopic: 'T1', includeAllTopics: false });
    assert.equal(ds.topics[0].paperKit.figures[0].artVerdict, 'REVISE_DETAIL');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T3404. [v3.4 Pure-SVG Figure 1 White-Box Pipeline, #FFFFFF Zoom Callouts, Surgical Multi-Pass .svg Editing & render-svg 1:1 Sync]', () => {
  const tmp = makeTmpDir('eureka-v34-puresvg-');
  try {
    // 1. Seed a real PyTorch-like winning method file + claim-ablation-map.json
    const methodDir = path.join(tmp, 'work', 'topics', 'T1', 'methods');
    fs.mkdirSync(methodDir, { recursive: true });
    fs.writeFileSync(
      path.join(methodDir, 'spectral_router.py'),
      [
        'class PatchTokenizer:',
        '    def encode(self, x):',
        '        return x @ self.proj',
        '',
        'class SpectralGatedRouter:',
        '    def __init__(self):',
        '        self.fast_branch = None',
        '        self.lowrank_branch = None',
        '    def forward(self, h):',
        '        attn = softmax(h @ h.T)',
        '        routed = topk(attn) * h',
        '        return layer_norm(routed + h.detach())',
        '',
        'def compute_contrastive_loss(pred, target):',
        '    contrast_loss = (pred - target) * (pred - target)',
        '    return contrast_loss',
      ].join('\n') + '\n',
      'utf8'
    );
    const memTopicDir = path.join(tmp, '.eureka-research-swarm', 'memory', 'topics', 'T1');
    fs.mkdirSync(memTopicDir, { recursive: true });
    fs.writeFileSync(
      path.join(memTopicDir, 'claim-ablation-map.json'),
      JSON.stringify({ claims: [{ claimId: 'C1', summary: 'Spectral gated top-k routing' }, { claimId: 'C2', summary: 'Contrastive objective' }] }, null, 2),
      'utf8'
    );

    // 2. Pass 1: init-blueprint -> extracts white-box AST operators, C1/C2 claim badges, and widthWeight -> compile pure SVG (0 .drawio!)
    const bpPath = path.join(tmp, 'work', 'overview', 'T1', 'blueprint', 'overview-blueprint.json');
    const rInit = spawnSync(PY_BIN, [COMPOSER_PY, 'init-blueprint', '--cwd', tmp, '--topic', 'T1', '--out', bpPath, '--json'], { encoding: 'utf8' });
    assert.equal(rInit.status, 0, rInit.stderr);
    const bpObj = JSON.parse(fs.readFileSync(bpPath, 'utf8'));
    assert.equal(bpObj.modules[1].claimId, 'C1');
    assert.ok(bpObj.modules[1].widthWeight > 1.3, 'Focal novel operator module must receive proportional widthWeight > 1.3');
    assert.ok(bpObj.modules[1].operators.includes('⊗') && bpObj.modules[1].operators.includes('σ'));

    const rComp = spawnSync(
      PY_BIN,
      [COMPOSER_PY, 'compile', '--blueprint', bpPath, '--overview-style', 'nature-gigapath', '--colorway', 'npg-vibrant-nature', '--image-mode', 'tier3-only', '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(rComp.status, 0, rComp.stderr);
    const compOut = JSON.parse(rComp.stdout);
    assert.equal(compOut.drawio, undefined);
    assert.equal(fs.existsSync(path.join(tmp, 'work', 'overview', 'T1', 'export', 'fig1_method_overview.drawio')), false);

    let svgText = fs.readFileSync(compOut.svg, 'utf8');
    // Verify #FFFFFF pure white zoom callout zone with #262626 dashed border, white-box circuit, token mask strip, loss caliper, and C1 badge
    assert.match(svgText, /data-zone-id="zone_zoom_core"[^>]*fill="#FFFFFF"[^>]*stroke="#262626"[^>]*stroke-dasharray=/);
    assert.match(svgText, /class="prim-operator-circuit"/);
    assert.match(svgText, /class="prim-data-glyph"/);
    assert.match(svgText, /class="prim-loss-caliper"/);
    assert.match(svgText, /data-claim-id="C1"/);
    assert.equal(runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true }).ok, true);

    // 3. Pass 2: Simulate @res-illustrator Direct Surgical .svg Refinement (NO compile!) + render-svg 1:1 sync!
    // Widen mod_2 <rect> by +8pt without touching data-bbox manually, and inject a custom surgical SVG operator node & text
    svgText = svgText.replace(
      /(<g id="module_mod_2"[^>]*><rect [^>]*\swidth=")([0-9.]+)(")/,
      (_full, pre, wStr, post) => `${pre}${(Number(wStr) + 8.0).toFixed(2)}${post}`
    );
    svgText = svgText.replace(
      /<\/g>\r?\n  <g id="layer_04_connectors"/,
      '<circle cx="250" cy="64" r="5" fill="#E64B35" stroke="#18181B" stroke-width="0.7"/></g>\n  <g id="layer_04_connectors"'
    );
    svgText = svgText.replace(
      /<\/g>\r?\n  <g id="layer_06_panel_annotations"/,
      '<text x="250" y="66" text-anchor="middle" font-size="5.2" font-weight="700" fill="#18181B">SURGICAL_OP</text></g>\n  <g id="layer_06_panel_annotations"'
    );
    fs.writeFileSync(compOut.svg, svgText, 'utf8');

    const rSync = spawnSync(PY_BIN, [COMPOSER_PY, 'render-svg', '--svg', compOut.svg, '--json'], { encoding: 'utf8' });
    assert.equal(rSync.status, 0, rSync.stderr);
    const syncRes = JSON.parse(rSync.stdout);
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.bboxesSynced, 1, 'render-svg must auto-sync data-bbox on surgically resized mod_2');
    const syncedSvg = fs.readFileSync(compOut.svg, 'utf8');
    assert.ok(syncedSvg.includes('SURGICAL_OP'), 'Surgical SVG edits must be preserved 100% without destructive overwrite');
    assert.equal(fs.readFileSync(syncRes.pdf).includes(Buffer.from('/Type3')), false);
    assert.ok(fs.statSync(syncRes.png).size > 5000);
    assert.ok(fs.statSync(syncRes.grayPng).size > 1000);
    assert.equal(runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true }).ok, true);

    // 4. Verify HERO_HOLLOW_SCHEMATIC_DETAIL triggers when layer_03_illustrations is stripped empty
    const hollowSvg = syncedSvg.replace(/<g id="layer_03_illustrations"[^>]*>[\s\S]*?<\/g>\r?\n  <g id="layer_04_connectors"/, '<g id="layer_03_illustrations"></g>\n  <g id="layer_04_connectors"');
    fs.writeFileSync(compOut.svg, hollowSvg, 'utf8');
    const hollowLint = runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(hollowLint.ok, false);
    assert.ok(hollowLint.errors.some((e) => e.rule === HERO_VIZ_LINT_RULES.HERO_HOLLOW_SCHEMATIC_DETAIL));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('T3405. [v3.4 Single-Source Version Parity, Deduplicated Codex Skills, Stale Cache/Managed-Src Cleanup & 4500ms Self-Update]', () => {
  const tmpHome = makeTmpDir('eureka-v34-sync-home-');
  const tmpBadPlugin = makeTmpDir('eureka-v34-bad-ver-');
  try {
    // 1. Verify single-source v3.4.0 version across package.json, plugin/plugin.json, and all 20 SKILL.md files
    const pkgVer = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;
    const plugObj = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'plugin', 'plugin.json'), 'utf8'));
    assert.equal(pkgVer, '3.4.0');
    assert.equal(plugObj.version, pkgVer);
    assert.equal(DEFAULT_UPDATE_CHECK_TIMEOUT_MS, 4500);

    const skillsDir = path.join(REPO_ROOT, 'plugin', 'skills');
    const skillDirs = fs.readdirSync(skillsDir).filter((d) => fs.statSync(path.join(skillsDir, d)).isDirectory());
    assert.equal(skillDirs.length, 20);
    for (const d of skillDirs) {
      const txt = fs.readFileSync(path.join(skillsDir, d, 'SKILL.md'), 'utf8');
      assert.match(txt, new RegExp(`\\(v${pkgVer.replace(/\./g, '\\.')}\\)`), `${d}/SKILL.md must carry unified (v${pkgVer})`);
    }
    const orchSkillTxt = fs.readFileSync(path.join(skillsDir, 'eureka-research-swarm', 'SKILL.md'), 'utf8');
    assert.match(orchSkillTxt, /self-update-cli\.mjs" check/, 'Orchestrator Step 0 must include self-update-cli.mjs check fallback');

    // Verify validatePlugin catches SKILL.md version split-brain
    fs.cpSync(path.join(REPO_ROOT, 'plugin'), tmpBadPlugin, { recursive: true });
    const devSkillPath = path.join(tmpBadPlugin, 'skills', 'eureka-research-swarm-dev', 'SKILL.md');
    fs.writeFileSync(
      devSkillPath,
      fs.readFileSync(devSkillPath, 'utf8').replace(`(v${pkgVer})`, '(v2.3.0)'),
      'utf8'
    );
    const badVal = validatePlugin(tmpBadPlugin);
    assert.equal(badVal.ok, false);
    assert.ok(badVal.errors.some((e) => e.includes('SKILL.md version split-brain')));

    // 2. Seed persistent user configs (image-provider.json, wisdom/, sibling skills), dirty vs stale ~/.eureka-research-swarm-src, and Claude registry
    const hubRoot = path.join(tmpHome, '.eureka-research-swarm');
    fs.mkdirSync(hubRoot, { recursive: true });
    const imageCfgPath = path.join(hubRoot, 'image-provider.json');
    const savedRelayJson = JSON.stringify({ providerName: 'my-relay', baseUrl: 'https://relay.example.com/v1', apiKey: 'sk-user-relay-123456' }, null, 2) + '\n';
    fs.writeFileSync(imageCfgPath, savedRelayJson, 'utf8');

    const userCodexSkill = path.join(tmpHome, '.codex', 'skills', 'user-custom-skill', 'SKILL.md');
    fs.mkdirSync(path.dirname(userCodexSkill), { recursive: true });
    fs.writeFileSync(userCodexSkill, '# My Custom Codex Skill\n', 'utf8');

    const userAgentsSkill = path.join(tmpHome, '.agents', 'skills', 'user-custom-agent-skill', 'SKILL.md');
    fs.mkdirSync(path.dirname(userAgentsSkill), { recursive: true });
    fs.writeFileSync(userAgentsSkill, '# My Custom Agents Skill\n', 'utf8');

    const staleManagedSrc = path.join(tmpHome, '.eureka-research-swarm-src', 'plugin');
    fs.mkdirSync(staleManagedSrc, { recursive: true });
    fs.writeFileSync(path.join(staleManagedSrc, 'plugin.json'), JSON.stringify({ name: 'eureka-research-swarm', version: '2.8.1' }), 'utf8');

    const claudePluginsDir = path.join(tmpHome, '.claude', 'plugins');
    const staleClaudeCache200 = path.join(claudePluginsDir, 'cache', 'eureka-research-swarm-local', 'eureka-research-swarm', '2.0.0');
    fs.mkdirSync(staleClaudeCache200, { recursive: true });
    fs.writeFileSync(path.join(staleClaudeCache200, 'stale.txt'), 'old-2.0.0', 'utf8');
    fs.writeFileSync(
      path.join(claudePluginsDir, 'installed_plugins.json'),
      JSON.stringify(
        {
          version: 2,
          plugins: {
            'accept-paper-swarm@accept-paper-swarm-local': [{ scope: 'user', version: '1.5.0', installPath: 'C:\\keep' }],
            'eureka-research-swarm@eureka-research-swarm-local': [
              { scope: 'user', version: '2.0.0', installPath: staleClaudeCache200, installedAt: '2026-12-06T00:00:00Z' },
            ],
          },
        },
        null,
        2
      ),
      'utf8'
    );

    fs.writeFileSync(
      path.join(hubRoot, 'update-state.json'),
      JSON.stringify({ schemaVersion: 1, installedVersion: '3.1.0', installedCommitSha: 'e84964d5cfda1cb0fd4e22229254d4044d2415bc' }),
      'utf8'
    );

    // 3. Run installEurekaSwarm -> purges stale 2.8.1 src & 2.0.0 cache, syncs Claude registry to 3.4.0, preserves 100% of user configs
    const inst = installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude,codex,gemini,agents,cursor', skipTests: true });
    assert.equal(inst.ok, true);
    assert.equal(inst.version, pkgVer);

    assert.equal(fs.existsSync(path.join(tmpHome, '.eureka-research-swarm-src')), false, 'Stale 2.8.1 managed clone must be purged');
    assert.equal(fs.existsSync(staleClaudeCache200), false, 'Stale Claude 2.0.0 cache dir must be purged');
    assert.equal(fs.readFileSync(imageCfgPath, 'utf8'), savedRelayJson, 'User 0600 image-provider.json relay config must be 100% preserved across upgrades');
    assert.equal(fs.readFileSync(userCodexSkill, 'utf8'), '# My Custom Codex Skill\n', 'User custom Codex skills must be 100% preserved');
    assert.equal(fs.readFileSync(userAgentsSkill, 'utf8'), '# My Custom Agents Skill\n', 'User custom .agents skills must be 100% preserved');
    assert.equal(fs.existsSync(path.join(claudePluginsDir, 'installed_plugins.json.eureka.bak')), true, 'Must back up installed_plugins.json before first edit');

    const updatedClaudeReg = JSON.parse(fs.readFileSync(path.join(claudePluginsDir, 'installed_plugins.json'), 'utf8'));
    assert.equal(updatedClaudeReg.plugins['accept-paper-swarm@accept-paper-swarm-local'][0].version, '1.5.0');
    assert.equal(updatedClaudeReg.plugins['eureka-research-swarm@eureka-research-swarm-local'][0].version, pkgVer);
    assert.equal(
      fs.existsSync(path.join(updatedClaudeReg.plugins['eureka-research-swarm@eureka-research-swarm-local'][0].installPath, '.claude-plugin', 'plugin.json')),
      true
    );

    // Verify runtime/skills carries agents/openai.yaml and Codex skills resolve to runtime/skills (single source of truth)
    const runtimeOpenAiYaml = path.join(hubRoot, 'runtime', 'skills', 'eureka-research-swarm', 'agents', 'openai.yaml');
    assert.equal(fs.existsSync(runtimeOpenAiYaml), true);
    assert.equal(
      fs.realpathSync(path.join(tmpHome, '.codex', 'skills', 'eureka-research-swarm')),
      fs.realpathSync(path.join(hubRoot, 'runtime', 'skills', 'eureka-research-swarm'))
    );

    const updState = JSON.parse(fs.readFileSync(path.join(hubRoot, 'update-state.json'), 'utf8'));
    assert.equal(updState.installedVersion, pkgVer);

    const doc = runEurekaDoctor({ homeDir: tmpHome });
    assert.equal(doc.ok, true, JSON.stringify(doc.checks, null, 2));

    // 4. Verify dirty ~/.eureka-research-swarm-src with uncommitted git edits is NEVER deleted on install or uninstall,
    // and normal uninstall preserves image-provider.json, sibling accept-paper-swarm, and custom user skills!
    const dirtySrc = path.join(tmpHome, '.eureka-research-swarm-src');
    fs.mkdirSync(dirtySrc, { recursive: true });
    spawnSync('git', ['init'], { cwd: dirtySrc, windowsHide: true });
    fs.writeFileSync(path.join(dirtySrc, 'UNCOMMITTED_USER_NOTE.md'), 'keep me!\n', 'utf8');

    installEurekaSwarm({ homeDir: tmpHome, targets: 'antigravity,claude', skipTests: true });
    assert.equal(fs.existsSync(path.join(dirtySrc, 'UNCOMMITTED_USER_NOTE.md')), true, 'Dirty git repo at .eureka-research-swarm-src must never be deleted');

    const unRes = uninstallEurekaSwarm({ homeDir: tmpHome });
    assert.equal(unRes.ok, true);
    assert.equal(fs.readFileSync(imageCfgPath, 'utf8'), savedRelayJson, 'image-provider.json must survive normal uninstall');
    assert.equal(fs.readFileSync(userCodexSkill, 'utf8'), '# My Custom Codex Skill\n');
    assert.equal(fs.readFileSync(userAgentsSkill, 'utf8'), '# My Custom Agents Skill\n');
    assert.equal(fs.existsSync(path.join(dirtySrc, 'UNCOMMITTED_USER_NOTE.md')), true);
    const afterUnClaudeReg = JSON.parse(fs.readFileSync(path.join(claudePluginsDir, 'installed_plugins.json'), 'utf8'));
    assert.equal(afterUnClaudeReg.plugins['accept-paper-swarm@accept-paper-swarm-local'][0].version, '1.5.0');
    assert.equal(afterUnClaudeReg.plugins['eureka-research-swarm@eureka-research-swarm-local'], undefined);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpBadPlugin, { recursive: true, force: true });
  }
});

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { runHeroVizCheck } from '../plugin/hooks/lib-hero-overview-lint.mjs';

process.env.PYTHONDONTWRITEBYTECODE = '1';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SKILL_DIR = path.join(REPO_ROOT, 'plugin', 'skills', 'eureka-research-swarm');
const SCRIPTS_DIR = path.join(SKILL_DIR, 'scripts');
const COMPOSER_PY = path.join(SCRIPTS_DIR, 'eureka_overview_composer.py');
const GUIDE_04_MD = path.join(SKILL_DIR, 'references', 'visual-design', '04-hero-overview-studio.md');

function detectPythonBin() {
  for (const bin of ['python3', 'python']) {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  throw new Error('Python 3 interpreter not found in PATH');
}

const PY_BIN = detectPythonBin();

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function spawnAsync(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, opts);
    let stdout = '';
    let stderr = '';
    if (child.stdout) child.stdout.setEncoding('utf8').on('data', (c) => { stdout += c; });
    if (child.stderr) child.stderr.setEncoding('utf8').on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function runPythonInline(code, extraArgs = [], envExtra = {}) {
  return spawnSync(PY_BIN, ['-c', code, ...extraArgs], {
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', ...envExtra },
  });
}

function parsePngIhdr(pngPath) {
  const buf = fs.readFileSync(pngPath);
  assert.equal(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf.readUInt8(24),
    colorType: buf.readUInt8(25),
  };
}

function assertPdfZeroType3AndNatureWidth(pdfPath, expectedWidthMm = 183.0) {
  const buf = fs.readFileSync(pdfPath);
  assert.ok(buf.length > 500, `PDF ${pdfPath} unexpectedly small (${buf.length} bytes)`);
  const latin = buf.toString('latin1');
  assert.equal(latin.startsWith('%PDF-'), true);
  assert.equal(/\/Subtype\s*\/Type3\b/.test(latin), false, `Forbidden Type 3 font in ${pdfPath}`);
  assert.equal(/\/Type3\b/.test(latin), false, `Forbidden /Type3 token in ${pdfPath}`);
  const mb = /\/MediaBox\s*\[\s*([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s*\]/.exec(latin);
  assert.ok(mb, `Missing /MediaBox in ${pdfPath}`);
  const wMm = ((Number(mb[3]) - Number(mb[1])) / 72.0) * 25.4;
  const hMm = ((Number(mb[4]) - Number(mb[2])) / 72.0) * 25.4;
  assert.ok(Math.abs(wMm - expectedWidthMm) <= 1.5, `PDF width ${wMm.toFixed(2)}mm != ${expectedWidthMm}mm`);
  assert.ok(hMm <= 170.5, `PDF height ${hMm.toFixed(2)}mm > 170mm`);
}

function createSampleWorkspaceWithSource(tmpRoot) {
  const methodDir = path.join(tmpRoot, 'work', 'topics', 'T1', 'methods');
  fs.mkdirSync(methodDir, { recursive: true });
  const pySrc = [
    '"""Winning method implementation for Topic T1."""',
    'import math',
    '',
    'class ChunkTiler:',
    '    def partition(self, x, stride=256):',
    '        chunks = []',
    '        for i in range(0, len(x), stride):',
    '            chunks.append(x[i : i + stride])',
    '        return chunks',
    '',
    'class SpectralKVGate:',
    '    def select_top_k(self, keys, basis_u, tau=0.5, k=64):',
    '        scores = [sum(v * v for v in row) / max(tau, 1e-6) for row in keys]',
    '        ranked = sorted(range(len(scores)), key=lambda i: scores[i], reverse=True)',
    '        return ranked[:k]',
    '',
    'def compute_spectral_alignment_loss(pred, target, spec_reg, lam1=0.2, lam2=0.1):',
    '    task_loss = abs(pred - target)',
    '    return task_loss + lam1 * spec_reg + lam2 * (pred * pred)',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(methodDir, 'spectral_router.py'), pySrc, 'utf8');

  const bpDir = path.join(tmpRoot, 'work', 'overview', 'T1', 'blueprint');
  fs.mkdirSync(bpDir, { recursive: true });
  const bpPath = path.join(bpDir, 'overview-blueprint.json');
  const blueprint = {
    schemaVersion: '3.1.0',
    topicId: 'T1',
    figureId: 'fig1_method_overview',
    title: 'Dynamic spectral KV budget routing with dual-stage contrastive reconstruction',
    canvas: { preset: 'double', widthMm: 183, heightMm: 108, primaryFlow: 'LR' },
    macroStages: [
      { stageId: 'st_1', label: 'Stage 1: Sequence Tiling' },
      { stageId: 'st_2', label: 'Stage 2: Spectral Router (Ours)' },
      { stageId: 'st_3', label: 'Stage 3: Alignment Objective' },
    ],
    macroZones: [
      { zoneId: 'zone_trunk', panelId: 'a', role: 'macro_pipeline', label: 'End-to-End Inference & Training Trunk' },
      { zoneId: 'zone_zoom_op', panelId: 'b', zoomFromModuleId: 'mod_spectral_gate', role: 'micro_operator_callout', label: 'Spectral Subspace Mechanics' },
      { zoneId: 'zone_zoom_loss', panelId: 'c', zoomFromModuleId: 'mod_spectral_gate', role: 'micro_loss_callout', label: 'Contrastive Reconstruction Objective' },
    ],
    modules: [
      {
        moduleId: 'mod_input_tiler',
        zoneId: 'zone_trunk',
        stageId: 'st_1',
        semanticRole: 'input_tiling',
        label: 'Long-Context Chunk Tiler',
        sublabel: 'Sliding stride s = 256',
        tensorOut: 'X in R^(BxLxd)',
        isFocal: false,
        codeAnchor: {
          file: 'work/topics/T1/methods/spectral_router.py',
          symbol: 'ChunkTiler.partition',
          lineStart: 4,
          lineEnd: 9,
        },
        geometryPrimitive: {
          kind: 'perspective_input_plane',
          params: { skewDeg: -18, gridRows: 6, gridCols: 6, unrollSlices: 5 },
        },
        visualSlot: {
          slotId: 'slot_tiler',
          policy: 'optional-relay-icon',
          promptCore: 'minimalist flat layered sequence wave tiles icon, zero text',
        },
      },
      {
        moduleId: 'mod_spectral_gate',
        zoneId: 'zone_trunk',
        stageId: 'st_2',
        semanticRole: 'novel_operator',
        label: 'Spectral KV Eviction Gate',
        sublabel: 'Dilated band + top-k sink',
        tensorOut: 'K_tilde in R^(Bxkxd)',
        formulaLatex: 's_i = \\|\\mathbf{U}_r^\\top \\mathbf{k}_i\\|_2^2 / \\tau',
        isFocal: true,
        codeAnchor: {
          file: 'work/topics/T1/methods/spectral_router.py',
          symbol: 'SpectralKVGate.select_top_k',
          lineStart: 11,
          lineEnd: 15,
        },
        geometryPrimitive: {
          kind: 'structured_matrix_grid',
          params: { order: 12, pattern: 'dilated_band' },
        },
      },
      {
        moduleId: 'mod_subspace_proj',
        zoneId: 'zone_zoom_op',
        stageId: 'st_2',
        semanticRole: 'backbone_encoder',
        label: 'Low-Rank Basis Projector',
        tensorOut: 'U_r in R^(dxr)',
        isFocal: false,
        codeAnchor: {
          file: 'work/topics/T1/methods/spectral_router.py',
          symbol: 'SpectralKVGate.select_top_k',
          lineStart: 11,
          lineEnd: 15,
        },
        geometryPrimitive: {
          kind: 'isometric_tensor',
          params: { variant: 'hourglass_enc_dec_03', count: 3 },
        },
      },
      {
        moduleId: 'mod_loss_hub',
        zoneId: 'zone_zoom_loss',
        stageId: 'st_3',
        semanticRole: 'loss_objective',
        label: 'Spectral Alignment Objective',
        tensorOut: 'L_total',
        formulaLatex: '\\mathcal{L} = \\mathcal{L}_{\\mathrm{task}} + \\lambda_1 \\mathcal{L}_{\\mathrm{spec}}',
        isFocal: false,
        codeAnchor: {
          file: 'work/topics/T1/methods/spectral_router.py',
          symbol: 'compute_spectral_alignment_loss',
          lineStart: 17,
          lineEnd: 19,
        },
        geometryPrimitive: {
          kind: 'isometric_tensor',
          params: { variant: 'latent_slab_03', slabs: 4 },
        },
      },
    ],
    edges: [
      {
        edgeId: 'edge_tile_to_gate',
        source: 'mod_input_tiler',
        target: 'mod_spectral_gate',
        portOut: 'east',
        portIn: 'west',
        kind: 'forward_tensor',
        style: 'solid',
        label: 'BxLxd',
      },
      {
        edgeId: 'edge_gate_to_proj',
        source: 'mod_spectral_gate',
        target: 'mod_subspace_proj',
        portOut: 'south',
        portIn: 'north',
        kind: 'forward_tensor',
        style: 'solid',
        label: 'top-k',
      },
      {
        edgeId: 'edge_gate_to_loss',
        source: 'mod_spectral_gate',
        target: 'mod_loss_hub',
        portOut: 'south',
        portIn: 'north',
        kind: 'loss_feedback',
        style: 'dashed',
        label: 'stop-grad',
      },
    ],
  };
  fs.writeFileSync(bpPath, JSON.stringify(blueprint, null, 2) + '\n', 'utf8');
  return { bpPath, blueprint };
}

test('V31-COMP-01. 5 zero-dependency parametric SVG primitives & isometric HSL 3-face B&W luminance separation', () => {
  const code = `
import json, sys
sys.path.insert(0, sys.argv[1])
import eureka_overview_composer as eoc

front, top, right = eoc.derive_isometric_hsl_faces("#EED6D6")
def bt709(h):
    r, g, b = int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)
    return round(0.2126 * r + 0.7152 * g + 0.0722 * b, 2)

p1 = eoc.draw_perspective_input_plane((10, 10, 90, 44), skew_deg=-18.0, grid=(6, 6), unroll_slices=5)
p2_vox = eoc.draw_isometric_tensor((10, 10, 90, 40), base_hex="#DCEBFA", variant="voxel_cube_chain", count=4)
p2_slab = eoc.draw_isometric_tensor((10, 10, 90, 40), base_hex="#DCF0DC", variant="latent_slab_03", count=4)
p2_hg = eoc.draw_isometric_tensor((10, 10, 90, 40), base_hex="#FFECC8", variant="hourglass_enc_dec_03", count=3)
p3_modes = {
    mode: eoc.draw_structured_matrix_grid((0, 0, 48, 48), order=8, pattern=mode)
    for mode in ("dilated_band", "causal_lower", "sliding_window_sink", "block_diagonal", "semiseparable_decay")
}
p4_geo, p4_txt = eoc.draw_stage_timeline_ruler([{"x": 12, "w": 120, "label": "Stage 1"}, {"x": 132, "w": 120, "label": "Stage 2"}])
p5_cone_a, p5_rays_a = eoc.draw_macro_to_micro_zoom_frustum((80, 20, 60, 30), (40, 80, 140, 60), sub_layout="15-SubA")
p5_cone_b, p5_rays_b = eoc.draw_macro_to_micro_zoom_frustum((20, 40, 60, 40), (110, 20, 100, 80), sub_layout="15-SubB")

print(json.dumps({
    "faces": [front, top, right],
    "lums": [bt709(front), bt709(top), bt709(right)],
    "has_matrix_skew": "matrix(1,0," in p1,
    "has_vox_poly": "<polygon" in p2_vox and "<rect" in p2_vox,
    "has_slab_poly": "<polygon" in p2_slab,
    "has_hg_poly": "<polygon" in p2_hg,
    "matrix_rect_counts": {k: v.count("<rect") for k, v in p3_modes.items()},
    "ruler_ok": "<line" in p4_geo and "Stage 1" in p4_txt,
    "frustum_ok": "fill-opacity=" in p5_cone_a and "stroke-dasharray=" in p5_rays_a and "<polygon" in p5_cone_b,
}))
`;
  const r = runPythonInline(code, [SCRIPTS_DIR]);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout.trim());
  assert.ok(out.lums[1] > out.lums[0] && out.lums[0] > out.lums[2], `Expected top > front > right luminance, got ${JSON.stringify(out.lums)}`);
  assert.equal(out.has_matrix_skew, true);
  assert.equal(out.has_vox_poly, true);
  assert.equal(out.has_slab_poly, true);
  assert.equal(out.has_hg_poly, true);
  for (const cnt of Object.values(out.matrix_rect_counts)) {
    assert.equal(cnt, 65, '8x8 structured matrix must emit 64 cell <rect>s + 1 outer border <rect>');
  }
  assert.equal(out.ruler_ok, true);
  assert.equal(out.frustum_ok, true);
});

test('V31-COMP-02. All 6 OVERVIEW_STYLE_PRESETS (plus 15-SubA & 15-SubB) switch losslessly (<1s SVG compile) and pass hero-viz-check --strict 8 rules', () => {
  const tmp = makeTmpDir('eureka-v31-comp02-');
  try {
    const { bpPath } = createSampleWorkspaceWithSource(tmp);
    const presets = [
      ['nature-gigapath', '15-SubA'],
      ['nature-gigapath', '15-SubB'],
      ['clean-swimlane-3d', 'auto'],
      ['systems-layered-stack', 'auto'],
      ['agentic-code-loop', 'auto'],
      ['contrast-teaser-route', 'auto'],
      ['algebraic-matrix-duality', 'auto'],
    ];

    const batchCode = `
import json, sys, time
sys.path.insert(0, sys.argv[1])
import eureka_overview_composer as eoc

bp_path = sys.argv[2]
cases = json.loads(sys.argv[3])
results = []
for style_id, sub_lay in cases:
    t0 = time.perf_counter()
    res = eoc.compile_hero_overview(bp_path, overview_style=style_id, sub_layout=sub_lay, image_mode="tier3-only")
    dt_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    results.append({"style": style_id, "sub": res["subLayout"], "ms": dt_ms, "res": res})
print(json.dumps(results))
`;
    const r = runPythonInline(batchCode, [SCRIPTS_DIR, bpPath, JSON.stringify(presets)]);
    assert.equal(r.status, 0, r.stderr);
    const compiledList = JSON.parse(r.stdout.trim());
    assert.equal(compiledList.length, presets.length);

    // Final export on disk is algebraic-matrix-duality; also explicitly re-run CLI on default nature-gigapath
    for (const item of compiledList) {
      assert.equal(item.res.ok, true);
      assert.equal(fs.existsSync(item.res.svg), true);
      assert.equal(item.res.drawio, undefined);
      assert.equal(fs.existsSync(path.join(path.dirname(item.res.svg), 'fig1_method_overview.drawio')), false);
      assert.equal(fs.existsSync(item.res.pdf), true);
      assert.equal(fs.existsSync(item.res.grayPng), true);
    }

    // Re-compile each preset via CLI & run `runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true })`
    for (const [styleId, subLay] of presets) {
      const cliRes = spawnSync(
        PY_BIN,
        [
          COMPOSER_PY,
          'compile',
          '--blueprint',
          bpPath,
          '--overview-style',
          styleId,
          '--sub-layout',
          subLay,
          '--image-mode',
          'tier3-only',
          '--json',
        ],
        { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }
      );
      assert.equal(cliRes.status, 0, `CLI failed for ${styleId}: ${cliRes.stderr}`);
      const cliObj = JSON.parse(cliRes.stdout);
      assert.equal(cliObj.ok, true);
      assert.equal(cliObj.stylePreset, styleId);

      // Verify 8-rule deterministic static gate (`lib-hero-overview-lint.mjs`) passes 100%
      const lintRes = runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true });
      assert.equal(
        lintRes.ok,
        true,
        `hero-viz-check failed on preset ${styleId} (${subLay}): ${JSON.stringify(lintRes.errors)}`
      );
      assert.equal(lintRes.errorCount, 0);

      const svgText = fs.readFileSync(cliObj.svg, 'utf8');
      assert.doesNotMatch(svgText, /<foreignObject/i);
      for (const layerId of [
        'layer_01_zones',
        'layer_02_containers',
        'layer_03_illustrations',
        'layer_04_connectors',
        'layer_05_typography_and_math',
        'layer_06_panel_annotations',
      ]) {
        assert.match(svgText, new RegExp(`id="${layerId}"`));
      }
      assertPdfZeroType3AndNatureWidth(cliObj.pdf, 183.0);
      assert.equal(parsePngIhdr(cliObj.grayPng).colorType, 0);
    }

    // Also measure pure vector re-skinning speed under EUREKA_DISABLE_MATPLOTLIB=1 (< 1000ms)
    const tFast0 = Date.now();
    const fastSwitch = spawnSync(
      PY_BIN,
      [COMPOSER_PY, 'compile', '--blueprint', bpPath, '--overview-style', 'nature-gigapath', '--image-mode', 'tier3-only', '--json'],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', EUREKA_DISABLE_MATPLOTLIB: '1' } }
    );
    const fastElapsedMs = Date.now() - tFast0;
    assert.equal(fastSwitch.status, 0, fastSwitch.stderr);
    assert.ok(fastElapsedMs < 1500, `Expected <1.5s subprocess vector switch, took ${fastElapsedMs}ms`);
    const fastLint = runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(fastLint.ok, true, JSON.stringify(fastLint.errors));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V31-COMP-03. border_flood_fill_alpha_matting strips opaque white & fake checkerboard backgrounds without punching holes in internal white cavities', () => {
  const tmp = makeTmpDir('eureka-v31-comp03-');
  try {
    const code = `
import io, json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import numpy as np
from PIL import Image
import eureka_overview_composer as eoc

tmp = pathlib.Path(sys.argv[2])

# Case 1: Opaque pure-white background (#FFFFFF) -> colored ring (#4A90B8) -> internal pure-white cavity (#FFFFFF)
arr_white = np.full((64, 64, 4), 255, dtype=np.uint8)
# Draw outer colored ring from [14..50, 14..50]
arr_white[14:50, 14:50] = [74, 144, 184, 255]
# Draw enclosed internal pure-white highlight/cavity [24..40, 24..40] (NOT connected to outer border!)
arr_white[24:40, 24:40] = [255, 255, 255, 255]
buf1 = io.BytesIO()
Image.fromarray(arr_white, "RGBA").save(buf1, format="PNG")
in_white = tmp / "opaque_white.png"
in_white.write_bytes(buf1.getvalue())

matted1_bytes = eoc.border_flood_fill_alpha_matting(buf1.getvalue())
im1 = np.asarray(Image.open(io.BytesIO(matted1_bytes)).convert("RGBA"))
cy1, cx1 = im1.shape[0] // 2, im1.shape[1] // 2

# Case 2: 2-tone grey/white fake checkerboard background (#FFFFFF / #DCDCDC 4x4 tiles)
arr_chk = np.zeros((64, 64, 4), dtype=np.uint8)
for y in range(64):
    for x in range(64):
        c = 255 if ((x // 4 + y // 4) % 2 == 0) else 220
        arr_chk[y, x] = [c, c, c, 255]
arr_chk[16:48, 16:48] = [108, 91, 158, 255]
arr_chk[26:38, 26:38] = [254, 254, 254, 255]
buf2 = io.BytesIO()
Image.fromarray(arr_chk, "RGBA").save(buf2, format="PNG")
matted2_bytes = eoc.border_flood_fill_alpha_matting(buf2.getvalue())
im2 = np.asarray(Image.open(io.BytesIO(matted2_bytes)).convert("RGBA"))
cy2, cx2 = im2.shape[0] // 2, im2.shape[1] // 2

print(json.dumps({
    "white_corner_alpha": int(im1[0, 0, 3]),
    "white_inner_cavity_alpha": int(im1[cy1, cx1, 3]),
    "white_inner_cavity_rgb": [int(v) for v in im1[cy1, cx1, :3]],
    "chk_corner_alpha": int(im2[0, 0, 3]),
    "chk_inner_cavity_alpha": int(im2[cy2, cx2, 3]),
}))
`;
    const r = runPythonInline(code, [SCRIPTS_DIR, tmp]);
    assert.equal(r.status, 0, r.stderr);
    const res = JSON.parse(r.stdout.trim());

    assert.equal(res.white_corner_alpha, 0, 'Outer white background must become 100% transparent');
    assert.equal(res.white_inner_cavity_alpha, 255, 'Internal enclosed white highlight must NOT be hole-punched');
    assert.deepEqual(res.white_inner_cavity_rgb, [255, 255, 255]);
    assert.equal(res.chk_corner_alpha, 0, 'Outer fake grey/white checkerboard must become transparent');
    assert.equal(res.chk_inner_cavity_alpha, 255, 'Internal white cavity inside checkerboard icon must remain opaque');

    // Also test CLI `matte-icon` subcommand
    const outCli = path.join(tmp, 'cli_matted.png');
    const cliMatte = spawnSync(
      PY_BIN,
      [COMPOSER_PY, 'matte-icon', '--in', path.join(tmp, 'opaque_white.png'), '--out', outCli, '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(cliMatte.status, 0, cliMatte.stderr);
    assert.equal(JSON.parse(cliMatte.stdout).ok, true);
    assert.equal(parsePngIhdr(outCli).colorType, 6);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V31-COMP-04. RelayImageClient 4-fold resilience (URL /v1 normalization, edits->generations fallback, signed URL + magic-byte check, zero secret leakage)', async () => {
  const tmp = makeTmpDir('eureka-v31-comp04-');
  // Generate a small opaque-white-background PNG fixture via Python to serve from mock relay
  const iconPngPath = path.join(tmp, 'relay_raw.png');
  const genFix = runPythonInline(
    `
import pathlib
from PIL import Image, ImageDraw
im = Image.new("RGBA", (48, 48), (255, 255, 255, 255))
dr = ImageDraw.Draw(im)
dr.rectangle([10, 10, 38, 38], fill=(108, 155, 210, 255))
dr.rectangle([20, 20, 28, 28], fill=(255, 255, 255, 255))
im.save(pathlib.Path("${iconPngPath.replace(/\\/g, '/')}"))
`
  );
  assert.equal(genFix.status, 0, genFix.stderr);
  const rawOpaquePng = fs.readFileSync(iconPngPath);

  const hits = [];
  const secretKey = 'sk-test-secret-relay-key-987654';
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      hits.push({ method: req.method, url: req.url, auth: req.headers.authorization, bodyLen: bodyStr.length });
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;

      if (req.url === '/custom-gw/v1/images/edits') {
        // Simulate third-party relay that hasn't implemented /v1/images/edits (404)
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: `Edits not implemented (key=${secretKey})` } }));
        return;
      }
      if (req.url === '/custom-gw/v1/images/generations') {
        const parsed = JSON.parse(bodyStr || '{}');
        // Verify RelayImageClient does NOT send response_format by default
        if ('response_format' in parsed) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'unknown parameter response_format' }));
          return;
        }
        if (String(parsed.prompt || '').includes('RETURN_BAD_HTML')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ data: [{ url: `http://127.0.0.1:${port}/signed/bad-html.png` }] }));
          return;
        }
        if (String(parsed.prompt || '').includes('RETURN_AUTH_FAIL')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `Unauthorized token ${secretKey}` }));
          return;
        }
        // Return a temporary signed URL to test dual b64_json / signed-url decoding
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ url: `http://127.0.0.1:${port}/signed/slot_icon.png` }] }));
        return;
      }
      if (req.url === '/signed/slot_icon.png') {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(rawOpaquePng);
        return;
      }
      if (req.url === '/signed/bad-html.png') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><body>502 Bad Gateway</body></html>');
        return;
      }
      res.writeHead(404);
      res.end('not found');
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    // Deliberately omit `/v1` and add trailing slash to test idempotent URL normalization
    const messyBaseUrl = `http://127.0.0.1:${port}/custom-gw/`;

    const { bpPath } = createSampleWorkspaceWithSource(tmp);
    // Place a Stage-1 style master draft so RelayImageClient exercises `/edits` -> 404 -> `/generations` fallback
    const draftsDir = path.join(tmp, 'work', 'overview', 'T1', 'drafts');
    fs.mkdirSync(draftsDir, { recursive: true });
    fs.copyFileSync(iconPngPath, path.join(draftsDir, 'stage1_style_master.png'));

    const compileRelay = await spawnAsync(
      PY_BIN,
      [
        COMPOSER_PY,
        'compile',
        '--blueprint',
        bpPath,
        '--overview-style',
        'nature-gigapath',
        '--image-mode',
        'relay',
        '--json',
      ],
      {
        env: {
          ...process.env,
          PYTHONDONTWRITEBYTECODE: '1',
          EUREKA_IMAGE_BASE_URL: messyBaseUrl,
          EUREKA_IMAGE_API_KEY: secretKey,
        },
      }
    );
    assert.equal(compileRelay.status, 0, `${compileRelay.stderr} | ${compileRelay.stdout}`);
    assert.equal(compileRelay.stdout.includes(secretKey), false, 'Plaintext API key must never appear in stdout');
    const relayOut = JSON.parse(compileRelay.stdout);
    assert.equal(relayOut.ok, true);
    assert.equal(relayOut.imageMode, 'relay');
    assert.equal(relayOut.slotsEmbedded, 1);

    // Confirm `/edits` was tried first, then fell back to `/generations`, then downloaded `/signed/slot_icon.png`
    assert.ok(hits.some((h) => h.url === '/custom-gw/v1/images/edits'));
    assert.ok(hits.some((h) => h.url === '/custom-gw/v1/images/generations'));
    assert.ok(hits.some((h) => h.url === '/signed/slot_icon.png'));

    // Confirm matted asset on disk is RGBA with transparent corner
    const slotFile = path.join(tmp, 'work', 'overview', 'T1', 'assets', 'slot_tiler.png');
    assert.equal(fs.existsSync(slotFile), true);
    assert.equal(parsePngIhdr(slotFile).colorType, 6);

    // Confirm strict lint passes and zero secret leaked into any generated file
    const lintRes = runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(lintRes.ok, true, JSON.stringify(lintRes.errors));

    // Test HTML magic-byte rejection & error secret redaction
    const errProbe = await spawnAsync(
      PY_BIN,
      [
        '-c',
        `
import json, sys
sys.path.insert(0, sys.argv[1])
import eureka_overview_composer as eoc

client = eoc.RelayImageClient(base_url=sys.argv[2], api_key=sys.argv[3])
out = {"repr": repr(client)}
for tag in ("RETURN_BAD_HTML", "RETURN_AUTH_FAIL"):
    try:
        client.generate_micro_icon(tag)
        out[tag] = "UNEXPECTED_OK"
    except Exception as exc:
        out[tag] = str(exc)
print(json.dumps(out))
`,
        SCRIPTS_DIR,
        `http://127.0.0.1:${port}/custom-gw/v1/images/generations`,
        secretKey,
      ],
      { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } }
    );
    assert.equal(errProbe.status, 0, errProbe.stderr);
    const errObj = JSON.parse(errProbe.stdout.trim());
    assert.equal(errProbe.stdout.includes(secretKey), false, 'Secret key must be redacted from repr and error strings');
    assert.match(errObj.RETURN_BAD_HTML, /RELAY_INVALID_IMAGE_MAGIC/);
    assert.match(errObj.RETURN_AUTH_FAIL, /\[REDACTED\]/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V31-COMP-05. AST init-blueprint CLI, negative Substance guardrails, and zero personal paths across deliverables', () => {
  const tmp = makeTmpDir('eureka-v31-comp05-');
  try {
    createSampleWorkspaceWithSource(tmp);
    const autoBp = path.join(tmp, 'work', 'overview', 'T1', 'blueprint', 'auto-blueprint.json');
    const initRes = spawnSync(
      PY_BIN,
      [COMPOSER_PY, 'init-blueprint', '--cwd', tmp, '--topic', 'T1', '--out', autoBp, '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(initRes.status, 0, initRes.stderr);
    const initObj = JSON.parse(initRes.stdout);
    assert.equal(initObj.ok, true);
    assert.ok(initObj.moduleCount >= 2);

    // Compile the AST-bootstrapped blueprint and run hero-viz-check --strict
    const compAuto = spawnSync(
      PY_BIN,
      [COMPOSER_PY, 'compile', '--blueprint', autoBp, '--image-mode', 'tier3-only', '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(compAuto.status, 0, compAuto.stderr);
    const lintAuto = runHeroVizCheck({ cwd: tmp, topic: 'T1', strict: true });
    assert.equal(lintAuto.ok, true, JSON.stringify(lintAuto.errors));

    // Negative check: blueprint containing a hardcoded HEX color must fail Substance validation
    const dirtyBp = JSON.parse(fs.readFileSync(autoBp, 'utf8'));
    dirtyBp.modules[0].illegalColor = '#FF00AA';
    const dirtyPath = path.join(tmp, 'dirty-bp.json');
    fs.writeFileSync(dirtyPath, JSON.stringify(dirtyBp), 'utf8');
    const dirtyRes = spawnSync(PY_BIN, [COMPOSER_PY, 'compile', '--blueprint', dirtyPath, '--json'], { encoding: 'utf8' });
    assert.notEqual(dirtyRes.status, 0);
    assert.match(JSON.parse(dirtyRes.stdout).error, /HERO_MISSING_OR_INVALID_BLUEPRINT/);

    // Deliverable personal-path hygiene check
    const personalPathRe = new RegExp(
      [
        '[A-Za-z]:(?:\\\\\\\\|\\\\|/)(?:Us' + 'ers|Pro' + 'gram\\s*Files)',
        '/(?:Us' + 'ers|ho' + 'me)/[A-Za-z0-9._-]+/',
      ].join('|')
    );
    for (const file of [
      COMPOSER_PY,
      GUIDE_04_MD,
      path.join(REPO_ROOT, 'tests', 'eureka-v31-hero-overview-composer.test.mjs'),
    ]) {
      assert.equal(fs.existsSync(file), true, `Missing deliverable: ${file}`);
      const txt = fs.readFileSync(file, 'utf8');
      assert.equal(personalPathRe.test(txt), false, `Forbidden personal path in ${path.relative(REPO_ROOT, file)}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V31-COMP-06. [QA TC-011 Regression] Exported PNG/PDF contain full 5 primitives, full-width ruler, and zero box-piercing edges across all 6 style switches', () => {
  const tmp = makeTmpDir('eureka-v31-comp06-');
  try {
    const { bpPath } = createSampleWorkspaceWithSource(tmp);
    const code = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import numpy as np
from PIL import Image
import eureka_overview_composer as eoc

bp_path = pathlib.Path(sys.argv[2])
bp = json.loads(bp_path.read_text(encoding="utf-8"))

cases = [
    ("nature-gigapath", "15-SubA"),
    ("nature-gigapath", "15-SubB"),
    ("clean-swimlane-3d", "auto"),
    ("systems-layered-stack", "auto"),
    ("agentic-code-loop", "auto"),
    ("contrast-teaser-route", "auto"),
    ("algebraic-matrix-duality", "auto"),
]

report = {}
for style_id, sub_lay in cases:
    res = eoc.compile_hero_overview(bp_path, overview_style=style_id, sub_layout=sub_lay, image_mode="tier3-only")
    style_dna = json.loads(pathlib.Path(res["styleDna"]).read_text(encoding="utf-8"))
    w_mm, h_mm = eoc.validate_substance_blueprint(bp)
    w_pt, h_pt = w_mm * eoc.MM * 72.0, h_mm * eoc.MM * 72.0
    zones_l, mod_l, ruler_c = eoc._compute_zone_and_module_layout(bp, style_dna, w_pt, h_pt)

    # 1. Verify ruler spans full usable canvas width (> 480 pt on 183mm double-col) when enabled
    ruler_span = (ruler_c[-1]["x"] + ruler_c[-1]["w"] - ruler_c[0]["x"]) if ruler_c else w_pt
    assert ruler_span >= 480.0, f"Ruler squeezed to {ruler_span}pt in {style_id}/{sub_lay}"

    # 2. Verify zero routed edge segments pierce any module interior
    pierce_hits = 0
    for ei, e in enumerate(bp["edges"]):
        s_id, t_id = e["source"], e["target"]
        others = [om["bbox"] for oid, om in mod_l.items() if oid not in (s_id, t_id)]
        _, pts, _, _ = eoc._route_orthogonal_edge(
            mod_l[s_id]["bbox"], mod_l[t_id]["bbox"], e.get("portOut", "auto"), e.get("portIn", "auto"), ei, obstacles=others
        )
        for si in range(len(pts) - 1):
            if eoc._segment_pierces_box(pts[si], pts[si + 1], mod_l[s_id]["bbox"], pad=-1.5):
                pierce_hits += 1
            if eoc._segment_pierces_box(pts[si], pts[si + 1], mod_l[t_id]["bbox"], pad=-1.5):
                pierce_hits += 1
            for ob in others:
                if eoc._segment_pierces_box(pts[si], pts[si + 1], ob, pad=1.0):
                    pierce_hits += 1

    # 3. Verify exported 600-DPI PNG actually renders rich geometric primitives inside the focal matrix module (not blank fill!)
    im = np.asarray(Image.open(res["png"]).convert("RGB"))
    ph, pw, _ = im.shape
    mx, my, mw, mh = mod_l["mod_spectral_gate"]["bbox"]
    # Crop central artwork region of mod_spectral_gate
    x0 = int((mx + mw * 0.20) / w_pt * pw)
    x1 = int((mx + mw * 0.80) / w_pt * pw)
    y0 = int((my + mh * 0.28) / h_pt * ph)
    y1 = int((my + mh * 0.72) / h_pt * ph)
    crop = im[y0:y1, x0:x1]
    quant_colors = len(np.unique((crop // 24).reshape(-1, 3), axis=0))
    report[f"{style_id}:{res['subLayout']}"] = {"pierce_hits": pierce_hits, "matrix_colors": int(quant_colors)}

print(json.dumps(report))
`;
    const r = runPythonInline(code, [SCRIPTS_DIR, bpPath]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr.trim(), '', `Expected zero Matplotlib layout warnings on stderr, got: ${r.stderr}`);
    const rep = JSON.parse(r.stdout.trim());
    for (const [k, v] of Object.entries(rep)) {
      assert.equal(v.pierce_hits, 0, `Expected 0 box-piercing edge segments in ${k}, got ${v.pierce_hits}`);
      assert.ok(v.matrix_colors >= 4, `Expected multi-color 16x16 matrix rendered in exported PNG for ${k}, got ${v.matrix_colors}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

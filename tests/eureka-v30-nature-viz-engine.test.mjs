import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';

process.env.PYTHONDONTWRITEBYTECODE = '1';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SKILL_DIR = path.join(REPO_ROOT, 'plugin', 'skills', 'eureka-research-swarm');
const SCRIPTS_DIR = path.join(SKILL_DIR, 'scripts');
const STYLE_FILE = path.join(SCRIPTS_DIR, 'styles', 'eureka-nature.mplstyle');
const EUREKA_VIZ_PY = path.join(SCRIPTS_DIR, 'eureka_viz.py');
const PLOT_EVOLUTION_PY = path.join(SCRIPTS_DIR, 'plot_evolution.py');
const REFS_VIZ_DIR = path.join(SKILL_DIR, 'references', 'visual-design');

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

function runPythonInline(code, extraArgs = [], envExtra = {}) {
  return spawnSync(PY_BIN, ['-c', code, ...extraArgs], {
    encoding: 'utf8',
    timeout: 90000,
    env: { ...process.env, ...envExtra },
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

function assertPdfZeroType3AndDimensions(pdfPath, expectedWidthMm) {
  const buf = fs.readFileSync(pdfPath);
  assert.ok(buf.length > 500, `PDF ${pdfPath} unexpectedly small (${buf.length} bytes)`);
  const latin = buf.toString('latin1');
  assert.equal(latin.startsWith('%PDF-'), true, 'Missing %PDF- header');
  assert.equal(/\/Subtype\s*\/Type3\b/.test(latin), false, `Forbidden Type 3 font detected in ${pdfPath}`);
  assert.equal(/\/Type3\b/.test(latin), false, `Forbidden /Type3 token detected in ${pdfPath}`);

  const mediaMatch = /\/MediaBox\s*\[\s*([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)\s*\]/.exec(latin);
  assert.ok(mediaMatch, `Missing /MediaBox in ${pdfPath}`);
  const widthPt = Number(mediaMatch[3]) - Number(mediaMatch[1]);
  const heightPt = Number(mediaMatch[4]) - Number(mediaMatch[2]);
  const widthMm = (widthPt / 72.0) * 25.4;
  const heightMm = (heightPt / 72.0) * 25.4;
  assert.ok(
    Math.abs(widthMm - expectedWidthMm) <= 1.5,
    `PDF width ${widthMm.toFixed(2)} mm deviates from Nature preset ${expectedWidthMm} mm`
  );
  assert.ok(heightMm <= 170.5, `PDF height ${heightMm.toFixed(2)} mm exceeds 170 mm Nature ceiling`);
}

test('V30-VIZ-01. eureka-nature.mplstyle & canvas/axes primitives enforce Nature 12 hard rules', () => {
  assert.equal(fs.existsSync(STYLE_FILE), true, 'eureka-nature.mplstyle must exist');
  const code = `
import json, sys
sys.path.insert(0, sys.argv[1])
import matplotlib as mpl
import eureka_viz as ev

rc = ev.apply_nature_style("nature")
fig_s, ax_s = ev.create_figure(width="single")
fig_m, ax_m = ev.create_figure(width="1.5col")
fig_d, axes_d = ev.create_figure(width="double", nrows=1, ncols=2, sharey=True)

lbl_a = ev.add_panel_label(axes_d[0], "(A)")
lbl_b = ev.add_panel_label(axes_d[1], "B.")
ev.style_axes(axes_d[0], xlabel="Evolution round (round)", ylabel="Validation accuracy (%)", facet_tag="WikiText-103")

errors_caught = {}
for key, fn in [
    ("bad_width", lambda: ev.create_figure(width="poster_giant")),
    ("bad_height", lambda: ev.create_figure(width="double", height_mm=185.0)),
    ("bad_style", lambda: ev.apply_nature_style("comic_sans_slop")),
    ("bad_facet_title", lambda: ev.style_axes(ax_s, facet_tag="Figure 1: Full sentence title inside plot")),
]:
    try:
        fn()
        errors_caught[key] = False
    except ValueError:
        errors_caught[key] = True

out = {
    "usetex": bool(mpl.rcParams["text.usetex"]),
    "pdf_fonttype": int(mpl.rcParams["pdf.fonttype"]),
    "ps_fonttype": int(mpl.rcParams["ps.fonttype"]),
    "svg_fonttype": str(mpl.rcParams["svg.fonttype"]),
    "spine_top": bool(mpl.rcParams["axes.spines.top"]),
    "spine_right": bool(mpl.rcParams["axes.spines.right"]),
    "grid": bool(mpl.rcParams["axes.grid"]),
    "xtick_dir": str(mpl.rcParams["xtick.direction"]),
    "ytick_dir": str(mpl.rcParams["ytick.direction"]),
    "legend_frameon": bool(mpl.rcParams["legend.frameon"]),
    "savefig_dpi": int(mpl.rcParams["savefig.dpi"]),
    "single_w_mm": round(fig_s.get_size_inches()[0] * 25.4, 2),
    "col15_w_mm": round(fig_m.get_size_inches()[0] * 25.4, 2),
    "double_w_mm": round(fig_d.get_size_inches()[0] * 25.4, 2),
    "lbl_a_text": lbl_a.get_text(),
    "lbl_a_size": float(lbl_a.get_fontsize()),
    "lbl_a_weight": str(lbl_a.get_fontweight()),
    "lbl_a_style": str(lbl_a.get_fontstyle()),
    "lbl_b_text": lbl_b.get_text(),
    "use_offset_y": bool(axes_d[0].yaxis.get_major_formatter().get_useOffset()),
    "triple_cycle_len": len(ev.OKABE_ITO_TRIPLE_CYCLE),
    "errors_caught": errors_caught,
}
import matplotlib.pyplot as plt
plt.close("all")
print(json.dumps(out))
`;
  const r = runPythonInline(code, [SCRIPTS_DIR]);
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout.trim());

  assert.equal(res.usetex, false);
  assert.equal(res.pdf_fonttype, 42);
  assert.equal(res.ps_fonttype, 42);
  assert.equal(res.svg_fonttype, 'none');
  assert.equal(res.spine_top, false);
  assert.equal(res.spine_right, false);
  assert.equal(res.grid, false);
  assert.equal(res.xtick_dir, 'out');
  assert.equal(res.ytick_dir, 'out');
  assert.equal(res.legend_frameon, false);
  assert.equal(res.savefig_dpi, 600);
  assert.equal(res.single_w_mm, 89.0);
  assert.equal(res.col15_w_mm, 120.0);
  assert.equal(res.double_w_mm, 183.0);
  assert.equal(res.lbl_a_text, 'a');
  assert.equal(res.lbl_b_text, 'b');
  assert.equal(res.lbl_a_size, 8.0);
  assert.equal(res.lbl_a_weight, 'bold');
  assert.equal(res.lbl_a_style, 'normal');
  assert.equal(res.use_offset_y, false);
  assert.equal(res.triple_cycle_len, 8);
  assert.deepEqual(res.errors_caught, {
    bad_width: true,
    bad_height: true,
    bad_style: true,
    bad_facet_title: true,
  });
});

test('V30-VIZ-02. All 7 pure Axes plotting recipes export zero-Type-3 PDFs, editable <text> SVGs, 600-dpi PNGs, and BT.709 *_gray.png', () => {
  const tmp = makeTmpDir('eureka-v30-viz02-');
  try {
    const expDir = path.join(tmp, 'work', 'figures', 'T1', 'export');
    const prevDir = path.join(tmp, 'work', 'figures', 'T1', 'preview');
    fs.mkdirSync(expDir, { recursive: true });
    fs.mkdirSync(prevDir, { recursive: true });

    const code = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import eureka_viz as ev

exp_dir = pathlib.Path(sys.argv[2])
prev_dir = pathlib.Path(sys.argv[3])
summary = {}

# 1. Evolution + 2. Ablation composed on shared-Y 1x2 double-column figure
fig1, (ax1, ax2) = ev.create_figure(width="double", height_mm=67.0, nrows=1, ncols=2, sharey=True)
ret1 = ev.plot_evolution(ax1, {
    "series": [
        {"name": "Ours", "x": [0, 1, 2, 3], "y": [76.0, 80.5, 83.2, 85.1], "std": [0.4, 0.5, 0.3, 0.3]},
        {"name": "FlashKV (E1)", "x": [0, 1, 2, 3], "y": [76.0, 78.2, 79.8, 80.6], "std": [0.5, 0.4, 0.4, 0.5]},
    ],
    "bestOpenSota": 81.0,
    "m0Baseline": 76.0,
    "protocolBreaks": [1.5],
    "xlabel": "Evolution round (round)",
    "ylabel": "Validation accuracy (%)",
})
ret2 = ev.plot_ablation(ax2, {
    "variants": [
        {"name": "Full", "runs": [84.8, 85.2, 85.0, 85.3, 85.2], "is_baseline": True},
        {"name": "- Gate", "runs": [80.2, 80.9, 80.5, 80.7, 80.4], "is_highlight": True},
        {"name": "- Prior", "runs": [83.9, 84.2, 84.0, 84.1, 83.8], "is_highlight": False},
    ],
    "xlabel": "Ablation variant",
    "ylabel": "",
})
assert ret1 is ax1 and ret2 is ax2
assert ax1.get_title() == "" and ax2.get_title() == ""
assert fig1._suptitle is None
ablation_scatter_counts = [len(c.get_offsets()) for c in ax2.collections if type(c).__name__ == "PathCollection"]
ev.add_panel_label(ax1, "a")
ev.add_panel_label(ax2, "b")
summary["fig1_evo_ablation"] = ev.export_publication_figure(fig1, exp_dir / "fig1_evo_ablation", preview_dir=prev_dir)
summary["ablation_scatter_counts"] = ablation_scatter_counts

# 3. Pareto + 4. Slices
fig2, (ax3, ax4) = ev.create_figure(width="double", height_mm=67.0, nrows=1, ncols=2)
ret3 = ev.plot_pareto(ax3, {
    "points": [
        {"name": "Ours", "x": 11.2, "y": 85.1, "x_std": 0.4, "y_std": 0.3, "is_ours": True},
        {"name": "SOTA-A", "x": 16.8, "y": 82.4, "x_std": 0.6, "y_std": 0.4},
        {"name": "Dominated-B", "x": 22.5, "y": 79.0, "x_std": 0.5, "y_std": 0.5},
    ],
    "minimize_x": True,
    "maximize_y": True,
})
ret4 = ev.plot_slices(ax4, {
    "slices": ["Overall", "Worst slice"],
    "series": [
        {"name": "Ours", "runs": [[84.9, 85.3, 85.1, 85.0], [78.2, 78.9, 78.5, 78.4]]},
        {"name": "SOTA-A", "runs": [[82.1, 82.6, 82.4, 82.3], [71.0, 71.8, 71.3, 71.5]]},
    ],
})
assert ret3 is ax3 and ret4 is ax4
slices_ylim_bottom = float(ax4.get_ylim()[0])
slices_scatter_counts = [len(c.get_offsets()) for c in ax4.collections if type(c).__name__ == "PathCollection"]
ev.add_panel_label(ax3, "a")
ev.add_panel_label(ax4, "b")
summary["fig2_pareto_slices"] = ev.export_publication_figure(fig2, exp_dir / "fig2_pareto_slices", preview_dir=prev_dir)
summary["slices_ylim_bottom"] = slices_ylim_bottom
summary["slices_scatter_counts"] = slices_scatter_counts

# 5. Heatmap (confusion + diverging TwoSlopeNorm(0))
fig3, ax5 = ev.create_figure(width="single", height_mm=78.0)
ret5 = ev.plot_heatmap(ax5, {
    "mode": "confusion",
    "matrix": [[45, 5, 0], [4, 36, 10], [1, 3, 46]],
    "class_names": ["Normal", "Tail", "OOD"],
})
assert ret5 is ax5
summary["fig3_confusion"] = ev.export_publication_figure(fig3, exp_dir / "fig3_confusion", preview_dir=prev_dir)

fig3b, ax5b = ev.create_figure(width="single", height_mm=78.0)
ev.plot_heatmap(ax5b, {
    "mode": "diverging",
    "matrix": [[-1.4, 0.0, 2.3], [0.5, -0.8, 1.1]],
    "xlabels": ["H1", "H2", "H3"],
    "ylabels": ["L1", "L2"],
    "cbar_label": "Attention delta (logit)",
})
summary["fig3b_diverging"] = ev.export_publication_figure(fig3b, exp_dir / "fig3b_diverging", preview_dir=prev_dir)

# 6. ECDF + Dolan-More Performance Profile
fig4, ax6 = ev.create_figure(width="single", height_mm=60.0)
ret6 = ev.plot_ecdf(ax6, {
    "series": [
        {"name": "Ours", "values": [8.1, 9.2, 10.0, 10.8, 11.5, 12.1, 14.0, 15.2]},
        {"name": "Baseline", "values": [11.0, 13.4, 15.1, 18.9, 22.0, 28.4, 35.0, 41.2]},
    ],
    "percentiles": [95],
})
assert ret6 is ax6
summary["fig4_ecdf"] = ev.export_publication_figure(fig4, exp_dir / "fig4_ecdf", preview_dir=prev_dir)

# 7. 3D Landscape (rasterized=True surface + vector axes/text + 2D contour)
import matplotlib.pyplot as plt
ev.apply_nature_style("nature")
fig5 = plt.figure(figsize=(183.0 * ev.MM, 72.0 * ev.MM), layout="constrained")
gs = fig5.add_gridspec(1, 2, width_ratios=[1.12, 1.0])
ax3d = fig5.add_subplot(gs[0, 0], projection="3d")
ax2d = fig5.add_subplot(gs[0, 1])
ret7 = ev.plot_landscape3d(ax3d, {"benchmark": "rastrigin"}, ax_contour=ax2d, rcount=50, ccount=50)
assert ret7 is ax3d
surf_rasterized = any(getattr(c, "get_rasterized", lambda: False)() for c in ax3d.collections)
ev.add_panel_label(ax3d, "a", dx_pt=-6.0, dy_pt=4.0)
ev.add_panel_label(ax2d, "b", dx_pt=-10.0, dy_pt=4.0)
summary["fig5_landscape3d"] = ev.export_publication_figure(fig5, exp_dir / "fig5_landscape3d", preview_dir=prev_dir)
summary["surf_rasterized"] = surf_rasterized

print(json.dumps(summary))
`;
    const r = runPythonInline(code, [SCRIPTS_DIR, expDir, prevDir]);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout.trim());

    // Small-sample 3<=n<=15 scatter overlays must be present on every bar!
    assert.deepEqual(out.ablation_scatter_counts, [5, 5, 5]);
    assert.equal(out.slices_ylim_bottom, 0.0);
    assert.deepEqual(out.slices_scatter_counts, [4, 4, 4, 4]);
    assert.equal(out.surf_rasterized, true);

    const expectedWidths = [
      ['fig1_evo_ablation', 183.0],
      ['fig2_pareto_slices', 183.0],
      ['fig3_confusion', 89.0],
      ['fig3b_diverging', 89.0],
      ['fig4_ecdf', 89.0],
      ['fig5_landscape3d', 183.0],
    ];

    for (const [key, widthMm] of expectedWidths) {
      const bundle = out[key];
      assertPdfZeroType3AndDimensions(bundle.pdf, widthMm);

      const svgText = fs.readFileSync(bundle.svg, 'utf8');
      assert.match(svgText, /<text\b/, `Expected live editable <text> in ${bundle.svg}`);
      assert.doesNotMatch(svgText, /Figure\s+\d+\s*:/i);

      const colorInfo = parsePngIhdr(bundle.png);
      assert.ok(colorInfo.width >= 2000, `Expected 600-dpi PNG width >= 2000px, got ${colorInfo.width}`);

      const grayInfo = parsePngIhdr(bundle.gray_png);
      assert.equal(grayInfo.colorType, 0, 'Expected true 8-bit grayscale PNG (color_type=0)');
      assert.equal(grayInfo.width, colorInfo.width);
      assert.equal(grayInfo.height, colorInfo.height);
    }

    // Also test CLI `probe --json` and `render --recipe ecdf --json`
    const probeCli = spawnSync(PY_BIN, [EUREKA_VIZ_PY, 'probe', '--json'], { encoding: 'utf8' });
    assert.equal(probeCli.status, 0, probeCli.stderr);
    const probeInfo = JSON.parse(probeCli.stdout);
    assert.equal(probeInfo.ok, true);
    assert.equal(probeInfo.matplotlibAvailable, true);
    assert.equal(probeInfo.supportedRecipes.length, 10);
    assert.equal(probeInfo.publicationPalettes.length, 8);

    const cliDataPath = path.join(tmp, 'ecdf_input.json');
    fs.writeFileSync(
      cliDataPath,
      JSON.stringify({
        profile: 'performance_profile',
        series: [
          { name: 'Ours', costs: [10, 12, 15, 20] },
          { name: 'Baseline', costs: [14, 18, 30, 25] },
        ],
      }),
      'utf8'
    );
    const renderCli = spawnSync(
      PY_BIN,
      [
        EUREKA_VIZ_PY,
        'render',
        '--recipe',
        'ecdf',
        '--input',
        cliDataPath,
        '--out-stem',
        path.join(expDir, 'fig6_perf_profile'),
        '--preview-dir',
        prevDir,
        '--width',
        'single',
        '--json',
      ],
      { encoding: 'utf8' }
    );
    assert.equal(renderCli.status, 0, renderCli.stderr);
    const renderOut = JSON.parse(renderCli.stdout);
    assert.equal(renderOut.ok, true);
    assertPdfZeroType3AndDimensions(renderOut.files.pdf, 89.0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V30-VIZ-03. 4-Path (Nil / Empty / Error) guardrails & pure-stdlib ITU-R BT.709 grayscale PNG fallback', () => {
  const tmp = makeTmpDir('eureka-v30-viz03-');
  try {
    const code = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import eureka_viz as ev
import matplotlib.pyplot as plt

# Empty / Nil path: 0 points or std=None must never crash or draw fake bands
fig, axes = ev.create_figure(width="double", nrows=1, ncols=3)
ev.plot_evolution(axes[0], {"groups": [], "points": [], "m0Baseline": None, "bestOpenSota": None})
ev.plot_ablation(axes[1], {"variants": [{"name": "Det", "mean": 80.0, "std": 0.0, "runs": [], "is_baseline": True}]})
ev.plot_pareto(axes[2], {"points": []})

blocked = {}
for tag, fn in [
    ("in_fig_title", lambda: ev.plot_evolution(axes[0], {}, title="Forbidden Title")),
    ("suptitle_kw", lambda: ev.plot_pareto(axes[2], {}, suptitle="Forbidden Suptitle")),
    ("truncated_bar_bottom", lambda: ev.plot_ablation(axes[1], {"variants": [{"name": "A", "mean": 80}]}, bottom=50)),
    ("truncated_bar_ylim", lambda: ev.plot_ablation(axes[1], {"variants": [{"name": "A", "mean": 80}], "ylim": [70, 90]})),
    ("jet_colormap", lambda: ev.plot_heatmap(axes[0], {"matrix": [[1, 2], [3, 4]]}, cmap="j" + "et")),
    ("rainbow_3d", lambda: ev.plot_landscape3d(fig.add_subplot(projection="3d"), {"benchmark": "sphere"}, cmap="rain" + "bow")),
    ("nonzero_diverging", lambda: ev.plot_heatmap(axes[0], {"mode": "diverging", "matrix": [[-1, 1], [0.5, -0.5]]}, vcenter=2.0)),
]:
    try:
        fn()
        blocked[tag] = False
    except ValueError:
        blocked[tag] = True

plt.close("all")

# Write synthetic RGB PNG (pure Red, Green, Blue pixels) and test pure-stdlib BT.709 converter
rgb_png = pathlib.Path(sys.argv[2]) / "rgb_probe.png"
row = bytes([255, 0, 0,  0, 255, 0,  0, 0, 255])
rgb_png.write_bytes(ev._encode_png_stdlib(3, 1, [row], color_type=2))
print(json.dumps({"blocked": blocked, "rgb_png": str(rgb_png)}))
`;
    const r1 = runPythonInline(code, [SCRIPTS_DIR, tmp]);
    assert.equal(r1.status, 0, r1.stderr);
    const parsed1 = JSON.parse(r1.stdout.trim());
    assert.deepEqual(parsed1.blocked, {
      in_fig_title: true,
      suptitle_kw: true,
      truncated_bar_bottom: true,
      truncated_bar_ylim: true,
      jet_colormap: true,
      rainbow_3d: true,
      nonzero_diverging: true,
    });

    // Run write_grayscale_preview under EUREKA_DISABLE_MATPLOTLIB=1 to exercise pure-stdlib zlib decoder/encoder!
    const stdlibGrayCode = `
import json, pathlib, sys, zlib, struct
sys.path.insert(0, sys.argv[1])
import eureka_viz as ev
gray_p = ev.write_grayscale_preview(sys.argv[2])
raw = pathlib.Path(gray_p).read_bytes()
# Extract IDAT chunk payload to inspect exact BT.709 grayscale pixel values
pos = 8
idat = b""
while pos + 8 <= len(raw):
    ln = struct.unpack(">I", raw[pos:pos+4])[0]
    tag = raw[pos+4:pos+8]
    if tag == b"IDAT":
        idat += raw[pos+8:pos+8+ln]
    pos += 12 + ln
scan = zlib.decompress(idat)
print(json.dumps({"filter": scan[0], "pixels": list(scan[1:4])}))
`;
    const r2 = runPythonInline(stdlibGrayCode, [SCRIPTS_DIR, parsed1.rgb_png], {
      EUREKA_DISABLE_MATPLOTLIB: '1',
    });
    assert.equal(r2.status, 0, r2.stderr);
    const grayCheck = JSON.parse(r2.stdout.trim());
    // ITU-R BT.709: R=0.2126*255=54, G=0.7152*255=182, B=0.0722*255=18
    assert.deepEqual(grayCheck.pixels, [54, 182, 18]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V30-VIZ-04. Draw.io pre-flight blocks reserved JS prototype IDs/chartjunk/titles/personal paths and renders Tier 3 headless Clean Academic SVG', () => {
  const tmp = makeTmpDir('eureka-v30-viz04-');
  try {
    const wrapXml = (innerCells, modelAttrs = 'shadow="0"', mxfileAttrs = 'compressed="false"') =>
      `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile ${mxfileAttrs}><diagram id="d1" name="p1"><mxGraphModel ${modelAttrs}><root><mxCell id="0"/><mxCell id="1" parent="0"/>${innerCells}</root></mxGraphModel></diagram></mxfile>`;

    const dynamicPersonalPath = ['/', 'ho', 'me/', 'alice_lab', '/weights.pt'].join('');
    const badCases = [
      ['reserved_concat', wrapXml('<mxCell id="concat" value="+" style="ellipse;" vertex="1" parent="1"><mxGeometry x="10" y="10" width="20" height="20" as="geometry"/></mxCell>'), /DRAWIO_RESERVED_CELL_ID/],
      ['reserved_length', wrapXml('<mxCell id="length" value="L" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="10" y="10" width="40" height="20" as="geometry"/></mxCell>'), /DRAWIO_RESERVED_CELL_ID/],
      ['reserved_ctor', wrapXml('<mxCell id="constructor" value="C" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="10" y="10" width="40" height="20" as="geometry"/></mxCell>'), /DRAWIO_RESERVED_CELL_ID/],
      ['compressed_true', wrapXml('<mxCell id="n1" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="20" as="geometry"/></mxCell>', 'shadow="0"', 'compressed="true"'), /DRAWIO_CHARTJUNK_OR_COMPRESSED/],
      ['shadow_junk', wrapXml('<mxCell id="n1" value="A" style="rounded=1;shadow=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="20" as="geometry"/></mxCell>'), /DRAWIO_CHARTJUNK_OR_COMPRESSED/],
      ['sketch_junk', wrapXml('<mxCell id="n1" value="A" style="rounded=1;sketch=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="20" as="geometry"/></mxCell>'), /DRAWIO_CHARTJUNK_OR_COMPRESSED/],
      ['black_on_pale', wrapXml('<mxCell id="n1" value="A" style="rounded=1;fillColor=#DAE8FC;strokeColor=#000000;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="20" as="geometry"/></mxCell>'), /DRAWIO_CHARTJUNK_OR_COMPRESSED/],
      ['xml_comment', wrapXml('<!-- illegal comment --><mxCell id="n1" value="A" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="40" height="20" as="geometry"/></mxCell>'), /DRAWIO_CHARTJUNK_OR_COMPRESSED/],
      ['in_fig_title', wrapXml('<mxCell id="t1" value="Figure 1: System Overview" style="text;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="200" height="24" as="geometry"/></mxCell>'), /IN_FIGURE_TITLE_FORBIDDEN/],
      ['paren_panel_lbl', wrapXml('<mxCell id="p1" value="(a)" style="text;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="20" height="20" as="geometry"/></mxCell>'), /PANEL_LABEL_VIOLATION/],
      ['empty_canvas', wrapXml(''), /EMPTY_DIAGRAM_MODEL/],
      ['personal_path', wrapXml(`<mxCell id="n1" value="${dynamicPersonalPath}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="24" as="geometry"/></mxCell>`), /FORBIDDEN_COLORMAP_OR_PERSONAL_PATH/],
    ];

    for (const [name, xmlContent, expectedRe] of badCases) {
      const fpath = path.join(tmp, `${name}.drawio`);
      fs.writeFileSync(fpath, xmlContent, 'utf8');
      const r = spawnSync(
        PY_BIN,
        [EUREKA_VIZ_PY, 'export-diagram', '--drawio', fpath, '--out-stem', path.join(tmp, 'out_' + name), '--json'],
        { encoding: 'utf8', env: { ...process.env, EUREKA_DISABLE_DRAWIO_CLI: '1' } }
      );
      assert.notEqual(r.status, 0, `Expected ${name} to fail pre-flight check`);
      const errObj = JSON.parse(r.stdout);
      assert.equal(errObj.ok, false);
      assert.match(errObj.error, expectedRe, `Case ${name} error mismatch: ${errObj.error}`);
    }

    // Valid Transformer-style architecture diagram -> Tier 3 pure-stdlib headless export
    const validDrawio = path.join(tmp, 'src_arch.drawio');
    fs.writeFileSync(
      validDrawio,
      wrapXml(`
        <mxCell id="blk_enc" value="" style="rounded=1;arcSize=8;fillColor=#F2F2F2;strokeColor=#999999;dashed=1;" vertex="1" parent="1">
          <mxGeometry x="160" y="20" width="280" height="120" as="geometry"/>
        </mxCell>
        <mxCell id="lbl_nx" value="&lt;i&gt;N&lt;/i&gt;&amp;times;" style="text;html=1;align=right;fontColor=#333333;" vertex="1" parent="1">
          <mxGeometry x="125" y="70" width="28" height="20" as="geometry"/>
        </mxCell>
        <mxCell id="mod_in" value="Tokens &lt;i&gt;x&lt;/i&gt;&lt;sub&gt;t&lt;/sub&gt;" style="rounded=1;arcSize=12;html=1;fillColor=#F8CECC;strokeColor=#B85450;fontColor=#333333;" vertex="1" parent="1">
          <mxGeometry x="20" y="56" width="100" height="44" as="geometry"/>
        </mxCell>
        <mxCell id="mod_attn" value="Spectral Router" style="rounded=1;arcSize=12;html=1;fillColor=#FFE6CC;strokeColor=#D79B00;fontColor=#333333;" vertex="1" parent="1">
          <mxGeometry x="184" y="56" width="116" height="44" as="geometry"/>
        </mxCell>
        <mxCell id="op_merge" value="&amp;oplus;" style="ellipse;aspect=fixed;html=1;fillColor=#FFFFFF;strokeColor=#555555;fontColor=#333333;" vertex="1" parent="1">
          <mxGeometry x="336" y="69" width="18" height="18" as="geometry"/>
        </mxCell>
        <mxCell id="mod_out" value="Logits" style="shape=parallelogram;perimeter=parallelogramPerimeter;html=1;fillColor=#D5E8D4;strokeColor=#82B366;fontColor=#333333;" vertex="1" parent="1">
          <mxGeometry x="476" y="56" width="100" height="44" as="geometry"/>
        </mxCell>
        <mxCell id="edge_1" value="" edge="1" parent="1" source="mod_in" target="mod_attn"
          style="edgeStyle=orthogonalEdgeStyle;exitX=1;exitY=0.5;entryX=0;entryY=0.5;endArrow=classic;strokeColor=#555555;strokeWidth=1.2;">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="edge_2" value="B&amp;times;L&amp;times;d" edge="1" parent="1" source="mod_attn" target="op_merge"
          style="edgeStyle=orthogonalEdgeStyle;exitX=1;exitY=0.5;entryX=0;entryY=0.5;endArrow=classic;strokeColor=#555555;strokeWidth=1.2;">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
        <mxCell id="edge_3" value="" edge="1" parent="1" source="op_merge" target="mod_out"
          style="edgeStyle=orthogonalEdgeStyle;exitX=1;exitY=0.5;entryX=0;entryY=0.5;endArrow=classic;strokeColor=#555555;strokeWidth=1.2;">
          <mxGeometry relative="1" as="geometry"/>
        </mxCell>
      `),
      'utf8'
    );

    const outStem = path.join(tmp, 'work', 'figures', 'T1', 'export', 'fig1_architecture');
    const prevDir = path.join(tmp, 'work', 'figures', 'T1', 'preview');
    const tier3Res = spawnSync(
      PY_BIN,
      [EUREKA_VIZ_PY, 'export-diagram', '--drawio', validDrawio, '--out-stem', outStem, '--preview-dir', prevDir, '--width-mm', '183', '--json'],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          EUREKA_DISABLE_DRAWIO_CLI: '1',
          EUREKA_FORCE_DRAWIO_TIER3: '1',
          EUREKA_DISABLE_MATPLOTLIB: '1',
        },
      }
    );
    assert.equal(tier3Res.status, 0, tier3Res.stderr);
    const tier3Json = JSON.parse(tier3Res.stdout);
    assert.equal(tier3Json.ok, true);
    assert.equal(tier3Json.render_tier, 'tier3_clean_svg_stdlib');
    assert.equal(fs.existsSync(tier3Json.drawio), true);
    assert.equal(fs.existsSync(tier3Json.svg), true);
    assert.equal(fs.existsSync(tier3Json.png), true);
    assert.equal(fs.existsSync(tier3Json.gray_png), true);

    const cleanSvg = fs.readFileSync(tier3Json.svg, 'utf8');
    assert.match(cleanSvg, /width="518\.74pt"/);
    assert.match(cleanSvg, /<text\b/);
    assert.match(cleanSvg, /Spectral Router/);
    assert.match(cleanSvg, /baseline-shift="sub"/);
    assert.match(cleanSvg, /#FFE6CC/);
    assert.match(cleanSvg, /#D79B00/);
    assert.match(cleanSvg, /marker-end="url\(#eureka-arrow\)"/);

    assert.equal(parsePngIhdr(tier3Json.png).colorType, 2);
    assert.equal(parsePngIhdr(tier3Json.gray_png).colorType, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V30-VIZ-05. plot_evolution.py (<=120 lines) preserves CLI compatibility, blocks work/visual-reviews (exit 2), and upgrades SVG & PDF to Eureka-Nature-Baseline', () => {
  const tmp = makeTmpDir('eureka-v30-viz05-');
  try {
    const lines = fs.readFileSync(PLOT_EVOLUTION_PY, 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n');
    assert.ok(lines.length <= 120, `plot_evolution.py must remain <= 120 lines (got ${lines.length})`);

    const seriesFile = path.join(tmp, 'series.json');
    fs.writeFileSync(
      seriesFile,
      JSON.stringify({
        topicId: 'T1',
        title: 'Adaptive KV Compression',
        primaryMetricKey: 'Validation accuracy (%)',
        m0Baseline: 74.0,
        bestOpenSota: 81.5,
        points: [
          { round: 1, roundId: 'r01', groupId: 'g1', primaryMetric: 76.2, std: 0.5 },
          { round: 2, roundId: 'r02', groupId: 'g1', primaryMetric: 80.4, std: 0.4 },
          { round: 3, roundId: 'r03', groupId: 'g2', primaryMetric: 83.8, std: 0.3 },
        ],
        groups: [
          {
            groupId: 'g1',
            points: [
              { round: 1, roundId: 'r01', groupId: 'g1', primaryMetric: 76.2, std: 0.5 },
              { round: 2, roundId: 'r02', groupId: 'g1', primaryMetric: 80.4, std: 0.4 },
            ],
          },
          {
            groupId: 'g2',
            points: [{ round: 3, roundId: 'r03', groupId: 'g2', primaryMetric: 83.8, std: 0.3 }],
          },
        ],
      }),
      'utf8'
    );

    // 1. Guarded output paths including NEW work/visual-reviews MUST exit 2
    for (const forbidden of [
      'work/visual-reviews',
      'work/visual-reviews/T1',
      'work/reviews',
      'work/data',
      'work/repro-reports',
      '../outside-escape',
    ]) {
      const blocked = spawnSync(
        PY_BIN,
        [PLOT_EVOLUTION_PY, '--cwd', tmp, '--topic', 'T1', '--series', 'series.json', '--out-dir', forbidden],
        { encoding: 'utf8', env: { ...process.env, EUREKA_DISABLE_MATPLOTLIB: '1' } }
      );
      assert.equal(blocked.status, 2, `Expected "${forbidden}" to exit with status 2 (got ${blocked.status})`);
    }

    // 2. Pure-stdlib SVG mode: open L-spines, outward ticks, Y tick values, #0072B2 + ±1 SD ribbon, zero 15px top title
    const stdlibRun = spawnSync(
      PY_BIN,
      [PLOT_EVOLUTION_PY, '--cwd', tmp, '--topic', 'T1', '--series-json', 'series.json', '--out', 'work/figures/T1/export'],
      { encoding: 'utf8', env: { ...process.env, EUREKA_DISABLE_MATPLOTLIB: '1' } }
    );
    assert.equal(stdlibRun.status, 0, stdlibRun.stderr);
    assert.match(stdlibRun.stdout, /^PLOT_EVOLUTION_OK:/);

    const svgPath = path.join(tmp, 'work', 'figures', 'T1', 'export', 'evolution_overview.svg');
    const svg = fs.readFileSync(svgPath, 'utf8');
    assert.match(svg, /data-spine="left"/);
    assert.match(svg, /data-spine="bottom"/);
    assert.match(svg, /data-tick="y"/);
    assert.match(svg, /data-band="sd"/);
    assert.match(svg, /<polyline data-group="g1" fill="none" stroke="#0072B2"/);
    assert.match(svg, /<polyline data-group="g2" fill="none" stroke="#0072B2"/);
    assert.match(svg, /data-divider="protocol-change"/);
    assert.match(svg, /#D55E00/);
    assert.doesNotMatch(svg, /font-size="15"/);
    assert.doesNotMatch(svg, /#cbd5e1/);

    // 3. Full Matplotlib mode: emits zero-Type-3 PDF + 600-dpi PNG alongside SVG
    const mplRun = spawnSync(
      PY_BIN,
      [PLOT_EVOLUTION_PY, '--cwd', tmp, '--topic', 'T1', '--series', 'series.json', '--out-dir', 'work/figures/T1/export', '--json'],
      { encoding: 'utf8' }
    );
    assert.equal(mplRun.status, 0, mplRun.stderr);
    const mplJson = JSON.parse(mplRun.stdout);
    assert.equal(mplJson.ok, true);
    assert.equal(mplJson.points, 3);
    assert.equal(mplJson.files.length, 3);
    const pdfFile = mplJson.files.find((f) => f.endsWith('.pdf'));
    assert.ok(pdfFile, 'Expected evolution_overview.pdf in files[]');
    assertPdfZeroType3AndDimensions(pdfFile, 183.0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V30-VIZ-06. All visualization scripts, reference manuals, and tests are 100% free of hardcoded personal paths', () => {
  const personalPathRe = new RegExp(
    [
      '[A-Za-z]:(?:\\\\\\\\|\\\\|/)(?:Use' + 'rs|Program\\s*Files(?:\\s*\\(x86\\))?)(?:\\\\\\\\|\\\\|/)[A-Za-z0-9._-]+',
      '/(?:Use' + 'rs|ho' + 'me)/[A-Za-z0-9._-]+/',
    ].join('|')
  );

  const ownedFiles = [
    STYLE_FILE,
    EUREKA_VIZ_PY,
    PLOT_EVOLUTION_PY,
    path.join(REFS_VIZ_DIR, '01-nature-figure-standard.md'),
    path.join(REFS_VIZ_DIR, '02-drawio-svg-architecture.md'),
    path.join(REFS_VIZ_DIR, '03-python-data-plots.md'),
    path.join(REPO_ROOT, 'tests', 'eureka-v30-nature-viz-engine.test.mjs'),
  ];

  for (const file of ownedFiles) {
    assert.equal(fs.existsSync(file), true, `Missing required deliverable: ${file}`);
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(content.trim().length > 200, `Deliverable unexpectedly short: ${file}`);
    assert.equal(
      personalPathRe.test(content),
      false,
      `Forbidden personal or hardcoded install path detected in ${path.relative(REPO_ROOT, file)}`
    );
  }
});

test('V30-VIZ-07. [QA TC-012 & TC-013 Regression] runs-only ablation delta, grouped-bar BT.709 grayscale separability, and readable Tier 3 architecture PNGs', () => {
  const tmp = makeTmpDir('eureka-v30-viz07-');
  try {
    // 1. TC-012 Defect A & B: runs-only baseline computes negative delta (-4.5) & slices gray bars differ by >= 80/255
    const code = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
import eureka_viz as ev

tmp = pathlib.Path(sys.argv[2])
fig, (ax_a, ax_b) = ev.create_figure(width="double", height_mm=67.0, nrows=1, ncols=2, sharey=True)
ev.plot_ablation(ax_a, {
    "variants": [
        {"name": "Full", "runs": [84.8, 85.2, 85.0, 85.3, 85.2], "is_baseline": True},
        {"name": "- Gate", "runs": [80.4, 80.8, 80.5, 80.7, 80.6], "is_highlight": True},
    ],
    "xlabel": "Ablation variant",
    "ylabel": "Validation accuracy (%)",
})
texts_a = [t.get_text() for t in ax_a.texts if t.get_text().strip()]
hlines_y = [float(ln.get_ydata()[0]) for ln in ax_a.lines if len(ln.get_ydata()) >= 2 and ln.get_ydata()[0] == ln.get_ydata()[1]]
bar_fills_ablation = [p.get_facecolor() for p in ax_a.patches]

ev.plot_slices(ax_b, {
    "slices": ["Overall", "Tail"],
    "series": [
        {"name": "Ours", "runs": [[84.9, 85.3, 85.1, 85.0], [76.2, 76.5, 76.1, 76.4]]},
        {"name": "FlashKV", "runs": [[82.1, 82.6, 82.4, 82.3], [73.0, 73.8, 73.3, 73.5]]},
    ],
})
slice_lums = []
for cont in [c for c in ax_b.containers if type(c).__name__ == "BarContainer"]:
    r, g, b, _ = cont.patches[0].get_facecolor()
    slice_lums.append(round((0.2126 * r + 0.7152 * g + 0.0722 * b) * 255.0, 1))

ev.add_panel_label(ax_a, "a")
ev.add_panel_label(ax_b, "b")
exp = ev.export_publication_figure(fig, tmp / "tc012_check")
print(json.dumps({"texts_a": texts_a, "hlines_y": hlines_y, "slice_lums": slice_lums, "exp": exp}))
`;
    const r = runPythonInline(code, [SCRIPTS_DIR, tmp]);
    assert.equal(r.status, 0, r.stderr);
    const res = JSON.parse(r.stdout.trim());

    // Negative ablation drop must be "-4.5" (NOT "+81"!), and baseline line must sit at ~85.1 (NOT 0.0!)
    assert.ok(res.texts_a.includes('-4.5'), `Expected '-4.5' ablation delta tag, got ${JSON.stringify(res.texts_a)}`);
    assert.ok(res.hlines_y.some((y) => Math.abs(y - 85.1) < 0.2), `Expected baseline axhline ~85.1, got ${JSON.stringify(res.hlines_y)}`);
    assert.equal(res.slice_lums.length, 2);
    assert.ok(
      Math.abs(res.slice_lums[1] - res.slice_lums[0]) >= 80,
      `Expected >= 80/255 BT.709 grayscale luminance contrast between grouped bars, got ${JSON.stringify(res.slice_lums)}`
    );

    // 2. TC-013: Default export-diagram (Matplotlib enabled, Draw.io CLI absent) outputs zero-Type-3 PDF + 600-dpi PNG
    const archDrawio = path.join(tmp, 'arch.drawio');
    fs.writeFileSync(
      archDrawio,
      `<?xml version="1.0" encoding="UTF-8"?>
<mxfile compressed="false"><diagram id="d1" name="p1"><mxGraphModel shadow="0"><root>
  <mxCell id="0"/><mxCell id="1" parent="0"/>
  <mxCell id="m1" value="Sparse Encoder" style="rounded=1;arcSize=12;fillColor=#DAE8FC;strokeColor=#6C8EBF;fontColor=#333333;" vertex="1" parent="1">
    <mxGeometry x="20" y="30" width="130" height="44" as="geometry"/>
  </mxCell>
  <mxCell id="m2" value="Spectral Router" style="rounded=1;arcSize=12;fillColor=#FFE6CC;strokeColor=#D79B00;fontColor=#333333;" vertex="1" parent="1">
    <mxGeometry x="210" y="30" width="130" height="44" as="geometry"/>
  </mxCell>
  <mxCell id="e1" value="" edge="1" parent="1" source="m1" target="m2"
    style="edgeStyle=orthogonalEdgeStyle;exitX=1;exitY=0.5;entryX=0;entryY=0.5;endArrow=classic;strokeColor=#555555;strokeWidth=1.2;">
    <mxGeometry relative="1" as="geometry"/>
  </mxCell>
</root></mxGraphModel></diagram></mxfile>`,
      'utf8'
    );

    const diagMpl = spawnSync(
      PY_BIN,
      [EUREKA_VIZ_PY, 'export-diagram', '--drawio', archDrawio, '--out-stem', path.join(tmp, 'fig1_mpl'), '--json'],
      { encoding: 'utf8', env: { ...process.env, EUREKA_DISABLE_DRAWIO_CLI: '1', EUREKA_FORCE_DRAWIO_TIER3: '1' } }
    );
    assert.equal(diagMpl.status, 0, diagMpl.stderr);
    const diagMplOut = JSON.parse(diagMpl.stdout);
    assert.equal(diagMplOut.ok, true);
    assert.ok(diagMplOut.pdf && fs.existsSync(diagMplOut.pdf), 'Expected vector PDF from Matplotlib Tier 3 renderer');
    assertPdfZeroType3AndDimensions(diagMplOut.pdf, 183.0);
    assert.ok(parsePngIhdr(diagMplOut.png).width >= 4000, 'Expected 600-dpi 183mm PNG width >= 4000px');

    // Also verify pure-stdlib 5x7 glyph + arrowhead fallback under EUREKA_DISABLE_MATPLOTLIB=1
    const diagStd = spawnSync(
      PY_BIN,
      [EUREKA_VIZ_PY, 'export-diagram', '--drawio', archDrawio, '--out-stem', path.join(tmp, 'fig1_std'), '--json'],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          EUREKA_DISABLE_DRAWIO_CLI: '1',
          EUREKA_FORCE_DRAWIO_TIER3: '1',
          EUREKA_DISABLE_MATPLOTLIB: '1',
        },
      }
    );
    assert.equal(diagStd.status, 0, diagStd.stderr);
    const diagStdOut = JSON.parse(diagStd.stdout);
    assert.equal(diagStdOut.ok, true);
    assert.ok(parsePngIhdr(diagStdOut.png).width >= 1000);
    assert.equal(parsePngIhdr(diagStdOut.gray_png).colorType, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

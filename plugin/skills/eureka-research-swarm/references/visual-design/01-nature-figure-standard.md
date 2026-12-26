# Eureka-Nature-Baseline: 16 Hard Rules for Publication Statistical & White-Box Overview Figures

> **Operational Reference (`--style nature` default · `v3.4.0`)** for `@res-visualizer`, `@res-illustrator`, `@res-art-critic`, `@res-synthesizer`, and `@res-reviewer`. Grounded in Springer Nature *Final Artwork Guide*, *Nature Methods* "Points of View" (`nmeth.1618`, `nmeth.2659`, `nmeth.2837`), and authentic *Nature* exemplars (`Prov-GigaPath`, `MatterGen`, `Aurora`, `AlphaFold 3`).

---

## 1. The 16 Non-Negotiable Rules & Audit Verdict Mapping

| Rule | Dimension | Exact `Eureka-Nature-Baseline` Requirement | Static Gate / `@res-art-critic` Verdict |
| :-: | :--- | :--- | :--- |
| **1** | **Zero In-Figure Titles** | Never draw figure-top or subplot-top title banners (`ax.set_title`, `fig.suptitle`, `"Figure 1: ..."`). Titles belong solely in `*-manifest.json` `\caption{}` bold lead sentences. *Sole exception*: small-multiples facet tags (`6.5 pt Regular`, `<= 6` words). | `IN_FIGURE_TITLE_FORBIDDEN` / `REVISE_TYPOGRAPHY` |
| **2** | **Panel Labels (`a, b, c`)** | Multi-panel figures (`panels >= 2`) use **`8 pt` Bold Upright lowercase letters without parentheses (`a`, `b`, `c`)**. **Single-panel figures (`panels == 1`) MUST NOT carry a panel label `a`.** Forbidden: `(a)`, `A`, italic `*a*`. | `PANEL_LABEL_VIOLATION` / `REVISE_TYPOGRAPHY` |
| **3** | **1:1 Physical Print Width** | Create canvases directly at final Nature print dimensions: **`single` = `89 mm`**, **`1.5col` = `120 mm`**, **`double` = `183 mm`**; hard height ceiling **`<= 170 mm`**. | `CANVAS_DIMENSION_OUT_OF_RANGE` / `REVISE_LAYOUT` |
| **4** | **Sans-Serif `5–7 pt` Narrow Band** | Single sans-serif chain: `Helvetica -> Arial -> Liberation Sans -> DejaVu Sans`. Panel label `8 pt Bold`, axis title `7 pt Regular`, ticks/legend/annotations `6 pt Regular`, hard print floor **`>= 5.0 pt`**. | `REVISE_TYPOGRAPHY` |
| **5** | **Sentence Case & `Quantity (unit)`** | Axis titles use **Sentence case** (`Inference latency (ms)`, `Validation accuracy (%)`) — never Title Case or slash ratios (`Latency / ms`). Disable `+1e3` corner offsets (`useOffset=False`). | `AXIS_LABEL_GRAMMAR_WARNING` / `REVISE_TYPOGRAPHY` |
| **6** | **Open L-Spines, Outward Ticks, Gridless** | Hide top and right spines (`#222222`, `0.55 pt`) on cartesian plots. Point ticks **outward** (`2.5 pt` major). Default `axes.grid = False` on pure `#FFFFFF` ground; never use `text.usetex = True`. | `REVISE_LAYOUT` |
| **7** | **3-Tier Fine Stroke & Grayscale Survival** | Focal primary curves `1.15–1.25 pt`, secondary curves `0.85 pt`, reference dashed lines `0.60 pt`, spines/ticks `0.55 pt`. Every export MUST generate `preview/*_gray.png` (ITU-R BT.709) where all series remain 100% distinguishable by luminance + linestyle + marker. | `REVISE_LAYOUT` / `REVISE_PALETTE` |
| **8** | **Zero-Anchored Borderless Bars & Hollow Seed Rings** | Bar charts MUST anchor Y at `0` (`bottom=0`) and default to **`edgecolor="none"`** (zero black heavy outlines). When **`3 <= n <= 15`**, overlay jittered hollow-ring seed points (`facecolors="#FFFFFF"`). | `BAR_AXIS_TRUNCATION_FORBIDDEN` / `REVISE_LAYOUT` |
| **9** | **Same-Scale `comparison_group` Parity** | Peer panels sharing a `comparison_group` MUST match identically on `limits`, `unit`, `encoding`, and `statistics` (or declare `scale_exception` with dual in-figure + caption disclosure). | `MISSING_OR_INVALID_PANEL_CONTRACT` / `REVISE_LAYOUT` |
| **10** | **Zero Collision & Balanced Whitespace** | Zero text/legend/whisker/connector collisions, zero edge clipping, and frameless shared legends (`legend.frameon = False`). | `HERO_UNDECLARED_CONTAINER_COLLISION` / `REVISE_LAYOUT` |
| **11** | **Pure Editable Vectors & Zero `.drawio`** | Export TrueType `.pdf` (`pdf.fonttype = 42`, **zero `/Subtype /Type3`**) + editable `<text>` `.svg` (`svg.fonttype = 'none'`) + `600 dpi` `.png` + `*_gray.png`. **`.drawio` is retired across the entire swarm.** | `PDF_TYPE3_FONT_DETECTED` / `HERO_DRAWIO_RETIRED_PURE_SVG` |
| **12** | **Objective 3-Part Caption Manifest** | Write `figure-manifest.json` / `overview-manifest.json` with bold declarative lead (zero hype words like `superiority`), ordered panel descriptions, and exact `n` + error/notation disclosure. | `MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW` |
| **13** | **3-Second Method Superiority Legibility** | Looking solely at the rendered `.png`, a reviewer MUST grasp **within 3 seconds** *where and how solidly `Ours` outperforms `E1` / SOTA* (via bespoke visual structure + objective `P`-value / speedup / gain callouts). Mediocre, flat, unfocused plots fail Strike 1! | `REVISE_STORYTELLING` |
| **14** | **Intra-Paper Visual Diversity & Zero Flowcharts in `work/figures/`** | `work/figures/<T>/` strictly bans flowcharts/architecture diagrams (`FLOWCHART_RESERVED_FOR_HERO_OVERVIEW`). Multiple statistical figures (`fig2, fig3, fig4...`) in the same paper MUST use diverse, complementary visual forms rather than repetitive identical bar/line plots. | `FLOWCHART_RESERVED_FOR_HERO_OVERVIEW` / `REVISE_STORYTELLING` |
| **15** | **8 Non-AI Palettes (`Ours` Spotlight + Recessed Baselines) & `#FFFFFF` Overview Whitespace** | Statistical plots draw 1 suitability-matched palette from the 8 non-AI palettes (`Ours` focal spotlight, best SOTA secondary, remaining baselines stepped neutral/muted grey; zero neon candy colors). Figure 1 zoom callout panels `b, c` use `#FFFFFF` pure white fill + `0.75 pt #262626` dashed border (`>= 68%` white space). | `REVISE_PALETTE` |
| **16** | **Figure 1 White-Box Method Detail Isomorphism** | Figure 1 (`work/overview/<T>/`) MUST depict authentic internal operator micro-circuits (`⊕/⊗/⊙/σ`, residual skip arcs, `sg`, `×L`), domain intermediate data glyphs, and `<── L_loss ──>` calipers anchored 1:1 to `methods/` source — never hollow name-box schematics! | `HERO_HOLLOW_SCHEMATIC_DETAIL` / `REVISE_DETAIL` |

---

## 2. Physical Canvas Presets & Dual-Tier Review Loop

| Preset | Width (`mm`) | Width (`in`) | SVG / PDF (`pt`) | `600 dpi` Raster Width | Recommended Height (`mm`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `single` | `89.0` | `3.504` | `252.3` | `2,102 px` | `58–68 mm` |
| `1.5col` | `120.0` | `4.724` | `340.2` | `2,835 px` | `68–80 mm` |
| `double` | `183.0` | `7.205` | `518.7` | `4,323 px` | `57–122 mm` (**hard cap `<= 170.0 mm`**) |

1. **Tier 1 — Inner Drawing Loop (`@res-art-critic`)**: Inspects both color `.png` and `*_gray.png` via multimodal `read_file` against `Rule #1..#16`, cross-checking `claim-matrix.md`, `claim-ablation-map.json`, and `raw/**/metrics.json`. Issues `REVISE_STORYTELLING | REVISE_DETAIL | REVISE_PALETTE | REVISE_LAYOUT | REVISE_TYPOGRAPHY` on Strike 1–2 if visual storytelling or white-box detail is weak.
2. **Tier 2 — Finalization Referee (`@res-reviewer`)**: Calls `read_file` multimodally on exported `.png` figures during `COMPLETED` `paper-kit/` review to verify scientific honesty against `E1`/`E3` and 1:1 fidelity to pruned `code/method/`.

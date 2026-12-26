# Quantitative Statistical Figures: Prompt-Driven Visual Diversity, 8 Non-AI Palettes & 11 `eureka_viz.py` Building Blocks

> **Operational Reference (`v3.4.0`)** for `@res-visualizer` and `@res-art-critic`. Ordinary figures under `work/figures/<T>/` are **100% quantitative statistical and empirical mechanism figures** (zero flowcharts, zero `.drawio`). `viz-check --strict` enforces only physical publication hygiene — **never** locking chart templates — so `@res-visualizer` has 100% creative freedom to design expressive, varied Matplotlib figures that make `Ours`'s superiority unmistakable in 3 seconds.

---

## 1. Pre-Drawing 4-Step Visual Argument & Intra-Paper Diversity Protocol

Before writing a single line of plotting code, record `visualThesis` and `chosenVisualForm` in `contracts/figure-contract.json`:
1. **Pinpoint the Killer Quantitative Advantage**: Inspect `raw/**/metrics.json`, pruned `main_comparison.csv`, `claim-ablation-map.json`, and `E3` worst-slice metrics. What is the single sharpest empirical win of `Ours`?
2. **Design a Bespoke Visual Form (Never Default Mindlessly to Plain Bars/Lines)**:
   - Tight high-accuracy lead with low variance → **Main plot + zoomed inset**, **paired $\Delta$ horizontal forest/lollipop**, **slopegraph**, or **Aurora-style sorted relative-gain envelope**;
   - Distribution stability & tail resilience → **Raincloud (half-violin + slim IQR + seed raindrops)**, **ridgeline KDE**, **joint scatter + marginal KDE**, or **tail-latency ECDF with P95/P99 guides**;
   - Mechanism & `1:N` claim ablation → **Claim-grouped (`[C1]..[CK]`) $\Delta$ lollipop/forest**, **zero-centered diverging relative-gain heatmap**, **flat-basin 2D contour + slice breakdown**, or **multi-axis normalized capability dot-whisker profile**.
3. **Intra-Paper Visual Diversity**: `fig2, fig3, fig4...` within one paper **must** adopt distinct, complementary visual morphologies — never repeat monotonous bar/line charts across the paper!
4. **Focal Hierarchy & Objective Callouts**: Spotlight `Ours`, recess competing baselines into stepped muted/neutral tones, use borderless bars (`edgecolor="none"`) + hollow seed rings, and place concise quantitative callouts (`P`-value brackets, `2.4× faster` iso-accuracy arrows, `SOTA` reference lines) via `add_superiority_callout`.

---

## 2. The 8 Confirmed Non-AI Publication Color Palettes & Suitability-Filtered Random Lock

Run `select-palette` once per topic to filter the 8 non-AI palettes by `csDomain` / chart profile, draw 1 via OS entropy (`secrets.choice`), and lock `paletteId` into `contracts/figure-contract.json` for paper-wide consistency:

```bash
python "<plugin-root>/skills/eureka-research-swarm/scripts/eureka_viz.py" select-palette \
  --cs-domain "<ai-ml|systems-net|sec-privacy|theory-algo|hci-empirical>" \
  --contract "work/figures/<T>/contracts/figure-contract.json" --json
```

| # | `paletteId` | Lineage | `Ours` Primary / Secondary | Best SOTA (`E1`) | Recessed Baselines `2..k` | Negative / Drop | Best-Fit Domain & Feel |
| :-: | :--- | :--- | :---: | :---: | :--- | :---: | :--- |
| **1** | `npg-vibrant-nature` | *Nature* NPG (`nrc`) | `#E64B35` / `#3C5488` | `#00A087` | `#4DBBD5 → #F39B7F → #B8C4D4` | `#C0392B` | Deep learning, multimodal, vibrant multi-panel comparisons |
| **2** | `nature-emerald-plum` | *Nature* MatterGen | `#2E8B7E` / `#6D5B97` | `#C89B54` | `#94969B → #B8BAC0 → #D9DBE0` | `#A84A52` | AI4Science, generative models, raincloud densities & scaling |
| **3** | `aaas-prussian-crimson` | *Science* / AAAS | `#283D70` / `#266D53` | `#B03A3A` | `#7D848C → #A8AFB7 → #D3D7DC` | `#B86135` | Algorithms, LLM benchmarks, Pareto frontiers & trajectories |
| **4** | `nejm-terracotta-steel` | *NEJM* Empirical | `#B2402D` / `#1F6391` | `#3B7A57` | `#C28B46 → #99938A → #CFCBC3` | `#7A4E78` | `1:N` claim-grouped ablations, slopegraphs, robustness |
| **5** | `lancet-royal-burgundy` | *The Lancet* | `#00468B` / `#197B8D` | `#9E2A3B` | `#7F8C93 → #A9B3B8 → #D4DADD` | `#C96A50` | Tail-latency ECDFs, risk bounds, calibration curves |
| **6** | `jama-charcoal-amber` | *JAMA* Slate | `#374E55` / `#C87D32` | `#2E7D8B` | `#799E89 → #9C9589 → #CFCAC0` | `#A84846` | Systems latency breakdown, hyperparameter flat basins, HCI |
| **7** | `cell-nordic-fjord` | *Cell* / *Nat. Methods* | `#1D4E6B` / `#B88E44` | `#7D5A7A` | `#6A8E7F → #9AA4AB → #CFD5D9` | `#B8533E` | Diverging gain heatmaps, representation manifolds, profiles |
| **8** | `ieee-monochrome-cobalt` | OSDI / SOSP / TPAMI | `#1B4F9C` / `#1F242D` | `#A66332` | `#6B7280 → #9CA3AF → #D1D5DB` | `#9E3B33` | OS/networking/compilers/DB, high-contrast B&W print |

---

## 3. Composable `eureka_viz.py` Building Blocks (11 Primitives + Full Native `GridSpec` Freedom)

Combine any of the 11 pure-`Axes` primitives with custom Matplotlib `GridSpec` subplots on top of `ev.create_figure(...)` and `ev.apply_nature_style("nature", palette=palette_id)`:

| Primitive / Helper | Purpose & Key Parameters |
| :--- | :--- |
| `plot_delta_forest(ax, data)` | **New**: Zero-anchored (`x=0`) paired net-gain $\Delta \pm \text{CI/SD}$ horizontal forest/lollipop with aligned value column; supports `"claim": "C1"` grouping for `1:N` claim-aligned ablations. |
| `plot_raincloud(ax, data)` | **New**: Half-violin KDE cloud + slim `[Q25, Q75]` bar & hollow median dot + deterministic jittered seed raindrops. |
| `plot_relative_gain_curve(ax, data)` | **New**: Aurora-style full-spectrum sorted relative improvement curve (`0%` reference line, positive/negative shading, automatic win-rate badge). |
| `add_superiority_callout(ax, ...)` | **New**: Collision-safe `kind="bracket"` ($P$-value significance bar) or `kind="arrow"` (`<->` iso-accuracy speedup / memory reduction callout). |
| `plot_evolution` / `plot_pareto` | Multi-round convergence ribbons (`±1 SD`) & non-dominated Pareto step envelopes with bidirectional `xerr/yerr` crosses. |
| `plot_ablation` / `plot_slices` | Zero-anchored (`bottom=0`), borderless (`edgecolor="none"`) comparisons with `3 <= n <= 15` hollow seed rings (`mode="grouped_bar" | "box" | "violin"`). |
| `plot_heatmap` / `plot_ecdf` / `plot_landscape3d` | Row-normalized confusion or `TwoSlopeNorm(0)` `RdBu_r` diverging matrices; monotonic `[0,1]` tail ECDFs; hybrid `600 dpi` rasterized 3D surface + vector 2D contour pair. |

```python
import eureka_viz as ev

pal = ev.select_publication_palette(cs_domain="ai-ml", contract_path="work/figures/T1/contracts/figure-contract.json")
ev.apply_nature_style("nature", palette=pal["id"])
fig = ev.create_figure(width="double", height_mm=68.0)[0]
fig.clf()
gs = fig.add_gridspec(1, 2, width_ratios=[1.15, 1.0])
ax_a, ax_b = fig.add_subplot(gs[0, 0]), fig.add_subplot(gs[0, 1])

ev.plot_raincloud(ax_a, {"groups": [{"name": "Ours", "values": [85.1, 85.4, 84.9, 85.2, 85.3], "is_ours": True}, {"name": "E1 Baseline", "values": [81.0, 81.8, 80.5, 81.3, 81.1]}], "xlabel": "Validation accuracy (%)"})
ev.plot_delta_forest(ax_b, {"items": [{"claim": "C1", "name": "Spectral routing", "delta": 2.84, "ci": 0.31, "is_ours": True}, {"claim": "C2", "name": "Variance gate", "delta": 1.42, "ci": 0.24}]}, xlabel="Ablation net contribution Δ (pp)")
ev.add_panel_label(ax_a, "a")
ev.add_panel_label(ax_b, "b")
ev.export_publication_figure(fig, "work/figures/T1/export/fig2_distribution_and_claims", preview_dir="work/figures/T1/preview")
```

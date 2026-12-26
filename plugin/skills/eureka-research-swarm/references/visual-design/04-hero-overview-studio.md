# Hero Method Overview Studio (`Figure 1`): Pure-SVG White-Box Architecture, Surgical Multi-Pass Refinement & 6-Style Guide

> **Operational Reference (`v3.4.0` — Pure Editable `.svg` Single Source of Truth, Zero `.drawio`)** for `@res-illustrator`, `@res-art-critic`, `@res-synthesizer`, and `@res-reviewer`. Governs the paper's sole overview figure **`Figure 1: Hero Method / System Overview`** (`work/overview/<T>/**`) built and synchronized via `eureka_overview_composer.py` and verified by `hero-viz-check --strict`.

---

## 1. Pure-SVG Iterative Lifecycle (Solving Multi-Pass Quality Degradation)

1. **Finalization-Only Activation (`HERO_OVERVIEW_RESERVED_FOR_FINALIZATION`)**:
   - `@res-illustrator` runs strictly once on the sole winning topic upon `COMPLETED` finalization. **`.drawio` is completely retired (`HERO_DRAWIO_RETIRED_PURE_SVG`).**
2. **Pass 1 (`init-blueprint` + `compile` -> Content-Weighted White-Box `.svg` Master)**:
   - Deep AST scanner inspects winning `work/topics/<T>/methods/**` for `nn.Module` sub-layers, `forward()` operators (`⊗`, `⊙`, `⊕`, `σ`, `Top-k`, `Norm`, `sg`), and loss objectives, allocating proportional horizontal space via `widthWeight` (`1.5×–2.0×` for focal novel modules rather than rigid `1/k` equal boxes) and linking `C1..CK` claim badges from `claim-ablation-map.json`.
3. **Pass 2..N (`Direct Surgical .svg Refinement` + `render-svg` 1:1 Sync)**:
   - When `@res-art-critic` issues `REVISE_DETAIL | REVISE_LAYOUT | REVISE_PALETTE | REVISE_TYPOGRAPHY` (or the user requests edits), **never re-run `compile` to overwrite `fig1_method_overview.svg`** (unless switching the macro `--overview-style` preset).
   - Directly edit `export/fig1_method_overview.svg` via `edit_file` or a targeted Python `xml.etree` script across the 6 semantic `<g>` layers, then run **`eureka_overview_composer.py render-svg --svg export/fig1_method_overview.svg --json`**, which auto-refreshes `data-bbox` from live `<rect>`/`<polygon>` geometry and renders `.pdf` (zero Type-3 fonts), `600 DPI .png`, and BT.709 `*_gray.png` **1:1 directly from the edited `.svg` DOM**!

---

## 2. White-Box Micro-Architecture Primitives (No Hollow Name-Box Schematics!)

Every focal module and `b, c` zoom callout MUST expose concrete method mechanics (`HERO_HOLLOW_SCHEMATIC_DETAIL`):
1. **`draw_internal_operator_circuit`** (`kind: "internal_operator_circuit"`):
   - Multi-branch parallel tracks (`branches: ["Fast path", "Low-rank path"]`), circular/pill math operator nodes (`⊕` residual add, `⊗` matmul/outer-product, `⊙` gating, `σ` softmax/activation, `Top-k` routing, `Norm`), smooth cubic-bezier residual skip arcs, `sg` gradient-stop badges, and `×L blocks` dashed repeat frames.
2. **`draw_data_artifact_glyph`** (`kind: "data_artifact_glyph"`, 5 domain modalities):
   - `token_mask_strip` (1D segmented vector strip with active cells + gray `M` masked slots, modeled after *Nature* Prov-GigaPath & AlphaFold 3);
   - `pair_affinity_grid` (2D structured attention/affinity micro-matrix);
   - `signal_waveform_trace` (raw vs. filtered manifold/time-series waveform);
   - `graph_or_point_topology` (k-NN node-edge neighborhood micro-graph);
   - `system_kv_slots` (paged KV-cache / pipeline queue memory slots).
3. **`draw_loss_supervision_bracket`** (`kind: "loss_supervision_bracket"`):
   - Bidirectional `<─── L_contrast / L_main ───>` supervision caliper linking prediction and target streams, paired with `claimId` (`C1..CK`) corner badges in `layer_06_panel_annotations`.

---

## 3. Clean *Nature* Whitespace Palette & 6 Pluggable Layout Presets (`--overview-style`)

- **Default `nature-gigapath` Pure-Whitespace Upgrade**:
  - Top macro trunk `a` uses ultra-subtle quartz wash `#FAF3F2` (`stroke: #C9ABA9`), while **bottom/side zoom callout panels `b, c` use pure `#FFFFFF` white ground + `0.75 pt #262626` crisp dashed border** (`>= 68%` pure white space, eliminating heavy pastel bottom trays and bright `#FFECC8` yellow).
  - Frozen/standard backbone encoders recede to neutral cool mist `#F4F5F7` (`stroke: #64748B`), spotlighting `novel_operator` (`#EAEFF8 / #3C5488`).
- **Optional Non-AI Colorway Harmony (`--colorway <auto|8 non-AI palette IDs>`)**:
  - Harmonizes `novel_operator` and matrix accents across all 6 layout presets (`nature-gigapath`, `clean-swimlane-3d`, `systems-layered-stack`, `agentic-code-loop`, `contrast-teaser-route`, `algebraic-matrix-duality`) with the paper's locked `figure-contract.json` `paletteId` (`<= 3` chromatic hues).

```bash
# Pass 1: Bootstrap white-box AST blueprint & compile initial 6-layer SVG + 1:1 PDF/PNG/*_gray.png
python "<plugin-root>/skills/eureka-research-swarm/scripts/eureka_overview_composer.py" init-blueprint \
  --cwd "." --topic "T1" --out "work/overview/T1/blueprint/overview-blueprint.json" --json
python "<plugin-root>/skills/eureka-research-swarm/scripts/eureka_overview_composer.py" compile \
  --blueprint "work/overview/T1/blueprint/overview-blueprint.json" \
  --overview-style nature-gigapath --sub-layout 15-SubA --colorway auto --image-mode auto --json

# Pass 2..N: After direct surgical edit on export/fig1_method_overview.svg, sync 1:1 PDF/PNG/*_gray.png & check gate
python "<plugin-root>/skills/eureka-research-swarm/scripts/eureka_overview_composer.py" render-svg \
  --svg "work/overview/T1/export/fig1_method_overview.svg" --json
node "<plugin-root>/hooks/research-ledger-cli.mjs" hero-viz-check --topic "T1" --strict --json
```

# Pure 6-Layer Editable SVG Direct-Surgery & `render-svg` 1:1 Synchronization Specification

> **Operational Reference (`v3.4.0` — `.drawio` Completely Retired)** for `@res-illustrator` and `@res-art-critic`. Across the entire swarm, `.drawio` is retired: ordinary figures in `work/figures/<T>/` are strictly quantitative statistical plots, and the sole `Figure 1` Hero Method Overview in `work/overview/<T>/` uses **6-Layer Semantic Editable `.svg` as its single source of truth**, directly editable in Adobe Illustrator, Inkscape, Figma, Affinity Designer, and PowerPoint ("Convert to Shape").

---

## 1. Why Multi-Pass Revisions Edit `.svg` Surgically Instead of Re-Running `compile`

1. **Pass 1 (`init-blueprint` + `compile`)** generates the initial content-weighted white-box 6-layer `.svg` scaffold (`export/fig1_method_overview.svg`) anchored 1:1 to winning `methods/` AST symbols.
2. **Pass 2..N (`edit_file` / XML DOM Surgery + `render-svg`)**:
   - **Never re-run `compile` to fix local visual critiques** (unless switching the entire macro `--overview-style` preset), because full re-compilation discards fine-tuned coordinates and custom internal SVG curves.
   - Instead, mutate `work/overview/<T>/export/fig1_method_overview.svg` directly via `edit_file` or a small Python `xml.etree.ElementTree` surgical script, then run `render-svg` to synchronize `data-bbox` and export 1:1 `.pdf` + `600 DPI .png` + `*_gray.png`!

---

## 2. Mandatory 6-Layer Semantic `<g>` Anatomy for Surgical SVG Editing

Keep all edits strictly inside the appropriate top-level `<g>` layer (preserving `data-module-id`, `data-code-*`, and `data-edge-id` attributes):

```xml
<svg xmlns="http://www.w3.org/2000/svg" width="518.74pt" height="306.14pt" viewBox="0 0 518.74 306.14">
  <defs><!-- hero-arrow & hero-arrow-rev markers --></defs>

  <!-- 1. Macro trays, top stage ruler, zoom frustums, and #FFFFFF dashed zoom callouts (b, c) -->
  <g id="layer_01_zones">...</g>

  <!-- 2. Module containers: edit <rect x y width height> freely; render-svg auto-syncs data-bbox! -->
  <g id="layer_02_containers">
    <g id="module_mod_2" class="overview-module" data-module-id="mod_2"
       data-code-file="work/topics/T1/methods/router.py" data-code-symbol="SpectralRouter.forward"
       data-code-lines="L14-L58" data-bbox="168.00,44.00,196.00,78.00">
      <rect x="168.00" y="44.00" width="196.00" height="78.00" rx="4.50" fill="#EAEFF8" stroke="#3C5488" stroke-width="0.85"/>
    </g>
  </g>

  <!-- 3. White-box operator micro-circuits (⊕/⊗/⊙/σ/skip-arc/sg/×L), 5 domain data glyphs, loss calipers -->
  <g id="layer_03_illustrations">...</g>

  <!-- 4. Orthogonal / smooth Bezier edges (keep data-edge-id, data-source, data-target) -->
  <g id="layer_04_connectors">
    <path id="edge_e1" class="overview-edge" data-edge-id="e1" data-source="mod_1" data-target="mod_2"
          d="M 148.0 83.0 L 168.0 83.0" fill="none" stroke="#2D3748" stroke-width="0.75" marker-end="url(#hero-arrow)"/>
  </g>

  <!-- 5. Live editable <text> titles, operator symbols, tensor shapes & vector math (zero <foreignObject>!) -->
  <g id="layer_05_typography_and_math">...</g>

  <!-- 6. 8pt Bold lowercase panel labels (a, b, c), C1..CK claim corner badges & frameless micro-legend -->
  <g id="layer_06_panel_annotations">...</g>
</svg>
```

---

## 3. Common Surgical SVG Refinements & `render-svg` Synchronization CLI

- **Widen a crowded focal module & shift downstream neighbor**: Edit `<rect x="..." width="...">` inside `<g data-module-id="...">` in `layer_02_containers`, adjust internal operator node `cx`/`x` in `layer_03_illustrations` & `layer_05_typography_and_math`, and update the connector `<path d="...">` endpoint in `layer_04_connectors`.
- **Add deeper white-box method detail (`REVISE_DETAIL`)**: Insert parallel branch `<path>` tracks, `<circle>` operator nodes (`⊕`, `⊗`, `⊙`, `σ`), cubic-bezier residual skip arcs (`d="M x0 y0 C ..."`), segmented `[M]` masked token strips, or `<── L_loss ──>` supervision brackets into `layer_03_illustrations` + `layer_05_typography_and_math`.
- **Synchronize 1:1 `.pdf` + `600 DPI .png` + `*_gray.png` & verify static gate**:

```bash
python "<plugin-root>/skills/eureka-research-swarm/scripts/eureka_overview_composer.py" render-svg \
  --svg "work/overview/<T>/export/fig1_method_overview.svg" --json

node "<plugin-root>/hooks/research-ledger-cli.mjs" hero-viz-check --cwd "<dir>" --topic "<T>" --strict --json
```

### Hard Pure-SVG Invariants Checked by `hero-viz-check --strict`
1. **Zero `.drawio` files** anywhere under `work/overview/<T>/` (`HERO_DRAWIO_RETIRED_PURE_SVG`) or `work/figures/<T>/` (`FLOWCHART_RESERVED_FOR_HERO_OVERVIEW`).
2. **Zero `<foreignObject>`** and **`<path>` count `<= 1,200`** (`<= 120` per `<symbol>`), keeping 100% of labels as live selectable `<text>`.
3. **Zero sibling AABB overlap** within each zone (`render-svg` auto-refreshes `data-bbox` from live `<rect>`/`<polygon>` coordinates).
4. **Non-empty `layer_03_illustrations`** with authentic white-box operator circuits or data glyphs (`HERO_HOLLOW_SCHEMATIC_DETAIL`).

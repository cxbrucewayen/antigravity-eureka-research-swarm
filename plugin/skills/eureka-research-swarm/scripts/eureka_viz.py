#!/usr/bin/env python3
"""Eureka Research Swarm v3.0 — Springer Nature 1:1 Scientific Visualization Engine.

Implements Domain A (`Eureka-Nature-Baseline`) from `DESIGN.md` and `docs/specs/eureka-v30-arch.md` §2.4:
  - Physical 1:1 Nature canvases (89 / 120 / 183 mm, height <= 170 mm, layout='constrained')
  - Zero Type 3 fonts (`pdf.fonttype=42`, `ps.fonttype=42`) & editable SVG `<text>` (`svg.fonttype='none'`)
  - 7 pure `Axes` plotting primitives (`plot_evolution`, `plot_ablation`, `plot_pareto`,
    `plot_slices`, `plot_heatmap`, `plot_ecdf`, `plot_landscape3d`)
  - ITU-R BT.709 grayscale preview generator (`write_grayscale_preview`) with pure-stdlib zlib PNG fallback
  - 3-tier headless concept/architecture vector exporter (`discover_drawio_cli`, `export_architecture_diagram`)
"""
from __future__ import annotations

import argparse
import html
import json
import math
import os
import pathlib
import re
import secrets
import shutil
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path
from typing import Any

MM: float = 1.0 / 25.4
NATURE_WIDTHS_MM: dict[str, float] = {
    "single": 89.0,
    "1.5col": 120.0,
    "double": 183.0,
}
MAX_HEIGHT_MM: float = 170.0

OKABE_ITO_TRIPLE_CYCLE: list[dict[str, object]] = [
    {"name": "blue",           "color": "#0072B2", "linestyle": "-",                           "marker": "o", "lw": 1.05, "ms": 3.0},
    {"name": "vermillion",     "color": "#D55E00", "linestyle": "--",                          "marker": "s", "lw": 0.90, "ms": 2.8},
    {"name": "bluish_green",   "color": "#009E73", "linestyle": "-.",                          "marker": "^", "lw": 0.85, "ms": 3.1},
    {"name": "orange",         "color": "#E69F00", "linestyle": ":",                           "marker": "D", "lw": 0.90, "ms": 2.7},
    {"name": "reddish_purple", "color": "#CC79A7", "linestyle": (0, (6.0, 2.0)),               "marker": "v", "lw": 0.85, "ms": 3.1},
    {"name": "sky_blue",       "color": "#56B4E9", "linestyle": (0, (2.4, 1.4)),               "marker": "o", "lw": 0.85, "ms": 3.0, "mfc": "#FFFFFF"},
    {"name": "black",          "color": "#000000", "linestyle": (0, (4, 1.4, 1, 1.4, 1, 1.4)), "marker": "x", "lw": 0.75, "ms": 3.2},
    {"name": "yellow_guarded", "color": "#F0E442", "linestyle": "-",                           "marker": "p", "lw": 0.90, "ms": 3.4, "mec": "#333333", "mew": 0.65},
]

PUBLICATION_PALETTES: dict[str, dict[str, Any]] = {
    "npg-vibrant-nature": {
        "id": "npg-vibrant-nature",
        "source": "Nature Publishing Group (NPG nrc)",
        "ours_primary": "#E64B35",
        "ours_secondary": "#3C5488",
        "best_sota": "#00A087",
        "baselines": ["#4DBBD5", "#F39B7F", "#B8C4D4", "#8491B4"],
        "negative": "#C0392B",
        "domains": ("ai-ml", "multimodal", "cv", "nlp", "general"),
        "chart_tags": ("comparison", "multi-panel", "bar", "scatter", "general"),
    },
    "nature-emerald-plum": {
        "id": "nature-emerald-plum",
        "source": "Nature MatterGen",
        "ours_primary": "#2E8B7E",
        "ours_secondary": "#6D5B97",
        "best_sota": "#C89B54",
        "baselines": ["#94969B", "#B8BAC0", "#D9DBE0"],
        "negative": "#A84A52",
        "domains": ("ai-ml", "sci-ml", "generative", "bio", "general"),
        "chart_tags": ("distribution", "raincloud", "scaling", "density", "general"),
    },
    "aaas-prussian-crimson": {
        "id": "aaas-prussian-crimson",
        "source": "Science / AAAS",
        "ours_primary": "#283D70",
        "ours_secondary": "#266D53",
        "best_sota": "#B03A3A",
        "baselines": ["#7D848C", "#A8AFB7", "#D3D7DC"],
        "negative": "#B86135",
        "domains": ("theory-alg", "ai-ml", "llm", "general"),
        "chart_tags": ("pareto", "forest", "trajectory", "evolution", "general"),
    },
    "nejm-terracotta-steel": {
        "id": "nejm-terracotta-steel",
        "source": "NEJM Clinical Empirical",
        "ours_primary": "#B2402D",
        "ours_secondary": "#1F6391",
        "best_sota": "#3B7A57",
        "baselines": ["#C28B46", "#99938A", "#B8B3AA", "#CFCBC3"],
        "negative": "#7A4E78",
        "domains": ("sec-privacy", "med-ai", "ai-ml", "general"),
        "chart_tags": ("ablation", "forest", "slopegraph", "robustness", "general"),
    },
    "lancet-royal-burgundy": {
        "id": "lancet-royal-burgundy",
        "source": "The Lancet",
        "ours_primary": "#00468B",
        "ours_secondary": "#197B8D",
        "best_sota": "#9E2A3B",
        "baselines": ["#7F8C93", "#A9B3B8", "#D4DADD"],
        "negative": "#C96A50",
        "domains": ("sec-privacy", "systems-net", "theory-alg", "general"),
        "chart_tags": ("ecdf", "tail-latency", "calibration", "survival"),
    },
    "jama-charcoal-amber": {
        "id": "jama-charcoal-amber",
        "source": "JAMA Architectural Slate",
        "ours_primary": "#374E55",
        "ours_secondary": "#C87D32",
        "best_sota": "#2E7D8B",
        "baselines": ["#799E89", "#9C9589", "#B7B1A6", "#CFCAC0"],
        "negative": "#A84846",
        "domains": ("systems-net", "hci-vis", "db", "arch"),
        "chart_tags": ("breakdown", "latency", "basin", "throughput", "general"),
    },
    "cell-nordic-fjord": {
        "id": "cell-nordic-fjord",
        "source": "Cell / Nature Methods",
        "ours_primary": "#1D4E6B",
        "ours_secondary": "#B88E44",
        "best_sota": "#7D5A7A",
        "baselines": ["#6A8E7F", "#9AA4AB", "#B6BEC4", "#CFD5D9"],
        "negative": "#B8533E",
        "domains": ("ai-ml", "bio", "hci-vis", "general"),
        "chart_tags": ("heatmap", "manifold", "profile", "multi-panel"),
    },
    "ieee-monochrome-cobalt": {
        "id": "ieee-monochrome-cobalt",
        "source": "OSDI / SOSP / IEEE TPAMI",
        "ours_primary": "#1B4F9C",
        "ours_secondary": "#1F242D",
        "best_sota": "#A66332",
        "baselines": ["#6B7280", "#9CA3AF", "#D1D5DB"],
        "negative": "#9E3B33",
        "domains": ("systems-net", "os", "compiler", "db", "sec-privacy"),
        "chart_tags": ("scaling", "throughput", "relative-gain", "bw-high-contrast"),
    },
}

_ACTIVE_PALETTE_ID: str = "npg-vibrant-nature"


def get_publication_palette(palette_id: str | None = None) -> dict[str, Any]:
    """Return a publication palette spec by ID (or 'okabe-classic' legacy cycle)."""
    pid = str(palette_id or _ACTIVE_PALETTE_ID or "npg-vibrant-nature").strip().lower()
    if pid in {"okabe", "okabe-ito", "okabe-classic"}:
        return {
            "id": "okabe-classic",
            "source": "Okabe-Ito Legacy",
            "ours_primary": "#0072B2",
            "ours_secondary": "#009E73",
            "best_sota": "#D55E00",
            "baselines": ["#7F8C93", "#A9B3B8", "#D4DADD"],
            "negative": "#D55E00",
            "domains": ("general",),
            "chart_tags": ("general",),
        }
    if pid not in PUBLICATION_PALETTES:
        raise ValueError(
            f"Unknown publication palette {palette_id!r}. "
            f"Expected one of {tuple(PUBLICATION_PALETTES.keys())} or 'okabe-classic'."
        )
    return dict(PUBLICATION_PALETTES[pid])


def select_publication_palette(
    *,
    cs_domain: str = "",
    chart_profile: str = "",
    contract_path: str | Path | None = None,
    palette_id: str | None = None,
    persist_to_contract: bool = True,
) -> dict[str, Any]:
    """Suitability-filter the 8 non-AI publication palettes, draw 1 via OS entropy, and lock per paper."""
    global _ACTIVE_PALETTE_ID
    if palette_id and str(palette_id).strip() and str(palette_id).strip().lower() != "auto":
        chosen = get_publication_palette(str(palette_id).strip())
        _ACTIVE_PALETTE_ID = chosen["id"]
        return chosen

    cpath = Path(contract_path) if contract_path else None
    contract_obj: dict[str, Any] | None = None
    if cpath and cpath.is_file():
        try:
            loaded = json.loads(cpath.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                contract_obj = loaded
                locked = str(loaded.get("paletteId") or loaded.get("palette_id") or "").strip().lower()
                if locked in PUBLICATION_PALETTES:
                    _ACTIVE_PALETTE_ID = locked
                    return dict(PUBLICATION_PALETTES[locked])
        except Exception:
            contract_obj = None

    dom_tok = str(cs_domain or (contract_obj or {}).get("csDomain") or "").strip().lower()
    prof_tok = str(chart_profile or "").strip().lower()
    scored: list[tuple[int, str]] = []
    for pid, spec in PUBLICATION_PALETTES.items():
        score = 1
        if dom_tok:
            for d in spec["domains"]:
                if d != "general" and (d in dom_tok or dom_tok in d):
                    score += 3
            if "general" in spec["domains"]:
                score += 1
        if prof_tok:
            for t in spec["chart_tags"]:
                if t != "general" and (t in prof_tok or prof_tok in t):
                    score += 2
        scored.append((score, pid))

    scored.sort(key=lambda item: item[0], reverse=True)
    top_score = scored[0][0]
    pool = [pid for sc, pid in scored if sc >= max(1, top_score - 2)][:5]
    if len(pool) < 3:
        pool = [pid for _, pid in scored[:4]]
    picked_id = secrets.choice(pool)
    _ACTIVE_PALETTE_ID = picked_id

    if persist_to_contract and cpath and isinstance(contract_obj, dict):
        try:
            contract_obj["paletteId"] = picked_id
            tmp = cpath.with_suffix(cpath.suffix + ".tmp")
            tmp.write_text(json.dumps(contract_obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            os.replace(tmp, cpath)
        except Exception:
            pass

    out = dict(PUBLICATION_PALETTES[picked_id])
    out["candidatePool"] = pool
    return out


def _palette_series_colors(palette_id: str | None = None) -> list[str]:
    pal = get_publication_palette(palette_id)
    if pal["id"] == "okabe-classic":
        return [str(item["color"]) for item in OKABE_ITO_TRIPLE_CYCLE]
    return [
        pal["ours_primary"],
        pal["best_sota"],
        pal["ours_secondary"],
        *list(pal["baselines"]),
        pal["negative"],
    ]

DIAGRAM_SEMANTIC_PALETTES: dict[str, dict[str, str]] = {
    "novel_operator":   {"fill": "#FFE6CC", "stroke": "#D79B00", "text": "#333333"},
    "backbone_block":   {"fill": "#DAE8FC", "stroke": "#6C8EBF", "text": "#333333"},
    "verified_stream":  {"fill": "#D5E8D4", "stroke": "#82B366", "text": "#333333"},
    "output_head":      {"fill": "#E1D5E7", "stroke": "#9673A6", "text": "#333333"},
    "input_embedding":  {"fill": "#F8CECC", "stroke": "#B85450", "text": "#333333"},
    "lightweight_gate": {"fill": "#FFF2CC", "stroke": "#D6B656", "text": "#333333"},
    "repeat_container": {"fill": "#F5F5F5", "stroke": "#999999", "text": "#333333"},
}

DRAWIO_RESERVED_JS_PROTOTYPE_IDS: frozenset[str] = frozenset({
    "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__", "__proto__",
    "concat", "constructor", "hasOwnProperty", "isPrototypeOf", "length", "name",
    "propertyIsEnumerable", "prototype", "toLocaleString", "toString", "valueOf",
})

_FORBIDDEN_COLORMAPS: frozenset[str] = frozenset({
    "j" + "et",
    "j" + "et_r",
    "rain" + "bow",
    "rain" + "bow_r",
    "h" + "sv",
    "h" + "sv_r",
    "gist_rain" + "bow",
    "gist_rain" + "bow_r",
    "nipy_spectral",
    "nipy_spectral_r",
})

# Constructed via character classes without literal personal paths
_PERSONAL_PATH_RE = re.compile(
    r"(?:[A-Za-z]:(?:\\\\|\\|/)(?:Users|Program\s*Files(?:\s*\(x86\))?)(?:\\\\|\\|/)[A-Za-z0-9._-]+|"
    r"/(?:Users|home)/[A-Za-z0-9._-]+/)"
)

_IN_FIGURE_TITLE_TEXT_RE = re.compile(r"^\s*(?:Figure|Fig\.)\s*\d+\s*[:.|—-]", re.IGNORECASE)
_PAREN_PANEL_LABEL_RE = re.compile(r"^\s*\([a-zA-Z]\)\s*$")

STYLE_FILE_PATH: Path = Path(__file__).resolve().parent / "styles" / "eureka-nature.mplstyle"
SANS_FONT_STACK_SVG: str = "Helvetica, Arial, 'Liberation Sans', 'DejaVu Sans', sans-serif"


def _load_mpl() -> tuple[Any, Any, Any]:
    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") == "1":
        raise RuntimeError("Matplotlib disabled by EUREKA_DISABLE_MATPLOTLIB=1")
    import matplotlib as mpl
    if not os.environ.get("MPLBACKEND"):
        try:
            mpl.use("Agg")
        except Exception:
            pass
    import matplotlib.pyplot as plt
    import numpy as np
    return mpl, plt, np


def _guard_no_title_kwargs(kwargs: dict[str, Any]) -> None:
    for banned in ("title", "suptitle", "figure_title", "in_figure_title"):
        if banned in kwargs and kwargs[banned] not in (None, ""):
            raise ValueError(
                f"IN_FIGURE_TITLE_FORBIDDEN: '{banned}' is banned in Eureka-Nature-Baseline; "
                "write figure titles exclusively in figure-manifest.json caption."
            )


def _guard_colormap(cmap_name: Any) -> str:
    name = str(cmap_name or "viridis").strip()
    if name.lower() in _FORBIDDEN_COLORMAPS:
        raise ValueError(
            f"FORBIDDEN_COLORMAP_OR_PALETTE: colormap '{name}' is prohibited by Eureka-Nature-Baseline "
            "(causes perceptual false boundaries and CVD/grayscale collapse). Use 'viridis', 'cividis', or 'RdBu_r'."
        )
    return name


def _cycle_spec(index: int, overrides: dict[str, Any] | None = None, *, palette: str | None = None) -> dict[str, Any]:
    base = dict(OKABE_ITO_TRIPLE_CYCLE[index % len(OKABE_ITO_TRIPLE_CYCLE)])
    colors = _palette_series_colors(palette)
    if colors:
        base["color"] = colors[index % len(colors)]
        if index == 0:
            base["lw"] = 1.20
            base["ms"] = 3.2
        elif index >= 3:
            base["lw"] = 0.80
    if overrides:
        for k in ("color", "linestyle", "marker", "lw", "ms", "mfc", "mec", "mew"):
            if overrides.get(k) is not None:
                base[k] = overrides[k]
    return base


def apply_nature_style(style: str = "nature", *, palette: str | None = None) -> dict[str, object]:
    """Activate Eureka-Nature-Baseline rcParams without external TeX dependencies."""
    global _ACTIVE_PALETTE_ID
    norm = str(style or "nature").strip().lower()
    if norm not in {"nature", "eureka-nature", "eureka-nature-baseline"}:
        raise ValueError(f"Unsupported style preset: {style!r}. Supported: 'nature'.")
    if palette and str(palette).strip():
        pal_obj = get_publication_palette(str(palette).strip())
        _ACTIVE_PALETTE_ID = pal_obj["id"]
    mpl, plt, _ = _load_mpl()
    from cycler import cycler
    if STYLE_FILE_PATH.is_file():
        plt.style.use(str(STYLE_FILE_PATH))
    series_colors = _palette_series_colors(_ACTIVE_PALETTE_ID)
    lstyles = ["-", "--", "-.", ":", "-", "--", "-.", "-"][: len(series_colors)]
    while len(lstyles) < len(series_colors):
        lstyles.append("-")
    enforced: dict[str, object] = {
        "text.usetex": False,
        "font.family": "sans-serif",
        "font.sans-serif": ["Helvetica", "Arial", "Liberation Sans", "DejaVu Sans"],
        "mathtext.fontset": "dejavusans",
        "font.size": 6.5,
        "axes.labelsize": 7.0,
        "axes.titlesize": 6.5,
        "xtick.labelsize": 6.0,
        "ytick.labelsize": 6.0,
        "legend.fontsize": 6.0,
        "axes.spines.top": False,
        "axes.spines.right": False,
        "axes.edgecolor": "#222222",
        "axes.linewidth": 0.55,
        "axes.grid": False,
        "xtick.direction": "out",
        "ytick.direction": "out",
        "xtick.major.size": 2.5,
        "ytick.major.size": 2.5,
        "xtick.major.width": 0.55,
        "ytick.major.width": 0.55,
        "lines.linewidth": 1.05,
        "lines.markersize": 3.0,
        "patch.linewidth": 0.0,
        "patch.edgecolor": "none",
        "axes.prop_cycle": cycler("color", series_colors) + cycler("linestyle", lstyles),
        "legend.frameon": False,
        "legend.numpoints": 1,
        "axes.formatter.useoffset": False,
        "pdf.fonttype": 42,
        "ps.fonttype": 42,
        "svg.fonttype": "none",
        "savefig.dpi": 600,
    }
    mpl.rcParams.update(enforced)
    return dict(enforced)


def _resolve_width_mm(width: str | float) -> float:
    if isinstance(width, str):
        key = width.strip().lower()
        if key not in NATURE_WIDTHS_MM:
            raise ValueError(
                f"CANVAS_DIMENSION_OUT_OF_RANGE: unknown width preset {width!r}. "
                f"Expected one of {tuple(NATURE_WIDTHS_MM.keys())} or explicit mm float."
            )
        return NATURE_WIDTHS_MM[key]
    if isinstance(width, (int, float)) and not isinstance(width, bool):
        w_mm = float(width)
        if not math.isfinite(w_mm) or w_mm < 40.0 or w_mm > 184.5:
            raise ValueError(
                f"CANVAS_DIMENSION_OUT_OF_RANGE: width {w_mm} mm outside Nature print range [40.0, 183.0] mm."
            )
        return w_mm
    raise ValueError(f"Invalid width specification: {width!r}")


def _default_height_mm(width_mm: float, nrows: int, ncols: int) -> float:
    if nrows == 1 and ncols == 1:
        if width_mm <= 95.0:
            return 60.0
        if width_mm <= 130.0:
            return 72.4
        return 68.0
    if nrows == 1 and ncols == 2:
        return 67.3 if width_mm >= 170.0 else 58.0
    if nrows == 1 and ncols >= 3:
        return 57.2
    panel_w = width_mm / max(1, ncols)
    est = nrows * panel_w * 0.72 + (nrows - 1) * 6.0
    return min(MAX_HEIGHT_MM, max(48.0, round(est, 2)))


def create_figure(
    width: str | float = "single",
    height_mm: float | None = None,
    nrows: int = 1,
    ncols: int = 1,
    *,
    style: str = "nature",
    sharex: bool | str = False,
    sharey: bool | str = False,
    **subplot_kw: Any,
) -> tuple[Any, Any]:
    """Create a 1:1 physical print-dimension Matplotlib Figure with constrained layout."""
    if nrows < 1 or ncols < 1:
        raise ValueError(f"nrows and ncols must be >= 1, got ({nrows}, {ncols})")
    width_mm = _resolve_width_mm(width)
    if height_mm is None:
        h_mm = _default_height_mm(width_mm, nrows, ncols)
    else:
        h_mm = float(height_mm)
        if not math.isfinite(h_mm) or h_mm <= 0.0 or h_mm > MAX_HEIGHT_MM:
            raise ValueError(
                f"CANVAS_DIMENSION_OUT_OF_RANGE: height_mm={height_mm} violates Nature depth (0, {MAX_HEIGHT_MM}] mm."
            )
    apply_nature_style(style)
    _, plt, _ = _load_mpl()
    kw = dict(subplot_kw)
    layout = kw.pop("layout", "constrained")
    fig, axes = plt.subplots(
        nrows=nrows,
        ncols=ncols,
        figsize=(width_mm * MM, h_mm * MM),
        layout=layout,
        sharex=sharex,
        sharey=sharey,
        **kw,
    )
    return fig, axes


def add_panel_label(
    ax: Any,
    label: str,
    *,
    dx_pt: float = -10.0,
    dy_pt: float = 6.0,
    style: str = "nature",
) -> Any:
    """Render an 8 pt Bold Upright lowercase panel label ('a', 'b', 'c') anchored top-left outside."""
    raw = str(label or "").strip()
    cleaned = re.sub(r"^[\(\[\s]+|[\)\]\.\s]+$", "", raw)
    if not cleaned or not re.fullmatch(r"[A-Za-z][A-Za-z0-9]{0,2}", cleaned):
        raise ValueError(f"PANEL_LABEL_VIOLATION: invalid panel label {label!r}")
    norm_style = str(style or "nature").strip().lower()
    final_label = cleaned.lower() if norm_style in {"nature", "eureka-nature", "eureka-nature-baseline"} else cleaned
    txt = ax.annotate(
        final_label,
        xy=(0.0, 1.0),
        xycoords="axes fraction",
        xytext=(float(dx_pt), float(dy_pt)),
        textcoords="offset points",
        ha="right",
        va="bottom",
        fontsize=8.0,
        fontweight="bold",
        fontstyle="normal",
        color="#111111",
        annotation_clip=False,
    )
    return txt


def style_axes(
    ax: Any,
    *,
    xlabel: str | None = None,
    ylabel: str | None = None,
    despine: bool = True,
    log_x: bool = False,
    log_y: bool = False,
    zero_bottom: bool = False,
    max_xticks: int = 6,
    max_yticks: int = 5,
    facet_tag: str | None = None,
) -> Any:
    """Apply Eureka-Nature-Baseline open L-spines, outward ticks, no-offset formatters, and labels."""
    from matplotlib.ticker import LogLocator, MaxNLocator, NullFormatter, ScalarFormatter

    if facet_tag is not None:
        tag = str(facet_tag).strip()
        if tag:
            if _IN_FIGURE_TITLE_TEXT_RE.match(tag) or len(tag) > 42 or len(tag.split()) > 6:
                raise ValueError(
                    f"IN_FIGURE_TITLE_FORBIDDEN: facet_tag {tag!r} looks like a full sentence/title; "
                    "only concise condition tokens (<= 6 words, <= 42 chars, e.g. 'WikiText-103') are permitted."
                )
            ax.text(
                0.5,
                1.02,
                tag,
                transform=ax.transAxes,
                ha="center",
                va="bottom",
                fontsize=6.5,
                fontweight="normal",
                color="#222222",
            )

    if hasattr(ax, "spines"):
        if despine:
            if "top" in ax.spines:
                ax.spines["top"].set_visible(False)
            if "right" in ax.spines:
                ax.spines["right"].set_visible(False)
            for side in ("left", "bottom"):
                if side in ax.spines:
                    ax.spines[side].set_visible(True)
                    ax.spines[side].set_linewidth(0.55)
                    ax.spines[side].set_color("#222222")
        else:
            for side in ("top", "right", "left", "bottom"):
                if side in ax.spines:
                    ax.spines[side].set_visible(True)
                    ax.spines[side].set_linewidth(0.50)
                    ax.spines[side].set_color("#222222")

    ax.tick_params(
        axis="both",
        which="major",
        direction="out",
        length=2.5,
        width=0.55,
        colors="#222222",
        labelsize=6.0,
        top=False,
        right=False,
    )

    if log_x:
        ax.set_xscale("log")
        ax.xaxis.set_major_locator(LogLocator(base=10.0))
        ax.xaxis.set_minor_locator(LogLocator(base=10.0, subs=tuple(range(2, 10)), numticks=12))
        ax.xaxis.set_minor_formatter(NullFormatter())
        ax.tick_params(axis="x", which="minor", direction="out", length=1.5, width=0.45, top=False)
    else:
        if type(ax.xaxis.get_major_locator()).__name__ == "AutoLocator":
            ax.xaxis.set_major_locator(MaxNLocator(nbins=max_xticks))
        if type(ax.xaxis.get_major_formatter()).__name__ == "ScalarFormatter":
            sfx = ScalarFormatter(useMathText=True)
            sfx.set_useOffset(False)
            sfx.set_powerlimits((-3, 4))
            ax.xaxis.set_major_formatter(sfx)

    if log_y:
        ax.set_yscale("log")
        ax.yaxis.set_major_locator(LogLocator(base=10.0))
        ax.yaxis.set_minor_locator(LogLocator(base=10.0, subs=tuple(range(2, 10)), numticks=12))
        ax.yaxis.set_minor_formatter(NullFormatter())
        ax.tick_params(axis="y", which="minor", direction="out", length=1.5, width=0.45, right=False)
    else:
        if type(ax.yaxis.get_major_locator()).__name__ == "AutoLocator":
            ax.yaxis.set_major_locator(MaxNLocator(nbins=max_yticks))
        if type(ax.yaxis.get_major_formatter()).__name__ == "ScalarFormatter":
            sfy = ScalarFormatter(useMathText=True)
            sfy.set_useOffset(False)
            sfy.set_powerlimits((-3, 4))
            ax.yaxis.set_major_formatter(sfy)

    if zero_bottom and not log_y:
        lo, hi = ax.get_ylim()
        if lo > 0.0:
            ax.set_ylim(bottom=0.0, top=hi * 1.05 if hi > 0 else 1.0)
        elif lo < 0.0:
            ax.axhline(0.0, color="#222222", linewidth=0.50, zorder=1)

    if xlabel is not None:
        ax.set_xlabel(str(xlabel), fontsize=7.0, fontweight="normal", color="#222222")
    if ylabel is not None:
        ax.set_ylabel(str(ylabel), fontsize=7.0, fontweight="normal", color="#222222")

    return ax


def _apply_panel_contract_axes(ax: Any, contract: dict[str, Any] | None, *, is_bar: bool = False) -> None:
    if not isinstance(contract, dict):
        return
    x_cfg = contract.get("x") if isinstance(contract.get("x"), dict) else {}
    y_cfg = contract.get("y") if isinstance(contract.get("y"), dict) else {}
    if isinstance(x_cfg.get("limits"), (list, tuple)) and len(x_cfg["limits"]) == 2:
        ax.set_xlim(float(x_cfg["limits"][0]), float(x_cfg["limits"][1]))
    if isinstance(x_cfg.get("major_ticks"), (list, tuple)) and len(x_cfg["major_ticks"]) > 0:
        ax.set_xticks([float(t) for t in x_cfg["major_ticks"]])
    if isinstance(y_cfg.get("limits"), (list, tuple)) and len(y_cfg["limits"]) == 2:
        ylo, yhi = float(y_cfg["limits"][0]), float(y_cfg["limits"][1])
        if is_bar and ylo > 0.0 and not contract.get("scale_exception"):
            raise ValueError(
                f"BAR_AXIS_TRUNCATION_FORBIDDEN: bar panel contract sets y.limits[0]={ylo} > 0 without scale_exception."
            )
        ax.set_ylim(ylo, yhi)
    if isinstance(y_cfg.get("major_ticks"), (list, tuple)) and len(y_cfg["major_ticks"]) > 0:
        ax.set_yticks([float(t) for t in y_cfg["major_ticks"]])


def _overlay_small_sample_scatter(
    ax: Any,
    x_center: float,
    runs: list[float] | tuple[float, ...],
    bar_width: float,
    *,
    seed_offset: int = 0,
) -> bool:
    """Overlay deterministic jittered points when 3 <= n <= 15 (Nature Methods nmeth.2837)."""
    clean = [float(v) for v in runs if isinstance(v, (int, float)) and math.isfinite(float(v))]
    n = len(clean)
    if n < 3 or n > 15:
        return False
    max_jitter = 0.11 * float(bar_width)
    xs = []
    for i in range(n):
        # Deterministic golden-ratio quasi-uniform spread in [-1, 1]
        phase = ((i + 1 + seed_offset * 7) * 0.618033988749895) % 1.0
        jitter = (2.0 * phase - 1.0) * max_jitter
        xs.append(x_center + jitter)
    ax.scatter(
        xs,
        clean,
        s=2.5 ** 2,
        facecolors="#FFFFFF",
        edgecolors="#111111",
        linewidths=0.50,
        alpha=0.88,
        zorder=4,
        label="_nolegend_",
    )
    return True


# ==============================================================================
# 7 Pure `Axes` Scientific Plotting Primitives (`def plot_*(ax, ...) -> Axes`)
# ==============================================================================


def plot_evolution(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 1: Multi-round evolution & convergence trajectory with ±1 SD ribbon & protocol breaks."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()
    from matplotlib.ticker import MaxNLocator

    encoding_map = (contract or {}).get("encoding") if isinstance(contract, dict) else None
    metric_key = str(data.get("primaryMetricKey") or "Primary metric")
    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Evolution round (round)"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or (
        f"{metric_key} (score)" if "(" not in metric_key else metric_key
    )
    log_y = bool(kwargs.get("log_y", data.get("log_y", False)))

    has_any_data = False
    x_tick_labels: list[tuple[float, str]] = []

    if isinstance(data.get("series"), list) and data["series"]:
        for si, s in enumerate(data["series"]):
            name = str(s.get("name") or f"Series {si + 1}")
            ys = [float(v) for v in (s.get("y") or s.get("values") or [])]
            if not ys:
                continue
            has_any_data = True
            raw_x = s.get("x")
            xs = [float(v) for v in raw_x] if isinstance(raw_x, list) and len(raw_x) == len(ys) else list(range(len(ys)))
            ovr = encoding_map.get(name) if isinstance(encoding_map, dict) else None
            spec = _cycle_spec(si, ovr if isinstance(ovr, dict) else None)
            y_arr = np.asarray(ys, dtype=float)
            x_arr = np.asarray(xs, dtype=float)
            if log_y and np.any(y_arr <= 0):
                raise ValueError("Logarithmic Y-axis requested for non-positive evolution trajectory values.")
            ax.plot(
                x_arr,
                y_arr,
                color=spec["color"],
                linestyle=spec["linestyle"],
                marker=spec["marker"],
                linewidth=spec["lw"],
                markersize=spec["ms"],
                markerfacecolor=spec.get("mfc", spec["color"]),
                markeredgecolor=spec.get("mec", spec["color"]),
                markeredgewidth=spec.get("mew", 0.55),
                label=name,
                zorder=3,
            )
            stds_raw = s.get("std") or s.get("stds")
            if isinstance(stds_raw, list) and len(stds_raw) == len(ys):
                sd_arr = np.asarray([max(0.0, float(v or 0.0)) for v in stds_raw], dtype=float)
                if np.any(sd_arr > 0.0):
                    lo = np.maximum(1e-9, y_arr - sd_arr) if log_y else (y_arr - sd_arr)
                    hi = y_arr + sd_arr
                    ax.fill_between(x_arr, lo, hi, color=spec["color"], alpha=0.18, linewidth=0.0, zorder=2)
    else:
        groups = data.get("groups") or []
        if not groups and isinstance(data.get("points"), list) and data["points"]:
            groups = [{"groupId": "g1", "points": data["points"]}]
        idx = 0
        spec = _cycle_spec(0, (encoding_map or {}).get("Ours") if isinstance(encoding_map, dict) else None)
        labeled_main = False
        best_pt: tuple[float, float] | None = None
        higher_better = bool(data.get("higherIsBetter", True))

        for gi, grp in enumerate(groups):
            gpts = [p for p in (grp.get("points") or []) if isinstance(p.get("primaryMetric"), (int, float))]
            if not gpts:
                continue
            has_any_data = True
            if gi > 0 and idx > 0:
                ax.axvline(
                    idx - 0.5,
                    color="#8C8C94",
                    linestyle=(0, (3.0, 2.0)),
                    linewidth=0.60,
                    zorder=1,
                    label="Protocol revision" if gi == 1 else "_nolegend_",
                )
            xs = np.arange(idx, idx + len(gpts), dtype=float)
            ys = np.asarray([float(p["primaryMetric"]) for p in gpts], dtype=float)
            sds = np.asarray([max(0.0, abs(float(p.get("std") or 0.0))) for p in gpts], dtype=float)
            if log_y and np.any(ys <= 0):
                raise ValueError("Logarithmic Y-axis requested for non-positive evolution trajectory values.")

            ax.plot(
                xs,
                ys,
                color=spec["color"],
                linestyle=spec["linestyle"],
                marker=spec["marker"],
                linewidth=spec["lw"],
                markersize=spec["ms"],
                label=str(data.get("seriesLabel") or "Ours") if not labeled_main else "_nolegend_",
                zorder=3,
            )
            labeled_main = True
            if np.any(sds > 0.0):
                lo = np.maximum(1e-9, ys - sds) if log_y else (ys - sds)
                ax.fill_between(xs, lo, ys + sds, color=spec["color"], alpha=0.18, linewidth=0.0, zorder=2)
                ax.errorbar(
                    xs,
                    ys,
                    yerr=sds,
                    fmt="none",
                    ecolor=spec["color"],
                    elinewidth=0.55,
                    capsize=1.8,
                    capthick=0.55,
                    zorder=3,
                )
            for off, p in enumerate(gpts):
                lbl = str(p.get("roundId") or f"r{int(p.get('round', idx + off + 1)):02d}")
                x_tick_labels.append((float(idx + off), lbl))
                val = float(p["primaryMetric"])
                if best_pt is None or (val > best_pt[1] if higher_better else val < best_pt[1]):
                    best_pt = (float(idx + off), val)
            idx += len(gpts)

        if best_pt is not None and idx >= 2:
            ax.scatter(
                [best_pt[0]],
                [best_pt[1]],
                s=5.2 ** 2,
                facecolors="none",
                edgecolors=spec["color"],
                linewidths=0.65,
                zorder=4,
                label="_nolegend_",
            )

    for brk in data.get("protocolBreaks") or []:
        if isinstance(brk, (int, float)):
            ax.axvline(float(brk), color="#8C8C94", linestyle=(0, (3.0, 2.0)), linewidth=0.60, zorder=1)

    sota = data.get("bestOpenSota")
    if isinstance(sota, (int, float)) and math.isfinite(float(sota)):
        ax.axhline(
            float(sota),
            color="#D55E00",
            linestyle="--",
            linewidth=0.60,
            zorder=2,
            label="Open-source SOTA",
        )
    m0 = data.get("m0Baseline")
    if isinstance(m0, (int, float)) and math.isfinite(float(m0)):
        ax.axhline(
            float(m0),
            color="#000000",
            linestyle="-.",
            linewidth=0.60,
            zorder=1,
            label="R0 baseline",
        )

    if x_tick_labels and len(x_tick_labels) <= 12:
        ax.set_xticks([t[0] for t in x_tick_labels])
        ax.set_xticklabels([t[1] for t in x_tick_labels])
    elif has_any_data:
        ax.xaxis.set_major_locator(MaxNLocator(nbins=6, integer=True))

    style_axes(
        ax,
        xlabel=xlabel,
        ylabel=ylabel,
        despine=True,
        log_y=log_y,
        facet_tag=kwargs.get("facet_tag"),
    )
    _apply_panel_contract_axes(ax, contract, is_bar=False)

    handles, labels = ax.get_legend_handles_labels()
    if handles and kwargs.get("show_legend", True):
        ax.legend(loc=kwargs.get("legend_loc", "best"), frameon=False)
    return ax


def plot_ablation(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 2: Controlled single-variable ablation bar plot (bottom=0, Δ tags, 3<=n<=15 scatter)."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()

    if kwargs.get("bottom", 0.0) not in (0, 0.0, None):
        raise ValueError("BAR_AXIS_TRUNCATION_FORBIDDEN: ablation bar chart bottom must be 0.")
    ylim_req = kwargs.get("ylim") or data.get("ylim")
    if isinstance(ylim_req, (list, tuple)) and len(ylim_req) == 2 and float(ylim_req[0]) > 0.0:
        if not (isinstance(contract, dict) and contract.get("scale_exception")):
            raise ValueError(
                f"BAR_AXIS_TRUNCATION_FORBIDDEN: non-zero bar ylim={ylim_req} distorts relative magnitudes."
            )

    variants = data.get("variants")
    if not isinstance(variants, list):
        labels_in = data.get("labels") or []
        means_in = data.get("means") or data.get("values") or []
        stds_in = data.get("stds") or [0.0] * len(means_in)
        runs_in = data.get("runs") or [[] for _ in means_in]
        hi_set = set(data.get("highlight_indices") or [])
        variants = [
            {
                "name": str(labels_in[i]) if i < len(labels_in) else f"V{i}",
                "mean": float(means_in[i]),
                "std": float(stds_in[i]) if i < len(stds_in) and stds_in[i] is not None else 0.0,
                "runs": runs_in[i] if i < len(runs_in) and isinstance(runs_in[i], list) else [],
                "is_baseline": i == 0 and data.get("baseline") is None,
                "is_highlight": i in hi_set,
            }
            for i in range(len(means_in))
        ]

    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Ablation configuration"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or "Validation score (unit)"

    if not variants:
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, zero_bottom=True)
        return ax

    n_bars = len(variants)
    xs = np.arange(n_bars, dtype=float)
    bar_w = min(0.58, max(0.32, 2.4 / max(3, n_bars)))

    means: list[float] = []
    stds: list[float] = []
    for v in variants:
        runs = [float(r) for r in (v.get("runs") or []) if isinstance(r, (int, float))]
        m = float(v["mean"]) if isinstance(v.get("mean"), (int, float)) else (float(np.mean(runs)) if runs else 0.0)
        sd = float(v["std"]) if isinstance(v.get("std"), (int, float)) else (
            float(np.std(runs, ddof=1)) if len(runs) >= 2 else 0.0
        )
        means.append(m)
        stds.append(max(0.0, sd))

    baseline_raw = data.get("baseline")
    if isinstance(baseline_raw, (int, float)) and math.isfinite(float(baseline_raw)):
        baseline_val = float(baseline_raw)
    else:
        base_idx = next((i for i, v in enumerate(variants) if v.get("is_baseline")), 0)
        baseline_val = means[base_idx]

    pal = get_publication_palette(kwargs.get("palette") or data.get("palette"))
    fills: list[str] = []
    for i, v in enumerate(variants):
        is_base = bool(v.get("is_baseline"))
        is_hi = bool(v.get("is_highlight", not is_base))
        if is_base:
            fills.append(pal["ours_primary"])
        elif is_hi:
            delta = means[i] - baseline_val
            if delta < -1e-9:
                fills.append(pal["baselines"][min(i, len(pal["baselines"]) - 1)])
            else:
                fills.append(pal["best_sota"])
        else:
            fills.append(pal["baselines"][-1])

    bars = ax.bar(
        xs,
        means,
        width=bar_w,
        bottom=0.0,
        color=fills,
        edgecolor="none",
        linewidth=0.0,
        zorder=2,
    )
    if any(s > 0.0 for s in stds):
        ax.errorbar(
            xs,
            means,
            yerr=stds,
            fmt="none",
            ecolor="#222222",
            elinewidth=0.55,
            capsize=2.0,
            capthick=0.55,
            zorder=3,
        )

    top_peaks: list[float] = []
    for i, v in enumerate(variants):
        runs = v.get("runs") or []
        _overlay_small_sample_scatter(ax, float(xs[i]), runs, bar_w, seed_offset=i)
        r_max = max([float(r) for r in runs if isinstance(r, (int, float))], default=means[i])
        top_peaks.append(max(means[i] + stds[i], r_max, 0.0))

    ax.axhline(
        baseline_val,
        color="#222222",
        linestyle="--",
        linewidth=0.60,
        zorder=2,
        label="Full model baseline",
    )

    y_span = max(top_peaks + [abs(baseline_val), 1e-6])
    pad = 0.035 * y_span
    if kwargs.get("annotate_delta", True):
        for i, (bar, v) in enumerate(zip(bars, variants)):
            if v.get("is_baseline"):
                continue
            delta = means[i] - baseline_val
            delta_txt = f"{delta:+.1f}" if abs(delta) >= 0.1 else f"{delta:+.2g}"
            lbl_y = top_peaks[i] + pad
            if top_peaks[i] < baseline_val <= top_peaks[i] + 2.6 * pad:
                lbl_y = baseline_val + 0.45 * pad
            ax.text(
                float(xs[i]),
                lbl_y,
                delta_txt,
                ha="center",
                va="bottom",
                fontsize=5.8,
                color="#222222",
                bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.35, "alpha": 0.90},
                zorder=5,
            )

    ax.set_xticks(xs)
    ax.set_xticklabels([str(v.get("name", f"V{i}")) for i, v in enumerate(variants)])
    ax.set_ylim(bottom=0.0, top=max(top_peaks + [baseline_val]) * 1.16 if y_span > 0 else 1.0)
    style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, zero_bottom=True, facet_tag=kwargs.get("facet_tag"))
    if isinstance(ylim_req, (list, tuple)) and len(ylim_req) == 2:
        ax.set_ylim(float(ylim_req[0]), float(ylim_req[1]))
    _apply_panel_contract_axes(ax, contract, is_bar=True)
    return ax


def _compute_pareto_indices(
    xs: list[float],
    ys: list[float],
    *,
    minimize_x: bool = True,
    maximize_y: bool = True,
) -> list[int]:
    order = sorted(
        range(len(xs)),
        key=lambda i: (xs[i] if minimize_x else -xs[i], -ys[i] if maximize_y else ys[i]),
    )
    frontier: list[int] = []
    best_y: float | None = None
    for idx in order:
        yv = ys[idx]
        if best_y is None:
            frontier.append(idx)
            best_y = yv
        elif (maximize_y and yv > best_y + 1e-12) or (not maximize_y and yv < best_y - 1e-12):
            frontier.append(idx)
            best_y = yv
    return frontier


def plot_pareto(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 3: Accuracy-vs-Cost Pareto frontier envelope with confidence crosses & direct labels."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()

    pts = [
        p for p in (data.get("points") or [])
        if isinstance(p.get("x"), (int, float)) and isinstance(p.get("y"), (int, float))
    ]
    minimize_x = bool(data.get("minimize_x", True))
    maximize_y = bool(data.get("maximize_y", True))
    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Inference latency (ms)"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or "Validation accuracy (%)"
    log_x = bool(kwargs.get("log_x", data.get("log_x", False)))

    if not pts:
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, log_x=log_x)
        return ax

    xs = [float(p["x"]) for p in pts]
    ys = [float(p["y"]) for p in pts]
    frontier_idx = _compute_pareto_indices(xs, ys, minimize_x=minimize_x, maximize_y=maximize_y)
    frontier_set = set(frontier_idx)

    if len(frontier_idx) >= 2:
        fx = np.asarray([xs[i] for i in frontier_idx], dtype=float)
        fy = np.asarray([ys[i] for i in frontier_idx], dtype=float)
        where_mode = "post" if minimize_x else "pre"
        ax.step(
            fx,
            fy,
            where=where_mode,
            color="#0072B2",
            linestyle="-",
            linewidth=1.0,
            alpha=0.88,
            zorder=2,
            label="Pareto frontier",
        )

    y_min, y_max = min(ys), max(ys)
    y_span = max(y_max - y_min, 1e-6)
    placed_labels_y: list[float] = []

    for i, p in enumerate(pts):
        is_ours = bool(p.get("is_ours") or p.get("highlight"))
        on_front = i in frontier_set
        if is_ours:
            spec = _cycle_spec(0)
        elif on_front:
            spec = _cycle_spec(1 + (i % 4))
        else:
            spec = {"color": "#8C8C94", "marker": "o", "ms": 2.8, "mfc": "#FFFFFF", "mec": "#8C8C94", "mew": 0.65}

        raw_xe = p.get("x_std") if p.get("x_std") is not None else p.get("xerr")
        raw_ye = p.get("y_std") if p.get("y_std") is not None else p.get("yerr")
        xerr = abs(float(raw_xe)) if isinstance(raw_xe, (int, float)) and float(raw_xe) > 0 else None
        yerr = abs(float(raw_ye)) if isinstance(raw_ye, (int, float)) and float(raw_ye) > 0 else None
        if xerr is not None or yerr is not None:
            ax.errorbar(
                [xs[i]],
                [ys[i]],
                xerr=[xerr] if xerr is not None else None,
                yerr=[yerr] if yerr is not None else None,
                fmt="none",
                ecolor=spec["color"],
                elinewidth=0.55,
                capsize=1.8,
                capthick=0.55,
                zorder=3,
            )

        ax.plot(
            [xs[i]],
            [ys[i]],
            linestyle="none",
            marker=spec["marker"],
            markersize=spec["ms"] + (0.4 if is_ours else 0.0),
            markerfacecolor=spec.get("mfc", spec["color"]),
            markeredgecolor=spec.get("mec", spec["color"]),
            markeredgewidth=spec.get("mew", 0.60),
            zorder=4 if is_ours else 3,
            label="_nolegend_",
        )

        name = str(p.get("name") or p.get("label") or "").strip()
        if name and kwargs.get("direct_labels", True):
            dy_pt = 4.0
            for prev_y in placed_labels_y:
                if abs(ys[i] - prev_y) < 0.07 * y_span:
                    dy_pt = -8.5 if dy_pt > 0 else 6.5
            placed_labels_y.append(ys[i])
            ax.annotate(
                name,
                xy=(xs[i], ys[i]),
                xytext=(4.0, dy_pt),
                textcoords="offset points",
                ha="left",
                va="bottom" if dy_pt >= 0 else "top",
                fontsize=5.8,
                fontweight="bold" if is_ours else "normal",
                color="#111111" if is_ours else "#333333",
                zorder=5,
            )

    style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, log_x=log_x, facet_tag=kwargs.get("facet_tag"))
    _apply_panel_contract_axes(ax, contract, is_bar=False)
    handles, _ = ax.get_legend_handles_labels()
    if handles and kwargs.get("show_legend", True):
        ax.legend(loc="best", frameon=False)
    return ax


def plot_slices(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 4: Overall vs Worst-Slice subgroup comparison (bottom=0 + 3<=n<=15 scatter or quartile box/violin)."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()

    if kwargs.get("bottom", 0.0) not in (0, 0.0, None):
        raise ValueError("BAR_AXIS_TRUNCATION_FORBIDDEN: slice bar chart bottom must be 0.")

    slices = [str(s) for s in (data.get("slices") or data.get("labels") or [])]
    series_list = data.get("series") or []
    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Evaluation slice"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or "Validation accuracy (%)"
    mode = str(kwargs.get("mode") or data.get("mode") or "auto").strip().lower()

    if not series_list and isinstance(data.get("means"), list):
        series_list = [{
            "name": str(data.get("name") or "Ours"),
            "means": data["means"],
            "stds": data.get("stds") or [],
            "runs": data.get("runs") or [],
        }]

    if not slices and series_list:
        first_len = len(series_list[0].get("means") or series_list[0].get("runs") or [])
        slices = [f"Slice {i + 1}" for i in range(first_len)]

    if not slices or not series_list:
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, zero_bottom=True)
        return ax

    max_run_len = 0
    for s in series_list:
        for r in (s.get("runs") or []):
            if isinstance(r, list):
                max_run_len = max(max_run_len, len(r))

    if mode == "auto":
        mode = "box" if (max_run_len > 15 and len(series_list) == 1) else "grouped_bar"

    n_slices = len(slices)
    n_series = len(series_list)
    x_base = np.arange(n_slices, dtype=float)

    if mode in {"box", "violin"} and max_run_len >= 4:
        group_span = 0.74
        slot_w = group_span / max(1, n_series)
        for si, s in enumerate(series_list):
            spec = _cycle_spec(si)
            runs_per_slice = [
                [float(v) for v in (r or []) if isinstance(v, (int, float))]
                for r in (s.get("runs") or [])
            ]
            positions = [
                float(x_base[k] - 0.5 * group_span + (si + 0.5) * slot_w)
                for k in range(min(n_slices, len(runs_per_slice)))
                if runs_per_slice[k]
            ]
            valid_runs = [r for r in runs_per_slice[:n_slices] if r]
            if not valid_runs:
                continue
            if mode == "violin":
                vp = ax.violinplot(
                    valid_runs,
                    positions=positions,
                    widths=slot_w * 0.82,
                    showmeans=False,
                    showmedians=True,
                    showextrema=False,
                    quantiles=[[0.25, 0.75] for _ in valid_runs],
                )
                for body in vp.get("bodies", []):
                    body.set_facecolor(spec["color"])
                    body.set_edgecolor(spec["color"])
                    body.set_alpha(0.28)
                    body.set_linewidth(0.55)
                for part_name in ("cmedians", "cquantiles"):
                    if part_name in vp:
                        vp[part_name].set_edgecolor(spec["color"])
                        vp[part_name].set_linewidth(0.65)
            else:
                bp = ax.boxplot(
                    valid_runs,
                    positions=positions,
                    widths=slot_w * 0.72,
                    whis=1.5,
                    patch_artist=True,
                    flierprops={"marker": "o", "markersize": 2.0, "markeredgecolor": spec["color"]},
                )
                for patch in bp["boxes"]:
                    patch.set_facecolor(spec["color"])
                    patch.set_alpha(0.24)
                    patch.set_edgecolor(spec["color"])
                    patch.set_linewidth(0.55)
                for med in bp["medians"]:
                    med.set_color(spec["color"])
                    med.set_linewidth(0.85)
            for pos, r_vals in zip(positions, valid_runs):
                _overlay_small_sample_scatter(ax, pos, r_vals, slot_w * 0.72, seed_offset=si)
            ax.plot([], [], color=spec["color"], linewidth=0.9, label=str(s.get("name") or f"S{si + 1}"))
        ax.set_xticks(x_base)
        ax.set_xticklabels(slices)
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, zero_bottom=False, facet_tag=kwargs.get("facet_tag"))
    else:
        group_span = min(0.78, 0.26 * n_series + 0.22)
        bar_w = group_span / max(1, n_series)
        global_peak = 0.0
        pal = get_publication_palette(kwargs.get("palette") or data.get("palette"))
        # Alternate dark focal hues with high-luminance recessed tints so adjacent grouped bars maintain >=85/255 BT.709 B&W contrast
        light_recessed_a = "#E4E8EE"
        light_recessed_b = "#EEF1F5"
        bar_tints = [
            pal["ours_primary"],
            light_recessed_a,
            pal["ours_secondary"],
            light_recessed_b,
            pal["best_sota"],
            *list(pal["baselines"]),
        ]

        for si, s in enumerate(series_list):
            name = str(s.get("name") or f"Method {si + 1}")
            means_raw = s.get("means") or s.get("values") or []
            stds_raw = s.get("stds") or []
            runs_raw = s.get("runs") or s.get("runs_per_slice") or []
            xs_pos = x_base - 0.5 * group_span + (si + 0.5) * bar_w

            means_vec: list[float] = []
            stds_vec: list[float] = []
            for k in range(n_slices):
                rk = runs_raw[k] if k < len(runs_raw) and isinstance(runs_raw[k], list) else []
                rk_clean = [float(v) for v in rk if isinstance(v, (int, float))]
                if k < len(means_raw) and isinstance(means_raw[k], (int, float)):
                    mv = float(means_raw[k])
                elif rk_clean:
                    mv = float(np.mean(rk_clean))
                else:
                    mv = 0.0
                if k < len(stds_raw) and isinstance(stds_raw[k], (int, float)):
                    sv = abs(float(stds_raw[k]))
                elif len(rk_clean) >= 2:
                    sv = float(np.std(rk_clean, ddof=1))
                else:
                    sv = 0.0
                means_vec.append(mv)
                stds_vec.append(sv)
                r_hi = max(rk_clean, default=mv)
                global_peak = max(global_peak, mv + sv, r_hi)

            is_ours = bool(s.get("is_ours")) or (si == 0 and "base" not in name.lower())
            fill_hex = pal["ours_primary"] if is_ours else bar_tints[min(si, len(bar_tints) - 1)]
            ax.bar(
                xs_pos,
                means_vec,
                width=bar_w * 0.90,
                bottom=0.0,
                color=fill_hex,
                edgecolor="none",
                linewidth=0.0,
                label=name,
                zorder=2,
            )
            if any(sv > 0.0 for sv in stds_vec):
                ax.errorbar(
                    xs_pos,
                    means_vec,
                    yerr=stds_vec,
                    fmt="none",
                    ecolor="#222222",
                    elinewidth=0.55,
                    capsize=1.8,
                    capthick=0.55,
                    zorder=3,
                )
            for k in range(min(n_slices, len(runs_raw))):
                if isinstance(runs_raw[k], list):
                    _overlay_small_sample_scatter(ax, float(xs_pos[k]), runs_raw[k], bar_w * 0.90, seed_offset=si * 13 + k)

        ax.set_xticks(x_base)
        ax.set_xticklabels(slices)
        ax.set_ylim(bottom=0.0, top=global_peak * 1.14 if global_peak > 0 else 1.0)
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, zero_bottom=True, facet_tag=kwargs.get("facet_tag"))

    _apply_panel_contract_axes(ax, contract, is_bar=(mode == "grouped_bar"))
    handles, _ = ax.get_legend_handles_labels()
    if handles and n_series >= 2 and kwargs.get("show_legend", True):
        ax.legend(loc="best", frameon=False, ncol=min(3, n_series))
    return ax


def plot_heatmap(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 5: Row-normalized confusion matrix or TwoSlopeNorm(vcenter=0) diverging heatmap."""
    _guard_no_title_kwargs(kwargs)
    mpl, _, np = _load_mpl()
    from matplotlib.colors import Normalize, TwoSlopeNorm

    raw_mat = data.get("matrix")
    if raw_mat is None:
        raise ValueError("plot_heatmap requires 'matrix' 2D array in data.")
    mat = np.asarray(raw_mat, dtype=float)
    if mat.ndim != 2 or mat.size == 0:
        raise ValueError(f"plot_heatmap expects non-empty 2D matrix, got shape={mat.shape}")

    mode = str(kwargs.get("mode") or data.get("mode") or "sequential").strip().lower()
    if mode == "confusion" or bool(data.get("normalize_rows", False)):
        row_sums = mat.sum(axis=1, keepdims=True)
        row_sums = np.where(row_sums == 0.0, 1.0, row_sums)
        mat = mat / row_sums
        default_cmap = "Blues"
        default_cbar = "Recall (row-normalized)"
        default_xlabel = "Predicted class"
        default_ylabel = "True class"
        norm: Any = Normalize(vmin=0.0, vmax=1.0)
    elif mode == "diverging" or (np.any(mat < 0.0) and np.any(mat > 0.0) and mode != "sequential_raw"):
        if "vcenter" in kwargs and kwargs["vcenter"] is None:
            raise ValueError("DIVERGING_HEATMAP_REQUIRES_ZERO_MIDPOINT: vcenter cannot be None for diverging heatmap.")
        vcenter = float(kwargs.get("vcenter", data.get("vcenter", 0.0)))
        if vcenter != 0.0 and not data.get("allow_nonzero_vcenter"):
            raise ValueError("DIVERGING_HEATMAP_REQUIRES_ZERO_MIDPOINT: diverging heatmap midpoint must be 0.0.")
        vmin = float(data.get("vmin", min(float(mat.min()), vcenter - 1e-6)))
        vmax = float(data.get("vmax", max(float(mat.max()), vcenter + 1e-6)))
        if vmin >= vcenter:
            vmin = vcenter - max(abs(vmax - vcenter), 1e-3)
        if vmax <= vcenter:
            vmax = vcenter + max(abs(vcenter - vmin), 1e-3)
        norm = TwoSlopeNorm(vmin=vmin, vcenter=vcenter, vmax=vmax)
        default_cmap = "RdBu_r"
        default_cbar = "Signed difference (unit)"
        default_xlabel = "Column index"
        default_ylabel = "Row index"
    else:
        vmin = float(data.get("vmin", float(mat.min())))
        vmax = float(data.get("vmax", float(mat.max())))
        if vmax <= vmin:
            vmax = vmin + 1.0
        norm = Normalize(vmin=vmin, vmax=vmax)
        default_cmap = "viridis"
        default_cbar = "Intensity (unit)"
        default_xlabel = "Column index"
        default_ylabel = "Row index"

    cmap_name = _guard_colormap(kwargs.get("cmap") or data.get("cmap") or default_cmap)
    cmap_obj = mpl.colormaps[cmap_name] if hasattr(mpl, "colormaps") else mpl.cm.get_cmap(cmap_name)

    im = ax.imshow(mat, cmap=cmap_obj, norm=norm, aspect=kwargs.get("aspect", "equal"))

    xlabels = data.get("xlabels") or data.get("class_names")
    ylabels = data.get("ylabels") or data.get("class_names")
    nrows, ncols = mat.shape
    ax.set_xticks(list(range(ncols)))
    ax.set_yticks(list(range(nrows)))
    if isinstance(xlabels, list) and len(xlabels) == ncols:
        ax.set_xticklabels([str(x) for x in xlabels])
    if isinstance(ylabels, list) and len(ylabels) == nrows:
        ax.set_yticklabels([str(y) for y in ylabels])

    annotate = bool(kwargs.get("annotate", data.get("annotate", nrows <= 10 and ncols <= 10)))
    fmt = str(kwargs.get("fmt") or data.get("fmt") or ".2f")
    if annotate:
        for r in range(nrows):
            for c in range(ncols):
                val = float(mat[r, c])
                rgba = cmap_obj(norm(val))
                lum = 0.2126 * rgba[0] + 0.7152 * rgba[1] + 0.0722 * rgba[2]
                txt_col = "#FFFFFF" if lum < 0.48 else "#222222"
                ax.text(
                    c,
                    r,
                    format(val, fmt),
                    ha="center",
                    va="center",
                    fontsize=5.8,
                    color=txt_col,
                )

    if kwargs.get("colorbar", data.get("colorbar", True)):
        cbar_label = str(kwargs.get("cbar_label") or data.get("cbar_label") or default_cbar)
        cbar = ax.figure.colorbar(im, ax=ax, shrink=0.84, aspect=18, pad=0.03)
        cbar.set_label(cbar_label, fontsize=6.5, color="#222222")
        cbar.ax.tick_params(labelsize=5.8, direction="out", length=2.0, width=0.50, colors="#222222")
        cbar.outline.set_linewidth(0.50)
        cbar.outline.set_edgecolor("#222222")

    xlabel = kwargs.get("xlabel") or data.get("xlabel") or default_xlabel
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or default_ylabel
    style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=False, facet_tag=kwargs.get("facet_tag"))
    return ax


def plot_ecdf(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 6: Tail-latency Empirical CDF or Dolan-More Performance Profile with P95/P99 guides."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()

    profile = str(kwargs.get("profile") or data.get("profile") or "ecdf").strip().lower()
    series_list = data.get("series") or []

    if profile == "performance_profile":
        xlabel = kwargs.get("xlabel") or data.get("xlabel") or r"Performance ratio $\tau$ ($\log_2$)"
        ylabel = kwargs.get("ylabel") or data.get("ylabel") or "Solved within factor (fraction)"
        # Compute Dolan-More ratios if raw cost matrix per solver is supplied
        costs_by_solver: list[tuple[str, Any]] = []
        for s in series_list:
            vals = np.asarray(s.get("costs") or s.get("values") or [], dtype=float)
            if vals.size > 0:
                costs_by_solver.append((str(s.get("name") or "Solver"), vals))
        if costs_by_solver:
            min_len = min(v.size for _, v in costs_by_solver)
            stacked = np.vstack([np.maximum(v[:min_len], 1e-12) for _, v in costs_by_solver])
            best_per_prob = np.min(stacked, axis=0)
            ratios_all = stacked / best_per_prob[None, :]
            tau_max = max(2.0, float(np.nanmax(ratios_all[np.isfinite(ratios_all)])))
            taus = np.logspace(0.0, math.log2(tau_max), num=160, base=2.0)
            for si, (name, _) in enumerate(costs_by_solver):
                spec = _cycle_spec(si)
                r_vec = ratios_all[si]
                rho = (r_vec[:, None] <= taus[None, :]).mean(axis=0)
                ax.step(
                    taus,
                    rho,
                    where="post",
                    color=spec["color"],
                    linestyle=spec["linestyle"],
                    linewidth=spec["lw"],
                    label=name,
                    zorder=3,
                )
            ax.set_xscale("log", base=2)
            ax.set_ylim(0.0, 1.03)
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, facet_tag=kwargs.get("facet_tag"))
    else:
        xlabel = kwargs.get("xlabel") or data.get("xlabel") or (
            "Budget / (n + 1) (evaluations)" if profile == "data_profile" else "Request latency (ms)"
        )
        ylabel = kwargs.get("ylabel") or data.get("ylabel") or "Empirical CDF (fraction)"
        log_x = bool(kwargs.get("log_x", data.get("log_x", False)))

        for si, s in enumerate(series_list):
            raw_vals = s.get("values") if s.get("values") is not None else (s.get("samples") if s.get("samples") is not None else s.get("runs"))
            vals = np.asarray([float(v) for v in (raw_vals or []) if isinstance(v, (int, float))], dtype=float)
            if vals.size == 0:
                continue
            xs = np.sort(vals)
            ys = np.arange(1, xs.size + 1, dtype=float) / float(xs.size)
            x_step = np.concatenate([[xs[0]], xs])
            y_step = np.concatenate([[0.0], ys])
            spec = _cycle_spec(si)
            mark_step = max(1, x_step.size // 7)
            ax.step(
                x_step,
                y_step,
                where="post",
                color=spec["color"],
                linestyle=spec["linestyle"],
                linewidth=spec["lw"],
                marker=spec["marker"],
                markersize=spec["ms"] * 0.88,
                markerfacecolor=spec.get("mfc", spec["color"]),
                markeredgecolor=spec.get("mec", spec["color"]),
                markevery=mark_step,
                label=str(s.get("name") or f"Series {si + 1}"),
                zorder=3,
            )

        pcts = data.get("percentiles", [95, 99])
        if isinstance(pcts, list):
            for p in pcts:
                pf = float(p) / 100.0 if float(p) > 1.0 else float(p)
                if 0.0 < pf < 1.0:
                    ax.axhline(pf, color="#8C8C94", linestyle=":", linewidth=0.55, zorder=1)
                    ax.text(
                        0.015,
                        pf - 0.015,
                        f"P{int(round(pf * 100))}",
                        transform=ax.get_yaxis_transform(),
                        ha="left",
                        va="top",
                        fontsize=5.6,
                        color="#63636B",
                    )
        ax.set_ylim(0.0, 1.03)
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, log_x=log_x, facet_tag=kwargs.get("facet_tag"))

    _apply_panel_contract_axes(ax, contract, is_bar=False)
    handles, _ = ax.get_legend_handles_labels()
    if handles and kwargs.get("show_legend", True):
        ax.legend(loc="lower right", frameon=False)
    return ax


def _eval_benchmark_surface(name: str, grid_n: int = 100) -> tuple[Any, Any, Any, tuple[float, float, float]]:
    _, _, np = _load_mpl()
    key = name.strip().lower()
    if key == "rosenbrock":
        lin = np.linspace(-2.048, 2.048, grid_n)
        X, Y = np.meshgrid(lin, lin)
        Z = 100.0 * (Y - X ** 2) ** 2 + (1.0 - X) ** 2
        return X, Y, Z, (1.0, 1.0, 0.0)
    if key == "ackley":
        lin = np.linspace(-5.0, 5.0, grid_n)
        X, Y = np.meshgrid(lin, lin)
        Z = -20.0 * np.exp(-0.2 * np.sqrt(0.5 * (X ** 2 + Y ** 2))) - np.exp(
            0.5 * (np.cos(2.0 * np.pi * X) + np.cos(2.0 * np.pi * Y))
        ) + 20.0 + math.e
        return X, Y, Z, (0.0, 0.0, 0.0)
    if key == "sphere":
        lin = np.linspace(-5.12, 5.12, grid_n)
        X, Y = np.meshgrid(lin, lin)
        Z = X ** 2 + Y ** 2
        return X, Y, Z, (0.0, 0.0, 0.0)
    lin = np.linspace(-5.12, 5.12, grid_n)
    X, Y = np.meshgrid(lin, lin)
    Z = 20.0 + (X ** 2 - 10.0 * np.cos(2.0 * np.pi * X)) + (Y ** 2 - 10.0 * np.cos(2.0 * np.pi * Y))
    return X, Y, Z, (0.0, 0.0, 0.0)


def plot_landscape3d(
    ax_3d: Any,
    data: dict[str, Any],
    *,
    ax_contour: Any | None = None,
    rcount: int = 80,
    ccount: int = 80,
    elev: float = 35.0,
    azim: float = -60.0,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 7: Hybrid vector+raster 3D loss/benchmark surface (`rasterized=True` surface, vector axes/text)."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()

    cmap_name = _guard_colormap(kwargs.get("cmap") or data.get("cmap") or "viridis")
    if "Z" in data and data["Z"] is not None:
        Z = np.asarray(data["Z"], dtype=float)
        if "X" in data and "Y" in data:
            X = np.asarray(data["X"], dtype=float)
            Y = np.asarray(data["Y"], dtype=float)
            if X.ndim == 1 and Y.ndim == 1:
                X, Y = np.meshgrid(X, Y)
        else:
            ny, nx = Z.shape
            X, Y = np.meshgrid(np.linspace(-1.0, 1.0, nx), np.linspace(-1.0, 1.0, ny))
        opt_in = data.get("optimum")
        if isinstance(opt_in, (list, tuple)) and len(opt_in) >= 2:
            opt_x, opt_y = float(opt_in[0]), float(opt_in[1])
            opt_z = float(opt_in[2]) if len(opt_in) >= 3 else float(np.min(Z))
            optimum: tuple[float, float, float] | None = (opt_x, opt_y, opt_z)
        else:
            min_flat = int(np.argmin(Z))
            r_idx, c_idx = divmod(min_flat, Z.shape[1])
            optimum = (float(X[r_idx, c_idx]), float(Y[r_idx, c_idx]), float(Z[r_idx, c_idx]))
    else:
        X, Y, Z, optimum = _eval_benchmark_surface(str(data.get("benchmark") or "rastrigin"), max(rcount, ccount))

    if hasattr(ax_3d, "computed_zorder"):
        ax_3d.computed_zorder = False

    surf = ax_3d.plot_surface(
        X,
        Y,
        Z,
        cmap=cmap_name,
        rcount=int(rcount),
        ccount=int(ccount),
        linewidth=0.0,
        antialiased=True,
        rasterized=True,
    )
    ax_3d.view_init(elev=float(elev), azim=float(azim))
    if hasattr(ax_3d, "set_box_aspect"):
        ax_3d.set_box_aspect((1.0, 1.0, 0.62))

    xlabel = str(kwargs.get("xlabel") or data.get("xlabel") or r"$x_1$")
    ylabel = str(kwargs.get("ylabel") or data.get("ylabel") or r"$x_2$")
    zlabel = str(kwargs.get("zlabel") or data.get("zlabel") or r"$f(x_1, x_2)$")
    cbar_label = str(kwargs.get("cbar_label") or data.get("cbar_label") or zlabel)

    ax_3d.set_xlabel(xlabel, fontsize=6.5, labelpad=1.5)
    ax_3d.set_ylabel(ylabel, fontsize=6.5, labelpad=1.5)
    ax_3d.set_zlabel(zlabel, fontsize=6.5, labelpad=1.5)
    ax_3d.tick_params(axis="both", which="major", labelsize=5.5, pad=0.5)
    if hasattr(ax_3d, "zaxis"):
        ax_3d.zaxis.set_tick_params(labelsize=5.5, pad=0.5)

    if optimum is not None:
        ax_3d.plot(
            [optimum[0]],
            [optimum[1]],
            [optimum[2]],
            marker="*",
            markersize=5.2,
            color="#D55E00",
            markeredgecolor="#111111",
            markeredgewidth=0.45,
            zorder=10,
        )

    if ax_contour is not None:
        cf = ax_contour.contourf(X, Y, Z, levels=36, cmap=cmap_name)
        for coll in getattr(cf, "collections", []):
            coll.set_rasterized(True)
        if hasattr(cf, "set_rasterized"):
            try:
                cf.set_rasterized(True)
            except Exception:
                pass
        ax_contour.contour(X, Y, Z, levels=12, colors="#222222", linewidths=0.30, alpha=0.55)
        if optimum is not None:
            ax_contour.plot(
                [optimum[0]],
                [optimum[1]],
                marker="*",
                markersize=5.5,
                color="#D55E00",
                markeredgecolor="#111111",
                markeredgewidth=0.45,
                linestyle="none",
                label="Global optimum",
                zorder=6,
            )
            ax_contour.legend(loc="upper right", frameon=False, fontsize=5.8)
        style_axes(ax_contour, xlabel=xlabel, ylabel=ylabel, despine=False)
        cbar = ax_contour.figure.colorbar(cf, ax=ax_contour, shrink=0.82, aspect=16, pad=0.03)
    else:
        cbar = ax_3d.figure.colorbar(surf, ax=ax_3d, shrink=0.56, aspect=14, pad=0.08)

    cbar.set_label(cbar_label, fontsize=6.5, color="#222222")
    cbar.ax.tick_params(labelsize=5.6, direction="out", length=2.0, width=0.50)
    cbar.outline.set_linewidth(0.50)
    return ax_3d


def plot_delta_forest(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 8: Zero-anchored paired net-gain Δ ± CI/SD forest/lollipop plot (supports 1:N Claim C1..CK grouping)."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()
    pal = get_publication_palette(kwargs.get("palette") or data.get("palette"))
    items = [it for it in (data.get("items") or data.get("variants") or []) if isinstance(it, dict)]
    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Net gain over baseline Δ (pp)"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or ""

    if not items:
        style_axes(ax, xlabel=xlabel, ylabel=ylabel or None, despine=True)
        return ax

    n = len(items)
    ys = np.arange(n, dtype=float)[::-1]
    deltas = [float(it.get("delta", it.get("mean", 0.0))) for it in items]
    cis = [max(0.0, abs(float(it.get("ci", it.get("std", 0.0)) or 0.0))) for it in items]
    labels = [
        (f"[{it['claim']}] {it.get('name', '')}".strip() if it.get("claim") else str(it.get("name") or f"Item {i + 1}"))
        for i, it in enumerate(items)
    ]

    ax.axvline(0.0, color="#222222", linestyle="--", linewidth=0.60, zorder=1)
    max_abs = max([abs(d) + c for d, c in zip(deltas, cis)] + [1e-3])

    for i, (yv, dv, cv, it) in enumerate(zip(ys, deltas, cis, items)):
        is_focal = bool(it.get("is_ours") or it.get("highlight") or dv > 0)
        col = pal["ours_primary"] if (it.get("is_ours") or (dv > 0 and i == 0)) else (pal["ours_secondary"] if dv >= 0 else pal["negative"])
        if it.get("is_baseline"):
            col = pal["baselines"][0]
        ax.hlines(yv, 0.0, dv, color=col, linewidth=1.15 if is_focal else 0.85, alpha=0.88, zorder=2)
        if cv > 0:
            ax.errorbar([dv], [yv], xerr=[cv], fmt="none", ecolor=col, elinewidth=0.65, capsize=2.0, capthick=0.55, zorder=3)
        ax.plot([dv], [yv], marker="o", markersize=3.6 if is_focal else 3.0, color=col, zorder=4)
        if kwargs.get("show_values", True):
            txt = f"{dv:+.2f}" + (f" ± {cv:.2f}" if cv > 0 else "")
            off = 0.04 * max_abs
            tx = (dv + cv + off) if dv >= 0 else (dv - cv - off)
            ax.text(tx, yv, txt, va="center", ha="left" if dv >= 0 else "right", fontsize=5.6, color="#222222")

    ax.set_yticks(ys)
    ax.set_yticklabels(labels)
    ax.set_xlim(-max_abs * 1.32 if min(deltas) < 0 else -max_abs * 0.18, max_abs * 1.38)
    style_axes(ax, xlabel=xlabel, ylabel=ylabel or None, despine=True, facet_tag=kwargs.get("facet_tag"))
    _apply_panel_contract_axes(ax, contract, is_bar=False)
    return ax


def plot_raincloud(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 9: Half-violin KDE cloud + ultra-slim quartile box + jittered seed raindrops."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()
    pal = get_publication_palette(kwargs.get("palette") or data.get("palette"))
    groups = [g for g in (data.get("groups") or data.get("series") or []) if isinstance(g, dict)]
    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Metric distribution"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or ""

    if not groups:
        style_axes(ax, xlabel=xlabel, ylabel=ylabel or None, despine=True)
        return ax

    colors = [pal["ours_primary"], pal["best_sota"], *list(pal["baselines"]), pal["ours_secondary"]]
    ys_pos = np.arange(len(groups), dtype=float)[::-1]
    names: list[str] = []

    for idx, (yv, g) in enumerate(zip(ys_pos, groups)):
        vals = [float(v) for v in (g.get("values") or g.get("runs") or []) if isinstance(v, (int, float)) and math.isfinite(float(v))]
        names.append(str(g.get("name") or f"Group {idx + 1}"))
        if not vals:
            continue
        is_ours = bool(g.get("is_ours")) or idx == 0
        col = pal["ours_primary"] if is_ours else colors[min(idx, len(colors) - 1)]
        arr = np.asarray(vals, dtype=float)

        if len(arr) >= 3 and float(np.std(arr)) > 1e-9:
            vp = ax.violinplot([arr], positions=[yv + 0.14], vert=False, widths=0.46, showmeans=False, showextrema=False)
            for body in vp.get("bodies", []):
                for path_obj in body.get_paths():
                    verts = path_obj.vertices
                    verts[:, 1] = np.maximum(verts[:, 1], yv + 0.04)
                body.set_facecolor(col)
                body.set_edgecolor(col)
                body.set_linewidth(0.55)
                body.set_alpha(0.32 if is_ours else 0.22)

        q25, med, q75 = np.percentile(arr, [25, 50, 75])
        ax.hlines(yv, q25, q75, color=col, linewidth=2.2, zorder=3)
        ax.plot([med], [yv], marker="o", markersize=3.2, markerfacecolor="#FFFFFF", markeredgecolor=col, markeredgewidth=0.8, zorder=4)

        jit = np.asarray([(((k + 1 + idx * 5) * 0.61803398875) % 1.0 - 0.5) * 0.13 for k in range(len(arr))])
        ax.scatter(arr, np.full_like(arr, yv - 0.16) + jit, s=2.3 ** 2, facecolors="#FFFFFF" if not is_ours else col, edgecolors=col, linewidths=0.50, alpha=0.86, zorder=3)

    ax.set_yticks(ys_pos)
    ax.set_yticklabels(names)
    style_axes(ax, xlabel=xlabel, ylabel=ylabel or None, despine=True, facet_tag=kwargs.get("facet_tag"))
    _apply_panel_contract_axes(ax, contract, is_bar=False)
    return ax


def plot_relative_gain_curve(
    ax: Any,
    data: dict[str, Any],
    *,
    contract: dict[str, Any] | None = None,
    style: str = "nature",
    **kwargs: Any,
) -> Any:
    """Recipe 10: Aurora-style sorted full-spectrum relative gain envelope anchored at 0%."""
    _guard_no_title_kwargs(kwargs)
    _, _, np = _load_mpl()
    pal = get_publication_palette(kwargs.get("palette") or data.get("palette"))
    gains_raw = data.get("gains") or data.get("values") or []
    gains = sorted([float(v) for v in gains_raw if isinstance(v, (int, float)) and math.isfinite(float(v))], reverse=True)
    xlabel = kwargs.get("xlabel") or data.get("xlabel") or "Tasks / workloads ranked by relative gain (%)"
    ylabel = kwargs.get("ylabel") or data.get("ylabel") or "Relative improvement over SOTA (%)"

    if not gains:
        style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True)
        return ax

    n = len(gains)
    xs = np.linspace(0.0, 100.0, n) if n > 1 else np.asarray([50.0])
    ys = np.asarray(gains, dtype=float)
    ax.axhline(0.0, color="#222222", linestyle="--", linewidth=0.55, zorder=1)
    ax.plot(xs, ys, color=pal["ours_primary"], linewidth=1.15, zorder=3, label=str(data.get("name") or "Ours vs. Best SOTA"))
    ax.fill_between(xs, 0.0, ys, where=(ys >= 0.0), interpolate=True, color=pal["ours_primary"], alpha=0.18, linewidth=0.0, zorder=2)
    if np.any(ys < 0.0):
        ax.fill_between(xs, 0.0, ys, where=(ys < 0.0), interpolate=True, color=pal["negative"], alpha=0.16, linewidth=0.0, zorder=2)

    win_frac = 100.0 * float(np.sum(ys > 0.0)) / float(n)
    if kwargs.get("annotate_win_rate", True):
        ax.text(
            0.97,
            0.93,
            f"Win rate: {win_frac:.0f}% ({int(np.sum(ys > 0.0))}/{n})",
            transform=ax.transAxes,
            ha="right",
            va="top",
            fontsize=5.8,
            color=pal["ours_primary"],
            bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.4, "alpha": 0.88},
        )

    style_axes(ax, xlabel=xlabel, ylabel=ylabel, despine=True, facet_tag=kwargs.get("facet_tag"))
    _apply_panel_contract_axes(ax, contract, is_bar=False)
    return ax


def add_superiority_callout(
    ax: Any,
    *,
    kind: str = "bracket",
    x1: float = 0.0,
    y1: float = 0.0,
    x2: float = 1.0,
    y2: float = 1.0,
    text: str = "",
    palette: str | None = None,
) -> Any:
    """Composable helper for P-value significance brackets or iso-accuracy speedup/gain double-arrows."""
    pal = get_publication_palette(palette)
    col = pal["ours_primary"] if kind != "bracket" else "#222222"
    if kind == "bracket":
        top_y = max(y1, y2)
        h = abs(top_y) * 0.035 if abs(top_y) > 1e-6 else 0.04
        ax.plot([x1, x1, x2, x2], [y1, top_y + h, top_y + h, y2], color=col, linewidth=0.55, clip_on=False, zorder=5)
        if text:
            ax.text(0.5 * (x1 + x2), top_y + h * 1.18, text, ha="center", va="bottom", fontsize=5.6, color=col, zorder=6)
    else:
        ax.annotate(
            "",
            xy=(x2, y2),
            xytext=(x1, y1),
            arrowprops={"arrowstyle": "<->", "color": col, "lw": 0.70, "shrinkA": 1.5, "shrinkB": 1.5},
            zorder=5,
        )
        if text:
            ax.text(
                0.5 * (x1 + x2),
                0.5 * (y1 + y2),
                text,
                ha="center",
                va="bottom",
                fontsize=5.7,
                fontweight="bold",
                color=col,
                bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.35, "alpha": 0.90},
                zorder=6,
            )
    return ax


# ==============================================================================
# Pure-Stdlib PNG Codec & ITU-R BT.709 Grayscale Preview Generator
# ==============================================================================


def _png_chunk(tag: bytes, payload: bytes) -> bytes:
    crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
    return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)


def _encode_png_stdlib(width: int, height: int, rows: list[bytes], *, color_type: int = 0) -> bytes:
    """Encode 8-bit grayscale (color_type=0) or RGB (color_type=2) PNG using pure Python stdlib."""
    ihdr = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    raw = b"".join(b"\x00" + row for row in rows)
    idat = zlib.compress(raw, level=6)
    return b"\x89PNG\r\n\x1a\n" + _png_chunk(b"IHDR", ihdr) + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")


def _paeth_predictor(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    return b if pb <= pc else c


def _convert_png_to_bt709_gray_stdlib(src_bytes: bytes) -> bytes:
    """Pure-stdlib PNG decoder + ITU-R BT.709 grayscale re-encoder (handles all 5 PNG row filters)."""
    if not src_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Input file is not a valid PNG signature.")
    pos = 8
    width = height = bit_depth = color_type = interlace = 0
    palette: list[tuple[int, int, int]] = []
    idat_parts: list[bytes] = []

    while pos + 8 <= len(src_bytes):
        length = struct.unpack(">I", src_bytes[pos : pos + 4])[0]
        tag = src_bytes[pos + 4 : pos + 8]
        chunk_data = src_bytes[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if tag == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", chunk_data[:13])
        elif tag == b"PLTE":
            palette = [
                (chunk_data[i], chunk_data[i + 1], chunk_data[i + 2])
                for i in range(0, len(chunk_data) - 2, 3)
            ]
        elif tag == b"IDAT":
            idat_parts.append(chunk_data)
        elif tag == b"IEND":
            break

    if width <= 0 or height <= 0 or bit_depth != 8 or interlace != 0:
        raise ValueError(f"Unsupported PNG format for stdlib decoder (bit_depth={bit_depth}, interlace={interlace})")

    channels_map = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    if color_type not in channels_map:
        raise ValueError(f"Unsupported PNG color_type={color_type}")
    bpp = channels_map[color_type]
    stride = width * bpp
    decompressed = zlib.decompress(b"".join(idat_parts))

    prev_row = bytearray(stride)
    gray_rows: list[bytes] = []
    offset = 0

    for _ in range(height):
        filt = decompressed[offset]
        offset += 1
        cur = bytearray(decompressed[offset : offset + stride])
        offset += stride

        if filt == 1:  # Sub
            for i in range(bpp, stride):
                cur[i] = (cur[i] + cur[i - bpp]) & 0xFF
        elif filt == 2:  # Up
            for i in range(stride):
                cur[i] = (cur[i] + prev_row[i]) & 0xFF
        elif filt == 3:  # Average
            for i in range(stride):
                left = cur[i - bpp] if i >= bpp else 0
                cur[i] = (cur[i] + ((left + prev_row[i]) >> 1)) & 0xFF
        elif filt == 4:  # Paeth
            for i in range(stride):
                a = cur[i - bpp] if i >= bpp else 0
                b = prev_row[i]
                c = prev_row[i - bpp] if i >= bpp else 0
                cur[i] = (cur[i] + _paeth_predictor(a, b, c)) & 0xFF
        elif filt != 0:
            raise ValueError(f"Unknown PNG scanline filter type {filt}")

        prev_row = cur
        grow = bytearray(width)
        if color_type == 0:
            grow[:] = cur
        elif color_type == 4:
            for x in range(width):
                g, a = cur[2 * x], cur[2 * x + 1]
                grow[x] = (g * a + 255 * (255 - a) + 127) // 255
        elif color_type == 2:
            for x in range(width):
                r, g, b = cur[3 * x], cur[3 * x + 1], cur[3 * x + 2]
                grow[x] = min(255, (2126 * r + 7152 * g + 722 * b + 5000) // 10000)
        elif color_type == 6:
            for x in range(width):
                r, g, b, a = cur[4 * x], cur[4 * x + 1], cur[4 * x + 2], cur[4 * x + 3]
                r_bg = (r * a + 255 * (255 - a) + 127) // 255
                g_bg = (g * a + 255 * (255 - a) + 127) // 255
                b_bg = (b * a + 255 * (255 - a) + 127) // 255
                grow[x] = min(255, (2126 * r_bg + 7152 * g_bg + 722 * b_bg + 5000) // 10000)
        elif color_type == 3:
            for x in range(width):
                idx = cur[x]
                r, g, b = palette[idx] if idx < len(palette) else (255, 255, 255)
                grow[x] = min(255, (2126 * r + 7152 * g + 722 * b + 5000) // 10000)
        gray_rows.append(bytes(grow))

    return _encode_png_stdlib(width, height, gray_rows, color_type=0)


def write_grayscale_preview(
    color_png_path: str | Path,
    gray_png_path: str | Path | None = None,
) -> Path:
    """Generate ITU-R BT.709 luminance grayscale `*_gray.png` (fast NumPy/MPL or pure-stdlib zlib PNG fallback)."""
    src = Path(color_png_path)
    if not src.is_file() or src.stat().st_size == 0:
        raise FileNotFoundError(f"Color PNG not found or empty: {src}")
    dst = Path(gray_png_path) if gray_png_path is not None else src.with_name(f"{src.stem}_gray.png")
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp_dst = dst.with_suffix(dst.suffix + ".tmp")

    # Fast vectorized path when matplotlib + numpy are available and enabled
    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") != "1":
        try:
            import matplotlib.image as mpimg
            import numpy as np

            arr = mpimg.imread(str(src))
            if arr.dtype != np.float32 and arr.dtype != np.float64:
                arr_f = arr.astype(np.float32) / 255.0
            else:
                arr_f = arr
            if arr_f.ndim == 2:
                lum = arr_f
            elif arr_f.shape[2] >= 4:
                alpha = arr_f[:, :, 3:4]
                rgb = arr_f[:, :, :3] * alpha + (1.0 - alpha)
                lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
            else:
                lum = 0.2126 * arr_f[:, :, 0] + 0.7152 * arr_f[:, :, 1] + 0.0722 * arr_f[:, :, 2]
            gray_u8 = np.clip(np.rint(lum * 255.0), 0, 255).astype(np.uint8)
            h, w = gray_u8.shape
            framed = np.hstack([np.zeros((h, 1), dtype=np.uint8), gray_u8])
            ihdr = struct.pack(">IIBBBBB", w, h, 8, 0, 0, 0, 0)
            idat = zlib.compress(framed.tobytes(), level=1)
            png_bytes = (
                b"\x89PNG\r\n\x1a\n"
                + _png_chunk(b"IHDR", ihdr)
                + _png_chunk(b"IDAT", idat)
                + _png_chunk(b"IEND", b"")
            )
            tmp_dst.write_bytes(png_bytes)
            os.replace(tmp_dst, dst)
            return dst
        except Exception:
            pass

    # Guaranteed pure-stdlib fallback (zero Pillow, zero Matplotlib)
    gray_bytes = _convert_png_to_bt709_gray_stdlib(src.read_bytes())
    tmp_dst.write_bytes(gray_bytes)
    os.replace(tmp_dst, dst)
    return dst


def export_publication_figure(
    fig: Any,
    out_stem: str | Path,
    *,
    preview_dir: str | Path | None = None,
    dpi: int = 600,
    formats: tuple[str, ...] = ("pdf", "svg", "png"),
) -> dict[str, str]:
    """Atomically export Type-42 `.pdf`, editable `<text>` `.svg`, 600-dpi `.png`, and `*_gray.png`."""
    mpl, plt, _ = _load_mpl()
    mpl.rcParams["pdf.fonttype"] = 42
    mpl.rcParams["ps.fonttype"] = 42
    mpl.rcParams["svg.fonttype"] = "none"

    w_in, h_in = fig.get_size_inches()
    if h_in / MM > MAX_HEIGHT_MM + 0.5:
        plt.close(fig)
        raise ValueError(
            f"CANVAS_DIMENSION_OUT_OF_RANGE: figure height {h_in / MM:.2f} mm exceeds {MAX_HEIGHT_MM} mm ceiling."
        )

    stem_path = Path(out_stem)
    if stem_path.suffix.lower() in {".pdf", ".svg", ".png"}:
        stem_path = stem_path.with_suffix("")
    stem_path.parent.mkdir(parents=True, exist_ok=True)

    if preview_dir is not None:
        prev_dir = Path(preview_dir)
    elif stem_path.parent.name == "export":
        prev_dir = stem_path.parent.parent / "preview"
    else:
        prev_dir = stem_path.parent
    prev_dir.mkdir(parents=True, exist_ok=True)

    exported: dict[str, str] = {}
    wanted = tuple(str(f).lower().lstrip(".") for f in formats)
    try:
        for ext in wanted:
            target = stem_path.with_suffix(f".{ext}")
            tmp_target = stem_path.with_name(f".{stem_path.name}.tmp.{ext}")
            save_kw: dict[str, Any] = {"format": ext, "facecolor": "#FFFFFF", "edgecolor": "none"}
            if ext in {"png", "pdf", "svg"}:
                save_kw["dpi"] = int(dpi)
            fig.savefig(str(tmp_target), **save_kw)
            os.replace(tmp_target, target)
            exported[ext] = str(target)

        color_png: Path | None = Path(exported["png"]) if "png" in exported else None
        created_temp_png = False
        if color_png is None:
            color_png = prev_dir / f"{stem_path.name}.png"
            tmp_png = prev_dir / f".{stem_path.name}.tmp.png"
            fig.savefig(str(tmp_png), format="png", dpi=int(dpi), facecolor="#FFFFFF", edgecolor="none")
            os.replace(tmp_png, color_png)
            created_temp_png = True
        elif prev_dir.resolve() != stem_path.parent.resolve():
            prev_color = prev_dir / f"{stem_path.name}.png"
            shutil.copyfile(color_png, prev_color)

        gray_target = prev_dir / f"{stem_path.name}_gray.png"
        gray_written = write_grayscale_preview(color_png, gray_target)
        exported["gray_png"] = str(gray_written)
        if created_temp_png:
            exported["preview_png"] = str(color_png)
    finally:
        plt.close(fig)

    return exported


# ==============================================================================
# 3-Tier Headless Concept/Architecture Diagram Pipeline (.drawio -> .svg/.pdf/.png)
# ==============================================================================


def discover_drawio_cli() -> str | None:
    """Dynamically locate Draw.io CLI with zero hardcoded personal or drive paths."""
    if os.environ.get("EUREKA_DISABLE_DRAWIO_CLI") == "1":
        return None
    env_bin = os.environ.get("EUREKA_DRAWIO_BIN", "").strip()
    if env_bin and os.path.isfile(env_bin):
        return env_bin
    for cmd in ("drawio", "draw.io"):
        found = shutil.which(cmd)
        if found:
            return found
    candidates: list[str] = []
    if os.name == "nt":
        for env_key in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
            base = os.environ.get(env_key, "").strip()
            if base:
                candidates.append(os.path.join(base, "draw.io", "draw.io.exe"))
                candidates.append(os.path.join(base, "Programs", "draw.io", "draw.io.exe"))
    elif sys.platform == "darwin":
        candidates.append(os.path.join(os.sep, "Applications", "draw.io.app", "Contents", "MacOS", "draw.io"))
    else:
        for prefix in ("/usr/bin", "/usr/local/bin", "/snap/bin"):
            candidates.append(os.path.join(prefix, "drawio"))
    for cand in candidates:
        if os.path.isfile(cand):
            return cand
    return None


def _parse_drawio_style(style_str: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for token in (style_str or "").split(";"):
        tok = token.strip()
        if not tok:
            continue
        if "=" in tok:
            k, v = tok.split("=", 1)
            out[k.strip()] = v.strip()
        else:
            out[tok] = "1"
    return out


def _strip_html_tags(val: str) -> str:
    txt = html.unescape(val or "")
    txt = re.sub(r"<br\s*/?>", "\n", txt, flags=re.IGNORECASE)
    return re.sub(r"<[^>]+>", "", txt)


def validate_drawio_xml(raw_xml: str, source_name: str = "<drawio>") -> ET.Element:
    """Pre-flight zero-crash audit on `.drawio` Raw XML before any export tier runs."""
    if not raw_xml or not raw_xml.strip():
        raise ValueError(f"EMPTY_DIAGRAM_MODEL: {source_name} is empty.")

    if _PERSONAL_PATH_RE.search(raw_xml):
        raise ValueError(
            f"FORBIDDEN_COLORMAP_OR_PERSONAL_PATH: hardcoded personal or host install path detected in {source_name}."
        )

    model_block = re.search(r"<mxGraphModel[\s\S]*?</mxGraphModel>", raw_xml)
    if model_block and "<!--" in model_block.group(0):
        raise ValueError(
            f"DRAWIO_CHARTJUNK_OR_COMPRESSED: XML comments <!-- --> inside <mxGraphModel> are forbidden in {source_name}."
        )

    try:
        root = ET.fromstring(raw_xml)
    except ET.ParseError as exc:
        raise ValueError(f"Malformed Draw.io XML in {source_name}: {exc}") from exc

    if root.tag == "mxfile":
        if str(root.attrib.get("compressed", "")).strip().lower() == "true":
            raise ValueError(
                f"DRAWIO_CHARTJUNK_OR_COMPRESSED: compressed='true' is forbidden in {source_name}; save uncompressed raw XML."
            )
        diag = root.find("diagram")
        if diag is None:
            raise ValueError(f"EMPTY_DIAGRAM_MODEL: missing <diagram> in {source_name}.")
        model = diag.find("mxGraphModel")
        if model is None:
            raise ValueError(
                f"DRAWIO_CHARTJUNK_OR_COMPRESSED: <diagram> in {source_name} contains compressed payload instead of <mxGraphModel>."
            )
    elif root.tag == "mxGraphModel":
        model = root
    else:
        raise ValueError(f"Unexpected root XML element <{root.tag}> in {source_name}.")

    if str(model.attrib.get("shadow", "0")).strip() == "1":
        raise ValueError(f"DRAWIO_CHARTJUNK_OR_COMPRESSED: mxGraphModel shadow='1' is forbidden in {source_name}.")

    seen_ids: set[str] = set()
    content_cells = 0

    for cell in model.findall(".//mxCell"):
        cid = cell.attrib.get("id", "")
        if cid in DRAWIO_RESERVED_JS_PROTOTYPE_IDS:
            raise ValueError(
                f'DRAWIO_RESERVED_CELL_ID: mxCell id="{cid}" in {source_name} collides with JavaScript prototype '
                "(crashes Draw.io with 'd.setId is not a function'). Add a prefix such as 'node_' or 'op_'."
            )
        if cid:
            if cid in seen_ids:
                raise ValueError(f'Duplicate mxCell id="{cid}" in {source_name}.')
            seen_ids.add(cid)

        st = _parse_drawio_style(cell.attrib.get("style", ""))
        for bad_key in ("shadow", "sketch", "glass"):
            if st.get(bad_key) == "1":
                raise ValueError(
                    f"DRAWIO_CHARTJUNK_OR_COMPRESSED: style '{bad_key}=1' on cell '{cid}' is forbidden in {source_name}."
                )
        grad = st.get("gradientColor", "").strip().lower()
        if grad and grad != "none":
            raise ValueError(
                f"DRAWIO_CHARTJUNK_OR_COMPRESSED: gradientColor='{grad}' on cell '{cid}' is forbidden in {source_name}."
            )
        fill_c = st.get("fillColor", "").strip().upper()
        stroke_c = st.get("strokeColor", "").strip().upper()
        if (
            fill_c.startswith("#")
            and fill_c not in {"#FFFFFF", "#000000", "#333333"}
            and stroke_c in {"#000000", "#000"}
        ):
            raise ValueError(
                f"DRAWIO_CHARTJUNK_OR_COMPRESSED: cell '{cid}' pairs pale fill {fill_c} with pure black stroke #000000; "
                "use a darker same-hue stroke per Eureka-Nature-Baseline."
            )

        val_raw = cell.attrib.get("value", "")
        plain = _strip_html_tags(val_raw).strip()
        if plain:
            if _IN_FIGURE_TITLE_TEXT_RE.match(plain):
                raise ValueError(
                    f"IN_FIGURE_TITLE_FORBIDDEN: cell '{cid}' embeds figure title {plain!r}; titles belong in figure-manifest.json."
                )
            if _PAREN_PANEL_LABEL_RE.match(plain):
                raise ValueError(
                    f"PANEL_LABEL_VIOLATION: cell '{cid}' uses parenthesized label {plain!r}; use 8pt bold lowercase 'a, b, c'."
                )

        if cid not in {"0", "1"} and (cell.attrib.get("vertex") == "1" or cell.attrib.get("edge") == "1"):
            content_cells += 1

    if content_cells == 0:
        raise ValueError(f"EMPTY_DIAGRAM_MODEL: {source_name} has zero vertex/edge cells.")

    return model


def _rich_value_to_svg_tspans(raw_value: str, base_x: float, base_y: float, font_size: float) -> str:
    """Convert Draw.io HTML-escaped rich text (`<b>`, `<i>`, `<sub>`, `<sup>`, `<br>`) into live SVG `<text>`."""
    unesc = raw_value or ""
    lines = re.split(r"(?:<br\s*/?>|&#10;|\n)", unesc, flags=re.IGNORECASE)
    lines = [ln for ln in lines if ln.strip() or len(lines) == 1]
    if not lines:
        return ""
    line_h = font_size * 1.24
    start_y = base_y - 0.5 * (len(lines) - 1) * line_h
    token_re = re.compile(r"(<(/?)(b|i|sub|sup)>)", re.IGNORECASE)

    tspan_lines: list[str] = []
    for li, ln in enumerate(lines):
        ly = start_y + li * line_h
        bold = italic = sub = sup = False
        segs: list[str] = []
        pos = 0
        for m in token_re.finditer(ln):
            chunk = _strip_html_tags(ln[pos : m.start()])
            if chunk:
                attrs = []
                if bold:
                    attrs.append('font-weight="bold"')
                if italic:
                    attrs.append('font-style="italic"')
                if sub:
                    attrs.append(f'font-size="{font_size * 0.75:.2f}" baseline-shift="sub"')
                elif sup:
                    attrs.append(f'font-size="{font_size * 0.75:.2f}" baseline-shift="super"')
                attr_s = (" " + " ".join(attrs)) if attrs else ""
                segs.append(f"<tspan{attr_s}>{html.escape(chunk)}</tspan>")
            closing = m.group(2) == "/"
            tag = m.group(3).lower()
            if tag == "b":
                bold = not closing
            elif tag == "i":
                italic = not closing
            elif tag == "sub":
                sub = not closing
            elif tag == "sup":
                sup = not closing
            pos = m.end()
        tail = _strip_html_tags(ln[pos:])
        if tail:
            attrs = []
            if bold:
                attrs.append('font-weight="bold"')
            if italic:
                attrs.append('font-style="italic"')
            if sub:
                attrs.append(f'font-size="{font_size * 0.75:.2f}" baseline-shift="sub"')
            elif sup:
                attrs.append(f'font-size="{font_size * 0.75:.2f}" baseline-shift="super"')
            attr_s = (" " + " ".join(attrs)) if attrs else ""
            segs.append(f"<tspan{attr_s}>{html.escape(tail)}</tspan>")
        inner = "".join(segs) if segs else html.escape(_strip_html_tags(ln))
        tspan_lines.append(f'<tspan x="{base_x:.2f}" y="{ly:.2f}">{inner}</tspan>')
    return "".join(tspan_lines)


def _extract_drawio_geometry(model: ET.Element) -> tuple[list[dict[str, Any]], list[dict[str, Any]], tuple[float, float, float, float]]:
    cells_by_id: dict[str, ET.Element] = {}
    for c in model.findall(".//mxCell"):
        cid = c.attrib.get("id", "")
        if cid:
            cells_by_id[cid] = c

    def _parent_offset(cid: str, visited: set[str] | None = None) -> tuple[float, float]:
        vis = visited or set()
        if cid in vis or cid not in cells_by_id:
            return (0.0, 0.0)
        vis.add(cid)
        cell = cells_by_id[cid]
        pid = cell.attrib.get("parent", "")
        px, py = _parent_offset(pid, vis) if pid and pid not in {"0", "1"} else (0.0, 0.0)
        if pid and pid in cells_by_id and pid not in {"0", "1"}:
            pcell = cells_by_id[pid]
            pgeom = pcell.find("mxGeometry")
            if pgeom is not None:
                px += float(pgeom.attrib.get("x", "0") or 0.0)
                py += float(pgeom.attrib.get("y", "0") or 0.0)
        return (px, py)

    vertices: list[dict[str, Any]] = []
    vmap: dict[str, dict[str, Any]] = {}
    min_x, min_y, max_x, max_y = 1e9, 1e9, -1e9, -1e9

    for cell in model.findall(".//mxCell"):
        cid = cell.attrib.get("id", "")
        if cid in {"0", "1"} or cell.attrib.get("vertex") != "1":
            continue
        st = _parse_drawio_style(cell.attrib.get("style", ""))
        geom = cell.find("mxGeometry")
        if geom is None:
            continue
        if geom.attrib.get("relative") == "1" and cell.attrib.get("parent") in cells_by_id:
            parent_cell = cells_by_id[cell.attrib["parent"]]
            if parent_cell.attrib.get("edge") == "1":
                continue  # Handled with edges below
        ox, oy = _parent_offset(cid)
        x = ox + float(geom.attrib.get("x", "0") or 0.0)
        y = oy + float(geom.attrib.get("y", "0") or 0.0)
        w = max(1.0, float(geom.attrib.get("width", "80") or 80.0))
        h = max(1.0, float(geom.attrib.get("height", "36") or 36.0))
        is_container = (
            "swimlane" in st
            or st.get("container") == "1"
            or st.get("fillColor", "").upper() in {"#F5F5F5", "#F2F2F2", "#FAFAFA", "#EEEEEE"}
            and w * h >= 18000
        )
        v_obj = {
            "id": cid,
            "value": cell.attrib.get("value", ""),
            "style": st,
            "x": x,
            "y": y,
            "w": w,
            "h": h,
            "z_tier": 0 if is_container else (3 if "text" in st else 1),
        }
        vertices.append(v_obj)
        vmap[cid] = v_obj
        min_x, min_y = min(min_x, x), min(min_y, y)
        max_x, max_y = max(max_x, x + w), max(max_y, y + h)

    edges: list[dict[str, Any]] = []
    edge_labels_by_parent: dict[str, list[ET.Element]] = {}
    for cell in model.findall(".//mxCell"):
        pid = cell.attrib.get("parent", "")
        if cell.attrib.get("vertex") == "1" and pid in cells_by_id and cells_by_id[pid].attrib.get("edge") == "1":
            edge_labels_by_parent.setdefault(pid, []).append(cell)

    for cell in model.findall(".//mxCell"):
        cid = cell.attrib.get("id", "")
        if cell.attrib.get("edge") != "1":
            continue
        st = _parse_drawio_style(cell.attrib.get("style", ""))
        geom = cell.find("mxGeometry")
        ox, oy = _parent_offset(cid)
        src_id = cell.attrib.get("source", "")
        tgt_id = cell.attrib.get("target", "")

        sx = sy = tx = ty = None
        if src_id in vmap:
            sv = vmap[src_id]
            ex_x = float(st.get("exitX", "1.0" if (tgt_id in vmap and vmap[tgt_id]["x"] >= sv["x"]) else "0.5"))
            ex_y = float(st.get("exitY", "0.5" if (tgt_id in vmap and abs(vmap[tgt_id]["y"] - sv["y"]) < sv["h"]) else "1.0"))
            sx = sv["x"] + ex_x * sv["w"] + float(st.get("exitDx", "0") or 0.0)
            sy = sv["y"] + ex_y * sv["h"] + float(st.get("exitDy", "0") or 0.0)
        if tgt_id in vmap:
            tv = vmap[tgt_id]
            en_x = float(st.get("entryX", "0.0" if (src_id in vmap and vmap[src_id]["x"] <= tv["x"]) else "0.5"))
            en_y = float(st.get("entryY", "0.5" if (src_id in vmap and abs(vmap[src_id]["y"] - tv["y"]) < tv["h"]) else "0.0"))
            tx = tv["x"] + en_x * tv["w"] + float(st.get("entryDx", "0") or 0.0)
            ty = tv["y"] + en_y * tv["h"] + float(st.get("entryDy", "0") or 0.0)

        waypoints: list[tuple[float, float]] = []
        if geom is not None:
            for pt in geom.findall("mxPoint"):
                role = pt.attrib.get("as", "")
                px = ox + float(pt.attrib.get("x", "0") or 0.0)
                py = oy + float(pt.attrib.get("y", "0") or 0.0)
                if role == "sourcePoint" and sx is None:
                    sx, sy = px, py
                elif role == "targetPoint" and tx is None:
                    tx, ty = px, py
            arr = geom.find("Array")
            if arr is not None:
                for pt in arr.findall("mxPoint"):
                    waypoints.append((ox + float(pt.attrib.get("x", "0") or 0.0), oy + float(pt.attrib.get("y", "0") or 0.0)))

        if sx is None or sy is None or tx is None or ty is None:
            continue

        pts_chain: list[tuple[float, float]] = [(sx, sy)]
        if waypoints:
            pts_chain.extend(waypoints)
        elif st.get("edgeStyle") == "orthogonalEdgeStyle" and abs(sx - tx) > 2.0 and abs(sy - ty) > 2.0:
            mid_x = 0.5 * (sx + tx)
            pts_chain.extend([(mid_x, sy), (mid_x, ty)])
        pts_chain.append((tx, ty))

        for px, py in pts_chain:
            min_x, min_y = min(min_x, px), min(min_y, py)
            max_x, max_y = max(max_x, px), max(max_y, py)

        lbl_texts = [cell.attrib.get("value", "")] if cell.attrib.get("value") else []
        for lcell in edge_labels_by_parent.get(cid, []):
            if lcell.attrib.get("value"):
                lbl_texts.append(lcell.attrib["value"])

        edges.append({
            "id": cid,
            "points": pts_chain,
            "style": st,
            "labels": [t for t in lbl_texts if t.strip()],
        })

    if min_x > max_x:
        min_x, min_y, max_x, max_y = 0.0, 0.0, 600.0, 240.0
    pad = 14.0
    bbox = (min_x - pad, min_y - pad, (max_x - min_x) + 2 * pad, (max_y - min_y) + 2 * pad)
    vertices.sort(key=lambda v: v["z_tier"])
    return vertices, edges, bbox


def render_drawio_to_clean_svg(model: ET.Element, *, width_mm: float = 183.0) -> tuple[str, tuple[float, float]]:
    """Render validated `<mxGraphModel>` into a Nature-compliant editable Clean Academic SVG."""
    vertices, edges, (bx, by, bw, bh) = _extract_drawio_geometry(model)
    w_mm = min(183.0, max(45.0, float(width_mm)))
    h_mm = min(MAX_HEIGHT_MM, max(24.0, w_mm * (bh / max(1.0, bw))))
    w_pt = w_mm * MM * 72.0
    h_pt = h_mm * MM * 72.0

    svg_lines: list[str] = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        (
            f'<svg xmlns="http://www.w3.org/2000/svg" '
            f'width="{w_pt:.2f}pt" height="{h_pt:.2f}pt" '
            f'viewBox="{bx:.2f} {by:.2f} {bw:.2f} {bh:.2f}">'
        ),
        "  <defs>",
        (
            '    <marker id="eureka-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" '
            'markerWidth="6" markerHeight="6" orient="auto-start-reverse">'
        ),
        '      <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#555555"/>',
        "    </marker>",
        "  </defs>",
        f'  <rect x="{bx:.2f}" y="{by:.2f}" width="{bw:.2f}" height="{bh:.2f}" fill="#FFFFFF"/>',
    ]

    text_overlays: list[str] = []

    for v in vertices:
        st = v["style"]
        x, y, w, h = v["x"], v["y"], v["w"], v["h"]
        is_text_only = "text" in st
        fill = st.get("fillColor", "none" if is_text_only else "#DAE8FC")
        stroke = st.get("strokeColor", "none" if is_text_only else "#6C8EBF")
        if fill.lower() == "none":
            fill_attr = "none"
        else:
            fill_attr = fill
        stroke_attr = "none" if stroke.lower() == "none" else stroke
        sw = float(st.get("strokeWidth", "1.0") or 1.0)
        sw = min(1.8, max(0.55, sw * 0.75))
        dash_attr = ' stroke-dasharray="5,3"' if st.get("dashed") == "1" else ""
        opacity_val = float(st.get("opacity", "100") or 100.0) / 100.0
        op_attr = f' fill-opacity="{opacity_val:.2f}"' if opacity_val < 0.99 else ""

        shape = st.get("shape", "")
        if not is_text_only:
            if "ellipse" in st or shape == "ellipse":
                svg_lines.append(
                    f'  <ellipse cx="{x + 0.5 * w:.2f}" cy="{y + 0.5 * h:.2f}" '
                    f'rx="{0.5 * w:.2f}" ry="{0.5 * h:.2f}" '
                    f'fill="{fill_attr}" stroke="{stroke_attr}" stroke-width="{sw:.2f}"{dash_attr}{op_attr}/>'
                )
            elif "rhombus" in st or shape == "rhombus":
                pts = f"{x + 0.5 * w:.2f},{y:.2f} {x + w:.2f},{y + 0.5 * h:.2f} {x + 0.5 * w:.2f},{y + h:.2f} {x:.2f},{y + 0.5 * h:.2f}"
                svg_lines.append(
                    f'  <polygon points="{pts}" fill="{fill_attr}" stroke="{stroke_attr}" stroke-width="{sw:.2f}"{dash_attr}{op_attr}/>'
                )
            elif shape == "parallelogram":
                dx = min(0.22 * w, 18.0)
                pts = f"{x + dx:.2f},{y:.2f} {x + w:.2f},{y:.2f} {x + w - dx:.2f},{y + h:.2f} {x:.2f},{y + h:.2f}"
                svg_lines.append(
                    f'  <polygon points="{pts}" fill="{fill_attr}" stroke="{stroke_attr}" stroke-width="{sw:.2f}"{dash_attr}{op_attr}/>'
                )
            elif shape == "hexagon":
                dx = min(0.18 * w, 16.0)
                pts = (
                    f"{x + dx:.2f},{y:.2f} {x + w - dx:.2f},{y:.2f} {x + w:.2f},{y + 0.5 * h:.2f} "
                    f"{x + w - dx:.2f},{y + h:.2f} {x + dx:.2f},{y + h:.2f} {x:.2f},{y + 0.5 * h:.2f}"
                )
                svg_lines.append(
                    f'  <polygon points="{pts}" fill="{fill_attr}" stroke="{stroke_attr}" stroke-width="{sw:.2f}"{dash_attr}{op_attr}/>'
                )
            else:
                rx = 0.0
                if st.get("rounded") == "1":
                    arc = float(st.get("arcSize", "12") or 12.0)
                    rx = min(0.5 * min(w, h), (arc / 100.0) * min(w, h))
                svg_lines.append(
                    f'  <rect x="{x:.2f}" y="{y:.2f}" width="{w:.2f}" height="{h:.2f}" '
                    f'rx="{rx:.2f}" ry="{rx:.2f}" fill="{fill_attr}" stroke="{stroke_attr}" stroke-width="{sw:.2f}"{dash_attr}{op_attr}/>'
                )

        if v["value"] and _strip_html_tags(v["value"]).strip():
            fsize = float(st.get("fontSize", "11") or 11.0)
            fcol = st.get("fontColor", "#333333")
            fstyle_bits = int(st.get("fontStyle", "0") or 0) if str(st.get("fontStyle", "0")).isdigit() else 0
            fw = "bold" if (fstyle_bits & 1) else "normal"
            fs = "italic" if (fstyle_bits & 2) else "normal"
            align = st.get("align", "center")
            anchor = "start" if align == "left" else ("end" if align == "right" else "middle")
            tx = (x + 6.0) if align == "left" else ((x + w - 6.0) if align == "right" else (x + 0.5 * w))
            if "swimlane" in st:
                start_sz = float(st.get("startSize", "24") or 24.0)
                ty = y + 0.5 * start_sz + 0.32 * fsize
            else:
                ty = y + 0.5 * h + 0.34 * fsize
            tspans = _rich_value_to_svg_tspans(v["value"], tx, ty, fsize)
            if tspans:
                text_overlays.append(
                    f'  <text font-family="{SANS_FONT_STACK_SVG}" font-size="{fsize:.1f}" '
                    f'font-weight="{fw}" font-style="{fs}" fill="{fcol}" text-anchor="{anchor}">{tspans}</text>'
                )

    for e in edges:
        st = e["style"]
        pts = e["points"]
        scol = st.get("strokeColor", "#555555")
        if scol.lower() == "none":
            scol = "#555555"
        sw = min(1.6, max(0.65, float(st.get("strokeWidth", "1.2") or 1.2) * 0.75))
        dash_attr = ' stroke-dasharray="5,3"' if st.get("dashed") == "1" else ""
        end_arrow = st.get("endArrow", "classic")
        marker_attr = "" if end_arrow == "none" else ' marker-end="url(#eureka-arrow)"'

        if st.get("curved") == "1" and len(pts) == 3:
            d_str = f"M {pts[0][0]:.2f} {pts[0][1]:.2f} Q {pts[1][0]:.2f} {pts[1][1]:.2f} {pts[2][0]:.2f} {pts[2][1]:.2f}"
            svg_lines.append(
                f'  <path d="{d_str}" fill="none" stroke="{scol}" stroke-width="{sw:.2f}"{dash_attr}{marker_attr}/>'
            )
        else:
            p_str = " ".join(f"{px:.2f},{py:.2f}" for px, py in pts)
            svg_lines.append(
                f'  <polyline points="{p_str}" fill="none" stroke="{scol}" stroke-width="{sw:.2f}"{dash_attr}{marker_attr}/>'
            )

        if e["labels"]:
            mid_idx = len(pts) // 2
            mx = 0.5 * (pts[mid_idx - 1][0] + pts[mid_idx][0])
            my = 0.5 * (pts[mid_idx - 1][1] + pts[mid_idx][1]) - 5.0
            lbl_str = " ".join(_strip_html_tags(t).strip() for t in e["labels"] if _strip_html_tags(t).strip())
            if lbl_str:
                text_overlays.append(
                    f'  <text x="{mx:.2f}" y="{my:.2f}" font-family="{SANS_FONT_STACK_SVG}" '
                    f'font-size="10.0" fill="#333333" text-anchor="middle">{html.escape(lbl_str)}</text>'
                )

    svg_lines.extend(text_overlays)
    svg_lines.append("</svg>\n")
    return "\n".join(svg_lines), (w_mm, h_mm)


def _hex_to_rgb_u8(hex_str: str, default: tuple[int, int, int] = (255, 255, 255)) -> tuple[int, int, int]:
    s = (hex_str or "").strip().lstrip("#")
    if len(s) == 3 and all(c in "0123456789abcdefABCDEF" for c in s):
        s = "".join(c * 2 for c in s)
    if len(s) == 6 and all(c in "0123456789abcdefABCDEF" for c in s):
        return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
    return default


# Compact 5x7 bitmap glyph table (7 base-32 row digits, 5 bits/row) for pure-stdlib Tier 3 PNG fallback
_GLYPHS_5X7: dict[str, str] = {
    "A": "EHHVHHH", "B": "UHHUHHU", "C": "EHGGGHE", "D": "UHHHHHU", "E": "VGGUGGV",
    "F": "VGGUGGG", "G": "EHGGNHE", "H": "HHHVHHH", "I": "E44444E", "J": "7222IIE",
    "K": "HIKOKIH", "L": "GGGGGGV", "M": "HRLLHHH", "N": "HPLJHHH", "O": "EHHHHHE",
    "P": "UHHUGGG", "Q": "EHHHLID", "R": "UHHUKIH", "S": "FGGE11U", "T": "V444444",
    "U": "HHHHHHE", "V": "HHHHHA4", "W": "HHHLLRH", "X": "HHA4AHH", "Y": "HHA4444",
    "Z": "V1248GV", "0": "EHJLPHE", "1": "4C4444E", "2": "EH168GV", "3": "EH161HE",
    "4": "26AIV22", "5": "VGGE1HE", "6": "68GUEHE", "7": "V124888", "8": "EHHEHHE",
    "9": "EHHE12C", "+": "044V440", "-": "000V000", "*": "00A4A00", "×": "0HA4AH0",
    "⊕": "ELLVLLE", "⊗": "ELAVALE", ":": "0040040", ".": "0000040", ",": "0000048",
    "/": "11248GG", "(": "2488842", ")": "8422248", "[": "E88888E", "]": "E22222E",
    "_": "000000V", "=": "00V0V00", "&": "CIIA4JE", "%": "I248I00", "?": "EH12404",
}


def _html_to_mpl_text(raw_value: str) -> str:
    txt = html.unescape(raw_value or "")
    txt = re.sub(r"(?:<br\s*/?>|\r?\n)", "\n", txt, flags=re.IGNORECASE)
    txt = re.sub(
        r"<i>\s*([A-Za-z])\s*</i>\s*<sub>\s*([A-Za-z0-9+-]+)\s*</sub>",
        r"$\1_{\2}$",
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(
        r"([A-Za-z0-9])\s*<sub>\s*([A-Za-z0-9+-]+)\s*</sub>",
        r"$\1_{\2}$",
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(
        r"([A-Za-z0-9])\s*<sup>\s*([A-Za-z0-9+-]+)\s*</sup>",
        r"$\1^{\2}$",
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(r"<i>\s*([A-Za-z])\s*</i>", r"$\1$", txt, flags=re.IGNORECASE)
    txt = re.sub(r"<[^>]+>", "", txt)
    txt = txt.replace("\u2295", r"$\oplus$").replace("\u2297", r"$\otimes$")
    return txt.strip()


def _render_drawio_via_matplotlib(
    model: ET.Element,
    out_pdf: Path,
    out_png: Path,
    *,
    width_mm: float = 183.0,
    write_pdf: bool = True,
) -> bool:
    """High-DPI vector+raster architecture diagram renderer using Matplotlib TrueType & vector patches."""
    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") == "1":
        return False
    try:
        mpl, plt, _ = _load_mpl()
        from matplotlib.patches import Ellipse, FancyArrowPatch, FancyBboxPatch, Polygon, Rectangle
    except Exception:
        return False

    apply_nature_style("nature")
    mpl.rcParams["pdf.fonttype"] = 42
    mpl.rcParams["ps.fonttype"] = 42

    vertices, edges, (bx, by, bw, bh) = _extract_drawio_geometry(model)
    w_mm = min(183.0, max(45.0, float(width_mm)))
    h_mm = min(MAX_HEIGHT_MM, max(24.0, w_mm * (bh / max(1.0, bw))))
    pt_per_unit = (w_mm * MM * 72.0) / max(1.0, bw)

    fig = plt.figure(figsize=(w_mm * MM, h_mm * MM), facecolor="#FFFFFF", layout="none")
    ax = fig.add_axes([0.0, 0.0, 1.0, 1.0], facecolor="#FFFFFF")
    ax.set_xlim(0.0, bw)
    ax.set_ylim(0.0, bh)
    ax.set_aspect("equal")
    ax.axis("off")

    mx = lambda px: float(px) - bx
    my = lambda py: (by + bh) - float(py)

    try:
        for zi, v in enumerate(vertices):
            st = v["style"]
            x, y, w, h = v["x"], v["y"], v["w"], v["h"]
            is_text_only = "text" in st
            fill_raw = st.get("fillColor", "none" if is_text_only else "#DAE8FC")
            stroke_raw = st.get("strokeColor", "none" if is_text_only else "#6C8EBF")
            fc = "none" if fill_raw.lower() == "none" else fill_raw
            ec = "none" if stroke_raw.lower() == "none" else stroke_raw
            sw = min(1.4, max(0.55, float(st.get("strokeWidth", "1.0") or 1.0) * 0.70))
            ls = (0, (4.0, 2.4)) if st.get("dashed") == "1" else "-"
            alpha = max(0.05, min(1.0, float(st.get("opacity", "100") or 100.0) / 100.0))
            z_base = 1.0 if v["z_tier"] == 0 else 2.0 + 0.001 * zi

            shape = st.get("shape", "")
            if not is_text_only:
                if "ellipse" in st or shape == "ellipse":
                    patch: Any = Ellipse(
                        (mx(x + 0.5 * w), my(y + 0.5 * h)),
                        width=w,
                        height=h,
                        facecolor=fc,
                        edgecolor=ec,
                        linewidth=sw,
                        linestyle=ls,
                        alpha=alpha,
                        zorder=z_base,
                    )
                    ax.add_patch(patch)
                elif "rhombus" in st or shape == "rhombus":
                    pts_poly = [
                        (mx(x + 0.5 * w), my(y)),
                        (mx(x + w), my(y + 0.5 * h)),
                        (mx(x + 0.5 * w), my(y + h)),
                        (mx(x), my(y + 0.5 * h)),
                    ]
                    ax.add_patch(
                        Polygon(pts_poly, closed=True, facecolor=fc, edgecolor=ec, linewidth=sw, linestyle=ls, alpha=alpha, zorder=z_base)
                    )
                elif shape == "parallelogram":
                    dx = min(0.22 * w, 18.0)
                    pts_poly = [
                        (mx(x + dx), my(y)),
                        (mx(x + w), my(y)),
                        (mx(x + w - dx), my(y + h)),
                        (mx(x), my(y + h)),
                    ]
                    ax.add_patch(
                        Polygon(pts_poly, closed=True, facecolor=fc, edgecolor=ec, linewidth=sw, linestyle=ls, alpha=alpha, zorder=z_base)
                    )
                elif shape == "hexagon":
                    dx = min(0.18 * w, 16.0)
                    pts_poly = [
                        (mx(x + dx), my(y)),
                        (mx(x + w - dx), my(y)),
                        (mx(x + w), my(y + 0.5 * h)),
                        (mx(x + w - dx), my(y + h)),
                        (mx(x + dx), my(y + h)),
                        (mx(x), my(y + 0.5 * h)),
                    ]
                    ax.add_patch(
                        Polygon(pts_poly, closed=True, facecolor=fc, edgecolor=ec, linewidth=sw, linestyle=ls, alpha=alpha, zorder=z_base)
                    )
                elif st.get("rounded") == "1":
                    arc = float(st.get("arcSize", "12") or 12.0)
                    rx = min(0.48 * min(w, h), (arc / 100.0) * min(w, h))
                    ax.add_patch(
                        FancyBboxPatch(
                            (mx(x), my(y + h)),
                            w,
                            h,
                            boxstyle=f"round,pad=0.0,rounding_size={rx:.2f}",
                            facecolor=fc,
                            edgecolor=ec,
                            linewidth=sw,
                            linestyle=ls,
                            alpha=alpha,
                            zorder=z_base,
                        )
                    )
                else:
                    ax.add_patch(
                        Rectangle(
                            (mx(x), my(y + h)),
                            w,
                            h,
                            facecolor=fc,
                            edgecolor=ec,
                            linewidth=sw,
                            linestyle=ls,
                            alpha=alpha,
                            zorder=z_base,
                        )
                    )

            if v["value"] and _strip_html_tags(v["value"]).strip():
                raw_fs = float(st.get("fontSize", "11") or 11.0)
                font_pt = max(5.4, min(8.2, raw_fs * pt_per_unit * 0.92))
                fcol = st.get("fontColor", "#333333")
                fstyle_bits = int(st.get("fontStyle", "0") or 0) if str(st.get("fontStyle", "0")).isdigit() else 0
                has_b_tag = bool(re.search(r"<b>", html.unescape(v["value"]), flags=re.IGNORECASE))
                fw = "bold" if ((fstyle_bits & 1) or has_b_tag) else "normal"
                fstyle = "italic" if (fstyle_bits & 2) else "normal"
                align = st.get("align", "center")
                ha = "left" if align == "left" else ("right" if align == "right" else "center")
                tx = mx(x + 5.0) if align == "left" else (mx(x + w - 5.0) if align == "right" else mx(x + 0.5 * w))
                if "swimlane" in st:
                    start_sz = float(st.get("startSize", "24") or 24.0)
                    ty = my(y + 0.5 * start_sz)
                else:
                    ty = my(y + 0.5 * h)
                rich_lbl = _html_to_mpl_text(v["value"])
                lbl_bg = st.get("labelBackgroundColor", "#FFFFFF" if is_text_only else "")
                txt_bbox = (
                    {"facecolor": lbl_bg, "edgecolor": "none", "pad": 0.65, "alpha": 0.92}
                    if (lbl_bg and lbl_bg.lower() != "none")
                    else None
                )
                try:
                    ax.text(tx, ty, rich_lbl, ha=ha, va="center", fontsize=font_pt, fontweight=fw, fontstyle=fstyle, color=fcol, bbox=txt_bbox, zorder=5.2)
                except Exception:
                    ax.text(tx, ty, _strip_html_tags(v["value"]).strip(), ha=ha, va="center", fontsize=font_pt, fontweight=fw, color=fcol, bbox=txt_bbox, zorder=5.2)

        for e in edges:
            st = e["style"]
            pts = e["points"]
            scol = st.get("strokeColor", "#555555")
            if scol.lower() == "none":
                scol = "#555555"
            sw = min(1.3, max(0.60, float(st.get("strokeWidth", "1.2") or 1.2) * 0.65))
            ls = (0, (3.8, 2.2)) if st.get("dashed") == "1" else "-"
            end_arrow = st.get("endArrow", "classic")

            m_pts = [(mx(px), my(py)) for px, py in pts]
            if len(m_pts) >= 2:
                if end_arrow == "none":
                    ax.plot([p[0] for p in m_pts], [p[1] for p in m_pts], color=scol, linewidth=sw, linestyle=ls, zorder=3.2)
                else:
                    if len(m_pts) > 2:
                        ax.plot([p[0] for p in m_pts[:-1]], [p[1] for p in m_pts[:-1]], color=scol, linewidth=sw, linestyle=ls, zorder=3.2)
                    p0, p1 = m_pts[-2], m_pts[-1]
                    if math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 0.5:
                        conn = "arc3,rad=0.22" if (st.get("curved") == "1" and len(m_pts) == 2) else "arc3,rad=0.0"
                        arr = FancyArrowPatch(
                            p0,
                            p1,
                            arrowstyle="-|>",
                            mutation_scale=7.5,
                            facecolor=scol,
                            edgecolor=scol,
                            linewidth=sw,
                            linestyle=ls,
                            connectionstyle=conn,
                            shrinkA=0.0,
                            shrinkB=0.5,
                            zorder=3.5,
                        )
                        ax.add_patch(arr)

            if e["labels"]:
                mid_idx = len(pts) // 2
                emx = mx(0.5 * (pts[mid_idx - 1][0] + pts[mid_idx][0]))
                emy = my(0.5 * (pts[mid_idx - 1][1] + pts[mid_idx][1]) - 5.0)
                lbl_str = " ".join(_html_to_mpl_text(t) for t in e["labels"] if _strip_html_tags(t).strip())
                if lbl_str:
                    edge_fs = max(5.2, min(6.8, 10.0 * pt_per_unit * 0.88))
                    ax.text(
                        emx,
                        emy,
                        lbl_str,
                        ha="center",
                        va="bottom",
                        fontsize=edge_fs,
                        color="#333333",
                        bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.5, "alpha": 0.86},
                        zorder=5.2,
                    )

        tmp_png = out_png.with_suffix(".png.tmp")
        fig.savefig(str(tmp_png), format="png", dpi=600, facecolor="#FFFFFF", edgecolor="none")
        os.replace(tmp_png, out_png)

        if write_pdf:
            tmp_pdf = out_pdf.with_suffix(".pdf.tmp")
            fig.savefig(str(tmp_pdf), format="pdf", dpi=600, facecolor="#FFFFFF", edgecolor="none")
            os.replace(tmp_pdf, out_pdf)
        return True
    except Exception:
        return False
    finally:
        plt.close(fig)


def _rasterize_drawio_preview_stdlib(model: ET.Element, png_path: Path, *, target_w: int = 1152) -> None:
    """Zero-dependency pure-stdlib software rasterizer with 5x7 readable bitmap font and filled triangle arrowheads."""
    vertices, edges, (bx, by, bw, bh) = _extract_drawio_geometry(model)
    w_px = max(360, min(1800, int(target_w)))
    scale = w_px / max(1.0, bw)
    h_px = max(140, min(1400, int(round(bh * scale))))
    buf = [bytearray(b"\xff\xff\xff" * w_px) for _ in range(h_px)]

    def _set_px(px: int, py: int, rgb: tuple[int, int, int]) -> None:
        if 0 <= px < w_px and 0 <= py < h_px:
            off = 3 * px
            row = buf[py]
            row[off], row[off + 1], row[off + 2] = rgb[0], rgb[1], rgb[2]

    def _draw_line(
        x0: float,
        y0: float,
        x1: float,
        y1: float,
        rgb: tuple[int, int, int],
        thick: int = 1,
        dashed: bool = False,
    ) -> None:
        ix0, iy0 = int(round((x0 - bx) * scale)), int(round((y0 - by) * scale))
        ix1, iy1 = int(round((x1 - bx) * scale)), int(round((y1 - by) * scale))
        steps = max(abs(ix1 - ix0), abs(iy1 - iy0), 1)
        for s in range(steps + 1):
            if dashed and ((s // 6) % 2 == 1):
                continue
            cx = ix0 + (ix1 - ix0) * s // steps
            cy = iy0 + (iy1 - iy0) * s // steps
            for dy in range(-thick // 2, thick // 2 + 1):
                for dx in range(-thick // 2, thick // 2 + 1):
                    _set_px(cx + dx, cy + dy, rgb)

    def _fill_triangle(
        p0: tuple[float, float],
        p1: tuple[float, float],
        p2: tuple[float, float],
        rgb: tuple[int, int, int],
    ) -> None:
        min_tx = max(0, int(math.floor(min(p0[0], p1[0], p2[0]))))
        max_tx = min(w_px - 1, int(math.ceil(max(p0[0], p1[0], p2[0]))))
        min_ty = max(0, int(math.floor(min(p0[1], p1[1], p2[1]))))
        max_ty = min(h_px - 1, int(math.ceil(max(p0[1], p1[1], p2[1]))))
        area = (p1[0] - p0[0]) * (p2[1] - p0[1]) - (p1[1] - p0[1]) * (p2[0] - p0[0])
        if abs(area) < 1e-6:
            return
        sign = 1.0 if area > 0 else -1.0
        for py in range(min_ty, max_ty + 1):
            fy = py + 0.5
            for px in range(min_tx, max_tx + 1):
                fx = px + 0.5
                e0 = ((p1[0] - p0[0]) * (fy - p0[1]) - (p1[1] - p0[1]) * (fx - p0[0])) * sign
                e1 = ((p2[0] - p1[0]) * (fy - p1[1]) - (p2[1] - p1[1]) * (fx - p1[0])) * sign
                e2 = ((p0[0] - p2[0]) * (fy - p2[1]) - (p0[1] - p2[1]) * (fx - p2[0])) * sign
                if e0 >= -0.01 and e1 >= -0.01 and e2 >= -0.01:
                    _set_px(px, py, rgb)

    def _draw_text_block(
        cx_px: int,
        cy_px: int,
        text_str: str,
        rgb: tuple[int, int, int],
        max_w_px: int,
    ) -> None:
        lines = [ln.strip() for ln in text_str.splitlines() if ln.strip()]
        if not lines:
            return
        longest = max(len(ln) for ln in lines)
        g_scale = 2 if (longest * 12 <= max(36, max_w_px - 6)) else 1
        adv_x = 6 * g_scale
        adv_y = 9 * g_scale
        total_h = len(lines) * adv_y - 2 * g_scale
        top_y = cy_px - total_h // 2

        for li, ln in enumerate(lines):
            max_chars = max(1, (max_w_px - 4) // max(1, adv_x)) if max_w_px > 0 else len(ln)
            clipped = ln[:max_chars]
            line_w = len(clipped) * adv_x - g_scale
            start_x = cx_px - line_w // 2
            ly = top_y + li * adv_y
            for ci, ch in enumerate(clipped):
                if ch == " ":
                    continue
                glyph = _GLYPHS_5X7.get(ch) or _GLYPHS_5X7.get(ch.upper()) or _GLYPHS_5X7["?"]
                gx0 = start_x + ci * adv_x
                for r_idx, row_tok in enumerate(glyph):
                    bits = int(row_tok, 32)
                    for c_idx in range(5):
                        if (bits >> (4 - c_idx)) & 1:
                            for sy in range(g_scale):
                                for sx in range(g_scale):
                                    _set_px(gx0 + c_idx * g_scale + sx, ly + r_idx * g_scale + sy, rgb)

    for v in vertices:
        st = v["style"]
        is_text_only = "text" in st
        x0 = max(0, int(round((v["x"] - bx) * scale)))
        y0 = max(0, int(round((v["y"] - by) * scale)))
        x1 = min(w_px - 1, int(round((v["x"] + v["w"] - bx) * scale)))
        y1 = min(h_px - 1, int(round((v["y"] + v["h"] - by) * scale)))
        is_dashed = st.get("dashed") == "1"

        if not is_text_only:
            is_ellipse = "ellipse" in st or st.get("shape") == "ellipse"
            fill_s = st.get("fillColor", "#DAE8FC")
            if fill_s.lower() != "none":
                fr, fg, fb = _hex_to_rgb_u8(fill_s, (218, 232, 252))
                if is_ellipse:
                    ecx, ecy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
                    erx, ery = max(1.0, 0.5 * (x1 - x0)), max(1.0, 0.5 * (y1 - y0))
                    for py in range(y0, y1 + 1):
                        for px in range(x0, x1 + 1):
                            if ((px - ecx) / erx) ** 2 + ((py - ecy) / ery) ** 2 <= 1.0:
                                _set_px(px, py, (fr, fg, fb))
                else:
                    patch = bytes((fr, fg, fb)) * max(0, x1 - x0 + 1)
                    for py in range(y0, y1 + 1):
                        buf[py][3 * x0 : 3 * (x1 + 1)] = patch
            stroke_s = st.get("strokeColor", "#6C8EBF")
            if stroke_s.lower() != "none":
                srgb = _hex_to_rgb_u8(stroke_s, (108, 142, 191))
                if is_ellipse:
                    ecx, ecy = 0.5 * (x0 + x1), 0.5 * (y0 + y1)
                    erx, ery = max(1.0, 0.5 * (x1 - x0)), max(1.0, 0.5 * (y1 - y0))
                    erx_in, ery_in = max(0.5, erx - 2.0), max(0.5, ery - 2.0)
                    for py in range(max(0, y0 - 1), min(h_px - 1, y1 + 1) + 1):
                        for px in range(max(0, x0 - 1), min(w_px - 1, x1 + 1) + 1):
                            d_out = ((px - ecx) / erx) ** 2 + ((py - ecy) / ery) ** 2
                            d_in = ((px - ecx) / erx_in) ** 2 + ((py - ecy) / ery_in) ** 2
                            if d_out <= 1.05 and d_in >= 0.92:
                                _set_px(px, py, srgb)
                else:
                    _draw_line(v["x"], v["y"], v["x"] + v["w"], v["y"], srgb, 2, dashed=is_dashed)
                    _draw_line(v["x"], v["y"] + v["h"], v["x"] + v["w"], v["y"] + v["h"], srgb, 2, dashed=is_dashed)
                    _draw_line(v["x"], v["y"], v["x"], v["y"] + v["h"], srgb, 2, dashed=is_dashed)
                    _draw_line(v["x"] + v["w"], v["y"], v["x"] + v["w"], v["y"] + v["h"], srgb, 2, dashed=is_dashed)

        txt = _strip_html_tags(v["value"]).strip()
        if txt and not is_text_only:
            trgb = _hex_to_rgb_u8(st.get("fontColor", "#333333"), (51, 51, 51))
            cy_txt = (y0 + min(y1, y0 + 24)) // 2 if "swimlane" in st else (y0 + y1) // 2
            _draw_text_block((x0 + x1) // 2, cy_txt, txt, trgb, max(48, x1 - x0))

    for e in edges:
        pts = e["points"]
        st = e["style"]
        srgb = _hex_to_rgb_u8(st.get("strokeColor", "#555555"), (85, 85, 85))
        is_dashed = st.get("dashed") == "1"
        for i in range(len(pts) - 1):
            _draw_line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], srgb, 2, dashed=is_dashed)

        if st.get("endArrow", "classic") != "none" and len(pts) >= 2:
            tx_p = (pts[-1][0] - bx) * scale
            ty_p = (pts[-1][1] - by) * scale
            sx_p = (pts[-2][0] - bx) * scale
            sy_p = (pts[-2][1] - by) * scale
            dx_p, dy_p = tx_p - sx_p, ty_p - sy_p
            seg_len = math.hypot(dx_p, dy_p)
            if seg_len > 1.0:
                ux, uy = dx_p / seg_len, dy_p / seg_len
                head_len = max(8.0, min(14.0, 7.5 * scale))
                half_w = 0.52 * head_len
                bx_p, by_p = tx_p - head_len * ux, ty_p - head_len * uy
                left_pt = (bx_p - half_w * uy, by_p + half_w * ux)
                right_pt = (bx_p + half_w * uy, by_p - half_w * ux)
                _fill_triangle((tx_p, ty_p), left_pt, right_pt, srgb)

        if e["labels"]:
            mid_idx = len(pts) // 2
            emx = int(round((0.5 * (pts[mid_idx - 1][0] + pts[mid_idx][0]) - bx) * scale))
            emy = int(round((0.5 * (pts[mid_idx - 1][1] + pts[mid_idx][1]) - 8.0 - by) * scale))
            lbl_str = " ".join(_strip_html_tags(t).strip() for t in e["labels"] if _strip_html_tags(t).strip())
            if lbl_str:
                _draw_text_block(emx, emy, lbl_str, (51, 51, 51), 240)

    for v in vertices:
        st = v["style"]
        if "text" not in st:
            continue
        txt = _strip_html_tags(v["value"]).strip()
        if not txt:
            continue
        x0 = max(0, int(round((v["x"] - bx) * scale)))
        y0 = max(0, int(round((v["y"] - by) * scale)))
        x1 = min(w_px - 1, int(round((v["x"] + v["w"] - bx) * scale)))
        y1 = min(h_px - 1, int(round((v["y"] + v["h"] - by) * scale)))
        pad_w = min(max(12, len(txt) * 7), max(14, (x1 - x0) // 2))
        cx_t, cy_t = (x0 + x1) // 2, (y0 + y1) // 2
        kx0, kx1 = max(0, cx_t - pad_w), min(w_px - 1, cx_t + pad_w)
        ky0, ky1 = max(0, cy_t - 9), min(h_px - 1, cy_t + 9)
        wpatch = b"\xff\xff\xff" * max(0, kx1 - kx0 + 1)
        for py in range(ky0, ky1 + 1):
            buf[py][3 * kx0 : 3 * (kx1 + 1)] = wpatch
        trgb = _hex_to_rgb_u8(st.get("fontColor", "#333333"), (51, 51, 51))
        _draw_text_block(cx_t, cy_t, txt, trgb, max(48, x1 - x0))

    png_bytes = _encode_png_stdlib(w_px, h_px, [bytes(r) for r in buf], color_type=2)
    png_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_p = png_path.with_suffix(".png.tmp")
    tmp_p.write_bytes(png_bytes)
    os.replace(tmp_p, png_path)


def _try_convert_svg_to_pdf_and_png(svg_path: Path, pdf_path: Path, png_path: Path) -> bool:
    """Tier 2 vector conversion using rsvg-convert, inkscape, or python cairosvg."""
    rsvg = shutil.which("rsvg-convert")
    if rsvg:
        r_pdf = subprocess.run([rsvg, "-f", "pdf", "-o", str(pdf_path), str(svg_path)], capture_output=True, timeout=30)
        r_png = subprocess.run(
            [rsvg, "-f", "png", "-d", "600", "-p", "600", "-o", str(png_path), str(svg_path)],
            capture_output=True,
            timeout=30,
        )
        if r_pdf.returncode == 0 and pdf_path.is_file() and pdf_path.stat().st_size > 0:
            if r_png.returncode != 0 or not png_path.is_file():
                return False
            return True

    inkscape = shutil.which("inkscape")
    if inkscape:
        r_pdf = subprocess.run(
            [inkscape, "--export-type=pdf", "--export-area-drawing", f"--export-filename={pdf_path}", str(svg_path)],
            capture_output=True,
            timeout=45,
        )
        r_png = subprocess.run(
            [inkscape, "--export-type=png", "--export-dpi=600", f"--export-filename={png_path}", str(svg_path)],
            capture_output=True,
            timeout=45,
        )
        if r_pdf.returncode == 0 and pdf_path.is_file() and pdf_path.stat().st_size > 0 and r_png.returncode == 0:
            return True

    try:
        import cairosvg  # type: ignore

        cairosvg.svg2pdf(url=str(svg_path), write_to=str(pdf_path))
        cairosvg.svg2png(url=str(svg_path), write_to=str(png_path), scale=3.0)
        if pdf_path.is_file() and pdf_path.stat().st_size > 0 and png_path.is_file():
            return True
    except Exception:
        pass

    return False


def export_architecture_diagram(
    drawio_path: str | Path,
    out_stem: str | Path,
    *,
    clean_svg_fallback: str | Path | None = None,
    preview_dir: str | Path | None = None,
    width_mm: float = 183.0,
) -> dict[str, str]:
    """3-Tier headless architecture exporter with pre-flight hygiene check and zero-crash guarantee."""
    src_drawio = Path(drawio_path)
    if not src_drawio.is_file():
        raise FileNotFoundError(f"Draw.io source file not found: {src_drawio}")

    raw_xml = src_drawio.read_text(encoding="utf-8")
    model = validate_drawio_xml(raw_xml, source_name=src_drawio.name)

    stem_path = Path(out_stem)
    if stem_path.suffix.lower() in {".pdf", ".svg", ".png", ".drawio"}:
        stem_path = stem_path.with_suffix("")
    stem_path.parent.mkdir(parents=True, exist_ok=True)

    if preview_dir is not None:
        prev_dir = Path(preview_dir)
    elif stem_path.parent.name == "export":
        prev_dir = stem_path.parent.parent / "preview"
    else:
        prev_dir = stem_path.parent
    prev_dir.mkdir(parents=True, exist_ok=True)

    out_drawio = stem_path.with_suffix(".drawio")
    if src_drawio.resolve() != out_drawio.resolve():
        shutil.copyfile(src_drawio, out_drawio)

    out_pdf = stem_path.with_suffix(".pdf")
    out_svg = stem_path.with_suffix(".svg")
    out_png = stem_path.with_suffix(".png")
    gray_target = prev_dir / f"{stem_path.name}_gray.png"

    # ---- Tier 1: Local Draw.io CLI (`--crop` PDF + editable SVG + 3x PNG) ----
    drawio_bin = discover_drawio_cli()
    if drawio_bin:
        cmd_prefix: list[str] = []
        extra_flags: list[str] = []
        if os.name != "nt" and sys.platform != "darwin" and not os.environ.get("DISPLAY"):
            xvfb = shutil.which("xvfb-run")
            if xvfb:
                cmd_prefix = [xvfb, "-a"]
                extra_flags = ["--no-sandbox", "--disable-gpu"]
            else:
                drawio_bin = None
        if drawio_bin:
            try:
                r_pdf = subprocess.run(
                    [*cmd_prefix, drawio_bin, "--export", "--format", "pdf", "--crop", "-b", "8", *extra_flags, "--output", str(out_pdf), str(src_drawio)],
                    capture_output=True,
                    timeout=45,
                )
                r_svg = subprocess.run(
                    [*cmd_prefix, drawio_bin, "--export", "--format", "svg", "--embed-svg-fonts", "true", *extra_flags, "--output", str(out_svg), str(src_drawio)],
                    capture_output=True,
                    timeout=45,
                )
                r_png = subprocess.run(
                    [*cmd_prefix, drawio_bin, "--export", "--format", "png", "--scale", "3", "--border", "12", *extra_flags, "--output", str(out_png), str(src_drawio)],
                    capture_output=True,
                    timeout=45,
                )
                if (
                    r_pdf.returncode == 0
                    and r_svg.returncode == 0
                    and r_png.returncode == 0
                    and out_pdf.is_file()
                    and out_pdf.stat().st_size > 0
                    and b"/Type3" not in out_pdf.read_bytes()
                    and out_svg.is_file()
                    and "<text" in out_svg.read_text(encoding="utf-8", errors="ignore")
                    and out_png.is_file()
                    and out_png.stat().st_size > 0
                ):
                    if prev_dir.resolve() != stem_path.parent.resolve():
                        shutil.copyfile(out_png, prev_dir / f"{stem_path.name}.png")
                    gray_p = write_grayscale_preview(out_png, gray_target)
                    return {
                        "render_tier": "tier1_drawio_cli",
                        "drawio": str(out_drawio),
                        "pdf": str(out_pdf),
                        "svg": str(out_svg),
                        "png": str(out_png),
                        "gray_png": str(gray_p),
                    }
            except Exception:
                pass

    # ---- Build Clean Academic SVG (from explicit fallback or pure-stdlib .drawio parser) ----
    if clean_svg_fallback is not None and Path(clean_svg_fallback).is_file():
        fb_text = Path(clean_svg_fallback).read_text(encoding="utf-8")
        if _PERSONAL_PATH_RE.search(fb_text):
            raise ValueError("FORBIDDEN_COLORMAP_OR_PERSONAL_PATH: personal path detected in fallback SVG.")
        if "<text" not in fb_text:
            raise ValueError("SVG_NON_EDITABLE_OUTLINED_TEXT: fallback SVG contains no editable <text> elements.")
        out_svg.write_text(fb_text, encoding="utf-8")
    else:
        svg_str, _ = render_drawio_to_clean_svg(model, width_mm=width_mm)
        tmp_svg = out_svg.with_suffix(".svg.tmp")
        tmp_svg.write_text(svg_str, encoding="utf-8")
        os.replace(tmp_svg, out_svg)

    # ---- Tier 2: Headless Clean Academic SVG + Vector Converter (rsvg-convert / inkscape / cairosvg) ----
    if os.environ.get("EUREKA_FORCE_DRAWIO_TIER3") != "1" and _try_convert_svg_to_pdf_and_png(out_svg, out_pdf, out_png):
        if prev_dir.resolve() != stem_path.parent.resolve():
            shutil.copyfile(out_png, prev_dir / f"{stem_path.name}.png")
        gray_p = write_grayscale_preview(out_png, gray_target)
        return {
            "render_tier": "tier2_clean_svg_converter",
            "drawio": str(out_drawio),
            "pdf": str(out_pdf),
            "svg": str(out_svg),
            "png": str(out_png),
            "gray_png": str(gray_p),
        }

    # ---- Tier 3: Headless Fallback (.drawio + Clean Academic .svg + 600-dpi MPL .pdf/.png or Pure-Stdlib 5x7 Raster) ----
    mpl_rendered = False
    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") != "1":
        mpl_rendered = _render_drawio_via_matplotlib(model, out_pdf, out_png, width_mm=width_mm, write_pdf=True)
    if not mpl_rendered:
        _rasterize_drawio_preview_stdlib(model, out_png)
    if prev_dir.resolve() != stem_path.parent.resolve():
        shutil.copyfile(out_png, prev_dir / f"{stem_path.name}.png")
    gray_p = write_grayscale_preview(out_png, gray_target)
    result: dict[str, str] = {
        "render_tier": "tier3_clean_svg_stdlib",
        "drawio": str(out_drawio),
        "svg": str(out_svg),
        "png": str(out_png),
        "gray_png": str(gray_p),
    }
    if mpl_rendered and out_pdf.is_file() and out_pdf.stat().st_size > 0:
        result["pdf"] = str(out_pdf)
    return result


# ==============================================================================
# CLI Interface (`render` | `export-diagram` | `probe`)
# ==============================================================================


_RECIPES: dict[str, Any] = {
    "evolution": plot_evolution,
    "ablation": plot_ablation,
    "pareto": plot_pareto,
    "slices": plot_slices,
    "heatmap": plot_heatmap,
    "ecdf": plot_ecdf,
    "landscape3d": plot_landscape3d,
    "delta_forest": plot_delta_forest,
    "raincloud": plot_raincloud,
    "relative_gain": plot_relative_gain_curve,
}


def probe_environment() -> dict[str, Any]:
    mpl_ok = False
    mpl_ver = ""
    fonts_found: list[str] = []
    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") != "1":
        try:
            import matplotlib
            from matplotlib import font_manager

            mpl_ok = True
            mpl_ver = getattr(matplotlib, "__version__", "")
            avail = {f.name for f in font_manager.fontManager.ttflist}
            for target in ("Helvetica", "Arial", "Liberation Sans", "DejaVu Sans"):
                if target in avail:
                    fonts_found.append(target)
        except Exception:
            mpl_ok = False

    drawio_bin = discover_drawio_cli()
    converters = [c for c in ("rsvg-convert", "inkscape") if shutil.which(c)]
    try:
        import cairosvg  # type: ignore  # noqa: F401
        converters.append("cairosvg")
    except Exception:
        pass

    if drawio_bin:
        active_tier = "tier1_drawio_cli"
    elif converters:
        active_tier = "tier2_clean_svg_converter"
    else:
        active_tier = "tier3_clean_svg_stdlib"

    return {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "matplotlibAvailable": mpl_ok,
        "matplotlibVersion": mpl_ver,
        "styleSheetExists": STYLE_FILE_PATH.is_file(),
        "preferredSansFontsFound": fonts_found,
        "drawioCliDetected": bool(drawio_bin),
        "vectorConverters": converters,
        "architectureRenderTier": active_tier,
        "supportedRecipes": list(_RECIPES.keys()),
        "publicationPalettes": list(PUBLICATION_PALETTES.keys()),
    }


def _find_panel_contract(contract_doc: dict[str, Any] | None, out_stem: str) -> dict[str, Any] | None:
    if not isinstance(contract_doc, dict):
        return None
    if "x" in contract_doc or "y" in contract_doc or "comparison_group" in contract_doc:
        return contract_doc
    fig_id = Path(out_stem).stem
    for fig_entry in contract_doc.get("figures") or []:
        if isinstance(fig_entry, dict) and fig_entry.get("figureId") == fig_id:
            panels = fig_entry.get("panels") or []
            if len(panels) == 1 and isinstance(panels[0], dict):
                plbl = (panels[0].get("panel_label") or {}).get("text", "")
                if str(plbl).strip():
                    raise ValueError(
                        "PANEL_LABEL_VIOLATION: single-panel figure contract must not assign panel label 'a'."
                    )
                return panels[0]
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="eureka_viz.py", description="Eureka-Nature-Baseline scientific plotting CLI")
    sub = parser.add_subparsers(dest="subcommand")

    p_render = sub.add_parser("render", help="Render quantitative publication figure from JSON")
    p_render.add_argument("--recipe", required=True, choices=tuple(_RECIPES.keys()))
    p_render.add_argument("--input", required=True, help="Path to JSON data payload")
    p_render.add_argument("--out-stem", required=True, help="Output file stem without extension")
    p_render.add_argument("--preview-dir", default=None, help="Directory for *_gray.png preview")
    p_render.add_argument("--contract", default=None, help="Optional figure-contract.json path")
    p_render.add_argument("--width", default=None, help="single | 1.5col | double | explicit mm")
    p_render.add_argument("--height-mm", type=float, default=None)
    p_render.add_argument("--style", default="nature")
    p_render.add_argument("--palette", default="auto", help="auto | one of 8 non-AI palettes | okabe-classic")
    p_render.add_argument("--cs-domain", default="", help="Optional CS domain for suitability-filtered palette draw")
    p_render.add_argument("--json", action="store_true")

    p_pal = sub.add_parser("select-palette", help="Select & lock 1 of 8 non-AI publication palettes for a topic")
    p_pal.add_argument("--cs-domain", default="")
    p_pal.add_argument("--chart-profile", default="")
    p_pal.add_argument("--contract", default=None)
    p_pal.add_argument("--palette", default="auto")
    p_pal.add_argument("--json", action="store_true")

    p_diag = sub.add_parser("export-diagram", help="Export .drawio architecture diagram via 3-tier headless pipeline")
    p_diag.add_argument("--drawio", required=True, help="Input uncompressed .drawio XML path")
    p_diag.add_argument("--fallback-svg", default=None, help="Optional Clean Academic .svg fallback path")
    p_diag.add_argument("--out-stem", required=True, help="Output file stem without extension")
    p_diag.add_argument("--preview-dir", default=None, help="Directory for *_gray.png preview")
    p_diag.add_argument("--width-mm", type=float, default=183.0)
    p_diag.add_argument("--json", action="store_true")

    p_probe = sub.add_parser("probe", help="Probe local plotting & headless vector capabilities")
    p_probe.add_argument("--json", action="store_true")

    args = parser.parse_args(argv)
    if not args.subcommand:
        parser.print_help(sys.stderr)
        return 2

    try:
        if args.subcommand == "probe":
            info = probe_environment()
            if args.json:
                print(json.dumps(info))
            else:
                print(f"EUREKA_VIZ_PROBE_OK: tier={info['architectureRenderTier']} mpl={info['matplotlibAvailable']}")
            return 0

        if args.subcommand == "export-diagram":
            files = export_architecture_diagram(
                args.drawio,
                args.out_stem,
                clean_svg_fallback=args.fallback_svg,
                preview_dir=args.preview_dir,
                width_mm=args.width_mm,
            )
            payload = {"ok": True, "recipe": "architecture", **files}
            if args.json:
                print(json.dumps(payload))
            else:
                print(f"EUREKA_VIZ_DIAGRAM_OK: {files['svg']} ({files['render_tier']})")
            return 0

        if args.subcommand == "select-palette":
            picked = select_publication_palette(
                cs_domain=args.cs_domain,
                chart_profile=args.chart_profile,
                contract_path=args.contract,
                palette_id=args.palette,
                persist_to_contract=bool(args.contract),
            )
            payload = {"ok": True, "paletteId": picked["id"], "palette": picked}
            if args.json:
                print(json.dumps(payload))
            else:
                print(f"EUREKA_VIZ_PALETTE_OK: {picked['id']} ({picked['source']})")
            return 0

        if args.subcommand == "render":
            data = json.loads(Path(args.input).read_text(encoding="utf-8"))
            contract_raw = json.loads(Path(args.contract).read_text(encoding="utf-8")) if args.contract else None
            picked_pal = select_publication_palette(
                cs_domain=args.cs_domain or str(data.get("csDomain") or ""),
                chart_profile=args.recipe,
                contract_path=args.contract,
                palette_id=args.palette if args.palette != "auto" else str(data.get("palette") or "auto"),
                persist_to_contract=bool(args.contract),
            )
            apply_nature_style(args.style, palette=picked_pal["id"])
            panel_contract = _find_panel_contract(contract_raw, args.out_stem)

            width_arg: str | float = args.width or ("double" if args.recipe == "landscape3d" else "single")
            if isinstance(width_arg, str) and width_arg not in NATURE_WIDTHS_MM:
                try:
                    width_arg = float(width_arg)
                except ValueError:
                    pass

            if args.recipe == "landscape3d":
                apply_nature_style(args.style)
                _, plt, _ = _load_mpl()
                w_mm = _resolve_width_mm(width_arg)
                h_mm = args.height_mm if args.height_mm is not None else 70.0
                if h_mm <= 0 or h_mm > MAX_HEIGHT_MM:
                    raise ValueError(f"CANVAS_DIMENSION_OUT_OF_RANGE: height_mm={h_mm}")
                fig = plt.figure(figsize=(w_mm * MM, h_mm * MM), layout="constrained")
                with_contour = bool(data.get("with_contour", True))
                if with_contour:
                    gs = fig.add_gridspec(1, 2, width_ratios=[1.12, 1.0])
                    ax3d = fig.add_subplot(gs[0, 0], projection="3d")
                    ax2d = fig.add_subplot(gs[0, 1])
                    plot_landscape3d(ax3d, data, ax_contour=ax2d, style=args.style)
                    add_panel_label(ax3d, "a", dx_pt=-6.0, dy_pt=4.0, style=args.style)
                    add_panel_label(ax2d, "b", dx_pt=-10.0, dy_pt=4.0, style=args.style)
                else:
                    ax3d = fig.add_subplot(1, 1, 1, projection="3d")
                    plot_landscape3d(ax3d, data, ax_contour=None, style=args.style)
            else:
                fig, ax = create_figure(width=width_arg, height_mm=args.height_mm, style=args.style)
                _RECIPES[args.recipe](ax, data, contract=panel_contract, style=args.style)

            exported = export_publication_figure(fig, args.out_stem, preview_dir=args.preview_dir)
            payload = {"ok": True, "recipe": args.recipe, "paletteId": picked_pal["id"], "files": exported}
            if args.json:
                print(json.dumps(payload))
            else:
                print(f"EUREKA_VIZ_RENDER_OK: {exported.get('pdf') or exported.get('svg')}")
            return 0
    except Exception as exc:
        err_payload = {"ok": False, "error": str(exc)}
        if getattr(args, "json", False):
            print(json.dumps(err_payload))
        else:
            print(f"EUREKA_VIZ_ERROR: {exc}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    sys.exit(main())

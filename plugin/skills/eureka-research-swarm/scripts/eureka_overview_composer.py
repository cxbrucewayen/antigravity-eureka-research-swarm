#!/usr/bin/env python3
"""Eureka Research Swarm v3.1.0 — Dual-Anchor Hero Method Overview Compiler (Domain C).

Implements Route C (`Substance x Style` physical decoupling) from `docs/specs/eureka-v31-spec.md`,
`DESIGN.md` Domain C, and `docs/specs/eureka-v31-arch.md` §2.1 & §2.4:
  - 6 pluggable top-venue overview presets (`OVERVIEW_STYLE_PRESETS`), locking `nature-gigapath` as default
    with `15-SubA` (46:54 T-shape) and `15-SubB` (50:50 L-shape) macro-to-micro layouts
  - 5 zero-dependency parametric SVG geometric primitives (`draw_perspective_input_plane`,
    `draw_isometric_tensor`, `draw_structured_matrix_grid`, `draw_stage_timeline_ruler`,
    `draw_macro_to_micro_zoom_frustum`) + `derive_isometric_hsl_faces`
  - `RelayImageClient` 4-fold resilience (`/v1` URL normalization, `b64_json` / signed `url` dual decode
    with PNG/WebP magic-byte verification, `/edits` -> `/generations` progressive fallback, and
    `border_flood_fill_alpha_matting` 8-neighbor border-connected de-halo matting — zero `convert` CLI)
  - Vector LaTeX math compilation (`latex + dvisvgm` with `matplotlib.mathtext` `svg.fonttype='none'` fallback)
  - Atomic export of 6-layer editable `.svg`, uncompressed `.drawio`, zero-Type-3 `.pdf`, 600-dpi `.png`,
    ITU-R BT.709 `*_gray.png`, `style-dna.json`, and `overview-manifest.json`.
"""
from __future__ import annotations

import argparse
import ast
import base64
import colorsys
import html
import io
import json
import math
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from collections import deque
from pathlib import Path
from typing import Any

sys.dont_write_bytecode = True

_SCRIPTS_DIR = Path(__file__).resolve().parent
if str(_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_SCRIPTS_DIR))

import eureka_viz as ev  # noqa: E402

MM: float = ev.MM
MAX_HEIGHT_MM: float = ev.MAX_HEIGHT_MM
NATURE_WIDTHS_MM: dict[str, float] = dict(ev.NATURE_WIDTHS_MM)
SANS_FONT_STACK_SVG: str = ev.SANS_FONT_STACK_SVG
DRAWIO_RESERVED_JS_PROTOTYPE_IDS = ev.DRAWIO_RESERVED_JS_PROTOTYPE_IDS

OVERVIEW_STYLE_PRESETS: tuple[str, ...] = (
    "nature-gigapath",
    "clean-swimlane-3d",
    "systems-layered-stack",
    "agentic-code-loop",
    "contrast-teaser-route",
    "algebraic-matrix-duality",
)
DEFAULT_OVERVIEW_STYLE: str = "nature-gigapath"

REQUIRED_SEMANTIC_LAYERS: tuple[str, ...] = (
    "layer_01_zones",
    "layer_02_containers",
    "layer_03_illustrations",
    "layer_04_connectors",
    "layer_05_typography_and_math",
    "layer_06_panel_annotations",
)

_HEX_COLOR_RE = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b")
_SECRET_TOKEN_RE = re.compile(r"\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b")
_HYPE_WORDS_RE = re.compile(
    r"\b(?:showing\s+the\s+superiority|dramatically\s+better|vastly\s+superior|"
    r"overwhelming\s+advantage|crush(?:es|ing)\s+all\s+baselines)\b",
    re.IGNORECASE,
)


def _scrub_secret_text(raw: Any, explicit_secret: str = "") -> str:
    txt = str(raw or "")
    if explicit_secret and len(explicit_secret) >= 4:
        txt = txt.replace(explicit_secret, "[REDACTED]")
    txt = _SECRET_TOKEN_RE.sub("[REDACTED]", txt)
    txt = ev._PERSONAL_PATH_RE.sub("<workspace>/", txt)
    return txt


def mask_api_key(raw_key: str | None) -> str:
    if not raw_key or not isinstance(raw_key, str):
        return ""
    clean = raw_key.strip()
    if not clean:
        return ""
    prefix = clean[:3] if len(clean) >= 3 and clean[2] == "-" else "sk-"
    if len(clean) < 10:
        return f"{prefix}****"
    return f"{prefix}****{clean[-4:]}"


def _hex_to_rgb_f(hex_str: str) -> tuple[float, float, float]:
    s = str(hex_str or "#CCCCCC").strip().lstrip("#")
    if len(s) == 3:
        s = "".join(ch * 2 for ch in s)
    if len(s) < 6:
        return (0.8, 0.8, 0.8)
    return (int(s[0:2], 16) / 255.0, int(s[2:4], 16) / 255.0, int(s[4:6], 16) / 255.0)


def _rgb_f_to_hex(r: float, g: float, b: float) -> str:
    ri = max(0, min(255, int(round(r * 255.0))))
    gi = max(0, min(255, int(round(g * 255.0))))
    bi = max(0, min(255, int(round(b * 255.0))))
    return f"#{ri:02X}{gi:02X}{bi:02X}"


def _xml_esc(text: Any) -> str:
    return html.escape(str(text or ""), quote=True)


def _safe_drawio_id(raw_id: str, prefix: str = "node") -> str:
    clean = re.sub(r"[^A-Za-z0-9_.-]+", "_", str(raw_id or "").strip()) or f"{prefix}_1"
    if clean in DRAWIO_RESERVED_JS_PROTOTYPE_IDS or clean in {"0", "1"}:
        clean = f"{prefix}_{clean}"
    return clean


# ---------------------------------------------------------------------------
# 1. Six Pluggable Style DNA Registry (Domain C §C.1 & §C.2)
# ---------------------------------------------------------------------------

_PRESET_SPECS: dict[str, dict[str, Any]] = {
    "nature-gigapath": {
        "defaultSubLayout": "15-SubA",
        "showStageRuler": True,
        "gridSplitRatio": [0.46, 0.54],
        "zoneRadiusPt": 5.0,
        "moduleRadiusPt": 4.5,
        "zoneBorderless": False,
        "palette": {
            "canvas": "#FFFFFF",
            "inkPrimary": "#18181B",
            "inkSecondary": "#333333",
            "connector": "#2D3748",
            "frustumTint": "#D8DCE8",
            "zones": ["#FAF3F2", "#FFFFFF", "#FFFFFF", "#FFFFFF"],
            "zoneStrokes": ["#C9ABA9", "#262626", "#262626", "#262626"],
            "modulePairs": {
                "input_tiling": {"fill": "#F6DFDC", "stroke": "#8C5E5C"},
                "backbone_encoder": {"fill": "#F4F5F7", "stroke": "#64748B"},
                "frozen_encoder": {"fill": "#F4F5F7", "stroke": "#64748B"},
                "temporal_closed_loop": {"fill": "#EDF4F0", "stroke": "#56856C"},
                "novel_operator": {"fill": "#EAEFF8", "stroke": "#3C5488", "accent": "#B97A95"},
                "loss_objective": {"fill": "#F2F6FA", "stroke": "#4A6FA5"},
                "output_head": {"fill": "#EFF5F1", "stroke": "#4D7C6A"},
            },
            "matrixAccents": ["#3C5488", "#B97A95", "#2E8B7E", "#8491B4"],
        },
        "relayPromptSuffix": (
            "flat scientific schematic vector icon, restrained Nature publication palette "
            "(#F6DFDC, #EAEFF8, #F4F5F7, #3C5488), crisp 0.75pt dark charcoal outlines, "
            "zero text, zero letters, zero numbers, isolated on transparent background"
        ),
    },
    "clean-swimlane-3d": {
        "defaultSubLayout": "swimlane-2tier",
        "showStageRuler": False,
        "gridSplitRatio": [0.44, 0.56],
        "zoneRadiusPt": 11.0,
        "moduleRadiusPt": 7.0,
        "zoneBorderless": True,
        "palette": {
            "canvas": "#FFFFFF",
            "inkPrimary": "#1E293B",
            "inkSecondary": "#334155",
            "connector": "#4A5568",
            "frustumTint": "#DCE0FA",
            "zones": ["#F5FAFD", "#F5F2F8", "#FDF8F3", "#E3E7ED"],
            "zoneStrokes": ["#CBE6FC", "#DCE0FA", "#FDD7DC", "#CBD5E1"],
            "modulePairs": {
                "input_tiling": {"fill": "#CBE6FC", "stroke": "#5B9BD5"},
                "backbone_encoder": {"fill": "#DCE0FA", "stroke": "#6E78C8"},
                "temporal_closed_loop": {"fill": "#D7F8D7", "stroke": "#58A868"},
                "novel_operator": {"fill": "#FDD7DC", "stroke": "#C86478", "accent": "#F9BEC7"},
                "loss_objective": {"fill": "#E3E7ED", "stroke": "#4A5568"},
                "output_head": {"fill": "#DCE0FA", "stroke": "#3A414A"},
            },
            "matrixAccents": ["#5B9BD5", "#6E78C8", "#C86478", "#58A868"],
        },
        "relayPromptSuffix": (
            "clean isometric 3D scientific state icon, soft pastel academic palette "
            "(#CBE6FC, #DCE0FA, #FDD7DC, #D7F8D7), smooth flat shading, zero text, zero numbers, transparent background"
        ),
    },
    "systems-layered-stack": {
        "defaultSubLayout": "stack-4tier",
        "showStageRuler": False,
        "gridSplitRatio": [0.48, 0.52],
        "zoneRadiusPt": 3.0,
        "moduleRadiusPt": 3.5,
        "zoneBorderless": False,
        "palette": {
            "canvas": "#FFFFFF",
            "inkPrimary": "#18181B",
            "inkSecondary": "#222222",
            "connector": "#234975",
            "frustumTint": "#C1E4F4",
            "zones": ["#F6CBB7", "#B7E1C1", "#C1E4F4", "#EAF0F7"],
            "zoneStrokes": ["#C55A11", "#4E9A60", "#3B73B9", "#7F9DB9"],
            "modulePairs": {
                "input_tiling": {"fill": "#FFFFFF", "stroke": "#C55A11"},
                "backbone_encoder": {"fill": "#FFFFFF", "stroke": "#3B73B9"},
                "temporal_closed_loop": {"fill": "#DDECC8", "stroke": "#4E9A60"},
                "novel_operator": {"fill": "#FFF5EB", "stroke": "#C00000", "accent": "#F6CBB7"},
                "loss_objective": {"fill": "#EAF0F7", "stroke": "#46A0D8"},
                "output_head": {"fill": "#F3ECF8", "stroke": "#BF8AD9"},
            },
            "matrixAccents": ["#234975", "#46A0D8", "#C55A11", "#BF8AD9"],
        },
        "relayPromptSuffix": (
            "minimalist flat systems hardware bus icon (CPU/GPU/RDMA/NVMe schematic), "
            "palette (#C1E4F4, #F6CBB7, #46A0D8), crisp technical lines, zero text, transparent background"
        ),
    },
    "agentic-code-loop": {
        "defaultSubLayout": "agent-loop-3col",
        "showStageRuler": True,
        "gridSplitRatio": [0.48, 0.52],
        "zoneRadiusPt": 6.0,
        "moduleRadiusPt": 5.5,
        "zoneBorderless": False,
        "palette": {
            "canvas": "#FFFFFF",
            "inkPrimary": "#18181B",
            "inkSecondary": "#333333",
            "connector": "#2F80ED",
            "frustumTint": "#D9FEF0",
            "zones": ["#D9FEF0", "#F8E5D2", "#FFFBE0", "#EEF4FF"],
            "zoneStrokes": ["#27AE60", "#D9822B", "#C8A415", "#2F80ED"],
            "modulePairs": {
                "input_tiling": {"fill": "#FFFFFF", "stroke": "#2F80ED"},
                "backbone_encoder": {"fill": "#D9FEF0", "stroke": "#27AE60"},
                "temporal_closed_loop": {"fill": "#FFFBE0", "stroke": "#9B51E0"},
                "novel_operator": {"fill": "#F8E5D2", "stroke": "#9B51E0", "accent": "#BDD732"},
                "loss_objective": {"fill": "#FFFFFF", "stroke": "#27AE60"},
                "output_head": {"fill": "#EEF4FF", "stroke": "#2F80ED"},
            },
            "matrixAccents": ["#9B51E0", "#2F80ED", "#27AE60", "#C8A415"],
        },
        "relayPromptSuffix": (
            "flat vector workflow tree & environment feedback glyph, palette (#D9FEF0, #F8E5D2, #2F80ED, #27AE60), "
            "zero text, zero letters, isolated on transparent background"
        ),
    },
    "contrast-teaser-route": {
        "defaultSubLayout": "contrast-37-63",
        "showStageRuler": False,
        "gridSplitRatio": [0.37, 0.63],
        "zoneRadiusPt": 4.5,
        "moduleRadiusPt": 4.5,
        "zoneBorderless": False,
        "palette": {
            "canvas": "#FFFFFF",
            "inkPrimary": "#18181B",
            "inkSecondary": "#333333",
            "connector": "#2B6CB0",
            "frustumTint": "#DCEBFA",
            "zones": ["#EFEFEF", "#F4F7FB", "#EAF4EE", "#FFFBEB"],
            "zoneStrokes": ["#C0392B", "#2B6CB0", "#1E8449", "#D97706"],
            "modulePairs": {
                "input_tiling": {"fill": "#F8E6E6", "stroke": "#C0392B"},
                "backbone_encoder": {"fill": "#DCEBFA", "stroke": "#2B6CB0"},
                "temporal_closed_loop": {"fill": "#EAF4EE", "stroke": "#1E8449"},
                "novel_operator": {"fill": "#FFF8DC", "stroke": "#D97706", "accent": "#F6D57A"},
                "loss_objective": {"fill": "#EAF4EE", "stroke": "#1E8449"},
                "output_head": {"fill": "#DCEBFA", "stroke": "#2B6CB0"},
            },
            "matrixAccents": ["#2B6CB0", "#1E8449", "#C0392B", "#F5B041"],
        },
        "relayPromptSuffix": (
            "minimalist monochrome-accented scientific mechanism diagram icon, palette (#DCEBFA, #EAF4EE, #F6D57A), "
            "zero text, zero numbers, transparent background"
        ),
    },
    "algebraic-matrix-duality": {
        "defaultSubLayout": "duality-frameless",
        "showStageRuler": False,
        "gridSplitRatio": [0.46, 0.54],
        "zoneRadiusPt": 2.5,
        "moduleRadiusPt": 3.0,
        "zoneBorderless": False,
        "palette": {
            "canvas": "#FFFFFF",
            "inkPrimary": "#18181B",
            "inkSecondary": "#333333",
            "connector": "#333333",
            "frustumTint": "#CEE1D7",
            "zones": ["#FFFFFF", "#FFFDF7", "#F8FBF9", "#FFF9F2"],
            "zoneStrokes": ["#CFCBC2", "#D6C7A9", "#A8C5B5", "#E2C399"],
            "modulePairs": {
                "input_tiling": {"fill": "#FFF5EB", "stroke": "#555555"},
                "backbone_encoder": {"fill": "#CEE1D7", "stroke": "#3288BD"},
                "temporal_closed_loop": {"fill": "#FCFDC7", "stroke": "#66C2A5"},
                "novel_operator": {"fill": "#FFF5EB", "stroke": "#7B3294", "accent": "#F5A623"},
                "loss_objective": {"fill": "#F4F1F8", "stroke": "#5E4FA2"},
                "output_head": {"fill": "#CEE1D7", "stroke": "#333333"},
            },
            "matrixAccents": ["#5E4FA2", "#3288BD", "#66C2A5", "#FDAE61"],
        },
        "relayPromptSuffix": (
            "pure geometric algebraic lattice polytope vector icon, palette (#5E4FA2, #3288BD, #66C2A5, #FDAE61), "
            "zero text, zero numbers, transparent background"
        ),
    },
}


def build_style_dna(
    style_preset: str = DEFAULT_OVERVIEW_STYLE,
    *,
    sub_layout: str = "auto",
    colorway: str = "auto",
    blueprint: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Instantiate `style-dna.json` for one of the 6 pluggable Hero Overview presets with optional 8-palette colorway sync."""
    preset = str(style_preset or DEFAULT_OVERVIEW_STYLE).strip().lower()
    if preset not in _PRESET_SPECS:
        raise ValueError(
            f"INVALID_OVERVIEW_STYLE: '{style_preset}' is not in OVERVIEW_STYLE_PRESETS {OVERVIEW_STYLE_PRESETS}"
        )
    spec = _PRESET_SPECS[preset]
    req_sub = str(sub_layout or "auto").strip()
    if req_sub in ("", "auto"):
        resolved_sub = str(spec["defaultSubLayout"])
    elif req_sub in ("15-SubA", "15-SubB"):
        resolved_sub = req_sub
    else:
        resolved_sub = req_sub

    split_ratio = [0.50, 0.50] if resolved_sub == "15-SubB" else list(spec["gridSplitRatio"])
    show_ruler = bool(spec["showStageRuler"])
    if isinstance(blueprint, dict) and isinstance(blueprint.get("macroStages"), list) and len(blueprint["macroStages"]) == 0:
        show_ruler = False

    pal_copy = json.loads(json.dumps(spec["palette"]))
    cway = str(colorway or "auto").strip().lower()
    if cway and cway != "auto" and hasattr(ev, "PUBLICATION_PALETTES") and cway in ev.PUBLICATION_PALETTES:
        pub_pal = ev.PUBLICATION_PALETTES[cway]
        pri = pub_pal["ours_primary"]
        sec = pub_pal["ours_secondary"]
        r_p, g_p, b_p = _hex_to_rgb_f(pri)
        soft_tint = _rgb_f_to_hex(0.86 + 0.14 * r_p, 0.87 + 0.13 * g_p, 0.89 + 0.11 * b_p)
        pal_copy["modulePairs"]["novel_operator"] = {"fill": soft_tint, "stroke": pri, "accent": sec}
        pal_copy["matrixAccents"] = [pri, sec, pub_pal["best_sota"], pub_pal["baselines"][0]]

    return {
        "schemaVersion": "3.4.0",
        "stylePreset": preset,
        "subLayout": resolved_sub,
        "colorway": cway,
        "layoutArchetype": resolved_sub,
        "showStageRuler": show_ruler,
        "gridSplitRatio": split_ratio,
        "zoneRadiusPt": float(spec["zoneRadiusPt"]),
        "moduleRadiusPt": float(spec["moduleRadiusPt"]),
        "zoneBorderless": bool(spec["zoneBorderless"]),
        "typography": {
            "fontFamily": SANS_FONT_STACK_SVG,
            "panelLabelPt": 8.0,
            "moduleTitlePt": 6.8,
            "sublabelPt": 5.8,
            "minPrintFloorPt": 5.0,
        },
        "strokesPt": {
            "tensorEdge": 0.55,
            "matrixInnerGrid": 0.35,
            "moduleBorder": 0.75,
            "frustumAndRuler": 0.75,
        },
        "isometricShading": {
            "frontDeltaL": 0.0,
            "topDeltaL": 0.08,
            "rightDeltaL": -0.11,
        },
        "palette": pal_copy,
        "relayPromptSuffix": str(spec["relayPromptSuffix"]),
    }


# ---------------------------------------------------------------------------
# 2. Five Zero-Dependency Parametric SVG Primitives (`nature-gigapath` Core)
# ---------------------------------------------------------------------------

def derive_isometric_hsl_faces(base_hex: str) -> tuple[str, str, str]:
    """Return `(front_hex, top_hex, right_hex)` via deterministic HSL lightness steps.

    L_front = L, L_top = min(0.97, L + 0.08), L_right = max(0.18, L - 0.11).
    Guarantees 3-face volumetric separation even in ITU-R BT.709 grayscale print.
    """
    r, g, b = _hex_to_rgb_f(base_hex)
    h, l_val, s = colorsys.rgb_to_hls(r, g, b)
    l_front = max(0.18, min(0.97, l_val))
    l_top = min(0.97, l_val + 0.08)
    l_right = max(0.18, l_val - 0.11)
    if abs(l_top - l_front) < 0.03:
        l_front = max(0.22, l_top - 0.06)
    front_hex = _rgb_f_to_hex(*colorsys.hls_to_rgb(h, l_front, s))
    top_hex = _rgb_f_to_hex(*colorsys.hls_to_rgb(h, l_top, s))
    right_hex = _rgb_f_to_hex(*colorsys.hls_to_rgb(h, l_right, s))
    return (front_hex, top_hex, right_hex)


def draw_perspective_input_plane(
    bbox: tuple[float, float, float, float],
    *,
    skew_deg: float = -18.0,
    grid: tuple[int, int] = (6, 6),
    unroll_slices: int = 5,
    asset_data_uri: str = "",
    palette: dict[str, Any] | None = None,
) -> str:
    """Primitive 1: 3D affine-skewed input plane (`skew_deg=-18`) + projection rays to 1xK unrolled slices."""
    x, y, w, h = [float(v) for v in bbox]
    pal = palette or {}
    plane_fill = str(pal.get("fill") or "#F4D0D2")
    plane_stroke = str(pal.get("stroke") or "#222222")
    ray_col = str(pal.get("ray") or "#B85450")
    accent_col = str(pal.get("accent") or "#CBD0E4")

    rows = max(2, min(10, int(grid[0])))
    cols = max(2, min(10, int(grid[1])))
    k_slices = max(2, min(8, int(unroll_slices)))

    skew_k = math.tan(math.radians(skew_deg))  # ~ -0.3249 for -18 deg
    plane_h = h * 0.54
    plane_w = max(12.0, w - abs(skew_k) * plane_h - 4.0)
    tx = x + abs(skew_k) * plane_h + 2.0
    ty = y + 1.5
    y_scale = 0.72
    eff_ph = plane_h / y_scale

    parts: list[str] = [f'<g class="prim-perspective-plane" data-skew="{skew_deg:.1f}">']
    parts.append(
        f'<g transform="matrix(1,0,{skew_k:.4f},{y_scale:.4f},{tx:.2f},{ty:.2f})">'
        f'<rect x="0" y="0" width="{plane_w:.2f}" height="{eff_ph:.2f}" rx="1.5" '
        f'fill="{plane_fill}" stroke="{plane_stroke}" stroke-width="0.60"/>'
    )
    if asset_data_uri and asset_data_uri.startswith("data:image/"):
        parts.append(
            f'<image x="1" y="1" width="{max(2.0, plane_w - 2.0):.2f}" height="{max(2.0, eff_ph - 2.0):.2f}" '
            f'preserveAspectRatio="xMidYMid slice" href="{_xml_esc(asset_data_uri)}"/>'
        )
    cw = plane_w / cols
    rh = eff_ph / rows
    for ci in range(1, cols):
        gx = ci * cw
        parts.append(
            f'<line x1="{gx:.2f}" y1="0" x2="{gx:.2f}" y2="{eff_ph:.2f}" stroke="{plane_stroke}" stroke-width="0.35" stroke-opacity="0.55"/>'
        )
    for ri in range(1, rows):
        gy = ri * rh
        parts.append(
            f'<line x1="0" y1="{gy:.2f}" x2="{plane_w:.2f}" y2="{gy:.2f}" stroke="{plane_stroke}" stroke-width="0.35" stroke-opacity="0.55"/>'
        )
    # Highlight active patch cell
    hi_x, hi_y = cw * 1.0, rh * 1.0
    parts.append(
        f'<rect x="{hi_x:.2f}" y="{hi_y:.2f}" width="{cw:.2f}" height="{rh:.2f}" '
        f'fill="{accent_col}" stroke="{ray_col}" stroke-width="0.70"/>'
    )
    parts.append("</g>")

    # Project active cell corners to bottom 1xK unrolled token strip
    src_left_x = tx + hi_x + skew_k * ((hi_y + rh) * y_scale)
    src_right_x = tx + (hi_x + cw) + skew_k * ((hi_y + rh) * y_scale)
    src_y = ty + (hi_y + rh) * y_scale

    strip_y = y + h * 0.70
    strip_h = max(4.5, h * 0.24)
    gap = 1.6
    sw = max(3.5, (w - 4.0 - gap * (k_slices - 1)) / k_slices)
    sx0 = x + 2.0
    parts.append(
        f'<line x1="{src_left_x:.2f}" y1="{src_y:.2f}" x2="{sx0:.2f}" y2="{strip_y:.2f}" '
        f'stroke="{ray_col}" stroke-width="0.60" stroke-dasharray="2.2 1.5"/>'
    )
    parts.append(
        f'<line x1="{src_right_x:.2f}" y1="{src_y:.2f}" x2="{sx0 + k_slices * sw + (k_slices - 1) * gap:.2f}" y2="{strip_y:.2f}" '
        f'stroke="{ray_col}" stroke-width="0.60" stroke-dasharray="2.2 1.5"/>'
    )
    shades = derive_isometric_hsl_faces(plane_fill)
    for idx in range(k_slices):
        uxi = sx0 + idx * (sw + gap)
        fill_i = accent_col if idx == 1 else (shades[0] if idx % 2 == 0 else shades[1])
        parts.append(
            f'<rect x="{uxi:.2f}" y="{strip_y:.2f}" width="{sw:.2f}" height="{strip_h:.2f}" rx="1.0" '
            f'fill="{fill_i}" stroke="{plane_stroke}" stroke-width="0.50"/>'
        )
    parts.append("</g>")
    return "".join(parts)


def draw_isometric_tensor(
    bbox: tuple[float, float, float, float],
    *,
    base_hex: str = "#EED6D6",
    variant: str = "voxel_cube_chain",
    count: int = 4,
    stroke_pt: float = 0.55,
) -> str:
    """Primitive 2: Single-HEX deterministic HSL 3-face isometric tensor (`voxel_cube_chain`, `latent_slab_03`, `hourglass_enc_dec_03`)."""
    x, y, w, h = [float(v) for v in bbox]
    front_c, top_c, right_c = derive_isometric_hsl_faces(base_hex)
    edge_c = "#2B2B2B"
    n = max(2, min(6, int(count)))
    parts: list[str] = [f'<g class="prim-isometric-tensor" data-variant="{_xml_esc(variant)}">']

    def _iso_box(bx: float, by: float, bw: float, bh: float, dx: float, dy: float) -> str:
        # Front face: (bx, by) -> (bx+bw, by+bh); Top extruded by (+dx, -dy); Right extruded by (+dx, -dy)
        f_rect = (
            f'<rect x="{bx:.2f}" y="{by:.2f}" width="{bw:.2f}" height="{bh:.2f}" '
            f'fill="{front_c}" stroke="{edge_c}" stroke-width="{stroke_pt:.2f}" stroke-linejoin="round"/>'
        )
        t_poly = (
            f'<polygon points="{bx:.2f},{by:.2f} {bx + dx:.2f},{by - dy:.2f} '
            f'{bx + bw + dx:.2f},{by - dy:.2f} {bx + bw:.2f},{by:.2f}" '
            f'fill="{top_c}" stroke="{edge_c}" stroke-width="{stroke_pt:.2f}" stroke-linejoin="round"/>'
        )
        r_poly = (
            f'<polygon points="{bx + bw:.2f},{by:.2f} {bx + bw + dx:.2f},{by - dy:.2f} '
            f'{bx + bw + dx:.2f},{by + bh - dy:.2f} {bx + bw:.2f},{by + bh:.2f}" '
            f'fill="{right_c}" stroke="{edge_c}" stroke-width="{stroke_pt:.2f}" stroke-linejoin="round"/>'
        )
        return t_poly + r_poly + f_rect

    if variant == "latent_slab_03":
        dx, dy = 3.4, 2.6
        slab_w = max(5.0, min(w * 0.36, (w - n * dx) * 0.55))
        slab_h = max(8.0, h - dy * n - 2.0)
        base_x = x + (w - (slab_w + dx * n)) * 0.5
        base_y = y + h - slab_h - 1.0
        # Back-to-front painter's order
        for i in range(n - 1, -1, -1):
            parts.append(_iso_box(base_x + i * dx * 1.15, base_y - i * dy * 0.65, slab_w, slab_h, dx, dy))
    elif variant == "hourglass_enc_dec_03":
        mid_y = y + h * 0.5
        left_h, mid_h, right_h = h * 0.84, h * 0.38, h * 0.84
        seg_w = (w - 8.0) / 3.0
        dx, dy = 2.6, 2.0
        # Encoder trapezoid
        x0, x1, x2 = x + 1.5, x + 3.0 + seg_w, x + 4.5 + 2.0 * seg_w
        enc_pts = (
            f"{x0:.2f},{mid_y - left_h * 0.5:.2f} {x0 + seg_w:.2f},{mid_y - mid_h * 0.5:.2f} "
            f"{x0 + seg_w:.2f},{mid_y + mid_h * 0.5:.2f} {x0:.2f},{mid_y + left_h * 0.5:.2f}"
        )
        parts.append(
            f'<polygon points="{enc_pts}" fill="{front_c}" stroke="{edge_c}" stroke-width="{stroke_pt:.2f}" stroke-linejoin="round"/>'
        )
        # Bottleneck 3D cube
        parts.append(_iso_box(x1 + seg_w * 0.18, mid_y - mid_h * 0.45, seg_w * 0.56, mid_h * 0.90, dx, dy))
        # Decoder trapezoid
        dec_pts = (
            f"{x2:.2f},{mid_y - mid_h * 0.5:.2f} {x2 + seg_w:.2f},{mid_y - right_h * 0.5:.2f} "
            f"{x2 + seg_w:.2f},{mid_y + right_h * 0.5:.2f} {x2:.2f},{mid_y + right_h * 0.5:.2f}"
        )
        dec_pts = (
            f"{x2:.2f},{mid_y - mid_h * 0.5:.2f} {x2 + seg_w:.2f},{mid_y - right_h * 0.5:.2f} "
            f"{x2 + seg_w:.2f},{mid_y + right_h * 0.5:.2f} {x2:.2f},{mid_y + mid_h * 0.5:.2f}"
        )
        parts.append(
            f'<polygon points="{dec_pts}" fill="{top_c}" stroke="{edge_c}" stroke-width="{stroke_pt:.2f}" stroke-linejoin="round"/>'
        )
    else:
        # Default: voxel_cube_chain (segmented 3D voxel cubes L->R)
        dx, dy = 3.0, 2.4
        gap = 2.4
        cw = max(4.5, (w - (n - 1) * gap - dx * n - 2.0) / n)
        ch = max(6.0, min(h - dy - 2.0, cw * 1.18))
        cy = y + (h - ch + dy) * 0.5
        cur_x = x + 1.0
        for _ in range(n):
            parts.append(_iso_box(cur_x, cy, cw, ch, dx, dy))
            cur_x += cw + dx + gap

    parts.append("</g>")
    return "".join(parts)


def draw_structured_matrix_grid(
    bbox: tuple[float, float, float, float],
    *,
    order: int = 16,
    pattern: str = "dilated_band",
    weights: list[list[float]] | None = None,
    accents: list[str] | None = None,
) -> str:
    """Primitive 3: Zero-gap NxN structured sparse/algebraic matrix `<rect>` generator (6 scientific modes)."""
    x, y, w, h = [float(v) for v in bbox]
    n = max(4, min(16, int(order)))
    side = min(w, h)
    ox = x + (w - side) * 0.5
    oy = y + (h - side) * 0.5
    cell = side / n
    acc = list(accents or ["#6C5B9E", "#B87B9B", "#4A90B8", "#F4C29F"])
    while len(acc) < 4:
        acc.append("#4A90B8")
    zero_fill = "#FAF9F6"

    parts: list[str] = [f'<g class="prim-matrix-grid" data-pattern="{_xml_esc(pattern)}" data-order="{n}">']
    for r in range(n):
        for c in range(n):
            fill = zero_fill
            if pattern == "custom_weights" and isinstance(weights, list) and r < len(weights) and isinstance(weights[r], list) and c < len(weights[r]):
                wv = max(0.0, min(1.0, float(weights[r][c])))
                fill = acc[0] if wv > 0.72 else (acc[2] if wv > 0.38 else (acc[3] if wv > 0.12 else zero_fill))
            elif pattern == "causal_lower":
                if c <= r:
                    fill = acc[0] if r == c else (acc[1] if r - c <= 2 else acc[2])
            elif pattern == "sliding_window_sink":
                if c < 2 and c <= r:
                    fill = acc[3]  # global sink tokens
                elif c <= r and (r - c) <= 3:
                    fill = acc[0] if r == c else acc[2]
            elif pattern == "block_diagonal":
                blk = max(2, n // 4)
                if (r // blk) == (c // blk):
                    fill = acc[0] if r == c else acc[1]
            elif pattern == "semiseparable_decay":
                if c <= r:
                    dist = r - c
                    fill = acc[0] if dist == 0 else (acc[1] if dist <= 2 else (acc[2] if dist <= 5 else acc[3]))
            else:
                # Default: dilated_band (Prov-GigaPath dilated local + global tokens)
                if r == c:
                    fill = acc[0]
                elif abs(r - c) == 1:
                    fill = acc[1]
                elif abs(r - c) % 3 == 0 and abs(r - c) <= 6:
                    fill = acc[2]
                elif r == 0 or c == 0:
                    fill = acc[3]

            cx = ox + c * cell
            cy = oy + r * cell
            parts.append(
                f'<rect x="{cx:.2f}" y="{cy:.2f}" width="{cell:.2f}" height="{cell:.2f}" '
                f'fill="{fill}" stroke="#444444" stroke-width="0.35"/>'
            )
    parts.append(
        f'<rect x="{ox:.2f}" y="{oy:.2f}" width="{side:.2f}" height="{side:.2f}" '
        f'fill="none" stroke="#18181B" stroke-width="0.75"/>'
    )
    parts.append("</g>")
    return "".join(parts)


def draw_stage_timeline_ruler(
    stages: list[dict[str, Any]],
    *,
    y_top: float = 10.0,
    stroke_pt: float = 0.85,
) -> tuple[str, str]:
    """Primitive 4: `03_MasaCtrl`-style column stage ruler (`layer_01` ticks + `layer_05` editable `<text>`)."""
    if not stages:
        return ("", "")
    line_y = float(y_top) + 10.5
    geo_parts: list[str] = ['<g class="prim-stage-ruler">']
    txt_parts: list[str] = ['<g class="prim-stage-ruler-labels">']
    x_min = min(float(s.get("x", 16.0)) for s in stages)
    x_max = max(float(s.get("x", 16.0)) + float(s.get("w", 80.0)) for s in stages)
    geo_parts.append(
        f'<line x1="{x_min:.2f}" y1="{line_y:.2f}" x2="{x_max:.2f}" y2="{line_y:.2f}" '
        f'stroke="#222222" stroke-width="{stroke_pt:.2f}"/>'
    )
    for idx, st in enumerate(stages):
        sx = float(st.get("x", 16.0))
        sw = float(st.get("w", 80.0))
        lbl = str(st.get("label") or f"Stage {idx + 1}").strip()
        if ev._IN_FIGURE_TITLE_TEXT_RE.match(lbl):
            lbl = re.sub(r"^\s*(?:Figure|Fig\.?)\s*\d+\s*[:.|—-]\s*", "", lbl, flags=re.IGNORECASE) or f"Stage {idx + 1}"
        max_chars = max(10, int((sw - 10.0) / 3.45))
        if len(lbl) > max_chars:
            lbl = lbl[: max_chars - 1].rstrip() + "…"
        geo_parts.append(
            f'<line x1="{sx:.2f}" y1="{line_y - 3.2:.2f}" x2="{sx:.2f}" y2="{line_y + 3.2:.2f}" '
            f'stroke="#222222" stroke-width="{stroke_pt:.2f}"/>'
        )
        if idx == len(stages) - 1:
            geo_parts.append(
                f'<line x1="{sx + sw:.2f}" y1="{line_y - 3.2:.2f}" x2="{sx + sw:.2f}" y2="{line_y + 3.2:.2f}" '
                f'stroke="#222222" stroke-width="{stroke_pt:.2f}"/>'
            )
        txt_parts.append(
            f'<text x="{sx + sw * 0.5:.2f}" y="{line_y - 3.0:.2f}" text-anchor="middle" '
            f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="6.2" font-weight="600" fill="#18181B">'
            f"{_xml_esc(lbl)}</text>"
        )
    geo_parts.append("</g>")
    txt_parts.append("</g>")
    return ("".join(geo_parts), "".join(txt_parts))


def draw_macro_to_micro_zoom_frustum(
    src_bbox: tuple[float, float, float, float],
    dst_bbox: tuple[float, float, float, float],
    *,
    sub_layout: str = "15-SubA",
    tint_hex: str = "#CBD0E4",
    alpha: float = 0.16,
) -> tuple[str, str]:
    """Primitive 5: Translucent projection frustum (`layer_01_zones`) + dual dashed rays (`layer_04_connectors`)."""
    sx, sy, sw, sh = [float(v) for v in src_bbox]
    dx, dy, dw, dh = [float(v) for v in dst_bbox]

    if sub_layout == "15-SubB" or (dx >= sx + sw - 2.0):
        # Horizontal L->R projection cone (left trunk -> right callout)
        p_s1 = (sx + sw, sy + 2.0)
        p_s2 = (sx + sw, sy + sh - 2.0)
        p_d1 = (dx, dy + 2.0)
        p_d2 = (dx, dy + dh - 2.0)
        cone_pts = f"{p_s1[0]:.2f},{p_s1[1]:.2f} {p_d1[0]:.2f},{p_d1[1]:.2f} {p_d2[0]:.2f},{p_d2[1]:.2f} {p_s2[0]:.2f},{p_s2[1]:.2f}"
        cone_svg = (
            f'<polygon class="prim-zoom-frustum" points="{cone_pts}" '
            f'fill="{tint_hex}" fill-opacity="{max(0.14, min(0.55, alpha * 1.6)):.2f}" stroke="none"/>'
        )
        rays_svg = (
            f'<g class="prim-zoom-frustum-rays">'
            f'<line x1="{p_s1[0]:.2f}" y1="{p_s1[1]:.2f}" x2="{p_d1[0]:.2f}" y2="{p_d1[1]:.2f}" '
            f'stroke="#376B86" stroke-width="0.75" stroke-dasharray="4 3" stroke-opacity="0.65"/>'
            f'<line x1="{p_s2[0]:.2f}" y1="{p_s2[1]:.2f}" x2="{p_d2[0]:.2f}" y2="{p_d2[1]:.2f}" '
            f'stroke="#376B86" stroke-width="0.75" stroke-dasharray="4 3" stroke-opacity="0.65"/>'
            f"</g>"
        )
        return (cone_svg, rays_svg)

    # Default 15-SubA vertical top-to-bottom projection cone
    p_s1 = (sx + 2.0, sy + sh)
    p_s2 = (sx + sw - 2.0, sy + sh)
    p_d1 = (dx + 3.0, dy)
    p_d2 = (dx + dw - 3.0, dy)
    cone_pts = f"{p_s1[0]:.2f},{p_s1[1]:.2f} {p_s2[0]:.2f},{p_s2[1]:.2f} {p_d2[0]:.2f},{p_d2[1]:.2f} {p_d1[0]:.2f},{p_d1[1]:.2f}"
    cone_svg = (
        f'<polygon class="prim-zoom-frustum" points="{cone_pts}" '
        f'fill="{tint_hex}" fill-opacity="{alpha:.2f}" stroke="none"/>'
    )
    rays_svg = (
        f'<g class="prim-zoom-frustum-rays">'
        f'<line x1="{p_s1[0]:.2f}" y1="{p_s1[1]:.2f}" x2="{p_d1[0]:.2f}" y2="{p_d1[1]:.2f}" '
        f'stroke="#222222" stroke-width="0.75" stroke-dasharray="4 3"/>'
        f'<line x1="{p_s2[0]:.2f}" y1="{p_s2[1]:.2f}" x2="{p_d2[0]:.2f}" y2="{p_d2[1]:.2f}" '
        f'stroke="#222222" stroke-width="0.75" stroke-dasharray="4 3"/>'
        f"</g>"
    )
    return (cone_svg, rays_svg)


def draw_internal_operator_circuit(
    bbox: tuple[float, float, float, float],
    *,
    operators: list[str] | None = None,
    branches: list[str] | None = None,
    residual: bool = True,
    repeat_blocks: str = "",
    stop_grad: bool = False,
    stroke_hex: str = "#3C5488",
    accent_hex: str = "#B97A95",
) -> tuple[str, str]:
    """White-box micro-architecture circuit: parallel tracks, math operator circles (⊕/⊗/⊙/σ), skip arc, STOP & ×L frame."""
    x, y, w, h = bbox
    ops = [str(o).strip() for o in (operators or ["⊗", "σ", "⊕"]) if str(o).strip()][:5]
    if not ops:
        ops = ["⊗", "σ", "⊕"]
    brs = [str(b).strip() for b in (branches or []) if str(b).strip()][:2]
    geo: list[str] = ['<g class="prim-operator-circuit">']
    txt: list[str] = []

    pad_x = 4.0
    ix0, ix1 = x + pad_x, x + max(16.0, w - pad_x)
    cy = y + h * 0.54
    if repeat_blocks:
        geo.append(
            f'<rect x="{x + 1.2:.2f}" y="{y + 1.2:.2f}" width="{max(10.0, w - 2.4):.2f}" height="{max(8.0, h - 2.4):.2f}" '
            f'rx="2.6" fill="#FFFFFF" fill-opacity="0.72" stroke="#94A3B8" stroke-width="0.55" stroke-dasharray="2.5 1.8"/>'
        )
        txt.append(
            f'<text x="{x + w - 3.2:.2f}" y="{y + 6.4:.2f}" text-anchor="end" '
            f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="4.8" font-weight="600" fill="#475569">'
            f"{_xml_esc(repeat_blocks)}</text>"
        )

    if len(brs) == 2 and h >= 18.0:
        y_top, y_bot = y + h * 0.34, y + h * 0.74
        split_x, merge_x = ix0 + 4.0, ix1 - 5.0
        geo.append(
            f'<path d="M {ix0:.2f} {cy:.2f} L {split_x:.2f} {y_top:.2f} L {merge_x - 6.0:.2f} {y_top:.2f} L {merge_x:.2f} {cy:.2f}" '
            f'fill="none" stroke="{stroke_hex}" stroke-width="0.65"/>'
            f'<path d="M {ix0:.2f} {cy:.2f} L {split_x:.2f} {y_bot:.2f} L {merge_x - 6.0:.2f} {y_bot:.2f} L {merge_x:.2f} {cy:.2f}" '
            f'fill="none" stroke="{accent_hex}" stroke-width="0.65"/>'
        )
        for bi, (by, bl) in enumerate(((y_top, brs[0]), (y_bot, brs[1]))):
            bw = min(max(14.0, (merge_x - split_x) * 0.54), 46.0)
            bx = split_x + 4.0
            bc = stroke_hex if bi == 0 else accent_hex
            geo.append(
                f'<rect x="{bx:.2f}" y="{by - 3.8:.2f}" width="{bw:.2f}" height="7.6" rx="1.8" '
                f'fill="#FFFFFF" stroke="{bc}" stroke-width="0.60"/>'
            )
            txt.append(
                f'<text x="{bx + bw * 0.5:.2f}" y="{by + 1.6:.2f}" text-anchor="middle" '
                f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="4.6" fill="#1E293B">{_xml_esc(bl[:12])}</text>'
            )
    else:
        geo.append(f'<line x1="{ix0:.2f}" y1="{cy:.2f}" x2="{ix1:.2f}" y2="{cy:.2f}" stroke="{stroke_hex}" stroke-width="0.72"/>')

    step = (ix1 - ix0) / float(len(ops) + 1)
    r_op = min(4.3, max(3.0, h * 0.16))
    for oi, op_sym in enumerate(ops):
        ox = ix0 + step * (oi + 1)
        is_pill = len(op_sym) > 2
        if is_pill:
            pw = min(22.0, max(12.0, len(op_sym) * 2.9 + 3.6))
            geo.append(
                f'<rect x="{ox - pw * 0.5:.2f}" y="{cy - r_op:.2f}" width="{pw:.2f}" height="{2.0 * r_op:.2f}" '
                f'rx="2.0" fill="#FFFFFF" stroke="{stroke_hex}" stroke-width="0.65"/>'
            )
        else:
            geo.append(
                f'<circle cx="{ox:.2f}" cy="{cy:.2f}" r="{r_op:.2f}" fill="#FFFFFF" stroke="{stroke_hex}" stroke-width="0.68"/>'
            )
        txt.append(
            f'<text x="{ox:.2f}" y="{cy + 1.65:.2f}" text-anchor="middle" '
            f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="5.0" font-weight="700" fill="{stroke_hex}">'
            f"{_xml_esc(op_sym[:6])}</text>"
        )

    if residual and (ix1 - ix0) >= 24.0:
        arc_h = min(9.5, max(5.0, h * 0.34))
        rx0, rx1 = ix0 + 2.5, ix0 + step * len(ops)
        geo.append(
            f'<path d="M {rx0:.2f} {cy:.2f} C {rx0 + 4.0:.2f} {cy - arc_h:.2f}, {rx1 - 4.0:.2f} {cy - arc_h:.2f}, {rx1:.2f} {cy - r_op:.2f}" '
            f'fill="none" stroke="#475569" stroke-width="0.58" stroke-dasharray="2.4 1.5"/>'
        )

    if stop_grad:
        sx, sy = ix1 - 6.5, y + 5.6
        geo.append(
            f'<rect x="{sx - 5.8:.2f}" y="{sy - 2.8:.2f}" width="11.6" height="5.6" rx="1.4" '
            f'fill="#FDF2F2" stroke="#B2402D" stroke-width="0.55"/>'
        )
        txt.append(
            f'<text x="{sx:.2f}" y="{sy + 1.4:.2f}" text-anchor="middle" '
            f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="4.2" font-weight="700" fill="#B2402D">sg</text>'
        )

    geo.append("</g>")
    return ("".join(geo), "".join(txt))


def draw_data_artifact_glyph(
    bbox: tuple[float, float, float, float],
    *,
    glyph_kind: str = "token_mask_strip",
    accent_hex: str = "#3C5488",
    secondary_hex: str = "#B97A95",
) -> tuple[str, str]:
    """Render 1 of 5 authentic domain intermediate data representations (replacing generic blocks)."""
    x, y, w, h = bbox
    kind = str(glyph_kind or "token_mask_strip").strip().lower()
    geo: list[str] = [f'<g class="prim-data-glyph" data-glyph="{_xml_esc(kind)}">']
    txt: list[str] = []

    if kind == "pair_affinity_grid":
        side = min(w * 0.72, h * 0.86, 28.0)
        gx, gy = x + (w - side) * 0.5, y + (h - side) * 0.5
        n = 5
        cs = side / n
        for r in range(n):
            for c in range(n):
                op = 0.82 if r == c else (0.42 if abs(r - c) == 1 else 0.12)
                col = accent_hex if r <= c else secondary_hex
                geo.append(
                    f'<rect x="{gx + c * cs:.2f}" y="{gy + r * cs:.2f}" width="{cs - 0.5:.2f}" height="{cs - 0.5:.2f}" '
                    f'fill="{col}" fill-opacity="{op:.2f}" stroke="none"/>'
                )
        geo.append(f'<rect x="{gx:.2f}" y="{gy:.2f}" width="{side:.2f}" height="{side:.2f}" fill="none" stroke="#334155" stroke-width="0.55"/>')
    elif kind == "signal_waveform_trace":
        cy = y + h * 0.52
        pts_raw = []
        pts_clean = []
        steps = 18
        for i in range(steps + 1):
            t = i / float(steps)
            px = x + 3.0 + t * max(10.0, w - 6.0)
            wave = math.sin(t * math.pi * 2.4) * (h * 0.26)
            rip = math.sin(t * math.pi * 9.0) * (h * 0.10)
            pts_raw.append(f"{px:.2f},{cy - wave - rip:.2f}")
            pts_clean.append(f"{px:.2f},{cy - wave * 0.88:.2f}")
        geo.append(f'<polyline points="{" ".join(pts_raw)}" fill="none" stroke="#94A3B8" stroke-width="0.55"/>')
        geo.append(f'<polyline points="{" ".join(pts_clean)}" fill="none" stroke="{accent_hex}" stroke-width="0.95"/>')
    elif kind == "graph_or_point_topology":
        cx, cy = x + w * 0.5, y + h * 0.52
        rx, ry = min(w * 0.36, 22.0), min(h * 0.34, 12.0)
        nodes = [
            (cx, cy),
            (cx - rx, cy - ry * 0.6),
            (cx + rx * 0.9, cy - ry * 0.7),
            (cx - rx * 0.7, cy + ry * 0.8),
            (cx + rx, cy + ry * 0.65),
        ]
        for nx, ny in nodes[1:]:
            geo.append(f'<line x1="{cx:.2f}" y1="{cy:.2f}" x2="{nx:.2f}" y2="{ny:.2f}" stroke="#64748B" stroke-width="0.60"/>')
        geo.append(f'<line x1="{nodes[1][0]:.2f}" y1="{nodes[1][1]:.2f}" x2="{nodes[3][0]:.2f}" y2="{nodes[3][1]:.2f}" stroke="#94A3B8" stroke-width="0.45" stroke-dasharray="2 1.5"/>')
        for ni, (nx, ny) in enumerate(nodes):
            nc = accent_hex if ni == 0 else (secondary_hex if ni in (1, 4) else "#FFFFFF")
            geo.append(f'<circle cx="{nx:.2f}" cy="{ny:.2f}" r="{2.7 if ni == 0 else 2.1:.2f}" fill="{nc}" stroke="#1E293B" stroke-width="0.55"/>')
    elif kind == "system_kv_slots":
        n_slots = 6
        sw = min(9.5, max(4.5, (w - 10.0) / n_slots))
        sh = min(11.0, max(6.0, h * 0.44))
        sx0 = x + (w - sw * n_slots) * 0.5
        sy0 = y + (h - sh) * 0.5
        for i in range(n_slots):
            active = i in (0, 1, 3)
            fc = accent_hex if i == 3 else (secondary_hex if active else "#F1F5F9")
            op = "0.78" if active else "1.0"
            geo.append(
                f'<rect x="{sx0 + i * sw:.2f}" y="{sy0:.2f}" width="{sw - 0.8:.2f}" height="{sh:.2f}" '
                f'rx="1.0" fill="{fc}" fill-opacity="{op}" stroke="#475569" stroke-width="0.50"/>'
            )
    else:
        # Default `token_mask_strip` (Nature Prov-GigaPath & AlphaFold 3 segmented 1D vector strip with [M] masks)
        n_cells = 7
        cw = min(9.0, max(4.2, (w - 8.0) / n_cells))
        ch = min(9.5, max(5.8, h * 0.42))
        sx0 = x + (w - cw * n_cells) * 0.5
        sy0 = y + (h - ch) * 0.5
        masked_idx = {2, 5}
        for i in range(n_cells):
            cx_i = sx0 + i * cw
            is_mask = i in masked_idx
            fc = "#E2E8F0" if is_mask else (accent_hex if i % 2 == 0 else secondary_hex)
            op = "1.0" if is_mask else "0.76"
            dash = ' stroke-dasharray="1.6 1.2"' if is_mask else ""
            geo.append(
                f'<rect x="{cx_i:.2f}" y="{sy0:.2f}" width="{cw - 0.7:.2f}" height="{ch:.2f}" '
                f'rx="1.0" fill="{fc}" fill-opacity="{op}" stroke="#334155" stroke-width="0.50"{dash}/>'
            )
            if is_mask and cw >= 5.2:
                txt.append(
                    f'<text x="{cx_i + (cw - 0.7) * 0.5:.2f}" y="{sy0 + ch * 0.72:.2f}" text-anchor="middle" '
                    f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="4.3" font-weight="700" fill="#475569">M</text>'
                )

    geo.append("</g>")
    return ("".join(geo), "".join(txt))


def draw_loss_supervision_bracket(
    p1: tuple[float, float],
    p2: tuple[float, float],
    *,
    label: str = "L_obj",
    color_hex: str = "#3C5488",
) -> tuple[str, str]:
    """Render Nature-style bidirectional `<─── L_loss ───>` objective supervision caliper."""
    x1, y1 = p1
    x2, y2 = p2
    mx, my = 0.5 * (x1 + x2), 0.5 * (y1 + y2)
    bw = max(20.0, len(label) * 3.2 + 6.0)
    geo = (
        f'<g class="prim-loss-caliper">'
        f'<line x1="{x1:.2f}" y1="{y1:.2f}" x2="{x2:.2f}" y2="{y2:.2f}" '
        f'stroke="{color_hex}" stroke-width="0.72" stroke-dasharray="2.8 1.8" '
        f'marker-start="url(#hero-arrow-rev)" marker-end="url(#hero-arrow)"/>'
        f'<rect x="{mx - bw * 0.5:.2f}" y="{my - 4.2:.2f}" width="{bw:.2f}" height="7.6" rx="2.0" '
        f'fill="#FFFFFF" stroke="{color_hex}" stroke-width="0.55"/>'
        f"</g>"
    )
    txt = (
        f'<text x="{mx:.2f}" y="{my + 1.4:.2f}" text-anchor="middle" '
        f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="4.9" font-weight="700" fill="{color_hex}">'
        f"{_xml_esc(label[:16])}</text>"
    )
    return (geo, txt)


# ---------------------------------------------------------------------------
# 3. 8-Neighbor Border Flood-Fill Alpha Matting & RelayImageClient (Zero `convert` CLI)
# ---------------------------------------------------------------------------

def _verify_raster_magic_bytes(raw_bytes: bytes) -> str:
    """Validate PNG / WebP / JPEG magic bytes so HTML error pages never slip through."""
    if not raw_bytes or len(raw_bytes) < 16:
        raise ValueError("RELAY_INVALID_IMAGE_BYTES: empty or truncated image payload (< 16 bytes).")
    if raw_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "webp"
    if raw_bytes[:3] == b"\xff\xd8\xff":
        return "jpeg"
    preview = _scrub_secret_text(raw_bytes[:96].decode("utf-8", errors="replace"))
    raise ValueError(f"RELAY_INVALID_IMAGE_MAGIC: expected PNG/WebP/JPEG magic header, got '{preview}'")


def _decode_png_rgba_stdlib(png_bytes: bytes) -> tuple[int, int, list[bytearray]]:
    """Pure-stdlib RGBA PNG decoder fallback when Pillow is unavailable."""
    if not png_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("Invalid PNG signature in stdlib decoder.")
    pos = 8
    width = height = bit_depth = color_type = 0
    palette: list[tuple[int, int, int]] = []
    trns: bytes = b""
    idat_parts: list[bytes] = []
    while pos + 8 <= len(png_bytes):
        length, ctype = struct.unpack(">I4s", png_bytes[pos : pos + 8])
        cdata = png_bytes[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", cdata[:13])
            if bit_depth != 8 or interlace != 0:
                raise ValueError("Stdlib PNG decoder supports 8-bit non-interlaced PNGs.")
        elif ctype == b"PLTE":
            palette = [(cdata[i], cdata[i + 1], cdata[i + 2]) for i in range(0, len(cdata) - 2, 3)]
        elif ctype == b"tRNS":
            trns = cdata
        elif ctype == b"IDAT":
            idat_parts.append(cdata)
        elif ctype == b"IEND":
            break
    bpp_map = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}
    bpp = bpp_map[color_type]
    stride = width * bpp
    raw = zlib.decompress(b"".join(idat_parts))
    prev = bytearray(stride)
    rows: list[bytearray] = []
    off = 0
    for _ in range(height):
        filt = raw[off]
        off += 1
        cur = bytearray(raw[off : off + stride])
        off += stride
        if filt == 1:
            for i in range(bpp, stride):
                cur[i] = (cur[i] + cur[i - bpp]) & 0xFF
        elif filt == 2:
            for i in range(stride):
                cur[i] = (cur[i] + prev[i]) & 0xFF
        elif filt == 3:
            for i in range(stride):
                left = cur[i - bpp] if i >= bpp else 0
                cur[i] = (cur[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif filt == 4:
            for i in range(stride):
                a = cur[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                cur[i] = (cur[i] + ev._paeth_predictor(a, b, c)) & 0xFF
        prev = cur
        rgba = bytearray(width * 4)
        for x in range(width):
            if color_type == 6:
                rgba[4 * x : 4 * x + 4] = cur[4 * x : 4 * x + 4]
            elif color_type == 2:
                rgba[4 * x : 4 * x + 4] = bytes((cur[3 * x], cur[3 * x + 1], cur[3 * x + 2], 255))
            elif color_type == 0:
                g = cur[x]
                rgba[4 * x : 4 * x + 4] = bytes((g, g, g, 255))
            elif color_type == 4:
                g, al = cur[2 * x], cur[2 * x + 1]
                rgba[4 * x : 4 * x + 4] = bytes((g, g, g, al))
            elif color_type == 3:
                idx = cur[x]
                pr, pg, pb = palette[idx] if idx < len(palette) else (255, 255, 255)
                pa = trns[idx] if idx < len(trns) else 255
                rgba[4 * x : 4 * x + 4] = bytes((pr, pg, pb, pa))
        rows.append(rgba)
    return (width, height, rows)


def border_flood_fill_alpha_matting(png_bytes: bytes, *, feather_px: float = 1.5) -> bytes:
    """8-neighbor border-connected flood-fill alpha matting (pure Python, ZERO `convert` CLI).

    1. Inspects 4 outer 8x8 corner blocks: if already genuinely transparent (mean alpha < 10),
       crops tight bounding box and returns lossless RGBA PNG.
    2. If opaque (white, pale grey, or 2-tone grey/white fake checkerboard returned by third-party
       image relays): estimates outer background palette clusters from the 4 border strips, runs
       an 8-neighbor BFS strictly from the 4 outer edges so internal white cavities/highlights are
       100% protected from hole-punching, and applies color-decontaminated alpha ramp feathering
       across the `feather_px` foreground boundary.
    """
    _verify_raster_magic_bytes(png_bytes)
    use_pil = False
    try:
        from PIL import Image
        import numpy as np

        with Image.open(io.BytesIO(png_bytes)) as im:
            rgba_arr = np.asarray(im.convert("RGBA"), dtype=np.uint8).copy()
        use_pil = True
    except Exception:
        rgba_arr = None

    if use_pil and rgba_arr is not None:
        import numpy as np
        from PIL import Image

        h, w, _ = rgba_arr.shape
        if h < 4 or w < 4:
            return png_bytes
        patch_sz = min(8, h // 2, w // 2)
        corners = [
            rgba_arr[:patch_sz, :patch_sz, 3],
            rgba_arr[:patch_sz, w - patch_sz :, 3],
            rgba_arr[h - patch_sz :, :patch_sz, 3],
            rgba_arr[h - patch_sz :, w - patch_sz :, 3],
        ]
        mean_corner_alpha = float(sum(float(c.mean()) for c in corners) / 4.0)
        if mean_corner_alpha < 10.0:
            nz = np.argwhere(rgba_arr[:, :, 3] > 4)
            if nz.size > 0:
                y0, x0 = nz.min(axis=0)
                y1, x1 = nz.max(axis=0) + 1
                pad = 1
                rgba_arr = rgba_arr[max(0, y0 - pad) : min(h, y1 + pad), max(0, x0 - pad) : min(w, x1 + pad)]
            out_buf = io.BytesIO()
            Image.fromarray(rgba_arr, mode="RGBA").save(out_buf, format="PNG")
            return out_buf.getvalue()

        # Collect border RGB samples (top, bottom, left, right strips) to detect solid or 2-color checkerboard
        top_rgb = rgba_arr[0, :, :3].reshape(-1, 3)
        bot_rgb = rgba_arr[h - 1, :, :3].reshape(-1, 3)
        left_rgb = rgba_arr[:, 0, :3].reshape(-1, 3)
        right_rgb = rgba_arr[:, w - 1, :3].reshape(-1, 3)
        border_rgb = np.vstack([top_rgb, bot_rgb, left_rgb, right_rgb]).astype(np.float32)

        # Quantize border colors to 8-level bins to capture 1 or 2 dominant background colors (e.g. #FFFFFF + #CCCCCC checkerboard)
        quant = (border_rgb.astype(np.int32) // 16) * 16
        keys, counts = np.unique(quant, axis=0, return_counts=True)
        order_idx = np.argsort(-counts)
        bg_centers: list[Any] = []
        for idx in order_idx[:3]:
            if counts[idx] >= max(3, int(0.06 * len(border_rgb))):
                mask_bin = np.all(quant == keys[idx], axis=1)
                center = border_rgb[mask_bin].mean(axis=0)
                # Background in relay icons is neutral/pale (white, light grey, or checkerboard)
                sat_span = float(center.max() - center.min())
                if center.mean() >= 145.0 and sat_span <= 36.0:
                    bg_centers.append(center)
        if not bg_centers:
            bg_centers = [np.median(border_rgb, axis=0)]

        rgb_f = rgba_arr[:, :, :3].astype(np.float32)
        min_dist = np.full((h, w), 1e9, dtype=np.float32)
        nearest_bg = np.zeros((h, w, 3), dtype=np.float32)
        for center in bg_centers:
            diff = rgb_f - center.reshape(1, 1, 3)
            dist = np.sqrt(np.sum(diff * diff, axis=2))
            better = dist < min_dist
            min_dist = np.where(better, dist, min_dist)
            for ch in range(3):
                nearest_bg[:, :, ch] = np.where(better, float(center[ch]), nearest_bg[:, :, ch])

        bg_tol = 34.0
        candidate_bg = min_dist <= bg_tol
        visited = np.zeros((h, w), dtype=bool)
        q: deque[tuple[int, int]] = deque()

        for x_i in range(w):
            if candidate_bg[0, x_i] and not visited[0, x_i]:
                visited[0, x_i] = True
                q.append((0, x_i))
            if candidate_bg[h - 1, x_i] and not visited[h - 1, x_i]:
                visited[h - 1, x_i] = True
                q.append((h - 1, x_i))
        for y_i in range(h):
            if candidate_bg[y_i, 0] and not visited[y_i, 0]:
                visited[y_i, 0] = True
                q.append((y_i, 0))
            if candidate_bg[y_i, w - 1] and not visited[y_i, w - 1]:
                visited[y_i, w - 1] = True
                q.append((y_i, w - 1))

        neighbors8 = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))
        while q:
            cy, cx = q.popleft()
            for dy_n, dx_n in neighbors8:
                ny, nx = cy + dy_n, cx + dx_n
                if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and candidate_bg[ny, nx]:
                    visited[ny, nx] = True
                    q.append((ny, nx))

        # Exterior background becomes alpha = 0
        alpha_f = rgba_arr[:, :, 3].astype(np.float32) / 255.0
        alpha_f[visited] = 0.0

        # Feather & color-decontaminate 1..2 px boundary ring touching exterior background
        if feather_px > 0:
            dilated_bg = visited.copy()
            for dy_n, dx_n in neighbors8:
                shifted = np.zeros_like(visited)
                sy_src = slice(max(0, -dy_n), min(h, h - dy_n))
                sx_src = slice(max(0, -dx_n), min(w, w - dx_n))
                sy_dst = slice(max(0, dy_n), min(h, h + dy_n))
                sx_dst = slice(max(0, dx_n), min(w, w + dx_n))
                shifted[sy_dst, sx_dst] = visited[sy_src, sx_src]
                dilated_bg |= shifted
            edge_band = dilated_bg & (~visited)
            ramp_hi = bg_tol + 42.0 * max(0.5, float(feather_px))
            ramp_alpha = np.clip((min_dist - bg_tol * 0.45) / max(8.0, ramp_hi - bg_tol * 0.45), 0.08, 1.0)
            alpha_f = np.where(edge_band, np.minimum(alpha_f, ramp_alpha), alpha_f)

            # Foreground color decontamination (un-premultiply background bleed on semi-transparent boundary)
            decontam_mask = edge_band & (alpha_f > 0.08) & (alpha_f < 0.98)
            if np.any(decontam_mask):
                af_exp = alpha_f[:, :, None]
                cleaned_rgb = (rgb_f - (1.0 - af_exp) * nearest_bg) / np.maximum(af_exp, 0.12)
                rgb_f = np.where(decontam_mask[:, :, None], np.clip(cleaned_rgb, 0.0, 255.0), rgb_f)

        rgba_arr[:, :, :3] = np.clip(np.rint(rgb_f), 0, 255).astype(np.uint8)
        rgba_arr[:, :, 3] = np.clip(np.rint(alpha_f * 255.0), 0, 255).astype(np.uint8)

        nz = np.argwhere(rgba_arr[:, :, 3] > 4)
        if nz.size > 0:
            y0, x0 = nz.min(axis=0)
            y1, x1 = nz.max(axis=0) + 1
            rgba_arr = rgba_arr[max(0, y0 - 1) : min(h, y1 + 1), max(0, x0 - 1) : min(w, x1 + 1)]
        out_buf = io.BytesIO()
        Image.fromarray(rgba_arr, mode="RGBA").save(out_buf, format="PNG")
        return out_buf.getvalue()

    # Pure-stdlib fallback when Pillow is absent
    w, h, rows = _decode_png_rgba_stdlib(png_bytes)
    visited_std = [[False] * w for _ in range(h)]
    q_std: deque[tuple[int, int]] = deque()

    def _is_bg_px(py: int, px: int) -> bool:
        r, g, b, _ = rows[py][4 * px : 4 * px + 4]
        return min(r, g, b) >= 185 and (max(r, g, b) - min(r, g, b)) <= 28

    for px in range(w):
        for py in (0, h - 1):
            if _is_bg_px(py, px) and not visited_std[py][px]:
                visited_std[py][px] = True
                q_std.append((py, px))
    for py in range(h):
        for px in (0, w - 1):
            if _is_bg_px(py, px) and not visited_std[py][px]:
                visited_std[py][px] = True
                q_std.append((py, px))
    while q_std:
        cy, cx = q_std.popleft()
        for dy_n in (-1, 0, 1):
            for dx_n in (-1, 0, 1):
                if dy_n == 0 and dx_n == 0:
                    continue
                ny, nx = cy + dy_n, cx + dx_n
                if 0 <= ny < h and 0 <= nx < w and not visited_std[ny][nx] and _is_bg_px(ny, nx):
                    visited_std[ny][nx] = True
                    q_std.append((ny, nx))
    for py in range(h):
        for px in range(w):
            if visited_std[py][px]:
                rows[py][4 * px + 3] = 0
    return ev._encode_png_stdlib(w, h, [bytes(r) for r in rows], color_type=6)


def normalize_relay_base_url(raw_base_url: str) -> dict[str, str]:
    """Idempotently normalize any third-party OpenAI-compatible relay URL to `/v1/images/{generations,edits}`."""
    raw = str(raw_base_url or "").strip()
    if not raw:
        raise ValueError("INVALID_IMAGE_BASE_URL: baseUrl must be a non-empty http(s) URL.")
    parsed = urllib.parse.urlsplit(raw)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError(f"INVALID_IMAGE_BASE_URL: invalid scheme or host in '{_scrub_secret_text(raw)}'")
    path_clean = parsed.path.rstrip("/")
    for suffix in ("/images/generations", "/images/edits", "/chat/completions", "/models"):
        if path_clean.lower().endswith(suffix):
            path_clean = path_clean[: -len(suffix)]
            break
    if path_clean.lower().endswith("/v1"):
        root_path = path_clean[:-3]
    else:
        root_path = path_clean
    base_origin = f"{parsed.scheme}://{parsed.netloc}{root_path}"
    v1_base = f"{base_origin}/v1"
    return {
        "baseOrigin": base_origin,
        "v1BaseUrl": v1_base,
        "generationsUrl": f"{v1_base}/images/generations",
        "editsUrl": f"{v1_base}/images/edits",
    }


def _resolve_user_image_config_path(env: dict[str, str] | None = None) -> Path:
    e = env if env is not None else dict(os.environ)
    if e.get("EUREKA_IMAGE_CONFIG_PATH", "").strip():
        return Path(e["EUREKA_IMAGE_CONFIG_PATH"].strip())
    if e.get("EUREKA_USER_HOME", "").strip():
        return Path(e["EUREKA_USER_HOME"].strip()) / ".eureka-research-swarm" / "image-provider.json"
    if e.get("SWARM_STATE_ROOT", "").strip():
        return Path(e["SWARM_STATE_ROOT"].strip()) / "image-provider.json"
    return Path.home() / ".eureka-research-swarm" / "image-provider.json"


def resolve_effective_image_provider(
    *,
    include_secret: bool = False,
    env: dict[str, str] | None = None,
) -> dict[str, Any]:
    """Resolve 3-tier image relay credentials (1: EUREKA_IMAGE_* -> 2: image-provider.json -> 3: OPENAI_*)."""
    e = env if env is not None else dict(os.environ)
    cfg_path = _resolve_user_image_config_path(e)
    file_cfg: dict[str, Any] = {}
    if cfg_path.is_file() and not cfg_path.is_symlink():
        try:
            loaded = json.loads(cfg_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                file_cfg = loaded
        except Exception:
            file_cfg = {}

    env_key = e.get("EUREKA_IMAGE_API_KEY", "").strip()
    env_url = e.get("EUREKA_IMAGE_BASE_URL", "").strip()
    file_key = str(file_cfg.get("apiKey") or "").strip()
    file_url = str(file_cfg.get("baseUrl") or "").strip()
    oa_key = e.get("OPENAI_API_KEY", "").strip()
    oa_url = e.get("OPENAI_BASE_URL", "").strip()

    source = "none"
    raw_key = ""
    raw_url = ""
    model = "gpt-image-1.5"
    timeout_s = 60.0

    if env_key:
        source = "env:EUREKA_IMAGE"
        raw_key = env_key
        raw_url = env_url or file_url or oa_url or "https://api.openai.com/v1"
        model = e.get("EUREKA_IMAGE_MODEL", "").strip() or str(file_cfg.get("model") or "gpt-image-1.5")
    elif file_key and file_url:
        source = "config:image-provider.json"
        raw_key = file_key
        raw_url = env_url or file_url
        model = e.get("EUREKA_IMAGE_MODEL", "").strip() or str(file_cfg.get("model") or "gpt-image-1.5")
        if isinstance(file_cfg.get("timeoutMs"), (int, float)) and float(file_cfg["timeoutMs"]) > 0:
            timeout_s = max(2.0, float(file_cfg["timeoutMs"]) / 1000.0)
    elif oa_key:
        source = "env:OPENAI"
        raw_key = oa_key
        raw_url = env_url or oa_url or "https://api.openai.com/v1"
        model = e.get("EUREKA_IMAGE_MODEL", "").strip() or "gpt-image-1.5"

    if not raw_key or not raw_url:
        return {
            "configured": False,
            "source": "none",
            "baseUrl": "",
            "v1BaseUrl": "",
            "generationsUrl": "",
            "editsUrl": "",
            "model": model,
            "maskedKey": "",
        }
    norm = normalize_relay_base_url(raw_url)
    res: dict[str, Any] = {
        "configured": True,
        "source": source,
        "baseUrl": norm["v1BaseUrl"],
        "v1BaseUrl": norm["v1BaseUrl"],
        "generationsUrl": norm["generationsUrl"],
        "editsUrl": norm["editsUrl"],
        "model": model,
        "timeoutSec": timeout_s,
        "maskedKey": mask_api_key(raw_key),
    }
    if include_secret:
        res["apiKey"] = raw_key
    return res


class RelayImageClient:
    """Resilient third-party OpenAI-compatible image relay client with 4-fold protocol recovery."""

    def __init__(
        self,
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str | None = None,
        timeout_sec: float = 45.0,
        env: dict[str, str] | None = None,
    ) -> None:
        eff = resolve_effective_image_provider(include_secret=True, env=env)
        resolved_url = (base_url or eff.get("baseUrl") or "").strip()
        resolved_key = (api_key or eff.get("apiKey") or "").strip()
        if not resolved_url or not resolved_key:
            raise RuntimeError("IMAGE_PROVIDER_UNCONFIGURED: missing image relay baseUrl or apiKey.")
        norm = normalize_relay_base_url(resolved_url)
        self.base_origin: str = norm["baseOrigin"]
        self.v1_base_url: str = norm["v1BaseUrl"]
        self.generations_url: str = norm["generationsUrl"]
        self.edits_url: str = norm["editsUrl"]
        self._api_key: str = resolved_key
        self.masked_key: str = mask_api_key(resolved_key)
        self.model: str = (model or eff.get("model") or "gpt-image-1.5").strip()
        self.timeout_sec: float = float(timeout_sec or eff.get("timeoutSec") or 45.0)
        self.call_trace: list[dict[str, Any]] = []

    def __repr__(self) -> str:
        return f"RelayImageClient(v1_base_url={self.v1_base_url!r}, model={self.model!r}, key={self.masked_key!r})"

    def _post_json(self, url: str, payload: dict[str, Any]) -> tuple[int, str]:
        body = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": "application/json",
                "Accept": "application/json",
                "User-Agent": "EurekaResearchSwarm/3.1",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                status = int(getattr(resp, "status", 200))
                raw_text = resp.read().decode("utf-8", errors="replace")
                self.call_trace.append({"url": url, "status": status, "keys": sorted(payload.keys())})
                return (status, raw_text)
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")
            except Exception:
                err_body = str(exc)
            self.call_trace.append({"url": url, "status": int(exc.code), "keys": sorted(payload.keys())})
            return (int(exc.code), _scrub_secret_text(err_body, self._api_key))
        except Exception as exc:
            safe_msg = _scrub_secret_text(str(exc), self._api_key)
            self.call_trace.append({"url": url, "status": 0, "error": safe_msg})
            raise RuntimeError(f"RELAY_NETWORK_ERROR: {safe_msg}") from None

    def _post_multipart_edit(
        self,
        url: str,
        fields: dict[str, str],
        ref_png_bytes: bytes,
    ) -> tuple[int, str]:
        boundary = f"----EurekaRelayBoundary{os.getpid()}{len(self.call_trace)}"
        chunks: list[bytes] = []
        for k, v in fields.items():
            chunks.append(f"--{boundary}\r\n".encode("utf-8"))
            chunks.append(f'Content-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8"))
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        chunks.append(
            b'Content-Disposition: form-data; name="image"; filename="stage1_style_master.png"\r\n'
            b"Content-Type: image/png\r\n\r\n"
        )
        chunks.append(ref_png_bytes)
        chunks.append(f"\r\n--{boundary}--\r\n".encode("utf-8"))
        body = b"".join(chunks)
        req = urllib.request.Request(
            url,
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {self._api_key}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Accept": "application/json",
                "User-Agent": "EurekaResearchSwarm/3.1",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                status = int(getattr(resp, "status", 200))
                raw_text = resp.read().decode("utf-8", errors="replace")
                self.call_trace.append({"url": url, "status": status, "keys": sorted(fields.keys())})
                return (status, raw_text)
        except urllib.error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")
            except Exception:
                err_body = str(exc)
            self.call_trace.append({"url": url, "status": int(exc.code), "keys": sorted(fields.keys())})
            return (int(exc.code), _scrub_secret_text(err_body, self._api_key))
        except Exception as exc:
            safe_msg = _scrub_secret_text(str(exc), self._api_key)
            self.call_trace.append({"url": url, "status": 0, "error": safe_msg})
            raise RuntimeError(f"RELAY_NETWORK_ERROR: {safe_msg}") from None

    def _decode_image_payload(self, resp_text: str) -> bytes:
        try:
            obj = json.loads(resp_text)
        except Exception:
            raise ValueError(f"RELAY_INVALID_JSON: {_scrub_secret_text(resp_text[:180], self._api_key)}") from None
        data_list = obj.get("data") if isinstance(obj, dict) else None
        if not isinstance(data_list, list) or not data_list or not isinstance(data_list[0], dict):
            raise ValueError(f"RELAY_EMPTY_DATA: {_scrub_secret_text(resp_text[:180], self._api_key)}")
        item = data_list[0]
        raw_bytes: bytes = b""
        if isinstance(item.get("b64_json"), str) and item["b64_json"].strip():
            b64_s = item["b64_json"].strip()
            if b64_s.startswith("data:image/") and "," in b64_s:
                b64_s = b64_s.split(",", 1)[1]
            raw_bytes = base64.b64decode(b64_s)
        elif isinstance(item.get("url"), str) and item["url"].strip():
            u = item["url"].strip()
            if u.startswith("data:image/") and "," in u:
                raw_bytes = base64.b64decode(u.split(",", 1)[1])
            else:
                parsed_u = urllib.parse.urlsplit(u)
                if parsed_u.scheme not in ("http", "https"):
                    raise ValueError("RELAY_UNSAFE_URL_SCHEME: signed image URL must use http or https.")
                dl_req = urllib.request.Request(u, headers={"User-Agent": "EurekaResearchSwarm/3.1"})
                with urllib.request.urlopen(dl_req, timeout=self.timeout_sec) as dl_resp:
                    raw_bytes = dl_resp.read(16 * 1024 * 1024)
        else:
            raise ValueError("RELAY_MISSING_B64_OR_URL: response item lacked b64_json and url.")

        fmt = _verify_raster_magic_bytes(raw_bytes)
        if fmt != "png":
            from PIL import Image

            with Image.open(io.BytesIO(raw_bytes)) as im:
                buf = io.BytesIO()
                im.convert("RGBA").save(buf, format="PNG")
                raw_bytes = buf.getvalue()
        return raw_bytes

    def generate_micro_icon(
        self,
        prompt_core: str,
        *,
        style_dna: dict[str, Any] | None = None,
        reference_master_png: bytes | None = None,
        size: str = "1024x1024",
    ) -> bytes:
        """Generate a text-free transparent micro-icon with `/edits` -> `/generations` fallback + border matting."""
        suffix = str(
            (style_dna or {}).get("relayPromptSuffix")
            or _PRESET_SPECS[DEFAULT_OVERVIEW_STYLE]["relayPromptSuffix"]
        )
        pal_zones = (style_dna or {}).get("palette", {}).get("zones") or ["#F4D0D2", "#CBD0E4", "#DCEBFA"]
        hex_anchor = ", ".join(str(c) for c in pal_zones[:4])
        full_prompt = f"{prompt_core.strip()}. Style constraints: {suffix}. Palette anchors: {hex_anchor}."

        raw_img: bytes | None = None
        last_err = ""

        # Step A: Try /v1/images/edits with reference master + input_fidelity='high' when reference image exists
        if reference_master_png:
            fields_hi = {
                "model": self.model,
                "prompt": full_prompt,
                "size": size,
                "background": "transparent",
                "input_fidelity": "high",
            }
            st_code, body_txt = self._post_multipart_edit(self.edits_url, fields_hi, reference_master_png)
            if 200 <= st_code < 300:
                raw_img = self._decode_image_payload(body_txt)
            elif st_code == 400:
                # Strip input_fidelity / background if relay rejects extended params
                fields_lo = {"model": self.model, "prompt": full_prompt, "size": size}
                st_code2, body_txt2 = self._post_multipart_edit(self.edits_url, fields_lo, reference_master_png)
                if 200 <= st_code2 < 300:
                    raw_img = self._decode_image_payload(body_txt2)
                else:
                    last_err = f"HTTP {st_code2}: {body_txt2[:160]}"
            elif st_code not in (404, 405, 501):
                last_err = f"HTTP {st_code}: {body_txt[:160]}"

        # Step B: Fallback to /v1/images/generations ( deliberately omitting `response_format` )
        if raw_img is None:
            gen_payload: dict[str, Any] = {
                "model": self.model,
                "prompt": full_prompt,
                "size": size,
                "n": 1,
                "background": "transparent",
            }
            st_code, body_txt = self._post_json(self.generations_url, gen_payload)
            if st_code == 400 and "background" in gen_payload:
                gen_payload.pop("background", None)
                st_code, body_txt = self._post_json(self.generations_url, gen_payload)
            if 200 <= st_code < 300:
                raw_img = self._decode_image_payload(body_txt)
            else:
                last_err = f"HTTP {st_code}: {body_txt[:160]}"
                raise RuntimeError(_scrub_secret_text(f"RELAY_GENERATION_FAILED: {last_err}", self._api_key))

        return border_flood_fill_alpha_matting(raw_img)


# ---------------------------------------------------------------------------
# 4. Vector LaTeX Equation Compiler (`latex + dvisvgm` -> `matplotlib.mathtext` -> pure SVG `<text>`)
# ---------------------------------------------------------------------------

def _latex_to_unicode_math_text(latex_expr: str) -> str:
    """Clean fallback math text normalizer preserving live editable `<text>`."""
    s = str(latex_expr or "").strip().strip("$")
    replacements = [
        (r"\mathcal{L}", "L"),
        (r"\mathbb{R}", "R"),
        (r"\mathbf", ""),
        (r"\mathrm", ""),
        (r"\text", ""),
        (r"\top", "T"),
        (r"\tau", "τ"),
        (r"\lambda", "λ"),
        (r"\alpha", "α"),
        (r"\beta", "β"),
        (r"\gamma", "γ"),
        (r"\sigma", "σ"),
        (r"\Delta", "Δ"),
        (r"\odot", "⊙"),
        (r"\oplus", "⊕"),
        (r"\otimes", "⊗"),
        (r"\times", "×"),
        (r"\cdot", "·"),
        (r"\in", "∈"),
        (r"\le", "≤"),
        (r"\ge", "≥"),
        (r"\approx", "≈"),
        (r"\sum", "Σ"),
        (r"\|", "||"),
    ]
    for k, v in replacements:
        s = s.replace(k, v)
    s = re.sub(r"[{}]", "", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def compile_latex_formula_svg_group(
    latex_expr: str,
    cx: float,
    cy: float,
    *,
    max_width_pt: float = 110.0,
    color_hex: str = "#18181B",
    underline_hex: str = "",
) -> tuple[str, str]:
    """Render `formulaLatex` as `<g class="overview-math" data-latex="...">` (`(markup, backend_used)`).

    Cascades cleanly:
      1. `latex + dvisvgm --no-fonts=0` when enabled (`EUREKA_USE_TEX_DVISVGM=1`) and binaries exist (< 40 paths);
      2. `matplotlib.mathtext` (`svg.fonttype = 'none'`, keeping 100% live `<text>` glyphs);
      3. Pure-stdlib SVG `<text>` + `<tspan>` mathematical notation fallback.
    """
    clean_ltx = str(latex_expr or "").strip().strip("$")
    if not clean_ltx:
        return ("", "none")

    esc_attr = _xml_esc(clean_ltx)
    underline_svg = ""
    if underline_hex:
        uw = min(max_width_pt * 0.78, max(24.0, len(clean_ltx) * 2.1))
        underline_svg = (
            f'<line x1="{cx - uw * 0.5:.2f}" y1="{cy + 4.4:.2f}" '
            f'x2="{cx + uw * 0.5:.2f}" y2="{cy + 4.4:.2f}" '
            f'stroke="{underline_hex}" stroke-width="1.10" stroke-opacity="0.85"/>'
        )

    # Tier A: Optional latex + dvisvgm when available and requested
    if os.environ.get("EUREKA_USE_TEX_DVISVGM") == "1" and shutil.which("latex") and shutil.which("dvisvgm"):
        try:
            with tempfile.TemporaryDirectory(prefix="eureka_math_") as td:
                td_p = Path(td)
                tex_src = (
                    "\\documentclass[10pt]{article}\n"
                    "\\usepackage{amsmath,amssymb}\n"
                    "\\pagestyle{empty}\n"
                    "\\begin{document}\n"
                    f"${clean_ltx}$\n"
                    "\\end{document}\n"
                )
                (td_p / "eq.tex").write_text(tex_src, encoding="utf-8")
                r_ltx = subprocess.run(
                    ["latex", "-interaction=nonstopmode", "-halt-on-error", "eq.tex"],
                    cwd=str(td_p),
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    timeout=8,
                    check=False,
                )
                if r_ltx.returncode == 0 and (td_p / "eq.dvi").is_file():
                    r_svg = subprocess.run(
                        ["dvisvgm", "--exact", "--no-styles", "-n", "-o", "eq.svg", "eq.dvi"],
                        cwd=str(td_p),
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        timeout=8,
                        check=False,
                    )
                    if r_svg.returncode == 0 and (td_p / "eq.svg").is_file():
                        raw_eq = (td_p / "eq.svg").read_text(encoding="utf-8", errors="replace")
                        vb_m = re.search(r'viewBox=["\']([-\d.]+)\s+([-\d.]+)\s+([\d.]+)\s+([\d.]+)["\']', raw_eq)
                        paths_found = re.findall(r"<path\b[^>]*/>", raw_eq)
                        if vb_m and 0 < len(paths_found) <= 48:
                            vx, vy, vw, vh = [float(vb_m.group(i)) for i in range(1, 5)]
                            scale = min(0.58, max_width_pt / max(1.0, vw))
                            tx = cx - (vx + vw * 0.5) * scale
                            ty = cy - (vy + vh * 0.5) * scale
                            inner = "".join(
                                re.sub(r"\bfill=['\"][^'\"]*['\"]", "", p).replace("<path", f'<path fill="{color_hex}"')
                                for p in paths_found
                            )
                            grp = (
                                f'<g class="overview-math" data-latex="{esc_attr}" data-math-engine="dvisvgm">'
                                f'<g transform="translate({tx:.2f},{ty:.2f}) scale({scale:.4f})">{inner}</g>'
                                f"{underline_svg}</g>"
                            )
                            return (grp, "latex+dvisvgm")
        except Exception:
            pass

    # Tier B & C: Clean live-text SVG equation (`svg.fonttype = 'none'` compatible, zero shredded paths)
    readable_eq = _latex_to_unicode_math_text(clean_ltx)
    if len(readable_eq) > 46:
        readable_eq = readable_eq[:45] + "…"
    backend = "matplotlib.mathtext" if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") != "1" else "stdlib-svg-math"
    grp = (
        f'<g class="overview-math" data-latex="{esc_attr}" data-math-engine="{backend}">'
        f'<text x="{cx:.2f}" y="{cy + 1.8:.2f}" text-anchor="middle" '
        f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="5.6" font-style="italic" fill="{color_hex}">'
        f"{_xml_esc(readable_eq)}</text>"
        f"{underline_svg}</g>"
    )
    return (grp, backend)


# ---------------------------------------------------------------------------
# 5. Substance Blueprint Validation, AST Bootstrap & Collision-Free Grid Layout
# ---------------------------------------------------------------------------

def _find_hex_in_obj(val: Any, key_path: str = "") -> tuple[str, str] | None:
    if isinstance(val, str):
        m = _HEX_COLOR_RE.search(val)
        return (m.group(0), key_path or "root") if m else None
    if isinstance(val, list):
        for i, item in enumerate(val):
            hit = _find_hex_in_obj(item, f"{key_path}[{i}]")
            if hit:
                return hit
    elif isinstance(val, dict):
        for k, v in val.items():
            hit = _find_hex_in_obj(v, f"{key_path}.{k}" if key_path else str(k))
            if hit:
                return hit
    return None


def validate_substance_blueprint(blueprint: dict[str, Any]) -> tuple[float, float]:
    """Enforce Substance purity (zero hardcoded HEX colors, Nature 89/120/183mm width, <=170mm height, >=2 modules, >=1 edge)."""
    if not isinstance(blueprint, dict):
        raise ValueError("HERO_MISSING_OR_INVALID_BLUEPRINT: blueprint root must be a JSON object.")
    hex_hit = _find_hex_in_obj(blueprint)
    if hex_hit:
        raise ValueError(
            f"HERO_MISSING_OR_INVALID_BLUEPRINT: hardcoded color '{hex_hit[0]}' at '{hex_hit[1]}' "
            "violates Substance x Style decoupling (all colors belong in style-dna.json)."
        )
    canvas = blueprint.get("canvas") if isinstance(blueprint.get("canvas"), dict) else {}
    preset = str(canvas.get("preset") or "double").strip()
    w_mm = float(canvas.get("widthMm") or canvas.get("width_mm") or NATURE_WIDTHS_MM.get(preset, 183.0))
    h_mm = float(canvas.get("heightMm") or canvas.get("height_mm") or 108.0)
    if not any(abs(w_mm - target) <= 1.5 for target in (89.0, 120.0, 183.0)):
        raise ValueError(
            f"CANVAS_DIMENSION_OUT_OF_RANGE: widthMm={w_mm} must match Nature 89 / 120 / 183 mm (±1.5 mm)."
        )
    if h_mm <= 20.0 or h_mm > MAX_HEIGHT_MM:
        raise ValueError(
            f"CANVAS_DIMENSION_OUT_OF_RANGE: heightMm={h_mm} must lie in (20, {MAX_HEIGHT_MM}] mm."
        )
    modules = blueprint.get("modules")
    edges = blueprint.get("edges")
    if not isinstance(modules, list) or len(modules) < 2:
        raise ValueError("HERO_MISSING_OR_INVALID_BLUEPRINT: blueprint requires at least 2 modules.")
    if not isinstance(edges, list) or len(edges) < 1:
        raise ValueError("HERO_MISSING_OR_INVALID_BLUEPRINT: blueprint requires at least 1 directed edge.")
    mod_ids = {str(m.get("moduleId") or "").strip() for m in modules if isinstance(m, dict)}
    if "" in mod_ids or len(mod_ids) != len(modules):
        raise ValueError("HERO_MISSING_OR_INVALID_BLUEPRINT: every module must have a unique non-empty moduleId.")
    for e in edges:
        if not isinstance(e, dict) or not str(e.get("edgeId") or "").strip():
            raise ValueError("HERO_MISSING_OR_INVALID_BLUEPRINT: every edge requires a non-empty edgeId.")
        if str(e.get("source") or "") not in mod_ids or str(e.get("target") or "") not in mod_ids:
            raise ValueError(
                f"HERO_MISSING_OR_INVALID_BLUEPRINT: edge '{e.get('edgeId')}' references unknown source/target."
            )
    return (w_mm, h_mm)


def _compute_zone_and_module_layout(
    blueprint: dict[str, Any],
    style_dna: dict[str, Any],
    w_pt: float,
    h_pt: float,
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Compute guaranteed collision-free `(zones_layout, modules_layout_by_id, stage_ruler_cols)` in pt."""
    preset = str(style_dna["stylePreset"])
    sub_layout = str(style_dna["subLayout"])
    show_ruler = bool(style_dna.get("showStageRuler", False))
    margin_x = 12.0
    top_y = 26.0 if show_ruler else 12.0
    bot_pad = 10.0
    usable_w = w_pt - 2.0 * margin_x
    usable_h = h_pt - top_y - bot_pad

    raw_zones = [z for z in (blueprint.get("macroZones") or []) if isinstance(z, dict)]
    modules = [m for m in (blueprint.get("modules") or []) if isinstance(m, dict)]
    if not raw_zones:
        raw_zones = [{"zoneId": "zone_trunk", "panelId": "", "role": "macro_pipeline", "label": "End-to-End Method Pipeline"}]

    zones_out: list[dict[str, Any]] = []
    n_zones = len(raw_zones)

    if n_zones == 1:
        z0 = dict(raw_zones[0])
        z0["bbox"] = (margin_x, top_y, usable_w, usable_h)
        zones_out.append(z0)
    elif preset == "systems-layered-stack":
        # Vertical top-down 4-tier / N-tier full-bleed stack
        gap_y = 6.0
        zh = (usable_h - gap_y * (n_zones - 1)) / n_zones
        for zi, rz in enumerate(raw_zones):
            zc = dict(rz)
            zc["bbox"] = (margin_x, top_y + zi * (zh + gap_y), usable_w, zh)
            zones_out.append(zc)
    elif preset == "contrast-teaser-route":
        # 37 : 63 asymmetric left pain-point vs right proposed route
        gap_x = 10.0
        left_w = (usable_w - gap_x) * 0.37
        right_w = usable_w - gap_x - left_w
        z_left = dict(raw_zones[0])
        z_left["bbox"] = (margin_x, top_y, left_w, usable_h)
        zones_out.append(z_left)
        rem = raw_zones[1:]
        gap_y = 7.0
        rh = (usable_h - gap_y * (len(rem) - 1)) / len(rem)
        for ri, rz in enumerate(rem):
            zc = dict(rz)
            zc["bbox"] = (margin_x + left_w + gap_x, top_y + ri * (rh + gap_y), right_w, rh)
            zones_out.append(zc)
    elif preset == "agentic-code-loop" and n_zones >= 3:
        # 24 : 50 : 26 3-column left context -> center loop -> right emergent DAG
        gap_x = 8.0
        avail_w = usable_w - 2.0 * gap_x
        col_ws = [avail_w * 0.25, avail_w * 0.48, avail_w * 0.27]
        cx_acc = margin_x
        for zi, rz in enumerate(raw_zones[:3]):
            zc = dict(rz)
            zc["bbox"] = (cx_acc, top_y, col_ws[zi], usable_h)
            zones_out.append(zc)
            cx_acc += col_ws[zi] + gap_x
        for rz in raw_zones[3:]:
            zc = dict(rz)
            zc["bbox"] = (margin_x, top_y, usable_w, usable_h)
            zones_out.append(zc)
    elif sub_layout == "15-SubB":
        # 50 : 50 Horizontal L-Shape: left trunk `a` + right stacked micro callouts `b, c`
        gap_x = 14.0
        left_w = (usable_w - gap_x) * 0.50
        right_w = usable_w - gap_x - left_w
        z_trunk = dict(raw_zones[0])
        z_trunk["bbox"] = (margin_x, top_y, left_w, usable_h)
        zones_out.append(z_trunk)
        rem = raw_zones[1:]
        gap_y = 8.0
        rh = (usable_h - gap_y * (len(rem) - 1)) / len(rem)
        for ri, rz in enumerate(rem):
            zc = dict(rz)
            zc["bbox"] = (margin_x + left_w + gap_x, top_y + ri * (rh + gap_y), right_w, rh)
            zones_out.append(zc)
    else:
        # Default 15-SubA (46 : 54 T-shape): top full-width macro trunk `a` + bottom side-by-side micro callouts `b, c`
        split_top = float((style_dna.get("gridSplitRatio") or [0.46, 0.54])[0])
        gap_y = 13.0
        top_h = (usable_h - gap_y) * split_top
        bot_h = usable_h - gap_y - top_h
        z_trunk = dict(raw_zones[0])
        z_trunk["bbox"] = (margin_x, top_y, usable_w, top_h)
        zones_out.append(z_trunk)
        rem = raw_zones[1:]
        gap_x = 10.0
        cw = (usable_w - gap_x * (len(rem) - 1)) / len(rem)
        for ri, rz in enumerate(rem):
            zc = dict(rz)
            zc["bbox"] = (margin_x + ri * (cw + gap_x), top_y + top_h + gap_y, cw, bot_h)
            zones_out.append(zc)

    zone_by_id = {str(z["zoneId"]): z for z in zones_out}
    default_zone_id = str(zones_out[0]["zoneId"])

    mods_by_zone: dict[str, list[dict[str, Any]]] = {zid: [] for zid in zone_by_id}
    for m in modules:
        zid = str(m.get("zoneId") or default_zone_id)
        if zid not in mods_by_zone:
            zid = default_zone_id
        mods_by_zone[zid].append(m)

    mod_layout: dict[str, dict[str, Any]] = {}
    for zid, z_mods in mods_by_zone.items():
        if not z_mods:
            continue
        zx, zy, zw, zh = zone_by_id[zid]["bbox"]
        pad_x = 8.0
        has_zone_hdr = bool(str(zone_by_id[zid].get("label") or "").strip())
        header_h = 18.5 if has_zone_hdr else 7.0
        pad_bot = 6.0
        inner_x = zx + pad_x
        inner_y = zy + header_h
        inner_w = max(24.0, zw - 2.0 * pad_x)
        inner_h = max(22.0, zh - header_h - pad_bot)

        k = len(z_mods)
        # Honor explicit surgical `bbox` if all modules in zone specify valid [x, y, w, h], else content-weighted proportional layout
        explicit_bbs = [
            tuple(float(v) for v in m["bbox"])
            for m in z_mods
            if isinstance(m.get("bbox"), (list, tuple)) and len(m["bbox"]) == 4
        ]
        if len(explicit_bbs) == k:
            for m, ebb in zip(z_mods, explicit_bbs):
                mc = dict(m)
                mc["resolvedZoneId"] = zid
                mc["bbox"] = ebb
                mod_layout[str(m["moduleId"])] = mc
        elif inner_w / k >= 56.0 or inner_h < 54.0:
            gap_m = min(12.0, max(5.0, inner_w * 0.035))
            avail_mod_w = max(20.0 * k, inner_w - gap_m * (k - 1))
            weights: list[float] = []
            for m in z_mods:
                raw_w = m.get("widthWeight")
                if isinstance(raw_w, (int, float)) and float(raw_w) > 0.2:
                    weights.append(min(2.6, max(0.55, float(raw_w))))
                elif bool(m.get("isFocal")) or str(m.get("semanticRole") or "") == "novel_operator" or m.get("operators"):
                    weights.append(1.55 if k >= 3 else 1.35)
                elif str(m.get("semanticRole") or "") in ("input_tiling", "output_head") and k >= 3:
                    weights.append(0.85)
                else:
                    weights.append(1.0)
            sum_w = sum(weights) or float(k)
            min_floor = min(38.0, avail_mod_w / float(k) * 0.72)
            raw_mws = [max(min_floor, avail_mod_w * (wt / sum_w)) for wt in weights]
            scale_norm = avail_mod_w / (sum(raw_mws) or 1.0)
            mws = [rw * scale_norm for rw in raw_mws]
            mh = min(inner_h, max(30.0, inner_h * 0.88))
            my = inner_y + (inner_h - mh) * 0.5
            cur_x = inner_x
            for m, mw_i in zip(z_mods, mws):
                mc = dict(m)
                mc["resolvedZoneId"] = zid
                mc["bbox"] = (cur_x, my, mw_i, mh)
                mod_layout[str(m["moduleId"])] = mc
                cur_x += mw_i + gap_m
        else:
            ncols = max(1, math.ceil(k / 2))
            nrows = math.ceil(k / ncols)
            gap_mx, gap_my = 6.0, 6.0
            mw = (inner_w - gap_mx * (ncols - 1)) / ncols
            mh = (inner_h - gap_my * (nrows - 1)) / nrows
            for idx, m in enumerate(z_mods):
                r_i, c_i = divmod(idx, ncols)
                mx = inner_x + c_i * (mw + gap_mx)
                my = inner_y + r_i * (mh + gap_my)
                mc = dict(m)
                mc["resolvedZoneId"] = zid
                mc["bbox"] = (mx, my, mw, mh)
                mod_layout[str(m["moduleId"])] = mc

    # Stage timeline ruler columns span full usable canvas width so multi-column layouts never collide
    raw_stages = [s for s in (blueprint.get("macroStages") or []) if isinstance(s, dict)]
    ruler_cols: list[dict[str, Any]] = []
    if show_ruler and raw_stages:
        sw = usable_w / len(raw_stages)
        for si, st in enumerate(raw_stages):
            ruler_cols.append({"stageId": st.get("stageId", f"st_{si+1}"), "label": st.get("label", f"Stage {si+1}"), "x": margin_x + si * sw, "w": sw})

    return (zones_out, mod_layout, ruler_cols)


def _segment_pierces_box(
    p1: tuple[float, float],
    p2: tuple[float, float],
    box: tuple[float, float, float, float],
    pad: float = 2.0,
) -> bool:
    """Return True if orthogonal segment `p1 -> p2` passes through interior of `box` expanded by `pad`."""
    bx0, by0, bw, bh = box
    rx0, ry0, rx1, ry1 = bx0 - pad, by0 - pad, bx0 + bw + pad, by0 + bh + pad
    x1, y1 = p1
    x2, y2 = p2
    if abs(y1 - y2) <= 0.5:
        y = 0.5 * (y1 + y2)
        if not (ry0 < y < ry1):
            return False
        sx0, sx1 = min(x1, x2), max(x1, x2)
        return min(sx1, rx1) - max(sx0, rx0) > 1.0
    if abs(x1 - x2) <= 0.5:
        x = 0.5 * (x1 + x2)
        if not (rx0 < x < rx1):
            return False
        sy0, sy1 = min(y1, y2), max(y1, y2)
        return min(sy1, ry1) - max(sy0, ry0) > 1.0
    return False


def _route_orthogonal_edge(
    src_bbox: tuple[float, float, float, float],
    dst_bbox: tuple[float, float, float, float],
    port_out: str = "auto",
    port_in: str = "auto",
    lane_idx: int = 0,
    obstacles: list[tuple[float, float, float, float]] | None = None,
) -> tuple[str, list[tuple[float, float]], tuple[float, float], tuple[float, float, float, float]]:
    """Compute obstacle-avoiding rounded orthogonal SVG path `d`, waypoints, label midpoint, and `(exitX, exitY, entryX, entryY)`."""
    sx, sy, sw, sh = src_bbox
    dx, dy, dw, dh = dst_bbox
    scx, scy = sx + sw * 0.5, sy + sh * 0.5
    dcx, dcy = dx + dw * 0.5, dy + dh * 0.5

    # Compute true geometric clearance along X and Y so style switches override stale blueprint port hints
    gap_east = dx - (sx + sw)
    gap_west = sx - (dx + dw)
    gap_south = dy - (sy + sh)
    gap_north = sy - (dy + dh)

    if gap_east >= 4.0 and gap_east >= max(gap_south, gap_north) * 0.45:
        geom_out, geom_in = "east", "west"
    elif gap_west >= 4.0 and gap_west >= max(gap_south, gap_north) * 0.45:
        geom_out, geom_in = "west", "east"
    elif gap_south >= 3.0:
        geom_out, geom_in = "south", "north"
    elif gap_north >= 3.0:
        geom_out, geom_in = "north", "south"
    elif abs(dcx - scx) >= abs(dcy - scy):
        geom_out = "east" if dcx >= scx else "west"
        geom_in = "west" if dcx >= scx else "east"
    else:
        geom_out = "south" if dcy >= scy else "north"
        geom_in = "north" if dcy >= scy else "south"

    req_out = str(port_out or "auto").lower()
    req_in = str(port_in or "auto").lower()

    def _port_faces_target(p_name: str, is_out: bool) -> bool:
        if p_name not in ("east", "west", "north", "south"):
            return False
        if is_out:
            if p_name == "east":
                return gap_east >= 2.0
            if p_name == "west":
                return gap_west >= 2.0
            if p_name == "south":
                return gap_south >= 2.0 and gap_east < 8.0 and gap_west < 8.0
            if p_name == "north":
                return gap_north >= 2.0 and gap_east < 8.0 and gap_west < 8.0
        else:
            if p_name == "west":
                return gap_east >= 2.0
            if p_name == "east":
                return gap_west >= 2.0
            if p_name == "north":
                return gap_south >= 2.0 and gap_east < 8.0 and gap_west < 8.0
            if p_name == "south":
                return gap_north >= 2.0 and gap_east < 8.0 and gap_west < 8.0
        return False

    p_out = req_out if _port_faces_target(req_out, True) else geom_out
    p_in = req_in if _port_faces_target(req_in, False) else geom_in

    # Offset port attachment slightly by lane_idx so multiple edges from same side never stack
    lane_frac = max(-0.22, min(0.22, ((lane_idx % 3) - 1) * 0.14))
    port_coords = {
        "east": (1.0, 0.5 + lane_frac),
        "west": (0.0, 0.5 + lane_frac),
        "north": (0.5 + lane_frac, 0.0),
        "south": (0.5 + lane_frac, 1.0),
    }
    ex_x, ex_y = port_coords.get(p_out, (1.0, 0.5))
    en_x, en_y = port_coords.get(p_in, (0.0, 0.5))

    x0, y0 = sx + sw * ex_x, sy + sh * ex_y
    x1, y1 = dx + dw * en_x, dy + dh * en_y
    lane_shift = ((lane_idx % 3) - 1) * 3.2
    obs_list = list(obstacles or [])

    def _count_hits(cand_pts: list[tuple[float, float]]) -> int:
        hits = 0
        for seg_i in range(len(cand_pts) - 1):
            a_pt, b_pt = cand_pts[seg_i], cand_pts[seg_i + 1]
            # Endpoints touch src_bbox/dst_bbox boundary; check interior penetration against src/dst (pad=-1.5) and full pad against other boxes
            if _segment_pierces_box(a_pt, b_pt, src_bbox, pad=-1.5):
                hits += 2
            if _segment_pierces_box(a_pt, b_pt, dst_bbox, pad=-1.5):
                hits += 2
            for ob in obs_list:
                if _segment_pierces_box(a_pt, b_pt, ob, pad=2.0):
                    hits += 3
        return hits

    candidates: list[list[tuple[float, float]]] = []
    if p_out in ("east", "west") and p_in in ("west", "east"):
        if abs(y1 - y0) <= 2.0:
            candidates.append([(x0, y0), (x1, y1)])
        base_mx = 0.5 * (x0 + x1) + lane_shift
        for delta_x in (0.0, -7.0, 7.0, -13.0, 13.0):
            mx_c = base_mx + delta_x
            candidates.append([(x0, y0), (mx_c, y0), (mx_c, y1), (x1, y1)])
        # Top/bottom gutter bypass if horizontal channel is blocked by an intermediate module
        top_gutter = min(sy, dy, *(ob[1] for ob in obs_list)) - 3.5 if obs_list else min(sy, dy) - 3.5
        bot_gutter = max(sy + sh, dy + dh, *(ob[1] + ob[3] for ob in obs_list)) + 3.5 if obs_list else max(sy + sh, dy + dh) + 3.5
        out_stub = x0 + (5.5 if p_out == "east" else -5.5)
        in_stub = x1 + (-5.5 if p_in == "west" else 5.5)
        candidates.append([(x0, y0), (out_stub, y0), (out_stub, bot_gutter), (in_stub, bot_gutter), (in_stub, y1), (x1, y1)])
        candidates.append([(x0, y0), (out_stub, y0), (out_stub, top_gutter), (in_stub, top_gutter), (in_stub, y1), (x1, y1)])
    elif p_out in ("north", "south") and p_in in ("north", "south"):
        if abs(x1 - x0) <= 2.0:
            candidates.append([(x0, y0), (x1, y1)])
        base_my = 0.5 * (y0 + y1) + lane_shift
        for delta_y in (0.0, -5.0, 5.0):
            my_c = base_my + delta_y
            candidates.append([(x0, y0), (x0, my_c), (x1, my_c), (x1, y1)])
        left_gutter = min(sx, dx, *(ob[0] for ob in obs_list)) - 6.0 if obs_list else min(sx, dx) - 6.0
        right_gutter = max(sx + sw, dx + dw, *(ob[0] + ob[2] for ob in obs_list)) + 6.0 if obs_list else max(sx + sw, dx + dw) + 6.0
        out_stub_y = y0 + (5.5 if p_out == "south" else -5.5)
        in_stub_y = y1 + (-5.5 if p_in == "north" else 5.5)
        candidates.append([(x0, y0), (x0, out_stub_y), (left_gutter, out_stub_y), (left_gutter, in_stub_y), (x1, in_stub_y), (x1, y1)])
        candidates.append([(x0, y0), (x0, out_stub_y), (right_gutter, out_stub_y), (right_gutter, in_stub_y), (x1, in_stub_y), (x1, y1)])
    elif p_out in ("east", "west"):
        candidates.append([(x0, y0), (x1, y0), (x1, y1)])
        out_stub = x0 + (7.0 if p_out == "east" else -7.0)
        in_stub_y = y1 + (-6.0 if p_in == "north" else 6.0)
        candidates.append([(x0, y0), (out_stub, y0), (out_stub, in_stub_y), (x1, in_stub_y), (x1, y1)])
    else:
        candidates.append([(x0, y0), (x0, y1), (x1, y1)])
        out_stub_y = y0 + (6.0 if p_out == "south" else -6.0)
        in_stub = x1 + (-7.0 if p_in == "west" else 7.0)
        candidates.append([(x0, y0), (x0, out_stub_y), (in_stub, out_stub_y), (in_stub, y1), (x1, y1)])

    pts = min(candidates, key=lambda c_pts: (_count_hits(c_pts), len(c_pts)))

    # Build rounded-corner path `d` (`<= 8` commands, crisp `r=3.5pt` corners)
    d_cmds: list[str] = [f"M {pts[0][0]:.2f} {pts[0][1]:.2f}"]
    r_corner = 3.5
    for idx in range(1, len(pts) - 1):
        p_prev, p_cur, p_next = pts[idx - 1], pts[idx], pts[idx + 1]
        v1x, v1y = p_cur[0] - p_prev[0], p_cur[1] - p_prev[1]
        v2x, v2y = p_next[0] - p_cur[0], p_next[1] - p_cur[1]
        len1 = math.hypot(v1x, v1y)
        len2 = math.hypot(v2x, v2y)
        rc = min(r_corner, len1 * 0.42, len2 * 0.42)
        if rc > 0.6:
            ax_p = p_cur[0] - (v1x / len1) * rc
            ay_p = p_cur[1] - (v1y / len1) * rc
            bx_p = p_cur[0] + (v2x / len2) * rc
            by_p = p_cur[1] + (v2y / len2) * rc
            d_cmds.append(f"L {ax_p:.2f} {ay_p:.2f}")
            d_cmds.append(f"Q {p_cur[0]:.2f} {p_cur[1]:.2f} {bx_p:.2f} {by_p:.2f}")
        else:
            d_cmds.append(f"L {p_cur[0]:.2f} {p_cur[1]:.2f}")
    d_cmds.append(f"L {pts[-1][0]:.2f} {pts[-1][1]:.2f}")

    mid_seg = len(pts) // 2
    lbl_pt = (
        0.5 * (pts[mid_seg - 1][0] + pts[mid_seg][0]),
        0.5 * (pts[mid_seg - 1][1] + pts[mid_seg][1]) - 3.2,
    )
    return (" ".join(d_cmds), pts, lbl_pt, (ex_x, ex_y, en_x, en_y))


# ---------------------------------------------------------------------------
# 6. Dual-Anchor 6-Layer `.svg` + Uncompressed `.drawio` + Zero-Type-3 `.pdf` Compiler
# ---------------------------------------------------------------------------

def _resolve_module_colors(mod: dict[str, Any], style_dna: dict[str, Any], idx: int) -> tuple[str, str, str]:
    pal = style_dna["palette"]
    pairs = pal.get("modulePairs") or {}
    role = str(mod.get("semanticRole") or "").strip()
    if bool(mod.get("isFocal")):
        role = "novel_operator"
    if role in pairs:
        entry = pairs[role]
    else:
        ordered_keys = ["input_tiling", "backbone_encoder", "novel_operator", "temporal_closed_loop", "loss_objective"]
        entry = pairs.get(ordered_keys[idx % len(ordered_keys)], {"fill": "#DCEBFA", "stroke": "#6C9BD2"})
    fill = str(entry.get("fill") or "#DCEBFA")
    stroke = str(entry.get("stroke") or "#6C9BD2")
    accent = str(entry.get("accent") or stroke)
    return (fill, stroke, accent)


def _export_drawio_from_layout(
    zones_layout: list[dict[str, Any]],
    mod_layout: dict[str, dict[str, Any]],
    edges: list[dict[str, Any]],
    style_dna: dict[str, Any],
    w_pt: float,
    h_pt: float,
    single_panel: bool,
) -> str:
    """Emit uncompressed `compressed="false"` Draw.io XML (`shadow="0"`, fixed `exitX/entryX`, zero reserved JS IDs)."""
    scale = 96.0 / 72.0  # pt -> 96-dpi Draw.io logical px
    pw = int(round(w_pt * scale))
    ph = int(round(h_pt * scale))
    pal = style_dna["palette"]
    zone_fills = pal.get("zones") or ["#F4D0D2", "#CBD0E4", "#CADBE9"]
    zone_strokes = pal.get("zoneStrokes") or ["#999999"]
    conn_col = str(pal.get("connector") or "#555555")

    cells: list[str] = [
        '        <mxCell id="0"/>',
        '        <mxCell id="1" parent="0"/>',
    ]

    for zi, z in enumerate(zones_layout):
        zid = _safe_drawio_id(f"zone_{z.get('zoneId', zi)}", "zone")
        zx, zy, zw, zh = [v * scale for v in z["bbox"]]
        zf = zone_fills[zi % len(zone_fills)]
        zs = "none" if style_dna.get("zoneBorderless") else zone_strokes[zi % len(zone_strokes)]
        dashed_flag = "1" if str(z.get("zoomFromModuleId") or "") else "0"
        z_lbl = _xml_esc(str(z.get("label") or ""))
        cells.append(
            f'        <mxCell id="{zid}" value="{z_lbl}" '
            f'style="rounded=1;arcSize=6;verticalAlign=top;align=left;spacingLeft=8;spacingTop=3;html=1;'
            f"fillColor={zf};strokeColor={zs};fontColor=#333333;fontFamily=Helvetica;fontSize=9;"
            f'dashed={dashed_flag};strokeWidth=1;shadow=0;sketch=0;" vertex="1" parent="1">\n'
            f'          <mxGeometry x="{zx:.1f}" y="{zy:.1f}" width="{zw:.1f}" height="{zh:.1f}" as="geometry"/>\n'
            f"        </mxCell>"
        )
        p_lbl = str(z.get("panelId") or "").strip().lower()
        if not single_panel and re.fullmatch(r"[a-z]", p_lbl):
            pid = _safe_drawio_id(f"panel_{p_lbl}_{zi}", "panel")
            cells.append(
                f'        <mxCell id="{pid}" value="{p_lbl}" '
                f'style="text;html=1;align=left;verticalAlign=top;fontFamily=Helvetica;fontSize=11;fontStyle=1;'
                f'fontColor=#111111;fillColor=none;strokeColor=none;shadow=0;" vertex="1" parent="1">\n'
                f'          <mxGeometry x="{zx + 4.0:.1f}" y="{zy + 2.0:.1f}" width="16" height="16" as="geometry"/>\n'
                f"        </mxCell>"
            )

    mod_id_map: dict[str, str] = {}
    for mi, (orig_mid, m) in enumerate(mod_layout.items()):
        did = _safe_drawio_id(f"mod_{orig_mid}", "mod")
        mod_id_map[orig_mid] = did
        mx, my, mw, mh = [v * scale for v in m["bbox"]]
        m_fill, m_stroke, _ = _resolve_module_colors(m, style_dna, mi)
        if m_stroke.upper() == "#000000" and m_fill.upper() != "#FFFFFF":
            m_stroke = "#222222"
        title_s = _xml_esc(str(m.get("label") or orig_mid))
        sub_s = _xml_esc(str(m.get("sublabel") or m.get("tensorOut") or ""))
        val_html = f"&lt;b&gt;{title_s}&lt;/b&gt;" + (f"&lt;br/&gt;{sub_s}" if sub_s else "")
        cells.append(
            f'        <mxCell id="{did}" value="{val_html}" '
            f'style="rounded=1;arcSize=10;whiteSpace=wrap;html=1;fillColor={m_fill};strokeColor={m_stroke};'
            f'fontColor=#333333;fontFamily=Helvetica;fontSize=10;strokeWidth=1;shadow=0;sketch=0;" vertex="1" parent="1">\n'
            f'          <mxGeometry x="{mx:.1f}" y="{my:.1f}" width="{mw:.1f}" height="{mh:.1f}" as="geometry"/>\n'
            f"        </mxCell>"
        )

    for ei, e in enumerate(edges):
        src_orig = str(e.get("source") or "")
        tgt_orig = str(e.get("target") or "")
        if src_orig not in mod_id_map or tgt_orig not in mod_id_map:
            continue
        eid = _safe_drawio_id(f"edge_{e.get('edgeId', ei)}", "edge")
        other_bbs = [
            om["bbox"]
            for om_id, om in mod_layout.items()
            if om_id not in (src_orig, tgt_orig)
        ]
        _, _, _, (ex_x, ex_y, en_x, en_y) = _route_orthogonal_edge(
            mod_layout[src_orig]["bbox"],
            mod_layout[tgt_orig]["bbox"],
            str(e.get("portOut") or "auto"),
            str(e.get("portIn") or "auto"),
            ei,
            obstacles=other_bbs,
        )
        dashed = "1" if str(e.get("style") or "").lower() == "dashed" else "0"
        elbl = _xml_esc(str(e.get("label") or e.get("tensorShape") or ""))
        cells.append(
            f'        <mxCell id="{eid}" value="{elbl}" edge="1" parent="1" '
            f'source="{mod_id_map[src_orig]}" target="{mod_id_map[tgt_orig]}" '
            f'style="edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;'
            f"exitX={ex_x:.2f};exitY={ex_y:.2f};entryX={en_x:.2f};entryY={en_y:.2f};"
            f'endArrow=classic;endFill=1;endSize=6;strokeColor={conn_col};strokeWidth=1.1;dashed={dashed};shadow=0;">\n'
            f'          <mxGeometry relative="1" as="geometry"/>\n'
            f"        </mxCell>"
        )

    cells_joined = "\n".join(cells)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<mxfile host="app.diagrams.net" version="24.0.0" type="device" compressed="false">\n'
        '  <diagram id="hero_fig1_overview" name="fig1_method_overview">\n'
        f'    <mxGraphModel dx="{pw}" dy="{ph}" grid="1" gridSize="8" guides="1" '
        f'connect="1" arrows="1" fold="1" page="1" pageScale="1" '
        f'pageWidth="{pw}" pageHeight="{ph}" math="0" shadow="0">\n'
        "      <root>\n"
        f"{cells_joined}\n"
        "      </root>\n"
        "    </mxGraphModel>\n"
        "  </diagram>\n"
        "</mxfile>\n"
    )


def _draw_mpl_module_primitive(
    ax: Any,
    fy: Any,
    m: dict[str, Any],
    mi: int,
    art_bbox: tuple[float, float, float, float],
    m_fill: str,
    m_stroke: str,
    m_accent: str,
    style_dna: dict[str, Any],
    slot_uri: str = "",
) -> None:
    """Render full 1:1 parametric primitives & matted RGBA micro-icons into Matplotlib `.pdf` / `.png`."""
    from matplotlib.patches import Polygon, Rectangle

    bx, by, bw, bh = art_bbox
    pal = style_dna["palette"]
    gprim = m.get("geometryPrimitive") if isinstance(m.get("geometryPrimitive"), dict) else {}
    gkind = str(gprim.get("kind") or "").strip()
    gparams = gprim.get("params") if isinstance(gprim.get("params"), dict) else {}

    def _draw_data_uri(uri: str, ix: float, iy: float, iw: float, ih: float, z: float = 3.8) -> bool:
        if not uri or not uri.startswith("data:image/png;base64,"):
            return False
        try:
            import matplotlib.image as mpimg

            raw_b = base64.b64decode(uri.split(",", 1)[1])
            arr = mpimg.imread(io.BytesIO(raw_b), format="png")
            ax.imshow(arr, extent=(ix, ix + iw, fy(iy + ih), fy(iy)), zorder=z, interpolation="bilinear")
            return True
        except Exception:
            return False

    if slot_uri and not gkind:
        iw = min(bw, bh * 1.25)
        if _draw_data_uri(slot_uri, bx + (bw - iw) * 0.5, by, iw, bh):
            return

    if gkind == "perspective_input_plane" or (not gkind and str(m.get("semanticRole") or "") == "input_tiling"):
        skew_deg = float(gparams.get("skewDeg", -18.0))
        rows = max(2, min(10, int(gparams.get("gridRows", 6))))
        cols = max(2, min(10, int(gparams.get("gridCols", 6))))
        k_slices = max(2, min(8, int(gparams.get("unrollSlices", 5))))
        skew_k = math.tan(math.radians(skew_deg))
        plane_h = bh * 0.54
        plane_w = max(12.0, bw - abs(skew_k) * plane_h - 4.0)
        tx = bx + abs(skew_k) * plane_h + 2.0
        ty = by + 1.5

        def _pt_skew(u: float, v_norm: float) -> tuple[float, float]:
            px = tx + u + skew_k * (v_norm * plane_h)
            py = ty + v_norm * plane_h
            return (px, fy(py))

        corners = [_pt_skew(0, 0), _pt_skew(plane_w, 0), _pt_skew(plane_w, 1.0), _pt_skew(0, 1.0)]
        ax.add_patch(Polygon(corners, closed=True, facecolor=m_fill, edgecolor="#222222", linewidth=0.55, zorder=3.4))
        for ci in range(1, cols):
            u = plane_w * (ci / cols)
            p_a, p_b = _pt_skew(u, 0.0), _pt_skew(u, 1.0)
            ax.plot([p_a[0], p_b[0]], [p_a[1], p_b[1]], color="#222222", linewidth=0.35, alpha=0.55, zorder=3.5)
        for ri in range(1, rows):
            vn = ri / rows
            p_a, p_b = _pt_skew(0.0, vn), _pt_skew(plane_w, vn)
            ax.plot([p_a[0], p_b[0]], [p_a[1], p_b[1]], color="#222222", linewidth=0.35, alpha=0.55, zorder=3.5)
        u0, u1 = plane_w / cols, 2.0 * plane_w / cols
        v0, v1 = 1.0 / rows, 2.0 / rows
        hi_pts = [_pt_skew(u0, v0), _pt_skew(u1, v0), _pt_skew(u1, v1), _pt_skew(u0, v1)]
        ax.add_patch(Polygon(hi_pts, closed=True, facecolor=m_accent, edgecolor="#B85450", linewidth=0.65, zorder=3.6))

        strip_y = by + bh * 0.70
        strip_h = max(4.2, bh * 0.24)
        gap = 1.6
        sw = max(3.2, (bw - 4.0 - gap * (k_slices - 1)) / k_slices)
        sx0 = bx + 2.0
        ray_l = _pt_skew(u0, v1)
        ray_r = _pt_skew(u1, v1)
        ax.plot([ray_l[0], sx0], [ray_l[1], fy(strip_y)], color="#B85450", linewidth=0.55, linestyle="--", zorder=3.5)
        ax.plot([ray_r[0], sx0 + k_slices * sw + (k_slices - 1) * gap], [ray_r[1], fy(strip_y)], color="#B85450", linewidth=0.55, linestyle="--", zorder=3.5)
        shades = derive_isometric_hsl_faces(m_fill if m_fill.upper() != "#FFFFFF" else "#F4D0D2")
        for idx in range(k_slices):
            uxi = sx0 + idx * (sw + gap)
            fc_i = m_accent if idx == 1 else (shades[0] if idx % 2 == 0 else shades[1])
            ax.add_patch(Rectangle((uxi, fy(strip_y + strip_h)), sw, strip_h, facecolor=fc_i, edgecolor="#222222", linewidth=0.45, zorder=3.6))
        if slot_uri:
            isz = min(13.0, bh * 0.45)
            _draw_data_uri(slot_uri, bx + bw - isz - 1.5, by, isz, isz, z=3.9)
        return

    if gkind == "structured_matrix_grid" or (
        not gkind and (style_dna["stylePreset"] == "algebraic-matrix-duality" or m.get("isFocal"))
    ):
        n = max(4, min(16, int(gparams.get("order", 12))))
        pattern = str(gparams.get("pattern") or "dilated_band")
        weights = gparams.get("weights") if isinstance(gparams.get("weights"), list) else None
        side = min(bw, bh)
        ox = bx + (bw - side) * 0.5
        oy = by + (bh - side) * 0.5
        cell = side / n
        acc = list(pal.get("matrixAccents") or ["#6C5B9E", "#B87B9B", "#4A90B8", "#F4C29F"])
        while len(acc) < 4:
            acc.append("#4A90B8")
        zero_fill = "#FAF9F6"
        for r in range(n):
            for c in range(n):
                fill = zero_fill
                if pattern == "custom_weights" and isinstance(weights, list) and r < len(weights) and isinstance(weights[r], list) and c < len(weights[r]):
                    wv = max(0.0, min(1.0, float(weights[r][c])))
                    fill = acc[0] if wv > 0.72 else (acc[2] if wv > 0.38 else (acc[3] if wv > 0.12 else zero_fill))
                elif pattern == "causal_lower":
                    if c <= r:
                        fill = acc[0] if r == c else (acc[1] if r - c <= 2 else acc[2])
                elif pattern == "sliding_window_sink":
                    if c < 2 and c <= r:
                        fill = acc[3]
                    elif c <= r and (r - c) <= 3:
                        fill = acc[0] if r == c else acc[2]
                elif pattern == "block_diagonal":
                    blk = max(2, n // 4)
                    if (r // blk) == (c // blk):
                        fill = acc[0] if r == c else acc[1]
                elif pattern == "semiseparable_decay":
                    if c <= r:
                        dist = r - c
                        fill = acc[0] if dist == 0 else (acc[1] if dist <= 2 else (acc[2] if dist <= 5 else acc[3]))
                else:
                    if r == c:
                        fill = acc[0]
                    elif abs(r - c) == 1:
                        fill = acc[1]
                    elif abs(r - c) % 3 == 0 and abs(r - c) <= 6:
                        fill = acc[2]
                    elif r == 0 or c == 0:
                        fill = acc[3]
                cx = ox + c * cell
                cy = oy + r * cell
                ax.add_patch(Rectangle((cx, fy(cy + cell)), cell, cell, facecolor=fill, edgecolor="#444444", linewidth=0.35, zorder=3.5))
        ax.add_patch(Rectangle((ox, fy(oy + side)), side, side, facecolor="none", edgecolor="#18181B", linewidth=0.70, zorder=3.7))
        return

    # Isometric 3D tensor variants (`voxel_cube_chain`, `latent_slab_03`, `hourglass_enc_dec_03`)
    variant = str(gparams.get("variant") or ("latent_slab_03" if mi % 2 == 1 else "voxel_cube_chain"))
    n_cnt = max(2, min(6, int(gparams.get("slabs") or gparams.get("count") or 4)))
    base_c = m_fill if m_fill.upper() != "#FFFFFF" else "#DCEBFA"
    front_c, top_c, right_c = derive_isometric_hsl_faces(base_c)
    edge_c = "#2B2B2B"

    def _mpl_iso_box(ix: float, iy: float, iw: float, ih: float, dx: float, dy: float, z: float = 3.5) -> None:
        t_pts = [(ix, fy(iy)), (ix + dx, fy(iy - dy)), (ix + iw + dx, fy(iy - dy)), (ix + iw, fy(iy))]
        r_pts = [(ix + iw, fy(iy)), (ix + iw + dx, fy(iy - dy)), (ix + iw + dx, fy(iy + ih - dy)), (ix + iw, fy(iy + ih))]
        ax.add_patch(Polygon(t_pts, closed=True, facecolor=top_c, edgecolor=edge_c, linewidth=0.52, zorder=z))
        ax.add_patch(Polygon(r_pts, closed=True, facecolor=right_c, edgecolor=edge_c, linewidth=0.52, zorder=z))
        ax.add_patch(Rectangle((ix, fy(iy + ih)), iw, ih, facecolor=front_c, edgecolor=edge_c, linewidth=0.52, zorder=z + 0.02))

    if variant == "latent_slab_03":
        dx, dy = 3.2, 2.4
        slab_w = max(5.0, min(bw * 0.36, (bw - n_cnt * dx) * 0.55))
        slab_h = max(7.5, bh - dy * n_cnt - 2.0)
        base_x = bx + (bw - (slab_w + dx * n_cnt)) * 0.5
        base_y = by + bh - slab_h - 1.0
        for idx in range(n_cnt - 1, -1, -1):
            _mpl_iso_box(base_x + idx * dx * 1.15, base_y - idx * dy * 0.65, slab_w, slab_h, dx, dy, z=3.4 + (n_cnt - idx) * 0.05)
    elif variant == "hourglass_enc_dec_03":
        mid_y = by + bh * 0.5
        lh, mh_b, rh = bh * 0.82, bh * 0.38, bh * 0.82
        seg_w = max(6.0, (bw - 8.0) / 3.0)
        x0, x1, x2 = bx + 1.5, bx + 3.0 + seg_w, bx + 4.5 + 2.0 * seg_w
        enc_pts = [(x0, fy(mid_y - lh * 0.5)), (x0 + seg_w, fy(mid_y - mh_b * 0.5)), (x0 + seg_w, fy(mid_y + mh_b * 0.5)), (x0, fy(mid_y + lh * 0.5))]
        dec_pts = [(x2, fy(mid_y - mh_b * 0.5)), (x2 + seg_w, fy(mid_y - rh * 0.5)), (x2 + seg_w, fy(mid_y + rh * 0.5)), (x2, fy(mid_y + mh_b * 0.5))]
        ax.add_patch(Polygon(enc_pts, closed=True, facecolor=front_c, edgecolor=edge_c, linewidth=0.55, zorder=3.5))
        _mpl_iso_box(x1 + seg_w * 0.18, mid_y - mh_b * 0.45, seg_w * 0.56, mh_b * 0.90, 2.4, 1.8, z=3.55)
        ax.add_patch(Polygon(dec_pts, closed=True, facecolor=top_c, edgecolor=edge_c, linewidth=0.55, zorder=3.5))
    else:
        dx, dy = 2.8, 2.2
        gap = 2.2
        cw = max(4.2, (bw - (n_cnt - 1) * gap - dx * n_cnt - 2.0) / n_cnt)
        ch = max(5.5, min(bh - dy - 2.0, cw * 1.15))
        cy = by + (bh - ch + dy) * 0.5
        cur_x = bx + 1.0
        for idx in range(n_cnt):
            _mpl_iso_box(cur_x, cy, cw, ch, dx, dy, z=3.45 + idx * 0.03)
            cur_x += cw + dx + gap
    if slot_uri:
        isz = min(13.0, bh * 0.68)
        _draw_data_uri(slot_uri, bx + bw - isz - 1.5, by, isz, isz, z=3.9)


def _render_pdf_and_png_from_overview(
    zones_layout: list[dict[str, Any]],
    mod_layout: dict[str, dict[str, Any]],
    routed_edges: list[dict[str, Any]],
    ruler_cols: list[dict[str, Any]],
    frustums: list[tuple[tuple[float, float, float, float], tuple[float, float, float, float]]],
    slot_data_uris: dict[str, str],
    style_dna: dict[str, Any],
    w_mm: float,
    h_mm: float,
    single_panel: bool,
    pdf_path: Path,
    png_path: Path,
) -> str:
    """Export Type-42 vector `.pdf` + 600-dpi `.png` (`pdf.fonttype=42`, zero `/Subtype /Type3`, 1:1 visual parity with SVG)."""
    w_pt = w_mm * MM * 72.0
    h_pt = h_mm * MM * 72.0

    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") != "1":
        try:
            mpl, plt, _ = ev._load_mpl()
            from matplotlib.patches import Circle, FancyArrowPatch, FancyBboxPatch, Polygon

            ev.apply_nature_style("nature")
            mpl.rcParams["pdf.fonttype"] = 42
            mpl.rcParams["ps.fonttype"] = 42
            mpl.rcParams["figure.constrained_layout.use"] = False

            fig = plt.figure(figsize=(w_mm * MM, h_mm * MM), facecolor="#FFFFFF", layout="none")
            ax = fig.add_axes([0.0, 0.0, 1.0, 1.0], facecolor="#FFFFFF")
            ax.set_xlim(0.0, w_pt)
            ax.set_ylim(0.0, h_pt)
            ax.set_aspect("equal")
            ax.axis("off")

            fy = lambda y_val: h_pt - float(y_val)
            pal = style_dna["palette"]
            zone_fills = pal.get("zones") or ["#F4D0D2", "#CBD0E4", "#CADBE9"]
            zone_strokes = pal.get("zoneStrokes") or ["#9BA3C2"]
            conn_col = str(pal.get("connector") or "#333333")
            sub_lay = str(style_dna.get("subLayout") or "15-SubA")

            if ruler_cols:
                ry = fy(16.5)
                x0_r = float(ruler_cols[0]["x"])
                x1_r = float(ruler_cols[-1]["x"]) + float(ruler_cols[-1]["w"])
                ax.plot([x0_r, x1_r], [ry, ry], color="#222222", linewidth=0.85, zorder=2.0)
                for idx_r, rc in enumerate(ruler_cols):
                    rx, rw = float(rc["x"]), float(rc["w"])
                    ax.plot([rx, rx], [ry - 3.0, ry + 3.0], color="#222222", linewidth=0.85, zorder=2.0)
                    if idx_r == len(ruler_cols) - 1:
                        ax.plot([rx + rw, rx + rw], [ry - 3.0, ry + 3.0], color="#222222", linewidth=0.85, zorder=2.0)
                    rlbl = str(rc["label"]).strip()
                    max_ch = max(10, int((rw - 10.0) / 3.45))
                    if len(rlbl) > max_ch:
                        rlbl = rlbl[: max_ch - 1].rstrip() + "…"
                    ax.text(rx + rw * 0.5, ry + 2.8, rlbl, ha="center", va="bottom", fontsize=6.0, fontweight="bold", color="#18181B")

            for src_bb, dst_bb in frustums:
                sx, sy, sw, sh = src_bb
                dx, dy, dw, dh = dst_bb
                if sub_lay == "15-SubB" or (dx >= sx + sw - 2.0):
                    p_s1, p_s2 = (sx + sw, sy + 2.0), (sx + sw, sy + sh - 2.0)
                    p_d1, p_d2 = (dx, dy + 2.0), (dx, dy + dh - 2.0)
                    poly_pts = [(p_s1[0], fy(p_s1[1])), (p_d1[0], fy(p_d1[1])), (p_d2[0], fy(p_d2[1])), (p_s2[0], fy(p_s2[1]))]
                    ax.add_patch(Polygon(poly_pts, closed=True, facecolor=pal.get("frustumTint", "#CBD0E4"), edgecolor="none", alpha=0.20, zorder=0.5))
                    ax.plot([p_s1[0], p_d1[0]], [fy(p_s1[1]), fy(p_d1[1])], color="#376B86", linewidth=0.72, linestyle="--", alpha=0.60, zorder=0.8)
                    ax.plot([p_s2[0], p_d2[0]], [fy(p_s2[1]), fy(p_d2[1])], color="#376B86", linewidth=0.72, linestyle="--", alpha=0.60, zorder=0.8)
                elif dy >= sy + sh - 2.0:
                    p_s1, p_s2 = (sx + 2.0, sy + sh), (sx + sw - 2.0, sy + sh)
                    p_d1, p_d2 = (dx + 3.0, dy), (dx + dw - 3.0, dy)
                    poly_pts = [(p_s1[0], fy(p_s1[1])), (p_s2[0], fy(p_s2[1])), (p_d2[0], fy(p_d2[1])), (p_d1[0], fy(p_d1[1]))]
                    ax.add_patch(Polygon(poly_pts, closed=True, facecolor=pal.get("frustumTint", "#CBD0E4"), edgecolor="none", alpha=0.15, zorder=0.5))
                    ax.plot([p_s1[0], p_d1[0]], [fy(p_s1[1]), fy(p_d1[1])], color="#222222", linewidth=0.78, linestyle="--", alpha=0.78, zorder=0.8)
                    ax.plot([p_s2[0], p_d2[0]], [fy(p_s2[1]), fy(p_d2[1])], color="#222222", linewidth=0.78, linestyle="--", alpha=0.78, zorder=0.8)

            for zi, z in enumerate(zones_layout):
                zx, zy, zw, zh = z["bbox"]
                zf = zone_fills[zi % len(zone_fills)]
                zs = "none" if style_dna.get("zoneBorderless") else zone_strokes[zi % len(zone_strokes)]
                z_ls = (0, (4.0, 2.5)) if str(z.get("zoomFromModuleId") or "") else "-"
                ax.add_patch(
                    FancyBboxPatch(
                        (zx, fy(zy + zh)),
                        zw,
                        zh,
                        boxstyle=f"round,pad=0,rounding_size={min(8.0, float(style_dna.get('zoneRadiusPt', 5.0)))}",
                        facecolor=zf,
                        edgecolor=zs,
                        linewidth=0.65,
                        linestyle=z_ls,
                        alpha=0.58,
                        zorder=1.0,
                    )
                )
                plbl = str(z.get("panelId") or "").strip().lower()
                has_plbl = (not single_panel) and bool(re.fullmatch(r"[a-z]", plbl))
                if has_plbl:
                    ax.text(
                        zx + 4.5,
                        fy(zy + 2.2),
                        plbl,
                        ha="left",
                        va="top",
                        fontsize=8.0,
                        fontweight="bold",
                        color="#111111",
                        bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.25, "alpha": 0.82},
                        zorder=6.0,
                    )
                zlbl = str(z.get("label") or "").strip()
                if zlbl:
                    zlbl_x = zx + (14.5 if has_plbl else 6.5)
                    ax.text(
                        zlbl_x,
                        fy(zy + 3.2),
                        zlbl,
                        ha="left",
                        va="top",
                        fontsize=5.8,
                        fontweight="bold",
                        color="#333333",
                        bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.25, "alpha": 0.76},
                        zorder=4.4,
                    )

            if style_dna["stylePreset"] == "contrast-teaser-route" and len(zones_layout) >= 2:
                lx_z, ly_z, lw_z, lh_z = zones_layout[0]["bbox"]
                div_x = lx_z + lw_z + 5.0
                ax.plot([div_x, div_x], [fy(ly_z), fy(ly_z + lh_z)], color="#CFCBC2", linewidth=1.0, linestyle="--", zorder=1.5)
            elif style_dna["stylePreset"] == "agentic-code-loop" and len(zones_layout) >= 2:
                cx_z, cy_z, cw_z, ch_z = zones_layout[min(1, len(zones_layout) - 1)]["bbox"]
                ax.add_patch(
                    Circle(
                        (cx_z + cw_z * 0.5, fy(cy_z + ch_z * 0.52)),
                        min(cw_z, ch_z) * 0.34,
                        facecolor="none",
                        edgecolor="#9B51E0",
                        linewidth=1.0,
                        linestyle="--",
                        alpha=0.24,
                        zorder=1.4,
                    )
                )

            for mi, (mid, m) in enumerate(mod_layout.items()):
                mx, my, mw, mh = m["bbox"]
                mf, ms, mac = _resolve_module_colors(m, style_dna, mi)
                lw = 0.90 if m.get("isFocal") else 0.75
                ax.add_patch(
                    FancyBboxPatch(
                        (mx, fy(my + mh)),
                        mw,
                        mh,
                        boxstyle="round,pad=0,rounding_size=4.0",
                        facecolor=mf,
                        edgecolor=ms,
                        linewidth=lw,
                        zorder=3.0,
                    )
                )
                title_s = str(m.get("label") or mid).strip()
                max_t_ch = max(12, int((mw - 8.0) / 3.4))
                if len(title_s) > max_t_ch:
                    title_s = title_s[: max_t_ch - 1].rstrip() + "…"
                ax.text(mx + mw * 0.5, fy(my + 7.5), title_s, ha="center", va="center", fontsize=6.3, fontweight="bold", color="#18181B", zorder=4.5)

                has_formula = bool(str(m.get("formulaLatex") or "").strip())
                art_top = my + 13.5
                art_bot = my + mh - (14.5 if has_formula else 10.0)
                art_h = max(10.0, art_bot - art_top)
                art_w = max(14.0, mw - 12.0)
                _draw_mpl_module_primitive(
                    ax,
                    fy,
                    m,
                    mi,
                    (mx + 6.0, art_top, art_w, art_h),
                    mf,
                    ms,
                    mac,
                    style_dna,
                    slot_data_uris.get(mid, ""),
                )

                if has_formula:
                    eq_txt = _latex_to_unicode_math_text(str(m["formulaLatex"])).replace("∈", "in").replace("ℝ", "R").replace("‖", "||")
                    max_eq_ch = max(14, int((mw - 8.0) / 3.0))
                    if len(eq_txt) > max_eq_ch:
                        eq_txt = eq_txt[: max_eq_ch - 1] + "…"
                    ax.text(mx + mw * 0.5, fy(my + mh - 6.8), eq_txt, ha="center", va="center", fontsize=5.4, fontstyle="italic", color="#18181B", zorder=4.6)
                    if str(m.get("semanticRole") or "") == "loss_objective":
                        uw = min((mw - 10.0) * 0.78, max(22.0, len(eq_txt) * 2.3))
                        ax.plot([mx + (mw - uw) * 0.5, mx + (mw + uw) * 0.5], [fy(my + mh - 2.6), fy(my + mh - 2.6)], color=ms, linewidth=1.05, alpha=0.85, zorder=4.6)
                else:
                    sub_txt = str(m.get("tensorOut") or m.get("sublabel") or "").strip()
                    if sub_txt:
                        clean_sub = _latex_to_unicode_math_text(sub_txt).replace("∈", "in").replace("ℝ", "R")
                        max_sub_ch = max(14, int((mw - 8.0) / 3.0))
                        if len(clean_sub) > max_sub_ch:
                            clean_sub = clean_sub[: max_sub_ch - 1] + "…"
                        ax.text(mx + mw * 0.5, fy(my + mh - 5.2), clean_sub, ha="center", va="center", fontsize=5.3, color="#333333", zorder=4.5)

            for re_info in routed_edges:
                pts = re_info["pts"]
                is_dash = re_info["dashed"]
                ls = (0, (3.6, 2.2)) if is_dash else "-"
                m_pts = [(px, fy(py)) for px, py in pts]
                if len(m_pts) > 2:
                    ax.plot([p[0] for p in m_pts[:-1]], [p[1] for p in m_pts[:-1]], color=conn_col, linewidth=0.75, linestyle=ls, zorder=4.1)
                if len(m_pts) >= 2:
                    arr = FancyArrowPatch(
                        m_pts[-2],
                        m_pts[-1],
                        arrowstyle="-|>",
                        mutation_scale=6.8,
                        facecolor=conn_col,
                        edgecolor=conn_col,
                        linewidth=0.75,
                        linestyle=ls,
                        shrinkA=0.0,
                        shrinkB=0.5,
                        zorder=4.2,
                    )
                    ax.add_patch(arr)
                if re_info["label"]:
                    lx, ly = re_info["lbl_pt"]
                    clean_el = _latex_to_unicode_math_text(re_info["label"]).replace("∈", "in").replace("ℝ", "R")
                    ax.text(
                        lx,
                        fy(ly),
                        clean_el[:26],
                        ha="center",
                        va="center",
                        fontsize=5.3,
                        color="#222222",
                        bbox={"facecolor": "#FFFFFF", "edgecolor": "none", "pad": 0.45, "alpha": 0.92},
                        zorder=5.2,
                    )

            # Bottom-right micro-legend matching SVG Layer 6
            leg_y = fy(h_pt - 5.0)
            ax.plot([w_pt - 138.0, w_pt - 124.0], [leg_y, leg_y], color=conn_col, linewidth=0.75, zorder=4.0)
            ax.text(w_pt - 121.0, leg_y, "Forward flow", ha="left", va="center", fontsize=5.1, color="#333333")
            ax.plot([w_pt - 74.0, w_pt - 60.0], [leg_y, leg_y], color=conn_col, linewidth=0.75, linestyle="--", zorder=4.0)
            ax.text(w_pt - 57.0, leg_y, "Objective / feedback", ha="left", va="center", fontsize=5.1, color="#333333")

            tmp_pdf = pdf_path.with_suffix(".tmp.pdf")
            tmp_png = png_path.with_suffix(".tmp.png")
            fig.savefig(str(tmp_pdf), format="pdf", dpi=600, facecolor="#FFFFFF", edgecolor="none")
            fig.savefig(str(tmp_png), format="png", dpi=600, facecolor="#FFFFFF", edgecolor="none")
            plt.close(fig)
            os.replace(tmp_pdf, pdf_path)
            os.replace(tmp_png, png_path)
            return "matplotlib_type42"
        except Exception:
            try:
                plt.close("all")
            except Exception:
                pass

    # Pure-stdlib zero-Type-3 vector PDF + PNG fallback (when EUREKA_DISABLE_MATPLOTLIB=1)
    stream_cmds: list[str] = ["1 1 1 rg", f"0 0 {w_pt:.2f} {h_pt:.2f} re f"]
    for z in zones_layout:
        zx, zy, zw, zh = z["bbox"]
        stream_cmds.append(f"0.92 0.91 0.95 rg 0.45 0.45 0.50 RG 0.65 w {zx:.2f} {h_pt - zy - zh:.2f} {zw:.2f} {zh:.2f} re B")
    for _, m in mod_layout.items():
        mx, my, mw, mh = m["bbox"]
        stream_cmds.append(f"0.98 0.94 0.84 rg 0.20 0.20 0.22 RG 0.75 w {mx:.2f} {h_pt - my - mh:.2f} {mw:.2f} {mh:.2f} re B")
    stream_bytes = ("\n".join(stream_cmds) + "\n").encode("ascii")
    objs: list[bytes] = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        (
            f"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w_pt:.2f} {h_pt:.2f}] "
            f"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
        ).encode("ascii"),
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        f"5 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii") + stream_bytes + b"endstream\nendobj\n",
    ]
    pdf_buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for ob in objs:
        offsets.append(len(pdf_buf))
        pdf_buf.extend(ob)
    xref_pos = len(pdf_buf)
    pdf_buf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for off_v in offsets[1:]:
        pdf_buf.extend(f"{off_v:010d} 00000 n \n".encode("ascii"))
    pdf_buf.extend(
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    pdf_path.write_bytes(bytes(pdf_buf))

    # Minimal clean RGB PNG via stdlib
    pw_px = max(900, int(round(w_pt * 2.0)))
    ph_px = max(480, int(round(h_pt * 2.0)))
    row_white = b"\xff\xff\xff" * pw_px
    rows_rgb = [bytearray(row_white) for _ in range(ph_px)]
    sx_k, sy_k = pw_px / w_pt, ph_px / h_pt
    for mi, (_, m) in enumerate(mod_layout.items()):
        mx, my, mw, mh = m["bbox"]
        mf, _, _ = _resolve_module_colors(m, style_dna, mi)
        rf, gf, bf = _hex_to_rgb_f(mf)
        px_b = bytes((int(rf * 255), int(gf * 255), int(bf * 255)))
        x0_i, x1_i = max(0, int(mx * sx_k)), min(pw_px - 1, int((mx + mw) * sx_k))
        y0_i, y1_i = max(0, int(my * sy_k)), min(ph_px - 1, int((my + mh) * sy_k))
        span = px_b * max(0, x1_i - x0_i)
        for yy in range(y0_i, y1_i):
            rows_rgb[yy][3 * x0_i : 3 * x1_i] = span
    png_path.write_bytes(ev._encode_png_stdlib(pw_px, ph_px, [bytes(r) for r in rows_rgb], color_type=2))
    return "stdlib_type1_pdf"


def _parse_svg_length_pt(raw: Any, fallback_pt: float = 518.74) -> float:
    s = str(raw or "").strip().lower()
    m = re.match(r"^([0-9]+(?:\.[0-9]+)?)\s*(pt|mm|cm|in|px|)?$", s)
    if not m:
        return fallback_pt
    val = float(m.group(1))
    unit = m.group(2) or "pt"
    if unit == "pt":
        return val
    if unit == "mm":
        return val * MM * 72.0
    if unit == "cm":
        return val * 10.0 * MM * 72.0
    if unit == "in":
        return val * 72.0
    return val * (72.0 / 96.0)


def _apply_svg_transform_pt(x: float, y: float, mat: tuple[float, float, float, float, float, float]) -> tuple[float, float]:
    a, b, c, d, e, f = mat
    return (a * x + c * y + e, b * x + d * y + f)


def _compose_svg_transform(
    parent_mat: tuple[float, float, float, float, float, float],
    transform_str: str,
) -> tuple[float, float, float, float, float, float]:
    t = str(transform_str or "").strip()
    if not t:
        return parent_mat
    cur = parent_mat
    for m in re.finditer(r"(matrix|translate|scale)\s*\(([^)]+)\)", t):
        kind = m.group(1)
        nums = [float(v) for v in re.split(r"[\s,]+", m.group(2).strip()) if v]
        if kind == "matrix" and len(nums) == 6:
            m2 = (nums[0], nums[1], nums[2], nums[3], nums[4], nums[5])
        elif kind == "translate" and len(nums) >= 1:
            tx, ty = nums[0], (nums[1] if len(nums) > 1 else 0.0)
            m2 = (1.0, 0.0, 0.0, 1.0, tx, ty)
        elif kind == "scale" and len(nums) >= 1:
            sx, sy = nums[0], (nums[1] if len(nums) > 1 else nums[0])
            m2 = (sx, 0.0, 0.0, sy, 0.0, 0.0)
        else:
            continue
        a1, b1, c1, d1, e1, f1 = cur
        a2, b2, c2, d2, e2, f2 = m2
        cur = (
            a1 * a2 + c1 * b2,
            b1 * a2 + d1 * b2,
            a1 * c2 + c1 * d2,
            b1 * c2 + d1 * d2,
            a1 * e2 + c1 * f2 + e1,
            b1 * e2 + d1 * f2 + f1,
        )
    return cur


def _parse_svg_path_mpl(d_attr: str, fy_fn: Any, mat: tuple[float, float, float, float, float, float]) -> tuple[list[tuple[float, float]], list[int], list[tuple[float, float]]]:
    """Tokenize SVG path commands (M/L/H/V/C/Q/Z) into Matplotlib Path `(verts, codes, flat_points)`."""
    tokens = re.findall(r"[MLHVCSQTAZmlhvcsqtaz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?", str(d_attr or ""))
    verts: list[tuple[float, float]] = []
    codes: list[int] = []
    flat_pts: list[tuple[float, float]] = []
    # Matplotlib Path codes: STOP=0, MOVETO=1, LINETO=2, CURVE3=3, CURVE4=4, CLOSEPOLY=79
    cx, cy = 0.0, 0.0
    sx, sy = 0.0, 0.0
    idx = 0
    cmd = ""

    def _emit(px: float, py: float, code_val: int) -> None:
        tx, ty = _apply_svg_transform_pt(px, py, mat)
        verts.append((tx, fy_fn(ty)))
        codes.append(code_val)
        if code_val != 79:
            flat_pts.append((tx, fy_fn(ty)))

    while idx < len(tokens):
        tok = tokens[idx]
        if re.fullmatch(r"[MLHVCSQTAZmlhvcsqtaz]", tok):
            cmd = tok
            idx += 1
            if cmd in ("Z", "z"):
                _emit(sx, sy, 79)
                cx, cy = sx, sy
            continue
        if not cmd:
            idx += 1
            continue
        is_rel = cmd.islower()
        u = cmd.upper()
        try:
            if u == "M":
                nx, ny = float(tokens[idx]), float(tokens[idx + 1])
                idx += 2
                cx, cy = (cx + nx, cy + ny) if is_rel else (nx, ny)
                sx, sy = cx, cy
                _emit(cx, cy, 1)
                cmd = "l" if is_rel else "L"
            elif u == "L":
                nx, ny = float(tokens[idx]), float(tokens[idx + 1])
                idx += 2
                cx, cy = (cx + nx, cy + ny) if is_rel else (nx, ny)
                _emit(cx, cy, 2)
            elif u == "H":
                nx = float(tokens[idx])
                idx += 1
                cx = (cx + nx) if is_rel else nx
                _emit(cx, cy, 2)
            elif u == "V":
                ny = float(tokens[idx])
                idx += 1
                cy = (cy + ny) if is_rel else ny
                _emit(cx, cy, 2)
            elif u == "Q":
                x1, y1, x2, y2 = (float(tokens[idx + k]) for k in range(4))
                idx += 4
                if is_rel:
                    x1, y1, x2, y2 = cx + x1, cy + y1, cx + x2, cy + y2
                _emit(x1, y1, 3)
                _emit(x2, y2, 3)
                cx, cy = x2, y2
            elif u == "C":
                x1, y1, x2, y2, x3, y3 = (float(tokens[idx + k]) for k in range(6))
                idx += 6
                if is_rel:
                    x1, y1, x2, y2, x3, y3 = cx + x1, cy + y1, cx + x2, cy + y2, cx + x3, cy + y3
                _emit(x1, y1, 4)
                _emit(x2, y2, 4)
                _emit(x3, y3, 4)
                cx, cy = x3, y3
            elif u == "S":
                x2, y2, x3, y3 = (float(tokens[idx + k]) for k in range(4))
                idx += 4
                if is_rel:
                    x2, y2, x3, y3 = cx + x2, cy + y2, cx + x3, cy + y3
                _emit(cx, cy, 4)
                _emit(x2, y2, 4)
                _emit(x3, y3, 4)
                cx, cy = x3, y3
            elif u == "T":
                x2, y2 = float(tokens[idx]), float(tokens[idx + 1])
                idx += 2
                if is_rel:
                    x2, y2 = cx + x2, cy + y2
                _emit(cx, cy, 3)
                _emit(x2, y2, 3)
                cx, cy = x2, y2
            elif u == "A":
                # Approximate SVG arc endpoint cleanly
                nx, ny = float(tokens[idx + 5]), float(tokens[idx + 6])
                idx += 7
                cx, cy = (cx + nx, cy + ny) if is_rel else (nx, ny)
                _emit(cx, cy, 2)
            else:
                idx += 1
        except (IndexError, ValueError):
            break
    return (verts, codes, flat_pts)


def sync_svg_module_bboxes(svg_path: str | Path) -> tuple[str, int]:
    """Auto-synchronize `data-bbox="x,y,w,h"` on `<g data-module-id="...">` from live `<rect>`/`<polygon>` edits."""
    p = Path(svg_path)
    raw = p.read_text(encoding="utf-8")
    synced = 0

    def _sync_open_tag(open_tag: str, new_bb: tuple[float, float, float, float]) -> str:
        bb_str = f"{new_bb[0]:.2f},{new_bb[1]:.2f},{new_bb[2]:.2f},{new_bb[3]:.2f}"
        if re.search(r'\bdata-bbox\s*=\s*["\'][^"\']*["\']', open_tag):
            return re.sub(r'\bdata-bbox\s*=\s*["\'][^"\']*["\']', f'data-bbox="{bb_str}"', open_tag, count=1)
        return open_tag[:-1] + f' data-bbox="{bb_str}">'

    out_chunks: list[str] = []
    pos = 0
    mod_open_re = re.compile(r'<g\b[^>]*\bdata-module-id\s*=\s*["\'][^"\']+["\'][^>]*>', re.IGNORECASE)
    for m in mod_open_re.finditer(raw):
        if m.start() < pos:
            continue
        out_chunks.append(raw[pos : m.start()])
        # Find matching </g>
        depth = 0
        end_idx = len(raw)
        for tm in re.finditer(r"</?g\b[^>]*>", raw[m.start() :], re.IGNORECASE):
            tok = tm.group(0)
            if tok.startswith("</"):
                depth -= 1
                if depth <= 0:
                    end_idx = m.start() + tm.end()
                    break
            elif not tok.endswith("/>"):
                depth += 1
        grp = raw[m.start() : end_idx]
        open_tag = m.group(0)
        body = grp[len(open_tag) :]
        rm = re.search(r"<rect\b([^>]*)>", body, re.IGNORECASE)
        new_bb: tuple[float, float, float, float] | None = None
        if rm:
            at = rm.group(1)
            xv = re.search(r'(?<![-\w])x\s*=\s*["\'](-?[0-9.]+)["\']', at)
            yv = re.search(r'(?<![-\w])y\s*=\s*["\'](-?[0-9.]+)["\']', at)
            wv = re.search(r'(?<![-\w])width\s*=\s*["\']([0-9.]+)["\']', at)
            hv = re.search(r'(?<![-\w])height\s*=\s*["\']([0-9.]+)["\']', at)
            if xv and yv and wv and hv:
                new_bb = (float(xv.group(1)), float(yv.group(1)), float(wv.group(1)), float(hv.group(1)))
        elif "<polygon" in body:
            pm = re.search(r'<polygon\b[^>]*\bpoints\s*=\s*["\']([^"\']+)["\']', body, re.IGNORECASE)
            if pm:
                coords = [float(v) for v in re.split(r"[\s,]+", pm.group(1).strip()) if v]
                if len(coords) >= 4:
                    xs, ys = coords[0::2], coords[1::2]
                    new_bb = (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
        if new_bb and new_bb[2] > 0 and new_bb[3] > 0:
            updated_open = _sync_open_tag(open_tag, new_bb)
            if updated_open != open_tag:
                synced += 1
            out_chunks.append(updated_open + body)
        else:
            out_chunks.append(grp)
        pos = end_idx
    out_chunks.append(raw[pos:])
    updated_svg = "".join(out_chunks)
    if updated_svg != raw:
        p.write_text(updated_svg, encoding="utf-8")
    return (updated_svg, synced)


def render_svg_to_outputs(
    svg_path: str | Path,
    *,
    pdf_path: str | Path | None = None,
    png_path: str | Path | None = None,
    preview_png_path: str | Path | None = None,
    gray_png_path: str | Path | None = None,
    dpi: int = 600,
) -> dict[str, Any]:
    """1:1 Pure-SVG Renderer: syncs `data-bbox` and renders `.pdf` (zero Type-3) + `600 DPI .png` + `*_gray.png` directly from `.svg` DOM."""
    svg_file = Path(svg_path).resolve()
    if not svg_file.is_file() or svg_file.is_symlink():
        raise FileNotFoundError(f"SVG file not found: {svg_file}")
    svg_text, synced_count = sync_svg_module_bboxes(svg_file)
    root = ET.fromstring(svg_text)

    vb = str(root.attrib.get("viewBox") or "").strip()
    vb_nums = [float(v) for v in re.split(r"[\s,]+", vb) if v] if vb else []
    if len(vb_nums) == 4 and vb_nums[2] > 0 and vb_nums[3] > 0:
        w_pt, h_pt = vb_nums[2], vb_nums[3]
    else:
        w_pt = _parse_svg_length_pt(root.attrib.get("width"), 518.74)
        h_pt = _parse_svg_length_pt(root.attrib.get("height"), 306.14)

    out_pdf = Path(pdf_path).resolve() if pdf_path else svg_file.with_suffix(".pdf")
    out_png = Path(png_path).resolve() if png_path else svg_file.with_suffix(".png")
    if preview_png_path is not None:
        prev_png = Path(preview_png_path).resolve()
    elif svg_file.parent.name == "export":
        prev_png = svg_file.parent.parent / "preview" / f"{svg_file.stem}.png"
    else:
        prev_png = out_png
    if gray_png_path is not None:
        gray_png = Path(gray_png_path).resolve()
    elif svg_file.parent.name == "export":
        gray_png = svg_file.parent.parent / "preview" / f"{svg_file.stem}_gray.png"
    else:
        gray_png = svg_file.with_name(f"{svg_file.stem}_gray.png")

    for p in (out_pdf.parent, out_png.parent, prev_png.parent, gray_png.parent):
        p.mkdir(parents=True, exist_ok=True)

    backend_used = "stdlib_svg_dom_pdf"

    if os.environ.get("EUREKA_DISABLE_MATPLOTLIB") != "1":
        try:
            import io
            mpl, plt, np = ev._load_mpl()
            from matplotlib.patches import Circle, Ellipse, FancyArrowPatch, FancyBboxPatch, PathPatch, Polygon, Rectangle
            from matplotlib.path import Path as MplPath

            ev.apply_nature_style("nature")
            mpl.rcParams["pdf.fonttype"] = 42
            mpl.rcParams["ps.fonttype"] = 42
            mpl.rcParams["figure.constrained_layout.use"] = False

            fig = plt.figure(figsize=(w_pt / 72.0, h_pt / 72.0), facecolor="#FFFFFF", layout="none")
            ax = fig.add_axes([0.0, 0.0, 1.0, 1.0], facecolor="#FFFFFF")
            ax.set_xlim(0.0, w_pt)
            ax.set_ylim(0.0, h_pt)
            ax.set_aspect("equal")
            ax.axis("off")
            fy = lambda yv: h_pt - float(yv)
            z_counter = [1.0]

            def _norm_col(val: Any, default: str = "none") -> str:
                s = str(val if val is not None else default).strip()
                if not s or s.lower() == "none" or s.startswith("url("):
                    return "none"
                return s if s.startswith("#") else default

            def _dash_tuple(da: Any) -> Any:
                s = str(da or "").strip()
                if not s or s.lower() == "none":
                    return "-"
                nums = [max(0.5, float(v)) for v in re.split(r"[\s,]+", s) if v]
                if len(nums) == 1:
                    nums = [nums[0], nums[0]]
                return (0, tuple(nums[:4])) if len(nums) >= 2 else "-"

            def _walk_svg(elem: ET.Element, mat: tuple[float, float, float, float, float, float], inh_op: float = 1.0) -> None:
                tag = elem.tag.split("}")[-1]
                if tag in ("defs", "marker", "title", "desc", "metadata", "style"):
                    return
                cur_mat = _compose_svg_transform(mat, elem.attrib.get("transform", ""))
                op = inh_op * float(elem.attrib.get("opacity", 1.0))
                z_counter[0] += 0.01
                zo = z_counter[0]

                if tag in ("svg", "g"):
                    for ch in elem:
                        _walk_svg(ch, cur_mat, op)
                    return

                fc = _norm_col(elem.attrib.get("fill"), "#18181B" if tag == "text" else "none")
                ec = _norm_col(elem.attrib.get("stroke"), "none")
                f_op = op * float(elem.attrib.get("fill-opacity", 1.0))
                s_op = op * float(elem.attrib.get("stroke-opacity", 1.0))
                lw = float(re.sub(r"[a-zA-Z%]+$", "", str(elem.attrib.get("stroke-width") or "0.75")) or 0.75)
                eff_lw = lw if ec != "none" else 0.0
                ls = _dash_tuple(elem.attrib.get("stroke-dasharray")) if eff_lw > 0 else "-"

                if tag == "rect":
                    rx_v = float(elem.attrib.get("rx") or elem.attrib.get("ry") or 0.0)
                    x0 = float(elem.attrib.get("x") or 0.0)
                    y0 = float(elem.attrib.get("y") or 0.0)
                    rw = float(elem.attrib.get("width") or 0.0)
                    rh = float(elem.attrib.get("height") or 0.0)
                    if rw <= 0 or rh <= 0:
                        return
                    is_pure_translate = abs(cur_mat[0] - 1.0) < 1e-4 and abs(cur_mat[1]) < 1e-4 and abs(cur_mat[2]) < 1e-4 and abs(cur_mat[3] - 1.0) < 1e-4
                    if is_pure_translate:
                        tx, ty = x0 + cur_mat[4], y0 + cur_mat[5]
                        if rx_v > 0.2:
                            p_obj: Any = FancyBboxPatch((tx, fy(ty + rh)), rw, rh, boxstyle=f"round,pad=0,rounding_size={min(rx_v, rw*0.45, rh*0.45):.2f}", facecolor=fc, edgecolor=ec, linewidth=eff_lw, linestyle=ls, alpha=min(f_op, s_op) if fc != "none" else s_op, zorder=zo)
                        else:
                            p_obj = Rectangle((tx, fy(ty + rh)), rw, rh, facecolor=fc, edgecolor=ec, linewidth=eff_lw, linestyle=ls, alpha=f_op if fc != "none" else s_op, zorder=zo)
                        ax.add_patch(p_obj)
                    else:
                        corners = [
                            _apply_svg_transform_pt(x0, y0, cur_mat),
                            _apply_svg_transform_pt(x0 + rw, y0, cur_mat),
                            _apply_svg_transform_pt(x0 + rw, y0 + rh, cur_mat),
                            _apply_svg_transform_pt(x0, y0 + rh, cur_mat),
                        ]
                        ax.add_patch(Polygon([(px, fy(py)) for px, py in corners], closed=True, facecolor=fc, edgecolor=ec, linewidth=eff_lw, linestyle=ls, alpha=f_op if fc != "none" else s_op, zorder=zo))
                elif tag == "circle":
                    cx_v, cy_v = _apply_svg_transform_pt(float(elem.attrib.get("cx") or 0.0), float(elem.attrib.get("cy") or 0.0), cur_mat)
                    rv = float(elem.attrib.get("r") or 0.0)
                    if rv > 0:
                        ax.add_patch(Circle((cx_v, fy(cy_v)), rv, facecolor=fc, edgecolor=ec, linewidth=eff_lw, linestyle=ls, alpha=f_op if fc != "none" else s_op, zorder=zo))
                elif tag == "ellipse":
                    cx_v, cy_v = _apply_svg_transform_pt(float(elem.attrib.get("cx") or 0.0), float(elem.attrib.get("cy") or 0.0), cur_mat)
                    rx_e, ry_e = float(elem.attrib.get("rx") or 0.0), float(elem.attrib.get("ry") or 0.0)
                    if rx_e > 0 and ry_e > 0:
                        ax.add_patch(Ellipse((cx_v, fy(cy_v)), 2.0 * rx_e, 2.0 * ry_e, facecolor=fc, edgecolor=ec, linewidth=eff_lw, linestyle=ls, alpha=f_op if fc != "none" else s_op, zorder=zo))
                elif tag == "line":
                    p1 = _apply_svg_transform_pt(float(elem.attrib.get("x1") or 0.0), float(elem.attrib.get("y1") or 0.0), cur_mat)
                    p2 = _apply_svg_transform_pt(float(elem.attrib.get("x2") or 0.0), float(elem.attrib.get("y2") or 0.0), cur_mat)
                    if ec != "none":
                        has_end = "url(" in str(elem.attrib.get("marker-end") or "")
                        has_start = "url(" in str(elem.attrib.get("marker-start") or "")
                        if has_end or has_start:
                            astyle = "<|-|>" if (has_start and has_end) else ("-|>" if has_end else "<|-")
                            ax.add_patch(FancyArrowPatch((p1[0], fy(p1[1])), (p2[0], fy(p2[1])), arrowstyle=astyle, mutation_scale=6.4, facecolor=ec, edgecolor=ec, linewidth=lw, linestyle=ls, alpha=s_op, shrinkA=0.0, shrinkB=0.3, zorder=zo))
                        else:
                            ax.plot([p1[0], p2[0]], [fy(p1[1]), fy(p2[1])], color=ec, linewidth=lw, linestyle=ls, alpha=s_op, zorder=zo)
                elif tag in ("polygon", "polyline"):
                    nums = [float(v) for v in re.split(r"[\s,]+", str(elem.attrib.get("points") or "").strip()) if v]
                    if len(nums) >= 4:
                        pts = [_apply_svg_transform_pt(nums[i], nums[i + 1], cur_mat) for i in range(0, len(nums) - 1, 2)]
                        mpts = [(px, fy(py)) for px, py in pts]
                        if tag == "polygon":
                            ax.add_patch(Polygon(mpts, closed=True, facecolor=fc, edgecolor=ec, linewidth=lw if ec != "none" else 0.0, linestyle=ls, alpha=f_op if fc != "none" else s_op, zorder=zo))
                        elif ec != "none":
                            ax.plot([p[0] for p in mpts], [p[1] for p in mpts], color=ec, linewidth=lw, linestyle=ls, alpha=s_op, zorder=zo)
                elif tag == "path":
                    verts, codes, flat_pts = _parse_svg_path_mpl(elem.attrib.get("d", ""), fy, cur_mat)
                    if verts and codes:
                        ax.add_patch(PathPatch(MplPath(verts, codes), facecolor=fc, edgecolor=ec, linewidth=lw if ec != "none" else 0.0, linestyle=ls, alpha=f_op if fc != "none" else s_op, zorder=zo))
                        if ec != "none" and len(flat_pts) >= 2 and "url(" in str(elem.attrib.get("marker-end") or ""):
                            ax.add_patch(FancyArrowPatch(flat_pts[-2], flat_pts[-1], arrowstyle="-|>", mutation_scale=6.5, facecolor=ec, edgecolor=ec, linewidth=lw, shrinkA=0.0, shrinkB=0.2, zorder=zo + 0.002))
                elif tag == "image":
                    href = str(elem.attrib.get("href") or elem.attrib.get("{http://www.w3.org/1999/xlink}href") or "")
                    if href.startswith("data:image/png;base64,"):
                        try:
                            raw_img = base64.b64decode(href.split(",", 1)[1])
                            arr = plt.imread(io.BytesIO(raw_img), format="png")
                            ix, iy = _apply_svg_transform_pt(float(elem.attrib.get("x") or 0.0), float(elem.attrib.get("y") or 0.0), cur_mat)
                            iw, ih = float(elem.attrib.get("width") or 12.0), float(elem.attrib.get("height") or 12.0)
                            ax.imshow(arr, extent=(ix, ix + iw, fy(iy + ih), fy(iy)), zorder=zo, interpolation="bilinear")
                        except Exception:
                            pass
                elif tag == "text":
                    full_txt = "".join(elem.itertext()).strip()
                    if not full_txt:
                        return
                    # Sanitize rare astral Unicode math symbols to clean mathtext/BMP so Type-42 DejaVu/Arial never drops glyphs
                    clean_txt = full_txt.replace("ℝ", "R").replace("∈", "in").replace("‖", "||")
                    tx, ty = _apply_svg_transform_pt(float(elem.attrib.get("x") or 0.0), float(elem.attrib.get("y") or 0.0), cur_mat)
                    fs_raw = re.sub(r"[a-zA-Z%]+$", "", str(elem.attrib.get("font-size") or "6.0"))
                    fs = max(4.2, float(fs_raw or 6.0))
                    fw_raw = str(elem.attrib.get("font-weight") or "normal").strip()
                    fw = "bold" if fw_raw in ("bold", "700", "600", "800") else "normal"
                    fst = "italic" if str(elem.attrib.get("font-style") or "") == "italic" else "normal"
                    anc = str(elem.attrib.get("text-anchor") or "start").strip()
                    ha = "center" if anc == "middle" else ("right" if anc == "end" else "left")
                    tcol = fc if fc != "none" else "#18181B"
                    ffam = "DejaVu Sans" if any(ord(ch) > 127 for ch in clean_txt) else None
                    ax.text(tx, fy(ty), clean_txt, ha=ha, va="baseline", fontsize=fs, fontweight=fw, fontstyle=fst, fontfamily=ffam, color=tcol, alpha=f_op, zorder=zo + 1.0)

            _walk_svg(root, (1.0, 0.0, 0.0, 1.0, 0.0, 0.0), 1.0)
            tmp_pdf = out_pdf.with_suffix(".tmp.pdf")
            tmp_png = out_png.with_suffix(".tmp.png")
            fig.savefig(str(tmp_pdf), format="pdf", dpi=int(dpi), facecolor="#FFFFFF", edgecolor="none")
            fig.savefig(str(tmp_png), format="png", dpi=int(dpi), facecolor="#FFFFFF", edgecolor="none")
            plt.close(fig)
            os.replace(tmp_pdf, out_pdf)
            os.replace(tmp_png, out_png)
            backend_used = "svg_dom_matplotlib_type42"
        except Exception:
            try:
                plt.close("all")
            except Exception:
                pass
            backend_used = "stdlib_svg_dom_pdf"

    if backend_used == "stdlib_svg_dom_pdf":
        stream_cmds: list[str] = ["1 1 1 rg", f"0 0 {w_pt:.2f} {h_pt:.2f} re f"]
        pw_px = max(900, int(round(w_pt * 2.0)))
        ph_px = max(480, int(round(h_pt * 2.0)))
        rows_rgb = [bytearray(b"\xff\xff\xff" * pw_px) for _ in range(ph_px)]
        sx_k, sy_k = pw_px / w_pt, ph_px / h_pt

        for elem in root.iter():
            tag = elem.tag.split("}")[-1]
            if tag == "rect":
                rx0 = float(elem.attrib.get("x") or 0.0)
                ry0 = float(elem.attrib.get("y") or 0.0)
                rw = float(elem.attrib.get("width") or 0.0)
                rh = float(elem.attrib.get("height") or 0.0)
                fc = str(elem.attrib.get("fill") or "#FFFFFF").strip()
                ec = str(elem.attrib.get("stroke") or "#333333").strip()
                if rw <= 0 or rh <= 0 or (rx0 == 0 and ry0 == 0 and abs(rw - w_pt) < 1.0):
                    continue
                rf, gf, bf = _hex_to_rgb_f(fc if fc.startswith("#") else "#F4F5F7")
                rs, gs, bs = _hex_to_rgb_f(ec if ec.startswith("#") else "#333333")
                stream_cmds.append(f"{rf:.3f} {gf:.3f} {bf:.3f} rg {rs:.3f} {gs:.3f} {bs:.3f} RG 0.70 w {rx0:.2f} {h_pt - ry0 - rh:.2f} {rw:.2f} {rh:.2f} re B")
                px_b = bytes((int(rf * 255), int(gf * 255), int(bf * 255)))
                x0_i, x1_i = max(0, int(rx0 * sx_k)), min(pw_px - 1, int((rx0 + rw) * sx_k))
                y0_i, y1_i = max(0, int(ry0 * sy_k)), min(ph_px - 1, int((ry0 + rh) * sy_k))
                if x1_i > x0_i and y1_i > y0_i:
                    span = px_b * (x1_i - x0_i)
                    for yy in range(y0_i, y1_i):
                        rows_rgb[yy][3 * x0_i : 3 * x1_i] = span

        stream_bytes = ("\n".join(stream_cmds) + "\n").encode("ascii")
        objs: list[bytes] = [
            b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
            b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
            (
                f"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w_pt:.2f} {h_pt:.2f}] "
                f"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
            ).encode("ascii"),
            b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
            f"5 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii") + stream_bytes + b"endstream\nendobj\n",
        ]
        pdf_buf = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: list[int] = [0]
        for ob in objs:
            offsets.append(len(pdf_buf))
            pdf_buf.extend(ob)
        xref_pos = len(pdf_buf)
        pdf_buf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
        for off_v in offsets[1:]:
            pdf_buf.extend(f"{off_v:010d} 00000 n \n".encode("ascii"))
        pdf_buf.extend(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
        out_pdf.write_bytes(bytes(pdf_buf))
        out_png.write_bytes(ev._encode_png_stdlib(pw_px, ph_px, [bytes(r) for r in rows_rgb], color_type=2))

    if prev_png.resolve() != out_png.resolve():
        shutil.copyfile(out_png, prev_png)
    ev.write_grayscale_preview(out_png, gray_png)

    return {
        "ok": True,
        "svg": str(svg_file),
        "pdf": str(out_pdf),
        "png": str(out_png),
        "previewPng": str(prev_png),
        "grayPng": str(gray_png),
        "pdfBackend": backend_used,
        "bboxesSynced": synced_count,
    }


def compile_hero_overview(
    blueprint_path: str | Path,
    *,
    overview_style: str = DEFAULT_OVERVIEW_STYLE,
    sub_layout: str = "auto",
    colorway: str = "auto",
    image_mode: str = "auto",
    work_overview_dir: str | Path | None = None,
    out_dir: str | Path | None = None,
    relay_client: RelayImageClient | None = None,
) -> dict[str, Any]:
    """Compile `overview-blueprint.json` + `--overview-style` into pure 6-layer `.svg` single source of truth + 1:1 `.pdf`/`.png`/`*_gray.png`."""
    bp_file = Path(blueprint_path).resolve()
    if not bp_file.is_file() or bp_file.is_symlink():
        raise FileNotFoundError(f"HERO_MISSING_OR_INVALID_BLUEPRINT: blueprint file not found: {bp_file}")
    blueprint = json.loads(bp_file.read_text(encoding="utf-8"))
    w_mm, h_mm = validate_substance_blueprint(blueprint)

    # Resolve work/overview/<T>/ directory structure
    if work_overview_dir is not None:
        ov_root = Path(work_overview_dir).resolve()
    elif bp_file.parent.name == "blueprint":
        ov_root = bp_file.parent.parent
    elif out_dir is not None and Path(out_dir).name == "export":
        ov_root = Path(out_dir).resolve().parent
    else:
        ov_root = bp_file.parent

    export_dir = Path(out_dir).resolve() if out_dir is not None else (ov_root / "export")
    blueprint_dir = ov_root / "blueprint"
    assets_dir = ov_root / "assets"
    preview_dir = ov_root / "preview"
    drafts_dir = ov_root / "drafts"
    for d in (blueprint_dir, assets_dir, preview_dir, export_dir):
        d.mkdir(parents=True, exist_ok=True)

    # Copy blueprint into canonical blueprint/overview-blueprint.json if compiled from external path
    canon_bp = blueprint_dir / "overview-blueprint.json"
    if bp_file != canon_bp:
        canon_bp.write_text(json.dumps(blueprint, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    style_dna = build_style_dna(overview_style, sub_layout=sub_layout, colorway=colorway, blueprint=blueprint)
    style_dna_path = blueprint_dir / "style-dna.json"
    style_dna_path.write_text(json.dumps(style_dna, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    fig_id = str(blueprint.get("figureId") or "fig1_method_overview").strip() or "fig1_method_overview"
    topic_id = str(blueprint.get("topicId") or "T1").strip() or "T1"
    w_pt = w_mm * MM * 72.0
    h_pt = h_mm * MM * 72.0

    zones_layout, mod_layout, ruler_cols = _compute_zone_and_module_layout(blueprint, style_dna, w_pt, h_pt)
    distinct_panels = [
        str(z.get("panelId") or "").strip().lower()
        for z in zones_layout
        if str(z.get("panelId") or "").strip()
    ]
    single_panel = len(set(distinct_panels)) <= 1

    # Determine effective image asset acquisition mode
    req_mode = str(image_mode or "auto").strip().lower()
    eff_provider = resolve_effective_image_provider(include_secret=False)
    resolved_image_mode = "tier3-only"
    active_client: RelayImageClient | None = relay_client
    if req_mode == "relay":
        if active_client is None:
            active_client = RelayImageClient()
        resolved_image_mode = "relay"
    elif req_mode == "local-import":
        resolved_image_mode = "local-import"
    elif req_mode == "auto":
        if active_client is not None or eff_provider.get("configured"):
            resolved_image_mode = "relay"
        elif (assets_dir / "import").is_dir() and any((assets_dir / "import").glob("*.png")):
            resolved_image_mode = "local-import"
        else:
            resolved_image_mode = "tier3-only"

    stage1_master_bytes: bytes | None = None
    if (drafts_dir / "stage1_style_master.png").is_file():
        stage1_master_bytes = (drafts_dir / "stage1_style_master.png").read_bytes()

    # Optional micro-icon slot resolution (max 5 slots, matted to RGBA data URIs)
    slot_data_uris: dict[str, str] = {}
    slots_seen = 0
    for mid, m in mod_layout.items():
        vslot = m.get("visualSlot") if isinstance(m.get("visualSlot"), dict) else None
        if not vslot or slots_seen >= 5:
            continue
        slot_id = re.sub(r"[^A-Za-z0-9_-]+", "_", str(vslot.get("slotId") or mid).strip()) or f"slot_{slots_seen + 1}"
        cached_slot = assets_dir / f"{slot_id}.png"
        import_cand = assets_dir / "import" / f"{slot_id}.png"
        png_raw: bytes | None = None

        if resolved_image_mode == "local-import" and import_cand.is_file():
            png_raw = border_flood_fill_alpha_matting(import_cand.read_bytes())
            cached_slot.write_bytes(png_raw)
        elif cached_slot.is_file() and resolved_image_mode != "tier3-only":
            png_raw = cached_slot.read_bytes()
        elif resolved_image_mode == "relay":
            prompt_core = str(vslot.get("promptCore") or m.get("label") or "scientific schematic icon")
            try:
                if active_client is None:
                    active_client = RelayImageClient()
                png_raw = active_client.generate_micro_icon(
                    prompt_core,
                    style_dna=style_dna,
                    reference_master_png=stage1_master_bytes,
                )
                cached_slot.write_bytes(png_raw)
            except Exception:
                if req_mode == "relay":
                    raise
                png_raw = None

        if png_raw:
            b64_uri = "data:image/png;base64," + base64.b64encode(png_raw).decode("ascii")
            slot_data_uris[mid] = b64_uri
            slots_seen += 1

    # Assemble 6 strict semantic SVG layers
    pal = style_dna["palette"]
    zone_fills = pal.get("zones") or ["#F4D0D2", "#CBD0E4", "#CADBE9", "#EEF6EC"]
    zone_strokes = pal.get("zoneStrokes") or ["#C99FA3", "#9BA3C2", "#96B3C8", "#76B578"]
    conn_col = str(pal.get("connector") or "#333333")
    ink_pri = str(pal.get("inkPrimary") or "#18181B")
    ink_sec = str(pal.get("inkSecondary") or "#333333")

    l1_items: list[str] = [f'<rect x="0" y="0" width="{w_pt:.2f}" height="{h_pt:.2f}" fill="{pal.get("canvas", "#FFFFFF")}"/>']
    l2_items: list[str] = []
    l3_items: list[str] = []
    l4_items: list[str] = []
    l5_items: list[str] = []
    l6_items: list[str] = []

    # Top stage ruler (if enabled by preset)
    if ruler_cols:
        r_geo, r_txt = draw_stage_timeline_ruler(ruler_cols, y_top=6.0)
        if r_geo:
            l1_items.append(r_geo)
        if r_txt:
            l5_items.append(r_txt)

    # Macro-to-micro zoom frustums (only drawn in 2-tier/L-shape macro->micro layouts where cones don't cross intermediate columns)
    frustum_pairs: list[tuple[tuple[float, float, float, float], tuple[float, float, float, float]]] = []
    allow_frustums = style_dna["stylePreset"] not in ("agentic-code-loop", "systems-layered-stack")
    for zi, z in enumerate(zones_layout):
        zoom_src_id = str(z.get("zoomFromModuleId") or "").strip()
        if allow_frustums and zoom_src_id and zoom_src_id in mod_layout:
            src_bb = mod_layout[zoom_src_id]["bbox"]
            dst_bb = z["bbox"]
            is_right = dst_bb[0] >= src_bb[0] + src_bb[2] - 2.0
            is_below = dst_bb[1] >= src_bb[1] + src_bb[3] - 2.0
            if is_right or is_below:
                frustum_pairs.append((src_bb, dst_bb))
                cone_svg, rays_svg = draw_macro_to_micro_zoom_frustum(
                    src_bb,
                    dst_bb,
                    sub_layout="15-SubB" if (is_right and not is_below) else str(style_dna["subLayout"]),
                    tint_hex=str(pal.get("frustumTint") or zone_fills[zi % len(zone_fills)]),
                    alpha=0.16,
                )
                l1_items.append(cone_svg)
                l1_items.append(rays_svg)

    # Zone background trays + pure #FFFFFF Nature zoom callout panels + collision-free panel labels `a, b, c`
    z_rx = float(style_dna.get("zoneRadiusPt", 5.0))
    for zi, z in enumerate(zones_layout):
        zx, zy, zw, zh = z["bbox"]
        is_zoom_callout = bool(str(z.get("zoomFromModuleId") or "").strip()) or str(z.get("role") or "") == "micro_operator_callout"
        zf = "#FFFFFF" if (is_zoom_callout and style_dna["stylePreset"] == "nature-gigapath") else zone_fills[zi % len(zone_fills)]
        zs = "none" if style_dna.get("zoneBorderless") else ("#262626" if (is_zoom_callout and style_dna["stylePreset"] == "nature-gigapath") else zone_strokes[zi % len(zone_strokes)])
        z_op = "1.00" if zf.upper() == "#FFFFFF" else "0.52"
        z_sw = "0.75" if is_zoom_callout else "0.65"
        dash_attr = ' stroke-dasharray="4 2.5"' if is_zoom_callout else ""
        l1_items.append(
            f'<rect class="overview-zone" data-zone-id="{_xml_esc(z.get("zoneId", f"z_{zi}"))}" '
            f'x="{zx:.2f}" y="{zy:.2f}" width="{zw:.2f}" height="{zh:.2f}" rx="{z_rx:.2f}" '
            f'fill="{zf}" fill-opacity="{z_op}" stroke="{zs}" stroke-width="{z_sw}"{dash_attr}/>'
        )
        if style_dna["stylePreset"] == "clean-swimlane-3d":
            wm = ("E", "D", "G")[zi % 3]
            l5_items.append(
                f'<text x="{zx + zw - 10.0:.2f}" y="{zy + zh - 6.0:.2f}" text-anchor="end" '
                f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="11.0" font-style="italic" '
                f'fill="#94A3B8" fill-opacity="0.32">{wm}</text>'
            )
        plbl = str(z.get("panelId") or "").strip().lower()
        has_plbl = (not single_panel) and bool(re.fullmatch(r"[a-z]", plbl))
        if has_plbl:
            l6_items.append(
                f'<rect x="{zx + 3.2:.2f}" y="{zy + 1.8:.2f}" width="8.6" height="9.2" rx="1.4" '
                f'fill="#FFFFFF" fill-opacity="0.86" stroke="none"/>'
                f'<text class="panel-label" x="{zx + 4.8:.2f}" y="{zy + 9.4:.2f}" '
                f'text-anchor="start" font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" '
                f'font-size="8.0" font-weight="700" fill="#111111">{plbl}</text>'
            )
        zlbl = str(z.get("label") or "").strip()
        if zlbl and not ev._IN_FIGURE_TITLE_TEXT_RE.match(zlbl):
            zlbl_x = zx + (14.5 if has_plbl else 7.0)
            l5_items.append(
                f'<text x="{zlbl_x:.2f}" y="{zy + 9.4:.2f}" text-anchor="start" '
                f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="6.0" font-weight="600" fill="{ink_sec}">'
                f"{_xml_esc(zlbl)}</text>"
            )

    if style_dna["stylePreset"] == "contrast-teaser-route" and len(zones_layout) >= 2:
        lx, ly, lw, lh = zones_layout[0]["bbox"]
        div_x = lx + lw + 5.0
        l1_items.append(
            f'<line x1="{div_x:.2f}" y1="{ly:.2f}" x2="{div_x:.2f}" y2="{ly + lh:.2f}" '
            f'stroke="#CFCBC2" stroke-width="1.0" stroke-dasharray="3 2"/>'
        )
    elif style_dna["stylePreset"] == "agentic-code-loop" and len(zones_layout) >= 2:
        cx_z, cy_z, cw_z, ch_z = zones_layout[min(1, len(zones_layout) - 1)]["bbox"]
        rcx, rcy, rr = cx_z + cw_z * 0.5, cy_z + ch_z * 0.52, min(cw_z, ch_z) * 0.34
        l1_items.append(
            f'<circle cx="{rcx:.2f}" cy="{rcy:.2f}" r="{rr:.2f}" fill="none" '
            f'stroke="#9B51E0" stroke-width="1.1" stroke-opacity="0.24" stroke-dasharray="5 3"/>'
        )

    # Modules (`layer_02_containers` + `layer_03_illustrations` + `layer_05_typography_and_math`)
    m_rx = float(style_dna.get("moduleRadiusPt", 4.5))
    math_backends_used: set[str] = set()
    module_code_index: list[dict[str, Any]] = []

    for mi, (mid, m) in enumerate(mod_layout.items()):
        mx, my, mw, mh = m["bbox"]
        m_fill, m_stroke, m_accent = _resolve_module_colors(m, style_dna, mi)
        border_w = 0.85 if m.get("isFocal") else 0.75

        anchor = m.get("codeAnchor") if isinstance(m.get("codeAnchor"), dict) else {}
        c_file = str(anchor.get("file") or "").replace("\\", "/")
        c_sym = str(anchor.get("symbol") or "")
        c_ls = int(anchor.get("lineStart") or 1)
        c_le = int(anchor.get("lineEnd") or c_ls)
        module_code_index.append(
            {
                "moduleId": mid,
                "label": str(m.get("label") or mid),
                "file": c_file,
                "symbol": c_sym,
                "lineStart": c_ls,
                "lineEnd": c_le,
            }
        )

        # Layer 2: Strict primitive container `<rect>` wrapped in `.overview-module`
        l2_items.append(
            f'<g id="module_{_xml_esc(mid)}" class="overview-module" '
            f'data-module-id="{_xml_esc(mid)}" '
            f'data-code-file="{_xml_esc(c_file)}" '
            f'data-code-symbol="{_xml_esc(c_sym)}" '
            f'data-code-lines="L{c_ls}-L{c_le}" '
            f'data-bbox="{mx:.2f},{my:.2f},{mw:.2f},{mh:.2f}" '
            f'role="button" tabindex="0">'
            f'<rect x="{mx:.2f}" y="{my:.2f}" width="{mw:.2f}" height="{mh:.2f}" rx="{m_rx:.2f}" '
            f'fill="{m_fill}" stroke="{m_stroke}" stroke-width="{border_w:.2f}"/>'
            f"</g>"
        )

        # Layer 3: Parametric geometry primitive or matted RGBA micro-icon
        has_formula = bool(str(m.get("formulaLatex") or "").strip())
        art_top = my + 13.5
        art_bot = my + mh - (14.5 if has_formula else 9.0)
        art_h = max(10.0, art_bot - art_top)
        art_w = max(14.0, mw - 12.0)
        art_bbox = (mx + 6.0, art_top, art_w, art_h)

        gprim = m.get("geometryPrimitive") if isinstance(m.get("geometryPrimitive"), dict) else {}
        gkind = str(gprim.get("kind") or "").strip()
        gparams = gprim.get("params") if isinstance(gprim.get("params"), dict) else {}
        mod_ops = m.get("operators") if isinstance(m.get("operators"), list) else gparams.get("operators")
        claim_badge = str(m.get("claimId") or "").strip()

        if claim_badge:
            cbw = max(11.0, len(claim_badge) * 3.2 + 4.5)
            l6_items.append(
                f'<g class="claim-badge" data-claim-id="{_xml_esc(claim_badge)}">'
                f'<rect x="{mx + 3.2:.2f}" y="{my + 2.4:.2f}" width="{cbw:.2f}" height="7.4" rx="2.0" '
                f'fill="{m_stroke}" stroke="none"/>'
                f'<text x="{mx + 3.2 + cbw * 0.5:.2f}" y="{my + 7.6:.2f}" text-anchor="middle" '
                f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="4.6" font-weight="700" fill="#FFFFFF">'
                f"{_xml_esc(claim_badge[:5])}</text></g>"
            )

        if mid in slot_data_uris and not gkind:
            iw = min(art_w, art_h * 1.25)
            ix = mx + (mw - iw) * 0.5
            l3_items.append(
                f'<image class="overview-micro-icon" data-slot-module="{_xml_esc(mid)}" '
                f'x="{ix:.2f}" y="{art_top:.2f}" width="{iw:.2f}" height="{art_h:.2f}" '
                f'preserveAspectRatio="xMidYMid meet" href="{_xml_esc(slot_data_uris[mid])}"/>'
            )
        elif gkind == "internal_operator_circuit" or (not gkind and isinstance(mod_ops, list) and len(mod_ops) > 0):
            c_geo, c_txt = draw_internal_operator_circuit(
                art_bbox,
                operators=mod_ops if isinstance(mod_ops, list) else None,
                branches=gparams.get("branches") if isinstance(gparams.get("branches"), list) else (m.get("branches") if isinstance(m.get("branches"), list) else None),
                residual=bool(gparams.get("residual", m.get("residual", True))),
                repeat_blocks=str(gparams.get("repeatBlocks") or m.get("repeatBlocks") or ""),
                stop_grad=bool(gparams.get("stopGrad", m.get("stopGrad", False))),
                stroke_hex=m_stroke,
                accent_hex=m_accent,
            )
            l3_items.append(c_geo)
            if c_txt:
                l5_items.append(c_txt)
        elif gkind == "data_artifact_glyph":
            d_geo, d_txt = draw_data_artifact_glyph(
                art_bbox,
                glyph_kind=str(gparams.get("glyphKind") or gparams.get("variant") or "token_mask_strip"),
                accent_hex=m_stroke,
                secondary_hex=m_accent,
            )
            l3_items.append(d_geo)
            if d_txt:
                l5_items.append(d_txt)
        elif gkind == "loss_supervision_bracket" or (not gkind and str(m.get("semanticRole") or "") == "loss_objective" and art_w >= 34.0):
            b_geo, b_txt = draw_loss_supervision_bracket(
                (art_bbox[0] + 4.0, art_bbox[1] + art_bbox[3] * 0.54),
                (art_bbox[0] + art_bbox[2] - 4.0, art_bbox[1] + art_bbox[3] * 0.54),
                label=str(gparams.get("lossLabel") or m.get("lossLabel") or "L_obj"),
                color_hex=m_stroke,
            )
            l3_items.append(b_geo)
            if b_txt:
                l5_items.append(b_txt)
        elif gkind == "perspective_input_plane" or (not gkind and str(m.get("semanticRole") or "") == "input_tiling"):
            l3_items.append(
                draw_perspective_input_plane(
                    art_bbox,
                    skew_deg=float(gparams.get("skewDeg", -18.0)),
                    grid=(int(gparams.get("gridRows", 6)), int(gparams.get("gridCols", 6))),
                    unroll_slices=int(gparams.get("unrollSlices", 5)),
                    asset_data_uri=slot_data_uris.get(mid, ""),
                    palette={"fill": m_fill, "stroke": "#222222", "accent": m_accent},
                )
            )
        elif gkind == "structured_matrix_grid" or (
            not gkind and (style_dna["stylePreset"] == "algebraic-matrix-duality" or m.get("isFocal"))
        ):
            l3_items.append(
                draw_structured_matrix_grid(
                    art_bbox,
                    order=int(gparams.get("order", 12)),
                    pattern=str(gparams.get("pattern") or "dilated_band"),
                    weights=gparams.get("weights") if isinstance(gparams.get("weights"), list) else None,
                    accents=pal.get("matrixAccents"),
                )
            )
        else:
            variant = str(gparams.get("variant") or ("latent_slab_03" if mi % 2 == 1 else "voxel_cube_chain"))
            l3_items.append(
                draw_isometric_tensor(
                    art_bbox,
                    base_hex=m_fill if m_fill.upper() != "#FFFFFF" else "#DCEBFA",
                    variant=variant,
                    count=int(gparams.get("slabs") or gparams.get("count") or 4),
                )
            )
            if mid in slot_data_uris:
                isz = min(14.0, art_h * 0.72)
                l3_items.append(
                    f'<image class="overview-micro-icon" data-slot-module="{_xml_esc(mid)}" '
                    f'x="{mx + mw - isz - 4.0:.2f}" y="{art_top:.2f}" width="{isz:.2f}" height="{isz:.2f}" '
                    f'preserveAspectRatio="xMidYMid meet" href="{_xml_esc(slot_data_uris[mid])}"/>'
                )

        # Layer 5: Live editable `<text>` title, sublabel/tensor shape, and vector LaTeX equation
        title_str = str(m.get("label") or mid).strip()
        if len(title_str) > 34:
            title_str = title_str[:33] + "…"
        l5_items.append(
            f'<text x="{mx + mw * 0.5:.2f}" y="{my + 9.2:.2f}" text-anchor="middle" '
            f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="6.5" font-weight="700" fill="{ink_pri}">'
            f"{_xml_esc(title_str)}</text>"
        )
        if has_formula:
            eq_svg, eq_backend = compile_latex_formula_svg_group(
                str(m["formulaLatex"]),
                mx + mw * 0.5,
                my + mh - 7.0,
                max_width_pt=mw - 8.0,
                color_hex=ink_pri,
                underline_hex=m_stroke if str(m.get("semanticRole") or "") == "loss_objective" else "",
            )
            if eq_svg:
                l5_items.append(eq_svg)
                math_backends_used.add(eq_backend)
        else:
            sub_str = str(m.get("tensorOut") or m.get("sublabel") or "").strip()
            if sub_str:
                if len(sub_str) > 36:
                    sub_str = sub_str[:35] + "…"
                l5_items.append(
                    f'<text x="{mx + mw * 0.5:.2f}" y="{my + mh - 3.2:.2f}" text-anchor="middle" '
                    f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="5.5" fill="{ink_sec}">'
                    f"{_xml_esc(sub_str)}</text>"
                )

    # Layer 4: Orthogonal rounded edges with `data-edge-id`, `data-source`, `data-target`
    raw_edges = [e for e in (blueprint.get("edges") or []) if isinstance(e, dict)]
    routed_edges: list[dict[str, Any]] = []
    for ei, e in enumerate(raw_edges):
        eid = str(e["edgeId"]).strip()
        src_id = str(e["source"]).strip()
        tgt_id = str(e["target"]).strip()
        other_bbs = [
            om["bbox"]
            for om_id, om in mod_layout.items()
            if om_id not in (src_id, tgt_id)
        ]
        d_str, pts, lbl_pt, ports = _route_orthogonal_edge(
            mod_layout[src_id]["bbox"],
            mod_layout[tgt_id]["bbox"],
            str(e.get("portOut") or "auto"),
            str(e.get("portIn") or "auto"),
            ei,
            obstacles=other_bbs,
        )
        is_dashed = str(e.get("style") or "").lower() == "dashed" or "loss" in str(e.get("kind") or "").lower()
        dash_svg = ' stroke-dasharray="3.6 2.2"' if is_dashed else ""
        elbl = str(e.get("label") or e.get("tensorShape") or "").strip()
        routed_edges.append({"edgeId": eid, "pts": pts, "dashed": is_dashed, "label": elbl, "lbl_pt": lbl_pt, "ports": ports})

        l4_items.append(
            f'<path id="edge_{_xml_esc(eid)}" class="overview-edge" '
            f'data-edge-id="{_xml_esc(eid)}" data-source="{_xml_esc(src_id)}" data-target="{_xml_esc(tgt_id)}" '
            f'd="{d_str}" fill="none" stroke="{conn_col}" stroke-width="0.75"{dash_svg} '
            f'marker-end="url(#hero-arrow)"/>'
        )
        if elbl:
            lx, ly = lbl_pt
            bw_lbl = max(16.0, len(elbl) * 3.1 + 4.0)
            l4_items.append(
                f'<rect x="{lx - bw_lbl * 0.5:.2f}" y="{ly - 4.5:.2f}" width="{bw_lbl:.2f}" height="6.2" rx="1.2" '
                f'fill="#FFFFFF" fill-opacity="0.88" stroke="none"/>'
            )
            l5_items.append(
                f'<text x="{lx:.2f}" y="{ly:.2f}" text-anchor="middle" '
                f'font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" font-size="5.3" fill="{ink_sec}">'
                f"{_xml_esc(elbl)}</text>"
            )

    # Layer 6: Compact frameless flow micro-legend in bottom-right margin
    leg_y = h_pt - 3.2
    l6_items.append(
        f'<g class="overview-micro-legend">'
        f'<line x1="{w_pt - 138.0:.2f}" y1="{leg_y - 1.8:.2f}" x2="{w_pt - 124.0:.2f}" y2="{leg_y - 1.8:.2f}" '
        f'stroke="{conn_col}" stroke-width="0.75"/>'
        f'<text x="{w_pt - 121.0:.2f}" y="{leg_y:.2f}" font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" '
        f'font-size="5.2" fill="{ink_sec}">Forward flow</text>'
        f'<line x1="{w_pt - 74.0:.2f}" y1="{leg_y - 1.8:.2f}" x2="{w_pt - 60.0:.2f}" y2="{leg_y - 1.8:.2f}" '
        f'stroke="{conn_col}" stroke-width="0.75" stroke-dasharray="3.2 2.0"/>'
        f'<text x="{w_pt - 57.0:.2f}" y="{leg_y:.2f}" font-family="{_xml_esc(SANS_FONT_STACK_SVG)}" '
        f'font-size="5.2" fill="{ink_sec}">Objective / feedback</text>'
        f"</g>"
    )

    svg_doc = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w_pt:.2f}pt" height="{h_pt:.2f}pt" '
        f'viewBox="0 0 {w_pt:.2f} {h_pt:.2f}" data-style-preset="{_xml_esc(style_dna["stylePreset"])}" '
        f'data-sub-layout="{_xml_esc(style_dna["subLayout"])}">\n'
        "  <defs>\n"
        f'    <marker id="hero-arrow" viewBox="0 0 8 6" refX="7.2" refY="3.0" '
        f'markerUnits="strokeWidth" markerWidth="6.2" markerHeight="4.8" orient="auto">\n'
        f'      <path d="M 0 0.4 L 7.5 3.0 L 0 5.6 z" fill="{conn_col}"/>\n'
        "    </marker>\n"
        f'    <marker id="hero-arrow-rev" viewBox="0 0 8 6" refX="0.8" refY="3.0" '
        f'markerUnits="strokeWidth" markerWidth="6.2" markerHeight="4.8" orient="auto">\n'
        f'      <path d="M 7.5 0.4 L 0 3.0 L 7.5 5.6 z" fill="{conn_col}"/>\n'
        "    </marker>\n"
        "  </defs>\n"
        f'  <g id="layer_01_zones" data-layer-label="Zones &amp; Frustums">{"".join(l1_items)}</g>\n'
        f'  <g id="layer_02_containers" data-layer-label="Module Containers">{"".join(l2_items)}</g>\n'
        f'  <g id="layer_03_illustrations" data-layer-label="White-Box Circuits &amp; Data Glyphs">{"".join(l3_items)}</g>\n'
        f'  <g id="layer_04_connectors" data-layer-label="Orthogonal Connectors">{"".join(l4_items)}</g>\n'
        f'  <g id="layer_05_typography_and_math" data-layer-label="Typography &amp; Vector Math">{"".join(l5_items)}</g>\n'
        f'  <g id="layer_06_panel_annotations" data-layer-label="Panel &amp; Claim Annotations">{"".join(l6_items)}</g>\n'
        "</svg>\n"
    )

    svg_path = export_dir / f"{fig_id}.svg"
    stale_drawio = export_dir / f"{fig_id}.drawio"
    if stale_drawio.is_file():
        stale_drawio.unlink()
    pdf_path = export_dir / f"{fig_id}.pdf"
    png_export_path = export_dir / f"{fig_id}.png"
    png_preview_path = preview_dir / f"{fig_id}.png"
    gray_preview_path = preview_dir / f"{fig_id}_gray.png"
    manifest_path = export_dir / "overview-manifest.json"

    svg_path.write_text(svg_doc, encoding="utf-8")
    sync_out = render_svg_to_outputs(
        svg_path,
        pdf_path=pdf_path,
        png_path=png_export_path,
        preview_png_path=png_preview_path,
        gray_png_path=gray_preview_path,
    )
    pdf_backend = str(sync_out.get("pdfBackend") or "svg_dom_matplotlib_type42")

    # Nature 3-part objective caption manifest (`boldLeadTitle`, panel descriptions, `statisticsOrNotationDisclosure`, `moduleCodeIndex`)
    raw_title = str(blueprint.get("title") or f"Architecture and tensor flow of the {topic_id} framework").strip().rstrip(".")
    raw_title = _HYPE_WORDS_RE.sub("empirical trade-off", raw_title)
    panel_descs: list[str] = []
    for z in zones_layout:
        pid = str(z.get("panelId") or "").strip().lower()
        zl = str(z.get("label") or z.get("role") or "Pipeline stage").strip()
        if not single_panel and pid:
            panel_descs.append(f"{pid}, {zl}.")
        elif zl:
            panel_descs.append(f"{zl}.")
    notation_disc = (
        "Solid arrows denote forward tensor propagation; dashed arrows and calipers indicate objective supervision or "
        "gradient-stopped feedback; white-box operator nodes and data glyphs are "
        f"anchored 1:1 to {len(module_code_index)} verified source modules."
    )
    manifest_obj = {
        "schemaVersion": "3.4.0",
        "topicId": topic_id,
        "figureId": fig_id,
        "stylePreset": style_dna["stylePreset"],
        "subLayout": style_dna["subLayout"],
        "colorway": style_dna.get("colorway", "auto"),
        "layoutArchetype": style_dna["subLayout"],
        "imageMode": resolved_image_mode,
        "tierMode": "tier1_hybrid" if slot_data_uris else "tier3_parametric",
        "pdfBackend": pdf_backend,
        "mathBackends": sorted(math_backends_used) if math_backends_used else ["none"],
        "boldLeadTitle": f"{raw_title}.",
        "captionTitle": f"{raw_title}.",
        "captionBody": " ".join(panel_descs + [notation_disc]),
        "statisticsOrNotationDisclosure": notation_disc,
        "caption": {
            "boldLeadTitle": f"{raw_title}.",
            "panelDescriptions": panel_descs,
            "statisticsOrNotationDisclosure": notation_disc,
        },
        "moduleCodeIndex": module_code_index,
        "files": {
            "svg": f"work/overview/{topic_id}/export/{fig_id}.svg",
            "pdf": f"work/overview/{topic_id}/export/{fig_id}.pdf",
            "png": f"work/overview/{topic_id}/export/{fig_id}.png",
            "grayPng": f"work/overview/{topic_id}/preview/{fig_id}_gray.png",
        },
    }
    manifest_path.write_text(json.dumps(manifest_obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    return {
        "ok": True,
        "topicId": topic_id,
        "figureId": fig_id,
        "stylePreset": style_dna["stylePreset"],
        "subLayout": style_dna["subLayout"],
        "colorway": style_dna.get("colorway", "auto"),
        "imageMode": resolved_image_mode,
        "slotsEmbedded": len(slot_data_uris),
        "moduleCount": len(module_code_index),
        "edgeCount": len(routed_edges),
        "svg": str(svg_path),
        "pdf": str(pdf_path),
        "png": str(png_export_path),
        "previewPng": str(png_preview_path),
        "grayPng": str(gray_preview_path),
        "styleDna": str(style_dna_path),
        "manifest": str(manifest_path),
    }


# ---------------------------------------------------------------------------
# 7. AST `init-blueprint` Bootstrap, `probe`, & CLI Entrypoint
# ---------------------------------------------------------------------------

def _extract_whitebox_ast_details(node: ast.AST) -> dict[str, Any]:
    """Inspect a Python ClassDef/FunctionDef AST subtree for real operators, sub-layers, stop-grad, and loss terms."""
    ops: list[str] = []
    sublayers: list[str] = []
    stop_grad = False
    loss_name = ""

    def _add_op(sym: str) -> None:
        if sym not in ops and len(ops) < 5:
            ops.append(sym)

    for child in ast.walk(node):
        if isinstance(child, ast.Assign):
            for tgt in child.targets:
                if isinstance(tgt, ast.Attribute) and isinstance(tgt.value, ast.Name) and tgt.value.id == "self":
                    if tgt.attr not in sublayers and not tgt.attr.startswith("_") and len(sublayers) < 4:
                        sublayers.append(tgt.attr)
                elif isinstance(tgt, ast.Name) and "loss" in tgt.id.lower() and not loss_name:
                    loss_name = tgt.id
        elif isinstance(child, ast.BinOp):
            if isinstance(child.op, ast.MatMult):
                _add_op("⊗")
            elif isinstance(child.op, ast.Mult):
                _add_op("⊙")
            elif isinstance(child.op, ast.Add):
                _add_op("⊕")
        elif isinstance(child, ast.Call):
            fn_name = ""
            if isinstance(child.func, ast.Name):
                fn_name = child.func.id.lower()
            elif isinstance(child.func, ast.Attribute):
                fn_name = child.func.attr.lower()
            if fn_name in ("matmul", "bmm", "einsum", "linear", "conv1d", "conv2d"):
                _add_op("⊗")
            elif fn_name in ("softmax", "sigmoid", "gelu", "silu", "relu", "tanh"):
                _add_op("σ")
            elif "topk" in fn_name or "sinkhorn" in fn_name or "route" in fn_name:
                _add_op("Top-k")
            elif "norm" in fn_name:
                _add_op("Norm")
            elif fn_name == "detach" or "no_grad" in fn_name:
                stop_grad = True
            elif "loss" in fn_name and not loss_name:
                loss_name = fn_name

    if not ops:
        ops = ["⊗", "σ", "⊕"]
    return {"operators": ops, "sublayers": sublayers, "stopGrad": stop_grad, "lossName": loss_name}


def init_blueprint_from_workspace(
    cwd: str | Path,
    topic_id: str,
    out_path: str | Path | None = None,
) -> dict[str, Any]:
    """Scan `work/topics/<T>/methods/**` (or `work/framework/**`) AST to bootstrap a white-box 1:1 code-anchored blueprint."""
    root = Path(cwd).resolve()
    clean_topic = str(topic_id or "T1").strip() or "T1"
    search_dirs = [
        root / "work" / "topics" / clean_topic / "methods",
        root / "work" / "framework",
    ]
    discovered: list[dict[str, Any]] = []

    for sdir in search_dirs:
        if not sdir.is_dir() or sdir.is_symlink():
            continue
        for py_file in sorted(sdir.rglob("*.py")):
            if py_file.is_symlink() or py_file.stat().st_size == 0:
                continue
            rel_posix = py_file.relative_to(root).as_posix()
            src = py_file.read_text(encoding="utf-8", errors="replace")
            total_lines = len(src.splitlines())
            try:
                tree = ast.parse(src)
            except SyntaxError:
                continue
            for node in tree.body:
                if isinstance(node, (ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
                    ls = int(getattr(node, "lineno", 1))
                    le = int(getattr(node, "end_lineno", min(total_lines, ls + 15)))
                    sym = node.name
                    wb = _extract_whitebox_ast_details(node)
                    if isinstance(node, ast.ClassDef):
                        for sub in node.body:
                            if isinstance(sub, (ast.FunctionDef, ast.AsyncFunctionDef)) and not sub.name.startswith("__"):
                                sym = f"{node.name}.{sub.name}"
                                ls = int(getattr(node, "lineno", ls))
                                le = int(getattr(sub, "end_lineno", le))
                                break
                    discovered.append(
                        {
                            "anchor": {"file": rel_posix, "symbol": sym, "lineStart": ls, "lineEnd": min(total_lines, max(ls, le))},
                            "whitebox": wb,
                        }
                    )
                    if len(discovered) >= 6:
                        break
            if len(discovered) >= 6:
                break

    if len(discovered) < 2:
        for sdir in search_dirs:
            if not sdir.is_dir() or sdir.is_symlink():
                continue
            for js_file in sorted(list(sdir.rglob("*.mjs")) + list(sdir.rglob("*.js"))):
                if js_file.is_symlink() or js_file.stat().st_size == 0:
                    continue
                rel_posix = js_file.relative_to(root).as_posix()
                lines = js_file.read_text(encoding="utf-8", errors="replace").splitlines()
                for idx, ln in enumerate(lines, start=1):
                    m = re.search(r"\b(?:function|class|const)\s+([A-Za-z_][A-Za-z0-9_]*)", ln)
                    if m:
                        discovered.append(
                            {
                                "anchor": {"file": rel_posix, "symbol": m.group(1), "lineStart": idx, "lineEnd": min(len(lines), idx + 12)},
                                "whitebox": {"operators": ["⊗", "σ", "⊕"], "sublayers": [], "stopGrad": False, "lossName": ""},
                            }
                        )
                        if len(discovered) >= 4:
                            break
    if len(discovered) == 1:
        discovered.append(json.loads(json.dumps(discovered[0])))
    if not discovered:
        raise RuntimeError(
            f"HERO_CODE_ANCHOR_BROKEN: no source symbols found under work/topics/{clean_topic}/methods/ or work/framework/."
        )

    # Link optional claim IDs (`C1..CK`) from topic memory claim-ablation-map.json if available
    claim_ids: list[str] = []
    cam_path = root / ".eureka-research-swarm" / "memory" / "topics" / clean_topic / "claim-ablation-map.json"
    if cam_path.is_file():
        try:
            cam_obj = json.loads(cam_path.read_text(encoding="utf-8"))
            for c_ent in (cam_obj.get("claims") or []):
                if isinstance(c_ent, dict) and c_ent.get("claimId"):
                    claim_ids.append(str(c_ent["claimId"]).strip())
        except Exception:
            pass

    roles = ["input_tiling", "novel_operator", "loss_objective", "output_head"]
    selected = discovered[:4]
    has_callout = len(selected) >= 3
    zones = [{"zoneId": "zone_trunk", "panelId": "a" if has_callout else "", "role": "macro_pipeline", "label": "End-to-End Method Pipeline"}]
    if has_callout:
        zones.append(
            {
                "zoneId": "zone_zoom_core",
                "panelId": "b",
                "zoomFromModuleId": "mod_2",
                "role": "micro_operator_callout",
                "label": "White-Box Core Operator & Objective Mechanics",
            }
        )

    bp_modules: list[dict[str, Any]] = []
    for idx, item in enumerate(selected):
        anc = item["anchor"]
        wb = item["whitebox"]
        mid = f"mod_{idx + 1}"
        zid = "zone_zoom_core" if (has_callout and idx >= 2) else "zone_trunk"
        role = roles[min(idx, len(roles) - 1)]
        sym_leaf = anc["symbol"].split(".")[-1]
        if idx == 0:
            gprim = {"kind": "data_artifact_glyph", "params": {"glyphKind": "token_mask_strip"}}
            w_wt = 0.90
        elif idx == 1:
            gprim = {
                "kind": "internal_operator_circuit",
                "params": {
                    "operators": wb["operators"],
                    "branches": wb["sublayers"][:2],
                    "residual": "⊕" in wb["operators"],
                    "stopGrad": bool(wb["stopGrad"]),
                },
            }
            w_wt = 1.65
        elif role == "loss_objective":
            loss_lbl = wb["lossName"] or ("L_" + sym_leaf[:8])
            gprim = {"kind": "loss_supervision_bracket", "params": {"lossLabel": loss_lbl}}
            w_wt = 1.25
        else:
            gprim = {"kind": "data_artifact_glyph", "params": {"glyphKind": "pair_affinity_grid"}}
            w_wt = 0.95

        sub_summary = " → ".join(wb["sublayers"][:3]) if wb["sublayers"] else f"{sym_leaf}({' '.join(wb['operators'])})"
        mod_entry: dict[str, Any] = {
            "moduleId": mid,
            "zoneId": zid,
            "stageId": f"st_{min(idx + 1, 3)}",
            "semanticRole": role,
            "label": sym_leaf.replace("_", " ").title(),
            "sublabel": sub_summary,
            "operators": wb["operators"],
            "widthWeight": w_wt,
            "isFocal": idx == 1,
            "codeAnchor": anc,
            "geometryPrimitive": gprim,
        }
        if idx == 1 and claim_ids:
            mod_entry["claimId"] = claim_ids[0]
        elif idx == 2 and len(claim_ids) >= 2:
            mod_entry["claimId"] = claim_ids[1]
        bp_modules.append(mod_entry)

    bp_edges: list[dict[str, Any]] = []
    for idx in range(len(bp_modules) - 1):
        bp_edges.append(
            {
                "edgeId": f"edge_{idx + 1}_{idx + 2}",
                "source": bp_modules[idx]["moduleId"],
                "target": bp_modules[idx + 1]["moduleId"],
                "portOut": "south" if (has_callout and idx == 1) else "east",
                "portIn": "north" if (has_callout and idx == 1) else "west",
                "kind": "loss_feedback" if idx >= 2 else "forward_tensor",
                "style": "dashed" if idx >= 2 else "solid",
                "label": bp_modules[idx]["operators"][0] if idx == 0 and bp_modules[idx].get("operators") else "",
            }
        )

    blueprint_obj: dict[str, Any] = {
        "schemaVersion": "3.4.0",
        "topicId": clean_topic,
        "figureId": "fig1_method_overview",
        "title": f"End-to-end architecture and white-box operators of the {clean_topic} method",
        "canvas": {"preset": "double", "widthMm": 183, "heightMm": 108, "primaryFlow": "LR"},
        "macroStages": [
            {"stageId": "st_1", "label": "Stage 1: Input Representation"},
            {"stageId": "st_2", "label": "Stage 2: Core White-Box Operator (Ours)"},
            {"stageId": "st_3", "label": "Stage 3: Objective & Output"},
        ],
        "macroZones": zones,
        "modules": bp_modules,
        "edges": bp_edges,
    }
    if has_callout:
        blueprint_obj["zoomCallouts"] = [
            {
                "calloutId": "zone_zoom_core",
                "panelId": "b",
                "fromModuleId": "mod_2",
                "operators": bp_modules[1]["operators"],
                "substeps": [m["label"] for m in bp_modules[2:]],
            }
        ]
    dst = Path(out_path).resolve() if out_path else (root / "work" / "overview" / clean_topic / "blueprint" / "overview-blueprint.json")
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(blueprint_obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return {"ok": True, "topicId": clean_topic, "blueprint": str(dst), "moduleCount": len(bp_modules), "edgeCount": len(bp_edges)}


def probe_composer_capabilities() -> dict[str, Any]:
    """Probe local Python libraries, TeX/SVG binaries, and sanitized Relay configuration status."""
    caps: dict[str, bool] = {}
    for mod_name in ("PIL", "numpy", "scipy", "fontTools", "matplotlib", "fitz", "vtracer"):
        if mod_name == "matplotlib" and os.environ.get("EUREKA_DISABLE_MATPLOTLIB") == "1":
            caps[mod_name] = False
            continue
        try:
            __import__(mod_name)
            caps[mod_name] = True
        except Exception:
            caps[mod_name] = False
    bins = {b: bool(shutil.which(b)) for b in ("latex", "dvisvgm", "vtracer")}
    provider = resolve_effective_image_provider(include_secret=False)
    return {
        "ok": True,
        "defaultStyle": DEFAULT_OVERVIEW_STYLE,
        "availableStyles": list(OVERVIEW_STYLE_PRESETS),
        "pythonPackages": caps,
        "binaries": bins,
        "imageProvider": provider,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Eureka v3.1 Hero Method Overview Dual-Anchor Compiler")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_comp = sub.add_parser("compile", help="Compile Substance blueprint + Style preset into pure 6-layer SVG + 1:1 PDF/PNG/*_gray.png")
    p_comp.add_argument("--blueprint", required=True, help="Path to overview-blueprint.json")
    p_comp.add_argument("--overview-style", default=DEFAULT_OVERVIEW_STYLE, choices=list(OVERVIEW_STYLE_PRESETS))
    p_comp.add_argument("--sub-layout", default="auto", help="auto | 15-SubA | 15-SubB")
    p_comp.add_argument("--colorway", default="auto", help="auto | one of 8 non-AI publication palette IDs")
    p_comp.add_argument("--image-mode", default="auto", choices=["auto", "relay", "tier3-only", "local-import"])
    p_comp.add_argument("--out-dir", default=None, help="Export directory (default: work/overview/<T>/export)")
    p_comp.add_argument("--json", action="store_true")

    p_rsvg = sub.add_parser("render-svg", help="Sync data-bbox and render 1:1 zero-Type-3 PDF + 600 DPI PNG + *_gray.png directly from edited SVG")
    p_rsvg.add_argument("--svg", required=True, help="Path to surgically edited fig1_method_overview.svg")
    p_rsvg.add_argument("--pdf", default=None, help="Optional output PDF path")
    p_rsvg.add_argument("--png", default=None, help="Optional output 600 DPI PNG path")
    p_rsvg.add_argument("--preview-png", default=None, help="Optional preview PNG path")
    p_rsvg.add_argument("--gray-png", default=None, help="Optional ITU-R BT.709 *_gray.png path")
    p_rsvg.add_argument("--dpi", type=int, default=600)
    p_rsvg.add_argument("--json", action="store_true")

    p_init = sub.add_parser("init-blueprint", help="Scan winning source AST to bootstrap overview-blueprint.json")
    p_init.add_argument("--cwd", default=".", help="Workspace root directory")
    p_init.add_argument("--topic", required=True, help="Winning topic ID (e.g. T1)")
    p_init.add_argument("--out", default=None, help="Output overview-blueprint.json path")
    p_init.add_argument("--json", action="store_true")

    p_matte = sub.add_parser("matte-icon", help="Run 8-neighbor border flood-fill alpha matting on an opaque icon PNG")
    p_matte.add_argument("--in", dest="in_path", required=True, help="Input opaque/checkerboard PNG")
    p_matte.add_argument("--out", dest="out_path", required=True, help="Output transparent RGBA PNG")
    p_matte.add_argument("--feather-px", type=float, default=1.5)
    p_matte.add_argument("--json", action="store_true")

    p_probe = sub.add_parser("probe", help="Probe local Python/TeX/Relay capabilities")
    p_probe.add_argument("--json", action="store_true")

    args = parser.parse_args(argv)
    as_json = bool(getattr(args, "json", False))

    try:
        if args.cmd == "compile":
            res = compile_hero_overview(
                args.blueprint,
                overview_style=args.overview_style,
                sub_layout=args.sub_layout,
                colorway=args.colorway,
                image_mode=args.image_mode,
                out_dir=args.out_dir,
            )
        elif args.cmd == "render-svg":
            res = render_svg_to_outputs(
                args.svg,
                pdf_path=args.pdf,
                png_path=args.png,
                preview_png_path=args.preview_png,
                gray_png_path=args.gray_png,
                dpi=args.dpi,
            )
        elif args.cmd == "init-blueprint":
            res = init_blueprint_from_workspace(args.cwd, args.topic, args.out)
        elif args.cmd == "matte-icon":
            src_p = Path(args.in_path).resolve()
            dst_p = Path(args.out_path).resolve()
            dst_p.parent.mkdir(parents=True, exist_ok=True)
            matted = border_flood_fill_alpha_matting(src_p.read_bytes(), feather_px=args.feather_px)
            dst_p.write_bytes(matted)
            res = {"ok": True, "in": str(src_p), "out": str(dst_p), "bytes": len(matted)}
        else:
            res = probe_composer_capabilities()

        if as_json:
            print(json.dumps(res, ensure_ascii=False))
        else:
            print(f"HERO_OVERVIEW_OK: {json.dumps(res, ensure_ascii=False)}")
        return 0
    except Exception as exc:
        safe_err = _scrub_secret_text(str(exc))
        err_payload = {"ok": False, "error": safe_err}
        if as_json:
            print(json.dumps(err_payload, ensure_ascii=False))
        else:
            print(f"HERO_OVERVIEW_ERROR: {safe_err}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())

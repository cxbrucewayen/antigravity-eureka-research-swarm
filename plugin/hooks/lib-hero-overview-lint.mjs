/**
 * Eureka Research Swarm v3.1.0 — Hero Method Overview (Figure 1) 8-Rule Deterministic Static Gate (`lib-hero-overview-lint.mjs`).
 *
 * Layer-0/1 foundation purity invariant: imports ONLY `node:fs`, `node:path`, `./lib-swarm-scope.mjs`, and `./lib-figure-lint.mjs`.
 * Enforces Substance × Style decoupling, AST/source `codeAnchor` truth, 6-layer editable SVG semantics,
 * `<path> <= 1200` anti-vtracer-shredding, primitive container geometry, AABB collision checks, and inherited Nature baseline rules.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isPlainObject, pluginSlug, readProjectConfig, resolveCanonicalProjectRoot } from './lib-swarm-scope.mjs';
import {
  HOST_PERSONAL_PATH_RE, HYPE_CAPTION_RE, ensureSafeInsideRoot, lineNumberAt,
  lintPdfFile, lintSvgFile, stripHtmlTags,
} from './lib-figure-lint.mjs';

export const OVERVIEW_STYLE_PRESETS = Object.freeze([
  'nature-gigapath', 'clean-swimlane-3d', 'systems-layered-stack',
  'agentic-code-loop', 'contrast-teaser-route', 'algebraic-matrix-duality',
]);
export const DEFAULT_OVERVIEW_STYLE = 'nature-gigapath';

export const HERO_VIZ_LINT_RULES = Object.freeze({
  HERO_MISSING_OR_INVALID_BLUEPRINT: 'HERO_MISSING_OR_INVALID_BLUEPRINT',
  HERO_CODE_ANCHOR_BROKEN: 'HERO_CODE_ANCHOR_BROKEN',
  HERO_SVG_SEMANTIC_LAYER_MISSING: 'HERO_SVG_SEMANTIC_LAYER_MISSING',
  HERO_SHREDDED_PATH_PSEUDO_TEXT: 'HERO_SHREDDED_PATH_PSEUDO_TEXT',
  HERO_CONTAINER_NOT_PRIMITIVE: 'HERO_CONTAINER_NOT_PRIMITIVE',
  HERO_INHERITED_NATURE_BASELINE: 'HERO_INHERITED_NATURE_BASELINE',
  HERO_UNDECLARED_CONTAINER_COLLISION: 'HERO_UNDECLARED_CONTAINER_COLLISION',
  HERO_MISSING_GRAY_OR_CAPTION_MANIFEST: 'HERO_MISSING_GRAY_OR_CAPTION_MANIFEST',
  HERO_HOLLOW_SCHEMATIC_DETAIL: 'HERO_HOLLOW_SCHEMATIC_DETAIL',
  HERO_DRAWIO_RETIRED_PURE_SVG: 'HERO_DRAWIO_RETIRED_PURE_SVG',
});

const STYLE_PRESET_SET = new Set(OVERVIEW_STYLE_PRESETS);
const REQUIRED_SEMANTIC_LAYERS = Object.freeze([
  'layer_01_zones', 'layer_02_containers', 'layer_03_illustrations',
  'layer_04_connectors', 'layer_05_typography_and_math', 'layer_06_panel_annotations',
]);
const NATURE_WIDTH_TARGETS_MM = [89, 120, 183];
const HEX_COLOR_LITERAL_RE = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
const SECRET_API_KEY_RE = /\b(?:sk|rk)-[A-Za-z0-9_-]{12,}\b/;
const HERO_EXTRA_HYPE_RE = /\b(?:revolutionary|paradigm[-\s]+shifting|groundbreaking|unprecedented|state[-\s]+of[-\s]+the[-\s]+art\s+domination)\b/i;
const ALLOWED_CODE_ANCHOR_PREFIX_RE = /^work\/(?:topics\/[^/]+\/methods|framework|baselines|deliverables)\//;

function safeLstat(p) { try { return fs.lstatSync(p); } catch { return null; } }
function escapeRe(s) { return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function findHexColorInBlueprintValue(val, keyPath = '') {
  if (typeof val === 'string') {
    const m = HEX_COLOR_LITERAL_RE.exec(val);
    return m ? { hex: m[0], keyPath: keyPath || 'root' } : null;
  }
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) { const hit = findHexColorInBlueprintValue(val[i], `${keyPath}[${i}]`); if (hit) return hit; }
    return null;
  }
  if (isPlainObject(val)) {
    for (const [k, v] of Object.entries(val)) { const hit = findHexColorInBlueprintValue(v, keyPath ? `${keyPath}.${k}` : k); if (hit) return hit; }
  }
  return null;
}

function scanSecretsAndPersonalPaths(rawText, relFile, pushError) {
  const lines = String(rawText || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (HOST_PERSONAL_PATH_RE.test(lines[i])) {
      pushError(HERO_VIZ_LINT_RULES.HERO_INHERITED_NATURE_BASELINE, relFile, i + 1, 'Hardcoded personal home or program installation path detected inside Hero Overview artifact.');
    }
    if (SECRET_API_KEY_RE.test(lines[i])) {
      pushError(HERO_VIZ_LINT_RULES.HERO_INHERITED_NATURE_BASELINE, relFile, i + 1, 'Plaintext secret API key token (sk-...) leaked inside Hero Overview artifact.');
    }
  }
}

function extractBalancedGroupMarkup(svgText, openTagStartIdx) {
  let depth = 0, m;
  const tagRe = /<\/?g\b[^>]*>/gi;
  tagRe.lastIndex = openTagStartIdx;
  while ((m = tagRe.exec(svgText)) !== null) {
    const tok = m[0];
    if (tok.startsWith('</')) { if (--depth <= 0) return svgText.slice(openTagStartIdx, m.index + tok.length); }
    else if (!/\/>$/.test(tok)) depth++;
    else if (depth === 0) return tok;
  }
  return svgText.slice(openTagStartIdx);
}

function hasCleanGeometricPrimitive(markup) {
  if (/<(?:rect|polygon|ellipse)\b/i.test(markup)) return true;
  for (const pm of markup.matchAll(/<path\b[^>]*\bd\s*=\s*["']([^"']+)["']/gi)) {
    const cmdCount = [...pm[1].matchAll(/[MLHVCSQTAZ]/gi)].length;
    if (cmdCount > 0 && cmdCount <= 12) return true;
  }
  return false;
}

function parseBboxTuple(raw) {
  const nums = Array.isArray(raw) && raw.length === 4
    ? raw.map(Number)
    : isPlainObject(raw)
      ? [Number(raw.x), Number(raw.y), Number(raw.w ?? raw.width), Number(raw.h ?? raw.height)]
      : typeof raw === 'string'
        ? raw.split(/[\s,]+/).filter(Boolean).map(Number)
        : [];
  return nums.length === 4 && nums.every(Number.isFinite) && nums[2] > 0 && nums[3] > 0 ? nums : null;
}

function verifyModuleCodeAnchors(rootAbs, modules, bpRel, pushError) {
  for (const mod of modules) {
    if (!isPlainObject(mod)) continue;
    const modId = String(mod.moduleId || '<unnamed>');
    const anchor = mod.codeAnchor;
    if (!isPlainObject(anchor)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1, `Module "${modId}" is missing required "codeAnchor".`);
      continue;
    }
    const relTarget = String(anchor.file || '').trim().replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
    const symbol = String(anchor.symbol || '').trim();
    const lineStart = Number(anchor.lineStart), lineEnd = Number(anchor.lineEnd);
    if (!relTarget || !symbol || !Number.isInteger(lineStart) || !Number.isInteger(lineEnd) || lineStart < 1 || lineEnd < lineStart) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1, `Module "${modId}" has malformed codeAnchor.`);
      continue;
    }
    if (!ALLOWED_CODE_ANCHOR_PREFIX_RE.test(relTarget)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1,
        `Module "${modId}" codeAnchor.file "${relTarget}" must reside under work/topics/<T>/methods/**, work/framework/**, work/baselines/**, or work/deliverables/**.`);
      continue;
    }
    const absTarget = path.resolve(rootAbs, relTarget);
    const safeCheck = ensureSafeInsideRoot(rootAbs, absTarget);
    if (!safeCheck.ok) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1, `Module "${modId}" unsafe codeAnchor.file: ${safeCheck.reason}`);
      continue;
    }
    const st = safeLstat(absTarget);
    if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1, `Module "${modId}" codeAnchor.file "${relTarget}" is missing or empty.`);
      continue;
    }
    const srcText = fs.readFileSync(absTarget, 'utf8');
    const srcLines = srcText.replace(/\r\n/g, '\n').split('\n');
    if (lineEnd > srcLines.length) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1,
        `Module "${modId}" codeAnchor lines [${lineStart}..${lineEnd}] exceed "${relTarget}" (${srcLines.length} lines).`);
      continue;
    }
    const tokens = symbol.split(/(?:\.|::|#|\->|\/)/).map((t) => t.replace(/\(\)$/, '').trim()).filter(Boolean);
    if (tokens.length === 0) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1, `Module "${modId}" codeAnchor.symbol "${symbol}" is invalid.`);
      continue;
    }
    const missingTok = tokens.find((tok) => !new RegExp(`\\b${escapeRe(tok)}\\b`).test(srcText));
    if (missingTok) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1, `Module "${modId}" symbol "${symbol}" ("${missingTok}") not found in "${relTarget}".`);
      continue;
    }
    const leafTok = tokens[tokens.length - 1];
    const sliceText = srcLines.slice(Math.max(0, lineStart - 4), Math.min(srcLines.length, lineEnd + 3)).join('\n');
    if (!new RegExp(`\\b${escapeRe(leafTok)}\\b`).test(sliceText)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CODE_ANCHOR_BROKEN, bpRel, 1,
        `Module "${modId}" leaf symbol "${leafTok}" does not appear within lines ${lineStart}..${lineEnd} of "${relTarget}".`);
    }
  }
}

function inspectHeroSvgAndCollisions(svgText, svgRel, modules, edges, pushError) {
  const fm = /<foreignObject[\s>]/i.exec(svgText);
  if (fm) {
    pushError(HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING, svgRel, lineNumberAt(svgText, fm.index),
      'Forbidden <foreignObject> HTML-in-SVG element detected; use native SVG <text>/<tspan> or vector <symbol>.');
  }
  for (const layerId of REQUIRED_SEMANTIC_LAYERS) {
    if (!new RegExp(`<g\\b[^>]*\\bid\\s*=\\s*["']${escapeRe(layerId)}["'][^>]*>`, 'i').test(svgText)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING, svgRel, 1, `Missing mandatory semantic SVG layer <g id="${layerId}">.`);
    }
  }
  const nonEmptyTexts = [...svgText.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)]
    .map((m) => stripHtmlTags(m[1] || '')).filter((t) => t.length > 0);
  if (nonEmptyTexts.length < Math.max(1, modules.length)) {
    pushError(HERO_VIZ_LINT_RULES.HERO_SHREDDED_PATH_PSEUDO_TEXT, svgRel, 1,
      `SVG contains only ${nonEmptyTexts.length} editable <text> nodes (< ${modules.length} modules); outlined pseudo-text is forbidden.`);
  }
  const totalPaths = [...svgText.matchAll(/<path\b/gi)].length;
  if (totalPaths > 1200) {
    pushError(HERO_VIZ_LINT_RULES.HERO_SHREDDED_PATH_PSEUDO_TEXT, svgRel, 1,
      `SVG contains ${totalPaths} <path> elements (> 1,200 ceiling); full-canvas vtracer bitmap tracing is forbidden.`);
  }
  for (const symMatch of svgText.matchAll(/<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/gi)) {
    const symPaths = [...(symMatch[2] || '').matchAll(/<path\b/gi)].length;
    if (symPaths > 120) {
      const symId = /\bid\s*=\s*["']([^"']+)["']/i.exec(symMatch[1] || '')?.[1] || 'symbol';
      pushError(HERO_VIZ_LINT_RULES.HERO_SHREDDED_PATH_PSEUDO_TEXT, svgRel, lineNumberAt(svgText, symMatch.index || 0),
        `<symbol id="${symId}"> contains ${symPaths} <path> elements (> 120 per-symbol ceiling).`);
    }
  }

  const svgBboxes = new Map();
  for (const mod of modules) {
    if (!isPlainObject(mod) || typeof mod.moduleId !== 'string') continue;
    const modId = mod.moduleId.trim();
    const gm = new RegExp(`<g\\b([^>]*\\bdata-module-id\\s*=\\s*["']${escapeRe(modId)}["'][^>]*)>`, 'i').exec(svgText);
    if (!gm) {
      pushError(HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING, svgRel, 1, `Module "${modId}" missing <g data-module-id="${modId}"> in "${svgRel}".`);
      continue;
    }
    const groupMarkup = extractBalancedGroupMarkup(svgText, gm.index);
    if (!hasCleanGeometricPrimitive(groupMarkup)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_CONTAINER_NOT_PRIMITIVE, svgRel, lineNumberAt(svgText, gm.index),
        `Module container "${modId}" lacks a clean geometric primitive (<rect>, <polygon>, <ellipse>, or <=12-segment <path>).`);
    }
    const rm = /<rect\b([^>]*)>/i.exec(groupMarkup);
    const rectBox = rm ? parseBboxTuple([
      /\bx\s*=\s*["'](-?[0-9.]+)["']/i.exec(rm[1])?.[1], /\by\s*=\s*["'](-?[0-9.]+)["']/i.exec(rm[1])?.[1],
      /\bwidth\s*=\s*["']([0-9.]+)["']/i.exec(rm[1])?.[1], /\bheight\s*=\s*["']([0-9.]+)["']/i.exec(rm[1])?.[1],
    ]) : null;
    const parsedAttrBbox = parseBboxTuple(/\bdata-bbox\s*=\s*["']([^"']+)["']/i.exec(gm[1])?.[1]);
    if (rectBox || parsedAttrBbox) svgBboxes.set(modId, rectBox || parsedAttrBbox);
  }

  const l3Open = /<g\b[^>]*\bid\s*=\s*["']layer_03_illustrations["'][^>]*>/i.exec(svgText);
  if (l3Open && modules.length >= 2) {
    const l3Markup = extractBalancedGroupMarkup(svgText, l3Open.index);
    if (!/<(?:rect|circle|ellipse|path|polygon|polyline|line|use)\b/i.test(l3Markup)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_HOLLOW_SCHEMATIC_DETAIL, svgRel, lineNumberAt(svgText, l3Open.index),
        'layer_03_illustrations is completely empty; Figure 1 must depict white-box operator micro-circuits or domain data glyphs rather than hollow name boxes.');
    }
  }
  if (/\b(?:TODO_FORMULA|PLACEHOLDER_FORMULA|DUMMY_OPERATOR)\b/i.test(svgText)) {
    pushError(HERO_VIZ_LINT_RULES.HERO_HOLLOW_SCHEMATIC_DETAIL, svgRel, 1, 'Forbidden placeholder formula/operator token detected inside Figure 1 SVG.');
  }

  const l2Open = /<g\b[^>]*\bid\s*=\s*["']layer_02_containers["'][^>]*>/i.exec(svgText);
  if (l2Open) {
    const l2Markup = extractBalancedGroupMarkup(svgText, l2Open.index);
    for (const cm of l2Markup.matchAll(/<g\b([^>]*\bclass\s*=\s*["'][^"']*\boverview-module\b[^"']*["'][^>]*)>/gi)) {
      if (!hasCleanGeometricPrimitive(extractBalancedGroupMarkup(l2Markup, cm.index))) {
        pushError(HERO_VIZ_LINT_RULES.HERO_CONTAINER_NOT_PRIMITIVE, svgRel, lineNumberAt(svgText, l2Open.index + cm.index),
          'An .overview-module group inside layer_02_containers lacks a clean geometric primitive container.');
      }
    }
  }

  for (const edge of edges) {
    if (!isPlainObject(edge) || typeof edge.edgeId !== 'string') continue;
    const eId = edge.edgeId.trim();
    const em = new RegExp(`<[a-zA-Z0-9]+\\b([^>]*\\bdata-edge-id\\s*=\\s*["']${escapeRe(eId)}["'][^>]*)>`, 'i').exec(svgText);
    if (!em) {
      pushError(HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING, svgRel, 1, `Edge "${eId}" missing data-edge-id="${eId}" in "${svgRel}".`);
      continue;
    }
    const dSrc = /\bdata-source\s*=\s*["']([^"']+)["']/i.exec(em[1])?.[1] || '';
    const dTgt = /\bdata-target\s*=\s*["']([^"']+)["']/i.exec(em[1])?.[1] || '';
    if (!dSrc || !dTgt || (edge.source && dSrc !== edge.source) || (edge.target && dTgt !== edge.target)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING, svgRel, lineNumberAt(svgText, em.index),
        `Edge "${eId}" must carry matching data-source="${edge.source || ''}" and data-target="${edge.target || ''}".`);
    }
  }

  const byZone = new Map();
  for (const mod of modules) {
    if (!isPlainObject(mod) || typeof mod.moduleId !== 'string') continue;
    const modId = mod.moduleId.trim();
    const bbox = parseBboxTuple(mod.bbox ?? mod.layoutBbox) || svgBboxes.get(modId);
    if (!bbox) continue;
    const zoneKey = String(mod.zoneId || 'default').trim() || 'default';
    const allowSet = new Set(Array.isArray(mod.allowOverlapWith) ? mod.allowOverlapWith.map(String) : []);
    if (!byZone.has(zoneKey)) byZone.set(zoneKey, []);
    byZone.get(zoneKey).push({ modId, bbox, allowSet });
  }
  for (const [zoneId, list] of byZone.entries()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        const ow = Math.min(a.bbox[0] + a.bbox[2], b.bbox[0] + b.bbox[2]) - Math.max(a.bbox[0], b.bbox[0]);
        const oh = Math.min(a.bbox[1] + a.bbox[3], b.bbox[1] + b.bbox[3]) - Math.max(a.bbox[1], b.bbox[1]);
        if (ow > 1 && oh > 1 && !(a.allowSet.has(b.modId) && b.allowSet.has(a.modId))) {
          pushError(HERO_VIZ_LINT_RULES.HERO_UNDECLARED_CONTAINER_COLLISION, svgRel, 1,
            `Undeclared sibling container AABB collision in zone "${zoneId}" between "${a.modId}" and "${b.modId}" (${ow.toFixed(1)}x${oh.toFixed(1)}).`);
        }
      }
    }
  }
}

function lintSingleHeroOverviewDir(rootAbs, overviewAbs, overviewRel, pushError) {
  const safeRoot = ensureSafeInsideRoot(rootAbs, overviewAbs);
  if (!safeRoot.ok) {
    pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, safeRoot.relPosix || overviewRel, 1, safeRoot.reason);
    return 0;
  }
  let checkedFiles = 0, blueprint = null, styleDna = null;
  const bpAbs = path.join(overviewAbs, 'blueprint', 'overview-blueprint.json');
  const bpRel = `${overviewRel}/blueprint/overview-blueprint.json`;
  const bpSt = safeLstat(bpAbs);
  if (!bpSt || bpSt.isSymbolicLink() || !bpSt.isFile() || bpSt.size === 0) {
    pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1, `Missing or symlinked "${bpRel}".`);
  } else {
    checkedFiles++;
    const bpRaw = fs.readFileSync(bpAbs, 'utf8');
    scanSecretsAndPersonalPaths(bpRaw, bpRel, pushError);
    try { blueprint = JSON.parse(bpRaw); } catch (err) {
      pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1, `Invalid JSON in "${bpRel}": ${err.message}`);
    }
    if (isPlainObject(blueprint)) {
      const hexHit = findHexColorInBlueprintValue(blueprint);
      if (hexHit) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1,
          `Substance × Style violation: hardcoded color "${hexHit.hex}" at "${hexHit.keyPath}" in overview-blueprint.json.`);
      }
      const canvas = isPlainObject(blueprint.canvas) ? blueprint.canvas : {};
      const wMm = Number(canvas.widthMm ?? canvas.width_mm), hMm = Number(canvas.heightMm ?? canvas.height_mm);
      if (!Number.isFinite(wMm) || !NATURE_WIDTH_TARGETS_MM.some((t) => Math.abs(wMm - t) <= 1.5) || !Number.isFinite(hMm) || hMm <= 0 || hMm > 170) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1,
          `Blueprint canvas (${wMm}mm x ${hMm}mm) must match Nature 89/120/183mm (±1.5mm) width and <=170mm height.`);
      }
      if (!Array.isArray(blueprint.modules) || blueprint.modules.length < 2) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1, 'overview-blueprint.json must declare at least 2 modules.');
      }
      if (!Array.isArray(blueprint.edges) || blueprint.edges.length < 1) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1, 'overview-blueprint.json must declare at least 1 directed edge.');
      }
      if (Array.isArray(blueprint.zoomCallouts)) {
        for (const zc of blueprint.zoomCallouts) {
          if (isPlainObject(zc) && (!Array.isArray(zc.substeps) || zc.substeps.length === 0) && (!Array.isArray(zc.operators) || zc.operators.length === 0)) {
            pushError(HERO_VIZ_LINT_RULES.HERO_HOLLOW_SCHEMATIC_DETAIL, bpRel, 1, `Zoom callout "${zc.calloutId || zc.panelId || 'zoom'}" lacks white-box substeps/operators.`);
          }
        }
      }
    } else if (blueprint !== null) {
      pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1, `"${bpRel}" root must be a JSON object.`);
      blueprint = null;
    }
  }

  const styleAbs = path.join(overviewAbs, 'blueprint', 'style-dna.json');
  const styleRel = `${overviewRel}/blueprint/style-dna.json`;
  const styleSt = safeLstat(styleAbs);
  if (!styleSt || styleSt.isSymbolicLink() || !styleSt.isFile() || styleSt.size === 0) {
    pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, styleRel, 1, `Missing or symlinked "${styleRel}".`);
  } else {
    checkedFiles++;
    const styleRaw = fs.readFileSync(styleAbs, 'utf8');
    scanSecretsAndPersonalPaths(styleRaw, styleRel, pushError);
    try { styleDna = JSON.parse(styleRaw); } catch (err) {
      pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, styleRel, 1, `Invalid JSON in "${styleRel}": ${err.message}`);
    }
    const preset = isPlainObject(styleDna) ? String(styleDna.stylePreset || styleDna.style_preset || '').trim() : '';
    if (!STYLE_PRESET_SET.has(preset)) {
      pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, styleRel, 1,
        `style-dna.json stylePreset "${preset}" is invalid (expected one of [${OVERVIEW_STYLE_PRESETS.join(', ')}]).`);
    }
  }

  const modules = Array.isArray(blueprint?.modules) ? blueprint.modules : [];
  const edges = Array.isArray(blueprint?.edges) ? blueprint.edges : [];
  if (modules.length > 0) {
    const modSet = new Set(modules.filter(isPlainObject).map((m) => String(m.moduleId || '').trim()).filter(Boolean));
    for (const e of edges) {
      if (!isPlainObject(e) || !e.edgeId || !modSet.has(String(e.source || '')) || !modSet.has(String(e.target || ''))) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, bpRel, 1,
          `Edge "${e?.edgeId || '<unnamed>'}" references undeclared source/target module (${e?.source} -> ${e?.target}).`);
      }
    }
    verifyModuleCodeAnchors(rootAbs, modules, bpRel, pushError);
  }

  const figId = String(blueprint?.figureId || 'fig1_method_overview').trim() || 'fig1_method_overview';
  const distinctPanels = new Set((Array.isArray(blueprint?.macroZones) ? blueprint.macroZones : [])
    .filter(isPlainObject).map((z) => String(z.panelId || '').trim()).filter(Boolean));
  const singlePanelIds = distinctPanels.size <= 1 ? new Set([figId]) : new Set();
  const forwardBaselineIssue = (sev, _baseRule, _fId, relFile, line, detail) => {
    if (sev === 'error') pushError(HERO_VIZ_LINT_RULES.HERO_INHERITED_NATURE_BASELINE, relFile, line, detail);
  };

  const svgAbs = path.join(overviewAbs, 'export', `${figId}.svg`), svgRel = `${overviewRel}/export/${figId}.svg`;
  const svgSt = safeLstat(svgAbs);
  if (!svgSt || svgSt.isSymbolicLink() || !svgSt.isFile() || svgSt.size === 0) {
    pushError(HERO_VIZ_LINT_RULES.HERO_SVG_SEMANTIC_LAYER_MISSING, svgRel, 1, `Missing or empty Hero Overview SVG "${svgRel}".`);
  } else {
    checkedFiles++;
    const svgRaw = lintSvgFile(svgAbs, svgRel, figId, 'nature', singlePanelIds, forwardBaselineIssue);
    scanSecretsAndPersonalPaths(svgRaw, svgRel, pushError);
    inspectHeroSvgAndCollisions(svgRaw, svgRel, modules, edges, pushError);
  }

  const pdfAbs = path.join(overviewAbs, 'export', `${figId}.pdf`), pdfRel = `${overviewRel}/export/${figId}.pdf`;
  const pdfSt = safeLstat(pdfAbs);
  if (!pdfSt || pdfSt.isSymbolicLink() || !pdfSt.isFile() || pdfSt.size === 0) {
    pushError(HERO_VIZ_LINT_RULES.HERO_INHERITED_NATURE_BASELINE, pdfRel, 1, `Missing or empty Hero Overview vector PDF "${pdfRel}".`);
  } else {
    checkedFiles++;
    lintPdfFile(pdfAbs, pdfRel, figId, forwardBaselineIssue);
  }

  const expDirAbs = path.join(overviewAbs, 'export');
  if (safeLstat(expDirAbs)?.isDirectory()) {
    for (const f of fs.readdirSync(expDirAbs)) {
      if (/\.drawio$/i.test(f)) {
        pushError(HERO_VIZ_LINT_RULES.HERO_DRAWIO_RETIRED_PURE_SVG, `${overviewRel}/export/${f}`, 1,
          `Draw.io artifact "${overviewRel}/export/${f}" is retired; Figure 1 uses pure 6-layer editable SVG as single source of truth.`);
      }
    }
  }

  const hasGrayPng = [path.join(overviewAbs, 'preview', `${figId}_gray.png`), path.join(overviewAbs, 'export', `${figId}_gray.png`)]
    .some((p) => { const st = safeLstat(p); return Boolean(st && !st.isSymbolicLink() && st.isFile() && st.size > 0); });
  if (!hasGrayPng) {
    pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_GRAY_OR_CAPTION_MANIFEST, `${overviewRel}/preview/${figId}_gray.png`, 1,
      `Missing mandatory grayscale verification image "preview/${figId}_gray.png".`);
  } else {
    checkedFiles++;
  }

  const manAbs = path.join(overviewAbs, 'export', 'overview-manifest.json'), manRel = `${overviewRel}/export/overview-manifest.json`;
  const manSt = safeLstat(manAbs);
  if (!manSt || manSt.isSymbolicLink() || !manSt.isFile() || manSt.size === 0) {
    pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_GRAY_OR_CAPTION_MANIFEST, manRel, 1, `Missing or empty "${manRel}".`);
  } else {
    checkedFiles++;
    const manRaw = fs.readFileSync(manAbs, 'utf8');
    scanSecretsAndPersonalPaths(manRaw, manRel, pushError);
    let manObj = null;
    try { manObj = JSON.parse(manRaw); } catch (err) {
      pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_GRAY_OR_CAPTION_MANIFEST, manRel, 1, `Invalid JSON in "${manRel}": ${err.message}`);
    }
    if (isPlainObject(manObj)) {
      const capObj = isPlainObject(manObj.caption) ? manObj.caption : manObj;
      const lead = String(manObj.boldLeadTitle || capObj.boldLeadTitle || capObj.leadSentence || '').trim();
      const disc = String(manObj.statisticsOrNotationDisclosure || capObj.statisticsOrNotationDisclosure || capObj.statisticsDisclosure || '').trim();
      const manStyle = String(manObj.stylePreset || manObj.overviewStyle || '').trim();
      const imgMode = String(manObj.imageMode || '').trim();
      const modIdx = manObj.moduleCodeIndex;
      if (!lead || !disc || !STYLE_PRESET_SET.has(manStyle) || !imgMode || !Array.isArray(modIdx) || modIdx.length < Math.max(1, modules.length)) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_GRAY_OR_CAPTION_MANIFEST, manRel, 1,
          `"${manRel}" requires boldLeadTitle, statisticsOrNotationDisclosure, valid stylePreset, imageMode, and moduleCodeIndex[] (>= ${modules.length}).`);
      } else if (HYPE_CAPTION_RE.test(lead) || HYPE_CAPTION_RE.test(disc) || HERO_EXTRA_HYPE_RE.test(lead) || HERO_EXTRA_HYPE_RE.test(disc)) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_GRAY_OR_CAPTION_MANIFEST, manRel, 1, `"${manRel}" caption contains forbidden subjective hype wording.`);
      }
    }
  }
  return checkedFiles;
}

export function runHeroVizCheck({ cwd = process.cwd(), topic = '', dir = '', strict = false } = {}) {
  let rootAbs = path.resolve(cwd || process.cwd());
  try { rootAbs = resolveCanonicalProjectRoot(rootAbs, pluginSlug()); } catch { /* keep rootAbs */ }
  const errors = [], warnings = [], targets = [];
  const pushError = (rule, file, line, detail) => errors.push({ severity: 'error', rule, file, path: file, line: line || 1, detail });

  if (dir && String(dir).trim()) {
    const cand = path.resolve(rootAbs, String(dir).trim());
    targets.push({ abs: cand, rel: path.relative(rootAbs, cand).replace(/\\/g, '/') || '.' });
  } else {
    const ovRoot = path.join(rootAbs, 'work', 'overview');
    const cleanTopic = String(topic || '').trim();
    if (cleanTopic) {
      targets.push({ abs: path.join(ovRoot, cleanTopic), rel: `work/overview/${cleanTopic}` });
    } else {
      const ovSt = safeLstat(ovRoot);
      if (ovSt && !ovSt.isSymbolicLink() && ovSt.isDirectory()) {
        for (const ent of fs.readdirSync(ovRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
          if (ent.isSymbolicLink()) pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, `work/overview/${ent.name}`, 1, 'Symlinked overview topic directory is forbidden.');
          else if (ent.isDirectory()) targets.push({ abs: path.join(ovRoot, ent.name), rel: `work/overview/${ent.name}` });
        }
      }
    }
  }

  let checkedFiles = 0;
  for (const t of targets) {
    if (!safeLstat(t.abs)) {
      if (Boolean(strict) || Boolean(topic) || Boolean(dir)) {
        pushError(HERO_VIZ_LINT_RULES.HERO_MISSING_OR_INVALID_BLUEPRINT, t.rel, 1, `Hero Overview directory "${t.rel}" does not exist on disk.`);
      }
      continue;
    }
    checkedFiles += lintSingleHeroOverviewDir(rootAbs, t.abs, t.rel, pushError);
  }
  const ok = errors.length === 0 && (!strict || warnings.length === 0);
  return {
    ok, strict: Boolean(strict), checkedTopics: targets.map((t) => path.basename(t.rel)), checkedFiles,
    errorCount: errors.length, warningCount: warnings.length, errors, warnings,
    summary: ok
      ? `HERO_VIZ_CHECK_OK: ${checkedFiles} file(s) passed 8 Hero Overview rules`
      : `HERO_VIZ_CHECK_FAILED: ${errors.length} error(s) across ${checkedFiles} file(s)`,
  };
}

export function lintWorkspaceHeroOverviews(canonicalRoot, { strict = false } = {}) {
  const rootAbs = path.resolve(canonicalRoot || process.cwd());
  const ovRoot = path.join(rootAbs, 'work', 'overview');
  const st = safeLstat(ovRoot);
  if (!st) return [];
  if (st.isSymbolicLink()) return [{ rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE', path: 'work/overview', detail: 'Symbolic link "work/overview" is forbidden.' }];
  if (!st.isDirectory()) return [];
  const violations = [];
  for (const ent of fs.readdirSync(ovRoot, { withFileTypes: true })) {
    if (ent.isSymbolicLink()) {
      violations.push({ rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE', path: `work/overview/${ent.name}`, detail: `Symbolic link "work/overview/${ent.name}" is forbidden.` });
      continue;
    }
    if (!ent.isDirectory()) continue;
    const expDir = path.join(ovRoot, ent.name, 'export'), bpDir = path.join(ovRoot, ent.name, 'blueprint');
    const hasArtifacts = (safeLstat(expDir)?.isDirectory() && fs.readdirSync(expDir).length > 0) ||
      (safeLstat(bpDir)?.isDirectory() && fs.readdirSync(bpDir).length > 0);
    if (!hasArtifacts && !strict) continue;
    for (const err of runHeroVizCheck({ cwd: rootAbs, topic: ent.name, strict }).errors) {
      violations.push({ rule: err.rule, path: err.file, line: err.line, detail: err.detail });
    }
  }
  return violations;
}

export function verifyIllustratorTurnArtifacts({ cwd, topic = '', status = 'READY_FOR_CRITIQUE' } = {}) {
  if (String(status || '').trim().toUpperCase() === 'BLOCKED') return { ok: true };
  const slug = pluginSlug(), rootAbs = path.resolve(cwd || process.cwd());
  const ovRoot = path.join(rootAbs, 'work', 'overview'), ovSt = safeLstat(ovRoot);
  if (!ovSt || ovSt.isSymbolicLink() || !ovSt.isDirectory()) {
    return { ok: false, detail: 'claimed HERO_VISUAL_STATUS ready, but "work/overview/" directory does not exist on disk' };
  }
  let candidates = topic && String(topic).trim()
    ? [String(topic).trim()]
    : fs.readdirSync(ovRoot, { withFileTypes: true }).filter((e) => !e.isSymbolicLink() && e.isDirectory()).map((e) => e.name);
  if (candidates.length === 0) {
    const proj = readProjectConfig(rootAbs, slug);
    if (proj.exists && !proj.corrupt && proj.project?.activeTopic) candidates = [String(proj.project.activeTopic)];
  }
  if (candidates.length === 0) {
    return { ok: false, detail: 'claimed HERO_VISUAL_STATUS ready, but no topic directory exists under "work/overview/<T>/" on disk' };
  }
  for (const tId of candidates) {
    const tDir = path.join(ovRoot, tId), expDir = path.join(tDir, 'export'), prevDir = path.join(tDir, 'preview');
    if (!safeLstat(expDir)?.isDirectory()) return { ok: false, detail: `HERO_MISSING_EXPORTS: missing "work/overview/${tId}/export/" directory on disk` };
    const expFiles = fs.readdirSync(expDir).filter((f) => safeLstat(path.join(expDir, f))?.size > 0);
    const prevFiles = safeLstat(prevDir)?.isDirectory() ? fs.readdirSync(prevDir).filter((f) => safeLstat(path.join(prevDir, f))?.size > 0) : [];
    if (![...expFiles, ...prevFiles].some((f) => /\.png$/i.test(f) && !/_gray\.png$/i.test(f))) {
      return { ok: false, detail: `HERO_MISSING_COLOR_PREVIEW: missing non-empty color .png preview under "work/overview/${tId}/preview/" or "export/"` };
    }
    const lintRes = runHeroVizCheck({ cwd: rootAbs, topic: tId, strict: true });
    if (!lintRes.ok) {
      const first = lintRes.errors[0] || lintRes.warnings[0];
      return { ok: false, detail: `hero-viz-check --strict failed (${first.rule} at ${first.file}:${first.line}): ${first.detail}` };
    }
  }
  return { ok: true, checkedTopics: candidates };
}

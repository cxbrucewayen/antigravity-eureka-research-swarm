/**
 * Eureka Research Swarm v3.0.0 — Zero-Dependency Scientific Figure Static Gate (`Eureka-Nature-Baseline`).
 * Layer-0/1 foundation purity invariant: imports ONLY `node:*` built-ins and `./lib-swarm-scope.mjs`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  FORBIDDEN_OBJECT_KEYS,
  isPlainObject,
  pluginSlug,
  readProjectConfig,
  resolveCanonicalProjectRoot,
} from './lib-swarm-scope.mjs';

export const VIZ_LINT_RULES = Object.freeze({
  PDF_TYPE3_FONT_DETECTED: 'PDF_TYPE3_FONT_DETECTED',
  SVG_NON_EDITABLE_OUTLINED_TEXT: 'SVG_NON_EDITABLE_OUTLINED_TEXT',
  SVG_UNSAFE_CONTENT: 'SVG_UNSAFE_CONTENT',
  IN_FIGURE_TITLE_FORBIDDEN: 'IN_FIGURE_TITLE_FORBIDDEN',
  PANEL_LABEL_VIOLATION: 'PANEL_LABEL_VIOLATION',
  CANVAS_DIMENSION_OUT_OF_RANGE: 'CANVAS_DIMENSION_OUT_OF_RANGE',
  DRAWIO_RESERVED_CELL_ID: 'DRAWIO_RESERVED_CELL_ID',
  DRAWIO_CHARTJUNK_OR_COMPRESSED: 'DRAWIO_CHARTJUNK_OR_COMPRESSED',
  FLOWCHART_RESERVED_FOR_HERO_OVERVIEW: 'FLOWCHART_RESERVED_FOR_HERO_OVERVIEW',
  FORBIDDEN_COLORMAP_OR_PERSONAL_PATH: 'FORBIDDEN_COLORMAP_OR_PERSONAL_PATH',
  BAR_AXIS_TRUNCATION_FORBIDDEN: 'BAR_AXIS_TRUNCATION_FORBIDDEN',
  AXIS_LABEL_GRAMMAR_WARNING: 'AXIS_LABEL_GRAMMAR_WARNING',
  MISSING_OR_INVALID_PANEL_CONTRACT: 'MISSING_OR_INVALID_PANEL_CONTRACT',
  MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW: 'MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW',
});

export const DRAWIO_RESERVED_JS_PROTOTYPE_IDS = Object.freeze([
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', '__proto__',
  'concat', 'constructor', 'hasOwnProperty', 'isPrototypeOf', 'length', 'name',
  'propertyIsEnumerable', 'prototype', 'toLocaleString', 'toString', 'valueOf',
]);

const RESERVED_CELL_ID_SET = new Set(DRAWIO_RESERVED_JS_PROTOTYPE_IDS);
const NATURE_PRESET_WIDTHS_MM = Object.freeze({ single: 89, '1.5col': 120, double: 183 });
const JUNK_FIGURE_NAME_RE = /(?:_v\d+|_final|_new|_backup|_old|_copy|_fixed|^tmp_|\s)/i;
const FORBIDDEN_COLORMAP_RE =
  /\b(?:cmap|colormap)\s*[:=]\s*['"]?(jet|rainbow|hsv|gist_rainbow|nipy_spectral|prism)\b|\bplt\.cm\.(jet|rainbow|hsv|gist_rainbow)\b/i;
export const HYPE_CAPTION_RE =
  /\b(?:showing\s+the\s+superiority|dramatically\s+better|vastly\s+superior|overwhelming\s+advantage|crush(?:es|ing)\s+all\s+baselines)\b/i;

// Dynamically assembled so self-scanners never match literal personal path strings in plugin/
export const HOST_PERSONAL_PATH_RE = new RegExp(
  [
    '[a-zA-Z]:(?:\\\\\\\\|\\\\|/)+(?:Us' + 'ers)(?:\\\\\\\\|\\\\|/)+[a-zA-Z0-9._-]+',
    '(?:^|[\\s"\'=(`])/(?:Us' + 'ers)/[a-zA-Z0-9._-]+/',
    '(?:^|[\\s"\'=(`])/(?:ho' + 'me)/[a-zA-Z0-9._-]+/',
    '[a-zA-Z]:(?:\\\\\\\\|\\\\|/)+(?:Pro' + 'gram\\s+Files(?:\\s*\\(x86\\))?)(?:\\\\\\\\|\\\\|/)+',
  ].join('|'),
  'm'
);

function safeLstat(p) {
  try { return fs.lstatSync(p); } catch { return null; }
}

function toRelPosix(rootAbs, targetAbs) {
  return path.relative(rootAbs, targetAbs).replace(/\\/g, '/') || '.';
}

export function lineNumberAt(text, index) {
  if (!text || index <= 0) return 1;
  let line = 1;
  for (let i = 0, end = Math.min(index, text.length); i < end; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

export function stripHtmlTags(raw) {
  return String(raw || '')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'").replace(/&amp;/gi, '&').replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function ensureSafeInsideRoot(rootAbs, candidateAbs) {
  const rel = path.relative(rootAbs, candidateAbs);
  if (rel === '') return { ok: true, relPosix: '.' };
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || rel.startsWith('../') || path.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel)) {
    return { ok: false, reason: 'Path resolves outside workspace root.' };
  }
  let cur = rootAbs;
  for (const seg of rel.split(/[\\/]+/).filter(Boolean)) {
    if (FORBIDDEN_OBJECT_KEYS.has(seg)) return { ok: false, reason: `Forbidden path segment "${seg}".` };
    cur = path.join(cur, seg);
    const st = safeLstat(cur);
    if (st && st.isSymbolicLink()) {
      const rp = toRelPosix(rootAbs, cur);
      return { ok: false, symlink: true, relPosix: rp, reason: `Symbolic link "${rp}" is forbidden.` };
    }
  }
  return { ok: true, relPosix: rel.replace(/\\/g, '/') };
}

export function parseLengthToMm(rawVal, rawUnit = 'pt') {
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = String(rawUnit || 'pt').trim().toLowerCase();
  if (u === 'mm') return num;
  if (u === 'cm') return num * 10;
  if (u === 'in') return num * 25.4;
  if (u === 'pt') return (num * 25.4) / 72;
  if (u === 'px' || u === '') return (num * 25.4) / 96;
  return null;
}

function checkPersonalPathAndColormap(text, relFile, figureId, pushIssue) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cm = FORBIDDEN_COLORMAP_RE.exec(line);
    if (cm) {
      pushIssue('error', VIZ_LINT_RULES.FORBIDDEN_COLORMAP_OR_PERSONAL_PATH, figureId, relFile, i + 1,
        `Forbidden rainbow/non-uniform colormap "${cm[1] || cm[2]}" detected; use perceptually uniform viridis/cividis or TwoSlopeNorm(0) RdBu_r.`);
    }
    if (HOST_PERSONAL_PATH_RE.test(line)) {
      pushIssue('error', VIZ_LINT_RULES.FORBIDDEN_COLORMAP_OR_PERSONAL_PATH, figureId, relFile, i + 1,
        'Hardcoded personal home or local program installation path detected; use portable workspace-relative paths or dynamic CLI discovery.');
    }
  }
}

export function lintPdfFile(absFile, relFile, figureId, pushIssue) {
  let buf;
  try { buf = fs.readFileSync(absFile); } catch (err) {
    pushIssue('error', VIZ_LINT_RULES.PDF_TYPE3_FONT_DETECTED, figureId, relFile, 1, `Unable to read PDF: ${err.message}`);
    return;
  }
  if (buf.length === 0) {
    pushIssue('error', VIZ_LINT_RULES.PDF_TYPE3_FONT_DETECTED, figureId, relFile, 1, 'Exported PDF file is empty (0 bytes).');
    return;
  }
  const latin = buf.toString('latin1');
  const type3Match = /\/Subtype\s*\/Type3(?![0-9A-Za-z])/.exec(latin);
  if (type3Match) {
    pushIssue('error', VIZ_LINT_RULES.PDF_TYPE3_FONT_DETECTED, figureId, relFile, lineNumberAt(latin, type3Match.index),
      'PDF embeds forbidden PostScript /Subtype /Type3 bitmap/procedural font; enforce pdf.fonttype = 42 and ps.fonttype = 42.');
  }
  const mb = /\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/.exec(latin);
  if (mb) {
    const wMm = ((Number(mb[3]) - Number(mb[1])) * 25.4) / 72;
    const hMm = ((Number(mb[4]) - Number(mb[2])) * 25.4) / 72;
    if (wMm > 192 || hMm > 175 || wMm < 15 || hMm < 10) {
      pushIssue('error', VIZ_LINT_RULES.CANVAS_DIMENSION_OUT_OF_RANGE, figureId, relFile, lineNumberAt(latin, mb.index),
        `PDF MediaBox (${wMm.toFixed(1)}mm x ${hMm.toFixed(1)}mm) violates Nature 1:1 physical print bounds (width <= 183mm, height <= 170mm).`);
    }
  }
}

export function lintSvgFile(absFile, relFile, figureId, style, singlePanelIds, pushIssue) {
  let raw = '';
  try { raw = fs.readFileSync(absFile, 'utf8'); } catch (err) {
    pushIssue('error', VIZ_LINT_RULES.SVG_NON_EDITABLE_OUTLINED_TEXT, figureId, relFile, 1, `Unable to read SVG: ${err.message}`);
    return '';
  }
  if (!raw.trim() || !/<svg[\s>]/i.test(raw)) {
    pushIssue('error', VIZ_LINT_RULES.SVG_NON_EDITABLE_OUTLINED_TEXT, figureId, relFile, 1, 'SVG file is empty or missing root <svg> element.');
    return raw;
  }
  checkPersonalPathAndColormap(raw, relFile, figureId, pushIssue);

  const withoutMeta = raw.replace(/<metadata[\s\S]*?<\/metadata>/gi, '');
  const scriptMatch = /<script[\s>]|javascript\s*:/i.exec(withoutMeta);
  if (scriptMatch) {
    pushIssue('error', VIZ_LINT_RULES.SVG_UNSAFE_CONTENT, figureId, relFile, lineNumberAt(withoutMeta, scriptMatch.index),
      'Unsafe <script> or javascript: URI detected inside SVG.');
  }
  const eventMatch = /\s+on[a-z]+\s*=\s*["']/i.exec(withoutMeta);
  if (eventMatch) {
    pushIssue('error', VIZ_LINT_RULES.SVG_UNSAFE_CONTENT, figureId, relFile, lineNumberAt(withoutMeta, eventMatch.index),
      `Unsafe inline DOM event attribute "${eventMatch[0].trim()}" detected inside SVG.`);
  }
  const extRefMatch = /(?:(?:xlink:)?href|src)\s*=\s*["']https?:\/\/|url\(\s*["']?https?:\/\/|@import\s+["']https?:\/\//i.exec(withoutMeta);
  if (extRefMatch) {
    pushIssue('error', VIZ_LINT_RULES.SVG_UNSAFE_CONTENT, figureId, relFile, lineNumberAt(withoutMeta, extRefMatch.index),
      'External http(s):// resource reference inside SVG is forbidden (violates zero-CDN offline reproducibility).');
  }
  if (/<feDropShadow[\s>]/i.test(withoutMeta)) {
    pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, 1,
      'SVG <feDropShadow> filter is forbidden by Eureka-Nature-Baseline (zero drop-shadow chartjunk).');
  }

  const svgTagMatch = /<svg\b([^>]*)>/i.exec(raw);
  if (svgTagMatch) {
    const attrs = svgTagMatch[1];
    if (!/\bviewBox\s*=\s*["'][^"']+["']/i.test(attrs)) {
      pushIssue('error', VIZ_LINT_RULES.SVG_NON_EDITABLE_OUTLINED_TEXT, figureId, relFile, 1, 'SVG root element is missing required viewBox attribute.');
    }
    const wAttr = /\bwidth\s*=\s*["']([0-9.]+)\s*(mm|cm|in|pt|px)?["']/i.exec(attrs);
    const hAttr = /\bheight\s*=\s*["']([0-9.]+)\s*(mm|cm|in|pt|px)?["']/i.exec(attrs);
    if (wAttr && hAttr && wAttr[2] && hAttr[2] && wAttr[2].toLowerCase() !== 'px') {
      const wMm = parseLengthToMm(wAttr[1], wAttr[2]);
      const hMm = parseLengthToMm(hAttr[1], hAttr[2]);
      if (wMm !== null && hMm !== null && (wMm > 192 || hMm > 175)) {
        pushIssue('error', VIZ_LINT_RULES.CANVAS_DIMENSION_OUT_OF_RANGE, figureId, relFile, 1,
          `SVG physical dimensions (${wMm.toFixed(1)}mm x ${hMm.toFixed(1)}mm) exceed Nature double-column ceiling (183mm x 170mm).`);
      }
    }
  }

  const textMatches = [...raw.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/gi)];
  if (textMatches.length === 0) {
    pushIssue('error', VIZ_LINT_RULES.SVG_NON_EDITABLE_OUTLINED_TEXT, figureId, relFile, 1,
      'SVG contains zero editable <text> nodes (all labels outlined to dead <path> curves or missing; enforce svg.fonttype = "none").');
    return raw;
  }

  for (const tm of textMatches) {
    const attrs = tm[1] || '';
    const content = stripHtmlTags(tm[2] || '');
    if (!content) continue;
    const ln = lineNumberAt(raw, tm.index || 0);
    if (/^(?:Figure|Fig\.?)\s*\d+\s*[:.|—–-]/i.test(content) || /\b(?:id|class)\s*=\s*["'][^"']*figure[-_]?title/i.test(attrs)) {
      pushIssue('error', VIZ_LINT_RULES.IN_FIGURE_TITLE_FORBIDDEN, figureId, relFile, ln,
        `In-figure title "${content.slice(0, 60)}" is forbidden; place titles exclusively in figure-manifest.json / LaTeX \\caption{}.`);
    }
    if (style === 'nature') {
      const isBold = /\bfont-weight\s*[:=]\s*["']?(?:bold|[6-9]00)/i.test(attrs);
      if (/^\([a-zA-Z]\)$/.test(content)) {
        pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, ln,
          `Parenthesized panel label "${content}" violates Eureka-Nature-Baseline (use 8pt bold upright lowercase a, b, c without parentheses).`);
      } else if (/^[A-D]$/.test(content) && (isBold || /\bpanel[-_]?label/i.test(attrs))) {
        pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, ln,
          `Uppercase panel label "${content}" violates Eureka-Nature-Baseline (use lowercase a, b, c).`);
      } else if (/^[a-d]$/.test(content) && isBold && /\bfont-style\s*[:=]\s*["']?italic/i.test(attrs)) {
        pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, ln,
          `Italic panel label "${content}" violates Eureka-Nature-Baseline (must be upright/roman bold).`);
      } else if (content === 'a' && singlePanelIds.has(figureId) && isBold) {
        pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, ln,
          `Single-panel figure "${figureId}" must NOT render a redundant panel label "a".`);
      }
    }
    if (/^(?:\+?1e[+-]?\d+|×10\^?[-+]?\d+)$/i.test(content)) {
      pushIssue('warning', VIZ_LINT_RULES.AXIS_LABEL_GRAMMAR_WARNING, figureId, relFile, ln,
        `Corner multiplier offset "${content}" detected; disable ScalarFormatter offset (useOffset=False) and fold scale into Quantity (unit).`);
    }
    if (/\b[A-Za-z]{3,}\s*\/\s*(?:ms|sec|min|Hz|kHz|MHz|GHz|KB|MB|GB|TB|%)\b/.test(content)) {
      pushIssue('warning', VIZ_LINT_RULES.AXIS_LABEL_GRAMMAR_WARNING, figureId, relFile, ln,
        `Slash ratio unit "${content}" detected; format axis label as Sentence case "Quantity (unit)".`);
    }
  }
  return raw;
}

export function lintDrawioFile(absFile, relFile, figureId, style, singlePanelIds, pushIssue) {
  let raw = '';
  try { raw = fs.readFileSync(absFile, 'utf8'); } catch (err) {
    pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, 1, `Unable to read Draw.io XML: ${err.message}`);
    return '';
  }
  checkPersonalPathAndColormap(raw, relFile, figureId, pushIssue);
  if (/\bcompressed\s*=\s*["']true["']/i.test(raw) || !/<mxGraphModel\b/i.test(raw)) {
    pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, 1,
      'Draw.io file uses compressed="true" or lacks plain-text <mxGraphModel>; uncompressed XML (compressed="false") is mandatory.');
    return raw;
  }

  for (const mb of raw.matchAll(/<mxGraphModel\b([^>]*)>([\s\S]*?)<\/mxGraphModel>/gi)) {
    const baseOffset = mb.index || 0;
    if (/\bshadow\s*=\s*["']1["']/i.test(mb[1] || '')) {
      pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, lineNumberAt(raw, baseOffset),
        'mxGraphModel shadow="1" is forbidden; enforce shadow="0".');
    }
    const commentMatch = /<!--[\s\S]*?-->/.exec(mb[2] || '');
    if (commentMatch) {
      pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, lineNumberAt(raw, baseOffset + commentMatch.index),
        'XML comments <!-- --> inside <mxGraphModel> are forbidden.');
    }
  }

  const seenIds = new Set();
  for (const cellMatch of raw.matchAll(/<(?:mxCell|UserObject|object)\b([^>]*)>/gi)) {
    const attrs = cellMatch[1] || '';
    const ln = lineNumberAt(raw, cellMatch.index || 0);
    const idMatch = /\bid\s*=\s*["']([^"']*)["']/i.exec(attrs);
    if (idMatch) {
      const cellId = idMatch[1].trim();
      if (RESERVED_CELL_ID_SET.has(cellId)) {
        pushIssue('error', VIZ_LINT_RULES.DRAWIO_RESERVED_CELL_ID, figureId, relFile, ln,
          `mxCell id="${cellId}" collides with JavaScript Array/Object.prototype and crashes Draw.io (d.setId is not a function). Rename to "node_${cellId}" or "op_${cellId}".`);
      }
      if (seenIds.has(cellId)) {
        pushIssue('error', VIZ_LINT_RULES.DRAWIO_RESERVED_CELL_ID, figureId, relFile, ln, `Duplicate mxCell id="${cellId}" detected in Draw.io XML.`);
      }
      seenIds.add(cellId);
    }

    const styleMatch = /\bstyle\s*=\s*["']([^"']*)["']/i.exec(attrs);
    if (styleMatch) {
      const st = styleMatch[1];
      if (/(?:^|;)\s*(?:shadow|sketch|glass)\s*=\s*1\b/i.test(st) || /(?:^|;)\s*gradientColor\s*=\s*(?!none\b|default\b)[#a-zA-Z0-9]+/i.test(st)) {
        pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, ln,
          `Chartjunk style (${st.slice(0, 70)}) detected; shadow=1, sketch=1, glass=1, and gradientColor are forbidden.`);
      }
      const fillM = /(?:^|;)\s*fillColor\s*=\s*(#[0-9a-fA-F]{6})\b/.exec(st);
      const strokeM = /(?:^|;)\s*strokeColor\s*=\s*(#[0-9a-fA-F]{6})\b/.exec(st);
      if (fillM && strokeM && strokeM[1].toUpperCase() === '#000000' && !['#FFFFFF', '#000000'].includes(fillM[1].toUpperCase())) {
        pushIssue('error', VIZ_LINT_RULES.DRAWIO_CHARTJUNK_OR_COMPRESSED, figureId, relFile, ln,
          `Pure #000000 border around pale-tinted module box (fillColor=${fillM[1]}) is forbidden; pair pale fill with darker same-hue stroke.`);
      }
    }

    const valMatch = /\bvalue\s*=\s*["']([^"']*)["']/i.exec(attrs);
    if (valMatch) {
      const cleanVal = stripHtmlTags(valMatch[1]);
      if (/^(?:Figure|Fig\.?)\s*\d+\s*[:.|—–-]/i.test(cleanVal)) {
        pushIssue('error', VIZ_LINT_RULES.IN_FIGURE_TITLE_FORBIDDEN, figureId, relFile, ln,
          `In-figure Draw.io title banner "${cleanVal.slice(0, 60)}" is forbidden.`);
      }
      if (style === 'nature') {
        if (/^\([a-zA-Z]\)$/.test(cleanVal)) {
          pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, ln,
            `Parenthesized Draw.io panel label "${cleanVal}" violates Eureka-Nature-Baseline (use lowercase a, b, c without parentheses).`);
        } else if (cleanVal === 'a' && singlePanelIds.has(figureId)) {
          pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, ln,
            `Single-panel Draw.io figure "${figureId}" must not carry panel label "a".`);
        }
      }
    }
  }
  return raw;
}

function lintPythonPlotScript(absFile, relFile, figureId, style, pushIssue) {
  let raw = '';
  try { raw = fs.readFileSync(absFile, 'utf8'); } catch { return ''; }
  checkPersonalPathAndColormap(raw, relFile, figureId, pushIssue);
  const lines = raw.split(/\r?\n/);
  const hasBarCall = /\b(?:\.bar|\.barh|plot_slices|plot_ablation)\s*\(/.test(raw);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const codeOnly = line.replace(/#.*$/, '');
    if (/\bsuptitle\s*\(/.test(codeOnly)) {
      pushIssue('error', VIZ_LINT_RULES.IN_FIGURE_TITLE_FORBIDDEN, figureId, relFile, i + 1,
        'fig.suptitle(...) is forbidden by Eureka-Nature-Baseline (no in-figure titles).');
    }
    if (/\b(?:set_title|plt\.title)\s*\(/.test(codeOnly) && !/#\s*facet[-_]condition[-_]ok\b/i.test(line)) {
      pushIssue('error', VIZ_LINT_RULES.IN_FIGURE_TITLE_FORBIDDEN, figureId, relFile, i + 1,
        'ax.set_title(...) / plt.title(...) is forbidden (only homogeneous small-multiples facet tags marked "# facet-condition-ok" are allowed).');
    }
    if (style === 'nature') {
      const lblCall = /\badd_panel_label\s*\([^,]+,\s*['"]([^'"]+)['"]/.exec(codeOnly);
      if (lblCall && (/^\([a-zA-Z]\)$/.test(lblCall[1].trim()) || /^[A-Z]$/.test(lblCall[1].trim()))) {
        pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figureId, relFile, i + 1,
          `Panel label "${lblCall[1]}" in Python script violates Eureka-Nature-Baseline (use lowercase "a", "b", "c").`);
      }
    }
    const figSizeM = /\bfigsize\s*=\s*\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*\)/.exec(codeOnly);
    if (figSizeM && (Number(figSizeM[1]) > 7.35 || Number(figSizeM[2]) > 6.75)) {
      pushIssue('error', VIZ_LINT_RULES.CANVAS_DIMENSION_OUT_OF_RANGE, figureId, relFile, i + 1,
        `Oversized figsize=(${figSizeM[1]}, ${figSizeM[2]}) inches exceeds Nature 183mm x 170mm (7.20in x 6.69in) 1:1 print ceiling.`);
    }
    if (hasBarCall) {
      const ylimM = /\b(?:set_ylim|ylim)\s*\(\s*(?:bottom\s*=\s*)?([1-9]\d*(?:\.\d+)?)/.exec(codeOnly);
      if (ylimM && Number(ylimM[1]) > 0) {
        pushIssue('error', VIZ_LINT_RULES.BAR_AXIS_TRUNCATION_FORBIDDEN, figureId, relFile, i + 1,
          `Truncated bar-chart baseline ylim bottom=${ylimM[1]} > 0 is forbidden (bar Y-axis must start at 0).`);
      }
    }
    const axisLblM = /\b(?:set_[xy]label|[xy]label\s*=)\s*\(?\s*['"]([^'"]+)['"]/.exec(codeOnly);
    if (axisLblM) {
      const lbl = axisLblM[1].trim();
      if (/\b[A-Za-z]{3,}\s*\/\s*(?:ms|s|sec|min|h|Hz|kHz|MHz|GHz|KB|MB|GB|TB|%)\b/.test(lbl)) {
        pushIssue('warning', VIZ_LINT_RULES.AXIS_LABEL_GRAMMAR_WARNING, figureId, relFile, i + 1,
          `Axis label "${lbl}" uses slash unit notation; use Sentence case "Quantity (unit)".`);
      } else if (/^[A-Z][a-z]{2,}\s+[A-Z][a-z]{2,}/.test(lbl)) {
        pushIssue('warning', VIZ_LINT_RULES.AXIS_LABEL_GRAMMAR_WARNING, figureId, relFile, i + 1,
          `Axis label "${lbl}" uses Title Case; Eureka-Nature-Baseline requires Sentence case.`);
      }
    }
  }
  return raw;
}

function validatePanelContract(contractAbs, contractRel, style, pushIssue) {
  const singlePanelIds = new Set();
  const multiPanelMap = new Map();
  const scaleExceptions = [];
  const st = safeLstat(contractAbs);
  if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, '', contractRel, 1, `Missing or empty multi-panel figure contract "${contractRel}".`);
    return { ok: false, contract: null, singlePanelIds, multiPanelMap, scaleExceptions };
  }
  const raw = fs.readFileSync(contractAbs, 'utf8');
  checkPersonalPathAndColormap(raw, contractRel, '', pushIssue);
  let parsed;
  try { parsed = JSON.parse(raw); } catch (err) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, '', contractRel, 1, `Invalid JSON in "${contractRel}": ${err.message}`);
    return { ok: false, contract: null, singlePanelIds, multiPanelMap, scaleExceptions };
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.figures) || parsed.figures.length === 0) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, '', contractRel, 1, `"${contractRel}" must define a non-empty "figures" array.`);
    return { ok: false, contract: null, singlePanelIds, multiPanelMap, scaleExceptions };
  }

  const groupRef = new Map();
  for (const fig of parsed.figures) {
    const rawId = isPlainObject(fig) ? String(fig.figureId || fig.id || '').trim() : '';
    if (!rawId) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, '', contractRel, 1, 'Each figure entry in figure-contract.json requires a non-empty "figureId".');
      continue;
    }
    const figId = rawId;
    if (JUNK_FIGURE_NAME_RE.test(figId) || figId !== figId.toLowerCase()) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, figId, contractRel, 1,
        `figureId "${figId}" must be lowercase snake_case without spaces or *_final/*_vN junk suffixes.`);
    }
    if (/^(?:architecture|flowchart|diagram)$/i.test(String(fig.kind || '').trim())) {
      pushIssue('error', VIZ_LINT_RULES.FLOWCHART_RESERVED_FOR_HERO_OVERVIEW, figId, contractRel, 1,
        `Ordinary figure "${figId}" cannot declare architecture/flowchart kind; flowcharts are reserved exclusively for Figure 1 Hero Overview in work/overview/<T>/.`);
    }
    const canvasObj = isPlainObject(fig.canvas) ? fig.canvas : fig;
    const preset = String(canvasObj.preset || '').trim();
    const wMm = Number(canvasObj.widthMm ?? canvasObj.width_mm);
    const hMm = Number(canvasObj.heightMm ?? canvasObj.height_mm);
    if ((Number.isFinite(hMm) && (hMm > 170 || hMm <= 0)) || (Number.isFinite(wMm) && (wMm > 185 || wMm < 30))) {
      pushIssue('error', VIZ_LINT_RULES.CANVAS_DIMENSION_OUT_OF_RANGE, figId, contractRel, 1,
        `Contract canvas (${wMm}mm x ${hMm}mm) exceeds Nature bounds (89/120/183mm width, <= 170mm height).`);
    } else if (Object.hasOwn(NATURE_PRESET_WIDTHS_MM, preset) && Number.isFinite(wMm) && Math.abs(wMm - NATURE_PRESET_WIDTHS_MM[preset]) > 2) {
      pushIssue('error', VIZ_LINT_RULES.CANVAS_DIMENSION_OUT_OF_RANGE, figId, contractRel, 1,
        `Contract preset "${preset}" requires widthMm=${NATURE_PRESET_WIDTHS_MM[preset]}mm (±2mm), got ${wMm}mm.`);
    }

    const panels = Array.isArray(fig.panels) ? fig.panels : [];
    if (panels.length === 0) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, figId, contractRel, 1, `Figure "${figId}" in "${contractRel}" must declare at least one panel.`);
      continue;
    }
    if (panels.length === 1) singlePanelIds.add(figId);
    else multiPanelMap.set(figId, panels.map((p) => (typeof p === 'string' ? p : String(p?.panel_label?.text || p?.panel_id || '').trim())).filter(Boolean));

    for (const p of panels) {
      if (!isPlainObject(p)) continue;
      if (/^(?:architecture|flowchart|diagram)$/i.test(String(p.plot_type || p.kind || '').trim())) {
        pushIssue('error', VIZ_LINT_RULES.FLOWCHART_RESERVED_FOR_HERO_OVERVIEW, figId, contractRel, 1,
          `Panel "${figId}:${p.panel_id || ''}" cannot use flowchart/architecture plot_type; work/figures/ is strictly reserved for quantitative/statistical figures.`);
      }
      const lblText = String(p.panel_label?.text ?? '').trim();
      if (style === 'nature') {
        if (panels.length === 1 && lblText !== '') {
          pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figId, contractRel, 1, `Single-panel figure "${figId}" must have empty panel_label.text (got "${lblText}").`);
        } else if (panels.length >= 2 && !/^[a-z]$/.test(lblText)) {
          pushIssue('error', VIZ_LINT_RULES.PANEL_LABEL_VIOLATION, figId, contractRel, 1,
            `Multi-panel figure "${figId}" panel "${p.panel_id}" must use lowercase single-letter panel_label.text ("a", "b", ...), got "${lblText}".`);
        }
      }
      if (/bar|ablation|slice/i.test(String(p.plot_type || '')) && Array.isArray(p.y?.limits) && Number(p.y.limits[0]) > 0 && !p.scale_exception) {
        pushIssue('error', VIZ_LINT_RULES.BAR_AXIS_TRUNCATION_FORBIDDEN, figId, contractRel, 1,
          `Panel "${p.panel_id}" (${p.plot_type}) truncates Y-axis at ${p.y.limits[0]} > 0 without scale_exception.`);
      }
      const grp = typeof p.comparison_group === 'string' ? p.comparison_group.trim() : '';
      if (!grp) continue;
      const excReason = isPlainObject(p.scale_exception) ? String(p.scale_exception.reason || '').trim() : String(p.scale_exception || '').trim();
      if (excReason) {
        scaleExceptions.push({ figureId: figId, panelId: String(p.panel_id || ''), reason: excReason });
        continue;
      }
      const sig = JSON.stringify({
        yQuantity: p.y?.quantity ?? null, yUnit: p.y?.unit ?? null, yTransform: p.y?.transform ?? null, yLimits: p.y?.limits ?? null,
        categoryOrder: p.category_order ?? null, encoding: p.encoding ?? null,
        statsSummary: p.statistics?.summary ?? null, statsInterval: p.statistics?.interval ?? null, statsN: p.statistics?.n ?? null,
      });
      if (!groupRef.has(grp)) groupRef.set(grp, { figureId: figId, panelId: p.panel_id, sig });
      else if (groupRef.get(grp).sig !== sig) {
        const ref = groupRef.get(grp);
        pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, figId, contractRel, 1,
          `comparison_group "${grp}" mismatch between panel "${ref.figureId}:${ref.panelId}" and "${figId}:${p.panel_id}" (quantity/unit/transform/limits/category_order/encoding/statistics must match 100%, or declare scale_exception).`);
      }
    }
  }
  return { ok: true, contract: parsed, singlePanelIds, multiPanelMap, scaleExceptions };
}

function validateManifestAndGrayPreviews({
  rootAbs, targetAbs, manifestAbs, manifestRel, exportedStems, multiPanelMap, scaleExceptions, figTextAccumulator, pushIssue,
}) {
  const st = safeLstat(manifestAbs);
  if (!st || st.isSymbolicLink() || !st.isFile() || st.size === 0) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, '', manifestRel, 1, `Missing or empty Nature caption manifest "${manifestRel}".`);
    return;
  }
  const raw = fs.readFileSync(manifestAbs, 'utf8');
  checkPersonalPathAndColormap(raw, manifestRel, '', pushIssue);
  let parsed;
  try { parsed = JSON.parse(raw); } catch (err) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, '', manifestRel, 1, `Invalid JSON in "${manifestRel}": ${err.message}`);
    return;
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.figures) || parsed.figures.length === 0) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, '', manifestRel, 1, `"${manifestRel}" must contain a non-empty "figures" array.`);
    return;
  }

  const manifestById = new Map();
  for (const entry of parsed.figures) {
    const figId = isPlainObject(entry) ? String(entry.figureId || entry.id || '').trim() : '';
    if (!figId) continue;
    manifestById.set(figId, entry);
    if (/^(?:architecture|flowchart|diagram)$/i.test(String(entry.kind || '').trim())) {
      pushIssue('error', VIZ_LINT_RULES.FLOWCHART_RESERVED_FOR_HERO_OVERVIEW, figId, manifestRel, 1,
        `Manifest figure "${figId}" declares forbidden "${entry.kind}" kind; work/figures/ is strictly reserved for quantitative/statistical plots (Figure 1 overview lives in work/overview/<T>/).`);
    }
    const cap = isPlainObject(entry.caption) ? entry.caption : null;
    const lead = String(cap?.boldLeadTitle || cap?.title || '').trim();
    const stats = String(cap?.statisticsDisclosure || cap?.stats || '').trim();
    const plain = String(cap?.plainText || cap?.panels_and_keys || '').trim();
    const combinedCap = `${lead} ${stats} ${plain}`;

    if (!cap || !lead || (!plain && !String(cap.latex || '').trim())) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Manifest caption for "${figId}" is missing required Nature 3-part fields (boldLeadTitle + plainText/latex).`);
    }
    if (!stats) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Manifest caption for "${figId}" is missing required statisticsDisclosure (sample/seed size n and error definition).`);
    } else if (String(entry.kind || '').toLowerCase() === 'quantitative' && !/\bn\s*=|\bseeds?\b|\bruns?\b|\bsingle[- ]run\b/i.test(stats)) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Quantitative figure "${figId}" statisticsDisclosure must state sample/seed count n (e.g. "n = 5 independent random seeds") and error definition.`);
    }
    if (HYPE_CAPTION_RE.test(combinedCap)) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Caption for "${figId}" contains promotional hype wording; Nature captions must remain declarative and objective.`);
    }
    if (multiPanelMap.has(figId) && Array.isArray(cap?.panelDescriptions) && cap.panelDescriptions.length < multiPanelMap.get(figId).length) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Multi-panel figure "${figId}" caption must describe all panels (${multiPanelMap.get(figId).join(', ')}) in panelDescriptions.`);
    } else if (multiPanelMap.has(figId) && !Array.isArray(cap?.panelDescriptions) && !plain) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Multi-panel figure "${figId}" caption must describe all panels (${multiPanelMap.get(figId).join(', ')}).`);
    }

    const explicitGray = isPlainObject(entry.files) && entry.files.grayPng ? path.resolve(rootAbs, String(entry.files.grayPng)) : '';
    const candidates = [
      explicitGray,
      path.join(targetAbs, 'preview', `${figId}_gray.png`),
      path.join(targetAbs, 'export', `${figId}_gray.png`),
    ].filter(Boolean);
    const hasValidGray = candidates.some((cand) => {
      if (!ensureSafeInsideRoot(rootAbs, cand).ok) return false;
      const gst = safeLstat(cand);
      return Boolean(gst && !gst.isSymbolicLink() && gst.isFile() && gst.size > 0);
    });
    if (!hasValidGray) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, figId, manifestRel, 1,
        `Missing non-empty ITU-R BT.709 grayscale verification preview "${figId}_gray.png" in preview/.`);
    }
  }

  for (const stem of exportedStems) {
    if (!manifestById.has(stem)) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, stem, manifestRel, 1, `Exported figure "${stem}" is not documented in "${manifestRel}".`);
    }
  }
  for (const se of scaleExceptions) {
    const cap = manifestById.get(se.figureId)?.caption || {};
    const discRe = /\b(?:different\s+[xy]?[- ]?scales?|zoomed|normalized\s+per\s+panel|free\s+scale|scale\s+exception)\b/i;
    const hasCapDisc = Boolean(String(cap.scaleExceptionDisclosure || '').trim()) ||
      discRe.test(`${cap.plainText || cap.panels_and_keys || ''} ${cap.statisticsDisclosure || cap.stats || ''}`);
    const hasInFigDisc = /\b(?:different\s+[xy]?[- ]?scales?|zoomed|normalized\s+per\s+panel|scale)\b/i.test(figTextAccumulator.get(se.figureId) || '');
    if (!hasCapDisc || !hasInFigDisc) {
      pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, se.figureId, manifestRel, 1,
        `Panel "${se.figureId}:${se.panelId}" declares scale_exception ("${se.reason}") without mandatory dual disclosure in BOTH the figure artwork/source and figure-manifest.json.`);
    }
  }
}

function buildVizResult({ normStyle, boolStrict, targetRel, resolvedTopic, checkedFigures, checkedFileCount, errors, warnings, code = '' }) {
  const ok = errors.length === 0 && (!boolStrict || warnings.length === 0);
  const summary = ok
    ? `VIZ_CHECK_OK: ${checkedFigures.length} figure bundle(s) passed Eureka-Nature-Baseline static audit (0 Type-3 fonts, 0 in-figure titles, editable SVG text, valid contract & manifest).`
    : `VIZ_CHECK_FAILED: ${errors.length} error(s) and ${warnings.length} warning(s) detected in "${targetRel}".`;
  return {
    ok, ...(code ? { code } : {}), style: normStyle, strict: boolStrict, targetDir: targetRel, topicId: resolvedTopic,
    checkedFigures, checkedFileCount, errorCount: errors.length, warningCount: warnings.length, errors, warnings, summary,
  };
}

export function runVizCheck({ cwd = process.cwd(), topic = '', dir = '', strict = false, style = 'nature' } = {}) {
  const slug = pluginSlug();
  const rootAbs = path.resolve(cwd);
  const normStyle = String(style || 'nature').trim().toLowerCase() || 'nature';
  const boolStrict = Boolean(strict);
  const errors = [];
  const warnings = [];
  const pushIssue = (severity, rule, figureId, file, line, detail) => {
    (severity === 'error' ? errors : warnings).push({ rule, severity, figureId: figureId || '', file, line: line || 1, detail });
  };

  let resolvedTopic = String(topic || '').trim();
  let targetAbs = '';
  if (dir && String(dir).trim()) {
    targetAbs = path.resolve(rootAbs, String(dir).trim());
    if (!resolvedTopic) {
      const m = /^work\/figures\/([^/]+)(?:\/|$)/.exec(toRelPosix(rootAbs, targetAbs));
      if (m) resolvedTopic = m[1];
    }
  } else {
    if (!resolvedTopic) resolvedTopic = readProjectConfig(rootAbs, slug).project?.activeTopic || 'T1';
    targetAbs = path.join(rootAbs, 'work', 'figures', resolvedTopic);
  }

  const safeTarget = ensureSafeInsideRoot(rootAbs, targetAbs);
  if (!safeTarget.ok) {
    pushIssue('error', VIZ_LINT_RULES.FORBIDDEN_COLORMAP_OR_PERSONAL_PATH, '', safeTarget.relPosix || String(dir || targetAbs), 1, safeTarget.reason);
    return buildVizResult({ normStyle, boolStrict, targetRel: safeTarget.relPosix || String(dir), resolvedTopic, checkedFigures: [], checkedFileCount: 0, errors, warnings, code: 'UNSAFE_TARGET_DIR' });
  }

  const targetRel = toRelPosix(rootAbs, targetAbs);
  const targetSt = safeLstat(targetAbs);
  if (!targetSt || !targetSt.isDirectory()) {
    pushIssue('error', VIZ_LINT_RULES.MISSING_OR_INVALID_PANEL_CONTRACT, '', targetRel, 1, `NO_FIGURES_DIR: Figure directory "${targetRel}" does not exist on disk.`);
    return buildVizResult({ normStyle, boolStrict, targetRel, resolvedTopic, checkedFigures: [], checkedFileCount: 0, errors, warnings, code: 'NO_FIGURES_DIR' });
  }

  const hasTopicSubstructure = ['contracts', 'export', 'src', 'preview'].some((s) => fs.existsSync(path.join(targetAbs, s))) || targetRel.startsWith('work/figures/');
  let singlePanelIds = new Set();
  let multiPanelMap = new Map();
  let scaleExceptions = [];
  let checkedFileCount = 0;

  if (hasTopicSubstructure) {
    const contractAbs = path.join(targetAbs, 'contracts', 'figure-contract.json');
    if (safeLstat(contractAbs)) checkedFileCount++;
    const cRes = validatePanelContract(contractAbs, toRelPosix(rootAbs, contractAbs), normStyle, pushIssue);
    singlePanelIds = cRes.singlePanelIds;
    multiPanelMap = cRes.multiPanelMap;
    scaleExceptions = cRes.scaleExceptions;
  }

  const checkedFiguresSet = new Set();
  const exportedStems = new Set();
  const figTextAccumulator = new Map();
  const appendFigText = (figId, txt) => {
    if (figId && txt) figTextAccumulator.set(figId, `${figTextAccumulator.get(figId) || ''}\n${txt}`);
  };

  const scanDirs = hasTopicSubstructure
    ? ['src', 'preview', 'export'].map((s) => path.join(targetAbs, s)).filter((d) => fs.existsSync(d))
    : [targetAbs];

  for (const dirPath of scanDirs) {
    const safeDir = ensureSafeInsideRoot(rootAbs, dirPath);
    if (!safeDir.ok) {
      pushIssue('error', VIZ_LINT_RULES.FORBIDDEN_COLORMAP_OR_PERSONAL_PATH, '', safeDir.relPosix || toRelPosix(rootAbs, dirPath), 1, safeDir.reason);
      continue;
    }
    const isExportDir = path.basename(dirPath) === 'export' || !hasTopicSubstructure;
    for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, ent.name);
      const rel = toRelPosix(rootAbs, full);
      if (ent.isSymbolicLink()) {
        pushIssue('error', VIZ_LINT_RULES.FORBIDDEN_COLORMAP_OR_PERSONAL_PATH, '', rel, 1, `Symbolic link "${rel}" is forbidden inside figures sandbox.`);
        continue;
      }
      if (!ent.isFile() || ent.name === 'figure-manifest.json' || ent.name === '.gitkeep') continue;
      checkedFileCount++;
      const ext = path.extname(ent.name).toLowerCase();
      const rawStem = path.basename(ent.name, ext).replace(/^plot_/, '').replace(/_gray$/, '');
      if (JUNK_FIGURE_NAME_RE.test(path.basename(ent.name, ext))) {
        pushIssue('error', VIZ_LINT_RULES.MISSING_CAPTION_MANIFEST_OR_GRAY_PREVIEW, rawStem, rel, 1,
          `Filename "${ent.name}" violates clean lowercase figure naming (no *_final, *_new, *_vN, or spaces).`);
      }
      if (['.pdf', '.svg', '.png', '.drawio', '.py'].includes(ext)) {
        checkedFiguresSet.add(rawStem);
        if (isExportDir && ['.pdf', '.svg', '.png', '.drawio'].includes(ext) && !ent.name.endsWith('_gray.png')) exportedStems.add(rawStem);
      }
      if (ext === '.pdf') lintPdfFile(full, rel, rawStem, pushIssue);
      else if (ext === '.svg') appendFigText(rawStem, lintSvgFile(full, rel, rawStem, normStyle, singlePanelIds, pushIssue));
      else if (ext === '.drawio') {
        pushIssue('error', VIZ_LINT_RULES.FLOWCHART_RESERVED_FOR_HERO_OVERVIEW, rawStem, rel, 1,
          `Draw.io file "${rel}" is retired and forbidden under work/figures/; ordinary figures must be quantitative/statistical plots and Figure 1 uses pure 6-layer editable SVG in work/overview/<T>/.`);
        appendFigText(rawStem, lintDrawioFile(full, rel, rawStem, normStyle, singlePanelIds, pushIssue));
      }
      else if (ext === '.py') appendFigText(rawStem, lintPythonPlotScript(full, rel, rawStem, normStyle, pushIssue));
    }
  }

  if (hasTopicSubstructure) {
    const manifestAbs = path.join(targetAbs, 'export', 'figure-manifest.json');
    if (safeLstat(manifestAbs)) checkedFileCount++;
    validateManifestAndGrayPreviews({
      rootAbs, targetAbs, manifestAbs, manifestRel: toRelPosix(rootAbs, manifestAbs),
      exportedStems, multiPanelMap, scaleExceptions, figTextAccumulator, pushIssue,
    });
  }

  return buildVizResult({
    normStyle, boolStrict, targetRel, resolvedTopic,
    checkedFigures: [...checkedFiguresSet].sort(), checkedFileCount, errors, warnings,
  });
}

export function lintWorkspaceFigures(canonicalRoot, { strict = false } = {}) {
  const rootAbs = path.resolve(canonicalRoot || process.cwd());
  const figuresRoot = path.join(rootAbs, 'work', 'figures');
  const rootSt = safeLstat(figuresRoot);
  if (!rootSt) return [];
  if (rootSt.isSymbolicLink()) return [{ rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE', path: 'work/figures', detail: 'Symbolic link "work/figures" is forbidden.' }];
  if (!rootSt.isDirectory()) return [];

  const violations = [];
  for (const tEnt of fs.readdirSync(figuresRoot, { withFileTypes: true })) {
    const relTopic = `work/figures/${tEnt.name}`;
    if (tEnt.isSymbolicLink()) {
      violations.push({ rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE', path: relTopic, detail: `Symbolic link "${relTopic}" is forbidden.` });
      continue;
    }
    if (!tEnt.isDirectory()) continue;
    const exportDir = path.join(figuresRoot, tEnt.name, 'export');
    const expSt = safeLstat(exportDir);
    if (expSt && expSt.isSymbolicLink()) {
      violations.push({ rule: 'SYMLINK_FORBIDDEN_IN_WORKSPACE', path: `${relTopic}/export`, detail: `Symbolic link "${relTopic}/export" is forbidden.` });
      continue;
    }
    if (!expSt || !expSt.isDirectory() || !fs.readdirSync(exportDir).some((n) => n !== '.gitkeep')) continue;

    const res = runVizCheck({ cwd: rootAbs, topic: tEnt.name, strict });
    for (const err of res.errors) violations.push({ rule: err.rule, path: err.file, line: err.line, detail: err.detail });
    if (strict) {
      for (const warn of res.warnings) violations.push({ rule: warn.rule, path: warn.file, line: warn.line, detail: warn.detail });
    }
  }
  return violations;
}

export function verifyVisualizerTurnArtifacts({ cwd, topic = '', status = 'READY_FOR_CRITIQUE' } = {}) {
  if (String(status || '').trim().toUpperCase() === 'BLOCKED') return { ok: true };
  let rootAbs = path.resolve(cwd || process.cwd());
  try { rootAbs = resolveCanonicalProjectRoot(rootAbs); } catch { /* use resolved cwd */ }

  const figuresRoot = path.join(rootAbs, 'work', 'figures');
  const candidates = [];
  if (topic && String(topic).trim()) {
    candidates.push(String(topic).trim());
  } else {
    const proj = readProjectConfig(rootAbs);
    if (proj.project?.activeTopic && fs.existsSync(path.join(figuresRoot, proj.project.activeTopic))) candidates.push(proj.project.activeTopic);
    if (fs.existsSync(figuresRoot) && safeLstat(figuresRoot)?.isDirectory()) {
      for (const d of fs.readdirSync(figuresRoot, { withFileTypes: true })) {
        if (d.isDirectory() && !candidates.includes(d.name)) candidates.push(d.name);
      }
    }
  }
  if (candidates.length === 0) {
    return {
      ok: false,
      detail: 'claimed VISUAL_STATUS ready, but no topic directory exists under "work/figures/<T>/" on disk — write contracts/figure-contract.json and export vector figures first',
    };
  }

  for (const tId of candidates) {
    const tDir = path.join(figuresRoot, tId);
    if (!safeLstat(path.join(tDir, 'contracts', 'figure-contract.json'))?.isFile()) {
      return { ok: false, detail: `MISSING_OR_INVALID_PANEL_CONTRACT: missing "work/figures/${tId}/contracts/figure-contract.json" on disk` };
    }
    const exportDir = path.join(tDir, 'export');
    if (!safeLstat(exportDir)?.isDirectory()) {
      return { ok: false, detail: `MISSING_EXPORTED_FIGURES: missing "work/figures/${tId}/export/" directory on disk` };
    }
    const expFiles = fs.readdirSync(exportDir).filter((f) => safeLstat(path.join(exportDir, f))?.size > 0);
    const previewDir = path.join(tDir, 'preview');
    const previewFiles = safeLstat(previewDir)?.isDirectory()
      ? fs.readdirSync(previewDir).filter((f) => safeLstat(path.join(previewDir, f))?.size > 0)
      : [];
    const hasVector = expFiles.some((f) => /\.(?:pdf|svg)$/i.test(f));
    const hasColorPng = [...expFiles, ...previewFiles].some((f) => /\.png$/i.test(f) && !/_gray\.png$/i.test(f));
    if (!hasVector || !hasColorPng) {
      return { ok: false, detail: `MISSING_EXPORTED_FIGURES: "work/figures/${tId}/export/" must contain at least one non-empty vector (.pdf or .svg) and companion color .png` };
    }
    const lintRes = runVizCheck({ cwd: rootAbs, topic: tId, strict: true });
    if (!lintRes.ok) {
      const first = lintRes.errors[0] || lintRes.warnings[0];
      return { ok: false, detail: `viz-check --strict failed (${first.rule} at ${first.file}:${first.line}): ${first.detail}` };
    }
  }
  return { ok: true, checkedTopics: candidates };
}

export function verifyArtCriticTurnArtifacts({ cwd, topic = '', verdict = 'PASS', turnStartMs = 0 } = {}) {
  const rootAbs = path.resolve(cwd || process.cwd());
  const vrDir = path.join(rootAbs, 'work', 'visual-reviews');
  const vrSt = safeLstat(vrDir);
  if (!vrSt || vrSt.isSymbolicLink() || !vrSt.isDirectory()) {
    return { ok: false, detail: 'declared ART_VERDICT in text, but "work/visual-reviews/" directory does not exist (or is a symlink) on disk' };
  }
  const cleanTopic = String(topic || '').trim();
  const minMtime = Number(turnStartMs) > 0 ? Number(turnStartMs) - 50 : 0;
  const reports = [];
  for (const ent of fs.readdirSync(vrDir, { withFileTypes: true })) {
    if (ent.isSymbolicLink() || !ent.isFile() || !/\.md$/i.test(ent.name)) continue;
    if (cleanTopic && !ent.name.toLowerCase().startsWith(`${cleanTopic.toLowerCase()}-`)) continue;
    const full = path.join(vrDir, ent.name);
    const st = safeLstat(full);
    if (!st || st.size === 0 || (minMtime > 0 && st.mtimeMs < minMtime)) continue;
    reports.push({ name: ent.name, full, rel: `work/visual-reviews/${ent.name}`, mtimeMs: st.mtimeMs });
  }
  if (reports.length === 0) {
    return {
      ok: false,
      detail: minMtime > 0
        ? 'declared ART_VERDICT in text, but no newly written non-empty blind critique .md file was saved under "work/visual-reviews/" during this turn'
        : 'declared ART_VERDICT in text, but no non-empty blind critique .md file exists under "work/visual-reviews/" on disk',
    };
  }
  reports.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const latest = reports[0];
  const content = fs.readFileSync(latest.full, 'utf8');
  if (!content.trim()) return { ok: false, detail: `visual critique report "${latest.rel}" is whitespace-only` };
  const lineCount = content.replace(/\r?\n$/, '').split(/\r?\n/).length;
  if (lineCount > 25) {
    return { ok: false, detail: `visual critique report "${latest.rel}" has ${lineCount} lines (must stay strictly <= 25 lines with zero filler)` };
  }
  if (!/(?:_gray\.png|\bgrayscale\b|\bB&W\b|灰度|黑白)/i.test(content)) {
    return { ok: false, detail: `visual critique report "${latest.rel}" must explicitly document both color .png and *_gray.png grayscale legibility checks` };
  }
  const normVerdict = String(verdict || '').trim().toUpperCase();
  if (normVerdict.startsWith('REVISE_') && !/(?:\bRule\s*#?\s*(?:1[0-6]|[1-9])\b|规则\s*#?\s*(?:1[0-6]|[1-9])\b)/i.test(content)) {
    return { ok: false, detail: `visual critique report "${latest.rel}" issuing ${normVerdict} must cite concrete Eureka-Nature-Baseline rule numbers (Rule #1..#16) and element-level fixes` };
  }
  if (/\[ADVISORY_AFTER_3_STRIKES\]/i.test(content)) {
    const inferredTopic = cleanTopic || (/^([A-Za-z0-9_-]+?)-(?:round|strike)-/i.exec(latest.name)?.[1] ?? '');
    if (inferredTopic && fs.existsSync(path.join(rootAbs, 'work', 'figures', inferredTopic))) {
      const hardGate = runVizCheck({ cwd: rootAbs, topic: inferredTopic, strict: true });
      if (!hardGate.ok) {
        return {
          ok: false,
          detail: `[ADVISORY_AFTER_3_STRIKES] is only permitted when viz-check --strict passes 100%, but "${inferredTopic}" still has hard static errors (${hardGate.errors[0]?.rule || hardGate.warnings[0]?.rule})`,
        };
      }
    }
  }
  return { ok: true, reportPath: latest.rel, lineCount };
}

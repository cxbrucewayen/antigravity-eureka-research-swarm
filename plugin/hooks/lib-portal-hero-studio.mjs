/**
 * Eureka Research Swarm v3.1.0 — Layer 1.5 Hero Overview Interactive Studio (Collector, SVG Sanitizer & Client Studio).
 *
 * Architectural guarantees (High Cohesion, Low Coupling, Zero Circular Dependencies):
 *   1. Imports ONLY `node:*` and `./lib-swarm-scope.mjs`.
 *   2. Independent 1.5 MiB (`MAX_HERO_STUDIO_BYTES`) budget (`384 KB` single raster cap) isolated from Layer 3's 2 MiB figure budget.
 *   3. Strictly read-only & symlink-safe (`fs.lstatSync`); never accesses `${stateRoot}/secrets/image-provider.json`.
 *   4. Sanitizes `fig1_method_overview.svg` via an explicit SVG tag/attribute allowlist into canonical XML (`sanitizedSvg`)
 *      and a structured JSON tree (`svgTree`) mounted via `document.createElementNS` (zero `.innerHTML`, zero XSS).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { FORBIDDEN_OBJECT_KEYS, isPlainObject } from './lib-swarm-scope.mjs';

export const MAX_HERO_STUDIO_BYTES = Math.floor(1.5 * 1024 * 1024);
export const MAX_HERO_INLINE_ASSET_BYTES = 384 * 1024;
export const MAX_CODE_EXCERPT_LINES = 28;

export const HERO_SEMANTIC_LAYERS = Object.freeze([
  Object.freeze({ id: 'layer_01_zones', shortEn: 'Zones', shortZh: '分区底衬' }),
  Object.freeze({ id: 'layer_02_containers', shortEn: 'Containers', shortZh: '模块容器' }),
  Object.freeze({ id: 'layer_03_illustrations', shortEn: 'Illustrations', shortZh: '语义微图' }),
  Object.freeze({ id: 'layer_04_connectors', shortEn: 'Connectors', shortZh: '数据流连线' }),
  Object.freeze({ id: 'layer_05_typography_and_math', shortEn: 'Math & Type', shortZh: '公式与字标' }),
  Object.freeze({ id: 'layer_06_panel_annotations', shortEn: 'Annotations', shortZh: '子图题注' }),
]);

export const HERO_STYLE_PRESETS = Object.freeze([
  'nature-gigapath', 'clean-swimlane-3d', 'systems-layered-stack',
  'agentic-code-loop', 'contrast-teaser-route', 'algebraic-matrix-duality',
]);

const PERSONAL_PATH_RE = new RegExp('(?:[A-Za-z]:[\\\\/]+(?:Users|Program\\s*Files(?:\\s*\\(x86\\))?)|\\/(?:Users|home))[\\\\/]+(?:<user>|[A-Za-z0-9._\\- ]+)', 'gi');
const SECRET_TOKEN_RE = /\b(?:(?:sk|rk)-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,}|ghp_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g;
const SECRET_KV_RE = /((?:api[_-]?key|secret[_-]?key|access[_-]?token|auth[_-]?token|bearer|authorization|password)\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s'",;)}\]]+)/gi;
const FORBIDDEN_SVG_SUBTREE_TAGS = 'script foreignobject iframe object embed applet audio video canvas form input button textarea select meta link base animate animatemotion animatetransform set'.split(' ');

const CANONICAL_SVG_TAGS = new Map(
  'svg g defs linearGradient radialGradient stop clipPath mask pattern marker symbol use rect circle ellipse line polyline polygon path text tspan title desc image style'
    .split(' ').map((t) => [t.toLowerCase(), t])
);
const CANONICAL_SVG_ATTRS = new Map(
  'id class style xmlns viewBox preserveAspectRatio width height x y x1 y1 x2 y2 cx cy r rx ry dx dy d points transform fill fill-opacity fill-rule stroke stroke-width stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity opacity font-family font-size font-weight font-style text-anchor dominant-baseline alignment-baseline letter-spacing marker-start marker-mid marker-end markerWidth markerHeight markerUnits refX refY orient clip-path clipPathUnits mask filter offset stop-color stop-opacity gradientUnits gradientTransform patternUnits patternTransform href role tabindex aria-label aria-hidden'
    .split(' ').map((a) => [a.toLowerCase(), a])
);
CANONICAL_SVG_ATTRS.set('xlink:href', 'href');

const GEOMETRY_ATTR_SET = new Set(['d', 'points', 'viewBox', 'transform', 'gradientTransform', 'patternTransform', 'preserveAspectRatio']);
const URL_BEARING_ATTR_SET = new Set(['fill', 'stroke', 'clip-path', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end']);

function safeLstat(targetPath) {
  try { return fs.lstatSync(targetPath); } catch { return null; }
}

function isInsideRoot(canonicalRoot, targetPath) {
  const rel = path.relative(canonicalRoot, targetPath);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function scrubHeroString(raw, { maxLen = 600, redactTextFn = null, preserveNewlines = false } = {}) {
  if (raw === null || raw === undefined) return '';
  let s = String(raw).replace(PERSONAL_PATH_RE, '<workspace>').replace(SECRET_TOKEN_RE, '[REDACTED_KEY]').replace(SECRET_KV_RE, '$1[REDACTED]');
  if (!preserveNewlines) s = s.replace(/\s+/g, ' ').trim();
  if (typeof redactTextFn === 'function') s = redactTextFn(s, maxLen);
  return maxLen > 0 && s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function decodeBasicXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => { const cp = Number.parseInt(hex, 16); return Number.isFinite(cp) && cp >= 32 ? String.fromCodePoint(cp) : ''; })
    .replace(/&#(\d+);/g, (_, dec) => { const cp = Number.parseInt(dec, 10); return Number.isFinite(cp) && cp >= 32 ? String.fromCodePoint(cp) : ''; })
    .replace(/&amp;/g, '&');
}

function escapeXmlText(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeXmlAttr(str) {
  return escapeXmlText(str).replace(/"/g, '&quot;');
}

function sanitizeInlineSvgStyleValue(styleRaw) {
  let s = String(styleRaw || '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (/(?:expression\s*\(|javascript\s*:|vbscript\s*:|data\s*:\s*text\/|-moz-binding|behavior\s*:|@import)/i.test(s)) {
    s = s
      .replace(/@import[^;]+;?/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/(?:javascript|vbscript)\s*:[^;)]*/gi, '')
      .replace(/(?:-moz-binding|behavior)\s*:[^;]+;?/gi, '');
  }
  s = s.replace(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi, (_full, _q, target) => {
    const cleanTarget = String(target || '').trim();
    return /^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(cleanTarget) ? `url(${cleanTarget})` : 'none';
  });
  return s.replace(PERSONAL_PATH_RE, '').replace(SECRET_TOKEN_RE, '').trim();
}

function sanitizeSvgAttribute(tag, rawAttrName, rawAttrVal, redactTextFn) {
  const lower = String(rawAttrName || '').trim().toLowerCase();
  if (!lower || lower.startsWith('on') || FORBIDDEN_OBJECT_KEYS.has(lower)) return null;

  let canonName = CANONICAL_SVG_ATTRS.get(lower) || '';
  if (!canonName && /^data-[a-z0-9_-]{1,40}$/.test(lower)) canonName = lower;
  if (!canonName) return null;

  const decodedVal = decodeBasicXmlEntities(rawAttrVal).trim();
  if (canonName === 'href') {
    if (tag === 'image') {
      const compactUri = decodedVal.replace(/\s+/g, '');
      return /^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/i.test(compactUri) ? [canonName, compactUri] : null;
    }
    if (
      (tag === 'use' || tag === 'linearGradient' || tag === 'radialGradient' || tag === 'pattern') &&
      /^#[A-Za-z_][A-Za-z0-9_.:-]*$/.test(decodedVal)
    ) {
      return [canonName, decodedVal];
    }
    return null;
  }
  if (/(?:^\s*javascript\s*:|^\s*vbscript\s*:|^\s*data\s*:\s*text\/html)/i.test(decodedVal)) return null;
  if (canonName === 'style') {
    const cleanStyle = sanitizeInlineSvgStyleValue(decodedVal);
    return cleanStyle ? ['style', cleanStyle] : null;
  }
  if (URL_BEARING_ATTR_SET.has(canonName) && /url\s*\(/i.test(decodedVal)) {
    const safeUrlMatch = /^url\(\s*(#[A-Za-z_][A-Za-z0-9_.:-]*)\s*\)$/i.exec(decodedVal);
    return safeUrlMatch ? [canonName, `url(${safeUrlMatch[1]})`] : null;
  }
  if (GEOMETRY_ATTR_SET.has(canonName)) return [canonName, decodedVal.slice(0, 65536)];

  return [
    canonName,
    scrubHeroString(decodedVal, {
      maxLen: 1200,
      redactTextFn: canonName === 'id' || canonName === 'class' ? null : redactTextFn,
    }),
  ];
}

function serializeSvgTreeNode(node) {
  if (typeof node === 'string') return escapeXmlText(node);
  if (!node || typeof node !== 'object') return '';
  const attrs = node.a && typeof node.a === 'object' ? Object.entries(node.a) : [];
  const attrStr = attrs.length ? ' ' + attrs.map(([k, v]) => `${k}="${escapeXmlAttr(v)}"`).join(' ') : '';
  const kids = Array.isArray(node.c) ? node.c : [];
  return kids.length === 0
    ? `<${node.t}${attrStr}/>`
    : `<${node.t}${attrStr}>${kids.map(serializeSvgTreeNode).join('')}</${node.t}>`;
}

export function sanitizeHeroOverviewSvg(rawSvg, { redactTextFn = null } = {}) {
  if (typeof rawSvg !== 'string' || !rawSvg.trim()) {
    return { ok: false, errorCode: 'E_SVG_EMPTY', errorMessage: 'SVG payload is empty.' };
  }

  let src = rawSvg
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!ENTITY[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  for (const badTag of FORBIDDEN_SVG_SUBTREE_TAGS) {
    const pairedRe = new RegExp(`<${badTag}\\b[^>]*>[\\s\\S]*?<\\/${badTag}\\s*>`, 'gi');
    const selfRe = new RegExp(`<${badTag}\\b[^>]*\\/\\s*>`, 'gi');
    const loneRe = new RegExp(`<\\/?${badTag}\\b[^>]*>`, 'gi');
    let prev = '';
    while (prev !== src) {
      prev = src;
      src = src.replace(pairedRe, '').replace(selfRe, '');
    }
    src = src.replace(loneRe, '');
  }
  src = src.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, body) => escapeXmlText(body));

  const svgStart = src.search(/<svg\b/i);
  if (svgStart === -1) {
    return { ok: false, errorCode: 'E_SVG_PARSE_BROKEN', errorMessage: 'Missing root <svg> element.' };
  }
  src = src.slice(svgStart).trim();

  const tagTokenRe = /<\/?([A-Za-z_][A-Za-z0-9_.:-]*)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
  const attrTokenRe = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

  const stack = [];
  let rootNode = null;
  let skippedDepth = 0;
  let nodeCount = 0;
  const layerIdsFound = new Set();
  const moduleIdsFound = [];
  const edgeIdsFound = [];

  let match;
  while ((match = tagTokenRe.exec(src)) !== null) {
    const fullToken = match[0];
    const rawTag = match[1];
    const rawAttrChunk = match[2] || '';
    const selfClosing = match[3] === '/';
    const textChunk = match[4];

    if (textChunk !== undefined) {
      if (skippedDepth > 0 || stack.length === 0) continue;
      const parent = stack[stack.length - 1];
      if (parent.t === 'text' || parent.t === 'tspan' || parent.t === 'title' || parent.t === 'desc' || parent.t === 'style') {
        const decoded = decodeBasicXmlEntities(textChunk);
        const cleanTxt =
          parent.t === 'style'
            ? sanitizeInlineSvgStyleValue(decoded)
            : scrubHeroString(decoded, { maxLen: 800, redactTextFn, preserveNewlines: false });
        if (cleanTxt) parent.c.push(cleanTxt);
      }
      continue;
    }

    const isClosing = fullToken.startsWith('</');
    const canonTag = CANONICAL_SVG_TAGS.get(String(rawTag || '').toLowerCase()) || '';

    if (isClosing) {
      if (skippedDepth > 0) {
        if (!canonTag) skippedDepth -= 1;
        continue;
      }
      if (!canonTag) continue;
      if (stack.length === 0 || stack[stack.length - 1].t !== canonTag) {
        return { ok: false, errorCode: 'E_SVG_PARSE_BROKEN', errorMessage: `Malformed closing tag </${rawTag}>.` };
      }
      stack.pop();
      if (stack.length === 0 && rootNode) break;
      continue;
    }

    if (skippedDepth > 0) {
      if (!selfClosing && !canonTag) skippedDepth += 1;
      continue;
    }
    if (!canonTag) {
      if (!selfClosing) skippedDepth = 1;
      continue;
    }

    nodeCount += 1;
    if (nodeCount > 8000 || stack.length > 32) {
      return { ok: false, errorCode: 'E_SVG_COMPLEXITY_CAP', errorMessage: 'SVG exceeds safe DOM node ceiling.' };
    }

    const cleanAttrs = {};
    attrTokenRe.lastIndex = 0;
    let am;
    while ((am = attrTokenRe.exec(rawAttrChunk)) !== null) {
      const val = am[2] !== undefined ? am[2] : am[3] !== undefined ? am[3] : am[4] || '';
      const pair = sanitizeSvgAttribute(canonTag, am[1], val, redactTextFn);
      if (pair) cleanAttrs[pair[0]] = pair[1];
    }

    if (canonTag === 'svg') {
      cleanAttrs.xmlns = 'http://www.w3.org/2000/svg';
      if (!cleanAttrs.viewBox) cleanAttrs.viewBox = '0 0 1400 760';
    }
    if (cleanAttrs.id && /^layer_0[1-6]_/.test(cleanAttrs.id)) layerIdsFound.add(cleanAttrs.id);

    const clsTokens = String(cleanAttrs.class || '').split(/\s+/).filter(Boolean);
    if (cleanAttrs['data-module-id'] || clsTokens.includes('overview-module')) {
      const modId = cleanAttrs['data-module-id'] || cleanAttrs.id || `mod_${moduleIdsFound.length + 1}`;
      cleanAttrs['data-module-id'] = modId;
      if (!clsTokens.includes('overview-module')) cleanAttrs.class = [...clsTokens, 'overview-module'].join(' ');
      if (!moduleIdsFound.includes(modId)) moduleIdsFound.push(modId);
    }
    if (cleanAttrs['data-edge-id'] || clsTokens.includes('overview-edge')) {
      const edgeId = cleanAttrs['data-edge-id'] || cleanAttrs.id || `edge_${edgeIdsFound.length + 1}`;
      cleanAttrs['data-edge-id'] = edgeId;
      if (!clsTokens.includes('overview-edge')) cleanAttrs.class = [...clsTokens, 'overview-edge'].join(' ');
      if (!edgeIdsFound.includes(edgeId)) edgeIdsFound.push(edgeId);
    }

    const elem = { t: canonTag, a: cleanAttrs, c: [] };
    if (!rootNode) {
      if (canonTag !== 'svg') return { ok: false, errorCode: 'E_SVG_PARSE_BROKEN', errorMessage: 'Root must be <svg>.' };
      rootNode = elem;
    } else if (stack.length > 0) {
      stack[stack.length - 1].c.push(elem);
    }
    if (!selfClosing) stack.push(elem);
  }

  if (!rootNode || stack.length !== 0) {
    return { ok: false, errorCode: 'E_SVG_PARSE_BROKEN', errorMessage: 'Unclosed XML tags in Hero Overview SVG.' };
  }

  return {
    ok: true,
    sanitizedSvg: serializeSvgTreeNode(rootNode),
    svgTree: rootNode,
    layerIdsFound: [...layerIdsFound].sort(),
    moduleIdsFound,
    edgeIdsFound,
  };
}

function readSafeJsonWithStatus(canonicalRoot, absPath) {
  const st = safeLstat(absPath);
  if (!st || st.isSymbolicLink() || !st.isFile() || !isInsideRoot(canonicalRoot, absPath)) {
    return { exists: false, ok: true, value: null };
  }
  if (st.size <= 0 || st.size > 2 * 1024 * 1024) {
    return { exists: true, ok: false, errorCode: 'E_JSON_SIZE_INVALID', value: null };
  }
  try {
    const scrubKeys = (v) => {
      if (Array.isArray(v)) return v.map(scrubKeys);
      if (v && typeof v === 'object') {
        const out = {};
        for (const [k, child] of Object.entries(v)) {
          if (!FORBIDDEN_OBJECT_KEYS.has(k)) out[k] = scrubKeys(child);
        }
        return out;
      }
      return v;
    };
    return { exists: true, ok: true, value: scrubKeys(JSON.parse(fs.readFileSync(absPath, 'utf8'))) };
  } catch {
    return { exists: true, ok: false, errorCode: 'E_BLUEPRINT_JSON_CORRUPT', value: null };
  }
}

function extractSafeCodeExcerpt(canonicalRoot, codeAnchor, redactTextFn) {
  if (!isPlainObject(codeAnchor) || typeof codeAnchor.file !== 'string' || !codeAnchor.file.trim()) {
    return { file: '', symbol: '', lineStart: 0, lineEnd: 0, anchorVerified: false, excerpt: '' };
  }
  const relClean = codeAnchor.file.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  const symbolClean = scrubHeroString(codeAnchor.symbol || '', { maxLen: 96, redactTextFn });
  if (!relClean || relClean.startsWith('.') || relClean.includes('..') || /(?:^|\/)\./.test(relClean)) {
    return { file: scrubHeroString(relClean, { maxLen: 140, redactTextFn }), symbol: symbolClean, lineStart: 0, lineEnd: 0, anchorVerified: false, excerpt: '' };
  }

  const absFile = path.resolve(canonicalRoot, relClean);
  const st = safeLstat(absFile);
  const rawStart = Math.max(1, Math.floor(Number(codeAnchor.lineStart || codeAnchor.startLine || 1)));
  const rawEnd = Math.max(rawStart, Math.floor(Number(codeAnchor.lineEnd || codeAnchor.endLine || rawStart + MAX_CODE_EXCERPT_LINES - 1)));
  const fallbackEnd = Math.min(rawEnd, rawStart + MAX_CODE_EXCERPT_LINES - 1);

  if (!st || st.isSymbolicLink() || !st.isFile() || !isInsideRoot(canonicalRoot, absFile) || st.size > 1024 * 1024) {
    return { file: scrubHeroString(relClean, { maxLen: 160, redactTextFn }), symbol: symbolClean, lineStart: rawStart, lineEnd: fallbackEnd, anchorVerified: false, excerpt: '' };
  }

  try {
    const content = fs.readFileSync(absFile, 'utf8');
    const allLines = content.split(/\r?\n/);
    const totalLines = allLines.length;
    const inRange = rawStart >= 1 && rawStart <= totalLines && rawEnd >= rawStart && rawEnd <= totalLines;
    const rawSym = String(codeAnchor.symbol || '').trim();
    const symTokens = rawSym.split(/(?:\.|::|#|\->|\/)/).map((t) => t.replace(/\(\)$/, '').trim()).filter(Boolean);
    const escSymRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const leafSlice = allLines.slice(Math.max(0, rawStart - 4), Math.min(totalLines, rawEnd + 3)).join('\n');
    const symbolFound =
      symTokens.length === 0 ||
      (symTokens.every((tok) => new RegExp(`\\b${escSymRe(tok)}\\b`).test(content)) &&
        new RegExp(`\\b${escSymRe(symTokens[symTokens.length - 1])}\\b`).test(leafSlice));
    const clampedStart = Math.min(rawStart, Math.max(1, totalLines));
    const clampedEnd = Math.min(totalLines, Math.min(rawEnd, clampedStart + MAX_CODE_EXCERPT_LINES - 1));
    const numbered = [];
    for (let ln = clampedStart; ln <= clampedEnd; ln += 1) {
      const lineStr = scrubHeroString(allLines[ln - 1] ?? '', { maxLen: 180, redactTextFn, preserveNewlines: true });
      numbered.push(`${String(ln).padStart(3, ' ')} | ${lineStr}`);
    }
    return {
      file: scrubHeroString(relClean, { maxLen: 160, redactTextFn }),
      symbol: symbolClean,
      lineStart: clampedStart,
      lineEnd: clampedEnd,
      anchorVerified: Boolean(inRange && symbolFound),
      excerpt: numbered.join('\n'),
    };
  } catch {
    return { file: scrubHeroString(relClean, { maxLen: 160, redactTextFn }), symbol: symbolClean, lineStart: rawStart, lineEnd: fallbackEnd, anchorVerified: false, excerpt: '' };
  }
}

function matchAblationDeltaFromTables(mod, tables, redactTextFn) {
  if (typeof mod.ablationDelta === 'string' && mod.ablationDelta.trim()) {
    return scrubHeroString(mod.ablationDelta, { maxLen: 160, redactTextFn });
  }
  if (!Array.isArray(tables) || tables.length === 0) return '';
  const modClaim = typeof mod.claimId === 'string' ? mod.claimId.trim().toLowerCase() : '';
  const candidates = [mod.ablationRef, mod.claimId, mod.label, mod.title, mod.id, mod.codeAnchor?.symbol]
    .filter((s) => typeof s === 'string' && s.trim().length >= 2)
    .map((s) => s.trim().toLowerCase());
  if (candidates.length === 0) return '';
  const ordered = [...tables].sort((a, b) => {
    const aIs = /ablation|消融/i.test(`${a?.id || ''} ${a?.titleEn || ''} ${a?.titleZh || ''}`) ? 0 : 1;
    const bIs = /ablation|消融/i.test(`${b?.id || ''} ${b?.titleEn || ''} ${b?.titleZh || ''}`) ? 0 : 1;
    return aIs - bIs;
  });
  const parseNum = (cell) => {
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)/.exec(String(cell ?? '').replace(/^\*\*|\*\*$/g, '').trim());
    return m ? Number(m[0]) : null;
  };
  const rankRow = (row, roleIdx) => {
    const vLow = String(row?.[0] || '').trim().toLowerCase(), rLow = roleIdx >= 0 ? String(row?.[roleIdx] || '').trim().toLowerCase() : '';
    return rLow === 'remove_component' || /^(?:w\/o\b|without\b|-\s|remove\b)/.test(vLow) ? 0 : rLow === 'iso_capacity_replace' || /\biso[-_\s]?(?:param|cap)/.test(vLow) ? 1 : 2;
  };
  for (const tb of ordered) {
    const rows = Array.isArray(tb?.rows) ? tb.rows : [], headers = Array.isArray(tb?.headers) ? tb.headers : [];
    if (!rows.length) continue;
    const fullRow = rows.find((r) => /\b(?:ours|full|complete|champion)\b|完整|本文/i.test(String(r?.[0] || ''))) || rows[rows.length - 1];
    const claimIdx = headers.findIndex((h) => /^claim(?:[_-\s]?(?:group|id))?$/i.test(String(h || '').trim()));
    const roleIdx = headers.findIndex((h) => /^(?:ablation[_-\s]?)?role$/i.test(String(h || '').trim()));
    const matched = rows.filter((row) => {
      const variant = String(row?.[0] || '').trim();
      if (!variant || row === fullRow) return false;
      if (modClaim && claimIdx >= 0 && new RegExp(`\\b${modClaim.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(String(row[claimIdx] || ''))) return true;
      return candidates.some((tok) => variant.toLowerCase().includes(tok));
    });
    if (!matched.length) continue;
    matched.sort((a, b) => rankRow(a, roleIdx) - rankRow(b, roleIdx));
    const row = matched[0], variant = String(row?.[0] || '').trim(), extra = matched.length > 1 ? ` (+${matched.length - 1} variants)` : '';
    const dIdx = headers.findIndex((h) => /delta|\bdiff\b|Δ|变化|增益/i.test(String(h || '')));
    if (dIdx > 0 && row[dIdx]) return scrubHeroString(`${variant}: ${row[1] ?? ''} (${headers[dIdx]}: ${row[dIdx]})${extra}`, { maxLen: 160, redactTextFn });
    const vAbl = parseNum(row[1]), vFull = fullRow ? parseNum(fullRow[1]) : null;
    if (vAbl !== null && vFull !== null) {
      const diff = (vAbl - vFull).toFixed(2);
      return scrubHeroString(`${variant}: ${row[1]} (${Number(diff) > 0 ? '+' : ''}${diff} vs Full ${fullRow[1]})${extra}`, { maxLen: 160, redactTextFn });
    }
    return scrubHeroString(`${variant}: ${row.slice(1, 3).filter(Boolean).join(' · ')}${extra}`, { maxLen: 160, redactTextFn });
  }
  return '';
}

function harvestLatestOverviewArtVerdict(canonicalRoot, topicId) {
  const revDir = path.join(canonicalRoot, 'work', 'visual-reviews');
  const st = safeLstat(revDir);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) return { verdict: '', round: 0 };
  let entries = [];
  try {
    entries = fs.readdirSync(revDir).sort();
  } catch {
    return { verdict: '', round: 0 };
  }
  const pA = `${topicId}-overview-strike-`.toLowerCase();
  const pB = `${topicId}-fig1_method_overview-`.toLowerCase();
  let verdict = '';
  let round = 0;
  for (const name of entries) {
    const low = name.toLowerCase();
    if ((!low.startsWith(pA) && !low.startsWith(pB)) || !low.endsWith('.md')) continue;
    const fp = path.join(revDir, name);
    const fst = safeLstat(fp);
    if (!fst || fst.isSymbolicLink() || !fst.isFile() || fst.size > 256 * 1024) continue;
    round += 1;
    try {
      const m = /ART_VERDICT\s*:\s*(PASS|REVISE_REQUIRED|REVISE_[A-Z_]+|REJECTED|BLOCKED|PENDING)/i.exec(fs.readFileSync(fp, 'utf8'));
      if (m) verdict = m[1].toUpperCase();
    } catch {
      /* ignore */
    }
  }
  return { verdict, round };
}

function collectFallbackModulesFromSvgTree(svgTree) {
  const found = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    const a = node.a || {};
    if (a['data-module-id']) {
      let labelText = a['aria-label'] || a['data-label'] || '';
      const grab = (n) => {
        if (typeof n === 'string' && !labelText) labelText = n;
        else if (n && Array.isArray(n.c)) n.c.forEach(grab);
      };
      if (!labelText) grab(node);
      const lp = String(a['data-code-lines'] || '').split(/[-:]/);
      found.push({
        id: a['data-module-id'],
        label: labelText || a['data-module-id'],
        panel: a['data-panel'] || '',
        kind: a['data-kind'] || 'operator',
        codeAnchor: a['data-code-file']
          ? { file: a['data-code-file'], symbol: a['data-code-symbol'] || '', lineStart: Number(lp[0] || 1), lineEnd: Number(lp[1] || lp[0] || 12) }
          : null,
        formulaLatex: a['data-latex'] || '',
        tensorIn: a['data-tensor-in'] || '',
        tensorOut: a['data-tensor-out'] || '',
      });
    }
    if (Array.isArray(node.c)) node.c.forEach(walk);
  };
  walk(svgTree);
  return found;
}

export function harvestTopicHeroOverview({
  canonicalRoot,
  topicId,
  topicStatus = 'ACTIVE',
  slug = 'eureka-research-swarm',
  paperKit = null,
  isolatedMode = false,
  redactSiblingFn = null,
} = {}) {
  const redactTextFn = typeof redactSiblingFn === 'function' ? redactSiblingFn : null;
  const normStatus = String(topicStatus || 'ACTIVE').trim().toUpperCase();

  const policyRes = readSafeJsonWithStatus(canonicalRoot, path.join(canonicalRoot, `.${slug}`, 'memory', 'topics', topicId, 'overview-policy.json'));
  const policy = isPlainObject(policyRes.value) ? policyRes.value : null;

  const candidateRoots = [
    path.join(canonicalRoot, 'work', 'overview', topicId),
    path.join(canonicalRoot, 'work', 'deliverables', topicId, 'paper-kit', 'results', 'overview'),
    !isolatedMode ? path.join(canonicalRoot, 'work', 'deliverables', 'paper-kit', 'results', 'overview') : '',
  ].filter(Boolean);

  let activeRoot = '';
  let svgPath = '';
  for (const cand of candidateRoots) {
    const st = safeLstat(cand);
    if (!st || st.isSymbolicLink() || !st.isDirectory() || !isInsideRoot(canonicalRoot, cand)) continue;
    if (!activeRoot) activeRoot = cand;
    for (const sub of [path.join(cand, 'export', 'fig1_method_overview.svg'), path.join(cand, 'fig1_method_overview.svg')]) {
      const sst = safeLstat(sub);
      if (sst && !sst.isSymbolicLink() && sst.isFile()) {
        activeRoot = cand;
        svgPath = sub;
        break;
      }
    }
    if (svgPath) break;
  }

  const bpPath = activeRoot ? path.join(activeRoot, 'blueprint', 'overview-blueprint.json') : '';
  const bpRes = bpPath ? readSafeJsonWithStatus(canonicalRoot, bpPath) : { exists: false, ok: true, value: null };
  const errState = (errorCode, message, relPath = '') => ({ state: 'error', topicId, errorCode, message, relSvgPath: relPath });

  if (!svgPath) {
    if (bpRes.exists && !bpRes.ok) {
      return errState(bpRes.errorCode || 'E_BLUEPRINT_JSON_CORRUPT', 'overview-blueprint.json is malformed; run hero-viz-check to repair.', path.relative(canonicalRoot, bpPath).replace(/\\/g, '/'));
    }
    if (policy && String(policy.status || '').toUpperCase() === 'GENERATING') {
      return { state: 'loading', topicId, stylePreset: HERO_STYLE_PRESETS.includes(policy.stylePreset) ? policy.stylePreset : 'nature-gigapath' };
    }
    if (normStatus.startsWith('PIVOTED')) return null;
    return { state: 'dormant_exploration', topicId, stylePreset: HERO_STYLE_PRESETS.includes(policy?.stylePreset) ? policy.stylePreset : 'nature-gigapath' };
  }

  const relSvgPath = path.relative(canonicalRoot, svgPath).replace(/\\/g, '/');
  const svgStat = safeLstat(svgPath);
  if (!svgStat || svgStat.isSymbolicLink() || !svgStat.isFile()) {
    return normStatus.startsWith('PIVOTED') ? null : { state: 'dormant_exploration', topicId };
  }
  if (svgStat.size > MAX_HERO_STUDIO_BYTES) {
    return errState('E_HERO_BUDGET_EXCEEDED', `fig1_method_overview.svg (${Math.round(svgStat.size / 1024)} KB) exceeds the 1.5 MiB Portal Layer 1.5 inline budget.`, relSvgPath);
  }
  if (bpRes.exists && !bpRes.ok) {
    return errState(bpRes.errorCode || 'E_BLUEPRINT_JSON_CORRUPT', 'overview-blueprint.json could not be parsed; run hero-viz-check --blueprint to validate.', relSvgPath);
  }

  let rawSvgText = '';
  try { rawSvgText = fs.readFileSync(svgPath, 'utf8'); } catch {
    return errState('E_SVG_READ_FAILED', 'Unable to read fig1_method_overview.svg.', relSvgPath);
  }

  const sanitized = sanitizeHeroOverviewSvg(rawSvgText, { redactTextFn });
  if (!sanitized.ok) {
    return errState(sanitized.errorCode || 'E_SVG_PARSE_BROKEN', scrubHeroString(sanitized.errorMessage || 'Invalid SVG structure.', { maxLen: 220, redactTextFn }), relSvgPath);
  }

  let usedBytes = Buffer.byteLength(sanitized.sanitizedSvg, 'utf8');
  if (usedBytes > MAX_HERO_STUDIO_BYTES) {
    return errState('E_HERO_BUDGET_EXCEEDED', 'Sanitized SVG exceeds 1.5 MiB budget.', relSvgPath);
  }

  const tryInlineRaster = (absAssetPath, mime) => {
    const ast = safeLstat(absAssetPath);
    if (!ast || ast.isSymbolicLink() || !ast.isFile() || !isInsideRoot(canonicalRoot, absAssetPath)) {
      return { exists: false, dataUri: '', relPath: '', sizeBytes: 0, oversized: false };
    }
    const relPath = path.relative(canonicalRoot, absAssetPath).replace(/\\/g, '/');
    if (ast.size > MAX_HERO_INLINE_ASSET_BYTES || usedBytes + Math.ceil(ast.size * 1.37) + 48 > MAX_HERO_STUDIO_BYTES) {
      return { exists: true, dataUri: '', relPath, sizeBytes: ast.size, oversized: true };
    }
    try {
      const dataUri = `data:${mime};base64,${fs.readFileSync(absAssetPath).toString('base64')}`;
      usedBytes += Buffer.byteLength(dataUri, 'utf8');
      return { exists: true, dataUri, relPath, sizeBytes: ast.size, oversized: false };
    } catch {
      return { exists: true, dataUri: '', relPath, sizeBytes: ast.size, oversized: true };
    }
  };

  const styleDnaRes = readSafeJsonWithStatus(canonicalRoot, path.join(activeRoot, 'blueprint', 'style-dna.json'));
  const styleDna = isPlainObject(styleDnaRes.value) ? styleDnaRes.value : {};
  const manifestRes = readSafeJsonWithStatus(canonicalRoot, path.join(path.dirname(svgPath), 'overview-manifest.json'));
  const manifest = isPlainObject(manifestRes.value) ? manifestRes.value : {};
  const bp = isPlainObject(bpRes.value) ? bpRes.value : {};

  const stage1Draft = tryInlineRaster(path.join(activeRoot, 'drafts', 'stage1_style_master.png'), 'image/png');
  const grayPreview = tryInlineRaster(path.join(activeRoot, 'preview', 'fig1_method_overview_gray.png'), 'image/png');

  const exportDir = path.dirname(svgPath);
  const formats = [{ ext: 'svg', label: '.svg', relPath: relSvgPath, sizeBytes: svgStat.size, inlineSvg: true, dataUri: '' }];
  for (const [ext, mime] of [['pdf', 'application/pdf'], ['png', 'image/png']]) {
    const cf = path.join(exportDir, `fig1_method_overview.${ext}`);
    const cst = safeLstat(cf);
    if (!cst || cst.isSymbolicLink() || !cst.isFile() || !isInsideRoot(canonicalRoot, cf)) continue;
    const relP = path.relative(canonicalRoot, cf).replace(/\\/g, '/');
    let dataUri = '';
    if (ext === 'png') {
      dataUri = tryInlineRaster(cf, mime).dataUri;
    } else if (cst.size <= 256 * 1024 && usedBytes + Math.ceil(cst.size * 1.37) <= MAX_HERO_STUDIO_BYTES) {
      try {
        dataUri = `data:${mime};base64,${fs.readFileSync(cf).toString('base64')}`;
        usedBytes += Buffer.byteLength(dataUri, 'utf8');
      } catch {
        dataUri = '';
      }
    }
    formats.push({ ext, label: `.${ext}`, relPath: relP, sizeBytes: cst.size, inlineSvg: false, dataUri });
  }

  const rawModules = Array.isArray(bp.modules) && bp.modules.length > 0 ? bp.modules : collectFallbackModulesFromSvgTree(sanitized.svgTree);
  const tables = Array.isArray(paperKit?.tables) ? paperKit.tables : [];
  const modules = rawModules.filter(isPlainObject).slice(0, 32).map((m, idx) => {
    const modId = scrubHeroString(m.id || m.moduleId || `M${idx + 1}`, { maxLen: 48 });
    return {
      id: modId,
      label: scrubHeroString(m.label || m.title || modId, { maxLen: 120, redactTextFn }),
      panel: scrubHeroString(m.panel || '', { maxLen: 48, redactTextFn }),
      kind: scrubHeroString(m.kind || 'operator', { maxLen: 40 }),
      formulaLatex: scrubHeroString(m.formulaLatex || m.latex || '', { maxLen: 260, redactTextFn }),
      tensorIn: scrubHeroString(m.tensorIn || '', { maxLen: 96, redactTextFn }),
      tensorOut: scrubHeroString(m.tensorOut || m.tensorShape || '', { maxLen: 96, redactTextFn }),
      ablationDelta: matchAblationDeltaFromTables(m, tables, redactTextFn),
      codeAnchor: extractSafeCodeExcerpt(canonicalRoot, m.codeAnchor, redactTextFn),
    };
  });

  const edges = (Array.isArray(bp.edges) ? bp.edges : []).filter(isPlainObject).slice(0, 64).map((e, idx) => ({
    id: scrubHeroString(e.id || e.edgeId || `E${idx + 1}`, { maxLen: 48 }),
    source: scrubHeroString(e.source || e.from || '', { maxLen: 48 }),
    target: scrubHeroString(e.target || e.to || '', { maxLen: 48 }),
    tensorShape: scrubHeroString(e.tensorShape || e.label || '', { maxLen: 80, redactTextFn }),
    kind: scrubHeroString(e.kind || 'forward', { maxLen: 32 }),
  }));

  const anchoredModulesCount = modules.filter((m) => m.codeAnchor && m.codeAnchor.anchorVerified).length;
  const rawStyle = String(
    manifest.stylePreset || manifest.overviewStyle || bp.stylePreset || bp.overviewStyle || styleDna.stylePreset || policy?.stylePreset || 'nature-gigapath'
  ).trim().toLowerCase();
  const stylePreset = HERO_STYLE_PRESETS.includes(rawStyle) || /^[a-z0-9][a-z0-9-]{2,39}$/.test(rawStyle) ? rawStyle : 'nature-gigapath';
  const layoutArchetype = scrubHeroString(manifest.layoutArchetype || bp.layoutArchetype || styleDna.layoutArchetype || '15-SubA', { maxLen: 40 });

  const strikeReview = harvestLatestOverviewArtVerdict(canonicalRoot, topicId);
  const artVerdict = scrubHeroString(strikeReview.verdict || manifest.artVerdict || bp.artVerdict || 'PENDING', { maxLen: 32 }).toUpperCase();

  const rawPolicyChoice = String(policy?.policy || policy?.mode || '').trim().toLowerCase();
  const rawTier = String(manifest.tierMode || manifest.imageMode || bp.tierMode || bp.imageMode || policy?.tierMode || rawPolicyChoice).toLowerCase();
  const isExplicitRelayOrLocal =
    Boolean(stage1Draft.dataUri) ||
    rawPolicyChoice === 'relay' ||
    rawPolicyChoice === 'local-import' ||
    rawTier.includes('tier1') ||
    rawTier.includes('hybrid') ||
    (rawTier.includes('relay') && !rawTier.includes('unconfigured'));
  const tierMode = isExplicitRelayOrLocal ? 'tier1_hybrid' : 'tier3_parametric';
  const unconfiguredRelayNotice = Boolean(
    tierMode === 'tier3_parametric' &&
      !stage1Draft.dataUri &&
      policy?.providerConfigured !== true &&
      policy?.relayConfigured !== true &&
      rawPolicyChoice !== 'local-import'
  );

  const manCap = isPlainObject(manifest.caption) ? manifest.caption : {};
  const bpCap = isPlainObject(bp.caption) ? bp.caption : {};
  const captionTitle = scrubHeroString(
    manifest.captionTitle || manifest.boldLeadTitle || manCap.boldLeadTitle || manCap.leadSentence || bp.captionTitle || bpCap.boldLeadTitle || bp.title || `Overview of the proposed ${topicId} framework`,
    { maxLen: 200, redactTextFn }
  );
  const captionBody = scrubHeroString(
    manifest.captionBody || manCap.plainText || manifest.statisticsOrNotationDisclosure || manCap.statisticsOrNotationDisclosure || bp.captionBody || bpCap.plainText || (typeof manifest.caption === 'string' ? manifest.caption : '') || (typeof bp.caption === 'string' ? bp.caption : '') ||
      'Architecture modules, tensor flow contracts, and governing equations anchored 1:1 to verified winning source code.',
    { maxLen: 900, redactTextFn }
  );

  return {
    state: 'ready', topicId, relSvgPath, stylePreset, layoutArchetype, tierMode, unconfiguredRelayNotice,
    artVerdict, critiqueRound: strikeReview.round || Number(manifest.critiqueRound || 0),
    totalModulesCount: modules.length, anchoredModulesCount, layerIdsFound: sanitized.layerIdsFound,
    semanticLayerCount: sanitized.layerIdsFound.length || 6, svgMarkup: sanitized.sanitizedSvg, svgTree: sanitized.svgTree,
    stage1DraftDataUri: stage1Draft.dataUri, stage1DraftOversizedPath: stage1Draft.oversized ? stage1Draft.relPath : '',
    grayDataUri: grayPreview.dataUri, modules, edges, formats, captionTitle, captionBody,
    usedBudgetBytes: usedBytes, maxBudgetBytes: MAX_HERO_STUDIO_BYTES,
  };
}

export function buildHeroStudioStyles() {
  return [
    ':root { --hero-paper-mat: #FFFFFF; --hero-paper-border: #D6D3CB; }',
    '[data-theme="dark"] { --hero-paper-mat: #FCFBF9; --hero-paper-border: #334155; }',
    '.hero-studio-section { margin-top: 24px; }',
    '.hero-dormant-banner { min-height: 38px; border: 1px dashed var(--border-strong); background: var(--surface); padding: 7px 14px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; font-size: 12px; color: var(--ink-muted); }',
    '.hero-error-box { border: 1px solid var(--status-neg-border); border-left: 3px solid var(--status-neg-ink); background: var(--status-neg-bg); color: var(--status-neg-ink); padding: 12px 15px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; font-size: 12.5px; }',
    '.hero-skeleton-stage { min-height: 180px; border: 1px solid var(--border); background: var(--surface-subtle); display: flex; align-items: center; justify-content: center; color: var(--ink-muted); font-size: 12.5px; }',
    '.hero-studio-frame { background: var(--surface); border: 1px solid var(--border); padding: 14px 16px; display: flex; flex-direction: column; gap: 12px; }',
    '.hero-badges-row, .hero-controls-bar, .hero-layers-bar, .hero-export-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
    '.hero-controls-bar, .hero-layers-bar { padding-bottom: 10px; border-bottom: 1px solid var(--border); }',
    '.hero-export-bar { padding-top: 10px; border-top: 1px solid var(--border); }',
    '.hero-relay-hint { border: 1px solid var(--border); border-left: 2px solid var(--data-ours); background: var(--surface-subtle); padding: 6px 11px; font-size: 11.5px; color: var(--ink-secondary); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }',
    '.hero-curtain-ctrl { display: inline-flex; align-items: center; gap: 7px; font-size: 11.5px; color: var(--ink-secondary); border: 1px solid var(--border-strong); padding: 2px 9px; background: var(--surface); }',
    '.hero-curtain-slider { width: 112px; accent-color: var(--data-ours); cursor: ew-resize; margin: 0; }',
    '.hero-layer-pill { appearance: none; border: 1px solid var(--border-strong); background: var(--surface); color: var(--ink-secondary); font-family: var(--font-sans); font-size: 11px; font-weight: 500; padding: 3px 8px; border-radius: 2px; cursor: pointer; }',
    '.hero-layer-pill.active { background: var(--btn-primary-bg); border-color: var(--btn-primary-bg); color: var(--btn-primary-ink); font-weight: 600; }',
    '.hero-workspace-grid { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 14px; align-items: start; }',
    '.hero-print-mat { position: relative; background: var(--hero-paper-mat); color: #18181B; border: 1px solid var(--hero-paper-border); padding: 14px; overflow: auto; min-height: 260px; }',
    '.hero-print-mat.is-bw-fallback { filter: grayscale(100%); }',
    '.hero-stage-stack { position: relative; width: 100%; transform-origin: top left; }',
    '.hero-stage-stack svg { width: 100%; height: auto; display: block; }',
    '.hero-stage1-overlay { position: absolute; inset: 0; pointer-events: none; overflow: hidden; clip-path: inset(0 calc(100% - var(--curtain-pct, 0%)) 0 0); }',
    '.hero-stage1-overlay img, .hero-bw-raster { width: 100%; height: auto; display: block; object-fit: contain; }',
    '.hero-print-mat .overview-module { cursor: pointer; transition: opacity .12s ease; }',
    '.hero-print-mat .overview-module:focus { outline: 1.5px solid #0072B2; outline-offset: 2px; }',
    '.hero-print-mat .overview-module.is-hero-dimmed, .hero-print-mat .overview-edge.is-hero-dimmed { opacity: 0.32 !important; }',
    '.hero-print-mat .overview-module.is-hero-active { opacity: 1 !important; outline: 1.5px solid #0072B2; outline-offset: 2px; }',
    '.hero-print-mat .overview-module.is-hero-connected, .hero-print-mat .overview-edge.is-hero-connected { opacity: 1 !important; }',
    '.hero-print-mat.hero-xray-mode svg text { outline: 0.75px dashed #0072B2; }',
    '.hero-print-mat.hero-xray-mode svg rect, .hero-print-mat.hero-xray-mode svg polygon, .hero-print-mat.hero-xray-mode svg path, .hero-print-mat.hero-xray-mode svg circle, .hero-print-mat.hero-xray-mode svg ellipse { fill-opacity: 0.12 !important; stroke-width: 1px !important; }',
    '.hero-code-drawer { border: 1px solid var(--border); background: var(--surface); padding: 12px 14px; display: flex; flex-direction: column; gap: 9px; min-width: 0; }',
    '.hero-drawer-kicker { font-size: 10.5px; font-weight: 600; letter-spacing: 0.07em; text-transform: uppercase; color: var(--ink-muted); }',
    '.hero-drawer-title { font-family: var(--font-serif); font-size: 15px; font-weight: 600; color: var(--ink); margin: 0; line-height: 1.35; }',
    '.hero-code-pre { max-height: 250px; font-size: 11.5px; line-height: 1.5; margin: 0; }',
    '.hero-kv-block { border-top: 1px solid var(--border); padding-top: 7px; font-size: 12px; }',
    '.hero-caption-box { font-size: 12.5px; color: var(--ink-secondary); line-height: 1.55; border-top: 1px solid var(--border); padding-top: 9px; }',
    '@media (max-width: 1100px) { .hero-workspace-grid { grid-template-columns: 1fr; } }',
    '@media (max-width: 640px) {',
    '  .hero-studio-frame { padding: 10px 12px; }',
    '  .hero-layer-pill, .hero-studio-frame .btn, .hero-studio-frame .seg-opt { min-height: 44px; padding: 6px 10px; }',
    '  .hero-curtain-ctrl { width: 100%; justify-content: space-between; min-height: 44px; }',
    '  .hero-curtain-slider { flex: 1; width: auto; }',
    '}',
    '@media print {',
    '  .hero-controls-bar, .hero-layers-bar, .hero-export-bar, .hero-relay-hint { display: none !important; }',
    '  .hero-workspace-grid { grid-template-columns: 1fr; }',
    '  .hero-print-mat { background: #FFFFFF !important; border-color: #CCCCCC; break-inside: avoid; page-break-inside: avoid; }',
    '}',
  ].join('\n');
}

export function buildHeroStudioClientScriptChunk() {
  return [
    '  function buildHeroFigureStarLatex(hero) {',
    '    var h = hero || {}, titleEsc = escapeLatexCell(h.captionTitle || "Overview of the proposed method."), bodyEsc = escapeLatexCell(h.captionBody || "");',
    '    var fmts = Array.isArray(h.formats) ? h.formats : [], hasPdf = false;',
    '    for (var i = 0; i < fmts.length; i++) { if (fmts[i] && fmts[i].ext === "pdf") { hasPdf = true; break; } }',
    '    var figPath = hasPdf ? "figures/fig1_method_overview.pdf" : "figures/fig1_method_overview.svg";',
    '    return [BS + "begin{figure*}[t]", "  " + BS + "centering", "  " + BS + "includegraphics[width=" + BS + "textwidth]{" + figPath + "}", "  " + BS + "caption{" + BS + "textbf{" + titleEsc + (/[.!?]$/.test(titleEsc) ? "" : ".") + "}" + (bodyEsc ? " " + bodyEsc : "") + "}", "  " + BS + "label{fig:method_overview}", BS + "end{figure*}"].join("\\n");',
    '  }',
    '  if (globalThis.EurekaPortalEngine) globalThis.EurekaPortalEngine.buildHeroFigureStarLatex = buildHeroFigureStarLatex;',
    '  var HERO_UI = { zoom: "fit", bw: false, xray: false, curtainPct: 0, curtainTopic: "", hiddenLayers: {}, pinnedModuleId: "", hoveredModuleId: "" };',
    '  var HERO_LAYERS_META = [',
    '    { id: "layer_01_zones", zh: "01 分区", en: "01 Zones" }, { id: "layer_02_containers", zh: "02 容器", en: "02 Containers" },',
    '    { id: "layer_03_illustrations", zh: "03 微图", en: "03 Illustrations" }, { id: "layer_04_connectors", zh: "04 连线", en: "04 Connectors" },',
    '    { id: "layer_05_typography_and_math", zh: "05 公式", en: "05 Math & Type" }, { id: "layer_06_panel_annotations", zh: "06 题注", en: "06 Annotations" }',
    '  ];',
    '  function mountHeroSvgTree(treeNode, onSelectMod, onHoverMod) {',
    '    if (typeof treeNode === "string") return document.createTextNode(treeNode);',
    '    if (!treeNode || typeof treeNode !== "object" || !treeNode.t) return null;',
    '    var attrs = treeNode.a || {}, node = svgEl(treeNode.t, attrs), modId = attrs["data-module-id"];',
    '    if (modId) {',
    '      node.setAttribute("tabindex", "0"); node.setAttribute("role", "button");',
    '      if (!attrs["aria-label"]) node.setAttribute("aria-label", "Module " + modId);',
    '      node.addEventListener("click", function(ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); onSelectMod(modId); });',
    '      node.addEventListener("mouseenter", function() { onHoverMod(modId); });',
    '      node.addEventListener("mouseleave", function() { onHoverMod(""); });',
    '      node.addEventListener("keydown", function(ev) {',
    '        var k = ev && ev.key;',
    '        if (k === "Enter" || k === " ") { if (ev && ev.preventDefault) ev.preventDefault(); onSelectMod(modId); }',
    '        else if (k === "Escape") onSelectMod("");',
    '      });',
    '    }',
    '    var kids = Array.isArray(treeNode.c) ? treeNode.c : [];',
    '    for (var i = 0; i < kids.length; i++) { var ch = mountHeroSvgTree(kids[i], onSelectMod, onHoverMod); if (ch) node.appendChild(ch); }',
    '    return node;',
    '  }',
    '  function applyHeroStageVisualState(svgRoot, hero, drawerSlot, clearPinSlot, onSelectMod) {',
    '    if (svgRoot) {',
    '      for (var li = 0; li < HERO_LAYERS_META.length; li++) {',
    '        var lid = HERO_LAYERS_META[li].id, lNodes = svgRoot.querySelectorAll("#" + lid), hide = Boolean(HERO_UI.hiddenLayers[lid]);',
    '        for (var lj = 0; lj < lNodes.length; lj++) {',
    '          lNodes[lj].setAttribute("style", hide ? "display:none;" : "");',
    '          lNodes[lj].setAttribute("data-layer-hidden", hide ? "1" : "0");',
    '        }',
    '      }',
    '      var focusId = HERO_UI.hoveredModuleId || HERO_UI.pinnedModuleId || "", connected = {}, edgeNodes = svgRoot.querySelectorAll(".overview-edge");',
    '      if (focusId) {',
    '        connected[focusId] = true;',
    '        for (var ei = 0; ei < edgeNodes.length; ei++) {',
    '          var sId = edgeNodes[ei].getAttribute("data-source") || "", tId = edgeNodes[ei].getAttribute("data-target") || "";',
    '          if (sId === focusId || tId === focusId) { if (sId) connected[sId] = true; if (tId) connected[tId] = true; }',
    '        }',
    '        var bpEdges = Array.isArray(hero.edges) ? hero.edges : [];',
    '        for (var bi = 0; bi < bpEdges.length; bi++) {',
    '          if (bpEdges[bi].source === focusId && bpEdges[bi].target) connected[bpEdges[bi].target] = true;',
    '          if (bpEdges[bi].target === focusId && bpEdges[bi].source) connected[bpEdges[bi].source] = true;',
    '        }',
    '      }',
    '      var modNodes = svgRoot.querySelectorAll(".overview-module");',
    '      for (var mi = 0; mi < modNodes.length; mi++) {',
    '        var mn = modNodes[mi], mid = mn.getAttribute("data-module-id") || "";',
    '        var bCls = (mn.getAttribute("class") || "overview-module").replace(/\\b(?:is-hero-active|is-hero-connected|is-hero-dimmed)\\b/g, "").replace(/\\s+/g, " ").trim();',
    '        mn.setAttribute("class", !focusId ? bCls : (mid === focusId ? bCls + " is-hero-active" : (connected[mid] ? bCls + " is-hero-connected" : bCls + " is-hero-dimmed")));',
    '      }',
    '      for (var ej = 0; ej < edgeNodes.length; ej++) {',
    '        var eg = edgeNodes[ej], es = eg.getAttribute("data-source") || "", et = eg.getAttribute("data-target") || "";',
    '        var eCls = (eg.getAttribute("class") || "overview-edge").replace(/\\b(?:is-hero-connected|is-hero-dimmed)\\b/g, "").replace(/\\s+/g, " ").trim();',
    '        eg.setAttribute("class", !focusId ? eCls : ((es === focusId || et === focusId) ? eCls + " is-hero-connected" : eCls + " is-hero-dimmed"));',
    '      }',
    '    }',
    '    if (clearPinSlot) {',
    '      clearPinSlot.replaceChildren();',
    '      if (HERO_UI.pinnedModuleId && typeof onSelectMod === "function") {',
    '        clearPinSlot.appendChild(el("button", { type: "button", className: "btn", "data-action": "hero-clear-pin", text: tr("解除模块锁定 (Esc)", "Clear Pin (Esc)"), onclick: function() { onSelectMod(""); } }));',
    '      }',
    '    }',
    '    if (drawerSlot) renderHeroCodeDrawer(drawerSlot, hero);',
    '  }',
    '  function renderHeroCodeDrawer(drawerSlot, hero) {',
    '    drawerSlot.replaceChildren();',
    '    var mods = Array.isArray(hero.modules) ? hero.modules : [], focusId = HERO_UI.hoveredModuleId || HERO_UI.pinnedModuleId || (mods[0] ? mods[0].id : ""), activeMod = null;',
    '    for (var i = 0; i < mods.length; i++) { if (mods[i].id === focusId) { activeMod = mods[i]; break; } }',
    '    if (!activeMod && mods.length > 0) activeMod = mods[0];',
    '    if (!activeMod) {',
    '      drawerSlot.appendChild(el("div", { className: "hero-drawer-kicker", text: "CODE-TRUTH & MATH DRAWER" }));',
    '      drawerSlot.appendChild(el("p", { style: "font-size:12.5px;color:var(--ink-muted);margin:0;", text: tr("点击或悬停左侧总览图模块，检视对应的胜出源码锚点、数学公式与消融增益。", "Click or hover a module on the canvas to inspect its anchored winning code, governing math, and ablation delta.") }));',
    '      return;',
    '    }',
    '    var isPinned = HERO_UI.pinnedModuleId === activeMod.id, anchor = activeMod.codeAnchor || {};',
    '    var locStr = anchor.file ? (anchor.file + (anchor.lineStart ? ":L" + anchor.lineStart + "\\u2013L" + anchor.lineEnd : "") + (anchor.symbol ? " \\u00b7 " + anchor.symbol : "")) : tr("未声明源码路径", "No source path declared");',
    '    drawerSlot.appendChild(el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;" }, [',
    '      el("span", { className: "hero-drawer-kicker", text: isPinned ? tr("CODE-TRUTH · 已锁定模块", "CODE-TRUTH · PINNED MODULE") : tr("CODE-TRUTH · 模块检视", "CODE-TRUTH · MODULE INSPECTOR") }),',
    '      el("div", { style: "display:flex;gap:5px;align-items:center;" }, [activeMod.panel ? el("span", { className: "badge num", text: activeMod.panel }) : null, el("span", { className: anchor.anchorVerified ? "badge badge-pos num" : "badge num", "data-hero-drawer-verified": anchor.anchorVerified ? "true" : "false", text: anchor.anchorVerified ? "1:1 VERIFIED" : activeMod.id })])',
    '    ]));',
    '    drawerSlot.appendChild(el("h3", { className: "hero-drawer-title", text: activeMod.label + " (" + activeMod.id + ")" }));',
    '    drawerSlot.appendChild(el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;" }, [',
    '      el("span", { className: "num", "data-hero-drawer-anchor": locStr, style: "font-size:11.5px;color:var(--data-ours);word-break:break-all;", text: locStr }),',
    '      anchor.file ? el("button", { type: "button", className: "btn", "data-action": "hero-copy-code-path", text: tr("复制路径", "Copy Path"), onclick: function() { copyTextToClipboard(anchor.file + (anchor.lineStart ? ":" + anchor.lineStart : ""), "Code Anchor"); } }) : null',
    '    ]));',
    '    if (anchor.excerpt) drawerSlot.appendChild(el("pre", { className: "pre-clean num hero-code-pre", text: anchor.excerpt }));',
    '    if (activeMod.formulaLatex) drawerSlot.appendChild(el("div", { className: "hero-kv-block" }, [',
    '      el("div", { style: "display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;" }, [el("span", { className: "hero-drawer-kicker", text: tr("核心控制方程 (LaTeX)", "Governing Equation (LaTeX)") }), el("button", { type: "button", className: "btn", "data-action": "hero-copy-formula", style: "padding:1px 7px;font-size:11px;", text: "Copy", onclick: function() { copyTextToClipboard(activeMod.formulaLatex, "Module LaTeX"); } })]),',
    '      el("div", { className: "num", style: "font-size:12px;color:var(--ink);", text: activeMod.formulaLatex })',
    '    ]));',
    '    if (activeMod.tensorIn || activeMod.tensorOut) drawerSlot.appendChild(el("div", { className: "hero-kv-block" }, [el("div", { className: "hero-drawer-kicker", text: tr("张量形状契约", "Tensor Shape Contract") }), el("div", { className: "num", style: "font-size:12px;color:var(--ink-secondary);margin-top:2px;", text: (activeMod.tensorIn ? activeMod.tensorIn + " \\u2192 " : "") + (activeMod.tensorOut || "—") })]));',
    '    if (activeMod.ablationDelta) drawerSlot.appendChild(el("div", { className: "hero-kv-block" }, [el("div", { className: "hero-drawer-kicker", text: tr("消融实证贡献", "Ablation Causal Delta") }), el("div", { className: "num", style: "font-size:12px;font-weight:600;color:var(--status-pos-ink);margin-top:2px;", text: activeMod.ablationDelta })]));',
    '  }',
    '  function renderLayer1_5HeroStudio(shell, topic) {',
    '    var hero = topic && topic.heroOverview; if (!hero) return;',
    '    var sec = el("section", { className: "layer-section hero-studio-section", id: "layer-1-5-hero-studio" });',
    '    if (hero.state === "dormant_exploration") {',
    '      sec.appendChild(el("div", { className: "hero-dormant-banner", "data-hero-state": "dormant_exploration" }, [',
    '        el("span", { text: tr("LAYER 1.5 · 方法总览图工作台 — 探索期静默 (0-Token)：待课题收敛进入结题阶段后，由 @res-illustrator 1:1 锚定胜出代码生成 Figure 1。", "LAYER 1.5 · HERO OVERVIEW STUDIO — Exploration Dormant (0-Token): Activates at finalization when @res-illustrator anchors Figure 1 to winning code.") }),',
    '        el("span", { className: "badge num", text: "STYLE DEFAULT: " + (hero.stylePreset || "nature-gigapath") })',
    '      ])); shell.appendChild(sec); return;',
    '    }',
    '    sec.appendChild(el("div", { className: "layer-header" }, [',
    '      el("div", {}, [el("div", { className: "layer-tag", text: tr("LAYER 1.5 · 顶刊首图可编辑矢量与源码锚定工作台", "LAYER 1.5 · HERO OVERVIEW INTERACTIVE STUDIO") }), el("h2", { className: "layer-title", text: tr("Figure 1 方法总览图 · 6 层语义矢量检视与 1:1 胜出源码抽屉", "Figure 1 Method Overview · 6-Layer Vector Canvas & 1:1 Code-Truth Inspector") })]),',
    '      hero.relSvgPath ? el("span", { className: "badge num", text: hero.relSvgPath }) : null',
    '    ]));',
    '    if (hero.state === "loading") { sec.appendChild(el("div", { className: "hero-skeleton-stage", "aria-busy": "true", "data-hero-state": "loading", text: tr("正在合成 Stage-1 视觉母版与 6 层精确矢量 SVG…", "Synthesizing Stage-1 visual draft and 6-layer editable vector SVG...") })); shell.appendChild(sec); return; }',
    '    if (hero.state === "error") {',
    '      sec.appendChild(el("div", { className: "hero-error-box", "data-hero-state": "error" }, [',
    '        el("div", {}, [el("strong", { className: "num", text: "[" + (hero.errorCode || "E_HERO_STUDIO") + "] " }), el("span", { text: hero.message || tr("总览图产物校验未通过，已隔离于 Layer 1.5。", "Hero Overview artifact failed validation and is isolated inside Layer 1.5.") })]),',
    '        hero.relSvgPath ? el("button", { type: "button", className: "btn", "data-action": "hero-copy-error-path", text: tr("复制相对路径", "Copy Relative Path"), onclick: function() { copyTextToClipboard(hero.relSvgPath, "Hero SVG Path"); } }) : null',
    '      ])); shell.appendChild(sec); return;',
    '    }',
    '    if (HERO_UI.curtainTopic !== topic.topicId) { HERO_UI.curtainTopic = topic.topicId; HERO_UI.curtainPct = 0; }',
    '    var totalMods = Number(hero.totalModulesCount || 0), anchoredMods = Number(hero.anchoredModulesCount || 0), anchorOk = totalMods > 0 && anchoredMods === totalMods;',
    '    var badgesRow = el("div", { className: "hero-badges-row" }, [',
    '      el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;" }, [',
    '        el("span", { className: (anchorOk ? "badge badge-pos" : "badge badge-warn") + " num", "data-hero-badge": "code-anchored", text: "CODE-ANCHORED 1:1 (" + anchoredMods + "/" + totalMods + " Modules)" }),',
    '        el("span", { className: "badge badge-pos num", "data-hero-badge": "editable-svg", text: (hero.semanticLayerCount || 6) + "-LAYER EDITABLE SVG" }),',
    '        el("span", { className: "badge num", "data-hero-badge": "style-preset", text: "STYLE: " + (hero.stylePreset || "nature-gigapath") + (hero.layoutArchetype ? " \\u00b7 " + hero.layoutArchetype : "") }),',
    '        el("span", { className: statusBadgeClass(hero.artVerdict) + " num", "data-hero-badge": "art-verdict", text: "ART_VERDICT: " + (hero.artVerdict || "PENDING") })',
    '      ]),',
    '      !hero.stage1DraftDataUri ? el("span", { className: "badge num", "data-hero-badge": "parametric-mode", text: "Pure Parametric Vector Mode" }) : null',
    '    ]);',
    '    var relayHint = hero.unconfiguredRelayNotice ? el("div", { className: "hero-relay-hint", "data-hero-notice": "unconfigured-relay" }, [',
    '      el("span", { text: tr("当前以 Tier-3 纯参数化矢量模式渲染（未配置第三方生图中转 API）。如需 Stage-1 AI 视觉草图双引擎融合，可按需配置：", "Rendered in Tier-3 Pure Parametric Vector Mode (third-party image relay unconfigured). Optional dual-engine relay setup:") }),',
    '      el("button", { type: "button", className: "btn num", "data-action": "hero-copy-relay-cmd", text: "/eureka-research-swarm:overview --configure-provider", onclick: function() { copyTextToClipboard("/eureka-research-swarm:overview --configure-provider", "Relay Setup Command"); } })',
    '    ]) : null;',
    '    var drawerSlot = el("aside", { className: "hero-code-drawer", "aria-label": "Code-Truth and Math Inspector" }), clearPinSlot = el("div", { className: "hero-pin-slot" }), svgDomNode = null, overlayEl = null;',
    '    var onSelectMod = function(modId) { HERO_UI.pinnedModuleId = HERO_UI.pinnedModuleId === modId ? "" : modId; UI.heroMod = HERO_UI.pinnedModuleId; syncHashFromState(true); applyHeroStageVisualState(svgDomNode, hero, drawerSlot, clearPinSlot, onSelectMod); };',
    '    var onHoverMod = function(modId) { HERO_UI.hoveredModuleId = modId || ""; applyHeroStageVisualState(svgDomNode, hero, drawerSlot, clearPinSlot, onSelectMod); };',
    '    var zoomOpts = ["fit", "100", "150", "200"].map(function(z) { return el("button", { type: "button", className: "seg-opt num" + (HERO_UI.zoom === z ? " active" : ""), "data-hero-zoom": z, text: z === "fit" ? "Fit" : z + "%", onclick: function() { HERO_UI.zoom = z; renderAll(); } }); });',
    '    var curtainCtrl = null;',
    '    if (hero.stage1DraftDataUri) {',
    '      var pctLabel = el("span", { className: "num", "data-hero-curtain-val": "1", text: HERO_UI.curtainPct + "%" });',
    '      var rangeInput = el("input", { type: "range", className: "hero-curtain-slider", min: "0", max: "100", value: String(HERO_UI.curtainPct), "aria-label": tr("Stage-1 AI 视觉母版与可编辑矢量对比卷帘", "Stage-1 AI Draft vs Editable Vector Split Curtain"), "data-action": "hero-curtain-range", oninput: function(ev) { var nextPct = Math.max(0, Math.min(100, Number(ev && ev.target ? ev.target.value : 0))); HERO_UI.curtainPct = nextPct; pctLabel.textContent = nextPct + "%"; if (overlayEl) overlayEl.setAttribute("style", "--curtain-pct:" + nextPct + "%;"); } });',
    '      curtainCtrl = el("label", { className: "hero-curtain-ctrl" }, [el("span", { text: tr("Stage-1 母版 \\u21c4 矢量", "Stage-1 \\u21c4 Vector") }), rangeInput, pctLabel]);',
    '    }',
    '    var controlsBar = el("div", { className: "hero-controls-bar hero-toolbar-row" }, [',
    '      el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:8px;" }, [el("div", { className: "seg-switch", role: "group", "aria-label": "Hero Canvas Zoom" }, zoomOpts), curtainCtrl]),',
    '      el("div", { style: "display:flex;flex-wrap:wrap;align-items:center;gap:6px;" }, [',
    '        el("button", { type: "button", className: "btn" + (HERO_UI.bw ? " btn-active" : ""), "data-action": "hero-toggle-bw", "aria-pressed": HERO_UI.bw ? "true" : "false", text: HERO_UI.bw ? tr("退出黑白打印核验 (B&W ON)", "B&W Print Check: ON") : tr("黑白打印核验 (B&W Print Check)", "B&W Print Check"), onclick: function() { HERO_UI.bw = !HERO_UI.bw; renderAll(); } }),',
    '        el("button", { type: "button", className: "btn" + (HERO_UI.xray ? " btn-active" : ""), "data-action": "hero-toggle-xray", "aria-pressed": HERO_UI.xray ? "true" : "false", text: HERO_UI.xray ? "X-Ray: ON" : tr("X-Ray 矢量线框", "X-Ray Wireframe"), onclick: function() { HERO_UI.xray = !HERO_UI.xray; renderAll(); } })',
    '      ])',
    '    ]);',
    '    var layerPills = HERO_LAYERS_META.map(function(lm) { var visible = !HERO_UI.hiddenLayers[lm.id]; return el("button", { type: "button", className: "hero-layer-pill num" + (visible ? " active" : ""), "data-hero-layer": lm.id, "aria-pressed": visible ? "true" : "false", text: tr(lm.zh, lm.en), onclick: function() { HERO_UI.hiddenLayers[lm.id] = !HERO_UI.hiddenLayers[lm.id]; renderAll(); } }); });',
    '    var layersBar = el("div", { className: "hero-layers-bar" }, [',
    '      el("div", { style: "display:flex;flex-wrap:wrap;gap:5px;align-items:center;" }, [el("span", { style: "font-size:11.5px;color:var(--ink-muted);margin-right:4px;", text: tr("语义图层开关：", "Semantic SVG Layers:") })].concat(layerPills)),',
    '      clearPinSlot',
    '    ]);',
    '    var zoomWidthStyle = HERO_UI.zoom === "150" ? "width:150%;" : (HERO_UI.zoom === "200" ? "width:200%;" : (HERO_UI.zoom === "100" ? "min-width:920px;width:100%;" : "width:100%;"));',
    '    var stageStack = el("div", { className: "hero-stage-stack hero-svg-mount", style: zoomWidthStyle });',
    '    if (HERO_UI.bw && hero.grayDataUri) {',
    '      stageStack.appendChild(el("img", { className: "hero-bw-raster", src: hero.grayDataUri, alt: hero.captionTitle || "Figure 1 B&W Print Check" }));',
    '    } else if (hero.svgTree) {',
    '      svgDomNode = mountHeroSvgTree(hero.svgTree, onSelectMod, onHoverMod);',
    '      if (svgDomNode) stageStack.appendChild(svgDomNode);',
    '      if (hero.stage1DraftDataUri) {',
    '        overlayEl = el("div", { className: "hero-stage1-overlay", style: "--curtain-pct:" + HERO_UI.curtainPct + "%;" }, [el("img", { src: hero.stage1DraftDataUri, alt: "Stage-1 Visual Draft" })]);',
    '        stageStack.appendChild(overlayEl);',
    '      }',
    '    }',
    '    var printMat = el("div", { className: "hero-print-mat" + (HERO_UI.xray ? " hero-xray-mode" : "") + (HERO_UI.bw && !hero.grayDataUri ? " is-bw-fallback" : ""), "data-hero-stage": "print-mat", onclick: function() { if (HERO_UI.pinnedModuleId) onSelectMod(""); } }, [stageStack]);',
    '    applyHeroStageVisualState(svgDomNode, hero, drawerSlot, clearPinSlot, onSelectMod);',
    '    var fmtBtns = (Array.isArray(hero.formats) ? hero.formats : []).map(function(f) {',
    '      if (f.inlineSvg && hero.svgMarkup) return el("button", { type: "button", className: "btn num", "data-hero-download": "svg", text: "\\u2193 .svg", onclick: function() { triggerTextBlobDownload(hero.svgMarkup, "image/svg+xml;charset=utf-8", topic.topicId + "_fig1_method_overview.svg"); } });',
    '      if (f.dataUri) return el("a", { className: "btn num", href: f.dataUri, download: topic.topicId + "_fig1_method_overview." + f.ext, text: "\\u2193 " + f.label });',
    '      return el("button", { type: "button", className: "btn num", text: f.label + " (path)", onclick: function() { copyTextToClipboard(f.relPath, f.label + " path"); } });',
    '    });',
    '    var exportBar = el("div", { className: "hero-export-bar" }, [',
    '      el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;align-items:center;" }, [el("span", { style: "font-size:11.5px;color:var(--ink-muted);", text: tr("出版级多格式交付：", "Publication Formats:") })].concat(fmtBtns)),',
    '      el("div", { style: "display:flex;flex-wrap:wrap;gap:6px;" }, [el("button", { type: "button", className: "btn", "data-action": "hero-copy-figure-star", text: tr("复制双栏 LaTeX figure*", "Copy LaTeX figure*"), onclick: function() { copyTextToClipboard(buildHeroFigureStarLatex(hero), "LaTeX figure*"); } })])',
    '    ]);',
    '    var captionBox = el("div", { className: "hero-caption-box" }, [el("strong", { text: "Figure 1 | " + (hero.captionTitle || "") + (/[.!?]$/.test(hero.captionTitle || "") ? " " : ". ") }), el("span", { text: hero.captionBody || "" })]);',
    '    sec.appendChild(el("div", { className: "hero-studio-frame", "data-hero-state": "ready" }, [badgesRow, relayHint, controlsBar, layersBar, el("div", { className: "hero-workspace-grid hero-studio-grid" }, [printMat, drawerSlot]), exportBar, captionBox]));',
    '    shell.appendChild(sec);',
    '  }',
  ].join('\n');
}

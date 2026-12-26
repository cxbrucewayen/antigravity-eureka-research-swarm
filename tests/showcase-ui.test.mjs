import { RELEASE_HOOK_COUNT } from './release-fixture.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import * as vm from 'node:vm';

import {
  CANONICAL_GITHUB_GIT_URL,
  CANONICAL_GITHUB_URL,
  REQUIRED_DOM_IDS,
  buildStandaloneBundle,
  validateShowcaseHtml,
} from '../scripts/build-showcase.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const INDEX_HTML_PATH = path.join(DOCS_DIR, 'index.html');
const STANDALONE_HTML_PATH = path.join(DOCS_DIR, 'eureka-showcase-standalone.html');
const CSS_PATH = path.join(DOCS_DIR, 'css', 'liquid-glass.css');
const LOGO_SVG_PATH = path.join(DOCS_DIR, 'assets', 'logo.svg');
const DATA_JS_PATH = path.join(DOCS_DIR, 'js', 'showcase-data.js');
const APP_JS_PATH = path.join(DOCS_DIR, 'js', 'showcase-app.js');
const BUILD_SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'build-showcase.mjs');

function loadShowcaseDataset() {
  const code = fs.readFileSync(DATA_JS_PATH, 'utf8');
  const ctx = { window: {} };
  vm.runInNewContext(code, ctx, { filename: 'showcase-data.js' });
  return ctx.window.EUREKA_SHOWCASE_DATA;
}

function assertDeepFrozen(value, seen = new WeakSet(), trail = 'root') {
  if (!value || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  assert.equal(Object.isFrozen(value), true, `Expected Object.isFrozen at ${trail}`);
  for (const key of Object.keys(value)) {
    assertDeepFrozen(value[key], seen, `${trail}.${key}`);
  }
}

/**
 * Lightweight, zero-dependency DOM harness matching all compound selectors
 * (`#id`, `.cls`, `[attr]`, and comma-separated selector lists) used by `showcase-app.js`.
 */
function createMinimalShowcaseDom({ htmlSource, throwOnStorage = false } = {}) {
  const listeners = new Map();

  function matchesSingleSelector(el, rawSel) {
    const sel = rawSel.trim();
    if (!sel || !el || el.nodeType !== 1) return false;
    const idMatches = [...sel.matchAll(/#([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
    for (const id of idMatches) {
      if (el.id !== id) return false;
    }
    const classMatches = [...sel.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1]);
    for (const cls of classMatches) {
      if (!el.classList.contains(cls)) return false;
    }
    const attrMatches = [...sel.matchAll(/\[([a-zA-Z0-9_:-]+)(?:=["']?([^"'\]]+)["']?)?\]/g)];
    for (const m of attrMatches) {
      const attrName = m[1];
      const attrVal = m[2];
      if (!el.hasAttribute(attrName)) return false;
      if (attrVal !== undefined && el.getAttribute(attrName) !== attrVal) return false;
    }
    return idMatches.length > 0 || classMatches.length > 0 || attrMatches.length > 0;
  }

  function matchesSelector(el, selectorList) {
    return String(selectorList)
      .split(',')
      .some((part) => matchesSingleSelector(el, part));
  }

  class MiniClassList {
    constructor(owner) {
      this._owner = owner;
      this._set = new Set();
    }
    _syncFromString(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _toString() {
      return [...this._set].join(' ');
    }
    add(...tokens) {
      for (const t of tokens) if (t) this._set.add(t);
    }
    remove(...tokens) {
      for (const t of tokens) this._set.delete(t);
    }
    contains(token) {
      return this._set.has(token);
    }
    toggle(token, force) {
      const shouldAdd = force !== undefined ? Boolean(force) : !this._set.has(token);
      if (shouldAdd) this._set.add(token);
      else this._set.delete(token);
      return shouldAdd;
    }
  }

  class MiniElement {
    constructor(tagName, namespaceURI = null) {
      this.nodeType = 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.namespaceURI = namespaceURI;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this.classList = new MiniClassList(this);
      this._text = '';
      this.value = '';
      this.type = '';
      this.offsetLeft = 8;
      this.offsetTop = 4;
      this.offsetWidth = 96;
      this.offsetHeight = 34;
      this.scrollWidth = 300;
      this.clientWidth = 300;
      this.scrollLeft = 0;
      this._listeners = new Map();
      this.style = {
        _props: new Map(),
        setProperty(k, v) {
          this._props.set(k, String(v));
        },
        getPropertyValue(k) {
          return this._props.get(k) || '';
        },
      };
    }
    get id() {
      return this._attrs.get('id') || '';
    }
    set id(v) {
      if (v === undefined || v === null || v === '') this._attrs.delete('id');
      else this._attrs.set('id', String(v));
    }
    get className() {
      return this.classList._toString();
    }
    set className(v) {
      this.classList._syncFromString(v);
      this._attrs.set('class', this.classList._toString());
    }
    get lang() {
      return this._attrs.get('lang') || '';
    }
    set lang(v) {
      this._attrs.set('lang', String(v));
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get textContent() {
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._text = v === undefined || v === null ? '' : String(v);
    }
    setAttribute(name, val) {
      const s = String(val);
      this._attrs.set(name, s);
      if (name === 'class') this.classList._syncFromString(s);
    }
    getAttribute(name) {
      if (name === 'class') return this.classList._toString() || null;
      return this._attrs.has(name) ? this._attrs.get(name) : null;
    }
    hasAttribute(name) {
      if (name === 'class') return this.classList._toString().length > 0;
      return this._attrs.has(name);
    }
    removeAttribute(name) {
      this._attrs.delete(name);
      if (name === 'class') this.classList._syncFromString('');
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (matchesSelector(child, selector)) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 320, height: 180 };
    }
    scrollTo({ left = 0 } = {}) {
      this.scrollLeft = left;
    }
    focus() {
      documentObj.activeElement = this;
    }
    select() {}
    setSelectionRange() {}
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
  }

  const documentElement = new MiniElement('html');
  documentElement.setAttribute('lang', 'zh-CN');
  documentElement.setAttribute('data-theme', 'daylight');
  const head = new MiniElement('head');
  const body = new MiniElement('body');
  documentElement.appendChild(head);
  documentElement.appendChild(body);

  // Hydrate all tags carrying id= or data-* attributes from docs/index.html into body so all 43 IDs + controls exist
  const openTagRe = /<([a-zA-Z0-9-]+)\b([^>]*)>/g;
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*["']([^"']*)["']/g;
  const createdById = new Map();

  for (const m of String(htmlSource || '').matchAll(openTagRe)) {
    const tag = m[1].toLowerCase();
    if (['html', 'head', 'body', 'meta', 'link', 'script', 'title'].includes(tag)) continue;
    const attrText = m[2] || '';
    const attrs = {};
    for (const am of attrText.matchAll(attrRe)) {
      attrs[am[1]] = am[2];
    }
    const hasRelevantAttr =
      attrs.id ||
      Object.keys(attrs).some((k) => k.startsWith('data-')) ||
      (attrs.class && /(?:capsule-thumb|seg-btn|liquid-segmented|liquid-card|host-pill)/.test(attrs.class));
    if (!hasRelevantAttr) continue;

    const node = new MiniElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      node.setAttribute(k, v);
    }
    body.appendChild(node);
    if (attrs.id) createdById.set(attrs.id, node);
  }

  // Nest segmented buttons & capsule thumbs inside their parent segmented bars for accurate thumb/button queries
  function attachSegmentedChildren(barId, childAttr) {
    const bar = createdById.get(barId);
    if (!bar) return;
    bar.appendChild(new MiniElement('span'));
    bar.children[bar.children.length - 1].className = 'capsule-thumb';
    for (const child of [...body.children]) {
      if (child !== bar && child.hasAttribute(childAttr)) {
        bar.appendChild(child);
      }
    }
  }
  attachSegmentedChildren('lang-toggle', 'data-set-lang');
  attachSegmentedChildren('phase-tabs', 'data-phase');
  attachSegmentedChildren('thinking-mode-tabs', 'data-thinking-mode');
  attachSegmentedChildren('portal-layer-tabs', 'data-portal-layer');
  attachSegmentedChildren('agent-group-tabs', 'data-agent-group');
  attachSegmentedChildren('domain-tabs', 'data-domain');
  const hostBar = createdById.get('host-tabs');
  if (hostBar) {
    for (const child of [...body.children]) {
      if (child !== hostBar && child.hasAttribute('data-host')) {
        hostBar.appendChild(child);
      }
    }
  }

  const storageMap = new Map();
  let lastCopiedText = '';

  const localStorageObj = {
    getItem(k) {
      if (throwOnStorage) {
        throw new Error('SecurityError: Failed to read localStorage under strict file:// origin');
      }
      return storageMap.has(k) ? storageMap.get(k) : null;
    },
    setItem(k, v) {
      if (throwOnStorage) {
        throw new Error('SecurityError: Failed to write localStorage under strict file:// origin');
      }
      storageMap.set(k, String(v));
    },
  };

  const documentObj = {
    readyState: 'complete',
    documentElement,
    head,
    body,
    activeElement: body,
    fonts: { ready: { then(cb) { cb(); } } },
    createElement(tag) {
      return new MiniElement(tag);
    },
    createElementNS(ns, tag) {
      return new MiniElement(tag, ns);
    },
    getElementById(id) {
      if (documentElement.id === id) return documentElement;
      return documentElement.querySelector(`#${id}`);
    },
    querySelectorAll(sel) {
      return documentElement.querySelectorAll(sel);
    },
    querySelector(sel) {
      return documentElement.querySelector(sel);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    execCommand(cmd) {
      if (cmd === 'copy' && documentObj.activeElement && documentObj.activeElement.value) {
        lastCopiedText = documentObj.activeElement.value;
        return true;
      }
      return false;
    },
  };

  const windowObj = {
    document: documentObj,
    localStorage: localStorageObj,
    isSecureContext: false,
    navigator: {},
    matchMedia() {
      return { matches: false, addEventListener() {} };
    },
    requestAnimationFrame(cb) {
      cb();
      return 1;
    },
    addEventListener() {},
  };

  function dispatchClick(targetEl) {
    assert.ok(targetEl, 'dispatchClick requires a valid target element');
    const handlers = listeners.get('click') || [];
    for (const fn of handlers) {
      fn({ target: targetEl, preventDefault() {} });
    }
  }

  return {
    window: windowObj,
    document: documentObj,
    dispatchClick,
    getLastCopiedText: () => lastCopiedText,
  };
}

test('T282: build-showcase.mjs --check passes (0 errors) and docs/eureka-showcase-standalone.html is byte-fresh with all 5 docs sources', () => {
  for (const requiredFile of [
    INDEX_HTML_PATH,
    CSS_PATH,
    LOGO_SVG_PATH,
    DATA_JS_PATH,
    APP_JS_PATH,
    STANDALONE_HTML_PATH,
  ]) {
    assert.equal(fs.existsSync(requiredFile), true, `Missing showcase source/bundle: ${requiredFile}`);
  }

  const checkRun = spawnSync(process.execPath, [BUILD_SCRIPT_PATH, '--check'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(
    checkRun.status,
    0,
    `build-showcase.mjs --check failed:\nSTDOUT: ${checkRun.stdout}\nSTDERR: ${checkRun.stderr}`
  );
  assert.match(checkRun.stdout, /\[build-showcase --check\] PASS/);

  const rebuilt = buildStandaloneBundle({ rootDir: REPO_ROOT, allowPartial: false });
  assert.equal(rebuilt.partial, false);
  const diskHtml = fs.readFileSync(STANDALONE_HTML_PATH, 'utf8');
  assert.equal(
    Buffer.compare(Buffer.from(diskHtml, 'utf8'), Buffer.from(rebuilt.html, 'utf8')),
    0,
    'docs/eureka-showcase-standalone.html must be 100% byte-fresh with docs/{index.html,css/liquid-glass.css,assets/logo.svg,js/showcase-data.js,js/showcase-app.js}'
  );

  // Negative check: stale bundle on disk is rejected by --check
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eureka-showcase-t282-'));
  try {
    const staleOut = path.join(tmpDir, 'stale-standalone.html');
    fs.writeFileSync(staleOut, `${diskHtml}\n<!-- drifted -->`, 'utf8');
    const staleCheck = spawnSync(process.execPath, [BUILD_SCRIPT_PATH, '--check', '--out', staleOut], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    });
    assert.notEqual(staleCheck.status, 0, 'Expected --check to reject stale standalone bundle');
    assert.match(staleCheck.stderr, /STALE_STANDALONE_BUNDLE/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('T283: Zero external CDN dependencies and strict GitHub-only external link policy across source & standalone HTML', () => {
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const standaloneHtml = fs.readFileSync(STANDALONE_HTML_PATH, 'utf8');
  const cssText = fs.readFileSync(CSS_PATH, 'utf8');

  assert.deepEqual(
    validateShowcaseHtml(indexHtml, { label: 'docs/index.html', isStandalone: false }),
    []
  );
  assert.deepEqual(
    validateShowcaseHtml(standaloneHtml, { label: 'docs/eureka-showcase-standalone.html', isStandalone: true }),
    []
  );

  // Zero remote @import or url(http...) fonts/assets in liquid-glass.css
  assert.equal(/@import\s+(?:url\s*\()?\s*["']?\s*(?:https?:\/\/|\/\/)/i.test(cssText), false);
  assert.equal(/url\s*\(\s*["']?\s*(?:https?:\/\/|\/\/)/i.test(cssText), false);

  for (const [label, html] of [
    ['docs/index.html', indexHtml],
    ['docs/eureka-showcase-standalone.html', standaloneHtml],
  ]) {
    // 0 external <link>, <script>, <img>, <iframe>
    const externalAssetMatches = [
      ...html.matchAll(/<(?:link|script|img|iframe)\b[^>]*?\b(?:src|href)\s*=\s*["']\s*(?:https?:\/\/|\/\/)[^"']*["'][^>]*>/gi),
    ];
    assert.equal(externalAssetMatches.length, 0, `${label} must have 0 external CDN tags`);

    // Every clickable external <a href="http(s)://..."> points strictly to CANONICAL_GITHUB_URL
    const externalAnchors = [...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)]
      .map((m) => m[1].trim())
      .filter((href) => /^(?:https?:\/\/|\/\/)/i.test(href));
    assert.ok(externalAnchors.length >= 2, `${label} should expose clickable GitHub links`);
    for (const href of externalAnchors) {
      assert.equal(
        href,
        CANONICAL_GITHUB_URL,
        `${label} contains non-GitHub clickable external link: ${href}`
      );
    }
  }

  // Negative check: validator catches rogue CDN <script> and non-GitHub <a href>
  const poisonedHtml = indexHtml
    .replace('</head>', '<script src="https://cdn.jsdelivr.net/npm/ rogue.js"></script></head>')
    .replace('</body>', '<a href="https://example.org/docs">Bad Link</a></body>');
  const poisonErrors = validateShowcaseHtml(poisonedHtml, { label: 'poisoned', isStandalone: false });
  assert.ok(poisonErrors.some((e) => e.includes('External CDN/remote asset forbidden')));
  assert.ok(poisonErrors.some((e) => e.includes('Unauthorized external <a href="https://example.org/docs">')));
});

test('T284: Complete bilingual (zh & en) dataset integrity in window.EUREKA_SHOWCASE_DATA across all domain counts and tactics', () => {
  const data = loadShowcaseDataset();
  assert.ok(data && typeof data === 'object', 'window.EUREKA_SHOWCASE_DATA must be defined');
  assertDeepFrozen(data);

  // 1. 100% matching i18n keys between zh and en
  const zhKeys = Object.keys(data.i18n.zh).sort();
  const enKeys = Object.keys(data.i18n.en).sort();
  assert.ok(zhKeys.length >= 50, `Expected rich i18n dictionary, found ${zhKeys.length} keys`);
  assert.deepEqual(zhKeys, enKeys, 'i18n.zh and i18n.en must have 100% identical key sets');
  for (const k of zhKeys) {
    assert.ok(String(data.i18n.zh[k]).trim().length > 0, `Empty zh translation for "${k}"`);
    assert.ok(String(data.i18n.en[k]).trim().length > 0, `Empty en translation for "${k}"`);
  }

  // 2. Every data-i18n attribute in docs/index.html exists in both zh and en
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const domI18nKeys = [...new Set([...indexHtml.matchAll(/\bdata-i18n\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]))];
  assert.ok(domI18nKeys.length >= 40, `Expected static data-i18n attributes in docs/index.html`);
  for (const key of domI18nKeys) {
    assert.equal(Object.hasOwn(data.i18n.zh, key), true, `Missing zh i18n key for HTML data-i18n="${key}"`);
    assert.equal(Object.hasOwn(data.i18n.en, key), true, `Missing en i18n key for HTML data-i18n="${key}"`);
  }

  // 3. Exact architectural counts: 20 specialist roles (19 + 1 @user-liaison), 6 CS domains, 9 hosts, 4 phases, 3 portal layers, 18 M-01..M-18 tactics across 6 axes
  assert.equal(data.agents.length, 20, 'Must define 20 specialist roles (19 + 1 @user-liaison)');
  assert.equal(new Set(data.agents.map((a) => a.id)).size, 20, 'All 20 agent IDs must be unique');
  assert.ok(data.agents.some((a) => a.id === 'res-visualizer'), 'Must include @res-visualizer');
  assert.ok(
    data.agents.some((a) => a.id === 'res-illustrator' && a.group === 'evolution' && a.allow === 'work/overview/**'),
    'Must include @res-illustrator in evolution group owning work/overview/**'
  );
  assert.ok(
    data.agents.some((a) => a.id === 'res-theorist' && a.group === 'evolution' && a.allow === 'work/theory/**'),
    'Must include @res-theorist in evolution group owning work/theory/**'
  );
  assert.ok(data.agents.some((a) => a.id === 'res-art-critic' && a.group === 'audit'), 'Must include @res-art-critic in audit group');
  for (const ag of data.agents) {
    assert.ok(ag.title?.zh && ag.title?.en, `Agent ${ag.id} missing bilingual title`);
    assert.ok(ag.duty?.zh && ag.duty?.en, `Agent ${ag.id} missing bilingual duty`);
    assert.ok(String(ag.allow || '').trim().length > 0, `Agent ${ag.id} missing allow sandbox`);
    assert.ok(String(ag.deny || '').trim().length > 0, `Agent ${ag.id} missing deny sandbox`);
    assert.ok(String(ag.stopCode || '').trim().length > 0, `Agent ${ag.id} missing stopCode`);
  }

  assert.equal(data.domains.length, 6, 'Must define 6 CS research domains');
  assert.equal(new Set(data.domains.map((d) => d.id)).size, 6);

  assert.equal(data.hosts.length, 9, 'Must define 9 supported CLI/IDE hosts');
  assert.equal(new Set(data.hosts.map((h) => h.id)).size, 9);

  assert.equal(data.phases.length, 4, 'Must define 4 pipeline phases (Phase 0..3)');

  const portalLayers = ['advisor', 'student', 'paper'].filter((k) => Boolean(data.portalDemo?.[k]));
  assert.deepEqual(portalLayers, ['advisor', 'student', 'paper'], 'Must define all 3 portal layers');

  assert.equal(data.wisdomData.axes.length, 6, 'Wisdom Layer 1 must have 6 thinking axes');
  const tacticIds = [...data.wisdomData.axes].flatMap((ax) => [...ax.tactics].map((t) => String(t.id)));
  const expectedTactics = Array.from({ length: 18 }, (_, i) => `M-${String(i + 1).padStart(2, '0')}`);
  assert.deepEqual(tacticIds, expectedTactics, 'Wisdom Layer 1 must expose authentic M-01..M-18 tactics across 6 axes');

  // 4. Single-source version metadata, 3-Tier Lite / Standard / Ultra thinking modes, Objective Reviewer & 6-Bridge Radar bilingual integrity
  const expectedVerTag = `v${JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version}`;
  assert.equal(data.meta.version, expectedVerTag, `Showcase dataset meta.version must be ${expectedVerTag}`);
  assert.equal(data.meta.moduleCount, RELEASE_HOOK_COUNT);
  assert.equal(/\bv2\.8\.1\b/.test(indexHtml), false, 'docs/index.html must not contain stale v2.8.1 badge');
  assert.equal(/\bv2\.9\.0\b/.test(indexHtml), false, 'docs/index.html must not contain stale v2.9.0 badge');
  assert.equal(/\bv2\.9\.1\b/.test(indexHtml), false, 'docs/index.html must not contain stale v2.9.1 badge');
  assert.equal(/\bv3\.0\.0\b/.test(indexHtml), false, 'docs/index.html must not contain stale v3.0.0 badge');
  assert.equal(/\bv3\.2\.2\b/.test(indexHtml), false, 'docs/index.html must not contain stale v3.2.2 badge');
  assert.equal(/\bv3\.3\.0\b/.test(indexHtml), false, 'docs/index.html must not contain stale v3.3.0 badge');
  assert.match(indexHtml, new RegExp(`\\b${expectedVerTag.replace(/\./g, '\\.')}\\b`), `docs/index.html must display ${expectedVerTag} version badges`);

  assert.ok(
    data.thinkingModes?.lite && data.thinkingModes?.standard && data.thinkingModes?.ultra,
    'Must define all 3 thinkingModes: lite, standard, and ultra'
  );
  assert.equal(data.thinkingModes.lite.pillars.length, 3);
  assert.equal(data.thinkingModes.standard.pillars.length, 3);
  assert.equal(data.thinkingModes.ultra.pillars.length, 5);
  assert.equal(data.thinkingModes.ultra.salvageBox.length, 3, 'Ultra mode must include 3-line Salvage Box examples');
  for (const modeKey of ['lite', 'standard', 'ultra']) {
    const m = data.thinkingModes[modeKey];
    assert.ok(m.title?.zh && m.title?.en, `thinkingModes.${modeKey} missing bilingual title`);
    assert.ok(m.summary?.zh && m.summary?.en, `thinkingModes.${modeKey} missing bilingual summary`);
    assert.ok(m.command?.zh && m.command?.en, `thinkingModes.${modeKey} missing bilingual wake command`);
  }

  assert.ok(data.objectiveReviewer?.title?.zh && data.objectiveReviewer?.title?.en, 'Must define bilingual objectiveReviewer');
  assert.equal(data.objectiveReviewer.rules?.length, 3, 'objectiveReviewer must define 3 impartial calibration rules');
  assert.deepEqual([...data.objectiveReviewer.subtracks].map(String), [
    'llm-agent',
    'search-evo-mo',
    'rare-event-uncertainty',
    'physics-ai4sci',
    'multimodal-gen-video',
    'graph-equivariance',
    'rl-multiagent-online',
    'trust-privacy-unlearning',
  ]);

  assert.equal(data.sixBridges?.length, 6, 'Must define all 6 epistemic completeness bridges B1..B6');
  assert.deepEqual(
    [...data.sixBridges].map((b) => String(b.id)),
    ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']
  );
  for (const br of data.sixBridges) {
    assert.ok(br.title?.zh && br.title?.en, `Bridge ${br.id} missing bilingual title`);
    assert.ok(br.blindSpot?.zh && br.blindSpot?.en, `Bridge ${br.id} missing bilingual blindSpot`);
    assert.ok(br.action?.zh && br.action?.en, `Bridge ${br.id} missing bilingual action`);
  }
});

test('T285: XSS & file:// sandbox safety (0 innerHTML/outerHTML/insertAdjacentHTML/document.write/eval/new Function, try/catch localStorage, 0 ES module syntax)', () => {
  const appJs = fs.readFileSync(APP_JS_PATH, 'utf8');
  const dataJs = fs.readFileSync(DATA_JS_PATH, 'utf8');
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');

  // 1. Zero unsafe HTML sink or dynamic code evaluation in showcase-app.js & showcase-data.js
  for (const [label, src] of [
    ['showcase-app.js', appJs],
    ['showcase-data.js', dataJs],
  ]) {
    assert.equal(/\binnerHTML\b/.test(src), false, `Forbidden .innerHTML found in ${label}`);
    assert.equal(/\bouterHTML\b/.test(src), false, `Forbidden .outerHTML found in ${label}`);
    assert.equal(/\binsertAdjacentHTML\b/.test(src), false, `Forbidden insertAdjacentHTML found in ${label}`);
    assert.equal(/\bdocument\.write\b/.test(src), false, `Forbidden document.write found in ${label}`);
    assert.equal(/\beval\s*\(/.test(src), false, `Forbidden eval() found in ${label}`);
    assert.equal(/\bnew\s+Function\b/.test(src), false, `Forbidden new Function found in ${label}`);
  }

  // 2. Zero ES module import/export in docs/js/*.js and zero <script type="module"> in docs/index.html
  for (const [name, src] of [
    ['showcase-data.js', dataJs],
    ['showcase-app.js', appJs],
  ]) {
    assert.equal(/^\s*import\s+/m.test(src), false, `ES module import forbidden in ${name} (breaks file:// CORS)`);
    assert.equal(/^\s*export\s+/m.test(src), false, `ES module export forbidden in ${name} (breaks classic defer)`);
  }
  assert.equal(/<script\b[^>]*\btype\s*=\s*["']module["']/i.test(indexHtml), false);

  // 3. localStorage access in showcase-app.js is wrapped inside try/catch AND survives throwing file:// SecurityError at runtime
  const localStorageOccurrences = [...appJs.matchAll(/\blocalStorage\.(?:getItem|setItem|removeItem)\b/g)];
  assert.ok(localStorageOccurrences.length >= 2, 'Expected safeStorageGet/safeStorageSet helpers around localStorage');
  for (const match of localStorageOccurrences) {
    const windowAround = appJs.slice(Math.max(0, match.index - 140), Math.min(appJs.length, match.index + 180));
    assert.match(windowAround, /\btry\s*\{[\s\S]*localStorage\.[\s\S]*\}\s*catch\b/);
  }

  const sandboxEnv = createMinimalShowcaseDom({ htmlSource: indexHtml, throwOnStorage: true });
  const vmCtx = {
    window: sandboxEnv.window,
    document: sandboxEnv.document,
    navigator: sandboxEnv.window.navigator,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    WeakSet,
  };
  assert.doesNotThrow(() => {
    vm.runInNewContext(dataJs, vmCtx, { filename: 'showcase-data.js' });
    vm.runInNewContext(appJs, vmCtx, { filename: 'showcase-app.js' });
    sandboxEnv.dispatchClick(sandboxEnv.document.getElementById('theme-toggle'));
  });
  assert.equal(sandboxEnv.document.documentElement.getAttribute('data-theme'), 'midnight');
});

test('T286: Interactive DOM execution test, 43/43 shared DOM contract IDs, and iOS 26 Liquid Glass optical CSS tokens', () => {
  assert.equal(REQUIRED_DOM_IDS.length, 43, 'Contract requires exactly 43 shared DOM IDs');

  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const cssText = fs.readFileSync(CSS_PATH, 'utf8');
  const dataJs = fs.readFileSync(DATA_JS_PATH, 'utf8');
  const appJs = fs.readFileSync(APP_JS_PATH, 'utf8');

  for (const id of REQUIRED_DOM_IDS) {
    const idRe = new RegExp(`\\bid\\s*=\\s*["']${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`);
    assert.equal(idRe.test(indexHtml), true, `docs/index.html missing required DOM ID "${id}"`);
  }

  // Verify Apple iOS 26 Liquid Glass optical tokens, responsive layout guards & accessibility queries in liquid-glass.css
  assert.match(cssText, /--liquid-card\s*:/);
  assert.match(cssText, /\.liquid-card\b/);
  assert.match(cssText, /backdrop-filter\s*:/);
  assert.match(cssText, /-webkit-backdrop-filter\s*:/);
  assert.match(cssText, /data-theme="daylight"/);
  assert.match(cssText, /data-theme="midnight"/);
  assert.match(cssText, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/);
  assert.match(cssText, /#wisdom-axis-tabs\s*\{[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(cssText, /#agent-detail-panel\s+\.ei-inspector-grid\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(cssText, /#portal-url-bar\s*\{[\s\S]*?display:\s*block[\s\S]*?text-overflow:\s*ellipsis/);
  assert.match(cssText, /#hero-metrics\s*>\s*\.ei-badges-wrap\s*\{[\s\S]*?background:\s*none/);

  // Execute full interactive lifecycle in JSDOM-free VM
  const dom = createMinimalShowcaseDom({ htmlSource: indexHtml, throwOnStorage: false });
  const vmCtx = {
    window: dom.window,
    document: dom.document,
    navigator: dom.window.navigator,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    WeakSet,
  };
  vm.runInNewContext(dataJs, vmCtx, { filename: 'showcase-data.js' });
  vm.runInNewContext(appJs, vmCtx, { filename: 'showcase-app.js' });

  // 1. Initial boot rendered all 20 agents, 5 pain points, and Chinese hero copy
  assert.equal(dom.document.getElementById('pain-points-grid').children.length, 5);
  assert.equal(dom.document.getElementById('agents-grid').children.length, 20);

  // 2. Switch language zh -> en and verify Hero title & document lang update
  const enBtn = dom.document.querySelector('[data-set-lang="en"]');
  dom.dispatchClick(enBtn);
  assert.equal(dom.document.documentElement.lang, 'en');
  assert.equal(
    dom.document.getElementById('hero-title').textContent,
    vmCtx.window.EUREKA_SHOWCASE_DATA.i18n.en['hero.title']
  );

  // 3. Switch theme daylight -> midnight
  dom.dispatchClick(dom.document.getElementById('theme-toggle'));
  assert.equal(dom.document.documentElement.getAttribute('data-theme'), 'midnight');

  // 4. Switch pipeline simulator to Phase 2 and portal explorer to Student SVG + Paper LaTeX layers
  dom.dispatchClick(dom.document.querySelector('[data-phase="2"]'));
  assert.match(dom.document.getElementById('phase-swarm-pane').textContent, /MILESTONE_READY/);

  dom.dispatchClick(dom.document.querySelector('[data-portal-layer="student"]'));
  assert.ok(
    dom.document.getElementById('portal-stage-body').children.length > 0,
    'Student portal layer must render trajectory & A/B diff'
  );

  dom.dispatchClick(dom.document.querySelector('[data-portal-layer="paper"]'));
  assert.match(dom.document.getElementById('portal-stage-body').textContent, /\\begin\{tabular\}/);

  // 5. Filter agents to "audit" (3 blind-audit specialists incl. @res-art-critic) & "evolution" (7 wrap-up specialists incl. @res-illustrator & @res-theorist), then switch host to "codex"
  dom.dispatchClick(dom.document.querySelector('[data-agent-group="audit"]'));
  assert.equal(dom.document.getElementById('agents-grid').children.length, 3);
  dom.dispatchClick(dom.document.querySelector('[data-agent-group="evolution"]'));
  assert.equal(dom.document.getElementById('agents-grid').children.length, 7);
  dom.dispatchClick(dom.document.querySelector('[data-agent-id="res-illustrator"]'));
  assert.match(dom.document.getElementById('agent-detail-panel').textContent, /HERO_VISUAL_STATUS/);
  assert.match(dom.document.getElementById('agent-detail-panel').textContent, /work\/overview\/\*\*/);

  dom.dispatchClick(dom.document.querySelector('[data-host="codex"]'));
  assert.match(dom.document.getElementById('host-detail-card').textContent, /Codex/i);

  // 6. Switch Wisdom axis to 06 (index 5) and verify 2D capsule thumb coordinates (--thumb-x, --thumb-y, --thumb-w, --thumb-h)
  dom.dispatchClick(dom.document.querySelector('[data-wisdom-axis="5"]'));
  const axisBar = dom.document.getElementById('wisdom-axis-tabs');
  assert.ok(axisBar.style.getPropertyValue('--thumb-y').endsWith('px'));
  assert.ok(axisBar.style.getPropertyValue('--thumb-h').endsWith('px'));

  // 7. Trigger universal file:// copy fallback on #btn-copy-ai-install and verify Dynamic Island toast
  dom.dispatchClick(dom.document.getElementById('btn-copy-ai-install'));
  assert.match(dom.getLastCopiedText(), /node install\.mjs --doctor/);
  assert.equal(dom.document.getElementById('liquid-toast').getAttribute('data-visible'), 'true');
});

test('T287: LaTeX tabular export & evergreen AI install prompt accuracy', () => {
  const data = loadShowcaseDataset();
  const latex = data.portalDemo?.paper?.latex || '';

  assert.match(latex, /\\begin\{tabular\}/);
  assert.match(latex, /\\end\{tabular\}/);
  assert.match(latex, /\\toprule/);
  assert.match(latex, /\\midrule/);
  assert.match(latex, /\\bottomrule/);

  for (const lang of ['zh', 'en']) {
    const prompt = data.aiInstallPrompt?.[lang] || '';
    assert.ok(
      prompt.includes(CANONICAL_GITHUB_GIT_URL),
      `aiInstallPrompt.${lang} must reference ${CANONICAL_GITHUB_GIT_URL}`
    );
    assert.match(prompt, /\bnode install\.mjs\b/);
    assert.match(prompt, /\bnode install\.mjs --doctor\b/);
    assert.match(prompt, /plugin\/plugin\.json/);
    assert.match(prompt, /plugin\/skills\/eureka-research-swarm\/SKILL\.md/);

    const cliCmds = data.cliInstallCommands?.[lang] || '';
    assert.match(cliCmds, /\bnode install\.mjs\b/);
    assert.match(cliCmds, /\bnode install\.mjs --doctor\b/);
  }
});

test('T288: v3.2.2 Interactive 3-Tier Lite / Standard / Ultra Thinking Mode switcher, @res-illustrator Hero Overview Studio, Objective Reviewer & Phased 6-Bridge Radar (ZH & EN)', () => {
  const indexHtml = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const standaloneHtml = fs.readFileSync(STANDALONE_HTML_PATH, 'utf8');
  const dataJs = fs.readFileSync(DATA_JS_PATH, 'utf8');
  const appJs = fs.readFileSync(APP_JS_PATH, 'utf8');

  assert.match(standaloneHtml, /\bv3\.2\.2\b/, 'Standalone bundle must carry v3.2.2 version');
  assert.equal(/\bv2\.8\.1\b/.test(standaloneHtml), false, 'Standalone bundle must have 0 stale v2.8.1 strings');
  assert.equal(/\bv2\.9\.0\b/.test(standaloneHtml), false, 'Standalone bundle must have 0 stale v2.9.0 strings');
  assert.equal(/\bv2\.9\.1\b/.test(standaloneHtml), false, 'Standalone bundle must have 0 stale v2.9.1 strings');
  assert.equal(/\bv3\.0\.0\b/.test(standaloneHtml), false, 'Standalone bundle must have 0 stale v3.0.0 strings');

  const dom = createMinimalShowcaseDom({ htmlSource: indexHtml, throwOnStorage: false });
  const vmCtx = {
    window: dom.window,
    document: dom.document,
    navigator: dom.window.navigator,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    WeakSet,
  };
  vm.runInNewContext(dataJs, vmCtx, { filename: 'showcase-data.js' });
  vm.runInNewContext(appJs, vmCtx, { filename: 'showcase-app.js' });

  // 0. Verify 3 thinking mode tabs exist (lite, standard, ultra)
  const modeTabBtns = dom.document.getElementById('thinking-mode-tabs').querySelectorAll('[data-thinking-mode]');
  assert.equal(modeTabBtns.length, 3, 'Must render 3 interactive thinking mode tabs (lite, standard, ultra)');

  // 1. Default mode is Standard (loose-early / rigorous-late splitUnit/denominator/full-cost + honest heuristic + gear-shift button)
  const modeCard = dom.document.getElementById('thinking-mode-card');
  assert.equal(modeCard.getAttribute('data-active-mode'), 'standard');
  assert.match(modeCard.textContent, /--thinking-mode standard/);
  assert.match(modeCard.textContent, /splitUnit/);
  assert.match(modeCard.textContent, /heuristic/);
  assert.equal(dom.document.getElementById('ultra-salvage-box'), null);

  // 1b. Switch to Lite mode, verify high-freedom exploration & [ADVISORY], copy command, and gear-shift back to Standard
  const thinkTabsBar = dom.document.getElementById('thinking-mode-tabs');
  const liteBtn = thinkTabsBar.querySelector('[data-thinking-mode="lite"]');
  dom.dispatchClick(liteBtn);
  assert.equal(modeCard.getAttribute('data-active-mode'), 'lite');
  assert.match(modeCard.textContent, /--thinking-mode lite/);
  assert.match(modeCard.textContent, /\[ADVISORY\]/);
  assert.equal(dom.document.getElementById('ultra-salvage-box'), null);
  dom.dispatchClick(dom.document.querySelector('[data-copy-thinking-mode="lite"]'));
  assert.match(dom.getLastCopiedText(), /--thinking-mode lite/);

  const liteGearShiftBtn = modeCard.querySelector('.ei-gearshift-btn[data-thinking-mode="standard"]');
  assert.ok(liteGearShiftBtn, 'Lite card must expose gear-shift button to Standard');
  dom.dispatchClick(liteGearShiftBtn);
  assert.equal(modeCard.getAttribute('data-active-mode'), 'standard');

  // 2. Toggle to Ultra mode and verify Theory-Guided/Empirically-Decided, Micro-Probe, and Salvage Box render
  const ultraBtn = thinkTabsBar.querySelector('[data-thinking-mode="ultra"]');
  dom.dispatchClick(ultraBtn);
  assert.equal(modeCard.getAttribute('data-active-mode'), 'ultra');
  assert.match(modeCard.textContent, /--thinking-mode ultra/);
  assert.match(modeCard.textContent, /PSEUDO_BIONIC_METAPHOR_REJECTED/);
  assert.match(modeCard.textContent, /assumptionDeviations/);
  assert.match(modeCard.textContent, /理论引路、实测为王/);
  assert.match(modeCard.textContent, /ultra-probe/);
  const salvageBox = dom.document.getElementById('ultra-salvage-box');
  assert.ok(salvageBox, 'Ultra mode must render #ultra-salvage-box');
  assert.match(salvageBox.textContent, /废案打捞箱/);

  // 3. Copy Ultra command via file:// clipboard fallback
  dom.dispatchClick(dom.document.querySelector('[data-copy-thinking-mode="ultra"]'));
  assert.match(dom.getLastCopiedText(), /--thinking-mode ultra/);
  assert.match(dom.getLastCopiedText(), /--user-seed/);

  // 4. Test Phased 6-Bridge Radar & Objective @res-reviewer Callout (incl. 8 reviewer-only subtracks)
  const bridgeTiles = dom.document.querySelectorAll('[data-bridge-id]');
  assert.equal(bridgeTiles.length, 6, 'Must render 6 interactive bridge tiles B1..B6');
  dom.dispatchClick(dom.document.querySelector('[data-bridge-id="B6"]'));
  assert.match(dom.document.getElementById('bridge-detail-well').textContent, /E3 \/ R2/);

  const reviewerCallout = dom.document.getElementById('objective-reviewer-callout');
  assert.ok(reviewerCallout, 'Must render #objective-reviewer-callout inside #six-bridge-card');
  assert.match(reviewerCallout.textContent, /客观中立科学校准官/);
  assert.match(reviewerCallout.textContent, /llm-agent/);
  assert.match(reviewerCallout.textContent, /trust-privacy-unlearning/);

  // Inspect @res-reviewer in #agents-bento inspector
  dom.dispatchClick(dom.document.querySelector('[data-agent-group="all"]'));
  dom.dispatchClick(dom.document.querySelector('[data-agent-id="res-reviewer"]'));
  assert.match(dom.document.getElementById('agent-detail-panel').textContent, /客观校准审稿员/);
  assert.match(dom.document.getElementById('agent-detail-panel').textContent, /DOWNGRADE_CLAIM/);

  dom.dispatchClick(dom.document.querySelector('[data-bridge-phase="exploration"]'));
  const deferredTiles = dom.document.querySelectorAll('.ei-bridge-tile.is-deferred');
  const liveTiles = dom.document.querySelectorAll('.ei-bridge-tile.is-live');
  assert.equal(liveTiles.length, 1, 'In exploration phase before beatSota, only B1 (Q1/Q2) is live');
  assert.equal(deferredTiles.length, 5, 'In exploration phase before beatSota, B2..B6 are deferred');

  // 5. Switch language to English and confirm Lite/Standard/Ultra, Salvage Box, Objective Reviewer & 6-Bridge Radar translate cleanly
  dom.dispatchClick(dom.document.querySelector('[data-set-lang="en"]'));
  assert.match(dom.document.getElementById('thinking-mode-card').textContent, /Ultra Mode: Cross-science breakthroughs/i);
  assert.match(dom.document.getElementById('ultra-salvage-box').textContent, /Salvage Box/i);
  assert.match(dom.document.getElementById('six-bridge-card').textContent, /Phased 6-Bridge Completeness Radar & Objective Referee/);
  assert.match(dom.document.getElementById('objective-reviewer-callout').textContent, /Impartial Scientific Referee/);
  assert.match(dom.document.getElementById('agent-detail-panel').textContent, /Objective Referee/);

  dom.dispatchClick(thinkTabsBar.querySelector('[data-thinking-mode="lite"]'));
  assert.match(dom.document.getElementById('thinking-mode-card').textContent, /Lite Mode: Lightweight multi-route exploration/i);
});

/**
 * Eureka Research Swarm v3.0.0 — Domain B (`Distill.pub × Nature` Academic Observatory)
 * Comprehensive TDD Verification Suite (`tests/eureka-v30-portal-observatory.test.mjs`).
 *
 * Covers:
 *   1. Dual-theme CSS tokens (`Archival Warm Paper` #FAF9F6/#FFFFFF/#18181B & `Deep Observatory` #090D16/#111827),
 *      `@media print`, `375x812` responsive rules, serif heading stack, `tabular-nums`, geometric `.brand-emblem`
 *      (0 `.brand-mark` "E" box, 0 SaaS indigo `#3730a3`, 0 decorative emojis), frameless `.kpi-strip`, and 2-<script> contract.
 *   2. Multi-source figure bundle harvesting (`<paper-kit>/results/figures/` + `work/figures/<topicId>/export/` +
 *      `preview/*_gray.png` + `figure-manifest.json` + `work/visual-reviews/<topicId>-*.md` `ART_VERDICT`),
 *      512KB/2MB inline budget enforcement, SVG XSS scrubbing, and strict `includeAllTopics: false` isolation.
 *   3. `domain_insights.json` bidirectional alias normalization & 4-archetype native SVG engine
 *      (`grouped-bar` with ±SD & small-sample scatter, `waterfall`, `pareto` frontier, `lollipop` + legacy `line`).
 *   4. Interactive Evolution SVG Observatory (`±1 SD` confidence ribbon, protocol break, cycle-safe ancestor lineage
 *      illumination, `[Linear | Log]` non-positive NaN guardrail, `[Show/Hide Pruned]` toggle, and dark-mode-normalized
 *      `#FFFFFF` print-ready `<topicId>_evolution_nature.svg` export).
 *   5. Booktabs academic three-line tables (`2px` `.cell-microbar`, single-row `a ± b` & two-row `\multirow` `Mean / Std`
 *      LaTeX export, and pure-key `parseHashRoute` T225 compatibility).
 *   6. Figure Inspector Lightbox (`#FFFFFF` print mat, 1-click `B&W Print Check` `grayDataUri` swap + CSS `grayscale(100%)`
 *      fallback, `ART_VERDICT` stamp, grouped `.pdf/.svg/.png/.drawio` bar, and Nature `\caption{}` / `\begin{figure}` copy).
 *   7. Strict zero-personal-path hygiene across owned portal and showcase files.
 */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as vm from 'node:vm';

import {
  MAX_INLINE_IMAGE_BYTES,
  collectProjectPortalDataset,
} from '../plugin/hooks/lib-portal-collector.mjs';
import {
  buildProjectPortal,
  renderPortalHtml,
} from '../plugin/hooks/lib-portal-renderer.mjs';
import {
  evolutionPropose,
  initProjectWorkspace,
  memoryAddTopic,
  memoryConcludeTopic,
  memoryLockBaselines,
  memoryRecordRound,
} from '../plugin/hooks/research-ledger-cli.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

function makeSandbox(prefix) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const ws = path.join(base, 'observatory-lab');
  const stateDir = path.join(base, 'state-root');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  return {
    base,
    ws,
    stateDir,
    cleanup() {
      fs.rmSync(base, { recursive: true, force: true, maxRetries: 4, retryDelay: 60 });
    },
  };
}

function withIsolatedState(stateDir, fn) {
  const prev = process.env.SWARM_STATE_ROOT;
  process.env.SWARM_STATE_ROOT = stateDir;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.SWARM_STATE_ROOT;
    else process.env.SWARM_STATE_ROOT = prev;
  }
}

function extractPortalParts(html) {
  const scripts = [...html.matchAll(/<script(?:\s+[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 2, `T225 Red Line #1: Expected strictly 2 <script> blocks, found ${scripts.length}`);
  const styleMatch = /<style>([\s\S]*?)<\/style>/i.exec(html);
  assert.ok(styleMatch, 'Expected inline <style> block in portal HTML');
  return {
    css: styleMatch[1],
    dataset: JSON.parse(scripts[0][1]),
    clientJs: scripts[1][1],
  };
}

/**
 * Lightweight, zero-dependency DOM harness to execute the full client-side
 * `lib-portal-renderer.mjs` Observatory UI and inspect live DOM/SVG trees.
 */
function bootPortalClientDom(html, { initialHash = '', savedStorage = {}, throwOnStorage = false } = {}) {
  const { dataset, clientJs } = extractPortalParts(html);

  class MiniNode {
    constructor(tagName, ns = null) {
      this.nodeType = tagName === '#text' ? 3 : 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.namespaceURI = ns;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._text = '';
      this.value = '';
      this.checked = false;
      this.disabled = false;
      this._styleMap = new Map();
      const self = this;
      this.style = new Proxy(
        {
          setProperty(k, v) {
            self._styleMap.set(k, String(v));
          },
          getPropertyValue(k) {
            return self._styleMap.get(k) || '';
          },
        },
        {
          get(target, prop) {
            if (prop in target) return target[prop];
            return self._styleMap.get(String(prop)) || '';
          },
          set(target, prop, val) {
            if (prop in target) {
              target[prop] = val;
              return true;
            }
            self._styleMap.set(String(prop), String(val ?? ''));
            return true;
          },
        }
      );
      this.classList = {
        _getSet: () => new Set(String(self._attrs.get('class') || '').split(/\s+/).filter(Boolean)),
        _commit: (s) => {
          const joined = [...s].join(' ');
          if (joined) self._attrs.set('class', joined);
          else self._attrs.delete('class');
        },
        add: (...tokens) => {
          const s = self.classList._getSet();
          for (const t of tokens) if (t) s.add(t);
          self.classList._commit(s);
        },
        remove: (...tokens) => {
          const s = self.classList._getSet();
          for (const t of tokens) s.delete(t);
          self.classList._commit(s);
        },
        contains: (token) => self.classList._getSet().has(token),
        toggle: (token, force) => {
          const s = self.classList._getSet();
          const next = force !== undefined ? Boolean(force) : !s.has(token);
          if (next) s.add(token);
          else s.delete(token);
          self.classList._commit(s);
          return next;
        },
      };
    }
    get id() {
      return this._attrs.get('id') || '';
    }
    set id(v) {
      if (!v) this._attrs.delete('id');
      else this._attrs.set('id', String(v));
    }
    get className() {
      return this._attrs.get('class') || '';
    }
    set className(v) {
      if (!v) this._attrs.delete('class');
      else this._attrs.set('class', String(v));
    }
    get textContent() {
      if (this.nodeType === 3) return this._text;
      if (this.children.length === 0) return this._text;
      return this._text + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this.children = [];
      this._text = v === undefined || v === null ? '' : String(v);
    }
    setAttribute(k, v) {
      const s = String(v);
      this._attrs.set(k, s);
      if (k === 'disabled') this.disabled = s !== 'false';
      if (k === 'style') {
        for (const decl of s.split(';')) {
          const idx = decl.indexOf(':');
          if (idx > 0) {
            this._styleMap.set(decl.slice(0, idx).trim(), decl.slice(idx + 1).trim());
          }
        }
      }
    }
    getAttribute(k) {
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    }
    hasAttribute(k) {
      return this._attrs.has(k);
    }
    removeAttribute(k) {
      this._attrs.delete(k);
      if (k === 'disabled') this.disabled = false;
    }
    appendChild(ch) {
      if (!ch) return ch;
      if (ch.parentNode) ch.parentNode.removeChild(ch);
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    removeChild(ch) {
      const idx = this.children.indexOf(ch);
      if (idx !== -1) {
        this.children.splice(idx, 1);
        ch.parentNode = null;
      }
      return ch;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._text = '';
      for (const n of nodes) {
        if (!n) continue;
        if (typeof n === 'string') {
          const tn = new MiniNode('#text');
          tn._text = n;
          this.appendChild(tn);
        } else {
          this.appendChild(n);
        }
      }
    }
    cloneNode(deep = false) {
      const copy = new MiniNode(this.tagName.toLowerCase(), this.namespaceURI);
      copy._text = this._text;
      for (const [k, v] of this._attrs.entries()) copy._attrs.set(k, v);
      if (deep) {
        for (const c of this.children) copy.appendChild(c.cloneNode(true));
      }
      return copy;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatchEvent(type, extra = {}) {
      const list = this._listeners.get(type) || [];
      for (const fn of list) {
        fn({ type, target: this, currentTarget: this, clientX: 120, clientY: 140, preventDefault() {}, stopPropagation() {}, ...extra });
      }
    }
    select() {}
    focus() {}
    scrollIntoView() {}
    matches(sel) {
      if (this.nodeType !== 1) return false;
      return String(sel)
        .split(',')
        .some((part) => {
          const s = part.trim();
          if (!s) return false;
          const tagM = /^[a-zA-Z0-9-]+/.exec(s);
          if (tagM && this.tagName !== tagM[0].toUpperCase()) return false;
          for (const idM of s.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
            if (this.id !== idM[1]) return false;
          }
          for (const clsM of s.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
            if (!this.classList.contains(clsM[1])) return false;
          }
          for (const attrM of s.matchAll(/\[([a-zA-Z0-9_:-]+)(?:=["']?([^"'\]]+)["']?)?\]/g)) {
            if (!this.hasAttribute(attrM[1])) return false;
            if (attrM[2] !== undefined && this.getAttribute(attrM[1]) !== attrM[2]) return false;
          }
          return true;
        });
    }
    querySelectorAll(sel) {
      const out = [];
      const groups = String(sel)
        .split(',')
        .map((g) => g.trim().split(/\s+/).filter(Boolean))
        .filter((tokens) => tokens.length > 0);
      const matchesChain = (node, tokens) => {
        if (!node.matches(tokens[tokens.length - 1])) return false;
        let cur = node.parentNode;
        for (let i = tokens.length - 2; i >= 0; i--) {
          while (cur && cur.nodeType === 1 && !cur.matches(tokens[i])) {
            cur = cur.parentNode;
          }
          if (!cur || cur.nodeType !== 1) return false;
          cur = cur.parentNode;
        }
        return true;
      };
      const walk = (n) => {
        for (const c of n.children) {
          if (c.nodeType === 1) {
            if (groups.some((tokens) => matchesChain(c, tokens))) out.push(c);
            walk(c);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    toJSON() {
      return {
        tag: this.tagName,
        attrs: Object.fromEntries(this._attrs),
        text: this._text,
        children: this.children,
      };
    }
  }

  const docEl = new MiniNode('html');
  docEl.setAttribute('data-theme', 'light');
  const body = new MiniNode('body');
  docEl.appendChild(body);

  const appRoot = new MiniNode('div');
  appRoot.id = 'portal-app';
  const tooltip = new MiniNode('div');
  tooltip.id = 'portal-svg-tooltip';
  const lightbox = new MiniNode('div');
  lightbox.id = 'portal-lightbox';
  const toast = new MiniNode('div');
  toast.id = 'portal-toast';
  const dataScript = new MiniNode('script');
  dataScript.id = 'eureka-portal-data';
  dataScript.textContent = JSON.stringify(dataset);

  body.appendChild(appRoot);
  body.appendChild(tooltip);
  body.appendChild(lightbox);
  body.appendChild(toast);
  body.appendChild(dataScript);

  const storage = new Map(Object.entries(savedStorage));
  const copiedTexts = [];
  const downloads = [];
  const winListeners = new Map();
  const docListeners = new Map();

  const locationObj = {
    href: `file:///observatory/index.html${initialHash}`,
    pathname: '/observatory/index.html',
    _hash: initialHash,
    get hash() {
      return this._hash;
    },
    set hash(v) {
      this._hash = v ? (String(v).startsWith('#') ? String(v) : `#${v}`) : '';
      this.href = `file:///observatory/index.html${this._hash}`;
    },
  };

  const documentObj = {
    documentElement: docEl,
    body,
    createElement(tag) {
      const n = new MiniNode(tag);
      if (String(tag).toLowerCase() === 'a') {
        n.click = () => {
          downloads.push({
            download: n.getAttribute('download') || n.download || '',
            href: n.getAttribute('href') || n.href || '',
          });
        };
      }
      return n;
    },
    createElementNS(ns, tag) {
      return new MiniNode(tag, ns);
    },
    createTextNode(txt) {
      const tn = new MiniNode('#text');
      tn._text = String(txt ?? '');
      return tn;
    },
    getElementById(id) {
      return docEl.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return docEl.querySelector(sel);
    },
    querySelectorAll(sel) {
      return docEl.querySelectorAll(sel);
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    execCommand(cmd) {
      if (cmd === 'copy') {
        const ta = body.querySelector('textarea');
        if (ta) copiedTexts.push(ta.value);
        return true;
      }
      return false;
    },
  };

  const localStorageObj = {
    getItem(k) {
      if (throwOnStorage) throw new Error('SecurityError');
      return storage.has(k) ? storage.get(k) : null;
    },
    setItem(k, v) {
      if (throwOnStorage) throw new Error('SecurityError');
      storage.set(k, String(v));
    },
  };

  const createdBlobs = [];
  class FakeBlob {
    constructor(parts, opts = {}) {
      this.content = (parts || []).join('');
      this.type = opts.type || '';
      createdBlobs.push(this);
    }
  }

  const windowObj = {
    innerWidth: 1440,
    innerHeight: 900,
    location: locationObj,
    history: {
      replaceState(_s, _t, url) {
        const hIdx = String(url || '').indexOf('#');
        locationObj._hash = hIdx >= 0 ? String(url).slice(hIdx) : '';
      },
    },
    localStorage: localStorageObj,
    document: documentObj,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
  };

  const vmCtx = vm.createContext({
    window: windowObj,
    document: documentObj,
    navigator: {},
    Blob: FakeBlob,
    URL: {
      createObjectURL(blob) {
        return `blob:eureka-mock/${createdBlobs.indexOf(blob)}`;
      },
      revokeObjectURL() {},
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });
  vmCtx.globalThis = vmCtx;

  vm.runInContext(clientJs, vmCtx);

  return {
    engine: vmCtx.EurekaPortalEngine,
    document: documentObj,
    window: windowObj,
    docEl,
    appRoot,
    lightbox,
    tooltip,
    storage,
    copiedTexts,
    downloads,
    createdBlobs,
    triggerHashChange(newHash) {
      locationObj.hash = newHash;
      for (const fn of winListeners.get('hashchange') || []) fn();
    },
    triggerKeydown(key) {
      for (const fn of docListeners.get('keydown') || []) {
        fn({ key, preventDefault() {} });
      }
    },
  };
}

test('T330. [v3.0 Domain B Visual Identity] Dual-theme tokens, @media print, 375x812 mobile guards, frameless 30px/22px KPI strip, geometric vector emblem, 0 "E" square, 0 emojis, and 2-<script> contract', () => {
  const sb = makeSandbox('eureka-t330-theme-');
  try {
    withIsolatedState(sb.stateDir, () => {
      initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', title: 'Sparse KV Routing Observatory', roundsPerTopic: 1 });
      memoryAddTopic({ cwd: sb.ws, topic: 'T2', title: 'Block-Rank Compression' });
      memoryLockBaselines({
        cwd: sb.ws,
        topic: 'T1',
        primaryMetricKey: 'val_acc',
        higherIsBetter: true,
        canonicalTestCount: 1000,
        baselines: [
          { slug: 'vanilla-kv', name: 'Vanilla-KV (R0)', role: 'anchor', repoUrl: 'https://github.com/org/kv', commit: 'a3f09c1', metrics: { val_acc: 79.4, n_test: 1000 } },
          { slug: 'flashkv-e1', name: 'FlashKV-v2 (E1)', role: 'e1-enhanced', repoUrl: 'https://github.com/org/fkv', commit: 'b4e18d2', metrics: { val_acc: 82.81, n_test: 1000 } },
        ],
      });
      memoryRecordRound({
        cwd: sb.ws,
        topic: 'T1',
        round: 1,
        site: 'layerwise-budget-router',
        kind: 'multiseed',
        checklistItems: 'ablation,leanDown,stress,scaling,multiseed',
        beatSota: true,
        metrics: { val_acc: 84.62, std: 0.14, worstSlice: 76.15, latencyMs: 11.4, peakVramGb: 14.2, n_test: 1000 },
        summary: 'Dynamic layer-wise KV budget routing improves long-context retrieval accuracy.',
      });
      memoryConcludeTopic({ cwd: sb.ws, topic: 'T1', reproPassed: true, noveltyClear: true });

      const built = buildProjectPortal({ cwd: sb.ws, includeDeliverables: false, syncWeb: false });
      const html = fs.readFileSync(built.controlPortalPath, 'utf8');
      const { css, clientJs } = extractPortalParts(html);

      // 1. DESIGN.md Domain B Light (`Archival Warm Paper`) & Dark (`Deep Observatory`) CSS tokens
      assert.match(css, /--bg:\s*#FAF9F6/i);
      assert.match(css, /--surface:\s*#FFFFFF/i);
      assert.match(css, /--ink:\s*#18181B/i);
      assert.match(css, /--data-ours:\s*#0072B2/i);
      assert.match(css, /--data-sota:\s*#D55E00/i);
      assert.match(css, /--data-donor:\s*#009E73/i);
      assert.match(css, /\[data-theme="dark"\]\s*\{[\s\S]*?--bg:\s*#090D16/i);
      assert.match(css, /\[data-theme="dark"\]\s*\{[\s\S]*?--surface:\s*#111827/i);
      assert.match(css, /\[data-theme="dark"\]\s*\{[\s\S]*?--data-ours:\s*#56B4E9/i);

      // 2. Editorial serif display stack, global tabular-nums, @media print, prefers-reduced-motion, and 375x812 mobile safety
      assert.match(css, /--font-serif:[\s\S]*?Source Serif 4[\s\S]*?Charter/);
      assert.match(css, /tabular-nums/);
      assert.match(css, /@media\s+print\s*\{/);
      assert.match(css, /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/);
      assert.match(css, /overflow-x:\s*clip/);

      // 3. Complete removal of SaaS indigo (#3730a3 / #818cf8), legacy `.brand-mark` "E" box, and ALL decorative emojis
      assert.equal(/#3730a3|#818cf8|#eef2ff/i.test(css), false, 'SaaS violet/indigo chrome tokens must be eradicated');
      assert.equal(/\.brand-mark\b/.test(css), false, 'Legacy .brand-mark colored letter square must be removed');
      const bannedEmojiRe = /[\u{1F3C6}\u{2705}\u{274C}\u{26A0}\u{23F3}\u{1F52C}\u{1F9ED}]|\\ud83c\\udfc6|\\u2705|\\u274c|\\u26a0|\\u23f3|\\ud83d\\udd2c|\\ud83e\\udded/iu;
      assert.equal(bannedEmojiRe.test(html), false, 'Portal HTML (including <noscript>) must contain 0 decorative emojis');
      assert.equal(bannedEmojiRe.test(clientJs), false, 'Portal client script must contain 0 escaped decorative emojis');

      // 4. Boot DOM: verify geometric vector `.brand-emblem` SVG, frameless `.kpi-strip` (Champion Col 1 @ 30px vs 22px siblings), and theme localStorage persistence
      const env = bootPortalClientDom(html);
      const emblemSvg = env.appRoot.querySelector('.brand-emblem svg, svg.brand-emblem');
      assert.ok(emblemSvg, 'Topbar must render geometric vector academic .brand-emblem SVG');
      assert.equal(env.appRoot.querySelector('.brand-mark'), null, 'Must never render .brand-mark "E" box');

      const kpiStrip = env.appRoot.querySelector('.kpi-strip');
      assert.ok(kpiStrip, 'Layer 1 must render frameless .kpi-strip');
      assert.equal(env.appRoot.querySelector('.kpi-card'), null, 'Legacy boxed .kpi-card tiles must be replaced by frameless hairline cells');
      assert.match(css, /\.kpi-val-lead\b[\s\S]*?30px/);
      assert.match(css, /\.kpi-val\b[\s\S]*?22px/);
      assert.match(kpiStrip.children[0].textContent, /Champion|最优/);

      // Toggle Light -> Dark theme & verify persistence in localStorage
      const themeBtn = env.appRoot.querySelector('[data-action="toggle-theme"]');
      assert.ok(themeBtn, 'Expected theme toggle button');
      themeBtn.dispatchEvent('click');
      assert.equal(env.docEl.getAttribute('data-theme'), 'dark');
      assert.ok(
        [...env.storage.values()].some((v) => v.includes('dark')),
        'Dark theme choice must persist to localStorage'
      );
    });
  } finally {
    sb.cleanup();
  }
});

test('T331. [v3.0 Multi-Source Figure Bundles & Lightbox Inspector] Harvests work/figures/<T>/export + preview/*_gray.png + figure-manifest.json + visual-reviews ART_VERDICT, enforces 512KB cap & single-topic isolation, and drives B&W Print Check Lightbox', () => {
  const sb = makeSandbox('eureka-t331-figbundle-');
  try {
    withIsolatedState(sb.stateDir, () => {
      initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', title: 'CANARY_T1_PRIVATE_TOPIC', roundsPerTopic: 1 });
      memoryAddTopic({ cwd: sb.ws, topic: 'T9', title: 'Dynamic KV Routing Paper' });

      for (const tId of ['T1', 'T9']) {
        memoryLockBaselines({
          cwd: sb.ws,
          topic: tId,
          baselines: [{ slug: 'base', repoUrl: 'https://github.com/org/base', commit: '11223344', primary: 0.75 }],
        });
        memoryRecordRound({
          cwd: sb.ws,
          topic: tId,
          round: 1,
          site: `${tId.toLowerCase()}-router`,
          kind: 'multiseed',
          checklistItems: 'ablation,leanDown,stress,scaling,multiseed',
          beatSota: tId === 'T9',
          metrics: { primary: tId === 'T9' ? 0.89 : 0.71, std: 0.01 },
        });
      }
      memoryConcludeTopic({ cwd: sb.ws, topic: 'T9', reproPassed: true, noveltyClear: true });

      // Seed confidential sibling T1 figures & visual review (MUST NEVER leak into T9 isolated portal!)
      const t1Export = path.join(sb.ws, 'work', 'figures', 'T1', 'export');
      fs.mkdirSync(t1Export, { recursive: true });
      fs.writeFileSync(
        path.join(t1Export, 'fig1_canary_t1_secret_arch.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><text x="10" y="20">CANARY_T1_SECRET_SVG</text></svg>',
        'utf8'
      );
      const visRevDir = path.join(sb.ws, 'work', 'visual-reviews');
      fs.mkdirSync(visRevDir, { recursive: true });
      fs.writeFileSync(path.join(visRevDir, 'T1-strike-1.md'), '# T1 Visual Audit\nCANARY_T1_CRITIC_NOTE\nART_VERDICT: REVISE_PALETTE\n', 'utf8');

      // Seed T9 dual-source figures: `work/figures/T9/{export,preview}/` + `figure-manifest.json` + `work/visual-reviews/T9-strike-2.md` + `paper-kit`
      const t9Export = path.join(sb.ws, 'work', 'figures', 'T9', 'export');
      const t9Preview = path.join(sb.ws, 'work', 'figures', 'T9', 'preview');
      const pk9 = path.join(sb.ws, 'work', 'deliverables', 'T9', 'paper-kit');
      fs.mkdirSync(t9Export, { recursive: true });
      fs.mkdirSync(t9Preview, { recursive: true });
      fs.mkdirSync(path.join(pk9, 'results', 'figures'), { recursive: true });

      const tinyPngBuf = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
        'base64'
      );
      const tinyGrayPngBuf = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64'
      );
      fs.writeFileSync(
        path.join(t9Export, 'fig1_architecture.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 518.7 192.8"><script>alert(2)</script><rect width="120" height="40" fill="#FFE6CC" stroke="#D79B00"/><text x="12" y="24">Spectral KV Router</text></svg>',
        'utf8'
      );
      fs.writeFileSync(path.join(t9Export, 'fig1_architecture.png'), tinyPngBuf);
      fs.writeFileSync(
        path.join(t9Export, 'fig1_architecture.drawio'),
        '<mxfile compressed="false"><diagram id="d1"><mxGraphModel shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
        'utf8'
      );
      // Oversized > 512KB PDF: must retain `relPath` & `sizeBytes` while setting `dataUri: ''` so HTML stays fast!
      fs.writeFileSync(path.join(t9Export, 'fig1_architecture.pdf'), Buffer.alloc(MAX_INLINE_IMAGE_BYTES + 4096, 0x25));
      fs.writeFileSync(path.join(t9Preview, 'fig1_architecture_gray.png'), tinyGrayPngBuf);

      // Secondary figure in paper-kit without companion `_gray.png` (tests CSS grayscale(100%) fallback!)
      fs.writeFileSync(
        path.join(pk9, 'results', 'figures', 'fig2_pareto_curve.svg'),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 252 168"><path d="M20 140 L110 70 L220 30" fill="none" stroke="#0072B2"/></svg>',
        'utf8'
      );

      fs.writeFileSync(
        path.join(t9Export, 'figure-manifest.json'),
        JSON.stringify(
          {
            schemaVersion: '3.0.0',
            topicId: 'T9',
            style: 'nature',
            figures: [
              {
                figureId: 'fig1_architecture',
                order: 1,
                kind: 'architecture',
                widthPreset: 'double',
                widthMm: 183,
                heightMm: 68,
                caption: {
                  boldLeadTitle: 'Overview of the dynamic layer-wise KV budget routing architecture.',
                  panelDescriptions: [{ label: 'a', text: 'Token importance estimator.' }, { label: 'b', text: 'Budget router.' }],
                  statisticsDisclosure: 'Schematic tensor dimensions denote batch size B, sequence length L, and head dimension d (n = 5 seeds).',
                  plainText: 'Figure 1 | Overview of the dynamic layer-wise KV budget routing architecture. a, Token importance estimator. b, Budget router.',
                  latex: '\\caption{\\textbf{Overview of the dynamic layer-wise KV budget routing architecture.} \\textbf{a,} Token importance estimator. \\textbf{b,} Budget router.\\label{fig:fig1_architecture}}',
                },
              },
            ],
          },
          null,
          2
        ) + '\n',
        'utf8'
      );

      fs.writeFileSync(path.join(visRevDir, 'T9-strike-1.md'), '# T9 Strike 1\nChecked color + _gray.png\nART_VERDICT: REVISE_TYPOGRAPHY\n', 'utf8');
      fs.writeFileSync(path.join(visRevDir, 'T9-strike-2.md'), '# T9 Strike 2\nChecked color + _gray.png\nART_VERDICT: PASS\n', 'utf8');

      // Seed decisions.jsonl with an in-scope T9 decision referencing confidential sibling `T1` & `CANARY_T1_PRIVATE_TOPIC` (TC-011 regression!)
      const memDir = path.join(sb.ws, '.eureka-research-swarm', 'memory');
      fs.writeFileSync(
        path.join(memDir, 'decisions.jsonl'),
        JSON.stringify({
          decisionId: 'DEC-001',
          topicId: 'T9',
          roundId: 'r01',
          kind: 'TACTICAL_PIVOT',
          status: 'APPROVED',
          title: '课题 T9 阶段核验通过，放弃切换至备选题 T1',
          originalPlan: '原定若 T9 未达标则切换至备选课题 T1 (CANARY_T1_PRIVATE_TOPIC)',
          empiricalFinding: 'T9 显著优于 T1，封存结题',
          choice: 'KEEP_T9_DROP_T1',
          note: '不启用备选题 T1',
          updatedAt: '2026-12-21T10:00:00Z',
        }) + '\n',
        'utf8'
      );

      // 1. Verify isolated single-topic collection (`includeAllTopics: false`) has 0 sibling figure/review/decision ID leaks
      const isoDs = collectProjectPortalDataset({ cwd: sb.ws, focusTopic: 'T9', includeAllTopics: false });
      const isoJson = JSON.stringify(isoDs);
      assert.equal(isoJson.includes('fig1_canary_t1_secret_arch'), false);
      assert.equal(isoJson.includes('CANARY_T1_SECRET_SVG'), false);
      assert.equal(isoJson.includes('CANARY_T1_CRITIC_NOTE'), false);
      assert.equal(isoJson.includes('CANARY_T1_PRIVATE_TOPIC'), false, 'TC-011: isolated dataset must redact sibling topic titles from decisions');
      assert.equal(/\bT1\b|备选题\s*T1|DROP_T1/.test(isoJson), false, `TC-011: isolated dataset must redact sibling topic ID T1 from decisions, got: ${JSON.stringify(isoDs.decisions)}`);
      assert.equal(isoDs.decisions.length, 1);
      assert.match(isoDs.decisions[0].title, /正交备选课题/);

      const t9 = isoDs.topics[0];
      assert.ok(t9.paperKit && Array.isArray(t9.paperKit.figures));
      assert.equal(t9.paperKit.figures.length, 2, 'Homonymous fig1_architecture.{svg,png,pdf} must group into 1 bundle + fig2_pareto_curve');

      const fig1 = t9.paperKit.figures.find((f) => f.figureId === 'fig1_architecture');
      assert.ok(fig1, 'Expected grouped fig1_architecture bundle');
      assert.match(fig1.dataUri, /^data:image\/svg\+xml;base64,/, 'T225 compat: primary dataUri prefers sanitized vector SVG');
      const decodedFig1Svg = Buffer.from(fig1.dataUri.split(',')[1], 'base64').toString('utf8');
      assert.equal(/<script|onload/i.test(decodedFig1Svg), false, 'sanitizeSvgContent must scrub work/figures/*.svg');
      assert.match(fig1.grayDataUri, /^data:image\/png;base64,/, 'Companion preview/*_gray.png must be linked');
      assert.equal(fig1.widthPreset, 'double');
      assert.equal(fig1.widthMm, 183);
      assert.equal(fig1.artVerdict, 'PASS');
      assert.match(fig1.caption.latex, /\\caption\{\\textbf\{Overview of the dynamic/);
      assert.ok(fig1.formats.svg.dataUri && fig1.formats.png.dataUri && !fig1.formats.drawio);
      assert.equal(fig1.formats.pdf.dataUri, '', 'Oversized >512KB PDF must omit inline dataUri');
      assert.equal(fig1.formats.pdf.relPath, 'work/figures/T9/export/fig1_architecture.pdf');

      // 2. Boot Lightbox Inspector: test #FFFFFF print mat, B&W Print Check swap + CSS fallback, ART_VERDICT badge & \caption copy
      const html = renderPortalHtml(isoDs, { mode: 'topic', focusTopic: 'T9' });
      const env = bootPortalClientDom(html);
      const figImgs = env.appRoot.querySelectorAll('.figure-card img');
      assert.equal(figImgs.length, 2);

      // Click Fig 1 -> opens Lightbox
      figImgs[0].dispatchEvent('click');
      assert.equal(env.lightbox.classList.contains('open'), true);
      assert.match(env.lightbox.textContent, /ART_VERDICT:\s*PASS/);
      assert.match(env.lightbox.textContent, /183\s*mm/i);
      assert.ok(env.lightbox.querySelector('.lightbox-print-mat'), 'Lightbox must mount figure on #FFFFFF .lightbox-print-mat stage');

      const stageImg1 = env.lightbox.querySelector('.lightbox-print-mat img');
      assert.equal(stageImg1.getAttribute('src'), fig1.dataUri);

      const bwBtn1 = env.lightbox.querySelector('[data-action="toggle-bw-check"]');
      assert.ok(bwBtn1, 'Lightbox must expose B&W Print Check toggle');
      bwBtn1.dispatchEvent('click');
      const stageImg1AfterBw = env.lightbox.querySelector('.lightbox-print-mat img');
      assert.equal(stageImg1AfterBw.getAttribute('src'), fig1.grayDataUri, 'B&W Print Check must swap to real BT.709 grayDataUri when available');

      // Copy LaTeX \caption{} / \begin{figure}
      const copyLatexCapBtn = env.lightbox.querySelector('[data-action="copy-latex-caption"]');
      assert.ok(copyLatexCapBtn, 'Lightbox must expose Copy LaTeX caption button');
      copyLatexCapBtn.dispatchEvent('click');
      assert.ok(
        env.copiedTexts.some((txt) => /\\begin\{figure\}/.test(txt) && /\\caption\{\\textbf\{Overview/.test(txt)),
        `Expected LaTeX figure environment copied, got: ${JSON.stringify(env.copiedTexts)}`
      );

      // Close via Escape key, then open Fig 2 (no grayDataUri) -> verify CSS grayscale(100%) fallback
      env.triggerKeydown('Escape');
      assert.equal(env.lightbox.classList.contains('open'), false);

      figImgs[1].dispatchEvent('click');
      const bwBtn2 = env.lightbox.querySelector('[data-action="toggle-bw-check"]');
      bwBtn2.dispatchEvent('click');
      const mat2 = env.lightbox.querySelector('.lightbox-print-mat');
      assert.equal(
        mat2.classList.contains('is-bw-fallback') || /grayscale\(100%\)/.test(mat2.getAttribute('style') || ''),
        true,
        'When grayDataUri is absent, B&W Print Check must activate CSS grayscale(100%) fallback'
      );
    });
  } finally {
    sb.cleanup();
  }
});

test('T332. [v3.0 Evolution Main SVG Observatory] ±1 SD confidence ribbon, protocol break, cycle-safe ancestor lineage highlight, [Linear | Log] NaN guardrail, [Show/Hide Pruned] toggle & dark-mode-safe Nature .svg export', () => {
  const sb = makeSandbox('eureka-t332-evolution-');
  try {
    withIsolatedState(sb.stateDir, () => {
      initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', title: 'Evolution Observatory Test', roundsPerTopic: 4 });
      memoryLockBaselines({
        cwd: sb.ws,
        topic: 'T1',
        primaryMetricKey: 'score',
        higherIsBetter: true,
        baselines: [
          { slug: 'r0-anchor', name: 'R0 Anchor', role: 'anchor', repoUrl: 'https://github.com/org/r0', commit: '11111111', metrics: { score: 0.72 } },
          { slug: 'open-sota', name: 'Open SOTA', role: 'e1-enhanced', repoUrl: 'https://github.com/org/sota', commit: '22222222', metrics: { score: 0.80 } },
        ],
      });

      evolutionPropose({ cwd: sb.ws, topic: 'T1', round: 1, branch: 'b1', layer: 'L2', operator: 'local_mutation', site: 'attn-gate', hypothesis: 'R1 winner' });
      evolutionPropose({ cwd: sb.ws, topic: 'T1', round: 1, branch: 'b2', layer: 'L1', operator: 'novel_exploration', site: 'donor-norm', hypothesis: 'R1 donor' });
      evolutionPropose({ cwd: sb.ws, topic: 'T1', round: 1, branch: 'b3', layer: 'L3', operator: 'local_mutation', site: 'bad-loss', hypothesis: 'R1 pruned' });
      for (const [bId, val] of [['b1', 0.78], ['b2', 0.76], ['b3', 0.69]]) {
        const rawDir = path.join(sb.ws, 'work', 'experiments', 'T1', 'r01', 'raw', bId);
        fs.mkdirSync(rawDir, { recursive: true });
        fs.writeFileSync(path.join(rawDir, 'metrics.json'), JSON.stringify({ score: val, std: 0.015 }) + '\n', 'utf8');
      }
      memoryRecordRound({
        cwd: sb.ws,
        topic: 'T1',
        round: 1,
        winner: 'b1',
        complementary: 'b2',
        site: 'attn-gate',
        beatSota: false,
        metrics: { score: 0.78, std: 0.015 },
      });

      evolutionPropose({
        cwd: sb.ws,
        topic: 'T1',
        round: 2,
        branch: 'b1',
        parent: 'r01-b1',
        donors: ['r01-b2'],
        layer: 'L2',
        operator: 'compatible_crossover',
        site: 'fused-attn-norm',
        hypothesis: 'R2 crossover winner',
      });
      const r2Dir = path.join(sb.ws, 'work', 'experiments', 'T1', 'r02', 'raw', 'b1');
      fs.mkdirSync(r2Dir, { recursive: true });
      fs.writeFileSync(path.join(r2Dir, 'metrics.json'), JSON.stringify({ score: 0.84, std: 0.012 }) + '\n', 'utf8');
      memoryRecordRound({
        cwd: sb.ws,
        topic: 'T1',
        round: 2,
        winner: 'b1',
        parent: 'r01',
        site: 'fused-attn-norm',
        beatSota: true,
        metrics: { score: 0.84, std: 0.012 },
      });

      const ds = collectProjectPortalDataset({ cwd: sb.ws });
      // Inject protocol change round r03 (g2) to verify ribbon/polyline break + cyclic parent test on engine
      ds.topics[0].roundIds.push('r03');
      ds.topics[0].attempts.push({
        ...ds.topics[0].attempts[ds.topics[0].attempts.length - 1],
        attemptId: 'r03-b1',
        round: 3,
        roundId: 'r03',
        branchId: 'b1',
        groupId: 'g2',
        parent: 'r02-b1',
        primaryMetric: 0.86,
        std: 0.01,
      });

      const html = renderPortalHtml(ds);
      const env = bootPortalClientDom(html, { savedStorage: { eureka_portal_theme: 'dark' } });

      // 1. Verify ±1 SD confidence ribbon and open L-axes render, and protocol boundary breaks ribbon
      const ribbons = env.appRoot.querySelectorAll('.confidence-ribbon');
      assert.ok(ribbons.length >= 1, 'Expected ±1 SD .confidence-ribbon SVG path along g1 segment');
      assert.ok(env.appRoot.querySelector('.protocol-divider'), 'Expected vertical dashed .protocol-divider between g1 and g2');

      // 2. Verify cycle-safe ancestor lineage tracing (including adversarial cycle A <-> B and missing parent -> R0)
      const lineageRes = env.engine.traceAncestorLineage(ds.topics[0].attempts, 'r02-b1');
      assert.equal(lineageRes.nodeIds.includes('r02-b1'), true);
      assert.equal(lineageRes.nodeIds.includes('r01-b1'), true);
      assert.equal(lineageRes.nodeIds.includes('r01-b2'), true, 'Crossover donor r01-b2 must be illuminated in lineage');
      assert.equal(lineageRes.nodeIds.includes('r01-b3'), false, 'Unrelated pruned branch r01-b3 must NOT be in ancestor chain');

      const cyclicAttempts = [
        { attemptId: 'r01-b1', roundId: 'r01', branchId: 'b1', parent: 'r02-b1', donors: [] },
        { attemptId: 'r02-b1', roundId: 'r02', branchId: 'b1', parent: 'r01-b1', donors: [] },
      ];
      assert.doesNotThrow(() => env.engine.traceAncestorLineage(cyclicAttempts, 'r02-b1'), 'Cycle guard visited set must prevent infinite loop');

      // Click node r02-b1 -> illuminates lineage overlay & dims unrelated nodes
      const r02Pt = env.appRoot.querySelector('[data-attempt-id="r02-b1"]');
      assert.ok(r02Pt, 'Expected attempt scatter point [data-attempt-id="r02-b1"]');
      r02Pt.dispatchEvent('click');
      assert.ok(env.appRoot.querySelector('.lineage-overlay'), 'Clicking attempt node must render .lineage-overlay');

      // 3. [Show/Hide Pruned] toggle hides pruned points cleanly
      const beforePrunedPts = env.appRoot.querySelectorAll('[data-attempt-id="r01-b3"]').length;
      assert.equal(beforePrunedPts, 1);
      const prunedToggle = env.appRoot.querySelector('[data-action="toggle-pruned"]');
      assert.ok(prunedToggle, 'Expected [Show/Hide Pruned] toggle button');
      prunedToggle.dispatchEvent('click');
      assert.equal(env.appRoot.querySelectorAll('[data-attempt-id="r01-b3"]').length, 0, 'Hiding pruned branches must omit r01-b3 point');

      // 4. [Linear | Log] toggle: works cleanly for positive domain, AND blocks NaN when dataset contains <= 0 values
      const logBtn = env.appRoot.querySelector('[data-scale="log"]');
      assert.ok(logBtn, 'Expected [Log] scale button');
      logBtn.dispatchEvent('click');
      const svgAfterLog = env.appRoot.querySelector('.chart-svg');
      assert.ok(svgAfterLog);
      assert.equal(/NaN|Infinity/.test(JSON.stringify(svgAfterLog)), false, 'Positive Log10 transform must produce 0 NaN coordinates');

      // Now test non-positive dataset under `#scale=log` -> must guard against Math.log10(<=0) NaN and display notice!
      const nonPosDs = structuredClone(ds);
      nonPosDs.topics[0].m0Baseline.primaryMetric = -0.15;
      nonPosDs.topics[0].attempts[0].primaryMetric = 0.0;
      const nonPosEnv = bootPortalClientDom(renderPortalHtml(nonPosDs), { initialHash: '#topic=T1&scale=log' });
      const nonPosChartWrap = nonPosEnv.appRoot.querySelector('.evo-observatory');
      assert.ok(nonPosChartWrap);
      assert.equal(/NaN|Infinity/.test(nonPosChartWrap.textContent), false);
      for (const lineOrPath of nonPosChartWrap.querySelectorAll('path, polyline, circle, line')) {
        for (const attr of ['d', 'points', 'cx', 'cy', 'x1', 'y1', 'x2', 'y2']) {
          const v = lineOrPath.getAttribute(attr) || '';
          assert.equal(/NaN|Infinity/.test(v), false, `Found NaN/Infinity in ${lineOrPath.tagName}[${attr}]="${v}"`);
        }
      }
      assert.match(nonPosChartWrap.textContent, /<= 0|≤ 0|linear/i, 'Non-positive dataset must display clear linear fallback notice');

      // 5. 1-Click Export Nature `.svg` (WHILE IN DARK MODE!) -> normalizes to #FFFFFF paper & print Okabe-Ito HEX with 0 var(--*) and 0 title
      assert.equal(env.docEl.getAttribute('data-theme'), 'dark');
      const exportSvgBtn = env.appRoot.querySelector('[data-action="export-nature-svg"]');
      assert.ok(exportSvgBtn, 'Expected Export Nature .svg button');
      exportSvgBtn.dispatchEvent('click');
      assert.ok(env.downloads.some((d) => d.download === 'T1_evolution_nature.svg'));

      const exportedSvgXml = env.engine.buildCleanNatureEvolutionSvg(ds.topics[0]);
      assert.match(exportedSvgXml, /^<svg\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(exportedSvgXml, /width="183mm"/);
      assert.match(exportedSvgXml, /fill="#FFFFFF"/i, 'Dark-mode SVG export must normalize background to #FFFFFF');
      assert.match(exportedSvgXml, /#0072B2/i, 'Dark-mode SVG export must normalize primary data hue to print Okabe-Ito #0072B2');
      assert.match(exportedSvgXml, /#222222/i, 'Exported SVG axes must use #222222 print charcoal');
      assert.match(exportedSvgXml, /Helvetica,\s*Arial/);
      assert.equal(/var\(--/.test(exportedSvgXml), false, 'Exported standalone SVG must resolve all CSS custom properties');
      assert.equal(/Figure\s*1|Evolution Trajectory Observatory/i.test(exportedSvgXml), false, 'Rule #1: Exported Nature SVG must contain 0 in-figure top title');
    });
  } finally {
    sb.cleanup();
  }
});

test('T333. [v3.0 domain_insights 4-Archetype Native SVG Engine] Bidirectional alias normalization & SVG rendering for grouped-bar (±SD + scatter), waterfall, pareto frontier, lollipop & legacy line', () => {
  const sb = makeSandbox('eureka-t333-insights-');
  try {
    withIsolatedState(sb.stateDir, () => {
      initProjectWorkspace({ cwd: sb.ws, mode: 'greenfield', topic: 'T1', title: 'Domain Insights 4-Archetype Test', roundsPerTopic: 1 });
      memoryLockBaselines({
        cwd: sb.ws,
        topic: 'T1',
        baselines: [{ slug: 'base', repoUrl: 'https://github.com/org/base', commit: '12345678', primary: 80.0 }],
      });
      memoryRecordRound({
        cwd: sb.ws,
        topic: 'T1',
        round: 1,
        site: 'core',
        kind: 'multiseed',
        checklistItems: 'ablation,leanDown,stress,scaling,multiseed',
        beatSota: true,
        metrics: { primary: 86.4, std: 0.3 },
      });
      memoryConcludeTopic({ cwd: sb.ws, topic: 'T1', reproPassed: true, noveltyClear: true });

      const resDir = path.join(sb.ws, 'work', 'deliverables', 'paper-kit', 'results');
      fs.mkdirSync(resDir, { recursive: true });
      fs.writeFileSync(
        path.join(resDir, 'domain_insights.json'),
        JSON.stringify(
          {
            summary: 'Four-archetype quantitative breakdown across subgroups, ablations, and Pareto frontier.',
            charts: [
              {
                id: 'c1-grouped',
                title: 'Subgroup Accuracy with Small-Sample Seeds',
                type: 'grouped_bar',
                unit: '%',
                labels: ['Overall', 'Rare Tail'],
                series: [
                  { name: 'FlashKV-v2 (E1)', values: [82.8, 73.4], stds: [0.4, 0.6], runs: [[82.4, 82.8, 83.2], [72.8, 73.4, 74.0]] },
                  { name: 'Ours', values: [84.6, 76.2], stds: [0.2, 0.3], runs: [[84.4, 84.6, 84.8], [75.9, 76.2, 76.5]] },
                ],
              },
              {
                id: 'c2-waterfall',
                title: 'Controlled Single-Variable Ablation Waterfall',
                type: 'ablation_waterfall',
                metricLabel: 'Val Acc (%)',
                items: [
                  { label: 'R0 Anchor', value: 79.4, isBaseline: true },
                  { label: '+ Spectral Gate', delta: 3.4, value: 82.8 },
                  { label: '- Remove Warmup', delta: -0.9, value: 81.9 },
                  { label: '+ Donor Crossover', delta: 2.7, value: 84.6 },
                  { label: 'Full Ours', value: 84.6, isTotal: true, isHighlight: true },
                ],
              },
              {
                id: 'c3-pareto',
                title: 'Accuracy vs Latency Pareto Frontier',
                type: 'pareto_scatter',
                xLabel: 'P99 latency (ms)',
                metricLabel: 'Val Acc (%)',
                xLowerIsBetter: true,
                higherIsBetter: true,
                items: [
                  { label: 'Vanilla-KV', x: 18.2, y: 79.4, xStd: 0.4, yStd: 0.3 },
                  { label: 'Heavy-Attn (Dominated)', x: 24.5, y: 81.0 },
                  { label: 'FlashKV-v2', x: 13.8, y: 82.8 },
                  { label: 'Ours-Lite', x: 9.6, y: 83.1, isHighlight: true },
                  { label: 'Ours-Full', x: 11.4, y: 84.6, xStd: 0.2, yStd: 0.14, isHighlight: true },
                ],
              },
              {
                id: 'c4-lollipop',
                title: 'Per-Domain Slice Ranking',
                type: 'bar',
                metricLabel: 'F1',
                items: [
                  { label: 'Code Retrieval', value: 0.842, std: 0.008 },
                  { label: 'Legal Long-Doc', value: 0.881, std: 0.006 },
                  { label: 'Ours Multi-Hop', value: 0.914, std: 0.005, isHighlight: true },
                ],
              },
              {
                id: 'c5-legacy-line',
                title: 'Context Scaling Trend',
                type: 'line',
                metricLabel: 'Acc (%)',
                items: [
                  { label: '4k', value: 85.1 },
                  { label: '16k', value: 84.8 },
                  { label: '64k', value: 84.2 },
                ],
              },
            ],
          },
          null,
          2
        ) + '\n',
        'utf8'
      );

      const ds = collectProjectPortalDataset({ cwd: sb.ws });
      const charts = ds.topics[0].paperKit.domainInsights.charts;
      assert.deepEqual(
        charts.map((c) => c.type),
        ['grouped-bar', 'waterfall', 'pareto', 'lollipop', 'line'],
        'Collector must normalize aliases to grouped-bar, waterfall, pareto, lollipop, and preserve legacy line'
      );
      assert.deepEqual(charts[0].series[1].runs[0], [84.4, 84.6, 84.8]);
      assert.equal(charts[1].items[1].delta, 3.4);
      assert.equal(charts[2].items[4].x, 11.4);
      assert.equal(charts[2].items[4].y, 84.6);

      const env = bootPortalClientDom(renderPortalHtml(ds));
      for (const expectedType of ['grouped-bar', 'waterfall', 'pareto', 'lollipop', 'line']) {
        const card = env.appRoot.querySelector(`[data-insight-type="${expectedType}"]`);
        assert.ok(card, `Expected rendered SVG insight card for archetype "${expectedType}"`);
        const svg = card.querySelector('svg');
        assert.ok(svg && svg.children.length >= 4, `SVG for "${expectedType}" must contain geometric primitives`);
      }

      // Grouped-bar specific checks: small-sample run scatter dots & error whiskers
      const groupedCard = env.appRoot.querySelector('[data-insight-type="grouped-bar"]');
      assert.ok(groupedCard.querySelectorAll('.run-scatter-dot').length >= 6, '3<=n<=15 runs must overlay jittered .run-scatter-dot circles');
      assert.ok(groupedCard.querySelectorAll('.error-whisker').length >= 4, 'stds > 0 must render .error-whisker lines');

      // Pareto specific checks: non-dominated frontier path
      const paretoCard = env.appRoot.querySelector('[data-insight-type="pareto"]');
      assert.ok(paretoCard.querySelector('.pareto-frontier'), 'Pareto chart must render non-dominated .pareto-frontier envelope');
    });
  } finally {
    sb.cleanup();
  }
});

test('T334. [v3.0 Booktabs Three-Line Table, 2px Micro-Bars, Dual-Mode LaTeX Exporter & Pure-Key parseHashRoute] Verifies T225 Red Lines #2 & #3 and paper-figure-table.skill.md §3 multirow Mean/Std', () => {
  const html = renderPortalHtml({
    project: { title: 'Booktabs Test', overallStatus: 'SUCCEEDED' },
    defaultTopicId: 'T9',
    topicIds: ['T9'],
    decisions: [],
    topics: [
      {
        topicId: 'T9',
        title: 'Booktabs & Hash Contract Topic',
        status: 'SUCCEEDED',
        statusLabel: { zh: '结题通关', en: 'Succeeded' },
        thinkingMode: 'standard',
        completedRounds: 2,
        roundsPerTopic: 4,
        primaryMetricKey: 'val_acc',
        higherIsBetter: true,
        baselines: [],
        roundIds: ['r01'],
        attempts: [],
        challenges: [],
        integritySeals: {},
        threePillars: { evidence: 'E', applicableBoundary: 'B', openQuestions: 'Q' },
        coreFinding: 'Core finding.',
        paperKit: {
          relDir: 'work/deliverables/T9/paper-kit',
          tables: [
            {
              id: 'main_comparison',
              titleZh: '主实验对比表',
              titleEn: 'Main Comparison',
              sourceRel: 'results/main_comparison.csv',
              headers: ['Method', 'Val Acc (%) ↑', 'RMSE ↓', 'Params (M)'],
              columnDirections: ['none', 'higher', 'lower', 'none'],
              rows: [
                ['Vanilla_KV', '79.40 ± 0.25', '0.148 ± 0.005', '124.0'],
                ['FlashKV-v2', '82.81 ± 0.19', '0.112 ± 0.004', '124.0'],
                ['Ours (r04/b02)', '84.62 ± 0.14', '0.081 ± 0.002', '123.6'],
              ],
            },
          ],
          figures: [],
          bibEntries: [],
        },
      },
    ],
  });

  const env = bootPortalClientDom(html);
  const tbl = env.engine;
  const sampleTable = {
    headers: ['Method', 'Val Acc (%) ↑', 'RMSE ↓', 'Params (M)'],
    columnDirections: ['none', 'higher', 'lower', 'none'],
    rows: [
      ['Vanilla_KV', '79.40 ± 0.25', '0.148 ± 0.005', '124.0'],
      ['FlashKV-v2', '82.81 ± 0.19', '0.112 ± 0.004', '124.0'],
      ['Ours (r04/b02)', '84.62 ± 0.14', '0.081 ± 0.002', '123.6'],
    ],
  };

  // 1. T225 Red Line #2a: Default (no opts) and `{ mode: 'single' }` output single-row booktabs
  const singleLatex = tbl.convertTableToLatexTabular(sampleTable);
  assert.equal(singleLatex, tbl.convertTableToLatexTabular(sampleTable, { mode: 'single' }));
  assert.match(singleLatex, /\\begin\{tabular\}\{lrrr\}/);
  assert.match(singleLatex, /\\toprule/);
  assert.match(singleLatex, /\\midrule/);
  assert.match(singleLatex, /\\bottomrule/);
  assert.match(singleLatex, /\\textbf\{84\.62 \$\\pm\$ 0\.14\}/);
  assert.match(singleLatex, /\\underline\{82\.81 \$\\pm\$ 0\.19\}/);
  assert.match(singleLatex, /\\textbf\{0\.081 \$\\pm\$ 0\.002\}/);

  // 2. T225 Red Line #2b: `{ mode: 'multirow' }` outputs two-row `\multirow{2}{*}{Method} & Mean / Std`
  //    with best value bolded ONLY on Mean row, never on Std row (`paper-figure-table.skill.md` L75-106)
  const multiLatex = tbl.convertTableToLatexTabular(sampleTable, { mode: 'multirow' });
  assert.match(multiLatex, /\\usepackage\{booktabs,\s*multirow\}/);
  assert.match(multiLatex, /\\begin\{tabular\}\{llrrr\}/);
  assert.match(multiLatex, /Method & Stat\. &/);
  assert.match(multiLatex, /\\multirow\{2\}\{\*\}\{Ours \(r04\/b02\)\}\s*&\s*Mean\s*&\s*\\textbf\{84\.62\}\s*&\s*\\textbf\{0\.081\}\s*&\s*123\.6\s*\\\\/);
  assert.match(multiLatex, /&\s*Std\s*&\s*0\.14\s*&\s*0\.002\s*&\s*---\s*\\\\/);
  assert.match(multiLatex, /\\multirow\{2\}\{\*\}\{FlashKV-v2\}\s*&\s*Mean\s*&\s*\\underline\{82\.81\}\s*&\s*\\underline\{0\.112\}\s*&\s*124\.0\s*\\\\/);
  assert.match(multiLatex, /\\addlinespace/);
  // Verify NO `\textbf` or `\underline` ever appears on a `& Std &` line!
  for (const ln of multiLatex.split('\n')) {
    if (/&\s*Std\s*&/.test(ln)) {
      assert.equal(/\\textbf|\\underline/.test(ln), false, `Std row must never bold/underline values: ${ln}`);
    }
  }

  // 3. Verify 2px `.cell-microbar` rendered inside numeric metric cells & interactive mode switch in DOM
  const microbars = env.appRoot.querySelectorAll('.cell-microbar');
  assert.ok(microbars.length >= 4, 'Booktabs metric columns must render 2px .cell-microbar indicators');

  const multiModeBtn = env.appRoot.querySelector('[data-latex-mode="multirow"]');
  assert.ok(multiModeBtn, 'Table toolbar must expose [Multirow (Mean/Std)] mode switch');
  multiModeBtn.dispatchEvent('click');
  const copyLatexBtn = env.appRoot.querySelector('[data-action="copy-table-latex"]');
  assert.ok(copyLatexBtn);
  copyLatexBtn.dispatchEvent('click');
  assert.ok(env.copiedTexts.some((t) => /\\multirow\{2\}/.test(t)));

  // 4. T225 Red Line #3: `parseHashRoute` returns ONLY keys actually present in hash string!
  assert.deepEqual({ ...tbl.parseHashRoute('') }, {});
  assert.deepEqual({ ...tbl.parseHashRoute('#topic=T9') }, { topic: 'T9' });
  assert.deepEqual(
    { ...tbl.parseHashRoute('#topic=T9&round=r02&branch=b1') },
    { topic: 'T9', round: 'r02', branch: 'b1' }
  );
  assert.deepEqual(
    { ...tbl.parseHashRoute('#topic=T9&scale=log&pruned=0&latex=multirow') },
    { topic: 'T9', scale: 'log', pruned: '0', latex: 'multirow' }
  );
});

test('T335. [v3.0 Path Hygiene & Line Ceiling Gate] Owned portal & showcase files contain 0 personal paths and stay within <= 3800 line ceilings', () => {
  const winUsersPat = new RegExp('[A-Za-z]:\\\\Users\\\\', 'i');
  const winProgFilesPat = new RegExp('[A-Za-z]:\\\\Program Files', 'i');
  const macUsersPat = new RegExp('(?:^|[\'"`\\s])/Users/[A-Za-z0-9._-]+');
  const linuxHomePat = new RegExp('(?:^|[\'"`\\s])/home/[A-Za-z0-9._-]+');

  const ownedFiles = [
    'plugin/hooks/lib-portal-hero-studio.mjs',
    'plugin/hooks/lib-portal-collector.mjs',
    'plugin/hooks/lib-portal-renderer.mjs',
    'docs/index.html',
    'docs/js/showcase-data.js',
    'docs/js/showcase-app.js',
    'tests/showcase-ui.test.mjs',
    'tests/eureka-v30-portal-observatory.test.mjs',
    'tests/eureka-v31-portal-hero-studio.test.mjs',
  ];

  for (const rel of ownedFiles) {
    const abs = path.join(REPO_ROOT, rel);
    const content = fs.readFileSync(abs, 'utf8');
    assert.equal(winUsersPat.test(content), false, `Personal Windows Users path forbidden in ${rel}`);
    assert.equal(winProgFilesPat.test(content), false, `Hardcoded Program Files path forbidden in ${rel}`);
    assert.equal(macUsersPat.test(content), false, `Personal macOS /Users path forbidden in ${rel}`);
    assert.equal(linuxHomePat.test(content), false, `Personal Linux /home path forbidden in ${rel}`);
  }

  const heroCount = fs.readFileSync(path.join(REPO_ROOT, 'plugin/hooks/lib-portal-hero-studio.mjs'), 'utf8').split(/\r?\n/).length;
  assert.ok(heroCount <= 950, `plugin/hooks/lib-portal-hero-studio.mjs line count ${heroCount} exceeds 950-line ceiling`);

  for (const hookRel of ['plugin/hooks/lib-portal-collector.mjs', 'plugin/hooks/lib-portal-renderer.mjs']) {
    const lineCount = fs.readFileSync(path.join(REPO_ROOT, hookRel), 'utf8').split(/\r?\n/).length;
    assert.ok(lineCount <= 3800, `${hookRel} line count ${lineCount} exceeds 3800-line ceiling`);
  }
});

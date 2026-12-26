/* Eureka Research Swarm v3.2.2 — showcase interactions (classic <script defer>; works from file:// and GitHub Pages; DOM built with textContent only) */
(function () {
  'use strict';

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var STORAGE_LANG_KEY = 'eureka_showcase_lang';
  var STORAGE_THEME_KEY = 'eureka_showcase_theme';
  var PHASE_AUTOPLAY_MS = 6000;

  var DATA = typeof window !== 'undefined' ? window.EUREKA_SHOWCASE_DATA : null;
  if (!DATA) {
    return;
  }

  /* --------------------------------------------------------------------------
   * 1. Storage (never throws, even under a locked-down file:// origin) & DOM helpers
   * -------------------------------------------------------------------------- */
  function safeStorageGet(key, fallback) {
    try {
      var v = window.localStorage.getItem(key);
      return v ? v : fallback;
    } catch (_err) {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      window.localStorage.setItem(key, val);
    } catch (_err) {
      /* storage unavailable: keep the choice for this visit only */
    }
  }

  function clearNode(node) {
    if (!node) return;
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i += 1) {
        node.setAttribute(keys[i], String(attrs[keys[i]]));
      }
    }
    return node;
  }

  function pick(bilingualObj, lang) {
    if (bilingualObj === null || bilingualObj === undefined) return '';
    if (typeof bilingualObj === 'string') return bilingualObj;
    return bilingualObj[lang] || bilingualObj.zh || bilingualObj.en || '';
  }

  function t(key, lang) {
    var dict = DATA.i18n[lang || state.lang] || DATA.i18n.zh;
    if (Object.prototype.hasOwnProperty.call(dict, key)) {
      return dict[key];
    }
    return key;
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i += 1) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  /* --------------------------------------------------------------------------
   * 2. SF Symbols–style line icons (drawn as SVG paths) & coloured squircles
   * -------------------------------------------------------------------------- */
  var ICONS = {
    person: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21c0-4.1 3.6-7 8-7s8 2.9 8 7' }]],
    people: [
      ['circle', { cx: 9, cy: 8, r: 3.5 }],
      ['path', { d: 'M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6' }],
      ['circle', { cx: 17, cy: 9, r: 2.8 }],
      ['path', { d: 'M17 14.2c2.7.3 4.5 2.4 4.5 5.3' }]
    ],
    bubble: [['path', { d: 'M21 11.5c0 4.4-4 8-9 8-1.3 0-2.6-.2-3.7-.7L3 20l1.4-4.1C3.5 14.6 3 13.1 3 11.5c0-4.4 4-8 9-8s9 3.6 9 8z' }]],
    sitemap: [
      ['rect', { x: 9, y: 2.5, width: 6, height: 5, rx: 1.2 }],
      ['rect', { x: 2.5, y: 16.5, width: 6, height: 5, rx: 1.2 }],
      ['rect', { x: 15.5, y: 16.5, width: 6, height: 5, rx: 1.2 }],
      ['path', { d: 'M12 7.5V12M5.5 16.5V12h13v4.5' }]
    ],
    shield: [
      ['path', { d: 'M12 2.8 4.5 5.6v6.1c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V5.6z' }],
      ['path', { d: 'm8.8 12 2.3 2.3 4.3-4.6' }]
    ],
    chart: [['path', { d: 'M4 19.5h16' }], ['path', { d: 'm5 15 4.5-5 4 3.5L20 6' }]],
    sparkles: [
      ['path', { d: 'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z' }],
      ['path', { d: 'M18.5 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z' }]
    ],
    lock: [['rect', { x: 4.5, y: 10.5, width: 15, height: 10.5, rx: 2.5 }], ['path', { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' }]],
    play: [['path', { d: 'M7.5 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L8.7 4.5a.8.8 0 0 0-1.2.7z' }]],
    pause: [['path', { d: 'M8.5 5v14M15.5 5v14' }]],
    compass: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm15.5 8.5-2 5-5 2 2-5z' }]],
    cpu: [
      ['rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }],
      ['rect', { x: 9.5, y: 9.5, width: 5, height: 5, rx: 0.8 }],
      ['path', { d: 'M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5' }]
    ],
    lightbulb: [
      ['path', { d: 'M9 18h6M10 21.5h4' }],
      ['path', { d: 'M12 2.5a6.5 6.5 0 0 0-3.8 11.8c.5.4.8 1 .8 1.6V16h6v-.1c0-.6.3-1.2.8-1.6A6.5 6.5 0 0 0 12 2.5z' }]
    ],
    book: [['path', { d: 'M4.5 19V5a2 2 0 0 1 2-2h13v14.5h-13a2 2 0 0 0-2 2 2 2 0 0 0 2 2h13' }]],
    scale: [
      ['path', { d: 'M12 3v18M7.5 21h9M5 6.5h14' }],
      ['path', { d: 'M2.3 13.5a2.7 2.7 0 0 0 5.4 0L5 6.5z' }],
      ['path', { d: 'M16.3 13.5a2.7 2.7 0 0 0 5.4 0L19 6.5z' }]
    ],
    ruler: [['path', { d: 'M3.5 16.5 16.5 3.5l4 4-13 13z' }], ['path', { d: 'M7 13l2 2M10 10l2 2M13 7l2 2' }]],
    wrench: [['path', { d: 'M14.7 6.3a4.5 4.5 0 0 0-5.9 5.9L3.5 17.5a2.1 2.1 0 0 0 3 3l5.3-5.3a4.5 4.5 0 0 0 5.9-5.9l-2.8 2.8-2.6-.6-.6-2.6z' }]],
    database: [
      ['ellipse', { cx: 12, cy: 5.5, rx: 7.5, ry: 3 }],
      ['path', { d: 'M4.5 5.5v13c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-13' }],
      ['path', { d: 'M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3' }]
    ],
    flask: [['path', { d: 'M9.5 2.5h5M10 2.5v6.2L4.6 18.4a2 2 0 0 0 1.8 3.1h11.2a2 2 0 0 0 1.8-3.1L14 8.7V2.5' }], ['path', { d: 'M7 15h10' }]],
    refresh: [
      ['path', { d: 'M20 11a8 8 0 0 0-14.3-4.9L4 8' }],
      ['path', { d: 'M4 3.5V8h4.5' }],
      ['path', { d: 'M4 13a8 8 0 0 0 14.3 4.9L20 16' }],
      ['path', { d: 'M20 20.5V16h-4.5' }]
    ],
    branch: [
      ['circle', { cx: 6, cy: 5.5, r: 2.5 }],
      ['circle', { cx: 6, cy: 18.5, r: 2.5 }],
      ['circle', { cx: 18, cy: 7.5, r: 2.5 }],
      ['path', { d: 'M6 8v8M18 10c0 4-6 3.5-11 7' }]
    ],
    box: [['path', { d: 'M21 7.5 12 3 3 7.5v9L12 21l9-4.5z' }], ['path', { d: 'M3 7.5 12 12l9-4.5M12 12v9' }]],
    wand: [['path', { d: 'M4 20 15 9M13.5 7.5l3 3' }], ['path', { d: 'M18 2.5v3M16.5 4h3M20.5 8.5v2M19.5 9.5h2M10 3v2M9 4h2' }]],
    code: [['path', { d: 'm8 7-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15' }]],
    sigma: [['path', { d: 'M18 4.5H6l6.5 7.5L6 19.5h12' }]],
    check: [['path', { d: 'm5 12.5 4.5 4.5L19 7.5' }]],
    xmark: [['path', { d: 'M6.5 6.5l11 11M17.5 6.5l-11 11' }]],
    search: [['circle', { cx: 11, cy: 11, r: 7 }], ['path', { d: 'm20.5 20.5-4.5-4.5' }]],
    clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3.5 2' }]],
    doc: [['path', { d: 'M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z' }], ['path', { d: 'M14 2.5V8h5.5M8.5 13h7M8.5 17h5' }]],
    copy: [
      ['rect', { x: 8.5, y: 8.5, width: 12, height: 12, rx: 2.5 }],
      ['path', { d: 'M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3' }]
    ],
    arrowRight: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
    pencil: [['path', { d: 'M15.5 4.5l4 4L8 20H4v-4z' }], ['path', { d: 'M13 7l4 4' }]],
    ban: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm5.6 5.6 12.8 12.8' }]],
    flag: [['path', { d: 'M5 21V4M5 4h12l-2.5 4.5L17 13H5' }]],
    folder: [['path', { d: 'M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z' }]],
    warning: [['path', { d: 'M12 3.5 2.5 20h19z' }], ['path', { d: 'M12 10v4.5M12 17.5v.01' }]],
    terminal: [['rect', { x: 2.5, y: 4, width: 19, height: 16, rx: 3 }], ['path', { d: 'm7 9.5 3 2.5-3 2.5M12.5 15h4.5' }]],
    hand: [
      ['path', { d: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14' }],
      ['path', { d: 'M17 9.5a1.5 1.5 0 0 1 3 0V15a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L3.2 16a1.6 1.6 0 0 1 2.4-2.1L8 16' }]
    ]
  };

  function icon(name, className) {
    var svg = svgEl('svg', {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'ei-glyph' + (className ? ' ' + className : '')
    });
    var parts = ICONS[name] || ICONS.sparkles;
    for (var i = 0; i < parts.length; i += 1) {
      svg.appendChild(svgEl(parts[i][0], parts[i][1]));
    }
    return svg;
  }

  function squircle(name, tint, size) {
    var box = el('span', 'ei-squircle ei-squircle--' + (size || 'md'));
    box.setAttribute('data-tint', tint || 'blue');
    box.setAttribute('aria-hidden', 'true');
    box.appendChild(icon(name));
    return box;
  }

  function capsule(text, tone) {
    return el('span', 'ei-capsule' + (tone ? ' ei-capsule--' + tone : ''), text);
  }

  function label(text, className) {
    return el('div', 'ei-label' + (className ? ' ' + className : ''), text);
  }

  /* --------------------------------------------------------------------------
   * 3. State
   * -------------------------------------------------------------------------- */
  function mediaMatches(query) {
    try {
      return typeof window.matchMedia === 'function' && Boolean(window.matchMedia(query).matches);
    } catch (_err) {
      return false;
    }
  }

  function prefersReducedMotion() {
    return mediaMatches('(prefers-reduced-motion: reduce)');
  }

  var storedTheme = safeStorageGet(STORAGE_THEME_KEY, '');
  var storedLang = safeStorageGet(STORAGE_LANG_KEY, '');
  var browserLang = (typeof navigator !== 'undefined' && navigator && navigator.language) || '';

  var state = {
    lang: storedLang === 'en' || storedLang === 'zh' ? storedLang : /^en\b/i.test(browserLang) ? 'en' : 'zh',
    theme:
      storedTheme === 'midnight' || storedTheme === 'daylight'
        ? storedTheme
        : mediaMatches('(prefers-color-scheme: dark)')
          ? 'midnight'
          : 'daylight',
    phaseIdx: 0,
    phasePickedOption: {},
    autoplayActive: false,
    autoplayTimer: null,
    thinkingMode: 'standard',
    bridgePhase: 'convergence',
    selectedBridgeId: 'B2',
    portalLayer: 'advisor',
    selectedNodeId: DATA.portalDemo.student.defaultNodeId || 'r04-slim',
    diffRoundA: DATA.portalDemo.student.defaultDiffA || 'r02-b2',
    diffRoundB: DATA.portalDemo.student.defaultDiffB || 'r04-slim',
    paperFormat: 'latex',
    agentGroup: 'all',
    selectedAgentId: 'user-liaison',
    domainId: 'ai-ml',
    wisdomAxisIdx: 0,
    wisdomTacticIdx: 0,
    hostId: 'antigravity',
    toastTimer: null
  };

  /* --------------------------------------------------------------------------
   * 4. Segmented controls: the glass "droplet" thumb slides under the active button
   * -------------------------------------------------------------------------- */
  var observedSegmentedBars = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
  var segmentedResizeObserver = null;

  function syncCapsuleThumb(bar, instant) {
    if (!bar) return;
    var thumb = bar.querySelector('.capsule-thumb');
    var activeBtn = bar.querySelector('.seg-btn.is-active');
    if (!thumb || !activeBtn) return;
    if (instant && thumb.style) {
      thumb.style.transition = 'none';
    }
    var x = activeBtn.offsetLeft;
    var y = activeBtn.offsetTop !== undefined ? activeBtn.offsetTop : 3;
    var w = activeBtn.offsetWidth;
    var h = activeBtn.offsetHeight;
    var prevX = bar.style.getPropertyValue ? bar.style.getPropertyValue('--thumb-x') : '';
    var prevY = bar.style.getPropertyValue ? bar.style.getPropertyValue('--thumb-y') : '';
    bar.style.setProperty('--thumb-x', x + 'px');
    bar.style.setProperty('--thumb-y', y + 'px');
    bar.style.setProperty('--thumb-w', w + 'px');
    if (h) {
      bar.style.setProperty('--thumb-h', h + 'px');
    }
    thumb.style.setProperty('--thumb-x', x + 'px');
    thumb.style.setProperty('--thumb-y', y + 'px');
    thumb.style.setProperty('--thumb-w', w + 'px');
    if (h) {
      thumb.style.setProperty('--thumb-h', h + 'px');
    }
    if (w > 0) {
      bar.classList.add('is-synced');
    }
    if (instant && thumb.style) {
      thumb.classList.remove('is-morphing');
      void thumb.offsetWidth;
      thumb.style.transition = '';
      return;
    }
    /* Liquid "jelly" stretch while the droplet travels to a new segment */
    if ((prevX && prevX !== x + 'px') || (prevY && prevY !== y + 'px')) {
      thumb.classList.remove('is-morphing');
      void thumb.offsetWidth;
      thumb.classList.add('is-morphing');
      setTimeout(function () {
        thumb.classList.remove('is-morphing');
      }, 520);
    }
  }

  function syncAllCapsuleThumbs() {
    var bars = document.querySelectorAll('.liquid-segmented');
    for (var i = 0; i < bars.length; i += 1) {
      observeSegmentedBar(bars[i]);
      syncCapsuleThumb(bars[i], true);
    }
    syncDockThumb();
  }

  function observeSegmentedBar(bar) {
    if (!bar || !observedSegmentedBars || observedSegmentedBars.has(bar)) return;
    observedSegmentedBars.add(bar);
    if (typeof window.ResizeObserver === 'function') {
      if (!segmentedResizeObserver) {
        segmentedResizeObserver = new window.ResizeObserver(function (entries) {
          for (var i = 0; i < entries.length; i += 1) {
            syncCapsuleThumb(entries[i].target, true);
          }
        });
      }
      segmentedResizeObserver.observe(bar);
    }
  }

  function centerActivePillHorizontally(bar, btn) {
    if (!bar || !btn || bar.scrollWidth <= bar.clientWidth + 4) return;
    var targetLeft = btn.offsetLeft - (bar.clientWidth - btn.offsetWidth) / 2;
    try {
      bar.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    } catch (_err) {
      bar.scrollLeft = Math.max(0, targetLeft);
    }
  }

  function ensureSegmentedButtons(bar, dataAttr, items, activeValue, labelGetter) {
    if (!bar) return;
    var thumb = bar.querySelector('.capsule-thumb');
    if (!thumb) {
      thumb = el('span', 'capsule-thumb');
      thumb.setAttribute('aria-hidden', 'true');
      bar.insertBefore(thumb, bar.firstChild);
    }
    var existing = bar.querySelectorAll('.seg-btn[' + dataAttr + ']');
    if (existing.length === items.length) {
      for (var i = 0; i < existing.length; i += 1) {
        var btn = existing[i];
        var val = btn.getAttribute(dataAttr);
        var matchedItem = items[i];
        for (var j = 0; j < items.length; j += 1) {
          if (String(items[j].val) === String(val)) {
            matchedItem = items[j];
            break;
          }
        }
        btn.textContent = labelGetter(matchedItem);
        var isAct = String(val) === String(activeValue);
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      }
    } else {
      clearNode(bar);
      bar.appendChild(thumb);
      for (var k = 0; k < items.length; k += 1) {
        var item = items[k];
        var newBtn = el('button', 'seg-btn', labelGetter(item));
        newBtn.type = 'button';
        newBtn.setAttribute('role', 'tab');
        newBtn.setAttribute(dataAttr, String(item.val));
        var active = String(item.val) === String(activeValue);
        if (active) newBtn.classList.add('is-active');
        newBtn.setAttribute('aria-selected', active ? 'true' : 'false');
        bar.appendChild(newBtn);
      }
    }
    observeSegmentedBar(bar);
    syncCapsuleThumb(bar);
  }

  /* Floating dock: a soft glass pill follows the section you are reading */
  function syncDockThumb() {
    var links = document.querySelector('.dock-links');
    if (!links) return;
    var current = links.querySelector('.dock-link.is-current');
    if (!current || !current.offsetWidth) {
      links.classList.remove('has-current');
      return;
    }
    links.style.setProperty('--thumb-x', current.offsetLeft + 'px');
    links.style.setProperty('--thumb-y', current.offsetTop + 'px');
    links.style.setProperty('--thumb-w', current.offsetWidth + 'px');
    links.style.setProperty('--thumb-h', current.offsetHeight + 'px');
    links.classList.add('has-current');
  }

  /* --------------------------------------------------------------------------
   * 5. Clipboard (HTTPS + file:// fallback) & Dynamic Island toast
   * -------------------------------------------------------------------------- */
  function showLiquidToast(message) {
    var toast = document.getElementById('liquid-toast');
    if (!toast) return;
    var textNode = document.getElementById('liquid-toast-text') || toast;
    textNode.textContent = message;

    toast.removeAttribute('hidden');
    toast.setAttribute('aria-hidden', 'false');
    toast.setAttribute('data-visible', 'true');
    toast.classList.add('is-visible');

    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
    }
    state.toastTimer = setTimeout(function () {
      toast.classList.remove('is-visible');
      toast.setAttribute('aria-hidden', 'true');
      toast.removeAttribute('data-visible');
    }, 2400);
  }

  function execCommandCopyFallback(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    var prevFocus = document.activeElement;
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      ta.setSelectionRange(0, text.length);
    } catch (_err) {
      /* older engines */
    }
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_err2) {
      ok = false;
    }
    document.body.removeChild(ta);
    if (prevFocus && typeof prevFocus.focus === 'function') {
      try {
        prevFocus.focus({ preventScroll: true });
      } catch (_err3) {
        /* ignore */
      }
    }
    return ok;
  }

  function copyTextUniversal(text, toastKey) {
    var msg = t(toastKey || 'toast.copied');
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === 'function' &&
      window.isSecureContext
    ) {
      navigator.clipboard.writeText(text).then(
        function () {
          showLiquidToast(msg);
        },
        function () {
          execCommandCopyFallback(text);
          showLiquidToast(msg);
        }
      );
      return;
    }
    execCommandCopyFallback(text);
    showLiquidToast(msg);
  }

  function copyButton(labelText, attrName, attrValue, extraClass) {
    var btn = el('button', 'liquid-btn liquid-btn-sm' + (extraClass ? ' ' + extraClass : ''));
    btn.type = 'button';
    btn.setAttribute(attrName, attrValue);
    btn.appendChild(icon('copy'));
    btn.appendChild(el('span', null, labelText));
    return btn;
  }

  /* --------------------------------------------------------------------------
   * 6. Light that follows the pointer across cards (skipped for reduced motion)
   * -------------------------------------------------------------------------- */
  function initPointerSpecularGlare() {
    var pendingCard = null;
    var lastX = 0;
    var lastY = 0;
    var rafId = 0;

    function flushGlare() {
      rafId = 0;
      if (!pendingCard) return;
      var rect = pendingCard.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        var pctX = Math.max(0, Math.min(100, ((lastX - rect.left) / rect.width) * 100));
        var pctY = Math.max(0, Math.min(100, ((lastY - rect.top) / rect.height) * 100));
        pendingCard.style.setProperty('--mx', pctX.toFixed(1) + '%');
        pendingCard.style.setProperty('--my', pctY.toFixed(1) + '%');
      }
      pendingCard = null;
    }

    document.addEventListener(
      'pointermove',
      function (ev) {
        if (prefersReducedMotion()) return;
        if (!ev.target || typeof ev.target.closest !== 'function') return;
        var card = ev.target.closest('.liquid-card');
        if (!card) return;
        pendingCard = card;
        lastX = ev.clientX;
        lastY = ev.clientY;
        if (!rafId && typeof window.requestAnimationFrame === 'function') {
          rafId = window.requestAnimationFrame(flushGlare);
        }
      },
      { passive: true }
    );
  }

  /* --------------------------------------------------------------------------
   * 7. Scroll effects: sections ease in, the dock highlights where you are
   * -------------------------------------------------------------------------- */
  function initScrollEffects() {
    var IO = window.IntersectionObserver;
    if (typeof IO !== 'function') return;
    var sections = document.querySelectorAll('.showcase-section');

    if (!prefersReducedMotion()) {
      document.documentElement.classList.add('has-reveal');
      var revealObserver = new IO(
        function (entries) {
          for (var i = 0; i < entries.length; i += 1) {
            if (entries[i].isIntersecting) {
              entries[i].target.classList.add('is-revealed');
              revealObserver.unobserve(entries[i].target);
            }
          }
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.04 }
      );
      for (var s = 0; s < sections.length; s += 1) {
        revealObserver.observe(sections[s]);
      }
    }

    var dockObserver = new IO(
      function (entries) {
        for (var i = 0; i < entries.length; i += 1) {
          if (!entries[i].isIntersecting) continue;
          var id = entries[i].target.id;
          var links = document.querySelectorAll('.dock-link');
          for (var j = 0; j < links.length; j += 1) {
            var isCur = links[j].getAttribute('href') === '#' + id;
            links[j].classList.toggle('is-current', isCur);
            if (isCur) {
              links[j].setAttribute('aria-current', 'location');
            } else {
              links[j].removeAttribute('aria-current');
            }
          }
          syncDockThumb();
        }
      },
      { rootMargin: '-42% 0px -52% 0px', threshold: 0 }
    );
    for (var d = 0; d < sections.length; d += 1) {
      dockObserver.observe(sections[d]);
    }
  }

  /* --------------------------------------------------------------------------
   * 8. Section renderers
   * -------------------------------------------------------------------------- */
  function applyThemeToDocument() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var btn = document.getElementById('theme-toggle');
    if (!btn) return;
    var text = state.theme === 'daylight' ? t('nav.themeDay') : t('nav.themeNight');
    btn.setAttribute('aria-label', text);
    btn.setAttribute('title', text);
    btn.setAttribute('data-theme-state', state.theme);
    if (btn.children.length === 0) {
      btn.textContent = state.theme === 'daylight' ? '☾' : '☀';
    }
  }

  function applyStaticI18n() {
    var lang = state.lang;
    document.documentElement.setAttribute('lang', lang === 'zh' ? 'zh-CN' : 'en');
    document.title = t('meta.title');
    var metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', t('meta.description'));
    }

    var langToggle = document.getElementById('lang-toggle');
    if (langToggle) {
      var btns = langToggle.querySelectorAll('.seg-btn[data-set-lang]');
      for (var i = 0; i < btns.length; i += 1) {
        var isAct = btns[i].getAttribute('data-set-lang') === lang;
        btns[i].classList.toggle('is-active', isAct);
        btns[i].setAttribute('aria-pressed', isAct ? 'true' : 'false');
      }
      syncCapsuleThumb(langToggle);
    }

    var dict = DATA.i18n[lang] || DATA.i18n.zh;
    var nodes = document.querySelectorAll('[data-i18n]');
    for (var j = 0; j < nodes.length; j += 1) {
      var key = nodes[j].getAttribute('data-i18n');
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        nodes[j].textContent = dict[key];
      }
    }
  }

  /* Hero: key numbers + "how the team works together" card */
  function renderHero() {
    var lang = state.lang;
    var metricsRoot = document.getElementById('hero-metrics');
    if (metricsRoot) {
      clearNode(metricsRoot);
      var wrap = el('div', 'ei-badges-wrap');
      for (var b = 0; b < DATA.hero.badges.length; b += 1) {
        var badge = DATA.hero.badges[b];
        var stat = el('div', 'ei-stat');
        stat.appendChild(el('strong', 'ei-stat-value', badge.value));
        stat.appendChild(el('span', 'ei-stat-label', pick(badge, lang)));
        wrap.appendChild(stat);
      }
      metricsRoot.appendChild(wrap);
    }

    var root = document.getElementById('hero-diagram-root');
    if (!root) return;
    clearNode(root);
    var loop = DATA.hero.dualLoop;

    var head = el('div', 'ei-card-head');
    head.appendChild(el('h2', 'ei-card-title', t('hero.diagramTitle')));
    head.appendChild(el('p', 'ei-card-sub', t('hero.diagramSubtitle')));
    root.appendChild(head);

    var flow = el('ol', 'ei-flow');
    for (var n = 0; n < loop.nodes.length; n += 1) {
      var node = loop.nodes[n];
      var step = el('li', 'ei-flow-step');
      var row = el('div', 'ei-flow-row');
      row.appendChild(squircle(node.icon, node.tint, 'lg'));
      var body = el('div', 'ei-flow-body');
      var top = el('div', 'ei-flow-top');
      top.appendChild(el('strong', 'ei-flow-title', pick(node.title, lang)));
      top.appendChild(el('span', 'ei-flow-tag', pick(node.loopTag, lang)));
      body.appendChild(top);
      body.appendChild(el('p', 'ei-flow-desc', pick(node.desc, lang)));
      row.appendChild(body);
      step.appendChild(row);
      if (node.linkToNext) {
        var link = el('div', 'ei-flow-link');
        link.appendChild(el('span', 'ei-flow-line'));
        link.appendChild(el('span', 'ei-flow-link-text', pick(node.linkToNext, lang)));
        step.appendChild(link);
      }
      flow.appendChild(step);
    }
    root.appendChild(flow);

    var pillars = el('div', 'ei-pillars');
    for (var p = 0; p < loop.pillars.length; p += 1) {
      var pillar = loop.pillars[p];
      var card = el('div', 'ei-pillar');
      card.appendChild(squircle(pillar.icon, pillar.tint, 'sm'));
      card.appendChild(el('strong', 'ei-pillar-title', pick(pillar.title, lang)));
      card.appendChild(el('p', 'ei-pillar-desc', pick(pillar.desc, lang)));
      pillars.appendChild(card);
    }
    root.appendChild(pillars);
  }

  /* Why: five problems, before vs. after */
  function renderPainPoints() {
    var lang = state.lang;
    var grid = document.getElementById('pain-points-grid');
    if (!grid) return;
    clearNode(grid);
    for (var i = 0; i < DATA.painPoints.length; i += 1) {
      var p = DATA.painPoints[i];
      var card = el('article', 'liquid-card ei-pain-card');
      var head = el('div', 'ei-pain-head');
      head.appendChild(squircle(p.icon, p.tint, 'md'));
      head.appendChild(el('span', 'ei-pain-num', p.num));
      card.appendChild(head);
      card.appendChild(el('h3', 'ei-pain-title', pick(p.title, lang)));

      var before = el('div', 'ei-pain-row ei-pain-row--before');
      var beforeLabel = el('div', 'ei-pain-label');
      beforeLabel.appendChild(icon('xmark', 'ei-pain-mark'));
      beforeLabel.appendChild(el('span', null, t('pain.legacyLabel')));
      before.appendChild(beforeLabel);
      before.appendChild(el('p', 'ei-pain-text', pick(p.legacy, lang)));
      card.appendChild(before);

      var after = el('div', 'ei-pain-row ei-pain-row--after');
      var afterLabel = el('div', 'ei-pain-label');
      afterLabel.appendChild(icon('check', 'ei-pain-mark'));
      afterLabel.appendChild(el('span', null, t('pain.eurekaLabel')));
      after.appendChild(afterLabel);
      after.appendChild(el('p', 'ei-pain-text', pick(p.eureka, lang)));
      card.appendChild(after);

      grid.appendChild(card);
    }
  }

  /* How it works: Messages-style chat on the left, backstage on the right */
  function renderPipeline() {
    var lang = state.lang;
    var phase = DATA.phases[state.phaseIdx];

    var phaseItems = [];
    for (var i = 0; i < DATA.phases.length; i += 1) {
      phaseItems.push({ val: DATA.phases[i].id, phase: DATA.phases[i] });
    }
    ensureSegmentedButtons(document.getElementById('phase-tabs'), 'data-phase', phaseItems, state.phaseIdx, function (item) {
      return item.phase.code + ' · ' + pick(item.phase.shortTitle, lang);
    });

    var autoBtn = document.getElementById('btn-phase-autoplay');
    if (autoBtn) {
      clearNode(autoBtn);
      autoBtn.appendChild(icon(state.autoplayActive ? 'pause' : 'play'));
      autoBtn.appendChild(el('span', null, t(state.autoplayActive ? 'pipeline.autoplayPause' : 'pipeline.autoplayStart')));
      autoBtn.setAttribute('aria-pressed', state.autoplayActive ? 'true' : 'false');
      autoBtn.classList.toggle('is-playing', state.autoplayActive);
    }

    var head = document.getElementById('phase-stage-head');
    if (head) {
      clearNode(head);
      var kicker = el('div', 'ei-stage-step');
      kicker.appendChild(el('span', 'ei-stage-step-num', phase.code));
      kicker.appendChild(el('span', 'ei-stage-step-of', '/ ' + DATA.phases.length));
      head.appendChild(kicker);
      var text = el('div', 'ei-stage-text');
      text.appendChild(el('h3', 'ei-stage-title', pick(phase.title, lang)));
      text.appendChild(el('p', 'ei-stage-summary', pick(phase.summary, lang)));
      head.appendChild(text);
      if (state.autoplayActive) {
        var bar = el('div', 'ei-autoplay-bar');
        bar.setAttribute('aria-hidden', 'true');
        bar.appendChild(el('span', 'ei-autoplay-fill'));
        head.appendChild(bar);
      }
    }

    /* Left: what you see in your chat */
    var userPane = document.getElementById('phase-user-pane');
    if (userPane) {
      clearNode(userPane);
      userPane.appendChild(label(t('pipeline.userPaneTitle'), 'ei-pane-label'));
      var phone = el('div', 'ei-phone');
      var chatHead = el('div', 'ei-chat-head');
      var avatar = squircle('bubble', 'teal', 'md');
      avatar.classList.add('ei-avatar');
      chatHead.appendChild(avatar);
      var who = el('div', 'ei-chat-who');
      who.appendChild(el('strong', null, t('pipeline.chatName')));
      who.appendChild(el('span', null, t('pipeline.chatStatus')));
      chatHead.appendChild(who);
      phone.appendChild(chatHead);

      var chat = el('div', 'ei-chat-body');
      if (phase.userIsSystem) {
        chat.appendChild(el('div', 'ei-chat-system', pick(phase.userAction, lang)));
      } else {
        chat.appendChild(el('div', 'ei-bubble ei-bubble--me', pick(phase.userAction, lang)));
      }
      chat.appendChild(el('div', 'ei-bubble ei-bubble--them', pick(phase.chatPreview, lang)));

      if (phase.decisionOptions && phase.decisionOptions.length) {
        var dec = el('div', 'ei-decisions');
        dec.appendChild(el('div', 'ei-decisions-title', t('pipeline.decisionTitle')));
        var list = el('div', 'ei-decision-list');
        var picked = state.phasePickedOption[phase.id];
        for (var d = 0; d < phase.decisionOptions.length; d += 1) {
          var opt = phase.decisionOptions[d];
          var optBtn = el('button', 'ei-decision');
          optBtn.type = 'button';
          optBtn.setAttribute('data-pick-decision', opt.key);
          if (opt.recommended) optBtn.classList.add('is-recommended');
          if (picked === opt.key) optBtn.classList.add('is-picked');
          optBtn.appendChild(el('span', 'ei-decision-key', opt.key));
          optBtn.appendChild(el('span', 'ei-decision-text', pick(opt, lang)));
          if (opt.recommended) {
            optBtn.appendChild(capsule(t('pipeline.recommended'), 'blue'));
          }
          if (picked === opt.key) {
            optBtn.appendChild(icon('check', 'ei-decision-check'));
          }
          list.appendChild(optBtn);
        }
        dec.appendChild(list);
        chat.appendChild(dec);
      }
      phone.appendChild(chat);
      userPane.appendChild(phone);
    }

    /* Right: what the team is doing meanwhile */
    var swarmPane = document.getElementById('phase-swarm-pane');
    if (swarmPane) {
      clearNode(swarmPane);
      swarmPane.appendChild(label(t('pipeline.swarmPaneTitle'), 'ei-pane-label'));

      var guard = el('div', 'ei-guard');
      guard.appendChild(icon('shield'));
      guard.appendChild(el('span', null, pick(phase.guardBadge, lang)));
      swarmPane.appendChild(guard);

      var whoBlock = el('div', 'ei-block');
      whoBlock.appendChild(label(t('pipeline.activeAgentsLabel')));
      var chips = el('div', 'ei-agent-chips');
      for (var a = 0; a < phase.activeAgents.length; a += 1) {
        var ag = findById(DATA.agents, phase.activeAgents[a]);
        if (!ag) continue;
        var chip = el('span', 'ei-agent-chip');
        chip.appendChild(squircle(ag.icon, ag.tint, 'xs'));
        chip.appendChild(el('span', null, pick(ag.title, lang)));
        chips.appendChild(chip);
      }
      whoBlock.appendChild(chips);
      swarmPane.appendChild(whoBlock);

      var logBlock = el('div', 'ei-block');
      logBlock.appendChild(label(t('pipeline.boardTraceLabel')));
      var log = el('ol', 'ei-timeline');
      for (var l = 0; l < phase.boardLog.length; l += 1) {
        var item = phase.boardLog[l];
        var li = el('li', 'ei-timeline-item');
        li.appendChild(el('time', 'ei-timeline-time', item.time));
        li.appendChild(el('p', 'ei-timeline-text', pick(item, lang)));
        log.appendChild(li);
      }
      logBlock.appendChild(log);
      swarmPane.appendChild(logBlock);

      var fileBlock = el('div', 'ei-block');
      fileBlock.appendChild(label(t('pipeline.artifactsLabel')));
      var files = el('ul', 'ei-files');
      for (var f = 0; f < phase.artifacts.length; f += 1) {
        var art = phase.artifacts[f];
        var fileRow = el('li', 'ei-file');
        fileRow.appendChild(icon('doc', 'ei-file-icon'));
        var fileText = el('div', 'ei-file-text');
        fileText.appendChild(el('span', 'ei-file-name', pick(art, lang)));
        fileText.appendChild(el('code', 'ei-file-path', art.file));
        fileRow.appendChild(fileText);
        files.appendChild(fileRow);
      }
      fileBlock.appendChild(files);
      swarmPane.appendChild(fileBlock);
    }
  }

  function stopPhaseAutoplay() {
    state.autoplayActive = false;
    if (state.autoplayTimer) {
      clearInterval(state.autoplayTimer);
      state.autoplayTimer = null;
    }
  }

  function startPhaseAutoplay() {
    stopPhaseAutoplay();
    state.autoplayActive = true;
    renderPipeline();
    state.autoplayTimer = setInterval(function () {
      state.phaseIdx = (state.phaseIdx + 1) % DATA.phases.length;
      renderPipeline();
    }, PHASE_AUTOPLAY_MS);
  }

  /* v3.2.2 3-Tier Thinking Modes (Lite / Standard / Ultra), 6-Bridge Radar & Objective Reviewer */
  function normalizeThinkingModeKey(raw) {
    if (raw === 'lite' || raw === 'ultra') return raw;
    return 'standard';
  }

  function thinkingModeTone(modeKey) {
    if (modeKey === 'lite') return 'teal';
    if (modeKey === 'ultra') return 'purple';
    return 'blue';
  }

  function renderThinkingAndBridges() {
    if (!DATA.thinkingModes || !DATA.sixBridges) return;
    var lang = state.lang;
    var modeKey = normalizeThinkingModeKey(state.thinkingMode);
    var mode = DATA.thinkingModes[modeKey] || DATA.thinkingModes.standard;

    ensureSegmentedButtons(
      document.getElementById('thinking-mode-tabs'),
      'data-thinking-mode',
      [
        { val: 'lite', key: 'thinking.tabLite' },
        { val: 'standard', key: 'thinking.tabStandard' },
        { val: 'ultra', key: 'thinking.tabUltra' }
      ],
      modeKey,
      function (item) {
        return t(item.key, lang);
      }
    );

    var modeCard = document.getElementById('thinking-mode-card');
    if (modeCard) {
      clearNode(modeCard);
      modeCard.setAttribute('data-active-mode', modeKey);

      var mHead = el('div', 'ei-thinking-card-head');
      mHead.appendChild(squircle(mode.icon, mode.tint, 'lg'));
      var mTitles = el('div', 'ei-thinking-card-titles');
      var mMeta = el('div', 'ei-thinking-meta-row');
      mMeta.appendChild(capsule(pick(mode.badge, lang), thinkingModeTone(modeKey)));
      mMeta.appendChild(el('code', 'ei-thinking-flag', mode.flag));
      mTitles.appendChild(mMeta);
      mTitles.appendChild(el('h4', 'ei-thinking-card-title', pick(mode.title, lang)));
      mHead.appendChild(mTitles);
      modeCard.appendChild(mHead);

      modeCard.appendChild(el('p', 'ei-thinking-card-sub', pick(mode.summary, lang)));

      modeCard.appendChild(label(t('thinking.wakeLabel')));
      var cmd = el('div', 'ei-cmd ei-thinking-cmd');
      cmd.appendChild(icon('terminal', 'ei-cmd-icon'));
      cmd.appendChild(el('code', 'ei-cmd-text', pick(mode.command, lang)));
      cmd.appendChild(copyButton(t('thinking.copyModeBtn'), 'data-copy-thinking-mode', mode.id));
      modeCard.appendChild(cmd);

      modeCard.appendChild(label(t('thinking.stepsLabel')));
      var pList = el('ul', 'ei-list');
      for (var p = 0; p < mode.pillars.length; p += 1) {
        var pil = mode.pillars[p];
        var row = el('li', 'ei-list-row');
        row.appendChild(squircle(pil.icon, pil.tint, 'sm'));
        var body = el('div', 'ei-list-body');
        body.appendChild(el('strong', 'ei-list-title', pick(pil.title, lang)));
        body.appendChild(el('p', 'ei-list-text', pick(pil.desc, lang)));
        if (pil.code) {
          body.appendChild(el('code', 'ei-list-code', pil.code));
        }
        row.appendChild(body);
        pList.appendChild(row);
      }
      modeCard.appendChild(pList);

      if (modeKey === 'lite') {
        var liteShiftWrap = el('div', 'ei-gearshift-row');
        var liteShiftBtn = el('button', 'liquid-btn liquid-btn-sm ei-gearshift-btn ei-gearshift-btn--teal');
        liteShiftBtn.type = 'button';
        liteShiftBtn.setAttribute('data-thinking-mode', 'standard');
        liteShiftBtn.appendChild(icon('compass'));
        liteShiftBtn.appendChild(el('span', null, t('thinking.gearShiftLiteBtn')));
        liteShiftWrap.appendChild(liteShiftBtn);
        modeCard.appendChild(liteShiftWrap);
      } else if (modeKey === 'standard') {
        var shiftWrap = el('div', 'ei-gearshift-row');
        var shiftBtn = el('button', 'liquid-btn liquid-btn-sm ei-gearshift-btn');
        shiftBtn.type = 'button';
        shiftBtn.setAttribute('data-thinking-mode', 'ultra');
        shiftBtn.appendChild(icon('sparkles'));
        shiftBtn.appendChild(el('span', null, t('thinking.gearShiftBtn')));
        shiftWrap.appendChild(shiftBtn);
        modeCard.appendChild(shiftWrap);
      } else if (mode.salvageBox && mode.salvageBox.length > 0) {
        var salvage = el('div', 'ei-salvage-box');
        salvage.id = 'ultra-salvage-box';
        salvage.appendChild(label(t('thinking.salvageTitle')));
        var sList = el('ul', 'ei-salvage-list');
        for (var s = 0; s < mode.salvageBox.length; s += 1) {
          var sItem = mode.salvageBox[s];
          var sRow = el('li', 'ei-salvage-row');
          sRow.appendChild(capsule(pick(sItem.tag, lang), s === mode.salvageBox.length - 1 ? 'teal' : 'orange'));
          sRow.appendChild(el('p', 'ei-salvage-text', pick(sItem.text, lang)));
          sList.appendChild(sRow);
        }
        salvage.appendChild(sList);
        modeCard.appendChild(salvage);
      }
    }

    var bridgeCard = document.getElementById('six-bridge-card');
    if (bridgeCard) {
      if (bridgeCard.getAttribute('data-hydrated') !== 'true') {
        clearNode(bridgeCard);
        bridgeCard.setAttribute('data-hydrated', 'true');
      }
      var rHead = ensureSlot(bridgeCard, 'six-bridge-head', 'div', 'ei-layer-slot');
      clearNode(rHead);
      rHead.appendChild(layerHeader(t('thinking.radarBadge'), 'green', t('thinking.radarTitle'), t('thinking.radarDesc')));

      var phaseBar = ensureSlot(bridgeCard, 'bridge-phase-tabs', 'div', 'liquid-segmented ei-seg-sm ei-bridge-phase-bar');
      phaseBar.setAttribute('role', 'tablist');
      ensureSegmentedButtons(
        phaseBar,
        'data-bridge-phase',
        [
          { val: 'exploration', key: 'thinking.phaseExplore' },
          { val: 'convergence', key: 'thinking.phaseConverge' }
        ],
        state.bridgePhase,
        function (item) {
          return t(item.key, lang);
        }
      );

      var rBody = ensureSlot(bridgeCard, 'six-bridge-body', 'div', 'ei-layer-slot');
      clearNode(rBody);

      var grid = el('div', 'ei-bridge-grid');
      for (var b = 0; b < DATA.sixBridges.length; b += 1) {
        var br = DATA.sixBridges[b];
        var isLive = state.bridgePhase === 'convergence' || Boolean(br.activeInExploration);
        var isSel = br.id === state.selectedBridgeId;
        var tile = el('button', 'ei-bridge-tile' + (isSel ? ' is-selected' : '') + (isLive ? ' is-live' : ' is-deferred'));
        tile.type = 'button';
        tile.setAttribute('data-bridge-id', br.id);
        tile.setAttribute('aria-pressed', isSel ? 'true' : 'false');

        var tileTop = el('div', 'ei-bridge-tile-top');
        tileTop.appendChild(squircle(br.icon, isLive ? br.tint : 'gray', 'xs'));
        tileTop.appendChild(el('code', 'ei-bridge-id', br.id + ' · ' + br.code));
        tile.appendChild(tileTop);

        tile.appendChild(el('strong', 'ei-bridge-short', pick(br.shortTitle, lang)));
        tile.appendChild(
          capsule(
            t(isLive ? 'thinking.bridgeActiveBadge' : 'thinking.bridgeDeferredBadge'),
            isLive ? 'green' : ''
          )
        );
        grid.appendChild(tile);
      }
      rBody.appendChild(grid);

      var selBridge = findById(DATA.sixBridges, state.selectedBridgeId) || DATA.sixBridges[0];
      var detail = el('div', 'ei-bridge-detail');
      detail.id = 'bridge-detail-well';
      detail.appendChild(el('h5', 'ei-bridge-detail-title', pick(selBridge.title, lang)));

      var bs = el('div', 'ei-bridge-field');
      bs.appendChild(label(t('thinking.bridgeBlindSpotLabel')));
      bs.appendChild(el('p', null, pick(selBridge.blindSpot, lang)));
      detail.appendChild(bs);

      var act = el('div', 'ei-bridge-field');
      act.appendChild(label(t('thinking.bridgeActionLabel')));
      act.appendChild(el('p', null, pick(selBridge.action, lang)));
      detail.appendChild(act);

      rBody.appendChild(detail);

      if (DATA.objectiveReviewer) {
        var rev = DATA.objectiveReviewer;
        var revBox = el('div', 'ei-reviewer-box');
        revBox.id = 'objective-reviewer-callout';

        var revHead = el('div', 'ei-reviewer-head');
        revHead.appendChild(squircle('shield', 'teal', 'xs'));
        revHead.appendChild(capsule(pick(rev.badge, lang), 'teal'));
        revBox.appendChild(revHead);

        revBox.appendChild(el('h5', 'ei-reviewer-title', pick(rev.title, lang)));

        if (rev.rules && rev.rules.length) {
          var rList = el('ul', 'ei-reviewer-rules');
          for (var rr = 0; rr < rev.rules.length; rr += 1) {
            var rItem = el('li', 'ei-reviewer-rule');
            rItem.appendChild(icon('check'));
            rItem.appendChild(el('span', null, pick(rev.rules[rr], lang)));
            rList.appendChild(rItem);
          }
          revBox.appendChild(rList);
        }

        if (rev.subtracks && rev.subtracks.length) {
          revBox.appendChild(label(t('thinking.reviewerSubtrackLabel')));
          var chipWrap = el('div', 'ei-subtrack-chips');
          for (var st = 0; st < rev.subtracks.length; st += 1) {
            chipWrap.appendChild(el('code', 'ei-subtrack-chip', rev.subtracks[st]));
          }
          revBox.appendChild(chipWrap);
        }

        rBody.appendChild(revBox);
      }
    }
  }

  /* Results report: advisor / student / paper views */
  function findPortalNode(nodeId) {
    var list = DATA.portalDemo.student.nodes;
    return findById(list, nodeId) || list[list.length - 1];
  }

  function statusTone(status) {
    if (status === 'champion') return 'green';
    if (status === 'pruned') return 'red';
    if (status === 'baseline') return 'gray';
    return 'blue';
  }

  function renderPortalNodeDetail(container) {
    if (!container) return;
    clearNode(container);
    var lang = state.lang;
    var node = findPortalNode(state.selectedNodeId);

    var top = el('div', 'ei-node-top');
    top.appendChild(el('strong', 'ei-node-label', pick(node.label, lang)));
    top.appendChild(capsule(pick(node.statusBadge, lang), statusTone(node.status)));
    container.appendChild(top);

    var score = el('div', 'ei-node-score');
    score.appendChild(el('strong', null, node.scoreNum.toFixed(2)));
    score.appendChild(el('span', null, t('portal.unitMs')));
    container.appendChild(score);
    container.appendChild(
      el('div', 'ei-node-meta', t('portal.worstLabel') + ' ' + node.worstSlice + '  ·  ' + t('portal.overheadLabel') + ' ' + node.overhead)
    );

    container.appendChild(el('div', 'ei-node-op', pick(node.operator, lang)));
    container.appendChild(el('p', 'ei-node-summary', pick(node.summary, lang)));

    var change = el('div', 'ei-node-field');
    change.appendChild(label(t('portal.keyChangeLabel')));
    change.appendChild(el('p', null, pick(node.keyChange, lang)));
    container.appendChild(change);

    var verdict = el('div', 'ei-callout');
    verdict.setAttribute('data-tone', statusTone(node.status));
    verdict.appendChild(el('strong', null, t('portal.verdictLabel')));
    verdict.appendChild(el('p', null, pick(node.verdictReason, lang)));
    container.appendChild(verdict);
  }

  function diffMetricRow(labelKey, numA, numB) {
    var lang = state.lang;
    var row = el('div', 'ei-diff-row');
    row.appendChild(el('span', 'ei-diff-label', t(labelKey)));
    var values = el('div', 'ei-diff-values');
    values.appendChild(el('span', 'ei-diff-a', numA.toFixed(2)));
    values.appendChild(icon('arrowRight', 'ei-diff-arrow'));
    values.appendChild(el('strong', 'ei-diff-b', numB.toFixed(2) + ' ' + t('portal.unitMs')));
    row.appendChild(values);

    var delta = numB - numA;
    var pct = numA !== 0 ? Math.abs((delta / numA) * 100).toFixed(1) + '%' : '';
    var tone;
    var text;
    if (Math.abs(delta) < 0.005) {
      tone = 'gray';
      text = t('portal.diffTie');
    } else if (delta < 0) {
      tone = 'green';
      text = lang === 'zh' ? t('portal.diffFaster') + ' ' + pct : pct + ' ' + t('portal.diffFaster');
    } else {
      tone = 'red';
      text = lang === 'zh' ? t('portal.diffSlower') + ' ' + pct : pct + ' ' + t('portal.diffSlower');
    }
    row.appendChild(capsule(text, tone));
    return row;
  }

  function renderPortalAbDiffResults(container) {
    if (!container) return;
    clearNode(container);
    var lang = state.lang;
    var nodeA = findPortalNode(state.diffRoundA);
    var nodeB = findPortalNode(state.diffRoundB);

    var metrics = el('div', 'ei-diff-rows');
    metrics.appendChild(diffMetricRow('portal.diffDeltaScore', nodeA.scoreNum, nodeB.scoreNum));
    metrics.appendChild(diffMetricRow('portal.diffWorstSlice', nodeA.worstSliceNum, nodeB.worstSliceNum));
    container.appendChild(metrics);

    var pair = el('div', 'ei-diff-pair');
    var sides = [nodeA, nodeB];
    for (var i = 0; i < sides.length; i += 1) {
      var n = sides[i];
      var side = el('div', 'ei-diff-side');
      var sideTop = el('div', 'ei-diff-side-top');
      sideTop.appendChild(el('strong', null, pick(n.label, lang)));
      sideTop.appendChild(capsule(pick(n.statusBadge, lang), statusTone(n.status)));
      side.appendChild(sideTop);
      side.appendChild(label(t('portal.diffOperator')));
      side.appendChild(el('p', 'ei-diff-side-text', pick(n.operator, lang)));
      side.appendChild(label(t('portal.diffVerdict')));
      side.appendChild(el('p', 'ei-diff-side-text', pick(n.verdictReason, lang)));
      pair.appendChild(side);
    }
    container.appendChild(pair);
  }

  function buildRoundSelect(id, value) {
    var lang = state.lang;
    var wrap = el('span', 'ei-select-wrap');
    var select = el('select', 'ei-select');
    select.id = id;
    var nodes = DATA.portalDemo.student.nodes;
    for (var i = 0; i < nodes.length; i += 1) {
      var opt = el('option', null, pick(nodes[i].label, lang));
      opt.value = nodes[i].id;
      if (nodes[i].id === value) {
        opt.selected = true;
        opt.setAttribute('selected', 'selected');
      }
      select.appendChild(opt);
    }
    select.value = value;
    wrap.appendChild(select);
    return wrap;
  }

  function buildStudentTrajectorySvg(lang) {
    var st = DATA.portalDemo.student;
    var svg = svgEl('svg', {
      viewBox: '0 0 680 250',
      class: 'ei-chart',
      role: 'img',
      'aria-label': pick(DATA.portalDemo.topicBadge, lang)
    });

    var gridYs = [48, 112, 170, 222];
    for (var g = 0; g < gridYs.length; g += 1) {
      svg.appendChild(svgEl('line', { x1: 36, y1: gridYs[g], x2: 656, y2: gridYs[g], class: 'ei-chart-grid' }));
    }

    var axis = svgEl('text', { x: 36, y: 20, class: 'ei-chart-axis' });
    axis.textContent = '↓ ' + t('portal.axisLabel');
    svg.appendChild(axis);

    svg.appendChild(svgEl('line', { x1: 36, y1: st.sotaLineY, x2: 656, y2: st.sotaLineY, class: 'ei-chart-sota' }));
    var sotaTxt = svgEl('text', { x: 656, y: st.sotaLineY - 8, class: 'ei-chart-sota-label', 'text-anchor': 'end' });
    sotaTxt.textContent = pick(st.sotaLabel, lang);
    svg.appendChild(sotaTxt);

    for (var e = 0; e < st.edges.length; e += 1) {
      var edge = st.edges[e];
      var from = findPortalNode(edge.from);
      var to = findPortalNode(edge.to);
      if (edge.kind === 'donor') {
        var midX = ((from.x + to.x) / 2).toFixed(1);
        svg.appendChild(
          svgEl('path', {
            d: 'M ' + from.x + ' ' + from.y + ' Q ' + midX + ' 240 ' + to.x + ' ' + to.y,
            class: 'ei-chart-edge ei-chart-edge--donor'
          })
        );
      } else {
        svg.appendChild(
          svgEl('line', {
            x1: from.x,
            y1: from.y,
            x2: to.x,
            y2: to.y,
            class: 'ei-chart-edge ei-chart-edge--' + edge.kind
          })
        );
      }
    }

    for (var n = 0; n < st.nodes.length; n += 1) {
      var node = st.nodes[n];
      var selected = node.id === state.selectedNodeId;
      var group = svgEl('g', {
        class: 'ei-chart-node ei-chart-node--' + statusTone(node.status) + (selected ? ' is-selected' : ''),
        tabindex: '0',
        role: 'button',
        'data-node-id': node.id,
        'aria-pressed': selected ? 'true' : 'false',
        'aria-label': pick(node.label, lang) + ' · ' + node.score
      });
      group.appendChild(svgEl('circle', { cx: node.x, cy: node.y, r: 16, class: 'ei-chart-halo' }));
      group.appendChild(svgEl('circle', { cx: node.x, cy: node.y, r: node.status === 'champion' ? 9.5 : 7.5, class: 'ei-chart-dot' }));
      var above = node.status === 'pruned';
      var nameTxt = svgEl('text', { x: node.x, y: node.y + (above ? -16 : 24), class: 'ei-chart-name', 'text-anchor': 'middle' });
      nameTxt.textContent = pick(node.label, lang);
      group.appendChild(nameTxt);
      var valTxt = svgEl('text', { x: node.x, y: node.y + (above ? -30 : 38), class: 'ei-chart-value', 'text-anchor': 'middle' });
      valTxt.textContent = node.score;
      group.appendChild(valTxt);
      svg.appendChild(group);
    }
    return svg;
  }

  function renderPaperCode() {
    var lang = state.lang;
    var bar = document.getElementById('paper-format-tabs');
    ensureSegmentedButtons(
      bar,
      'data-paper-fmt',
      [
        { val: 'latex', key: 'portal.exportLatex' },
        { val: 'markdown', key: 'portal.exportMarkdown' }
      ],
      state.paperFormat,
      function (item) {
        return t(item.key, lang);
      }
    );
    var copyBtn = document.getElementById('portal-paper-copy');
    if (copyBtn) {
      copyBtn.setAttribute('data-copy-kind', state.paperFormat);
      var span = copyBtn.querySelector('.ei-btn-text');
      if (span) {
        span.textContent = t(state.paperFormat === 'latex' ? 'portal.copyLatex' : 'portal.copyMarkdown');
      }
    }
    var box = document.getElementById('portal-paper-code-box');
    if (box) {
      box.textContent = state.paperFormat === 'latex' ? DATA.portalDemo.paper.latex : DATA.portalDemo.paper.markdown;
    }
  }

  function renderPortal() {
    var lang = state.lang;
    var demo = DATA.portalDemo;
    var urlBar = document.getElementById('portal-url-bar');
    if (urlBar) {
      var path = '/r/kv-hot-keys--8f3a9c12/#topic=T1&round=' + state.selectedNodeId;
      urlBar.setAttribute('title', path + ' · .eureka-research-swarm/portal/index.html');
      urlBar.textContent = path;
    }

    ensureSegmentedButtons(
      document.getElementById('portal-layer-tabs'),
      'data-portal-layer',
      [
        { val: 'advisor', key: 'portal.tabAdvisor' },
        { val: 'student', key: 'portal.tabStudent' },
        { val: 'paper', key: 'portal.tabPaper' }
      ],
      state.portalLayer,
      function (item) {
        return t(item.key, lang);
      }
    );

    var stage = document.getElementById('portal-stage-body');
    if (!stage) return;
    clearNode(stage);
    stage.setAttribute('data-layer', state.portalLayer);

    var topic = el('div', 'ei-topic');
    topic.appendChild(icon('flask'));
    topic.appendChild(el('span', null, pick(demo.topicBadge, lang)));
    stage.appendChild(topic);

    if (state.portalLayer === 'advisor') {
      var adv = demo.advisor;
      var headline = el('div', 'ei-headline');
      headline.appendChild(el('div', 'ei-headline-label', t('portal.headlineLabel')));
      headline.appendChild(el('p', 'ei-headline-text', pick(adv.headline, lang)));
      stage.appendChild(headline);

      stage.appendChild(el('p', 'ei-hint', t('portal.metricHint')));
      var board = el('div', 'ei-scoreboard');
      for (var s = 0; s < adv.scoreboard.length; s += 1) {
        var sc = adv.scoreboard[s];
        var tile = el('div', 'ei-score');
        tile.setAttribute('data-tone', sc.tone);
        tile.appendChild(el('span', 'ei-score-tag', pick(sc.tag, lang)));
        var metric = el('div', 'ei-score-metric');
        metric.appendChild(el('strong', null, sc.metric));
        metric.appendChild(el('span', null, t('portal.unitMs')));
        tile.appendChild(metric);
        tile.appendChild(el('span', 'ei-score-name', pick(sc.name, lang)));
        tile.appendChild(el('span', 'ei-score-delta', pick(sc.delta, lang)));
        tile.appendChild(el('span', 'ei-score-sub', pick(sc.subMetric, lang)));
        board.appendChild(tile);
      }
      stage.appendChild(board);

      var cols = el('div', 'ei-portal-columns');
      var left = el('div', 'ei-portal-col');
      left.appendChild(label(t('portal.threeElementsTitle')));
      var tones = { evidence: 'green', boundary: 'orange', open: 'blue' };
      var elList = el('ul', 'ei-list');
      for (var x = 0; x < adv.threeElements.length; x += 1) {
        var item = adv.threeElements[x];
        var row = el('li', 'ei-list-row');
        row.appendChild(squircle(item.icon, tones[item.id] || 'blue', 'sm'));
        var body = el('div', 'ei-list-body');
        body.appendChild(el('strong', 'ei-list-title', pick(item.label, lang)));
        body.appendChild(el('p', 'ei-list-text', pick(item.text, lang)));
        row.appendChild(body);
        elList.appendChild(row);
      }
      left.appendChild(elList);
      cols.appendChild(left);

      var right = el('div', 'ei-portal-col');
      right.appendChild(label(t('portal.sealsTitle')));
      var sealList = el('ul', 'ei-list');
      for (var k = 0; k < adv.seals.length; k += 1) {
        var seal = adv.seals[k];
        var sealRow = el('li', 'ei-list-row');
        var dot = el('span', 'ei-check-dot');
        dot.appendChild(icon('check'));
        sealRow.appendChild(dot);
        var sealBody = el('div', 'ei-list-body');
        sealBody.appendChild(el('strong', 'ei-list-title', pick(seal.title, lang)));
        sealBody.appendChild(el('p', 'ei-list-text', pick(seal, lang)));
        sealRow.appendChild(sealBody);
        sealList.appendChild(sealRow);
      }
      right.appendChild(sealList);
      cols.appendChild(right);
      stage.appendChild(cols);
    } else if (state.portalLayer === 'student') {
      stage.appendChild(el('p', 'ei-hint', t('portal.curveHint')));
      var chartCard = el('div', 'ei-chart-card');
      chartCard.appendChild(buildStudentTrajectorySvg(lang));
      stage.appendChild(chartCard);

      var studentCols = el('div', 'ei-student-columns');
      var detail = el('div', 'ei-node-detail');
      detail.id = 'portal-node-detail';
      renderPortalNodeDetail(detail);
      studentCols.appendChild(detail);

      var diff = el('div', 'ei-diff');
      diff.appendChild(el('h4', 'ei-diff-title', t('portal.abDiffTitle')));
      var pickers = el('div', 'ei-diff-pickers');
      pickers.appendChild(el('span', 'ei-diff-word', t('portal.roundALabel')));
      pickers.appendChild(buildRoundSelect('diff-round-a', state.diffRoundA));
      pickers.appendChild(el('span', 'ei-diff-word', t('portal.roundBLabel')));
      pickers.appendChild(buildRoundSelect('diff-round-b', state.diffRoundB));
      diff.appendChild(pickers);
      var output = el('div', 'ei-diff-output');
      output.id = 'portal-ab-diff-output';
      renderPortalAbDiffResults(output);
      diff.appendChild(output);
      studentCols.appendChild(diff);
      stage.appendChild(studentCols);
    } else {
      stage.appendChild(label(t('portal.tableTitle')));
      var scroller = el('div', 'ei-table-scroll');
      var table = el('table', 'ei-table');
      var thead = el('thead');
      var headRow = el('tr');
      var colKeys = ['portal.colMethod', 'portal.colPrimary', 'portal.colWorst', 'portal.colOverhead', 'portal.colNTest'];
      for (var c = 0; c < colKeys.length; c += 1) {
        headRow.appendChild(el('th', null, t(colKeys[c])));
      }
      thead.appendChild(headRow);
      table.appendChild(thead);
      var tbody = el('tbody');
      for (var r = 0; r < demo.paper.rows.length; r += 1) {
        var data = demo.paper.rows[r];
        var tr = el('tr', data.isWinner ? 'is-winner' : '');
        tr.appendChild(el('td', null, pick(data.method, lang)));
        tr.appendChild(el('td', null, data.primaryMetric));
        tr.appendChild(el('td', null, data.worstSlice));
        tr.appendChild(el('td', null, data.overhead));
        tr.appendChild(el('td', null, data.nTest));
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      scroller.appendChild(table);
      stage.appendChild(scroller);

      var toolbar = el('div', 'ei-paper-toolbar');
      var fmtBar = el('div', 'liquid-segmented ei-seg-sm');
      fmtBar.id = 'paper-format-tabs';
      fmtBar.setAttribute('role', 'tablist');
      toolbar.appendChild(fmtBar);
      var copyBtn = el('button', 'liquid-btn liquid-btn-sm');
      copyBtn.type = 'button';
      copyBtn.id = 'portal-paper-copy';
      copyBtn.setAttribute('data-copy-kind', state.paperFormat);
      copyBtn.appendChild(icon('copy'));
      copyBtn.appendChild(el('span', 'ei-btn-text', t('portal.copyLatex')));
      toolbar.appendChild(copyBtn);
      stage.appendChild(toolbar);

      var pre = el('pre', 'ei-code');
      pre.id = 'portal-paper-code-box';
      stage.appendChild(pre);
      renderPaperCode();
    }
  }

  /* The team: 19 role tiles + an inspector */
  function getFilteredAgents() {
    if (state.agentGroup === 'all') return DATA.agents.slice();
    var out = [];
    for (var i = 0; i < DATA.agents.length; i += 1) {
      if (DATA.agents[i].group === state.agentGroup) out.push(DATA.agents[i]);
    }
    return out;
  }

  function renderAgents() {
    var lang = state.lang;
    var groupItems = [];
    for (var i = 0; i < DATA.agentGroups.length; i += 1) {
      groupItems.push({ val: DATA.agentGroups[i].id, group: DATA.agentGroups[i] });
    }
    ensureSegmentedButtons(document.getElementById('agent-group-tabs'), 'data-agent-group', groupItems, state.agentGroup, function (item) {
      return pick(item.group, lang);
    });

    var filtered = getFilteredAgents();
    var stillVisible = false;
    for (var v = 0; v < filtered.length; v += 1) {
      if (filtered[v].id === state.selectedAgentId) stillVisible = true;
    }
    if (!stillVisible && filtered.length) {
      state.selectedAgentId = filtered[0].id;
    }

    var grid = document.getElementById('agents-grid');
    if (grid) {
      clearNode(grid);
      for (var a = 0; a < filtered.length; a += 1) {
        var ag = filtered[a];
        var tile = el('button', 'agent-card ei-agent-tile');
        tile.type = 'button';
        tile.setAttribute('data-agent-id', ag.id);
        var active = ag.id === state.selectedAgentId;
        if (active) tile.classList.add('is-active');
        tile.setAttribute('aria-pressed', active ? 'true' : 'false');
        tile.appendChild(squircle(ag.icon, ag.tint, 'md'));
        var body = el('span', 'ei-agent-body');
        body.appendChild(el('strong', 'ei-agent-name', pick(ag.title, lang)));
        body.appendChild(el('code', 'ei-agent-handle', ag.handle));
        body.appendChild(el('span', 'ei-agent-summary', pick(ag.summary, lang)));
        tile.appendChild(body);
        grid.appendChild(tile);
      }
    }
    renderAgentInspector();
  }

  function selectAgentTile(agentId) {
    state.selectedAgentId = agentId;
    var tiles = document.querySelectorAll('[data-agent-id]');
    for (var i = 0; i < tiles.length; i += 1) {
      var on = tiles[i].getAttribute('data-agent-id') === agentId;
      tiles[i].classList.toggle('is-active', on);
      tiles[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    renderAgentInspector();
    var panel = document.getElementById('agent-detail-panel');
    if (panel && typeof panel.scrollIntoView === 'function' && window.innerWidth && window.innerWidth < 1025) {
      try {
        panel.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
      } catch (_err) {
        /* ignore */
      }
    }
  }

  function inspectorRow(iconName, tone, labelText, text, code) {
    var row = el('div', 'ei-inspector-row');
    row.setAttribute('data-tone', tone);
    var head = el('div', 'ei-inspector-label');
    head.appendChild(icon(iconName));
    head.appendChild(el('span', null, labelText));
    row.appendChild(head);
    if (text) row.appendChild(el('p', 'ei-inspector-text', text));
    if (code) row.appendChild(el('code', 'ei-inspector-code', code));
    return row;
  }

  function renderAgentInspector() {
    var lang = state.lang;
    var panel = document.getElementById('agent-detail-panel');
    if (!panel) return;
    var ag = findById(DATA.agents, state.selectedAgentId) || DATA.agents[0];
    var group = findById(DATA.agentGroups, ag.group);
    clearNode(panel);

    var head = el('div', 'ei-inspector-head');
    head.appendChild(squircle(ag.icon, ag.tint, 'xl'));
    var titles = el('div', 'ei-inspector-titles');
    if (group) titles.appendChild(capsule(pick(group, lang), 'gray'));
    titles.appendChild(el('h3', 'ei-inspector-title', pick(ag.title, lang)));
    titles.appendChild(el('code', 'ei-inspector-handle', ag.handle));
    head.appendChild(titles);
    panel.appendChild(head);

    panel.appendChild(label(t('agents.dutyLabel')));
    panel.appendChild(el('p', 'ei-inspector-duty', pick(ag.duty, lang)));

    var grid = el('div', 'ei-inspector-grid');
    grid.appendChild(inspectorRow('pencil', 'green', t('agents.allowLabel'), pick(ag.canEdit, lang), ag.allow));
    grid.appendChild(inspectorRow('ban', 'red', t('agents.denyLabel'), pick(ag.offLimits, lang), ag.deny));
    grid.appendChild(inspectorRow('flag', 'blue', t('agents.stopCodeLabel'), pick(ag.signoff, lang), ag.stopCode));
    grid.appendChild(inspectorRow('folder', 'gray', t('agents.skillDirLabel'), '', ag.skillDir));
    panel.appendChild(grid);
  }

  /* Research fields */
  function renderDomains() {
    var lang = state.lang;
    var items = [];
    for (var i = 0; i < DATA.domains.length; i += 1) {
      items.push({ val: DATA.domains[i].id, domain: DATA.domains[i] });
    }
    ensureSegmentedButtons(document.getElementById('domain-tabs'), 'data-domain', items, state.domainId, function (item) {
      return pick(item.domain.shortLabel, lang);
    });

    var card = document.getElementById('domain-detail-card');
    if (!card) return;
    var dom = findById(DATA.domains, state.domainId) || DATA.domains[0];
    clearNode(card);

    var head = el('div', 'ei-domain-head');
    head.appendChild(squircle(dom.icon, dom.tint, 'xl'));
    var titles = el('div', 'ei-domain-titles');
    titles.appendChild(el('h3', 'ei-domain-title', pick(dom.title, lang)));
    titles.appendChild(el('p', 'ei-domain-tagline', pick(dom.tagline, lang)));
    head.appendChild(titles);
    card.appendChild(head);

    var grid = el('div', 'ei-domain-grid');
    var columns = [
      { key: 'domains.tasksLabel', list: dom.typicalTasks, iconName: 'lightbulb', tone: 'blue' },
      { key: 'domains.deliverablesLabel', list: dom.deliverables, iconName: 'box', tone: 'green' },
      { key: 'domains.redLinesLabel', list: dom.redLines, iconName: 'shield', tone: 'red' }
    ];
    for (var c = 0; c < columns.length; c += 1) {
      var col = el('div', 'ei-domain-col');
      col.setAttribute('data-tone', columns[c].tone);
      var h = el('h4', 'ei-domain-col-title');
      h.appendChild(icon(columns[c].iconName));
      h.appendChild(el('span', null, t(columns[c].key)));
      col.appendChild(h);
      var ul = el('ul', 'ei-bullets');
      var entries = pick(columns[c].list, lang);
      for (var e = 0; e < entries.length; e += 1) {
        ul.appendChild(el('li', null, entries[e]));
      }
      col.appendChild(ul);
      grid.appendChild(col);
    }
    card.appendChild(grid);

    var starter = el('div', 'ei-starter');
    var starterText = el('div', 'ei-starter-text');
    starterText.appendChild(label(t('domains.starterLabel')));
    starterText.appendChild(el('p', 'ei-starter-prompt', pick(dom.starterPrompt, lang)));
    starter.appendChild(starterText);
    starter.appendChild(copyButton(t('domains.copyStarterBtn'), 'data-copy-domain-starter', dom.id, 'liquid-btn-primary'));
    card.appendChild(starter);
  }

  /* Memory: layer 1 habits + layer 2 field notes */
  function ensureSlot(parent, id, tag, className) {
    var node = document.getElementById(id);
    if (!node || node.parentNode !== parent) {
      node = el(tag, className);
      node.id = id;
      parent.appendChild(node);
    }
    return node;
  }

  function layerHeader(badgeText, tone, titleText, descText) {
    var wrap = el('div', 'ei-layer-head');
    wrap.appendChild(capsule(badgeText, tone));
    wrap.appendChild(el('h3', 'ei-layer-title', titleText));
    wrap.appendChild(el('p', 'ei-layer-desc', descText));
    return wrap;
  }

  function renderWisdom() {
    var lang = state.lang;
    var wd = DATA.wisdomData;

    var card1 = document.getElementById('wisdom-layer1-card');
    if (card1) {
      if (card1.getAttribute('data-hydrated') !== 'true') {
        clearNode(card1);
        card1.setAttribute('data-hydrated', 'true');
      }
      var head1 = ensureSlot(card1, 'wisdom-l1-head', 'div', 'ei-layer-slot');
      clearNode(head1);
      head1.appendChild(layerHeader(t('wisdom.layer1Badge'), 'blue', t('wisdom.layer1Title'), t('wisdom.layer1Desc')));

      var axisBar = ensureSlot(card1, 'wisdom-axis-tabs', 'div', 'liquid-segmented ei-axis-grid');
      axisBar.setAttribute('role', 'tablist');
      var axisItems = [];
      for (var a = 0; a < wd.axes.length; a += 1) {
        axisItems.push({ val: a, axis: wd.axes[a] });
      }
      ensureSegmentedButtons(axisBar, 'data-wisdom-axis', axisItems, state.wisdomAxisIdx, function (item) {
        return pick(item.axis.shortLabel, lang);
      });

      var body1 = ensureSlot(card1, 'wisdom-l1-body', 'div', 'ei-layer-slot');
      clearNode(body1);
      var axis = wd.axes[state.wisdomAxisIdx];
      body1.appendChild(el('p', 'ei-axis-title', pick(axis.title, lang)));
      var tacticList = el('div', 'ei-list ei-tactic-list');
      for (var i = 0; i < axis.tactics.length; i += 1) {
        var tac = axis.tactics[i];
        var row = el('button', 'ei-tactic-row');
        row.type = 'button';
        row.setAttribute('data-wisdom-tactic', String(i));
        var on = i === state.wisdomTacticIdx;
        if (on) row.classList.add('is-active');
        row.setAttribute('aria-pressed', on ? 'true' : 'false');
        row.appendChild(el('code', 'ei-tactic-id', tac.id));
        row.appendChild(el('span', 'ei-tactic-name', pick(tac.title, lang)));
        row.appendChild(icon(on ? 'check' : 'arrowRight', 'ei-tactic-check'));
        tacticList.appendChild(row);
      }
      body1.appendChild(tacticList);

      var tactic = axis.tactics[state.wisdomTacticIdx] || axis.tactics[0];
      var detail = el('div', 'ei-tactic-card');
      var when = el('div', 'ei-tactic-when');
      when.appendChild(el('span', 'ei-tactic-when-label', t('wisdom.whenLabel')));
      for (var w = 0; w < tactic.triggers.length; w += 1) {
        when.appendChild(capsule(t('wisdom.trigger.' + tactic.triggers[w]), 'gray'));
      }
      detail.appendChild(when);
      var fields = [
        { key: 'wisdom.tacticActionLabel', text: tactic.coreAction, cls: '' },
        { key: 'wisdom.tacticQuestionLabel', text: tactic.sharpQuestion, cls: ' ei-tactic-question' },
        { key: 'wisdom.tacticProbeLabel', text: tactic.quickProbe, cls: '' },
        { key: 'wisdom.tacticBoundaryLabel', text: tactic.antiDogma, cls: ' ei-tactic-boundary' }
      ];
      for (var f = 0; f < fields.length; f += 1) {
        var field = el('div', 'ei-tactic-field' + fields[f].cls);
        field.appendChild(label(t(fields[f].key)));
        field.appendChild(el('p', null, pick(fields[f].text, lang)));
        detail.appendChild(field);
      }
      body1.appendChild(detail);
    }

    var card2 = document.getElementById('wisdom-layer2-card');
    if (card2) {
      var l2 = wd.layer2;
      clearNode(card2);
      card2.appendChild(layerHeader(t('wisdom.layer2Badge'), 'indigo', t('wisdom.layer2Title'), t('wisdom.layer2Desc')));

      var pyrBlock = el('div', 'ei-block');
      pyrBlock.appendChild(label(t('wisdom.pyramidTitle')));
      var pyramid = el('ol', 'ei-pyramid');
      for (var p = 0; p < l2.pyramid.length; p += 1) {
        var tier = l2.pyramid[p];
        var li = el('li', 'ei-tier');
        li.setAttribute('data-level', String(p + 1));
        var tierTop = el('div', 'ei-tier-top');
        tierTop.appendChild(el('span', 'ei-tier-badge', tier.tier));
        tierTop.appendChild(el('strong', null, pick(tier.title, lang)));
        li.appendChild(tierTop);
        li.appendChild(el('p', 'ei-tier-desc', pick(tier, lang)));
        pyramid.appendChild(li);
      }
      pyrBlock.appendChild(pyramid);
      card2.appendChild(pyrBlock);

      var deadBlock = el('div', 'ei-block');
      deadBlock.appendChild(label(t('wisdom.deadEndsTitle')));
      var deadList = el('ul', 'ei-list');
      var deadTints = ['red', 'orange', 'yellow'];
      for (var d = 0; d < l2.deadEndBadges.length; d += 1) {
        var de = l2.deadEndBadges[d];
        var deRow = el('li', 'ei-list-row');
        deRow.appendChild(squircle('warning', deadTints[d] || 'orange', 'sm'));
        var deBody = el('div', 'ei-list-body');
        deBody.appendChild(el('strong', 'ei-list-title', pick(de.badge, lang)));
        deBody.appendChild(el('p', 'ei-list-text', pick(de.desc, lang)));
        deRow.appendChild(deBody);
        deadList.appendChild(deRow);
      }
      deadBlock.appendChild(deadList);
      card2.appendChild(deadBlock);

      var freshBlock = el('div', 'ei-block');
      freshBlock.appendChild(label(t('wisdom.freshnessTitle')));
      var freshGrid = el('div', 'ei-fresh-grid');
      for (var fr = 0; fr < l2.freshnessAndUpgrade.length; fr += 1) {
        var item = l2.freshnessAndUpgrade[fr];
        var tile = el('div', 'ei-fresh');
        var tileTop = el('div', 'ei-fresh-top');
        tileTop.appendChild(squircle(item.icon, item.tint, 'sm'));
        tileTop.appendChild(el('strong', 'ei-fresh-badge', pick(item.badge, lang)));
        tile.appendChild(tileTop);
        tile.appendChild(el('strong', 'ei-fresh-title', pick(item.title, lang)));
        tile.appendChild(el('p', 'ei-fresh-desc', pick(item.desc, lang)));
        freshGrid.appendChild(tile);
      }
      freshBlock.appendChild(freshGrid);
      card2.appendChild(freshBlock);

      var diagBlock = el('div', 'ei-block');
      diagBlock.appendChild(label(t('wisdom.diagTitle')));
      diagBlock.appendChild(el('p', 'ei-diag-summary', pick(l2.diagnostics.summary, lang)));
      var chips = el('ul', 'ei-diag-grid');
      for (var dg = 0; dg < l2.diagnostics.dimensions.length; dg += 1) {
        var dim = l2.diagnostics.dimensions[dg];
        var chip = el('li', 'ei-diag-chip');
        chip.appendChild(el('code', null, dim.code));
        chip.appendChild(el('span', null, pick(dim, lang)));
        chips.appendChild(chip);
      }
      diagBlock.appendChild(chips);
      card2.appendChild(diagBlock);
    }
  }

  /* Get started: tool picker + two install paths */
  function renderInstallSection() {
    var lang = state.lang;
    var bar = document.getElementById('host-tabs');
    if (bar) {
      var pills = bar.querySelectorAll('[data-host]');
      if (pills.length !== DATA.hosts.length) {
        clearNode(bar);
        for (var i = 0; i < DATA.hosts.length; i += 1) {
          var pill = el('button', 'host-pill', DATA.hosts[i].name);
          pill.type = 'button';
          pill.setAttribute('role', 'tab');
          pill.setAttribute('data-host', DATA.hosts[i].id);
          bar.appendChild(pill);
        }
        pills = bar.querySelectorAll('[data-host]');
      }
      for (var j = 0; j < pills.length; j += 1) {
        var isAct = pills[j].getAttribute('data-host') === state.hostId;
        pills[j].classList.toggle('is-active', isAct);
        pills[j].setAttribute('aria-selected', isAct ? 'true' : 'false');
      }
    }

    var card = document.getElementById('host-detail-card');
    if (card) {
      var host = findById(DATA.hosts, state.hostId) || DATA.hosts[0];
      clearNode(card);
      var head = el('div', 'ei-host-head');
      head.appendChild(el('h3', 'ei-host-name', host.name));
      head.appendChild(capsule(pick(host.badge, lang), 'blue'));
      card.appendChild(head);

      card.appendChild(label(t('install.wakeCmdLabel')));
      var cmd = el('div', 'ei-cmd');
      cmd.appendChild(icon('terminal', 'ei-cmd-icon'));
      cmd.appendChild(el('code', 'ei-cmd-text', pick(host.wakeCommand, lang)));
      cmd.appendChild(copyButton(t('install.copyWakeBtn'), 'data-copy-wake', host.id));
      card.appendChild(cmd);

      var rows = el('ul', 'ei-list ei-host-rows');
      var defs = [
        { iconName: 'bubble', tint: 'teal', key: 'install.stickyLabel', text: host.stickyNote },
        { iconName: 'hand', tint: 'orange', key: 'install.decisionUxLabel', text: host.decisionUx },
        { iconName: 'shield', tint: 'green', key: 'install.zeroTrustLabel', text: host.zeroTrustArch }
      ];
      for (var d = 0; d < defs.length; d += 1) {
        var row = el('li', 'ei-list-row');
        row.appendChild(squircle(defs[d].iconName, defs[d].tint, 'sm'));
        var body = el('div', 'ei-list-body');
        body.appendChild(el('strong', 'ei-list-title', t(defs[d].key)));
        body.appendChild(el('p', 'ei-list-text', pick(defs[d].text, lang)));
        row.appendChild(body);
        rows.appendChild(row);
      }
      card.appendChild(rows);
    }

    var aiBox = document.getElementById('ai-install-prompt-box');
    if (aiBox) aiBox.textContent = pick(DATA.aiInstallPrompt, lang);
    var cliBox = document.getElementById('cli-install-cmd-box');
    if (cliBox) cliBox.textContent = pick(DATA.cliInstallCommands, lang);
  }

  function renderAll() {
    applyThemeToDocument();
    applyStaticI18n();
    renderHero();
    renderPainPoints();
    renderPipeline();
    renderThinkingAndBridges();
    renderPortal();
    renderAgents();
    renderDomains();
    renderWisdom();
    renderInstallSection();
    syncAllCapsuleThumbs();
  }

  /* --------------------------------------------------------------------------
   * 9. Events (one delegated listener per type)
   * -------------------------------------------------------------------------- */
  function bindEvents() {
    document.addEventListener('click', function (ev) {
      var target = ev.target;
      if (!target || typeof target.closest !== 'function') return;

      var langBtn = target.closest('[data-set-lang]');
      if (langBtn) {
        var nextLang = langBtn.getAttribute('data-set-lang') === 'en' ? 'en' : 'zh';
        if (nextLang !== state.lang) {
          state.lang = nextLang;
          safeStorageSet(STORAGE_LANG_KEY, nextLang);
          renderAll();
        }
        return;
      }

      if (target.closest('#theme-toggle')) {
        state.theme = state.theme === 'daylight' ? 'midnight' : 'daylight';
        safeStorageSet(STORAGE_THEME_KEY, state.theme);
        applyThemeToDocument();
        return;
      }

      if (target.closest('#btn-copy-hero-prompt') || target.closest('#btn-copy-ai-install')) {
        copyTextUniversal(pick(DATA.aiInstallPrompt, state.lang), 'toast.copied');
        return;
      }
      if (target.closest('#btn-copy-cli-install')) {
        copyTextUniversal(pick(DATA.cliInstallCommands, state.lang), 'toast.copiedCli');
        return;
      }

      var phaseBtn = target.closest('[data-phase]');
      if (phaseBtn) {
        stopPhaseAutoplay();
        var idx = parseInt(phaseBtn.getAttribute('data-phase'), 10);
        if (!isNaN(idx) && idx >= 0 && idx < DATA.phases.length) {
          state.phaseIdx = idx;
          renderPipeline();
          centerActivePillHorizontally(document.getElementById('phase-tabs'), phaseBtn);
        }
        return;
      }

      if (target.closest('#btn-phase-autoplay')) {
        if (state.autoplayActive) {
          stopPhaseAutoplay();
          renderPipeline();
        } else {
          startPhaseAutoplay();
        }
        return;
      }

      var decBtn = target.closest('[data-pick-decision]');
      if (decBtn) {
        stopPhaseAutoplay();
        var key = decBtn.getAttribute('data-pick-decision');
        var curPhase = DATA.phases[state.phaseIdx];
        if (curPhase) {
          state.phasePickedOption[curPhase.id] = key;
          if (key === 'A' && state.phaseIdx < DATA.phases.length - 1) {
            state.phaseIdx += 1;
          }
          renderPipeline();
        }
        return;
      }

      var thinkBtn = target.closest('[data-thinking-mode]');
      if (thinkBtn) {
        var nextMode = normalizeThinkingModeKey(thinkBtn.getAttribute('data-thinking-mode'));
        if (nextMode !== state.thinkingMode) {
          state.thinkingMode = nextMode;
          renderThinkingAndBridges();
          var thinkBar = document.getElementById('thinking-mode-tabs');
          var activeThinkTab = thinkBar ? thinkBar.querySelector('[data-thinking-mode="' + nextMode + '"]') : null;
          centerActivePillHorizontally(thinkBar, activeThinkTab || thinkBtn);
        }
        return;
      }

      var copyThinkBtn = target.closest('[data-copy-thinking-mode]');
      if (copyThinkBtn && DATA.thinkingModes) {
        var mKey = normalizeThinkingModeKey(copyThinkBtn.getAttribute('data-copy-thinking-mode'));
        var mObj = DATA.thinkingModes[mKey];
        if (mObj) {
          copyTextUniversal(pick(mObj.command, state.lang), 'toast.copiedThinking');
        }
        return;
      }

      var bridgePhaseBtn = target.closest('[data-bridge-phase]');
      if (bridgePhaseBtn) {
        var nextPhase = bridgePhaseBtn.getAttribute('data-bridge-phase') === 'exploration' ? 'exploration' : 'convergence';
        if (nextPhase !== state.bridgePhase) {
          state.bridgePhase = nextPhase;
          if (nextPhase === 'exploration') {
            state.selectedBridgeId = 'B1';
          }
          renderThinkingAndBridges();
        }
        return;
      }

      var bridgeTile = target.closest('[data-bridge-id]');
      if (bridgeTile) {
        var bid = bridgeTile.getAttribute('data-bridge-id');
        if (bid && bid !== state.selectedBridgeId) {
          state.selectedBridgeId = bid;
          renderThinkingAndBridges();
        }
        return;
      }

      var layerBtn = target.closest('[data-portal-layer]');
      if (layerBtn) {
        var nextLayer = layerBtn.getAttribute('data-portal-layer');
        if (nextLayer && nextLayer !== state.portalLayer) {
          state.portalLayer = nextLayer;
          renderPortal();
          centerActivePillHorizontally(document.getElementById('portal-layer-tabs'), layerBtn);
        }
        return;
      }

      var svgNode = target.closest('[data-node-id]');
      if (svgNode) {
        var nid = svgNode.getAttribute('data-node-id');
        if (nid) {
          state.selectedNodeId = nid;
          state.diffRoundB = nid;
          renderPortal();
        }
        return;
      }

      var fmtBtn = target.closest('[data-paper-fmt]');
      if (fmtBtn) {
        var fmt = fmtBtn.getAttribute('data-paper-fmt');
        if ((fmt === 'latex' || fmt === 'markdown') && fmt !== state.paperFormat) {
          state.paperFormat = fmt;
          renderPaperCode();
        }
        return;
      }

      var copyPaperBtn = target.closest('[data-copy-kind]');
      if (copyPaperBtn) {
        if (copyPaperBtn.getAttribute('data-copy-kind') === 'latex') {
          copyTextUniversal(DATA.portalDemo.paper.latex, 'toast.copiedLatex');
        } else {
          copyTextUniversal(DATA.portalDemo.paper.markdown, 'toast.copiedMarkdown');
        }
        return;
      }

      var agGroupBtn = target.closest('[data-agent-group]');
      if (agGroupBtn) {
        var grp = agGroupBtn.getAttribute('data-agent-group');
        if (grp && grp !== state.agentGroup) {
          state.agentGroup = grp;
          renderAgents();
          centerActivePillHorizontally(document.getElementById('agent-group-tabs'), agGroupBtn);
        }
        return;
      }

      var agTile = target.closest('[data-agent-id]');
      if (agTile) {
        var aid = agTile.getAttribute('data-agent-id');
        if (aid && aid !== state.selectedAgentId) {
          selectAgentTile(aid);
        }
        return;
      }

      var domBtn = target.closest('[data-domain]');
      if (domBtn) {
        var did = domBtn.getAttribute('data-domain');
        if (did && did !== state.domainId) {
          state.domainId = did;
          renderDomains();
          centerActivePillHorizontally(document.getElementById('domain-tabs'), domBtn);
        }
        return;
      }

      var copyDomBtn = target.closest('[data-copy-domain-starter]');
      if (copyDomBtn) {
        var dom = findById(DATA.domains, copyDomBtn.getAttribute('data-copy-domain-starter'));
        if (dom) {
          copyTextUniversal(pick(dom.starterPrompt, state.lang), 'toast.copiedStarter');
        }
        return;
      }

      var axisBtn = target.closest('[data-wisdom-axis]');
      if (axisBtn) {
        var axIdx = parseInt(axisBtn.getAttribute('data-wisdom-axis'), 10);
        if (!isNaN(axIdx) && axIdx >= 0 && axIdx < DATA.wisdomData.axes.length) {
          state.wisdomAxisIdx = axIdx;
          state.wisdomTacticIdx = 0;
          renderWisdom();
        }
        return;
      }

      var tacBtn = target.closest('[data-wisdom-tactic]');
      if (tacBtn) {
        var tIdx = parseInt(tacBtn.getAttribute('data-wisdom-tactic'), 10);
        if (!isNaN(tIdx) && tIdx >= 0) {
          state.wisdomTacticIdx = tIdx;
          renderWisdom();
        }
        return;
      }

      var hostBtn = target.closest('[data-host]');
      if (hostBtn) {
        var hid = hostBtn.getAttribute('data-host');
        if (hid && hid !== state.hostId) {
          state.hostId = hid;
          renderInstallSection();
          centerActivePillHorizontally(document.getElementById('host-tabs'), hostBtn);
        }
        return;
      }

      var wakeBtn = target.closest('[data-copy-wake]');
      if (wakeBtn) {
        var wHost = findById(DATA.hosts, wakeBtn.getAttribute('data-copy-wake'));
        if (wHost) {
          copyTextUniversal(pick(wHost.wakeCommand, state.lang), 'toast.copiedWake');
        }
      }
    });

    document.addEventListener('change', function (ev) {
      var target = ev.target;
      if (!target) return;
      if (target.id === 'diff-round-a') {
        state.diffRoundA = target.value;
        renderPortalAbDiffResults(document.getElementById('portal-ab-diff-output'));
      } else if (target.id === 'diff-round-b') {
        state.diffRoundB = target.value;
        state.selectedNodeId = target.value;
        renderPortal();
      }
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var target = ev.target;
      if (!target || typeof target.getAttribute !== 'function') return;
      var nid = target.getAttribute('data-node-id');
      if (nid) {
        ev.preventDefault();
        state.selectedNodeId = nid;
        state.diffRoundB = nid;
        renderPortal();
        var again = document.querySelector('[data-node-id="' + nid + '"]');
        if (again && typeof again.focus === 'function') {
          again.focus();
        }
      }
    });

    window.addEventListener(
      'resize',
      function () {
        if (typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(syncAllCapsuleThumbs);
        } else {
          syncAllCapsuleThumbs();
        }
      },
      { passive: true }
    );
  }

  /* --------------------------------------------------------------------------
   * 10. Boot
   * -------------------------------------------------------------------------- */
  function boot() {
    bindEvents();
    renderAll();
    initPointerSpecularGlare();
    initScrollEffects();

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(function () {
        syncAllCapsuleThumbs();
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();

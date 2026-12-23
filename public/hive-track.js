/*
 * hive-track.js: how people use an app, for Hive's Insights. Served by Hive,
 * so every app gets the same one:
 *
 *   <script src="https://hive.flyingdoublemranch.com/hive-track.js" defer></script>
 *   <script>addEventListener('load', () => window.hiveTrack?.start({ app: 'kitchenhub' }))</script>
 *
 * It records actions, never content:
 *   - screens: which one, where from, how long, how far down people scrolled
 *   - taps: what was tapped (its data-track name, else its short label) and
 *     where on the screen; taps on things that do nothing; fast repeated taps
 *   - sideways swipes, quick back-outs, errors (their type only), load time
 *   - fields: THAT a field was edited or cleared and for how long, never what
 *     was typed; forms submitted or left half done
 *
 * Give buttons a clean name with data-track="add-to-list". Anything inside
 * [data-private] is never named. Password and hidden fields are skipped.
 * In personal apps (journal, alcohol, stimultrack, ourden, or personal: true)
 * only data-track names are used, never labels. Hive's server cleans every
 * batch again (netlify/lib/usage.mjs).
 *
 * Inside Hive, batches go to Hive through the frame, and Hive saves them as
 * whoever is signed in there. Opened on its own, an app on Hive's sign-in can
 * pass token: () => its Hive access token; without one nothing is sent.
 *
 *   hiveTrack.start({ app, personal?, token?, screen? })  screen: () => a name for the current screen
 *   hiveTrack.screen(name)   name the current screen yourself (call on each change)
 *   hiveTrack.event(kind, { target, detail, ms })   anything else worth knowing
 *   hiveTrack.stop()
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.hiveTrack) return;

  var PERSONAL = ['journal', 'alcohol', 'stimultrack', 'ourden', 'folks', 'jobs', 'land', 'notes', 'hivetasks', 'calendar', 'finances', 'flights', 'auctions'];
  var HIVE = (function () {
    // On the dev or sandbox Hive (docs/dev-hive.md) the frame's parent is that Hive's branch deploy,
    // not production: talk to it. Anything else keeps the address this script came from.
    var PREVIEW = /^https:\/\/(dev|sandbox)--fridge-board-7u23\.netlify\.app$/;
    try {
      var up = (location.ancestorOrigins && location.ancestorOrigins[0]) || new URL(document.referrer).origin;
      if (PREVIEW.test(up)) return up;
    } catch (e) { /* no parent info: fall through */ }
    try { return new URL(document.currentScript.src).origin; } catch (e) { return 'https://hive.flyingdoublemranch.com'; }
  })();
  var CLICKABLE = 'a,button,summary,label,select,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=option],input[type=submit],input[type=button],input[type=checkbox],input[type=radio],[data-track],[onclick]';
  var FIELD = 'input,textarea,select,[contenteditable=""],[contenteditable=true]';
  var SKIP_TYPES = { password: 1, hidden: 1, submit: 1, button: 1, checkbox: 1, radio: 1, file: 1, range: 1, color: 1 };

  var opts = null, queue = [], timer = null, cleanup = [];
  var session = null, lastActive = 0;
  var cur = null; // { name, prev, since, depth }
  var taps = []; // recent taps, for rage taps
  var fields = new WeakMap(); // field -> { had, len, sum, since } while focused (lengths only, in memory)
  var forms = new Set(); // forms with an edited field, not yet submitted
  var changed = false; // did the page change after the last tap?

  function rand() {
    var a = new Uint8Array(12);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; });
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  function sessionId() {
    var now = Date.now();
    if (!session || now - lastActive > 30 * 60 * 1000) session = rand();
    lastActive = now;
    return session;
  }
  function deviceOf(w, h, coarse) {
    if (!coarse) return 'desktop';
    return Math.min(w, h) >= 600 ? 'tablet' : 'phone';
  }
  function personal() { return !!(opts && (opts.personal || PERSONAL.indexOf(opts.app) >= 0)); }
  function short(s) {
    s = String(s || '').replace(/\s+/g, ' ').trim();
    return s ? s.slice(0, 60) : null;
  }
  function slug(s) { return /^[a-z0-9][a-z0-9-]{0,39}$/.test(s || '') ? s : null; }

  /* The name of what was tapped: data-track, else (not in personal apps) its label. */
  function nameOf(el) {
    if (!el || (el.closest && el.closest('[data-private]'))) return null;
    var named = el.getAttribute && el.getAttribute('data-track');
    if (named) return personal() ? slug(named) : short(named);
    if (personal()) return null;
    return short(el.getAttribute('aria-label') || el.getAttribute('title') || (el.tagName === 'INPUT' ? (/^(submit|button)$/.test(el.type) ? el.value : el.name) : firstText(el, 0)));
  }
  /* The first piece of text inside, so a card reads "Insights" and not its title, blurb
     and badge run together, and a label around a menu never picks up the menu's choices. */
  function firstText(el, depth) {
    var kids = el && el.childNodes;
    if (!kids) return el && el.textContent;
    for (var i = 0; i < kids.length && depth < 8; i++) {
      var k = kids[i];
      if (k.nodeType === 3 && /\S/.test(k.nodeValue)) return k.nodeValue;
      if (k.nodeType === 1 && !/^(select|option|datalist|script|style|svg|textarea)$/i.test(k.tagName) && !(k.getAttribute && k.getAttribute('aria-hidden') === 'true')) {
        var t = firstText(k, depth + 1);
        if (t) return t;
      }
    }
    return '';
  }
  function fieldName(el) {
    var n = el.getAttribute('data-track') || el.getAttribute('name') || el.id || '';
    if (personal()) return slug(n);
    return short(n || el.getAttribute('aria-label') || el.getAttribute('placeholder')) || el.tagName.toLowerCase();
  }
  function formName(f) {
    var n = f.getAttribute('data-track') || f.getAttribute('name') || f.id || '';
    return personal() ? slug(n) || 'form' : short(n || f.getAttribute('aria-label')) || 'form';
  }

  function screenName() {
    if (opts.screen) { try { var s = opts.screen(); if (s) return String(s); } catch { /* fall back */ } }
    var h = location.hash;
    return location.pathname + (h && h.charAt(1) === '/' ? h : '');
  }

  function push(kind, e) {
    if (!opts) return;
    e = e || {};
    queue.push({ kind: kind, at: Date.now(), screen: e.screen !== undefined ? e.screen : cur && cur.name, prev: e.prev, target: e.target, detail: e.detail, x: e.x, y: e.y, ms: e.ms, depth: e.depth });
    sessionId();
    if (queue.length >= 40) flush(); else if (!timer) timer = setTimeout(flush, 5000);
  }

  function send(batch, leaving) {
    var body = { app: opts.app, session: sessionId(), device: deviceOf(innerWidth, innerHeight, matchMedia('(pointer: coarse)').matches), in_hive: window.parent !== window, events: batch };
    if (window.parent !== window) {
      try { window.parent.postMessage({ type: 'hive:usage', v: 1, batch: body }, HIVE); } catch { /* Hive isn't the parent */ }
      return;
    }
    if (!opts.token) return;
    Promise.resolve().then(opts.token).then(function (t) {
      if (!t) return;
      return fetch((location.origin === HIVE ? '' : HIVE) + '/api/usage', {
        method: 'POST', keepalive: !!leaving, credentials: 'omit',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t },
        body: JSON.stringify(body),
      });
    }).catch(function () { /* offline: these are lost, which is fine */ });
  }

  function flush(leaving) {
    clearTimeout(timer); timer = null;
    if (!queue.length || !opts) return;
    var batch = queue.splice(0, 200);
    send(batch, leaving);
  }

  /* Close the screen being left: how long, how far down, any form left half done. */
  function leave(back, hiding) {
    if (!cur) return;
    var ms = Date.now() - cur.since;
    push('screen', { screen: cur.name, prev: cur.prev, ms: ms });
    if (cur.depth > 0) push('scroll', { screen: cur.name, depth: cur.depth });
    if (back && ms < 4000) push('back', { screen: cur.name, ms: ms });
    if (hiding) return; // switching apps for a moment isn't giving up on a form
    forms.forEach(function (f) { push('form', { screen: cur.name, target: formName(f), detail: 'abandoned' }); });
    forms.clear();
  }
  function arrive(name, back) {
    if (cur && cur.name === name) return;
    var prev = cur && cur.name;
    leave(back);
    cur = { name: name, prev: prev || null, since: Date.now(), depth: 0 };
    depthNow();
  }
  function depthNow() {
    if (!cur) return;
    var d = document.documentElement, h = Math.max(d.scrollHeight, document.body ? document.body.scrollHeight : 0);
    if (h <= innerHeight + 4) return;
    var pct = Math.min(100, Math.round(((scrollY + innerHeight) / h) * 100));
    if (pct > cur.depth) cur.depth = pct;
  }

  function on(target, type, fn, opt) { target.addEventListener(type, fn, opt); cleanup.push(function () { target.removeEventListener(type, fn, opt); }); }

  function onClick(ev) {
    var t = ev.target && ev.target.closest ? ev.target : null;
    if (!t) return;
    var el = t.closest(CLICKABLE);
    var x = (ev.clientX / innerWidth) * 100, y = (ev.clientY / innerHeight) * 100;
    var now = Date.now();
    taps = taps.filter(function (p) { return now - p.at < 800 && Math.abs(p.cx - ev.clientX) < 30 && Math.abs(p.cy - ev.clientY) < 30; });
    taps.push({ at: now, cx: ev.clientX, cy: ev.clientY });
    var name = el ? nameOf(el) : null;
    // Counter buttons (data-counter) are meant to be tapped repeatedly.
    if (taps.length === 3 && !(el && el.closest('[data-counter]'))) push('rage_tap', { target: name, x: x, y: y });
    var disabled = el && (el.disabled || el.getAttribute('aria-disabled') === 'true');
    if (el && !disabled) { push('tap', { target: name, x: x, y: y }); return; }
    if (disabled) { push('dead_tap', { target: name, x: x, y: y, detail: 'disabled' }); return; }
    // Not something tappable. If nothing changes on the page, it was a dead tap.
    var style = getComputedStyle(t);
    if (style.cursor === 'pointer') { push('tap', { target: personal() ? null : short(t.getAttribute('aria-label')), x: x, y: y }); return; }
    if (/^(INPUT|TEXTAREA|SELECT|VIDEO|IMG|CANVAS)$/.test(t.tagName) || t.isContentEditable) return;
    changed = false;
    var where = cur && cur.name;
    // Name what was tapped (never in personal apps), so the daily review can say which control people expect to do something.
    var what = personal() || t.closest('[data-private]') ? null : (short(firstText(t, 0)) || t.tagName.toLowerCase());
    setTimeout(function () { if (!changed && cur && cur.name === where) push('dead_tap', { target: what, x: x, y: y }); }, 700);
  }

  var touch = null;
  function onTouchStart(ev) { var p = ev.touches && ev.touches[0]; touch = p ? { x: p.clientX, y: p.clientY, at: Date.now(), el: ev.target } : null; }
  function onTouchEnd(ev) {
    var p = ev.changedTouches && ev.changedTouches[0];
    if (!touch || !p) return;
    var dx = p.clientX - touch.x, dy = p.clientY - touch.y;
    if (Date.now() - touch.at < 600 && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) {
      var el = touch.el && touch.el.closest ? touch.el.closest('[data-track]') : null;
      push('swipe', { detail: dx < 0 ? 'left' : 'right', target: el ? nameOf(el) : null, x: (touch.x / innerWidth) * 100, y: (touch.y / innerHeight) * 100 });
    }
    touch = null;
  }

  function isField(el) {
    if (!el || !el.matches || !el.matches(FIELD)) return false;
    if (el.tagName === 'INPUT' && SKIP_TYPES[(el.type || '').toLowerCase()]) return false;
    if (el.getAttribute('autocomplete') === 'current-password' || el.getAttribute('autocomplete') === 'new-password') return false;
    return true;
  }
  function measure(el) {
    // Length and a throwaway checksum, only to tell whether it changed. Never sent, never kept after blur.
    var v = el.isContentEditable ? el.textContent : String(el.value == null ? '' : el.value);
    var sum = 0;
    for (var i = 0; i < v.length; i++) sum = (sum * 31 + v.charCodeAt(i)) | 0;
    return { len: v.length, sum: sum };
  }
  function onFocusIn(ev) {
    var el = ev.target;
    if (!isField(el)) return;
    var m = measure(el);
    fields.set(el, { had: m.len > 0, len: m.len, sum: m.sum, since: Date.now() });
  }
  function onFocusOut(ev) {
    var el = ev.target, f = fields.get(el);
    if (!f) return;
    fields.delete(el);
    var m = measure(el);
    if (m.len === f.len && m.sum === f.sum) return;
    var detail = m.len === 0 && f.had ? 'cleared' : 'edited';
    if (el.closest('[data-private]')) push('field', { detail: detail, ms: Date.now() - f.since });
    else push('field', { target: fieldName(el), detail: detail, ms: Date.now() - f.since });
    if (el.form) forms.add(el.form);
  }
  function onSubmit(ev) {
    var f = ev.target;
    if (!f || f.tagName !== 'FORM') return;
    push('form', { target: formName(f), detail: 'submitted' });
    forms.delete(f);
  }

  function onError(ev) {
    var name = ev && ev.error && ev.error.name ? ev.error.name : 'Error';
    push('error', { target: /^[A-Za-z]{1,40}$/.test(name) ? name : 'Error', detail: 'script' });
  }
  function onRejection(ev) {
    var r = ev && ev.reason;
    var name = r && r.name && /^[A-Za-z]{1,40}$/.test(r.name) ? r.name : 'Rejection';
    push('error', { target: name, detail: 'promise' });
  }

  function onRoute(back) { return function () { setTimeout(function () { if (opts) arrive(screenName(), back); }, 0); }; }

  var observer = null;
  var api = {
    start: function (o) {
      // Dev and sandbox copies (dev--site.netlify.app) record nothing: usage is for the real apps (docs/dev-hive.md).
      if (/^(dev|sandbox)--[a-z0-9-]+\.netlify\.app$/.test(location.hostname)) return api;
      if (opts || !o || !/^[a-z0-9-]{1,32}$/.test(o.app || '')) return api;
      opts = o;
      ['pushState', 'replaceState'].forEach(function (k) {
        var orig = history[k];
        history[k] = function () { var r = orig.apply(this, arguments); onRoute(false)(); return r; };
        cleanup.push(function () { history[k] = orig; });
      });
      on(window, 'popstate', onRoute(true));
      on(window, 'hashchange', onRoute(false));
      on(document, 'click', onClick, true);
      on(document, 'touchstart', onTouchStart, { capture: true, passive: true });
      on(document, 'touchend', onTouchEnd, { capture: true, passive: true });
      on(document, 'focusin', onFocusIn, true);
      on(document, 'focusout', onFocusOut, true);
      on(document, 'submit', onSubmit, true);
      on(window, 'scroll', depthNow, { passive: true });
      on(window, 'error', onError);
      on(window, 'unhandledrejection', onRejection);
      on(document, 'visibilitychange', function () {
        if (document.visibilityState === 'hidden') { leave(false, true); cur = cur && { name: cur.name, prev: cur.prev, since: Date.now(), depth: 0 }; flush(true); }
        else if (cur) cur.since = Date.now(); // time away doesn't count as time on the screen
      });
      on(window, 'pagehide', function () { flush(true); });
      if (window.MutationObserver) {
        observer = new MutationObserver(function () { changed = true; });
        observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true });
      }
      arrive(screenName(), false);
      try {
        var nav = performance.getEntriesByType('navigation')[0];
        if (nav && nav.domContentLoadedEventEnd > 0) push('load', { ms: Math.round(nav.domContentLoadedEventEnd) });
      } catch { /* no timing */ }
      return api;
    },
    screen: function (name) { if (opts && name) arrive(String(name), false); return api; },
    event: function (kind, e) { push(kind, e || {}); return api; },
    stop: function () {
      if (!opts) return api;
      leave(false); flush(true);
      cleanup.forEach(function (f) { f(); }); cleanup = [];
      if (observer) observer.disconnect();
      opts = null; cur = null;
      return api;
    },
    _: { deviceOf: deviceOf, slug: slug, short: short },
  };
  window.hiveTrack = api;
})();

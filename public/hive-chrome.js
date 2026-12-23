/*
 * hive-chrome.js: one header per app inside Hive. Served by Hive, so every
 * app gets the same one:
 *
 *   <script src="https://hive.flyingdoublemranch.com/hive-chrome.js" defer></script>
 *
 * and a slot at the left of the app's own header, where the Hive button goes:
 *
 *   <span data-hive-slot hidden></span>
 *
 * (`hidden`, so it takes no room until the button is in it: this removes it.)
 * An app with no top header but a bottom tab bar puts the slot first in the
 * tab bar instead, as data-hive-slot="tab": the button then looks like a tab
 * (icon over its name) and takes the tabs' color.
 *
 * Opened on its own, nothing happens and the slot stays empty. Inside Hive,
 * once a slot is on the page, it asks Hive whether to take over; Hive says
 * yes, hides its own bar over the app, and this draws the Hive button in the
 * slot (and in any slot added later: single-page apps re-render headers).
 * The page gets `html.hive-chrome` too, for anything the app wants to tidy.
 *
 *   tap                      back to the Hive home screen
 *   right-click, long press  Hive's menu: Home, the app's pages, Reload,
 *                            Open in its own tab, Open beside (on a laptop)
 *
 *   app → Hive  { type: 'hive:chrome?', v: 1, has }     "I have a Hive button (has: true), hide your bar?"
 *                                                       or "this page has none (has: false), show it again"
 *   Hive → app  { type: 'hive:chrome', v: 1 }           "Yes: show it"
 *   app → Hive  { type: 'hive:home', v: 1 }             the button was tapped
 *   app → Hive  { type: 'hive:menu', v: 1, rect }       its menu, beside the button (rect in the app's viewport)
 *
 * Hive only listens to frames it opened, from that app's own address.
 * The icon is Phosphor's House (fill), Hive's own mark.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.hiveChrome || window.parent === window) return;

  var previewParent = false;
  var HIVE = (function () {
    // On the dev or sandbox Hive (docs/dev-hive.md) the frame's parent is that Hive's branch deploy,
    // not production: talk to it. Anything else keeps the address this script came from.
    var PREVIEW = /^https:\/\/(dev|sandbox)--fridge-board-7u23\.netlify\.app$/;
    try {
      var up = (location.ancestorOrigins && location.ancestorOrigins[0]) || new URL(document.referrer).origin;
      if (PREVIEW.test(up)) { previewParent = true; return up; }
    } catch (e) { /* no parent info: fall through */ }
    try { return new URL(document.currentScript.src).origin; } catch (e) { return 'https://hive.flyingdoublemranch.com'; }
  })();
  var HOUSE = 'M224,120v96a8,8,0,0,1-8,8H160a8,8,0,0,1-8-8V164a4,4,0,0,0-4-4H108a4,4,0,0,0-4,4v52a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V120a16,16,0,0,1,4.69-11.31l80-80a16,16,0,0,1,22.62,0l80,80A16,16,0,0,1,224,120Z';
  var on = false;
  var had = false; // whether the page had a slot when Hive was last told
  var gone = null;

  var send = function (msg) { msg.v = 1; window.parent.postMessage(msg, HIVE); };

  var css = '.hive-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;min-height:44px;min-width:44px;justify-content:center;padding:0 12px 0 10px;border-radius:12px;'
    + 'cursor:pointer;font:600 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif;color:inherit;-webkit-tap-highlight-color:transparent;'
    + 'background:color-mix(in srgb,currentColor 9%,transparent);-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;flex:none}'
    + '.hive-btn:hover{background:color-mix(in srgb,currentColor 15%,transparent)}'
    + '.hive-btn:active{transform:scale(.96)}'
    + '.hive-btn:focus-visible{outline:2px solid currentColor;outline-offset:2px}'
    + '.hive-btn svg{width:20px;height:20px;flex:none}'
    + '.hive-btn.tab{flex-direction:column;gap:3px;min-height:44px;padding:4px 10px;background:none;font-size:11px;font-weight:500}'
    + '.hive-btn.tab:hover{background:none;opacity:.8}.hive-btn.tab svg{width:20px;height:20px}'
    + '[data-hive-slot]:empty{display:none}[data-hive-slot]{display:inline-flex;align-items:center;justify-content:center}';

  function button(kind) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = kind === 'tab' ? 'hive-btn tab' : 'hive-btn';
    b.setAttribute('aria-label', 'Hive home. Right-click or hold for more');
    b.setAttribute('data-track', 'hive-home');
    b.innerHTML = '<svg viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="' + HOUSE + '"/></svg><span>Hive</span>';
    var timer = null, held = false;
    var menu = function () {
      var r = b.getBoundingClientRect();
      send({ type: 'hive:menu', rect: { left: r.left, top: r.top, width: r.width, height: r.height } });
    };
    b.addEventListener('click', function (e) { e.preventDefault(); if (held) { held = false; return; } send({ type: 'hive:home' }); });
    b.addEventListener('contextmenu', function (e) { e.preventDefault(); if (!held) menu(); });
    b.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      held = false;
      timer = setTimeout(function () { held = true; menu(); }, 450);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (t) { b.addEventListener(t, function () { clearTimeout(timer); }); });
    b.addEventListener('keydown', function (e) { if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { e.preventDefault(); menu(); } });
    return b;
  }

  function fill() {
    var slots = document.querySelectorAll('[data-hive-slot]');
    // Tell Hive whenever the page gains or loses its slot (a page without a
    // header, like a kiosk screen, gets Hive's bar back).
    // A header that re-renders between pages is gone only for a moment: wait before saying so.
    if (slots.length && !had) { had = true; send({ type: 'hive:chrome?', has: true }); }
    if (!slots.length && had && !gone) gone = setTimeout(function () {
      gone = null;
      if (had && !document.querySelector('[data-hive-slot]')) { had = false; send({ type: 'hive:chrome?', has: false }); }
    }, 600);
    if (!on) return;
    for (var i = 0; i < slots.length; i++) if (!slots[i].querySelector('.hive-btn')) { slots[i].appendChild(button(slots[i].getAttribute('data-hive-slot'))); slots[i].removeAttribute('hidden'); }
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== HIVE || e.source !== window.parent || !e.data || e.data.type !== 'hive:chrome') return;
    if (on) return;
    on = true;
    document.documentElement.classList.add('hive-chrome');
    fill();
  });

  /*
   * Dev/sandbox only (docs/dev-hive.md): this app is a branch deploy on netlify.app, where Hive's shared
   * sign-in cookie can't reach. The preview Hive that framed it sends its session (no refresh token) as
   * `hive:session`; it becomes this address's own hive-auth cookie, then the page reloads once to pick it up.
   * Only from that preview Hive, only on a dev--/sandbox-- address, only when there is no usable session here.
   */
  if (previewParent && /^(dev|sandbox)--[a-z0-9-]+\.netlify\.app$/.test(location.hostname)) (function () {
    var NAME = 'hive-auth', PREFIX = 'base64-', CHUNK = 3000;
    var jar = function () {
      var m = {};
      document.cookie.split(/;\s*/).forEach(function (p) { var i = p.indexOf('='); if (i > 0) m[p.slice(0, i)] = p.slice(i + 1); });
      return m;
    };
    var dec = function (v) { try { return decodeURIComponent(v); } catch (e) { return ''; } };
    var parse = function (v) {
      try {
        if (!v || v.indexOf(PREFIX) !== 0) return null;
        return JSON.parse(decodeURIComponent(escape(atob(v.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')))));
      } catch (e) { return null; }
    };
    var current = function () {
      var m = jar(), v = '';
      if (m[NAME] !== undefined) v = dec(m[NAME]);
      else for (var n = 0; m[NAME + '.' + n] !== undefined; n++) v += dec(m[NAME + '.' + n]);
      return parse(v);
    };
    var write = function (v) {
      var m = jar(), opts = '; path=/; SameSite=None; Secure; Partitioned; Max-Age=31536000'; // framed across sites (netlify.app is its own site): Lax is refused there
      Object.keys(m).forEach(function (k) { if (k === NAME || k.indexOf(NAME + '.') === 0) document.cookie = k + '=; path=/; SameSite=None; Secure; Partitioned; Max-Age=0'; });
      for (var i = 0, n = 0; i < v.length; i += CHUNK, n++) document.cookie = NAME + '.' + n + '=' + encodeURIComponent(v.slice(i, i + CHUNK)) + opts;
    };
    window.addEventListener('message', function (e) {
      if (e.origin !== HIVE || e.source !== window.parent || !e.data || e.data.type !== 'hive:session' || typeof e.data.value !== 'string') return;
      var next = parse(e.data.value);
      if (!next || !next.access_token || !next.expires_at || next.expires_at * 1000 < Date.now() + 60000) return;
      var cur = current();
      // Keep a sign-in made here that still works, and a copy from Hive that is as new. Replace nothing,
      // an expired one (it can't be what the app is showing as signed in), or an older copy from Hive.
      var live = cur && cur.expires_at * 1000 > Date.now() + 60000;
      if (live && (cur.refresh_token || cur.expires_at >= next.expires_at)) return;
      write(e.data.value);
      if (!current()) return; // this browser refuses cookies in a frame: nothing to reload for
      var last = +sessionStorage.getItem('hive.sessionPush') || 0;
      if (Date.now() - last > 20000) { sessionStorage.setItem('hive.sessionPush', String(Date.now())); location.reload(); }
    });
    send({ type: 'hive:session?' });
  })();

  /*
   * The strip under the frame (Hive leaves room for the phone's home bar) should look like the app's own bottom edge,
   * not a different color. Tell Hive what color the app has at its very bottom; it paints the strip with it.
   */
  (function () {
    var last = '';
    var seen = function () {
      var el = document.elementFromPoint(Math.max(1, innerWidth / 2), Math.max(1, innerHeight - 2));
      while (el) {
        var c = getComputedStyle(el).backgroundColor;
        var m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(c);
        if (m && (m[4] === undefined || +m[4] > 0.98)) return 'rgb(' + m[1] + ',' + m[2] + ',' + m[3] + ')';
        el = el.parentElement;
      }
      return '';
    };
    var tell = function () {
      var c = ''; try { c = seen(); } catch (e) { /* nothing to report */ }
      if (c && c !== last) { last = c; send({ type: 'hive:edge', color: c }); }
    };
    setInterval(tell, 1500);
    window.addEventListener('load', function () { setTimeout(tell, 300); });
    window.addEventListener('resize', tell);
  })();

  var style = document.createElement('style');
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
  var start = function () {
    fill();
    new MutationObserver(fill).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  window.hiveChrome = { get on() { return on; } };
})();

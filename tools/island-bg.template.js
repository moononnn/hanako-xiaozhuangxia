/*
 * 小妆匣 · 背景层（运行时版）
 *
 * 为什么不走纯 CSS：Hana 主界面的根容器类名是 CSS Module 哈希（_root_xxxx），
 * 每版都变，而且底色是 background: var(--bg) 这种简写，选择器很难稳稳命中。
 * 这个脚本在页面里直接找「覆盖全屏且刷了不透明底色」的元素，把底色去掉，
 * 再把壁纸铺到 <html> 上。类名怎么变都不影响。
 *
 * 只在 data-theme="dongsen" 时生效；切走会还原。
 */

(function () {
  var THEME = 'dongsen';
  var BG = '__WALLPAPER_BASE64__';
  var VEIL = '__VEIL_RGBA__';
  var VEIL_KEY = 'island-veil';
  var VEIL_MESSAGE = 'island-veil';

  var patched = [];
  var currentVeil = VEIL;

  function hexToRgb(hex) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (h.length !== 6) return null;
    var n = parseInt(h, 16);
    if (isNaN(n)) return null;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(', ');
  }

  function toRgba(veil) {
    if (!veil || typeof veil !== 'object') return null;
    var rgb = hexToRgb(veil.color);
    var alpha = typeof veil.opacity === 'number' ? veil.opacity : null;
    if (!rgb || alpha === null || isNaN(alpha)) return null;
    alpha = Math.min(1, Math.max(0, alpha));
    return 'rgba(' + rgb + ', ' + alpha + ')';
  }

  /*
   * 遮罩值有两个入口，因为主界面和小妆匣页面根本不在同一个源上：
   *
   *   主界面   file://.../renderer/index.html          ← localStorage A
   *   小妆匣页   http://127.0.0.1:端口/api/apps/.../ui   ← localStorage B
   *
   * 两个 localStorage 各自一套，写同一个键也读不到对方的（这一点踩过：
   * 小妆匣页里拖到 0.04 存得好好的，主界面照旧用写死的 0.62）。
   * 所以小妆匣页改完值要 postMessage 过来，这里收到就落到 A 并立刻重画。
   * 同源时 storage 事件照旧管用，两条路都留着。
   */
  function applyVeil(veil, remember) {
    var rgba = toRgba(veil);
    if (!rgba) return false;
    currentVeil = rgba;
    if (remember) {
      try {
        window.localStorage.setItem(VEIL_KEY, JSON.stringify({
          color: veil.color,
          opacity: veil.opacity
        }));
      } catch (e) { /* 存不进去也不影响这一屏 */ }
    }
    return true;
  }

  function readStoredVeil() {
    try {
      var raw = window.localStorage.getItem(VEIL_KEY);
      if (!raw) return;
      applyVeil(JSON.parse(raw), false);
    } catch (e) { /* 没存过或坏了就用默认 */ }
  }

  function isTarget() {
    return document.documentElement.getAttribute('data-theme') === THEME;
  }

  function paint() {
    var html = document.documentElement;
    var veil = currentVeil;
    html.style.setProperty('background-image',
      'linear-gradient(' + veil + ', ' + veil + '), url("' + BG + '")', 'important');
    html.style.setProperty('background-size', 'cover, cover', 'important');
    html.style.setProperty('background-position', 'center center, center center', 'important');
    html.style.setProperty('background-repeat', 'no-repeat, no-repeat', 'important');

    if (document.body) {
      document.body.style.setProperty('background-color', 'transparent', 'important');
    }
  }

  function clearFullscreenBackdrops() {
    var w = window.innerWidth;
    var h = window.innerHeight;
    if (!w || !h) return;

    var nodes = document.querySelectorAll('#react-root *');
    var seen = 0;
    for (var i = 0; i < nodes.length && seen < 4000; i += 1) {
      var el = nodes[i];
      var tag = el.tagName;
      if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'svg') continue;

      var rect = el.getBoundingClientRect();
      if (rect.width < w * 0.85 || rect.height < h * 0.85) continue;

      var cs;
      try {
        cs = getComputedStyle(el);
      } catch (e) {
        continue;
      }
      if (!cs || cs.backgroundColor === 'rgba(0, 0, 0, 0)') continue;

      if (!el.hasAttribute('data-island-saved')) {
        el.setAttribute('data-island-saved', el.style.getPropertyValue('background-color') || '');
      }
      el.style.setProperty('background-color', 'transparent', 'important');
      if (patched.indexOf(el) < 0) patched.push(el);
      seen += 1;
    }
  }

  function restore() {
    document.documentElement.style.removeProperty('background-image');
    document.documentElement.style.removeProperty('background-size');
    document.documentElement.style.removeProperty('background-position');
    document.documentElement.style.removeProperty('background-repeat');
    if (document.body) document.body.style.removeProperty('background-color');

    for (var i = 0; i < patched.length; i += 1) {
      var el = patched[i];
      var saved = el.getAttribute('data-island-saved') || '';
      el.style.removeProperty('background-color');
      if (saved) el.style.setProperty('background-color', saved);
      el.removeAttribute('data-island-saved');
    }
    patched = [];
  }

  function run() {
    if (!isTarget()) {
      if (patched.length) restore();
      return;
    }
    paint();
    clearFullscreenBackdrops();
  }

  var lastTheme = null;
  function watchTheme() {
    var now = document.documentElement.getAttribute('data-theme');
    if (now !== lastTheme) {
      lastTheme = now;
      run();
    }
  }

  try {
    new MutationObserver(watchTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });
  } catch (e) { /* 老内核没有也行 */ }

  // 同源时（小妆匣页和主界面同一个 origin）一改就重画
  window.addEventListener('storage', function (e) {
    if (e.key !== VEIL_KEY) return;
    readStoredVeil();
    run();
  });

  // 跨源时靠这条：小妆匣页拖档位 / 换颜色 → postMessage → 落 storage → 重画
  window.addEventListener('message', function (event) {
    var data = event && event.data;
    if (!data || data.type !== VEIL_MESSAGE || !data.veil) return;
    if (applyVeil(data.veil, true)) run();
  });

  function boot() {
    readStoredVeil();
    run();
    [120, 400, 900, 1800].forEach(function (ms) {
      setTimeout(run, ms);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.__islandBg = {
    run: run,
    restore: restore,
    veil: function () { return currentVeil; },
    patched: function () { return patched.length; }
  };

  // 改遮罩也能从这里直接来一手，调试用
  window.__islandBg.setVeil = function (veil) {
    if (applyVeil(veil, true)) run();
  };
})();

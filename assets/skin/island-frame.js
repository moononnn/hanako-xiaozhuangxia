/*
 * 小妆匣 · 边框层（运行时）
 *
 * 干什么：把「微风岛边框层」的 CSS 装进页面，并且：
 *   1. 前台每 10 秒从服务端拉一次最新 CSS，改样式不用再重开 Hana
 *   2. 前台每 45 秒上报最近加载诊断，不采集界面文字或 DOM 快照
 *
 * 为什么不能自己读本地文件：
 *   renderer 是 file:// 起的，页面的 CSP 里 connect-src 只有 'self' 和
 *   http://127.0.0.1:*，没有 file:，所以页面自己 fetch/XHR 本地 css 会被浏览器
 *   直接拦掉（实测：拉不到、探针也不见动静）。以前以为是缓存问题，其实是 CSP。
 *
 * 为什么能问服务端：
 *   每次请求前直接通过宿主桥 getServerPort/getServerToken 读取当前连接。
 *   不包装 fetch/XHR，不猜端口，不借用其他服务的请求或认证。
 *   宿主连接未准备好时不发送请求，之后的轮询会重试。
 *
 * 另一条通道是自愈执行器：Hana 升级换了 renderer 目录时，
 * 由它把皮肤连同这张表一起装回去。
 */

(function () {
  var STYLE_ID = 'island-frame-style';
  var THEME = 'dongsen';
  /* 小妆匣的皮肤主题：微风岛（dongsen）和像素田园·东篱下（dongli）共用这套边框层运行时。 */
  var THEMES = ['dongsen', 'dongli'];
  /* 闲聊小窗是另一个入口页（quick-chat.html），输入框与聊天页同一个组件，
     但那一页没有侧栏，靠 body:has(_fpSidebarHost_) 分页的规则一条都命中不了。
     给 <html> 挂个标记，CSS 才能只给这一页补花带和天气装饰。 */
  if (/quick-chat\.html?$/i.test(location.pathname)) document.documentElement.classList.add('island-page-quickchat');
  var frameEvents = []; // 仅本次窗口的诊断记录，经现有本机探针上报，最多 20 条。

  /* 只认自己这个主题。用户选了别的主题，这一层就当自己不存在：
     不拉样式、不碰装饰、不碰按钮，已经动过的全部还原回去。 */
  function isTarget() {
    return THEMES.indexOf(document.documentElement.getAttribute('data-theme')) >= 0;
  }

  /* 服务地址只来自宿主桥，不从任意网络请求推断。 */
  var AUTH = { headers: null, origin: null, token: null };
  function refreshAuth() {
    var bridge = window.hana || window.platform;
    function unavailable() { AUTH.origin = null; AUTH.token = null; AUTH.headers = null; return false; }
    if (!bridge || typeof bridge.getServerPort !== 'function' || typeof bridge.getServerToken !== 'function') return Promise.resolve(unavailable());
    return Promise.resolve().then(function () {
      return Promise.all([bridge.getServerPort(), bridge.getServerToken()]);
    }).then(function (values) {
      var origin;
      if (typeof values[0] === 'string' && /^https?:\/\//.test(values[0])) {
        var url = new URL(values[0]);
        if (!/^(127\.0\.0\.1|localhost|\[::1\])$/.test(url.hostname)) return unavailable();
        origin = url.origin;
      } else {
        var port = Number(values[0]);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return unavailable();
        origin = 'http://127.0.0.1:' + port;
      }
      if (typeof values[1] !== 'string' || !values[1]) return unavailable();
      AUTH.origin = origin; AUTH.token = values[1];
      AUTH.headers = { Authorization: 'Bearer ' + values[1] };
      return true;
    }).catch(unavailable);
  }

  /* 2026-12-24：index.html 里那份静态 themes/island-frame.css 和 /api/css 动态发的 island-frame.css
     是同一份内容，叠在一起每条规则都要算两遍。皮肤生效时把静态那份停掉（动态那份一样）。 */
  function muteStaticFrameLink() {
    try {
      var links = document.querySelectorAll('link[rel="stylesheet"]');
      for (var i = 0; i < links.length; i += 1) {
        var href = links[i].getAttribute('href') || '';
        if (/themes\/island-frame\.css(\?|$)/.test(href)) links[i].disabled = true;
      }
    } catch (e) { /* 停不掉也不碍事 */ }
  }

  function apply(text) {
    var el = document.getElementById(STYLE_ID);
    if (text) muteStaticFrameLink();
    if (!text) {
      /* 主题切走：把自己的样式清空，页面上一点痕迹都不留 */
      if (el && el.textContent) el.textContent = '';
      return false;
    }
    if (!el) {
      el = document.createElement('style');
      el.id = STYLE_ID;
      (document.head || document.documentElement).appendChild(el);
    }
    if (el.textContent !== text) el.textContent = text;
    return true;
  }

  function recordDiagnostic(text, isError) {
    frameEvents.push({ at: Date.now(), level: isError ? 'error' : 'info', message: text });
    if (frameEvents.length > 20) frameEvents.shift();
  }

  /* 2026-12-23：把三处挂在 body 上的 :has(...) 判断搬到这里来。
     原来是 CSS 里写 body:has([class*="_plugin-banner-strip_"]) 这类条件；
     :has 安在 body 上时，聊天每进来一个字，样式都要按「整页里还有没有这个东西」
     重新算一遍（和小妆匣的卡顿对得上）。现在改成这里看一眼，把结果写成 body
     上的 class，CSS 只认 class，画面跟原来一样。 */
  var MARKER_SELECTORS = [
    ['island-has-sidebar', '[class*="_fpSidebarHost_"]'],
    ['island-has-feed-corner', '[data-feed-corner-root]'],
    ['island-has-banner', '[class*="_plugin-banner-strip_"]']
  ];
  var markerSyncQueued = false;
  function syncMarkers() {
    markerSyncQueued = false;
    var body = document.body;
    if (!body) return;
    for (var i = 0; i < MARKER_SELECTORS.length; i += 1) {
      var exists = false;
      try { exists = !!document.querySelector(MARKER_SELECTORS[i][1]); } catch (e) { exists = false; }
      var isOn = body.classList.contains(MARKER_SELECTORS[i][0]);
      if (exists && !isOn) body.classList.add(MARKER_SELECTORS[i][0]);
      else if (!exists && isOn) body.classList.remove(MARKER_SELECTORS[i][0]);
    }
  }
  function queueMarkerSync() {
    if (markerSyncQueued) return;
    markerSyncQueued = true;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(syncMarkers);
    else setTimeout(syncMarkers, 16);
  }
  /* 2026-12-24：CSS Module 的类名每版都带哈希（_messageRow_ab12c_），原来 CSS 用 [class*="_messageRow_"]
     这种类名片段模糊匹配去找元素。实测这类规则让聊天吐字时的长帧多了一个数量级（页面里 500 多条）：
     类名一有变动，浏览器就得拿这些模糊规则重扫整页。现在改成：这里给命中的元素挂 data-isl="messageRow"，
     CSS 改用 [data-isl~="messageRow"] 精确匹配——命中的还是同一批元素，长什么样不变。
     记号列表 ISL_TOKENS 必须和 CSS 里用到的 data-isl~ 记号保持一致。 */
  var ISL_TOKENS = {};
  (function () {
    var list = ["agent-cards","agent-cards-expanded","agentActivityAvatar","agentActivityAvatarImg","agentActivityDetails","agentActivityHeader","agentActivityItem","agentActivityRow","agentBadge","agentBadgeAvatar","agentBadgeIdentity","agentBadgeName","agentTabsShell","attachmentRow","avatar","avatarName","avatarRow","avatarRowUser","btn","button","callActionCircle","callActionFace","callShadowDisc","categoryTabs","chalkboardPageDotPill","channelInputBox","chatTitleBar","chatTitleStack","chatTitleStatus","chatTitleText","codeWelcomeTitle","composer","composerBar","context-ring","cornerAgentBottom","cornerAgentTop","cwdBtn","feed-pill","feedEntryPill","foldMessage","fpPrimaryAgentAvatarRing","fpPrimaryAgentName","fpPrimaryAgentRow","fpPrimaryAgentWordmarkButton","fpSidebarHost","fpUserBar","fpUserIconBtn","hint","iconButton","input-actions","input-bottom-bar","input-box","input-wrapper","is-steer","is-streaming","l1Tabs","mainPillGroup","mediaOutputStrip","messageAssistant","messageUser","messages","micButton","model-pill","nav","plugin-banner-strip","plugin-banner-strip-button","plugin-banner-strip-close","plugin-banner-strip-name","plugin-banner-strip-text","primary","processFoldSummary","processFoldSurface","processFoldTitle","rowProgress","rowThinking","scrollToBottomFab","scrollport","sdbBtn","sectionTitle","selectorTrigger","send","send-btn","sessionItem","sessionItemActive","sessionItemMeta","sessionItemTitle","sessionSearchBox","sessionSearchInput","sessionSectionTitle","sessionSectionTitleMain","sidebar","subagentPreviewTranscript","subagentResourceCard","submitButton","summary","summaryLead","surface","tab","tabList","tbTitle","textarea","theme-card","thinkingBlock","tickerLine","tileTopBtn","timelineList","tool","toolButton","toolGroup","toolName","toolTag","tools","track","variant-ghost","windowControlsIsland","workspaceCardSurface","workspaceCardTabPanel"];
    for (var i = 0; i < list.length; i += 1) ISL_TOKENS[list[i]] = 1;
  })();
  function islTokensOf(el) {
    var cls = el.getAttribute && el.getAttribute('class');
    if (!cls || cls.indexOf('_') < 0) return '';
    var parts = cls.split(/\s+/);
    var out = '';
    for (var i = 0; i < parts.length; i += 1) {
      var seg = parts[i].split('_');
      for (var k = 1; k < seg.length - 1; k += 1) {
        var tok = seg[k];
        if (ISL_TOKENS[tok] && (' ' + out + ' ').indexOf(' ' + tok + ' ') < 0) out += (out ? ' ' : '') + tok;
      }
    }
    return out;
  }
  function tagIsl(el) {
    if (!el || el.nodeType !== 1) return;
    var want = islTokensOf(el);
    if (want && el.getAttribute('data-isl') !== want) el.setAttribute('data-isl', want);
  }
  function tagIslTree(root) {
    if (!root) return;
    if (root.nodeType === 1) tagIsl(root);
    if (!root.querySelectorAll) return;
    var all = root.querySelectorAll('*');
    for (var i = 0; i < all.length; i += 1) tagIsl(all[i]);
  }
  function watchIslMutations(records) {
    for (var i = 0; i < records.length; i += 1) {
      var r = records[i];
      if (r.type === 'attributes') tagIsl(r.target);
      else if (r.addedNodes) {
        for (var k = 0; k < r.addedNodes.length; k += 1) {
          var node = r.addedNodes[k];
          if (node.nodeType === 1) tagIslTree(node);
        }
      }
    }
  }

  var welcomeTick = null; /* boot 里填：DOM 一变就校一次欢迎页头像装饰，不等 2 秒心跳 */

  function watchMarkers() {
    syncMarkers();
    tagIslTree(document.body);
    try {
      new MutationObserver(function (records) {
        watchIslMutations(records);
        if (welcomeTick) welcomeTick(records);
        queueMarkerSync();
      }).observe(document.body, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class']
      });
    } catch (e) { /* 老内核没有也行 */ }
  }

  function boot() {
    // 头像框图在 themes/ 下面。同一个 CSS 文件，走<link> 和走注入 <style> 时
    // 相对路径的基准不一样（前者按 CSS 文件所在目录，后者按文档），
    // 所以这里直接算绝对 file:// URL 塞进 CSS 变量，两种方式都对。
    try {
      var hana = new URL('themes/frame-hana-thin.png', window.location.href).href;
      var user = new URL('themes/frame-user-thin.png', window.location.href).href;
      var hanaSquare = new URL('themes/frame-square-hana.png', window.location.href).href;
      var garland = new URL('themes/garland-chat.png', window.location.href).href;
      var sakuraSprig = new URL('themes/sakura-sprig.png', window.location.href).href;
      var wallpaper = new URL('themes/wallpaper.jpg', window.location.href).href;
      var btnChat = new URL('themes/btn-ornament-chat.png', window.location.href).href;
      var btnCode = new URL('themes/btn-ornament-code.png', window.location.href).href;
      var slimFrame = new URL('themes/slim-frame.png', window.location.href).href;
      var paperTag = new URL('themes/paper-tag.png', window.location.href).href;
      var ornLeaf = new URL('themes/island-orn-leaf.png', window.location.href).href;
      var ornBell = new URL('themes/island-orn-bell.png', window.location.href).href;
      var ornTwig = new URL('themes/island-orn-twig.png', window.location.href).href;
      var ornSakura = new URL('themes/island-orn-sakura.png', window.location.href).href;
      /* 发送钮三个状态的徽章：直接给绝对地址，不靠 CSS 里的相对 url()。
         相对地址在两种加载方式下基准不同，解析不到就整枚消失（头像花环踩过一次）。 */
      var iconSendLeaf = new URL('themes/icon-send-leaf.png', window.location.href).href;
      var iconStopBell = new URL('themes/icon-stop-bell.png', window.location.href).href;
      var iconSteerBird = new URL('themes/icon-steer-bird.png', window.location.href).href;
      var root = document.documentElement.style;
      root.setProperty('--island-frame-hana', 'url("' + hana + '")');
      root.setProperty('--island-frame-user', 'url("' + user + '")');
      root.setProperty('--island-frame-hana-square', 'url("' + hanaSquare + '")');
      root.setProperty('--island-garland', 'url("' + garland + '")');
      root.setProperty('--island-sakura-sprig', 'url("' + sakuraSprig + '")');
      root.setProperty('--island-wallpaper', 'url("' + wallpaper + '")');
      root.setProperty('--island-btn-chat', 'url("' + btnChat + '")');
      root.setProperty('--island-btn-code', 'url("' + btnCode + '")');
      root.setProperty('--island-slim-frame', 'url("' + slimFrame + '")');
      root.setProperty('--island-paper-tag', 'url("' + paperTag + '")');
      root.setProperty('--island-orn-leaf', 'url("' + ornLeaf + '")');
      root.setProperty('--island-orn-bell', 'url("' + ornBell + '")');
      root.setProperty('--island-orn-twig', 'url("' + ornTwig + '")');
      root.setProperty('--island-orn-sakura', 'url("' + ornSakura + '")');
      root.setProperty('--island-icon-send-leaf', 'url("' + iconSendLeaf + '")');
      root.setProperty('--island-icon-stop-bell', 'url("' + iconStopBell + '")');
      root.setProperty('--island-sky-umbrella', 'url("' + new URL('themes/chat-sky-umbrella.png', window.location.href).href + '")');
      root.setProperty('--island-icon-steer-bird', 'url("' + iconSteerBird + '")');

      /* 图片变量一次性补全（2026-12-01）。
         CSS 里那些 var(--island-x, url("themes/*.png"))，回退值只在
         「样式被 JS 注入」时才是对的；样式表按 <link> 加载时基准是样式表目录，
         会变成 themes/themes/*.png。带双地址的（如花带）能靠第二份兑回，
         只写一份的就整张图不出来（Code 页的雏菊、发送钮徽章都这么挂的）。
         这里统一给绝对地址，不靠猜。 */
      var IMG_VARS = {
        '--island-btn-code2': 'btn-ornament-code2.png',
        '--island-btn-plane': 'btn-send-plane.png',
        '--island-daisy': 'corner-daisy.png',
        '--island-floral-left': 'chat-floral-left-soft.png',
        '--island-floral-right': 'chat-floral-right-soft.png',
        '--island-floral-top': 'chat-floral-top-soft.png',
        '--island-garland-wide': 'garland-wide.png',
        '--island-icon-abacus': 'icon-abacus.png',
        '--island-icon-bell': 'icon-bell.png',
        '--island-icon-crane': 'icon-crane.png',
        '--island-icon-tv': 'icon-tv.png',
        '--island-icon-windmill': 'icon-windmill.png',
        '--island-sign': 'sign-pale-wood.png',
        '--island-title-garland': 'title-garland.png'
      };
      for (var imgKey in IMG_VARS) {
        if (Object.prototype.hasOwnProperty.call(IMG_VARS, imgKey)) {
          root.setProperty(imgKey, 'url("' + new URL('themes/' + IMG_VARS[imgKey], window.location.href).href + '")');
        }
      }

    } catch (e) { /* 变量没设上就退回到没有框 */ }

    window.__islandFrame = { pull: pollCss, last: null, auth: AUTH, diagnostics: frameEvents };

    /* ── 跟服务端说话：借用应用自己的地址与认证 ──────────── */
    function serverUrl(path) {
      return AUTH.origin ? AUTH.origin + path : null;
    }

    function authHeaders(extra) {
      var out = {};
      if (AUTH.headers) {
        for (var k in AUTH.headers) {
          if (Object.prototype.hasOwnProperty.call(AUTH.headers, k)) out[k] = AUTH.headers[k];
        }
      }
      if (extra) {
        for (var k2 in extra) {
          if (Object.prototype.hasOwnProperty.call(extra, k2)) out[k2] = extra[k2];
        }
      }
      return out;
    }

    function apiGet(path) {
      return refreshAuth().then(function (ready) {
        if (!ready) return null;
        return window.fetch(serverUrl(path), {
          method: 'GET', headers: authHeaders(), credentials: 'include', cache: 'no-store'
        });
      });
    }

    function apiPost(path, text) {
      return refreshAuth().then(function (ready) {
        if (!ready) return null;
        return window.fetch(serverUrl(path), {
          method: 'POST', headers: authHeaders({ 'Content-Type': 'text/plain' }),
          body: text, credentials: 'include', cache: 'no-store'
        });
      });
    }

    function apiPut(path, text) {
      return refreshAuth().then(function (ready) {
        if (!ready) return null;
        return window.fetch(serverUrl(path), {
          method: 'PUT', headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: text, credentials: 'include', cache: 'no-store'
        });
      });
    }

    /* 拉最新 CSS：以后改样式不用再重开 Hana */
    var cssSeen = '';
    var cssFailNotified = false;
    function pollCss() {
      /* 页面不在前台时不拉：省一次网络往返 + 一次全量重排 */
      if (typeof document !== 'undefined' && document.hidden) return;
      /* 不是微风岛主题就别去打扰服务端 */
      if (!isTarget()) { apply(''); return; }
      /* 2026-12-18：网关会剥掉 Authorization 头再转给 App 路由，路由里读不到 Bearer；
         /api/css 要拼带 token 的壁纸地址，所以把同一串 token 再放一份在查询串里（只限这个本机回环请求）。 */
      var cssPath = '/api/apps/island-atelier/routes/api/css';
      var p = refreshAuth().then(function (ready) {
        if (!ready) return null;
        /* 2026-12-24：带上当前主题，服务端把这套主题用不到的（另一套主题的）规则滤掉。 */
        var curTheme = document.documentElement.getAttribute('data-theme') || '';
        return apiGet(cssPath + '?token=' + encodeURIComponent(AUTH.token || '') + '&theme=' + encodeURIComponent(curTheme));
      });
      if (!p || !p.then) return;
      p.then(function (r) { return r && r.ok ? r.text() : null; })
        .then(function (text) {
          if (!text) {
            if (!cssFailNotified) {
              cssFailNotified = true;
              recordDiagnostic('小妆匣 · 通道未通（' + (AUTH.origin || '无地址') + '）', true);
            }
            return;
          }
          cssFailNotified = false;
          window.__islandFrame.last = { ok: true, len: text.length, at: Date.now() };
          /* 2026-12-22：切走主题时 apply('') 把 <style> 清空了，但 cssSeen 还记着上一份，
             切回来 pollCss 看到 text === cssSeen 就直接 return，样式永远空着（作者反馈闲聊页啥也没有）。
             相同也把样式重新写回去，apply() 自己会判断内容有没变。 */
          if (text === cssSeen) { apply(text); return; }
          cssSeen = text;
          if (apply(text)) {
            recordDiagnostic('小妆匣 · 边框层已更新 (' + text.length + ' 字节)');
          }
        })
        .catch(function () {});
    }

    /* 仅报告本机皮肤加载状态；不扫描或上报界面文字、属性、类名或坐标。
       保留旧接口名以兼容已有排查入口。 */
    function reportDom() {
      if (typeof document !== 'undefined' && document.hidden) return;
      var p = apiPost('/api/apps/island-atelier/routes/api/dom', JSON.stringify({ at: Date.now(), diagnostics: frameEvents.slice() }));
      if (!p || !p.then) return;
      p.then(function (r) { window.__islandFrame.domOk = !!(r && r.ok); }).catch(function () {});
    }

    window.__islandFrame.reportDom = reportDom;
    window.__islandFrame.pollCss = pollCss;

    /* 花瓣飘落层已于 2026-12-03 整层删除（作者：一直开着卡，从没用过）。
       原来这里是一个固定定位容器 + N 片各自跑 transform/opacity 的 <i>，
       连 CSS 的 @keyframes 和 --island-petals-count 一起拆了，不再留开关。 */

    /* ── 天气装饰：雨天的露珠与星芒 ─────────────────────
       2026-12-01。花带换色由后端在 /api/css 里追加，这里只管两件事：
       读出「今天是雨还是雪」（后端写在 --island-sky 上），
       然后在输入框里插一层装饰。只在雨天挂（2026-12-17：雪天不挂），聊天页与 Code 页都挂。
       性能：一层 span + 10 个小元素，动画只碰 opacity 和 transform（走合成层）；
       文档不可见时整个摘掉；主题切走也摘掉，不在后台留开销。 */
    var DEW_HTML =
      '<b style="left:14%;top:10px;width:3px;height:3px"></b>' +
      '<b style="left:38%;top:14px;width:3px;height:3px"></b>' +
      '<b style="left:63%;top:9px;width:3px;height:3px"></b>' +
      '<b style="left:85%;top:13px;width:3px;height:3px"></b>' +
      '<i style="left:9%;top:10px;animation-delay:0s"></i>' +
      '<i style="left:26%;top:16px;animation-delay:.7s"></i>' +
      '<i style="left:44%;top:8px;animation-delay:1.4s"></i>' +
      '<i style="left:61%;top:15px;animation-delay:2.1s"></i>' +
      '<i style="left:79%;top:9px;animation-delay:2.8s"></i>';

    var skyBoxes = [];
    var skyKind = '';

    function dropSky() {
      for (var i = 0; i < skyBoxes.length; i += 1) {
        if (skyBoxes[i] && skyBoxes[i].parentNode) skyBoxes[i].parentNode.removeChild(skyBoxes[i]);
      }
      skyBoxes = [];
      skyKind = '';
    }

    /* 2026-12-23：同一轮心跳里 markSky / ensureSkyDecor / ensureSkyUmbrella / ensureDongliRain
       都要读同一个变量，500ms 内复用一次 getComputedStyle 的结果，不再重复算样式。 */
    var skyMemoAt = 0, skyMemoValue = '';
    function skyState() {
      var now = Date.now();
      if (skyMemoAt && now - skyMemoAt < 500) return skyMemoValue;
      try {
        skyMemoValue = (getComputedStyle(document.documentElement).getPropertyValue('--island-sky') || '').trim();
      } catch (e) { skyMemoValue = ''; }
      skyMemoAt = now;
      return skyMemoValue;
    }

    /* 输入框那个元素可能只是内层小盒（实测宽只有两百多），露珠铺不开。
       往上找一层够宽的容器再挂，四层以内找不到就用原元素。 */
    function skyHostOf(start) {
      var box = start;
      for (var up = 0; up < 4 && box && box.parentElement; up += 1) {
        var w = 0;
        try { w = box.getBoundingClientRect().width; } catch (e) { w = 0; }
        if (w > 320) break;
        box = box.parentElement;
      }
      return box || start;
    }

    function ensureSkyDecor() {
      if (document.hidden) return;
      if (!isTarget()) { dropSky(); return; }
      /* 2026-12-05 作者：Code 页也要聊天页那种亮闪闪（雨天露珠 + 星芒），两页都挂；
         Code 页靠 CSS 把这一层抬到花条上方一点，不压着花。
         2026-12-17：这层是雨天的水汽，只在 rain 挂；之前连同 snow 一起放行，
         雪天也在闪雨天的水珠。另外主窗口里聊天页和 Code 页的输入框都在文档里，
         以前 querySelector 只取第一个，只有一边长得出露珠，现在每个输入框各挂一层。 */
      var kind = skyState();
      if (kind !== 'rain') { dropSky(); return; }
      var starts = document.querySelectorAll('[class*="_input-wrapper_"]');
      if (!starts.length) { dropSky(); return; }
      var hosts = [];
      for (var i = 0; i < starts.length; i += 1) {
        var host = skyHostOf(starts[i]);
        if (host && hosts.indexOf(host) < 0) hosts.push(host);
      }
      if (!hosts.length) { dropSky(); return; }
      if (skyKind === kind && skyBoxes.length === hosts.length) {
        var same = true;
        for (var k = 0; k < hosts.length; k += 1) {
          if (!skyBoxes[k] || skyBoxes[k].parentNode !== hosts[k]) { same = false; break; }
        }
        if (same) return;
      }
      dropSky();
      skyKind = kind;
      for (var j = 0; j < hosts.length; j += 1) {
        var boxEl = document.createElement('span');
        boxEl.className = 'island-sky-dew';
        boxEl.setAttribute('aria-hidden', 'true');
        boxEl.innerHTML = DEW_HTML;
        hosts[j].appendChild(boxEl);
        skyBoxes.push(boxEl);
      }
    }

    /* ── 聊天页的小雨伞（2026-12-05） ───────────────────────
       聊天页两个伪元素都被顶带和两侧垂花占了，没位置再画伞，只好再插一个 span。
       只在雨天、且当前是聊天页时挂；Code 页的伞走它自己那条 ::after 规则。
       雪天不放伞（作者说雪天另说）。 */
    var skyUmbrella = null;

    function dropUmbrella() {
      if (skyUmbrella && skyUmbrella.parentNode) skyUmbrella.parentNode.removeChild(skyUmbrella);
      skyUmbrella = null;
    }

    function ensureSkyUmbrella() {
      if (document.hidden) return;
      if (!isTarget() || skyState() !== 'rain') { dropUmbrella(); return; }
      if (document.documentElement.classList.contains('island-page-code')) { dropUmbrella(); return; }
      var host = document.querySelector('[class*="_input-wrapper_"]');
      if (!host) { dropUmbrella(); return; }
      if (skyUmbrella && skyUmbrella.parentNode === host) return;
      dropUmbrella();
      skyUmbrella = document.createElement('span');
      skyUmbrella.className = 'island-sky-umbrella';
      skyUmbrella.setAttribute('aria-hidden', 'true');
      host.appendChild(skyUmbrella);
    }

    /* ── 东篱下：雨天的小雨丝与水洼涟漪（2026-12-17） ────────
       像素田园的雨天走另一套：不挂微风岛那种露珠星芒，而是在农场小景那一横条上
       落几丝斜雨、在草皮上打出几圈扩散的水洼涟漪。
       只有输入框的 ::before 正在显示农场小景（聊天页 / 闲聊小窗）才挂这一层，
       Code 页的花条和闲聊页的小信箱都不挂。动画只碰 opacity 与 transform。 */
    var DL_RAIN_HTML =
      '<i style="--x:6%;--d:0s"></i>' +
      '<i style="--x:17%;--d:.45s"></i>' +
      '<i style="--x:29%;--d:.9s"></i>' +
      '<i style="--x:46%;--d:.2s"></i>' +
      '<i style="--x:58%;--d:.7s"></i>' +
      '<i style="--x:73%;--d:1.1s"></i>' +
      '<i style="--x:88%;--d:.3s"></i>' +
      '<i style="--x:95%;--d:.85s"></i>' +
      '<b style="--x:22%;--d:0s"></b>' +
      '<b style="--x:52%;--d:.9s"></b>' +
      '<b style="--x:80%;--d:1.6s"></b>';

    var DL_RAIN_CODE_HTML =
      '<i style="--x:7%;--d:0s"></i>' +
      '<i style="--x:21%;--d:.4s"></i>' +
      '<i style="--x:35%;--d:.75s"></i>' +
      '<i style="--x:50%;--d:.15s"></i>' +
      '<i style="--x:64%;--d:.6s"></i>' +
      '<i style="--x:79%;--d:.95s"></i>' +
      '<i style="--x:92%;--d:.3s"></i>';
    var DL_RAIN_MAIL_HTML =
      '<i style="--x:12%;--d:0s"></i>' +
      '<i style="--x:36%;--d:.3s"></i>' +
      '<i style="--x:60%;--d:.65s"></i>' +
      '<i style="--x:84%;--d:.12s"></i>' +
      '<b style="--x:62%;--d:.5s"></b>';

    /* 雪天的飘雪花（2026-12-18）：白色小方点 + 冷色描边，--s 大小、--t 飘落时长、--d 延迟。 */
    var DL_SNOW_SCENE_HTML =
      '<i style="--x:5%;--d:0s;--t:7.8s;--s:3px"></i>' +
      '<i style="--x:13%;--d:2.6s;--t:9.2s;--s:2px"></i>' +
      '<i style="--x:22%;--d:1.1s;--t:8.4s;--s:4px"></i>' +
      '<i style="--x:31%;--d:3.8s;--t:9.6s;--s:2px"></i>' +
      '<i style="--x:41%;--d:.6s;--t:7.4s;--s:3px"></i>' +
      '<i style="--x:50%;--d:2s;--t:9s;--s:2px"></i>' +
      '<i style="--x:59%;--d:4.4s;--t:8.2s;--s:3px"></i>' +
      '<i style="--x:68%;--d:1.5s;--t:9.8s;--s:2px"></i>' +
      '<i style="--x:77%;--d:3.2s;--t:7.6s;--s:4px"></i>' +
      '<i style="--x:85%;--d:.3s;--t:8.8s;--s:3px"></i>' +
      '<i style="--x:93%;--d:2.2s;--t:9.4s;--s:2px"></i>' +
      '<i style="--x:98%;--d:4.8s;--t:8.6s;--s:3px"></i>';
    var DL_SNOW_CODE_HTML =
      '<i style="--x:6%;--d:0s;--t:6.4s;--s:2px"></i>' +
      '<i style="--x:20%;--d:1.6s;--t:7.6s;--s:3px"></i>' +
      '<i style="--x:37%;--d:.7s;--t:6.8s;--s:2px"></i>' +
      '<i style="--x:52%;--d:2.4s;--t:7.2s;--s:3px"></i>' +
      '<i style="--x:66%;--d:1.1s;--t:6.6s;--s:2px"></i>' +
      '<i style="--x:81%;--d:3s;--t:7.4s;--s:3px"></i>' +
      '<i style="--x:94%;--d:.4s;--t:6.9s;--s:2px"></i>';
    var DL_SNOW_MAIL_HTML =
      '<i style="--x:12%;--d:0s;--t:6.2s;--s:2px"></i>' +
      '<i style="--x:34%;--d:1.8s;--t:7s;--s:3px"></i>' +
      '<i style="--x:58%;--d:.8s;--t:6.6s;--s:2px"></i>' +
      '<i style="--x:80%;--d:2.6s;--t:7.2s;--s:3px"></i>';

    var dlRainBoxes = [];

    function dropDongliRain() {
      for (var i = 0; i < dlRainBoxes.length; i += 1) {
        if (dlRainBoxes[i] && dlRainBoxes[i].parentNode) dlRainBoxes[i].parentNode.removeChild(dlRainBoxes[i]);
      }
      dlRainBoxes = [];
    }

    /* 看输入框那片 ::before 底色是哪张素材，定这层雨丝挂在哪、用哪套尺寸：
       scene（聊天页 / 闲聊小窗的农场小景）、code（Code 页麦穗栅栏）、mail（闲聊页的小信箱）。 */
    function dongliRainKindOf(el) {
      var bg = '';
      try { bg = getComputedStyle(el, '::before').backgroundImage || ''; } catch (e) { bg = ''; }
      if (bg.indexOf('dongli-farm-scene') >= 0) return 'scene';
      if (bg.indexOf('dongli-garland') >= 0) return 'code';
      if (bg.indexOf('dongli-casual') >= 0) return 'mail';
      return '';
    }

    function dongliSkyHtml(sky, kind) {
      if (sky === 'snow') {
        return kind === 'code' ? DL_SNOW_CODE_HTML : kind === 'mail' ? DL_SNOW_MAIL_HTML : DL_SNOW_SCENE_HTML;
      }
      return kind === 'code' ? DL_RAIN_CODE_HTML : kind === 'mail' ? DL_RAIN_MAIL_HTML : DL_RAIN_HTML;
    }

    function ensureDongliRain() {
      if (document.hidden) return;
      var root = document.documentElement;
      var sky = skyState();
      if (root.getAttribute('data-theme') !== 'dongli' || (sky !== 'rain' && sky !== 'snow')) { dropDongliRain(); return; }
      var cands = document.querySelectorAll('[class*="_input-wrapper_"],[class*="_composer_"]');
      var want = [];
      for (var i = 0; i < cands.length; i += 1) {
        var el = cands[i];
        var kind = dongliRainKindOf(el);
        if (!kind) continue;
        /* 外层已经选上了就不挂内层（Code 页的 composer 可能把 wrapper 包在里面） */
        var covered = false;
        for (var n = 0; n < want.length; n += 1) {
          if (want[n].el === el || want[n].el.contains(el)) { covered = true; break; }
        }
        if (covered) continue;
        for (var m = want.length - 1; m >= 0; m -= 1) {
          if (el.contains(want[m].el)) want.splice(m, 1);
        }
        want.push({ el: el, kind: kind });
      }
      if (!want.length) { dropDongliRain(); return; }
      if (dlRainBoxes.length === want.length) {
        var same = true;
        for (var k = 0; k < want.length; k += 1) {
          var box = dlRainBoxes[k];
          var wantClass = 'dongli-sky dongli-' + sky + ' dongli-' + sky + '-' + want[k].kind;
          if (!box || box.parentNode !== want[k].el || box.className !== wantClass) { same = false; break; }
        }
        if (same) return;
      }
      dropDongliRain();
      for (var j = 0; j < want.length; j += 1) {
        var layer = document.createElement('span');
        var kd = want[j].kind;
        layer.className = 'dongli-sky dongli-' + sky + ' dongli-' + sky + '-' + kd;
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = dongliSkyHtml(sky, kd);
        want[j].el.appendChild(layer);
        dlRainBoxes.push(layer);
      }
    }

    /* 输入框上方的提醒条（宿主 _plugin-banner-strip_：提个醒/插件/GitHub 建议等）从输入框
       上沿探出来，农场小景 ::before 会把它整条盖住。这里量出它露在输入框上方的实际
       高度，挂到 --dl-banner-lift 上；CSS 按这个高度把小景和雨雪粒子层抬到提醒条上方。
       没有提醒条、切到别的主题或切去 Code/闲聊小窗时清掉。 */
    function syncDongliBannerLift() {
      var root = document.documentElement;
      var wraps = document.querySelectorAll('[class*="_input-wrapper_"]');
      for (var i = 0; i < wraps.length; i += 1) {
        var wrap = wraps[i];
        var want = '';
        if (root.getAttribute('data-theme') === 'dongli') {
          var banner = null;
          var prev = wrap.previousElementSibling;
          while (prev) {
            if ((prev.className || '').indexOf('_plugin-banner-strip_') >= 0) { banner = prev; break; }
            prev = prev.previousElementSibling;
          }
          if (banner) {
            var wr = wrap.getBoundingClientRect();
            var br = banner.getBoundingClientRect();
            if (wr.width > 0 && br.width > 0 && br.height > 0) {
              var lift = Math.round((wr.top - br.top) * 10) / 10;
              if (lift > 0) want = lift + 'px';
            }
          }
        }
        if (want) {
          if (wrap.style.getPropertyValue('--dl-banner-lift') !== want) wrap.style.setProperty('--dl-banner-lift', want);
        } else if (wrap.style.getPropertyValue('--dl-banner-lift')) {
          wrap.style.removeProperty('--dl-banner-lift');
        }
      }
    }

    /* 天气档位写到 <html data-sky> 上，CSS 才能按「雨/雪」换色换图。值来自 --island-sky。 */
    function markSky() {
      var root = document.documentElement;
      var kind = skyState();
      if (kind !== 'rain' && kind !== 'snow') kind = '';
      if ((root.getAttribute('data-sky') || '') === kind) return;
      if (kind) root.setAttribute('data-sky', kind);
      else root.removeAttribute('data-sky');
    }

    /* ── 东篱下：欢迎页大头像装饰（2026-12-18） ──────────────
       聊天页主页空态那个 100×100 圆头像，可以斜戴草帽、别徽章、挂小篮。
       素材是透明 PNG（themes/dongli-welcome-*.png）；头像是个 <img> 不好挂伪元素，
       这里往 body 插一个 fixed 定位的 span，每 1.5 秒跟一次头像的 getBoundingClientRect。
       档位读 --dl-welcome-deco（api.js 写在 html 上），off 时摘掉。 */
    var dlWelcomeDeco = null;

    function dropWelcomeDeco() {
      if (dlWelcomeDeco && dlWelcomeDeco.parentNode) dlWelcomeDeco.parentNode.removeChild(dlWelcomeDeco);
      dlWelcomeDeco = null;
    }

    /* 2026-12-24：装饰原来只在 2 秒心跳里校一次——切去对话/闲聊页时大头像没了，装饰还挂着，
       要等下一个心跳才收。这里在 DOM 变动时马上校：头像没了立刻收；新头像冒出来下一帧立刻挂。 */
    welcomeTick = function (records) {
      if (!isTarget() || document.hidden) return;
      if (dlWelcomeDeco) {
        /* 和大头像心跳里同一套判法：头像没了、或被隐藏（尺寸归零）就把装饰收掉 */
        var cur = document.querySelector('img[class*="_welcomeAvatar_"]');
        if (!cur) { dropWelcomeDeco(); return; }
        var rr = cur.getBoundingClientRect();
        if (!rr || rr.width < 10 || rr.height < 10) dropWelcomeDeco();
        return;
      }
      for (var i = 0; i < records.length; i += 1) {
        var added = records[i].addedNodes;
        if (!added) continue;
        for (var k = 0; k < added.length; k += 1) {
          var n = added[k];
          if (n.nodeType !== 1) continue;
          if ((n.tagName === 'IMG' && (n.getAttribute('class') || '').indexOf('_welcomeAvatar_') >= 0) ||
              (n.querySelector && n.querySelector('img[class*="_welcomeAvatar_"]'))) {
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { ensureWelcomeDeco(); });
            else ensureWelcomeDeco();
            return;
          }
        }
      }
    };

    function ensureWelcomeDeco() {
      if (document.hidden) return;
      /* 2026-12-23：不在首页（没有大头像）时不用读计算样式，直接收干净。 */
      var img = document.querySelector('img[class*="_welcomeAvatar_"]');
      if (!img) { dropWelcomeDeco(); return; }
      var root = document.documentElement;
      var themeName = root.getAttribute('data-theme');
      var mode = '';
      try {
        if (themeName === 'dongli') mode = (getComputedStyle(root).getPropertyValue('--dl-welcome-deco') || '').trim();
        else if (themeName === 'dongsen') mode = (getComputedStyle(root).getPropertyValue('--island-welcome-deco') || '').trim();
      } catch (e) { mode = ''; }
      var okDl = themeName === 'dongli' && (mode === 'hat' || mode === 'badge' || mode === 'basket');
      var okSen = themeName === 'dongsen' && (mode === 'crown' || mode === 'shell');
      if (!okDl && !okSen) { dropWelcomeDeco(); return; }
      var r = img.getBoundingClientRect();
      if (!r || r.width < 10 || r.height < 10) { dropWelcomeDeco(); return; }
      if (!dlWelcomeDeco) {
        dlWelcomeDeco = document.createElement('span');
        dlWelcomeDeco.setAttribute('aria-hidden', 'true');
        document.body.appendChild(dlWelcomeDeco);
      }
      if (dlWelcomeDeco.parentNode !== document.body) document.body.appendChild(dlWelcomeDeco);
      var wantClass = okDl ? 'dongli-welcome-deco' : 'welcome-deco-sen';
      if (dlWelcomeDeco.className !== wantClass) dlWelcomeDeco.className = wantClass;
      if (dlWelcomeDeco.getAttribute('data-mode') !== mode) dlWelcomeDeco.setAttribute('data-mode', mode);
      dlWelcomeDeco.style.transform = '';
      dlWelcomeDeco.style.transformOrigin = '';
      var cx = r.left + r.width / 2;
      if (mode === 'hat') {
        /* 草帽稍微歪戴：以帽檐偏右下方为轴顺时针斜一点，帽檐仍压在头顶。 */
        var hw = 104, hh = Math.round(hw * 302 / 480);
        dlWelcomeDeco.style.width = hw + 'px';
        dlWelcomeDeco.style.height = hh + 'px';
        dlWelcomeDeco.style.left = Math.round(cx - hw / 2) + 'px';
        dlWelcomeDeco.style.top = Math.round(r.top - hh + 18) + 'px';
        dlWelcomeDeco.style.transformOrigin = '50% 78%';
        dlWelcomeDeco.style.transform = 'rotate(14deg)';
      } else if (mode === 'badge') {
        /* 徽章：小圆牌别在头像右下沿，宽 30/84，圆心偏右 30/84、偏下 70/84。 */
        var bgw = Math.round(r.width * 30 / 84), bgh = Math.round(bgw * 296 / 300);
        dlWelcomeDeco.style.width = bgw + 'px';
        dlWelcomeDeco.style.height = bgh + 'px';
        dlWelcomeDeco.style.left = Math.round(cx + r.width * 30 / 84 - bgw / 2) + 'px';
        dlWelcomeDeco.style.top = Math.round(r.top + r.height * 55 / 84) + 'px';
      } else if (mode === 'basket') {
        /* 小篮：挂在头像右下侧，宽 38/84，中心偏右 29/84、顶部 49/84。 */
        var bkw = Math.round(r.width * 38 / 84), bkh = Math.round(bkw * 350 / 320);
        dlWelcomeDeco.style.width = bkw + 'px';
        dlWelcomeDeco.style.height = bkh + 'px';
        dlWelcomeDeco.style.left = Math.round(cx + r.width * 29 / 84 - bkw / 2) + 'px';
        dlWelcomeDeco.style.top = Math.round(r.top + r.height * 49 / 84) + 'px';
      } else {
        /* 微风岛两套（2026-12-18）：花冠居中对齐头像圆心；贝壳海浪托住头像底部。 */
        if (mode === 'crown') {
          /* 内孔中心 (270,245)/宽540、孔径≈0.711×宽；宽 142 时内孔≈101 刚好贴合 100px 头像。 */
          var cw = 142, chh = Math.round(cw * 509 / 540);
          dlWelcomeDeco.style.width = cw + 'px';
          dlWelcomeDeco.style.height = chh + 'px';
          dlWelcomeDeco.style.left = Math.round(cx - cw * 270 / 540) + 'px';
          dlWelcomeDeco.style.top = Math.round(r.top + r.height / 2 - cw * 245 / 540) + 'px';
        } else {
          /* 贝壳海浪：140 宽、下缘探出 21px，浪弧从两侧托住头像下缘。 */
          var sw = 140, sh = Math.round(sw * 240 / 640);
          dlWelcomeDeco.style.width = sw + 'px';
          dlWelcomeDeco.style.height = sh + 'px';
          dlWelcomeDeco.style.left = Math.round(cx - sw / 2) + 'px';
          dlWelcomeDeco.style.top = Math.round(r.bottom - sh + 21) + 'px';
        }
      }
    }

    /* ── 窗口/顶栏小按钮：改成微风岛小木珠 ────────────────────
       （2026-11-10：这几个按钮是宿主样式表后注入 + !important 的规则，
       CSS 选择器怎么堆都压不住；行内样式带 important 优先级最高，一劳永逸。
       只处理「纯图标 + 尺寸小」的按钮，带文字的不动。 */
    /* 按钮上写过哪些行内样式，切走时要原样退回去 */
    var beadSaved = [];
    var BEAD_PROPS = ['border-radius', 'corner-shape', 'clip-path', 'background-color',
                      'background-image', 'border', 'box-shadow', 'color', 'appearance'];

    function rememberBead(el) {
      if (el.__islandBeadSaved) return;
      var saved = {};
      for (var i = 0; i < BEAD_PROPS.length; i += 1) {
        saved[BEAD_PROPS[i]] = el.style.getPropertyValue(BEAD_PROPS[i]);
      }
      el.__islandBeadSaved = saved;
      beadSaved.push(el);
    }

    function restoreBeadButtons() {
      if (!beadSaved.length) return;
      for (var i = 0; i < beadSaved.length; i += 1) {
        var el = beadSaved[i];
        var saved = el.__islandBeadSaved || {};
        for (var j = 0; j < BEAD_PROPS.length; j += 1) {
          var prop = BEAD_PROPS[j];
          var value = saved[prop] || '';
          if (value) el.style.setProperty(prop, value);
          else el.style.removeProperty(prop);
        }
        try { delete el.__islandBeadSaved; } catch (e) { el.__islandBeadSaved = undefined; }
      }
      beadSaved = [];
    }

    function polishBeadButtons() {
      if (document.hidden) return 0;
      if (!isTarget()) { restoreBeadButtons(); return 0; }
      /* 东篱下是像素方角风，不套微风岛的小木珠（切回微风岛时还得把之前写过的行内样式退回去）。 */
      if (document.documentElement.getAttribute('data-theme') === 'dongli') { restoreBeadButtons(); return 0; }
      var sel = '[data-chrome-action-id],[data-titlebar-action-island="right"] > *,' +
                '[class*="_windowControlsIsland_"] > *,[class*="_tileTopBtn_"],[class*="_sdbBtn_"]';
      var els = document.querySelectorAll(sel);
      var n = 0;
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        var r = el.getBoundingClientRect();
        if (!r.width || r.width > 40 || r.height > 40) continue;
        if ((el.textContent || '').replace(/\s+/g, '').trim()) continue;
        var kids = el.querySelectorAll('button');
        var targets = [el];
        for (var k = 0; k < kids.length; k++) targets.push(kids[k]);
        for (var t = 0; t < targets.length; t++) {
          var b = targets[t];
          var br = b.getBoundingClientRect();
          if (!br.width || br.width > 44 || br.height > 44) continue;
          rememberBead(b);
          /* 2026-12-03：跟着 CSS 一起改成圆角小纸片。行内 important 比样式表高，
             如果这里还留着 50% + circle()，样式表改方了也会被它按回圆形。 */
          b.style.setProperty('border-radius', '9px', 'important');
          b.style.setProperty('corner-shape', 'none', 'important');
          b.style.setProperty('clip-path', 'none', 'important');
          b.style.setProperty('background-color', 'rgba(255,251,240,0.92)', 'important');
          b.style.setProperty('background-image', 'none', 'important');
          b.style.setProperty('border', '1px solid rgba(201,178,145,0.55)', 'important');
          b.style.setProperty('box-shadow', 'none', 'important');
          b.style.setProperty('color', '#7C6851', 'important');
          b.style.setProperty('appearance', 'none', 'important');
        }
        n++;
      }
      return n;
    }
    /* ── 标记当前是哪个页面（聊天页 / Code 页）──────────────
       2026-11-11：聊天页和 Code 页用的是**同一个 composer**（同一套 ChatTranscript），
       DOM 上没法用结构区分——两个卡片都挂在文档里，只是显示其中一个
       （用 :not(:has(card:code-chat)) 排除会把聊天页的花条也一起干掉）。
       所以脚本读取当前激活的侧栏页签，给 <html> 打标记，CSS 再按标记分流：
         .island-page-chat → 半包围繁花
         .island-page-code → 轻巧细藤
         .island-page-casual → 闲聊页（页签 id 以 casual: 开头）
       只在主窗口（有侧栏）打标记；独立小窗口（闲聊页）有自己的 feed-pill 规则，别掺进来。 */
    function markCurrentPage() {
      var root = document.documentElement;
      if (!root) return;
      if (!isTarget()) {
        root.classList.remove('island-page-code');
        root.classList.remove('island-page-chat');
        root.classList.remove('island-page-casual');
        return;
      }
      /* 独立小窗口（闲聊页）不打标记：它有自己的 feed-pill 规则 */
      if (!document.querySelector('[class*="_fpSidebarHost_"]')) {
        root.classList.remove('island-page-code');
        root.classList.remove('island-page-chat');
        root.classList.remove('island-page-casual');
        return;
      }
      /* 用侧栏页面切换条的「当前激活页签」来判断——最可靠的信号。
         踩过的坑：原来用卡片的 getBoundingClientRect 判可见性，
         但页面切走后卡片只是移出屏幕、尺寸仍非零 → 标记一直停在 Code 页，
         切回聊天页花条也不回来。 */
      var dots = document.querySelectorAll('[class*="_chalkboardPageDot_"]');
      var label = '';
      var pageId = '';
      for (var i = 0; i < dots.length; i++) {
        var cn = dots[i].getAttribute('class') || '';
        if (cn.indexOf('_chalkboardPageDotActive_') >= 0) {
          label = (dots[i].textContent || '').replace(/\s+/g, '').trim();
          pageId = dots[i].getAttribute('data-page-dot') || '';
          break;
        }
      }
      /* 闲聊页（侧栏「闲聊」那个页面）的页签 id 是 casual:<agentId>（宿主自己拼的，2026-12-20 查实），
         它既不是 Code 页也不是聊天页：单独打 island-page-casual，背景/遮罩/CSS 按它分流。 */
      var casualOn = /^casual:/i.test(pageId);
      /* 多种信号一起判（2026-12-01）：新版页签文字可能是中文，
         只认 /code/i 会漏。但兜底不能太主动——
         聊天页里 Code 那张卡片万一还在视口内，就会被误判成 Code 页。
         所以只在「页签文字根本取不到」时才用卡片可见性兜底。 */
      var codeOn = false;
      if (label) {
        codeOn = /code|代码/i.test(label);
      } else {
        var codeCard = document.querySelector('[data-card-instance-id="card:code-chat"]');
        if (codeCard) {
          var rect = codeCard.getBoundingClientRect();
          var vw = window.innerWidth || document.documentElement.clientWidth || 0;
          var vh = window.innerHeight || document.documentElement.clientHeight || 0;
          codeOn = rect.width > 0 && rect.height > 0 &&
                   rect.right > 0 && rect.left < vw && rect.bottom > 0 && rect.top < vh;
        }
      }
      root.classList.toggle('island-page-code', codeOn && !casualOn);
      root.classList.toggle('island-page-casual', casualOn);
      root.classList.toggle('island-page-chat', !codeOn && !casualOn);
    }
    window.__islandFrame.markCurrentPage = markCurrentPage;
    window.__islandFrame.polishBeadButtons = polishBeadButtons;
    window.__islandFrame.isTarget = isTarget;

    /* 跟随主题：切走就收干净，切回来再重新长出来 */
    var lastTheme = null;
    function watchTheme() {
      var now = document.documentElement.getAttribute('data-theme');
      if (now === lastTheme) return;
      lastTheme = now;
      if (isTarget()) {
        pollCss(); markCurrentPage(); ensureSkyDecor(); ensureSkyUmbrella(); polishBeadButtons();
        markSky(); ensureDongliRain(); ensureWelcomeDeco(); syncDongliBannerLift();
      } else {
        apply('');
        restoreBeadButtons();
        markCurrentPage();
        markSky(); dropDongliRain(); dropWelcomeDeco(); syncDongliBannerLift();
      }
    }
    try {
      new MutationObserver(watchTheme).observe(document.documentElement, {
        attributes: true, attributeFilter: ['data-theme']
      });
    } catch (e) { /* 老内核没有也行 */ }

    watchMarkers();

    setTimeout(function () {
      lastTheme = document.documentElement.getAttribute('data-theme');
      markCurrentPage(); pollCss(); reportDom(); ensureSkyDecor(); ensureSkyUmbrella(); polishBeadButtons(); markSky(); ensureDongliRain(); ensureWelcomeDeco(); syncDongliBannerLift();
    }, 2500);
    /* 2026-11-09：原来 CSS 每 4 秒拉一次、探针每 15 秒全量扫一次 DOM，
       作者反馈 Hana 发卡。频率降下来：10 秒 / 45 秒。
       改 CSS 不再是「4 秒后生效」，而是「10 秒内生效」，但换来安静。 */
    /* 2026-12-23：十个定时器合并成一个 1 秒心跳。
       原来天空/天气相关的四件各 3 秒各读一次计算样式，等同把同一件事做四遍；
       这里合成一拍，频率按原节奏对齐（欢迎页头像 1.5→2 秒），外观不变。 */
    var frameTick = 0;
    setInterval(function () {
      frameTick += 1;
      syncDongliBannerLift();
      if (frameTick % 2 === 0) {
        markCurrentPage();
        ensureWelcomeDeco();
      }
      if (frameTick % 3 === 0) {
        markSky();
        ensureSkyDecor();
        ensureSkyUmbrella();
        ensureDongliRain();
        polishBeadButtons();
      }
      if (frameTick % 10 === 0) pollCss();
      if (frameTick % 45 === 0) reportDom();
    }, 1000);
    window.addEventListener('resize', ensureWelcomeDeco);
    window.addEventListener('resize', syncDongliBannerLift);
    /* 2026-12-23：滚动事件原来每个都跑一遍 ensureWelcomeDeco；改成 80ms 内只跑一次。 */
    var welcomeScrollTimer = 0;
    window.addEventListener('scroll', function () {
      if (welcomeScrollTimer) return;
      welcomeScrollTimer = setTimeout(function () {
        welcomeScrollTimer = 0;
        ensureWelcomeDeco();
      }, 80);
    }, true);

    // 备用通道：小妆匣卡片整页开着时，它会把最新 CSS 推过来
    /* 小妆匣设置页点「应用」时还要让 Hana 换主题（2026-12-20）：
       设置页是 App iframe，拿的是 App surface 会话，没有本机令牌，自己调
       /api/preferences/appearance 会被 403。主窗口这边的皮肤脚本走宿主桥拿得到令牌，
       就由它代发一次 PUT；宿主写盘后广播 theme-changed，主窗口与其它窗口一起换。 */
    function applyHostTheme(theme, source, requestId) {
      function reply(result) {
        if (!source || typeof source.postMessage !== 'function') return;
        source.postMessage({
          type: 'island-host-theme-result', requestId: requestId || null,
          ok: !!result.ok, theme: result.theme || theme, error: result.error || null
        }, '*');
      }
      if (THEMES.indexOf(theme) < 0) { reply({ ok: false, error: '不认识的风格' }); return; }
      apiPut('/api/preferences/appearance', JSON.stringify({ theme: theme }))
        .then(function (response) {
          if (!response) { reply({ ok: false, error: '还没连上 Hana 服务' }); return null; }
          return response.json().catch(function () { return {}; }).then(function (body) {
            if (!response.ok || !body || body.ok !== true) { reply({ ok: false, error: (body && body.error) || ('Hana 返回 ' + response.status) }); return; }
            var current = (body.appearance && body.appearance.theme) || theme;
            if (current === theme) reply({ ok: true, theme: current });
            else reply({ ok: false, error: 'Hana 没有接受这个主题', theme: current });
          });
        })
        .catch(function (error) { reply({ ok: false, error: (error && error.message) || String(error) }); });
    }
    window.__islandFrame.applyHostTheme = applyHostTheme;

    window.addEventListener('message', function (event) {
      var data = event && event.data;
      if (!data) return;
      if (data.type === 'island-host-theme') {
        var origin = (event && event.origin) || '';
        if (!/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin)) return;
        applyHostTheme(String(data.theme || ''), event.source, data.requestId);
        return;
      }
      if (data.type !== 'island-css' || typeof data.css !== 'string') return;
      if (apply(data.css)) {
        recordDiagnostic('小妆匣 · 边框层已更新 (' + data.css.length + ' 字节)');
        window.__islandFrame.last = { ok: true, len: data.css.length, at: Date.now() };
      }
    });

    // 切回窗口时直接走已验证的服务端通道，不再发起被 CSP 拦住的 file:// 请求。
    window.addEventListener('focus', pollCss);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();



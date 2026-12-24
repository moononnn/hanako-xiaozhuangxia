// 小妆匣 · 接口层
//
// 页面地址 /api/apps/island-atelier/ui/index.html
// 挂在 /api 下的路由实际访问：/api/apps/island-atelier/ui/api/...

import path from 'node:path';
import { resolveHanaHome, APP_ROOT, localRef, readText, readServerInfo } from '../lib/paths.js';
import { createPreferencesStore, buildPreferencesCss, scopeBubbleCss, normalizeBubbleSettings, WELCOME_MODES, WELCOME_DONGSEN_MODES } from '../lib/preferences.mjs';
import { readWeatherSources, pickWeatherSource, skyKeyOf } from '../lib/weather-sources.mjs';
import { THEMES, EXTRA_STYLES, themeById } from '../lib/themes.mjs';
import { readSkinState, writeSkinState } from '../lib/skin-state.mjs';
import { runInstaller } from '../lib/exec.js';
import { report } from '../index.js';

async function readJsonBody(c) {
  if (Number(c.req.header('content-length') || 0) > 1500000) throw new Error('图片太大，请换一张较小的图片');
  const text = await c.req.text();
  if (Buffer.byteLength(text, 'utf8') > 1500000) throw new Error('图片太大，请换一张较小的图片');
  return JSON.parse(text);
}

/* 2026-12-24：只给当前主题发它自己的规则。dongli 和 dongsen 两套选择器各挂在各的
   html[data-theme="..."] 下，另一套在当前主题下永远匹配不上，留在页面上只是每次样式重算
   都要多过一遍（两套约 175/167 条）。页面皮肤脚本每 10 秒拉 CSS 时带上 ?theme=。
   没带 theme 或值不认识时原样返回，设置页预览照旧拿到全量。 */
function stripOtherThemeCss(css, theme) {
  if (theme !== 'dongli' && theme !== 'dongsen') return css;
  const other = theme === 'dongli' ? 'dongsen' : 'dongli';
  const dropMark = 'data-theme="' + other + '"';
  const keepMark = 'data-theme="' + theme + '"';
  const n = css.length;
  let i = 0, out = '';
  while (i < n) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += css.slice(i, stop);
      i = stop;
      continue;
    }
    let j = i;
    while (j < n && css[j] !== '{' && css[j] !== '}') {
      if (css.startsWith('/*', j)) {
        const end = css.indexOf('*/', j + 2);
        j = end < 0 ? n : end + 2;
        continue;
      }
      j++;
    }
    if (j >= n) { out += css.slice(i); break; }
    const prelude = css.slice(i, j);
    if (css[j] === '}') { out += prelude + '}'; i = j + 1; continue; }
    let depth = 1, k = j + 1;
    while (k < n && depth > 0) {
      if (css.startsWith('/*', k)) {
        const end = css.indexOf('*/', k + 2);
        k = end < 0 ? n : end + 2;
        continue;
      }
      const ch = css[k];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      k++;
    }
    const body = css.slice(j + 1, k - 1);
    const trimmed = prelude.trim();
    if (trimmed.startsWith('@')) {
      if (/^@(?:media|supports|layer|container)\b/i.test(trimmed)) {
        out += prelude + '{' + stripOtherThemeCss(body, theme) + '}';
      } else {
        out += prelude + '{' + body + '}';
      }
    } else if (trimmed.includes(dropMark) && !trimmed.includes(keepMark)) {
      const comments = prelude.match(/\/\*[\s\S]*?\*\//g);
      if (comments) out += comments.join('\n') + '\n';
    } else {
      out += prelude + '{' + body + '}';
    }
    i = k;
  }
  return out;
}

export default function register(app, ctx) {
  const hanaHome = resolveHanaHome(ctx?.dataDir);
  const preferences = createPreferencesStore(ctx.dataDir, { builtinDir: path.join(APP_ROOT, 'ui', 'assets', 'wallpapers') });
  let serverInfo = null;

  app.get('/api/preferences', async (c) => {
    try {
      const state = preferences.read();
      // 附带当天天气的来源与状态，设置页用来告诉用户有没有真的联动上。
      const weather = await getWeatherStatus({ refresh: true, force: true });
      const mode = ['auto', 'rain', 'snow', 'off'].includes(state.settings.sky) ? state.settings.sky : 'auto';
      return c.json({ ok: true, ...state, themes: THEMES, sky: { mode, ...weather } });
    }
    catch (error) { return c.json({ ok: false, error: '读不到外观设置：' + error.message }, 500); }
  });

  app.post('/api/preferences', async (c) => {
    try {
      const body = await readJsonBody(c);
      const result = preferences.write(body.settings, body.revision);
      // 开关同时写一份到 renderer：App 服务没跑、拿不到令牌时，头像花环和花藤也照开关走。
      await runInstaller(ctx, hanaHome, 'settings');
      return c.json({ ok: true, ...result });
    } catch (error) { return c.json({ ok: false, error: error.message }, error.status || 400); }
  });

  app.get('/api/wallpapers', (c) => {
    try { return c.json({ ok: true, wallpapers: preferences.listWallpapers() }); }
    catch (error) { return c.json({ ok: false, error: '读不到背景图库：' + error.message }, 500); }
  });

  app.post('/api/wallpapers', async (c) => {
    try {
      const body = await readJsonBody(c);
      const wallpaper = preferences.addWallpaper(body.wallpaper);
      return c.json({ ok: true, wallpaper, wallpapers: preferences.listWallpapers() });
    } catch (error) { return c.json({ ok: false, error: error.message }, 400); }
  });

  app.get('/api/wallpaper', (c) => {
    try {
      const id = new URL(c.req.url, 'http://localhost').searchParams.get('id');
      return c.body(preferences.wallpaper(id), 200, {
        'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=31536000, immutable'
      });
    } catch { return c.json({ ok: false, error: '壁纸不可用，请重新选择图片' }, 404); }
  });

  // 皮肤健康记录：只接收本机加载状态，丢弃旧窗口发来的界面采样字段。
  let domDumps = [];

  app.post('/api/dom', async (c) => {
    try {
      const payload = await readJsonBody(c);
      const diagnostics = Array.isArray(payload?.diagnostics) ? payload.diagnostics.slice(-20).map(item => ({
        at: Number(item?.at) || 0,
        level: item?.level === 'error' ? 'error' : 'info',
        message: String(item?.message || '').slice(0, 200)
      })) : [];
      domDumps.push({ at: Date.now(), payload: { at: Number(payload?.at) || 0, diagnostics } });
      if (domDumps.length > 6) domDumps.shift();
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST, GET, OPTIONS'
        }
      });
    } catch (error) {
      return c.json({ ok: false, error: error.message }, 500);
    }
  });

  app.get('/api/dom', async (c) => {
    return c.json({ count: domDumps.length, dumps: domDumps }, 200, {
      'Access-Control-Allow-Origin': '*'
    });
  });

  app.options('/api/dom', async (c) => {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'POST, GET, OPTIONS'
      }
    });
  });

  // ── 天气花带（2026-12-01，2026-12-22 起支持两个来源）──
  // 数据不去自己接天气源：拾光记和茶话会都把自己的天气状态摊出来。
  // 只要有其中一个装好、设好城市并读到天气，就取那句中文描述按关键词分雨 / 雪两档。
  // 分不出来（晴、阴、多云）就不换花带；没装或没设城市由 sky.status 告诉设置页。
  // 叠加方式：追加一段 background-image 覆盖规则，主窗口本来每 10 秒拉一次 CSS，
  // 天气一变图就跟着换，前端不用加任何 JS 轮询。
  let weatherMemo = { at: 0, data: null };

  async function getWeatherStatus({ refresh = false, force = false } = {}) {
    if (!force && weatherMemo.data && Date.now() - weatherMemo.at < 60 * 1000) return weatherMemo.data;
    const bus = ctx?.bus;
    const requestService = bus && typeof bus.request === 'function'
      ? (name, payload, options) => bus.request(name, payload, options)
      : null;
    const sources = await readWeatherSources({
      publicData: ctx?.publicData,
      requestService,
      refresh,
      timeoutMs: 4000,
    });
    const picked = pickWeatherSource(sources);
    weatherMemo = { at: Date.now(), data: picked };
    return picked;
  }

  function buildSkyCss(sky) {
    if (sky !== 'rain' && sky !== 'snow') return '';
    const file = sky === 'snow' ? 'chat-floral-top-snow.png' : 'chat-floral-top-rain.png';
    const stamp = '?island-sky=' + sky + '&v=13';
    // 两个地址都写：<link> 加载时相对样式表目录，JS 注入时相对页面。
    // --island-sky 是给皮肤脚本看的：它拿这个值决定要不要插露珠层。
    let css = '\n/* 天气：' + (sky === 'snow' ? '下雪' : '下雨') + ' */\n'
      + 'html[data-theme="dongsen"], html[data-theme="dongli"] { --island-sky: ' + sky + '; }\n'
      // 主窗口聊天页靠侧栏区分，闲聊小窗没有侧栏，用 island-frame.js 打的标记补一条。
      + 'html[data-theme="dongsen"]:not(.island-page-code) body:has([data-isl~="fpSidebarHost"]) [data-isl~="input-wrapper"]::before,\n'
      + 'html[data-theme="dongsen"].island-page-quickchat [data-isl~="input-wrapper"]::before {\n'
      + '    background-image: url("themes/' + file + stamp + '"), url("' + file + stamp + '") !important;\n'
      + '}\n'
      // 闲聊页（侧栏「闲聊」那个页面）：它的 composer 是 `_composer_`，雪天已经换成覆雪版；
      // 雨天之前没接上，这里补一条，花带与聊天页同族、按它自己的 96×19 平铺尺寸。
      + 'html[data-theme="dongsen"] [data-isl~="composer"]:has([data-isl~="tool"] > [data-isl~="toolButton"])::before {\n'
      + '    background-image: url("themes/' + file + stamp + '"), url("' + file + stamp + '") !important;\n'
      + '}\n';
    /* 聊天页两侧垂下来的花串（::after）。
       2026-12-05 作者：别单独生垂花，整套一起生成才对得上。
       所以雨天改用与顶带同源的 chat-floral-left/right-rain.png，不再拿滤镜硬调旧素材。
       2026-12-07 改切法：原来是切一段横花带旋转 90° 当垂花，出来 78x156（2:1），
       盒子只有 48px 高，底下一大截画不出来，端头还带着原图的硬切口，看着就是被刀切。
       现在从原图端头取 587x725 一块（跟 39:48 同比例）直接缩到 78x96，
       四边做 alpha 渐隐，贴边那侧不会露刀口。雪天那套还没做，暂时继续用滤镜。 */
    if (sky === 'rain') {
      css += '/* 雨天：两侧垂花换成同一套素材（与顶带同源生成） */\n'
        + 'html[data-theme="dongsen"]:not(.island-page-code) body:has([data-isl~="fpSidebarHost"]) [data-isl~="input-wrapper"]::after,\n'
        + 'html[data-theme="dongsen"].island-page-quickchat [data-isl~="input-wrapper"]::after {\n'
        + '    background-image: url("themes/chat-floral-left-rain.png?island-set=3"), url("chat-floral-left-rain.png?island-set=3"),\n'
        + '        url("themes/chat-floral-right-rain.png?island-set=3"), url("chat-floral-right-rain.png?island-set=3") !important;\n'
        // 2026-12-07：素材改成 78x96（与 soft 同比例 39:48 的二倍图），尺寸必须写成 39px 48px。
        // 原来写 39px auto，按素材原始比例算出来是 39x78，比 48px 的盒子高，底下一截画不出来，看着像被刀切。
        + '    background-size: 39px 48px, 39px 48px, 39px 48px, 39px 48px !important;\n'
        + '    background-position: left top, left top, right top, right top !important;\n'
        + '    background-repeat: no-repeat, no-repeat, no-repeat, no-repeat !important;\n'
        + '    filter: none !important;\n'
        + '}\n';
    } else {
      css += '/* 雪天：两侧垂花仍用原花条素材，靠滤镜压冷（聊天页原本就是这么做的，没动）*/\n'
        + 'html[data-theme="dongsen"]:not(.island-page-code) body:has([data-isl~="fpSidebarHost"]) [data-isl~="input-wrapper"]::after,\n'
        + 'html[data-theme="dongsen"].island-page-quickchat [data-isl~="input-wrapper"]::after {\n'
        + '    filter: saturate(.62) brightness(1.06) hue-rotate(6deg) !important;\n'
        + '}\n'
        /* 2026-12-08 的 _composer_ 规则命中的是闲聊小窗那套 composer（_composer_ 里带 _tool_ > _toolButton_），
           Code 页输入框走的是 _input-wrapper_，那条规则一直没落到 Code 页上。留着它给闲聊窗用。 */
        + '/* 雪天：闲聊窗那条 19px 细花条换成覆雪版 */\n'
        + 'html[data-theme="dongsen"] [data-isl~="composer"]:has([data-isl~="tool"] > [data-isl~="toolButton"])::before {\n'
        + '    background-image: url("themes/chat-floral-top-snow-code.png?island-set=14"), url("chat-floral-top-snow-code.png?island-set=14") !important;\n'
        + '    background-size: 96px 19px !important;\n'
        + '    background-position: center top !important;\n'
        + '    background-repeat: repeat-x !important;\n'
        + '}\n'
        /* 2026-12-17 作者：雪天的 Code 页花条还没有，照默认那条简约细藤（细藤 + 三朵雏菊）覆一层雪做一版。
           素材 code-garland-snow.png（1400×49，与 garland-wide 同比例，生图后抠底）。
           选择器跟基础规则同一套：Code 卡片本身 + .island-page-code 两种命中都兜住；整层换图，
           原来那三层雏菊背景一并不用（新图里已经带花）。 */
        + '/* 雪天：Code 页简约细藤换成覆雪版 */\n'
        + 'html[data-theme="dongsen"] [data-card-instance-id="card:code-chat"] [data-isl~="input-wrapper"][data-isl~="input-wrapper"]::before,\n'
        + 'html[data-theme="dongsen"].island-page-code body [data-isl~="input-wrapper"][data-isl~="input-wrapper"]::before {\n'
        + '    background-image: url("themes/code-garland-snow.png?island-set=15"), url("code-garland-snow.png?island-set=15") !important;\n'
        + '    background-size: 100% 21px, 100% 21px !important;\n'
        + '    background-position: center, center !important;\n'
        + '    background-repeat: no-repeat, no-repeat !important;\n'
        + '}\n';
    }
    /* Code 页：2026-12-05 作者否掉「挂水珠」和「下雨滴」，改撑一把小伞。
       位置两次改：先整个输入框左端 → 再融进花条左端 → 最后作者说左边碍事，统一放右边。
       所以伞现在坐在花条右端那段藤上，跟雏菊一个量级。
       花条宽 min(600px, 100%-24px) 且居中，伞的中心 = 中线 + 花条半宽 - 38px。 */
    if (sky === 'rain') {
      css += '/* Code 页：小雨伞坐在花条右边那段藤上，和花同一量级 */\n'
        + 'html[data-theme="dongsen"].island-page-code body [data-isl~="input-wrapper"][data-isl~="input-wrapper"]::after {\n'
        + '    content: "" !important;\n'
        + '    position: absolute;\n'
        + '    left: 50%;\n'
        + '    transform: translateX(-50%) rotate(42deg);\n'
        + '    transform-origin: 50% 88%;\n'
        + '    margin-left: calc(min(600px, 100% - 24px) / 2 - 38px);\n'
        + '    top: -30px;\n'
        + '    width: 32px;\n'
        + '    height: 32px;\n'
        + '    background-image: url("themes/code-sky-umbrella.png' + stamp + '"), url("code-sky-umbrella.png' + stamp + '") !important;\n'
        + '    background-size: contain, contain !important;\n'
        + '    background-repeat: no-repeat, no-repeat !important;\n'
        + '    background-position: center bottom, center bottom !important;\n'
        + '    pointer-events: none;\n'
        + '    z-index: 5;\n'
        + '}\n';
    }
    return css;
  }

  // 把最新的边框层 CSS 给小妆匣卡片：卡片拿到后会 postMessage 推给主窗口，
  // 主窗口收到就换上去——这是不用重开 Hana 就能改样式的通道。
  // 2026-11-30：原来拿不到宿主连接就直接 throw，整个接口 500，
  // 主窗口那份边框层跟着一起没得更新（改 CSS 看着像没生效）。
  // 现在只有「背景/开关那一段」依赖连接，拿不到就少发这一段，边框层照发。
  app.get('/api/css', async (c) => {
    try {
      const file = path.join(APP_ROOT, 'assets', 'skin', 'island-frame.css');
      let css = await readText(ctx.resources, file);
      const state = preferences.read();
      if (state.initialized) {
        // 背景/壁纸 CSS 里要写能直接加载的绝对地址（≈ 带 token 的本机接口）。
        // 2026-12-18：1.6.74 起 App 读不到 server-info.json（resources.read 与 fs 都被挡），而且网关
        // 转发给 App 路由时已经剥掉了 Authorization 头；现在由 island-frame.js / 设置页把同一串
        // token 放在请求查询串里带过来（?token=…），这里读到了就顺手缓存一份给后续设置页的 pushCss 复用。
        let origin = null, reqToken = null;
        try {
          if (!serverInfo) { try { serverInfo = await readServerInfo(ctx.resources, hanaHome); } catch { serverInfo = null; } }
          const host = c.req.header('host') || (serverInfo && Number.isInteger(serverInfo.port) ? '127.0.0.1:' + serverInfo.port : '127.0.0.1');
          const parsed = new URL(c.req.url || '/', 'http://' + host);
          origin = parsed.origin;
          reqToken = parsed.searchParams.get('token') || null;
        } catch { /* 取不到就往下回退 */ }
        if (reqToken && origin) {
          try {
            const u = new URL(origin);
            const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
            if (Number.isInteger(port) && port > 0 && port <= 65535) serverInfo = { port, token: reqToken };
          } catch { /* ignore */ }
        }
        if (!origin && serverInfo && Number.isInteger(serverInfo.port) && serverInfo.port > 0 && serverInfo.port <= 65535) origin = 'http://127.0.0.1:' + serverInfo.port;
        if (!reqToken && serverInfo && typeof serverInfo.token === 'string' && serverInfo.token) reqToken = serverInfo.token;
        if (origin && reqToken) {
          const base = origin + '/api/apps/island-atelier/';
          const tokenParam = 'token=' + encodeURIComponent(reqToken);
          const imageUrl = wallpaper => wallpaper ? base + 'routes/api/wallpaper?id=' + encodeURIComponent(wallpaper.id) + '&' + tokenParam : null;
          // 一套风格（dongsen / dongli…）的聊天页与 Code 页背景图地址；没选壁纸时用该风格自己的原始底图。
          const themeUrls = id => {
            const style = id === 'dongsen' ? state.settings : state.settings.styles && state.settings.styles[id];
            if (!style) return null;
            const theme = themeById(id);
            const fallback = theme && theme.cssOriginal ? theme.cssOriginal : base + (theme ? theme.originalAsset : 'ui/assets/wallpaper.jpg') + '?' + tokenParam;
            return { chat: imageUrl(style.wallpaper) || fallback, code: imageUrl(style.codeWallpaper) || fallback, casual: imageUrl(style.casualWallpaper) || fallback };
          };
          const extraUrls = {};
          for (const id of EXTRA_STYLES) extraUrls[id] = themeUrls(id);
          css += buildPreferencesCss(state.settings, themeUrls('dongsen'), extraUrls);
        } else {
          css += '\n/* 宿主连接还没就绪：本次只发边框层，背景与开关那段跳过 */\n';
        }
      }
      // 天气装饰：auto 跟着来源 App 读到的天气走；rain / snow 是作者在设置页手动挑的预览档，不受天气影响。
      const skyMode = ['auto', 'rain', 'snow', 'off'].includes(state.settings.sky) ? state.settings.sky : 'auto';
      const sky = skyMode === 'off' ? '' : skyMode === 'auto' ? (await getWeatherStatus()).kind : skyMode;
      css += buildSkyCss(sky);
      // 东篱下（像素田园）边框层：选择器全部挂在 html[data-theme="dongli"] 下，和微风岛互不干扰。
      try {
        css += '\n' + await readText(ctx.resources, path.join(APP_ROOT, 'assets', 'skin', 'dongli-frame.css'));
      } catch { /* 文件不在就跳过这一层 */ }
      // 微风岛主题的气泡样式（纸卡/叶饰）从 island-frame.css 拆到了 island-bubbles.css：
      // 只要还有任意一页开着气泡样式就带上；哪页关着由 scopeBubbleCss 按页排除，把气泡让给知意里挑的皮肤。
      const bubbles = normalizeBubbleSettings(state.settings.bubbles);
      if (bubbles.chat || bubbles.code || bubbles.casual) {
        try {
          css += '\n' + await readText(ctx.resources, path.join(APP_ROOT, 'assets', 'skin', 'island-bubbles.css'));
        } catch { /* 文件不在就不发气泡样式 */ }
      }
      // 东篱下 · 欢迎页大头像装饰：hat 草帽 / badge 徽章 / basket 小篮子 / off。边框层脚本读这个变量决定要不要挂装饰层。
      // 档位以 preferences.mjs 的 WELCOME_MODES 为准，别再另抄一份（之前漏了 badge/basket，存进去的新档位全被打回已撤掉的 pals）。
      const welcomeMode = WELCOME_MODES.includes(state.settings.welcome) ? state.settings.welcome : 'hat';
      css += '\n/* 欢迎页大头像装饰 */\nhtml[data-theme="dongli"] { --dl-welcome-deco: ' + welcomeMode + '; }\n';
      const welcomeDongsen = WELCOME_DONGSEN_MODES.includes(state.settings.welcomeDongsen) ? state.settings.welcomeDongsen : 'off';
      css += 'html[data-theme="dongsen"] { --island-welcome-deco: ' + welcomeDongsen + '; }\n';
      // 气泡样式按页开关：关掉的页把纸卡/装饰/调色规则整块排除，其余页照常；三页全关时等于整块剥掉。
      css = scopeBubbleCss(css, bubbles);
      // 2026-12-24：按页面当前主题发 CSS（?theme=dongli/dongsen），另一套主题的规则不占页面。
      let reqTheme = '';
      try { reqTheme = new URL(c.req.url || '/', 'http://localhost').searchParams.get('theme') || ''; } catch { /* 忽略 */ }
      css = stripOtherThemeCss(css, reqTheme);
      return c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
    } catch (error) {
      return c.json({ ok: false, error: error.message }, 500);
    }
  });

  app.get('/api/state', async (c) => {
    try {
      const check = await runInstaller(ctx, hanaHome, 'check');
      return c.json({
        ok: true,
        hanaHome,
        selfCheck: report(),
        skin: check.json || null,
        error: check.ok ? null : (check.error || check.stderr || null)
      });
    } catch (error) {
      return c.json({ ok: false, error: error.message }, 500);
    }
  });

  app.post('/api/install', async (c) => {
    try {
      const result = await runInstaller(ctx, hanaHome, 'install');
      if (!result.ok) {
        return c.json({ ok: false, error: result.error || result.stderr || '执行器失败' }, 500);
      }
      writeSkinState(ctx.dataDir, true);
      return c.json({ ok: true, result: result.json });
    } catch (error) {
      return c.json({ ok: false, error: error.message }, 500);
    }
  });

  // 皮肤的启停：关掉就是真关掉，不是藏起来
  app.get('/api/skin', async (c) => {
    try {
      const check = await runInstaller(ctx, hanaHome, 'check');
      return c.json({
        ok: true,
        enabled: readSkinState(ctx.dataDir).enabled,
        skin: check.json || null,
        selfCheck: report()
      });
    } catch (error) {
      return c.json({ ok: false, error: error.message }, 500);
    }
  });

  app.post('/api/skin', async (c) => {
    try {
      const body = await readJsonBody(c);
      const enabled = body.enabled !== false;
      const result = await runInstaller(ctx, hanaHome, enabled ? 'install' : 'remove');
      if (!result.ok) {
        return c.json({ ok: false, error: result.error || result.stderr || '执行器失败' }, 500);
      }
      writeSkinState(ctx.dataDir, enabled);
      return c.json({ ok: true, enabled, result: result.json });
    } catch (error) {
      return c.json({ ok: false, error: error.message }, 400);
    }
  });
}










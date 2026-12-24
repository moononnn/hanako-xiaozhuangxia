import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DEFAULT_PREFERENCES, validatePreferences, createPreferencesStore, buildPreferencesCss, stripBubbleCss, scopeBubbleCss, normalizeBubbleSettings } from '../lib/preferences.mjs';

const fresh = () => JSON.parse(JSON.stringify(DEFAULT_PREFERENCES));
function withStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-preferences-'));
  try { return fn(createPreferencesStore(dir), dir); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// 1×1 WebP，固定的小图片测试输入，不读本机私人壁纸。
const image = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const uploaded = () => ({ dataUrl: 'data:image/webp;base64,' + image.toString('base64'), name: 'sample.webp' });

test('旧共用设置只读迁移，两页沿用且不重写原文件', () => withStore((store,dir) => {
  const old=fresh();delete old.codeColor;delete old.codeWallpaper;old.color='#E4EFDA';old.wallpaper={id:'1'.repeat(64),name:'旧风景'};
  const file=path.join(dir,'appearance.json');const original=JSON.stringify(old);fs.writeFileSync(file,original);
  const result=store.read();assert.equal(result.settings.codeColor,old.color);assert.deepEqual(result.settings.codeWallpaper,old.wallpaper);assert.equal(fs.readFileSync(file,'utf8'),original);
}));
test('聊天和Code壁纸、颜色可独立保存并重新读取', () => withStore((store,dir) => {
  const item=store.addWallpaper(uploaded());const first=store.write({...fresh(),wallpaper:item,color:'#DCEBEE'},store.read().revision);
  assert.equal(first.settings.codeWallpaper,null);assert.equal(first.settings.codeColor,'#F5EDDC');
  const second=store.write({...first.settings,wallpaper:null,codeWallpaper:item,codeColor:'#E4EFDA'},first.revision);
  const reopened=createPreferencesStore(dir).read();assert.deepEqual(reopened,second);assert.equal(reopened.settings.wallpaper,null);assert.equal(reopened.settings.codeWallpaper.id,item.id);assert.equal(reopened.settings.color,'#DCEBEE');
  const third=store.write({...second.settings,wallpaper:item},second.revision);const restored=store.write({...third.settings,codeWallpaper:null},third.revision);assert.equal(restored.settings.wallpaper.id,item.id);assert.equal(restored.settings.codeWallpaper,null);
}));
test('旧窗口省略Code字段时不覆盖已保存的Code布置', () => withStore((store) => {
  const item=store.addWallpaper(uploaded());const first=store.write({...fresh(),codeWallpaper:item,codeColor:'#E4EFDA'},store.read().revision);
  const old={...first.settings,color:'#DCEBEE'};delete old.codeWallpaper;delete old.codeColor;
  const result=store.write(old,first.revision);assert.equal(result.settings.codeWallpaper.id,item.id);assert.equal(result.settings.codeColor,'#E4EFDA');
}));
test('Code非法图片或颜色失败不动两页设置', () => withStore((store) => {
  const before=store.read();for(const patch of [{codeColor:'red'},{codeWallpaper:{id:'../private'}},{codeWallpaper:{id:'0'.repeat(64)}}])assert.throws(()=>store.write({...before.settings,...patch},before.revision));assert.deepEqual(store.read(),before);
}));
test('仅Code使用的旧上传缺旁注仍保留名字', () => withStore((store,dir) => {
  const item=store.addWallpaper(uploaded());store.write({...fresh(),codeWallpaper:item},store.read().revision);fs.unlinkSync(path.join(dir,'wallpapers',item.id+'.json'));assert.equal(store.listWallpapers()[0].name,'sample.webp');
}));
test('两页画布和侧栏各用自己的图片与颜色', () => {
  const css=buildPreferencesCss({...fresh(),color:'#DCEBEE',codeColor:'#E4EFDA'},{chat:'http://localhost/chat.webp',code:'http://localhost/code.webp'});
  assert.match(css,/rgba\(220,235,238,0\.62\).*chat\.webp/);assert.match(css,/island-page-code[^\n]+rgba\(228,239,218,0\.62\).*code\.webp/);assert.match(css,/island-page-code \[data-isl~="fpSidebarHost"\][^\n]+code\.webp/);
});

test('保留两类花饰、聊天与 Code 浓淡独立', () => {
  const input = fresh(); input.opacities.code = .85;
  const output = validatePreferences(input).settings;
  assert.equal(output.opacities.chat, .62); assert.equal(output.opacities.code, .85);
  assert.equal(output.avatars, true); assert.equal(output.garland, true);
  assert.equal(Object.hasOwn(output, 'petals'), false);
});
test('无效颜色、浓淡、开关不静默替换为默认值', () => {
  for (const patch of [{color:'red'},{color:'#fff;}'},{opacities:{chat:NaN,code:.2}},{opacities:{chat:1.1,code:.2}},{avatars:'false'},{garland:null}]) assert.throws(() => validatePreferences({...fresh(),...patch}));
});
test('首次读取不落盘、不覆盖旧窗口原有遮罩', () => withStore((store, dir) => {
  const state=store.read(); assert.equal(state.initialized,false); assert.deepEqual(state.settings,fresh()); assert.deepEqual(fs.readdirSync(dir),[]);
}));
test('设置原子保存后，新实例能取回；不保存数据 URL 到配置', () => withStore((store, dir) => {
  const input=fresh();input.color='#dcebee';input.opacities={chat:.15,code:.85};input.garland=false;
  const saved=store.write(input,store.read().revision);
  const reopened=createPreferencesStore(dir).read();assert.equal(reopened.initialized,true);assert.equal(reopened.revision,saved.revision);assert.equal(reopened.settings.color,'#DCEBEE');assert.equal(reopened.settings.garland,false);assert.deepEqual(reopened.settings.opacities,{chat:.15,code:.85,casual:.62});assert.equal(fs.readdirSync(dir).some(x=>x.endsWith('.tmp')),false);
}));
test('并发旧版本保存拒绝，不覆盖另一处新设置', () => withStore(store => {
  const old=store.read();store.write({...fresh(),color:'#DCEBEE'},old.revision);
  assert.throws(()=>store.write(fresh(),old.revision),error=>error.status===409);assert.equal(store.read().settings.color,'#DCEBEE');
}));
test('损坏配置明确报错，不回写默认值', () => withStore((store,dir) => {
  fs.writeFileSync(path.join(dir,'appearance.json'),'bad json');assert.throws(()=>store.read());assert.equal(fs.readFileSync(path.join(dir,'appearance.json'),'utf8'),'bad json');
}));
test('上传只进入数据目录；恢复原图保留旧上传文件', () => withStore((store,dir) => {
  const first=store.write({...fresh(),wallpaper:uploaded()},store.read().revision);
  const id=first.settings.wallpaper.id;assert.match(id,/^[a-f0-9]{64}$/);assert.deepEqual(store.wallpaper(id),image);
  assert.equal(fs.readFileSync(path.join(dir,'appearance.json'),'utf8').includes('base64'),false);
  const next=store.write({...first.settings,wallpaper:null},first.revision);assert.equal(next.settings.wallpaper,null);assert.equal(fs.existsSync(path.join(dir,'wallpapers',id+'.webp')),true);assert.deepEqual(store.wallpaper(id),image);assert.equal(store.listWallpapers()[0].id,id);
  const chosen=store.write({...next.settings,wallpaper:{id}},next.revision);assert.equal(chosen.settings.wallpaper.id,id);
}));
test('收藏独立于应用，重新打开能看到且不改变设置修订号', () => withStore((store,dir) => {
  const before=store.read();const item=store.addWallpaper(uploaded());
  assert.deepEqual(store.read(),before);assert.equal(fs.existsSync(path.join(dir,'appearance.json')),false);
  const reopened=createPreferencesStore(dir);assert.equal(reopened.listWallpapers()[0].name,'sample.webp');assert.deepEqual(reopened.wallpaper(item.id),image);
}));
test('相同图片重复收藏只留一张，保留第一次的名字', () => withStore((store,dir) => {
  const one=store.addWallpaper(uploaded());const two=store.addWallpaper({...uploaded(),name:'other.webp'});
  assert.deepEqual(one,two);assert.equal(store.listWallpapers().length,1);assert.equal(fs.readdirSync(path.join(dir,'wallpapers')).length,2);
}));
test('历史上传没有旁注也能找回，坏旁注不被覆盖', () => withStore((store,dir) => {
  const saved=store.write({...fresh(),wallpaper:uploaded()},store.read().revision);const id=saved.settings.wallpaper.id;
  const metadata=path.join(dir,'wallpapers',id+'.json');fs.unlinkSync(metadata);
  assert.equal(store.listWallpapers()[0].name,'sample.webp');fs.writeFileSync(metadata,'broken');
  assert.equal(store.listWallpapers()[0].name,'sample.webp');assert.equal(fs.readFileSync(metadata,'utf8'),'broken');assert.deepEqual(store.wallpaper(id),image);
}));
test('内置图片能读取与选择，引用只能来自已知图库且名字由服务端确定', () => withStore((unused,dir) => {
  const id=createHash('sha256').update(image).digest('hex');const builtinDir=path.join(dir,'builtin');fs.mkdirSync(builtinDir);
  fs.writeFileSync(path.join(builtinDir,'catalog.json'),JSON.stringify([{id,name:'内置小岛'}]));fs.writeFileSync(path.join(builtinDir,id+'.webp'),image);
  const store=createPreferencesStore(dir,{builtinDir});assert.equal(store.listWallpapers()[0].source,'builtin');assert.deepEqual(store.wallpaper(id),image);
  const saved=store.write({...fresh(),wallpaper:{id,name:'外来的名字'}},store.read().revision);assert.equal(saved.settings.wallpaper.name,'内置小岛');
  assert.throws(()=>store.write({...saved.settings,wallpaper:{id:'0'.repeat(64)}},saved.revision));assert.throws(()=>store.wallpaper('../private'));
}));
test('坏收藏输入不修改当前设置或创建图库文件', () => withStore((store,dir) => {
  const before=store.read();assert.throws(()=>store.addWallpaper({dataUrl:'data:image/webp;base64,bad'}));assert.deepEqual(store.read(),before);assert.deepEqual(fs.readdirSync(dir),[]);
}));
test('内置清单的路径和重复编号被拒绝', () => withStore((unused,dir) => {
  const builtinDir=path.join(dir,'builtin');fs.mkdirSync(builtinDir);
  fs.writeFileSync(path.join(builtinDir,'catalog.json'),JSON.stringify([{id:'../private',name:'bad'}]));assert.throws(()=>createPreferencesStore(dir,{builtinDir}));
  const item={id:'0'.repeat(64),name:'duplicate'};fs.writeFileSync(path.join(builtinDir,'catalog.json'),JSON.stringify([item,item]));assert.throws(()=>createPreferencesStore(dir,{builtinDir}));
}));

test('不接受伪造图片、越界尺寸、路径或未知壁纸引用', () => {
  for(const value of [{id:'../../x'}, {dataUrl:'data:image/svg+xml;base64,PHN2Zz4='}, {dataUrl:'data:image/webp;base64,aGVsbG8='}])assert.throws(()=>validatePreferences({...fresh(),wallpaper:value}));
  const huge=Buffer.from(image);huge.writeUInt16LE(16000,26);assert.throws(()=>validatePreferences({...fresh(),wallpaper:{dataUrl:'data:image/webp;base64,'+huge.toString('base64')}}));
});
test('已保存壁纸可以保留引用，不能随便换成其他哈希', () => withStore(store => {
  const saved=store.write({...fresh(),wallpaper:uploaded()},store.read().revision);
  const next=store.write({...saved.settings,avatars:false},saved.revision);assert.deepEqual(next.settings.wallpaper,saved.settings.wallpaper);
  assert.throws(()=>store.write({...next.settings,wallpaper:{id:'0'.repeat(64)}},next.revision));
}));
test('旧遮罩迁移保留颜色、沿用旧页面的最近档位规则，坏数据不导入', () => {
  const html=fs.readFileSync(new URL('../ui/index.html',import.meta.url),'utf8');
  const source=html.match(/function readLegacy\(settings\)\{[^\n]+\}/)[0];
  const levels=[{value:.15},{value:.4},{value:.62},{value:.85}];
  function migrate(raw){return new Function('localStorage','copy','LEVELS',source+';return readLegacy;')({getItem:()=>raw},value=>JSON.parse(JSON.stringify(value)),levels)(fresh());}
  const result=migrate(JSON.stringify({color:'#dcebee',opacity:.04}));
  assert.equal(result.color,'#DCEBEE');assert.equal(result.casualColor,'#DCEBEE');assert.deepEqual(result.opacities,{chat:.15,code:.15,casual:.15});
  assert.equal(migrate('broken'),null);assert.equal(migrate(null),null);
});

test('UI 图片与预览素材均走鉴权读取，退出释放且不破坏返回缓存', () => {
  const html=fs.readFileSync(new URL('../ui/index.html',import.meta.url),'utf8');
  assert.equal(/<img[^>]+src="assets\//.test(html),false);
  assert.equal(/url\(['"]?assets\//.test(html),false);
  assert.ok(html.includes("request(appBase()+'ui/assets/'+name)"));
  assert.ok(html.includes('X-Hana-App-Surface-Session'));
  assert.ok(html.includes('if(event.persisted)return;'));
  assert.ok(html.includes('assetBlobUrls.forEach'));
});

test('样式按真实 Code 标记分浓淡，开关移除装饰且不改发送状态', () => {
  const css=buildPreferencesCss({...fresh(),avatars:false,garland:false,opacities:{chat:.15,code:.85}},'http://127.0.0.1/example.webp');
  assert.ok(css.includes('.island-page-code [data-chalkboard-root="true"]::before'));assert.ok(css.includes(':not(:has([data-chalkboard-root="true"]))::before'));assert.ok(css.includes('data-isl~="fpSidebarHost"'));assert.ok(css.includes(',0.15)'));assert.ok(css.includes(',0.85)'));assert.equal(css.includes('--island-petals-count'),false);assert.equal(css.includes('prefers-reduced-motion'),false);assert.ok(css.includes('data-isl~="avatarRow"'));assert.ok(css.includes('data-isl~="input-wrapper"'));assert.equal(css.includes('data-isl~="send-btn"'),false);
});

test('天气装饰只认四个选项，旧配置与旧窗口都不被改回默认', () => withStore((store, dir) => {
  const file = path.join(dir, 'appearance.json');
  // 旧配置没有 sky：读出来是 auto，且不动原文件
  fs.mkdirSync(dir, { recursive: true });
  const legacy = fresh(); delete legacy.sky;
  fs.writeFileSync(file, JSON.stringify(legacy));
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(store.read().settings.sky, 'auto');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  // 存下雪天预览、再收到旧窗口不带 sky 的提交，仍保留下雪
  const saved = store.write({ ...store.read().settings, sky: 'snow' }, store.read().revision);
  assert.equal(saved.settings.sky, 'snow');
  const fromOldWindow = { ...saved.settings }; delete fromOldWindow.sky;
  assert.equal(store.write(fromOldWindow, saved.revision).settings.sky, 'snow');
  // 非法值不静默替换，直接拒
  for (const bad of ['rainy', '', null, 1, 'AUTO']) assert.throws(() => validatePreferences({ ...fresh(), sky: bad }));
}));

test('东篱下的壁纸、颜色与浓淡可独立保存，旧窗口不带 styles 时保留', () => withStore((store, dir) => {
  const base = fresh();
  const first = store.write({ ...base, styles: { dongli: { ...base.styles.dongli, color: '#dcebee', opacities: { chat: .3, code: .5 } } } }, store.read().revision);
  assert.equal(first.settings.styles.dongli.color, '#DCEBEE');
  assert.equal(first.settings.styles.dongli.opacities.chat, .3);
  const old = { ...first.settings }; delete old.styles;
  const second = store.write({ ...old, garland: false }, first.revision);
  assert.equal(second.settings.styles.dongli.color, '#DCEBEE');
  assert.equal(second.settings.garland, false);
  assert.throws(() => store.write({ ...second.settings, styles: { dongli: { ...second.settings.styles.dongli, color: 'red' } } }, second.revision));
  assert.throws(() => store.write({ ...second.settings, styles: { nope: {} } }, second.revision));
  assert.throws(() => store.write({ ...second.settings, styles: { dongli: null } }, second.revision));
}));
test('东篱下自己的壁纸上传会保存，两个主题互不覆盖', () => withStore((store, dir) => {
  const item = store.addWallpaper(uploaded());
  const base = fresh();
  const saved = store.write({ ...base, styles: { dongli: { ...base.styles.dongli, wallpaper: item } } }, store.read().revision);
  assert.equal(saved.settings.styles.dongli.wallpaper.id, item.id);
  assert.equal(saved.settings.wallpaper, null);
  assert.deepEqual(store.wallpaper(item.id), image);
}));
test('东篱下样式按两页输出 CSS 变量，不动其他主题选择器', () => {
  const s = fresh(); s.styles.dongli.color = '#DCEBEE'; s.styles.dongli.codeColor = '#E4EFDA'; s.styles.dongli.opacities = { chat: .3, code: .8 };
  const css = buildPreferencesCss(s, { chat: 'http://x/c.webp', code: 'http://x/k.webp' }, { dongli: { chat: 'http://x/dc.webp', code: 'http://x/dk.webp' } });
  assert.match(css, /html\[data-theme="dongli"\]\{--dl-chat-wallpaper:url\("http:\/\/x\/dc\.webp"\);--dl-code-wallpaper:url\("http:\/\/x\/dk\.webp"\)/);
  assert.match(css, /--dl-chat-veil:rgba\(220,235,238,0\.3\)/);
  assert.match(css, /--dl-code-veil:rgba\(228,239,218,0\.8\)/);
  assert.match(css, /html\[data-theme="dongli"\]\.island-page-code\{--dl-wall:var\(--dl-code-wallpaper\)/);
});

test('微风岛欢迎页头像装饰只认三档位，撤掉的小岛迁到关掉，旧窗口不带时保留', () => {
  const base = fresh();
  for (const ok of ['crown', 'shell', 'off']) assert.equal(validatePreferences({ ...base, welcomeDongsen: ok }).settings.welcomeDongsen, ok);
  for (const bad of ['pals', 'hat', '', null, 1]) assert.throws(() => validatePreferences({ ...base, welcomeDongsen: bad }));
  assert.equal(base.welcomeDongsen, 'off');
  assert.equal(validatePreferences({ ...base, welcomeDongsen: 'island' }).settings.welcomeDongsen, 'off');
  const saved = validatePreferences({ ...base, welcomeDongsen: 'shell' }).settings;
  const old = { ...saved }; delete old.welcomeDongsen;
  assert.equal(validatePreferences(old, saved).settings.welcomeDongsen, 'shell');
});

test('东篱下欢迎页头像装饰认四档，已撤掉的小动物/麦穗/领巾/向日葵迁到草帽', () => {
  const base = fresh();
  for (const ok of ['hat', 'badge', 'basket', 'off']) assert.equal(validatePreferences({ ...base, welcome: ok }).settings.welcome, ok);
  for (const bad of ['island', 'cow', '', null, 1]) assert.throws(() => validatePreferences({ ...base, welcome: bad }));
  assert.equal(base.welcome, 'hat');
  for (const old of ['pals', 'wheat', 'scarf', 'sunflower']) assert.equal(validatePreferences({ ...base, welcome: old }).settings.welcome, 'hat');
  const saved = validatePreferences({ ...base, welcome: 'off' }).settings;
  const old = { ...saved }; delete old.welcome;
  assert.equal(validatePreferences(old, saved).settings.welcome, 'off');
});

test('设置页记住最近查看的风格：东篱下保存后重开仍是东篱下，旧窗口不带时保留上次', () => withStore((store, dir) => {
  const base = fresh();
  assert.equal(base.activeTheme, 'dongsen');
  const saved = store.write({ ...base, activeTheme: 'dongli' }, store.read().revision);
  assert.equal(saved.settings.activeTheme, 'dongli');
  assert.equal(createPreferencesStore(dir).read().settings.activeTheme, 'dongli');
  const old = { ...saved.settings }; delete old.activeTheme;
  assert.equal(store.write(old, saved.revision).settings.activeTheme, 'dongli');
  for (const bad of ['nope', '', null, 1]) assert.throws(() => validatePreferences({ ...base, activeTheme: bad }));
}));

test('旧配置没记风格：读出来是微风岛，不重写原文件', () => withStore((store, dir) => {
  fs.mkdirSync(dir, { recursive: true });
  const legacy = fresh(); delete legacy.activeTheme;
  const file = path.join(dir, 'appearance.json'); fs.writeFileSync(file, JSON.stringify(legacy));
  const before = fs.readFileSync(file, 'utf8');
  assert.equal(store.read().settings.activeTheme, 'dongsen');
  assert.equal(fs.readFileSync(file, 'utf8'), before);
}));

test('/api/css 把东篱下欢迎页新档位原样下发（徽章/小篮子不再被打回 pals）', async () => {
  const { default: register } = await import('../routes/api.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-css-route-'));
  try {
    const store = createPreferencesStore(dir);
    store.write({ ...fresh(), welcome: 'basket', welcomeDongsen: 'shell' }, store.read().revision);
    const routes = {};
    register({
      get: (p, h) => { routes['GET ' + p] = h; },
      post: (p, h) => { routes['POST ' + p] = h; },
      options: (p, h) => { routes['OPTIONS ' + p] = h; }
    }, {
      dataDir: dir,
      resources: { read: async (ref) => fs.readFileSync(typeof ref === 'string' ? ref : ref.path) }
    });
    const c = {
      req: { header: () => '127.0.0.1:14500', url: 'http://127.0.0.1:14500/api/css' },
      body: (css, status, headers) => ({ css, status, headers }),
      json: (data, status) => ({ data, status })
    };
    const result = await routes['GET /api/css'](c);
    assert.equal(result.status, 200);
    assert.ok(result.css.includes('html[data-theme="dongli"] { --dl-welcome-deco: basket; }'));
    assert.ok(result.css.includes('html[data-theme="dongsen"] { --island-welcome-deco: shell; }'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('设置页点应用时让 Hana 换主题：有令牌直连宿主接口，没令牌或失败就请主窗口皮肤脚本代发', async () => {
  const html = fs.readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
  const ask = html.match(/function askHostTheme\(id\)\{[\s\S]*?\n\}\n/)[0];
  const push = html.match(/function pushHostTheme\(id,fetchImpl\)\{[^\n]+\}/)[0];
  const listeners = new Set();
  const posted = [];
  const make = (auth, host) => {
    const win = host ? {
      addEventListener: (t, fn) => { if (t === 'message') listeners.add(fn); },
      removeEventListener: (t, fn) => listeners.delete(fn),
      parent: { postMessage: (msg) => { posted.push(msg); if (host.reply) host.reply(msg, listeners); } }
    } : undefined;
    return new Function('auth', 'window', 'setTimeout', 'clearTimeout', ask + push + ';return pushHostTheme;')(auth, win, setTimeout, clearTimeout);
  };
  const calls = [];
  const fake = (result) => async (url, init) => { calls.push({ url, init }); return result; };
  const ok = { ok: true, status: 200, json: async () => ({ ok: true, appearance: { theme: 'dongli' } }) };
  assert.deepEqual(await make({ token: 'tok-9' })('dongli', fake(ok)), { applied: true, theme: 'dongli' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/preferences/appearance');
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer tok-9');
  assert.equal(calls[0].init.body, JSON.stringify({ theme: 'dongli' }));
  // 没令牌（App iframe 常态）：不发直连，请主窗口皮肤脚本代发
  const replyOk = (msg, ls) => { for (const fn of [...ls]) fn({ data: { type: 'island-host-theme-result', requestId: msg.requestId, ok: true, theme: msg.theme } }); };
  assert.deepEqual(await make({ token: '' }, { reply: replyOk })('dongli', fake(ok)), { applied: true, theme: 'dongli' });
  assert.equal(calls.length, 1);
  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, 'island-host-theme');
  assert.equal(posted[0].theme, 'dongli');
  // 主窗口拒绝时把原因带回来，不抛
  const replyNo = (msg, ls) => { for (const fn of [...ls]) fn({ data: { type: 'island-host-theme-result', requestId: msg.requestId, ok: false, error: '不认识的风格' } }); };
  assert.deepEqual(await make({ token: '' }, { reply: replyNo })('nope', fake(ok)), { applied: false, error: '不认识的风格' });
  // 直连 401 也退回代发
  const denied = { ok: false, status: 401, json: async () => ({ error: 'unauthorized' }) };
  assert.deepEqual(await make({ token: 'x' }, { reply: replyOk })('dongli', fake(denied)), { applied: true, theme: 'dongli' });
  // 没有主窗口也没有令牌：报错不抛
  assert.deepEqual(await make({ token: '' })('dongli', fake(ok)), { applied: false, error: '主界面没有回应' });
  // 主窗口皮肤脚本里要真能接这个请求
  const frame = fs.readFileSync(new URL('../assets/skin/island-frame.js', import.meta.url), 'utf8');
  assert.ok(frame.includes("data.type === 'island-host-theme'"));
  assert.ok(frame.includes('/api/preferences/appearance'));
  assert.ok(frame.includes('island-host-theme-result'));
});


test('气泡样式开关：默认三页都开、旧布尔值迁移、按页继承、非法值拒收', () => {
  assert.deepEqual(fresh().bubbles, { chat: true, code: true, casual: true });
  assert.deepEqual(validatePreferences({ ...fresh(), bubbles: false }).settings.bubbles, { chat: false, code: false, casual: false });
  assert.deepEqual(validatePreferences({ ...fresh(), bubbles: { casual: false } }).settings.bubbles, { chat: true, code: true, casual: false });
  const legacy = fresh(); delete legacy.bubbles;
  assert.deepEqual(validatePreferences(legacy).settings.bubbles, { chat: true, code: true, casual: true });
  assert.deepEqual(validatePreferences({ ...legacy }, { ...fresh(), bubbles: false }).settings.bubbles, { chat: false, code: false, casual: false });
  assert.deepEqual(validatePreferences({ ...fresh(), bubbles: { code: false } }, { ...fresh(), bubbles: { chat: true, code: true, casual: false } }).settings.bubbles, { chat: true, code: false, casual: false });
  assert.deepEqual(normalizeBubbleSettings(true), { chat: true, code: true, casual: true });
  for (const bad of ['off', 0, null, [], { chat: 'off' }, { other: true }]) assert.throws(() => validatePreferences({ ...fresh(), bubbles: bad }));
});

test('关掉气泡样式时：微风岛气泡已拆到 island-bubbles.css，stripBubbleCss 能剥掉东篱下/微风岛的气泡规则；按页关只用 scopeBubbleCss 排除对应页', () => {
  const read = (f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const frame = read('assets/skin/island-frame.css');
  assert.doesNotMatch(frame, /_messageUser_|_messageAssistant_|data-isl~="message(?:User|Assistant)"|md-content\b/);
  const islandBubbles = read('assets/skin/island-bubbles.css');
  assert.match(islandBubbles, /data-isl~="messageUser"/);
  assert.doesNotMatch(stripBubbleCss(islandBubbles), /_messageUser_|_messageAssistant_|data-isl~="message(?:User|Assistant)"|md-content\b/);
  const dongli = read('assets/skin/dongli-frame.css');
  assert.match(dongli, /data-isl~="messageUser"/);
  const out = stripBubbleCss(dongli);
  assert.doesNotMatch(out, /_messageUser_|_messageAssistant_|data-isl~="message(?:User|Assistant)"|md-content\b/);
  assert.ok(out.length > dongli.length * 0.85);
  assert.equal((out.match(/\{/g) || []).length, (out.match(/\}/g) || []).length);
  // 三页全开不动；只关闲聊给闲聊页（和小窗）加排除；三页全关等同 stripBubbleCss
  assert.equal(scopeBubbleCss(dongli, { chat: true, code: true, casual: true }), dongli);
  const noCasual = scopeBubbleCss(dongli, { chat: true, code: true, casual: false });
  assert.ok(noCasual.includes('html[data-theme="dongli"]:not(.island-page-casual):not(.island-page-quickchat) [data-isl~="messageUser"]'));
  assert.ok(noCasual.includes('html[data-theme="dongli"]:not(.island-page-casual):not(.island-page-quickchat)[data-sky="rain"] [data-isl~="messageAssistant"] .md-content'));
  assert.equal((noCasual.match(/\{/g) || []).length, (noCasual.match(/\}/g) || []).length);
  const chatOnly = scopeBubbleCss(islandBubbles, { chat: true, code: false, casual: false });
  assert.ok(chatOnly.includes('html[data-theme="dongsen"]:not(.island-page-code):not(.island-page-casual):not(.island-page-quickchat) [data-isl~="messageUser"]'));
  assert.ok(chatOnly.includes('html[data-theme="dongsen"]:not(.island-page-code):not(.island-page-casual):not(.island-page-quickchat).island-page-code'));
  assert.equal(scopeBubbleCss(dongli, false), stripBubbleCss(dongli));
  assert.equal(scopeBubbleCss(islandBubbles, { chat: false, code: false, casual: false }), stripBubbleCss(islandBubbles));
});

test('设置页预览跟着天气档位换素材：雨天/雪天预览图随包且与皮肤素材同源', () => {
  const html = fs.readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
  const pairs = [
    ['preview-garland-rain.png', 'chat-floral-top-rain.png'],
    ['preview-garland-snow.png', 'chat-floral-top-snow.png'],
    ['preview-dongli-farm-rain.png', 'dongli-farm-scene-rain.png'],
    ['preview-dongli-farm-snow.png', 'dongli-farm-scene-snow.png'],
    ['preview-dongli-garland-rain.png', 'dongli-garland-rain.png'],
    ['preview-dongli-garland-snow.png', 'dongli-garland-snow.png'],
  ];
  for (const [ui, skin] of pairs) {
    const a = fs.readFileSync(new URL('../ui/assets/' + ui, import.meta.url));
    const b = fs.readFileSync(new URL('../assets/skin/' + skin, import.meta.url));
    assert.deepEqual(a, b, ui);
    assert.ok(html.includes("'" + ui + "'"), 'loadAssets 未加载 ' + ui);
  }
  assert.ok(html.includes("classList.toggle('sky-rain'"));
  assert.ok(html.includes("classList.toggle('sky-snow'"));
  assert.ok(html.includes('.preview.theme-dongli.is-code.sky-rain'));
});

test('闲聊页的壁纸、颜色、浓淡可独立保存，旧窗口不带时沿用上次或跟聊天页走', () => withStore((store) => {
  const item = store.addWallpaper(uploaded());
  const first = store.write({ ...fresh(), casualWallpaper: item, casualColor: '#DCEBEE', opacities: { chat: .15, code: .4, casual: .85 } }, store.read().revision);
  assert.equal(first.settings.casualWallpaper.id, item.id);
  assert.equal(first.settings.casualColor, '#DCEBEE');
  assert.equal(first.settings.opacities.casual, .85);
  assert.equal(first.settings.wallpaper, null);
  // 旧窗口不带闲聊页字段：保留上次的
  const old = { ...first.settings, garland: false };
  delete old.casualWallpaper; delete old.casualColor; old.opacities = { chat: .4, code: .4 };
  const second = store.write(old, first.revision);
  assert.equal(second.settings.casualWallpaper.id, item.id);
  assert.equal(second.settings.casualColor, '#DCEBEE');
  assert.equal(second.settings.opacities.casual, .85);
  assert.equal(second.settings.garland, false);
  // 非法值直接拒
  for (const patch of [{ casualColor: 'red' }, { opacities: { chat: .5, code: .5, casual: 2 } }, { casualWallpaper: { id: '../x' } }]) assert.throws(() => store.write({ ...second.settings, ...patch }, second.revision));
  // 旧配置没有闲聊页字段：跟聊天页走，外观不变
  const legacy = fresh(); delete legacy.casualColor; delete legacy.casualWallpaper; delete legacy.opacities.casual; legacy.color = '#E4EFDA'; legacy.opacities.chat = .4;
  const migrated = validatePreferences(legacy, legacy).settings;
  assert.equal(migrated.casualColor, '#E4EFDA'); assert.equal(migrated.casualWallpaper, null); assert.equal(migrated.opacities.casual, .4);
}));

test('闲聊页背景与侧栏单独走 casual 变量，两个主题都认', () => {
  const s = fresh(); s.casualColor = '#DCEBEE'; s.opacities = { chat: .62, code: .62, casual: .3 };
  s.styles.dongli.casualColor = '#E4EFDA'; s.styles.dongli.opacities = { chat: .78, code: .78, casual: .5 };
  const css = buildPreferencesCss(s, { chat: 'http://x/c.webp', code: 'http://x/k.webp', casual: 'http://x/q.webp' }, { dongli: { chat: 'http://x/dc.webp', code: 'http://x/dk.webp', casual: 'http://x/dq.webp' } });
  assert.match(css, /island-page-casual[^\n]+rgba\(220,235,238,0\.3\)[^\n]+q\.webp/);
  assert.match(css, /island-page-quickchat[^\n]+rgba\(220,235,238,0\.3\)/);
  assert.match(css, /island-page-casual \[data-isl~="fpSidebarHost"\][^\n]+q\.webp/);
  assert.match(css, /--dl-casual-wallpaper:url\("http:\/\/x\/dq\.webp"\)/);
  assert.match(css, /--dl-casual-veil:rgba\(228,239,218,0\.5\)/);
  assert.match(css, /html\[data-theme="dongli"\]\.island-page-casual,html\[data-theme="dongli"\]\.island-page-quickchat\{--dl-wall:var\(--dl-casual-wallpaper\)/);
});

test('微风岛雨天把闲聊页 composer 的花带也换成雨版', async () => {
  const { default: register } = await import('../routes/api.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-css-rain-'));
  try {
    const store = createPreferencesStore(dir);
    store.write({ ...fresh(), sky: 'rain' }, store.read().revision);
    const routes = {};
    register({
      get: (p, h) => { routes['GET ' + p] = h; },
      post: (p, h) => { routes['POST ' + p] = h; },
      options: (p, h) => { routes['OPTIONS ' + p] = h; }
    }, {
      dataDir: dir,
      resources: { read: async (ref) => fs.readFileSync(typeof ref === 'string' ? ref : ref.path) }
    });
    const c = {
      req: { header: () => '127.0.0.1:14500', url: 'http://127.0.0.1:14500/api/css' },
      body: (css, status, headers) => ({ css, status, headers }),
      json: (data, status) => ({ data, status })
    };
    const result = await routes['GET /api/css'](c);
    assert.equal(result.status, 200);
    assert.match(result.css, /data-isl~="composer"[^\n]*data-isl~="toolButton"[^\n]*::before \{\s*background-image: url\("themes\/chat-floral-top-rain\.png/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('设置页三种页面（聊天/Code/闲聊）都能切，预览按页面与天气换素材', () => {
  const html = fs.readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
  for (const p of ['chat', 'code', 'casual']) assert.ok(html.includes('data-page="' + p + '"'), p);
  for (const asset of ['preview-garland-chat.png', 'preview-garland-casual-snow.png', 'preview-code-garland-snow.png', 'preview-code-umbrella.png', 'preview-dongli-mailbox.png', 'preview-dongli-mailbox-rain.png', 'preview-dongli-mailbox-snow.png']) {
    assert.ok(fs.existsSync(new URL('../ui/assets/' + asset, import.meta.url)), asset);
  }
  assert.ok(html.includes('.preview.theme-dongli.is-casual'));
  assert.ok(html.includes("classList.toggle('is-casual'"));
  const frame = fs.readFileSync(new URL('../assets/skin/island-frame.js', import.meta.url), 'utf8');
  assert.ok(frame.includes('data-page-dot'));
  assert.ok(frame.includes('island-page-casual'));
});

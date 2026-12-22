const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const source = read('assets/skin/island-frame.js');
function chunk(name, end) {
  const start = source.indexOf('    function ' + name + '(');
  const finish = source.indexOf(end, start);
  assert.ok(start >= 0 && finish > start, name);
  return source.slice(start, finish);
}
test('hidden windows skip flower and bead DOM/style reads', () => {
  const unexpected = () => { throw Error('hidden window accessed DOM/style'); };
  const c = vm.createContext({ document: { hidden: true, querySelector: unexpected, querySelectorAll: unexpected }, getComputedStyle: unexpected });
  vm.runInContext(chunk('ensureSkyDecor', '    /* ── 窗口') + chunk('polishBeadButtons', '    /* ── 标记'), c);
  c.ensureSkyDecor();
  assert.equal(c.polishBeadButtons(), 0);
});
test('public pull and focus use authenticated channel, not blocked file XHR', () => {
  assert.equal(source.includes('pullFromDisk'), false);
  assert.ok(source.includes('pull: pollCss'));
  assert.ok(source.includes("window.addEventListener('focus', pollCss)"));
});
test('injected image variables all have a current CSS consumer', () => {
  const css = read('assets/skin/island-frame.css') + read('assets/skin/island-bubbles.css') + read('assets/skin/dongsen.css');
  for (const m of source.matchAll(/root\.setProperty\('([^']+)'/g)) assert.ok(css.includes('var(' + m[1]), m[1]);
});
test('installer copies runtime without obsolete home injection', () => {
  const installer = read('assets/exec/island-install.mjs');
  assert.equal(installer.includes('__islandHome'), false);
  assert.ok(installer.includes('fs.copyFileSync(path.join(skinDir, "island-frame.js")'));
});
function diagnostics() {
  const start = source.indexOf('  function recordDiagnostic(');
  const end = source.indexOf('  function boot()', start);
  assert.ok(start >= 0 && end > start);
  const c = vm.createContext({ Date, document: new Proxy({}, { get() { throw Error('diagnostics touched DOM'); } }) });
  vm.runInContext('var frameEvents=[];' + source.slice(start, end), c);
  return c;
}
test('success and failure diagnostics are timestamped and never create UI', () => {
  const c = diagnostics();
  c.recordDiagnostic('loaded'); c.recordDiagnostic('unavailable', true);
  assert.equal(c.frameEvents[0].level, 'info');
  assert.equal(c.frameEvents[1].level, 'error');
  assert.equal(c.frameEvents[1].message, 'unavailable');
  assert.equal(typeof c.frameEvents[0].at, 'number');
});
test('diagnostics retain only latest 20 records', () => {
  const c = diagnostics();
  for (let i = 0; i < 35; i++) c.recordDiagnostic(String(i));
  assert.equal(c.frameEvents.length, 20);
  assert.equal(c.frameEvents[0].message, '15');
  assert.equal(c.frameEvents[19].message, '34');
});
function authFixture(){
 const state={port:23456,token:'host-token'},calls=[];
 function Xhr(){};Xhr.prototype.open=function(){};Xhr.prototype.setRequestHeader=function(){};
 const fetch=(url,options)=>{calls.push({url,options});return Promise.resolve({ok:true});};
 const bridge={getServerPort:async()=>state.port,getServerToken:async()=>state.token};
 const c=vm.createContext({URL,XMLHttpRequest:Xhr,window:{fetch,hana:bridge}});
 vm.runInContext(source.slice(source.indexOf('  var AUTH ='),source.indexOf('  function apply('))+chunk('serverUrl','    /* 拉最新 CSS'),c);
 return {c,state,calls,fetch,Xhr,bridge};
}
test('错误回环请求先到不会抢占宿主来源，端口与令牌从宿主桥更新',async()=>{
 const {c,state,calls,fetch,Xhr}=authFixture();const open=Xhr.prototype.open,header=Xhr.prototype.setRequestHeader;
 await c.window.fetch('http://127.0.0.1:9001/api/foreign',{headers:{Authorization:'foreign-token'}});
 const xhr=new Xhr();xhr.open('GET','https://remote.test/api/a');xhr.setRequestHeader('Authorization','foreign-token');
 assert.equal(c.AUTH.origin,null);await c.apiGet('/api/apps/island-atelier/routes/api/css');
 assert.equal(calls[1].url,'http://127.0.0.1:23456/api/apps/island-atelier/routes/api/css');assert.equal(calls[1].options.headers.Authorization,'Bearer host-token');assert.equal(c.AUTH.token,'host-token');
 assert.equal(c.window.fetch,fetch);assert.equal(Xhr.prototype.open,open);assert.equal(Xhr.prototype.setRequestHeader,header);
 state.port=23457;state.token='rotated';await c.apiPost('/api/apps/island-atelier/routes/api/dom','{}');assert.equal(calls[2].url,'http://127.0.0.1:23457/api/apps/island-atelier/routes/api/dom');assert.equal(calls[2].options.headers.Authorization,'Bearer rotated');
});
test('宿主桥未就绪不发请求，无固定端口回退，拒绝非回环来源',async()=>{
 const {c,state,calls,bridge}=authFixture();delete c.window.hana;
 assert.equal(await c.apiGet('/api/css'),null);assert.equal(calls.length,0);assert.equal(c.AUTH.origin,null);
 c.window.hana=bridge;for(const port of [null,0,70000,'https://remote.test']){state.port=port;assert.equal(await c.apiGet('/api/css'),null);assert.equal(calls.length,0);}
 state.port=23456;state.token='';assert.equal(await c.apiGet('/api/css'),null);assert.equal(calls.length,0);
 state.token='ready';await c.apiGet('/api/css');assert.equal(calls[0].url,'http://127.0.0.1:23456/api/css');assert.equal(source.includes('14500'),false);assert.equal(source.includes('function noteAuth('),false);
});
test('主窗口皮肤脚本代发宿主主题切换：用宿主令牌 PUT 并回执给设置页', async () => {
  const calls = [];
  const fetch = (url, options) => {
    calls.push({ url, options });
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true, appearance: { theme: 'dongli' } }) });
  };
  const bridge = { getServerPort: async () => 23456, getServerToken: async () => 'host-token' };
  function Xhr() {}; Xhr.prototype.open = function () {}; Xhr.prototype.setRequestHeader = function () {};
  const c = vm.createContext({ URL, XMLHttpRequest: Xhr, THEMES: ['dongsen', 'dongli'], window: { fetch, hana: bridge } });
  vm.runInContext(
    source.slice(source.indexOf('  var AUTH ='), source.indexOf('  function apply(')) +
    chunk('serverUrl', '    /* 拉最新 CSS') +
    source.slice(source.indexOf('    function applyHostTheme('), source.indexOf('    window.__islandFrame.applyHostTheme')),
    c
  );
  const replies = [];
  const from = { postMessage: (message) => replies.push(message) };
  c.applyHostTheme('dongli', from, 'r1');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:23456/api/preferences/appearance');
  assert.equal(calls[0].options.method, 'PUT');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer host-token');
  assert.equal(calls[0].options.body, JSON.stringify({ theme: 'dongli' }));
  assert.deepEqual({ ...replies[0] }, { type: 'island-host-theme-result', requestId: 'r1', ok: true, theme: 'dongli', error: null });
  // 不认识的风格不发请求，直接回失败
  c.applyHostTheme('nope', from, 'r2');
  assert.equal(calls.length, 1);
  assert.equal(replies[1].ok, false);
  assert.equal(replies[1].requestId, 'r2');
});
test('health reporting never collects DOM or interface snippets',()=>{
 assert.equal(source.includes('function collectDom('),false);let payload;
 const c=vm.createContext({Date,document:{hidden:false,querySelectorAll(){throw Error('DOM should not be sampled');}},frameEvents:[{at:1,level:'info',message:'loaded'}],apiPost(url,text){payload=JSON.parse(text);return Promise.resolve({ok:true});},window:{__islandFrame:{}}});
 vm.runInContext(chunk('reportDom','    window.__islandFrame.reportDom'),c);c.reportDom();assert.deepEqual(Object.keys(payload).sort(),['at','diagnostics']);assert.equal(payload.diagnostics[0].message,'loaded');
});
test('legacy badges removed and health reporting includes diagnostics', () => {
  assert.equal(/\bfirstPull\b|\bbadge\s*\(/.test(source), false);
  assert.ok(source.includes('diagnostics: frameEvents.slice()'));
  assert.ok(source.includes('diagnostics: frameEvents }'));
});

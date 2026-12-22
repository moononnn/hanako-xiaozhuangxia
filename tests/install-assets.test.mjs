import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const baseline=process.env.ATELIER_INSTALL_BASELINE==='1';
async function fixture(fn){
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'island-install-'));
 const home=path.join(temporary,'friend home');
 const app=path.join(home,'apps','island-atelier');
 const renderer=path.join(home,'artifacts','renderer','fixture');
 const server=path.join(home,'artifacts','server','fixture');
 try{
  for(const dir of [app,path.join(renderer,'lib'),path.join(renderer,'assets'),path.join(renderer,'themes'),path.join(renderer,'modules'),path.join(renderer,'locales'),path.join(server,'bundle'),path.join(home,'user')])fs.mkdirSync(dir,{recursive:true});
  fs.cpSync(path.join(root,'assets'),path.join(app,'assets'),{recursive:true});
  fs.cpSync(path.join(root,'lib'),path.join(app,'lib'),{recursive:true});
  const registry='export const themes={light:{cssPath:"themes/light.css",backgroundColor:"#ffffff"}};\n';
  for(const file of [path.join(renderer,'lib','theme.js'),path.join(renderer,'assets','themes-fixture.js'),path.join(server,'bundle','index.js')])fs.writeFileSync(file,registry);
  fs.writeFileSync(path.join(renderer,'index.html'),'<script src="lib/theme.js"></script>\n<link rel="stylesheet" href="themes/light.css" id="themeSheet">');
  fs.writeFileSync(path.join(renderer,'locales','zh.json'),JSON.stringify({settings:{appearance:{}}}));
  fs.writeFileSync(path.join(home,'artifacts','desktop-target.json'),JSON.stringify({current:{renderer:{versionDir:renderer,version:'fixture'},server:{versionDir:server}}}));
  const privateFile=path.join(home,'user','preferences.json');fs.writeFileSync(privateFile,'{"theme":"light","privateMarker":"keep"}');
  function run(action){return JSON.parse(execFileSync(process.execPath,[path.join(app,'assets','exec','island-install.mjs'),action],{encoding:'utf8',env:{...process.env,HANA_HOME:home},windowsHide:true}));}
  await fn({home,app,renderer,server,run,privateFile,temporary});
 }finally{fs.rmSync(temporary,{recursive:true,force:true});}
}

test(baseline?'修前基线：执行器报告成功但遗漏实际引用图片':'陌生空目录首次安装包含全部皮肤图片与实际引用',()=>fixture(({app,renderer,run,privateFile})=>{
 const before=run('check');assert.equal(before.ok,false);
 const result=run('install');assert.equal(result.after.ok,true);
 const skin=path.join(app,'assets','skin');
 const source=['island-frame.css','island-frame.js','dongsen.css','island-bg.js'].map(name=>fs.readFileSync(path.join(skin,name),'utf8')).join('\n');
 const refs=[...new Set([...source.matchAll(/[A-Za-z0-9_-]+\.(?:png|webp)/g)].map(m=>m[0]))];
 for(const name of refs)assert.ok(fs.existsSync(path.join(skin,name)),'源素材缺失：'+name);
 const missing=refs.filter(name=>!fs.existsSync(path.join(renderer,'themes',name)));
 if(baseline){assert.ok(missing.includes('icon-send-leaf.png'));console.log('baseline missing referenced images: '+JSON.stringify(missing));}
 else{
  assert.deepEqual(missing,[]);
  for(const name of fs.readdirSync(skin).filter(name=>/\.(png|webp|jpe?g)$/i.test(name)))assert.deepEqual(fs.readFileSync(path.join(renderer,'themes',name)),fs.readFileSync(path.join(skin,name)));
 }
 assert.equal(fs.readFileSync(privateFile,'utf8'),'{"theme":"light","privateMarker":"keep"}');
}));

if(!baseline){
 test('实际派发路径启用权限后仍能完成隔离安装',()=>fixture(async({home,app})=>{
  const {runInstaller}=await import(pathToFileURL(path.join(app,'lib','exec.js')).href);
  const result=await runInstaller({process:{resolveExecutable:async()=>({path:process.execPath})}},home,'install');
  assert.equal(result.ok,true,result.stderr);assert.equal(result.json.after.ok,true);
 }));
 test('实际派发安装器拒绝访问授权根之外的目标',()=>fixture(async({home,app,renderer,temporary})=>{
  const outside=path.join(temporary,'outside-allowed-root');fs.cpSync(renderer,outside,{recursive:true});
  const target=path.join(home,'artifacts','desktop-target.json');const value=JSON.parse(fs.readFileSync(target,'utf8'));value.current.renderer.versionDir=outside;fs.writeFileSync(target,JSON.stringify(value));
  const before=fs.readFileSync(path.join(outside,'index.html'),'utf8');
  const {runInstaller}=await import(pathToFileURL(path.join(app,'lib','exec.js')).href);
  const result=await runInstaller({process:{resolveExecutable:async()=>({path:process.execPath})}},home,'install');
  assert.equal(result.ok,false);assert.match(result.stderr,/restricted|ERR_ACCESS_DENIED|permission/i);assert.equal(fs.readFileSync(path.join(outside,'index.html'),'utf8'),before);
 }));
 test('缺少一个图片时自检失败，再次安装可修复',()=>fixture(({renderer,run})=>{
  run('install');fs.unlinkSync(path.join(renderer,'themes','icon-send-leaf.png'));
  const check=run('check');assert.equal(check.ok,false);assert.ok(check.missingImages.includes('icon-send-leaf.png'));
  assert.equal(run('install').after.ok,true);
 }));
 test('重复安装不重复插入脚本和主题注册，不改其他主题选择',()=>fixture(({renderer,run,privateFile})=>{
  run('install');run('install');const html=fs.readFileSync(path.join(renderer,'index.html'),'utf8');
  for(const name of ['modules/island-bg.js','modules/island-frame.js','themes/island-frame.css'])assert.equal(html.split(name).length-1,1);
  const registry=fs.readFileSync(path.join(renderer,'lib','theme.js'),'utf8');assert.equal((registry.match(/"dongsen":/g)||[]).length,1);
  assert.equal(fs.readFileSync(privateFile,'utf8'),'{"theme":"light","privateMarker":"keep"}');
 }));
 test('开关写进 renderer 的样式表，App 服务不在也生效',()=>fixture(({home,renderer,run})=>{
  const file=path.join(home,'app-data','island-atelier','appearance.json');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({avatars:false,garland:true}));
  run('install');
  let css=fs.readFileSync(path.join(renderer,'themes','island-settings.css'),'utf8');
  assert.equal(css.includes('--island-petals-count'),false);
  assert.match(css,/_avatarRow_/);
  assert.equal(css.includes('_input-wrapper_'),false);
  fs.writeFileSync(file,JSON.stringify({avatars:true,garland:false}));
  assert.equal(run('settings').written,true);
  css=fs.readFileSync(path.join(renderer,'themes','island-settings.css'),'utf8');
  assert.equal(css.includes('--island-petals-count'),false);
  assert.match(css,/_input-wrapper_/);
  assert.equal(css.includes('_avatarRow_'),false);
  fs.writeFileSync(path.join(home,'app-data','island-atelier','skin-state.json'),JSON.stringify({enabled:false}));
  assert.equal(run('settings').written,false);
 }));
 test('停用搬走宿主里的每一处改动，再启用能完整回来',()=>fixture(({renderer,server,run,privateFile})=>{
  assert.equal(run('install').after.ok,true);
  const removed=run('remove');
  assert.equal(removed.after.ok,false);
  const html=fs.readFileSync(path.join(renderer,'index.html'),'utf8');
  for(const mark of ['modules/island-bg.js','modules/island-frame.js','themes/island-frame.css','themes/island-settings.css'])assert.equal(html.includes(mark),false);
  for(const file of [path.join(renderer,'lib','theme.js'),path.join(server,'bundle','index.js')]){
   const text=fs.readFileSync(file,'utf8');
   assert.equal(text.includes('"dongsen"'),false);
   assert.ok(text.includes('light'));
  }
  assert.equal(fs.existsSync(path.join(renderer,'themes','dongsen.css')),false);
  assert.equal(fs.readFileSync(path.join(renderer,'locales','zh.json'),'utf8').includes('dongsen'),false);
  assert.equal(fs.readFileSync(privateFile,'utf8'),'{"theme":"light","privateMarker":"keep"}');
  assert.equal(run('install').after.ok,true);
 }));
}

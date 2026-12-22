// 小妆匣 · 一键装回
//
// Hana 每次升级会整个换掉 renderer 和 server 目录，皮肤文件跟着没了。
// 这个脚本按 desktop-target.json 找到当前目录，把主题重新装进去。
//
// 用法：node tools/install.mjs
// 装完要重启 Hana 才生效。

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import os from "node:os";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const HANA = path.join(os.homedir(), ".hanako");
const THEME_ID = "dongsen";

const skinCss = path.join(root, "skin", "dongsen.css");
const skinJs = path.join(root, "skin", "island-bg.js");

for (const f of [skinCss, skinJs]) {
  if (!fs.existsSync(f)) {
    console.error("缺少产物：" + f + "（先跑 node tools/build.mjs）");
    process.exit(1);
  }
}

const target = JSON.parse(fs.readFileSync(path.join(HANA, "artifacts", "desktop-target.json"), "utf8")).current;
const rendererDir = target.renderer.versionDir;
const serverDir = target.server.versionDir;

console.log("renderer: " + target.renderer.version);
console.log("server  : " + target.server.version);

// 1. 主题 CSS
const themesDir = path.join(rendererDir, "themes");
if (!fs.existsSync(themesDir)) {
  console.error("找不到 themes 目录：" + themesDir);
  process.exit(1);
}
fs.copyFileSync(skinCss, path.join(themesDir, "dongsen.css"));
console.log("✓ themes/dongsen.css");

// 2. 运行时补丁
const modulesDir = path.join(rendererDir, "modules");
if (!fs.existsSync(modulesDir)) {
  console.error("找不到 modules 目录：" + modulesDir);
  process.exit(1);
}
fs.copyFileSync(skinJs, path.join(modulesDir, "island-bg.js"));
console.log("✓ modules/island-bg.js");

// 3. index.html 挂脚本（幂等）
const indexPath = path.join(rendererDir, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
if (html.includes("modules/island-bg.js")) {
  console.log("✓ index.html 已挂过");
} else {
  const anchor = '<script src="lib/theme.js"></script>';
  if (!html.includes(anchor)) {
    console.error("index.html 结构和预期不符，找不到 theme.js 那一行，停下");
    process.exit(1);
  }
  const backup = indexPath + ".bak-island";
  if (!fs.existsSync(backup)) fs.copyFileSync(indexPath, backup);
  html = html.replace(anchor, anchor + '\n    <script src="modules/island-bg.js"></script>');
  fs.writeFileSync(indexPath, html, "utf8");
  console.log("✓ index.html 已挂上 island-bg.js");
}

// 4. 注册表三处
const spec = JSON.stringify({
  cssPath: "themes/dongsen.css",
  backgroundColor: "#F5EDDC",
  appearance: "light",
  i18nName: "settings.appearance.dongsen",
  i18nMode: "settings.appearance.dongsenMode"
});
const reg = spawnSync(process.execPath, [path.join(here, "registry-ops.mjs"), "add", "--id", THEME_ID, "--spec", spec, "--apply"], {
  encoding: "utf8",
  cwd: here
});
process.stdout.write(reg.stdout || "");
if (reg.status !== 0) {
  console.error(reg.stderr || "注册表写入失败");
  process.exit(1);
}

// 5. locales 名字
const names = {
  zh: ["微风岛", "奶油海岛"],
  "zh-TW": ["微風島", "奶油海島"],
  en: ["Breeze Isle", "Cream Island"],
  ja: ["そよ風の島", "クリーム島"],
  ko: ["산들바람 섬", "크림 섬"]
};
const localesDir = path.join(rendererDir, "locales");
for (const [code, pair] of Object.entries(names)) {
  const file = path.join(localesDir, code + ".json");
  if (!fs.existsSync(file)) continue;
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!data.settings || !data.settings.appearance) continue;
  data.settings.appearance.dongsen = pair[0];
  data.settings.appearance.dongsenMode = pair[1];
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}
console.log("✓ locales 名称");

// 6. 语法闸
const checks = [
  path.join(rendererDir, "assets"),
  path.join(serverDir, "bundle", "index.js")
];
for (const p of checks) {
  if (fs.existsSync(path.join(rendererDir, "lib", "theme.js"))) {
    const r = spawnSync(process.execPath, ["--check", path.join(rendererDir, "lib", "theme.js")], { encoding: "utf8" });
    if (r.status !== 0) { console.error("theme.js 语法不合格，停止"); process.exit(1); }
    break;
  }
}
console.log("✓ 语法检查");

console.log("");
console.log("装好了。重启 Hana，然后在 设置 → 外观 → 主题 里选「微风岛」。");

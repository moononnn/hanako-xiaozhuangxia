// 小妆匣 · 安装执行器（独立进程）
//
// 为什么要有这个文件：App 自己的进程跑在 Node 权限模型里，只能写自己的 dataDir，
// 碰不到 Hana 的 renderer / server 目录。所以 App 只负责「发现没了」，
// 真正的装回交给这个独立进程——它启动时自带 --allow-fs-read/write。
//
// 用法（由 App 或人手调用）：
//   node --allow-fs-read=<hanaHome> --allow-fs-write=<hanaHome> island-install.mjs install
//   node ... island-install.mjs check

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, "..", "..");
const skinDir = path.join(appRoot, "assets", "skin");

const THEME_ID = "dongsen";
const THEME_NAME_ZH = "微风岛";
const DONGLI_ID = "dongli";
const DONGLI_CSS = "dongli.css";
const SETTINGS_CSS = "island-settings.css";
const DEFAULT_SETTINGS = { avatars: true, garland: true };

function hanaHome() {
  if (process.env.HANA_HOME) return path.resolve(process.env.HANA_HOME);
  // 执行器在 <hanaHome>/apps/<id>/assets/exec 下，从 appRoot 上推两级
  return path.resolve(appRoot, "..", "..");
}

const HANA = hanaHome();

function targets() {
  const file = path.join(HANA, "artifacts", "desktop-target.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8")).current;
  return {
    renderer: data.renderer.versionDir,
    server: data.server.versionDir,
    rendererVersion: data.renderer.version
  };
}

// ── 注册表手术（思路同 registry-ops：扫描带 cssPath 的条目做字符串插入） ──

function matchBrace(text, openIdx) {
  let depth = 0, inStr = false, esc = false;
  for (let i = openIdx; i < text.length; i += 1) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function scanEntries(text) {
  const re = /(?:"([a-zA-Z0-9_.-]+)"|([a-zA-Z][a-zA-Z0-9_-]*))\s*:\s*\{\s*cssPath\s*:/g;
  const out = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const id = m[1] || m[2];
    const braceAt = m.index + m[0].lastIndexOf("{");
    if (text[braceAt] !== "{") continue;
    const end = matchBrace(text, braceAt);
    if (end < 0) continue;
    out.push({ id, keyStart: m.index, valStart: braceAt, valEnd: end + 1 });
  }
  return out;
}

function syntaxOk(text) {
  // 临时文件必须落在有写权限的范围内，否则 --permission 会拦掉
  const tmp = path.join(here, ".syntax-" + Date.now() + ".mjs");
  try {
    fs.writeFileSync(tmp, text, "utf8");
    const perm = process.permission ? ["--permission", "--allow-fs-read=" + HANA] : [];
    const r = spawnSync(process.execPath, [...perm, "--check", tmp], { encoding: "utf8" });
    return r.status === 0;
  } finally {
    try { fs.unlinkSync(tmp); } catch { /* 忽略 */ }
  }
}

function registryTargets(rendererDir, serverDir) {
  let bundleName = null;
  const assetsDir = path.join(rendererDir, "assets");
  for (const name of fs.readdirSync(assetsDir)) {
    if (!name.endsWith(".js")) continue;
    const t = fs.readFileSync(path.join(assetsDir, name), "utf8");
    if (t.includes("cssPath:") && t.includes("themes/")) { bundleName = name; break; }
  }
  return [
    path.join(rendererDir, "lib", "theme.js"),
    ...(bundleName ? [path.join(assetsDir, bundleName)] : []),
    path.join(serverDir, "bundle", "index.js")
  ];
}

function addToRegistry(file, spec, themeId = THEME_ID) {
  const text = fs.readFileSync(file, "utf8");
  if (scanEntries(text).some((e) => e.id === themeId)) return "exists";
  const entries = scanEntries(text);
  if (!entries.length) return "no-entries";

  const keyLit = (k) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k));
  const valLit = (v) => JSON.stringify(v === undefined ? null : v);
  const compact = /cssPath:"/.test(text);
  const entry = compact
    ? `,${JSON.stringify(themeId)}:{` + Object.entries(spec).map(([k, v]) => `${keyLit(k)}:${valLit(v)}`).join(",") + "}"
    : `, ${JSON.stringify(themeId)}: { ` + Object.entries(spec).map(([k, v]) => `${keyLit(k)}: ${valLit(v)}`).join(", ") + " }";

  const last = entries[entries.length - 1];
  const after = text.slice(0, last.valEnd) + entry + text.slice(last.valEnd);
  if (scanEntries(after).length !== entries.length + 1) return "count-mismatch";
  if (!syntaxOk(after)) return "syntax-fail";

  const backup = file + ".bak-island";
  if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
  fs.writeFileSync(file, after, "utf8");
  return "added";
}

function removeFromRegistry(file, themeId = THEME_ID) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return "missing";
  }
  const entry = scanEntries(text).find((item) => item.id === themeId);
  if (!entry) return "absent";

  let start = entry.keyStart;
  let end = entry.valEnd;
  // 把自己连同旁边那个逗号一起删掉，别留下 ,, 或裸逗号
  const before = text.slice(0, start);
  const trimBefore = before.replace(/,[\s]*$/, "");
  if (trimBefore !== before) {
    start = trimBefore.length;
  } else {
    const after = text.slice(end);
    const trimAfter = after.replace(/^[\s]*,/, "");
    if (trimAfter !== after) end += after.length - trimAfter.length;
  }
  const next = text.slice(0, start) + text.slice(end);
  if (scanEntries(next).some((item) => item.id === themeId)) return "count-mismatch";
  if (!syntaxOk(next)) return "syntax-fail";
  fs.writeFileSync(file, next, "utf8");
  return "removed";
}

// 停用：把装进宿主的每一处改动都拿走，并把 App 自己叫停。
// 不碰宿主的其他主题、不删备份文件、不动 user 目录。
function remove() {
  const { renderer, server } = targets();
  const themesDir = path.join(renderer, "themes");
  const modulesDir = path.join(renderer, "modules");
  const files = [];

  const drop = (file) => {
    try {
      if (fs.existsSync(file)) {
        fs.unlinkSync(file);
        files.push(path.basename(file));
      }
    } catch {
      files.push("!" + path.basename(file));
    }
  };

  drop(path.join(themesDir, "dongsen.css"));
  drop(path.join(themesDir, DONGLI_CSS));
  drop(path.join(themesDir, "island-frame.css"));
  drop(path.join(themesDir, SETTINGS_CSS));
  for (const name of imageAssets()) drop(path.join(themesDir, name));
  drop(path.join(modulesDir, "island-bg.js"));
  drop(path.join(modulesDir, "island-frame.js"));
  for (const dir of serverThemeDirs(server)) {
    drop(path.join(dir, "dongsen.css"));
    drop(path.join(dir, DONGLI_CSS));
  }

  const indexPath = path.join(renderer, "index.html");
  const html = fs.readFileSync(indexPath, "utf8");
  const marks = ["modules/island-bg.js", "modules/island-frame.js", "themes/island-frame.css", "themes/" + SETTINGS_CSS];
  const next = html.split("\n").filter((line) => !marks.some((mark) => line.includes(mark))).join("\n");
  if (next !== html) fs.writeFileSync(indexPath, next, "utf8");

  // 闲聊小窗那一页也要一起摘掉
  const quickChatPath = path.join(renderer, "quick-chat.html");
  try {
    if (fs.existsSync(quickChatPath)) {
      const qc = fs.readFileSync(quickChatPath, "utf8");
      const qcNext = qc.split("\n").filter((line) => !line.includes("themes/island-frame.css") && !line.includes("modules/island-frame.js")).join("\n");
      if (qcNext !== qc) fs.writeFileSync(quickChatPath, qcNext, "utf8");
    }
  } catch { /* 闲聊页缺失不影响主窗口摘除 */ }

  const registry = registryTargets(renderer, server).map((file) => [
    removeFromRegistry(file, THEME_ID),
    removeFromRegistry(file, DONGLI_ID),
  ]);

  const localesDir = path.join(renderer, "locales");
  for (const code of Object.keys(NAMES)) {
    const file = path.join(localesDir, code + ".json");
    if (!fs.existsSync(file)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!data?.settings?.appearance) continue;
      delete data.settings.appearance.dongsen;
      delete data.settings.appearance.dongsenMode;
      delete data.settings.appearance[DONGLI_ID];
      delete data.settings.appearance[DONGLI_ID + "Mode"];
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
    } catch { /* 单个语言失败不影响整体 */ }
  }

  return { removed: true, files, registry, indexHtml: next !== html, after: status() };
}

const SPEC = {
  cssPath: "themes/dongsen.css",
  backgroundColor: "#F5EDDC",
  appearance: "light",
  i18nName: "settings.appearance.dongsen",
  i18nMode: "settings.appearance.dongsenMode"
};

const DONGLI_SPEC = {
  cssPath: "themes/" + DONGLI_CSS,
  backgroundColor: "#F3E5BE",
  appearance: "light",
  i18nName: "settings.appearance." + DONGLI_ID,
  i18nMode: "settings.appearance." + DONGLI_ID + "Mode"
};

const NAMES = {
  zh: [THEME_NAME_ZH, "奶油海岛"],
  "zh-TW": ["微風島", "奶油海島"],
  en: ["Breeze Isle", "Cream Island"],
  ja: ["そよ風の島", "クリーム島"],
  ko: ["산들바람 섬", "크림 섬"]
};

const DONGLI_NAMES = {
  zh: ["东篱下", "像素田园"],
  "zh-TW": ["東籬下", "像素田園"],
  en: ["Dongli", "Pixel Farm"],
  ja: ["ドンリー", "ピクセル農園"],
  ko: ["동리하", "픽셀 농장"]
};

function imageAssets() {
  return fs.readdirSync(skinDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(png|webp|jpe?g|woff2)$/i.test(entry.name))
    .map(entry => entry.name);
}

// ── 开关落盘 ──────────────────────────────────────────────
// 头像花环、输入框花藤这两个开关原来是靠 App 服务端把 CSS 推给页面，
// 服务没启动或者拿不到令牌时就只剩默认值，用户点了像没反应。
// 这里把它们写成 renderer 里的一份普通样式表，谁也不用问，重启也在。
// （花瓣飘落层已于 2026-12-03 整个拆掉，不再有第三个开关。）

function appearanceFile() {
  return path.join(HANA, "app-data", "island-atelier", "appearance.json");
}

// 停用时连开关文件都不应该再冒出来，否刚一保存设置就半个皮肤自己跑回来了
function skinDisabled() {
  try {
    return JSON.parse(fs.readFileSync(path.join(HANA, "app-data", "island-atelier", "skin-state.json"), "utf8")).enabled === false;
  } catch {
    return false;
  }
}

function readAppearance() {
  try {
    const raw = JSON.parse(fs.readFileSync(appearanceFile(), "utf8"));
    const pick = (key) => (typeof raw[key] === "boolean" ? raw[key] : DEFAULT_SETTINGS[key]);
    return { avatars: pick("avatars"), garland: pick("garland") };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function buildSettingsCss(settings) {
  const sel = 'html[data-theme="dongsen"]';
  const s = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  let css = "/* 小妆匣 · 开关（由小妆匣写入，手改会在下次应用时被覆盖） */\n";
  if (!s.avatars) css += `${sel} body [class*="_avatarRow_"]::after{display:none!important;}\n`;
  if (!s.garland) css += `${sel} body [class*="_input-wrapper_"]::before,${sel} body [class*="_input-wrapper_"]::after{display:none!important;}\n`;
  return css;
}

function writeSettings(renderer, settings, { keepExisting = false } = {}) {
  const file = path.join(renderer, "themes", SETTINGS_CSS);
  if (keepExisting && fs.existsSync(file)) return { written: false, settings: readAppearance() };
  const value = settings || readAppearance();
  fs.writeFileSync(file, buildSettingsCss(value), "utf8");
  return { written: true, settings: value };
}

// 宿主把主题 CSS 发给 App 页面时，是从 server 目录下的这两处读文件的
// （/api/apps/theme.css 的实现：desktop/src/themes、desktop/dist-renderer/themes）。
// 只往 renderer 拷，App 页面就只会拿到一句 "theme not found"。
function serverThemeDirs(server) {
  return [
    path.join(server, "desktop", "src", "themes"),
    path.join(server, "desktop", "dist-renderer", "themes")
  ].filter((dir) => {
    try {
      return fs.statSync(dir).isDirectory();
    } catch {
      return false;
    }
  });
}

function status() {
  const { renderer, server, rendererVersion } = targets();
  const missingImages = imageAssets().filter(name => !fs.existsSync(path.join(renderer, "themes", name)));
  const cssOk = fs.existsSync(path.join(renderer, "themes", "dongsen.css"));
  const dongliCssOk = fs.existsSync(path.join(renderer, "themes", DONGLI_CSS));
  const jsOk = fs.existsSync(path.join(renderer, "modules", "island-bg.js"));
  const frameJsOk = fs.existsSync(path.join(renderer, "modules", "island-frame.js"));
  const frameCssOk = fs.existsSync(path.join(renderer, "themes", "island-frame.css"));
  const settingsCssOk = fs.existsSync(path.join(renderer, "themes", SETTINGS_CSS));
  const html = fs.readFileSync(path.join(renderer, "index.html"), "utf8");
  const quickChatPath = path.join(renderer, "quick-chat.html");
  let quickChatOk = true;
  let quickChatJsOk = true;
  try {
    const quickChat = fs.readFileSync(quickChatPath, "utf8");
    quickChatOk = quickChat.includes("themes/island-frame.css");
    quickChatJsOk = quickChat.includes("modules/island-frame.js");
  } catch { quickChatOk = true; quickChatJsOk = true; }
  const wired = html.includes("modules/island-bg.js");
  const frameWired = html.includes("themes/island-frame.css");
  const frameJsWired = html.includes("modules/island-frame.js");
  const settingsWired = html.includes("themes/" + SETTINGS_CSS);
  const regs = registryTargets(renderer, server).map((f) => {
    try {
      const ids = new Set(scanEntries(fs.readFileSync(f, "utf8")).map((e) => e.id));
      return ids.has(THEME_ID) && ids.has(DONGLI_ID);
    } catch {
      return false;
    }
  });
  const srvDirs = serverThemeDirs(server);
  // 老版宿主没有这两个目录就当作不需要，避免误报缺失
  const serverThemeOk = srvDirs.every((dir) => fs.existsSync(path.join(dir, "dongsen.css")) && fs.existsSync(path.join(dir, DONGLI_CSS)));

  return {
    rendererVersion,
    renderer,
    server,
    cssOk,
    dongliCssOk,
    jsOk,
    serverThemeOk,
    wired,
    frameCssOk,
    frameWired,
    frameJsOk,
    frameJsWired,
    settingsCssOk,
    settingsWired,
    quickChatOk,
    quickChatJsOk,
    registry: regs,
    missingImages,
    ok: cssOk && dongliCssOk && jsOk && serverThemeOk && wired && frameCssOk && frameWired && frameJsOk && frameJsWired && settingsCssOk && settingsWired && quickChatOk && quickChatJsOk && regs.every(Boolean) && missingImages.length === 0
  };
}

function install() {
  const before = status();
  const { renderer, server } = before;

  const themesDir = path.join(renderer, "themes");
  const modulesDir = path.join(renderer, "modules");
  if (!fs.existsSync(themesDir) || !fs.existsSync(modulesDir)) {
    throw new Error("renderer 结构不对，找不到 themes / modules：" + renderer);
  }

  // 不管以前装没装过都重写一遍：皮肤跟着 App 版本走，
  // 光看「文件在」就跳过，改了皮肤也永远落不到宿主上。
  fs.copyFileSync(path.join(skinDir, "dongsen.css"), path.join(themesDir, "dongsen.css"));
  if (fs.existsSync(path.join(skinDir, DONGLI_CSS))) {
    fs.copyFileSync(path.join(skinDir, DONGLI_CSS), path.join(themesDir, DONGLI_CSS));
  }
  // 服务端那份：App 页面的主题色从这里取，缺了就只有内嵌的几个 App 能配色。
  for (const dir of serverThemeDirs(server)) {
    fs.copyFileSync(path.join(skinDir, "dongsen.css"), path.join(dir, "dongsen.css"));
    if (fs.existsSync(path.join(skinDir, DONGLI_CSS))) {
      fs.copyFileSync(path.join(skinDir, DONGLI_CSS), path.join(dir, DONGLI_CSS));
    }
  }
  fs.copyFileSync(path.join(skinDir, "island-bg.js"), path.join(modulesDir, "island-bg.js"));
  if (fs.existsSync(path.join(skinDir, "island-frame.css"))) {
    fs.copyFileSync(path.join(skinDir, "island-frame.css"), path.join(themesDir, "island-frame.css"));
  }
  if (fs.existsSync(path.join(skinDir, "island-frame.js"))) {
    // 认证与地址由运行时借用宿主请求获取，无需在脚本里注入本机路径。
    fs.copyFileSync(path.join(skinDir, "island-frame.js"), path.join(modulesDir, "island-frame.js"));
  }
  // 安装全部随包图片，避免新增素材漏进手工清单；不读取私人壁纸数据目录。
  for (const name of imageAssets()) {
    fs.copyFileSync(path.join(skinDir, name), path.join(themesDir, name));
  }
  // 开关样式表：文件不在就按 App 里的设置写一份；已在就原样留着，那是用户自己选的
  writeSettings(renderer, null, { keepExisting: true });

  const indexPath = path.join(renderer, "index.html");
  let html = fs.readFileSync(indexPath, "utf8");
  if (!html.includes("modules/island-bg.js")) {
    const anchor = '<script src="lib/theme.js"></script>';
    if (!html.includes(anchor)) throw new Error("index.html 结构和预期不符，找不到 theme.js");
    const backup = indexPath + ".bak-island";
    if (!fs.existsSync(backup)) fs.copyFileSync(indexPath, backup);
    html = html.replace(anchor, anchor + '\n    <script src="modules/island-bg.js"></script>');
    fs.writeFileSync(indexPath, html, "utf8");
  }

  // 微风岛边框层：挂在主题表之后，跟着主题一起走
  // （上一步可能刚改过 index.html，这里重新读一遍，别拿旧的 html 覆盖回去）
  html = fs.readFileSync(indexPath, "utf8");
  if (!html.includes("themes/island-frame.css")) {
    const themeSheet = /<link rel="stylesheet" href="themes\/[^"]+" id="themeSheet">/;
    if (!themeSheet.test(html)) throw new Error("index.html 里找不到 themeSheet 那一行，先停下不改");
    const backup = indexPath + ".bak-island";
    if (!fs.existsSync(backup)) fs.copyFileSync(indexPath, backup);
    html = html.replace(themeSheet, (m) => m + '\n    <link rel="stylesheet" href="themes/island-frame.css">');
    fs.writeFileSync(indexPath, html, "utf8");
  }

  // 边框层运行时：页面自己拉 css，改样式不用重开 Hana
  html = fs.readFileSync(indexPath, "utf8");
  if (!html.includes("modules/island-frame.js")) {
    const anchor = '<script src="modules/island-bg.js"></script>';
    if (!html.includes(anchor)) throw new Error("index.html 里找不到 island-bg.js 那一行，先停下不改");
    const backup = indexPath + ".bak-island";
    if (!fs.existsSync(backup)) fs.copyFileSync(indexPath, backup);
    html = html.replace(anchor, anchor + '\n    <script src="modules/island-frame.js"></script>');
    fs.writeFileSync(indexPath, html, "utf8");
  }

  // 开关样式表挂在皮肤之后：App 服务没跑的时候，花瓣和花饰也照开关走
  html = fs.readFileSync(indexPath, "utf8");
  if (!html.includes("themes/" + SETTINGS_CSS)) {
    const anchor = '<link rel="stylesheet" href="themes/island-frame.css">';
    if (!html.includes(anchor)) throw new Error("index.html 里找不到边框层那一行，先停下不改");
    const backup = indexPath + ".bak-island";
    if (!fs.existsSync(backup)) fs.copyFileSync(indexPath, backup);
    html = html.replace(anchor, anchor + `\n    <link rel="stylesheet" href="themes/${SETTINGS_CSS}">`);
    fs.writeFileSync(indexPath, html, "utf8");
  }

  // 闲聊小窗是另一个入口页（quick-chat.html），它自己的 CSS 清单里没有边框层，
  // 不挂上去那边一点皮肤都没有。老版宿主没有这个文件就跳过。
  const quickChatPath = path.join(renderer, "quick-chat.html");
  if (fs.existsSync(quickChatPath)) {
    let qc = fs.readFileSync(quickChatPath, "utf8");
    if (!qc.includes("themes/island-frame.css")) {
      const anchor = /<link rel="stylesheet" href="themes\/[^"]+" id="themeSheet">/;
      if (anchor.test(qc)) {
        const backup = quickChatPath + ".bak-island";
        if (!fs.existsSync(backup)) fs.copyFileSync(quickChatPath, backup);
        qc = qc.replace(anchor, (m) => m + '\n    <link rel="stylesheet" href="themes/island-frame.css">');
        fs.writeFileSync(quickChatPath, qc, "utf8");
      }
    }
    // 边框层运行时也要挂到闲聊小窗（2026-12-05）：天气花带和露珠都是运行时拉的，
    // 光有 <link> 那层静态样式，那边永远看不到天气变化。做在 platform.js 之后，
    // 脚本启动时宿主桥（getServerPort / getServerToken）已经在。
    let qcJs = fs.readFileSync(quickChatPath, "utf8");
    if (!qcJs.includes("modules/island-frame.js")) {
      const jsAnchor = '<script src="modules/platform.js"></script>';
      if (qcJs.includes(jsAnchor)) {
        const backup = quickChatPath + ".bak-island";
        if (!fs.existsSync(backup)) fs.copyFileSync(quickChatPath, backup);
        qcJs = qcJs.replace(jsAnchor, jsAnchor + '\n    <script src="modules/island-frame.js"></script>');
        fs.writeFileSync(quickChatPath, qcJs, "utf8");
      }
    }
  }

  const regResults = registryTargets(renderer, server).map((f) => [
    addToRegistry(f, SPEC, THEME_ID),
    addToRegistry(f, DONGLI_SPEC, DONGLI_ID),
  ]);

  const localesDir = path.join(renderer, "locales");
  for (const [code, pair] of Object.entries(NAMES)) {
    const file = path.join(localesDir, code + ".json");
    if (!fs.existsSync(file)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!data.settings || !data.settings.appearance) continue;
      data.settings.appearance.dongsen = pair[0];
      data.settings.appearance.dongsenMode = pair[1];
      const got = DONGLI_NAMES[code];
      if (got) {
        data.settings.appearance[DONGLI_ID] = got[0];
        data.settings.appearance[DONGLI_ID + "Mode"] = got[1];
      }
      fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
    } catch { /* 单个语言失败不影响整体 */ }
  }

  return { changed: true, wasOk: before.ok, registry: regResults, after: status() };
}

const action = process.argv[2] || "check";
try {
  if (action === "check") {
    console.log(JSON.stringify(status(), null, 2));
  } else if (action === "install") {
    const result = install();
    console.log(JSON.stringify(result, null, 2));
  } else if (action === "settings") {
    if (skinDisabled()) {
      console.log(JSON.stringify({ ok: true, written: false, reason: "skin-disabled" }, null, 2));
    } else {
      const { renderer } = targets();
      const written = writeSettings(renderer, readAppearance());
      console.log(JSON.stringify({ ok: true, ...written }, null, 2));
    }
  } else if (action === "remove") {
    const result = remove();
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.error("未知动作：" + action);
    process.exit(2);
  }
} catch (error) {
  console.error("执行失败：" + (error?.message || error));
  process.exit(1);
}










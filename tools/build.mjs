// 小妆匣 · 皮肤构建
// 把壁纸压成 base64 内联进 CSS 和运行时脚本，生成可反复安装的成品。
//
// 用法：node build.mjs
// 产物：../skin/dongsen.css、../skin/island-bg.js

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const skinDir = path.join(root, "skin");
const wallpaper = path.join(root, "assets", "dongsen-wallpaper.jpg");

const VEIL = "rgba(245, 237, 220, 0.62)";

if (!fs.existsSync(wallpaper)) {
  console.error("找不到壁纸：" + wallpaper);
  process.exit(1);
}
fs.mkdirSync(skinDir, { recursive: true });

const b64 = "data:image/jpeg;base64," + fs.readFileSync(wallpaper).toString("base64");

// ─── 主题 CSS ───────────────────────────────────────────────────────────
const css = `/*
 * Hana Theme: 微风岛
 * 奶油沙底 + 草绿 + 木色描边，配一张奶油海岛图标壁纸。
 * 图已 base64 内联，不依赖外部文件。
 */

[data-theme="dongsen"] {
    --bg:           #F5EDDC;
    --bg-card:      #FFFBF0;
    --bg-glass:     #FFFBF0F0;
    --sidebar-bg:   #EDE2CB;
    --accent:       #5E9E5C;
    --accent-hover: #4C8B4B;
    --accent-light: #5E9E5C1F;
    --link:         #3C7FA8;
    --link-hover:   #2F6B8F;
    --text:         #4B3A28;
    --text-light:   #7C6851;
    --text-muted:   #8C7860;
    --hana-text:    #3B2D1E;
    --border:       #C9B29180;
    --shadow:       #4B3A2814;
    --green:        #6FAE5F;
    --coral:        #E8834A;
    --danger:       #B8503A;
    --jian-note-bg:     #FFF6C9;
    --jian-note-border: #D9C17966;
    --content-chat-ink:      #3B2D1E;
    --content-document-ink:  #4B3A28;
    --content-secondary-ink: #7C6851;
    --mood-bg:      #6B4E2E10;
    --mood-text:    #6B4E2E;
    --mood-border:  #6B4E2E33;
    --tool-bg:      #4B3A280A;
    --tool-text:    #7C6851;
    --user-bg:      #5E9E5C1A;
    --drop-overlay-bg: #F5EDDCD9;
    --attach-bg:    #4B3A280F;
    --accent-rgb:   94, 158, 92;
    --coral-rgb:    232, 131, 74;
    --danger-rgb:   184, 80, 58;
    --green-rgb:    111, 174, 95;
    --link-rgb:     60, 127, 168;
    --overlay-subtle: #4B3A2808;
    --overlay-light:  #4B3A280D;
    --overlay-medium: #4B3A2814;
    --overlay-strong: #4B3A2826;
    --tab-slider-bg:  #FFFBF0CC;
    --input-card-border-color: rgba(75, 58, 40, 0.12);
    --input-card-active-border-color: rgba(75, 58, 40, 0.16);
    --select-arrow: url("data:image/svg+xml,%3Csvg width='10' height='6' viewBox='0 0 10 6' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%238C7860' fill='none' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E");
    --term-bg:                 #3B2D1E;
    --term-fg:                 #F5EDDC;
    --term-cursor:             #F7E8A4;
    --term-cursor-accent:      #3B2D1E;
    --term-selection-bg:       #F7E8A440;
    --term-ansi-black:         #3B2D1E;
    --term-ansi-red:           #D9705A;
    --term-ansi-green:         #7FBF6A;
    --term-ansi-yellow:        #E8C05A;
    --term-ansi-blue:          #6FA8C9;
    --term-ansi-magenta:       #C08FBF;
    --term-ansi-cyan:          #7FC9C0;
    --term-ansi-white:         #F5EDDC;
    --term-ansi-bright-black:  #8C7860;
    --term-ansi-bright-red:    #F0907A;
    --term-ansi-bright-green:  #A5D98F;
    --term-ansi-bright-yellow: #F6DE8A;
    --term-ansi-bright-blue:   #96C6E0;
    --term-ansi-bright-magenta:#D9B0D8;
    --term-ansi-bright-cyan:   #A3DDD4;
    --term-ansi-bright-white:  #FFFFFF;
}

/* 背景图：图铺在根上，上面压一层奶油遮罩。 */
[data-theme="dongsen"] {
    background-image:
        linear-gradient(${VEIL}, ${VEIL}),
        url("${b64}");
    background-size: cover, cover;
    background-position: center center, center center;
    background-repeat: no-repeat, no-repeat;
}

[data-theme="dongsen"] body {
    background-color: transparent !important;
}

[data-theme="dongsen"] .sidebar {
    background-color: rgba(237, 226, 203, 0.78) !important;
    backdrop-filter: blur(3px);
}

[data-theme="dongsen"] .titlebar {
    background-color: rgba(245, 237, 220, 0.72) !important;
    backdrop-filter: blur(3px);
}
`;

fs.writeFileSync(path.join(skinDir, "dongsen.css"), css, "utf8");

// ─── 运行时补丁 ─────────────────────────────────────────────────────────
const js = fs.readFileSync(path.join(here, "island-bg.template.js"), "utf8")
  .replace("__WALLPAPER_BASE64__", b64)
  .replace("__VEIL_RGBA__", VEIL);

fs.writeFileSync(path.join(skinDir, "island-bg.js"), js, "utf8");

// 安装执行器读的是 assets/skin，开发目录里另有 skin/ 给 tools/install.mjs 用。
// 两边同一份产物，这里一次性写全，免得改完只更新了一边。
const installSkinDir = path.join(root, "assets", "skin");
fs.mkdirSync(installSkinDir, { recursive: true });
fs.writeFileSync(path.join(installSkinDir, "dongsen.css"), css, "utf8");
fs.writeFileSync(path.join(installSkinDir, "island-bg.js"), js, "utf8");

console.log("dongsen.css  " + (fs.statSync(path.join(skinDir, "dongsen.css")).size / 1024).toFixed(0) + " KB");
console.log("island-bg.js " + (fs.statSync(path.join(skinDir, "island-bg.js")).size / 1024).toFixed(0) + " KB");
console.log("已同步到 assets/skin/");

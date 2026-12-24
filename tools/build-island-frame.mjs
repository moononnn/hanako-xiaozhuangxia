// 小妆匣 · 微风岛边框层 v2
//
// v1 的错：给哈娜的消息加了纸卡。主聊天区本来就没有气泡框，
// 那是"凭空加框"，不是"给框加元素"。这版只动真实存在的框：
//   · 头像圈（花环）
//   · 思考/工具折叠块（木牌 + 铃铛）
//   · 输入框（木框）
//   · 侧栏右缘（木纹）
//   · 滚动条（木条）
// 闲聊气泡的角、桌宠小窗还没动，等作者点名。

import fs from "node:fs";
import path from "node:path";

const HANA = process.env.HANA_HOME;
if (!HANA) {
  console.error("请先设置 HANA_HOME 指向 Hana 的 .hanako 目录");
  process.exit(1);
}
const APP_SKIN = path.join(HANA, "apps", "island-atelier", "assets", "skin");

const b64 = (svg) =>
  "data:image/svg+xml;base64," + Buffer.from(svg.replace(/\s+/g, " ").trim(), "utf8").toString("base64");

// 花环：八片花瓣绕一圈，中间空着
function ring(petal, fill, cx = 24, cy = 24, r = 17) {
  const parts = [];
  for (let i = 0; i < 8; i++) {
    parts.push(
      `<ellipse cx="${cx}" cy="${cy - r}" rx="${petal[0]}" ry="${petal[1]}" transform="rotate(${i * 45} ${cx} ${cy})"/>`
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><g fill="${fill}">${parts.join("")}</g></svg>`;
}

const SAKURA_RING = ring([3.4, 5.4], "#F3B9CB");
const LEAF_RING = ring([3.2, 5.6], "#8FC07A");

// 小铃铛
const BELL = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <path d="M12 3a2 2 0 0 1 2 2v.6c2.6.7 4.5 3 4.5 5.9v3l1.5 2.5H4l1.5-2.5v-3c0-2.9 1.9-5.2 4.5-5.9V5a2 2 0 0 1 2-2z" fill="#E7B14B" stroke="#B98A2C" stroke-width="1.1" stroke-linejoin="round"/>
  <circle cx="12" cy="19.4" r="1.8" fill="#B98A2C"/>
</svg>`;

// 木纹：横向细纹，给木牌用
const WOOD = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40" preserveAspectRatio="none">
  <rect width="120" height="40" fill="#F3E7D0"/>
  <path d="M0 8c20-4 40 3 60-1s40-6 60-1" stroke="#D9C39B" stroke-width="1" fill="none" opacity=".8"/>
  <path d="M0 20c22 4 42-3 62 1s38 5 58 1" stroke="#D9C39B" stroke-width="1" fill="none" opacity=".6"/>
  <path d="M0 32c18-3 38 2 58-2s42-5 62-1" stroke="#D9C39B" stroke-width="1" fill="none" opacity=".7"/>
</svg>`;

const sakuraRing = b64(SAKURA_RING);
const leafRing = b64(LEAF_RING);
const bell = b64(BELL);
const wood = b64(WOOD);

// 垂藤：输入框下面挂一串叶子
const VINE = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 20" preserveAspectRatio="none">
  <path d="M4 5c20 6 36-4 54 1s34 5 52-1 34-3 50 2" stroke="#8FBF7A" stroke-width="1.8" fill="none" stroke-linecap="round"/>
  <path d="M30 9c-6-4-11-1-12 3 5 3 10 1 12-3z" fill="#A8C98F"/>
  <path d="M34 9c4-5 10-4 13 0-4 4-10 4-13 0z" fill="#8FC07A"/>
  <path d="M60 8c-6-4-11-1-12 3 5 3 10 1 12-3z" fill="#8FC07A"/>
  <path d="M64 8c4-5 10-4 13 0-4 4-10 4-13 0z" fill="#A8C98F"/>
  <path d="M92 8c-6-4-11-1-12 3 5 3 10 1 12-3z" fill="#A8C98F"/>
  <path d="M122 8c-6-4-11-1-12 3 5 3 10 1 12-3z" fill="#8FC07A"/>
  <circle cx="112" cy="9" r="3" fill="#F3B9CB"/>
  <circle cx="44" cy="8" r="2.4" fill="#F3B9CB"/>
</svg>`;
const vine = b64(VINE);

const css = `/*
 * 小妆匣 · 微风岛边框层 v2
 *
 * 只装饰真实存在的框：头像圈、折叠块、输入框、侧栏边、滚动条。
 * 主聊天区的消息没有气泡框，v1 那种"凭空加纸卡"的做法已经撤掉。
 * 只在 data-theme="dongsen" 时生效。
 */

/* ── 微风岛色票 ─────────────────────────────────────────── */
html[data-theme="dongsen"] {
    --island-paper:        #FFFBF0;
    --island-paper-warm:   #F3E7D0;
    --island-wood:         #C9B291;
    --island-wood-soft:    rgba(201, 178, 145, 0.55);
    --island-leaf:         #5E9E5C;
    --island-leaf-soft:    #A8C98F;
    --island-sakura:       #F3B9CB;
    --island-bell:         #E7B14B;
}

/* ── 头像花环 ─────────────────────────────────────────
   头像本体（img）上画不了装饰，所以环挂在头像那一行的伪元素上，
   用绝对定位压在小花头圈外面。 */
html[data-theme="dongsen"] [data-isl~="avatarRow"],
html[data-theme="dongsen"] [data-isl~="avatarRowUser"] {
    position: relative;
}

html[data-theme="dongsen"] [data-isl~="avatarRow"]::after {
    content: "";
    position: absolute;
    left: -8px;
    top: -8px;
    width: 48px;
    height: 48px;
    background-image: var(--island-frame-hana, none);
    background-repeat: no-repeat;
    background-position: center;
    background-size: contain;
    pointer-events: none;
    z-index: 2;
}

html[data-theme="dongsen"] [data-isl~="avatarRowUser"]::after {
    content: "";
    position: absolute;
    right: -8px;
    top: -8px;
    width: 48px;
    height: 48px;
    background-image: var(--island-frame-user, none);
    background-repeat: no-repeat;
    background-position: center;
    background-size: contain;
    pointer-events: none;
    z-index: 2;
}

/* ── 思考 / 工具折叠块：木牌 ───────────────────────────── */
html[data-theme="dongsen"] [data-isl~="processFoldSurface"] {
    border: 1px solid var(--island-wood-soft);
    background-color: var(--island-paper-warm);
    background-image: url("${wood}");
    background-size: 120px 40px;
    background-repeat: repeat-x;
}

html[data-theme="dongsen"] [data-isl~="processFoldSummary"] {
    color: #6B4E2E;
}

/* 折叠块左边挂一只铃铛 */
html[data-theme="dongsen"] [data-isl~="processFoldTitle"] {
    position: relative;
}

html[data-theme="dongsen"] [data-isl~="processFoldTitle"]::before {
    content: "";
    position: absolute;
    left: -20px;
    top: 50%;
    width: 14px;
    height: 14px;
    margin-top: -7px;
    background: url("${bell}") no-repeat center / contain;
    pointer-events: none;
}

/* ── 输入框 ────────────────────────────────────────────
   注意：这里有三套不同的输入框，别搞混——
     _input-wrapper_  主聊天页的输入框（真身）
     _composer_       亲亲会那栏的输入框
     data-paper-pixel Code 页的输入框（宿主的像素纸皮）
   聊天页挂花环藤，Code 页只留一枚小叶枝。 */
html[data-theme="dongsen"] [data-isl~="input-wrapper"] {
    position: relative;
    border: 1px solid var(--island-wood-soft) !important;
    border-radius: 18px;
    background-color: rgba(255, 251, 240, 0.92);
    padding-top: 22px;
    box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.7) inset,
        0 10px 24px rgba(75, 58, 40, 0.06);
    transition: border-color 0.18s ease, box-shadow 0.18s ease;
}

html[data-theme="dongsen"] [data-isl~="input-wrapper"]:focus-within {
    border-color: rgba(94, 158, 92, 0.55) !important;
    box-shadow:
        0 0 0 3px rgba(94, 158, 92, 0.12),
        0 12px 26px rgba(75, 58, 40, 0.08);
}

/* 输入框上沿：一条能平铺的叶藤铺满整条边，中间再压一段带铃铛的花环 */
/* 藤条画在卡片外沿（伪元素），不占卡内空间，所以绝不压字 */
html[data-theme="dongsen"] [data-isl~="input-wrapper"]::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -9px;
    height: 20px;
    background-image: var(--island-vine, none);
    background-repeat: repeat-x;
    background-position: center bottom;
    background-size: auto 20px;
    pointer-events: none;
    z-index: 1;
}

/* 中间压一段带铃铛的花环 */
html[data-theme="dongsen"] [data-isl~="input-wrapper"]::before {
    content: "";
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    top: -11px;
    width: 236px;
    height: 27px;
    background-image: var(--island-garland, none);
    background-repeat: no-repeat;
    background-position: center;
    background-size: contain;
    pointer-events: none;
    z-index: 2;
}

/* 发送按钮：木牌 + 挂一只小铃铛 */
html[data-theme="dongsen"] [data-isl~="send-btn"] {
    position: relative;
    border-radius: 12px;
    border: 1px solid rgba(201, 178, 145, 0.75);
    box-shadow:
        0 0 0 2px rgba(255, 251, 240, 0.9),
        0 4px 10px rgba(75, 58, 40, 0.18);
    overflow: visible;
}

html[data-theme="dongsen"] [data-isl~="send-btn"]::after {
    content: "";
    position: absolute;
    right: -8px;
    top: -10px;
    width: 18px;
    height: 18px;
    background-image: var(--island-badge-send, none);
    background-repeat: no-repeat;
    background-size: contain;
    background-position: center;
    pointer-events: none;
}

/* 插话 / 停止状态换另一枚徽章：铃铛 */
html[data-theme="dongsen"] [data-isl~="send-btn"][data-isl~="is-streaming"]::after {
    background-image: var(--island-badge-stop, none);
}

/* 聊天页工具钮：木牌圆底 */
html[data-theme="dongsen"] [data-isl~="input-actions"] button {
    border-radius: 50%;
    background-color: rgba(201, 178, 145, 0.18);
    transition: background-color 0.15s ease, transform 0.15s ease;
}

html[data-theme="dongsen"] [data-isl~="input-actions"] button:hover {
    background-color: rgba(94, 158, 92, 0.22);
    transform: translateY(-1px);
}

/* 发送钮：草绿 + 一圈奶白内线 */
html[data-theme="dongsen"] [data-isl~="send-btn"] {
    box-shadow: 0 0 0 2px rgba(255, 251, 240, 0.9);
}

/* 亲亲会那栏的输入框：木框 + 工具钮木牌底（不挂藤，够热闹了） */
html[data-theme="dongsen"] [data-isl~="composer"] {
    border: 1px solid var(--island-wood-soft);
    border-radius: 18px;
    background-color: rgba(255, 251, 240, 0.92);
    box-shadow:
        0 1px 0 rgba(255, 255, 255, 0.7) inset,
        0 10px 24px rgba(75, 58, 40, 0.06);
}

html[data-theme="dongsen"] [data-isl~="composer"]::before {
    content: none;
}

html[data-theme="dongsen"] [data-isl~="toolButton"] {
    border-radius: 50%;
    background-color: rgba(201, 178, 145, 0.20);
    transition: background-color 0.15s ease, transform 0.15s ease;
}

html[data-theme="dongsen"] [data-isl~="toolButton"]:hover {
    background-color: rgba(94, 158, 92, 0.22);
    transform: translateY(-1px);
}

html[data-theme="dongsen"] [data-isl~="composer"] [data-appearance="circle"] {
    background: linear-gradient(180deg, #6FAE5F, #5E9E5C);
    box-shadow:
        0 0 0 2px rgba(255, 251, 240, 0.92),
        0 4px 10px rgba(75, 58, 40, 0.18);
}

html[data-theme="dongsen"] [data-isl~="hint"] {
    color: #8C7860;
}
/* ── Code 页：同主题，但要克制 ─────────────────────────
   Code 页的聊天装在 card:code-chat 这张卡片实例里，宿主在那儿
   把所有圆角归零、走像素纸皮。
   注意：data-paper-pixel 聊天页的输入框也有，不能拿它当区分标志，
   得用卡片实例来分，否则聊天页会被这套规则盖掉。 */
html[data-theme="dongsen"] [data-isl~="workspaceCardTabPanel"] [data-isl~="input-wrapper"] {
    border-radius: 0 !important;
    border-color: transparent !important;
    box-shadow: var(--paper-pixel-offset) var(--paper-pixel-offset) 0 0 var(--paper-pixel-shadow-rest) !important;
    background-color: transparent;
    padding-top: 10px;
}

/* 左上角一枚小叶枝，别的一概不加 */
html[data-theme="dongsen"] [data-isl~="workspaceCardTabPanel"] [data-isl~="input-wrapper"]::before {
    content: "";
    position: absolute;
    left: 10px;
    top: -9px;
    transform: none;
    width: 26px;
    height: 26px;
    background-image: var(--island-sprig, none);
    background-repeat: no-repeat;
    background-size: contain;
    background-position: left center;
    pointer-events: none;
}

/* Code 页不要那条长藤 */
html[data-theme="dongsen"] [data-isl~="workspaceCardTabPanel"] [data-isl~="input-wrapper"]::after {
    content: none !important;
}

/* Code 页工具钮不套木牌底 */
html[data-theme="dongsen"] [data-isl~="workspaceCardTabPanel"] [data-isl~="input-actions"] button {
    background-color: transparent;
}

html[data-theme="dongsen"] [data-isl~="workspaceCardTabPanel"] [data-isl~="input-actions"] button:hover {
    background-color: rgba(94, 158, 92, 0.16);
}

/* Code 页的思考块不做木纹，保持干净 */
html[data-theme="dongsen"] [data-isl~="workspaceCardTabPanel"] [data-isl~="processFoldSurface"] {
    background-image: none !important;
    background-color: rgba(243, 231, 208, 0.7);
}
/* ── 侧栏右缘：一条木纹 ───────────────────────────────── */
/* [data-isl~="sidebar"] 只命中 _sidebar_xxxx，
   不会误伤 _sidebarScroll_ / _sidebarSearch_（后面跟的是字母不是下划线）。 */
html[data-theme="dongsen"] [data-isl~="sidebar"] {
    border-right: 1px solid var(--island-wood-soft);
    background-image: repeating-linear-gradient(
        90deg,
        rgba(201, 178, 145, 0.05) 0 2px,
        rgba(255, 255, 255, 0) 2px 7px
    );
}

/* ── 滚动条：木条 ─────────────────────────────────────── */
html[data-theme="dongsen"] * {
    scrollbar-width: thin;
    scrollbar-color: var(--island-wood) transparent;
}

html[data-theme="dongsen"] ::-webkit-scrollbar-thumb {
    background: var(--island-wood);
    border-radius: 8px;
    border: 2px solid transparent;
    background-clip: content-box;
}

html[data-theme="dongsen"] ::-webkit-scrollbar-thumb:hover {
    background: var(--island-leaf-soft);
    border: 2px solid transparent;
    background-clip: content-box;
}
`;

fs.mkdirSync(APP_SKIN, { recursive: true });
fs.writeFileSync(path.join(APP_SKIN, "island-frame.css"), css, "utf8");
console.log("written:", path.join(APP_SKIN, "island-frame.css"), css.length, "chars");











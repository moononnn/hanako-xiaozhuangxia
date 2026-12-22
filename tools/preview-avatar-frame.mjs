// 小妆匣 · 头像花环预览
//
// 干什么：把花环素材按「最终显示尺寸」缩好，叠在 32px 头像占位圆上，
// 旁边画一条气泡边，用来肉眼判断花环有没有顶到消息框、环体糊不糊。
// 预览按 CSS 像素 ×4 放大（nearest 放大，直接模拟屏幕上的像素感）。
//
// 用法：node preview-avatar-frame.mjs <输出png> <旧图:旧尺寸> <新图:新尺寸> [...]
//   例：node preview-avatar-frame.mjs out.png assets/skin/frame-hana.png:48 assets/skin/frame-hana-thin.png:44

import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("L:/小花的git工作台/preview/node_modules/sharp");

const [, , dst, ...specs] = process.argv;
if (!dst || specs.length === 0) {
  console.error("用法：node preview-avatar-frame.mjs <输出> <图:尺寸> [...]");
  process.exit(2);
}

const ZOOM = 4;
const HEAD = 32;          // 宿主头像直径
const CELL_W = 260;       // 每个样例的宽度（CSS px）
const CELL_H = 64;
const GAP = 8;            // 头像与气泡之间的间距（保守估计）

async function renderCell(spec) {
  const [file, sizeArg, shapeArg] = spec.split(":");
  const square = (shapeArg || "").toLowerCase() === "square";
  const ring = Number(sizeArg);
  const ringBuf = await sharp(file)
    .resize(ring, ring, { fit: "fill", kernel: "lanczos3" })
    .png()
    .toBuffer();
  const headSvg = square
    ? `<rect x="1" y="1" width="${HEAD - 2}" height="${HEAD - 2}" fill="#b9b2a4" stroke="#8d8577" stroke-width="1"/>`
    : `<circle cx="${HEAD / 2}" cy="${HEAD / 2}" r="${HEAD / 2 - 1}" fill="#b9b2a4" stroke="#8d8577" stroke-width="1"/>`;

  const cell = await sharp({
    create: { width: CELL_W, height: CELL_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
  })
    .composite([
      // 头像占位：灰圆或灰方块（Code 页伙伴头像是方形的）
      {
        input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${HEAD}" height="${HEAD}">${headSvg}</svg>`),
        left: 8,
        top: 8
      },
      // 花环：左/顶上浮 (ring - HEAD) / 2，与 CSS 的负偏移一致
      { input: ringBuf, left: 8 - (ring - HEAD) / 2, top: 8 - (ring - HEAD) / 2 },
      // 气泡：从「头像右缘 + GAP」开始
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL_W - HEAD - GAP - 20}" height="26"><rect x="0" y="0" width="${
            CELL_W - HEAD - GAP - 21
          }" height="26" rx="6" fill="#cfe0b9"/></svg>`
        ),
        left: 8 + HEAD + GAP,
        top: 12
      },
      // 名字占位：头像右侧的短横
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="4"><rect width="30" height="4" rx="2" fill="#9a9384"/></svg>`
        ),
        left: 8 + HEAD + 14,
        top: 6
      }
    ])
    .png()
    .toBuffer();

  return sharp(cell).resize(CELL_W * ZOOM, CELL_H * ZOOM, { kernel: "nearest" }).png().toBuffer();
}

const cells = [];
for (const spec of specs) cells.push(await renderCell(spec));

const W = CELL_W * ZOOM;
const H = CELL_H * ZOOM;
await sharp({
  create: { width: W * cells.length, height: H, channels: 4, background: { r: 247, g: 243, b: 232, alpha: 1 } }
})
  .composite(cells.map((buf, i) => ({ input: buf, left: i * W, top: 0 })))
  .png()
  .toFile(dst);

console.log("已写出:", dst, `${W * cells.length}x${H}`);
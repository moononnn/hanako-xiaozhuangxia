// 小妆匣 · 生图素材处理
//
// 干什么：把生图工具出的 PNG 收拾成能直接当 CSS 背景用的素材：
//   1. 底色是白的就抠掉（从四边漫水填，白色的雏菊和铃铛被描边包着，不会被误伤）
//   2. 裁到内容边界（sharp.trim）
//   3. 缩到指定宽度
//
// 用法：node prep-asset.mjs <源图> <输出> <目标宽度>

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("L:/小花的git工作台/preview/node_modules/sharp");

const [, , src, dst, widthArg] = process.argv;
if (!src || !dst) {
  console.error("用法：node prep-asset.mjs <源图> <输出> [宽度]");
  process.exit(2);
}
const targetWidth = Number(widthArg || 1200);
const TOL = 30;

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = data.length ? info : {};
const at = (x, y) => { const i = (y * W + x) * C; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
const setA = (x, y, a) => { data[i3(y, x)] = a; };
const i3 = (y, x) => (y * W + x) * C + 3;

const near = (a, b, tol = TOL) =>
  Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

function flood(sx, sy, target) {
  const stack = [[sx, sy]];
  const seen = new Uint8Array(W * H);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const k = y * W + x;
    if (seen[k]) continue;
    seen[k] = 1;
    const p = at(x, y);
    if (!near(p, target)) continue;
    data[i3(y, x)] = 0;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
}

const corner = at(0, 0);
const opaqueWhite = corner[3] > 200 && corner[0] > 238 && corner[1] > 238 && corner[2] > 238;
if (opaqueWhite) {
  console.log("白底，抠掉");
  for (let x = 0; x < W; x++) { flood(x, 0, corner); flood(x, H - 1, corner); }
  for (let y = 0; y < H; y++) { flood(0, y, corner); flood(W - 1, y, corner); }
}

fs.mkdirSync(path.dirname(dst), { recursive: true });
await sharp(data, { raw: { width: W, height: H, channels: C } })
  .trim({ threshold: 12 })
  .resize({ width: targetWidth, withoutEnlargement: false })
  .png({ compressionLevel: 9 })
  .toFile(dst);

const m = await sharp(dst).metadata();
console.log("已写出:", dst, `${m.width}x${m.height}`, fs.statSync(dst).size, "bytes");

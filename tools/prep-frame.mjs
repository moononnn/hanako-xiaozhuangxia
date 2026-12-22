// 小妆匣 · 头像框图处理
//
// 干什么：生图工具出的 PNG 常常带一整块底色，我们要的是"中间镂空的环"。
// 所以做两件事：
//   1. 从四边往里漫水填充，把连着边的底色抠成透明（不伤环上自己的奶白）
//   2. 如果正中间还是实心的，再从中心点漫水填一次，把它挖空
// 最后裁成正方形、缩到 512、存成 themes/frame-*.png
//
// 用法：node prep-frame.mjs <源图> <输出>

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("L:/小花的git工作台/preview/node_modules/sharp");

const [, , src, dst] = process.argv;
if (!src || !dst) {
  console.error("用法：node prep-frame.mjs <源图> <输出>");
  process.exit(2);
}

const TOL = 34;          // 颜色距离容差
const SIZE = 512;

const img = sharp(src).ensureAlpha();
const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = info;

const at = (x, y) => {
  const i = (y * W + x) * C;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
};
const setAlpha = (x, y, a) => {
  const i = (y * W + x) * C;
  data[i + 3] = a;
};

const near = (a, b, tol = TOL) =>
  Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

/** 从起点做容差漫水填充，把命中的像素 alpha 清零 */
function flood(sx, sy, seed) {
  const stack = [[sx, sy]];
  const seen = new Uint8Array(W * H);
  const target = seed || at(sx, sy);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const k = y * W + x;
    if (seen[k]) continue;
    seen[k] = 1;
    const p = at(x, y);
    if (!near(p, target)) continue;
    setAlpha(x, y, 0);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return seen;
}

// 1) 四角取底色，作为容差参照
const corners = [at(0, 0), at(W - 1, 0), at(0, H - 1), at(W - 1, H - 1)];
const bg = corners[0];
console.log("角上底色:", bg.slice(0, 3).join(","));

// 2) 从四条边的每个像素往里漫水，去掉所有连着边的底色
for (let x = 0; x < W; x++) { flood(x, 0, bg); flood(x, H - 1, bg); }
for (let y = 0; y < H; y++) { flood(0, y, bg); flood(W - 1, y, bg); }

// 3) 中间如果还是实心的，从中心再挖一次（中央底色可能和角上略有差异）
const cx = Math.floor(W / 2), cy = Math.floor(H / 2);
const center = at(cx, cy);
if (center[3] > 8) {
  const cbg = [center[0], center[1], center[2]];
  if (near(cbg, bg, 60) || cbg.every((v) => v > 235)) {
    console.log("中心是实底色，挖掉:", cbg.join(","));
    flood(cx, cy, cbg);
  }
}

// 4) 输出：正方形缩放 + 透明 PNG
const side = Math.min(W, H);
await sharp(data, { raw: { width: W, height: H, channels: C } })
  .extract({ left: Math.floor((W - side) / 2), top: Math.floor((H - side) / 2), width: side, height: side })
  .resize(SIZE, SIZE, { fit: "fill" })
  .png({ compressionLevel: 9 })
  .toFile(dst);

const meta = await sharp(dst).metadata();
console.log("已写出:", dst, meta.width + "x" + meta.height, "alpha:", meta.hasAlpha);

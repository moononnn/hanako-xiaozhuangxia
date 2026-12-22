// 小妆匣 · 头像框图处理（紧版）
//
// 和 prep-frame.mjs 的区别：prep-frame 直接取正方形缩放，生图如果四周留了白边，
// 花环实际外径就比画布小，显示时既显小又显粗（按 48px 缩放，内容只占 40px）。
// 这个版本多两步：先 trim 到内容边界，再把内容居中铺满正方形。
// 这样「素材外径 = CSS 里写的尺寸」，环体厚度好算。
//
// 用法：node prep-frame-tight.mjs <源图> <输出> [尺寸=512]

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const sharp = require("L:/小花的git工作台/preview/node_modules/sharp");

const [, , src, dst, sizeArg] = process.argv;
if (!src || !dst) {
  console.error("用法：node prep-frame-tight.mjs <源图> <输出> [尺寸]");
  process.exit(2);
}
const SIZE = Number(sizeArg || 512);
const TOL = 34;

const base = sharp(src).ensureAlpha();
const { data, info } = await base.raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels: C } = info;

const at = (x, y) => {
  const i = (y * W + x) * C;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
};
const setAlpha = (x, y, a) => {
  data[(y * W + x) * C + 3] = a;
};
const near = (a, b, tol = TOL) =>
  Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol && Math.abs(a[2] - b[2]) <= tol;

// 一次分配、所有漫水共用：2K 图按边逐像素调 flood 时，每次新建 seen 会吃掉几十 GB 内存
const seen = new Uint8Array(W * H);
function flood(sx, sy, seed) {
  const stack = [[sx, sy]];
  const target = seed || at(sx, sy);
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const k = y * W + x;
    if (seen[k]) continue;
    seen[k] = 1;
    if (!near(at(x, y), target)) continue;
    setAlpha(x, y, 0);
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
}

const corners = [at(0, 0), at(W - 1, 0), at(0, H - 1), at(W - 1, H - 1)];
const bg = corners[0];
console.log("角上底色:", bg.slice(0, 3).join(","), "alpha", bg[3]);

// 1) 去掉连着边的底色
for (let x = 0; x < W; x++) { flood(x, 0, bg); flood(x, H - 1, bg); }
for (let y = 0; y < H; y++) { flood(0, y, bg); flood(W - 1, y, bg); }

// 2) 中心如果还实心，从中心挖
const cx = Math.floor(W / 2), cy = Math.floor(H / 2);
const center = at(cx, cy);
if (center[3] > 8) {
  const cbg = [center[0], center[1], center[2]];
  if (near(cbg, bg, 60) || cbg.every((v) => v > 235)) {
    console.log("中心是实底色，挖掉:", cbg.join(","));
    flood(cx, cy, cbg);
  }
}

const trimmedBuf = await sharp(data, { raw: { width: W, height: H, channels: C } })
  .png()
  .trim({ threshold: 12 })
  .toBuffer();
const trimmedMeta = await sharp(trimmedBuf).metadata();
const tw = trimmedMeta.width, th = trimmedMeta.height;
const side = Math.max(tw, th);
console.log("内容边界:", `${tw}x${th}`, "→ 正方形", side);

// 3) 等比缩到 SIZE 正中（contain 留透明边，不变形也不丢内容）
const out = await sharp(trimmedBuf)
  .resize(SIZE, SIZE, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png({ compressionLevel: 9 })
  .toBuffer();

fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, out);

// 4) 报告环体几何：中线不透明段 → 环宽、中心洞
const meta = await sharp(out).metadata();
const raw2 = await sharp(out).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const m2 = raw2.info, d2 = raw2.data;
const alphaAt = (x, y) => d2[(y * m2.width + x) * m2.channels + 3];
const mid = m2.height >> 1;
const segs = [];
let run = null;
for (let x = 0; x < m2.width; x++) {
  const v = alphaAt(x, mid) > 40;
  if (v && !run) run = [x, x];
  else if (v) run[1] = x;
  else if (run) { segs.push(run); run = null; }
}
if (run) segs.push(run);
const hole = segs.length >= 2 ? segs[1][0] - segs[0][1] - 1 : null;
console.log("已写出:", dst, `${meta.width}x${meta.height}`, fs.statSync(dst).size, "bytes");
console.log("中线不透明段:", JSON.stringify(segs), "中心洞直径:", hole, `(${hole ? (hole / m2.width * 100).toFixed(1) : "?"}%)`);
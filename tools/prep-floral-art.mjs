// 小妆匣 · 花带素材后处理
//
// 生图出来的花带是「奶油底 / 白底 + 一条细藤」。要用作伪元素背景，底必须变透明。
// 跟 prep-bubble-art.mjs 一样从四边漫水，区别在「什么算背景」：
// 气泡那版写死纯白容差 16；天气花带的底常是淡奶油（FDF8EC 一类），
// 而且藤上压着**比底更白**的雪——按「比白差多少」判断会把雪一起抠掉。
// 所以这里从四角采样取背景色，再用色差容差漫水：
// 雪和背景都接近白，但雪边缘有灰蓝阴影挡住漫水，雪本体被阴影圈住就保得住。
//
// 用法：node prep-floral-art.mjs <输入.png> <输出.png> [容差=12]

import path from 'node:path';
import fsp from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('L:/小花的git工作台/preview/node_modules/sharp');

const [, , src, dst, tolArg] = process.argv;
if (!src || !dst) {
  console.error('用法：node prep-floral-art.mjs <输入.png> <输出.png> [容差=12]');
  process.exit(2);
}
const TOL = Number(tolArg) > 0 ? Number(tolArg) : 12;

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels } = info;
const px = data;
const at = (i, c) => px[i * channels + c];
const alphaAt = (i) => px[i * channels + 3];

// 四角各取 8×8 的中位色当背景色
function cornerMedian(cx, cy) {
  const vals = [[], [], []];
  for (let y = cy; y < cy + 8; y += 1) {
    for (let x = cx; x < cx + 8; x += 1) {
      const i = y * W + x;
      for (let c = 0; c < 3; c += 1) vals[c].push(at(i, c));
    }
  }
  return vals.map((list) => list.sort((a, b) => a - b)[list.length >> 1]);
}
const corners = [cornerMedian(0, 0), cornerMedian(W - 8, 0), cornerMedian(0, H - 8), cornerMedian(W - 8, H - 8)];
const bg = [0, 1, 2].map((c) => corners.map((v) => v[c]).sort((a, b) => a - b)[2]);

function isBackground(i) {
  return Math.abs(at(i, 0) - bg[0]) <= TOL
    && Math.abs(at(i, 1) - bg[1]) <= TOL
    && Math.abs(at(i, 2) - bg[2]) <= TOL;
}

const seen = new Uint8Array(W * H);
const stack = [];
const push = (x, y) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = y * W + x;
  if (seen[i]) return;
  if (!isBackground(i)) return;
  seen[i] = 1;
  stack.push(i);
};
for (let x = 0; x < W; x += 1) { push(x, 0); push(x, H - 1); }
for (let y = 0; y < H; y += 1) { push(0, y); push(W - 1, y); }
let cleared = 0;
while (stack.length) {
  const i = stack.pop();
  const x = i % W;
  const y = (i - x) / W;
  px[i * channels + 3] = 0;
  cleared += 1;
  push(x - 1, y); push(x + 1, y); push(x, y - 1); push(x, y + 1);
}

let minX = W, minY = H, maxX = -1, maxY = -1;
for (let y = 0; y < H; y += 1) {
  for (let x = 0; x < W; x += 1) {
    if (alphaAt(y * W + x) > 8) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}
if (maxX < 0) {
  console.error('整张图都被抠掉了，停手（试试把容差调小）');
  process.exit(1);
}
const pad = 2;
minX = Math.max(0, minX - pad);
minY = Math.max(0, minY - pad);
maxX = Math.min(W - 1, maxX + pad);
maxY = Math.min(H - 1, maxY + pad);
const cropW = maxX - minX + 1;
const cropH = maxY - minY + 1;

await sharp(px, { raw: { width: W, height: H, channels } })
  .extract({ left: minX, top: minY, width: cropW, height: cropH })
  .png({ compressionLevel: 9 })
  .toFile(dst);

const size = await sharp(dst).metadata();
console.log(JSON.stringify({
  dst: path.basename(dst),
  background: bg.join(','),
  tolerance: TOL,
  size: `${size.width}x${size.height}`,
  bytes: fsp.statSync(dst).size,
  clearedPixels: cleared,
}, null, 2));

// 小妆匣 · 气泡素材后处理
//
// 生图出来的是「白底 + 气泡壳」。要用作 border-image，白底必须变透明，
// 否则气泡外面会糊一圈白边。做法：从画布四边做连通域漫水填充，
// 只把「跟外面连着的白」变透明——气泡内里的奶油色被描边圈住，不会被抠掉，
// 靠边的小角色（鸭子、木钉）也保得住。
//
// 用法：node prep-bubble-art.mjs <输入.png> <输出.png>
// 结尾会打印裁切后的尺寸和推荐的九切片像素，方便写 CSS。

import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('L:/小花的git工作台/preview/node_modules/sharp');

const [, , src, dst] = process.argv;
if (!src || !dst) {
  console.error('用法：node prep-bubble-art.mjs <输入.png> <输出.png>');
  process.exit(2);
}

const WHITE_TOL = 16; // 跟纯白差多少以内算「白」

const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H, channels } = info;
const px = data;
const alphaAt = (i) => px[i * channels + 3];

function isWhiteish(i) {
  const r = px[i * channels];
  const g = px[i * channels + 1];
  const b = px[i * channels + 2];
  return 255 - r < WHITE_TOL && 255 - g < WHITE_TOL && 255 - b < WHITE_TOL;
}

// 从四边漫水：只处理跟边界连通的白色
const seen = new Uint8Array(W * H);
const stack = [];
const push = (x, y) => {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = y * W + x;
  if (seen[i]) return;
  if (!isWhiteish(i)) return;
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

// 裁掉四周全透明的边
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
  console.error('整张图都被抠掉了，停手');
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

const size = (await sharp(dst).metadata());
console.log(JSON.stringify({
  dst: path.basename(dst),
  size: `${size.width}x${size.height}`,
  bytes: (await import('node:fs')).statSync(dst).size,
  clearedPixels: cleared,
}, null, 2));

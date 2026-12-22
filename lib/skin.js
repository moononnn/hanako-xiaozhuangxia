// 小妆匣 · 皮肤层安装
//
// 做什么：把「背景图 + 遮罩层」这两样塞进当前激活的 renderer 目录，
// 只在指定主题（themeId）被选中时生效，不碰 Hana 的安装目录。
//
// 为什么不用官方主题变量：用户主题的变量表里没有图片槽位，
// 服务端编译 CSS 时 --bg-texture 写死的 none，图进不去。
// 所以颜色走官方自定义主题，背景图走这一层薄薄的补丁。
//
// 所有文件操作走 ctx.resources（App 后端的 node:fs 被权限模型挡着）。

import path from 'node:path';
import { localRef, readText, exists } from './paths.js';

export const OVERLAY_CSS = 'dongsen-overlay.css';
export const WALLPAPER = 'dongsen-wallpaper.png';

const ANCHOR = '<link rel="stylesheet" href="themes/warm-paper.css" id="themeSheet">';

/** 生成遮罩层 CSS */
export function buildOverlayCss({ themeId, veilColor, veilOpacity }) {
  const r = parseInt(veilColor.slice(1, 3), 16);
  const g = parseInt(veilColor.slice(3, 5), 16);
  const b = parseInt(veilColor.slice(5, 7), 16);
  const veilRgba = `rgba(${r}, ${g}, ${b}, ${veilOpacity})`;
  return `/*
 * 小妆匣 · 背景层
 * 由「小妆匣」生成，手改了下次应用会被覆盖。
 * 生效主题：${themeId}
 */

html[data-theme^="custom:"],
html[data-theme-revision] {
    --island-veil-rgba: ${veilRgba};
    background-image:
        linear-gradient(var(--island-veil-rgba), var(--island-veil-rgba)),
        url("${WALLPAPER}");
    background-size: cover, cover;
    background-position: center center, center center;
    background-repeat: no-repeat, no-repeat;
    background-color: ${veilColor};
}

html[data-theme^="custom:"] body,
html[data-theme-revision] body {
    background-color: transparent !important;
    background-image: none !important;
}

html[data-theme^="custom:"] .sidebar,
html[data-theme-revision] .sidebar {
    background-color: color-mix(in srgb, var(--sidebar-bg) 72%, transparent) !important;
    backdrop-filter: blur(2px);
}
`;
}

export async function isInstalled(resources, rendererDir) {
  if (!rendererDir) return false;
  try {
    const cssOk = await exists(resources, path.join(rendererDir, 'themes', OVERLAY_CSS));
    if (!cssOk) return false;
    const imgOk = await exists(resources, path.join(rendererDir, 'themes', WALLPAPER));
    if (!imgOk) return false;
    const html = await readText(resources, path.join(rendererDir, 'index.html'));
    return html.includes(OVERLAY_CSS);
  } catch {
    return false;
  }
}

/** 装进指定 renderer 目录。幂等：只会覆盖自己那两个文件，index.html 只插一次。 */
export async function install(resources, { rendererDir, wallpaperPath, themeId, veilColor, veilOpacity }) {
  if (!rendererDir) throw new Error('没有拿到 renderer 目录');

  const themesDir = path.join(rendererDir, 'themes');
  if (!(await exists(resources, themesDir))) throw new Error(`renderer 里没有 themes 目录：${themesDir}`);
  if (!(await exists(resources, wallpaperPath))) throw new Error(`找不到底图：${wallpaperPath}`);

  // 图片：同源复制。失败时退回「读出来再写一遍」。
  try {
    await resources.copy(localRef(wallpaperPath), localRef(path.join(themesDir, WALLPAPER)));
  } catch {
    const bytes = await resources.read(localRef(wallpaperPath));
    await resources.write(localRef(path.join(themesDir, WALLPAPER)), bytes);
  }

  await resources.write(
    localRef(path.join(themesDir, OVERLAY_CSS)),
    buildOverlayCss({ themeId, veilColor, veilOpacity })
  );

  const indexPath = path.join(rendererDir, 'index.html');
  const html = await readText(resources, indexPath);
  if (!html.includes(OVERLAY_CSS)) {
    if (!html.includes(ANCHOR)) {
      throw new Error('index.html 结构和预期不符，没有找到 themeSheet 那一行，先停下不改');
    }
    const backup = `${indexPath}.bak-island`;
    if (!(await exists(resources, backup))) {
      await resources.write(localRef(backup), html);
    }
    const next = html.replace(ANCHOR, `${ANCHOR}\n    <link rel="stylesheet" href="themes/${OVERLAY_CSS}">`);
    await resources.write(localRef(indexPath), next);
  }

  return { ok: true, rendererDir };
}

/** 只重写 CSS，不动 index.html（调遮罩时用） */
export async function writeOverlayCss(resources, { rendererDir, themeId, veilColor, veilOpacity }) {
  if (!rendererDir) throw new Error('没有拿到 renderer 目录');
  const cssPath = path.join(rendererDir, 'themes', OVERLAY_CSS);
  if (!(await exists(resources, cssPath))) return { ok: false, reason: 'not-installed' };
  await resources.write(localRef(cssPath), buildOverlayCss({ themeId, veilColor, veilOpacity }));
  return { ok: true };
}

/** 摘掉：删两个文件、从 index.html 去掉那一行 */
export async function uninstall(resources, { rendererDir }) {
  if (!rendererDir) throw new Error('没有拿到 renderer 目录');
  const themesDir = path.join(rendererDir, 'themes');
  for (const file of [OVERLAY_CSS, WALLPAPER]) {
    const p = path.join(themesDir, file);
    if (await exists(resources, p)) await resources.delete(localRef(p));
  }
  const indexPath = path.join(rendererDir, 'index.html');
  if (await exists(resources, indexPath)) {
    const html = await readText(resources, indexPath);
    const next = html
      .split('\n')
      .filter((line) => !line.includes(OVERLAY_CSS))
      .join('\n');
    await resources.write(localRef(indexPath), next);
  }
  return { ok: true };
}

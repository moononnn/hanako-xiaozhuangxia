// 小妆匣 · 主题风格登记表（2026-12-18 新增）
//
// 小妆匣现在有两套自己的皮肤：奶油海岛「微风岛」和像素田园「东篱下」；
// 页面、设置、图库和 CSS 都按这张表来认风格，别再往代码里写死某一个主题 id。
// `legacy: true` 的那套（dongsen）继续用它原来的顶层设置字段（color / opacities / wallpaper…），
// 其余风格各自存在 settings.styles[主题id] 里，结构相同。
//
// 字段：
//   id            主题 id，与 Hana themes 目录注册的名字一致（html[data-theme="…"]）
//   name          设置页里显示的整名
//   short         分段切换上的短名
//   series        这一套的系列说法（“海岛系列 / 田园系列”）
//   original      没选壁纸时，图库里“原来的…”那一格的名字
//   originalAsset 那张原始底图在 App 里的路径（带 / 的相对路径，页面通过鉴权接口自己取 blob）
//   cssOriginal   渲染层里默认壁纸的地址；不填时用 App 的上传地址（带 token）
//   defaultColor / defaultOpacity  新装时的初始遮罩色与浓淡
export const THEMES = Object.freeze([
  Object.freeze({
    id: 'dongsen', legacy: true,
    name: '微风岛', short: '微风岛', series: '海岛系列',
    original: '原来的小岛', originalAsset: 'ui/assets/wallpaper.jpg',
    defaultColor: '#F5EDDC', defaultOpacity: 0.62
  }),
  Object.freeze({
    id: 'dongli',
    name: '东篱下', short: '东篱下', series: '田园系列',
    original: '原来的农场', originalAsset: 'ui/assets/wallpaper-dongli.webp',
    cssOriginal: 'themes/dongli-wallpaper.png',
    defaultColor: '#FDF9EE', defaultOpacity: 0.78
  })
]);

// 需要单独存样式设置的非旧版风格（旧版 dongsen 继续用顶层字段，兼容老窗口与老设置文件）。
export const EXTRA_STYLES = Object.freeze(THEMES.filter(t => !t.legacy).map(t => t.id));

// 登记表里所有风格的 id；设置里记住「最近查看的风格」时按它校验。
export const THEME_IDS = Object.freeze(THEMES.map(t => t.id));

export function themeById(id) {
  return THEMES.find(t => t.id === id) || null;
}

export function defaultStyleFor(id) {
  const theme = themeById(id);
  if (!theme || theme.legacy) return null;
  return {
    color: theme.defaultColor,
    codeColor: theme.defaultColor,
    casualColor: theme.defaultColor,
    opacities: { chat: theme.defaultOpacity, code: theme.defaultOpacity, casual: theme.defaultOpacity },
    wallpaper: null, codeWallpaper: null, casualWallpaper: null
  };
}

// 设置与自选壁纸仅存在 App 自己的 dataDir；内置图库由 App 自己的素材目录提供。
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { EXTRA_STYLES, THEME_IDS, defaultStyleFor } from './themes.mjs';

const extraDefaults = () => {
  const styles = {};
  for (const id of EXTRA_STYLES) styles[id] = defaultStyleFor(id);
  return styles;
};

export const DEFAULT_PREFERENCES = Object.freeze({
  color: '#F5EDDC', opacities: { chat: 0.62, code: 0.62, casual: 0.62 },
  avatars: true, garland: true, wallpaper: null,
  codeColor: '#F5EDDC', codeWallpaper: null,
  // 闲聊页（侧栏「闲聊」那个页面 + 闲聊小窗）自己的一套背景，旧配置/旧窗口不带时沿用聊天页。
  casualColor: '#F5EDDC', casualWallpaper: null,
  // 天气装饰：auto 跟着拾光记当天的天气走，rain / snow 手动预览，off 关掉。
  sky: 'auto',
  // 欢迎页大头像装饰（东篱下）：hat 斜戴草帽 / badge 徽章 / basket 小篮子 / off 关掉。
  welcome: 'hat',
  // 欢迎页大头像装饰（微风岛）：crown 水彩花冠+蝴蝶 / shell 贝壳海浪边 / off 关掉。
  welcomeDongsen: 'off',
  // 小妆匣自己的气泡样式（纸卡/装饰）：按页分别开关，开着的那一页套小妆匣主题的气泡，
  // 关着的那一页不往气泡上注入任何样式，把气泡让给知意里挑的气泡皮肤（2026-12-22 改成按页）。
  bubbles: { chat: true, code: true, casual: true },
  // 设置页最近查看的那一套风格（切换风格后保存，下次打开还停在那一套）。
  activeTheme: 'dongsen',
  // 其他风格（当前东篱下）的壁纸、遮罩与浓淡；结构同顶层那套，各风格独立。
  styles: extraDefaults()
});
export const SKY_MODES = Object.freeze(['auto', 'rain', 'snow', 'off']);
export const WELCOME_MODES = Object.freeze(['hat', 'badge', 'basket', 'off']);
export const WELCOME_DONGSEN_MODES = Object.freeze(['crown', 'shell', 'off']);
export const BUBBLE_PAGES = Object.freeze(['chat', 'code', 'casual']);

/** 旧版 bubbles 是布尔值（true/false 全部页），新版按页存对象；读设置/调 CSS 时统一成 { chat, code, casual }。 */
export function normalizeBubbleSettings(value) {
  if (typeof value === 'boolean') return { chat: value, code: value, casual: value };
  const src = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return { chat: src.chat !== false, code: src.code !== false, casual: src.casual !== false };
}
const clone = (value) => JSON.parse(JSON.stringify(value));
const MAX_IMAGE_BYTES = 1024 * 1024;

function checkWebpSize(image) {
  const chunk = image.toString('ascii', 12, 16);
  let width, height;
  if (image.length >= 30 && chunk === 'VP8X') {
    if (image[20] & 2) throw new Error('请使用静态壁纸');
    width = 1 + image.readUIntLE(24, 3); height = 1 + image.readUIntLE(27, 3);
  } else if (image.length >= 30 && chunk === 'VP8 ' && image.toString('hex', 23, 26) === '9d012a') {
    width = image.readUInt16LE(26) & 0x3fff; height = image.readUInt16LE(28) & 0x3fff;
  } else if (image.length >= 25 && chunk === 'VP8L' && image[20] === 0x2f) {
    const bits = image.readUInt32LE(21); width = 1 + (bits & 0x3fff); height = 1 + ((bits >>> 14) & 0x3fff);
  }
  if (!width || !height || width > 4096 || height > 4096 || width * height > 8000000) throw new Error('壁纸分辨率无效或过大');
}

function validateStyle(input, previous, wallpapers) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('风格设置格式不正确');
  if (!/^#[0-9a-f]{6}$/i.test(input.color || '')) throw new Error('请选择有效的颜色');
  const opacities = {};
  for (const page of ['chat', 'code']) {
    const value = input.opacities?.[page];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new Error('背景浓淡超出范围');
    opacities[page] = Math.round(value * 100) / 100;
  }
  // 闲聊页浓淡是后加的：带了就按数字校，没带（旧窗口/旧配置）沿用上次，再没有就跟聊天页走。
  const prevOpacities = previous && previous.opacities && typeof previous.opacities === 'object' ? previous.opacities : {};
  const casualGiven = input.opacities && Object.hasOwn(input.opacities, 'casual') ? input.opacities.casual : undefined;
  if (casualGiven !== undefined && (typeof casualGiven !== 'number' || !Number.isFinite(casualGiven) || casualGiven < 0 || casualGiven > 1)) throw new Error('背景浓淡超出范围');
  opacities.casual = casualGiven !== undefined ? Math.round(casualGiven * 100) / 100 : (typeof prevOpacities.casual === 'number' ? Math.round(prevOpacities.casual * 100) / 100 : opacities.chat);
  const codeColor = Object.hasOwn(input, 'codeColor') ? input.codeColor : previous.codeColor ?? input.color;
  if (!/^#[0-9a-f]{6}$/i.test(codeColor || '')) throw new Error('请选择有效的 Code 页颜色');
  const codeValue = Object.hasOwn(input, 'codeWallpaper') ? input.codeWallpaper : previous.codeWallpaper !== undefined ? previous.codeWallpaper : input.wallpaper;
  const chat = validateWallpaper(input.wallpaper, previous.wallpaper, wallpapers);
  const code = validateWallpaper(codeValue, Object.hasOwn(previous, 'codeWallpaper') ? previous.codeWallpaper : previous.wallpaper, wallpapers);
  // 闲聊页颜色/壁纸同样是后加字段：带了就校，没带沿用上次，再没有跟聊天页走（外观不变）。
  const casualColor = Object.hasOwn(input, 'casualColor') ? input.casualColor : previous.casualColor ?? input.color;
  if (!/^#[0-9a-f]{6}$/i.test(casualColor || '')) throw new Error('请选择有效的闲聊页颜色');
  const casualValue = Object.hasOwn(input, 'casualWallpaper') ? input.casualWallpaper : previous.casualWallpaper !== undefined ? previous.casualWallpaper : input.wallpaper;
  const casual = validateWallpaper(casualValue, Object.hasOwn(previous, 'casualWallpaper') ? previous.casualWallpaper : previous.wallpaper, wallpapers);
  return {
    style: { color: input.color.toUpperCase(), codeColor: codeColor.toUpperCase(), casualColor: casualColor.toUpperCase(), opacities, wallpaper: chat.wallpaper, codeWallpaper: code.wallpaper, casualWallpaper: casual.wallpaper },
    images: [chat, code, casual]
  };
}

export function validatePreferences(input, previous = DEFAULT_PREFERENCES, wallpapers = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('设置格式不正确');
  for (const key of ['avatars', 'garland']) {
    if (typeof input[key] !== 'boolean') throw new Error('花饰开关格式不正确');
  }
  // sky 是后加的字段：旧窗口提交时不带它，沿用上次的值，不静默改回 auto。
  const sky = Object.hasOwn(input, 'sky') ? input.sky : (SKY_MODES.includes(previous.sky) ? previous.sky : 'auto');
  if (!SKY_MODES.includes(sky)) throw new Error('天气装饰选项不正确');
  // welcome 也是后加字段：旧窗口提交时不带它，沿用上次的值不静默改回；已撤掉的 pals / wheat / scarf / sunflower 迁到 hat。
  const welcomeInput = Object.hasOwn(input, 'welcome') ? input.welcome : previous.welcome;
  const retiredWelcome = ['pals', 'wheat', 'scarf', 'sunflower'].includes(welcomeInput);
  const welcome = retiredWelcome ? 'hat' : (WELCOME_MODES.includes(welcomeInput) ? welcomeInput : 'hat');
  if (Object.hasOwn(input, 'welcome') && !WELCOME_MODES.includes(input.welcome) && !['pals', 'wheat', 'scarf', 'sunflower'].includes(input.welcome)) throw new Error('欢迎页头像装饰选项不正确');
  // welcomeDongsen 后加字段：旧窗口不带时沿用上次，默认 off；已撤掉的 island（小岛草坡）迁到 off。
  const senInput = Object.hasOwn(input, 'welcomeDongsen') ? input.welcomeDongsen : previous.welcomeDongsen;
  const welcomeDongsen = senInput === 'island' ? 'off' : (WELCOME_DONGSEN_MODES.includes(senInput) ? senInput : 'off');
  if (Object.hasOwn(input, 'welcomeDongsen') && !WELCOME_DONGSEN_MODES.includes(input.welcomeDongsen) && input.welcomeDongsen !== 'island') throw new Error('微风岛欢迎页头像装饰选项不正确');
  // activeTheme 也是后加字段：旧窗口/旧配置不带时沿用上次，都没有就回到微风岛；带错的直接拒。
  const themeInput = Object.hasOwn(input, 'activeTheme') ? input.activeTheme : previous.activeTheme;
  if (Object.hasOwn(input, 'activeTheme') && !THEME_IDS.includes(input.activeTheme)) throw new Error('不认识的风格');
  const activeTheme = THEME_IDS.includes(themeInput) ? themeInput : 'dongsen';
  // bubbles 后加字段：旧窗口/旧配置可能还是布尔值（true/false 全部页），新版按页存 { chat, code, casual }；
  // 旧布尔值、缺失或其它页面不带时沿用上次（无上次默认都开），带错的直接拒。
  const bubblesPrev = normalizeBubbleSettings(previous.bubbles);
  const bubblesInput = Object.hasOwn(input, 'bubbles') ? input.bubbles : previous.bubbles;
  let bubbles;
  if (typeof bubblesInput === 'boolean') {
    bubbles = normalizeBubbleSettings(bubblesInput);
  } else if (bubblesInput && typeof bubblesInput === 'object' && !Array.isArray(bubblesInput)) {
    bubbles = {};
    for (const key of Object.keys(bubblesInput)) {
      if (!BUBBLE_PAGES.includes(key)) throw new Error('气泡样式开关格式不正确');
    }
    for (const page of BUBBLE_PAGES) {
      const value = Object.hasOwn(bubblesInput, page) ? bubblesInput[page] : bubblesPrev[page];
      if (typeof value !== 'boolean') throw new Error('气泡样式开关格式不正确');
      bubbles[page] = value;
    }
  } else if (bubblesInput === undefined) {
    bubbles = bubblesPrev;
  } else {
    throw new Error('气泡样式开关格式不正确');
  }
  const legacy = validateStyle(input, previous, wallpapers);

  // 其他风格（styles）：旧窗口不带 styles 时沿用上次的值；带的话按登记表逐个校验，不认识的风格直接拒。
  if (input.styles !== undefined && (!input.styles || typeof input.styles !== 'object' || Array.isArray(input.styles))) throw new Error('风格设置格式不正确');
  const incomingStyles = input.styles || {};
  for (const key of Object.keys(incomingStyles)) {
    if (!EXTRA_STYLES.includes(key)) throw new Error('设置里包含不认识的风格');
  }
  const previousStyles = previous && previous.styles && typeof previous.styles === 'object' && !Array.isArray(previous.styles) ? previous.styles : {};
  const styles = {};
  const styleImages = [];
  for (const id of EXTRA_STYLES) {
    const prevraw = previousStyles[id];
    const base = { ...defaultStyleFor(id), ...(prevraw && typeof prevraw === 'object' && !Array.isArray(prevraw) ? prevraw : {}) };
    let candidate = base;
    if (Object.hasOwn(incomingStyles, id)) {
      const given = incomingStyles[id];
      if (!given || typeof given !== 'object' || Array.isArray(given)) throw new Error('风格设置格式不正确');
      candidate = Object.assign({}, base, given);
    }
    const checked = validateStyle(candidate, base, wallpapers);
    styles[id] = checked.style;
    for (const item of checked.images) if (item.image) styleImages.push({ wallpaper: item.wallpaper, image: item.image });
  }
  return {
    settings: {
      color: legacy.style.color, codeColor: legacy.style.codeColor, casualColor: legacy.style.casualColor, opacities: legacy.style.opacities,
      avatars: input.avatars, garland: input.garland,
      wallpaper: legacy.style.wallpaper, codeWallpaper: legacy.style.codeWallpaper, casualWallpaper: legacy.style.casualWallpaper,
      sky, welcome, welcomeDongsen, bubbles, activeTheme, styles
    },
    image: legacy.images[0].image, codeImage: legacy.images[1].image, casualImage: legacy.images[2].image, styleImages
  };
}

function validateWallpaper(value, previous, wallpapers) {
  let wallpaper = null;
  let image = null;
  if (value !== null) {
    if (!value || typeof value !== 'object') throw new Error('壁纸格式不正确');
    if (typeof value.dataUrl === 'string') {
      const match = /^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.dataUrl);
      if (!match || match[1].length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) throw new Error('请选择不超过 1MB 的处理后壁纸');
      image = Buffer.from(match[1], 'base64');
      if (image.length < 20 || image.length > MAX_IMAGE_BYTES || image.toString('ascii', 0, 4) !== 'RIFF' || image.toString('ascii', 8, 12) !== 'WEBP' || image.readUInt32LE(4) !== image.length - 8) throw new Error('壁纸不是有效的 WebP 图片');
      checkWebpSize(image);
      wallpaper = { id: createHash('sha256').update(image).digest('hex'), name: String(value.name || '自选壁纸').slice(0, 120) };
    } else if (previous && value.id === previous.id) {
      wallpaper = clone(previous);
    } else {
      const found = wallpapers.find(item => item.id === value.id);
      if (!found) throw new Error('壁纸不在图库中，请重新选择图片');
      wallpaper = { id: found.id, name: found.name };
    }
  }
  return { wallpaper, image };
}

function writeJson(file, value) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', 'utf8');
    fs.renameSync(temporary, file);
  } catch (error) {
    // 仅清理由这次写入生成的临时文件，不动原配置和旧壁纸。
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
}

export function createPreferencesStore(dataDir, { builtinDir } = {}) {
  if (!dataDir || !path.isAbsolute(dataDir)) throw new Error('未取得小妆匣数据目录');
  const file = path.join(dataDir, 'appearance.json');
  const imageDir = path.join(dataDir, 'wallpapers');
  const builtins = builtinDir ? JSON.parse(fs.readFileSync(path.join(builtinDir, 'catalog.json'), 'utf8')) : [];
  if (!Array.isArray(builtins) || builtins.some(item => !/^[a-f0-9]{64}$/.test(item.id || '') || typeof item.name !== 'string' || item.name.length > 120) || new Set(builtins.map(item => item.id)).size !== builtins.length) throw new Error('内置图库清单无效');
  function read() {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      // 已保存壁纸只接受受控的内容哈希，绝不把输入当文件路径。
      for (const wallpaper of allWallpaperRefs(raw)) {
        if (wallpaper && !/^[a-f0-9]{64}$/.test(wallpaper.id || '')) throw new Error('壁纸记录损坏');
      }
      return { initialized: true, settings: validatePreferences(raw, raw).settings };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { initialized: false, settings: clone(DEFAULT_PREFERENCES) };
    }
  }
  function write(input, expectedRevision) {
    const previous = read();
    if (expectedRevision !== revision(previous)) throw Object.assign(new Error('另一处刚改过设置，请重新打开页面后再调整；当前预览仍保留。'), { status: 409 });
    const { settings, image, codeImage, casualImage, styleImages } = validatePreferences(input, previous.settings, listWallpapers());
    fs.mkdirSync(dataDir, { recursive: true });
    if (image) saveImage(settings.wallpaper, image);
    if (codeImage) saveImage(settings.codeWallpaper, codeImage);
    if (casualImage) saveImage(settings.casualWallpaper, casualImage);
    for (const item of styleImages || []) saveImage(item.wallpaper, item.image);
    writeJson(file, settings);
    const result = { initialized: true, settings };
    return { ...result, revision: revision(result) };
  }
  function saveImage(wallpaper, image) {
    if (builtins.some(item => item.id === wallpaper.id)) return;
    fs.mkdirSync(imageDir, { recursive: true });
    const imageFile = path.join(imageDir, wallpaper.id + '.webp');
    if (!fs.existsSync(imageFile)) fs.writeFileSync(imageFile, image, { flag: 'wx' });
    const metadata = path.join(imageDir, wallpaper.id + '.json');
    if (!fs.existsSync(metadata)) writeJson(metadata, { name: wallpaper.name, createdAt: Date.now() });
  }
  function listWallpapers() {
    let files;
    try { files = fs.readdirSync(imageDir); }
    catch (error) { if (error.code !== 'ENOENT') throw error; files = []; }
    const state = read().settings;
    const current = allWallpaperRefs(state);
    const uploaded = files.filter(name => /^[a-f0-9]{64}\.webp$/.test(name)).map(name => {
      const id = name.slice(0, -5);
      let metadata = {};
      try { metadata = JSON.parse(fs.readFileSync(path.join(imageDir, id + '.json'), 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      // 旧上传没有旁注也完整保留：当前图沿用名字，其余图提供可辨认的短标签。
      return { id, name: String(metadata?.name || current.find(item => item.id === id)?.name || '已存壁纸 ' + id.slice(0, 6)).slice(0, 120), source: 'saved', createdAt: Number(metadata?.createdAt) || fs.statSync(path.join(imageDir, name)).mtimeMs };
    }).filter(item => !builtins.some(builtin => builtin.id === item.id)).sort((a, b) => b.createdAt - a.createdAt);
    return [...builtins.map(item => ({ id: item.id, name: item.name, source: 'builtin', theme: item.theme || 'dongsen' })), ...uploaded];
  }
  function addWallpaper(value) {
    const { settings, image } = validatePreferences({ ...DEFAULT_PREFERENCES, wallpaper: value });
    if (!image) throw new Error('请先选择要收藏的图片');
    saveImage(settings.wallpaper, image);
    const item = listWallpapers().find(item => item.id === settings.wallpaper.id);
    return { id: item.id, name: item.name };
  }
  function wallpaper(id) {
    if (!/^[a-f0-9]{64}$/.test(id || '')) throw new Error('壁纸编号无效');
    const item = listWallpapers().find(item => item.id === id);
    if (!item) throw new Error('这张壁纸不在图库中');
    return fs.readFileSync(path.join(item.source === 'builtin' ? builtinDir : imageDir, id + '.webp'));
  }
  return { read: () => { const state = read(); return { ...state, revision: revision(state) }; }, write, wallpaper, listWallpapers, addWallpaper };
}

function revision(state) {
  return createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 24);
}

function allWallpaperRefs(settings) {
  if (!settings || typeof settings !== 'object') return [];
  const refs = [settings.wallpaper, settings.codeWallpaper, settings.casualWallpaper];
  const styles = settings.styles && typeof settings.styles === 'object' && !Array.isArray(settings.styles) ? settings.styles : {};
  for (const style of Object.values(styles)) {
    if (style && typeof style === 'object') refs.push(style.wallpaper, style.codeWallpaper, style.casualWallpaper);
  }
  return refs.filter(Boolean);
}

export function buildPreferencesCss(settings, wallpaperUrl, extraThemeImages) {
  const rgb = settings.color.slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
  const codeRgb = (settings.codeColor ?? settings.color).slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
  const casualRgb = (settings.casualColor ?? settings.color).slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
  const selector = 'html[data-theme="dongsen"]';
  // 宿主画布本身具有底色和 isolation:isolate；背景须画在其内部，不能只放到 html 后方。
  // 独立窗口没有画布时才沿用 html 层。不修改宿主布局、旧背景脚本或已有壁纸数据。
  const images = typeof wallpaperUrl === 'string' ? { chat: wallpaperUrl, code: wallpaperUrl, casual: wallpaperUrl } : wallpaperUrl;
  const image = JSON.stringify(images.chat);
  const codeImage = JSON.stringify(images.code);
  const casualImage = JSON.stringify(images.casual || images.chat);
  const canvas = '[data-chalkboard-root="true"]';
  const background = `${selector} ${canvas}::before,${selector}:not(:has(${canvas}))::before`;
  const codeBackground = `${selector}.island-page-code ${canvas}::before,${selector}.island-page-code:not(:has(${canvas}))::before`;
  // 闲聊页（主窗口侧栏「闲聊」）与闲聊小窗（quick-chat.html，独立窗口）各用自己的背景与遮罩。
  const casualBackground = `${selector}.island-page-casual ${canvas}::before,${selector}.island-page-casual:not(:has(${canvas}))::before,${selector}.island-page-quickchat ${canvas}::before,${selector}.island-page-quickchat:not(:has(${canvas}))::before`;
  let css = `\n/* 小妆匣日常设置 */\n`;
  css += `${background}{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background-image:linear-gradient(rgba(${rgb},${settings.opacities.chat}),rgba(${rgb},${settings.opacities.chat})),url(${image});background-size:cover;background-position:center;background-repeat:no-repeat;}\n`;
  css += `${codeBackground}{background-image:linear-gradient(rgba(${codeRgb},${settings.opacities.code}),rgba(${codeRgb},${settings.opacities.code})),url(${codeImage});}\n`;
  css += `${casualBackground}{background-image:linear-gradient(rgba(${casualRgb},${settings.opacities.casual ?? settings.opacities.chat}),rgba(${casualRgb},${settings.opacities.casual ?? settings.opacities.chat})),url(${casualImage});}\n`;
  // 侧栏原有的奶油纱与壁纸是单独一层，也必须跟随所选颜色和图片。
  css += `${selector} [data-isl~="fpSidebarHost"]::before{background-image:linear-gradient(rgba(${rgb},0.8),rgba(${rgb},0.8)),url(${image})!important;}\n`;
  css += `${selector}.island-page-code [data-isl~="fpSidebarHost"]::before{background-image:linear-gradient(rgba(${codeRgb},0.8),rgba(${codeRgb},0.8)),url(${codeImage})!important;}\n`;
  css += `${selector}.island-page-casual [data-isl~="fpSidebarHost"]::before,${selector}.island-page-quickchat [data-isl~="fpSidebarHost"]::before{background-image:linear-gradient(rgba(${casualRgb},0.8),rgba(${casualRgb},0.8)),url(${casualImage})!important;}\n`;
  if (!settings.avatars) css += `${selector} body [data-isl~="avatarRow"]::after{display:none!important;}\n`;
  if (!settings.garland) css += `${selector} body [data-isl~="input-wrapper"]::before,${selector} body [data-isl~="input-wrapper"]::after{display:none!important;}\n`;

  // 其他风格（当前是东篱下）：只发 CSS 变量，背景怎么画掌握在各自主题的边框层 CSS 里
  // （dongli-frame.css 的 html[data-theme="dongli"] 用 --dl-wall / --dl-veil / --dl-side-veil）。
  // 以后加新风格：在 themes.mjs 登记，再给它的边框层留同样几个变量就行。
  const extra = extraThemeImages && typeof extraThemeImages === 'object' ? extraThemeImages : {};
  for (const id of EXTRA_STYLES) {
    const style = settings.styles && settings.styles[id];
    const urls = extra[id];
    if (!style || !urls) continue;
    const sRgb = style.color.slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
    const sCodeRgb = (style.codeColor ?? style.color).slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
    const sCasualRgb = (style.casualColor ?? style.color).slice(1).match(/../g).map(v => parseInt(v, 16)).join(',');
    const sChat = JSON.stringify(urls.chat), sCode = JSON.stringify(urls.code), sCasual = JSON.stringify(urls.casual || urls.chat);
    const casualOpacity = style.opacities.casual ?? style.opacities.chat;
    css += `\n/* 小妆匣日常设置 · ${id} */\n`;
    css += `html[data-theme="${id}"]{--dl-chat-wallpaper:url(${sChat});--dl-code-wallpaper:url(${sCode});--dl-casual-wallpaper:url(${sCasual});--dl-chat-veil:rgba(${sRgb},${style.opacities.chat});--dl-code-veil:rgba(${sCodeRgb},${style.opacities.code});--dl-casual-veil:rgba(${sCasualRgb},${casualOpacity});--dl-chat-side:rgba(${sRgb},0.86);--dl-code-side:rgba(${sCodeRgb},0.86);--dl-casual-side:rgba(${sCasualRgb},0.86);}\n`;
    css += `html[data-theme="${id}"]:not(.island-page-code){--dl-wall:var(--dl-chat-wallpaper);--dl-veil:var(--dl-chat-veil);--dl-side-veil:var(--dl-chat-side);}\n`;
    css += `html[data-theme="${id}"].island-page-code{--dl-wall:var(--dl-code-wallpaper);--dl-veil:var(--dl-code-veil);--dl-side-veil:var(--dl-code-side);}\n`;
    css += `html[data-theme="${id}"].island-page-casual,html[data-theme="${id}"].island-page-quickchat{--dl-wall:var(--dl-casual-wallpaper);--dl-veil:var(--dl-casual-veil);--dl-side-veil:var(--dl-casual-side);}\n`;
  }
  return css;
}

/**
 * 把 css 里的「消息气泡」相关规则整块去掉（小妆匣自己的气泡样式开关关着时用）。
 *
 * 主题样式表里气泡相关的选择器都会带 _messageUser_ / _messageAssistant_ / md-content 这几个类名
 * （东篱下纸卡、微风岛叶饰、雨雪版调色都是），按选择器整条丢掉、其余原样保留；
 * @media/@supports 里层递归进去，@keyframes/@property 整块照留。
 */
export function stripBubbleCss(css) {
  if (typeof css !== 'string' || !css) return css;
  const bubble = /_messageUser_|_messageAssistant_|data-isl~="message(?:User|Assistant)"|md-content\b/;
  const n = css.length;
  let i = 0, out = '';
  while (i < n) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += css.slice(i, stop);
      i = stop;
      continue;
    }
    let j = i;
    while (j < n && css[j] !== '{' && css[j] !== '}') {
      if (css.startsWith('/*', j)) {
        const end = css.indexOf('*/', j + 2);
        j = end < 0 ? n : end + 2;
        continue;
      }
      j++;
    }
    if (j >= n) { out += css.slice(i); break; }
    const prelude = css.slice(i, j);
    if (css[j] === '}') { out += prelude + '}'; i = j + 1; continue; }
    let depth = 1, k = j + 1;
    while (k < n && depth > 0) {
      if (css.startsWith('/*', k)) {
        const end = css.indexOf('*/', k + 2);
        k = end < 0 ? n : end + 2;
        continue;
      }
      const ch = css[k];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      k++;
    }
    const body = css.slice(j + 1, k - 1);
    const trimmed = prelude.trim();
    if (trimmed.startsWith('@')) {
      if (/^@(?:-webkit-)?keyframes\b|^@property\b|^@font-face\b/i.test(trimmed)) {
        out += prelude + '{' + body + '}';
      } else if (/^@(?:media|supports|layer|container)\b/i.test(trimmed)) {
        out += prelude + '{' + stripBubbleCss(body) + '}';
      } else {
        out += prelude + '{' + body + '}';
      }
    } else if (!bubble.test(prelude)) {
      out += prelude + '{' + body + '}';
    }
    i = k;
  }
  return out;
}

/**
 * 按页处理气泡样式：开着的页保留主题气泡，关着的页把这些规则从那一页排除掉。
 *
 * 页面标记由 island-frame.js 打在 <html> 上：聊天页 .island-page-chat、Code 页 .island-page-code、
 * 闲聊页 .island-page-casual（闲聊小窗是 .island-page-quickchat）。所有气泡规则都挂在
 * html[data-theme="…"] 下，这里给每条气泡选择器的 html[data-theme=…] 后面补 :not(...)，
 * 让关掉的那页匹配不上；全部关掉时直接走 stripBubbleCss 整块剥掉。
 */
export function scopeBubbleCss(css, bubbles) {
  if (typeof css !== 'string' || !css) return css;
  const state = normalizeBubbleSettings(bubbles);
  if (state.chat && state.code && state.casual) return css;
  if (!state.chat && !state.code && !state.casual) return stripBubbleCss(css);
  const exclusions =
    (state.chat ? '' : ':not(.island-page-chat)') +
    (state.code ? '' : ':not(.island-page-code)') +
    (state.casual ? '' : ':not(.island-page-casual):not(.island-page-quickchat)');
  const bubble = /_messageUser_|_messageAssistant_|data-isl~="message(?:User|Assistant)"|md-content\b/;
  const n = css.length;
  let i = 0, out = '';
  while (i < n) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      out += css.slice(i, stop);
      i = stop;
      continue;
    }
    let j = i;
    while (j < n && css[j] !== '{' && css[j] !== '}') {
      if (css.startsWith('/*', j)) {
        const end = css.indexOf('*/', j + 2);
        j = end < 0 ? n : end + 2;
        continue;
      }
      j++;
    }
    if (j >= n) { out += css.slice(i); break; }
    const prelude = css.slice(i, j);
    if (css[j] === '}') { out += prelude + '}'; i = j + 1; continue; }
    let depth = 1, k = j + 1;
    while (k < n && depth > 0) {
      if (css.startsWith('/*', k)) {
        const end = css.indexOf('*/', k + 2);
        k = end < 0 ? n : end + 2;
        continue;
      }
      const ch = css[k];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      k++;
    }
    const body = css.slice(j + 1, k - 1);
    const trimmed = prelude.trim();
    if (trimmed.startsWith('@')) {
      if (/^@(?:-webkit-)?keyframes\b|^@property\b|^@font-face\b/i.test(trimmed)) {
        out += prelude + '{' + body + '}';
      } else if (/^@(?:media|supports|layer|container)\b/i.test(trimmed)) {
        out += prelude + '{' + scopeBubbleCss(body, state) + '}';
      } else {
        out += prelude + '{' + body + '}';
      }
    } else if (bubble.test(prelude)) {
      const scoped = prelude.replace(/html\[data-theme=(?:"[^"]*"|'[^']*'|[^\]]+)\]/g, (m) => m + exclusions);
      if (scoped !== prelude) out += scoped + '{' + body + '}';
    } else {
      out += prelude + '{' + body + '}';
    }
    i = k;
  }
  return out;
}

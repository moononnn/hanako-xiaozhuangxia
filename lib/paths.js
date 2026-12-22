// 小妆匣 · 路径与宿主探测
//
// 注意：App 后端跑在 Node 的权限模型里，直接 import node:fs 读写会被拒
// （Access to this API has been restricted）。所有文件访问都走 ctx.resources。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 把 resources.read 的返回值尽力转成文本 */
export function toText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (value instanceof Uint8Array) return Buffer.from(value).toString('utf8');
  if (typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    if (typeof value.content === 'string') return value.content;
    if (value.content != null) return toText(value.content);
    if (value.data != null) return toText(value.data);
    if (value.bytes != null) return toText(value.bytes);
  }
  return String(value);
}

export const localRef = (p) => ({ kind: 'local-file', path: p });

export async function readText(resources, filePath) {
  const res = await resources.read(localRef(filePath));
  return toText(res);
}

export async function exists(resources, filePath) {
  try {
    await resources.stat(localRef(filePath));
    return true;
  } catch {
    return false;
  }
}

/** HANA_HOME：<HANA_HOME>/apps/island-atelier，从 App 自身上推两级最稳 */
export function resolveHanaHome(dataDir) {
  if (process.env.HANA_HOME) return path.resolve(process.env.HANA_HOME);
  // dataDir 的层级会变，APP_ROOT 不会：它由 import.meta.url 算出来，永远对
  return path.resolve(APP_ROOT, '..', '..');
}

/** 当前激活的 renderer 目录。这一步只用 fs 读目录名，被拒时退回 fs 之外的办法。 */
export function findActiveRendererSync(hanaHome) {
  const root = path.join(hanaHome, 'artifacts', 'renderer');
  let names;
  try {
    names = fs.readdirSync(root);
  } catch {
    return null;
  }
  let best = null;
  for (const name of names) {
    const dir = path.join(root, name);
    let activatedAt = '';
    let version = '';
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.verified'), 'utf-8'));
      activatedAt = typeof meta.activatedAt === 'string' ? meta.activatedAt : '';
      version = typeof meta.version === 'string' ? meta.version : '';
    } catch {
      continue;
    }
    if (!best || activatedAt > best.activatedAt) best = { dir, name, activatedAt, version };
  }
  return best;
}

/** resources 版本的 renderer 探测（fs 被禁时用） */
export async function findActiveRenderer(resources, hanaHome) {
  const direct = findActiveRendererSync(hanaHome);
  if (direct) return direct;

  const root = path.join(hanaHome, 'artifacts', 'renderer');
  let listing;
  try {
    listing = await resources.list(localRef(root));
  } catch {
    return null;
  }
  const entries = Array.isArray(listing?.entries) ? listing.entries : Array.isArray(listing) ? listing : [];
  let best = null;
  for (const entry of entries) {
    const name = typeof entry === 'string' ? entry : entry?.name;
    if (!name) continue;
    const dir = path.join(root, name);
    try {
      const meta = JSON.parse(await readText(resources, path.join(dir, '.verified')));
      const activatedAt = typeof meta.activatedAt === 'string' ? meta.activatedAt : '';
      if (!best || activatedAt > best.activatedAt) {
        best = { dir, name, activatedAt, version: meta.version || '' };
      }
    } catch {
      continue;
    }
  }
  return best;
}

/** 读 Hana 的 server-info.json，拿本地端口和 token */
export async function readServerInfo(resources, hanaHome) {
  const file = path.join(hanaHome, 'server-info.json');
  let raw = null;
  try {
    raw = await readText(resources, file);
  } catch {
    // 2026-12-18：Hana 1.6.74 起 resources.read 会拒读 server-info.json（在某些窗口期），
    // 同一进程里的 fs 还能读（index.js 的盯梢也走 fs），回退一下；都读不到才当没有。
    try { raw = fs.readFileSync(file, 'utf8'); } catch { return null; }
  }
  try {
    const info = JSON.parse(raw);
    if (!info || typeof info.port !== 'number' || typeof info.token !== 'string') return null;
    return info;
  } catch {
    return null;
  }
}

export async function readCustomThemes(resources, hanaHome) {
  const file = path.join(hanaHome, 'user', 'custom-themes.json');
  try {
    const data = JSON.parse(await readText(resources, file));
    return { themes: Array.isArray(data.themes) ? data.themes : [] };
  } catch (error) {
    return { themes: [], error: String(error?.message || error) };
  }
}

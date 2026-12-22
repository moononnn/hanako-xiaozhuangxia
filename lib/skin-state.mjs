// 小妆匣 · 皮肤启停状态
//
// 只存在 App 自己的 dataDir。自检读它来决定「要不要装回」：
// 用户按过停用，就老老实实待着，别下次开机又给人装回去。
import fs from 'node:fs';
import path from 'node:path';

const FILE = 'skin-state.json';

export function readSkinState(dataDir) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(dataDir, FILE), 'utf8'));
    return { enabled: raw.enabled !== false, updatedAt: Number(raw.updatedAt) || 0 };
  } catch {
    return { enabled: true, updatedAt: 0 };
  }
}

export function writeSkinState(dataDir, enabled) {
  const state = { enabled: !!enabled, updatedAt: Date.now() };
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, FILE);
  const temporary = file + '.tmp';
  try {
    fs.writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(temporary, file);
  } catch (error) {
    try { fs.unlinkSync(temporary); } catch {}
    throw error;
  }
  return state;
}

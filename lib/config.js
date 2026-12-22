// 小妆匣 · 配置（遮罩参数 + 当前管的是哪个主题）

import fs from 'node:fs';
import path from 'node:path';

export const DEFAULTS = Object.freeze({
  themeId: 'custom:f89a23cd-0302-4cae-9177-43cea78c7501',
  veilColor: '#F5EDDC',
  veilOpacity: 0.68
});

const HEX = /^#[0-9a-fA-F]{6}$/;

function clampOpacity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULTS.veilOpacity;
  return Math.min(0.95, Math.max(0.05, Math.round(n * 100) / 100));
}

export function normalizeConfig(input, base = DEFAULTS) {
  const out = { ...base };
  if (!input || typeof input !== 'object') return out;

  if (typeof input.themeId === 'string' && /^custom:[0-9a-fA-F-]{36}$/.test(input.themeId.trim())) {
    out.themeId = input.themeId.trim();
  }
  if (typeof input.veilColor === 'string' && HEX.test(input.veilColor.trim())) {
    out.veilColor = input.veilColor.trim().toUpperCase();
  }
  if (input.veilOpacity !== undefined) {
    out.veilOpacity = clampOpacity(input.veilOpacity);
  }
  return out;
}

export function createConfigStore(dataDir) {
  const file = path.join(dataDir, 'config.json');

  function read() {
    try {
      const raw = fs.readFileSync(file, 'utf-8');
      return normalizeConfig(JSON.parse(raw));
    } catch {
      return { ...DEFAULTS };
    }
  }

  function write(patch) {
    const next = normalizeConfig(patch, read());
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, 'utf-8');
    return next;
  }

  return { file, read, write };
}

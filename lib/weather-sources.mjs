// 小妆匣 · 天气来源
//
// 小妆匣只负责认「雨 / 雪」两档。天气事实从用户装了的 App 里读：
//   拾光记：publicData weather（旧版回退 today.weather）
//   茶话会：已有 app services 通道的 app:chahuahui/weather
// 只要其中任意一个已装、设好城市并读到天气，就能联动；不需要两个都装。
// 原因分得开：none 都没装 / no-location 没设城市 / disabled 关了天气 / pending 还没刷新 / ok 已读到。

export const WEATHER_SOURCES = [
  { id: 'shiguangji-app', name: '拾光记' },
  { id: 'chahuahui', name: '茶话会', service: 'app:chahuahui/weather' },
];

function cleanText(value, maxLength = 120) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

export function skyKeyOf(line) {
  const text = cleanText(line, 120);
  if (!text) return '';
  if (/雪|冰粒|米雪|霰/.test(text)) return 'snow';
  if (/雨|雷|雹/.test(text)) return 'rain';
  return '';
}

function missingSource(source) {
  return {
    id: source.id,
    name: source.name,
    installed: false,
    status: 'missing',
    enabled: null,
    configured: null,
    place: '',
    line: '',
    temp: null,
    updatedAt: '',
  };
}

function normalizeSnapshot(source, payload, updatedAt = '') {
  if (!payload || typeof payload !== 'object' || Number(payload.schemaVersion) !== 1) return null;
  const enabled = payload.enabled !== false;
  const configured = payload.configured === true;
  const line = cleanText(payload.line, 120);
  const tempValue = Number(payload.temp);
  return {
    id: source.id,
    name: source.name,
    installed: true,
    status: !enabled ? 'disabled' : !configured ? 'no-location' : line ? 'ok' : 'pending',
    enabled,
    configured,
    place: cleanText(payload.place, 60),
    line,
    temp: payload.temp !== null && payload.temp !== undefined && Number.isFinite(tempValue) ? tempValue : null,
    updatedAt: cleanText(updatedAt, 40),
  };
}

function fallbackFromToday(payload, updatedAt = '') {
  const line = cleanText(payload?.weather?.line, 120);
  const tempValue = Number(payload?.weather?.temp);
  return {
    id: 'shiguangji-app',
    name: '拾光记',
    installed: true,
    status: line ? 'ok' : 'unknown',
    enabled: null,
    configured: line ? true : null,
    place: cleanText(payload?.weather?.place, 60),
    line,
    temp: payload?.weather?.temp !== null && payload?.weather?.temp !== undefined && Number.isFinite(tempValue) ? tempValue : null,
    updatedAt: cleanText(payload?.generatedAt || updatedAt, 40),
  };
}

async function readShiguangji(publicData) {
  const source = WEATHER_SOURCES[0];
  if (!publicData || typeof publicData.get !== 'function') return missingSource(source);
  try {
    const envelope = await publicData.get({ appId: source.id, key: 'weather' });
    const payload = envelope?.data ?? envelope;
    const snapshot = normalizeSnapshot(source, payload, envelope?.updatedAt);
    if (snapshot) return snapshot;
  } catch { /* 旧版没发 weather，回退 today */ }
  try {
    const envelope = await publicData.get({ appId: source.id, key: 'today' });
    const payload = envelope?.data ?? envelope;
    if (payload && typeof payload === 'object') return fallbackFromToday(payload, envelope?.updatedAt);
  } catch { /* 没装或没共享 */ }
  return missingSource(source);
}

async function readChahuahui(requestService, { refresh = false, timeoutMs = 4000 } = {}) {
  const source = WEATHER_SOURCES[1];
  if (typeof requestService !== 'function') return missingSource(source);
  try {
    const response = await requestService(source.service, { action: 'snapshot', refresh: !!refresh }, { timeout: timeoutMs });
    const payload = response?.data ?? response;
    const snapshot = normalizeSnapshot(source, payload, response?.updatedAt);
    return snapshot || missingSource(source);
  } catch {
    return missingSource(source);
  }
}

export async function readWeatherSources({ publicData = null, requestService = null, refresh = false, timeoutMs = 4000 } = {}) {
  const [shiguangji, chahuahui] = await Promise.all([
    readShiguangji(publicData),
    readChahuahui(requestService, { refresh: false, timeoutMs }),
  ]);
  const sources = [shiguangji, chahuahui];
  // 已有来源读到天气就不再惊动另一个；只有全都还没读到、而茶话会已设城市等刷新时，才补查一次。
  if (refresh && !sources.some((row) => row.status === 'ok')
    && sources.some((row) => row.id === 'chahuahui' && row.installed && row.status === 'pending')) {
    sources[1] = await readChahuahui(requestService, { refresh: true, timeoutMs });
  }
  return sources;
}

function stampOf(source) {
  const value = Date.parse(source.updatedAt || '');
  return Number.isFinite(value) ? value : 0;
}

export function pickWeatherSource(sources = []) {
  const list = Array.isArray(sources) ? sources.filter(Boolean) : [];
  const installed = list.filter((row) => row.installed);
  const base = { kind: '', line: '', temp: null, place: '', source: '', sourceName: '', sources: list };
  if (!installed.length) return { ...base, status: 'none' };

  const okRows = installed.filter((row) => row.status === 'ok' && row.line);
  if (okRows.length) {
    const chosen = [...okRows].sort((a, b) => stampOf(b) - stampOf(a))[0];
    return {
      ...base,
      status: 'ok',
      source: chosen.id,
      sourceName: chosen.name,
      place: chosen.place,
      line: chosen.line,
      temp: chosen.temp,
      kind: skyKeyOf(chosen.line),
    };
  }

  for (const status of ['pending', 'no-location', 'disabled', 'unknown']) {
    const chosen = installed.find((row) => row.status === status);
    if (chosen) {
      return {
        ...base,
        status,
        source: chosen.id,
        sourceName: chosen.name,
        place: chosen.place || '',
      };
    }
  }
  return { ...base, status: 'unknown', source: installed[0].id, sourceName: installed[0].name };
}

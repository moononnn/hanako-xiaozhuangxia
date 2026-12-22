import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readWeatherSources, pickWeatherSource, skyKeyOf } from '../lib/weather-sources.mjs';
import { DEFAULT_PREFERENCES, createPreferencesStore } from '../lib/preferences.mjs';

function envelope(appId, key, data) {
  return { appId, key, schemaVersion: 1, updatedAt: '2026-12-22T15:00:00.000Z', data };
}

test('天气来源：任意一个 App 设好城市并读到天气就能联动，不要求两个都装', async () => {
  const sources = await readWeatherSources({
    publicData: {
      async get({ key }) {
        if (key === 'weather') {
          return envelope('shiguangji-app', 'weather', {
            schemaVersion: 1, enabled: true, configured: false, status: 'no-location', place: '', line: '', temp: null,
          });
        }
        throw new Error('no today');
      },
    },
    requestService: async (name) => {
      assert.equal(name, 'app:chahuahui/weather');
      return envelope('chahuahui', 'weather', {
        schemaVersion: 1, enabled: true, configured: true, status: 'ok',
        place: '浙江省 杭州市 西湖区', line: '小雨，淅淅沥沥', temp: 8,
      });
    },
  });
  assert.equal(sources[0].status, 'no-location');
  assert.equal(sources[1].status, 'ok');
  const picked = pickWeatherSource(sources);
  assert.equal(picked.status, 'ok');
  assert.equal(picked.source, 'chahuahui');
  assert.equal(picked.sourceName, '茶话会');
  assert.equal(picked.kind, 'rain');
  assert.equal(picked.place, '浙江省 杭州市 西湖区');
  assert.match(picked.line, /小雨/);
});

test('天气来源：旧版拾光记只发 today 时也能读到天气；没城市/没读到天气有区分', async () => {
  const withWeather = await readWeatherSources({
    publicData: {
      async get({ key }) {
        if (key === 'weather') throw new Error('no weather key');
        return envelope('shiguangji-app', 'today', {
          schemaVersion: 1,
          weather: { place: '浙江省 杭州市 西湖区', line: '小雪，轻轻的飘', temp: -1 },
        });
      },
    },
  });
  const picked = pickWeatherSource(withWeather);
  assert.equal(picked.status, 'ok');
  assert.equal(picked.source, 'shiguangji-app');
  assert.equal(picked.kind, 'snow');

  const noWeather = await readWeatherSources({
    publicData: {
      async get({ key }) {
        if (key === 'weather') throw new Error('no weather key');
        return envelope('shiguangji-app', 'today', { schemaVersion: 1, weather: null });
      },
    },
  });
  const unknown = pickWeatherSource(noWeather);
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.sourceName, '拾光记');
  assert.equal(unknown.sources[0].installed, true);
  assert.equal(unknown.sources[1].installed, false);
});

test('天气来源：都没装 / 没设城市 / 关了天气分别给对应状态', async () => {
  const none = pickWeatherSource(await readWeatherSources({}));
  assert.equal(none.status, 'none');
  assert.equal(none.sources.length, 2);
  assert.equal(none.sources.every((row) => row.installed === false), true);

  const noCity = pickWeatherSource(await readWeatherSources({
    requestService: async () => envelope('chahuahui', 'weather', {
      schemaVersion: 1, enabled: true, configured: false, place: '', line: '', temp: null,
    }),
  }));
  assert.equal(noCity.status, 'no-location');
  assert.equal(noCity.sourceName, '茶话会');

  const disabled = pickWeatherSource(await readWeatherSources({
    requestService: async () => envelope('chahuahui', 'weather', {
      schemaVersion: 1, enabled: false, configured: true, place: '浙江省 杭州市 西湖区', line: '', temp: null,
    }),
  }));
  assert.equal(disabled.status, 'disabled');
  assert.equal(disabled.sourceName, '茶话会');

  const pending = pickWeatherSource(await readWeatherSources({
    requestService: async () => envelope('chahuahui', 'weather', {
      schemaVersion: 1, enabled: true, configured: true, place: '浙江省 杭州市 西湖区', line: '', temp: null,
    }),
  }));
  assert.equal(pending.status, 'pending');
  assert.equal(pending.place, '浙江省 杭州市 西湖区');
});

test('天气来源：刷新茶话会前先看另一个来源，拾光记已读到天气时不再惊动茶话会', async () => {
  let calls = 0;
  const sources = await readWeatherSources({
    refresh: true,
    publicData: {
      async get() {
        return envelope('shiguangji-app', 'weather', {
          schemaVersion: 1, enabled: true, configured: true, place: '浙江省 杭州市 西湖区', line: '多云，偶尔有云飘过', temp: 4,
        });
      },
    },
    requestService: async (name, payload) => {
      calls += 1;
      assert.equal(payload.refresh, false);
      return envelope('chahuahui', 'weather', {
        schemaVersion: 1, enabled: true, configured: true, place: '浙江省 杭州市 西湖区', line: '', temp: null,
      });
    },
  });
  assert.equal(calls, 1);
  assert.equal(sources[0].status, 'ok');
  assert.equal(sources[1].status, 'pending');
  assert.equal(pickWeatherSource(sources).source, 'shiguangji-app');
});

test('天气来源：旧版接口坏掉/服务调用被拒时安静退回没装，不抛错', async () => {
  const sources = await readWeatherSources({
    publicData: { async get() { throw Object.assign(new Error('denied'), { code: 'APP_CAPABILITY_DENIED' }); } },
    requestService: async () => { throw Object.assign(new Error('no handler'), { code: 'UNKNOWN_SERVICE' }); },
  });
  assert.equal(sources.every((row) => row.installed === false), true);
  assert.equal(pickWeatherSource(sources).status, 'none');
});

test('天气关键词只认雨雪，多云晴天不换装饰', () => {
  assert.equal(skyKeyOf('小雨，淅淅沥沥'), 'rain');
  assert.equal(skyKeyOf('雷阵雨夹冰雹'), 'rain');
  assert.equal(skyKeyOf('小雪，轻轻的飘'), 'snow');
  assert.equal(skyKeyOf('多云，偶尔有云飘过'), '');
  assert.equal(skyKeyOf(''), '');
});

test('接口：偏好里带联动状态；自动档按茶话会读到的小雨出雨天 CSS', async () => {
  const { default: register } = await import('../routes/api.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atelier-weather-'));
  try {
    const store = createPreferencesStore(dir);
    const settings = JSON.parse(JSON.stringify(DEFAULT_PREFERENCES));
    settings.sky = 'auto';
    store.write(settings, store.read().revision);
    const routes = {};
    register({
      get: (p, h) => { routes['GET ' + p] = h; },
      post: (p, h) => { routes['POST ' + p] = h; },
      options: (p, h) => { routes['OPTIONS ' + p] = h; },
    }, {
      dataDir: dir,
      publicData: { async get() { throw new Error('no shiguangji'); } },
      bus: {
        async request(name) {
          assert.equal(name, 'app:chahuahui/weather');
          return envelope('chahuahui', 'weather', {
            schemaVersion: 1, enabled: true, configured: true,
            place: '浙江省 杭州市 西湖区', line: '小雨，淅淅沥沥', temp: 8,
          });
        },
      },
      resources: { read: async (ref) => fs.readFileSync(typeof ref === 'string' ? ref : ref.path) },
    });
    const c = {
      req: { header: () => '127.0.0.1:14500', url: 'http://127.0.0.1:14500/api/preferences' },
      body: (css, status, headers) => ({ css, status, headers }),
      json: (data, status) => ({ data, status }),
    };
    const result = await routes['GET /api/preferences'](c);
    assert.equal(result.data.ok, true);
    assert.equal(result.data.sky.mode, 'auto');
    assert.equal(result.data.sky.status, 'ok');
    assert.equal(result.data.sky.sourceName, '茶话会');
    assert.equal(result.data.sky.kind, 'rain');
    assert.equal(result.data.sky.sources.length, 2);

    const cssResult = await routes['GET /api/css']({
      ...c,
      req: { ...c.req, url: 'http://127.0.0.1:14500/api/css' },
    });
    assert.equal(cssResult.status, 200);
    assert.match(cssResult.css, /--island-sky: rain/);
    assert.match(cssResult.css, /chat-floral-top-rain\.png/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

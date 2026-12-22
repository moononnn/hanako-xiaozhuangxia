// 小妆匣 · 入口
//
// 它干的活只有一件：Hana 升级会整个换掉 renderer / server 目录，
// 皮肤文件跟着没了。每次启动检查一遍，丢了就派执行器装回去。
//
// 为什么不是「检查完直接装」：App 进程只能写自己的 dataDir，
// 所以真正动文件的是 assets/exec/island-install.mjs 这个独立进程。

import fs from 'node:fs';
import path from 'node:path';
import { resolveHanaHome } from './lib/paths.js';
import { runInstaller } from './lib/exec.js';
import { readSkinState } from './lib/skin-state.mjs';

export const name = 'island-atelier';

let lastReport = { at: null, action: null, ok: null, message: '还没检查过' };
export function report() {
  return { ...lastReport };
}

export async function apply(ctx) {
  const log = ctx?.logger;
  const hanaHome = resolveHanaHome(ctx?.dataDir);

  // 2026-12-03：之前只等 4 秒查一次。Hana 更新后主窗口往往在这之前就把 index.html
  // 加载完了，等它查完再装回，页面已经用旧样跑起来了（看着就是“被顶掉”）。
  // 现在立刻查一次，抢在窗口加载前；4 秒后再复查一次，处理“刚换目录还写不进去”的情况。
  void selfCheck(ctx, hanaHome, log);
  const timer = setTimeout(() => {
    void selfCheck(ctx, hanaHome, log);
  }, 4000);
  timer.unref?.();

  /* 盯梢（2026-12-01）：只在启动后 4 秒查一次不够。
     Hana 更新会换掉 renderer 目录，而那次切换可能落在 App 启动之后、
     或者 App 压根没重启——错过那个窗口就一直当没事，作者只能看到主题没了。
     现在每 8 秒读一眼 desktop-target.json（一个小 JSON），内容一变就补装。
     读文件的开销可以忽略，且只在版本目录真的换了才动作。 */
  const targetFile = path.join(hanaHome, 'artifacts', 'desktop-target.json');
  let lastFingerprint = null;
  const watchTimer = setInterval(() => {
    let raw = null;
    try { raw = fs.readFileSync(targetFile, 'utf8'); } catch { return; }
    if (raw === lastFingerprint) return;
    const first = lastFingerprint === null;
    lastFingerprint = raw;
    // 第一次只是记下基线，不重复装；之后变了才动手。
    if (!first) {
      log?.info?.('[小妆匣] 发现 Hana 版本目录变了，重新检查皮肤');
      void selfCheck(ctx, hanaHome, log);
    }
  }, 8000);
  watchTimer.unref?.();

  log?.info?.('[小妆匣] 已就位，立即检查一次皮肤，之后每 8 秒盯一眼版本目录');
}

async function selfCheck(ctx, hanaHome, log) {
  try {
    // 用户按过停用就别自作主张：没人叫它装回，它就待着。
    if (!readSkinState(ctx?.dataDir).enabled) {
      lastReport = { at: new Date().toISOString(), action: 'paused', ok: true, message: '皮肤已停用，不会自动装回' };
      log?.info?.('[小妆匣] ' + lastReport.message);
      return;
    }
    const check = await runInstaller(ctx, hanaHome, 'check');
    if (!check.json) {
      lastReport = { at: new Date().toISOString(), action: 'check', ok: false, message: check.error || check.stderr || '执行器没回话' };
      log?.warn?.('[小妆匣] 自检没拿到结果：' + lastReport.message);
      return;
    }
    if (check.json.ok) {
      lastReport = { at: new Date().toISOString(), action: 'check', ok: true, message: `皮肤在位（${check.json.rendererVersion}）` };
      log?.info?.(`[小妆匣] 皮肤在位（${check.json.rendererVersion}）`);
      return;
    }

    log?.info?.('[小妆匣] 发现皮肤缺失，开始装回');
    const install = await runInstaller(ctx, hanaHome, 'install');
    if (install.json && install.json.changed) {
      lastReport = {
        at: new Date().toISOString(),
        action: 'install',
        ok: true,
        message: `已装回（${install.json.after?.rendererVersion || ''}），重开 Hana 生效`
      };
      log?.info?.('[小妆匣] ' + lastReport.message);
    } else {
      lastReport = {
        at: new Date().toISOString(),
        action: 'install',
        ok: false,
        message: install.error || install.stderr || '装回没有成功'
      };
      log?.warn?.('[小妆匣] ' + lastReport.message);
    }
  } catch (error) {
    lastReport = { at: new Date().toISOString(), action: 'check', ok: false, message: String(error?.message || error) };
    log?.warn?.(`[小妆匣] 自检异常：${lastReport.message}`);
  }
}

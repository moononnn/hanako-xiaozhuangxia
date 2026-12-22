// 小妆匣 · 派发安装执行器
//
// App 自己的进程碰不到 renderer / server 目录（权限模型只允许写 dataDir），
// 所以由它起一个独立 node 进程，把 --allow-fs-read/write 显式传下去。

import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(here, "..");
const EXEC_PATH = path.join(APP_ROOT, "assets", "exec", "island-install.mjs");

export async function resolveNode(ctx) {
  try {
    const found = await ctx?.process?.resolveExecutable?.({ candidates: ["node", "node.exe"] });
    if (found && found.path) return found.path;
  } catch { /* 宿主管不了就给默认 */ }
  return process.execPath;
}

/**
 * 要授权的目录。Windows 上 ~/.hanako 常常是 junction（比如
 * C:\Users\<user>\.hanako -> <实际数据目录>），权限模型按**真实路径**算，
 * 只给 junction 那一串会报 ERR_ACCESS_DENIED（连入口 .mjs 都读不到）。
 * 所以这里把每个根都 realpath 一遍，原路径和真实路径一起给。
 */
function writableRoots(hanaHome) {
  const roots = new Set();
  const add = (p) => {
    if (!p) return;
    roots.add(p);
    try {
      const real = fs.realpathSync.native(p);
      if (real) roots.add(real);
    } catch { /* 解析不了就只留原路径 */ }
  };
  add(hanaHome);
  add(path.join(os.homedir(), ".hanako"));
  return [...roots];
}

/**
 * 跑一次执行器。
 * action: "check" | "install"
 * 返回 { ok, action, stdout, stderr, json }
 */
export async function runInstaller(ctx, hanaHome, action = "check") {
  const node = await resolveNode(ctx);
  const roots = writableRoots(hanaHome);
  const args = [
    '--permission',
    '--allow-child-process', // 安装器仅需派生 Node 语法检查；文件访问仍按以下目录授权。
    ...roots.map((r) => `--allow-fs-read=${r}`),
    ...roots.map((r) => `--allow-fs-write=${r}`),
    EXEC_PATH,
    action
  ];

  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    let child;
    try {
      child = spawn(node, args, {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, HANA_HOME: hanaHome }
      });
    } catch (error) {
      finish({ ok: false, action, error: String(error?.message || error) });
      return;
    }

    child.stdout?.on("data", (d) => { stdout += d.toString(); });
    child.stderr?.on("data", (d) => { stderr += d.toString(); });
    child.on("error", (error) => finish({ ok: false, action, error: String(error?.message || error) }));
    child.on("close", (code) => {
      let json = null;
      try {
        json = JSON.parse(stdout.trim());
      } catch { /* 不是 JSON 就留着原文 */ }
      finish({
        ok: code === 0,
        action,
        code,
        json,
        stdout: stdout.slice(0, 4000),
        stderr: stderr.slice(0, 4000)
      });
    });

    // 执行器很快，但别让它挂住启动
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* 忽略 */ }
      finish({ ok: false, action, error: "执行器超时" });
    }, 30000);
    timer.unref?.();
  });
}

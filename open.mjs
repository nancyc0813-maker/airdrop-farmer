// 打开撸毛助手：没在跑就先在背景启动，然后用 Chrome／Edge 的「应用程式视窗」打开（没有网址列，像一个独立程式）。
import { spawn } from 'node:child_process'; import { existsSync, readFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import net from 'node:net';
const ROOT = dirname(fileURLToPath(import.meta.url)); const PORT = +process.env.LUMAO_PORT || 17880; const T = { waitMs: 20e3, pollMs: 300 }; /* 技术用 */
const up = () => new Promise((r) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); });
const key = () => { try { return JSON.parse(readFileSync(join(ROOT, 'data', 'config.json'), 'utf8')).key; } catch { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* 刚安装／刚开机时，开机启动的程式可能正在起来：先等它最多 3 秒，还没起来才自己启动，避免同时开两个 */
for (let i = 0; i < 10 && !(await up()); i++) await sleep(T.pollMs);
if (!(await up())) { spawn(process.execPath, [join(ROOT, 'run.mjs')], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref(); const t0 = Date.now(); while (Date.now() - t0 < T.waitMs && !(await up() && key())) await sleep(T.pollMs); }
/* 安装／更新后（--reuse）：如果已经有视窗开着，它几秒内会自己接上，就不另开新视窗 */
if (process.argv.includes('--reuse')) { const t0 = Date.now(); while (Date.now() - t0 < 4000) { try { const r = await (await fetch(`http://127.0.0.1:${PORT}/api/ping?q=1`, { signal: AbortSignal.timeout(2000) })).json(); if (r.ago != null && r.ago < 3000) process.exit(0); } catch {} await sleep(500); } }
const url = `http://127.0.0.1:${PORT}/?k=${key()}`; const app = ['--app=' + url, '--start-maximized'];
const E = process.env; const cands = process.platform === 'win32'
  ? [E.LOCALAPPDATA, E.PROGRAMFILES, E['PROGRAMFILES(X86)']].filter(Boolean).flatMap((d) => [join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(d, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')])
  : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge'];
const exe = cands.find((p) => existsSync(p));
if (exe) spawn(exe, app, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();

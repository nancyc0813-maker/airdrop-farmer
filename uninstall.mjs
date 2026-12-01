// 移除：关掉开机自动启动、删桌面图示、结束程式、删掉安装位置的程式档。你的资料（data 资料夹）不会删。
import { rmSync, readFileSync, readdirSync, existsSync } from 'node:fs'; import { spawnSync } from 'node:child_process'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { homedir, tmpdir } from 'node:os'; import { writeFileSync } from 'node:fs';
const ROOT = dirname(fileURLToPath(import.meta.url)); const PORT = +process.env.LUMAO_PORT || 17880; const NAMES = ['撸毛助手', 'Airdrop Farmer', 'Tro ly Airdrop', '에어드랍 파밍 도우미', 'エアドロップ助手'];
if (process.platform === 'win32') { for (const f of ['lumao-autostart.vbs', 'lumao-autostart.lnk']) rmSync(join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', f), { force: true });
  /* 桌面位置跟安装时一样用 VBScript 问（桌面可能被 OneDrive 搬走）；不用 PowerShell 编码指令，很多防毒会拦 */
  const desks = new Set([join(homedir(), 'Desktop')]); try { const f = join(tmpdir(), 'lumao-desk.vbs'); writeFileSync(f, 'WScript.Echo CreateObject("WScript.Shell").SpecialFolders("Desktop")\r\n'); const r = spawnSync('cscript', ['//nologo', '//U', f], { encoding: 'utf16le', windowsHide: true }); const d = (r.stdout || '').replace(/^\uFEFF/, '').trim(); if (d) desks.add(d); rmSync(f, { force: true }); } catch {}
  for (const d of desks) for (const n of NAMES) rmSync(join(d, n + '.lnk'), { force: true }); }
if (process.platform === 'darwin') { const p = join(homedir(), 'Library', 'LaunchAgents', 'app.lumao.helper.plist'); spawnSync('launchctl', ['unload', p]); rmSync(p, { force: true }); rmSync(join(homedir(), 'Library', 'Application Support', 'lumao-setup'), { recursive: true, force: true }); for (const n of NAMES) { rmSync(join(homedir(), 'Desktop', n + '.command'), { force: true }); rmSync(join(homedir(), 'Desktop', n + '.app'), { recursive: true, force: true }); } }
/* 金钥从「安装位置」读（使用者常从下载的资料夹双击移除，那里没有 data） */
const HOME = process.platform === 'win32' ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'lumao') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', 'lumao') : join(homedir(), '.local', 'share', 'lumao');
for (const dir of [HOME, ROOT]) try { const k = JSON.parse(readFileSync(join(dir, 'data', 'config.json'), 'utf8')).key; await fetch(`http://127.0.0.1:${PORT}/api/quit`, { method: 'POST', headers: { 'x-k': k, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(3000) }); break; } catch {}
/* 等程式真的结束，再删安装位置里除了 data 以外的程式档（下载的资料夹是使用者自己的，不动） */
await new Promise((r) => setTimeout(r, 1500)); let left = [];
if (existsSync(HOME)) for (const f of readdirSync(HOME)) if (f !== 'data') { try { rmSync(join(HOME, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { left.push(f); } }
/* 安装时另外下载的 Node.js（lumao-node）也删掉；Windows 上如果移除程式正用它在跑，就交给「移除」档在结束后删 */
const ND = process.platform === 'win32' ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'lumao-node') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', 'lumao-node') : '';
let nodeMsg = ''; if (ND && existsSync(ND)) { const busy = process.platform === 'win32' && process.execPath.toLowerCase().startsWith(ND.toLowerCase()); if (!busy) { try { rmSync(ND, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); nodeMsg = '\n   另外下载的 Node.js（lumao-node）也删了'; } catch { nodeMsg = `\n   ⚠️ Node.js 资料夹没删掉：${ND}`; } } else nodeMsg = '\n   另外下载的 Node.js（lumao-node）会在这个视窗关闭前一并删除'; }
const D = join(HOME, 'data');
console.log(`\n✅ 已移除程式（开机启动、桌面图示、程式档都删了）${nodeMsg}\n   你的资料保留在：${D}\n   要完全清掉，删除这个资料夹即可。${left.length ? `\n   ⚠️ 有档案正在使用中没删掉：${left.join(', ')}（重开机后手动删即可）` : ''}\n\n✅ Removed (autostart, desktop icon and program files). Your data is kept in: ${D}\n   Delete that folder to remove everything.\n`);

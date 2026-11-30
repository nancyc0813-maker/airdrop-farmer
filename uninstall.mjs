// 移除：关掉开机自动启动、删桌面图示、结束程式、删掉安装位置的程式档。你的资料（data 资料夹）不会删。
import { rmSync, readFileSync, readdirSync, existsSync } from 'node:fs'; import { spawnSync } from 'node:child_process'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { homedir } from 'node:os';
const ROOT = dirname(fileURLToPath(import.meta.url)); const PORT = +process.env.LUMAO_PORT || 17880; const NAMES = ['撸毛助手', 'Airdrop Farmer', 'Tro ly Airdrop', '에어드랍 파밍 도우미', 'エアドロップ助手'];
if (process.platform === 'win32') { for (const f of ['lumao-autostart.vbs', 'lumao-autostart.lnk']) rmSync(join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', f), { force: true });
  const ps = `$d=[Environment]::GetFolderPath('Desktop');${NAMES.map((n) => `Remove-Item -LiteralPath (Join-Path $d '${n.replace(/'/g, "''")}.lnk') -ErrorAction SilentlyContinue`).join(';')}`; spawnSync('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true }); }
if (process.platform === 'darwin') { const p = join(homedir(), 'Library', 'LaunchAgents', 'app.lumao.helper.plist'); spawnSync('launchctl', ['unload', p]); rmSync(p, { force: true }); rmSync(join(homedir(), 'Library', 'Application Support', 'lumao-setup'), { recursive: true, force: true }); for (const n of NAMES) { rmSync(join(homedir(), 'Desktop', n + '.command'), { force: true }); rmSync(join(homedir(), 'Desktop', n + '.app'), { recursive: true, force: true }); } }
/* 金钥从「安装位置」读（使用者常从下载的资料夹双击移除，那里没有 data） */
const HOME = process.platform === 'win32' ? join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'lumao') : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support', 'lumao') : join(homedir(), '.local', 'share', 'lumao');
for (const dir of [HOME, ROOT]) try { const k = JSON.parse(readFileSync(join(dir, 'data', 'config.json'), 'utf8')).key; await fetch(`http://127.0.0.1:${PORT}/api/quit`, { method: 'POST', headers: { 'x-k': k, 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(3000) }); break; } catch {}
/* 等程式真的结束，再删安装位置里除了 data 以外的程式档（下载的资料夹是使用者自己的，不动） */
await new Promise((r) => setTimeout(r, 1500)); let left = [];
if (existsSync(HOME)) for (const f of readdirSync(HOME)) if (f !== 'data') { try { rmSync(join(HOME, f), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { left.push(f); } }
const D = join(HOME, 'data');
console.log(`\n✅ 已移除程式（开机启动、桌面图示、程式档都删了）\n   你的资料保留在：${D}\n   要完全清掉，删除这个资料夹即可。${left.length ? `\n   ⚠️ 有档案正在使用中没删掉：${left.join(', ')}（重开机后手动删即可）` : ''}\n\n✅ Removed (autostart, desktop icon and program files). Your data is kept in: ${D}\n   Delete that folder to remove everything.\n`);

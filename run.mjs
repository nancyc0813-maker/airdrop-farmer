// 守护程式：开机自动启动时跑这个。它会开 server.mjs，万一当掉就自动重开（越当越久才重开，最多 1 分钟）。
// server 回传 3＝已经有一个在跑／你按了结束 → 守护程式也安静结束。
// 自动更新后：新版连续 3 次在 1 分钟内当掉 → 自动换回更新前的旧版（备份在 data/.update）。
import { spawn } from 'node:child_process'; import { openSync, statSync, renameSync, mkdirSync, readFileSync, rmSync, copyFileSync, existsSync, appendFileSync, writeFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url';
const ROOT = dirname(fileURLToPath(import.meta.url)); const T = { maxWaitMs: 60e3, stepMs: 2e3, okMs: 60e3, logMax: 2e6, badRuns: 3 }; /* 技术用：重开等待时间 */
const PEND = join(ROOT, 'data', '.update', 'pending.json'); const lf = join(ROOT, 'data', 'app.log');
let fails = 0, bad = 0;
const pend = () => { try { return JSON.parse(readFileSync(PEND, 'utf8')); } catch { return null; } };
function rollback(p) { for (const f of p.files || []) { const b = join(p.backup, f), d = join(ROOT, f); try { if (existsSync(b)) copyFileSync(b, d); else rmSync(d, { force: true }); } catch {} } rmSync(PEND, { force: true }); try { writeFileSync(join(ROOT, 'data', '.update', 'bad.json'), JSON.stringify({ version: p.to, at: Date.now() })); } catch {} try { appendFileSync(lf, `[${new Date().toISOString()}] ⬇ v${p.to} 打不开，已自动退回 v${p.from}\n`); } catch {} }
function go() { const t0 = Date.now(); mkdirSync(join(ROOT, 'data'), { recursive: true }); try { if (statSync(lf).size > T.logMax) renameSync(lf, lf + '.1'); } catch {} const fd = openSync(lf, 'a'); /* 当掉原因写进 data/app.log（超过上限就换档） */
  const c = spawn(process.execPath, [join(ROOT, 'server.mjs')], { cwd: ROOT, stdio: ['ignore', fd, fd], windowsHide: true });
  const okT = setTimeout(() => { bad = 0; if (pend()) rmSync(PEND, { force: true }); }, T.okMs); /* 新版稳定跑满 1 分钟 → 确认更新成功 */
  c.on('exit', (code) => { clearTimeout(okT); if (code === 3) process.exit(0); const quick = Date.now() - t0 <= T.okMs; const p = pend();
    if (p && quick && t0 > p.at && ++bad >= T.badRuns) { rollback(p); bad = 0; }
    fails = quick ? fails + 1 : 1; setTimeout(go, p && Date.now() - p.at < 5e3 ? 500 : Math.min(T.maxWaitMs, T.stepMs * fails)); }); }
go();

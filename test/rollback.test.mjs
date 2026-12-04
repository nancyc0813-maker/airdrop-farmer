// 「更新失败会自动退回旧版」实测：真的守护程式 run.mjs ＋真的伺服器＋真的更新流程（下载、核对签章与 SHA-256、换档）。
// 新版 server.mjs 故意一启动就当掉 → 守护程式连续 3 次快速当掉 → 自动换回旧版、记下坏版本不再重装、日志写原因、旧版重新开起来。
// 签章：复制一份 app 到暂存资料夹，只在那份副本里把内建公钥换成这次临时产生的测试金钥（不碰任何真的私钥）。
// 跑法：node test/rollback.test.mjs
import http from 'node:http'; import { spawn } from 'node:child_process'; import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const ROOT = new URL('..', import.meta.url).pathname; let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c || x === '' ? '' : String(x).slice(0, 300)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP = mkdtempSync(join(tmpdir(), 'rb-')); for (const f of ['server.mjs', 'run.mjs', 'version.json', 'lib', 'ui', 'assets']) cpSync(join(ROOT, f), join(APP, f), { recursive: true });
const { privateKey, publicKey } = generateKeyPairSync('ed25519'); const pem = publicKey.export({ type: 'spki', format: 'pem' }).replace(/-----[^-]+-----|\s/g, '');
const uf = join(APP, 'lib', 'updater.mjs'); writeFileSync(uf, readFileSync(uf, 'utf8').replace('MCowBQYDK2VwAyEAkSq3pNUZRYBuBSR6NY1uWzMDMDHkXR1PS4db5mt9WWc=', pem));
const OLD = JSON.parse(readFileSync(join(APP, 'version.json'), 'utf8')).version; const oldServer = readFileSync(join(APP, 'server.mjs'));
const BAD = Buffer.from("console.error('new version boot failure (test)'); process.exit(1);\n"); const VJ = Buffer.from(JSON.stringify({ version: '9.9.9', date: '2026-12-31' }));
const commit = 'c'.repeat(40); const sha = (b) => createHash('sha256').update(b).digest('hex');
const { canon } = await import(join(ROOT, 'lib', 'updater.mjs'));
const body = { version: '9.9.9', commit, notes: { zh: '测试', en: 'test' }, files: [{ path: 'server.mjs', sha256: sha(BAD), size: BAD.length }, { path: 'version.json', sha256: sha(VJ), size: VJ.length }], publishedAt: 'x' };
const man = JSON.stringify({ ...body, sig: sign(null, Buffer.from(canon(body)), privateKey).toString('base64') });
const up = http.createServer((q, r) => { const p = q.url.split('?')[0]; if (p === '/main/update.json') return r.end(man); if (p === `/${commit}/server.mjs`) return r.end(BAD); if (p === `/${commit}/version.json`) return r.end(VJ); r.writeHead(404); r.end(); });
await new Promise((a) => up.listen(0, '127.0.0.1', a)); const BASE = `http://127.0.0.1:${up.address().port}`;
const PORT = 17913; const g = spawn(process.execPath, [join(APP, 'run.mjs')], { cwd: APP, env: { ...process.env, LUMAO_TEST: '1', LUMAO_PORT: String(PORT), LUMAO_HEADLESS: '1', LUMAO_UPDATE_BASE: BASE }, stdio: 'ignore', detached: true });
const key = () => { try { return readFileSync(join(APP, 'data', 'url.txt'), 'utf8').split('k=')[1].trim(); } catch { return ''; } };
const api = async (p, b) => (await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method: b ? 'POST' : 'GET', headers: { 'x-k': key(), 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined, signal: AbortSignal.timeout(30000) })).json();
const alive = async () => { try { return (await api('state')).up; } catch { return null; } };
try {
  let s = null; for (let i = 0; i < 60 && !s; i++) { await sleep(500); s = await alive(); } ok(`旧版 v${OLD} 由守护程式开起来`, s && s.current === OLD, JSON.stringify(s));
  const c = await api('update', { op: 'check' }); ok('查到新版 9.9.9（签章验证通过）', c.available && c.latest === '9.9.9', JSON.stringify(c));
  const a = await api('update', { op: 'apply' }).catch((e) => ({ err: String(e) })); ok('套用更新：档案下载、核对、换好', a.applied === '9.9.9' || /fetch|abort/i.test(a.err || ''), JSON.stringify(a));
  await sleep(1500); ok('换档后 server.mjs 真的是坏掉的新版（模拟新版打不开）', readFileSync(join(APP, 'server.mjs')).equals(BAD) || existsSync(join(APP, 'data', '.update', 'bad.json')));
  let back = null; for (let i = 0; i < 120 && !back; i++) { await sleep(500); back = await alive(); }
  ok('新版连续当掉 → 守护程式自动退回旧版、重新开起来', back && back.current === OLD, JSON.stringify(back));
  ok('程式档已经换回旧版（server.mjs、version.json）', readFileSync(join(APP, 'server.mjs')).equals(oldServer) && JSON.parse(readFileSync(join(APP, 'version.json'), 'utf8')).version === OLD);
  let bad = null; try { bad = JSON.parse(readFileSync(join(APP, 'data', '.update', 'bad.json'), 'utf8')); } catch {} ok('记下坏掉的版本 9.9.9（不会再自动重装）', bad?.version === '9.9.9', JSON.stringify(bad));
  const c2 = await api('update', { op: 'check' }); ok('再检查更新：9.9.9 标成跳过、不显示「有新版」', !c2.available && c2.skipped === '9.9.9', JSON.stringify(c2));
  const log = readFileSync(join(APP, 'data', 'app.log'), 'utf8'); ok('日志（画面「运行纪录」读得到）写明：哪一版打不开、退回哪一版，以及当掉原因', /9\.9\.9 打不开，已自动退回 v/.test(log) && log.includes('new version boot failure (test)'), log.slice(-400));
  const rep = await api('report'); ok('问题回报（给你或 AI 看的）里有这段纪录', JSON.stringify(rep).includes('9.9.9'), JSON.stringify(rep).slice(0, 200));
} finally { try { process.kill(-g.pid); } catch {} await sleep(800); up.close(); rmSync(APP, { recursive: true, force: true }); }
console.log(`rollback: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

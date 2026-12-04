// 指纹／隔离实测（真的 Chrome＋真的 runner）：模拟 Windows（不设 TZ 环境变数），代理出口在日本，这台电脑是别的时区。
//  ① 主页、跨站 iframe（OOPIF）、iframe 里的 Worker、Worker、SharedWorker、Service Worker 的时区／语言／navigator.languages 全部＝代理所在地
//  ② navigator.webdriver＝false（主页和 Worker）；对照组：不加参数的 Chrome 是 true
//  ③ 听 EIP-6963 公告：看不到任何工具名称、不冒充钱包品牌；两个浏览器工作阶段的 uuid 不同、都是合法 v4
//  ④ 列举 window：跟没注入的干净 Chrome 比，只多了 window.ethereum（没有 lm 开头、没有工具留下的变数）；钱包请求照样能来回
//  ⑤ 代理能用但查不到所在地区 → fail-closed 不跑、原因 proxyGeo、浏览器没开
//  ⑥ 快取的浏览器代理设定不一样 → 强制重开；closeLeftover 等程序真的结束才回来
// 跑法：xvfb-run -a node test/fp_isolation.test.mjs（没有 xvfb 就设 HEADLESS=1）
import http from 'node:http'; import net from 'node:net'; import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const L = new URL('../lib/', import.meta.url).pathname;
const { findBrowser, launch, closeLeftover } = await import(L + 'auto/cdp.mjs'); const { makeAuto } = await import(L + 'auto/runner.mjs'); const { WALLET_INFO } = await import(L + 'auto/page.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c || x === '' ? '' : String(x).slice(0, 400)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const HEADLESS = !!process.env.HEADLESS;
const exe = findBrowser(); if (!exe) { console.log('⚠ 找不到 Chrome'); process.exit(1); }
const TZ0 = Intl.DateTimeFormat().resolvedOptions().timeZone; const WANT = { tz: 'Asia/Tokyo', loc: 'ja-JP' };
console.log('这台电脑的时区：', TZ0, '｜ 代理出口：', WANT.tz, '｜ 模拟 Windows（不设 TZ）', HEADLESS ? '｜ headless' : '｜ 有画面（xvfb）');

/* ---------- 测试网站：主页（localhost）＋跨站 iframe（127.0.0.1）＋各种 Worker ---------- */
const ME = `({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, loc: Intl.DateTimeFormat().resolvedOptions().locale, nf: new Intl.NumberFormat().resolvedOptions().locale, langs: [...navigator.languages], lang: navigator.language, off: new Date(2026, 0, 1).getTimezoneOffset(), wd: navigator.webdriver })`;
const W = `const me = () => ${ME};`;
let GEO_OK = true;
const site = http.createServer((q, r) => { const u = q.url; const js = (s) => { r.writeHead(200, { 'content-type': 'text/javascript' }); r.end(s); }; const html = (s) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(s); };
  if (u.startsWith('/json')) { r.writeHead(200, { 'content-type': 'application/json' }); return r.end(GEO_OK ? JSON.stringify({ status: 'success', country: 'Japan', countryCode: 'JP', timezone: WANT.tz, query: '203.0.113.9' }) : 'rate limited'); }
  if (u === '/w.js') return js(`${W} postMessage(me());`);
  if (u === '/sh.js') return js(`${W} onconnect = (e) => { e.ports[0].postMessage(me()); };`);
  if (u === '/svc.js') return js(`${W} const first = me(); self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(clients.claim())); self.addEventListener('message', (e) => e.source.postMessage({ k: 'service', v: me(), first }));`);
  if (u === '/frame') return html(`<!doctype html><title>f</title><script>${W} parent.postMessage({ k: 'iframe', v: me() }, '*'); const w = new Worker('/w.js'); w.onmessage = (e) => parent.postMessage({ k: 'iframeWorker', v: e.data }, '*');</script>`);
  if (u === '/main' || u === '/main2') return html(`<!doctype html><title>main</title><h1>fp</h1><pre id=out>{}</pre><iframe src="http://127.0.0.1:${PORT}/frame"></iframe><script>${W}
    const R = { main: me(), ann: [] }; const put = () => { document.getElementById('out').textContent = JSON.stringify(R); };
    window.addEventListener('eip6963:announceProvider', (e) => { const i = e.detail.info; R.ann.push({ uuid: i.uuid, name: i.name, rdns: i.rdns, icon: i.icon }); put(); });
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    R.globals = Object.getOwnPropertyNames(window); R.eth = window.ethereum ? { keys: Object.keys(window.ethereum), syms: Object.getOwnPropertySymbols(window.ethereum).length, own: Object.getOwnPropertyNames(window.ethereum) } : null;
    if (window.ethereum) { window.ethereum.request({ method: 'eth_chainId' }).then((c) => { R.chainId = c; put(); }); window.ethereum.request({ method: 'eth_requestAccounts' }).then((a) => { R.accts = a; put(); }, (e) => { R.acctErr = String(e && e.message); put(); }); }
    window.addEventListener('message', (e) => { if (e.data && e.data.k) { R[e.data.k] = e.data.v; put(); } });
    const w = new Worker('/w.js'); w.onmessage = (e) => { R.worker = e.data; put(); };
    const sw = new SharedWorker('/sh.js'); sw.port.onmessage = (e) => { R.shared = e.data; put(); }; sw.port.start();
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.k) { R[e.data.k] = e.data.v; R.serviceFirst = e.data.first; put(); } });
    navigator.serviceWorker.register('/svc.js').then(() => navigator.serviceWorker.ready).then((reg) => { const ask = () => (reg.active ? reg.active.postMessage('hi') : setTimeout(ask, 200)); ask(); }).catch((e) => { R.swErr = String(e); put(); });
    setTimeout(() => { R.globals2 = Object.getOwnPropertyNames(window); put(); }, 1500); put();</script>`);
  html('<!doctype html><title>x</title>ok'); });
await new Promise((ok2) => site.listen(0, '127.0.0.1', ok2)); const PORT = site.address().port;
/* 假的上游代理：所有请求都导到上面的测试网站（出口 IP 查询走 /json） */
const up = http.createServer((q, r) => { const u = new URL(q.url); const pr = http.request({ host: '127.0.0.1', port: PORT, path: u.pathname + u.search, method: q.method, headers: { ...q.headers, host: u.host } }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }); pr.on('error', () => r.destroy()); q.pipe(pr); });
up.on('connect', (q, s) => { s.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); }); /* https（ipwho.is）不通：只剩 ip-api 一个来源 */
await new Promise((ok2) => up.listen(0, '127.0.0.1', ok2)); const UP = up.address().port;

/* ---------- 自己连 CDP 读页面（跟 runner 的连线分开） ---------- */
async function cdpOf(prof) { const [p, pth] = readFileSync(join(prof, 'DevToolsActivePort'), 'utf8').split('\n'); const ws = new WebSocket(`ws://127.0.0.1:${+p}${pth.trim()}`); await new Promise((a, b) => { ws.onopen = a; ws.onerror = b; });
  let id = 0; const wait = new Map(); ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
  const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; wait.set(i, res); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); });
  return { port: +p, send, close: () => ws.close() }; }
async function readOut(prof, path = '/main', ms = 15000) { const c = await cdpOf(prof); try { const t0 = Date.now(); let R = null;
    while (Date.now() - t0 < ms) { const { result } = await send0(c, 'Target.getTargets'); const t = (result?.targetInfos || []).find((x) => x.type === 'page' && x.url.includes(path)); if (t) { const a = await send0(c, 'Target.attachToTarget', { targetId: t.targetId, flatten: true }); const sid = a.result.sessionId;
        const v = await send0(c, 'Runtime.evaluate', { expression: "document.getElementById('out') ? document.getElementById('out').textContent : '{}'", returnByValue: true }, sid); await send0(c, 'Target.detachFromTarget', { sessionId: sid });
        try { R = JSON.parse(v.result.result.value); } catch {} if (R && R.iframe && R.iframeWorker && R.worker && R.shared && (R.service || R.swErr) && R.globals2 && R.ann?.length && (R.accts || R.acctErr)) break; }
      await sleep(400); } return R; } finally { c.close(); } }
const send0 = (c, m, p, s) => c.send(m, p, s);

/* ---------- 对照组：不经过撸毛助手、不加参数的 Chrome（看 webdriver 原本是什么、干净的 window 有哪些全域变数） ---------- */
async function plain(extra = []) { const prof = mkdtempSync(join(tmpdir(), 'fpbase-')); const args = ['--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--no-default-browser-check', ...(HEADLESS ? ['--headless=new'] : []), '--no-sandbox', ...extra, `http://localhost:${PORT}/main`];
  const pr = spawn(exe, args, { stdio: 'ignore', detached: true }); for (let i = 0; i < 100 && !existsSync(join(prof, 'DevToolsActivePort')); i++) await sleep(100); await sleep(300);
  const R = await readOut(prof, '/main', 9000); try { process.kill(-pr.pid); } catch {} await sleep(800); rmSync(prof, { recursive: true, force: true }); return R; }
const base = await plain(); const baseFlag = await plain(['--disable-blink-features=AutomationControlled']);
ok('对照组：一般启动（只开远端除错埠）的 Chrome，navigator.webdriver 原本是 true（证明下面的测试有意义）', base?.main?.wd === true, JSON.stringify(base?.main));
ok('对照组：加 --disable-blink-features=AutomationControlled → false', baseFlag?.main?.wd === false, JSON.stringify(baseFlag?.main));

/* ---------- 真的 runner：本地钱包＋代理（日本），模拟 Windows ---------- */
const d = mkdtempSync(join(tmpdir(), 'fprun-')); const files = {}; const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const fv = { exists: () => true, unlocked: () => true, state: () => ({ accts: [{ a: A1 }] }), claimSigner: () => ({ addrs: () => [A1], unlocked: () => true, ruleOk: () => false, policy: () => ({}) }) };
const logs = []; const AU = makeAuto({ dir: d, read: (f, dflt) => (f in files ? JSON.parse(files[f]) : dflt), write: (f, v) => { files[f] = JSON.stringify(v); }, wallets: {}, vault: fv, headless: HEADLESS, platform: 'win32', log: (m) => logs.push(m) });
AU.setSettings({ wallet: 'key', keyAddrs: [A1] }); await AU.proxySet(A1, `http://127.0.0.1:${UP}`);
const prof = join(d, 'browser', 'w_' + A1.toLowerCase().slice(0, 10));
const r1 = await AU.recStart({ key: 'fp', name: 'fp', url: `http://localhost:${PORT}/main` }); ok('runner：开得起来（代理查到日本）', r1.ok, JSON.stringify(r1) + ' ' + logs.join(' | '));
const R = r1.ok ? await readOut(prof) : null; const port1 = (() => { try { return +readFileSync(join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { return 0; } })();
const env = (x) => x && x.tz === WANT.tz && x.loc === WANT.loc && x.nf === WANT.loc && x.lang === WANT.loc && JSON.stringify(x.langs) === JSON.stringify(R.main.langs) && x.off === -540;
for (const k of ['main', 'iframe', 'iframeWorker', 'worker', 'shared', 'service', 'serviceFirst']) ok(`时区／语言（模拟 Windows 没设 TZ）：${k} = ${WANT.tz}／${WANT.loc}，navigator.languages 跟主页一样`, env(R?.[k]), JSON.stringify(R?.[k] || R?.swErr || null) + (k === 'service' ? ' keys=' + Object.keys(R || {}) : ''));
ok('主页 navigator.languages 是当地语言（ja-JP 开头）', R?.main?.langs?.[0] === 'ja-JP', JSON.stringify(R?.main?.langs));
ok('navigator.webdriver：主页、跨站 iframe 都是 false（Worker 的 navigator 本来就没有这个属性，也不能是 true）', R && ['main', 'iframe'].every((k) => R[k]?.wd === false) && ['worker', 'shared', 'service', 'iframeWorker'].every((k) => R[k] && R[k].wd !== true), JSON.stringify(R && ['main', 'iframe', 'worker', 'shared', 'service'].map((k) => R[k]?.wd)));
const ann = R?.ann || []; const a0 = ann[0] || {};
ok('EIP-6963：有公告（钱包照样能被网页找到）', ann.length >= 1, JSON.stringify(ann));
ok('EIP-6963：名称／rdns／图示看不到任何工具名称', ann.every((x) => !/lumao|撸毛|lm|okx ai|binance ai|local wallet/i.test(x.name + ' ' + x.rdns) && !/lumao|撸毛/i.test(decodeURIComponent(x.icon || ''))), JSON.stringify(ann.map((x) => [x.name, x.rdns])));
ok('EIP-6963：不冒充真实钱包品牌（名称／rdns 不含 MetaMask、OKX、Binance、Trust、Coinbase、Rabby、Phantom…）', ann.every((x) => !/metamask|okx|okex|binance|trust|coinbase|rabby|phantom|bitget|rainbow|zerion|safepal|tokenpocket|imtoken|brave/i.test(x.name + ' ' + x.rdns)) && a0.name === WALLET_INFO.name, JSON.stringify(ann.map((x) => [x.name, x.rdns])));
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
ok('EIP-6963：uuid 是合法的 v4', V4.test(a0.uuid || ''), a0.uuid);
const extra = R ? R.globals2.filter((n) => !(baseFlag?.globals2 || []).includes(n)) : ['?'];
ok('列举 window：跟干净的 Chrome 比，只多了 ethereum（没有任何工具留下的变数）', JSON.stringify(extra) === JSON.stringify(['ethereum']), JSON.stringify(extra));
ok('列举 window：找不到 lm／lumao／双底线开头的变数', R && !R.globals2.some((n) => /^_*lm|lumao|^__|lmbridge|lmresolve|lmchain/i.test(n)), JSON.stringify((R?.globals2 || []).filter((n) => /^_*lm|lumao|^__|lmbridge|lmresolve|lmchain/i.test(n))));
ok('window.ethereum 上没有工具标记（isLumao 之类）、没有 Symbol', R?.eth && !R.eth.own.some((n) => /lumao|lm/i.test(n)) && R.eth.syms === 0, JSON.stringify(R?.eth));
ok('钱包请求照样能来回（eth_chainId 本地回、eth_requestAccounts 经过撸毛助手回）', R?.chainId === '0x1' && Array.isArray(R?.accts) && R.accts[0] === A1.toLowerCase(), JSON.stringify({ c: R?.chainId, a: R?.accts, e: R?.acctErr }));
ok('跨站 iframe 也有拿到结果（真的有跨站 iframe）', !!R?.iframe && !!R?.iframeWorker);
await AU.recStop(true);

/* ---------- ⑥ 快取的浏览器：代理设定变了 → 强制重开（在用中、没被 proxySet 关掉的那种） ---------- */
const r2 = await AU.recStart({ key: 'fp', name: 'fp', url: `http://localhost:${PORT}/main2` }); const R2 = r2.ok ? await readOut(prof, '/main2') : null; const port2 = (() => { try { return +readFileSync(join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { return 0; } })();
ok('同一个工作阶段（浏览器没重开）：uuid 一样（同一次浏览器内一致）', r2.ok && port2 === port1 && R2?.ann?.[0]?.uuid === a0.uuid, JSON.stringify({ port1, port2, u1: a0.uuid, u2: R2?.ann?.[0]?.uuid }));
await AU.proxySet(A1, `http://user:x@127.0.0.1:${UP}`); /* 录制中（在用）改代理：proxySet 不会关它 */
await AU.recStop(true); const r3 = await AU.recStart({ key: 'fp', name: 'fp', url: `http://localhost:${PORT}/main` }); const port3 = (() => { try { return +readFileSync(join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { return 0; } })();
const R3 = r3.ok ? await readOut(prof) : null;
ok('快取的浏览器代理设定跟现在不一样 → 强制关掉重开（新的除错埠）', r3.ok && port3 && port3 !== port2, JSON.stringify({ r3, port2, port3 }));
ok('两个浏览器工作阶段的 uuid 不同、都是 v4', V4.test(R3?.ann?.[0]?.uuid || '') && R3.ann[0].uuid !== a0.uuid, JSON.stringify([a0.uuid, R3?.ann?.[0]?.uuid]));
ok('重开后时区照样套上', env(R3?.main) && env(R3?.worker), JSON.stringify(R3?.main));
await AU.recStop(true); await AU.close(); await sleep(500);

/* ---------- ⑤ 代理能用、查不到所在地区 → fail-closed ---------- */
GEO_OK = false; rmSync(join(prof, 'DevToolsActivePort'), { force: true });
const id = AU.recipeImport({ key: 'fp', name: 'fp', url: `http://localhost:${PORT}/main`, chain: 56, doneText: 'fp', steps: [{ do: 'goto', url: `http://localhost:${PORT}/main` }] }, { allowHttp: true }).id;
const rr = await AU.runAll(id); const last = AU.state().runs[0];
ok('代理能用但查不到所在地区 → 任务不跑、原因 proxyGeo（note=geoUnknown）', !rr.ok && last.status === 'failed' && last.why === 'proxyGeo' && last.note === 'geoUnknown', JSON.stringify([rr, last.status, last.why, last.note]));
ok('fail-closed：浏览器根本没开（没有 DevToolsActivePort）', !existsSync(join(prof, 'DevToolsActivePort')));
const rs = await AU.recStart({ key: 'fp', name: 'fp', url: `http://localhost:${PORT}/main` }); ok('录制也一样：proxyGeo、不开浏览器', !rs.ok && rs.err === 'proxyGeo' && !existsSync(join(prof, 'DevToolsActivePort')), JSON.stringify(rs));
{ const I = await import(new URL('../ui/i18n.mjs', import.meta.url).href); ok('画面原因五种语言都有（ap_proxyGeo／ae_proxyGeo）', ['zh', 'en', 'vi', 'ko', 'ja'].every((l) => I.t(l, 'ap_proxyGeo') !== 'ap_proxyGeo' && I.t(l, 'ae_proxyGeo') !== 'ae_proxyGeo') && /时区/.test(I.t('zh', 'ap_proxyGeo'))); }
GEO_OK = true; await AU.close();

/* ---------- closeLeftover 等程序真的结束 ---------- */
{ const p2 = mkdtempSync(join(tmpdir(), 'fpcl-')); const b = await launch({ exe, profile: p2, headless: true, extraArgs: ['--no-sandbox'] }); const pid = b.proc.pid; const t0 = Date.now(); const done = await closeLeftover(p2); const ms = Date.now() - t0;
  let alive = true; try { process.kill(pid, 0); } catch { alive = false; } await sleep(200); let alive2 = true; try { process.kill(pid, 0); } catch { alive2 = false; }
  let portUp = false; try { const pp = +readFileSync(join(p2, 'DevToolsActivePort'), 'utf8').split('\n')[0]; portUp = (await fetch(`http://127.0.0.1:${pp}/json/version`, { signal: AbortSignal.timeout(800) })).ok; } catch {}
  ok('closeLeftover：回来时除错埠已经不回应、设定档锁已释放', done === true && !portUp && !existsSync(join(p2, 'SingletonLock')), JSON.stringify({ done, portUp, ms, lock: existsSync(join(p2, 'SingletonLock')) }));
  console.log('   （closeLeftover 用了', ms, 'ms；主程序当下', alive ? '还在收尾' : '已结束', '，200ms 后', alive2 ? '还在' : '已结束', '）'); try { b.proc.kill(); } catch {} rmSync(p2, { recursive: true, force: true }); }

site.close(); up.close(); rmSync(d, { recursive: true, force: true });
console.log(`fp_isolation: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

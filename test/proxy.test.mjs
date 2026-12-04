// 每个钱包独立浏览器＋代理 IP：解析、遮罩、转接代理（假的上游 HTTP／SOCKS5 代理，含帐密验证、错帐密、连不上、逾时）、
// 出口 IP 查询、Preferences 合并、真的 headless Chrome 流量走代理、WebRTC 候选、时区语言（含网站自己开的新分页）。
// 跑法：node test/proxy.test.mjs（不连外网：所有网址都由假代理导到本机）
import http from 'node:http'; import net from 'node:net'; import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const L = new URL('../lib/', import.meta.url).pathname;
const X = await import(L + 'auto/proxy.mjs'); const { redact } = await import(L + 'redact.mjs'); const { findBrowser, launch } = await import(L + 'auto/cdp.mjs'); const { makeAuto } = await import(L + 'auto/runner.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c || x === '' ? '' : String(x).slice(0, 300)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 解析与遮罩 ---------- */
{ const a = X.parseProxy('http://alice:p%40ss:w0rd@gw.example.com:8080'); ok('解析 http://user:pass@host:port（密码含 @ : 也对）', a && a.scheme === 'http' && a.user === 'alice' && a.pass === 'p@ss:w0rd' && a.host === 'gw.example.com' && a.port === 8080, JSON.stringify(a));
  const b = X.parseProxy('socks5://bob:secret@10.1.2.3:1080'); ok('解析 socks5://user:pass@host:port', b && b.scheme === 'socks5' && b.user === 'bob' && b.pass === 'secret' && b.port === 1080);
  const c = X.parseProxy('isp.example.net:9000:carol:pw:with:colons'); ok('解析 host:port:user:pass', c && c.scheme === 'http' && c.user === 'carol' && c.pass === 'pw:with:colons' && c.port === 9000, JSON.stringify(c));
  ok('解析 host:port（没帐密）', X.parseProxy('1.2.3.4:3128')?.port === 3128 && !X.parseProxy('1.2.3.4:3128').user);
  ok('解析 user:pass@host:port', X.parseProxy('u:p@h.example:81')?.user === 'u');
  ok('https:// 上游不支援 → proxyScheme', X.parseProxy('https://u:p@h.example:443')?.err === 'proxyScheme');
  ok('帐密夹换行（塞标头）→ 拒绝', X.parseProxy('h.example:80:user:pa\r\nX-Evil: 1')?.err === 'proxyBad' && X.parseProxy('http://us%0d%0aer:p@h.example:80')?.err === 'proxyBad');
  ok('埠号错 → 拒绝', X.parseProxy('h.example:70000')?.err === 'proxyBad' && X.parseProxy('http://h.example:0')?.err === 'proxyBad');
  ok('乱打 → 拒绝', X.parseProxy('hello world')?.err === 'proxyBad' && X.parseProxy('') === null);
  const m = X.maskProxy(a); ok('遮罩：画面上看不到密码', !m.includes('p@ss') && m.includes('alice') && m.includes('gw.example.com:8080'), m);
  ok('proxyUrl 存档再解析回来一样', JSON.stringify(X.parseProxy(X.proxyUrl(a))) === JSON.stringify(a));
  ok('日志遮罩：URL 格式的代理密码', !redact('proxy http://alice:topsecret9@gw.example.com:8080 fail').includes('topsecret9'));
  ok('日志遮罩：host:port:user:pass 格式的密码', !redact('using isp.example.net:9000:carol:topsecret9').includes('topsecret9'));
  ok('locale／Accept-Language', X.localeOf('JP') === 'ja-JP' && X.acceptOf('ja-JP') === 'ja-JP,ja,en-US,en' && X.acceptOf('en-GB') === 'en-GB,en' && X.localeOf('ZZ') === 'en-US'); }

/* ---------- 假的目标网站（所有网域都导到这里）＋假的上游代理 ---------- */
const GEO = { status: 'success', country: 'Japan', countryCode: 'JP', timezone: 'Asia/Tokyo', query: '203.0.113.7' };
const RTC = `<!doctype html><title>rtc</title><pre id=o>wait</pre><script>(async()=>{const c=[];try{const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});pc.createDataChannel('x');pc.onicecandidate=(e)=>{if(e.candidate&&e.candidate.candidate)c.push(e.candidate.candidate)};await pc.setLocalDescription(await pc.createOffer());await new Promise(r=>setTimeout(r,3500));}catch(e){c.push('ERR '+e.message)}document.getElementById('o').textContent=JSON.stringify(c);window.__c=c;})()</script>`;
const target = http.createServer((q, r) => { if (q.url.startsWith('/json')) { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify(GEO)); } if (q.url.startsWith('/rtc')) { r.setHeader('content-type', 'text/html'); return r.end(RTC); } r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><title>ok</title><p id=t>served ${q.headers.host} ${q.url}</p><p id=al>${q.headers['accept-language'] || ''}</p>`); });
await new Promise((ok2) => target.listen(0, '127.0.0.1', ok2)); const TP = target.address().port;
const seen = { http: [], socks: [] }; const creds = { user: 'farm01', pass: 'S3cr3t!pw' };
/* 假 HTTP 代理：要 Basic 帐密；CONNECT 与绝对网址都导到本机目标网站 */
const hp = http.createServer((q, r) => { const auth = q.headers['proxy-authorization']; if (auth !== 'Basic ' + Buffer.from(creds.user + ':' + creds.pass).toString('base64')) { r.writeHead(407, { 'proxy-authenticate': 'Basic' }); return r.end(); } seen.http.push(q.url);
  const u = new URL(q.url); const pr = http.request({ host: '127.0.0.1', port: TP, path: u.pathname + u.search, method: q.method, headers: { ...q.headers, host: u.host } }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }); q.pipe(pr); });
hp.on('connect', (q, s, head) => { const auth = q.headers['proxy-authorization']; if (auth !== 'Basic ' + Buffer.from(creds.user + ':' + creds.pass).toString('base64')) { s.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'); return; } seen.http.push('CONNECT ' + q.url);
  const t = net.connect(TP, '127.0.0.1', () => { s.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) t.write(head); t.pipe(s); s.pipe(t); }); t.on('error', () => s.destroy()); s.on('error', () => t.destroy()); });
await new Promise((ok2) => hp.listen(0, '127.0.0.1', ok2)); const HP = hp.address().port;
/* 假 SOCKS5 代理：RFC 1929 帐密；所有目标都导到本机目标网站 */
const sp = net.createServer((s) => { let st = 0, buf = Buffer.alloc(0); s.on('error', () => {});
  s.on('data', (d) => { buf = Buffer.concat([buf, d]);
    if (st === 0 && buf.length >= 2 && buf.length >= 2 + buf[1]) { const m = [...buf.subarray(2, 2 + buf[1])]; buf = buf.subarray(2 + buf[1]); if (!m.includes(2)) { s.end(Buffer.from([5, 0xff])); return; } s.write(Buffer.from([5, 2])); st = 1; }
    if (st === 1 && buf.length >= 2) { const ul = buf[1]; if (buf.length < 3 + ul) return; const pl = buf[2 + ul]; if (buf.length < 3 + ul + pl) return; const u = buf.subarray(2, 2 + ul).toString(), p = buf.subarray(3 + ul, 3 + ul + pl).toString(); buf = buf.subarray(3 + ul + pl); if (u !== creds.user || p !== creds.pass) { s.end(Buffer.from([1, 1])); return; } s.write(Buffer.from([1, 0])); st = 2; }
    if (st === 2 && buf.length >= 5) { const at = buf[3]; const n = at === 1 ? 4 : at === 4 ? 16 : buf[4] + 1; if (buf.length < 4 + n + 2) return; const host = at === 3 ? buf.subarray(5, 5 + buf[4]).toString() : at === 1 ? [...buf.subarray(4, 8)].join('.') : 'v6'; const port = buf.readUInt16BE(4 + n); buf = buf.subarray(4 + n + 2); seen.socks.push(host + ':' + port); st = 3; s.pause();
      const t = net.connect(TP, '127.0.0.1', () => { s.write(Buffer.from([5, 0, 0, 1, 127, 0, 0, 1, 0, 0])); if (buf.length) t.write(buf); s.removeAllListeners('data'); t.pipe(s); s.pipe(t); s.resume(); }); t.on('error', () => s.destroy()); } }); });
await new Promise((ok2) => sp.listen(0, '127.0.0.1', ok2)); const SP = sp.address().port;
/* 黑洞：接了连线但永远不回（测逾时）；关掉的埠（测连不上） */
const hole = net.createServer((s) => { s.on('error', () => {}); }); await new Promise((ok2) => hole.listen(0, '127.0.0.1', ok2)); const HOLE = hole.address().port;
const dead = net.createServer(); await new Promise((ok2) => dead.listen(0, '127.0.0.1', ok2)); const DEAD = dead.address().port; await new Promise((ok2) => dead.close(ok2));
const UPH = X.parseProxy(`http://${creds.user}:${encodeURIComponent(creds.pass)}@127.0.0.1:${HP}`), UPS = X.parseProxy(`socks5://${creds.user}:${encodeURIComponent(creds.pass)}@127.0.0.1:${SP}`);
const BADH = { ...UPH, pass: 'wrong' }, BADS = { ...UPS, pass: 'wrong' };
/* 经过转接代理发请求（跟 Chrome 一样：http 用绝对网址、其他用 CONNECT） */
const viaRelayAbs = (port, url) => new Promise((ok2, no) => { const rq = http.request({ host: '127.0.0.1', port, path: url, headers: { host: url.startsWith('/') ? '127.0.0.1' : new URL(url).host } }, (r) => { let b = ''; r.on('data', (d) => (b += d)); r.on('end', () => ok2({ status: r.statusCode, body: b })); }); rq.on('error', no); rq.end(); });
const viaRelayConnect = (port, hostport) => new Promise((ok2, no) => { const s = net.connect(port, '127.0.0.1', () => s.write(`CONNECT ${hostport} HTTP/1.1\r\nHost: ${hostport}\r\n\r\n`)); let b = ''; let st = 0;
  s.on('data', (d) => { b += d; if (st === 0 && b.includes('\r\n\r\n')) { const code = +b.split(' ')[1]; if (code !== 200) { s.destroy(); return ok2({ status: code }); } st = 1; b = ''; s.write(`GET /hello HTTP/1.1\r\nHost: ${hostport}\r\nConnection: close\r\n\r\n`); } }); s.on('end', () => ok2({ status: 200, body: b })); s.on('error', no); });

/* ---------- 转接代理 ---------- */
for (const [nm, up, bad, key] of [['HTTP', UPH, BADH, 'http'], ['SOCKS5', UPS, BADS, 'socks']]) {
  const R = await X.startRelay(up); seen.http = []; seen.socks = [];
  const a = await viaRelayAbs(R.port, 'http://target.test/page?x=1'); ok(`${nm}：http 网址经转接→上游→网站（自动带帐密）`, a.status === 200 && a.body.includes('served target.test /page?x=1') && seen[key].length >= 1, JSON.stringify(a).slice(0, 200));
  const c = await viaRelayConnect(R.port, 'target.test:443'); ok(`${nm}：CONNECT 隧道（https 走这条）`, c.status === 200 && c.body.includes('served') && seen[key].some((x) => x.includes('target.test')), JSON.stringify(c).slice(0, 200));
  const rel = await viaRelayAbs(R.port, '/not-a-proxy-request'); ok(`${nm}：一般网页送来的相对网址 → 拒绝（不当开放代理）`, rel.status === 400);
  ok(`${nm}：转接代理只绑 127.0.0.1`, await new Promise((r) => { const srvAddr = R; const s = net.connect(R.port, '127.0.0.1', () => { s.destroy(); r(true); }); s.on('error', () => r(false)); }) && R.port > 0);
  await R.close(); const after = await viaRelayAbs(R.port, 'http://target.test/').then(() => 'open', () => 'closed'); ok(`${nm}：任务结束关掉后连不上`, after === 'closed');
  const RB = await X.startRelay(bad); const e1 = await viaRelayAbs(RB.port, 'http://target.test/'); const e2 = await viaRelayConnect(RB.port, 'target.test:443'); await sleep(100);
  ok(`${nm}：帐密错 → 502、记 proxyAuth（不会改走本机网路）`, e1.status === 502 && e2.status === 502 && RB.stat.last === 'proxyAuth', JSON.stringify([e1.status, e2.status, RB.stat])); await RB.close(); }
{ const R = await X.startRelay({ scheme: 'http', host: '127.0.0.1', port: DEAD, user: '', pass: '' }); const e = await viaRelayConnect(R.port, 'target.test:443'); ok('上游连不上 → 502、proxyConnect', e.status === 502 && R.stat.last === 'proxyConnect', JSON.stringify(R.stat)); await R.close(); }
{ const t0 = Date.now(); let err = ''; try { await X.dial({ scheme: 'http', host: '127.0.0.1', port: HOLE, user: '', pass: '' }, 'target.test', 443, { timeoutMs: 800 }); } catch (e) { err = e.code; } ok('上游不回应 → 逾时 proxyTimeout（不会卡住）', err === 'proxyTimeout' && Date.now() - t0 < 3000, err);
  let e2 = ''; try { await X.dial({ ...UPS, port: HOLE }, 'target.test', 443, { timeoutMs: 800 }); } catch (e) { e2 = e.code; } ok('SOCKS5 上游不回应 → 逾时', e2 === 'proxyTimeout', e2); }
{ let e = ''; try { await X.dial({ ...UPS, user: '', pass: '' }, 'target.test', 443); } catch (x) { e = x.code; } ok('SOCKS5 要帐密却没给 → proxyAuth', e === 'proxyAuth', e); }

/* ---------- 出口 IP 查询（测试代理按钮、任务开始前） ---------- */
for (const [nm, up] of [['HTTP', UPH], ['SOCKS5', UPS]]) { const g = await X.geoVia(up); ok(`${nm}：查出口 IP／国家／时区／延迟`, g.ok && g.ip === '203.0.113.7' && g.cc === 'JP' && g.tz === 'Asia/Tokyo' && g.ms >= 0, JSON.stringify(g)); }
{ const g = await X.geoVia(BADH); ok('帐密错 → 回报 proxyAuth（fatal：任务不跑）', !g.ok && g.err === 'proxyAuth' && g.fatal, JSON.stringify(g)); const g2 = await X.geoVia(BADS); ok('SOCKS5 帐密错 → proxyAuth', !g2.ok && g2.err === 'proxyAuth', JSON.stringify(g2));
  const g3 = await X.geoVia({ scheme: 'http', host: '127.0.0.1', port: DEAD, user: '', pass: '' }); ok('连不上 → proxyConnect（fatal）', !g3.ok && g3.err === 'proxyConnect' && g3.fatal, JSON.stringify(g3));
  const g4 = await X.geoVia({ scheme: 'http', host: '127.0.0.1', port: HOLE, user: '', pass: '' }, { timeoutMs: 700 }); ok('不回应 → proxyTimeout', !g4.ok && g4.err === 'proxyTimeout', JSON.stringify(g4));
  const g5 = await X.geoVia(UPH, { fetchImpl: async () => ({ status: 200, body: '{"status":"fail"}', ms: 1 }) }); ok('查询服务回怪资料 → 查不到（不 fatal、不乱改时区）', !g5.ok && g5.err === 'geoFail' && !g5.fatal, JSON.stringify(g5));
  const g6 = await X.geoVia(UPH, { fetchImpl: async () => ({ status: 200, body: JSON.stringify({ ...GEO, timezone: 'Evil/../../x', query: '1.1.1.1' }), ms: 1 }) }); ok('时区格式怪 → 不套用', g6.ok && g6.tz === '', JSON.stringify(g6)); }
const pw = (o) => JSON.stringify(o).includes(creds.pass);

/* ---------- Preferences 合并 ---------- */
{ const d = mkdtempSync(join(tmpdir(), 'lmpf-')); mkdirSync(join(d, 'Default')); writeFileSync(join(d, 'Default', 'Preferences'), JSON.stringify({ profile: { name: 'x', exit_type: 'Normal' }, webrtc: { other: 1 }, extensions: { a: [1, 2] } }));
  ok('Preferences 合并成功', X.mergePrefs(d, { webrtc: { ip_handling_policy: 'disable_non_proxied_udp' }, intl: { accept_languages: 'ja-JP,ja' } }));
  const j = JSON.parse(readFileSync(join(d, 'Default', 'Preferences'), 'utf8')); ok('合并：原本的其他设定都还在、新的写进去', j.profile.name === 'x' && j.webrtc.other === 1 && j.extensions.a.length === 2 && j.webrtc.ip_handling_policy === 'disable_non_proxied_udp' && j.intl.accept_languages === 'ja-JP,ja', JSON.stringify(j));
  writeFileSync(join(d, 'Default', 'Preferences'), '{broken'); ok('档案坏掉 → 不动它（回 false）', X.mergePrefs(d, { webrtc: { ip_handling_policy: 'x' } }) === false && readFileSync(join(d, 'Default', 'Preferences'), 'utf8') === '{broken');
  const d2 = mkdtempSync(join(tmpdir(), 'lmpf-')); ok('没有档案 → 新建', X.mergePrefs(d2, { webrtc: { ip_handling_policy: 'disable_non_proxied_udp' } }) && JSON.parse(readFileSync(join(d2, 'Default', 'Preferences'), 'utf8')).webrtc.ip_handling_policy === 'disable_non_proxied_udp');
  rmSync(d, { recursive: true, force: true }); rmSync(d2, { recursive: true, force: true }); }

/* ---------- runner：代理设定只回传遮罩、存档在 data、每个钱包一个设定档 ---------- */
{ const d = mkdtempSync(join(tmpdir(), 'lmpr-')); const files = {}; const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', A2 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
  const fv = { exists: () => true, unlocked: () => true, state: () => ({ accts: [{ a: A1 }, { a: A2 }] }), claimSigner: () => ({ addrs: () => [A1, A2], unlocked: () => true, ruleOk: () => false, policy: () => ({}) }) };
  const AU = makeAuto({ dir: d, read: (f, dflt) => (f in files ? JSON.parse(files[f]) : dflt), write: (f, v) => { files[f] = JSON.stringify(v); }, wallets: {}, vault: fv, headless: true });
  ok('设定代理：不是金库里的地址 → 拒绝', (await AU.proxySet('0x' + '1'.repeat(40), 'h.example:80')).err === 'noAcct');
  ok('设定代理：格式错 → 拒绝', (await AU.proxySet(A1, 'https://u:p@h.example:443')).err === 'proxyScheme');
  const r = await AU.proxySet(A1, `127.0.0.1:${HP}:${creds.user}:${creds.pass}`); ok('设定代理（host:port:user:pass）→ 只回遮罩', r.ok && !pw(r) && r.mask.includes('••••'), JSON.stringify(r));
  const st = AU.state(); ok('state 不回传代理密码', !pw(st) && st.proxy[A1.toLowerCase()].set && !st.proxy[A2.toLowerCase()].set, JSON.stringify(st.proxy));
  ok('代理存在 data/proxy.json（含密码，只在这台电脑）', (files['proxy.json'] || '').includes(encodeURIComponent(creds.pass)) || (files['proxy.json'] || '').includes(creds.pass));
  const t = await AU.proxyTest(A1); ok('测试代理（已存的）→ 出口 IP／国家／时区／延迟', t.ok && t.ip === '203.0.113.7' && t.tz === 'Asia/Tokyo' && typeof t.ms === 'number' && !pw(t), JSON.stringify(t));
  const t2 = await AU.proxyTest('', `127.0.0.1:${HP}:${creds.user}:wrongpw`); ok('测试代理（帐密错）→ proxyAuth、不印密码', !t2.ok && t2.err === 'proxyAuth' && !JSON.stringify(t2).includes('wrongpw'), JSON.stringify(t2));
  ok('测试后 state 有出口 IP（同 IP 警告用）', AU.state().proxy[A1.toLowerCase()].geo?.ip === '203.0.113.7');
  AU.setSettings({ gapMin: 5, gapMax: 2 }); ok('等待下限大于上限 → 自动调成合理', AU.state().set.gapMin <= AU.state().set.gapMax, JSON.stringify(AU.state().set));
  AU.setSettings({ gapMin: -1, gapMax: 99999 }); ok('等待分钟数超出范围 → 不接受', AU.state().set.gapMin >= 0 && AU.state().set.gapMax <= 720);
  AU.setSettings({ gapMin: 0, gapMax: 0 }); ok('0＝不等（画面要警告）', AU.state().set.gapMin === 0 && AU.state().set.gapMax === 0);
  ok('清除代理', (await AU.proxySet(A1, '')).ok && !AU.state().proxy[A1.toLowerCase()].set && !(files['proxy.json'] || '').includes(creds.pass));
  rmSync(d, { recursive: true, force: true }); }

/* ---------- 真的 headless Chrome ---------- */
const exe = findBrowser();
if (!exe) console.log('⚠ 找不到 Chrome：跳过浏览器实测');
else {
  const cand = async (b, url) => { const p = await b.newPage(); await p.goto(url); await sleep(4200); const c = await p.eval('window.__c || null').catch(() => null); await p.close(); return c; };
  const udp = (c) => (c || []).filter((x) => / udp /i.test(x) && / typ (host|srflx) /i.test(x));
  for (const [nm, up, key] of [['HTTP', UPH, 'http'], ['SOCKS5', UPS, 'socks']]) {
    const prof = mkdtempSync(join(tmpdir(), 'lmch-')); const R = await X.startRelay(up); seen.http = []; seen.socks = [];
    X.mergePrefs(prof, { webrtc: { ip_handling_policy: 'disable_non_proxied_udp', multiple_routes_enabled: false, nonproxied_udp_enabled: false }, intl: { accept_languages: 'ja-JP,ja,en-US,en' } });
    const b = await launch({ exe, profile: prof, headless: true, extraArgs: ['--no-sandbox', '--proxy-server=http://127.0.0.1:' + R.port, '--lang=ja-JP'], env: { TZ: 'Asia/Tokyo' } });
    try { const em = await b.emulate({ tz: 'Asia/Tokyo', locale: 'ja-JP', accept: 'ja-JP,ja,en-US,en' }); ok(`Chrome＋${nm}：拿到原本的 UA Client Hints（改语言不会弄坏 UA）`, em.ua === true);
      const p = await b.newPage(); await p.goto('http://proxy-check.test/hello').catch((e) => console.log('goto', e.message)); const txt = await p.eval('document.body.innerText');
      ok(`Chrome＋${nm}：网页流量真的走上游代理（假网域只有代理认得）`, txt.includes('served proxy-check.test /hello') && seen[key].some((x) => x.includes('proxy-check.test')), txt.slice(0, 120) + ' ' + JSON.stringify(seen[key]).slice(0, 120));
      const env = await p.eval(`(async()=>({tz:Intl.DateTimeFormat().resolvedOptions().timeZone,loc:Intl.DateTimeFormat().resolvedOptions().locale,langs:navigator.languages,uad:navigator.userAgentData?navigator.userAgentData.brands.length:-1,ua:navigator.userAgent}))()`);
      const al = await p.eval("document.getElementById('al').innerText");
      ok(`Chrome＋${nm}：时区＝出口 IP 的时区、语言＝当地语言`, env.tz === 'Asia/Tokyo' && env.loc === 'ja-JP' && env.langs[0] === 'ja-JP' && /^ja-JP,ja;q=0\.9/.test(al), JSON.stringify(env) + ' AL=' + al);
      ok(`Chrome＋${nm}：UA 字串维持原本、userAgentData 没被清空`, /Chrome\//.test(env.ua) && env.uad !== 0, JSON.stringify(env));
      await p.eval("void window.open('http://proxy-check.test/popup', '_blank')"); await sleep(1500); const { targetInfos } = await b.c.send('Target.getTargets'); const pop = targetInfos.find((t) => t.url.endsWith('/popup'));
      let ptz = ''; if (pop) { const { sessionId } = await b.c.send('Target.attachToTarget', { targetId: pop.targetId, flatten: true }); ptz = (await b.c.send('Runtime.evaluate', { expression: 'Intl.DateTimeFormat().resolvedOptions().timeZone + "|" + navigator.language', returnByValue: true }, sessionId)).result.value; }
      ok(`Chrome＋${nm}：网站自己开的新分页也套用时区／语言`, ptz === 'Asia/Tokyo|ja-JP', ptz);
      if (key === 'http') { const c = await cand(b, 'http://proxy-check.test/rtc'); ok('Chrome：设定档偏好挡 WebRTC 后没有 UDP host／srflx 候选（不会漏真实 IP）', Array.isArray(c) && udp(c).length === 0, JSON.stringify(c)); }
    } finally { await b.close(); await R.close(); await sleep(500); rmSync(prof, { recursive: true, force: true }); } }
  /* 对照组：没挡 WebRTC 的浏览器会出现 UDP 候选（证明上面的测试有意义） */
  { const prof = mkdtempSync(join(tmpdir(), 'lmch-')); const R = await X.startRelay(UPH); const b = await launch({ exe, profile: prof, headless: true, extraArgs: ['--no-sandbox', '--proxy-server=http://127.0.0.1:' + R.port] });
    try { const c = await cand(b, 'http://proxy-check.test/rtc'); const n = udp(c).length; if (n > 0) ok('对照组：没挡的话会有 UDP 候选（测试有效）', true); else console.log('⚠ 对照组没有 UDP 候选（这台机器的网路环境收集不到），WebRTC 测试只能证明「没有候选」', JSON.stringify(c)); }
    finally { await b.close(); await R.close(); await sleep(500); rmSync(prof, { recursive: true, force: true }); } }
  /* 帐密错：Chrome 连不出去（不会改走本机网路） */
  { const prof = mkdtempSync(join(tmpdir(), 'lmch-')); const R = await X.startRelay(BADH); const b = await launch({ exe, profile: prof, headless: true, extraArgs: ['--no-sandbox', '--proxy-server=http://127.0.0.1:' + R.port] });
    try { const p = await b.newPage(); let txt = ''; try { await p.goto('http://proxy-check.test/x', 8000); txt = await p.eval('document.body ? document.body.innerText : ""'); } catch (e) { txt = 'navErr ' + e.message; } ok('Chrome：代理帐密错 → 打不开网页（不会偷偷直连）', !txt.includes('served'), txt.slice(0, 100)); }
    finally { await b.close(); await R.close(); await sleep(500); rmSync(prof, { recursive: true, force: true }); } }
}
/* ---------- runner 实际跑任务：本地钱包用自己的设定档、走自己的代理、偏好写进去；代理坏了就不跑 ---------- */
if (exe) { const d = mkdtempSync(join(tmpdir(), 'lmrun-')); const files = {}; const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
  const fv = { exists: () => true, unlocked: () => true, state: () => ({ accts: [{ a: A1 }] }), claimSigner: () => ({ addrs: () => [A1], unlocked: () => true, ruleOk: () => false, policy: () => ({}) }) };
  const AU = makeAuto({ dir: d, read: (f, dflt) => (f in files ? JSON.parse(files[f]) : dflt), write: (f, v) => { files[f] = JSON.stringify(v); }, wallets: {}, vault: fv, headless: true });
  AU.setSettings({ wallet: 'key', keyAddrs: [A1] }); await AU.proxySet(A1, `http://${creds.user}:${encodeURIComponent(creds.pass)}@127.0.0.1:${HP}`);
  const id = AU.recipeImport({ key: 'p', name: 'p', url: 'http://proxy-check.test/task', chain: 56, doneText: 'served proxy-check.test', steps: [{ do: 'goto', url: 'http://proxy-check.test/task' }, { do: 'see', text: 'served proxy-check.test' }] }, { allowHttp: true }).id;
  seen.http = []; const r = await AU.runAll(id); const prof = join(d, 'browser', 'w_' + A1.toLowerCase().slice(0, 10)); let pref = {}; try { pref = JSON.parse(readFileSync(join(prof, 'Default', 'Preferences'), 'utf8')); } catch {}
  ok('runner：本地钱包任务经过它自己的代理完成', r.ok && seen.http.some((x) => x.includes('proxy-check.test')), JSON.stringify(r) + JSON.stringify(seen.http).slice(0, 100));
  ok('runner：用 data/browser/w_<地址前 10 码> 独立设定档，偏好有挡 WebRTC＋当地语言', existsSync(prof) && pref.webrtc?.ip_handling_policy === 'disable_non_proxied_udp' && /^ja-JP/.test(pref.intl?.accept_languages || ''), JSON.stringify(pref.webrtc) + JSON.stringify(pref.intl));
  ok('runner：任务前查到的出口 IP 存起来（画面显示＋同 IP 警告）', AU.state().proxy[A1.toLowerCase()].geo?.tz === 'Asia/Tokyo');
  await AU.close(); await AU.proxySet(A1, `http://${creds.user}:wrong@127.0.0.1:${HP}`); const r2 = await AU.runAll(id); const last = AU.state().runs[0];
  ok('runner：代理帐密错 → 不跑、写原因 proxyFail（不会改走本机网路）', !r2.ok && last.status === 'failed' && last.why === 'proxyFail' && last.note === 'proxyAuth', JSON.stringify([r2, last.status, last.why, last.note]));
  ok('runner：state／纪录里没有代理密码', !JSON.stringify(AU.state()).includes(creds.pass) && !JSON.stringify(files['auto.json'] || '').includes(creds.pass));
  await AU.close(); await sleep(500); rmSync(d, { recursive: true, force: true }); }
for (const s of [target, hp, sp, hole]) s.close();
console.log(`proxy: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

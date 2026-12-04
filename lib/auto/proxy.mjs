// 每个钱包一个代理 IP（「轻量指纹浏览器」的网路那一层）：
//  · Chrome 的 --proxy-server 不支援帐密 → 在本机起一个只绑 127.0.0.1 的转接代理（每个钱包一个埠），
//    Chrome 只连这个埠；转接代理再连你买的上游代理，自动带帐密（HTTP：CONNECT＋Proxy-Authorization；SOCKS5：RFC 1929 帐密）。
//  · 转接代理只在那个钱包的浏览器开着时存在（任务期间），只收 127.0.0.1，只收「代理格式」的请求（CONNECT 或绝对网址），
//    一般网页用 fetch 打过来（相对网址）一律拒绝 → 不能被别的网页拿来当开放代理。
//  · 上游连不上／帐密错：直接失败（Chrome 显示连线错误），绝不改走本机网路（不会漏出真实 IP）。
//  · 代理密码不进日志、不回传画面：只给 mask()（http://user:••••@host:port）。
import net from 'node:net'; import http from 'node:http'; import https from 'node:https'; import tls from 'node:tls';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs'; import { join } from 'node:path';
const T = { dialMs: 15000, geoMs: 12000, maxHead: 16384, maxBody: 65536 }; /* 技术用：连上游代理等多久、查出口 IP 等多久 */
const E = (code) => Object.assign(new Error(code), { code });
const CODES = new Set(['proxyAuth', 'proxyConnect', 'proxyTimeout', 'proxyRefused', 'proxyClosed', 'proxyBad', 'proxyScheme', 'geoFail']);
const mapErr = (e) => { if (e && CODES.has(e.code)) return e; const c = e?.code || ''; if (c === 'ETIMEDOUT') return E('proxyTimeout'); if (c === 'ECONNRESET' || c === 'EPIPE') return E('proxyClosed'); return E('proxyConnect'); };
const BAD_CH = /[\u0000-\u001f\u007f]/; /* 帐密里不准有换行等控制字元（防止塞 HTTP 标头） */
const HOST_RE = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

/* 解析：http://user:pass@host:port、socks5://user:pass@host:port、host:port:user:pass、host:port（没有帐密） */
export function parseProxy(s) {
  s = String(s ?? '').trim(); if (!s) return null; if (s.length > 600) return { err: 'proxyBad' };
  let scheme = 'http', host = '', port = 0, user = '', pass = '';
  const m = /^([a-z0-9]+):\/\/(?:([^@\s/]*)@)?(\[[0-9a-fA-F:.]+\]|[^:@\s/[\]]+):(\d{1,5})\/?$/i.exec(s);
  if (m) { const sc = m[1].toLowerCase(); if (sc === 'http') scheme = 'http'; else if (sc === 'socks5' || sc === 'socks5h' || sc === 'socks') scheme = 'socks5'; else return { err: 'proxyScheme' }; /* https 上游、socks4 不支援 */
    host = m[3]; port = +m[4]; if (m[2] != null) { const i = m[2].indexOf(':'); try { user = decodeURIComponent(i < 0 ? m[2] : m[2].slice(0, i)); pass = i < 0 ? '' : decodeURIComponent(m[2].slice(i + 1)); } catch { return { err: 'proxyBad' }; } } }
  else if (/^[a-z0-9]+:\/\//i.test(s)) return { err: /^(https|socks4a?):\/\//i.test(s) ? 'proxyScheme' : 'proxyBad' };
  else { const a = /^([^:@\s]+):(\d{1,5})(?::([^:\s]+):(\S+))?$/.exec(s); const b = /^([^:@\s]+):([^@\s]+)@([^:@\s]+):(\d{1,5})$/.exec(s);
    if (a) { host = a[1]; port = +a[2]; user = a[3] || ''; pass = a[4] || ''; } else if (b) { user = b[1]; pass = b[2]; host = b[3]; port = +b[4]; } else return { err: 'proxyBad' }; }
  const h = host.replace(/^\[|\]$/g, ''); if (!(net.isIP(h) || (HOST_RE.test(h) && h.length <= 253))) return { err: 'proxyBad' };
  if (!(port >= 1 && port <= 65535)) return { err: 'proxyBad' };
  if (BAD_CH.test(user) || BAD_CH.test(pass) || Buffer.byteLength(user) > 255 || Buffer.byteLength(pass) > 255) return { err: 'proxyBad' };
  if (pass && !user) return { err: 'proxyBad' };
  return { scheme, host: h, port, user, pass };
}
const hostFmt = (h) => (net.isIPv6(h) ? '[' + h + ']' : h);
/* 存档用的标准写法（含密码，只存在这台电脑的 data/proxy.json） */
export const proxyUrl = (p) => `${p.scheme}://${p.user ? encodeURIComponent(p.user) + ':' + encodeURIComponent(p.pass) + '@' : ''}${hostFmt(p.host)}:${p.port}`;
/* 给画面／日志看的：密码一律遮掉 */
export const maskProxy = (p) => (p && p.host ? `${p.scheme}://${p.user ? p.user.slice(0, 40) + ':••••@' : ''}${hostFmt(p.host)}:${p.port}` : '');

/* 简单的读取器：握手时一段一段读，读完把多读的还回去 */
function reader(sock) { let buf = Buffer.alloc(0), w = null, err = null;
  const take = (k) => { const x = buf.subarray(0, k); buf = buf.subarray(k); return x; };
  const kick = () => { if (!w) return; const r = w.test(); if (r !== undefined) { const x = w; w = null; x.ok(r); } else if (err) { const x = w; w = null; x.no(err); } };
  const onData = (d) => { buf = Buffer.concat([buf, d]); if (buf.length > T.maxHead) { err = E('proxyBad'); sock.destroy(); } kick(); };
  const onEnd = () => { err ||= E('proxyClosed'); kick(); }; const onErr = (e) => { err ||= mapErr(e); kick(); };
  sock.on('data', onData); sock.on('end', onEnd); sock.on('close', onEnd); sock.on('error', onErr);
  return { n: (k) => new Promise((ok, no) => { w = { ok, no, test: () => (buf.length >= k ? take(k) : undefined) }; kick(); }),
    until: (d) => new Promise((ok, no) => { w = { ok, no, test: () => { const i = buf.indexOf(d); return i >= 0 ? take(i + d.length) : undefined; } }; kick(); }),
    done() { sock.pause(); sock.off('data', onData); sock.off('end', onEnd); sock.off('close', onEnd); sock.off('error', onErr); if (buf.length) sock.unshift(buf); buf = Buffer.alloc(0); } }; }
const basic = (p) => 'Basic ' + Buffer.from(p.user + ':' + p.pass, 'utf8').toString('base64');

/* 经过上游代理连到 host:port，回传已经接通的 socket */
export function dial(up, host, port, { timeoutMs = T.dialMs } = {}) {
  return new Promise((resolve, reject) => { let fin = false; const sock = net.connect({ host: up.host, port: up.port }); sock.setNoDelay(true);
    const fail = (e) => { if (fin) return; fin = true; clearTimeout(tm); sock.destroy(); reject(mapErr(e)); };
    const tm = setTimeout(() => fail(E('proxyTimeout')), timeoutMs); sock.once('error', fail);
    sock.once('connect', async () => { const r = reader(sock); try {
      if (up.scheme === 'socks5') {
        sock.write(Buffer.from(up.user ? [5, 2, 0, 2] : [5, 1, 0])); const [v, meth] = await r.n(2); if (v !== 5) throw E('proxyBad');
        if (meth === 2) { if (!up.user) throw E('proxyAuth'); const u = Buffer.from(up.user, 'utf8'), pw = Buffer.from(up.pass, 'utf8'); sock.write(Buffer.concat([Buffer.from([1, u.length]), u, Buffer.from([pw.length]), pw])); const [, st] = await r.n(2); if (st !== 0) throw E('proxyAuth'); }
        else if (meth === 0xff) throw E('proxyAuth'); else if (meth !== 0) throw E('proxyBad');
        let a; if (net.isIPv4(host)) a = Buffer.from([1, ...host.split('.').map(Number)]); else if (net.isIPv6(host)) a = Buffer.concat([Buffer.from([4]), v6bytes(host)]); else { const hb = Buffer.from(host, 'utf8'); if (hb.length > 255) throw E('proxyBad'); a = Buffer.concat([Buffer.from([3, hb.length]), hb]); } /* 网域名称交给上游解析（不在本机查 DNS） */
        sock.write(Buffer.concat([Buffer.from([5, 1, 0]), a, Buffer.from([port >> 8, port & 255])]));
        const h = await r.n(4); if (h[0] !== 5) throw E('proxyBad'); if (h[1] !== 0) throw E('proxyRefused'); const at = h[3]; const len = at === 1 ? 4 : at === 4 ? 16 : at === 3 ? (await r.n(1))[0] : -1; if (len < 0) throw E('proxyBad'); await r.n(len + 2);
      } else {
        const tgt = hostFmt(host) + ':' + port; sock.write(`CONNECT ${tgt} HTTP/1.1\r\nHost: ${tgt}\r\n${up.user ? 'Proxy-Authorization: ' + basic(up) + '\r\n' : ''}\r\n`);
        const head = (await r.until('\r\n\r\n')).toString('latin1'); const code = +(/^HTTP\/1\.[01] (\d{3})/.exec(head) || [])[1];
        if (code === 407) throw E('proxyAuth'); if (!(code >= 200 && code < 300)) throw E(code ? 'proxyRefused' : 'proxyBad'); }
      r.done(); if (fin) return; fin = true; clearTimeout(tm); sock.off('error', fail); resolve(sock);
    } catch (e) { r.done(); fail(e); } }); }); }
function v6bytes(h) { const [a, b = ''] = h.split('::'); const pa = a ? a.split(':') : [], pb = b ? b.split(':') : []; const mid = Array(8 - pa.length - pb.length).fill('0'); const all = h.includes('::') ? [...pa, ...mid, ...pb] : pa; const out = Buffer.alloc(16); all.slice(0, 8).forEach((x, i) => out.writeUInt16BE(parseInt(x || '0', 16), i * 2)); return out; }

const HOP = new Set(['proxy-authorization', 'proxy-connection', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade', 'proxy-authenticate']);
const loop = (a) => /^(127\.|::1$|::ffff:127\.)/.test(String(a || ''));
/* 转接代理：只绑 127.0.0.1、随机埠；onErr 收到错误代码（不含密码） */
export function startRelay(up, { onErr = () => {}, timeoutMs = T.dialMs } = {}) {
  const socks = new Set(); let closed = false; const stat = { ok: 0, err: 0, last: '' };
  const note = (e) => { stat.err++; stat.last = mapErr(e).code; try { onErr(stat.last); } catch {} };
  const srv = http.createServer((req, res) => { /* 一般 http:// 网址：只收「绝对网址」格式（代理才会这样送），相对网址＝不是代理请求，拒绝 */
    if (!loop(req.socket.remoteAddress)) { res.writeHead(403); return res.end(); }
    let u; try { u = new URL(req.url); } catch {} if (!u || u.protocol !== 'http:' || !/^http:\/\//i.test(req.url)) { res.writeHead(400, { connection: 'close' }); return res.end(); }
    const h = {}; for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) h[k] = v;
    const port = +u.port || 80; const host = u.hostname.replace(/^\[|\]$/g, '');
    const opt = up.scheme === 'http' ? { host: up.host, port: up.port, method: req.method, path: req.url, headers: { ...h, ...(up.user ? { 'proxy-authorization': basic(up) } : {}) }, agent: false, timeout: timeoutMs }
      : { host, port, method: req.method, path: (u.pathname || '/') + u.search, headers: h, timeout: timeoutMs, /* 不能加 agent:false：加了 Node 会忽略 createConnection、直接连目标＝漏真实 IP（已实测） */ createConnection: (_o, cb) => { dial(up, host, port, { timeoutMs }).then((s) => { s.resume(); cb(null, s); }, (e) => cb(e)); /* 握手后 socket 是暂停的：http 用户端不会自己恢复 */ } };
    const pr = http.request(opt, (r2) => { if (up.scheme === 'http' && r2.statusCode === 407) { note(E('proxyAuth')); r2.resume(); res.writeHead(502, { connection: 'close' }); return res.end(); } stat.ok++;
      const oh = {}; for (const [k, v] of Object.entries(r2.headers)) if (!HOP.has(k)) oh[k] = v; res.writeHead(r2.statusCode, oh); r2.pipe(res); });
    pr.on('timeout', () => pr.destroy(E('proxyTimeout'))); pr.on('error', (e) => { note(e); if (!res.headersSent) { res.writeHead(502, { connection: 'close' }); } res.end(); });
    req.pipe(pr); });
  srv.on('connect', (req, cs, head) => { socks.add(cs); cs.on('close', () => socks.delete(cs)); cs.on('error', () => {});
    if (!loop(cs.remoteAddress) || closed) return cs.destroy();
    const m = /^(\[[0-9a-fA-F:.]+\]|[^:\s[\]]+):(\d{1,5})$/.exec(String(req.url || '')); const host = m ? m[1].replace(/^\[|\]$/g, '') : ''; const port = m ? +m[2] : 0;
    if (!m || !(port >= 1 && port <= 65535) || !(net.isIP(host) || HOST_RE.test(host))) { cs.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    dial(up, host, port, { timeoutMs }).then((s) => { if (cs.destroyed) return s.destroy(); socks.add(s); s.on('close', () => socks.delete(s)); stat.ok++;
      cs.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head && head.length) s.write(head); s.on('error', () => cs.destroy()); cs.on('error', () => s.destroy()); s.pipe(cs); cs.pipe(s); s.resume(); },
    (e) => { note(e); if (!cs.destroyed) cs.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); }); });
  srv.on('connection', (s) => { socks.add(s); s.on('close', () => socks.delete(s)); });
  srv.on('clientError', (e, s) => { try { s.destroy(); } catch {} });
  return new Promise((ok, no) => { srv.once('error', no); srv.listen(0, '127.0.0.1', () => { srv.off('error', no); ok({ port: srv.address().port, stat,
    close: () => new Promise((r) => { closed = true; for (const s of socks) { try { s.destroy(); } catch {} } socks.clear(); srv.close(() => r()); setTimeout(r, 1500); }) }); }); }); }

/* 经过代理抓一个网址（查出口 IP 用）；回传 { status, body, ms } */
export async function fetchVia(up, url, { timeoutMs = T.geoMs } = {}) { const u = new URL(url); const t0 = Date.now(); const host = u.hostname.replace(/^\[|\]$/g, ''); const port = +u.port || (u.protocol === 'https:' ? 443 : 80);
  const headers = { host: u.host, accept: 'application/json', 'user-agent': 'Mozilla/5.0', connection: 'close' };
  let opt; if (u.protocol === 'http:' && up.scheme === 'http') opt = { host: up.host, port: up.port, path: u.href, headers: { ...headers, ...(up.user ? { 'proxy-authorization': basic(up) } : {}) } };
  else { let s = await dial(up, host, port, { timeoutMs }); s.resume(); if (u.protocol === 'https:') s = tls.connect({ socket: s, servername: host }); const sock = s; opt = { host, port, path: u.pathname + u.search, headers, createConnection: () => sock }; }
  const lib = u.protocol === 'https:' && opt.createConnection ? https : http;
  return new Promise((ok, no) => { const rq = lib.request({ ...opt, method: 'GET', ...(opt.createConnection ? {} : { agent: false }), timeout: timeoutMs }, /* 有 createConnection 时不能加 agent:false（会直接连目标＝漏真实 IP，已实测） */ (r) => { let n = 0; const ch = []; r.on('data', (d) => { n += d.length; if (n > T.maxBody) { rq.destroy(E('proxyBad')); return; } ch.push(d); }); r.on('end', () => ok({ status: r.statusCode, body: Buffer.concat(ch).toString('utf8'), ms: Date.now() - t0 })); r.on('error', (e) => no(mapErr(e))); });
    rq.on('timeout', () => rq.destroy(E('proxyTimeout'))); rq.on('error', (e) => no(mapErr(e))); rq.end(); }); }

/* 查出口 IP 的国家／时区（免金钥服务；ip-api.com 免费版只有 http，查不到再用 ipwho.is）。
   代理本身连不上／帐密错 → fatal（任务不能跑，不然会用错的网路）；只是查询服务失败 → 不改时区，照跑 */
const tzOk = (z) => { if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2}$/.test(String(z || ''))) return false; try { new Intl.DateTimeFormat('en', { timeZone: z }); return true; } catch { return false; } };
const clean = (s, n = 60) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, n);
export async function geoVia(up, { fetchImpl = fetchVia, timeoutMs = T.geoMs } = {}) { const t0 = Date.now(); const errs = [];
  const tries = [['http://ip-api.com/json/?fields=status,country,countryCode,timezone,query', (j) => j.status === 'success' && { ip: j.query, country: j.country, cc: j.countryCode, tz: j.timezone }],
    ['https://ipwho.is/', (j) => j.success === true && { ip: j.ip, country: j.country, cc: j.country_code, tz: j.timezone?.id }]];
  for (const [url, pick] of tries) { try { const r = await fetchImpl(up, url, { timeoutMs }); if (r.status === 407) return { ok: false, err: 'proxyAuth', fatal: true };
      let j = null; try { j = JSON.parse(r.body); } catch {} const g = j && pick(j); if (!g || !net.isIP(String(g.ip || ''))) { errs.push('geoFail'); continue; }
      return { ok: true, ip: String(g.ip), country: clean(g.country), cc: /^[A-Z]{2}$/.test(String(g.cc || '')) ? g.cc : '', tz: tzOk(g.tz) ? g.tz : '', ms: Date.now() - t0, at: Date.now() };
    } catch (e) { const c = CODES.has(e?.code) ? e.code : 'geoFail'; if (['proxyAuth', 'proxyConnect', 'proxyBad'].includes(c)) return { ok: false, err: c, fatal: true }; /* 上游代理本身连不上／帐密错 */ errs.push(c); } }
  if (errs.length && errs.every((x) => x === 'proxyTimeout')) return { ok: false, err: 'proxyTimeout', fatal: true }; /* 两个服务都逾时：代理大概整个不通 */
  return { ok: false, err: 'geoFail', fatal: false }; }

/* 国家 → 浏览器语言（只管常见的；没收录的用 en-US） */
const LOC = { US: 'en-US', GB: 'en-GB', CA: 'en-CA', AU: 'en-AU', NZ: 'en-NZ', IE: 'en-IE', SG: 'en-SG', IN: 'en-IN', PH: 'en-PH', ZA: 'en-ZA', NG: 'en-NG', MY: 'ms-MY', ID: 'id-ID', TH: 'th-TH', VN: 'vi-VN', JP: 'ja-JP', KR: 'ko-KR', CN: 'zh-CN', TW: 'zh-TW', HK: 'zh-HK', MO: 'zh-MO',
  DE: 'de-DE', AT: 'de-AT', CH: 'de-CH', FR: 'fr-FR', BE: 'fr-BE', LU: 'fr-LU', NL: 'nl-NL', ES: 'es-ES', MX: 'es-MX', AR: 'es-AR', CO: 'es-CO', CL: 'es-CL', PE: 'es-PE', PT: 'pt-PT', BR: 'pt-BR', IT: 'it-IT', PL: 'pl-PL', CZ: 'cs-CZ', SK: 'sk-SK', HU: 'hu-HU', RO: 'ro-RO', BG: 'bg-BG', GR: 'el-GR',
  SE: 'sv-SE', NO: 'nb-NO', DK: 'da-DK', FI: 'fi-FI', EE: 'et-EE', LV: 'lv-LV', LT: 'lt-LT', UA: 'uk-UA', RU: 'ru-RU', BY: 'ru-BY', KZ: 'ru-KZ', TR: 'tr-TR', IL: 'he-IL', AE: 'ar-AE', SA: 'ar-SA', EG: 'ar-EG', IR: 'fa-IR', PK: 'ur-PK', BD: 'bn-BD', HR: 'hr-HR', RS: 'sr-RS', SI: 'sl-SI' };
export const localeOf = (cc) => LOC[String(cc || '').toUpperCase()] || 'en-US';
/* Accept-Language 清单（不带 q 值：Chrome 会自己加；带了 q 值反而会原样出现在 navigator.languages，跟真的浏览器不一样） */
export const acceptOf = (loc) => { const base = loc.split('-')[0]; return base === 'en' ? `${loc},en` : `${loc},${base},en-US,en`; };

/* 合并写入设定档的 Default/Preferences（浏览器关着时才写；原本的其他设定一律保留；档案坏了就不动它） */
export function mergePrefs(profile, patch) { const d = join(profile, 'Default'); const f = join(d, 'Preferences'); let cur = {};
  if (existsSync(f)) { try { cur = JSON.parse(readFileSync(f, 'utf8')); if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return false; } catch { return false; } }
  const merge = (a, b) => { for (const [k, v] of Object.entries(b)) { if (v && typeof v === 'object' && !Array.isArray(v)) { if (!a[k] || typeof a[k] !== 'object' || Array.isArray(a[k])) a[k] = {}; merge(a[k], v); } else if (v !== undefined) a[k] = v; } return a; };
  merge(cur, patch); mkdirSync(d, { recursive: true }); const tmp = f + '.lmtmp'; writeFileSync(tmp, JSON.stringify(cur)); renameSync(tmp, f); return true; }

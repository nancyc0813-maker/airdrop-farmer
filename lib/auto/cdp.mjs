// 撸毛助手专用浏览器：用你电脑上的 Chrome／Edge／Brave，开一个「撸毛专用」的独立设定档（跟你平常用的分开）。
// 透过 Chrome 官方的 DevTools Protocol 控制（零依赖，Node 22+ 内建 WebSocket）。Mac、Windows、Linux 都能用。
// 私钥不经过这里：钱包要嘛是你装在这个设定档里的钱包插件（你自己按确认），要嘛是 OKX AI 钱包（私钥在 OKX 的安全环境里）。
import { spawn } from 'node:child_process'; import http from 'node:http'; import { existsSync, readFileSync, mkdirSync, rmSync } from 'node:fs'; import { join } from 'node:path'; import { randomUUID, randomBytes } from 'node:crypto';
const T = { bootMs: 25000, pollMs: 200, cmdMs: 30000, loadMs: 45000 }; /* 技术用：启动等多久、指令逾时、等页面载入 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* 强制杀掉整棵浏览器程序树（含 renderer／GPU 等子程序），确保「关窗＝全停、按停止＝全停」，不留背景偷跑。
   Windows：taskkill /T 连子程序一起杀；Mac／Linux：浏览器是用 detached 开的（自成一个程序组，pgid＝pid），杀整个程序组。 */
function killTree(proc) {
  const pid = proc && proc.pid; if (!pid) return;
  try {
    if (process.platform === 'win32') { try { spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); } catch {} }
    else { try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} } }
  } catch {}
}

export function findBrowser(env = process.env, plat = process.platform) {
  const c = plat === 'win32'
    ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((d) => [join(d, 'Google', 'Chrome', 'Application', 'chrome.exe'), join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(d, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')])
    : plat === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', join(env.HOME || '', 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return c.find((p) => p && existsSync(p)) || '';
}

/* 一条 CDP 连线（浏览器层级，分页用 sessionId 区分） */
class Conn {
  constructor(ws) { this.ws = ws; this.id = 0; this.wait = new Map(); this.subs = new Set();
    ws.addEventListener('message', (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.id && this.wait.has(m.id)) { const w = this.wait.get(m.id); this.wait.delete(m.id); clearTimeout(w.t); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
      else if (m.method) for (const f of this.subs) try { f(m); } catch {} });
    ws.addEventListener('close', () => { for (const w of this.wait.values()) w.no(new Error('browser closed')); this.wait.clear(); this.closed = true; for (const f of this.subs) try { f({ method: '_closed' }); } catch {} }); }
  send(method, params = {}, sessionId) { if (this.closed) return Promise.reject(new Error('browser closed')); const id = ++this.id;
    return new Promise((ok, no) => { const t = setTimeout(() => { this.wait.delete(id); no(new Error('timeout ' + method)); }, T.cmdMs); this.wait.set(id, { ok, no, t }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }); }
  on(f) { this.subs.add(f); return () => this.subs.delete(f); }
}

/* 关掉还开着、但这次还没接上的专用浏览器（例如自动更新重开后）：照设定档里的连接埠找到它，请它自己关 */
export async function closeLeftover(profile, ms = 10000) { try { const [p, pth] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); if (!+p) return true; const alive = async () => { try { const r = await fetch(`http://127.0.0.1:${+p}/json/version`, { signal: AbortSignal.timeout(1500) }); return r.ok; } catch { return false; } }; if (!(await alive())) return true;
  const ws = new WebSocket(`ws://127.0.0.1:${+p}${pth.trim()}`); await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', no, { once: true }); setTimeout(no, 1500); }); ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  /* 等它真的关掉（连接埠不再回应、设定档锁释放）才往下走：不然马上重开会撞到同一个设定档（browserBusy），或接回还开着、用旧代理的那个 */
  const t0 = Date.now(); while (Date.now() - t0 < ms) { await sleep(250); if (!(await alive()) && !existsSync(join(profile, 'SingletonLock'))) break; } try { ws.close(); } catch {} return !(await alive()); } catch { return true; } }
export async function launch({ exe = findBrowser(), profile, headless = false, extraArgs = [], env = null, reuse = true } = {}) {
  if (typeof WebSocket === 'undefined') throw new Error('needNode22');
  if (!exe) throw new Error('noBrowser'); mkdirSync(profile, { recursive: true }); const portFile = join(profile, 'DevToolsActivePort');
  /* 撸毛助手重开（例如自动更新）时，专用浏览器可能还开着：直接接回去，不重开一个 */
  if (reuse) try { const [p0, pth0] = readFileSync(portFile, 'utf8').split('\n'); if (+p0) { const r = await fetch(`http://127.0.0.1:${+p0}/json/version`, { signal: AbortSignal.timeout(1500) }); if (r.ok) { const ws0 = new WebSocket(`ws://127.0.0.1:${+p0}${pth0.trim()}`); await new Promise((ok, no) => { ws0.addEventListener('open', ok, { once: true }); ws0.addEventListener('error', () => no(new Error('cdp')), { once: true }); }); const c0 = new Conn(ws0); await c0.send('Target.setDiscoverTargets', { discover: true }); await c0.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}); return new Browser(c0, null); } } } catch {}
  rmSync(portFile, { force: true });
  /* 不带 --enable-automation（本来就没带）；加 --disable-blink-features=AutomationControlled：Chrome 只要开了远端除错埠就会把 navigator.webdriver 设成 true，
     这个参数让它跟一般手动开的 Chrome 一样是 false（Chrome 官方参数，不改任何网页程式） */
  const args = ['--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-features=Translate', '--disable-blink-features=AutomationControlled', ...(headless ? ['--headless=new'] : []), ...extraArgs, 'about:blank'];
  const proc = spawn(exe, args, { stdio: 'ignore', detached: process.platform !== 'win32', ...(env ? { env: { ...process.env, ...env } } : {}) }); proc.on('error', () => {});
  const t0 = Date.now(); let port = 0, path = '';
  while (Date.now() - t0 < T.bootMs) { try { const [p, pth] = readFileSync(portFile, 'utf8').split('\n'); if (+p) { port = +p; path = pth.trim(); break; } } catch {} if (proc.exitCode != null) break; await sleep(T.pollMs); }
  if (!port) { const code = proc.exitCode; try { proc.kill(); } catch {} killTree(proc); throw new Error(code ? 'browserFail' : 'browserBusy'); } /* 浏览器自己当掉（结束码不是 0）≠ 已经开着 */ /* 同一个设定档已经开着（另一个视窗）会这样 */
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`); await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => no(new Error('cdp connect')), { once: true }); });
  const c = new Conn(ws); await c.send('Target.setDiscoverTargets', { discover: true }); await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}); /* 审查 B：自动化浏览器一律不下载档案（挡恶意网页丢 .exe） */
  return new Browser(c, proc);
}

const rid = () => '_' + randomBytes(9).toString('hex'); /* 随机名字（合法的 JS 名称），每个浏览器工作阶段都不一样 */
export class Browser {
  constructor(c, proc) { this.c = c; this.proc = proc; /* 这个工作阶段的随机识别：钱包 uuid、隔离环境名、内部通道名（网页看不到、也每次不同） */
    this.k = { uuid: randomUUID(), world: rid(), bindW: rid(), bindR: rid(), mark: rid() }; }
  get closed() { return this.c.closed; }
  async newPage(url = 'about:blank') { const { targetId } = await this.c.send('Target.createTarget', { url: 'about:blank' }); const { sessionId } = await this.c.send('Target.attachToTarget', { targetId, flatten: true });
    const p = new Page(this.c, sessionId, targetId, this.k); await p.init(); if (url !== 'about:blank') await p.goto(url); return p; }
  /* 钱包插件跳出的确认视窗（分页／弹窗网址是 chrome-extension://）：列出来给「等你按确认」用 */
  async popups() { const { targetInfos } = await this.c.send('Target.getTargets'); return targetInfos.filter((t) => /^chrome-extension:\/\//.test(t.url) && (t.type === 'page' || t.type === 'other')); }
  async close() { try { await Promise.race([this.c.send('Browser.close'), sleep(1200)]); } catch {} try { this.proc?.kill(); } catch {} killTree(this.proc); /* 先请它自己关（最多等 1.2 秒），再强制杀整棵树，保证不留背景 */ }
  /* 时区／语言跟着代理 IP：每个执行环境（分页、网站自己开的新分页／弹出视窗、跨站 iframe、Worker、SharedWorker、Service Worker）
     一建立就先停住 → 套用 → 才让它开始跑；每一层都再开自动连接（flatten），里面再生出来的 iframe／Worker 也一样。
     UA 字串维持浏览器原本的；一定要连同原本的 UA Client Hints 一起给（只给 UA 字串的话，Chrome 会把 navigator.userAgentData 清空、
     Sec-CH-UA 标头消失，反而跟真的浏览器不一样——已实测）。拿不到原本的 Client Hints 就不改 UA，只靠设定档的语言偏好。 */
  async emulate(o) { const emu = { tz: o.tz || '', locale: o.locale || '', accept: o.accept || '' }; this.emu = emu; this.emuLog = [];
    try { const v = await this.c.send('Browser.getVersion'); const meta = await uaMeta(this); if (v.userAgent && meta) { emu.ua = v.userAgent; emu.meta = meta; } } catch {}
    if (!this._emuOn) { this._emuOn = true; this.c.on((m) => { if (m.method === 'Target.attachedToTarget') this._emu(m.params).catch(() => {}); }); }
    await this.c.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }); return { ua: !!emu.ua }; }
  async _emu({ sessionId, targetInfo, waitingForDebugger }) { const s = (m, p = {}) => this.c.send(m, p, sessionId); const e = this.emu; const ty = targetInfo.type; const rec = { type: ty, tz: false, locale: false, ua: false };
    const want = !!e && ['page', 'iframe', 'worker', 'shared_worker', 'service_worker'].includes(ty);
    /* 指令一次全部排进这个环境的指令队列（CDP 照顺序处理），最后才「开始执行」：
       Service Worker 停在起点时不会回覆 Emulation 指令（要等它开始跑才回），所以不能一个一个等回覆——排在「开始执行」前面，开始跑之前就会先套用 */
    const jobs = []; const q = (k, m, p) => { const pr = s(m, p).then(() => true, () => false); if (k) jobs.push(pr.then((v) => { rec[k] = v; })); else jobs.push(pr); return pr; };
    if (want) { if (e.tz) q('tz', 'Emulation.setTimezoneOverride', { timezoneId: e.tz });
      if (e.locale) q('locale', 'Emulation.setLocaleOverride', { locale: e.locale });
      if (e.ua && e.accept) jobs.push(s('Network.setUserAgentOverride', { userAgent: e.ua, acceptLanguage: e.accept, userAgentMetadata: e.meta }).then(() => true, () => s('Emulation.setUserAgentOverride', { userAgent: e.ua, acceptLanguage: e.accept, userAgentMetadata: e.meta }).then(() => true, () => false)).then((v) => { rec.ua = v; }));
      /* 往下一层：这个环境里再生出来的跨站 iframe、Worker 也要先停住、套好才跑 */
      q('', 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }); }
    const sw = ty === 'service_worker'; if (!sw) await Promise.all(jobs); /* 一般环境：等全部套好才开始跑 */
    if (waitingForDebugger) await s('Runtime.runIfWaitingForDebugger').catch(() => {});
    if (sw) await Promise.race([Promise.all(jobs), sleep(T.cmdMs)]);
    if (this.emuLog) { this.emuLog.push(rec); if (this.emuLog.length > 200) this.emuLog.shift(); } }
}
/* 读浏览器原本的 UA Client Hints：开一个只绑 127.0.0.1 的小网页（安全来源才读得到），读完就关 */
async function uaMeta(b) { const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>.</title>'); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  let tid = null; try { ({ targetId: tid } = await b.c.send('Target.createTarget', { url: `http://127.0.0.1:${srv.address().port}/` })); const { sessionId } = await b.c.send('Target.attachToTarget', { targetId: tid, flatten: true });
    for (let i = 0; i < 40; i++) { const r = await b.c.send('Runtime.evaluate', { expression: "document.readyState === 'complete' && !!navigator.userAgentData", returnByValue: true }, sessionId).catch(() => null); if (r?.result?.value) break; await sleep(100); }
    const r = await b.c.send('Runtime.evaluate', { expression: "navigator.userAgentData.getHighEntropyValues(['architecture','bitness','fullVersionList','model','platformVersion','wow64','formFactors'])", awaitPromise: true, returnByValue: true }, sessionId); const h = r?.result?.value;
    if (!h || !Array.isArray(h.brands) || !h.brands.length) return null;
    return { brands: h.brands, fullVersionList: h.fullVersionList || [], platform: String(h.platform || ''), platformVersion: String(h.platformVersion || ''), architecture: String(h.architecture || ''), model: String(h.model || ''), mobile: !!h.mobile, bitness: String(h.bitness || ''), wow64: !!h.wow64, ...(Array.isArray(h.formFactors) ? { formFactors: h.formFactors } : {}) };
  } catch { return null; } finally { if (tid) await b.c.send('Target.closeTarget', { targetId: tid }).catch(() => {}); srv.close(); } }

export class Page {
  constructor(c, sid, tid, k = {}) { this.c = c; this.sid = sid; this.tid = tid; this.k = k; this.bindings = new Map(); this.loaded = 0; this.dialogs = []; this.ctx = new Map(); /* 执行环境 → 真正的网址来源（网页自己说的来源不可信） */
    this.ctl = new Map(); /* 执行环境 → 钱包桥的回覆把手（只有这条 CDP 连线拿得到，网页的全域变数里没有） */ this.iso = 0; /* 主框架的隔离环境（跟网页共用画面，但网页的程式看不到它的变数） */
    c.on((m) => { if (m.sessionId !== this.sid) return;
      if (m.method === 'Page.loadEventFired') this.loaded++;
      else if (m.method === 'Runtime.executionContextCreated') { const x = m.params.context; this.ctx.set(x.id, x.origin || ''); if (k.world && x.name === k.world && x.auxData?.frameId === this.tid) this.iso = x.id; }
      else if (m.method === 'Runtime.executionContextDestroyed') { const id = m.params.executionContextId; this.ctx.delete(id); this.ctl.delete(id); if (this.iso === id) this.iso = 0; }
      else if (m.method === 'Runtime.executionContextsCleared') { this.ctx.clear(); this.ctl.clear(); this.iso = 0; }
      else if (m.method === 'Runtime.consoleAPICalled') this._adopt(m.params);
      else if (m.method === 'Runtime.bindingCalled') { const f = this.bindings.get(m.params.name); if (f) f(m.params.payload, this.ctx.get(m.params.executionContextId) || '', m.params.executionContextId); }
      else if (m.method === 'Page.javascriptDialogOpening') { this.dialogs.push(m.params.message); this.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); } }); /* 网页跳出 alert／confirm：一律按取消，不让它卡住 */ }
  send(m, p) { return this.c.send(m, p, this.sid); }
  async init() { await this.send('Page.enable'); await this.send('Runtime.enable'); await this.send('Page.setLifecycleEventsEnabled', { enabled: true }).catch(() => {}); }
  /* 钱包桥一启动就用（它自己保存的、网页改不到的）console.debug 交出回覆把手；只认这个工作阶段的随机记号。
     马上换到自己的物件群组，网页洗版 console 也不会把它挤掉 */
  async _adopt(p) { const a = p.args || []; if (!this.k.mark || a.length < 2 || a[0].value !== this.k.mark || !a[1].objectId) return; this.ctl.set(p.executionContextId, a[1].objectId); /* 先用 console 给的把手（马上能回覆，不会跟第一个钱包请求赛跑），再换到自己的群组 */
    try { const r = await this.send('Runtime.callFunctionOn', { objectId: a[1].objectId, functionDeclaration: 'function () { return this; }', objectGroup: this.k.mark }); if (r?.result?.objectId) this.ctl.set(p.executionContextId, r.result.objectId); } catch {} }
  async ctlCall(ctxId, fn, args = []) { const o = this.ctl.get(ctxId); if (!o) throw new Error('noCtl'); const r = await this.send('Runtime.callFunctionOn', { objectId: o, functionDeclaration: fn, arguments: args.map((value) => ({ value })), returnByValue: true }); if (r.exceptionDetails) throw new Error('ctl'); return r.result?.value; }
  async ctlAll(fn, args = []) { for (const id of [...this.ctl.keys()]) await this.ctlCall(id, fn, args).catch(() => {}); }
  /* 注入：world=true 放进隔离环境（网页列举不到、改不到）；钱包桥这种网页一定要看得到的（window.ethereum）才放主环境 */
  async inject(src, { world = false } = {}) { await this.send('Page.addScriptToEvaluateOnNewDocument', { source: src, runImmediately: true, ...(world && this.k.world ? { worldName: this.k.world } : {}) }); }
  async bind(name, fn, { world = false } = {}) { this.bindings.set(name, fn); await this.send('Runtime.addBinding', { name, ...(world && this.k.world ? { executionContextName: this.k.world } : {}) }); }
  async goto(url, ms = T.loadMs) { const n = this.loaded; const r = await this.send('Page.navigate', { url }); if (r.errorText) throw new Error('nav ' + r.errorText); const t0 = Date.now(); while (this.loaded === n && Date.now() - t0 < ms) await sleep(T.pollMs); await sleep(600); return this.url(); }
  /* 在网页的主环境执行（网页自己的变数看得到）——自动任务本身不用这个 */
  async eval(expr, awaitP = true, contextId) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: awaitP, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'js error').slice(0, 200)); return r.result?.value; }
  /* 在隔离环境执行（找按钮、读画面文字、选下拉选单）：网页改过的原型、埋的陷阱都碰不到，也不会留下任何全域变数 */
  async q(expr, awaitP = true) { if (!this.iso && this.k.world) { try { const r = await this.send('Page.createIsolatedWorld', { frameId: this.tid, worldName: this.k.world }); if (r?.executionContextId) this.iso = r.executionContextId; } catch {} }
    if (!this.iso) return this.eval(expr, awaitP); try { return await this.eval(expr, awaitP, this.iso); } catch (e) { if (!/context/i.test(e.message)) throw e; this.iso = 0; throw e; } }
  async url() { try { const h = await this.send('Page.getNavigationHistory'); const e = h?.entries?.[h.currentIndex]; if (e?.url) return e.url; } catch {} try { return await this.eval('location.href'); } catch { return ''; } } /* 用浏览器自己的纪录（不在网页里执行任何东西、换页中也读得到） */
  async shot() { const r = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); return Buffer.from(r.data, 'base64'); }
  async click(x, y) { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); }
  async type(text) { await this.send('Input.insertText', { text: String(text) }); }
  async key(k) { const map = { Enter: [13, '\r'], Tab: [9, '\t'], Escape: [27, ''] }; const [code, txt] = map[k] || [0, '']; await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, windowsVirtualKeyCode: code, text: txt }); await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code }); }
  async front() { await this.c.send('Target.activateTarget', { targetId: this.tid }).catch(() => {}); }
  async close() { await this.c.send('Target.closeTarget', { targetId: this.tid }).catch(() => {}); }
}

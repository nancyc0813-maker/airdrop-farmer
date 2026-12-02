// 撸毛助手专用浏览器：用你电脑上的 Chrome／Edge／Brave，开一个「撸毛专用」的独立设定档（跟你平常用的分开）。
// 透过 Chrome 官方的 DevTools Protocol 控制（零依赖，Node 22+ 内建 WebSocket）。Mac、Windows、Linux 都能用。
// 私钥不经过这里：钱包要嘛是你装在这个设定档里的钱包插件（你自己按确认），要嘛是 OKX AI 钱包（私钥在 OKX 的安全环境里）。
import { spawn } from 'node:child_process'; import { existsSync, readFileSync, mkdirSync, rmSync } from 'node:fs'; import { join } from 'node:path';
const T = { bootMs: 25000, pollMs: 200, cmdMs: 30000, loadMs: 45000 }; /* 技术用：启动等多久、指令逾时、等页面载入 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
export async function closeLeftover(profile) { try { const [p, pth] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); if (!+p) return; const r = await fetch(`http://127.0.0.1:${+p}/json/version`, { signal: AbortSignal.timeout(1500) }); if (!r.ok) return;
  const ws = new WebSocket(`ws://127.0.0.1:${+p}${pth.trim()}`); await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', no, { once: true }); setTimeout(no, 1500); }); ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); await new Promise((r2) => setTimeout(r2, 500)); try { ws.close(); } catch {} } catch {} }
export async function launch({ exe = findBrowser(), profile, headless = false, extraArgs = [] } = {}) {
  if (typeof WebSocket === 'undefined') throw new Error('needNode22');
  if (!exe) throw new Error('noBrowser'); mkdirSync(profile, { recursive: true }); const portFile = join(profile, 'DevToolsActivePort');
  /* 撸毛助手重开（例如自动更新）时，专用浏览器可能还开着：直接接回去，不重开一个 */
  try { const [p0, pth0] = readFileSync(portFile, 'utf8').split('\n'); if (+p0) { const r = await fetch(`http://127.0.0.1:${+p0}/json/version`, { signal: AbortSignal.timeout(1500) }); if (r.ok) { const ws0 = new WebSocket(`ws://127.0.0.1:${+p0}${pth0.trim()}`); await new Promise((ok, no) => { ws0.addEventListener('open', ok, { once: true }); ws0.addEventListener('error', () => no(new Error('cdp')), { once: true }); }); const c0 = new Conn(ws0); await c0.send('Target.setDiscoverTargets', { discover: true }); await c0.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}); return new Browser(c0, null); } } } catch {}
  rmSync(portFile, { force: true });
  const args = ['--remote-debugging-port=0', '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--disable-features=Translate', ...(headless ? ['--headless=new'] : []), ...extraArgs, 'about:blank'];
  const proc = spawn(exe, args, { stdio: 'ignore', detached: process.platform !== 'win32' }); proc.on('error', () => {});
  const t0 = Date.now(); let port = 0, path = '';
  while (Date.now() - t0 < T.bootMs) { try { const [p, pth] = readFileSync(portFile, 'utf8').split('\n'); if (+p) { port = +p; path = pth.trim(); break; } } catch {} if (proc.exitCode != null) break; await sleep(T.pollMs); }
  if (!port) { const code = proc.exitCode; try { proc.kill(); } catch {} throw new Error(code ? 'browserFail' : 'browserBusy'); } /* 浏览器自己当掉（结束码不是 0）≠ 已经开着 */ /* 同一个设定档已经开着（另一个视窗）会这样 */
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`); await new Promise((ok, no) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => no(new Error('cdp connect')), { once: true }); });
  const c = new Conn(ws); await c.send('Target.setDiscoverTargets', { discover: true }); await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {}); /* 审查 B：自动化浏览器一律不下载档案（挡恶意网页丢 .exe） */
  return new Browser(c, proc);
}

export class Browser {
  constructor(c, proc) { this.c = c; this.proc = proc; }
  get closed() { return this.c.closed; }
  async newPage(url = 'about:blank') { const { targetId } = await this.c.send('Target.createTarget', { url: 'about:blank' }); const { sessionId } = await this.c.send('Target.attachToTarget', { targetId, flatten: true });
    const p = new Page(this.c, sessionId, targetId); await p.init(); if (url !== 'about:blank') await p.goto(url); return p; }
  /* 钱包插件跳出的确认视窗（分页／弹窗网址是 chrome-extension://）：列出来给「等你按确认」用 */
  async popups() { const { targetInfos } = await this.c.send('Target.getTargets'); return targetInfos.filter((t) => /^chrome-extension:\/\//.test(t.url) && (t.type === 'page' || t.type === 'other')); }
  async close() { try { await this.c.send('Browser.close'); } catch {} try { this.proc?.kill(); } catch {} }
}

export class Page {
  constructor(c, sid, tid) { this.c = c; this.sid = sid; this.tid = tid; this.bindings = new Map(); this.loaded = 0; this.dialogs = []; this.ctx = new Map(); /* 执行环境 → 真正的网址来源（网页自己说的来源不可信） */
    c.on((m) => { if (m.sessionId !== this.sid) return;
      if (m.method === 'Page.loadEventFired') this.loaded++;
      else if (m.method === 'Runtime.executionContextCreated') this.ctx.set(m.params.context.id, m.params.context.origin || '');
      else if (m.method === 'Runtime.executionContextDestroyed') this.ctx.delete(m.params.executionContextId);
      else if (m.method === 'Runtime.executionContextsCleared') this.ctx.clear();
      else if (m.method === 'Runtime.bindingCalled') { const f = this.bindings.get(m.params.name); if (f) f(m.params.payload, this.ctx.get(m.params.executionContextId) || ''); }
      else if (m.method === 'Page.javascriptDialogOpening') { this.dialogs.push(m.params.message); this.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); } }); /* 网页跳出 alert／confirm：一律按取消，不让它卡住 */ }
  send(m, p) { return this.c.send(m, p, this.sid); }
  async init() { await this.send('Page.enable'); await this.send('Runtime.enable'); await this.send('Page.setLifecycleEventsEnabled', { enabled: true }).catch(() => {}); }
  async inject(src) { await this.send('Page.addScriptToEvaluateOnNewDocument', { source: src, runImmediately: true }); try { await this.eval(src); } catch {} }
  async bind(name, fn) { this.bindings.set(name, fn); await this.send('Runtime.addBinding', { name }); }
  async goto(url, ms = T.loadMs) { const n = this.loaded; const r = await this.send('Page.navigate', { url }); if (r.errorText) throw new Error('nav ' + r.errorText); const t0 = Date.now(); while (this.loaded === n && Date.now() - t0 < ms) await sleep(T.pollMs); await sleep(600); return this.url(); }
  async eval(expr, awaitP = true) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: awaitP, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'js error').slice(0, 200)); return r.result?.value; }
  async url() { try { return await this.eval('location.href'); } catch { return ''; } }
  async shot() { const r = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); return Buffer.from(r.data, 'base64'); }
  async click(x, y) { for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); }
  async type(text) { await this.send('Input.insertText', { text: String(text) }); }
  async key(k) { const map = { Enter: [13, '\r'], Tab: [9, '\t'], Escape: [27, ''] }; const [code, txt] = map[k] || [0, '']; await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, windowsVirtualKeyCode: code, text: txt }); await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, windowsVirtualKeyCode: code }); }
  async front() { await this.c.send('Target.activateTarget', { targetId: this.tid }).catch(() => {}); }
  async close() { await this.c.send('Target.closeTarget', { targetId: this.tid }).catch(() => {}); }
}

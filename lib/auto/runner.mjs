import { safeErr } from '../safeerr.mjs';
// 自动任务引擎（参考 airdrop-agent 的做法，自己重写，私钥一律不碰）：
//  · 每个项目一份「任务脚本」：打开网址 → 点按钮 → 填资料 → 确认画面文字 …
//  · 最简单的做法是「录制」：你在撸毛专用浏览器里自己做一次，之后照着重做
//  · 卡住就停（验证码、要你登入、找不到按钮、钱包要你确认）：存截图、写原因，等你处理完按「继续」——绝不假装完成
//  · 每一步都存截图当证明
//  · 签名／交易都先过安全规则（policy.mjs），该问你的一定停下来问你
import { join } from 'node:path'; import { mkdirSync, writeFileSync, rmSync, existsSync, readdirSync, renameSync } from 'node:fs';
import { launch, findBrowser, closeLeftover } from './cdp.mjs'; import { BRIDGE, RECORDER, FIND, BLOCKERS, SAMETAB_MAIN, SAMETAB_ISO, SELECT } from './page.mjs'; import { dayUsed, host, domainOk } from './policy.mjs'; import { rpc, READ, RPC, killAllCli } from './wallet.mjs'; import { makeGate } from './gate.mjs'; import { redact } from '../redact.mjs'; import { parseProxy, proxyUrl, maskProxy, startRelay, geoVia, localeOf, acceptOf, mergePrefs } from './proxy.mjs'; import { randomInt, createHash } from 'node:crypto';
const T = { findMs: 15000, pollMs: 400, gateMs: 15 * 60e3, extWaitMs: 5 * 60e3, stepGapMs: [700, 1800], keepRuns: 60, keepProofRuns: 20, maxSteps: 80 }; /* 技术用：找按钮等多久、批准等多久、等你在钱包插件按确认多久、每步之间的停顿（像真人）、纪录保留几笔 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const rnd = (a, b) => a + Math.random() * (b - a);
/* 社群平台（X、Discord）官方禁止自动操作一般帐号，会被封号：录制和重播一律不做，停下来请你自己手动完成 */
export const SOCIAL_RE = /(^|\.)(x\.com|twitter\.com|discord\.com|discord\.gg|discordapp\.com)$/i; const isSocial = (h) => SOCIAL_RE.test(String(h || ''));
const nid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const DEF = { wallet: 'ext', maxTxUsd: 20, maxDayUsd: 50, autopilot: false, gapMin: 3, gapMax: 25 }; /* 预设：用你自己的钱包插件、每笔上限 20 美元、每天 50 美元、自动排程关；批次时每个钱包之间随机等 3～25 分钟 */
export const GAP_MAX = 720; /* 钱包之间等待的上限（分钟） */

export function makeAuto({ dir, read, write, wallets: W0, vault = null, onKill = () => {}, usdOf = () => null, notify = async () => {}, onDone = () => {}, log = () => {}, headless = false, gateOpts = {}, platform = process.platform }) { /* platform：测试用（模拟 Windows 不设 TZ） */
  const S0 = read('auto.json', {}); const S = S0 && typeof S0 === 'object' && !Array.isArray(S0) ? S0 : {}; const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}); S.recipes = obj(S.recipes); for (const k of ['rules', 'spent', 'runs']) if (!Array.isArray(S[k])) S[k] = []; /* 档案坏掉也照样开得起来 */ S.set = { ...DEF, ...obj(S.set) }; S.kill = !!S.kill; S.rules = S.rules.filter((r) => r.host && Array.isArray(r.addrs)); /* 旧格式规则（没绑网站／地址）一律作废 */ for (const r of S.runs) if (['running', 'parked', 'waitYou'].includes(r.status)) { r.status = 'stopped'; r.why = 'restart'; } /* 程式重开：之前没跑完的标成已停止 */
  if (!Array.isArray(S.set.keyAddrs)) S.set.keyAddrs = []; if (!Array.isArray(S.set.blacklist)) S.set.blacklist = [];
  const save = () => write('auto.json', S);
  /* 本地私钥钱包：这里只有「状态／地址」，没有任何签名或送出的方法——那些只在统一动作闸门（gate.mjs）里 */
  const vAddrs = () => (vault ? vault.state().accts.map((a) => a.a) : []); const keyAddrs = () => { const all = vAddrs(); const low = new Set(all.map((a) => a.toLowerCase())); const sel = S.set.keyAddrs.filter((a) => low.has(String(a).toLowerCase())); return sel.length ? sel : all.slice(0, 1); };
  const wallets = { ...W0, key: { kind: 'key', async status() { return { installed: vAddrs().length > 0, loggedIn: !!vault && vault.unlocked() }; }, async address() { return keyAddrs()[0] || ''; } } }; const proofDir = join(dir, 'proofs'); const profile = join(dir, 'browser');
  let B = null; /* 最近用的那个浏览器 */ const BS = new Map(); /* 设定档 → { b, relay }：本地钱包批次时一个钱包一个设定档（Cookie、登入、localStorage 完全分开） */ let cur = null; /* 目前正在跑的那一个（一次只跑一个） */
  const PX0 = read('proxy.json', {}); const PX = { w: obj(PX0?.w), geo: obj(PX0?.geo) }; const pxSave = () => write('proxy.json', PX); /* 每个钱包的代理（含密码，只存在这台电脑）；画面只拿得到遮掉密码的版本 */
  let batch = null; /* 批次进行中：{ i, n, nextAt, stop } */ let rec = null; /* 录制中 */ const gates = new Map(); /* 等你批准的签名／交易 */
  const addr = { okx: '', baw: '', key: '' }; const Q = { p: Promise.resolve() }; /* 所有页面的钱包请求排同一条队，一次一笔 */

  /* 哪个设定档：本地钱包＝每个钱包一个 data/browser/w_<地址前 10 码>；其他钱包模式维持原本的 data/browser */
  const wk = (a) => String(a || '').toLowerCase(); const profOf = (a) => (S.set.wallet === 'key' && /^0x[0-9a-fA-F]{40}$/.test(String(a || '')) ? join(profile, 'w_' + wk(a).slice(0, 10)) : profile);
  const inUse = (prof) => [cur, rec, ...S.runs.filter((r) => r.status === 'parked' && r._page)].some((x) => x && x._prof === prof); /* 正在跑、在录、停在网页等你处理的 */
  async function dropB(prof) { const e = BS.get(prof); if (!e) return; BS.delete(prof); if (B === e.b) B = null; try { await e.b.close(); } catch {} try { await e.relay?.close(); } catch {} }
  async function dropAll() { for (const p of [...BS.keys()]) await dropB(p); }
  const pxOf = (a) => { const r = PX.w[wk(a)]; const p = r ? parseProxy(r.u) : null; return p && !p.err ? p : null; };
  /* 浏览器的「设定指纹」：开的时候用哪个代理（没有代理＝空）。快取里的浏览器设定跟现在不一样 → 强制关掉重开，不沿用旧代理／本机网路 */
  const cfgOf = (px) => (px ? createHash('sha256').update(proxyUrl(px)).digest('hex') : '');
  async function browser(a = '') { const prof = profOf(a); const px = prof !== profile ? pxOf(a) : null; const cfg = cfgOf(px);
    const e0 = BS.get(prof); if (e0 && !e0.b.closed && e0.cfg === cfg) { B = e0.b; return e0.b; } if (e0) await dropB(prof);
    for (const p of [...BS.keys()]) if (p !== prof && !inUse(p)) await dropB(p); /* 换钱包：前一个钱包的浏览器关掉（停在网页等你处理的保留） */
    const extra = headless ? ['--no-sandbox'] : []; let relay = null, emu = null, env = null;
    /* 每个钱包自己的设定档：之前留着的同一个浏览器（不知道当时用什么代理）一律先关掉、等它真的结束，才用这次的设定重开 */
    if (prof !== profile) await closeLeftover(prof);
    if (px) {
      const g = await geoVia(px); PX.geo[wk(a)] = { ...g, at: Date.now() }; pxSave(); if (!g.ok && g.fatal) throw Object.assign(new Error('proxyFail'), { why: g.err }); /* 代理连不上／帐密错：不跑（绝不改用本机网路） */
      /* 代理能用、但查不到出口在哪（时区／国家）：fail-closed 不跑——不然浏览器会用这台电脑的时区／语言，跟代理 IP 对不上 */
      if (!g.ok || !g.tz || !g.cc) throw Object.assign(new Error('proxyFail'), { why: 'geoUnknown' });
      relay = await startRelay(px, { onErr: (c) => log('proxy 0x…' + wk(a).slice(-4) + ': ' + c) });
      const loc = localeOf(g.cc);
      /* 挡 WebRTC 漏真实 IP：只能靠设定档偏好（实测 Chrome 153 的 --force-webrtc-ip-handling-policy 启动参数无效，所以不用） */
      const pref = { webrtc: { ip_handling_policy: 'disable_non_proxied_udp', multiple_routes_enabled: false, nonproxied_udp_enabled: false }, ...(loc ? { intl: { accept_languages: acceptOf(loc) } } : {}) };
      if (!mergePrefs(prof, pref)) { try { renameSync(join(prof, 'Default', 'Preferences'), join(prof, 'Default', 'Preferences.bad')); } catch {} if (!mergePrefs(prof, pref)) { await relay.close().catch(() => {}); throw Object.assign(new Error('proxyFail'), { why: 'prefs' }); } } /* 设定档坏掉（Chrome 自己也会丢掉它）：搬开重写；写不进去就不跑 */
      extra.push('--proxy-server=http://127.0.0.1:' + relay.port, ...(loc ? ['--lang=' + loc] : []));
      emu = { tz: g.tz, locale: loc, accept: loc ? acceptOf(loc) : '' }; if (platform !== 'win32') env = { TZ: g.tz }; /* Windows 不认 TZ 环境变数：靠下面每个执行环境的模拟（含 iframe／Worker） */ }
    const o = { profile: prof, headless, extraArgs: extra, env, reuse: prof === profile }; let b;
    try { try { b = await launch(o); } catch (e) { if (!/browserBusy|browserFail/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 2000)); b = await launch(o); } } /* 第一次开常遇到 Chrome 升级设定档后自己重开，等一下再试一次 */
    catch (e) { await relay?.close().catch(() => {}); throw e; }
    if (emu) { try { await b.emulate(emu); } catch (e) { await b.close().catch(() => {}); await relay?.close().catch(() => {}); log('proxy: emulate ' + safeErr(e)); throw Object.assign(new Error('proxyFail'), { why: 'emulate' }); } } /* 时区／语言套不上：不跑 */
    BS.set(prof, { b, relay, cfg }); B = b; return b; }
  async function walletAddr(kind) { if (kind === 'key') return (addr.key = keyAddrs()[0] || ''); if (addr[kind]) return addr[kind]; const w = wallets[kind]; if (!w) return ''; try { addr[kind] = await w.address(); } catch {} return addr[kind]; }

  /* ---------- 签名／交易请求（来自网页的钱包桥） ----------
     来源用浏览器回报的真实网址（只接受主网页，不理 iframe／广告）；一次只处理一个请求（防止同时塞一堆交易绕过上限）；
     这一步还有请求没处理完，就不会往下一步走、也不会说「完成」 */
  async function onWallet(page, ctx, payload, realOrigin, cid) { let q; try { q = JSON.parse(payload); } catch { return; } q.origin = realOrigin || ''; if (!/^https?:\/\//.test(q.origin)) return; let top = ''; try { top = new URL(await page.url()).origin; } catch {} if (top !== q.origin) return;
    const reply = (ok, v) => page.ctlCall(cid, 'function (i, o, v) { this.r(i, o, v); }', [+q.id, !!ok, v ?? null]).catch(() => {}); /* 回给发出请求的那个执行环境 */
    const local = new Set(['eth_chainId', 'eth_accounts', 'net_version']); if (READ.has(q.method) || local.has(q.method)) { try { reply(true, await handle(ctx, q, page)); } catch (e) { reply(false, { message: String(e.message || e), code: e.code || -32603 }); } return; } /* 只读：不用排队 */
    ctx.pending++; const job = (Q.p = Q.p.then(async () => { try { const v = await handle(ctx, q, page); reply(true, v); } catch (e) { ctx.lastErr = redact(String(e.message || e)).slice(0, 300); reply(false, { message: e.block ? 'User rejected: ' + e.why : redact(String(e.message || e)).slice(0, 300), code: e.code || 4001 }); } finally { ctx.pending--; } })); return job; }
  async function handle(ctx, q, page, opt = {}) { const m = q.method; const dead = () => S.kill || ctx.closed;
    if (READ.has(m)) return rpc(ctx.chain, m, q.params);
    if (m === 'eth_chainId') return '0x' + ctx.chain.toString(16); if (m === 'net_version') return String(ctx.chain); if (m === 'eth_accounts') return ctx.addr ? [ctx.addr] : [];
    if (m === 'wallet_switchEthereumChain' || m === 'wallet_addEthereumChain') { const c = parseInt(q.params?.[0]?.chainId, 16); if (!RPC[c]) throw Object.assign(new Error('chainUnsupported'), { code: 4902 }); ctx.chain = c; await page.ctlAll('function (c) { this.c(c); }', ['0x' + c.toString(16)]); return null; }
    if (m === 'wallet_watchAsset') return true;
    if (dead()) throw Object.assign(new Error('killed'), { code: 4001 });
    const h = host(q.origin); if (!domainOk(h, ctx.domains)) { const ok = await gate(ctx, { kind: 'domain', host: h, method: m, level: 'hard' }); if (!ok || dead()) throw new Error('rejected'); ctx.domains.push(h); } /* 陌生网站：先问你（只对这一次跑有效，不会写进脚本） */
    if (m === 'eth_requestAccounts' || m === 'wallet_requestPermissions') return m === 'eth_requestAccounts' ? [ctx.addr] : [{ parentCapability: 'eth_accounts' }];
    return G.actionGate(ctx, q, opt); /* 交易、授权、签名：只走统一动作闸门（所有钱包、所有来源） */ }


  /* 等你批准：画面上会跳出来（也会发 TG 提醒）。逾时＝拒绝。高风险（hard）的不能记住 */
  function gate(ctx, info) { const id = nid('g'); const g = { id, at: Date.now(), recipe: ctx.recipe?.id || '', recipeName: ctx.recipe?.name || ctx.name || '', ...info };
    return new Promise((ok) => { g.done = (yes, remember, extra) => { if (!gates.has(id)) return; gates.delete(id); ctx.gates?.delete(id); if (yes) info.result = { remember: !!remember, amount: extra?.amount != null ? String(extra.amount).slice(0, 80) : '' };
        /* 记住的规则改由 gate.mjs 用金库签章后存（审查） */
        if (cur && cur.status === 'waitYou' && !gates.size) cur.status = 'running'; ok(!!yes && !S.kill && !ctx.closed); };
      gates.set(id, g); (ctx.gates ||= new Set()).add(id); if (cur) { cur.status = 'waitYou'; cur.why = 'gate'; } notify('gate', g).catch(() => {});
      setTimeout(() => g.done(false), T.gateMs); }); }
  /* 统一动作闸门：所有交易／授权／签名的唯一入口 */
  const G = makeGate({ S, save, wallets, vault, rpc, usdOf, ask: gate, log, notify: async () => false, /* 核准通知由上面的 gate() 统一发 */ ...gateOpts });
  /* 页面关了／任务停了：它还在等你的批准全部取消 */
  function dropGates(ctx) { ctx.closed = true; for (const id of ctx.gates || []) { const g = gates.get(id); if (g) g.done(false); } }

  async function proof(run, page, n, label) { try { const d = join(proofDir, run.id); mkdirSync(d, { recursive: true }); const f = String(n).padStart(2, '0') + '.jpg'; writeFileSync(join(d, f), await page.shot()); run.proofs.push({ n, f, label: String(label).slice(0, 80), at: Date.now() }); } catch {} }
  async function find(page, el, ms = T.findMs) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (S.kill) return null; try { const r = await page.q(FIND(el)); if (r && r.n) return r; } catch {} await sleep(T.pollMs); } return null; }
  /* 按钮找不到时先判断：①画面上已经有「完成后要看到的字」＝今天做过了 ②下一步的东西已经在画面上＝这一步是只会出现一次的（cookie 横幅、已经连好的钱包），跳过 */
  /* 网页上的字常常换行（标题被拆成两行）、多空白：比对前统一成单一空白、不分大小写 */
  const nt = (x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase(); const hasText = (txt, want) => !!nt(want) && nt(txt).includes(nt(want));
  async function missing(page, R, i) { if (R.doneText) { const txt = await page.q('document.body.innerText').catch(() => ''); if (hasText(txt, R.doneText)) return 'already'; }
    const did = await page.q(`(() => { const re = /^(✓|✔|☑)|checked[- ]?in|claimed|completed|already|come back|next (claim|check)|done today|已签到|已簽到|已领取|已領取|已完成|明天再来|明日再來/i; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; }; return [...document.querySelectorAll('button,[role=button],a')].some((e) => vis(e) && re.test((e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 40))); })()`).catch(() => false); if (did) return 'already'; /* 按钮变成「已签到／已领取／Claimed ✓」＝今天做过了 */
    const nx = R.steps[i + 1]; if (nx && ['click', 'type', 'select'].includes(nx.do) && nx.el && (await find(page, nx.el, 3000))) return 'skip'; return ''; }
  async function blocked(page) { try { return await page.q(BLOCKERS); } catch { return ''; } }
  /* 钱包插件跳出确认视窗：等你按 */
  async function waitExt() { const t0 = Date.now(); let seen = false; while (Date.now() - t0 < T.extWaitMs) { if (S.kill) return false; const p = B ? await B.popups().catch(() => []) : []; if (p.length) { seen = true; if (cur) { cur.status = 'waitYou'; cur.why = 'walletConfirm'; } } else if (seen) { if (cur) cur.status = 'running'; return true; } else if (Date.now() - t0 > 2500) return true; await sleep(800); } return false; }

  /* 点完之后：等一下看网页有没有发出钱包请求，有的话等它处理完（包括等你批准），才往下走 */
  async function settle(ctx) { await sleep(4000); /* 很多网站要先抓报价、模拟，过几秒才跳出交易 */ const t0 = Date.now(); while (ctx.pending > 0) { if (S.kill || ctx.closed) return false; if (Date.now() - t0 > T.gateMs + 60e3) return false; await sleep(300); } return !S.kill; }
  async function openPage(ctx, holder = null) { if (S.set.wallet !== 'ext') { const a = ctx.addr || (await walletAddr(S.set.wallet)); if (!a) throw new Error('walletNotReady'); ctx.addr = a; }
    if (holder) holder._prof = profOf(ctx.addr); const b = await browser(ctx.addr); const page = await b.newPage(); await page.front(); await page.inject(SAMETAB_MAIN); await page.inject(SAMETAB_ISO, { world: true });
    if (S.set.wallet !== 'ext') { const a = ctx.addr; await page.bind(page.k.bindW, (p, o, cid) => onWallet(page, ctx, p, o, cid)); await page.inject(BRIDGE({ addr: a, chainId: ctx.chain, uuid: page.k.uuid, bind: page.k.bindW, mark: page.k.mark })); }
    return page; }

  /* ---------- 跑一个任务脚本 ---------- */
  async function run(recipeId, { from = 0, manual = true, addr: who = '' } = {}) {
    if (S.kill) return { ok: false, err: 'killed' }; if (!vault?.exists?.()) return { ok: false, err: 'needVault' }; /* 先设核准密码才能跑（不会跑到一半卡在要核准却没密码） */ if (cur && (cur.status === 'running' || cur.status === 'waitYou')) return { ok: false, err: 'busy' };
    const R = S.recipes[recipeId]; if (!R) return { ok: false, err: 'noRecipe' }; if (!findBrowser()) return { ok: false, err: 'noBrowser' };
    if (S.set.wallet === 'key' && !who) who = keyAddrs()[0] || ''; const runRec = cur = { id: nid('r'), recipe: R.id, name: R.name, key: R.key, at: Date.now(), status: 'running', step: from, why: '', proofs: [], manual, ...(S.set.wallet === 'key' ? { addr: who } : {}) };
    S.runs.unshift(runRec); S.runs = S.runs.slice(0, T.keepRuns); prune(); save();
    const ctx = { recipe: R, chain: +R.chain || 1, domains: [...new Set([host(R.url), ...(R.domains || [])].filter(Boolean))], txs: [], addr: S.set.wallet === 'key' ? who : '', pending: 0 };
    let page; try { page = await openPage(ctx, runRec); } catch (e) { if (e.message === 'proxyFail') { runRec.note = String(e.why || ''); return finish(runRec, 'failed', e.why === 'geoUnknown' ? 'proxyGeo' : 'proxyFail'); } return finish(runRec, 'failed', safeErr(e)); }
    runRec._page = page; runRec._ctx = ctx; return steps(runRec, page, ctx, from); }
  async function steps(runRec, page, ctx, from) { const R = S.recipes[runRec.recipe];
    for (let i = from; i < Math.min(R.steps.length, T.maxSteps); i++) { const s = R.steps[i]; runRec.step = i; runRec.status = 'running'; runRec.why = ''; save();
      if (S.kill) return finish(runRec, 'stopped', 'killed');
      const blk = await blocked(page); if (blk) return park(runRec, page, i, blk);
      { let ch = ''; try { ch = host(await page.url()); } catch {} if (isSocial(ch)) return park(runRec, page, i, 'social'); }
      try {
        if (s.do === 'goto') { const h = host(s.url); if (isSocial(h)) return park(runRec, page, i, 'social'); if (!domainOk(h, ctx.domains)) return park(runRec, page, i, 'domain'); await page.goto(s.url); }
        else if (s.do === 'click') { const r = await find(page, s.el); if (!r) { const m = await missing(page, R, i); if (m === 'already') return already(runRec, page, R); if (m === 'skip') { await proof(runRec, page, i, 'skip|' + stepLabel(s).split('|')[1]); continue; } return park(runRec, page, i, 'notFound'); } if (r.n > 1 && r.why !== 'css') return park(runRec, page, i, 'ambiguous'); /* 有好几个一样的、又分不出是哪个：停下来问你，不乱点 */ await page.click(r.x, r.y); if (S.set.wallet === 'ext') { const ok = await waitExt(); if (!ok) return park(runRec, page, i, 'walletConfirm'); } else { const ok = await settle(ctx); if (!ok) return park(runRec, page, i, S.kill ? 'killed' : 'walletTimeout'); if (ctx.lastErr) return park(runRec, page, i, /^blocked:/.test(ctx.lastErr) ? 'gateBlock' : /rejected|killed/.test(ctx.lastErr) ? 'walletDenied' : /okxEmailCode|bawApp|bawNoPersonalSign/.test(ctx.lastErr) ? ctx.lastErr.match(/okxEmailCode|bawApp|bawNoPersonalSign/)[0] : 'walletError', ctx.lastErr.slice(0, 160)); } }
        else if (s.do === 'select') { const r = await find(page, s.el); if (!r) { const m = await missing(page, R, i); if (m === 'already') return already(runRec, page, R); if (m === 'skip') continue; return park(runRec, page, i, 'notFound'); } const done = await page.q(SELECT(s.el, s.value, s.label)).catch(() => 0); if (!done) return park(runRec, page, i, 'notFound'); }
        else if (s.do === 'type') { if (s.secret || s.value == null) return park(runRec, page, i, 'secret'); const r = await find(page, s.el); if (!r) { const m = await missing(page, R, i); if (m === 'already') return already(runRec, page, R); if (m === 'skip') continue; return park(runRec, page, i, 'notFound'); } await page.click(r.x, r.y); await page.q('document.activeElement && document.activeElement.select && document.activeElement.select()').catch(() => {}); await page.type(s.value); }
        else if (s.do === 'see') { const t0 = Date.now(); let ok = false; while (Date.now() - t0 < T.findMs) { const txt = await page.q('document.body.innerText').catch(() => ''); if (hasText(txt, s.text)) { ok = true; break; } await sleep(T.pollMs); } if (!ok) return park(runRec, page, i, 'notSeen'); }
        else if (s.do === 'wait') await sleep(Math.min(+s.ms || 1000, 120000));
        else if (s.do === 'manual') return park(runRec, page, i, 'manual', s.note);
        else if (s.do === 'tx') { const res = await onWalletDirect(ctx, s); if (!res.ok) return park(runRec, page, i, res.err || 'txFailed', res.note || ''); }
      } catch (e) { const msg = String(e.message || e); return park(runRec, page, i, /walletNotReady|noWallet/.test(msg) ? 'walletNotReady' : /okxEmailCode|bawApp/.test(msg) ? msg.match(/okxEmailCode|bawApp/)[0] : 'error', safeErr(e)); }
      await sleep(rnd(...T.stepGapMs)); await proof(runRec, page, i, stepLabel(s)); }
    if (!(await settle(ctx))) return park(runRec, page, R.steps.length - 1, 'walletTimeout'); if (ctx.lastErr) return park(runRec, page, R.steps.length - 1, /^blocked:/.test(ctx.lastErr) ? 'gateBlock' : 'walletError', ctx.lastErr.slice(0, 160));
    if (R.doneText) { const t0 = Date.now(); let ok = false; while (Date.now() - t0 < T.findMs) { const txt = await page.q("document.body.innerText + ' ' + (window.__seen || '')").catch(() => ''); if (hasText(txt, R.doneText)) { ok = true; break; } await sleep(T.pollMs); } if (!ok) return park(runRec, page, R.steps.length - 1, 'notSeen', R.doneText); } /* 你设定的「完成后要看到的字」没出现＝不算完成 */
    const b2 = await blocked(page); if (b2) return park(runRec, page, R.steps.length - 1, b2);
    runRec.txs = ctx.txs; runRec.addr = ctx.addr; if (!R.doneText) { finish(runRec, 'unverified'); await page.close(); return { ok: true, unverified: true }; } /* 没设「完成后要看到的字」：做完了但无法确认成功，不算完成、不勾任务 */
    R.lastOk = Date.now(); R.okCount = (R.okCount || 0) + 1; finish(runRec, 'done'); try { onDone(R, runRec); } catch {} await page.close(); return { ok: true }; }
  /* 脚本里直接写好的链上交易（不用开网站，例如每天跟某个合约互动一次） */
  async function onWalletDirect(ctx, s) { const fake = { eval: async () => {}, ctlAll: async () => {}, ctlCall: async () => {} }; try { if (S.set.wallet === 'ext') return { ok: false, err: 'extNoDirect' }; /* v1.2.3：插件模式没有钱包桥，脚本里的直接交易步骤做不了，要说清楚原因，不能显示成「钱包没准备好」 */ const a = ctx.addr || (await walletAddr(S.set.wallet)); if (!a) return { ok: false, err: 'walletNotReady' }; ctx.addr = a; ctx.chain = +s.chain || ctx.chain;
      await handle(ctx, { id: 0, method: 'eth_sendTransaction', params: [{ to: s.to, data: s.data, value: s.value || '0x0' }], origin: ctx.recipe.url || 'https://' + (ctx.domains[0] || 'local') }, fake, { need: s.need ?? null }); return { ok: true }; } catch (e) { return { ok: false, err: e.block ? 'gateBlock' : safeErr(e), note: e.block ? e.why : '' }; } }
  function stepLabel(s) { const x = s.do === 'click' ? s.el?.text || s.el?.ph || s.el?.name || s.el?.css || '' : s.do === 'select' ? (s.label || s.value || '') : s.do === 'type' ? s.el?.ph || s.el?.name || s.el?.css || '' : s.do === 'goto' ? host(s.url) : s.do === 'see' ? s.text : s.do === 'tx' ? String(s.to || '').slice(0, 10) : ''; return s.do + '|' + String(x).slice(0, 60); } /* 「动作|对象」，画面再翻成各语言 */
  /* 今天已经做过了：算完成（勾掉任务），不要当成失败吵你 */
  async function already(runRec, page, R) { await proof(runRec, page, runRec.step, 'already|'); runRec.txs = runRec._ctx?.txs || []; R.lastOk = Date.now(); R.okCount = (R.okCount || 0) + 1; finish(runRec, 'done', 'already'); try { onDone(R, runRec); } catch {} await page.close().catch(() => {}); return { ok: true, already: true }; }
  async function park(runRec, page, i, why, note = '') { if (runRec.status === 'stopped' || runRec.status === 'done') return { ok: false, parked: runRec.why }; const le = runRec._ctx?.lastErr; if (le && (why === 'notSeen' || why === 'notFound')) { why = /^blocked:/.test(le) ? 'gateBlock' : /rejected|killed/.test(le) ? 'walletDenied' : 'walletError'; note = le.slice(0, 160); } note = redact(String(note || '')).slice(0, 200); if (runRec._ctx) runRec._ctx.lastErr = ''; if (cur === runRec) cur = null; runRec.status = 'parked'; runRec.step = i; runRec.why = why; runRec.note = note; await proof(runRec, page, i, 'parked|' + why); save(); notify('parked', runRec).catch(() => {}); return { ok: false, parked: why }; }
  /* 用完就把专用浏览器关掉（没有在跑、没有在录、没有停下来等你的任务） */
  let idleT = null; function closeIdle() { clearTimeout(idleT); idleT = setTimeout(async () => { for (const p of [...BS.keys()]) if (!inUse(p)) await dropB(p); }, 30000); } /* 没在用的浏览器（和它的转接代理）全部关掉 */
  function finish(runRec, status, why = '') { if (runRec._ctx && status !== 'done') dropGates(runRec._ctx); else if (runRec._ctx) runRec._ctx.closed = true; runRec.status = status; runRec.why = why; runRec.end = Date.now(); delete runRec._page; delete runRec._ctx; delete runRec._prof; if (cur === runRec) cur = null; save(); closeIdle(); return { ok: status === 'done', status, why }; }
  /* 你处理好之后按「继续」：从卡住那一步重新做（录到的「输入密码」这种步骤会跳过） */
  async function resume(runId, { skip = false } = {}) { if (S.kill) return { ok: false, err: 'killed' }; if (cur && cur !== r0(runId) && (cur.status === 'running' || cur.status === 'waitYou')) return { ok: false, err: 'busy' }; const r = r0(runId); if (!r || r.status !== 'parked' || !r._page) return { ok: false, err: 'noRun' }; cur = r; r._ctx.lastErr = ''; return steps(r, r._page, r._ctx, r.step + (skip ? 1 : 0)); }
  function r0(id) { return S.runs.find((x) => x.id === id); }
  async function abort(runId) { const r = S.runs.find((x) => x.id === runId); if (!r) return { ok: false }; if (r._page) await r._page.close().catch(() => {}); finish(r, 'stopped', 'byYou'); return { ok: true }; }
  function prune() { try { const keep = new Set(S.runs.slice(0, T.keepProofRuns).map((r) => r.id)); if (existsSync(proofDir)) for (const d of readdirSync(proofDir)) if (!keep.has(d)) rmSync(join(proofDir, d), { recursive: true, force: true }); } catch {} }

  /* ---------- 录制：你做一次，我记下来 ---------- */
  async function recStart({ key, name, url, chain = 1 }) { if (!vault?.exists?.()) return { ok: false, err: 'needVault' }; if (cur && cur.status === 'running') return { ok: false, err: 'busy' }; if (rec) await recStop(true); if (isSocial(host(url))) return { ok: false, err: 'social' };
    const ctx = { recipe: null, name, chain: +chain || 1, domains: [host(url)], txs: [], addr: '', pending: 0 }; const steps0 = [{ do: 'goto', url }];
    const hold0 = {}; let page; try { page = await openPage(ctx, hold0); } catch (e) { return { ok: false, err: e.message === 'proxyFail' ? (e.why === 'geoUnknown' ? 'proxyGeo' : 'proxyFail') : safeErr(e) }; }
    rec = { key, name, url, chain: ctx.chain, steps: steps0, page, ctx, at: Date.now(), _prof: hold0._prof };
    rec.domains = [host(url)];
    /* 录到的东西只收「点」和「填」，而且只收主网页（不收 iframe）；网址用浏览器回报的真实网址，网页自己塞的不算 */
    await page.bind(page.k.bindR, async (p, realOrigin) => { if (!rec || rec.page !== page) return; let x; try { x = JSON.parse(p); } catch { return; } if (x.do !== 'click' && x.do !== 'type' && x.do !== 'select') return;
      let top = ''; try { top = new URL(await page.url()).origin; } catch {} if (!realOrigin || realOrigin !== top) return; if (isSocial(host(top))) return; /* 社群平台上的操作不录 */
      const el = x.el && typeof x.el === 'object' ? { row: String(x.el.row || '').slice(0, 60), tag: String(x.el.tag || '').slice(0, 20), text: String(x.el.text || '').slice(0, 80), role: String(x.el.role || '').slice(0, 30), name: String(x.el.name || '').slice(0, 60), ph: String(x.el.ph || '').slice(0, 80), href: String(x.el.href || '').slice(0, 200), css: String(x.el.css || '').slice(0, 300) } : {};
      if (/^(\s*(\d{1,2}[.)]?\s*)?[a-z]{3,8}\s+){11,23}(\d{1,2}[.)]?\s*)?[a-z]{3,8}\s*$/i.test(el.text) || /(0x)?[0-9a-f]{64}/i.test(el.text)) el.text = ''; /* 点到显示助记词的方块：不记那串字 */
      const step = x.do === 'select' ? { do: 'select', el, value: String(x.value ?? '').slice(0, 200), label: String(x.label || '').slice(0, 80) } : x.do === 'type' ? (x.secret || x.value == null ? { do: 'manual', note: 'secret', el } : { do: 'type', el, value: String(x.value).slice(0, 200) }) : { do: 'click', el };
      const last = rec.steps[rec.steps.length - 1]; if ((step.do === 'type' || step.do === 'select') && last && last.do === step.do && last.el?.css === el.css) rec.steps[rec.steps.length - 1] = step; else rec.steps.push(step);
      }, { world: true });
    await page.inject(RECORDER(page.k.bindR), { world: true }); await page.goto(url); return { ok: true }; }
  async function recStop(discard = false) { if (!rec) return { ok: false }; const r = rec; rec = null; await r.page.close().catch(() => {}); closeIdle(); if (discard) return { ok: true };
    const steps = r.steps.map((s) => (s.do === 'click' || s.do === 'type' ? { do: s.do, el: s.el, ...(s.do === 'type' ? { value: s.value } : {}) } : s.do === 'select' ? { do: 'select', el: s.el, value: s.value, label: s.label } : s));
    const id = nid('rc'); S.recipes[id] = { id, key: r.key, name: r.name || host(r.url), url: r.url, chain: r.chain, domains: r.domains, steps, made: 'rec', everyH: 24, auto: false, at: Date.now() }; save(); return { ok: true, id }; }

  /* ---------- 自动排程：到时间才跑，时间随机错开（不要每天同一分钟） ---------- */
  /* 每天固定时间（例如签到 08:00 重置）：今天这个时间到了、而且这个时间之后还没做过 */
  const atToday = (hm, now) => { const [h, m] = String(hm).split(':').map(Number); const d = new Date(now); d.setHours(h, m, 0, 0); return d.getTime(); };
  function due(now = Date.now()) { if (S.kill || !S.set.autopilot) return []; return Object.values(S.recipes).filter((r) => r.auto && r.doneText && (!r.lastTry || now - r.lastTry > 3600e3) && (r.atTime ? now >= atToday(r.atTime, now) + Math.min(r.jit ?? 0, 15 * 60e3) && (r.lastOk || 0) < atToday(r.atTime, now) : now >= (r.lastOk || 0) + (+r.everyH || 24) * 3600e3 + (r.jit ?? 0))); }
  let hold = false; /* 程式更新中：不再开始新的自动任务 */
    /* 批次：本地钱包选了好几个 → 一个一个跑（各自有纪录和证据截图） */
  /* 批次：顺序每次随机打乱；钱包之间随机等 gapMin～gapMax 分钟（设定说明见 aGapH）。等待中可以被紧急全停／停止打断 */
  const gapMs = () => { const a = Math.max(0, +S.set.gapMin || 0), b = Math.max(a, +S.set.gapMax || 0); return Math.round((a + Math.random() * (b - a)) * 60e3); };
  const stopB = () => S.kill || hold || !batch || batch.stop;
  async function nap(ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (stopB()) return false; await sleep(Math.min(1000, ms - (Date.now() - t0))); } return !stopB(); }
  async function runAll(recipeId, opt = {}) { if (S.set.wallet !== 'key') return run(recipeId, opt); if (batch) return { ok: false, err: 'busy' }; const L = keyAddrs(); if (!L.length) return { ok: false, err: 'walletNotReady' };
    if (L.length === 1) return run(recipeId, { ...opt, addr: L[0] });
    const order = [...L]; for (let i = order.length - 1; i > 0; i--) { const j = randomInt(i + 1); [order[i], order[j]] = [order[j], order[i]]; } /* 每次随机顺序 */
    const me = (batch = { recipe: recipeId, name: S.recipes[recipeId]?.name || '', i: 0, n: order.length, nextAt: 0, stop: false, at: Date.now() }); const res = [];
    try { for (let k = 0; k < order.length; k++) { const a = order[k];
        if (k > 0) { const ms = gapMs(); me.nextAt = Date.now() + ms; if (!(await nap(ms))) break; me.nextAt = 0; }
        while (cur && (cur.status === 'running' || cur.status === 'waitYou')) { if (!(await nap(2000))) break; } if (stopB()) break; /* 你手动跑的别的任务还没结束：等它 */
        me.i = k + 1; const r = await run(recipeId, { ...opt, addr: a }); res.push({ addr: a, ...r }); if (r.err === 'needVault' || r.err === 'noRecipe' || r.err === 'noBrowser' || r.err === 'killed') break; }
    } finally { if (batch === me) batch = null; }
    return { ok: res.length > 0 && res.length === order.length && res.every((r) => r.ok), batch: res, stopped: res.length < order.length }; }
  let ulNote = false; async function tick() { if (hold || cur || rec || batch) return; const d = due(); if (!d.length) return; const R = d[0]; if (S.set.wallet !== 'ext' && vault?.userLocked?.()) { /* v1.2.3：你手动上锁（或按过紧急全停）时，自动排程先不跑，发一次通知，不要停在核准画面 15 分钟后被拒 */ if (!ulNote) { ulNote = true; notify('parked', { name: R.name || '', why: 'vaultUserLocked' }).catch(() => {}); } return; } ulNote = false; R.lastTry = Date.now(); R.jit = Math.round(rnd(0, 90) * 60e3); save(); await runAll(R.id, { manual: false }).catch((e) => log('auto ' + safeErr(e))); }

  return {
    state: () => ({ set: S.set, kill: S.kill, recipes: Object.values(S.recipes).map(({ steps, ...r }) => ({ ...r, n: steps.length, steps: steps.map((s) => ({ do: s.do, label: stepLabel(s), note: s.note || '' })) })), rules: S.rules.map(({ mac, ...r }) => r), runs: S.runs.slice(0, 30).map(({ _page, _ctx, ...r }) => r), gates: [...gates.values()].map(({ done, tries, ...g }) => ({ ...g, needProof: !!vault?.exists?.(), needVault: !vault?.exists?.() })), /* 核准码的杂凑不给画面 */ rec: rec ? { key: rec.key, name: rec.name, url: rec.url, n: rec.steps.length, steps: rec.steps.slice(-8).map(stepLabel) } : null, busy: !!(cur && cur.status === 'running'), dayUsed: dayUsed(S.spent), addr, browser: !!findBrowser(), node22: typeof WebSocket !== 'undefined',
      batch: batch ? { name: batch.name, i: batch.i, n: batch.n, nextAt: batch.nextAt, stop: batch.stop } : null,
      proxy: Object.fromEntries(vAddrs().map((a) => { const k = wk(a); const p = pxOf(a); const g = PX.geo[k]; return [k, { set: !!p, mask: p ? maskProxy(p) : '', geo: g ? { ok: !!g.ok, ip: g.ip || '', country: g.country || '', cc: g.cc || '', tz: g.tz || '', ms: g.ms || 0, err: g.err || '', at: g.at || 0 } : null }]; })) }), /* 代理密码永远不回传 */
    setSettings(p) { if ('wallet' in p && ['ext', 'okx', 'baw', 'key'].includes(p.wallet)) { S.set.wallet = p.wallet; }
      if (Array.isArray(p.keyAddrs)) { const all = new Set(vAddrs().map((a) => a.toLowerCase())); S.set.keyAddrs = [...new Set(p.keyAddrs.map((a) => String(a)).filter((a) => all.has(a.toLowerCase())))].slice(0, 500); }
      if ('blacklist' in p) { const L = (Array.isArray(p.blacklist) ? p.blacklist : String(p.blacklist || '').split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter((x) => /^0x[0-9a-f]{40}$/.test(x)); S.set.blacklist = [...new Set(L)].slice(0, 1000); } for (const k of ['maxTxUsd', 'maxDayUsd']) if (k in p) { const n = +p[k]; if (isFinite(n) && n >= 0 && n <= 1e6) S.set[k] = n; } if ('autopilot' in p) S.set.autopilot = !!p.autopilot;
      for (const k of ['gapMin', 'gapMax']) if (k in p) { const n = +p[k]; if (p[k] !== '' && p[k] !== null && isFinite(n) && n >= 0 && n <= GAP_MAX) S.set[k] = Math.round(n * 10) / 10; } if ((+S.set.gapMin || 0) > (+S.set.gapMax || 0)) { if ('gapMin' in p && !('gapMax' in p)) S.set.gapMax = S.set.gapMin; else S.set.gapMin = S.set.gapMax; } /* 下限不能大于上限 */ save(); },
    async kill(on) { S.kill = !!on; save(); if (on) { try { onKill(); } catch {} killAllCli(); if (batch) batch.stop = true; for (const g of [...gates.values()]) g.done(false); if (cur && cur._page) await abort(cur.id); if (rec) await recStop(true); await dropAll(); } return { ok: true }; },
    batchStop() { if (!batch) return { ok: false }; batch.stop = true; return { ok: true }; }, /* 停止批次：不再开始下一个钱包（正在跑的那一个照常做完） */
    /* 每个钱包的代理：只收本地金库里的地址；存档含密码（只在这台电脑），回传只有遮掉密码的版本 */
    async proxySet(addr, str) { const k = wk(addr); if (!vAddrs().some((a) => wk(a) === k)) return { ok: false, err: 'noAcct' }; const s0 = String(str ?? '').trim();
      if (!s0) { delete PX.w[k]; delete PX.geo[k]; pxSave(); } else { const p = parseProxy(s0); if (!p || p.err) return { ok: false, err: p?.err || 'proxyBad' }; PX.w[k] = { u: proxyUrl(p), at: Date.now() }; delete PX.geo[k]; pxSave(); }
      const prof = profOf(addr); if (BS.has(prof) && !inUse(prof)) await dropB(prof); /* 换了代理：那个钱包的浏览器下次重开才会用新的 */ const p = pxOf(addr); return { ok: true, mask: p ? maskProxy(p) : '' }; },
    /* 测试代理：连一次、回报出口 IP／国家／时区／延迟；失败回报原因（不印密码） */
    async proxyTest(addr, str) { let p = null; if (str) { p = parseProxy(str); if (!p || p.err) return { ok: false, err: p?.err || 'proxyBad' }; } else p = pxOf(addr); if (!p) return { ok: false, err: 'proxyNone' };
      const g = await geoVia(p); if (!str && addr) { PX.geo[wk(addr)] = { ...g, at: Date.now() }; pxSave(); } return g.ok ? { ok: true, ip: g.ip, country: g.country, cc: g.cc, tz: g.tz, ms: g.ms } : { ok: false, err: g.err }; },
    gateAnswer(id, yes, remember, amount) { const g = gates.get(id); if (!g) return { ok: false }; if (yes) return { ok: false, err: vault?.exists?.() ? 'needProof' : 'needVault' }; /* 审查 A2：任何核准都要金库密码（读得到存取码的程式也不能自己按「是」） */ /* 本地钱包：只按「是」不算数，要核准码或密码 */ g.done(!!yes, !!remember, { amount }); if (cur) cur.status = 'running'; return { ok: true }; },
    /* 本地钱包的核准：TG 收到的一次性码或金库密码（验证在 gate.mjs，只比杂凑） */
    async gateProve(id, proof) { const g = gates.get(id); if (!g) return { ok: false, err: 'noGate' }; if (!vault?.exists?.()) return { ok: false, err: 'needVault' }; g.needProof = true; const ok = await G.checkProof(g, proof || {}); if (!ok) { const left = Math.max(0, 5 - (g.tries || 0)); if (!left) g.done(false); return { ok: false, err: 'badProof', left }; } if (proof.remember && !vault.unlocked?.()) await vault.unlock?.(String(proof.password || '')).catch(() => {}); /* 勾「以后自动」：顺便解锁，才能签章存规则 */ g.done(true, !!proof.remember, { amount: proof.amount }); if (cur) cur.status = 'running'; return { ok: true }; },
    hold(on) { hold = !!on; },
    async dropParked() { for (const r of S.runs.filter((x) => x.status === 'parked')) await abort(r.id).catch(() => {}); }, /* 程式要更新重开：停在网页等你处理的任务先结束（不会动到正在执行的步骤） */
    running: () => (!!cur && cur.status !== 'parked') || !!rec || gates.size > 0, /* 执行中、等钱包视窗你按确认（waitYou）都算在忙 */
    active: () => !!cur || !!rec || !!batch || gates.size > 0 || S.runs.some((r) => r.status === 'parked' && r._page), /* 有任务在跑、在录制、批次等下一个钱包、等你批准、或停在网页等你处理 */
    run, runAll, resume, abort, recStart, recStop, tick,
    recipeSave(id, p) { const r = S.recipes[id]; if (!r) return { ok: false }; if (p.name != null) r.name = String(p.name).slice(0, 60); if (p.everyH != null && +p.everyH >= 1 && +p.everyH <= 24 * 30) { r.everyH = +p.everyH; r.atTime = ''; } if (p.atTime !== undefined) r.atTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.atTime)) ? String(p.atTime) : ''; if (p.auto != null) r.auto = !!p.auto && !!(p.doneText ?? r.doneText); if (p.task !== undefined) r.task = p.task ? String(p.task).slice(0, 40) : ''; if (p.doneText !== undefined) r.doneText = String(p.doneText || '').slice(0, 80); if (Array.isArray(p.del)) r.steps = r.steps.filter((_, i) => !p.del.includes(i)); save(); return { ok: true }; },
    /* 分享码：把脚本（步骤、起始网址、完成字）打包成一串字，给别人汇入。密码、验证码这类你手动做的步骤本来就不会录进去 */
    recipeExport(id) { const r = S.recipes[id]; if (!r) return { ok: false }; const o = { v: 1, key: r.key, name: r.name, url: r.url, chain: r.chain, doneText: r.doneText || '', steps: r.steps.map((x) => (x.do === 'manual' ? { do: 'manual', note: x.note || '' } : x)) }; return { ok: true, code: 'LM1:' + Buffer.from(JSON.stringify(o), 'utf8').toString('base64') }; },
    recipeFromCode(code, key, opt) { try { const m = String(code || '').trim().match(/^LM1:([A-Za-z0-9+/=]+)$/); if (!m) return { ok: false, err: 'aCodeBad' }; const o = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')); if (key) o.key = key; return this.recipeImport(o, opt); } catch { return { ok: false, err: 'aCodeBad' }; } },
    /* 汇入别人分享／内建的任务脚本：只收认得的步骤，网址只能 https，白名单只放起始网址的网站 */
    recipeImport(o, { allowHttp = false } = {}) { try { const url = String(o.url || ''); if (!(allowHttp ? /^https?:\/\/\S+$/ : /^https:\/\/\S+$/).test(url)) return { ok: false, err: 'aUrlBad' }; if (isSocial(host(url)) || (Array.isArray(o.steps) && o.steps.some((x) => x && x.do === 'goto' && isSocial(host(String(x.url || '')))))) return { ok: false, err: 'social' };
      const el = (e) => ({ row: String(e?.row || '').slice(0, 60), tag: String(e?.tag || '').slice(0, 20), text: String(e?.text || '').slice(0, 80), role: '', name: String(e?.name || '').slice(0, 60), ph: String(e?.ph || '').slice(0, 80), href: '', css: String(e?.css || '').slice(0, 300) });
      const steps = (Array.isArray(o.steps) ? o.steps : []).slice(0, T.maxSteps).map((x) => x.do === 'goto' && (allowHttp ? /^https?:\/\// : /^https:\/\//).test(String(x.url)) ? { do: 'goto', url: String(x.url) } : x.do === 'click' ? { do: 'click', el: el(x.el) } : x.do === 'type' ? { do: 'type', el: el(x.el), value: x.value == null ? null : String(x.value).slice(0, 200) } : x.do === 'select' ? { do: 'select', el: el(x.el), value: String(x.value ?? '').slice(0, 200), label: String(x.label || '').slice(0, 80) } : x.do === 'see' ? { do: 'see', text: String(x.text || '').slice(0, 80) } : x.do === 'wait' ? { do: 'wait', ms: Math.min(+x.ms || 1000, 120000) } : { do: 'manual', note: String(x.note || '').slice(0, 80) });
      if (!steps.length) return { ok: false, err: 'noSteps' }; if (steps[0].do !== 'goto') steps.unshift({ do: 'goto', url }); /* 录制的任务第一步都是打开网址；手写／别人给的任务码少了这步会从空白页开始 */ const id = nid('rc');
      S.recipes[id] = { id, key: String(o.key || '').slice(0, 60), name: String(o.name || host(url)).slice(0, 60), url, chain: +o.chain || 1, domains: [host(url)], steps, made: 'import', everyH: 24, auto: false, doneText: String(o.doneText || '').slice(0, 80), at: Date.now() }; save(); return { ok: true, id }; } catch (e) { return { ok: false, err: String(e.message) }; } },
    recipeDel(id) { delete S.recipes[id]; S.rules = S.rules.filter((x) => x.recipe !== id); save(); return { ok: true }; },
    ruleDel(i) { S.rules.splice(+i, 1); save(); return { ok: true }; },
    async walletCheck(kind) { const w = wallets[kind]; if (!w) return { installed: false }; addr[kind] = ''; const st = await w.status().catch(() => ({ installed: false })); if (st.loggedIn) await walletAddr(kind); const dev = kind === 'baw' && st.loggedIn ? await w.devMode().catch(() => false) : true; return { ...st, raw: undefined, addr: addr[kind], dev }; },
    proofPath: (runId, f) => (/^r[a-z0-9]+$/.test(runId) && /^\d{2}\.jpg$/.test(f) ? join(proofDir, runId, f) : ''),
    async close() { if (batch) batch.stop = true; if (BS.size) await dropAll(); else { await closeLeftover(profile); try { for (const d of readdirSync(profile)) if (/^w_0x[0-9a-f]{8}$/.test(d)) await closeLeftover(join(profile, d)); } catch {} } },
  };
}

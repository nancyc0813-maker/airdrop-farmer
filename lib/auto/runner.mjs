import { safeErr } from '../safeerr.mjs';
// 自动任务引擎（参考 airdrop-agent 的做法，自己重写，私钥一律不碰）：
//  · 每个项目一份「任务脚本」：打开网址 → 点按钮 → 填资料 → 确认画面文字 …
//  · 最简单的做法是「录制」：你在撸毛专用浏览器里自己做一次，之后照着重做
//  · 卡住就停（验证码、要你登入、找不到按钮、钱包要你确认）：存截图、写原因，等你处理完按「继续」——绝不假装完成
//  · 每一步都存截图当证明
//  · 签名／交易都先过安全规则（policy.mjs），该问你的一定停下来问你
import { join } from 'node:path'; import { mkdirSync, writeFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { launch, findBrowser, closeLeftover } from './cdp.mjs'; import { BRIDGE, RECORDER, FIND, BLOCKERS, SAMETAB, SELECT } from './page.mjs'; import { classify, msgText, siweOk, remembered, dayUsed, localDay, host, domainOk } from './policy.mjs'; import { rpc, READ, RPC, killAllCli } from './wallet.mjs';
const T = { findMs: 15000, pollMs: 400, gateMs: 15 * 60e3, extWaitMs: 5 * 60e3, stepGapMs: [700, 1800], keepRuns: 60, keepProofRuns: 20, maxSteps: 80 }; /* 技术用：找按钮等多久、批准等多久、等你在钱包插件按确认多久、每步之间的停顿（像真人）、纪录保留几笔 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const rnd = (a, b) => a + Math.random() * (b - a);
const nid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export const DEF = { wallet: 'ext', maxTxUsd: 20, maxDayUsd: 50, autopilot: false }; /* 预设：用你自己的钱包插件、每笔上限 20 美元、每天 50 美元、自动排程关 */

export function makeAuto({ dir, read, write, wallets, usdOf = () => null, notify = async () => {}, onDone = () => {}, log = () => {}, headless = false }) {
  const S0 = read('auto.json', {}); const S = S0 && typeof S0 === 'object' && !Array.isArray(S0) ? S0 : {}; const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {}); S.recipes = obj(S.recipes); for (const k of ['rules', 'spent', 'runs']) if (!Array.isArray(S[k])) S[k] = []; /* 档案坏掉也照样开得起来 */ S.set = { ...DEF, ...obj(S.set) }; S.kill = !!S.kill; S.rules = S.rules.filter((r) => r.host && Array.isArray(r.addrs)); /* 旧格式规则（没绑网站／地址）一律作废 */ for (const r of S.runs) if (['running', 'parked', 'waitYou'].includes(r.status)) { r.status = 'stopped'; r.why = 'restart'; } /* 程式重开：之前没跑完的标成已停止 */
  const save = () => write('auto.json', S); const proofDir = join(dir, 'proofs'); const profile = join(dir, 'browser');
  let B = null; let cur = null; /* 目前正在跑的那一个（一次只跑一个） */ let rec = null; /* 录制中 */ const gates = new Map(); /* 等你批准的签名／交易 */
  const addr = { okx: '', baw: '' }; const Q = { p: Promise.resolve() }; /* 所有页面的钱包请求排同一条队，一次一笔 */

  async function browser() { if (B && !B.closed) return B; const o = { profile, headless, extraArgs: headless ? ['--no-sandbox'] : [] }; try { B = await launch(o); } catch (e) { if (!/browserBusy|browserFail/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 2000)); B = await launch(o); } /* 第一次开常遇到 Chrome 升级设定档后自己重开，等一下再试一次 */ return B; }
  async function walletAddr(kind) { if (addr[kind]) return addr[kind]; const w = wallets[kind]; if (!w) return ''; try { addr[kind] = await w.address(); } catch {} return addr[kind]; }

  /* ---------- 签名／交易请求（来自网页的钱包桥） ----------
     来源用浏览器回报的真实网址（只接受主网页，不理 iframe／广告）；一次只处理一个请求（防止同时塞一堆交易绕过上限）；
     这一步还有请求没处理完，就不会往下一步走、也不会说「完成」 */
  async function onWallet(page, ctx, payload, realOrigin) { let q; try { q = JSON.parse(payload); } catch { return; } q.origin = realOrigin || ''; if (!/^https?:\/\//.test(q.origin)) return; let top = ''; try { top = new URL(await page.url()).origin; } catch {} if (top !== q.origin) return;
    const reply = (ok, v) => page.eval(`window.__lmResolve(${+q.id}, ${ok ? 'true' : 'false'}, ${JSON.stringify(v ?? null)})`).catch(() => {});
    const local = new Set(['eth_chainId', 'eth_accounts', 'net_version']); if (READ.has(q.method) || local.has(q.method)) { try { reply(true, await handle(ctx, q, page)); } catch (e) { reply(false, { message: String(e.message || e), code: e.code || -32603 }); } return; } /* 只读：不用排队 */
    ctx.pending++; const job = (Q.p = Q.p.then(async () => { try { const v = await handle(ctx, q, page); reply(true, v); } catch (e) { ctx.lastErr = String(e.message || e); reply(false, { message: String(e.message || e), code: e.code || 4001 }); } finally { ctx.pending--; } })); return job; }
  async function handle(ctx, q, page) { const m = q.method; const kind = S.set.wallet; const w = wallets[kind]; const dead = () => S.kill || ctx.closed;
    if (READ.has(m)) return rpc(ctx.chain, m, q.params);
    if (m === 'eth_chainId') return '0x' + ctx.chain.toString(16); if (m === 'net_version') return String(ctx.chain); if (m === 'eth_accounts') return ctx.addr ? [ctx.addr] : [];
    if (m === 'wallet_switchEthereumChain' || m === 'wallet_addEthereumChain') { const c = parseInt(q.params?.[0]?.chainId, 16); if (!RPC[c]) throw Object.assign(new Error('chainUnsupported'), { code: 4902 }); ctx.chain = c; await page.eval(`window.__lmChain(${JSON.stringify('0x' + c.toString(16))})`); return null; }
    if (m === 'wallet_watchAsset') return true;
    if (dead()) throw Object.assign(new Error('killed'), { code: 4001 });
    const h = host(q.origin); if (!domainOk(h, ctx.domains)) { const ok = await gate(ctx, { kind: 'domain', host: h, method: m, level: 'hard' }); if (!ok || dead()) throw new Error('rejected'); ctx.domains.push(h); } /* 陌生网站：先问你（只对这一次跑有效，不会写进脚本） */
    if (m === 'eth_requestAccounts' || m === 'wallet_requestPermissions') return m === 'eth_requestAccounts' ? [ctx.addr] : [{ parentCapability: 'eth_accounts' }];
    let isContract = null; if (m === 'eth_sendTransaction') { const to = q.params?.[0]?.to; if (/^0x[0-9a-fA-F]{40}$/.test(String(to || ''))) { try { const code = String(await rpc(ctx.chain, 'eth_getCode', [to, 'latest'])).toLowerCase(); isContract = code !== '0x' && !code.startsWith('0xef0100'); } catch {} /* 0xef0100…＝EIP-7702 授权过的一般钱包，不算合约 */ } }
    const c = classify(q, { usdOf: (wei) => usdOf(ctx.chain, wei), isContract });
    if (m === 'personal_sign' && !siweOk(msgText(q), q.origin)) { c.level = 'hard'; c.why.push('siweDomain'); }
    if (m === 'eth_sendTransaction') { if (c.usd > +S.set.maxTxUsd) { c.level = 'hard'; c.why.push('overTx'); } if (dayUsed(S.spent) + (ctx.reserved || 0) + c.usd > +S.set.maxDayUsd) { c.level = 'hard'; c.why.push('overDay'); } }
    const auto = c.level === 'ok' || remembered(S.rules, ctx.recipe?.id, ctx.chain, c, q.origin);
    if (!auto) { const ok = await gate(ctx, { kind: m, chain: ctx.chain, to: c.to, sel: c.sel, usd: c.usd, why: c.why, level: c.level, host: h, info: c.info, addrs: c.addrs }); if (!ok) throw new Error('rejected'); }
    if (dead()) throw Object.assign(new Error('killed'), { code: 4001 }); /* 你批准时任务已经停了／页面关了：不送 */
    if (!w) throw new Error('noWallet');
    /* 钱包（OKX／币安）自己跳出的风险确认：原文给你看，每次都要你批准，绝不自动按「是」 */
    const walletConfirm = async (msg) => { if (dead()) return false; const ok = await gate(ctx, { kind: 'walletConfirm', level: 'hard', why: ['walletRisk'], text: String(msg || '').slice(0, 800), host: h, chain: ctx.chain }); return ok && !dead(); };
    if (m === 'eth_sendTransaction') { const tx = { ...q.params[0], from: ctx.addr }; ctx.reserved = (ctx.reserved || 0) + (c.usd || 0);
      try { const r = await w.send(ctx.chain, tx, walletConfirm); if (r.park) throw new Error(r.park); if (!r.ok) throw new Error(r.rejected ? 'rejected' : r.err || 'txFailed');
        S.spent.push({ d: localDay(), usd: c.usd || 0, h: r.value, at: Date.now() }); S.spent = S.spent.slice(-500); ctx.txs.push({ chain: ctx.chain, h: r.value, to: c.to, sel: c.sel }); save(); return r.value; } finally { ctx.reserved -= c.usd || 0; } }
    if (m === 'personal_sign' || m.startsWith('eth_signTypedData')) { const msg = m === 'personal_sign' ? msgText(q) : (typeof q.params[1] === 'string' ? q.params[1] : JSON.stringify(q.params[1]));
      const r = await w.sign(ctx.chain, ctx.addr, msg, m === 'personal_sign' ? 'personal' : 'eip712', walletConfirm); if (r.park) throw new Error(r.park); if (!r.ok) throw new Error(r.rejected ? 'rejected' : r.err || 'signFailed'); return r.value; }
    throw Object.assign(new Error('unsupported ' + m), { code: 4200 }); }

  /* 等你批准：画面上会跳出来（也会发 TG 提醒）。逾时＝拒绝。高风险（hard）的不能记住 */
  function gate(ctx, info) { const id = nid('g'); const g = { id, at: Date.now(), recipe: ctx.recipe?.id || '', recipeName: ctx.recipe?.name || ctx.name || '', ...info };
    return new Promise((ok) => { g.done = (yes, remember) => { if (!gates.has(id)) return; gates.delete(id); ctx.gates?.delete(id);
        if (yes && remember && info.level === 'soft' && ctx.recipe && !ctx.closed) { S.rules.push({ recipe: ctx.recipe.id, chain: info.chain, to: info.to, sel: info.sel, host: info.host || '', addrs: info.addrs || [], maxUsd: Math.min(Math.max(+info.usd || 0, 0) * 1.5 + 1, +S.set.maxTxUsd) }); save(); }
        if (cur && cur.status === 'waitYou' && !gates.size) cur.status = 'running'; ok(!!yes && !S.kill && !ctx.closed); };
      gates.set(id, g); (ctx.gates ||= new Set()).add(id); if (cur) { cur.status = 'waitYou'; cur.why = 'gate'; } notify('gate', g).catch(() => {});
      setTimeout(() => g.done(false), T.gateMs); }); }
  /* 页面关了／任务停了：它还在等你的批准全部取消 */
  function dropGates(ctx) { ctx.closed = true; for (const id of ctx.gates || []) { const g = gates.get(id); if (g) g.done(false); } }

  async function proof(run, page, n, label) { try { const d = join(proofDir, run.id); mkdirSync(d, { recursive: true }); const f = String(n).padStart(2, '0') + '.jpg'; writeFileSync(join(d, f), await page.shot()); run.proofs.push({ n, f, label: String(label).slice(0, 80), at: Date.now() }); } catch {} }
  async function find(page, el, ms = T.findMs) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (S.kill) return null; try { const r = await page.eval(FIND(el)); if (r && r.n) return r; } catch {} await sleep(T.pollMs); } return null; }
  /* 按钮找不到时先判断：①画面上已经有「完成后要看到的字」＝今天做过了 ②下一步的东西已经在画面上＝这一步是只会出现一次的（cookie 横幅、已经连好的钱包），跳过 */
  /* 网页上的字常常换行（标题被拆成两行）、多空白：比对前统一成单一空白、不分大小写 */
  const nt = (x) => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase(); const hasText = (txt, want) => !!nt(want) && nt(txt).includes(nt(want));
  async function missing(page, R, i) { if (R.doneText) { const txt = await page.eval('document.body.innerText').catch(() => ''); if (hasText(txt, R.doneText)) return 'already'; }
    const did = await page.eval(`(() => { const re = /^(✓|✔|☑)|checked[- ]?in|claimed|completed|already|come back|next (claim|check)|done today|已签到|已簽到|已领取|已領取|已完成|明天再来|明日再來/i; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden'; }; return [...document.querySelectorAll('button,[role=button],a')].some((e) => vis(e) && re.test((e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 40))); })()`).catch(() => false); if (did) return 'already'; /* 按钮变成「已签到／已领取／Claimed ✓」＝今天做过了 */
    const nx = R.steps[i + 1]; if (nx && ['click', 'type', 'select'].includes(nx.do) && nx.el && (await find(page, nx.el, 3000))) return 'skip'; return ''; }
  async function blocked(page) { try { return await page.eval(BLOCKERS); } catch { return ''; } }
  /* 钱包插件跳出确认视窗：等你按 */
  async function waitExt() { const t0 = Date.now(); let seen = false; while (Date.now() - t0 < T.extWaitMs) { if (S.kill) return false; const p = await B.popups().catch(() => []); if (p.length) { seen = true; if (cur) { cur.status = 'waitYou'; cur.why = 'walletConfirm'; } } else if (seen) { if (cur) cur.status = 'running'; return true; } else if (Date.now() - t0 > 2500) return true; await sleep(800); } return false; }

  /* 点完之后：等一下看网页有没有发出钱包请求，有的话等它处理完（包括等你批准），才往下走 */
  async function settle(ctx) { await sleep(4000); /* 很多网站要先抓报价、模拟，过几秒才跳出交易 */ const t0 = Date.now(); while (ctx.pending > 0) { if (S.kill || ctx.closed) return false; if (Date.now() - t0 > T.gateMs + 60e3) return false; await sleep(300); } return !S.kill; }
  async function openPage(ctx) { const b = await browser(); const page = await b.newPage(); await page.front(); await page.inject(SAMETAB);
    if (S.set.wallet !== 'ext') { const a = await walletAddr(S.set.wallet); if (!a) throw new Error('walletNotReady'); ctx.addr = a; await page.bind('lmWallet', (p, o) => onWallet(page, ctx, p, o)); await page.inject(BRIDGE(a, ctx.chain, S.set.wallet === 'okx' ? '撸毛助手 · OKX AI Wallet' : '撸毛助手 · Binance AI Wallet')); }
    return page; }

  /* ---------- 跑一个任务脚本 ---------- */
  async function run(recipeId, { from = 0, manual = true } = {}) {
    if (S.kill) return { ok: false, err: 'killed' }; if (cur && (cur.status === 'running' || cur.status === 'waitYou')) return { ok: false, err: 'busy' };
    const R = S.recipes[recipeId]; if (!R) return { ok: false, err: 'noRecipe' }; if (!findBrowser()) return { ok: false, err: 'noBrowser' };
    const runRec = cur = { id: nid('r'), recipe: R.id, name: R.name, key: R.key, at: Date.now(), status: 'running', step: from, why: '', proofs: [], manual };
    S.runs.unshift(runRec); S.runs = S.runs.slice(0, T.keepRuns); prune(); save();
    const ctx = { recipe: R, chain: +R.chain || 1, domains: [...new Set([host(R.url), ...(R.domains || [])].filter(Boolean))], txs: [], addr: '', pending: 0 };
    let page; try { page = await openPage(ctx); } catch (e) { return finish(runRec, 'failed', safeErr(e)); }
    runRec._page = page; runRec._ctx = ctx; return steps(runRec, page, ctx, from); }
  async function steps(runRec, page, ctx, from) { const R = S.recipes[runRec.recipe];
    for (let i = from; i < Math.min(R.steps.length, T.maxSteps); i++) { const s = R.steps[i]; runRec.step = i; runRec.status = 'running'; runRec.why = ''; save();
      if (S.kill) return finish(runRec, 'stopped', 'killed');
      const blk = await blocked(page); if (blk) return park(runRec, page, i, blk);
      try {
        if (s.do === 'goto') { const h = host(s.url); if (!domainOk(h, ctx.domains)) return park(runRec, page, i, 'domain'); await page.goto(s.url); }
        else if (s.do === 'click') { const r = await find(page, s.el); if (!r) { const m = await missing(page, R, i); if (m === 'already') return already(runRec, page, R); if (m === 'skip') { await proof(runRec, page, i, 'skip|' + stepLabel(s).split('|')[1]); continue; } return park(runRec, page, i, 'notFound'); } if (r.n > 1 && r.why !== 'css') return park(runRec, page, i, 'ambiguous'); /* 有好几个一样的、又分不出是哪个：停下来问你，不乱点 */ await page.click(r.x, r.y); if (S.set.wallet === 'ext') { const ok = await waitExt(); if (!ok) return park(runRec, page, i, 'walletConfirm'); } else { const ok = await settle(ctx); if (!ok) return park(runRec, page, i, S.kill ? 'killed' : 'walletTimeout'); if (ctx.lastErr) return park(runRec, page, i, /rejected|killed/.test(ctx.lastErr) ? 'walletDenied' : /okxEmailCode|bawApp|bawNoPersonalSign/.test(ctx.lastErr) ? ctx.lastErr.match(/okxEmailCode|bawApp|bawNoPersonalSign/)[0] : 'walletError', ctx.lastErr.slice(0, 160)); } }
        else if (s.do === 'select') { const r = await find(page, s.el); if (!r) { const m = await missing(page, R, i); if (m === 'already') return already(runRec, page, R); if (m === 'skip') continue; return park(runRec, page, i, 'notFound'); } const done = await page.eval(SELECT(s.el, s.value, s.label)).catch(() => 0); if (!done) return park(runRec, page, i, 'notFound'); }
        else if (s.do === 'type') { if (s.secret || s.value == null) return park(runRec, page, i, 'secret'); const r = await find(page, s.el); if (!r) { const m = await missing(page, R, i); if (m === 'already') return already(runRec, page, R); if (m === 'skip') continue; return park(runRec, page, i, 'notFound'); } await page.click(r.x, r.y); await page.eval('document.activeElement && document.activeElement.select && document.activeElement.select()').catch(() => {}); await page.type(s.value); }
        else if (s.do === 'see') { const t0 = Date.now(); let ok = false; while (Date.now() - t0 < T.findMs) { const txt = await page.eval('document.body.innerText').catch(() => ''); if (hasText(txt, s.text)) { ok = true; break; } await sleep(T.pollMs); } if (!ok) return park(runRec, page, i, 'notSeen'); }
        else if (s.do === 'wait') await sleep(Math.min(+s.ms || 1000, 120000));
        else if (s.do === 'manual') return park(runRec, page, i, 'manual', s.note);
        else if (s.do === 'tx') { const res = await onWalletDirect(ctx, s); if (!res.ok) return park(runRec, page, i, res.err || 'txFailed'); }
      } catch (e) { const msg = String(e.message || e); return park(runRec, page, i, /walletNotReady|noWallet/.test(msg) ? 'walletNotReady' : /okxEmailCode|bawApp/.test(msg) ? msg.match(/okxEmailCode|bawApp/)[0] : 'error', safeErr(e)); }
      await sleep(rnd(...T.stepGapMs)); await proof(runRec, page, i, stepLabel(s)); }
    if (!(await settle(ctx))) return park(runRec, page, R.steps.length - 1, 'walletTimeout'); if (ctx.lastErr) return park(runRec, page, R.steps.length - 1, 'walletError', ctx.lastErr.slice(0, 160));
    if (R.doneText) { const t0 = Date.now(); let ok = false; while (Date.now() - t0 < T.findMs) { const txt = await page.eval("document.body.innerText + ' ' + (window.__lmSeen || '')").catch(() => ''); if (hasText(txt, R.doneText)) { ok = true; break; } await sleep(T.pollMs); } if (!ok) return park(runRec, page, R.steps.length - 1, 'notSeen', R.doneText); } /* 你设定的「完成后要看到的字」没出现＝不算完成 */
    const b2 = await blocked(page); if (b2) return park(runRec, page, R.steps.length - 1, b2);
    runRec.txs = ctx.txs; runRec.addr = ctx.addr; if (!R.doneText) { finish(runRec, 'unverified'); await page.close(); return { ok: true, unverified: true }; } /* 没设「完成后要看到的字」：做完了但无法确认成功，不算完成、不勾任务 */
    R.lastOk = Date.now(); R.okCount = (R.okCount || 0) + 1; finish(runRec, 'done'); try { onDone(R, runRec); } catch {} await page.close(); return { ok: true }; }
  /* 脚本里直接写好的链上交易（不用开网站，例如每天跟某个合约互动一次） */
  async function onWalletDirect(ctx, s) { const fake = { eval: async () => {} }; try { const a = await walletAddr(S.set.wallet); if (!a) return { ok: false, err: 'walletNotReady' }; ctx.addr = a; ctx.chain = +s.chain || ctx.chain;
      await handle(ctx, { id: 0, method: 'eth_sendTransaction', params: [{ to: s.to, data: s.data, value: s.value || '0x0' }], origin: ctx.recipe.url || 'https://' + (ctx.domains[0] || 'local') }, fake); return { ok: true }; } catch (e) { return { ok: false, err: safeErr(e) }; } }
  function stepLabel(s) { const x = s.do === 'click' ? s.el?.text || s.el?.ph || s.el?.name || s.el?.css || '' : s.do === 'select' ? (s.label || s.value || '') : s.do === 'type' ? s.el?.ph || s.el?.name || s.el?.css || '' : s.do === 'goto' ? host(s.url) : s.do === 'see' ? s.text : s.do === 'tx' ? String(s.to || '').slice(0, 10) : ''; return s.do + '|' + String(x).slice(0, 60); } /* 「动作|对象」，画面再翻成各语言 */
  /* 今天已经做过了：算完成（勾掉任务），不要当成失败吵你 */
  async function already(runRec, page, R) { await proof(runRec, page, runRec.step, 'already|'); runRec.txs = runRec._ctx?.txs || []; R.lastOk = Date.now(); R.okCount = (R.okCount || 0) + 1; finish(runRec, 'done', 'already'); try { onDone(R, runRec); } catch {} await page.close().catch(() => {}); return { ok: true, already: true }; }
  async function park(runRec, page, i, why, note = '') { if (runRec.status === 'stopped' || runRec.status === 'done') return { ok: false, parked: runRec.why }; const le = runRec._ctx?.lastErr; if (le && (why === 'notSeen' || why === 'notFound')) { why = /rejected|killed/.test(le) ? 'walletDenied' : 'walletError'; note = le.slice(0, 160); } if (runRec._ctx) runRec._ctx.lastErr = ''; if (cur === runRec) cur = null; runRec.status = 'parked'; runRec.step = i; runRec.why = why; runRec.note = note; await proof(runRec, page, i, 'parked|' + why); save(); notify('parked', runRec).catch(() => {}); return { ok: false, parked: why }; }
  /* 用完就把专用浏览器关掉（没有在跑、没有在录、没有停下来等你的任务） */
  let idleT = null; function closeIdle() { clearTimeout(idleT); idleT = setTimeout(async () => { if (!cur && !rec && !S.runs.some((r) => r.status === 'parked' && r._page) && B) { await B.close(); B = null; } }, 30000); }
  function finish(runRec, status, why = '') { if (runRec._ctx && status !== 'done') dropGates(runRec._ctx); else if (runRec._ctx) runRec._ctx.closed = true; runRec.status = status; runRec.why = why; runRec.end = Date.now(); delete runRec._page; delete runRec._ctx; if (cur === runRec) cur = null; save(); closeIdle(); return { ok: status === 'done', status, why }; }
  /* 你处理好之后按「继续」：从卡住那一步重新做（录到的「输入密码」这种步骤会跳过） */
  async function resume(runId, { skip = false } = {}) { if (S.kill) return { ok: false, err: 'killed' }; if (cur && cur !== r0(runId) && (cur.status === 'running' || cur.status === 'waitYou')) return { ok: false, err: 'busy' }; const r = r0(runId); if (!r || r.status !== 'parked' || !r._page) return { ok: false, err: 'noRun' }; cur = r; r._ctx.lastErr = ''; return steps(r, r._page, r._ctx, r.step + (skip ? 1 : 0)); }
  function r0(id) { return S.runs.find((x) => x.id === id); }
  async function abort(runId) { const r = S.runs.find((x) => x.id === runId); if (!r) return { ok: false }; if (r._page) await r._page.close().catch(() => {}); finish(r, 'stopped', 'byYou'); return { ok: true }; }
  function prune() { try { const keep = new Set(S.runs.slice(0, T.keepProofRuns).map((r) => r.id)); if (existsSync(proofDir)) for (const d of readdirSync(proofDir)) if (!keep.has(d)) rmSync(join(proofDir, d), { recursive: true, force: true }); } catch {} }

  /* ---------- 录制：你做一次，我记下来 ---------- */
  async function recStart({ key, name, url, chain = 1 }) { if (cur && cur.status === 'running') return { ok: false, err: 'busy' }; if (rec) await recStop(true);
    const ctx = { recipe: null, name, chain: +chain || 1, domains: [host(url)], txs: [], addr: '', pending: 0 }; const steps0 = [{ do: 'goto', url }];
    let page; try { page = await openPage(ctx); } catch (e) { return { ok: false, err: safeErr(e) }; }
    rec = { key, name, url, chain: ctx.chain, steps: steps0, page, ctx, at: Date.now() };
    rec.domains = [host(url)];
    /* 录到的东西只收「点」和「填」，而且只收主网页（不收 iframe）；网址用浏览器回报的真实网址，网页自己塞的不算 */
    await page.bind('lmRec', async (p, realOrigin) => { if (!rec || rec.page !== page) return; let x; try { x = JSON.parse(p); } catch { return; } if (x.do !== 'click' && x.do !== 'type' && x.do !== 'select') return;
      let top = ''; try { top = new URL(await page.url()).origin; } catch {} if (!realOrigin || realOrigin !== top) return;
      const el = x.el && typeof x.el === 'object' ? { row: String(x.el.row || '').slice(0, 60), tag: String(x.el.tag || '').slice(0, 20), text: String(x.el.text || '').slice(0, 80), role: String(x.el.role || '').slice(0, 30), name: String(x.el.name || '').slice(0, 60), ph: String(x.el.ph || '').slice(0, 80), href: String(x.el.href || '').slice(0, 200), css: String(x.el.css || '').slice(0, 300) } : {};
      if (/^(\s*(\d{1,2}[.)]?\s*)?[a-z]{3,8}\s+){11,23}(\d{1,2}[.)]?\s*)?[a-z]{3,8}\s*$/i.test(el.text) || /(0x)?[0-9a-f]{64}/i.test(el.text)) el.text = ''; /* 点到显示助记词的方块：不记那串字 */
      const step = x.do === 'select' ? { do: 'select', el, value: String(x.value ?? '').slice(0, 200), label: String(x.label || '').slice(0, 80) } : x.do === 'type' ? (x.secret || x.value == null ? { do: 'manual', note: 'secret', el } : { do: 'type', el, value: String(x.value).slice(0, 200) }) : { do: 'click', el };
      const last = rec.steps[rec.steps.length - 1]; if ((step.do === 'type' || step.do === 'select') && last && last.do === step.do && last.el?.css === el.css) rec.steps[rec.steps.length - 1] = step; else rec.steps.push(step);
      });
    await page.inject(RECORDER); await page.goto(url); return { ok: true }; }
  async function recStop(discard = false) { if (!rec) return { ok: false }; const r = rec; rec = null; await r.page.close().catch(() => {}); closeIdle(); if (discard) return { ok: true };
    const steps = r.steps.map((s) => (s.do === 'click' || s.do === 'type' ? { do: s.do, el: s.el, ...(s.do === 'type' ? { value: s.value } : {}) } : s.do === 'select' ? { do: 'select', el: s.el, value: s.value, label: s.label } : s));
    const id = nid('rc'); S.recipes[id] = { id, key: r.key, name: r.name || host(r.url), url: r.url, chain: r.chain, domains: r.domains, steps, made: 'rec', everyH: 24, auto: false, at: Date.now() }; save(); return { ok: true, id }; }

  /* ---------- 自动排程：到时间才跑，时间随机错开（不要每天同一分钟） ---------- */
  /* 每天固定时间（例如签到 08:00 重置）：今天这个时间到了、而且这个时间之后还没做过 */
  const atToday = (hm, now) => { const [h, m] = String(hm).split(':').map(Number); const d = new Date(now); d.setHours(h, m, 0, 0); return d.getTime(); };
  function due(now = Date.now()) { if (S.kill || !S.set.autopilot) return []; return Object.values(S.recipes).filter((r) => r.auto && r.doneText && (!r.lastTry || now - r.lastTry > 3600e3) && (r.atTime ? now >= atToday(r.atTime, now) + Math.min(r.jit ?? 0, 15 * 60e3) && (r.lastOk || 0) < atToday(r.atTime, now) : now >= (r.lastOk || 0) + (+r.everyH || 24) * 3600e3 + (r.jit ?? 0))); }
  let hold = false; /* 程式更新中：不再开始新的自动任务 */
  async function tick() { if (hold || cur || rec) return; const d = due(); if (!d.length) return; const R = d[0]; R.lastTry = Date.now(); R.jit = Math.round(rnd(0, 90) * 60e3); save(); await run(R.id, { manual: false }).catch((e) => log('auto ' + safeErr(e))); }

  return {
    state: () => ({ set: S.set, kill: S.kill, recipes: Object.values(S.recipes).map(({ steps, ...r }) => ({ ...r, n: steps.length, steps: steps.map((s) => ({ do: s.do, label: stepLabel(s), note: s.note || '' })) })), rules: S.rules, runs: S.runs.slice(0, 30).map(({ _page, _ctx, ...r }) => r), gates: [...gates.values()].map(({ done, ...g }) => g), rec: rec ? { key: rec.key, name: rec.name, url: rec.url, n: rec.steps.length, steps: rec.steps.slice(-8).map(stepLabel) } : null, busy: !!(cur && cur.status === 'running'), dayUsed: dayUsed(S.spent), addr, browser: !!findBrowser(), node22: typeof WebSocket !== 'undefined' }),
    setSettings(p) { if ('wallet' in p && ['ext', 'okx', 'baw'].includes(p.wallet)) { S.set.wallet = p.wallet; } for (const k of ['maxTxUsd', 'maxDayUsd']) if (k in p) { const n = +p[k]; if (isFinite(n) && n >= 0 && n <= 1e6) S.set[k] = n; } if ('autopilot' in p) S.set.autopilot = !!p.autopilot; save(); },
    async kill(on) { S.kill = !!on; save(); if (on) { killAllCli(); for (const g of [...gates.values()]) g.done(false); if (cur && cur._page) await abort(cur.id); if (rec) await recStop(true); if (B) { await B.close(); B = null; } } return { ok: true }; },
    gateAnswer(id, yes, remember) { const g = gates.get(id); if (!g) return { ok: false }; g.done(!!yes, !!remember); if (cur) cur.status = 'running'; return { ok: true }; },
    hold(on) { hold = !!on; },
    async dropParked() { for (const r of S.runs.filter((x) => x.status === 'parked')) await abort(r.id).catch(() => {}); }, /* 程式要更新重开：停在网页等你处理的任务先结束（不会动到正在执行的步骤） */
    running: () => (!!cur && cur.status !== 'parked') || !!rec || gates.size > 0, /* 执行中、等钱包视窗你按确认（waitYou）都算在忙 */
    active: () => !!cur || !!rec || gates.size > 0 || S.runs.some((r) => r.status === 'parked' && r._page), /* 有任务在跑、在录制、等你批准、或停在网页等你处理 */
    run, resume, abort, recStart, recStop, tick,
    recipeSave(id, p) { const r = S.recipes[id]; if (!r) return { ok: false }; if (p.name != null) r.name = String(p.name).slice(0, 60); if (p.everyH != null && +p.everyH >= 1 && +p.everyH <= 24 * 30) { r.everyH = +p.everyH; r.atTime = ''; } if (p.atTime !== undefined) r.atTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(p.atTime)) ? String(p.atTime) : ''; if (p.auto != null) r.auto = !!p.auto && !!(p.doneText ?? r.doneText); if (p.task !== undefined) r.task = p.task ? String(p.task).slice(0, 40) : ''; if (p.doneText !== undefined) r.doneText = String(p.doneText || '').slice(0, 80); if (Array.isArray(p.del)) r.steps = r.steps.filter((_, i) => !p.del.includes(i)); save(); return { ok: true }; },
    /* 分享码：把脚本（步骤、起始网址、完成字）打包成一串字，给别人汇入。密码、验证码这类你手动做的步骤本来就不会录进去 */
    recipeExport(id) { const r = S.recipes[id]; if (!r) return { ok: false }; const o = { v: 1, key: r.key, name: r.name, url: r.url, chain: r.chain, doneText: r.doneText || '', steps: r.steps.map((x) => (x.do === 'manual' ? { do: 'manual', note: x.note || '' } : x)) }; return { ok: true, code: 'LM1:' + Buffer.from(JSON.stringify(o), 'utf8').toString('base64') }; },
    recipeFromCode(code, key, opt) { try { const m = String(code || '').trim().match(/^LM1:([A-Za-z0-9+/=]+)$/); if (!m) return { ok: false, err: 'aCodeBad' }; const o = JSON.parse(Buffer.from(m[1], 'base64').toString('utf8')); if (key) o.key = key; return this.recipeImport(o, opt); } catch { return { ok: false, err: 'aCodeBad' }; } },
    /* 汇入别人分享／内建的任务脚本：只收认得的步骤，网址只能 https，白名单只放起始网址的网站 */
    recipeImport(o, { allowHttp = false } = {}) { try { const url = String(o.url || ''); if (!(allowHttp ? /^https?:\/\/\S+$/ : /^https:\/\/\S+$/).test(url)) return { ok: false, err: 'aUrlBad' };
      const el = (e) => ({ row: String(e?.row || '').slice(0, 60), tag: String(e?.tag || '').slice(0, 20), text: String(e?.text || '').slice(0, 80), role: '', name: String(e?.name || '').slice(0, 60), ph: String(e?.ph || '').slice(0, 80), href: '', css: String(e?.css || '').slice(0, 300) });
      const steps = (Array.isArray(o.steps) ? o.steps : []).slice(0, T.maxSteps).map((x) => x.do === 'goto' && (allowHttp ? /^https?:\/\// : /^https:\/\//).test(String(x.url)) ? { do: 'goto', url: String(x.url) } : x.do === 'click' ? { do: 'click', el: el(x.el) } : x.do === 'type' ? { do: 'type', el: el(x.el), value: x.value == null ? null : String(x.value).slice(0, 200) } : x.do === 'select' ? { do: 'select', el: el(x.el), value: String(x.value ?? '').slice(0, 200), label: String(x.label || '').slice(0, 80) } : x.do === 'see' ? { do: 'see', text: String(x.text || '').slice(0, 80) } : x.do === 'wait' ? { do: 'wait', ms: Math.min(+x.ms || 1000, 120000) } : { do: 'manual', note: String(x.note || '').slice(0, 80) });
      if (!steps.length) return { ok: false, err: 'noSteps' }; if (steps[0].do !== 'goto') steps.unshift({ do: 'goto', url }); /* 录制的任务第一步都是打开网址；手写／别人给的任务码少了这步会从空白页开始 */ const id = nid('rc');
      S.recipes[id] = { id, key: String(o.key || '').slice(0, 60), name: String(o.name || host(url)).slice(0, 60), url, chain: +o.chain || 1, domains: [host(url)], steps, made: 'import', everyH: 24, auto: false, doneText: String(o.doneText || '').slice(0, 80), at: Date.now() }; save(); return { ok: true, id }; } catch (e) { return { ok: false, err: String(e.message) }; } },
    recipeDel(id) { delete S.recipes[id]; S.rules = S.rules.filter((x) => x.recipe !== id); save(); return { ok: true }; },
    ruleDel(i) { S.rules.splice(+i, 1); save(); return { ok: true }; },
    async walletCheck(kind) { const w = wallets[kind]; if (!w) return { installed: false }; addr[kind] = ''; const st = await w.status().catch(() => ({ installed: false })); if (st.loggedIn) await walletAddr(kind); const dev = kind === 'baw' && st.loggedIn ? await w.devMode().catch(() => false) : true; return { ...st, raw: undefined, addr: addr[kind], dev }; },
    proofPath: (runId, f) => (/^r[a-z0-9]+$/.test(runId) && /^\d{2}\.jpg$/.test(f) ? join(proofDir, runId, f) : ''),
    async close() { if (B) { await B.close(); B = null; } else await closeLeftover(profile); },
  };
}

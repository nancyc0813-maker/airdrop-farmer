// 撸毛助手：本地服务（只开在 127.0.0.1，别台电脑连不进来），画面用浏览器的 App 视窗打开。
// 不碰私钥、不连钱包、不签名、不转帐；只读公开资料＋你自己记的清单。
import http from 'node:http'; import { readFileSync, existsSync, writeFileSync, statSync, appendFileSync } from 'node:fs'; import { join, dirname } from 'node:path'; import { fileURLToPath } from 'node:url'; import { randomBytes } from 'node:crypto';
import { makeStore } from './lib/store.mjs'; import { SCHEMA, KEYS, validate } from './lib/schema.mjs'; import { fetchAirdropsio, fetchDetail } from './lib/sources/airdropsio.mjs'; import { fetchDropstab } from './lib/sources/dropstab.mjs'; import { fetchVc, vcSlugs } from './lib/sources/vc.mjs'; import { fetchPm } from './lib/sources/pm.mjs'; import { fetchAnn } from './lib/sources/bnann.mjs'; import { modOf, modState, modOpen } from './lib/mods.mjs'; import { fetchLlama } from './lib/sources/llama.mjs'; import { fetchTokenDb, needVerify, verifyCoin, TOK } from './lib/sources/tokens.mjs'; import { scanWallet, summarize, autoDone, CHAINS, isEvm, isSol } from './lib/onchain.mjs'; import { makeAuto } from './lib/auto/runner.mjs'; import { okxWallet, bawWallet, NATIVE_ID } from './lib/auto/wallet.mjs'; import { fillDaily, fillNow, priceAt, needOf, walletGas, projectLedger, totalLedger, NATIVE } from './lib/ledger.mjs';
import { mergeAll, worth, diff, fmtMoney, keyOf } from './lib/merge.mjs'; import { checkUrl } from './lib/linkcheck.mjs'; import { score } from './lib/score.mjs'; import { makeTg } from './lib/tg.mjs'; import { t as tr, daysTo } from './ui/i18n.mjs'; import { makeUpdater } from './lib/updater.mjs';
const ROOT = dirname(fileURLToPath(import.meta.url)); const VERSION = JSON.parse(readFileSync(join(ROOT, 'version.json'), 'utf8')).version;
const T = { port: 17880, refreshMs: 3 * 3600e3, llamaMs: 12 * 3600e3, tickMs: 60e3, detailBudget: 60, chainMs: 2 * 3600e3, pxMs: 30 * 60e3, bgMs: 5 * 60e3, bgDetail: 25, bgVerify: 25, bgBudgetMs: 4 * 60e3, linkBudget: 20, detailTtl: 3 * 86400e3, logMax: 300, keepMs: 3 * 86400e3, newQMs: 3 * 86400e3, tgMax: 3800, retryMs: 5 * 60e3, retryMax: 12, failRetryMs: 10 * 60e3, pruneMs: 60 * 86400e3, digestTop: 15, detailGapMs: 700 }; /* 技术用：埠号、多久重抓、检查间隔、每轮抓几个详情页／查几个网址、详情保留多久、日志留几行（网路量与效能），不是任何判断门槛 */
const DB = makeStore(join(ROOT, 'data')); const LOG = []; const mask = (m) => String(m).replace(/bot\d+:[\w-]+/g, 'bot***').replace(/\b(0x)?[0-9a-fA-F]{64}\b/g, '[已隐藏]').replace(/([?&](k|key|token|apikey|api_key)=)[^&\s]+/gi, '$1***').replace(/\b(sk-[A-Za-z0-9_-]{16,}|[A-Za-z0-9_-]{40,})\b/g, '***'); /* 诊断报告会贴给 AI：金钥、私钥一律遮掉 */ const log = (m) => { const s = `[${new Date().toLocaleString('sv-SE')}] ${mask(m)}`; LOG.push(s); if (LOG.length > T.logMax) LOG.shift(); console.log(s); };
let CFG = DB.read('config.json', {}); if (!CFG.key) { CFG.key = randomBytes(24).toString('hex'); DB.write('config.json', CFG); }
let SET = DB.read('settings.json', {}); let MY = DB.read('my.json', { items: {}, wallets: [] }); let ST = DB.read('state.json', { list: [], diag: {}, at: 0, llamaAt: 0 }); let DET = DB.read('details.json', {}); let CHAIN = DB.read('chain.json', {}); let PX = DB.read('prices.json', {});
/* 多钱包（同 Cielo／Jupiter 的地址簿做法）：钱包统一放地址簿、可加标签；每个项目选要用哪几个钱包；任务按钱包分别打勾。旧资料（一个项目一个钱包）自动搬过来 */
const W_ = '_'; const cols = (it) => (it.wallets?.length ? it.wallets : [W_]); const wAddr = (id) => (MY.wallets.find((w) => w.id === id)?.addr || '');
const periodNow = (f, d = new Date()) => (f === 'daily' ? ymd(d) : f === 'weekly' ? weekOf(d) : '1');
function migrateMy() { MY.wallets ||= []; let ch = false;
  for (const it of Object.values(MY.items || {})) { if (it.wallet) { let w = MY.wallets.find((x) => x.addr.toLowerCase() === String(it.wallet).toLowerCase()); if (!w) { w = { id: 'w' + Date.now().toString(36) + MY.wallets.length, addr: it.wallet, label: '' }; MY.wallets.push(w); } it.wallets = [...new Set([...(it.wallets || []), w.id])]; delete it.wallet; ch = true; }
    it.wallets ||= []; for (const t of it.tasks || []) if (!t.doneBy) { t.doneBy = {}; t.autoBy = {}; if (t.done) { t.doneBy[cols(it)[0]] = t.done; if (t.auto) t.autoBy[cols(it)[0]] = 1; } delete t.done; delete t.auto; ch = true; } }
  if (ch) DB.write('my.json', MY); } let TOKDB = DB.read('tokdb.json', null); if (TOKDB && !['ll', 'cg'].every((k) => TOKDB[k] && typeof TOKDB[k] === 'object' && !Array.isArray(TOKDB[k]))) TOKDB = null; /* 币种资料档坏掉就当没有，重新下载 */ let TOKVER = DB.read('tokver.json', {}); const tokArg = () => (TOKDB ? { db: TOKDB, ver: TOKVER } : null); let RISK = DB.read('risk.json', {}); if (RISK.__v !== 3) RISK = { __v: 3 }; /* 网址检查规则改过 → 旧结果作废重查 */ let SENT = DB.read('sent.json', { worth: {}, day: {}, dl: {}, seen: {}, evq: [], st: {}, retry: {} }); let RAW = DB.read('raw.json', { aio: [], ds: [], llama: [], vc: [] }); RAW.vc ||= []; RAW.pm ||= []; RAW.bn ||= []; if ((RAW.ds || []).length && (!('outdated' in RAW.ds[0]) || RAW.ds.some((x) => x.outdated && x.status === 'ended'))) ST.at = 0; /* 旧版存的资料没有「过期」栏位：开机马上重抓一次 */
const tg = makeTg(() => CFG, (c, x) => log(L(c) + x)); const SYS = (() => { const l = (Intl.DateTimeFormat().resolvedOptions().locale || '').toLowerCase(); return l.startsWith('zh') ? 'zh' : l.startsWith('vi') ? 'vi' : l.startsWith('ko') ? 'ko' : l.startsWith('ja') ? 'ja' : 'en'; })(); const L = (k, a) => tr(SET['ui.lang'] || SYS, k, a); const on = (k) => Number(SET[k]) === 1; const num = (k) => (SET[k] === '' || SET[k] == null ? null : +SET[k]);
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let busy = false; let sending = false; let phase = '';
const seenInit = () => { SENT.seen ||= {}; SENT.newQ ||= {}; SENT.evq ||= []; SENT.st ||= {}; SENT.worth ||= {}; SENT.day ||= {}; SENT.dl ||= {}; SENT.retry ||= {}; SENT.bn ||= null; }; seenInit();
/* 来源合并：整批抓完整才取代；只抓到一部分就跟旧资料合并（旧的保留 T.keepMs），避免项目忽多忽少 */
function mergeRaw(old, fresh, complete, idOf) { if (complete) return fresh.map((x) => ({ ...x, _at: Date.now() })); const ids = new Set(fresh.map(idOf)); return [...fresh.map((x) => ({ ...x, _at: Date.now() })), ...old.filter((x) => !ids.has(idOf(x)) && Date.now() - (x._at || 0) < T.keepMs)]; }
const MUST = ['TermiX', 'Primus Labs']; /* 必抓清单：YZi Labs 投资、正在跑积分的项目，任何一个没抓到就报错 */
async function refresh(force = false) { if (busy) return; busy = true; const diag = { at: Date.now() }; const had = { 'airdrops.io': RAW.aio.length > 0, DropsTab: RAW.ds.length > 0, DefiLlama: RAW.llama.length > 0, VC: RAW.vc.length > 0, Polymarket: RAW.pm.length > 0 };
  try {
    phase = 'ds';
    if (on('s.dsOff')) RAW.ds = []; else { try { const r = await fetchDropstab(); diag.ds = { n: r.list.length, total: r.total, why: r.why }; if (r.list.length) RAW.ds = mergeRaw(RAW.ds, r.list, !r.why, (x) => x.id); } catch (e) { diag.ds = { n: 0, why: 'offline: ' + String(e?.message || e).slice(0, 60) }; } } early();
    phase = 'aio';
    if (on('s.aioOff')) RAW.aio = []; else { try { const r = await fetchAirdropsio(); const bad = r.diag.find((x) => x.why); diag.aio = { n: r.list.length, pages: r.diag, why: bad ? bad.why : '' }; if (r.list.length) RAW.aio = mergeRaw(RAW.aio, r.list, !bad, (x) => x.url); } catch (e) { diag.aio = { n: 0, why: 'offline: ' + String(e?.message || e).slice(0, 60) }; } }
    early(); phase = 'llama';
    /* DefiLlama 无币协议板块：预设开启，12 小时更新一次（跟 DefiLlama／DappRadar 一样） */ if (!on('s.llamaOff') && (force || Date.now() - (ST.llamaAt || 0) > T.llamaMs || !RAW.llama.length)) { try { const r = await fetchLlama(); RAW.llama = r.list; ST.llamaAt = Date.now(); diag.llama = { n: r.list.length, why: r.why || '' }; } catch (e) { diag.llama = { n: 0, why: 'offline: ' + String(e?.message || e).slice(0, 60) }; } } else if (!on('s.llamaOff')) diag.llama = { n: RAW.llama.length };
    phase = 'vc'; /* 投资方追踪：12 小时更新一次 */ if (on('s.vcOff')) RAW.vc = []; else if (force || Date.now() - (ST.vcAt || 0) > T.llamaMs || !RAW.vc.length) { try { const r = await fetchVc({ slugs: vcSlugs(SET['s.vcList']) }); diag.vc = { n: r.list.length, why: r.why }; if (r.list.length) { RAW.vc = r.list; ST.vcAt = Date.now(); } } catch (e) { diag.vc = { n: 0, why: 'offline: ' + String(e?.message || e).slice(0, 60) }; } } else diag.vc = { n: RAW.vc.length };
    phase = 'pm'; /* Polymarket 发币机率：每次更新都抓（只有几次请求） */ if (on('s.pmOff')) RAW.pm = []; else { try { const r = await fetchPm(); diag.pm = { n: r.list.length, why: r.why }; if (r.list.length) RAW.pm = r.list; } catch (e) { diag.pm = { n: 0, why: 'offline: ' + String(e?.message || e).slice(0, 60) }; } }
    phase = 'bn'; /* 币安官方公告：Booster、Pre-TGE、HODLer 空投等 */ if (on('s.bnOff')) RAW.bn = []; else { try { const r = await fetchAnn(); diag.bn = { n: r.list.length, why: r.why }; if (r.list.length) { const top = Math.max(...r.list.map((x) => x.id)); if (SENT.bn == null) SENT.bn = top; /* 第一次只记住位置、不补发旧公告 */ RAW.bn = r.list; } } catch (e) { diag.bn = { n: 0, why: 'offline: ' + String(e?.message || e).slice(0, 60) }; } }
    DB.write('raw.json', RAW); early(); phase = 'det'; await details(); rebuild(true, new Set(Object.keys(had).filter((k) => !had[k]))); ST.diag = diag; { const miss = MUST.filter((n) => !ST.list.some((o) => o.key === keyOf(n))); ST.miss = miss; if (miss.length) log(L('logMiss') + miss.join(', ')); } /* 必抓清单：已知一定要有的项目没抓到＝来源坏了，写进日志 */
    const anyOk = ['aio', 'ds', 'llama', 'vc', 'pm'].some((k) => diag[k]?.n > 0); if (anyOk) ST.at = Date.now(); else ST.failAt = Date.now(); if (anyOk && !on('s.aioOff') && !(diag.aio?.n > 0)) ST.at = Date.now() - T.refreshMs + T.failRetryMs; /* 主来源（airdrops.io）这次没抓到：不等 3 小时，短时间后再试 */ /* 全部失败（例如刚开机还没网路）→ 不算更新，几分钟后再试 */
    DB.write('state.json', ST); log(L('logDone', { a: diag.aio?.n ?? '-', d: diag.ds?.n ?? '-', l: on('s.llamaOff') ? L('srcOff') : diag.llama?.n ?? RAW.llama.length, v: on('s.vcOff') ? L('srcOff') : diag.vc?.n ?? RAW.vc.length, m: ST.list.length }));
    await flush();
  } finally { busy = false; phase = ''; } }
/* 第一次（还没有清单）就先把已经抓到的显示出来，不用等全部抓完 */
function early() { if (ST.list?.length) return; ST.list = mergeAll({ aio: RAW.aio, ds: RAW.ds, llama: RAW.llama, vc: RAW.vc, pm: RAW.pm, det: DET, prev: {}, tok: tokArg() }); }
async function details(budget = T.detailBudget, until = 0) { const mine = new Set(Object.keys(MY.items)); const L = [...RAW.aio].sort((a, b) => (mine.has(keyOf(b.name)) - mine.has(keyOf(a.name))) || (!DET[b.url] - !DET[a.url]) || ((a.status === 'ended') - (b.status === 'ended')) || String(b.pub || '').localeCompare(String(a.pub || ''))); let n = 0; /* 没抓过的先抓、进行中的先抓 */
  for (const x of L) { const o = DET[x.url]; if (o && Date.now() - (o.at || 0) < T.detailTtl && 'xs' in o && 'claimOnly' in o) continue; /* 旧版抓的（没有 xs 栏位）马上重抓，拿新的步骤和状态 */ if (n++ >= budget || (until && Date.now() > until)) break; try { DET[x.url] = { ...(await fetchDetail(x.url)), at: Date.now() }; } catch {} await new Promise((r) => setTimeout(r, T.detailGapMs)); }
  DB.write('details.json', DET); }
/* 「新项目」看的是永久的「看过名单」，不是上一轮清单；第一次读到的来源整批当看过，不轰炸 */
function rebuild(withEvents, quiet = new Set()) { const prev = Object.fromEntries((ST.list || []).map((o) => [o.key, o])); const list = mergeAll({ aio: RAW.aio, ds: RAW.ds, llama: RAW.llama, vc: RAW.vc, pm: RAW.pm, det: DET, prev, tok: tokArg() }); const now = Date.now();
  const first = !Object.keys(SENT.seen).length;
  for (const o of list) if (!SENT.seen[o.key]) { SENT.seen[o.key] = now; if (withEvents && !first && !o.srcs.every((x) => quiet.has(x))) SENT.newQ[o.key] = now; }
  if (withEvents && ST.list?.length) for (const e of diff(prev, list)) { if (e.t === 'new' || !MY.items[e.key]) continue; const tag = e.key + ':' + e.t + ':' + (e.to || ''); if (SENT.st[tag]) continue; SENT.st[tag] = now; SENT.evq.push({ ...e, at: now }); }
  ST.list = list; DB.write('sent.json', SENT); }
/* TG：分批送（每则不超过上限），送成功才记「送过」；失败就留在队列，下一轮再送 */
async function sendBatch(head, items) { let i = 0; const done = []; while (i < items.length) { let txt = head; const part = []; while (i < items.length && (txt + '\n\n' + items[i].line).length <= T.tgMax) { txt += '\n\n' + items[i].line; part.push(items[i]); i++; } if (!part.length) { part.push(items[i]); txt += '\n\n' + items[i].line.slice(0, T.tgMax - txt.length - 2); i++; } if (!(await tg(txt))) break; done.push(...part); } return done; }
async function flush() { if (sending) return; sending = true; try { const M = Object.fromEntries(ST.list.map((o) => [o.key, o])); const now = Date.now();
    for (const k of Object.keys(SENT.newQ)) if (now - SENT.newQ[k] > T.newQMs || !M[k]) delete SENT.newQ[k];
    if (on('n.newWorth')) { const items = Object.keys(SENT.newQ).filter((k) => !SENT.worth[k]).map((k) => M[k]).filter((o) => { const w = worth(o, SET); return w.set && w.ok; }).map((o) => ({ k: o.key, line: `${o.name}｜${o.srcs.join(', ')}${o.fund ? '｜' + L('fundS') + ' $' + fmtMoney(o.fund) : ''}${o.confirmed ? '｜' + L('confS') : ''}\n${o.links.ds || o.links.aio || o.links.llama || ''}` }));
      if (items.length) for (const x of await sendBatch(L('tgNew'), items)) SENT.worth[x.k] = now; }
    SENT.evq = SENT.evq.filter((e) => now - e.at < T.newQMs && M[e.key]);
    if (on('n.status') && SENT.evq.length) { const items = SENT.evq.map((e, i) => { const o = M[e.key]; const t = e.t === 'status' ? (e.to === 'claim' ? L('tgClaim') : L('tgStatus', { a: L('stat_' + e.from), b: L('stat_' + e.to) })) : e.t === 'confirmed' ? L('tgConfirmed') : L('tgActivity'); return { i, line: `${t}｜${o.name}\n${o.links.ds || o.links.aio || ''}` }; });
      const ok = new Set((await sendBatch('🪂 ' + L('app'), items)).map((x) => x.i)); SENT.evq = SENT.evq.filter((_, i) => !ok.has(i)); } else if (!on('n.status')) SENT.evq = [];
    if (SENT.bn != null && RAW.bn.length) { const fresh = RAW.bn.filter((x) => x.id > SENT.bn && ['booster', 'pretge', 'hodler', 'launch', 'airdrop'].includes(x.kind)).sort((a, b) => a.id - b.id); const top = Math.max(SENT.bn, ...RAW.bn.map((x) => x.id)); if (on('n.bn') && fresh.length) { const sent = await sendBatch('🟡 ' + L('tgBn'), fresh.map((x) => ({ id: x.id, line: `${x.title}\n${x.link || x.url}` }))); if (sent.length === fresh.length) SENT.bn = top; } else SENT.bn = top; }
    DB.write('sent.json', SENT); } finally { sending = false; } }
const hm = (v) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '')); return m ? +m[1] * 60 + +m[2] : null; };
/* 每日提醒：送成功才记今天送过；失败隔 T.retryMs 再试，一天最多 T.retryMax 次 */
async function daily(name, today, fn) { const r = SENT.retry[name] || {}; if (r.day === today && (r.n >= T.retryMax || Date.now() - r.at < T.retryMs)) return; const ok = await fn(); if (ok) SENT.day[name] = today, delete SENT.retry[name]; else SENT.retry[name] = { day: today, n: (r.day === today ? r.n : 0) + 1, at: Date.now() }; DB.write('sent.json', SENT); }
let ticking = false;
/* 程式档被更新（重新安装）→ 自己结束，守护程式会马上用新版重开 */
const codeStamp = () => { try { return ['server.mjs', 'version.json', 'ui/app.js', 'ui/i18n.mjs', 'lib/merge.mjs', 'lib/score.mjs', 'lib/sources/dropstab.mjs', 'lib/sources/vc.mjs', 'lib/sources/pm.mjs', 'lib/sources/bnann.mjs', 'lib/mods.mjs', 'lib/schema.mjs', 'lib/sources/airdropsio.mjs', 'lib/sources/tokens.mjs', 'lib/sources/llama.mjs', 'lib/schema.mjs', 'lib/onchain.mjs', 'lib/ledger.mjs', 'lib/auto/runner.mjs', 'lib/auto/cdp.mjs', 'lib/auto/page.mjs', 'lib/auto/policy.mjs', 'lib/auto/wallet.mjs'].map((f) => statSync(join(ROOT, f)).mtimeMs).join(); } catch { return ''; } }; const STAMP0 = codeStamp();
/* 背景慢慢补：每 5 分钟补抓一批项目详情页（状态／旗标／官方 X），并去 CoinGecko 核对有没有发币；有新结果就重算 */
/* 链上活动：每 2 小时扫一次撸毛钱包（只读公开资料），有绑合约的任务自动打勾 */
let chBusy = false; const periodOf = (f, d) => (f === 'daily' ? ymd(d) : f === 'weekly' ? weekOf(d) : '1');
function applyAuto() { let ch = false; for (const it of Object.values(MY.items)) for (const wid of it.wallets || []) { const sc = CHAIN[wAddr(wid).toLowerCase()]; if (!sc) continue; for (const t of it.tasks || []) { const r = autoDone(t, sc, periodOf); if (r && t.doneBy[wid] !== r) { t.doneBy[wid] = r; t.autoBy[wid] = 1; ch = true; } } } if (ch) DB.write('my.json', MY); } /* 每个钱包分开判断 */
async function chainTick(force = '') { if (chBusy) return; chBusy = true; try { const keys = { bs: CFG.bsKey || '', nr: CFG.nrKey || '' };
    const ws = [...new Set(MY.wallets.map((w) => String(w.addr || '').trim()).filter((a) => isEvm(a) || isSol(a)))]; /* 地址簿里的钱包都扫 */
    for (const w of ws) { const k = w.toLowerCase(); const prev = CHAIN[k] || {}; if (force ? force !== k : Date.now() - (prev._at || 0) < T.chainMs) continue;
      const r = await scanWallet(isEvm(w) ? w.toLowerCase() : w, { keys, prev }); CHAIN[k] = { ...r, _at: Date.now() }; DB.write('chain.json', CHAIN); }
    for (const k of Object.keys(CHAIN)) if (!ws.some((w) => w.toLowerCase() === k)) delete CHAIN[k]; /* 不再用的钱包资料删掉 */
    applyAuto(); } finally { chBusy = false; } pxTick(true).catch(() => {}); } /* 扫完钱包：补价格 */
/* 帐本价格：钱包交易当天的原生币价（算 gas 美元）＋空投币现价；DefiLlama 公开 API，不用金钥 */
let pxBusy = false, pxAt0 = 0; async function pxTick(force = false) { if (pxBusy || (!force && Date.now() - pxAt0 < T.pxMs)) return; pxBusy = true; pxAt0 = Date.now();
  try { const scans = Object.values(CHAIN); await fillDaily(PX, needOf(scans)); const coins = Object.values(MY.items).flatMap((it) => (it.led?.got || []).map((g) => g.coin).filter(Boolean));
    const nat = [...new Set(Object.values(NATIVE).map((x) => x[0]))]; await fillNow(PX, [...coins, ...nat]); DB.write('prices.json', PX); } catch (e) { log('price: ' + e.message); } finally { pxBusy = false; } }
/* 自动任务：录制／照脚本重做；签名交易都过安全规则；需要你时发 TG */
const AUTO = makeAuto({ dir: join(ROOT, 'data'), read: (f, d) => DB.read(f, d), write: (f, v) => DB.write(f, v), wallets: { okx: okxWallet(), baw: bawWallet() }, log,
  usdOf: (chain, wei) => { const px = PX.now?.[NATIVE_ID[chain]]?.px; return px == null ? (wei === 0n ? 0 : null) : (Number(wei) / 1e18) * px; },
  headless: !!process.env.LUMAO_HEADLESS, notify: async (k, g) => { if (k === 'gate') await tg(L('tgAutoGate', { n: g.recipeName || g.host || '', w: (g.why || []).map((x) => L('aw_' + x)).join(' · ') || L('aw_first') })); else if (k === 'parked') await tg(L('tgAutoParked', { n: g.name, w: L('ap_' + g.why) })); },
  onDone: (R, run) => { const it = MY.items[R.key]; if (!it || !R.task) return; const t = (it.tasks || []).find((x) => x.id === R.task); if (!t) return; const cs = cols(it); const hit = run.addr ? cs.filter((wid) => wAddr(wid).toLowerCase() === run.addr.toLowerCase()) : []; const ws = hit.length ? hit : cs.length === 1 ? cs : []; /* 只勾做的那个钱包；认不出是哪个就不乱勾（链上侦测会补） */ for (const wid of ws) { t.doneBy[wid] = periodOf(t.freq, new Date()); t.autoBy[wid] = 1; } if (ws.length) DB.write('my.json', MY); } });
let bgAt = 0, bgBusy = false; async function bgTick() { if (Date.now() - bgAt < T.bgMs || !RAW.aio?.length || busy) return; bgAt = Date.now(); let ch = false; const until = Date.now() + T.bgBudgetMs; /* 每一轮最多跑几分钟 */
  const before = Object.keys(DET).length; await details(T.bgDetail, until); if (Object.keys(DET).length !== before) ch = true;
  if (!TOKDB || Date.now() - (TOKDB.at || 0) > TOK.dbMs) { try { TOKDB = await fetchTokenDb(); DB.write('tokdb.json', TOKDB); ch = true; } catch (e) { log('token db: ' + e.message); } }
  if (TOKDB) { const q = needVerify((ST.list || []).filter((o) => !o.ended), TOKDB, TOKVER).slice(0, T.bgVerify); for (const id of q) { if (Date.now() > until) break; try { TOKVER[id] = await verifyCoin(id); ch = true; DB.write('tokver.json', TOKVER); } catch (e) { if (e.rate) break; } await new Promise((r) => setTimeout(r, TOK.gapMs)); } if (q.length) DB.write('tokver.json', TOKVER); }
  if (ch) { rebuild(false); DB.write('state.json', ST); } }
let dayK = ''; async function tick() { if (ticking) return; if (codeStamp() !== STAMP0) { log('update → restart'); process.exit(1); } ticking = true; try { const now = new Date(); const mins = now.getHours() * 60 + now.getMinutes(); const today = ymd(now);
  const due = Date.now() - (ST.at || 0) > T.refreshMs && Date.now() - (ST.failAt || 0) > T.failRetryMs; if (due) await refresh().catch((e) => log(L('logFail') + e.message)); else await flush();
  if (ST.list?.length && dayK !== today) { if (dayK) rebuild(true); dayK = today; } /* 过了午夜：截止／即将开始等状态马上按新日期重算，不等下一次抓资料 */
  await linkTick().catch(() => {});
  if (!chBusy) chainTick().catch((e) => log(L('logErr') + 'chain ' + e.message));
  pxTick().catch(() => {});
  AUTO.tick().catch((e) => log('auto ' + e.message));
  if (!bgBusy) { bgBusy = true; bgTick().catch((e) => log(L('logErr') + e.message)).finally(() => { bgBusy = false; }); } /* 背景补资料另外跑，不挡住通知和更新 */
  const d = hm(SET['n.digest']); if (d != null && mins >= d && SENT.day.digest !== today) await daily('digest', today, digest);
  const t = hm(SET['n.tasks']); if (t != null && mins >= t && SENT.day.tasks !== today) await daily('tasks', today, async () => { const todo = pending(today); return todo.length ? tg(L('tgTodo') + '\n\n' + todo.map((x) => `• ${x.name}: ${x.task}`).join('\n')) : true; });
  const dl = num('n.deadline'); if (dl != null) { const M = Object.fromEntries(ST.list.map((o) => [o.key, o])); for (const [k, it] of Object.entries(MY.items)) { const end = it.deadline || M[k]?.ends; if (!end || allDone(it)) continue; /* 任务都做完了就不再催截止 */ const left = daysTo(end); const tag = 'dl:' + k + end; if (left >= 0 && left <= dl && SENT.dl[tag] !== today) { const r = SENT.retry[tag] || {}; if (r.day === today && (r.n >= T.retryMax || Date.now() - r.at < T.retryMs)) continue; if (await tg(L('tgLeft', { n: it.name, d: left, e: end }))) { SENT.dl[tag] = today; delete SENT.retry[tag]; } else SENT.retry[tag] = { day: today, n: (r.day === today ? r.n : 0) + 1, at: Date.now() }; DB.write('sent.json', SENT); } } }
  prune(); } finally { ticking = false; } }
/* 资料档定期清理：太旧的纪录删掉，档案不会一直长大 */
let prunedAt = 0; function prune() { if (Date.now() - prunedAt < 86400e3) return; prunedAt = Date.now(); const old = Date.now() - T.pruneMs; const live = new Set(ST.list.map((o) => o.key));
  for (const m of [SENT.worth, SENT.st]) for (const k of Object.keys(m)) if (m[k] < old) delete m[k];
  for (const k of Object.keys(SENT.seen)) if (SENT.seen[k] < old && !live.has(k)) delete SENT.seen[k];
  for (const k of Object.keys(SENT.dl)) if (SENT.dl[k] < ymd(new Date(old))) delete SENT.dl[k];
  for (const k of Object.keys(RISK)) if (k !== '__v' && (RISK[k].at || 0) < old) delete RISK[k]; for (const k of Object.keys(DET)) if ((DET[k].at || 0) < old) delete DET[k];
  DB.write('sent.json', SENT); DB.write('risk.json', RISK); DB.write('details.json', DET); }
/* 这个项目的任务是不是都做完了（每天／每周的看这一期，一次性的看有没有做过） */
const allDone = (it) => (it.tasks || []).length > 0 && it.tasks.every((t) => cols(it).every((w) => t.doneBy?.[w] === periodNow(t.freq)));
const endOf = (it, M) => it.deadline || M?.[it.key]?.ends || '';
function pending(today) { const out = []; const M = Object.fromEntries((ST.list || []).map((o) => [o.key, o])); for (const it of Object.values(MY.items)) { const e = endOf(it, M); if (e && daysTo(e) < 0) continue; /* 已经截止的项目不再提醒每日任务 */ for (const t of it.tasks || []) { const left = cols(it).filter((w) => t.doneBy?.[w] !== periodNow(t.freq)); if (left.length) out.push({ name: it.name, task: t.text + (it.wallets?.length > 1 ? ` (${left.map((w) => MY.wallets.find((x) => x.id === w)?.label || wAddr(w).slice(0, 6)).join(', ')})` : '') }); } } return out; } /* 多钱包：列出还没做的是哪几个钱包 */
const weekOf = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return 'W' + ymd(x); };
async function digest() { const all = view().filter((o) => o.w.set && o.w.ok); const W = all.sort((a, b) => (b.first || 0) - (a.first || 0)).slice(0, T.digestTop); const todo = pending(ymd());
  const parts = [L('tgDigest', { d: ymd() }), '', L('tgWorthN', { n: all.length })]; if (W.length) parts.push(...W.map((o) => `• ${o.name}｜${o.srcs.join(', ')}${o.fund ? '｜$' + fmtMoney(o.fund) : ''}${o.status === 'claim' ? '｜🎉' + L('claimS') : o.confirmed ? '｜' + L('confS') : ''}`));
  if (todo.length) parts.push('', L('tgTodoN', { n: todo.length })); parts.push('', '⚠️ ' + L('dyor')); return tg(parts.join('\n').slice(0, T.tgMax)); }
async function linkTick() { const want = []; for (const it of Object.values(MY.items)) for (const u of [it.link]) if (u) want.push(u); for (const o of ST.list) for (const u of [o.links.join, o.links.site]) if (u) want.push(u);
  let n = 0; for (const u of [...new Set(want)]) { const r = RISK[u]; if (r && Date.now() - r.at < 86400e3) continue; if (n++ >= T.linkBudget) break; try { RISK[u] = { ...(await checkUrl(u, SET)), at: Date.now() }; } catch {} } if (n) DB.write('risk.json', RISK); }
const riskOf = (u) => (u && RISK[u] ? { u, lvl: RISK[u].lvl, why: RISK[u].why } : null);
/* 自动更新（同 TermiX 工具的做法）：每 15 分钟读一次 GitHub 上签名过的更新清单；有新版、而且没有自动任务在跑 → 立刻换上并重开。开发资料夹（有 .git）和测试模式不自动更新 */
const UP = makeUpdater({ root: ROOT, version: VERSION, log: (m) => log(m), base: process.env.LUMAO_UPDATE_BASE || undefined }); const upAuto = !existsSync(join(ROOT, '.git')) && (!process.env.LUMAO_TEST || !!process.env.LUMAO_UPDATE_BASE);
async function upTick(force) { if (!upAuto && !force) return UP.status(); const s = await UP.check(); if (!s.available) return s; const A = AUTO.state(); if (A.busy || A.rec || (A.gates || []).length) { log('update waiting: auto task running'); return { ...s, wait: 1 }; } await UP.apply(); setTimeout(() => process.exit(1), 800); return UP.status(); }
function view() { return ST.list.map((o) => ({ ...o, sc: score(o), w: worth(o, SET), risk: [o.links.join, o.links.site].map(riskOf).filter(Boolean), mine: Object.hasOwn(MY.items, o.key), mod: modOf(o)?.id || '' })); }
// ── HTTP ──
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const SEC = { 'content-security-policy': "default-src 'self'; img-src 'self' https: data: blob:; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'cache-control': 'no-store' };
const body = (req) => new Promise((res) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e6) { req.removeAllListeners('data'); res({}); } }); req.on('end', () => { try { res(JSON.parse(b || '{}')); } catch { res({}); } }); });
const J = (res, code, v) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...SEC }); res.end(JSON.stringify(v)); };
/* 我的撸毛＋钱包＋帐本（帐本在这里算：交易明细只在后端） */
function ledView() { const scanOf = (wid) => CHAIN[String(wAddr(wid)).toLowerCase()];
  const wallets = MY.wallets.map((w) => { const sc = CHAIN[w.addr.toLowerCase()]; return { ...w, chain: sc ? { ...summarize(sc), at: sc._at } : null, gas: sc ? walletGas(sc, PX) : null }; });
  const my = Object.fromEntries(Object.entries(MY.items).map(([k, it]) => [k, { ...it, risk: riskOf(it.link), ledger: projectLedger(it, scanOf, PX) }]));
  return { my, wallets, total: totalLedger(Object.values(my).map((x) => x.ledger), wallets, PX), pxAt: PX.r ? Math.max(0, ...Object.values(PX.r).map((x) => x.to || 0)) : 0 }; }
const clean = (s, n = 200) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
const server = http.createServer(async (req, res) => { try { await handle(req, res); } catch (e) { log(L('logErr') + e.message); try { if (!res.headersSent) res.writeHead(400); res.end(); } catch {} } });
process.on('unhandledRejection', (e) => log(L('logErr') + (e?.message || e))); process.on('uncaughtExceptionMonitor', (e) => { try { appendFileSync(join(ROOT, 'data', 'app.log'), `[${new Date().toLocaleString('sv-SE')}] ${mask(L('logErr') + 'crash ' + (e?.stack || e?.message || e)).slice(0, 2000)}\n`); } catch {} }); /* 程式当掉前把原因写进纪录 */
async function handle(req, res) {
  const host = String(req.headers.host || ''); if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) { res.writeHead(403); return res.end(); } /* 挡 DNS rebinding：只认本机网址 */
  const u = new URL(req.url, 'http://' + host);
  if (!u.pathname.startsWith('/api/')) { const f = u.pathname === '/' ? 'index.html' : u.pathname.slice(1); if (!/^[a-z0-9_.-]+$/i.test(f) || !existsSync(join(ROOT, 'ui', f))) { res.writeHead(404); return res.end(); } if (f === 'index.html' && u.searchParams.get('k') !== CFG.key) { res.writeHead(403, SEC); return res.end('Please open with the launcher / 请用启动图示打开'); } res.writeHead(200, { 'content-type': MIME[f.slice(f.lastIndexOf('.'))] || 'application/octet-stream', ...SEC }); return res.end(readFileSync(join(ROOT, 'ui', f))); }
  if (req.headers['x-k'] !== CFG.key) return J(res, 403, { err: 'no key' });
  const p = u.pathname; const b = req.method === 'POST' ? await body(req) : {};
  try {
    if (p === '/api/report') { let file = ''; try { file = readFileSync(join(ROOT, 'data', 'app.log'), 'utf8').split('\n').slice(-200).join('\n'); } catch {} const A = AUTO.state(); const runs = (A.runs || []).slice(0, 10).map((r) => `- ${new Date(r.at || r.t0 || Date.now()).toLocaleString('sv-SE')} ${r.name || ''} → ${r.status}${r.why ? ' (' + r.why + ')' : ''}${r.note ? ' ' + String(r.note).slice(0, 120) : ''}`);
      const txt = [`# 撸毛助手诊断报告（可以整段贴给你的 AI）`, `版本 ${VERSION} · ${process.platform} ${process.arch} · Node ${process.version} · ${new Date().toLocaleString('sv-SE')}`, `程式位置 ${ROOT}`, `纪录档 ${join(ROOT, 'data', 'app.log')}`, '', '## 资料来源', ...Object.entries(ST.diag || {}).filter(([k]) => k !== 'at').map(([k, d]) => `- ${k}: ${d?.n ?? 0}${d?.why ? '（' + d.why + '）' : ''}`), '', '## 自动任务最近 10 次', ...(runs.length ? runs : ['（没有）']), `钱包：${A.set?.wallet || '-'}　紧急全停：${A.kill ? '是' : '否'}`, '', '## 运行纪录（最后 200 行）', file || LOG.join('\n')].join('\n');
      return J(res, 200, { ok: true, text: mask(txt), path: join(ROOT, 'data', 'app.log') }); }
    if (p === '/api/mods') return J(res, 200, { mods: await modState({ force: !!b.force || u.searchParams.has('force') }) });
    if (p === '/api/mods/open' && req.method === 'POST') return J(res, 200, modOpen(String(b.id || '')));
    if (p === '/api/state') return J(res, 200, { up: UP.status(), auto: AUTO.state(), build: STAMP0, lang: SYS, v: VERSION, at: ST.at, busy, phase, diag: ST.diag, list: view(), bn: on('s.bnOff') ? [] : RAW.bn, tokenless: on('s.llamaOff') ? [] : RAW.llama.filter((x) => !(num('s.llamaTvl') > 0) || x.tvl >= num('s.llamaTvl')), ...ledView(), keys: { bs: !!CFG.bsKey, nr: !!CFG.nrKey }, chains: CHAINS.map((c) => ({ k: c.k, n: c.n })), set: SET, schema: SCHEMA, tg: { has: !!(CFG.tgToken && CFG.tgChat), chat: CFG.tgChat || '' }, log: LOG.slice(-60) });
    if (p === '/api/update') { if (b.op === 'check' || b.op === 'apply') { try { return J(res, 200, await upTick(true)); } catch (e) { return J(res, 200, { ...UP.status(), error: String(e.message || e).slice(0, 120) }); } } return J(res, 200, UP.status()); }
    if (p === '/api/quit') { J(res, 200, { ok: 1 }); log('quit'); return setTimeout(() => process.exit(3), 300); } /* 解除安装用：结束程式（exit 3＝守护程式也一起停） */
    if (p === '/api/refresh') { refresh(true).catch((e) => log(L('logFail') + e.message)); return J(res, 200, { ok: 1 }); }
    if (p === '/api/set') { const bad = []; for (const [k, v] of Object.entries(b || {})) { if (!KEYS.has(k)) continue; const r = validate(k, v); if (!r.ok) bad.push(k); else SET[k] = r.v; } DB.write('settings.json', SET); rebuild(false); return J(res, 200, { ok: !bad.length, bad }); }
    if (p === '/api/tg') { if (b.token !== undefined) { if (b.token && !/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(b.token)) return J(res, 200, { ok: 0, err: 'tgToken' }); CFG.tgToken = b.token; } if (b.chat !== undefined) { if (b.chat && !/^-?\d{3,20}$/.test(String(b.chat))) return J(res, 200, { ok: 0, err: 'tgChat' }); CFG.tgChat = String(b.chat); } DB.write('config.json', CFG); return J(res, 200, { ok: 1 }); }
    if (p === '/api/keys') { for (const [f, c] of [['bs', 'bsKey'], ['nr', 'nrKey']]) if (b[f] !== undefined) { const v = String(b[f]).trim(); if (v && !/^[A-Za-z0-9_-]{8,100}$/.test(v)) return J(res, 200, { ok: 0, err: 'keyBad' }); CFG[c] = v; } DB.write('config.json', CFG); for (const k of Object.keys(CHAIN)) CHAIN[k]._at = 0; return J(res, 200, { ok: 1 }); } /* 金钥只存在这台电脑的 config.json，不显示、不写进日志 */
    if (p === '/api/chain/scan') { const w = String(b.wallet || '').trim().toLowerCase(); chainTick(w).catch(() => {}); return J(res, 200, { ok: 1 }); }
    if (p === '/api/tg/test') return J(res, 200, { ok: await tg(L('tgTestMsg')) ? 1 : 0 });
    /* 教学步骤变任务（同 CryptoRank 撸毛页的逐步清单）：没加入的项目先加入；同样文字的任务不重复加 */
    if (p === '/api/my/steps') { const o = ST.list.find((x) => x.key === b.key); if (!o || !Array.isArray(b.steps)) return J(res, 200, { ok: 0 });
      const it = (MY.items[o.key] ||= { key: o.key, name: o.name, link: o.links.join || o.links.site || '', tasks: [], points: [], note: '', added: Date.now() }); it.tasks ||= []; let n = 0;
      for (const st of b.steps.slice(0, 20)) { const text = clean(st.text, 120); if (!text || it.tasks.some((t) => t.text === text)) continue; it.tasks.push({ id: (Date.now() + n).toString(36), text, freq: ['once', 'daily', 'weekly'].includes(st.freq) ? st.freq : 'once', doneBy: {}, autoBy: {}, at: Date.now(), step: 1 }); n++; }
      DB.write('my.json', MY); return J(res, 200, { ok: 1, n }); }
    if (p === '/api/my/add') { const o = ST.list.find((x) => x.key === b.key); const key = o ? o.key : 'm:' + Date.now().toString(36); if (!o && !clean(b.name)) return J(res, 200, { ok: 0 }); MY.items[key] ||= { key, name: o ? o.name : clean(b.name, 60), link: o ? (o.links.join || o.links.site || '') : (/^https:\/\//.test(b.link || '') ? clean(b.link, 300) : ''), tasks: [], points: [], note: '', added: Date.now() }; DB.write('my.json', MY); return J(res, 200, { ok: 1, key }); }
    if (p === '/api/my/del') { if (Object.hasOwn(MY.items, String(b.key))) delete MY.items[b.key]; DB.write('my.json', MY); return J(res, 200, { ok: 1 }); }
    const it = Object.hasOwn(MY.items, String(b.key)) ? MY.items[b.key] : null;
    if (p === '/api/my/edit' && it) { if (b.note !== undefined) it.note = clean(b.note, 1000); if (b.deadline !== undefined) it.deadline = /^\d{4}-\d{2}-\d{2}$/.test(b.deadline) ? b.deadline : ''; if (b.link !== undefined) it.link = /^https:\/\//.test(b.link) ? clean(b.link, 300) : '';  DB.write('my.json', MY); return J(res, 200, { ok: 1 }); }
    if (p === '/api/my/task' && it) { if (b.del) it.tasks = it.tasks.filter((t) => t.id !== b.id); else if (b.id) { const t = it.tasks.find((x) => x.id === b.id); if (t) { const w = cols(it).includes(b.w) ? b.w : cols(it)[0]; t.doneBy ||= {}; t.autoBy ||= {}; if (b.done) t.doneBy[w] = periodNow(t.freq); else delete t.doneBy[w]; delete t.autoBy[w]; } } else if (clean(b.text)) it.tasks.push({ id: Date.now().toString(36), text: clean(b.text, 120), freq: ['once', 'daily', 'weekly'].includes(b.freq) ? b.freq : 'once', doneBy: {}, autoBy: {}, at: Date.now() }); DB.write('my.json', MY); return J(res, 200, { ok: 1 }); }
    if (p === '/api/wallets') { const op = b.op; /* 地址簿：新增／改标签／删除（删除时同时从所有项目移掉） */
      if (op === 'add') { const a = String(b.addr || '').trim(); if (!(isEvm(a) || isSol(a))) return J(res, 200, { ok: 0, err: 'wallet' }); if (MY.wallets.some((w) => w.addr.toLowerCase() === a.toLowerCase())) return J(res, 200, { ok: 0, err: 'walletDup' }); if (MY.wallets.length >= 20) return J(res, 200, { ok: 0, err: 'walletMax' }); const w = { id: 'w' + Date.now().toString(36), addr: a, label: clean(b.label || '', 24) }; MY.wallets.push(w); DB.write('my.json', MY); setTimeout(() => chainTick(a.toLowerCase()).catch(() => {}), 300); return J(res, 200, { ok: 1, id: w.id }); }
      const w = MY.wallets.find((x) => x.id === b.id); if (!w) return J(res, 200, { ok: 0 });
      if (op === 'label') w.label = clean(b.label || '', 24);
      if (op === 'del') { MY.wallets = MY.wallets.filter((x) => x !== w); for (const it2 of Object.values(MY.items)) { it2.wallets = (it2.wallets || []).filter((x) => x !== w.id); for (const t of it2.tasks || []) { delete t.doneBy?.[w.id]; delete t.autoBy?.[w.id]; } } }
      DB.write('my.json', MY); return J(res, 200, { ok: 1 }); }
    if (p.startsWith('/api/auto/')) { const a = p.slice(10);
      if (a === 'proof') { const f = AUTO.proofPath(u.searchParams.get('run') || '', u.searchParams.get('f') || ''); if (!f || !existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'image/jpeg', ...SEC }); return res.end(readFileSync(f)); }
      if (req.method !== 'POST') return J(res, 405, {});
      if (a === 'set') { AUTO.setSettings(b); return J(res, 200, { ok: 1 }); }
      if (a === 'kill') return J(res, 200, await AUTO.kill(!!b.on));
      if (a === 'gate') return J(res, 200, AUTO.gateAnswer(String(b.id || ''), !!b.yes, !!b.remember));
      if (a === 'wallet') return J(res, 200, await AUTO.walletCheck(String(b.kind || '')));
      if (a === 'rec') { if (b.stop) return J(res, 200, await AUTO.recStop(!!b.discard)); const o = ST.list.find((x) => x.key === b.key) || MY.items[b.key]; let url = String(b.url || o?.links?.join || o?.links?.site || o?.link || '').trim(); if (!/^https:\/\/[^\s]+$/i.test(url) && !(process.env.LUMAO_TEST && /^http:\/\/localhost:\d+\//.test(url))) return J(res, 200, { ok: 0, err: 'aUrl' }); return J(res, 200, await AUTO.recStart({ key: String(b.key || ''), name: clean(b.name || o?.name || '', 60), url, chain: +b.chain || 1 })); }
      if (a === 'run') { const r = AUTO.run(String(b.id || '')).catch((e) => ({ ok: 0, err: String(e.message || e) })); const first = await Promise.race([r, new Promise((ok) => setTimeout(() => ok({ ok: 1, started: 1 }), 1500))]); return J(res, 200, first); } /* 跑起来就先回，进度看画面 */
      if (a === 'resume') { AUTO.resume(String(b.id || ''), { skip: !!b.skip }).catch(() => {}); return J(res, 200, { ok: 1 }); }
      if (a === 'abort') return J(res, 200, await AUTO.abort(String(b.id || '')));
      if (a === 'recipe' && b.import) return J(res, 200, AUTO.recipeImport(b.import, { allowHttp: !!process.env.LUMAO_TEST }));
      if (a === 'recipe') { if (b.del) return J(res, 200, AUTO.recipeDel(String(b.id || ''))); if (b.export) return J(res, 200, AUTO.recipeExport(String(b.id || ''))); if (b.code) return J(res, 200, AUTO.recipeFromCode(String(b.code).slice(0, 200000), clean(b.key || '', 60), { allowHttp: !!process.env.LUMAO_TEST })); return J(res, 200, AUTO.recipeSave(String(b.id || ''), { name: b.name != null ? clean(b.name, 60) : null, everyH: b.everyH, atTime: b.atTime, auto: b.auto, del: b.delSteps, task: b.task, doneText: b.doneText })); }
      if (a === 'rule') return J(res, 200, AUTO.ruleDel(+b.i));
      return J(res, 404, {}); }
    if (p === '/api/led' && it) { const L = (it.led ||= { cost: [], got: [] }); L.cost ||= []; L.got ||= []; const op = String(b.op || ''); const nid = () => 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      const ts = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? Date.parse(b.date + 'T12:00:00Z') : Date.now(); const N = (v, max = 1e10) => { if (v === '' || v == null) return null; const n = +v; return isFinite(n) && n >= 0 && n <= max ? n : NaN; };
      if (ts > Date.now() + 86400e3) return J(res, 200, { ok: 0, err: 'ledDate' });
      if (op === 'cost') { const usd = N(b.usd); if (!(usd > 0)) return J(res, 200, { ok: 0, err: 'ledNum' }); L.cost.push({ id: nid(), ts, usd, note: clean(b.note || '', 80) }); }
      else if (op === 'got') { const amt = N(b.amt), usd = N(b.usd); if (Number.isNaN(amt) || Number.isNaN(usd) || !(amt > 0 || usd > 0)) return J(res, 200, { ok: 0, err: 'ledNum' });
        const o = ST.list.find((x) => x.key === it.key); const coin = amt > 0 && o?.token?.id ? o.token.id : ''; let usdAt = usd, sym = o?.token?.sym || '';
        if (coin && usdAt == null) { try { const r = await priceAt(coin, Math.min(ts, Date.now() - 60e3)); if (r?.px != null) { usdAt = r.px * amt; sym ||= r.sym; } } catch {} } /* 领到那天的市价（报税工具同样的做法） */
        L.got.push({ id: nid(), ts, amt: amt || null, coin, sym, usdAt: usdAt ?? null, sold: null, note: clean(b.note || '', 80) }); if (coin) fillNow(PX, [coin], { force: true }).then(() => DB.write('prices.json', PX)).catch(() => {}); }
      else if (op === 'sold') { const g = L.got.find((x) => x.id === b.id); const v = N(b.sold); if (!g || Number.isNaN(v)) return J(res, 200, { ok: 0, err: 'ledNum' }); g.sold = v; }
      else if (op === 'del') { L.cost = L.cost.filter((x) => x.id !== b.id); L.got = L.got.filter((x) => x.id !== b.id); }
      else if (op === 'hours') { const h = N(b.h, 1e5); if (Number.isNaN(h)) return J(res, 200, { ok: 0, err: 'ledNum' }); L.hours = h || 0; }
      else return J(res, 200, { ok: 0 });
      DB.write('my.json', MY); return J(res, 200, { ok: 1 }); }
    if (p === '/api/my/wallets' && it) { it.wallets = [...new Set((Array.isArray(b.ids) ? b.ids : []).filter((id) => MY.wallets.some((w) => w.id === id)))]; DB.write('my.json', MY); applyAuto(); return J(res, 200, { ok: 1 }); }
    if (p === '/api/my/bind' && it) { const t = (it.tasks || []).find((x) => x.id === b.id); if (!t) return J(res, 200, { ok: 0 }); if (b.off) delete t.bind; else { if (!CHAINS.some((c) => c.k === b.chain) || !/^(0x[a-f0-9]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/.test(String(b.to || ''))) return J(res, 200, { ok: 0 }); t.bind = { chain: b.chain, to: String(b.to), name: clean(b.name || '', 60) }; } DB.write('my.json', MY); applyAuto(); return J(res, 200, { ok: 1 }); }
    if (p === '/api/my/points' && it) { const v = b.v === '' || b.v == null ? null : +b.v, r = b.rank === '' || b.rank == null ? null : +b.rank; if ((v != null && !isFinite(v)) || (r != null && !isFinite(r))) return J(res, 200, { ok: 0 }); it.points.push({ t: Date.now(), v, r }); it.points = it.points.slice(-365); DB.write('my.json', MY); return J(res, 200, { ok: 1 }); }
    if (p === '/api/check') { if (!/^https?:\/\//.test(b.url || '')) return J(res, 200, { ok: 0 }); const r = await checkUrl(b.url, SET); RISK[b.url] = { ...r, at: Date.now() }; DB.write('risk.json', RISK); return J(res, 200, { ok: 1, r }); }
    return J(res, 404, { err: 'not found' });
  } catch (e) { log(L('logErr') + e.message); return J(res, 500, { err: 'server' }); } }
const port = +process.env.LUMAO_PORT || T.port;
server.listen(port, '127.0.0.1', () => { migrateMy(); log(L('logStart', { v: VERSION, p: port })); writeFileSync(join(ROOT, 'data', 'url.txt'), `http://127.0.0.1:${port}/?k=${CFG.key}`); rebuild(false); setTimeout(() => tick().catch(() => {}), 3000); setInterval(() => tick().catch(() => {}), T.tickMs); setTimeout(() => upTick().catch((e) => log('update: ' + e.message)), 20e3); setInterval(() => upTick().catch((e) => log('update: ' + e.message)), 15 * 60e3); });
/* 端口被占用：先看是不是自己已经在跑（安装时安装程式和开机启动会同一秒各开一次）→ 是的话记一般讯息、安静结束；不是才算启动失败 */
server.on('error', async (e) => { if (e.code !== 'EADDRINUSE') { log(L('logStartFail') + e.message); process.exit(1); }
  let mine = false; try { const r = await fetch(`http://127.0.0.1:${port}/api/alive`, { signal: AbortSignal.timeout(3000) }); mine = r.status === 403 && /no key/.test(await r.text()); } catch {}
  log(mine ? L('logAlready') : L('logStartFail') + e.message + ' ' + L('logPortOther')); process.exit(3); });

// 女巫风险检查（只读公开资料、只提醒不阻挡）：项目方抓女巫最常见的是
//   ① 同一个资金来源入金、或钱包之间互转 → 被归成同一群   ② 好几个钱包在几秒／几分钟内做一样的事   ③ 同 IP／同浏览器
// 这里查 ①：每个钱包「第一笔转入」是谁给的、自己的钱包之间有没有直接转帐。资料来源：Blockscout 免费 API（有金钥就用金钥），
// 逐个钱包查、每个请求之间有间隔、有逾时；查不到就显示「查不到」，不乱判。手动按按钮才查，不会自动狂打 API。
import { CHAINS } from './onchain.mjs'; import { safeErr } from './safeerr.mjs';
const T = { timeoutMs: 15000, gapMs: 400, hourS: 3600, page: 100 }; /* 技术用：逾时、请求间隔、「1 小时内」、每次抓几笔 */
export const SYBIL_CHAINS = CHAINS.filter((c) => !c.sol && !c.nodereal).map((c) => c.k); /* Blockscout 有的 EVM 链（BSC 不在 Blockscout 上） */
const EX_RE = /binance|coinbase|\bokx\b|okex|bybit|kraken|kucoin|gate\.io|\bgate\b|bitget|\bhtx\b|huobi|mexc|crypto\.com|bitfinex|bitstamp|gemini|upbit|bithumb|bitmart|bingx|poloniex|bitvavo|robinhood|exchange|hot ?wallet|deposit/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const lo = (a) => String(a || '').toLowerCase(); const isA = (a) => /^0x[0-9a-f]{40}$/.test(lo(a));
async function getJ(fetchImpl, url) { const r = await fetchImpl(url, { signal: AbortSignal.timeout(T.timeoutMs), headers: { accept: 'application/json', 'user-agent': 'lumao/1.0' } }); const tx = await r.text(); if (r.status === 429) throw new Error('rate'); if (!r.ok) throw new Error(r.status === 401 || r.status === 402 ? 'needKey' : 'HTTP ' + r.status); try { return JSON.parse(tx); } catch { throw new Error('format'); } }
const roots = (c, key) => (key ? { v1: `https://api.blockscout.com/${c.id}/api?apikey=${encodeURIComponent(key)}&`, v2: `https://api.blockscout.com/${c.id}/api/v2`, kq: '?apikey=' + encodeURIComponent(key) } : c.free ? { v1: `${c.free}/api?`, v2: `${c.free}/api/v2`, kq: '' } : null);
/* Etherscan 相容格式：没交易＝空清单（不是错误）；其他 status 0＝错误 */
async function list(fetchImpl, R, q) { const j = await getJ(fetchImpl, R.v1 + q); if (Array.isArray(j.result)) return j.result; if (/no (transactions|records)/i.test(String(j.message || ''))) return []; throw new Error(/rate/i.test(String(j.result || j.message || '')) ? 'rate' : 'format'); }

/* 抓一个钱包：最早的交易（找第一笔入金）、最近的交易和代币转帐（找自己钱包之间的转帐） */
export async function fetchWallet(c, addr, { key = '', fetchImpl = fetch, gapMs = T.gapMs } = {}) { const R = roots(c, key); if (!R) return { a: lo(addr), err: 'needKey' }; const a = lo(addr); const out = { a, first: null, links: [], err: '' }; let okN = 0, errs = [];
  const take = (x, kind) => ({ from: lo(x.from), to: lo(x.to), ts: +x.timeStamp || 0, h: String(x.hash || x.transactionHash || '').slice(0, 66), v: String(x.value ?? '0'), bad: x.isError === '1', kind });
  const qs = [['early', `module=account&action=txlist&address=${a}&sort=asc&page=1&offset=${T.page}`], ['int', `module=account&action=txlistinternal&address=${a}&sort=asc&page=1&offset=20`], ['recent', `module=account&action=txlist&address=${a}&sort=desc&page=1&offset=${T.page}`], ['tok', `module=account&action=tokentx&address=${a}&sort=desc&page=1&offset=${T.page}`]];
  const got = {}; for (const [k, q] of qs) { try { got[k] = (await list(fetchImpl, R, q)).map((x) => take(x, k)); okN++; } catch (e) { errs.push(safeErr(e)); got[k] = null; } await sleep(gapMs); }
  if (!okN) return { ...out, err: errs[0] || 'other' };
  const inc = [...(got.early || []), ...(got.int || [])].filter((x) => x.to === a && !x.bad && isA(x.from) && (() => { try { return BigInt(x.v) > 0n; } catch { return false; } })()).sort((p, q) => p.ts - q.ts);
  if (inc[0]) out.first = { from: inc[0].from, ts: inc[0].ts, h: inc[0].h }; else if (got.early == null || got.int == null) out.err = errs[0] || 'other'; /* 最早的那几笔没抓到：第一笔入金不确定 */
  out.links = [...(got.early || []), ...(got.int || []), ...(got.recent || []), ...(got.tok || [])].filter((x) => !x.bad && isA(x.from) && isA(x.to) && x.from !== x.to).map((x) => ({ from: x.from, to: x.to, ts: x.ts, h: x.h }));
  out.partial = errs.length > 0; return out; }
/* 入金地址是什么：交易所热钱包／有标签的服务（跨链桥、合约）／一般钱包 */
export async function addrInfo(c, addr, { key = '', fetchImpl = fetch } = {}) { const R = roots(c, key); if (!R) throw new Error('needKey'); const j = await getJ(fetchImpl, `${R.v2}/addresses/${lo(addr)}${R.kq}`);
  const names = [j.name, ...(j.public_tags || []).map((x) => x.display_name || x.label), ...(j.metadata?.tags || []).map((x) => x.name)].filter(Boolean).map((x) => String(x).slice(0, 60));
  const name = names[0] || ''; return { name, kind: names.some((n) => EX_RE.test(n)) ? 'cex' : names.length || j.is_contract ? 'svc' : 'eoa' }; }

/* 分析（纯函式，好测试）：W＝每个钱包的抓取结果；info＝入金地址 → { kind, name }（查不到就没有） */
export function analyze(W, info = {}) { const own = new Set(W.map((w) => lo(w.a))); const R = Object.fromEntries(W.map((w) => [lo(w.a), { a: lo(w.a), first: w.first ? { ...w.first, ...(info[w.first.from] ? { kind: info[w.first.from].kind, name: info[w.first.from].name } : {}) } : null, reasons: [], err: w.err || '', partial: !!w.partial }]));
  const add = (a, r) => { if (R[a] && !R[a].reasons.some((x) => x.c === r.c && x.o === r.o && x.f === r.f)) R[a].reasons.push(r); };
  /* ① 自己的钱包之间直接转帐（任何一边的纪录看到都算） */
  for (const w of W) for (const x of w.links || []) if (own.has(x.from) && own.has(x.to)) { add(x.from, { c: 'direct', o: x.to, lv: 'high' }); add(x.to, { c: 'direct', o: x.from, lv: 'high' }); }
  /* ② 第一笔入金来自同一个地址 */
  const by = {}; for (const w of W) if (w.first) (by[w.first.from] ||= []).push(R[lo(w.a)]);
  for (const [f, L] of Object.entries(by)) { if (own.has(f)) { for (const r of L) { add(r.a, { c: 'direct', o: f, lv: 'high' }); add(f, { c: 'direct', o: r.a, lv: 'high' }); } continue; } if (L.length < 2) continue; const inf = info[f];
    if (!inf) { for (const r of L) add(r.a, { c: 'sameFunderUnk', f, n: L.length, lv: 'unknown' }); continue; } /* 查不到入金地址是什么：列出来，但不判高低 */
    if (inf.kind === 'eoa') { for (const r of L) add(r.a, { c: 'sameFunder', f, n: L.length, lv: 'high' }); continue; }
    const S = [...L].sort((p, q) => p.first.ts - q.first.ts); for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length && S[j].first.ts - S[i].first.ts <= T.hourS; j++) { const min = Math.max(1, Math.round((S[j].first.ts - S[i].first.ts) / 60)); add(S[i].a, { c: 'cexClose', f, o: S[j].a, min, name: inf.name, svc: inf.kind === 'svc', lv: 'mid' }); add(S[j].a, { c: 'cexClose', f, o: S[i].a, min, name: inf.name, svc: inf.kind === 'svc', lv: 'mid' }); } }
  /* 资料不完整（有几个查询失败：可能漏掉互转／入金）→ 没找到问题也只能说「不确定」，不能说「低」 */
  for (const r of Object.values(R)) if (r.partial) add(r.a, { c: 'partial', lv: 'unknown' });
  const rank = { high: 3, mid: 2, unknown: 1 }; const out = Object.values(R).map((r) => { const top = r.reasons.reduce((m, x) => ((rank[x.lv] || 0) > (rank[m] || 0) ? x.lv : m), ''); return { ...r, level: top === 'high' || top === 'mid' ? top : r.first && !r.err ? (top === 'unknown' ? 'unknown' : 'low') : 'unknown' }; });
  return { wallets: out, n: { high: out.filter((x) => x.level === 'high').length, mid: out.filter((x) => x.level === 'mid').length, low: out.filter((x) => x.level === 'low').length, unknown: out.filter((x) => x.level === 'unknown').length } }; }

/* 背景执行（逐个查）；结果存 data/sybil.json */
export function makeSybil({ read, write, addrs, keys = () => ({}), log = () => {}, fetchImpl = fetch, gapMs = T.gapMs }) { let st = { busy: false, done: 0, total: 0, ...(read('sybil.json', {}) || {}) }; st.busy = false;
  const pub = () => ({ busy: st.busy, chain: st.chain || '', done: st.done || 0, total: st.total || 0, at: st.at || 0, err: st.err || '', res: st.res || null });
  async function go(k) { const c = CHAINS.find((x) => x.k === k); const L = [...new Set(addrs().map(lo).filter(isA))]; const key = keys().bs || '';
    st = { busy: true, chain: k, done: 0, total: L.length, at: 0, err: '', res: null }; const W = [];
    try { if (!roots(c, key)) { st.err = 'needKey'; return; }
      for (const a of L) { W.push(await fetchWallet(c, a, { key, fetchImpl, gapMs })); st.done++; }
      const cnt = {}; for (const w of W) if (w.first) cnt[w.first.from] = (cnt[w.first.from] || 0) + 1; const own = new Set(L); const info = {};
      for (const f of Object.keys(cnt).filter((f) => cnt[f] >= 2 && !own.has(f))) { try { info[f] = await addrInfo(c, f, { key, fetchImpl }); } catch {} await sleep(gapMs); } /* 只查「两个以上自己的钱包共用」的入金地址 */
      st.res = analyze(W, info); st.at = Date.now(); if (W.every((w) => w.err)) st.err = W[0]?.err || 'other';
    } catch (e) { st.err = safeErr(e); log('sybil: ' + st.err); } finally { st.busy = false; try { write('sybil.json', { chain: st.chain, at: st.at, err: st.err, res: st.res, total: st.total, done: st.done }); } catch {} } }
  return { state: pub, start(k) { if (st.busy) return { ok: false, err: 'busy' }; if (!SYBIL_CHAINS.includes(k)) return { ok: false, err: 'badChain' }; if (!addrs().length) return { ok: false, err: 'noAcct' }; go(k).catch(() => {}); return { ok: true }; } }; }

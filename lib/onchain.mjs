import { safeErr } from './safeerr.mjs';
// 链上活动：查撸毛钱包最近跟哪些合约互动过，用来自动勾任务（做法同 Galxe／TaskOn：任务＝链＋合约＋时间范围）
// 只读公开资料：不连钱包、不签名、不碰私钥。
//  - EVM：Blockscout 官方 API（免费金钥；没金钥时只有少数浏览器能直接查）
//  - BSC：NodeReal（BNB Chain 官方迁移指南推荐的 BSCTrace／MegaNode，免费金钥）
//  - Solana：官方公开 RPC（不用金钥，有频率限制）
const T = { timeoutMs: 20000, solSigs: 25, solTx: 12, gapMs: 400, firstPages: 10, morePages: 3, keep: 3000, solHist: 1000, idleMs: 24 * 3600e3 }; /* 技术用：第一次往回翻几页（每页 50 笔）、之后每次最多几页、每条链最多存几笔、Solana 历史签名数 */ /* 技术用：逾时、Solana 每次看几笔、每次最多解析几笔、请求间隔 */
export const CHAINS = [
  { k: 'eth', n: 'Ethereum', id: 1, free: 'https://eth.blockscout.com' },
  { k: 'base', n: 'Base', id: 8453 }, { k: 'arb', n: 'Arbitrum', id: 42161 }, { k: 'op', n: 'Optimism', id: 10 },
  { k: 'poly', n: 'Polygon', id: 137 }, { k: 'linea', n: 'Linea', id: 59144 }, { k: 'scroll', n: 'Scroll', id: 534352 },
  { k: 'zksync', n: 'zkSync', id: 324, free: 'https://zksync.blockscout.com' }, { k: 'ink', n: 'Ink', id: 57073, free: 'https://explorer.inkonchain.com' },
  { k: 'uni', n: 'Unichain', id: 130 }, { k: 'soneium', n: 'Soneium', id: 1868 }, { k: 'abs', n: 'Abstract', id: 2741 }, { k: 'bera', n: 'Berachain', id: 80094 },
  { k: 'bsc', n: 'BSC', id: 56, nodereal: true }, { k: 'sol', n: 'Solana', sol: true },
];
export const isEvm = (a) => /^0x[a-fA-F0-9]{40}$/.test(a || ''); export const isSol = (a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a || '') && !isEvm(a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function getJ(fetchImpl, url, opt = {}) { const r = await fetchImpl(url, { ...opt, signal: AbortSignal.timeout(T.timeoutMs), headers: { accept: 'application/json', 'user-agent': 'lumao/1.0', ...(opt.headers || {}) } }); const tx = await r.text(); if (!r.ok) throw Object.assign(new Error(r.status === 402 || r.status === 401 ? 'needKey' : /Just a moment|cf-chl/i.test(tx) ? 'blocked' : 'HTTP ' + r.status), { code: r.status }); try { return JSON.parse(tx); } catch { throw new Error('format'); } }

/* EVM（Blockscout v2）：钱包送出的交易（filter=from）。第一次往回翻 10 页（500 笔），之后只抓新的（遇到存过的就停）；读到底就知道第一笔交易＝钱包年龄 */
async function evmTx(c, addr, key, fetchImpl, prev = {}) {
  if (!('full' in prev) || !('next' in prev) || prev.fv !== 2) prev = {}; /* 旧格式（没存失败交易的手续费）：当作第一次，完整往回读 */
  const base = key ? `https://api.blockscout.com/${c.id}/api/v2` : c.free ? `${c.free}/api/v2` : null; if (!base) throw new Error('needKey');
  const kq = key ? '&apikey=' + encodeURIComponent(key) : ''; const known = new Set((prev.items || []).map((x) => x.h)); const got = [];
  const page = async (np) => { const q = np ? '&' + new URLSearchParams(Object.entries(np).map(([k, v]) => [k, String(v)])).toString() : ''; const j = await getJ(fetchImpl, `${base}/addresses/${addr}/transactions?filter=from${q}${kq}`); return j; };
  const take = (x) => { if (known.has(x.hash)) return false; known.add(x.hash); const bad = x.status === 'error'; /* Blockscout：status ok／error，pending＝null */ got.push({ h: x.hash, to: x.to?.hash ? String(x.to.hash).toLowerCase() : '', name: x.to?.name || x.to?.metadata?.tags?.[0]?.name || '', m: x.method || '', ts: Date.parse(x.timestamp) || 0, fee: Number(x.fee?.value || 0) / 1e18, ...(bad ? { bad: 1 } : {}) }); return true; }; /* 失败的交易也要扣手续费：存起来算成本，但不算活跃、不勾任务 */
  let next = prev.next ?? null, full = !!prev.full, budget = prev.items?.length ? T.morePages : T.firstPages;
  /* ① 从最新往下：抓到存过的就停 */
  let np = null; for (; budget > 0; budget--) { const j = await page(np); let hit = false; for (const x of j.items || []) if (!take(x)) hit = true; if (!prev.items?.length) { next = j.next_page_params || null; if (!next) full = true; } if (hit || !j.next_page_params) break; np = j.next_page_params; await sleep(T.gapMs); }
  /* ② 还没读完历史：从上次停的地方继续往回补 */
  for (; budget > 0 && !full && next; budget--) { await sleep(T.gapMs); const j = await page(next); for (const x of j.items || []) take(x); next = j.next_page_params || null; if (!next) full = true; }
  const items = [...got, ...(prev.items || [])].sort((a, b) => b.ts - a.ts).slice(0, T.keep);
  let first = full ? items.reduce((a, x) => (x.ts && (!a || x.ts < a) ? x.ts : a), 0) : prev.first || 0;
  if (!full && !first) { try { const root = key ? `https://api.blockscout.com/${c.id}/api?apikey=${encodeURIComponent(key)}&` : `${c.free}/api?`; const f = await getJ(fetchImpl, `${root}module=account&action=txlist&address=${addr}&sort=asc&page=1&offset=1`); const ts = +(f.result?.[0]?.timeStamp || 0) * 1000; if (ts) first = ts; } catch {} } /* 历史太长读不完：另外问一次第一笔（被限流就下次再问） */
  let total = prev.total || 0; try { const ct = await getJ(fetchImpl, `${base}/addresses/${addr}/counters${key ? '?apikey=' + encodeURIComponent(key) : ''}`); total = +ct.transactions_count || total; } catch {}
  return { items, full, next, first, total, fv: 2 };
}
/* BSC（NodeReal nr_getAssetTransfers，category external＝一般交易） */
async function bscTx(addr, key, fetchImpl) {
  if (!key) throw new Error('needKey');
  const j = await getJ(fetchImpl, `https://bsc-mainnet.nodereal.io/v1/${encodeURIComponent(key)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'nr_getAssetTransfers', params: [{ fromAddress: addr, category: ['external'], withMetadata: true, excludeZeroValue: false, pageSize: 50, pageToken: '' }] }) });
  if (j.error) throw new Error(String(j.error.message || 'rpc').slice(0, 60));
  return (j.result?.transfers || []).filter((x) => x.to).map((x) => ({ h: x.hash, to: String(x.to).toLowerCase(), name: '', m: '', ts: (Number(x.blockTimeStamp || x.metadata?.blockTimestamp || 0) * (String(x.blockTimeStamp || '').length > 11 ? 1 : 1000)) || 0 }));
}
/* Solana（公开 RPC）：最近的签名，再解析新的那几笔看呼叫了哪些程式 */
async function solTx(addr, known, fetchImpl, prev = {}) {
  const rpc = (method, params) => getJ(fetchImpl, 'https://api.mainnet-beta.solana.com', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const s = await rpc('getSignaturesForAddress', [addr, { limit: T.solHist }]); const all = (s.result || []).filter((x) => !x.err); const sigs = all.slice(0, T.solSigs);
  const hist = all.map((x) => (x.blockTime || 0) * 1000).filter(Boolean); /* 最近 1000 笔成功交易的时间：算活跃天／周／月 */
  const out = []; let n = 0;
  for (const x of sigs) { const old = known.get(x.signature); if (old) { out.push(...old); continue; } if (n++ >= T.solTx) break; await sleep(T.gapMs);
    try { const t = await rpc('getTransaction', [x.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]); const ins = t.result?.transaction?.message?.instructions || []; const ak = t.result?.transaction?.message?.accountKeys || []; const payer = String(ak[0]?.pubkey || ak[0] || ''); const fee = payer === addr ? Number(t.result?.meta?.fee || 0) / 1e9 : 0; /* 只有这个钱包付手续费时才算它的成本 */
      const progs = [...new Set(ins.map((i) => i.programId).filter((p) => p && !/^(11111111111111111111111111111111|ComputeBudget111111111111111111111111111111|TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA|ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL|MemoSq4gqABAEKm55UcxDF5rCH5KzGv1ZuXnGd8y3iK|Memo1UhkJRfHyvLMcVucJwxXeuD728EuVDDpaSq1fJ1|TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb)$/.test(p)))];
      const ts = (x.blockTime || 0) * 1000; if (!progs.length) out.push({ h: x.signature, to: '', name: '', m: '', ts, fee }); /* 纯转帐：没有程式，但手续费要算 */
      progs.forEach((p, i) => out.push({ h: x.signature, to: p, name: '', m: '', ts, ...(i === 0 ? { fee } : {}) })); } catch {} } /* 同一笔交易呼叫好几个程式：手续费只算一次 */
  let full = (s.result || []).length < T.solHist; let oldest = (s.result || []).slice(-1)[0]?.signature || ''; let first = full ? Math.min(...hist) : 0; let older = 0;
  /* 历史太长：每次往回多读 2 页，直到读到第一笔（算钱包年龄） */
  if (!full) { let before = prev.full ? '' : prev.oldest || oldest; for (let i = 0; i < 2 && before; i++) { await sleep(T.gapMs); const o = await rpc('getSignaturesForAddress', [addr, { limit: T.solHist, before }]); const r = o.result || []; older += r.filter((x) => !x.err).length; if (r.length < T.solHist) { full = true; const ts = r.map((x) => (x.blockTime || 0) * 1000).filter(Boolean); first = ts.length ? Math.min(...ts) : Math.min(...hist); before = ''; break; } before = r.slice(-1)[0]?.signature || ''; } oldest = before; }
  const olderN = (prev.full ? prev.olderN || 0 : (prev.olderN || 0) + older); return { items: out, hist, full, first, oldest, olderN, total: all.length + olderN }; /* 有没有读到底要看原始笔数（含失败的），不是过滤后的 */
}
/* 扫一个钱包：回传每条链的互动纪录或错误码 */
export async function scanWallet(addr, { keys = {}, prev = {}, fetchImpl = fetch } = {}) {
  const res = {};
  if (isEvm(addr)) for (const c of CHAINS.filter((z) => !z.sol)) {
    if (c.nodereal ? !keys.nr : !keys.bs && !c.free) { res[c.k] = { err: 'needKey' }; continue; }
    const pv = prev[c.k]; if (pv && !pv.err && !(pv.items || []).length && !pv.total && Date.now() - (pv.at || 0) < T.idleMs) { res[c.k] = pv; continue; } /* 这条链上没交易：一天才查一次，省金钥额度 */
    try { if (c.nodereal) res[c.k] = { at: Date.now(), items: await bscTx(addr, keys.nr, fetchImpl) }; else res[c.k] = { at: Date.now(), ...(await evmTx(c, addr, keys.bs, fetchImpl, prev[c.k] || {})) }; } catch (e) { res[c.k] = { ...(prev[c.k] || {}), at: Date.now(), err: safeErr(e), items: prev[c.k]?.items || [] }; }
    await sleep(T.gapMs); }
  if (isSol(addr)) { const known = new Map(); for (const x of (prev.sol?.fv === 2 ? prev.sol.items : null) || []) { /* 旧格式没存手续费：重新解析 */ if (!known.has(x.h)) known.set(x.h, []); known.get(x.h).push(x); }
    try { const r = await solTx(addr, known, fetchImpl, prev.sol || {}); const hist = [...new Set([...(r.hist || []), ...(prev.sol?.hist || [])])].sort((a, b) => b - a).slice(0, T.keep); res.sol = { at: Date.now(), fv: 2, items: r.items, hist, full: r.full || !!prev.sol?.full, first: r.first || prev.sol?.first || 0, oldest: r.oldest, olderN: r.olderN, total: Math.max(r.total, hist.length) }; } catch (e) { res.sol = { ...(prev.sol || {}), at: Date.now(), err: safeErr(e), items: prev.sol?.items || [] }; } }
  return res;
}
/* 汇总：每条链＋整个钱包的活跃度（照 zkCodex／CoinStats 看的指标：交易数、活跃天／周／月、互动合约数、手续费、钱包年龄、最后活动） */
const dk = (ts) => new Date(ts).toISOString().slice(0, 10); const wk = (ts) => { const d = new Date(ts); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return dk(d); }; const mk = (ts) => dk(ts).slice(0, 7);
export function summarize(scan = {}) {
  const chains = []; const ctr = new Map(); const D = new Set(), Wk = new Set(), M = new Set(); let tx = 0, first = 0, last = 0, fees = {}, full = true;
  for (const c of CHAINS) { const s = scan[c.k]; if (!s) continue; const all = s.items || []; const it = all.filter((x) => !x.bad && x.to); const ts = c.sol ? (s.hist || it.map((x) => x.ts)) : it.map((x) => x.ts); const ok = ts.filter(Boolean);
    const d = new Set(ok.map(dk)), w = new Set(ok.map(wk)), m = new Set(ok.map(mk)); ok.forEach((x) => { D.add(c.k + dk(x)); Wk.add(wk(x)); M.add(mk(x)); });
    const n = Math.max(s.total || 0, ok.length); const uc = new Set(it.map((x) => x.to)).size; const fee = all.reduce((a, x) => a + (x.fee || 0), 0); const f1 = s.first || (s.full && ok.length ? Math.min(...ok) : 0); const l1 = ok.length ? Math.max(...ok) : 0;
    if (n) { tx += n; if (f1 && (!first || f1 < first)) first = f1; last = Math.max(last, l1); if (fee) fees[c.n] = (fees[c.n] || 0) + fee; if (!s.full && !s.first) full = false; }
    chains.push({ k: c.k, n: c.n, err: s.err || '', tx: n, days: d.size, weeks: w.size, months: m.size, contracts: uc, fee, first: f1, last: l1, capped: !s.full && ok.length >= T.keep });
    for (const x of it) { const id = c.k + ':' + x.to; const o = ctr.get(id) || { chain: c.k, cn: c.n, to: x.to, name: x.name, n: 0, last: 0, methods: new Set() }; o.n++; o.last = Math.max(o.last, x.ts); if (x.m) o.methods.add(x.m); o.name ||= x.name; ctr.set(id, o); } }
  const contracts = [...ctr.values()].map((o) => ({ ...o, methods: [...o.methods].slice(0, 3) })).sort((a, b) => b.last - a.last).slice(0, 30);
  const act = { tx, days: D.size, weeks: Wk.size, months: M.size, contracts: ctr.size, chains: chains.filter((x) => x.tx > 0).length, first, ageDays: first ? Math.floor((Date.now() - first) / 86400e3) : null, last, fees, firstExact: full };
  return { chains, contracts, act };
}
/* 任务有绑合约：这个周期内有互动＝完成 */
export function autoDone(task, scan, periodOf) {
  const b = task.bind; if (!b) return null; const it = scan?.[b.chain]?.items || [];
  const hits = it.filter((x) => x.to === b.to && !x.bad); if (!hits.length) return null;
  const want = periodOf(task.freq, new Date()); const last = hits.reduce((a, x) => Math.max(a, x.ts), 0);
  if (task.freq === 'once') return last >= (task.at || 0) ? '1' : null;
  return periodOf(task.freq, new Date(last)) === want ? want : null;
}

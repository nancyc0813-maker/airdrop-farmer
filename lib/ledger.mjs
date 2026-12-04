// 撸毛帐本：花了多少（手续费＋自己记的支出）、拿到多少（空投），算净赚赔和 ROI。
// 做法同 RektoMeter／Koinly：净盈亏＝空投价值＋其他收入－支出；ROI＝净盈亏÷支出；空投价值用「领到那天的市价」，卖掉的用实际卖出金额。
// 价格：DefiLlama 公开价格 API（免费、不用金钥）。手续费用「交易当天」的原生币价换成美元。
const T = { timeoutMs: 20000, span: 500, curMs: 30 * 60e3, dayMs: 86400e3, back: 4 }; /* 技术用：逾时、每次最多抓几天（API 上限 500）、现价多久更新、找不到当天价格时往前找几天 */
const P = 'https://coins.llama.fi';
/* 每条链用什么币付手续费（CoinGecko 代号）；Polygon 2024-09 从 MATIC 换成 POL，两个都查 */
export const NATIVE = { eth: ['ethereum'], base: ['ethereum'], arb: ['ethereum'], op: ['ethereum'], linea: ['ethereum'], scroll: ['ethereum'], zksync: ['ethereum'], ink: ['ethereum'], uni: ['ethereum'], soneium: ['ethereum'], abs: ['ethereum'], poly: ['polygon-ecosystem-token', 'matic-network'], bera: ['berachain-bera'], bsc: ['binancecoin'], sol: ['solana'] };
export const SYM = { ethereum: 'ETH', 'polygon-ecosystem-token': 'POL', 'matic-network': 'MATIC', 'berachain-bera': 'BERA', binancecoin: 'BNB', solana: 'SOL' };
export const NO_FEE = new Set(['bsc']); /* BSC：NodeReal 文件写 external 交易有 gasPrice／gasUsed（onchain.mjs 已存下来），但还没用真的金钥核对过金额，先维持显示「未计」，不估 */
const day = (ts) => new Date(ts).toISOString().slice(0, 10); /* 价格资料是按 UTC 日期存的，查价格用这个 */
const monL = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }; /* 月份统计用电脑当地时间（台湾 12/1 早上的交易算 12 月） */
async function getJ(fetchImpl, url) { const r = await fetchImpl(url, { signal: AbortSignal.timeout(T.timeoutMs), headers: { accept: 'application/json', 'user-agent': 'lumao/1.0' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }

/* 某天的价格：当天没有就往前找几天 */
export function pxAt(PX, ids, ts) { if (!ts) return null; for (const id of ids) { const d = PX.d?.[id]; if (!d) continue; for (let i = 0; i <= T.back; i++) { const v = d[day(ts - i * T.dayMs)]; if (v != null) return v; } } return null; }

/* 补齐每日价格：need＝{ 代号: 最早要哪天的毫秒 }。已经有的不重抓，只补缺的和最近两天 */
export async function fillDaily(PX, need, { fetchImpl = fetch } = {}) {
  PX.d ||= {}; PX.r ||= {}; let n = 0; const today = Date.now();
  for (const [id, from0] of Object.entries(need)) { const have = PX.r[id] || {}; const from = Math.floor(from0 / T.dayMs) * T.dayMs; const d = (PX.d[id] ||= {});
    let start = have.from && have.from <= from ? Math.max(from, (have.to || from) - 2 * T.dayMs) : from; /* 前面已经有：从上次抓到的最后两天开始补 */
    for (let guard = 0; start < today && guard < 12; guard++) { const span = Math.min(T.span, Math.ceil((today - start) / T.dayMs) + 1);
      const j = await getJ(fetchImpl, `${P}/chart/coingecko:${encodeURIComponent(id)}?start=${Math.floor(start / 1000)}&span=${span}&period=1d`); n++;
      for (const p of j.coins?.[`coingecko:${id}`]?.prices || []) if (p.price != null) d[day(p.timestamp * 1000)] = p.price;
      start += span * T.dayMs; }
    PX.r[id] = { from: Math.min(from, have.from || from), to: today }; }
  return n;
}
/* 现价（空投币＋原生币） */
export async function fillNow(PX, ids, { fetchImpl = fetch, force = false } = {}) {
  PX.now ||= {}; const want = [...new Set(ids)].filter((id) => force || !PX.now[id] || Date.now() - PX.now[id].at > T.curMs); if (!want.length) return 0;
  for (let i = 0; i < want.length; i += 40) { const part = want.slice(i, i + 40); const j = await getJ(fetchImpl, `${P}/prices/current/${part.map((x) => 'coingecko:' + encodeURIComponent(x)).join(',')}`);
    for (const id of part) { const c = j.coins?.['coingecko:' + id]; PX.now[id] = { at: Date.now(), px: c?.price ?? null, sym: c?.symbol || '' }; } }
  return want.length;
}
/* 某一刻的价格（记空投时用：领到那天的市价） */
export async function priceAt(id, ts, { fetchImpl = fetch } = {}) {
  const j = await getJ(fetchImpl, `${P}/prices/historical/${Math.floor(ts / 1000)}/coingecko:${encodeURIComponent(id)}`); const c = j.coins?.['coingecko:' + id]; return c ? { px: c.price, sym: c.symbol || '' } : null;
}

/* 钱包需要哪些币、从哪天开始的价格 */
export function needOf(scans) { const need = {}; for (const sc of scans) for (const [k, ids] of Object.entries(NATIVE)) { if (NO_FEE.has(k)) continue; const s = sc?.[k]; for (const x of s?.items || []) if (x.fee && x.ts) for (const id of ids) need[id] = Math.min(need[id] || Infinity, x.ts); } return need; }

/* 一组交易的手续费：原生币数量＋美元；没有当天价格的笔数另外记 */
function feeSum(items, ids, PX) { let nat = 0, usd = 0, n = 0, miss = 0; for (const x of items) { if (!x.fee) continue; n++; nat += x.fee; const p = pxAt(PX, ids, x.ts); if (p == null) miss++; else usd += x.fee * p; } return { nat, usd, n, miss }; }
/* 同一笔交易在 Solana 会拆成好几列（呼叫好几个程式），手续费只记在第一列，所以这里不用去重 */

/* 一个钱包的 gas：各链、各月 */
export function walletGas(scan, PX) {
  const chains = []; const month = {}; let usd = 0, miss = 0;
  for (const [k, ids] of Object.entries(NATIVE)) { const s = scan?.[k]; if (!s || !(s.items || []).length) continue;
    if (NO_FEE.has(k)) { chains.push({ k, noFee: 1, n: s.items.length }); continue; }
    const f = feeSum(s.items, ids, PX); if (!f.n) continue; usd += f.usd; miss += f.miss;
    for (const x of s.items) if (x.fee) { const p = pxAt(PX, ids, x.ts); if (p != null) { const m = monL(x.ts); month[m] = (month[m] || 0) + x.fee * p; } }
    const sym = SYM[ids[0]]; chains.push({ k, sym, nat: f.nat, usd: f.usd, n: f.n, miss: f.miss, full: k === 'sol' ? false : !!s.full, bad: s.items.filter((x) => x.bad).length }); }
  return { usd, miss, chains, month };
}

/* 一个项目的 gas：这个项目选用的钱包 × 任务绑定的合约，打到这些合约的交易才算（没绑合约就不硬分） */
export function projectGas(it, scanOf, PX) {
  const B = {}; for (const t of it.tasks || []) if (t.bind) (B[t.bind.chain] ||= new Set()).add(String(t.bind.to).toLowerCase());
  const ch = Object.keys(B); let usd = 0, n = 0, miss = 0, noFee = 0;
  for (const wid of it.wallets || []) { const sc = scanOf(wid); if (!sc) continue;
    for (const k of ch) { const s = sc[k]; if (!s) continue; const hit = (s.items || []).filter((x) => B[k].has(String(x.to).toLowerCase())); if (!hit.length) continue;
      if (NO_FEE.has(k)) { noFee += hit.length; continue; } const f = feeSum(hit, NATIVE[k] || [], PX); usd += f.usd; n += f.n; miss += f.miss; } }
  return { usd, n, miss, noFee, bound: ch.length };
}

/* 一个项目的帐本 */
export function projectLedger(it, scanOf, PX) {
  const L = it.led || {}; const gas = projectGas(it, scanOf, PX);
  const costs = (L.cost || []).map((c) => ({ ...c })); const spent = costs.reduce((a, c) => a + (+c.usd || 0), 0);
  const got = (L.got || []).map((g) => { const now = g.coin ? PX.now?.[g.coin]?.px ?? null : null; const at = g.usdAt != null ? +g.usdAt : null;
    const valNow = now != null && g.amt ? now * g.amt : null; const val = g.sold != null ? +g.sold : valNow ?? at; return { ...g, pxNow: now, valNow, val }; });
  const realized = got.filter((g) => g.sold != null).reduce((a, g) => a + (+g.sold || 0), 0);
  const unreal = got.filter((g) => g.sold == null).reduce((a, g) => a + (g.val || 0), 0);
  const atRecv = got.reduce((a, g) => a + (g.usdAt != null ? +g.usdAt : 0), 0);
  const cost = gas.usd + spent; const income = realized + unreal; const net = income - cost;
  const roi = cost > 0 ? (net / cost) * 100 : null; const hours = +L.hours || 0;
  return { gas, costs, spent, got, realized, unreal, atRecv, cost, income, net, roi, hours, perHour: hours > 0 ? net / hours : null };
}

/* 总帐：所有撸毛钱包的全部 gas（不只绑了合约的）＋所有自己记的支出 vs 所有空投 */
export function totalLedger(items, wallets, PX) {
  let gas = 0, miss = 0, spent = 0, realized = 0, unreal = 0, hours = 0, noFee = 0; const month = {};
  for (const w of wallets) { const g = w.gas; if (!g) continue; gas += g.usd; miss += g.miss; for (const c of g.chains) if (c.noFee) noFee += c.n; for (const [m, v] of Object.entries(g.month)) month[m] = (month[m] || 0) + v; }
  for (const L of items) { spent += L.spent; realized += L.realized; unreal += L.unreal; hours += L.hours; for (const c of L.costs) { if (!c.ts || !c.usd) continue; const m = monL(c.ts); month[m] = (month[m] || 0) + +c.usd; } }
  const cost = gas + spent, income = realized + unreal, net = income - cost;
  return { gas, miss, noFee, spent, realized, unreal, cost, income, net, roi: cost > 0 ? (net / cost) * 100 : null, hours, perHour: hours > 0 ? net / hours : null, month };
}

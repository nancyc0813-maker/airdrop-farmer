// DefiLlama「无币协议」：还没发币、有人在用（有 TVL）的协议＝可能空投。照 DefiLlama 空投页／DappRadar 的做法：
//  - 同一个母项目底下的子协议合并算（例如 Polymarket International＋Polymarket US）
//  - 母项目任何一个子协议有代币＝不算无币
//  - 评分照 DappRadar 公开的权重：50% 规模（TVL 取对数）＋30% 资历（上线时间，最多算 2 年）＋20% 近 7 天 TVL 动能
//  - 交易所／跨链桥／稳定币包装／发行商自家产品不是撸空投的对象，不列
const T = { keep: 150, timeoutMs: 60000 }; /* 技术用：保留前几名、逾时 */
const NOFARM = /^(CEX|Bridge|Canonical Bridge|Cross Chain Bridge|Stablecoin Wrapper|Chain|Wallets?)$/i; /* 交易所、跨链桥、稳定币包装、公链本身：不是撸空投的对象 */
const ISSUER = /^(binance|coinbase|kraken|okx|bybit|bitget|gate|htx|kucoin|crypto\.com|circle|tether|usdt0|paxos|robinhood)\b/i; /* 交易所或发行商自己的产品，不会空投 */
const clamp = (x) => Math.max(0, Math.min(1, x));
const titleOf = (slug) => String(slug || '').replace(/^parent#/, '').split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
export function farmScore({ tvl, ageDays, chg7d }) {
  const size = clamp((Math.log10(Math.max(1, tvl)) - 5) / 5); /* $10 万 → 0，$100 亿 → 1 */
  const age = clamp((ageDays || 0) / 730); const mom = chg7d == null ? 0.5 : clamp((chg7d + 20) / 40); /* 7 天 −20%～+20% 对到 0～1 */
  return Math.round(100 * (0.5 * size + 0.3 * age + 0.2 * mom));
}
export function buildTokenless(L) {
  const G = new Map();
  for (const p of Array.isArray(L) ? L : []) {
    const k = p.parentProtocol || 'p:' + (p.slug || p.name); let g = G.get(k);
    if (!g) { g = { key: k, name: p.parentProtocol ? titleOf(p.parentProtocol) : String(p.name || '').slice(0, 50), slug: p.parentProtocol ? String(p.parentProtocol).replace(/^parent#/, '') : p.slug, tvl: 0, w7: 0, listedAt: Infinity, token: false, cats: new Set(), chains: new Set(), site: '', x: '', img: '' }; G.set(k, g); }
    if ((p.symbol && p.symbol !== '-') || p.gecko_id) g.token = true;
    const tvl = Math.max(0, p.tvl || 0); g.tvl += tvl; if (p.change_7d != null && isFinite(p.change_7d)) g.w7 += tvl * p.change_7d;
    if (p.listedAt) g.listedAt = Math.min(g.listedAt, p.listedAt); if (p.category) g.cats.add(p.category); for (const c of p.chains || []) g.chains.add(c);
    if (!g.site && /^https:\/\//.test(p.url || '')) g.site = p.url; if (!g.x && p.twitter) g.x = String(p.twitter).toLowerCase(); if (!g.img && /^https:\/\//.test(p.logo || '')) g.img = p.logo;
  }
  const now = Date.now() / 1000; const out = [];
  for (const g of G.values()) { if (g.token || g.tvl < 1 || [...g.cats].every((c) => NOFARM.test(c)) || ISSUER.test(g.name)) continue;
    const chg7d = g.tvl ? g.w7 / g.tvl : null; const ageDays = isFinite(g.listedAt) ? Math.round((now - g.listedAt) / 86400) : null;
    out.push({ name: g.name, url: `https://defillama.com/protocol/${g.slug || ''}`, site: g.site, x: g.x, img: g.img, tvl: Math.round(g.tvl), chg7d: chg7d == null ? null : Math.round(chg7d * 10) / 10, ageDays, cat: [...g.cats].slice(0, 2).join(' / '), chains: [...g.chains].slice(0, 6), fs: farmScore({ tvl: g.tvl, ageDays, chg7d }) }); }
  out.sort((a, b) => b.fs - a.fs || b.tvl - a.tvl); return out.slice(0, T.keep);
}
/* DefiLlama 的协议名（不是链名）：来源网站有时把「项目建在哪个协议上」写进链栏（例 Chain: Morpho），合并时用这份名单剔掉 */
export function notChains(L) { const ch = new Set(), nm = new Set();
  for (const p of Array.isArray(L) ? L : []) { for (const c of p.chains || []) { const x = String(c).toLowerCase(); ch.add(x); ch.add(x.replace(/\s+(l1|l2|evm|zkevm|mainnet|network|chain|blockchain|rollup)$/, '')); ch.add(x.replace(/chain$/, '')); ch.add(x.split(/\s+/)[0]); }
    for (const n of [p.name, p.parentProtocol && titleOf(p.parentProtocol)]) if (n) { const x = String(n).toLowerCase(); nm.add(x); const w = x.split(/\s+/); if (w.length > 1 && w[0].length >= 3) nm.add(w[0]); } } /* 「Sky Lending」也算「Sky」 */
  return [...nm].filter((n) => !ch.has(n) && n.length < 40); }
export async function fetchLlama({ fetchImpl = fetch } = {}) {
  const r = await fetchImpl('https://api.llama.fi/protocols', { signal: AbortSignal.timeout(T.timeoutMs) }); if (!r.ok) return { list: [], why: 'HTTP ' + r.status };
  const L = await r.json(); if (!Array.isArray(L)) return { list: [], why: 'format' }; return { list: buildTokenless(L), nc: notChains(L) };
}

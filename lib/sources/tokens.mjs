// 查「这个项目是不是早就发币了」（公开 API，不用金钥）
// 做法跟 CoinGecko／DefiLlama 本身的资料对：
//  1) DefiLlama 协议清单：用项目官方 X 帐号对到协议，看它有没有代币代号（子协议不算，例如 Kinetiq 底下的桥不算 Elysium 的币）
//  2) CoinGecko：名字一样的币，再打开币页核对「官方 X 帐号」要一致，而且要真的有价格（只预先上架、还没交易的不算发币）
const N = (s) => String(s || '').toLowerCase().replace(/\b(protocol|network|finance|labs?|official|xyz|io|app|exchange|fi|dex|ai|chain|foundation|token|the)\b/g, '').replace(/[^a-z0-9]/g, '');
const STABLE = /^(usd|usdc|usdt|dai|frax|eur|hrusd|\w*usd\w?)$/i;
const T = { dbMs: 24 * 3600e3, verMs: 7 * 86400e3, gapMs: 4000, timeoutMs: 60000, minMc: 1e6, minVol: 5e4 }; /* 技术用：清单一天更新一次、币页核对结果留 7 天、每次查币页间隔（CoinGecko 免费额度） */
export const tokenKey = N;

/* 下载两份清单，压成小索引存起来 */
export async function fetchTokenDb({ fetchImpl = fetch } = {}) {
  const get = async (u) => { const r = await fetchImpl(u, { signal: AbortSignal.timeout(T.timeoutMs), headers: { accept: 'application/json' } }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const ll = {}; const L = await get('https://api.llama.fi/protocols');
  for (const p of Array.isArray(L) ? L : []) { if (!p.twitter || p.parentProtocol || !p.symbol || p.symbol === '-' || STABLE.test(p.symbol)) continue; ll[p.twitter.toLowerCase()] = { n: p.name, s: p.symbol, g: p.gecko_id || null }; }
  const cg = {}; const C = await get('https://api.coingecko.com/api/v3/coins/list');
  for (const c of Array.isArray(C) ? C : []) { const k = N(c.name); if (k.length < 3) continue; (cg[k] ||= []).push(c.id); }
  return { at: Date.now(), ll, cg };
}

/* 项目自己的 X 帐号：名字对得上的那个；页面只放一个帐号才直接用 */
export function ownX(name, xs = []) { const nn = N(name); if (!nn) return null; return xs.find((x) => { const k = N(x); return k && (k.includes(nn) || nn.includes(k)); }) || (xs.length === 1 ? xs[0] : null); }

/* 该去 CoinGecko 核对的币（名字一样、还没核对过或过期了） */
export function needVerify(items, db, ver) { const out = []; const pr = (o) => (o.status === 'claim' ? 0 : o.confirmed ? 1 : 2); for (const o of [...items].sort((a, b) => pr(a) - pr(b))) { const hit = o.x ? db.ll[o.x] : null; if (!o.x && (db.cg[N(o.name)] || []).length !== 1) continue; /* 没有 X 帐号：只核对「CoinGecko 上只有一个同名币」的 */ const ids = cands(o, db, hit).slice(0, 5); /* 以前 DefiLlama 没写 CoinGecko 编号就跳过，结果 Montra 这种早就在交易的漏掉 */ for (const id of ids) { const v = ver[id]; if (!v || Date.now() - v.at > T.verMs || (v.px != null && !v.listed && Date.now() - v.at > 3600e3)) out.push(id); /* 上线日没查到（被限流或旧格式）：一小时后重查 */ } } return [...new Set(out)]; }

export async function verifyCoin(id, { fetchImpl = fetch } = {}) {
  const r = await fetchImpl(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false`, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
  if (r.status === 429) throw Object.assign(new Error('rate'), { rate: true }); if (!r.ok) return { at: Date.now(), tw: '', px: null };
  const j = await r.json(); const md = j.market_data || {}; let listed = '';
  const tw = String(j.links?.twitter_screen_name || '').toLowerCase(); const px = md.current_price?.usd ?? null;
  /* 真的有在交易的币，再查第一天有价格的日期＝上线（发币）日，用来算「开放领取多久」 */
  if (px != null) { await new Promise((ok) => setTimeout(ok, T.gapMs)); try { const c = await fetchImpl(`https://api.coingecko.com/api/v3/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=365`, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } }); if (c.ok) { const k = await c.json(); const t0 = k.prices?.[0]?.[0]; if (t0) listed = t0 - (Date.now() - 365 * 86400e3) < 3 * 86400e3 ? 'old' : new Date(t0).toISOString().slice(0, 10); /* 免费版只给近 365 天：第一笔价格在一年内＝上线日；否则＝上线超过一年（old） */ } } catch {} }
  return { at: Date.now(), tw, px, mc: md.market_cap?.usd || null, vol: md.total_volume?.usd || null, sym: String(j.symbol || '').toUpperCase(), home: String((j.links?.homepage || []).find(Boolean) || ''), listed };
}
export const TOK = T;
const cands = (o, db, hit) => [...new Set([...(hit?.g ? [hit.g] : []), ...(db.cg[N(o.name)] || []), ...(db.sq?.[N(o.name)]?.ids || [])])];
/* CoinGecko 搜寻：名字不完全一样的也找得到（例：Semantic → Semantic Layer、Hyperbot），之后一样要官方 X 帐号对得上才算 */
export async function searchCoin(name, { fetchImpl = fetch } = {}) {
  const r = await fetchImpl(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(name)}`, { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
  if (r.status === 429) throw Object.assign(new Error('rate'), { rate: true }); if (!r.ok) return { at: Date.now(), ids: [] };
  const j = await r.json(); const k = N(name); const ids = (j.coins || []).filter((c) => { const n = N(c.name); return n && k && (n === k || n.startsWith(k) || k.startsWith(n)); }).slice(0, 3).map((c) => c.id); return { at: Date.now(), ids };
}
export function needSearch(items, db, n = 10) { const out = []; for (const o of items) { if (out.length >= n) break; const k = N(o.name); if (!k || k.length < 3 || !o.x) continue; if ((db.cg[k] || []).length) continue; const q = db.sq?.[k]; if (q && Date.now() - q.at < 14 * 86400e3) continue; out.push(o.name); } return out; }

/* 判断：有真的在交易、官方帐号对得上的币＝已发币 */
export function tokenOf(o, db, ver) {
  if (!db) return null; const hit = o.x ? db.ll[o.x] : null;
  const host = (u) => String(u || '').replace(/^https?:\/\/(www\.|app\.)?/, '').split('/')[0].toLowerCase(); const site = host(o.links?.site);
  const sqIds = new Set(db.sq?.[N(o.name)]?.ids || []); const notYet = /\b(?:plans?\s+to\s+launch|will\s+launch|has\s+not\s+(?:yet\s+)?launched|not\s+yet\s+launched|yet\s+to\s+launch)\b[^.]{0,40}\btoken|\btoken\b[^.]{0,40}\b(?:has\s+not\s+(?:yet\s+)?launched|not\s+yet\s+launched|is\s+not\s+live)\b/i.test(o.desc || '');
  for (const id of cands(o, db, hit)) { const v = ver[id]; if (!v || v.px == null) continue;
    const big = !sqIds.has(id) && (v.mc || 0) >= 2e7 && (db.cg[N(o.name)] || []).length === 1 && (db.cg[N(o.name)] || [])[0] === id; /* 名字完全一样、CoinGecko 上只有这一个同名币、市值 2000 万美元以上＝就是这个品牌的币（例：PancakeSwap 活动页挂的是别的 X 帐号，但 CAKE 早就在交易） */
    const same = (v.tw && v.tw === o.x) || id === hit?.g || (site && v.home && host(v.home).split('.').slice(-2).join('.') === site.split('.').slice(-2).join('.')) || big; /* 官方 X 帐号或官网网域对得上 */
    const official = (v.tw && v.tw === o.x) || id === hit?.g; /* CoinGecko 登记的官方 X 帐号跟项目一样＝这就是它自己的币，有价格就代表已经 TGE（例：CyberKongz $KONG、AITV），交易量小也算 */
    const liquid = (official && ((v.vol || 0) >= 1e3 || (v.mc || 0) >= 1e5)) || (v.mc || 0) >= T.minMc || (v.vol || 0) >= T.minVol; /* 官方币：一天有 1000 美元交易量或市值 10 万以上就算已上线；零交易量的（例：isometric 的 pump.fun 同名币）不算 */
    if (notYet && !big) continue; /* 文章写「代币还没上线／计划上线」 */
    if (sqIds.has(id) && !official) continue; /* 用搜寻找到的（名字不完全一样），一定要官方 X 帐号对得上才算 */
    const named = new Set((String(o.desc || '').match(/\$[A-Z][A-Z0-9]{1,9}\b/g) || []).map((x) => x.slice(1))); if (named.size && v.sym && !named.has(v.sym)) continue; /* 文章写的是另一个代号（例：HawkFi 写要空投 $HFI，CoinGecko 上的是旧币 HAWK）＝新币还没发，不算 */
    if (same && liquid) return { sym: v.sym || hit?.s || '', mc: v.mc || null, src: 'CoinGecko', id, listed: v.listed || '' }; }
  /* 只有 DefiLlama 写了代号、CoinGecko 对不到真的价格＝不算（常是还没上线就先填代号） */
  return null;
}

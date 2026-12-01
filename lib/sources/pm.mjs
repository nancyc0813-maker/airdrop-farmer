import { safeErr } from '../safeerr.mjs';
// Polymarket 预测市场：还没发币项目的「什么时候发币」「发币隔天估值」「空投什么时候发」机率。
// 官方公开资料接口，不用金钥、不用登入（docs.polymarket.com：All market data is available through public REST endpoints）。
const API = 'https://gamma-api.polymarket.com/events';
const TAGS = ['token-launch', 'pre-market', 'airdrops'];
const T = { pageSize: 50, maxPages: 4, timeoutMs: 30000, gapMs: 400 }; /* 技术用：每个分类最多翻几页、逾时、间隔 */
const MON = { january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11 };
export function parseDate(s) { const m = String(s || '').trim().match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/); if (!m || MON[m[1].toLowerCase()] == null) return null; return Date.UTC(+m[3], MON[m[1].toLowerCase()], +m[2], 23, 59); }
export function parseMoney(s) { const m = String(s || '').replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*([KMB])?/i); if (!m) return null; return +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1); }
const yes = (m) => { try { const p = JSON.parse(m.outcomePrices || '[]'); const v = +p[0]; return Number.isFinite(v) ? Math.round(v * 100) : null; } catch { return null; } };
export function classify(title) {
  const t = String(title || '').trim(); let m;
  if ((m = t.match(/^Will\s+(.+?)\s+launch\s+a\s+token\s+by\b/i))) return { kind: 'launch', name: m[1] };
  if ((m = t.match(/^(.+?)\s+FDV\s+above\b.*after\s+launch/i))) return { kind: 'fdv', name: m[1] };
  if ((m = t.match(/^(.+?)\s+airdrop\s+by\b/i))) return { kind: 'drop', name: m[1] };
  return null;
}
/* 把一个事件整理成摘要：发币／空投＝「到哪天前」的机率；估值＝过半机率能到的最高估值 */
export function summarize(ev, now = Date.now()) {
  const c = classify(ev.title); if (!c) return null;
  const ms = (ev.markets || []).filter((m) => !m.closed && m.active !== false).map((m) => ({ label: String(m.groupItemTitle || '').trim(), p: yes(m) })).filter((x) => x.p != null);
  if (!ms.length) return null;
  const base = { kind: c.kind, name: c.name.replace(/\s+/g, ' ').trim(), url: ev.slug ? `https://polymarket.com/event/${ev.slug}` : '', vol: Math.round(+ev.volume || 0) };
  if (c.kind === 'fdv') { const L = ms.map((x) => ({ v: parseMoney(x.label), p: x.p })).filter((x) => x.v).sort((a, b) => a.v - b.v); if (!L.length) return null; const ok = L.filter((x) => x.p >= 50); const pick = ok.length ? ok[ok.length - 1] : L[0]; return { ...base, fdv: pick.v, p: pick.p, steps: L }; }
  const L = ms.map((x) => ({ at: parseDate(x.label), p: x.p })).filter((x) => x.at && x.at >= now).sort((a, b) => a.at - b.at); if (!L.length) return null;
  const near = L.find((x) => x.at >= now + 30 * 86400e3) || L[L.length - 1]; const far = L[L.length - 1]; /* 卡片显示「至少一个月后」的第一个截止日，避免只显示快到期、几乎 0% 的盘口；完整阶梯在详情里 */
  return { ...base, by: near.at, p: near.p, byMax: far.at, pMax: far.p, steps: L };
}
export async function fetchPm({ fetchImpl = fetch, now = Date.now() } = {}) {
  const seen = new Set(); const out = []; let why = '';
  for (const tag of TAGS) for (let pg = 0; pg < T.maxPages; pg++) {
    const url = `${API}?tag_slug=${tag}&active=true&closed=false&limit=${T.pageSize}&offset=${pg * T.pageSize}`;
    let r; try { r = await fetchImpl(url, { headers: { accept: 'application/json', 'accept-encoding': 'gzip' }, signal: AbortSignal.timeout(T.timeoutMs) }); } catch (e) { why = 'offline: ' + safeErr(e); break; }
    if (!r.ok) { why = 'HTTP ' + r.status; break; }
    let a; try { a = await r.json(); } catch { why = 'format'; break; } if (!Array.isArray(a)) { why = 'format'; break; }
    for (const ev of a) { if (!ev?.id || seen.has(ev.id)) continue; seen.add(ev.id); const s = summarize(ev, now); if (s) out.push(s); }
    if (a.length < T.pageSize) break; await new Promise((ok) => setTimeout(ok, T.gapMs));
  }
  /* 同一个项目合并：launch／drop／fdv 各留成交量最大的那个盘口 */
  const by = new Map(); for (const x of out) { const k = x.name.toLowerCase(); const o = by.get(k) || { name: x.name }; if (!o[x.kind] || x.vol > o[x.kind].vol) o[x.kind] = x; by.set(k, o); }
  return { list: [...by.values()], why: out.length ? '' : why || 'empty' };
}

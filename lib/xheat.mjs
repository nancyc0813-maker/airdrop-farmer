// X（推特）热度：用使用者自己的 X 资料金钥（GetXAPI 或 TwitterAPI.io），
// 抓每个还能撸的项目「最近 24 小时别人提到它的推文」，算讨论数、互动数、大号（1 万粉以上）数量。
// 只抓「@官方帐号」或「贴官网网址」的推文，避免同名单字（June、Relay…）误抓；官方自己发的不算。
import { safeErr } from './safeerr.mjs';

export const PROV = {
  getxapi: { url: 'https://api.getxapi.com/twitter/tweet/advanced_search', q: 'q', type: 'product', auth: (k) => ({ Authorization: 'Bearer ' + k }) },
  twitterapi: { url: 'https://api.twitterapi.io/twitter/tweet/advanced_search', q: 'query', type: 'queryType', auth: (k) => ({ 'X-API-Key': k }) },
};
const handleOk = (x) => /^[A-Za-z0-9_]{1,15}$/.test(x || '');
const lg = (v, lo, hi) => Math.max(0, Math.min(1, (Math.log10(Math.max(1, v)) - lo) / (hi - lo)));

export function queryOf(o, now = Date.now(), prov = 'getxapi') {
  const x = handleOk(o.x) ? o.x : ''; let dom = ''; try { dom = new URL(o.links?.site || '').hostname.replace(/^www\./, ''); } catch {}
  if (/airdrops\.io$|twitter\.com$|x\.com$|t\.me$|discord|medium\.com$|gitbook|notion|linktr/i.test(dom)) dom = '';
  const parts = [x && '@' + x, dom && 'url:' + dom].filter(Boolean); if (!parts.length) return '';
  const since = prov === 'twitterapi' ? 'since_time:' + Math.floor((now - 864e5) / 1000) : 'since:' + new Date(now - 864e5).toISOString().slice(0, 10); /* TwitterAPI.io 文件写明要用 since_time（不支援 since:） */
  return `(${parts.join(' OR ')})${x ? ' -from:' + x : ''} -filter:retweets ${since}`;
}

export function scoreOf(m) { return Math.round(100 * (0.45 * lg(m.n, 0, 1.78) + 0.35 * lg(m.eng + 1, 1, 4) + 0.2 * lg(m.kol + 1, 0, 1))); }

async function page(p, key, q, cursor, fetchImpl) {
  const u = new URL(p.url); u.searchParams.set(p.q, q); u.searchParams.set(p.type, 'Latest'); if (cursor) u.searchParams.set('cursor', cursor);
  const r = await fetchImpl(u, { headers: { accept: 'application/json', ...p.auth(key) }, signal: AbortSignal.timeout(20e3) });
  if (r.status === 401 || r.status === 403) throw new Error('badKey'); if (r.status === 402) throw new Error('noCredit'); if (r.status === 429) throw new Error('rate'); if (r.status === 400) throw new Error('badQuery'); if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(); return { tweets: Array.isArray(j.tweets) ? j.tweets : [], next: j.has_more ?? j.has_next_page ? (j.next_cursor || '') : '' };
}

// 一个项目：最多 3 页（约 60 则），只算 24 小时内的
export async function heatOf(o, { prov, key, fetchImpl = fetch, now = Date.now(), maxPages = 3 }) {
  const p = PROV[prov]; const q = queryOf(o, now, prov); if (!p || !q) return null;
  const cut = now - 864e5; const seen = new Set(); const au = new Map(); let eng = 0, n = 0, calls = 0, more = false, top = null; let cursor = '';
  for (let i = 0; i < maxPages; i++) {
    const r = await page(p, key, q, cursor, fetchImpl); calls++;
    let old = false;
    for (const tw of r.tweets) { const id = tw.id || tw.url; if (!id || seen.has(id)) continue; seen.add(id); const t = Date.parse(tw.createdAt || tw.created_at || ''); if (t && t < cut) { old = true; continue; }
      n++; const e = (+tw.likeCount || 0) + 2 * (+tw.retweetCount || 0) + (+tw.replyCount || 0) + 2 * (+tw.quoteCount || 0); eng += e; const a = tw.author || {}; const un = String(a.userName || a.screen_name || '').toLowerCase(); if (un) au.set(un, Math.max(au.get(un) || 0, +a.followers || +a.followers_count || 0));
      if (!top || e > top.e) top = { e, u: a.userName && tw.id ? `https://x.com/${a.userName}/status/${tw.id}` : (tw.url || ''), by: a.userName || '' }; }
    if (!r.next || old) break; cursor = r.next; if (i === maxPages - 1) more = true;
  }
  const kol = [...au.values()].filter((f) => f >= 1e4).length; const m = { n, more, eng, au: au.size, kol, top: top && top.u ? { u: top.u, by: top.by } : null, calls }; m.s = scoreOf(m); return m;
}

// 整批：照分数挑前 N 个还能撸、有官方帐号或官网的项目，一个一个抓（中间停一下，不打爆对方）
export async function runHeat({ list, prov, key, n = 100, prev = {}, fetchImpl = fetch, gapMs = 1200, log = () => {}, stop = () => false }) {
  const pick = list.filter((o) => !o.post && !o.ended && queryOf(o)).sort((a, b) => (b.sc?.s || 0) - (a.sc?.s || 0)).slice(0, Math.max(10, Math.min(300, n)));
  const items = {}; let calls = 0, fail = 0, err = '';
  for (const o of pick) {
    if (stop()) break;
    for (let tr = 0; tr < 2; tr++) { try { const m = await heatOf(o, { prov, key, fetchImpl }); if (m) { calls += m.calls; delete m.calls; m.prev = prev[o.key]?.n ?? null; items[o.key] = m; } break; }
      catch (e) { err = safeErr(e); if (err === 'rate' && tr === 0) { await new Promise((r) => setTimeout(r, gapMs ? 15e3 : 0)); continue; } fail++; break; } } /* 限流：等 15 秒重试一次 */
    if (['badKey', 'noCredit', 'badQuery'].includes(err) && fail) break; /* 金钥无效／额度用完／查询格式被拒：整轮停下，不要白花钱 */ if (fail >= 5 && !Object.keys(items).length) break; /* 前 5 个都失败也停 */
    if (gapMs) await new Promise((r) => setTimeout(r, gapMs));
  }
  const done = Object.keys(items).length; if (done) err = fail ? err : ''; log({ n: done, calls, fail, err }); return { at: Date.now(), prov, items, calls, err, full: done >= pick.length * 0.8 };
}

// 24 小时变化：每个项目留最近 2 天每一轮的讨论数（h＝[[时间, 讨论数, 有没有碰到抓取上限], …]）；d24＝这一轮 − 大约 24 小时前那一轮（20～30 小时前最接近 24 小时的那一轮）。
// 没有那么久以前的纪录（刚开始用、或中间停过）＝d24 null，画面显示「—」，不拿 12 小时前的数字冒充 24 小时变化。
export const H24 = { keepMs: 48 * 3600e3, minMs: 20 * 3600e3, maxMs: 30 * 3600e3 };
export function d24Of(h, at) { let best = null; for (const x of h || []) { const age = at - x[0]; if (age < H24.minMs || age > H24.maxMs) continue; if (!best || Math.abs(age - 864e5) < Math.abs(at - best[0] - 864e5)) best = x; } const cur = (h || []).find(([t]) => t === at); if (!best || !cur || best[2] || cur[2]) return null; /* 任一轮碰到抓取上限（画面标「+」）：实际笔数不知道，相减没意义，不显示 */ return cur[1] - best[1]; }
export function withHist(items = {}, prev = {}, at = Date.now(), prevAt = 0) {
  const out = {};
  for (const [k, m] of Object.entries(items)) { const p = prev[k]; let h = Array.isArray(p?.h) ? p.h.filter((x) => Array.isArray(x) && x.length >= 2) : p && prevAt && Number.isFinite(+p.n) ? [[prevAt, +p.n, p.more ? 1 : 0]] : []; /* 旧资料没有 h：用上一轮的时间＋讨论数当第一笔 */
    h = [...h.filter(([t]) => t !== at && at - t <= H24.keepMs), [at, m.n, m.more ? 1 : 0]].sort((a, b) => a[0] - b[0]); out[k] = { ...m, h, d24: d24Of(h, at) }; }
  return out;
}


import { safeErr } from '../safeerr.mjs';
// 投资方追踪：顶级投资方（预设 YZi Labs）最新投资的项目。只读 DropsTab 公开的投资方页面，不用金钥。
// 还没发币的新投资项目＝潜在空投；这类项目常常比空投网站收录早好几个月出现（例如 Primus Labs、TermiX）。
import { payloadOf, objAt } from './dropstab.mjs';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const T = { pages: 5, gapMs: 800, timeoutMs: 30000, maxDays: 540 }; /* 技术用：每个投资方最多翻几页（一页 20 笔，最新的在前）、间隔、逾时、只看多久以内的投资 */
export const VC_DEFAULT = ['binance-labs', 'multicoin-capital', 'coinbase-ventures', 'dwf-labs', 'polychain-capital', 'lightspeed-venture-partners']; /* 预设追踪的顶级投资方（DropsTab 代号）：YZi Labs（前 Binance Labs）＋ Multicoin／Coinbase Ventures／DWF Labs／Polychain／Lightspeed；用户可在设定自订 */
export const vcSlugs = (txt) => { const a = String(txt || '').split(/[,，、\s]+/).map((s) => s.trim().toLowerCase().replace(/^https?:\/\/dropstab\.com\/investors\//, '').replace(/[/?#].*$/, '')).filter((s) => /^[a-z0-9-]{2,60}$/.test(s)); return a.length ? [...new Set(a)].slice(0, 10) : VC_DEFAULT; };
export function parseVc(html) {
  const s = payloadOf(html); const out = []; const names = {}; const tp = s.match(/"totalPages":(\d+)/);
  for (const m of s.matchAll(/\{"name":"(?:[^"\\]|\\.)*","slug":"[^"]*","rank":[^,]*,"symbol":"(?:[^"\\]|\\.)*","image":"(?:[^"\\]|\\.)*","fundsRaised"/g)) {
    const raw = objAt(s, m.index); if (!raw) continue; let a; try { a = JSON.parse(raw); } catch { continue; }
    const name = String(a.name || '').replace(/\s*\((?:pre-?market|ico|ido|presale)\)\s*$/i, '').trim(); if (!name || !a.slug || !a.announceDate) continue;
    for (const v of a.ventureCapitals || []) if (v?.slug && v.name) names[v.slug] = v.name;
    const vcs = (a.ventureCapitals || a.investors || []).map((v) => (typeof v === 'string' ? v : v?.name)).filter(Boolean);
    out.push({ src: 'vc', id: 'vc:' + a.slug, name, slug: a.slug, symbol: String(a.symbol || '').trim(), raised: +a.fundsRaised || null, stage: a.stage || '', date: +a.announceDate, cat: a.category || '',
      cid: +a.currencyId || 0, investors: vcs, lead: (a.leadInvestors || []).map((v) => (typeof v === 'string' ? v : v?.name)).filter(Boolean), url: `https://dropstab.com/coins/${a.slug}`, img: /^https:\/\//.test(a.image || '') ? a.image : '' });
  }
  /* 投资组合清单（含没公布日期的投资，例如 TermiX）：只取还没发币的 */
  const pf = []; const pi = s.indexOf('"portfolioProjects":['); if (pi >= 0) { const st = s.indexOf('[', pi); let d = 0, k = st; for (; k < s.length; k++) { if (s[k] === '[') d++; else if (s[k] === ']') { d--; if (!d) break; } } try { for (const x of JSON.parse(s.slice(st, k + 1))) if (x?.slug && x.name && !String(x.symbol || '').trim()) pf.push({ name: String(x.name).trim(), slug: x.slug, cid: +x.currencyId || 0, img: /^https:\/\//.test(x.image || '') ? x.image : '' }); } catch {} }
  return { list: out, pages: tp ? +tp[1] : null, pf, names };
}
export async function fetchVc({ slugs = VC_DEFAULT, fetchImpl = fetch, pages = T.pages, now = Date.now() } = {}) {
  const by = new Map(); const diag = []; const pf0 = {}; const cut = now - T.maxDays * 86400e3;
  for (const inv of slugs) { let n = 0;
    for (let p = 1; p <= pages; p++) {
      const url = `https://dropstab.com/investors/${inv}` + (p > 1 ? `?p=${p}` : '');
      let r; try { r = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(T.timeoutMs) }); } catch (e) { diag.push({ inv, p, why: 'offline: ' + safeErr(e) }); break; }
      if (!r.ok) { diag.push({ inv, p, why: 'HTTP ' + r.status }); break; }
      const { list, pages: tp, pf, names } = parseVc(await r.text()); if (p === 1 && pf.length) { pf0[inv] = pf; pf0[inv].invName = names[inv] || inv; } if (!list.length) { if (p === 1) diag.push({ inv, p, why: 'format' }); break; }
      const nm = names[inv] || pf0[inv]?.invName || inv; let old = 0; for (const x of list) { x.by = [nm]; if (x.date < cut) { old++; continue; } n++; const o = by.get(x.slug); if (!o) by.set(x.slug, { ...x, rounds: 1 }); else { o.investors = [...new Set([...o.investors, ...x.investors])]; o.by = [...new Set([...(o.by || []), nm])]; o.rounds++; if (x.date > o.date) Object.assign(o, { date: x.date, stage: x.stage, raised: x.raised || o.raised }); else if (!o.raised && x.raised) o.raised = x.raised; } }
      if (old === list.length || (tp && p >= tp)) break; /* 这一页全部太旧，或已经最后一页 */
      await new Promise((ok) => setTimeout(ok, T.gapMs));
    }
    /* 投资组合里还没发币、但融资轮没写日期的项目：只收比「期间内最早那笔已知投资」更晚才登录到 DropsTab 的（编号较新＝较新的项目） */
    if (pf0[inv]?.length) { const cids = [...by.values()].filter((x) => x.investors.length && x.cid).map((x) => x.cid); const min = cids.length ? Math.min(...cids) : Infinity; const nm = pf0[inv].invName || inv;
      for (const x of pf0[inv]) if (x.cid >= min && !by.has(x.slug)) { by.set(x.slug, { src: 'vc', id: 'vc:' + x.slug, name: x.name, slug: x.slug, symbol: '', raised: null, stage: '', date: null, cat: '', cid: x.cid, investors: [nm], by: [nm], lead: [], url: `https://dropstab.com/coins/${x.slug}`, img: x.img, rounds: 0 }); n++; } else if (by.has(x.slug)) { const o = by.get(x.slug); o.by = [...new Set([...(o.by || []), nm])]; } }
    diag.push({ inv, n });
  }
  return { list: [...by.values()], diag, why: diag.find((d) => d.why)?.why || '' };
}

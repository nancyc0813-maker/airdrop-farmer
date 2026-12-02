import { safeErr } from '../safeerr.mjs';
// DropsTab 活动清单（https://dropstab.com/activities）：页面里内嵌的资料（Next.js），只读公开页面，不用金钥。
// 一页约 50 个，?p=2、?p=3 翻页；每个活动有：状态、类型、融资金额、投资方、开始／结束、参与步骤、参与网址。
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const T = { pages: 8, gapMs: 800, timeoutMs: 30000 }; /* 技术用：最多翻几页（总数到了会提早停）、每页间隔、逾时 */

/* 把 self.__next_f.push([1,"…"]) 里的字串接起来（是 JSON 字串，要还原跳脱字元） */
export function payloadOf(html) {
  let out = '';
  for (const m of String(html).matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) { try { out += JSON.parse(m[1]); } catch {} }
  return out;
}
/* 从某个位置的 { 开始，找到对应的 }（略过字串里的括号） */
export function objAt(s, i) {
  let d = 0, str = false, esc = false;
  for (let j = i; j < s.length; j++) { const c = s[j];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === '{') d++; else if (c === '}') { d--; if (!d) return s.slice(i, j + 1); } }
  return null;
}
const STATUS = { ACTIVE: 'active', UPCOMING: 'upcoming', ENDED: 'ended', FINISHED: 'ended', CLAIM: 'claim', CLAIMABLE: 'claim', DISTRIBUTED: 'ended', SNAPSHOT: 'snapshot' };
export function parseDropstab(html) {
  const s = payloadOf(html); const out = []; const seen = new Set(); let total = null;
  /* 长文字（参与步骤等）在页面里是「$55」这种引用，真正内容在「55:T长度,文字」那段，要接回来 */
  const TX = {}; for (const m of s.matchAll(/(?:^|\n)([0-9a-f]+):T([0-9a-f]+),/g)) { const st = m.index + m[0].length; TX[m[1]] = Buffer.from(s.slice(st, st + parseInt(m[2], 16) + 64), 'utf8').subarray(0, parseInt(m[2], 16)).toString('utf8'); }
  const deref = (v) => { const r = /^\$([0-9a-f]+)$/.exec(String(v || '')); return r ? TX[r[1]] || '' : String(v || ''); };
  const tm = s.match(/"totalElements":(\d+)/); if (tm) total = +tm[1];
  for (const m of s.matchAll(/\{"id":(\d+),"isDraft":/g)) {
    const raw = objAt(s, m.index); if (!raw) continue; let a; try { a = JSON.parse(raw); } catch { continue; }
    if (a.isDraft || seen.has(a.id)) continue; seen.add(a.id);
    const p = a.titleProject || {}; const name = String(p.name || '').trim(); if (!name) continue;
    out.push({
      src: 'dropstab', id: 'ds' + a.id, name, slug: p.slug || '',
      url: p.slug ? `https://dropstab.com/coins/${p.slug}/activities` : 'https://dropstab.com/activities',
      join: /^https:\/\//.test(a.participationLink || '') ? a.participationLink : '',
      status: STATUS[String(a.status || '').toUpperCase()] || String(a.status || '').toLowerCase(), /* 「过期」(isOutdated) 另外记，不直接当结束：活动过期≠项目结束 */
      outdated: !!a.isOutdated,
      token: (() => { const ra = [p, ...(a.relatedAssets || []).filter((z) => z && z.id === p.id)].find((z) => z && z.symbol && z.rank != null); /* 只看项目自己的币（不看奖励用的 USDC 等） */ return ra && !/pre-?market/i.test(String(p.name || '') + ' ' + String(a.name || '') + ' ' + String(ra.name || '')) ? { sym: ra.symbol, rank: ra.rank ?? null } : null; })(), /* 有代币代号＋排名＝已经发币；标「Pre-Market」的只是盘前，还没发币（例：predict.fun） */
      guess: /\bwe (?:assume|expect|believe)|\bpossib(?:le|ly)|\bpotential|speculat|might|may receive/i.test(String(a.about || '')), /* 说明里写「我们猜」＝潜在，不算确认 */
      region: (String(a.about || '') + ' ' + String(a.howToParticipate || '')).match(/only available (?:to|for|in) ([^.,;]{3,40})/i)?.[1] || '',
      type: a.activityType?.name || (a.tags || [])[0]?.name || '',
      fund: typeof p.fundsRaised === 'number' && p.fundsRaised > 0 ? p.fundsRaised : null,
      investors: (p.investors || []).map((x) => x.name).filter(Boolean).slice(0, 8),
      invR: (p.investors || []).filter((x) => x && x.name).map((x) => ({ n: x.name, r: typeof x.rating === 'number' ? x.rating : 0 })).sort((a2, b2) => b2.r - a2.r).slice(0, 12), /* rating：3＝一线、2＝二线、1＝三线（DropsTab／ICO Drops 的分级） */
      tw: typeof p.tweetscoutScore === 'number' ? p.tweetscoutScore : null, /* 社群影响力分数（TweetScout） */
      dsScore: ['VERY_HIGH', 'HIGH', 'MEDIUM', 'LOW'].includes(a.score) ? a.score : null, /* DropsTab 分析师评级；NOT_RATED＝没评 */
      featured: !!a.isFeatured,
      eco: (a.ecosystem || []).map((x) => x.displayName || x.slug).filter(Boolean).slice(0, 6),
      from: a.activityFrom || null, to: a.activityTo || null, toTxt: a.activityToCustom || '',
      about: deref(a.about).replace(/\*\*/g, '').slice(0, 600),
      how: deref(a.howToParticipate).replace(/\*\*/g, '').slice(0, 1500),
      img: /^https:\/\//.test(p.image || '') ? p.image : '',
      updated: a.statusUpdatedAt || a.createdAt || null, created: a.createdAt || null,
    });
  }
  return { list: out, total };
}
export async function fetchDropstab({ fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const all = []; const seen = new Set(); let total = null, pages = 0, why = '';
  for (let p = 1; p <= T.pages; p++) {
    let html; try { const r = await fetchImpl(`https://dropstab.com/activities?p=${p}`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(T.timeoutMs) }); if (!r.ok) { why = 'HTTP ' + r.status; break; } html = await r.text(); } catch (e) { why = 'offline: ' + safeErr(e); break; }
    const R = parseDropstab(html); if (R.total != null) total = R.total; pages = p; let add = 0;
    for (const x of R.list) if (!seen.has(x.id)) { seen.add(x.id); all.push(x); add++; }
    if (!add || (total != null && all.length >= total)) break; await sleep(T.gapMs);
  }
  if (!all.length && !why) why = 'format';
  return { list: all, total, pages, why };
}

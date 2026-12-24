// 嘴撸：发推后要把推文连结交回活动页（Kaito Studio／币安广场 CreatorPad）才算分。
// 这里只管「记录与检查」：连结格式、重复、上限、截止；工具不登入、不代交，交件由使用者在活动页自己按送出。
export const PLATS = ['kaito', 'creatorpad', 'other'];
export const LIM = { camps: 50, posts: 100, name: 60, url: 400, maxPer: 50, cpDays: 30 };
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, n);
const okHttps = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password ? x.toString() : ''; } catch { return ''; } };

/* 推文／广场贴文连结 → 统一格式；认不出来回 null */
export function normPost(u) {
  const s = String(u ?? '').trim();
  let m = s.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})(?:[/?#].*)?$/i);
  if (m) { const i = m[1].toLowerCase() === 'i'; return { kind: 'x', id: 'x:' + m[2], url: i ? `https://x.com/i/status/${m[2]}` : `https://x.com/${m[1]}/status/${m[2]}`, who: i ? '' : m[1] }; } /* x.com/i/status/… 没有帐号名 */
  m = s.match(/^https?:\/\/(?:www\.)?binance\.com\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/)?square\/post\/(\d{5,25})(?:[/?#].*)?$/i);
  if (m) return { kind: 'square', id: 'bs:' + m[1], url: `https://www.binance.com/square/post/${m[1]}`, who: '' };
  return null;
}

export const okDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
/* 使用者自己加的活动 */
export function normCamp(b, now = Date.now()) {
  const name = clean(b?.name, LIM.name); if (name.length < 2) return { err: 'name' };
  const plat = PLATS.includes(b?.plat) ? b.plat : 'other';
  const url = okHttps(clean(b?.url, LIM.url)); if (!url) return { err: 'url' };
  let ends = String(b?.ends || '').slice(0, 10); if (ends && !okDay(ends)) return { err: 'ends' }; /* 2/31 这种会被自动进位的日期也挡掉 */
  const max = Math.max(0, Math.min(LIM.maxPer, Math.floor(+b?.max || 0)));
  return { camp: { id: 'u:' + now.toString(36) + Math.random().toString(36).slice(2, 6), name, plat, url, ends, max, added: now } };
}

/* 币安官方公告频道里的 CreatorPad 活动（近 30 天）；截止时间公告里才有，所以 ends 留空 */
export function cpFromBn(list, now = Date.now()) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || x.kind !== 'creatorpad' || !(x.at > now - LIM.cpDays * 86400e3)) continue;
    const r = String(x.title || '').match(/([\d,.]+)\s+([A-Z][A-Z0-9]{1,11})\b(?:\s+Token)?(?:\s+Voucher)?\s+Rewards?/i);
    let url = ''; try { const u = new URL(String(x.link || '')); if (u.hostname.endsWith('binance.com')) { u.search = ''; url = u.toString(); } } catch {}
    out.push({ id: 'cp:' + x.id, name: (r ? r[2].toUpperCase() : 'Binance') + ' · CreatorPad', plat: 'creatorpad', url: url || String(x.url || ''), reward: r ? `${r[1]} ${r[2].toUpperCase()}` : '', at: x.at, ends: '', max: 0, auto: 1 });
  }
  return out;
}

/* 加一条推文；同一个活动不能重复，超过上限不加；别的活动交过只提醒 */
export function addPost(store, camp, url, now = Date.now()) {
  if (!camp) return { err: 'nf' };
  const p = normPost(url); if (!p) return { err: 'badUrl' };
  if (camp.plat === 'kaito' && p.kind !== 'x') return { err: 'needX' };
  if (camp.plat === 'creatorpad' && p.kind !== 'square') return { err: 'needSq' };
  const L = (store.posts[camp.id] ||= []);
  if (L.some((q) => q.id === p.id)) return { err: 'dup' };
  if ((camp.max && L.length >= camp.max) || L.length >= LIM.posts) return { err: 'full' };
  const other = Object.entries(store.posts).some(([k, A]) => k !== camp.id && (A || []).some((q) => q.id === p.id));
  L.push({ id: p.id, url: p.url, who: p.who, at: now, sub: 0 });
  return { ok: 1, warn: other ? 'dupOther' : '' };
}

/* 快截止、还有没交回的推文（给 TG 提醒用） */
export function dueSoon(camps, posts, daysLeft, within) {
  const out = [];
  for (const c of camps) { if (!c.ends) continue; const d = daysLeft(c.ends); if (d < 0 || d > within) continue; const n = (posts[c.id] || []).filter((q) => !q.sub).length; if (n) out.push({ c, d, n }); }
  return out;
}

import { safeErr } from '../safeerr.mjs';
// 币安官方公告（Telegram 官方频道的公开网页 t.me/s/binance_announcements）：抓 Booster、Pre-TGE、HODLer 空投、Alpha 等活动。
// 只读公开网页，不用金钥、不用登入。
const URL0 = 'https://t.me/s/binance_announcements';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const T = { pages: 3, timeoutMs: 30000, gapMs: 600, keep: 60 }; /* 技术用：往前翻几页（一页约 20 则）、逾时、间隔、最多保留几则 */
export const KINDS = [['earn', /^\W*Hold\s+\w+[^\n]{0,60}\b(?:APR|APY|to (?:Earn|Share))\b/i] /* 持有某币拿利息／分奖励＝理财，不是空投 */, ['booster', /\bBooster\b/i], ['pretge', /\bPre-?TGE\b|\bTGE\b/i], ['hodler', /\bHODLer\s+Airdrop/i], ['launch', /\bLaunchpool\b|\bMegadrop\b|\bLaunchpad\b/i], ['airdrop', /\bAirdrop/i], ['alpha', /\bBinance Alpha\b/i], ['creatorpad', /^[^\n]*\bCreatorPad\b/i] /* 嘴撸：只看标题（第一行）、而且放最后——别的类别（HODLer、Booster…）先认，内文顺带提到 CreatorPad 不算 */];
/* TG 通知会送的类别（都由设定里同一个「币安活动通知」开关 n.bn 控制）；理财（earn）不是空投活动、不送 */
export const BN_PUSH = ['booster', 'pretge', 'hodler', 'launch', 'airdrop', 'alpha'];
const unesc = (s) => s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
export function parseAnn(html) {
  const out = []; const parts = String(html).split('<div class="tgme_widget_message_wrap');
  for (const p of parts.slice(1)) {
    const id = (p.match(/data-post="binance_announcements\/(\d+)"/) || [])[1]; if (!id) continue;
    const tx = p.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/); if (!tx) continue;
    const text = unesc(tx[1]); const dt = (p.match(/<time datetime="([^"]+)"/) || [])[1];
    const kind = (KINDS.find(([, re]) => re.test(text)) || [])[0]; if (!kind) continue;
    const title = text.split('\n')[0].slice(0, 200); const link = (tx[1].match(/href="(https:\/\/www\.binance\.com\/[^"]+)"/) || [])[1] || '';
    out.push({ id: +id, kind, title, text: text.slice(0, 600), at: dt ? Date.parse(dt) : null, url: `https://t.me/binance_announcements/${id}`, link });
  }
  const before = (String(html).match(/data-before="(\d+)"|\?before=(\d+)/) || []).slice(1).find(Boolean);
  return { list: out, before: before ? +before : null };
}
export async function fetchAnn({ fetchImpl = fetch } = {}) {
  const all = new Map(); let url = URL0; let why = '';
  for (let i = 0; i < T.pages && url; i++) {
    let r; try { r = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(T.timeoutMs) }); } catch (e) { why = 'offline: ' + safeErr(e); break; }
    if (!r.ok) { why = 'HTTP ' + r.status; break; }
    const { list, before } = parseAnn(await r.text()); for (const x of list) all.set(x.id, x);
    url = before ? `${URL0}?before=${before}` : ''; if (url) await new Promise((ok) => setTimeout(ok, T.gapMs));
  }
  const main = [...all.values()].sort((a, b) => b.id - a.id).slice(0, T.keep);
  /* CreatorPad 公告很少，一般页面翻三页常常看不到：另外用频道搜寻抓一页（只留 creatorpad，失败就算了） */
  try { const r = await fetchImpl(URL0 + '?q=CreatorPad', { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(T.timeoutMs) }); if (r.ok) { const have = new Set(main.map((x) => x.id)); for (const x of parseAnn(await r.text()).list) if (x.kind === 'creatorpad' && !have.has(x.id)) main.push(x); } } catch {}
  return { list: main, why: all.size ? '' : why || 'empty' };
}

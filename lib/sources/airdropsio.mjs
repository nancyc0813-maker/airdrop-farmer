// airdrops.io：热门／最新／已确认三页＋「最新」往后的分页（进行中的项目），再抓项目页的详情（融资、成本、链、步骤）。
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const T = { deepPages: 30, gapMs: 600, deepStop: 2, timeoutMs: 20000 }; /* 技术用：「最新」往后翻几页、每页间隔、连续几页没有进行中就停、逾时（网路量） */
const CHAL = /Just a moment|cf-chl|challenge-platform|Attention Required/i;
const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#8217;|&#039;|&rsquo;/g, "'").replace(/&#8220;|&#8221;|&quot;/g, '"').replace(/&[a-z#0-9]+;/g, ' ').replace(/\s+/g, ' ').trim();
export function parseList(html, kind) {
  const out = [];
  for (const part of String(html).split('<article ').slice(1)) {
    if (!/airdrop-click/.test(part.slice(0, 400))) continue;
    const a = (n) => (part.match(new RegExp(n + '="([^"]*)"')) || [])[1] || '';
    const url = (part.match(/<a href=["']?(https:\/\/airdrops\.io\/[a-z0-9-]+\/)["']?[^>]*>\s*<h3\b[^>]*>/i) || [])[1] || '';
    const name = strip((part.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/) || [])[1]);
    if (!url || !name) continue;
    const d = (s) => (/^\d{8}/.test(s) ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : '');
    const head = part.slice(0, 400); const badges = [...part.matchAll(/class="badge-([\w-]+)"/g)].map((m) => m[1]);
    const req = ['telegram', 'twitter', 'discord', 'email-address', 'phone', 'kyc'].filter((k) => a('data-' + k + '-required') === '1').map((k) => k.replace('-address', ''));
    const act = strip((part.match(/Actions:\s*<span>([\s\S]*?)<\/span>/) || [])[1]).slice(0, 160);
    const img = (part.match(/data-src="(https:\/\/airdrops\.io\/wp-content\/[^"]+)"/) || [])[1] || '';
    const confirmed = badges.includes('confirmed') || /\bconfirmed\b/.test(head);
    out.push({ src: 'airdropsio', id: 'aio:' + url.split('/')[3], name: name.slice(0, 60), url, img, heat: +a('data-temperature') || 0, ends: d(a('data-ends')), start: d(a('data-start')), pub: d(a('data-published')), status: badges.includes('claim-live') ? 'claim' : /\bended\b/.test(head) ? 'ended' : /\bupcoming\b/.test(head) ? 'upcoming' : 'active', confirmed, req, act, kind });
  }
  return out;
}
export function parseDetail(h) {
  const H = String(h); const dl = (k) => (H.match(new RegExp('"' + k + '":"?([^",}]*)')) || [])[1] || '';
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  const um = strip(H.replace(/<script[\s\S]*?<\/script>/g, ' ')).match(/Updated (\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/); const updated = um && MON[um[2].toLowerCase()] ? `${um[3]}-${String(MON[um[2].toLowerCase()]).padStart(2, '0')}-${um[1].padStart(2, '0')}` : '';
  const xs = [...new Set([...H.matchAll(/href="https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{2,30})\/?"/g)].map((m) => m[1].toLowerCase()))].filter((x) => !/^(airdropsio|airdrops_io|intent|share|home|search)$/.test(x)).slice(0, 8);
  const faq = (H.match(/have a token\?","acceptedAnswer":\{"@type":"Answer","text":"([^"]{0,300})/) || [])[1] || '';
  /* airdrops.io 页面自己标的状态（ongoing／ended）和旗标（speculative 猜测／confirmed 确认／claim_live 可领／expired 过期），比列表页准 */
  /* Updated＝页面内容最后改动；Checked＝最后一次跟项目官方资料核对（核对没新东西时 Updated 不会动）→ 两个取较新的才算「多新」 */
  const tdate = (w) => ((H.match(new RegExp('<time datetime="(\\d{4}-\\d\\d-\\d\\d)[^"]*">\\s*' + w)) || [])[1] || '');
  const checked = tdate('Checked'); const modified = ((H.match(/"dateModified":"(\d{4}-\d\d-\d\d)/) || [])[1] || '');
  /* 步骤：先读页面的标准结构化资料（schema.org HowTo），新旧版面都通用；读不到才用旧的抓法 */
  let ld = []; for (const m of H.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) { try { const all = []; const walk = (z, d = 0) => { if (!z || typeof z !== 'object' || d > 6) return; if (Array.isArray(z)) return z.forEach((y) => walk(y, d + 1)); all.push(z); for (const v of Object.values(z)) if (v && typeof v === 'object') walk(v, d + 1); }; walk(JSON.parse(m[1])); /* HowTo 可能包在 Article 的 subjectOf 里面 */ for (const z of all) if (z['@type'] === 'HowTo' && Array.isArray(z.step)) ld = z.step.map((x) => strip(String(x.name || '') + (x.text ? '：' + x.text : '')).slice(0, 260)).filter(Boolean).slice(0, 12); } catch {} }
  const hosts = [...new Set([...H.matchAll(/data-outbound-host="([a-z0-9.-]+\.[a-z]{2,})"/gi)].map((m) => m[1].toLowerCase()))].filter((h) => !/(^|\.)(zealy|galxe|layer3|taskon|questn|intract|x|twitter|t|telegram|discord|medium|youtube|github|gitbook|docs\.google|linktr|notion|coingecko|coinmarketcap|dropstab|cryptorank|apps\.apple|play\.google|chromewebstore\.google|binance|bybit|okx|bitget|metamask)\.(com|io|xyz|me|gg|so|ee|app|site)$/.test(h));
  const slug = ((H.match(/"item_id":"([a-z0-9-]+)"/) || [])[1] || '').replace(/-/g, ''); const host = hosts.find((h) => slug && h.replace(/[.-]/g, '').includes(slug.slice(0, 5))) || hosts[0] || ''; /* 网域里有项目名的优先；任务平台、社群、交易所不算官网 */
  const meta = { aioStatus: dl('airdrop_status'), aioFlag: dl('airdrop_flags'), updated: tdate('Updated') || updated || modified, checked, xs, faq: faq.slice(0, 300) };
  const t = strip(String(h).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' '));
  const g = String(h).slice(String(h).indexOf('aidrop-grid-wrapper')).slice(0, 4000);
  const cell = (k) => (g.match(new RegExp('<h2>' + k + '</h2>\\s*<div class="score-value[^"]*">\\s*<span class="sv-label">([^<]+)<')) || [])[1] || '';
  const chains = ((t.match(/Chain:\s*([^]*?)\s+(?:Ongoing|Ended|Upcoming|Confirmed|Potential|Claim|Jump to|Updated|New\b)/) || [])[1] || '').split(',').map((x) => x.trim()).filter((x) => x && x.length < 30).slice(0, 8);
  const det = ((t.match(/Airdrop Details\s+([^]*?)(?:Key Parameters|How to Participate|Step 1)/) || [])[1] || '').slice(0, 600);
  const raised = (t.match(/(?:raised|raising|secured|funding of|backed with)\s+(?:over |about |around |a total of )?(\$\s?[\d.,]+\s*(?:million|billion|[MBK])\b)/i) || [])[1] || '';
  const led = ((t.match(/(?:led by|backed by|investors? (?:include|including)|from investors such as)\s+([A-Z][\w.&' -]{2,80}?)(?:[.,;]| and other| among| as well)/) || [])[1] || '').trim();
  const steps = [...String(h).matchAll(/<h3[^>]*>\s*Step\s*\d+[^<]*<\/h3>([\s\S]{0,600}?)(?=<h3|<\/section|<div class="air-)/gi)].map((m) => strip(m[0]).slice(0, 220)).slice(0, 12);
  const off = ((String(h).match(/<a[^>]+href="(https:\/\/[^"]+)"[^>]*>\s*(?:<[^>]+>\s*)*(?:Official Website|Website)\b/i) || [])[1] || '');
  const fund = cell('Funding') || raised.replace(/\s+/g, ' ');
  /* 只剩领取、不能再参加：快照已过、积分停止累积、页面写明「不是新一轮任务」（例 Zest：5/13 快照，11/19–12/10 只给已合格钱包领）；页面同时写着新一季还在进行就不算 */
  const claimOnly = /not a new farming round|points? (?:stopped|have stopped|no longer) accru|eligibility (?:was|is) (?:fixed|set|determined|locked) at (?:the )?[^.]{0,60}snapshot|can i still (?:become eligible|qualify|participate)\??\s*no\b/i.test(t) && !/(?:season \d+ (?:is )?(?:now )?(?:live|ongoing|open)|you can still (?:earn|farm|qualify|participate))/i.test(t);
  const R0 = { ...meta, chains, diff: cell('Difficulty'), cost: cell('Cost to Farm'), fundTxt: fund, led: led.slice(0, 60), desc: det.slice(0, 400), steps, site: off, claimOnly, noToken: /\bno (?:token|airdrop)\b(?![^.]{0,25}\b(?:yet|announced|confirmed))|isn['’]t one|there is no [^.]{0,40}(?:airdrop|token)(?![^.]{0,20}\byet)/i.test(det) && !/\b(?:yet|not (?:yet )?announced|speculat|potential)/i.test(det), /* 「还没有币」不算「没有币」 */ fundApprox: /\+|range|over|more than|-/i.test(fund), at: Date.now() };
  return { ...R0, ...(ld.length ? { steps: ld } : {}), ...(!R0.site && host ? { site: 'https://' + host } : {}) };
}
export async function fetchAirdropsio({ fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const H = { headers: { 'user-agent': UA }, signal: undefined }; const got = []; const diag = [];
  const get = async (u) => { const r = await fetchImpl(u, { headers: H.headers, signal: AbortSignal.timeout(T.timeoutMs) }); const t = await r.text(); return { ok: r.ok, status: r.status, t }; };
  for (const k of ['hot', 'latest', 'confirmed']) { try { const r = await get(`https://airdrops.io/${k}/`); const p = r.ok && !CHAL.test(r.t) ? parseList(r.t, k) : []; diag.push({ k, n: p.length, why: p.length ? '' : CHAL.test(r.t) ? 'blocked' : r.ok ? 'format' : 'HTTP ' + r.status }); got.push(...p); } catch (e) { diag.push({ k, n: 0, why: 'offline' }); } }
  if (got.length) { let empty = 0; for (let pg = 2; pg <= T.deepPages; pg++) { try { const r = await get(`https://airdrops.io/latest/page/${pg}/`); if (!r.ok) break; const p = parseList(r.t, 'latest'); if (!p.length) break; const live = p.filter((x) => x.status !== 'ended'); got.push(...p); empty = live.length ? 0 : empty + 1; if (empty >= T.deepStop) break; } catch { break; } await sleep(T.gapMs); } }
  const m = new Map(); for (const x of got) { const o = m.get(x.url); m.set(x.url, o ? { ...o, heat: Math.max(o.heat, x.heat), kinds: [...new Set([...(o.kinds || [o.kind]), x.kind])], confirmed: o.confirmed || x.confirmed, status: o.status === 'claim' || x.status === 'claim' ? 'claim' : o.status } : { ...x, kinds: [x.kind] }); }
  return { list: [...m.values()], diag }; /* 已结束的也留着：放到「已截止」板块给你查，不混进主清单 */
}
export async function fetchDetail(url, { fetchImpl = fetch } = {}) { const r = await fetchImpl(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(T.timeoutMs) }); const t = await r.text(); if (!r.ok || CHAL.test(t)) throw new Error('HTTP ' + r.status); return parseDetail(t); }

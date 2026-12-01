import { tyName } from '../ui/i18n.mjs'; // 排除类型：中文／越南文／韩文／日文的类型名也认得
import { ownX, tokenOf } from './sources/tokens.mjs';
// 把各来源合并成一个项目清单（同名＝同一个项目），并依你的设定判断「值得做」。全部只用来源上的事实。
const STOP = /\b(protocol|finance|network|labs?|chain|exchange|dex|airdrop|testnet|app|xyz|io|ai|fi|official|points?|campaign|season \d+)\b/g;
export const keyOf = (n) => String(n || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(STOP, ' ').replace(/[^a-z0-9一-鿿]/g, '') || String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function moneyOf(t) { const m = String(t || '').replace(/,/g, '').match(/\$?\s*([\d.]+)\s*(billion|million|thousand|[BMK])\b/i); if (!m) { const n = String(t || '').match(/^\$?\s*([\d.]+)$/); return n ? +n[1] : null; } const u = m[2].toLowerCase(); const k = u[0] === 'b' ? 1e9 : u[0] === 'm' ? 1e6 : 1e3; return Math.round(+m[1] * k); }
const ymdL = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const RANK = { claim: 5, snapshot: 4, active: 3, upcoming: 2, potential: 1, ended: 0 };
/* 链名整理：来源网站会把状态字（Ongoing）、分类字（NFT airdrops）当成链名，也有同一条链不同写法 */
const CHAIN_ALIAS = { 'robinhood': 'Robinhood Chain', 'robinhood chain': 'Robinhood Chain', 'robinhood (usdg)': 'Robinhood Chain', 'multi-chain': 'Multi Chain', 'multichain': 'Multi Chain', 'multi chain': 'Multi Chain', 'bnb chain': 'BSC', 'bnb': 'BSC', 'binance smart chain': 'BSC', 'bsc': 'BSC', 'eth': 'Ethereum', 'ethereum mainnet': 'Ethereum', 'arbitrum one': 'Arbitrum', 'op mainnet': 'Optimism', 'giwa': 'GIWA', 'polygon pos': 'Polygon', 'ton': 'TON', 'tron': 'TRON', 'xdai': 'Gnosis', 'gnosis': 'Gnosis', 'gnosis chain': 'Gnosis', 'swell': 'Swellchain', 'swellchain': 'Swellchain', 'hyperliquid': 'Hyperliquid', 'hyperliquid l1': 'Hyperliquid', 'hyperevm': 'HyperEVM', 'superchain': 'Superchain', 'binance': 'BSC', 'op': 'Optimism', 'avax': 'Avalanche', 'era': 'zkSync Era', 'zksync era': 'zkSync Era', 'xlayer': 'X Layer', 'sei': 'Sei', 'sui': 'Sui', 'near': 'NEAR', 'core': 'Core', 'bob': 'BOB' };
const CHAIN_DROP = /^(ongoing|upcoming|ended|potential|confirmed|live|testnet|mainnet|tba|tbd|n\/a|none|other|others|unknown)$/i;
const KNOWN = new Set(Object.values(CHAIN_ALIAS).map((x) => x.toLowerCase()));
export function normChains(list, nc) { const out = []; for (let c of list || []) { c = String(c).trim().replace(/\s+(?:nft\s+)?airdrops?$/i, '').replace(/\s+nft$/i, '').replace(/\s+(?:mainnet|l1)$/i, '').trim(); /* DefiLlama 写法 Plume Mainnet、Hyperliquid L1 → Plume、Hyperliquid */ if (!c || CHAIN_DROP.test(c)) continue; c = CHAIN_ALIAS[c.toLowerCase()] || c; if (nc?.has(c.toLowerCase()) && !KNOWN.has(c.toLowerCase())) continue; if (!out.some((x) => x.toLowerCase() === c.toLowerCase())) out.push(c); } return out; }
export function mergeAll({ aio = [], ds = [], llama = [], nc = null, vc = [], pm = [], det = {}, prev = {}, tok = null }) {
  const M = new Map(); const now = Date.now();
  const get = (name) => { const k = keyOf(name); if (!k) return null; if (!M.has(k)) M.set(k, { key: k, name, srcs: [], links: {}, investors: [], chains: [], types: [], status: null }); return M.get(k); };
  for (const x of aio) { const o = get(x.name); if (!o) continue; if (!o.srcs.includes('airdrops.io')) o.srcs.push('airdrops.io'); o.links.aio = x.url; o.heat = x.heat; o.pub = x.pub; o.ends = x.ends || o.ends; o.start = x.start; o.req = x.req; o.act = x.act; o.kyc = o.kyc || !!x.kyc || (x.req || []).some((r) => /kyc/i.test(r)); o.confirmed = o.confirmed || x.confirmed; if (x.claim) o.claimFrom ||= x.start || x.pub; o.img ||= x.img; if (RANK[x.status] > (RANK[o.status] ?? -1)) o.status = x.status;
    const d = det[x.url]; if (d) { if (d.aioStatus) o.aioStatus = d.aioStatus; if (d.aioFlag) o.aioFlag = d.aioFlag; if (d.updated) o.upd = d.updated; if (d.checked) o.chk = d.checked; if (d.xs?.length) o.x ||= ownX(o.name, d.xs); if (d.faq) o.faq = d.faq; o.cost = d.cost; o.diff = d.diff; o.chains = [...new Set([...o.chains, ...(d.chains || [])])]; o.steps = d.steps; o.desc ||= d.desc; o.noToken = d.noToken; o.claimOnly = !!d.claimOnly; if (d.site) o.links.site ||= d.site; const f = moneyOf(d.fundTxt); if (f && !o.fund) { o.fund = f; o.fundSrc = 'airdrops.io'; o.fundApprox = !!d.fundApprox || /\+/.test(d.fundTxt || ''); } o.aioFund = f || null; } /* airdrops.io 的投资方是从文章抓的，常抓到垃圾（BTC、USDC），不采用；投资方只用 DropsTab 的名单 */ }
  for (const x of ds) { const xst = x.outdated ? 'outdated' : x.status; /* 过期的活动：状态不拿来用（不会因为过期的「可领」就显示可领） */ const o = get(x.name); if (!o) continue; if (!o.srcs.includes('DropsTab')) o.srcs.push('DropsTab'); o.dsAct = (o.dsAct || 0) + 1; if (x.status !== 'ended' && !x.outdated) o.dsLive = (o.dsLive || 0) + 1; o.links.ds = x.url; if (x.join) o.links.join = x.join; if (x.type) o.types = [...new Set([...o.types, x.type])]; if (x.fund) { if (o.aioFund && Math.abs(o.aioFund - x.fund) / x.fund > 0.3) o.fundConflict = o.aioFund; o.fund = x.fund; o.fundSrc = 'DropsTab'; o.fundApprox = false; } o.investors = [...new Set([...o.investors, ...x.investors])]; if ((x.invR || []).length) o.invR = [...(o.invR || []), ...x.invR].filter((v, i, A) => A.findIndex((z) => z.n === v.n) === i).sort((p1, p2) => p2.r - p1.r); if (x.tw != null) o.tw = Math.max(o.tw || 0, x.tw); if (x.dsScore) o.dsScore = x.dsScore; if (x.featured) o.dsFeat = true; o.eco = x.eco; o.about ||= x.about; if (x.how && !o.how) o.howAt = +x.updated || Date.parse(x.updated) || 0; o.how ||= x.how; o.img ||= x.img; if (x.from) { const d0 = new Date(x.from); if (!isNaN(d0)) o.start ||= ymdL(d0); } if (x.to) { const d = new Date(x.to); if (!isNaN(d)) o.ends = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; } if (RANK[xst] > (RANK[o.status] ?? -1)) o.status = xst; if (x.token) o.token = x.token; if (x.region) o.region = x.region; if (xst === 'claim' || xst === 'snapshot') { o.confirmed = true; o.dsConf = true; } if (xst === 'claim' && x.from) o.claimFrom ||= ymdL(new Date(x.from)); /* DropsTab 的「AirDrop」类型常是它自己在猜（说明写 we assume），不能当确认；只认它标的领取／快照状态 */ o.dsUpd = Math.max(o.dsUpd || 0, x.updated || 0); o.dsIds = [...new Set([...(o.dsIds || []), x.id])]; }
  /* 投资方追踪：顶级投资方投了、还没发币的项目＝潜在空投（空投网站还没收录也会列出来） */
  for (const x of vc) { if (x.symbol) continue; const o = get(x.name); if (!o) continue; if (!o.srcs.includes('VC')) o.srcs.push('VC'); o.vcBy = [...new Set([...(o.vcBy || []), ...(x.by || [])].map((v) => String(v).replace(/\s*\(.*?\)\s*/g, '')))]; if (x.date) o.vcDate = Math.max(o.vcDate || 0, x.date); if (x.stage) o.vcStage ||= x.stage; o.investors = [...new Set([...o.investors, ...(x.investors || [])])]; o.links.ds ||= x.url; if (!o.fund && x.raised) { o.fund = x.raised; o.fundSrc = 'DropsTab'; o.fundApprox = false; } if (x.cat) o.types = o.types.length ? o.types : [x.cat]; o.img ||= x.img; }
  /* Polymarket：发币／空投机率、发币隔天估值；还没收录的项目（例如 MetaMask、Base）也加进来当潜在空投 */
  for (const x of pm) { if (!x.launch && !x.drop) { if (!x.fdv) continue; } const o = get(x.name); if (!o) continue; if (!o.srcs.includes('Polymarket')) o.srcs.push('Polymarket'); o.pm = { launch: x.launch ? { by: x.launch.by, p: x.launch.p, byMax: x.launch.byMax, pMax: x.launch.pMax, steps: x.launch.steps, url: x.launch.url, vol: x.launch.vol } : null, drop: x.drop ? { by: x.drop.by, p: x.drop.p, byMax: x.drop.byMax, pMax: x.drop.pMax, steps: x.drop.steps, url: x.drop.url, vol: x.drop.vol } : null, fdv: x.fdv ? { v: x.fdv.fdv, p: x.fdv.p, steps: x.fdv.steps, url: x.fdv.url, vol: x.fdv.vol } : null }; }
  for (const x of llama) { const o = M.get(keyOf(x.name)); if (!o) continue; /* 无币协议只补资料给已有的项目（TVL、官网），自己放在「无币协议」板块 */ o.links.llama = x.url; if (x.site) o.links.site ||= x.site; o.tvl = x.tvl; o.tokenless = true; o.img ||= x.img; }
  const out = [...M.values()]; const td = ymdL(new Date()); const NC = new Set(nc || []); for (const o of out) { o.status ||= 'potential';
    if (o.chains?.length) o.chains = normChains(o.chains, NC);
    /* 融资合理性：任何来源超过 100 亿美元＝资料错（例 airdrops.io 把 Chaos Labs 写成 $40 billion，实际约 7500 万）；只有 airdrops.io 一家说 ≥10 亿、别家都没有＝没有佐证，不显示也不拿来评分 */
    if (o.fund && (o.fund > 1e10 || (o.fundSrc === 'airdrops.io' && o.fund >= 1e9))) { o.fundBad = o.fund; o.fund = null; o.fundApprox = false; o.fundSrc = null; }
    const age = (d) => (d ? (Date.now() - Date.parse(d)) / 86400e3 : null); const seen = [o.upd, o.chk].filter(Boolean).sort().pop() || ''; o.seen = seen; const fresh = seen && age(seen) <= 60; /* 更新或核对，取较新的 */ /* airdrops.io 最近 60 天内更新过＝它的状态可信 */
    /* airdrops.io 详情页的旗标最准：claim_live＝可领、confirmed＝确认、speculative＝只是猜测、expired＝过期 */
    if (o.aioFlag === 'claim_live' && o.status !== 'ended') o.status = 'claim';
    if (o.claimOnly && o.status !== 'ended') o.status = 'claim'; /* 只剩领取（快照已过）：放进「可以领了」，让已合格的人记得在截止前领 */
    if (o.aioFlag && !(o.status === 'claim' || o.status === 'snapshot') && o.dsConf !== true) o.confirmed = o.aioFlag === 'confirmed' || o.aioFlag === 'claim_live';
    /* 标签写「确认」、内文却说「还没正式宣布空投」＝以内文为准（例如 Kled AI） */
    if (o.confirmed && o.status !== 'claim' && /\b(?:has not|hasn['’]t|have not|no)\s+(?:yet\s+)?(?:been\s+)?(?:an?\s+)?(?:officially\s+)?(?:official\s+)?(?:confirmed|announced|announcement of)\s+(?:an?\s+|any\s+)?(?:\$?[A-Z]{2,8}\s+)?(?:token\s+)?airdrop\b(?!\s+(?:date|amount|allocation|details|criteria|snapshot|timeline|size))/i.test(o.desc || '')) { o.confirmed = false; o.textNotConf = true; }
    o.ended = o.status === 'ended' || (!!o.ends && o.ends < td) || ((o.aioFlag === 'expired' || o.aioStatus === 'ended') && !o.dsLive)
; /* 只有一个来源说结束、另一个来源还在进行＝不算结束（例如 airdrops.io 标结束、DropsTab 还在跑） */ /* 截止日已过、airdrops.io 标结束或过期＝已截止 */
    /* DropsTab 的活动全部过期、别家也没说还在进行＝「目前没有任务」（不等于项目结束，例如 Kalshi 在 CryptoRank 仍是潜在） */
    /* 注意：DropsTab 的「过期」标记不可靠（它页面同时写「有 1 个活动进行中」，135 个里 132 个都有这个标记），所以不拿来判断有没有任务 */
    { const sd = /\b(shut(?:ting)? down|wind(?:ing)?[ -]down|cease[sd]? operations|sunset(?:ting)? the (?:app|protocol|platform|project))/i.test([o.desc, o.faq].join(' ')); if (sd) { o.shutdown = true; if (o.status !== 'claim') o.ended = true; } } /* 项目宣布结束营运：领取还开着就留着（提醒快领），其余直接截止 */
    o.howOld = !!o.how && !!o.howAt && age(new Date(o.howAt).toISOString()) > 180; /* DropsTab 的参与说明超过半年没更新＝可能过时（例如 Polymarket 早就结束的候补名单） */ o.ended0 = o.ended; o.stale = !o.ended && seen && age(seen) > 180; /* 半年以上没人更新＝资讯可能过时 */
    { const m = String(o.desc || '').match(/(?:TGE|token launch|launch|snapshot|airdrop)[^.]{0,60}?\b(Q([1-4]) (20\d\d)|(early|mid) (20\d\d)|(January|February|March|April|May|June|July|August|September|October|November|December) (20\d\d))/i);
      if (m && !o.ended) { const y = +(m[3] || m[5] || m[7]); const mo = m[2] ? +m[2] * 3 : m[4] ? { early: 4, mid: 8 }[m[4].toLowerCase()] : 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[6].slice(0, 3)) / 3 + 1; if (new Date(y, mo, 1) < new Date()) o.pastTge = m[1]; } } /* 文章写的 TGE 时间已经过了 */
    o.upcoming = !!o.start && o.start > td && !o.ended; /* 截止日已过＝已截止；开始日还没到＝即将开始 */ o.first = prev[o.key]?.first || now; const ty = (o.types || []).join(' ').replace(/potential airdrop/ig, ''); const txt = [o.about, o.how, o.act, o.desc].join(' ');
    /* 有代币了：空投类型又不是领取中＝早就发完了，归到已截止；积分／大使等＝确定有币可拿 */
    const tk = tok ? tokenOf(o, tok.db, tok.ver) : null; if (tk) o.token = { ...tk, ...(o.token ? { rank: o.token.rank } : {}) };
    /* 已经发币：DropsTab 的「空投」活动又不在领取中＝早就发完了；积分／大使等＝奖励确定；airdrops.io 也说确认＝新一季奖励；只是「猜测」＝已发币、再空投机会低 */
    if (o.token) { if (/^\s*air\s*drop\s*$/i.test(ty.trim()) && o.status !== 'claim' && !o.aioFlag) o.distributed = true; else if (/point|ambassador|quest|task/i.test(ty) && o.dsAct && !o.aioFlag) o.confirmed = true; o.tokenSpec = !o.confirmed && o.status !== 'claim' && o.status !== 'snapshot';
      /* 「确认」但 airdrops.io 最后更新／核对早于代币上线＝说的是上线前那一轮，早就发完了 */
      const lst = o.token.listed === 'old' ? '0000' : o.token.listed; if (o.confirmed && o.status !== 'claim' && lst && seen && seen < lst) { o.distributed = true; o.confirmed = false; }
      if (o.status === 'claim' && lst) o.claimFrom = lst === '0000' ? '2000-01-01' : lst; /* 领取天数从代币真正上线那天算 */ }
    /* 领取已经开放很久（90 天以上）＝可能已经截止 */ if (o.status === 'claim' && !(o.ends && o.ends >= td) && (o.claimFrom ? age(o.claimFrom) > 90 : age(o.pub) > 90 && !fresh)) o.oldClaim = true; /* 有真正上线日就照上线日算；没有才看收录日＋最近有没有人更新；写了截止日且还没到就不算 */
    /* 要不要本金：任一类型或说明提到交易／存入／订阅／下注＝要资金 */
    o.free = /trading|pre-?deposit|public sale|ido|launch|pool|stak|liquid|lend|vault|perp/i.test(ty) || /^(medium|high)$/i.test(o.cost || '') || /\b(deposit|trade|trading|subscri|bet(?:ting|s)?|stake|swap|bridge|buy|mint|lend|borrow)\b/i.test(txt) ? false : /^free$/i.test(o.cost || '') || /waitlist|whitelist|testnet|quest|social|ambassador|task/i.test(ty) ? true : null;
    /* 照 CryptoRank 的生命周期：潜在→确认→快照→可领→已发放；已发币（再空投只是猜）和「目前没有任务」也移到已结束板块 */
    if (o.distributed || o.tokenSpec || o.noTask) o.ended = true;
    o.stage = o.ended0 ? 'ended' : o.distributed ? 'distributed' : o.tokenSpec ? 'tokenLive' : o.noTask ? 'noTask' : o.ended ? 'ended' : o.status === 'claim' ? (o.oldClaim ? 'claimOld' : 'claim') : o.status === 'snapshot' ? 'snapshot' : o.tokenSpec ? 'tokenLive' : o.confirmed ? 'confirmed' : o.upcoming ? 'upcoming' : 'potential'; /* 照 CryptoRank 的生命周期：潜在→确认→快照→可领→已发 */ }
  return out;
}
/* 「值得做」：只看你在设定打开／填了的条件（全部都要符合）；没打开任何条件＝不过滤。回传 {ok, why[]} */
export function worth(o, S = {}) {
  const why = []; let ok = true; if (o.ended) { ok = false; why.push({ c: 'ended' }); } if (o.claimOnly && !o.ended) { ok = false; why.push({ c: 'claimOnly' }); } /* 不能再参加，不算「值得撸」 */ const on = (k) => Number(S[k]) === 1; const num = (k) => (S[k] === '' || S[k] == null || isNaN(+S[k]) ? null : +S[k]);
  const fm = num('w.fundMin'); if (fm != null) { if (!(o.fund >= fm)) { ok = false; why.push(o.fund ? { c: 'fundLow', a: { v: fmtMoney(o.fund), min: fmtMoney(fm) } } : { c: 'fundNone' }); } else why.push({ c: 'fundOk', a: { v: fmtMoney(o.fund) }, ok: 1 }); }
  if (on('w.confirmed')) { if (!['confirmed', 'snapshot', 'tokenLive', 'claim'].includes(o.stage)) { ok = false; why.push({ c: 'notConfirmed' }); } else why.push({ c: 'confirmedOk', ok: 1 }); }
  if (on('w.free')) { if (o.free !== true) { ok = false; why.push({ c: o.free === false ? 'needsFunds' : 'freeUnknown' }); } else why.push({ c: 'freeOk', ok: 1 }); }
  const ms = num('w.minSrc'); if (ms != null) { if (!(o.srcs.length >= ms)) { ok = false; why.push({ c: 'srcLow', a: { n: o.srcs.length, min: ms } }); } else why.push({ c: 'srcOk', a: { n: o.srcs.length }, ok: 1 }); }
  const ex = String(S['w.exTypes'] || '').split(/[,，、\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean); if (ex.length) { if ((o.types || []).some((t) => [t, ...['zh', 'vi', 'ko', 'ja'].map((l) => tyName(l, t))].some((n) => ex.includes(String(n).toLowerCase())))) { ok = false; why.push({ c: 'typeEx', a: { t: o.types.join(', ') } }); } else why.push({ c: 'typeOk', ok: 1 }); }
  if (on('w.noToken')) { if (o.noToken) { ok = false; why.push({ c: 'noToken' }); } else why.push({ c: 'tokenOk', ok: 1 }); }
  const pos = fm != null || on('w.confirmed') || on('w.free') || ms != null || on('w.noToken'); /* 只设「排除」不算有条件可「符合」 */
  return { ok, why, set: pos || ex.length > 0, pos };
}
export const fmtMoney = (n) => (n >= 1e9 ? (n / 1e9).toFixed(n % 1e9 ? 1 : 0) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 1 : 0) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n));
/* 跟上一份比：新项目、状态变了（例如开放领取）、DropsTab 出了新活动 */
export function diff(prevMap, list) {
  const ev = []; for (const o of list) { const p = prevMap[o.key]; if (!p) { ev.push({ t: 'new', key: o.key }); continue; }
    if (p.status !== o.status && RANK[o.status] > RANK[p.status]) ev.push({ t: 'status', key: o.key, from: p.status, to: o.status });
    if (!p.confirmed && o.confirmed) ev.push({ t: 'confirmed', key: o.key });
    const nIds = (o.dsIds || []).filter((i) => !(p.dsIds || []).includes(i)); if (nIds.length && (p.dsIds || []).length) ev.push({ t: 'activity', key: o.key }); }
  return ev;
}

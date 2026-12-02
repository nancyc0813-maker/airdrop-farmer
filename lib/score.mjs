// 综合评分 v3（0–100）—— 照独立审查和各大平台做法修正
// 看的项目：发币阶段（CryptoRank 生命周期：潜在→确认→快照→可领）、背景（融资＋投资方合成一项，避免重复计分）、
// 社群影响力（TweetScout）、平台评级（DropsTab 分析师）、奖励类型、成本、参与门槛（KYC／地区限制）、时间。
// 查不到的项目「不算 0 分」：只用查得到的算比例，再依资料完整度往 50 分靠。
const W = { stage: 25, back: 15, social: 12, rate: 8, reward: 10, cost: 12, access: 8, time: 10 };
import { daysTo as days } from '../ui/i18n.mjs'; /* 按日历日算，跟画面一致 */
const lg = (v, lo, hi) => Math.max(0, Math.min(1, (Math.log10(v) - lo) / (hi - lo)));
const REWARD = [[/^\s*air\s*drop\s*$|^\s*airdrop\s*$/i, 10], [/point/i, 9], [/testnet/i, 8], [/quest|social|task/i, 7], [/node|stak|liquid|pool|trading|perp/i, 6], [/waitlist|whitelist/i, 5], [/ambassador/i, 4], [/potential airdrop/i, 4], [/public sale|ido|launch|pre-?deposit|sale/i, 2]];
export function score(o) {
  const P = {}; const pros = [], cons = []; const st = o.stage || 'potential';
  // ① 发币阶段
  P.stage = { claim: 25, snapshot: 22, confirmed: 21, tokenLive: 5, claimOld: 10, upcoming: 8, potential: 7, ended: 0 }[st] ?? 7;
  if (st === 'claim') pros.push({ c: 'pClaim' }); else if (st === 'snapshot') pros.push({ c: 'pSnap' }); else if (st === 'confirmed' && !o.token) pros.push({ c: 'pConf' }); else if (st === 'tokenLive') cons.push({ c: 'cTokenSpec', a: { s: o.token?.sym || '' } });
  if (o.token && st !== 'tokenLive' && st !== 'ended') pros.push({ c: 'pTokenPaid', a: { s: o.token.sym || '' } }); else if (st === 'claimOld') cons.push({ c: 'cOldClaim' }); else if (st === 'potential' || st === 'upcoming') cons.push({ c: 'cNotConf' });
  // ② 背景＝融资＋投资方（合成一项，最多 15；已经发币的项目打折，因为空投红利多半已经过去）
  const R = o.invR || []; const t1 = R.filter((x) => x.r >= 3), t2 = R.filter((x) => x.r === 2);
  if (o.fund > 0 || R.length) { const f = o.fund > 0 ? lg(o.fund, 5.5, 9.3) : 0; const v = t1.length ? Math.min(1, 0.7 + 0.1 * t1.length) : t2.length ? 0.5 : R.length ? 0.25 : 0; P.back = Math.round(W.back * Math.max(f, v) * (o.token ? 0.6 : 1)); }
  if (t1.length) pros.push({ c: 'pTop', a: { n: t1[0].n.replace(/\s*\(.*?\)/g, '') + (t1.length > 1 ? ' +' + (t1.length - 1) : '') } }); else if (t2.length) pros.push({ c: 'pT2', a: { n: t2[0].n.replace(/\s*\(.*?\)/g, '') + (t2.length > 1 ? ' +' + (t2.length - 1) : '') } });
  if (o.fund >= 1e7) pros.push({ c: 'pFund', a: { v: o.fund } });
  // ③ 社群影响力（TweetScout 分数；airdrops.io 热度只当参考，负数当 0）
  if (o.tw != null) P.social = Math.round(W.social * lg(Math.max(1, o.tw), 2, 3.4)); else if (o.heat > 0) P.social = Math.round(W.social * Math.min(1, o.heat / 300));
  if ((o.tw || 0) >= 1500 || (o.heat || 0) >= 150) pros.push({ c: 'pHot' });
  // ④ 平台评级（只有平台真的评过才算；多来源不放这里）
  const rs = [o.dsScore ? { VERY_HIGH: 8, HIGH: 7, MEDIUM: 4, LOW: 1 }[o.dsScore] : null, o.dsFeat ? 6 : null].filter((x) => x != null);
  if (rs.length) P.rate = Math.max(...rs); if (o.dsScore === 'VERY_HIGH' || o.dsScore === 'HIGH') pros.push({ c: 'pRated', a: { r: o.dsScore === 'VERY_HIGH' ? 'Very High' : 'High' } });
  if ((o.srcs || []).length >= 2) pros.push({ c: 'pMulti', a: { n: o.srcs.length } });
  // ⑤ 奖励类型（「Potential Airdrop」先排除，不当空投满分）
  const tys = o.types || []; if (tys.length) { const vals = tys.map((ty) => (REWARD.find(([re]) => re.test(ty)) || [0, 5])[1]); P.reward = Math.max(...vals); if (P.reward <= 2) cons.push({ c: 'cSale' }); }
  // ⑥ 成本
  if (o.free === true) { P.cost = 12; pros.push({ c: 'pFree' }); } else if (o.free === false) { P.cost = 3; cons.push({ c: 'cFunds' }); }
  // ⑦ 参与门槛（KYC／只限某地区）
  if (o.region) { P.access = 0; cons.push({ c: 'cRegion', a: { r: o.region } }); } else if (o.kyc) { P.access = 3; cons.push({ c: 'cKyc' }); } else if (o.kyc === false) P.access = 8; /* 不知道要不要 KYC＝不给分（以前当满分，108 个项目因此虚高） */
  // ⑧ 时间
  const dl = days(o.ends); if (dl != null) { P.time = dl < 0 ? 0 : dl <= 3 ? 2 : dl <= 7 ? 5 : dl <= 14 ? 8 : 10; if (dl >= 0 && dl <= 7) cons.push({ c: 'cSoon', a: { n: dl } }); }
  if (o.ended) { P.stage = 0; P.time = 0; if (st === 'distributed') cons.push({ c: 'cDistributed', a: { s: o.token?.sym || '' } }); else if (st === 'noTask') cons.push({ c: 'cNoTask' }); else if (st !== 'tokenLive') cons.push({ c: 'cEnded' }); }
  if (o.noToken) { cons.push({ c: 'cNoToken' }); P.stage = 0; }
  if (o.claimOnly) cons.push({ c: 'cClaimOnly' });
  if (!o.verified && !o.ver && !(o.fund > 0) && !R.length && (o.srcs || []).length < 2) cons.push({ c: 'cOneSrc' });
  if (o.shutdown) cons.push({ c: 'cShutdown' }); if (o.stale) cons.push({ c: 'cStale', a: { d: o.seen || o.upd } }); if (o.pastTge) cons.push({ c: 'cPastTge', a: { t: o.pastTge } });
  if (o.fundConflict) cons.push({ c: 'cFundConf', a: { v: o.fundConflict } });
  const known = Object.keys(P); const got = known.reduce((a, k) => a + P[k], 0), max = known.reduce((a, k) => a + W[k], 0);
  const conf = max / 100; const wgt = conf; /* 资料越少越往 40 分靠（以前往 50 分靠、而且资料再少也算 30%，造成「已确认＋单一来源＝70 分」） */ const raw = max ? (got / max) * 100 : 40; const upd = o.upd || o.seen || (o.dsUpd ? new Date(o.dsUpd).toISOString().slice(0, 10) : ''); const old = upd && days(upd) != null && days(upd) < -180; /* 半年以上没更新 */ const s = Math.max(0, Math.round(raw * wgt + 40 * (1 - wgt)) - (old ? (days(upd) < -365 ? 20 : 10) : 0) - (!(o.fund > 0) && !R.length && (o.srcs || []).length < 2 ? 5 : 0) - (o.noValue ? 12 : 0) - (!String(o.desc || o.about || '').trim() && (o.srcs || []).length < 2 ? 5 : 0)); /* 文章说积分没价值、或连说明都没有又只有一个来源：扣分 */ if (o.noValue) cons.push({ c: 'cNoValue' }); if (old && !o.stale) cons.push({ c: 'cStale', a: { d: upd } });
  let g = s >= 75 ? 'S' : s >= 60 ? 'A' : s >= 45 ? 'B' : 'C';
  if (o.free === false && g === 'S') g = 'A'; if (conf < 0.5 && g === 'S') g = 'A'; /* 资料不到一半，不给 S */ if (o.region && (g === 'S' || g === 'A')) g = 'B'; if ((o.stale || old || o.pastTge || st === 'tokenLive' || o.nonToken || o.noValue || o.textNotConf) && (g === 'S' || g === 'A')) g = 'B'; if (o.ended || o.noToken || o.claimOnly) g = 'C'; /* 只剩领取：已经不能撸，不推荐 */
  return { s, g, conf: Math.round(conf * 100), cap: o.free === false, parts: Object.keys(W).map((k) => ({ k, v: P[k] ?? null, max: W[k] })), pros, cons };
}

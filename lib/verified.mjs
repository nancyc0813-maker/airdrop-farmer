// 已查证名单（随签名更新一起推送，所有用户拿到同一份）：
//  · 只有「经过深入研究、有证据」的项目才上架（status=listed）
//  · launched＝已上线交易 → 移到「已上线」；ended＝已结束 → 移到「已截止」
//  · rejected／pending／名单里没有的 → 不显示（你自己加进「我的」的照样保留）
//  · 工具自己的守门照跑：已上架的项目只要查得到交易价格、或过了官方截止日，自动移走
import { readFileSync, existsSync, statSync } from 'node:fs'; import { join } from 'node:path';
import { keyOf } from './merge.mjs';

const ST_OK = new Set(['listed', 'launched', 'ended', 'rejected', 'pending']);
const s = (v, n = 600) => (typeof v === 'string' ? v.slice(0, n) : '');
const zhen = (v, n) => (v && typeof v === 'object' ? { zh: s(v.zh, n), en: s(v.en, n) } : { zh: s(v, n), en: '' });
const safeUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
const ymd = (v) => { const m = /^(\d{4}-\d{2}-\d{2})(?:[T ][\d:.]+Z?)?$/.exec(String(v || '')); return m ? m[1] : ''; }; /* 审查 A5：也收 2027-02-27T00:00:00Z */

/* 只收认得的栏位、限制长度、网址只收 https：名单就算被改坏也不会塞进奇怪的东西 */
export function clean(x) {
  if (!x || typeof x !== 'object' || !ST_OK.has(x.status) || !s(x.name, 120).trim()) return null;
  return {
    name: s(x.name, 120), status: x.status, summary: zhen(x.summary, 800), stage: s(x.stage, 120), deadline: ymd(x.deadline),
    cost: zhen(x.cost, 300), kyc: ['yes', 'no'].includes(x.kyc) ? x.kyc : x.kyc && typeof x.kyc === 'object' ? 'maybe' : '', kycNote: x.kyc && typeof x.kyc === 'object' ? zhen(x.kyc, 300) : { zh: '', en: '' }, deadlineTs: (() => { const t = /T/.test(String(x.deadline || '')) ? Date.parse(x.deadline) : NaN; return Number.isFinite(t) ? t : 0; })(), /* 有写到时间的截止日：照时间算 */ region: zhen(x.region, 400), blocked: (Array.isArray(x.blocked) ? x.blocked : []).filter((c) => /^[A-Z]{2}$/.test(c)).slice(0, 60), /* 官方条款列的受限地区（ISO 两码） */ funding: s(x.funding, 300),
    steps: (Array.isArray(x.steps) ? x.steps : []).slice(0, 20).map((t) => ({ zh: s(t?.zh, 400), en: s(t?.en, 400), url: safeUrl(t?.url) })).filter((t) => t.zh || t.en),
    auto: { level: ['full', 'semi', 'manual'].includes(x.auto?.level) ? x.auto.level : 'manual', ...zhen(x.auto, 400) },
    risks: (Array.isArray(x.risks) ? x.risks : []).slice(0, 10).map((r) => s(r, 300)).filter(Boolean),
    token: { live: !!x.token?.live, symbol: s(x.token?.symbol, 20) },
    xHandle: s(x.xHeat?.handle, 40).replace(/^@/, ''), verifiedAt: ymd(x.verifiedAt),
  };
}

export function makeVerified(root, log = () => {}) {
  const F = join(root, 'assets', 'verified.json'); /* 放 assets／：旧版更新程式也认得这个路径 */ let at = -1; let V = { enforce: false, map: new Map(), n: 0, updated: '' };
  function load() {
    try { if (!existsSync(F)) { if (at !== 0) { at = 0; V = { enforce: !process.env.LUMAO_TEST, map: new Map(), n: 0, updated: '' }; } return V; } /* 审查 A3：名单不见＝什么都不上架（只有测试模式放行旧行为） */
      const m = statSync(F).mtimeMs; if (m === at) return V; at = m;
      const j = JSON.parse(readFileSync(F, 'utf8')); const map = new Map();
      for (const x of Array.isArray(j.items) ? j.items : []) { const c = clean(x); if (c) map.set(keyOf(c.name), c); }
      V = { enforce: process.env.LUMAO_TEST ? j.enforce !== false : true, map, n: map.size, updated: ymd(j.updated) }; /* 正式版不能用 enforce:false 关掉检查 */
    } catch { V = { enforce: true, map: new Map(), n: 0, updated: '' }; log('verified: E-VLOAD'); } /* 名单读不到＝什么都不上架（宁可空，也不放没查过的） */
    return V;
  }
  /* 套用到合并好的清单；keep(o) 为真的（例如「我的」）一律保留 */
  /* all＝也回传还没查证的项目（标 unv，画面「全部」才显示；名单上 rejected 的一律不回传）。
     名单读不到（enforce＝true、map 空）时：已查证＝没有；未查证照样只在使用者选「全部」时才看得到 */
  function apply(list, keep = () => false, today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })(), now = Date.now(), { all = false } = {}) { /* 本机日历日 */
    const v = load(); if (!v.enforce) return list;
    const out = []; const have = new Set(list.map((o) => o.key)); /* 审查建议 6：名单上有、但这次来源没抓到的，也要显示（资料只用名单里的） */
    list = [...list]; for (const [k, c] of v.map) if (!have.has(k) && ['listed', 'launched', 'ended'].includes(c.status)) list.push({ key: k, name: c.name, srcs: [], links: c.steps.find((x) => x.url) ? { site: c.steps.find((x) => x.url).url } : {}, investors: [], chains: [], types: [], status: null, fromVer: true });
    for (const o of list) {
      const c = v.map.get(o.key); let show = false;
      if (c) { o.ver = c;
        if (c.status === 'listed') {
          const live = !!(o.token && o.post === 'trading'); /* 工具自己查到有交易价格＝已上线，不管名单 */
          if (live) { show = true; }
          else if (c.deadlineTs ? now >= c.deadlineTs : c.deadline && c.deadline < today) { o.ended = true; o.post = ''; o.stage = 'ended'; o.verEnded = true; show = true; }
          else { o.ended = false; o.post = ''; o.verified = true; if (!['confirmed', 'snapshot', 'claim', 'upcoming'].includes(o.stage)) o.stage = 'confirmed'; if (c.deadline) o.ends = c.deadline; show = true; }
        } else if (c.status === 'launched') { o.ended = false; o.post = 'trading'; o.stage = 'tokenLive'; show = true; }
        else if (c.status === 'ended') { o.ended = true; o.post = ''; o.stage = 'ended'; show = true; }
      }
      const unv = (!c || c.status === 'pending') && !o.fromVer; if (show) out.push(o); else if (keep(o)) { if (unv) o.unv = true; out.push(o); } else if (all && unv) { o.unv = true; out.push(o); }
    }
    return out;
  }
  return { load, apply, info: () => { const v = load(); return { enforce: v.enforce, n: v.n, updated: v.updated }; } };
}

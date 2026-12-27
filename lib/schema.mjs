// 设定：全部预设关／空白；你填了才生效。（给大家用：每个人自己设）文字在 ui/i18n.mjs（4 种语言）
export const SCHEMA = [
  { g: 'worth', items: [{ k: 'w.fundMin', t: 'num', unit: '$' }, { k: 'w.confirmed', t: 'bool' }, { k: 'w.free', t: 'bool' }, { k: 'w.minSrc', t: 'num' }, { k: 'w.exTypes', t: 'text' }, { k: 'w.noToken', t: 'bool' }] },
  { g: 'notify', items: [{ k: 'n.newWorth', t: 'bool' }, { k: 'n.digest', t: 'time' }, { k: 'n.tasks', t: 'time' }, { k: 'n.deadline', t: 'num' }, { k: 'n.status', t: 'bool' }, { k: 'n.bn', t: 'bool' }] },
  { g: 'sources', items: [{ k: 's.aioOff', t: 'bool' }, { k: 's.dsOff', t: 'bool' }, { k: 's.llamaOff', t: 'bool' }, { k: 's.llamaTvl', t: 'num', unit: '$' }, { k: 's.vcOff', t: 'bool' }, { k: 's.vcList', t: 'text' }, { k: 's.pmOff', t: 'bool' }, { k: 's.bnOff', t: 'bool' }] },
  { g: 'safety', items: [{ k: 'l.newDays', t: 'num' }, { k: 'l.tldWarn', t: 'bool' }] },
  { g: 'general', items: [{ k: 'ui.lang', t: 'sel', opts: ['zh', 'zh-TW', 'en', 'vi', 'ko', 'ja'] }] },
  { g: 'region', items: [{ k: 'u.region', t: 'sel', opts: ['TW', 'CN', 'HK', 'MO', 'SG', 'MY', 'VN', 'KR', 'JP', 'TH', 'PH', 'ID', 'IN', 'AE', 'TR', 'US', 'CA', 'GB', 'AU', 'OTHER'] }, { k: 'u.showBlocked', t: 'bool' }] }, /* 所在地区：项目官方条款禁止的地区，预设不显示 */
];
export const KEYS = new Set(SCHEMA.flatMap((g) => g.items.map((i) => i.k)));
export function validate(k, v) { const it = SCHEMA.flatMap((g) => g.items).find((i) => i.k === k); if (!it) return { ok: false };
  if (v === '' || v == null) return { ok: true, v: '' };
  if (it.t === 'bool') return [0, 1, '0', '1'].includes(v) ? { ok: true, v: +v } : { ok: false };
  if (it.t === 'num') return isFinite(+v) && +v >= 0 ? { ok: true, v: +v } : { ok: false };
  if (it.t === 'sel') return it.opts.includes(v) ? { ok: true, v } : { ok: false };
  if (it.t === 'time') return /^([01]?\d|2[0-3])[:：][0-5]\d$/.test(String(v).trim()) ? { ok: true, v: String(v).trim().replace('：', ':') } : { ok: false };
  return { ok: true, v: String(v).slice(0, 500) }; }

// v1.2.4 决定的单元测试：币安 Alpha 推播、投资方追踪预设关、X 热度 24 小时变化、条款版本与 README 一致、钱包活跃度不再有参考门槛
import { readFileSync } from 'node:fs';
const R = new URL('../', import.meta.url).pathname;
let pass = 0, fail = 0; const ok = (n, c, x = '') => { if (c) { pass++; console.log('✅ ' + n); } else { fail++; console.log('❌ ' + n + ' ' + x); } };
const sv = readFileSync(R + 'server.mjs', 'utf8'); const app = readFileSync(R + 'ui/app.js', 'utf8'); const I = await import(R + 'ui/i18n.mjs');
const L5 = ['zh', 'en', 'vi', 'ko', 'ja'];

/* B 币安 Alpha：TG 推播类别加入 alpha，一样由 n.bn 开关控制 */
{ const { BN_PUSH, parseAnn } = await import(R + 'lib/sources/bnann.mjs');
  ok('B 推播类别含 alpha（也保留原本的 booster／pretge／hodler／launch／airdrop）', ['booster', 'pretge', 'hodler', 'launch', 'airdrop', 'alpha'].every((k) => BN_PUSH.includes(k)));
  ok('B 理财（earn）不推播', !BN_PUSH.includes('earn'));
  const html = '<div class="tgme_widget_message_wrap"><div data-post="binance_announcements/9001"><div class="tgme_widget_message_text js-message_text">Binance Alpha Is the First Platform to Feature XYZ<br>More</div><time datetime="2026-12-03T10:00:00+00:00"></time></div></div>';
  const a = parseAnn(html).list[0]; ok('B 「Binance Alpha」公告解析成 kind=alpha，会被推播', a?.kind === 'alpha' && BN_PUSH.includes(a.kind), JSON.stringify(a));
  ok('B server 推播用 BN_PUSH，且仍在 n.bn 开关底下', /x\.id > SENT\.bn && BN_PUSH\.includes\(x\.kind\)/.test(sv) && /if \(on\('n\.bn'\) && fresh\.length\)/.test(sv));
  ok('B 开关说明五种语言都写到 Alpha（介面跟行为一致）', L5.every((l) => /Alpha/.test(I.t(l, 's:n.bn'))), L5.map((l) => I.t(l, 's:n.bn')).join(' | '));
  ok('B 发现页币安活动说明（中英）也写到 Alpha 会发 TG', /Alpha 活动就发 TG/.test(I.t('zh', 'bnHint')) && /Alpha events on TG/.test(I.t('en', 'bnHint'))); }

/* F 投资方追踪：预设关 */
{ const m = sv.match(/const SET_DEF = \{([^}]*)\}/); ok('F SET_DEF 有 s.vcOff: 1（跟 DropsTab 一致）', m && /'s\.vcOff': 1/.test(m[1]) && /'s\.dsOff': 1/.test(m[1]));
  ok('F 对外连线清单：投资方追踪改成「你自己开启的」（五种语言都不再写「可在设定关闭」）', /你自己开启的投资方追踪/.test(JSON.stringify(I.netOf('zh'))) && /if you turn it on/.test(JSON.stringify(I.netOf('en'))) && L5.every((l) => !/设定关闭|can be turned off in Settings|tắt được trong Cài đặt|설정에서 끌 수 있음|設定でオフ可/.test(JSON.stringify(I.netOf(l))))); }

/* E X 热度：24 小时变化 */
{ const { withHist, d24Of, H24 } = await import(R + 'lib/xheat.mjs'); const H = 3600e3; const T0 = 1_800_000_000_000;
  let it = withHist({ a: { n: 10 } }, {}, T0, 0); ok('E 第一轮：没有 24 小时前的纪录 → d24 null', it.a.d24 === null && it.a.h.length === 1);
  it = withHist({ a: { n: 15 } }, it, T0 + 12 * H, T0); ok('E 12 小时后：还不到 20 小时 → d24 null（不拿 12 小时前冒充 24 小时）', it.a.d24 === null && it.a.h.length === 2);
  it = withHist({ a: { n: 30 } }, it, T0 + 24 * H, T0 + 12 * H); ok('E 24 小时后：d24＝30−10＝20', it.a.d24 === 20, JSON.stringify(it.a));
  it = withHist({ a: { n: 25 } }, it, T0 + 36 * H, T0 + 24 * H); ok('E 36 小时后：跟 12 小时那轮（24 小时前）比＝25−15＝10', it.a.d24 === 10, JSON.stringify(it.a));
  it = withHist({ a: { n: 5 } }, it, T0 + 60 * H, T0 + 36 * H); ok('E 60 小时后：只留 48 小时内的纪录；24 小时前那轮是 36 小时 → 5−25＝−20', it.a.d24 === -20 && it.a.h.every(([t]) => T0 + 60 * H - t <= H24.keepMs), JSON.stringify(it.a));
  it = withHist({ a: { n: 7 } }, { a: { n: 4 } }, T0 + 24 * H, T0); ok('E 旧资料（没有 h）：用上一轮时间＋讨论数补第一笔 → d24＝3', it.a.d24 === 3);
  it = withHist({ a: { n: 7 } }, { a: { n: 4 } }, T0 + 40 * H, T0); ok('E 中间停了 40 小时：没有 20～30 小时前的纪录 → d24 null', it.a.d24 === null);
  ok('E d24Of：空的回 null', d24Of([], T0) === null);
  { let z = withHist({ a: { n: 60, more: true } }, {}, T0, 0); z = withHist({ a: { n: 20 } }, z, T0 + 24 * H, T0); ok('E 24 小时前那轮碰到抓取上限（+）：不显示变化', z.a.d24 === null, JSON.stringify(z.a));
    z = withHist({ a: { n: 10 } }, {}, T0, 0); z = withHist({ a: { n: 60, more: true } }, z, T0 + 24 * H, T0); ok('E 这一轮碰到抓取上限：不显示变化', z.a.d24 === null);
    ok('E 画面：m.more 也不显示 ▲▼', /const xD = \(m\) => \(m\.d24 == null \|\| m\.more \? ''/.test(app)); }
  ok('E server 每轮抓完都套 withHist（存进 xheat.json）', /r\.items = withHist\(r\.items, XH\.items \|\| \{\}, r\.at, XH\.at \|\| 0\)/.test(sv));
  ok('E 发现页：S.xheat 有才显示栏位／排序／卡片（没填金钥＝null）', /\$\{S\.xheat \? `<th title=/.test(app) && /\.concat\(S\.xheat \? \[\['xh', 'sXh'\]\] : \[\]\)/.test(app) && /\$\{S\.xheat \? `<td class="xcT">\$\{xCell\(o\)\}<\/td>` : ''\}/.test(app) && /xheat: CFG\.xKey \? \{/.test(sv));
  ok('E 新字串五种语言都有（xCol／sXh／xColH）', L5.every((l) => ['xCol', 'sXh', 'xColH'].every((k) => I.t(l, k) !== k && I.t(l, k).length > 1))); }

/* 条款：第 8 条加 X 热度第三方说明＋升版；README 中英一字不差 */
{ ok('条款版本升到 2026-12-04.2', /const TERMS_V = '2026-12-04\.2'/.test(sv));
  const t8 = L5.map((l) => I.termsOf(l)[7]); ok('第 8 条（第三方服务）五种语言都加了 X 热度说明', /X 热度资料来自你自己选的第三方服务，该服务与 X 无关，是否符合 X 的条款由你自行判断/.test(t8[0]) && /not affiliated with X/.test(t8[1]) && t8.slice(2).every((x) => /X/.test(x.split(/[.。]/).slice(-2).join(''))), t8.join('\n'));
  const rd = readFileSync(R + 'README.md', 'utf8'); ok('README 中英条款第 8 条＝介面条款', rd.includes('8. ' + I.termsOf('zh')[7]) && rd.includes('8. ' + I.termsOf('en')[7]));
  ok('条款里没有「绕过／规避」字眼', L5.every((l) => !/绕过|繞過|规避|規避|bypass|circumvent|evade|우회|回避/i.test(I.termsOf(l).join('')))); }

/* A 钱包活跃度：拿掉没出处的参考门槛，只显示事实；读不完整标示 */
{ ok('A 没有 REF 门槛常数、没有 aRef 进度条', !/const REF = \{ age: 180/.test(app) && !/aRef/.test(app) && L5.every((l) => I.t(l, 'aRef') === 'aRef'));
  ok('A 不完整：交易数／年龄标 ≥ 和「不完整」', /\(txOk \? '' : '≥'\) \+ a\.tx/.test(app) && /\(a\.firstExact \? '' : '≥'\) \+ a\.ageDays/.test(app));
  ok('A 新字串五种语言都有（aPartial／aPartialH）', L5.every((l) => I.t(l, 'aPartial') !== 'aPartial' && I.t(l, 'aPartialH') !== 'aPartialH')); }

/* D 日历：新字串五种语言齐全 */
{ const K = ['calvList', 'calvMonth', 'cdTitle', 'cdHint', 'cdToday', 'cdWeek', 'cdClaim', 'cdSoon', 'cdNone', 'cdDlUnk', 'cdStartUnk', 'cdClaimFrom', 'cdClaimEnd'];
  ok('D 日历新字串五种语言都有', L5.every((l) => K.every((k) => I.t(l, k) !== k)), L5.flatMap((l) => K.filter((k) => I.t(l, k) === k).map((k) => l + ':' + k)).join(','));
  ok('D 介面文字不出现「绕过／规避」', L5.every((l) => !/绕过|规避|bypass|circumvent/i.test(K.map((k) => I.t(l, k)).join('')))); }

console.log(`v124_features: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

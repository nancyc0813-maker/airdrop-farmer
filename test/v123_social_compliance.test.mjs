// v1.2.3 回归测试（12/3）：
//   ① 录制／汇入／重播遇到 X、Discord 一律不做（两个平台官方禁止自动操作一般帐号，会封号）
//   ② 画面文案不教规避女巫侦测、不出现「同一人／绕过／规避」这类话
//   ③ DropsTab 开关的说明不能让人以为「停用 DropsTab」就全部停了（投资方追踪另有开关）
//   ④ 项目抽屉：地区限制、多号相关的合规句子不放在功能画面（写进免责声明）
// 跑法：node test/v123_social_compliance.test.mjs
import { readFileSync } from 'node:fs';
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c ? '' : String(x).slice(0, 200)); };
const R = new URL('../', import.meta.url).pathname;

// ① 社群平台判断
const RUN = await import(R + 'lib/auto/runner.mjs');
const re = RUN.SOCIAL_RE;
ok('有匯出 SOCIAL_RE', re instanceof RegExp);
for (const h of ['x.com', 'twitter.com', 'mobile.twitter.com', 'discord.com', 'discord.gg', 'ptb.discord.com', 'discordapp.com']) ok(`${h} 视为社群平台`, re.test(h));
for (const h of ['galxe.com', 'xyz.com', 'box.com', 'notdiscord.gg.evil.io', 'discord.com.evil.io', 'ink.xyz', 'x.company']) ok(`${h} 不误判`, !re.test(h));
const src = readFileSync(R + 'lib/auto/runner.mjs', 'utf8');
ok('录制开始前先挡社群网址（recStart → err social）', /isSocial\(host\(url\)\)\) return \{ ok: false, err: 'social' \}/.test(src));
ok('录制中在社群页面上的操作不记录', /if \(isSocial\(host\(top\)\)\) return;/.test(src));
ok('重播：goto 到社群网址 → 停下（social）', /if \(isSocial\(h\)\) return park\(runRec, page, i, 'social'\)/.test(src));
ok('重播：每一步前检查目前页面是不是社群网站', /if \(isSocial\(ch\)\) return park\(runRec, page, i, 'social'\)/.test(src));
ok('汇入任务：起始网址或任何 goto 是社群网址 → 拒绝', /return \{ ok: false, err: 'social' \};/.test(src) && /o\.steps\.some\(\(x\) => x && x\.do === 'goto' && isSocial/.test(src));

// 汇入实际跑一次（不开浏览器、不碰金库）
{ const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const d = mkdtempSync(join(tmpdir(), 'lm123-')); const files = {}; const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
  const fv = { exists: () => true, unlocked: () => true, state: () => ({ accts: [{ a: A1 }] }), claimSigner: () => ({ addrs: () => [A1], unlocked: () => true, ruleOk: () => false, policy: () => ({}) }) };
  const AU = RUN.makeAuto({ dir: d, read: (f, dflt) => (f in files ? JSON.parse(files[f]) : dflt), write: (f, v) => { files[f] = JSON.stringify(v); }, wallets: {}, vault: fv, headless: true });
  ok('实跑：录制 x.com → 不开浏览器、回 social', (await AU.recStart({ key: 'k', name: 'n', url: 'https://x.com/someproject' })).err === 'social');
  ok('实跑：录制 discord.gg 邀请连结 → social', (await AU.recStart({ key: 'k', name: 'n', url: 'https://discord.gg/abc' })).err === 'social');
  ok('实跑：汇入起始网址是 twitter.com → 拒绝', AU.recipeImport({ key: 'k', name: 'n', url: 'https://twitter.com/p', steps: [{ do: 'click', el: { text: 'Follow' } }] }).err === 'social');
  ok('实跑：汇入中途 goto discord.com → 拒绝', AU.recipeImport({ key: 'k', name: 'n', url: 'https://galxe.com/q', steps: [{ do: 'goto', url: 'https://galxe.com/q' }, { do: 'goto', url: 'https://discord.com/invite/x' }] }).err === 'social');
  ok('实跑：一般网站照常可以汇入', AU.recipeImport({ key: 'k', name: 'n', url: 'https://galxe.com/q', steps: [{ do: 'goto', url: 'https://galxe.com/q' }, { do: 'click', el: { text: 'Go' } }] }).ok === true); }

// ② 文案
const I = await import(R + 'ui/i18n.mjs'); const txt = readFileSync(R + 'ui/i18n.mjs', 'utf8');
for (const w of ['归成', '同一人', '看起来像一般', '分别从交易所', '错开（', '规避', '绕过', 'bypass', 'lách', '回避方法', '同一人物']) ok(`文案里没有「${w}」`, !txt.includes(w), w);
const advs = [...txt.matchAll(/"syAdvice": *"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
ok('女巫说明 5 种语言都有', advs.length === 5, advs.length);
ok('女巫说明只讲事实（没有「交易所提领／时间／金额」的建议）', advs.every((a) => !/交易所|提领|错开|金额|exchange|withdraw|different times|amount|sàn|rút|거래소|출금|取引所|出金/.test(a)), advs.join(' | '));
const gapH = [...txt.matchAll(/"aGapH": *"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
ok('随机等待说明 5 种语言都有，且不解释成「避免被认成同一人」', gapH.length === 5 && gapH.every((a) => !/同一|one person|một người|한 사람|同一人物/.test(a)), gapH.join(' | '));
for (const k of ['ap_social', 'ae_social']) { const n = [...txt.matchAll(new RegExp(k + ': *"', 'g'))].length; ok(`${k} 5 种语言都有`, n === 5, n); }

// ②b 开源说明不说过头（12/3 独立审查 M1/M2）：工具本来就会在你核准后签名送出交易，不能说「没有任何转走资产的代码」
for (const w of ['没有任何转走', '不会离开这台电脑', 'nothing that moves', 'never leave this computer', '判成女巫', '被取消资格']) ok(`文案里没有「${w}」`, !txt.includes(w), w);
const osb1 = [...txt.matchAll(/"osB1": *"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
ok('开源说明 5 种语言都写明「只在你核准或设定的自动规则内、上限内送出」', osb1.length === 5 && osb1.every((a) => /核准|approve|phê duyệt|승인|承認/.test(a)), osb1.join(' | '));
const T = I.termsOf ? I.termsOf('zh') : null; if (T) ok('条款第 6 条改成同样说法', JSON.stringify(T).includes('以后自动') && !JSON.stringify(T).includes('没有任何转走'));
ok('条款版本号已更新（文字改了，所有人要重新同意）', /const TERMS_V = '2026-12-0[34]\.[124]'/.test(readFileSync(R + 'server.mjs', 'utf8')));

// ③ DropsTab 开关
const ds = [...txt.matchAll(/'s:s\.dsOff': *'([^']*)'/g)].map((m) => m[1]);
ok('「停用 DropsTab」开关 5 种语言都写明投资方追踪另有开关', ds.length === 5 && ds.every((a) => /投资方|investor|quỹ|투자사|投資家/.test(a)), ds.join(' | '));
const vc = [...txt.matchAll(/'s:s\.vcOff': *'([^']*)'/g)].map((m) => m[1]);
ok('「停用投资方追踪」开关 5 种语言都写明资料来自 DropsTab', vc.length === 5 && vc.every((a) => /DropsTab/.test(a)), vc.join(' | '));

// ④ 抽屉合规句子过滤
const app = readFileSync(R + 'ui/app.js', 'utf8');
ok('抽屉不再显示「地区限制」行', /const rgW = '';/.test(app));
const m = app.match(/const CMPL = (\/.*?\/i);/); ok('有合规句子过滤规则', !!m);
if (m) { const CMPL = eval(m[1]); const cmpl = (x) => String(x || '').split(/(?<=[；;。])/).filter((c) => !CMPL.test(c)).join('').replace(/^[；;，,\s]+|[；;，,\s]+$/g, '');
  ok('过滤：「台湾、美国受限，用 VPN 规避会被取消资格」整句拿掉', cmpl('台湾、中国大陆、美国受限，用 VPN 规避会被取消资格') === '');
  ok('过滤：「同一人控制的多钱包合并计分」整句拿掉', cmpl('同一人控制的多钱包合并计分，刷量会被没收') === '');
  ok('过滤：只拿掉相关分句，其他保留', cmpl('代理购买推理可脚本化；同一人控制的多钱包会被合并计算') === '代理购买推理可脚本化');
  ok('过滤：一般风险句子不受影响', cmpl('永续合约交易有爆仓与亏损风险') === '永续合约交易有爆仓与亏损风险');
  ok('过滤：英文 sybil／region 句子拿掉', cmpl('Not available to US persons.') === '' && cmpl('Sybil wallets are merged.') === ''); }
ok('步骤、风险、自动化说明都有套用过滤', /v\.steps\.filter\(\(x\) => cmpl\(L\(x\)\)\)/.test(app) && /v\.risks\.filter\(\(r\) => cmpl/.test(app) && /cmpl\(L\(v\.auto\)\)/.test(app));

// ⑤ 批准视窗一律有密码栏（v1.2.3）：伺服器 gateAnswer 对任何「是」都回 needProof，所以画面不能再出现只有「这次允许」、没有密码栏的批准视窗（外部钱包／网站白名单会卡住）
ok('伺服器：任何「是」都要金库密码（gateAnswer → needProof／needVault）', /gateAnswer\(id, yes, remember, amount\) \{[\s\S]{0,120}?if \(yes\) return \{ ok: false, err: vault\?\.exists\?\.\(\) \? 'needProof' : 'needVault' \}/.test(src));
ok('画面：每个批准视窗都走有密码栏的版本（gateKey），金库不存在时显示 needVault 提示', /const vx = !!S\.vault\?\.exists; g = \{ \.\.\.g, needProof: g\.needProof \|\| vx, needVault: g\.needVault \|\| !vx \}; return gateKey\(g\);/.test(app));
ok('画面：签名讯息内容（g.text）在密码版视窗也看得到', /function gateKey[\s\S]{0,1400}g\.text \? `<pre class="gTxt">/.test(app));
// ⑥ 插件（ext）模式：网页交易不经过撸毛助手的批准闸门，画面不能显示上限栏让人以为有效（v1.2.3）
ok('ext 是预设模式（DEF.wallet）', /export const DEF = \{ wallet: 'ext'/.test(src));
ok('ext 模式不注入钱包桥（交易由插件自己确认）', /if \(S\.set\.wallet !== 'ext'\) \{ const a = ctx\.addr; await page\.bind\(page\.k\.bindW/.test(src));
ok('画面：ext 模式显示说明、不显示上限栏', /st\.wallet === 'ext' \? `<p class="mute sm aExtNote">/.test(app));
{ const n = [...txt.matchAll(/aExtNote: "/g)].length; ok('aExtNote 5 种语言都有', n === 5, n); }
ok('ext 模式直接交易步骤回 extNoDirect（不误报钱包没准备好）', /if \(S\.set\.wallet === 'ext'\) return \{ ok: false, err: 'extNoDirect' \}/.test(src));
{ const n = [...txt.matchAll(/ae_extNoDirect: "/g)].length; ok('ae_extNoDirect 5 种语言都有', n === 5, n); }
ok('画面：ext 模式不显示「今天已用／上限」', /st\.wallet === 'ext' \? '' \/\* v1\.2\.3：插件模式不经过闸门、不记账/.test(app));
// ⑦ 第一性原理稽核（12/4）：介面／README／条款对每种钱包模式说的保护要跟程式一致
{ const zh = (k) => { const m = txt.match(new RegExp('\\b' + k + '"?: *"((?:[^"\\\\]|\\\\.)*)"')); return m ? m[1] : ''; };
  ok('safety 分模式说明（插件不设上限）', /插件[\s\S]*不设金额上限/.test(zh('safety')));
  ok('safety 不再说「每一笔都先过统一安全闸门」', !/每一笔都先过统一安全闸门/.test(txt));
  ok('aMaxTx 写明是「要密码核准的门槛」', /要密码核准的门槛/.test(zh('aMaxTx')));
  ok('aw_help_okx 写明要金库解锁／记住这台电脑', /记住这台电脑/.test(zh('aw_help_okx')) && /上锁/.test(zh('aw_help_okx')));
  ok('aw_help_baw 不再说支援 EIP-712／脚本交易', !/EIP-712|脚本里写好/.test(zh('aw_help_baw')));
  ok('不再提 TG 核准码', !/TG 核准码|核准码或密码/.test(txt));
  ok('TermiX 模组说明写明不受紧急全停管', /不受撸毛助手的金额上限、核准密码、紧急全停管/.test(txt));
  ok('条款与 osB1 不再说「并在每笔／每天上限内」', !/并在每笔／每天上限内/.test(txt));
  ok('pxNot 不再写「项目方还是有可能看得出来」', !/项目方还是有可能看得出来/.test(txt)); }
{ const rd = readFileSync(new URL('../README.md', import.meta.url), 'utf8'); ok('README 不再说「不做多开防侦测」', !/不做多开防侦测/.test(rd)); ok('README 条款第 6 条已改', !/并在每笔／每天上限内/.test(rd)); }
ok('TERMS_V 已升版（条款改字要重新同意；12/4 第 8 条加 X 热度说明再升到 .2）', /const TERMS_V = '2026-12-04\.2'/.test(readFileSync(new URL('../server.mjs', import.meta.url), 'utf8')));
ok('本地钱包显示金库签章的每天上限', /st\.wallet === 'key' \? t\('aUsedToday', \{ v: usd\(A\.dayUsed \|\| 0\), m: usd\(\+\(S\.vault\?\.policy\?\.maxDayUsd \?\? 30\)\) \}\)/.test(app));
{ const sv = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8'); const gt = readFileSync(new URL('../lib/auto/gate.mjs', import.meta.url), 'utf8');
  ok('币价超过 2 小时当查不到（不拿旧价格算上限）', /Date\.now\(\) - \(\+x\.at \|\| 0\) <= PX_MAX_AGE \? x\.px : null/.test(sv) && /const PX_MAX_AGE = 2 \* 3600e3/.test(sv));
  ok('自动任务用到的原生币（含 OKB、AVAX）都抓价', /\.\.\.Object\.values\(NATIVE_ID\)\]\)\]/.test(sv));
  ok('录制中不显示「以后自动」（gate 两条路径都带 canRem）', (gt.match(/canRem: !!ctx\.recipe\?\.id/g) || []).length === 2 && /g\.level === 'soft' && g\.canRem !== false/.test(app)); }
{ const I2 = await import(R + 'ui/i18n.mjs'); const rd = readFileSync(R + 'README.md', 'utf8');
  for (const l of ['zh', 'en']) { const tm = I2.termsOf(l); ok('README ' + l + ' 条款＝介面条款（逐条一字不差）', tm.every((x, i) => rd.includes((i + 1) + '. ' + x.replace('：', ': ').replace(/^([^:：]+)：/, '$1：')) || rd.includes((i + 1) + '. ' + x))); }
  ok('safety 写明「第一次都要输入金库密码」与本地钱包预设只能测试网', /第一次都要输入金库密码/.test(I2.t('zh', 'safety1')) && /预设只能用测试网/.test(I2.t('zh', 'safety1')));
  ok('对外连线清单列出 OKX／币安命令列', I2.netOf('zh').some((r) => /onchainos/.test(r[1])) && I2.netOf('en').some((r) => /onchainos/.test(r[1])));
  ok('tgGateCode 已删除', !/tgGateCode/.test(txt));
  ok('OKX／币安显示「超过要密码」而非上限', /t\('aUsedGate'/.test(app)); }
console.log(`v123_social_compliance: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

// 女巫风险检查：同一个非交易所地址入金 → 高；自己钱包互转 → 高；同一个交易所 1 小时内 → 中；查不到 → 查不到（不乱判）；
// 速率（逐个查、有间隔）、错误安全处理、只查共用的入金地址。跑法：node test/sybil.test.mjs（不连网：假的 Blockscout）
const L = new URL('../lib/', import.meta.url).pathname; const { analyze, fetchWallet, addrInfo, makeSybil, SYBIL_CHAINS } = await import(L + 'sybil.mjs'); const { CHAINS } = await import(L + 'onchain.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c || x === '' ? '' : String(x).slice(0, 300)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const A = (n) => '0x' + String(n).repeat(40).slice(0, 40); const W1 = A(1), W2 = A(2), W3 = A(3), W4 = A(4), W5 = A(5), W6 = A(6), BOSS = A(9), CEX = A('b'), CEX2 = A('c'), RAND = A('d');
const tx = (from, to, ts, value = '1000', o = {}) => ({ from, to, timeStamp: String(ts), hash: '0x' + (from + to).slice(2, 66), value, isError: '0', ...o });
const T0 = 1700000000;

/* ---------- 纯分析 ---------- */
{ const W = [{ a: W1, first: { from: BOSS, ts: T0 } }, { a: W2, first: { from: BOSS, ts: T0 + 86400 } }, { a: W3, first: { from: RAND, ts: T0 } }];
  const r = analyze(W, { [BOSS]: { kind: 'eoa', name: '' } }); const lv = Object.fromEntries(r.wallets.map((x) => [x.a, x.level]));
  ok('两个钱包第一笔钱来自同一个「一般钱包」→ 高风险', lv[W1] === 'high' && lv[W2] === 'high' && r.wallets.find((x) => x.a === W1).reasons[0].c === 'sameFunder', JSON.stringify(r.wallets));
  ok('入金来源只有自己用 → 没问题（low）', lv[W3] === 'low'); }
{ const W = [{ a: W1, first: { from: CEX, ts: T0 }, links: [{ from: W1, to: W2, ts: T0 + 5 }] }, { a: W2, first: { from: CEX, ts: T0 + 86400 * 3 } }];
  const r = analyze(W, { [CEX]: { kind: 'cex', name: 'Binance 14' } }); const lv = Object.fromEntries(r.wallets.map((x) => [x.a, x.level]));
  ok('自己钱包之间直接转帐 → 两边都高风险（只有一边的纪录看得到也算）', lv[W1] === 'high' && lv[W2] === 'high' && r.wallets.find((x) => x.a === W2).reasons.some((q) => q.c === 'direct' && q.o === W1), JSON.stringify(r.wallets)); }
{ const W = [{ a: W1, first: { from: CEX, ts: T0 } }, { a: W2, first: { from: CEX, ts: T0 + 1800 } }, { a: W3, first: { from: CEX, ts: T0 + 86400 } }];
  const r = analyze(W, { [CEX]: { kind: 'cex', name: 'Binance 14' } }); const lv = Object.fromEntries(r.wallets.map((x) => [x.a, x.level]));
  ok('同一个交易所热钱包、30 分钟内 → 中风险；隔一天的 → 没问题', lv[W1] === 'mid' && lv[W2] === 'mid' && lv[W3] === 'low', JSON.stringify(lv));
  ok('中风险说明有交易所名称、相隔分钟数', r.wallets.find((x) => x.a === W1).reasons[0].name === 'Binance 14' && r.wallets.find((x) => x.a === W1).reasons[0].min === 30); }
{ const W = [{ a: W1, first: null, err: 'needKey' }, { a: W2, first: null, err: '' }, { a: W3, first: { from: BOSS, ts: T0 } }, { a: W4, first: { from: BOSS, ts: T0 + 9e5 } }];
  const r = analyze(W, {}); const lv = Object.fromEntries(r.wallets.map((x) => [x.a, x.level]));
  ok('查不到资料 → 查不到（不乱判）', lv[W1] === 'unknown' && lv[W2] === 'unknown', JSON.stringify(lv));
  ok('共用入金地址但查不到它是不是交易所 → 列出原因、等级「查不到」', lv[W3] === 'unknown' && r.wallets.find((x) => x.a === W3).reasons[0].c === 'sameFunderUnk', JSON.stringify(r.wallets.find((x) => x.a === W3))); }
{ const r = analyze([{ a: W1, first: { from: W2, ts: T0 } }, { a: W2, first: { from: RAND, ts: T0 } }]); ok('第一笔钱是自己另一个钱包给的 → 高风险', r.wallets.every((x) => x.level === 'high'), JSON.stringify(r.wallets)); }
{ const r = analyze([{ a: W1, first: { from: CEX2, ts: T0 } }, { a: W2, first: { from: CEX2, ts: T0 + 60 } }], { [CEX2]: { kind: 'svc', name: 'Orbiter Finance: Bridge' } }); ok('同一个有标签的服务（跨链桥等，很多人共用）1 小时内 → 中风险，不当成同一人', r.wallets.every((x) => x.level === 'mid') && r.wallets[0].reasons[0].svc === true); }

/* ---------- 假 Blockscout ---------- */
const c = CHAINS.find((x) => x.k === 'eth'); let calls = []; let mode = {};
const DATA = { [W1]: { early: [tx(BOSS, W1, T0), tx(W1, W2, T0 + 100)], int: [], recent: [tx(W1, W2, T0 + 100)], tok: [] }, [W2]: { early: [tx(BOSS, W2, T0 + 50)], int: [], recent: [], tok: [] }, [W5]: { early: [tx(W5, RAND, T0)], int: [{ from: CEX, to: W5, timeStamp: String(T0 - 10), transactionHash: '0x1', value: '5', isError: '0' }], recent: [], tok: [] }, [W6]: { early: [tx(CEX, W6, T0, '0'), tx(RAND, W6, T0 + 9, '7', { isError: '1' })], int: [], recent: [], tok: [] } };
const fake = async (url) => { calls.push({ url, t: Date.now() }); const u = new URL(url); if (mode.down) return new Response('err', { status: 503 }); if (mode.rate) return new Response(JSON.stringify({ message: 'NOTOK', result: 'Max rate limit reached' }), { status: 200 });
  if (u.pathname.includes('/api/v2/addresses/')) { const a = u.pathname.split('/').pop(); return new Response(JSON.stringify(a === BOSS ? { hash: a, is_contract: false, name: null, public_tags: [], metadata: { tags: [] } } : { hash: a, is_contract: false, name: null, public_tags: [{ display_name: 'Binance 14', label: 'binance' }] })); }
  const a = u.searchParams.get('address'); const act = u.searchParams.get('action'); const sort = u.searchParams.get('sort'); const d = DATA[a]; if (!d) return new Response(JSON.stringify({ message: 'No transactions found', result: [] }));
  const k = act === 'txlistinternal' ? 'int' : act === 'tokentx' ? 'tok' : sort === 'asc' ? 'early' : 'recent'; return new Response(JSON.stringify({ message: 'OK', result: d[k] })); };
{ const w = await fetchWallet(c, W1, { fetchImpl: fake, gapMs: 30 }); ok('抓钱包：第一笔入金＝第一笔「转进来、有金额、没失败」的', w.first?.from === BOSS && w.first.ts === T0, JSON.stringify(w));
  ok('抓钱包：每个请求之间有间隔（不狂打 API）', calls.slice(1).every((x, i) => x.t - calls[i].t >= 25) && calls.length === 4, calls.map((x) => x.t - calls[0].t).join(','));
  ok('抓钱包：没金钥时用 Blockscout 免费网址', calls.every((x) => x.url.startsWith('https://eth.blockscout.com/api?'))); calls = [];
  const w5 = await fetchWallet(c, W5, { fetchImpl: fake, gapMs: 0 }); ok('抓钱包：内部交易（合约转进来）也算入金', w5.first?.from === CEX, JSON.stringify(w5.first));
  const w6 = await fetchWallet(c, W6, { fetchImpl: fake, gapMs: 0 }); ok('抓钱包：金额 0、失败的交易不算入金', w6.first === null, JSON.stringify(w6.first));
  const w0 = await fetchWallet(c, W3, { fetchImpl: fake, gapMs: 0 }); ok('抓钱包：没有任何交易 → 没有入金（之后显示查不到）', w0.first === null && !w0.err);
  mode = { down: true }; const wd = await fetchWallet(c, W1, { fetchImpl: fake, gapMs: 0 }); ok('Blockscout 掛了 → 回错误代码、不丢例外', wd.err === 'HTTP 503' && wd.first === null, JSON.stringify(wd));
  mode = { rate: true }; const wr = await fetchWallet(c, W1, { fetchImpl: fake, gapMs: 0 }); ok('被限流 → rate', wr.err === 'rate', JSON.stringify(wr)); mode = {};
  const nk = await fetchWallet(CHAINS.find((x) => x.k === 'base'), W1, { fetchImpl: fake }); ok('没有免费网址的链、没金钥 → needKey（不乱打）', nk.err === 'needKey');
  await fetchWallet(CHAINS.find((x) => x.k === 'base'), W1, { key: 'proapi_x', fetchImpl: fake, gapMs: 0 }); ok('有金钥 → 用 api.blockscout.com/<链 ID>', calls.at(-1).url.startsWith('https://api.blockscout.com/8453/api?apikey=proapi_x&'));
  ok('地址标签：交易所热钱包', (await addrInfo(c, CEX, { fetchImpl: fake })).kind === 'cex'); ok('地址标签：没标签的一般钱包', (await addrInfo(c, BOSS, { fetchImpl: fake })).kind === 'eoa');
  const slow = async (url, o) => new Promise((ok2, no) => { o.signal.addEventListener('abort', () => no(Object.assign(new Error('t'), { name: 'TimeoutError' }))); });
  ok('每个请求都有逾时（AbortSignal）', await Promise.race([fetchWallet(c, W1, { fetchImpl: async (u, o) => { ok('请求带 signal', !!o.signal); throw Object.assign(new Error('x'), { name: 'TimeoutError' }); }, gapMs: 0 }).then((w) => w.err === 'timeout'), sleep(3000).then(() => false)])); }

/* ---------- 背景执行（手动按才跑） ---------- */
{ const store = {}; calls = []; const own = [W1, W2, W3];
  const S = makeSybil({ read: (f, d) => store[f] ?? d, write: (f, v) => { store[f] = v; }, addrs: () => own, fetchImpl: fake, gapMs: 5 });
  ok('建立后不会自己去查', calls.length === 0 && !S.state().busy);
  ok('不支援的链（BSC 不在 Blockscout）→ 拒绝', S.start('bsc').err === 'badChain' && !SYBIL_CHAINS.includes('bsc'));
  ok('开始检查', S.start('eth').ok); ok('检查中再按 → busy', S.start('eth').err === 'busy');
  for (let i = 0; i < 100 && S.state().busy; i++) await sleep(50); const st = S.state(); const lv = Object.fromEntries((st.res?.wallets || []).map((x) => [x.a, x.level]));
  ok('结果：W1、W2 同一个一般钱包入金＋互转 → 高；W3 没交易 → 查不到', lv[W1] === 'high' && lv[W2] === 'high' && lv[W3] === 'unknown' && st.done === 3 && st.total === 3, JSON.stringify(st));
  ok('只查「两个以上钱包共用」的入金地址的标签', calls.filter((x) => x.url.includes('/api/v2/addresses/')).length === 1);
  ok('结果存进 data/sybil.json（重开还看得到）', store['sybil.json']?.res?.wallets?.length === 3);
  const S2 = makeSybil({ read: (f, d) => store[f] ?? d, write: () => {}, addrs: () => [], fetchImpl: fake }); ok('重开后读得到上次结果', S2.state().res?.wallets?.length === 3); ok('金库没钱包 → noAcct', S2.start('eth').err === 'noAcct');
  const S3 = makeSybil({ read: () => ({}), write: (f, v) => { store.s3 = v; }, addrs: () => own, fetchImpl: fake }); S3.start('base'); for (let i = 0; i < 40 && S3.state().busy; i++) await sleep(25); ok('要金钥的链没金钥 → needKey、不打 API', S3.state().err === 'needKey'); }
/* 审查中-4：资料不完整（部分查询失败）→ 不确定，不能显示「低」 */
{ const r = analyze([{ a: W1, first: { from: RAND, ts: T0 }, partial: true }, { a: W2, first: { from: CEX, ts: T0 } }]); const lv = Object.fromEntries(r.wallets.map((x) => [x.a, x.level]));
  ok('有查询失败（partial）、没找到问题 → 不确定（unknown），不是低', lv[W1] === 'unknown' && r.wallets.find((x) => x.a === W1).reasons.some((q) => q.c === 'partial'), JSON.stringify(lv));
  ok('资料完整、没找到问题 → 照样是低', lv[W2] === 'low', JSON.stringify(lv)); }
{ const r = analyze([{ a: W1, first: { from: W2, ts: T0 }, partial: true }, { a: W2, first: { from: RAND, ts: T0 } }]); ok('资料不完整但已经抓到互转 → 照样高风险（不会被降成不确定）', r.wallets.every((x) => x.level === 'high'), JSON.stringify(r.wallets.map((x) => x.level))); }
{ const fake = async (url) => ({ status: /action=tokentx/.test(url) ? 500 : 200, text: async () => JSON.stringify({ status: '1', message: 'OK', result: /sort=asc&page=1&offset=100/.test(url) ? [tx(RAND, W1, T0)] : [] }), ok: !/action=tokentx/.test(url) });
  const w = await fetchWallet(CHAINS.find((c) => c.k === 'eth'), W1, { fetchImpl: fake, gapMs: 0 }); const r = analyze([w]);
  ok('真的抓取流程：代币转帐那一项失败 → 标成 partial → 不确定', w.partial === true && r.wallets[0].level === 'unknown', JSON.stringify({ p: w.partial, lv: r.wallets[0].level, e: w.err })); }
ok('SYBIL_CHAINS 不含 BSC（画面要注明不支援）', !SYBIL_CHAINS.includes('bsc'), JSON.stringify(SYBIL_CHAINS));
{ const ui = (await import('node:fs')).readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8'); const I = await import(new URL('../ui/i18n.mjs', import.meta.url).href);
  ok('画面：女巫检查区块有「不支援 BSC」说明，五种语言都有翻译', /t\('syNoBsc'\)/.test(ui) && ['zh', 'en', 'vi', 'ko', 'ja'].every((l) => I.t(l, 'syNoBsc') !== 'syNoBsc' && /BSC/.test(I.t(l, 'syNoBsc'))));
  ok('画面：不确定的文字五种语言都有（不是「查不到」／「低」）', ['zh', 'en', 'vi', 'ko', 'ja'].every((l) => I.t(l, 'sy_unknown') !== I.t(l, 'sy_low') && I.t(l, 'syR_partial') !== 'syR_partial') && I.t('zh', 'sy_unknown') === '不确定'); }
console.log(`sybil: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

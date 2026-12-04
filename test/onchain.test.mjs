// 链上活跃度（lib/onchain.mjs）纯函数＋BSC 读取逻辑的单元测试：不连网，用假的 NodeReal／Blockscout 回应
// 重点：读不完整时不能给「看起来很准」的数字（总数要标不完整、钱包年龄没验证就不显示）
const R = new URL('../lib/', import.meta.url).pathname;
const { summarize, bscTx, scanWallet, autoDone, CHAINS } = await import(R + 'onchain.mjs');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { if (c) { pass++; console.log('✅ ' + n); } else { fail++; console.log('❌ ' + n + ' ' + x); } };
const A = '0x' + 'ab'.repeat(20); const DAY = 86400e3; const NOW = Date.now();
const D = (n) => NOW - n * DAY;

/* ---------- summarize ---------- */
{ const s = summarize({});
  ok('空的扫描：0 笔、没有年龄、算完整', s.act.tx === 0 && s.act.ageDays === null && s.act.firstExact === true && s.act.txExact === true && s.chains.length === 0); }
{ const scan = { eth: { full: true, total: 3, totalOk: true, items: [{ h: '1', to: '0xc1', ts: D(10) }, { h: '2', to: '0xc1', ts: D(10) + 1000 }, { h: '3', to: '0xc2', ts: D(400) }] } };
  const s = summarize(scan); const a = s.act;
  ok('读到底：交易数＝总数、年龄＝第一笔到今天', a.tx === 3 && a.ageDays === 400 && a.firstExact && a.txExact, JSON.stringify(a));
  ok('活跃天数：同一天两笔只算一天', a.days === 2, a.days);
  ok('互动合约数：不重复', a.contracts === 2 && s.contracts.length === 2);
  ok('每链明细带 txExact／firstOk', s.chains[0].txExact === true && s.chains[0].firstOk === true); }
{ const scan = { eth: { full: false, total: 0, totalOk: false, first: 0, items: [{ h: '1', to: '0xc1', ts: D(5) }] } };
  const a = summarize(scan).act;
  ok('没读到底、也没有总数：标不完整（txExact=false），年龄不确定（firstExact=false）', a.txExact === false && a.firstExact === false, JSON.stringify(a)); }
{ const scan = { eth: { full: false, total: 900, totalOk: true, first: D(800), items: [{ h: '1', to: '0xc1', ts: D(5) }] } };
  const a = summarize(scan).act;
  ok('没读到底，但浏览器给了总数、另外查到第一笔：总数可信、年龄可信', a.tx === 900 && a.txExact && a.firstExact && a.ageDays === 800, JSON.stringify(a)); }
{ const scan = { eth: { full: true, total: 2, totalOk: true, items: [{ h: '1', to: '0xc1', ts: D(3) }, { h: '2', to: '0xc1', ts: D(4) }] }, bsc: { full: false, total: 5, totalOk: false, first: 0, err: 'HTTP 500', items: [{ h: 'b1', to: '0xd1', ts: D(2) }] } };
  const s = summarize(scan); const a = s.act;
  ok('有一条链这次查询失败（用旧资料）：整体标不完整', a.txExact === false && a.firstExact === false, JSON.stringify(a));
  ok('每链明细：失败那条链 txExact=false，其他链照样 true', s.chains.find((c) => c.k === 'bsc').txExact === false && s.chains.find((c) => c.k === 'eth').txExact === true); }
{ const scan = { eth: { full: true, total: 2, totalOk: true, items: [{ h: '1', to: '0xc1', ts: D(3), fee: 0.001 }, { h: '2', to: '0xc1', ts: D(4), fee: 0.002, bad: 1 }] } };
  const s = summarize(scan);
  ok('失败的交易：手续费照算，但不算活跃、不算互动', s.act.days === 1 && s.chains[0].contracts === 1 && Math.abs(s.chains[0].fee - 0.003) < 1e-12 && s.act.fees.Ethereum > 0.0029); }
{ const scan = { sol: { full: true, total: 3, hist: [D(1), D(2), D(30)], items: [{ h: 's', to: 'Prog1', ts: D(1) }] } };
  const a = summarize(scan).act;
  ok('Solana：活跃天用历史签名时间算', a.days === 3 && a.tx === 3 && a.txExact, JSON.stringify(a)); }

/* ---------- autoDone ---------- */
{ const periodOf = (f, d) => (f === 'daily' ? d.toISOString().slice(0, 10) : 'x');
  const scan = { eth: { items: [{ h: '1', to: '0xc1', ts: NOW - 1000 }, { h: '2', to: '0xc9', ts: NOW - 1000, bad: 1 }] } };
  ok('任务绑合约：今天有互动＝完成', autoDone({ freq: 'daily', bind: { chain: 'eth', to: '0xc1' } }, scan, periodOf) === new Date().toISOString().slice(0, 10));
  ok('任务绑合约：只有失败的交易＝不算完成', autoDone({ freq: 'daily', bind: { chain: 'eth', to: '0xc9' } }, scan, periodOf) === null);
  ok('没绑合约：不判断', autoDone({ freq: 'daily' }, scan, periodOf) === null); }

/* ---------- BSC（假的 NodeReal） ---------- */
function fakeNR({ nonce, txs, pageSize = 100, history = null, archive = true, failAsc = false, failNonce = false, dropAfter = Infinity }) {
  const calls = []; const keys = new Map();
  const f = async (url, opt) => { const b = JSON.parse(opt.body); calls.push(b); const res = (r) => ({ ok: true, status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, result: r }) });
    if (b.method === 'eth_getTransactionCount') { const [, tag] = b.params; if (failNonce) return { ok: false, status: 500, text: async () => 'x' }; if (tag === 'latest') return res('0x' + nonce.toString(16)); if (!archive) return { ok: true, status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, error: { message: 'missing trie node' } }) }; const bn = parseInt(tag, 16); return res('0x' + txs.filter((x) => x.bn <= bn).length.toString(16)); }
    if (b.method === 'nr_getAssetTransfers') { const p = b.params[0]; const max = parseInt(p.maxCount, 16); const src = (history || txs); const list = p.order === 'asc' ? [...src].sort((a, c) => a.bn - c.bn) : [...src].sort((a, c) => c.bn - a.bn);
      if (p.order === 'asc' && failAsc) return { ok: false, status: 500, text: async () => 'x' };
      const off = p.pageKey ? keys.get(p.pageKey) : 0; if (p.pageKey && off == null) return { ok: true, status: 200, text: async () => JSON.stringify({ jsonrpc: '2.0', id: 1, error: { message: 'invalid pageKey' } }) };
      const lim = Math.min(max, pageSize); const end = Math.min(off + lim, list.length, dropAfter); const out = list.slice(off, end); let pk = null; if (end < Math.min(list.length, dropAfter)) { pk = 'k' + Math.random().toString(36).slice(2); keys.set(pk, end); }
      return res({ pageKey: pk, transfers: out.map((x) => ({ category: 'external', blockNum: '0x' + x.bn.toString(16), from: A, to: x.to, hash: x.h, blockTimeStamp: Math.floor(x.ts / 1000), gasPrice: 1e9, gasUsed: 21000, receiptsStatus: x.bad ? 0 : 1 })) }); }
    return { ok: false, status: 404, text: async () => '' }; };
  f.calls = calls; return f; }
const mk = (n, startDaysAgo = 500) => Array.from({ length: n }, (_, i) => ({ h: '0xh' + i, bn: 1000 + i * 10, to: '0xc' + (i % 7), ts: D(startDaysAgo) + i * 3600e3 }));

{ const txs = mk(30); const f = fakeNR({ nonce: 30, txs });
  const r = await bscTx(A, 'K', f);
  ok('BSC 少量交易：一页读完、full、总数＝nonce、年龄＝最旧那笔', r.full && r.total === 30 && r.totalOk && r.items.length === 30 && r.first === Math.floor(txs[0].ts / 1000) * 1000, JSON.stringify({ full: r.full, total: r.total, n: r.items.length, first: r.first }));
  ok('BSC 请求用官方文件的参数（fromAddress／order／maxCount／category external）', f.calls.some((c) => c.method === 'nr_getAssetTransfers' && c.params[0].fromAddress === A && c.params[0].order === 'desc' && /^0x/.test(c.params[0].maxCount) && c.params[0].category.join() === 'external'));
  ok('BSC 手续费＝gasPrice×gasUsed', Math.abs(r.items[0].fee - 21000e9 / 1e18) < 1e-15);
  const s = summarize({ bsc: { at: NOW, ...r } }).act; ok('BSC 读完：活跃度不标不完整', s.txExact && s.firstExact && s.tx === 30); }
{ const txs = mk(1500); const f = fakeNR({ nonce: 1500, txs });
  const r = await bscTx(A, 'K', f);
  ok('BSC 很多交易：第一次最多读 10 页（1000 笔），没读完', !r.full && r.items.length === 1000 && r.total === 1500 && !!r.next, JSON.stringify({ full: r.full, n: r.items.length }));
  ok('BSC 没读完：用 order asc 找最旧那笔，并用前一个区块 nonce＝0 验证，验证过才当年龄', r.first === Math.floor(txs[0].ts / 1000) * 1000 && f.calls.some((c) => c.method === 'eth_getTransactionCount' && c.params[1] === '0x' + (txs[0].bn - 1).toString(16)));
  const a = summarize({ bsc: { at: NOW, ...r } }).act; ok('BSC 没读完但有 nonce：总数 1500 可信、年龄可信', a.tx === 1500 && a.txExact && a.firstExact && a.ageDays === 500, JSON.stringify(a));
  let r2 = await bscTx(A, 'K', f, r); ok('BSC 第二次：从上次停的地方接着往回读（之后每次最多 3 页）', !r2.full && r2.items.length === 1300, JSON.stringify({ full: r2.full, n: r2.items.length }));
  r2 = await bscTx(A, 'K', f, r2); ok('BSC 第三次：读完就 full、不再翻页', r2.full && r2.items.length === 1500 && !r2.next, JSON.stringify({ full: r2.full, n: r2.items.length }));
  const txs3 = [...txs, { h: '0xnew', bn: 99999, to: '0xc1', ts: NOW - 1000 }]; const f3 = fakeNR({ nonce: 1501, txs: txs3 }); const r3 = await bscTx(A, 'K', f3, r2);
  ok('BSC 之后：只抓新的（遇到存过的就停），只花 1 页', r3.full && r3.items.length === 1501 && r3.items[0].h === '0xnew' && f3.calls.filter((c) => c.method === 'nr_getAssetTransfers').length === 1, f3.calls.length); }
{ const txs = mk(1500); const f = fakeNR({ nonce: 1500, txs, archive: false });
  const r = await bscTx(A, 'K', f);
  ok('BSC 没读完、节点不给旧区块状态（验证不了第一笔）：年龄不显示，不拿没验证的那笔当年龄', r.first === 0 && !r.full);
  const a = summarize({ bsc: { at: NOW, ...r } }).act; ok('→ 活跃度：年龄 null（画面显示「不完整」），总数照 nonce', a.ageDays === null && a.firstExact === false && a.tx === 1500 && a.txExact, JSON.stringify(a)); }
{ const txs = mk(1500); const old = { h: '0xold', bn: 5, to: '0xc1', ts: D(900) }; const f = fakeNR({ nonce: 1501, txs: [old, ...txs], history: txs });
  const r = await bscTx(A, 'K', f);
  ok('BSC asc 回传的「最旧那笔」其实不是第一笔（前一块 nonce≠0）：不采用', r.first === 0, r.first); }
{ const txs = mk(120); const f = fakeNR({ nonce: 200, txs, dropAfter: 120 });
  const r = await bscTx(A, 'K', f);
  ok('BSC 节点说没有下一页，但笔数比 nonce 少：不能当成读到底', !r.full && r.items.length === 120 && r.total === 200, JSON.stringify({ full: r.full, n: r.items.length }));
  const a = summarize({ bsc: { at: NOW, ...r } }).act; ok('→ 交易数照 nonce＝200（可信），年龄要另外验证', a.tx === 200 && a.txExact); }
{ const txs = mk(120); const f = fakeNR({ nonce: 0, txs, failNonce: true, failAsc: true });
  const r = await bscTx(A, 'K', f);
  ok('BSC 读不到 nonce：总数只算读到的、标不完整（totalOk=false）', r.totalOk === false && r.total === 120 && r.full === true);
  const r2 = await bscTx(A, 'K', fakeNR({ nonce: 0, txs: mk(1500), failNonce: true, failAsc: true }));
  const a = summarize({ bsc: { at: NOW, ...r2 } }).act; ok('BSC 读不到 nonce 又没读完：交易数标 ≥／不完整，年龄不显示', a.txExact === false && a.ageDays === null && a.tx === 1000, JSON.stringify(a)); }
{ const f = fakeNR({ nonce: 0, txs: [] }); const r = await bscTx(A, 'K', f);
  ok('BSC 从没送出交易：nonce 0 就不再翻页', r.full && r.items.length === 0 && r.total === 0 && !f.calls.some((c) => c.method === 'nr_getAssetTransfers')); }
{ const txs = mk(1500); const f = fakeNR({ nonce: 1500, txs }); const r = await bscTx(A, 'K', f); const bad = { ...r, next: 'expired-key' };
  const r2 = await bscTx(A, 'K', f, bad); ok('BSC 翻页钥匙过期：不当掉，下次从头重读', !r2.full && r2.next === null && r2.items.length === 1000);
  const r3 = await bscTx(A, 'K', f, r2); ok('→ 再下一次：从最新那页重读到底（不会卡住）', r3.items.length === 1500 && r3.full, JSON.stringify({ n: r3.items.length, full: r3.full })); }
{ const old = { fv: undefined, items: [{ h: '0xh1', to: '0xc1', ts: D(1) }] }; const f = fakeNR({ nonce: 3, txs: mk(3) }); const r = await bscTx(A, 'K', f, old);
  ok('旧格式（只存过最近 50 笔）：当作第一次重读', r.fv === 3 && r.items.length === 3 && r.full); }
{ let threw = ''; try { await bscTx(A, '', fakeNR({ nonce: 1, txs: mk(1) })); } catch (e) { threw = e.message; } ok('BSC 没金钥：needKey', threw === 'needKey'); }
{ const f = fakeNR({ nonce: 3, txs: mk(3) }); const r = await scanWallet(A, { keys: { nr: 'K' }, fetchImpl: async (u, o) => (String(u).includes('nodereal') ? f(u, o) : { ok: false, status: 401, text: async () => '' }) });
  ok('scanWallet：BSC 结果带 full／total／totalOk（不再只有 items）', r.bsc && r.bsc.full === true && r.bsc.total === 3 && r.bsc.totalOk === true && r.bsc.fv === 3, JSON.stringify(r.bsc).slice(0, 200));
  ok('scanWallet：没 Blockscout 金钥、又不是免费浏览器的链＝needKey', r.base?.err === 'needKey'); }
ok('CHAINS 有 BSC（NodeReal）', CHAINS.some((c) => c.k === 'bsc' && c.nodereal));

console.log(`onchain: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

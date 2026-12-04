// 日志遮罩测试语料：每一种「私钥／助记词／keystore」写法都要被遮掉；一般日志不能被误遮。每次更新都要跑：node test/redact.test.mjs
// 语料用的都是公开测试资料（Hardhat 测试助记词与私钥、随机产生的假资料），不是任何人的真钱包。
const L = new URL('../lib/', import.meta.url).pathname; const { redact, redactDeep } = await import(L + 'redact.mjs'); const E = await import(L + 'evm.mjs'); const { safeErr } = await import(L + 'safeerr.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else { F++; console.log('FAIL', n, '→', String(x).slice(0, 200)); } };
const HH = 'test test test test test test test test test test test junk'; const PKH = 'ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const M24 = E.newMnemonic(); const M12 = 'abandon ability able about above absent absorb abstract absurd abuse access accident'; const W = M24.split(' ');
const pkB = Buffer.from(PKH, 'hex'); const sol = (() => { const A = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; let s = ''; for (let i = 0; i < 88; i++) s += A[(i * 7 + 3) % 58]; return s; })();
/* 每一条：[名称, 文字, 不能留下的片段] */
const BAD = [
  ['hex 私钥 0x', `key=0x${PKH}`, PKH.slice(8, 40)], ['hex 私钥 无 0x', `pk ${PKH} end`, PKH.slice(8, 40)], ['hex 私钥 大写', PKH.toUpperCase(), PKH.toUpperCase().slice(8, 40)],
  ['hex 私钥 换行拆两半', `0x${PKH.slice(0, 32)}\n${PKH.slice(32)}`, PKH.slice(0, 32)], ['hex 私钥 空白拆四段', PKH.match(/.{16}/g).join(' '), PKH.slice(0, 16)], ['hex 私钥 JSON 字串阵列', JSON.stringify(PKH.match(/.{16}/g)), PKH.slice(16, 32)],
  ['助记词 空白', `seed: ${HH}`, 'test test test test'], ['助记词 24 字', M24, W.slice(3, 9).join(' ')], ['助记词 12 字（abandon 系列）', M12, 'ability able about above'],
  ['助记词 换行', W.join('\n'), W.slice(2, 6).join('\n')], ['助记词 编号', W.map((w, i) => `${i + 1}. ${w}`).join(' '), W[4]], ['助记词 编号＋换行', W.map((w, i) => `${i + 1}) ${w}`).join('\n'), W[6]],
  ['助记词 JSON 阵列', JSON.stringify(W), W[5]], ['助记词 逗号', W.join(', '), W.slice(1, 4).join(', ')], ['助记词 大写', HH.toUpperCase(), 'TEST TEST TEST TEST'], ['助记词 夹在句子里', `error importing "${HH}" failed`, 'test test test test'],
  ['助记词 漏一半（12 字中 10 字）', W.slice(0, 10).join(' '), W.slice(2, 8).join(' ')],
  ['位元组阵列', JSON.stringify([...pkB]), JSON.stringify([...pkB]).slice(1, 40)], ['Uint8Array JSON 化', JSON.stringify(Object.fromEntries([...pkB].map((b, i) => [String(i), b]))), '"5":'],
  ['keystore', JSON.stringify({ crypto: { ciphertext: 'aa'.repeat(32), cipherparams: { iv: 'bb'.repeat(16) }, kdfparams: { salt: 'cc'.repeat(32) }, mac: 'dd'.repeat(32) } }), 'aaaaaaaaaaaaaaaa'],
  ['Solana base58 私钥', `sol=${sol}`, sol.slice(10, 50)], ['xprv', 'xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi', 'QTDL4LXw2F7HEK3w'],
  ['WIF', '5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ', 'rMjxEXxiPuD5BDku'],
];
for (const [n, s, frag] of BAD) { const r = redact(s); ok('遮掉：' + n, !r.includes(frag) && r !== s, r); }
/* 不能误遮：正常日志 */
const GOOD = ['[2026-12-02 10:00:00] 自动任务 完成 · deepbook', 'vault: exported (pk) 0x…2266', 'gate: tx ok 0x…a1b2c3 chain 56', 'airdrops.io 120 · DropsTab 88 · DefiLlama 300', 'Please sign in to claim your reward and check back tomorrow for more tasks', '钱包 0x70997970C51812dc3A010C7d01b50e0d17dc79C8 余额 0.1 BNB'];
for (const s of GOOD) ok('不误遮：' + s.slice(0, 30), redact(s) === s, redact(s));
/* 物件版、错误代码 */
ok('redactDeep 物件里的字串也遮', !JSON.stringify(redactDeep({ a: [{ note: 'k ' + PKH }], m: HH })).match(/test test test|ac0974bec39a17e3/));
ok('safeErr 只回代码：错误讯息夹私钥也不回原文', !safeErr(new Error('bad key ' + PKH)).includes(PKH.slice(0, 10)) && !safeErr(new Error(HH)).includes('test test'));
/* evm.mjs 的错误：不夹带输入 */
for (const [n, f] of [['parsePk', () => E.parsePk('0x' + 'g'.repeat(64))], ['normMnemonic', () => E.normMnemonic(HH.replace('junk', 'test'))], ['typedHash', () => E.typedHash({ types: {}, primaryType: 'X', message: { k: PKH } })]]) { try { f(); ok(n + ' 应该丢错', false); } catch (e) { ok(n + ' 错误讯息不含输入', !String(e.message + e.stack).includes('gggg') && !String(e.message).includes('test test') && !String(e.message).includes(PKH.slice(0, 10)), e.message); } }
console.log(`redact: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

// 统一动作闸门 actionGate：每一条规则一个以上的测试（模拟 RPC＋真的金库＋真的签名），外加「只有闸门能签名」的结构检查。
// 跑法：node test/gate.test.mjs（不连网；端到端链上实测在 test/e2e_anvil.mjs）
import { mkdtempSync, rmSync, readFileSync, readdirSync, statSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const ROOT = new URL('..', import.meta.url).pathname; const L = ROOT + 'lib/';
const { makeVault } = await import(L + 'vault.mjs'); const { makeGate, toUnits, fromUnits } = await import(L + 'auto/gate.mjs'); const E = await import(L + 'evm.mjs'); const { SELS } = await import(L + 'auto/calldata.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else { F++; console.log('FAIL', n, '→', String(x).slice(0, 300)); } };
const HH = 'test test test test test test test test test test test junk'; const PW = 'gate test pass 1';
const A0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', EVIL = '0x000000000000000000000000000000000000bad1', USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', NFT = '0xdf7952b35f24acf7fc0487d01c8d5690a60dba07', P2 = '0x000000000022d473030f116ddee9f6b43ac78ba3', DAPP = '0x10ed43c718714eb63d5aa57b78b54704e256024e';
const MAX = (1n << 256n) - 1n; const w = (v) => BigInt(v).toString(16).padStart(64, '0'); const ad = (a) => a.toLowerCase().slice(2).padStart(64, '0');
const call = (sel, ...words) => sel + words.join('');
const approve = (sp, amt) => call(SELS.approve, ad(sp), w(amt)); const transfer = (to, amt) => call(SELS.transfer, ad(to), w(amt));
function multicall(inner) { const n = inner.length; let head = w(32) + w(n); let off = n * 32; const tails = []; for (const d of inner) { const b = d.slice(2); head += w(off); const t = w(b.length / 2) + b.padEnd(Math.ceil(b.length / 64) * 64, '0'); tails.push(t); off += t.length / 2; } return SELS.multicall + head.slice(0) + tails.join(''); }
function aggregate3(calls) { const n = calls.length; let s = w(32) + w(n); const tuples = []; let off = n * 32; const heads = []; for (const [t, d] of calls) { const b = d.slice(2); const tuple = ad(t) + w(1) + w(96) + w(b.length / 2) + b.padEnd(Math.ceil(b.length / 64) * 64, '0'); heads.push(w(off)); tuples.push(tuple); off += tuple.length / 2; } return SELS.aggregate3 + s + heads.join('') + tuples.join(''); }
/* RLP 解码（只给测试看签出来的交易内容） */
function rlpDec(b, i = 0) { const x = b[i]; if (x < 0x80) return [b.slice(i, i + 1), i + 1]; if (x < 0xb8) return [b.slice(i + 1, i + 1 + x - 0x80), i + 1 + x - 0x80]; if (x < 0xc0) { const ll = x - 0xb7; const l = Number(BigInt('0x' + Buffer.from(b.slice(i + 1, i + 1 + ll)).toString('hex'))); return [b.slice(i + 1 + ll, i + 1 + ll + l), i + 1 + ll + l]; } let l, s; if (x < 0xf8) { l = x - 0xc0; s = i + 1; } else { const ll = x - 0xf7; l = Number(BigInt('0x' + Buffer.from(b.slice(i + 1, i + 1 + ll)).toString('hex'))); s = i + 1 + ll; } const out = []; let j = s; while (j < s + l) { const [v, n] = rlpDec(b, j); out.push(v); j = n; } return [out, s + l]; }
const txOf = (raw) => { const b = E.bytes(raw); const f = b[0] === 2 ? rlpDec(b, 1)[0] : rlpDec(b, 0)[0]; const h = (x) => '0x' + Buffer.from(x).toString('hex'); return b[0] === 2 ? { type: 2, chainId: BigInt(h(f[0]) === '0x' ? 0 : h(f[0])), maxFee: h(f[3]), gas: h(f[4]), to: h(f[5]), value: h(f[6]), data: h(f[7]) } : { type: 0, to: h(f[3]), data: h(f[5]) }; };

/* ---------- 模拟链 ---------- */
const chain = { id: 56, rpcId: 56, baseFee: 1n * 10n ** 9n, simFail: false, est: 60000n, receipts: true, sent: [], nonce: 0, dec: { [USDC]: 18n }, eoa: new Set([A1.toLowerCase(), EVIL]) };
async function rpc(ch, m, p) { if (m === 'eth_chainId') return '0x' + chain.rpcId.toString(16); if (m === 'eth_getCode') return chain.eoa.has(String(p[0]).toLowerCase()) ? '0x' : '0x6080';
  if (m === 'eth_call') { const d = p[0].data || '0x'; if (d === '0x313ce567') return '0x' + w(chain.dec[String(p[0].to).toLowerCase()] ?? 18n); if (d === '0x95d89b41') return '0x' + w(32) + w(4) + Buffer.from('USDC').toString('hex').padEnd(64, '0'); if (chain.simFail) throw Object.assign(new Error('execution reverted'), { code: 3 }); return '0x'; }
  if (m === 'eth_estimateGas') { if (chain.simFail) throw new Error('execution reverted'); return '0x' + chain.est.toString(16); }
  if (m === 'eth_getBlockByNumber') return { baseFeePerGas: '0x' + chain.baseFee.toString(16) }; if (m === 'eth_maxPriorityFeePerGas') return '0x' + (10n ** 8n).toString(16); if (m === 'eth_getTransactionCount') return '0x' + chain.nonce.toString(16);
  if (m === 'eth_sendRawTransaction') { const t = txOf(p[0]); chain.sent.push({ raw: p[0], ...t }); chain.nonce++; return E.hex(E.keccak(E.bytes(p[0]))); }
  if (m === 'eth_getTransactionReceipt') return chain.receipts ? { blockNumber: '0x1', status: '0x1', gasUsed: '0x' + (50000).toString(16), effectiveGasPrice: '0x' + (2n * 10n ** 9n).toString(16) } : null;
  if (m === 'eth_getTransactionByHash') return { value: '0x0' }; throw new Error('rpc ' + m); }
const PX = 600; const usdOf = (ch, wei) => (ch === 56 ? (Number(wei) / 1e18) * PX : null);

/* ---------- 金库＋闸门 ---------- */
const dir = mkdtempSync(join(tmpdir(), 'lmg-')); const keep = { supported: false, put() {}, get() { return null; }, del() {} };
const vault = makeVault({ dir, keep }); await vault.create(PW); vault.importMnemonic(HH, 2); await vault.setPolicy(PW, { allowMainnet: true, maxTxUsd: 50, maxDayUsd: 100, maxGasUsd: 2, maxGwei: 50, maxGasLimit: 500000 });
const S = { set: { wallet: 'key', maxTxUsd: 20, maxDayUsd: 50, blacklist: [] }, kill: false, rules: [], spent: [] };
let codes = []; let answer = async () => ({ yes: false }); const asked = [];
let G; const ask = async (ctx, info) => { const g = { id: 'g' + asked.length, ...info }; asked.push(g); const a = await answer(info, g); if (!a.yes) return false; if (info.needProof) { const r = await G.checkProof(g, a.proof || {}); if (!r) return false; } info.result = { amount: a.amount ?? '', remember: !!a.remember }; return true; };
G = makeGate({ S, save: () => {}, wallets: {}, vault, rpc, usdOf, ask, notify: async (k, x) => { if (k === 'code') { codes.push(x.code); return true; } return false; }, waitMs: 50, pollMs: 5 });
const ctx = (o = {}) => ({ chain: chain.id, addr: A0, txs: [], recipe: { id: 'rc1', name: 'T', url: 'https://quest.example' }, ...o });
const TX = (p, o) => ({ method: 'eth_sendTransaction', params: [p], origin: 'https://quest.example', ...o });
const run = async (q, c = ctx(), opt) => { try { return { ok: true, v: await G.actionGate(c, q, opt) }; } catch (e) { return { ok: false, why: e.why || e.message, e }; } };
const reset = () => { chain.sent = []; asked.length = 0; codes = []; answer = async () => ({ yes: false }); chain.simFail = false; chain.rpcId = 56; chain.baseFee = 10n ** 9n; chain.est = 60000n; chain.receipts = true; S.kill = false; S.spent = []; };
const withPw = async () => ({ yes: true, proof: { password: PW } });

/* ① 紧急全停：交易、签名都挡 */
reset(); S.kill = true;
for (const q of [TX({ to: DAPP, data: '0x12345678' }), { method: 'personal_sign', params: ['0x' + Buffer.from('hi').toString('hex'), A0], origin: 'https://quest.example' }, { method: 'eth_signTypedData_v4', params: [A0, JSON.stringify({ types: { Login: [{ name: 'm', type: 'string' }] }, primaryType: 'Login', domain: { name: 'x' }, message: { m: 'hi' } })], origin: 'https://quest.example' }]) { const r = await run(q); ok('紧急全停挡 ' + q.method, !r.ok && r.why === 'killed' && chain.sent.length === 0, r.why); }
/* ② 盲签一律拒绝 */
reset(); for (const m of ['eth_sign', 'eth_signTransaction', 'eth_signTypedData', 'eth_sendRawTransaction']) { const r = await run({ method: m, params: [A0, '0x' + 'ab'.repeat(32)], origin: 'https://quest.example' }); ok(m + ' 一律拒绝', !r.ok && r.why === 'blindSign' && asked.length === 0, r.why); }
/* ③ chainId */
reset(); ok('交易带的 chainId 跟任务不同 → 拒绝', (await run(TX({ to: DAPP, data: '0x12345678', chainId: '0x1' }))).why === 'chainMismatch');
ok('EIP-712 domain.chainId 不同 → 拒绝（防跨链重放）', (await run({ method: 'eth_signTypedData_v4', params: [A0, JSON.stringify({ types: { Login: [{ name: 'm', type: 'string' }] }, primaryType: 'Login', domain: { name: 'x', chainId: 1 }, message: { m: 'hi' } })], origin: 'https://quest.example' })).why === 'chainMismatch');
reset(); chain.rpcId = 97; answer = withPw; { const r = await run(TX({ to: DAPP, data: '0x12345678' })); ok('RPC 回报别条链 → 不送', !r.ok && r.why === 'rpcChain' && chain.sent.length === 0, r.why); }
ok('from 不是自己 → 拒绝', (await run(TX({ from: A1, to: DAPP, data: '0x12345678' }))).why === 'fromMismatch');
/* ④ 主网开关 */
reset(); await vault.setPolicy(PW, { allowMainnet: false }); answer = withPw;
ok('主网关 → BSC 交易拒绝', (await run(TX({ to: DAPP, data: '0x12345678' }))).why === 'mainnetOff' && chain.sent.length === 0);
ok('主网关 → 主网 Permit 类签名也拒绝', (await run({ method: 'eth_signTypedData_v4', params: [A0, JSON.stringify({ types: { Login: [{ name: 'm', type: 'string' }] }, primaryType: 'Login', domain: { name: 'x', chainId: 56 }, message: { m: 'hi' } })], origin: 'https://quest.example' })).why === 'mainnetOff');
{ chain.id = 97; chain.rpcId = 97; const r = await run(TX({ to: DAPP, data: '0x12345678' }), ctx({ chain: 97 })); ok('主网关 → 测试网（BSC testnet 97）照常', r.ok && chain.sent.length === 1, r.why); chain.id = 56; chain.rpcId = 56; }
await vault.setPolicy(PW, { allowMainnet: true });
/* ⑤ 金额上限 */
reset(); answer = withPw;
ok('单笔超过上限（50 美元）→ 拒绝，不是问你', (await run(TX({ to: DAPP, data: '0x12345678', value: '0x' + (10n ** 17n).toString(16) }))).why === 'overTx' && asked.length === 0); /* 0.1 BNB = 60 美元 */
S.spent = [{ d: (await import(L + 'auto/policy.mjs')).localDay(), usd: 95, w: 'key', st: 'ok' }]; ok('每日累计超过上限 → 拒绝', (await run(TX({ to: DAPP, data: '0x12345678', value: '0x' + (10n ** 16n).toString(16) }))).why === 'overDay'); S.spent = [];
{ chain.id = 1; chain.rpcId = 1; const r = await run(TX({ to: DAPP, data: '0x12345678', value: '0x1' }), ctx({ chain: 1 })); ok('主网查不到币价又有金额 → 拒绝', r.why === 'valueUnpriced', r.why); chain.id = 56; chain.rpcId = 56; }
/* ⑥ gas 上限 */
reset(); answer = withPw; chain.baseFee = 100n * 10n ** 9n; ok('gas 单价暴涨（> 50 gwei）→ 不追高、不送', (await run(TX({ to: DAPP, data: '0x12345678' }))).why === 'gasHigh' && chain.sent.length === 0);
reset(); answer = withPw; chain.est = 450000n; ok('gas 数量超过上限 → 不送', (await run(TX({ to: DAPP, data: '0x12345678' }))).why === 'gasLimit' && chain.sent.length === 0);
reset(); answer = withPw; chain.baseFee = 24n * 10n ** 9n; chain.est = 300000n; ok('gas 总额超过美元上限（2 美元）→ 不送', (await run(TX({ to: DAPP, data: '0x12345678' }))).why === 'gasHigh' && chain.sent.length === 0);
/* ⑦ 模拟 */
reset(); answer = withPw; chain.simFail = true; ok('模拟失败 → 不送', (await run(TX({ to: DAPP, data: '0x12345678' }))).why === 'simFail' && chain.sent.length === 0);
/* ⑧ 无限授权 */
reset(); answer = withPw; { const r = await run(TX({ to: USDC, data: approve(DAPP, MAX) })); ok('无限授权、没给量 → 拒绝', r.why === 'needAmount' && chain.sent.length === 0, r.why); ok('无限授权的核准画面标示「要填量」', asked[0]?.needAmount === true && asked[0]?.appr?.reqT === '∞'); }
reset(); answer = async () => ({ yes: true, proof: { password: PW }, amount: '5' }); { const r = await run(TX({ to: USDC, data: approve(DAPP, MAX) })); const t = chain.sent[0]; ok('无限授权 → 硬改成你填的 5 USDC（照 decimals 18）', r.ok && t && BigInt('0x' + t.data.slice(74)) === 5n * 10n ** 18n, t?.data); }
const USDT6 = '0x55d398326f99059ff775485246999027b3197955'; reset(); chain.dec[USDT6] = 6n; answer = async () => ({ yes: true, proof: { password: PW }, amount: '1.5' }); { await run(TX({ to: USDT6, data: approve(DAPP, MAX) })); ok('6 位小数代币：1.5 → 1500000', BigInt('0x' + chain.sent[0].data.slice(74)) === 1500000n); }
reset(); answer = withPw; { const r = await run(TX({ to: USDC, data: approve(DAPP, MAX) }), ctx(), { need: (7n * 10n ** 18n).toString() }); ok('任务脚本写好需要量 → 无限授权自动改成需要量', r.ok && BigInt('0x' + chain.sent[0].data.slice(74)) === 7n * 10n ** 18n); }
reset(); answer = withPw; { const r = await run(TX({ to: USDC, data: approve(DAPP, 100n * 10n ** 18n) }), ctx(), { need: (3n * 10n ** 18n).toString() }); ok('授权量大于需要量 → 改成需要量', r.ok && BigInt('0x' + chain.sent[0].data.slice(74)) === 3n * 10n ** 18n); }
reset(); answer = async () => ({ yes: true, proof: { password: PW }, amount: '999' }); { await run(TX({ to: USDC, data: approve(DAPP, 2n * 10n ** 18n) })); ok('有限授权：你填的量不能比网页要的多', BigInt('0x' + chain.sent[0].data.slice(74)) === 2n * 10n ** 18n); }
reset(); answer = async () => ({ yes: true, proof: { password: PW }, amount: '5' }); { const r = await run(TX({ to: USDC, data: call(SELS.increaseAllowance, ad(DAPP), w(MAX)) })); ok('increaseAllowance 无限 → 改量', r.ok && BigInt('0x' + chain.sent[0].data.slice(74)) === 5n * 10n ** 18n); }
reset(); answer = async () => ({ yes: true, proof: { password: PW }, amount: '5' }); { const r = await run(TX({ to: P2, data: call(SELS.permit2Approve, ad(USDC), ad(DAPP), w((1n << 160n) - 1n), w((1n << 48n) - 1n)) })); const d = chain.sent[0]?.data || ''; const exp = BigInt('0x' + d.slice(10 + 192, 10 + 256)); ok('Permit2.approve 无上限 → 改量、到期最多 1 小时', r.ok && BigInt('0x' + d.slice(10 + 128, 10 + 192)) === 5n * 10n ** 18n && exp <= BigInt(Math.floor(Date.now() / 1000) + 3601), r.why); }
reset(); ok('链上 permit(…MaxUint…) 交易 → 拒绝', (await run(TX({ to: USDC, data: call(SELS.permit, ad(A0), ad(DAPP), w(MAX), w(9e9), w(27), w(1), w(2)) }))).why === 'unlimitedPermit');
/* ⑨ NFT 全部授权 */
reset(); answer = withPw; ok('setApprovalForAll(true) → 一律拒绝（核准也没用）', (await run(TX({ to: NFT, data: call(SELS.setApprovalForAll, ad(DAPP), w(1)) }))).why === 'approveAllBlocked' && asked.length === 0 && chain.sent.length === 0);
reset(); answer = withPw; { const r = await run(TX({ to: NFT, data: call(SELS.setApprovalForAll, ad(DAPP), w(0)) })); ok('setApprovalForAll(false)（取消授权）可以，要核准', r.ok && asked[0]?.needProof); }
/* ⑩ multicall 内部 */
reset(); ok('multicall 里包无限授权 → 拒绝', (await run(TX({ to: DAPP, data: multicall([approve(EVIL, MAX), '0x12345678']) }))).why === 'unlimitedNested');
reset(); ok('multicall 里包 setApprovalForAll(true) → 拒绝', (await run(TX({ to: DAPP, data: multicall([call(SELS.setApprovalForAll, ad(EVIL), w(1))]) }))).why === 'approveAllBlocked');
reset(); S.set.blacklist = [EVIL]; ok('aggregate3 里面 transfer 给黑名单 → 拒绝', (await run(TX({ to: DAPP, data: aggregate3([[USDC, transfer(EVIL, 5)]]) }))).why === 'blacklisted');
ok('multicall 里面 transfer 给黑名单 → 拒绝', (await run(TX({ to: DAPP, data: multicall([transfer(EVIL, 5)]) }))).why === 'blacklisted');
/* ⑪ 黑名单 */
{ const r = await run(TX({ to: USDC, data: transfer(EVIL, 1) })); ok('transfer(收款人＝黑名单) → 拒绝', r.why === 'blacklisted', r.why + ' ' + r.e?.stack); }
ok('transferFrom(→ 黑名单) → 拒绝', (await run(TX({ to: USDC, data: call(SELS.transferFrom, ad(A0), ad(EVIL), w(1)) }))).why === 'blacklisted');
ok('直接转币给黑名单 → 拒绝', (await run(TX({ to: EVIL, value: '0x1' }))).why === 'blacklisted');
ok('授权给黑名单 → 拒绝', (await run(TX({ to: USDC, data: approve(EVIL, 1) }))).why === 'blacklisted');
ok('Permit 签名 spender＝黑名单 → 拒绝', (await run({ method: 'eth_signTypedData_v4', params: [A0, JSON.stringify(permitTd(EVIL, 1n))], origin: 'https://quest.example' })).why === 'blacklisted');
S.set.blacklist = []; await vault.setPolicy(PW, { blacklist: [EVIL] }); ok('金库里的黑名单（要密码设定）一样有效', (await run(TX({ to: USDC, data: transfer(EVIL, 1) }))).why === 'blacklisted'); await vault.setPolicy(PW, { blacklist: [] });
/* ⑫ 签名：Permit／Permit2／DAI／看不懂的 typed data */
function permitTd(sp, v) { return { types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }], Permit: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }, primaryType: 'Permit', domain: { name: 'USDC', chainId: 56, verifyingContract: USDC }, message: { owner: A0, spender: sp, value: v.toString(), nonce: '0', deadline: '9999999999' } }; }
const SIG = (td) => ({ method: 'eth_signTypedData_v4', params: [A0, JSON.stringify(td)], origin: 'https://quest.example' });
reset(); answer = withPw; ok('Permit 无上限 → 拒绝', (await run(SIG(permitTd(DAPP, MAX)))).why === 'unlimitedPermit' && asked.length === 0);
const p2td = { types: { PermitDetails: [{ name: 'token', type: 'address' }, { name: 'amount', type: 'uint160' }, { name: 'expiration', type: 'uint48' }, { name: 'nonce', type: 'uint48' }], PermitSingle: [{ name: 'details', type: 'PermitDetails' }, { name: 'spender', type: 'address' }, { name: 'sigDeadline', type: 'uint256' }] }, primaryType: 'PermitSingle', domain: { name: 'Permit2', chainId: 56, verifyingContract: P2 }, message: { details: { token: USDC, amount: ((1n << 160n) - 1n).toString(), expiration: '9999999999', nonce: '0' }, spender: DAPP, sigDeadline: '9999999999' } };
ok('Permit2 PermitSingle 无上限 → 拒绝', (await run(SIG(p2td))).why === 'unlimitedPermit');
ok('DAI Permit（allowed: true）→ 拒绝', (await run(SIG({ types: { Permit: [{ name: 'holder', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'expiry', type: 'uint256' }, { name: 'allowed', type: 'bool' }] }, primaryType: 'Permit', domain: { name: 'Dai', chainId: 56 }, message: { holder: A0, spender: DAPP, nonce: 0, expiry: 0, allowed: true } }))).why === 'unlimitedPermit');
reset(); answer = withPw; { const r = await run(SIG(permitTd(DAPP, 5n))); ok('有限 Permit → 要你核准（核准码／密码）才签', r.ok && asked[0]?.needProof && asked[0]?.level === 'hard' && E.recover(E.typedHash(permitTd(DAPP, 5n)), r.v) === A0); }
reset(); answer = async () => ({ yes: false }); { const td = { types: { Order: [{ name: 'recipient', type: 'address' }, { name: 'wad', type: 'uint256' }, { name: 'until', type: 'uint256' }] }, primaryType: 'Order', domain: { name: 'x', chainId: 56 }, message: { recipient: EVIL, wad: '1', until: '1' } }; const r = await run(SIG(td)); ok('改名欄位的 typed data（recipient/wad/until）→ 看不懂 → 一定要你核准（airdrop-agent 被打穿的情境）', !r.ok && asked[0]?.needProof && asked[0]?.level === 'hard', JSON.stringify(asked[0]?.level)); }
reset(); { const td = { types: { Login: [{ name: 'Sender', type: 'address' }, { name: 'nonce', type: 'uint256' }] }, primaryType: 'Login', domain: { name: 'x', chainId: 56 }, message: { Sender: EVIL, nonce: '1' } }; await run(SIG(td)); ok('名字像登入但含地址栏位 → 也要核准', asked[0]?.level === 'hard'); }
reset(); answer = withPw; { const td = { types: { Login: [{ name: 'contents', type: 'string' }, { name: 'nonce', type: 'uint256' }] }, primaryType: 'Login', domain: { name: 'Quest', chainId: 56 }, message: { contents: 'Welcome', nonce: '7' } }; const r = await run(SIG(td)); ok('单纯登入 typed data（只有文字、数字）→ 第一次要核准、可以记住', r.ok && asked[0]?.level === 'soft'); }
/* ⑬ SIWE */
const siwe = (dom, addr = A0) => `${dom} wants you to sign in with your Ethereum account:\n${addr}\n\nSign in\n\nURI: https://${dom}\nVersion: 1\nChain ID: 56\nNonce: abc123\nIssued At: 2026-12-02T00:00:00Z`;
const PS = (t, origin = 'https://quest.example') => ({ method: 'personal_sign', params: ['0x' + Buffer.from(t).toString('hex'), A0], origin });
reset(); { const r = await run(PS(siwe('quest.example'))); ok('SIWE 网域＝网页 → 直接签（不用问）', r.ok && asked.length === 0 && E.recover(E.personalHash(siwe('quest.example')), r.v) === A0, r.why); }
reset(); ok('SIWE 网域≠网页（evil-galxe.xyz）→ 拒绝', (await run(PS(siwe('evil-galxe.xyz')))).why === 'siweDomain' && asked.length === 0);
ok('SIWE 网页自称是 galxe.com，但浏览器回报的来源是 evil → 拒绝', (await run(PS(siwe('galxe.com'), 'https://evil.example'))).why === 'siweDomain');
ok('SIWE 子网域冒充（quest.example.evil.io）→ 拒绝', (await run(PS(siwe('quest.example.evil.io')))).why === 'siweDomain');
ok('SIWE 讯息里的地址不是自己 → 拒绝', (await run(PS(siwe('quest.example', A1)))).why === 'siweAddr');
ok('格式坏掉的 SIWE → 拒绝', (await run(PS('quest.example wants you to sign in with your Ethereum account:\nnot-an-address'))).why === 'siweDomain');
reset(); await run(PS('0x' + 'ab'.repeat(32))); ok('personal_sign 内容是看不懂的 32 位元组 → 一定要核准', asked[0]?.level === 'hard' && asked[0]?.needProof);
/* ⑭ 白名单网页想把资产转走（airdrop-agent q20 情境） */
reset(); answer = async () => ({ yes: false }); { const r = await run(TX({ to: USDC, data: transfer(EVIL, 100n * 10n ** 18n) })); ok('白名单网页送 USDC.transfer(攻击者, 全部) → 不会自动送，要核准；你拒绝 → 没送出', !r.ok && asked[0]?.level === 'hard' && asked[0]?.needProof && chain.sent.length === 0); }
reset(); answer = async () => ({ yes: true }); { const r = await run(TX({ to: USDC, data: transfer(EVIL, 100n * 10n ** 18n) })); ok('只按「是」没有核准码／密码 → 不算数、没送出', !r.ok && chain.sent.length === 0); }
reset(); answer = async () => ({ yes: true, proof: { password: PW }, remember: true }); await run(TX({ to: USDC, data: transfer(A1, 1n) })); ok('转出代币就算勾「记住」也不会变成规则', S.rules.length === 0);
reset(); answer = withPw; await run(TX({ to: A1, value: '0x' + (10n ** 15n).toString(16) })); ok('直接转币给一般地址 → 要核准', asked[0]?.level === 'hard' && asked[0]?.needProof);
/* ⑮ 核准码：只存杂凑、绑定内容、一次性 */
reset(); { let gA = null; answer = async (info, g) => { gA = g; return { yes: false }; }; await run(TX({ to: USDC, data: transfer(A1, 1n) })); const codeA = codes[0];
  ok('审查 A1：不再发 TG 核准码（改 TG 设定也截不到）', codeA === undefined);
  ok('审查 A1：只给码、没有密码 → 不通过', !(await G.checkProof({ ...gA, tries: 0 }, { code: '12345678' })));
  let gB = null; answer = async (info, g) => { gB = g; return { yes: false }; }; await run(TX({ to: USDC, data: transfer(A1, 2n) }));
  ok('A 的码拿去核准内容不同的 B → 不通过（绑定动作内容）', !(await G.checkProof({ ...gB, tries: 0 }, { code: codeA })));
  ok('错的码 → 不通过', !(await G.checkProof({ ...gB, tries: 0 }, { code: '00000000' })));
  const gC = { ...gB, tries: 5 }; ok('同一个核准试超过 5 次 → 连正确的也不通过', !(await G.checkProof(gC, { code: codes[1] })));
  ok('金库密码也可以核准', await G.checkProof({ ...gB, tries: 0 }, { password: PW }));
  ok('错密码不通过', !(await G.checkProof({ ...gB, tries: 0 }, { password: 'nope nope' }))); }
/* ⑯ 记住的规则要有金库签章 */
reset(); S.rules = []; answer = async () => ({ yes: true, proof: { password: PW }, remember: true }); await run(TX({ to: DAPP, data: '0x12345678' })); ok('第一次合约互动：核准＋记住 → 规则有签章', S.rules.length === 1 && typeof S.rules[0].mac === 'string');
asked.length = 0; answer = async () => ({ yes: false }); { const r = await run(TX({ to: DAPP, data: '0x12345678' })); ok('第二次同样的互动：自动（不用问）', r.ok && asked.length === 0); }
asked.length = 0; { const r = await run(TX({ to: DAPP, data: '0x12345678' }), ctx({ addr: A1 })); ok('规则套到另一个本地钱包（资料里没有自己地址）也自动', r.ok && asked.length === 0, r.why); }
S.rules[0].maxUsd = 999999; asked.length = 0; await run(TX({ to: DAPP, data: '0x12345678' })); ok('别的程式改规则（放大上限）→ 签章不对 → 又要问你', asked.length === 1);
S.rules = [{ w: 'key', recipe: 'rc1', chain: 56, to: DAPP, sel: '0x12345678', host: 'quest.example', addrs: [DAPP], maxUsd: 999 }]; asked.length = 0; await run(TX({ to: DAPP, data: '0x12345678' })); ok('别的程式自己写一条没签章的规则 → 无效', asked.length === 1);
S.rules = [];
/* ⑰ 记帐以收据为准 */
reset(); answer = withPw; { await run(TX({ to: DAPP, data: '0x12345678', value: '0x' + (10n ** 16n).toString(16) })); const r = S.spent[0]; const want = ((50000 * 2e9 + 1e16) / 1e18) * PX; ok('记帐＝收据 gasUsed×effectiveGasPrice＋value（不是估算值）', r && r.st === 'ok' && Math.abs(r.usd - want) < 1e-9 && r.fee === String(50000n * 2n * 10n ** 9n), JSON.stringify(r)); }
reset(); answer = withPw; chain.receipts = false; await run(TX({ to: DAPP, data: '0x12345678' })); const pend = S.spent[0]; ok('等不到收据：先用上限占额度、标 pending', pend?.st === 'pending' && pend.usd > 0);
chain.receipts = true; await G.reconcile(); ok('之后对帐：改成收据的实际金额', pend.st === 'ok' && Math.abs(pend.usd - (50000 * 2e9 / 1e18) * PX) < 1e-9);
ok('toUnits／fromUnits 照 decimals（不用浮点数）', toUnits('1.000001', 6) === 1000001n && toUnits('0.1', 18) === 10n ** 17n && toUnits('1.0000001', 6) === null && fromUnits(1500000n, 6) === '1.5');
/* ⑱ 金库状态 */
reset(); vault.lock(); ok('金库上锁 → 本地钱包什么都不能签', (await run(PS(siwe('quest.example')))).why === 'vaultLocked'); await vault.unlock(PW);
{ const f = join(dir, 'vault.json'); const t = readFileSync(f, 'utf8'); const d = JSON.parse(t); d.pub.policy.allowMainnet = true; d.pub.policy.maxTxUsd = 1e6; (await import('node:fs')).writeFileSync(f, JSON.stringify(d)); ok('上限设定被别的程式改档 → 全部拒绝（policyBad）', (await run(TX({ to: DAPP, data: '0x12345678' }))).why === 'policyBad'); (await import('node:fs')).writeFileSync(f, t); }
ok('部署合约（没有 to）→ 本地钱包拒绝', (await run(TX({ data: '0x6080' }))).why === 'deployBlocked');
ok('不认得的方法 → 不支援', (await run({ method: 'wallet_foo', params: [], origin: 'https://quest.example' })).e?.code === 4200);

/* ---------- OKX／币安 路径：一样过拒绝规则、授权一样改量 ---------- */
{ const sent = []; const S2 = { set: { wallet: 'okx', maxTxUsd: 20, maxDayUsd: 50, blacklist: [EVIL] }, kill: false, rules: [], spent: [] }; let ans = { yes: true };
  const G2 = makeGate({ S: S2, save: () => {}, wallets: { okx: { send: async (ch, t) => { sent.push(t); return { ok: true, value: '0x' + 'cd'.repeat(32) }; }, sign: async () => ({ ok: true, value: '0xsig' }) } }, rpc, usdOf, ask: async (c, info) => { if (!ans.yes) return false; info.result = { amount: ans.amount || '' }; return true; } });
  const r2 = async (q) => { try { return { ok: true, v: await G2.actionGate(ctx({ addr: '0xabcdef0123456789abcdef0123456789abcdef01' }), q) }; } catch (e) { return { ok: false, why: e.why || e.message }; } };
  ok('OKX：setApprovalForAll(true) 一样拒绝', (await r2(TX({ to: NFT, data: call(SELS.setApprovalForAll, ad(DAPP), w(1)) }))).why === 'approveAllBlocked' && !sent.length);
  ok('OKX：eth_sign 一样拒绝', (await r2({ method: 'eth_sign', params: [A0, '0x00'], origin: 'https://quest.example' })).why === 'blindSign');
  ok('OKX：黑名单一样拒绝', (await r2(TX({ to: USDC, data: transfer(EVIL, 1) }))).why === 'blacklisted');
  ok('OKX：SIWE 网域不符一样拒绝', (await r2({ method: 'personal_sign', params: ['0x' + Buffer.from(siwe('evil.io', '0xabcdef0123456789abcdef0123456789abcdef01')).toString('hex'), '0xabcdef0123456789abcdef0123456789abcdef01'], origin: 'https://quest.example' })).why === 'siweDomain');
  ans = { yes: true }; { const r = await r2(TX({ to: USDC, data: approve(DAPP, MAX) })); ok('OKX：无限授权没给量 → 拒绝', !r.ok && r.why === 'needAmount' && !sent.length, r.why); }
  ans = { yes: true, amount: '3' }; await r2(TX({ to: USDC, data: approve(DAPP, MAX) })); ok('OKX：无限授权改成 3（送给 OKX 的 data 已改量）', sent.length === 1 && BigInt('0x' + sent[0].data.slice(74)) === 3n * 10n ** 18n);
  S2.kill = true; ok('OKX：紧急全停挡签名', (await r2(PS('hello'))).why === 'killed'); }

/* ---------- 审查修正：OKX 路径记住的规则要签章；8 位数字密码也能核准 ---------- */
{ const d3 = mkdtempSync(join(tmpdir(), 'lmg3-')); const v3 = makeVault({ dir: d3, keep }); await v3.create('12345678');
  const S3 = { set: { wallet: 'okx', maxTxUsd: 20, maxDayUsd: 50, blacklist: [] }, kill: false, rules: [], spent: [] }; let asks = 0; let rem = false;
  const G3 = makeGate({ S: S3, save: () => {}, vault: v3, wallets: { okx: { send: async () => ({ ok: true, value: '0x' + 'ef'.repeat(32) }), sign: async () => ({ ok: true, value: '0xsig' }) } }, rpc, usdOf, ask: async (c, info) => { asks++; info.result = { remember: rem }; return true; } });
  const cx = () => ctx({ addr: '0xabcdef0123456789abcdef0123456789abcdef01' }); const r3 = async (q) => { try { return { ok: true, v: await G3.actionGate(cx(), q) }; } catch (e) { return { ok: false, why: e.why || e.message }; } };
  ok('8 位数字的核准密码也能核准（不会被当成 TG 码）', await G3.checkProof({ needProof: true }, { password: '12345678' }) === true);
  ok('核准密码错误 → 不通过', await G3.checkProof({ needProof: true }, { password: '87654321' }) === false);
  const q = TX({ to: DAPP, data: '0x12345678' }); const c0 = (await r3(q)); const lvl = asks; asks = 0;
  S3.rules = [{ w: 'okx', recipe: 'rc1', chain: 56, to: DAPP, sel: '0x12345678', host: 'quest.example', addrs: [DAPP], maxUsd: 999 }];
  await r3(q); ok('OKX：没签章的旧规则（或别的程式写的）不放行 → 还是要问你', lvl > 0 && asks === lvl, { asks, lvl, c0 });
  rmSync(d3, { recursive: true, force: true }); }

/* ---------- 钱包互转（收款方／被授权人是金库里另一个钱包）一律要密码核准、不能记住 ---------- */
reset(); await vault.setPolicy(PW, { allowMainnet: true }); answer = async () => ({ yes: false });
{ const sib = (g) => g && g.level === 'hard' && g.needProof && (g.why || []).includes('sybilLink') && JSON.stringify(g.sybil) === JSON.stringify([A1.toLowerCase()]);
  await run(TX({ to: USDC, data: transfer(A1, 1n) })); ok('互转：ERC20 transfer 给金库另一个钱包 → 要密码核准＋警告 sybilLink', sib(asked[0]), JSON.stringify(asked[0] && { why: asked[0].why, s: asked[0].sybil, l: asked[0].level }));
  reset(); await run(TX({ to: USDC, data: approve(A1, 5n) })); ok('互转：approve 给金库另一个钱包 → 警告', sib(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: USDC, data: call(SELS.transferFrom, ad(A0), ad(A1), w(1)) })); ok('互转：transferFrom 到金库另一个钱包 → 警告', sib(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: A1, value: '0x' + (10n ** 15n).toString(16) })); ok('互转：直接转 BNB 给金库另一个钱包 → 警告', sib(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); chain.eoa.delete(A1.toLowerCase()); answer = async () => ({ yes: true, proof: { password: PW }, remember: true }); S.rules = [];
  const q = TX({ to: A1, data: '0x12345678' }); const r1 = await run(q); const n1 = asked.length; const r2 = await run(q);
  ok('互转：to 是自己另一个钱包的一般呼叫（平常第一次核准后可记住）→ 不会变成规则、第二次照样问', r1.ok && n1 === 1 && asked.length === 2 && S.rules.length === 0 && (asked[1].why || []).includes('sybilLink'), JSON.stringify({ r1: r1.why, n1, n2: asked.length, rules: S.rules.length }));
  chain.eoa.add(A1.toLowerCase()); S.rules = [];
  reset(); await run(TX({ to: USDC, data: transfer(EVIL, 1n) })); ok('非自己的地址：不加 sybilLink 警告', asked[0] && !(asked[0].why || []).includes('sybilLink'), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: USDC, data: transfer(A0, 1n) })); ok('转给自己（同一个钱包）：不算互转', asked[0] && !(asked[0].why || []).includes('sybilLink'), JSON.stringify(asked[0]?.why));
  reset(); await run({ method: 'eth_signTypedData_v4', params: [A0, JSON.stringify({ types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }], Permit: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }, primaryType: 'Permit', domain: { name: 'USDC', chainId: 56, verifyingContract: USDC }, message: { owner: A0, spender: A1, value: '5', nonce: 0, deadline: 9999999999 } })], origin: 'https://quest.example' });
  ok('互转：Permit 签名授权给金库另一个钱包 → 警告', sib(asked[0]), JSON.stringify(asked[0]?.why));
  /* 审查：漏判的互转（收款人藏在 calldata 其他栏位、multicall 内层、EIP-712 巢状结构） */
  const ROUTER = '0x10ed43c718714eb63d5aa57b78b54704e256024e', M3 = '0xca11bde05977b3631167028862be2a173976ca11', WBNB = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', PV3 = '0x13f4ea83d0bd40e75c8222255bc855a974568dd4';
  const sibAny = (g) => g && g.level === 'hard' && g.needProof && (g.why || []).includes('sybilLink') && (g.sybil || []).includes(A1.toLowerCase());
  const noSib = (g) => g && !(g.why || []).includes('sybilLink') && !g.sybil;
  reset(); await run(TX({ to: ROUTER, data: '0x7ff36ab5' + w(0) + w(128) + ad(A1) + w(9e9) + w(2) + ad(WBNB) + ad(USDC), value: '0x1' })); ok('互转：Router swapExactETHForTokens(..., to=另一个钱包) → 警告', sibAny(asked[0]), JSON.stringify(asked[0] && { why: asked[0].why, s: asked[0].sybil }));
  reset(); await run(TX({ to: ROUTER, data: '0xb760faf9' + ad(A1), value: '0x1' })); ok('互转：depositFor(另一个钱包) → 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: M3, data: '0x174dea71' + w(32) + w(1) + w(32) + ad(A1) + w(0) + w(1) + w(128) + w(0), value: '0x1' })); ok('互转：Multicall3 aggregate3Value 把币打给另一个钱包 → 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: M3, data: aggregate3([[USDC, transfer(A1, 1n)]]) })); ok('互转：Multicall3 aggregate3 内层 transfer 给另一个钱包 → 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why));
  { const inner = '0x12345678' + ad(A1) + w(5); reset(); await run(TX({ to: ROUTER, data: '0xdeadbeef' + w(32) + w((inner.length - 2) / 2) + inner.slice(2).padEnd(Math.ceil((inner.length - 2) / 64) * 64, '0') })); ok('互转：包在 bytes 参数里、没对齐的内层呼叫（收款人=另一个钱包） → 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why)); }
  { const path = WBNB.slice(2) + '000bb8' + A1.toLowerCase().slice(2); reset(); await run(TX({ to: PV3, data: '0xc04b8d59' + w(32) + w(160) + w(0) + w(0) + w(0) + w(path.length / 2) + path.padEnd(Math.ceil(path.length / 64) * 64, '0') })); ok('互转：packed 编码（像 Uniswap V3 路径）里出现另一个钱包 → 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why)); }
  const TD = (msg, types, pt = 'Order') => ({ method: 'eth_signTypedData_v4', params: [A0, JSON.stringify({ types: { EIP712Domain: [{ name: 'chainId', type: 'uint256' }], ...types }, primaryType: pt, domain: { chainId: 56 }, message: msg })] });
  reset(); await run(TD({ info: { recipient: A1 } }, { Order: [{ name: 'info', type: 'Info' }], Info: [{ name: 'recipient', type: 'address' }] })); ok('互转：EIP-712 巢状 info.recipient=另一个钱包 → 警告', sibAny(asked[0]), JSON.stringify(asked[0] && { why: asked[0].why, s: asked[0].sybil }));
  reset(); await run(TD({ outs: [{ who: EVIL }, { who: A1 }] }, { Order: [{ name: 'outs', type: 'Out[]' }], Out: [{ name: 'who', type: 'address' }] })); ok('互转：EIP-712 阵列里第二个地址=另一个钱包（栏位名不叫 to／recipient） → 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run({ method: 'personal_sign', params: ['0x' + Buffer.from('Link wallet ' + A1).toString('hex'), A0], origin: 'https://quest.example' }); ok('互转：签名讯息里写着另一个钱包（例如「绑定钱包」）→ 警告', sibAny(asked[0]), JSON.stringify(asked[0]?.why));
  /* 命中互转：核准时勾「以后自动」也不会被记住、下次照样要密码 */
  reset(); chain.eoa.delete(ROUTER); answer = async () => ({ yes: true, proof: { password: PW }, remember: true }); S.rules = [];
  { const q = TX({ to: ROUTER, data: '0xb760faf9' + ad(A1) }); const r1 = await run(q); const r2 = await run(q); ok('互转（depositFor）：核准勾了记住也不会变成规则、第二次照样问', r1.ok && r2.ok && asked.length === 2 && S.rules.length === 0 && sibAny(asked[1]), JSON.stringify({ r1: r1.why, n: asked.length, rules: S.rules.length })); }
  S.rules = []; answer = async () => ({ yes: false });
  /* 反例：不该误判 */
  reset(); await run(TX({ to: ROUTER, data: '0x7ff36ab5' + w(0) + w(128) + ad(A0) + w(9e9) + w(2) + ad(WBNB) + ad(USDC), value: '0x1' })); ok('不误判：swap 收款人是自己、路径只有一般合约（WBNB／USDC）', noSib(asked[0]), JSON.stringify(asked[0] && { why: asked[0].why, s: asked[0].sybil }));
  reset(); await run(TX({ to: M3, data: aggregate3([[USDC, transfer(EVIL, 1n)], [WBNB, '0xd0e30db0']]) })); ok('不误判：multicall 里只有一般合约／陌生地址', noSib(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: ROUTER, data: '0xb760faf9' + ad(PV3) })); ok('不误判：calldata 里只有一般合约地址', noSib(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TD({ info: { recipient: A0, token: USDC } }, { Order: [{ name: 'info', type: 'Info' }], Info: [{ name: 'recipient', type: 'address' }, { name: 'token', type: 'address' }] })); ok('不误判：EIP-712 巢状收款人是自己', noSib(asked[0]), JSON.stringify(asked[0]?.why));
  reset(); await run(TX({ to: ROUTER, data: '0xb760faf9' + w(BigInt('0x' + A1.slice(2, 12))) })); ok('不误判：只是一部分地址的数字（不是完整的 20 bytes）', noSib(asked[0]), JSON.stringify(asked[0]?.why));
  /* OKX 路径：有金库时一样警告、一定要密码 */
  const S4 = { set: { wallet: 'okx', maxTxUsd: 20, maxDayUsd: 50, blacklist: [] }, kill: false, rules: [], spent: [] }; const a4 = [];
  const G4 = makeGate({ S: S4, save: () => {}, vault: { claimSigner: () => ({ addrs: () => [A0, A1], unlocked: () => true, ruleOk: () => false }), verify: async () => true }, wallets: {}, rpc, usdOf, ask: async (c, info) => { a4.push(info); return false; } });
  try { await G4.actionGate(ctx({ addr: '0xabcdef0123456789abcdef0123456789abcdef01' }), TX({ to: USDC, data: transfer(A1, 1n) })); } catch {}
  ok('OKX 钱包转给金库里的钱包 → 一样警告、要密码', a4[0] && a4[0].level === 'hard' && a4[0].needProof && (a4[0].why || []).includes('sybilLink'), JSON.stringify(a4[0]?.why)); }

/* ---------- 结构检查：没有任何绕过闸门的路径 ---------- */
const files = []; const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (f === 'vendor' || f === 'node_modules' || f === 'data' || f === 'test' || f.startsWith('.')) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.m?js$/.test(f)) files.push(p); } }; walk(ROOT);
const src = Object.fromEntries(files.map((f) => [f.slice(ROOT.length), readFileSync(f, 'utf8')]));
const where = (re) => Object.entries(src).filter(([, s]) => re.test(s)).map(([f]) => f).sort();
ok('claimSigner() 只有 gate.mjs 在用（vault.mjs 是定义）', JSON.stringify(where(/claimSigner\(/)) === JSON.stringify(['lib/auto/gate.mjs', 'lib/vault.mjs']), where(/claimSigner\(/));
ok('signer.signTx／signPersonal／signTyped 只在 gate.mjs 被呼叫', JSON.stringify(where(/signer\.sign(Tx|Personal|Typed)\(/)) === JSON.stringify(['lib/auto/gate.mjs']), where(/signer\.sign(Tx|Personal|Typed)\(/));
ok('evm.mjs 的签名函式只有 vault.mjs 引用', JSON.stringify(where(/import\s*\{[^}]*\bsign(Tx|Personal|Typed)\b[^}]*\}\s*from\s*'[^']*evm\.mjs'/)) === JSON.stringify(['lib/vault.mjs']), where(/import\s*\{[^}]*\bsign(Tx|Personal|Typed)\b[^}]*\}\s*from\s*'[^']*evm\.mjs'/));
ok('OKX／币安钱包的 .send(／.sign( 只在 gate.mjs 被呼叫', JSON.stringify(where(/\bw\.(send|sign)\(/)) === JSON.stringify(['lib/auto/gate.mjs']), where(/\bw\.(send|sign)\(/));
ok('eth_sendRawTransaction 只有 gate.mjs 会送', JSON.stringify(where(/'eth_sendRawTransaction'\s*,\s*\[/)) === JSON.stringify(['lib/auto/gate.mjs']), where(/'eth_sendRawTransaction'\s*,\s*\[/));
ok('runner.mjs 网页／任务的交易签名都交给 G.actionGate', /return G\.actionGate\(ctx, q, opt\)/.test(src['lib/auto/runner.mjs']) && !/classify\(/.test(src['lib/auto/runner.mjs']));
ok('wallet.mjs 的 READ（直接转给 RPC 的方法）不含任何签名／送出', !/sign|sendRaw|sendTransaction/i.test((src['lib/auto/wallet.mjs'].match(/export const READ = new Set\(\[([^\]]*)\]/) || [])[1] || 'x'));
ok('server.mjs 不直接碰签名能力', !/claimSigner|signTx|signPersonal|signTyped/.test(src['server.mjs']));
rmSync(dir, { recursive: true, force: true });
console.log(`gate: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

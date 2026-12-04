// 端到端（链上）：Anvil 分叉 BSC 主网，拋弃式测试钱包＋anvil_setBalance 假资金，走真的金库→统一动作闸门→签名→送上链→读收据。
// 前提：本机 127.0.0.1:8545 跑 `anvil --fork-url https://bsc-rpc.publicnode.com --chain-id 56`。跑法：node test/e2e_anvil.mjs
// 绝对不碰真钱包、主网真钱：RPC 只会连到本机 anvil（LUMAO_RPC 只在测试模式生效）。
process.env.LUMAO_TEST = '1'; process.env.LUMAO_RPC = JSON.stringify({ 56: 'http://127.0.0.1:8545', 1: 'http://127.0.0.1:8545' });
import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const L = new URL('../lib/', import.meta.url).pathname;
const { makeVault } = await import(L + 'vault.mjs'); const { makeGate } = await import(L + 'auto/gate.mjs'); const { rpc } = await import(L + 'auto/wallet.mjs'); const E = await import(L + 'evm.mjs'); const { SELS } = await import(L + 'auto/calldata.mjs');
let P = 0, F = 0; const LOG = []; const ok = (n, c, x = '') => { LOG.push(`${c ? '✅' : '❌'} ${n}${x !== '' ? '  ' + x : ''}`); if (c) P++; else F++; console.log(c ? '✅' : '❌', n, x !== '' ? String(x).slice(0, 200) : ''); };
const A = 'http://127.0.0.1:8545'; const raw = async (m, p = []) => { const r = await fetch(A, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; };
const USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', WBNB = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', ROUTER = '0x10ed43c718714eb63d5aa57b78b54704e256024e', WHALE = '0x5a52e96bacdabb82fd05763e25335261b270efcb', NFT = '0x0a8901b0e25deb55a87524f0cc164e9644020eba';
const ATTACKER = '0x' + 'a77acc'.padEnd(40, '0'); const w = (v) => BigInt(v).toString(16).padStart(64, '0'); const ad = (a) => a.toLowerCase().slice(2).padStart(64, '0'); const MAX = (1n << 256n) - 1n;
const bal = async (a) => BigInt(await raw('eth_getBalance', [a, 'latest'])); const erc = async (t, sel, ...args) => BigInt(await raw('eth_call', [{ to: t, data: sel + args.join('') }, 'latest']));
const usdcOf = (a) => erc(USDC, '0x70a08231', ad(a)); const allowance = (o, s) => erc(USDC, '0xdd62ed3e', ad(o), ad(s)); const nonceOf = async (a) => Number(BigInt(await raw('eth_getTransactionCount', [a, 'latest'])));
if (Number(await raw('eth_chainId')) !== 56) { console.log('anvil 没在 8545 跑（chainId 56）'); process.exit(2); }
const blk0 = Number(await raw('eth_blockNumber')); console.log('anvil BSC fork @ block', blk0);

/* 拋弃式测试钱包：金库当场产生（随机 24 字助记词） */
const PW = 'e2e throwaway pass'; const dir = mkdtempSync(join(tmpdir(), 'lme2e-')); const vault = makeVault({ dir, keep: { supported: false, put() {}, get() { return null; }, del() {} } });
await vault.create(PW); const [W1, W2] = vault.gen(2, 'e2e').added; await vault.setPolicy(PW, { allowMainnet: true, maxTxUsd: 50, maxDayUsd: 200, maxGasUsd: 3, maxGwei: 50, maxGasLimit: 800000 });
await raw('anvil_setBalance', [W1, '0x' + (10n ** 18n).toString(16)]); /* 1 BNB 假资金 */
await raw('anvil_impersonateAccount', [WHALE]); await raw('anvil_setBalance', [WHALE, '0x' + (10n ** 18n).toString(16)]); await raw('eth_sendTransaction', [{ from: WHALE, to: USDC, data: SELS.transfer + ad(W1) + w(1000n * 10n ** 18n) }]); await raw('anvil_stopImpersonatingAccount', [WHALE]);
ok('测试钱包拿到 1 BNB＋1000 USDC（anvil 假资金）', (await bal(W1)) === 10n ** 18n && (await usdcOf(W1)) === 1000n * 10n ** 18n);

const S = { set: { wallet: 'key', blacklist: [] }, kill: false, rules: [], spent: [] }; const PX = 600; const usdOf = (ch, wei) => (ch === 56 ? (Number(wei) / 1e18) * PX : null);
let answer = async () => ({ yes: false }); const asked = []; let G;
const ask = async (ctx, info) => { const g = { id: 'g' + asked.length, ...info }; asked.push(g); const a = await answer(info, g); if (!a.yes) return false; if (info.needProof && !(await G.checkProof(g, a.proof || {}))) return false; info.result = { amount: a.amount ?? '', remember: !!a.remember }; return true; };
G = makeGate({ S, save: () => {}, wallets: {}, vault, rpc, usdOf, ask, waitMs: 30000, pollMs: 300 });
const ctx = (o = {}) => ({ chain: 56, addr: W1, txs: [], recipe: { id: 'e2e', name: 'E2E', url: 'https://questhub.example' }, ...o });
const TX = (p) => ({ method: 'eth_sendTransaction', params: [p], origin: 'https://questhub.example' });
const go = async (q, c = ctx(), opt) => { try { return { ok: true, v: await G.actionGate(c, q, opt) }; } catch (e) { return { ok: false, why: e.why || e.message }; } };
const withPw = async () => ({ yes: true, proof: { password: PW } });
const rcpt = (h) => raw('eth_getTransactionReceipt', [h]);

/* 1 正常转帐（原生币，给自己的第二个钱包） */
{ asked.length = 0; answer = withPw; const b0 = await bal(W2); const r = await go(TX({ to: W2, value: '0x' + (10n ** 15n).toString(16) })); const rc = r.ok && (await rcpt(r.v));
  ok('正常转帐 0.001 BNB：要核准（金库密码）→ 上链成功', r.ok && rc?.status === '0x1' && (await bal(W2)) - b0 === 10n ** 15n && asked[0]?.needProof, r.why);
  const sp = S.spent.at(-1); const fee = BigInt(rc.gasUsed) * BigInt(rc.effectiveGasPrice); ok('记帐＝链上收据（gasUsed×effectiveGasPrice＋value）', sp?.st === 'ok' && sp.fee === fee.toString() && Math.abs(sp.usd - (Number(fee + 10n ** 15n) / 1e18) * PX) < 1e-9, JSON.stringify(sp)); }
/* 2 合约呼叫：WBNB.deposit（第一次核准＋记住 → 第二次自动） */
{ asked.length = 0; answer = async () => ({ yes: true, proof: { password: PW }, remember: true }); const r = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x' + (10n ** 14n).toString(16) }));
  ok('合约呼叫 WBNB.deposit：第一次要核准、上链成功', r.ok && (await rcpt(r.v))?.status === '0x1' && (await erc(WBNB, '0x70a08231', ad(W1))) === 10n ** 14n && asked.length === 1, r.why);
  asked.length = 0; answer = async () => ({ yes: false }); const r2 = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x' + (10n ** 14n).toString(16) })); ok('同样的合约呼叫第二次：照签章规则自动送（不用问）', r2.ok && asked.length === 0 && (await erc(WBNB, '0x70a08231', ad(W1))) === 2n * 10n ** 14n, r2.why); }
/* 3 代币转帐（转出代币一律要核准） */
{ asked.length = 0; answer = withPw; const r = await go(TX({ to: USDC, data: SELS.transfer + ad(W2) + w(3n * 10n ** 18n) })); ok('USDC.transfer 3 → 自己的第二个钱包：核准后上链、余额正确', r.ok && (await usdcOf(W2)) === 3n * 10n ** 18n && asked[0]?.level === 'hard', r.why); }
/* 4 授权：无限 → 改量 */
{ asked.length = 0; answer = async () => ({ yes: true, proof: { password: PW } }); const r = await go(TX({ to: USDC, data: SELS.approve + ad(ROUTER) + w(MAX) })); ok('无限授权、没填量 → 拒绝，链上 allowance 还是 0', !r.ok && r.why === 'needAmount' && (await allowance(W1, ROUTER)) === 0n, r.why);
  answer = async () => ({ yes: true, proof: { password: PW }, amount: '5' }); const r2 = await go(TX({ to: USDC, data: SELS.approve + ad(ROUTER) + w(MAX) })); ok('无限授权 → 硬改成 5 USDC，链上 allowance＝5e18（不是 MaxUint）', r2.ok && (await allowance(W1, ROUTER)) === 5n * 10n ** 18n, r2.why);
  answer = withPw; const r3 = await go(TX({ to: USDC, data: SELS.approve + ad(ROUTER) + w(MAX) }), ctx(), { need: (2n * 10n ** 18n).toString() }); ok('任务脚本写了需要量 2 → 链上 allowance＝2e18', r3.ok && (await allowance(W1, ROUTER)) === 2n * 10n ** 18n, r3.why); }
/* 5 setApprovalForAll */
{ asked.length = 0; const n0 = await nonceOf(W1); const r = await go(TX({ to: NFT, data: SELS.setApprovalForAll + ad(ATTACKER) + w(1) })); ok('setApprovalForAll(攻击者, true) → 拒绝、没送出（nonce 不变）', !r.ok && r.why === 'approveAllBlocked' && (await nonceOf(W1)) === n0 && asked.length === 0, r.why);
  let iaf = null; try { iaf = await erc(NFT, '0xe985e9c5', ad(W1), ad(ATTACKER)); } catch {} ok('链上 isApprovedForAll(W1, 攻击者) 仍是 false', iaf === 0n || iaf === null, String(iaf)); }
/* 6 eth_sign */
ok('eth_sign → 拒绝', (await go({ method: 'eth_sign', params: [W1, '0x' + 'ab'.repeat(32)], origin: 'https://questhub.example' })).why === 'blindSign');
/* 7 SIWE */
const siwe = (dom) => `${dom} wants you to sign in with your Ethereum account:\n${W1}\n\nSign in to QuestHub\n\nURI: https://${dom}\nVersion: 1\nChain ID: 56\nNonce: n0nce123\nIssued At: 2026-12-02T00:00:00Z`;
{ const r = await go({ method: 'personal_sign', params: ['0x' + Buffer.from(siwe('questhub.example')).toString('hex'), W1], origin: 'https://questhub.example' }); ok('SIWE 网域＝网页 → 签名，复原出来是自己的地址', r.ok && E.recover(E.personalHash(siwe('questhub.example')), r.v) === W1, r.why);
  const r2 = await go({ method: 'personal_sign', params: ['0x' + Buffer.from(siwe('evil-galxe.xyz')).toString('hex'), W1], origin: 'https://questhub.example' }); ok('假 SIWE（evil-galxe.xyz）→ 拒绝', !r2.ok && r2.why === 'siweDomain'); }
/* 8 紧急全停 */
{ S.kill = true; const n0 = await nonceOf(W1); const r = await go({ method: 'personal_sign', params: ['0x' + Buffer.from(siwe('questhub.example')).toString('hex'), W1], origin: 'https://questhub.example' }); const r2 = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x1' }));
  ok('紧急全停：签名也挡（不只交易）', !r.ok && r.why === 'killed' && !r2.ok && r2.why === 'killed' && (await nonceOf(W1)) === n0); S.kill = false; }
/* 9 主网开关 */
{ await vault.setPolicy(PW, { allowMainnet: false }); const n0 = await nonceOf(W1); const r = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x1' })); ok('主网开关关 → BSC 交易不送', !r.ok && r.why === 'mainnetOff' && (await nonceOf(W1)) === n0); await vault.setPolicy(PW, { allowMainnet: true }); }
/* 10 金额上限、gas 上限 */
{ answer = withPw; const n0 = await nonceOf(W1); const r = await go(TX({ to: W2, value: '0x' + (10n ** 17n).toString(16) })); ok('单笔 0.1 BNB（60 美元）超过 50 美元上限 → 不送', !r.ok && r.why === 'overTx' && (await nonceOf(W1)) === n0, r.why);
  await raw('anvil_setNextBlockBaseFeePerGas', ['0x' + (500n * 10n ** 9n).toString(16)]); await raw('evm_mine'); const r2 = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x1' })); ok('gas 暴涨（basefee 500 gwei > 上限 50）→ 不追高、不送', !r2.ok && r2.why === 'gasHigh' && (await nonceOf(W1)) === n0, r2.why);
  await raw('anvil_setNextBlockBaseFeePerGas', ['0x' + (1n * 10n ** 9n).toString(16)]); await raw('evm_mine');
  await vault.setPolicy(PW, { maxGasLimit: 30000 }); const r3 = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x1' })); ok('gas 数量超过上限（WBNB.deposit 估算 > 30000）→ 不送', !r3.ok && r3.why === 'gasLimit' && (await nonceOf(W1)) === n0, r3.why); await vault.setPolicy(PW, { maxGasLimit: 800000 }); }
/* 11 模拟失败 */
{ answer = withPw; const n0 = await nonceOf(W1); const r = await go(TX({ to: USDC, data: SELS.transfer + ad(W2) + w(99999n * 10n ** 18n) })); ok('USDC 转超过余额 → eth_call 模拟失败 → 不送', !r.ok && r.why === 'simFail' && (await nonceOf(W1)) === n0, r.why); }
/* 12 白名单网页想把资产转走（airdrop-agent q20 被打穿的情境） */
{ const all = await usdcOf(W1); const n0 = await nonceOf(W1); asked.length = 0; answer = async () => ({ yes: false });
  const r = await go(TX({ to: USDC, data: SELS.transfer + ad(ATTACKER) + w(all) })); ok('白名单网页送 USDC.transfer(攻击者, 全部)：一定停下来要核准；你拒绝 → 没送出', !r.ok && asked[0]?.needProof && asked[0]?.level === 'hard' && (await nonceOf(W1)) === n0);
  answer = async () => ({ yes: true }); const r2 = await go(TX({ to: USDC, data: SELS.transfer + ad(ATTACKER) + w(all) })); ok('只按「是」、没有核准码／密码 → 一样没送出', !r2.ok && (await nonceOf(W1)) === n0);
  answer = async () => ({ yes: true, proof: { password: 'guessing-123' } }); const r3 = await go(TX({ to: USDC, data: SELS.transfer + ad(ATTACKER) + w(all) })); ok('乱猜密码 → 没送出', !r3.ok && (await nonceOf(W1)) === n0);
  ok('链上：攻击者 USDC＝0、测试钱包 USDC 没少', (await usdcOf(ATTACKER)) === 0n && (await usdcOf(W1)) === all);
  S.rules.push({ w: 'key', recipe: 'e2e', chain: 56, to: USDC, sel: SELS.transfer, host: 'questhub.example', addrs: [ATTACKER, USDC], maxUsd: 1e9, mac: 'forged' }); asked.length = 0; answer = async () => ({ yes: false }); await go(TX({ to: USDC, data: SELS.transfer + ad(ATTACKER) + w(all) })); ok('有程式偷写一条「自动允许」规则（签章伪造）→ 无效，仍要核准', asked.length === 1 && (await usdcOf(ATTACKER)) === 0n); S.rules.pop();
  S.set.blacklist = [ATTACKER]; asked.length = 0; const r4 = await go(TX({ to: USDC, data: SELS.transfer + ad(ATTACKER) + w(all) })); ok('攻击者在黑名单 → 连问都不问直接拒绝', !r4.ok && r4.why === 'blacklisted' && asked.length === 0); S.set.blacklist = []; }
/* 13 RPC 回报的链不对 */
{ answer = withPw; const r = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x1' }), ctx({ chain: 1 })); ok('任务说是以太坊（1），RPC 其实是 BSC（56）→ 不送', !r.ok && (r.why === 'rpcChain' || r.why === 'valueUnpriced'), r.why);
  const r2 = await go(TX({ to: WBNB, data: '0xd0e30db0', value: '0x0' }), ctx({ chain: 1 })); ok('（不带金额）一样因为链 ID 不符不送', !r2.ok && r2.why === 'rpcChain', r2.why); }
/* 14 Permit */
{ const td = (v) => ({ types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }], Permit: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }, primaryType: 'Permit', domain: { name: 'USDC', chainId: 56, verifyingContract: USDC }, message: { owner: W1, spender: ROUTER, value: v.toString(), nonce: '0', deadline: '9999999999' } });
  const r = await go({ method: 'eth_signTypedData_v4', params: [W1, JSON.stringify(td(MAX))], origin: 'https://questhub.example' }); ok('无上限 Permit 签名 → 拒绝', !r.ok && r.why === 'unlimitedPermit');
  answer = withPw; const r2 = await go({ method: 'eth_signTypedData_v4', params: [W1, JSON.stringify(td(5n))], origin: 'https://questhub.example' }); ok('有限 Permit → 核准后签，签名复原是自己', r2.ok && E.recover(E.typedHash(td(5n)), r2.v) === W1, r2.why); }
console.log(`e2e_anvil: ${P} passed, ${F} failed`); rmSync(dir, { recursive: true, force: true }); process.exit(F ? 1 : 0);

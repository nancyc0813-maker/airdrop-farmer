// v1.2.3：OKX／币安「以后自动」与金库上锁（照 MetaMask：使用者自己的操作／真的自动通过才算活动；手动上锁后不自动解锁）
import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const R = new URL('../lib/', import.meta.url).pathname;
const { makeVault } = await import(R + 'vault.mjs'); const { makeGate } = await import(R + 'auto/gate.mjs');
let pass = 0, fail = 0; const ok = (n, c, x = '') => { if (c) { pass++; console.log('✅ ' + n); } else { fail++; console.log('❌ ' + n + ' ' + x); } };
const w = (v) => BigInt(v).toString(16).padStart(64, '0');
const DAPP = '0x1111111111111111111111111111111111111111', DAPP2 = '0x3333333333333333333333333333333333333333', ME = '0xabcdef0123456789abcdef0123456789abcdef01', PW = 'test pass 12345';
const usdOf = (ch, wei) => (Number(wei) / 1e18) * 600;
const rpc = async (ch, m) => { if (m === 'eth_getCode') return '0x6080'; if (m === 'eth_chainId') return '0x38'; if (m === 'eth_call') return '0x' + w(18); throw new Error('rpc ' + m); };
const TX = (usd, to = DAPP) => ({ method: 'eth_sendTransaction', params: [{ to, data: '0x12345678', value: '0x' + BigInt(Math.round((usd / 600) * 1e18)).toString(16) }], origin: 'https://quest.example' });
const ctx = () => ({ chain: 56, addr: ME, txs: [], recipe: { id: 'rc1', name: 'T', url: 'https://quest.example' }, domains: ['quest.example'] });
const mkKeep = () => { const store = new Map(); return { supported: true, put(id, k) { store.set(id, Buffer.from(k)); return {}; }, get(id) { const k = store.get(id); return k ? Buffer.from(k) : null; }, del(id) { store.delete(id); } }; };
async function setup(keep) {
  const d = mkdtempSync(join(tmpdir(), 'v123va-')); const v = makeVault({ dir: d, keep }); await v.create(PW); await v.unlock(PW);
  const S = { set: { wallet: 'okx', maxTxUsd: 20, maxDayUsd: 50, blacklist: [] }, kill: false, rules: [], spent: [] }; const asked = []; let answer = async () => false;
  const G = makeGate({ S, save() {}, vault: v, rpc, usdOf, wallets: { okx: { send: async () => ({ ok: true, value: '0x' + 'ab'.repeat(32) }), sign: async () => ({ ok: true, value: '0xsig' }) } }, ask: async (c, info) => { asked.push(info); return answer(info); } });
  const run = async (q) => { try { return { ok: true, v: await G.actionGate(ctx(), q) }; } catch (e) { return { ok: false, why: e.why || e.message }; } };
  answer = async (info) => { info.result = { remember: true }; return true; }; await run(TX(2)); answer = async () => false;
  return { d, v, asked, run, S };
}
const st = (v) => (v.status ? v.status() : {});
const isUnlocked = (v) => (typeof v.unlocked === 'function' ? v.unlocked() : !!st(v).unlocked);
{ // 没开「记住这台电脑」
  const { d, v, asked, run } = await setup({ supported: false, put() {}, get() { return null; }, del() {} });
  asked.length = 0; const a = await run(TX(2)); ok('解锁时记住的规则直接通过', a.ok && asked.length === 0, JSON.stringify(a));
  v.lock(); asked.length = 0; const b = await run(TX(2)); ok('没记住这台电脑：上锁后要再问', asked.length === 1 && !b.ok, JSON.stringify(b));
  rmSync(d, { recursive: true, force: true }); }
{ // 开了「记住这台电脑」：闲置上锁（不是使用者按的）→ 自动解锁；使用者按上锁 → 不自动解锁
  const { d, v, asked, run } = await setup(mkKeep());
  let remOk = true; try { await v.remember(true, PW); } catch (e) { remOk = false; console.log('remember err', e.message); }
  ok('可以开「记住这台电脑」', remOk);
  v.lock(); ok('使用者按上锁后金库确实锁住', !isUnlocked(v));
  asked.length = 0; const c = await run(TX(2)); ok('使用者手动上锁后：不自动解锁、要再问', asked.length === 1 && !c.ok && !isUnlocked(v), JSON.stringify({ c, n: asked.length }));
  await v.unlock(PW); ok('输入密码解锁后恢复', isUnlocked(v));
  rmSync(d, { recursive: true, force: true }); }
{ // 重开程式后（金库是锁的，但不是使用者按的）：记住这台电脑会自动解锁，规则仍有效；超过上限、换合约仍要核准
  const keep = mkKeep(); const { d, v, S } = await setup(keep); await v.remember(true, PW);
  const v2 = makeVault({ dir: d, keep }); ok('重开后金库是锁的', !isUnlocked(v2));
  const asked = [];
  const G = makeGate({ S, save() {}, vault: v2, rpc, usdOf, wallets: { okx: { send: async () => ({ ok: true, value: '0x' + 'ab'.repeat(32) }), sign: async () => ({ ok: true, value: '0xsig' }) } }, ask: async (c, info) => { asked.push(info); return false; } });
  const run = async (q) => { try { return { ok: true, v: await G.actionGate(ctx(), q) }; } catch (e) { return { ok: false, why: e.why || e.message }; } };
  asked.length = 0; const a = await run(TX(2)); ok('记住这台电脑：重开后「以后自动」仍有效（自动解锁）', a.ok && asked.length === 0 && isUnlocked(v2), JSON.stringify({ a, n: asked.length }));
  asked.length = 0; const b = await run(TX(30)); ok('超过上限仍要核准', asked.length === 1 && !b.ok, JSON.stringify(asked[0]?.why));
  asked.length = 0; const c = await run(TX(2, DAPP2)); ok('换合约仍要核准', asked.length === 1 && !c.ok);
  rmSync(d, { recursive: true, force: true }); }
{ // touch 的实际行为：只有「记住的规则让一笔自动通过」才重设闲置计时；不相符或被拒的请求不算
  const { d, v, asked, run } = await setup({ supported: false, put() {}, get() { return null; }, del() {} });
  const real = globalThis.setTimeout; let n = 0; globalThis.setTimeout = (fn, ms, ...a) => { if (ms >= 60e3) n++; return real(fn, 1e9, ...a); };
  try {
    n = 0; await run(TX(2)); ok('记住的规则自动通过 → 重设闲置计时', n >= 1, 'n=' + n);
    n = 0; await run(TX(2, DAPP2)); ok('不相符的请求（被拒）→ 不重设闲置计时', n === 0, 'n=' + n);
  } finally { globalThis.setTimeout = real; }
  rmSync(d, { recursive: true, force: true }); }
{ // 解除紧急全停输入的密码同时解锁金库；手动上锁时自动排程先不跑
  const sv = (await import('node:fs')).readFileSync(new URL('../server.mjs', import.meta.url), 'utf8'); const rn = (await import('node:fs')).readFileSync(R + 'auto/runner.mjs', 'utf8');
  ok('解除紧急全停用 VAULT.unlock（同时解锁）', /if \(a === 'kill'\) \{ if \(!b\.on && VAULT\.exists\(\)\) \{ try \{ await VAULT\.unlock\(/.test(sv));
  ok('手动上锁时自动排程不跑、只通知一次', /if \(S\.set\.wallet !== 'ext' && vault\?\.userLocked\?\.\(\)\) \{/.test(rn) && /why: 'vaultUserLocked'/.test(rn));
  const keep = { supported: false, put() {}, get() { return null; }, del() {} }; const d = mkdtempSync(join(tmpdir(), 'v123ul-')); const v = makeVault({ dir: d, keep }); await v.create(PW); await v.unlock(PW);
  ok('解锁时 userLocked = false', v.userLocked() === false); v.lock(); ok('手动上锁 userLocked = true', v.userLocked() === true); await v.unlock(PW); ok('输入密码解锁后 userLocked = false', v.userLocked() === false);
  rmSync(d, { recursive: true, force: true }); }
console.log(`v123_vault_activity: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);

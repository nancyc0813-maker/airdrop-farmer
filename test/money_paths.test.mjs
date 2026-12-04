// 「动到钱的路径」补测：OKX／币安路径的每笔／每日上限、记住的规则不能超过签章的金额、核准等待中按紧急全停、
// 本地钱包同时塞好几笔不能绕过每日上限、批次跑到一半紧急全停、伺服器 API（调高上限要密码、汇出／改上限要密码、
// 只按「是」不算数、全停后不能跑／继续、解除全停要密码）。
// 跑法：node test/money_paths.test.mjs（伺服器那段会自己开一个测试模式的伺服器在 17911 埠，用 headless Chrome）
import { mkdtempSync, rmSync, cpSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { spawn } from 'node:child_process';
const ROOT = new URL('..', import.meta.url).pathname; const L = ROOT + 'lib/';
const { makeVault } = await import(L + 'vault.mjs'); const { makeGate } = await import(L + 'auto/gate.mjs'); const { makeAuto } = await import(L + 'auto/runner.mjs'); const { findBrowser } = await import(L + 'auto/cdp.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c || x === '' ? '' : String(x).slice(0, 300)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const w = (v) => BigInt(v).toString(16).padStart(64, '0'); const ad = (a) => a.toLowerCase().slice(2).padStart(64, '0');
const DAPP = '0x1111111111111111111111111111111111111111', ME = '0xabcdef0123456789abcdef0123456789abcdef01';
const PX = 600; const usdOf = (ch, wei) => (ch === 56 ? (Number(wei) / 1e18) * PX : null); /* 1 BNB = 600 美元 */
const rpc = async (ch, m) => { if (m === 'eth_getCode') return '0x6080'; if (m === 'eth_chainId') return '0x38'; if (m === 'eth_call') return '0x' + w(18); throw new Error('rpc ' + m); };
const TX = (usd, o = {}) => ({ method: 'eth_sendTransaction', params: [{ to: DAPP, data: '0x12345678', value: '0x' + BigInt(Math.round((usd / PX) * 1e18)).toString(16) }], origin: 'https://quest.example', ...o });
const ctx = () => ({ chain: 56, addr: ME, txs: [], recipe: { id: 'rc1', name: 'T', url: 'https://quest.example' }, domains: ['quest.example'] });
const keep = { supported: false, put() {}, get() { return null; }, del() {} };

/* ---------- ① OKX／币安钱包路径（不是本地私钥）：上限＝超过就一定要你用核准密码批准；全停挡得住 ---------- */
{ const d = mkdtempSync(join(tmpdir(), 'mp1-')); const v = makeVault({ dir: d, keep }); await v.create('money pass 1'); await v.unlock('money pass 1');
  const S = { set: { wallet: 'okx', maxTxUsd: 20, maxDayUsd: 50, blacklist: [] }, kill: false, rules: [], spent: [] }; const sent = []; const asked = []; let answer = async () => false;
  const G = makeGate({ S, save() {}, vault: v, rpc, usdOf, wallets: { okx: { send: async (ch, t) => { sent.push(t); return { ok: true, value: '0x' + 'ab'.repeat(32) }; }, sign: async () => ({ ok: true, value: '0xsig' }) } }, ask: async (c, info) => { asked.push(info); return answer(info); } });
  const run = async (q, c = ctx()) => { try { return { ok: true, v: await G.actionGate(c, q) }; } catch (e) { return { ok: false, why: e.why || e.message }; } };
  const r1 = await run(TX(30)); ok('OKX：单笔 30 美元 > 每笔上限 20 → 一定跳核准（hard、写明 overTx）、你没核准就不送', !r1.ok && asked[0]?.level === 'hard' && asked[0].why.includes('overTx') && !sent.length, JSON.stringify(asked[0] && { l: asked[0].level, w: asked[0].why }));
  asked.length = 0; S.spent = [{ d: new Date().toLocaleDateString('sv-SE'), usd: 45, at: Date.now() }];
  { const { localDay } = await import(L + 'auto/policy.mjs'); S.spent[0].d = localDay(); }
  const r2 = await run(TX(10)); ok('OKX：今天已花 45、这笔 10 > 每日 50 → 一定跳核准（overDay）、没核准不送', !r2.ok && asked[0]?.level === 'hard' && asked[0].why.includes('overDay') && !sent.length, JSON.stringify(asked[0]?.why));
  S.spent = []; asked.length = 0;
  /* 记住的规则（金库签章）只放行签章时的金额：超过就又要问 */
  answer = async (info) => { info.result = { remember: true }; return true; }; const a = await run(TX(2)); const nRules = S.rules.length; asked.length = 0; answer = async () => false;
  const b = await run(TX(2)); const askedSmall = asked.length; const c = await run(TX(15));
  ok('OKX：核准＋记住 2 美元的互动 → 下次同样的 2 美元自动（不问）', a.ok && nRules === 1 && b.ok && askedSmall === 0, JSON.stringify({ a: a.why, b: b.why, nRules, askedSmall }));
  ok('OKX：同一条规则、金额变 15 美元（超过签章的 2×1.5+1）→ 又要问你、没核准不送', !c.ok && asked.length === 1, JSON.stringify({ c: c.why, asked: asked.length }));
  S.rules[0].maxUsd = 1e6; asked.length = 0; const c2 = await run(TX(15)); ok('OKX：别的程式把规则金额改大 → 签章不对 → 照样要问', !c2.ok && asked.length === 1);
  /* 核准等待中按紧急全停：就算之后有人按「是」也不送 */
  S.rules = []; sent.length = 0; answer = async (info) => { S.kill = true; info.result = {}; return true; }; const k = await run(TX(1));
  ok('OKX：等你核准时按了紧急全停 → 核准回来也不送（killed）', !k.ok && /killed/.test(k.why) && !sent.length, k.why);
  S.kill = false; answer = async () => true; S.kill = true; const k2 = await run(TX(1)); ok('OKX：紧急全停中 → 交易一进闸门就挡（不问、不送）', !k2.ok && /killed/.test(k2.why) && !sent.length);
  rmSync(d, { recursive: true, force: true }); }

/* ---------- ② 本地私钥钱包：同时塞好几笔不能绕过每日上限；核准等待中全停 → 不签 ---------- */
{ const d = mkdtempSync(join(tmpdir(), 'mp2-')); const v = makeVault({ dir: d, keep }); const PW = 'money pass 2'; await v.create(PW); v.importMnemonic('test test test test test test test test test test test junk', 1);
  await v.setPolicy(PW, { allowMainnet: true, maxTxUsd: 20, maxDayUsd: 30, maxGasUsd: 1, maxGwei: 50, maxGasLimit: 500000 });
  const A0 = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266'; const raws = []; let nonce = 0;
  const rpc2 = async (ch, m, p) => { if (m === 'eth_getCode') return '0x6080'; if (m === 'eth_chainId') return '0x38'; if (m === 'eth_call') return '0x'; if (m === 'eth_estimateGas') return '0x' + (50000).toString(16); if (m === 'eth_getBlockByNumber') return { baseFeePerGas: '0x3b9aca00' }; if (m === 'eth_maxPriorityFeePerGas') return '0x5f5e100'; if (m === 'eth_getTransactionCount') return '0x' + (nonce).toString(16);
    if (m === 'eth_sendRawTransaction') { raws.push(p[0]); nonce++; await sleep(30); return '0x' + String(raws.length).padStart(64, '0'); } if (m === 'eth_getTransactionReceipt') return { blockNumber: '0x1', status: '0x1', gasUsed: '0xc350', effectiveGasPrice: '0x77359400' }; if (m === 'eth_getTransactionByHash') return { value: '0x0' }; throw new Error('rpc ' + m); };
  const S = { set: { wallet: 'key', blacklist: [] }, kill: false, rules: [], spent: [] };
  const G = makeGate({ S, save() {}, vault: v, rpc: rpc2, usdOf, ask: async (c, info) => { info.result = {}; return G.checkProof({ needProof: true }, { password: PW }); }, waitMs: 50, pollMs: 5 });
  const cx = () => ({ ...ctx(), addr: A0 });
  const rs = await Promise.all([1, 2, 3].map(() => G.actionGate(cx(), TX(12)).then(() => 'sent', (e) => e.why || e.message)));
  ok('本地钱包：同时塞 3 笔各 12 美元（每日上限 30）→ 只送得出 2 笔、第 3 笔 overDay', raws.length === 2 && rs.filter((x) => x === 'sent').length === 2 && rs.includes('overDay'), JSON.stringify({ rs, n: raws.length }));
  raws.length = 0; S.spent = []; S.rules = [];
  const G2 = makeGate({ S, save() {}, vault: { claimSigner: () => v.claimSigner2?.() } , rpc: rpc2, usdOf, ask: async () => true });
  /* 用同一个金库再建闸门：签名能力只给一次 → 第二个闸门没有签名能力，什么都签不了 */
  let why2 = ''; try { await G2.actionGate(cx(), TX(1)); } catch (e) { why2 = e.why || e.message; } ok('签名能力只有第一个闸门拿得到：再建一个闸门也签不了（noWallet）', why2 === 'noWallet' && !raws.length, why2);
  const G3 = makeGate({ S, save() {}, vault: { claimSigner: () => { try { return v.claimSigner(); } catch { return null; } } }, rpc: rpc2, usdOf, ask: async () => true });
  let why3 = ''; try { await G3.actionGate(cx(), TX(1)); } catch (e) { why3 = e.why || e.message; } ok('金库的 claimSigner 第二次呼叫拿不到签名能力', why3 === 'noWallet' && !raws.length, why3);
  rmSync(d, { recursive: true, force: true }); }

/* ---------- ③ runner：批次跑到一半紧急全停 → 下一个钱包不会开始；全停中不能跑／继续；只按「是」不算数 ---------- */
if (findBrowser()) { const d = mkdtempSync(join(tmpdir(), 'mp3-')); const files = {}; const A1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', A2 = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
  files['auto.json'] = JSON.stringify({ recipes: { r1: { id: 'r1', key: 'k', name: 'wait', url: 'https://quest.example/', chain: 56, domains: ['quest.example'], steps: [{ do: 'wait', ms: 6000 }], doneText: 'x', everyH: 24 } }, set: { wallet: 'key', keyAddrs: [A1, A2], gapMin: 0.05, gapMax: 0.05 } });
  const fv = { exists: () => true, unlocked: () => true, state: () => ({ accts: [{ a: A1 }, { a: A2 }] }), claimSigner: () => ({ addrs: () => [A1, A2], unlocked: () => true, ruleOk: () => false, policy: () => ({}) }), verify: async (pw) => { if (pw !== 'pw ok 123') throw Object.assign(new Error('bad'), { code: 'badPassword' }); } };
  const AU = makeAuto({ dir: d, read: (f, dflt) => (f in files ? JSON.parse(files[f]) : dflt), write: (f, v) => { files[f] = JSON.stringify(v); }, wallets: {}, vault: fv, headless: true });
  const p = AU.runAll('r1'); await sleep(2500); await AU.kill(true); const r = await p; const st = AU.state();
  ok('批次（2 个钱包）跑到第 1 个时紧急全停 → 第 2 个钱包没有开始', st.runs.length === 1 && st.runs[0].status === 'stopped' && !r.ok && st.kill === true, JSON.stringify({ n: st.runs.length, s: st.runs.map((x) => [x.status, x.why]), r }));
  ok('全停中：跑任务 → killed', (await AU.run('r1')).err === 'killed'); ok('全停中：批次 → 不会跑', !(await AU.runAll('r1')).ok && AU.state().runs.length === 1);
  ok('全停中：继续停下来的任务 → killed', (await AU.resume('nope')).err === 'killed');
  await AU.kill(false); ok('只按「是」（没有密码）→ 不算数（needProof）', AU.gateAnswer('nope', true).ok === false);
  await AU.close(); rmSync(d, { recursive: true, force: true }); } else console.log('⚠ 没有 Chrome：跳过 runner 批次测试');

/* ---------- ④ 伺服器 API：调高上限／汇出／改上限／解除全停都要密码，只按「是」不算数 ---------- */
{ const APP = mkdtempSync(join(tmpdir(), 'mp4-')); for (const f of ['server.mjs', 'version.json', 'lib', 'ui', 'assets']) cpSync(join(ROOT, f), join(APP, f), { recursive: true });
  const PORT = 17911; const srv = spawn(process.execPath, [join(APP, 'server.mjs')], { cwd: APP, env: { ...process.env, LUMAO_TEST: '1', LUMAO_KEYS: '1', LUMAO_PORT: String(PORT), LUMAO_HEADLESS: '1' }, stdio: 'ignore' });
  let K = ''; for (let i = 0; i < 60 && !K; i++) { await sleep(500); try { K = (await import('node:fs')).readFileSync(join(APP, 'data', 'url.txt'), 'utf8').split('k=')[1].trim(); } catch {} }
  let until = 0; /* 密码错几次后金库会暂时锁住（2、4、8… 秒）：每次呼叫前等锁解开，结果才是真的「密码对／错」 */
  const api = async (pth, b) => { const ms = until - Date.now(); if (ms > 0) await sleep(ms + 300); const r = await (await fetch(`http://127.0.0.1:${PORT}/api/${pth}`, { method: b ? 'POST' : 'GET', headers: { 'x-k': K, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined })).json(); if (r && r.until) until = Math.max(until, r.until); return r; };
  try { ok('伺服器启动', !!K);
    const s0 = (await api('state')).auto.set; ok('还没建金库：调高 OKX 每笔上限 → 拒绝（noVault）', (await api('auto/set', { maxTxUsd: s0.maxTxUsd + 100 })).err === 'noVault' && (await api('state')).auto.set.maxTxUsd === s0.maxTxUsd);
    const PW = 'server money pass 1'; ok('建立金库', (await api('vault/create', { password: PW })).ok);
    ok('调高每笔上限：没密码 → 拒绝、没改', (await api('auto/set', { maxTxUsd: 500 })).err === 'badPassword' && (await api('state')).auto.set.maxTxUsd === s0.maxTxUsd);
    ok('调高每日上限：密码错 → 拒绝、没改', (await api('auto/set', { maxDayUsd: 5000, password: 'nope nope 1' })).err === 'badPassword' && (await api('state')).auto.set.maxDayUsd === s0.maxDayUsd);
    ok('调高同时夹带别的设定（autopilot）：没密码 → 整批不改', (await api('auto/set', { maxTxUsd: 999, autopilot: true })).err === 'badPassword' && (await api('state')).auto.set.autopilot === false);
    ok('调高每笔上限：密码对 → 改成功', (await api('auto/set', { maxTxUsd: 25, password: PW })).ok && (await api('state')).auto.set.maxTxUsd === 25);
    ok('调低上限：不用密码', (await api('auto/set', { maxTxUsd: 10, maxDayUsd: 20 })).ok && (await api('state')).auto.set.maxTxUsd === 10);
    ok('state 里没有密码', !JSON.stringify(await api('state')).includes(PW));
    ok('改本地钱包上限（金库 policy）：没密码 → 拒绝', !(await api('vault/policy', { policy: { maxTxUsd: 9999, allowMainnet: true } })).ok);
    const g = await api('vault/gen', { n: 1 }); const A = g.added?.[0];
    ok('汇出私钥／助记词／keystore：没密码 → 不给', !(await api('vault/export', { addr: A, kind: 'pk' })).ok && !(await api('vault/export', { addr: A, kind: 'mnemonic' })).ok && !(await api('vault/export', { addr: A, kind: 'keystore' })).ok && !(await api('vault/exportMany', { addrs: [A] })).ok);
    ok('汇出 keystore：另设的 keystore 密码太弱 → 不给', (await api('vault/export', { addr: A, kind: 'keystore', password: PW, ksPassword: '123' })).err === 'weakPw');
    ok('核准：只按「是」→ 不算数（needProof／noGate）', !(await api('auto/gate', { id: 'g1', yes: true })).ok);
    ok('核准：密码错 → 不算数', !(await api('vault/approve', { id: 'g1', password: 'wrong wrong 1' })).ok);
    ok('紧急全停', (await api('auto/kill', { on: true })).ok && (await api('state')).auto.kill === true);
    ok('全停中：金库跟着上锁', (await api('state')).vault.unlocked === false);
    ok('全停中：跑任务 → 不会跑', !(await api('auto/run', { id: 'none' })).ok || (await api('state')).auto.runs.length === 0);
    ok('解除全停：没密码 → 不行', (await api('auto/kill', { on: false })).err === 'badPassword' && (await api('state')).auto.kill === true);
    ok('解除全停：密码对 → 解除', (await api('auto/kill', { on: false, password: PW })).ok && (await api('state')).auto.kill === false);
  } finally { srv.kill(); await sleep(500); rmSync(APP, { recursive: true, force: true }); } }

console.log(`money_paths: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

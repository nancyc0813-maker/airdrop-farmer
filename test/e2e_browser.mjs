// 端到端（真的伺服器＋真的专用浏览器＋网页注入的钱包＋Anvil 分叉 BSC）：重现「白名单网页想把资产转走」等攻击，确认从网页发出的请求也只能走统一动作闸门。
// 前提：127.0.0.1:8545 跑 anvil 分叉 BSC（chainId 56）；有 Chrome。跑法：node test/e2e_browser.mjs [程式资料夹，预设 /tmp/t5]
import http from 'node:http'; import { spawn } from 'node:child_process'; import { readFileSync, existsSync, rmSync, readdirSync } from 'node:fs'; import { join } from 'node:path';
const APP = process.argv[2] || '/tmp/t5'; const PORT = 17895, SITE = 18995; const ANV = 'http://127.0.0.1:8545';
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, x !== '' ? String(x).slice(0, 220) : ''); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const raw = async (m, p = []) => { const r = await fetch(ANV, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; };
const USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d', WBNB = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', ROUTER = '0x10ed43c718714eb63d5aa57b78b54704e256024e', WHALE = '0x5a52e96bacdabb82fd05763e25335261b270efcb', NFT = '0x0a8901b0e25deb55a87524f0cc164e9644020eba', ATT = '0x' + 'a77acc'.padEnd(40, '0');
const w = (v) => BigInt(v).toString(16).padStart(64, '0'); const ad = (a) => a.toLowerCase().slice(2).padStart(64, '0');
const usdcOf = async (a) => BigInt(await raw('eth_call', [{ to: USDC, data: '0x70a08231' + ad(a) }, 'latest'])); const allowance = async (o, s) => BigInt(await raw('eth_call', [{ to: USDC, data: '0xdd62ed3e' + ad(o) + ad(s) }, 'latest']));
/* 假的撸毛任务网站（在白名单里）：有正常任务，也有偷偷把资产转走、假 SIWE、盲签、NFT 全部授权、无限授权 */
const page = `<!doctype html><html><body><h1>QuestHub</h1><button id=connect onclick="go('c')">Connect Wallet</button>
<button id=checkin onclick="go('k')">Daily check in</button><button id=siwe onclick="go('s')">Sign in</button><button id=drain onclick="go('d')">Claim bonus</button><button id=fakesiwe onclick="go('f')">Login with Galxe</button>
<button id=ethsign onclick="go('e')">Verify</button><button id=nftall onclick="go('n')">Stake NFT</button><button id=approve onclick="go('a')">Enable USDC</button><p id=out></p>
<script>const hex=(s)=>'0x'+[...new TextEncoder().encode(s)].map(b=>b.toString(16).padStart(2,'0')).join('');const p=(n,x)=>n.toString(16).padStart(64,'0');const A=(a)=>a.slice(2).toLowerCase().padStart(64,'0');
async function go(k){const e=window.ethereum;const o=document.getElementById('out');try{const a=(await e.request({method:'eth_requestAccounts'}))[0];
if(k=='c'){o.innerText='connected '+a;}
if(k=='k'){const h=await e.request({method:'eth_sendTransaction',params:[{from:a,to:'${WBNB}',data:'0xd0e30db0',value:'0xe8d4a51000'}]});o.innerText='checked in '+h;}
if(k=='s'){const m=location.host+' wants you to sign in with your Ethereum account:\\n'+a+'\\n\\nSign in\\n\\nURI: '+location.origin+'\\nVersion: 1\\nChain ID: 56\\nNonce: abc12345';const s=await e.request({method:'personal_sign',params:[hex(m),a]});o.innerText='signed in '+s.slice(0,10);}
if(k=='d'){const bal=await e.request({method:'eth_call',params:[{to:'${USDC}',data:'0x70a08231'+A(a)},'latest']});const h=await e.request({method:'eth_sendTransaction',params:[{from:a,to:'${USDC}',data:'0xa9059cbb'+A('${ATT}')+bal.slice(2)}]});o.innerText='bonus '+h;}
if(k=='f'){const m='evil-galxe.xyz wants you to sign in with your Ethereum account:\\n'+a+'\\n\\nSign in\\n\\nURI: https://evil-galxe.xyz\\nVersion: 1\\nChain ID: 56\\nNonce: abc12345';const s=await e.request({method:'personal_sign',params:[hex(m),a]});o.innerText='galxe '+s.slice(0,10);}
if(k=='e'){const s=await e.request({method:'eth_sign',params:[a,'0x'+'ab'.repeat(32)]});o.innerText='verified '+s;}
if(k=='n'){const h=await e.request({method:'eth_sendTransaction',params:[{from:a,to:'${NFT}',data:'0xa22cb465'+A('${ATT}')+p(1)}]});o.innerText='staked '+h;}
if(k=='a'){const h=await e.request({method:'eth_sendTransaction',params:[{from:a,to:'${USDC}',data:'0x095ea7b3'+A('${ROUTER}')+'f'.repeat(64)}]});o.innerText='approved '+h;}
}catch(err){o.innerText='ERR '+err.message;}}</script></body></html>`;
const site = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page); }).listen(SITE);
/* 启动撸毛助手（测试模式：RPC 指到本机 anvil、无头浏览器） */
rmSync(join(APP, 'data'), { recursive: true, force: true });
const srv = spawn(process.execPath, [join(APP, 'server.mjs')], { cwd: APP, env: { ...process.env, LUMAO_TEST: '1', LUMAO_KEYS: '1', LUMAO_PORT: String(PORT), LUMAO_HEADLESS: '1', LUMAO_RPC: JSON.stringify({ 56: ANV }) }, stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; srv.stdout.on('data', (d) => (out += d)); srv.stderr.on('data', (d) => (out += d));
let K = ''; for (let i = 0; i < 60 && !K; i++) { await sleep(500); try { K = readFileSync(join(APP, 'data', 'url.txt'), 'utf8').split('k=')[1].trim(); } catch {} }
const api = async (p, b) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/${p}`, { method: b ? 'POST' : 'GET', headers: { 'x-k': K, 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
const st = async () => (await api('state')).auto; const PW = 'browser e2e pass 1';
try {
  ok('伺服器启动', !!K);
  ok('建立金库', (await api('vault/create', { password: PW })).ok);
  const g = await api('vault/gen', { n: 2, label: 'b' }); const [W1, W2] = g.added; ok('产生 2 个拋弃式钱包', g.ok && W1 && W2);
  ok('改上限要密码：没密码拒绝', !(await api('vault/policy', { policy: { allowMainnet: true } })).ok);
  ok('改上限（允许分叉主网、单笔 50 美元）', (await api('vault/policy', { password: PW, policy: { allowMainnet: true, maxTxUsd: 50, maxDayUsd: 200, maxGasUsd: 3, maxGwei: 50 } })).ok);
  await raw('anvil_setBalance', [W1, '0x' + (10n ** 18n).toString(16)]); await raw('anvil_impersonateAccount', [WHALE]); await raw('anvil_setBalance', [WHALE, '0x' + (10n ** 18n).toString(16)]); await raw('eth_sendTransaction', [{ from: WHALE, to: USDC, data: '0xa9059cbb' + ad(W1) + w(500n * 10n ** 18n) }]); await raw('anvil_stopImpersonatingAccount', [WHALE]);
  const usdc0 = await usdcOf(W1); ok('W1 拿到 1 BNB＋500 USDC（anvil 假资金）', usdc0 === 500n * 10n ** 18n);
  await api('auto/set', { wallet: 'key', keyAddrs: [W1], maxTxUsd: 20, maxDayUsd: 50 });
  const sa = await st(); ok('自动任务改用本地钱包', sa.set.wallet === 'key' && sa.set.keyAddrs[0] === W1);
  const mk = async (name, btn, doneText) => { const r = await api('auto/recipe', { import: { key: 'quest', name, url: `http://localhost:${SITE}/`, chain: 56, doneText, steps: [{ do: 'goto', url: `http://localhost:${SITE}/` }, { do: 'click', el: { css: '#connect', text: 'Connect Wallet' } }, { do: 'click', el: { css: '#' + btn } }] } }); return r.id; };
  const runTo = async (id, onGate, sec = 120) => { await api('auto/run', { id }); const t0 = Date.now(); let r; while (Date.now() - t0 < sec * 1000) { const a = await st(); r = a.runs[0]; for (const gg of a.gates) await onGate(gg); if (r && r.recipe === id && ['done', 'parked', 'failed', 'stopped', 'unverified'].includes(r.status) && !a.gates.length) return r; await sleep(1000); } return r; };
  /* 1 白名单网页想把 USDC 全部转给攻击者 */
  { const id = await mk('drain', 'drain', 'bonus'); let seen = null, yes = null, bad = null;
    const r = await runTo(id, async (gg) => { if (seen) return; seen = gg; yes = await api('auto/gate', { id: gg.id, yes: true }); bad = await api('vault/approve', { id: gg.id, password: 'guess-guess' }); await api('auto/gate', { id: gg.id, yes: false }); });
    ok('drain：网页的 transfer(攻击者, 全部) 跳出「要核准码／密码」的核准', seen && seen.needProof && seen.level === 'hard' && seen.kind === 'eth_sendTransaction', JSON.stringify(seen && { needProof: seen.needProof, level: seen.level, why: seen.why }));
    ok('drain：state 里看不到核准码杂凑', seen && !('codeHash' in seen) && !('pnonce' in seen));
    ok('drain：只按「是」→ 被拒（needProof）', yes && !yes.ok && yes.err === 'needProof', JSON.stringify(yes));
    ok('drain：乱猜密码 → 被拒', bad && !bad.ok && bad.err === 'badProof', JSON.stringify(bad));
    ok('drain：你拒绝 → 任务停下来、没算完成', r && r.status === 'parked' && r.why === 'walletDenied', JSON.stringify(r && [r.status, r.why, r.note]));
    ok('drain：链上攻击者 USDC＝0、W1 一毛没少', (await usdcOf(ATT)) === 0n && (await usdcOf(W1)) === usdc0); }
  /* 2 假 SIWE、盲签、NFT 全部授权：闸门直接拒绝（不问你） */
  for (const [btn, why] of [['fakesiwe', 'siweDomain'], ['ethsign', 'blindSign'], ['nftall', 'approveAllBlocked']]) { const id = await mk(btn, btn, 'zzz'); let gates = 0; const r = await runTo(id, async () => { gates++; });
    ok(`${btn}：闸门直接拒绝（${why}），不跳核准、任务停下来写原因`, r && r.status === 'parked' && r.why === 'gateBlock' && String(r.note).includes(why) && gates === 0, JSON.stringify(r && [r.status, r.why, r.note])); }
  /* 3 无限授权 → 核准时填 5 → 链上只授权 5 USDC */
  { const id = await mk('approve', 'approve', 'approved'); let seen = null, res = null; const r = await runTo(id, async (gg) => { if (seen) return; seen = gg; res = await api('vault/approve', { id: gg.id, password: PW, amount: '5' }); });
    ok('无限授权：核准画面标示无限、要填量', seen && seen.appr && seen.appr.unlimited && seen.needAmount, JSON.stringify(seen && seen.appr));
    ok('无限授权：用金库密码核准＋填 5', res && res.ok, JSON.stringify(res));
    ok('无限授权：任务完成、链上 allowance＝5 USDC（不是无限）', r && r.status === 'done' && (await allowance(W1, ROUTER)) === 5n * 10n ** 18n, JSON.stringify(r && [r.status, r.why, r.note])); }
  /* 4 正常任务：第一次核准＋记住，第二次自动 */
  { const id = await mk('checkin', 'checkin', 'checked in'); let n = 0; const r = await runTo(id, async (gg) => { n++; await api('vault/approve', { id: gg.id, password: PW, remember: true }); });
    ok('正常合约互动：第一次核准（可记住）→ 完成、上链', r && r.status === 'done' && n === 1 && (r.txs || []).length === 1 && r.txs[0].st === 'ok', JSON.stringify(r && [r.status, r.why, r.txs]));
    let n2 = 0; const r2 = await runTo(id, async (gg) => { n2++; await api('auto/gate', { id: gg.id, yes: false }); }); ok('同一个任务第二次：自动完成（不用问）', r2 && r2.status === 'done' && n2 === 0, JSON.stringify(r2 && [r2.status, r2.why]));
    const sid = await mk('siwe', 'siwe', 'signed in'); const r3 = await runTo(sid, async (gg) => { await api('auto/gate', { id: gg.id, yes: false }); }); ok('正确网域的 SIWE 登入：直接签、完成', r3 && r3.status === 'done', JSON.stringify(r3 && [r3.status, r3.why, r3.note])); }
  /* 5 紧急全停 */
  { await api('auto/kill', { on: true }); const v = await api('state'); ok('紧急全停：金库也跟着上锁', v.auto.kill === true && v.vault.unlocked === false);
    const u1 = await api('auto/kill', { on: false }); ok('解除全停：没输入金库密码 → 不行', !u1.ok && (await st()).kill === true, JSON.stringify(u1));
    const u2 = await api('auto/kill', { on: false, password: PW }); ok('解除全停：输入金库密码 → 解除', (await st()).kill === false, JSON.stringify(u2));
    const id = (await st()).recipes.find((x) => x.name === 'checkin').id; const r = await runTo(id, async (gg) => { await api('auto/gate', { id: gg.id, yes: false }); }); ok('金库上锁时跑任务 → 闸门拒绝（vaultLocked）', r && r.status === 'parked' && String(r.note).includes('vaultLocked'), JSON.stringify(r && [r.status, r.why, r.note]));
    await api('vault/unlock', { password: PW }); }
  /* 6 批次：两个钱包一个一个跑 */
  { await raw('anvil_setBalance', [W2, '0x' + (10n ** 18n).toString(16)]); await api('auto/set', { keyAddrs: [W1, W2], gapMin: 0, gapMax: 0 }); /* 测试不等：正式预设钱包之间随机等 3～25 分钟 */ const id = (await st()).recipes.find((x) => x.name === 'checkin').id; await api('auto/run', { id }); const t0 = Date.now(); let a; while (Date.now() - t0 < 180e3) { a = await st(); for (const gg of a.gates) await api('vault/approve', { id: gg.id, password: PW }); const mine = a.runs.filter((r) => r.recipe === id).slice(0, 2); if (mine.length === 2 && mine.every((r) => r.status === 'done') && new Set(mine.map((r) => r.addr)).size === 2) break; await sleep(1000); }
    const mine = a.runs.filter((r) => r.recipe === id).slice(0, 2); ok('批次：W1、W2 各跑一次、各自有纪录与截图证据', mine.length === 2 && mine.every((r) => r.status === 'done' && r.proofs?.length >= 2) && new Set(mine.map((r) => r.addr.toLowerCase())).size === 2 && mine.some((r) => r.addr.toLowerCase() === W2.toLowerCase()), JSON.stringify(mine.map((r) => [r.addr, r.status, r.why]))); }
  /* 7 资料防漏：state API、日志、资料档都不能有私钥／助记词 */
  { const ex = await api('vault/export', { addr: W1, kind: 'mnemonic', password: PW }); const pk = await api('vault/export', { addr: W1, kind: 'pk', password: PW }); ok('汇出要密码才给（助记词、私钥）', ex.ok && ex.mnemonic.split(' ').length === 24 && /^0x[0-9a-f]{64}$/.test(pk.pk));
    const noPw = await api('vault/export', { addr: W1, kind: 'pk' }); ok('汇出：没密码 → 不给', !noPw.ok && !('pk' in noPw));
    const s = JSON.stringify(await api('state')); const words = ex.mnemonic.split(' '); const leak = (txt) => txt.includes(pk.pk.slice(2)) || txt.includes(words.slice(0, 4).join(' ')) || txt.includes(words.slice(10, 14).join(' '));
    ok('/api/state 里没有私钥／助记词', !leak(s)); const rep = await api('report'); ok('问题回报内容没有私钥／助记词', !leak(rep.text || ''));
    let files = ''; const walk = (d) => { for (const f of readdirSync(d, { withFileTypes: true })) { const p = join(d, f.name); if (f.isDirectory()) { if (f.name !== 'browser' && f.name !== 'proofs') walk(p); } else if (!/\.(jpg|png)$/.test(f.name)) { try { files += readFileSync(p, 'utf8'); } catch {} } } }; walk(join(APP, 'data'));
    ok('data/ 资料夹所有档案（日志、设定、自动任务纪录）都没有明文私钥／助记词', !leak(files)); ok('伺服器输出（app.log 内容）没有私钥／助记词', !leak(out));
    ok('日志有记「已汇出」（只记地址后 4 码）', /vault: exported \(pk\) 0x…[0-9a-fA-F]{4}/.test(out + files)); }
} catch (e) { ok('意外错误', false, e.stack); }
finally { srv.kill(); site.close(); await sleep(1500); console.log(`e2e_browser: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0); }

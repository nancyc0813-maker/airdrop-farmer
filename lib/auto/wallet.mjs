// 钱包后端：撸毛助手不保管、不经手私钥。
//  okx：OKX AI 钱包（官方 onchainos 命令列，私钥在 OKX 的 TEE 安全环境；能登入网站＝personal_sign、EIP-712，能呼叫任意合约）
//  baw：币安 AI 钱包（官方 baw 命令列；只有 EIP-712 签名，所以多数网站登入不了，只拿来重复做「不用登入网站」的链上交易）
//  ext：你自己装在专用浏览器里的钱包插件（撸毛助手完全不碰，跳出确认时等你按）
// 读资料（余额、估 gas、eth_call…）走公开 RPC，不经过钱包。
import { spawn, spawnSync } from 'node:child_process'; import { readFileSync, existsSync } from 'node:fs'; import { join, dirname } from 'node:path';
const T = { cliMs: 120000, rpcMs: 20000 }; /* 技术用 */
export const RPC = { 1: 'https://ethereum-rpc.publicnode.com', 56: 'https://bsc-rpc.publicnode.com', 8453: 'https://base-rpc.publicnode.com', 42161: 'https://arbitrum-one-rpc.publicnode.com', 10: 'https://optimism-rpc.publicnode.com', 137: 'https://polygon-bor-rpc.publicnode.com', 43114: 'https://avalanche-c-chain-rpc.publicnode.com', 59144: 'https://linea-rpc.publicnode.com', 534352: 'https://scroll-rpc.publicnode.com', 196: 'https://rpc.xlayer.tech', 324: 'https://mainnet.era.zksync.io' };
export const NATIVE_ID = { 1: 'ethereum', 56: 'binancecoin', 8453: 'ethereum', 42161: 'ethereum', 10: 'ethereum', 137: 'polygon-ecosystem-token', 43114: 'avalanche-2', 59144: 'ethereum', 534352: 'ethereum', 196: 'okb', 324: 'ethereum' };
export const BAW_CHAINS = new Set([1, 56, 8453]); /* 币安 AI 钱包官方文件列的 EVM 链（另有 Solana） */
/* 只读、不需要签名的方法：直接问公开 RPC */
export const READ = new Set(['eth_blockNumber', 'eth_call', 'eth_estimateGas', 'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getBalance', 'eth_getCode', 'eth_getTransactionCount', 'eth_getTransactionByHash', 'eth_getTransactionReceipt', 'eth_getBlockByNumber', 'eth_getBlockByHash', 'eth_getLogs', 'eth_getStorageAt']);

/* 测试网（本地私钥钱包练习用；币没有价值） */ Object.assign(RPC, { 11155111: 'https://ethereum-sepolia-rpc.publicnode.com', 97: 'https://bsc-testnet-rpc.publicnode.com', 84532: 'https://base-sepolia-rpc.publicnode.com' });
/* 只有测试模式（LUMAO_TEST）才能把某条链的 RPC 换成本机模拟链（anvil）；正式使用时这个变数不会被读 */
const TEST_RPC = (() => { if (!process.env.LUMAO_TEST || !process.env.LUMAO_RPC) return {}; try { const o = JSON.parse(process.env.LUMAO_RPC); return Object.fromEntries(Object.entries(o).filter(([, u]) => /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(String(u)))); } catch { return {}; } })();
export async function rpc(chainId, method, params = [], fetchImpl = fetch) { const u = TEST_RPC[chainId] || RPC[chainId]; if (!u) throw Object.assign(new Error('chainUnsupported'), { code: 4901 });
  const r = await fetchImpl(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(T.rpcMs) }); const j = await r.json(); if (j.error) throw Object.assign(new Error(j.error.message || 'rpc error'), { code: j.error.code || -32603, data: j.error.data }); return j.result; }

/* 跑官方命令列；回传 { code, json, out }。输出里的金钥类字串不写进日志 */
/* 找到命令列真正的位置：npm 装的（baw）直接用 node 跑它的 JS 入口；原生程式（onchainos）直接执行。都不经过 shell，参数不会被拆错 */
const EXTRA = () => { const h = process.env.HOME || process.env.USERPROFILE || ''; return [dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', join(h, '.local', 'bin'), join(h, '.cargo', 'bin'), join(h, '.onchainos', 'bin'), join(h, '.npm-global', 'bin')]; }; /* Mac 开机自动启动时 PATH 很短，常见安装位置自己找 */
export function resolveBin(name, npmPkg) { const W = process.platform === 'win32';
  if (npmPkg) { try { const npmBin = W ? '' : [join(dirname(process.execPath), 'npm'), ...EXTRA().map((d) => join(d, 'npm'))].find((f) => existsSync(f)) || 'npm'; const root = (W ? spawnSync('npm.cmd root -g', { encoding: 'utf8', windowsHide: true, shell: true }) : spawnSync(npmBin, ['root', '-g'], { encoding: 'utf8', env: { ...process.env, PATH: [...EXTRA(), process.env.PATH].join(':') } })).stdout.trim(); /* 固定指令、没有外来参数 */ const dir = join(root, ...npmPkg.split('/')); const pj = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); const js = join(dir, typeof pj.bin === 'string' ? pj.bin : Object.values(pj.bin)[0]); if (existsSync(js)) return { cmd: process.execPath, pre: [js] }; } catch {} }
  const w = spawnSync(W ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true }); const hits = (w.stdout || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const exe = W ? hits.find((h) => /\.exe$/i.test(h)) : hits[0] || EXTRA().map((d) => join(d, name)).find((f) => existsSync(f)); return exe ? { cmd: exe, pre: [] } : null; }
/* 正在跑的钱包命令列：紧急全停时全部中断 */
const LIVE = new Set(); export function killAllCli() { for (const p of LIVE) { try { p.kill(); } catch {} } LIVE.clear(); }
export function runCli(bin, args, { timeout = T.cliMs, spawnImpl = spawn } = {}) {
  return new Promise((ok) => { let out = '', err = ''; let p; if (!bin) return ok({ code: -1, out: '', err: 'notInstalled' }); try { p = spawnImpl(bin.cmd, [...bin.pre, ...args], { windowsHide: true }); LIVE.add(p); } catch (e) { return ok({ code: -1, out: '', err: String(e.message) }); }
    const t = setTimeout(() => { try { p.kill(); } catch {} }, timeout);
    p.stdout?.on('data', (d) => (out += d)); p.stderr?.on('data', (d) => (err += d)); p.on('error', (e) => { clearTimeout(t); LIVE.delete(p); ok({ code: -1, out, err: String(e.message) }); });
    p.on('close', (code) => { clearTimeout(t); LIVE.delete(p); ok({ code, out, err, json: lastJson(out) }); }); });
}
export function lastJson(s) { const t = String(s || '').trim(); for (let i = t.lastIndexOf('{'); i >= 0; i = t.lastIndexOf('{', i - 1)) { try { return JSON.parse(t.slice(i)); } catch {} if (i === 0) break; } try { return JSON.parse(t); } catch { return null; } }
/* 在回传的 JSON 里找某个栏位（不同版本包装层不同） */
export function dig(o, key, d = 0) { if (!o || typeof o !== 'object' || d > 6) return undefined; if (key in o && o[key] != null) return o[key]; for (const v of Object.values(o)) { const r = dig(v, key, d + 1); if (r !== undefined) return r; } return undefined; }
const hexToDec = (h) => { try { return BigInt(h || '0x0').toString(); } catch { return '0'; } };

/* ---------- OKX AI 钱包 ---------- */
export function okxWallet({ bin = resolveBin('onchainos'), run = runCli } = {}) {
  const call = (args) => run(bin, args);
  return {
    kind: 'okx',
    async status() { const r = await call(['wallet', 'status']); if (r.code === -1) return { installed: false }; const loggedIn = r.code === 0 && !/not logged|login required|please login/i.test(r.out + r.err); return { installed: true, loggedIn, raw: r.json }; },
    async address() { const r = await call(['wallet', 'addresses']); const j = r.json; const evm = (JSON.stringify(j || '').match(/0x[0-9a-fA-F]{40}/) || [])[0] || ''; return evm; },
    /* 签名／交易：第一次不加 --force；后端要求确认（exit 2）时，由 confirm() 决定（撸毛助手的安全规则＋你的批准）才加 --force 重跑 */
    async sign(chainId, from, message, type, confirm) { const a = ['wallet', 'sign-message', '--chain', String(chainId), '--from', from, '--message', message, ...(type === 'eip712' ? ['--type', 'eip712'] : [])]; return this._go(a, confirm, 'signature'); },
    async send(chainId, tx, confirm) { if (!/^0x[0-9a-fA-F]{40}$/.test(String(tx.to || '')) || !/^0x([0-9a-fA-F]{2})*$/.test(String(tx.data || '0x'))) return { ok: false, err: 'badTx' }; const a = ['wallet', 'contract-call', '--chain', String(chainId), '--to', tx.to, '--amt', hexToDec(tx.value), '--input-data', tx.data || '0x', ...(tx.from ? ['--from', tx.from] : []), ...(tx.gas ? ['--gas-limit', hexToDec(tx.gas)] : [])]; return this._go(a, confirm, 'txHash'); },
    async _go(a, confirm, field) { let r = await call(a);
      if (r.code === 2 || r.json?.confirming) { if (dig(r.json, 'scene') === 'approval_code_sent') return { ok: false, park: 'okxEmailCode', msg: dig(r.json, 'message') || '' }; /* 需要邮件验证码：交给你 */
        const yes = await confirm(String(dig(r.json, 'message') || '')); if (!yes) return { ok: false, rejected: true }; r = await call([...a, '--force']); }
      const v = dig(r.json, field); if (r.code === 0 && v) return { ok: true, value: v, orderId: dig(r.json, 'orderId') || '' };
      return { ok: false, err: String(dig(r.json, 'message') || dig(r.json, 'error') || r.err || r.out).slice(0, 300) }; },
  };
}

/* ---------- 币安 AI 钱包（只做合约交易；要先在币安 App 开开发者模式） ---------- */
export function bawWallet({ bin = resolveBin('baw', '@binance/agentic-wallet'), run = runCli } = {}) {
  const call = (args) => run(bin, [...args, '--json']);
  return {
    kind: 'baw',
    async status() { const r = await call(['wallet', 'status']); if (r.code === -1) return { installed: false }; const st = String(dig(r.json, 'status') || ''); return { installed: true, loggedIn: /CONNECTED/i.test(st), raw: r.json }; },
    async address() { const r = await call(['wallet', 'address']); return (JSON.stringify(r.json || '').match(/0x[0-9a-fA-F]{40}/) || [])[0] || ''; },
    async devMode() { const r = await call(['wallet', 'settings']); return !!dig(dig(r.json, 'devMode'), 'enabled'); }, /* 文件：devMode.enabled */
    async sign() { return { ok: false, park: 'bawNoPersonalSign' }; }, /* 币安 AI 钱包只支援 EIP-712：网站登入大多做不到 */
    async send(chainId, tx, confirm) { if (!BAW_CHAINS.has(+chainId)) return { ok: false, err: 'bawChain' }; if (!/^0x[0-9a-fA-F]{40}$/.test(String(tx.to || '')) || !/^0x([0-9a-fA-F]{2})*$/.test(String(tx.data || '0x'))) return { ok: false, err: 'badTx' };
      const pv = await call(['contract-call', 'preview', '--binanceChainId', String(chainId), '--from', tx.from, '--to', tx.to, '--value', hexToDec(tx.value), '--inputData', tx.data || '0x']);
      const rid = dig(pv.json, 'requestId'); if (!rid) return { ok: false, err: String(dig(pv.json, 'message') || pv.err || 'preview failed').slice(0, 300) };
      const risks = dig(pv.json, 'riskDetails') || []; const yes = risks.length || dig(pv.json, 'requireConfirmation') ? await confirm(risks.map((x) => `${x.title}: ${x.description || ''}`).join('\n') || 'Binance: confirm') : true; /* 币安模拟有风险项目：原文给你看、要你批准 */ if (!yes) return { ok: false, rejected: true };
      const ex = await call(['contract-call', 'execute', '--requestId', rid]); const st = String(dig(ex.json, 'status') || ''); const h = dig(ex.json, 'txHash');
      if (h) return { ok: true, value: h }; if (/PENDING_CONFIRMATION/.test(st)) return { ok: false, park: 'bawApp', orderId: dig(ex.json, 'orderId') || '' }; /* 要你在币安 App 点确认 */
      return { ok: false, err: String(dig(ex.json, 'message') || ex.err || st).slice(0, 300) }; },
  };
}

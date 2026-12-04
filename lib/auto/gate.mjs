// 统一动作闸门 actionGate：所有交易、授权、签名（不论来自网页注入的钱包、任务脚本的 tx 步骤、或以后任何程式路径）只能走这一个函式。
// 本地私钥钱包（key）的签名能力在建立闸门时从金库拿走（vault.claimSigner 只能拿一次），程式里没有第二个地方能签名。
// 在「最终送出前一刻」检查（每条都有测试：test/gate.test.mjs、test/e2e_anvil.mjs）：
//   ① 紧急全停（连签名也挡）② eth_sign／eth_signTransaction／旧版 signTypedData／网页自己送 raw 交易 一律拒绝
//   ③ chainId：网页给的、EIP-712 domain 的、RPC 回报的，都要等于这次任务的链 ④ 主网开关（本地钱包预设不准主网）
//   ⑤ 每笔／每日金额上限、gas 上限（单价、总额、gas 数量）⑥ 先 eth_call＋estimateGas 模拟，失败就不送
//   ⑦ 无限授权（≥2^96 或大于本次需要）硬改成本次需要的量，没有量就拒绝；NFT 全部授权（setApprovalForAll true）一律拒绝；
//      无上限的 Permit／Permit2／DAI Permit 签名一律拒绝；包在 multicall 里的无限授权拒绝
//   ⑧ SIWE 登入讯息的网域必须等于浏览器回报的真实网页来源（不信网页自己说的）；本地钱包还要求讯息里的地址是自己
//   ⑨ 看不懂的结构签名一律要你核准 ⑩ 解析 calldata（含 transfer／transferFrom／multicall 内部）里所有收款人，比对黑名单
//   ⑪ 白名单网域只决定「要不要先问你这个网站」，网页不能因此自由送交易：转出代币／NFT、授权、直接转币给一般地址，永远要你核准
// 核准：一律只认核准密码（金库密码），密码不在任何资料档里（TG 只发通知、不发核准码） → 能读资料档、能呼叫本地 API 的程式也没办法自己核准。记住的规则用金库金钥签章，改档无效。
// 记帐以链上收据为准（gasUsed × effectiveGasPrice ＋ value）；没等到收据的先用上限估算占住额度，之后对帐。
import { createHash, randomBytes } from 'node:crypto';
import { classify, msgText, siweOk, parseSiwe, remembered, dayUsed, localDay, host } from './policy.mjs';
import { decodeCall, rewriteAmount, typedActs, typedPlain, UNLIMITED } from './calldata.mjs';
import { isAddr, typedHash, bytes as hexBytes } from '../evm.mjs';

export const TESTNETS = new Set([11155111, 97, 84532, 421614, 11155420, 80002, 17000, 31337, 1337]); /* 测试网：币没有价值，不算美元上限、不受主网开关限制 */
const BLIND = new Set(['eth_sign', 'eth_signTransaction', 'eth_signTypedData', 'eth_sendRawTransaction']); /* eth_signTypedData（v1）格式不含 domain，等于盲签 */
const SIGN = new Set(['eth_sendTransaction', 'personal_sign', 'eth_signTypedData_v3', 'eth_signTypedData_v4']);
export const BLOCK_CODES = ['killed', 'blindSign', 'chainMismatch', 'fromMismatch', 'badTyped', 'approveAllBlocked', 'unlimitedNested', 'unlimitedPermit', 'blacklisted', 'siweDomain', 'siweAddr', 'vaultLocked', 'policyBad', 'mainnetOff', 'valueUnpriced', 'overTx', 'overDay', 'needAmount', 'simFail', 'gasLimit', 'gasHigh', 'gasUnpriced', 'rpcChain', 'txReverted', 'noWallet', 'hashChanged', 'deployBlocked'];
const RX = (why) => Object.assign(new Error('blocked:' + why), { code: 4001, why, block: true }); /* 网页收到 4001（使用者拒绝），任务停下来写原因 */
const canon = (v) => JSON.stringify(v, (k, x) => (typeof x === 'bigint' ? '0x' + x.toString(16) : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const big = (v) => { try { return BigInt(v ?? 0); } catch { return null; } };
const gwei = (n) => BigInt(Math.round(+n * 1e9));
/* 代币数量：字串 "1.5" → 最小单位（照 decimals，不用浮点数） */
export function toUnits(s, dec) { const t = String(s ?? '').trim(); if (!/^\d+(\.\d+)?$/.test(t)) return null; const [i, f = ''] = t.split('.'); if (f.length > dec) return null; return BigInt(i) * 10n ** BigInt(dec) + BigInt((f + '0'.repeat(dec)).slice(0, dec) || '0'); }
export function fromUnits(v, dec) { v = BigInt(v); const neg = v < 0n; if (neg) v = -v; const d = 10n ** BigInt(dec); const i = v / d, f = (v % d).toString().padStart(dec, '0').replace(/0+$/, ''); return (neg ? '-' : '') + i.toString() + (f ? '.' + f : ''); }

export function makeGate({ S, save, wallets, vault = null, rpc, usdOf = () => null, ask, notify = async () => false, log = () => {}, now = Date.now, waitMs = 120000, pollMs = 2000 }) {
  const signer = vault ? vault.claimSigner() : null; /* 签名能力只有这里拿得到（金库只给一次） */ const verifyPw = (pw) => (vault ? vault.verify(pw) : Promise.reject(new Error('noVault')));
  let chain = Promise.resolve(); const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; }; /* 本地钱包：一次只处理一笔（防止同时塞好几笔绕过每日上限） */
  const tokInfo = new Map(); /* 代币 decimals／symbol 快取 */
  async function token(ch, addr) { const k = ch + ':' + addr; if (tokInfo.has(k)) return tokInfo.get(k); let dec = null, sym = '';
    try { const r = await rpc(ch, 'eth_call', [{ to: addr, data: '0x313ce567' }, 'latest']); const v = big(r); if (v != null && v <= 77n && String(r).length >= 3) dec = Number(v); } catch {}
    try { const r = String(await rpc(ch, 'eth_call', [{ to: addr, data: '0x95d89b41' }, 'latest'])); if (r.length >= 194) { const n = Number(BigInt('0x' + r.slice(66, 130))); sym = Buffer.from(r.slice(130, 130 + n * 2), 'hex').toString('utf8').replace(/[^\x20-\x7e]/g, '').slice(0, 12); } } catch {}
    const o = { dec, sym }; if (dec != null) tokInfo.set(k, o); return o; }
  const blacklist = (pol) => new Set([...(S.set.blacklist || []), ...((pol && pol.blacklist) || [])].map((x) => String(x).toLowerCase()));

  /* ---------- 唯一入口 ---------- */
  async function actionGate(ctx, q, { need = null } = {}) { const m = q.method; const kind = S.set.wallet; const dead = () => S.kill || ctx.closed;
    if (dead()) throw RX('killed');
    if (BLIND.has(m)) throw RX('blindSign');
    if (!SIGN.has(m)) throw Object.assign(new Error('unsupported ' + String(m).slice(0, 40)), { code: 4200 });
    const P = q.params || []; let tx = null, td = null, text = null, raw = null;
    if (m === 'eth_sendTransaction') { const p = P[0] || {}; tx = { to: p.to ? String(p.to) : '', data: String(p.data || p.input || '0x'), value: p.value ?? '0x0' };
      if (p.chainId != null && Number(p.chainId) !== +ctx.chain) throw RX('chainMismatch'); if (p.from && ctx.addr && String(p.from).toLowerCase() !== ctx.addr.toLowerCase()) throw RX('fromMismatch');
      if (big(tx.value) == null || big(tx.value) < 0n || (tx.to && !isAddr(tx.to)) || !/^0x([0-9a-fA-F]{2})*$/.test(tx.data)) throw RX('badTyped'); }
    else if (m.startsWith('eth_signTypedData')) { try { td = typeof P[1] === 'string' ? JSON.parse(P[1]) : P[1]; } catch {} if (!td || typeof td !== 'object' || !td.types || !td.primaryType) throw RX('badTyped');
      if (isAddr(P[0]) && ctx.addr && P[0].toLowerCase() !== ctx.addr.toLowerCase()) throw RX('fromMismatch');
      if (td.domain?.chainId != null && Number(td.domain.chainId) !== +ctx.chain) throw RX('chainMismatch'); /* 别条链的签名：可以拿去别条链重放 */
      try { typedHash(td); } catch { throw RX('badTyped'); } }
    else { raw = isAddr(P[0]) && !isAddr(P[1]) ? P[1] : P[0]; const who = raw === P[1] ? P[0] : P[1]; if (isAddr(who) && ctx.addr && who.toLowerCase() !== ctx.addr.toLowerCase()) throw RX('fromMismatch'); text = msgText(q); }
    let isContract = null; if (tx && tx.to) { try { const code = String(await rpc(ctx.chain, 'eth_getCode', [tx.to, 'latest'])).toLowerCase(); isContract = code !== '0x' && !code.startsWith('0xef0100'); } catch {} } /* 0xef0100…＝EIP-7702 授权过的一般钱包 */
    const c = classify(q, { usdOf: (wei) => (TESTNETS.has(+ctx.chain) ? 0 : usdOf(ctx.chain, wei)), isContract });
    const pol = kind === 'key' ? await keyReady() : null; const BL = blacklist(pol);
    /* ---- 不管哪种钱包都直接拒绝的 ---- */
    let dec = null, appr = null;
    if (tx) { if (!tx.to && kind === 'key') throw RX('deployBlocked'); dec = decodeCall(tx.to, tx.data);
      if (dec.acts.some((a) => a.k === 'approveAll' && a.on)) throw RX('approveAllBlocked');
      if (dec.acts.some((a) => a.k === 'approve' && a.nested && a.amount >= UNLIMITED)) throw RX('unlimitedNested');
      if (dec.acts.some((a) => a.k === 'approve' && a.onchainPermit && a.amount >= UNLIMITED)) throw RX('unlimitedPermit');
      if ([...dec.addrs].some((a) => BL.has(a))) throw RX('blacklisted');
      appr = dec.acts.find((a) => a.k === 'approve' && !a.nested && a.off) || null; }
    if (td) { const ta = typedActs(td); if (ta.acts.some((a) => a.unlimited)) throw RX('unlimitedPermit'); if ([...ta.addrs].some((a) => BL.has(a))) throw RX('blacklisted'); if (ta.acts.length) { c.level = 'hard'; if (!c.why.includes('permit')) c.why.push('permit'); } }
    if (text != null) { if (!siweOk(text, q.origin)) throw RX('siweDomain'); const s = parseSiwe(text); if (s && kind === 'key') { const a = (String(text).split(/\r?\n/)[1] || '').trim(); if (!ctx.addr || a.toLowerCase() !== ctx.addr.toLowerCase()) throw RX('siweAddr'); } }
    if (appr) { c.level = 'hard'; if (!c.why.includes('approve')) c.why.push('approve'); }
    /* 钱包互转：收款方／被授权人是你金库里「另一个」钱包（链上公开、送出无法撤回）→ 一律要密码核准，不能自动、不能记住 */
    const sib = siblings(ctx, tx, dec, td, text); if (sib.length) { c.level = 'hard'; if (!c.why.includes('sybilLink')) c.why.unshift('sybilLink'); c.sybil = sib; }
    if (dec?.opaque) { c.level = 'hard'; if (!c.why.includes('multicall')) c.why.push('multicall'); }
    const ainfo = appr ? await apprInfo(ctx, appr, need) : null;
    return kind === 'key' ? serial(() => keyPath(ctx, q, { m, tx, td, text, raw, c, dec, appr, ainfo, pol: null, dead })) : extPath(ctx, q, { m, tx, td, text, c, appr, ainfo, dead, kind }); }

  /* 互转判定（第一性原理：这笔动作的内容里「任何地方」出现金库里另一个钱包的地址，就可能把两个钱包连在一起）：
     ① tx.to ② calldata 解码出的每个地址（dec.addrs：每个像地址的格子＋解出来的收款人／被授权人，含 multicall 内层）
     ③ calldata 原文里任何位置出现那串地址（ABI 没对齐、Uniswap 路径这种 packed 编码、包在 bytes 里的内层呼叫）
     ④ EIP-712 typed data 递回找到的所有地址（typedActs().addrs：message 和 domain 每一层）＋整份 typed data 原文
     ⑤ 签名讯息原文。任何一个命中 → 互转：强制密码、不能自动、不能记住 */
  function siblings(ctx, tx, dec, td, text) { const own = new Set((signer ? signer.addrs() : []).map((a) => String(a).toLowerCase())); const self = String(ctx.addr || '').toLowerCase(); own.delete(self); if (!own.size) return [];
    const T = new Set(); const hay = [];
    if (tx) { if (tx.to) T.add(String(tx.to).toLowerCase()); for (const a of dec?.addrs || []) T.add(String(a).toLowerCase()); hay.push(String(tx.data || '').toLowerCase()); }
    if (td) { for (const a of typedActs(td).addrs) T.add(String(a).toLowerCase()); try { hay.push(JSON.stringify(td).toLowerCase()); } catch {} }
    if (text != null) hay.push(String(text).toLowerCase());
    for (const a of own) { const h = a.slice(2); if (hay.some((x) => x.includes(h))) T.add(a); }
    return [...T].filter((a) => own.has(a)).sort(); }
  /* 本地钱包要先解锁（有「记住这台电脑」就自动解），并拿到签章过的上限设定 */
  async function keyReady() { if (!signer) throw RX('noWallet'); if (!signer.unlocked()) { try { await signer.ensure(); } catch {} } if (!signer.unlocked()) throw RX('vaultLocked'); const p = signer.policy(); if (p._locked) throw RX('vaultLocked'); if (p._bad) throw RX('policyBad'); return p; }
  async function apprInfo(ctx, a, need) { const t = await token(ctx.chain, a.token); const req = a.amount; const unl = req >= UNLIMITED || (t.dec != null ? req > 10n ** BigInt(t.dec + 9) : req > 10n ** 27n); /* 审查 B：超过 10 亿颗也当成「无限」，要你自己填量（挡 2^96-1 这类绕法） */ const nd = need != null ? big(need) : null; const target = nd != null && nd > 0n ? (req > nd ? nd : req) : unl ? null : req;
    return { token: a.token, sym: t.sym, dec: t.dec, spender: a.spender, req: req.toString(), reqT: unl ? '∞' : t.dec != null ? fromUnits(req, t.dec) : req.toString(), target: target != null ? target.toString() : null, targetT: target != null && t.dec != null ? fromUnits(target, t.dec) : target != null ? target.toString() : '', unlimited: unl, p2: !!a.p2 }; }
  /* 核准后的最终授权量：你在核准画面填的量（不能比网页要的多，除非网页要的是无限）＞ 任务写好的需要量 ＞ 网页要的（有限才行） */
  function finalAmount(ai, result) { let amt = ai.target != null ? BigInt(ai.target) : null; const typed = String(result?.amount ?? '').trim();
    if (typed) { if (ai.dec == null) throw RX('needAmount'); const v = toUnits(typed, ai.dec); if (v == null || v <= 0n) throw RX('needAmount'); amt = ai.unlimited ? v : v < BigInt(ai.req) ? v : BigInt(ai.req); }
    if (amt == null || amt <= 0n || amt >= UNLIMITED) throw RX('needAmount'); return amt; }
  const expOf = (a) => { const cap = BigInt(Math.floor(now() / 1000) + 3600); const e = big(a.exp) || 0n; return e === 0n || e > cap ? cap : e; }; /* Permit2 授权最多 1 小时 */

  /* ---------- 本地私钥钱包 ---------- */
  async function keyPath(ctx, q, o) { const { m, tx, td, text, raw, c, appr, ainfo, dead } = o; if (dead()) throw RX('killed'); const pol = await keyReady(); await reconcile();
    const main = !TESTNETS.has(+ctx.chain); const from = String(ctx.addr || ''); if (!isAddr(from) || !signer.addrs().some((a) => a.toLowerCase() === from.toLowerCase())) throw RX('noWallet');
    if (main && !pol.allowMainnet && (tx || td?.domain?.chainId != null)) throw RX('mainnetOff');
    let usd = 0; if (tx) { const wei = big(tx.value); usd = main ? usdOf(ctx.chain, wei) : 0; if (wei > 0n && usd == null) throw RX('valueUnpriced'); usd = usd || 0; if (usd > pol.maxTxUsd) throw RX('overTx'); if (dayUsed(S.spent) + usd > pol.maxDayUsd) throw RX('overDay'); }
    let level = c.level; if (o.dec?.acts.some((a) => a.k === 'transfer' || a.k === 'nft')) level = 'hard'; if (td && !typedPlain(td)) level = 'hard'; if (text != null && level === 'ok' && !parseSiwe(text)) level = 'soft';
    const self = from.toLowerCase(); const addrs = [...new Set((c.addrs || []).map((a) => (a === self ? 'self' : a)))].sort(); /* 资料里的「自己」统一记成 self：记住的规则才能套到每个本地钱包 */
    const h = host(q.origin); const base = { m, chain: +ctx.chain, from: self, host: h, to: tx ? tx.to.toLowerCase() : '', data: tx ? tx.data.toLowerCase() : '', value: tx ? '0x' + big(tx.value).toString(16) : '', td: td ? Buffer.from(typedHash(td)).toString('hex') : '', msg: text != null ? sha(String(raw ?? '')) : '' };
    const actionHash = sha(canon(base)); const ruleBase = { w: 'key', recipe: ctx.recipe?.id || '', chain: +ctx.chain, to: c.to, sel: c.sel, host: h, addrs };
    const auto = level === 'ok' || (level === 'soft' && !!ctx.recipe && remembered(S.rules.filter((r) => r.w === 'key' && signer.ruleOk(ruleOf(r), r.mac)), ctx.recipe.id, ctx.chain, { ...c, level, addrs, usd }, q.origin)); if (auto && level !== 'ok') signer.touch?.();
    let result = {};
    if (!auto) {
      const info = { kind: m, chain: +ctx.chain, canRem: !!ctx.recipe?.id /* v1.2.3：录制中还没有任务脚本，「以后自动」存不了，画面不显示这个按钮 */, to: c.to, sel: c.sel, usd, why: c.why, level, host: h, info: c.info, addrs, w: 'key', from: ctx.addr, needProof: true, actionHash, appr: ainfo, needAmount: !!(ainfo && ainfo.target == null), ...(c.sybil ? { sybil: c.sybil } : {}) };
      /* 审查 A1：核准一律只认核准密码；TG 只通知（由 runner 发） */
      const ok = await ask(ctx, info); if (!ok) throw Object.assign(new Error('rejected'), { code: 4001 }) /* 你拒绝（或密码不对）：跟 OKX 一样显示「你拒绝了」 */; result = info.result || {}; }
    if (dead()) throw RX('killed');
    let data = tx?.data; let finalHash = actionHash; if (appr) { const amt = finalAmount(ainfo, result); data = rewriteAmount(tx.data, appr, amt, appr.p2 ? expOf(appr) : null); finalHash = sha(actionHash + '|' + amt.toString()); }
    if (!auto && result.remember && level === 'soft' && ctx.recipe && !ctx.closed) { const r = { ...ruleBase, maxUsd: Math.min(usd * 1.5 + 1, pol.maxTxUsd) }; S.rules.push({ ...r, mac: signer.ruleMac(ruleOf(r)) }); save(); }
    if (tx) return sendKey(ctx, { to: tx.to, data, value: big(tx.value) }, pol, usd, { actionHash, finalHash, approvedAmt: appr ? data : null, base, appr, ainfo });
    if (dead()) throw RX('killed');
    if (td) { const s = signer.signTyped(from, td); log('gate: typed signed ' + c.sel.slice(0, 40)); return s; }
    const msg = /^0x([0-9a-fA-F]{2})*$/.test(String(raw ?? '')) ? hexBytes(String(raw)) : Buffer.from(String(raw ?? ''), 'utf8'); return signer.signPersonal(from, msg); }
  const ruleOf = (r) => ({ w: r.w, recipe: r.recipe, chain: +r.chain, to: r.to, sel: r.sel, host: r.host, addrs: r.addrs || [], maxUsd: +r.maxUsd || 0 }); /* 签章的范围 */

  /* 送出：RPC 链 ID、模拟、gas、上限，全部在签名前一刻再查一次 */
  async function sendKey(ctx, tx, pol, usd, chk) { const ch = +ctx.chain; const from = ctx.addr; const dead = () => S.kill || ctx.closed; const main = !TESTNETS.has(ch);
    let rc; try { rc = Number(BigInt(await rpc(ch, 'eth_chainId', []))); } catch { throw RX('rpcChain'); } if (rc !== ch) throw RX('rpcChain'); /* RPC 回报别条链（被换掉／设错）：不送 */
    const call = { from, to: tx.to, data: tx.data, value: '0x' + tx.value.toString(16) };
    try { await rpc(ch, 'eth_call', [call, 'latest']); } catch { throw RX('simFail'); }
    let gas; try { gas = BigInt(await rpc(ch, 'eth_estimateGas', [call])); } catch { throw RX('simFail'); }
    gas = (gas * 125n) / 100n; if (gas > BigInt(pol.maxGasLimit)) throw RX('gasLimit');
    const blk = await rpc(ch, 'eth_getBlockByNumber', ['latest', false]); let fee = {}, per;
    if (blk && blk.baseFeePerGas != null) { const baseFee = BigInt(blk.baseFeePerGas); let tip = 0n; try { tip = BigInt(await rpc(ch, 'eth_maxPriorityFeePerGas', [])); } catch { tip = 10n ** 9n; } if (tip > baseFee + 2n * 10n ** 9n) tip = baseFee + 2n * 10n ** 9n; per = baseFee * 2n + tip; fee = { type: 2, maxFeePerGas: per, maxPriorityFeePerGas: tip }; }
    else { per = BigInt(await rpc(ch, 'eth_gasPrice', [])); fee = { type: 0, gasPrice: per }; }
    if (per > gwei(pol.maxGwei)) throw RX('gasHigh'); /* gas 暴涨：不追高，停下来 */
    const gasWei = gas * per; let gasUsd = 0; if (main) { gasUsd = usdOf(ch, gasWei); if (gasUsd == null) throw RX('gasUnpriced'); if (gasUsd > pol.maxGasUsd) throw RX('gasHigh'); }
    if (usd + gasUsd > pol.maxTxUsd + pol.maxGasUsd) throw RX('overTx'); if (dayUsed(S.spent) + usd + gasUsd > pol.maxDayUsd + pol.maxGasUsd) throw RX('overDay');
    const nonce = BigInt(await rpc(ch, 'eth_getTransactionCount', [from, 'pending']));
    /* ---- 最终送出前一刻 ---- */
    if (dead()) throw RX('killed'); const p2 = signer.policy(); if (p2._locked) throw RX('vaultLocked'); if (p2._bad) throw RX('policyBad'); if (main && !p2.allowMainnet) throw RX('mainnetOff');
    const again = { ...chk.base, chain: ch, from: String(from).toLowerCase(), to: String(tx.to).toLowerCase(), value: '0x' + tx.value.toString(16), data: chk.appr ? chk.base.data : String(tx.data).toLowerCase() }; if (sha(canon(again)) !== chk.actionHash) throw RX('hashChanged'); /* 用「真的要签的内容」重算：跟核准时不一样就不送 */
    if (chk.appr) { const amt = BigInt('0x' + String(tx.data).slice(chk.appr.off, chk.appr.off + 64)); const pre = String(tx.data).toLowerCase().slice(0, chk.appr.off) === chk.base.data.slice(0, chk.appr.off); if (!pre || sha(chk.actionHash + '|' + amt.toString()) !== chk.finalHash) throw RX('hashChanged'); }
    const { raw, hash } = signer.signTx(from, { chainId: ch, nonce, gas, to: tx.to, value: tx.value, data: tx.data, ...fee });
    const rec = { d: localDay(now()), usd: usd + gasUsd, h: hash, at: now(), st: 'pending', w: 'key', chain: ch, from: from.toLowerCase() }; S.spent.push(rec); S.spent = S.spent.slice(-1000); save(); /* 先用上限占住额度 */
    let sent; try { sent = await rpc(ch, 'eth_sendRawTransaction', [raw]); } catch (e) { rec.st = 'fail'; rec.usd = 0; save(); throw RX('txFailed'); }
    if (String(sent).toLowerCase() !== hash.toLowerCase()) log('gate: rpc returned different hash');
    const r = await receipt(ch, hash); if (r) settle(rec, r, tx.value, ch); save();
    const t = { chain: ch, h: hash, to: String(tx.to).toLowerCase(), from: from.toLowerCase(), st: rec.st, fee: rec.fee || '', usd: rec.usd };
    if (chk.appr && chk.ainfo) { const amt = BigInt('0x' + String(tx.data).slice(chk.appr.off, chk.appr.off + 64)); t.approve = { token: chk.ainfo.token, sym: chk.ainfo.sym, spender: chk.ainfo.spender, amount: chk.ainfo.dec != null ? fromUnits(amt, chk.ainfo.dec) : amt.toString() }; }
    ctx.txs = ctx.txs || []; ctx.txs.push(t); log(`gate: tx ${rec.st} 0x…${hash.slice(-6)} chain ${ch}`);
    if (rec.st === 'reverted') throw RX('txReverted'); return hash; }
  async function receipt(ch, h) { const t0 = now(); for (;;) { try { const r = await rpc(ch, 'eth_getTransactionReceipt', [h]); if (r && r.blockNumber) return r; } catch {} if (now() - t0 > waitMs) return null; await new Promise((ok) => setTimeout(ok, pollMs)); } }
  /* 照收据记帐：实际花费＝value（成功才有）＋ gasUsed × effectiveGasPrice */
  function settle(rec, r, value, ch) { const okk = r.status === '0x1' || r.status === 1; const fee = BigInt(r.gasUsed || 0) * BigInt(r.effectiveGasPrice || r.gasPrice || 0); const wei = fee + (okk ? BigInt(value || 0) : 0n);
    rec.st = okk ? 'ok' : 'reverted'; rec.fee = fee.toString(); rec.usd = TESTNETS.has(ch) ? 0 : usdOf(ch, wei) ?? rec.usd; }
  /* 没等到收据的：之后再对帐 */
  async function reconcile() { for (const rec of S.spent.filter((x) => x.w === 'key' && x.st === 'pending').slice(-20)) { try { const r = await rpc(rec.chain, 'eth_getTransactionReceipt', [rec.h]); if (r && r.blockNumber) { const tx = await rpc(rec.chain, 'eth_getTransactionByHash', [rec.h]).catch(() => null); settle(rec, r, tx?.value || 0, rec.chain); save(); } } catch {} } }

  /* ---------- OKX／币安 AI 钱包（私钥在它们那边；这里一样先过上面的拒绝规则，授权一样改量） ---------- */
  async function extPath(ctx, q, o) { const { m, tx, td, text, c, appr, ainfo, dead, kind } = o; const w = wallets[kind]; const h = host(q.origin);
    if (tx) { if (c.usd > +S.set.maxTxUsd) { c.level = 'hard'; c.why.push('overTx'); } if (dayUsed(S.spent) + (ctx.reserved || 0) + c.usd > +S.set.maxDayUsd) { c.level = 'hard'; c.why.push('overDay'); } }
    if (signer && c.level === 'soft' && !signer.unlocked()) { try { await signer.ensure(); } catch {} } /* v1.2.3：跟本地钱包一样，开了「记住这台电脑」就先自动解锁，OKX／币安的「以后自动」才不会在上锁后失效 */
    const auto = c.level === 'ok' || (!!signer && remembered(S.rules.filter((r) => r.w !== 'key' && signer.ruleOk(ruleOf(r), r.mac)), ctx.recipe?.id, ctx.chain, c, q.origin)); /* 审查：记住的规则一律要金库签章（旧版没签章的规则作废） */ if (auto && c.level !== 'ok') signer?.touch?.();
    let result = {}; if (!auto) { const info = { kind: m, chain: ctx.chain, canRem: !!ctx.recipe?.id /* v1.2.3：录制中还没有任务脚本，「以后自动」存不了，画面不显示这个按钮 */, to: c.to, sel: c.sel, usd: c.usd, why: c.why, level: c.level, host: h, info: c.info, addrs: c.addrs, appr: ainfo, needAmount: !!(ainfo && ainfo.target == null), ...(c.sybil ? { sybil: c.sybil, needProof: !!signer } : {}) }; const ok = await ask(ctx, info); if (!ok) throw new Error('rejected'); result = info.result || {};
      if (result.remember && c.level === 'soft' && ctx.recipe && !ctx.closed && signer?.unlocked?.()) { const r = { w: kind, recipe: ctx.recipe.id, chain: ctx.chain, to: c.to, sel: c.sel, host: h || '', addrs: c.addrs || [], maxUsd: Math.min(Math.max(+c.usd || 0, 0) * 1.5 + 1, +S.set.maxTxUsd) }; S.rules.push({ ...r, mac: signer.ruleMac(ruleOf(r)) }); save(); } }
    if (dead()) throw Object.assign(new Error('killed'), { code: 4001 });
    if (!w) throw new Error('noWallet');
    const walletConfirm = async (msg) => { if (dead()) return false; const ok = await ask(ctx, { kind: 'walletConfirm', level: 'hard', why: ['walletRisk'], text: String(msg || '').slice(0, 800), host: h, chain: ctx.chain }); return ok && !dead(); };
    if (tx) { let data = tx.data; if (appr) data = rewriteAmount(tx.data, appr, finalAmount(ainfo, result), appr.p2 ? expOf(appr) : null); const t = { ...q.params[0], data, from: ctx.addr }; delete t.input; ctx.reserved = (ctx.reserved || 0) + (c.usd || 0);
      try { const r = await w.send(ctx.chain, t, walletConfirm); if (r.park) throw new Error(r.park); if (!r.ok) throw new Error(r.rejected ? 'rejected' : r.err || 'txFailed');
        S.spent.push({ d: localDay(), usd: c.usd || 0, h: r.value, at: Date.now() }); S.spent = S.spent.slice(-1000); ctx.txs.push({ chain: ctx.chain, h: r.value, to: c.to, sel: c.sel }); save(); return r.value; } finally { ctx.reserved -= c.usd || 0; } }
    const msg = m === 'personal_sign' ? text : typeof q.params[1] === 'string' ? q.params[1] : JSON.stringify(q.params[1]);
    const r = await w.sign(ctx.chain, ctx.addr, msg, m === 'personal_sign' ? 'personal' : 'eip712', walletConfirm); if (r.park) throw new Error(r.park); if (!r.ok) throw new Error(r.rejected ? 'rejected' : r.err || 'signFailed'); return r.value; }

  /* 核准：只认核准密码（金库密码）。每个核准最多试 5 次 */
  async function checkProof(g, proof) { if (!g.needProof) return false; g.tries = (g.tries || 0) + 1; if (g.tries > 5) return false;
    if (proof?.password) { try { await verifyPw(String(proof.password)); return true; } catch { return false; } } return false; }
  return { actionGate, checkProof, reconcile }; }

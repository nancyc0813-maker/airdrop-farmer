import { createHash } from 'node:crypto';
// 安全规则（参考 airdrop-agent 的设计，但每条都真的执行；经独立审查后加严）：
//  · 紧急全停：一按，所有自动任务、签名、交易立刻停（正在跑的钱包命令列也会被中断）
//  · 只在允许的网站上签名（项目官网＋你加的），陌生网站一律停下来问你；来源用浏览器回报的真实网址，不信网页自己说的
//  · 原生币（ETH／BNB…）每笔／每天金额上限（美元）；查不到币价＝一律问你
//  · 以下一律要你亲自批准，永远不能设成自动：任何代币授权（approve／Permit／Permit2）、NFT 全部授权、转代币或 NFT 给别人、
//    直接转币给一般地址、部署合约、批次／万用路由（multicall、Universal Router）、看不懂内容的签名、登入讯息网域不符、
//    钱包（OKX／币安）自己跳出的风险确认、所有 EIP-712 结构签名（除了明显是「登入」且不含金额／地址栏位的）
//  · 第一次碰到的「合约＋功能」要你批准；选「这个任务以后自动」才会记住（只对这个任务、这条链、这个合约、这个功能、这个网站、上限内有效）
export const SEL = { approve: '0x095ea7b3', increaseAllowance: '0x39509351', setApprovalForAll: '0xa22cb465', transfer: '0xa9059cbb', transferFrom: '0x23b872dd', permit: '0xd505accf', permit2Approve: '0x87517c45', permit2Permit: '0x2b67b570', safeTransferFrom721: '0x42842e0e', safeTransferFrom721d: '0xb88d4fde', safeTransferFrom1155: '0xf242432a', safeBatchTransferFrom: '0x2eb2c2d6' };
const HARD_SEL = { [SEL.approve]: 'approve', [SEL.increaseAllowance]: 'approve', [SEL.permit2Approve]: 'approve', [SEL.permit]: 'permit', [SEL.permit2Permit]: 'permit', [SEL.setApprovalForAll]: 'approveAll', [SEL.transfer]: 'tokenOut', [SEL.transferFrom]: 'tokenOut', [SEL.safeTransferFrom721]: 'tokenOut', [SEL.safeTransferFrom721d]: 'tokenOut', [SEL.safeTransferFrom1155]: 'tokenOut', [SEL.safeBatchTransferFrom]: 'tokenOut',
  '0xac9650d8': 'multicall', '0x5ae401dc': 'multicall', '0x1f0464d1': 'multicall', '0x252dba42': 'multicall', '0x82ad56cb': 'multicall', '0x174dea71': 'multicall', '0x3593564c': 'multicall', '0x24856bc3': 'multicall', '0x6a761202': 'multicall' }; /* multicall／aggregate／Universal Router execute／Safe execTransaction */
const SAFE_712 = /^(login|signin|sign_?in|auth\w*|nonce|session\w*|welcome|terms\w*|verify\w*|message|attest\w*|register\w*|checkin|check_?in)$/i; /* 看起来是登入／打卡的结构签名 */
const RISKY_FIELD = /^(value|amount|amounts?|spender|to|recipient|receiver|token|tokens|operator|deadline|expiry|nonce_?data|data|calldata|signer|owner|offer|consideration|assets?)$/i;
export const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
/* 网域比对：a.app.com 算 app.com 的子网域；xn--（伪装字元）不会被当成同一个 */
export const domainOk = (h, list) => !!h && list.some((d) => { d = String(d).toLowerCase().replace(/^www\./, ''); return h === d || h.endsWith('.' + d); });
const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || '')); const isHex = (h) => /^0x([0-9a-fA-F]{2})*$/.test(String(h || ''));

/* 看一笔交易／签名请求的风险：hard＝每次都要你亲自批准（不能记住）；soft＝第一次要批准、可记住；ok＝在规则内直接做
   回传 info 给批准画面显示（解码后的内容，不让你盲按） */
export function classify(req, { usdOf = () => null, isContract = null } = {}) {
  const out = { level: 'ok', why: [], usd: 0, sel: '', to: '', info: {} }; const hard = (w) => { out.level = 'hard'; if (!out.why.includes(w)) out.why.push(w); };
  if (req.method === 'eth_sendTransaction') { const tx = req.params?.[0] || {}; const data = String(tx.data || tx.input || '0x').toLowerCase(); const sel = data.length >= 10 ? data.slice(0, 10) : ''; out.sel = sel; out.to = String(tx.to || '').toLowerCase();
    if (!isHex(data) || (tx.to && !isAddr(tx.to))) hard('badTx');
    if (!tx.to) hard('deploy');
    if (HARD_SEL[sel]) hard(HARD_SEL[sel]);
    if (sel === SEL.approve || sel === SEL.increaseAllowance) out.info = { spender: '0x' + data.slice(34, 74), amount: (() => { try { return BigInt('0x' + (data.slice(74, 138) || '0')).toString(); } catch { return '?'; } })() };
    let wei = 0n; try { wei = BigInt(tx.value || '0x0'); } catch { hard('badTx'); } const u = usdOf(wei); out.usd = u ?? 0; out.info.value = wei.toString();
    if (wei > 0n && u == null) hard('valueUnpriced'); /* 查不到币价：不知道多少钱，一律问你 */
    if (wei > 0n && isContract !== true) hard('nativeOut'); /* 直接转币给一般地址，或查不到对方是不是合约：一律问你 */
    if (data === '0x' && wei > 0n) hard('nativeOut');
    out.addrs = addrWords(data); out.info.to = out.to; out.info.sel = sel; out.info.bytes = Math.max(0, (data.length - 2) / 2);
    if (out.level === 'ok') out.level = 'soft'; /* 任何交易第一次都要批准；记住后才自动 */
  } else if (req.method === 'eth_signTypedData_v4' || req.method === 'eth_signTypedData' || req.method === 'eth_signTypedData_v3') { let td = {}; try { td = typeof req.params?.[1] === 'string' ? JSON.parse(req.params[1]) : req.params?.[1] || {}; } catch { hard('blindSign'); }
    const pt = String(td.primaryType || ''); const fields = (td.types?.[pt] || []).map((f) => f.name); out.info = { primaryType: pt, domain: td.domain || {}, message: td.message || {} }; out.to = String(td.domain?.verifyingContract || '').toLowerCase(); out.sel = 'eip712:' + pt;
    if (/permit/i.test(pt) || /permit2/i.test(td.domain?.name || '')) hard('permit');
    else if (!SAFE_712.test(pt) || fields.some((f) => RISKY_FIELD.test(f))) hard('typedData'); /* 不是单纯登入的结构签名（授权、挂单、转帐授权…）一律问你 */
    else out.level = 'soft';
  } else if (req.method === 'personal_sign' || req.method === 'eth_sign') { const m = msgText(req); out.info = { text: m.slice(0, 600) };
    if (req.method === 'eth_sign') hard('blindSign'); else if (/^0x[0-9a-f]*$/i.test(m)) hard('blindSign'); /* 内容是看不懂的十六进制 */
    else if (/private key|seed phrase|mnemonic|\bderiv|l2 key|stark ?key|zksync|loopring|layer ?2 account|register (?:your )?(?:signing )?key|unlock (?:your )?account/i.test(m)) hard('riskySign'); /* 会产生金钥的签名讯息：一律问你、不能记住 */
    else if (parseSiwe(m) && !ASSET_WORDS.test(m)) out.level = 'ok'; /* 完整格式的 SIWE 登入、内容没有资产字眼：网域还要跟网页一致（runner 检查），才可直接签 */
    else { out.level = 'soft'; out.sel = psignSel(m); } /* 其他看得懂的文字：第一次要你批准；记住的只是「这一种讯息」（数字、地址、日期不算），别种讯息还是会问你。提到授权／转移资产的连数字都要一模一样，等于每次都问 */
  } else if (req.method === 'eth_requestAccounts' || req.method === 'wallet_requestPermissions') out.level = 'ok';
  else if (req.method === 'wallet_switchEthereumChain' || req.method === 'wallet_addEthereumChain' || req.method === 'wallet_watchAsset') out.level = 'ok';
  else hard('unknownMethod');
  return out;
}
/* personal_sign 的内容：参数顺序各钱包不同（讯息、地址）；能解成可读文字就解，否则原样（会被判成看不懂） */
export function msgText(req) { const p = req.params || []; const raw = isAddr(p[0]) && !isAddr(p[1]) ? p[1] : p[0];
  const s = String(raw ?? ''); if (/^0x([0-9a-f]{2})+$/i.test(s)) { try { const t = Buffer.from(s.slice(2), 'hex').toString('utf8'); if (!t.includes('�') && /^[\x09\x0a\x0d\x20-\x7e -￿]+$/.test(t)) return t; } catch {} } return s; }
/* SIWE（EIP-4361）：整段讯息要照标准格式——第 1 行「网域 wants you to sign in…:」、第 2 行地址、还要有 URI／Nonce；只是里面夹带这句话的不算 */
const psignSel = (m) => { const t = String(m).trim(); const norm = ASSET_WORDS.test(t) ? t : t.replace(/0x[0-9a-fA-F]+/g, '0x').replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z?/g, 'T').replace(/\d+/g, '0'); return 'psign:' + createHash('sha256').update(norm).digest('hex').slice(0, 16); };
const ASSET_WORDS = /\b(?:transfer|withdraw|permit|delegate|authori[sz]e|approve|spend|drain|send all)\b/i;
export function parseSiwe(text) { const L = String(text || '').split(/\r?\n/); const m = /^(\S+) wants you to sign in with your Ethereum account:$/.exec(L[0] || ''); if (!m || !/^0x[0-9a-fA-F]{40}$/.test((L[1] || '').trim())) return null;
  const f = (k) => (L.find((l) => l.startsWith(k + ': ')) || '').slice(k.length + 2).trim(); const uri = f('URI'); if (!uri || !f('Nonce')) return null; /* Version／Chain ID 有些网站漏写，不强制；网域、地址、URI、Nonce 一定要有 */ return { domain: m[1].replace(/^https?:\/\//, ''), uri }; }
/* 网域要跟目前网页一致：讯息有提到 SIWE 却不是标准格式 → 不通过；完全没提到 → 不是 SIWE，交给上面的规则 */
export function siweOk(text, origin) { if (!/wants you to sign in with your Ethereum account/.test(String(text || ''))) return true; const p = parseSiwe(text); return !!p && host('https://' + p.domain) === host(origin); }

/* 交易资料里出现的所有地址（代币、收款人…）：记住的规则要求一模一样，网站就不能偷偷把收款人或代币换掉 */
export function addrWords(data) { const d = String(data || '').toLowerCase().replace(/^0x/, '').slice(8); const out = new Set(); for (let i = 0; i + 64 <= d.length; i += 64) { const w = d.slice(i, i + 64); if (/^0{24}[0-9a-f]{40}$/.test(w) && !/^0{24}0{30}/.test(w)) out.add('0x' + w.slice(24)); } return [...out].sort(); }
/* 已记住的规则：只有 soft 才会查；绑任务＋链＋合约＋功能＋网站＋资料里的地址，金额在上限内 */
export function remembered(rules, recipeId, chainId, c, origin) { if (c.level !== 'soft' || !recipeId) return false; const h = host(origin);
  return (rules || []).some((r) => r.recipe === recipeId && +r.chain === +chainId && r.to === c.to && r.sel === c.sel && r.host === h && JSON.stringify(r.addrs || []) === JSON.stringify(c.addrs || []) && (c.usd || 0) <= (+r.maxUsd || 0)); }

/* 每天用了多少（美元，用电脑当地日期，跟画面上的「今天」一致） */
export const localDay = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
export function dayUsed(spent, now = Date.now()) { const d = localDay(now); return (spent || []).filter((x) => x.d === d).reduce((a, x) => a + (+x.usd || 0), 0); }

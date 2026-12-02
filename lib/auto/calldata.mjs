// 交易内容（calldata）解码：找出「谁会拿到东西」——授权给谁、转给谁、NFT 全部授权给谁，连 multicall／aggregate 包在里面的也拆开看。
// 统一动作闸门用这个结果：比对黑名单、挡 NFT 全部授权、把无限授权改成本次需要的量。
// 看不懂的（Universal Router、Safe、解码失败）标成 opaque：一律要你亲自核准，不能自动。
export const UNLIMITED = 1n << 96n; /* 授权量 ≥ 2^96 当成「无限」（MaxUint256、uint160 最大值都在这里面；正常任务用不到这么大） */
const S = { approve: '0x095ea7b3', increaseAllowance: '0x39509351', permit2Approve: '0x87517c45', setApprovalForAll: '0xa22cb465', transfer: '0xa9059cbb', transferFrom: '0x23b872dd', erc721safe: '0x42842e0e', erc721safeData: '0xb88d4fde', erc1155safe: '0xf242432a', erc1155batch: '0x2eb2c2d6', permit: '0xd505accf', permit2Permit: '0x2b67b570', permit2PermitBatch: '0x2a2d80d1', permit2TransferFrom: '0x36c78516',
  multicall: '0xac9650d8', multicallDeadline: '0x5ae401dc', multicallHash: '0x1f0464d1', aggregate: '0x252dba42', aggregate3: '0x82ad56cb', aggregate3Value: '0x174dea71', urExecute: '0x3593564c', urExecute2: '0x24856bc3', safeExec: '0x6a761202' };
export const SELS = S;
const OPAQUE = new Set([S.urExecute, S.urExecute2, S.safeExec, S.permit2Permit, S.permit2PermitBatch, S.permit2TransferFrom]);
const addrOk = (w) => /^0{24}[0-9a-f]{40}$/.test(w);

/* 回传 { acts: [{ k, token/to/spender/…, amount, off }], addrs: Set(小写地址), opaque } ；off＝金额那一格在 data 里的十六进位字元位置（只给最外层，用来改量） */
export function decodeCall(to, data, depth = 0) { const out = { acts: [], addrs: new Set(), opaque: false }; const d = String(data || '0x').toLowerCase(); to = String(to || '').toLowerCase(); if (to) out.addrs.add(to);
  if (!/^0x([0-9a-f]{2})*$/.test(d)) { out.opaque = true; return out; } if (d.length < 10) return out; const sel = d.slice(0, 10); const body = d.slice(10);
  const w = (i) => body.slice(i * 64, i * 64 + 64); const has = (n) => body.length >= n * 64; const A = (i) => { const x = w(i); if (!addrOk(x)) throw 0; return '0x' + x.slice(24); }; const U = (i) => BigInt('0x' + (w(i) || '0'));
  for (let i = 0; i + 64 <= body.length; i += 64) { const x = body.slice(i, i + 64); if (addrOk(x) && !/^0{24}0{30}/.test(x)) out.addrs.add('0x' + x.slice(24)); } /* 保险：资料里每个像地址的格子都拿去比黑名单 */
  try {
    if (sel === S.approve || sel === S.increaseAllowance) { if (!has(2)) throw 0; out.acts.push({ k: 'approve', inc: sel === S.increaseAllowance, token: to, spender: A(0), amount: U(1), off: 10 + 64 }); }
    else if (sel === S.permit2Approve) { if (!has(4)) throw 0; out.acts.push({ k: 'approve', p2: true, token: A(0), spender: A(1), amount: U(2), exp: U(3), off: 10 + 128, offExp: 10 + 192, permit2: to }); }
    else if (sel === S.setApprovalForAll) { if (!has(2)) throw 0; out.acts.push({ k: 'approveAll', token: to, operator: A(0), on: U(1) !== 0n }); }
    else if (sel === S.transfer) { if (!has(2)) throw 0; out.acts.push({ k: 'transfer', token: to, to: A(0), amount: U(1) }); }
    else if (sel === S.transferFrom) { if (!has(3)) throw 0; out.acts.push({ k: 'transfer', token: to, from: A(0), to: A(1), amount: U(2) }); }
    else if (sel === S.erc721safe || sel === S.erc721safeData) { if (!has(3)) throw 0; out.acts.push({ k: 'nft', token: to, from: A(0), to: A(1), id: U(2) }); }
    else if (sel === S.erc1155safe || sel === S.erc1155batch) { if (!has(2)) throw 0; out.acts.push({ k: 'nft', token: to, from: A(0), to: A(1) }); }
    else if (sel === S.permit) { if (!has(3)) throw 0; out.acts.push({ k: 'approve', onchainPermit: true, token: to, owner: A(0), spender: A(1), amount: U(2) }); }
    else if (OPAQUE.has(sel)) out.opaque = true;
    else if ([S.multicall, S.multicallDeadline, S.multicallHash].includes(sel)) { if (depth >= 3) { out.opaque = true; return out; } const head = sel === S.multicall ? 0 : 1; for (const inner of bytesArray(body, Number(U(head)) * 2)) merge(out, decodeCall(to, inner, depth + 1)); }
    else if ([S.aggregate, S.aggregate3, S.aggregate3Value].includes(sel)) { if (depth >= 3) { out.opaque = true; return out; } for (const [t, inner] of tupleCalls(body, Number(U(0)) * 2, sel)) merge(out, decodeCall(t, inner, depth + 1)); }
  } catch { out.opaque = true; }
  for (const a of out.acts) for (const k of ['token', 'to', 'from', 'spender', 'operator', 'owner', 'permit2']) if (/^0x[0-9a-f]{40}$/.test(String(a[k] || ''))) out.addrs.add(a[k]); /* 解出来的收款人／被授权人一定比对（就算地址前面很多 0） */
  return out; }
function merge(o, x) { for (const a of x.acts) { const { off, offExp, ...rest } = a; o.acts.push({ ...rest, nested: true }); } for (const a of x.addrs) o.addrs.add(a); if (x.opaque) o.opaque = true; } /* 包在里面的不能改量（改了 multicall 其他部分会对不上）：只能拒绝或交给你 */
/* ABI 动态阵列 bytes[]（at＝阵列开头在 body 里的十六进位位置） */
function bytesArray(body, at) { const n = num(body, at); if (n > 64) throw 0; const base = at + 64; const out = []; for (let i = 0; i < n; i++) { const off = base + num(body, base + i * 64) * 2; const len = num(body, off); if (len > 1e6) throw 0; const s = body.slice(off + 64, off + 64 + len * 2); if (s.length !== len * 2) throw 0; out.push('0x' + s); } return out; }
function tupleCalls(body, at, sel) { const n = num(body, at); if (n > 64) throw 0; const base = at + 64; const out = []; const bi = sel === S.aggregate ? 1 : sel === S.aggregate3 ? 2 : 3; /* (address,bytes) / (address,bool,bytes) / (address,bool,uint256,bytes) */
  for (let i = 0; i < n; i++) { const t = base + num(body, base + i * 64) * 2; const aw = body.slice(t, t + 64); if (!addrOk(aw)) throw 0; const off = t + num(body, t + bi * 64) * 2; const len = num(body, off); if (len > 1e6) throw 0; const s = body.slice(off + 64, off + 64 + len * 2); if (s.length !== len * 2) throw 0; out.push(['0x' + aw.slice(24), '0x' + s]); } return out; }
function num(body, at) { const x = body.slice(at, at + 64); if (x.length !== 64) throw 0; const v = BigInt('0x' + x); if (v > 1n << 32n) throw 0; return Number(v); }
/* 改写最外层 approve 的金额（和 Permit2 的到期时间） */
export function rewriteAmount(data, act, amount, exp) { const w = (v) => BigInt(v).toString(16).padStart(64, '0'); let d = String(data).toLowerCase(); d = d.slice(0, act.off) + w(amount) + d.slice(act.off + 64); if (act.offExp && exp != null) d = d.slice(0, act.offExp) + w(exp) + d.slice(act.offExp + 64); return d; }

/* EIP-712：找出授权类的签名（Permit、Permit2、DAI Permit）与里面所有地址 */
export function typedActs(td) { const out = { acts: [], addrs: new Set() }; const pt = String(td?.primaryType || ''); const m = td?.message || {}; const walk = (v, dd = 0) => { if (dd > 6) return; if (typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v)) out.addrs.add(v.toLowerCase()); else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, dd + 1); }; walk(m); walk(td?.domain);
  const B = (x) => { try { return BigInt(x); } catch { return UNLIMITED; } };
  if (/^permit$/i.test(pt)) { if ('allowed' in m) out.acts.push({ k: 'permit', dai: true, unlimited: !!m.allowed, spender: m.spender }); else out.acts.push({ k: 'permit', spender: m.spender, amount: B(m.value), unlimited: B(m.value) >= UNLIMITED, deadline: m.deadline }); }
  else if (/^Permit(Single|Batch)$/.test(pt)) { const ds = Array.isArray(m.details) ? m.details : [m.details || {}]; for (const x of ds) out.acts.push({ k: 'permit', p2: true, spender: m.spender, token: x.token, amount: B(x.amount), unlimited: B(x.amount) >= UNLIMITED, exp: x.expiration }); }
  else if (/^Permit(Batch)?(Witness)?TransferFrom$/.test(pt)) { const ps = Array.isArray(m.permitted) ? m.permitted : [m.permitted || {}]; for (const x of ps) out.acts.push({ k: 'permit', p2: true, spender: m.spender, token: x.token, amount: B(x.amount), unlimited: B(x.amount) >= UNLIMITED }); }
  else if (/permit|approv|allowance|delegat/i.test(pt)) out.acts.push({ k: 'permit', unknown: true }); /* 名字像授权、但不是认得的格式：交给你 */
  return out; }
/* 结构签名里有没有「看起来危险」的东西：地址、bytes、巢状结构、或不是登入类的名字 → 不能自动（改栏位名称也骗不过） */
export function typedPlain(td) { const types = td?.types || {}; const pt = String(td?.primaryType || ''); const fs = types[pt]; if (!Array.isArray(fs)) return false; if (!/^(login|signin|sign_?in|auth\w*|welcome|terms\w*|verify\w*|message|checkin|check_?in|session\w*)$/i.test(pt)) return false;
  return fs.every((f) => /^(string|bool|u?int\d*)$/.test(String(f.type)) && !/^(value|amount|spender|to|recipient|receiver|token|operator|deadline|expiry|nonce_?data|data|calldata|signer|owner|wad|until|allowed)$/i.test(String(f.name))); }

// 以太坊签名的数学部分：椭圆曲线（secp256k1）、keccak256、BIP32／BIP39 一律用 lib/vendor 里经过审计、锁版本的 @noble／@scure 套件，
// 这里自己写的只有「格式组装」：RLP、EIP-155／EIP-1559 交易栏位、EIP-191 个人签名前缀、EIP-712 结构编码、Web3 Secret Storage v3（keystore）档案格式。
// 这个档案不保存任何私钥；私钥只在 lib/vault.mjs 解锁后的记忆体里，签名只能经过 lib/auto/gate.mjs 的 actionGate。
// 所有错误只丢固定的错误代码（不夹带输入内容），避免私钥、助记词跟着错误讯息跑进日志。
import { secp256k1 } from './vendor/noble-curves/secp256k1.mjs';
import { keccak_256 } from './vendor/noble-hashes/sha3.mjs';
import { HDKey } from './vendor/scure-bip32/index.mjs';
import { entropyToMnemonic, validateMnemonic, mnemonicToSeedSync } from './vendor/scure-bip39/index.mjs';
import { wordlist } from './vendor/scure-bip39/wordlists/english.mjs';
import { randomBytes, createCipheriv, createDecipheriv, scrypt as scryptCb, timingSafeEqual, randomUUID } from 'node:crypto';

const E = (code) => Object.assign(new Error(code), { code }); /* 固定代码，不带任何输入值 */
export const WORDS = wordlist;
export const hex = (b) => '0x' + Buffer.from(b).toString('hex');
export function bytes(h) { if (h instanceof Uint8Array) return h; const s = String(h ?? ''); if (!/^0x([0-9a-fA-F]{2})*$/.test(s)) throw E('badHex'); return Uint8Array.from(Buffer.from(s.slice(2), 'hex')); }
export const keccak = (b) => keccak_256(b instanceof Uint8Array ? b : Buffer.from(String(b), 'utf8'));
const cat = (...a) => { const n = a.reduce((x, y) => x + y.length, 0); const o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
export const big = (v) => { if (typeof v === 'bigint') return v; if (v == null || v === '') return 0n; if (typeof v === 'number') { if (!Number.isSafeInteger(v) || v < 0) throw E('badNum'); return BigInt(v); } const s = String(v); if (!/^(0x[0-9a-fA-F]+|\d+)$/.test(s)) throw E('badNum'); return BigInt(s); };
const intBytes = (n) => { n = big(n); if (n < 0n) throw E('badNum'); if (n === 0n) return new Uint8Array(0); let h = n.toString(16); if (h.length % 2) h = '0' + h; return Uint8Array.from(Buffer.from(h, 'hex')); };
const pad32 = (b) => { if (b.length > 32) throw E('badNum'); const o = new Uint8Array(32); o.set(b, 32 - b.length); return o; };

/* ---------- 地址 ---------- */
export const isAddr = (a) => /^0x[0-9a-fA-F]{40}$/.test(String(a || ''));
export function checksum(a) { if (!isAddr(a)) throw E('badAddr'); const l = a.slice(2).toLowerCase(); const h = Buffer.from(keccak(l)).toString('hex'); let o = '0x'; for (let i = 0; i < 40; i++) o += parseInt(h[i], 16) >= 8 ? l[i].toUpperCase() : l[i]; return o; }
export function addrOfPub(pub65) { return checksum(hex(keccak(pub65.slice(1)).slice(-20))); }
export function addrOf(pk) { if (!(pk instanceof Uint8Array) || pk.length !== 32) throw E('badKey'); let pub; try { pub = secp256k1.getPublicKey(pk, false); } catch { throw E('badKey'); } return addrOfPub(pub); }
/* 汇入的私钥：0x 可有可无、前后空白去掉；格式不对只回 badKey，不回显内容 */
export function parsePk(s) { const t = String(s ?? '').trim().replace(/^0x/i, ''); if (!/^[0-9a-fA-F]{64}$/.test(t)) throw E('badKey'); const b = Uint8Array.from(Buffer.from(t, 'hex')); try { if (!secp256k1.utils.isValidSecretKey(b)) throw 0; } catch { b.fill(0); throw E('badKey'); } return b; }

/* ---------- 助记词（BIP39 英文 24 字）＋ BIP44 m/44'/60'/0'/0/i ---------- */
export const newMnemonic = () => entropyToMnemonic(randomBytes(32), wordlist); /* 256 位元熵＝24 个字；乱数用 Node 内建 CSPRNG */
/* 用户贴上的助记词：换行、逗号、编号（1. 2) …）、大小写都接受，整理成标准格式；校验码不对一律拒绝 */
export function normMnemonic(s) { const w = String(s ?? '').toLowerCase().replace(/["'\[\]]/g, ' ').split(/[\s,;，、]+/).filter((x) => x && !/^\d+[.)]?$/.test(x)); const m = w.join(' '); if (![12, 15, 18, 21, 24].includes(w.length) || !validateMnemonic(m, wordlist)) throw E('badMnemonic'); return m; }
export const PATH = (i) => `m/44'/60'/0'/0/${i}`;
/* 一组助记词依序衍生 n 个：回传 [{ i, pk }]（pk 是 Uint8Array，用完要清零） */
export function derive(mnemonic, from, n) { const seed = mnemonicToSeedSync(mnemonic); const root = HDKey.fromMasterSeed(seed); seed.fill(0); const out = [];
  try { for (let i = from; i < from + n; i++) { const k = root.derive(PATH(i)); out.push({ i, pk: Uint8Array.from(k.privateKey) }); k.wipePrivateData?.(); } } finally { root.wipePrivateData?.(); } return out; }

/* ---------- 签名 ---------- */
function rawSign(hash32, pk) { let s; try { s = secp256k1.sign(hash32, pk, { prehash: false, lowS: true, format: 'recovered' }); } catch { throw E('signFailed'); } return { rec: s[0], r: s.slice(1, 33), s: s.slice(33, 65) }; } /* 低 S（EIP-2），recovered 格式第一个位元组是复原码 */
export function recover(hash32, sig65) { const b = bytes(sig65); if (b.length !== 65) throw E('badSig'); let v = b[64]; if (v >= 27) v -= 27; if (v > 1) throw E('badSig'); const pub = secp256k1.Signature.fromBytes(cat(Uint8Array.of(v), b.slice(0, 64)), 'recovered').recoverPublicKey(hash32).toBytes(false); return addrOfPub(pub); }

/* RLP（以太坊交易序列化格式） */
export function rlp(x) { if (Array.isArray(x)) { const body = cat(...x.map(rlp)); return cat(lenPrefix(body.length, 0xc0), body); } const b = x instanceof Uint8Array ? x : bytes(x); if (b.length === 1 && b[0] < 0x80) return b; return cat(lenPrefix(b.length, 0x80), b); }
function lenPrefix(n, off) { if (n < 56) return Uint8Array.of(off + n); const l = intBytes(n); return cat(Uint8Array.of(off + 55 + l.length), l); }

/* 交易签名：type 2（EIP-1559）或 legacy（EIP-155，有 chainId 防重放）。回传 { raw, hash } */
export function signTx(pk, tx) { const chainId = big(tx.chainId); if (chainId <= 0n) throw E('badChain'); const to = tx.to ? bytes(tx.to) : new Uint8Array(0); if (to.length && to.length !== 20) throw E('badAddr'); const data = bytes(tx.data || '0x');
  if (+tx.type === 2) { const f = [intBytes(chainId), intBytes(tx.nonce), intBytes(tx.maxPriorityFeePerGas), intBytes(tx.maxFeePerGas), intBytes(tx.gas), to, intBytes(tx.value || 0), data, []];
    const sig = rawSign(keccak(cat(Uint8Array.of(2), rlp(f))), pk); const raw = cat(Uint8Array.of(2), rlp([...f, intBytes(sig.rec), stripZ(sig.r), stripZ(sig.s)])); return { raw: hex(raw), hash: hex(keccak(raw)) }; }
  const f = [intBytes(tx.nonce), intBytes(tx.gasPrice), intBytes(tx.gas), to, intBytes(tx.value || 0), data]; const sig = rawSign(keccak(rlp([...f, intBytes(chainId), new Uint8Array(0), new Uint8Array(0)])), pk);
  const raw = rlp([...f, intBytes(BigInt(sig.rec) + chainId * 2n + 35n), stripZ(sig.r), stripZ(sig.s)]); return { raw: hex(raw), hash: hex(keccak(raw)) }; }
const stripZ = (b) => { let i = 0; while (i < b.length && b[i] === 0) i++; return b.slice(i); };
const sig65 = (sig) => hex(cat(sig.r, sig.s, Uint8Array.of(27 + sig.rec)));
/* EIP-191 personal_sign */
export const personalHash = (msg) => { const m = msg instanceof Uint8Array ? msg : Buffer.from(String(msg), 'utf8'); return keccak(cat(Buffer.from('\x19Ethereum Signed Message:\n' + m.length, 'utf8'), m)); };
export const signPersonal = (pk, msg) => sig65(rawSign(personalHash(msg), pk));

/* ---------- EIP-712（eth_signTypedData_v4） ---------- */
const DOMAIN_FIELDS = [['name', 'string'], ['version', 'string'], ['chainId', 'uint256'], ['verifyingContract', 'address'], ['salt', 'bytes32']];
export function domainTypes(td) { if (Array.isArray(td.types?.EIP712Domain)) return td.types.EIP712Domain; return DOMAIN_FIELDS.filter(([k]) => td.domain && td.domain[k] !== undefined).map(([name, type]) => ({ name, type })); } /* 没给 EIP712Domain 时照 MetaMask 的做法从 domain 栏位推 */
function deps(types, t, acc = new Set()) { const base = t.replace(/(\[\d*\])+$/, ''); if (acc.has(base) || !types[base]) return acc; acc.add(base); for (const f of types[base]) deps(types, f.type, acc); return acc; }
function encodeType(types, t) { const d = [...deps(types, t)].filter((x) => x !== t).sort(); return [t, ...d].map((x) => `${x}(${types[x].map((f) => `${f.type} ${f.name}`).join(',')})`).join(''); }
const typeHash = (types, t) => keccak(encodeType(types, t));
function encodeValue(types, type, v) {
  const arr = /^(.*)\[(\d*)\]$/.exec(type); if (arr) { if (!Array.isArray(v)) throw E('badTyped'); if (arr[2] && v.length !== +arr[2]) throw E('badTyped'); return keccak(cat(...v.map((x) => encodeValue(types, arr[1], x)))); }
  if (types[type]) return hashStruct(types, type, v);
  if (type === 'string') { if (typeof v !== 'string') throw E('badTyped'); return keccak(Buffer.from(v, 'utf8')); }
  if (type === 'bytes') return keccak(bytes(v));
  if (type === 'bool') { if (typeof v !== 'boolean') throw E('badTyped'); return pad32(Uint8Array.of(v ? 1 : 0)); }
  if (type === 'address') { if (!isAddr(v)) throw E('badTyped'); return pad32(bytes(v)); }
  let m = /^bytes(\d{1,2})$/.exec(type); if (m) { const n = +m[1]; const b = bytes(v); if (n < 1 || n > 32 || b.length !== n) throw E('badTyped'); const o = new Uint8Array(32); o.set(b); return o; }
  m = /^(u?)int(\d{0,3})$/.exec(type); if (m) { const bits = m[2] ? +m[2] : 256; if (bits % 8 || bits < 8 || bits > 256) throw E('badTyped'); let n; try { n = typeof v === 'string' && /^-/.test(v) ? -BigInt(v.slice(1)) : BigInt(v); } catch { throw E('badTyped'); }
    if (m[1]) { if (n < 0n || n >= 1n << BigInt(bits)) throw E('badTyped'); } else { if (n < -(1n << BigInt(bits - 1)) || n >= 1n << BigInt(bits - 1)) throw E('badTyped'); if (n < 0n) n = (1n << 256n) + n; } return pad32(intBytes(n)); }
  throw E('badTyped'); }
export function hashStruct(types, t, data) { if (!types[t] || !data || typeof data !== 'object') throw E('badTyped'); return keccak(cat(typeHash(types, t), ...types[t].map((f) => encodeValue(types, f.type, data[f.name])))); }
/* 整个 typed data 的签名杂凑：keccak(0x1901 ‖ domainSeparator ‖ hashStruct(message)) */
export function typedHash(td) { if (!td || typeof td !== 'object' || !td.types || typeof td.primaryType !== 'string') throw E('badTyped'); const types = { ...td.types, EIP712Domain: domainTypes(td) };
  const ds = hashStruct(types, 'EIP712Domain', td.domain || {}); const parts = [Uint8Array.of(0x19, 0x01), ds]; if (td.primaryType !== 'EIP712Domain') parts.push(hashStruct(types, td.primaryType, td.message)); return keccak(cat(...parts)); }
export const signTyped = (pk, td) => sig65(rawSign(typedHash(td), pk));

/* ---------- 加密 keystore（Web3 Secret Storage v3，MetaMask／Foundry／Geth 都能汇入） ---------- */
export const KS = { n: 131072, r: 8, p: 1, dklen: 32 }; /* scrypt 2^17：每个档案约 0.3–1 秒、128MB 记忆体 */
const scryptP = (pw, salt, o) => new Promise((ok, no) => scryptCb(Buffer.from(String(pw), 'utf8'), salt, o.dklen, { N: o.n, r: o.r, p: o.p, maxmem: 300 * 1024 * 1024 }, (e, k) => (e ? no(E('kdfFail')) : ok(k))));
export async function keystoreEncrypt(pk, password) { if (String(password || '').length < 8) throw E('weakPw'); const salt = randomBytes(32), iv = randomBytes(16); const dk = await scryptP(password, salt, KS);
  const c = createCipheriv('aes-128-ctr', dk.subarray(0, 16), iv); const ct = Buffer.concat([c.update(pk), c.final()]); const mac = keccak(cat(dk.subarray(16, 32), ct)); const address = addrOf(pk).slice(2).toLowerCase(); dk.fill(0);
  return { version: 3, id: randomUUID(), address, crypto: { ciphertext: ct.toString('hex'), cipherparams: { iv: iv.toString('hex') }, cipher: 'aes-128-ctr', kdf: 'scrypt', kdfparams: { dklen: KS.dklen, salt: salt.toString('hex'), n: KS.n, r: KS.r, p: KS.p }, mac: Buffer.from(mac).toString('hex') } }; }
export async function keystoreDecrypt(ks, password) { const c = ks?.crypto || ks?.Crypto; if (!c || c.kdf !== 'scrypt' || c.cipher !== 'aes-128-ctr') throw E('badKeystore'); const kp = c.kdfparams; const dk = await scryptP(password, Buffer.from(kp.salt, 'hex'), { n: kp.n, r: kp.r, p: kp.p, dklen: kp.dklen });
  const ct = Buffer.from(c.ciphertext, 'hex'); const mac = Buffer.from(keccak(cat(dk.subarray(16, 32), ct))); const want = Buffer.from(c.mac, 'hex'); if (mac.length !== want.length || !timingSafeEqual(mac, want)) { dk.fill(0); throw E('badPassword'); }
  const d = createDecipheriv('aes-128-ctr', dk.subarray(0, 16), Buffer.from(c.cipherparams.iv, 'hex')); const pk = Uint8Array.from(Buffer.concat([d.update(ct), d.final()])); dk.fill(0); return pk; }

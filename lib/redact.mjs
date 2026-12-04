// 日志防漏：私钥、助记词、keystore、各种格式的金钥，在写进日志／错误讯息／诊断报告之前一律遮掉。
// 这是「第二道」防线：第一道是程式本来就不把这些东西放进讯息（错误只丢固定代码）。
// 规则要涵盖 airdrop-agent 被实测漏掉的格式：助记词（空白、换行、逗号、编号、JSON 阵列）、换行拆开的 hex 私钥、
// JSON 位元组阵列、Solana base58 私钥、xprv、WIF。测试语料在 test/redact.test.mjs，每次更新都要跑。
import { WORDS } from './evm.mjs';
const W = new Set(WORDS);
const HIDE = '[已隐藏]';
const MN_MIN = 10; /* 连续 10 个以上助记词单字就当成助记词（12 字助记词漏一部分也遮） */
const SEP = /^[\s,;:"'`\[\](){}.\-–—|\\/0-9]*$/; /* 单字之间允许的东西：空白、换行、标点、编号、引号、括号 */

function maskMnemonic(s) { const toks = [...s.matchAll(/[A-Za-z]+/g)]; const cut = []; let run = [];
  const flush = () => { if (run.length >= MN_MIN) cut.push([run[0].index, run[run.length - 1].index + run[run.length - 1][0].length]); run = []; };
  for (let i = 0; i < toks.length; i++) { const t = toks[i]; const inList = W.has(t[0].toLowerCase()); if (!inList) { flush(); continue; }
    if (run.length) { const prev = run[run.length - 1]; const gap = s.slice(prev.index + prev[0].length, t.index); if (!SEP.test(gap) || gap.length > 12) flush(); } run.push(t); }
  flush(); let out = s; for (const [a, b] of cut.reverse()) out = out.slice(0, a) + '[助记词已隐藏]' + out.slice(b); return out; }

/* 十六进位私钥：连续 64 个；或被空白／换行／引号拆成好几段、加起来 ≥ 64 个 */
function maskHex(s) { s = s.replace(/(?:0x)?[0-9a-fA-F]{64,}/g, HIDE);
  return s.replace(/(?:0x)?[0-9a-fA-F]{4,}(?:[\s"'`,+]+(?:0x)?[0-9a-fA-F]{4,})+/g, (m) => (m.replace(/0x/g, '').replace(/[^0-9a-fA-F]/g, '').length >= 64 ? HIDE : m)); }
/* 位元组阵列：[12, 255, …] 32 个以上；或 {"0":12,"1":255,…}（Uint8Array 被 JSON 化） */
function maskBytes(s) { s = s.replace(/\[\s*(?:\d{1,3}\s*,\s*){31,}\d{1,3}\s*\]/g, HIDE); return s.replace(/\{\s*(?:"\d+"\s*:\s*\d{1,3}\s*,\s*){31,}"\d+"\s*:\s*\d{1,3}\s*\}/g, HIDE); }
/* keystore：加密内容本身也不留（密码弱时可以离线暴力破解） */
const maskKeystore = (s) => s.replace(/("(?:ciphertext|mac|salt|iv)"\s*:\s*")[0-9a-fA-F]{16,}(")/gi, `$1${HIDE}$2`);
/* base58：Solana 私钥（87–88 字）、xprv、WIF */
const maskB58 = (s) => s.replace(/\b[xt]prv[1-9A-HJ-NP-Za-km-z]{100,}\b/g, HIDE).replace(/\b[1-9A-HJ-NP-Za-km-z]{80,}\b/g, HIDE).replace(/\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\b/g, HIDE);

/* 代理帐密：scheme://user:pass@host:port、host:port:user:pass（密码遮掉） */
const maskProxy = (s) => s.replace(/\b((?:https?|socks[45]h?):\/\/[^:@\/\s]+):[^@\/\s]+@/gi, `$1:${HIDE}@`).replace(/\b((?:[a-z0-9-]+\.)+[a-z0-9-]+|\d{1,3}(?:\.\d{1,3}){3}):(\d{2,5}):([^\s:]+):(\S+)/gi, `$1:$2:$3:${HIDE}`);
export function redact(x) { let s = String(x ?? ''); if (!s) return s; s = maskProxy(s); s = maskKeystore(s); s = maskBytes(s); s = maskHex(s); s = maskB58(s); s = maskMnemonic(s); return s; }
/* 物件版：回传给画面的资料再保险一次（只处理字串值） */
export function redactDeep(v, d = 0) { if (d > 8) return v; if (typeof v === 'string') return redact(v); if (Array.isArray(v)) return v.map((x) => redactDeep(x, d + 1)); if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = redactDeep(x, d + 1); return o; } return v; }

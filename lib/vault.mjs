// 加密金库（私钥模式）：私钥、助记词只存在这台电脑的 data/vault.json，而且是加密的；绝不外传、不进日志、不经过任何 API 回传（汇出除外，要密码）。
//  · 密码必设（至少 8 个字）。密码 → scrypt（N=2^17, r=8, p=1）推导金钥 → 用 AES-256-GCM 包住一把随机的资料金钥（DEK）→ DEK 再加密真正的内容
//    （参数写在档头，以后要加强可以在解锁时自动升级；竄改任何一个位元组 GCM 都会验不过）
//  · 公开部分（地址、标签、上限设定）跟密文绑在一起：地址清单被改，解锁就失败；上限设定另外用 DEK 衍生的 HMAC 签章，改档无效
//  · 错误密码：3 次以后开始递增等待（2、4、8 … 最多 15 分钟），重开程式也不会归零
//  · 解锁状态只在记忆体：闲置自动上锁、可以手动上锁、紧急全停也会上锁；上锁时私钥位元组清零（JS 字串形式的副本无法强制清除，只能等回收，属尽力而为）
//  · 「记住这台电脑」（预设关）：Windows 用 DPAPI、Mac 用钥匙圈保存 DEK（不是密码），开机免输入。风险：同一个系统使用者下的其他程式也能解开
//    → 所以核准高风险动作、改上限、汇出，永远要再输入一次密码，记住这台电脑也不能省
//  · 签名能力只交给一个地方：claimSigner() 只能被呼叫一次（统一动作闸门 lib/auto/gate.mjs 在启动时拿走），其他程式拿不到
import { randomBytes, createCipheriv, createDecipheriv, scrypt as scryptCb, pbkdf2 as pbkdf2Cb, createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, existsSync, openSync, fsyncSync, closeSync, chmodSync, rmSync, mkdirSync } from 'node:fs'; import { join } from 'node:path'; import { spawnSync } from 'node:child_process';
import { addrOf, parsePk, normMnemonic, newMnemonic, derive, signTx, signPersonal, signTyped, keystoreEncrypt, checksum, isAddr } from './evm.mjs';

const E = (code, x = {}) => Object.assign(new Error(code), { code, ...x });
export const KDF = { alg: 'scrypt', N: 2 ** 17, r: 8, p: 1 }; /* 目前的标准；旧档参数比这个弱，解锁时自动升级 */
const KDF_MIN = { scrypt: 2 ** 17, pbkdf2: 900000 }; /* 读档时接受的最低强度（低于这个＝档案被换成弱参数，拒绝） */
export const POLICY0 = { allowMainnet: false, maxTxUsd: 10, maxDayUsd: 30, maxGasUsd: 1, maxGwei: 100, maxGasLimit: 1500000, blacklist: [], idleMin: 15 }; /* 预设：不准主网、上限很低 */
const LIM = { maxTxUsd: [0, 1e6], maxDayUsd: [0, 1e7], maxGasUsd: [0, 1e4], maxGwei: [0, 1e5], maxGasLimit: [21000, 3e7], idleMin: [1, 24 * 60] };
const MAX_ACCTS = 500; const AAD_WRAP = Buffer.from('lumao-vault-v1:wrap'); const SVC = 'lumao-vault';
export const lockDelayS = (n) => (n < 3 ? 0 : Math.min(2 ** (n - 2), 900)); /* 第 3 次错误开始：2、4、8 … 秒，最多 15 分钟 */

const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
const b64 = (b) => Buffer.from(b).toString('base64'); const unb64 = (s) => Buffer.from(String(s || ''), 'base64');
function gcmEnc(key, plain, aad) { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); c.setAAD(aad); const ct = Buffer.concat([c.update(plain), c.final()]); return { iv: b64(iv), ct: b64(ct), tag: b64(c.getAuthTag()) }; }
function gcmDec(key, o, aad) { try { const d = createDecipheriv('aes-256-gcm', key, unb64(o.iv)); d.setAAD(aad); d.setAuthTag(unb64(o.tag)); return Buffer.concat([d.update(unb64(o.ct)), d.final()]); } catch { return null; } } /* 密码错或档案被改：都是 null，不分辨（不给攻击者线索） */
function kek(pw, k) { const pass = Buffer.from(String(pw), 'utf8'); const salt = unb64(k.salt);
  return new Promise((ok, no) => { const done = (e, key) => { pass.fill(0); e ? no(E('kdfFail')) : ok(key); };
    if (k.alg === 'scrypt') { if (!(k.N >= KDF_MIN.scrypt) || !(k.r >= 8) || !(k.p >= 1) || salt.length < 16) return no(E('badVault')); scryptCb(pass, salt, 32, { N: k.N, r: k.r, p: k.p, maxmem: 160 * k.N * k.r + 64 * 1024 * 1024 }, done); }
    else if (k.alg === 'pbkdf2') { if (!(k.iter >= KDF_MIN.pbkdf2) || salt.length < 16) return no(E('badVault')); pbkdf2Cb(pass, salt, k.iter, 32, 'sha256', done); }
    else no(E('badVault')); }); }
const weaker = (k) => k.alg !== KDF.alg || k.N < KDF.N || k.r < KDF.r;
const accAad = (accts) => createHash('sha256').update('lumao-vault-v1:data:' + canon(accts.map((a) => [a.a.toLowerCase(), a.src, a.sid || '', a.i ?? -1]))).digest();

/* 原子写入＋权限：先写暂存档（0600），Windows 再用 icacls 只留目前使用者，强制写进硬碟后才换上 */
export function secureWrite(file, text, { plat = process.platform, run = spawnSync } = {}) { const tmp = file + '.tmp'; rmSync(tmp, { force: true }); const fd = openSync(tmp, 'wx', 0o600); try { writeFileSync(fd, text); fsyncSync(fd); } finally { closeSync(fd); }
  try { chmodSync(tmp, 0o600); } catch {} if (plat === 'win32') aclOnlyMe(tmp, run); for (let i = 0; ; i++) { try { renameSync(tmp, file); break; } catch (e) { if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60 * (i + 1)); } } /* Windows 防毒软体会短暂锁住档案：稍等重试 */ try { chmodSync(file, 0o600); } catch {} }
export function aclOnlyMe(f, run = spawnSync) { const u = process.env.USERNAME; if (!u) return false; const who = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${u}` : u; const r = run('icacls', [f, '/inheritance:r', '/grant:r', `${who}:(F)`], { windowsHide: true, encoding: 'utf8' }); return r.status === 0; } /* 参数用阵列传、不经过 shell */

/* 「记住这台电脑」的作业系统保管：秘密一律走 stdin，不放命令列参数（命令列别的程式看得到） */
const PS_PROTECT = `Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd().Trim(); $b=[Convert]::FromBase64String($i); $e=[Text.Encoding]::UTF8.GetBytes('${SVC}'); $p=[Security.Cryptography.ProtectedData]::Protect($b,$e,'CurrentUser'); [Console]::Out.Write([Convert]::ToBase64String($p))`;
const PS_UNPROTECT = `Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd().Trim(); $b=[Convert]::FromBase64String($i); $e=[Text.Encoding]::UTF8.GetBytes('${SVC}'); $p=[Security.Cryptography.ProtectedData]::Unprotect($b,$e,'CurrentUser'); [Console]::Out.Write([Convert]::ToBase64String($p))`;
const ps = (script, input, run) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { input, encoding: 'utf8', windowsHide: true, timeout: 30000 });
export function osKeep(plat = process.platform, run = spawnSync) {
  if (plat === 'win32') return { supported: true,
    put(id, secret) { const r = ps(PS_PROTECT, b64(secret), run); if (r.status !== 0 || !r.stdout) throw E('rememberFail'); return { blob: String(r.stdout).trim() }; },
    get(id, rec) { const r = ps(PS_UNPROTECT, rec.blob, run); if (r.status !== 0 || !r.stdout) return null; return unb64(String(r.stdout).trim()); },
    del() {} };
  if (plat === 'darwin' && process.env.LUMAO_MAC_REMEMBER) return { supported: true, /* 审查：Mac 钥匙圈还没真机验证，先关 */
    put(id, secret) { const r = run('security', ['-i'], { input: `add-generic-password -U -a ${SVC} -s ${SVC}-${id} -w ${Buffer.from(secret).toString('hex')}\n`, encoding: 'utf8', timeout: 30000 }); if (r.status !== 0) throw E('rememberFail'); return {}; },
    get(id) { const r = run('security', ['find-generic-password', '-a', SVC, '-s', `${SVC}-${id}`, '-w'], { encoding: 'utf8', timeout: 30000 }); const h = String(r.stdout || '').trim(); return r.status === 0 && /^[0-9a-f]{64}$/.test(h) ? Buffer.from(h, 'hex') : null; },
    del(id) { run('security', ['delete-generic-password', '-a', SVC, '-s', `${SVC}-${id}`], { encoding: 'utf8', timeout: 30000 }); } };
  return { supported: false, put() { throw E('rememberUnsupported'); }, get() { return null; }, del() {} }; }

export function makeVault({ dir, log = () => {}, now = Date.now, keep = osKeep(), plat = process.platform, run = spawnSync } = {}) {
  mkdirSync(dir, { recursive: true }); const F = join(dir, 'vault.json'), FAIL = join(dir, 'vault_fail.json'), REM = join(dir, 'vault_remember.json');
  let mem = null; /* 解锁后：{ dek, keys: Map(小写地址 → Uint8Array), seeds: Map(sid → { m, next }), polKey, ruleKey } */
  let idleT = null; let claimed = false; let fail = (() => { try { const j = JSON.parse(readFileSync(FAIL, 'utf8')); return { n: +j.n || 0, until: +j.until || 0 }; } catch { return { n: 0, until: 0 }; } })();
  const doc = () => { try { const d = JSON.parse(readFileSync(F, 'utf8')); if (d.v !== 1 || !d.kdf || !d.wrap || !d.data || !Array.isArray(d.pub?.accts)) return null; return d; } catch { return null; } };
  const write = (d) => secureWrite(F, JSON.stringify(d), { plat, run });
  const saveFail = () => { try { secureWrite(FAIL, JSON.stringify(fail), { plat, run }); } catch {} };
  function gate() { if (now() < fail.until) throw E('lockedOut', { until: fail.until }); }
  function bad() { fail.n++; fail.until = now() + lockDelayS(fail.n) * 1000; saveFail(); log('vault: wrong password ×' + fail.n); }
  function good() { if (fail.n || fail.until) { fail = { n: 0, until: 0 }; saveFail(); } }
  const pwOk = (pw) => typeof pw === 'string' && pw.length >= 8 && pw.length <= 1024;
  const subKey = (dek, info) => Buffer.from(hkdfSync('sha256', dek, Buffer.alloc(0), Buffer.from('lumao-vault-v1:' + info), 32));
  const polMac = (key, p) => createHmac('sha256', key).update(canon(p)).digest('base64');
  function wipe() { if (!mem) return; for (const k of mem.keys.values()) k.fill(0); mem.keys.clear(); mem.seeds.clear(); mem.dek.fill(0); mem.polKey.fill(0); mem.ruleKey.fill(0); mem = null; clearTimeout(idleT); }
  let userLocked = false;
  function touch() { clearTimeout(idleT); if (!mem) return; const d = doc(); const P = policyOf(d); const m = P._bad ? POLICY0.idleMin : +P.idleMin || POLICY0.idleMin; /* 审查 K1：只认有签章的设定 */ idleT = setTimeout(() => { if (mem) { wipe(); log('vault: auto-locked (idle)'); } }, Math.min(m, LIM.idleMin[1]) * 60e3); idleT.unref?.(); }
  /* 用 DEK 打开内容 */
  function open(d, dek) { const plain = gcmDec(dek, d.data, accAad(d.pub.accts)); if (!plain) return null; let p; try { p = JSON.parse(plain.toString('utf8')); } finally { plain.fill(0); }
    const keys = new Map(); for (const [a, v] of Object.entries(p.keys || {})) { const b = Uint8Array.from(Buffer.from(v, 'hex')); if (b.length !== 32 || addrOf(b).toLowerCase() !== a) { b.fill(0); for (const k of keys.values()) k.fill(0); return null; } keys.set(a, b); } /* 每把私钥都重新算一次地址核对 */
    if (keys.size !== d.pub.accts.length || d.pub.accts.some((x) => !keys.has(x.a.toLowerCase()))) { for (const k of keys.values()) k.fill(0); return null; }
    const seeds = new Map(Object.entries(p.seeds || {}).map(([k, v]) => [k, { m: String(v.m), next: +v.next || 0 }]));
    return { dek: Buffer.from(dek), keys, seeds, polKey: subKey(dek, 'policy'), ruleKey: subKey(dek, 'rules') }; }
  function persist(d) { const keys = {}; for (const [a, b] of mem.keys) keys[a] = Buffer.from(b).toString('hex'); const seeds = {}; for (const [k, v] of mem.seeds) seeds[k] = { m: v.m, next: v.next };
    const plain = Buffer.from(JSON.stringify({ keys, seeds }), 'utf8'); d.data = gcmEnc(mem.dek, plain, accAad(d.pub.accts)); plain.fill(0); write(d); }
  /* 密码 → DEK（失败计次） */
  async function unwrap(pw, d) { gate(); const no = () => { bad(); return E('badPassword', fail.until > now() ? { until: fail.until } : {}); }; /* 密码错到要暂停：一起告诉画面「几秒后再试」 */ if (typeof pw !== 'string' || !pw) throw no(); const k = await kek(pw, d.kdf); const dek = gcmDec(k, d.wrap, AAD_WRAP); k.fill(0); if (!dek || dek.length !== 32) throw no(); good(); return dek; }
  function policyOf(d) { const p = d?.pub?.policy; if (!p) return { ...POLICY0 }; if (!mem) return { ...POLICY0, ...p }; return polMac(mem.polKey, p) === d.pub.polMac ? { ...POLICY0, ...p } : { ...POLICY0, _bad: true }; } /* 签章不对＝档案被改：用最严格的预设 */

  const V = {
    exists: () => !!doc(), unlocked: () => !!mem,
    state() { const d = doc(); const r = readRem(); return { exists: !!d, created: d?.pub?.created || 0, unlocked: !!mem, accts: (d?.pub?.accts || []).map((a) => ({ a: a.a, label: a.label || '', src: a.src, i: a.i ?? null })), policy: (({ _bad, ...p }) => p)(policyOf(d)), polBad: !!policyOf(d)._bad, remember: { on: !!r, supported: keep.supported, mac: plat === 'darwin' }, lock: { n: fail.n, until: fail.until > now() ? fail.until : 0 }, kdf: d ? { alg: d.kdf.alg, N: d.kdf.N, iter: d.kdf.iter } : null, seeds: mem ? mem.seeds.size : null }; },
    async create(pw) { if (doc()) throw E('vaultExists'); if (!pwOk(pw)) throw E('weakPw'); const salt = randomBytes(32); const k = { ...KDF, salt: b64(salt) }; const key = await kek(pw, k); const dek = randomBytes(32);
      const d = { v: 1, kdf: k, wrap: gcmEnc(key, dek, AAD_WRAP), pub: { accts: [], policy: { ...POLICY0 }, created: Date.now() }, data: null }; key.fill(0);
      wipe(); mem = { dek, keys: new Map(), seeds: new Map(), polKey: subKey(dek, 'policy'), ruleKey: subKey(dek, 'rules') }; d.pub.polMac = polMac(mem.polKey, d.pub.policy); persist(d); touch(); log('vault: created'); return { ok: true }; },
    async unlock(pw) { const d = doc(); if (!d) throw E('noVault'); const dek = await unwrap(pw, d); const m = open(d, dek); if (!m) { dek.fill(0); throw E('badVault'); } wipe(); mem = m; userLocked = false;
      if (weaker(d.kdf)) { const salt = randomBytes(32); const k = { ...KDF, salt: b64(salt) }; const key = await kek(pw, k); d.kdf = k; d.wrap = gcmEnc(key, dek, AAD_WRAP); key.fill(0); write(d); log('vault: KDF upgraded'); }
      dek.fill(0); touch(); log('vault: unlocked'); return { ok: true }; },
    userLocked() { return userLocked; }, lock() { const was = !!mem; userLocked = true; /* v1.2.3：使用者按上锁（或紧急全停）后，「记住这台电脑」不再自动解锁，要输入密码才恢复 */ wipe(); if (was) log('vault: locked'); return { ok: true }; },
    /* 核对密码（核准高风险动作、汇出、改上限用）：不改变解锁状态，错误一样计次 */
    async verify(pw) { const d = doc(); if (!d) throw E('noVault'); const dek = await unwrap(pw, d); dek.fill(0); touch(); /* v1.2.3：输入密码核准也算有活动 */ return true; },
    /* 记住这台电脑：开机自动解锁 */
    async tryRemembered() { if (mem) return true; if (userLocked) return false; const r = readRem(); const d = doc(); if (!r || !d || !keep.supported) return false; let dek = null; try { dek = keep.get(r.id, r); } catch {} if (!dek || dek.length !== 32) return false; const m = open(d, dek); dek.fill(0); if (!m) return false; mem = m; touch(); log('vault: unlocked (remembered)'); return true; },
    async remember(on, pw) { await V.verify(pw); if (!mem) throw E('locked'); const r = readRem();
      if (!on) { if (r) { try { keep.del(r.id); } catch {} rmSync(REM, { force: true }); } log('vault: remember off'); return { ok: true }; }
      if (!keep.supported) throw E('rememberUnsupported'); const id = randomBytes(8).toString('hex'); const rec = keep.put(id, mem.dek); secureWrite(REM, JSON.stringify({ v: 1, id, plat, ...rec }), { plat, run }); log('vault: remember on'); return { ok: true }; },
    /* 批次产生：第一次会建立一组 24 字助记词，之后照 m/44'/60'/0'/0/i 依序往下衍生 */
    gen(n, label = '') { need(); n = Math.floor(+n); if (!(n >= 1 && n <= 100)) throw E('badN'); const d = doc(); if (d.pub.accts.length + n > MAX_ACCTS) throw E('tooMany');
      let sid = [...mem.seeds.keys()].find((k) => k.startsWith('g')); if (!sid) { sid = 'g' + randomBytes(4).toString('hex'); mem.seeds.set(sid, { m: newMnemonic(), next: 0 }); }
      const s = mem.seeds.get(sid); const out = derive(s.m, s.next, n); const added = [];
      for (const { i, pk } of out) { const a = addrOf(pk); if (mem.keys.has(a.toLowerCase())) { pk.fill(0); continue; } mem.keys.set(a.toLowerCase(), pk); d.pub.accts.push({ a, src: 'gen', sid, i, label: label ? `${label}${d.pub.accts.length + 1}`.slice(0, 24) : '', at: now() }); added.push(a); }
      s.next += n; persist(d); touch(); log(`vault: generated ${added.length}`); return { ok: true, added }; },
    importPk(str, label = '') { need(); let pk; try { pk = parsePk(str); } catch { throw E('badKey'); } const a = addrOf(pk); const d = doc(); if (mem.keys.has(a.toLowerCase())) { pk.fill(0); throw E('dup'); } if (d.pub.accts.length >= MAX_ACCTS) { pk.fill(0); throw E('tooMany'); }
      mem.keys.set(a.toLowerCase(), pk); d.pub.accts.push({ a, src: 'imp', label: String(label).slice(0, 24), at: now() }); persist(d); touch(); log('vault: imported 1 key'); return { ok: true, added: [a] }; },
    importMnemonic(str, count = 1, label = '') { need(); let m; try { m = normMnemonic(str); } catch { throw E('badMnemonic'); } count = Math.floor(+count); if (!(count >= 1 && count <= 100)) throw E('badN'); const d = doc(); if (d.pub.accts.length + count > MAX_ACCTS) throw E('tooMany');
      let sid = [...mem.seeds].find(([, v]) => v.m === m)?.[0]; if (!sid) { sid = 'm' + randomBytes(4).toString('hex'); mem.seeds.set(sid, { m, next: 0 }); } const s = mem.seeds.get(sid); const added = [];
      for (const { i, pk } of derive(m, s.next, count)) { const a = addrOf(pk); if (mem.keys.has(a.toLowerCase())) { pk.fill(0); continue; } mem.keys.set(a.toLowerCase(), pk); d.pub.accts.push({ a, src: 'impM', sid, i, label: String(label).slice(0, 24), at: now() }); added.push(a); }
      s.next += count; persist(d); touch(); log(`vault: imported mnemonic → ${added.length}`); return { ok: true, added }; },
    label(addr, label) { need(); const d = doc(); const x = d.pub.accts.find((a) => a.a.toLowerCase() === String(addr).toLowerCase()); if (!x) throw E('noAcct'); x.label = String(label || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 24); persist(d); return { ok: true }; },
    async del(addr, pw) { await V.verify(pw); need(); const d = doc(); const k = String(addr).toLowerCase(); const i = d.pub.accts.findIndex((a) => a.a.toLowerCase() === k); if (i < 0) throw E('noAcct'); d.pub.accts.splice(i, 1); mem.keys.get(k)?.fill(0); mem.keys.delete(k);
      for (const [sid] of mem.seeds) if (!d.pub.accts.some((a) => a.sid === sid) && sid.startsWith('m')) mem.seeds.delete(sid); persist(d); log('vault: removed 1 wallet'); return { ok: true }; },
    /* 上限设定：要密码；存档时用 DEK 衍生的金钥签章，别的程式改档会被当成无效 */
    async setPolicy(pw, p) { await V.verify(pw); need(); const d = doc(); const cur = policyOf(d); const nx = { ...POLICY0, ...(cur._bad ? {} : cur) }; delete nx._bad;
      if ('allowMainnet' in p) nx.allowMainnet = !!p.allowMainnet; for (const [k, [lo, hi]] of Object.entries(LIM)) if (k in p) { const v = +p[k]; if (!(isFinite(v) && v >= lo && v <= hi)) throw E('badLimit'); nx[k] = v; }
      if ('blacklist' in p) { const L = (Array.isArray(p.blacklist) ? p.blacklist : String(p.blacklist || '').split(/[\s,;]+/)).map((x) => String(x).trim()).filter(Boolean); if (L.some((x) => !isAddr(x)) || L.length > 1000) throw E('badAddr'); nx.blacklist = [...new Set(L.map((x) => x.toLowerCase()))]; }
      d.pub.policy = nx; d.pub.polMac = polMac(mem.polKey, nx); persist(d); touch(); log('vault: limits changed'); return { ok: true }; },
    /* 汇出：要密码；只回传给这一次请求，日志只记「已汇出」 */
    async exportOne(addr, kind, pw, ksPw) { await V.verify(pw); need(); const k = String(addr).toLowerCase(); const d = doc(); const x = d.pub.accts.find((a) => a.a.toLowerCase() === k); const pk = mem.keys.get(k); if (!x || !pk) throw E('noAcct'); touch();
      let out; if (kind === 'pk') out = { pk: '0x' + Buffer.from(pk).toString('hex') };
      else if (kind === 'mnemonic') { const s = x.sid && mem.seeds.get(x.sid); if (!s) throw E('noMnemonic'); out = { mnemonic: s.m, index: x.i, path: `m/44'/60'/0'/0/${x.i}`, shared: d.pub.accts.filter((a) => a.sid === x.sid).length }; }
      else if (kind === 'keystore') { if (!pwOk(ksPw || pw)) throw E('weakPw'); out = { keystore: await keystoreEncrypt(pk, ksPw || pw) }; } else throw E('badKind'); /* 跟批次汇出同一个标准：keystore 密码太弱不给 */
      log(`vault: exported (${kind}) 0x…${x.a.slice(-4)}`); return { ok: true, addr: x.a, ...out }; },
    /* 批次汇出只给加密 keystore */
    async exportMany(addrs, pw, ksPw) { await V.verify(pw); need(); if (!Array.isArray(addrs) || !addrs.length || addrs.length > 100) throw E('badN'); if (!pwOk(ksPw || pw)) throw E('weakPw'); const out = [];
      for (const a of addrs) { const pk = mem?.keys.get(String(a).toLowerCase()); if (!pk) throw E('noAcct'); out.push(await keystoreEncrypt(pk, ksPw || pw)); } touch(); log(`vault: exported ${out.length} keystore files`); return { ok: true, files: out }; },
    /* 签名能力：只给第一个来拿的人（统一动作闸门）。之后任何人再拿都会失败 */
    claimSigner() { if (claimed) throw E('signerClaimed'); claimed = true; return Object.freeze({
      addrs: () => (doc()?.pub?.accts || []).map((a) => a.a), unlocked: () => !!mem, ensure: () => V.tryRemembered(), touch: () => touch() /* v1.2.3：只有记住的规则真的让一笔自动通过才算有活动（照 MetaMask：使用者自己的操作才算） */, policy: () => (mem ? policyOf(doc()) : { ...POLICY0, _locked: true }),
      signTx(addr, tx) { return use(addr, (pk) => signTx(pk, tx)); }, signPersonal(addr, msg) { return use(addr, (pk) => signPersonal(pk, msg)); }, signTyped(addr, td) { return use(addr, (pk) => signTyped(pk, td)); },
      ruleMac(rule) { need(); return createHmac('sha256', mem.ruleKey).update(canon(rule)).digest('base64'); },
      ruleOk(rule, mac) { if (!mem || typeof mac !== 'string') return false; const a = Buffer.from(createHmac('sha256', mem.ruleKey).update(canon(rule)).digest('base64')); const b = Buffer.from(mac); return a.length === b.length && timingSafeEqual(a, b); },
    }); },
  };
  function need() { if (!mem) throw E('locked'); }
  function use(addr, fn) { need(); const pk = mem.keys.get(String(addr || '').toLowerCase()); if (!pk) throw E('noAcct'); touch(); try { return fn(pk); } catch (e) { throw E(e?.code && /^[a-zA-Z]{3,20}$/.test(e.code) ? e.code : 'signFailed'); } } /* 错误只回代码 */
  function readRem() { try { const r = JSON.parse(readFileSync(REM, 'utf8')); return r && r.v === 1 && /^[0-9a-f]{16}$/.test(r.id) ? r : null; } catch { return null; } }
  return V; }
export { checksum };

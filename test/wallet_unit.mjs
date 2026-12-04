// 本地钱包单元测试：测试向量（地址、交易、个人签名、EIP-712）、金库加解密／错密码锁定／竄改侦测／权限／记住这台电脑、签名能力只给一次、keystore。
// 跑法：node test/wallet_unit.mjs（不连网、不碰真钱包；用的都是公开的测试助记词与临时资料夹）
import { mkdtempSync, rmSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const L = new URL('../lib/', import.meta.url).pathname;
const E = await import(L + 'evm.mjs'); const { makeVault, lockDelayS, KDF, POLICY0 } = await import(L + 'vault.mjs');
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else { F++; console.log('FAIL', n, x); } };
const throwsCode = async (fn, code) => { try { await fn(); return false; } catch (e) { return e.code === code || e.message === code; } };
const HH = 'test test test test test test test test test test test junk'; const PK0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';

/* ---------- 测试向量 ---------- */
const d = E.derive(HH, 0, 3);
ok('BIP44 #0 = 0xf39F…2266', E.addrOf(d[0].pk) === '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
ok('BIP44 #1 = 0x7099…79C8', E.addrOf(d[1].pk) === '0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
ok('BIP44 #2 = 0x3C44…93BC（cast wallet address 对照）', E.addrOf(d[2].pk) === '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC');
ok('#0 私钥 = Hardhat 公开测试私钥', E.hex(d[0].pk) === PK0);
const pk = E.parsePk(PK0);
ok('personal_sign 与 cast wallet sign 一致', E.signPersonal(pk, 'hello lumao') === '0xb80ed6d9d8afd92ca0a21d92cabeaa5557a1032a4623e22f141c157fedd25df35fb65b5917fb15858ae47129aa6e25c278390c1228275a2d7c34c19f35b3da031c');
ok('personal_sign 可复原出地址', E.recover(E.personalHash('hello lumao'), E.signPersonal(pk, 'hello lumao')) === '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
ok('legacy EIP-155 交易与 cast mktx 一致', E.signTx(pk, { chainId: 56, nonce: 7, gas: 50000, gasPrice: 3000000000n, to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8', value: 12345 }).raw === '0xf8660784b2d05e0082c3509470997970c51812dc3a010c7d01b50e0d17dc79c8823039808194a04136352e84a96c227632b18c61c43ecb8a419beb03dc82679b5c2f5caec5d8e8a059c2d9c6744d7242d5ec62387136448a33b9a00618bedfcf44b1dd0b34ee9383');
ok('EIP-1559 交易与 cast mktx 一致', E.signTx(pk, { type: 2, chainId: 1, nonce: 3, gas: 60000, maxFeePerGas: 30000000000n, maxPriorityFeePerGas: 1000000000n, to: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', value: 0, data: '0xa9059cbb00000000000000000000000070997970c51812dc3a010c7d01b50e0d17dc79c800000000000000000000000000000000000000000000000000000000000f4240' }).raw === '0x02f8b00103843b9aca008506fc23ac0082ea60948ac76a51cc950d9822d68b83fe1ad97b32cd580d80b844a9059cbb00000000000000000000000070997970c51812dc3a010c7d01b50e0d17dc79c800000000000000000000000000000000000000000000000000000000000f4240c001a05755400e4fc883820b50385e33474831a1c45dc971ad6c354c15f63fd863d647a0506673a16e217d0aace59e712a74eec5b5f75443166dec2be76ebd5f5351fcc8');
const MAIL = { types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }], Person: [{ name: 'name', type: 'string' }, { name: 'wallet', type: 'address' }], Mail: [{ name: 'from', type: 'Person' }, { name: 'to', type: 'Person' }, { name: 'contents', type: 'string' }] }, primaryType: 'Mail', domain: { name: 'Ether Mail', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' }, message: { from: { name: 'Cow', wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826' }, to: { name: 'Bob', wallet: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB' }, contents: 'Hello, Bob!' } };
ok('EIP-712 规格范例杂凑', E.hex(E.typedHash(MAIL)) === '0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2');
ok('EIP-712 规格范例签名（cow 私钥）', E.signTyped(E.bytes(E.hex(E.keccak('cow'))), MAIL) === '0x4355c47d63924e8a72e509b65029052eb6c299d53a04e167c5775fd466751c9d07299936d304c153f6443dfa05f40ff007d72911b6f72307f996231605b915621c');
ok('EIP-712 缺 EIP712Domain 时自动推（同 MetaMask）', E.hex(E.typedHash({ ...MAIL, types: { Person: MAIL.types.Person, Mail: MAIL.types.Mail } })) === E.hex(E.typedHash(MAIL)));
ok('EIP-712 型别不对就拒绝', await throwsCode(() => E.typedHash({ ...MAIL, message: { ...MAIL.message, contents: 5 } }), 'badTyped'));
ok('助记词：24 字、校验码正确', E.newMnemonic().split(' ').length === 24);
ok('助记词：换行／编号／JSON 阵列都能正确读', E.normMnemonic('1. test\n2) test\n test test, test test;test test test test test junk') === HH && E.normMnemonic(JSON.stringify(HH.split(' '))) === HH);
ok('助记词：校验码错拒绝', await throwsCode(() => E.normMnemonic('test test test test test test test test test test test test'), 'badMnemonic'));
ok('私钥：格式错只回代码、不回显', await (async () => { try { E.parsePk('0x' + 'zz'.repeat(32)); return false; } catch (e) { return e.message === 'badKey' && !/zz/.test(e.message); } })());
ok('私钥：0 与超过曲线阶都拒绝', await throwsCode(() => E.parsePk('0x' + '0'.repeat(64)), 'badKey') && await throwsCode(() => E.parsePk('0x' + 'f'.repeat(64)), 'badKey'));
const ks = await E.keystoreEncrypt(pk, 'keystore-pass-1');
ok('keystore v3 格式（scrypt 2^17、aes-128-ctr）', ks.version === 3 && ks.crypto.kdf === 'scrypt' && ks.crypto.kdfparams.n === 131072 && ks.crypto.cipher === 'aes-128-ctr' && ks.address === 'f39fd6e51aad88f6f4ce6ab8827279cfffb92266');
ok('keystore 来回解密一致', E.hex(await E.keystoreDecrypt(ks, 'keystore-pass-1')) === PK0);
ok('keystore 错密码 MAC 拒绝', await throwsCode(() => E.keystoreDecrypt(ks, 'wrong-pass'), 'badPassword'));
writeFileSync('/tmp/lumao_ks_check.json', JSON.stringify(ks)); /* 给 e2e 用 cast 再解一次 */

/* ---------- 金库 ---------- */
const dir = mkdtempSync(join(tmpdir(), 'lmv-')); let clock = 1e12; const logs = []; const fakeKeep = (() => { const m = new Map(); return { supported: true, put(id, s) { m.set(id, Buffer.from(s)); return { blob: 'x' }; }, get(id) { return m.get(id) || null; }, del(id) { m.delete(id); }, m }; })();
const mk = () => makeVault({ dir, now: () => clock, log: (s) => logs.push(s), keep: fakeKeep });
let V = mk();
ok('没有金库', !V.exists() && !V.unlocked());
ok('密码太短拒绝', await throwsCode(() => V.create('1234567'), 'weakPw'));
await V.create('correct horse 1'); ok('建立后自动解锁', V.exists() && V.unlocked());
const doc0 = JSON.parse(readFileSync(join(dir, 'vault.json'), 'utf8'));
ok('KDF 参数写在档头：scrypt N=2^17 r=8 p=1', doc0.kdf.alg === 'scrypt' && doc0.kdf.N === 131072 && doc0.kdf.r === 8 && doc0.kdf.p === 1 && Buffer.from(doc0.kdf.salt, 'base64').length === 32);
ok('AES-256-GCM：iv 12 位元组、有 tag', Buffer.from(doc0.wrap.iv, 'base64').length === 12 && Buffer.from(doc0.wrap.tag, 'base64').length === 16);
ok('档案权限 0600', (statSync(join(dir, 'vault.json')).mode & 0o777) === 0o600);
ok('不能重复建立', await throwsCode(() => V.create('another pass'), 'vaultExists'));
const g = V.gen(3, 'farm'); ok('批次产生 3 个', g.added.length === 3 && V.state().accts.length === 3);
const exM = await V.exportOne(g.added[0], 'mnemonic', 'correct horse 1'); ok('汇出助记词：24 字、路径 m/44\'/60\'/0\'/0/0', exM.mnemonic.split(' ').length === 24 && exM.path === "m/44'/60'/0'/0/0");
ok('产生的地址＝助记词依序衍生', E.derive(exM.mnemonic, 0, 3).map((x) => E.addrOf(x.pk)).join() === g.added.join());
const g2 = V.gen(2); ok('再产生接着往下（index 3、4）', E.derive(exM.mnemonic, 3, 2).map((x) => E.addrOf(x.pk)).join() === g2.added.join());
const im = V.importMnemonic(HH.split(' ').join('\n'), 2); ok('汇入助记词（换行格式）衍生 2 个', im.added[0] === '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' && im.added[1] === '0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
ok('汇入重复私钥拒绝', await throwsCode(() => V.importPk(PK0), 'dup'));
V.importPk(' 5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a\n'); ok('汇入私钥（没有 0x、有空白换行也行）', V.state().accts.some((a) => a.a === '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' && a.src === 'imp') && V.state().accts.length === 8);
const fileTxt = readFileSync(join(dir, 'vault.json'), 'utf8');
ok('金库档里没有明文私钥／助记词', !fileTxt.includes(PK0.slice(2)) && !fileTxt.includes('test test') && !fileTxt.includes(exM.mnemonic.split(' ').slice(0, 3).join(' ')));
ok('state() 只有地址，没有秘密', !JSON.stringify(V.state()).match(/[0-9a-f]{64}|test test/));
const signer = V.claimSigner(); ok('签名能力第二次拿不到', await throwsCode(() => V.claimSigner(), 'signerClaimed'));
ok('signer 签名可用', signer.signPersonal('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', Buffer.from('hello lumao')) === E.signPersonal(pk, 'hello lumao'));
ok('signer 不存在的地址拒绝', await throwsCode(() => signer.signPersonal('0x000000000000000000000000000000000000dEaD', Buffer.from('x')), 'noAcct'));
ok('预设上限：不准主网', signer.policy().allowMainnet === false && signer.policy().maxTxUsd === POLICY0.maxTxUsd);
await V.setPolicy('correct horse 1', { allowMainnet: true, maxTxUsd: 5 }); ok('改上限要密码、改了生效', signer.policy().allowMainnet === true && signer.policy().maxTxUsd === 5);
ok('改上限：密码错拒绝', await throwsCode(() => V.setPolicy('nope nope', { maxTxUsd: 999 }), 'badPassword'));
ok('上限值超出范围拒绝', await throwsCode(() => V.setPolicy('correct horse 1', { maxGwei: -1 }), 'badLimit'));
/* 改档：上限设定被别的程式改掉 → 签章不对 → 用最严格预设 */
{ const dd = JSON.parse(readFileSync(join(dir, 'vault.json'), 'utf8')); dd.pub.policy.maxTxUsd = 999999; writeFileSync(join(dir, 'vault.json'), JSON.stringify(dd)); ok('上限被改档 → 视为无效（policyBad、不准主网）', signer.policy()._bad === true && signer.policy().allowMainnet === false); dd.pub.policy.maxTxUsd = 5; writeFileSync(join(dir, 'vault.json'), JSON.stringify(dd)); ok('改回来又有效', !signer.policy()._bad); }
const rule = { w: 'key', recipe: 'r1', chain: 56, to: '0xabc', sel: '0x12345678', host: 'a.com', addrs: [], maxUsd: 1 }; const mac = signer.ruleMac(rule);
ok('记住的规则：签章对才算', signer.ruleOk(rule, mac) && !signer.ruleOk({ ...rule, maxUsd: 1000 }, mac) && !signer.ruleOk(rule, 'AAAA'));
V.lock(); ok('上锁', !V.unlocked() && await throwsCode(() => signer.signPersonal('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', Buffer.from('x')), 'locked'));
ok('上锁后规则一律不算', !signer.ruleOk(rule, mac));
/* 错密码锁定（递增延迟） */
ok('延迟表：前 2 次 0、第 3 次 2 秒、上限 15 分钟', lockDelayS(1) === 0 && lockDelayS(2) === 0 && lockDelayS(3) === 2 && lockDelayS(5) === 8 && lockDelayS(30) === 900);
for (let i = 0; i < 2; i++) ok('错密码 #' + (i + 1), await throwsCode(() => V.unlock('wrong ' + i), 'badPassword'));
ok('错密码 #3', await throwsCode(() => V.unlock('wrong 3'), 'badPassword'));
ok('锁定中：连正确密码都不能试', await throwsCode(() => V.unlock('correct horse 1'), 'lockedOut'));
const V2 = mk(); ok('重开程式（新的实例）锁定还在', await throwsCode(() => V2.unlock('correct horse 1'), 'lockedOut'));
clock += 2100; ok('等满 2 秒可以再试，再错锁更久', await throwsCode(() => V.unlock('wrong 4'), 'badPassword') && V.state().lock.until - clock === 4000);
clock += 4100; await V.unlock('correct horse 1'); ok('正确密码解锁、计数归零', V.unlocked() && V.state().lock.n === 0);
/* 竄改侦测 */
const good = readFileSync(join(dir, 'vault.json'), 'utf8'); V.lock();
const flip = (f) => { const dd = JSON.parse(good); f(dd); writeFileSync(join(dir, 'vault.json'), JSON.stringify(dd)); };
flip((dd) => { const b = Buffer.from(dd.data.ct, 'base64'); b[5] ^= 1; dd.data.ct = b.toString('base64'); }); ok('密文改 1 位元 → 拒绝', await throwsCode(() => V.unlock('correct horse 1'), 'badVault'));
flip((dd) => { const b = Buffer.from(dd.data.tag, 'base64'); b[0] ^= 1; dd.data.tag = b.toString('base64'); }); ok('GCM tag 改 → 拒绝', await throwsCode(() => V.unlock('correct horse 1'), 'badVault'));
flip((dd) => { dd.pub.accts[0].a = '0x000000000000000000000000000000000000dEaD'; }); ok('地址清单被换（想让你把钱转进攻击者地址）→ 拒绝', await throwsCode(() => V.unlock('correct horse 1'), 'badVault'));
flip((dd) => { const b = Buffer.from(dd.wrap.ct, 'base64'); b[0] ^= 1; dd.wrap.ct = b.toString('base64'); }); ok('包住资料金钥的那层被改 → 当成错密码', await throwsCode(() => V.unlock('correct horse 1'), 'badPassword'));
clock += 1e6; flip((dd) => { dd.kdf.N = 1024; }); ok('KDF 被换成弱参数 → 拒绝', await throwsCode(() => V.unlock('correct horse 1'), 'badVault'));
writeFileSync(join(dir, 'vault.json'), good); clock += 1e6; await V.unlock('correct horse 1'); ok('原档还原可以解锁', V.unlocked());
/* KDF 升级：旧档 PBKDF2 → 解锁时自动换成 scrypt */
{ const { pbkdf2Sync, randomBytes, createCipheriv } = await import('node:crypto'); const dd = JSON.parse(good); const salt = randomBytes(32); const key = pbkdf2Sync('correct horse 1', salt, 900000, 32, 'sha256');
  /* 用原本的 DEK：从 scrypt 的 wrap 解出来再用 PBKDF2 包 */ const { scryptSync, createDecipheriv } = await import('node:crypto'); const k0 = scryptSync('correct horse 1', Buffer.from(dd.kdf.salt, 'base64'), 32, { N: dd.kdf.N, r: 8, p: 1, maxmem: 3e8 }); const dc = createDecipheriv('aes-256-gcm', k0, Buffer.from(dd.wrap.iv, 'base64')); dc.setAAD(Buffer.from('lumao-vault-v1:wrap')); dc.setAuthTag(Buffer.from(dd.wrap.tag, 'base64')); const dek = Buffer.concat([dc.update(Buffer.from(dd.wrap.ct, 'base64')), dc.final()]);
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from('lumao-vault-v1:wrap')); const ct = Buffer.concat([c.update(dek), c.final()]); dd.kdf = { alg: 'pbkdf2', iter: 900000, salt: salt.toString('base64') }; dd.wrap = { iv: iv.toString('base64'), ct: ct.toString('base64'), tag: c.getAuthTag().toString('base64') };
  writeFileSync(join(dir, 'vault.json'), JSON.stringify(dd)); V.lock(); await V.unlock('correct horse 1'); const after = JSON.parse(readFileSync(join(dir, 'vault.json'), 'utf8')); ok('PBKDF2-SHA256 90 万次旧档可解锁，并自动升级成 scrypt', V.unlocked() && after.kdf.alg === 'scrypt' && after.kdf.N === KDF.N); }
/* 闲置自动上锁 */
{ const ts = []; const st0 = globalThis.setTimeout; let fired = null; globalThis.setTimeout = (f, ms) => { ts.push(ms); fired = f; return { unref() {} }; }; await V.setPolicy('correct horse 1', { idleMin: 1 }); globalThis.setTimeout = st0; ok('闲置计时器照设定（1 分钟）', ts.includes(60000)); fired(); ok('时间到自动上锁', !V.unlocked()); await V.unlock('correct horse 1'); }
/* 审查 K1：直接改档把闲置分钟改大 → 不采用（签章不对就用预设 15 分钟） */
{ const vf = join(dir, 'vault.json'); V.lock(); const j = JSON.parse(readFileSync(vf, 'utf8')); j.pub.policy.idleMin = 1440; writeFileSync(vf, JSON.stringify(j)); const ts = []; const st0 = globalThis.setTimeout; globalThis.setTimeout = (f, ms) => { ts.push(ms); return { unref() {} }; }; await V.unlock('correct horse 1'); globalThis.setTimeout = st0;
  ok('改档的闲置分钟（1440）不采用，用预设 15 分钟', ts.includes(15 * 60e3) && !ts.includes(1440 * 60e3), ts); }
/* 记住这台电脑 */
ok('记住这台电脑：预设关', V.state().remember.on === false);
ok('开记住要密码', await throwsCode(() => V.remember(true, 'bad pass!'), 'badPassword'));
clock += 1e6; await V.remember(true, 'correct horse 1'); ok('开记住：存的是资料金钥（不是密码）', V.state().remember.on && fakeKeep.m.size === 1 && [...fakeKeep.m.values()][0].length === 32);
V.lock(); const V3 = mk(); ok('重开程式：自动解锁', await V3.tryRemembered() && V3.unlocked());
ok('记住这台电脑不能拿来核准：核准还是要密码', await throwsCode(() => V3.verify('wrong pass x'), 'badPassword'));
clock += 1e6; await V3.remember(false, 'correct horse 1'); ok('关记住：钥匙圈的东西删掉', !V3.state().remember.on && fakeKeep.m.size === 0 && !existsSync(join(dir, 'vault_remember.json')));
const V4 = mk(); ok('关掉后重开：不会自动解锁', !(await V4.tryRemembered()));
/* Windows／Mac 指令：秘密只走 stdin、不在命令列 */
{ const { osKeep } = await import(L + 'vault.mjs'); const calls = []; const run = (cmd, args, o) => { calls.push({ cmd, args, input: o.input }); return { status: 0, stdout: cmd === 'powershell.exe' ? 'QUJD' : 'aa'.repeat(32) }; };
  const secret = Buffer.alloc(32, 7); osKeep('win32', run).put('0123456789abcdef', secret); const w = calls[0]; ok('Windows DPAPI：PowerShell、秘密走 stdin、命令列没有秘密', w.cmd === 'powershell.exe' && w.input === secret.toString('base64') && !JSON.stringify(w.args).includes(secret.toString('base64')) && Buffer.from(w.args[w.args.length - 1], 'base64').toString('utf16le').includes('ProtectedData]::Protect'));
  calls.length = 0; process.env.LUMAO_MAC_REMEMBER = '1'; osKeep('darwin', run).put('0123456789abcdef', secret); const m = calls[0]; ok('Mac 钥匙圈：security -i、秘密走 stdin', m.cmd === 'security' && m.args.join(' ') === '-i' && m.input.includes(secret.toString('hex')));
  ok('Linux：不支援（开关会显示不支援）', osKeep('linux', run).supported === false); }
/* Windows 权限：icacls 只留目前使用者 */
{ const { secureWrite } = await import(L + 'vault.mjs'); const calls = []; const u0 = process.env.USERNAME, d0 = process.env.USERDOMAIN; process.env.USERNAME = 'nancy'; process.env.USERDOMAIN = 'PC'; secureWrite(join(dir, 'x.json'), '{}', { plat: 'win32', run: (c, a) => { calls.push([c, a]); return { status: 0 }; } }); process.env.USERNAME = u0 || ''; process.env.USERDOMAIN = d0 || ''; if (!u0) delete process.env.USERNAME; if (!d0) delete process.env.USERDOMAIN;
  ok('Windows：icacls /inheritance:r /grant:r 目前使用者:(F)', calls.length === 1 && calls[0][0] === 'icacls' && calls[0][1].slice(1).join(' ') === '/inheritance:r /grant:r PC\\nancy:(F)'); }
/* 汇出 */
clock += 1e6; await V4.unlock('correct horse 1');
const exP = await V4.exportOne('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'pk', 'correct horse 1'); ok('汇出单一私钥', exP.pk === PK0);
const exK = await V4.exportOne('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'keystore', 'correct horse 1', 'ks password 9'); ok('汇出 keystore（另设密码）可解', E.hex(await E.keystoreDecrypt(exK.keystore, 'ks password 9')) === PK0);
ok('汇出单一 keystore：另设的 keystore 密码太短 → 拒绝（跟批次汇出同标准）', await throwsCode(() => V4.exportOne('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'keystore', 'correct horse 1', 'short'), 'weakPw'));
ok('汇出：密码错拒绝', await throwsCode(() => V4.exportOne('0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266', 'pk', 'nope nope'), 'badPassword'));
ok('汇入的私钥没有助记词可汇出', await throwsCode(async () => { clock += 1e6; return V4.exportOne(V4.state().accts.find((a) => a.src === 'imp').a, 'mnemonic', 'correct horse 1'); }, 'noMnemonic'));
clock += 1e6; const many = await V4.exportMany(V4.state().accts.slice(0, 2).map((a) => a.a), 'correct horse 1', 'batch pass 1'); ok('批次只给加密 keystore', many.files.length === 2 && many.files.every((f) => f.version === 3 && !JSON.stringify(f).includes(PK0.slice(2))));
ok('日志只记「已汇出」，没有秘密', logs.some((l) => /exported/.test(l)) && !logs.join('\n').match(/[0-9a-f]{64}|test test|correct horse/));
clock += 1e6; await V4.del(V4.state().accts[0].a, 'correct horse 1'); ok('删除钱包（要密码）', V4.state().accts.length === 7);
rmSync(dir, { recursive: true, force: true });
console.log(`wallet_unit: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

// Windows／Mac 真机检查（第二阶段）：DPAPI／钥匙圈「记住这台电脑」、档案权限（icacls）、汇出／汇入来回。
// 只用拋弃式测试钱包，资料夹是 <程式>/_s2check（跑完自己删），不碰使用者资料。结果写到 _s2check_result.txt。
// 跑法：node test/win_check.mjs
import { makeVault, osKeep } from '../lib/vault.mjs';
import { keystoreDecrypt, addrOf } from '../lib/evm.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'); const DIR = join(ROOT, '_s2check'); const OUT = join(ROOT, '_s2check_result.txt');
const lines = []; let P = 0, F = 0; const say = (s) => lines.push(s);
const ok = (n, c, x = '') => { c ? P++ : F++; say(`${c ? 'PASS' : 'FAIL'} ${n}${x !== '' ? '  ' + String(x).slice(0, 400) : ''}`); };
const acl = (f) => { const r = spawnSync('icacls', [f], { encoding: 'utf8', windowsHide: true }); return String(r.stdout || r.stderr || ''); };
const aclOnly = (txt) => { const who = (process.env.USERDOMAIN ? process.env.USERDOMAIN + '\\' : '') + process.env.USERNAME; const rows = txt.split(/\r?\n/).map((l) => l.trim()).filter((l) => /:\(/.test(l)); const bad = rows.filter((l) => !l.toLowerCase().includes(who.toLowerCase()));
  return { rows: rows.length, bad, inherit: /\(I\)/.test(txt) }; };
const PW = 'win check pass 123';
try {
  rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
  say(`platform=${process.platform} node=${process.version} user=${process.env.USERDOMAIN || ''}\\${process.env.USERNAME || ''}`);
  const keep = osKeep(); ok('作业系统支援「记住这台电脑」', keep.supported === true);
  const V = makeVault({ dir: DIR }); ok('建立金库', (await V.create(PW)).ok); await V.unlock(PW);
  const g = V.gen(2, 't'); const [A1, A2] = g.added; ok('产生 2 个测试钱包', g.ok && A1 && A2);
  if (process.platform === 'win32') {
    const vf = join(DIR, 'vault.json'); const t = acl(vf); const r = aclOnly(t); ok('vault.json 只有目前使用者有权限（icacls）', r.rows >= 1 && !r.bad.length && !r.inherit, JSON.stringify(r)); say(t.trim());
  }
  ok('开「记住这台电脑」', (await V.remember(true, PW)).ok);
  const remF = join(DIR, 'vault_remember.json'); ok('有记住档', existsSync(remF));
  const remTxt = existsSync(remF) ? readFileSync(remF, 'utf8') : ''; ok('记住档里没有密码明文', !remTxt.includes(PW));
  if (process.platform === 'win32') { const t = acl(remF); const r = aclOnly(t); ok('vault_remember.json 只有目前使用者有权限', r.rows >= 1 && !r.bad.length && !r.inherit, JSON.stringify(r)); }
  V.lock();
  const V2 = makeVault({ dir: DIR }); ok('重开（新程式）用 DPAPI／钥匙圈自动解锁', (await V2.tryRemembered()) === true);
  const st = V2.state(); ok('自动解锁后钱包还在、地址一样', st.unlocked && st.accts.map((a) => a.a).join() === [A1, A2].join(), st.accts.map((a) => a.a).join());
  const e = await V2.exportOne(A1, 'pk', PW); ok('汇出私钥（要密码）', e.ok && /^0x[0-9a-f]{64}$/.test(e.pk));
  const ks = await V2.exportOne(A2, 'keystore', PW, 'keystore pass 999'); const pk2 = await keystoreDecrypt(ks.keystore, 'keystore pass 999'); ok('汇出 keystore 能用标准方式解开、地址一样', addrOf(pk2).toLowerCase() === A2.toLowerCase());
  let bad = false; try { await V2.exportOne(A1, 'pk', 'wrong password 1'); } catch { bad = true; } ok('密码错不给汇出', bad);
  const D3 = join(DIR, 'v3'); mkdirSync(D3); const V3 = makeVault({ dir: D3 }); await V3.create(PW); await V3.unlock(PW); const im = V3.importPk(e.pk, 'mm'); ok('把汇出的私钥（MetaMask 格式）汇入另一个金库，地址一样', im.ok && im.added[0]?.toLowerCase() === A1.toLowerCase(), im.added?.[0]);
  ok('关掉「记住这台电脑」', (await V2.remember(false, PW)).ok); ok('记住档已删', !existsSync(remF));
  V2.lock(); const V4 = makeVault({ dir: DIR }); ok('关掉后重开不会自动解锁', (await V4.tryRemembered()) === false);
  ok('关掉后要密码才解得开', (await V4.unlock(PW)).ok !== false);
} catch (err) { ok('意外错误', false, err && (err.code || err.message)); }
try { rmSync(DIR, { recursive: true, force: true }); } catch {}
say(`win_check: ${P} passed, ${F} failed`); writeFileSync(OUT, lines.join('\n') + '\n'); console.log(lines.join('\n'));

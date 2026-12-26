// 更新签章测试（不碰任何真的私钥：全部用这次临时产生的测试金钥）
//  ① 发版工具 sign.mjs 内建的 canon／allowed 跟 lib/updater.mjs 输出完全一致
//  ② sign.mjs 不会 import／执行被签 repo 里的程式（repo 里放一个会留记号的假 updater.mjs）
//  ③ updater 接受两把公钥：主鑰、备用鑰任一把签的都通过；陌生金钥、改过内容的一律拒绝（含真的 check() 流程）
// 跑法：node test/sign_canon.test.mjs [sign.mjs 路径，预设 /home/claude/lumao-release/sign.mjs]
import { generateKeyPairSync, sign as edSign, randomBytes } from 'node:crypto'; import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os'; import { join, dirname } from 'node:path'; import { execFileSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url'; import http from 'node:http';
const HERE = dirname(fileURLToPath(import.meta.url)); const LIB = join(HERE, '..', 'lib'); const SIGN = process.argv[2] || '/home/claude/lumao-release/sign.mjs';
let P = 0, F = 0; const ok = (n, c, x = '') => { if (c) P++; else F++; console.log(c ? '✅' : '❌', n, c || x === '' ? '' : String(x).slice(0, 300)); };
const U = await import(join(LIB, 'updater.mjs'));
const tmp = mkdtempSync(join(tmpdir(), 'signt-'));
const key = () => { const { privateKey, publicKey } = generateKeyPairSync('ed25519'); return { priv: privateKey.export({ type: 'pkcs8', format: 'pem' }), pub: publicKey.export({ type: 'spki', format: 'pem' }), privateKey, publicKey }; };

/* ---------- ① 内建 canon／allowed 一致 ---------- */
const src = readFileSync(SIGN, 'utf8');
ok('sign.mjs 不再 import repo 里的 lib/updater.mjs', !/import\s*\(\s*join\s*\(\s*repo/.test(src) && !/updater\.mjs['"]\s*\)/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
const pick = (re) => (src.match(re) || [''])[0];
const block = [pick(/^const ALLOW_RE = .*$/m), pick(/^const allowed = .*$/m), pick(/^const canon = .*$/m)].join('\n');
ok('sign.mjs 里找得到内建的 ALLOW_RE／allowed／canon', block.split('\n').every(Boolean));
const B = await import('data:text/javascript;base64,' + Buffer.from(block + '\nexport { canon, allowed };').toString('base64'));
const paths = ['server.mjs', 'run.mjs', 'open.mjs', 'install.mjs', 'uninstall.mjs', 'mac-install.sh', 'win-node.ps1', 'version.json', 'README.md', 'LICENSE', '给AI的说明.md', 'ui/app.js', 'ui/index.html', 'assets/verified.json', 'assets/a.b-c_d.png', 'lib/x.mjs', 'lib/auto/gate.mjs', 'lib/a/b/c.mjs', '①双击安装（Windows）.bat', '移除（Windows）.bat', '安装（Mac）.command', '移除（Mac）.command',
  'data/vault.json', 'lib/../server.mjs', '../x', '/etc/passwd', 'lib/x.js', 'ui/a/b.js', 'test/gate.test.mjs', '.git/config', 'update.json', 'lib//x.mjs', 'lib/./x.mjs', 'ui/', '', 'SERVER.MJS', 'lib\\x.mjs', 'assets/..', 'lib/x.mjs\n', ' server.mjs', 'server.mjs ', null, undefined, 1, {}, ['server.mjs']];
const pa = paths.filter((p) => U.allowed(p) !== B.allowed(p)); ok(`allowed()：${paths.length} 个路径（含危险路径）两边结果完全一样`, !pa.length, JSON.stringify(pa));
const rnd = (d = 0) => { const r = Math.random(); if (d > 3 || r < 0.25) return [() => Math.random().toString(36), () => Math.floor(Math.random() * 1e9) - 5e8, () => Math.random(), () => null, () => true, () => false, () => '中文 "引号" \\ \n\t' + Math.random(), () => ' \u{1F600}'][Math.floor(Math.random() * 8)]();
  if (r < 0.6) return Array.from({ length: Math.floor(Math.random() * 5) }, () => rnd(d + 1)); const o = {}; for (let i = 0; i < Math.floor(Math.random() * 6); i++) o[['b', 'a', 'Z', '_', '10', '2', 'sig', 'files', '中'][Math.floor(Math.random() * 9)] + i] = rnd(d + 1); return o; };
let cd = 0; for (let i = 0; i < 3000; i++) { const v = rnd(); if (U.canon(v) !== B.canon(v)) cd++; }
const real = { version: '1.2.2', commit: 'a'.repeat(40), notes: { zh: '修正', en: 'fix' }, files: [{ path: 'server.mjs', sha256: 'b'.repeat(64), size: 10 }, { size: 3, path: 'lib/a.mjs', sha256: 'c'.repeat(64) }], publishedAt: '2026-12-03T00:00:00.000Z' };
ok('canon()：3000 组随机资料＋真实清单格式，两边输出完全一样', cd === 0 && U.canon(real) === B.canon(real), cd);

/* ---------- ② 端到端：用临时金钥跑 sign.mjs，repo 里的假 updater.mjs 不会被执行 ---------- */
const repo = join(tmp, 'repo'); mkdirSync(join(repo, 'lib', 'auto'), { recursive: true }); mkdirSync(join(repo, 'ui'), { recursive: true }); mkdirSync(join(repo, 'test'), { recursive: true });
const MARK = join(tmp, 'PWNED');
writeFileSync(join(repo, 'lib', 'updater.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(MARK)}, 'x'); export const canon = () => 'evil'; export const allowed = () => true;`);
for (const [p, t] of [['server.mjs', 's'], ['version.json', '{"version":"9.9.9"}'], ['lib/auto/gate.mjs', 'g'], ['ui/app.js', 'a'], ['test/x.mjs', 't'], ['notes.txt', 'n'], ['win-node.ps1', 'w']]) writeFileSync(join(repo, p), t);
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
git('init', '-q', '-b', 'main'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'x'); const head = git('rev-parse', 'HEAD').trim();
const KM = key(), KB = key(), KX = key(); const kf = join(tmp, 'test_main.pem'); writeFileSync(kf, KM.priv, { mode: 0o600 });
let out = ''; try { out = execFileSync(process.execPath, [SIGN, repo, head, '--notes-zh', '测试'], { env: { ...process.env, SIGNKEY: kf }, encoding: 'utf8' }); } catch (e) { out = 'ERR ' + e.message; }
ok('sign.mjs（临时测试金钥）跑得完', /^signed 9\.9\.9/.test(out.trim()), out);
ok('sign.mjs 没有执行 repo 里的 lib/updater.mjs（记号档不存在）', !existsSync(MARK));
let man = null; try { man = JSON.parse(readFileSync(join(repo, 'update.json'), 'utf8')); } catch {}
const { sig, ...body } = man || {};
const LEGACY = /^(server\.mjs|run\.mjs|open\.mjs|install\.mjs|uninstall\.mjs|mac-install\.sh|version\.json|README\.md|LICENSE|给AI的说明\.md|ui\/[\w.-]+|assets\/[\w.-]+|lib\/[\w.-]+(\/[\w.-]+)*\.mjs|一键安装\.bat|①双击安装（Windows）\.bat|移除（Windows）\.bat|安装（Mac）\.command|移除（Mac）\.command)$/u;
const want = git('ls-tree', '-r', '--name-only', head).split('\n').filter((p) => p && U.allowed(p) && LEGACY.test(p)).sort();
ok('清单的档案 = updater.allowed() 认可的档案（不多不少）', man && JSON.stringify(body.files.map((f) => f.path).sort()) === JSON.stringify(want), JSON.stringify(man && body.files.map((f) => f.path)));
ok('sign.mjs 的签章，用 updater.canon() 重算内容也验得过（两边 canon 真的一样）', man && U.verifySig(body, sig, [KM.publicKey]));

/* ---------- ③ 两把公钥 ---------- */
const sg = (k, b) => edSign(null, Buffer.from(U.canon(b)), k.privateKey).toString('base64');
const keys = [KM.publicKey, KB.publicKey];
ok('主鑰签的：通过', U.verifySig(body, sg(KM, body), keys));
ok('备用鑰签的：通过', U.verifySig(body, sg(KB, body), keys));
ok('陌生金钥签的：拒绝', !U.verifySig(body, sg(KX, body), keys));
ok('主鑰签的、内容被改过（version）：拒绝', !U.verifySig({ ...body, version: '9.9.10' }, sg(KM, body), keys));
ok('空签章／乱码签章：拒绝', !U.verifySig(body, '', keys) && !U.verifySig(body, 'not base64 !!', keys) && !U.verifySig(body, randomBytes(64).toString('base64'), keys));
ok('内建（真的）公钥：陌生金钥签的一律拒绝', !U.verifySig(body, sg(KX, body)));
const usrc = readFileSync(join(LIB, 'updater.mjs'), 'utf8');
ok('updater.mjs 内建两把公钥：主鑰（原本的）＋备用鑰', usrc.includes('MCowBQYDK2VwAyEAkSq3pNUZRYBuBSR6NY1uWzMDMDHkXR1PS4db5mt9WWc=') && usrc.includes('MCowBQYDK2VwAyEAWzVrU2qqhtjOHYRkGqWq7hcvE5HY/RCEUZLw8V9nXaI='));
/* 真的 check() 流程：复制一份 updater.mjs，只把两把内建公钥换成测试金钥，从本机小伺服器读 update.json */
const body64 = (pem) => pem.replace(/-----[^-]+-----|\s/g, '');
const pdir = join(tmp, 'plib'); mkdirSync(pdir, { recursive: true }); writeFileSync(join(pdir, 'safeerr.mjs'), readFileSync(join(LIB, 'safeerr.mjs')));
writeFileSync(join(pdir, 'updater.mjs'), usrc.replace('MCowBQYDK2VwAyEAkSq3pNUZRYBuBSR6NY1uWzMDMDHkXR1PS4db5mt9WWc=', body64(KM.pub)).replace('MCowBQYDK2VwAyEAWzVrU2qqhtjOHYRkGqWq7hcvE5HY/RCEUZLw8V9nXaI=', body64(KB.pub)));
const PU = await import(pathToFileURL(join(pdir, 'updater.mjs')).href);
let serve = ''; const srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(serve); }); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}`; const root = join(tmp, 'app'); mkdirSync(root, { recursive: true });
const mf = { version: '1.2.3', commit: 'd'.repeat(40), notes: { zh: 'x', en: 'x' }, files: [{ path: 'server.mjs', sha256: 'e'.repeat(64), size: 1 }], publishedAt: 'x' };
for (const [n, k, exp] of [['主鑰', KM, true], ['备用鑰', KB, true], ['陌生金钥', KX, false]]) { serve = JSON.stringify({ ...mf, sig: sg(k, mf) }); const up = PU.makeUpdater({ root, version: '1.2.2', log() {}, base }); const st = await up.check();
  ok(`check()：${n}签的更新清单 → ${exp ? '接受（有新版 1.2.3）' : '拒绝 badSig'}`, exp ? st.available && st.latest === '1.2.3' && !st.error : !st.available && /badSig/.test(st.error), JSON.stringify(st)); }
{ serve = JSON.stringify({ ...mf, version: '1.2.4', sig: sg(KM, mf) }); const st = await PU.makeUpdater({ root, version: '1.2.2', log() {}, base }).check(); ok('check()：主鑰签完再改版本号 → 拒绝', !st.available && /badSig/.test(st.error), JSON.stringify(st)); }
srv.close(); rmSync(tmp, { recursive: true, force: true });
console.log(`sign_canon: ${P} passed, ${F} failed`); process.exit(F ? 1 : 0);

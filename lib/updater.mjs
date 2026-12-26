import { safeErr } from './safeerr.mjs';
// 在线更新：从官方 GitHub 读取「作者签名过的更新清单」，只换程序文件，不碰 data/（你的设定、钱包、纪录）。
// 安全：清单必须通过内嵌公钥（Ed25519）验证；每个文件下载后核对 SHA-256；路径只允许白名单内的相对路径。
// 任何一个文件验证失败 → 整批放弃，原文件不动；换上后若新版一直打不开，守护程式（run.mjs）会自动退回旧版。
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync, copyFileSync, existsSync, rmSync, openSync, writeSync, fsyncSync, closeSync } from 'node:fs';
import { join, dirname, resolve, sep } from 'node:path';

export const REPO = 'nancyc0813-maker/airdrop-farmer';
const RAW = `https://raw.githubusercontent.com/${REPO}`;
// 更新清单的签章公钥（Ed25519）：任一把验证通过就算有效。
//  · 主鑰：平常发版用。
//  · 备用鑰：私钥由作者本人离线保存（不放在发版用的电脑上），只在主鑰外泄或遗失时用来换鑰——
//    用备用鑰签一版「换上新主鑰」的更新，旧版程式也认得，不会因为换鑰而全部断更新。
const PUBS = [`-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAkSq3pNUZRYBuBSR6NY1uWzMDMDHkXR1PS4db5mt9WWc=
-----END PUBLIC KEY-----`, `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAWzVrU2qqhtjOHYRkGqWq7hcvE5HY/RCEUZLw8V9nXaI=
-----END PUBLIC KEY-----`].map((k) => createPublicKey(k));
export const verifySig = (body, sig, keys = PUBS) => { const msg = Buffer.from(canon(body)); let s; try { s = Buffer.from(String(sig || ''), 'base64'); } catch { return false; } if (!s.length) return false;
  return keys.some((k) => { try { return verify(null, msg, k, s); } catch { return false; } }); };
// 可以被更新的文件：程式、介面、图示、安装档、说明。data/ 永远不在内。
const ALLOW_RE = /^(server\.mjs|run\.mjs|open\.mjs|install\.mjs|uninstall\.mjs|mac-install\.sh|win-node\.ps1|version\.json|README\.md|LICENSE|给AI的说明\.md|ui\/[\w.-]+|assets\/[\w.-]+|lib\/[\w.-]+(\/[\w.-]+)*\.mjs|一键安装\.bat|①双击安装（Windows）\.bat|移除（Windows）\.bat|安装（Mac）\.command|移除（Mac）\.command)$/u;
export const allowed = (p) => typeof p === 'string' && ALLOW_RE.test(p) && p.split('/').every((x) => x && x !== '.' && x !== '..');

export const vcmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; };
// 签名内容 = 清单去掉 sig 后、按键排序的 JSON（发布工具用同一个函数）
export const canon = (v) => Array.isArray(v) ? `[${v.map(canon).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
async function get(url, ms) { const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'cache-control': 'no-cache' } }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }

export function makeUpdater({ root, version, log, base = RAW }) {
  const ROOT = resolve(root); const DATA = join(ROOT, 'data');
  const U = { checkedAt: 0, latest: null, notes: null, error: '', applying: false, applied: '', commit: '' };
  let manifest = null;
  async function check() {
    try {
      const m = JSON.parse((await get(`${base}/main/update.json?t=${Date.now()}`, 20_000)).toString('utf8'));
      const { sig, ...body } = m;
      if (!sig || !verifySig(body, sig)) throw new Error('badSig');
      if (!/^\d+\.\d+\.\d+$/.test(body.version) || !Array.isArray(body.files) || !body.files.length) throw new Error('badManifest');
      /* 新版可能多了这一版还不认得的档案：跳过它（不能因此整批拒绝，否则旧版永远更新不了）；路径危险（../、data/）或格式不对才整批拒绝 */
      const safe = (p) => typeof p === 'string' && !/^[\\/]|\\|(^|\/)\.\.?(\/|$)|^data\//.test(p);
      for (const f of body.files) if (!safe(f.path) || !/^[0-9a-f]{64}$/.test(f.sha256) || !(f.size >= 0 && f.size < 60e6)) throw new Error('badFile ' + f.path);
      body.files = body.files.filter((f) => allowed(f.path));
      manifest = body; U.latest = body.version; U.notes = body.notes || null; U.error = ''; U.commit = /^[0-9a-f]{40}$/.test(body.commit || '') ? body.commit : '';
    } catch (e) { U.error = safeErr(e); }
    U.checkedAt = Date.now(); return status();
  }
  /* 这个版本之前装上后打不开、被自动退回 → 不再重装，等作者发更新的版本 */
  const bad = () => { try { return JSON.parse(readFileSync(join(DATA, '.update', 'bad.json'), 'utf8')).version; } catch { return ''; } };
  const status = () => ({ current: version, latest: U.latest, available: !!U.latest && vcmp(U.latest, version) > 0 && U.latest !== bad(), skipped: U.latest && U.latest === bad() ? U.latest : '', curCommit: U.latest && vcmp(U.latest, version) === 0 ? U.commit : '', /* 正在用的这一版的提交码（官方清单的版本＝现在这一版才知道） */ notes: U.notes, checkedAt: U.checkedAt, error: U.error, applying: U.applying, applied: U.applied, repo: REPO });
  async function apply() {
    if (U.applying) throw new Error('busy');
    if (U.applied) throw new Error('pendingRestart'); /* 已经换好、等重开：不要再套用一次（会把退回清单盖成空的） */
    if (!manifest || vcmp(manifest.version, version) <= 0 || manifest.version === bad()) throw new Error('latest');
    U.applying = true;
    const stage = join(DATA, '.update', manifest.version), bak = join(DATA, '.update', 'backup-' + version);
    try {
      rmSync(stage, { recursive: true, force: true }); mkdirSync(stage, { recursive: true }); const todo = [];
      for (const f of manifest.files) {
        const dst = resolve(ROOT, f.path);
        if (!allowed(f.path) || !dst.startsWith(ROOT + sep) || dst === DATA || dst.startsWith(DATA + sep)) throw new Error('badPath ' + f.path);
        let same = false; try { same = sha(readFileSync(dst)) === f.sha256; } catch { /* 新文件 */ }
        if (same) continue;
        const buf = await get(`${base}/${U.commit || 'main'}/${f.path.split('/').map(encodeURIComponent).join('/')}`, 180_000);
        if (buf.length !== f.size || sha(buf) !== f.sha256) throw new Error('badHash ' + f.path);
        const tmp = join(stage, String(todo.length)); writeFileSync(tmp, buf); todo.push({ f, dst, tmp });
      }
      for (const t of todo) if (existsSync(t.dst)) { const b = join(bak, t.f.path); mkdirSync(dirname(b), { recursive: true }); copyFileSync(t.dst, b); }
      /* 先把「退回用的纪录」写好并确实存进硬碟，再开始换档：换到一半断电，守护程式也知道要怎么退回 */
      { const pf = join(DATA, '.update', 'pending.json'); const fd = openSync(pf, 'w'); try { writeSync(fd, JSON.stringify({ from: version, to: manifest.version, backup: bak, files: todo.map((t) => t.f.path), at: Date.now() })); fsyncSync(fd); } finally { closeSync(fd); } }
      const done = [];
      try { for (const t of todo) { mkdirSync(dirname(t.dst), { recursive: true }); try { renameSync(t.tmp, t.dst); } catch { copyFileSync(t.tmp, t.dst); } done.push(t); } }
      catch (e) { rmSync(join(DATA, '.update', 'pending.json'), { force: true }); for (const t of done) { const b = join(bak, t.f.path); try { if (existsSync(b)) copyFileSync(b, t.dst); else rmSync(t.dst, { force: true }); } catch {} } throw new Error('writeFail ' + safeErr(e)); }
      rmSync(stage, { recursive: true, force: true });
      U.applied = manifest.version; log(`⬆ v${version} → v${manifest.version}（${todo.length} files）`);
      return { version: manifest.version, files: todo.length };
    } finally { U.applying = false; }
  }
  return { check, apply, status };
}

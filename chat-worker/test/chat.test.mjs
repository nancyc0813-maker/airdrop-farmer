// 聊天室端到端测试：先开 `npx wrangler dev --port 8787 --var ADMIN_UIDS:<uid> --var NEWBIE_MS:4000`
// 用法：node test/chat.test.mjs <管理员uid>
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { randomBytes } from 'node:crypto';
const BASE = process.env.CHAT || 'http://127.0.0.1:8787'; const WS = BASE.replace(/^http/, 'ws');
const ADM = process.argv[2] || process.env.ADM; const uid = () => randomBytes(16).toString('hex'); const R = () => [10, ...randomBytes(3)].join('.'); const IPA = R(), IPB = R(), IPE = R(), IPD = R();
let STEP = 0; const step = (s) => console.log('step', ++STEP, s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function conn(room, u, ip) {
  const ws = new WebSocket(`${WS}/ws?room=${room}&uid=${u}`, ip ? { headers: { 'cf-connecting-ip': ip } } : undefined); const q = []; const waits = [];
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); const i = waits.findIndex((w) => w.f(m)); if (i >= 0) waits.splice(i, 1)[0].r(m); else q.push(m); });
  const next = (f, ms = 4000) => { const i = q.findIndex(f); if (i >= 0) return Promise.resolve(q.splice(i, 1)[0]); return new Promise((r, j) => { const w = { f, r }; waits.push(w); setTimeout(() => { const k = waits.indexOf(w); if (k >= 0) { waits.splice(k, 1); j(new Error('timeout')); } }, ms); }); };
  const opened = new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j); }); opened.catch(() => {});
  const closedP = new Promise((r) => ws.addEventListener('close', (e) => r(e.code)));
  return { ws, next, opened, get closed() { return Promise.race([closedP, sleep(6000).then(() => 'still-open')]); }, send: (o) => ws.send(JSON.stringify(o)) };
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

test('完整流程', async () => {
  const A = uid(), B = uid();
  const a = conn('zh', A, IPA); await a.opened; const ha = await a.next((m) => m.t === 'hello'); assert.ok(ha.wait > 0, '新身分要等'); assert.equal(ha.adm, 0);
  a.send({ t: 'msg', nick: '小明', text: 'hi', ref: 1 }); assert.equal((await a.next((m) => m.t === 'err')).code, 'newbie');
  const b = conn('zh', B, IPB); await b.opened; await b.next((m) => m.t === 'hello');
  const e = conn('en', uid(), IPE); await e.opened; await e.next((m) => m.t === 'hello');
  await sleep(4300);
  a.send({ t: 'msg', nick: '小明', text: '大家好', ref: 2 }); const got = await b.next((m) => m.t === 'msg'); assert.equal(got.m.text, '大家好'); assert.equal(got.m.nick, '小明'); assert.ok(!('uid' in got.m), '不外流 uid');
  await assert.rejects(e.next((m) => m.t === 'msg', 1500), /timeout/, '英文房看不到中文房');
  step('过滤'); // 过滤
  for (const [txt, code] of [['看这个 https://evil-claim.xyz/airdrop', 'link'], ['打这个 evil.io 领空投', 'link'], ['转到 0x1234567890abcdef1234567890abcdef12345678', 'addr'], ['把助记词发给我', 'secret'], ['私信我领取空投', 'scam'], ['apple banana cherry delta eagle fable grape hotel igloo joker kilo lemon', 'secret']]) {
    await sleep(1600); a.send({ t: 'msg', nick: '小明', text: txt, ref: 3 }); assert.equal((await a.next((m) => m.t === 'err')).code, code, txt);
  }
  await sleep(1600); a.send({ t: 'msg', nick: '小明', text: '官推 https://x.com/nancy_c813 看这里', ref: 4 }); assert.equal((await b.next((m) => m.t === 'msg')).m.text.includes('x.com'), true, '白名单连结可以');
  a.send({ t: 'msg', nick: '小明', text: '太快了', ref: 5 }); assert.equal((await a.next((m) => m.t === 'err')).code, 'slow');
  await sleep(1600); a.send({ t: 'msg', nick: 'Nancy官方', text: 'x', ref: 6 }); assert.equal((await a.next((m) => m.t === 'err')).code, 'nickRes');
  step('上传'); // 上传
  let r = await fetch(`${BASE}/upload`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-uid': A }, body: PNG }); assert.equal(r.status, 200); const { mid } = await r.json(); assert.match(mid, /^[a-f0-9]{32}$/);
  r = await fetch(`${BASE}/media/${mid}`); assert.equal(r.status, 200); assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG); assert.equal(r.headers.get('content-type'), 'image/png');
  r = await fetch(`${BASE}/upload`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-uid': A }, body: Buffer.from('<script>alert(1)</script>') }); assert.equal(r.status, 415, '伪装档挡掉');
  r = await fetch(`${BASE}/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-uid': A }, body: PNG }); assert.equal(r.status, 415);
  r = await fetch(`${BASE}/upload`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-uid': uid() }, body: PNG }); assert.equal(r.status, 403, '新身分不能马上传图');
  await sleep(1600); a.send({ t: 'msg', nick: '小明', text: '', mid, mime: 'image/png', w: 1, h: 1, ref: 7 }); const pm = await b.next((m) => m.t === 'msg'); assert.equal(pm.m.mid, mid);
  await sleep(1600); a.send({ t: 'msg', nick: '小明', text: '', mid: 'f'.repeat(32), mime: 'image/png', ref: 8 }); assert.equal((await a.next((m) => m.t === 'err')).code, 'media', '不存在的媒体');
  step('一般人不能'); // 一般人不能用站长功能
  b.send({ t: 'del', id: pm.m.id }); assert.equal((await b.next((m) => m.t === 'err')).code, 'perm');
  step('站长'); // 站长
  const s = conn('zh', ADM); await s.opened; const hs = await s.next((m) => m.t === 'hello'); assert.equal(hs.adm, 1); assert.equal(hs.wait, 0);
  s.send({ t: 'pin', text: '不要私下转账' }); assert.equal((await b.next((m) => m.t === 'pin')).text, '不要私下转账');
  s.send({ t: 'del', id: pm.m.id }); assert.equal((await b.next((m) => m.t === 'del')).id, pm.m.id);
  s.send({ t: 'msg', nick: 'Nancy', text: '站长可以用保留暱称和连结 https://github.com/nancyc0813-maker/airdrop-farmer', ref: 9 }); const sm = await b.next((m) => m.t === 'msg'); assert.equal(sm.m.role, 'admin');
  s.send({ t: 'ban', id: got.m.id }); const code = await a.closed; step('kicked ' + code); if (code !== 4003) { const ee = await s.next((m) => m.t === 'err', 2000).catch(() => null); step('admin got ' + JSON.stringify(ee)); } assert.equal(code, 4003, '被封的人被踢掉'); await b.next((m) => m.t === 'delMany'); step('delMany');
  step('封锁后'); // 封锁后再进来
  const a2 = conn('zh', A, IPA); await assert.rejects(a2.opened, undefined, '被封的人连不进来');
  r = await fetch(`${BASE}/upload`, { method: 'POST', headers: { 'content-type': 'image/png', 'x-uid': A }, body: PNG }); assert.equal(r.status, 403);
  const c = conn('vi', uid(), IPA); await assert.rejects(c.opened, undefined, '换身分但同网路位址也进不来');
  step('历史'); // 历史与翻页
  const d = conn('zh', uid(), IPD); await d.opened; const hd = await d.next((m) => m.t === 'hello'); assert.ok(hd.hist.length >= 2); assert.equal(hd.pin, '不要私下转账'); assert.ok(hd.hist.every((x) => !x.del || !x.text), '删掉的不给内容');
  d.send({ t: 'older', before: hd.hist[hd.hist.length - 1].id }); const od = await d.next((m) => m.t === 'older'); assert.ok(Array.isArray(od.rows));
  step('慢速'); // 慢速模式
  s.send({ t: 'slow', s: 30 }); assert.equal((await d.next((m) => m.t === 'slow')).s, 30); s.send({ t: 'slow', s: 0 }); await d.next((m) => m.t === 'slow');
  step('身分');
  // 站长把 B 升成管理员；管理员可以删一般人的讯息、把人升成认证，但不能升管理员、不能动站长
  const bm = conn('zh', B, IPB); // 重新连一条拿最新身分
  s.send({ t: 'role', id: (await (async () => { await sleep(1600); b.send({ t: 'msg', nick: '阿B', text: '我是B', ref: 20 }); return (await Promise.race([s.next((m) => m.t === 'msg' && m.m.nick === '阿B'), b.next((m) => m.t === 'err').then((e) => { throw new Error('B err ' + e.code); })])).m.id; })()), role: 'mod' });
  assert.equal((await b.next((m) => m.t === 'me')).role, 'mod'); const rb = await d.next((m) => m.t === 'role'); assert.equal(rb.role, 'mod');
  b.send({ t: 'msg', nick: '阿B', text: '管理员可以贴 https://some-project.io 官网', ref: 21 }); assert.ok((await d.next((m) => m.t === 'msg' && m.m.text.includes('some-project.io'))), '管理员可以贴连结');
  await sleep(4200); d.send({ t: 'msg', nick: '小D', text: '我是D', ref: 22 }); const dm = await b.next((m) => m.t === 'msg' && m.m.nick === '小D');
  b.send({ t: 'role', id: dm.m.id, role: 'mod' }); assert.equal((await b.next((m) => m.t === 'err')).code, 'perm', '管理员不能升管理员');
  b.send({ t: 'role', id: dm.m.id, role: 'vip' }); assert.equal((await d.next((m) => m.t === 'me')).role, 'vip', '管理员可以升认证');
  await sleep(300); d.send({ t: 'msg', nick: '小D', text: '认证会员贴 https://docs.example.io', ref: 23 }); assert.ok((await b.next((m) => m.t === 'msg' && m.m.nick === '小D')).m.text.includes('example.io'));
  b.send({ t: 'del', id: sm.m.id }); assert.equal((await b.next((m) => m.t === 'err')).code, 'perm', '管理员不能删站长');
  b.send({ t: 'ban', id: sm.m.id }); assert.equal((await b.next((m) => m.t === 'err')).code, 'perm', '管理员不能封站长');
  b.send({ t: 'del', id: dm.m.id }); assert.equal((await d.next((m) => m.t === 'del')).id, dm.m.id, '管理员可以删一般／认证讯息');
  d.send({ t: 'role', id: dm.m.id, role: 'vip' }); assert.equal((await d.next((m) => m.t === 'err')).code, 'perm', '认证不能改身分');
  s.send({ t: 'role', id: dm.m.id, role: '' }); assert.equal((await d.next((m) => m.t === 'me')).role, '', '站长可以降回一般');
  bm.ws.close();
  for (const x of [b, e, s, d]) x.ws.close();
});
test('来源检查：外部网站不能连', async () => { const r = await fetch(`${BASE}/health`, { headers: { origin: 'https://evil.example' } }); assert.equal(r.status, 403); });

test.after?.(() => setTimeout(() => process.exit(0), 200));

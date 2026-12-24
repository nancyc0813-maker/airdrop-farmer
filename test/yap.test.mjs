import test from 'node:test'; import assert from 'node:assert/strict';
import { normPost, normCamp, cpFromBn, addPost, dueSoon } from '../lib/yap.mjs';

test('推文连结格式', () => {
  assert.equal(normPost('https://twitter.com/nancy_c813/status/1234567890123?s=20').url, 'https://x.com/nancy_c813/status/1234567890123');
  assert.equal(normPost('https://x.com/a_b/status/99999').id, 'x:99999');
  assert.equal(normPost('https://www.binance.com/zh-TC/square/post/35995337758145').url, 'https://www.binance.com/square/post/35995337758145');
  for (const bad of ['', 'x.com/a/status/1', 'https://x.com/a', 'https://evil.com/x.com/a/status/123456', 'javascript:alert(1)', 'https://x.com/a/status/123456"><script>']) assert.equal(normPost(bad), null, bad);
});
test('活动资料检查', () => {
  assert.equal(normCamp({ name: 'A', url: 'https://kaito.ai' }).err, 'name');
  assert.equal(normCamp({ name: 'Bagel', url: 'http://kaito.ai' }).err, 'url');
  assert.equal(normCamp({ name: 'Bagel', url: 'https://kaito.ai', ends: '2026-13-40' }).err, 'ends');
  const c = normCamp({ name: '<b>Bagel</b>', plat: 'kaito', url: 'https://kaito.ai/studio', ends: '2026-12-30', max: 999 }).camp;
  assert.equal(c.name, 'bBagel/b'); assert.equal(c.max, 50); assert.equal(c.plat, 'kaito');
  assert.equal(normCamp({ name: 'X', plat: 'evil', url: 'https://a.b' }).err, 'name');
  assert.equal(normCamp({ name: 'Xy', plat: 'evil', url: 'https://a.b' }).camp.plat, 'other');
});
test('CreatorPad 公告', () => {
  const now = Date.parse('2026-12-24T00:00:00Z');
  const L = cpFromBn([{ id: 1, kind: 'creatorpad', title: 'Grab a Share of 2,000,000 FOGO Token Voucher Rewards on CreatorPad!', link: 'https://www.binance.com/en/support/announcement/detail/abc?utm_source=x', at: now - 5 * 864e5 }, { id: 2, kind: 'creatorpad', title: 'old', at: now - 40 * 864e5 }, { id: 3, kind: 'booster', title: 'x', at: now }], now);
  assert.equal(L.length, 1); assert.equal(L[0].reward, '2,000,000 FOGO'); assert.equal(L[0].url, 'https://www.binance.com/en/support/announcement/detail/abc'); assert.equal(L[0].plat, 'creatorpad');
});
test('加推文：重复、上限、平台', () => {
  const st = { posts: {} }; const k = { id: 'u:1', plat: 'kaito', max: 2 }; const cp = { id: 'cp:1', plat: 'creatorpad', max: 0 };
  assert.equal(addPost(st, k, 'https://x.com/a/status/111111').ok, 1);
  assert.equal(addPost(st, k, 'https://twitter.com/a/status/111111?s=1').err, 'dup');
  assert.equal(addPost(st, k, 'https://www.binance.com/square/post/123456').err, 'needX');
  assert.equal(addPost(st, cp, 'https://x.com/a/status/222222').err, 'needSq');
  assert.equal(addPost(st, k, 'https://x.com/a/status/222222').ok, 1);
  assert.equal(addPost(st, k, 'https://x.com/a/status/333333').err, 'full');
  const o = { id: 'u:2', plat: 'other', max: 0 }; assert.equal(addPost(st, o, 'https://x.com/a/status/111111').warn, 'dupOther');
  assert.equal(addPost(st, null, 'https://x.com/a/status/1').err, 'nf');
});
test('快截止提醒', () => {
  const dl = (e) => ({ '2026-12-25': 1, '2026-12-20': -4, '2027-01-30': 37 }[e]);
  const posts = { a: [{ sub: 0 }, { sub: 1 }], b: [{ sub: 0 }], c: [{ sub: 1 }] };
  const r = dueSoon([{ id: 'a', ends: '2026-12-25' }, { id: 'b', ends: '2026-12-20' }, { id: 'c', ends: '2026-12-25' }, { id: 'd', ends: '' }], posts, dl, 2);
  assert.deepEqual(r.map((x) => [x.c.id, x.n]), [['a', 1]]);
});
test('审查补测：不存在的日期、x.com/i 连结', () => {
  assert.equal(normCamp({ name: 'Bagel', url: 'https://kaito.ai', ends: '2026-02-31' }).err, 'ends');
  assert.equal(normCamp({ name: 'Bagel', url: 'https://kaito.ai', ends: '2028-02-29' }).camp.ends, '2028-02-29');
  const p = normPost('https://x.com/i/status/1880000000000000009'); assert.equal(p.who, ''); assert.equal(p.url, 'https://x.com/i/status/1880000000000000009');
});
test('截止日格式', async () => { const { okDay } = await import('../lib/yap.mjs'); assert.ok(okDay('2026-12-31')); for (const d of ['', '2026-02-31', '26-1-1', 'x']) assert.ok(!okDay(d), d); });

// 撸毛助手「回报问题」收件站（Cloudflare Worker）
// 只做一件事：收下用户在撸毛助手里按「送出回报」的内容，放进收件箱，
// 由作者电脑上的 Telegram 机器人定时取走、私讯作者。
// - 没有按「送出」就不会有任何东西送到这里；工具送出前会把要送的内容完整显示给用户看
// - 送来的内容：用户写的说明、工具版本、作业系统、资料来源状态、最近 25 行运行纪录（工具端已遮掉金钥、钱包地址、电脑使用者名称）
// - IP 只用来限制送出频率（每个 IP 每小时最多 5 则），一小时后自动消失，不会存起来，也不会转给作者
// - 这里再遮一次敏感资料，以防万一
const PER_IP_HOUR = 5;
const PER_DAY = 100;

const scrub = (s) => String(s ?? '')
  .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, 'JWT…')
  .replace(/0x[0-9a-fA-F]{64}\b/g, '0x…')
  .replace(/\b[0-9a-fA-F]{64}\b/g, '…')
  .replace(/\b\d{6,12}:[A-Za-z0-9_-]{30,50}\b/g, 'BOT…')
  .replace(/0x([0-9a-fA-F]{4})[0-9a-fA-F]{32}([0-9a-fA-F]{4})\b/g, '0x$1…$2')
  .replace(/\/v\d\/[0-9a-fA-F]{32,}\b/g, '/v*/***')
  .replace(/[A-Za-z]:\\Users\\[^\\\s"]+/gi, '~')
  .replace(/\/(Users|home)\/[^/\s"]+/g, '/$1/***');

async function bump(key, ttl) {
  const cache = caches.default;
  const req = new Request('https://ratelimit.local/' + encodeURIComponent(key));
  const hit = await cache.match(req);
  const n = hit ? Number(await hit.text()) || 0 : 0;
  await cache.put(req, new Response(String(n + 1), { headers: { 'cache-control': `max-age=${ttl}` } }));
  return n + 1;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET') return new Response('撸毛助手 report relay OK — only accepts problem reports a user chooses to send from the app.');
    if (request.method !== 'POST' || url.pathname !== '/report') return new Response('not found', { status: 404 });
    const raw = await request.text();
    if (raw.length > 12000) return Response.json({ ok: false, error: 'too large' }, { status: 413 });
    let b;
    try { b = JSON.parse(raw); } catch { return Response.json({ ok: false, error: 'bad json' }, { status: 400 }); }
    if (!b || b.app !== 'Lumao') return Response.json({ ok: false, error: 'bad app' }, { status: 400 });

    const ip = request.headers.get('cf-connecting-ip') || 'x';
    const hour = Math.floor(Date.now() / 3600e3), day = Math.floor(Date.now() / 86400e3);
    if (await bump(`lumao:ip:${ip}:${hour}`, 3700) > PER_IP_HOUR) return Response.json({ ok: false, error: '回报太频繁，请一小时后再试' }, { status: 429 });
    if (await bump(`day:lumao:${day}`, 90000) > PER_DAY) return Response.json({ ok: false, error: '今天的回报已达上限，请明天再试' }, { status: 429 });

    const lines = [
      '🛠 撸毛助手 错误回报',
      `版本 ${scrub(b.version)} · ${scrub(b.os)} · 语言 ${scrub(b.lang)}`,
      b.note ? `用户说明：${scrub(b.note).slice(0, 600)}` : '',
      `资料来源：${scrub(b.status).slice(0, 600)}`,
      ...(Array.isArray(b.logs) && b.logs.length ? ['最近记录：', ...b.logs.slice(-25).map((x) => scrub(x).slice(0, 220))] : []),
    ].filter(Boolean);
    const text = lines.join('\n').slice(0, 3900);
    let q = [];
    try { q = JSON.parse((await env.REPORTS.get('queue')) || '[]'); } catch { q = []; }
    if (q.length >= 20) return Response.json({ ok: false, error: '回报太多，请稍后再试' }, { status: 429 });
    q.push({ t: Date.now(), text });
    await env.REPORTS.put('queue', JSON.stringify(q), { expirationTtl: 7 * 86400 });
    return Response.json({ ok: true });
  },
};

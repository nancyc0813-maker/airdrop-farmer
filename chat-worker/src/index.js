// 撸毛聊天室：一个公开聊天室，文字＋图片＋短影片。
// 设计重点：不碰钱包、不收私钥；挡连结／地址／助记词等常见诈骗；限速；站长可删讯息、封人、置顶公告。
import { DurableObject } from 'cloudflare:workers';

const LIM = {
  textMax: 800, nickMin: 2, nickMax: 16, history: 80, keep: 3000,
  imgMax: 3 * 1024 * 1024, vidMax: 25 * 1024 * 1024, chunk: 1536 * 1024,
  perMinMsg: 12, gapMs: 1500, perHourUp: 20, mediaDays: 30, mediaCapBytes: 4 * 1024 ** 3, newbieMs: 0, ipBanDays: 7,
};
const TYPES = { 'image/jpeg': 'img', 'image/png': 'img', 'image/webp': 'img', 'image/gif': 'img', 'video/mp4': 'vid', 'video/webm': 'vid' };
const SHARDS = 16;
const okOrigin = (o) => !o || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o);
const cors = (o) => ({ 'access-control-allow-origin': okOrigin(o) && o ? o : 'http://127.0.0.1:17880', 'access-control-allow-headers': 'content-type,x-uid', 'access-control-allow-methods': 'GET,POST,OPTIONS', vary: 'origin' });
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const UID = /^[a-f0-9]{32}$/; const MID = /^[a-f0-9]{32}$/;
const hash8 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('lumao:' + s)))].slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join('');

/* ---------- 防诈骗过滤：挡掉就回原因，讯息不会送出 ---------- */
const ALLOW = /^(?:[a-z0-9-]+\.)*(?:x\.com|twitter\.com|binance\.com|okx\.com|bitget\.com|github\.com|t\.me\/nancy_c813)$/i;
export function screen(text) {
  const s = String(text || '');
  if (/(?:助记词|助記詞|私钥|私鑰|seed\s*phrase|private\s*key|mnemonic|恢复短语)/i.test(s) && /(?:发|發|给|給|填|贴|貼|输入|輸入|send|share|enter|paste|dm|私信|私讯|私訊)/i.test(s)) return 'secret';
  if (/(?:\b0x[a-fA-F0-9]{38,}\b|\b[1-9A-HJ-NP-Za-km-z]{32,44}\b|\b(?:bc1|tb1)[a-z0-9]{20,}\b|\bT[1-9A-HJ-NP-Za-km-z]{33}\b)/.test(s)) return 'addr';
  if (/(?:\b[a-z]{3,8}\b[\s,]+){11,}\b[a-z]{3,8}\b/i.test(s)) return 'secret';
  const urls = s.match(/(?:https?:\/\/|www\.)[^\s<>"']+|\b[a-z0-9-]{2,}\.(?:com|io|xyz|app|net|org|gg|me|co|fi|finance|exchange|link|top|vip|cc|site|online|pro|ai|so|to|ly|bio|club)\b(?:\/[^\s<>"']*)?/gi) || [];
  for (const u of urls) { const host = u.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[\/?#]/)[0]; const path = u.replace(/^https?:\/\//i, '').replace(/^www\./i, ''); if (!ALLOW.test(host) && !ALLOW.test(path.split('/').slice(0, 2).join('/'))) return 'link'; }
  if (/(?:私信我|私讯我|私訊我|加我(?:微信|vx|tg|电报)|dm\s*me|客服|官方客服|support\s*team|领取空投请|claim\s*your\s*airdrop|免费送|保证收益|稳赚|穩賺)/i.test(s)) return 'scam';
  return '';
}
const cleanNick = (n) => String(n || '').normalize('NFKC').replace(/[\u0000-\u001f\u007f<>]|\p{Cf}/gu, '').trim().slice(0, LIM.nickMax); /* 全形、零宽字元这类变体先还原，冒充「Nancy／管理员」才挡得住 */
const skel = (n) => n.toLowerCase().replace(/[аạà@4]/g, 'a').replace(/[сϲ]/g, 'c').replace(/[её3]/g, 'e').replace(/[оο0]/g, 'o').replace(/[рρ]/g, 'p').replace(/[у]/g, 'y').replace(/[ѕ5$]/g, 's').replace(/[іı1!|]/g, 'i').replace(/[ոп]/g, 'n').replace(/[т]/g, 't').replace(/[м]/g, 'm'); /* 常见的西里尔／希腊同形字母 */

const ROOMS = ['zh', 'en', 'vi', 'ko', 'ja'];
const mediaStub = (env, mid) => env.MEDIA.get(env.MEDIA.idFromName('s' + (parseInt(mid.slice(0, 2), 16) % SHARDS)));
const withCors = (r, o) => { const h = new Headers(r.headers); for (const [k, v] of Object.entries(cors(o))) h.set(k, v); return new Response(r.body, { status: r.status, headers: h, webSocket: r.webSocket }); };

export default {
  async fetch(req, env) {
    const u = new URL(req.url); const o = req.headers.get('origin') || '';
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(o) });
    if (!okOrigin(o)) return J({ err: 'origin' }, 403);
    if (u.pathname === '/health') return J({ ok: true, rooms: ROOMS }, 200, cors(o));
    if (u.pathname === '/ws') { if (req.headers.get('upgrade') !== 'websocket') return J({ err: 'ws' }, 426); const rm = ROOMS.includes(u.searchParams.get('room')) ? u.searchParams.get('room') : 'zh'; return env.ROOM.get(env.ROOM.idFromName('room:' + rm)).fetch(req); }
    if (u.pathname === '/upload' && req.method === 'POST') return withCors(await env.MOD.get(env.MOD.idFromName('mod')).fetch(req), o);
    const m = u.pathname.match(/^\/media\/([a-f0-9]{32})$/);
    if (m && req.method === 'GET') return withCors(await mediaStub(env, m[1]).fetch(new Request('https://m/get/' + m[1])), o);
    return J({ err: 'nf' }, 404, cors(o));
  },
};

/* ---------- 管理中心（全域一个）：封锁名单（装置＋网路位址）、新身分第一次出现时间、媒体档清单与自动清理 ---------- */
export class Mod extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.env = env; this.sql = ctx.storage.sql; this.rate = new Map(); if (env.NEWBIE_MS != null && env.NEWBIE_MS !== '') LIM.newbieMs = +env.NEWBIE_MS;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec('CREATE TABLE IF NOT EXISTS bans (k TEXT PRIMARY KEY, ts INTEGER)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS users (uid TEXT PRIMARY KEY, first INTEGER)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS roles (uid TEXT PRIMARY KEY, role TEXT, ts INTEGER)');
      this.sql.exec('CREATE TABLE IF NOT EXISTS media (mid TEXT PRIMARY KEY, ts INTEGER, size INTEGER, uid TEXT)');
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 3600e3);
    });
  }
  // 站长只存 uid 的 SHA-256（公开仓库里看到也冒充不了）；本机测试可用 ADMIN_UIDS 明文
  async isAdm(uid) { if (!UID.test(uid)) return false; if (String(this.env.ADMIN_UIDS || '').split(',').map((x) => x.trim()).includes(uid)) return true; const hs = String(this.env.ADMIN_HASHES || '').toLowerCase().split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f]{64}$/.test(x)); if (!hs.length) return false; const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid)); const h = [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''); return hs.includes(h); }
  isBanned(uid, ip) { const n = Date.now(); const u = [...this.sql.exec('SELECT 1 FROM bans WHERE k=?', 'u:' + uid)].length > 0; const i = ip ? [...this.sql.exec('SELECT ts FROM bans WHERE k=?', 'i:' + ip)][0] : null; return u || !!(i && n - i.ts < LIM.ipBanDays * 86400e3); }
  /* 进房时呼叫：回传是否封锁、是否站长、这个身分第一次出现的时间（新身分要先等一下才能发言） */
  async check(uid, ip) { if (!UID.test(uid)) return { banned: true }; this.sql.exec('INSERT OR IGNORE INTO users(uid,first) VALUES(?,?)', uid, Date.now()); const first = [...this.sql.exec('SELECT first FROM users WHERE uid=?', uid)][0].first; const role = await this.roleOf(uid); const adm = role === 'admin'; return { banned: !adm && role !== 'mod' && this.isBanned(uid, ip), adm, role, first }; }
  /* 身分：站长（设定档里的 uid）＞ 管理员 ＞ 认证 ＞ 一般 */
  async roleOf(uid) { if (await this.isAdm(uid)) return 'admin'; const r = [...this.sql.exec('SELECT role FROM roles WHERE uid=?', uid)][0]; return r && ['mod', 'vip'].includes(r.role) ? r.role : ''; }
  async setRole(uid, role) { if (!UID.test(uid) || (await this.isAdm(uid))) return false; if (['mod', 'vip'].includes(role)) this.sql.exec('INSERT OR REPLACE INTO roles(uid,role,ts) VALUES(?,?,?)', uid, role, Date.now()); else this.sql.exec('DELETE FROM roles WHERE uid=?', uid); return true; }
  async ban(uid, ip) { if ((await this.roleOf(uid)) === 'admin') return false; this.sql.exec('DELETE FROM roles WHERE uid=?', uid); const n = Date.now(); this.sql.exec('INSERT OR REPLACE INTO bans(k,ts) VALUES(?,?)', 'u:' + uid, n); if (ip) this.sql.exec('INSERT OR REPLACE INTO bans(k,ts) VALUES(?,?)', 'i:' + ip, n); return true; }
  limit(key, perMin, gap) { const n = Date.now(); const r = this.rate.get(key) || { last: 0, win: n, c: 0 }; if (n - r.win > 3600e3) { r.win = n; r.c = 0; } if (n - r.last < gap || r.c >= perMin) { this.rate.set(key, r); return false; } r.last = n; r.c++; this.rate.set(key, r); return true; }
  async fetch(req) { /* 上传 */
    const uid = req.headers.get('x-uid') || ''; const ip = req.headers.get('cf-connecting-ip') ? await hash8(req.headers.get('cf-connecting-ip')) : '';
    const c = await this.check(uid, ip); if (c.banned) return J({ err: 'banned' }, 403);
    if (!c.role && Date.now() - c.first < LIM.newbieMs) return J({ err: 'newbie', wait: Math.ceil((LIM.newbieMs - (Date.now() - c.first)) / 60e3) }, 403);
    const mime = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(); const kind = TYPES[mime]; if (!kind) return J({ err: 'type' }, 415);
    const len = +req.headers.get('content-length') || 0; const max = kind === 'img' ? LIM.imgMax : LIM.vidMax; if (!len || len > max) return J({ err: 'size', max }, 413);
    const buf = new Uint8Array(await req.arrayBuffer()); if (buf.length !== len || buf.length > max) return J({ err: 'size', max }, 413);
    if (!sniff(buf, mime)) return J({ err: 'type' }, 415);
    if (!c.role && (!this.limit('up' + uid, LIM.perHourUp, 3000) || (ip && !this.limit('ip' + ip, LIM.perHourUp * 2, 1000)))) return J({ err: 'slow' }, 429);
    const mid = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const r = await mediaStub(this.env, mid).fetch(new Request('https://m/put/' + mid, { method: 'POST', headers: { 'content-type': mime }, body: buf }));
    if (!r.ok) return J({ err: 'store' }, 507);
    this.sql.exec('INSERT INTO media(mid,ts,size,uid) VALUES(?,?,?,?)', mid, Date.now(), buf.length, uid);
    return J({ mid, mime });
  }
  hasMedia(mid) { return MID.test(mid) && [...this.sql.exec('SELECT 1 FROM media WHERE mid=?', mid)].length > 0; }
  async alarm() {
    try {
      const old = Date.now() - LIM.mediaDays * 86400e3; const gone = [...this.sql.exec('SELECT mid FROM media WHERE ts<?', old)].map((r) => r.mid);
      let tot = [...this.sql.exec('SELECT COALESCE(SUM(size),0) AS s FROM media WHERE ts>=?', old)][0].s;
      for (const r of this.sql.exec('SELECT mid,size FROM media WHERE ts>=? ORDER BY ts ASC', old)) { if (tot <= LIM.mediaCapBytes) break; gone.push(r.mid); tot -= r.size; }
      for (const mid of gone) { this.sql.exec('DELETE FROM media WHERE mid=?', mid); try { await mediaStub(this.env, mid).fetch(new Request('https://m/del/' + mid, { method: 'POST' })); } catch {} }
      this.sql.exec('DELETE FROM bans WHERE k LIKE ? AND ts<?', 'i:%', Date.now() - LIM.ipBanDays * 86400e3);
    } finally { await this.ctx.storage.setAlarm(Date.now() + 3 * 3600e3); }
  }
}

/* ---------- 一个语言一间聊天室（Durable Object），用 WebSocket 休眠省额度 ---------- */
export class ChatRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.env = env; this.sql = ctx.storage.sql; this.rate = new Map(); this.mod = env.MOD.get(env.MOD.idFromName('mod')); if (env.NEWBIE_MS != null && env.NEWBIE_MS !== '') LIM.newbieMs = +env.NEWBIE_MS;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, uid TEXT, ip TEXT, who TEXT, nick TEXT, text TEXT, mid TEXT, mtype TEXT, mime TEXT, w INTEGER, h INTEGER, del INTEGER DEFAULT 0, role TEXT)`);
      this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
      if (!(await ctx.storage.getAlarm())) await ctx.storage.setAlarm(Date.now() + 3600e3);
    });
  }
  kv(k, v) { if (v === undefined) { const r = [...this.sql.exec('SELECT v FROM kv WHERE k=?', k)][0]; return r ? r.v : null; } this.sql.exec('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v); }
  row(r, admUids) { return r.del ? { id: r.id, del: 1 } : { id: r.id, ts: r.ts, who: r.who, nick: r.nick, text: r.text, mid: r.mid || undefined, mime: r.mime || undefined, w: r.w || undefined, h: r.h || undefined, role: r.role || undefined }; }
  admUids() { return String(this.env.ADMIN_UIDS || '').split(',').map((x) => x.trim()).filter((x) => UID.test(x)); }
  online() { return this.ctx.getWebSockets().length; }
  bcast(o) { const s = JSON.stringify(o); for (const ws of this.ctx.getWebSockets()) { try { ws.send(s); } catch {} } }
  limit(key, perMin, gap) { const n = Date.now(); const r = this.rate.get(key) || { last: 0, win: n, c: 0 }; if (n - r.win > 60e3) { r.win = n; r.c = 0; } if (n - r.last < gap || r.c >= perMin) { this.rate.set(key, r); return false; } r.last = n; r.c++; this.rate.set(key, r); return true; }

  async fetch(req) {
    const u = new URL(req.url);
    const uid = u.searchParams.get('uid') || ''; if (!UID.test(uid)) return J({ err: 'uid' }, 400);
    const ip = req.headers.get('cf-connecting-ip') ? await hash8(req.headers.get('cf-connecting-ip')) : '';
    const c = await this.mod.check(uid, ip); if (c.banned) return J({ err: 'banned' }, 403);
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server); server.serializeAttachment({ uid, ip, who: await hash8(uid), role: c.role || '', first: c.first });
    const A = this.admUids(); const hist = [...this.sql.exec('SELECT * FROM msgs ORDER BY id DESC LIMIT ?', LIM.history)].reverse().map((r) => this.row(r, A));
    const wait = c.role ? 0 : Math.max(0, LIM.newbieMs - (Date.now() - c.first));
    server.send(JSON.stringify({ t: 'hello', hist, pin: this.kv('pin') || '', slow: +(this.kv('slow') || 0), online: this.online(), role: c.role || '', adm: c.adm ? 1 : 0, wait, lim: { textMax: LIM.textMax, imgMax: LIM.imgMax, vidMax: LIM.vidMax } }));
    this.bcast({ t: 'online', n: this.online() });
    return new Response(null, { status: 101, webSocket: client });
  }

  async purge(uid, ip) { const ids = [...this.sql.exec('SELECT id FROM msgs WHERE uid=? AND del=0', uid)].map((x) => x.id); if (ids.length) { this.sql.exec('UPDATE msgs SET del=1 WHERE uid=?', uid); this.bcast({ t: 'delMany', ids }); }
    for (const s of this.ctx.getWebSockets()) { const a = s.deserializeAttachment() || {}; const staffA = a.role === 'admin' || a.role === 'mod' || a.adm; if (a.uid === uid || (ip && a.ip === ip && !staffA)) { try { s.send(JSON.stringify({ t: 'err', code: 'banned' })); s.close(4003, 'banned'); } catch {} } } return ids.length; } /* 同一网路的站长／管理员不会被一起踢 */
  async webSocketMessage(ws, raw) {
    const me = ws.deserializeAttachment() || {}; let m; try { m = JSON.parse(String(raw)); } catch { return; }
    const err = (code, x = {}) => { try { ws.send(JSON.stringify({ t: 'err', code, ref: m.ref, ...x })); } catch {} };
    if (m.t === 'older') { const A = this.admUids(); const rows = [...this.sql.exec('SELECT * FROM msgs WHERE id<? ORDER BY id DESC LIMIT 50', +m.before || 0)].reverse().map((r) => this.row(r, A)); ws.send(JSON.stringify({ t: 'older', rows })); return; }
    if (m.t === 'msg') {
      if (me.role !== 'admin') { const c = await this.mod.check(me.uid, me.ip); me.role = c.role || ''; ws.serializeAttachment(me); if (c.banned) { err('banned'); try { ws.close(4003, 'banned'); } catch {} return; } const left = me.role ? 0 : LIM.newbieMs - (Date.now() - me.first); if (left > 0) return err('newbie', { wait: Math.ceil(left / 60e3) }); }
      const nick = cleanNick(m.nick); if (nick.length < LIM.nickMin) return err('nick');
      if (me.role !== 'admin' && (/(?:admin|管理员|管理員|官方|official|nancy|遇见|遇見|客服|support|moderator)/i.test(nick) || /(?:admin|offici|nancy|support|moderat)/.test(skel(nick).replace(/[^a-z]/g, '')))) return err('nickRes');
      const text = String(m.text || '').replace(/\r\n?/g, '\n'); if (text.length > LIM.textMax) return err('long');
      let mid = null, mime = null, w = null, h = null;
      if (m.mid) { mime = String(m.mime || ''); if (!TYPES[mime] || !(await this.mod.hasMedia(String(m.mid)))) return err('media'); mid = m.mid; w = Math.min(10000, Math.max(0, +m.w | 0)) || null; h = Math.min(10000, Math.max(0, +m.h | 0)) || null; }
      if (!text.trim() && !mid) return;
      if (me.role !== 'admin') { const bad = screen(text); if (bad && !((me.role === 'mod' || me.role === 'vip') && bad === 'link')) return err(bad); }
      if (!me.role) { const slow = +(this.kv('slow') || 0) * 1000; if (!this.limit('u' + me.uid, LIM.perMinMsg, Math.max(LIM.gapMs, slow)) || (me.ip && !this.limit('i' + me.ip, LIM.perMinMsg * 2, 300))) return err('slow', { s: Math.ceil(Math.max(LIM.gapMs, slow) / 1000) }); }
      this.sql.exec('INSERT INTO msgs(ts,uid,ip,who,nick,text,mid,mtype,mime,w,h,role) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', Date.now(), me.uid, me.ip || '', me.who, nick, text, mid, mid ? TYPES[mime] : null, mime, w, h, me.role || null);
      const r = [...this.sql.exec('SELECT * FROM msgs WHERE id=last_insert_rowid()')][0];
      this.bcast({ t: 'msg', m: this.row(r, this.admUids()) }); try { ws.send(JSON.stringify({ t: 'ack', ref: m.ref, id: r.id })); } catch {}
      return;
    }
    /* 站长／管理员功能（管理员不能动站长和其他管理员，也不能改身分） */
    if (me.role !== 'admin') { const c = await this.mod.check(me.uid, me.ip); me.role = c.role || ''; ws.serializeAttachment(me); if (c.banned) { err('banned'); try { ws.close(4003, 'banned'); } catch {} return; } } /* 管理动作前重新查身分：在别的房间被降级／封锁的，这里也马上失效 */
    const staff = me.role === 'admin' || me.role === 'mod'; if (!staff) return err('perm');
    const target = (id) => [...this.sql.exec('SELECT uid, ip, who FROM msgs WHERE id=?', +id || 0)][0];
    const protectedT = async (r) => { const tr = (await this.mod.check(r.uid, '')).role; return tr === 'admin' || (tr === 'mod' && me.role !== 'admin'); };
    if (m.t === 'del') { const r = target(m.id); if (r && r.uid !== me.uid && await protectedT(r)) return err('perm'); this.sql.exec('UPDATE msgs SET del=1 WHERE id=?', +m.id || 0); this.bcast({ t: 'del', id: +m.id || 0 }); return; }
    if (m.t === 'ban') { const r = target(m.id); if (!r) return err('nf'); if (await protectedT(r)) return err('perm'); if (!(await this.mod.ban(r.uid, r.ip))) return err('perm'); for (const k of ROOMS) { try { await this.env.ROOM.get(this.env.ROOM.idFromName('room:' + k)).purge(r.uid, r.ip); } catch {} } return; } /* 封锁：每个语言房间都删掉他的讯息、踢掉他的连线 */
    if (m.t === 'pin') { const p = String(m.text || '').slice(0, 300); this.kv('pin', p); this.bcast({ t: 'pin', text: p }); return; }
    if (m.t === 'role') { const r = target(m.id); if (!r) return err('nf'); const role = ['mod', 'vip'].includes(m.role) ? m.role : ''; const cur = (await this.mod.check(r.uid, '')).role; /* 站长：什么都能改；管理员：只能把一般人升成认证、或把认证降回一般 */ if (me.role !== 'admin' && (role === 'mod' || cur === 'mod' || cur === 'admin')) return err('perm'); if (!(await this.mod.setRole(r.uid, role))) return err('perm'); this.sql.exec('UPDATE msgs SET role=? WHERE uid=?', role || null, r.uid); for (const s of this.ctx.getWebSockets()) { const a = s.deserializeAttachment() || {}; if (a.uid === r.uid) { a.role = role; s.serializeAttachment(a); try { s.send(JSON.stringify({ t: 'me', role })); } catch {} } } this.bcast({ t: 'role', who: r.who, role }); return; }
    if (m.t === 'slow') { const sec = Math.max(0, Math.min(300, +m.s | 0)); this.kv('slow', String(sec)); this.bcast({ t: 'slow', s: sec }); return; }
  }
  async webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch {} this.bcast({ t: 'online', n: Math.max(0, this.online() - 1) }); }
  async webSocketError() {}
  /* 每小时：只留最近 3000 则（放在定时器做，不要每则讯息都扫表） */
  async alarm() { try { const r = [...this.sql.exec('SELECT id FROM msgs ORDER BY id DESC LIMIT 1 OFFSET ?', LIM.keep)][0]; if (r) this.sql.exec('DELETE FROM msgs WHERE id<=?', r.id); } finally { await this.ctx.storage.setAlarm(Date.now() + 3600e3); } }
}

/* 档头比对：只收真的图片／影片，不收伪装成图片的其他档案 */
function sniff(b, mime) {
  const h = (i, ...x) => x.every((v, k) => b[i + k] === v);
  if (mime === 'image/jpeg') return h(0, 0xff, 0xd8, 0xff);
  if (mime === 'image/png') return h(0, 0x89, 0x50, 0x4e, 0x47);
  if (mime === 'image/gif') return h(0, 0x47, 0x49, 0x46, 0x38);
  if (mime === 'image/webp') return h(0, 0x52, 0x49, 0x46, 0x46) && h(8, 0x57, 0x45, 0x42, 0x50);
  if (mime === 'video/mp4') return h(4, 0x66, 0x74, 0x79, 0x70);
  if (mime === 'video/webm') return h(0, 0x1a, 0x45, 0xdf, 0xa3);
  return false;
}

/* ---------- 媒体分片仓库：每个档案切成 1.5MB 一段存进 SQLite ---------- */
export class MediaStore extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.sql = ctx.storage.sql; this.sql.exec('CREATE TABLE IF NOT EXISTS f (mid TEXT, i INTEGER, mime TEXT, data BLOB, PRIMARY KEY(mid,i))'); }
  async fetch(req) {
    const u = new URL(req.url); const [, op, mid] = u.pathname.split('/');
    if (!MID.test(mid || '')) return new Response('bad', { status: 400 });
    if (op === 'put') { const mime = req.headers.get('content-type'); const b = new Uint8Array(await req.arrayBuffer()); for (let i = 0, k = 0; i < b.length; i += LIM.chunk, k++) this.sql.exec('INSERT INTO f(mid,i,mime,data) VALUES(?,?,?,?)', mid, k, mime, b.subarray(i, i + LIM.chunk)); return new Response('ok'); }
    if (op === 'del') { this.sql.exec('DELETE FROM f WHERE mid=?', mid); return new Response('ok'); }
    if (op === 'get') {
      const rows = [...this.sql.exec('SELECT i, mime, data FROM f WHERE mid=? ORDER BY i', mid)]; if (!rows.length) return new Response('gone', { status: 404 });
      const parts = rows.map((r) => new Uint8Array(r.data)); const len = parts.reduce((s, p) => s + p.length, 0); const out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
      return new Response(out, { headers: { 'content-type': rows[0].mime, 'cache-control': 'public, max-age=2592000, immutable', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'; sandbox" } });
    }
    return new Response('nf', { status: 404 });
  }
}

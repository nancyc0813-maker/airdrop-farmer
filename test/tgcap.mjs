import { appendFileSync } from 'node:fs';
const of = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u); if (s.includes('api.telegram.org')) { appendFileSync('/tmp/audit/tgcap.log', JSON.stringify({ url: s.replace(/bot([^/]+)/, 'bot<$1>'), body: o && o.body }) + '\n'); return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200, headers: { 'content-type': 'application/json' } }); } return of(u, o); };

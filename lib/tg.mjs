// Telegram：用你自己的机器人（config：机器人 token＋你的 chat id）。只发讯息，不收指令以外的东西。
export function makeTg(getCfg, log = () => {}) {
  return async function send(text) { const c = getCfg(); if (!c.tgToken || !c.tgChat) return false;
    try { const r = await fetch(`https://api.telegram.org/bot${c.tgToken}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: c.tgChat, text: String(text).slice(0, 4000), disable_web_page_preview: true }), signal: AbortSignal.timeout(20000) }); const j = await r.json(); if (!j.ok) log('tgNotSent', String(j.description || r.status).slice(0, 80)); return !!j.ok; } catch (e) { log('tgOffline', String(e?.name || 'error')); return false; } };
}

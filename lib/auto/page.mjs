// 注入网页的两段小程式：
// 1) 钱包桥（只有选「OKX AI 钱包」时才注入）：网页看到一个标准的 EVM 钱包（EIP-1193＋EIP-6963），
//    所有签名／交易请求都转给撸毛助手，经过安全规则检查后，才交给 OKX AI 钱包（私钥在 OKX 的安全环境里，网页、撸毛助手都拿不到）。
// 2) 录制器：你在专用浏览器里自己做一次，记下你点了什么、填了什么（密码栏位一律不记）。
// 网页看得到的只有 window.ethereum 和 EIP-6963 公告（跟任何钱包插件一样）：
//  · 名称／图示／rdns 是中性的通用钱包，不写工具名、不冒充任何真实钱包品牌；uuid 每个浏览器工作阶段随机产生（EIP-6963 规定的 v4）
//  · 送请求的通道（CDP binding）名字每次随机，钱包桥一启动就收进自己的闭包、从 window 删掉；回覆把手用原生 console.debug 交给 CDP，
//    网页的全域变数里找不到任何工具留下的东西
export const WALLET_INFO = { name: 'Browser Wallet', rdns: 'local.browserwallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 32 32%22%3E%3Crect width=%2232%22 height=%2232%22 rx=%227%22 fill=%22%236b7280%22/%3E%3Crect x=%226%22 y=%2210%22 width=%2220%22 height=%2214%22 rx=%223%22 fill=%22none%22 stroke=%22%23fff%22 stroke-width=%222%22/%3E%3Ccircle cx=%2221%22 cy=%2217%22 r=%221.6%22 fill=%22%23fff%22/%3E%3C/svg%3E' };
export const BRIDGE = ({ addr, chainId, uuid, bind, mark }) => `(() => {
  const B = globalThis[${JSON.stringify(bind)}]; if (typeof B !== 'function') return; try { delete globalThis[${JSON.stringify(bind)}]; } catch {}
  const dbg = console.debug; const A = ${JSON.stringify(String(addr).toLowerCase())}; let chain = ${JSON.stringify('0x' + Number(chainId).toString(16))}; let connected = false;
  const L = {}; const emit = (e, v) => (L[e] || []).slice().forEach((f) => { try { f(v); } catch {} });
  const pend = new Map(); let seq = 0;
  const ctl = { r(id, ok, v) { const p = pend.get(id); if (!p) return; pend.delete(id); if (ok) p.ok(v); else { const e = new Error(v && v.message || 'User rejected'); e.code = v && v.code || 4001; p.no(e); } }, c(c) { chain = c; emit('chainChanged', c); } };
  const ask = (method, params) => new Promise((ok, no) => { const id = ++seq; pend.set(id, { ok, no }); B(JSON.stringify({ id, method, params: params || [] })); });
  const provider = { get chainId() { return chain; }, get selectedAddress() { return connected ? A : null; },
    async request({ method, params } = {}) {
      if (method === 'eth_chainId') return chain;
      if (method === 'net_version') return String(parseInt(chain, 16));
      if (method === 'eth_accounts') return connected ? [A] : [];
      if (method === 'eth_requestAccounts' || method === 'wallet_requestPermissions') { const r = await ask(method, params); connected = true; emit('connect', { chainId: chain }); emit('accountsChanged', [A]); return method === 'eth_requestAccounts' ? [A] : r; }
      if (method === 'wallet_getPermissions') return connected ? [{ parentCapability: 'eth_accounts' }] : [];
      return ask(method, params); },
    on(e, f) { (L[e] ||= []).push(f); return provider; }, removeListener(e, f) { L[e] = (L[e] || []).filter((x) => x !== f); return provider; },
    enable() { return provider.request({ method: 'eth_requestAccounts' }); } };
  try { Object.defineProperty(window, 'ethereum', { value: provider, configurable: true }); } catch { window.ethereum = provider; }
  const info = Object.freeze({ uuid: ${JSON.stringify(uuid)}, name: ${JSON.stringify(WALLET_INFO.name)}, icon: ${JSON.stringify(WALLET_INFO.icon)}, rdns: ${JSON.stringify(WALLET_INFO.rdns)} });
  const ann = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  window.addEventListener('eip6963:requestProvider', ann); ann();
  try { dbg.call(console, ${JSON.stringify(mark)}, ctl); } catch {}
})();`;

/* 同网站的「开新分页」改成在原分页打开：不然录不到、也重做不到。
   主环境只放 window.open 这一个（网页呼叫的是主环境的 window.open）；点连结改 target、记下出现过的字放隔离环境 */
export const SAMETAB_MAIN = `(() => { const same = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch { return false; } };
  const wo = window.open; window.open = function open(u, t, f) { if (u && same(u)) { location.href = new URL(u, location.href).href; return window; } return wo.apply(window, arguments); }; })();`;
export const SAMETAB_ISO = `(() => { if (window.__tab) return; window.__tab = 1; const same = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch { return false; } };
  document.addEventListener('click', (ev) => { const p = ev.composedPath ? ev.composedPath() : []; const a = p.find((x) => x && x.tagName === 'A' && x.href); if (a && /_blank/i.test(a.target || '') && same(a.href)) a.target = '_self'; }, true);
  /* 记下页面上出现过的字（成功提示常常 2、3 秒就自己消失，之后才检查会看不到）；存在隔离环境，网页看不到 */
  window.__seen = ''; const grab = (n) => { const t = (n.nodeType === 3 ? n.textContent : n.innerText || n.textContent || ''); if (t && t.trim()) window.__seen = (window.__seen + ' ' + t.replace(/\\s+/g, ' ').trim().slice(0, 300)).slice(-20000); };
  const mo = new MutationObserver((ms) => { for (const m of ms) { for (const n of m.addedNodes) grab(n); if (m.type === 'characterData') grab(m.target); } }); const go = () => mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true }); if (document.documentElement) go(); else document.addEventListener('DOMContentLoaded', go); })();`;

export const RECORDER = (bind) => `(() => {
  if (window.__rec) return; window.__rec = 1; const send = globalThis[${JSON.stringify(bind)}]; /* 跑在隔离环境：网页看不到这个通道 */
  const txt = (el) => { const inp = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); const btn = el.tagName === 'INPUT' && /^(submit|button)$/i.test(el.type); return ((inp && !btn ? '' : el.innerText || (btn ? el.value : '')) || el.getAttribute('aria-label') || el.title || '').replace(/\\s+/g, ' ').trim().slice(0, 80); }; /* 输入框只记标签，绝不记里面打的字 */
  const up = (e) => e.parentElement || (e.parentNode && e.parentNode.host) || null; /* 往上走，碰到 Shadow DOM 边界就跳到外面那层 */
  const pick = (el) => { for (let e = el, i = 0; e && i < 6; e = up(e), i++) { const t = e.tagName; if (t === 'A' || t === 'BUTTON' || e.getAttribute('role') === 'button' || e.onclick || t === 'INPUT' || t === 'LABEL' || t === 'SELECT') return e; } return el; };
  const real = (ev) => { const p = ev.composedPath ? ev.composedPath() : []; return (p[0] && p[0].nodeType === 1 ? p[0] : ev.target); }; /* 点在 Shadow DOM 里（AppKit／RainbowKit 的钱包视窗）：拿真正被点的那个，不是外壳 */
  const path = (el) => { const out = []; for (let e = el; e && e.nodeType === 1 && out.length < 5; e = e.parentElement) { let s = e.tagName.toLowerCase(); if (e.id && !/\\d{3,}/.test(e.id)) { out.unshift(s + '#' + CSS.escape(e.id)); break; } const sib = e.parentElement ? [...e.parentElement.children].filter((x) => x.tagName === e.tagName) : []; if (sib.length > 1) s += ':nth-of-type(' + (sib.indexOf(e) + 1) + ')'; out.unshift(s); } return out.join(' > '); };
  const ROW = 'li,tr,[role=row],[role=listitem],article,[class*=card],[class*=Card],[class*=item],[class*=Item],[class*=quest],[class*=Quest],[class*=task],[class*=Task]'; const rowOf = (el) => { const r = el.parentElement && el.parentElement.closest(ROW); if (!r) return ''; const own = (el.innerText || '').trim(); return (r.innerText || '').replace(own, '').replace(/\\s+/g, ' ').trim().slice(0, 60); }; /* 按钮所在那一列的文字（例如「Season 2」），清单换顺序也认得出来 */
  const desc = (el) => ({ row: rowOf(el), tag: el.tagName.toLowerCase(), text: txt(el), role: el.getAttribute('role') || '', name: el.getAttribute('name') || '', ph: el.getAttribute('placeholder') || '', href: el.getAttribute('href') || '', css: path(el) });
  document.addEventListener('click', (ev) => { try { const el = pick(real(ev)); if (el.tagName === 'SELECT' || el.tagName === 'OPTION') return; /* 下拉选单只记「选了哪个」 */ send(JSON.stringify({ do: 'click', el: desc(el), url: location.href })); } catch {} }, true);
  document.addEventListener('change', (ev) => { try { const el = real(ev); if (!el || !('value' in el)) return; if (el.tagName === 'SELECT') { send(JSON.stringify({ do: 'select', el: desc(el), value: String(el.value).slice(0, 200), label: String((el.selectedOptions && el.selectedOptions[0] && el.selectedOptions[0].text) || '').trim().slice(0, 80), url: location.href })); return; } const lab = (el.name || '') + ' ' + (el.id || '') + ' ' + (el.placeholder || '') + ' ' + (el.autocomplete || '') + ' ' + (el.getAttribute('aria-label') || '') + ' ' + ((el.labels && el.labels[0] && el.labels[0].innerText) || '');
    const secret = el.type === 'password' || el.tagName === 'TEXTAREA' || /pass|secret|seed|mnemonic|phrase|recovery|words|private|key|pin|otp|code|2fa|cvv|cvc|card|token|助记|私钥|密码|验证码/i.test(lab) || /^(\\s*(\\d{1,2}[.)]?\\s*)?[a-z]{3,8}\\s+){11,23}(\\d{1,2}[.)]?\\s*)?[a-z]{3,8}\\s*$/i.test(String(el.value || '')) || /(^|[^0-9a-f])(0x)?[0-9a-f]{64}([^0-9a-f]|$)/i.test(String(el.value || '')); /* 多行文字框一律不记（助记词常贴在这里）；像助记词／私钥的内容也不记 */
    send(JSON.stringify({ do: 'type', el: desc(el), value: secret ? null : String(el.value).slice(0, 200), secret, url: location.href })); } catch {} }, true);
})();`;

/* 在页面里找元素：先用你录到的文字＋种类找，找不到再用位置路径；回传可点的中心座标（会先卷到画面内） */
export const FIND = (el) => `(() => { const want = ${JSON.stringify(el)}; const norm = (s) => String(s || '').replace(/\\s+/g, ' ').trim().toLowerCase();
  const vis = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none'; };
  const off = (e) => e.disabled || e.getAttribute('aria-disabled') === 'true' || (e.closest && e.closest('fieldset[disabled]')); /* 灰掉的按钮：等它能按 */
  const all = (sel) => { const out = []; const walk = (root) => { out.push(...root.querySelectorAll(sel)); for (const h of root.querySelectorAll('*')) if (h.shadowRoot) walk(h.shadowRoot); }; walk(document); return out; }; /* 连 Shadow DOM 里面一起找 */
  let cands = [], why = '';
  if (want.text) { const t = norm(want.text); cands = all(want.tag === 'input' || want.tag === 'textarea' ? 'input,textarea' : want.tag === 'select' ? 'select' : 'a,button,[role=button],input[type=submit],input[type=button],label,span,div,li,p').filter((e) => vis(e) && norm(e.innerText || e.value || e.getAttribute('aria-label')) === t); if (cands.length > 1) { const same = cands.filter((e) => e.tagName.toLowerCase() === want.tag); if (same.length) cands = same; } if (cands.length > 1) cands = cands.filter((e) => ![...e.querySelectorAll('*')].some((c) => cands.includes(c))); }
  if (cands.length > 1 && want.row) { const ROW = 'li,tr,[role=row],[role=listitem],article,[class*=card],[class*=Card],[class*=item],[class*=Item],[class*=quest],[class*=Quest],[class*=task],[class*=Task]'; const hit = cands.filter((c) => { const r = c.parentElement && c.parentElement.closest(ROW); return r && norm(r.innerText).includes(norm(want.row)); }); if (hit.length === 1) { cands = hit; why = 'css'; } else if (hit.length > 1) cands = hit; } /* 先用「那一列的文字」认，再用位置认 */
  if (cands.length > 1 && want.css) { try { const e = document.querySelector(want.css); const hit = e && cands.find((c) => c === e || c.contains(e) || e.contains(c)); if (hit) { cands = [hit]; why = 'css'; } } catch {} } /* 一排一样的按钮：用录到的位置挑你点的那一个 */
  if (!cands.length && want.ph) cands = all('input,textarea').filter((e) => vis(e) && e.getAttribute('placeholder') === want.ph);
  if (!cands.length && want.name) cands = all('[name="' + CSS.escape(want.name) + '"]').filter(vis);
  if (!cands.length && want.css) { try { const e = document.querySelector(want.css); if (e && vis(e)) { cands = [e]; why = 'cssOnly'; } } catch {} }
  if (!cands.length) return { n: 0 }; const multi = cands.length; const e = cands[0]; if (off(e)) return { n: 0, off: 1 };
  e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); if (/^(input|textarea|select)$/i.test(e.tagName)) e.focus();
  return { n: multi, x: r.x + r.width / 2, y: r.y + r.height / 2, why, tag: e.tagName.toLowerCase() }; })()`;

/* 下拉选单：直接选到录到的那一项（先比 value，再比显示的字），并通知网页「选好了」 */
export const SELECT = (el, value, label) => `(() => { const want = ${JSON.stringify(el)}; const all = (sel) => { const out = []; const walk = (root) => { out.push(...root.querySelectorAll(sel)); for (const h of root.querySelectorAll('*')) if (h.shadowRoot) walk(h.shadowRoot); }; walk(document); return out; };
  let e = document.activeElement && document.activeElement.tagName === 'SELECT' ? document.activeElement : null; if (!e && want.name) e = all('select[name="' + CSS.escape(want.name) + '"]')[0]; if (!e && want.css) { try { e = document.querySelector(want.css); } catch {} } if (!e || e.tagName !== 'SELECT') return 0;
  const o = [...e.options].find((x) => x.value === ${JSON.stringify(value)}) || [...e.options].find((x) => x.text.trim() === ${JSON.stringify(label || '')}); if (!o) return 0;
  const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(e, o.value); e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`;

/* 卡住的情况：验证码、要你登入、Cloudflare 检查 */
export const BLOCKERS = `(() => { const t = (document.body && document.body.innerText || '').slice(0, 4000).toLowerCase();
  const shown = (e) => { const r = e.getBoundingClientRect(); const st = getComputedStyle(e); return r.width > 30 && r.height > 30 && st.visibility !== 'hidden' && st.display !== 'none' && +st.opacity !== 0; };
  /* 只算「画面上看得到、要你动手」的验证：Cloudflare 检查框、hCaptcha、reCAPTCHA 勾选框／图片题、极验。隐形的 reCAPTCHA v3（右下角小徽章）不用你做任何事，不算 */
  for (const f of document.querySelectorAll('iframe')) { const s = f.src || ''; if (!shown(f)) continue;
    if (/challenges\\.cloudflare\\.com|hcaptcha\\.com/i.test(s) && !/size=invisible/i.test(s)) return 'captcha';
    if (/google\\.com\\/recaptcha\\/(api2|enterprise)\\/(bframe|anchor)/i.test(s) && !/size=invisible/i.test(s)) return 'captcha'; }
  if (document.querySelector('.geetest_panel_box, .geetest_holder:not([style*="display: none"])')) return 'captcha';
  if (/just a moment|checking your browser|verify you are human|请完成安全验证|請完成安全驗證/.test(t)) return 'captcha';
  return ''; })()`;

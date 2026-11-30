// 防钓鱼：只看网址本身的事实（https、IP、xn--、仿冒知名品牌、网域注册天数、谁都能开页面的平台）。不会打开网址里的内容。
const OFFICIAL = new Set(['binance.com', 'pancakeswap.finance', 'okx.com', 'bybit.com', 'bitget.com', 'coinbase.com', 'uniswap.org', 'opensea.io', 'robinhood.com', 'airdrops.io', 'dropstab.com', 'defillama.com', 'debank.com', 'arbitrum.io', 'optimism.io', 'base.org', 'linea.build', 'scroll.io', 'jup.ag', 'phantom.app', 'rabby.io', 'metamask.io', 'ledger.com', 'trezor.io', 'bscscan.com', 'etherscan.io', 'solscan.io', 'kaito.ai']);
const PLATFORM = ['galxe.com', 'layer3.xyz', 'zealy.io', 'x.com', 'twitter.com', 't.me', 'github.com', 'discord.gg', 'discord.com', 'youtube.com', 'medium.com'];
const HOSTED = ['github.io', 'gitbook.io', 'gitbook.com', 'notion.so', 'notion.site', 'medium.com', 'mirror.xyz', 'substack.com', 'sites.google.com', 'docs.google.com', 'forms.gle', 'linktr.ee', 'vercel.app', 'netlify.app', 'pages.dev', 'web.app', 'firebaseapp.com', 'herokuapp.com', 'wixsite.com', 'blogspot.com', 'webflow.io', 'carrd.co'];
const BRAND = ['binance', 'metamask', 'pancakeswap', 'uniswap', 'coinbase', 'okx', 'bybit', 'bitget', 'phantom', 'ledger', 'trezor', 'opensea', 'arbitrum', 'optimism', 'layerzero', 'zksync', 'starknet', 'polymarket', 'hyperliquid', 'robinhood', 'trustwallet', 'safepal', 'rabby', 'jupiter', 'galxe'];
const COMMON = new Set(['finance', 'network', 'protocol', 'airdrop', 'claim', 'wallet', 'chain', 'swap', 'labs', 'token', 'money', 'games', 'space', 'trade', 'app']);
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const RDAP = new Map();
export async function checkUrl(u, S = {}, { fetchImpl = fetch } = {}) {
  const why = []; let lvl = 0; let host = '';
  try { const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); host = x.hostname.toLowerCase(); if (x.protocol !== 'https:') { why.push({ c: 'noHttps' }); lvl = 1; } if (x.username || x.password) { why.push({ c: 'userinfo' }); lvl = 2; } } catch { return { lvl: 2, why: [{ c: 'badUrl' }], host: '' }; }
  const parts = host.split('.'); const root = parts.slice(-2).join('.');
  const pf = PLATFORM.find((d) => host === d || host.endsWith('.' + d)); if (pf) return { lvl: Math.max(lvl, 1), why: [...why, { c: 'platform' }], host };
  const hz = HOSTED.find((d) => host === d || host.endsWith('.' + d)) || ''; if (hz) { why.push({ c: 'hosted', a: { h: hz } }); lvl = Math.max(lvl, 1); }
  if (!hz && (OFFICIAL.has(host) || OFFICIAL.has(root))) return { lvl, why: lvl ? why : [{ c: 'official' }], host };
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) { why.push({ c: 'ip' }); lvl = 2; }
  if (host.includes('xn--')) { why.push({ c: 'puny' }); lvl = 2; }
  if (Number(S['l.tldWarn']) === 1 && /\.(zip|mov|top|click|live|site|online|icu|buzz|rest|monster|cfd|sbs)$/.test(host)) { why.push({ c: 'tld' }); lvl = Math.max(lvl, 1); }
  const bh = hz ? host.slice(0, -hz.length).replace(/\.$/, '') : host; const seg = bh.replace(/\./g, '-').split('-').filter((x) => !COMMON.has(x));
  const own = !hz && root ? root.split('.')[0] : ''; /* 网域本身就是这个品牌（例如 polymarket.com）不算模仿 */
  for (const b of BRAND) if (b !== own && seg.some((s) => s === b) || (b.length >= 6 && seg.some((s) => s !== b && s.length >= 5 && lev(s, b) <= (b.length >= 8 ? 2 : 1)))) { why.push({ c: 'brand', a: { b } }); lvl = 2; break; }
  let age = null; if (!hz) try { let r = RDAP.get(root); if (!r || Date.now() - r.at > 86400e3) { const j = await (await fetchImpl('https://rdap.org/domain/' + root, { signal: AbortSignal.timeout(10000) })).json(); const ev = (j.events || []).find((e) => /registration/i.test(e.eventAction)); r = { at: Date.now(), reg: ev ? Date.parse(ev.eventDate) : 0 }; RDAP.set(root, r); } if (r.reg) { age = Math.floor((Date.now() - r.reg) / 86400e3); const nd = S['l.newDays'] === '' || S['l.newDays'] == null ? null : +S['l.newDays']; if (nd != null && age < nd) { why.push({ c: 'newDomain', a: { d: age, n: nd } }); lvl = Math.max(lvl, 1); } } } catch {}
  if (age != null && !why.some((w) => w.c === 'newDomain')) why.push({ c: 'age', a: { d: age } }); if (!lvl && why.length <= 1) why.push({ c: 'clean' });
  return { lvl, why, host, age };
}

// 全自动专用模组：某些项目官方本来就开放给程式／AI 代理用（有官方接口或官方 AI 技能包），
// 就不用录制网页，直接交给专门的工具全自动跑。撸毛助手只负责「认出项目 → 看工具有没有在跑 → 帮你打开或给下载」，
// 不碰那个工具的资料、不读它的访问码、不经手钱包。
import { readdirSync, existsSync } from 'node:fs'; import { join } from 'node:path'; import { spawn } from 'node:child_process'; import { homedir } from 'node:os';

export const MODS = [
  { id: 'termix', name: 'TermiX AutoDeposit', match: /termix|agent\.family/i, wallet: 'baw', mac: false,
    repo: 'https://github.com/nancyc0813-maker/termix-autodeposit', dl: 'https://github.com/nancyc0813-maker/termix-autodeposit/archive/refs/heads/main.zip',
    ports: [17890, 17899], title: '<title>TermiX AutoDeposit</title>', lnk: /^TermiX AutoDeposit( \d+)?\.lnk$/i },
];

/* 这个项目有没有全自动模组（看名字、代号、官网） */
export function modOf(o) { const s = [o?.name, o?.slug, o?.key, o?.links?.site, o?.links?.join].filter(Boolean).join(' '); return MODS.find((m) => m.match.test(s)) || null; }

const desktops = () => { const h = homedir(); return [join(h, 'Desktop'), join(h, 'OneDrive', 'Desktop'), join(h, 'OneDrive', '桌面'), join(h, '桌面')].filter((d) => { try { return existsSync(d); } catch { return false; } }); };
function shortcut(m) { if (!m.lnk) return ''; for (const d of desktops()) { try { const f = readdirSync(d).find((x) => m.lnk.test(x)); if (f) return join(d, f); } catch {} } return ''; }

/* 只看工具首页标题（不需要访问码、不读任何资料）来判断有没有在跑 */
async function running(m, fetchImpl = fetch) { for (let p = m.ports[0]; p <= m.ports[1]; p++) { try { const r = await fetchImpl(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(800) }); if (r.ok && (await r.text()).includes(m.title)) return true; } catch {} } return false; }

let CACHE = { at: 0, v: [] };
export async function modState({ force = false, fetchImpl } = {}) { if (!force && Date.now() - CACHE.at < 20000) return CACHE.v;
  const W = process.platform === 'win32'; const v = await Promise.all(MODS.map(async (m) => { const lnk = W ? shortcut(m) : ''; const run = await running(m, fetchImpl); return { id: m.id, name: m.name, wallet: m.wallet, repo: m.repo, dl: m.dl, ok: W || m.mac, installed: run || !!lnk, running: run, canOpen: !!lnk }; }));
  CACHE = { at: Date.now(), v }; return v; }

/* 打开工具：只点它自己放在桌面的捷径（跟你自己双击一样），工具会自己开视窗 */
export function modOpen(id) { const m = MODS.find((x) => x.id === id); if (!m || process.platform !== 'win32') return { ok: false, err: 'unsupported' }; const f = shortcut(m); if (!f) return { ok: false, err: 'notInstalled' };
  try { spawn('explorer.exe', [f], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); CACHE.at = 0; return { ok: true }; } catch (e) { return { ok: false, err: String(e.message).slice(0, 120) }; } }

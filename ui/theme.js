// 深色／浅色切换。放在 <head> 同步执行，页面画出来之前就套好，不会先白一下再变黑。
// 选择存在这台电脑的浏览器里（localStorage）；没选过就跟着系统的深浅色。
(() => {
  const H = document.documentElement, K = 'lumao.theme', SYS = matchMedia('(prefers-color-scheme: dark)');
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const pref = () => { try { return localStorage.getItem(K); } catch { return null; } };
  const dark = () => { const p = pref(); return p ? p === 'dark' : SYS.matches; };
  const L = { zh: ['切换成深色', '切换成浅色'], en: ['Switch to dark mode', 'Switch to light mode'], vi: ['Chuyển sang nền tối', 'Chuyển sang nền sáng'], ko: ['어두운 화면으로 전환', '밝은 화면으로 전환'], ja: ['ダークモードに切り替え', 'ライトモードに切り替え'] };
  const MOON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>';
  const SUN = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>';
  const paint = () => {
    const d = dark(); H.classList.toggle('bDk', d);
    const b = document.getElementById('thBtn'); if (!b) return;
    const t = L[(H.lang || 'zh').slice(0, 2)] || L.zh;
    b.innerHTML = d ? SUN : MOON; b.setAttribute('aria-pressed', String(d)); b.setAttribute('aria-label', d ? t[1] : t[0]); b.title = d ? t[1] : t[0];
  };
  paint();
  SYS.addEventListener('change', () => { if (!pref()) paint(); });
  addEventListener('DOMContentLoaded', () => {
    paint();
    new MutationObserver(paint).observe(H, { attributes: true, attributeFilter: ['lang'] }); // 换语言时按钮说明跟着换
    document.getElementById('thBtn')?.addEventListener('click', () => {
      const next = dark() ? 'light' : 'dark';
      try { localStorage.setItem(K, next); } catch {}
      // 深浅切换用短暂交叉淡化，避免整页亮度突然跳动；降低动态时直接切换
      if (document.startViewTransition && !RM.matches) document.startViewTransition(paint); else paint();
    });
  });
})();

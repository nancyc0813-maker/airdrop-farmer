// 发现页样张的互动（只在暂存副本）：换页过场、第一次打开时每行依序出现、鼠标跟随光点与图示倾斜。
// 状态都放在 <html> 上，因为页面每 3 秒会重画，放在行上的属性会被洗掉。
(() => {
  const H = document.documentElement; const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const GAP = [0, 40, 75, 105, 130, 150, 165, 175]; // 间隔越来越短，像一道波，不像排队；第 8 行以后跟最后一行一起
  let last = '', firstDone = false, t1 = 0, t2 = 0;
  const enter = (pg) => {
    if (!firstDone && pg.classList.contains('bPg-discover')) {
      firstDone = true; pg.querySelectorAll('.bR').forEach((r, i) => r.style.setProperty('--d', GAP[Math.min(i, GAP.length - 1)] + 'ms'));
      H.classList.add('bFirst'); clearTimeout(t1); t1 = setTimeout(() => H.classList.remove('bFirst'), 700); return;
    }
  };
  new MutationObserver(() => { const pg = document.querySelector('.bPg'); if (!pg) return; const k = pg.className.split(' ').find((c) => c.startsWith('bPg-')); if (k && k !== last) { const had = last; last = k; if (had) enter(pg); else if (k === 'bPg-discover') enter(pg); } }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return; const r = e.target.closest?.('.bR'); if (!r) return; const b = r.getBoundingClientRect();
    H.style.setProperty('--mx', ((e.clientX - b.left) / b.width * 100).toFixed(1) + '%'); H.style.setProperty('--my', ((e.clientY - b.top) / b.height * 100).toFixed(1) + '%');
    if (RM.matches) return; const ib = r.querySelector('.bRI')?.getBoundingClientRect(); if (!ib) return;
    const dx = Math.max(-1, Math.min(1, (e.clientX - (ib.left + ib.width / 2)) / 200)), dy = Math.max(-1, Math.min(1, (e.clientY - (ib.top + ib.height / 2)) / 30));
    H.style.setProperty('--rx', (dx * 10).toFixed(1) + 'deg'); H.style.setProperty('--ry', (-dy * 10).toFixed(1) + 'deg');
  }, { passive: true });
})();

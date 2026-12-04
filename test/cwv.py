# Core Web Vitals（web.dev 标准）：首页（卡片）与项目列表（清单模式），LCP ≤ 2.5s、INP ≤ 200ms、CLS ≤ 0.1。
# 量法：真的 Chromium、冷启动载入（每次新的浏览器环境）、PerformanceObserver 收 largest-contentful-paint／layout-shift／event（durationThreshold 16），
# INP＝这次所有互动（点分页、筛选、排序、打开／关闭抽屉、输入搜寻）里最长的那一个（互动少于 50 次时 web.dev 的定义就是最大值）。
# 两种条件各量 3 次取中位数：①一般桌机 ②CPU 降速 4 倍（模拟中阶手机）。跑法：python3 test/cwv.py <网址含 ?k=>
import sys, json, statistics
from playwright.sync_api import sync_playwright
U = sys.argv[1]; R = []

import urllib.request as _tu, json as _tj  # v1.2.2：先同意使用条款（首次启动的条款画面会挡住整个工具）
def _terms(U0, K0):
    b = U0.split('/?')[0].rstrip('/'); st = _tj.load(_tu.urlopen(_tu.Request(b + '/api/state', headers={'x-k': K0})))
    _tu.urlopen(_tu.Request(b + '/api/terms', data=_tj.dumps({'v': st['terms']['v']}).encode(), headers={'x-k': K0, 'content-type': 'application/json'}))
_terms(U, U.split('k=')[1])
def ok(n, c, i=''): R.append(c); print(('PASS ' if c else 'FAIL ') + n + ('  ' + str(i) if i else ''), flush=True)
INIT = """(() => { window.__cwv = { lcp: 0, cls: 0, inp: 0, ev: [] }; let sess = 0, sMax = 0, last = 0, first = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__cwv.lcp = Math.max(window.__cwv.lcp, e.renderTime || e.startTime); }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (e.hadRecentInput) continue; if (sess && e.startTime - last < 1000 && e.startTime - first < 5000) { sess += e.value; } else { sess = e.value; first = e.startTime; } last = e.startTime; sMax = Math.max(sMax, sess); window.__cwv.cls = sMax; } }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) { window.__cwv.inp = Math.max(window.__cwv.inp, e.duration); window.__cwv.ev.push([e.name, Math.round(e.duration)]); } }).observe({ type: 'event', buffered: true, durationThreshold: 16 }); })();"""
def measure(p, view, cpu):
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1440, 'height': 900}); ctx.add_init_script(INIT); pg = ctx.new_page()
    if cpu > 1: cdp = ctx.new_cdp_session(pg); cdp.send('Emulation.setCPUThrottlingRate', {'rate': cpu})
    if view == 'list': pg.add_init_script("try { localStorage.setItem('lm.view', 'list') } catch {}")
    pg.goto(U); pg.wait_for_selector('#main .cxDash, #main .pc, #main table, #main .ft', timeout=30000); pg.wait_for_timeout(2500)  # 方向 C：打开后的第一页是「总览」仪表板（.cxDash）
    lcp = pg.evaluate('window.__cwv.lcp'); cls = pg.evaluate('window.__cwv.cls')
    # 互动：分页、筛选、排序、打开抽屉、关抽屉、搜寻打字
    acts = [lambda: pg.click('nav#tabs a[data-tab="mine"]'), lambda: pg.click('nav#tabs a[data-tab="discover"]')]
    for sel in ['[data-f="st"]', '[data-sort]', '[data-open]']:
        if pg.query_selector(sel): acts.append(lambda s=sel: pg.click(s))
    acts += [lambda: pg.keyboard.press('Escape'), lambda: pg.click('#q'), lambda: pg.keyboard.type('ab', delay=80), lambda: pg.click('nav#tabs a[data-tab="settings"]'), lambda: pg.click('.setNav [data-sec]:nth-child(2)'), lambda: pg.click('nav#tabs a[data-tab="discover"]')]
    for a in acts:
        try: a(); pg.wait_for_timeout(500)
        except Exception: pass
    pg.wait_for_timeout(800); inp = pg.evaluate('window.__cwv.inp'); cls2 = pg.evaluate('window.__cwv.cls'); ev = pg.evaluate('window.__cwv.ev.length')
    b.close(); return {'lcp': lcp, 'cls': max(cls, cls2), 'inp': inp, 'n': ev}
with sync_playwright() as p:
    for view, name in [('card', '首页（卡片）'), ('list', '项目列表（清单模式）')]:
        for cpu in [1, 4]:
            runs = [measure(p, view, cpu) for _ in range(3)]
            med = {k: statistics.median([r[k] for r in runs]) for k in ['lcp', 'cls', 'inp']}
            tag = f'{name} · {"一般桌机" if cpu == 1 else "CPU 降速 4 倍"}'
            print(f'{tag}：3 次 = ' + json.dumps([{k: round(r[k], 3) for k in r} for r in runs]))
            ok(f'{tag} LCP {med["lcp"]/1000:.2f}s ≤ 2.5s', med['lcp'] <= 2500)
            ok(f'{tag} INP {med["inp"]:.0f}ms ≤ 200ms', med['inp'] <= 200)
            ok(f'{tag} CLS {med["cls"]:.3f} ≤ 0.1', med['cls'] <= 0.1)
print('TOTAL', len(R), 'FAIL', R.count(False))

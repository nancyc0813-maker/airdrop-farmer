# 设定页「真正分页」测试：一次只显示一个分区、点左侧切换并卷回页首、深层连结直接开到对应分区（含不存在／被搬走的分区）、
# 切换时保留没存的输入、手机宽度（≤1000px）顶部横向分页列且目前那一格自动卷到看得见。五种语言 × 1440／390 宽。
# 跑法：python3 test/settings_tabs.py <网址含 ?k=>
import sys
from playwright.sync_api import sync_playwright
U = sys.argv[1]; K = U.split('k=')[1]; R = []; ERR = []

import urllib.request as _tu, json as _tj  # v1.2.2：先同意使用条款（首次启动的条款画面会挡住整个工具）
def _terms(U0, K0):
    b = U0.split('/?')[0].rstrip('/'); st = _tj.load(_tu.urlopen(_tu.Request(b + '/api/state', headers={'x-k': K0})))
    _tu.urlopen(_tu.Request(b + '/api/terms', data=_tj.dumps({'v': st['terms']['v']}).encode(), headers={'x-k': K0, 'content-type': 'application/json'}))
_terms(U, K)
def ok(n, c, i=''): R.append(c); print(('PASS ' if c else 'FAIL ') + n + ('  ' + str(i)[:300] if i and not c else ''), flush=True)
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: ERR.append(str(e))); pg.on('console', lambda m: m.type == 'error' and ERR.append(m.text)); pg.on('dialog', lambda d: d.dismiss())
    W = pg.wait_for_timeout
    pg.goto(U); W(3000)
    enf = pg.evaluate("async (k)=>{const r=await fetch('/api/state',{headers:{'x-k':k}});const j=await r.json();return !!(j.ver&&j.ver.enforce)}", K)
    cur = lambda: pg.evaluate("(()=>{const b=document.querySelector('.setBody');return b?{cur:b.dataset.cur,cards:[...b.children].map(x=>x.id),on:[...document.querySelectorAll('.setNav a.on')].map(x=>x.dataset.sec),aria:(document.querySelector('.setNav a[aria-current=page]')||{}).dataset?.sec||''}:null})()")
    one = lambda c, s: c and c['cur'] == s and c['cards'][:1] == ['s-' + s] and all(x == 's-internal' for x in c['cards'][1:]) and (len(c['cards']) == 1 or (enf and s == 'log'))  # 查证模式：资料来源／来源状态搬到运行纪录分区底下（同一页）
    deep = lambda sec: pg.evaluate("(s)=>{const a=document.createElement('a');a.dataset.tab='settings';a.dataset.sec=s;a.textContent='x';document.querySelector('header').appendChild(a);a.click();a.remove();}", sec)
    for lg in ['zh', 'en', 'vi', 'ko', 'ja']:
        for w in [1440, 390]:
            tag = f'{lg} {w}px'; pg.set_viewport_size({'width': w, 'height': 900}); pg.goto(U); W(2200)
            pg.click('[data-lgt]'); W(200); pg.click(f'[data-lang="{lg}"]'); W(900)
            pg.click('nav#tabs a[data-tab="settings"]'); W(600)
            secs = pg.eval_on_selector_all('.setNav [data-sec]', 'e=>e.map(x=>x.dataset.sec)'); c0 = cur()
            ok(f'{tag} 预设分区＝清单第一个（{secs[0] if secs else "?"}），而且存在', bool(secs) and c0 and c0['cur'] == secs[0] and c0['cards'] == ['s-' + secs[0]], c0)
            ok(f'{tag} 查证模式没有 worth；一般模式第一个是 worth', (enf and 'worth' not in secs) or (not enf and secs[0] == 'worth'), secs)
            for s in secs:
                pg.evaluate('window.scrollTo(0, 99999)'); W(80)
                pg.click(f'.setNav [data-sec="{s}"]'); W(250); c = cur(); y = pg.evaluate('window.scrollY')
                vis = pg.evaluate("[...document.querySelectorAll('.setBody > .setCard')].filter(e=>e.offsetParent!==null).map(e=>e.id)")
                ok(f'{tag} 分区 {s}：只显示这一个、左侧标示目前这一页、卷回页首', one(c, s) and vis == c['cards'] and c['on'] == [s] and c['aria'] == s and y == 0, [c, vis, y])
                if w == 390:
                    r = pg.evaluate("(s)=>{const n=document.querySelector('.setNav'),a=n.querySelector('a.on');const nr=n.getBoundingClientRect(),ar=a.getBoundingClientRect();return {row:getComputedStyle(n).flexDirection,scroll:n.scrollWidth>n.clientWidth,inView:ar.left>=nr.left-1&&ar.right<=nr.right+1,shadow:getComputedStyle(a).boxShadow}}", s)
                    ok(f'{tag} 手机：分区 {s} 在顶部横向分页列、目前那一格卷到看得见、有底线标示', r['row'] == 'row' and r['scroll'] and r['inView'] and r['shadow'] != 'none', r)
            # 深层连结（从别的分页点进来）
            for s in secs:
                pg.click('nav#tabs a[data-tab="discover"]'); W(300); deep(s); W(300); c = cur()
                ok(f'{tag} 深层连结 data-sec="{s}"：直接打开那个分区', one(c, s), c)
            for bad, want in [('nope', secs[0]), ('worth', 'worth' if 'worth' in secs else secs[0]), ('diag', 'diag' if 'diag' in secs else 'log'), ('sources', 'sources' if 'sources' in secs else 'log')]:
                pg.click('nav#tabs a[data-tab="discover"]'); W(250); deep(bad); W(300); c = cur()
                ok(f'{tag} 深层连结指到不存在／被搬走的分区 {bad} → 开到 {want}（不会空白）', one(c, want), c)
            # 画面上真的连结：标题列的来源状态（diag）
            pg.click('nav#tabs a[data-tab="discover"]'); W(300)
            if pg.query_selector('#srcDots [data-sec]') and pg.is_visible('#srcDots [data-sec]'):
                pg.click('#srcDots [data-sec]'); W(400); c = cur(); ok(f'{tag} 标题列「来源状态」连结开到 {"运行纪录" if enf else "来源状态"} 分区', c and c['cur'] == ('log' if enf else 'diag'), c)
            # 没存的输入：切到别的分区、别的分页再回来，照样在；离开时左侧有小圆点
            pg.click('nav#tabs a[data-tab="settings"]'); W(300); pg.click('.setNav [data-sec="tg"]'); W(250); pg.fill('#tgChat', 'draft-' + lg); pg.fill('#tgTok', '999:draft')
            pg.click('.setNav [data-sec="keys"]'); W(250); pg.fill('#kBs', 'kdraft')
            dirty = pg.evaluate("[...document.querySelectorAll('.setNav a.dirty')].map(x=>x.dataset.sec)")
            ok(f'{tag} 切走时有没存的输入：左侧那一页标小圆点', 'tg' in dirty, dirty)
            pg.click('nav#tabs a[data-tab="mine"]'); W(300); pg.click('nav#tabs a[data-tab="settings"]'); W(300)
            ok(f'{tag} 换到别的分页再回来：还在原本的分区、输入还在', cur()['cur'] == 'keys' and pg.input_value('#kBs') == 'kdraft', cur())
            pg.click('.setNav [data-sec="tg"]'); W(250)
            ok(f'{tag} 切回 TG 分区：没存的 Chat ID／Token 都还在', pg.input_value('#tgChat') == 'draft-' + lg and pg.input_value('#tgTok') == '999:draft', [pg.input_value('#tgChat'), pg.input_value('#tgTok')])
            pg.click('.setNav [data-sec="keys"]'); W(200); ok(f'{tag} 切回金钥分区：输入还在', pg.input_value('#kBs') == 'kdraft')
            pg.fill('#kBs', ''); pg.click('.setNav [data-sec="tg"]'); W(200); pg.fill('#tgChat', ''); pg.fill('#tgTok', ''); pg.click('.setNav [data-sec="keys"]'); W(200)
            ok(f'{tag} 清掉之后不会被旧的暂存盖回来、也没有小圆点', pg.input_value('#kBs') == '' and not pg.evaluate("document.querySelectorAll('.setNav a.dirty').length"))
            if lg == 'zh' and w == 1440:  # 背景每 30 秒自动重画：没存的输入不能被洗掉
                pg.click('.setNav [data-sec="tg"]'); W(250); pg.fill('#tgChat', 'bg-keep'); pg.click('.setNav [data-sec="tg"]'); pg.evaluate('document.activeElement && document.activeElement.blur()'); W(36000)
                ok(f'{tag} 背景自动重画之后，没存的输入还在', pg.input_value('#tgChat') == 'bg-keep', pg.input_value('#tgChat'))
                pg.fill('#tgChat', ''); pg.evaluate('document.activeElement && document.activeElement.blur()'); W(300)
            ok(f'{tag} 没有横向溢出', pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'))
    ok('没有 console／页面错误', not ERR, ERR[:3])
    b.close()
print('TOTAL', len(R), 'FAIL', R.count(False))

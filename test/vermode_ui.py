# 查证模式 UI 测试：已查证项目的卡片、列表、抽屉、设定页，不能出现「来源推导」的东西（评分圈、等级、优缺点、过时警告、条件比对、
# 来源原文介绍、来源连结／检查网址），设定页不显示用来源资料判断的条件，资料来源／来源状态移到运行纪录底下。五种语言 × 1024／390 宽。
# 跑法：python3 test/vermode_ui.py <网址含 ?k=>（伺服器要用有 assets/verified.json 的程式资料夹）
import sys, json, re
from playwright.sync_api import sync_playwright
U = sys.argv[1]; K = U.split('k=')[1]; R = []; ERR = []

import urllib.request as _tu, json as _tj  # v1.2.2：先同意使用条款（首次启动的条款画面会挡住整个工具）
def _terms(U0, K0):
    b = U0.split('/?')[0].rstrip('/'); st = _tj.load(_tu.urlopen(_tu.Request(b + '/api/state', headers={'x-k': K0})))
    _tu.urlopen(_tu.Request(b + '/api/terms', data=_tj.dumps({'v': st['terms']['v']}).encode(), headers={'x-k': K0, 'content-type': 'application/json'}))
_terms(U, K)
def ok(n, c, i=''): R.append(c); print(('PASS ' if c else 'FAIL ') + n + ('  ' + str(i)[:300] if i and not c else ''), flush=True)
BAD = re.compile(r'DropsTab|airdrops\.io|DefiLlama|TweetScout|Polymarket')
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
    pg.on('pageerror', lambda e: ERR.append(str(e))); pg.on('console', lambda m: m.type == 'error' and ERR.append(m.text)); pg.on('dialog', lambda d: d.accept())
    api = lambda path, body=None: pg.evaluate("async ([p,b,k])=>{const r=await fetch('/api/'+p,{method:b?'POST':'GET',headers:{'x-k':k,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});return r.json()}", [path, body, K])
    pg.goto(U); pg.wait_for_timeout(3500)
    api('set', {'u.region': 'JP', 'u.showBlocked': 1, 'w.free': 1, 'w.minSrc': 3, 'w.fundMin': 999999999})  # 来源条件全部开到最严：查证项目不能因此被藏、也不能出现条件比对
    S = api('state'); ok('伺服器在查证模式', S['ver']['enforce'] is True)
    V = [o for o in S['list'] if o.get('ver')]; ok('有已查证项目', len(V) >= 5, len(V))
    ok('state：已查证项目没有评分／条件／来源／融资／免费／风险（只有查证资料）', all(o.get('sc') is None and not o['w']['set'] and o['srcs'] == [] and not o.get('fund') and o.get('free') is None and o.get('risk') == [] and not o.get('about') and not o.get('how') and not o.get('steps') for o in V), [o['name'] for o in V if o.get('sc') is not None or o['w']['set'] or o['srcs']])
    ok('state：参与连结只用查证步骤的网址', all(set(o['links'].keys()) <= {'join'} and (not o['links'] or any(st.get('url') == o['links']['join'] for st in o['ver']['steps'])) for o in V), [(o['name'], o['links']) for o in V][:3])
    listed = [o for o in V if o['ver']['status'] == 'listed' and not o.get('ended')]
    # 审查：已查证项目的类型／状态／阶段／截止日／Polymarket／模组标签，只能由查证资料推导
    ok('state：已查证项目的类型（来源分类，例如 Potential Airdrop）一律清空', all(o.get('types') == [] for o in V), [(o['name'], o.get('types')) for o in V if o.get('types')][:5])
    def want_stage(o): return 'tokenLive' if o.get('post') == 'trading' else 'ended' if o.get('ended') else 'confirmed'
    ok('state：已查证项目的阶段只由查证结果推导（不会是来源的「潜在／快照／可领／即将开始」）', all(o.get('stage') == want_stage(o) for o in V), [(o['name'], o.get('stage'), want_stage(o)) for o in V if o.get('stage') != want_stage(o)][:5])
    ok('state：已查证项目的状态只由查证结果推导（ended／active）', all(o.get('status') == ('ended' if o.get('ended') else 'active') for o in V), [(o['name'], o.get('status')) for o in V if o.get('status') != ('ended' if o.get('ended') else 'active')][:5])
    ok('state：截止日只用查证资料的 deadline（没有就空白，不拿来源的补）', all((o.get('ends') or '') == (o['ver'].get('deadline') or '') for o in V), [(o['name'], o.get('ends'), o['ver'].get('deadline')) for o in V if (o.get('ends') or '') != (o['ver'].get('deadline') or '')][:5])
    ok('state：已查证项目没有 Polymarket 机率', all(not o.get('pm') for o in V), [o['name'] for o in V if o.get('pm')][:5])
    ok('state：全自动模组标签以查证 auto.level 为准（不是 full 就没有）', all(not o.get('mod') or o['ver']['auto']['level'] == 'full' for o in V), [(o['name'], o.get('mod'), o['ver']['auto']['level']) for o in V if o.get('mod') and o['ver']['auto']['level'] != 'full'][:5])
    INK = next((o for o in V if o['name'] == 'Ink'), None); TMX = next((o for o in V if o['name'] == 'TermiX'), None)
    ok('有 Ink、TermiX 两个已查证项目可以检查', INK is not None and TMX is not None)
    for lg in ['zh', 'en', 'vi', 'ko', 'ja']:
        for w in [1024, 390]:
            pg.set_viewport_size({'width': w, 'height': 900}); pg.goto(U); pg.wait_for_timeout(2500)
            pg.click('[data-lgt]'); pg.wait_for_timeout(200); pg.click(f'[data-lang="{lg}"]'); pg.wait_for_timeout(1200)
            pg.click('nav#tabs a[data-tab="discover"]'); pg.wait_for_timeout(900)  # 方向 C：打开后的第一页改成「总览」，项目卡片在「发现」页（选择器过时，不是功能改变）
            tag = f'{lg} {w}px'
            shown = set(pg.evaluate("[...document.querySelectorAll('#main .pc[data-open], #main .ft[data-open]')].map(e=>e.dataset.open)"))
            ok(f'{tag} 首页：开了最严的来源条件，可撸的已查证项目照样全部显示', {o['key'] for o in listed} <= shown, sorted({o['key'] for o in listed} - shown))
            bad = pg.evaluate("""(keys)=>[...document.querySelectorAll('#main .pc[data-open], #main .ft[data-open]')].filter(e=>keys.includes(e.dataset.open)).filter(e=>e.querySelector('.ring, .b.vd, .pp, .pcInv') || !e.querySelector('.vfB')).map(e=>e.dataset.open)""", [o['key'] for o in V])
            ok(f'{tag} 卡片：已查证项目没有评分圈／等级／来源优点／融资，换成查证徽章', not bad, bad)
            I = pg.evaluate("(async (lg)=>{const m=await import('/i18n.mjs'); return {pot:m.tyName(lg,'Potential Airdrop'), stPot:m.t(lg,'st_potential'), mod:m.t(lg,'modTag'), semi:m.t(lg,'autoSemi'), dl:m.t(lg,'daysLeft',{n:'__N__'}), today:m.t(lg,'today')}})", lg)
            cards = pg.evaluate("""(keys)=>Object.fromEntries([...document.querySelectorAll('#main .pc[data-open], #main .ft[data-open], #main tr[data-open]')].filter(e=>keys.includes(e.dataset.open)).map(e=>[e.dataset.open,{t:e.innerText,mod:!!e.querySelector('.pcW.ok'),pm:!!e.querySelector('[title^="Polymarket"]')}]))""", [o['key'] for o in V])
            ok(f'{tag} 卡片：Ink 没有「{I["pot"]}」「{I["stPot"]}」', INK is None or (INK['key'] in cards and I['pot'] not in cards[INK['key']]['t'] and I['stPot'] not in cards[INK['key']]['t']), cards.get(INK and INK['key'], {}).get('t', 'missing')[:200])
            nonfull = {o['key'] for o in V if o['ver']['auto']['level'] != 'full'}
            ok(f'{tag} 卡片：查证不是全自动的项目没有「{I["mod"]}」模组标签', not [k for k, c in cards.items() if k in nonfull and c['mod']], [k for k, c in cards.items() if k in nonfull and c['mod']])
            ok(f'{tag} 卡片：已查证项目没有 Polymarket 机率', not [k for k, c in cards.items() if c['pm']], [k for k, c in cards.items() if c['pm']])
            dlre = re.compile(re.escape(I['dl']).replace('__N__', r'\d+') + '|' + re.escape(I['today']))
            nodl = {o['key'] for o in V if not o['ver'].get('deadline')}
            ok(f'{tag} 卡片：查证资料没有截止日的项目，不显示剩几天（不拿来源截止日）', not [k for k, c in cards.items() if k in nodl and dlre.search(c['t'])], [(k, dlre.findall(c['t'])) for k, c in cards.items() if k in nodl and dlre.search(c['t'])][:3])
            ok(f'{tag} 首页：没有「符合我的条件」「免费」统计卡、没有「先去设定条件」提示', not pg.query_selector('[data-card="worth"], [data-card="free"]') and 'worthUnset' not in pg.inner_text('#main'))
            ok(f'{tag} 首页：没有融资门槛筛选、没有「评分／融资／热度」排序', not pg.query_selector('[data-fund]') and not pg.query_selector('[data-sort="fund"], [data-sort="heat"]'))
            DV = [x for x in V if x['name'] in ('Ink', 'TermiX')] + [x for x in V if x['name'] not in ('Ink', 'TermiX')]
            for o in DV[:4] if w == 1024 else DV[:2]:
                pg.evaluate("(k)=>{const q=document.getElementById('q'); if(q){q.value='';q.dispatchEvent(new Event('input',{bubbles:true}))}}", o['key'])
                el = pg.query_selector(f'#main [data-open="{o["key"]}"]')
                for stv in ['live', 'ended']:
                    if el: break
                    a = pg.query_selector(f'[data-f="st"][data-v="{stv}"]')
                    if a and a.is_visible(): a.click(); pg.wait_for_timeout(700); el = pg.query_selector(f'#main [data-open="{o["key"]}"]')
                if not el: ok(f'{tag} 找得到 {o["name"]}', False); continue
                el.click(); pg.wait_for_timeout(700); d = pg.inner_text('#drawer')
                st = pg.evaluate("({anl:!!document.querySelector('#drawer .anl'),chk:!!document.querySelector('#drawer [data-chk]'),ver:!!document.querySelector('#drawer .verB'),ring:!!document.querySelector('#drawer .ring'),stepB:!!document.querySelector('#drawer .stepB')})")
                ok(f'{tag} 抽屉 {o["name"]}：只有查证资料（没有评分分析、检查网址、来源标签、来源步骤）', st['ver'] and not st['anl'] and not st['chk'] and not st['ring'] and not st['stepB'] and not BAD.search(d), json.dumps(st) + ' ' + str(BAD.findall(d)))
                dh = pg.evaluate("(document.querySelector('#drawer .dh')||{}).innerText||''")
                ok(f'{tag} 抽屉 {o["name"]}：标题没有来源类型／「潜在」、没有 Polymarket 区块', I['pot'] not in dh and I['stPot'] not in dh and not pg.query_selector('#drawer .pmBox'), dh[:200])
                if o['ver']['auto']['level'] != 'full': ok(f'{tag} 抽屉 {o["name"]}：没有「全自动模组」区块（查证是 {o["ver"]["auto"]["level"]}）', not pg.query_selector('#drawer .modBox'))
                if not o['ver'].get('deadline'): ok(f'{tag} 抽屉 {o["name"]}：查证没有截止日 → 不显示剩几天', not dlre.search(d), dlre.findall(d)[:3])
                pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
            pg.click('nav#tabs a[data-tab="settings"]'); pg.wait_for_timeout(900)
            secs = pg.eval_on_selector_all('.setNav [data-sec]', 'e=>e.map(x=>x.dataset.sec)')
            # 设定页是真正分页：逐一点每个分区检查（不能只看第一页）
            wsets = []; raws = []
            for sc in secs:
                pg.click(f'.setNav [data-sec="{sc}"]'); pg.wait_for_timeout(250)
                wsets += pg.eval_on_selector_all('.setBody [data-set^="w."]', 'e=>e.map(x=>x.dataset.set)'); raws.append(pg.evaluate("document.querySelector('#main').innerText"))
            ok(f'{tag} 设定：没有「值得做的条件」、资料来源／来源状态不在主设定（逐一分区检查）', 'worth' not in secs and 'sources' not in secs and 'diag' not in secs and not wsets, [secs, wsets])
            pg.click('.setNav [data-sec="log"]'); pg.wait_for_timeout(400)
            ok(f'{tag} 设定：资料来源与来源状态移到运行纪录底下', pg.evaluate("(()=>{const a=document.getElementById('s-log'),b=document.getElementById('s-internal');return !!(a&&b&&(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)&&b.querySelector('[data-set=\"s.aioOff\"]'))})()"))
            ok(f'{tag} 设定：首页的来源状态连结（diag）在查证模式开到运行纪录分区', pg.evaluate("(()=>{const a=document.createElement('a');a.dataset.tab='settings';a.dataset.sec='diag';document.body.appendChild(a);a.click();a.remove();return document.querySelector('.setBody')?.dataset.cur})()") == 'log')
            raw = ' '.join(raws)
            ok(f'{tag} 设定：没漏翻译（每个分区）', not re.search(r'\b(?:s|h|g):[a-z]+\.[a-zA-Z]+\b|\bundefined\b|\bpxErr_|\bsyErr_', raw), re.findall(r'\b(?:s|h|g):[a-z]+\.[a-zA-Z]+\b', raw)[:5])
            sw = pg.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
            ok(f'{tag} 没有横向溢出', sw)
    api('set', {'u.region': '', 'u.showBlocked': '', 'w.free': '', 'w.minSrc': '', 'w.fundMin': ''})
    ok('没有 console 错误', not ERR, ERR[:3])
    b.close()
print('TOTAL', len(R), 'FAIL', R.count(False))

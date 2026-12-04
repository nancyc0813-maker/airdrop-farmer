# v1.2.4 新画面实测（真的伺服器＋真的画面，五种语言）：
#  ① 日历主视图＝「到期／可领」清单（今天到期、7 天内到期、可领（含领取截止）、即将开始），没写截止日的写「截止日未知」；月历格子是次要切换、重开还记得
#  ② 发现页 X 热度：有金钥才出现（清单一栏＋卡片一格＋排序），没金钥整栏不显示；24 小时变化 ▲▼
#  ③ 钱包活跃度：没有「参考门槛」；读不完整的数字标 ≥ 和「不完整」
#  ④ 手机宽度（390）：发现页找得到「来源状态」入口，点了开到来源状态／运行纪录
#  ⑤ 投资方追踪预设关（只影响没动过开关的人）；条款版本 2026-12-04.2，第 8 条有 X 热度说明
# 日历／X 热度／钱包的资料用 Playwright 拦截 /api/state 换成固定的测试资料（真实来源每次不一样，测不出边界情况）。
# 跑法：python3 test/v124_ui.py [截图资料夹，选填；不是 /tmp 等专案外的既有资料夹就改用 /tmp/lumao_test_shots；不要传网址，测试会自己开伺服器]（自己开一个测试伺服器在 17916）
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
from datetime import date, timedelta
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); # 截图资料夹：第一个参数是「已经存在的资料夹、而且不在专案里面」才用；看起来像网址、不存在、或在专案里都不用，改存 /tmp/lumao_test_shots（测试不在专案资料夹里产生任何档案）
_a = sys.argv[1] if len(sys.argv) > 1 else ''
SHOT = os.path.abspath(_a) if _a and not re.match(r'^[a-z]+:', _a, re.I) and os.path.isdir(_a) and not os.path.abspath(_a).startswith(ROOT + os.sep) and os.path.abspath(_a) != ROOT else '/tmp/lumao_test_shots'
os.makedirs(SHOT, exist_ok=True)
R = []; ERR = []
def ok(n, c, i=''): R.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(i)[:300]) if i != '' and not c else ''), flush=True)
PORT = 17916; APP = tempfile.mkdtemp(prefix='v124-')
for f in ['server.mjs', 'version.json', 'lib', 'ui', 'assets']:
    (shutil.copytree if os.path.isdir(os.path.join(ROOT, f)) else shutil.copy)(os.path.join(ROOT, f), os.path.join(APP, f))
def start(settings=None):
    os.makedirs(os.path.join(APP, 'data'), exist_ok=True)
    if settings is not None: json.dump(settings, open(os.path.join(APP, 'data', 'settings.json'), 'w'))
    try: os.remove(os.path.join(APP, 'data', 'url.txt'))
    except FileNotFoundError: pass
    p = subprocess.Popen(['node', 'server.mjs'], cwd=APP, env={**os.environ, 'LUMAO_TEST': '1', 'LUMAO_PORT': str(PORT), 'LUMAO_HEADLESS': '1'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        time.sleep(0.5)
        try: u = open(os.path.join(APP, 'data', 'url.txt')).read().strip(); urllib.request.urlopen(u.split('/?')[0] + '/', timeout=2); return p, u
        except urllib.error.HTTPError: return p, u
        except Exception: continue
    return p, ''
def api(U, path, body=None):
    K = U.split('k=')[1]; req = urllib.request.Request(U.split('/?')[0] + '/api/' + path, data=json.dumps(body).encode() if body is not None else None, headers={'x-k': K, 'content-type': 'application/json'})
    return json.load(urllib.request.urlopen(req, timeout=60))
TD = date.today(); D = lambda n: (TD + timedelta(days=n)).isoformat()
def item(key, name, **kw):
    o = {'key': key, 'name': name, 'srcs': ['airdrops.io'], 'links': {}, 'investors': [], 'chains': [], 'types': [], 'status': 'potential', 'ended': False, 'upcoming': False, 'stage': 'confirmed', 'post': '', 'free': None,
         'sc': {'s': 50, 'g': 'B', 'conf': 70, 'parts': [], 'pros': [], 'cons': []}, 'w': {'ok': False, 'pos': False, 'set': False, 'why': []}, 'first': 0}
    o.update(kw); return o
LIST = [item('p_today', 'Alpha Today', ends=D(0)), item('p_week', 'Beta Week', ends=D(3)), item('p_far', 'Gamma Far', ends=D(20)),
        item('p_claim', 'Delta Claim', stage='claim', post='claim', claimFrom=D(-10), ends=D(5)), item('p_claim2', 'Epsilon NoDate', stage='claim', post='claim'),
        item('p_claimold', 'Zeta Old', stage='claimOld', post='claim'), item('p_claimpast', 'Eta Past', stage='claim', post='claim', ends=D(-2)),
        item('p_soon', 'Theta Soon', stage='upcoming', upcoming=True, start=D(10)), item('p_live', 'Iota Trading', stage='tokenLive', post='trading', ends=D(0)),
        item('p_end', 'Kappa Ended', stage='ended', ended=True, ends=D(-5))]
XH = {'at': int(time.time() * 1000), 'busy': False, 'err': '', 'items': {'p_week': {'s': 88, 'n': 40, 'more': False, 'eng': 900, 'kol': 3, 'd24': 12}, 'p_today': {'s': 35, 'n': 9, 'more': False, 'eng': 50, 'kol': 0, 'd24': -4}, 'p_far': {'s': 60, 'n': 20, 'more': True, 'eng': 300, 'kol': 1, 'd24': None}}}
WAL = [{'id': 'w1', 'addr': '0x' + 'ab' * 20, 'label': 'T1', 'chain': {'at': int(time.time() * 1000), 'contracts': [], 'chains': [{'k': 'eth', 'n': 'Ethereum', 'tx': 40, 'txExact': True, 'firstOk': True, 'days': 10, 'weeks': 4, 'months': 2, 'contracts': 5, 'last': int(time.time() * 1000) - 3600e3}, {'k': 'bsc', 'n': 'BSC', 'tx': 1000, 'txExact': False, 'firstOk': False, 'days': 30, 'weeks': 9, 'months': 3, 'contracts': 12, 'last': int(time.time() * 1000) - 7200e3}],
        'act': {'tx': 1040, 'days': 40, 'weeks': 12, 'months': 4, 'contracts': 17, 'chains': 2, 'first': 0, 'ageDays': None, 'last': int(time.time() * 1000) - 3600e3, 'fees': {}, 'firstExact': False, 'txExact': False}}, 'gas': None}]
MODE = {'xh': True}
def patch(route):
    r = route.fetch(); j = r.json()
    j['ver'] = {'enforce': False, 'n': 0, 'updated': ''}; j['list'] = LIST; j['xheat'] = XH if MODE['xh'] else None; j['wallets'] = WAL; j['tokenless'] = []; j['bn'] = []
    route.fulfill(response=r, body=json.dumps(j), headers={**r.headers, 'content-type': 'application/json'})
srv = None
try:
    # ⑤ 投资方追踪预设关：旧使用者手动开过的保留
    srv, U = start({'s.vcOff': 0, 'ui.lang': 'zh'}); ok('伺服器启动（旧使用者手动开过投资方追踪）', bool(U))
    ok('⑤ 旧使用者：手动设过 s.vcOff=0（开着）照样保留', api(U, 'state')['set'].get('s.vcOff') == 0)
    srv.terminate(); srv.wait(5); os.remove(os.path.join(APP, 'data', 'settings.json'))
    srv, U = start({'ui.lang': 'zh'}); S0 = api(U, 'state')
    ok('⑤ 新安装／没动过：投资方追踪预设关（s.vcOff=1），DropsTab／airdrops.io 也照旧预设关', S0['set'].get('s.vcOff') == 1 and S0['set'].get('s.dsOff') == 1 and S0['set'].get('s.aioOff') == 1, S0['set'])
    ok('⑤ 设定里仍然可以自己打开投资方追踪', api(U, 'set', {'s.vcOff': 0})['ok'] and api(U, 'state')['set']['s.vcOff'] == 0 and api(U, 'set', {'s.vcOff': 1})['ok'])
    ok('⑤ 条款版本升到 2026-12-04.2、还没同意（要重新同意）', S0['terms']['v'] == '2026-12-04.2' and S0['terms']['ok'] is False)
    api(U, 'terms', {'v': S0['terms']['v']})
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); W = pg.wait_for_timeout
        pg.on('pageerror', lambda e: ERR.append(str(e))); pg.on('console', lambda m: m.type == 'error' and ERR.append(m.text)); pg.on('dialog', lambda d: d.dismiss())
        pg.route('**/api/state*', patch)
        for lg in ['zh', 'en', 'vi', 'ko', 'ja']:
            pg.set_viewport_size({'width': 1440, 'height': 900}); pg.goto(U); W(2200)
            pg.evaluate("localStorage.removeItem('lm.calv')"); pg.goto(U); W(2200)
            pg.click('[data-lgt]'); W(200); pg.click(f'[data-lang="{lg}"]'); W(700)
            tr = lambda k, a=None: subprocess.run(['node', '-e', f"import('{ROOT}/ui/i18n.mjs').then(m=>process.stdout.write(m.t('{lg}','{k}',{json.dumps(a or {})})))"], capture_output=True, text=True).stdout
            # ① 日历
            pg.click('nav#tabs a[data-tab="cal"]'); W(700)
            sec = lambda s: pg.evaluate("(s)=>{const e=document.getElementById('cd-'+s);return e?{n:+e.querySelector('.cdN').textContent,names:[...e.querySelectorAll('.cdR b')].map(x=>x.textContent),txt:e.innerText}:null}", s)
            ok(f'{lg} ① 日历预设是清单视图（四个分区），不是月历格子', pg.query_selector('.cdGrid') is not None and pg.query_selector('.calG') is None and all(sec(s) for s in ['today', 'week', 'claim', 'soon']))
            a, w7, c, so = sec('today'), sec('week'), sec('claim'), sec('soon')
            ok(f'{lg} ① 今天到期：只有今天截止、还能参加的（已上线的不列）', a['names'] == ['Alpha Today'], a)
            ok(f'{lg} ① 7 天内到期：3 天后那个；20 天后的不列', w7['names'] == ['Beta Week'], w7)
            ok(f'{lg} ① 可领：有日期的排前面；领取截止已过的不列', c['names'][:1] == ['Delta Claim'] and set(c['names']) == {'Delta Claim', 'Epsilon NoDate', 'Zeta Old'}, c)
            ok(f'{lg} ① 可领：写出开放领取日和领取截止日', tr('cdClaimFrom', {'d': D(-10)[5:]}) in c['txt'] and tr('cdClaimEnd', {'d': D(5)[5:]}) in c['txt'], c['txt'])
            ok(f'{lg} ① 可领：没写截止日的标「{tr("cdDlUnk")}」（两个都要有）', c['txt'].count(tr('cdDlUnk')) >= 2, c['txt'])
            ok(f'{lg} ① 即将开始：开始日＋几天后', so['names'] == ['Theta Soon'] and tr('inDays', {'n': 10}) in so['txt'], so)
            ok(f'{lg} ① 每个分区标题有数量', a['n'] == 1 and w7['n'] == 1 and c['n'] == 3 and so['n'] == 1)
            if SHOT and lg in ('zh', 'en'): pg.screenshot(path=f'{SHOT}/cal_list_{lg}_1440.png', full_page=True)
            pg.click('#cd-claim .cdR'); W(500); ok(f'{lg} ① 点一列打开项目详情', pg.is_visible('#drawer') and 'Delta Claim' in pg.inner_text('#drawer')); pg.keyboard.press('Escape'); W(300)
            pg.click('[data-calv="month"]'); W(500); ok(f'{lg} ① 切到月历：月历格子出现、清单不见', pg.query_selector('.calG') is not None and pg.query_selector('.cdGrid') is None)
            pg.goto(U); W(2200); pg.click('nav#tabs a[data-tab="cal"]'); W(600); ok(f'{lg} ① 重开后还记得月历', pg.query_selector('.calG') is not None)
            pg.focus('[data-calv="list"]'); pg.keyboard.press('Enter'); W(500); ok(f'{lg} ① 键盘（Enter）切回清单', pg.query_selector('.cdGrid') is not None)
            # ② 发现页 X 热度
            pg.click('nav#tabs a[data-tab="discover"]'); W(800)
            if pg.query_selector('[data-view="list"]:not(.on)'): pg.click('[data-view="list"]'); W(500)
            hd = pg.evaluate("[...document.querySelectorAll('.tblL thead th')].map(x=>x.textContent.trim())")
            ok(f'{lg} ② 有金钥：清单多一栏「{tr("xCol")}」', tr('xCol') in hd, hd)
            cell = lambda nm: pg.evaluate("([nm,col])=>{const tr=[...document.querySelectorAll('.tblL tbody tr')].find(r=>r.innerText.includes(nm));if(!tr)return null;const i=[...document.querySelectorAll('.tblL thead th')].findIndex(x=>x.textContent.trim()===col);return tr.children[i].innerText.trim()}", [nm, tr('xCol')])
            cw, ct, cf, cn = cell('Beta Week'), cell('Alpha Today'), cell('Gamma Far'), cell('Theta Soon')
            ok(f'{lg} ② 热度分数＋24h 讨论数＋24 小时变化 ▲／▼', cw and cw.startswith('88') and '40' in cw and '▲12' in cw and ct and '▼4' in ct, [cw, ct])
            ok(f'{lg} ② 还没有 24 小时前的纪录：不显示变化；抓不到的项目显示「—」', cf and '▲' not in cf and '▼' not in cf and '20+' in cf and cn == '—', [cf, cn])
            sorts = pg.evaluate("[...document.querySelectorAll('.sortT a')].map(x=>x.dataset.sort)")
            ok(f'{lg} ② 排序多一个「{tr("sXh")}」', 'xh' in sorts, sorts)
            pg.click('.sortT a[data-sort="xh"]'); W(600)
            names = pg.evaluate("[...document.querySelectorAll('.tblL tbody tr')].map(r=>r.querySelector('.pj b').childNodes[0].textContent.trim())")
            ok(f'{lg} ② 照 X 热度排序：88 → 60 → 35，没资料的排后面', names[:3] == ['Beta Week', 'Gamma Far', 'Alpha Today'], names)
            if SHOT and lg in ('zh', 'en'): pg.screenshot(path=f'{SHOT}/disc_xheat_list_{lg}_1440.png')
            pg.click('[data-view="card"]'); W(600)
            chip = pg.evaluate("(()=>{const c=[...document.querySelectorAll('#main .grid .pc')].find(x=>x.innerText.includes('Beta Week'));return c&&c.querySelector('.pcX')?c.querySelector('.pcX').innerText:null})()")
            ok(f'{lg} ② 卡片也有 X 热度一格（分数＋变化）', chip and '88' in chip and '▲12' in chip, chip)
            if SHOT and lg in ('zh', 'en'): pg.screenshot(path=f'{SHOT}/disc_xheat_card_{lg}_1440.png')
            MODE['xh'] = False; pg.goto(U); W(2200); pg.click('nav#tabs a[data-tab="discover"]'); W(700); pg.click('[data-view="list"]'); W(500)
            hd2 = pg.evaluate("[...document.querySelectorAll('.tblL thead th')].map(x=>x.textContent.trim())"); s2 = pg.evaluate("[...document.querySelectorAll('.sortT a')].map(x=>x.dataset.sort)")
            ok(f'{lg} ② 没填金钥：不显示 X 热度栏、没有这个排序、卡片也没有', tr('xCol') not in hd2 and 'xh' not in s2 and pg.query_selector('.pcX') is None and pg.query_selector('.xhC') is None, [hd2, s2])
            pg.click('[data-view="card"]'); W(300); MODE['xh'] = True
            # ③ 钱包活跃度
            pg.click('nav#tabs a[data-tab="wallets"]'); W(700); box = pg.inner_text('.act') if pg.query_selector('.act') else ''
            ok(f'{lg} ③ 活跃度没有「参考门槛」那组进度条', pg.query_selector('.aRef') is None and pg.query_selector('.aB') is None, box)
            ok(f'{lg} ③ 读不完整：交易数标 ≥、标「{tr("aPartial")}」，钱包年龄不显示数字', '≥1040' in box.replace(' ', '') and tr('aPartial') in box and tr('aAgeUnk') in box, box)
            pg.click('.aCh summary'); W(200); tb = pg.inner_text('.aCh table')
            ok(f'{lg} ③ 各链明细：只有没读完整的 BSC 标不完整／≥', '≥1000' in tb.replace(' ', '') and tb.count(tr('aPartial')) == 1, tb)
            if SHOT and lg in ('zh', 'en'): pg.screenshot(path=f'{SHOT}/wallet_act_{lg}_1440.png')
            # ④ 手机宽度：来源状态入口
            pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(U); W(2200); pg.click('nav#tabs a[data-tab="discover"]'); W(700)
            vis = pg.query_selector('#srcDots [data-sec]') is not None and pg.is_visible('#srcDots [data-sec]')
            r = pg.evaluate("(()=>{const e=document.querySelector('#srcDots .srcPill');const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,h:b.height,sw:document.documentElement.scrollWidth}})()")
            ok(f'{lg} ④ 390 宽：发现页看得到「来源状态」、在画面里、没有撑出横向卷轴、点按高度 ≥ 32', vis and r['l'] >= 0 and r['r'] <= 390 and r['sw'] <= 390 and r['h'] >= 32, r)
            if SHOT and lg in ('zh', 'en'): pg.screenshot(path=f'{SHOT}/m390_src_{lg}.png')
            pg.click('#srcDots [data-sec]'); W(600); cur = pg.evaluate("(document.querySelector('.setBody')||{}).dataset?.cur")
            ok(f'{lg} ④ 点了开到设定的来源状态分区', cur == 'diag', cur)
            pg.click('nav#tabs a[data-tab="home"]'); W(600)
            ok(f'{lg} ④ 首页不重复显示（首页有「资料来源」连结）', not pg.is_visible('#srcDots .srcPill') and pg.query_selector('.cxSys a[data-sec="diag"]') is not None)
            pg.click('nav#tabs a[data-tab="cal"]'); W(600)
            if SHOT and lg in ('zh', 'en'): pg.screenshot(path=f'{SHOT}/cal_list_{lg}_390.png', full_page=True)
            ok(f'{lg} ① 390 宽：日历清单单栏、没有横向卷轴', pg.evaluate("document.documentElement.scrollWidth") <= 390 and pg.evaluate("getComputedStyle(document.querySelector('.cdGrid')).gridTemplateColumns.split(' ').length") == 1)
            pg.set_viewport_size({'width': 1440, 'height': 900})
        # ⑤ 条款画面：第 8 条有 X 热度说明
        tm = subprocess.run(['node', '-e', f"import('{ROOT}/ui/i18n.mjs').then(m=>process.stdout.write(JSON.stringify(['zh','en','vi','ko','ja'].map(l=>m.termsOf(l)[7]))))"], capture_output=True, text=True).stdout
        T8 = json.loads(tm); ok('⑤ 五种语言条款第 8 条都加了 X 热度第三方说明', all(('X' in x) and len(x) > 60 for x in T8) and '与 X 无关' in T8[0] and 'not affiliated with X' in T8[1], T8)
        ok('没有 console／页面错误', not ERR, ERR[:3])
        b.close()
finally:
    try: srv.terminate(); srv.wait(5)
    except Exception: pass
    shutil.rmtree(APP, ignore_errors=True)
print('TOTAL', len(R), 'FAIL', R.count(False))

# 版面／可用性回归测试（独立审查 12/4 的检查整理成可重跑的版本）：
#  ① 各页 × 各尺寸 × 五种语言：没有横向卷轴；紧急全停看得到、按得到（不被盖住）
#     尺寸：1920×1080、1440×900、1280×720、1024×768（＝1280 宽开 125%）、853×600（＝1280 宽开 150%）、390×844（手机）
#  ② 发现页清单：「加入」栏在画面里、栏名不直排；1001～1279px 侧栏收成图示窄栏（滑过／键盘聚焦有名称）、≤1439px 筛选在清单上方
#  ③ 缺字：五种语言的字串表跟中文一样齐；画面上不会出现没翻到的字串代号
#  ④ 紧急全停在各种盖版情况都按得到：条款重新同意、3 个批准视窗、详情抽屉、抽屉＋批准视窗（1440／1280／1024／390）；第一次安装的条款视窗不放紧急全停
#  ⑤ 手机：条款视窗按钮不超出画面；批准视窗可以收起，底下的「查看并决定」点得到；首页矩阵完成数栏看得到、有左右滑动提示
#  ⑥ 首页：截止卡只有 1 项时不撑满；已查证卡有阶段副标；1280×125% 有批准视窗时主卡标题、主按钮不断行
#  ⑦ 全部按钮点一遍（不含会结束程式、更新、外部连结、紧急全停）：没有 console／页面错误
#  ⑧ 键盘：Tab 顺序、Enter／空白键换页、/ 跳到搜寻、矩阵空白键打勾、紧急全停与解除
# 跑法：python3 test/v124_layout.py [截图资料夹，选填；不是 /tmp 等专案外的既有资料夹就改用 /tmp/lumao_test_shots；不要传网址，测试会自己开伺服器]（自己开测试伺服器在 17917，自己建测试钱包、项目、任务）
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request, datetime
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); # 截图资料夹：第一个参数是「已经存在的资料夹、而且不在专案里面」才用；看起来像网址、不存在、或在专案里都不用，改存 /tmp/lumao_test_shots（测试不在专案资料夹里产生任何档案）
_a = sys.argv[1] if len(sys.argv) > 1 else ''
SHOT = os.path.abspath(_a) if _a and not re.match(r'^[a-z]+:', _a, re.I) and os.path.isdir(_a) and not os.path.abspath(_a).startswith(ROOT + os.sep) and os.path.abspath(_a) != ROOT else '/tmp/lumao_test_shots'
os.makedirs(SHOT, exist_ok=True)
R = []
def ok(n, c, i=''): R.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(i)[:300]) if i != '' and not c else ''), flush=True)
PORT = 17917; APP = tempfile.mkdtemp(prefix='v124l-')
for f in ['server.mjs', 'version.json', 'lib', 'ui', 'assets']:
    (shutil.copytree if os.path.isdir(os.path.join(ROOT, f)) else shutil.copy)(os.path.join(ROOT, f), os.path.join(APP, f))
def start():
    os.makedirs(os.path.join(APP, 'data'), exist_ok=True); json.dump({'ui.lang': 'zh'}, open(os.path.join(APP, 'data', 'settings.json'), 'w'))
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
I18N = lambda js: subprocess.run(['node', '-e', f"import('{ROOT}/ui/i18n.mjs').then(m=>process.stdout.write(JSON.stringify({js})))"], capture_output=True, text=True).stdout
LANGS = ['zh', 'en', 'vi', 'ko', 'ja']
GATE = {'kind': 'eth_sendTransaction', 'level': 'hard', 'recipeName': 'Tydro deposit', 'from': '0x' + '1' * 40, 'why': ['unlimitedApprove', 'approve'], 'info': {'to': '0x' + '9' * 40, 'sel': '0x095ea7b3', 'bytes': 68, 'spender': '0x' + '8' * 40, 'amount': '115792089237316195423570985008687907853269984665640564039457584007913129639935'}, 'appr': {'sym': 'USDC', 'unlimited': True, 'targetT': ''}, 'needProof': True}
MODS = {}; DLG = {'accept': False}
def patch(route):
    try:
        r = route.fetch(); st = r.json()
        for f in MODS.values(): f(st)
        route.fulfill(response=r, body=json.dumps(st), headers={**r.headers, 'content-type': 'application/json'})
    except Exception: pass  # 分页已经关掉时还在路上的 /api/state：忽略（不是被测程式的错）
ESTOP = """(()=>{const c=[...document.querySelectorAll('.cxEstop,.cxResume,[data-akill="1"]')].filter(e=>{const r=e.getBoundingClientRect();if(!r.width)return false;const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth&&h&&(h===e||e.contains(h))});return c.length})()"""
HS = "document.documentElement.scrollWidth>innerWidth+1"
srv = None
try:
    srv, U = start(); ok('伺服器启动', bool(U)); st = api(U, 'state'); api(U, 'terms', {'v': st['terms']['v']})
    # 测试资料：6 个钱包、3 个项目（任务×钱包）、一个手动项目、一个截止日
    for i, a in enumerate(['0x' + str(n) * 40 for n in range(1, 6)] + ['7Np41oeYqPefeNQEHSv1UDhYrehxin3NStELsSKCm7Kc']): api(U, 'wallets', {'op': 'add', 'addr': a, 'label': f'W-{i + 1:02d}'})
    for _ in range(40):
        L = [o for o in api(U, 'state')['list'] if not o.get('ended') and not o.get('post')]
        if len(L) >= 3: break
        time.sleep(3)
    st = api(U, 'state'); wid = [w['id'] for w in st['wallets']]; picks = L[:3]
    for i, o in enumerate(picks):
        api(U, 'my/add', {'key': o['key']}); api(U, 'my/wallets', {'key': o['key'], 'ids': wid[:5] if i == 0 else wid[:3]})
        for tx, fq in [('Daily check-in', 'daily'), ('Bridge once', 'once')]: api(U, 'my/task', {'key': o['key'], 'text': tx, 'freq': fq})
    api(U, 'my/add', {'name': 'A manually added project with a very very long name for overflow test', 'link': 'https://example.com'})
    api(U, 'my/edit', {'key': picks[0]['key'], 'deadline': (datetime.date.today() + datetime.timedelta(days=2)).isoformat()})
    ok('测试资料建好（钱包 6、我的撸毛 4）', len(api(U, 'state')['wallets']) == 6 and len(api(U, 'state')['my']) == 4)
    # ③ 字串表齐全
    miss = json.loads(I18N("(()=>{const z=new Set(m.keysOf('zh'));const o={};for(const l of ['en','vi','ko','ja']){const s=new Set(m.keysOf(l));o[l]=[...z].filter(k=>!s.has(k)).slice(0,10)}return o})()"))
    ok('③ 英／越／韩／日字串表跟中文一样齐（没有缺 key）', all(not v for v in miss.values()), miss)
    KEYS = set(json.loads(I18N("m.keysOf('zh').filter(k=>/^[a-z][a-zA-Z0-9_]{3,}$/.test(k)&&/[A-Z_]/.test(k))")))
    with sync_playwright() as p:
        b = p.chromium.launch(); ERR = []
        def page(W, H, lang='zh'):
            pg = b.new_page(viewport={'width': W, 'height': H}); pg.on('pageerror', lambda e: ERR.append(str(e))); pg.on('console', lambda m: m.type == 'error' and ERR.append(m.text)); pg.on('dialog', lambda d: d.accept() if DLG['accept'] else d.dismiss()); pg.on('popup', lambda pp: pp.close())
            pg.route('**/api/state*', patch); pg.goto(U); pg.wait_for_timeout(2200)
            if not (pg.evaluate('document.documentElement.lang') or '').lower().startswith(lang): pg.click('[data-lgt]'); pg.wait_for_timeout(200); pg.click(f'[data-lang="{lang}"]'); pg.wait_for_timeout(700)  # 语言存在伺服器端：照目前画面的语言判断，不是指定语言就切（中文也切）
            assert (pg.evaluate('document.documentElement.lang') or '').lower().startswith(lang), 'lang not switched'
            return pg
        go = lambda pg, tab: (pg.evaluate("(t)=>document.querySelector(`nav#tabs a[data-tab=\"${t}\"]`).click()", tab), pg.wait_for_timeout(700))
        rawkey = lambda pg: [k for k in KEYS if re.search(r'(?<![\w.-])' + re.escape(k) + r'(?![\w.-])', pg.evaluate("document.body.innerText"))][:5]
        # ① 各页 × 各尺寸（中文全尺寸；其他语言 1280／1024／390）
        SIZES = [(1920, 1080), (1440, 900), (1280, 720), (1024, 768), (853, 600), (390, 844)]
        for lang in LANGS:
            for W, H in (SIZES if lang == 'zh' else [(1280, 720), (1024, 768), (390, 844)]):
                pg = page(W, H, lang)
                for tab in ['home', 'discover', 'mine', 'cal', 'wallets', 'ledger', 'settings']:
                    go(pg, tab)
                    views = [('list', '[data-view="list"]'), ('card', '[data-view="card"]')] if tab == 'discover' else [('month', '[data-calv="month"]'), ('list', '[data-calv="list"]')] if tab == 'cal' else [('', '')]
                    for vn, sel in views:
                        if sel: pg.click(sel); pg.wait_for_timeout(450)
                        tag = f'{lang} {W}×{H} {tab}{(" " + vn) if vn else ""}'
                        hs = pg.evaluate(HS); es = pg.evaluate(ESTOP); rk = rawkey(pg)
                        ok(f'① {tag}：没有横向卷轴、紧急全停按得到、没有没翻到的字串代号', not hs and es >= 1 and not rk, {'hscroll': hs, 'estop': es, 'raw': rk})
                        if tab == 'discover' and vn == 'list' and W >= 853:  # 手机宽度的清单是表格自己左右卷（跟改版前一样），预设是卡片
                            m = pg.evaluate("""(()=>{const add=[...document.querySelectorAll('.tblL tbody td:last-child')].map(e=>e.getBoundingClientRect()).filter(r=>r.width);const th=[...document.querySelectorAll('.tblL thead th')].filter(t=>t.offsetParent&&t.getBoundingClientRect().height>44).map(t=>t.textContent.trim());const w=document.querySelector('.tblW');return {add:add.length&&add.every(r=>r.right<=innerWidth+1&&r.right<=w.getBoundingClientRect().right+1),tall:th,sortH:Math.max(0,...[...document.querySelectorAll('.sortT a')].map(a=>a.getBoundingClientRect().height))}})()""")
                            ok(f'② {tag}：「加入」栏在画面里、栏名不直排、排序列不压扁', m['add'] and not m['tall'] and m['sortH'] <= 40, m)
                            if SHOT and (W, lang) in [(1024, 'zh'), (1024, 'ja'), (1280, 'vi'), (853, 'zh')]: pg.screenshot(path=f'{SHOT}/L_disc_list_{lang}_{W}.png')
                if W == 1024:
                    r = pg.evaluate("(()=>{const s=document.getElementById('side').getBoundingClientRect();const f=document.querySelector('.flt');return {side:s.width}})()")
                    go(pg, 'discover'); fl = pg.evaluate("(()=>{const f=document.querySelector('.flt').getBoundingClientRect(),t=document.querySelector('.tb').getBoundingClientRect();return f.bottom<=t.top+1})()")
                    pg.hover('nav#tabs a[data-tab="cal"]'); pg.wait_for_timeout(300)
                    tip = pg.evaluate("(()=>{const a=document.querySelector('nav#tabs a[data-tab=\"cal\"]');const s=getComputedStyle(a,'::after');return {txt:s.content,op:s.opacity,lbl:a.innerText.trim()}})()")
                    ok(f'② {lang} 1024（1280×125%）：侧栏收成图示窄栏、滑过显示名称、文字仍给画面阅读器；筛选在清单上方', r['side'] <= 72 and tip['op'] == '1' and len(tip['txt']) > 2 and tip['lbl'] and fl, [r, tip, fl])
                    pg.mouse.move(600, 400); pg.focus('nav#tabs a[data-tab="ledger"]'); pg.keyboard.press('Shift+Tab'); pg.keyboard.press('Tab'); pg.wait_for_timeout(250)
                    ok(f'② {lang} 1024：键盘聚焦也显示名称', pg.evaluate("getComputedStyle(document.activeElement,'::after').opacity") == '1')
                    pg.click('.cxSrch'); pg.wait_for_timeout(300); sw = pg.evaluate("document.querySelector('.cxSrch').getBoundingClientRect().width")
                    ok(f'② {lang} 1024：窄栏的搜寻按下去会展开可以打字', sw > 180 and pg.evaluate("document.activeElement.id") == 'gq', sw)
                    pg.keyboard.press('Escape'); pg.evaluate("document.activeElement.blur()")
                if W == 1280 and H == 720:
                    v = pg.evaluate("document.querySelector('.cxVer').getBoundingClientRect().bottom<=innerHeight&&document.querySelector('.cxSrch').getBoundingClientRect().height>=30")
                    ok(f'⑥ {lang} 1280×720：侧栏搜寻框不被压扁、底部版本号完整', v)
                pg.close()
        # ② 第一屏：≤1439 筛选是清单上方一排横向标签（约 40px），清单第一屏至少看得到 3 列（五种语言）；标签用键盘也能选
        for lang in LANGS:
            for W, H in [(1280, 720), (1024, 768), (1280, 800)]:
                pg = page(W, H, lang); go(pg, 'discover'); pg.click('[data-view="list"]'); pg.wait_for_timeout(500); pg.evaluate('window.scrollTo(0,0)'); pg.wait_for_timeout(200)
                m = pg.evaluate("""(()=>{const f=document.querySelector('.flt').getBoundingClientRect();const rows=[...document.querySelectorAll('.tblL tbody tr')].filter(r=>r.getBoundingClientRect().bottom<=innerHeight).length;const fos=[...document.querySelectorAll('.flt .fo')].filter(e=>e.offsetParent);const tops=new Set(fos.map(e=>Math.round(e.getBoundingClientRect().top)));return {fh:Math.round(f.height),rows,oneRow:tops.size===1,on:document.querySelectorAll('.flt [aria-pressed="true"]').length}})()""")
                ad = pg.evaluate("[...document.querySelectorAll('.tblL tbody td:last-child')].filter(td=>td.querySelector('.addedT')).map(td=>Math.round(td.querySelector('.addedT').getBoundingClientRect().height))")
                ok(f'② {lang} {W}×{H}：「已在清单」那格不断行（只有 ✓、有名称提示）', ad and all(h <= 32 for h in ad) and pg.evaluate("[...document.querySelectorAll('.addedT')].every(e=>e.title&&e.querySelector('.vh'))"), ad)
                ok(f'② {lang} {W}×{H} 发现页清单：筛选是一排横向标签（≤48px、同一列、有目前选中），第一屏至少 3 列', m['fh'] <= 48 and m['oneRow'] and m['on'] >= 1 and m['rows'] >= 3, m)
                if SHOT and lang in ('zh', 'vi') and H != 800: pg.screenshot(path=f'{SHOT}/L2_disc_{lang}_{W}x{H}.png')
                if lang == 'zh' and W == 1280 and H == 720:
                    pg.evaluate('window.scrollTo(0,120)'); pg.wait_for_timeout(200); y0 = pg.evaluate('window.scrollY')
                    el = pg.query_selector('.flt .fo[aria-pressed="false"]'); v = el.get_attribute('data-v'); el.focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(600)
                    ok('② 横向标签：键盘 Tab 到、Enter 选取，选中的标 aria-pressed=true', pg.evaluate("(v)=>{const e=document.querySelector(`.flt .fo[data-v=\"${v}\"]`);return !!e&&e.getAttribute('aria-pressed')==='true'}", v), v)
                    fk = pg.evaluate("(v)=>{const a=document.activeElement;return {same:!!a&&a.matches('.flt .fo')&&a.dataset.v===v,y:scrollY}}", v)
                    ok('② 键盘选完：焦点留在同一个标签、画面没跳回页首', fk['same'] and abs(fk['y'] - y0) <= 2, [fk, y0])
                pg.close()
        pg = page(390, 844); go(pg, 'discover'); m = pg.evaluate("(()=>{const f=document.querySelector('.flt');return {more:f.classList.contains('more'),mask:getComputedStyle(f).maskImage||getComputedStyle(f).webkitMaskImage,sc:f.scrollWidth>f.clientWidth}})()")
        ok('② 390 标签列放不下：右边有渐层提示', m['sc'] and m['more'] and 'gradient' in (m['mask'] or ''), m)
        pg.evaluate("(()=>{const f=document.querySelector('.flt');f.scrollLeft=f.scrollWidth})()"); pg.wait_for_timeout(300)
        ok('② 390 标签列卷到底：渐层消失', not pg.evaluate("document.querySelector('.flt').classList.contains('more')")); pg.close()
        # ⑧ 打字自动切到发现页（不按 Enter）
        pg = page(1440, 900); go(pg, 'wallets'); pg.click('#gq'); pg.keyboard.type('bulk'); pg.wait_for_timeout(1200)
        ok('⑧ 在侧栏搜寻打字（不按 Enter）：自动切到发现页并套用', pg.evaluate("document.querySelector('nav#tabs a.on').dataset.tab") == 'discover' and pg.input_value('#q') == 'bulk' and pg.evaluate("document.activeElement.id") == 'gq')
        pg.fill('#gq', ''); pg.wait_for_timeout(500); pg.close()
        # 窄栏的「有新版」圆点
        def upd(st): st['up'] = {**(st.get('up') or {}), 'available': True, 'latest': '9.9.9'}
        MODS['u'] = upd; pg = page(1100, 768)
        d = pg.evaluate("(()=>{const a=document.querySelector('#verSt a');if(!a)return null;const r=a.getBoundingClientRect();const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {w:r.width,vis:r.width>0&&r.bottom<=innerHeight,hit:!!(h&&a.contains(h)),tip:a.dataset.tip||''}})()")
        pg.hover('#verSt a'); pg.wait_for_timeout(300); op = pg.evaluate("getComputedStyle(document.querySelector('#verSt a'),'::after').opacity")
        ok('窄栏（1100）有新版：底部金色圆点看得到、点得到、滑过显示「有新版」', d and d['vis'] and d['hit'] and '9.9.9' in d['tip'] and op == '1', [d, op])
        if SHOT: pg.screenshot(path=f'{SHOT}/L2_rail_update_1100.png')
        pg.click('#verSt a'); pg.wait_for_timeout(600); ok('点圆点开到设定的版本更新', pg.evaluate("(document.querySelector('.setBody')||{}).dataset?.cur") == 'upd')
        pg.close(); MODS.clear()
        pg = page(1440, 900); ok('1440 没有新版时不显示圆点（版本列照常）', pg.is_visible('#ver')); pg.close()
        # 1920 首页左右留白对称
        pg = page(1920, 1080)
        m = pg.evaluate("(()=>{const d=document.querySelector('.cxDash').getBoundingClientRect(),mn=document.querySelector('#main').getBoundingClientRect();const cs=getComputedStyle(document.querySelector('#main'));const l=d.left-(mn.left+parseFloat(cs.paddingLeft)),r=(mn.right-parseFloat(cs.paddingRight))-d.right;return {l:Math.round(l),r:Math.round(r),w:Math.round(d.width)}})()")
        ok('1920 首页：内容置中，左右留白差 ≤ 2px', abs(m['l'] - m['r']) <= 2, m)
        if SHOT: pg.screenshot(path=f'{SHOT}/L2_home_1920.png')
        pg.close()
        # ④ 紧急全停在盖版情况
        def gates(st): st['auto']['gates'] = [dict(GATE, id='g%d' % i) for i in range(3)]
        def reterms(st): st['terms']['ok'] = False; st['terms']['seen'] = True
        def drawer(pg): go(pg, 'discover'); pg.evaluate("document.querySelector('#main [data-open]').click()"); pg.wait_for_timeout(700)
        for W, H in [(1440, 900), (1280, 720), (1024, 768), (390, 844)]:
            for name, mods, act in [('条款重新同意', {'t': reterms}, None), ('3 个批准视窗', {'g': gates}, None), ('详情抽屉', {}, drawer), ('抽屉＋批准视窗', {'g': gates}, drawer)]:
                MODS.clear(); MODS.update(mods); pg = page(W, H)
                if act: act(pg)
                ok(f'④ {W} {name}：紧急全停看得到、按得到', pg.evaluate(ESTOP) >= 1)
                if name == '3 个批准视窗':
                    m = pg.evaluate("(()=>{const out=[];for(const g of document.querySelectorAll('#gateBar .gate')){const gr=g.getBoundingClientRect();for(const c of g.querySelectorAll('code,pre,.gInfo span')){const r=c.getBoundingClientRect();if(r.width&&r.right>gr.right+1)out.push(c.textContent.slice(0,20))}}return out})()")
                    ok(f'④ {W} 批准视窗：长地址、超长授权数量都在卡片里断行，不超出右缘', not m, m)
                    vx = api(U, 'state')['vault'].get('exists')
                    bt = pg.evaluate("[...document.querySelectorAll('#gateBar [data-vappr]')].map(b=>({dis:b.disabled,why:!!(b.getAttribute('aria-describedby')&&document.getElementById(b.getAttribute('aria-describedby')))}))")
                    ok(f'④ {W} 还没设金库密码：核准钮停用、并指向原因说明', not vx and bt and all(x['dis'] and x['why'] for x in bt), [vx, bt])
                if name == '条款重新同意' and W == 390:
                    m = pg.evaluate("(()=>{const bx=document.querySelector('#termsDlg .tmBox').getBoundingClientRect();return [...document.querySelectorAll('#termsDlg .tmBtns .btn')].every(e=>{const r=e.getBoundingClientRect();return r.left>=bx.left-1&&r.right<=bx.right+1&&r.left>=0})})()")
                    ok('⑤ 390 条款重新同意：两个按钮都在视窗里（不超出左缘）', m)
                    if SHOT: pg.screenshot(path=f'{SHOT}/L_terms_390.png')
                if name == '3 个批准视窗' and W == 390:
                    if SHOT: pg.screenshot(path=f'{SHOT}/L_gate_390_open.png')
                    blocked = pg.evaluate("(()=>{const b=document.querySelector('[data-gfocus]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !(h&&b.contains(h))})()")
                    pg.click('[data-gbtog]'); pg.wait_for_timeout(300)
                    m = pg.evaluate("(()=>{const b=document.querySelector('[data-gfocus]');b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();const h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {hit:!!(h&&b.contains(h)),gates:[...document.querySelectorAll('#gateBar .gate')].filter(g=>g.offsetParent).length,exp:document.querySelector('[data-gbtog]').getAttribute('aria-expanded')}})()")
                    ok('⑤ 390 批准视窗：收起后只剩标题列，底下的「查看并决定」点得到', m['hit'] and m['gates'] == 0 and m['exp'] == 'false', [blocked, m])
                    if SHOT: pg.screenshot(path=f'{SHOT}/L_gate_390_min.png')
                    pg.click('[data-gbtog]'); pg.wait_for_timeout(300); ok('⑤ 390 批准视窗：再按一次展开', pg.evaluate("[...document.querySelectorAll('#gateBar .gate')].filter(g=>g.offsetParent).length") == 3)
                    gh = pg.evaluate("document.getElementById('gateBar').getBoundingClientRect().height/innerHeight"); ok('⑤ 390 批准视窗展开时最多占约 2/3 画面', gh <= 0.66, gh)
                if name == '3 个批准视窗' and W == 1024:
                    m = pg.evaluate("(()=>{const h=document.querySelector('.cxHeroT h2'),b=document.querySelector('.cxRun');const lh=parseFloat(getComputedStyle(h).lineHeight)||30;return {h2lines:Math.round(h.getBoundingClientRect().height/lh),btn:b.getBoundingClientRect().height}})()")
                    ok('⑥ 1024（1280×125%）有批准视窗：主卡标题一行、主按钮不断行', m['h2lines'] <= 1 and m['btn'] <= 44, m)
                    if SHOT: pg.screenshot(path=f'{SHOT}/L_gate_1024.png')
                pg.close()
        MODS.clear()
        # 第一次安装：条款视窗没有紧急全停
        def fresh(st): st['terms']['ok'] = False; st['terms']['seen'] = False; st['auto']['gates'] = []; st['auto']['busy'] = False; st['auto']['batch'] = None; st['auto']['runs'] = []
        MODS['f'] = fresh; pg = page(1440, 900)
        ok('④ 第一次安装（什么都还没跑）：条款视窗不放紧急全停', pg.is_visible('#termsDlg') and not pg.query_selector('#termsDlg [data-akill]'))
        pg.close(); MODS.clear()
        def fresh_busy(st): fresh(st); st['auto']['gates'] = [dict(GATE, id='g0')]
        MODS['f'] = fresh_busy; pg = page(1440, 900)
        ok('④ 条款视窗出现时如果有批准在等：照样放紧急全停', pg.query_selector('#termsDlg [data-akill]') is not None); pg.close(); MODS.clear()
        def gv(st): gates(st); st['vault'] = {**(st.get('vault') or {}), 'exists': True}
        MODS['g'] = gv; pg = page(1440, 900)
        ok('④ 已经设好金库密码：核准钮可以按（没有停用）', pg.evaluate("[...document.querySelectorAll('#gateBar [data-vappr]')].length>0&&[...document.querySelectorAll('#gateBar [data-vappr]')].every(b=>!b.disabled)"))
        pg.close(); MODS.clear()
        # ⑤⑥ 首页细节
        pg = page(390, 844)
        m = pg.evaluate("(()=>{const n=document.querySelector('.cxMx tbody td.num');const r=n.getBoundingClientRect();return {inView:r.right<=innerWidth&&r.left>=0,hint:getComputedStyle(document.querySelector('.cxSwipe')).display!=='none'}})()")
        ok('⑤ 390 首页矩阵：完成数栏看得到、有「左右滑动」提示', m['inView'] and m['hint'], m); pg.close()
        pg = page(1920, 1080)
        m = pg.evaluate("(()=>{const d=document.querySelector('.cxDlC'),x=document.querySelector('.cxMx');const n=d.querySelectorAll('.cxDl').length;return {n,dh:d.getBoundingClientRect().height,mh:x.getBoundingClientRect().height,hint:getComputedStyle(document.querySelector('.cxSwipe')).display}})()")
        ok('⑥ 1920 截止卡只有 1 项：不撑到跟矩阵一样高；放得下时不显示滑动提示', m['n'] >= 1 and m['dh'] < m['mh'] - 40 and m['hint'] == 'none', m)
        subs = pg.evaluate("[...document.querySelectorAll('.cxVpI small')].map(s=>s.textContent.trim())")
        ok('⑥ 已查证卡：每张都有副标（截止日、阶段或类型）', subs and all(subs), subs)
        if SHOT: pg.screenshot(path=f'{SHOT}/L_home_1920.png')
        pg.close()
        T = json.loads(I18N("{a:['zh','en','vi','ko','ja'].map(l=>m.t(l,'bnK_alpha')),q:['zh','en','vi','ko','ja'].map(l=>m.t(l,'cxQHint'))}"))
        ok('⑪ 币安 Alpha 标签＝所有含 Binance Alpha 的公告（不再写「交易赛」）', all(x == 'Binance Alpha' for x in T['a']), T['a'])
        ok('⑦ 批准视窗位置说明跟实际一致（右侧／手机在下方，不是右下角）', '右侧' in T['q'][0] and 'right side' in T['q'][1] and not any(w in T['q'][0] for w in ['右下角']), T['q'])
        # ⑦ 全部按钮点一遍
        EXC = '#quit,#updBtn,#repGo,[data-lang],[data-lgt],a[target=_blank],a[href^="http"],[data-akill],[data-modopen],[data-vop="lock"],#tmAgree'
        Q = """([i,exc,go])=>{const L=[...document.querySelectorAll('button,a,[role=button],[role=link],summary,label.cxDot,input[type=checkbox],select')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&b.height>0&&!e.disabled&&!e.matches(exc)&&!e.closest('#gateBar')});if(!go)return L.length;const e=L[i];if(!e||e.tagName==='SELECT')return null;e.scrollIntoView({block:'center'});e.click();return (e.outerHTML||'').slice(0,80)}"""
        pg = page(1440, 900); tot = 0; e0 = len(ERR)
        for tab in ['home', 'discover', 'mine', 'cal', 'wallets', 'ledger', 'settings']:
            go(pg, tab); n = pg.evaluate(Q, [0, EXC, False])
            for i in range(min(n, 120)):
                try: d = pg.evaluate(Q, [i, EXC, True])
                except Exception: d = None
                if d: tot += 1
                pg.wait_for_timeout(120); pg.evaluate("document.querySelectorAll('dialog[open]').forEach(x=>x.close())"); pg.keyboard.press('Escape'); go(pg, tab)
        ok(f'⑦ 7 页的按钮全部点一遍（{tot} 个）：没有 console／页面错误', tot > 100 and len(ERR) == e0, ERR[e0:e0 + 5]); pg.close()
        # ⑧ 键盘（原审查 kbd.py；3 项照目前实际行为更新：日历预设是清单 .cdWrap、按 / 之前先把焦点移开而不是点画面中间）
        pg = page(1440, 900)
        pg.keyboard.press('Tab'); ok('⑧ 第一个 Tab 到「跳到主要内容」', pg.evaluate("document.activeElement.id") == 'cxSkip')
        seq = []
        for i in range(14): pg.keyboard.press('Tab'); seq.append(pg.evaluate("(document.activeElement.dataset.tab||document.activeElement.id||document.activeElement.className||document.activeElement.tagName)"))
        ok('⑧ Tab 依序经过搜寻、7 个导览', all(x in seq for x in ['gq', 'home', 'discover', 'mine', 'cal', 'wallets', 'ledger', 'settings']), seq)
        pg.focus('nav#tabs a[data-tab="cal"]'); pg.keyboard.press('Enter'); pg.wait_for_timeout(900); ok('⑧ 导览按 Enter 换页（日历，预设是到期／可领清单）', pg.evaluate("document.querySelector('nav#tabs a.on').dataset.tab") == 'cal' and pg.is_visible('.cdWrap'))
        pg.focus('nav#tabs a[data-tab="wallets"]'); pg.keyboard.press(' '); pg.wait_for_timeout(900); ok('⑧ 导览按空白键换页（钱包）', pg.is_visible('.wBook'))
        pg.evaluate("document.activeElement&&document.activeElement.blur()"); pg.keyboard.press('/'); ok('⑧ 按 / 跳到侧栏搜寻', pg.evaluate("document.activeElement.id") == 'gq')
        pg.keyboard.type('bulk'); pg.keyboard.press('Enter'); pg.wait_for_timeout(900); ok('⑧ 侧栏搜寻按 Enter：切到发现并套用搜寻', pg.evaluate("document.querySelector('nav#tabs a.on').dataset.tab") == 'discover' and pg.input_value('#q') == 'bulk')
        pg.fill('#gq', ''); pg.keyboard.press('Enter'); pg.wait_for_timeout(400); pg.click('[data-home]'); pg.wait_for_timeout(900); ok('⑧ 点左上品牌回总览', pg.is_visible('.cxDash'))
        n0 = pg.evaluate("document.querySelectorAll('.cxMx input:checked').length"); el = pg.query_selector('.cxMx label.cxDot.o input')
        if el:
            el.focus(); pg.keyboard.press('Space'); pg.wait_for_timeout(1500); ok('⑧ 矩阵圆点用空白键打勾、存到伺服器', pg.evaluate("document.querySelectorAll('.cxMx input:checked').length") == n0 + 1)
            pg.query_selector('.cxMx label.cxDot.d input').click(); pg.wait_for_timeout(1500)
        pg.click('.cxEstop'); pg.wait_for_timeout(1500); kill = lambda: api(U, 'state')['auto']['kill']
        ok('⑧ 按紧急全停：伺服器 kill=true、顶列改成「已全停＋解除」', kill() is True and pg.is_visible('.cxResume'))
        DLG['accept'] = True; pg.click('.cxResume'); pg.wait_for_timeout(1500)
        ok('⑧ 解除：kill=false、红色按钮回来', kill() is False and pg.is_visible('.cxEstop')); pg.close()
        ok('全程没有 console／页面错误', not ERR, ERR[:5])
        b.close()
finally:
    try: srv.terminate(); srv.wait(5)
    except Exception: pass
    shutil.rmtree(APP, ignore_errors=True)
print('TOTAL', len(R), 'FAIL', R.count(False))

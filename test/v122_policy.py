# v1.2.2 决策实测（真的伺服器＋真的画面，五种语言）：
#  ① 首次启动一定要同意使用条款才能用；同意的版本存在本地；条款更新要重新同意；设定 → 关于可以再看（开源说明、对外连线清单）
#  ② 开源说明：官方 GitHub 可点、版本号读实际值、读不到提交码只显示版本号
#  ③ DropsTab／airdrops.io 预设关（新安装＋旧使用者没动过的）；手动设过的保留；关掉后发现页、诊断、通知照常
#  ④ 受限地区的项目照常显示；地区限制不放功能画面（12/3 决定：写进免责声明），没有警告标签、没有确认视窗
#  ⑤ 只看已查证（预设）／全部：全部才显示未查证项目（小标签「未查证」），不进推荐
#  ⑥ 介面与说明不出现「绕过／规避」这类字眼
# 跑法：python3 test/v122_policy.py（自己开一个测试伺服器在 17915，用 /tmp/t6 的 assets/verified.json）
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); VJ = sys.argv[1] if len(sys.argv) > 1 else '/tmp/t6/assets/verified.json'
R = []; ERR = []
def ok(n, c, i=''): R.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (('  ' + str(i)[:300]) if i != '' and not c else ''), flush=True)
PORT = 17915; APP = tempfile.mkdtemp(prefix='v122-')
for f in ['server.mjs', 'version.json', 'lib', 'ui', 'assets']:
    (shutil.copytree if os.path.isdir(os.path.join(ROOT, f)) else shutil.copy)(os.path.join(ROOT, f), os.path.join(APP, f))
shutil.copy(VJ, os.path.join(APP, 'assets', 'verified.json'))
def start(settings=None):
    os.makedirs(os.path.join(APP, 'data'), exist_ok=True)
    if settings is not None: json.dump(settings, open(os.path.join(APP, 'data', 'settings.json'), 'w'))
    p = subprocess.Popen(['node', 'server.mjs'], cwd=APP, env={**os.environ, 'LUMAO_TEST': '1', 'LUMAO_PORT': str(PORT), 'LUMAO_HEADLESS': '1'}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(60):
        time.sleep(0.5)
        try: u = open(os.path.join(APP, 'data', 'url.txt')).read().strip(); urllib.request.urlopen(u.split('/?')[0] + '/', timeout=2)
        except urllib.error.HTTPError: return p, u
        except Exception: continue
        return p, u
    return p, ''
def api(U, path, body=None):
    K = U.split('k=')[1]; req = urllib.request.Request(U.split('/?')[0] + '/api/' + path, data=json.dumps(body).encode() if body is not None else None, headers={'x-k': K, 'content-type': 'application/json'})
    return json.load(urllib.request.urlopen(req, timeout=60))
BADW = re.compile(r'绕过|繞過|规避|規避|bypass|circumvent|evade|lách|우회|回避|VPN', re.I)
try:
    # ③ 旧使用者：手动设过 s.dsOff=0（自己打开 DropsTab），没动过 s.aioOff／u.showBlocked
    srv, U = start({'s.dsOff': 0, 'ui.lang': 'zh'}); ok('伺服器启动（旧使用者设定档）', bool(U))
    st = api(U, 'state')['set']; ok('旧使用者：手动设过的 DropsTab 开关保留（0＝开着）', st.get('s.dsOff') == 0, st)
    ok('旧使用者：没动过的 airdrops.io 改成预设关、受限地区预设显示', st.get('s.aioOff') == 1 and st.get('u.showBlocked') == 1, st)
    srv.terminate(); srv.wait(); shutil.rmtree(os.path.join(APP, 'data'))
    # 新安装
    srv, U = start({'ui.lang': 'zh'}); S0 = api(U, 'state')  # 画面先用简体中文（这台机器系统语言不是中文）
    ok('新安装（只设了语言）：来源开关照样是预设关', S0['set'].get('s.dsOff') == 1 and S0['set'].get('s.aioOff') == 1)
    ok('新安装：DropsTab、airdrops.io 预设关；受限地区预设显示', S0['set'].get('s.dsOff') == 1 and S0['set'].get('s.aioOff') == 1 and S0['set'].get('u.showBlocked') == 1, S0['set'])
    ok('新安装：还没同意条款', S0['terms']['ok'] is False and S0['terms']['seen'] is False and S0['terms']['v'])
    ok('设定里仍然可以自己打开 DropsTab／airdrops.io', api(U, 'set', {'s.dsOff': 0})['ok'] and api(U, 'state')['set']['s.dsOff'] == 0 and api(U, 'set', {'s.dsOff': 1})['ok'])
    api(U, 'refresh'); t0 = time.time()
    while time.time() - t0 < 150:
        S = api(U, 'state')
        if S.get('at') and not S.get('busy'): break
        time.sleep(3)
    S = api(U, 'state'); dg = S.get('diag') or {}
    ok('来源只剩 DefiLlama／Polymarket 等：更新完成、没有当掉', bool(S.get('at')) and not S.get('busy'), {k: (v.get('n'), v.get('why')) for k, v in dg.items() if isinstance(v, dict)})
    ok('关掉的来源不会去抓（诊断里 DropsTab／airdrops.io 没有资料、也没有错误）', not (dg.get('ds') or {}).get('n') and not (dg.get('aio') or {}).get('n'), dg.get('ds'))
    unv = [o for o in S['list'] if o.get('unv')]; ver = [o for o in S['list'] if o.get('ver')]
    ok('state：有已查证项目，也有其他来源抓到的未查证项目（标 unv）', len(ver) >= 3 and len(unv) >= 1, (len(ver), len(unv)))
    ok('未查证项目不带查证资料、已查证项目不会被标成未查证', all(not o.get('ver') for o in unv) and not any(o.get('unv') for o in ver))
    rep = api(U, 'report'); ok('运行纪录没有错误（来源关掉后诊断／通知流程没坏）', 'logErr' not in json.dumps(rep) and not re.search(r'TypeError|ReferenceError|Cannot read', json.dumps(rep)), json.dumps(rep)[-300:])
    blocked = [o for o in ver if (o['ver'].get('blocked') or []) and o['ver']['status'] == 'listed' and not o.get('ended')]
    api(U, 'set', {'u.region': blocked[0]['ver']['blocked'][0]} if blocked else {})
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900})
        pg.on('pageerror', lambda e: ERR.append(str(e))); pg.on('console', lambda m: m.type == 'error' and ERR.append(m.text)); pg.on('dialog', lambda d: (ERR.append('dialog ' + d.message), d.dismiss()))
        W = pg.wait_for_timeout
        pg.goto(U); W(2500)
        ok('① 首次启动：条款画面盖住整个工具', pg.is_visible('#termsDlg') and pg.evaluate("document.elementFromPoint(innerWidth/2, 40).closest('#termsDlg') !== null"))
        txt = pg.inner_text('#termsDlg'); A = api(U, 'state')['app']
        ok('② 开源说明在最上面、官方 GitHub 是可点的连结', pg.evaluate("(()=>{const b=document.querySelector('#termsDlg .tmBox');return b.firstElementChild.classList.contains('osB')&&!!b.querySelector('.osB a[href=\"https://github.com/nancyc0813-maker/airdrop-farmer\"]')})()"))
        ok('② 版本号读实际值；没有提交码时只显示版本号', ('v' + A['v']) in txt and (A['commit'] == '' and '提交' not in pg.inner_text('.osV') or A['commit'][:7] in txt), [A, pg.inner_text('.osV')])
        ok('① 13 条条款都在、最后是「同意条款」', pg.evaluate("document.querySelectorAll('#termsDlg .tmL li').length") == 13 and '同意条款' in txt and 'AI 编写' in txt and '开源与官方来源' in txt and '未查证信息' in txt)
        ok('② 开源说明有透明说明（会连公开服务、只送公开资讯）', '绝不包含私钥或助记词' in txt)
        pg.keyboard.press('Escape'); W(300); ok('① 按 Esc 关不掉', pg.is_visible('#termsDlg'))
        pg.click('#tmAgree'); W(1500); ok('① 按「我已阅读并同意」后进入工具', not pg.query_selector('#termsDlg') and api(U, 'state')['terms']['ok'] is True)
        saved = json.load(open(os.path.join(APP, 'data', 'terms.json'))); ok('① 同意的版本存在本地 data/terms.json', saved.get('v') == S0['terms']['v'], saved)
        pg.goto(U); W(2000); ok('① 重开不会再问', not pg.query_selector('#termsDlg'))
        json.dump({'v': 'old-version', 'at': 1}, open(os.path.join(APP, 'data', 'terms.json'), 'w')); pg.goto(U); W(2000)
        ok('① 条款更新（本地存的是旧版本）→ 要重新同意、并说明已更新', pg.is_visible('#termsDlg') and pg.is_visible('.tmUpd'))
        pg.click('#tmAgree'); W(1500)
        for lg in ['zh', 'en', 'vi', 'ko', 'ja']:
            pg.click('[data-lgt]'); W(200); pg.click(f'[data-lang="{lg}"]'); W(900)
            pg.click('nav#tabs a[data-tab="settings"]'); W(400); pg.click('.setNav [data-sec="about"]'); W(400)
            ab = pg.inner_text('#s-about')
            ok(f'{lg} 设定 → 关于：开源说明＋对外连线清单（10 类，每类写送出什么；v1.2.3 加 OKX／币安命令列）', pg.is_visible('#s-about .osB') and pg.evaluate("document.querySelectorAll('#s-about .netI').length") == 10 and pg.evaluate("[...document.querySelectorAll('#s-about .netI small')].every(x=>x.textContent.length>6)"))
            pg.click('[data-termsopen]'); W(400)
            ok(f'{lg} 关于：可以重新打开条款（13 条），可以关掉', pg.is_visible('#termsDlg') and pg.evaluate("document.querySelectorAll('#termsDlg .tmL li').length") == 13 and pg.is_visible('#tmClose'))
            allt = pg.inner_text('#termsDlg') + ab; pg.click('#tmClose'); W(300)
            ok(f'{lg} 条款／关于没有漏翻译、没有「绕过／规避」字眼', not re.search(r'\b(tm|os|net)[A-Z]\w+\b|undefined', allt) and not BADW.search(allt), BADW.findall(allt))
            pg.click('.setNav [data-sec="region"]'); W(300); rg = pg.inner_text('#s-region')
            ok(f'{lg} 地区设定：说明缩成「?」、没有「绕过／规避」字眼', pg.query_selector('#s-region .hq') is not None and not pg.query_selector('#s-region .fl .h') and not BADW.search(rg + ' ' + pg.evaluate("[...document.querySelectorAll('#s-region .hq')].map(x=>x.title).join(' ')")))
            pg.click('nav#tabs a[data-tab="discover"]'); W(700)
            if blocked:
                k = blocked[0]['key']; card = pg.query_selector(f'#main [data-open="{k}"]')
                ok(f'{lg} ④ 你所在地区被限制的项目照常显示、卡片上没有地区警告标签', card is not None and not pg.evaluate("(k)=>{const c=document.querySelector(`#main [data-open=\"${k}\"]`);return /🌐/.test(c.innerText)}", k))
                if card: card.click(); W(600); d = pg.inner_text('#drawer')
                ok(f'{lg} ④ 抽屉：不显示地区限制（12/3 决定：合规说明只写进免责声明），没有警告框', card is not None and pg.query_selector('#drawer .verB') and not pg.query_selector('#drawer .warnBox') and pg.query_selector('#drawer .hq') is None)
                pg.keyboard.press('Escape'); W(300)
            hm = pg.inner_text('#main'); ok(f'{lg} 首页没有「先设定地区」之类的合规长句、没有「绕过／规避」', not pg.query_selector('#main .note.warnBox') and not BADW.search(hm))
            ok(f'{lg} ⑤ 预设只看已查证：没有「未查证」项目', pg.evaluate("document.querySelectorAll('#main .unvT').length") == 0 and pg.is_visible('[data-vm="ver"].on'))
        pg.click('[data-lgt]'); W(200); pg.click('[data-lang="zh"]'); W(900)
        pg.click('[data-vm="all"]'); W(900)
        n_unv = pg.evaluate("document.querySelectorAll('#main .unvT').length")
        ok('⑤ 切到「全部」：出现未查证项目，只加一个小标签「未查证」', n_unv >= 1 and pg.evaluate("[...document.querySelectorAll('#main .unvT')].every(x=>x.textContent.trim()==='未查证')"), n_unv)
        ok('⑤ 未查证项目不进「推荐」那一排', pg.evaluate("(()=>{const r=document.getElementById('ftRow');return !r||!r.querySelector('.unvT')})()"))
        pg.goto(U); W(2000); pg.click('nav#tabs a[data-tab="discover"]'); W(1600)  # 等过开页 3 秒那次定时重画再找元素；方向 C：打开后的第一页改成「总览」，「只看已查证／全部」在「发现」页
        ok('⑤ 「全部」的选择重开后还在', pg.is_visible('[data-vm="all"].on') and pg.evaluate("document.querySelectorAll('#main .unvT').length") >= 1)
        u1 = pg.query_selector('#main .pc .unvT')
        if u1: u1.click(); W(600); ok('⑤ 未查证项目的抽屉标题也有「未查证」小标签、没有长段警语', pg.query_selector('#drawer h2 .unvT') is not None and not pg.query_selector('#drawer .warnBox')); pg.keyboard.press('Escape'); W(300)
        pg.click('[data-vm="ver"]'); W(800); ok('⑤ 切回「只看已查证」：未查证项目消失', pg.evaluate("document.querySelectorAll('#main .unvT').length") == 0)
        ok('没有 console 错误、没有跳出确认视窗', not ERR, ERR[:3])
        b.close()
    for lg in ['zh', 'en', 'vi', 'ko', 'ja']:
        out = subprocess.run(['node', '-e', f"import('{ROOT}/ui/i18n.mjs').then(m=>{{const L=m.keysOf('{lg}').map(k=>m.t('{lg}',k)).join('\\n');process.stdout.write(L+m.termsOf('{lg}').join('')+JSON.stringify(m.netOf('{lg}')))}})"], capture_output=True, text=True).stdout
        ok(f'{lg} 全部介面文字：没有「绕过／规避／VPN」这类字眼', not BADW.search(out), BADW.findall(out)[:5])
    rd = open(os.path.join(ROOT, 'README.md'), encoding='utf8').read()
    ok('README：开头有「只认官方网址」＋两把公钥指纹，并附同一份条款（13 条）', rd.index('只认官方网址') < 400 and 'CA:39:1F:E8' in rd and '8E:C5:02:52' in rd and rd.count('\n13. ') >= 2 and not BADW.search(rd))
finally:
    try: srv.terminate(); srv.wait(5)
    except Exception: pass
    shutil.rmtree(APP, ignore_errors=True)
print('TOTAL', len(R), 'FAIL', R.count(False))

# 本地钱包画面测试（Playwright＋真的伺服器＋anvil）：建立金库、批次产生、汇入是隐藏输入、汇出按住显示＋剪贴簿 30 秒清空、
# 上限设定、上锁解锁、自动任务选本地钱包、核准视窗输入密码核准、5 种语言没有漏翻译、没有页面错误。
# 前提：伺服器（LUMAO_TEST=1 LUMAO_PORT=17895 LUMAO_HEADLESS=1 LUMAO_RPC 指到 anvil）在跑、anvil 分叉 BSC 在 8545、测试网站 18995。
import json, re, sys, time, urllib.request
from playwright.sync_api import sync_playwright
APP = sys.argv[1] if len(sys.argv) > 1 else '/tmp/t5'; U = open(APP + '/data/url.txt').read().strip(); K = U.split('k=')[1]; BASE = U.split('/?')[0]
R = []
def ok(n, c, i=''): R.append(c); print(('✅ ' if c else '❌ ') + n + (('  ' + str(i)[:200]) if i != '' else ''), flush=True)
def anvil(m, p): return json.load(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8545', data=json.dumps({'jsonrpc': '2.0', 'id': 1, 'method': m, 'params': p}).encode(), headers={'content-type': 'application/json'})))
KEYRE = re.compile(r'\b(?:[a-z]+[A-Z][A-Za-z]*_?[a-z]*|[sgh]:[a-z.]+|w[A-Z][a-zA-Z_]+|aw_[a-zA-Z]+|undefined|NaN|\{[a-z]\})\b')
WHITE = {'MetaMask', 'PancakeSwap'}
PW = 'ui wallet pass 1'
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1440, 'height': 900}); ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=BASE)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    api = lambda path, body=None: pg.evaluate("async ([p,b,k])=>{const r=await fetch('/api/'+p,{method:b?'POST':'GET',headers:{'x-k':k,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});return r.json()}", [path, body, K])
    W = pg.wait_for_timeout
    pg.goto(U); W(2500); pg.click('[data-lgt]'); pg.click('[data-lang=zh]'); W(600)
    pg.click('nav#tabs a[data-tab="settings"]'); W(800); pg.click('.setNav [data-sec="wallet"]'); W(800)
    ok('设定里有「本地钱包」页', pg.is_visible('#s-wallet') and pg.is_visible('.setNav [data-sec="wallet"].on'))
    ok('没建立金库：显示说明＋风险＋建立按钮', pg.is_visible('[data-vop=create]') and pg.locator('#s-wallet .vRisk li').count() == 3)
    pg.screenshot(path='/tmp/W1_empty.png')
    # 建立
    pg.click('[data-vop=create]'); W(500); d = pg.locator('dialog.vDlg')
    ok('建立：对话框的密码栏是隐藏输入', d.locator('input[name=password]').get_attribute('type') == 'password')
    d.locator('input[name=password]').fill('short'); d.locator('input[name=password2]').fill('short'); d.locator('[data-vok]').click(); W(400)
    ok('建立：密码太短被拒、对话框留着', d.is_visible() and '8' in d.locator('.vErr').inner_text())
    d.locator('input[name=password]').fill(PW); d.locator('input[name=password2]').fill(PW + 'x'); d.locator('[data-vok]').click(); W(400); ok('建立：两次密码不同被拒', d.is_visible())
    d.locator('input[name=password2]').fill(PW); d.locator('[data-vok]').click(); W(2500)
    ok('建立：成功、对话框整个移除（输入过的密码不留在画面）', pg.locator('dialog.vDlg').count() == 0 and api('state')['vault']['unlocked'])
    # 批次产生
    pg.fill('#vGenN', '3'); pg.click('[data-vop=gen]'); W(1500)
    ok('批次产生 3 个：列表出现 3 列', pg.locator('#s-wallet .vTbl tr').count() == 3)
    accts = api('state')['vault']['accts']; W1 = accts[0]['a']
    # 汇入：隐藏输入
    pg.click('[data-vop=import]'); W(400); d = pg.locator('dialog.vDlg')
    ok('汇入：私钥／助记词输入框是隐藏输入', d.locator('input[name=secret]').get_attribute('type') == 'password')
    d.locator('input[name=secret]').fill('0x' + 'zz' * 32); d.locator('[data-vok]').click(); W(500); ok('汇入：格式错 → 显示错误、不回显内容', d.is_visible() and 'zz' not in d.inner_text())
    d.locator('[data-vk]').check(); d.locator('input[name=secret]').fill('test test test test test test test test test test test junk'); d.locator('input[name=count]').fill('2'); d.locator('[data-vok]').click(); W(1500)
    ok('汇入助记词 2 个', pg.locator('#s-wallet .vTbl tr').count() == 5 and any(a['a'] == '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' for a in api('state')['vault']['accts']))
    ok('画面上没有私钥／助记词', 'test test test' not in pg.inner_text('body') and not re.search(r'[0-9a-f]{64}', pg.inner_text('body')))
    pg.screenshot(path='/tmp/W2_list.png', full_page=True)
    # 汇出：按住显示＋复制 30 秒清空
    pg.click(f'[data-vexp="{W1}"]'); W(400); d = pg.locator('dialog.vDlg'); d.locator('input[name=password]').fill('wrong pass 1'); d.locator('[data-vok]').click(); W(1200)
    ok('汇出：密码错 → 不给', d.is_visible() and d.locator('.vErr').is_visible())
    d.locator('input[name=password]').fill(PW); d.locator('[data-vok]').click(); W(1500)
    box = pg.locator('dialog.vDlg [data-hold]'); ok('汇出：先是遮住的', box.is_visible() and '••••' in box.inner_text())
    bb = box.bounding_box(); pg.mouse.move(bb['x'] + 20, bb['y'] + 10); pg.mouse.down(); W(200); shown = box.inner_text(); pg.mouse.up(); W(200); hidden = box.inner_text()
    ok('按住才显示私钥、放开又遮住', re.fullmatch(r'0x[0-9a-f]{64}', shown) is not None and '••••' in hidden, shown[:6])
    pg.screenshot(path='/tmp/W3_export.png')
    pg.click('dialog.vDlg [data-vcopy]'); W(500); clip = pg.evaluate('navigator.clipboard.readText()'); ok('复制：剪贴簿有私钥、显示 30 秒倒数', clip == shown and '30' in pg.locator('dialog.vDlg [data-vcd]').inner_text())
    pg.click('dialog.vDlg [value=cancel]'); W(300); ok('关掉汇出对话框：整个移除', pg.locator('dialog.vDlg').count() == 0)
    W(30500); clip2 = pg.evaluate('navigator.clipboard.readText()'); ok('30 秒后剪贴簿被清空（对话框关了也照清）', clip2.strip() == '', repr(clip2[:8]))
    # keystore 下载
    pg.click(f'[data-vexp="{W1}"]'); W(400); d = pg.locator('dialog.vDlg'); d.locator('[data-vkx=keystore]').check(); d.locator('input[name=password]').fill(PW); d.locator('input[name=ksPassword]').fill('ks pass 12345')
    with pg.expect_download() as dl: d.locator('[data-vok]').click()
    f = dl.value; path = f.path(); ks = json.load(open(path)); ok('汇出 keystore：下载 UTC--…json、v3 scrypt 格式', f.suggested_filename.startswith('UTC--') and ks['version'] == 3 and ks['crypto']['kdf'] == 'scrypt' and ks['address'] == W1[2:].lower())
    # 上限设定（要密码）
    pg.fill('[data-vp=maxTxUsd]', '33'); pg.click('[data-vop=policy]'); W(400); d = pg.locator('dialog.vDlg'); d.locator('input[name=password]').fill(PW); d.locator('[data-vok]').click(); W(1500)
    ok('改上限：输入密码后生效', api('state')['vault']['policy']['maxTxUsd'] == 33)
    ok('记住这台电脑：这个系统（Linux）显示不支援、没有开关', '不支援' in pg.inner_text('#s-wallet') and pg.locator('[data-vop=remember]').count() == 0)
    # 上锁／解锁
    pg.click('[data-vop=lock]'); W(1200); ok('上锁', not api('state')['vault']['unlocked'] and pg.is_visible('[data-vop=unlock]'))
    pg.screenshot(path='/tmp/W4_locked.png')
    pg.click('[data-vop=unlock]'); W(400); d = pg.locator('dialog.vDlg'); d.locator('input[name=password]').fill(PW); d.locator('[data-vok]').click(); W(2000); ok('解锁', api('state')['vault']['unlocked'])
    # 自动任务：选本地钱包、批次勾选、核准视窗
    api('vault/policy', {'password': PW, 'policy': {'allowMainnet': True, 'maxTxUsd': 50, 'maxDayUsd': 200, 'maxGasUsd': 3, 'maxGwei': 50}})
    anvil('anvil_setBalance', [W1, hex(10 ** 18)])
    api('my/add', {'name': 'QuestHub', 'link': 'https://questhub.example'})
    pg.click('nav#tabs a[data-tab="mine"]'); W(1200)
    pg.select_option('[data-aset=wallet]', 'key'); W(1500)
    ok('自动任务：选「本地私钥钱包」→ 出现钱包勾选', api('state')['auto']['set']['wallet'] == 'key' and pg.locator('[data-akaddr]').count() == 5)
    pg.locator('[data-akaddr]').nth(1).check(); W(1200); ok('勾第二个钱包 → 存成批次名单', len(api('state')['auto']['set']['keyAddrs']) == 2)
    pg.locator('[data-akaddr]').nth(1).uncheck(); W(1200)
    rid = api('auto/recipe', {'import': {'key': 'quest', 'name': 'ui-checkin', 'url': 'http://localhost:18995/', 'chain': 56, 'doneText': 'checked in', 'steps': [{'do': 'goto', 'url': 'http://localhost:18995/'}, {'do': 'click', 'el': {'css': '#connect'}}, {'do': 'click', 'el': {'css': '#checkin'}}]}})['id']
    api('auto/run', {'id': rid}); pg.wait_for_selector('#gateBar .gate.key', timeout=60000); W(500)
    g = pg.locator('#gateBar .gate.key'); ok('核准视窗：本地钱包要输入核准码或密码（隐藏输入）', g.locator('[data-gproof]').get_attribute('type') == 'password' and g.locator('[data-vappr]').count() >= 1)
    pg.screenshot(path='/tmp/W5_gate.png')
    g.locator('[data-gate][data-yes="0"]').count() and None
    g.locator('[data-gproof]').fill('wrong-pass-9'); g.locator('[data-vappr]').first.click(); W(1500); ok('核准：密码错 → 提示、视窗还在', pg.locator('#gateBar .gate.key').count() == 1)
    pg.locator('#gateBar [data-gproof]').fill(PW); pg.locator('#gateBar [data-vappr]').first.click()
    st = None
    for i in range(60):
        W(1000); r = api('state')['auto']['runs'][0]
        if r['status'] in ('done', 'parked', 'failed'): st = r; break
    ok('核准：密码对 → 交易上链、任务完成', st and st['status'] == 'done' and st['txs'] and st['txs'][0]['st'] == 'ok', st and (st['status'], st['why'], st.get('note')))
    pg.reload(); W(2000); pg.click('nav#tabs a[data-tab="mine"]'); W(800); pg.evaluate("document.querySelector('.autoT').scrollIntoView()")
    ok('执行纪录显示用哪个钱包', pg.locator('.aRun .aAddr').count() >= 1); pg.screenshot(path='/tmp/W6_runs.png')
    # 紧急全停解除要密码（UI）
    pg.click('[data-akill="1"]'); W(1200); pg.click('[data-akill="0"]'); W(400); d = pg.locator('dialog.vDlg'); ok('解除全停：跳出要金库密码', d.is_visible() and d.locator('input[name=password]').count() == 1)
    d.locator('input[name=password]').fill(PW); d.locator('[data-vok]').click(); W(1500); ok('输入密码后解除', api('state')['auto']['kill'] is False)
    api('vault/unlock', {'password': PW})
    # 5 种语言没漏翻译
    for lg in ['zh', 'en', 'vi', 'ko', 'ja']:
        pg.click('[data-lgt]'); W(200); pg.click(f'[data-lang="{lg}"]'); W(1200); pg.click('nav#tabs a[data-tab="settings"]'); W(600); pg.click('.setNav [data-sec="wallet"]'); W(500)
        txt = pg.inner_text('#s-wallet') + ' ' + pg.inner_text('.setNav'); hits = sorted(set(m for m in KEYRE.findall(txt) if m not in WHITE))
        ok(f'语言 {lg}：本地钱包页没有漏翻译', not hits, hits[:6])
        pg.click('nav#tabs a[data-tab="mine"]'); W(600); txt = pg.inner_text('.autoT'); hits = sorted(set(m for m in KEYRE.findall(txt) if m not in WHITE)); ok(f'语言 {lg}：自动任务面板没有漏翻译', not hits, hits[:6])
        if lg == 'en': pg.click('nav#tabs a[data-tab="settings"]'); W(500); pg.click('.setNav [data-sec="wallet"]'); W(500); pg.screenshot(path='/tmp/W7_en.png')
    # 小萤幕
    pg.set_viewport_size({'width': 1024, 'height': 768}); pg.click('[data-lgt]'); pg.click('[data-lang=zh]'); W(800); pg.click('nav#tabs a[data-tab="settings"]'); W(500); pg.click('.setNav [data-sec="wallet"]'); W(600)
    ok('1024×768：钱包表格没有超出画面', pg.evaluate("(()=>{const t=document.querySelector('#s-wallet');return t.scrollWidth<=t.clientWidth+2})()")); pg.screenshot(path='/tmp/W8_1024.png')
    ok('没有页面错误', not errs, errs[:4])
    b.close()
print(f'wallet_ui: {sum(R)} passed, {len(R) - sum(R)} failed')

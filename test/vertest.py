import json
from playwright.sync_api import sync_playwright
U=open('/tmp/t4/data/url.txt').read().strip(); K=U.split('k=')[1]; R=[]; ERR=[]
def ok(n,c,i=''): R.append(c); print(('PASS ' if c else 'FAIL ')+n+('  '+str(i) if i else ''),flush=True)
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1440,'height':900})
    pg.on('pageerror',lambda e:ERR.append(str(e))); pg.on('console',lambda m:m.type=='error' and ERR.append(m.text))
    api=lambda path,body=None: pg.evaluate("async ([p,b,k])=>{const r=await fetch('/api/'+p,{method:b?'POST':'GET',headers:{'x-k':k,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});return r.json()}",[path,body,K])
    pg.goto(U); pg.wait_for_timeout(4000)
    api('set',{'u.region':'JP','u.showBlocked':0}); pg.reload(); pg.wait_for_timeout(4000)  # 时区会自动推断地区：先固定一个两个项目都没禁止的地区
    names=lambda: pg.evaluate("[...document.querySelectorAll('#main [data-open]')].map(e=>e.dataset.open)")
    S=api('state'); ver={o['key'] for o in S['list'] if o.get('verified')}
    ok('state has 7 verified', len(ver)==7, sorted(ver))
    shown=set(names()); ok('home shows only verified', shown and shown<=ver, sorted(shown-ver))
    ok('featured present', pg.query_selector('#main [data-open="variational"]') is not None)
    pg.click('#main [data-open="variational"]'); pg.wait_for_timeout(800)
    pg.wait_for_timeout(500); d=pg.inner_text('#drawer'); print('VERB', pg.evaluate("!!document.querySelector('#drawer .verB')")); ok('drawer verified box', pg.evaluate("!!document.querySelector('#drawer .verB .verS li')"))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    api('set',{'u.region':'TW'}); pg.reload(); pg.wait_for_timeout(4000)
    shown=set(names()); ok('TW hides variational & predict', 'variational' not in shown and 'predictfun' not in shown, sorted(shown))
    api('set',{'u.showBlocked':1}); pg.reload(); pg.wait_for_timeout(4000)
    shown=set(names()); ok('showBlocked shows again', 'variational' in shown, sorted(shown))
    pg.click('#main [data-open="variational"]'); pg.wait_for_timeout(800); ok('warning shown', pg.evaluate("!!document.querySelector('#drawer .warnBox')")); pg.keyboard.press('Escape'); pg.wait_for_timeout(400); pg.evaluate("document.querySelector('[data-close]')?.click()"); pg.wait_for_timeout(400)
    api('set',{'u.region':'','u.showBlocked':''})
    pg.click('nav#tabs a[data-tab="settings"]'); pg.wait_for_timeout(800); pg.evaluate("document.querySelector('[data-sec=\"region\"]')?.click()"); pg.wait_for_timeout(600); ok('settings region field', pg.query_selector('select[data-set="u.region"]') is not None)
    ok('no console errors', not ERR, ERR[:3])
    b.close()
print('TOTAL',len(R),'FAIL',R.count(False))

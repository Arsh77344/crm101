import sys,json,base64,re
sys.path.insert(0,'qa')
import test as H
from playwright.sync_api import sync_playwright
def stub(route):
    url=route.request.url
    if url.startswith('http://127.0.0.1:9804/'): return route.continue_()
    if 'stub.supabase.co/' not in url:return route.abort()
    data=H.body_for(url,'full')
    if '/auth/v1/user' in url:data=H.USER
    if '/auth/v1/token' in url:data=H.SESSION
    if '/functions/v1/' in url:data={'brand_set':True,'gemini':True,'departments':['sales','marketing','finance','operations','customers']}
    route.fulfill(status=200,content_type='application/json',body=json.dumps(data))
with sync_playwright() as pw:
    b=pw.chromium.launch()
    pg=b.new_page(viewport={'width':1200,'height':850})
    pg.route('**/*',stub)
    pg.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(H.SESSION))
    pg.goto(H.BASE+'/campaigns/',wait_until='networkidle')
    pg.get_by_label('Campaign name',exact=True).fill('Test window')
    pg.get_by_label('Starts',exact=True).fill('2026-12-20')
    pg.get_by_label('Ends',exact=True).fill('2026-12-19')
    pg.get_by_text('Create campaign',exact=True).click()
    pg.get_by_text('Choose an end date',exact=False).wait_for(timeout=4500)
    print('Rejected reversed campaign dates')
    pg.goto(H.BASE+'/pipeline/',wait_until='networkidle')
    pg.get_by_label('Deal name',exact=True).fill('Mock deal')
    pg.get_by_label('Estimated value',exact=True).fill('-12')
    assert not pg.get_by_label('Estimated value',exact=True).evaluate('(el)=>el.checkValidity()')
    print('Blocked negative deal')
    for r in H.ROUTES:
        pg.goto(H.BASE+r+('' if r=='/' else '/'),wait_until='networkidle')
        name=r.strip('/') or 'dashboard'
        if name in ('tasks','settings','integrations','team','automations','meta','competitors','blog','orders'):
            img=pg.screenshot(clip={'x':250,'y':0,'width':950,'height':670},type='jpeg',quality=85)
            txt=base64.b64encode(img).decode()
            for i in range(0,len(txt),6000):print('SHOT_'+name+' '+txt[i:i+6000])
        for w in [1200,320,960]:
            pg.set_viewport_size({'width':w,'height':800})
            issues=pg.evaluate("""() => [document.documentElement.scrollWidth-innerWidth, [...document.querySelectorAll('main button,main select,main input,main textarea')].filter(e=>e.offsetWidth&&!e.labels?.length&&!e.innerText&&!e.getAttribute('aria-label')&&!e.title&&!e.placeholder).map(e=>e.className||e.tagName).slice(0,4)]""")
            if issues[0] or issues[1] and w==1200:print('FINDING',name,w,issues)
        pg.set_viewport_size({'width':1200,'height':850})
    b.close()

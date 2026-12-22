import sys, json
sys.path.insert(0, "qa")
import test as H
from playwright.sync_api import sync_playwright
def stub(route):
    url = route.request.url
    data = H.body_for(url,'full')
    if '/auth/v1/user' in url: data=H.USER
    if '/auth/v1/token' in url: data=H.SESSION
    if '/functions/v1/' in url: data={'brand_set':True,'gemini':True}
    route.fulfill(status=200,content_type='application/json',body=json.dumps(data))
with sync_playwright() as pw:
    b=pw.chromium.launch()
    pg=b.new_page()
    pg.route("**stub.supabase.co/**",stub)
    pg.add_init_script("localStorage.setItem('sb-stub-auth-token', JSON.stringify(%s));" % json.dumps(H.SESSION))
    issues=[]
    for width in [1280,375]:
        pg.set_viewport_size({'width':width,'height':820})
        for r in H.ROUTES:
            pg.goto(H.BASE + r + ('' if r=='/' else '/'),wait_until='networkidle')
            for theme in ['Dark','Light']:
                pg.get_by_role('button',name=theme+' mode',exact=True).click(timeout=4000)
                status=pg.evaluate("""() => [document.documentElement.dataset.theme,document.documentElement.scrollWidth-innerWidth,
                [...document.querySelectorAll('.topbar,.sidebar,.campaign-rail,.measure-grid>div,.category-filter')].filter(e=>!getComputedStyle(e).backdropFilter.includes('blur')).map(e=>e.className), document.querySelectorAll('main h1').length]""")
                if status!=[theme.lower(),0,[],1]: issues.append([width,r,theme,status])
            if r=='/competitors' and width==375:
                pg.locator('.brand-picker button').click()
                assert pg.get_by_label('Find a competitor').is_visible()
                pg.locator('.brand-picker button').click()
                assert not pg.get_by_label('Find a competitor').is_visible()
        print('Theme checks',width,len(H.ROUTES),'pages',issues,flush=True)
    b.close()
    assert not issues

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
    pg.set_default_timeout(6000)
    pg.set_viewport_size({'width':375,'height':820})
    for name in ['tasks','orders','contacts','expenses','payments','returns','shipments','suppliers','companies','products','brands','activities','collections','templates','broadcasts','automations']:
        pg.goto(H.BASE+'/'+name+'/',wait_until='networkidle')
        if not pg.locator('.toolbar .search input').count(): continue
        pg.locator('.toolbar .search input').fill('absolutely-missing-42')
        pg.get_by_text('Clear search and filters',exact=True).click()
        assert not pg.locator('.toolbar .search input').input_value()
        if not pg.get_by_role('button',name='Open',exact=True).count(): continue
        pg.get_by_role('button',name='Open',exact=True).first.click()
        pg.locator('#record-heading').wait_for()
        assert pg.locator('#record-heading').bounding_box()['y'] < 800, name
        assert pg.locator('.panel form .field label').evaluate_all('(ls)=>ls.every(l=>l.control!==null)'),name
        if pg.locator('.panel .btn-danger').count():
            pg.once('dialog', lambda d:d.dismiss())
            pg.locator('.panel .btn-danger').first.click()
            assert pg.locator('#record-heading').is_visible()
        pg.locator('.panel').get_by_text('Cancel',exact=True).first.click()
        pg.locator('#record-heading').wait_for(state='hidden')
        print('Checked',name,flush=True)
    pg.get_by_role('button',name='Search',exact=True).first.click()
    pg.get_by_label('Search pages and records').fill('instagram')
    pg.get_by_label('Search pages and records').press('Enter')
    pg.wait_for_url('**/meta/**')
    print('Search passed')
    b.close()

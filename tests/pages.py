"""Both pages in a real (headless) browser, with a pretend Google Sheet. Needs: pip install playwright pillow, and pdftotext.
Run from anywhere: python3 tests/pages.py"""
import asyncio,subprocess,json,time,base64,os,sys,shutil,tempfile
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
from PIL import Image
WORK=tempfile.mkdtemp();os.chdir(WORK)
Image.effect_noise((3000,2000),80).convert('RGB').save('m.jpg')
MODE={'post':'ok','delay':0,'posts':[],'acts':[]}
ROWS=[{'bill':f'EV-{i:05d}','car':'ابج LEA-1234' if i==1 else 'ABC123','units':5,'rate':100,'amount':500,'payment':'Cash' if i%2 else 'JazzCash','date':'27 Dec 2026','time':'01:00 PM','staff':'علی' if i==1 else 'Ali','phone':'','note':'x'*150 if i==2 else '','photo':'https://drive.google.com/file/d/abcdefghijk1/view','photoId':'abcdefghijk1','iso':time.strftime('%Y-%m-%d')} for i in range(1,5)]
def iso(): return time.strftime('%Y-%m-%d')
async def h(route):
    u=route.request.url; b=json.loads(route.request.post_data or '{}'); a=b.get('action')
    cfg={'rate':100,'currency':'Rs','privatePhotos':True}
    MODE['acts'].append((a,b.get('from'),b.get('to')))
    if a=='admin' and MODE.get('pin')=='bad': return await route.fulfill(json={'ok':False,'error':'Wrong owner PIN.'})
    if a=='photo': return await route.fulfill(json={'ok':True,'data':'data:image/jpeg;base64,'+base64.b64encode(open('m.jpg','rb').read()).decode()})
    if route.request.method=='POST' and not a:
        MODE['posts'].append(b)
        if MODE['post']=='busy': return await route.fulfill(json={'ok':False,'error':'Busy, try again'})
        if MODE['post']=='net': return await route.abort()
    if a=='admin' and MODE['delay']: await asyncio.sleep(MODE['delay'])
    if a=='listExpenses': return await route.fulfill(json={'ok':True,'expenses':[{'id':'aaaaaaa1','date':iso(),'type':'salary','name':'Ali','amount':1000,'note':''}]})
    await route.fulfill(json={'ok':True,'rows':ROWS,'devices':[],'config':cfg,'row':ROWS[0]})
async def main():
    srv=subprocess.Popen([sys.executable,'-m','http.server','8793','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    await asyncio.sleep(1); B='http://localhost:8793/'
    res=[]
    def ok(n,c,v=''): res.append(c); print('PASS' if c else 'FAIL',n,'' if c else v)
    async with async_playwright() as p:
        br=await p.chromium.launch()
        errs=[]
        async def page(w,hh,theme='light',key=True):
            cx=await br.new_context(viewport={'width':w,'height':hh},service_workers='block',color_scheme=theme,accept_downloads=True)
            await cx.route('https://script.google.com/**',h);await cx.route('https://fonts.*/**',lambda r:r.abort());await cx.route('https://drive.google.com/**',lambda r:r.abort())
            await cx.add_init_script("localStorage.setItem('ev_key',JSON.stringify('testkey123'))")
            pg=await cx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:errs.append(m.text) if 'Content Security Policy' in m.text else None)
            pg.on('dialog',lambda d:asyncio.ensure_future(d.accept()))
            return cx,pg
        async def fill(pg,car='XYZ9'):
            await pg.fill('#car',car);await pg.fill('#units','5');await pg.set_input_files('#photoInput','m.jpg');await pg.wait_for_selector('#preview:not(.hidden)')
        cx,pg=await page(390,844)
        await pg.goto(B+'index.html');await pg.click('#btnHomeNew');await fill(pg)
        MODE['post']='ok';await pg.click('#btnSave');await pg.wait_for_selector('#veil:not(.hidden)')
        ok('normal save',await pg.inner_text('#rTitle')=='Bill saved' and await pg.evaluate("obAll().then(a=>a.length)")==0)
        await pg.click('#btnNext');await pg.wait_for_timeout(800);await fill(pg,'AAA1');MODE['post']='busy';MODE['posts']=[];await pg.click('#btnSave');await pg.wait_for_selector('#veil:not(.hidden)')
        ok('busy reply keeps bill',await pg.evaluate("obAll().then(a=>a.length)")==1 and await pg.inner_text('#rTitle')=='Saved on this phone')
        await pg.click('#btnNext');MODE['post']='ok';await pg.evaluate("flush(true)");await pg.wait_for_timeout(500)
        ids={x['id'] for x in MODE['posts']}
        ok('same id resent and cleared',len(ids)==1 and len(MODE['posts'])==2 and await pg.evaluate("obAll().then(a=>a.length)")==0,MODE['posts'] and len(ids))
        ok('no queue fields sent',not ({'tries','next','error'}&set(MODE['posts'][-1])))
        await fill(pg,'BBB2');MODE['post']='net';await pg.click('#btnSave');await pg.wait_for_selector('#veil:not(.hidden)');await pg.click('#btnNext')
        MODE['posts']=[];await pg.evaluate("flush(true)");await pg.evaluate("flush()");await pg.wait_for_timeout(300)
        ok('failed upload backs off',len(MODE['posts'])==1,len(MODE['posts']))
        MODE['post']='ok';await pg.evaluate("flush(true)");await pg.wait_for_timeout(300);ok('uploads later',await pg.evaluate("obAll().then(a=>a.length)")==0)
        await pg.fill('#units','1,000');ok('units 1,000',await pg.evaluate('units()')==1000)
        await pg.fill('#units','12,5');ok('units 12,5',await pg.evaluate('units()')==12.5)
        await pg.fill('#units','');await pg.type('#units','1,000');ok('typed 1,000',await pg.evaluate('units()')==1000)
        await pg.click('nav button[data-tab=today]');await pg.wait_for_selector('#todayList a')
        await pg.click('#todayList a >> nth=0');await pg.wait_for_selector('#lb:not(.hidden)');ok('staff photo viewer',(await pg.get_attribute('#lbImg','src')).startswith('data:'))
        await pg.click('#lbClose');await cx.close()
        cx,pg=await page(390,844)
        async def login():
            await pg.fill('#pinIn','1234');await pg.click('#btnLogin');await pg.wait_for_selector('#portal:not(.hidden)')
        await pg.goto(B+'admin.html');await login()
        await pg.wait_for_timeout(1500)
        ok('private photo thumbnail falls back',(await pg.get_attribute('#grid img >> nth=0','src')).startswith('data:'))
        await pg.click('#grid .ph >> nth=0');await pg.wait_for_timeout(600);ok('full photo falls back',(await pg.get_attribute('#lbImg','src')).startswith('data:'));await pg.click('#lbClose')
        MODE['acts']=[];await pg.click('#btnRefresh');await pg.wait_for_timeout(700)
        ok('today loads month once',len([a for a in MODE['acts'] if a[0]=='admin'])==1,MODE['acts'])
        ok('today filtered from month',await pg.inner_text('#sTotal')=='Rs 2,000')
        await pg.click('#lnkApp');await pg.wait_for_url(B);await pg.click('nav button[data-link]');await pg.wait_for_timeout(1000)
        ok('admin asks PIN after Billing',await pg.is_visible('#loginCard') and not await pg.is_visible('#portal'))
        await login();await pg.reload();await pg.wait_for_timeout(1000);ok('reload asks PIN',await pg.is_visible('#loginCard'))
        await login();await pg.wait_for_timeout(500)
        MODE['delay']=2;await pg.click('#btnRefresh');await pg.wait_for_timeout(300);await pg.evaluate("document.getElementById('btnLock').click()");await pg.wait_for_timeout(3000)
        ok('stays locked',not await pg.is_visible('#portal'));MODE['delay']=0
        ok('synced salaries removed',await pg.evaluate("localStorage.getItem('ev_expenses2')")=='[]')
        MODE['acts']=[];MODE['pin']='bad';await pg.fill('#pinIn','9999');await pg.click('#btnLogin');await pg.wait_for_timeout(800)
        ok('wrong PIN sends one request',len(MODE['acts'])==1,MODE['acts']);MODE['pin']=''
        await login();await pg.wait_for_timeout(800);ok('salaries come back after login',await pg.inner_text('#sSal')=='Rs 1,000')
        await pg.click('#btnMenu');await pg.click('#btnPrice');await pg.fill('#newRate','1,000');await pg.fill('#pricePin','123');ok('admin price 1,000',await pg.evaluate("parseNum(document.getElementById('newRate').value)")==1000);await pg.click('#btnPriceCancel')
        await pg.select_option('#payF','Cash');await pg.click('#btnCsv')
        async with pg.expect_download() as d: await pg.click('#repPdf')
        await (await d.value).save_as('r2.pdf')
        t=subprocess.run(['pdftotext','-layout','r2.pdf','-'],capture_output=True,text=True).stdout
        ok('PDF follows filter','Sales (2)' in t and 'Rs 2,000' not in t.split('Month summary')[0] and 'Cash only' in t,t[:600])
        await cx.close()
        for w,hh,th in [(320,568,'light'),(390,844,'dark'),(768,1024,'light'),(844,390,'light'),(1280,800,'light')]:
            for name in ('index','admin'):
                cx,pg=await page(w,hh,th);await pg.goto(B+name+'.html')
                if name=='admin': await login()
                await pg.wait_for_timeout(700)
                ov=await pg.evaluate("document.documentElement.scrollWidth-innerWidth")
                ok(f'layout {name} {w}',ov<=0,ov)
                await cx.close()
        ok('no page errors or blocked scripts',not errs,errs)
        await br.close()
    srv.terminate(); shutil.rmtree(WORK,True); print(sum(res),'passed',len(res)-sum(res),'failed'); sys.exit(0 if all(res) else 1)
asyncio.run(main())

"""The app must still open with no internet, and a change to the code must show up without reinstalling.
Run: python3 tests/offline.py"""
import asyncio,threading,http.server,functools,os,sys,shutil,tempfile
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE=os.path.join(tempfile.mkdtemp(),'site');shutil.copytree(ROOT,SITE,ignore=shutil.ignore_patterns('.git','tests'))
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_GET(self):  # like Cloudflare: /admin.html is sent on to /admin
        p=self.path.split('?')[0]
        if p=='/admin.html': self.send_response(307);self.send_header('Location','/admin');self.end_headers();return
        if p=='/admin':
            b=open(os.path.join(SITE,'admin.html'),'rb').read();self.send_response(200);self.send_header('Content-Type','text/html');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b);return
        return super().do_GET()
async def main():
    s=http.server.ThreadingHTTPServer(('localhost',8792),functools.partial(H,directory=SITE));threading.Thread(target=s.serve_forever,daemon=True).start()
    res=[];B='http://localhost:8792/'
    def ok(n,c,v=''): res.append(bool(c)); print('PASS' if c else 'FAIL',n,'' if c else v)
    async with async_playwright() as p:
        br=await p.chromium.launch()
        cx=await br.new_context(bypass_csp=True)   # only so the test itself may run code; pages.py checks the security policy
        await cx.route('https://fonts.*/**',lambda r:r.abort());await cx.route('https://script.google.com/**',lambda r:r.abort())
        pg=await cx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
        await pg.goto(B+'index.html');await pg.wait_for_function('navigator.serviceWorker.controller!==null');await pg.wait_for_timeout(1500)
        await cx.set_offline(True)
        for u in ['index.html','admin.html','admin']:
            try:
                await pg.goto(B+u,timeout=5000)
                ok('offline '+u+' opens with its code',await pg.evaluate("typeof api==='function' && getComputedStyle(document.body).margin==='0px'"))
            except Exception as e: ok('offline '+u,False,str(e).split('\n')[0])
        await cx.set_offline(False)
        with open(os.path.join(SITE,'common.js'),'a') as f: f.write('\nwindow.NEW_CODE=1;\n')
        os.utime(os.path.join(SITE,'common.js'),(2e9,2e9))
        await pg.goto(B+'index.html');ok('changed code is used at once',await pg.evaluate('window.NEW_CODE===1'))
        await pg.wait_for_timeout(500);await cx.set_offline(True);await pg.goto(B+'index.html');ok('and is kept for offline',await pg.evaluate('window.NEW_CODE===1'))
        ok('no page errors',not errs,errs)
        await br.close()
    s.shutdown();shutil.rmtree(os.path.dirname(SITE),True)
    print(sum(res),'passed',len(res)-sum(res),'failed');sys.exit(0 if all(res) else 1)
asyncio.run(main())

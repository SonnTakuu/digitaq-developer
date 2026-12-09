"""Optional real-ui.mjs comparison driver. No CSS, injected UI, or substituted responses."""
import hashlib, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

j=json.load(sys.stdin); out=Path(j['out']); side=j['compare']; url=j['url']; rows=[]
with sync_playwright() as pw:
    b=pw.webkit.launch()
    try:
        for theme in ('light','dark'):
            c=b.new_context(viewport={'width':1200,'height':850},device_scale_factor=1,color_scheme=theme,service_workers='block')
            c.add_cookies([{'name':'nweb_sid','value':j['cookie'].split('=',1)[1],'url':url,'httpOnly':True}]); p=c.new_page(); held=[]
            def route(r):
                if not r.request.url.startswith(url+'/'): r.abort()
                elif side=='after' and r.request.url.endswith('/parts/1') and not held: held.append(r)  # Release after screenshot; no response is faked.
                else: r.continue_()
            c.route('**/*',route)
            doc=p.goto(url+'/chat/list/~c/'+j['cid'],wait_until='domcontentloaded'); assert hashlib.sha256(doc.body()).hexdigest()==j['documentSHA']
            p.wait_for_function('cid=>typeof CH!=="undefined" && CH.cur===cid && baBarOn() && API.live',arg=j['cid']); p.locator('#imadd').wait_for(); p.wait_for_timeout(750)
            with p.expect_file_chooser() as chooser: p.locator('#imadd').click()
            chooser.value.set_files(str(Path(j['temp'])/'large.mp4'))
            if side=='before':
                p.wait_for_function('()=>baList("imta").length===0 && document.querySelector(".bamsg.err")?.textContent===t("ba.e.videoBig")');assert p.evaluate('CFG.chat.maxVideoBytes')==100_000_000
            else:
                p.wait_for_function('()=>baList("imta")[0]?.p>0 && document.querySelector("[data-baprogress]")')
                for _ in range(100):
                    if held: break
                    p.wait_for_timeout(50)
                assert held, 'part 1 was not paused'
            p.evaluate('document.fonts.ready'); p.wait_for_timeout(350)
            s=p.locator('#batr-b .bamsg'); rect=s.bounding_box(); assert rect and 0<=rect['x'] and rect['x']+rect['width']<=1200 and 0<=rect['y'] and rect['y']+rect['height']<=850
            assert s.evaluate('(e)=>{let r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}')
            fn=f'upload-{side}-{theme}.png';p.screenshot(path=out/fn)
            rows.append(dict(side=side,theme=theme,mediaDark=p.evaluate('matchMedia("(prefers-color-scheme:dark)").matches'),documentSHA=j['documentSHA'],fileSHA=j['large']['sha256'],fileBytes=j['large']['probe']['format']['size'],engine=b.browser_type.name,version=b.version,viewport=p.viewport_size,status=s.inner_text(),statusRect=rect,filename=fn))
            if held:
                held[0].continue_(); p.wait_for_function('()=>baList("imta")[0]?.st==="ok"',timeout=90000)
            c.close()
    finally: b.close()
(out/f'upload-{side}.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2))

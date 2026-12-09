import sys,json,hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
j=json.load(sys.stdin); temp,out=Path(j['temp']),Path(j['out']); url=j['url']
with sync_playwright() as pw:
 b=pw.webkit.launch(); ctx=b.new_context(viewport={'width':1200,'height':850},service_workers='block');ctx.set_default_timeout(12000)
 ctx.add_cookies([{'name':'nweb_sid','value':j['cookie'].split('=',1)[1],'url':url,'httpOnly':True}]);p=ctx.new_page()
 # Block all external origins; neither API nor HTML responses are mocked.
 ctx.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url+'/') else r.abort())
 try:
  doc=p.goto(url+'/chat/list/~c/'+j['cid'],wait_until='domcontentloaded');assert hashlib.sha256(doc.body()).hexdigest()==j['documentSHA'];p.locator('#imta').wait_for();p.wait_for_function('cid=>typeof CH!=="undefined" && CH.cur===cid && baBarOn()',arg=j['cid'])
  for i,(text,name) in enumerate([('T232 text',None),('','image.png'),('T232 mixed','image.png'),('','normal.mp4'),('','large.mp4')]):
   if text:p.locator('#imta').fill(text)
   if name:
    with p.expect_file_chooser() as choice:p.locator('#imadd').click()
    choice.value.set_files(str(temp/name));p.locator('#baSendB').click()
   else:p.locator('#imgo').click()
   p.wait_for_function('()=>CH.out.length===0 && baList("imta").length===0 && !document.querySelector("#imta").value',timeout=90000)
   p.screenshot(path=out/f'webkit-{i}.png');print('UI settled',i,flush=True)
 except Exception:
  print('UI state:',p.evaluate('''()=>({path:location.pathname,text:document.body.innerText.slice(-800),cur:typeof CH==='undefined'?null:CH.cur,errors:document.querySelector('.bamsg')?.innerText})'''));p.screenshot(path=out/'webkit-diagnostic.png');raise
 finally:b.close()

import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser(description='Exercise real menu buttons against a seeded local preview.')
parser.add_argument('--base',required=True)
parser.add_argument('--credentials',type=Path,required=True)
parser.add_argument('--nweb-path',default='/nweb/index.html')
parser.add_argument('--out',type=Path,required=True)
args=parser.parse_args()
BASE=args.base.rstrip('/')
args.out.mkdir(parents=True,exist_ok=True)
creds=json.loads(args.credentials.read_text())
results=[]
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,channel='chrome')
 for width in (1280,393):
  g=b.new_page(viewport={'width':width,'height':820},service_workers='block');g.set_default_timeout(30000)
  errors=[];g.on('pageerror',lambda e:errors.append(str(e)))
  def go(path):
   g.goto(BASE+path);g.reload();g.wait_for_timeout(650)
  def check(name,sel,menu='#chm',open_expr=None,close_expr=None):
   g.evaluate("Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))")
   button=g.locator(sel).first
   op=open_expr or f'!document.querySelector({json.dumps(menu)}).hidden && getComputedStyle(document.querySelector({json.dumps(menu)})).opacity === "1"'
   cl=close_expr or f'document.querySelector({json.dumps(menu)}).hidden && getComputedStyle(document.querySelector({json.dumps(menu)})).opacity === "0"'
   def tap():
    if menu=='#vqm':
     if g.locator('#watch').evaluate('e=>e.classList.contains("q")'):
      g.locator('#vhost').click(position={'x':10,'y':100})
      g.wait_for_function("!document.querySelector('#watch').classList.contains('q')")
     r=button.bounding_box();g.mouse.click(r['x']+r['width']/2,r['y']+r['height']/2)
    else:button.click()
   tap();g.wait_for_function(op)
   try: tap()
   except Exception:
    g.screenshot(path=str(args.out/'matrix-failure.png')); print(g.locator(menu).evaluate('e=>({hidden:e.hidden,html:e.innerHTML,rect:e.getBoundingClientRect().toJSON()})')); print(button.bounding_box()); raise
   g.wait_for_function(cl)
   tap();g.wait_for_function(op);g.keyboard.press('Escape');g.wait_for_function(cl)
   tap();g.wait_for_function(op)
   # Choose a real point outside the menu and trigger, no forced DOM click.
   point=g.evaluate('''sel=>{let m=document.querySelector(sel),a=m._anchor;for(let y=12;y<innerHeight;y+=55)for(let x=12;x<innerWidth;x+=55){let e=document.elementFromPoint(x,y);if(e&&!m.contains(e)&&(!a||!a.contains(e))&&!e.closest('[data-chm],#ttl,[data-w=qual],[data-w=more],[data-w=subs]'))return{x,y}}}''',menu)
   g.mouse.click(point['x'],point['y']);g.wait_for_function(cl)
   results.append({'width':width,'name':name,'toggle':True,'escape':True,'outside':True});(args.out/'menu-results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2));print(width,name,'PASS',flush=True)
  g.goto(BASE+'/');assert g.request.post(BASE+'/api/auth/signin',data=creds,headers={'origin':BASE}).ok
  go('/?cb=1');check('Developer/全部项目','#cbProjectName');check('Developer/全部通道','#cbChanBtn')
  n=args.nweb_path+'?demo=1&cbsim=0&pjsim=0'
  go(n);check('NWEB/标题','#ttl','#menu')
  go(n);check('NWEB/动态加号','#fab')
  go(n);check('NWEB/动态更多','[data-pmenu]')
  go(n);check('NWEB/反应选择','[data-rxadd]')
  g.locator('[data-pcm="co1-a"]').first.click();g.wait_for_timeout(350)
  check('NWEB/评论更多','#ov [data-cmm]');check('NWEB/共同编辑添加照片','#ov [data-coe="add"]')
  go(n);g.locator('#ibtn').click();check('NWEB/收件箱更多','[data-ibm]')
  go(n+'#/posts/tags');check('NWEB/标签更多','[data-tgm]')
  go(n+'#/videos/home');check('NWEB/视频推荐更多','[data-rcm]')
  go(n+'#/videos/lib/l3');check('NWEB/媒体库排序','[data-vb4m]')
  go(n+'#/videos/home/~watch/m5');check('NWEB/视频画质','#vqual','#vqm')
  go(n+'#/videos/home/~watch/m5');g.locator('#vqual').click()
  g.locator('#vqm').evaluate('e=>e.scrollTop=e.scrollHeight')
  g.locator('#vqm [data-q="480p"]').click()
  assert g.locator('#vqual').inner_text()=='480p'
  assert g.locator('#vqm').evaluate('e=>e.hidden')
  go(n+'#/chat/list');check('NWEB/聊天筛选','#imttl');check('NWEB/新建项目','#imn')
  g.locator('[data-cbent]').first.click();g.wait_for_timeout(350)
  check('NWEB/看板筛选项目','#cbpjb')
  # Retain the actual DOM inventory for the remaining contexts.
  (args.out/f'chat-buttons-{width}.json').write_text(json.dumps(g.locator('button:visible').evaluate_all('(es)=>es.filter(e=>e.closest("#chat")).map(e=>[e.id,e.dataset,e.innerText])'),ensure_ascii=False,indent=2))
  assert not errors,errors
  g.close()
 b.close()
(args.out/'menu-results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))

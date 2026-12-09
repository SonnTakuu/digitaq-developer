"""Browser regression: a waiting-card reply while the advisor remains selected."""
import argparse
import json
import subprocess
import os
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser()
p.add_argument('fixture', type=Path)
p.add_argument('web', type=Path)
p.add_argument('out', type=Path)
p.add_argument('--legacy', action='store_true')
a = p.parse_args()
f = json.loads(a.fixture.read_text())
base = f['base']
assert base.startswith('http://127.0.0.1:')
a.out.mkdir(exist_ok=True)
image = a.out / 'sample.png'
im = Image.new('RGB', (420, 240), '#234a67')
ImageDraw.Draw(im).text((24, 96), 'T-184 local screenshot', fill='white')
im.save(image)
second = a.out / 'detail.png'
im.putpixel((0, 0), (200, 0, 0))
im.save(second)
token = a.out / '.pm-token'
token.touch(mode=0o600, exist_ok=False)
token.write_text(f['token'])
failures = []
try:
 with sync_playwright() as pw:
  browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'), args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
  for i, (w, h) in enumerate([(402, 874), (1280, 820)], 1):
   ctx = browser.new_context(viewport={'width': w, 'height': h}, locale='zh-CN', service_workers='block', is_mobile=i==1, has_touch=i==1, permissions=['microphone'])
   def intercept(route):
    url = route.request.url
    if not url.startswith(base+'/'):
     route.abort()
    elif route.request.resource_type == 'document':
     route.fulfill(path=a.web, content_type='text/html')
    else:
     path = url.split('?',1)[0][len(base)+1:]
     local = a.web.parent / path
     if not path.startswith('api/') and local.is_file(): route.fulfill(path=local)
     else: route.continue_()
   ctx.route('**/*', intercept)
   def api(path):
    r = ctx.request.get(base + path)
    assert r.ok, (path, r.status)
    return r.json()
   assert ctx.request.post(base+'/api/auth/signin', data={k:f[k] for k in ('username','password')}).ok
   page = ctx.new_page()
   requests = []
   page.on('response', lambda r: requests.append((r.request.method, r.url, r.status)) if '/api/chat/conversations/' in r.url and r.request.method=='POST' else None)
   page.goto(base+'/chat/list?lang=zh')
   page.wait_for_function('typeof cfOn === "function" && cfOn() && CFS.loaded && document.querySelector("#cbB")')
   # The desktop sidebar has direct rows; the narrow layout uses the conversation menu.
   advisor = page.locator('[data-svconv="adv:'+f['advisor']+'"]:visible').first
   if not advisor.is_visible():
    page.locator('#cbcb').click(button='right')
   advisor.click()
   page.wait_for_function('id => CH.cur === id && !!document.querySelector("#cbB")', arg=f['advisor'])
   tid = f'T-{i:03}'
   board = page.locator(f'[data-cbtix="{tid}"]:visible').first
   if not board.is_visible():
    page.evaluate('cbChat(false)')
   board.click()
   page.wait_for_function('([id, tid]) => CH.cur === id && CB.det === tid', arg=[f['advisor'], tid])
   page.locator('[data-cbfix]:visible').first.click()
   if a.legacy:
    tx = '旧网页：请修改这张卡'
    page.locator('#cbsy').fill(tx)
    with page.expect_response(lambda r: r.request.method=='POST' and r.url.endswith('/messages')) as sent:
     page.locator('#cbsyb').click()
    response = sent.value
    assert '/'+f['advisor']+'/' in response.url and response.status == 201, (response.url, response.status)
    msg = response.json()['message']
    assert msg['conversationId'] == f['home'] and msg['text'] == tx
    detail = api('/api/collab/tickets/'+tid)
    lines = [x for x in detail['lines'] if x['who']=='owner']
    assert len(lines)==1 and lines[0]['text']==tx and lines[0]['convUid']==f['home']
    assert lines[0]['ctx']=={'kind':'card','id':detail['cards'][0]['id']}
    assert not any(x.get('text')==tx for x in api('/api/chat/conversations/'+f['advisor']+'/messages')['items'])
    page.locator('.cftalk').get_by_text(tx, exact=True).last.wait_for()
    page.screenshot(path=a.out/f'{w}.png', animations='disabled')
    local_preview=page.evaluate('text=>imM(CH.cur).items.some(m=>m.text===text)',tx)
    print(f'Legacy 0.12.0 {w}x{h}: HTTP 201, one card receipt, no advisor record; legacy local cache={local_preview}', flush=True)
    ctx.close()
    continue
   # A permanent rejection must keep the actual composer draft, not just the hidden outbox.
   message_route = '**/api/chat/conversations/*/messages'
   rejected = '发送没有成功，请保留这段草稿'
   def reject_send(route):
    if route.request.method == 'POST':
     route.fulfill(status=400, json={'error': {'code': 'bad_collab_ref', 'message': '请从这张卡自己的会话发送'}})
    else: route.continue_()
   page.route(message_route, reject_send)
   page.locator('#cbsy').fill(rejected)
   page.locator('#cbsyb').click()
   page.locator('.toast', has_text='发送失败，草稿已保留').last.wait_for()
   assert page.locator('#cbsy').input_value() == rejected
   page.unroute(message_route, reject_send)
   requests.clear()
   page.locator('#cbsy').fill('要修改：请检查截图')
   with page.expect_file_chooser() as chooser:
    page.locator('#baaddw').click()
   chooser.value.set_files([image, second])
   try:
    page.locator('#batr-w .st-ok').nth(1).wait_for(timeout=8000)
   except Exception:
    print('upload', requests, page.locator('#cbW').inner_text()[-700:])
    raise
   page.route(message_route, reject_send)
   with page.expect_response(lambda r: r.request.method=='POST' and r.url.endswith('/messages')) as failed:
    page.locator('#baSendW').click()
   assert failed.value.status == 400
   page.wait_for_function('CH.out.length === 0')
   assert page.locator('#cbsy').input_value() == '要修改：请检查截图'
   assert page.locator('#batr-w .st-ok').count() == 2
   failure_notice = page.locator('.toast', has_text='发送失败，草稿已保留').last
   failure_notice.wait_for()
   failure_notice.wait_for(state='hidden')
   page.screenshot(path=a.out/f'{w}-rejected.png', animations='disabled')
   page.unroute(message_route, reject_send)
   requests[:] = [r for r in requests if not r[1].endswith('/messages')]
   page.locator('#baSendW').click()
   page.wait_for_function('CH.out.length === 0')
   page.locator('.cftalk').get_by_text('要修改：请检查截图', exact=False).last.wait_for()
   page.locator('.cftalk').scroll_into_view_if_needed()
   page.locator('.toast').last.wait_for(state='hidden')
   page.screenshot(path=a.out/f'{w}.png', animations='disabled')
   detail = api('/api/collab/tickets/'+tid)
   lines = [x for x in detail['lines'] if x['who']=='owner']
   card = detail['cards'][0]['id']
   print(json.dumps({'width':w,'card':card,'requests':[(u.removeprefix(base),s) for _,u,s in requests],'lines':[{k:l[k] for k in ('convUid','ctx','input','inboxSeq','text')} for l in lines]},ensure_ascii=False))
   try:
    assert len(lines)==1 and lines[0]['text']=='要修改：请检查截图'
    assert lines[0]['convUid']==f['home'] and lines[0]['ctx']=={'kind':'card','id':card}
    posts=[u for _,u,_ in requests if u.endswith('/messages')]
    assert posts==[f'{base}/api/chat/conversations/{f["home"]}/messages']
    assert [u for _,u,_ in requests if u.endswith('/files')]==[f'{base}/api/chat/conversations/{f["home"]}/files']*2
    seq=lines[0]['inboxSeq']
    for index, original in enumerate((image, second)):
     downloaded=a.out/f'roundtrip-{index}.png'
     subprocess.run(['nweb-pm','inbox','file',str(seq),str(index),'--out',str(downloaded)], check=True,
        env=dict(os.environ,NWEB_PM_URL=base,NWEB_PM_TOKEN_FILE=str(token.resolve())))
     assert downloaded.read_bytes()==original.read_bytes()
    assert page.locator('.cftalk .dq-chat-group img').last.evaluate('(img) => img.decode().then(() => img.naturalWidth)')==420
    assert page.evaluate('CH.cur') == f['advisor']
    page.locator('#cbsy').fill('只回文字也要落在卡上')
    page.locator('#cbsyb').click()
    page.locator('.cftalk').get_by_text('只回文字也要落在卡上',exact=True).wait_for()
    page.wait_for_function('CH.out.length === 0')
    plain=next(x for x in api('/api/collab/tickets/'+tid)['lines'] if x['text']=='只回文字也要落在卡上')
    assert plain['convUid']==f['home'] and plain['ctx']=={'kind':'card','id':card}
    pm_items=api('/api/collab/inbox')['items']
    assert [x['kind'] for x in pm_items if x['ctx'].get('id')==card and x['seq']<=seq]==['say']
    page.locator('#cbsyb').press('Enter')
    page.wait_for_function('CH.rec && CH.rec.on && imrdur() > 1')
    page.locator('#cbrec #imstop').click()
    page.route(message_route, reject_send)
    with page.expect_response(lambda r: r.request.method=='POST' and r.url.endswith('/messages')) as rejected_voice:
     page.locator('#cbrec #imrs').click()
    assert rejected_voice.value.status==400
    page.locator('#cbrec #imrs').wait_for()
    assert page.evaluate('CH.rec && CH.rec.acc > 1')
    page.unroute(message_route, reject_send)
    with page.expect_response(lambda r: r.request.method=='POST' and r.url.endswith('/messages')) as voice:
     page.locator('#cbrec #imrs').click()
    assert voice.value.status==201
    msg=voice.value.json()['message']
    assert msg['kind']=='voice' and msg['conversationId']==f['home'] and msg['collabRef']['id']==card
    assert page.evaluate('CH.cur') == f['advisor']
   except (AssertionError, subprocess.CalledProcessError) as e:
    failures.append(w)
   ctx.close()
finally:
 token.unlink()
assert not failures, f'Card routing/grouping/download failed at {failures}'

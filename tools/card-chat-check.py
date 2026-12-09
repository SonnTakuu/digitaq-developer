#!/usr/bin/env python3
"""Card-chat regression (no model): a card/ticket window must show a text line, a screenshot (decoded image) and a voice message
with its transcript - the same as the ordinary chat. Runs against the isolated fixture (tools/card-chat-fixture.mjs), never the live board.

    node tools/card-chat-fixture.mjs /tmp/f.json frontend/out/web-developer/index.html &
    python3 tools/card-chat-check.py /tmp/f.json OUTDIR [--engine webkit|chromium] [--shots]

Exit 0 = pass. With --shots it writes phone-width screenshots (light and dark) of the open card to OUTDIR."""
import argparse, json, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser()
p.add_argument('fixture', type=Path); p.add_argument('out', type=Path)
p.add_argument('--engine', default='webkit'); p.add_argument('--shots', action='store_true'); p.add_argument('--tag', default='after')
p.add_argument('--size', default='393x852'); p.add_argument('--shots_only_static', action='store_true')
p.add_argument('--live-voice', action='store_true', help='chromium + fake microphone: record from the open card, no reload, the transcript row must turn from "transcribing" into the text')
a = p.parse_args()
f = json.loads(a.fixture.read_text()); base = f['base']
assert base.startswith('http://127.0.0.1:'), 'loopback fixture only'
a.out.mkdir(parents=True, exist_ok=True)
W, H = map(int, a.size.split('x'))
fails = []
def check(name, ok, info=''):
    print(('PASS ' if ok else 'FAIL ') + name, info); (None if ok else fails.append(name))

with sync_playwright() as pw:
    largs = []
    if a.live_voice:
        import math, struct, wave
        wav = a.out / 'fake-mic.wav'
        with wave.open(str(wav), 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
            w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(2 * math.pi * 440 * i / 16000))) for i in range(16000 * 6)))
        largs = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + str(wav)]
        try: b = pw.chromium.launch(channel='chrome', args=largs)
        except Exception: b = pw.chromium.launch(args=largs)
    else:
        b = getattr(pw, a.engine).launch()
    for scheme in (['light', 'dark'] if a.shots else ['light']):
        ctx = b.new_context(viewport={'width': W, 'height': H}, locale='zh-CN', service_workers='block', permissions=['microphone'] if a.live_voice else [], is_mobile=W < 700 and not a.live_voice, has_touch=W < 700 and not a.live_voice, color_scheme=scheme, device_scale_factor=2)
        assert ctx.request.post(base + '/api/auth/signin', data={k: f[k] for k in ('username', 'password')}).ok
        page = ctx.new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)) if 'ResizeObserver' not in str(e) else None)
        page.goto(base + '/chat/list?lang=zh')
        page.wait_for_function('typeof cfOn==="function"&&cfOn()&&CFS.loaded&&document.querySelector("#cbB")', timeout=30000)
        page.evaluate('t=>{try{cbChat(false)}catch(e){};cbOpen(t)}', f['ticket'])
        page.wait_for_function('t=>CB.det===t&&document.querySelector("#cbW .cftalk")', arg=f['ticket'], timeout=30000)
        page.wait_for_timeout(2500)   # lines + images + voice arrive
        talk = page.locator('#cbW .cftalk').first
        talk.scroll_into_view_if_needed()
        txt = talk.inner_text()
        check(f'{scheme}: text line shown', '先在卡上回一句文字' in txt, txt[:80].replace('\n', ' | '))
        imgs = page.evaluate('()=>[...document.querySelectorAll("#cbW .cftalk img")].map(i=>({w:i.naturalWidth,src:i.getAttribute("src")}))')
        check(f'{scheme}: screenshot decodes to a visible image', any(i['w'] > 0 for i in imgs), json.dumps(imgs))
        voice = page.evaluate('()=>!!document.querySelector("#cbW .cftalk .impl, #cbW .cftalk .dq-chat-voice")')
        check(f'{scheme}: voice player shown', voice)
        check(f'{scheme}: voice transcript shown under the voice', '这是语音转写出来的文字' in txt, txt[-80:].replace('\n', ' | '))
        if a.engine and not a.shots_only_static:
            tg = page.locator('#cbW .cftalk .imtg').first
            if tg.count():
                tg.click(); page.wait_for_timeout(1500)
                check(f'{scheme}: "hide text" works inside the card', '这是语音转写出来的文字' not in page.locator('#cbW .cftalk').first.inner_text())
                page.locator('#cbW .cftalk .imtg').first.click(); page.wait_for_timeout(1500)
                check(f'{scheme}: "show text" works inside the card', '这是语音转写出来的文字' in page.locator('#cbW .cftalk').first.inner_text())
            page.evaluate('()=>{window.__pl=0;const o=window.implay;window.implay=function(){window.__pl++;return o.apply(this,arguments)}}')
            page.locator('#cbW .cftalk .impl').first.click(); page.wait_for_timeout(500)
            check(f'{scheme}: voice play button reaches the chat player inside the card', page.evaluate('window.__pl')==1)
        # T-380: the line's chat copy was left at "transcribing" (the card's conversation is not the open chat page, so the chat did not merge the
        # update) -> the window must still turn it into the text when message.update brings it
        page.evaluate("""()=>{const tk=cbTix(CB.det),l=tk.talk.filter(x=>x.message&&x.message.kind==='voice').pop(),m=l.message,k=m.conversationId,B=CH.ms[k];
          window.__done=JSON.parse(JSON.stringify(CFL.lm[m.id]||m));const old=JSON.parse(JSON.stringify(window.__done));old.transcript={state:'pending'};
          B.ok=false;const i=B.items.findIndex(x=>x.id===m.id);if(i>=0)B.items[i]=JSON.parse(JSON.stringify(old));else B.items.push(JSON.parse(JSON.stringify(old)));
          CFL.lm[m.id]=JSON.parse(JSON.stringify(old));l.message=CFL.lm[m.id];cbPaintWin()}""")
        page.wait_for_timeout(500)
        t0 = page.locator('#cbW .cftalk').first.inner_text()
        check(f'{scheme}: (setup) voice row shows "transcribing" first', '正在转文字' in t0, t0[-60:].replace('\n', ' | '))
        page.evaluate('()=>chev("message.update",{conversationId:window.__done.conversationId,message:window.__done})')
        try:
            page.wait_for_function('()=>/这是语音转写出来的文字/.test(document.querySelector("#cbW .cftalk").innerText)&&!/正在转文字/.test(document.querySelector("#cbW .cftalk").innerText)', timeout=4000); ok = True
        except Exception: ok = False
        check(f'{scheme}: message.update turns the voice row from "transcribing" into the text without a reload', ok, page.locator('#cbW .cftalk').first.inner_text()[-80:].replace('\n', ' | '))
        if a.live_voice and scheme == 'light':
            n0 = page.evaluate('()=>document.querySelectorAll("#cbW .cftalk .impl,#cbW .cftalk .dq-chat-voice").length')
            bx = page.locator('#cbsyb').bounding_box()
            page.mouse.move(bx['x'] + bx['width'] / 2, bx['y'] + bx['height'] / 2)
            # the first press may only be answering the microphone permission (slow when the machine is busy) and then asks for another press - press again, up to 3 times, until a new voice row exists
            for _try in range(3):
                page.mouse.down(); page.wait_for_timeout(3000); page.mouse.up()
                try:
                    page.wait_for_function('n0=>document.querySelectorAll("#cbW .cftalk .impl,#cbW .cftalk .dq-chat-voice").length>n0', n0, timeout=15000); break
                except Exception: pass
            try:
                page.wait_for_function('()=>/卡里新发的语音转写/.test(document.querySelector("#cbW .cftalk").innerText)&&!/正在转文字/.test(document.querySelector("#cbW .cftalk").innerText)', timeout=90000); ok = True
            except Exception: ok = False
            n1 = page.evaluate('()=>document.querySelectorAll("#cbW .cftalk .impl,#cbW .cftalk .dq-chat-voice").length')
            check(f'{scheme}: voice recorded in the open card shows its transcript (waits up to 90 s under load), no reload', ok and n1 > n0, page.locator('#cbW .cftalk').first.inner_text()[-80:].replace('\n', ' | '))
        # T-380 (2): a single screenshot is shown whole - not cropped, not left in a corner of the bubble
        g = page.evaluate("""()=>{const im=document.querySelector('#cbW .cftalk .dq-chat-photo>img');if(!im)return null;const b=im.parentNode.getBoundingClientRect(),g=im.closest('.dq-chat-group').getBoundingClientRect(),i=im.getBoundingClientRect();
          return{fit:getComputedStyle(im).objectFit,box:[b.width,b.height],ratioBox:b.width/b.height,ratioImg:im.naturalWidth/im.naturalHeight,group:g.width,img:[i.width,i.height]}}""")
        check(f'{scheme}: single screenshot fills the bubble width and keeps the picture ratio (not cropped)', bool(g) and abs(g['ratioBox'] - g['ratioImg']) < 0.03 and g['box'][0] > 0.8 * g['group'] - 16, json.dumps(g))
        check(f'{scheme}: no page error', not errors, str(errors))
        if a.shots:
            page.screenshot(path=str(a.out / f'{a.tag}-{W}-{scheme}.png'), animations='disabled')
            rects = page.evaluate('()=>[...document.querySelectorAll("#cbW .cftalk .cbl")].map(e=>{const r=e.getBoundingClientRect();return[r.x,r.y,r.width,r.height]})')
            (a.out / f'{a.tag}-{W}-{scheme}.rects.json').write_text(json.dumps(rects))
        ctx.close()
    b.close()
sys.exit(1 if fails else 0)

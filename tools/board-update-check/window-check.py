#!/usr/bin/env python3
"""Check ticket-window first frame and deferred background painting on loopback."""
import argparse, glob, json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--url', required=True)
ap.add_argument('--admin', required=True)
a = ap.parse_args()
assert urlparse(a.url).hostname in ('127.0.0.1', 'localhost', '::1')
cred = json.load(open(a.admin))
exe = (sorted(glob.glob('~/Library/Caches/ms-playwright/chromium_headless_shell-*/chrome-*/chrome-headless-shell')) or [None])[-1]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=exe)
    for w,h in [(393,852),(834,1112)]:
        c = b.new_context(viewport={'width':w,'height':h}, is_mobile=w<600, has_touch=True)
        assert c.request.post(a.url+'/api/auth/signin',data={'username':cred['username'],'password':cred['password']},headers={'origin':a.url}).status == 200
        pg = c.new_page(); pg.goto(a.url+'/'); pg.wait_for_selector('#cbk .cbk1[data-cbtix^="T-"]',timeout=30000)
        if w<600: pg.evaluate("cbGoCol('run',false)"); pg.wait_for_timeout(600)
        ids=pg.evaluate("Array.from(document.querySelectorAll('#cbk [data-cbtix^=\"T-\"]')).map(x=>x.dataset.cbtix).filter((v,i,a)=>a.indexOf(v)==i).slice(0,2)")
        assert len(ids)==2
        pg.evaluate("document.querySelector('#cbk .cbkcs').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100}))")
        pg.evaluate('(id)=>cbOpen(id)',ids[0]); pg.wait_for_timeout(200)
        pg.evaluate("document.querySelector('#cbwv').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100}))")
        state=pg.evaluate("(()=>{let W=document.querySelector('#cbW'),old=W.firstElementChild;cbWinBg();return {pending:CB.winPend,same:old===W.firstElementChild}})()")
        assert state['pending'] and state['same'], state
        pg.evaluate('cbClose(true)')
        assert pg.evaluate("document.querySelector('#cbW').innerHTML") == ''
        pg.evaluate("document.querySelector('#cbk .cbkcs').dispatchEvent(new WheelEvent('wheel',{bubbles:true,deltaY:100}))")
        frame=pg.evaluate("id=>new Promise(resolve=>{cbOpen(id);requestAnimationFrame(()=>resolve({det:document.querySelector('#cbW').dataset.det,text:document.querySelector('#cbW').innerText}))})",ids[1])
        assert frame['det']==ids[1] and ids[1] in frame['text'],frame
        pg.wait_for_timeout(600)
        pg.evaluate("CB.sc=0;document.querySelector('#cbsy').focus();cbWinBg()")
        assert pg.evaluate('CB.winPend')
        print(f'PASS {w}x{h}: first frame {ids[1]}, close cleared, scroll and typing defer')
        c.close()
    b.close()

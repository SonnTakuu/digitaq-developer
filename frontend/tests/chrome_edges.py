"""Focused edge-layout regression; run with an existing Playwright Python environment.
NWEB_TEST_BROWSER may point to an existing Chromium executable. No server/account needed.
"""
import os
from typing import Any
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright


import sys
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pages_inline import read_template


def _read_tpl():
    return read_template(Path(__file__).resolve().parent.parent / 'nweb.tpl.html')


class ChromeEdges(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        opts: dict[str, Any] = {'headless': True}
        if os.environ.get('NWEB_TEST_BROWSER'):
            opts['executable_path'] = os.environ['NWEB_TEST_BROWSER']
        cls.browser = cls.pw.chromium.launch(**opts)
        tpl = _read_tpl()
        cls.script = tpl[tpl.index('var CE='):tpl.index('\nvar CHR=' if '\nvar CHR=' in tpl else '\nvar NC=')]
        cls.css = tpl[tpl.index('/* T-118: size edges'):tpl.index('</style>', tpl.index('/* T-118: size edges'))]

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.page = self.browser.new_page(viewport={'width': 402, 'height': 874})
        self.page.set_content('''<style>body{margin:0}.imt{position:absolute;inset:0}.edge{position:absolute;top:0;height:120px;width:100%}.imms{padding-top:120px}.imth{position:absolute;top:14px}.imth>button{height:44px;width:100px}.imin{position:absolute;bottom:14px}#imir{height:50px}#imir::before{content:"";position:absolute;inset:-24px -12px -14px}</style>
        <section class="imt" id="imt"><div class="edge imte"><i></i></div><div class="imms" id="imms">Messages</div><div class="imth" hidden><button>Title</button></div><div class="imin"><div id="imir"><textarea></textarea></div></div></section>''')
        self.page.add_style_tag(content=self.css)
        self.page.add_script_tag(content=self.script)

    def tearDown(self):
        self.page.close()

    def receipt(self, items):
        self.page.evaluate('(items)=>{ceReceipt({visibleChrome:items});cePaint()}', items)

    def geometry(self):
        return self.page.evaluate('''()=>{let e=document.querySelector('.edge'),c=getComputedStyle(e);return {display:c.display,height:parseFloat(c.height),top:parseFloat(c.top),pad:parseFloat(getComputedStyle(document.querySelector('.imms')).paddingTop)}}''')

    def test_legacy_and_reset(self):
        self.page.evaluate('ceReceipt({rendered:["title"]});cePaint()')
        self.assertEqual(self.geometry()['height'], 120)
        self.receipt([])
        self.page.evaluate('ceReset();cePaint()')
        self.assertEqual(self.geometry()['height'], 120)
        self.assertEqual(self.geometry()['pad'], 120)

    def test_empty_and_side(self):
        for items in [[], [{'id':'title','region':'side','rect':{'x':350,'y':150,'width':50,'height':50}}]]:
            self.receipt(items)
            self.assertEqual(self.geometry()['display'], 'none')
            self.assertEqual(self.geometry()['pad'], 0)

    def test_visible_and_overflow(self):
        for name in ['title', '__more']:
            self.receipt([{'id':name,'region':'top','rect':{'x':16,'y':14,'width':50,'height':50}}])
            self.assertEqual(self.geometry()['height'], 50)
            self.assertEqual(self.geometry()['top'], 14)
            self.assertEqual(self.geometry()['pad'], 64)

    def test_local_title_and_input(self):
        self.receipt([])
        self.page.locator('.imth').evaluate('(e)=>e.hidden=false')
        self.page.evaluate('cePaint()')
        self.assertEqual(self.geometry()['height'], 44)
        # T-129: the composer row has no plate of its own; its pieces are the only painted surfaces
        tpl = _read_tpl()
        self.assertNotIn('#imir::before', tpl)
        self.assertNotIn('#imir:has(textarea)', tpl)


if __name__ == '__main__':
    unittest.main()

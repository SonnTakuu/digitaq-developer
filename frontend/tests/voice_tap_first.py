"""Voice key: a press is the locked recorder at once; only a hold of 1000 ms turns into hold-to-talk.
Run with Playwright Python:  VOICE_URL=http://127.0.0.1:18747/<dir>/index.html?demo=1\\&product=collab\\&cbsim=0\\&lang=zh \\
  python frontend/tests/voice_tap_first.py   (VOICE_SHOTS=<dir> also writes frame screenshots)"""
import os
import unittest

from playwright.sync_api import sync_playwright

URL = os.environ.get('VOICE_URL', 'http://127.0.0.1:18747/index.html?demo=1&product=collab&cbsim=0&lang=zh')
SHOTS = os.environ.get('VOICE_SHOTS')
# per frame: is the "release to send / slide up to lock" hint visible, and which recorder strip is on screen
PROBE = '''() => {
  const hint = document.querySelector('#vllk:not([hidden])');
  const ov = document.querySelector('#vlov,.cbrec');
  const html = ov ? ov.innerHTML : '';
  return {hint: !!hint, timer: ov?.querySelector('#imrt')?.textContent,
          strip: html.includes('vlh') ? 'hold' : html.includes('vll') ? 'app' : html.includes('prev') ? 'prev' : 'none'};
}'''


def press(page, hold_ms, shot_name=None):
    box = page.locator('#imgo').bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    frames = []
    t0 = page.evaluate('performance.now()')
    page.mouse.down()
    marks = [30, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1200, 1300, 1500, 1700]
    released = False
    for m in marks:
        if not released and m > hold_ms:
            page.mouse.up(); released = True
        elapsed = page.evaluate('performance.now()') - t0
        if m > elapsed:
            page.wait_for_timeout(m - elapsed)
        st = page.evaluate(PROBE); st['t'] = m; st['released'] = released
        frames.append(st)
        if SHOTS and shot_name:
            page.screenshot(path=f'{SHOTS}/{shot_name}-{m:04d}{"-up" if released else "-down"}.png')
    if not released:
        page.mouse.up()
    return frames


def fresh_page(pw):
    browser = pw.chromium.launch(executable_path=os.path.expanduser('~/.local/bin/headless-chrome'))
    page = browser.new_context(viewport={'width': 466, 'height': 678}).new_page()
    page.goto(URL)
    page.wait_for_timeout(2500)
    return browser, page


class VoiceTapFirst(unittest.TestCase):
    def test_tap_is_recording_from_first_frame_with_no_hold_ui(self):
        with sync_playwright() as pw:
            browser, page = fresh_page(pw)
            frames = press(page, 100, 'tap')
            browser.close()
        for f in frames:
            self.assertFalse(f['hint'], f)
            self.assertEqual(f['strip'], 'app', f)

    def test_600ms_release_keeps_recording(self):
        with sync_playwright() as pw:
            browser, page = fresh_page(pw)
            frames = press(page, 600, 'medium')
            browser.close()
        self.assertTrue(frames[-1]['released'])
        self.assertEqual(frames[-1]['timer'], '0:01')
        for f in frames:
            self.assertFalse(f['hint'], f)
            self.assertEqual(f['strip'], 'app', f)

    def test_hold_shows_lock_hint_only_after_threshold(self):
        with sync_playwright() as pw:
            browser, page = fresh_page(pw)
            frames = press(page, 1500, 'hold')
            browser.close()
        for f in frames:
            if f['released']:
                continue
            if f['t'] <= 900:
                self.assertFalse(f['hint'], f)
                self.assertEqual(f['strip'], 'app', f)
            if f['t'] >= 1200:
                self.assertTrue(f['hint'], f)
                self.assertEqual(f['strip'], 'hold', f)


if __name__ == '__main__':
    unittest.main()

"""Run with Playwright Python: python frontend/tests/waveform_capsule.py."""
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright


class WaveformCapsule(unittest.TestCase):
    def test_waveform_bars_are_capsules_at_each_height(self):
        frontend = Path(__file__).resolve().parents[1]
        import subprocess, sys
        subprocess.run([sys.executable, str(frontend / 'kit_fetch.py')], check=True)   # 素材库固定版本取到 frontend/.kit
        template = (__import__('sys').path.insert(0, str(frontend)), __import__('pages_inline'))[1].read_template(frontend / 'nweb.tpl.html')
        styles = template.split('<style>', 1)[1].split('</style>', 1)[0]
        styles = styles.replace('/*{{KIT_INPUT_CSS}}*/', (frontend / '.kit/input-bar.css').read_text())
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            page = browser.new_page()
            page.set_content('<span class="imw">' + ''.join(
                f'<i style="height:{percent}%"></i>' for percent in (16, 50, 100)
            ) + '</span>')
            page.add_style_tag(content=styles)
            bars = page.locator('.imw i').evaluate_all('''bars => bars.map(bar => {
                const css = getComputedStyle(bar), {width, height} = bar.getBoundingClientRect();
                const px = (value, size) => parseFloat(value) * (value.endsWith('%') ? size / 100 : 1);
                return [height, ...['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(corner => {
                    const [horizontal, vertical = horizontal] = css['border' + corner + 'Radius'].split(' ');
                    return Math.min(px(horizontal, width), px(vertical, height));
                })];
            })''')
            browser.close()
        self.assertEqual([round(height, 1) for height, *_ in bars], [4.5, 14, 28])
        for height, *radii in bars:
            with self.subTest(height=height):
                self.assertGreaterEqual(min(radii), height / 2)


if __name__ == '__main__':
    unittest.main()

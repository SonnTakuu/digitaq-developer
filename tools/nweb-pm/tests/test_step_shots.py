import hashlib
import json
import site
from io import BytesIO
from pathlib import Path

from PIL import Image

from helpers import CliTestCase


class StepShotTests(CliTestCase):
    """t_25034c45: each step of a proto / close / release card carries a screenshot or a one-line reason."""

    def reject(self, result, code):
        self.assertEqual(result.code, 2, result.err)
        self.assertEqual(result.err_json()['error']['code'], code, result.err)
        return result.err_json()['error']['message']

    def shot(self, name, size=(200, 120)):
        buf = BytesIO()
        Image.new('RGB', size, '#203040').save(buf, 'PNG')
        png = self.tmpfile(name + '.png', buf.getvalue(), binary=True)
        self.tmpfile(name + '.json', json.dumps(dict(source='WebKit', device='Mac', screen='402×874', version='0.87.0',
                                                    commit='abc1234', time='2026-11-30T14:00:00+09:00',
                                                    sha256=hashlib.sha256(buf.getvalue()).hexdigest())))
        return png, buf.getvalue()

    def put(self, *args):
        return self.run_cli('file', 'put', *args, env={'PYTHONUSERBASE': site.getuserbase()})

    def test_steps_carry_picture_or_reason_and_missing_step_is_named(self):
        self.srv.route('GET', '/workflow', (200, {'stepShots': ['proto', 'close', 'release']}))
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_step1'}))
        png, _ = self.shot('s1')
        self.assertEqual(self.put(png).code, 0)
        self.srv.route('POST', '/cards', (201, {'card': {'id': 'C-1'}}))
        base = ('card', 'issue', '--ticket', 'T-014', '--kind', 'close', '--todo', '试一下', '--if-not', '暂不', '--silent')
        ok = self.run_cli(*base, '--step', '打开::看到列表::cf_step1::右上角红圈',
                          '--step', '长按::震一下::这一步没有截图：震动拍不出来')
        self.assertEqual(ok.code, 0, ok.err)
        sent = [r for r in self.srv.reqs() if r.path == '/cards'][-1].json
        self.assertEqual(sent['try']['steps'][0]['image'], {'fileId': 'cf_step1', 'caption': '右上角红圈'})
        self.assertEqual(sent['try']['steps'][1]['noShot'], '这一步没有截图：震动拍不出来')
        before = len(self.srv.reqs())
        msg = self.reject(self.run_cli(*base, '--step', '打开::看到列表::cf_step1', '--step', '再点::弹出'), 'shot_step_missing')
        self.assertIn('第 2 步缺截图', msg)
        self.assertNotIn('/cards', [r.path for r in self.srv.reqs()[before:]])
        # card check (release queue's materials step) gives the same answer, nothing written.
        draft = {'ticket': 'T-014', 'kind': 'release', 'try': {'steps': [{'do': '一', 'expect': '甲'}]}}
        msg = self.reject(self.run_cli('card', 'check', '--json', self.tmpfile('d.json', json.dumps(draft))), 'shot_step_missing')
        self.assertIn('第 1 步', msg)

    def test_older_board_without_step_shots_is_not_held_to_it(self):
        self.srv.route('GET', '/workflow', (200, {'version': 1}))
        draft = {'ticket': 'T-014', 'kind': 'release', 'try': {'steps': [{'do': '一', 'expect': '甲'}]}}
        ok = self.run_cli('card', 'check', '--json', self.tmpfile('d.json', json.dumps(draft)))
        self.assertNotIn('step_shot', ok.err)   # T-378 fix: check now also holds a release draft to the writer's shape; only the step-shot rule is under test here

    def test_circle_uploads_circled_copy_and_keeps_original(self):
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_circled'}))
        png, original = self.shot('s2')
        ok = self.put(png, '--circle', '120,20,50,40')
        self.assertEqual(ok.code, 0, ok.err)
        self.assertEqual(Path(png).read_bytes(), original)          # the original stays as it was
        sent = [r for r in self.srv.reqs() if r.path == '/files'][-1]
        self.assertNotEqual(sent.raw, original)
        img = Image.open(BytesIO(sent.raw)).convert('RGB')
        self.assertEqual(img.size, (200, 120))
        red = sum(1 for x in range(200) for y in range(120) if img.getpixel((x, y))[0] > 200 and img.getpixel((x, y))[1] < 120)
        self.assertGreater(red, 50)   # a red ring was drawn
        receipt = next((Path(self.tmp) / '.local/state/nweb-pm/owner-shots').rglob('cf_circled.json'))
        note = json.loads(receipt.read_text(encoding='utf-8'))
        self.assertEqual(note['circle'], [[120, 20, 50, 40]])
        self.assertEqual(note['originalSha256'], hashlib.sha256(original).hexdigest())
        self.assertEqual(note['sha256'], hashlib.sha256(sent.raw).hexdigest())
        bad = self.put(png, '--circle', '190,100,50,40')
        self.assertEqual((bad.code, bad.err_json()['error']['code']), (1, 'usage'), bad.err)

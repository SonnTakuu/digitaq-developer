import hashlib
import json
import site
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw

from helpers import CliTestCase


class OwnerShotTests(CliTestCase):
    CARD = ('card', 'issue', '--ticket', 'T-014', '--kind', 'plan', '--todo', '查看截图',
            '--if-not', '暂不发', '--try-none', '不用操作', '--silent')

    def reject(self, result, code):
        self.assertEqual(result.code, 2, result.err)
        self.assertEqual(result.err_json()['error']['code'], code, result.err)

    def test_missing_sidecar_and_unregistered_file_id_do_not_send(self):
        png = self.tmpfile('shot.png', b'not uploaded', binary=True)
        self.reject(self.run_cli('file', 'put', png), 'shot_note_required')
        self.reject(self.run_cli(*self.CARD, '--image', 'cf_no_note'), 'shot_note_required')
        self.assertEqual(self.srv.reqs(), [])

    def test_duo_browser_never_writes_card_and_ordinary_card_still_works(self):
        png = self.tmpfile('shot.png', b'PNG bytes for the client gate', binary=True)
        self.tmpfile('shot.json', json.dumps(dict(source='WebKit', device='Mac', screen='900×520', version='1.0.0',
                                                commit='abc1234', time='2026-11-26T05:00:00+09:00',
                                                sha256=hashlib.sha256(Path(png).read_bytes()).hexdigest())))
        fid = 'cf_browser'
        self.srv.route('POST', '/files', (201, {'fileId': fid}))
        upload = self.run_cli('file', 'put', png)
        self.assertEqual(upload.code, 0, upload.err)
        # t_887e8d49: the only rule — a card that says it was checked on Duo needs a Duo simulator shot.
        claim = ('card', 'issue', '--ticket', 'T-014', '--kind', 'plan', '--todo', '在 Duo 外屏看过',
                 '--if-not', '暂不发', '--try-none', '不用操作', '--silent')
        self.reject(self.run_cli(*claim, '--image', fid), 'shot_duo_requires_sim')
        self.srv.route('GET', '/cards/C-042', (200, {'card': {'ticket': 'T-014', 'todo': 'Duo 内屏、外屏都看过'}}))
        payload = self.tmpfile('revise.json', json.dumps({'reply': {'mode': 'choice', 'options': [{'image': fid}]}}))
        self.reject(self.run_cli('card', 'revise', 'C-042', '--json', payload), 'shot_duo_requires_sim')
        self.assertEqual([(r.method, r.path) for r in self.srv.reqs()], [('POST', '/files'), ('GET', '/cards/C-042')])
        # Precheck (release queue's materials step) calls the same gate and writes nothing.
        draft = {'ticket': 'T-014', 'kind': 'release', 'todo': '改了列表', 'see': {'images': [{'fileId': fid}]},
                 'more': [['验过什么、在什么环境', 'PM 在 Duo 外屏看过'], ['没验到', 'iPad']]}
        self.reject(self.run_cli('card', 'check', '--json', self.tmpfile('d1.json', json.dumps(draft))),
                    'shot_duo_requires_sim')
        # Saying honestly that Duo was NOT checked is not a claim (e024): passes, in 没验到 or a negated clause.
        draft['more'] = [['结论', '做完'], ['验过什么、在什么环境', 'WebKit 三种宽度；Duo 上没看'], ['没验到', 'Duo、iPad'], ['三步', '点列表']]
        draft['see']['text'] = '列表改了。'
        draft['try'] = {'steps': [{'do': '点列表', 'expect': '看到新样子'}]}
        draft['notVerified'] = '折叠屏和 Duo 没看'
        ok = self.run_cli('card', 'check', '--json', self.tmpfile('d2.json', json.dumps(draft)))
        self.assertEqual(ok.code, 0, ok.err)
        self.assertEqual([r.method for r in self.srv.reqs() if r.method != 'GET'], ['POST'])   # only the file upload; check writes nothing
        # A Duo ticket title alone is not a claim of having looked on Duo.
        self.srv.route('GET', '/tickets/T-014', (200, {'ticket': {'title': 'Duo外屏'}}))
        allowed = self.run_cli(*self.CARD, '--image', fid)
        self.assertEqual(allowed.code, 0, allowed.err)
        self.assertEqual(self.srv.reqs()[-1].path, '/cards')
        Path(png).write_bytes(b'tampered')
        self.reject(self.run_cli('file', 'put', png), 'shot_note_required')

    def put_shot(self, name, source, fid):
        png = self.tmpfile(name + '.png', ('PNG ' + name).encode(), binary=True)
        self.tmpfile(name + '.json', json.dumps(dict(source=source, device=name, screen='s', version='1.0.0',
                                                   commit='abc1234', time='2026-12-01T23:00:00+09:00',
                                                   sha256=hashlib.sha256(Path(png).read_bytes()).hexdigest())))
        self.srv.route('POST', '/files', (201, {'fileId': fid}))
        self.assertEqual(self.run_cli('file', 'put', png).code, 0)

    def test_duo_rule_is_judged_per_image(self):
        # t_b53c4d4e: a card with both a Duo simulator shot and a phone-width browser shot, saying 「Duo 内屏」.
        self.put_shot('duo', '原生模拟器', 'cf_duo')
        self.put_shot('web', 'WebKit', 'cf_web')
        base = ('card', 'issue', '--ticket', 'T-014', '--kind', 'plan', '--todo', '看样章',
                '--if-not', '暂不发', '--try-none', '不用操作', '--silent',
                '--see-text', '下面两张：手机宽、Duo 内屏')
        ok = self.run_cli(*base, '--image', 'cf_web::手机宽（WebKit）', '--image', 'cf_duo::Duo 内屏（原生模拟器）')
        self.assertEqual(ok.code, 0, ok.err)
        # The browser shot itself captioned Duo — or a synonym for Duo — is refused.
        for cap in ('Duo 内屏', '双屏手机内屏', '折叠屏外屏'):
            self.reject(self.run_cli(*base, '--image', 'cf_web::' + cap, '--image', 'cf_duo::Duo 内屏'),
                        'shot_duo_requires_sim')
        # Card text claims Duo (synonym) but no native shot at all: still refused.
        self.reject(self.run_cli('card', 'issue', '--ticket', 'T-014', '--kind', 'plan', '--todo', '在双屏手机内屏看过',
                                 '--if-not', '暂不发', '--try-none', '不用操作', '--silent', '--image', 'cf_web'),
                    'shot_duo_requires_sim')
        self.assertEqual([r.path for r in self.srv.reqs() if r.path == '/cards'], ['/cards'])

    # t_5b7ace07：视频类改动（转码、HDR）的并排图用 owner-shot video 盖旁注的视频截帧；两侧须同源、同样片同时间点。
    BEFORE, AFTER = 'a' * 40, 'b' * 40

    def frame(self, name, source, commit, color, device='hdr-sample.mkv', screen='00:05:30'):
        buf = BytesIO()
        Image.new('RGB', (64, 40), color).save(buf, 'PNG')
        png = self.tmpfile(name + '.png', buf.getvalue(), binary=True)
        self.tmpfile(name + '.json', json.dumps(dict(
            source=source, device=device, screen=screen, version='0.82.0', commit=commit,
            time='2026-11-30T06:00:00+09:00', original_size=[64, 40], annotated_size=[64, 40],
            sha256=hashlib.sha256(buf.getvalue()).hexdigest()), ensure_ascii=False))
        return png

    def pair(self, left, right):
        a, b = (Image.open(x).convert('RGB') for x in (left, right))
        out = Image.new('RGB', (a.width + b.width + 12, max(a.height, b.height) + 26), '#2a2a2a')
        out.paste(a, (0, 26))
        out.paste(b, (a.width + 12, 26))
        draw = ImageDraw.Draw(out)
        draw.text((12, 6), 'BEFORE', fill='white')
        draw.text((a.width + 24, 6), 'AFTER', fill='white')
        buf = BytesIO()
        out.save(buf, 'PNG')
        return self.tmpfile('pair.png', buf.getvalue(), binary=True)

    def put_pair(self, left, right, revs=None, *extra):
        revs = revs or (self.BEFORE, self.AFTER)
        return self.run_cli('file', 'put', self.pair(left, right), '--pair', left, right,
                            '--revisions', *revs, *extra,
                            env={'PYTHONUSERBASE': site.getuserbase()})   # HOME is the temp dir; keep Pillow visible

    # t_cd0d3c15（经验 e113）：只改设置的改前改后，--revisions 写 setting:<配置摘要>，回执照实写「设置版本」。
    def test_setting_revision_pair(self):
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_setting_pair'}))
        s1, s2 = 'c' * 40, 'd' * 64
        left = self.frame('before', '视频截帧', s1, '#808080')
        right = self.frame('after', '视频截帧', 'setting:' + s2, '#c0c0c0')
        ok = self.put_pair(left, right, ('setting:' + s1, 'setting:' + s2.upper()))
        self.assertEqual(ok.code, 0, ok.err)
        receipt = next((Path(self.tmp) / '.local/state/nweb-pm/owner-shots').rglob('cf_setting_pair.json'))
        note = json.loads(receipt.read_text(encoding='utf-8'))
        self.assertEqual(note['caption'], '改前 设置版本 cccccccc → 改后 设置版本 dddddddd')
        self.assertEqual((note['before']['revision']['kind'], note['after']['revision']['label']),
                         ('setting', '设置版本 dddddddd'))
        self.assertNotIn('提交', note['caption'])
        # 一侧提交、一侧设置也收。
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_mixed_pair'}))
        c = self.frame('before-commit', '视频截帧', self.BEFORE, '#808080')
        self.assertEqual(self.put_pair(c, right, (self.BEFORE, 'setting:' + s2)).code, 0)
        # 摘要和旁注对不上：拒收。
        self.reject(self.put_pair(left, right, ('setting:' + 'e' * 40, 'setting:' + s2)), 'shot_pair_source')
        # 写法错误：用法错误退出、不上传。
        n = len(self.srv.reqs())
        for revs in (('setting:', 'setting:' + s2), ('setting:xyz123456789', 'setting:' + s2),
                     ('setting:abc', 'setting:' + s2), ('setting:' + s1, 'setting:' + s1.upper()),
                     (self.BEFORE, self.BEFORE)):
            self.assertEqual(self.put_pair(left, right, revs).code, 1, revs)
        self.assertEqual(len(self.srv.reqs()), n)
        # --pair 配 --circle：圈画进上传的并排图，回执仍是 comparison-v1 并记下 circle
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_ringed_pair'}))
        ringed = self.put_pair(left, right, ('setting:' + s1, 'setting:' + s2), '--circle', '4,30,20,20')
        self.assertEqual(ringed.code, 0, ringed.err)
        note = json.loads(next((Path(self.tmp) / '.local/state/nweb-pm/owner-shots').rglob('cf_ringed_pair.json')).read_text(encoding='utf-8'))
        self.assertEqual((note['kind'], note['circle']), ('comparison-v1', [[4, 30, 20, 20]]))
        self.assertNotEqual(note['sha256'], note['originalSha256'])

    def test_video_frame_pair_accepted_and_mixed_sources_rejected(self):
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_video_pair'}))
        left = self.frame('before', '视频截帧', self.BEFORE, '#808080')
        right = self.frame('after', '视频截帧', self.AFTER, '#c0c0c0')
        ok = self.put_pair(left, right)
        self.assertEqual(ok.code, 0, ok.err)
        receipt = next((Path(self.tmp) / '.local/state/nweb-pm/owner-shots').rglob('cf_video_pair.json'))
        note = json.loads(receipt.read_text(encoding='utf-8'))
        self.assertEqual((note['kind'], note['before']['source'], note['after']['source']),
                         ('comparison-v1', '视频截帧', '视频截帧'))
        # 界面截图冒充视频截帧、与模拟器图配对：两侧来源不同，拒收。
        sim = self.frame('after-sim', '原生模拟器', self.AFTER, '#c0c0c0')
        self.reject(self.put_pair(left, sim), 'shot_pair_source')
        # 不同时间点（或不同样片）不是同一场景。
        later = self.frame('after-later', '视频截帧', self.AFTER, '#c0c0c0', screen='01:46:00')
        self.reject(self.put_pair(left, later), 'shot_pair_source')
        other = self.frame('after-other', '视频截帧', self.AFTER, '#c0c0c0', device='other.mkv')
        self.reject(self.put_pair(left, other), 'shot_pair_source')
        # 界面截图的规则不放宽：浏览器无界面 Chromium 照旧不收进并排图。
        c1 = self.frame('c1', '无界面 Chromium', self.BEFORE, '#808080')
        c2 = self.frame('c2', '无界面 Chromium', self.AFTER, '#c0c0c0')
        self.reject(self.put_pair(c1, c2), 'shot_pair_source')
        self.assertEqual([r.path for r in self.srv.reqs()], ['/files'])

    # T-471：专用 iPad mini 真机实拍（owner-shot device，source=真机）的改前改后并排图能收；与模拟器图混搭仍拒。
    def test_real_device_pair_accepted_and_mixed_with_simulator_rejected(self):
        self.srv.route('POST', '/files', (201, {'fileId': 'cf_device_pair'}))
        left = self.frame('d-before', '真机', self.BEFORE, '#808080', device='iPad mini', screen='今天')
        right = self.frame('d-after', '真机', self.AFTER, '#c0c0c0', device='iPad mini', screen='今天')
        ok = self.put_pair(left, right)
        self.assertEqual(ok.code, 0, ok.err)
        receipt = next((Path(self.tmp) / '.local/state/nweb-pm/owner-shots').rglob('cf_device_pair.json'))
        note = json.loads(receipt.read_text(encoding='utf-8'))
        self.assertEqual((note['kind'], note['before']['source'], note['after']['source']),
                         ('comparison-v1', '真机', '真机'))
        sim = self.frame('d-sim', '原生模拟器', self.AFTER, '#c0c0c0', device='iPad mini', screen='今天')
        self.reject(self.put_pair(left, sim), 'shot_pair_source')
        wrong_commit = self.frame('d-wc', '真机', 'c' * 40, '#c0c0c0', device='iPad mini', screen='今天')
        self.reject(self.put_pair(left, wrong_commit), 'shot_pair_source')
        other = self.frame('d-other', '真机', self.AFTER, '#c0c0c0', device='iPhone', screen='今天')
        self.reject(self.put_pair(left, other), 'shot_pair_source')

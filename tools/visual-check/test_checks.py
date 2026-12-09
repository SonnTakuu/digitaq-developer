"""Visual-check regressions. Run: <python with playwright> -m unittest tools/visual-check/test_checks.py
(VC_CHROMIUM may point at a chromium_headless_shell binary.)"""
import glob, importlib.util, json, os, tempfile, unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
CHECKS = open(os.path.join(HERE, "checks.js"), encoding="utf-8").read()
CSS = "body{margin:0;font:14px sans-serif}.row{display:flex;gap:12px;overflow-x:auto;padding:0 16px}.row>div{flex:none;width:120px;height:160px;background:#8ab}"
ITEMS = "".join("<div>p%d</div>" % i for i in range(8))
RUNNER_SPEC = importlib.util.spec_from_file_location("visual_check", Path(HERE) / "visual_check.py")
assert RUNNER_SPEC and RUNNER_SPEC.loader
RUNNER = importlib.util.module_from_spec(RUNNER_SPEC)
RUNNER_SPEC.loader.exec_module(RUNNER)


class DeviceCorners(unittest.TestCase):
    def test_corner_matches_same_position_in_bezel_reference(self):
        from PIL import Image

        bezel = Image.new("RGB", (80, 80), (235, 222, 200))
        frame = {"rect": [10, 10, 60, 60], "radii": [14, 18, 18, 14], "chrome": []}
        actual = bezel.copy()
        self.assertEqual(RUNNER.device_corner_issues(actual, bezel, frame, 1), [])
        # A dark app can still spill into a light bezel, even when a brightness threshold passes it.
        actual.putpixel((11, 11), (25, 25, 25))
        self.assertEqual([i["region"] for i in RUNNER.device_corner_issues(actual, bezel, frame, 1)], ["top-left"])

    def test_rendered_device_frame(self):
        with tempfile.TemporaryDirectory() as tmp:
            # Keep shell-authored geometry intact; simulate a separate painted layer
            # bypassing the clips / covering the system chrome.
            fixture = '''<!doctype html><style>
                body{margin:0;background:#fafafa}#dev{position:relative;margin:40px;padding:12px;width:240px}
                #fr,#fri{position:absolute;inset:0}#fri{background:linear-gradient(135deg,#694a33,#849769);border-radius:46px}
                #view{position:relative;height:380px;background:#eee;overflow:hidden}
                #app{position:absolute;inset:0;background:#eee}#cam,#home{position:absolute;left:75px;width:90px;border-radius:999px}
                #cam{top:14px;height:26px;background:#111}#home{bottom:8px;height:5px;background:rgba(0,0,0,.75)}
                .square #view{border-radius:0!important} .covered #app{z-index:2}
                .dark-cover #home:after{content:"";position:absolute;inset:0;background:#222}
                .cam-edge #view:after,.home-edge #view:after{content:"";position:absolute;z-index:3;left:75px;width:20px;background:#eee}
                .cam-edge #view:after{top:14px;height:26px} .home-edge #view:after{bottom:8px;height:5px}
                </style><div id=dev><div id=fr><i id=fri></i></div>
                <div id=view style="border-radius:34px 18px 30px 12px"><div id=app></div><div id=cam></div><div id=home></div></div></div>'''
            cases = {"clipped": [], "square": ["top-left", "top-right", "bottom-right", "bottom-left"],
                     "covered": ["camera", "home-indicator"], "dark-cover": ["home-indicator"],
                     # App paint over only the left 22% of each capsule (one end).
                     "cam-edge": ["camera"], "home-edge": ["home-indicator"],
                     "fullwin": []}
            states = [{"name": k, "steps": [{"eval": f"document.write({json.dumps(fixture)}); document.close(); document.body.className = '{k}'"}]}
                      for k in cases]
            cfg = {"base_url": "http://127.0.0.1", "profiles": {"device": {"scale": 1.5}}, "settle_ms": 0}
            results = RUNNER.run_profile((cfg, "device", states, tmp))
            self.assertEqual(len(results), len(cases))
            for r in results:
                with self.subTest(state=r["state"]):
                    self.assertNotIn("error", r)
                    self.assertEqual([i["region"] for i in r["issues"] if i["kind"] == "device-corner"], cases[r["state"]])


def chrome():
    e = os.environ.get("VC_CHROMIUM")
    if e:
        return e
    c = sorted(glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell")))
    return c[-1] if c else None


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.br = cls.pw.chromium.launch(executable_path=chrome())

    @classmethod
    def tearDownClass(cls):
        cls.br.close(); cls.pw.stop()

    def kinds(self, body, width=400, rules=None, height=700):
        pg = self.br.new_page(viewport={"width": width, "height": height})
        pg.set_content("<style>%s</style>%s" % (CSS, body))
        res = pg.evaluate(CHECKS, rules or {})
        pg.close()
        return [i["kind"] for i in res["issues"]], res

    def test_identical_geometry_on_two_elements_counts_twice(self):
        box = '<div class="clip" style="height:20px;overflow:hidden"><div class="target" style="height:50px">Title</div></div>'
        _, result = self.kinds(box * 2)
        self.assertEqual(sum(i['kind'] == 'clipped-by-ancestor' and i['msg'].startswith('div.target ') for i in result['issues']), 2)

    def test_geometry_name_skips_hidden_subtree(self):
        body = '<div id="clip" style="height:20px;width:100px;overflow:hidden"><div id="target" style="height:50px">Title{}</div></div>'
        places = []
        for suffix in ('', '<span aria-hidden="true"><b>Decoration</b></span>', ' revised'):
            _, result = self.kinds(body.format(suffix))
            places.append(next(i['place'] for i in result['issues'] if i['kind'] == 'clipped-by-ancestor' and i['place'].startswith('div#target ')))
        self.assertEqual(places[0], places[1])
        self.assertNotEqual(places[0], places[2])

    def test_floating_controls_good_and_bad_pairs(self):
        kinds = {'glass-opaque-backing': '#bad-glass', 'toolbar-alignment': '#misaligned',
                 'duo-native-column': '#over-limit', 'duo-edge-gap': '#unsafe'}
        with self.pw.webkit.launch() as browser:
            pg = browser.new_page(viewport={'width': 466, 'height': 678})
            pg.goto((Path(HERE) / 'examples/floating-controls.html').as_uri())
            for opts in ({'duoColumn': 60}, {}):  # root --ncr (84px) takes precedence
                issues = pg.evaluate(CHECKS, opts)['issues']
                mine = [i for i in issues if i['kind'] in kinds]
                self.assertTrue(all(i['severity'] == 'report' for i in mine), mine)
                self.assertEqual([i.get('pending') for i in mine if i['kind'] == 'glass-opaque-backing'], ['待滚动实测'])
                for kind, target in kinds.items():
                    hits = [i['msg'] for i in issues if i['kind'] == kind]
                    if kind == 'toolbar-alignment':  # the login form row (#login) is not compared
                        self.assertEqual(len(hits), 2, hits)
                        self.assertTrue(any('#wrapped-bad' in msg for msg in hits), hits)
                        self.assertTrue(any(target in msg for msg in hits), hits)
                        continue
                    # #col-own lies wholly in the column (the page's own); #clipped-card sits in a scroll area
                    expected = bool(opts) or not kind.startswith('duo-')
                    self.assertEqual(len(hits), int(expected), (kind, hits))
                    if expected:
                        self.assertIn(target, hits[0])
            # where the profile hands the column to native controls, the page's column control intrudes too
            hits = [i['msg'] for i in pg.evaluate(CHECKS, {'duoColumn': 84, 'duoNative': True})['issues']
                    if i['kind'] == 'duo-native-column']
            self.assertEqual(sorted(h.split(' ')[0] for h in hits), ['button#col-own', 'button#over-limit.column'], hits)

    def test_right_rail_only_on_duo(self):
        """Sora 11-30: the Duo outer-screen right-hand column must not appear at iPad / desktop widths."""
        col = ('<div style="position:fixed;right:17px;bottom:22px;display:flex;flex-direction:column;gap:6px">'
               + ''.join('<button style="width:50px;height:50px">%s</button>' % c for c in 'ABCD') + '</div>')
        row = ('<div style="position:fixed;right:17px;top:10px;display:flex;gap:6px">'
               + ''.join('<button style="width:44px;height:44px">%s</button>' % c for c in 'ABCD') + '</div>')
        br = self.br
        if True:
            def kinds(body, w, h, opts, cls=''):
                pg = br.new_page(viewport={'width': w, 'height': h})
                pg.set_content('<html class="%s"><body style="margin:0">%s</body></html>' % (cls, body))
                out = [i for i in pg.evaluate(CHECKS, opts)['issues'] if i['kind'] == 'right-rail-off-duo']
                pg.close()
                return out
            hit = kinds(col, 1133, 744, {'offDuo': True})
            self.assertEqual(len(hit), 1, hit)
            self.assertEqual(hit[0]['severity'], 'error')
            self.assertIn('4 controls stacked', hit[0]['msg'])
            self.assertEqual(len(kinds(col, 669, 951, {'offDuo': True})), 1)          # iPad portrait
            self.assertEqual(kinds(col, 1133, 744, {}), [])                            # Duo profile (no offDuo)
            self.assertEqual(kinds(col, 402, 874, {'offDuo': True}), [])               # phone width is not judged here
            self.assertEqual(kinds(row, 1133, 744, {'offDuo': True}), [])              # a top-right toolbar row is fine
            self.assertEqual(len(kinds('<p>x</p>', 1280, 820, {'offDuo': True}, 'rail')), 1)  # layout script's html.rail
            # t_0e372dde real-site false hit: settings (top), "back to bottom" (middle), send (bottom) on one edge
            apart = ''.join('<button style="position:fixed;right:16px;top:%dpx;width:44px;height:44px">%s</button>' % (t, c)
                            for t, c in ((14, 'S'), (626, 'D'), (754, 'G')))
            self.assertEqual(kinds(apart, 1280, 820, {'offDuo': True}), [])

    def test_display_baseline_flags_only_new_hits(self):
        hit = lambda kind, msg, rect: {'kind': kind, 'severity': 'report', 'msg': msg, 'rects': [rect]}
        def run():
            return [{'profile': 'duo', 'state': 's', 'issues': [
                hit('duo-edge-gap', 'button#a "A" is less than 8px from a screen edge', [2, 10, 40, 40]),
                hit('toolbar-alignment', 'div#bar controls differ in top or height by more than 1px', [10, 10, 44, 44]),
                hit('glass-opaque-backing', 'div.glass sits entirely on an opaque backing', [0, 0, 9, 9])]}]
        base = run()
        same = run(); RUNNER.display_promote(same, base)
        self.assertEqual([i['severity'] for i in same[0]['issues']], ['report'] * 3)
        swapped = run()   # same number of hits, another control
        swapped[0]['issues'][0]['msg'] = 'button#b "B" is less than 8px from a screen edge'
        moved = run(); moved[0]['issues'][1]['rects'] = [[10, 12, 44, 44]]
        glass = run(); glass[0]['issues'][2]['msg'] = 'div.other.glass sits entirely on an opaque backing'
        for case, idx in ((swapped, 0), (moved, 1)):
            RUNNER.display_promote(case, base)
            self.assertEqual([n for n, i in enumerate(case[0]['issues']) if i['severity'] == 'error'], [idx])
        RUNNER.display_promote(glass, base)
        self.assertEqual([i['severity'] for i in glass[0]['issues']], ['report'] * 3)

    def test_duo_right_column_reports_even_one_pixel_of_visible_web_control(self):
        profiles = json.loads((Path(HERE) / 'examples/developer.json').read_text())['profiles']
        for name in ('nc-duo', 'nc-duo-insets'):
            prof = profiles[name]
            self.assertEqual(prof['viewport'], [466, 678])
            for right, expected in [(466, True), (383, True), (382, False)]:
                with self.subTest(profile=name, right=right):
                    _, result = self.kinds(f'''<button id="reply" style="position:absolute;left:16px;
                        width:{right - 16}px;height:44px;bottom:0">Reply</button>
                        <button id="hidden" style="position:absolute;right:0;opacity:0">Hidden</button>''',
                        width=466, height=678, rules={'forbid': prof['forbid']})
                    hits = [i['msg'] for i in result['issues'] if i['kind'] == 'forbidden-region']
                    self.assertEqual(len(hits), int(expected))
                    if expected:
                        self.assertIn('#reply', hits[0])

    def test_concentric_radius(self):
        for outer, inner, expected in [(22, 22, True), (999, 12, True), (22, 16, False), (999, 999, False)]:
            with self.subTest(outer=outer, inner=inner):
                _, result = self.kinds(f'<div id=outer style="width:160px;padding:6px;background:#ddd;border-radius:{outer}px">'
                                       f'<button id=inner style="width:100%;height:44px;background:#fff;border-radius:{inner}px">Tab</button></div>')
                hits = [i for i in result['issues'] if i['kind'] == 'concentric-radius']
                self.assertEqual(bool(hits), expected)
                if hits:
                    self.assertIn('#outer', hits[0]['msg'])
                    self.assertIn('#inner', hits[0]['msg'])

    def test_concentric_through_unpainted_wrapper(self):   # PM 15:37 known answer: t_1dc03d68 1f47989 reports, 0d877a2 does not
        section = ('<section id=outer style="width:369px;padding:13px 14px 14px;border-radius:22px;background:rgba(120,120,128,.1)">'
                   '<h4 style="margin:0 0 8px">怎么回</h4><div style="display:flex;flex-direction:column;gap:8px">{}</div><p>note</p></section>')
        for radius, rules, expected in [('999px', {}, True), ('22px', {}, True), ('12px', {}, False), ('max(12px, calc(22px - 14px))', {}, False),
                                        ('12px', {'concentricMin': 8}, True)]:
            with self.subTest(radius=radius, rules=rules):
                opt = f'<button style="width:80%;min-height:54px;border:0;border-radius:{radius};background:#fff">A · 一排头像</button>'
                kinds, _ = self.kinds(section.format(opt * 2), rules=rules)
                self.assertEqual('concentric-radius' in kinds, expected)

    def test_concentric_skips_scrolled_content_and_far_controls(self):
        card = '<div style="width:324px;border-radius:22px;background:#eee"><div style="height:{h};overflow:auto;padding:12px">{body}</div></div>'
        block = '<div style="height:120px;margin-bottom:8px;border-radius:22px;background:#fff"></div>'
        for h, body, expected in [('200px', block * 3, False), ('auto', block, True),
                                  ('auto', '<div style="height:60px"></div><button style="height:44px;border:0;border-radius:999px;background:#08f">Go</button>', False),
                                  ('auto', '<button style="width:100%;height:80px;border:0;border-radius:999px;background:#08f">Go</button>', True)]:
            with self.subTest(h=h, body=body[:30]):
                kinds, _ = self.kinds(card.format(h=h, body=body))
                self.assertEqual('concentric-radius' in kinds, expected)

    def test_capsule_below_sheet_top_corners_does_not_share_their_radius(self):
        for y, expected in [(412, False), (0, True)]:
            with self.subTest(y=y):
                kinds, _ = self.kinds('<section style="position:relative;width:382px;height:500px;background:#eee;border-radius:22px 22px 0 0">'
                                      f'<div style="position:absolute;left:64px;right:12px;top:{y}px;height:67px;border-radius:999px;background:#ccc"></div></section>')
                self.assertEqual('concentric-radius' in kinds, expected)

    def test_input_box_at_window_square_end_is_not_judged_concentric(self):   # t_e87e9758: 记一条灵感 composer at cbW's square bottom
        win = ('<section id=win style="position:relative;width:382px;height:592px;background:#eee;border-radius:{r}">'
               '<div id=box style="position:absolute;left:64px;right:12px;bottom:25px;height:104px;border-radius:22px;background:#ccc">{field}</div></section>')
        for r, field, expected in [('22px 22px 0 0', '<textarea style="width:90%;border:0"></textarea>', False),   # input box at the square end: passes
                                   ('22px 22px 0 0', '<p>quote</p>', True),                                        # an ordinary block there is still judged
                                   ('22px', '<textarea style="width:90%;border:0"></textarea>', True)]:             # rounded end: input box still judged
            with self.subTest(r=r, field=field[:9]):
                kinds, _ = self.kinds(win.format(r=r, field=field))
                self.assertEqual('concentric-radius' in kinds, expected)

    def test_capsule_radius_uses_rendered_arc(self):
        for top, expected in [(3, True), (-3, True), (0, False), (2, False)]:
            with self.subTest(top=top):
                html = ('<div style="position:relative;width:107px;height:44px;background:#ddd;border-radius:999px">'
                        f'<button style="position:absolute;top:{top}px;left:3px;width:50px;height:44px;'
                        'background:#fff;border-radius:999px">Canvas</button></div>')
                kinds, _ = self.kinds(html)
                self.assertEqual('concentric-radius' in kinds, expected)

    def test_symmetric_inset(self):
        for padding, tag, expected in [('4px 12px 4px 4px', 'button', True), ('4px 4px 12px', 'button', True),
                                       ('4px 6px 4px 4px', 'button', False), ('4px 12px 4px 4px', 'div', False)]:
            with self.subTest(padding=padding, tag=tag):
                item = f'<{tag} style="flex:1;border:0;border-radius:16px;background:#fff">A</{tag}>'
                kinds, _ = self.kinds(f'<div style="display:flex;width:130px;border-radius:22px;background:#ddd;padding:{padding}">{item * 2}</div>')
                self.assertEqual('symmetric-inset' in kinds, expected)

    def test_symmetric_inset_ignores_out_of_flow_decoration(self):   # review of cb8f28b: a 3px absolute span hid a 4/12px row
        deco = '<span aria-hidden=true style="position:absolute;left:0;top:0;width:3px;height:3px;background:#f00;border-radius:2px"></span>'
        for padding, extra, expected in [('4px 12px 4px 4px', deco, True), ('4px 4px 12px', deco, True),
                                         ('4px', deco, False), ('4px 12px 4px 4px', '<p style="margin:0">text</p>', False)]:
            with self.subTest(padding=padding, extra=extra[:5]):
                item = '<button style="flex:1;border:0;border-radius:16px;background:#fff">A</button>'
                kinds, _ = self.kinds(f'<div style="position:relative;display:flex;width:130px;border-radius:22px;background:#ddd;padding:{padding}">{item * 2}{extra}</div>')
                self.assertEqual('symmetric-inset' in kinds, expected)

    def test_selected_distinct(self):
        for state, css, expected in [('aria-selected=true', '', True), ('aria-selected=false class=active', '', True),
                                     ('aria-selected=true', 'background:#eee', False), ('class=on', 'font-weight:700', False),
                                     ('aria-current=page', 'color:#fff', False)]:
            with self.subTest(state=state, css=css):
                kinds, _ = self.kinds('<div role=tablist><button role=tab ' + state + ' style="' + css + '">One</button>'
                                      '<button role=tab aria-selected=false>Two</button></div><style>button{background:#111;color:#000}</style>')
                self.assertEqual('selected-distinct' in kinds, expected)

    def test_ancestor_clipping(self):
        for css, child, expected in [('overflow:hidden', 'width:116px', True), ('overflow:clip', 'height:116px', True),
                                     ('overflow:auto;scrollbar-width:none', 'width:116px', True),
                                     ('overflow:auto;scrollbar-width:none', 'height:116px', False),
                                     ('overflow:scroll', 'width:116px', False), ('overflow:hidden', 'width:102px', False),
                                     ('overflow:hidden', 'position:absolute;left:0;width:116px', False),
                                     ('overflow:hidden', 'position:fixed;left:0;width:116px', False)]:
            with self.subTest(css=css, child=child):
                kinds, _ = self.kinds(f'<div style="width:100px;height:100px;{css}"><div style="width:80px;height:80px;background:#ddd;{child}"></div></div>')
                self.assertEqual('clipped-by-ancestor' in kinds, expected)

    def test_clipping_follows_overflow_clip_margin(self):   # review of cb8f28b: a 16px overhang drawn inside a 20px clip margin
        for css, expected in [('overflow:clip;overflow-clip-margin:0', True), ('overflow:clip;overflow-clip-margin:20px', False),
                              ('overflow:clip;overflow-clip-margin:content-box 10px;padding:5px', True),
                              ('overflow:clip;overflow-clip-margin:content-box 20px;padding:5px', False),
                              ('overflow:hidden;overflow-clip-margin:20px', True), ('overflow:clip;overflow-clip-margin:border-box;border:20px solid #eee', False),
                              ('overflow:auto;overflow-clip-margin:20px', False)]:
            with self.subTest(css=css):
                pg = self.br.new_page(viewport={"width": 402, "height": 600})
                pg.set_content(f'<body style="margin:0"><div style="width:100px;height:100px;box-sizing:content-box;{css}"><div id=c style="width:116px;height:50px;background:#00f"></div></div></body>')
                kinds = [i['kind'] for i in pg.evaluate(CHECKS, {})['issues']]
                # ground truth: does the browser still paint the child at its right edge?
                c = pg.evaluate('() => { const r = document.getElementById("c").getBoundingClientRect(); return document.elementFromPoint(r.right - 1, r.top + 10)?.id }')
                pg.close()
                if 'auto' not in css:
                    self.assertEqual(c != 'c', expected)
                self.assertEqual('clipped-by-ancestor' in kinds, expected)

    def test_clipping_tolerance_and_reasoned_exception(self):
        html = '<div style="width:100px;overflow:hidden"><button id=cut style="width:116px">Cut</button></div>'
        for rules, expected in [({'ancestorClipTol': 20}, False),
                                ({'ignore': [{'selector': '#cut', 'kinds': ['clipped-by-ancestor'], 'why': 'fixture'}]}, False),
                                ({'ancestorClipTol': 0}, True)]:
            with self.subTest(rules=rules):
                kinds, _ = self.kinds(html, rules=rules)
                self.assertEqual('clipped-by-ancestor' in kinds, expected)

    def test_full_width_strip_ok(self):
        k, _ = self.kinds('<div class=row>%s</div>' % ITEMS)
        self.assertNotIn("hscroll-edge", k)

    def test_strip_short_of_right_edge_reports(self):   # the T-093 case: right column reserved by shortening the strip
        k, r = self.kinds('<div class=row style="margin-right:84px">%s</div>' % ITEMS)
        self.assertIn("hscroll-edge", k)
        self.assertIn("right", [i["msg"] for i in r["issues"] if i["kind"] == "hscroll-edge"][0])

    def test_strip_short_of_left_edge_reports(self):
        k, _ = self.kinds('<div class=row style="margin-left:60px">%s</div>' % ITEMS)
        self.assertIn("hscroll-edge", k)

    def test_strip_running_under_toolbar_ok(self):      # extended to the edge, toolbar floats above it
        k, _ = self.kinds('<div class=row style="padding-right:100px">%s</div><button style="position:fixed;right:8px;top:100px;width:50px;height:200px">t</button>' % ITEMS)
        self.assertNotIn("hscroll-edge", k)

    def test_strip_beside_other_content_ok(self):       # sidebar (another control) occupies the gap
        k, _ = self.kinds('<nav style="position:fixed;left:0;top:0;bottom:0;width:80px;background:#eee"><button>menu</button></nav><div class=row style="margin-left:80px">%s</div>' % ITEMS)
        self.assertNotIn("hscroll-edge", k)

    def test_strip_inside_card_ok(self):                # a painted card narrower than the screen holds its own strip
        k, _ = self.kinds('<div style="margin:0 20px;padding:8px;background:#f4f4f4;border-radius:12px"><div class=row style="padding:0">%s</div></div>' % ITEMS)
        self.assertNotIn("hscroll-edge", k)

    # ---- edge-fade-unscrollable (Developer 11-26, Duo outer screen: a sheet's right 24px faded because its header stuck out) ----
    FADE = ("<style>.f{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 24px),transparent);"
            "width:300px;height:200px}.f>i{display:block;width:380px;height:40px;background:#ccc}</style>")

    def test_fade_on_box_that_cannot_scroll_reports(self):    # the 11-26 case: overflow hidden, content wider than the box
        k, _ = self.kinds(self.FADE + '<div class=f data-sfm=m style="overflow:hidden"><i></i></div>', rules={"edgeFade": "[data-sfm]"})
        self.assertIn("edge-fade-unscrollable", k)

    def test_fade_on_scrolling_strip_ok(self):
        k, _ = self.kinds(self.FADE + '<div class=f data-sfm=m style="overflow-x:auto"><i></i></div>', rules={"edgeFade": "[data-sfm]"})
        self.assertNotIn("edge-fade-unscrollable", k)

    def test_fade_rule_is_opt_in(self):
        k, _ = self.kinds(self.FADE + '<div class=f data-sfm=m style="overflow:hidden"><i></i></div>')
        self.assertNotIn("edge-fade-unscrollable", k)

    def test_nonscrolling_row_ignored(self):
        k, _ = self.kinds('<div class=row style="margin-right:84px"><div>a</div><div>b</div></div>')
        self.assertNotIn("hscroll-edge", k)

    # ---- outside-container (T-083): visible part of text / icon / control / painted box beyond its visual container ----
    @staticmethod
    def voice(bars, extra_style="", bubble_style=""):
        """A sent voice bubble like the Owner's 16:34 screenshot: play key | waveform bars (fixed width) | duration."""
        w = "".join('<i style="flex:none;width:3px;height:%d%%;background:currentColor"></i>' % (30 + (i * 37) % 60) for i in range(bars))
        return ('<div style="display:flex;justify-content:flex-end;padding:0 8px">'
                '<div class=vo style="max-width:240px;background:#d9d0ff;border-radius:18px;padding:7px 12px 7px 7px;color:#4b3aa8;%s">'
                '<div style="display:flex;align-items:center;gap:8px">'
                '<button style="flex:none;width:30px;height:30px;border-radius:50%%;border:0;background:rgba(255,255,255,.5)">&#9654;</button>'
                '<span class=wv style="display:flex;align-items:center;gap:2px;height:28px;%s">%s</span>'
                '<span class=dur style="font-size:13px;min-width:30px">0:28</span></div></div></div>') % (bubble_style, extra_style, w)

    def box_issues(self, body, rules=None, width=400):
        pg = self.br.new_page(viewport={"width": width, "height": 700})
        pg.set_content("<style>%s</style>%s" % (CSS, body))
        res = pg.evaluate(CHECKS, rules or {})
        pg.close()
        return [i for i in res["issues"] if i["kind"] == "outside-container"]

    def test_voice_duration_outside_bubble_reports(self):     # 40 bars no longer fit: the duration is drawn past the bubble's right edge
        iss = self.box_issues(self.voice(40))
        self.assertTrue(iss)
        self.assertTrue(any('"0:28"' in i["msg"] and "right" in i["msg"] for i in iss), [i["msg"] for i in iss])

    def test_voice_bubble_that_fits_ok(self):
        self.assertEqual(self.box_issues(self.voice(14)), [])

    def test_voice_bubble_waveform_gives_way_ok(self):      # the fix: the waveform shrinks / clips, the duration stays inside
        self.assertEqual(self.box_issues(self.voice(40, "flex:0 1 auto;min-width:0;overflow:hidden")), [])

    def test_transparent_parent_is_not_a_container(self):   # no background, no border: not a visual container
        self.assertEqual(self.box_issues('<div style="width:60px"><span style="white-space:nowrap">a long line of text</span></div>'), [])

    def test_text_past_bordered_box_reports(self):
        iss = self.box_issues('<div style="width:60px;border:1px solid #888"><span style="white-space:nowrap">a long line of text</span></div>')
        self.assertTrue(iss)

    def test_capsule_label_past_capsule_reports(self):      # a chip whose own text runs out of its painted background
        iss = self.box_issues('<span style="display:inline-block;width:40px;white-space:nowrap;background:#eee;border-radius:9px">T-123-very-long</span>')
        self.assertTrue(iss)

    def test_corner_badge_on_button_ok(self):
        self.assertEqual(self.box_issues('<button style="position:relative;margin:30px;width:44px;height:44px;background:#eee;border:0">'
                                         '<b style="position:absolute;top:-6px;right:-6px;width:16px;height:16px;border-radius:8px;background:red;font-size:10px">3</b></button>'), [])

    def test_fixed_child_leaves_the_container_ok(self):
        self.assertEqual(self.box_issues('<div style="width:80px;height:40px;background:#eee"><button style="position:fixed;left:200px;top:300px;width:60px;height:44px">x</button></div>'), [])

    def test_clip_path_inset_hides_the_clipped_part(self):  # a list clipped to a rail by clip-path: its hidden rows do not overlap the pane beside it
        body = ('<div style="position:absolute;left:0;top:0;width:300px;clip-path:inset(0 calc(100% - 60px) 0 0)"><button style="width:300px;height:44px">row name</button></div>'
                '<p style="position:absolute;left:80px;top:10px;margin:0">pane text</p>')
        k, _ = self.kinds(body)
        self.assertNotIn("overlap-control-text", k)

    def test_wrapped_link_is_its_line_pieces(self):        # a long link over 3 lines, a code capsule after it on its last line: no overlap
        body = ('<p style="width:220px;overflow-wrap:anywhere;font:16px/1.4 sans-serif">x <a href="#">https://example.com/a/very/long/path/without/spaces/at/all/x</a> '
                '<code style="background:#eee">T-083</code></p>')
        k, _ = self.kinds(body)
        self.assertNotIn("overlap-control-text", k)

    CLAMP = 'width:100px;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow-wrap:anywhere'
    LONG = 'one two three four five six seven eight nine ten eleven twelve'

    def test_clamped_hidden_lines_are_not_text(self):       # lines cut off by the element's own line-clamp are not drawn: a button right below does not overlap them
        body = ('<p style="position:relative;margin:0;%s">%s</p>' % (self.CLAMP, self.LONG)) + '<button style="margin-top:0;height:44px">go</button>'
        k, _ = self.kinds(body)
        self.assertNotIn("overlap-control-text", k)

    def test_ellipsis_cut_text_is_not_text(self):            # nowrap + text-overflow: the part cut at the right edge is not drawn: a button beside the cell does not overlap it
        body = ('<span style="position:absolute;left:0;top:0;display:block;width:60px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">%s</span>' % self.LONG
                + '<button style="position:absolute;left:80px;top:0;height:44px;width:80px">go</button>')
        k, _ = self.kinds(body)
        self.assertNotIn("overlap-control-text", k)

    def test_visible_lines_of_a_clamped_text_still_overlap(self):   # the two drawn lines are real: a button laid over them is still reported
        body = ('<p style="position:absolute;left:0;top:0;margin:0;%s">%s</p>' % (self.CLAMP, self.LONG)) + '<button style="position:absolute;left:20px;top:8px;height:44px;width:80px">go</button>'
        k, _ = self.kinds(body)
        self.assertIn("overlap-control-text", k)

    def test_unclipped_text_overflowing_its_box_still_overlaps(self):   # overflow visible: the text is drawn past its box, a real overlap
        body = ('<p style="position:absolute;left:0;top:0;margin:0;width:100px;height:20px;overflow-wrap:anywhere">%s</p>' % self.LONG) + '<button style="position:absolute;left:0;top:30px;height:44px;width:120px">go</button>'
        k, _ = self.kinds(body)
        self.assertIn("overlap-control-text", k)

    def test_overlapping_buttons_still_reported(self):
        k, _ = self.kinds('<button style="position:absolute;left:10px;top:10px;width:80px;height:44px">a</button>'
                          '<button style="position:absolute;left:50px;top:20px;width:80px;height:44px">b</button>')
        self.assertIn("overlap-controls", k)

    def test_whitelisted_with_ignore_box_ok(self):
        body = self.voice(40)
        self.assertEqual(self.box_issues(body, {"ignore": [{"selector": ".vo", "kinds": ["box"], "why": "test"}]}), [])

    # ---- shape law (设计规范 §0): control-shape, container-radius ----
    def shape(self, body, rules=None, head=""):
        pg = self.br.new_page(viewport={"width": 400, "height": 700})
        pg.set_content("<style>%s%s</style>%s" % (CSS, head, body))
        r = {"shape": {}}
        r.update(rules or {})
        res = pg.evaluate(CHECKS, r)
        pg.close()
        return [(i["kind"], i["msg"]) for i in res["issues"] if i["kind"] in ("control-shape", "container-radius")]

    BTN = '<button style="margin:20px;height:44px;padding:0 16px;border:0;background:#ddd;border-radius:%s">Filter</button>'

    def test_rounded_rect_button_reports(self):
        iss = self.shape(self.BTN % "12px")
        self.assertEqual([k for k, _ in iss], ["control-shape"], iss)

    def test_capsule_button_ok(self):
        self.assertEqual(self.shape(self.BTN % "999px"), [])
        self.assertEqual(self.shape(self.BTN % "22px"), [])      # 44 high: half the height (1px tolerance)

    def test_round_icon_button_ok(self):
        self.assertEqual(self.shape('<button style="margin:20px;width:44px;height:44px;border:0;background:#ddd;border-radius:50%">+</button>'), [])

    def test_square_icon_button_reports(self):
        self.assertTrue(self.shape('<button style="margin:20px;width:44px;height:44px;border:0;background:#ddd;border-radius:10px">+</button>'))

    def test_small_control_below_min_height_ok(self):        # under 28px tall: not checked (a badge, a tiny tag)
        self.assertEqual(self.shape('<button style="margin:20px;height:24px;border:0;background:#ddd;border-radius:4px">x</button>'), [])

    def test_transparent_button_has_no_shape_ok(self):        # a list row / text button: nothing drawn, no shape to check
        self.assertEqual(self.shape('<button style="display:block;width:100%;height:50px;border:0;background:none">row</button>'), [])

    def test_input_frame_reports(self):                       # the drawn box around a bare input is its frame
        iss = self.shape('<label style="display:flex;margin:20px;height:38px;padding:0 12px;border-radius:12px;background:#eee"><input style="border:0;background:none;flex:1"></label>')
        self.assertEqual([k for k, _ in iss], ["control-shape"], iss)
        self.assertIn("frame", iss[0][1])

    def test_onclick_div_reports(self):
        self.assertTrue(self.shape('<div onclick="1" style="margin:20px;width:120px;height:40px;background:#ddd;border-radius:8px">tap</div>'))

    def test_row_button_drawn_by_child_reports(self):        # transparent button whose look is a painted child filling it
        iss = self.shape('<button style="display:block;width:200px;margin:20px;padding:0;border:0;background:none"><span style="display:block;height:56px;background:#0a84ff;border-radius:14px">row</span></button>')
        self.assertEqual([k for k, _ in iss], ["control-shape"], iss)

    def test_grouped_list_row_ok(self):                      # a full-width row inside a rounded, clipping group: the group is the shape
        self.assertEqual(self.shape('<div style="margin:20px;border-radius:22px;overflow:hidden;background:#eee"><button style="display:block;width:100%;height:50px;border:0;background:#ddd">row</button></div>'), [])

    def test_tappable_card_is_a_container(self):            # a whole card that opens something: judged by the card tiers, not as a capsule
        card = '<div onclick="1" style="margin:20px;height:120px;background:#eee;border-radius:%s">ticket</div>'
        self.assertEqual([k for k, _ in self.shape(card % "14px")], ["container-radius"])
        self.assertEqual(self.shape(card % "22px"), [])

    def test_control_shape_ignored_with_why(self):
        self.assertEqual(self.shape(self.BTN % "12px", {"ignore": [{"selector": "button", "kinds": ["control-shape"], "why": "test"}]}), [])

    CARD = '<div style="margin:20px;height:100px;background:#eee;border-radius:%s">card</div>'

    def test_card_off_tier_reports(self):
        iss = self.shape(self.CARD % "14px")
        self.assertEqual([k for k, _ in iss], ["container-radius"], iss)

    def test_card_on_tier_ok(self):
        for r in ("22px", "24px", "30px", "36px", "var(--r-card)"):
            self.assertEqual(self.shape(self.CARD % r, head=":root{--r-card:22px}"), [], r)

    def test_tiers_follow_root_variables(self):             # the Owner tuned --r-card to 18: 18 passes, 22 no longer does
        head = ":root{--r-card:18px;--r-menu:24px;--r-sheet:30px;--r-alert:36px}"
        self.assertEqual(self.shape(self.CARD % "18px", head=head), [])
        self.assertTrue(self.shape(self.CARD % "22px", head=head))

    def test_square_and_capsule_boxes_ok(self):
        self.assertEqual(self.shape(self.CARD % "0"), [])
        self.assertEqual(self.shape('<span style="display:inline-block;margin:20px;width:60px;height:40px;background:#eee;border-radius:20px">tag</span>'), [])

    SHEET = '<section style="margin:20px;padding:16px;background:#f4f4f4;border-radius:30px"><h3 style="margin:0 0 8px">t</h3><div style="height:80px;background:#ddd;border-radius:%s">child</div></section>'

    def test_child_block_outer_minus_inset_ok(self):         # 30 - 16 = 14
        self.assertEqual(self.shape(self.SHEET % "14px"), [])
        self.assertEqual(self.shape(self.SHEET % "max(12px, calc(30px - 16px))"), [])

    def test_child_block_wrong_radius_reports(self):
        iss = self.shape(self.SHEET % "8px")
        self.assertEqual([k for k, _ in iss], ["container-radius"], iss)

    def test_child_block_not_below_12(self):                 # inset 24 from a 30 box: 6 would be too small, 12 is the floor
        body = '<section style="margin:20px;padding:24px;background:#f4f4f4;border-radius:30px"><div style="height:80px;background:#ddd;border-radius:%s">c</div></section>'
        self.assertEqual(self.shape(body % "12px"), [])
        self.assertTrue(self.shape(body % "6px"))

    def test_inline_code_in_text_ok(self):                   # wrapped inline code / search highlight: text decoration, not a container
        self.assertEqual(self.shape('<p style="width:120px;margin:20px">see <code style="background:#eee;border-radius:6px">a/very/long/path/name/that/wraps</code> here</p>'), [])

    def test_shape_off_without_option(self):
        k, _ = self.kinds(self.BTN % "12px" + self.CARD % "14px")
        self.assertFalse([x for x in k if x in ("control-shape", "container-radius")])


class PopupDrag(unittest.TestCase):
    """popup-drag: press a slider in an open layer, drag out, let go: the layer must still be there."""
    PAGE = ('<style>body{margin:0}#wrap{position:fixed;inset:0;background:rgba(0,0,0,.3)}#sheet{position:absolute;left:40px;right:40px;top:200px;bottom:0;background:#fff;border-radius:30px;padding:30px}'
            'input{width:250px}</style><div id=wrap><section id=sheet role=dialog aria-modal=true><input type=range aria-label=v></section></div>'
            '<script>document.getElementById("wrap").addEventListener("click",function(e){if(e.target===this)this.remove()})</script>')
    GUARD = ('<script>(function(){var d=null;addEventListener("pointerdown",function(e){d=e.target},true);addEventListener("click",function(e){var t=e.target,x=d;d=null;'
             'if(x&&t!==x&&t.contains(x)&&x.closest("[role=dialog]")&&!t.closest("[role=dialog]")){e.stopImmediatePropagation();e.preventDefault()}},true)})()</script>')

    @classmethod
    def setUpClass(cls):
        import sys
        sys.path.insert(0, HERE)
        import visual_check
        cls.vc = visual_check
        cls.pw = sync_playwright().start()
        cls.br = cls.pw.chromium.launch(executable_path=chrome())

    @classmethod
    def tearDownClass(cls):
        cls.br.close(); cls.pw.stop()

    def run_on(self, html):
        pg = self.br.new_page(viewport={"width": 400, "height": 700})
        pg.set_content(html)
        out = self.vc.popup_drag(pg, {"shape": {}, "ignore": []})
        alive = pg.evaluate("!!document.getElementById('sheet')")
        pg.close()
        return out, alive

    def test_layer_closing_on_drag_out_reports(self):        # the Kit page bug: release on the backdrop closes the sheet
        out, alive = self.run_on(self.GUARD.replace("<script>", "<!--").replace("</script>", "-->") + self.PAGE)
        self.assertEqual([i["kind"] for i in out], ["popup-drag"])
        self.assertFalse(alive)

    def test_layer_that_ignores_drag_out_ok(self):
        out, alive = self.run_on(self.GUARD + self.PAGE)
        self.assertEqual(out, [])
        self.assertTrue(alive)

    def test_no_layer_no_check(self):
        pg = self.br.new_page()
        pg.set_content('<input type=range>')
        self.assertEqual(self.vc.popup_drag(pg, {"shape": {}, "ignore": []}), [])
        pg.close()

    def test_severity_by_state(self):
        self.assertEqual(self.vc.shape_severity({"errorStates": ["kit-*"]}, "kit-list"), "error")
        self.assertEqual(self.vc.shape_severity({"errorStates": ["kit-*"]}, "board"), "warning")
        self.assertEqual(self.vc.shape_severity({}, "board"), "error")

    def test_exception_needs_a_reason(self):
        cfg = {"rules": {"ignore": [{"selector": ".a", "kinds": ["control-shape"]}, {"selector": ".b", "kinds": ["tap"]},
                                    {"selector": ".c", "kinds": ["container-radius"], "why": "sample stage"}]}, "profiles": {}, "states": []}
        self.assertEqual(self.vc.check_shape_ignores(cfg), ["rules: .a"])

    def test_new_rule_exceptions_need_a_reason(self):
        kinds = ('concentric-radius', 'symmetric-inset', 'selected-distinct', 'clipped-by-ancestor')
        for kind in kinds:
            with self.subTest(kind=kind):
                cfg = {'states': [{'name': 'example', 'rules': {'ignore': [{'selector': '.a', 'kinds': [kind], 'why': ' '}]}}]}
                self.assertEqual(self.vc.check_shape_ignores(cfg), ['state example: .a'])
                cfg['states'][0]['rules']['ignore'][0]['why'] = 'Known intentional crop'
                self.assertEqual(self.vc.check_shape_ignores(cfg), [])


# T-147: corner radii must come from the design spec (opt-in rules.radiusSpec). The fixtures are the family-journal "recommended / latest"
# switch as it was drawn before T-147 (a .seg strip: container radius 10, buttons radius 8 and min-height 44) and as it is drawn now.
JOURNAL_CSS = (".journal-tools{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:12px 16px}"
               ".glass{background:rgba(255,255,255,.55);box-shadow:0 2px 12px rgba(0,0,0,.14);border:0;color:#000}.cap{border-radius:999px}.txt{padding:0 18px;height:44px;font-weight:600}"
               ".seg{display:flex;padding:2px;border-radius:10px;background:rgba(120,120,128,.16)}"
               ".seg button{height:30px;padding:0 12px;border-radius:8px;font-size:14px;font-weight:600;min-height:44px;white-space:nowrap;border:0;background:transparent}"
               ".seg button[aria-pressed=true]{background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.14)}")
JOURNAL_OLD = ('<div class="journal-tools"><div class="seg" role="group" aria-label="家庭记录"><button type="button" data-journal-mode="recommend" aria-pressed="true">推荐</button>'
               '<button type="button" data-journal-mode="chronological" aria-pressed="false">按时间</button></div>'
               '<button type="button" class="glass cap txt press">我的手记</button></div>')
JOURNAL_NEW = ('<div class="journal-tools"><button type="button" class="glass cap txt press segm" data-segm="journal-mode" aria-haspopup="menu">推荐</button>'
               '<button type="button" class="glass cap txt press">我的手记</button></div>')


class RadiusSpec(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.br = cls.pw.chromium.launch(executable_path=chrome())

    @classmethod
    def tearDownClass(cls):
        cls.br.close(); cls.pw.stop()

    def radius(self, body, opts=None, css=""):
        pg = self.br.new_page(viewport={"width": 402, "height": 700})
        pg.set_content("<style>%s%s%s</style>%s" % (CSS, JOURNAL_CSS, css, body))
        res = pg.evaluate(CHECKS, {"radiusSpec": True} if opts is None else opts)
        pg.close()
        return [i for i in res["issues"] if i["kind"].startswith("radius-")]

    def test_old_family_journal_switch_is_reported(self):          # the T-147 case
        got = self.radius(JOURNAL_OLD)
        self.assertEqual({"radius-seg"}, {i["kind"] for i in got})
        self.assertIn("segmented control", got[0]["msg"])

    def test_old_family_journal_switch_buttons_alone_are_off_spec(self):   # even without the class name: container 10 / buttons 8 + painted fill
        k = self.radius(JOURNAL_OLD.replace('class="seg"', 'class="strip"'), css=".strip{display:flex;padding:2px;border-radius:10px;background:rgba(120,120,128,.16)}.strip button{border-radius:10px;background:#ddd}")
        self.assertIn("radius-off-spec", {i["kind"] for i in k})

    def test_rule_is_off_unless_enabled(self):
        self.assertEqual(self.radius(JOURNAL_OLD, opts={}), [])

    def test_new_family_journal_capsule_passes(self):
        self.assertEqual(self.radius(JOURNAL_NEW), [])

    def test_painted_button_with_radius_10_is_reported(self):
        got = self.radius('<button style="height:44px;padding:0 14px;border:0;background:#ddd;border-radius:10px">x</button>')
        self.assertEqual(["radius-off-spec"], [i["kind"] for i in got])
        self.assertIn("10px", got[0]["msg"])

    def test_login_button_radius_14_is_reported(self):               # the .lgb primary button before T-147
        got = self.radius('<button style="width:300px;height:50px;border:0;background:#0a84ff;color:#fff;border-radius:14px">x</button>')
        self.assertEqual(["radius-off-spec"], [i["kind"] for i in got])

    def test_capsule_radii_pass(self):                                # 44 high: anything >= 21 draws a capsule
        for r in ("999px", "50%", "22px", "24px", "30px", "36px"):
            self.assertEqual(self.radius('<button style="width:120px;height:44px;border:0;background:#ddd;border-radius:%s">x</button>' % r), [], r)

    def test_old_table_radii_now_fail(self):                          # T-287: the §6 table (6, 12, 18 ...) no longer passes a control
        for r in ("6px", "8px", "12px", "18px"):
            self.assertEqual(["radius-off-spec"], [i["kind"] for i in self.radius('<button style="width:120px;height:44px;border:0;background:#ddd;border-radius:%s">x</button>' % r)], r)

    # T-287: shape law only (设计规范 §0) — a menu row with radius 12 and a tag with radius 6 fail; tier containers and capsules pass
    MENU = ('<div role="menu" style="margin:20px;width:240px;padding:6px;border-radius:24px;background:#fff;box-shadow:0 4px 20px rgba(0,0,0,.2)">'
            '<button role="menuitem" style="display:block;width:100%%;height:40px;border:0;background:#e5e5ea;border-radius:%s">复制</button>'
            '<button role="menuitem" style="display:block;width:100%%;height:40px;border:0;background:none">删除</button></div>')
    TAG = '<div style="margin:20px"><span style="display:inline-block;height:20px;line-height:20px;padding:0 6px;background:#e5e5ea;font-size:12px;border-radius:%s">待处理</span></div>'
    CARD = '<div style="margin:20px;height:120px;padding:12px;background:#f2f2f7;border-radius:%s"><div style="height:80px;background:#fff;border-radius:%s">x</div></div>'

    def test_menu_row_radius_12_fails(self):
        got = self.radius(self.MENU % "12px")
        self.assertEqual(["radius-off-spec"], [i["kind"] for i in got], got)
        self.assertIn("capsule", got[0]["msg"])
        self.assertEqual(self.radius(self.MENU % "999px"), [])

    def test_tag_radius_6_fails(self):
        got = self.radius(self.TAG % "6px")
        self.assertEqual(["radius-off-spec"], [i["kind"] for i in got], got)
        self.assertIn("tag", got[0]["msg"])
        self.assertEqual(self.radius(self.TAG % "999px"), [])

    def test_four_tier_containers_pass(self):
        for t in ("22px", "24px", "30px", "36px"):
            self.assertEqual(self.radius('<div style="margin:20px;height:120px;background:#f2f2f7;border-radius:%s">x</div>' % t), [], t)
        self.assertEqual(self.radius(self.CARD % ("22px", "12px")), [])          # child = 22 - 12 inset -> 10, floor 12
        self.assertEqual(self.radius(self.CARD % ("36px", "24px")), [])          # child = 36 - 12

    def test_off_tier_container_and_child_fail(self):
        for outer, inner in (("20px", "0"), ("16px", "0"), ("14px", "0"), ("22px", "16px")):
            got = self.radius(self.CARD % (outer, inner))
            self.assertEqual(["radius-off-spec"], [i["kind"] for i in got], (outer, inner, got))

    def test_tier_follows_root_variable(self):                        # Owner tunes the tiers on the kit's shape card: the check follows :root
        css = ":root{--r-card:26px}"
        self.assertEqual(self.radius('<div style="margin:20px;height:120px;background:#eee;border-radius:26px">x</div>', css=css), [])
        self.assertTrue(self.radius('<div style="margin:20px;height:120px;background:#eee;border-radius:22px">x</div>', css=css))

    def test_same_verdict_with_or_without_rule_9(self):              # rule 9 on (errors or warnings) must not change rule 7
        for body in (self.MENU % "12px", self.TAG % "6px", self.CARD % ("20px", "0"), self.BTN44 % "12px"):
            base = [(i["kind"], i["msg"]) for i in self.radius(body)]
            for shape in ({}, {"severity": "warning"}):
                with self.subTest(body=body[:40], shape=shape):
                    self.assertEqual(base, [(i["kind"], i["msg"]) for i in self.radius(body, opts={"radiusSpec": True, "shape": shape})])
                    self.assertTrue(base)

    BTN44 = '<button style="margin:20px;width:160px;height:44px;border:0;background:#ddd;border-radius:%s">Filter</button>'

    def test_rule_9_does_not_report_the_same_box_twice(self):
        pg = self.br.new_page(viewport={"width": 402, "height": 700})
        pg.set_content("<style>%s</style>%s" % (CSS, self.BTN44 % "12px"))
        res = pg.evaluate(CHECKS, {"radiusSpec": True, "shape": {}})
        pg.close()
        self.assertEqual(["radius-off-spec"], [i["kind"] for i in res["issues"] if i["kind"] in ("radius-off-spec", "control-shape", "container-radius")])

    def test_shape_ignore_kinds_also_cover_rule_7(self):              # existing exceptions (kinds control-shape / container-radius) keep working
        body = '<button class="odd" style="height:44px;padding:0 14px;border:0;background:#ddd;border-radius:10px">x</button>'
        self.assertEqual(self.radius(body, opts={"radiusSpec": True, "ignore": [{"selector": ".odd", "kinds": ["control-shape"], "why": "test"}]}), [])

    def test_square_painted_button_is_reported(self):
        self.assertEqual(["radius-off-spec"], [i["kind"] for i in self.radius('<button style="width:120px;height:44px;border:0;background:#ddd;border-radius:0">x</button>')])

    def test_unpainted_square_button_ok(self):                        # a plain text row has no visible corners
        self.assertEqual(self.radius('<button style="width:200px;height:44px;border:0;background:transparent;border-radius:0">x</button>'), [])

    def test_square_row_clipped_by_rounded_group_ok(self):            # grouped list rows: the container draws the corners
        self.assertEqual(self.radius('<div style="margin:10px;overflow:hidden;border-radius:22px;background:#eee"><button style="display:block;width:100%;height:48px;border:0;background:#fff;border-radius:0">row</button></div>'), [])

    def test_half_round_circle_is_ok(self):
        self.assertEqual(self.radius('<button style="width:44px;height:44px;border:0;background:#ddd;border-radius:50%">x</button>'), [])

    def test_ignore_kind_radius_with_reason(self):
        body = '<button class="odd" style="height:44px;padding:0 14px;border:0;background:#ddd;border-radius:10px">x</button>'
        self.assertEqual(self.radius(body, opts={"radiusSpec": True, "ignore": [{"selector": ".odd", "kinds": ["radius"], "why": "test"}]}), [])

    def test_hidden_seg_not_reported(self):
        self.assertEqual(self.radius('<div class="seg" hidden><button>a</button></div>'), [])


class KitUnregistered(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.br = cls.pw.chromium.launch(executable_path=chrome())

    @classmethod
    def tearDownClass(cls):
        cls.br.close()
        cls.pw.stop()

    def hits(self, body, **rules):
        pg = self.br.new_page()
        self.addCleanup(pg.close)
        pg.set_content(body)
        return [i for i in pg.evaluate(CHECKS, {"kitDetect": [".part", ".row:has(svg)"], **rules})["issues"]
                if i["kind"] == "kit-unregistered"]

    def test_registered_catalog_row_only_exempts_the_row_itself(self):
        hits = self.hits('''<div id="kitlist">
          <div class="grp kit-l">
            <button class="li" id="catalog-row" data-kit="ui.menu.suggestion-row">
              <span>Suggestion row</span><span id="custom-child" role="slider">Custom slider</span>
            </button>
            <button class="li" id="unknown-id" data-kit="ui.unknown">Unknown row</button>
            <button class="li" id="custom-row">Custom row</button>
          </div>
          <button id="custom-button" data-kit="ui.menu.suggestion-row">Custom button</button>
        </div><div class="grp kit-l">
          <button class="li" id="outside" data-kit="ui.menu.suggestion-row">Outside the catalog</button>
        </div>''', kitEntryIds=["ui.menu.suggestion-row"])
        self.assertEqual({i["sel"] for i in hits},
                         {'#custom-child', '#unknown-id', '#custom-row', '#custom-button', '#outside'})

    def test_board_ticket_face_leaves_nested_control_unregistered(self):
        body = '''<div id="cbk"><section class="cbkc"><div class="cbkcs">
          <div class="cbk1" id="face" role="button" aria-haspopup="dialog" data-cbtix="T-011">Ticket
            <button id="custom">Custom action</button></div></div></section></div>'''
        self.assertEqual({i['sel'] for i in self.hits(body, kitEntryIds=['ui.card', 'ui.ticket-list'])}, {'#custom'})
        self.assertEqual({i['sel'] for i in self.hits(body)}, {'#face', '#custom'})

    def test_kit_part_and_its_descendants_do_not_report(self):
        self.assertEqual(self.hits('<button class=part>OK</button><div class="row"><svg width="10" height="10"></svg>'
                                   '<button>Nested</button></div><input type=hidden>'), [])

    def test_unregistered_controls_report_with_location(self):
        hits = self.hits('<button id="custom:action">New</button><input id=field><select id=choice></select>'
                         '<textarea id=comment></textarea><div role=slider id=scale>Scale</div>'
                         '<div id=pill style="cursor:pointer;border-radius:999px;background:#eee;width:90px">Pill</div>'
                         '<button hidden>Hidden</button>')
        self.assertEqual({i["sel"] for i in hits}, {r'#custom\:action', '#field', '#choice', '#comment', '#scale', '#pill'})
        self.assertTrue(all(i["severity"] == "error" and i["rects"] and "未登记控件" in i["msg"] for i in hits))

    def test_baseline_only_warns_for_the_recorded_state_and_control(self):
        from visual_check import kit_demote
        body = '<div id=bar><button class="mine on">Existing</button><button class=mine>New</button></div>'
        old, new = self.hits(body)
        self.assertNotEqual(old["sel"], new["sel"])
        baseline = {("board", old["sel"])}
        kit_demote([old, new], "settings", baseline)
        self.assertEqual([old["severity"], new["severity"]], ["error", "error"])
        kit_demote([old, new], "board", baseline)
        self.assertEqual([old["severity"], new["severity"]], ["warning", "error"])

    def test_catalog_uses_partitioned_parts_and_a_relative_baseline(self):
        import json
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        from visual_check import kit_detect
        with TemporaryDirectory() as path:
            root = Path(path)
            catalog = root / 'catalog.json'
            catalog.write_text(json.dumps({"entries": [
                {"id": "ui.a", "tier": "part", "detect": [".a"]},
                {"id": "ui.container", "tier": "assembly", "detect": ["#app"]},
                {"id": "ui.layout", "tier": "pattern", "detect": ["main"]},
                {"id": "mod.other", "tier": "part", "detect": ["body"]},
            ]}), encoding="utf-8")
            (root / 'base.tsv').write_text('# page\tselector\tnote\nboard\t#custom\tExisting\n', encoding="utf-8")
            with patch.dict(os.environ, {"KIT_CATALOG": str(catalog)}):
                self.assertEqual(kit_detect({"kit": {"baseline": "base.tsv"}, "_dir": path}),
                                 ([".a"], {("board", "#custom")}, ["mod.other", "ui.a", "ui.container", "ui.layout"]))

    def test_registration_follows_committed_kit_without_tier(self):     # t_e87e9758: Kit main writes no tier
        import json, subprocess
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch
        import visual_check
        with TemporaryDirectory() as path:
            root = Path(path)
            snap = root / 'snapshot.json'
            snap.write_text(json.dumps({"entries": [
                {"id": "ui.old", "tier": "part", "detect": [".old"]},              # only in the snapshot: still counts
                {"id": "ui.sheet", "tier": "assembly", "detect": [".sheet"]},      # known assembly: main without tier keeps it out
            ]}), encoding="utf-8")
            kit = root / 'kit'
            kit.mkdir()
            (kit / 'catalog.json').write_text(json.dumps({"entries": [
                {"id": "ui.sheet", "detect": [".sheet"]},
                {"id": "ui.new", "detect": ["#new"]},                              # registered on Kit main, no tier: counts
                {"id": "mod.x", "detect": ["body"]},
            ]}), encoding="utf-8")
            git = ['git', '-C', str(kit), '-c', 'user.name=t', '-c', 'user.email=t@t']
            subprocess.run(git + ['init', '-q', '-b', 'main'], check=True)
            subprocess.run(git + ['add', '.'], check=True)
            subprocess.run(git + ['commit', '-qm', 'k'], check=True)
            (kit / 'catalog.json').write_text('{"entries": [{"id": "ui.dirty", "detect": ["*"]}]}', encoding="utf-8")   # uncommitted: ignored
            (root / 'base.tsv').write_text('', encoding="utf-8")
            env = {k: v for k, v in os.environ.items() if k != "KIT_CATALOG"} | {"DIGITAQ_KIT_HOME": str(kit)}
            with patch.dict(os.environ, env, clear=True), patch.object(visual_check, "DEFAULT_KIT_CATALOG", str(snap)):
                selectors, _, ids = visual_check.kit_detect({"kit": {"baseline": "base.tsv"}, "_dir": path})
        self.assertEqual(selectors, ["#new", ".old"])
        self.assertEqual(ids, ["mod.x", "ui.new", "ui.old", "ui.sheet"])

    def test_unregistered_control_still_reported_with_untiered_catalog(self):   # a control no detect covers stays an error
        hits = self.hits('<button class="part">ok</button><button id="stray">stray</button>', kitDetect=["#new", ".part"])
        self.assertEqual([h["sel"] for h in hits], ["#stray"])


class ColorChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.br = cls.pw.chromium.launch(executable_path=chrome())

    @classmethod
    def tearDownClass(cls):
        cls.br.close()
        cls.pw.stop()

    def color_hits(self, body, kind):
        pg = self.br.new_page(viewport={'width': 400, 'height': 700})
        self.addCleanup(pg.close)
        pg.set_content(body)
        return [i for i in pg.evaluate(CHECKS, {})['issues'] if i['kind'] == kind]

    def test_t186_menu_badge_loses_its_background_variable(self):
        from pathlib import Path
        fixture = (Path(HERE) / 'fixtures/t186-menu-badge.html').read_text(encoding='utf-8')
        hits = self.color_hits(fixture, 'undefined-color-var')
        self.assertEqual(len(hits), 1)
        self.assertTrue(hits[0]['sel'].startswith('#chm > '))
        self.assertIn('.cbn.t186bd', hits[0]['sel'])
        self.assertEqual((hits[0]['var'], hits[0]['property'], hits[0]['severity']),
                         ('--cbo', 'background-color', 'error'))

    def contrast(self, body, width=400):
        pg = self.br.new_page(viewport={'width': width, 'height': 700})
        self.addCleanup(pg.close)
        pg.set_content(body)
        return self.contrast_on_page(pg)

    def contrast_on_page(self, pg):
        from visual_check import contrast_issues
        res = pg.evaluate(CHECKS, {})
        self.assertFalse([i for i in res['issues'] if i['kind'] == 'text-contrast'])
        return contrast_issues(pg, res['contrast'], 1)

    def test_t186_menu_badge_white_on_white(self):
        from pathlib import Path
        fixture = (Path(HERE) / 'fixtures/t186-menu-badge.html').read_text(encoding='utf-8')
        hits, undetermined = self.contrast(fixture)
        self.assertEqual([(i['ratio'], i['minimum'], i['severity']) for i in hits], [(1, 4.5, 'error')])
        self.assertIn('.cbn.t186bd', hits[0]['sel'])
        self.assertEqual(undetermined, [])

    def test_only_winning_unresolved_color_declarations_report(self):
        html = '''<style>
        #foreground {color:var(--lost-ink)}
        @media (min-width:1000px) {#fallback {color:var(--inactive)}}
        #overridden {background:var(--overridden);background-color:white}
        .old {color:var(--overridden-again)} #overridden {color:black}
        #visible {border:1px solid; border-color:var(--lost-border)}
        main { & > #nested:is(p,div) { color:VAR(--nested) } }
        </style><main style="--defined:black;color:green">
          <p id=foreground>Inherited green</p><p id=visible>Border</p>
          <p id=fallback style="color:var(--missing,var(--defined,var(--unused)))">Fallback</p>
          <p class=old id=overridden>Literal winners</p>
          <p id=nested>Nested rule</p>
          <p style="--empty: ;color:var(--empty)">Defined but empty</p>
          <p id=inline style="color: var(--inline, var(--lost-fallback))">Inline with unresolved fallback</p>
          <p hidden style="color:var(--hidden)">Hidden</p>
        </main>'''
        hits = self.color_hits(html, 'undefined-color-var')
        self.assertEqual({(i['sel'], i['var'], i['property']) for i in hits}, {
            ('#foreground', '--lost-ink', 'color'), ('#visible', '--lost-border', 'border-color'),
            ('#nested', '--nested', 'color'), ('#inline', '--lost-fallback', 'color'),
        })

    def test_contrast_does_not_sample_text_under_a_floating_glass_control(self):
        page = self.br.new_page()
        self.addCleanup(page.close)
        page.set_content('''<style>
          p{position:absolute;margin:0;color:#888}
          button{position:absolute;top:8px;left:8px;width:150px;height:44px;border:0;background:none;border-radius:999px}
          button::before{content:"";position:absolute;inset:0;border-radius:inherit;backdrop-filter:blur(2px);background:#fff9}
        </style>
        <p id=covered style="left:25px;top:22px">Covered</p>
        <p id=partial style="left:130px;top:22px">Partly exposed</p>
        <p id=exposed style="left:25px;top:57px">Exposed</p>
        <button aria-label="Add"></button>''')
        targets = {t['sel'] for t in page.evaluate(CHECKS, {})['contrast']}
        self.assertNotIn('#covered', targets)
        self.assertTrue({'#partial', '#exposed'} <= targets)

    def test_contrast_uses_nearest_surface_and_wcag_size_threshold(self):
        hits, _ = self.contrast('''<section style="background:white;color:#888">
          <p id=regular>Small on white</p><p style="font-size:24px">Large on white</p>
          <p style="font:bold 14pt sans-serif">Bold large on white</p>
          <p id=not-large style="font:19px sans-serif">Not a large font</p>
          <p id=large-fail style="font-size:24px;color:#aaa">Large but too faint</p>
          <div style="background:black"><span style="color:white">Nearest opaque background</span></div>
          <div style="background:rgba(0,0,0,.9)"><span style="color:white">Translucent dark background</span></div>
          <p style="opacity:0;color:white">Hidden</p>
        </section>''')
        self.assertEqual({(i['sel'], i['minimum']) for i in hits}, {
            ('#regular', 4.5), ('#not-large', 4.5), ('#large-fail', 3),
        })

    def test_contrast_reads_the_painted_backdrop(self):
        from unittest.mock import patch

        pg = self.br.new_page(viewport={'width': 400, 'height': 700})
        self.addCleanup(pg.close)
        screenshot = pg.screenshot
        first_sample = True

        def screenshot_then_change_backdrop(*args, **kwargs):
            nonlocal first_sample
            frame = screenshot(*args, **kwargs)
            if first_sample:
                first_sample = False
                # Change the real backdrop after h1; it cannot cycle back before h2.
                pg.locator('#moving').evaluate("el => { el.style.backgroundColor = '#fff'; }")
            return frame

        black_png = 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%274%27 height=%274%27%3E%3Crect width=%274%27 height=%274%27 fill=%27black%27/%3E%3C/svg%3E")'
        pg.set_content('''<style>body{background:white;font:16px sans-serif}
          div,input{width:265px;border:0;padding:9px;margin:8px}
          .pseudo{position:relative;isolation:isolate}.pseudo::before{content:'';position:absolute;inset:0;z-index:-1;background:black}
          #half{background:linear-gradient(90deg,black 50%%,white 50%%);color:#777}
          input::placeholder{color:#aaa}
          #moving{color:#777;background:#555}
        </style>
        <div id=pseudo class=pseudo style="color:white">White text on black (pseudo)</div>
        <div id=gradient style="background:linear-gradient(black,black);color:black">Black text on black (gradient)</div>
        <div id=image style='background:%s 0 0/4px;color:black'>Black text on a black image</div>
        <div id=half>Grey text half on black, half on white</div>
        <div id=normal style="color:#aaa">Faint text on plain white</div>
        <div id=filtered style="filter:invert(1);color:#aaa">Drawn through a filter</div>
        <div id=moving>Backdrop that keeps changing</div>
        <button disabled style="color:#aaa;background:white">Disabled</button>
        <input placeholder="Placeholder" style="color:black;background:white">''' % black_png)
        with patch.object(pg, 'screenshot', screenshot_then_change_backdrop):
            hits, undetermined = self.contrast_on_page(pg)
        got = {i['sel']: round(i['ratio'], 2) for i in hits}
        self.assertEqual(set(got), {'#gradient', '#image', '#half', '#normal', 'input:nth-child(1 of input)'})
        self.assertEqual((got['#gradient'], got['#image'], got['#normal']), (1, 1, 2.32))
        self.assertLess(got['#half'], 4.5)
        self.assertEqual({(u['sel'], u['why']) for u in undetermined},
                         {('#filtered', 'filter'), ('#moving', 'backdrop changes between frames')})

    def test_glass_contrast_uses_webkit_and_reads_the_painted_backdrop(self):
        from io import BytesIO
        from PIL import Image

        with self.assertRaisesRegex(ValueError, 'require WebKit, got chromium'):
            RUNNER.require_webkit(self.br)
        with self.pw.webkit.launch() as browser:
            RUNNER.require_webkit(browser)
            pg = browser.new_page(viewport={'width': 400, 'height': 300})
            pg.set_content('''<section style="background:white;display:flow-root">
              <div id="glass" style="width:265px;padding:9px;font:16px sans-serif;color:white;
                -webkit-backdrop-filter:invert(1);backdrop-filter:invert(1);background:rgba(0,0,0,.05)">
                White text on glass</div></section>''')
            # Contrast follows painted pixels even if a compositor omits the declared filter.
            pixel = Image.open(BytesIO(pg.locator('#glass').screenshot())).getpixel((260, 10))
            assert isinstance(pixel, tuple)
            hits, undetermined = self.contrast_on_page(pg)
            self.assertEqual([i['sel'] for i in hits], ['#glass'] if pixel[0] >= 119 else [])
            self.assertEqual(undetermined, [])

    def test_contrast_reads_color_mix_ink_the_same_in_webkit(self):
        # e040: WebKit ignores the float16 canvas and returned 0-255 bytes read as 0-1, so every
        # color-mix()/color() ink looked white and failed at ~1.0. Both engines must agree.
        html = '''<section style="background:white;font:16px sans-serif">
          <p id=dark style="color:color-mix(in srgb, #000 85%, #fff)">Dark mixed ink</p>
          <p id=srgb style="color:color(srgb 0.1 0.1 0.1)">Dark color() ink</p>
          <p id=faint style="color:color-mix(in srgb, #000 25%, #fff)">Too faint mixed ink</p>
        </section>'''
        got = {}
        with self.pw.webkit.launch() as browser:
            for name, br in (('chromium', self.br), ('webkit', browser)):
                pg = br.new_page(viewport={'width': 400, 'height': 300})
                pg.set_content(html)
                hits, _ = self.contrast_on_page(pg)
                got[name] = {i['sel']: round(i['ratio'], 1) for i in hits}
                pg.close()
        self.assertEqual(set(got['webkit']), {'#faint'})
        self.assertEqual(got['webkit'], got['chromium'])
        self.assertGreater(got['webkit']['#faint'], 1.5)

    def test_contrast_reports_text_partly_invisible_on_gradient(self):
        hits, undetermined = self.contrast('''<style>body{background:#fff;font:16px sans-serif;margin:0}
          #b4{width:300px;padding:6px;margin:4px;
              background:linear-gradient(90deg,#000 50%,#fff 50%);color:#000}
        </style><div id=b4>B4 half black half white BAD</div>''', width=402)
        self.assertEqual([(i['sel'], i['ratio'], i['bg'], i['severity']) for i in hits],
                         [('#b4', 1, '#000000', 'error')])
        self.assertEqual(undetermined, [])

    FADE = '''<style>body{margin:0;background:#fff;font:16px sans-serif}
      #fade{height:320px;%s}.low{color:#bbb;margin:0;padding:8px}</style>
      <div id=fade><p id=top class=low>Faint text under the fade</p><p style="height:120px"></p>
      <p id=mid class=low>Faint text in the open middle</p></div>'''
    MASK = '-webkit-mask-image:linear-gradient(transparent 0 60px,#000 80px);mask-image:linear-gradient(transparent 0 60px,#000 80px)'

    def test_contrast_of_text_hidden_by_a_mask_is_undetermined(self):
        # t_97c03fcb: a block fades its top out with mask-image; text there is not on screen,
        # so neither probe fill changes a pixel. Do not grade it against whatever is in its box.
        hits, undetermined = self.contrast(self.FADE % self.MASK)
        self.assertEqual([i['sel'] for i in hits], ['#mid'])   # the visible middle of the same block still reports
        self.assertEqual([(u['sel'], u['why']) for u in undetermined], [('#top', 'text not painted (masked or covered)')])

    def test_contrast_of_masked_text_over_another_label_is_undetermined(self):
        # 0.72.0 desk ticket-lanes / ticket-activity-open: the faded-out text lies where the bar's own
        # chips are drawn, so the all-text probe finds the chips' glyphs in its box. Judge it on its own glyphs.
        hits, undetermined = self.contrast('''<style>body{margin:0;background:#fff;font:16px sans-serif}
          #bar{position:absolute;top:0;left:0;width:400px;height:60px;background:#dceeff}
          #bar span{position:absolute;left:8px;top:8px;color:#2f6fb0;font-weight:700}
          #fade{position:relative;height:320px;-webkit-mask-image:linear-gradient(transparent 0 60px,#000 80px);mask-image:linear-gradient(transparent 0 60px,#000 80px)}
          .low{color:#5a7590;margin:0;padding:8px}</style>
          <div id=bar><span id=chip>Running label here</span></div>
          <div id=fade><p id=top class=low>Hidden note text</p></div>''')
        self.assertNotIn('#top', {i['sel'] for i in hits})
        self.assertIn(('#top', 'text not painted (masked or covered)'), {(u['sel'], u['why']) for u in undetermined})

    def test_contrast_of_the_same_text_without_a_mask_reports(self):
        hits, undetermined = self.contrast(self.FADE % '')
        self.assertEqual({i['sel'] for i in hits}, {'#top', '#mid'})
        self.assertEqual(undetermined, [])

    def test_contrast_probe_leaves_the_page_as_it_was(self):
        from visual_check import contrast_issues
        pg = self.br.new_page()
        self.addCleanup(pg.close)
        pg.set_content('<p id=a style="color:#777;transition:color 2s;-webkit-text-fill-color:#777">Text</p>')
        before = pg.screenshot()
        contrast_issues(pg, pg.evaluate(CHECKS, {})['contrast'], 1)
        self.assertEqual(pg.evaluate('() => [document.styleSheets.length, getComputedStyle(a).webkitTextFillColor, document.getAnimations().length]'),
                         [0, 'rgb(119, 119, 119)', 0])
        self.assertEqual(pg.screenshot(), before)

    def test_queue_sampling_stabilizes_motion_without_hiding_contrast_error(self):
        from visual_check import contrast_issues, settle_sample
        pg = self.br.new_page(viewport={'width': 400, 'height': 200})
        self.addCleanup(pg.close)
        pg.set_content('''<style>
          @keyframes move {to {transform:translateX(40px)}}
          @keyframes glow {from {background:white} to {background:black}}
          #wrap {animation:move 10s forwards}
          #ink {color:#aaa;animation:glow 1s infinite alternate}
        </style><div id=wrap><p id=ink>Low contrast at the reproducible phase</p></div>''')
        settle_sample(pg)
        self.assertEqual(pg.locator('#wrap').bounding_box()['x'], 48)
        self.assertEqual(pg.locator('#ink').evaluate('(e) => e.getAnimations()[0].currentTime'), 0)
        hits, undetermined = contrast_issues(pg, pg.evaluate(CHECKS, {})['contrast'], 1)
        self.assertEqual([(i['sel'], i['bg']) for i in hits], [('#ink', '#ffffff')])
        self.assertEqual(undetermined, [])

    def test_winning_declaration_probe_restores_styles(self):
        pg = self.br.new_page()
        self.addCleanup(pg.close)
        pg.set_content('<style>#a{color:var(--missing);background:var(--paint);background-image:none}</style>'
                       '<p id=a style="  --paint: white; border-color: var(--missing-border) ">Keep styles</p>')
        read = '''() => {const a = document.querySelector('#a'), s = getComputedStyle(a);
            return [a.getAttribute('style'), document.styleSheets[0].cssRules[0].cssText,
                    s.color, s.backgroundColor, s.borderTopColor];}'''
        before = pg.evaluate(read)
        issues = pg.evaluate(CHECKS, {})['issues']
        self.assertEqual({i['var'] for i in issues if i['kind'] == 'undefined-color-var'}, {'--missing', '--missing-border'})
        self.assertEqual(pg.evaluate(read), before)

    def test_color_baseline_matches_rule_profile_state_selector_and_variable(self):
        from visual_check import color_demote
        undefined = {'kind': 'undefined-color-var', 'sel': '#badge', 'var': '--cbo', 'property': 'background-color'}
        contrast = {'kind': 'text-contrast', 'sel': '#badge'}
        issues = [dict(x, severity='error', msg='test') for x in
                  (undefined, contrast, dict(undefined, var='--new'), dict(contrast, sel='#new'),
                   {'kind': 'overlap', 'sel': '#badge'})]
        baseline = {('phone', 'page-menu', 'undefined-color-var', '#badge', 'background-color', '--cbo'),
                    ('phone', 'page-menu', 'text-contrast', '#badge', '', '')}
        color_demote(issues, 'desktop', 'page-menu', baseline)
        color_demote(issues, 'phone', 'other-menu', baseline)
        self.assertTrue(all(i['severity'] == 'error' for i in issues))
        color_demote(issues, 'phone', 'page-menu', baseline)
        self.assertEqual([i['severity'] for i in issues], ['warning', 'warning', 'error', 'error', 'error'])


if __name__ == "__main__":
    unittest.main()

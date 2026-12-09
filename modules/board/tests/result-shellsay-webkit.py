"""Run handover shellsay assertions against the *prototype shell*, NOT the candidate.
Usage (existing Playwright Python): python result-shellsay-webkit.py SOURCE NEW_OUTPUT
Run from repo root. No listener, no access to deployed assets or external origins.
"""
import os
import sys
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from tempfile import TemporaryDirectory

src, out = map(lambda v: Path(v).resolve(), sys.argv[1:])
out.mkdir()
assets = Path('frontend/out/web-developer').resolve()
origin = 'http://127.0.0.1:19897'

def substitute(code, a, b):
    assert code.count(a) == 1, a
    return code.replace(a, b)

with TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    # Preserve handover's construction recipe, except its production asset directory.
    build = src / 'build.py'
    recipe = substitute(build.read_text(), "Path('~/docker/DigitaqDeveloper-prod/web')", 'isolated_assets')
    os.environ['DIGITAQ_KIT_HOME'] = str(root / 'use-handover-kit')
    sys.argv = [str(build), str(root)]
    exec(compile(recipe, str(build), 'exec'), {'__file__': str(build), 'isolated_assets': assets})
    def intercept(route):
        u = urlsplit(route.request.url)
        if u.scheme + '://' + u.netloc != origin or route.request.method != 'GET':
            return route.abort()
        path = (root / u.path.lstrip('/')).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            return route.fulfill(status=404, body='')
        return route.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
    check = src / 'checks/shellsay.py'
    suite = substitute(check.read_text(), "p.chromium.launch(executable_path=os.path.expanduser('~/.local/bin/headless-chrome'))", 'p.webkit.launch()')
    suite = substitute(suite, 'pg.goto(base);', "pg.context.route('**/*', intercept); pg.context.route_web_socket('**/*', lambda s:s.close()); pg.goto(base);")
    suite = substitute(suite, 'for name, d, f in', "pg.screenshot(path=out+'/initial.png');\n    for name, d, f in")
    sys.argv = [str(check), str(out), origin + '/index.html']
    exec(compile(suite, str(check), 'exec'), {'intercept': intercept})

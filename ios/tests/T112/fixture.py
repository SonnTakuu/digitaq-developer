"""Loopback-only synthetic fixture; no production data or credentials."""
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HTML = b'''<!doctype html><html class="booting"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{font:17px -apple-system;margin:100px 24px;background:#fff;color:#111}button{font:inherit;padding:14px;border-radius:24px}#target{font-size:34px}#splash{position:fixed;inset:0;background:white}html:not(.booting) #splash{display:none}</style><div id="splash">Synthetic Launch</div><h2>T-112 Synthetic Board</h2><div id="target">home</div><p>No Account / No Live Data</p><button onclick="window.NWEB_PUSH_ROUTE=window.savedRoute">Restore Route</button><script>
window.loggedIn=true;window.meU=()=>window.loggedIn?{id:'test'}:null;
window.calls=0;window.target='home';window.bootSamples=1;
window.NWEB_PUSH_ROUTE=function(p){window.calls++;window.target=new URL(p,location.origin).searchParams.get('card');document.getElementById('target').textContent=window.target;history.pushState(null,'',p);return true};window.savedRoute=window.NWEB_PUSH_ROUTE;
if(new URLSearchParams(location.search).has('collab'))window.NWEB_PUSH_ROUTE(location.pathname+location.search);
document.documentElement.classList.remove('booting');
</script></html>'''

class Handler(BaseHTTPRequestHandler):
    documents = 0
    def log_message(self, *_):
        pass
    def do_GET(self):
        if self.path == '/metrics':
            body = json.dumps({'documents': Handler.documents}).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
        else:
            Handler.documents += 1
            print(json.dumps({'document': Handler.documents, 'targetURL': self.path}), flush=True)
            # Every initial home request is deliberately slow.
            if self.path == '/':
                time.sleep(1.5)
            body = cold_html() if 'real=1' in self.path else HTML
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

def cold_html():
    # Real frontend deep-link parsing, timeout consumer and route function.
    front = (Path(__file__).resolve().parents[3] / 'frontend/nweb.tpl.html').read_text()
    read = front[front.index('function cbDlRead('):front.index('function cbDlConv(')]
    consume = front[front.index('function cbDlTry('):front.index('function cbDlBoard(')]
    route = front[front.index('var cb0route='):front.index('/* ================= b91')]
    setup = '''window.now=0;Date.now=()=>now;window.loggedIn=+(new URLSearchParams(location.search).get('delay'))===0;
    window.calls=0;window.opened=0;window.target='home';var CB={k:'pm'},CH={cur:'pm'},S={g:3},CFG={routing:'path'};
    function meU(){return loggedIn?{}:null}function cbDlReady(){return true}function cbDlConv(){return 'pm'}function $(id){return true}
    function rapply(){}function rread(){}function draw(){}function rsync(){}function cbMulti(){return false}function cbClose(){}
    function cbDlCard(o){opened++;target=o.card;document.body.textContent='Target: '+target}function cbDlBoard(){opened++;target='board'};
    '''
    end = '''var realRoute=NWEB_PUSH_ROUTE;NWEB_PUSH_ROUTE=function(p){calls++;return realRoute(p)};cbDlTry();window.coldReady=true;'''
    return ('<!doctype html><body>Cold Login Test<script>'+setup+read+consume+route+end+'</script>').encode()

if __name__ == '__main__':
    import sys
    server = ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), Handler)
    print(json.dumps({'port': server.server_address[1]}), flush=True)
    server.serve_forever()

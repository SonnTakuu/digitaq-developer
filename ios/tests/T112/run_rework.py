"""Run only on the explicitly ops-approved existing simulator; no boot/reset."""
from pathlib import Path
import subprocess, json, os, signal, time, urllib.request, sys
ROOT=Path(__file__).resolve().parents[3]
UDID='102E7447-5E86-4D9C-B686-E0E6D5158E68'
BUNDLE='life.digitaq.t112.probe'
def sim(*args):
    return subprocess.check_output(['xcrun','simctl',*args],text=True).strip()
state=json.loads(sim('list','devices','booted','-j'))
assert any(d['udid']==UDID for ds in state['devices'].values() for d in ds)
sim('install',UDID,str(ROOT/'evidence/T112Probe.app'))
for mode in (sys.argv[1:] or ['0','46000','120000','core','followup']):
    server=subprocess.Popen(['python3','-u',str(Path(__file__).with_name('fixture.py')),'0'],stdout=subprocess.PIPE,text=True)
    assert server.stdout is not None
    pid=None
    try:
        port=json.loads(server.stdout.readline())['port']
        origin=f'http://127.0.0.1:{port}'
        assert json.load(urllib.request.urlopen(origin+'/metrics'))['documents']==0
        docs=Path(sim('get_app_container',UDID,BUNDLE,'data'))/'Documents'
        # Delete only this test App's own stale result receipts before launch.
        for name in ['success.json','failure.json']: (docs/name).unlink(missing_ok=True)
        flags=['-T112CoreOnly','1'] if mode=='core' else (['-T112ColdLogin','0','-T112Followup','1'] if mode=='followup' else ['-T112ColdLogin',mode])
        receipt=sim('launch',UDID,BUNDLE,'-NWEBDevOrigin',origin,'-NWEBAppBound','0',*flags)
        pid=int(receipt.rsplit(':',1)[1].strip())
        deadline=time.monotonic()+75
        while time.monotonic()<deadline and not any((docs/n).exists() for n in ['success.json','failure.json']):time.sleep(.25)
        if (docs/'failure.json').exists():raise AssertionError((docs/'failure.json').read_text())
        result=json.loads((docs/'success.json').read_text())
        assert result['passed'] is True
        result['simulator']=UDID
        (ROOT/f'evidence/rework-sim-{mode}.json').write_text(json.dumps(result,indent=2))
        print(json.dumps({'mode':mode,'passed':result['passed'],'documents':result.get('documents'),'visible':result.get('visible'),'results':result.get('results')}),flush=True)
    finally:
        if pid:
            try:os.kill(pid,signal.SIGTERM)
            except ProcessLookupError:pass
        server.terminate();server.wait(timeout=5)
        (ROOT/f'evidence/rework-fixture-{mode}.log').write_text(server.stdout.read())
        if pid:
            status=subprocess.run(['ps','-p',str(pid),'-o','pid='],capture_output=True,text=True)
            for _ in range(30):
                status=subprocess.run(['ps','-p',str(pid),'-o','pid='],capture_output=True,text=True)
                if not status.stdout.strip():break
                time.sleep(.1)
            assert not status.stdout.strip(), f'Own probe still alive: {pid}'
        print(json.dumps({'mode':mode,'cleanup':'own probe and fixture stopped','probePID':pid,'serverPID':server.pid}),flush=True)

import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch
import tempfile
import subprocess
import shutil
from unittest import skipUnless

spec=importlib.util.spec_from_file_location('video_cli',Path(__file__).parents[1]/'nweb_pm.py')
assert spec and spec.loader
cli=importlib.util.module_from_spec(spec);spec.loader.exec_module(cli)

class VideoReceiptTests(TestCase):
 @skipUnless(shutil.which('ffmpeg'), 'requires ffmpeg')
 def test_local_window_returns_consecutive_source_times(self):
  with tempfile.TemporaryDirectory() as d:
   source=Path(d)/'source.mkv'
   subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=size=64x48:rate=8',
                   '-t','2','-c:v','ffv1',str(source)],check=True)
   args=cli.build_parser().parse_args(['video','frames',str(source),'--start','0.51','--count','3'])
   result=args.func(None,args)
   self.assertEqual([f['atSeconds'] for f in result['frames']],[0.625,0.75,0.875])
   self.assertTrue(all(Path(f['path']).read_bytes().startswith(b'\x89PNG') for f in result['frames']))
   args.start=1.8
   self.assertEqual([f['atSeconds'] for f in args.func(None,args)['frames']],[1.875])
   args.start=3
   with self.assertRaises(cli.CliError): args.func(None,args)
   for start,count in [(0,0),(0,25),(-1,1),(float('nan'),1)]:
    args.start,args.count=start,count
    with self.assertRaises(cli.CliError): args.func(None,args)
 @skipUnless(shutil.which('ffmpeg'), 'requires ffmpeg')
 def test_window_uses_vfr_pts_relative_to_nonzero_clip_origin(self):
  with tempfile.TemporaryDirectory() as d:
   source=Path(d)/'variable.mkv'
   subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=size=64x48:rate=10:duration=1',
                   '-vf',r'select=eq(n\,0)+eq(n\,2)+eq(n\,3)+eq(n\,8),setpts=PTS+4/TB',
                   '-fps_mode','passthrough','-c:v','ffv1',str(source)],check=True)
   result=cli.cmd_video_frames(None,SimpleNamespace(path=source,start=0.19,count=24))
   self.assertEqual([f['atSeconds'] for f in result['frames']],[0.2,0.3,0.8])
 def test_attachment_reads_bounded_chunks_and_rejects_truncation(self):
  import io
  class Response(io.BytesIO):
   status=200
   headers={'content-length':'2097153','content-type':'application/octet-stream'}
   def read(self,size=None):
    assert size is not None and 0 < size <= 1024*1024, 'unbounded attachment read'
    return super().read(size)
  with tempfile.TemporaryDirectory() as d:
   data=b'z'*2097153
   out=Path(d)/'attachment'
   args=SimpleNamespace(seq=1,n=0,out=str(out))
   ctx=cli.Ctx('http://127.0.0.1:1','','fixture',5)
   ctx.backoff_scale=0
   with patch.object(cli._OPENER,'open',return_value=Response(data)):
    self.assertEqual(cli.cmd_inbox_file(ctx,args)['size'],len(data))
   with patch.object(cli._OPENER,'open',side_effect=lambda *a,**k: Response(b'short')):
    with self.assertRaises(cli.CliError): cli.cmd_inbox_file(ctx,args)
   self.assertEqual(out.read_bytes(),data)
   self.assertEqual(list(Path(d).iterdir()),[out])
 def test_undecodable_video_retains_original_and_does_not_claim_frames(self):
  with tempfile.TemporaryDirectory() as d:
   out=Path(d)/'original.mov'
   def corrupt(ctx,path,sink):
    return 200,{'content-type':'video/quicktime'},sink.write(b'not a video')
   with patch.object(cli,'http_get_raw',side_effect=corrupt):
    with self.assertRaises(cli.CliError) as caught:
     cli.cmd_inbox_file(None,SimpleNamespace(seq=1,n=0,out=str(out)))
   self.assertEqual(caught.exception.code,'video_frames_failed')
   self.assertEqual(out.read_bytes(),b'not a video')

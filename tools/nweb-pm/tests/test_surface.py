from helpers import CliTestCase

class Guard(CliTestCase):
    def test_watch(self):
        self.srv.route('POST','/tickets',(409,{'error':{'code':'surface_in_progress','message':'是否并进 T-088？'}}))
        r=self.run_cli('ticket','new','--project','nweb','--title','手表通知')
        self.assertIn('T-088',r.err)
        self.assertEqual(r.code,2)
        self.assertFalse(self.srv.reqs('GET'))

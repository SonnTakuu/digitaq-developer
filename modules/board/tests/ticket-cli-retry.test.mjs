import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {collabCore,seedProject} from './fixtures/collab.mjs';
import {createOperations} from '../server/collab/operations.mjs';

test('ticket new replays the receipt but blocks a distinct operation',async()=>{
  const core=collabCore(), project=seedProject(core),ops=createOperations(core);
  const home=mkdtempSync(join(tmpdir(),'ticket-cli-'));
  const srv=createServer(async(req,res)=>{
    try {
      let out;
      if(req.url.split('?')[0].endsWith('/board')) out=core.service.board({project},true);
      else {
        assert.equal(req.method,'POST'); assert.ok(req.url.endsWith('/tickets'));
        let raw='';for await(const chunk of req)raw+=chunk;
        const b=JSON.parse(raw);out=ops.run('POST /tickets',b,201,null,()=>core.writer.ticket(null,b,true,{checkSurface:true})).body;
        res.statusCode=201;
      }
      res.end(JSON.stringify(out));
    } catch(e){res.statusCode=e.status||500;res.end(JSON.stringify({error:{code:e.code,message:e.message}}));}
  });
  try {
    await new Promise(r=>srv.listen(0,'127.0.0.1',r));
    const token=join(home,'synthetic-token');writeFileSync(token,'nwcp_FAKEtestTOKEN0123456789abcdefXYZ',{mode:0o600});
    const cli=process.env.TEST_CLI || fileURLToPath(new URL('../../../tools/nweb-pm/nweb_pm.py',import.meta.url));
    const run=async(title,op,...args)=>JSON.parse((await promisify(execFile)('python3',[cli,'ticket','new','--project',project,'--title',title,'--op',op,...args],{env:{PATH:process.env.PATH,HOME:home,NWEB_PM_RELEASE_REQUIRED:'off',NWEB_PM_TOKEN_FILE:token,NWEB_PM_URL:`http://127.0.0.1:${srv.address().port}`}})).stdout);
    for(let i=0;i<87;i++) core.writer.ticket(null,{project,title:'普通事项'},true);
    const original=await run('手表通知','replay-check-001');assert.equal(original.ticket.id,'T-088');
    assert.deepEqual(await run('手表通知','replay-check-001'),original);
    await assert.rejects(run('Watch 设置','replay-check-002'),e=>e.code===2&&e.stderr.includes('T-088')&&e.stderr.includes('ticket set'));
    await assert.rejects(run('另一标题','replay-check-001'),e=>e.code===2&&e.stderr.includes('op_id_reused'));
    const split=await run('Watch 设置','replay-check-003','--separate-ok','独立验收');assert.equal(split.ticket.id,'T-089');
    assert.deepEqual(await run('Watch 设置','replay-check-003','--separate-ok','独立验收'),split);
    const events=core.db.prepare("SELECT detail FROM nweb_collab_event WHERE obj_id IN ('T-088','T-089') AND action='ticket_created' ORDER BY obj_id").all();
    assert.equal(events.length,2);assert.equal(JSON.parse(events[1].detail).separateReason,'独立验收');
  } finally {srv.close();core.close();rmSync(home,{recursive:true,force:true});}
});

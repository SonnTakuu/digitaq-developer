// Run with the board host test dependencies installed. Only synthetic accounts and temporary DBs.
import { hostFamily } from '../../../modules/board/tests/fixtures/host.mjs';
import assert from 'node:assert/strict';
const f = await hostFamily();
try {
  assert.equal((await f.pm('POST','/projects',{opId:f.op(),id:'test',name:'Test'})).status,201);
  for (let n=0;n<2;n++) {
    const {body:{ticket:t}} = await f.pm('POST','/tickets',{opId:f.op(),project:'test',type:'bug',title:`Test ${n}`});
    if (!n) {
      for (const [id,state] of [['L1','doing'],['L2','done']])
        assert.equal((await f.pm('PUT',`/tickets/${t.id}/lanes/${id}`,{opId:f.op(),kind:'hermes',title:id,state,phase:'build'})).status,200);
    }
    assert.equal((await f.pm('POST','/cards',{opId:f.op(),ticket:t.id,kind:'plan',todo:'确认',ifNot:'暂停',try:{none:'无需试'},advance:false})).status,201);
  }
  const {body:b,status} = await f.owner.req('GET','/api/collab/board');
  assert.equal(status,200); assert.equal(b.counts.cards,2);
  assert.deepEqual(b.tickets.map(t=>[t.progressMax,t.lanes.length]).sort(), [[0,0],[38,2]]);
  process.stdout.write(JSON.stringify(b));
} finally { f.close(); }

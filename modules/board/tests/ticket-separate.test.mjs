import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collabCore,seedProject} from './fixtures/collab.mjs';
test('separate reason belongs to the new ticket creation event',()=>{
  const core=collabCore();try {
    const {ticket}=core.writer.ticket(null,{project:seedProject(core),title:'手表',separateReason:'独立验收'},true);
    const row=core.db.prepare("SELECT detail FROM nweb_collab_event WHERE obj_id=? AND action='ticket_created'").get(ticket.id);
    assert.equal(JSON.parse(row.detail).separateReason,'独立验收');
  }finally{core.close();}
});

test('same project and active state only; return every matching ID, not English substrings',()=>{
  const core=collabCore();try {
    const p=seedProject(core),other=seedProject(core,'elsewhere');
    const add=(project,title,state='run',checkSurface=false)=>core.writer.ticket(null,{project,title,state},true,{checkSurface}).ticket.id;
    add(other,'手表');add(p,'手表','dropped');add(p,'stopwatch');
    const first=add(p,'Watch','queue',true), second=add(p,'Rokid');
    assert.throws(()=>add(p,'手表和眼镜','run',true),e=>e.code==='surface_in_progress' && e.message.includes(`${first}、${second}`) && !e.message.includes('T-001'));
  }finally{core.close();}
});

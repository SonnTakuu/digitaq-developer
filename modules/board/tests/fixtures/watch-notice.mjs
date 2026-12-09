import assert from 'node:assert/strict';
import { say } from './host.mjs';
export async function watchNoticeScenario(f) {
  const home = (await f.owner.req('GET','/api/collab/watch')).body.conv;
  const { conversation } = f.app.chat.createAssistantConv(f.users.owner.id,{title:'字幕讨论',bot:f.app.chat.projectBot(),suppressCollab:true});
  const { project } = (await f.pm('POST','/projects',{opId:f.op(),id:'watch',name:'手表录音'})).body;
  await f.pm('PATCH',`/projects/${project.id}`,{opId:f.op(),convUid:conversation.id});
  const first = (await say(f.owner,conversation.id,'片尾的字幕请保留两行，第二行写拍摄地点。',{clientId:f.op()})).body.message;
  const original = (await say(f.owner,home,'录音结束后，请先让我试听原声，再决定要不要发。',{clientId:f.op()})).body.message;
  const { inbox_seq:seq } = f.db.prepare('SELECT inbox_seq FROM nweb_collab_line WHERE msg_uid=?').get(original.id);
  const { ticket } = (await f.pm('POST','/tickets',{opId:f.op(),project:project.id,title:'手表录音',fromInbox:[seq]})).body;
  const { card } = (await f.pm('POST','/cards',{opId:f.op(),ticket:ticket.id,kind:'plan',todo:'停止录音后，先试听再发送？',ifNot:'保留当前做法',try:{none:'演示'}})).body;
  const view=(await f.owner.req('GET','/api/collab/watch')).body;
  assert.deepEqual(view.cards.find(c=>c.id===card.id).sources,[{conv:home,id:original.id,seq:original.seq}]);
  return {first,original,card};
}

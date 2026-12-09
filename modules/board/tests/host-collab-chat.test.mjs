import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

test('chat messages preserve collaboration references and edit/retract hooks update the real collab line', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    const project = await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' });
    assert.equal(project.status, 201);
    const sent = await say(family.owner, boot.homeConvUid, '卡片上下文', { collabRef: { kind: 'project', id: 'nweb' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.deepEqual(sent.body.message.collabRef, { kind: 'project', id: 'nweb' });
    const messageId = sent.body.message.id;
    const edited = await family.owner.req('PATCH', `/api/chat/conversations/${encodeURIComponent(boot.homeConvUid)}/messages/${encodeURIComponent(messageId)}`, { json: { text: '修改后的合成话' } });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const recalled = await family.owner.req('DELETE', `/api/chat/conversations/${encodeURIComponent(boot.homeConvUid)}/messages/${encodeURIComponent(messageId)}?for=all`);
    assert.equal(recalled.status, 200, JSON.stringify(recalled.body));
    const rows = family.db.prepare('SELECT kind FROM nweb_collab_inbox ORDER BY seq').all().map((row) => row.kind);
    assert.deepEqual(rows, ['say', 'say_edit', 'say_recall']);
    const line = family.db.prepare('SELECT text,recalled_ms FROM nweb_collab_line').get();
    assert.equal(line.text, '修改后的合成话');
    assert.notEqual(line.recalled_ms, null);
  } finally {
    family.close();
  }
});

test('ordinary chat and collaboration chat are separated when collaboration is disabled', async () => {
  const family = await hostFamily({ collab: false });
  try {
    // Use the PM conversation retained by this host when board intake is off.
    const conv = family.app.chat.createAssistantConv(family.users.owner.id, { title: 'PM', bot: 'pm' });
    const sent = await say(family.owner, conv.conversation.id, '普通合成话', { collabRef: { kind: 'missing', id: 'missing' } });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.message.collabRef, undefined);
    assert.equal(family.db.prepare('SELECT count(*) AS n FROM nweb_collab_line').get().n, 0);
  } finally {
    family.close();
  }
});


test('reading the PM conversation is stored on the server (all devices see it read)', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    const said = await family.pm('POST', '/say', { opId: family.op(), text: 'PM 的一条新话' });
    assert.equal(said.status, 201, JSON.stringify(said.body));
    const cid = encodeURIComponent(boot.homeConvUid);
    const before = (await family.owner.req('GET', `/api/chat/conversations/${cid}`)).body.conversation;
    assert.equal(before.unread, true);
    const read = await family.owner.req('PUT', `/api/chat/conversations/${cid}/read`, { json: { seq: before.lastSeq } });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const after = (await family.owner.req('GET', `/api/chat/conversations/${cid}`)).body.conversation;
    assert.equal(after.unread, false);
    assert.equal(after.readSeq, before.lastSeq);
  } finally {
    family.close();
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

// T-394: GET /api/chat/recent. (The PM bearer-token route is unavailable in this fixture, so the PM reply is posted through the chat agent channel.)
test('GET /api/chat/recent: latest PM messages across the conversation, newest first, with a jump link', async () => {
  const family = await hostFamily({ collab: false });
  try {
    const empty = await family.owner.req('GET', '/api/chat/recent');
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(empty.body.items, []);
    const conv = family.app.chat.createAssistantConv(family.users.owner.id, { title: 'PM', bot: 'pm' }).conversation;
    await say(family.owner, conv.id, '第一行问题\n第二行补充\n第三行不该出现');
    family.app.chat.agentFor('pm').send({ conversationId: conv.id, clientId: 'recent-0001', text: '**好的**，这是 PM 的回复\n再来一行' });
    const r = await family.owner.req('GET', '/api/chat/recent?limit=5');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    console.log(JSON.stringify(r.body, null, 1));
    const [a, b] = r.body.items;
    assert.equal(a.from, 'assistant');
    assert.equal(a.unread, true);
    assert.deepEqual(a.lines, ['好的 ，这是 PM 的回复', '再来一行']);
    assert.equal(b.from, 'me');
    assert.deepEqual(b.lines, ['第一行问题', '第二行补充']);
    assert.equal(b.unread, false);
    assert.equal(a.link.conversationId, conv.id);
    assert.ok(a.seq > b.seq);
    const msgs = await family.owner.req('GET', `/api/chat/conversations/${encodeURIComponent(a.link.conversationId)}/messages?after=${a.link.seq - 1}&limit=1`);
    assert.equal(msgs.body.items[0].id, a.link.messageId);
    assert.equal((await family.owner.req('GET', '/api/chat/recent?limit=1')).body.items.length, 1);
    assert.equal((await family.owner.req('GET', '/api/chat/recent?limit=x')).status, 400);
  } finally { family.close(); }
});

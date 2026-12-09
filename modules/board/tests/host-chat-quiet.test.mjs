import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CHAT_MIGRATION_QUIET } from '../../../server/store/chat-schema.mjs';
import { hostFamily } from './fixtures/host.mjs';

async function supervisorApi(family) {
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'supervisor' } });
  assert.equal(minted.status, 201);
  return (method, path, body) => family.app.request(`/api/collab/pm${path}`, {
    method,
    headers: { authorization: `Bearer ${minted.body.token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async response => ({ status: response.status, body: await response.json().catch(() => null) }));
}

test('quiet Supervisor messages persist, stay out of attention counts, and ordinary replies remain actionable', async () => {
  const family = await hostFamily();
  try {
    const sv = await supervisorApi(family);
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    const progress = await sv('POST', '/sv/say', { opId: family.op(), kind: 'progress', text: '例行进度' });
    assert.equal(progress.status, 201, JSON.stringify(progress.body));
    const quietId = progress.body.msgUid;

    const first = (await family.owner.req('GET', `/api/chat/conversations/${boot.supervisorConvUid}/messages`)).body;
    assert.equal(first.items.find(item => item.id === quietId).quiet, true);
    const firstView = (await family.owner.req('GET', `/api/chat/conversations/${boot.supervisorConvUid}`)).body.conversation;
    assert.equal(firstView.attentionUnreadCount, 0);
    assert.equal(firstView.quietUnreadCount, 1);

    const ask = await sv('POST', '/sv/say', { opId: family.op(), kind: 'ask', text: '请看 T-095', link: 'T-095' });
    assert.equal(ask.status, 201, JSON.stringify(ask.body));
    const second = (await family.owner.req('GET', `/api/chat/conversations/${boot.supervisorConvUid}`)).body.conversation;
    assert.equal(second.attentionUnreadCount, 1);
    assert.equal(second.quietUnreadCount, 1);
    assert.equal(second.unread, true, 'legacy unread remains compatible for existing clients');

    const read = await family.owner.req('PUT', `/api/chat/conversations/${boot.supervisorConvUid}/read`, { json: { seq: second.lastSeq } });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const after = (await family.owner.req('GET', `/api/chat/conversations/${boot.supervisorConvUid}`)).body.conversation;
    assert.equal(after.attentionUnreadCount, 0);
    assert.equal(after.quietUnreadCount, 0);
  } finally {
    family.close();
  }
});

test('system cards remain pushable and unread in IM while being quiet for attention badges', async () => {
  const family = await hostFamily({ push: true });
  const pushes = [];
  Object.defineProperty(family.app.push, 'enabled', { value: true, configurable: true });
  family.app.push.background = fn => fn();
  family.app.push.notify = (...args) => { pushes.push(args); };
  try {
    const result = family.app.chat.notifySystem([1], { source: 'system', title: '系统通知', body: '请查看' });
    assert.equal(result.delivered, 1);
    const message = (await family.owner.req('GET', `/api/chat/conversations/${result.items[0].conversationId}/messages`)).body;
    const card = message.items.find(item => item.id === result.items[0].messageId);
    assert.equal(card.quiet, true);
    const conversation = (await family.owner.req('GET', `/api/chat/conversations/${result.items[0].conversationId}`)).body.conversation;
    assert.equal(conversation.attentionUnreadCount, 0);
    assert.equal(conversation.quietUnreadCount, 1);
    assert.equal(conversation.unread, true);
    assert.equal(conversation.unreadCount, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(pushes.length, 1);
  } finally {
    family.close();
  }
});

test('upgrading recovers historical Supervisor progress and early judgments without quieting requests', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`CREATE TABLE nweb_chat_msg (uid TEXT PRIMARY KEY, sender_type TEXT, kind TEXT);
      CREATE TABLE nweb_collab_state (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO nweb_chat_msg VALUES ('a','assistant','text'), ('b','assistant','text'),
        ('c','assistant','text'), ('d','assistant','text'), ('e','system','card');
      INSERT INTO nweb_collab_state VALUES ('sv:a','{"kind":"progress"}'),
        ('sv:b','{"kind":"judgment","bounce":2}'), ('sv:c','{"kind":"judgment","bounce":3}'),
        ('sv:d','{"kind":"ask"}');`);
    CHAT_MIGRATION_QUIET.run(db);
    assert.deepEqual(db.prepare('SELECT uid FROM nweb_chat_msg WHERE quiet = 1 ORDER BY uid').all().map(r => r.uid),
      ['a', 'b', 'e']);
  } finally {
    db.close();
  }
});

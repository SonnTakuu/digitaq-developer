import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

test('Owner HTTP bootstrap creates the PM conversation and indexes Owner chat through the real app', async () => {
  const family = await hostFamily();
  try {
    const boot = await family.owner.req('GET', '/api/collab');
    assert.equal(boot.status, 200, JSON.stringify(boot.body));
    assert.ok(boot.body.homeConvUid);
    assert.equal((await family.member.req('GET', '/api/collab')).status, 404);
    const sent = await say(family.owner, boot.body.homeConvUid, '记住这句合成话');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const rows = family.db.prepare('SELECT * FROM nweb_collab_line').all();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].text, '记住这句合成话');
    const conversation = family.app.chatStore.getConv(boot.body.homeConvUid);
    assert.equal(conversation.agent_bot, family.app.chat.projectBot());
    assert.equal(conversation.type, 'assistant');
  } finally {
    family.close();
  }
});


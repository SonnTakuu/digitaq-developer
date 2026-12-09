import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, uploadChatFile } from './fixtures/host.mjs';

test('a plain waiting-card reply only belongs to the card conversation, not the advisor', async () => {
  const f = await hostFamily();
  try {
    const { homeConvUid } = (await f.owner.req('GET', '/api/collab')).body;
    const start = await f.owner.req('POST', '/api/collab/adv/new', { json: { clientId: f.op(), text: 'Begin routing test' } });
    assert.equal(start.status, 201);
    const { advisor } = start.body;
    const { project } = (await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer' })).body;
    const { ticket } = (await f.pm('POST', '/tickets', { opId: f.op(), project: project.id, type: 'feature', title: 'Card reply test', result: 'Verify routing' })).body;
    const { card } = (await f.pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: 'Review reply', ifNot: 'Wait', try: { none: 'None' } })).body;
    const send = (id, text) => f.owner.req('POST', `/api/chat/conversations/${id}/messages`, {
      json: { clientId: f.op(), kind: 'text', text, collabRef: { kind: 'card', id: card.id } },
    });
    const wrong = await send(advisor.id, 'Wrong conversation');
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error.code, 'bad_collab_ref');
    assert.equal((await f.pm('GET', `/cards/${card.id}`)).body.card.state, 'pending');
    const right = await send(homeConvUid, 'Correct conversation');
    assert.equal(right.status, 201);
    assert.equal(right.body.message.conversationId, homeConvUid);
    assert.equal(right.body.message.collabRef.id, card.id);

    const { conversation } = f.app.chat.createAssistantConv(f.users.owner.id, {
      title: 'Project conversation', bot: f.app.chat.projectBot(), suppressCollab: true,
    });
    assert.equal((await f.pm('PATCH', `/projects/${project.id}`, { opId: f.op(), convUid: conversation.id })).status, 200);
    assert.equal((await send(homeConvUid, 'Home is no longer the card conversation')).status, 400);
    const bound = await send(conversation.id, 'Reply in the bound project conversation');
    assert.equal(bound.status, 201);
    assert.equal(bound.body.message.collabRef.id, card.id);
    assert.equal(bound.body.message.conversationId, conversation.id);

    // 0.12.0 sends the selected PM-family conversation with the labeled card reply.
    const legacyBody = { clientId: f.op(), kind: 'text', text: 'Legacy card reply', collabRef: { kind: 'card', id: card.id, label: 'fix' } };
    const legacy = (client, conv, json = legacyBody) => client.req('POST', `/api/chat/conversations/${conv}/messages`, { json });
    assert.equal((await legacy(f.member, advisor.id)).status, 404);
    const forwarded = await legacy(f.owner, advisor.id);
    assert.equal(forwarded.status, 201);
    assert.equal(forwarded.body.message.conversationId, conversation.id);
    assert.equal(forwarded.body.message.collabRef.id, card.id);
    const duplicate = await legacy(f.owner, advisor.id);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.message.id, forwarded.body.message.id);
    const history = await f.owner.req('GET', `/api/chat/conversations/${advisor.id}/messages`);
    assert.ok(!history.body.items.some(item => item.text === legacyBody.text));
    const upload = await uploadChatFile(f.owner, advisor.id, f.png);
    assert.equal(upload.status, 201);
    const grouped = { ...legacyBody, clientId: f.op(), fileIds: [upload.body.file.id] };
    assert.equal((await legacy(f.owner, advisor.id, grouped)).body.error.code, 'bad_collab_ref');
    assert.equal((await legacy(f.owner, conversation.id, grouped)).body.error.code, 'bad_file');
  } finally { f.close(); }
});

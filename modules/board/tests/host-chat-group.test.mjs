import test from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, uploadChatFile, say } from './fixtures/host.mjs';

const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(24)]);
const webm = Buffer.alloc(4000, 7);
webm.set([0x1a, 0x45, 0xdf, 0xa3]);
webm.set(Buffer.from('webm'), 20);
const doc = Buffer.from('%PDF-1.4\n%%EOF\n');

for (const role of ['pm', 'supervisor']) test(`${role}: grouped upload becomes one message and one downloadable inbox item`, async () => {
  const f = await hostFamily();
  try {
    if (role === 'supervisor') {
      f.config.stt = { mock: true };
      f.reopen();
    }
    const boot = (await f.owner.req('GET', '/api/collab')).body;
    let cid = boot.supervisorConvUid;
    const mixed = role === 'pm';
    let ticket, card;
    if (mixed) {
      cid = f.app.chat.createAssistantConv(f.users.owner.id, { title: '卡的会话', bot: f.app.chat.projectBot(), suppressCollab: true }).conversation.id;
      assert.equal((await f.pm('POST', '/projects', { opId: f.op(), id: 'group', name: '组合' })).status, 201);
      assert.equal((await f.pm('PATCH', '/projects/group', { opId: f.op(), convUid: cid })).status, 200);
      ticket = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'group', type: 'feature', title: '组合测试', result: '每次一条' })).body.ticket;
      card = (await f.pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: '请确认', ifNot: '暂停', try: { none: '看说明' } })).body.card;
    }
    const entries = mixed ? [
      [f.png, 'one.png', 'image/png', 'image'], [f.png, 'two.png', 'image/png', 'image'],
      [mp4, 'clip.mp4', 'video/mp4', 'file'], [doc, 'notes.pdf', 'application/pdf', 'file'],
    ] : [[webm, 'voice.webm', 'audio/webm', 'voice'], [f.png, 'one.png', 'image/png', 'image']];
    const fileIds = [];
    for (const [bytes, name, type, kind] of entries) {
      const r = await uploadChatFile(f.owner, cid, bytes, { name, type, kind });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      fileIds.push(r.body.file.id);
    }
    const extra = { clientId: 'group-test-client-id', fileIds, ...(mixed ? { collabRef: { kind: 'card', id: card.id, label: 'fix' } } : { kind: 'voice', voice: { durationMs: 2000 } }) };
    const caption = mixed ? '一条说明' : '录音说明';
    const rejected = await say(f.owner, cid, caption, { ...extra, clientId: 'invalid-group-id', fileIds: [fileIds[0], 'missing-upload'] });
    assert.equal(rejected.status, 400);
    assert.equal((await f.owner.req('GET', `/api/chat/conversations/${cid}/messages`)).body.items.length, 0);
    if (mixed) {
      const wrong = await say(f.owner, boot.homeConvUid, caption, { ...extra, clientId: 'wrong-conversation-id' });
      assert.equal(wrong.body.error.code, 'bad_collab_ref');
      assert.equal((await f.owner.req('GET', `/api/chat/conversations/${boot.homeConvUid}/messages`)).body.items.length, 0);
    }
    const r = await say(f.owner, cid, caption, extra);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.message.text, caption);
    assert.deepEqual(r.body.message.attachments.map(a => a.id), fileIds);
    const replay = await say(f.owner, cid, caption, extra);
    assert.equal(replay.body.message.id, r.body.message.id);
    const history = await f.owner.req('GET', `/api/chat/conversations/${cid}/messages`);
    assert.equal(history.body.items.length, 1);
    assert.deepEqual(history.body.items[0].attachments.map(a => a.id), fileIds);
    if (!mixed) await f.app.chat.transcriber.idle();
    const items = (await f.pm('GET', `/inbox?conv=${role}`)).body.items;
    assert.equal(items.length, 1);
    assert.equal(items[0].say.text, caption);
    assert.equal(items[0].say.msgUid, r.body.message.id);
    assert.deepEqual(items[0].say.files.map(a => a.name), entries.map(a => a[1]));
    if (!mixed) assert.equal(items[0].say.voice.transcript, 'empty'); // local STT completed in place, not as a second receipt
    if (mixed) {
      assert.equal(items[0].ctx.label, 'fix');
      const detail = (await f.owner.req('GET', `/api/collab/tickets/${ticket.id}`)).body;
      assert.equal(detail.cards.find(c => c.id === card.id).state, 'held');
      assert.equal(detail.lines.length, 1);
      assert.equal(detail.lines[0].caption, caption);
      assert.deepEqual(detail.lines[0].attachments.map(a => a.id), fileIds);
    }
    for (const [n, [bytes]] of entries.entries()) {
      const got = await f.app.request(`/api/collab/pm/inbox/${items[0].seq}/files/${n}`, {
        headers: { authorization: `Bearer ${f.token}` },
      });
      assert.equal(got.status, 200);
      assert.deepEqual(Buffer.from(await got.arrayBuffer()), Buffer.from(bytes));
    }
  } finally { f.close(); }
});

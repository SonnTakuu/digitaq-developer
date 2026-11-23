import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { hostFamily } from './fixtures/host.mjs';

const FAKE_P8 = 'FAKE-P8-CONTENT-NOT-A-KEY\n';

async function seeded(family, reply) {
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '上传工单', result: '已完成' })).body.ticket;
  const issued = await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'unblock', todo: '请上传', ifNot: '暂停', see: {}, try: { none: '无需试' }, reply });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  return issued.body.card;
}
function upload(family, card, parts, extra = {}) {
  const form = new FormData();
  form.set('clientId', extra.clientId ?? 'upload-good-123456');
  form.set('rev', String(extra.rev ?? card.rev));
  for (const [name, content] of parts) form.append('file', new File([content], name, { type: 'application/octet-stream' }));
  return family.owner.req('POST', `/api/collab/cards/${card.id}/upload`, { form });
}
const dbFiles = family => family.db.prepare('SELECT id,name,path,secret,card_id FROM nweb_collab_file').all();

test('secret upload: PM reads the original, ack deletes it from database and disk, owner never gets it back', async () => {
  const family = await hostFamily();
  try {
    const card = await seeded(family, { mode: 'upload', accept: ['.p8'], max: 2, secret: true, label: 'APNs key' });
    assert.deepEqual([card.reply.accept, card.reply.max, card.reply.secret], [['.p8'], 2, true]);
    assert.equal((await upload(family, card, [['notes.txt', 'x']])).status, 400);
    assert.equal((await upload(family, card, [['a.p8', 'x'], ['b.p8', 'y'], ['c.p8', 'z']])).status, 400);
    assert.equal(dbFiles(family).length, 0);
    const done = await upload(family, card, [['AuthKey_FAKE.p8', FAKE_P8]]);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.card.state, 'answered');
    assert.deepEqual(done.body.card.answer.files, [{ name: 'AuthKey_FAKE.p8', size: FAKE_P8.length, secret: true, deleted: false }]);
    // replay does not leave orphans
    assert.equal((await upload(family, card, [['AuthKey_FAKE.p8', FAKE_P8]])).status, 200);
    const [row] = dbFiles(family);
    assert.equal(dbFiles(family).length, 1);
    assert.ok(existsSync(row.path));
    // the Owner cannot read it back, and nothing but the name reaches the board
    assert.equal((await family.owner.req('GET', `/api/collab/files/${row.id}`)).status, 404);
    assert.ok(!JSON.stringify((await family.owner.req('GET', '/api/collab/board')).body).includes('FAKEFAKE'));
    // PM inbox: original is readable, file list carries names only
    const item = (await family.pm('GET', '/inbox?state=new')).body.items.find(i => i.kind === 'card_reply');
    assert.equal(item.reply.files[0].name, 'AuthKey_FAKE.p8');
    const fetched = await family.app.request(`/api/collab/pm/inbox/${item.seq}/files/0`, { headers: { authorization: `Bearer ${family.token}` } });
    assert.equal(fetched.status, 200);
    assert.equal(await fetched.text(), FAKE_P8);
    // ack deletes it everywhere
    const ack = await family.pm('POST', '/inbox/ack', { seqs: [item.seq] });
    assert.equal(ack.status, 200, JSON.stringify(ack.body));
    assert.deepEqual(ack.body.deleted, [{ seq: item.seq, name: 'AuthKey_FAKE.p8' }]);
    assert.equal(dbFiles(family).length, 0);
    assert.equal(existsSync(row.path), false);
    const after = await family.app.request(`/api/collab/pm/inbox/${item.seq}/files/0`, { headers: { authorization: `Bearer ${family.token}` } });
    assert.equal(after.status, 404);
    const shown = (await family.pm('GET', `/inbox/${item.seq}`)).body.item;
    assert.equal(shown.reply.files[0].deleted, true);
    const cardAfter = (await family.owner.req('GET', `/api/collab/tickets/${card.ticket}`)).body.cards[0];
    assert.equal(cardAfter.answer.files[0].deleted, true);
  } finally { family.close(); }
});

test('plain upload stays on the card and the Owner can download it', async () => {
  const family = await hostFamily();
  try {
    const card = await seeded(family, { mode: 'upload', max: 1 });
    assert.equal(card.reply.secret, false);
    const done = await upload(family, card, [['report.txt', 'hello']]);
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const [file] = done.body.card.answer.files;
    assert.equal(file.name, 'report.txt');
    const got = await family.owner.req('GET', `/api/collab/files/${file.id}`);
    assert.equal(got.status, 200);
    assert.equal(got.bytes.toString(), 'hello');
    assert.match(got.headers.get('content-disposition'), /attachment/);
    const item = (await family.pm('GET', '/inbox?state=new')).body.items.find(i => i.kind === 'card_reply');
    await family.pm('POST', '/inbox/ack', { seqs: [item.seq] });
    assert.equal(dbFiles(family).length, 1);
    assert.equal((await family.owner.req('GET', `/api/collab/files/${file.id}`)).status, 200);
    // an upload card cannot be answered with a bare ok
    assert.equal((await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'bare-ok-123456', rev: card.rev, ok: true } })).status, 409);
  } finally { family.close(); }
});

test('upload card validation: accept list and max are checked when the PM issues it', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: 'x', result: 'y' })).body.ticket;
    for (const reply of [{ mode: 'upload', accept: ['p8'] }, { mode: 'upload', max: 0 }, { mode: 'upload', secret: 'yes' }]) {
      const r = await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'unblock', todo: 'a', ifNot: 'b', see: {}, try: { none: 'n' }, reply });
      assert.equal(r.status, 400, JSON.stringify(reply));
    }
  } finally { family.close(); }
});

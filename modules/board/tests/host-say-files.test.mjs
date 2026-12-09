import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// tg-parity: the PM's reply can carry images (uploaded first with POST /pm/files), each delivered as an image message
// in the same conversation, the Owner can open them, and a replay of the same opId does not post them twice.
test('PM say with files posts the images after the text in the Owner conversation', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    const up = async (name) => {
      const r = await family.app.request(`/api/collab/pm/files?opId=${family.op()}&name=${name}`, {
        method: 'POST', headers: { authorization: `Bearer ${family.token}`, 'content-type': 'image/png' }, body: family.png });
      assert.equal(r.status, 201);
      return (await r.json()).fileId;
    };
    const ids = [await up('a.png'), await up('b.png')];
    const opId = family.op();
    const said = await family.pm('POST', '/say', { opId, text: '截图在下面', files: ids });
    assert.equal(said.status, 201, JSON.stringify(said.body));
    assert.equal(said.body.line.files.length, 2);
    const again = await family.pm('POST', '/say', { opId, text: '截图在下面', files: ids });
    assert.equal(again.status, 201);
    const cid = encodeURIComponent(boot.homeConvUid);
    const page = (await family.owner.req('GET', `/api/chat/conversations/${cid}/messages`)).body;
    const msgs = page.messages ?? page.items ?? [];
    const kinds = msgs.filter((m) => m.sender?.type !== 'user').map((m) => m.kind);
    assert.deepEqual(kinds.slice(-3), ['text', 'image', 'image']);
    const img = msgs.filter((m) => m.kind === 'image').at(-1);
    const fileId = img.file?.id ?? img.attachment?.id ?? img.fileId;
    assert.ok(fileId, JSON.stringify(img));

    // a PDF goes up with kind=file and comes out as a file message (download card); without kind=file only images are taken
    const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
    const upFile = (kind) => family.app.request(`/api/collab/pm/files?opId=${family.op()}&name=report.pdf${kind ? `&kind=${kind}` : ''}`, {
      method: 'POST', headers: { authorization: `Bearer ${family.token}`, 'content-type': 'application/pdf' }, body: pdf });
    assert.equal((await upFile(null)).status, 400);
    assert.equal((await upFile('other')).status, 400);
    const pr = await upFile('file');
    assert.equal(pr.status, 201);
    const pdfId = (await pr.json()).fileId;
    const both = await family.pm('POST', '/say', { opId: family.op(), text: '图和报告', files: [ids[0], pdfId] });
    assert.equal(both.status, 201, JSON.stringify(both.body));
    const page2 = (await family.owner.req('GET', `/api/chat/conversations/${cid}/messages`)).body;
    const msgs2 = (page2.messages ?? page2.items ?? []).filter((m) => m.sender?.type !== 'user');
    assert.deepEqual(msgs2.slice(-3).map((m) => m.kind), ['text', 'image', 'file']);
    const fm = msgs2.at(-1);
    assert.equal(fm.file.mime, 'application/pdf');
    assert.equal(fm.file.filename, 'report.pdf');
    assert.ok(fm.file.url);
    // the bubble lays a picture out at its real ratio (header size, no decode), not the 4:3 crop of an unknown size
    const wide = Buffer.alloc(40); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(wide); wide.writeUInt32BE(960, 16); wide.writeUInt32BE(600, 20);
    const wr = await family.app.request(`/api/collab/pm/files?opId=${family.op()}&name=wide.png`, {
      method: 'POST', headers: { authorization: `Bearer ${family.token}`, 'content-type': 'image/png' }, body: wide });
    assert.equal(wr.status, 201);
    assert.equal((await family.pm('POST', '/say', { opId: family.op(), text: '宽图', files: [(await wr.json()).fileId] })).status, 201);
    const page3 = (await family.owner.req('GET', `/api/chat/conversations/${cid}/messages`)).body;
    const wm = (page3.messages ?? page3.items ?? []).filter((m) => m.kind === 'image').at(-1);
    assert.deepEqual([wm.file.width, wm.file.height], [960, 600]);
    const dl = await family.owner.req('GET', fm.file.url);
    assert.equal(dl.status, 200);
    const bad = await family.pm('POST', '/say', { opId: family.op(), text: 'x', files: ['nope'] });
    assert.equal(bad.status, 400);
    const unknown = await family.pm('POST', '/say', { opId: family.op(), text: 'x', files: ['cf_' + '0'.repeat(32)] });
    assert.equal(unknown.status, 404);
  } finally {
    family.close();
  }
});

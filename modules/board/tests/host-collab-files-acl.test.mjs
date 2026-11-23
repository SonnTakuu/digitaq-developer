import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say, uploadChatFile } from './fixtures/host.mjs';

test('PM screenshot files are readable by Owner only, while PM can read a referenced chat attachment', async () => {
  const family = await hostFamily();
  try {
    const upload = await family.app.request(`/api/collab/pm/files?opId=${family.op()}&name=shot.png`, {
      method: 'POST',
      headers: { authorization: `Bearer ${family.token}`, 'content-type': 'image/png' },
      body: family.png,
    });
    assert.equal(upload.status, 201);
    const file = await upload.json();
    assert.ok(file.fileId);
    assert.equal((await family.owner.req('GET', `/api/collab/files/${file.fileId}`)).status, 200);
    assert.equal((await family.member.req('GET', `/api/collab/files/${file.fileId}`)).status, 404);
    const bad = await family.app.request(`/api/collab/pm/files?opId=${family.op()}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${family.token}`, 'content-type': 'image/png' },
      body: new TextEncoder().encode('not a png'),
    });
    assert.equal(bad.status, 400);

    const home = (await family.owner.req('GET', '/api/collab')).body.homeConvUid;
    const chatFile = await uploadChatFile(family.owner, home, family.png, { name: 'picture.png', type: 'image/png', kind: 'image' });
    assert.equal(chatFile.status, 201, JSON.stringify(chatFile.body));
    const sent = await say(family.owner, home, '', { kind: 'image', fileId: chatFile.body.file.id });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const item = (await family.pm('GET', '/inbox')).body.items.find((entry) => entry.kind === 'say');
    assert.equal(item.say.files[0].name, 'picture.png');
    const attachment = await family.app.request(`/api/collab/pm/inbox/${item.seq}/files/0`, { headers: { authorization: `Bearer ${family.token}` } });
    assert.equal(attachment.status, 200);
    const wrongPart = await family.app.request(`/api/collab/pm/inbox/${item.seq}/files/1`, { headers: { authorization: `Bearer ${family.token}` } });
    assert.equal(wrongPart.status, 404);
  } finally {
    family.close();
  }
});


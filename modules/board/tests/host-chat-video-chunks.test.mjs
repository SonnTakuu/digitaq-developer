import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { hostFamily, say } from './fixtures/host.mjs';

test('rejects invalid metadata, wrong part sizes, and non-video bytes without publishing', async t => {
  const f = await hostFamily(); t.after(f.close);
  const cid = (await f.owner.req('GET', '/api/collab')).body.homeConvUid;
  const url = path(cid, randomUUID());
  const init = size => f.owner.req('PUT', url, { json: { name: 'clip.mp4', size } });
  assert.equal((await f.app.request(url, { method: 'PUT' })).status, 401);
  assert.equal((await f.owner.req('PUT', path(cid, 'invalid'), { json: { name: 'clip', size: 16 } })).status, 400);
  assert.equal((await init(0)).status, 400);
  assert.equal((await init(2 ** 31 + 1)).status, 413);
  for (const size of [2 ** 31 - 1, 2 ** 31]) {
    const large = path(cid, randomUUID()), meta = { json: { name: 'boundary.mov', size } };
    assert.equal((await f.owner.req('PUT', large, meta)).status, 200);
    // Sparse final part must not alias part 31 (or any smaller index).
    assert.equal((await f.owner.req('PUT', `${large}/parts/255`, { form: Buffer.alloc(size - 255 * CHUNK) })).status, 200);
    assert.deepEqual((await f.owner.req('PUT', large, meta)).body.received, [255]);
    assert.equal((await f.owner.req('POST', `${large}/complete`)).status, 409);
  }
  assert.equal((await init(16)).status, 200);
  assert.equal((await init(17)).status, 409);
  for (const [index, length] of [['00', 16], ['1', 16], ['0', 15], ['0', 17], ['0', 16]]) {
    const r = await f.owner.req('PUT', `${url}/parts/${index}`, { form: Buffer.alloc(length) });
    assert.equal(r.status, 400);
  }
  assert.deepEqual((await init(16)).body.received, []);
  assert.equal((await f.owner.req('POST', `${url}/complete`)).status, 409);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM nweb_chat_file').get().n, 0);
});

test('new uploads reclaim abandoned parts and expired unsent chat files', async t => {
  let time = Date.now();
  const f = await hostFamily({ now: () => time }); t.after(f.close);
  const cid = (await f.owner.req('GET', '/api/collab')).body.homeConvUid;
  const meta = { json: { name: 'clip.mp4', size: 16 } };
  const paths = [];
  for (const finished of [false, true]) {
    const id = randomUUID(), url = path(cid, id), bytes = Buffer.alloc(16); bytes.write('ftypisom', 4);
    await f.owner.req('PUT', url, meta);
    await f.owner.req('PUT', `${url}/parts/0`, { form: bytes });
    if (finished) await f.owner.req('POST', `${url}/complete`);
    paths.push(join(f.dataDir, f.db.prepare('SELECT reference FROM nweb_chat_video_upload WHERE id=?').get(id).reference));
  }
  assert.ok(paths.every(p => existsSync(p)));
  time += 24 * 3600 * 1000 + 1;
  assert.equal((await f.owner.req('PUT', path(cid, randomUUID()), meta)).status, 200);
  assert.ok(paths.every(p => !existsSync(p)));
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM nweb_chat_video_upload').get().n, 1);
});

const CHUNK = 8 * 1024 * 1024;
const path = (cid, id) => `/api/chat/conversations/${cid}/video-uploads/${id}`;

test('purging a conversation removes its unfinished video', async t => {
  const f = await hostFamily(); t.after(f.close);
  const cid = f.app.chat.createAssistantConv(f.users.owner.id, { title: 'draft', bot: f.app.chat.projectBot(), suppressCollab: true }).conversation.id;
  const id = randomUUID(), url = path(cid, id), bytes = Buffer.alloc(16); bytes.write('ftypisom', 4);
  assert.equal((await f.owner.req('PUT', url, { json: { name: 'draft.mp4', size: bytes.length } })).status, 200);
  assert.equal((await f.owner.req('PUT', `${url}/parts/0`, { form: bytes })).status, 200);
  const { reference } = f.db.prepare('SELECT reference FROM nweb_chat_video_upload WHERE id=?').get(id);
  assert.equal((await f.owner.req('DELETE', `/api/chat/conversations/${cid}`)).status, 200);
  assert.equal(existsSync(join(f.dataDir, reference)), false);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM nweb_chat_video_upload').get().n, 0);
});

test('another active member cannot resume, write or finish a private draft', async t => {
  const f = await hostFamily(); t.after(f.close);
  const cid = f.app.chat.createDm(f.users.owner.id, f.users.member.id).conversation.id;
  const url = path(cid, randomUUID()), json = { name: 'clip.mov', size: 16 };
  assert.equal((await f.member.req('GET', `/api/chat/conversations/${cid}`)).status, 200);
  assert.equal((await f.owner.req('PUT', url, { json })).status, 200);
  assert.equal((await f.member.req('PUT', url, { json })).status, 404);
  assert.equal((await f.member.req('PUT', `${url}/parts/0`, { form: Buffer.alloc(16) })).status, 404);
  assert.equal((await f.member.req('POST', `${url}/complete`)).status, 404);
});

test('out-of-order video parts survive reopen and complete exactly once', async t => {
  const f = await hostFamily(); t.after(f.close);
  const { homeConvUid: cid, supervisorConvUid } = (await f.owner.req('GET', '/api/collab')).body;
  const id = randomUUID(), url = path(cid, id), meta = { name: 'recording.mov', size: CHUNK + 3 };
  const init = () => f.owner.req('PUT', url, { json: meta });
  const put = (i, bytes) => f.owner.req('PUT', `${url}/parts/${i}`, { form: bytes });
  const complete = () => f.owner.req('POST', `${url}/complete`);
  assert.deepEqual((await init()).body, { received: [] });
  assert.equal((await put(1, Buffer.from('end'))).status, 200);
  assert.equal((await complete()).status, 409);
  f.reopen();
  assert.deepEqual((await init()).body, { received: [1] });
  assert.equal((await f.member.req('POST', `${url}/complete`)).status, 404);
  assert.equal((await f.owner.req('POST', `${path(supervisorConvUid, id)}/complete`)).status, 404);
  const first = Buffer.alloc(CHUNK, 42); first.write('ftypqt  ', 4);
  assert.equal((await put(0, first)).status, 200);
  assert.equal((await put(0, first)).status, 200);
  const [a, b] = await Promise.all([complete(), complete()]);
  assert.equal(a.status, 200); assert.deepEqual(b.body, a.body);
  const { file } = a.body;
  assert.equal(file.mime, 'video/quicktime'); assert.equal(file.size, meta.size);
  assert.equal((await say(f.owner, cid, '', { kind: 'file', fileId: file.id })).status, 201);
  assert.deepEqual((await f.owner.req('GET', file.url)).bytes, Buffer.concat([first, Buffer.from('end')]));
  f.reopen();
  assert.deepEqual((await init()).body.file, file);
  assert.deepEqual((await complete()).body, { file });
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM nweb_chat_file').get().n, 1);
});

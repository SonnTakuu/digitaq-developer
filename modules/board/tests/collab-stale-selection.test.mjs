import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, uploadChatFile } from './fixtures/host.mjs';

// T-511: a late/cached selection (picks/choice) is refused, never "201 and dropped"; pure comments stay neutral.
const YN = { mode: 'yesno', items: [{ key: '1', q: '第一期', rec: true }, { key: '2', q: '第二期' }] };
const CH = { mode: 'choice', options: [{ key: 'a', title: 'A', rec: true }, { key: 'b', title: 'B' }] };

test('late or unknown selection is refused without writing anything, and can be re-submitted', async () => {
  const f = await hostFamily();
  try {
    const home = (await f.owner.req('GET', '/api/collab')).body.homeConvUid;
    await f.pm('POST', '/projects', { opId: f.op(), id: 'nweb', name: 'NWEB' });
    const tk = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'nweb', type: 'feature', title: 'T', result: '完成' })).body.ticket.id;
    const card = async (reply) => (await f.pm('POST', '/cards', { opId: f.op(), ticket: tk, kind: 'plan', todo: 't', ifNot: '暂停', try: { none: '不用试' }, reply, advance: false })).body.card;
    const cur = async (x) => (await f.pm('GET', `/cards/${x.id}`)).body.card;
    let n = 0;
    const send = (x, comment, extra = {}) => f.owner.req('POST', `/api/chat/conversations/${encodeURIComponent(home)}/messages`, { json: { clientId: `stale-${++n}-synthetic`, kind: 'text', text: '备注', collabRef: { kind: 'card', id: x.id, comment }, ...extra } });
    const count = (x) => ({
      chat: f.db.prepare('SELECT count(*) n FROM nweb_chat_msg').get().n,
      inbox: f.db.prepare('SELECT count(*) n FROM nweb_collab_inbox WHERE ctx LIKE ?').get(`%${x.id}%`).n,
      events: f.db.prepare('SELECT count(*) n FROM nweb_collab_event WHERE obj_id=?').get(x.id).n,
    });
    const refuse = async (x, comment, status, code, extra) => {
      const before = { c: count(x), card: await cur(x) };
      for (let i = 0; i < 2; i++) { // a retry is refused the same way and writes nothing
        const r = await send(x, comment, { ...(extra ?? {}), ...(i ? { clientId: `stale-${n}-synthetic` } : {}) });
        assert.equal(r.status, status, JSON.stringify(r.body));
        assert.equal(r.body.error.code, code);
      }
      assert.deepEqual({ c: count(x), card: await cur(x) }, before);
    };
    // late multi / late single (card moved by an earlier neutral line)
    for (const [reply, sel] of [[YN, { picks: { 1: true } }], [CH, { choice: 'b' }]]) {
      const x = await card(reply);
      assert.equal((await send(x, { rev: x.rev })).status, 201);
      await refuse(x, { rev: x.rev, ...sel }, 409, 'selection_stale');
      const now = await cur(x);
      assert.equal(now.hold.picks ?? null, null); assert.equal(now.hold.choice ?? null, null);
      // refresh and re-submit against the current card: the selection is kept
      assert.equal((await send(x, { rev: now.rev, ...sel })).status, 201);
      const kept = (await cur(x)).hold;
      assert.deepEqual(kept.picks ?? null, sel.picks ?? null); assert.equal(kept.choice ?? null, sel.choice ?? null);
    }
    // unknown option
    await refuse(await card(CH), { rev: 1, choice: 'zz' }, 400, 'bad_field');
    await refuse(await card(YN), { rev: 1, picks: { 9: true } }, 400, 'bad_field');
    // attachment path: refused, and the uploaded file stays usable for the re-submit
    { const x = await card(YN); await send(x, { rev: x.rev });
      const up = await uploadChatFile(f.owner, home, f.png);
      assert.equal(up.status, 201);
      await refuse(x, { rev: x.rev, picks: { 1: true } }, 409, 'selection_stale', { fileIds: [up.body.file.id] });
      const r = await send(x, { rev: (await cur(x)).rev, picks: { 1: true } }, { fileIds: [up.body.file.id] });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.deepEqual((await cur(x)).hold.picks, { 1: true }); }
    // neutral: empty picks / pure comment on a moved card are kept as comments
    { const x = await card(YN); await send(x, { rev: x.rev });
      assert.equal((await send(x, { rev: x.rev, picks: {} })).status, 201);
      assert.equal((await send(x, { rev: x.rev })).status, 201);
      const h = (await cur(x)).hold; assert.equal(h.items.length, 3); assert.equal(h.picks ?? null, null); }
    // valid fresh selection unchanged
    { const x = await card(YN); assert.equal((await send(x, { rev: x.rev, picks: { 1: true, 2: false } })).status, 201);
      assert.deepEqual((await cur(x)).hold.picks, { 1: true, 2: false }); }
  } finally { f.close(); }
});

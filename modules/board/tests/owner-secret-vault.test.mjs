// T-248: a secret in the Owner's own words is handed to the Mac connector (for the shared vault) before it is masked.
// The board keeps it masked, the PM gets it masked, and the drop is gone once the connector reports it stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCollabLines } from '../server/collab/lines.mjs';
import { maskSecrets, redactText } from '../server/work/redact.mjs';
import { vaultDrops, vaultDropDone } from '../server/collab/owner-text.mjs';
import { collabCore } from './fixtures/collab.mjs';
import { hostFamily, say } from './fixtures/host.mjs';

// Team-made fake values only.
const FAKE = 'Fake-T248-0000-QQQQ';
const FAKE2 = 'Fake-T248-1111-WWWW';

test('maskSecrets masks the same secrets as redactText, keeps paths, and returns the raw values with their key', () => {
  const raw = `密钥：${FAKE} 看 ~/x.txt pid 4242 password=${FAKE2}`;
  const { text, secrets } = maskSecrets(raw);
  assert.equal(text, '密钥：［已隐藏］ 看 ~/x.txt pid 4242 password=［已隐藏］');
  // In rule order (English keys before Chinese keys).
  assert.deepEqual(secrets, [{ key: 'password', value: FAKE2 }, { key: '密钥', value: FAKE }]);
  assert.equal(redactText(text), redactText(raw));
  assert.deepEqual(maskSecrets('普通的一句话 /tmp/a'), { text: '普通的一句话 /tmp/a', secrets: [] });
  assert.deepEqual(maskSecrets('https://user:pass1234@example.test/x').secrets.map(s => s.value), ['user:pass1234']);
});

test('owner line with 密钥：<fake>: stored line is masked, the protected drop carries the value, the PM payload does not', () => {
  const core = collabCore({ now: 1000 });
  try {
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    lines.created({ msgUid: 'm-1', convUid: 'c-1', ctx: { kind: 'none' }, input: 'text', text: `密钥：${FAKE}` });
    assert.equal(core.db.prepare('SELECT text FROM nweb_collab_line').get().text, '密钥：［已隐藏］');
    const payload = core.db.prepare('SELECT seq,payload FROM nweb_collab_inbox').get();
    assert.equal(payload.payload.includes(FAKE), false);
    const drops = vaultDrops(core.store);
    assert.equal(drops.length, 1);
    assert.deepEqual(drops[0].secrets, [{ key: '密钥', value: FAKE }]);
    assert.equal(drops[0].seq, payload.seq);
    assert.equal(drops[0].msgUid, 'm-1');

    // An edit with a new value makes a new drop; the edit item does not carry it either.
    lines.edited('m-1', `改一下 密码：${FAKE2}`, 'edit-1');
    assert.equal(vaultDrops(core.store).length, 2);
    for (const r of core.db.prepare('SELECT payload FROM nweb_collab_inbox').all()) assert.equal(r.payload.includes(FAKE2), false);
    assert.equal(core.db.prepare('SELECT text FROM nweb_collab_line').get().text.includes(FAKE2), false);

    // Done: the drop row is deleted; nothing in the database still has the values.
    for (const d of vaultDrops(core.store)) assert.equal(vaultDropDone(core.store, d.id), true);
    assert.equal(vaultDrops(core.store).length, 0);
    const dump = JSON.stringify(core.db.prepare("SELECT * FROM nweb_collab_state").all()) + JSON.stringify(core.db.prepare('SELECT * FROM nweb_collab_inbox').all());
    assert.equal(dump.includes(FAKE) || dump.includes(FAKE2), false);
  } finally {
    core.close();
  }
});

test('non-owner lines are not sent to the vault', () => {
  const core = collabCore({ now: 1000 });
  try {
    const lines = createCollabLines({ store: core.store, config: { collab: { intake: 'inbox' } } });
    lines.created({ msgUid: 'm-2', convUid: 'c-1', who: 'pm', ctx: { kind: 'none' }, input: 'text', text: `密钥：${FAKE}` });
    lines.edited('m-2', `密钥：${FAKE2}`, 'edit-2');
    assert.equal(vaultDrops(core.store).length, 0);
  } finally {
    core.close();
  }
});

test('over HTTP: chat and card-reply drops are served on the PM API and deleted when done; the card answer is kept masked', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'developer', name: 'Developer' })).status, 201);
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'developer', type: 'feature', title: '测试', result: '完成' })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' } })).body.card;

    const sent = await say(family.owner, boot.homeConvUid, `密钥：${FAKE} 看 /Users/x`);
    assert.ok(sent.status < 300);
    // The chat message itself is kept (and sent back) masked; paths stay as typed.
    assert.equal(JSON.stringify(sent.body).includes(FAKE), false);
    assert.ok(JSON.stringify(sent.body).includes('密钥：［已隐藏］ 看 /Users/x'));
    const chatDump = () => JSON.stringify(family.db.prepare('SELECT body FROM nweb_chat_msg').all()) + JSON.stringify(family.db.prepare("SELECT * FROM sqlite_master WHERE name='nweb_chat_fts'").get() ? family.db.prepare('SELECT body FROM nweb_chat_fts').all() : []);
    assert.equal(chatDump().includes(FAKE), false);
    // His edit with a new secret: also masked in the chat store, value only in a drop.
    const mid = sent.body.message.id;
    const edit = await family.owner.req('PATCH', `/api/chat/conversations/${encodeURIComponent(boot.homeConvUid)}/messages/${encodeURIComponent(mid)}`, { json: { text: `改 密码：${FAKE2}` } });
    assert.ok(edit.status < 300, JSON.stringify(edit.body));
    assert.equal(JSON.stringify(edit.body).includes(FAKE2) || chatDump().includes(FAKE2), false);
    const reply = await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'reply-t248-0001', rev: card.rev, ok: false, text: `密码：${FAKE2}` } });
    assert.ok(reply.status < 300, JSON.stringify(reply.body));

    const got = await family.pm('GET', '/vault-drops');
    assert.equal(got.status, 200);
    const drops = got.body.drops;
    assert.deepEqual(drops.map(d => d.source).sort(), ['card_hold', 'say', 'say_edit']);
    assert.deepEqual(drops.find(d => d.source === 'say').secrets, [{ key: '密钥', value: FAKE }]);
    const fromCard = drops.find(d => d.source === 'card_hold');
    assert.deepEqual(fromCard.secrets, [{ key: '密码', value: FAKE2 }]);
    assert.equal(fromCard.ticket, ticket.id);

    const saved = (await family.pm('GET', `/cards/${card.id}`)).body.card;
    assert.equal(saved.answer, null);
    assert.equal(saved.state, 'held');
    assert.equal(saved.hold.text.includes(FAKE2), false);
    assert.match(saved.hold.text, /已隐藏/);
    const items = (await family.pm('GET', '/inbox?state=all&limit=100')).body.items;
    assert.equal(JSON.stringify(items).includes(FAKE) || JSON.stringify(items).includes(FAKE2), false);

    for (const d of drops) assert.equal((await family.pm('POST', `/vault-drops/${d.id}/done`, {})).body.deleted, true);
    assert.deepEqual((await family.pm('GET', '/vault-drops')).body.drops, []);
    const dump = JSON.stringify(family.db.prepare('SELECT * FROM nweb_collab_state').all());
    assert.equal(dump.includes(FAKE) || dump.includes(FAKE2), false);
  } finally {
    family.close();
  }
});

// T-248 follow-up: the chat search index is trigram FTS5; a masked message must not leave the fake value's
// three-character pieces in the index blocks (they used to stay until a segment merge). Search still finds the masked text.
test('masked chat message leaves no trigram of the secret in nweb_chat_fts_data; the masked text is still searchable', async () => {
  const family = await hostFamily();
  try {
    const FAKE3 = 'Fake-T248-3333-XQXQ';
    const grams = [...new Set(Array.from({ length: FAKE3.length - 2 }, (_, i) => FAKE3.slice(i, i + 3).toLowerCase()))];
    const leaked = () => {
      const blob = Buffer.concat(family.db.prepare('SELECT block FROM nweb_chat_fts_data').all().map(r => Buffer.from(r.block ?? []))).toString('latin1').toLowerCase();
      return grams.filter(g => blob.includes(g));
    };
    assert.ok(family.db.prepare("SELECT 1 FROM sqlite_master WHERE name='nweb_chat_fts_data'").get(), 'fts5 index present');
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    for (let i = 0; i < 5; i++) assert.ok((await say(family.owner, boot.homeConvUid, `普通的一句话 第${i}条`, { clientId: `t248-fts-${String(i).padStart(4, '0')}` })).status < 300);
    const sent = await say(family.owner, boot.homeConvUid, `新服务的密钥：${FAKE3} 记一下`, { clientId: 't248-fts-secret' });
    assert.ok(sent.status < 300);
    assert.deepEqual(leaked(), []);
    // His edit with the secret again: same.
    const mid = sent.body.message.id;
    const edit = await family.owner.req('PATCH', `/api/chat/conversations/${encodeURIComponent(boot.homeConvUid)}/messages/${encodeURIComponent(mid)}`, { json: { text: `改成 密钥：${FAKE3} 记两下` } });
    assert.ok(edit.status < 300, JSON.stringify(edit.body));
    assert.deepEqual(leaked(), []);
    // The board host mounts no search route; call the chat search the family host uses (same index, same query).
    const search = q => JSON.stringify(family.app.chat.search(family.users.owner.id, { q }));
    assert.ok(search('记两下').includes('改成 密钥：［已隐藏］ 记两下'), search('记两下'));
    assert.ok(search('已隐藏').includes('记两下'));
    assert.ok(search('普通的一句话').includes('普通的一句话 第4条'));
    assert.equal(search(FAKE3.slice(0, 8)).includes('记两下'), false);
  } finally {
    family.close();
  }
});

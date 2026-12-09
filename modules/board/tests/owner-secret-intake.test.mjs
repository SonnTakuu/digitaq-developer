// T-270: what the Owner himself sends on the board is never refused or warned about for looking like a credential.
// T-248: the secret in it goes to the vault drop for the Mac connector (shared vault); the board and the PM get it masked.
// The rest reaches the PM as typed.
// Team writes to him (PM/Supervisor/agents) keep the looks_like_secret refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { say } from './fixtures/host.mjs';
import { poolFamily } from './fixtures/idea-pool.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
// Team-made fake values only.
const FAKE = 'Fake-Test-0000-ZZZZ';
const LONG = 'FakeTok9aB3cD5eF7gH9iJ1kL3mN5oP7qR9sT1uV';
const TYPED = `测试，密码：${FAKE} 另一串 ${LONG}`;

test('no screen text tells the Owner not to send credentials in chat (and no pj.sec.* warning keys)', () => {
  const discourage = [
    /凭据不要发在聊天/, /不要在聊天里发送?(?:密码|凭据|令牌)/, /(?:密码|凭据|令牌|密钥)[^"\n]{0,12}(?:不要|别)[^"\n]{0,6}(?:发|送)/, /明文不安全/, /请?换(?:个)?地方重发/,
    /don'?t send (?:credentials|passwords?|secrets?|tokens?) in (?:the )?chat/i, /do not send (?:credentials|passwords?|secrets?|tokens?) in (?:the )?chat/i,
    /認証情報はチャットで送らない/, /(?:パスワード|認証情報)をチャットで送らない/, /请勿发到对话/, /not chat\./,
  ];
  for (const file of ['frontend/dict/zh.json', 'frontend/dict/en.json', 'frontend/dict/ja.json', 'frontend/nweb.tpl.html', 'ios/DigitaqDevWatch/Views.swift']) {
    const text = readFileSync(root + file, 'utf8');
    assert.equal(/["']pj\.sec\./.test(text), false, `${file}: pj.sec.* key is back`);
    assert.equal(/pjSecret|PJSEC/.test(text), false, `${file}: typed-secret warning is back`);
    for (const re of discourage) assert.equal(re.test(text), false, `${file}: discouraging text ${re}`);
  }
});

test('Owner entries with "密码：…" are accepted (2xx), their secrets go to the vault drops, the PM gets them masked', async () => {
  const pool = await poolFamily(), family = pool.fam;   // T-275: ideas go to the shared pool (Sora); what it keeps is masked too
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'developer', name: 'Developer' })).status, 201);
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'developer', type: 'feature', title: '测试', result: '完成' })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'plan', todo: '确认', ifNot: '暂停', try: { none: '不用试' } })).body.card;

    const entries = {
      project: await say(family.owner, boot.homeConvUid, TYPED, { collabRef: { kind: 'project', id: 'developer' } }),
      supervisor: await say(family.owner, boot.supervisorConvUid, TYPED),
      idea: await family.owner.req('POST', '/api/collab/ideas', { json: { clientId: 'idea-t270-0001', text: TYPED } }),
      reply: await family.owner.req('POST', `/api/collab/cards/${card.id}/reply`, { json: { clientId: 'reply-t270-0001', rev: card.rev, ok: false, text: TYPED } }),
    };
    for (const [name, r] of Object.entries(entries)) {
      assert.ok(r.status >= 200 && r.status < 300, `${name}: ${r.status} ${JSON.stringify(r.body?.error ?? null)}`);
      assert.notEqual(r.body?.error?.code, 'looks_like_secret', name);
    }

    for (const x of pool.ideas.list('1', { status: 'all' })) assert.equal((x.body ?? '').includes(FAKE) || (x.body ?? '').includes(LONG), false, 'the pool keeps it masked');
    // What the board shows and keeps stays masked.
    for (const row of family.db.prepare('SELECT text FROM nweb_collab_line').all()) assert.equal(row.text.includes(FAKE) || row.text.includes(LONG), false);

    // T-248: the PM (and the Supervisor bridge) get his words with the secrets masked; the values are in the vault drops.
    const drops = (await family.pm('GET', '/vault-drops')).body.drops;
    assert.deepEqual(drops.map(d => d.source).sort(), ['card_reply', 'idea_new', 'say', 'say']);
    for (const d of drops) assert.deepEqual(d.secrets.map(s => s.value), [FAKE, LONG], d.source);
    const items = [...(await family.pm('GET', '/inbox?state=all&limit=100')).body.items, ...(await family.pm('GET', '/inbox?state=all&conv=supervisor&limit=100')).body.items];
    const own = items.filter(i => ['say', 'idea_new', 'card_reply'].includes(i.kind));
    assert.deepEqual(own.map(i => i.kind).sort(), ['card_reply', 'idea_new', 'say', 'say']);
    for (const i of own) assert.ok(!JSON.stringify(i).includes(FAKE) && !JSON.stringify(i).includes(LONG) && JSON.stringify(i).includes('测试，密码：［已隐藏］'), `${i.kind}: PM gets it masked`);

    // After the ack the inbox copy is masked too.
    const acked = await family.pm('POST', '/inbox/ack', { seqs: own.map(i => i.seq), result: { note: '已存好' } });
    assert.equal(acked.status, 200, JSON.stringify(acked.body));
    for (const i of own) {
      const payload = family.db.prepare('SELECT payload FROM nweb_collab_inbox WHERE seq=?').get(i.seq).payload;
      assert.equal(payload.includes(FAKE) || payload.includes(LONG), false, `${i.kind}: masked after ack`);
      assert.ok(payload.includes('［已隐藏］'), `${i.kind}: mask marker`);
    }

    // Team writes to him keep the refusal.
    const out = await family.pm('POST', '/say', { opId: family.op(), text: `密码：${FAKE}` });
    assert.equal(out.status, 422);
    assert.equal(out.body.error.code, 'looks_like_secret');
  } finally {
    pool.close();
  }
});

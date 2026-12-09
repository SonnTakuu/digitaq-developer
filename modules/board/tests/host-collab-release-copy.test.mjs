import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');

async function setup(t) {
  let time = Date.now();
  const f = await hostFamily({ now: () => time, push: true });
  t.after(() => f.close());
  const post = (path, body) => f.pm('POST', path, { opId: f.op(), ...body });
  const patch = (path, body) => f.pm('PATCH', path, { opId: f.op(), ...body });
  await post('/projects', { id: 'developer', name: 'Developer' });
  const ticket = body => post('/tickets', { project: 'developer', title: '看板的数字要居中', ...body });
  const read = async id => (await f.pm('GET', `/cards/${id}`)).body.card;
  const file = f.app.collab.store.tx(() => f.app.collab.files.put(png, 'image/png', 'before-after.png'));
  const copy = {
    kind: 'release', todo: '看板圆框里的数字现在居中了。', ifNot: '不用现在看。',
    see: { text: '左边是改前，右边是改后。', images: [{ fileId: file.fileId }] },
    try: { steps: [{ do: '打开看板首页', expect: '看圆框里的数字是否居中', noShot: '测试卡' }] },
    notVerified: '真机上请再看窄屏的圆框。',
    more: [['结论','通过'],['验过什么、在什么环境','隔离真后端'],['没验到','真机'],['三步','修好／查类似／防再犯']],
  };
  return { f, post, patch, ticket, read, copy, tick: () => { time += 6000; } };
}

test('manual release refuses unknown or internal origin, even when said is supplied', async t => {
  const { post, ticket, copy, f } = await setup(t);
  for (const source of [undefined, 'internal']) {
    const res = await ticket({ source, said: ['自动报告，不是本人原话'] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const id = res.body.ticket.id;
    assert.deepEqual(res.body.ticket.said, []);
    assert.equal((await post('/cards', { ...copy, ticket: id })).status, 409);
    assert.deepEqual((await f.pm('GET', `/cards?ticket=${id}`)).body.cards, []);
  }
});

test('real Owner inbox supplies the quote; no quote is inferred after recall', async t => {
  const { f, ticket } = await setup(t);
  const {body:{homeConvUid:conv}} = await f.owner.req('GET','/api/collab');
  const original = '看板圆框里的数字没有居中';
  assert.equal((await say(f.owner,conv,original)).status,201);
  const {body:{items:[item]}} = await f.pm('GET','/inbox?take=1');
  assert.equal(item.say.text,original);
  const linked = await ticket({fromInbox:[item.seq]});
  assert.equal(linked.status,201);
  const read = await f.pm('GET',`/tickets/${linked.body.ticket.id}`);
  assert.equal(read.body.ticket.source,'owner');
  assert.deepEqual(read.body.ticket.said,[original]);
  assert.equal((await ticket({fromInbox:[item.seq],source:'owner',said:['不是同一句']})).status,400);
  assert.equal((await f.owner.req('DELETE',`/api/chat/conversations/${conv}/messages/${item.say.msgUid}?for=all`)).status,200);
  assert.equal((await ticket({fromInbox:[item.seq],source:'owner',said:[original]})).status,400);
  const ambiguous = await ticket({fromInbox:[item.seq],said:[original]});
  assert.equal(ambiguous.status,201);
  assert.equal(ambiguous.body.ticket.source,'unknown');
  assert.deepEqual(ambiguous.body.ticket.said,[]);
});

test('owner card requires PM copy and one real attachment; direct and manual retry share one card', async t => {
  const { f, post, ticket, copy, read } = await setup(t);
  const { id } = (await ticket({ source: 'owner', said: ['看板圆框里的数字没有居中'] })).body.ticket;
  const issue = { ...copy, ticket: id, notify: 'silent' };
  for (const bad of [{ see: { text: copy.see.text } }, { todo: ' ' }, { more: [] }, { notVerified: undefined }, { try: { none: '不用试' } }]) {
    assert.equal((await post('/cards', { ...issue, ...bad })).status, 400);
  }
  const a = { ...issue, opId: f.op() }, b = { ...issue, opId: f.op(), notify: 'default' };
  const [auto, manual] = await Promise.all([post('/cards', a), post('/cards', b)]);
  assert.equal(auto.status, 201, JSON.stringify(auto.body));
  assert.equal(manual.body.card.id, auto.body.card.id);
  assert.equal((await post('/cards', a)).headers.get('x-collab-replayed'), '1');
  const card = await read(auto.body.card.id);
  assert.equal(card.notVerified, copy.notVerified);
  assert.deepEqual(card.more, copy.more);
  assert.equal((await f.pm('GET', `/cards?ticket=${id}`)).body.cards.length, 1);
  await post(`/cards/${card.id}/withdraw`, { reason: '测试撤回' });
  assert.equal((await post('/cards', issue)).body.card.state, 'withdrawn');
  assert.equal((await f.pm('GET', `/cards?ticket=${id}`)).body.cards.length, 1);
});

test('silently correct the original legacy card with revision guard and exact rollback', async t => {
  const { f, post, patch, ticket, copy, read } = await setup(t);
  const { id } = (await ticket({ source: 'owner', said: ['数字不是居中'] })).body.ticket;
  const legacy = f.app.collab.store.tx(() => {
    const s = f.app.collab.store;
    s.silent = true;
    try { return f.app.collab.writer.card(null, { ticket: id, kind: 'release', todo: '旧模板', ifNot: '不看', try: { none: '不用试' }, notify: 'silent' }, true).card; }
    finally { s.silent = false; }
  });
  const { kind, ...fields } = copy;
  const path = `/cards/${legacy.id}`;
  const ticketBefore = (await f.pm('GET', `/tickets/${id}`)).body.ticket;
  assert.equal((await patch(path, fields)).status, 400);
  const fixed = await patch(path, { ...fields, ifRev: legacy.rev });
  assert.equal(fixed.status, 200, JSON.stringify(fixed.body));
  assert.equal(fixed.body.card.id, legacy.id);
  assert.equal(fixed.body.card.issuedAt, legacy.issuedAt);
  assert.equal(fixed.body.ticket.rev, ticketBefore.rev);
  assert.equal((await patch(path, { ifRev: legacy.rev, undoReleaseCopy: true })).status, 409);
  const undo = await patch(path, { ifRev: fixed.body.card.rev, undoReleaseCopy: true });
  assert.equal(undo.status, 200, JSON.stringify(undo.body));
  const restored = await read(legacy.id);
  assert.deepEqual({ ...restored, rev: legacy.rev }, legacy);
  assert.equal(undo.body.ticket.rev, ticketBefore.rev);
  assert.equal(f.app.db.prepare('SELECT notify FROM nweb_collab_card WHERE id=?').get(legacy.id).notify, 'silent');
  assert.equal((await f.pm('GET', `/cards?ticket=${id}`)).body.cards.length, 1);
});

test('only the verified held merged card can be corrected silently and undone', async t => {
  const { f, post, patch, ticket, copy, read } = await setup(t);
  const { db, collab } = f.app;
  const {body:{homeConvUid:conv}} = await f.owner.req('GET','/api/collab');
  db.prepare("INSERT OR REPLACE INTO sqlite_sequence(name,seq) VALUES('nweb_collab_inbox',461)").run();
  await say(f.owner, conv, '待处理的角标仍占一行');
  const {body:{items:[item]}} = await f.pm('GET','/inbox?take=1');
  assert.equal(item.seq, 462);
  collab.store.setState('counter:T', 228);
  const source = (await ticket({ fromInbox: [item.seq] })).body.ticket.id;
  assert.equal(source, 'T-229');
  collab.store.setState('counter:T', 237);
  const host = (await ticket({title:'合并放出', source:'unknown'})).body.ticket.id;
  collab.store.setState('counter:C', 229);
  const legacy = collab.store.tx(() => {
    collab.store.silent = true;
    try { return collab.writer.card(null, { ticket: host, kind:'release', todo:'发布 T-229', ifNot:'不看', try:{none:'不用试'}, notify:'silent' }, true).card; }
    finally { collab.store.silent = false; }
  });
  const id = legacy.id, path = `/cards/${id}`, merged = `${path}/historical-copy`;
  collab.service.holdCard(id, { clientId:f.op(), text:'窄栏角标还是占一行' });
  const before = await read(id), hostBefore = (await f.pm('GET', `/tickets/${host}`)).body.ticket;
  const { kind, ...fields } = copy;
  const body = {...fields, ifRev:2};
  assert.equal((await patch(path, body)).status, 409);
  assert.notEqual((await patch(merged, body)).status, 200); // missing the handled receipt
  assert.equal((await f.pm('POST','/inbox/ack',{seqs:[462],result:{tickets:[source]}})).status,200);
  assert.notEqual((await patch(merged,{...body, notice:true})).status, 200);
  assert.notEqual((await patch(merged,{...body, see:{text:'无图'}})).status, 200);
  const ok = await patch(merged, body);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual((await f.pm('GET', `/tickets/${host}`)).body.ticket, hostBefore);
  const after = await read(id);
  for (const key of ['state','ticket','notify','hold','answer','issuedAt']) assert.deepEqual(after[key], before[key]);
  assert.equal(after.see.images.length, 1);
  assert.equal((await patch(merged, body)).status, 409);
  const detail = db.prepare("SELECT detail FROM nweb_collab_event WHERE obj_id=? AND action='card_revised' ORDER BY rowid DESC LIMIT 1").get(id);
  assert.equal(JSON.parse(detail.detail).sourceInbox, 462);
  assert.equal((await patch(merged,{ifRev:3,undoReleaseCopy:true})).status, 200);
  assert.deepEqual({...await read(id),rev:2}, before);
  assert.equal((await f.owner.req('DELETE',`/api/chat/conversations/${conv}/messages/${item.say.msgUid}?for=all`)).status,200);
  assert.equal((await patch(merged,{...body,ifRev:4})).status,409);
});

test('actual digest draft keeps the trio and unrelated shipped work on separate neutral lines', async t => {
  const { f, ticket, tick } = await setup(t);
  for (const [num, title] of [[239,'修正浅色小字'], [241,'修正项目标签'], [242,'修正关闭按钮'], [243,'核对归档目录']]) {
    f.app.collab.store.setState('counter:T', num - 1);
    tick();
    const { id } = (await ticket({ title, source: 'internal', said: ['假的本人原话'] })).body.ticket;
    tick();
    const reached = await f.pm('PUT', `/tickets/${id}/reach/prod`, { opId: f.op(), state: 'on', version: '0.51.0' });
    assert.equal(reached.status, 200);
  }
  tick();
  const response = await f.app.request('/api/digest/draft',{headers:{authorization:`Bearer ${f.token}`}});
  assert.equal(response.status,200);
  const draft = await response.json();
  const facts = draft.projects.flatMap(p => Object.values(p.groups).flat());
  assert.equal(facts.length, 2, JSON.stringify(facts));
  assert.equal(facts.find(f => f.id === 'done:team-self-check:other')?.text, '团队自查：核对归档目录，不用你逐项确认。');
  assert.equal(facts.find(f => f.id === 'done:team-self-check')?.text, '团队自查：修正了看板上几处浅色小字、项目标签和关闭按钮不够清楚的问题，不用你逐项确认。');
  assert.doesNotMatch(JSON.stringify(draft), /假的本人原话/);
});

test('release card takes the four receipt sections plus an optional 还没改好的 section; anything else is refused', async t => {
  const { post, ticket, copy, read } = await setup(t);
  const four = copy.more, open = ['还没改好的', '1. 窄屏下最新一张引文会被切一截\n补齐时间：12-01 12:00'];
  const issue = async more => {
    const { id } = (await ticket({ source: 'owner', said: ['看板圆框里的数字没有居中'] })).body.ticket;
    return post('/cards', { ...copy, ticket: id, notify: 'silent', more });
  };
  const five = await issue([...four, open]);
  assert.equal(five.status, 201, JSON.stringify(five.body));
  assert.deepEqual((await read(five.body.card.id)).more, [...four, open]);
  assert.equal((await issue(four)).status, 201);
  for (const bad of [four.slice(0, 3), [...four.slice(0, 3), open], [open, ...four], [...four, ['别的栏', 'x']], [...four, open, open],
    [four[1], four[0], four[2], four[3]]]) {
    const res = await issue(bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
});

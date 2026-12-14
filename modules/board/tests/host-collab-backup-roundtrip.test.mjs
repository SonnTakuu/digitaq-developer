import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

test('complete same-version HTTP backup roundtrips files, answers, trials and lane activity', async () => {
  let clock = Date.parse('2026-11-24T00:00:00Z');
  const source = await hostFamily({ now: () => clock });
  const target = await hostFamily({ now: () => clock + 3600_000 });
  const pm = async (method, path, body) => {
    clock += 1000;
    const r = await source.pm(method, path, { opId: source.op(), ...body });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    return r.body;
  };
  try {
    const boot = (await source.owner.req('GET', '/api/collab')).body;
    await pm('POST', '/projects', { id: 'backup', name: '备份' });
    // T-275: new ideas go to the shared pool; the old local table is kept and still backed up, so seed one old row directly (created_by 'pm', as the old PM POST /ideas wrote it)
    const old = source.app.collab.store.nextId('I'), at = clock;
    source.db.prepare("INSERT INTO nweb_collab_idea (id,num,project_id,title,text,said,state,created_by,rev,created_ms,updated_ms) VALUES (?,?,?,?,?,?,'open','pm',1,?,?)").run(old.id, old.num, 'backup', '灵感', '保留文字', JSON.stringify(['保留文字']), at, at);
    const idea = { id: old.id };
    const { ticket } = await pm('POST', '/tickets', { project: 'backup', fromIdea: idea.id, title: '工单', asks: ['检查附件'] });
    const file = source.app.collab.files.put(source.png, 'image/png', 'attachment.png', ticket.id);
    await pm('PATCH', `/tickets/${ticket.id}`, { nextNote: '下一步', waitingOn: { who: 'dev', note: '执行中' }, askMark: [{ n: 1, state: 'done', note: '有引用' }] });
    await pm('PUT', `/tickets/${ticket.id}/lanes/L1`, { kind: 'hermes', ref: 'synthetic-card', title: '执行', assignee: 'dev', state: 'doing', synced: true });
    await pm('PUT', `/tickets/${ticket.id}/lanes/L1/activity`, { items: [{ at: new Date(clock).toISOString(), kind: 'comment', who: 'dev', text: '开始检查' }] });
    await pm('PUT', `/tickets/${ticket.id}/reach/canary`, { state: 'on', version: 'synthetic', howto: [{ do: '打开', expect: '看到结果' }] });
    const mk = async trial => (await pm('POST', '/cards', { ticket: ticket.id, kind: 'proto', notify: 'silent', advance: false, todo: '试用', ifNot: '暂缓', try: trial })).card;
    const first = await mk({ steps: [{ do: '查看附件', expect: '有图片', noShot: '测试卡' }] });
    const answered = await source.owner.req('POST', `/api/collab/cards/${first.id}/reply`, { json: { clientId: 'backup-owner-answer', rev: first.rev, ok: true } });
    assert.equal(answered.status, 200, JSON.stringify(answered.body));
    const second = await mk({ none: '不用试' });
    assert.equal((await say(source.owner, boot.homeConvUid, '请保留原话', { collabRef: { kind: 'card', id: second.id } })).status, 201);
    await pm('POST', `/cards/${second.id}/settle`, { ok: true });
    const third = await mk({ none: '等回复' });
    assert.equal((await say(source.owner, boot.homeConvUid, '先等一下', { collabRef: { kind: 'card', id: third.id } })).status, 201);
    await pm('POST', '/messages', { ticket: ticket.id, kind: 'info', text: '保留消息', advance: false });
    const { ticket: finished } = await pm('POST', '/tickets', { project: 'backup', title: '已结单', result: '已完成' });
    await pm('POST', `/tickets/${finished.id}/step`, { close: true });
    const { ticket: uploadTicket } = await pm('POST', '/tickets', { project: 'backup', title: '上传回答' });
    const { card: uploadCard } = await pm('POST', '/cards', { ticket: uploadTicket.id, kind: 'unblock', notify: 'silent', todo: '上传', ifNot: '暂停', try: { none: '不用试' }, reply: { mode: 'upload', max: 1 } });
    const form = new FormData();
    form.set('clientId', 'backup-upload-reply');
    form.set('rev', String(uploadCard.rev));
    form.append('file', new File(['synthetic report'], 'report.txt'));
    const upload = await source.owner.req('POST', `/api/collab/cards/${uploadCard.id}/upload`, { form });
    assert.equal(upload.status, 200, JSON.stringify(upload.body));
    const backup = (await source.pm('GET', '/export')).body;
    assert.deepEqual(backup.tickets[0].files, [{ id: file.fileId, name: 'attachment.png', type: 'image/png' }]);
    assert.equal(backup.cards[0].answer.source, 'owner');
    assert.equal(backup.cards[1].answer.source, 'pm_final');
    assert.equal(backup.cards[2].state, 'held');
    const empty = (await target.pm('GET', '/export')).body;
    for (const dryRun of [true, false]) {
      const r = await target.pm('POST', '/import', { opId: target.op(), ...backup, dryRun });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.ok, true, JSON.stringify(r.body));
      assert.deepEqual(r.body.problems, []);
      assert.ok(r.body.externalFiles.some(f => f.ticket === ticket.id && f.fileId === file.fileId));
      if (dryRun) assert.deepEqual((await target.pm('GET', '/export')).body, empty);
    }
    target.reopen();
    const restored = (await target.pm('GET', '/export')).body;
    assert.ok(backup.cards.every(c => typeof c.pushedAt === 'string'), JSON.stringify(backup.cards.map(c => c.pushedAt)));
    assert.deepEqual(restored.cards.map(c => c.pushedAt), backup.cards.map(c => c.pushedAt));
    assert.deepEqual(restored, backup);
    assert.equal(target.db.prepare('SELECT count(*) n FROM nweb_collab_file').get().n, 0);
    assert.equal((await target.owner.req('GET', `/api/collab/files/${file.fileId}`)).status, 404);
    assert.equal(target.db.prepare("SELECT count(*) n FROM nweb_collab_inbox WHERE kind='card_reply'").get().n, 0);
  } finally { source.close(); target.close(); }
});

test('same-version backup dry-run and restore preserve explicit hold decisions', async t => {
  const source = await hostFamily();
  t.after(() => source.close());
  const target = await hostFamily();
  t.after(() => target.close());
  const pm = async (method, path, body) => {
    const r = await source.pm(method, path, { opId: source.op(), ...body });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    return r.body;
  };
  await pm('POST', '/projects', { id: 'backup', name: '备份' });
  for (const ok of [true, false]) {
    const { ticket } = await pm('POST', '/tickets', { project: 'backup', title: `备份 ${ok}` });
    const { card } = await pm('POST', '/cards', { ticket: ticket.id, kind: 'plan', notify: 'silent', todo: '确认', ifNot: '暂停', try: { none: '不用试' } });
    const reply = await source.owner.req('POST', `/api/collab/cards/${card.id}/reply`, {
      json: { clientId: source.op(), rev: card.rev, ok, text: '保留这句附话' },
    });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    assert.equal(reply.body.card.state, 'held');
  }
  const backup = (await source.pm('GET', '/export')).body;
  assert.deepEqual(backup.cards.map(c => c.hold.decision), ['pass', 'fix']);
  const empty = (await target.pm('GET', '/export')).body;
  const restore = async (data, dryRun) => {
    const r = await target.pm('POST', '/import', { ...data, opId: target.op(), dryRun });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
  };
  assert.equal((await restore(backup, true)).ok, true);
  assert.deepEqual((await target.pm('GET', '/export')).body, empty);
  const invalid = structuredClone(backup);
  invalid.cards[0].hold.decision = 'rework'; // a final verdict is not a held action
  const rejected = await restore(invalid, false);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.problems[0].field, 'hold.decision');
  assert.deepEqual((await target.pm('GET', '/export')).body, empty);
  assert.equal((await restore(backup, false)).ok, true);
  target.reopen();
  assert.deepEqual((await target.pm('GET', '/export')).body, backup);
});

test('nonportable conversation metadata is explicitly skipped, not a package-level 400', async () => {
  const family = await hostFamily();
  try {
    const backup = {
      projects: [{ id: 'backup', name: '备份', convUid: 'external-conversation' }],
      ideas: [{ id: 'I-001', project: 'backup', title: '想法', text: '文字', receipt: 'handled', unread: 2 }],
      tickets: [{ id: 'T-001', project: 'backup', title: '工单', newLines: 3 }],
    };
    const before = (await family.pm('GET', '/export')).body;
    for (const dryRun of [true, false]) {
      const r = await family.pm('POST', '/import', { opId: family.op(), ...backup, dryRun });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.ok, true);
      assert.deepEqual(r.body.problems.map(p => [p.kind, p.index, p.field, p.code]), [
        ['projects', 0, 'convUid', 'skipped'], ['ideas', 0, 'receipt', 'skipped'],
        ['ideas', 0, 'unread', 'skipped'], ['tickets', 0, 'newLines', 'skipped'],
      ]);
      if (dryRun) assert.deepEqual((await family.pm('GET', '/export')).body, before);
    }
    const restored = (await family.pm('GET', '/export')).body;
    assert.equal(restored.projects[0].convUid, null);
    assert.equal(restored.ideas[0].receipt, null);
    assert.equal(restored.ideas[0].unread, 0);
    assert.equal(restored.tickets[0].newLines, 0);
  } finally { family.close(); }
});

test('bad attachment reference rolls back valid preceding items in dryRun and import', async () => {
  const family = await hostFamily();
  try {
    const before = (await family.pm('GET', '/export')).body;
    const version = family.app.collab.store.version();
    for (const dryRun of [true, false]) {
      const r = await family.pm('POST', '/import', {
        opId: family.op(), dryRun, projects: [{ id: 'backup', name: '备份' }],
        tickets: [
          { id: 'T-001', project: 'backup', title: '有效' },
          { id: 'T-002', project: 'backup', title: '坏引用', files: [{ id: '../bad', name: 'a.png', type: 'image/png' }] },
        ],
      });
      assert.equal(r.status, 200);
      assert.equal(r.body.ok, false);
      assert.equal(r.body.problems[0].field, 'files.id');
      assert.deepEqual((await family.pm('GET', '/export')).body, before);
      assert.equal(family.app.collab.store.version(), version);
    }
  } finally { family.close(); }
});

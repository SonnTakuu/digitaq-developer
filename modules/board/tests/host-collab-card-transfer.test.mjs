import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

async function fixture(run) {
  const source = await hostFamily(), target = await hostFamily();
  try {
    await source.pm('POST', '/projects', { opId: source.op(), id: 'backup', name: '备份测试' });
    const { ticket } = (await source.pm('POST', '/tickets', { opId: source.op(), project: 'backup', title: '卡片往返' })).body;
    const card = async (trial, see = {}) => {
      const r = await source.pm('POST', '/cards', { opId: source.op(), ticket: ticket.id, kind: 'proto', notify: 'silent', advance: false, todo: '请试用', ifNot: '暂缓', try: trial, see });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body.card;
    };
    await run({ source, target, card });
  } finally { source.close(); target.close(); }
}

test('raw exported step-form try and no-image cards roundtrip', () => fixture(async ({ source, target, card }) => {
  await card({ steps: [{ do: '打开', expect: '看到结果', noShot: '测试卡' }] });
  await card({ none: '不用试' });
  const backup = (await source.pm('GET', '/export')).body;
  const dry = await target.pm('POST', '/import', { opId: target.op(), ...backup, dryRun: true });
  assert.equal(dry.body.ok, true, JSON.stringify(dry.body));
  assert.deepEqual((await target.pm('GET', '/export')).body.cards, []);
  const imported = await target.pm('POST', '/import', { opId: target.op(), ...backup });
  assert.equal(imported.body.ok, true, JSON.stringify(imported.body));
  assert.deepEqual(imported.body.externalFiles, []);
  const restored = (await target.pm('GET', '/export')).body.cards;
  assert.deepEqual(restored.map(c => c.pushedAt), backup.cards.map(c => c.pushedAt));
  assert.deepEqual(restored, backup.cards);
}));

test('backups from before pushedAt existed still import', () => fixture(async ({ source, target, card }) => {
  await card({ none: '不用试' });
  const backup = (await source.pm('GET', '/export')).body;
  const legacy = { ...backup, cards: backup.cards.map(({ pushedAt, ...c }) => c) };
  const imported = await target.pm('POST', '/import', { opId: target.op(), ...legacy });
  assert.equal(imported.body.ok, true, JSON.stringify(imported.body));
  assert.equal(typeof (await target.pm('GET', '/export')).body.cards[0].pushedAt, 'string');
}));

test('raw image references restore as reported external files without relaxing live writes', () => fixture(async ({ source, target, card }) => {
  const file = source.app.collab.files.put(source.png, 'image/png', 'synthetic.png');
  await card({ steps: [{ do: '查看图', expect: '有说明', noShot: '测试卡' }] }, { images: [{ fileId: file.fileId, caption: '保留图注' }] });
  const backup = (await source.pm('GET', '/export')).body;
  const expected = [{ card: backup.cards[0].id, fileId: file.fileId, caption: '保留图注' }];
  const before = (await target.pm('GET', '/export')).body;
  const dry = await target.pm('POST', '/import', { opId: target.op(), ...backup, dryRun: true });
  assert.equal(dry.body.ok, true, JSON.stringify(dry.body));
  assert.deepEqual(dry.body.externalFiles, expected);
  assert.deepEqual((await target.pm('GET', '/export')).body, before);
  const restored = await target.pm('POST', '/import', { opId: target.op(), ...backup });
  assert.equal(restored.body.ok, true, JSON.stringify(restored.body));
  assert.deepEqual(restored.body.externalFiles, expected);
  target.reopen();
  assert.deepEqual((await target.pm('GET', '/export')).body.cards, backup.cards);
  assert.equal(target.db.prepare('SELECT count(*) AS n FROM nweb_collab_file').get().n, 0);
  const live = await target.pm('PATCH', `/cards/${backup.cards[0].id}`, { opId: target.op(), see: backup.cards[0].see, try: { none: '不用试' } });
  assert.equal(live.status, 400);
  assert.equal(live.body.error.field, 'see.images');
}));

for (const [name, corrupt] of [
  ['ambiguous trial', b => { b.cards[1].try.none = '同时提供'; }],
  ['empty steps', b => { b.cards[1].try = { steps: [], none: null }; }],
  ['malformed file ID', b => { b.cards[1].see.images = [{ fileId: '../bad', caption: '无效' }]; }],
  ['bad image caption', b => { b.cards[1].see.images = [{ fileId: 'cf_' + 'a'.repeat(32), caption: 123 }]; }],
]) test(`import atomically refuses ${name}`, () => fixture(async ({ source, target, card }) => {
  await card({ none: '不用试' });
  await card({ steps: [{ do: '操作', expect: '结果', noShot: '测试卡' }] });
  const backup = (await source.pm('GET', '/export')).body;
  const before = (await target.pm('GET', '/export')).body;
  const version = target.app.collab.store.version();
  corrupt(backup);
  const r = await target.pm('POST', '/import', { opId: target.op(), ...backup });
  assert.equal(r.body.ok, false, JSON.stringify(r.body));
  assert.ok(r.body.problems.some(p => p.kind === 'cards' && p.index === 1));
  assert.deepEqual((await target.pm('GET', '/export')).body, before);
  assert.equal(target.app.collab.store.version(), version);
}));

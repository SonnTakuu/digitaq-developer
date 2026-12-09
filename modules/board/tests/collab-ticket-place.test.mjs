import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrations } from '../server/schema.mjs';
import { migrate } from '../../../server/db.mjs';
import { createCollabStore } from '../server/collab/store.mjs';
import { createCollabService } from '../server/collab/service.mjs';
import { createCollabWriter } from '../server/collab/writer.mjs';
import { collabCore, seedProject, seedTicket } from './fixtures/collab.mjs';

// T-333: a report carries which App and which screen it is about.
test('ticket app/screen: written on create, read back the same; absent -> empty', () => {
  const core = collabCore();
  try {
    seedProject(core);
    const t = seedTicket(core, { title: '列表滚动跳', app: 'Developer', screen: '看板 · 工单详情' });
    assert.equal(t.app, 'Developer');
    assert.equal(t.screen, '看板 · 工单详情');
    const back = core.service.ticketView(t.id, { detail: true });
    assert.equal(back.app, 'Developer');
    assert.equal(back.screen, '看板 · 工单详情');
    const listed = core.service.list('tickets', {}).items?.find?.(x => x.id === t.id) ?? core.service.list('tickets', {}).find?.(x => x.id === t.id);
    if (listed) assert.equal(listed.app, 'Developer');

    const bare = seedTicket(core, { title: '没写位置' });
    assert.equal(bare.app, null);
    assert.equal(bare.screen, null);

    // set later; an empty value clears; over-long is refused
    const set = core.writer.ticket(bare.id, { app: 'TYDD', screen: '首页' }).ticket;
    assert.deepEqual([set.app, set.screen], ['TYDD', '首页']);
    const cleared = core.writer.ticket(bare.id, { screen: '' }).ticket;
    assert.deepEqual([cleared.app, cleared.screen], ['TYDD', null]);
    assert.throws(() => core.writer.ticket(bare.id, { app: 'x'.repeat(41) }), e => e.extra?.field === 'app');
    assert.throws(() => core.writer.ticket(bare.id, { screen: 'y'.repeat(121) }), e => e.extra?.field === 'screen');
  } finally {
    core.close();
  }
});

test('ticket app/screen: an old database migrates, opens, and old tickets read empty', () => {
  const db = new DatabaseSync(':memory:');
  try {
    assert.equal(migrate(db, migrations.filter(m => m.version <= 67)), 67);
    db.exec(`INSERT INTO nweb_collab_project (id,name,sort,created_ms,updated_ms) VALUES ('nweb','NWEB',0,1,1)`);
    db.exec(`INSERT INTO nweb_collab_ticket (id,num,project_id,type,flow,title,said,understanding,added,state,step_key,depends,reach,lanes,rev,created_ms,updated_ms)
      VALUES ('T-900',900,'nweb','feature','feature','旧工单','[]','','[]','run',NULL,'[]','{}','[]',1,1,2)`);
    assert.equal(migrate(db, migrations), 71);
    const store = createCollabStore({ db });
    const service = createCollabService({ store, config: { collab: { ownerId: 1, intake: 'inbox' } }, hub: { publish() {} } });
    const old = service.ticketView('T-900', { detail: true });
    assert.equal(old.title, '旧工单');
    assert.equal(old.app, null);
    assert.equal(old.screen, null);
    const writer = createCollabWriter({ store, service });
    const fresh = writer.ticket(null, { project: 'nweb', title: '迁移后新建', app: 'NWEB', screen: '/photos' }, true).ticket;
    assert.deepEqual([fresh.app, fresh.screen], ['NWEB', '/photos']);
  } finally {
    db.close();
  }
});

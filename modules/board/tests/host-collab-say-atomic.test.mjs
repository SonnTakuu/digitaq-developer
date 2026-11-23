import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

test('PM say publishes chat and collab only after the operation commits', async () => {
  const family = await hostFamily();
  try {
    const boot = (await family.owner.req('GET', '/api/collab')).body;
    const events = [];
    const publish = family.app.hub?.publish?.bind(family.app.hub);
    if (publish) family.app.hub.publish = (...args) => { events.push(args); return publish(...args); };
    family.db.exec("CREATE TRIGGER fail_collab_op BEFORE INSERT ON nweb_collab_op BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END");
    const previousError = console.error;
    console.error = () => {};
    let failed;
    try {
      failed = await family.pm('POST', '/say', { opId: family.op(), text: '不可推送' });
    } finally {
      console.error = previousError;
    }
    assert.equal(failed.status, 500);
    assert.equal(family.db.prepare('SELECT count(*) AS n FROM nweb_collab_line').get().n, 0);
    assert.equal(events.some((event) => event[1] === 'message.new' || event[1] === 'collab.update'), false);
    family.db.exec('DROP TRIGGER fail_collab_op');
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const committed = await family.pm('POST', '/say', { opId: family.op(), text: '已提交合成话', ctx: { kind: 'project', id: 'nweb' } });
    assert.equal(committed.status, 201, JSON.stringify(committed.body));
    assert.equal(committed.body.line.text, '已提交合成话');
    assert.equal(family.db.prepare('SELECT count(*) AS n FROM nweb_collab_line').get().n, 1);
    assert.ok(events.every((event) => event[1] !== 'message.new' || event[2]?.transaction !== true));
    const sent = await say(family.owner, boot.homeConvUid, 'Owner补充', { collabRef: { kind: 'project', id: 'nweb' } });
    assert.equal(sent.status, 201);
    const item = (await family.pm('GET', '/inbox')).body.items.find((entry) => entry.kind === 'say');
    assert.ok(item);
    const reply = await family.pm('POST', '/say', { opId: family.op(), text: 'PM已收到', replyTo: item.seq });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
  } finally {
    family.close();
  }
});


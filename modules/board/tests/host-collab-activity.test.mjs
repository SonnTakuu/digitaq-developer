import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

// PM activity (2026-11-22): dots with expiry, progress sentences, steps with verbatim command / output,
// cleared by the PM's reply; never a chat message (no push, no unread).
test('PM activity: typing, progress, steps, reply clears the dots, no chat messages', async () => {
  const family = await hostFamily();
  try {
    const boot = await family.owner.req('GET', '/api/collab');
    const conv = boot.body.homeConvUid;
    const sent = await say(family.owner, conv, '离线下刷图能用吗');
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const inbox = await family.pm('GET', '/inbox?take=1');
    const item = inbox.body.items[0];
    assert.equal(item.kind, 'say');
    const seq = item.seq;
    const messagesBefore = family.db.prepare('SELECT count(*) n FROM nweb_chat_msg').get().n;

    const on = await family.pm('POST', '/activity/typing', { seq, on: true, ttlSec: 30 });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.body.activity.state, 'running');
    assert.equal(on.body.activity.convUid, conv);
    assert.equal(on.body.activity.msgUid, item.say.msgUid);
    assert.ok(on.body.activity.typing);
    assert.equal((await family.pm('POST', '/activity/typing', { seq, on: true, ttlSec: 999 })).status, 400);

    const p = await family.pm('POST', '/activity/progress', { opId: family.op(), seq, text: '我先查一下缓存' });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    // a command that looks like a secret is kept verbatim (the Owner chose no masking) and is not refused
    const command = 'curl -H "Authorization: Bearer sk-live-0123456789abcdefABCDEF0123" https://example.invalid/x';
    const s1 = await family.pm('POST', '/activity/steps', { opId: family.op(), seq, step: { id: 'call_1', label: '打开 example.invalid', tool: 'terminal', command, state: 'running' } });
    assert.equal(s1.status, 201, JSON.stringify(s1.body));
    const s2 = await family.pm('POST', '/activity/steps', { opId: family.op(), seq, step: { id: 'call_1', output: 'ok\n'.repeat(3), state: 'done', durationMs: 1200 } });
    assert.equal(s2.status, 201);
    assert.equal(s2.body.activity.steps.length, 1);
    assert.equal(s2.body.activity.steps[0].command, undefined, 'write answers carry summaries only');
    const bad = await family.pm('POST', '/activity/steps', { opId: family.op(), seq, step: { id: 'call_2', zzz: 1 } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.field, 'step.zzz');

    // idempotent replay with the same opId
    const op = family.op();
    await family.pm('POST', '/activity/progress', { opId: op, seq, text: '再看工单' });
    const again = await family.pm('POST', '/activity/progress', { opId: op, seq, text: '再看工单' });
    assert.equal(again.headers.get('x-collab-replayed'), '1');

    const full = await family.owner.req('GET', `/api/collab/activity/${seq}`);
    assert.equal(full.status, 200);
    assert.equal(full.body.activity.steps[0].command, command);
    assert.equal(full.body.activity.steps[0].output, 'ok\nok\nok\n');
    assert.deepEqual(full.body.activity.progress.map(x => x.text), ['我先查一下缓存', '再看工单']);
    const list = await family.owner.req('GET', `/api/collab/activity?conv=${encodeURIComponent(conv)}`);
    assert.equal(list.status, 200);
    assert.equal(list.body.runs.length, 1);
    assert.equal(list.body.runs[0].steps[0].command, undefined);
    assert.equal((await family.member.req('GET', `/api/collab/activity?conv=${encodeURIComponent(conv)}`)).status, 404);

    // none of it became a chat message
    const page = await family.owner.req('GET', `/api/chat/conversations/${conv}/messages`);
    assert.equal(page.status, 200);
    const texts = (page.body.items ?? page.body.messages ?? []).map(m => m.text);
    assert.ok(!texts.includes('我先查一下缓存'));
    if (messagesBefore != null) assert.equal(family.db.prepare('SELECT count(*) n FROM nweb_chat_msg').get().n, messagesBefore);

    // the reply clears the dots and marks it answered; later renewals are ignored
    const reply = await family.pm('POST', '/say', { opId: family.op(), text: '能用，我测过', replyTo: seq });
    assert.equal(reply.status, 201, JSON.stringify(reply.body));
    const after = await family.owner.req('GET', `/api/collab/activity/${seq}`);
    assert.equal(after.body.activity.state, 'answered');
    assert.equal(after.body.activity.typing, null);
    assert.equal(after.body.activity.replyMsgUid, reply.body.line.msgUid);
    const renew = await family.pm('POST', '/activity/typing', { seq, on: true });
    assert.equal(renew.body.ignored, 'answered');
    const end = await family.pm('POST', '/activity/end', { opId: family.op(), seq, state: 'completed' });
    assert.equal(end.body.activity.state, 'answered');
  } finally {
    family.close();
  }
});

test('PM activity: a failed run ends failed; unknown items are 404; typing off is harmless', async () => {
  const family = await hostFamily();
  try {
    const boot = await family.owner.req('GET', '/api/collab');
    await say(family.owner, boot.body.homeConvUid, '这条会失败');
    const seq = (await family.pm('GET', '/inbox?take=1')).body.items[0].seq;
    assert.equal((await family.pm('POST', '/activity/typing', { seq: 99999, on: true })).status, 404);
    assert.equal((await family.pm('POST', '/activity/typing', { seq, on: false })).status, 200);
    await family.pm('POST', '/activity/typing', { seq, on: true });
    const end = await family.pm('POST', '/activity/end', { opId: family.op(), seq, state: 'failed' });
    assert.equal(end.status, 201);
    assert.equal(end.body.activity.state, 'failed');
    assert.equal(end.body.activity.typing, null);
    // a retry run brings it back to running
    const again = await family.pm('POST', '/activity/typing', { seq, on: true });
    assert.equal(again.body.activity.state, 'running');
    assert.equal((await family.pm('POST', '/activity/end', { opId: family.op(), seq, state: 'nope' })).status, 400);
  } finally {
    family.close();
  }
});

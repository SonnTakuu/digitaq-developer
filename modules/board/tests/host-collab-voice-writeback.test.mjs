// T-357: one transcript per voice. The PM bridge writes its own transcript back when the board's STT is slow;
// the board drops its own run for that message and the grouped inbox item carries the same words as the message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, sendVoice, uploadChatFile } from './fixtures/host.mjs';

const VOICE = (() => {
  const value = new Uint8Array(4000).fill(7);
  value.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  value.set([119, 101, 98, 109], 20);
  return value;
})();

async function sendVoiceWithFile(family, conv) {
  const owner = family.owner;
  const voice = await uploadChatFile(owner, conv, VOICE, { name: 'synthetic.webm', type: 'audio/webm;codecs=opus', kind: 'voice' });
  const doc = await uploadChatFile(owner, conv, new TextEncoder().encode('synthetic recording stand-in'), { name: 'rec.txt', type: 'text/plain', kind: 'file' });
  assert.equal(voice.status, 201, JSON.stringify(voice.body));
  assert.equal(doc.status, 201, JSON.stringify(doc.body));
  return owner.req('POST', `/api/chat/conversations/${encodeURIComponent(conv)}/messages`, {
    json: { clientId: `grp-${Date.now().toString(36)}-synthetic`, kind: 'voice', fileIds: [doc.body.file.id, voice.body.file.id], voice: { durationMs: 2000, waveform: [1, 20, 40, 10] } },
  });
}

test('PM bridge transcript written back once: grouped item updated in place, board STT dropped, no second copy', async () => {
  const logs = [];
  const family = await hostFamily({ log: (l) => logs.push(String(l)) });
  try {
    const chat = family.app.chat;
    const home = (await family.owner.req('GET', '/api/collab')).body.homeConvUid;
    let resolveSlow;
    let calls = 0;
    chat.setBridges({ stt: { available: true, transcribe: ({ signal } = {}) => new Promise((done, fail) => {
      calls += 1;
      resolveSlow = done;
      signal?.addEventListener('abort', () => fail(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    }) } });
    const sent = await sendVoiceWithFile(family, home);
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    let item = (await family.pm('GET', '/inbox')).body.items.at(-1);
    assert.equal(item.kind, 'say');
    assert.equal(item.say.voice.transcript, 'pending');
    assert.equal(calls, 1);

    const wb = await family.pm('POST', `/inbox/${item.seq}/transcript`, { text: '本机转写的一份', lang: 'zh' });
    assert.equal(wb.status, 200, JSON.stringify(wb.body));
    assert.equal(wb.body.applied, true);
    assert.equal(wb.body.transcript, '本机转写的一份');
    assert.equal(wb.body.item.seq, item.seq);
    assert.equal(wb.body.item.say.voice.transcript, 'done');
    assert.equal(wb.body.item.say.text, '本机转写的一份');
    await chat.transcriber.idle();
    // the board's own run was aborted and never wrote a second copy
    resolveSlow?.({ text: '看板迟到的另一份' });
    const msg = family.app.chatStore?.getMsgByUid?.(item.say.msgUid) ?? family.db.prepare('SELECT * FROM nweb_chat_msg WHERE uid=?').get(item.say.msgUid);
    assert.equal(msg.transcript, '本机转写的一份');
    assert.equal(msg.stt_state, 'done');
    const sttLines = logs.filter((l) => l.includes('"chat_stt"')).map((l) => JSON.parse(l));
    assert.equal(sttLines.filter((l) => l.ok).length, 1, JSON.stringify(sttLines));
    assert.equal(sttLines.find((l) => l.ok).source, 'pm_bridge');
    assert.ok(sttLines.some((l) => l.reason === 'stt_superseded'));
    // no say_edit second delivery for the grouped item
    const inbox = (await family.pm('GET', '/inbox')).body.items;
    assert.equal(inbox.filter((x) => x.kind === 'say_edit').length, 0);
    item = inbox.find((x) => x.seq === item.seq);
    assert.equal(item.say.voice.transcript, 'done');

    // repeat is harmless and keeps the first copy
    const again = await family.pm('POST', `/inbox/${item.seq}/transcript`, { text: '又一份' });
    assert.equal(again.status, 200);
    assert.equal(again.body.applied, false);
    assert.equal(again.body.transcript, '本机转写的一份');
  } finally {
    family.close();
  }
});

test('board transcript that already finished wins over a late write-back; non-voice items are refused', async () => {
  const family = await hostFamily();
  try {
    const chat = family.app.chat;
    const home = (await family.owner.req('GET', '/api/collab')).body.homeConvUid;
    chat.setBridges({ stt: { available: true, transcribe: async () => ({ text: '看板的转写' }) } });
    const sent = await sendVoiceWithFile(family, home);
    assert.equal(sent.status, 201);
    await chat.transcriber.idle();
    const item = (await family.pm('GET', '/inbox')).body.items.at(-1);
    assert.equal(item.say.voice.transcript, 'done');
    const wb = await family.pm('POST', `/inbox/${item.seq}/transcript`, { text: '本机的' });
    assert.equal(wb.status, 200);
    assert.equal(wb.body.applied, false);
    assert.equal(wb.body.transcript, '看板的转写');
    const text = await family.owner.req('POST', `/api/chat/conversations/${encodeURIComponent(home)}/messages`, { json: { clientId: 'txt-synthetic-1', kind: 'text', text: '普通文字' } });
    assert.equal(text.status, 201);
    const t = (await family.pm('GET', '/inbox')).body.items.at(-1);
    const refused = await family.pm('POST', `/inbox/${t.seq}/transcript`, { text: 'x' });
    assert.equal(refused.status, 409);
    const bad = await family.pm('POST', `/inbox/${item.seq}/transcript`, { text: 1 });
    assert.equal(bad.status, 400);
  } finally {
    family.close();
  }
});

test('plain voice that timed out on the board: write-back fills the message once', async () => {
  let now = Date.now();
  const family = await hostFamily({ now: () => now });
  try {
    const chat = family.app.chat;
    const home = (await family.owner.req('GET', '/api/collab')).body.homeConvUid;
    chat.setBridges({ stt: { available: true, transcribe: ({ signal } = {}) => new Promise((_, fail) => signal?.addEventListener('abort', () => fail(new Error('aborted')), { once: true })) } });
    assert.equal((await sendVoice(family.owner, home)).status, 201);
    now += 90001;
    family.app.collab.recoverVoices();
    const item = (await family.pm('GET', '/inbox')).body.items.at(-1);
    assert.equal(item.say.voice.transcript, 'timeout');
    const wb = await family.pm('POST', `/inbox/${item.seq}/transcript`, { text: '本机的一份' });
    assert.equal(wb.status, 200);
    assert.equal(wb.body.applied, true);
    await chat.transcriber.idle();
    const msg = family.db.prepare('SELECT transcript, stt_state FROM nweb_chat_msg WHERE uid=?').get(item.say.msgUid);
    assert.deepEqual({ ...msg }, { transcript: '本机的一份', stt_state: 'done' });
  } finally {
    family.close();
  }
});

// AUD 12-11 (seq=931): the PM took and finished a grouped voice item while the board STT was still running (4 min
// under load); the late transcript must reach the PM as a say_edit, not only as an in-place rewrite nobody reads.
test('late board transcript of a grouped voice the PM already finished is sent again as say_edit', async () => {
  const family = await hostFamily();
  try {
    const chat = family.app.chat;
    const home = (await family.owner.req('GET', '/api/collab')).body.homeConvUid;
    let resolveSlow;
    chat.setBridges({ stt: { available: true, transcribe: () => new Promise((done) => { resolveSlow = done; }) } });
    const sent = await sendVoiceWithFile(family, home);
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    const taken = (await family.pm('GET', '/inbox?take=1&consumer=pm')).body.items.at(-1);
    assert.equal(taken.say.voice.transcript, 'pending');
    const acked = await family.pm('POST', '/inbox/ack', { seqs: [taken.seq], result: { note: '先回了一句' } });
    assert.equal(acked.status, 200, JSON.stringify(acked.body));
    resolveSlow({ text: '看板慢慢转出的一份' });
    await chat.transcriber.idle();
    const inbox = (await family.pm('GET', '/inbox?state=all')).body.items;
    const edits = inbox.filter((x) => x.kind === 'say_edit');
    assert.equal(edits.length, 1, JSON.stringify(inbox.map((x) => [x.seq, x.kind, x.state])));
    assert.equal(edits[0].state, 'new');
    assert.equal(edits[0].say.text, '看板慢慢转出的一份');
    assert.equal(edits[0].say.voice.transcript, 'done');
    assert.ok((edits[0].say.files ?? []).length >= 1, 'the screenshot / file of the group stays with it');
  } finally {
    family.close();
  }
});

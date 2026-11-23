import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, sendVoice } from './fixtures/host.mjs';

test('voice transcription states reach the PM inbox through the real chat and collab services', async () => {
  let now = Date.now();
  const family = await hostFamily({ now: () => now });
  try {
    const chat = family.app.chat;
    assert.equal(typeof chat.setBridges, 'function');
    assert.equal(typeof chat.transcriber?.idle, 'function');
    const home = (await family.owner.req('GET', '/api/collab')).body.homeConvUid;
    for (const [text, state] of [['转写结果', 'done'], ['', 'empty'], [null, 'failed']]) {
      chat.setBridges({ stt: { available: true, transcribe: async () => { if (text == null) throw new Error('synthetic STT failure'); return { text }; } } });
      const sent = await sendVoice(family.owner, home);
      assert.equal(sent.status, 201, JSON.stringify(sent.body));
      await chat.transcriber.idle();
      const item = (await family.pm('GET', '/inbox')).body.items.at(-1);
      assert.equal(item.say.voice.transcript, state);
    }
    chat.setBridges({ stt: { available: false } });
    assert.equal((await sendVoice(family.owner, home)).status, 201);
    assert.equal((await family.pm('GET', '/inbox')).body.items.at(-1).say.voice.transcript, 'off');
    let resolve;
    chat.setBridges({ stt: { available: true, transcribe: () => new Promise((done) => { resolve = done; }) } });
    assert.equal((await sendVoice(family.owner, home)).status, 201);
    now += 90001;
    family.app.collab.recoverVoices();
    let inbox = (await family.pm('GET', '/inbox')).body.items;
    const timeout = inbox.at(-1);
    assert.equal(timeout.say.voice.transcript, 'timeout');
    resolve({ text: '迟到的转写' });
    await chat.transcriber.idle();
    inbox = (await family.pm('GET', '/inbox')).body.items;
    assert.equal(inbox.at(-1).kind, 'say_edit');
    assert.equal(inbox.at(-1).of, timeout.seq);
    assert.equal(inbox.at(-1).say.voice.transcript, 'done');
  } finally {
    family.close();
  }
});


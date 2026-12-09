// Run from worktree: node ios/tests/T245/effects-contract.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostFamily, say, sendVoice } from '../../../modules/board/tests/fixtures/host.mjs';
import { EFFECTS } from '../../../server/chat/effects.mjs';
const dir = mkdtempSync(join(tmpdir(), 'watch-effects-')), exe = join(dir, 'probe');
let f;
try {
  execFileSync('swiftc', ['ios/WatchShared/WatchBoard.swift','ios/WatchShared/WatchSnapshot.swift','ios/WatchShared/WatchChatEffect.swift','ios/DigitaqDevWatch/ChatItems.swift','ios/tests/T245/EffectContract.swift','-o',exe]);
  const choices = JSON.parse(execFileSync(exe));
  assert.deepEqual(choices.text.map(e=>e.name), [...EFFECTS.bubble,...EFFECTS.screen]);
  assert.deepEqual(choices.voice.map(e=>e.name), [...EFFECTS.bubble,...EFFECTS.screen]);
  f = await hostFamily();
  const {conversation:{id}} = f.app.chat.createDm(f.users.owner.id,f.users.member.id);
  const source = (await say(f.owner,id,'original')).body.message;
  const expected = new Map();
  for (const [kind, effects] of Object.entries(choices)) for (const effect of effects) {

    const extra = {effect, replyTo:source.id, clientId:f.op()};
    let sent;
    if (kind === 'text') sent = await say(f.owner,id,'test',extra);
    else if (effect.kind === 'bubble') sent = await sendVoice(f.owner,id,{extra});
    else {
      const form = new FormData();
      form.set('message',JSON.stringify({...extra,voice:{durationMs:1000}}));
      form.set('file',new Blob([readFileSync('modules/board/tests/fixtures/watch-tone.m4a')],{type:'audio/mp4'}),'watch.m4a');
      sent = await f.owner.req('POST',`/api/chat/conversations/${id}/voice`,{form});
    }
    assert.equal(sent.status,201, JSON.stringify(sent.body)); expected.set(sent.body.message.id,effect);
  }
  f.reopen();
  const page = (await f.member.req('GET',`/api/chat/conversations/${id}/messages?limit=30`)).body;
  const rows = page.items.filter(m=>expected.has(m.id));
  assert.equal(rows.length,expected.size);
  for(const row of rows) { assert.equal(row.mine,false); assert.deepEqual(row.effect,expected.get(row.id)); assert.equal(row.replyTo.id,source.id); }
  process.stdout.write(execFileSync(exe,['read'],{input:JSON.stringify({...page,items:rows})}));
} finally { f?.close(); rmSync(dir,{recursive:true,force:true}); }

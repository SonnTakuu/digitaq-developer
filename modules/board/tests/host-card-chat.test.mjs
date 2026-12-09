// One chat, one component (产品决定): the talk inside a card / ticket / idea window is the ordinary chat message.
// 1) the server sends each line with the chat's own message view (voice + transcript, image, ...)
// 2) the window draws a line with the chat's row (imRowH), never with a second renderer
// 3) (browser, no model) a text, a screenshot and a voice message sent from the card show completely: image decodes, transcript appears.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { hostFamily, say, uploadChatFile, sendVoice } from './fixtures/host.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('lines of a ticket carry the chat view of their message: image file, voice + transcript', async () => {
  const f = await hostFamily();
  try {
    const home = (await f.owner.req('GET', '/api/collab')).body.homeConvUid;
    f.app.chat.setBridges({ stt: { available: true, transcribe: async () => ({ text: '转写出来的文字' }) } });
    assert.equal((await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer' })).status, 201);
    const { ticket } = (await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'feature', title: 'Card chat', result: 'x' })).body;
    const ref = { collabRef: { kind: 'ticket', id: ticket.id } };
    assert.equal((await say(f.owner, home, '文字一条', ref)).status, 201);
    const up = await uploadChatFile(f.owner, home, f.png, { name: '截图.png' });
    assert.equal((await f.owner.req('POST', `/api/chat/conversations/${home}/messages`, { json: { clientId: f.op(), kind: 'image', fileId: up.body.file.id, ...ref } })).status, 201);
    assert.equal((await sendVoice(f.owner, home, { extra: ref })).status, 201);
    await f.app.chat.transcriber.idle();
    const { lines } = (await f.owner.req('GET', `/api/collab/tickets/${ticket.id}`)).body;
    const by = kind => lines.find(l => l.message?.kind === kind);
    assert.equal(lines.length, 3);
    assert.ok(lines.every(l => l.message?.id === l.msgUid), 'every line carries its chat message');
    assert.equal(by('text').message.text, '文字一条');
    const img = by('image').message;
    assert.ok(img.file?.url?.startsWith('/api/chat/files/'), 'the screenshot has a file url');
    const voice = by('voice').message;
    assert.ok(voice.voice?.url && voice.voice.durationMs, 'the voice has a player (url + duration)');
    assert.deepEqual({ state: voice.transcript?.state, text: voice.transcript?.text }, { state: 'done', text: '转写出来的文字' });
    // someone who is not in the conversation never gets the view
    assert.equal(f.app.chat.messageView(voice.id, f.users.member.id), null);
  } finally { f.close(); }
});

test('the card window has no second message renderer: a line with a chat message is drawn by imRowH', () => {
  const src = createRequire(import.meta.url)(join(ROOT, 'frontend', 'test', 'tpl-source.cjs'))();
  const talk = src.slice(src.indexOf('function cfTalkH('), src.indexOf('function tk_lane('));
  assert.ok(talk.includes('imRowH('), 'cfTalkH must draw lines with the chat row imRowH');
  assert.ok(talk.includes('m.message'), 'cfTalkH must use the line\'s chat message');
  // the only fallback is for a line whose chat message is gone; no other place may build bubbles for the talk
  assert.equal([...src.matchAll(/function cfTalkH\(/g)].length, 1, 'one talk renderer');
  assert.equal([...src.matchAll(/DQChatAttachments\.render\(/g)].length, 1, 'DQChatAttachments is only used through imAttachmentGroup');
  for (const k of ['cfLM(l.message)']) assert.equal([...src.matchAll(new RegExp(k.replace(/[()]/g, '\\$&'), 'g'))].length, 2, 'ticket talk and idea talk both keep the chat message');
});

// browser run: only when the kit-staging WebKit environment is there (the team's one shared Playwright); otherwise it says so
const PY = process.env.CARD_CHAT_PY || '~/DigitaqAgent/kit-staging/.venv/bin/python';
test('browser: text, screenshot and voice sent from the card show completely (WebKit, no model)', { timeout: 240000, skip: !existsSync(PY) && `no Playwright python at ${PY}` }, async () => {
  const build = spawnSync('python3', ['build.py'], { cwd: join(ROOT, 'frontend'), env: { ...process.env, NWEB_BRAND: 'brands/developer', NWEB_OUT_NAME: 'developer' }, encoding: 'utf8' });
  assert.equal(build.status, 0, build.stderr);
  const html = join(ROOT, 'frontend', 'out', 'web-developer', 'index.html');
  const out = join(process.env.TMPDIR || '/tmp', `card-chat-${process.pid}`);
  const fx = join(out, 'f.json');
  spawnSync('mkdir', ['-p', out]);
  const server = spawn('node', [join(ROOT, 'tools', 'card-chat-fixture.mjs'), fx, html], { cwd: ROOT, stdio: 'ignore' });
  try {
    for (let i = 0; i < 80 && !existsSync(fx); i++) await new Promise(r => setTimeout(r, 500));
    assert.ok(existsSync(fx), 'fixture did not start');
    const run = spawnSync(PY, [join(ROOT, 'tools', 'card-chat-check.py'), fx, out], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally { server.kill('SIGTERM'); }
});

// T-380: a voice recorded in the open card turns from "transcribing" into its text by itself (no reload) - Chromium with a fake microphone
const CHROME = ['/Applications/Google Chrome.app'].find(existsSync);
test('browser: voice recorded in the open card gets its transcript without a reload (Chromium, fake microphone)', { timeout: 240000, skip: (!existsSync(PY) && `no Playwright python at ${PY}`) || (!CHROME && 'no Chrome') }, async () => {
  const html = join(ROOT, 'frontend', 'out', 'web-developer', 'index.html');
  assert.ok(existsSync(html), 'the previous test builds the page');
  const out = join(process.env.TMPDIR || '/tmp', `card-chat-live-${process.pid}`);
  const fx = join(out, 'f.json');
  spawnSync('mkdir', ['-p', out]);
  const server = spawn('node', [join(ROOT, 'tools', 'card-chat-fixture.mjs'), fx, html], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, STT_DELAY_MS: '2500' } });
  try {
    for (let i = 0; i < 80 && !existsSync(fx); i++) await new Promise(r => setTimeout(r, 500));
    assert.ok(existsSync(fx), 'fixture did not start');
    const run = spawnSync(PY, [join(ROOT, 'tools', 'card-chat-check.py'), fx, out, '--engine', 'chromium', '--live-voice', '--size', '1440x900'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally { server.kill('SIGTERM'); }
});

// T-card-chat fixture: an isolated loopback board (synthetic data, no live board touched).
// Seeds one ticket with a card and, said from the card (collabRef = ticket): a text, an image (screenshot), a voice message with a transcript,
// and a PM reply. Usage: node tools/card-chat-fixture.mjs <out.json> <web index.html>
import { serve } from '@hono/node-server';
import { deflateSync } from 'node:zlib';
import { hostFamily, say, uploadChatFile, sendVoice } from '../modules/board/tests/fixtures/host.mjs';
import { readFileSync, writeFileSync } from 'node:fs';

// a real 160x100 PNG (flat colour) so the thumbnail has pixels to show
function png(w, h, [r, g, b]) {
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    let x = 0xffffffff; for (const v of buf) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, (_, i) => (i % 40 < 20 ? [r, g, b] : [255 - r, 255 - g, 255 - b])).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const f = await hostFamily();
const ok = (r, s) => { if (r.status !== s) throw new Error(`${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const boot = ok(await f.owner.req('GET', '/api/collab'), 200);
f.app.config.stt = { mock: true };   // the page's /api/config shows the transcript switch
// STT_DELAY_MS: voice sent AFTER start (from the open card) is transcribed this much later, so the page really sees "pending" first
const sttDelay = +process.env.STT_DELAY_MS || 0; let seeded = false;
f.app.chat.setBridges({ stt: { available: true, transcribe: async () => { if (seeded && sttDelay) await new Promise(r => setTimeout(r, sttDelay)); return { text: seeded ? '卡里新发的语音转写' : '这是语音转写出来的文字' }; } } });
ok(await f.pm('POST', '/projects', { opId: f.op(), id: 'developer', name: 'Developer 测试项目' }), 201);
const { ticket } = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'feature', title: '卡内聊天：文字、截图、语音', result: '验证卡里和普通聊天一致' }), 201);
ok(await f.pm('POST', '/cards', { opId: f.op(), ticket: ticket.id, kind: 'plan', todo: '请看看卡内聊天', ifNot: '先调整', try: { none: '看就行' } }), 201);
const ref = { collabRef: { kind: 'ticket', id: ticket.id } };
ok(await say(f.owner, boot.homeConvUid, '先在卡上回一句文字', ref), 201);
const up = ok(await uploadChatFile(f.owner, boot.homeConvUid, png(320, 200, [40, 110, 200]), { name: '截图.png' }), 201);
ok(await f.owner.req('POST', `/api/chat/conversations/${boot.homeConvUid}/messages`, { json: { clientId: f.op() + '-img', kind: 'image', fileId: up.file.id, ...ref } }), 201);
// a screenshot sent with the "+" button comes as an attachment group (one photo in a group bubble) - 640x430 is not 4:3
const up2 = ok(await uploadChatFile(f.owner, boot.homeConvUid, png(640, 430, [200, 90, 40]), { name: 'shot-to-send.png' }), 201);
ok(await f.owner.req('POST', `/api/chat/conversations/${boot.homeConvUid}/messages`, { json: { clientId: f.op() + '-grp', kind: 'text', fileIds: [up2.file.id], ...ref } }), 201);
ok(await sendVoice(f.owner, boot.homeConvUid, { durationMs: 3000, extra: ref }), 201);
// CHAT_VIDEO=<path to a real .webm>: a video bubble as the LAST message of the home chat (T-380: its height is only known once the metadata is in)
if (process.env.CHAT_VIDEO) {
  const vb = new Uint8Array(readFileSync(process.env.CHAT_VIDEO));
  const upv = ok(await uploadChatFile(f.owner, boot.homeConvUid, vb, { name: 'clip.webm', type: 'video/webm', kind: 'file' }), 201);
  ok(await say(f.owner, boot.homeConvUid, '', { kind: 'file', fileId: upv.file.id }), 201);
}
// a second ticket with no card and a long title (three lines on a phone): the window's large title collapses to one line when scrolled
const t2 = ok(await f.pm('POST', '/tickets', { opId: f.op(), project: 'developer', type: 'bug', title: '工单窗口的大标题很长很长，在手机上要排三行，往下滚的时候收成一行小标题，滚回顶上再恢复成原来的样子，这条用来验这个', result: '看标题收放' }), 201).ticket;
for (let i = 0; i < 12; i++) ok(await say(f.owner, boot.homeConvUid, '第 ' + (i + 1) + ' 条：为了让这张卡的窗口够长、能滚动，多说几句话。', { collabRef: { kind: 'ticket', id: t2.id } }), 201);
await f.app.chat.transcriber.idle();
seeded = true;
const web = readFileSync(process.argv[3]);
const server = serve({ fetch: request => {
  if (request.method === 'GET' && ['/', '/chat/list'].includes(new URL(request.url).pathname)) return new Response(web, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return f.app.fetch(request);
}, port: 0, hostname: '127.0.0.1' });
await new Promise(r => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
f.app.config.publicOrigin = base;
f.app.config.extraOrigins = [];
writeFileSync(process.argv[2], JSON.stringify({ base, home: boot.homeConvUid, ticket: ticket.id, ticket2: t2.id, ...f.users.owner, token: f.token }), { mode: 0o600 });
console.log('ready', base);
process.on('SIGTERM', () => { f.close(); server.closeAllConnections(); server.close(); process.exit(0); });

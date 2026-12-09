import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';
import { glassesSummary } from '../../../server/glasses.mjs';

async function pair(family, who = family.owner) {
  const start = await family.app.request('/api/glasses/pair', { method: 'POST' });
  assert.equal(start.status, 200);
  const { code, pairId } = await start.json();
  assert.match(code, /^\d{6}$/);
  const poll = () => family.app.request('/api/glasses/pair/poll', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairId }) });
  assert.deepEqual(await (await poll()).json(), { status: 'pending' });
  const approved = await who.req('POST', '/api/glasses/pair/approve', { json: { code } });
  const done = await poll();
  return { approved, done, code, pairId, poll };
}
const glassesReq = (family, token, method, path, json) => family.app.request(path, {
  method, headers: { 'x-glasses-token': token, origin: 'null', ...(json ? { 'content-type': 'application/json' } : {}) },
  body: json ? JSON.stringify(json) : undefined,
});

test('glasses pairing: Owner approves the code once, the token reads the board and answers a card, nothing else', async () => {
  const family = await hostFamily();
  try {
    const { approved, done, poll } = await pair(family);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const { status, token } = await done.json();
    assert.equal(status, 'ok');
    assert.match(token, /^nwgl_/);
    assert.equal((await poll()).status, 404, 'the token is handed out only once');

    assert.equal((await glassesReq(family, token, 'GET', '/api/collab')).status, 200);
    assert.equal((await glassesReq(family, token, 'GET', '/api/collab/board?project=all')).status, 200);
    for (const [m, p] of [['GET', '/api/auth/sessions'], ['GET', '/api/settings'], ['GET', '/api/admin/collab/tokens'], ['GET', '/api/collab/tickets'], ['POST', '/api/glasses/pair/approve']]) {
      assert.equal((await glassesReq(family, token, m, p)).status, 403, `${m} ${p}`);
    }
    assert.equal((await glassesReq(family, 'nwgl_wrong', 'GET', '/api/collab')).status, 401);
    // The token is not accepted as a cookie.
    assert.equal((await family.app.request('/api/collab', { headers: { cookie: `nweb_sid=${token}` } })).status, 401);

    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const ticket = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '眼镜合成工单' })).body.ticket;
    const card = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'unblock', todo: '选一个', ifNot: '暂停', see: {}, try: { none: '无需试' },
      reply: { mode: 'choice', options: [{ key: 'A', title: '甲' }, { key: 'B', title: '乙', rec: true }] } })).body.card;
    const reply = await glassesReq(family, token, 'POST', `/api/collab/cards/${card.id}/reply`, { clientId: 'glasses-synthetic-1', rev: card.rev, ok: true, choice: 'B' });
    assert.equal(reply.status, 200, await reply.clone().text());
    const board = await (await glassesReq(family, token, 'GET', '/api/collab/board?project=all')).json();
    assert.equal(board.cards.find(c => c.id === card.id).answer.choice, 'B');

    // T-081: the glasses' own small board: only pending cards and the tickets they need, with an ETag.
    const card2 = (await family.pm('POST', '/cards', { opId: family.op(), ticket: ticket.id, kind: 'unblock', todo: '再选一个', ifNot: '暂停', see: {}, try: { none: '无需试' },
      reply: { mode: 'choice', options: [{ key: 'A', title: '甲' }, { key: 'B', title: '乙', rec: true }] } })).body.card;
    const slimRes = await glassesReq(family, token, 'GET', '/api/collab/glasses-board');
    assert.equal(slimRes.status, 200);
    const slim = await slimRes.json();
    assert.deepEqual(slim.cards.map(c => c.id), [card2.id], 'answered cards are left out');
    assert.equal(slim.cards[0].reply.options[1].rec, true);
    assert.equal(slim.cards[0].rev, card2.rev);
    assert.deepEqual(slim.tickets.map(t => [t.id, t.title]), [[ticket.id, '眼镜合成工单']]);
    assert.equal(typeof slim.counts.run, 'number');
    assert.equal(slim.messages, undefined);
    const tag = slimRes.headers.get('etag');
    assert.ok(tag);
    const same = await family.app.request('/api/collab/glasses-board', { headers: { 'x-glasses-token': token, 'if-none-match': tag } });
    assert.equal(same.status, 304);
    assert.ok(JSON.stringify(slim).length < JSON.stringify(board).length);
    // Transcription is allowed for the token (fallback when the glasses' own recognition fails); a non-audio body is refused as such, not as scope.
    const stt = await family.app.request('/api/collab/draft-transcription', { method: 'POST', headers: { 'x-glasses-token': token, origin: 'null' }, body: new Uint8Array([1, 2, 3]) });
    assert.notEqual(stt.status, 403, await stt.clone().text());

    // T-081 1.0.4: the glasses send the raw recording the same way the app sends a voice message —
    // upload the file (kind=voice) to the PM conversation, then a voice message bound to the card; the card is held with it.
    const home = (await (await glassesReq(family, token, 'GET', '/api/collab')).json()).homeConvUid;
    const ogg = new Uint8Array(3000); ogg.set([...'OggS'].map(ch => ch.charCodeAt(0)));
    const form = new FormData();
    form.append('kind', 'voice');
    form.append('file', new File([ogg], 'glasses-voice.ogg', { type: 'audio/ogg' }));
    const up = await family.app.request(`/api/chat/conversations/${home}/files`, { method: 'POST', headers: { 'x-glasses-token': token, origin: 'null' }, body: form });
    assert.equal(up.status, 201, await up.clone().text());
    const fileId = (await up.json()).file.id;
    const sent = await glassesReq(family, token, 'POST', `/api/chat/conversations/${home}/messages`,
      { clientId: 'glasses-voice-synthetic-1', kind: 'voice', fileId, voice: { durationMs: 2000 }, collabRef: { kind: 'card', id: card2.id } });
    assert.equal(sent.status, 201, await sent.clone().text());
    assert.equal((await sent.json()).message.kind, 'voice');
    const again = await glassesReq(family, token, 'POST', `/api/chat/conversations/${home}/messages`,
      { clientId: 'glasses-voice-synthetic-1', kind: 'voice', fileId, voice: { durationMs: 2000 }, collabRef: { kind: 'card', id: card2.id } });
    assert.ok([200, 201].includes(again.status), 'a resend with the same clientId returns the same message');
    const held = (await (await glassesReq(family, token, 'GET', '/api/collab/board?project=all')).json()).cards.find(c => c.id === card2.id);
    assert.equal(held.state, 'held', JSON.stringify(held));
    // Still nothing else: the token cannot read files back or upload outside conversations.
    assert.equal((await glassesReq(family, token, 'GET', `/api/chat/files/${fileId}`)).status, 403);

    // Listed among the Owner's devices; signing it out there revokes the token.
    const devices = (await family.owner.req('GET', '/api/auth/sessions')).body.items;
    const g = devices.find(d => /Rokid Glasses/.test(d.userAgent));
    assert.ok(g);
    assert.equal((await family.owner.req('DELETE', `/api/auth/sessions/${g.id}`)).status, 200);
    assert.equal((await glassesReq(family, token, 'GET', '/api/collab')).status, 401);
  } finally {
    family.close();
  }
});

test('glasses pairing: a wrong code is refused and only a browser session can approve', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.owner.req('POST', '/api/glasses/pair/approve', { json: { code: '12345' } })).status, 404);
    assert.equal((await family.app.request('/api/glasses/pair/approve', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"code":"000000"}' })).status, 401);
    const probe = await family.app.request('/api/glasses/probe?from=test&net=bluetooth&evil=<x>');
    assert.equal(probe.status, 200);
    const recent = (await family.owner.req('GET', '/api/glasses/probe/recent')).body.items;
    assert.equal(recent[0].net, 'bluetooth');
    assert.equal(recent[0].evil, undefined);
    assert.equal((await family.app.request('/api/glasses/probe/recent')).status, 401);
  } finally {
    family.close();
  }
});

test('recording failure is written to the glasses probe with runtime and redacted detail', async () => {
  const family = await hostFamily();
  try {
    const { done } = await pair(family);
    const { token } = await done.json();
    const path = '/api/glasses/probe';
    const detail = { step: 'recorder:opus:create', name: 'NotSupportedError', message: `不支持指定的 Ogg/Opus 编码；附带 ${token}`, runtime: '0.20.1', v: '1.0.5' };
    assert.equal((await family.app.request(path, { method: 'POST' })).status, 401);
    assert.equal((await family.owner.req('POST', path, { json: detail })).status, 403);
    assert.equal((await glassesReq(family, token, 'POST', path, detail)).status, 200);
    assert.equal((await glassesReq(family, token, 'GET', `${path}/recent`)).status, 403);
    const { items } = (await family.owner.req('GET', `${path}/recent`)).body;
    assert.equal(JSON.stringify(items).includes(token), false);
    assert.deepEqual(items[0].recordingError, { step: detail.step, name: detail.name, message: '不支持指定的 Ogg/Opus 编码；附带 [redacted]', runtime: detail.runtime });
    assert.equal(items[0].v, '1.0.5');
    assert.equal(items[0].from, 'voice');
  } finally {
    family.close();
  }
});

test('glasses WAV fallback: a recording cut at the glasses WAV limit (16 kHz mono, 260 s) uploads and sends; 300 s stays over the unchanged 8 MiB cap', async () => {
  const family = await hostFamily();
  try {
    const { done } = await pair(family);
    const { token } = await done.json();
    const home = (await (await glassesReq(family, token, 'GET', '/api/collab')).json()).homeConvUid;
    const wav = (ms) => {
      const data = 16000 * 2 * ms / 1000;
      const b = new Uint8Array(44 + data);
      const v = new DataView(b.buffer);
      b.set([...'RIFF'].map(c => c.charCodeAt(0)), 0); v.setUint32(4, 36 + data, true);
      b.set([...'WAVEfmt '].map(c => c.charCodeAt(0)), 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
      v.setUint32(24, 16000, true); v.setUint32(28, 32000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
      b.set([...'data'].map(c => c.charCodeAt(0)), 36); v.setUint32(40, data, true);
      return b;
    };
    const upload = (bytes) => {
      const form = new FormData();
      form.append('kind', 'voice');
      form.append('file', new File([bytes], 'glasses-voice.wav', { type: 'audio/wav' }));
      return family.app.request(`/api/chat/conversations/${home}/files`, { method: 'POST', headers: { 'x-glasses-token': token, origin: 'null' }, body: form });
    };
    const near = wav(260096 - 96); // whole 16-bit samples just under the glasses' computed limit
    assert.ok(near.length > 8_300_000 && near.length <= 8 * 1024 * 1024, String(near.length));
    const up = await upload(near);
    assert.equal(up.status, 201, await up.clone().text());
    const fileId = (await up.json()).file.id;
    const sent = await glassesReq(family, token, 'POST', `/api/chat/conversations/${home}/messages`,
      { clientId: 'glasses-wav-near-limit', kind: 'voice', fileId, voice: { durationMs: 260000 } });
    assert.equal(sent.status, 201, await sent.clone().text());
    assert.equal((await sent.json()).message.kind, 'voice');
    const over = await upload(wav(300000));
    assert.equal(over.status, 413);
  } finally {
    family.close();
  }
});

// T-081 next version: the glasses open on one screen — pending → running (how many, how fast) → nearest ETA → an alert only when something is wrong.
test('glasses one-screen summary: four parts through the real glasses board, with several pending cards and an alert', async () => {
  const clock = { t: Date.parse('2026-12-01T09:00:00Z') };
  const family = await hostFamily({ now: () => clock.t });
  try {
    const { done } = await pair(family);
    const { token } = await done.json();
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const t1 = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '眼镜一屏汇总合成工单' })).body.ticket;
    const t2 = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '另一件合成工单' })).body.ticket;
    const t3 = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '第三件合成工单' })).body.ticket;
    for (const [i, tk] of [t1, t2, t3].entries()) {
      const r = await family.pm('POST', '/cards', { opId: family.op(), ticket: tk.id, kind: 'unblock', todo: `选一个 ${i}`, ifNot: '暂停', see: {}, try: { none: '无需试' },
        reply: { mode: 'choice', options: [{ key: 'A', title: '甲' }, { key: 'B', title: '乙', rec: true }] } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    // Before any pulse: pending still counted, the rest has no basis and says so (null), never a guessed time.
    const bare = (await (await glassesReq(family, token, 'GET', '/api/collab/glasses-board')).json()).summary;
    assert.equal(bare.pending, 3);
    assert.equal(bare.run.cards, null);
    assert.equal(bare.run.doneLastHour, null);
    assert.equal(bare.alert, null);
    assert.equal(bare.pulseAt, null);
    assert.ok(bare.next === null || bare.next.eta === null);

    const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'pulse' } });
    const eta1 = '2026-12-01T09:40:00Z', eta2 = '2026-12-01T11:00:00Z';
    const snap = { v: 1, generatedAt: new Date(clock.t).toISOString(), source: 'hermes-kanban',
      lanes: { running: 8, ready: 2, doneLastHour: 4 }, paused: { tickets: [], projects: [] },
      tickets: [{ ticket: t2.id, state: 'running', eta: eta2, noEta: null, cards: [] }, { ticket: t1.id, state: 'running', eta: eta1, noEta: null, cards: [] }],
      trains: {}, quota: { accounts: [] }, system: { ok: true },
      alerts: [{ kind: 'late', ticket: t2.id, byMin: 15 }, { kind: 'blocked', ticket: t1.id, why: '环境故障：测试环境未就绪', since: null }], unavailable: [] };
    const put = await family.app.request('/api/collab/pm/pulse', { method: 'PUT',
      headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: JSON.stringify(snap) });
    assert.equal(put.status, 200, await put.clone().text());

    const res = await glassesReq(family, token, 'GET', '/api/collab/glasses-board');
    const s = (await res.json()).summary;
    assert.equal(s.pending, 3, 'several pending cards are counted');
    assert.deepEqual(s.run, { cards: 8, tickets: s.run.tickets, doneLastHour: 4 });
    assert.equal(s.next.ticket, t1.id, 'the nearest ETA wins');
    assert.equal(s.next.eta, eta1);
    assert.equal(s.next.etaText, '18:40', 'Tokyo time on the lens');
    assert.equal(s.next.title, '眼镜一屏汇总合成工单');
    assert.equal(s.alert.kind, 'blocked', 'blocked outranks late');
    assert.equal(s.alert.text, `阻塞 1 项 · ${t1.id} 测试环境未就绪`, 'the internal prefix is dropped');
    assert.equal(s.alert.more, 1);
    assert.equal(s.pulseAt, new Date(clock.t).toISOString());
    // Forward swipe: the versions page, ordered by expected delivery.
    assert.deepEqual(s.versions.items.map(v => [v.ticket, v.etaText]), [[t1.id, '18:40'], [t2.id, '20:00']]);
    assert.equal(s.versions.more, 0);
    // Back swipe: the items page, every blocked/late reason (blocked first) and the newest progress line.
    assert.deepEqual(s.issues.blocked, [{ kind: 'blocked', ticket: t1.id, text: '测试环境未就绪' }, { kind: 'late', ticket: t2.id, text: '晚 15 分钟' }]);
    assert.equal(s.issues.more, 0);
    // The ETag still works with the summary on board.
    const tag = res.headers.get('etag');
    assert.equal((await family.app.request('/api/collab/glasses-board', { headers: { 'x-glasses-token': token, 'if-none-match': tag } })).status, 304);

    // A snapshot older than 15 minutes is not used for running / ETA / alerts.
    clock.t += 16 * 60_000;
    const stale = (await (await glassesReq(family, token, 'GET', '/api/collab/glasses-board')).json()).summary;
    assert.equal(stale.run.cards, null);
    assert.equal(stale.alert, null);
    assert.ok(stale.next === null || stale.next.eta === null);
  } finally {
    family.close();
  }
});

test('glasses one-screen summary: no alert, nothing pending, no ETA basis, paused tickets left out', () => {
  const now = Date.parse('2026-12-01T09:00:00Z');
  const pulse = (extra) => ({ receivedAt: new Date(now - 60_000).toISOString(), lanes: { running: 5, doneLastHour: 0 }, paused: { tickets: ['T-9'] }, tickets: [], alerts: [], ...extra });
  const tickets = [{ id: 'T-1', title: '甲', state: 'run', column: 'run', progressMax: 40 }, { id: 'T-2', title: '乙', state: 'run', column: 'run', progressMax: 88 },
    { id: 'T-9', title: '暂停的', state: 'run', column: 'run', progressMax: 99 }];
  // No alert, no pending, nothing has an ETA: the most advanced running ticket, time unknown.
  const calm = glassesSummary({ cards: [{ state: 'answered' }], tickets, counts: { run: 3 },
    pulse: pulse({ tickets: [{ ticket: 'T-1', state: 'running', eta: null, noEta: 'no_history' }, { ticket: 'T-2', state: 'running', eta: null, noEta: 'over_median' },
      { ticket: 'T-9', state: 'running', eta: '2026-12-01T09:10:00Z' }] }), now });
  assert.equal(calm.pending, 0);
  assert.equal(calm.alert, null);
  assert.deepEqual(calm.run, { cards: 5, tickets: 3, doneLastHour: 0 });
  assert.deepEqual(calm.next, { ticket: 'T-2', title: '乙', pct: 88, eta: null, etaText: null, noEta: 'over_median' }, 'paused T-9 is skipped even with an ETA');
  // A paused ticket's alert is not shown; gateway outranks the rest.
  assert.equal(glassesSummary({ tickets, pulse: pulse({ alerts: [{ kind: 'blocked', ticket: 'T-9', why: 'x' }] }), now }).alert, null);
  assert.equal(glassesSummary({ tickets, pulse: pulse({ alerts: [{ kind: 'late', ticket: 'T-1', byMin: 3 }, { kind: 'gateway', state: 'stopped' }] }), now }).alert.text, '主网关异常 · 执行可能停了');
  assert.equal(glassesSummary({ tickets, pulse: pulse({ alerts: [{ kind: 'late', ticket: 'T-1', byMin: 15 }, { kind: 'late', ticket: 'T-2', byMin: 2 }] }), now }).alert.text, '延误 2 项 · T-1 晚 15 分钟');
  // No pulse at all: fall back to the board's run column, never a time.
  const none = glassesSummary({ cards: [], tickets: tickets.slice(0, 2), counts: { run: 3 }, pulse: null, now });
  assert.deepEqual(none.run, { cards: null, tickets: 3, doneLastHour: null });
  assert.equal(none.next.ticket, 'T-2');
  assert.equal(none.next.noEta, 'no_pulse');
  // Versions page: no basis sorts after timed ones by progress and says no time; paused left out; capped at 4 with the rest counted.
  const many = glassesSummary({ tickets: [...tickets, ...['T-4', 'T-5', 'T-6'].map((id, i) => ({ id, title: id, column: 'run', progressMax: 10 + i }))],
    pulse: pulse({ tickets: [{ ticket: 'T-1', state: 'running', eta: '2026-12-01T10:30:00Z' }, { ticket: 'T-2', state: 'running', eta: null },
      { ticket: 'T-4', state: 'running', eta: '2026-12-01T09:20:00Z' }, { ticket: 'T-5', state: 'running', eta: null }, { ticket: 'T-6', state: 'running', eta: null },
      { ticket: 'T-9', state: 'running', eta: '2026-12-01T09:05:00Z' }] }), now });
  assert.deepEqual(many.versions.items.map(v => [v.ticket, v.etaText]), [['T-4', '18:20'], ['T-1', '19:30'], ['T-2', null], ['T-6', null]]);
  assert.equal(many.versions.more, 1);
  // Items page with nothing wrong: no blocked rows; the newest progress line with its Tokyo time, links hidden.
  const quiet = glassesSummary({ tickets: [{ id: 'T-1', title: '甲', column: 'run', lastMessage: { text: '构建过了 https://x.example/a', at: '2026-12-01T08:55:00Z' } },
    { id: 'T-2', title: '乙', column: 'run', lastMessage: { text: '旧的', at: '2026-12-01T07:00:00Z' } }], pulse: pulse({}), now });
  assert.deepEqual(quiet.issues, { blocked: [], more: 0, recent: { ticket: 'T-1', text: '构建过了 〔链接〕', atText: '17:55' } });
  // Without a pulse: the run column, no times.
  assert.deepEqual(none.versions.items.map(v => [v.ticket, v.etaText]), [['T-2', null], ['T-1', null]]);
  // Long titles are clipped for the lens.
  const long = glassesSummary({ tickets: [{ id: 'T-3', title: '长'.repeat(60), column: 'run', progressMax: 1 }], pulse: null, now });
  assert.equal([...long.next.title].length, 41);
});

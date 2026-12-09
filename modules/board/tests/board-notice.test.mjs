import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readBoardNotice } from '../server/collab/board-notice.mjs';
import { hostFamily } from './fixtures/host.mjs';

const NOW = 1_800_000_000;
const dir = mkdtempSync(join(tmpdir(), 'bn-'));
let n = 0;
const file = (data, raw) => { const p = join(dir, `s${++n}.json`); writeFileSync(p, raw ?? JSON.stringify(data)); return p; };
const state = (over = {}) => ({ paused: true, banner: '额度用完，18:36 恢复', checked_at: NOW - 30, resume_at: NOW + 3600, ...over });
const fakeDb = (...tickets) => ({ prepare: () => ({ all: () => tickets.map(lanes => ({ lanes: JSON.stringify(lanes) })) }) });
const read = (p) => readBoardNotice({ quotaGuardFile: p }, fakeDb(), NOW).banner;

test('paused and fresh: the banner text as written', () => {
  assert.equal(read(file(state())), '额度用完，18:36 恢复');
  assert.equal(read(file(state({ banner: '额度用完，11-27 08:19 恢复', resume_at: null }))), '额度用完，11-27 08:19 恢复');
});

test('not paused: nothing', () => {
  assert.equal(read(file(state({ paused: false, banner: null }))), null);
  assert.equal(read(file(state({ paused: false }))), null);
  assert.equal(read(file(state({ paused: 'true' }))), null);
});

test('checked_at older than 10 minutes or too far ahead: nothing', () => {
  assert.equal(read(file(state({ checked_at: NOW - 600 }))), '额度用完，18:36 恢复');
  assert.equal(read(file(state({ checked_at: NOW - 601 }))), null);
  assert.equal(read(file(state({ checked_at: NOW + 30 }))), '额度用完，18:36 恢复');
  assert.equal(read(file(state({ checked_at: NOW + 31 }))), null);
  assert.equal(read(file(state({ checked_at: '1800000000' }))), null);
  assert.equal(read(file(state({ checked_at: undefined }))), null);
});

test('missing, corrupt, oversized or non-regular file, bad banner: nothing', () => {
  assert.equal(read('/nonexistent/state.json'), null);
  assert.equal(read(file(null, 'not json')), null);
  assert.equal(read(file(null, '[]')), null);
  assert.equal(read(file(state(), JSON.stringify(state({ pad: 'x'.repeat(31000) })))), null);
  const link = join(dir, 'link.json'); symlinkSync(file(state()), link);
  assert.equal(read(link), null);
  for (const banner of [null, '', '  ', 5, ['a'], {}]) assert.equal(read(file(state({ banner }))), null);
});

test('no file configured and no lanes: nothing', () => assert.equal(readBoardNotice({ quotaGuardFile: null }, fakeDb(), NOW).banner, null));

test('route: Owner gets it, a member is refused like ai-usage, and unset gives no line', async () => {
  const live = file(state({ checked_at: Math.floor(Date.now() / 1000) }));
  const on = await hostFamily({ collabExtra: { quotaGuardFile: live, aiUsageFile: live } });
  try {
    const o = await on.owner.req('GET', '/api/collab/board-notice');
    assert.equal(o.status, 200);
    assert.deepEqual(o.body, { banner: '额度用完，18:36 恢复' });
    assert.equal((await on.owner.req('GET', '/api/collab/ai-usage')).status, 200);
    const notice = await on.member.req('GET', '/api/collab/board-notice');
    const usage = await on.member.req('GET', '/api/collab/ai-usage');
    assert.equal(notice.status, 404);
    assert.equal(notice.status, usage.status);
    assert.deepEqual(notice.body, usage.body);
  } finally { on.close(); }
  const off = await hostFamily();
  try {
    const o = await off.owner.req('GET', '/api/collab/board-notice');
    assert.equal(o.status, 200);
    assert.deepEqual(o.body, { banner: null });
  } finally { off.close(); }
});

// T-151: the same line, derived from the execution lanes when the guard says nothing.
const at = (h, m) => Date.UTC(2026, 10, 25, h - 9, m) / 1000;   // 2026-11-25 h:m JST
const lane = (over = {}) => ({ id: 'L1', state: 'todo', pause: 'manual', resumeAt: null, queueAhead: null, ...over });
const lines = (now, ...tickets) => readBoardNotice({ quotaGuardFile: null }, fakeDb(...tickets), now).banner;

test('lanes: every unfinished lane paused -> one line with the earliest resume time (JST)', () => {
  const now = at(17, 30);
  assert.equal(lines(now, [lane({ resumeAt: '2026-11-25T09:10:00.000Z' }), lane({ id: 'L2', state: 'blocked', resumeAt: '2026-11-25T10:00:00.000Z' })], [lane({ pause: 'quota' })]), '开发已暂停，18:10 恢复');
  assert.equal(lines(now, [lane({ resumeAt: '2026-11-26T23:19:00.000Z' })]), '开发已暂停，11-27 08:19 恢复');
  assert.equal(lines(now, [lane()]), '开发已暂停');
  assert.equal(lines(now, [lane({ resumeAt: '2026-11-25T08:00:00.000Z' })]), '开发已暂停');   // resume time already past: no time
});

test('lanes: anything running, queued or in review, or nothing paused: no line', () => {
  const now = at(17, 30);
  assert.equal(lines(now, [lane(), lane({ id: 'L2', pause: null, state: 'doing' })]), null);
  assert.equal(lines(now, [lane(), lane({ id: 'L2', pause: null, state: 'todo', queueAhead: 0 })]), null);
  assert.equal(lines(now, [lane(), lane({ id: 'L2', pause: null, state: 'review' })]), null);
  assert.equal(lines(now), null);
  assert.equal(lines(now, [lane({ pause: null, state: 'blocked' })]), null);
  assert.equal(lines(now, [lane({ state: 'done' }), lane({ id: 'L2', state: 'dropped' })]), null);
});

test('lanes: lanes that cannot start anyway (really blocked, waiting for a parent) do not stop the line; the quota guard line wins', () => {
  const now = at(17, 30);
  assert.equal(lines(now, [lane(), lane({ id: 'L2', pause: null, state: 'blocked' }), lane({ id: 'L3', pause: null, state: 'todo' })]), '开发已暂停');
  const live = file(state({ checked_at: now }));
  assert.equal(readBoardNotice({ quotaGuardFile: live }, fakeDb([lane()]), now).banner, '额度用完，18:36 恢复');
});

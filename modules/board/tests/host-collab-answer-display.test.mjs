import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { hostFamily } from './fixtures/host.mjs';

const frontend = new URL('../../../frontend/', import.meta.url);
const dict = JSON.parse(readFileSync(new URL('dict/zh.json', frontend), 'utf8'));
const source = readFileSync(new URL('pages/board-home.js', frontend), 'utf8');
const section = (from, to) => source.slice(source.indexOf(`function ${from}(`), source.indexOf(`function ${to}(`));
const { cfCard, cbAnsSaid, cbReply } = runInNewContext(`
  ${section('cfAns', 'cfMsg')}
  ${section('cbAnsSaid', 'cbIHas')}
  ;({ cfCard, cbAnsSaid, cbReply })`, {
  t: (key, args = {}) => (dict[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => args[name]),
  cfMs: Date.parse, cfLink: () => null, cfRcText: () => '', cfStepName: x => x, pjAgo: () => '刚刚',
  cbChoiceDraft: () => ({}), cbIOrph: () => '', cbRevisionLabel: () => '', cbIHas: () => false, cbFiles: () => '',
  imesc: s => s, CBI: {}, IC: {},
});

test('approval with a note displays the final rework verdict, with the original action only in detail', async t => {
  const f = await hostFamily();
  t.after(() => f.close());
  const pm = async (method, path, body) => {
    const r = await f.pm(method, path, { opId: f.op(), ...body });
    assert.ok(r.status < 300, JSON.stringify(r.body));
    return r.body;
  };
  await pm('POST', '/projects', { id: 'sample', name: '测试项目' });
  const { ticket } = await pm('POST', '/tickets', { project: 'sample', title: '确认使用说明' });
  const { card } = await pm('POST', '/cards', { ticket: ticket.id, kind: 'plan', notify: 'silent', todo: '确认使用说明', ifNot: '暂停', try: { none: '不用试' } });
  const text = '可以，补一句使用说明。';
  const attached = await f.owner.req('POST', `/api/collab/cards/${card.id}/reply`, {
    json: { clientId: f.op(), rev: card.rev, ok: true, text },
  });
  assert.equal(attached.status, 200, JSON.stringify(attached.body));
  assert.equal(attached.body.card.hold.decision, 'pass');
  await pm('POST', `/cards/${card.id}/settle`, { ok: false });
  const detail = await f.owner.req('GET', `/api/collab/tickets/${ticket.id}`);
  assert.equal(detail.status, 200);
  const saved = detail.body.cards.find(c => c.id === card.id);
  assert.deepEqual([saved.answer.ok, saved.answer.label, saved.answer.decision, saved.answer.heldText], [false, 'pass', 'rework', text]);
  const view = cfCard(saved);
  assert.equal(cbAnsSaid(view), '处理结果：返工');
  const html = cbReply(view);
  assert.match(html, /class="cbdone fix"/);
  assert.match(html, /<b>处理结果：返工<\/b>/);
  assert.match(html, /<em[^>]*>你当时选择了「通过」<\/em>/);
  assert.ok(html.includes(text));
  // A current final decision must win even if old imported clients disagree on ok.
  const inconsistent = cfCard({ ...saved, answer: { ...saved.answer, ok: true } });
  assert.equal(inconsistent.ans.ok, false);
  assert.equal(cbAnsSaid(inconsistent), '处理结果：返工');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collabCore, seedProject, seedTicket, issueCard } from './fixtures/collab.mjs';
const setup = options => { const core = collabCore(options); seedProject(core); return core; };

const boardCard = (core, card) => core.service.board().cards.find(c => c.id === card.id);

test('T-511/1: no-reply text uses the card default, without a fabricated duration', () => {
  const core = setup();
  try {
    const choice = issueCard(core, seedTicket(core), 'plan', {
      ifNot: '不定就停在项目入口这一处，其余照做，会晚约 0 小时；默认先到对话',
      reply: { mode: 'choice', options: [{ key: 'talk', title: '先到对话', rec: true }, { key: 'board', title: '先到看板' }] },
    });
    assert.deepEqual(boardCard(core, choice).noReply, { action: '先到对话', text: '' });
    for (const [ifNot, expected] of [['停在验收，会晚约 0 小时。', '停在验收。'], ['停在验收，会晚约 2 小时。', '停在验收，会晚约 2 小时。'], ['停在验收', '停在验收']]) {
      const card = issueCard(core, seedTicket(core), 'proto', { ifNot, reply: { mode: 'approve' } });
      assert.deepEqual(boardCard(core, card).noReply, { action: null, text: expected });
    }
  } finally { core.close(); }
});

test('T-511/1: preserve free-text default instructions rather than quoting them as option titles', () => {
  const core = setup();
  try {
    for (const [ifNot, expected] of [
      ['默认按推荐方案继续，不耽误', '默认按推荐方案继续，不耽误'],
      ['默认按「推荐方案」继续，不耽误', '默认按「推荐方案」继续，不耽误'],
      ['默认按推荐方案做', '默认按推荐方案做'],
      ['默认按“推荐方案”做，会晚约 0 小时。', '默认按“推荐方案”做。'],
      ['按推荐方案做', '按推荐方案做'],
      ['不回就按「推荐方案」做', '不回就按「推荐方案」做'],
    ]) {
      const card = issueCard(core, seedTicket(core), 'plan', { ifNot, reply: { mode: 'pass' } });
      const shown = boardCard(core, card);
      assert.deepEqual(shown.noReply, { action: null, text: expected }, ifNot);
      assert.equal(shown.waitsForOwner, false, ifNot);
    }
  } finally { core.close(); }
});

test('T-511/1: only the exact structured option title goes into the default-option template', () => {
  const core = setup();
  try {
    const reply = { mode: 'choice', options: [{ key: 'guided', title: '按导览继续', rec: true }, { key: 'manual', title: '手动操作' }] };
    for (const [ifNot, action, text] of [
      ['默认选按导览继续', '按导览继续', ''],
      ['默认选「按导览继续」', '按导览继续', ''],
      ['默认按「按导览继续」做，不耽误', null, '默认按「按导览继续」做，不耽误'],
      ['默认按手动操作继续', null, '默认按手动操作继续'],
    ]) {
      const card = issueCard(core, seedTicket(core), 'plan', { ifNot, reply });
      const shown = boardCard(core, card);
      assert.deepEqual(shown.noReply, { action, text }, ifNot);
      assert.equal(shown.waitsForOwner, false, ifNot);
    }
  } finally { core.close(); }
});

test('T-511/2: board identifies the version-sheet lead, with no lane-based fallback', () => {
  const root = mkdtempSync(join(tmpdir(), 't511-clerk-'));
  const core = setup({ config: { collab: { clerkRoot: root } } });
  try {
    const ticket = seedTicket(core), other = seedTicket(core);
    issueCard(core, ticket);
    mkdirSync(join(root, 'tools', 'clerk'), { recursive: true });
    mkdirSync(join(root, 'handover', '版本单'), { recursive: true });
    writeFileSync(join(root, 'tools', 'clerk', '工单归属表.json'), JSON.stringify({ [ticket.id]: { 版本单: '测试版.md' } }));
    const sheet = join(root, 'handover', '版本单', '测试版.md');
    writeFileSync(sheet, '# 测试版\n负责人＝vl-2\n');
    const board = core.service.board();
    assert.equal(board.releaseOwners?.[ticket.id], 'vl-2');
    assert.equal(board.releaseOwners?.[other.id], undefined);
    writeFileSync(sheet, '# 测试版\n负责人＝vl-1\n');
    assert.equal(core.service.boardSince({}, board.version).releaseOwners?.[ticket.id], 'vl-1');
  } finally { core.close(); rmSync(root, { recursive: true, force: true }); }
});

test('T-511/3: default-and-continue cards remain openable but do not count as awaiting the owner', () => {
  const core = setup();
  try {
    const optional = issueCard(core, seedTicket(core), 'plan', { ifNot: '默认按推荐方案继续，不耽误', reply: { mode: 'pass' } });
    const more = ['proto', 'canary', 'dev', 'release'].map(kind => {
      // Replay an already issued card without invoking release-publication gates.
      const silent = core.store.silent;
      core.store.silent = true;
      try { return issueCard(core, seedTicket(core), kind, { ifNot: '不回也照做', reply: { mode: 'pass' } }); }
      finally { core.store.silent = silent; }
    });
    const required = issueCard(core, seedTicket(core), 'plan', { ifNot: '不回复就暂停', reply: { mode: 'pass' } });
    const board = core.service.board();
    assert.equal(board.counts.wait, 1);
    assert.equal(board.counts.cards, 1);
    for (const card of [optional, ...more]) {
      const ticket = board.tickets.find(t => t.id === card.ticket);
      assert.notEqual(ticket.column, 'wait');
      assert.deepEqual(ticket.pendingCards, [card.id]);
      assert.equal(board.cards.find(c => c.id === card.id).waitsForOwner, false);
    }
    assert.equal(board.cards.find(c => c.id === required.id).waitsForOwner, true);
  } finally { core.close(); }
});

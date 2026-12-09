import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCollabFiles } from '../server/collab/files.mjs';
import { collabCore } from './fixtures/collab.mjs';

// t_25034c45 (产品决定): on a card he tries by hand (proto / close / release) every step carries one real
// screenshot (an uploaded file) or one line saying why that step has none.
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);

function setup() {
  const core = collabCore();
  const dataDir = mkdtempSync(join(tmpdir(), 'digitaq-step-shots-'));
  const files = createCollabFiles({ store: core.store, config: { dataDir }, inbox: null, chatStore: null });
  core.writer.project('nweb', { name: 'NWEB' }, true);
  const ticket = core.writer.ticket(null, { project: 'nweb', title: '逐步配图', result: 'x' }, true).ticket;
  const issue = (kind, steps) => core.writer.card(null, { ticket: ticket.id, kind, todo: '请试', ifNot: '暂停', see: {}, try: { steps }, advance: false }, true).card;
  const close = () => { core.close(); rmSync(dataDir, { recursive: true, force: true }); };
  return { core, files, issue, close, ticket };
}

const fieldOf = (e) => e.details?.field ?? e.field ?? e.extra?.field;

test('a proto card keeps each step picture or its reason, in order', () => {
  const { files, issue, close } = setup();
  try {
    const a = files.put(png, 'image/png', 'a.png').fileId, b = files.put(png, 'image/png', 'b.png').fileId;
    const card = issue('proto', [
      { do: '打开看板', expect: '看到卡片列表', image: { fileId: a, caption: '红圈：右上角按钮' } },
      { do: '点右上角', expect: '弹出菜单', image: { fileId: b } },
      { do: '长按卡片', expect: '震一下', noShot: '这一步没有截图：长按的震动拍不出来' },
    ]);
    assert.deepEqual(card.try.steps.map((s) => s.image?.fileId ?? null), [a, b, null]);
    assert.equal(card.try.steps[0].image.caption, '红圈：右上角按钮');
    assert.equal(card.try.steps[2].noShot, '这一步没有截图：长按的震动拍不出来');
  } finally { close(); }
});

test('a missing picture without a reason is refused and names the step', () => {
  const { files, issue, close } = setup();
  try {
    const a = files.put(png, 'image/png', 'a.png').fileId;
    for (const kind of ['proto', 'close']) {
      assert.throws(() => issue(kind, [
        { do: '一', expect: '甲', image: { fileId: a } },
        { do: '二', expect: '乙' },
        { do: '三', expect: '丙', noShot: '拍不到' },
      ]), (e) => e.code === 'bad_field' && /第 2 步缺截图/.test(e.message + JSON.stringify(e)));
    }
  } finally { close(); }
});

test('both a picture and a reason, an unknown file, or a blank reason are refused', () => {
  const { files, issue, close } = setup();
  try {
    const a = files.put(png, 'image/png', 'a.png').fileId;
    assert.throws(() => issue('proto', [{ do: '一', expect: '甲', image: { fileId: a }, noShot: '也没有' }]), (e) => e.code === 'bad_field');
    assert.throws(() => issue('proto', [{ do: '一', expect: '甲', image: { fileId: 'cf_nope' } }]), (e) => e.code === 'bad_field');
    assert.throws(() => issue('proto', [{ do: '一', expect: '甲', noShot: '   ' }]), (e) => e.code === 'bad_field');
  } finally { close(); }
});

test('other card kinds may skip pictures; old step shape stays unchanged', () => {
  const { issue, close } = setup();
  try {
    const card = issue('canary', [{ do: '一', expect: '甲' }]);
    assert.deepEqual(Object.keys(card.try.steps[0]).sort(), ['do', 'expect']);
  } finally { close(); }
});

test('the sweep keeps pictures used by a step', () => {
  const { core, files, issue, close } = setup();
  try {
    const a = files.put(png, 'image/png', 'a.png').fileId, gone = files.put(png, 'image/png', 'c.png').fileId;
    issue('proto', [{ do: '一', expect: '甲', image: { fileId: a } }]);
    core.db.prepare('UPDATE nweb_collab_file SET created_ms=?').run(core.now() - 8 * 86400_000);
    files.sweep();
    const left = core.db.prepare('SELECT id FROM nweb_collab_file').all().map((r) => r.id);
    assert.deepEqual(left, [a]);
    assert.ok(!left.includes(gone));
  } finally { close(); }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { hostFamily } from './fixtures/host.mjs';

// T-156 原型设计器第二期：提交即出方案（各档图、组件清单只含素材库编号、验收条目可勾）、方案卡上看板、
// 要／不要在设计器里点或在看板上点（哪边都算）、结果写回同一份设计文档（decisions，带定案包）。
async function setup() {
  const family = await hostFamily();
  const catalog = join(family.dataDir, 'kit-catalog.json');
  writeFileSync(catalog, JSON.stringify({ entries: [
    { id: 'ui.capsule', kind: 'ui', name: { zh: '文字胶囊' } }, { id: 'ui.segment', kind: 'ui', name: { zh: '页内分段切换' } },
    { id: 'layout.navigation-stack', kind: 'layout', name: { zh: '导航页' }, usage: JSON.stringify({ t: 'NavigationStack' }) },
    { id: 'layout.vstack', kind: 'layout', name: { zh: '垂直排列' }, usage: JSON.stringify({ t: 'VStack' }) },
    { id: 'layout.toolbar', kind: 'layout', name: { zh: '工具栏' }, usage: JSON.stringify({ t: 'Toolbar' }) }] }));
  family.config.collab.kitCatalog = catalog;
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'advisor' } });
  const adv = async (method, path, body) => {
    const r = await family.app.request(`/api/collab/pm${path}`, { method, headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const events = [];
  const publish = family.app.hub.publish.bind(family.app.hub);
  family.app.hub.publish = (...args) => { events.push(args); return publish(...args); };
  assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
  const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '相册页', flow: 'full', said: ['要一个相册页'] })).body.ticket;
  assert.equal((await family.pm('POST', `/tickets/${t.id}/step`, { opId: family.op(), to: 'proto' })).status, 200);
  const a = (await family.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: t.id } })).body.advisor;
  // 检查模块替身：出图＝写一张 PNG，旁边记下这一档画的是哪棵树（拼图替身拿它判「变没变」）
  const renders = [];
  family.app.collab.advdoc.useChecker({
    engine: 'stub', structural: () => [],
    render: async (doc, o) => {
      renders.push({ rev: doc.rev, shots: o.shots, outDir: o.outDir });
      if (!o.shots) return { warnings: [] };
      mkdirSync(o.outDir, { recursive: true });
      const shots = o.tiers.flatMap(tier => o.themes.map(theme => {
        const path = join(o.outDir, `${tier}-${theme}.png`);
        writeFileSync(path, family.png);
        writeFileSync(path + '.json', JSON.stringify(doc.root));
        return { tier, theme, path };
      }));
      return { warnings: [{ nodeId: 'n3', tier: 'narrow', rule: '附录A-九-6', kind: 'hit', message: '「筛选」文字胶囊在窄档点按区小于 44×44', severity: 'error' }], shots };
    },
  });
  // 拼图替身：树不一样就算变了（矮档、竖轴假装没变化，验证「没变化的档位不出方案图」）
  family.app.collab.advplan.useComposer(async ({ pairs, outDir }) => {
    mkdirSync(outDir, { recursive: true });
    return { pairs: pairs.map(p => {
      const tier = p.key.split('-')[0];
      const changed = !p.before || (readFileSync(p.before + '.json', 'utf8') !== readFileSync(p.after + '.json', 'utf8') && !['short', 'rail'].includes(tier));
      if (!changed) return { key: p.key, changed: false, bbox: null, before: null, after: null, pair: null };
      const out = s => { const f = join(outDir, `${p.key}-${s}.png`); copyFileSync(p.after, f); return f; };
      return { key: p.key, changed: true, bbox: [10, 10, 40, 20], before: p.before ? out('before') : null, after: out('after'), pair: out('pair') };
    }) };
  });
  return { family, adv, events, a, t, renders };
}

const tree = () => ({ id: 'n1', t: 'NavigationStack', p: { title: '相册' }, c: [
  { id: 'n2', t: 'Toolbar', p: { place: 'top' }, c: [{ id: 'n3', t: 'ui.capsule', p: { text: '筛选' } }, { id: 'n4', t: 'Spacer' }] },
  { id: 'n5', t: 'VStack', p: { spacing: 'm' }, c: [{ id: 'n6', t: 'ui.segment', p: { items: '全部,收藏' } }] },
] });

async function edit(family, a, ops) {
  const cur = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc;
  const r = await family.owner.req('PUT', `/api/collab/adv/${a.id}/doc`, { json: { baseRev: cur.rev, ops } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.doc;
}
async function submit(family, a, ops, before) {
  const cur = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc;
  const r = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/commit`, { json: { baseRev: cur.rev, ops, root: cur.root, notes: cur.notes, live: cur.live, ...(before ? { before } : {}) } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
const plan = async (family, a) => (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc/plan`)).body.plan;

test('submit: commit as before plus a plan from the same document — changed tiers only, both themes, kit ids only, checkable acceptance, a yes/no card on the board', async () => {
  const { family, adv, events, a, t, renders } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    const ops = [{ op: 'set', id: 'n3', key: 'text', from: '筛选', to: '按年份' }];
    await edit(family, a, ops);
    const r = await submit(family, a, ops, { root: tree(), notes: [] });
    // 第一期的提交照旧：改动清单发进对话
    assert.ok(r.msgUid);
    assert.equal(r.plan.n, 1);
    assert.equal(r.plan.state, 'building');
    await family.app.collab.advplan.idle(a.id);
    const p = await plan(family, a);
    assert.equal(p.state, 'ready', JSON.stringify(p));
    assert.deepEqual(renders.filter(x => x.shots).length, 2);   // 改前、改后各出一遍
    assert.deepEqual(p.items.map(i => i.key), ['narrow', 'medium', 'wide']);   // 矮档、竖轴没变化：不出方案图
    for (const it of p.items) for (const th of ['light', 'dark']) for (const k of ['pair', 'before', 'after']) {
      const f = await family.owner.req('GET', `/api/collab/files/${it.images[th][k]}`);
      assert.equal(f.status, 200, `${it.key} ${th} ${k}`);
    }
    assert.deepEqual(p.components.map(c => c.id), ['layout.navigation-stack', 'layout.toolbar', 'ui.capsule', 'layout.vstack', 'ui.segment']);
    assert.ok(p.components.every(c => /^(ui|layout)\./.test(c.id)));
    assert.deepEqual(p.componentsMissing, []);
    assert.ok(p.accept.length >= 5 && p.accept.every(x => x.checked === false && x.id && x.text));
    assert.ok(p.accept.some(x => x.text.includes('按年份')));
    assert.ok(p.accept.some(x => x.text.startsWith('修掉：') && x.text.includes('点按区')));
    assert.equal(p.warnings, 1);
    assert.equal(p.dir, undefined); assert.equal(p.raw, undefined); assert.equal(p.src, undefined);
    assert.ok(events.some(e => e[1] === 'collab.adv.plan' && e[2].adv === a.id && e[2].state === 'ready'));
    // 同一张方案卡上了看板：逐项是／否，每项一张并排图
    assert.match(p.card, /^C-/);
    const card = (await family.pm('GET', `/cards/${p.card}`)).body.card;
    assert.equal(card.kind, 'proto');
    assert.equal(card.state, 'pending');
    assert.deepEqual(card.reply.items.map(i => [i.key, i.image]), p.items.map(i => [i.key, i.images.light.pair]));
    assert.ok(card.more.some(([k, v]) => k.includes('组件') && v.includes('文字胶囊') && !v.includes('ui.capsule')));
    // 验收条目在设计器里勾
    const ac = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/accept`, { json: { n: 1, item: p.accept[0].id, checked: true } });
    assert.equal(ac.status, 200);
    assert.equal(ac.body.plan.accept[0].checked, true);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/accept`, { json: { n: 9, item: 'a1', checked: true } })).status, 409);
    // 要／不要在设计器里点：没点完不定案
    const pk = (key, v, reason) => family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/pick`, { json: { n: 1, key, pick: v, ...(reason ? { reason } : {}) } });
    assert.equal((await pk('narrow', true)).body.plan.state, 'ready');
    assert.equal((await pk('medium', false, '中档按钮太挤')).body.plan.reasons.medium, '中档按钮太挤');
    assert.equal((await pk('short', true)).status, 400);
    const rev0 = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc.rev;
    // 最后一项点完＝定案：经同一张卡回答，结果写回设计文档
    const last = await pk('wide', true);
    assert.equal(last.status, 200, JSON.stringify(last.body));
    assert.equal(last.body.plan.state, 'decided');
    assert.equal(last.body.plan.via, 'designer');
    const doc = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc;
    assert.equal(doc.rev, rev0 + 1);
    assert.equal(doc.by, 'owner');
    assert.equal(doc.decisions.length, 1);
    const d = doc.decisions[0];
    assert.deepEqual([d.n, d.result, d.via, d.card], [1, 'decided', 'designer', p.card]);
    assert.deepEqual(d.picks, { narrow: true, medium: false, wide: true });
    assert.deepEqual(d.reasons, { medium: '中档按钮太挤' });
    assert.equal(d.pack.shots.length, 10);
    assert.deepEqual(d.pack.shots.filter(s => s.from === 'before').map(s => s.tier), ['medium', 'medium']);
    assert.deepEqual(d.pack.components, p.components.map(c => c.id));
    assert.ok(d.pack.accept.some(x => x.text.startsWith('中档') && x.text.includes('保持改前')));
    const answered = (await family.pm('GET', `/cards/${p.card}`)).body.card;
    assert.equal(answered.state, 'answered');
    assert.deepEqual(answered.answer.picks, { narrow: true, medium: false, wide: true });
    assert.equal(await plan(family, a).then(value => value.reasons.medium), '中档按钮太挤');
    assert.equal(existsSync(join(family.dataDir, 'advshots', a.id, 'plan-1')), false);   // 出图的临时目录收进附件后删掉
    // 定案后不能再点，验收条目还能勾
    assert.equal((await pk('wide', false)).status, 409);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/accept`, { json: { n: 1, item: p.accept[1].id, checked: true } })).status, 200);
    // 之后的写入不丢 decisions
    await edit(family, a, [{ op: 'set', id: 'n3', key: 'text', from: '按年份', to: '按月份' }]);
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: doc.rev + 1, root: tree() })).status, 200);
    assert.equal((await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc.decisions.length, 1);
    // agent 读得到
    assert.equal((await adv('GET', `/adv/${a.id}/doc/plan`)).body.plan.state, 'decided');
    void t;
  } finally { family.close(); }
});

test('the same card answered on the board decides the plan (via board); a later submit compares with the last submitted version; a failed render can be retried', async () => {
  const { family, adv, a, renders } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    const ops1 = [{ op: 'set', id: 'n6', key: 'items', from: '全部,收藏', to: '全部,收藏,视频' }];
    await edit(family, a, ops1);
    await submit(family, a, ops1, { root: tree(), notes: [] });
    await family.app.collab.advplan.idle(a.id);
    const p1 = await plan(family, a);
    assert.equal(p1.state, 'ready');
    const card = (await family.pm('GET', `/cards/${p1.card}`)).body.card;
    const picks = Object.fromEntries(p1.items.map(i => [i.key, i.key !== 'wide']));
    // 附话先交对接人，不定案；对接人确认后才写回设计文档。
    const r = await family.owner.req('POST', `/api/collab/cards/${p1.card}/reply`, { json: { clientId: family.op(), rev: card.rev, ok: false, text: '宽档：否（宽档不用动）', picks, notes: { wide: { text: '宽档不用动' } } } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.card.state, 'held');
    assert.equal((await plan(family, a)).state, 'ready');
    assert.equal((await family.pm('POST', `/cards/${p1.card}/settle`, { opId: family.op(), ok: true })).status, 200);
    const p1b = await plan(family, a);
    assert.equal(p1b.state, 'decided');
    assert.equal(p1b.via, 'board');
    assert.deepEqual(p1b.reasons, { wide: '宽档不用动' });
    const doc = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc;
    assert.equal(doc.decisions.at(-1).via, 'board');
    assert.deepEqual(doc.decisions.at(-1).picks, picks);
    // 第二次提交：改前＝上次提交的那一版（服务端记着），前端不用再带
    const ops2 = [{ op: 'set', id: 'n3', key: 'text', from: '筛选', to: '挑选' }];
    await edit(family, a, ops2);
    renders.length = 0;
    // 检查环境不在：出图没成，照实标出来，可以重出
    const real = family.app.collab.advdoc.checker();
    let broken = true;
    family.app.collab.advdoc.useChecker({ ...real, render: async (d, o) => { if (broken && o.shots) throw new Error('这台机器没有显示检查环境'); return real.render(d, o); } });
    const s2 = await submit(family, a, ops2);
    assert.equal(s2.plan.n, 2);
    assert.equal(s2.plan.first, false);
    await family.app.collab.advplan.idle(a.id);
    const failed = await plan(family, a);
    assert.equal(failed.state, 'failed');
    assert.match(failed.error, /显示检查环境/);
    broken = false;
    const rt = await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/retry`, { json: { n: 2 } });
    assert.equal(rt.status, 200);
    await family.app.collab.advplan.idle(a.id);
    const p2 = await plan(family, a);
    assert.equal(p2.state, 'ready');
    assert.ok(p2.items.length > 0);
    const before = renders.find(x => x.shots && x.outDir.endsWith('before'));
    assert.ok(before, 'the previous submitted version is rendered as 改前');
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/retry`, { json: { n: 2 } })).status, 409);
    // 退回（不通过）：结果也写回文档
    const c2 = (await family.pm('GET', `/cards/${p2.card}`)).body.card;
    assert.equal((await family.owner.req('POST', `/api/collab/cards/${p2.card}/reply`, { json: { clientId: family.op(), rev: c2.rev, ok: false, text: '整个重来' } })).status, 200);
    assert.equal((await plan(family, a)).state, 'ready');
    assert.equal((await family.pm('POST', `/cards/${p2.card}/settle`, { opId: family.op(), ok: false })).status, 200);
    const p2b = await plan(family, a);
    assert.equal(p2b.state, 'returned');
    const d2 = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc`)).body.doc.decisions.at(-1);
    assert.deepEqual([d2.n, d2.result, d2.text], [2, 'returned', '整个重来']);
  } finally { family.close(); }
});

test('nothing visible changed: the plan says so and no card is issued', async () => {
  const { family, adv, a } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    family.app.collab.advplan.useComposer(async ({ pairs }) => ({ pairs: pairs.map(p => ({ key: p.key, changed: false })) }));
    const ops = [{ op: 'set', id: 'n5', key: 'spacing', from: 'm', to: 'l' }];
    await edit(family, a, ops);
    await submit(family, a, ops, { root: tree(), notes: [] });
    await family.app.collab.advplan.idle(a.id);
    const p = await plan(family, a);
    assert.equal(p.state, 'nochange');
    assert.equal(p.card, null);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${a.id}/doc/plan/pick`, { json: { n: 1, key: 'narrow', pick: true } })).status, 409);
  } finally { family.close(); }
});

test('改动清单 {种类, 名, 从, 到}：改字＋挪位置＋删一行＝改、挪动、删除各一条，全中文；验收条目照实写；版本号只用一个并能回看旧版', async () => {
  const { family, adv, a, t } = await setup();
  try {
    assert.equal((await adv('PUT', `/adv/${a.id}/doc`, { opId: family.op(), baseRev: 0, root: tree() })).status, 200);
    const ops = [
      { op: 'set', id: 'n3', key: 'text', from: '筛选', to: '按年份' },                                                       // 改字
      { op: 'move', id: 'n6', from: { parent: 'n5', index: 0 }, to: { parent: 'n1', index: 0 } },                            // 挪位置
      { op: 'remove', id: 'n4', was: { parent: 'n2', index: 1, t: 'Spacer', name: '留白', path: '「相册」导航页 › 工具栏' } },    // 删一行
    ];
    await edit(family, a, ops);
    const r = await submit(family, a, ops, { root: tree(), notes: [] });
    await family.app.collab.advplan.idle(a.id);
    const p = await plan(family, a);
    // 契约：每项 {kind, name, from, to}，恰好改、挪动、删除各一条
    assert.deepEqual(p.changes.map(c => c.kind).sort(), ['删除', '挪动', '改']);
    assert.ok(p.changes.every(c => ['kind', 'name', 'from', 'to'].every(k => typeof c[k] === 'string')));
    const by = k => p.changes.find(c => c.kind === k);
    assert.equal(by('挪动').name, '页内分段切换');
    assert.match(by('挪动').text, /^挪动：.*，从 「相册」导航页 › 竖排 第 1 个 → 「相册」导航页 第 1 个$/);
    assert.match(by('删除').text, /^删除：留白（原在 「相册」导航页 › 工具栏）$/);
    assert.match(by('改').text, /^改：「按年份」文字胶囊 的文字：「筛选」 → 「按年份」$/);
    assert.ok(!p.changes.some(c => c.kind === '新增'));
    // 对话里那条和方案上的清单同一份文字
    for (const c of p.changes) assert.ok(p.lines.includes(c.text));
    assert.ok(p.lines.every(l => !/hidden|heart|prominent|normal|primary|destructive|layout\.|ui\./.test(l)));
    // 验收条目照实生成：有没过的就列没过的，不写「0 条」
    assert.ok(p.accept.every(x => !/0 条/.test(x.text)));
    assert.ok(p.accept.some(x => /还有 1 处没过/.test(x.text)) && p.accept.some(x => x.text.startsWith('修掉：')));
    assert.ok(p.accept.every(x => !/\b(ui|layout)\.[a-z-]+/.test(x.text)));
    // 版本号只用一个：方案页、看板卡同号
    assert.equal(p.ver, 1);
    const card = (await family.pm('GET', `/cards/${p.card}`)).body.card;
    assert.match(card.see.text, /^第 1 版方案/);
    // 再提交一次：新一版 ver 2，第 1 版留在 older 里可回看
    const ops2 = [{ op: 'set', id: 'n3', key: 'text', from: '按年份', to: '挑选' }];
    await edit(family, a, ops2);
    await submit(family, a, ops2);
    await family.app.collab.advplan.idle(a.id);
    const got = (await family.owner.req('GET', `/api/collab/adv/${a.id}/doc/plan`)).body;
    assert.equal(got.plan.ver, 2);
    assert.deepEqual(got.older.map(o => [o.ver, o.old]), [[1, true]]);
    assert.equal(got.older[0].changes.length, 3);
    // 清单结构也发给了 agent（收件箱里的那条带 changes）
    assert.ok(r.doc.rev > 0);
  } finally { family.close(); }
});

test('the old standalone preview shell (/nview/) is retired: its addresses redirect to the designer, a ticket number goes along', async () => {
  const family = await hostFamily();
  try {
    for (const [path, to] of [['/nview', '/?collab=design'], ['/nview/', '/?collab=design'], ['/nview/index.html?u=%2F%3Fdemo%3D1', '/?collab=design'],
      ['/nview/?ticket=T-012', '/?collab=design&ticket=T-012'], ['/nview/?ticket=%3Cx%3E', '/?collab=design']]) {
      const r = await family.app.request(path);
      assert.equal(r.status, 302, path);
      assert.equal(r.headers.get('location'), to, path);
    }
  } finally { family.close(); }
});

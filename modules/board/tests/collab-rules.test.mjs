import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostFamily } from './fixtures/host.mjs';

const LOG = `# 变更记录

| 日期 | 改了什么 | 要解决的问题 | 预期变化 | 复查日 | 状态 |
| --- | --- | --- | --- | --- | --- |
| 2026-11-20 | 《改制度》加第 3 条 | a | b | c | 保留 |
| 11-23 | 「改制度」改第 5 条 | a | b | c | 保留 |
| 2026-11-24 | 《开发》另一条 | a | b | c | 保留 |
| 2026-11-01 | 《改制度》1 | a | b | c | 保留 |
| 2026-11-02 | 《改制度》2 | a | b | c | 保留 |
| 2026-11-03 | 《改制度》3 | a | b | c | 保留 |
| 2026-11-04 | 《改制度》4 | a | b | c | 保留 |
`;

function rulesDir() {
  const dir = mkdtempSync(join(tmpdir(), 'rules-'));
  writeFileSync(join(dir, '00-总纲.md'), '# 总纲\n\n正文 **粗**\n');
  writeFileSync(join(dir, '改制度.md'), '# 改制度\n');
  writeFileSync(join(dir, '开发.md'), '# 开发\n');
  writeFileSync(join(dir, '变更记录.md'), LOG);
  writeFileSync(join(dir, 'notes.txt'), 'not markdown');
  mkdirSync(join(dir, '历史'));
  writeFileSync(join(dir, '历史', 'old.md'), 'old');
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  writeFileSync(join(outside, 'secret.md'), 'secret');
  symlinkSync(join(outside, 'secret.md'), join(dir, 'link.md'));
  return { dir, outside };
}

test('rules: list and read the real files, login required, bad names refused', async () => {
  const { dir, outside } = rulesDir();
  const family = await hostFamily();
  try {
    family.config.collab.rulesDir = dir;
    const anon = (await import('./fixtures/host.mjs')).browser(() => family.app);
    assert.equal((await anon.req('GET', '/api/collab/rules')).status, 401);
    assert.equal((await anon.req('GET', '/api/collab/rules/00-%E6%80%BB%E7%BA%B2.md')).status, 401);

    const list = await family.owner.req('GET', '/api/collab/rules');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.items.map((x) => x.file), ['00-总纲.md', '变更记录.md', '改制度.md', '开发.md']);
    assert.equal(list.body.items[0].file, '00-总纲.md');
    assert.ok(!list.body.items.some((x) => x.file === 'notes.txt' || x.file.includes('old')));
    assert.match(list.body.items[0].mtime, /^\d{4}-\d\d-\d\dT/);

    const one = await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('00-总纲.md')}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.text, '# 总纲\n\n正文 **粗**\n');

    // a file changed on disk shows on the next request
    writeFileSync(join(dir, '开发.md'), '# 开发\n新\n');
    assert.equal((await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('开发.md')}`)).body.text, '# 开发\n新\n');

    for (const bad of ['..%2F..%2Fetc%2Fpasswd.md', '%2Fetc%2Fpasswd.md', '..', '..%2F00-%E6%80%BB%E7%BA%B2.md', 'notes.txt', '%E5%8E%86%E5%8F%B2%2Fold.md', '.hidden.md', '..%5C..%5Cx.md', 'a%00.md']) {
      const r = await family.owner.req('GET', `/api/collab/rules/${bad}`);
      assert.ok([400, 404].includes(r.status), `${bad} -> ${r.status}`);
      assert.equal(r.body?.text, undefined, bad);
    }
    assert.equal((await family.owner.req('GET', '/api/collab/rules/missing.md')).status, 404);
    // a link pointing out of the directory is refused
    assert.equal((await family.owner.req('GET', '/api/collab/rules/link.md')).status, 404);
    // read-only: no write verbs
    assert.ok((await family.owner.req('POST', '/api/collab/rules/开发.md', { json: {} })).status >= 400);
    // not owner / collab user: no access
    assert.equal((await family.member.req('GET', '/api/collab/rules')).status, 404);
  } finally {
    family.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('rules: recent changes = rows naming this page, newest first, at most 5', async () => {
  const { dir, outside } = rulesDir();
  const family = await hostFamily();
  try {
    family.config.collab.rulesDir = dir;
    const r = await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('改制度.md')}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.recent.length, 5);
    assert.deepEqual(r.body.recent.map((x) => x.date), ['2026-11-23', '2026-11-20', '2026-11-04', '2026-11-03', '2026-11-02']);
    assert.match(r.body.recent[0].what, /第 5 条/);
    const dev = await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('开发.md')}`);
    assert.equal(dev.body.recent.length, 1);
    assert.equal((await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('00-总纲.md')}`)).body.recent.length, 0);
  } finally {
    family.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('rules: directory not configured or missing -> 404', async () => {
  const family = await hostFamily();
  try {
    assert.equal((await family.owner.req('GET', '/api/collab/rules')).status, 404);
    family.config.collab.rulesDir = '/nonexistent/rules-dir';
    assert.equal((await family.owner.req('GET', '/api/collab/rules')).status, 404);
  } finally {
    family.close();
  }
});

test('rules: index exact Kit references and expose the canonical spec without replacing the stub', async () => {
  const root = mkdtempSync(join(tmpdir(), 'rules-kit-'));
  const dir = join(root, 'rules');
  const file = '设计规范.md';
  const canonical = join(root, 'digitaq-kit', 'design');
  const stub = '# 设计规范\n`digitaq-kit/design/设计规范.md`\n';
  mkdirSync(dir);
  mkdirSync(canonical, { recursive: true });
  writeFileSync(join(dir, file), stub);
  writeFileSync(join(dir, '设计.md'), '`token.glass` twice token.glass. Not other.token.glass or token.glass.extra.');
  writeFileSync(join(canonical, file), 'See `ui.sheet` and `mod.native-bridge`.');
  const family = await hostFamily();
  try {
    family.config.collab.rulesDir = dir;
    const path = `/api/collab/rules/${encodeURIComponent(file)}`;
    const index = async () => Object.fromEntries((await family.owner.req('GET', '/api/collab/rules')).body.items.map(r => [r.file, r.kit]));
    assert.deepEqual(await index(), { '设计.md': ['token.glass', 'token.glass.extra'], [file]: ['ui.sheet', 'mod.native-bridge'] });
    const doc = (await family.owner.req('GET', path)).body;
    assert.equal(doc.text, stub);
    assert.equal(doc.design.text, 'See `ui.sheet` and `mod.native-bridge`.');
    assert.equal((await family.member.req('GET', path)).status, 404);
    writeFileSync(join(canonical, file), '`token.glass`');
    assert.deepEqual((await index())[file], ['token.glass']);
    rmSync(join(canonical, file));
    symlinkSync(join(dir, '设计.md'), join(canonical, file));
    assert.equal((await family.owner.req('GET', path)).body.design, null);
  } finally {
    family.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('rules: two layers - guide info in list and read, guide text, pictures, stale mark', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-guide-'));
  const outside = mkdtempSync(join(tmpdir(), 'outside-'));
  const when = (iso) => new Date(iso);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4"/></svg>';
  mkdirSync(join(dir, '图解', 'assets', '有图解'), { recursive: true });
  writeFileSync(join(dir, '有图解.md'), '# 有图解\n原文\n');
  writeFileSync(join(dir, '无图解.md'), '# 无图解\n');
  writeFileSync(join(dir, '图解', '有图解.md'), '# 图解\n![x](assets/有图解/a.svg)\n');
  writeFileSync(join(dir, '图解', 'assets', '有图解', 'a.svg'), svg);
  writeFileSync(join(dir, '图解', 'assets', '有图解', 'b.png'), Buffer.from([137, 80, 78, 71]));
  writeFileSync(join(dir, '图解', 'assets', '有图解', 'c.txt'), 'text');
  writeFileSync(join(dir, '图解', 'assets', '有图解', 'd.html'), '<script>1</script>');
  writeFileSync(join(outside, 'x.png'), 'secret');
  symlinkSync(join(outside, 'x.png'), join(dir, '图解', 'assets', '有图解', 'link.png'));
  symlinkSync(outside, join(dir, '图解', 'assets', 'dirlink'));
  writeFileSync(join(outside, '偷.md'), 'secret');
  symlinkSync(join(outside, '偷.md'), join(dir, '图解', '偷.md'));
  writeFileSync(join(dir, '偷.md'), '# 偷\n');
  const family = await hostFamily();
  try {
    family.config.collab.rulesDir = dir;
    const anon = (await import('./fixtures/host.mjs')).browser(() => family.app);
    const A = '/api/collab/rules-guide-assets/';
    const G = (f) => `/api/collab/rules/${encodeURIComponent(f)}/guide`;
    // login required, like the other rules routes
    assert.equal((await anon.req('GET', G('有图解.md'))).status, 401);
    assert.equal((await anon.req('GET', `${A}${encodeURIComponent('有图解')}/a.svg`)).status, 401);
    assert.equal((await family.member.req('GET', G('有图解.md'))).status, 404);

    // guide is fresher than the source: not stale
    utimesSync(join(dir, '有图解.md'), when('2026-12-01T00:00:00Z'), when('2026-12-01T00:00:00Z'));
    utimesSync(join(dir, '图解', '有图解.md'), when('2026-12-02T00:00:00Z'), when('2026-12-02T00:00:00Z'));
    const list = (await family.owner.req('GET', '/api/collab/rules')).body.items;
    const by = Object.fromEntries(list.map((x) => [x.file, x]));
    assert.deepEqual(by['有图解.md'].guide, { has: true, mtime: '2026-12-02T00:00:00.000Z', stale: false });
    assert.deepEqual(by['无图解.md'].guide, { has: false });
    assert.deepEqual(by['偷.md'].guide, { has: false }, 'a guide that is a link out of the directory counts as none');
    assert.ok(!list.some((x) => x.file.startsWith('图解')), 'the guide directory is not a rule');
    const one = (await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('有图解.md')}`)).body;
    assert.equal(one.text, '# 有图解\n原文\n');
    assert.equal(one.guide.stale, false);
    assert.equal((await family.owner.req('GET', `/api/collab/rules/${encodeURIComponent('无图解.md')}`)).body.guide.has, false);

    const g = await family.owner.req('GET', G('有图解.md'));
    assert.equal(g.status, 200);
    assert.equal(g.body.text, '# 图解\n![x](assets/有图解/a.svg)\n');
    assert.equal(g.body.stale, false);
    assert.equal((await family.owner.req('GET', G('无图解.md'))).status, 404);
    assert.equal((await family.owner.req('GET', G('偷.md'))).status, 404);
    assert.equal((await family.owner.req('GET', G('..%2Fx.md'))).status >= 400, true);
    assert.equal((await family.owner.req('GET', G('missing.md'))).status, 404);

    // source edited after the guide: stale
    utimesSync(join(dir, '有图解.md'), when('2026-12-03T00:00:00Z'), when('2026-12-03T00:00:00Z'));
    assert.equal((await family.owner.req('GET', G('有图解.md'))).body.stale, true);
    assert.equal((await family.owner.req('GET', '/api/collab/rules')).body.items.find((x) => x.file === '有图解.md').guide.stale, true);

    // pictures: svg carries the sandbox headers, png is a plain image
    const a = await family.owner.req('GET', `${A}${encodeURIComponent('有图解')}/a.svg`);
    assert.equal(a.status, 200);
    assert.equal(a.headers.get('content-type'), 'image/svg+xml');
    assert.equal(a.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(a.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'");
    assert.equal(a.bytes.toString(), svg);
    const b = await family.owner.req('GET', `${A}${encodeURIComponent('有图解')}/b.png`);
    assert.equal(b.status, 200);
    assert.equal(b.headers.get('content-type'), 'image/png');
    assert.equal(b.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(b.headers.get('content-security-policy'), null);

    // not on the whitelist, missing, traversal, links out of the directory
    const name = encodeURIComponent('有图解');
    for (const bad of [`${name}/c.txt`, `${name}/d.html`, `${name}/missing.png`, `${name}/..%2F..%2F有图解.md`, `..%2F..%2F有图解.md`, `${name}/..%2F..%2F..%2F有图解.png`,
      `%2Fetc%2Fpasswd.png`, `${name}/link.png`, `dirlink/x.png`, `${name}%2F..%2F..%2Fx.png`, `${name}/.hidden.png`, `${name}/a%00.png`, `${name}/a.svg%00.png`, `${name}`, '', `${name}/..\\a.png`]) {
      const r = await family.owner.req('GET', `${A}${bad}`);
      assert.ok(r.status === 400 || r.status === 404, `${bad} -> ${r.status}`);
      assert.ok(!r.headers.get('content-type')?.startsWith('image/'), bad);
    }
    // read only
    assert.ok((await family.owner.req('POST', G('有图解.md'), { json: {} })).status >= 400);
  } finally {
    family.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

// T-313: the board's combined quota ring and 各账户 count what can be used NOW, by the dispatch gate's rule
// (产品决定): a spent weekly window, or a full 5h window even with week left, makes that account 0.
// With the pool empty the ring used to show about 10% (weekly-only average). Rows come from the real snapshot reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { readAiUsage } from '../../modules/board/server/collab/ai-usage.mjs';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../frontend/test/tpl-source.cjs');

const source = __tplSource();
const zh = JSON.parse(readFileSync(new URL('../../frontend/dict/zh.json', import.meta.url), 'utf8'));
const fn = name => {
  const m = source.match(new RegExp(`^function ${name}\\([^\\n]*(?:\\n[ \\t]+[^\\n]*)*(?:\\n})?`, 'm'));
  assert.ok(m, name);
  return m[0];
};
const NAMES = ['aiuWins', 'aiuWeek', 'aiu5hFull', 'aiuLeft', 'aiuShort', 'aiuStop', 'aiuNow', 'aiuBack', 'aiuAllOut', 'aiuHM', 'aiuOutText', 'aiuAvg', 'aiuItem', 'aiuDraw', 'meEll', 'aiuNm', 'aiuAcc'];

function page(rows) {
  const btn = { attrs: {}, dataset: {}, innerHTML: '', classList: { toggle() {} }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; delete this.title; } };
  const t = (k, p = {}) => { assert.ok(k in zh, 'missing key ' + k); return zh[k].replace(/\{(\w+)\}/g, (_, n) => p[n]); };
  const ctx = vm.createContext({ AIU: { rows }, $: id => (id === 'aiuRings' ? btn : null), t, imesc: s => String(s), IC: { spark: '*' }, AIUI: { claude: 'c', gpt: 'g' }, cbPuSnap: () => null, Date, Math, JSON });
  vm.runInContext(NAMES.map(fn).join('\n'), ctx);
  return { ctx, btn };
}

const H = 3600, now = () => Math.floor(Date.now() / 1000);
// Expected comeback text, by the page's rule: HH:MM when it is today in Tokyo, MM/DD HH:MM when it falls on another day
// (now+2h crosses midnight from 22:00 Tokyo; t_17bf8ac0 — the test used to fail every night 22:00–24:00).
const tokyo = s => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  .formatToParts(new Date(s * 1000)).map(p => [p.type, p.value]));
const hm = s => {
  const a = tokyo(s), b = tokyo(now());
  const t = `${a.hour}:${a.minute}`;
  return a.year === b.year && a.month === b.month && a.day === b.day ? t : `${a.month}/${a.day} ${t}`;
};
function snap({ h5, wk4 }) {
  const n = now();
  const cw = (used, reset) => ({ key: 'weekly', seconds: 604800, used, reset_at: reset });
  return {
    updated_at: n - 30,
    accounts: [{ id: 'g1', username: 'plan@example.test', windows: [{ seconds: 604800, used: 100, reset_at: n + 100 * H }], reset_credits: { available_count: 0 }, auto_reset: 'disabled' }],
    claude: { attempted_at: n - 30, accounts: [
      { id: 'c1', name: 'Ultra ③', fetched_at: n - 30, windows: [{ key: '5h', seconds: 18000, used: 0, reset_at: null }, cw(100, n + 40 * H)] },
      { id: 'c2', name: 'Ultra ②', fetched_at: n - 30, windows: [{ key: '5h', seconds: 18000, used: 0, reset_at: null }, cw(100, n + 130 * H)] },
      { id: 'c3', name: 'Gmail Ultra', fetched_at: n - 30, windows: [cw(100, n + 30 * H)] },
      { id: 'c4', name: '账户 4', fetched_at: n - 30, windows: [{ key: '5h', seconds: 18000, used: h5, reset_at: n + 2 * H }, cw(wk4, n + 5 * H)] },
    ] },
  };
}
function rows(data) {
  const path = join(mkdtempSync(join(tmpdir(), 'aiu-now-')), 'codex-pool-data.php');
  writeFileSync(path, `<?php return json_decode(base64_decode('${Buffer.from(JSON.stringify(data)).toString('base64')}'), true);\n`);
  return readAiUsage(path, null).rows;
}

test('pool empty: account 4 has week left (52%) but its 5h is full -> ring 0, no arc, earliest comeback in the hint', () => {
  const data = snap({ h5: 100, wk4: 48 });
  const R = rows(data);
  const { ctx, btn } = page(R);
  assert.equal(ctx.aiuAvg(R), 0);
  const out = ctx.aiuAllOut(R);
  const back = data.claude.accounts[3].windows[0].reset_at;   // account 4's 5h reset is the earliest of all stopping windows
  assert.equal(out.at, back);
  ctx.aiuDraw(1);
  assert.ok(!btn.innerHTML.includes('aiur-v'), 'empty ring has no value arc');
  assert.equal(btn.attrs['aria-label'], `AI 额度：此刻全部账户都用不了，${hm(back)} 恢复`);
  assert.equal(btn.title, btn.attrs['aria-label']);
  const acc = ctx.aiuAcc();
  assert.match(acc, new RegExp(`账户 4</span>.*?剩 52%</span><small class="aiu-5h">5 小时已到顶，${hm(back)} 恢复</small>`));
  assert.equal((acc.match(/>本周已用完</g) || []).length, 4, 'other three Claude + GPT plan: week spent');
});

test('account 4 5h at 40%, week 48% used: ring shows the Claude pool weekly room (52/4), not 0; no comeback line', () => {
  const R = rows(snap({ h5: 40, wk4: 48 }));
  const { ctx, btn } = page(R);
  assert.equal(ctx.aiuAvg(R), 52 / 5);
  assert.equal(ctx.aiuAllOut(R), null);
  ctx.aiuDraw(1);
  assert.equal(btn.attrs['aria-label'], 'AI 额度：Claude 池剩 13%（团队开发只用这个池）');   // T-252 r2: the ring counts the Claude pool only (52/4)
  assert.equal(btn.title, undefined);
  assert.match(btn.innerHTML, /stroke-dasharray="8\.98 /);
  assert.ok(!ctx.aiuAcc().includes('aiu-5h'));
  // T-329: the GPT row names its login email (no fixed "GPT 套餐"); email split so a long one is cut in the middle, whole in title
  const acc = ctx.aiuAcc();
  assert.ok(acc.includes('<span class="aiu-an me" title="GPT · plan@example.test"'), 'GPT row shows its email');
  assert.ok(acc.includes('<span class="me-h">GPT · plan</span><span class="me-t">@example.test</span>'));
  assert.ok(!acc.includes('GPT 套餐'));
});

test('a stale row stays unknown: not counted as out, ring keeps "?" when all are stale', () => {
  const data = snap({ h5: 100, wk4: 48 });
  data.updated_at -= 3600;   // GPT plan stale -> unknown
  const R = rows(data);
  const { ctx } = page(R);
  assert.equal(R.filter(r => r.windows === null).length, 1);
  assert.equal(ctx.aiuAllOut(R), null, 'one unknown account: not "all out"');
  assert.equal(ctx.aiuAvg(R), 0);
  const gone = R.map(r => ({ ...r, windows: null, until: null }));
  const p = page(gone); p.ctx.aiuDraw(1);
  assert.equal(p.ctx.aiuAvg(gone), null);
  assert.match(p.btn.innerHTML, /aiur-c">\?</);
});

test('both windows stop an account: it is back only when the later one resets', () => {
  const n = now();
  const r = { name: 'x', sub: 'Claude', until: n + 600, windows: [{ k: '5h', left: 0, resetAt: n + H }, { k: 'weekly', left: 0, resetAt: n + 9 * H }] };
  const { ctx } = page([r]);
  assert.equal(ctx.aiuNow(r), 0);
  assert.equal(ctx.aiuBack(r), n + 9 * H);
  assert.equal(ctx.aiuAllOut([r]).at, n + 9 * H);
});

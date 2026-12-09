// WEBKIT_MODULE=/installed/playwright-core/index.mjs node modules/board/tests/result-webkit.mjs <prototype source> <new evidence directory>
// No listeners: every browser request is either fulfilled from the build, served by an isolated hostFamily, or denied.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { hostFamily } from './fixtures/host.mjs';
const { webkit } = await import(process.env.WEBKIT_MODULE || 'playwright');
const [src, out] = process.argv.slice(2).map((p) => resolve(p));
const build = resolve('frontend/out/web-developer'),
  origin = 'http://127.0.0.1:19896';
const html = readFileSync(build + '/index.html'),
  sha = (b) => createHash('sha256').update(b).digest('hex');
mkdirSync(out);
const browser = await webkit.launch(),
  report = {
    engine: browser.browserType().name(),
    version: browser.version(),
    build: JSON.parse(readFileSync(build + '/version.json')),
    sha: sha(html),
    runs: [],
  };
const dims = {
  phone: [402, 874],
  duo: [466, 678],
  duoin: [951, 669],
  ipad: [1032, 1376],
  desk: [1280, 800],
};
const state = () => ({
  ids: fdResultItems().map((n) => n.msg).sort(),
  heading: document.querySelector('.t196gh')?.innerText,
  range: document.querySelector('#fdResultS header small')?.innerText,
  newer: document.querySelector('#fdResultNew')?.innerText,
  body: document.querySelector('#fdResultBody')?.innerText,
  footer: (() => {
    const b = document.querySelector('#fdResultAll');
    if (!b) return null;
    const q = b.getBoundingClientRect();
    return {
      y: q.y,
      bottom: q.bottom,
      hit: b.contains(
        document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2),
      ),
    };
  })(),
  rows: [...document.querySelectorAll('[data-result-ticket]')].map(
    (b) => [b.dataset.resultTicket, b.innerText],
  ),
  asks: fdnList().todo.filter((n) => !n.msg).map((n) => n.id).sort(),
});
for (const [name, [width, height]] of Object.entries(dims)) {
  for (const set of [1, 2, 3]) {
    let release;
    const gate = new Promise((ok) => release = ok);
    const r = { name, set, api: [], states: {}, errors: [] };
    report.runs.push(r);
    const f = await hostFamily(),
      ctx = await browser.newContext({
        viewport: { width, height },
        serviceWorkers: 'block',
        locale: 'zh-CN',
        hasTouch: name !== 'desk',
        isMobile: name !== 'desk',
      }),
      p = await ctx.newPage();
    p.setDefaultTimeout(4500);
    p.on('pageerror', (e) => r.errors.push(String(e)));
    const snap = async (label) => {
      await p.evaluate(async () => {
        const root = document.querySelector('#fdResultS') ||
          document.querySelector('#cbW');
        if (root) {
          await Promise.allSettled(
            root.getAnimations({ subtree: true }).filter((a) =>
              a.effect?.getComputedTiming().endTime < 2000
            ).map((a) => a.finished),
          );
        }
      });
      r.states[label] = await p.evaluate(state);
      await p.screenshot({ path: `${out}/${name}-${set}-${label}.png` });
      return r.states[label];
    };
    try {
      await ctx.routeWebSocket('**/*', (s) => s.close());
      await ctx.route('**/*', async (route) => {
        const req = route.request(), u = new URL(req.url());
        if (u.origin !== origin) return route.abort();
        const path = u.pathname;
        if (
          ['/api/collab/result-batch', '/api/collab/result-summary'].includes(
            path,
          ) && req.method() === 'POST'
        ) {
          if (path.endsWith('summary')) await gate;
          const body = req.postDataJSON(),
            injected = set === 3 && path.endsWith('summary');
          // Reject only the summary request in the isolated app. Batch and undo
          // still receive the original snapshot; no fabricated backend reply.
          const ans = await f.owner.req('POST', path, {
            json: injected ? { messages: null } : body,
          });
          if (injected) assert.equal(ans.status, 400);
          r.api.push({
            path,
            status: ans.status,
            ids: body.messages,
            undo: !!body.receipt,
            rows: ans.body?.rows,
            read: ans.body?.read,
          });
          return route.fulfill({ status: ans.status, json: ans.body });
        }
        const file = resolve(build, '.' + path);
        if (
          req.method() !== 'GET' || !file.startsWith(build + sep) ||
          !existsSync(file) || path.endsWith('/')
        ) return route.fulfill({ status: 404, body: '' });
        return route.fulfill({ path: file });
      });
      const response = await p.goto(
        `${origin}/index.html?demo=1&product=collab&lang=zh&pjsim=0&cbsim=0&cbpage=feed&t196s=${set}`,
      );
      assert.equal(sha(await response.body()), report.sha);
      await p.waitForFunction(() =>
        typeof PJDC !== 'undefined' && PJDC.seed && CH.cur === PJDC.seed.id &&
        document.querySelector('#fdng-todo') && CB.page === 'feed'
      );
      for (const file of ['demo-base.js', 'demo-t196.js']) {
        await p.evaluate(readFileSync(resolve(src, file), 'utf8'));
      }
      const data = await p.evaluate(() => {
        const s = cbS();
        s.msgs.filter((m) => /^n-/.test(m.id)).forEach((m) =>
          m.id = 'M-' + m.id.slice(2).padStart(3, '0')
        );
        cbPaint();
        return {
          msgs: s.msgs.filter((m) => m.unread),
          tickets: s.tickets.map((t) => [t.id, t.title]),
        };
      });
      const insert = (m) =>
        f.db.prepare(
          'INSERT INTO nweb_collab_message(id,num,kind,ticket_id,text,created_ms) VALUES(?,?,?,?,?,?)',
        ).run(m.id, +m.id.slice(2), 'info', m.ticket, m.text, m.at);
      for (const [id, title] of data.tickets) {
        f.db.prepare(
          `INSERT INTO nweb_collab_ticket(id,num,project_id,type,flow,title,said,understanding,added,state,depends,reach,lanes,rev,created_ms,updated_ms) VALUES(?,?,'demo','feature','feature',?,'[]','','[]','run','[]','{}','[]',1,1,1)`,
        ).run(id, +id.slice(2), title);
      }
      for (const m of data.msgs) insert(m);
      const unread = () =>
        f.db.prepare(
          'SELECT id FROM nweb_collab_message WHERE read_ms IS NULL ORDER BY id',
        ).all().map((m) => m.id);
      const ids = unread();
      assert.equal(ids.length, set === 2 ? 18 : 44);
      assert.deepEqual(await p.evaluate(() => [innerWidth, innerHeight]), [
        width,
        height,
      ]);
      const key = p.locator('#fdResultKey');
      await key.evaluate((b) =>
        b.scrollIntoView({ block: 'center', behavior: 'instant' })
      );
      await p.waitForFunction(() => {
        const b = document.querySelector('#fdResultKey'),
          r = b.getBoundingClientRect();
        return b.contains(
          document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
        );
      });
      const first = await snap('feed');
      assert.deepEqual(first.ids, ids);
      assert.match(first.heading, new RegExp(String(ids.length)));
      const feedY = () => key.evaluate((b) => b.getBoundingClientRect().y);
      const feedBefore = await feedY();
      await key.click();
      await p.waitForSelector('#fdResultBody .pload');
      assert.ok(await p.locator('#fdResultAll').isDisabled());
      await snap('loading');
      release();
      await p.waitForSelector('#fdResultAll:enabled');
      const open = await snap(set === 3 ? 'error' : 'snapshot');
      assert.ok(
        open.footer.hit && open.footer.bottom <= height,
        'sheet action not fully visible or hittable: ' +
          JSON.stringify(open.footer),
      );
      assert.deepEqual(unread(), ids);
      assert.deepEqual(r.api[0].ids.sort(), ids);
      assert.ok(open.range.includes(String(ids.length)));
      if (set === 3) {
        assert.equal(
          await p.locator('#fdResultBody [role=status]').innerText(),
          await p.evaluate(() => t('fd.result.fail')),
        );
      } else {
        const latest = new Map();
        for (const msg of [...data.msgs].sort((a, b) => a.at - b.at)) {
          if (msg.ticket) latest.set(msg.ticket, msg.text);
        }
        assert.deepEqual(
          open.rows.map(([id]) => id).sort(),
          [...latest.keys()].sort(),
        );
        for (const [id, text] of open.rows) {
          assert.ok(text.includes(latest.get(id)));
        }
        for (const row of r.api[0].rows) {
          assert.ok(
            (await p.locator('#fdResultBody').innerText()).includes(row.text),
          );
        }
        const row = p.locator('[data-result-ticket]').last(),
          tk = await row.getAttribute('data-result-ticket');
        await row.scrollIntoViewIfNeeded();
        const y = () => p.locator('#fdResultBody').evaluate((e) => e.scrollTop),
          before = await y();
        await row.click();
        await p.waitForFunction((t) => CB.det === t, tk);
        await snap('ticket');
        await p.locator('#cbwx').click();
        await p.waitForSelector('#fdResultBody');
        r.scroll = [before, await y()];
        await snap('return');
        assert.ok(Math.abs(r.scroll[0] - r.scroll[1]) <= 2);
        assert.deepEqual((await p.evaluate(state)).rows, open.rows);
        await p.locator('[data-l3x=fdResultS]').click();
        await p.waitForSelector('#fdResultS', { state: 'detached' });
        r.feedY = [feedBefore, await feedY()];
        await snap('back-feed');
        assert.ok(
          Math.abs(r.feedY[0] - r.feedY[1]) <= 2,
          JSON.stringify(r.feedY),
        );
        await key.click();
        await p.waitForSelector('#fdResultAll:enabled');
        assert.equal(
          r.api.length,
          1,
          'unchanged snapshot should use its cached summary',
        );
      }
      // The arrival is injected at the demo-store/UI boundary; no claim about SSE delivery.
      const later = await p.evaluate((n) => {
        const m = T196DEMO.fire();
        m.id = 'M-' + String(n + 1).padStart(3, '0');
        cbPaint();
        fdResultUpdates();
        return m;
      }, ids.length);
      insert(later);
      const late = await snap('later');
      assert.equal(
        late.newer,
        await p.evaluate(() => t('fd.result.new', { n: 1 })),
      );
      assert.equal(late.range, open.range);
      if (set !== 3) {
        assert.ok(
          late.rows.find(([id]) => id === later.ticket)[1].includes(
            await p.evaluate(() => t('fd.result.updated')),
          ),
        );
      }
      await p.locator('#fdResultAll').click();
      await p.waitForSelector('#fdResultUndo');
      const done = await snap('processed');
      assert.deepEqual(unread(), [later.id]);
      assert.deepEqual(done.ids, [later.id]);
      assert.deepEqual(done.asks, first.asks);
      await p.locator('#fdResultUndo').click();
      await p.waitForFunction(
        (n) => fdResultItems().length === n,
        ids.length + 1,
      );
      const undone = await snap('undo');
      assert.deepEqual(unread(), undone.ids);
      assert.deepEqual(undone.ids, [...ids, later.id].sort());
      assert.deepEqual(undone.asks, first.asks);
      if (set !== 3) {
        await key.click();
        await p.waitForSelector('#fdResultAll:enabled');
        const regen = await snap('regenerated');
        assert.ok(
          regen.rows.find(([id]) => id === later.ticket)[1].includes(
            later.text,
          ),
        );
      }
      assert.deepEqual(r.errors, []);
      r.pass = true;
    } catch (e) {
      r.failure = String(e);
      await p.screenshot({ path: `${out}/${name}-${set}-FAIL.png` }).catch(
        () => {},
      );
    } finally {
      release();
      await ctx.close();
      f.close();
      writeFileSync(out + '/report.json', JSON.stringify(report, null, 2));
      console.log(name, set, r.failure || 'PASS');
    }
  }
}
await browser.close();
process.exitCode = report.runs.every((r) => r.pass) ? 0 : 1;

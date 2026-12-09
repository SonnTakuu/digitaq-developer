import test from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-284: the retired standalone board page must not be reachable any more.
test('retired standalone board page /modules/board/web/ is not served', async () => {
  const f = await hostFamily();
  try {
    for (const path of ['/modules/board/web/', '/modules/board/web/index.html', '/modules/board/web/standalone.mjs', '/modules/board/web/board.css']) {
      const r = await f.owner.req('GET', path);
      assert.notEqual(r.status, 200, path);
      assert.equal(r.status, 404, path);
    }
  } finally {
    f.close();
  }
});

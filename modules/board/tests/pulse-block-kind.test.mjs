import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { createRequire as __cr } from 'node:module';
const __tplSource = __cr(import.meta.url)('../../../frontend/test/tpl-source.cjs');

// 产品决定: the pulse sheet sorts a hold into 阻塞 / 待处理 / 暂缓 / shipped. The page (cbPuKind) and the snapshot (block_kind)
// must give the same answer for the same words, and the answers below are the design he was shown.
const template = __tplSource();
const cases = JSON.parse(readFileSync(new URL('../../../tools/board-pulse/block-kind-cases.json', import.meta.url), 'utf8')).cases;
const snapshot = fileURLToPath(new URL('../../../tools/board-pulse/snapshot.py', import.meta.url));

test('the page sorts each hold as designed', () => {
  const src = template.match(/^var CBPU_RX=[\s\S]+?^function cbPuShipped\(/m)[0].replace(/\nfunction cbPuShipped\($/, '');
  const kind = runInNewContext(`${src}; cbPuKind`, {});
  for (const c of cases) assert.deepEqual({ ...kind(c.ticket, c.why) }, c.want, `${c.ticket}: ${c.why}`);
});

test('the snapshot sorts each hold the same way', () => {
  const py = `import importlib.util,json,sys
spec=importlib.util.spec_from_file_location("snap",sys.argv[1]);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
print(json.dumps([m.block_kind(c["ticket"],c["why"]) for c in json.load(sys.stdin)]))`;
  const got = JSON.parse(execFileSync('python3', ['-I', '-c', py, snapshot], { input: JSON.stringify(cases), encoding: 'utf8' }));
  cases.forEach((c, i) => assert.deepEqual(got[i], c.want, `${c.ticket}: ${c.why}`));
});

test('the hold words never reach him: the sheet and the delivery list draw no blockedWhy / lane note', () => {
  const body = template.match(/^function cbPuBody\([\s\S]+?^function cbPuSaid\(/m)[0];
  const eta = template.match(/^function cbPuEta\([\s\S]+?^function cbPuQuota\(/m)[0];
  assert.doesNotMatch(body, /o\.why|\.note\b|blockedWhy/);
  assert.doesNotMatch(eta, /sub=x\.blockedWhy/);
});

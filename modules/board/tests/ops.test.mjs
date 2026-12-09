import test from 'node:test';
import assert from 'node:assert/strict';
import { opsArgs, callOps, ACTOR } from '../server/collab/ops.mjs';
import { parseCollabConfig } from '../server/collab/config.mjs';

test('opsArgs 只放行运行管理的命令，并总是加 --json', () => {
  assert.deepEqual(opsArgs({ args: ['status'] }), ['status', '--json']);
  assert.deepEqual(opsArgs({ args: ['stop', 'stt'] }), ['stop', 'stt', '--json']);
  assert.deepEqual(opsArgs({ args: ['logs', 'stt'] }), ['logs', 'stt', '-n', '60', '--json']);
  assert.deepEqual(opsArgs({ args: ['logs', 'stt', '-n', '999'] }), ['logs', 'stt', '-n', '200', '--json']);
  assert.deepEqual(opsArgs({ args: ['keep-sora', 'on'] }), ['keep-sora', 'on', '--json']);
  assert.deepEqual(opsArgs({ args: ['restart-team', '--now'] }), ['restart-team', '--now', '--json']);
});
test('opsArgs 拒绝别的命令、坏编号、多余参数', () => {
  for (const args of [['serve'], ['_kick-team'], ['stop'], ['stop', '../x'], ['stop', 'a', 'b'], ['keep-sora', 'maybe'], ['restart-team'], ['logs', 'x', '-n', 'a'], [], 'status', [1]])
    assert.equal(opsArgs({ args }), null, JSON.stringify(args));
  assert.equal(opsArgs(null), null);
});
test('callOps 带固定的操作者标记，解析 ops-ctl 的输出', async () => {
  let seen;
  const f = async (u, o) => { seen = { u, b: JSON.parse(o.body) }; return { json: async () => ({ rc: 0, out: '{"ok":true,"message":"x"}', err: '' }) }; };
  const r = await callOps('http://h:1/', ['stop', 'stt', '--json'], f);
  assert.equal(seen.u, 'http://h:1/ops'); assert.equal(seen.b.actor, ACTOR);
  assert.deepEqual(r, { rc: 0, out: { ok: true, message: 'x' }, err: '' });
});
test('NWEB_OPS_URL：空＝关，格式不对启动就报错', () => {
  const base = { NWEB_COLLAB: 'on', NWEB_COLLAB_OWNER: '1', NWEB_PM_AGENT: 'pm' };
  assert.equal(parseCollabConfig(base).opsUrl, null);
  assert.equal(parseCollabConfig({ ...base, NWEB_OPS_URL: 'http://host.docker.internal:18790' }).opsUrl, 'http://host.docker.internal:18790');
  assert.throws(() => parseCollabConfig({ ...base, NWEB_OPS_URL: 'file:///x' }));
});

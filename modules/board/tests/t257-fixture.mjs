import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==', 'base64');
const trial = [{ do: '打开看板，切换栏目', expect: '圆框数字在中间', noShot: '测试卡' }];

export async function releaseFixture() {
  const f = await hostFamily({ push: true });
  const pm = async (method, path, data, code = 200) => {
    const res = await f.pm(method, path, data ? { opId: f.op(), ...data } : undefined);
    assert.equal(res.status, code, () => `${method} ${path}: ${JSON.stringify(res.body)}`);
    return res.body;
  };
  const ticket = async (title, source, pain) => {
    const origin = !pain ? { source } : await (async () => {
      const { homeConvUid } = (await f.owner.req('GET','/api/collab')).body;
      assert.equal((await say(f.owner, homeConvUid, pain, { clientId: f.op() })).status, 201);
      const { items } = await pm('GET', '/inbox?take=1');
      return { fromInbox: [items.find(x => x.say?.text === pain).seq] };
    })();
    return (await pm('POST', '/tickets', { project: 'developer', title, ...origin }, 201)).ticket;
  };
  const reach = (id, version) => pm('PUT', `/tickets/${id}/reach/prod`, { state: 'on', version });
  const read = async id => (await pm('GET', `/cards/${id}`)).card;

  try {
    await pm('POST', '/projects', { id: 'developer', name: 'Developer' }, 201);
    const a = await ticket('看板圆框数字', 'owner', '圆框里的数字没有居中'),
      b = await ticket('从看板查看最近更新', 'owner', '找不到最近更新的入口'),
      team = await ticket('小字对比度', 'internal'),
      next = await ticket('下一个版本的搜索', 'owner', '搜索入口看不清');
    for (const x of [a,b,team]) await reach(x.id,'0.70.0');
    await reach(next.id, '0.71.0');
    const log = { version: '0.70.0', changes: [
      { ticket: a.id, source: 'owner', kind: 'change', change: '圆框数字居中', pain: a.said[0], steps: [] },
      { ticket: b.id, source: 'owner', kind: 'feature', change: '从看板直接看最近更新', pain: b.said[0],
        steps: [{ do: '看板 → 最近更新，点开一条', expect: '看见该条更新的完整内容' }] },
      { ticket: team.id, source: 'internal', kind: 'change', change: '提高浅色小字的对比度', steps: [] },
    ] };
    const nextLog = { version: '0.71.0', changes: [{ ticket: next.id, source: 'owner', kind: 'change', change: '搜索入口更清楚', pain: next.said[0], steps: [] }] };
    const image = f.app.collab.store.tx(() => f.app.collab.files.put(png,'image/png','isolated-scenario.png'));
    const copy = { kind:'release', notify:'silent', todo:'在这张卡上只答复当前事项。', ifNot:'不用现在看。',
      see: { text: '这是当前事项的说明。', images: [{ fileId:image.fileId }] },
      try: { steps: trial }, reply: {mode:'pass'}, notVerified: '设备上未复验。',
      more: [['结论','隔离样本'],['验过什么、在什么环境','测试看板'],['没验到','真机'],['三步','本事项单独确认']] };
    const issue = async (ticket, log, fields = {}, code = 201) =>
      (await pm('POST', '/cards', { ...copy, ticket, releaseLog: log, ...fields }, code)).card;
    return { f, ticket, reach, pm, issue, read, log, nextLog, copy, a, b, team, next };
  } catch (err) { f.close(); throw err; }
}

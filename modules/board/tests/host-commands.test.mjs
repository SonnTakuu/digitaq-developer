import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily } from './fixtures/host.mjs';

// T-183 follow-up: listeners report each conversation's slash commands; the Owner's input box reads them.
test('commands: PM / Supervisor / advisor lists, token checks, validation, Owner read', async () => {
  const family = await hostFamily();
  try {
    const token = async label => (await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label } })).body.token;
    const svTok = await token('supervisor'), advTok = await token('advisor');
    const put = (tok, conv, body) => family.app.request(`/api/collab/pm/commands/${conv}`, { method: 'PUT',
      headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
    const read = async () => (await family.owner.req('GET', '/api/collab/commands')).body;
    assert.equal((await family.app.request('/api/collab/commands')).status, 401);
    assert.equal((await family.member.req('GET', '/api/collab/commands')).status, 404);
    assert.equal((await family.owner.req('GET', '/api/collab/commands')).headers.get('cache-control'), 'no-store');
    assert.deepEqual(await read(), { pm: [], supervisor: [], advisor: [] });
    const PM = [{ name: 'model', args: '[model] [--global]', desc: 'Switch model' }, { name: 'help', desc: 'Show commands' }];
    const r = await family.pm('PUT', '/commands/pm', { commands: PM });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.count, 2);
    assert.equal((await put(svTok, 'supervisor', { commands: [{ name: 'usage', desc: 'Usage' }] })).status, 200);
    assert.equal((await put(advTok, 'advisor', { commands: [{ name: 'new', args: '', desc: '换一条新会话' }] })).status, 200);
    const all = await read();
    // English lines of known gateway commands read back in Chinese
    assert.deepEqual(all.pm, [{ name: 'model', args: '[model] [--global]', desc: '切换模型（仅限本会话；--global 持久保存）' },
      { name: 'help', args: '', desc: '显示可用命令（/help skills 列出技能命令，/help <text> 过滤）' }]);
    assert.deepEqual(all.supervisor, [{ name: 'usage', args: '', desc: '显示 token 用量与速率限制；`reset` 兑换已存下的 Codex 限额重置' }]);
    assert.deepEqual(all.advisor, [{ name: 'new', args: '', desc: '换一条新会话' }]);
    // Telegram-only commands are not listed; a Chinese line or an unknown command keeps the listener's own text
    assert.equal((await family.pm('PUT', '/commands/pm', { commands: [{ name: 'start', desc: 'Acknowledge platform start pings' },
      { name: 'topic', desc: 'Enable or inspect Telegram DM topic sessions' }, { name: 'sethome', desc: 'Set this chat as the home channel' },
      { name: 'usage', desc: '看用量' }, { name: 'myplugin', desc: 'Plugin command' }] })).status, 200);
    assert.deepEqual((await read()).pm, [{ name: 'usage', args: '', desc: '看用量' }, { name: 'myplugin', args: '', desc: 'Plugin command' }]);
    // a later report replaces the whole list
    assert.equal((await family.pm('PUT', '/commands/pm', { commands: [{ name: 'stop', desc: 'Stop' }] })).status, 200);
    assert.deepEqual((await read()).pm, [{ name: 'stop', args: '', desc: '终止所有正在运行的后台进程' }]);
    // only the Supervisor / advisor token may report those lists
    assert.equal((await family.pm('PUT', '/commands/supervisor', { commands: [] })).status, 403);
    assert.equal((await family.pm('PUT', '/commands/advisor', { commands: [] })).status, 403);
    assert.equal((await put(svTok, 'advisor', { commands: [] })).status, 403);
    assert.equal((await put(advTok, 'supervisor', { commands: [] })).status, 403);
    assert.equal((await put(svTok, 'pm', { commands: [] })).status, 403);
    assert.equal((await put(advTok, 'pm', { commands: [] })).status, 403);
    // validation
    assert.equal((await family.pm('PUT', '/commands/other', { commands: [] })).status, 400);
    for (const commands of [[{ name: '/model' }], [{ name: 'a b' }], [{ name: 'x'.repeat(33) }], [{ name: 'm', desc: 'x'.repeat(201) }], 'model', Array.from({ length: 201 }, (_, i) => ({ name: `c${i}` }))]) {
      assert.equal((await family.pm('PUT', '/commands/pm', { commands })).status, 400, JSON.stringify(commands).slice(0, 80));
    }
    assert.equal((await family.pm('PUT', '/commands/pm', { commands: [{ name: 'm', extra: 1 }] })).status, 400);
    assert.deepEqual((await read()).pm, [{ name: 'stop', args: '', desc: '终止所有正在运行的后台进程' }]);
  } finally { family.close(); }
});

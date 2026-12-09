import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostFamily, say } from './fixtures/host.mjs';
import { packSaid } from '../server/collab/advisor.mjs';

async function setup(opts = {}) {
  const family = await hostFamily(opts);
  const minted = await family.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'advisor' } });
  assert.equal(minted.status, 201);
  const adv = async (path, body) => {
    const r = await family.app.request(`/api/collab/pm${path}`, { method: 'POST', headers: { authorization: `Bearer ${minted.body.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const advGet = path => family.app.request(`/api/collab/pm${path}`, { headers: { authorization: `Bearer ${minted.body.token}` } }).then(r => r.json());
  const inbox = conv => family.pm('GET', `/inbox?state=all&conv=${conv}`).then(r => r.body.items);
  const boot = () => family.owner.req('GET', '/api/collab').then(r => r.body);
  return { family, adv, advGet, inbox, boot };
}

test('advisors: open up to 3, each its own conversation, inbox split by tag, buttons, hand over, archive and restore', async () => {
  const { family, adv, inbox, boot } = await setup();
  try {
    await boot();
    const start = (text, clientId = family.op()) => family.owner.req('POST', '/api/collab/adv/new', { json: { text, clientId } });
    const size = () => family.db.prepare('SELECT count(*) AS n FROM nweb_chat_conv').get().n;
    const before = size();
    assert.equal((await start('  ')).status, 400);
    assert.equal((await family.owner.req('POST', '/api/collab/adv/new', { json: {} })).status, 400);
    assert.equal(size(), before);
    const made = [];
    const firstId = family.op();
    for (let i = 0; i < 3; i++) {
      const r = await start(i === 0 ? '导出进度怎么显示？' : `话题 ${i}`, i === 0 ? firstId : family.op());
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal(r.body.message.seq, 1);
      made.push(r.body.advisor.id);
    }
    assert.equal((await start('超额')).status, 409);
    const replay = await start('导出进度怎么显示？', firstId);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.conversation.id, made[0]);
    assert.equal(replay.body.conversation.title, '导出进度怎么显示？');
    assert.equal(size(), before + 3);
    assert.equal(new Set(made).size, 3);
    assert.equal((await boot()).advisors.length, 3);

    // the owner speaks in advisor 0: the inbox item carries conv=advisor and the conversation id; PM's inbox stays empty
    const items = (await inbox('advisor')).filter(i => i.ctx.adv === made[0]);
    assert.equal(items.length, 1);
    assert.equal(items[0].ctx.conv, 'advisor');
    assert.equal(items[0].ctx.adv, made[0]);
    assert.equal((await inbox('pm')).length, 0);

    // wrong token label cannot speak
    const forged = await family.pm('POST', '/adv/say', { opId: family.op(), adv: made[0], text: '冒充' });
    assert.equal(forged.status, 403);
    // buttons: unknown key rejected, hand needs a conclusion
    assert.equal((await adv('/adv/say', { opId: family.op(), adv: made[0], text: 'x', buttons: ['nope'] })).status, 400);
    assert.equal((await adv('/adv/say', { opId: family.op(), adv: made[0], text: 'x', buttons: ['hand'] })).status, 400);
    const answered = await adv('/adv/say', { opId: family.op(), adv: made[0], text: '结论：进度条加第几张。确认的话交给 PM。', buttons: ['hand', 'more'], summary: '进度条加「第几张／共几张」，不显示剩余时间', replyTo: items[0].seq });
    assert.equal(answered.status, 201, JSON.stringify(answered.body));
    const { msgUid } = answered.body;
    const lines = (await family.owner.req('GET', `/api/collab/lines?msgs=${msgUid}`)).body.lines;
    assert.deepEqual(lines[0].adv.buttons.map(b => b.label), ['交 PM', '再聊聊']);

    // "more" does not hand over; a second different tap on the same message is refused (one answer per message)
    const more = await family.owner.req('POST', `/api/collab/adv/msg/${msgUid}/act`, { json: { key: 'more' } });
    assert.equal(more.status, 200);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/msg/${msgUid}/act`, { json: { key: 'hand' } })).status, 409);
    const second = await adv('/adv/say', { opId: family.op(), adv: made[0], text: '那结论是：同上。', buttons: ['hand', 'arch'], summary: '进度条加第几张' });
    const handed = await family.owner.req('POST', `/api/collab/adv/msg/${second.body.msgUid}/act`, { json: { key: 'hand' } });
    assert.equal(handed.status, 200, JSON.stringify(handed.body));
    // the PM conversation got one ordinary message with the quote reference; the PM inbox got it as a say
    const pmItems = await inbox('pm');
    assert.equal(pmItems.length, 1);
    assert.match(pmItems[0].say.text, /进度条加第几张/);
    assert.deepEqual(pmItems[0].ctx.from, { adv: made[0], kind: 'advisor' });
    const pmMsgs = (await family.owner.req('GET', `/api/chat/conversations/${(await boot()).homeConvUid}/messages`)).body;
    const withRef = (pmMsgs.messages ?? pmMsgs.items ?? []).filter(m => m.advRef);
    assert.equal(withRef.length, 1);
    assert.equal(withRef[0].advRef.adv, made[0]);
    const sourcePath = `/api/collab/watch/source/${withRef[0].conversationId}/${withRef[0].id}?seq=${withRef[0].seq}`;
    const original = (await family.owner.req('GET', sourcePath)).body.origin;
    assert.equal(original?.id, second.body.msgUid);
    assert.equal(original.conv, made[0]);
    assert.equal((await family.owner.req('GET', `/api/collab/watch/source/${original.conv}/${original.id}?seq=${original.seq}`)).body.line.adv.picked, 'hand');
    // repeating the tap hands over nothing twice
    await family.owner.req('POST', `/api/collab/adv/msg/${second.body.msgUid}/act`, { json: { key: 'hand' } });
    assert.equal((await inbox('pm')).length, 1);

    // archive by saying so: no agent run needed, the inbox item is answered at once; restore is blocked while 3 are open
    const archSay = await say(family.owner, made[1], '归档吧');
    assert.equal(archSay.status, 201);
    const list = (await boot()).advisors;
    assert.equal(list.find(a => a.id === made[1]).state, 'archived');
    assert.equal((await inbox('advisor')).find(i => i.ctx.adv === made[1] && i.say.text === '归档吧').state, 'done');
    assert.equal((await start('归档后的新话题')).status, 201);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${made[1]}/restore`)).status, 409);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/${made[0]}/archive`)).status, 200);
    const back = await family.owner.req('POST', `/api/collab/adv/${made[1]}/restore`);
    assert.equal(back.body.advisor.state, 'open');
  } finally { family.close(); }
});

test('watch preview stays with its advisor; preview is read-only and archive only affects its target', async t => {
  const { family: f, adv, boot } = await setup(); t.after(f.close); await boot();
  const make = async key => {
    const {advisor:{id}}=(await f.owner.req('POST','/api/collab/adv/new',{json:{text:'Same discussion',clientId:f.op()}})).body;
    const url=`https://preview.example.invalid/${key}`;
    const {body:{msgUid}}=await adv('/adv/say',{opId:f.op(),adv:id,text:'Same preview',buttons:['prev','arch'],previewUrl:url});
    const {seq}=(await f.owner.req('GET',`/api/chat/conversations/${id}/messages`)).body.items.find(x=>x.id===msgUid);
    const path=`/api/collab/watch/source/${id}/${msgUid}?seq=${seq}`;
    return {url,path,get:async()=>(await f.owner.req('GET',path)).body,act:(key,actor=f.owner)=>actor.req('POST',`/api/collab/adv/msg/${msgUid}/act`,{json:{key}})};
  };
  const target=await make('target'), decoy=await make('decoy');
  const before=await decoy.get();
  assert.equal((await target.get()).line.adv.buttons[0].url,target.url);
  assert.equal(before.line.adv.buttons[0].url,decoy.url);
  assert.equal((await target.act('prev')).body.changed,false);
  assert.equal((await target.act('arch',f.member)).status,404);
  assert.equal((await target.get()).line.adv.picked,null);
  assert.equal((await target.act('arch')).body.changed,true);
  const after=await target.get(); assert.equal(after.line.adv.picked,'arch'); assert.equal(after.advisor.state,'archived');
  assert.equal(after.canSend,false); assert.deepEqual(await decoy.get(),before);
});

test('advisors: an unavailable assistant leaves no partial conversation after the first send fails', async () => {
  const { family, inbox, boot } = await setup();
  const bots = family.app.chatModule.extraBots;
  const project = family.app.chat.projectBot();
  const bot = bots.get(project);
  try {
    await boot();
    const snapshot = () => ['nweb_chat_conv', 'nweb_chat_member', 'nweb_chat_msg', 'nweb_collab_state']
      .map(table => family.db.prepare(`SELECT * FROM ${table}`).all());
    const before = snapshot();
    bots.set(project, { ...bot, channel: null });
    const r = await family.owner.req('POST', '/api/collab/adv/new', { json: { text: '顾问暂不可用', clientId: family.op() } });
    assert.equal(r.status, 503, JSON.stringify(r.body));
    assert.deepEqual(snapshot(), before);
    assert.deepEqual(await inbox('advisor'), []);
  } finally {
    bots.set(project, bot);
    family.close();
  }
});

test('advisors: only zero-message legacy rows are omitted; a first voice message opens one conversation', async () => {
  const { family, adv, inbox, boot } = await setup();
  try {
    await boot();
    const legacy = state => {
      const { id } = family.app.chat.createAssistantConv(1, { bot: family.app.chat.projectBot(), suppressCollab: true }).conversation;
      family.app.collab.store.setState(`adv:${id}`, { kind: 'advisor', state, createdMs: Date.now() });
      return id;
    };
    const empty = [legacy('open'), legacy('archived')];
    const greetingOnly = legacy('open');
    assert.equal((await adv('/adv/say', { opId: family.op(), adv: greetingOnly, text: '问候也算一条消息。' })).status, 201);
    assert.deepEqual((await boot()).advisors.map(a => a.id), [greetingOnly]);
    for (const id of empty) {
      const r = await family.owner.req('GET', `/api/chat/conversations/${id}/messages`);
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.items, []);
    }
    const bytes = new Uint8Array(4000).fill(7);
    bytes.set([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 119, 101, 98, 109]);
    const send = async durationMs => {
      const form = new FormData();
      form.set('message', JSON.stringify({ clientId: family.op(), kind: 'voice', voice: { durationMs } }));
      form.set('file', new File([bytes], 'clip.webm', { type: 'audio/webm' }));
      return family.owner.req('POST', '/api/collab/adv/new', { form });
    };
    assert.equal((await send(10)).status, 400);
    assert.deepEqual((await boot()).advisors.map(a => a.id), [greetingOnly]);
    const voice = await send(2000);
    assert.equal(voice.status, 201, JSON.stringify(voice.body));
    assert.equal(voice.body.message.kind, 'voice');
    assert.equal(voice.body.message.seq, 1);
    assert.equal((await family.owner.req('GET', voice.body.message.voice.url)).bytes.length, bytes.length);
    assert.equal((await inbox('advisor'))[0].ctx.adv, voice.body.advisor.id);
    assert.equal((await boot()).advisors.length, 2);
  } finally { family.close(); }
});

test('polishing conversation: bound to a prototype ticket, opened once, hand over completes the prototype acceptance step', async () => {
  const { family, adv, inbox } = await setup();
  try {
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'nweb', name: 'NWEB' })).status, 201);
    const plain = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '修错字', flow: 'rule' })).body.ticket;
    const refuse = await family.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: plain.id } });
    assert.equal(refuse.status, 422);
    const t = (await family.pm('POST', '/tickets', { opId: family.op(), project: 'nweb', title: '看板改版', flow: 'full', said: ['要改看板'] })).body.ticket;
    const moved = await family.pm('POST', `/tickets/${t.id}/step`, { opId: family.op(), to: 'proto' });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    const a = await family.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: t.id } });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(a.body.created, true);
    assert.equal(a.body.advisor.title, '打磨：看板改版');
    const again = await family.owner.req('POST', '/api/collab/adv/polish', { json: { ticket: t.id } });
    assert.equal(again.body.created, false);
    assert.equal(again.body.advisor.id, a.body.advisor.id);

    const meta = await adv('/adv/meta', { opId: family.op(), adv: a.body.advisor.id, branch: 'proto/' + t.id, previewUrl: `http://127.0.0.1:18999/${t.id}/index.html` });
    assert.equal(meta.status, 200, JSON.stringify(meta.body));
    assert.equal((await family.owner.req('GET', '/api/collab/adv')).body.advisors[0].previewUrl, `http://127.0.0.1:18999/${t.id}/index.html`);
    await say(family.owner, a.body.advisor.id, '标题再大一点');
    const item = (await inbox('advisor'))[0];
    assert.equal(item.ctx.adv, a.body.advisor.id);
    const r = await adv('/adv/say', { opId: family.op(), adv: a.body.advisor.id, text: '改好了。', branch: 'proto/' + t.id, previewUrl: `http://127.0.0.1:18999/${t.id}/index.html`, buttons: ['prev'], replyTo: item.seq });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.advisor.branch, 'proto/' + t.id);
    const conv=a.body.advisor.id;
    const items=(await family.owner.req('GET',`/api/chat/conversations/${conv}/messages`)).body.items;
    const source=async m=>(await family.owner.req('GET',`/api/collab/watch/source/${conv}/${m.id}?seq=${m.seq}`)).body;
    const preview=await source(items.find(m=>m.id===r.body.msgUid));
    const greeting=await source(items[0]);
    assert.equal(preview.line.adv.buttons[0].url,meta.body.advisor.previewUrl);
    assert.equal(greeting.advisor.previewUrl,meta.body.advisor.previewUrl);
    assert.equal(greeting.advisor.ticket,t.id); assert.equal(greeting.advisor.kind,'polish');
    assert.equal(greeting.ideasEnabled,false); assert.equal(preview.line.adv.picked,null);
    const fin = await adv('/adv/say', { opId: family.op(), adv: a.body.advisor.id, text: '那就定稿了。', buttons: ['hand', 'more'], summary: '标题加大一号' });
    assert.deepEqual(fin.body.adv.buttons.map(b => b.label), ['原型定了，交给 PM', '再改改']);
    const done = await family.owner.req('POST', `/api/collab/adv/msg/${fin.body.msgUid}/act`, { json: { key: 'hand' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const pmItems = await inbox('pm');
    assert.match(pmItems[0].say.text, new RegExp(`分支：proto/${t.id}`));
    assert.match(pmItems[0].say.text, /原型地址：http/);
    assert.deepEqual(pmItems[0].ctx.from, { adv: a.body.advisor.id, kind: 'polish' });
    const after = (await family.pm('GET', `/tickets/${t.id}`)).body.ticket;
    const steps = Object.fromEntries(after.steps.map(s => [s.key, s.state]));
    assert.equal(steps.proto, 'done');
    assert.equal(steps.trial, 'done');
  } finally { family.close(); }
});

// T-272: "顾问继续做方案和原型" — the same conversation becomes the polishing conversation of a new MINI ticket with his words.
test('advisor continue: cont makes a ticket (mini, from him, his words) and turns the same conversation into polish; planok moves plan to proto; hand carries all his words', async () => {
  const { family, adv, advGet, inbox, boot } = await setup({ collabExtra: { advCont: { projects: ['mini'] } } });
  try {
    await boot();
    assert.equal((await family.pm('POST', '/projects', { opId: family.op(), id: 'mini', name: 'MINI' })).status, 201);
    const first = await family.owner.req('POST', '/api/collab/adv/new', { json: { text: 'MINI 的相册想加一个按月份翻的入口', clientId: family.op() } });
    const id = first.body.advisor.id;
    const msgsBefore = (await family.owner.req('GET', `/api/chat/conversations/${id}/messages`)).body.items.length;
    await say(family.owner, id, '月份要能左右滑', { clientId: family.op() });
    await say(family.owner, id, '/status', { clientId: family.op() });   // a bare command is not his words
    await say(family.owner, id, '空的月份不显示', { clientId: family.op() });
    const mine = ['MINI 的相册想加一个按月份翻的入口', '月份要能左右滑', '空的月份不显示'];
    // the bridge's line: [[hand|...]] [[cont|...]] [[more]]; cont needs a conclusion like hand
    assert.equal((await adv('/adv/say', { opId: family.op(), adv: id, text: 'x', buttons: ['cont'] })).status, 400);
    const offer = await adv('/adv/say', { opId: family.op(), adv: id, text: '要点：按月翻、可左右滑、空月不显示。', buttons: ['hand', 'cont', 'more'], summary: 'MINI 相册加按月翻页入口，空月不显示' });
    assert.equal(offer.status, 201, JSON.stringify(offer.body));
    assert.deepEqual(offer.body.adv.buttons.map(b => [b.key, b.label]), [['hand', '交 PM'], ['cont', '顾问继续做方案和原型'], ['more', '再聊聊']]);
    assert.equal(offer.body.adv.kind, 'advisor');
    const tapped = await family.owner.req('POST', `/api/collab/adv/msg/${offer.body.msgUid}/act`, { json: { key: 'cont' } });
    assert.equal(tapped.status, 200, JSON.stringify(tapped.body));
    // same adv id, now polish, bound to a new T number; history kept
    const a = (await boot()).advisors.find(x => x.id === id);
    assert.equal(a.kind, 'polish');
    assert.equal(a.via, 'cont');
    assert.match(a.ticket, /^T-\d{3,}$/);
    assert.equal((await boot()).advisors.filter(x => x.id === id).length, 1);
    const msgsAfter = (await family.owner.req('GET', `/api/chat/conversations/${id}/messages`)).body.items;
    assert.ok(msgsAfter.length > msgsBefore + 3);
    assert.equal(msgsAfter.find(m => m.id === offer.body.msgUid)?.text, '要点：按月翻、可左右滑、空月不显示。');
    const t = (await family.pm('GET', `/tickets/${a.ticket}`)).body.ticket;
    assert.equal(t.project, 'mini');
    assert.equal(t.source, 'owner');
    assert.deepEqual(t.said, mine);
    assert.equal(t.said.length, mine.length);
    assert.equal(t.step, 'plan');
    assert.equal(t.waitingOn.who, 'advisor');
    assert.equal(t.steps.find(s => s.key === 'intake').state, 'done');
    assert.equal(t.steps.find(s => s.key === 'research').state, 'skipped');
    // the bridge is woken in this conversation's inbox; PM's inbox untouched; the advisor list (PM API) reports the switch
    const wake = (await inbox('advisor')).filter(i => i.kind === 'pick' && i.ctx.adv === id);
    assert.equal(wake.length, 1);
    assert.equal(wake[0].pick.optionKey, 'cont');
    assert.equal(wake[0].pick.ticket, a.ticket);
    assert.equal((await inbox('pm')).length, 0);
    assert.deepEqual((await advGet('/adv')).advCont, { projects: ['mini'] });
    // tapping again changes nothing; the other button of that message is closed
    assert.equal((await family.owner.req('POST', `/api/collab/adv/msg/${offer.body.msgUid}/act`, { json: { key: 'cont' } })).body.changed, false);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/msg/${offer.body.msgUid}/act`, { json: { key: 'hand' } })).status, 409);
    assert.equal((await family.pm('GET', '/tickets')).body.tickets.filter(x => x.project === 'mini').length, 1);

    // plan page done: [[prev]] [[planok]]; cont is not offered any more in this (now polish) conversation
    await adv('/adv/meta', { opId: family.op(), adv: id, branch: 'proto/' + a.ticket, previewUrl: `http://127.0.0.1:18999/${a.ticket}/plan.html` });
    const plan = await adv('/adv/say', { opId: family.op(), adv: id, text: '方案页好了。', buttons: ['prev', 'planok', 'cont'], summary: 's' });
    assert.equal(plan.status, 201, JSON.stringify(plan.body));
    assert.deepEqual(plan.body.adv.buttons.map(b => [b.key, b.label]), [['prev', '打开预览站'], ['planok', '方案可以，做原型']]);
    await say(family.owner, id, '方案里月份栏再窄一点', { clientId: family.op() });
    const ok = await family.owner.req('POST', `/api/collab/adv/msg/${plan.body.msgUid}/act`, { json: { key: 'planok' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const t2 = (await family.pm('GET', `/tickets/${a.ticket}`)).body.ticket;
    assert.equal(t2.step, 'proto');
    const planStep = t2.steps.find(s => s.key === 'plan');
    assert.equal(planStep.state, 'done');
    assert.equal(planStep.doneBy, 'owner');
    assert.match(planStep.summary, new RegExp(plan.body.msgUid));
    assert.equal(t2.waitingOn.who, 'advisor');
    assert.equal((await inbox('advisor')).filter(i => i.kind === 'pick' && i.pick.optionKey === 'planok').length, 1);

    // prototype settled: the existing hand ("原型定了") — PM gets the ticket number, all his words and "已确认，直接做"; the prototype step is done
    const fin = await adv('/adv/say', { opId: family.op(), adv: id, text: '原型好了。', buttons: ['hand', 'more'], summary: '按月翻页入口，月份栏窄版' });
    assert.deepEqual(fin.body.adv.buttons.map(b => b.label), ['原型定了，交给 PM', '再改改']);
    const done = await family.owner.req('POST', `/api/collab/adv/msg/${fin.body.msgUid}/act`, { json: { key: 'hand' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const pmItems = await inbox('pm');
    assert.equal(pmItems.length, 1);
    const body = pmItems[0].say.text;
    assert.match(body, new RegExp(`工单 ${a.ticket}`));
    assert.match(body, /已确认，直接做/);
    const all = [...mine, '方案里月份栏再窄一点'];
    for (const w of all) assert.ok(body.includes(w), w);
    assert.ok(!body.includes('/status'));
    assert.match(body, /全部原话（4 条/);
    assert.deepEqual(pmItems[0].ctx.from, { adv: id, kind: 'polish' });
    const t3 = (await family.pm('GET', `/tickets/${a.ticket}`)).body.ticket;
    assert.equal(t3.steps.find(s => s.key === 'proto').state, 'done');
    assert.equal(t3.steps.find(s => s.key === 'trial').state, 'done');
    assert.deepEqual(t3.said, all);
  } finally { family.close(); }
});

test('advisor continue: with the switch empty there is no cont (and a tap on it is refused); planok only in a conversation that came from cont', async () => {
  const { family, adv, boot } = await setup();
  try {
    await boot();
    const { advisor: { id } } = (await family.owner.req('POST', '/api/collab/adv/new', { json: { text: '随便聊聊', clientId: family.op() } })).body;
    const r = await adv('/adv/say', { opId: family.op(), adv: id, text: '要点如下。', buttons: ['hand', 'cont', 'more', 'planok'], summary: '结论' });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.deepEqual(r.body.adv.buttons.map(b => b.key), ['hand', 'more']);
    assert.equal((await family.owner.req('POST', `/api/collab/adv/msg/${r.body.msgUid}/act`, { json: { key: 'cont' } })).status, 400);
    assert.equal((await boot()).advisors.find(a => a.id === id).kind, 'advisor');
    assert.equal((await family.pm('GET', '/tickets')).body.tickets.length, 0);
  } finally { family.close(); }
});

test('advisor continue: a long conversation hands over every word, continuing in further messages instead of cutting', async () => {
  const { family, adv, inbox, boot } = await setup({ collabExtra: { advCont: { projects: ['mini'] } } });
  try {
    await boot();
    await family.pm('POST', '/projects', { opId: family.op(), id: 'mini', name: 'MINI' });
    const words = Array.from({ length: 6 }, (_, i) => `第${i + 1}条：` + '很长的想法'.repeat(300));
    const { advisor: { id } } = (await family.owner.req('POST', '/api/collab/adv/new', { json: { text: words[0], clientId: family.op() } })).body;
    for (const w of words.slice(1)) assert.equal((await say(family.owner, id, w, { clientId: family.op() })).status, 201, w.slice(0, 5));
    const offer = await adv('/adv/say', { opId: family.op(), adv: id, text: '要点。', buttons: ['hand', 'cont'], summary: '长对话' });
    assert.equal((await family.owner.req('POST', `/api/collab/adv/msg/${offer.body.msgUid}/act`, { json: { key: 'cont' } })).status, 200);
    const a = (await boot()).advisors.find(x => x.id === id);
    const t = (await family.pm('GET', `/tickets/${a.ticket}`)).body.ticket;
    assert.ok(t.said.length <= 20);
    assert.ok(t.said.join('\n\n') === words.join('\n\n'), `said ${t.said.length} entries, ${t.said.join('').length} chars`);
    const fin = await adv('/adv/say', { opId: family.op(), adv: id, text: '定了。', buttons: ['hand'], summary: '定' });
    assert.equal((await family.owner.req('POST', `/api/collab/adv/msg/${fin.body.msgUid}/act`, { json: { key: 'hand' } })).status, 200);
    const got = (await inbox('pm')).map(i => i.say.text);
    assert.ok(got.length > 1);
    assert.ok(got.every(x => [...x].length <= 2000));
    const joined = got.join('\n');
    for (const w of words) assert.ok(joined.replace(/\n（续，工单 T-\d+ 他的原话）\n/g, '').includes(w), w.slice(0, 6));
  } finally { family.close(); }
});

test('advisor continue: his words fit the ticket (20 entries of 2000) without a character dropped', () => {
  const w = Array.from({ length: 24 }, (_, i) => `第${i + 1}条` + '想'.repeat(300));
  const p = packSaid(w);
  assert.equal(p.length, 20);
  assert.equal(p.join('\n\n'), w.join('\n\n'));
  const long = packSaid(['长'.repeat(4500)]);
  assert.deepEqual(long.map(x => x.length), [2000, 2000, 500]);
  assert.deepEqual(packSaid(['a', 'b']), ['a', 'b']);
});

test('polishing conversation without a ticket: hand over still goes to the PM, no error', async () => {
  const { family, adv, inbox } = await setup();
  try {
    const a = await family.owner.req('POST', '/api/collab/adv/polish', { json: { title: '新原型' } });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(a.body.advisor.ticket, undefined);
    const fin = await adv('/adv/say', { opId: family.op(), adv: a.body.advisor.id, text: '定稿了。', buttons: ['hand', 'more'], summary: '新原型定稿' });
    const done = await family.owner.req('POST', `/api/collab/adv/msg/${fin.body.msgUid}/act`, { json: { key: 'hand' } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    const pmItems = await inbox('pm');
    assert.match(pmItems[0].say.text, /新原型定稿/);
    assert.doesNotMatch(pmItems[0].say.text, /undefined/);
  } finally { family.close(); }
});

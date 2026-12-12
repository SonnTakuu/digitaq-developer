// T-275：灵感只有一个池子，放在 Sora 服务端，键＝宇点令牌账号的 sub。Developer 不另存，经 core 的灵感远程客户端读写（带他的宇点令牌）。
// 这里只做两件事：把池子里的灵感换成看板原来的灵感形状（前端不用改数据结构），以及把看板上的动作译成池子的状态。
// 池子状态 new/kept/planned/archived ↔ 看板 raw/open/converted/dropped；「叫 PM 做成工单」(asked) 池子里没有这个状态，只在本地记一个标记。
import { AppError } from '../../../../server/errors.mjs';

const BASE = 100000;                       // 看板上的灵感号 I-100007 ＝ 池子里的 7（旧本地灵感是 I-001…，不会撞）
const VIEW_STATE = { new: 'raw', kept: 'open', planned: 'converted', archived: 'dropped' };
const clip = (s, n) => { const a = Array.from(String(s ?? '').replace(/\s+/g, ' ').trim()); return a.length > n ? `${a.slice(0, n).join('')}…` : a.join(''); };
export const isPoolIdea = (kind, id) => kind === 'idea' && /^I-\d{6,}$/.test(String(id));
const uiId = (n) => `I-${BASE + n}`;
const poolId = (id) => {
  const m = /^I-(\d{6,})$/.exec(String(id));
  const n = m ? Number(m[1]) - BASE : 0;
  if (!(n > 0)) throw new AppError(404, 'not_found', '这条灵感不在了');
  return n;
};

export function createIdeaPool({ client, ownerId, store }) {
  const owner = () => {
    const id = ownerId();
    if (!id) throw new AppError(503, 'ideas_down', '灵感暂时取不到');
    return id;
  };
  const askedKey = (uid, id) => `idea-asked:${uid}:${id}`;
  function view(uid, i) {
    const id = uiId(i.id);
    let state = VIEW_STATE[i.status] ?? 'open';
    if ((state === 'raw' || state === 'open') && store.getState(askedKey(uid, id))) state = 'asked';
    const body = i.body || i.summary || i.url || '';
    return { id, project: null, title: i.title || clip(body, 40), text: body, said: [], state, receipt: null,
      tickets: i.plan_ref ? [i.plan_ref] : [], unread: 0, createdBy: 'owner', createdAt: i.created_at, updatedAt: i.updated_at,
      rev: Date.parse(i.updated_at) || 0, summary: i.summary || '', returnedFrom: i.returned_from || null, poolId: i.id };
  }
  // 每个方法第一个参数是谁的池子（本地用户 id）：用户路由传当前会话的人，PM 路由传 owner()；未连宇点令牌的人由客户端回 409，不借别人的令牌。
  const list = async (uid) => {
    const all = (await client().list(uid, { status: 'all' })).map((i) => view(uid, i));
    return { ideas: all.filter((x) => ['raw', 'open', 'asked'].includes(x.state)), droppedIdeas: all.filter((x) => x.state === 'dropped') };
  };
  const raw = async (uid, status) => ({ items: await client().list(uid, { status }) });
  const get = async (uid, id) => view(uid, await client().get(uid, poolId(id)));
  const create = async (uid, { text, clientId }) => view(uid, await client().create(uid, { kind: 'text', body: text, ...(clientId ? { client_id: clientId } : {}) }));
  const createVoice = async (uid, audio) => view(uid, await client().createVoice(uid, audio));
  async function act(uid, id, action) {
    const n = poolId(id);
    if (action === 'make_ticket') { const cur = await client().get(uid, n); store.setState(askedKey(uid, id), Date.now()); return { idea: view(uid, cur), asked: true }; }
    const status = { park: 'kept', restore: 'kept', drop: 'archived' }[action];
    if (!status) throw new AppError(400, 'bad_request', '不认识的动作');
    store.setState(askedKey(uid, id), null);
    return { idea: view(uid, await client().update(uid, n, { status })) };
  }
  // PM 把某条灵感做成了方案卡／工单：池子里记 planned 和工单号
  const plan = async (uid, id, ref) => { store.setState(askedKey(uid, id), null); return view(uid, await client().plan(uid, poolId(id), { ref })); };
  // 打回灵感：先找记着这张工单号的灵感，有就 planned→kept；没有就新记一条（正文用工单标题）。
  async function returnTicket(uid, ticket, { title, note, clientId }) {
    const hit = (await client().list(uid, { status: 'planned' })).find((x) => x.plan_ref === ticket);
    if (hit) return view(uid, await client().returnIdea(uid, hit.id, { note }));
    return view(uid, await client().create(uid, { kind: 'text', body: title, client_id: clientId }));
  }
  return { owner, list, raw, get, create, createVoice, act, plan, returnTicket, uiId, poolId };
}

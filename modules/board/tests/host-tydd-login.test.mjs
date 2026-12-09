// 用 TYDD 登录（server/tydd-login.mjs，login-hub）：对端是 digitaq-core 的提供方，在进程里。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { hostFamily } from './fixtures/host.mjs';
import { createOidcProvider } from '#digitaq-core/oidc/provider.mjs';
import { providerRoutes } from '#digitaq-core/oidc/provider-routes.mjs';
import { AppError } from '#digitaq-core/errors.mjs';

const TY = 'https://tydd.test';
function fakeTydd(origin) {
  const db = new DatabaseSync(':memory:');
  const U = { 1: { id: 1, username: 'owner', displayName: '爸爸', pw: 'tydd-pw-1' }, 2: { id: 2, username: 'kid', displayName: '孩子', pw: 'tydd-pw-2' } };
  const users = { get: (id) => U[id] ?? null };
  const provider = createOidcProvider({ db, issuer: TY, users });
  const dev = provider.registerClient({ clientId: 'dev', name: 'Digitaq Dev', redirectUris: [`${origin}/api/auth/sso/callback`], firstParty: true });
  const sora = provider.registerClient({ clientId: 'sora', name: 'Sora', redirectUris: ['https://sora.test/cb'], firstParty: true });
  const sid = (c) => { const m = /(?:^|;\s*)tsid=(\d+)/.exec(c.req.header('cookie') || ''); return m ? { userId: Number(m[1]) } : null; };
  const session = { current: sid, logout() {}, async login(c, u, p) { const x = Object.values(U).find((v) => v.username === u && v.pw === p); if (!x) throw new AppError(401, 'bad_credentials', '不对'); c.header('set-cookie', `tsid=${x.id}; Path=/`); return x.id; } };
  const app = new Hono();
  app.route('/', providerRoutes({ Hono, provider, session, users }));
  return { app, provider, dev, sora };
}
async function viaTydd(ty, url, [u, p]) {
  const a = new URL(url);
  let r = await ty.app.request(a.pathname + a.search);
  const f = Object.fromEntries([...(await r.text()).matchAll(/name="(rid|csrf)" value="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  r = await ty.app.request('/oauth/login', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...f, username: u, password: p }).toString() });
  r = await ty.app.request(r.headers.get('location'), { headers: { cookie: r.headers.get('set-cookie').split(';')[0] } });
  return new URL(r.headers.get('location'));
}

test('Dev：用 TYDD 登录建号、看板主人绑定后 Sora 能读「分给我的工单」', async () => {
  const keep = { ...process.env };
  const realFetch = globalThis.fetch;
  let ty;
  globalThis.fetch = (url, init = {}) => { const u = new URL(url); const { signal, ...rest } = init; return u.origin === TY ? ty.app.request(u.pathname + u.search, rest) : realFetch(url, init); };
  const probe = await hostFamily({ collab: false }); const origin = probe.config.publicOrigin; probe.close();
  ty = fakeTydd(origin);
  Object.assign(process.env, { DEV_TYDD_URL: TY, DEV_TYDD_LOGIN: 'on', DEV_TYDD_CLIENT_ID: 'dev', DEV_TYDD_CLIENT_SECRET: ty.dev.clientSecret });
  const fam = await hostFamily();
  try {
    assert.deepEqual((await fam.app.request('/api/config').then((r) => r.json())).auth.idps, [{ id: 'tydd', title: '宇点令牌' }]);
    // 孩子第一次用 TYDD 登录：新建普通账号。
    const st = await fam.app.request('/api/auth/sso/tydd/start');
    const back = await viaTydd(ty, st.headers.get('location'), ['kid', 'tydd-pw-2']);
    const cb = await fam.app.request(back.pathname + back.search, { headers: { cookie: st.headers.get('set-cookie').split(';')[0] } });
    assert.equal(cb.headers.get('location'), '/#sso=ok');
    assert.equal(fam.db.prepare("SELECT role FROM user WHERE username='kid'").get().role, 'USER');
    // 看板主人（已用密码登录）绑定 TYDD 的「爸爸」。
    const bind = await fam.owner.req('POST', '/api/auth/sso/tydd/bind');
    const bstate = bind.headers.get('set-cookie').split(';')[0];
    const bb = await viaTydd(ty, bind.body.url, ['owner', 'tydd-pw-1']);
    const bcb = await fam.app.request(bb.pathname + bb.search, { headers: { cookie: `${fam.owner.cookie}; ${bstate}` } });
    assert.equal(bcb.headers.get('location'), '/settings/#sso=bound');
    // 一张在等主人的卡。
    const t = Date.parse('2026-11-30T15:30:00Z');
    fam.db.prepare(`INSERT INTO nweb_collab_project (id, name, sort, created_ms, updated_ms) VALUES ('p1','Sora',0,?,?)`).run(t, t);
    fam.db.prepare(`INSERT INTO nweb_collab_ticket (id,num,project_id,type,flow,title,said,understanding,added,state,depends,reach,lanes,rev,created_ms,updated_ms) VALUES ('t1',401,'p1','feature','std','看一下登录页','','','[]','open','[]','[]','[]',1,?,?)`).run(t, t);
    fam.db.prepare(`INSERT INTO nweb_collab_card (id,num,ticket_id,project_id,kind,body,state,rev,notify,issued_ms) VALUES ('c1',9,'t1','p1','ask','{}','pending',1,'push',?)`).run(t);
    // Sora 拿着 TYDD 发给它的令牌（同一个人、范围 tickets:read）来读。
    const s = await (async () => {
      const u = new URL(`${TY}/oauth/authorize`);
      const verifier = 'v'.repeat(43);
      const { createHash } = await import('node:crypto');
      for (const [k, v] of Object.entries({ response_type: 'code', client_id: 'sora', redirect_uri: 'https://sora.test/cb', scope: 'openid tickets:read', state: 's', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })) u.searchParams.set(k, v);
      const r = await ty.app.request(u.pathname + u.search, { headers: { cookie: 'tsid=1' } });
      const code = new URL(r.headers.get('location')).searchParams.get('code');
      const tk = await ty.app.request('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: 'https://sora.test/cb', code_verifier: verifier, client_id: 'sora', client_secret: ty.sora.clientSecret }).toString() });
      return (await tk.json()).access_token;
    })();
    const due = await fam.app.request('/api/connect/v1/my-due', { headers: { authorization: `Bearer ${s}` } });
    assert.equal(due.status, 200);
    assert.deepEqual((await due.json()).items.map((x) => [x.id, x.title, x.due]), [['T-401', '看一下登录页', '2026-12-01']]);
    assert.equal((await fam.app.request('/api/connect/v1/my-due', { headers: { authorization: 'Bearer x.y.z' } })).status, 401);
  } finally {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
    fam.close();
  }
});

test('Dev：首次用宇点令牌登录，按用户名认出已有账号并绑上（不新建），第二次按 sub 直接进', async () => {
  const keep = { ...process.env };
  const realFetch = globalThis.fetch;
  let ty;
  globalThis.fetch = (url, init = {}) => { const u = new URL(url); const { signal, ...rest } = init; return u.origin === TY ? ty.app.request(u.pathname + u.search, rest) : realFetch(url, init); };
  const probe = await hostFamily({ collab: false }); const origin = probe.config.publicOrigin; probe.close();
  ty = fakeTydd(origin);
  Object.assign(process.env, { DEV_TYDD_URL: TY, DEV_TYDD_LOGIN: 'on', DEV_TYDD_CLIENT_ID: 'dev', DEV_TYDD_CLIENT_SECRET: ty.dev.clientSecret });
  const fam = await hostFamily();
  try {
    const n0 = fam.db.prepare('SELECT count(*) n FROM user').get().n;
    const ownerId = fam.db.prepare("SELECT id FROM user WHERE username='owner'").get().id;
    for (let round = 0; round < 2; round++) {
      const st = await fam.app.request('/api/auth/sso/tydd/start');
      const back = await viaTydd(ty, st.headers.get('location'), ['owner', 'tydd-pw-1']);
      const cb = await fam.app.request(back.pathname + back.search, { headers: { cookie: st.headers.get('set-cookie').split(';')[0] } });
      assert.equal(cb.headers.get('location'), '/#sso=ok');
      assert.equal(fam.db.prepare('SELECT count(*) n FROM user').get().n, n0, '没有新建账号');
      assert.equal(fam.db.prepare('SELECT user_id FROM dq_oidc_link').all().filter((r) => r.user_id === ownerId).length, 1);
    }
  } finally {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
    fam.close();
  }
});

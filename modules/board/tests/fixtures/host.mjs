import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../../../../server/index.mjs';
import { HOST_MIGRATION, migrate, openDb } from '../../../../server/db.mjs';
import { hashPassword } from '../../../../server/password.mjs';
import { migrations } from '../../server/schema.mjs';
import { DEFAULT_CHAT_CONFIG } from '../../../../server/chat/config.mjs';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);

function baseConfig({ dbPath, dataDir, push = false, collab = true, collabExtra = {} } = {}) {
  return {
    port: 0,
    publicOrigin: 'http://board.test',
    cookieSecure: false,
    dbPath,
    dataDir,
    secretKey: randomBytes(32),
    defaultLang: 'zh',
    postVisibility: 'workspace',
    webDir: dataDir,
    slugs: { chat: 'chat' },
    services: { chat: null },
    push: { enabled: push, publicKey: null, privateKey: null, subject: null, allowHosts: [] },
    chat: DEFAULT_CHAT_CONFIG,
    work: { pm: { agent: 'pm', names: { zh: 'PM', en: 'PM', ja: 'PM' }, allowDefault: [1] } },
    collab: { enabled: collab, ownerId: 1, intake: 'inbox', leaseSec: 600, tokens: [], pushMergeSec: 60, ...collabExtra },
  };
}

export function browser(appRef) {
  const getApp = typeof appRef === 'function' ? appRef : () => appRef;
  let cookie = '';
  async function req(method, path, { json, form, headers: extra = {} } = {}) {
    const headers = { ...extra };
    if (cookie) headers.cookie = cookie;
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) body = form;
    const response = await getApp().request(path, { method, headers, body });
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(';');
      const [name, value] = pair.split('=');
      if (name === 'nweb_sid') cookie = value ? `nweb_sid=${value}` : '';
    }
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString('utf8');
    let bodyValue = null;
    try { bodyValue = JSON.parse(text); } catch {}
    return { status: response.status, body: bodyValue, bytes, headers: response.headers };
  }
  return { req, get cookie() { return cookie; } };
}

async function addUser(app, { username, role }) {
  const password = randomBytes(18).toString('base64url');
  const user = await app.store.users.create({
    username,
    displayName: username,
    passwordHash: await hashPassword(password, 4),
    role,
  });
  return { ...user, password };
}

export async function hostFamily({ now = Date.now, pushSend, collab = true, push = false, collabExtra = {}, log } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'digitaq-board-host-'));
  const dataDir = join(root, 'data');
  mkdirSync(dataDir);
  const dbPath = join(root, 'board.db');
  const db = openDb(dbPath);
  migrate(db, [HOST_MIGRATION, ...migrations]);
  const config = baseConfig({ dbPath, dataDir, push, collab, collabExtra });
  let app = createApp({ config, db, now, pushSend, webDir: dataDir, ...(log ? { log } : {}) });
  const users = {
    owner: await addUser(app, { username: 'owner', role: 'admin' }),
    member: await addUser(app, { username: 'member', role: 'user' }),
  };
  const browsers = {
    owner: browser(() => app),
    member: browser(() => app),
  };
  for (const name of Object.keys(browsers)) {
    const result = await browsers[name].req('POST', '/api/auth/signin', {
      json: { username: name, password: users[name].password },
    });
    if (result.status !== 200) throw new Error(`synthetic login failed for ${name}: ${result.status}`);
  }
  let sequence = 0;
  let token = null;
  if (collab) {
    const tokenResult = await browsers.owner.req('POST', '/api/admin/collab/tokens', { json: { label: 'synthetic-test' } });
    if (tokenResult.status !== 201) throw new Error(`synthetic PM token failed: ${tokenResult.status}`);
    token = tokenResult.body.token;
  }
  const pm = async (method, path, body, headers = {}) => {
    if (!token) throw new Error('PM API is unavailable when collaboration is disabled');
    const result = await app.request(`/api/collab/pm${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    let value = null;
    try { value = await result.json(); } catch {}
    return { status: result.status, headers: result.headers, body: value };
  };
  const op = () => `host-${++sequence}-synthetic`;
  const reopen = () => {
    try { app.chat?.transcriber?.stop?.(); } catch {}
    try { app.chatModule?.closeAll?.(); } catch {}
    try { app.collab?.stop?.(); } catch {}
    try { app.hub?.stop?.(); } catch {}
    app = createApp({ config, db, now, pushSend, webDir: dataDir, ...(log ? { log } : {}) });
    return app;
  };
  const close = () => {
    try { app.chat?.transcriber?.stop?.(); } catch {}
    try { app.chatModule?.closeAll?.(); } catch {}
    try { app.collab?.stop?.(); } catch {}
    try { app.hub?.stop?.(); } catch {}
    try { db.close(); } catch {}
    rmSync(root, { recursive: true, force: true });
  };
  const result = { db, config, dataDir, users, b: browsers, owner: browsers.owner, member: browsers.member, token, pm, op, png: PNG, reopen, close };
  Object.defineProperty(result, 'app', { enumerable: true, get: () => app });
  return result;
}

export function say(browserSession, conversationId, text, extra = {}) {
  return browserSession.req('POST', `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
    json: { clientId: `say-${Date.now().toString(36)}-synthetic`, kind: 'text', text, ...extra },
  });
}

export async function uploadChatFile(browserSession, conversationId, bytes, { name = 'synthetic.png', type = 'image/png', kind = 'image' } = {}) {
  const form = new FormData();
  form.set('kind', kind);
  form.set('file', new File([bytes], name, { type }));
  return browserSession.req('POST', `/api/chat/conversations/${encodeURIComponent(conversationId)}/files`, { form });
}

export async function sendVoice(browserSession, conversationId, { bytes = (() => {
  const value = new Uint8Array(4000).fill(7);
  value.set([0x1a, 0x45, 0xdf, 0xa3], 0);
  value.set([119, 101, 98, 109], 20);
  return value;
})(), durationMs = 2000, extra = {} } = {}) {
  const uploaded = await uploadChatFile(browserSession, conversationId, bytes, { name: 'synthetic.webm', type: 'audio/webm;codecs=opus', kind: 'voice' });
  if (uploaded.status !== 201) return uploaded;
  return browserSession.req('POST', `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
    json: { clientId: `voice-${Date.now().toString(36)}-synthetic`, kind: 'voice', fileId: uploaded.body.file.id, voice: { durationMs, waveform: [1, 20, 40, 10] }, ...extra },
  });
}


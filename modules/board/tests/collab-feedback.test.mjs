import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCollabFiles } from '../server/collab/files.mjs';
import { createFeedback } from '../server/collab/feedback.mjs';
import { parseCollabConfig } from '../server/collab/config.mjs';
import { collabCore, seedProject } from './fixtures/collab.mjs';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const SECRET = 'webhook-test-secret';
const EMAIL = 'tester.private@example.com';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'asc-feedback-'));
  const keyFile = join(dir, 'AuthKey_TEST.p8');
  writeFileSync(keyFile, generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const asc = parseCollabConfig({ NWEB_COLLAB: 'on', NWEB_COLLAB_OWNER: '1', NWEB_PM_AGENT: 'pm', NWEB_ASC_KEY_FILE: keyFile, NWEB_ASC_KEY_ID: 'KID', NWEB_ASC_ISSUER: 'ISS',
    NWEB_ASC_APPS: '111:tydd,222:developer', NWEB_ASC_WEBHOOK_SECRET: SECRET }).asc;
  const core = collabCore();
  seedProject(core, 'tydd', 'TYDD'); seedProject(core, 'developer', 'Developer');
  const config = { dataDir: dir, collab: { ownerId: 1, asc } };
  const files = createCollabFiles({ store: core.store, config, inbox: null, chatStore: null });
  const calls = [];
  const submission = (id, extra = {}) => ({ id, type: 'betaFeedbackScreenshotSubmissions', attributes: { createdDate: '2026-11-22T07:00:00Z', comment: '首页打不开。点了没反应', email: EMAIL,
    deviceModel: 'iPhone16,1', devicePlatform: 'IOS', osVersion: '26.1', screenshots: [{ url: 'https://cdn.example/shot1' }] }, relationships: { build: { data: { id: 'b1' } }, tester: { data: { id: 't1' } } }, ...extra });
  const included = [{ type: 'betaTesters', id: 't1', attributes: { firstName: '小明', lastName: '王', email: EMAIL } }];
  const fetch = async (url) => {
    calls.push(url);
    const ok = body => ({ ok: true, status: 200, json: async () => body, arrayBuffer: async () => PNG });
    if (url.includes('cdn.example')) return ok(null);
    if (url.includes('/v1/builds/')) return ok({ data: { attributes: { version: '45' }, relationships: { app: { data: { id: '111' } } } }, included: [{ type: 'preReleaseVersions', attributes: { version: '1.2.3' } }] });
    if (url.includes('/crashLog')) return ok({ data: { attributes: { logText: 'Exception Type: EXC_BAD_ACCESS\nThread 0 Crashed:\n0 App 0x1 main' } } });
    if (url.includes('/apps/111/betaFeedbackScreenshotSubmissions')) return ok({ data: [submission('s1'), submission('s2', { attributes: { ...submission('x').attributes, comment: '' } })], included });
    if (url.includes('/apps/')) return ok({ data: [], included: [] });
    if (url.includes('/betaFeedbackScreenshotSubmissions/')) return ok({ data: submission('s1'), included });
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const feedback = createFeedback({ store: core.store, writer: core.writer, files, config, fetch, now: core.now });
  const sign = raw => `hmacsha256=${createHmac('sha256', SECRET).update(raw).digest('hex')}`;
  const event = id => JSON.stringify({ data: { type: 'betaFeedbackScreenshotSubmissionCreated', id: 'e1', relationships: { instance: { data: { type: 'betaFeedbackScreenshotSubmissions', id } } } } });
  return { core, feedback, calls, sign, event, close() { feedback.stop(); core.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('webhook with a bad or missing signature is rejected and creates nothing', async () => {
  const t = setup();
  try {
    for (const header of [undefined, 'hmacsha256=00', t.sign('other body')]) {
      await assert.rejects(t.feedback.webhook(t.event('s1'), header), error => error.status === 401);
    }
    assert.equal(t.core.db.prepare('SELECT count(*) n FROM nweb_collab_ticket').get().n, 0);
    assert.equal(t.calls.length, 0);
    const ping = JSON.stringify({ data: { type: 'ping' } });
    assert.deepEqual(await t.feedback.webhook(ping, t.sign(ping)), { ok: true, ignored: true });
  } finally { t.close(); }
});

test('a signed feedback event builds one bug ticket, one attachment and one PM inbox item', async () => {
  const t = setup();
  try {
    const raw = t.event('s1');
    const r = await t.feedback.webhook(raw, t.sign(raw));
    const ticket = t.core.service.ticketView(r.ticket, { detail: true });
    assert.equal(ticket.project, 'tydd');
    assert.equal(ticket.type, 'bug');
    assert.equal(ticket.app, 'TYDD');   // T-333: the App is the watched project's name
    assert.equal(ticket.screen, null);
    assert.equal(ticket.title, '首页打不开');
    assert.match(ticket.understanding, /iPhone16,1 · IOS 26\.1/);
    assert.match(ticket.understanding, /1\.2\.3（build 45）/);
    assert.match(ticket.understanding, /家人反馈（TestFlight） · 小/);
    assert.equal(ticket.files.length, 1);
    const inbox = t.core.db.prepare('SELECT kind,ctx FROM nweb_collab_inbox').all();
    assert.deepEqual(inbox.map(i => i.kind), ['feedback']);
    assert.equal(JSON.parse(inbox[0].ctx).id, ticket.id);
    // the same event again (Apple resend) and the poll both find it already handled
    assert.equal((await t.feedback.webhook(raw, t.sign(raw))).ticket, null);
    assert.equal(await t.feedback.poll(), 1);   // only s2 is new
    assert.equal(await t.feedback.poll(), 0);
    assert.equal(t.core.db.prepare('SELECT count(*) n FROM nweb_collab_ticket').get().n, 2);
    assert.equal(t.core.db.prepare('SELECT count(*) n FROM nweb_collab_inbox').get().n, 2);
  } finally { t.close(); }
});

test('the tester email and last name never reach the database', async () => {
  const t = setup();
  try {
    await t.feedback.poll();
    const dump = ['nweb_collab_ticket', 'nweb_collab_inbox', 'nweb_collab_event', 'nweb_collab_state', 'nweb_collab_file']
      .map(table => JSON.stringify(t.core.db.prepare(`SELECT * FROM ${table}`).all())).join('\n');
    assert.ok(dump.includes('s1'));
    assert.ok(!dump.includes('tester.private') && !dump.includes('example.com') && !dump.includes('王'));
  } finally { t.close(); }
});

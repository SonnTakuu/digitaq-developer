import { createHmac, createPrivateKey, sign, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { AppError } from '../../../../server/errors.mjs';
import { sniff } from '../store/filetype.mjs';
import { redactText } from '../work/redact.mjs';

// TestFlight feedback -> one bug ticket + one PM inbox item (T-080).
// https://developer.apple.com/documentation/appstoreconnectapi/configuring-webhook-notifications
const KINDS = { screenshot: 'betaFeedbackScreenshotSubmissions', crash: 'betaFeedbackCrashSubmissions' };
const EVENTS = { betaFeedbackScreenshotSubmissionCreated: 'screenshot', betaFeedbackCrashSubmissionCreated: 'crash' };
const FROM = '家人反馈（TestFlight）';
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

export function crashSummary(log) {
  const lines = String(log ?? '').split('\n');
  const head = lines.filter(l => /^(Exception Type|Exception Codes|Exception Reason|Termination Reason|Triggered by Thread)/.test(l)).slice(0, 6);
  const i = lines.findIndex(l => /^Thread \d+ Crashed/.test(l));
  const rest = i < 0 ? [] : lines.slice(i, i + 9);
  return [...head, ...rest].join('\n') || lines.slice(0, 15).join('\n');
}

export function createFeedback({ store, writer, files, config, fetch = globalThis.fetch, log = () => {}, now = Date.now }) {
  const asc = config.collab?.asc;
  const inflight = new Set();
  const builds = new Map();
  let jwt = null, jwtUntil = 0, timer = null;
  const clean = (v, max) => redactText(String(v ?? ''), { max }).trim();

  function token() {
    if (jwt && now() < jwtUntil) return jwt;
    const iat = Math.floor(now() / 1000);
    const input = `${b64({ alg: 'ES256', kid: asc.keyId, typ: 'JWT' })}.${b64({ iss: asc.issuer, iat, exp: iat + 1200, aud: 'appstoreconnect-v1' })}`;
    const key = createPrivateKey(readFileSync(asc.keyFile));
    jwt = `${input}.${sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    jwtUntil = now() + 600_000;
    return jwt;
  }
  async function get(path) {
    const res = await fetch(`${asc.api}${path}`, { headers: { authorization: `Bearer ${token()}` } });
    if (!res.ok) throw new Error(`App Store Connect ${res.status} ${path.split('?')[0].replace(/[A-Za-z0-9_-]{16,}/g, ':id')}`);
    return res.json();
  }
  async function build(id) {
    if (!id) return {};
    if (!builds.has(id)) {
      const doc = await get(`/v1/builds/${id}?include=preReleaseVersion,app`);
      builds.set(id, { build: doc.data.attributes.version, version: doc.included?.find(x => x.type === 'preReleaseVersions')?.attributes.version,
        appId: doc.data.relationships?.app?.data?.id ?? doc.included?.find(x => x.type === 'apps')?.id });
    }
    return builds.get(id);
  }
  async function image(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`screenshot download ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const type = sniff(bytes);
    return ['image/png', 'image/jpeg', 'image/webp'].includes(type) ? { bytes, type } : null;
  }

  // data = one submission resource from the API; included = its included resources; appId known when polling.
  async function ingest(kind, data, included = [], appId = null) {
    const key = `asc-fb:${data.id}`;
    if (store.getState(key) || inflight.has(key)) return null;
    inflight.add(key);
    try {
      const a = data.attributes ?? {};
      const b = await build(data.relationships?.build?.data?.id ?? included.find(x => x.type === 'builds')?.id);
      const project = asc.apps.get(appId ?? b.appId);
      if (!project) return null;
      const tester = included.find(x => x.type === 'betaTesters')?.attributes;
      const initial = [...String(tester?.firstName || tester?.lastName || '')][0];
      const text = clean(a.comment, 2000);
      const shots = kind === 'screenshot' ? (await Promise.all((a.screenshots ?? []).map(s => image(s.url)))).filter(Boolean) : [];
      const crash = kind === 'crash'
        ? clean(crashSummary((await get(`/v1/betaFeedbackCrashSubmissions/${data.id}/crashLog`).catch(() => null))?.data?.attributes?.logText), 1000) : '';
      const title = [...(text.split(/[。！？!?.\n]/).find(s => s.trim()) ?? '').trim()].slice(0, 60).join('') || (kind === 'crash' ? 'TestFlight 崩溃反馈' : 'TestFlight 截图反馈');
      const body = [`${FROM}${initial ? ` · ${clean(initial, 4)}` : ''}`,
        `设备：${clean(a.deviceModel, 60)} · ${clean(a.devicePlatform, 20)} ${clean(a.osVersion, 30)}`,
        `App：${b.version ? `${clean(b.version, 30)}（build ${clean(b.build, 30)}）` : `build ${clean(b.build, 30)}`}`,
        `时间：${clean(a.createdDate, 40)}`, `反馈原文：${text || '（没写文字）'}`,
        shots.length ? `截图：${shots.length} 张，见工单附件` : null, crash ? `崩溃摘要：\n${crash}` : null].filter(Boolean).join('\n');
      return store.tx(() => {
        if (store.getState(key)) return null;
        // T-333: the App the report is about is the watched project (its display name, capped like the field).
        const app = [...(store.db.prepare('SELECT name FROM nweb_collab_project WHERE id=?').get(project)?.name || project)].slice(0, 40).join('');
        const { ticket } = writer.ticket(null, { project, type: 'bug', title, source: 'external', app, understanding: [...body].slice(0, 2000).join('') }, true);
        shots.forEach((s, i) => files.put(s.bytes, s.type, `screenshot-${i + 1}.${s.type.split('/')[1]}`, ticket.id));
        store.setState(key, ticket.id);
        store.enqueue({ kind: 'feedback', dedupe: key, ctx: { kind: 'ticket', id: ticket.id }, payload: { feedback: { source: 'testflight', type: kind, project, ticket: ticket.id, from: FROM } } });
        return ticket.id;
      });
    } finally { inflight.delete(key); }
  }

  function verify(raw, header) {
    const want = Buffer.from(createHmac('sha256', asc.webhookSecret).update(raw).digest('hex'));
    const got = Buffer.from(String(header ?? '').replace(/^hmacsha256=/, ''));
    return got.length === want.length && timingSafeEqual(got, want);
  }
  async function webhook(raw, header) {
    if (!verify(raw, header)) throw new AppError(401, 'bad_signature', '签名不对');
    let event;
    try { event = JSON.parse(raw).data; } catch { throw new AppError(400, 'bad_request', '请求格式不对'); }
    const kind = EVENTS[event?.type];
    const id = event?.relationships?.instance?.data?.id;
    if (!kind || typeof id !== 'string') return { ok: true, ignored: true };
    const doc = await get(`/v1/${KINDS[kind]}/${encodeURIComponent(id)}?include=build,tester`);
    return { ok: true, ticket: await ingest(kind, doc.data, doc.included) };
  }
  async function poll() {
    let created = 0;
    for (const [appId] of asc.apps) for (const kind of Object.keys(KINDS)) {
      try {
        const doc = await get(`/v1/apps/${appId}/${KINDS[kind]}?sort=-createdDate&limit=50&include=build,tester`);
        for (const item of doc.data) if (await ingest(kind, item, doc.included, appId)) created++;
      } catch (error) { log(`testflight feedback poll failed: ${error.message}`); }
    }
    return created;
  }
  if (asc && asc.pollSec) {
    timer = setInterval(poll, asc.pollSec * 1000);
    timer.unref?.();
  }
  return { webhookEnabled: Boolean(asc?.webhookSecret), webhook, poll, ingest, stop: () => clearInterval(timer) };
}

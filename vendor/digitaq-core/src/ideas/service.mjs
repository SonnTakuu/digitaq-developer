// 灵感池的服务（T-275）。只在宿主（Sora 服务端）跑；Developer 经 client.mjs 远程调同名方法。
// 每个方法第一个参数是 sub（宇点令牌账号），只碰这个人的行。整理（转文字、起标题）照 Sora 原做法：先原样存下立刻返回，
// 后台转文字、交助手整理；失败按退避重试（1、2、5、15、30、60 分钟，最多 6 次）。
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { AppError } from '../errors.mjs';
import { ensureIdeasSchema } from './schema.mjs';
import { fetchPage, ideaPrompt, cleanIdeaReply } from './ai.mjs';

export const MAX_AUDIO = 25 * 1024 * 1024;
const RETRY_MIN = [1, 2, 5, 15, 30, 60];
const MAX_TRIES = RETRY_MIN.length;
export const AUDIO_EXT = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac' };
const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const PLAN_REF = /^[A-Za-z]{1,8}-\d{1,8}$/;

const iso = () => new Date().toISOString();
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const bad = (m) => new AppError(400, 'bad_request', m);
const notFound = () => new AppError(404, 'not_found', '找不到这条灵感');
const transition = (m) => new AppError(409, 'bad_transition', m);
const clip = (s, n) => [...String(s ?? '')].slice(0, n).join('');
/** 录音按账号分目录；sub 不直接当目录名（可能带任意字符），取散列。 */
export const subDir = (sub) => createHash('sha256').update(String(sub)).digest('hex').slice(0, 16);

export const presentIdea = (r) => r && {
  id: r.id, kind: r.kind, title: r.title, summary: r.summary, body: r.body, url: r.url, tags: json(r.tags, []),
  has_audio: Boolean(r.audio_path), status: r.status, plan_ref: r.plan_ref, returned_from: r.returned_from, return_note: r.return_note,
  insight: json(r.insight, {}), ai_state: r.ai_state, ai_error: r.ai_error, stt_state: r.stt_state, created_at: r.created_at, updated_at: r.updated_at,
};

/** 没起标题前先用原文开头顶着（取前 18 字）。 */
export function fallbackTitle(kind, body, url) {
  if (kind === 'link' && url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { /* fall through */ } }
  const t = clip(String(body || '').replace(/\s+/g, ' ').trim(), 18);
  return t || (kind === 'voice' ? '一段录音' : '一条灵感');
}

function normalizeUrl(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 2000) throw bad('网址不对');
  let u;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { throw bad('网址不对'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !u.hostname.includes('.')) throw bad('网址不对');
  return u.toString();
}

// ask({ sub, text, context, mode:'idea' }) → { data }；stt() → { available, transcribe({bytes, mime}) → {text} }（core push/stt 的 createStt）。
export function createIdeas({ db, dataDir, ask = null, stt = () => ({ available: false }), page = fetchPage, log = () => {}, now = () => Date.now() }) {
  ensureIdeasSchema(db);
  const audioRoot = resolve(dataDir || '.', 'ideas-audio');
  const ownerKey = (sub) => { const s = typeof sub === 'string' ? sub.trim() : ''; if (!s) throw new AppError(401, 'unauthenticated', '请先登录'); return s; };
  const own = (sub, id) => {
    const r = db.prepare('SELECT * FROM dq_idea WHERE id=? AND owner_sub=?').get(id, ownerKey(sub));
    if (!r) throw notFound();
    return r;
  };
  const set = (id, fields) => {
    const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
    if (!entries.length) return;
    db.prepare(`UPDATE dq_idea SET ${entries.map(([k]) => `${k}=?`).join(',')}, updated_at=? WHERE id=?`).run(...entries.map(([, v]) => v), iso(), id);
  };
  const running = new Set();
  const clientId = (v) => { if (v === undefined || v === null || v === '') return null; if (typeof v !== 'string' || !CLIENT_ID.test(v)) throw bad('client_id 不对'); return v; };
  const byClient = (sub, cid) => (cid ? db.prepare('SELECT id FROM dq_idea WHERE owner_sub=? AND client_id=?').get(sub, cid)?.id : null);

  const service = {
    /** status：active（默认，new＋kept）| planned | archived | all */
    list(sub, { status = 'active' } = {}) {
      const where = { all: '', planned: "AND status='planned'", archived: "AND status='archived'" }[status] ?? "AND status IN ('new','kept')";
      return db.prepare(`SELECT * FROM dq_idea WHERE owner_sub=? ${where} ORDER BY created_at DESC, id DESC LIMIT 500`).all(ownerKey(sub)).map(presentIdea);
    },
    get(sub, id) { return presentIdea(own(sub, id)); },
    /** 记一条文字或网址：{ kind?:'text'|'link', body?, url?, client_id? }。同一 client_id 重发回同一条。 */
    create(sub, b = {}) {
      sub = ownerKey(sub);
      const cid = clientId(b.client_id);
      const seen = byClient(sub, cid);
      if (seen) return service.get(sub, seen);
      const kind = b.kind ?? (b.url ? 'link' : 'text');
      if (!['text', 'link'].includes(kind)) throw bad('kind 只能是 text 或 link（录音走 createVoice）');
      const body = typeof b.body === 'string' ? b.body.trim() : '';
      if (body.length > 20000) throw bad('写得太长了');
      let url = null;
      if (kind === 'link') url = normalizeUrl(b.url ?? body);
      else if (!body) throw bad('写点什么再存');
      const text = kind === 'link' && body === url ? '' : body;
      const r = db.prepare('INSERT INTO dq_idea (owner_sub, kind, title, body, url, client_id) VALUES (?,?,?,?,?,?)').run(sub, kind, fallbackTitle(kind, text, url), text, url, cid);
      const id = Number(r.lastInsertRowid);
      service.kick(id);
      return service.get(sub, id);
    },
    /** 记一段录音：{ bytes: Uint8Array, mime: 'audio/…', clientId? }。服务器能转文字就后台转，转不了 stt_state='browser'，等网页用听写补正文（update body）。 */
    createVoice(sub, { bytes, mime, clientId: rawClient }) {
      sub = ownerKey(sub);
      const cid = clientId(rawClient);
      const seen = byClient(sub, cid);
      if (seen) return service.get(sub, seen);
      if (!bytes?.byteLength) throw bad('录音是空的');
      if (bytes.byteLength > MAX_AUDIO) throw new AppError(413, 'too_large', '录音太长了');
      const ext = AUDIO_EXT[mime] || 'bin';
      const rel = join(subDir(sub), `${Date.now()}-${randomBytes(6).toString('hex')}.${ext}`);
      mkdirSync(join(audioRoot, subDir(sub)), { recursive: true });
      writeFileSync(join(audioRoot, rel), bytes, { mode: 0o600 });
      const canStt = stt().available;
      const r = db.prepare("INSERT INTO dq_idea (owner_sub, kind, title, audio_path, stt_state, client_id) VALUES (?, 'voice', ?, ?, ?, ?)").run(sub, '一段录音', rel, canStt ? 'pending' : 'browser', cid);
      const id = Number(r.lastInsertRowid);
      if (canStt) service.kick(id);
      return service.get(sub, id);
    },
    /** 改：{ title, summary, body, tags, status }；status 只能是 new／kept／archived，planned 的要先 returnIdea。 */
    update(sub, id, b = {}) {
      const row = own(sub, id);
      const f = {};
      if (b.title !== undefined) { const t = typeof b.title === 'string' ? b.title.trim() : ''; if (!t || t.length > 80) throw bad('标题要 1 到 80 个字'); f.title = t; f.edited = 1; }
      if (b.summary !== undefined) { if (typeof b.summary !== 'string' || b.summary.length > 600) throw bad('摘要不对'); f.summary = b.summary.trim(); f.edited = 1; }
      if (b.body !== undefined) { if (typeof b.body !== 'string' || b.body.length > 20000) throw bad('正文不对'); f.body = b.body.trim(); }
      if (b.tags !== undefined) {
        if (!Array.isArray(b.tags) || b.tags.length > 8 || b.tags.some((t) => typeof t !== 'string' || !t.trim() || t.length > 16)) throw bad('标签不对');
        f.tags = JSON.stringify([...new Set(b.tags.map((t) => t.trim()))]);
      }
      if (b.status !== undefined) {
        if (!['new', 'kept', 'archived'].includes(b.status)) throw bad('状态只能是 new、kept、archived（做成方案用 plan）');
        if (row.status === 'planned') throw transition('已经做成方案了，先打回灵感');
        f.status = b.status;
      }
      set(id, f);
      // 录音在服务器转不了文字时，网页用浏览器听写补上正文，补上后接着整理。
      if (f.body && row.kind === 'voice' && !row.body && row.ai_state !== 'done') { set(id, { stt_state: row.stt_state === 'done' ? 'done' : 'browser', ai_tries: 0, ai_next_at: null, ai_state: 'pending' }); service.kick(id); }
      return service.get(sub, id);
    },
    remove(sub, id) {
      const row = own(sub, id);
      db.prepare('DELETE FROM dq_idea WHERE id=? AND owner_sub=?').run(id, row.owner_sub);
      if (row.audio_path) { try { rmSync(service.audioFile(row.audio_path), { force: true }); } catch { /* already gone */ } }
      return { ok: true, id };
    },
    /** PM 做成了方案卡：{ ref: 'T-275' }。new／kept → planned。 */
    plan(sub, id, { ref } = {}) {
      const row = own(sub, id);
      if (typeof ref !== 'string' || !PLAN_REF.test(ref.trim())) throw bad('工单号不对（如 T-275）');
      if (!['new', 'kept'].includes(row.status)) throw transition(row.status === 'planned' ? `已经做成方案了（${row.plan_ref}）` : '归档的灵感先放回再做方案');
      set(id, { status: 'planned', plan_ref: ref.trim(), returned_from: null, return_note: '' });
      return service.get(sub, id);
    },
    /** 打回灵感：planned → kept，记下从哪张工单打回（returned_from＝原 plan_ref）和一句话 note。 */
    returnIdea(sub, id, { note = '' } = {}) {
      const row = own(sub, id);
      if (row.status !== 'planned') throw transition('只有做成方案的灵感能打回');
      if (typeof note !== 'string' || note.length > 200) throw bad('打回的话最多 200 字');
      set(id, { status: 'kept', returned_from: row.plan_ref, plan_ref: null, return_note: note.trim() });
      return service.get(sub, id);
    },
    retry(sub, id) {
      const row = own(sub, id);
      if (row.ai_state === 'done') set(id, { ai_state: 'pending' });
      set(id, { ai_tries: 0, ai_next_at: null, ai_error: '' });
      service.kick(id);
      return service.get(sub, id);
    },
    audioFile(rel) {
      const file = resolve(audioRoot, rel);
      if (!file.startsWith(audioRoot + sep)) throw notFound();
      return file;
    },
    audio(sub, id) {
      const row = own(sub, id);
      if (!row.audio_path) throw notFound();
      const file = service.audioFile(row.audio_path);
      if (!existsSync(file)) throw notFound();
      const ext = row.audio_path.split('.').pop();
      const mime = Object.entries(AUDIO_EXT).find(([, e]) => e === ext)?.[0] || 'application/octet-stream';
      return { bytes: readFileSync(file), mime };
    },
    meta() { return { stt: Boolean(stt().available) }; },

    /** 在后台整理一条（同一条不并发）。 */
    kick(id) {
      if (running.has(id)) return;
      running.add(id);
      queueMicrotask(() => service.process(id).catch((e) => log(`ideas: process ${id} failed: ${e?.name || 'error'} ${e?.message}`)).finally(() => running.delete(id)));
    },
    async process(id) {
      let row = db.prepare('SELECT * FROM dq_idea WHERE id=?').get(id);
      if (!row || row.ai_state === 'done') return;
      const tries = row.ai_tries + 1;
      const later = (message) => {
        const next = tries >= MAX_TRIES ? null : new Date(now() + RETRY_MIN[Math.min(tries, MAX_TRIES) - 1] * 60_000).toISOString();
        set(id, { ai_state: 'failed', ai_tries: tries, ai_error: clip(message, 200), ai_next_at: next });
      };
      // 1. 录音先转文字
      if (row.kind === 'voice' && !row.body) {
        const engine = stt();
        if (!engine.available || !row.audio_path) { set(id, { stt_state: 'browser' }); return; }
        try {
          const { bytes, mime } = service.audio(row.owner_sub, id);
          const { text } = await engine.transcribe({ bytes, mime });
          const body = String(text || '').trim();
          if (!body) { set(id, { stt_state: 'failed' }); later('没听清这段录音'); return; }
          set(id, { body, stt_state: 'done', title: row.edited ? undefined : fallbackTitle('voice', body) });
          row = db.prepare('SELECT * FROM dq_idea WHERE id=?').get(id);
        } catch { set(id, { stt_state: 'failed' }); later('这段录音没转成文字，稍后再试'); return; }
      }
      if (!ask) { later('还没接上助手'); return; }
      // 2. 交助手整理
      const pageInfo = row.kind === 'link' && row.url ? await page(row.url).catch(() => null) : null;
      let result;
      try {
        const { data } = await ask({ sub: row.owner_sub, text: ideaPrompt(row, pageInfo), context: { screen: 'ideas' }, mode: 'idea' });
        result = cleanIdeaReply(data, { kind: row.kind });
      } catch (error) {
        later(error instanceof AppError ? error.message : '这次没能整理');
        return;
      }
      if (!result) { later('这次的回答格式不对'); return; }
      const current = db.prepare('SELECT * FROM dq_idea WHERE id=?').get(id);
      if (!current) return;
      if (pageInfo && current.kind === 'link' && !current.body) result.insight.page_title = pageInfo.title;
      set(id, {
        title: current.edited ? undefined : result.title,
        summary: current.edited ? undefined : result.summary,
        tags: JSON.stringify(result.tags),
        insight: JSON.stringify(result.insight),
        ai_state: 'done', ai_tries: tries, ai_error: '', ai_next_at: null,
      });
    },
    /** 到点该重试的那几条。 */
    due() {
      return db.prepare("SELECT id FROM dq_idea WHERE ai_state IN ('pending','failed') AND ai_tries < ? AND (ai_next_at IS NULL OR ai_next_at <= ?) AND NOT (kind='voice' AND body='' AND stt_state='browser') ORDER BY id LIMIT 5").all(MAX_TRIES, new Date(now()).toISOString()).map((r) => r.id);
    },
    sweep() { for (const id of service.due()) service.kick(id); },
    start(intervalMs = 60_000) {
      const first = setTimeout(() => service.sweep(), 15_000);
      const timer = setInterval(() => service.sweep(), intervalMs);
      first.unref?.(); timer.unref?.();
      return () => { clearTimeout(first); clearInterval(timer); };
    },
  };
  return service;
}

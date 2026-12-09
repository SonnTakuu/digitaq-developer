// 日程附件（PDF、图片等）：文件存在宿主附件存储里（与任务附件同一处、同一套类型判断与 30MB 上限），
// 表 sora_event_attachments 记归属。删附件／删日程时，没有别的日程再引用这份文件才删文件
// （「这次及以后」拆规则时两条会共用同一份）。
import { AppError } from '../errors.mjs';
import { decideType, sanitizeFilename } from '../app-base/filetype.mjs';

export const MAX_EVENT_ATTACHMENT = 30 * 1024 * 1024;
export const MAX_EVENT_ATTACHMENTS = 50;
const iso = () => new Date().toISOString();
const notFound = () => new AppError(404, 'not_found', '找不到这一项');

export const attachmentView = (r) => r && { id: r.id, event_id: r.event_id, filename: r.filename, type: r.type, size: r.size, uid: r.attachment_uid, source: r.source, created_at: r.created_at,
  url: `/api/sora/events/${r.event_id}/attachments/${r.id}` };

export function createEventAttachments({ db, files: getFiles, ownEvent }) {
  const files = () => (typeof getFiles === 'function' ? getFiles() : getFiles);
  const dropFile = (uid) => {
    const f = files();
    if (!f || db.prepare('SELECT 1 FROM sora_event_attachments WHERE attachment_uid=?').get(uid) || db.prepare("SELECT 1 FROM sqlite_master WHERE name='sora_task_attachments'").get() && db.prepare('SELECT 1 FROM sora_task_attachments WHERE attachment_uid=?').get(uid)) return;
    try { f.remove(uid); } catch { /* 文件已不在 */ }
  };
  const api = {
    list: (owner, eventId) => { ownEvent(owner, eventId); return db.prepare('SELECT * FROM sora_event_attachments WHERE event_id=? AND owner_user_id=? ORDER BY id').all(eventId, owner).map(attachmentView); },
    rows: (eventId) => db.prepare('SELECT * FROM sora_event_attachments WHERE event_id=? ORDER BY id').all(eventId),
    get(owner, eventId, id) { const r = db.prepare('SELECT * FROM sora_event_attachments WHERE id=? AND event_id=? AND owner_user_id=?').get(id, eventId, owner); if (!r) throw notFound(); return r; },
    add(owner, eventId, { bytes, filename, claimed, template, source = 'manual' }) {
      ownEvent(owner, eventId);
      const f = files();
      if (!f) throw new AppError(503, 'no_files', '附件存储没有配置');
      if (!bytes?.length || bytes.length > MAX_EVENT_ATTACHMENT) throw new AppError(413, 'too_large', '附件太大了（最多 30MB）');
      if (db.prepare('SELECT count(*) n FROM sora_event_attachments WHERE event_id=?').get(eventId).n >= MAX_EVENT_ATTACHMENTS) throw new AppError(400, 'bad_request', `一个日程最多 ${MAX_EVENT_ATTACHMENTS} 个附件`);
      const name = sanitizeFilename(filename || 'file.bin', claimed || 'application/octet-stream');
      const type = decideType({ claimed: claimed || 'application/octet-stream', filename: name, bytes });
      if (!type) throw new AppError(400, 'unsupported_type', '不支持这个文件类型');
      const a = f.create({ creatorId: owner, filename: name, type, bytes, template });
      const r = db.prepare('INSERT INTO sora_event_attachments (owner_user_id,event_id,attachment_uid,filename,type,size,source,created_at) VALUES (?,?,?,?,?,?,?,?)').run(owner, eventId, a.uid, name, type, bytes.length, source, iso());
      return attachmentView(db.prepare('SELECT * FROM sora_event_attachments WHERE id=?').get(Number(r.lastInsertRowid)));
    },
    remove(owner, eventId, id) {
      const r = api.get(owner, eventId, id);
      db.prepare('DELETE FROM sora_event_attachments WHERE id=?').run(id);
      dropFile(r.attachment_uid);
      return { ok: true };
    },
    /** 删日程时：附件行全删，没人再引用的文件一并删。 */
    removeAll(owner, eventId) {
      const rows = db.prepare('SELECT attachment_uid FROM sora_event_attachments WHERE event_id=? AND owner_user_id=?').all(eventId, owner);
      db.prepare('DELETE FROM sora_event_attachments WHERE event_id=? AND owner_user_id=?').run(eventId, owner);
      for (const r of rows) dropFile(r.attachment_uid);
    },
    /** 拆规则时新的一条也挂上同样的附件（同一份文件）。 */
    copy(owner, fromId, toId) {
      db.prepare('INSERT INTO sora_event_attachments (owner_user_id,event_id,attachment_uid,filename,type,size,source,created_at) SELECT owner_user_id, ?, attachment_uid, filename, type, size, source, created_at FROM sora_event_attachments WHERE event_id=? AND owner_user_id=?').run(toId, fromId, owner);
    },
    files,
  };
  return api;
}

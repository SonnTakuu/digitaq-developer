import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, unlinkSync, createReadStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { AppError } from '../../../../server/errors.mjs';
import { sniff, sanitizeFilename } from '../store/filetype.mjs';
import { missing, badField } from './views.mjs';
import { scanSecrets, text } from './validate.mjs';

export const FILE_LIMIT = 10 * 1024 * 1024;
export function createCollabFiles({ store, config, inbox, chatStore }) {
  const { db, now } = store;
  const root = resolve(join(config.dataDir, 'collab'));
  function put(bytes, claimed, name = 'screenshot.png', ticketId = null) {
    if (bytes.length > FILE_LIMIT) throw new AppError(413, 'too_large', '图片最多 10 MiB');
    const type = sniff(bytes);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(type) || claimed !== type) throw badField('file', '只接受内容类型一致的 PNG/JPEG/WebP');
    text(name, 'name', 200, true); scanSecrets(name, 'name');
    const id = `cf_${randomBytes(16).toString('hex')}`;
    mkdirSync(root, { recursive: true });
    const path = join(root, id);
    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
    try {
      db.prepare('INSERT INTO nweb_collab_file(id,name,type,size,path,created_ms,ticket_id) VALUES(?,?,?,?,?,?,?)').run(id, sanitizeFilename(name, type), type, bytes.length, path, now(), ticketId);
    } catch (error) { unlinkSync(path); throw error; }
    return { fileId: id, name: sanitizeFilename(name, type), size: bytes.length, type };
  }
  function owner(id) {
    const r = db.prepare('SELECT * FROM nweb_collab_file WHERE id=?').get(id);
    // Secret files are never shown back to the Owner.
    if (!r || r.secret || !resolve(r.path).startsWith(`${root}/`)) throw missing();
    try { return { bytes: readFileSync(r.path), type: r.type, name: r.name, upload: r.card_id != null }; } catch { throw missing(); }
  }
  const inside = path => resolve(path).startsWith(`${root}/`);
  function drop(path) {
    if (!inside(path)) return;
    try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // Files uploaded on a card (reply mode upload): any type, limited by the card's accept list; stored 0600 under the collab root.
  function saveUploads(cardId, list) {
    const row = db.prepare('SELECT * FROM nweb_collab_card WHERE id=?').get(cardId);
    if (!row) throw missing();
    const reply = JSON.parse(row.body).reply;
    if (row.state !== 'pending' || reply?.mode !== 'upload') throw new AppError(409, 'card_not_pending', '这张卡现在不收文件');
    if (!list.length || list.length > reply.max) throw badField('files', `需要 1–${reply.max} 个文件`);
    const saved = [];
    try {
      for (const { name, bytes } of list) {
        const clean = sanitizeFilename(name, 'application/octet-stream');
        const ext = /\.[A-Za-z0-9]{1,10}$/.exec(clean)?.[0].toLowerCase();
        if (reply.accept.length && !reply.accept.includes(ext)) throw badField('files', `只收 ${reply.accept.join(' ')}`);
        if (!bytes.length) throw badField('files', '文件是空的');
        if (bytes.length > FILE_LIMIT) throw new AppError(413, 'too_large', '文件最多 10 MiB');
        const sniffed = sniff(bytes);
        const type = ['image/png', 'image/jpeg', 'image/webp'].includes(sniffed) ? sniffed : 'application/octet-stream';
        const id = `cf_${randomBytes(16).toString('hex')}`;
        mkdirSync(root, { recursive: true });
        const path = join(root, id);
        writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
        saved.push({ id, path });
        db.prepare('INSERT INTO nweb_collab_file(id,name,type,size,path,created_ms,card_id,secret) VALUES(?,?,?,?,?,?,?,?)').run(id, clean, type, bytes.length, path, now(), cardId, reply.secret ? 1 : 0);
      }
    } catch (error) { discard(saved.map(f => f.id)); throw error; }
    return saved.map(f => f.id);
  }
  function discard(ids) {
    for (const id of ids) {
      const r = db.prepare('SELECT path FROM nweb_collab_file WHERE id=?').get(id);
      db.prepare('DELETE FROM nweb_collab_file WHERE id=?').run(id);
      drop(r?.path ?? join(root, id));
    }
  }
  // PM acked a card reply: delete its secret files (database row and disk), mark them deleted in the inbox item and the card.
  store.onReplyAck = r => {
    const payload = JSON.parse(r.payload), gone = [];
    for (const f of payload.reply?.files ?? []) {
      if (!f.secret || f.deleted) continue;
      const file = db.prepare('SELECT path FROM nweb_collab_file WHERE id=?').get(f.id);
      db.prepare('DELETE FROM nweb_collab_file WHERE id=?').run(f.id);
      if (file) store.afterCommit(() => drop(file.path));
      f.deleted = true;
      gone.push(f.name);
    }
    if (!gone.length) return gone;
    db.prepare('UPDATE nweb_collab_inbox SET payload=? WHERE seq=?').run(JSON.stringify(payload), r.seq);
    const cardId = JSON.parse(r.ctx).id;
    const card = db.prepare('SELECT answer FROM nweb_collab_card WHERE id=?').get(cardId);
    const answer = JSON.parse(card.answer);
    for (const f of answer.files ?? []) if (f.secret) f.deleted = true;
    db.prepare('UPDATE nweb_collab_card SET answer=? WHERE id=?').run(JSON.stringify(answer), cardId);
    return gone;
  };
  function attachment(seq, n) {
    const item = inbox.get(seq).item;
    if (item.kind === 'card_reply') {
      const f = /^\d{1,2}$/.test(String(n)) ? item.reply?.files?.find(x => x.n === Number(n)) : null;
      const r = f && !f.deleted ? db.prepare('SELECT * FROM nweb_collab_file WHERE id=? AND card_id=?').get(f.id, item.ctx.id) : null;
      if (!r || !inside(r.path)) throw missing();
      return { opened: { size: r.size, read: (start, end) => createReadStream(r.path, { start, end }) }, type: r.type, name: r.name };
    }
    if (!['say', 'say_edit'].includes(item.kind) || !/^\d{1,2}$/.test(String(n))) throw missing();
    if (!item.say?.files?.some(f => f.n === Number(n))) throw missing();
    const msg = chatStore.getMsgByUid(item.say.msgUid);
    if (!msg || msg.recalled_ms != null || msg.file_id == null) throw missing();
    const r = db.prepare('SELECT * FROM nweb_chat_file WHERE id=? AND conv_id=? AND msg_id=?').get(msg.file_id, msg.conv_id, msg.id);
    if (!r) throw missing();
    const opened = chatStore.openFile(r);
    if (!opened) throw missing();
    return { opened, type: r.mime, name: r.filename };
  }
  function sweep() {
    const rows = db.prepare('SELECT * FROM nweb_collab_file WHERE card_id IS NULL AND ticket_id IS NULL AND created_ms<? ORDER BY created_ms LIMIT 1000').all(now() - 7 * 86400_000);
    for (const r of rows) {
      const used = db.prepare("SELECT 1 FROM nweb_collab_card c,json_each(c.body,'$.see.images') image WHERE json_extract(image.value,'$.fileId')=? LIMIT 1").get(r.id);
      if (!used && resolve(r.path).startsWith(`${root}/`)) {
        try { unlinkSync(r.path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        db.prepare('DELETE FROM nweb_collab_file WHERE id=?').run(r.id);
      }
    }
  }
  return { put, owner, attachment, sweep, saveUploads, discard, hash: bytes => createHash('sha256').update(bytes).digest('hex') };
}

import { openSync, closeSync, mkdirSync, readSync, writeSync, fstatSync, unlinkSync } from 'node:fs';
import { dirname } from 'node:path';
import { AppError } from '../errors.mjs';
const MAX_CHUNKED_VIDEO_BYTES = 2 * 1024 ** 3;
import { newUid } from '../app-base/codec.mjs';
import { sanitizeFilename, sniff } from '../app-base/filetype.mjs';

const CHUNK = 8 * 1024 * 1024;
const TTL = 24 * 60 * 60 * 1000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bad = () => new AppError(400, 'bad_chunk', '视频分片的序号或长度不对');
const missing = () => new AppError(404, 'not_found', '找不到这个上传');
const count = row => Math.ceil(row.size / CHUNK);
const received = row => Array.from({ length: count(row) }, (_, i) => i).filter(i => BigInt(row.mask) & (1n << BigInt(i)));
const videoType = bytes => {
  const mime = sniff(bytes);
  if (!mime?.startsWith('video/')) throw new AppError(400, 'bad_file_type', '请选择支持的视频文件');
  return mime;
};

// The pending inode is already at its final private path. Only the SQLite file
// row makes it downloadable. Completion publishes that row and its receipt in
// one transaction: no assembly, second copy, or crash window between them.
export function videoUploadStore({ db, tx, now, resolveRef, getFile, sweepUnbound }) {
  const lookup = (id) => db.prepare('SELECT * FROM nweb_chat_video_upload WHERE id=?').get(id);
  function scoped({ id, convId, userId }) {
    const row = lookup(id);
    if (!row || row.conv_id !== convId || row.uploader_id !== userId || (!row.done && row.updated_ms < now() - TTL)) throw missing();
    return row;
  }
  function sweep() {
    tx(() => {
      const stale = db.prepare('SELECT id,reference FROM nweb_chat_video_upload WHERE done=0 AND updated_ms < ? LIMIT 32').all(now() - TTL);
      for (const row of stale) {
        try { unlinkSync(resolveRef(row.reference)); } catch (err) { if (err.code !== 'ENOENT') throw err; }
        db.prepare('DELETE FROM nweb_chat_video_upload WHERE id=?').run(row.id);
      }
    });
  }
  function begin(key, { name, size }, charge) {
    if (!uuid.test(key.id) || !Number.isSafeInteger(size) || size < 1 || typeof name !== 'string' || !name.trim() || Buffer.byteLength(name) > 1024) throw new AppError(400, 'bad_request', '上传参数不对');
    if (size > MAX_CHUNKED_VIDEO_BYTES) throw new AppError(413, 'file_too_large', '单个视频不能超过 2 GiB');
    sweep();
    sweepUnbound(TTL);
    return tx(() => {
      if (!lookup(key.id)) {
        charge();
        if (db.prepare('SELECT count(*) AS n FROM nweb_chat_video_upload WHERE uploader_id=? AND done=0').get(key.userId).n >= 16) throw new AppError(429, 'too_many_uploads', '进行中的视频上传太多');
        const uid = newUid(), month = new Date(now()).toISOString().slice(0, 7).replace('-', '/');
        const ext = name.match(/\.([a-z0-9]{1,10})$/i)?.[1].toLowerCase() || 'bin';
        db.prepare(`INSERT INTO nweb_chat_video_upload (id,conv_id,uploader_id,name,size,file_uid,reference,updated_ms) VALUES (?,?,?,?,?,?,?,?)`)
          .run(key.id, key.convId, key.userId, name, size, uid, `chat/${month}/${uid}.${ext}`, now());
      }
      const row = scoped(key);
      if (row.name !== name || row.size !== size) throw new AppError(409, 'upload_conflict', '上传参数与原来不同');
      return { received: received(row), file: row.done ? getFile(row.file_uid) : null };
    });
  }
  function part(key, index) {
    const row = scoped(key);
    if (!Number.isSafeInteger(index) || index < 0 || index >= count(row)) throw bad();
    return { length: Math.min(CHUNK, row.size - index * CHUNK), uid: row.file_uid };
  }
  function put(key, index, uid, bytes) {
    return tx(() => {
      const row = scoped(key);
      if (row.file_uid !== uid || bytes.length !== part(key, index).length) throw bad();
      if (BigInt(row.mask) & (1n << BigInt(index))) return; // first successful PUT wins, including after completion
      if (index === 0) videoType(bytes);
      const path = resolveRef(row.reference);
      mkdirSync(dirname(path), { recursive: true });
      let fd;
      try { fd = openSync(path, 'r+'); } catch (err) { if (err.code !== 'ENOENT' || BigInt(row.mask) !== 0n) throw err; fd = openSync(path, 'wx', 0o600); }
      try {
        for (let off = 0; off < bytes.length;) {
          const n = writeSync(fd, bytes, off, bytes.length - off, index * CHUNK + off);
          if (!n) throw new Error('short video part write');
          off += n;
        }
      } finally { closeSync(fd); }
      db.prepare('UPDATE nweb_chat_video_upload SET mask=?, updated_ms=? WHERE id=?').run((BigInt(row.mask) | (1n << BigInt(index))).toString(), now(), row.id);
    });
  }
  function complete(key) {
    return tx(() => {
      const row = scoped(key);
      if (!row.done) {
        if (received(row).length !== count(row)) throw new AppError(409, 'missing_parts', '视频分片还没有传完');
        const head = Buffer.alloc(64), fd = openSync(resolveRef(row.reference), 'r');
        let mime;
        try {
          if (fstatSync(fd).size !== row.size) throw bad();
          mime = videoType(head.subarray(0, readSync(fd, head, 0, head.length, 0)));
        } finally { closeSync(fd); }
        db.prepare(`INSERT INTO nweb_chat_file (uid,conv_id,uploader_id,kind,mime,filename,size,reference,created_ms) VALUES (?,?,?,'file',?,?,?,?,?)`)
          .run(row.file_uid, row.conv_id, row.uploader_id, mime, sanitizeFilename(row.name, mime), row.size, row.reference, now());
        db.prepare('UPDATE nweb_chat_video_upload SET done=1 WHERE id=?').run(key.id);
      }
      return getFile(row.file_uid);
    });
  }
  return { begin, part, put, complete, sweep };
}

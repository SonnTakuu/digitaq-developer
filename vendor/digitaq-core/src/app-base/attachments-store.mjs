import { openSync, writeSync, closeSync, unlinkSync, mkdirSync, statSync, createReadStream } from 'node:fs';
import { resolve, sep, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { newUid, nowSec } from './codec.mjs';
import { writeTx } from '../db.mjs';
import { DEFAULT_FILEPATH_TEMPLATE } from '../memos/instance.mjs';

// 带上 NWeb 附表里的宽高（第二批，nweb_attachment_meta；没有就是 NULL）。
const COLS_META = `a.id, a.uid, a.creator_id, a.created_ts, a.updated_ts, a.filename, a.type, a.size, a.memo_id, a.storage_type, a.reference,
                   x.width, x.height`;
const FROM_META = 'attachment a LEFT JOIN nweb_attachment_meta x ON x.attachment_id = a.id';

// 缩略图缓存（04 说明文档 §9.1 N4/N5/N9）：<数据目录>/.thumbnail_cache/<attachment.id>-t<版本>.<实际格式扩展名>。
// 版本号随缩略图规格（尺寸、质量）变化而加 1，旧版本的缓存文件不再被读到。删附件时把当前版本的几种扩展名都删掉。
export const THUMB_CACHE_DIR = '.thumbnail_cache';
export const THUMB_VERSION = 1;
export const THUMB_EXTS = Object.freeze(['jpg', 'png', 'webp']);
export const thumbCacheName = (id, ext) => `${id}-t${THUMB_VERSION}.${ext}`;
export function removeThumbCache(root, id) {
  for (const ext of THUMB_EXTS) {
    try { unlinkSync(join(root, THUMB_CACHE_DIR, thumbCacheName(id, ext))); } catch {}
  }
}

const pad = (n) => String(n).padStart(2, '0');

export function expandTemplate(template, filename, uid, now = new Date()) {
  let p = template.includes('{filename}') ? template : `${template.replace(/\/+$/, '')}/{filename}`;
  p = p.replace(/\{(filename|timestamp|year|month|day|hour|minute|second|uuid)\}/g, (_, k) => ({
    filename, timestamp: String(Math.floor(now.getTime() / 1000)), year: String(now.getFullYear()), month: pad(now.getMonth() + 1),
    day: pad(now.getDate()), hour: pad(now.getHours()), minute: pad(now.getMinutes()), second: pad(now.getSeconds()), uuid: randomUUID(),
  })[k]);
  return p;
}

export function createAttachments({ db, dataDir }) {
  const root = resolve(dataDir);

  // 相对引用 → 绝对路径；跑出数据目录（绝对路径、..）返回 null。
  function resolveRef(reference) {
    if (typeof reference !== 'string' || !reference || reference.includes('\0') || reference.startsWith('/') || /^[A-Za-z]:/.test(reference)) return null;
    const abs = resolve(root, reference);
    return abs.startsWith(root + sep) ? abs : null;
  }

  function writeExclusive(abs, bytes) {
    mkdirSync(dirname(abs), { recursive: true });
    const fd = openSync(abs, 'wx', 0o644);
    try { writeSync(fd, bytes); } finally { closeSync(fd); }
  }

  // 把字节落盘，返回 reference。
  function saveFile(template, filename, uid, bytes) {
    let ref = expandTemplate(template, filename, uid);
    if (!resolveRef(ref)) ref = expandTemplate(DEFAULT_FILEPATH_TEMPLATE, filename, uid);
    try {
      writeExclusive(resolveRef(ref), bytes);
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      ref = ref.replace(/[^/]*$/, (last) => `${uid}_${last}`);
      writeExclusive(resolveRef(ref), bytes);
    }
    return ref;
  }

  // 建附件（未绑定，memo_id = NULL）。先写文件再插行；插行失败就删文件。
  // meta：{ width, height }（上传时读出的显示尺寸），没有就不写附表。
  // storageType（0.5.0，实例设置 STORAGE.storageType）：'DATABASE' → 字节存进 attachment.blob（storage_type = ''，0.26.2 的数据库存储）；
  // 其他（LOCAL，以及还没实现的 S3）→ 本地文件。
  function create({ creatorId, filename, type, bytes, template, meta = null, storageType = 'LOCAL' }) {
    const uid = newUid();
    const inDb = storageType === 'DATABASE';
    const ref = inDb ? '' : saveFile(template || DEFAULT_FILEPATH_TEMPLATE, filename, uid, bytes);
    try {
      const t = nowSec();
      writeTxSafe(() => {
        const r = db.prepare(`INSERT INTO attachment (uid, creator_id, created_ts, updated_ts, filename, blob, type, size, memo_id, storage_type, reference, payload)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, '{}')`).run(uid, creatorId, t, t, filename, inDb ? bytes : null, type, bytes.length, inDb ? '' : 'LOCAL', ref);
        if (meta && Number.isInteger(meta.width) && Number.isInteger(meta.height) && meta.width > 0 && meta.height > 0) {
          db.prepare('INSERT INTO nweb_attachment_meta (attachment_id, width, height, created_ts) VALUES (?, ?, ?, ?)')
            .run(Number(r.lastInsertRowid), meta.width, meta.height, t);
        }
      });
    } catch (err) {
      if (!inDb) try { unlinkSync(resolveRef(ref)); } catch {}
      throw err;
    }
    return get(uid);
  }

  // 附件行和附表行要一起写：调用方不在事务里时开一个（已在事务里时 BEGIN 会报错，就直接执行）。
  function writeTxSafe(fn) {
    if (db.isTransaction) return fn();
    return writeTx(db, fn);
  }

  const get = (uid) => db.prepare(`SELECT ${COLS_META} FROM ${FROM_META} WHERE a.uid = ?`).get(uid) ?? null;

  // 自己的附件（附件管理用）。unused=true 只列没挂在动态上的。
  function listOwn(userId, { unused = false } = {}) {
    return db.prepare(`SELECT ${COLS_META} FROM ${FROM_META} WHERE a.creator_id = ? ${unused ? 'AND a.memo_id IS NULL' : ''} ORDER BY a.created_ts DESC, a.id DESC LIMIT 500`).all(userId);
  }
  function removeFiles(items) {
    for (const it of items) {
      if (it.storage_type === 'LOCAL') {
        const abs = resolveRef(it.reference);
        if (abs) try { unlinkSync(abs); } catch {}
      }
      if (it.id) removeThumbCache(root, it.id);
    }
  }

  function remove(uid) {
    const row = get(uid);
    if (!row) return false;
    writeTxSafe(() => {
      db.prepare('DELETE FROM nweb_attachment_meta WHERE attachment_id = ?').run(row.id);
      db.prepare('DELETE FROM attachment WHERE id = ?').run(row.id);
    });
    removeFiles([row]);
    return true;
  }

  // 打开附件内容：→ { size, read(start, end) → ReadableStream|Buffer } 或 null（文件丢了 / 不支持的存储）。
  function open(row) {
    if (row.storage_type === 'LOCAL') {
      const abs = resolveRef(row.reference);
      if (!abs) return null;
      let st;
      try { st = statSync(abs); } catch { return null; }
      if (!st.isFile()) return null;
      return { size: st.size, read: (start, end) => createReadStream(abs, { start, end }) };
    }
    if (row.storage_type === '') {
      const r = db.prepare('SELECT blob FROM attachment WHERE id = ?').get(row.id);
      const blob = r?.blob ? Buffer.from(r.blob) : Buffer.alloc(0);
      return { size: blob.length, read: (start, end) => blob.subarray(start, end + 1) };
    }
    return null;
  }

  return { create, get, listOwn, remove, open, resolveRef, root };
}

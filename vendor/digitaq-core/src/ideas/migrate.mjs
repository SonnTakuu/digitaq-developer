// 灵感迁进共用池（T-275）。只写不跑：正式迁移由实现卡在运维窗口里跑。
// 两个来源 → 宿主库（Sora 库）的 dq_idea，全部挂在他本人的宇点令牌 sub 下：
//   Sora   ideas 表里 owner_user_id＝他本人（--sora-user）的行，origin＝sora:<id>；录音文件复制（不移动）到新目录。
//   Developer 看板 nweb_collab_idea 全部行（看板只有他一个主人），origin＝developer:<I-xxx>。
// 先对每个库 VACUUM INTO 备份，再在一个事务里迁；origin 唯一，重跑不重复。迁后打印两边条数。
//
// node src/ideas/migrate.mjs --target <Sora 库> --data-dir <Sora 数据目录> [--sora <Sora 库> --sora-user <id> --sora-audio <sora-ideas 目录>]
//                            [--dev <Developer 库>] [--sub <宇点令牌 sub>] --backup-dir <目录>
// 不给 --sub 时按 Sora 库 dq_oidc_link 里 --sora-user 连着的 sub。
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ensureIdeasSchema } from './schema.mjs';
import { subDir } from './service.mjs';

const SORA_STATUS = { new: 'new', kept: 'kept', archived: 'archived', converted: 'archived' };
const DEV_STATE = { raw: 'new', open: 'kept', talking: 'kept', asked: 'kept', converted: 'planned', dropped: 'archived' };
const hasTable = (db, name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

export function backupDb(path, dir, label) {
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${label}-${stamp()}.db`);
  const db = new DatabaseSync(path, { readOnly: true });
  try { db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`); } finally { db.close(); }
  return out;
}

const countOf = (db, sql, ...a) => db.prepare(sql).get(...a).n;

export function migrateIdeas({ target, dataDir, sora = null, soraUserId = null, soraAudio = null, dev = null, sub = null, backupDir, log = console.log }) {
  if (!target || !dataDir || !backupDir) throw new Error('要给 --target、--data-dir、--backup-dir');
  if (sora && !Number.isSafeInteger(Number(soraUserId))) throw new Error('迁 Sora 要给 --sora-user（他本人在 Sora 的用户 id）');
  // 1. 先备份（同一个文件只备一次）
  const backups = {};
  for (const [label, p] of [['target', target], ['sora', sora], ['dev', dev]]) {
    if (!p || !existsSync(p)) continue;
    const abs = resolve(p);
    if (Object.values(backups).some((b) => b.src === abs)) continue;
    backups[label] = { src: abs, out: backupDb(abs, backupDir, label) };
    log(`备份 ${label}: ${backups[label].out}`);
  }
  const tdb = new DatabaseSync(target);
  const sdb = sora ? (resolve(sora) === resolve(target) ? tdb : new DatabaseSync(sora, { readOnly: true })) : null;
  const ddb = dev ? new DatabaseSync(dev, { readOnly: true }) : null;
  try {
    if (!sub && sdb && hasTable(sdb, 'dq_oidc_link')) sub = sdb.prepare('SELECT sub FROM dq_oidc_link WHERE user_id=?').get(Number(soraUserId))?.sub ?? null;
    if (!sub) throw new Error('不知道他的宇点令牌 sub：给 --sub，或先让 Sora 账号连上宇点令牌');
    ensureIdeasSchema(tdb);
    const audioRoot = resolve(dataDir, 'ideas-audio');
    const ins = tdb.prepare(`INSERT OR IGNORE INTO dq_idea (owner_sub, kind, title, summary, body, url, tags, audio_path, status, plan_ref, insight, ai_state, ai_tries, ai_error, ai_next_at, stt_state, edited, client_id, origin, legacy, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const clientFree = (cid) => (cid && !tdb.prepare('SELECT 1 FROM dq_idea WHERE owner_sub=? AND client_id=?').get(sub, cid) ? cid : null);
    const source = { sora: 0, developer: 0 };
    tdb.exec('BEGIN IMMEDIATE');
    try {
      // 2. Sora
      if (sdb && hasTable(sdb, 'ideas')) {
        const rows = sdb.prepare('SELECT * FROM ideas WHERE owner_user_id=? ORDER BY id').all(Number(soraUserId));
        source.sora = rows.length;
        for (const r of rows) {
          const legacy = { project_id: r.project_id ?? null, task_id: r.task_id ?? null, shared_with: r.shared_with ?? '[]' };
          if (r.status === 'converted') legacy.status = 'converted';
          for (const k of ['forward_state', 'forward_ref', 'forward_at', 'forward_error']) if (r[k] != null) legacy[k] = r[k];
          let audio = null;
          if (r.audio_path) {
            const from = soraAudio ? resolve(soraAudio, r.audio_path) : null;
            if (from && existsSync(from)) {
              const rel = join(subDir(sub), `sora-${r.id}-${basename(r.audio_path)}`);
              mkdirSync(join(audioRoot, subDir(sub)), { recursive: true });
              copyFileSync(from, join(audioRoot, rel));
              audio = rel;
            } else legacy.audio_missing = r.audio_path;
          }
          ins.run(sub, r.kind, r.title, r.summary, r.body, r.url, r.tags, audio, SORA_STATUS[r.status] ?? 'kept', null, r.insight, r.ai_state, r.ai_tries, r.ai_error, r.ai_next_at, r.stt_state, r.edited, clientFree(r.client_id ?? null), `sora:${r.id}`, JSON.stringify(legacy), r.created_at, r.updated_at);
        }
      }
      // 3. Developer 看板
      if (ddb && hasTable(ddb, 'nweb_collab_idea')) {
        const rows = ddb.prepare('SELECT * FROM nweb_collab_idea ORDER BY num').all();
        source.developer = rows.length;
        const ticketsOf = hasTable(ddb, 'nweb_collab_ticket') ? ddb.prepare('SELECT id FROM nweb_collab_ticket WHERE from_idea=? ORDER BY num') : null;
        for (const r of rows) {
          const tickets = ticketsOf ? ticketsOf.all(r.id).map((t) => t.id) : [];
          let status = DEV_STATE[r.state] ?? 'kept';
          if (status === 'planned' && !tickets.length) status = 'kept';
          const legacy = { num: r.num, project_id: r.project_id, said: r.said, state: r.state, created_by: r.created_by, tickets };
          const at = (ms) => new Date(Number(ms)).toISOString();
          ins.run(sub, 'text', r.title, '', r.text, null, '[]', null, status, status === 'planned' ? tickets[0] : null, '{}', 'done', 0, '', null, '', 0, null, `developer:${r.id}`, JSON.stringify(legacy), at(r.created_ms), at(r.updated_ms));
        }
      }
      tdb.exec('COMMIT');
    } catch (e) { tdb.exec('ROLLBACK'); throw e; }
    // 4. 读回条数
    const after = {
      sora: countOf(tdb, "SELECT count(*) n FROM dq_idea WHERE owner_sub=? AND origin LIKE 'sora:%'", sub),
      developer: countOf(tdb, "SELECT count(*) n FROM dq_idea WHERE owner_sub=? AND origin LIKE 'developer:%'", sub),
      total: countOf(tdb, 'SELECT count(*) n FROM dq_idea WHERE owner_sub=?', sub),
    };
    const ok = after.sora === source.sora && after.developer === source.developer;
    log(`Sora 原表 ${source.sora} 条 → 池子里 sora:* ${after.sora} 条`);
    log(`Developer 看板 ${source.developer} 条 → 池子里 developer:* ${after.developer} 条`);
    log(`他的池子共 ${after.total} 条；${ok ? '条数一致' : '条数不一致！'}`);
    return { sub, source, after, ok, backups };
  } finally {
    if (ddb) ddb.close();
    if (sdb && sdb !== tdb) sdb.close();
    tdb.close();
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const m = /^--([a-z-]+)$/.exec(argv[i]);
    if (!m) throw new Error(`看不懂参数 ${argv[i]}`);
    out[m[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = argv[++i];
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    const a = parseArgs(process.argv.slice(2));
    const r = migrateIdeas({ target: a.target, dataDir: a.dataDir, sora: a.sora, soraUserId: a.soraUser, soraAudio: a.soraAudio, dev: a.dev, sub: a.sub, backupDir: a.backupDir });
    process.exit(r.ok ? 0 : 2);
  } catch (e) { console.error(`迁移没做：${e.message}`); process.exit(1); }
}

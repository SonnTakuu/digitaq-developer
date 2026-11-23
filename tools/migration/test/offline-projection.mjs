#!/usr/bin/env node

// Synthetic-only regression. It never reads a live service or a user backup.
// The source contains one PM conversation, one unrelated conversation, one
// referenced screenshot, one unreferenced screenshot, and one voice file.

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const root = mkdtempSync(join(tmpdir(), 'digitaq-migration-projection-'));
const sourceDir = join(root, 'source');
const outputDir = join(root, 'output');
const outputAllDir = join(root, 'output-all');
const sourceFiles = join(sourceDir, 'files');
const dbPath = join(sourceDir, 'nweb.db');

function makeTable(db, name, columns) {
  db.exec(`CREATE TABLE ${name} (${columns})`);
}

try {
  for (const dir of [join(sourceFiles, 'collab'), join(sourceFiles, 'chat')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(sourceFiles, 'collab', 'cf-1'), Buffer.from('synthetic-shot'));
  writeFileSync(join(sourceFiles, 'collab', 'cf-unused'), Buffer.from('unused-shot'));
  writeFileSync(join(sourceFiles, 'chat', 'voice.bin'), Buffer.from('synthetic-voice'));
  writeFileSync(join(sourceFiles, 'chat', 'family.bin'), Buffer.from('family-voice')); // must not be copied

  const db = new DatabaseSync(dbPath);
  makeTable(db, 'nweb_meta', 'key TEXT PRIMARY KEY, value TEXT NOT NULL');
  makeTable(db, 'user', 'id INTEGER PRIMARY KEY, username TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL, row_status TEXT NOT NULL');
  makeTable(db, 'nweb_instance_setting', 'key TEXT PRIMARY KEY, value_json TEXT NOT NULL');
  makeTable(db, 'system_setting', 'name TEXT PRIMARY KEY, value TEXT NOT NULL');
  makeTable(db, 'user_setting', 'user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(user_id,key)');
  makeTable(db, 'nweb_user_setting', 'user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(user_id,key)');
  makeTable(db, 'nweb_session', 'id_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL');
  makeTable(db, 'nweb_push_sub', 'id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, endpoint TEXT NOT NULL');
  makeTable(db, 'nweb_push_apns', 'id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, token TEXT NOT NULL');
  makeTable(db, 'nweb_collab_state', 'key TEXT PRIMARY KEY, value TEXT NOT NULL');
  makeTable(db, 'nweb_collab_project', 'id TEXT PRIMARY KEY, name TEXT NOT NULL, conv_uid TEXT');
  makeTable(db, 'nweb_collab_idea', 'id TEXT PRIMARY KEY, title TEXT NOT NULL');
  makeTable(db, 'nweb_collab_ticket', 'id TEXT PRIMARY KEY, title TEXT NOT NULL');
  makeTable(db, 'nweb_collab_step', 'ticket_id TEXT NOT NULL, pos INTEGER NOT NULL, PRIMARY KEY(ticket_id,pos)');
  makeTable(db, 'nweb_collab_card', 'id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, body TEXT NOT NULL');
  makeTable(db, 'nweb_collab_message', 'id TEXT PRIMARY KEY, text TEXT NOT NULL');
  makeTable(db, 'nweb_collab_line', 'msg_uid TEXT PRIMARY KEY, conv_uid TEXT NOT NULL, text TEXT');
  makeTable(db, 'nweb_collab_inbox', 'seq INTEGER PRIMARY KEY AUTOINCREMENT, payload TEXT NOT NULL');
  makeTable(db, 'nweb_collab_event', 'id INTEGER PRIMARY KEY AUTOINCREMENT, detail TEXT');
  makeTable(db, 'nweb_collab_op', 'op_id TEXT PRIMARY KEY, response TEXT NOT NULL');
  makeTable(db, 'nweb_collab_client_op', 'client_id TEXT PRIMARY KEY, response TEXT NOT NULL');
  makeTable(db, 'nweb_collab_file', 'id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, path TEXT NOT NULL');
  makeTable(db, 'nweb_collab_token', 'id INTEGER PRIMARY KEY, digest TEXT NOT NULL, created_by INTEGER, revoked_ms INTEGER');
  makeTable(db, 'nweb_chat_conv', 'id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, type TEXT NOT NULL');
  makeTable(db, 'nweb_chat_member', 'conv_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(conv_id,user_id)');
  makeTable(db, 'nweb_chat_msg', 'id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, conv_id INTEGER NOT NULL, sender_id INTEGER, file_id INTEGER, kind TEXT NOT NULL');
  makeTable(db, 'nweb_chat_hidden', 'user_id INTEGER NOT NULL, msg_id INTEGER NOT NULL, PRIMARY KEY(user_id,msg_id)');
  makeTable(db, 'nweb_chat_file', 'id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, conv_id INTEGER NOT NULL, size INTEGER NOT NULL, reference TEXT NOT NULL');
  makeTable(db, 'nweb_chat_heard', 'msg_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY(msg_id,user_id)');
  makeTable(db, 'nweb_chat_agent_update', 'update_id INTEGER PRIMARY KEY, bot TEXT NOT NULL, payload TEXT NOT NULL');
  makeTable(db, 'nweb_chat_agent_state', 'bot TEXT PRIMARY KEY, acked_id INTEGER NOT NULL');

  db.exec("INSERT INTO nweb_meta VALUES ('schema_version','60'); INSERT INTO user VALUES (1,'owner','$2b$04$synthetic-owner','admin','NORMAL'),(2,'family','$2b$04$synthetic-family','user','NORMAL'); INSERT INTO nweb_instance_setting VALUES ('instance.appearance','{\"setting\":\"kept\"}'),('instance.media','{\"secret\":\"omit\"}'),('chat.bots.pm.allow','[1]'),('chat.bots.sora.allow','[2]'); INSERT INTO system_setting VALUES ('BASIC','{\"value\":\"kept\"}'),('OTHER','{\"value\":\"omit\"}'); INSERT INTO nweb_user_setting VALUES (1,'lang','en'),(2,'lang','zh'); INSERT INTO nweb_session VALUES ('synthetic-session-owner',1),('synthetic-session-family',2); INSERT INTO nweb_push_sub VALUES (1,1,'https://synthetic.invalid/owner'),(2,2,'https://synthetic.invalid/family'); INSERT INTO nweb_push_apns VALUES (1,1,'synthetic-owner-apns'),(2,2,'synthetic-family-apns'); INSERT INTO nweb_chat_agent_update VALUES (1,'pm','synthetic-pm-update'),(2,'sora','synthetic-sora-update'); INSERT INTO nweb_chat_agent_state VALUES ('pm',0),('sora',0); INSERT INTO nweb_collab_state VALUES ('homeConvUid',json_quote('home')); INSERT INTO nweb_collab_project VALUES ('p1','synthetic project','home'); INSERT INTO nweb_collab_ticket VALUES ('t1','synthetic ticket'); INSERT INTO nweb_collab_card VALUES ('c1','t1','{\"see\":{\"images\":[{\"fileId\":\"cf-1\"}]}}'); INSERT INTO nweb_collab_line VALUES ('line1','home','synthetic'); INSERT INTO nweb_collab_file VALUES ('cf-1','shot.png','image/png',14,'/old/runtime/files/collab/cf-1'),('cf-unused','unused.png','image/png',11,'/old/runtime/files/collab/cf-unused'); INSERT INTO nweb_collab_token VALUES (1,'synthetic-pm-digest',1,NULL); INSERT INTO nweb_chat_conv VALUES (1,'home','assistant'),(2,'family','dm'); INSERT INTO nweb_chat_member VALUES (1,1),(2,2); INSERT INTO nweb_chat_msg VALUES (1,'voice1',1,1,1,'voice'),(2,'family-msg',2,2,2,'voice'); INSERT INTO nweb_chat_file VALUES (1,'voice1-file',1,15,'chat/voice.bin'),(2,'family-file',2,12,'chat/family.bin');");
  db.close();
  const sourceBefore = { size: statSync(dbPath).size, mtimeMs: statSync(dbPath).mtimeMs, entries: readdirSync(sourceDir).sort() };

  const run = spawnSync(process.execPath, [
    'tools/migration/export.mjs', '--source', sourceDir, '--out', outputDir,
    '--target-data-dir', '/synthetic/target/files', '--pm-agent', 'pm', '--user-ids', '1',
  ], { encoding: 'utf8' });
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  const sourceAfter = { size: statSync(dbPath).size, mtimeMs: statSync(dbPath).mtimeMs, entries: readdirSync(sourceDir).sort() };
  assert.deepEqual(sourceAfter, sourceBefore);
  const verify = spawnSync(process.execPath, [
    'tools/migration/verify.mjs', '--export', outputDir, '--target-data-dir', '/synthetic/target/files',
  ], { encoding: 'utf8' });
  assert.equal(verify.status, 0, `${verify.stdout}\n${verify.stderr}`);

  const outDb = new DatabaseSync(join(outputDir, 'nweb.db'), { readOnly: true });
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM user').get().n, 1);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='nweb_meta'").get().n, 0);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM nweb_instance_setting').get().n, 2);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM nweb_instance_setting WHERE key='instance.media'").get().n, 0);
  assert.deepEqual(JSON.parse(outDb.prepare("SELECT value_json FROM nweb_instance_setting WHERE key='chat.bots.pm.allow'").get().value_json), [1]);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM nweb_instance_setting WHERE key='chat.bots.sora.allow'").get().n, 0);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM system_setting').get().n, 1);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM system_setting WHERE name='OTHER'").get().n, 0);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='user_setting'").get().n, 0);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM nweb_user_setting').get().n, 1);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM nweb_session').get().n, 1);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM nweb_push_sub').get().n, 1);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM nweb_push_apns').get().n, 1);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM nweb_chat_agent_update WHERE bot='pm'").get().n, 1);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM nweb_chat_agent_update WHERE bot='sora'").get().n, 0);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM nweb_chat_conv WHERE uid='home'").get().n, 1);
  assert.equal(outDb.prepare("SELECT count(*) AS n FROM nweb_chat_conv WHERE uid='family'").get().n, 0);
  assert.equal(outDb.prepare('SELECT count(*) AS n FROM nweb_collab_file').get().n, 1);
  assert.equal(outDb.prepare("SELECT path FROM nweb_collab_file WHERE id='cf-1'").get().path, '/synthetic/target/files/collab/cf-1');
  assert.equal(outDb.prepare('SELECT digest FROM nweb_collab_token').get().digest, 'synthetic-pm-digest');
  outDb.close();

  assert(existsSync(join(outputDir, 'files', 'collab', 'cf-1')));
  assert(existsSync(join(outputDir, 'files', 'chat', 'voice.bin')));
  assert(!existsSync(join(outputDir, 'files', 'collab', 'cf-unused')));
  assert(!existsSync(join(outputDir, 'files', 'chat', 'family.bin')));
  const manifest = JSON.parse(readFileSync(join(outputDir, 'migration-manifest.json'), 'utf8'));
  assert.equal(manifest.source.fullDatabaseCopied, false);
  assert.equal(manifest.source.fullFilesTreeCopied, false);
  assert.equal(manifest.compatibility.pmTokensUnchanged, true);

  const allRun = spawnSync(process.execPath, [
    'tools/migration/export.mjs', '--source', sourceDir, '--out', outputAllDir,
    '--target-data-dir', '/synthetic/target/files', '--pm-agent', 'pm', '--user-ids', '1', '--all-collab-files',
  ], { encoding: 'utf8' });
  assert.equal(allRun.status, 0, `${allRun.stdout}\n${allRun.stderr}`);
  const allDb = new DatabaseSync(join(outputAllDir, 'nweb.db'), { readOnly: true });
  assert.equal(allDb.prepare('SELECT count(*) AS n FROM nweb_collab_file').get().n, 2);
  allDb.close();
  assert(existsSync(join(outputAllDir, 'files', 'collab', 'cf-unused')));
  console.log('offline projection smoke: PASS');
} finally {
  rmSync(root, { recursive: true, force: true });
}

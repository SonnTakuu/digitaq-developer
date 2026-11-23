# Collaboration data projection

This project contains an offline-only projection tool for moving NWEB collaboration data into a new backend. The output is a transfer package, not a replacement runtime volume.

The tool has a deliberately narrow boundary:

- It opens only an approved offline backup copy of `nweb.db` in read-only mode.
- It attaches the source with a read-only SQLite URI and projects rows into a new empty database with SQL `INSERT ... SELECT` statements. It never copies the source database byte-for-byte.
- It copies only the explicit collaboration/PM-chat table allowlist, bounded instance/user settings, selected-user sessions/push rows, and binary files referenced by projected cards/chat messages (or every collaboration/PM-chat file in formal `--all-collab-files` mode).
- It never connects to a service, container, DXP, browser, or network endpoint.
- It does not read account passwords, token material, message text, or attachment bytes into JavaScript for printing. SQLite performs row projection internally; stdout contains counts only.

## What is projected

The allowlist in `tools/migration/export.mjs` contains:

- `user` rows selected by `--user-ids` (or all rows with formal `--all-users`), plus users referenced by the selected PM conversation or collaboration token rows;
- only host-used `nweb_instance_setting` groups (`nweb`, `appearance`, `defaults`, `push`, `stt`, and `chat.bots.pm.allow`) and Memos `system_setting` groups (`BASIC`, `GENERAL`, `STORAGE`, `MEMO_RELATED`), plus selected-user `nweb_user_setting`, `nweb_session`, `nweb_push_sub`, and `nweb_push_apns` rows when those source tables exist;
- all `nweb_collab_*` tables, including `nweb_collab_token`;
- the PM conversation subset of `nweb_chat_conv`, `nweb_chat_member`, `nweb_chat_msg`, `nweb_chat_hidden`, `nweb_chat_file`, and `nweb_chat_heard`;
- only the chat agent queue/state rows for the explicit `--pm-agent` bot.

Selected account rows are copied unchanged, including IDs, roles, status, and password hashes. Existing PM token rows are copied unchanged. The projection is therefore sensitive and must stay in the approved handoff location; no credential value is printed or selected into JavaScript.

Encrypted instance/user-setting values are also copied unchanged by SQLite. If continuity is required, the backend must use the source instance secret key under the existing secure configuration policy; changing the key can make preserved ciphertext unreadable. The exporter does not decrypt, sanitize, or print those values.

`nweb_meta` is intentionally not projected. Its `schema_version` and `migration:*` ledger describe the source installation, not the new host. The backend must create a fresh target schema and run its own complete migrations before importing this package; it must not use the projection as a runtime database or infer that omitted host tables are already migrated. The source schema version is recorded as a number in the manifest only.

The following are omitted: posts and their attachments, media/Immich/Emby state, family or unrelated chat conversations, generic `user_setting`/webhook state, non-PM chat-agent rows, the source migration ledger, and every table outside the allowlist. A missing required collaboration table or an omitted foreign-key target is a hard failure. Bounded instance/user/session/push state is retained only as stated above; the backend must read it back and decide whether old-origin/app-bound state is usable.

Table DDL, primary keys, unique constraints, indexes, triggers, and foreign-key metadata are copied from the source schema. Row identity is not remapped. A conflicting ID or key must be resolved by the backend importer rather than silently rewritten.

## Attachment handling

The source backup must have this layout, supplied by the operator rather than committed to this repository:

```text
<offline-backup>/nweb.db
<offline-backup>/files/...
```

The exporter derives screenshot binaries from `fileId` values in projected collaboration-card JSON and chat binaries from `file_id` values in projected PM messages. In formal `--all-collab-files` mode it instead includes every `nweb_collab_file` row and every file in the selected PM conversation. It then:

1. verifies each source file is a regular file below the offline `files/` directory;
2. verifies its byte length matches the database metadata;
3. copies it with a temporary name and atomic rename into the projection’s `files/` directory;
4. rewrites projected `nweb_collab_file.path` values to the target process’s `--target-data-dir/collab/<id>` path;
5. verifies the projected references and records an aggregate size/hash digest.

In bounded mode, unreferenced screenshots, unrelated chat files, and all other source files remain only in the offline backup; the manifest records that policy. Formal mode preserves unreferenced collaboration and PM-chat files. The exporter refuses absolute or traversal references for relative chat files, missing binaries, size mismatches, symlinks, and foreign-key violations.

## Offline procedure

Use an already-approved, stopped/offline backup copy. Do not point these commands at a running database, a mounted live data volume, a container, or DXP. Keep the source and output directories separate and keep both outside the repository.

```sh
node tools/migration/export.mjs \
  --source <offline-backup> \
  --out <projection> \
  --target-data-dir <target-process-data-dir> \
  --pm-agent pm \
  --all-users \
  --all-collab-files

node tools/migration/verify.mjs \
  --export <projection> \
  --target-data-dir <target-process-data-dir>

node tools/migration/import.mjs \
  --projection <projection> \
  --target /data \
  --owner-id <owner-id>
```

For a bounded rehearsal, replace `--all-users` with `--user-ids <owner-id[,additional-user-id]>`; replace `--all-collab-files` only when deliberately limiting binaries to card/chat references. For the formal Developer handoff, keep `--all-users --all-collab-files`: all account rows and every `nweb_collab_file` binary (including uploads not yet referenced by a card) are preserved. The backend must import this package into a new schema-compatible runtime database and read back the same IDs, relationships, account rows, bounded settings/session/push rows, PM-token row count, attachment metadata, sequence values, and binary digest. Do not point the new runtime directly at the projection database: omitted modules are intentionally absent. Do not delete or alter the source backup.

If a bounded run is required, the operator may derive the numeric IDs with an internal `SELECT id FROM user` and pass them without printing account names or credential fields. `--all-users` is the formal default for the Developer takeover.

The formal target path is the mounted runtime directory: run the importer with `--target /data` so it creates `/data/developer.db` and rewrites `nweb_collab_file.path` to `/data/files/collab/<id>`. The importer accepts an existing `/data/files` only when it is empty; it refuses stale database or attachment content. If staging elsewhere, pass that staging directory’s final in-container data path only when the resulting database will use that same path.

After backend readback evidence is recorded, remove temporary projection material according to the operator’s retention policy. The repository must contain only scripts, tests, and this document; it must not contain a database, user samples, attachments, credentials, or a machine-specific path.

## Evidence and limits

The local regression uses synthetic data only:

```sh
node tools/migration/test/offline-projection.mjs
```

It proves that the selected PM conversation and referenced screenshot/voice file round-trip, an unrelated conversation and its file are omitted in bounded mode, `--all-collab-files` retains the unreferenced collaboration binary, the explicitly selected account and bounded rows are retained, the source migration ledger is omitted, and the PM token row is unchanged. The command ends with `offline projection smoke: PASS` and removes its temporary fixture.

An authorized formal rehearsal passed with the read-only workflow: 29 projected tables, 1,431 projected rows, 12 referenced binaries (8,864,023 bytes), `projection verify: PASS`, and `import ok`. The source database plus any WAL/SHM sidecars were compared by SHA-256 before and after; all content matched. The temporary projection and target were removed after readback.

The authorized source copy had zero `chat.bots.pm.allow` rows, so that setting did not alter this rehearsal; the host used the configured PM allow-list fallback. The synthetic regression includes and round-trips the key while excluding a non-PM bot key.

The projection was imported by column name into a fresh schema-70 host database, with the source migration ledger absent. The final target was `developer.db`; row-set and sequence comparisons were exact. `server/index.mjs` read back `/api/health` as HTTP 200, the authenticated old collaboration board as HTTP 200 (47 ticket rows; 33 board-visible cards), and one projected screenshot as HTTP 200 with 183,345 bytes. The host and all temporary files were removed afterward. This was an in-process route check with no listener, container, DXP, or network access; the formal importer/readback path itself is complete.

import { DatabaseSync } from 'node:sqlite';
import { COLLAB_MIGRATION, COLLAB_MIGRATION_2, COLLAB_MIGRATION_3, COLLAB_MIGRATION_4, COLLAB_MIGRATION_6 } from '../../server/collab/schema.mjs';
import { createCollabStore } from '../../server/collab/store.mjs';
import { createCollabService } from '../../server/collab/service.mjs';
import { createCollabWriter } from '../../server/collab/writer.mjs';
import { createDigest } from '../../server/collab/digest.mjs';
import { createTransfer } from '../../server/collab/transfer.mjs';

// The board tests use the module's real SQLite schema and production services.
// This fixture deliberately does not construct the legacy NWEB application or
// any chat, media, family, or network runtime.
export function openCollabDb({ upgrade = true } = {}) {
  const db = new DatabaseSync(':memory:');
  for (const statement of COLLAB_MIGRATION.statements) db.exec(statement);
  if (upgrade) {
    for (const statement of COLLAB_MIGRATION_2.statements) db.exec(statement);
  }
  for (const statement of COLLAB_MIGRATION_3.statements) db.exec(statement);
  for (const statement of COLLAB_MIGRATION_4.statements) db.exec(statement);
  for (const statement of COLLAB_MIGRATION_6.statements) db.exec(statement);
  return db;
}

export function collabCore({ now = Date.parse('2026-11-18T00:00:00Z'), config = {}, hub = null } = {}) {
  const db = openCollabDb();
  let clock = now;
  const events = [];
  const store = createCollabStore({ db, now: () => clock });
  const fullConfig = { collab: { ownerId: 1, intake: 'inbox', ...config.collab } };
  const eventHub = hub ?? { publish: (...args) => events.push(args) };
  const service = createCollabService({ store, config: fullConfig, hub: eventHub });
  const writer = createCollabWriter({ store, service });
  const digest = createDigest({ store, ownerId: fullConfig.collab.ownerId, projects: fullConfig.collab.digestProjects, now: () => clock, debounceMs: config.digestDebounceMs });
  const transfer = createTransfer({ store, service, writer, hub: eventHub, ownerId: fullConfig.collab.ownerId });
  return {
    db,
    store,
    service,
    writer,
    transfer,
    digest,
    events,
    tick(milliseconds) { clock += milliseconds; },
    now() { return clock; },
    close() { digest.stop(); db.close(); },
  };
}

export function seedProject(core, id = 'nweb', name = 'NWEB') {
  core.writer.project(id, { name }, true);
  return id;
}

export function seedTicket(core, options = {}) {
  const project = options.project ?? 'nweb';
  if (!core.service.project(project)) seedProject(core, project);
  return core.writer.ticket(null, {
    project,
    title: options.title ?? '测试工单',
    said: options.said ?? ['请做测试'],
    result: options.result ?? '已完成',
    ...options,
  }, true).ticket;
}

export function issueCard(core, ticket, kind = 'plan', extra = {}) {
  return core.writer.card(null, {
    ticket: typeof ticket === 'string' ? ticket : ticket.id,
    kind,
    todo: '请确认',
    ifNot: '暂停',
    see: {},
    try: { none: '无需试' },
    ...extra,
  }, true).card;
}

export function replyCard(core, card, ok = true, extra = {}) {
  return core.service.replyCard(typeof card === 'string' ? card : card.id, {
    clientId: `reply-${typeof card === 'string' ? card : card.id}-123456`,
    rev: typeof card === 'string' ? core.service.cardView(core.service.row('card', card)).rev : card.rev,
    ok,
    ...(ok ? {} : { text: '需要修改' }),
    ...extra,
  });
}


import { AppError } from '../../../../server/errors.mjs';
import { object, array, text, oneOf, scanSecrets } from './validate.mjs';
import { badField, iso } from './views.mjs';

const TYPES = ['projects', 'ideas', 'tickets', 'cards', 'messages'];
export function createTransfer({ store, service, writer: w, hub, ownerId }) {
  const { db, now } = store;
  function exportData() {
    const projects = service.projects({ archived: true }).map(({ counts, ...p }) => p);
    const ideas = db.prepare('SELECT * FROM nweb_collab_idea ORDER BY num LIMIT 10001').all().map(service.ideaView);
    const tickets = db.prepare('SELECT id,said FROM nweb_collab_ticket ORDER BY num LIMIT 10001').all().map(r => {
      // Recompute these view fields from restored receipts and cards rather than backing them up.
      const { verification, planSubmitted, priority, ...t } = service.ticketView(r.id, { detail: true, pm: true });
      return { ...t, said: JSON.parse(r.said), doneSteps: t.steps.filter(s => s.state === 'done').map(s => ({ key: s.key, at: s.doneAt, by: s.doneBy, summary: s.summary })), steps: t.steps };
    });
    // The reply source and pickup label are derived on read, not restored from backups.
    const plain = v => { if (v.answer) delete v.answer.from; delete v.claim; return v; };
    const cards = db.prepare('SELECT * FROM nweb_collab_card ORDER BY num LIMIT 10001').all().map(r => {
      const { waitsForOwner, noReply, ...card } = plain(service.cardView(r)); // derived display fields, not backup data
      // The stored hold travels intact, including the original action and selections.
      return { ...card, after: JSON.parse(r.body).after ?? null };
    });
    const messages = db.prepare('SELECT * FROM nweb_collab_message WHERE retracted_ms IS NULL ORDER BY num LIMIT 10001').all().map(service.messageView);
    for (const [key, values] of Object.entries({ projects, ideas, tickets, cards, messages })) if (values.length > 10000) throw new AppError(413, 'too_large', `${key} 超过单次导出上限`);
    return { projects, ideas, tickets, cards, messages };
  }
  function date(value, field, fallback = now()) {
    if (value == null) return fallback;
    const n = typeof value === 'string' ? Date.parse(value) : NaN;
    if (!Number.isFinite(n)) throw badField(field, '须为 ISO 时间');
    return n;
  }
  function importData(body) {
    object(body); scanSecrets(body);
    if (db.prepare('SELECT 1 FROM nweb_collab_ticket LIMIT 1').get()) {
      throw new AppError(409, 'bad_transition', '只能向没有工单的空间导入');
    }
    const batches = Object.fromEntries(TYPES.map(k => [k, array(body[k] ?? [], k, 1000)]));
    const created = Object.fromEntries(TYPES.map(k => [k, 0]));
    const changed = Object.fromEntries(TYPES.map(k => [k, []]));
    const problems = [];
    const externalFiles = [];
    const skipped = [];
    const finalStates = [];
    const oldSilent = store.silent;
    db.exec('SAVEPOINT collab_import');
    store.silent = true;
    try {
      for (const kind of TYPES) for (let index = 0; index < batches[kind].length; index++) {
        db.exec('SAVEPOINT collab_import_item');
        try {
          const b = object(batches[kind][index], `${kind}[${index}]`);
          let id = b.id;
          const singular = kind === 'ideas' ? 'idea' : kind.slice(0, -1);
          if (id != null && db.prepare(`SELECT 1 FROM nweb_collab_${singular} WHERE id=?`).get(id)) throw new AppError(409, 'id_taken', '编号已存在');
          const prefix = { ideas: 'I', tickets: 'T', cards: 'C', messages: 'M' }[kind];
          let previous;
          if (prefix && id != null) {
            if (!new RegExp(`^${prefix}-\\d{3,}$`).test(id) || !Number.isSafeInteger(Number(id.slice(2))) || Number(id.slice(2)) < 1) throw badField('id');
            if (`${prefix}-${String(Number(id.slice(2))).padStart(3, '0')}` !== id) throw badField('id', '编号须为标准补零格式');
            previous = store.getState(`counter:${prefix}`) ?? 0;
            store.setState(`counter:${prefix}`, Number(id.slice(2)) - 1);
          }
          if (kind === 'projects') {
            w.project(id, { ...b, convUid: null }, true);
            if (b.convUid) skipped.push({ kind, index, field: 'convUid', code: 'skipped', message: '会话不在备份中，未恢复会话绑定' });
            if (b.archived) finalStates.push(() => w.update('project', id, { archived_ms: now() }));
          } else if (kind === 'ideas') {
            const result = w.idea(null, b, true).idea;
            id = result.id;
            for (const field of ['receipt', 'unread']) if (b[field]) skipped.push({ kind, index, field, code: 'skipped', message: '聊天/收件箱不在备份中，未恢复派生状态' });
            if (b.state) {
              if (!['raw', 'open', 'talking', 'asked', 'converted', 'dropped'].includes(b.state)) throw badField('state');
              w.update('idea', id, { state: b.state, created_by: b.createdBy === 'owner' ? 'owner' : 'pm' });
            }
          } else if (kind === 'tickets') {
            // BT1: exported asks are objects ({text, state, note}); create takes plain strings, then the settled ones are marked.
            const { asks: exportedAsks, result: exportedResult, ...rest } = b;
            const asks = exportedAsks == null ? undefined : array(exportedAsks, 'asks', 20);
            const result = w.ticket(null, { ...rest, ...(asks ? { asks: asks.map(a => typeof a === 'string' ? a : object(a, 'asks').text) } : {}),
              ...(exportedResult != null ? { result: exportedResult } : {}), state: ['done', 'dropped'].includes(b.state) ? 'run' : b.state }, true).ticket;
            id = result.id;
            const marks = (asks ?? []).map((a, i) => ({ n: i + 1, state: a?.state, note: a?.note })).filter(m => ['done', 'dropped'].includes(m.state));
            if (marks.length) w.ticket(id, { askMark: marks });
            if (b.steps) {
              w.replaceSteps(id, b);
              const steps = service.ticketView(id, { detail: true, pm: true }).steps;
              for (const s of b.steps) {
                const t = steps.find(x => x.key === s.key);
                if (s.state === 'skipped') t.state = 'skipped';
              }
              w.saveSteps(id, steps);
            }
            if (b.step) w.shift(id, b.step);
            if (b.doneSteps) {
              const steps = service.ticketView(id, { detail: true, pm: true }).steps;
              for (const entry of array(b.doneSteps, 'doneSteps', 100)) {
                const key = typeof entry === 'string' ? entry : entry.key;
                const step = steps.find(s => s.key === key);
                if (!step) throw badField('doneSteps');
                Object.assign(step, { state: 'done', doneAt: typeof entry === 'object' && entry.at ? iso(date(entry.at, 'doneSteps.at')) : null, doneBy: typeof entry === 'object' ? entry.by ?? 'pm' : 'pm', summary: typeof entry === 'object' ? entry.summary ?? null : null });
              }
              w.saveSteps(id, steps);
            }
            if (b.reach) for (const [key, value] of Object.entries(object(b.reach, 'reach'))) w.reach(id, key, value);
            if (b.lanes) for (const lane of array(b.lanes, 'lanes', 20)) {
              w.lane(id, lane.id, lane);
              if (lane.activity != null) w.laneActivity(id, lane.id, { items: lane.activity });
            }
            if (b.files != null) {
              const refs = array(b.files, 'files', 10000).map(f => {
                object(f, 'files');
                if (typeof f.id !== 'string' || !/^cf_[a-f0-9]{32}$/.test(f.id)) throw badField('files.id');
                return { id: f.id, name: text(f.name, 'files.name', 200, true), type: text(f.type, 'files.type', 200, true) };
              });
              store.setState(`external-files:${id}`, refs);
              for (const f of refs) externalFiles.push({ ticket: id, fileId: f.id, name: f.name, type: f.type });
            }
            if (b.newLines) skipped.push({ kind, index, field: 'newLines', code: 'skipped', message: '聊天不在备份中，未恢复未读对话计数' });
            // Writers validate content; restore the exported history after all cards/messages
            // have been created, since those writes also update the ticket revision.
            const history = {};
            for (const [field, column] of Object.entries({ stepSince: 'step_since_ms', updatedAt: 'updated_ms', startedAt: 'started_ms', closedAt: 'closed_ms' })) {
              if (Object.hasOwn(b, field)) history[column] = b[field] == null ? null : date(b[field], field);
            }
            if (Object.hasOwn(b, 'waitingOn')) history.waiting = b.waitingOn == null ? null : JSON.stringify(b.waitingOn);
            if (Object.hasOwn(b, 'nextNote')) history.next_note = text(b.nextNote, 'nextNote');
            if (b.progressMax != null) {   // T-122: the highest percentage it reached, so a rework mark survives a restore
              if (!Number.isInteger(b.progressMax) || b.progressMax < 0 || b.progressMax > 100) throw badField('progressMax');
              history.progress_max = b.progressMax;
            }
            if (b.dependsOn) {
              const depends = array(b.dependsOn, 'dependsOn', 100);
              for (const dep of depends) if (dep === id || !batches.tickets.some(t => t.id === dep)) throw badField('dependsOn');
              history.depends = JSON.stringify(depends);
            }
            if (b.asks?.every(a => typeof a === 'object' && a != null)) history.asks = JSON.stringify(b.asks);
            if (b.reach) history.reach = JSON.stringify(b.reach);
            if (b.lanes) history.lanes = JSON.stringify(b.lanes.map(({ activity, ...lane }) => lane));
            if (b.steps?.every(s => s.state != null)) {
              const steps = b.steps.map(s => {
                oneOf(s.state, ['todo', 'cur', 'done', 'skipped'], 'steps.state');
                if (s.doneAt != null) date(s.doneAt, 'steps.doneAt');
                return s;
              });
              finalStates.push(() => w.saveSteps(id, steps));
            }
            finalStates.push(() => w.update('ticket', id, history));
            if (b.state === 'done') finalStates.push(() => w.update('ticket', id, { state: 'done', closed_ms: date(b.closedAt, 'closedAt') }));
            if (b.state === 'dropped') finalStates.push(() => w.update('ticket', id, { state: 'dropped' }));
          } else if (kind === 'cards') {
            // The writer exports step-form trials with none:null; live writes
            // still require exactly one key. Normalize only this import shape.
            const trial = object(b.try, 'try');
            const importedTry = trial.none === null && Array.isArray(trial.steps) && trial.steps.length
              ? { steps: trial.steps } : trial;
            const result = w.card(null, { ...b, try: importedTry, advance: false }, true).card;
            id = result.id;
            for (const image of result.see.images) if (!db.prepare('SELECT 1 FROM nweb_collab_file WHERE id=?').get(image.fileId)) {
              externalFiles.push({ card: id, ...image });
            }
            w.update('card', id, { issued_ms: date(b.issuedAt ?? b.createdAt, 'issuedAt'), seen_ms: b.seenAt == null ? null : date(b.seenAt, 'seenAt'),
              // Backups made before pushedAt existed keep the silent-import default (handled now).
              ...('pushedAt' in b ? { push_handled_ms: b.pushedAt == null ? null : date(b.pushedAt, 'pushedAt') } : {}) });
            if (b.state === 'held') {
              const hold = object(b.hold, 'hold');
              if (Object.hasOwn(hold, 'decision')) oneOf(hold.decision, ['pass', 'fix'], 'hold.decision');
              store.setState(`hold:${id}`, hold);
              w.update('card', id, { state: 'held' });
            }
            if (b.answer) {
              object(b.answer, 'answer');
              if (typeof b.answer.ok !== 'boolean') throw badField('answer.ok');
              const at = date(b.answer.at, 'answer.at');
              // Mark provenance separately so the exported answer (including receipt)
              // stays exact, without recreating or replaying an inbox operation.
              store.setState(`imported-answer:${id}`, true);
              w.update('card', id, { state: 'answered', answer: JSON.stringify(b.answer.source ? b.answer : { ...b.answer, imported: true }), answered_ms: at });
              for (const f of b.answer.files ?? []) if (f.id) externalFiles.push({ card: id, fileId: f.id, name: f.name });
              w.audit('card', id, 'imported_answer');
            } else if (b.state === 'withdrawn') w.update('card', id, { state: 'withdrawn', withdrawn_ms: now(), withdraw_reason: b.withdrawReason ?? '历史收回' });
          } else {
            const result = w.message({ ...b, advance: false }).message;
            id = result.id;
            w.update('message', id, { created_ms: date(b.at, 'at'), read_ms: b.unread === true ? null : date(b.readAt ?? b.at, 'readAt') });
          }
          if (!['projects', 'cards', 'messages'].includes(kind) && b.createdAt) w.update(singular, id, { created_ms: date(b.createdAt, 'createdAt') });
          if (kind === 'projects' && b.createdAt) w.update('project', id, { created_ms: date(b.createdAt, 'createdAt') });
          if (b.rev != null) {
            if (!Number.isSafeInteger(b.rev) || b.rev < 1) throw badField('rev');
            finalStates.push(() => w.update(singular, id, { rev: b.rev }));
          }
          if (kind === 'ideas' && b.updatedAt) w.update('idea', id, { updated_ms: date(b.updatedAt, 'updatedAt') });
          if (prefix) store.setState(`counter:${prefix}`, Math.max(previous ?? 0, store.getState(`counter:${prefix}`) ?? 0));
          created[kind]++;
          changed[kind].push(id);
          db.exec('RELEASE collab_import_item');
        } catch (error) {
          db.exec('ROLLBACK TO collab_import_item');
          db.exec('RELEASE collab_import_item');
          if (!(error instanceof AppError)) throw error;
          problems.push({ kind, index, code: error.code, field: error.extra?.field ?? null, message: error.message });
        }
      }
      if (!problems.length) for (const fn of finalStates) fn();
      if (body.dryRun || problems.length) db.exec('ROLLBACK TO collab_import');
      db.exec('RELEASE collab_import');
    } catch (error) {
      db.exec('ROLLBACK TO collab_import'); db.exec('RELEASE collab_import'); throw error;
    } finally { store.silent = oldSilent; }
    if (problems.length) return { ok: false, created: Object.fromEntries(TYPES.map(k => [k, 0])), problems };
    if (!body.dryRun) {
      const version = store.bumpVersion();
      store.noteChange(version, changed, true);
      const event = { version, reasons: ['import'], changed, counts: service.counts() };
      store.afterCommit(() => hub?.publish([ownerId], 'collab.update', event));
    }
    return { ok: true, created, problems: skipped, externalFiles };
  }
  return { exportData, importData };
}

import { randomUUID } from 'node:crypto';
import { redactText, maskSecrets } from '../work/redact.mjs';

// T-270: what the Owner himself sends reaches the PM as typed, so a credential in it can be stored in the shared vault
// (vault policy: board chat counts as his direct input). What the board shows and keeps (lines, cards) stays masked,
// and the inbox copy is masked as soon as the PM acks the item (after storing it).
export const OWNER_KINDS = ['say', 'say_edit', 'card_reply', 'idea_new'];
const MASKED_KEYS = new Set(['text', 'summary']);

// Same normalisation and length cap as redactText, without masking.
export function ownerRaw(input, { max = 20_000 } = {}) {
  if (typeof input !== 'string' || input === '') return '';
  const cps = [...input.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')];
  return cps.length > max ? `${cps.slice(0, Math.max(1, max - 1)).join('')}…` : cps.join('');
}

export function maskOwnerPayload(value, key = '') {
  if (typeof value === 'string') return MASKED_KEYS.has(key) ? redactText(value, { max: Infinity }) : value;
  if (Array.isArray(value)) return value.map(v => maskOwnerPayload(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskOwnerPayload(v, k)]));
  return value;
}

// T-248: what looks like a secret in his own words goes to the shared vault on the Mac, not to the PM.
// The PM (inbox) gets his words as typed with only the secrets masked (paths stay readable). The raw values wait in
// one state row `vaultdrop:<id>` that only the Mac connector reads (GET /vault-drops); it stores them in the vault,
// tells him 已存好 and deletes the row (POST /vault-drops/:id/done). Nothing else keeps them.
export const DROP_PREFIX = 'vaultdrop:';
export function ownerSplit(input, { max = 20_000 } = {}) {
  if (typeof input !== 'string' || input === '') return { text: '', secrets: [] };
  return maskSecrets(ownerRaw(input, { max: Infinity }), { max });
}
// ref: { ctx, conv, seq (the say item a reply can attach to), msgUid, source }
export function addVaultDrop(store, secrets, ref = {}) {
  if (!secrets?.length) return null;
  const { db, now } = store;
  const ctx = ref.ctx ?? { kind: 'none' };
  let ticket = null;
  if (ctx.kind === 'ticket') ticket = ctx.id ?? null;
  else if (ctx.kind === 'card') ticket = db.prepare('SELECT ticket_id FROM nweb_collab_card WHERE id=?').get(ctx.id)?.ticket_id ?? null;
  const id = randomUUID();
  store.setState(`${DROP_PREFIX}${id}`, {
    id, at: now(), ticket, ctx: { kind: ctx.kind, ...(ctx.id ? { id: ctx.id } : {}) }, conv: ref.conv ?? null,
    seq: ref.seq ?? null, msgUid: ref.msgUid ?? null, source: ref.source ?? 'say', secrets,
  });
  return id;
}
export function vaultDrops(store) {
  return store.db.prepare("SELECT value FROM nweb_collab_state WHERE key LIKE 'vaultdrop:%'").all()
    .map(r => JSON.parse(r.value)).sort((a, b) => a.at - b.at);
}
export function vaultDropDone(store, id) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return false;
  const deleted = store.db.prepare('DELETE FROM nweb_collab_state WHERE key=?').run(`${DROP_PREFIX}${id}`).changes > 0;
  // Freed pages are zeroed (secure_delete, set in the collab store); fold the WAL in so no old frame keeps the values.
  if (deleted) try { store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* busy: the next checkpoint does it */ }
  return deleted;
}

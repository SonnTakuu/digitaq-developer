// T-144: the tick boxes of a card. Items come from the numbered steps (try.steps) and from Markdown `- [ ]` lines in the card's
// texts. Ids are positional ("step:0", "todo:1"); a tick stays only while the item still has the same words.
export const MD_ITEM = /^\s*[-*]\s+\[[ xX]\]\s+(.+?)\s*$/;
// Order = the order on the card: what to do, what to look at, the numbered steps, then the extras.
const mdItems = (source, text) => String(text ?? '').split('\n').map(line => MD_ITEM.exec(line)).filter(Boolean)
  .map((m, k) => ({ id: `${source}:${k}`, source, text: m[1] }));

export function checklistOf(body) {
  const steps = (body.try?.steps ?? []).map((s, i) => ({ id: `step:${i}`, source: 'step', text: s.expect ? `${s.do} → ${s.expect}` : s.do }));
  const items = [...mdItems('todo', body.todo), ...mdItems('see', body.see?.text), ...steps, ...(body.more ?? []).flatMap((p, i) => mdItems(`more${i}`, p[1]))];
  return items.map((item, i) => ({ n: i + 1, ...item }));
}

// marks: { [id]: text-when-ticked }
export const withMarks = (items, marks) => items.map(item => ({ ...item, checked: marks?.[item.id] === item.text }));

// What the PM reads next to the Owner's words: numbered, with the original text, split into ticked and not ticked.
export function snapshot(items) {
  if (!items.length) return null;
  const pick = on => items.filter(i => i.checked === on).map(({ n, id, text }) => ({ n, id, text }));
  return { total: items.length, checked: pick(true), unchecked: pick(false) };
}

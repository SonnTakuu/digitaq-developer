// Read-time presentation only: a card can stay available for an optional reply
// without blocking work. Legacy `pass` is a reply control, not sufficient proof
// that work continues (for example, a trial can still explicitly say 暂停).
export function cardDisposition({ ifNot, reply } = {}) {
  const raw = typeof ifNot === 'string' ? ifNot.trim() : '';
  const text = raw.replace(/(?:[，,；;]\s*)?会晚约\s*0(?:\.0+)?\s*(?:小时|分钟|天)(?=\s*(?:[，,。；;！!？?]|$))/g, '')
    .replace(/^[，,。；;\s]+/, '').trim();
  const fallback = /(?:^|[，,。；;：:\s])默认\s*[：:]?\s*(?:按|选)?\s*([^，,。；;！？!?\n]+)/.exec(text)?.[1]?.trim();
  const direct = /^(?:不回(?:复)?(?:的话)?(?:就|也)?\s*)?(?:按|照)\s*(.+?)(?:继续(?:做)?|做|执行)(?:[，,。；;]|$)/.exec(text)?.[1]?.trim();
  const continues = /(?:照做|照常(?:做|继续|推进|办理)|按(?:推荐|原计划|现有方案).{0,20}(?:做|继续|推进|执行)|不耽误|\bproceed (?:as planned|with the default)\b|既定どおり進め)/i.test(text);
  const pauses = /(?:暂停|先停|先不|停在|暂缓|不开工|不放出|不继续|等.{0,10}(?:确认|回复|答复))/.test(text);
  // C-513 used choice with both an explicit default and a zero-hour delay. A
  // recommendation alone is not permission to proceed on a blocking card.
  const explicit = /^(?:不回(?:复)?(?:的话)?(?:就|也)|不必回复|无需回复)/.test(text);
  const optional = Boolean((fallback && (!pauses || /其余照做/.test(text))) ||
    ((reply?.mode === 'pass' || explicit) && !pauses && (direct || continues)));
  // Free text can include both an action and its consequences. Only a known
  // option title belongs inside the localized default-option sentence.
  const action = optional && fallback && Array.isArray(reply?.options)
    ? reply.options.find(({ title }) => title && [title, `「${title}」`, `“${title}”`, `"${title}"`, `『${title}』`].includes(fallback))?.title ?? null
    : null;
  return { waitsForOwner: !optional, noReply: { action, text: !optional || (!action && (fallback || direct)) ? text : '' } };
}

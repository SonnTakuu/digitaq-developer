// 推送通知的后端小字典（01-架构.md「推送」）。只有推送标题和「不显示预览」时的通用句；界面文字仍然全在前端字典。
// 发送时按**接收者**的 lang 取词；缺词回退到 en。
//
// 占位：
//   {sender}            发送者的显示名（没有就用 someone）
//   {chat}              群聊名（只在显示预览时用）
//   {svc.chat} {svc.posts}  服务名：取 NWEB_SVC_CHAT / NWEB_SVC_POSTS（和 /api/config 同一套解析），没设就用下面 svc 里的默认名
//
// 每个推送项目（push-kinds.mjs 的 dict 键）：
//   title       显示预览时的标题（正文是消息/动态原文的开头）
//   titleGroup  （仅 chat.member）群聊时的标题
//   hidden      不显示预览时的正文；标题此时是服务名。只允许带 {sender}，不带任何内容。
//   name        （仅 chat.assistant）家庭助手的默认名（NWEB_ASSISTANT_NAME 没设时当发送者名）
// image / voice / file：聊天里图片、语音、文件消息在通知正文里的占位（显示预览时）。
// invisible：（0.6.5）带「隐形墨水」效果的聊天消息在通知正文里的占位（不带原文，05-聊天.md §24.4）。

export const PUSH_DICT = Object.freeze({
  en: {
    svc: { chat: 'Chat', posts: 'Posts' },
    someone: 'Someone',
    attachment: '[Attachment]',
    image: '[Photo]',
    voice: '[Voice message]',
    file: '[File]',
    invisible: 'Sent with Invisible Ink',
    'chat.member': { title: '{sender}', titleGroup: '{sender} · {chat}', hidden: 'New message from {sender}' },
    'collab.card': { title: 'Cards', hidden: 'You have a new card' },
    'chat.notify': { title: 'Workspace notice', hidden: 'You have a new notice' },
    'chat.assistant': { title: '{sender}', hidden: '{sender} replied to you', name: 'Home Assistant' },
    test: { title: 'Test notification', hidden: 'Notifications are working on this device.' },
  },
  zh: {
    svc: { chat: '聊天', posts: '动态' },
    someone: '有人',
    attachment: '[附件]',
    image: '[图片]',
    voice: '[语音]',
    file: '[文件]',
    invisible: '（隐形墨水消息）',
    'chat.member': { title: '{sender}', titleGroup: '{sender} · {chat}', hidden: '{sender} 给你发了一条消息' },
    'collab.card': { title: '协作卡片', hidden: '你有新的协作卡片' },
    'chat.notify': { title: 'Workspace 通知', hidden: '你有一条新通知' },
    'chat.assistant': { title: '{sender}', hidden: '{sender} 回复了你', name: '家庭助手' },
    test: { title: '测试通知', hidden: '这台设备已经能收到推送了。' },
  },
  ja: {
    svc: { chat: 'チャット', posts: '投稿' },
    someone: 'だれか',
    attachment: '[添付ファイル]',
    image: '[写真]',
    voice: '[ボイスメッセージ]',
    file: '[ファイル]',
    invisible: '（見えないインクのメッセージ）',
    'chat.member': { title: '{sender}', titleGroup: '{sender} · {chat}', hidden: '{sender}さんからメッセージが届きました' },
    'collab.card': { title: 'カード', hidden: '新しいカードがあります' },
    'chat.notify': { title: 'ワークスペースのお知らせ', hidden: '新しいお知らせがあります' },
    'chat.assistant': { title: '{sender}', hidden: '{sender}から返信がありました', name: 'ホームアシスタント' },
    test: { title: 'テスト通知', hidden: 'このデバイスで通知を受け取れます。' },
  },
});

const FALLBACK = 'en';

// lang 缺词回退 en；再缺返回键名（开发时一眼能看出漏词）。
export function pushText(lang, entry, field) {
  for (const l of [lang, FALLBACK]) {
    const e = PUSH_DICT[l]?.[entry];
    const v = field === undefined ? e : e?.[field];
    if (typeof v === 'string') return v;
  }
  return field === undefined ? entry : `${entry}.${field}`;
}

// 代入占位。vars 里没有的占位原样留着；代入的值本身不再被当成占位（服务名在 config 里已禁止 { }，名字这里也先去掉）。
export function fill(template, vars) {
  return template.replace(/\{(sender|chat|svc\.chat|svc\.posts)\}/g, (m, k) => (vars[k] ?? m));
}

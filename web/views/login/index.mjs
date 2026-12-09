import { el } from '../../core/dom.mjs';

const labels = {
  zh: ['登录','创建管理员账号','用户名','显示名称','密码','创建并登录','语言'],
  ja: ['ログイン','管理者アカウントの作成','ユーザー名','表示名','パスワード','作成してログイン','言語'],
  en: ['Sign in','Create administrator account','Username','Display name','Password','Create and sign in','Language'],
};

export function mountLogin(host, { api, brand, initialLanguage, needsSetup, onSignIn }) {
  const form = el('form', { class: 'auth-form' });
  const card = el('section', { class: 'auth-card glass-card' });
  const select = el('select', { class: 'language-select' });
  for (const [code, name] of [['zh','中文'],['ja','日本語'],['en','English']]) {
    select.append(el('option', { value: code, text: name }));
  }
  let language = localStorage.getItem('dq-lang') || initialLanguage;
  if (!Object.hasOwn(labels, language)) language = 'zh';
  select.value = language;
  const title = el('h1');
  const user = el('input', { name: 'username', autocomplete: 'username', required: true, maxlength: 32 });
  const displayName = el('input', { name: 'displayName', autocomplete: 'nickname', required: needsSetup });
  const password = el('input', { name: 'password', type: 'password', autocomplete: needsSetup ? 'new-password' : 'current-password', required: true });
  const error = el('p', { class: 'form-error', role: 'alert', hidden: true });
  const submit = el('button', { type: 'submit', class: 'primary-button' });

  function applyLanguage() {
    const strings = labels[select.value];
    document.documentElement.lang = select.value;
    select.setAttribute('aria-label', strings[6]);
    title.textContent = strings[needsSetup ? 1 : 0];
    submit.textContent = strings[needsSetup ? 5 : 0];
    const field = (text, input) => el('label', { class: 'field' }, el('span', { text }), input);
    form.replaceChildren(field(strings[2],user), ...(needsSetup ? [field(strings[3],displayName)] : []),
      field(strings[4],password), error, submit);
  }
  select.addEventListener('change', () => {
    localStorage.setItem('dq-lang', select.value);
    applyLanguage();
  });
  applyLanguage();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    error.hidden = true;
    try {
      const body = { username: user.value.trim(), password: password.value };
      if (needsSetup) Object.assign(body, { displayName: displayName.value.trim(), lang: select.value });
      const result = await api.request(needsSetup ? '/api/setup' : '/api/auth/signin', { method: 'POST', body });
      password.value = '';
      await onSignIn(result.user);
    } catch (cause) {
      error.textContent = cause.message;
      error.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  const brandImage = el('img', { src: '/brand/icon.svg', alt: '', width: 36, height: 36 });
  card.append(el('div', { class: 'auth-top' }, brandImage, el('strong', { text: brand.name }), select), title, form);
  host.className = 'auth-screen';
  host.replaceChildren(card);
}

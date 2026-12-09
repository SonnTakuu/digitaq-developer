import modules from './modules.mjs';
import { applyAppearance } from './core/appearance.mjs';
import { ApiClient } from './core/api.mjs';
import { el } from './core/dom.mjs';
import { mountLogin } from './views/login/index.mjs';

const host = document.querySelector('#app');
const api = new ApiClient();
let cleanup;

async function start() {
  const [config, brand] = await Promise.all([
    api.request('/api/config'),
    api.request('/brand/brand.json'),
  ]);
  document.title = brand.name;
  applyAppearance(config.theme);
  document.querySelector('meta[name="theme-color"]').content = brand.themeColor;
  document.documentElement.dataset.theme = localStorage.getItem('dq-theme') || 'system';
  const language = localStorage.getItem('dq-lang') || config.defaultLang || 'zh';
  document.documentElement.lang = language;
  async function openModule(user, selected = modules[0]) {
    cleanup?.();
    cleanup = null;
    host.className = '';
    host.replaceChildren();
    if (modules.length > 1) {
      const navigation = el('nav');
      for (const module of modules) navigation.append(el('button', {
        type: 'button', text: module.label?.[language] || module.id, onclick: () => openModule(user, module),
      }));
      host.append(navigation);
    }
    const surface = el('div', { id: 'workspace' });
    host.append(surface);
    if (selected) {
      try {
        const lifecycle = await selected.mount(surface, { user, api, brand, config, onSignOut });
        if (typeof lifecycle === 'function') cleanup = lifecycle;
      } catch (error) {
        surface.replaceChildren(el('p', { role: 'alert', text: error.message }));
      }
    } else {
      surface.textContent = { zh: '尚未启用模块。', ja: '有効なモジュールはありません。', en: 'No modules enabled.' }[language] || '';
    }
  }
  async function onSignOut() {
    await api.request('/api/auth/signout', { method: 'POST', body: {} });
    cleanup?.();
    cleanup = null;
    login(false);
  }
  function login(needsSetup) {
    mountLogin(host, { api, brand, initialLanguage: language, needsSetup, onSignIn: openModule });
  }
  if (config.needsSetup) return login(true);
  try {
    const result = await api.request('/api/auth/me');
    return await openModule(result.user ?? result);
  } catch (error) {
    if (error.status !== 401) throw error;
    login(false);
  }
}
start().catch(error => host.replaceChildren(el('p', { role: 'alert', text: error.message })));

export const DEFAULT_SLUGS = Object.freeze({ chat: 'chat' });
export const FIXED_PAGES = Object.freeze({ settings: 'settings', setup: 'setup', login: 'login', admin: 'admin' });

export function appUrl(slugs, serviceId, rest = '') {
  const head = Object.hasOwn(FIXED_PAGES, serviceId) ? FIXED_PAGES[serviceId] : (slugs?.[serviceId] ?? DEFAULT_SLUGS[serviceId]);
  if (!head) throw new Error(`appUrl: 未知的服务 ${serviceId}`);
  const tail = String(rest).replace(/^\/+|\/+$/g, '');
  return tail ? `/${head}/${tail}` : `/${head}/`;
}

export const createAppUrl = (slugs) => (serviceId, rest) => appUrl(slugs, serviceId, rest);

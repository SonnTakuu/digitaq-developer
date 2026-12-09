// 宿主依赖：无。原文里 `import { encrypt, decrypt } from './crypto.mjs'` 的两个函数（AES-256-GCM）原样内联在本文件末尾，
// 因为 core 里没有 crypto.mjs；算法与密文格式不变。来源：Sora/Developer server/secret-box.mjs + crypto.mjs。
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

// 库里的密钥类配置项加密存储（第四批）：S3 的 accessKeySecret、IdP 的 clientSecret、webhook 的签名密钥。
//
// 写法：`nweb:` + crypto.mjs 的 AES-256-GCM 密文（v1.<iv>.<tag>.<密文>），密钥是 NWEB_SECRET_KEY。
// aad 写「这个值放在哪里」（例如 `idp:3:clientSecret`），把密文和位置绑在一起：拷到别的提供方 / 别的用户那里解不开。
// 兼容 0.26.2 的明文旧值：不以 `nweb:` 开头的非空值当明文直接用（迁移来的库），调用方在下次保存时用 seal() 转成密文。
// 解不开（NWEB_SECRET_KEY 换了、密文被改）时 open() 抛 SecretUnavailable，调用方按「这个密钥不可用，请重新填写」处理；
// 错误里不带任何密钥内容。


export const SEALED_PREFIX = 'nweb:';

export class SecretUnavailable extends Error {
  constructor() { super('密钥解不开（NWEB_SECRET_KEY 可能换过），请重新填写'); }
}

export const isSealed = (stored) => typeof stored === 'string' && stored.startsWith(SEALED_PREFIX);

// 明文 → 密文；空串仍是空串（表示「没设」）。
export function seal(key, plaintext, aad) {
  if (plaintext === '' || plaintext === null || plaintext === undefined) return '';
  return SEALED_PREFIX + encrypt(key, String(plaintext), aad);
}

// 库里的值 → 明文。'' → ''；不带前缀 → 明文旧值原样返回。
export function open(key, stored, aad) {
  if (!stored) return '';
  if (!isSealed(stored)) return String(stored);
  try {
    return decrypt(key, stored.slice(SEALED_PREFIX.length), aad);
  } catch {
    throw new SecretUnavailable();
  }
}

// 旧的明文值（迁移来的）转成密文；已经是密文或空的原样返回。
export const resealIfPlain = (key, stored, aad) => (stored && !isSealed(stored) ? seal(key, stored, aad) : stored);

// ---- 原 crypto.mjs ----
// AES-256-GCM for values stored in nweb_instance_setting and other local
// secret boxes. The caller binds ciphertext to its field with AAD.

const ALGORITHM = 'aes-256-gcm';

function keyBytes(key) {
  const value = Buffer.isBuffer(key) ? key : Buffer.from(key ?? '');
  if (value.length !== 32) throw new Error('secret key must be 32 bytes');
  return value;
}

function encrypt(key, plaintext, aad = '') {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, keyBytes(key), iv);
  cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.');
}

function decrypt(key, text, aad = '') {
  const [version, ivText, tagText, dataText] = String(text).split('.');
  if (version !== 'v1' || !ivText || !tagText || dataText === undefined) throw new Error('ciphertext format invalid');
  const iv = Buffer.from(ivText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  if (iv.length !== 12 || tag.length !== 16) throw new Error('ciphertext format invalid');
  const decipher = createDecipheriv(ALGORITHM, keyBytes(key), iv);
  decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(dataText, 'base64url')), decipher.final()]).toString('utf8');
}


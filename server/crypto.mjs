// AES-256-GCM for values stored in nweb_instance_setting and other local
// secret boxes. The caller binds ciphertext to its field with AAD.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';

function keyBytes(key) {
  const value = Buffer.isBuffer(key) ? key : Buffer.from(key ?? '');
  if (value.length !== 32) throw new Error('secret key must be 32 bytes');
  return value;
}

export function encrypt(key, plaintext, aad = '') {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, keyBytes(key), iv);
  cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const data = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), data.toString('base64url')].join('.');
}

export function decrypt(key, text, aad = '') {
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


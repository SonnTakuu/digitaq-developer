import test from 'node:test';
import assert from 'node:assert/strict';
import { encrypt, decrypt } from '../crypto.mjs';
import { open, seal, SecretUnavailable } from '../secret-box.mjs';

const key = Buffer.alloc(32, 3);

test('instance secret box authenticates AAD and supports legacy plaintext', () => {
  const sealed = seal(key, 'synthetic-secret', 'instance:push:vapidPrivate');
  assert.match(sealed, /^nweb:v1\./);
  assert.equal(open(key, sealed, 'instance:push:vapidPrivate'), 'synthetic-secret');
  assert.equal(open(key, 'legacy-value', 'instance:push:vapidPrivate'), 'legacy-value');
  assert.throws(() => open(key, sealed, 'instance:stt:sttToken'), SecretUnavailable);
  assert.equal(decrypt(key, encrypt(key, 'value', 'aad'), 'aad'), 'value');
});


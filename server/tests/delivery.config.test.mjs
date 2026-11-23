import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVAPIDKeys } from 'web-push';
import { parseDeliveryConfig, DeliveryConfigError } from '../delivery/config.mjs';

test('delivery config defaults to disabled real transports and accepts offline mock flags', () => {
  const off = parseDeliveryConfig({});
  assert.equal(off.push.enabled, false);
  assert.equal(off.apns.enabled, false);
  assert.equal(off.stt.bridge, 'off');
  const mock = parseDeliveryConfig({ NWEB_PUSH_MOCK: 'on', NWEB_APNS_MOCK: 'true', NWEB_APNS_TOPICS: 'com.example.app', NWEB_STT_MOCK: '1' });
  assert.equal(mock.push.mock, true);
  assert.equal(mock.push.enabled, true);
  assert.equal(mock.apns.mock, true);
  assert.deepEqual(mock.apns.topics, ['com.example.app']);
  assert.equal(mock.stt.bridge, 'stub');
});

test('delivery config validates VAPID groups and STT bounds without exposing values', () => {
  const vapid = generateVAPIDKeys();
  const env = { NWEB_VAPID_PUBLIC: vapid.publicKey, NWEB_VAPID_PRIVATE: vapid.privateKey, NWEB_VAPID_SUBJECT: 'mailto:test@example.invalid' };
  assert.equal(parseDeliveryConfig(env).push.enabled, true);
  assert.throws(() => parseDeliveryConfig({ ...env, NWEB_VAPID_PRIVATE: '' }), (error) => error instanceof DeliveryConfigError && !error.message.includes(vapid.privateKey));
  assert.throws(() => parseDeliveryConfig({ NWEB_STT_URL: 'https://stt.example.test/v1', NWEB_STT_TIMEOUT_MS: '999' }), /TIMEOUT_MS/);
  assert.throws(() => parseDeliveryConfig({ NWEB_STT_URL: 'https://stt.example.test/v1', NWEB_STT_TOKEN: 'token', NWEB_STT_MODEL: 'bad model' }), /MODEL/);
});


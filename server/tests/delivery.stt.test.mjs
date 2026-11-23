import test from 'node:test';
import assert from 'node:assert/strict';
import { createSttStub, normalizeLang, openaiStt, SttError } from '../delivery/stt.mjs';

function response(body, status = 200) {
  return {
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    async arrayBuffer() { return Buffer.from(JSON.stringify(body)); },
  };
}

test('STT proxy keeps the OpenAI-compatible multipart contract', async () => {
  const requests = [];
  const bridge = openaiStt({
    url: 'https://stt.example.test/v1/',
    token: 'local-test-token',
    model: 'whisper-large-v3',
    timeoutMs: 1000,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return response({ text: '  こんにちは  ', language: 'Japanese', duration: 1.25 });
    },
  });
  const result = await bridge.transcribe({ bytes: Buffer.from('audio-fixture'), mime: 'audio/webm' });
  assert.deepEqual(result, { text: '  こんにちは  ', lang: 'ja', durationSec: 1.25, status: 200, ms: result.ms });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://stt.example.test/v1/audio/transcriptions');
  assert.equal(requests[0].options.headers.authorization, 'Bearer local-test-token');
  const body = Buffer.from(requests[0].options.body).toString('utf8');
  assert.match(body, /name="model"\r\n\r\nwhisper-large-v3/);
  assert.match(body, /name="response_format"\r\n\r\nverbose_json/);
  assert.match(body, /filename="voice\.webm"/);
  assert.match(body, /Content-Type: audio\/webm/);
  assert.ok(body.endsWith('\r\n'));
});

test('STT proxy maps provider failures to stable errors without response leakage', async () => {
  const bridge = openaiStt({ url: 'https://stt.example.test/v1', token: 'token', fetchImpl: async () => response({ detail: 'secret response' }, 401) });
  await assert.rejects(() => bridge.transcribe({ bytes: Buffer.from('x'), mime: 'audio/wav' }), (error) => {
    assert.ok(error instanceof SttError);
    assert.equal(error.code, 'stt_auth');
    assert.equal(error.status, 401);
    assert.equal(error.message.includes('secret response'), false);
    return true;
  });
});

test('local STT replacement records a bounded input and returns a deterministic transcript', async () => {
  const bridge = createSttStub({ handler: async ({ bytes, mime }) => ({ text: `${mime}:${bytes.length}`, language: 'chinese' }) });
  const result = await bridge.transcribe({ bytes: Uint8Array.of(1, 2, 3), mime: 'audio/mp4' });
  assert.deepEqual(result, { text: 'audio/mp4:3', lang: 'zh' });
  assert.equal(bridge.calls.length, 1);
  assert.deepEqual([...bridge.calls[0].bytes], [1, 2, 3]);
  assert.equal(normalizeLang('English'), 'en');
  assert.equal(normalizeLang('not a language'), null);
});


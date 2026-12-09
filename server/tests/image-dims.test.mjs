import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { imageDims } from '../store/filetype.mjs';

// T-330: header-only width / height for PNG, GIF, WebP, JPEG; anything unreadable is null.
test('imageDims reads PNG, GIF, WebP and JPEG headers', () => {
  const png = Buffer.alloc(24); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(png); png.writeUInt32BE(960, 16); png.writeUInt32BE(600, 20);
  assert.deepEqual(imageDims(png, 'image/png'), { width: 960, height: 600 });
  const gif = Buffer.from('474946383961' + '4000' + '2000', 'hex');
  assert.deepEqual(imageDims(gif, 'image/gif'), { width: 64, height: 32 });
  const vp8x = Buffer.alloc(30); Buffer.from('RIFF\0\0\0\0WEBPVP8X', 'latin1').copy(vp8x); vp8x.writeUIntLE(799, 24, 3); vp8x.writeUIntLE(449, 27, 3);
  assert.deepEqual(imageDims(vp8x, 'image/webp'), { width: 800, height: 450 });
  const jpg = Buffer.from('ffd8' + 'ffe00010' + '4a46494600010100000100010000' + 'ffc00011' + '08' + '01e0' + '0280' + '03', 'hex');
  assert.deepEqual(imageDims(Buffer.concat([jpg, Buffer.alloc(16)]), 'image/jpeg'), { width: 640, height: 480 });
  assert.equal(imageDims(Buffer.alloc(4), 'image/png'), null);
  assert.equal(imageDims(Buffer.from('%PDF-1.4'), 'application/pdf'), null);
});

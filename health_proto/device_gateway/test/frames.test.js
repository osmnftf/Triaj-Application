import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { FrameDecoder, FrameType, checksum, encodeFrame, encodeJson } from '../src/frames.js';

const fixture = (name) => new URL(`./fixtures/${name}`, import.meta.url);

test('Python referansıyla aynı çerçeveler (golden)', () => {
  const stream = Buffer.from(fs.readFileSync(fixture('golden.hex'), 'utf8').trim(), 'hex');
  const want = JSON.parse(fs.readFileSync(fixture('golden.json'), 'utf8'));
  for (const chunkSize of [stream.length, 1, 7]) {
    const dec = new FrameDecoder();
    const got = [];
    for (let i = 0; i < stream.length; i += chunkSize) {
      for (const f of dec.feed(stream.subarray(i, i + chunkSize))) {
        got.push({ type: f.type, payload_hex: f.payload.toString('hex') });
      }
    }
    assert.deepEqual(got, want.frames, `chunk=${chunkSize}`);
    assert.equal(dec.checksumErrors, want.checksum_errors);
    assert.equal(dec.bytesSkipped, want.bytes_skipped);
  }
});

test('kodlayıcı düzeni pc/frames.py ile aynı', () => {
  const raw = encodeFrame(FrameType.AUDIO, Buffer.from([1, 2, 3]));
  assert.deepEqual([...raw], [0xa5, 0x5a, 2, 3, 0, 1, 2, 3, 2 ^ 3 ^ 0 ^ 1 ^ 2 ^ 3]);
  assert.equal(checksum(1, Buffer.alloc(0)), 1);
});

test('JSON gidiş-dönüş', () => {
  const [f] = new FrameDecoder().feed(encodeJson(FrameType.SENSORS, { t: 5 }));
  assert.equal(f.type, FrameType.SENSORS);
  assert.deepEqual(JSON.parse(f.payload), { t: 5 });
});

test('çok büyük payload reddedilir', () => {
  assert.throws(() => encodeFrame(FrameType.AUDIO, Buffer.alloc(70000)), RangeError);
});

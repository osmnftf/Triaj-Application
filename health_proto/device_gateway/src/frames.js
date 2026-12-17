// Seri çerçeve protokolü — Node.js çözücü (sahibi: A, destek: B)
//
// Sözleşme: docs/serial_protocol.md. Python referansı: pc/frames.py; ikisi test/fixtures/golden.*
// ile aynı çıktıyı verdiği doğrulanır.
//
//   0xA5 0x5A | type (1 B) | len (2 B, LE) | payload (len B) | xor (1 B)
//   xor = type ^ len_lo ^ len_hi ^ payload[0] ^ ... ^ payload[n-1]

export const SYNC0 = 0xa5;
export const SYNC1 = 0x5a;
export const HEADER_LEN = 5;
export const MAX_PAYLOAD = 0xffff;

export const FrameType = Object.freeze({ HELLO: 0, SENSORS: 1, AUDIO: 2, RADAR: 3 });
export const FrameTypeName = Object.freeze(['HELLO', 'SENSORS', 'AUDIO', 'RADAR']);

export function checksum(type, payload) {
  const n = payload.length;
  let c = type ^ (n & 0xff) ^ (n >> 8);
  for (const b of payload) c ^= b;
  return c & 0xff;
}

export function encodeFrame(type, payload) {
  if (payload.length > MAX_PAYLOAD) throw new RangeError(`payload too large: ${payload.length}`);
  const n = payload.length;
  const out = Buffer.alloc(HEADER_LEN + n + 1);
  out[0] = SYNC0;
  out[1] = SYNC1;
  out[2] = type;
  out[3] = n & 0xff;
  out[4] = n >> 8;
  Buffer.from(payload).copy(out, HEADER_LEN);
  out[HEADER_LEN + n] = checksum(type, payload);
  return out;
}

export function encodeJson(type, obj) {
  return encodeFrame(type, Buffer.from(JSON.stringify(obj), 'utf8'));
}

// Bayt akışından çerçeve çıkarır. Hatalı checksum veya bilinmeyen tipte senkrondan 1 bayt
// ilerleyip yeniden arar (pc/frames.py FrameDecoder ile aynı davranış).
export class FrameDecoder {
  constructor(maxPayload = MAX_PAYLOAD) {
    this.buf = Buffer.alloc(0);
    this.maxPayload = maxPayload;
    this.framesOk = 0;
    this.checksumErrors = 0;
    this.bytesSkipped = 0;
  }

  *feed(data) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, data]) : Buffer.from(data);
    for (;;) {
      const start = this._findSync();
      if (start < 0) {
        const keep = this.buf.length && this.buf[this.buf.length - 1] === SYNC0 ? 1 : 0;
        this.bytesSkipped += this.buf.length - keep;
        this.buf = this.buf.subarray(this.buf.length - keep);
        return;
      }
      if (start) {
        this.bytesSkipped += start;
        this.buf = this.buf.subarray(start);
      }
      if (this.buf.length < HEADER_LEN) return;
      const type = this.buf[2];
      const n = this.buf[3] | (this.buf[4] << 8);
      if (type >= FrameTypeName.length || n > this.maxPayload) {
        this._resync();
        continue;
      }
      const total = HEADER_LEN + n + 1;
      if (this.buf.length < total) return;
      const payload = Buffer.from(this.buf.subarray(HEADER_LEN, HEADER_LEN + n));
      if (checksum(type, payload) !== this.buf[total - 1]) {
        this.checksumErrors++;
        this._resync();
        continue;
      }
      this.buf = this.buf.subarray(total);
      this.framesOk++;
      yield { type, payload };
    }
  }

  _findSync() {
    for (let i = 0; i + 1 < this.buf.length; i++) {
      if (this.buf[i] === SYNC0 && this.buf[i + 1] === SYNC1) return i;
    }
    return -1;
  }

  _resync() {
    this.bytesSkipped++;
    this.buf = this.buf.subarray(1);
  }
}

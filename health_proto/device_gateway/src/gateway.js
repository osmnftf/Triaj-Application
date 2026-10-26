// Cihaz geçidi çekirdeği: bayt akışı → çerçeve → mesaj → sink. Taşımadan bağımsızdır (test edilebilir).

import { FrameDecoder, FrameType, FrameTypeName } from './frames.js';
import { toMessage } from './messages.js';

const DEFAULT_AUDIO_FS = 16000;

export class GatewayStats {
  constructor() {
    this.frames = Object.fromEntries(FrameTypeName.map((n) => [n, 0]));
    this.jsonErrors = 0;
    this.seqGaps = 0;
    this.deviceRestarts = 0;
    this.lastSeq = null;
  }

  observeSeq(seq) {
    if (this.lastSeq !== null) {
      if (seq < this.lastSeq) this.deviceRestarts++;
      else if (seq > this.lastSeq + 1) this.seqGaps += seq - this.lastSeq - 1;
    }
    this.lastSeq = seq;
  }
}

export class Gateway {
  constructor(sink, { sessionId = null, now = Date.now } = {}) {
    this.sink = sink;
    this.sessionId = sessionId;
    this.now = now;
    this.decoder = new FrameDecoder();
    this.stats = new GatewayStats();
    this.audioFs = DEFAULT_AUDIO_FS;
    this.deviceInfo = null;
  }

  async push(chunk) {
    const hostTsMs = this.now();
    for (const frame of this.decoder.feed(chunk)) {
      let msg;
      try {
        msg = toMessage(frame, { sessionId: this.sessionId, hostTsMs, audioFs: this.audioFs });
      } catch {
        this.stats.jsonErrors++;
        continue;
      }
      this.stats.frames[FrameTypeName[frame.type]]++;
      if (frame.type === FrameType.HELLO) {
        this.deviceInfo = msg;
        if (msg.audio_fs) this.audioFs = msg.audio_fs;
      } else if (frame.type === FrameType.SENSORS) {
        this.stats.observeSeq(msg.seq);
      }
      await this.sink.write(msg);
    }
  }

  async run(stream) {
    for await (const chunk of stream) await this.push(chunk);
  }

  summary() {
    return {
      frames: { ...this.stats.frames },
      checksum_errors: this.decoder.checksumErrors,
      bytes_skipped: this.decoder.bytesSkipped,
      json_errors: this.stats.jsonErrors,
      seq_gaps: this.stats.seqGaps,
      device_restarts: this.stats.deviceRestarts,
    };
  }
}

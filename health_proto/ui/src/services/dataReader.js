import sampleSession from '../mock/sampleSession.json';

export const ALLOWED_TRIAGE_LEVELS = ['normal', 'izle', 'doktora başvurun', 'tekrar ölçün'];
export const MIN_QUALITY_SCORE = 0.6;

export function normalizeMeasurement(raw = {}) {
  return {
    olcum_id: raw.olcum_id ?? null,
    oturum_id: raw.oturum_id ?? null,
    nabiz: Number.isFinite(Number(raw.nabiz)) ? Number(raw.nabiz) : null,
    spo2: Number.isFinite(Number(raw.spo2)) ? Number(raw.spo2) : null,
    sicaklik: Number.isFinite(Number(raw.sicaklik)) ? Number(raw.sicaklik) : null,
    accel_x: Number(raw.accel_x ?? 0),
    accel_y: Number(raw.accel_y ?? 0),
    accel_z: Number(raw.accel_z ?? 0),
    gyro_x: Number(raw.gyro_x ?? 0),
    gyro_y: Number(raw.gyro_y ?? 0),
    gyro_z: Number(raw.gyro_z ?? 0),
    motion_detected: Boolean(raw.motion_detected),
    olcum_zaman: raw.olcum_zaman || new Date().toISOString()
  };
}

export function normalizeAnalysis(raw = {}) {
  const score = Number.isFinite(Number(raw.kalite_skoru)) ? Number(raw.kalite_skoru) : 0;
  return {
    analiz_id: raw.analiz_id ?? null,
    oturum_id: raw.oturum_id ?? null,
    aciklama: raw.aciklama || '',
    kalite_skoru: score,
    analiz_zaman: raw.analiz_zaman || new Date().toISOString()
  };
}

export function normalizeTriage(raw = {}, analysis = null) {
  if (analysis && analysis.kalite_skoru < MIN_QUALITY_SCORE) {
    return {
      triyaj_id: raw.triyaj_id ?? null,
      analiz_id: raw.analiz_id ?? analysis.analiz_id ?? null,
      sonuc: 'tekrar ölçün',
      gerekce: 'Ölçüm kalitesi düşük (hareket veya zayıf sinyal). Lütfen sabit durarak tekrar ölçün.',
      sonuc_zaman: raw.sonuc_zaman || new Date().toISOString(),
      kaynak: 'quality_gate',
      tetiklenen_kurallar: ['QUALITY_BELOW_THRESHOLD']
    };
  }

  const normalizedLevel = String(raw.sonuc || '').trim().toLowerCase();
  const safeLevel = ALLOWED_TRIAGE_LEVELS.includes(normalizedLevel) ? normalizedLevel : 'izle';

  return {
    triyaj_id: raw.triyaj_id ?? null,
    analiz_id: raw.analiz_id ?? null,
    sonuc: safeLevel,
    gerekce: raw.gerekce || 'Ön değerlendirme tamamlandı.',
    sonuc_zaman: raw.sonuc_zaman || new Date().toISOString(),
    kaynak: raw.kaynak || 'rule_engine',
    tetiklenen_kurallar: Array.isArray(raw.tetiklenen_kurallar) ? raw.tetiklenen_kurallar : []
  };
}

export class DataReader {
  constructor(options = {}) {
    this.mode = options.mode || 'simulator';
    // Varsayılan göreli adres: istek Vite proxy'si (vite.config.js) üzerinden API geçidine gider, CORS gerekmez.
    this.apiBaseUrl = options.apiBaseUrl ?? '';
    // Oturum UUID'si; 'latest' = geçitteki en son başlatılan oturum
    this.sessionId = options.sessionId || import.meta.env.VITE_SESSION_ID || 'latest';
    this.intervalMs = options.intervalMs || 1200;
    this.timerId = null;
    this.simIndex = 0;
    this.sessionData = structuredClone(sampleSession);
  }

  setMode(mode) {
    this.stop();
    this.mode = mode;
    this.simIndex = 0;
  }

  loadCustomSession(jsonPayload) {
    if (!jsonPayload || !Array.isArray(jsonPayload.olcumler)) {
      throw new Error('Geçersiz oturum formatı: "olcumler" dizisi bulunamadı.');
    }
    if (jsonPayload.oturum && jsonPayload.oturum.onay_durum === false) {
      throw new Error('Onam alınmamış oturum verisi yüklenemez (onay_durum = false).');
    }
    this.sessionData = jsonPayload;
    this.simIndex = 0;
  }

  getPastSessions() {
    return this.sessionData.gecmis_oturumlar || [];
  }

  async readNext() {
    if (this.mode === 'api') {
      return this.fetchFromApi();
    }
    return this.readFromSimulator();
  }

  readFromSimulator() {
    const list = this.sessionData.olcumler || [];
    if (list.length === 0) return null;

    const rawItem = list[this.simIndex % list.length];
    this.simIndex += 1;

    const measurement = normalizeMeasurement(rawItem);
    const analysis = normalizeAnalysis(this.sessionData.analiz_sonucu);
    const effectiveAnalysis = measurement.motion_detected
      ? { ...analysis, kalite_skoru: 0.42 }
      : analysis;
    const triage = normalizeTriage(this.sessionData.triyaj_sonucu, effectiveAnalysis);

    return {
      oturum: this.sessionData.oturum,
      measurement,
      analysis: effectiveAnalysis,
      triage,
      pastSessions: this.getPastSessions()
    };
  }

  async fetchFromApi(sessionId = this.sessionId) {
    const response = await fetch(`${this.apiBaseUrl}/api/sessions/${sessionId}/latest`);
    if (!response.ok) {
      throw new Error(`API Geçidi hatası: HTTP ${response.status}`);
    }
    const payload = await response.json();
    if (payload.oturum && payload.oturum.onay_durum === false) {
      throw new Error('Onamsız oturum verisi reddedildi.');
    }

    const measurement = normalizeMeasurement(payload.olcum);
    const analysis = payload.analiz_sonucu ? normalizeAnalysis(payload.analiz_sonucu) : null;
    const triage = payload.triyaj_sonucu ? normalizeTriage(payload.triyaj_sonucu, analysis) : null;

    return {
      oturum: payload.oturum || null,
      measurement,
      analysis,
      triage,
      pastSessions: payload.gecmis_oturumlar || this.getPastSessions()
    };
  }

  start(onData, onError) {
    this.stop();
    const tick = async () => {
      try {
        const packet = await this.readNext();
        if (packet && onData) onData(packet);
      } catch (err) {
        if (onError) onError(err);
      }
    };
    tick();
    this.timerId = setInterval(tick, this.intervalMs);
  }

  stop() {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }
}

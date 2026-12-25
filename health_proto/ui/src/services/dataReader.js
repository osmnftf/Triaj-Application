import { demoSessions, demoHistory } from '../mock/demoSessions';

export const ALLOWED_TRIAGE_LEVELS = ['normal', 'izle', 'doktora başvurun', 'tekrar ölçün'];
export const MIN_QUALITY_SCORE = 0.6;
export const DEFAULT_API_SESSION = import.meta.env.VITE_SESSION_ID || 'latest';

function numberOrNull(value) {
  if (value == null || String(value).trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function normalizeMeasurement(raw = {}) {
  return {
    olcum_id: raw.olcum_id ?? null,
    oturum_id: raw.oturum_id ?? null,
    nabiz: numberOrNull(raw.nabiz),
    spo2: numberOrNull(raw.spo2),
    sicaklik: numberOrNull(raw.sicaklik),
    accel_x: numberOrNull(raw.accel_x),
    accel_y: numberOrNull(raw.accel_y),
    accel_z: numberOrNull(raw.accel_z),
    gyro_x: numberOrNull(raw.gyro_x),
    gyro_y: numberOrNull(raw.gyro_y),
    gyro_z: numberOrNull(raw.gyro_z),
    motion_detected: raw.motion_detected == null ? null : Boolean(raw.motion_detected),
    olcum_zaman: raw.olcum_zaman || null
  };
}

export function normalizeAnalysis(raw = {}) {
  return {
    analiz_id: raw.analiz_id ?? null,
    oturum_id: raw.oturum_id ?? null,
    aciklama: raw.aciklama || '',
    kalite_skoru: numberOrNull(raw.kalite_skoru),
    analiz_zaman: raw.analiz_zaman || null
  };
}

export function normalizeTriage(raw = {}, analysis = null) {
  if (analysis?.kalite_skoru != null && analysis.kalite_skoru < MIN_QUALITY_SCORE) {
    return {
      triyaj_id: raw.triyaj_id ?? null,
      analiz_id: raw.analiz_id ?? analysis.analiz_id ?? null,
      sonuc: 'tekrar ölçün',
      gerekce: 'Ölçüm kalitesi düşük. Lütfen sabit durarak tekrar ölçün.',
      sonuc_zaman: raw.sonuc_zaman || analysis.analiz_zaman || null,
      kaynak: 'quality_gate',
      tetiklenen_kurallar: ['QUALITY_BELOW_THRESHOLD']
    };
  }

  const normalizedLevel = String(raw.sonuc || '').trim().toLowerCase();
  if (!ALLOWED_TRIAGE_LEVELS.includes(normalizedLevel)) return null;

  return {
    triyaj_id: raw.triyaj_id ?? null,
    analiz_id: raw.analiz_id ?? null,
    sonuc: normalizedLevel,
    gerekce: raw.gerekce || 'Ön değerlendirme tamamlandı.',
    sonuc_zaman: raw.sonuc_zaman || null,
    kaynak: raw.kaynak ?? null,
    tetiklenen_kurallar: Array.isArray(raw.tetiklenen_kurallar) ? raw.tetiklenen_kurallar : []
  };
}

function sameId(a, b) {
  return String(a) === String(b);
}

function checkConsent(session) {
  if (session?.onay_durum === false) throw new Error('Onam alınmamış oturum verisi yüklenemez.');
}

function availableSessions(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(s => s?.oturum_id != null && s.onay_durum !== false);
}

export class DataReader {
  constructor(options = {}) {
    this.apiBaseUrl = options.apiBaseUrl ?? '';
    this.intervalMs = options.intervalMs || 1200;
    this.setMode(options.mode || 'simulator', options.sessionId);
  }

  setMode(mode, sessionId) {
    this.stop();
    this.mode = mode;
    this.fileData = mode === 'file' ? this.fileData : null;
    this.sessionId = sessionId ?? (mode === 'api' ? DEFAULT_API_SESSION : this.getPastSessions()[0]?.oturum_id);
    this.simIndex = 0;
  }

  loadCustomSession(payload) {
    checkConsent(payload?.oturum);
    if (!Array.isArray(payload?.olcumler) || !payload.olcumler.length ||
        !payload.olcumler.every(item => item && typeof item === 'object' && !Array.isArray(item))) {
      throw new Error('Dosyada ölçüm bulunamadı. Ölçüm içeren bir oturum dosyası seçin.');
    }
    const id = payload.oturum?.oturum_id ?? payload.olcumler[0].oturum_id ?? 'file';
    if ([...payload.olcumler, payload.analiz_sonucu].some(item =>
      item?.oturum_id != null && !sameId(item.oturum_id, id))) {
      throw new Error('Bu dosyada farklı oturumlara ait veriler var. Tek bir oturum seçin.');
    }
    this.fileData = { ...payload, oturum: { ...payload.oturum, oturum_id: id } };
    this.setMode('file', id);
  }

  getPastSessions() {
    if (this.mode === 'simulator') return demoHistory;
    if (this.mode !== 'file' || !this.fileData) return [];
    const { oturum, gecmis_oturumlar } = this.fileData;
    const list = availableSessions(gecmis_oturumlar);
    const current = list.find(s => sameId(s.oturum_id, oturum.oturum_id));
    return [{ ...current, ...oturum }, ...list.filter(s => s !== current)];
  }

  async readNext(signal) {
    if (this.mode === 'api') return this.fetchFromApi(this.sessionId, signal);
    const pastSessions = this.getPastSessions();
    const selected = pastSessions.find(s => sameId(s.oturum_id, this.sessionId));
    if (!selected) throw new Error('Bu oturum artık listede yok. Başka bir oturum seçin.');

    const source = this.mode === 'file' ? this.fileData :
      demoSessions.find(s => sameId(s.oturum.oturum_id, this.sessionId));
    if (!sameId(source.oturum.oturum_id, this.sessionId)) {
      // JSON dosyasının geçmiş listesinde yalnızca özet bulunabilir.
      const analysis = normalizeAnalysis(selected);
      return {
        oturum: selected, pastSessions, analysis, triage: normalizeTriage(selected, analysis),
        measurement: null, summaryOnly: true, ended: true
      };
    }

    const list = source.olcumler;
    const demo = this.mode === 'simulator';
    // Örnek veri açıldığında son ölçümleri de göster. Dosyalarda gerçek zaman damgalarını koru.
    if (demo && this.simIndex === 0) this.simIndex = list.length - 1;
    const index = this.simIndex++;
    const read = i => {
      const row = normalizeMeasurement(list[i % list.length]);
      if (demo) {
        row.olcum_zaman = new Date(Date.parse(source.oturum.baslangic) + (i + 1) * 1000).toISOString();
      }
      return row;
    };
    const measurement = read(index);
    const history = Array.from({ length: Math.min(20, index + 1) }, (_, i) => read(index - i));
    const analysis = normalizeAnalysis(source.analiz_sonucu ?? {});
    if (measurement.motion_detected) analysis.kalite_skoru = 0.42;
    const triage = normalizeTriage(source.triyaj_sonucu ?? {}, analysis);
    const ended = !demo && this.simIndex === list.length;
    if (ended) this.simIndex = 0;
    return { oturum: source.oturum, measurement, analysis, triage, pastSessions, history, ended };
  }

  async fetchFromApi(sessionId = this.sessionId, signal) {
    const response = await fetch(`${this.apiBaseUrl}/api/sessions/${encodeURIComponent(sessionId)}/latest`, { signal });
    if (response.status === 404) {
      throw new Error(sessionId === 'latest' ? 'Henüz kayıtlı oturum yok.' : 'Seçilen oturum bulunamadı.');
    }
    if (!response.ok) throw new Error('Kayıtlar alınamadı. Sunucu bağlantısını kontrol edin.');
    const payload = await response.json();
    checkConsent(payload.oturum);
    if (!payload.oturum?.oturum_id || (sessionId !== 'latest' && !sameId(sessionId, payload.oturum.oturum_id))) {
      throw new Error('Sunucu seçilen oturumu döndürmedi.');
    }
    const raw = payload.olcum;
    if ([raw, payload.analiz_sonucu].some(row => row?.oturum_id != null &&
        !sameId(row.oturum_id, payload.oturum.oturum_id))) {
      throw new Error('Ölçümler seçilen oturumla eşleşmedi.');
    }
    const measurement = raw && [raw.olcum_zaman, raw.nabiz, raw.spo2, raw.sicaklik].some(v => v != null)
      ? normalizeMeasurement(raw) : null;
    const analysis = payload.analiz_sonucu ? normalizeAnalysis(payload.analiz_sonucu) : null;
    const triage = normalizeTriage(payload.triyaj_sonucu ?? {}, analysis);
    return {
      oturum: payload.oturum, measurement, analysis, triage,
      pastSessions: availableSessions(payload.gecmis_oturumlar),
      nextPage: payload.sonraki_sayfa,
      ended: ['completed', 'cancelled'].includes(payload.oturum.durum)
    };
  }

  async fetchOlder(before, signal) {
    const response = await fetch(`${this.apiBaseUrl}/api/sessions?before=${encodeURIComponent(before)}`, { signal });
    if (!response.ok) throw new Error('Eski oturumlar yüklenemedi.');
    const data = await response.json();
    return { sessions: availableSessions(data.gecmis_oturumlar), nextPage: data.sonraki_sayfa };
  }

  start(onData, onError, once = false) {
    this.stop();
    // Bir önceki oturumun geciken yanıtları yeni seçimi değiştirmemeli.
    const controller = new AbortController();
    this.controller = controller;
    const tick = async () => {
      try {
        const packet = await this.readNext(controller.signal);
        if (controller.signal.aborted) return;
        // 'latest' ilk kaydı bulur. Yeni bir oturum açılırsa kullanıcıyı kendiliğinden değiştirme.
        this.sessionId = packet.oturum.oturum_id;
        onData(packet);
        if (!once && !packet.ended && !controller.signal.aborted) {
          this.timerId = setTimeout(tick, this.intervalMs);
        }
      } catch (err) {
        if (!controller.signal.aborted) onError(err);
      }
    };
    tick();
  }

  stop() {
    this.controller?.abort();
    clearTimeout(this.timerId);
  }
}

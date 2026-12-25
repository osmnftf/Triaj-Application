import { afterEach, describe, it, expect, vi } from 'vitest';
import { DataReader, normalizeMeasurement, normalizeTriage } from '../src/services/dataReader.js';
import sample from '../src/mock/sampleSession.json';
import { sessionLabels } from '../src/format';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('DataReader ve Şema Normalizasyonu', () => {
  it('Olcum tablosu alanlarını doğru normalize eder', () => {
    const result = normalizeMeasurement({
      olcum_id: 10,
      oturum_id: 1,
      nabiz: '78',
      spo2: '98.5',
      sicaklik: '36.8',
      motion_detected: 0
    });
    expect(result.nabiz).toBe(78);
    expect(result.spo2).toBe(98.5);
    expect(result.motion_detected).toBe(false);
  });

  it('Kalite skoru eşiğin altındaysa tekrar ölçün döndürür', () => {
    const triage = normalizeTriage(
      { sonuc: 'normal', gerekce: 'Olağan aralık' },
      { analiz_id: 5, kalite_skoru: 0.4 }
    );
    expect(triage.sonuc).toBe('tekrar ölçün');
  });

  it('Onam durumu false olan oturumu reddeder', () => {
    const reader = new DataReader();
    expect(() =>
      reader.loadCustomSession({
        oturum: { oturum_id: 99, onay_durum: false },
        olcumler: []
      })
    ).toThrow(/Onam alınmamış/);
  });

  it('eksik ölçümleri sıfıra dönüştürmez', () => {
    expect(normalizeMeasurement({ nabiz: null, spo2: '', sicaklik: ' ' }))
      .toMatchObject({ nabiz: null, spo2: null, sicaklik: null });
  });

  it('aynı anda açılan oturumları uzun kimlikleri göstermeden ayırır', () => {
    const row = { anonim_kod: 'S001', baslangic: '2026-11-04T10:00:00Z' };
    const labels = sessionLabels([{ ...row, oturum_id: 'abc' }, { ...row, oturum_id: 'xyz' }]);
    expect(labels.get('abc')).not.toBe(labels.get('xyz'));
    expect(labels.get('xyz')).not.toContain('xyz');
  });

  it('katılımcı değiştiğinde yalnızca seçilen oturumun verilerini döndürür', async () => {
    const reader = new DataReader();
    const first = await reader.readNext();
    const other = first.pastSessions.find(s => s.anonim_kod !== first.oturum.anonim_kod);
    reader.setMode('simulator', other.oturum_id);
    const packet = await reader.readNext();
    expect(packet.oturum.anonim_kod).toBe(other.anonim_kod);
    expect(packet.history.every(m => m.oturum_id === other.oturum_id)).toBe(true);
    expect(packet.triage.sonuc).toBe('tekrar ölçün');
  });

  it('dosya geçmişindeki özetlerde ana oturumun ölçümlerini göstermez', async () => {
    const reader = new DataReader();
    reader.loadCustomSession(sample);
    expect((await reader.readNext()).measurement.oturum_id).toBe(101);
    reader.setMode('file', 100);
    const packet = await reader.readNext();
    expect(packet.summaryOnly).toBe(true);
    expect(packet.measurement).toBeNull();
    expect(packet.triage.sonuc).toBe('normal');
    reader.setMode('simulator');
    expect((await reader.readNext()).oturum.oturum_id).not.toBe(101);
  });

  it('farklı oturumların karıştığı dosyayı reddeder', () => {
    const reader = new DataReader();
    expect(() => reader.loadCustomSession({ ...sample, olcumler: [{ oturum_id: 100 }] }))
      .toThrow(/farklı oturumlara/);
  });

  it('api verisi yokken örnek geçmiş veya varsayılan sonuç eklemez', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ oturum: { oturum_id: 'a' }, olcum: { nabiz: null } })
    }));
    const reader = new DataReader({ mode: 'api', sessionId: 'a' });
    expect(await reader.readNext()).toMatchObject({ measurement: null, triage: null, pastSessions: [] });
    await expect(reader.fetchFromApi('b')).rejects.toThrow(/seçilen oturumu/);
  });

  it('en yeni oturumu bulduktan sonra aynı numarayı izler', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue({
      ok: true, json: async () => ({ oturum: { oturum_id: 'a' } })
    });
    vi.stubGlobal('fetch', request);
    const reader = new DataReader({ mode: 'api', sessionId: 'latest', intervalMs: 100 });
    reader.start(vi.fn(), vi.fn());
    await vi.advanceTimersByTimeAsync(110);
    reader.stop();
    expect(request.mock.calls.map(call => call[0])).toEqual(['/api/sessions/latest/latest', '/api/sessions/a/latest']);
  });

  it('eski isteğin gecikmiş yanıtı yeni oturumun yerine geçmez', async () => {
    vi.useFakeTimers();
    let finish;
    const old = new Promise(resolve => { finish = resolve; });
    vi.stubGlobal('fetch', vi.fn(() => old));
    const reader = new DataReader({ mode: 'api', sessionId: 'old' });
    const receive = vi.fn();
    reader.start(receive, vi.fn());
    reader.setMode('simulator');
    reader.start(receive, vi.fn(), true);
    finish({ ok: true, json: async () => ({ oturum: { oturum_id: 'old' } }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(receive).toHaveBeenCalledTimes(1);
    expect(receive.mock.calls[0][0].oturum.oturum_id).not.toBe('old');
  });
});

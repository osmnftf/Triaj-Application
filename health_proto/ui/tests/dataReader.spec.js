import { describe, it, expect } from 'vitest';
import { DataReader, normalizeMeasurement, normalizeTriage } from '../src/services/dataReader.js';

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
});

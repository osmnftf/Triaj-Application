import sample from './sampleSession.json';

// Yalnızca örnek veri modunda oynatılan sentetik kayıtlar.
const [watch, normal] = sample.gecmis_oturumlar;
const pulse = [72, 74, 73, 72, 76, 74, 75, 72, 74, 79, 75, 74, 76, 74, 73, 75, 74, 78, 74, 73];
const oxygen = [98, 98.1, 98.3, 98.2, 98, 97.9, 98.1, 98.2, 98, 98.1, 98.3, 98.2, 98.1, 98.1, 97.9, 98, 98.1, 98.3, 98.2, 98];
const temperature = [36.5, 36.5, 36.6, 36.6, 36.7, 36.6, 36.6, 36.5, 36.5, 36.5, 36.6, 36.6, 36.7, 36.7, 36.6, 36.6, 36.6, 36.5, 36.5, 36.6];

function createDemo(summary, pulseOffset = 0, oxygenOffset = 0, moving = false) {
  const { oturum_id, anonim_kod, cihaz_ad, baslangic, kalite_skoru, sonuc, gerekce } = summary;
  const olcumler = pulse.map((value, i) => ({
    oturum_id, olcum_id: i + 1,
    olcum_zaman: new Date(Date.parse(baslangic) + (i + 1) * 1000).toISOString(),
    nabiz: value + pulseOffset, spo2: oxygen[i] + oxygenOffset,
    sicaklik: temperature[i], motion_detected: moving
  }));
  const time = olcumler.at(-1).olcum_zaman;
  return {
    oturum: { oturum_id, anonim_kod, cihaz_ad, baslangic, onay_durum: true },
    olcumler,
    analiz_sonucu: { kalite_skoru, analiz_zaman: time },
    triyaj_sonucu: { sonuc, gerekce, sonuc_zaman: time, kaynak: moving ? 'quality_gate' : 'rule_engine' }
  };
}

const latest = {
  ...normal, oturum_id: 102, baslangic: '2026-11-05T06:30:00Z', kalite_skoru: 0.96,
  gerekce: 'Nabız, kandaki oksijen ve sıcaklık değerleri olağan aralıkta.', referans_kiyas: []
};
const motion = {
  oturum_id: 99, anonim_kod: 'SUBJ-SIM-002', cihaz_ad: 'ESP32-S3-Node-Sim',
  baslangic: '2026-11-01T08:45:00Z', kalite_skoru: 0.42, sonuc: 'tekrar ölçün',
  gerekce: 'Ölçüm sırasında hareket algılandı. Sabit durarak tekrar ölçün.', referans_kiyas: []
};

export const demoHistory = [latest, watch, normal, motion];
export const demoSessions = [createDemo(latest), sample, createDemo(normal, -5, 0.5), createDemo(motion, 18, -2, true)];

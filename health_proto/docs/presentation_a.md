# Sunum — A bölümü taslağı (veri hattı, sinyal işleme, ML)

Sahibi: **A** · Şablon: C'nin sunum şablonu (henüz gelmedi; gelince bu içerik ona taşınır). Hedef süre
~10 dk. Her slayttaki sayının kaynağı parantez içinde; sayıların hepsi sentetik/simülatör verisidir,
bu slaytlarda bunu açıkça söyle.

1. **Sorun ve sınır** — evde ön tarama, üç çıktı (`normal / izle / doktora başvurun`). Tıbbi cihaz değil,
   teşhis yok. Donanım: ESP32-S3 + MAX30102, MAX30205, MPU6050, INMP441. (CLAUDE.md)
2. **Veri hattı** — ESP32 → seri çerçeve (`A5 5A | tip | uzunluk | yük | xor`) → cihaz geçidi (Node.js) →
   gRPC → PostgreSQL. ESP32 gRPC konuşmadığı için geçit var (entegrasyon katmanı). Simülatör kartın yerine
   aynı baytları üretir, B ve C donanımı beklemedi. (`serial_protocol.md`, `simulator.md`)
3. **Canlı demo (simülatörle)** — simülatör → geçit `--ingest` → B'nin servisi → `vw_session_summary`.
   Yedek: `integration_check.md`'deki çıktı. (`integration_check.md`)
4. **Sinyal işleme** — PPG'den nabız (bant geçiren + otokorelasyon + tepe), SpO2 (oranların oranı, kalibre
   değil), solunum (PPG taban çizgisi + nefes sesi). Yarım hız hatasının düzeltilmesi (H4). (`analysis_result.md`)
5. **Kalite kapısı** — hareket, parmak yok, zayıf sinyal → değer yok, "tekrar ölçün". Neden ham PI değil
   `pulse_perfusion_index`: gürültü PI'yi şişiriyordu, eski hat gürültüden 70–88 bpm uyduruyordu (H5).
   (`decisions.md` 2026-11-23)
6. **Sentetik doğrulama** — 648 oturumluk ızgara: nabız OMH ≤ 0.39 bpm, ölçüt dışı 0. Nabızsız gürültüde
   108/108 `retry`. (`vitals_evaluation.md`)
7. **ML: özellikler ve ayırma** — 20 s pencere, 17 özellik, etiket protokol görevinden, test verisi
   **katılımcıya göre** ayrılır (aynı kişi hem eğitimde hem testte olmaz). 12 sanal katılımcı, 408 pencere.
   (`ml_features.md`)
8. **ML: dürüst bulgu** — sentetik veride kural kapısı görevleri zaten 60/60 ayırıyor; ML'in katkısı
   ölçülemez, çünkü bozulmaları kuralların varsaydığı yoldan ürettik. Model sentetik veriyle raporlanmaz.
   (`decisions.md` 2026-12-07)
9. **Sınırlılıklar** — donanımda denenmedi, eşikler sentetik, SpO2 kalibre değil, deri sıcaklığı ≠ vücut
   sıcaklığı, küçük örneklem. (`validation.md` §3)
10. **Kart gelince** — sensör testleri → bağlantı testi → protokol oturumları → referans kıyası → eşik
    ayarı ve ML'in gerçek katkısı. (`validation.md` §4)

## Muhtemel sorular

- *Neden ML, kural yetmiyor mu?* — Sentetikte yetiyor; gerçek veride kuralın kaçırdığı/yanlış reddettiği
  oturumları yakalamak için. Bunu ölçemedik, söylüyoruz.
- *Neden katılımcıya göre ayırma?* — Aynı kişinin pencereleri birbirine çok benzer; rastgele ayırma test
  başarısını şişirir.
- *SpO2'ye güvenilir mi?* — Hayır, kalibre değil; kırmızı bayrakta tek başına kullanılmıyor.
- *Sensör kopar veya hareket ederse?* — Kalite kapısı `retry` verir, ajan yorum yapmaz, "tekrar ölçün" der.

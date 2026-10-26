# CLAUDE.md

Bu dosya, depoda çalışan yapay zekâ asistanı (Claude / Cursor benzeri IDE) için proje bağlamını ve kuralları içerir. Dil: Türkçe (kod, değişken adları ve commit başlıkları İngilizce olabilir). Son güncelleme: 26 Ekim 2026.

## Proje özeti

Evde **ön tarama ve doktora yönlendirme** yapan bir araştırma prototipi. ESP32-S3 sensör düğümü veriyi USB seri ile PC'ye gönderir; PC'de sinyal işleme + ML + LLM ajanı çalışır ve basit bir triyaj çıktısı üretir: `normal` / `izle` / `doktora başvurun`.

- Okul projesi; **tıbbi cihaz değildir, teşhis koymaz, pazarlanmayacaktır.**
- Aynı proje birden çok derste kullanılır: SOA (YZM 3219), Veritabanı, Agent AI, Makine Öğrenmesi, AI IDE ve şirket projesi dersi. Notlandırma bireyseldir; herkes tüm sistemi anlatabilmelidir.
- Takım: 3 kişi. Plan 8 hafta: Hafta 1 = 26 Ekim haftası, bitiş 20 Aralık; teslimler aralık sonu, yaklaşık 10 gün tampon. Sunumlar son hafta, detaylı takvim duyurulunca kapanış haftası öne çekilebilir.
- Her sunumda sunum şablonu kullanılır ve herkese açık GitHub ile Trello bağlantıları paylaşılır.

## Takım ve sahiplik (iş bloğu ≈ 4 saat; hedef kişi başı ≤ 34 blok)

| Kişi | Alan | Ders sahipliği | Blok |
| --- | --- | --- | --- |
| A | ESP32 firmware, sensör doğrulama, veri toplama/onam/referans ölçüm, simülatör, sinyal işleme ve kalite kapısı, cihaz geçidi (seri → gRPC), referans cihazla doğrulama | Makine öğrenmesi | 33 |
| B | gRPC ve SOAP servisleri, API geçidi, orkestrasyon, hazır API, veritabanı (tasarım, nesneler, yetki/maskeleme), SOA ve DB sunum bölümleri | SOA, Veritabanı | 34 |
| C | ML modelleri, LLM ajanı ve kural motoru, Vue.js arayüzü, Trello/GitHub kuralları, ekip sözleşmesi, sunum şablonu ve birleştirme | Agent AI, şirket projesi | 34 |

Her alanın bir sahibi ve bir destek kişisi var (ayrıntı: roadmap dokümanı). Sahip yazar ve savunur, destek gözden geçirir. Bir alanda değişiklik yaparken sahibini PR/commit mesajında belirt.

## Mimari (SOA, 6 katman)

Katman adları ders notlarındaki modele göre eşlenir (hoca teyidi bekleniyor):

1. Operasyonel: ESP32-S3 ve sensörler, PostgreSQL
2. Servis bileşenleri: Python sinyal işleme, ML modeli, LLM ajanı
3. Servisler: gRPC (sensör akışı), SOAP/WSDL (oturum, onam, rapor), analiz servisi
4. İş süreci / orkestrasyon: ölç → kalite kontrol → analiz → triyaj
5. Entegrasyon: API geçidi, protokol çevirisi, cihaz geçidi (ESP32 gRPC konuşmaz)
6. Tüketici: Vue.js arayüzü

Akış: `ESP32 → (USB seri) → cihaz geçidi (Node.js) → gRPC → analiz (Python) → ajan (LLM + kural motoru) → API geçidi → Vue.js`. Veri PostgreSQL'e yazılır.

## Donanım

ESP32-S3, MAX30102 (PPG/SpO2, I2C 0x57), INMP441 (I2S mikrofon), MAX30205 (sıcaklık, I2C 0x48), MPU6050 (IMU, I2C 0x68), opsiyonel MR60BHA2 60 GHz radar (UART; voltaj ve çerçeve formatı **doğrulanmadı**). Radar ve sonar **isteğe bağlı**; zaman daralırsa ilk onlar çıkar.

## Dizin yapısı

```
health_proto/
  firmware/health_node/health_node.ino   # Arduino/C++, FreeRTOS ses görevi (donanımda denenmedi)
  pc/collector.py                        # seri çerçeve çözücü + kayıt
  pc/storage.py                          # Storage soyutlaması, SQLiteStorage (geçici, PostgreSQL'e geçilecek)
  pc/app.py                              # Streamlit prototip arayüz
  pc/requirements.txt, pc/README.md
```

Hedef yapıya eklenecekler: `proto/sensor.proto`, `wsdl/session.wsdl`, `db/` (şema, view, prosedür, fonksiyon, roller), `gateway/` (Node.js), `services/`, `analysis/` (Python), `agent/`, `ui/` (Vue.js), `simulator/`, `docs/` (ekip sözleşmesi, gereksinim belgesi, `decisions.md`).

## Seri çerçeve protokolü (sözleşme, 921600 baud)

`0xA5 0x5A | type (1 B) | len (2 B, little-endian) | payload | xor checksum`

Tipler: `0` HELLO (JSON), `1` SENSORS (JSON), `2` AUDIO (PCM16, 16 kHz), `3` RADAR (ham bayt). Hatalı checksum'da çözücü yeniden senkronize olur. **Bu çerçeveyi sahibi (A) ve gRPC istemcisini yazan (B) haber vermeden değiştirme.**

## Veritabanı (PostgreSQL, RDBMS seçeneği)

Veritabanı dersinin isterleri bu şemayla karşılanır; kesin puanlama ve "uygun bileşim yeterli" yorumu hocayla teyit edilecek.

- **Varlıklar (≥ 6):** katılımcı, cihaz, oturum, onam, ölçüm, referans ölçüm, ses kaydı, analiz sonucu, triyaj sonucu.
- **ER ve normalizasyon:** 3NF'e kadar; ölçüm tablosu oturumdan ayrı.
- **Bütünlük:** birincil ve yabancı anahtarlar, `ON DELETE` kuralları, anonim kod `UNIQUE`.
- **Kısıtlar (≥ 5, ≥ 3 tür):** PRIMARY KEY, FOREIGN KEY, UNIQUE, NOT NULL, CHECK (fizyolojik aralık; onamsız oturum açılamaz).
- **Performans:** oturum ve zaman üzerinde indeksler; `EXPLAIN ANALYZE` ile önce/sonra ölçümü belgele.
- **Nesneler:** ≥ 2 stored procedure (oturum başlatma, triyaj kaydetme), ≥ 5 view (canlı oturum, oturum özeti, referans farkı, triyaj geçmişi, analist için maskeli görünüm), ≥ 2 kullanıcı tanımlı fonksiyon (kalite skoru, referans sapması).
- **Yetki ve maskeleme:** uygulama, analist, yönetici rolleri; `GRANT`/`REVOKE`; analist yalnızca maskeli görünümü görür.
- **Ön yüz:** Vue.js (canlı ölçüm, geçmiş, rapor).
- Şema değişiklikleri migration dosyasıyla yapılır; tablo ve alan açıklamaları `db/` içinde tutulur.

## Ortak sözleşmeler (ilk 3 haftada sabitlenir)

Ekip sözleşmesi ve tamamlandı tanımı (C, H1) · seri çerçeve (A, H1) · `sensor.proto` (B, H1) · sensör simülatörü (A, H2) · ER ve DB şeması (B, H2) · `session.wsdl` (B, H3) · analiz sonuç şablonu (A, H3) · triyaj çıktı şablonu (C, H3). Sözleşme değişirse sahibi bekleyenlere aynı gün haber verir; bozucu değişiklik aşama sonuna bırakılır. Değişiklik `docs/decisions.md` içine kısa bir kayıtla yazılır.

## Kurallar (değiştirilemez)

- **Güvenlik/etik:** Çıktıda teşhis dili kullanma; yalnızca `normal`, `izle`, `doktora başvurun` + gerekçe. Kırmızı bayrak kuralları LLM'den bağımsız çalışır ve LLM'i geçersiz kılar.
- **Sabit JSON çıktı:** LLM çıktısı şemaya göre doğrulanır; doğrulama başarısızsa kural motorunun çıktısına dön.
- **Kalite kapısı:** Ölçüm kötüyse (hareket, zayıf sinyal) yorum yapma, "tekrar ölçün" de.
- **İnsan verisi:** Şimdilik onay gerekmiyor, ama veri **anonim kodla** tutulur; `collector.py` `--consent` olmadan oturum başlatmaz. Bu kontrolü kaldırma.
- **Depo herkese açık:** Ölçüm verisi, ses kaydı, `*.db`, `.env` ve API anahtarı **asla** commit edilmez (`.gitignore`: `*.db`, `audio/`, `data/`, `.env`). Anahtar sızarsa hemen yenile.
- Sensör doğruluğu sınırlıdır; sonuçlar referans cihazla (parmak oksimetresi, termometre) karşılaştırılarak raporlanır. Küçük örneklemden genel sonuç çıkarma; ML test verisi **katılımcıya göre** ayrılır.
- Donanımda denenmemiş kodu "çalışıyor" diye raporlama; denendiyse hangi kartta/sensörle denendiğini yaz.

## Teknoloji ve geçici kararlar

- Firmware: Arduino/C++ (SparkFun MAX3010x kütüphanesi). Servisler: Node.js (gRPC, SOAP). Sinyal işleme/ML: Python. Arayüz: Vue.js (prototipte Streamlit).
- Veritabanı: **PostgreSQL** seçildi; `Storage` soyutlamasının arkasında tut, SQLite yalnızca geçici/yedek.
- Hazır API: **geçici** hava kalitesi API'si. ProgrammableWeb kapandığı için slayttaki bağlantılar ölü; başka API'nin kabul edilip edilmeyeceği sorulacak.
- Gerçek donanım yokken sensör simülatörü kayıtlı oturumu tekrar oynatır; B ve C donanımı beklemez.

## Şirket projesi düzeni (açık ve sözleşmeli)

- **Trello** (herkese görünür): listeler Backlog, Bu hafta, Devam ediyor, İncelemede, Bitti. Etiketler: kişi (A, B, C), ders (SOA, DB, Agent AI, ML, AI IDE, Şirket), aşama. Her kartta sahip, destek, bitiş tarihi, kabul ölçütü ve PR bağlantısı. Kişi başı en fazla 3 kart "Devam ediyor"; kart, destek kişi onaylamadan Bitti'ye geçmez. Her aşama sonu için bir kapı kartı (üç kişi onaylar).
- **GitHub** (herkese açık): süreç kanıtı burada. `main` her aşama sonunda çalışır durumda ve README güncel olmalı; herkes kısa ömürlü kendi dalında çalışır, kendi commit'lerini atar. Ortak dosyaları tek kişi toptan yüklemez.
- **Tamamlandı tanımı:** kod gözden geçirildi, test var, README güncel, Trello kartı kapandı.
- Kararların gerekçesi `docs/decisions.md` içinde tutulur (neden gRPC, neden bu şema). Risk kaydı roadmap'teki tablodur; her pazartesi güncellenir.
- AI IDE dersi için kural dosyalarını (bu dosya dahil) ve önemli istemleri depoda sakla.
- Haftada iki görüşme: pazartesi 20 dk (Trello güncellenir, hedefler, sözleşme değişiklikleri, engeller), hafta sonu 45 dk aşama demosu (sahip 15 dk anlatır, diğer ikisi soru sorar).
- Her alanda destek kişi en az bir küçük parçayı kendisi yazar (çapraz öğretim).

## Komutlar

```bash
# PC tarafı
pip install -r pc/requirements.txt
python pc/collector.py --port COM5 --subject S001 --consent --notes "ilk deneme" --db data/health.db --audio-dir data/audio
streamlit run pc/app.py
```

Firmware: Arduino IDE / arduino-cli ile `firmware/health_node` derlenir (kart: ESP32-S3; I2C SDA=GPIO8, SCL=GPIO9; I2S BCLK=4, WS=5, SD=6; radar RX=18, TX=17).

## Aşamalar

| Aşama | Hafta | Tarih | Kapı |
| --- | --- | --- | --- |
| Kurulum | 1 | 26 Eki – 1 Kas | Trello ve GitHub herkese açık, sözleşme taslakları onaylı |
| Veri hattı | 2-3 | 2 – 15 Kas | Sensör veya simülatör verisi gRPC ile veritabanına yazılır |
| Servis | 4-5 | 16 – 29 Kas | Ham sinyalden analiz sonucu üretilir; DB nesneleri çalışır |
| Zeka | 6-7 | 30 Kas – 13 Ara | Bir ölçüm uçtan uca normal, izle veya doktora çıktısı verir |
| Kapanış | 8 | 14 – 20 Ara | Demo donanımla ve simülatörle çalışır; sunum ve linkler hazır |

Zaman daralırsa feda sırası: radar/sonar, ikinci ML modeli, arayüz süsleri. Çekirdek: sensör akışı, veritabanı, ajan, gRPC/SOAP.

## Açık sorular

- Agent AI ve ML: beklenen çıktı ve veri miktarı alt sınırı?
- SOA: hangi 6 katmanlı model; başka hazır API kabul edilir mi?
- Şirket projesi dersinin adı, isterleri ve teslimleri.
- Sunum şablonu ve kesin sunum takvimi.

## Asistan için notlar

- Değişiklik yapmadan önce ilgili sözleşmeyi ve sahibini kontrol et; kapsam dışı yeniden düzenleme yapma.
- Kullanıcı dosyaları elle düzenlediyse (örn. `pc/storage.py`) onların sürümünü esas al, geri alma.
- Emin olmadığın donanım ayrıntısını (voltaj, radar çerçevesi) uydurma; "doğrulanmadı" diye işaretle.

# CLAUDE.md

Bu dosya, depoda çalışan yapay zekâ asistanı (Claude / Cursor benzeri IDE) için proje bağlamını ve kuralları içerir. Dil: Türkçe (kod, değişken adları ve commit başlıkları İngilizce olabilir).

## Proje özeti

Evde **ön tarama ve doktora yönlendirme** yapan bir araştırma prototipi. ESP32-S3 sensör düğümü veriyi USB seri ile PC'ye gönderir; PC'de sinyal işleme + ML + LLM ajanı çalışır ve basit bir triyaj çıktısı üretir: `normal` / `izle` / `doktora başvurun`.

- Okul projesi; **tıbbi cihaz değildir, teşhis koymaz, pazarlanmayacaktır.**
- Aynı proje birden çok derste kullanılır (SOA, Veritabanı, Agent AI, Makine Öğrenmesi, AI IDE). Notlandırma bireyseldir; herkes tüm sistemi anlatabilmelidir.
- Takım: 3 kişi. Plan 8 haftalık (Hafta 1 = 14 Ekim 2026 haftası); teslimler aralık sonu, yaklaşık 3 hafta tampon.

## Takım ve sahiplik

| Kişi | Alan |
| --- | --- |
| A | ESP32 firmware, sensör doğrulama, veri toplama/onam/referans ölçüm, sinyal işleme, kalite kapısı, simülatör |
| B | gRPC ve SOAP servisleri, API geçidi, veritabanı, hazır API entegrasyonu, orkestrasyon |
| C | ML modelleri, LLM ajanı, kural motoru, Vue.js arayüzü |

Her alanın bir sahibi ve bir destek kişisi var. Sahip yazar ve savunur, destek gözden geçirir. Bir alanda değişiklik yaparken sahibini PR/commit mesajında belirt.

## Mimari (SOA, 6 katman)

Katman adları ders notlarındaki modele göre eşlenir (hoca teyidi bekleniyor):

1. Operasyonel: ESP32-S3 ve sensörler, veritabanı
2. Servis bileşenleri: Python sinyal işleme, ML modeli, LLM ajanı
3. Servisler: gRPC (sensör akışı), SOAP/WSDL (oturum, onam, rapor), analiz servisi
4. İş süreci / orkestrasyon: ölç → kalite kontrol → analiz → triyaj
5. Entegrasyon: API geçidi, protokol çevirisi, cihaz geçidi (ESP32 gRPC konuşmaz)
6. Tüketici: Vue.js arayüzü

Akış: `ESP32 → (USB seri) → cihaz geçidi (Node.js) → gRPC → analiz (Python) → ajan (LLM + kural motoru) → API geçidi → Vue.js`.

## Donanım

ESP32-S3, MAX30102 (PPG/SpO2, I2C 0x57), INMP441 (I2S mikrofon), MAX30205 (sıcaklık, I2C 0x48), MPU6050 (IMU, I2C 0x68), opsiyonel MR60BHA2 60 GHz radar (UART; voltaj ve çerçeve formatı **doğrulanmadı**). Radar ve sonar **isteğe bağlı**; zaman daralırsa ilk onlar çıkar.

## Dizin yapısı

```
health_proto/
  firmware/health_node/health_node.ino   # Arduino/C++, FreeRTOS ses görevi (donanımda denenmedi)
  pc/frames.py                           # seri çerçeve kodlayıcı/çözücü (sözleşme referansı)
  pc/collector.py                        # seri/TCP akışı → kayıt (--consent zorunlu)
  pc/storage.py                          # Storage soyutlaması, SQLiteStorage (geçici)
  pc/reference.py                        # referans cihaz ölçümü kaydı
  pc/app.py                              # Streamlit prototip arayüz
  pc/requirements.txt
  simulator/                             # sentetik oturum + kayıtlı oturumu tekrar oynatma (TCP/seri/dosya)
  analysis/                              # sinyal işleme, kalite kapısı, analiz sonuç şablonu (schema/)
  docs/                                  # serial_protocol.md, analysis_result.md, decisions.md, hardware_log.md
  tests/                                 # pytest (python -m pytest tests, health_proto içinden)
  README.md
```

Hedef yapıya eklenecekler: `proto/sensor.proto`, `wsdl/session.wsdl`, `gateway/` (Node.js), `services/`, `agent/`, `ui/` (Vue.js).

## Seri çerçeve protokolü (sözleşme, 921600 baud)

`0xA5 0x5A | type (1 B) | len (2 B, little-endian) | payload | xor checksum`

Tipler: `0` HELLO (JSON), `1` SENSORS (JSON), `2` AUDIO (PCM16, 16 kHz), `3` RADAR (ham bayt). Hatalı checksum'da çözücü yeniden senkronize olur. **Bu çerçeveyi sahibi (A) ve geçidi yazan (B) haber vermeden değiştirme.**

## Ortak sözleşmeler (ilk 3 haftada sabitlenir)

Seri çerçeve (A, H1) · `sensor.proto` (B, H1) · sensör simülatörü (A, H2) · `session.wsdl` (B, H2) · DB şeması (B, H2) · analiz sonuç şablonu (A, H3) · triyaj çıktı şablonu (C, H3). Sözleşme değişirse sahibi bekleyenlere aynı gün haber verir; bozucu değişiklik aşama sonuna bırakılır.

## Kurallar (değiştirilemez)

- **Güvenlik/etik:** Çıktıda teşhis dili kullanma; yalnızca `normal`, `izle`, `doktora başvurun` + gerekçe. Kırmızı bayrak kuralları LLM'den bağımsız çalışır ve LLM'i geçersiz kılar.
- **Sabit JSON çıktı:** LLM çıktısı şemaya göre doğrulanır; doğrulama başarısızsa kural motorunun çıktısına dön.
- **Kalite kapısı:** Ölçüm kötüyse (hareket, zayıf sinyal) yorum yapma, "tekrar ölçün" de.
- **İnsan verisi:** Şimdilik onay gerekmiyor, ama veri **anonim kodla** tutulur; `collector.py` `--consent` olmadan oturum başlatmaz. Bu kontrolü kaldırma.
- Kişisel veri, gerçek isim veya kayıtlı WAV/oturum dosyalarını repoya commit etme (`.gitignore`: `*.db`, `audio/`, `data/`).
- Sensör doğruluğu sınırlıdır; sonuçlar referans cihazla (parmak oksimetresi, termometre) karşılaştırılarak raporlanır. Küçük örneklemden genel sonuç çıkarma; ML test verisi **katılımcıya göre** ayrılır.
- Donanımda denenmemiş kodu "çalışıyor" diye raporlama; denendiyse hangi kartta/sensörle denendiğini yaz.

## Teknoloji ve geçici kararlar

- Firmware: Arduino/C++ (SparkFun MAX3010x kütüphanesi). Servisler: Node.js (gRPC, SOAP). Sinyal işleme/ML: Python. Arayüz: Vue.js (prototipte Streamlit).
- Veritabanı: **geçici** PostgreSQL (SQLite yedek); `Storage` soyutlamasının arkasında tut, DBMS hoca cevabına göre değişebilir.
- Hazır API: **geçici** hava kalitesi API'si. ProgrammableWeb kapandığı için slayttaki bağlantılar ölü; başka API'nin kabul edilip edilmeyeceği sorulacak.
- Gerçek donanım yokken sensör simülatörü kayıtlı oturumu tekrar oynatır; B ve C donanımı beklemez.

## Çalışma düzeni

- Süreç kanıtı **GitHub**: ortak ana dal (`main`) her aşama sonunda çalışır durumda ve README güncel olmalı; herkes kısa ömürlü kendi dalında çalışır, kendi commit'lerini atar. Ortak dosyaları tek kişi toptan yüklemez.
- Kararların gerekçesi yazılı tutulur (neden gRPC, neden bu şema) — `docs/decisions.md` içine kısa notlar.
- AI IDE dersi için kural dosyalarını (bu dosya dahil) ve önemli istemleri depoda sakla.
- Haftada iki görüşme: pazartesi 20 dk hedefler/engeller, hafta sonu 45 dk aşama demosu (sahip 15 dk anlatır, diğer ikisi soru sorar).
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

Temel (H1) → Veri hattı (H2-3) → Analiz (H4-5) → Zeka (H6-7) → Entegrasyon (H8). Her aşama bir kapıyla kapanır; son kapı: demo hem donanımla hem simülatörle çalışır, belgeler hazır. Zaman daralırsa feda sırası: radar/sonar, ikinci ML modeli, arayüz süsleri. Çekirdek: sensör akışı, veritabanı, ajan, gRPC/SOAP.

## Açık sorular (hocalardan)

- Veritabanı: hangi DBMS ve gereksinimler (ER, trigger, görünüm, transaction)?
- Agent AI ve ML: beklenen çıktı ve veri miktarı alt sınırı?
- SOA: hangi 6 katmanlı model; başka hazır API kabul edilir mi?
- Her ders için kesin teslim ve sunum tarihleri.

## Asistan için notlar

- Değişiklik yapmadan önce ilgili sözleşmeyi ve sahibini kontrol et; kapsam dışı yeniden düzenleme yapma.
- Kullanıcı dosyaları elle düzenlediyse (örn. `pc/storage.py`) onların sürümünü esas al, geri alma.
- Emin olmadığın donanım ayrıntısını (voltaj, radar çerçevesi) uydurma; "doğrulanmadı" diye işaretle.

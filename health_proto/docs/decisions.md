# Karar notları

Kısa gerekçeler; her karar tarih ve sahip ile.

## 2026-10-20 · A · Seri çerçevede checksum kapsamı
XOR `type`, `len` ve payload'u kapsar, senkron baytlarını kapsamaz. Senkron sabit olduğu için
eklemek bilgi katmaz; `len`'i dahil etmek bozuk uzunluğun yanlış çerçeve kesmesini yakalar.

## 2026-10-20 · A · SENSORS çerçevesi JSON, 250 ms paket
Örnek başına çerçeve yerine 250 ms'lik paket: başlık/JSON yükü azalır (~4 çerçeve/s), geçitte (B)
çözmek kolay kalır. Ses yüksek hızlı olduğu için ikili (PCM16) ayrı tipte.

## 2026-10-20 · A · TCP okumada pyserial yerine doğrudan socket
pyserial'ın `socket://` okuyucusu bağlantı kapanırken o çağrıda tamponladığı baytları atıyordu (testte
son çerçeve kayboldu). Collector TCP için doğrudan `socket.recv` kullanır; seri port için pyserial kalır.

## 2026-10-20 · A · SQLite geçici şema
Asıl DB şemasının sahibi B. `Storage` arayüzü korunur; PostgreSQL'e geçişte yalnızca uygulama değişir.
`sessions.consent` CHECK (consent = 1) ile onamsız oturum DB seviyesinde de engellenir.

## 2026-10-26 · A · Sensörler ana firmware'den önce ayrı sketch'lerle denenir
`firmware/sensor_tests/` altındaki her sketch tek bir sensörü, ana firmware ile aynı ayarlarla okur ve
insan okunur özet basar. Hata ayıklarken çerçeve protokolü ve diğer sensörler devre dışı kalır; bir sensör
burada çalışıyorsa ana firmware'deki aynı kod da çalışır.

## 2026-10-26 · A · link_check onam istemez çünkü hiçbir şey kaydetmez
Oturum öncesi cihaz kontrolü katılımcı yokken yapılır ve yalnızca özet basar. Veri kaydeden tek yol
collector'dır ve `--consent` kontrolü orada kalır.

## 2026-10-26 · A · Ad–kod eşlemesi tutulmaz; ses kaydı ayrı onay
Katılımcı kodunu yalnızca katılımcıya verilen kart taşır; silme talebi kodla yapılır. İmzalı form kodsuz
saklanır, böylece form ile veri bağlanamaz. Nefes sesi daha hassas olduğu için ayrı onay kutusu var;
onay yoksa collector `--no-audio` ile çalışır.

## 2026-10-26 · A · Oturum notları `anahtar=değer` biçiminde
`protocol=v1 task=rest|motion|nofinger` gibi notlar ML veri setinde etiket ve filtre olarak kullanılır;
serbest metin elle temizlik gerektirirdi. Asıl DB şemasında (B) bu alanlar sütun olabilir.

## 2026-10-20 · A · Simülatör TCP üzerinden de yayın yapar
Windows'ta sanal seri port çifti (com0com) kurulum ister; TCP sunucusu kurulumsuz çalışır.
Collector `socket://host:port`, Node.js geçidi `net.connect` ile aynı bayt akışını okur. Seri port
hedefi (`--serial`) de korunur.

## 2026-11-02 · A · Cihaz geçidi ayrı klasörde: `device_gateway/`
B'nin API geçidiyle karışmasın diye cihaz geçidi (A) ayrı klasörde ve kendi `package.json`'ı ile durur.
Çerçeve çözücü JS'e taşındı; Python referansıyla aynı davrandığı altın test verisiyle
(`device_gateway/test/fixtures/`) doğrulanır.

## 2026-11-02 · A · Geçit önce JSONL yazar, gRPC sensor.proto sabitlenince
`sensor.proto` (B) gelmeden geçit bloklanmasın diye çerçeveler düz mesajlara çevrilip JSONL yazılıyor.
Mesaj alanları `docs/gateway_messages.md`'de B'ye öneri olarak duruyor; gRPC çıkışı Hafta 3'te eklenir.

## 2026-11-03 · A · Analiz sonuç şablonu Hafta 3'ten öne çekildi
C'nin ajan araçları ve B'nin rapor servisi bu şablonu bekliyor; simülatör hazır olduğu için taslak v1.0
şimdi yazıldı. Çıktı yalnızca sayısal tahmin ve kalite içerir, triyaj kararı içermez. `retry` durumunda
tüm vital değerleri `null` döner (kalite kapısı kuralı). Hafta 3 sonuna kadar C ve B yorumuyla sabitlenir.

## 2026-11-03 · A · İlk oturum kaydı simülatörle
Kart henüz yok; Hafta 2'nin "ilk oturum kaydı" maddesi sentetik oturumla (S900, `source=synthetic`)
yapıldı ve analiz hattından geçirildi. Donanımla ilk kayıt `docs/hardware_log.md`'ye ayrıca yazılacak.
Simülatör TCP'de tek istemciye yayın yaptığından collector ve geçit aynı anda bağlanamaz; gerekirse
Hafta 3'te çoklu istemci eklenir.

## 2026-11-14 · A · gRPC çıkışı A'nın proto önerisiyle; B'nin sensor.proto'su derlenmiyor
B'nin `proto/sensor.proto` dosyası (`b/week1-sensor-proto`, b080da4) iki kapanmamış mesaj ve çift tanım
yüzünden derlenmiyor; ayrıca ham PPG yerine bpm/spo2 taşıyor, oysa bunları geçit bilmez. Geçit bloklanmasın
diye gRPC çıkışı `device_gateway/proto/sensor_proposal.proto` ile yazıldı: B'nin paket/servis/RPC/zarf adları
korunur, yalnızca payload ham paketlere çevrilir. Bulgular `docs/sensor_proto_review.md`'de; karar B'nin.
Proto çalışma anında yüklendiği için (`--proto`) B'nin dosyasına geçiş yalnızca `grpc_sink.js`'deki eşlemeyi etkiler.

## 2026-11-14 · A · gRPC'de geri basınç: sensör bekler, ses atılır; servis yokken geçit durmaz
Sensör paketleri analiz için vazgeçilmez, ses ise bant genişliğinin çoğu; servis yavaşsa ses parçaları
sayılarak atılır. Servis yokken mesajlar atılır ve en erken 1 s sonra yeni akış açılır; yeni akış son
`device_info` ile başlar ki servis örnekleme hızlarını bilsin. Geçit DB'ye yazmaz ve tamponlamaz —
kalıcılık B'nin servisinin işi.

## 2026-11-14 · A · Sahte SensorService yalnızca test/deneme için
`device_gateway/tools/mock_sensor_service.js` akışı sayar, hiçbir şey kaydetmez. Veri hattı kapısı
("veri gRPC ile veritabanına yazılır") bununla **kapanmaz**; B'nin gRPC → PostgreSQL servisi gerekir.

## 2026-11-14 · A · Analiz sonuç şablonu v1.0 A tarafında donduruldu
Hafta 2'deki taslağa alan eklenmedi. Şema, örnekler, kalite kodu tablosu ve `analyze.py` bir sözleşme
testiyle (`tests/test_analysis_contract.py`) birbirine bağlandı. C ve B'den yorum gelmedi; onayları
Trello kartında bekleniyor, o zamana kadar durum "sabitleme adayı".

## 2026-11-14 · A · Simülatör TCP'de `--loop` ile çoklu istemci
Collector ve geçit aynı anda bağlanabilsin diye her istemci ayrı iş parçacığında, akışı baştan alır.
`--loop` yokken davranış aynı (tek istemci, bir kez). Bayt akışı ve HELLO alanları değişmedi.

## 2026-11-15 · A · Nabız ve solunumda yarı hız hatası: en kısa güçlü otokorelasyon tepesi
Sentetik ızgara değerlendirmesi (`analysis/evaluate.py`) iki hata buldu: zayıf perfüzyon + gürültüde nabız
110–180 bpm'de yarıya/üçte bire düşüyordu (54 durumun 22'si ölçüt dışı, üstelik kalite `ok`), hızlı solunum +
yavaş nabızda PPG solunumu yarıya düşüyordu. Neden: otokorelasyon periyodun katlarında da tepe yapar ve
en yüksek tepe 2T/3T olabilir; tepe sayımı bu periyotla sınırlandığı için iki yöntem birbirini doğruluyordu.
Çözüm: en yüksek tepenin %85'ine ulaşan en kısa gecikmeli tepe seçilir. Ses zarfında uygulanmaz, çünkü orada
nefes alma/verme tümsekleri yarı periyotta gerçekten güçlü bir tepe yapar.

## 2026-11-15 · A · Nabız, medyan yerine medyana yakın aralıkların ortalamasından
Tepe konumları 10 ms'ye yuvarlı olduğundan medyan aralık 150 bpm'de 150/153.8 basamakları veriyordu
(hata 3.8 bpm, ölçüt dışı). Medyanın ±%25'i içindeki aralıkların ortalaması basamağı ortalar; kaçan veya
fazla sayılan vuruşlar dışarıda kalır. Şema değişmedi, `pipeline_version` 0.2.0 oldu.

## 2026-11-15 · A · Bulgu: perfüzyon indeksi gürültüyle şişiyor (Hafta 5 kalite kapısı işi)
Aynı zayıf sinyalde temiz kayıt `weak_signal` ile reddedilirken (PI 0.0016–0.0019) gürültülü kayıt geçiyor
(PI 0.0022–0.0024): PI yüzdelik genlikten hesaplandığı için gürültüyü de sinyal sayıyor ve nabız arttıkça
düşüyor. Şimdilik değiştirilmedi; verilen değerler bu koşulda doğru (hata < 2 bpm). Kalite kapısı kartında
(H5) gürültüden bağımsız bir ölçütle ele alınacak.

## 2026-11-15 · A · Referans kıyas tablosu aracı hazır, gerçek veri yok
`analysis/compare_reference.py` referansı olan oturumları analiz edip ölçüt başına yanlılık/OMH tablosu
üretir. Kart henüz yok; araç yalnızca sentetik oturumlarla denendi ve o satırları "doğruluk kanıtı değil"
diye işaretler. Oturum satırları ölçüm verisidir, `data/` altında kalır; rapora yalnızca özet girer.

## 2026-11-23 · A · Kalite kapısı nabız bileşeninin gücüne bakar, ham PI'ye değil
H4 bulgusunun devamı. Parmak temasta ama nabız yokken (`--perfusion 0 --ppg-noise 400`) ham PI 0.0024 ile
eşiği geçiyordu ve eski hat 12 denemenin 12'sinde `degraded` + 70–88 bpm **uydurulmuş nabız** veriyordu.
Yeni ölçütler: `pulse_periodicity` (vuruş periyodunda otokorelasyon ≈ sinyal/(sinyal+gürültü); yalnızca
gürültüde 0.1–0.2) ve `pulse_perfusion_index` = PI·√periyodiklik. `weak_signal`: pulse PI < 0.002 veya
periyodiklik < 0.3. Aynı zayıf nabız artık temiz ve gürültülü kayıtta aynı pulse PI'yi verir (±%15).
PI bandı 0.7–3.5 Hz'den 0.7–8 Hz'e genişledi: dar bant yüksek nabızda dalga harmoniklerini kesip PI'yi
180 bpm'de 55 bpm'dekinin ~%55'ine düşürüyordu (şimdi ~%75). Alt kenar 0.7 Hz kaldı ki hızlı solunum
(≤ 0.6 Hz) PI'ye karışmasın. Kod ve şema değişmedi (`metrics` açık sözlük), `pipeline_version` 0.3.0.
Eşikler yine **yalnızca sentetik veriyle** seçildi; ilk gerçek oturumlarda ayarlanacak.

## 2026-11-23 · A · İlk gerçek oturumlar ertelendi: kart yok
Hafta 5'in ikinci maddesi donanım gerektiriyor; ESP32-S3 ve sensörler henüz elde değil, `hardware_log.md`'de
derlemeden başka deneme yok. Kalite kapısı ve referans kıyas aracı gerçek veriyi bekliyor; kart gelince sıra:
sensör test sketch'leri → `link_check` → protokole göre ilk oturumlar → `compare_reference.py`.

## 2026-12-07 · A · Hafta 6'nın "daha çok oturum"u sentetik kohortla
Kart hâlâ yok. Gerçek oturum yerine `simulator/make_sessions.py` protokoldeki oturumları (R ×2, M, F) ve
yalnızca sentetik bir "zayıf temas" oturumunu sanal katılımcılar için DB'ye yazar. Her katılımcının kendi
fizyolojisi ve sensör gürültüsü var ki katılımcıya göre ayırma anlamlı olsun. Kodlar protokolde ekip/sentetik
için ayrılan S900–S999 aralığına zorlanır, `source=synthetic`; R oturumlarına eklenen referans değerleri
cihaz adında "gerçek cihaz değil" taşır. Gerçek veri yerine geçmez; ML sonucu olarak raporlanmaz.

## 2026-12-07 · A · ML satırı 20 s pencere, etiket oturum notundan
Oturum başına tek satır 12 katılımcıda 60 örnek verirdi; 20 s/10 s kaydırmalı pencere 408 verir. 20 s kalite
kapısının analiz alt sınırı; solunum (30 s ister) bu yüzden özelliklerde yok. Etiket notlardaki `task=`
alanından (26 Ekim kararı: notlar `anahtar=değer`), pencere düzeyinde elle etiket yok; M oturumundaki
hareketsiz pencereler gürültülü etiket olarak kalır. Özellikler kapının kararını değil ham ölçütlerini
taşır. Pencereler aynı oturumdan geldiği için ayırma `split_by_subject` ile katılımcıya göre.

## 2026-12-07 · A · Bulgu: sentetik veride ML kurala bir şey katamaz
Aynı kohortta kural tabanlı kapı 60 oturumun hepsinde görevle uyuştu. Sentetik bozulmalar kuralların
varsayımlarıyla (DC düşer, IMU oynar, periyodiklik kaybolur) üretildiği için beklenen sonuç. ML'in katkısı
(kuralın kaçırdığı veya yanlış reddettiği oturumlar) ancak gerçek oturumlarla ölçülebilir; Hafta 7'nin
referans kıyas verisiyle birlikte toplanmalı. C'nin sınıflandırıcısı bu CSV biçimini kullanabilir.

## 2026-12-07 · A · B'nin gRPC sunucusu kontrol edildi; geçit hâlâ öneri proto'sunda
`b/week1-sensor-proto` 5 Aralık'ta `services/grpc/server.js` ve `db/schema.sql` aldı. `proto/sensor.proto`
14 Kasım'dan beri aynı ve hâlâ derlenmiyor (`@grpc/proto-loader`: `duplicate name 'StreamResponse'`);
sunucu bu dosyayı yüklediği için başlamaz. Sunucu mesajları yalnızca log'a basıyor, DB'ye yazmıyor;
`Olcum` tablosu ham PPG değil bpm/spo2 sütunları taşıyor. Geçit değişmedi; bulgular
`docs/sensor_proto_review.md`'de duruyor, A'nın H6 Trello kartına yazıldı. Veri hattı kapısı açık.

## 2026-12-13 · A · Geçit B'nin proto'suna ikinci çıkışla bağlandı (`--ingest`)
B 12 Aralık'ta `sensor.proto`'yu yeniden yazdı. Dosya artık derleniyor ama `SensorIngest.StoreMeasurement`
tek çağrılı (unary) ve yalnızca türetilmiş değer taşıyor (bpm, spo2, rms, °C, ivme). Ham PPG taşımıyor.
Sözleşmenin sahibi B olduğu için proto'ya dokunulmadı. Geçit ikinci bir çıkış aldı: `--ingest` her 1 s'de
hareket, sıcaklık ve ses RMS'i yollar. Nabız ve SpO2 analizden sonra `tools/store_analysis.js` ile yazılır
(`retry` ise hiçbir şey yazılmaz). A'nın ham akış önerisi (`--grpc`) analiz servisi için kalıyor.
Testler B'nin proto'sunun kopyasıyla (`proto/sensor_b.proto`, @45d5255) çalışıyor. B'nin dalı main'e
girince kopya silinir.

## 2026-12-13 · A · Entegrasyon testi geçici PostgreSQL ile yapıldı; veri hattı kapısı simülatörle geçti
Makinede PostgreSQL yok. Depo dışında `embedded-postgres` ile PostgreSQL 19 açıldı; B'nin şema, nesne ve üç
servisi değiştirilmeden çalıştırıldı. Simülatör → geçit → gRPC → DB → analiz → API → triyaj zinciri çalıştı.
B'nin dalında iki engelleyici eksik var: `services/db.js` yok, `services/grpc/package.json` boş. Ayrıca
analist rolü `subject_code` görebiliyor (maskeleme sızıntısı). Ayrıntı ve B/C'ye bulgular:
`docs/integration_check.md`. Otomatik teste çevrilmedi; DB ve servisler depoda çalışır durumda değil.

## 2026-12-13 · A · Hafta 7'nin referans kıyası yine sentetik; Hafta 8 belgeleri yazıldı
Kart hâlâ yok. `compare_reference.py` sentetik kohortta uçtan uca çalıştırıldı: 24 oturum, 12 katılımcı,
nabız OMH 0.82 bpm. Bu, aracın çalıştığını gösterir; doğruluk kanıtı değildir. Doğrulama sonuçları ve
sınırlılıklar `docs/validation.md`'de, sunum taslağı `docs/presentation_a.md`'de.

## 2026-12-17 · A (entegrasyon) · Üç dal birleştirildi; B ve C bulguları düzeltildi
`integration/week8` dalında `b/week1-week8`, `a/week8-integration` ve `c` birleştirildi (tek çakışma
`.gitignore`). Sahipler: B (servisler, DB, proto), C (ajan, arayüz). Değişiklikler sahiplerin gözden
geçirmesine açık; ayrıntı ve doğrulama `docs/integration_check.md` sonunda.

- **Triyaj etiketleri:** çıktı şablonu (C) Türkçe, DB kodu İngilizce kalır. Eşleme tek yerde,
  `services/gateway/orchestrator.js`: `normal↔normal`, `izle↔monitor`, `doktora başvurun↔seek_care`,
  `tekrar ölçün↔remeasure`. DB şemasına dokunulmadı.
- **Orkestrasyon:** `POST /api/triage/:id` analiz sonucunu (v1.0) alır → `analysis_result` satırı →
  `retry` ise ajana sorulmadan `tekrar ölçün` → değilse C'nin ajanı (`POST :8002/api/triage`) → ajan
  yoksa geçitteki `runTriage` (`kaynak: gateway_fallback`). Eski gövde hâlâ kabul edilir.
- **Kalite skoru:** hat sayısal skor üretmiyor. Ajan ve arayüz 0–1 skor beklediği için `quality.status`
  sabit eşlenir: `ok 1.0`, `degraded 0.7`, `retry 0.0`. Ölçüm değildir; DB'de `quality_score` NULL kalır.
- **Deri sıcaklığı** ajana `sicaklik` olarak gönderilmez (ateş kuralı vücut sıcaklığı içindir).
- **Proto:** `HeartRate.spo2` → `optional double` (kablo uyumlu). SpO2'siz nabız artık 0 yerine NULL yazılır.
  Geçitteki kopya (`sensor_b.proto`) silindi; geçit depo kökündeki `proto/sensor.proto`'yu kullanır.
- **`triage_result.source`** sütunu eklendi (`ALTER ... ADD COLUMN IF NOT EXISTS`), `sp_save_triage`
  isteğe bağlı 4. parametre aldı. Arayüzdeki "Kaynak" etiketi artık gerçek kaynağı gösteriyor.
- **Portlar:** geçit 3000, SOAP 8001, ajan 8002 (eskiden 3000, çakışıyordu), gRPC 50051, arayüz 5173.

## 2026-12-18 · A (entegrasyon), sahibi B · A–B sorun listesi: proto uyumu, eksik testler, SQL yetkileri
Gelen listedeki üç A–B maddesi `fix/a-b-contract-tests-grants` dalında kapatıldı; B'nin gözden geçirmesine açık.

- **gRPC .proto uyumu.** İki sözleşme vardı ve ikisi de `iot.sensors.SensorData`'yı farklı alanlarla
  tanımlıyordu: aynı süreçte yüklenince `duplicate name 'SensorData'` (denendi). A'nın ham akış önerisi
  `proto/sensor_raw.proto`'ya taşındı ve `iot.sensors.raw` paketini aldı; B'nin `proto/sensor.proto`'su
  değişmedi. İkisi de artık `proto/` altında. `test/proto_contract.test.js` geçidin (A) ürettiği istekleri
  B'nin gerçek gRPC sunucusuna yollar, her alanın B'nin proto'sunda olduğunu (bilinmeyen alan sessizce düşmesin)
  ve değerlerin doğru sütuna gittiğini sınar.
- **B'nin testleri eksik çalışıyordu.** Kök `npm test` yalnızca orkestratörün saf fonksiyonlarını sınıyordu;
  gRPC, SOAP, API geçidi ve DB nesneleri hiç sınanmıyordu. Servisler artık içe aktarılabilir (sunucu yalnızca
  doğrudan çalıştırılınca dinler; davranış aynı). Eklenenler: `test/services.test.js` (sahte DB),
  `test/db.test.js` (gerçek PostgreSQL, `TEST_DATABASE_URL`). DB yoksa `npm test` bunları "skipped" sayar;
  `npm run test:db` ve CI ise başarısız olur, yani sessizce atlanamaz. `.github/workflows/test.yml` her push'ta
  PostgreSQL 16 ile dört test takımını da çalıştırır. `npm run test:all` yerelde aynısını yapar.
- **SQL yetkileri: ZIP ile canlı DB farklı.** B'nin teslim ZIP'i (`db/001_…004_*.sql`) ve
  `docs/DB_Raporu_PostgreSQL_Guncel.pdf` analiste üç view veriyor (ikisi `subject_code` içerir); depo 17 Aralık'ta
  bunu yalnızca maskeli view'a indirdi. Eski blok yalnızca `GRANT` eklediği için ZIP'ten kurulmuş bir DB'de
  `db:init` sonrası bile fazla izin kalabiliyordu. Ayrıca `app_role`'un BIGSERIAL sayaçlarında `USAGE`'ı yoktu
  (uygulama rolüyle INSERT yapılamaz), view ve prosedür izni yoktu; analist PUBLIC varsayılanıyla prosedür
  çalıştırabiliyordu. Yetki bloğu artık önce sıfırlar, sonra verir. Rutinler adıyla yazıldı, çünkü
  `ALL ROUTINES` pgcrypto'nun `gen_random_uuid`'sini de kapsar. Beklenen matris `db/grants_expected.json`;
  `npm run db:check-grants` canlı DB'yi bununla karşılaştırır ve davranışı `SET ROLE` ile dener.
  **Denendi** (embedded-postgres 19, Windows): önceki SQL'le kurulan DB'de 25 fark bulundu, `db:init` sonrası
  fark kalmadı. B'nin canlı DB'sinde henüz çalıştırılmadı.
- **B'nin yapacakları:** canlı DB'de `npm run db:init` ardından `npm run db:check-grants` (çıktı 0 olmalı);
  ZIP'i depodaki `db/` dosyalarından yeniden üretmek; raporun 9. bölümünü güncellemek (analist yalnızca
  `vw_analyst_masked`; `app_role` view, sayaç ve rutin izinleri). Rapordaki dosya adları (`001_schema.sql` …)
  depodakilerden (`schema.sql` …) farklı, o da düzeltilmeli.

## 2026-12-19 · A · Geçit oturumu SOAP ile açar; referans ölçümleri PostgreSQL'e yazılır

- **SOAP akışa girdi.** Oturum UUID'si şimdiye kadar elle (SOAP istemcisiyle) alınıp `--session`'a
  yazılıyordu; SOAP servisini çağıran bir bileşen yoktu. Geçit artık `--soap URL --subject KOD --consent`
  ile `SessionService.StartSession`'ı kendisi çağırır ve dönen UUID ile `--ingest` yapar
  (`device_gateway/src/soap_session.js`, ek paket yok, document/literal zarf elle). Onam kuralı korunur:
  `--consent` yoksa istek servise hiç gitmez; servis de ayrıca reddeder. B'nin WSDL'i ve servisi değişmedi.
- **Referans ölçümleri yalnızca SQLite'taydı.** `pc/reference.py` yerel `reference_measurements` tablosuna
  yazıyordu; PostgreSQL'deki `reference_measurement` boş kaldığı için `vw_reference_difference` ve
  `fn_reference_deviation` hiç veriyle çalışmıyordu. `device_gateway/tools/store_reference.js` bu tabloya
  yazar (uygulama rolü yeter) ve `--report` ile farkı view üzerinden özetler. Tabloya yazan bir gRPC/SOAP
  ucu yok; doğrudan DB yazımı geçici, B bir uç eklerse araç ona geçer. Solunum hızının sütunu yok.
  Tabloda CHECK olmadığı için aralıklar (ölçüm tablosundakiyle aynı) araçta denetlenir; B'ye öneri: aynı
  CHECK'ler `reference_measurement`'a da eklensin.
- **Denenen:** birim testleri (sahte SOAP sunucusu, sahte DB); istemci B'nin gerçek SOAP sunucusuna (node-soap,
  DB sahte) bağlandı: `StartSession`/`GetSession` çalıştı, onamsız istek Fault ile döndü. node-soap Fault'u
  SOAP 1.2 biçiminde (`Reason/Text`) döndürüyor; istemci iki biçimi de okuyor. CI'da (PostgreSQL 16,
  `device_gateway/test/db_flow.test.js`) uçtan uca geçti: SOAP → `session`, gRPC → `measurement`,
  `app_role` ile `reference_measurement` → `vw_reference_difference` (nabız farkı 2, SpO2 farkı 1).
  **Denenmedi:** gerçek kart ve gerçek referans cihazla. Tekrar üretme adımları `device_gateway/README.md`.

## 2026-12-22 · A (sunum hazırlığı), sahibi B · `vw_analyst_masked` oturum başına tek satır

gRPC her istekte tek değer yazdığı için `measurement` satırlarının çoğunda yalnızca bir sütun dolu; view ölçüm
başına satır döndürünce analist uç (`/api/analyst/sessions`) nabız ve SpO2'yi `null` gösteriyordu (gerçek
PostgreSQL 17'de görüldü). View artık oturum başına tek satır döndürür; her değer kendi son dolu satırından
gelir (`vw_live_session` ile aynı yaklaşım). Sütun adları ve yetkiler değişmedi, `participant` hâlâ `MASKELI`.
Test: `test/db.test.js` (tek satır, değerler dolu, `subject_code` sızmıyor). Sahibi B'ye haber verilecek.

## 2026-12-25 · A (sunum hazırlığı), sahipleri C (ajan) ve B (geçit) · Ajan kuraldan hafif karar veremez; yedek kurallar eşitlendi

- **Ajan:** kırmızı bayrak dışında kural motoru yalnızca LLM çıktısı geçersizse kullanılıyordu. 14 örnekli pilot model
  sınır değerlerde (SpO2 92, nabız 105) "normal" dediği için "izle" sonucu çıkmıyordu. Artık geçerli LLM/ML kararı
  kural motorununkinden hafifse kural geçerli olur (`kaynak: rule_engine`); daha ağırsa LLM/ML kararı korunur.
- **Geçit yedeği:** `runTriage` kırmızı bayrak eşiklerini bilmiyordu; ajan kapalıyken SpO2 86 "izle" dönüyordu.
  Eşikler `rule_engine.py` ile aynı yapıldı, tetiklenen kural kodları da dönüyor. Eksik değer kurala girmez;
  nabız ve SpO2 birlikte yoksa `tekrar ölçün`. Eski gövdeli istekler de bu eşikleri kullanır.
- Eşikler iki dilde yazılı kaldı; ikisi de `health_proto/tests/fixtures/triage_cases.json` tablosuyla sınanır.
- **Demo başlangıcı:** PostgreSQL düzgün kapanmadıysa portu açtıktan sonra birkaç saniye kurtarma yapıyor (57P03) ve
  `demo.ps1` "bağlanılamadı" deyip duruyordu. `scripts/db-ready.js` geçici hatalarda 30 s'ye kadar yeniden dener.
- **Denendi** (simülatörle, kart yok; PostgreSQL 17.12, Windows): üç demo senaryosu beklenen sonucu verdi, SpO2 92 ajan
  açıkken ve kapalıyken `izle`, SpO2 86 ajan kapalıyken `doktora başvurun`; 169 testin hepsi geçti. Canlı LLM denenmedi.

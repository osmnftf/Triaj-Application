# ROADMAP

Evde ön tarama ve doktora yönlendirme prototipi (tıbbi cihaz değildir). 3 kişi, 8 hafta: **26 Ekim – 20 Aralık 2026**, ardından aralık sonuna kadar yaklaşık 10 gün tampon. İş takibi Trello'da, kod ve kararlar bu depoda.

- Trello panosu (herkese açık): <https://trello.com/b/2VVDG08o/triaj-application>
- Sunum şablonu ve kesin takvim duyurulunca son hafta öne çekilebilir.

## Kişiler

| Kişi | Alan | Ders sahipliği |
| --- | --- | --- |
| A | Donanım, veri, sinyal işleme, simülatör, cihaz geçidi | Makine öğrenmesi |
| B | gRPC/SOAP servisleri, API geçidi, PostgreSQL, hazır API | SOA, Veritabanı |
| C | ML modelleri, LLM ajanı, kural motoru, Vue.js, Trello/GitHub, sunum | Agent AI, şirket projesi |

Her alanın bir sahibi ve bir destek kişisi var; destek kişi gözden geçirir. Tahmini yük kişi başı 33-34 iş bloğu (blok ≈ 4 saat, haftada yaklaşık 17 saat).

## Aşamalar ve kapılar

| Aşama | Hafta | Tarih | Kapı (üç kişi onaylar) |
| --- | --- | --- | --- |
| Kurulum | 1 | 26 Eki – 1 Kas | Trello ve GitHub herkese açık, sözleşme taslakları onaylı |
| Veri hattı | 2-3 | 2 – 15 Kas | Sensör veya simülatör verisi gRPC ile veritabanına yazılır |
| Servis | 4-5 | 16 – 29 Kas | Ham sinyalden analiz sonucu üretilir; DB nesneleri çalışır |
| Zeka | 6-7 | 30 Kas – 13 Ara | Bir ölçüm uçtan uca normal, izle veya doktora çıktısı verir |
| Kapanış | 8 | 14 – 20 Ara | Demo donanımla ve simülatörle çalışır; sunum ve linkler hazır |

## Haftalık plan

| Hafta | A | B | C |
| --- | --- | --- | --- |
| 1 (26 Eki – 1 Kas) | Firmware kartta çalışır, sensörler tek tek denenir; onam formu ve ölçüm protokolü | `sensor.proto`, `session.wsdl` ve ER diyagramı taslakları | Trello ve GitHub herkese açık; ekip sözleşmesi, gereksinim belgesi, tamamlandı tanımı |
| 2 (2 – 8 Kas) | Sensör simülatörü; cihaz geçidi (seri → gRPC) başlar; ilk oturum kaydı | gRPC servisi; PostgreSQL şeması ve kısıtlar | Vue.js iskeleti; veri okuyucu |
| 3 (9 – 15 Kas) | Cihaz geçidi biter; analiz sonuç şablonu | `session.wsdl` sabitlenir; veri yazımı çalışır | Triyaj çıktı şablonu; ekran simülatör verisini gösterir |
| 4 (16 – 22 Kas) | Nabız ve solunum çıkarımı | SOAP servisleri, API geçidi, ilk view'lar | Ölçüm kalitesi sınıflandırıcısı; canlı ekranın ilk sürümü |
| 5 (23 – 29 Kas) | Kalite kapısı; ilk gerçek oturumlar | Stored procedure'ler, fonksiyonlar, indeksler; hazır API | Geçmiş ve rapor ekranları; ilk ML modeli |
| 6 (30 Kas – 6 Ara) | Daha çok oturum; ML için özellikler | Rol, yetki ve maskeleme; orkestrasyon akışı | Ajan araç tanımları; kural motoru |
| 7 (7 – 13 Ara) | Referans cihazla kıyas verisi | `EXPLAIN ANALYZE` ölçümleri; servis uçlarının sertleştirilmesi | ML modelini ajana bağla; JSON doğrulama ve geri dönüş |
| 8 (14 – 20 Ara) | Doğrulama sonuçları, sınırlılıklar, entegrasyon testi | SOA ve DB belgeleri, sunum bölümleri | Sunum şablonu, linkler, uçtan uca demo |

## Ortak sözleşmeler

| Sözleşme | Sahip | Sabit olma |
| --- | --- | --- |
| Ekip sözleşmesi ve tamamlandı tanımı | C | Hafta 1 |
| Seri çerçeve protokolü | A | Hafta 1 |
| `sensor.proto` | B | Hafta 1 |
| Sensör simülatörü | A | Hafta 2 |
| ER diyagramı ve DB şeması | B | Hafta 2 |
| `session.wsdl` | B | Hafta 3 |
| Analiz sonuç şablonu | A | Hafta 3 |
| Triyaj çıktı şablonu | C | Hafta 3 |

Sözleşme değişirse sahibi bekleyenlere aynı gün haber verir; kayıt `docs/decisions.md` içine yazılır.

## Dersler ve isterler

| Ders | Çıktı | Sahip |
| --- | --- | --- |
| SOA (YZM 3219) | 6 katmanlı SOA, SOAP ve gRPC, Node.js/Vue.js API, en az bir hazır API | B |
| Veritabanı | PostgreSQL: 6+ varlık, ER, 5 kısıt, 5 view, 2 prosedür, 2 fonksiyon, performans, yetki ve maskeleme, ön yüz | B |
| Agent AI | LLM ajanı, araç tanımları, sabit JSON çıktı, test senaryoları | C |
| Makine öğrenmesi | Kendi verimizle model; test verisi katılımcıya göre ayrılır | A |
| AI IDE | IDE'de yazılan kod; süreç kanıtı GitHub'da | Üçü |
| Şirket projesi | Açık ve sözleşmeli yürütme: Trello, GitHub, yazılı sözleşmeler (isterler henüz gelmedi) | C |

## Riskler ve geri çekilme

- Donanım gecikirse simülatör ve örnek veriyle devam edilir; B ve C bloklanmaz.
- Veri az kalırsa basit görev (ölçüm kalitesi iyi/kötü) ve sonuçlar ön bulgu olarak sunulur.
- Sunum takvimi öne çekilirse kapanış haftası öne alınır.
- Zaman daralırsa feda sırası: radar/sonar, ikinci ML modeli, arayüz süsleri. Çekirdek: sensör akışı, veritabanı, ajan, gRPC/SOAP.
- Herkese açık depoya veri, ses kaydı ve API anahtarı konmaz.

## Açık sorular

- [ ] Agent AI ve ML: beklenen çıktı ve veri miktarı alt sınırı?
- [ ] SOA: hangi 6 katmanlı model; başka hazır API kabul edilir mi?
- [ ] Şirket projesi dersinin adı, isterleri ve teslimleri?
- [ ] Sunum şablonu ve kesin sunum takvimi?

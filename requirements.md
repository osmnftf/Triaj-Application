# Evde Ön Tarama ve Yönlendirme Prototipi — Sistem ve Yazılım Gereksinim Belgesi


---

## 1. Proje Özeti

Bu sistem; ESP32-S3 sensör düğümünden USB seri bağlantı aracılığıyla toplanan fizyolojik verileri bilgisayar ortamında işleyen, sinyal kalitesini denetleyen, makine öğrenmesi ve büyük dil modeli (LLM) tabanlı karar mekanizmalarıyla değerlendirerek kullanıcıya ön yönlendirme sunan bir araştırma prototipidir.

* **Temel Çıktı:** Sistem her ölçüm oturumu sonunda yalnızca üç düzeyden oluşan sade bir triyaj sonucu üretir: `normal`, `izle` veya `doktora başvurun`.
* **Kapsam Sınırı:** Prototip tıbbi bir cihaz değildir; hastalık teşhisi koymaz, tedavi önermez ve ticari amaçla kullanılmaz.

---

## 2. İşlevsel Gereksinimler (Functional Requirements)

### 2.1. Donanım ve Veri Aktarımı
**(Sensör Veri Toplama):** Sensör düğümü nabız/SpO2 (MAX30102), mikrofon (INMP441), vücut sıcaklığı (MAX30205) ve hareket/ivme (MPU6050) verilerini 921600 baud hızında USB seri port üzerinden bilgisayara aktarmalıdır.
**(Seri Çerçeve Protokolü):** Seri iletişim paketleri `0xA5 0x5A` başlık baytları, paket tipi, veri uzunluğu, yük (payload) ve XOR doğrulama toplamı (checksum) içermeli; hatalı paketlerde çözücü kendini yeniden senkronize etmelidir.
**(Protokol Çevirisi ve Simülatör):** Cihaz geçidi seri çerçeveleri gRPC mesajlarına dönüştürerek arka uç servislerine iletmelidir. Fiziksel donanımın bağlı olmadığı durumlarda sensör simülatörü kayıtlı oturum verilerini tekrar oynatabilmelidir.

### 2.2. Sinyal İşleme ve Kalite Kontrolü
**(Fizyolojik Özellik Çıkarımı):** Ham sensör sinyallerinden nabız, SpO2, vücut sıcaklığı ve solunum/hareket göstergeleri hesaplanmalıdır.
**(Kalite Kapısı):** Hareket artefaktı veya zayıf sensör teması nedeniyle sinyal kalitesi belirlenen eşiğin altında kaldığında sistem klinik yorum yapmamalı ve kullanıcıya `"tekrar ölçün"` uyarısı vermelidir.

### 2.3. Kural Motoru, Makine Öğrenmesi ve LLM Ajanı
**(Bağımsız Kırmızı Bayrak Kuralları):** Kritik fizyolojik eşik aşımlarını denetleyen kural motoru LLM ajanından bağımsız çalışmalı ve acil durumlarda ajan kararını geçersiz kılmalıdır.
**(Makine Öğrenmesi Ön Değerlendirmesi):** Katılımcı bazlı ayrılmış eğitim/test verileriyle eğitilen makine öğrenmesi modeli ölçüm özelliklerinden ön risk sınıfı üretmelidir.
**(Araç Kullanımı ve Sabit JSON Çıktısı):** LLM ajanı tanımlı veri erişim araçlarını kullanarak analiz ve referans bulgularını okumalı; çıktısını önceden tanımlanmış katı JSON şemasına uygun üretmelidir.
**(Otomatik Geri Dönüş - Fallback):** LLM ajanının ürettiği çıktı JSON şema doğrulamasından geçemezse veya zaman aşımı oluşursa sistem otomatik olarak kural motorunun çıktısına geri dönmelidir.
**(Teşhis Dili Yasağı):** Sistem çıktılarında ve gerekçe metinlerinde tıbbi teşhis, hastalık adı veya ilaç tavsiyesi yer almamalıdır.

### 2.4. Veri Yönetimi ve Servis Entegrasyonu
**(İlişkisel Veri Saklama):** Katılımcı, cihaz, oturum, onam, ölçüm, referans ölçüm, ses kaydı, analiz sonucu ve triyaj sonucu varlıkları ilişkisel veritabanında bütünlük kısıtlarıyla saklanmalıdır.
**(Onam Zorunluluğu):** Katılımcı onamı (`onay_durum = true`) bulunmayan hiçbir oturum başlatılmamalı ve veri kaydı yapılmamalıdır.
**(Servis Katmanları):** Sensör veri akışı gRPC üzerinden, oturum/onam/rapor işlemleri SOAP/WSDL servisleri üzerinden ve ön yüz iletişimi API geçidi üzerinden yürütülmelidir.

### 2.5. Kullanıcı Arayüzü
**(Canlı Ölçüm İzleme):** Kullanıcı arayüzü simülatörden veya canlı akıştan gelen nabız, SpO2, sıcaklık, hareket durumu ve kalite skorunu gerçek zamanlı göstermelidir.
**(Geçmiş ve Rapor Görüntüleme):** Kullanıcılar geçmiş ölçüm oturumlarını, referans cihaz karşılaştırmalarını ve üretilen triyaj gerekçelerini rapor ekranında inceleyebilmelidir.

---

## 3. İşlevsel Olmayan Gereksinimler (Non-Functional Requirements)

**(Gizlilik ve Anonimleştirme):** Katılımcı kayıtları kişisel kimlik bilgisi olmadan yalnızca tekil anonim kodlarla (`anonim_kod`) tutulmalı; analist erişimleri maskelenmiş görünümler üzerinden sağlanmalıdır.
**(Kaynak Kod ve Anahtar Güvenliği):** Ham ölçüm dosyaları, ses kayıtları, yerel veritabanı dosyaları (`*.db`), `.env` dosyaları ve API anahtarları sürüm kontrol sistemine kesinlikle yüklenmemelidir.
**(Performans ve Sorgu Verimliliği):** Oturum ve zaman damgası sütunlarında uygun indeksler tanımlanarak canlı veri okuma ve geçmiş sorgulama gecikmeleri düşük tutulmalıdır.
**(Referans Cihaz Doğrulaması):** Sensör ölçümlerinin doğruluk sınırları parmak oksimetresi ve tıbbi termometre gibi referans cihazlarla yapılan kıyas ölçümleriyle raporlanmalıdır.
**(Modülerlik ve Test Edilebilirlik):** Donanım, veritabanı, analiz, ajan ve kullanıcı arayüzü katmanları açık veri sözleşmeleriyle ayrılmalı ve birim testleriyle doğrulanmalıdır.

# Ölçüm protokolü (v1)

Sahibi: **A** · Durum: **taslak** — ilk donanım denemelerinden sonra süreler ve eşikler güncellenecek.

Amaç: her oturumun aynı koşullarda, referans cihazla karşılaştırılabilir ve ML için etiketli kaydedilmesi.
Bu protokol bir klinik protokol değildir; ders projesinde tekrarlanabilir veri içindir.

## 1. Malzemeler

- ESP32-S3 sensör düğümü (`health_node` firmware), USB kablo, dizüstü bilgisayar
- Referans: parmak oksimetresi (nabız + SpO2), termometre (koltuk altı veya temassız alın), kronometre
- Basılı onam formu ve katılımcı kartı ([`consent_form.md`](consent_form.md))
- Oturum kâğıdı (aşağıdaki tablo) — kâğıtta da yalnızca katılımcı kodu yazar

## 2. Katılımcı kodu

- Kodlar sırayla verilir: `S001`, `S002`, … Bir kod bir kişiye aittir ve tekrar kullanılmaz.
- Kod listesi yalnızca "son verilen kod" olarak tutulur; ad–kod eşlemesi **tutulmaz**.
- `S900`–`S999` ekip içi deneme ve sentetik/simülatör oturumları için ayrılmıştır.
- Collector anonim olmayan kodu reddeder (`^S\d{3}$`).

## 3. Ortam

- Oda sıcaklığı 20–25 °C; ölçümden önce katılımcı en az 10 dk aynı odada olmalı (deri sıcaklığı).
- Sessiz oda (mikrofon kaydı): fan, müzik, konuşma yok. Ölçüm sırasında katılımcı ve ölçen konuşmaz.
- Katılımcı sırt destekli sandalyede oturur, ölçüm yapılan kol masada, el kalp hizasında.
- Oje, takma tırnak varsa ölçüm başka parmaktan yapılır. Parmak soğuksa önce ısınması beklenir.

## 4. Akış

| Adım | Süre | Ne yapılır |
| --- | --- | --- |
| 0 | — | Cihaz kontrolü, katılımcı **yokken**: `python pc/link_check.py --port COM5 --duration 10` → tüm satırlar `OK` (parmak satırı hariç) |
| 1 | 3 dk | Onam formu okunur, sorular yanıtlanır, imza alınır. Ses onayı yoksa 6. adımda `--no-audio` kullanılır. Kod verilir. |
| 2 | 5 dk | Dinlenme: oturur, konuşmaz. Bu sırada termometre ile sıcaklık ölçülür. |
| 3 | — | Sensör parmağa (işaret veya orta parmak) yerleştirilir; hafif temas, bastırmadan. Oksimetre diğer ele takılır. Mikrofon ağız/burun önünde ~20 cm. |
| 4 | 2 dk | **Oturum R (dinlenme):** collector başlatılır (aşağıda). İlk 30 s sıcaklık sensörü ısınması — analiz bu bölümü atlar. |
| 5 | 2 dk içinde | Ölçen, 60. ve 120. saniyede oksimetre nabız ve SpO2 değerini okur; 30.–90. saniyeler arasında göğüs hareketinden nefes sayar. |
| 6 | — | Oturum biter; referans değerler `pc/reference.py` ile girilir (aşağıda). |
| 7 | 1 dk | **Oturum M (hareket, isteğe bağlı):** aynı yerleşim, katılımcı 15–20 s'de bir elini hafifçe oynatır. Referans gerekmez. |
| 8 | 30 s | **Oturum F (parmak yok, isteğe bağlı):** sensör boşta, katılımcı yanında oturur. |

M ve F oturumları kalite kapısı ve "ölçüm kalitesi iyi/kötü" sınıflandırıcısı için etiketli kötü örneklerdir.

## 5. Komutlar

```bash
# Oturum R
python pc/collector.py --port COM5 --subject S007 --consent --duration 120 \
    --notes "protocol=v1 task=rest finger=index_left" --db data/health.db --audio-dir data/audio

# Referans değerler (oturum numarası collector çıktısında)
python pc/reference.py --session 12 --metric heart_rate --value 74 --device "oksimetre <model>" --notes "t=60s"
python pc/reference.py --session 12 --metric heart_rate --value 72 --device "oksimetre <model>" --notes "t=120s"
python pc/reference.py --session 12 --metric spo2 --value 98 --device "oksimetre <model>" --notes "t=60s"
python pc/reference.py --session 12 --metric spo2 --value 98 --device "oksimetre <model>" --notes "t=120s"
python pc/reference.py --session 12 --metric respiration_rate --value 15 --device "elle sayım 60 s"
python pc/reference.py --session 12 --metric temperature --value 36.6 --device "termometre <model>, koltuk altı"

# Oturum M ve F
python pc/collector.py --port COM5 --subject S007 --consent --duration 60 --notes "protocol=v1 task=motion"
python pc/collector.py --port COM5 --subject S007 --consent --duration 30 --notes "protocol=v1 task=nofinger"
```

`--notes` biçimi: boşlukla ayrılmış `anahtar=değer`. Zorunlu: `protocol`, `task` (`rest` | `motion` |
`nofinger` | `other`). İsteğe bağlı: `finger`, `issue` (ör. `issue=cough`). Bu etiketler ML veri seti
bölünmesinde kullanılır; serbest metin yazmayın.

## 6. Oturum kâğıdı

| Kod | Tarih | Oturum no | Görev | Oks. nabız 60/120 s | Oks. SpO2 60/120 s | Nefes/dk | Sıcaklık | Ses onayı | Not |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| S007 | | | rest | / | / | | | E/H | |

Kâğıttaki değerler aynı gün `reference.py` ile girilir, sonra kâğıt imha edilir.

## 7. Durdurma ve güvenlik

- Katılımcı rahatsızlık bildirirse ölçüm hemen durdurulur; kayıt silinir veya `issue=stopped` ile işaretlenir.
- Radar (MR60BHA2) besleme voltajı ve çerçeve formatı **doğrulanmadığı** için katılımcılı oturumlarda
  doğrulanana kadar takılmaz.
- Referans cihaz olağandışı değer gösterirse (ör. SpO2 < 94, nabız > 120 dinlenmede) katılımcıya bildirilir,
  teşhis dili kullanılmaz, bir sağlık profesyoneline danışması önerilir. _(Eşikler C'nin kırmızı bayrak
  kurallarıyla hizalanacak.)_

## 8. Veri

- `data/` ve `*.db` `.gitignore`'dadır; ölçüm verisi, ses kaydı ve oturum kâğıdı **asla** commit edilmez.
- Silme talebi: koda ait oturumlar DB'den ve `data/audio/` altından silinir; `decisions.md`'ye kod
  yazılmadan "1 katılımcı verisi silindi" notu düşülür.
- ML test bölünmesi **katılımcıya göre** yapılır: aynı kodun oturumları hem eğitimde hem testte olamaz.

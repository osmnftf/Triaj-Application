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

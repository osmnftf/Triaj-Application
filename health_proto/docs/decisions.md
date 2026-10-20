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

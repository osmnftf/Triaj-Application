# Triaj-Application
An application that allows people to measure, track, and monitor their general health status (pulse, blood pressure, etc.).

> Araştırma prototipi; tıbbi cihaz değildir, teşhis koymaz. Çıktı yalnızca `normal`, `izle`,
> `doktora başvurun` (ve kötü ölçümde `tekrar ölçün`) + gerekçedir.

## Yapı

| Dizin | İçerik | Sahip |
| --- | --- | --- |
| `health_proto/firmware`, `simulator`, `device_gateway`, `analysis` (sinyal) | ESP32, simülatör, seri → gRPC geçidi, sinyal işleme ve kalite kapısı | A |
| `proto/`, `wsdl/`, `services/`, `db/`, `scripts/` | gRPC, SOAP, API geçidi, PostgreSQL şeması/nesneleri | B |
| `health_proto/agent`, `analysis/ml_triage_model.py`, `ui/` | kural motoru, ML, LLM ajanı, Vue.js arayüzü | C |

Akış: ESP32 / simülatör → cihaz geçidi (Node.js) → gRPC → PostgreSQL → analiz (Python) →
API geçidi `POST /api/triage/:id` → ajan (kural motoru + ML + LLM) → `triage_result` → Vue.js.

## Çalıştırma (donanımsız)

```bash
cp .env.example .env              # DATABASE_URL'yi kendi PostgreSQL'inize göre düzenleyin
npm install && npm run db:init -- --demo
python -m venv .venv && .venv/Scripts/pip install -r health_proto/pc/requirements.txt

npm run grpc        # gRPC SensorIngest   :50051
npm run soap        # SOAP SessionService :8001  (StartSession -> oturum UUID'si)
npm run gateway     # API geçidi          :3000
cd health_proto && python agent/server.py      # ajan :8002
cd health_proto/ui && npm install && npm run dev   # arayüz :5173
```

Kısayol (Windows): `demo.bat` her şeyi başlatır (PostgreSQL, dört servis, arayüz) ve tarayıcıyı açar; `demo.bat normal|motion|lowspo2` demo oturumu üretir; `demo.bat stop` durdurur. Masaüstünde 'Triyaj Demo Baslat' ve 'Triyaj Demo Durdur' kısayolları vardır. Loglar `data/logs/`.

Sunum demosu (PostgreSQL ve yukarıdaki dört servis açıkken, tek komut; veri sentetiktir):

```bash
cd health_proto
python scripts/demo_pipeline.py                      # normal           -> normal
python scripts/demo_pipeline.py --scenario motion    # hareketli ölçüm -> tekrar ölçün (kalite kapısı)
python scripts/demo_pipeline.py --scenario lowspo2   # düşük SpO2      -> doktora başvurun (kırmızı bayrak)
```

Betik oturumu SOAP ile açar, simülatör verisini geçit + gRPC ile PostgreSQL'e yazar, analiz eder ve ajandan
triyaj alır. Sonucu görmek için sağ üstten **Sunucu kayıtları** ve ardından **En yeniyi aç** seçilir. Donanım gerekmez;
`LLM_API_KEY` boşsa ajan yerleşik sentezleyici + kural motoruyla çalışır.

## Arayüzde oturum seçimi

1. [Ölçüm paneli](http://localhost:5173) örnek verilerle açılır. Sağ üstteki menüden sunucu kayıtlarına geçebilir veya ölçüm içeren bir JSON dosyası açabilirsiniz.
2. Katılımcıyı seçin. **Ölçüm oturumu** listesi o kişiye ait tarih ve saatleri gösterir. Ölçümler ve rapor aynı seçimi izler. Sunucuda yeni kayıt açıldığında seçiminiz korunur.
3. **Geçmiş ve raporlar** bölümünde tarih, katılımcı veya varsa oturum numarasıyla arayın. Sunucudan ilk 20 kayıt gelir. **Daha eski oturumları göster** ile listeyi genişletebilirsiniz.
4. **Oturum bilgileri** numarayı görme ve kopyalama olanağı verir. **Raporu indir** seçili oturumun özetini JSON olarak kaydeder. Dosyadan oynatma ise `olcumler` dizisini içeren bir oturum dosyası gerektirir.

Ölçüm → triyaj adımları (simülatör, geçit, analiz, `POST /api/triage`):
[`health_proto/docs/integration_check.md`](health_proto/docs/integration_check.md) "Tekrar üretmek".

## Testler

SOAP ve gRPC servisleri açıkken `node test/grpc-client.js` örnek katılımcı için SOAP oturumu açar ve gRPC ile bir ölçüm yazar. Yalnızca SOAP oturumunu denemek için `node test/soap-client.js` kullanılabilir. Bu iki komut bağlı veritabanına örnek kayıt ekler.

`POST /api/triage/:id` analiz paketi veya eski ölçüm alanlarıyla çalışmaya devam eder. Boş JSON nesnesi gönderildiğinde kayıtlı ölçümler kullanılır. Bu yol mevcut sinyal analizinin üzerine yazmaz. Dönen `quality_score` SQL aralık kontrolünün puanıdır ve ölçüm panelinde sinyal kalitesi olarak gösterilmez.

```bash
npm test                                         # servisler (B) + A–B gRPC sözleşme testi; DB testleri TEST_DATABASE_URL ister
npm run test:db                                  # DB testleri; TEST_DATABASE_URL yoksa BAŞARISIZ olur (atlanmaz)
cd health_proto && python -m pytest -q           # sinyal işleme, analiz, ajan
cd health_proto/device_gateway && npm test       # cihaz geçidi
cd health_proto/ui && npx vitest run             # arayüz
npm run test:all                                 # hepsi (önce geçit ve arayüzde npm ci)
```

DB testleri ayrı, silinebilir bir veritabanı ister (`TEST_DATABASE_URL=postgres://.../health_proto_test`);
şemayı kurar, yetkileri sıfırlar ve test satırları yazar. GitHub Actions (`.github/workflows/test.yml`) her
push'ta PostgreSQL servisiyle hepsini çalıştırır; orada `TEST_DATABASE_URL` yoksa test başarısız olur.

Yetkiler: `npm run db:check-grants` `DATABASE_URL`'deki veritabanının rol izinlerini
[`db/grants_expected.json`](db/grants_expected.json) ile karşılaştırır, fark varsa listeler ve 1 ile çıkar.
`npm run db:init` yetkileri önce sıfırlar, sonra verir; canlı DB'yi depodaki SQL ile eşitler.

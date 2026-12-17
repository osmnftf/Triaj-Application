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
cd health_proto/ui && npm install && npm run dev   # arayüz :5173 (API modu: "API Geçidi")
```

Ölçüm → triyaj adımları (simülatör, geçit, analiz, `POST /api/triage`):
[`health_proto/docs/integration_check.md`](health_proto/docs/integration_check.md) "Tekrar üretmek".

## Testler

```bash
npm test                                         # servisler (B)
cd health_proto && python -m pytest -q           # sinyal işleme, analiz, ajan
cd health_proto/device_gateway && npm test       # cihaz geçidi
cd health_proto/ui && npx vitest run             # arayüz
```

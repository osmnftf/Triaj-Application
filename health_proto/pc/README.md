# pc/

PC tarafı araçları (sahibi: A). Komutlar `health_proto/` klasöründen çalıştırılır.

| Dosya | Görev |
| --- | --- |
| `frames.py` | Seri çerçeve kodlayıcı/çözücü — sözleşmenin referans uygulaması ([`../docs/serial_protocol.md`](../docs/serial_protocol.md)) |
| `collector.py` | Seri port veya `socket://` akışını oturuma kaydeder (SQLite + WAV). `--consent` olmadan çalışmaz; ses onayı yoksa `--no-audio` |
| `reference.py` | Referans cihaz değerini (oksimetre, termometre, elle nefes sayımı) oturuma ekler |
| `link_check.py` | Kaydetmeden akışı okur; çerçeve hızı, kayıp, sensör varlığı, parmak, ses özetini verir |
| `storage.py` | `Storage` arayüzü + geçici `SQLiteStorage`. Asıl şema B'nin PostgreSQL şemasıdır; geçişte yalnızca uygulama değişir |

```bash
pip install -r pc/requirements.txt
python pc/link_check.py --port COM5 --duration 10
python pc/collector.py --port COM5 --subject S001 --consent --duration 120 --notes "protocol=v1 task=rest"
python pc/reference.py --session 1 --metric spo2 --value 97 --device "parmak oksimetresi"
```

Veri `data/` altına yazılır; `data/`, `*.db` ve ses dosyaları `.gitignore`'dadır ve commit edilmez.

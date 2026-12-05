CREATE TABLE Katilimci (
    katilimci_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    anonim_kod VARCHAR(50) NOT NULL UNIQUE
);
CREATE TABLE Cihaz (
    cihaz_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    cihaz_kod VARCHAR(100) NOT NULL UNIQUE,
    cihaz_adi VARCHAR(100) NOT NULL,
    cihaz_model VARCHAR(100)
);
CREATE TABLE Oturum (
    oturum_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    katilimci_id INTEGER NOT NULL,
    cihaz_id INTEGER NOT NULL,
    baslangic TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    bitis TIMESTAMPTZ,

    CONSTRAINT fk_oturum_katilimci
        FOREIGN KEY (katilimci_id)
        REFERENCES Katilimci(katilimci_id),

    CONSTRAINT fk_oturum_cihaz
        FOREIGN KEY (cihaz_id)
        REFERENCES Cihaz(cihaz_id),

    CONSTRAINT chk_oturum_tarih
        CHECK (bitis IS NULL OR bitis >= baslangic)
);
CREATE TABLE Onay (
    onay_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oturum_id INTEGER NOT NULL UNIQUE,
    onay_durum BOOLEAN NOT NULL,
    onay_zamani TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_onay_oturum
        FOREIGN KEY (oturum_id)
        REFERENCES Oturum(oturum_id)
);
CREATE TABLE Olcum (
    olcum_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oturum_id INTEGER NOT NULL,

    nabiz REAL,
    spo2 REAL,
    sicaklik REAL,

    accel_x REAL,
    accel_y REAL,
    accel_z REAL,

    gyro_x REAL,
    gyro_y REAL,
    gyro_z REAL,

    motion_detected BOOLEAN,

    olcum_zaman TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_olcum_oturum
        FOREIGN KEY (oturum_id)
        REFERENCES Oturum(oturum_id),

    CONSTRAINT chk_nabiz
        CHECK (nabiz IS NULL OR nabiz >= 0),

    CONSTRAINT chk_spo2
        CHECK (spo2 IS NULL OR (spo2 >= 0 AND spo2 <= 100))
);
CREATE TABLE Referans_Olcum (
    referans_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oturum_id INTEGER NOT NULL,
    olcum_tur VARCHAR(50) NOT NULL,
    referans_deger REAL NOT NULL,
    olcum_zaman TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_referans_oturum
        FOREIGN KEY (oturum_id)
        REFERENCES Oturum(oturum_id)
);
CREATE TABLE Ses_Kaydi (
    ses_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oturum_id INTEGER NOT NULL,
    dosya_yol TEXT NOT NULL,
    sample_rate INTEGER NOT NULL DEFAULT 16000,
    kayit_zaman TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_ses_oturum
        FOREIGN KEY (oturum_id)
        REFERENCES Oturum(oturum_id),

    CONSTRAINT chk_sample_rate
        CHECK (sample_rate > 0)
);
CREATE TABLE Analiz_Sonucu (
    analiz_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oturum_id INTEGER NOT NULL,
    aciklama TEXT,
    kalite_skoru REAL,
    analiz_zaman TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_analiz_oturum
        FOREIGN KEY (oturum_id)
        REFERENCES Oturum(oturum_id),

    CONSTRAINT chk_kalite_skoru
        CHECK (
            kalite_skoru IS NULL OR
            (kalite_skoru >= 0 AND kalite_skoru <= 100)
        )
);
CREATE TABLE Triyaj_Sonucu (
    triyaj_id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    analiz_id INTEGER NOT NULL UNIQUE,
    sonuc VARCHAR(30) NOT NULL,
    gerekce TEXT,
    sonuc_zaman TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_triyaj_analiz
        FOREIGN KEY (analiz_id)
        REFERENCES Analiz_Sonucu(analiz_id),

    CONSTRAINT chk_triyaj_sonuc
        CHECK (
            sonuc IN ('normal', 'izle', 'doktora_basvurun')
        )
);

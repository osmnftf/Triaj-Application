# Sunum için her şeyi başlatır: PostgreSQL, gRPC, SOAP, API geçidi, ajan, arayüz. Çalışan bir şeyi tekrar başlatmaz.
#   powershell -File scripts\demo.ps1          # başlat ve arayüzü aç
#   powershell -File scripts\demo.ps1 -Stop    # servisleri ve (bu betiğin açtığı) PostgreSQL'i durdur
# PostgreSQL yolu ve veri dizini bu PC'ye göre varsayılandır; gerekirse parametreyle değiştirin.
param(
  [switch]$Stop,
  [string]$PgBin = 'C:\Program Files\PostgreSQL\17\bin',
  [string]$PgData = 'C:\Users\lenovo\pgdata'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$hp = Join-Path $root 'health_proto'
$logs = Join-Path $root 'data\logs'
New-Item -ItemType Directory -Force $logs | Out-Null

$envFile = Join-Path $root '.env'
$dbUrl = ((Get-Content $envFile) | Where-Object { $_ -match '^DATABASE_URL=' }) -replace '^DATABASE_URL=', ''
$pgPort = ([Uri]$dbUrl).Port

function Test-Port($p) { [bool](Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue) }

# ad, port, çalışma dizini, komut
$services = @(
  @{ n = 'gRPC';   p = 50051; d = $root; c = 'npm run grpc' },
  @{ n = 'SOAP';   p = 8001;  d = $root; c = 'npm run soap' },
  @{ n = 'Geçit';  p = 3000;  d = $root; c = 'npm run gateway' },
  @{ n = 'Ajan';   p = 8002;  d = $hp;   c = "`"$root\.venv\Scripts\python.exe`" agent\server.py" },
  @{ n = 'Arayüz'; p = 5173;  d = "$hp\ui"; c = 'npm run dev' }
)

if ($Stop) {
  foreach ($s in $services) {
    Get-NetTCPConnection -State Listen -LocalPort $s.p -ErrorAction SilentlyContinue |
      ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
    Write-Host "durduruldu: $($s.n)"
  }
  if (Test-Path "$PgData\postmaster.pid") { & "$PgBin\pg_ctl.exe" -D $PgData stop -m fast | Out-Null; Write-Host 'durduruldu: PostgreSQL' }
  return
}

if (-not (Test-Port $pgPort)) {
  if (-not (Test-Path "$PgBin\pg_ctl.exe")) { throw "PostgreSQL bulunamadı: $PgBin" }
  Write-Host "PostgreSQL başlatılıyor (port $pgPort)..."
  Start-Process -WindowStyle Hidden -FilePath "$PgBin\pg_ctl.exe" `
    -ArgumentList "-D `"$PgData`" -o `"-p $pgPort`" -l `"$logs\postgres.log`" -w start"
  $t = 0; while (-not (Test-Port $pgPort) -and $t -lt 30) { Start-Sleep 1; $t++ }
  if (-not (Test-Port $pgPort)) { throw "PostgreSQL açılmadı, bkz. $logs\postgres.log" }
} else { Write-Host "PostgreSQL zaten açık (port $pgPort)" }

# Şema yoksa kur (ilk çalıştırma); varsa dokunma
Push-Location $root
$env:DATABASE_URL = $dbUrl
node scripts\db-ready.js
$schema = $LASTEXITCODE
if ($schema -eq 3) { Write-Host 'Şema kuruluyor...'; npm run db:init -- --demo | Out-Null }
elseif ($schema -ne 0) { Pop-Location; throw 'Veritabanına bağlanılamadı (.env DATABASE_URL, veritabanı var mı?)' }
Pop-Location

foreach ($s in $services) {
  if (Test-Port $s.p) { Write-Host "zaten açık: $($s.n) ($($s.p))"; continue }
  $log = Join-Path $logs "$($s.p).log"
  Start-Process -WindowStyle Hidden -WorkingDirectory $s.d -FilePath 'cmd.exe' `
    -ArgumentList "/c `"$($s.c) > `"$log`" 2>&1`""
  Write-Host "başlatıldı: $($s.n) ($($s.p))"
}

foreach ($s in $services) {
  $t = 0; while (-not (Test-Port $s.p) -and $t -lt 40) { Start-Sleep 1; $t++ }
  if (-not (Test-Port $s.p)) { Write-Warning "$($s.n) açılmadı, bkz. $logs\$($s.p).log" }
}

Write-Host "`nHazır. Arayüz: http://localhost:5173  (sağ üstten 'Sunucu kayıtları' seçin)"
Write-Host "Demo oturumu üretmek için:  cd health_proto; ..\.venv\Scripts\python scripts\demo_pipeline.py [--scenario motion|lowspo2]"
Start-Process 'http://localhost:5173'

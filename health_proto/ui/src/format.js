const date = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const time = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const number = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });

export const valueLabel = value => value == null || !Number.isFinite(Number(value)) ? '—' : number.format(value);
export const qualityLabel = score => score == null ? '—' : valueLabel(Math.round(score * 100));
export const clock = value => value && Number.isFinite(Date.parse(value)) ? time.format(new Date(value)) : '—';

export function dateTime(value, seconds = false) {
  const t = clock(value);
  return t === '—' ? 'Tarih belirtilmemiş' : date.format(new Date(value)) + ' · ' + (seconds ? t : t.slice(0, 5));
}

// Aynı kişinin aynı dakikada başlayan oturumlarını saniye, gerekirse sıra ile ayır.
export function sessionLabels(sessions) {
  const groups = new Map();
  for (const s of sessions) {
    const key = JSON.stringify([s.anonim_kod, dateTime(s.baslangic)]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(s);
  }
  const labels = new Map();
  for (const group of groups.values()) {
    const names = group.map(s => dateTime(s.baslangic, group.length > 1));
    const duplicate = new Set(names).size !== group.length;
    group.forEach((s, i) => {
      labels.set(s.oturum_id, names[i] + (duplicate ? ' (' + (i + 1) + ')' : ''));
    });
  }
  return labels;
}

export function participant(code) {
  const demo = /^SUBJ-SIM-(\d+)$/.exec(code);
  return demo ? 'Katılımcı ' + Number(demo[1]) : code || 'Anonim katılımcı';
}

export const device = code => code === 'ESP32-S3-Node-Sim' ? 'Örnek sensör' : code || 'Belirtilmemiş';

export const decisions = {
  'normal': { label: 'Normal', tone: 'good' },
  'izle': { label: 'İzle', tone: 'watch' },
  'tekrar ölçün': { label: 'Tekrar ölçün', tone: 'watch' },
  'doktora başvurun': { label: 'Doktora başvurun', tone: 'alert' }
};

export function decision(level) {
  return decisions[level] ?? { label: 'Bekleniyor', tone: 'pending' };
}

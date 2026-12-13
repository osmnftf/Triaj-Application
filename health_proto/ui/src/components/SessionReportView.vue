<script setup>
import { ref } from 'vue';

const props = defineProps({
  sessions: { type: Array, default: () => [] }
});

const selectedSession = ref(props.sessions[0] || null);

function downloadJsonReport(session) {
  const blob = new Blob([JSON.stringify(session, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `oturum_raporu_${session.oturum_id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div class="report-grid">
    <div class="card">
      <h2>Geçmiş Oturumlar (Oturum & Triyaj_Sonucu)</h2>
      <table>
        <thead>
          <tr>
            <th>Oturum</th>
            <th>Katılımcı</th>
            <th>Tarih</th>
            <th>Kalite</th>
            <th>Triyaj</th>
            <th>İşlem</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="s in sessions"
            :key="s.oturum_id"
            :class="{ active: selectedSession?.oturum_id === s.oturum_id }"
            @click="selectedSession = s"
          >
            <td>#{{ s.oturum_id }}</td>
            <td>{{ s.anonim_kod }}</td>
            <td>{{ s.baslangic }}</td>
            <td>{{ s.kalite_skoru }}</td>
            <td><strong>{{ s.sonuc }}</strong></td>
            <td>
              <button class="mini-btn" @click.stop="downloadJsonReport(s)">JSON İndir</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="selectedSession" class="card">
      <h2>Oturum #{{ selectedSession.oturum_id }} — Referans Kıyas & Rapor</h2>
      <p class="reason"><strong>Triyaj Gerekçesi:</strong> {{ selectedSession.gerekce }}</p>

      <h3>Referans Cihaz Karşılaştırması (Referans_Olcum)</h3>
      <table>
        <thead>
          <tr>
            <th>Ölçüm Türü</th>
            <th>Sensör Değeri</th>
            <th>Referans Cihaz</th>
            <th>Sapma</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(refItem, idx) in selectedSession.referans_kiyas || []" :key="idx">
            <td>{{ refItem.olcum_tur }}</td>
            <td>{{ refItem.sensor_deger }}</td>
            <td>{{ refItem.referans_deger }}</td>
            <td>{{ (refItem.sensor_deger - refItem.referans_deger).toFixed(2) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.report-grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 1rem; }
h2 { font-size: 1.05rem; margin-bottom: 0.75rem; }
h3 { font-size: 0.92rem; margin: 1rem 0 0.5rem; color: var(--muted); }
table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
th, td { text-align: left; padding: 0.5rem; border-bottom: 1px solid var(--border); }
tr.active { background: #f0fdfa; }
.mini-btn { padding: 0.25rem 0.55rem; border-radius: 5px; border: 1px solid var(--border); background: #fff; cursor: pointer; font-size: 0.78rem; }
.reason { font-size: 0.9rem; background: #f8fafc; padding: 0.75rem; border-radius: 8px; border: 1px solid var(--border); }
@media (max-width: 820px) { .report-grid { grid-template-columns: 1fr; } }
</style>

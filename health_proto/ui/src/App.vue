<script setup>
import { ref, onMounted } from 'vue';
import { useDataReader } from './composables/useDataReader';
import LiveVitalsCard from './components/LiveVitalsCard.vue';
import TriageResultCard from './components/TriageResultCard.vue';
import HistoryTable from './components/HistoryTable.vue';
import SessionReportView from './components/SessionReportView.vue';

const activeTab = ref('live');

const {
  mode,
  isStreaming,
  errorMessage,
  sessionInfo,
  currentMeasurement,
  measurementHistory,
  analysisResult,
  triageResult,
  pastSessions,
  startStream,
  stopStream,
  switchMode,
  loadJsonFile
} = useDataReader('simulator');

function onFileSelected(event) {
  const file = event.target.files?.[0];
  if (file) loadJsonFile(file);
}

onMounted(() => startStream());
</script>

<template>
  <div class="container">
    <header class="topbar card">
      <div>
        <h1>Evde Ön Tarama ve Yönlendirme Prototipi</h1>
        <p class="subtitle">
          Oturum: <strong>{{ sessionInfo?.anonim_kod || 'Bekleniyor' }}</strong>
          <span v-if="sessionInfo?.cihaz_ad"> • Cihaz: {{ sessionInfo.cihaz_ad }}</span>
        </p>
      </div>

      <div class="controls">
        <select :value="mode" @change="switchMode($event.target.value)">
          <option value="simulator">Kaynak: Sensör Simülatörü</option>
          <option value="api">Kaynak: API Geçidi (Node.js)</option>
          <option value="file">Kaynak: Yerel JSON Kaydı</option>
        </select>

        <label class="file-btn">
          JSON Yükle
          <input type="file" accept=".json" hidden @change="onFileSelected" />
        </label>

        <button v-if="!isStreaming" class="btn btn-primary" @click="startStream">Başlat</button>
        <button v-else class="btn btn-secondary" @click="stopStream">Durdur</button>
      </div>
    </header>

    <div class="disclaimer">
      <strong>Bilgilendirme:</strong> Bu uygulama araştırma amaçlı bir ön tarama prototipidir; tıbbi cihaz değildir ve teşhis koymaz.
    </div>

    <nav class="tabs">
      <button :class="['tab-btn', { active: activeTab === 'live' }]" @click="activeTab = 'live'">
        Canlı Ölçüm & Triyaj (Hafta 2-4)
      </button>
      <button :class="['tab-btn', { active: activeTab === 'reports' }]" @click="activeTab = 'reports'">
        Geçmiş & Referans Raporları (Hafta 5)
      </button>
    </nav>

    <div v-if="errorMessage" class="error-banner">{{ errorMessage }}</div>

    <template v-if="activeTab === 'live'">
      <main class="main-grid">
        <LiveVitalsCard :measurement="currentMeasurement" :analysis="analysisResult" />
        <TriageResultCard :triage="triageResult" />
      </main>
      <section class="history-section">
        <HistoryTable :items="measurementHistory" />
      </section>
    </template>

    <template v-else>
      <SessionReportView :sessions="pastSessions" />
    </template>
  </div>
</template>

<style scoped>
.topbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 1rem; margin-bottom: 0.9rem; }
h1 { font-size: 1.25rem; }
.subtitle { font-size: 0.85rem; color: var(--muted); margin-top: 0.2rem; }
.controls { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
select, .btn, .file-btn { padding: 0.45rem 0.75rem; border-radius: 6px; border: 1px solid var(--border); font-size: 0.85rem; background: #fff; cursor: pointer; }
.btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); }
.btn-secondary { background: #e2e8f0; color: var(--text); }
.disclaimer { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; padding: 0.65rem 0.9rem; border-radius: 8px; font-size: 0.84rem; margin-bottom: 0.9rem; }
.tabs { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
.tab-btn { padding: 0.55rem 1rem; border-radius: 8px; border: 1px solid var(--border); background: #fff; font-weight: 600; font-size: 0.86rem; cursor: pointer; }
.tab-btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
.error-banner { background: var(--doctor-bg); color: var(--doctor); border: 1px solid #fecaca; padding: 0.65rem 0.9rem; border-radius: 8px; font-size: 0.85rem; margin-bottom: 1rem; }
.main-grid { display: grid; grid-template-columns: 1.4fr 1fr; gap: 1rem; }
.history-section { margin-top: 1rem; }
@media (max-width: 820px) { .main-grid { grid-template-columns: 1fr; } }
</style>

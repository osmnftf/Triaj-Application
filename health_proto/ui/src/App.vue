<script setup>
import { ref, onMounted, computed } from 'vue';
import {
  Activity, History, Database, ChevronDown, CircleHelp, Pause, Play, RefreshCw,
  Clock3, CircleAlert, Info, X, FileUp, Download
} from '@lucide/vue';
import { useDataReader } from './composables/useDataReader';
import { clock } from './format';
import SessionPicker from './components/SessionPicker.vue';
import PanelDialog from './components/PanelDialog.vue';
import LiveVitalsCard from './components/LiveVitalsCard.vue';
import TriageResultCard from './components/TriageResultCard.vue';
import HistoryTable from './components/HistoryTable.vue';
import SessionReportView from './components/SessionReportView.vue';

const reports = ref(false);
const help = ref(false);
const fileInput = ref(null);
const sources = { simulator: 'Örnek veriler', api: 'Sunucu kayıtları', file: 'Yerel dosya' };
const {
  mode, isStreaming, loading, errorMessage, fileError, packet, measurementHistory,
  pastSessions, selected, startStream, stopStream, switchMode, selectSession, loadJsonFile,
  nextPage, loadingMore, pageError, loadMore
} = useDataReader();

const state = computed(() => {
  if (packet.value?.summaryOnly) return 'Yalnızca rapor';
  if (packet.value?.oturum.durum === 'cancelled') return 'İptal edildi';
  if (packet.value?.ended) return 'Tamamlandı';
  if (!isStreaming.value) return 'Duraklatıldı';
  if (!packet.value?.measurement) return 'Ölçüm bekleniyor';
  return mode.value === 'api' ? 'Canlı' : 'Oynatılıyor';
});

function changeSource(event) {
  const next = event.target.value;
  event.target.value = mode.value;
  if (next === 'file') fileInput.value.click();
  else switchMode(next);
}

function openFile(event) {
  const file = event.target.files?.[0];
  if (file) loadJsonFile(file);
  event.target.value = '';
}

function downloadReport() {
  const blob = new Blob([JSON.stringify(selected.value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `oturum_raporu_${selected.value.oturum_id}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

onMounted(() => startStream());
</script>

<template>
  <header class="topbar">
    <div class="container header-inner">
      <div class="brand"><img src="/mark.svg" alt="" width="38" height="38" />Triyaj</div>
      <nav aria-label="Ana menü">
        <button :aria-current="!reports ? 'page' : null" @click="reports = false"><Activity />Ölçümler</button>
        <button :aria-current="reports ? 'page' : null" @click="reports = true"><History />Geçmiş ve raporlar</button>
      </nav>
      <div class="tools">
        <label class="source">
          <Database />{{ sources[mode] }}<ChevronDown />
          <select :value="mode" aria-label="Veri kaynağı" @change="changeSource">
            <option value="simulator">Örnek veriler</option>
            <option value="api">Sunucu kayıtları</option>
            <option value="file">Dosyadan aç (JSON)</option>
          </select>
        </label>
        <input ref="fileInput" hidden type="file" accept=".json,application/json" @change="openFile" />
        <button class="icon-btn" aria-label="Yardım" title="Yardım" @click="help = true"><CircleHelp /></button>
      </div>
    </div>
  </header>

  <main class="container">
    <div class="row heading">
      <div class="title">
        <h1>{{ reports ? 'Geçmiş ve raporlar' : 'Ölçüm paneli' }}</h1>
        <span v-if="!reports && packet" class="state" :class="{ running: isStreaming }">
          <i></i>{{ state }}
        </span>
      </div>
      <div class="actions">
        <button v-if="mode === 'file'" class="btn secondary" @click="fileInput.click()">
          <FileUp />Dosya değiştir
        </button>
        <button v-if="mode === 'api'" class="btn secondary" @click="selectSession('latest')">
          <RefreshCw />En yeniyi aç
        </button>
        <template v-if="packet">
          <button v-if="reports" class="btn" @click="downloadReport"><Download />Raporu indir</button>
          <template v-else-if="!packet.summaryOnly && !(mode === 'api' && packet.ended)">
            <span v-if="packet.measurement?.olcum_zaman" class="timestamp">
              <Clock3 />Son ölçüm {{ clock(packet.measurement.olcum_zaman) }}
            </span>
            <button v-if="isStreaming" class="btn" @click="stopStream"><Pause fill="currentColor" />Duraklat</button>
            <button v-else class="btn" @click="startStream()">
              <Play fill="currentColor" />{{ packet.ended ? 'Tekrar oynat' : 'Devam et' }}
            </button>
          </template>
        </template>
      </div>
    </div>

    <div v-if="fileError" role="alert" class="error">
      <CircleAlert />{{ fileError }}<button class="icon-btn" aria-label="Kapat" @click="fileError = ''"><X /></button>
    </div>

    <SessionPicker v-if="selected" :sessions="pastSessions" :selected="selected" @select="selectSession" />
    <div v-if="errorMessage" role="alert" class="card empty">
      <CircleAlert /> {{ errorMessage }}
      <button class="btn secondary" @click="startStream()"><RefreshCw />Tekrar dene</button>
      <button v-if="mode === 'api'" class="link-btn" @click="switchMode('simulator')">Örnek verilere dön</button>
    </div>
    <div v-else-if="loading && !pastSessions.length" class="card empty" role="status">Oturum yükleniyor…</div>

    <SessionReportView v-if="reports && pastSessions.length" :sessions="pastSessions" :selected="packet ? selected : null"
      :mode="mode" :triage="packet?.triage" :loading="loading" :next-page="nextPage" :loading-more="loadingMore"
      :page-error="pageError" @more="loadMore" @select="selectSession" @back="reports = false" />
    <div v-else-if="loading && pastSessions.length" class="card empty" role="status">Oturum yükleniyor…</div>
    <template v-else-if="packet && selected">
      <div v-if="packet.summaryOnly" class="card empty">
        Bu oturumun dosyada yalnızca raporu var.
        <button class="link-btn" @click="reports = true">Raporu görüntüle</button>
      </div>
      <template v-else>
        <LiveVitalsCard :measurement="packet.measurement" :analysis="packet.analysis" :items="measurementHistory" />
        <div class="dashboard">
          <HistoryTable :items="measurementHistory" />
          <TriageResultCard :triage="packet.triage" @report="reports = true" />
        </div>
      </template>
    </template>
    <footer>
      <Info /> <span>Bu uygulama araştırma amaçlı bir prototiptir. Tıbbi cihaz değildir ve teşhis koymaz.</span>
    </footer>
  </main>

  <PanelDialog v-if="help" title="Ölçümler nasıl görüntülenir?" @close="help = false">
    <ol class="help">
      <li><strong>Veri kaynağını seçin.</strong> Örnek verilerle uygulamayı deneyin. Kayıtlarınıza ulaşmak için “Sunucu kayıtları”nı seçin veya cihazınızdaki JSON dosyasını açın.</li>
      <li><strong>Katılımcıyı seçin.</strong> Gizlilik için kişiler kodlarla gösterilir. Listeden bir kişi seçtiğinizde o kişinin ilk oturumu açılır.</li>
      <li><strong>Tarih ve saati seçin.</strong> Ölçümler ve ön değerlendirme birlikte değişir. Duraklatma yalnızca ekrandaki akışı durdurur.</li>
      <li><strong>Geçmiş ve raporlar</strong> bölümünde kayıtları arayabilir, seçili oturumun raporunu JSON olarak indirebilirsiniz. Oturum numarasını “Oturum bilgileri” altında bulabilirsiniz.</li>
    </ol>
  </PanelDialog>
</template>

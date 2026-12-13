<script setup>
import { computed } from 'vue';

const props = defineProps({
  triage: { type: Object, default: null }
});

const statusClass = computed(() => {
  const val = props.triage?.sonuc;
  if (val === 'normal') return 'status-normal';
  if (val === 'doktora başvurun') return 'status-doctor';
  return 'status-watch';
});
</script>

<template>
  <div class="card">
    <h2>Ön Tarama & Triyaj Çıktısı (Triyaj_Sonucu)</h2>

    <div v-if="!triage" class="empty">Triyaj değerlendirmesi bekleniyor.</div>

    <div v-else :class="['triage-box', statusClass]">
      <div class="top-line">
        <span class="triage-level">{{ triage.sonuc.toUpperCase() }}</span>
        <span class="source-tag">Kaynak: {{ triage.kaynak }}</span>
      </div>
      <p class="triage-reason">{{ triage.gerekce }}</p>
      <div class="triage-time">Değerlendirme Zamanı: {{ triage.sonuc_zaman }}</div>
    </div>
  </div>
</template>

<style scoped>
h2 { font-size: 1.05rem; margin-bottom: 1rem; }
.triage-box { border-radius: 8px; padding: 1rem; border-left: 5px solid; }
.top-line { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.4rem; }
.status-normal { background: var(--normal-bg); color: var(--normal); border-color: var(--normal); }
.status-watch { background: var(--watch-bg); color: var(--watch); border-color: var(--watch); }
.status-doctor { background: var(--doctor-bg); color: var(--doctor); border-color: var(--doctor); }
.triage-level { font-size: 1.15rem; font-weight: 700; }
.source-tag { font-size: 0.75rem; opacity: 0.85; font-weight: 600; }
.triage-reason { font-size: 0.92rem; color: var(--text); }
.triage-time { margin-top: 0.6rem; font-size: 0.78rem; color: var(--muted); }
.empty { color: var(--muted); padding: 1rem 0; }
</style>

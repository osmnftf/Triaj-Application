<script setup>
defineProps({
  measurement: { type: Object, default: null },
  analysis: { type: Object, default: null }
});
</script>

<template>
  <div class="card">
    <div class="header-row">
      <h2>Canlı Vital Bulgular (Olcum)</h2>
      <span
        v-if="measurement"
        :class="['badge', measurement.motion_detected ? 'badge-warn' : 'badge-ok']"
      >
        {{ measurement.motion_detected ? 'Hareket Algılandı (Kalite Düşük)' : 'Sinyal Stabil' }}
      </span>
    </div>

    <div v-if="!measurement" class="empty">Henüz veri okunmadı. Akışı başlatın.</div>

    <div v-else class="grid">
      <div class="metric">
        <span class="label">Nabız</span>
        <span class="value">{{ measurement.nabiz ?? '-' }} <small>bpm</small></span>
      </div>
      <div class="metric">
        <span class="label">SpO2</span>
        <span class="value">{{ measurement.spo2 ?? '-' }} <small>%</small></span>
      </div>
      <div class="metric">
        <span class="label">Sıcaklık</span>
        <span class="value">{{ measurement.sicaklik ?? '-' }} <small>°C</small></span>
      </div>
      <div class="metric">
        <span class="label">Kalite Skoru</span>
        <span class="value">{{ analysis?.kalite_skoru ?? '-' }}</span>
      </div>
    </div>

    <div v-if="measurement" class="meta">
      <span>İvme (X/Y/Z): {{ measurement.accel_x }}, {{ measurement.accel_y }}, {{ measurement.accel_z }}</span>
      <span>Zaman: {{ measurement.olcum_zaman }}</span>
    </div>
  </div>
</template>

<style scoped>
.header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem; gap: 0.5rem; }
h2 { font-size: 1.05rem; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(135px, 1fr)); gap: 0.75rem; }
.metric { background: #f8fafc; border: 1px solid var(--border); border-radius: 8px; padding: 0.75rem; display: flex; flex-direction: column; }
.label { font-size: 0.8rem; color: var(--muted); }
.value { font-size: 1.45rem; font-weight: 700; margin-top: 0.2rem; }
.value small { font-size: 0.8rem; font-weight: 500; color: var(--muted); }
.badge { font-size: 0.75rem; font-weight: 600; padding: 0.25rem 0.6rem; border-radius: 999px; }
.badge-ok { background: var(--normal-bg); color: var(--normal); }
.badge-warn { background: var(--watch-bg); color: var(--watch); }
.meta { margin-top: 0.9rem; padding-top: 0.75rem; border-top: 1px solid var(--border); display: flex; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem; font-size: 0.8rem; color: var(--muted); }
.empty { color: var(--muted); padding: 1rem 0; }
</style>

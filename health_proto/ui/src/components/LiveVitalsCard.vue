<script setup>
import { computed } from 'vue';
import { HeartPulse, Droplets, Thermometer, Signal } from '@lucide/vue';
import { qualityLabel, valueLabel } from '../format';

const props = defineProps({
  measurement: Object,
  analysis: Object,
  items: { type: Array, required: true }
});

const metrics = [
  { key: 'nabiz', title: 'Nabız', icon: HeartPulse, unit: 'atım/dk', color: '#ed526e' },
  { key: 'spo2', title: 'Kandaki oksijen', icon: Droplets, unit: '%', color: '#3385eb' },
  { key: 'sicaklik', title: 'Sıcaklık', icon: Thermometer, unit: '°C', color: '#f18a2c' }
];

// Eğri yalnızca seçili oturumdaki ardışık ölçümlerden çizilir.
function sparkline(key) {
  const values = [];
  for (const row of props.items) {
    if (row[key] == null) break;
    values.unshift(row[key]);
  }
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const dx = 240 / (values.length - 1);
  const y = values.map(v => max === min ? 22 : 36 - (v - min) / (max - min) * 28);
  let path = 'M0 ' + y[0];
  for (let i = 1; i < y.length; i++) {
    const mid = dx * (i - 0.5);
    path += ` C${mid} ${y[i - 1]} ${mid} ${y[i]} ${i * dx} ${y[i]}`;
  }
  return { path, end: y.at(-1) };
}
const cards = computed(() => metrics.map(m => ({ ...m, line: sparkline(m.key) })));
</script>

<template>
  <section aria-label="Son ölçüm değerleri" class="metrics">
    <article v-for="m in cards" :key="m.key" class="card" :style="{ '--accent': m.color }">
      <h2><span><component :is="m.icon" /></span>{{ m.title }}</h2>
      <p>{{ valueLabel(measurement?.[m.key]) }} <small>{{ m.unit }}</small></p>
      <svg v-if="m.line" class="trend" viewBox="0 0 246 50" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient :id="m.key" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="currentColor" stop-opacity=".22" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path :d="m.line.path + ' V50 H0 Z'" :fill="'url(#' + m.key + ')'" />
        <path :d="m.line.path" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"
          vector-effect="non-scaling-stroke" />
        <circle cx="240" :cy="m.line.end" r="4.5" stroke="white" stroke-width="1.6" fill="currentColor" />
      </svg>
      <div v-else class="hint">{{ measurement?.[m.key] == null ? 'Veri yok' : 'İlk ölçüm' }}</div>
    </article>
    <article class="card quality">
      <h2><span><Signal /></span>Ölçüm kalitesi</h2>
      <p>{{ qualityLabel(analysis?.kalite_skoru) }} <small>/ 100</small></p>
      <div class="gauge" aria-hidden="true">
        <div :style="{ width: Math.min(100, Math.max(0, analysis?.kalite_skoru * 100 || 0)) + '%' }"></div>
      </div>
    </article>
  </section>
</template>

<style scoped>
.metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--gap); }
article { padding: 20px 22px 14px; --accent: #00998c; }
h2 { font-size: .94rem; color: #405269; font-weight: 570; letter-spacing: -.015em; gap: 11px; }
h2 span {
  display: grid; place-items: center; width: 36px; height: 36px; flex-shrink: 0;
  color: var(--accent); background: color-mix(in srgb, var(--accent) 11%, white); border-radius: 11px;
}
h2 svg { width: 21px; height: 21px; stroke-width: 2.1; }
p { margin: 10px 0 6px; font-size: 2.35rem; font-weight: 660; line-height: 1.2; letter-spacing: -.045em; }
small { font-weight: 500; color: var(--muted); font-size: .94rem; letter-spacing: -.02em; }
.trend { display: block; height: 46px; width: 100%; color: var(--accent); overflow: visible; }
.hint { display: flex; align-items: center; color: var(--muted); height: 46px; font-size: .83rem; }
.gauge {
  height: 21px; margin: 18px 0 13px; background: #e7eef0;
  mask: repeating-linear-gradient(90deg, #000 0 calc(4% - 3px), transparent calc(4% - 3px) 4%);
}
.gauge div { height: 100%; background: linear-gradient(90deg, #64d6bf, #00978a); }
@media(max-width: 920px) {
  article { padding: 16px 14px 10px; }
  h2 { font-size: .85rem; gap: 7px; }
  p { font-size: 2rem; }
}
@media(max-width: 780px) {
  .metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  article { padding: 14px 14px 9px; }
  h2 span { width: 28px; height: 28px; border-radius: 9px; }
  h2 svg { width: 18px; height: 18px; }
  .trend, .hint { height: 35px; }
  p { margin: 8px 0 4px; font-size: 1.8rem; }
  small { font-size: .8rem; }
  .gauge { height: 16px; margin: 13px 0 10px; }
}
@media(max-width: 395px) {
  article { padding-inline: 10px; }
  h2 { font-size: .77rem; gap: 5px; }
  h2 span { width: 24px; height: 24px; }
}
</style>

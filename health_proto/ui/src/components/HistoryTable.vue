<script setup>
import { ref } from 'vue';
import { ListOrdered, ChevronRight, ChevronDown, ChevronUp } from '@lucide/vue';
import { clock, dateTime, valueLabel } from '../format';
import PanelDialog from './PanelDialog.vue';

defineProps({ items: { type: Array, required: true } });
const expanded = ref(false);
const detail = ref(null);
const movement = row => row.motion_detected == null ? '—' : row.motion_detected ? 'Var' : 'Yok';
</script>

<template>
  <section class="card history">
    <div class="row">
      <h2><ListOrdered />Son ölçümler</h2>
      <button v-if="items.length > 5" class="link-btn" :aria-expanded="expanded" @click="expanded = !expanded">
        {{ expanded ? 'Daha az göster' : 'Tümünü gör' }}
        <ChevronUp v-if="expanded" /><ChevronDown v-else />
      </button>
    </div>
    <div v-if="!items.length" class="empty">Bu oturumda henüz ölçüm yok.</div>
    <table v-else>
      <thead>
        <tr><th>Saat</th><th>Nabız</th><th>Oksijen</th><th>Sıcaklık</th><th>Hareket</th><th aria-label="Ayrıntılar"></th></tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in items.slice(0, expanded ? items.length : 5)" :key="i" @click="detail = row">
          <td>{{ clock(row.olcum_zaman) }}</td>
          <td>{{ valueLabel(row.nabiz) }}</td>
          <td>{{ row.spo2 == null ? '—' : '%' + valueLabel(row.spo2) }}</td>
          <td>{{ row.sicaklik == null ? '—' : valueLabel(row.sicaklik) + ' °C' }}</td>
          <td><span :class="{ moving: row.motion_detected }">{{ movement(row) }}</span></td>
          <td><button class="icon-btn" :aria-label="clock(row.olcum_zaman) + ' ölçüm ayrıntıları'"><ChevronRight /></button></td>
        </tr>
      </tbody>
    </table>
  </section>

  <PanelDialog v-if="detail" title="Ölçüm ayrıntıları" @close="detail = null">
    <dl>
      <dt>Ölçüm zamanı</dt><dd>{{ dateTime(detail.olcum_zaman, true) }}</dd>
      <dt>Nabız (atım/dk)</dt><dd>{{ valueLabel(detail.nabiz) }}</dd>
      <dt>Kandaki oksijen (%)</dt><dd>{{ valueLabel(detail.spo2) }}</dd>
      <dt>Sıcaklık (°C)</dt><dd>{{ valueLabel(detail.sicaklik) }}</dd>
      <dt>Hareket</dt><dd>{{ movement(detail) }}</dd>
      <template v-if="detail.accel_x != null">
        <dt>İvme (X, Y, Z)</dt>
        <dd>{{ [detail.accel_x, detail.accel_y, detail.accel_z].map(valueLabel).join(' / ') }}</dd>
      </template>
    </dl>
  </PanelDialog>
</template>

<style scoped>
.history { padding: 14px 0 6px; }
.row { padding: 0 22px; min-height: 40px; margin-bottom: 10px; }
tbody tr { cursor: pointer; }
tbody tr:hover, tbody tr:focus-within { background: #f3f9fa; }
td { height: 43px; padding-block: 2px; }
td:first-child { color: var(--muted); font-variant-numeric: tabular-nums; }
td:last-child { width: 40px; padding-left: 0; }
.icon-btn { height: 32px; width: 30px; }
.icon-btn svg { width: 16px; }
.moving { color: #a35909; font-weight: 600; }
@media(max-width: 600px) {
  .row { padding: 0 14px; }
  td, th { font-size: .75rem; padding-inline: 3px; }
  td:first-child, th:first-child { padding-left: 10px; }
  td:last-child, th:last-child { width: 18px; padding-right: 3px; }
  .icon-btn { width: 18px; }
}
@media(max-width: 374px) {
  td, th { font-size: .68rem; }
}
</style>

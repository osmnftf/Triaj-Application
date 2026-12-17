<script setup>
defineProps({
  items: { type: Array, default: () => [] }
});
</script>

<template>
  <div class="card">
    <h2>Anlık Okunan Ölçüm Akışı</h2>
    <div v-if="items.length === 0" class="empty">Kayıtlı ölçüm bulunmuyor.</div>
    <div v-else class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>Nabız (bpm)</th>
            <th>SpO2 (%)</th>
            <th>Sıcaklık (°C)</th>
            <th>Hareket</th>
            <th>Zaman</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in items" :key="`${row.olcum_id}-${idx}`">
            <td>{{ row.olcum_id ?? '-' }}</td>
            <td>{{ row.nabiz ?? '-' }}</td>
            <td>{{ row.spo2 ?? '-' }}</td>
            <td>{{ row.sicaklik ?? '-' }}</td>
            <td>{{ row.motion_detected ? 'Var' : 'Yok' }}</td>
            <td>{{ row.olcum_zaman }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
h2 { font-size: 1.05rem; margin-bottom: 0.75rem; }
.table-wrap { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
th, td { text-align: left; padding: 0.55rem 0.65rem; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; }
.empty { color: var(--muted); padding: 0.75rem 0; }
</style>

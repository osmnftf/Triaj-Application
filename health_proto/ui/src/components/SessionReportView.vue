<script setup>
import { computed, ref } from 'vue';
import { Search, ChevronRight, FileText, Activity, ArrowRight, History } from '@lucide/vue';
import { participant, device, dateTime, qualityLabel, decision, valueLabel, sessionLabels } from '../format';

const props = defineProps({
  sessions: { type: Array, required: true },
  selected: Object, mode: String, triage: Object, loading: Boolean,
  nextPage: String, loadingMore: Boolean, pageError: String
});
defineEmits(['select', 'back', 'more']);
const query = ref('');
const labels = computed(() => sessionLabels(props.sessions));
const searchText = text => text.toLocaleLowerCase('tr-TR').replaceAll('ı', 'i');
const search = computed(() => searchText(query.value.trim()));
const matches = computed(() => props.sessions.filter(s =>
  searchText([s.oturum_id, s.anonim_kod, participant(s.anonim_kod), dateTime(s.baslangic, true),
    s.cihaz_ad, device(s.cihaz_ad), s.sonuc].join(' ')).includes(search.value)
));
const canLookup = computed(() => props.mode === 'api' &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(search.value));
const result = computed(() => decision(props.selected?.sonuc));
const sources = {
  quality_gate: 'Ölçüm kalitesi kontrolü', rule_engine: 'Ön tarama kuralları',
  llm_agent: 'Yapay zekâ destekli değerlendirme', gateway_fallback: 'Yerel ön tarama kuralları'
};
</script>

<template>
  <div class="reports">
    <section class="card sessions">
      <h2><History />Oturumlar</h2>
      <label class="search">
        <Search />
        <input v-model="query" type="search" aria-label="Oturum ara" placeholder="Katılımcı, tarih veya ID ara" />
      </label>
      <div class="list">
        <button v-for="s in matches" :key="s.oturum_id" :aria-pressed="selected?.oturum_id === s.oturum_id"
          @click="$emit('select', s.oturum_id)">
          <span>
            <strong>{{ participant(s.anonim_kod) }}</strong>
            <small>{{ labels.get(s.oturum_id) }}</small>
          </span>
          <span class="badge" :class="decision(s.sonuc).tone">{{ decision(s.sonuc).label }}</span>
          <ChevronRight />
        </button>
        <div v-if="!matches.length" class="empty">
          <button v-if="canLookup" class="link-btn" @click="$emit('select', search)">Bu numarayı sunucuda ara <ArrowRight /></button>
          <template v-else>Bu aramayla eşleşen oturum yok.</template>
        </div>
      </div>
      <p v-if="pageError" class="hint" role="alert">{{ pageError }}</p>
      <button v-if="nextPage" class="link-btn" :disabled="loadingMore" @click="$emit('more')">
        {{ loadingMore ? 'Yükleniyor…' : 'Daha eski oturumları göster' }}
      </button>
    </section>

    <div v-if="loading" class="card empty" role="status">Oturum yükleniyor…</div>
    <section v-else-if="selected" class="card report" aria-label="Seçilen oturumun raporu">
      <h2><FileText />Oturum raporu</h2>
      <div class="row meta">
        <strong>{{ participant(selected.anonim_kod) }}</strong>
        <span>{{ labels.get(selected.oturum_id) }}</span>
      </div>
      <dl>
        <dt>Ölçüm kalitesi</dt>
        <dd>{{ qualityLabel(selected.kalite_skoru) }}<template v-if="selected.kalite_skoru != null"> / 100</template></dd>
        <template v-if="triage?.sonuc_zaman">
          <dt>Değerlendirme zamanı</dt><dd>{{ dateTime(triage.sonuc_zaman, true) }}</dd>
        </template>
        <template v-if="sources[triage?.kaynak]">
          <dt>Değerlendirme yöntemi</dt><dd>{{ sources[triage.kaynak] }}</dd>
        </template>
      </dl>
      <div class="summary" :class="result.tone">
        <strong>{{ result.label }}</strong>
        <p>{{ selected.gerekce || 'Bu oturum için henüz bir değerlendirme yok.' }}</p>
      </div>
      <h3>Referans cihazla karşılaştırma</h3>
      <p v-if="mode === 'api' && selected.referans_kiyas?.length" class="hint">Oturumdaki son sensör ve son referans değerleri</p>
      <table v-if="selected.referans_kiyas?.length">
        <thead><tr><th>Ölçüm</th><th>Sensör</th><th>Referans</th><th>Fark</th></tr></thead>
        <tbody>
          <tr v-for="(item, i) in selected.referans_kiyas" :key="i">
            <td>{{ item.olcum_tur === 'SpO2' ? 'Oksijen (%)' : item.olcum_tur }}</td>
            <td>{{ valueLabel(item.sensor_deger) }}</td><td>{{ valueLabel(item.referans_deger) }}</td>
            <td>{{ item.sensor_deger == null || item.referans_deger == null ? '—' : valueLabel(item.sensor_deger - item.referans_deger) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="hint">Bu oturumda karşılaştırma kaydı yok.</p>
      <button class="link-btn" @click="$emit('back')"><Activity />Ölçümlere dön</button>
    </section>
  </div>
</template>

<style scoped>
.reports { display: grid; grid-template-columns: 2fr 3fr; gap: var(--gap); align-items: start; }
.card { padding: 22px; }
.search {
  display: flex; gap: 10px; align-items: center; padding: 10px 14px; margin: 16px 0;
  border: 1px solid var(--border); border-radius: 10px; color: var(--muted);
}
input { width: 100%; border: none; color: var(--ink); outline: none; }
.search:focus-within { border-color: var(--teal); box-shadow: 0 0 0 2px #00847825; }
.list { display: grid; gap: 6px; max-height: 405px; overflow-y: auto; }
.list > button {
  display: flex; gap: 10px; align-items: center; text-align: left; border-radius: 10px; padding: 14px 12px;
  border: 1px solid var(--border); color: var(--ink); overflow-wrap: anywhere;
}
.list > button:hover { background: var(--base); }
.list > button[aria-pressed="true"] { background: #f1fbf9; border-color: var(--teal); }
small { color: var(--muted); display: block; margin-top: 4px; }
.badge { background: var(--tone-bg); color: var(--tone); font-size: .75rem; font-weight: 600;
  border-radius: 10px; padding: 4px 8px; margin-left: auto; text-align: center; }
.meta { margin: 18px 0; flex-wrap: wrap; overflow-wrap: anywhere; }
.meta span, .hint { color: var(--muted); font-size: .87rem; }
.summary { background: var(--tone-bg); padding: 14px 18px; margin: 20px 0; border-radius: 12px; overflow-wrap: anywhere; }
.summary strong { color: var(--tone); }
.summary p { margin-top: 4px; }
h3 { font-size: .96rem; margin-bottom: 12px; }
.link-btn, .sessions .hint { margin-top: 14px; }
td, th { padding: 9px; }
@media (max-width: 900px) { .reports { grid-template-columns: 1fr; } .list { max-height: 225px; } }
@media (max-width: 550px) { .card { padding: 16px; } td, th { font-size: .76rem; padding: 8px 4px; } }
</style>

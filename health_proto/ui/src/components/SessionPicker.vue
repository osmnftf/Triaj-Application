<script setup>
import { computed, ref } from 'vue';
import { UserRound, CalendarDays, ChevronDown, Cpu, Copy, Check, Info } from '@lucide/vue';
import { dateTime, device, participant, sessionLabels } from '../format';
import PanelDialog from './PanelDialog.vue';

const props = defineProps({
  sessions: { type: Array, required: true },
  selected: { type: Object, required: true }
});
defineEmits(['select']);
const details = ref(false);
const copied = ref(false);

const people = computed(() => {
  const firstByCode = new Map();
  for (const session of props.sessions) {
    const code = session.anonim_kod;
    if (!firstByCode.has(code)) firstByCode.set(code, session);
  }
  return [...firstByCode.values()];
});
const options = computed(() => props.sessions.filter(s => s.anonim_kod === props.selected.anonim_kod));
const labels = computed(() => sessionLabels(options.value));

async function copyId() {
  try {
    await navigator.clipboard.writeText(String(props.selected.oturum_id));
    copied.value = true;
  } catch {
    const range = document.createRange();
    range.selectNodeContents(document.getElementById('session-id'));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
  }
}
</script>

<template>
  <section class="picker card" aria-label="Oturum seçimi">
    <label class="field">
      <UserRound />
      <span>
        <small>Katılımcı</small>
        <strong>{{ participant(selected.anonim_kod) }}</strong>
      </span>
      <ChevronDown class="chevron" />
      <select aria-label="Katılımcı" :value="selected.anonim_kod ?? ''"
        @change="$emit('select', people[$event.target.selectedIndex].oturum_id)">
        <option v-for="p in people" :key="p.anonim_kod" :value="p.anonim_kod ?? ''">
          {{ participant(p.anonim_kod) }}
        </option>
      </select>
    </label>
    <label class="field">
      <CalendarDays />
      <span>
        <small>Ölçüm oturumu</small>
        <strong>{{ labels.get(selected.oturum_id) }}</strong>
      </span>
      <ChevronDown class="chevron" />
      <select aria-label="Ölçüm oturumu" :value="selected.oturum_id"
        @change="$emit('select', options[$event.target.selectedIndex].oturum_id)">
        <option v-for="o in options" :key="o.oturum_id" :value="o.oturum_id">{{ labels.get(o.oturum_id) }}</option>
      </select>
    </label>
    <div class="field device">
      <Cpu />
      <span>
        <small>Cihaz</small>
        <strong>{{ device(selected.cihaz_ad) }}</strong>
      </span>
    </div>
    <button class="link-btn" @click="details = true; copied = false"><Info /> Oturum bilgileri</button>
  </section>
  <PanelDialog v-if="details" title="Oturum bilgileri" @close="details = false">
    <dl>
      <dt>Katılımcı kodu</dt><dd>{{ selected.anonim_kod || 'Belirtilmemiş' }}</dd>
      <dt>Başlangıç</dt><dd>{{ dateTime(selected.baslangic, true) }}</dd>
      <dt>Cihaz</dt><dd>{{ selected.cihaz_ad || 'Belirtilmemiş' }}</dd>
      <template v-if="selected.oturum_id !== 'file'">
        <dt>Oturum numarası (ID)</dt>
        <dd><code id="session-id">{{ selected.oturum_id }}</code></dd>
      </template>
    </dl>
    <button v-if="selected.oturum_id !== 'file'" class="btn copy" @click="copyId">
      <Check v-if="copied" /><Copy v-else /> {{ copied ? 'Kopyalandı' : 'Oturum numarasını kopyala' }}
    </button>
  </PanelDialog>
</template>

<style scoped>
.picker {
  display: grid;
  grid-template-columns: 1fr 1.25fr 1fr auto;
  align-items: center;
  gap: 20px;
  padding: 16px 24px;
}
.field { position: relative; display: flex; gap: 14px; align-items: center; min-width: 0; }
.field > svg:first-child { color: var(--teal); width: 22px; height: 22px; }
.field span { min-width: 0; }
.field small { display: block; color: var(--muted); font-weight: 500; margin-bottom: 2px; }
.field strong { font-weight: 620; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
label.field {
  border: 1px solid #d8e1e8;
  border-radius: 11px;
  padding: 9px 15px;
  transition: border-color .15s;
}
label:hover { border-color: var(--teal); }
.chevron { margin-left: auto; width: 17px; }
.device { margin-left: 8px; }
.link-btn { white-space: nowrap; }
.copy { margin-top: 16px; }
@media (max-width: 1000px) {
  .picker { grid-template-columns: 1fr 1.3fr auto; gap: 12px; padding: 14px; }
  .device { display: none; }
}
@media (max-width: 730px) {
  label.field { grid-column: 1 / -1; padding: 7px 12px; }
  .field { gap: 10px; }
  .device { display: flex; margin-left: 4px; }
  .device small { display: none; }
  .device strong { font-size: .8rem; font-weight: 500; color: var(--muted); }
  .device > svg:first-child { width: 17px; height: 17px; color: var(--muted); }
  .link-btn { justify-self: end; }
  .picker { grid-template-columns: 1fr auto; padding: 12px 12px 6px; gap: 8px; }
}
</style>

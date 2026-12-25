<script setup>
import { computed } from 'vue';
import { ClipboardCheck, CircleCheck, CircleAlert, ScanHeart, Clock3, ArrowRight } from '@lucide/vue';
import { decision } from '../format';

const props = defineProps({ triage: Object });
defineEmits(['report']);
const status = computed(() => decision(props.triage?.sonuc));
const icons = { good: CircleCheck, watch: ScanHeart, alert: CircleAlert, pending: Clock3 };
</script>

<template>
  <section class="card result">
    <h2><ClipboardCheck />Ön değerlendirme</h2>
    <div class="summary" :class="status.tone" role="status">
      <strong><component :is="icons[status.tone]" />{{ status.label }}</strong>
      <p>{{ triage?.gerekce || 'Bu oturum için henüz bir değerlendirme yok.' }}</p>
    </div>
    <button class="link-btn" @click="$emit('report')">Oturum raporunu gör <ArrowRight /></button>
  </section>
</template>

<style scoped>
.result { padding: 22px 24px 16px; display: flex; flex-direction: column; gap: 18px; }
.summary {
  border-radius: 13px; padding: 22px; background: var(--tone-bg);
  border: 1px solid color-mix(in srgb, var(--tone) 17%, transparent);
  flex: 1;
}
strong { display: flex; align-items: center; gap: 10px; font-size: 1.3rem; letter-spacing: -.03em; color: var(--tone); }
strong svg { width: 26px; height: 26px; }
p { color: #35485a; font-size: .94rem; margin-top: 12px; line-height: 1.65; overflow-wrap: anywhere; }
.link-btn { align-self: flex-start; }
@media (max-width: 780px) {
  .result { gap: 12px; padding: 16px 16px 8px; }
  .summary { padding: 14px; }
  strong { font-size: 1.1rem; }
  p { margin-top: 6px; }
}
</style>

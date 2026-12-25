<script setup>
import { onMounted, ref } from 'vue';
import { X } from '@lucide/vue';

defineProps({ title: String });
defineEmits(['close']);
const dialog = ref(null);
onMounted(() => dialog.value.showModal());
</script>

<template>
  <dialog ref="dialog" :aria-label="title" @close="$emit('close')" @click.self="dialog.close()">
    <div class="content">
      <header class="row">
        <h2>{{ title }}</h2>
        <button class="icon-btn" aria-label="Kapat" @click="dialog.close()"><X /></button>
      </header>
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
dialog {
  color: var(--ink);
  margin: auto;
  width: min(92vw, 520px);
  max-height: 86dvh;
  border: none;
  border-radius: 20px;
  box-shadow: 0 20px 80px #10253733;
}
dialog::backdrop { background: #10253760; }
.content { padding: 24px; }
header { margin-bottom: 16px; }
</style>

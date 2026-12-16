<script setup>
import { computed } from 'vue';
import Icon from './Icon.vue';
import { age, ageText, isStale, state } from '../lib/store.js';

// Status pembacaan dan fase dipakai di header (layar lebar) dan
// di atas kartu metrik (layar sempit) — jangan tampilkan keduanya sekaligus.
const connection = computed(() => {
  if (!state.online) {
    return { text: 'Gagal memperbarui data', cls: 'pill-level-critical', dot: 'pill-dot-critical' };
  }
  if (isStale.value) {
    const critical = age.value > 86400;
    return {
      text: `Data basi · ${ageText.value} lalu`,
      cls: critical ? 'pill-level-critical' : 'pill-level-mid',
      dot: critical ? 'pill-dot-critical' : 'pill-dot-mid',
    };
  }
  return { text: `Data terbaru · ${ageText.value} lalu`, cls: 'pill-level-safe', dot: 'pill-dot-safe' };
});

</script>

<template>
  <div class="flex flex-wrap items-center gap-2">
    <span class="pill px-2.5 py-1 text-[11px]" :class="connection.cls">
      <span class="h-1.5 w-1.5 rounded-full" :class="connection.dot" />
      {{ connection.text }}
    </span>
    <span v-if="state.lastData?.phase?.name" class="pill pill-off px-2.5 py-1 text-[11px] capitalize">
      <Icon name="leaf" :size="12" />
      {{ state.lastData.phase.name }}
    </span>
  </div>
</template>

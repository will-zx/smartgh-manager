<script setup>
import PhasePanel from '../components/PhasePanel.vue';
import PlantGrowthPanel from '../components/PlantGrowthPanel.vue';
</script>

<template>
  <div class="mx-auto w-full max-w-3xl space-y-5">
    <div>
      <p class="eyebrow">Kendali &amp; monitoring tanaman</p>
      <h1 class="mt-2 text-[clamp(1.7rem,2.5vw,2.2rem)] font-bold tracking-[-0.04em] text-ink">
        Kendali &amp; pertumbuhan
      </h1>
      <p class="mt-1 text-[11.5px] text-muted">
        Fase menentukan Kc irigasi; target VPD mengoreksi keluaran fuzzy.
      </p>
    </div>

    <PhasePanel />
    <PlantGrowthPanel />
  </div>
</template>

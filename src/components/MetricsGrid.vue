<script setup>
import { computed } from 'vue';
import MetricCard from './MetricCard.vue';
import { fmtMl } from '../lib/format.js';
import { metrics, water } from '../lib/store.js';

const PRIMARY = ['temp', 'hum', 'vpd', 'soil'];

const primary = computed(() =>
  PRIMARY.map((key) => metrics.value.find((metric) => metric.key === key)).filter(Boolean),
);
const etc = computed(() => metrics.value.find((metric) => metric.key === 'etc') || null);

const stats = computed(() => {
  const w = water.value || {};
  return [
    { label: 'Anggaran air', value: fmtMl(w.budgetMl) },
    { label: 'Terpakai hari ini', value: fmtMl(w.usedMl) },
    { label: 'Sisa air', value: fmtMl(w.remainingMl) },
  ];
});

const usedPct = computed(() => {
  const w = water.value;
  if (!w || !w.budgetMl || w.usedMl === null) return null;
  return Math.max(0, Math.min(100, (w.usedMl / w.budgetMl) * 100));
});

// Sisa anggaran diterjemahkan ke jumlah siklus: satu siklus = satu dosis air ETc.
const cyclesLeft = computed(() => {
  const w = water.value;
  if (!w || w.remainingMl === null || !w.doseMl || w.remainingMl <= 0) return null;
  const n = Math.floor(w.remainingMl / w.doseMl);
  return n >= 1 ? `≈${n} siklus lagi` : 'Sisa kurang dari 1 siklus';
});

const scheduleHint = computed(() => {
  const w = water.value;
  if (!w) return null;
  const parts = [];
  if (w.cyclesPerDay) parts.push(`${w.cyclesPerDay} siklus/hari`);
  if (w.maxDosePerCycleMl) parts.push(`pagu ${fmtMl(w.maxDosePerCycleMl)}/siklus`);
  return parts.length ? parts.join(' · ') : null;
});
</script>

<template>
  <div class="space-y-3">
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <MetricCard v-for="metric in primary" :key="metric.key" :metric="metric" />
    </div>

    <div class="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-4">
      <MetricCard v-if="etc" :metric="etc" />

      <article class="metric-card lg:col-span-2" aria-label="Anggaran dan pemakaian air harian">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <h2 class="text-[11px] font-bold uppercase tracking-[0.09em] text-muted">
            Anggaran &amp; pemakaian air harian
          </h2>
          <span v-if="scheduleHint" class="text-[10.5px] font-medium text-muted">
            {{ scheduleHint }}
          </span>
        </div>

        <dl class="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-3">
          <div v-for="stat in stats" :key="stat.label" class="min-w-0">
            <dt class="text-[10.5px] text-muted">{{ stat.label }}</dt>
            <dd class="num mt-1 text-[22px] font-bold leading-none tracking-tight text-ink">
              {{ stat.value ?? '—' }}
            </dd>
          </div>
        </dl>

        <div v-if="usedPct !== null" class="mt-auto pt-4">
          <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[10.5px] text-muted">
            <span>
              Terpakai <span class="num font-semibold text-ink">{{ fmtMl(water.usedMl) }}</span>
              dari <span class="num font-semibold text-ink">{{ fmtMl(water.budgetMl) }}</span>
              ({{ Math.round(usedPct) }} %)
            </span>
            <span v-if="cyclesLeft">{{ cyclesLeft }}</span>
          </div>
          <div class="mt-2 h-2 rounded-full bg-surface-2 ring-1 ring-line/60">
            <div class="h-full rounded-full bg-primary" :style="{ width: `${usedPct}%` }" />
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

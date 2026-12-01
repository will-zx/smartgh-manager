<script setup>
import { computed } from 'vue';
import { fmtNum } from '../lib/format.js';

const props = defineProps({ metric: { type: Object, required: true } });

const hintClass = computed(() => {
  if (props.metric.hintTone === 'ok') return 'bg-ok-soft text-ok';
  if (props.metric.hintTone === 'danger') return 'bg-danger-soft text-danger';
  return 'bg-warn-soft text-warn';
});

const display = computed(() => fmtNum(props.metric.value, props.metric.digits ?? 2));

// Isi bar = posisi nilai dalam rentang skala; garis target hanya untuk VPD.
const gauge = computed(() => {
  const g = props.metric.gauge;
  if (!g) return null;
  const span = g.max - g.min || 1;
  const pct = (v) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.max(0, Math.min(100, ((v - g.min) / span) * 100))
      : null;
  const decimals = (v) => (Number.isInteger(v) ? 0 : 1);
  return {
    min: fmtNum(g.min, decimals(g.min)),
    max: fmtNum(g.max, decimals(g.max)),
    valuePct: pct(props.metric.value),
    targetPct: pct(g.target),
  };
});
</script>

<template>
  <article class="metric-card">
    <div class="min-w-0">
      <p class="text-[11px] font-bold uppercase tracking-[0.09em] text-muted">{{ metric.label }}</p>
      <p v-if="metric.sub" class="mt-1 text-[10.5px] leading-snug text-faint">{{ metric.sub }}</p>
    </div>

    <div class="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-2">
      <div class="num flex items-baseline gap-1">
        <span class="text-[30px] font-bold leading-none tracking-tight text-ink">{{ display }}</span>
        <span v-if="metric.unit" class="text-[11px] font-semibold text-muted">{{ metric.unit }}</span>
      </div>
      <span v-if="metric.hint" class="pill ml-auto" :class="hintClass">{{ metric.hint }}</span>
    </div>

    <div class="mt-auto pt-4">
      <template v-if="gauge">
        <div class="relative h-2 rounded-full bg-surface-2 ring-1 ring-line/60">
          <div
            v-if="gauge.valuePct !== null"
            class="h-full rounded-full bg-primary"
            :style="{ width: `${gauge.valuePct}%` }"
          />
          <span
            v-if="gauge.targetPct !== null"
            class="absolute -inset-y-1 w-[2px] -translate-x-1/2 rounded-full bg-ink/60"
            :style="{ left: `${gauge.targetPct}%` }"
          />
        </div>
        <div class="num mt-2 flex justify-between text-[10px] leading-none text-faint">
          <span>{{ gauge.min }}</span>
          <span>{{ gauge.max }}</span>
        </div>
      </template>

      <div v-else-if="metric.probes?.length" class="flex flex-wrap gap-1.5">
        <span
          v-for="probe in metric.probes"
          :key="probe.label"
          class="rounded-lg bg-surface-2 px-2 py-1 text-[10.5px] font-bold text-muted"
        >
          {{ probe.label }}
          <span class="num text-ink">{{ probe.value === null ? '—' : `${fmtNum(probe.value, 0)}%` }}</span>
        </span>
      </div>
    </div>
  </article>
</template>

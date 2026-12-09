<script setup>
import { computed, ref, watch } from 'vue';
import Icon from './Icon.vue';
import {
  findPhasePreset,
  KC_TARGET_MAX,
  KC_TARGET_MIN,
  PHASE_PRESETS,
} from '../config.js';
import {
  resetPhaseCounter,
  setPhaseName,
  setPhaseSetpoints,
  state,
  VPD_TARGET_MAX,
  VPD_TARGET_MIN,
} from '../lib/store.js';
import { fmtDuration } from '../lib/format.js';

const phase = computed(() => state.lastData?.phase || null);
const showForm = ref(false);
const phaseType = ref('Kustom');
const vpdInput = ref('');
const nameInput = ref('');
const kcInput = ref('');
const durInput = ref('');
const durUnit = ref('hari');

const selectedPreset = computed(
  () => PHASE_PRESETS.find((preset) => preset.name === phaseType.value) || null,
);

function syncInputs() {
  const p = phase.value;
  const preset = findPhasePreset(p?.name);
  phaseType.value = preset?.name || 'Kustom';
  nameInput.value = preset ? '' : p?.name || '';
  vpdInput.value = p?.target != null ? String(p.target) : '';
  kcInput.value = p?.kcActive != null ? String(p.kcActive) : '';
  durInput.value = '';
  durUnit.value = 'hari';
}

watch(
  () => state.lastData?._key,
  () => {
    if (!showForm.value) syncInputs();
  },
  { immediate: true },
);

const progress = computed(() => {
  const p = phase.value;
  if (!p || !p.duration || p.elapsed === null) return 0;
  return Math.min(100, Math.max(0, (p.elapsed / p.duration) * 100));
});

const targetText = computed(() =>
  phase.value?.target != null ? phase.value.target.toFixed(2) : '-',
);

const kcText = computed(() =>
  phase.value?.kcActive != null ? phase.value.kcActive.toFixed(2) : '-',
);

const durationText = computed(() => fmtDuration(phase.value?.duration));
const elapsedText = computed(() => fmtDuration(phase.value?.elapsed));
const remainingText = computed(() => fmtDuration(phase.value?.remaining));

const pending = computed(() =>
  ['set_vpd', 'set_fase', 'set_durasi', 'set_kc'].some((action) => state.pending[action]),
);

function toggleForm() {
  if (!showForm.value) syncInputs();
  showForm.value = !showForm.value;
}

function onPhaseTypeChange() {
  if (phaseType.value !== 'Kustom') return;
  const p = phase.value;
  nameInput.value = findPhasePreset(p?.name) ? '' : p?.name || '';
  vpdInput.value = p?.target != null ? String(p.target) : '';
  kcInput.value = p?.kcActive != null ? String(p.kcActive) : '';
}

function applySetpoints() {
  const preset = selectedPreset.value;
  setPhaseSetpoints({
    preset: preset?.name,
    vpd: preset?.vpd ?? vpdInput.value,
    name: preset?.name ?? nameInput.value,
    kc: preset?.kc ?? kcInput.value,
    duration: durInput.value,
    unit: durUnit.value,
  });
}
</script>

<template>
  <section class="card card-pad flex flex-col">
    <div class="rounded-2xl border border-line bg-gradient-to-br from-primary-soft/70 to-surface-2 p-4">
      <div class="flex items-end justify-between gap-3">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <p class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">Fase berjalan</p>
            <span class="pill shrink-0" :class="phase?.active ? 'pill-on' : 'pill-off'">
              <span class="h-1.5 w-1.5 rounded-full" :class="phase?.active ? 'bg-primary' : 'bg-faint'" />
              {{ phase?.active ? 'Aktif' : 'Fuzzy penuh' }}
            </span>
          </div>
          <p class="mt-0.5 truncate text-[19px] font-bold capitalize text-ink">
            {{ phase?.name || 'Tanpa fase' }}
          </p>
        </div>
        <div class="shrink-0 space-y-2 text-right">
          <div>
            <p class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
              Target VPD
            </p>
            <p class="num text-[19px] font-bold text-primary-dark">
              {{ targetText }}
              <span class="text-[10px] font-semibold text-muted">kPa</span>
            </p>
          </div>
          <div>
            <p class="text-[10.5px] font-bold uppercase tracking-[0.1em] text-muted">
              Kc aktif
            </p>
            <p class="num text-[16px] font-bold text-primary-dark">{{ kcText }}</p>
          </div>
        </div>
      </div>

      <div class="mt-3">
        <div class="h-2 overflow-hidden rounded-full bg-surface ring-1 ring-line">
          <div
            class="h-full rounded-full bg-gradient-to-r from-primary to-primary-dark transition-[width] duration-500"
            :style="{ width: `${progress}%` }"
          />
        </div>
        <div class="mt-1.5 flex justify-between text-[10px] font-semibold text-muted">
          <span>{{ elapsedText }} berjalan</span>
          <span>{{ remainingText }} tersisa</span>
        </div>
      </div>
    </div>

    <div class="mt-3 grid grid-cols-3 gap-2">
      <div class="rounded-xl border border-line bg-surface-2 px-2.5 py-2">
        <p class="text-[9.5px] font-bold uppercase tracking-wide text-muted">Durasi</p>
        <p class="mt-0.5 text-[12px] font-bold text-ink">{{ durationText }}</p>
      </div>
      <div class="rounded-xl border border-line bg-surface-2 px-2.5 py-2">
        <p class="text-[9.5px] font-bold uppercase tracking-wide text-muted">Berjalan</p>
        <p class="mt-0.5 text-[12px] font-bold text-ink">{{ elapsedText }}</p>
      </div>
      <div class="rounded-xl border border-line bg-surface-2 px-2.5 py-2">
        <p class="text-[9.5px] font-bold uppercase tracking-wide text-muted">Sisa</p>
        <p class="mt-0.5 text-[12px] font-bold text-ink">{{ remainingText }}</p>
      </div>
    </div>

    <div class="mt-auto pt-3">
      <template v-if="state.isAdmin">
        <button
          type="button"
          class="btn w-full"
          :aria-expanded="showForm"
          @click="toggleForm"
        >
          <Icon name="settings" :size="14" class="text-primary" />
          {{ showForm ? 'Tutup pengaturan' : 'Ubah setpoint' }}
          <Icon
            name="chevronDown"
            :size="14"
            class="ml-auto transition-transform"
            :class="showForm ? 'rotate-180' : ''"
          />
        </button>

        <div v-if="showForm" class="mt-3 space-y-3 rounded-xl border border-line bg-surface-2 p-3">
          <div>
            <label class="label" for="phase-type">Fase tanam</label>
            <select
              id="phase-type"
              v-model="phaseType"
              class="input"
              @change="onPhaseTypeChange"
            >
              <option v-for="preset in PHASE_PRESETS" :key="preset.name" :value="preset.name">
                {{ preset.name }}
              </option>
              <option value="Kustom">Kustom</option>
            </select>
          </div>

          <div
            v-if="selectedPreset"
            class="rounded-lg border border-line bg-surface px-3 py-2 text-[11px] text-muted"
          >
            <span class="font-semibold text-ink">{{ selectedPreset.name }}</span>
            · Target VPD {{ selectedPreset.vpd.toFixed(2) }} kPa
            · Kc default {{ selectedPreset.kc.toFixed(2) }}
          </div>

          <template v-else>
            <div>
              <label class="label" for="phase-name">Nama fase</label>
              <input
                id="phase-name"
                v-model="nameInput"
                class="input"
                type="text"
                maxlength="23"
                required
                placeholder="Contoh: Pembesaran"
              />
            </div>

            <div>
              <label class="label" for="vpd-target">Target VPD (kPa)</label>
              <input
                id="vpd-target"
                v-model="vpdInput"
                class="input"
                type="number"
                :min="VPD_TARGET_MIN"
                :max="VPD_TARGET_MAX"
                step="0.05"
                required
              />
              <p class="mt-1 text-[10px] text-faint">
                Rentang {{ VPD_TARGET_MIN }}–{{ VPD_TARGET_MAX }} kPa
              </p>
            </div>

            <div>
              <label class="label" for="phase-kc">Kc fase</label>
              <input
                id="phase-kc"
                v-model="kcInput"
                class="input"
                type="number"
                :min="KC_TARGET_MIN"
                :max="KC_TARGET_MAX"
                step="0.01"
                required
              />
              <p class="mt-1 text-[10px] text-faint">
                Rentang {{ KC_TARGET_MIN }}–{{ KC_TARGET_MAX }}
              </p>
            </div>
          </template>

          <div>
            <label class="label" for="phase-duration">Durasi fase</label>
            <div class="flex gap-2">
              <input
                id="phase-duration"
                v-model="durInput"
                class="input"
                type="number"
                min="0"
                step="1"
                placeholder="14"
              />
              <select v-model="durUnit" class="input w-auto shrink-0">
                <option value="detik">detik</option>
                <option value="menit">menit</option>
                <option value="jam">jam</option>
                <option value="hari">hari</option>
              </select>
            </div>
            <p class="mt-1 text-[10px] text-faint">
              Kosongkan untuk tidak mengubah; 0 berarti tanpa batas.
            </p>
          </div>

          <div class="border-t border-line pt-3">
            <p class="mb-2 text-[10px] leading-snug text-faint">
              Durasi opsional. Preset memakai Kc otomatis; Kustom memakai Kc yang diisi.
            </p>
            <button
              class="btn btn-primary w-full"
              type="button"
              :disabled="pending"
              @click="applySetpoints"
            >
              <Icon name="check" :size="14" />
              {{ pending ? 'Menunggu perangkat…' : 'Atur Setpoint' }}
            </button>
          </div>

          <div class="flex flex-wrap gap-2 border-t border-line pt-3">
            <button class="btn flex-1" type="button" @click="resetPhaseCounter()">
              <Icon name="refresh" :size="13" class="text-primary" />
              Reset penghitung
            </button>
            <button class="btn flex-1" type="button" @click="setPhaseName('')">
              <Icon name="x" :size="13" class="text-danger" />
              Nonaktifkan
            </button>
          </div>
        </div>
      </template>

      <p v-else class="flex items-center justify-center gap-1.5 text-[11px] text-muted">
        <Icon name="shield" :size="13" class="text-faint" />
        Login admin untuk mengubah setpoint.
      </p>
    </div>
  </section>
</template>

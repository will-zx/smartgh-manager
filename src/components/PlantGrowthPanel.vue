<script setup>
import { onMounted, onUnmounted, ref, watch } from 'vue';
import {
  CategoryScale,
  Chart,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import Icon from './Icon.vue';
import {
  deletePlantPhoto,
  readPlantGrowth,
  readPlantPhoto,
  uploadPlantPhoto,
  writePlantGrowth,
} from '../lib/firebase.js';
import { state, zoneId } from '../lib/store.js';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
);

const PLANTS = Array.from({ length: 6 }, (_, index) => ({
  id: `plant-${index + 1}`,
  name: `Tanaman ${index + 1}`,
}));
const METRICS = [
  { key: 'height_cm', label: 'Tinggi', unit: 'cm', step: 0.1 },
  { key: 'diameter_stem_mm', label: 'Diameter batang', unit: 'mm', step: 0.01 },
  { key: 'leaf_count', label: 'Jumlah daun', unit: 'daun', step: 1 },
];
const CHART_COLORS = ['#2457d6', '#c65d2e', '#758c42', '#a87f0a', '#0e7c86', '#8b5cf6'];

const today = () => new Date().toISOString().slice(0, 10);
const rows = ref({});
const selectedMetric = ref('height_cm');
const growthCanvas = ref(null);
const loading = ref(false);
const saving = ref('');
const error = ref('');
const notice = ref('');
const photoSources = ref({});
let growthChart = null;
const PHOTO_PLACEHOLDER =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="128" height="128"%3E%3Crect width="128" height="128" fill="%23eeefeb"/%3E%3Cpath d="M36 82l18-22 13 15 8-9 17 16" fill="none" stroke="%2378838a" stroke-width="5"/%3E%3Ccircle cx="83" cy="42" r="8" fill="%2378838a"/%3E%3C/svg%3E';

function freshForm() {
  return {
    weekId: today(),
    height: '',
    diameter: '',
    leaves: '',
    note: '',
    file: null,
  };
}

const forms = ref(Object.fromEntries(PLANTS.map((plant) => [plant.id, freshForm()])));

function resetForms() {
  forms.value = Object.fromEntries(PLANTS.map((plant) => [plant.id, freshForm()]));
}

function normalize(data) {
  return Object.fromEntries(
    Object.entries(data || {}).map(([plantId, weeks]) => [
      plantId,
      Object.entries(weeks || {}).sort((a, b) => b[0].localeCompare(a[0])),
    ]),
  );
}

async function load() {
  loading.value = true;
  error.value = '';
  try {
    rows.value = normalize(await readPlantGrowth(zoneId()));
    resetForms();
    await loadPhotoPreviews();
  } catch (err) {
    error.value =
      /401/.test(err.message)
        ? 'Akses riwayat pertumbuhan ditolak Firebase. Publish rule plant_growth terlebih dahulu.'
        : `Riwayat pertumbuhan gagal dimuat: ${err.message}`;
  } finally {
    loading.value = false;
  }
}

watch(() => state.currentZone, load, { immediate: true });

function setFile(plantId, event) {
  forms.value[plantId].file = event.target.files?.[0] || null;
}

function thumbnailUrl(row) {
  if (row.drive_file_id) {
    return `https://drive.usercontent.google.com/download?id=${encodeURIComponent(row.drive_file_id)}&export=view`;
  }
  return row.photo_thumbnail_url || row.photo_url;
}

function photoPreview(row) {
  return (row.drive_file_id && photoSources.value[row.drive_file_id]) || PHOTO_PLACEHOLDER;
}

async function loadPhotoPreviews() {
  const records = Object.values(rows.value).flatMap((weeks) =>
    weeks.map(([, row]) => row),
  );
  await Promise.all(
    records
      .filter((row) => row.drive_file_id && !photoSources.value[row.drive_file_id])
      .map(async (row) => {
        try {
          photoSources.value[row.drive_file_id] = await readPlantPhoto(row.drive_file_id);
        } catch (err) {
          console.warn('Preview foto tidak terbaca:', err.message);
        }
      }),
  );
}

function validate(form) {
  if (!form.weekId) return 'Tanggal pengamatan wajib diisi.';
  if (!form.file) return 'Foto wajib diunggah.';
  if (!form.file.type.startsWith('image/')) return 'File harus berupa gambar.';
  if (form.file.size > 8 * 1024 * 1024) return 'Ukuran foto maksimal 8 MB.';
  if (form.height !== '' && (!Number.isFinite(Number(form.height)) || Number(form.height) < 0)) {
    return 'Tinggi tanaman harus angka positif.';
  }
  if (form.leaves !== '' && (!Number.isInteger(Number(form.leaves)) || Number(form.leaves) < 0)) {
    return 'Jumlah daun harus bilangan bulat positif.';
  }
  if (
    form.diameter !== '' &&
    (!Number.isFinite(Number(form.diameter)) || Number(form.diameter) < 0)
  ) {
    return 'Diameter batang harus angka positif.';
  }
  return '';
}

function fileData(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Foto tidak dapat dibaca.'));
    reader.readAsDataURL(file);
  });
}

async function save(plant) {
  const form = forms.value[plant.id];
  const previous = (rows.value[plant.id] || []).find(([weekId]) => weekId === form.weekId)?.[1];
  const validation = validate(form);
  if (validation) {
    error.value = validation;
    notice.value = '';
    return;
  }
  saving.value = plant.id;
  error.value = '';
  notice.value = '';
  try {
    const data = await fileData(form.file);
    const photo = await uploadPlantPhoto({
      zoneId: zoneId(),
      plantId: plant.id,
      weekId: form.weekId,
      filename: form.file.name,
      mimeType: form.file.type,
      data,
    });
    await writePlantGrowth(zoneId(), plant.id, form.weekId, {
      date: form.weekId,
      height_cm: form.height === '' ? null : Number(form.height),
      diameter_stem_mm: form.diameter === '' ? null : Number(form.diameter),
      leaf_count: form.leaves === '' ? null : Number(form.leaves),
      note: form.note.trim(),
      photo_url: photo.url,
      photo_thumbnail_url: photo.thumbnailUrl,
      drive_file_id: photo.fileId,
      created_at: Date.now(),
    });
    let cleanupWarning = '';
    if (previous?.drive_file_id && previous.drive_file_id !== photo.fileId) {
      try {
        await deletePlantPhoto(previous.drive_file_id);
      } catch {
        cleanupWarning = ' Foto lama masih tersimpan di Drive.';
      }
    }
    notice.value = `${plant.name} tersimpan untuk ${form.weekId}.${cleanupWarning}`;
    await load();
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = '';
  }
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function chartRows() {
  const dates = new Set();
  for (const plant of PLANTS) {
    for (const [date] of rows.value[plant.id] || []) dates.add(date);
  }
  return [...dates].sort();
}

function applyChartData() {
  if (!growthChart) return;
  const dates = chartRows();
  const metric = METRICS.find((item) => item.key === selectedMetric.value) || METRICS[0];
  growthChart.data.labels = dates;
  growthChart.data.datasets = PLANTS.map((plant, index) => {
    const byDate = Object.fromEntries(rows.value[plant.id] || []);
    return {
      label: plant.name,
      data: dates.map((date) => {
        const value = byDate[date]?.[metric.key];
        return typeof value === 'number' ? value : null;
      }),
      borderColor: CHART_COLORS[index],
      backgroundColor: CHART_COLORS[index],
      pointRadius: 3,
      pointHoverRadius: 5,
      borderWidth: 2,
      tension: 0.25,
      spanGaps: true,
    };
  });
  growthChart.options.scales.y.title.text = metric.unit;
  growthChart.options.plugins.tooltip.callbacks.label = (context) =>
    ` ${context.dataset.label}: ${context.parsed.y ?? '—'} ${metric.unit}`;
  growthChart.update('none');
}

function createGrowthChart() {
  if (!growthCanvas.value) return;
  const muted = cssVar('--color-muted');
  const line = cssVar('--color-line');
  const tooltip = cssVar('--color-sidebar');
  growthChart = new Chart(growthCanvas.value, {
    type: 'line',
    data: { labels: [], datasets: [] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: muted, usePointStyle: true, boxWidth: 8 },
        },
        tooltip: {
          backgroundColor: tooltip,
          titleColor: '#fff',
          bodyColor: '#fff',
          callbacks: { label: () => '' },
        },
      },
      scales: {
        x: {
          grid: { color: line, drawTicks: false },
          border: { display: false },
          ticks: { color: muted, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
        },
        y: {
          beginAtZero: true,
          grid: { color: line, drawTicks: false },
          border: { display: false },
          title: { display: true, color: muted, text: 'cm' },
          ticks: { color: muted },
        },
      },
    },
  });
  applyChartData();
}

watch([rows, selectedMetric], applyChartData, { deep: true });
watch(() => state.theme, () => {
  if (!growthChart) return;
  growthChart.options.scales.x.ticks.color = cssVar('--color-muted');
  growthChart.options.scales.y.ticks.color = cssVar('--color-muted');
  growthChart.options.scales.x.grid.color = cssVar('--color-line');
  growthChart.options.scales.y.grid.color = cssVar('--color-line');
  growthChart.options.plugins.legend.labels.color = cssVar('--color-muted');
  growthChart.options.plugins.tooltip.backgroundColor = cssVar('--color-sidebar');
  growthChart.update('none');
});
onMounted(createGrowthChart);
onUnmounted(() => growthChart?.destroy());
</script>

<template>
  <section class="card card-pad">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p class="eyebrow">Pemantauan mingguan</p>
        <h2 class="mt-1 text-[18px] font-bold tracking-[-0.03em] text-ink">
          Tracking pertumbuhan tanaman
        </h2>
        <p class="mt-1 max-w-xl text-[11.5px] text-muted">
          Enam tanaman pada zona ini dicatat terpisah setiap minggu. Foto wajib untuk setiap catatan.
        </p>
      </div>
      <span class="pill pill-on">6 tanaman</span>
    </div>

    <div v-if="!state.isAdmin" class="mt-4 rounded-xl border border-line bg-surface-2 p-3 text-[11px] text-muted">
      Login admin untuk menambahkan catatan pertumbuhan.
    </div>

    <p v-if="loading" class="mt-4 text-[11px] text-muted">Memuat riwayat pertumbuhan…</p>
    <p v-if="error" class="mt-4 rounded-xl border border-danger-line bg-danger-soft p-3 text-[11px] text-danger">
      {{ error }}
    </p>
    <p v-if="notice" class="mt-4 rounded-xl border border-primary-line bg-primary-soft p-3 text-[11px] text-primary-dark">
      {{ notice }}
    </p>

    <div class="mt-4 rounded-2xl border border-line bg-surface-2 p-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-[13px] font-bold text-ink">Grafik pertumbuhan seluruh tanaman</h3>
          <p class="text-[10.5px] text-muted">Perbandingan enam tanaman berdasarkan catatan mingguan.</p>
        </div>
        <select v-model="selectedMetric" class="input w-auto min-w-40">
          <option v-for="metric in METRICS" :key="metric.key" :value="metric.key">
            {{ metric.label }}
          </option>
        </select>
      </div>
      <div class="relative mt-3 h-[280px]">
        <canvas ref="growthCanvas" />
        <div
          v-if="!chartRows().length"
          class="absolute inset-0 grid place-items-center rounded-xl bg-surface-2/70"
        >
          <p class="text-[11px] text-muted">Grafik muncul setelah ada catatan mingguan.</p>
        </div>
      </div>
    </div>

    <div class="mt-4 grid gap-3 lg:grid-cols-2">
      <article
        v-for="plant in PLANTS"
        :key="plant.id"
        class="rounded-2xl border border-line bg-surface-2 p-3"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-[13px] font-bold text-ink">{{ plant.name }}</h3>
          <span class="text-[10px] text-muted">
            {{ rows[plant.id]?.length || 0 }} catatan
          </span>
        </div>

        <div v-if="rows[plant.id]?.length" class="mt-3 space-y-2">
          <div
            v-for="[weekId, row] in rows[plant.id].slice(0, 3)"
            :key="weekId"
            class="flex gap-2 rounded-xl border border-line bg-surface p-2"
          >
            <a
              :href="row.photo_url"
              target="_blank"
              rel="noreferrer"
              class="block h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-surface-2"
            >
              <img
                :src="photoPreview(row)"
                :alt="`Foto ${plant.name} ${row.date}`"
                class="h-full w-full object-cover"
              />
            </a>
            <div class="min-w-0 text-[10.5px] text-muted">
              <p class="font-bold text-ink">{{ row.date }}</p>
              <p>
                Tinggi: {{ row.height_cm ?? '—' }} cm · Diameter:
                {{ row.diameter_stem_mm ?? '—' }} mm · Daun: {{ row.leaf_count ?? '—' }}
              </p>
              <p v-if="row.note" class="mt-1 truncate">{{ row.note }}</p>
            </div>
          </div>
        </div>
        <p v-else class="mt-3 text-[10.5px] text-faint">Belum ada catatan.</p>

        <form v-if="state.isAdmin" class="mt-3 space-y-2 border-t border-line pt-3" @submit.prevent="save(plant)">
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="label" :for="`${plant.id}-date`">Tanggal</label>
              <input :id="`${plant.id}-date`" v-model="forms[plant.id].weekId" class="input" type="date" required />
            </div>
            <div>
              <label class="label" :for="`${plant.id}-photo`">Foto wajib</label>
              <input :id="`${plant.id}-photo`" class="input px-2 py-1.5 text-[10px]" type="file" accept="image/*" required @change="setFile(plant.id, $event)" />
            </div>
          </div>
          <div class="grid grid-cols-3 gap-2">
            <input v-model="forms[plant.id].height" class="input" type="number" min="0" step="0.1" placeholder="Tinggi (cm)" />
            <input v-model="forms[plant.id].diameter" class="input" type="number" min="0" step="0.01" placeholder="Batang (mm)" />
            <input v-model="forms[plant.id].leaves" class="input" type="number" min="0" step="1" placeholder="Jumlah daun" />
          </div>
          <textarea v-model="forms[plant.id].note" class="input min-h-16 resize-y" maxlength="300" placeholder="Catatan kondisi tanaman" />
          <button class="btn btn-primary w-full" type="submit" :disabled="saving === plant.id">
            <Icon name="check" :size="14" />
            {{ saving === plant.id ? 'Mengunggah…' : 'Simpan pertumbuhan' }}
          </button>
        </form>
      </article>
    </div>
  </section>
</template>

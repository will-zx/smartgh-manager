import { computed, reactive } from 'vue';
import {
  ADMIN_EMAIL,
  CMD_TIMEOUT_MS,
  findPhasePreset,
  KC_TARGET_MAX,
  KC_TARGET_MIN,
  RH_IDEAL_MAX,
  RH_IDEAL_MIN,
  TEMP_IDEAL_MAX,
  TEMP_IDEAL_MIN,
  TREND_RANGE,
  VPD_BAND,
  VPD_TARGET_MAX,
  VPD_TARGET_MIN,
  PHASE_PRESETS,
  ZONES,
} from '../config.js';
import {
  ensureSession,
  getSession,
  isAdminSession,
  readAcks,
  readLabels,
  readLogs,
  signIn,
  signOut,
  writeCommand,
  writeLabel,
} from './firebase.js';
import {
  csvCell,
  fmtLogTime,
  humanAge,
  mmss,
} from './format.js';
import { isCommandConfirmed } from './command-confirmation.js';

const THEME_KEY = 'smartgh.theme';
const ACT_NAMES = {
  mist: 'Misting',
  irigasi: 'Irigasi',
  blower: 'Blower',
  blower_in: 'Blower IN',
  blower_out: 'Blower OUT',
};

function initialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // abaikan
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export const state = reactive({
  session: getSession(),
  isAdmin: isAdminSession(),
  currentZone: 0,
  labels: {},
  logs: [],
  lastData: null,
  trendRange: '6j',
  logLimit: TREND_RANGE['6j'].limit,
  logRows: 25,
  logPage: 1,
  logFilter: '',
  online: false,
  loading: false,
  loadError: '',
  now: Date.now(),
  theme: initialTheme(),
  pending: {},
  cmdStatus: '',
  cmdError: '',
  cmdAt: 0,
  loginOpen: false,
  zoneMenuOpen: false,
  refreshSpin: false,
});

function applyTheme() {
  document.documentElement.classList.toggle('dark', state.theme === 'dark');
}

applyTheme();

export function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_KEY, state.theme);
  } catch {
    // abaikan
  }
  applyTheme();
}

export const zoneId = () => ZONES[state.currentZone].id;
export const zoneName = () =>
  state.labels[zoneId()] || ZONES[state.currentZone].name;

const numOrNull = (v) =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const boolOrNull = (v) => {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v > 0;
  return null;
};

function parseOverride(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') {
    if (v > 0) return 'on';
    if (v === 0) return 'off';
    return 'auto';
  }
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (['on', '1', 'true', 'manual', 'force', 'paksa'].includes(s)) return 'on';
    if (['off', '0', 'false', 'forced'].includes(s)) return 'off';
    if (['auto', '-1', 'fuzzy'].includes(s)) return 'auto';
  }
  return null;
}

function overrideState(src, field, running) {
  const parsed = parseOverride(src[field]);
  if (parsed) return parsed;
  if (src.manual_mode !== true) return 'auto';
  const newFirmware =
    'time_synced' in src || 'fase_aktif' in src || 'blower_level' in src;
  if (newFirmware) return 'unknown';
  return running ? 'on' : 'off';
}

const clockTrusted = (row) =>
  !!row && row.ts !== null && row.synced === true;

export function normLog(src, key) {
  const raw = src || {};
  const statusRaw = typeof raw.status_sistem === 'string' ? raw.status_sistem : '';
  const cleanStatus = statusRaw
    .replace(/\s*\b(SOILERR|NOSYNC|IRRIG?OFF)\b/g, '')
    .trim();
  const hasTs = typeof raw.ts === 'number' && raw.ts >= 100000;
  const synced = hasTs && raw.time_synced !== false;
  const level = numOrNull(raw.blower_level);
  const blowerInLevel = numOrNull(raw.blower_in_level) ?? level;
  const blowerOutLevel = numOrNull(raw.blower_out_level) ?? level;
  const etc = numOrNull(raw.etc ?? raw.et0);
  const soil = numOrNull(raw.soil);
  const soil2 = numOrNull(raw.soil2);
  const soil3 = numOrNull(raw.soil3);
  const soilN =
    numOrNull(raw.soil_n) ?? [soil, soil2, soil3].filter((v) => v !== null).length;
  const t1 = numOrNull(raw.t1);
  const t2 = numOrNull(raw.t2);
  const t3 = numOrNull(raw.t3);
  const sensorN =
    numOrNull(raw.sensor_n) ?? [t1, t2, t3].filter((v) => v !== null).length;

  const blowerInOn =
    blowerInLevel !== null
      ? blowerInLevel > 0
      : statusRaw.includes('BlnIN') || statusRaw.includes('BLOWER');
  const blowerOutOn =
    blowerOutLevel !== null
      ? blowerOutLevel > 0
      : statusRaw.includes('BlnOUT') || statusRaw.includes('BLOWER');
  const blowerOn =
    level !== null
      ? level > 0
      : blowerInOn || blowerOutOn;

  const row = {
    _key: key,
    ts: hasTs ? raw.ts : null,
    timeText: fmtLogTime(hasTs ? raw.ts : null),
    synced,
    device: typeof raw.device === 'string' ? raw.device : '',
    temperature: numOrNull(raw.temperature),
    humidity: numOrNull(raw.humidity),
    soil,
    soil2,
    soil3,
    soilOk: numOrNull(raw.soil_ok),
    soilN,
    t1,
    t2,
    t3,
    sensorOk: numOrNull(raw.sensor_ok),
    sensorN,
    vpd: numOrNull(raw.vpd),
    etc,
    tmean: numOrNull(raw.tmean_c),
    tmeanFallback: raw.tmean_fallback === true,
    blowerLevel: level,
    blowerInLevel,
    blowerOutLevel,
    misting: typeof raw.misting === 'boolean' ? raw.misting : statusRaw.includes('MISTING'),
    irigasi: typeof raw.irigasi === 'boolean' ? raw.irigasi : statusRaw.includes('IRIGASI'),
    blower: blowerOn,
    blowerIn: blowerInOn,
    blowerOut: blowerOutOn,
    status: cleanStatus || null,
    statusRaw,
    manual: raw.manual_mode === true,
    fuzzy: {
      mist: boolOrNull(raw.fuzzy_mist),
      irigasi: boolOrNull(raw.fuzzy_irigasi),
      blower: boolOrNull(raw.fuzzy_blower),
      blowerIn: boolOrNull(raw.fuzzy_blower_in) ?? boolOrNull(raw.fuzzy_blower),
      blowerOut: boolOrNull(raw.fuzzy_blower_out) ?? boolOrNull(raw.fuzzy_blower),
    },
    ovLeft: {
      mist: numOrNull(raw.mist_ov_sisa_s),
      irigasi: numOrNull(raw.irig_ov_sisa_s),
      blower: numOrNull(raw.blower_ov_sisa_s),
      blowerIn: numOrNull(raw.blower_in_ov_sisa_s) ?? numOrNull(raw.blower_ov_sisa_s),
      blowerOut: numOrNull(raw.blower_out_ov_sisa_s) ?? numOrNull(raw.blower_ov_sisa_s),
    },
    flags: {
      sensorError: /sensor error/i.test(statusRaw),
      soilErr: statusRaw.includes('SOILERR'),
      nodeErr: statusRaw.includes('NODEERR') || (sensorN > 0 && sensorN < 3),
      noSync: statusRaw.includes('NOSYNC') || !synced,
      irrigOff: /\bIRRIG?OFF\b/.test(statusRaw),
    },
    phase: {
      name: typeof raw.fase === 'string' ? raw.fase : null,
      target: numOrNull(raw.vpd_target),
      active: raw.fase_aktif === true,
      kcActive: numOrNull(raw.kc_aktif),
      duration: numOrNull(raw.fase_durasi_s),
      elapsed: numOrNull(raw.fase_elapsed_s),
      remaining: numOrNull(raw.fase_sisa_s),
    },
    irrigation: {
      doseMl: numOrNull(raw.irigasi_dosis_ml),
      doseMs: numOrNull(raw.irigasi_durasi_ms),
      pumpDurationMs: numOrNull(raw.irigasi_pump_duration_ms),
      budgetMl: numOrNull(raw.irigasi_anggaran_ml),
      usedMl: numOrNull(raw.irigasi_terpakai_ml),
      intervalMin: numOrNull(raw.irigasi_jeda_menit),
      cyclesPerDay: numOrNull(raw.irigasi_siklus_hari),
      maxDosePerCycleMl: numOrNull(raw.irigasi_pagu_siklus_ml),
      phase: typeof raw.irigasi_phase === 'string' ? raw.irigasi_phase : null,
      result: typeof raw.irigasi_result === 'string' ? raw.irigasi_result : null,
      holdReason:
        typeof raw.irigasi_alasan_tahan === 'string'
          ? raw.irigasi_alasan_tahan
          : '',
    },
  };

  const blowerOv = overrideState(raw, 'blower_ov', row.blower);
  row.override = {
    mist: overrideState(raw, 'mist_ov', row.misting),
    irigasi: overrideState(raw, 'irig_ov', row.irigasi),
    blower: blowerOv,
    blowerIn: 'blower_in_ov' in raw ? overrideState(raw, 'blower_in_ov', row.blowerIn) : blowerOv,
    blowerOut: 'blower_out_ov' in raw ? overrideState(raw, 'blower_out_ov', row.blowerOut) : blowerOv,
  };
  return row;
}

let latestAny = null;
let lastDataAt = 0;
let fetchSeq = 0;
let timer = null;
let latestTimer = null;
let clockTimer = null;

export const age = computed(() => {
  const d = state.lastData;
  if (!clockTrusted(d)) return null;
  return Math.max(0, Math.floor(state.now / 1000) - d.ts);
});

export const ageText = computed(() => humanAge(age.value));

export const isStale = computed(() => age.value !== null && age.value > 420);

export const soilHealth = computed(() => {
  const d = state.lastData;
  if (!d) return null;
  if (d.soilN === 3) return { text: '3/3 probe', tone: 'ok' };
  if (d.soilN >= 1) return { text: `${d.soilN}/3 probe`, tone: 'warn' };
  return { text: 'probe tidak terdeteksi', tone: 'danger' };
});

export const tempHealth = computed(() => {
  const d = state.lastData;
  if (!d) return null;
  if (d.sensorN === 3) return { text: '3/3 node', tone: 'ok' };
  if (d.sensorN >= 1) return { text: `${d.sensorN}/3 node`, tone: 'warn' };
  return { text: 'node suhu tidak terdeteksi', tone: 'danger' };
});

// Kata kondisi pada kartu metrik: di bawah ideal, di dalam pita, atau di atas.
function bandHint(value, min, max, lowText, highText) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { hint: null, hintTone: null };
  }
  if (value < min) return { hint: lowText, hintTone: 'warn' };
  if (value > max) return { hint: highText, hintTone: 'warn' };
  return { hint: 'Optimal', hintTone: 'ok' };
}

export const metrics = computed(() => {
  const d = state.lastData;
  const target = d?.phase?.target ?? null;
  const vpdMin = target != null ? target - VPD_BAND : null;
  const vpdMax = target != null ? target + VPD_BAND : null;

  const tempBand = bandHint(d?.temperature, TEMP_IDEAL_MIN, TEMP_IDEAL_MAX, 'Terlalu dingin', 'Terlalu panas');
  const tempProbe = tempHealth.value;
  const tempDegraded = tempProbe && tempProbe.tone !== 'ok';

  return [
    {
      key: 'temp',
      label: 'Suhu udara',
      value: d?.temperature,
      digits: 1,
      unit: '°C',
      sub: tempProbe ? `Rata-rata · ${tempProbe.text}` : 'Rata-rata node',
      hint: tempDegraded ? tempProbe.text : tempBand.hint,
      hintTone: tempDegraded ? tempProbe.tone : tempBand.hintTone,
      gauge: { min: 0, max: 50 },
    },
    {
      key: 'hum',
      label: 'Kelembapan',
      value: d?.humidity,
      digits: 1,
      unit: '%',
      ...bandHint(d?.humidity, RH_IDEAL_MIN, RH_IDEAL_MAX, 'Terlalu kering', 'Terlalu lembap'),
      gauge: { min: 0, max: 100 },
    },
    {
      key: 'vpd',
      label: 'VPD',
      value: d?.vpd,
      digits: 2,
      unit: 'kPa',
      sub:
        target != null ? `Target ${target.toFixed(2)} kPa` : 'Defisit tekanan uap',
      ...(target != null
        ? bandHint(d?.vpd, vpdMin, vpdMax, 'Lembap', 'Kering')
        : { hint: null, hintTone: null }),
      gauge: { min: VPD_TARGET_MIN, max: VPD_TARGET_MAX, target },
    },
    {
      key: 'soil',
      label: 'Tanah',
      value: d?.soil,
      digits: 0,
      unit: '%',
      sub: 'Rata-rata probe',
      hint: soilHealth.value?.text || null,
      hintTone: soilHealth.value?.tone,
      gauge: { min: 0, max: 100 },
    },
    {
      key: 'etc',
      label: 'ETc',
      value: d?.etc,
      digits: 2,
      unit: 'mm/hari',
      sub: d?.tmeanFallback
        ? 'Perhitungan Blaney-Criddle (Tmean sementara)'
        : 'Perhitungan Blaney-Criddle (cabai)',
    },
  ];
});

// Anggaran irigasi harian: dipisah dari `metrics` karena tampil sebagai satu
// kartu ringkasan, bukan kartu membaca satu nilai.
export const water = computed(() => {
  const ig = state.lastData?.irrigation;
  if (!ig) return null;
  if (ig.budgetMl === null && ig.usedMl === null && ig.doseMl === null) return null;
  const remainingMl =
    ig.budgetMl !== null && ig.usedMl !== null ? ig.budgetMl - ig.usedMl : null;
  return {
    budgetMl: ig.budgetMl,
    usedMl: ig.usedMl,
    doseMl: ig.doseMl,
    remainingMl,
    cyclesPerDay: ig.cyclesPerDay,
    maxDosePerCycleMl: ig.maxDosePerCycleMl,
    intervalMin: ig.intervalMin,
  };
});

const FLAT_FIELDS = ['temperature', 'humidity', 'vpd', 'etc', 'soil'];

export const trendData = computed(() => {
  const bucket = TREND_RANGE[state.trendRange].bucket;
  const groups = new Map();
  for (const row of state.logs) {
    if (!clockTrusted(row)) continue;
    const slot = Math.floor(row.ts / bucket);
    if (!groups.has(slot)) groups.set(slot, []);
    groups.get(slot).push(row);
  }
  const out = [];
  for (const [slot, rows] of groups) {
    const point = { ts: slot * bucket };
    for (const field of FLAT_FIELDS) {
      let sum = 0;
      let n = 0;
      for (const r of rows) {
        const v = r[field];
        if (typeof v === 'number' && Number.isFinite(v)) {
          sum += v;
          n += 1;
        }
      }
      point[field] = n ? sum / n : null;
    }
    out.push(point);
  }
  return out;
});

export const matchedLogs = computed(() => {
  const filter = state.logFilter.trim().toLowerCase();
  const rows = [...state.logs];
  rows.sort((a, b) => {
    const at = a.ts ?? -Infinity;
    const bt = b.ts ?? -Infinity;
    return bt - at;
  });
  if (!filter) return rows;
  return rows.filter((row) =>
    `${row.timeText} ${row.statusRaw} ${row.phase.name || ''}`
      .toLowerCase()
      .includes(filter),
  );
});

export const logPageCount = computed(() =>
  Math.max(1, Math.ceil(matchedLogs.value.length / state.logRows)),
);

export const safeLogPage = computed(() =>
  Math.min(Math.max(1, state.logPage), logPageCount.value),
);

export const pagedLogs = computed(() => {
  const start = (safeLogPage.value - 1) * state.logRows;
  return matchedLogs.value.slice(start, start + state.logRows);
});

export const actuators = computed(() => {
  const d = state.lastData;
  if (!d) {
    return {
      mist: false,
      irigasi: false,
      blower: false,
      blowerIn: false,
      blowerOut: false,
      level: null,
      blowerInLevel: null,
      blowerOutLevel: null,
      fuzzy: { mist: null, irigasi: null, blower: null, blowerIn: null, blowerOut: null },
      flags: null,
    };
  }
  return {
    mist: d.misting,
    irigasi: d.irigasi,
    blower: d.blower,
    blowerIn: d.blowerIn,
    blowerOut: d.blowerOut,
    level: d.blowerLevel,
    blowerInLevel: d.blowerInLevel,
    blowerOutLevel: d.blowerOutLevel,
    fuzzy: d.fuzzy,
    flags: d.flags,
  };
});

export const actuatorModes = computed(() => {
  if (!state.lastData) {
    return { mist: 'auto', irigasi: 'auto', blower: 'auto', blowerIn: 'auto', blowerOut: 'auto' };
  }
  const modes = { ...state.lastData.override };
  const ig = state.lastData.irrigation;
  if (modes.irigasi === 'on' && ig?.holdReason && !state.lastData.irigasi) {
    modes.irigasi = 'auto';
  }
  return modes;
});

export const overrideSeconds = computed(() => {
  void state.now;
  const out = { mist: 0, irigasi: 0, blower: 0, blowerIn: 0, blowerOut: 0 };
  const d = state.lastData;
  if (!d) return out;
  const since = Math.max(0, Math.floor((Date.now() - lastDataAt) / 1000));
  for (const key of Object.keys(out)) {
    const left = d.ovLeft[key];
    out[key] = left === null ? 0 : Math.max(0, Math.floor(left) - since);
  }
  return out;
});

export const overrideChip = (key) => {
  const mode = actuatorModes.value[key];
  const seconds = overrideSeconds.value[key];
  if ((mode === 'on' || mode === 'off') && seconds > 0) {
    return `${mode === 'on' ? 'ON' : 'OFF'} ${mmss(seconds)}`;
  }
  return null;
};

async function fetchDataLogs() {
  const seq = ++fetchSeq;
  const zone = zoneId();
  const limit = state.logLimit;
  state.loading = true;
  try {
    const data = await readLogs(zone, limit);
    if (!data) throw new Error('belum ada data');
    if (seq !== fetchSeq || zone !== zoneId() || limit !== state.logLimit) return;

    const rows = Object.entries(data).map(([key, value]) => normLog(value, key));
    latestAny = rows[rows.length - 1] || null;
    rows.sort((a, b) => {
      const at = a.ts ?? -Infinity;
      const bt = b.ts ?? -Infinity;
      return at - bt;
    });

    state.logs = rows;
    const trusted = rows.filter(clockTrusted);
    state.lastData = trusted.length ? trusted[trusted.length - 1] : latestAny;
    if (!state.lastData) throw new Error('belum ada data');
    lastDataAt = Date.now();
    state.online = true;
    state.loadError = '';
    state.now = Date.now();
    checkPending();
  } catch (err) {
    if (seq !== fetchSeq) return;
    console.error('Gagal memuat data:', err.message);
    state.online = false;
    state.loadError = err.message;
  } finally {
    if (seq === fetchSeq) state.loading = false;
  }
}

async function pollLatestForConfirmation() {
  try {
    const data = await readLogs(zoneId(), 1);
    if (!data) return;
    const entries = Object.entries(data);
    if (!entries.length) return;
    const [key, value] = entries[entries.length - 1];
    const row = normLog(value, key);
    latestAny = row;
    if (
      clockTrusted(row) &&
      (!state.lastData || (row.ts ?? 0) >= (state.lastData.ts ?? 0))
    ) {
      state.lastData = row;
      lastDataAt = Date.now();
      if (!state.logs.some((item) => item._key === key)) {
        state.logs = [...state.logs, row]
          .sort((a, b) => (a.ts ?? -Infinity) - (b.ts ?? -Infinity))
          .slice(-state.logLimit);
      }
    }
    checkPending();
  } catch {
    // Diamkan: fetch jendela penuh yang melaporkan status koneksi.
  }
}

async function pollAcks() {
  const slots = Object.entries(state.pending);
  if (!slots.length) return;
  try {
    const data = await readAcks(zoneId());
    if (!data) return;
    for (const [key, pending] of slots) {
      if (!pending.commandId) continue;
      const ack = data[pending.commandId];
      if (!ack || typeof ack.ok !== 'boolean') continue;
      if (ack.ok) {
        state.cmdStatus = `Status ${cmdLabel(pending)} terkonfirmasi dari perangkat.`;
        state.cmdError = '';
      } else {
        const detail = typeof ack.detail === 'string' && ack.detail
          ? `: ${ack.detail}`
          : '';
        state.cmdError = `Perangkat menolak ${cmdLabel(pending)}${detail}.`;
        state.cmdStatus = '';
      }
      state.cmdAt = Date.now();
      delete state.pending[key];
    }
  } catch {
    // Diamkan: telemetri tetap jadi jalur konfirmasi cadangan.
  }
}

async function pollConfirmation() {
  await pollLatestForConfirmation();
  await pollAcks();
  checkPending();
}

function cmdLabel(cmd) {
  if (cmd.action === 'auto') return 'Kembali ke Auto';
  if (cmd.action === 'set_blower_duty') return `Duty blower ${Math.round(Number(cmd.value))}%`;
  if (cmd.action === 'set_blower_in_duty') return `Duty blower IN ${Math.round(Number(cmd.value))}%`;
  if (cmd.action === 'set_blower_out_duty') return `Duty blower OUT ${Math.round(Number(cmd.value))}%`;
  if (cmd.action === 'set_vpd') return 'Target VPD';
  if (cmd.action === 'set_fase') return cmd.value ? 'Nama fase' : 'Nonaktifkan setpoint';
  if (cmd.action === 'set_durasi') return 'Durasi fase';
  if (cmd.action === 'set_kc') return 'Kc fase';
  if (cmd.action === 'fase_reset') return 'Reset penghitung fase';
  return ACT_NAMES[cmd.action] || cmd.action;
}

function checkPending() {
  const slots = Object.entries(state.pending);
  if (!slots.length) return;
  const row = latestAny ?? state.lastData;
  for (const [key, pending] of slots) {
    if (isCommandConfirmed(pending, row)) {
      state.cmdStatus = `Status ${cmdLabel(pending)} terkonfirmasi dari telemetri terbaru.`;
      state.cmdError = '';
      state.cmdAt = Date.now();
      delete state.pending[key];
    } else if (Date.now() > pending.deadline) {
      const id = pending.commandId ? ` (ID ${pending.commandId})` : '';
      state.cmdError =
        `Status ${cmdLabel(pending)}${id} belum terkonfirmasi dari ACK/telemetri ` +
        `dalam ${Math.round(CMD_TIMEOUT_MS / 1000)} detik. Perintah mungkin sudah diterapkan; ` +
        'periksa log serial dan data RTDB sebelum mengirim ulang.';
      state.cmdStatus = '';
      state.cmdAt = Date.now();
      delete state.pending[key];
    }
  }
}

const pendingKey = (action) => action;

export async function sendCommand(action, value, extra = {}) {
  const silent = extra.silent === true;
  if (!state.session) {
    state.cmdStatus = 'Masuk sebagai tamu — login admin untuk mengirim perintah.';
    state.cmdAt = Date.now();
    return false;
  }
  if (!state.isAdmin) {
    state.cmdStatus = 'Hanya admin yang boleh mengirim perintah.';
    state.cmdAt = Date.now();
    return false;
  }
  checkPending();
  const key = pendingKey(action);
  if (state.pending[key]) {
    state.cmdStatus = `Tunggu perintah ${cmdLabel(state.pending[key])} selesai dulu.`;
    state.cmdError = '';
    state.cmdAt = Date.now();
    return false;
  }

  const body = { action, value };
  if (extra.unit) body.unit = extra.unit;
  if (extra.mode) body.mode = extra.mode;

  if (!silent) {
    state.cmdStatus = `Mengirim ${cmdLabel({ action, value })}…`;
    state.cmdError = '';
    state.cmdAt = Date.now();
  }
  try {
    const baseline = latestAny ?? state.lastData;
    const response = await writeCommand(zoneId(), body);
    state.pending[key] = {
      action,
      value,
      mode: extra.mode ?? null,
      seconds: extra.seconds ?? null,
      expectedKc: extra.expectedKc ?? null,
      commandId: response?.name ?? null,
      baselineLogKey: baseline?._key ?? null,
      baselineLogTs: baseline?.ts ?? null,
      sentAt: Date.now(),
      deadline: Date.now() + CMD_TIMEOUT_MS,
    };
    if (!silent) {
      state.cmdStatus = `Perintah ${cmdLabel({ action, value })} terkirim — menunggu konfirmasi perangkat…`;
      state.cmdAt = Date.now();
    }
    setTimeout(pollConfirmation, 1_500);
    setTimeout(checkPending, CMD_TIMEOUT_MS + 1_000);
    return true;
  } catch (e) {
    console.error('Gagal kirim perintah:', e.message);
    if (/sesi login berakhir/i.test(e.message)) {
      state.session = null;
      state.isAdmin = false;
    }
    state.cmdStatus = '';
    state.cmdError = `Gagal mengirim perintah: ${e.message}`;
    state.cmdAt = Date.now();
    return false;
  }
}

export function onSwitch(action, mode) {
  sendCommand(action, mode === 'on', { mode });
}

export function setBlowerDuty(value, target = 'blower') {
  const actionMap = {
    blower: 'set_blower_duty',
    blower_in: 'set_blower_in_duty',
    blower_out: 'set_blower_out_duty',
  };
  const labelMap = {
    blower: 'Duty blower',
    blower_in: 'Duty blower IN',
    blower_out: 'Duty blower OUT',
  };
  const action = actionMap[target] || 'set_blower_duty';
  const label = labelMap[target] || 'Duty blower';
  if (value === '' || value === null || value === undefined) {
    state.cmdError = `${label} wajib diisi (20-100%).`;
    state.cmdAt = Date.now();
    return;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 20 || n > 100) {
    state.cmdError = `${label} harus angka 20-100%.`;
    state.cmdAt = Date.now();
    return;
  }
  sendCommand(action, Math.round(n));
}

export function setBlowerInDuty(value) {
  setBlowerDuty(value, 'blower_in');
}

export function setBlowerOutDuty(value) {
  setBlowerDuty(value, 'blower_out');
}

export function releaseAll() {
  sendCommand('auto', true);
}

export function setVpdTarget(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < VPD_TARGET_MIN || n > VPD_TARGET_MAX) {
    state.cmdError = `Target VPD harus antara ${VPD_TARGET_MIN} dan ${VPD_TARGET_MAX} kPa.`;
    state.cmdAt = Date.now();
    return;
  }
  sendCommand('set_vpd', n);
}

export function setPhaseName(name) {
  sendCommand('set_fase', String(name || '').trim());
}

export function setPhaseDuration(value, unit) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) {
    state.cmdError = 'Durasi harus angka >= 0.';
    state.cmdAt = Date.now();
    return;
  }
  const mult = { detik: 1, menit: 60, jam: 3600, hari: 86400 }[unit] || 1;
  const seconds = Math.round(n * mult);
  if (seconds > 31536000) {
    state.cmdError = 'Durasi maksimum 1 tahun.';
    state.cmdAt = Date.now();
    return;
  }
  sendCommand('set_durasi', n, { unit, seconds });
}

export async function setPhaseSetpoints({ preset: presetName, vpd, name, kc, duration, unit }) {
  const p = state.lastData?.phase;
  if (!p) {
    state.cmdError = 'Data fase belum tersedia — tunggu pembacaan perangkat.';
    state.cmdAt = Date.now();
    return false;
  }

  const preset = presetName
    ? PHASE_PRESETS.find((item) => item.name === presetName)
    : null;
  if (presetName && !preset) {
    state.cmdError = 'Preset fase tidak dikenal.';
    state.cmdAt = Date.now();
    return false;
  }

  const jobs = [];
  let customKc = null;
  let targetVpd;
  if (preset) {
    jobs.push({
      action: 'set_fase',
      value: preset.name,
      extra: { expectedKc: preset.kc },
    });
    targetVpd = preset.vpd;
  } else {
    const nm = String(name ?? '').trim();
    if (!nm) {
      state.cmdError = 'Nama fase kustom wajib diisi.';
      state.cmdAt = Date.now();
      return false;
    }
    if (nm.length > 23) {
      state.cmdError = 'Nama fase maksimal 23 karakter.';
      state.cmdAt = Date.now();
      return false;
    }
    if (findPhasePreset(nm)) {
      state.cmdError =
        'Nama fase ini dikenali firmware sebagai preset. Pilih preset atau gunakan nama lain.';
      state.cmdAt = Date.now();
      return false;
    }

    const vpdText = String(vpd ?? '').trim();
    if (vpdText === '') {
      state.cmdError = 'Target VPD wajib diisi untuk fase kustom.';
      state.cmdAt = Date.now();
      return false;
    }
    targetVpd = Number(vpdText);
    if (
      !Number.isFinite(targetVpd) ||
      targetVpd < VPD_TARGET_MIN ||
      targetVpd > VPD_TARGET_MAX
    ) {
      state.cmdError = `Target VPD harus antara ${VPD_TARGET_MIN} dan ${VPD_TARGET_MAX} kPa.`;
      state.cmdAt = Date.now();
      return false;
    }

    const kcText = String(kc ?? '').trim();
    if (kcText === '') {
      state.cmdError = 'Kc wajib diisi untuk fase kustom.';
      state.cmdAt = Date.now();
      return false;
    }
    const kcValue = Number(kcText);
    if (
      !Number.isFinite(kcValue) ||
      kcValue < KC_TARGET_MIN ||
      kcValue > KC_TARGET_MAX
    ) {
      state.cmdError = `Kc harus antara ${KC_TARGET_MIN} dan ${KC_TARGET_MAX}.`;
      state.cmdAt = Date.now();
      return false;
    }

    jobs.push({ action: 'set_fase', value: nm });
    customKc = kcValue;
  }

  jobs.push({ action: 'set_vpd', value: targetVpd });

  const durText = String(duration ?? '').trim();
  if (durText !== '') {
    const n = Number(durText);
    if (!Number.isFinite(n) || n < 0) {
      state.cmdError = 'Durasi harus angka >= 0.';
      state.cmdAt = Date.now();
      return false;
    }
    const mult = { detik: 1, menit: 60, jam: 3600, hari: 86400 }[unit] || 1;
    const seconds = Math.round(n * mult);
    if (seconds > 31536000) {
      state.cmdError = 'Durasi maksimum 1 tahun.';
      state.cmdAt = Date.now();
      return false;
    }
    jobs.push({ action: 'set_durasi', value: n, extra: { unit, seconds } });
  }

  if (!preset) jobs.push({ action: 'set_kc', value: customKc });

  const busy = jobs.find((job) => state.pending[job.action]);
  if (busy) {
    state.cmdStatus = `Tunggu perintah ${cmdLabel(state.pending[busy.action])} selesai dulu.`;
    state.cmdError = '';
    state.cmdAt = Date.now();
    return false;
  }

  const results = await Promise.all(
    jobs.map((job) =>
      sendCommand(job.action, job.value, { ...job.extra, silent: true }),
    ),
  );
  if (results.every(Boolean)) {
    state.cmdError = '';
    state.cmdStatus = `Mengirim ${jobs.length} setpoint — menunggu konfirmasi perangkat…`;
    state.cmdAt = Date.now();
    return true;
  }
  return false;
}

export function resetPhaseCounter() {
  sendCommand('fase_reset', true);
}

export function exportCsv() {
  if (!state.isAdmin) {
    state.cmdStatus = '';
    state.cmdError = 'Hanya admin yang boleh mengekspor log.';
    state.cmdAt = Date.now();
    return;
  }
  const rows = [...state.logs].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0));
  if (!rows.length) {
    state.cmdStatus = 'Belum ada data untuk diekspor.';
    state.cmdAt = Date.now();
    return;
  }
  const head = [
    'waktu',
    'suhu_C',
    'kelembapan_pct',
    'tanah_pct',
    'vpd_kPa',
    'etc_mm_hari',
    'blower_in_pct',
    'blower_out_pct',
    'irigasi_siklus_hari',
    'irigasi_pagu_siklus_ml',
    'status',
    'manual_mode',
    'fase',
    'vpd_target_kPa',
    'fase_aktif',
    'durasi_s',
    'elapsed_s',
    'sisa_s',
    'device',
  ];
  const body = rows.map((row) =>
    [
      row.ts ? new Date(row.ts * 1000).toISOString() : '',
      row.temperature,
      row.humidity,
      row.soil,
      row.vpd,
      row.etc,
      row.blowerInLevel != null ? Math.round(row.blowerInLevel * 100) : '',
      row.blowerOutLevel != null ? Math.round(row.blowerOutLevel * 100) : '',
      row.irrigation?.cyclesPerDay ?? '',
      row.irrigation?.maxDosePerCycleMl ?? '',
      row.statusRaw,
      row.manual ? 'YA' : 'TIDAK',
      row.phase.name,
      row.phase.target,
      row.phase.active ? 'YA' : 'TIDAK',
      row.phase.duration,
      row.phase.elapsed,
      row.phase.remaining,
      row.device,
    ]
      .map(csvCell)
      .join(','),
  );
  const blob = new Blob(
    [`\ufeff${[head.join(',')].concat(body).join('\n')}`],
    { type: 'text/csv;charset=utf-8' },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `smartgh_${zoneId()}_${new Date()
    .toISOString()
    .slice(0, 19)
    .replace(/[:T]/g, '-')}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  state.cmdStatus = `${rows.length} baris diekspor ke CSV.`;
  state.cmdAt = Date.now();
}

export function setTrendRange(range) {
  if (!TREND_RANGE[range] || range === state.trendRange) return;
  state.trendRange = range;
  state.logLimit = TREND_RANGE[range].limit;
  state.logs = [];
  fetchDataLogs();
  startTimer();
}

export function setLogRows(rows) {
  state.logRows = Number(rows) || 25;
  state.logPage = 1;
}

export function setLogFilter(value) {
  state.logFilter = value;
  state.logPage = 1;
}

export function setLogPage(page) {
  state.logPage = Math.min(Math.max(1, page), logPageCount.value);
}

export function switchZone(index) {
  if (index === state.currentZone) return;
  state.currentZone = index;
  state.lastData = null;
  state.logs = [];
  state.logFilter = '';
  state.logPage = 1;
  state.online = false;
  state.pending = {};
  state.cmdStatus = '';
  state.cmdError = '';
  state.zoneMenuOpen = false;
  latestAny = null;
  lastDataAt = 0;
  fetchDataLogs();
}

export async function saveZoneLabel(index, value) {
  if (!state.isAdmin) throw new Error('Hanya admin yang boleh mengganti label.');
  const zone = ZONES[index];
  if (!zone) throw new Error('Zona tidak dikenal.');
  const label = String(value ?? '').trim().slice(0, 40);
  await writeLabel(zone.id, label || null);
  if (label) state.labels[zone.id] = label;
  else delete state.labels[zone.id];
  return label;
}

export async function refresh() {
  state.refreshSpin = true;
  const started = Date.now();
  try {
    const labelsPromise = readLabels().catch((e) => {
      console.warn('Label tidak terbaca:', e.message);
      return null;
    });
    const [, labels] = await Promise.all([fetchDataLogs(), labelsPromise]);
    if (labels) state.labels = labels;
  } finally {
    setTimeout(() => {
      state.refreshSpin = false;
    }, Math.max(0, 600 - (Date.now() - started)));
  }
}

export async function login(email, password) {
  const session = await signIn(email, password);
  state.session = session;
  state.isAdmin = isAdminSession(session);
  state.loginOpen = false;
  state.cmdError = '';
  state.cmdStatus = state.isAdmin
    ? 'Login admin berhasil. Kontrol aktuator dan setpoint aktif.'
    : 'Login berhasil, tetapi akun ini bukan admin — hanya bisa melihat data.';
  state.cmdAt = Date.now();
}

export function logout() {
  signOut();
  state.session = null;
  state.isAdmin = false;
}

export async function init() {
  applyTheme();
  const session = await ensureSession().catch(() => null);
  state.session = session;
  state.isAdmin = isAdminSession(session);
  try {
    state.labels = (await readLabels()) || {};
  } catch (e) {
    console.warn('Label tidak terbaca:', e.message);
  }
  await fetchDataLogs();
  startTimer();
  startLatestTimer();
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      state.now = Date.now();
    }, 1000);
  }
  document.addEventListener('visibilitychange', onVisibility);
}

function startTimer() {
  if (timer) clearInterval(timer);
  timer = setInterval(fetchDataLogs, TREND_RANGE[state.trendRange].pollMs);
}

function startLatestTimer() {
  if (latestTimer) clearInterval(latestTimer);
  latestTimer = setInterval(pollConfirmation, 5_000);
}

function onVisibility() {
  if (document.visibilityState === 'hidden') {
    clearInterval(timer);
    timer = null;
    clearInterval(latestTimer);
    latestTimer = null;
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = null;
  } else {
    state.now = Date.now();
    fetchDataLogs();
    startTimer();
    startLatestTimer();
    if (!clockTimer) {
      clockTimer = setInterval(() => {
        state.now = Date.now();
      }, 1000);
    }
  }
}

export function dispose() {
  clearInterval(timer);
  clearInterval(latestTimer);
  clearInterval(clockTimer);
  timer = null;
  latestTimer = null;
  clockTimer = null;
  document.removeEventListener('visibilitychange', onVisibility);
}

export { ADMIN_EMAIL, ACT_NAMES, VPD_TARGET_MIN, VPD_TARGET_MAX };

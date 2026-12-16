import test from 'node:test';
import assert from 'node:assert/strict';
import { findPhasePreset, PHASE_PRESETS } from '../config.js';
import { isCommandConfirmed } from './command-confirmation.js';

const baseRow = {
  _key: '-Oexample-new',
  ts: 1_700_000_020,
  override: { mist: 'off', irigasi: 'auto', blower: 'auto' },
  phase: {
    target: 1.2,
    name: 'Vegetatif',
    active: true,
    kcActive: 0.7,
    duration: 86_400,
    elapsed: 10,
  },
  misting: false,
  irigasi: false,
  blower: false,
  manual: true,
};

test('does not confirm from the same telemetry record present before enqueue', () => {
  const command = {
    action: 'mist',
    value: false,
    mode: 'off',
    baselineLogKey: baseRow._key,
    baselineLogTs: baseRow.ts,
  };

  assert.equal(isCommandConfirmed(command, baseRow), false);
});

test('confirms the requested state from a newer telemetry record', () => {
  const command = {
    action: 'mist',
    value: false,
    mode: 'off',
    baselineLogKey: '-Oexample-old',
    baselineLogTs: baseRow.ts - 20,
  };

  assert.equal(isCommandConfirmed(command, baseRow), true);
});

test('does not confirm when telemetry state does not match the command', () => {
  const command = {
    action: 'set_vpd',
    value: 1.5,
    baselineLogKey: '-Oexample-old',
    baselineLogTs: baseRow.ts - 20,
  };

  assert.equal(isCommandConfirmed(command, baseRow), false);
});

test('confirms setpoint only from telemetry newer than the baseline', () => {
  const command = {
    action: 'set_vpd',
    value: 1.2,
    baselineLogKey: '-Oexample-old',
    baselineLogTs: baseRow.ts - 20,
  };

  assert.equal(isCommandConfirmed(command, baseRow), true);
});

test('preset aliases match firmware Kc selection', () => {
  assert.deepEqual(
    PHASE_PRESETS.map(({ name, vpd, kc }) => [name, vpd, kc]),
    [
      ['Semai', 0.6, 0.35],
      ['Vegetatif', 1.13, 0.7],
      ['Generatif', 1.35, 1.05],
      ['Panen', 1.5, 0.9],
    ],
  );
  assert.equal(findPhasePreset('Awal').name, 'Semai');
  assert.equal(findPhasePreset('Pembesaran buah').name, 'Generatif');
  assert.equal(findPhasePreset('Fase khusus'), null);
});

test('confirms preset phase only when telemetry reports its default Kc', () => {
  const command = {
    action: 'set_fase',
    value: 'Semai',
    expectedKc: 0.35,
    baselineLogKey: '-Oexample-old',
    baselineLogTs: baseRow.ts - 20,
  };
  const row = {
    ...baseRow,
    phase: { ...baseRow.phase, name: 'Semai', kcActive: 0.35 },
  };

  assert.equal(isCommandConfirmed(command, row), true);
  assert.equal(
    isCommandConfirmed(command, {
      ...row,
      phase: { ...row.phase, kcActive: 0.7 },
    }),
    false,
  );
});

test('confirms custom Kc from telemetry', () => {
  const command = {
    action: 'set_kc',
    value: 1.25,
    baselineLogKey: '-Oexample-old',
    baselineLogTs: baseRow.ts - 20,
  };

  assert.equal(
    isCommandConfirmed(command, {
      ...baseRow,
      phase: { ...baseRow.phase, kcActive: 1.25 },
    }),
    true,
  );
});

test('confirms blower duty from the executed level', () => {
  const command = {
    action: 'set_blower_duty',
    value: 55,
    baselineLogKey: '-Oexample-old',
    baselineLogTs: baseRow.ts - 20,
  };
  const row = {
    ...baseRow,
    override: { ...baseRow.override, blower: 'on' },
    blower: true,
    blowerLevel: 0.55,
  };

  assert.equal(isCommandConfirmed(command, row), true);
  assert.equal(isCommandConfirmed(command, { ...row, blowerLevel: 0.4 }), false);
});

test('confirms independent blower_in and blower_out duty commands', () => {
  const row = {
    ...baseRow,
    override: {
      ...baseRow.override,
      blowerIn: 'on',
      blowerOut: 'off',
    },
    blowerIn: true,
    blowerOut: false,
    blowerInLevel: 0.8,
    blowerOutLevel: 0,
  };

  assert.equal(
    isCommandConfirmed(
      {
        action: 'set_blower_in_duty',
        value: 80,
        baselineLogKey: '-Oexample-old',
        baselineLogTs: baseRow.ts - 20,
      },
      row,
    ),
    true,
  );
  assert.equal(
    isCommandConfirmed(
      {
        action: 'set_blower_out_duty',
        value: 0,
        baselineLogKey: '-Oexample-old',
        baselineLogTs: baseRow.ts - 20,
      },
      row,
    ),
    true,
  );
  assert.equal(
    isCommandConfirmed(
      {
        action: 'blower_in',
        value: false,
        mode: 'auto',
        baselineLogKey: '-Oexample-old',
        baselineLogTs: baseRow.ts - 20,
      },
      { ...row, override: { ...row.override, blowerIn: 'auto' } },
    ),
    true,
  );
  assert.equal(
    isCommandConfirmed(
      {
        action: 'auto',
        value: true,
        baselineLogKey: '-Oexample-old',
        baselineLogTs: baseRow.ts - 20,
      },
      {
        ...row,
        override: {
          mist: 'auto',
          irigasi: 'auto',
          blower: 'auto',
          blowerIn: 'auto',
          blowerOut: 'auto',
        },
      },
    ),
    true,
  );
});

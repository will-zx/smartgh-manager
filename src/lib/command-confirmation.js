const BLOWER_CONF_TARGETS = {
  blower: { ovKey: 'blower', levelKey: 'blowerLevel', rowKey: 'blower' },
  blower_in: { ovKey: 'blowerIn', levelKey: 'blowerInLevel', rowKey: 'blowerIn' },
  blower_out: { ovKey: 'blowerOut', levelKey: 'blowerOutLevel', rowKey: 'blowerOut' },
  set_blower_duty: { ovKey: 'blower', levelKey: 'blowerLevel' },
  set_blower_in_duty: { ovKey: 'blowerIn', levelKey: 'blowerInLevel' },
  set_blower_out_duty: { ovKey: 'blowerOut', levelKey: 'blowerOutLevel' },
};

export function isCommandConfirmed(cmd, row) {
  if (!row) return false;
  if (cmd.baselineLogKey && row._key === cmd.baselineLogKey) return false;
  if (
    typeof cmd.baselineLogTs === 'number' &&
    typeof row.ts === 'number' &&
    row.ts < cmd.baselineLogTs
  ) {
    return false;
  }

  switch (cmd.action) {
    case 'auto': {
      const blowerAuto =
        'blowerIn' in row.override && 'blowerOut' in row.override
          ? row.override.blowerIn === 'auto' && row.override.blowerOut === 'auto'
          : row.override.blower === 'auto';
      return row.override.mist === 'auto' && row.override.irigasi === 'auto' && blowerAuto;
    }
    case 'mist':
    case 'irigasi':
    case 'blower':
    case 'blower_in':
    case 'blower_out': {
      const mode = cmd.mode || (cmd.value ? 'on' : 'off');
      const target = BLOWER_CONF_TARGETS[cmd.action];
      const ovKey = target ? target.ovKey : cmd.action;
      const rowKey = target ? target.rowKey : cmd.action;
      const current = row.override?.[ovKey];
      if (current === 'on' || current === 'off' || current === 'auto') {
        return current === mode;
      }
      return cmd.value ? row[rowKey] === true : row.manual === false;
    }
    case 'set_blower_duty':
    case 'set_blower_in_duty':
    case 'set_blower_out_duty': {
      const pct = Number(cmd.value);
      if (!Number.isFinite(pct)) return false;
      const { ovKey, levelKey } = BLOWER_CONF_TARGETS[cmd.action];
      const currentOv = row.override?.[ovKey];
      const level = row[levelKey];
      return currentOv === (pct === 0 ? 'off' : 'on')
        && typeof level === 'number'
        && Math.abs(level - pct / 100) < 0.02;
    }
    case 'set_vpd':
      return row.phase.target !== null && Math.abs(row.phase.target - cmd.value) < 0.01;
    case 'set_fase': {
      const nameMatches = cmd.value
        ? row.phase.name === cmd.value
        : row.phase.active === false;
      return nameMatches &&
        (typeof cmd.expectedKc !== 'number' ||
          (typeof row.phase.kcActive === 'number' &&
            Math.abs(row.phase.kcActive - cmd.expectedKc) < 0.01));
    }
    case 'set_durasi':
      return row.phase.duration !== null && row.phase.duration === cmd.seconds;
    case 'set_kc':
      return typeof row.phase.kcActive === 'number'
        && Math.abs(row.phase.kcActive - Number(cmd.value)) < 0.01;
    case 'fase_reset':
      return row.phase.elapsed !== null && row.phase.elapsed <= 5;
    default:
      return false;
  }
}

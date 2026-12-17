const MODES = ['AUTO', 'MANUAL', 'OFF'];
const EVENTS = ['periodic', 'mode change', 'lamp ON', 'lamp OFF', 'system start'];
const LIMITS = { BRIGHT: [0, 100], THR: [25, 2000], HYST: [0, 500], MINB: [0, 90], INT: [5, 3600] };

function toInt(v) {
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
}

function parseLine(line) {
  if (typeof line !== 'string') return null;
  const text = line.trim();
  if (!text.startsWith('$')) return null;
  const parts = text.slice(1).split(',');
  const type = parts[0];
  const f = parts.slice(1);

  switch (type) {
    case 'D': {
      if (f.length < 7) return null;
      const [unix, lux, brightness, mode, lampOn, fault, sdOk] = f.map(toInt);
      if ([unix, lux, brightness, mode].some((v) => v === null)) return null;
      return {
        type: 'data', unix, lux, brightness,
        mode: MODES[mode] ?? 'UNKNOWN',
        lampOn: lampOn === 1, sensorFault: fault === 1, sdOk: sdOk === 1,
      };
    }
    case 'C': {
      if (f.length < 6) return null;
      const [mode, threshold, hysteresis, manual, minBrightness, interval] = f.map(toInt);
      return {
        type: 'config', mode: MODES[mode] ?? 'UNKNOWN',
        threshold, hysteresis, manual, minBrightness, interval,
      };
    }
    case 'E': {
      const unix = toInt(f[0]);
      const code = toInt(f[1]);
      return { type: 'event', unix, code, name: EVENTS[code] ?? 'unknown', text: f.slice(2).join(',') };
    }
    case 'R': {
      if (f.length < 6) return null;
      const [index, unix, lux, brightness, mode, event] = f.map(toInt);
      return {
        type: 'record', index, unix, lux, brightness,
        mode: MODES[mode] ?? 'UNKNOWN', event: EVENTS[event] ?? 'unknown',
      };
    }
    case 'END': return { type: 'end' };
    case 'OK':  return { type: 'ok' };
    case 'ERR': return { type: 'error', text: f.join(',') };
    case 'I':   return { type: 'info', text: f.join(',') };
    default:    return null;
  }
}

function buildCommand(name, value) {
  const cmd = String(name || '').toUpperCase();
  if (['GET', 'CFG', 'DUMP', 'CLEAR', 'HELP'].includes(cmd)) return `${cmd}\n`;
  if (cmd === 'MODE') {
    const m = String(value || '').toUpperCase();
    if (!MODES.includes(m)) throw new RangeError(`Невідомий режим: ${value}`);
    return `MODE ${m}\n`;
  }
  if (cmd === 'TIME') {
    const t = Number(value);
    if (!Number.isInteger(t) || t < 1600000000) throw new RangeError('Некоректний час');
    return `TIME ${t}\n`;
  }
  if (LIMITS[cmd]) {
    const v = Number(value);
    const [lo, hi] = LIMITS[cmd];
    if (!Number.isInteger(v) || v < lo || v > hi) {
      throw new RangeError(`${cmd}: значення має бути цілим у межах ${lo}..${hi}`);
    }
    return `${cmd} ${v}\n`;
  }
  throw new Error(`Невідома команда: ${name}`);
}

function parseCsvLog(text) {
  const rows = [];
  const errors = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || i === 0 && line.startsWith('datetime')) return;
    const p = line.split(';');
    const lux = toInt(p[1]);
    const brightness = toInt(p[2]);
    const event = toInt(p[4]);
    const date = new Date(p[0]?.replace(' ', 'T'));
    if (p.length < 5 || lux === null || brightness === null || Number.isNaN(date.getTime())) {
      errors.push(i + 1);
      return;
    }
    rows.push({
      unix: Math.floor(date.getTime() / 1000), datetime: p[0], lux, brightness,
      mode: p[3], event: EVENTS[event] ?? 'unknown',
    });
  });
  return { rows, errors };
}

module.exports = { parseLine, buildCommand, parseCsvLog, MODES, LIMITS };

'use strict';

const socket = io();
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const LUX_MAX = 10000;
const LAMP_POWER_W = 10;
const HISTORY_LIMIT = 600;
const STALE_MS = 5000;
const SEG_COUNT = 20;
const EVENTS_MAX = 60;
const MODES = ['AUTO', 'MANUAL', 'OFF'];
const WINDOWS = [60, 300, 600];

const MODE_UA = { AUTO: 'Авто', MANUAL: 'Ручний', OFF: 'Вимкнено' };
const CTRL_UA = { AUTO: 'автоматика', MANUAL: 'вручну', OFF: 'вимкнено' };
const EVENT_UA = {
  periodic: 'періодичний запис', 'mode change': 'зміна режиму', 'lamp ON': 'лампа увімкнена',
  'lamp OFF': 'лампа вимкнена', 'system start': 'запуск системи', unknown: 'невідома подія',
};
const PARAMS = [
  { cmd: 'THR', key: 'threshold', min: 25, max: 2000 },
  { cmd: 'HYST', key: 'hysteresis', min: 0, max: 500 },
  { cmd: 'MINB', key: 'minBrightness', min: 0, max: 90 },
  { cmd: 'INT', key: 'interval', min: 5, max: 3600 },
];

const ui = {
  socketUp: false,
  status: { connected: false, source: '' },
  config: null,
  data: null,
  points: [],
  visible: [],
  win: 300,
  rx: 0,
  tx: 0,
  lastDataAt: 0,
  startedAt: Date.now(),
  pendingMode: null,
};

const nf = new Intl.NumberFormat('uk-UA');
const pad2 = (n) => String(n).padStart(2, '0');
const fmtClock = (unix) => {
  const d = new Date(unix * 1000);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
};
const fmtDate = (unix) => {
  const d = new Date(unix * 1000);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
};
const fmtHms = (sec) => {
  const s = Math.max(0, Math.floor(sec));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
};
const fmtMs = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
};
const fmtDec = (v, digits) => v.toFixed(digits).replace('.', ',');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

function setDigits(el, value, width) {
  el.classList.toggle('nodata', value == null);
  if (value == null || Number.isNaN(value)) {
    el.innerHTML = `<span class="lz">${'-'.repeat(width)}</span>`;
    return;
  }
  const s = String(Math.max(0, Math.round(value)));
  const zeros = Math.max(0, width - s.length);
  el.innerHTML = (zeros ? `<span class="lz">${'0'.repeat(zeros)}</span>` : '') + s;
}

const numState = new Map();
function showNumber(el, value, width) {
  let st = numState.get(el);
  if (!st) { st = { shown: null, raf: 0 }; numState.set(el, st); }
  cancelAnimationFrame(st.raf);
  if (value == null) { st.shown = null; setDigits(el, null, width); return; }
  const from = st.shown == null ? 0 : st.shown;
  if (reduceMotion.matches || from === value) { st.shown = value; setDigits(el, value, width); return; }
  const duration = st.shown == null ? 900 : 450;
  const t0 = performance.now();
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / duration);
    const eased = 1 - (1 - t) ** 3;
    st.shown = t < 1 ? from + (value - from) * eased : value;
    setDigits(el, st.shown, width);
    if (t < 1) st.raf = requestAnimationFrame(tick);
  };
  st.raf = requestAnimationFrame(tick);
}

function luxClass(lux) {
  if (lux < 5) return 'ніч';
  if (lux < 50) return 'сутінки';
  if (lux < 300) return 'приглушене світло';
  if (lux < 1000) return 'кімнатне освітлення';
  if (lux < 5000) return 'похмурий день';
  return 'денне світло';
}

function sourceName(src) {
  if (!src) return '—';
  if (src === 'demo') return 'демо-емулятор';
  const tcp = /^tcp:\/\/.+:(\d+)$/.exec(src);
  if (tcp) return `Wokwi · TCP ${tcp[1]}`;
  const serial = /^serial:(.+)$/.exec(src);
  return serial ? serial[1] : src;
}

function humanError(text = '') {
  const refused = /ECONNREFUSED\s+(\S+)/.exec(text);
  if (refused) return `Немає відповіді від ${refused[1]} — симулятор не запущено?`;
  if (/ECONNRESET|EPIPE/.test(text)) return 'З’єднання з пристроєм розірвано';
  const map = {
    'value out of range': 'Значення поза допустимим діапазоном',
    'unknown command': 'Невідома команда',
    'bad mode': 'Невідомий режим',
    'SD error': 'Помилка SD-карти',
  };
  return map[text] || text;
}

const isOnline = () => ui.socketUp && ui.status.connected;
const isLive = () => isOnline() && ui.lastDataAt > 0 && Date.now() - ui.lastDataAt <= STALE_MS;

function setStat(id, kind, text) {
  const el = $(id);
  el.classList.remove('is-ok', 'is-warn', 'is-bad', 'is-off');
  el.classList.add(`is-${kind}`);
  el.querySelector('b').textContent = text;
}

function renderLink() {
  if (!ui.socketUp) return setStat('stLink', 'bad', 'сервер недоступний');
  if (!ui.status.connected) return setStat('stLink', 'bad', 'немає пристрою');
  if (!isLive()) return setStat('stLink', 'warn', 'очікування даних');
  return setStat('stLink', 'ok', sourceName(ui.status.source));
}

function renderDevice() {
  const d = ui.data;
  if (!d || !isOnline()) {
    setStat('stSensor', 'off', '—');
    setStat('stSd', 'off', '—');
  } else {
    setStat('stSensor', d.sensorFault ? 'bad' : 'ok', d.sensorFault ? 'збій лінії' : 'норма');
    setStat('stSd', d.sdOk ? 'ok' : 'bad', d.sdOk ? 'норма' : 'помилка');
  }
  $('clock').innerHTML = d ? fmtClock(d.unix).replace(/:/g, '<span class="colon">:</span>') : '--:--:--';
  $('date').textContent = d ? fmtDate(d.unix) : '';
}

const blinkTimers = {};
function blink(id) {
  const el = $(id);
  el.classList.add('on');
  clearTimeout(blinkTimers[id]);
  blinkTimers[id] = setTimeout(() => el.classList.remove('on'), 110);
}

function renderOnline() {
  const on = isOnline();
  document.body.classList.toggle('offline', !on);
  document.querySelectorAll('[data-mode], #manual, #btnDump').forEach((el) => { el.disabled = !on; });
  updateDirty();
}

const LOG_MAX = Math.log10(1 + LUX_MAX);
const luxPos = (lux) => Math.min(100, Math.max(0, (Math.log10(1 + Math.max(0, lux)) / LOG_MAX) * 100));

(function buildScale() {
  const box = $('ticks');
  const frag = document.createDocumentFragment();
  const add = (v, major, label, cls = '') => {
    const tick = document.createElement('i');
    tick.className = major ? 'tk major' : 'tk';
    tick.style.left = `${luxPos(v)}%`;
    frag.append(tick);
    if (label == null) return;
    const text = document.createElement('span');
    text.className = `tl ${cls}`;
    text.style.left = `${luxPos(v)}%`;
    text.textContent = label;
    frag.append(text);
  };
  add(0, true, '0', 'first');
  for (let decade = 1; decade < LUX_MAX; decade *= 10) {
    for (let m = 1; m <= 9; m++) add(m * decade, m === 1, m === 1 ? nf.format(decade) : null);
  }
  add(LUX_MAX, true, nf.format(LUX_MAX), 'last');
  box.append(frag);
}());

function luxTrend() {
  const pts = ui.points;
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1];
  const ref = pts[Math.max(0, pts.length - 11)];
  const dt = last.unix - ref.unix;
  if (dt <= 0 || last.lux == null || ref.lux == null) return null;
  return { delta: last.lux - ref.lux, dt };
}

function renderLux() {
  const d = ui.data;
  const el = $('lux');
  const fault = Boolean(d && d.sensorFault);
  el.classList.toggle('is-bad', fault);
  showNumber(el, d && !fault ? d.lux : null, 4);

  $('luxClass').textContent = !d ? '—' : fault ? 'збій датчика' : `≈ ${luxClass(d.lux)}`;
  const tr = luxTrend();
  if (!tr || fault) $('luxTrend').textContent = 'Δ —';
  else {
    const sign = tr.delta > 0 ? '+' : tr.delta < 0 ? '−' : '±';
    $('luxTrend').textContent = `Δ ${tr.dt} с  ${sign}${nf.format(Math.abs(tr.delta))} лк`;
  }

  const ptr = $('ptr');
  ptr.hidden = !d || fault;
  if (d && !fault) ptr.style.left = `${luxPos(d.lux)}%`;
}

function renderScaleConfig() {
  const c = ui.config;
  if (!c || c.threshold == null) return;
  const hyst = c.hysteresis || 0;
  $('zoneOn').style.width = `${luxPos(c.threshold)}%`;
  $('zoneHyst').style.left = `${luxPos(c.threshold)}%`;
  $('zoneHyst').style.width = `${luxPos(c.threshold + hyst) - luxPos(c.threshold)}%`;
  $('thrMark').style.left = `${luxPos(c.threshold)}%`;
  $('thrLabel').textContent = `поріг ${nf.format(c.threshold)}`;
  $('scale').classList.toggle('inactive', c.mode !== 'AUTO');
}

const segs = [];
(function buildSegs() {
  const box = $('segs');
  for (let i = 0; i < SEG_COUNT; i++) {
    const s = document.createElement('i');
    s.style.setProperty('--i', String(i));
    s.style.setProperty('--k', (i / (SEG_COUNT - 1)).toFixed(3));
    box.append(s);
    segs.push(s);
  }
}());

function renderLamp() {
  const d = ui.data;
  const el = $('bright');
  showNumber(el, d ? d.brightness : null, 3);
  el.classList.toggle('off', !d || d.brightness === 0);
  const lit = d ? Math.ceil(d.brightness / (100 / SEG_COUNT)) : 0;
  segs.forEach((s, i) => s.classList.toggle('on', i < lit));

  $('pwm').textContent = d ? `ШІМ ${Math.trunc((d.brightness * 255) / 100)}/255` : 'ШІМ —';
  const state = $('kvState');
  state.textContent = d ? (d.lampOn ? 'світить' : 'вимкнена') : '—';
  state.classList.toggle('on', Boolean(d && d.lampOn));
  $('kvPower').textContent = d ? `≈ ${fmtDec((LAMP_POWER_W * d.brightness) / 100, 1)} Вт` : '—';
  $('kvCtrl').textContent = ui.config ? (CTRL_UA[ui.config.mode] || ui.config.mode) : '—';
  root.style.setProperty('--lamp', d ? (d.brightness / 100).toFixed(2) : '0');
}

const MODE_DESC = {
  AUTO: (c) => `Лампа вмикається, коли освітленість падає нижче <b>${c.threshold} лк</b>, `
    + `і вимикається вище <b>${c.threshold + c.hysteresis} лк</b>. Чим темніше, тим яскравіше: `
    + `від <b>${c.minBrightness} %</b> біля порогу до <b>100 %</b> у темряві.`,
  MANUAL: (c) => `Лампа світить зі сталою яскравістю <b>${c.manual} %</b> незалежно від освітленості. `
    + 'Датчик і журнал продовжують працювати.',
  OFF: () => 'Лампа вимкнена незалежно від освітленості. Датчик і журнал SD-карти продовжують працювати.',
};

const segCtl = document.querySelector('.seg-ctl');
const slider = $('manual');

let pendingTimer = null;
function setPendingMode(mode) {
  ui.pendingMode = mode;
  clearTimeout(pendingTimer);
  if (mode) pendingTimer = setTimeout(() => { ui.pendingMode = null; renderMode(); }, 3000);
}

function renderMode() {
  const c = ui.config;
  const mode = c ? c.mode : null;
  if (ui.pendingMode && ui.pendingMode === mode) setPendingMode(null);
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    b.classList.toggle('pending', b.dataset.mode === ui.pendingMode);
  });
  const idx = MODES.indexOf(mode);
  segCtl.style.setProperty('--i', String(Math.max(0, idx)));
  segCtl.classList.toggle('none', idx < 0);

  $('modeDesc').innerHTML = c && MODE_DESC[mode] ? MODE_DESC[mode](c) : 'Очікування налаштувань від пристрою…';
  if (c && document.activeElement !== slider) setSlider(c.manual);
  if (!c) $('manualVal').textContent = '—';
}

function paintSlider() {
  slider.style.setProperty('--p', `${slider.value}%`);
  $('manualVal').textContent = `${slider.value} %`;
}
function setSlider(v) {
  if (v == null) return;
  slider.value = v;
  paintSlider();
}

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', async () => {
  if (b.getAttribute('aria-pressed') === 'true') return;
  setPendingMode(b.dataset.mode);
  renderMode();
  const res = await command('MODE', b.dataset.mode);
  if (!res.ok) { setPendingMode(null); renderMode(); }
}));
slider.addEventListener('input', paintSlider);
slider.addEventListener('change', () => command('BRIGHT', Number(slider.value)));

const cssVar = (name) => getComputedStyle(root).getPropertyValue(name).trim();

function withAlpha(hex, a) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})` : hex;
}

function hatchPattern(color) {
  const c = document.createElement('canvas');
  c.width = 6;
  c.height = 6;
  const g = c.getContext('2d');
  g.strokeStyle = color;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, 6); g.lineTo(6, 0);
  g.moveTo(-1, 1); g.lineTo(1, -1);
  g.moveTo(5, 7); g.lineTo(7, 5);
  g.stroke();
  return g.createPattern(c, 'repeat');
}

let colors = {};
function readColors() {
  const glow = cssVar('--glow-green');
  colors = {
    bg: cssVar('--bg'), fg: cssVar('--fg'), fg2: cssVar('--fg-2'), fg3: cssVar('--fg-3'),
    line: cssVar('--line'), line2: cssVar('--line-2'),
    green: cssVar('--green'), yellow: cssVar('--yellow'), orange: cssVar('--orange'),
    glow: glow && glow !== 'transparent' ? glow : null,
    dark: root.dataset.theme !== 'light',
  };
}

const paintCache = new Map();
function lampPaint(ch, kind) {
  const { ctx, chartArea } = ch;
  if (!chartArea) return kind === 'line' ? colors.orange : 'transparent';
  const key = `${kind}|${chartArea.top}|${chartArea.bottom}`;
  let g = paintCache.get(key);
  if (!g) {
    g = ctx.createLinearGradient(0, chartArea.bottom, 0, chartArea.top);
    if (kind === 'line') {
      g.addColorStop(0, colors.yellow);
      g.addColorStop(1, colors.orange);
    } else {
      g.addColorStop(0, withAlpha(colors.yellow, 0.02));
      g.addColorStop(1, withAlpha(colors.orange, colors.dark ? 0.26 : 0.2));
    }
    if (paintCache.size > 16) paintCache.clear();
    paintCache.set(key, g);
  }
  return g;
}

const crosshair = {
  id: 'crosshair',
  afterDatasetsDraw(ch) {
    const active = ch.tooltip && ch.tooltip.getActiveElements();
    if (!active || !active.length) return;
    const x = Math.round(active[0].element.x) + 0.5;
    const { top, bottom } = ch.chartArea;
    const { ctx } = ch;
    ctx.save();
    ctx.strokeStyle = withAlpha(colors.green, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.restore();
  },
};

const axisUnits = {
  id: 'axisUnits',
  afterDraw(ch) {
    const { ctx, chartArea, scales } = ch;
    ctx.save();
    ctx.font = '500 12px "IBM Plex Mono", monospace';
    ctx.fillStyle = colors.fg2;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'right';
    ctx.fillText('ЛК', scales.yLux.right - 10, chartArea.top - 12);
    ctx.textAlign = 'left';
    ctx.fillText('%', scales.yPct.left + 10, chartArea.top - 12);
    ctx.restore();
  },
};

const lineGlow = {
  id: 'lineGlow',
  beforeDatasetDraw(ch, args) {
    if (args.index !== 0 || !colors.glow) return;
    ch.ctx.save();
    ch.ctx.shadowColor = colors.glow;
    ch.ctx.shadowBlur = 12;
  },
  afterDatasetDraw(ch, args) {
    if (args.index !== 0 || !colors.glow) return;
    ch.ctx.restore();
  },
};

const liveDotPlugin = { id: 'liveDot', afterDraw: (ch) => placeLiveDot(ch) };

function placeLiveDot(ch) {
  const dot = $('liveDot');
  const meta = ch.getDatasetMeta(0);
  const el = meta.data[meta.data.length - 1];
  const p = ui.visible[ui.visible.length - 1];
  if (!el || !p || p.lux == null || !isLive() || !Number.isFinite(el.y)) { dot.hidden = true; return; }
  const appear = dot.hidden;
  if (appear) dot.style.transition = 'none';
  dot.style.left = `${el.x}px`;
  dot.style.top = `${el.y}px`;
  if (appear) {
    dot.hidden = false;
    void dot.offsetWidth;
    dot.style.transition = '';
  }
}

const NAMES = ['Освітленість', 'Лампа', 'Поріг'];

Chart.defaults.font.family = '"IBM Plex Mono", monospace';
Chart.defaults.font.size = 12;
readColors();

const chart = new Chart($('chart'), {
  type: 'line',
  data: {
    labels: [],
    datasets: [
      {
        data: [], yAxisID: 'yLux', borderWidth: 2, tension: 0, order: 1,
        pointRadius: 0, pointHoverRadius: 4, pointHoverBorderWidth: 0,
      },
      {
        data: [], yAxisID: 'yPct', borderWidth: 1.5, tension: 0, fill: 'origin', order: 2,
        pointRadius: 0, pointHoverRadius: 4, pointHoverBorderWidth: 0,
        borderColor: (c) => lampPaint(c.chart, 'line'),
        backgroundColor: (c) => lampPaint(c.chart, 'fill'),
      },
      { data: [], yAxisID: 'yLux', borderWidth: 1, borderDash: [5, 4], pointRadius: 0, pointHoverRadius: 0, stepped: 'after', order: 3 },
      { data: [], yAxisID: 'yLux', borderWidth: 0, pointRadius: 0, pointHoverRadius: 0, stepped: 'after', fill: '-1', order: 4 },
    ],
  },
  options: {
    animation: false,
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 28, left: 0, right: 0 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        cornerRadius: 0,
        borderWidth: 1,
        padding: 14,
        caretSize: 0,
        caretPadding: 16,
        displayColors: true,
        boxWidth: 12,
        boxHeight: 3,
        boxPadding: 8,
        titleFont: { weight: '500', size: 12 },
        titleMarginBottom: 10,
        bodyFont: { size: 13 },
        bodySpacing: 6,
        filter: (item) => item.datasetIndex < 3 && item.parsed.y != null,
        callbacks: {
          label: (it) => {
            const v = it.parsed.y;
            const name = NAMES[it.datasetIndex].padEnd(13, ' ');
            if (it.datasetIndex === 0) return ` ${name}${nf.format(v)} лк`;
            if (it.datasetIndex === 1) return ` ${name}${v} %`;
            const p = ui.visible[it.dataIndex];
            return ` ${name}${v}–${v + (p ? p.hyst : 0)} лк`;
          },
          labelColor: (it) => {
            const c = [colors.green, colors.orange, colors.yellow][it.datasetIndex];
            return { borderColor: c, backgroundColor: c, borderWidth: 0 };
          },
        },
      },
    },
    scales: {
      x: {
        grid: { display: false },
        border: { display: true },
        ticks: { maxTicksLimit: 8, maxRotation: 0, autoSkipPadding: 28, padding: 10 },
      },
      yLux: {
        position: 'left',
        beginAtZero: true,
        suggestedMax: 500,
        grace: '6%',
        border: { display: false },
        grid: { drawTicks: false },
        ticks: { padding: 12, maxTicksLimit: 6, callback: (v) => nf.format(v) },
      },
      yPct: {
        position: 'right',
        min: 0,
        max: 100,
        border: { display: false },
        grid: { display: false, drawTicks: false },
        ticks: { padding: 12, stepSize: 25 },
      },
    },
  },
  plugins: [lineGlow, crosshair, axisUnits, liveDotPlugin],
});

function applyChartTheme() {
  readColors();
  paintCache.clear();
  const [lux, lamp, thr, hyst] = chart.data.datasets;
  lux.borderColor = colors.green;
  lux.pointHoverBackgroundColor = colors.green;
  lamp.pointHoverBackgroundColor = colors.orange;
  thr.borderColor = colors.yellow;
  hyst.borderColor = 'transparent';
  hyst.backgroundColor = hatchPattern(colors.fg3);

  const { x, yLux, yPct } = chart.options.scales;
  [x, yLux, yPct].forEach((s) => { s.ticks.color = colors.fg2; });
  x.border.color = colors.line2;
  yLux.grid.color = colors.line;

  const tt = chart.options.plugins.tooltip;
  tt.backgroundColor = colors.bg;
  tt.borderColor = withAlpha(colors.green, 0.45);
  tt.titleColor = colors.fg2;
  tt.bodyColor = colors.fg;
  chart.update('none');
}

function pushPoint(d) {
  const c = ui.config;
  ui.points.push({
    unix: d.unix,
    lux: d.sensorFault ? null : d.lux,
    brightness: d.brightness,
    thr: c ? c.threshold : null,
    hyst: c ? c.hysteresis : 0,
  });
  if (ui.points.length > HISTORY_LIMIT) ui.points.shift();
}

function renderChart() {
  const pts = ui.points.slice(-ui.win);
  ui.visible = pts;
  const [lux, lamp, thr, hyst] = chart.data.datasets;
  chart.data.labels = pts.map((p) => fmtClock(p.unix));
  lux.data = pts.map((p) => p.lux);
  lamp.data = pts.map((p) => p.brightness);
  thr.data = pts.map((p) => p.thr);
  hyst.data = pts.map((p) => (p.thr == null ? null : p.thr + p.hyst));
  chart.update('none');
  $('chartEmpty').hidden = pts.length > 0;
  renderStats(pts);
}

function renderStats(pts) {
  const ids = ['sMin', 'sAvg', 'sMax', 'sOn', 'sEnergy', 'sSave'];
  const valid = pts.filter((p) => p.lux != null);
  if (!valid.length) { ids.forEach((id) => { $(id).textContent = '—'; }); return; }

  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  valid.forEach((p) => { min = Math.min(min, p.lux); max = Math.max(max, p.lux); sum += p.lux; });

  let total = 0;
  let onSec = 0;
  let energyWs = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = Math.min(5, Math.max(0, pts[i].unix - pts[i - 1].unix));
    const b = pts[i - 1].brightness;
    total += dt;
    if (b > 0) onSec += dt;
    energyWs += (LAMP_POWER_W * b * dt) / 100;
  }
  const unit = (v, u) => `${v}<wbr><small>${u}</small>`;
  $('sMin').innerHTML = unit(nf.format(min), 'лк');
  $('sAvg').innerHTML = unit(nf.format(Math.round(sum / valid.length)), 'лк');
  $('sMax').innerHTML = unit(nf.format(max), 'лк');
  $('sOn').innerHTML = unit(fmtMs(onSec), `/ ${fmtMs(total)}`);
  $('sEnergy').innerHTML = unit(fmtDec(energyWs / 3600, 3), 'Вт·год');
  $('sSave').innerHTML = total ? unit(Math.round(100 * (1 - energyWs / (LAMP_POWER_W * total))), '%') : '—';
}

const winCtl = document.querySelector('.win');
function renderWin() {
  document.querySelectorAll('[data-win]').forEach((b) => {
    b.setAttribute('aria-pressed', String(Number(b.dataset.win) === ui.win));
  });
  winCtl.style.setProperty('--i', String(Math.max(0, WINDOWS.indexOf(ui.win))));
}
document.querySelectorAll('[data-win]').forEach((b) => b.addEventListener('click', () => {
  ui.win = Number(b.dataset.win);
  try { localStorage.setItem('sl-win', String(ui.win)); } catch {}
  renderWin();
  renderChart();
}));

const form = $('cfgForm');
const field = (p) => form.elements[p.cmd];
const rowOf = (p) => field(p).closest('.prm');
const readField = (p) => {
  const raw = field(p).value.trim();
  return raw === '' ? null : Number(raw);
};

function flashSynced(row) {
  row.classList.remove('synced');
  void row.offsetWidth;
  row.classList.add('synced');
}

function renderParams() {
  const c = ui.config;
  if (!c) return;
  PARAMS.forEach((p) => {
    const input = field(p);
    const row = rowOf(p);
    const next = c[p.key];
    if (row.classList.contains('dirty')) {
      if (readField(p) === next) flashSynced(row);
      return;
    }
    if (document.activeElement === input || input.value === String(next)) return;
    const hadValue = input.value !== '';
    input.value = next;
    if (hadValue) flashSynced(row);
  });
  updateDirty();
}

function updateDirty() {
  const c = ui.config;
  let dirty = 0;
  let invalid = 0;
  PARAMS.forEach((p) => {
    const v = readField(p);
    const bad = Boolean(c) && (v === null || !Number.isInteger(v) || v < p.min || v > p.max);
    const changed = Boolean(c) && !bad && v !== c[p.key];
    rowOf(p).classList.toggle('invalid', bad);
    rowOf(p).classList.toggle('dirty', changed);
    if (bad) invalid++;
    else if (changed) dirty++;
  });
  $('btnApply').disabled = !isOnline() || invalid > 0 || dirty === 0;
  $('btnReset').disabled = !c || (dirty === 0 && invalid === 0);

  const info = $('cfgInfo');
  info.className = `form-info${invalid ? ' bad' : dirty ? ' warn' : c ? ' ok' : ''}`;
  if (!c) info.textContent = 'Очікування налаштувань від пристрою…';
  else if (invalid) info.textContent = 'Значення поза допустимим діапазоном';
  else if (dirty) info.textContent = `${dirty} ${plural(dirty, 'зміна', 'зміни', 'змін')} не застосовано${isOnline() ? '' : ' · немає зв’язку'}`;
  else info.textContent = 'Синхронізовано з пристроєм';
}

form.addEventListener('input', updateDirty);
form.addEventListener('click', (e) => {
  const b = e.target.closest('[data-step]');
  if (!b) return;
  const input = b.parentElement.querySelector('input');
  if (input.value === '') input.value = input.min || '0';
  if (Number(b.dataset.step) > 0) input.stepUp();
  else input.stepDown();
  updateDirty();
});
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('btnApply').disabled) return;
  const changed = PARAMS.filter((p) => rowOf(p).classList.contains('dirty'));
  for (const p of changed) await command(p.cmd, readField(p));
});
$('btnReset').addEventListener('click', () => {
  const c = ui.config;
  if (!c) return;
  PARAMS.forEach((p) => { field(p).value = c[p.key]; });
  updateDirty();
});

const evList = $('events');
const tableWrap = $('tableWrap');
const COLLAPSIBLE = new Set(['error', 'info']);
let lastEntry = null;

function updateMore(el) {
  el.classList.toggle('more', el.scrollTop + el.clientHeight < el.scrollHeight - 4);
}
[evList, tableWrap].forEach((el) => el.addEventListener('scroll', () => updateMore(el), { passive: true }));
window.addEventListener('resize', () => { updateMore(evList); updateMore(tableWrap); });

function entryParts(e) {
  const unix = e.unix || Math.floor((e.received || Date.now()) / 1000);
  const time = fmtClock(unix);
  switch (e.type) {
    case 'event': {
      const sdFail = Boolean(e.text) && e.text !== 'saved';
      return {
        time,
        tag: `$E ${e.code ?? '?'}`,
        text: EVENT_UA[e.name] || e.name,
        cls: e.name === 'lamp ON' ? 'hot' : '',
        badge: e.text ? (sdFail ? 'SD ✕' : 'SD') : '',
        badgeCls: sdFail ? 'bad' : '',
        badgeTitle: sdFail ? 'Не записано на SD-карту' : 'Записано на SD-карту',
      };
    }
    case 'error': return { time, tag: 'ERR', text: humanError(e.text), cls: 'err' };
    case 'info': return { time, tag: '$I', text: e.text, cls: 'info' };
    case 'tx': return { time, tag: 'TX', text: e.text, cls: 'tx' };
    default: return { time, tag: e.type || '?', text: e.text || '' };
  }
}

function flash(li) {
  li.classList.remove('fresh');
  void li.offsetWidth;
  li.classList.add('fresh');
}

function addEntry(e, fresh = true) {
  const p = entryParts(e);
  const key = COLLAPSIBLE.has(e.type) ? `${p.tag}|${p.text}` : null;
  if (key && lastEntry && lastEntry.key === key && evList.firstElementChild === lastEntry.li) {
    lastEntry.count++;
    lastEntry.li.querySelector('.t').textContent = p.time;
    lastEntry.li.querySelector('.rep').textContent = `×${lastEntry.count}`;
    if (fresh) flash(lastEntry.li);
    return;
  }
  const li = document.createElement('li');
  li.className = p.cls || '';
  li.innerHTML = `<span class="t">${p.time}</span><span class="tag">${esc(p.tag)}</span><span class="msg"></span><span class="rep"></span>`;
  const msg = li.querySelector('.msg');
  msg.textContent = p.text;
  if (p.badge) {
    const b = document.createElement('span');
    b.className = `badge ${p.badgeCls || ''}`;
    b.title = p.badgeTitle || '';
    b.textContent = p.badge;
    msg.append(b);
  }
  if (fresh) li.classList.add('fresh');
  evList.prepend(li);
  lastEntry = { key, li, count: 1 };
  while (evList.children.length > EVENTS_MAX) evList.lastElementChild.remove();
  renderEventsMeta();
}

function renderEventsMeta() {
  const n = evList.children.length;
  $('evCount').textContent = n ? `${n} ${plural(n, 'запис', 'записи', 'записів')}` : '';
  $('evEmpty').hidden = n > 0;
  updateMore(evList);
}

function command(name, value) {
  return new Promise((resolve) => {
    socket.timeout(4000).emit('command', { name, value }, (err, res) => {
      const r = err ? { ok: false, error: 'Сервер не відповідає' } : res;
      if (r.ok) {
        ui.tx++;
        blink('tx');
        addEntry({ type: 'tx', text: r.sent });
      } else {
        addEntry({ type: 'error', text: r.error });
      }
      renderFooter();
      resolve(r);
    });
  });
}

const EVENT_CLS = { periodic: 'ev-periodic', 'lamp ON': 'ev-lamp-on' };

function showRecords(rows, source) {
  const frag = document.createDocumentFragment();
  rows.forEach((r, i) => {
    const b = Math.min(100, Math.max(0, Number(r.brightness) || 0));
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="n dim">${i + 1}</td>`
      + `<td>${fmtDate(r.unix)} <span class="dim">${fmtClock(r.unix)}</span></td>`
      + `<td class="n">${esc(nf.format(r.lux))}</td>`
      + `<td class="n">${b}<span class="mini"><i style="width:${b}%"></i></span></td>`
      + `<td>${esc(MODE_UA[r.mode] || r.mode)}</td>`
      + `<td class="${EVENT_CLS[r.event] || ''}">${esc(EVENT_UA[r.event] || r.event)}</td>`;
    frag.append(tr);
  });
  $('logBody').replaceChildren(frag);
  $('logEmpty').hidden = rows.length > 0;
  $('logInfo').textContent = `${source} · ${rows.length} ${plural(rows.length, 'запис', 'записи', 'записів')}`;
  updateMore(tableWrap);
}

async function importCsv(file) {
  $('logInfo').textContent = `читання ${file.name}…`;
  try {
    const res = await fetch('/api/import', {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: await file.text(),
    });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error);
    showRecords(data.rows, file.name);
    if (data.errors.length) $('logInfo').textContent += ` · пошкоджених рядків: ${data.errors.length}`;
  } catch (err) {
    $('logInfo').textContent = `помилка: ${err.message}`;
  }
}

$('btnDump').addEventListener('click', () => {
  $('logInfo').textContent = 'зчитування з пристрою…';
  command('DUMP');
});
$('btnCsv').addEventListener('click', () => { window.location = '/api/history.csv'; });
$('fileCsv').addEventListener('change', (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (file) importCsv(file);
});

const logCell = $('logCell');
const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
['dragenter', 'dragover'].forEach((t) => logCell.addEventListener(t, (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  logCell.classList.add('drop');
}));
logCell.addEventListener('dragleave', (e) => {
  if (!logCell.contains(e.relatedTarget)) logCell.classList.remove('drop');
});
logCell.addEventListener('drop', (e) => {
  e.preventDefault();
  logCell.classList.remove('drop');
  const file = e.dataTransfer.files[0];
  if (file) importCsv(file);
});

function renderThemeButton() {
  const light = root.dataset.theme === 'light';
  const label = light ? 'Увімкнути темну тему' : 'Увімкнути світлу тему';
  $('theme').title = label;
  $('theme').setAttribute('aria-label', label);
}

let themeTimer = null;
$('theme').addEventListener('click', () => {
  root.classList.add('theme-anim');
  clearTimeout(themeTimer);
  themeTimer = setTimeout(() => root.classList.remove('theme-anim'), 500);
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('sl-theme', root.dataset.theme); } catch {}
  renderThemeButton();
  applyChartTheme();
});

function renderFooter() {
  $('fRx').textContent = nf.format(ui.rx);
  $('fTx').textContent = nf.format(ui.tx);
  $('fPts').textContent = `${ui.points.length}/${HISTORY_LIMIT}`;
}

setInterval(() => {
  $('fUptime').textContent = fmtHms((Date.now() - ui.startedAt) / 1000);
  renderLink();
  placeLiveDot(chart);
}, 1000);

function renderData() {
  renderLux();
  renderLamp();
  renderDevice();
}

function renderConfig() {
  renderMode();
  renderScaleConfig();
  renderParams();
  renderLamp();
}

function renderAll() {
  renderOnline();
  renderLink();
  renderData();
  renderConfig();
  renderChart();
  renderFooter();
}

socket.on('connect', () => { ui.socketUp = true; renderAll(); });
socket.on('disconnect', () => { ui.socketUp = false; renderAll(); });

socket.on('init', (d) => {
  ui.status = d.status;
  ui.config = d.config;
  ui.data = d.state;
  ui.lastDataAt = d.state && d.status.connected ? Date.now() : 0;
  ui.points = d.history.slice(-HISTORY_LIMIT).map((h) => ({
    ...h,
    thr: d.config ? d.config.threshold : null,
    hyst: d.config ? d.config.hysteresis : 0,
  }));
  evList.replaceChildren();
  lastEntry = null;
  d.events.slice().reverse().forEach((e) => addEntry(e, false));
  renderEventsMeta();
  if (d.records.length) showRecords(d.records, 'пристрій');
  renderAll();
});

socket.on('data', (s) => {
  ui.data = s;
  ui.rx++;
  ui.lastDataAt = Date.now();
  blink('rx');
  pushPoint(s);
  renderData();
  renderChart();
  renderLink();
  renderFooter();
});

socket.on('config', (c) => {
  ui.config = c;
  ui.rx++;
  blink('rx');
  renderConfig();
  renderFooter();
});

socket.on('status', (st) => {
  ui.status = st;
  renderOnline();
  renderLink();
  renderDevice();
});

socket.on('event', (e) => { ui.rx++; blink('rx'); addEntry(e); renderFooter(); });
socket.on('records', (rows) => { ui.rx++; blink('rx'); showRecords(rows, 'пристрій'); renderFooter(); });

try {
  const w = Number(localStorage.getItem('sl-win'));
  if (WINDOWS.includes(w)) ui.win = w;
} catch {}
renderWin();
renderThemeButton();
renderEventsMeta();
paintSlider();
renderMode();
applyChartTheme();
document.fonts.ready.then(() => chart.update('none'));

const { EventEmitter } = require('node:events');
const { computeTarget } = require('../lampLogic');
const { MODES, LIMITS } = require('../protocol');

const MODE_CODE = Object.fromEntries(MODES.map((m, i) => [m, i]));
const SETTING_KEY = { THR: 'threshold', HYST: 'hysteresis', MINB: 'minBrightness', INT: 'interval' };
const inRange = (cmd, v) => Number.isInteger(v) && v >= LIMITS[cmd][0] && v <= LIMITS[cmd][1];

class DemoTransport extends EventEmitter {
  constructor({ dayLengthSec = 120 } = {}) {
    super();
    this.dayLengthSec = dayLengthSec;
    this.settings = { mode: 'AUTO', threshold: 300, hysteresis: 50, manual: 70, minBrightness: 20, interval: 10 };
    this.autoOn = false;
    this.brightness = 0;
    this.target = 0;
    this.lux = 500;
    this.log = [];
    this.t0 = Date.now();
    this.timers = [];
  }

  get name() { return 'demo'; }

  open() {
    this.emit('open');
    this.send('$I,Smart Light demo emulator ready');
    this.sendConfig();
    this.addRecord(4);
    this.timers.push(setInterval(() => this.tick(), 200));
    this.timers.push(setInterval(() => this.report(), 1000));
    this.timers.push(setInterval(() => this.addRecord(0), this.settings.interval * 1000));
  }

  close() {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.emit('close');
  }

  now() { return Math.floor(Date.now() / 1000); }

  simulateLux() {
    const phase = ((Date.now() - this.t0) / 1000 / this.dayLengthSec) * 2 * Math.PI;
    const day = Math.max(0, Math.sin(phase));
    const noise = (Math.random() - 0.5) * 30;
    return Math.max(0, Math.round(5 + day * 900 + noise));
  }

  tick() {
    const raw = this.simulateLux();
    this.lux = Math.round(0.7 * this.lux + 0.3 * raw);
    const r = computeTarget(this.lux, this.settings, this.autoOn);
    this.autoOn = r.autoOn;
    this.target = r.target;
    if (r.changed) this.addRecord(r.autoOn ? 2 : 3);
    const step = 13;
    if (this.brightness < this.target) this.brightness = Math.min(this.target, this.brightness + step);
    else if (this.brightness > this.target) this.brightness = Math.max(this.target, this.brightness - step);
  }

  report() {
    const m = MODE_CODE[this.settings.mode];
    this.send(`$D,${this.now()},${this.lux},${this.brightness},${m},${this.brightness > 0 ? 1 : 0},0,1`);
  }

  sendConfig() {
    const s = this.settings;
    this.send(`$C,${MODE_CODE[s.mode]},${s.threshold},${s.hysteresis},${s.manual},${s.minBrightness},${s.interval}`);
  }

  addRecord(event) {
    const rec = { unix: this.now(), lux: this.lux, brightness: this.target, mode: MODE_CODE[this.settings.mode], event };
    this.log.push(rec);
    if (event !== 0) this.send(`$E,${rec.unix},${event},saved`);
  }

  send(line) {
    setImmediate(() => this.emit('data', Buffer.from(`${line}\r\n`)));
  }

  write(text) {
    String(text).split('\n').map((l) => l.trim().toUpperCase()).filter(Boolean).forEach((line) => {
      const [cmd, arg] = line.split(/\s+/);
      const v = Number(arg);
      const s = this.settings;
      const ok = () => this.send('$OK');
      switch (cmd) {
        case 'GET': this.report(); break;
        case 'CFG': this.sendConfig(); break;
        case 'MODE':
          if (!(arg in MODE_CODE)) { this.send('$ERR,bad mode'); break; }
          if (s.mode !== arg) { s.mode = arg; this.addRecord(1); }
          this.sendConfig(); ok(); break;
        case 'BRIGHT':
          if (!inRange(cmd, v)) { this.send('$ERR,value out of range'); break; }
          s.manual = v;
          if (s.mode !== 'MANUAL') { s.mode = 'MANUAL'; this.addRecord(1); }
          this.sendConfig(); ok(); break;
        case 'THR': case 'HYST': case 'MINB': case 'INT':
          if (!inRange(cmd, v)) { this.send('$ERR,value out of range'); break; }
          s[SETTING_KEY[cmd]] = v; this.sendConfig(); ok(); break;
        case 'DUMP':
          this.log.forEach((r, i) => this.send(`$R,${i},${r.unix},${r.lux},${r.brightness},${r.mode},${r.event}`));
          this.send('$END'); break;
        case 'CLEAR': this.log = []; ok(); break;
        case 'TIME': ok(); break;
        default: this.send('$ERR,unknown command');
      }
    });
  }
}

module.exports = { DemoTransport };

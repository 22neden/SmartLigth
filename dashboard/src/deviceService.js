const { EventEmitter } = require('node:events');
const { parseLine, buildCommand } = require('./protocol');

const HISTORY_LIMIT = 600;
const EVENTS_LIMIT = 100;

class DeviceService extends EventEmitter {
  constructor(transport) {
    super();
    this.transport = transport;
    this.buffer = '';
    this.connected = false;
    this.state = null;
    this.config = null;
    this.history = [];
    this.events = [];
    this.records = [];
    this.dumpBuffer = null;

    transport.on('open', () => this.setConnected(true));
    transport.on('close', () => this.setConnected(false));
    transport.on('error', (err) => this.addEvent({ type: 'error', text: err.message }));
    transport.on('data', (chunk) => this.onData(chunk));
  }

  start() {
    this.transport.open();
  }

  stop() {
    this.transport.close();
  }

  setConnected(value) {
    this.connected = value;
    this.emit('status', this.getStatus());
    if (value) {
      setTimeout(() => {
        this.trySend('TIME', Math.floor(Date.now() / 1000));
        this.trySend('CFG');
      }, 500);
    }
  }

  getStatus() {
    return { connected: this.connected, source: this.transport.name };
  }

  onData(chunk) {
    this.buffer += chunk.toString('latin1');
    let idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      this.handleLine(line);
    }
    if (this.buffer.length > 1024) this.buffer = '';
  }

  handleLine(line) {
    const msg = parseLine(line);
    if (!msg) return;
    switch (msg.type) {
      case 'data':
        this.state = msg;
        this.history.push({ unix: msg.unix, lux: msg.lux, brightness: msg.brightness });
        if (this.history.length > HISTORY_LIMIT) this.history.shift();
        this.emit('data', msg);
        break;
      case 'config':
        this.config = msg;
        this.emit('config', msg);
        break;
      case 'record':
        if (!this.dumpBuffer) this.dumpBuffer = [];
        this.dumpBuffer.push(msg);
        break;
      case 'end':
        this.records = this.dumpBuffer || [];
        this.dumpBuffer = null;
        this.emit('records', this.records);
        break;
      case 'ok':
        break;
      default:
        this.addEvent(msg);
    }
  }

  addEvent(msg) {
    const item = { ...msg, received: Date.now() };
    this.events.unshift(item);
    if (this.events.length > EVENTS_LIMIT) this.events.pop();
    this.emit('event', item);
  }

  send(name, value) {
    const line = buildCommand(name, value);
    if (!this.connected) throw new Error("Немає з'єднання з пристроєм");
    this.transport.write(line);
    return line.trim();
  }

  trySend(name, value) {
    try { return this.send(name, value); } catch { return null; }
  }

  historyCsv() {
    const rows = ['datetime;lux;brightness'];
    for (const h of this.history) {
      rows.push(`${new Date(h.unix * 1000).toISOString()};${h.lux};${h.brightness}`);
    }
    return rows.join('\n');
  }
}

module.exports = { DeviceService };

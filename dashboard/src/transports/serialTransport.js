const { EventEmitter } = require('node:events');

class SerialTransport extends EventEmitter {
  constructor({ path = 'COM3', baudRate = 115200 } = {}) {
    super();
    Object.assign(this, { path, baudRate });
    this.port = null;
  }

  get name() { return `serial:${this.path}`; }

  open() {
    let SerialPort;
    try {
      ({ SerialPort } = require('serialport'));
    } catch (e) {
      this.emit('error', new Error('Пакет serialport не встановлено. Виконайте: npm install serialport'));
      return;
    }
    this.port = new SerialPort({ path: this.path, baudRate: this.baudRate });
    this.port.on('open', () => this.emit('open'));
    this.port.on('data', (d) => this.emit('data', d));
    this.port.on('error', (e) => this.emit('error', e));
    this.port.on('close', () => this.emit('close'));
  }

  write(text) {
    if (this.port && this.port.isOpen) this.port.write(text);
  }

  close() {
    if (this.port && this.port.isOpen) this.port.close();
  }
}

module.exports = { SerialTransport };

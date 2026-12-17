const net = require('node:net');
const { EventEmitter } = require('node:events');

const IAC = 255, SB = 250, SE = 240, WILL = 251, WONT = 252, DO = 253, DONT = 254;

function stripTelnet(buf, state = { mode: 'data' }) {
  const out = [];
  for (const b of buf) {
    switch (state.mode) {
      case 'data':
        if (b === IAC) state.mode = 'iac'; else out.push(b);
        break;
      case 'iac':
        if (b === IAC) { out.push(IAC); state.mode = 'data'; }
        else if (b >= WILL && b <= DONT) state.mode = 'option';
        else if (b === SB) state.mode = 'sb';
        else state.mode = 'data';
        break;
      case 'option': state.mode = 'data'; break;
      case 'sb': if (b === IAC) state.mode = 'sb-iac'; break;
      case 'sb-iac': state.mode = b === SE ? 'data' : 'sb'; break;
      default: state.mode = 'data';
    }
  }
  return Buffer.from(out);
}

class TcpTransport extends EventEmitter {
  constructor({ host = '127.0.0.1', port = 4000, reconnectMs = 3000 } = {}) {
    super();
    Object.assign(this, { host, port, reconnectMs });
    this.socket = null;
    this.state = { mode: 'data' };
    this.closing = false;
  }

  get name() { return `tcp://${this.host}:${this.port}`; }

  open() {
    this.closing = false;
    this.state = { mode: 'data' };
    const sock = net.createConnection({ host: this.host, port: this.port });
    this.socket = sock;
    sock.on('connect', () => this.emit('open'));
    sock.on('data', (chunk) => {
      const clean = stripTelnet(chunk, this.state);
      if (clean.length) this.emit('data', clean);
    });
    sock.on('error', (err) => this.emit('error', err));
    sock.on('close', () => {
      this.emit('close');
      if (!this.closing) setTimeout(() => this.open(), this.reconnectMs);
    });
  }

  write(text) {
    if (this.socket && !this.socket.destroyed) {
      const raw = Buffer.from(text);
      const escaped = [];
      for (const b of raw) { escaped.push(b); if (b === IAC) escaped.push(IAC); }
      this.socket.write(Buffer.from(escaped));
    }
  }

  close() {
    this.closing = true;
    if (this.socket) this.socket.destroy();
  }
}

module.exports = { TcpTransport, stripTelnet };

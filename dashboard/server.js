const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { Server } = require('socket.io');
const { DeviceService } = require('./src/deviceService');
const { parseCsvLog } = require('./src/protocol');
const { DemoTransport } = require('./src/transports/demoTransport');
const { TcpTransport } = require('./src/transports/tcpTransport');
const { SerialTransport } = require('./src/transports/serialTransport');

function parseArgs(argv) {
  const args = {};
  for (const a of argv) {
    const m = /^--([^=]+)=(.*)$/.exec(a);
    if (m) args[m[1]] = m[2];
  }
  return args;
}

function createTransport(args) {
  switch (args.source || 'demo') {
    case 'tcp':
      return new TcpTransport({ host: args.host || '127.0.0.1', port: Number(args.port || 4000) });
    case 'serial':
      return new SerialTransport({ path: args.serial || 'COM3' });
    case 'demo':
      return new DemoTransport();
    default:
      throw new Error(`Невідоме джерело даних: ${args.source}`);
  }
}

function createApp(device) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(express.text({ type: 'text/*', limit: '2mb' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.use('/vendor', express.static(path.join(__dirname, 'node_modules/chart.js/dist')));
  app.use('/vendor/fonts/mono', express.static(path.join(__dirname, 'node_modules/@fontsource/ibm-plex-mono')));
  app.use('/vendor/fonts/sans', express.static(path.join(__dirname, 'node_modules/@fontsource/ibm-plex-sans')));

  app.get('/api/state', (req, res) => {
    res.json({ status: device.getStatus(), state: device.state, config: device.config });
  });

  app.get('/api/history.csv', (req, res) => {
    res.type('text/csv').attachment('history.csv').send(device.historyCsv());
  });

  app.post('/api/command', (req, res) => {
    try {
      const sent = device.send(req.body?.name, req.body?.value);
      res.json({ ok: true, sent });
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  app.post('/api/import', (req, res) => {
    const text = typeof req.body === 'string' ? req.body : req.body?.text;
    if (!text) return res.status(400).json({ ok: false, error: 'Порожній файл' });
    const result = parseCsvLog(text);
    res.json({ ok: true, rows: result.rows, errors: result.errors });
  });

  return app;
}

function start() {
  const args = parseArgs(process.argv.slice(2));
  const device = new DeviceService(createTransport(args));
  const app = createApp(device);
  const server = http.createServer(app);
  const io = new Server(server);

  for (const ev of ['data', 'config', 'event', 'status', 'records']) {
    device.on(ev, (payload) => io.emit(ev, payload));
  }

  io.on('connection', (socket) => {
    socket.emit('init', {
      status: device.getStatus(), state: device.state, config: device.config,
      history: device.history, events: device.events.slice(0, 30), records: device.records,
    });
    socket.on('command', ({ name, value } = {}, ack) => {
      try {
        const sent = device.send(name, value);
        if (typeof ack === 'function') ack({ ok: true, sent });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });
  });

  const port = Number(args.http || process.env.PORT || 3000);
  server.listen(port, () => {
    console.log(`Smart Light dashboard: http://localhost:${port}  (джерело: ${device.transport.name})`);
  });
  device.start();

  process.on('SIGINT', () => { device.stop(); server.close(); process.exit(0); });
}

start();

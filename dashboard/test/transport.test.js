const test = require('node:test');
const assert = require('node:assert/strict');
const { stripTelnet } = require('../src/transports/tcpTransport');
const { DemoTransport } = require('../src/transports/demoTransport');
const { DeviceService } = require('../src/deviceService');

test('stripTelnet вирізає команди Telnet (RFC 2217)', () => {
  const raw = Buffer.from([255, 251, 1, 36, 79, 75, 255, 250, 44, 1, 0, 255, 240, 13, 10, 255, 255]);
  assert.deepEqual([...stripTelnet(raw)], [36, 79, 75, 13, 10, 255]);
});

test('stripTelnet зберігає стан між частинами потоку', () => {
  const st = { mode: 'data' };
  const a = stripTelnet(Buffer.from([65, 255]), st);
  const b = stripTelnet(Buffer.from([253, 3, 66]), st);
  assert.equal(Buffer.concat([a, b]).toString(), 'AB');
});

test('DeviceService збирає рядки, що надходять частинами', () => {
  const fake = new (require('node:events').EventEmitter)();
  fake.name = 'fake'; fake.open = () => {}; fake.close = () => {}; fake.write = () => {};
  const dev = new DeviceService(fake);
  fake.emit('data', Buffer.from('$D,1797511924,1'));
  fake.emit('data', Buffer.from('00,74,0,1,0,1\r\n$C,0,300,50,70,20,10\r\n'));
  assert.equal(dev.state.lux, 100);
  assert.equal(dev.config.threshold, 300);
  assert.equal(dev.history.length, 1);
});

test('демо-емулятор відповідає на команди як прошивка', async () => {
  const demo = new DemoTransport();
  const dev = new DeviceService(demo);
  demo.emit('open'); dev.connected = true;
  const errors = [];
  dev.on('event', (e) => { if (e.type === 'error') errors.push(e.text); });
  demo.write('MODE MANUAL\nBRIGHT 150\nTHR 400\n');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(dev.config.mode, 'MANUAL');
  assert.equal(dev.config.threshold, 400);
  assert.deepEqual(errors, ['value out of range']);
  demo.close();
});

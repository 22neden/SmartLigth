const test = require('node:test');
const assert = require('node:assert/strict');
const { parseLine, buildCommand, parseCsvLog } = require('../src/protocol');

test('розбір пакета даних $D', () => {
  const m = parseLine('$D,1797511924,100,74,0,1,0,1\r');
  assert.deepEqual(m, { type: 'data', unix: 1797511924, lux: 100, brightness: 74, mode: 'AUTO', lampOn: true, sensorFault: false, sdOk: true });
});

test('розбір налаштувань $C, події $E і запису $R', () => {
  assert.equal(parseLine('$C,1,300,50,50,20,5').mode, 'MANUAL');
  assert.equal(parseLine('$C,1,300,50,50,20,5').interval, 5);
  const e = parseLine('$E,1797512001,3,saved');
  assert.equal(e.name, 'lamp OFF');
  const r = parseLine('$R,29,1797512138,416,50,1,0');
  assert.equal(r.index, 29);
  assert.equal(r.event, 'periodic');
});

test('службові відповіді та помилки', () => {
  assert.equal(parseLine('$OK').type, 'ok');
  assert.deepEqual(parseLine('$ERR,value out of range'), { type: 'error', text: 'value out of range' });
  assert.equal(parseLine('$END').type, 'end');
});

test('некоректні рядки ігноруються', () => {
  assert.equal(parseLine('hello'), null);
  assert.equal(parseLine('$D,1,2'), null);
  assert.equal(parseLine('$D,abc,1,2,3,4,5,6'), null);
  assert.equal(parseLine('$X,1'), null);
  assert.equal(parseLine(undefined), null);
});

test('формування команд із перевіркою меж', () => {
  assert.equal(buildCommand('mode', 'auto'), 'MODE AUTO\n');
  assert.equal(buildCommand('BRIGHT', 50), 'BRIGHT 50\n');
  assert.equal(buildCommand('dump'), 'DUMP\n');
  assert.throws(() => buildCommand('BRIGHT', 150), RangeError);
  assert.throws(() => buildCommand('THR', 10), RangeError);
  assert.throws(() => buildCommand('MODE', 'TURBO'), RangeError);
  assert.throws(() => buildCommand('REBOOT'), Error);
});

test('імпорт LIGHT.CSV з SD-карти', () => {
  const csv = 'datetime;lux;brightness;mode;event\n2026-12-17 12:55:38;416;50;MANUAL;0\nbroken line\n';
  const { rows, errors } = parseCsvLog(csv);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].lux, 416);
  assert.deepEqual(errors, [3]);
});

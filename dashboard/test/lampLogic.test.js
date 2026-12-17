const test = require('node:test');
const assert = require('node:assert/strict');
const { computeTarget, arduinoMap } = require('../src/lampLogic');

const S = { mode: 'AUTO', threshold: 300, hysteresis: 50, manual: 70, minBrightness: 20 };

test('arduinoMap поводиться як map() в Arduino', () => {
  assert.equal(arduinoMap(100, 0, 300, 100, 20), 74);
  assert.equal(arduinoMap(0, 0, 300, 100, 20), 100);
  assert.equal(arduinoMap(300, 0, 300, 100, 20), 20);
});

test('АВТО: світло вдень вимкнене, у темряві вмикається', () => {
  assert.deepEqual(computeTarget(500, S, false), { target: 0, autoOn: false, changed: false });
  assert.deepEqual(computeTarget(100, S, false), { target: 74, autoOn: true, changed: true });
  assert.equal(computeTarget(0, S, false).target, 100);
});

test('АВТО: гістерезис не дає лампі «блимати» біля порогу', () => {
  assert.equal(computeTarget(331, S, true).autoOn, true);
  assert.equal(computeTarget(331, S, true).target, 20);
  assert.equal(computeTarget(331, S, false).autoOn, false);
  assert.deepEqual(computeTarget(351, S, true), { target: 0, autoOn: false, changed: true });
});

test('РУЧНИЙ і ВИМКНЕНО', () => {
  assert.equal(computeTarget(0, { ...S, mode: 'MANUAL' }, true).target, 70);
  assert.equal(computeTarget(0, { ...S, mode: 'OFF' }, true).target, 0);
});

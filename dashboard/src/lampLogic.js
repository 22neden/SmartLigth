function arduinoMap(x, inMin, inMax, outMin, outMax) {
  return Math.trunc(((x - inMin) * (outMax - outMin)) / (inMax - inMin)) + outMin;
}

function constrain(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function computeTarget(lux, s, autoOn) {
  if (s.mode === 'OFF') return { target: 0, autoOn: false, changed: false };
  if (s.mode === 'MANUAL') return { target: s.manual, autoOn: false, changed: false };

  let on = autoOn;
  if (!on && lux < s.threshold) on = true;
  else if (on && lux > s.threshold + s.hysteresis) on = false;

  let target = 0;
  if (on) {
    const l = Math.min(lux, s.threshold);
    target = constrain(arduinoMap(l, 0, s.threshold, 100, s.minBrightness), s.minBrightness, 100);
  }
  return { target, autoOn: on, changed: on !== autoOn };
}

module.exports = { computeTarget, arduinoMap };

#include "LampController.h"

void LampController::begin() {
  pinMode(PIN_LAMP, OUTPUT);
  analogWrite(PIN_LAMP, 0);
}

bool LampController::compute(uint16_t lux, const Settings &s) {
  bool changed = false;

  if (s.mode == MODE_OFF) {
    _target = 0;
    _autoOn = false;
  } else if (s.mode == MODE_MANUAL) {
    _target = s.manualBrightness;
    _autoOn = false;
  } else {
    bool wasOn = _autoOn;
    if (!_autoOn && lux < s.luxThreshold) _autoOn = true;
    else if (_autoOn && lux > (uint32_t)s.luxThreshold + s.hysteresis) _autoOn = false;
    changed = (wasOn != _autoOn);

    if (_autoOn) {
      uint16_t l = lux > s.luxThreshold ? s.luxThreshold : lux;
      long b = map(l, 0, s.luxThreshold, 100, s.minBrightness);
      _target = (uint8_t)constrain(b, s.minBrightness, 100);
    } else {
      _target = 0;
    }
  }
  return changed;
}

void LampController::fade() {
  if (millis() - _lastFade < FADE_STEP_MS) return;
  _lastFade = millis();
  if (_current < _target) _current++;
  else if (_current > _target) _current--;
  else return;
  apply();
}

void LampController::apply() {
  analogWrite(PIN_LAMP, map(_current, 0, 100, 0, 255));
}

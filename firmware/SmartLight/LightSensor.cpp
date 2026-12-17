#include "LightSensor.h"
#include <math.h>

void LightSensor::begin() {
  pinMode(PIN_LIGHT_SENSOR, INPUT);
}

uint16_t LightSensor::adcToLux(int adc) {
  float voltage = adc / 1024.0 * 5.0;
  if (voltage >= 4.99) return 0;
  float resistance = 2000.0 * voltage / (1.0 - voltage / 5.0);
  if (resistance < 1.0) return LUX_MAX;
  float lux = pow(LDR_RL10 * 1e3 * pow(10, LDR_GAMMA) / resistance, 1.0 / LDR_GAMMA);
  if (!isfinite(lux) || lux > LUX_MAX) lux = LUX_MAX;
  return (uint16_t)lux;
}

void LightSensor::update() {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < 8; i++) sum += analogRead(PIN_LIGHT_SENSOR);
  int adc = sum / 8;

  _fault = (adc <= 1 || adc >= 1022);
  _raw = adcToLux(adc);

  if (_first) { _filtered = _raw; _first = false; }
  else _filtered = 0.7 * _filtered + 0.3 * _raw;
}

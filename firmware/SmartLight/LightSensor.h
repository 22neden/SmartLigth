#ifndef LIGHT_SENSOR_H
#define LIGHT_SENSOR_H

#include "Config.h"

class LightSensor {
public:
  void begin();
  void update();
  uint16_t lux() const { return (uint16_t)_filtered; }
  uint16_t rawLux() const { return _raw; }
  bool fault() const { return _fault; }

private:
  float    _filtered = 0;
  uint16_t _raw = 0;
  bool     _first = true;
  bool     _fault = false;
  static uint16_t adcToLux(int adc);
};

#endif

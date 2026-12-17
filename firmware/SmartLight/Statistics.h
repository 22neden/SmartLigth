#ifndef STATISTICS_H
#define STATISTICS_H

#include "Config.h"

class Statistics {
public:
  void reset() { *this = Statistics(); }

  void addSample(uint16_t lux, uint8_t brightness) {
    if (_count == 0 || lux < _minLux) _minLux = lux;
    if (_count == 0 || lux > _maxLux) _maxLux = lux;
    _sumLux += lux;
    _count++;
    if (brightness > 0) _lampOnSec++;
    _energyWs += LAMP_POWER_W * brightness / 100.0;
  }

  uint16_t minLux() const { return _minLux; }
  uint16_t maxLux() const { return _maxLux; }
  uint16_t avgLux() const { return _count ? _sumLux / _count : 0; }
  uint32_t lampOnSec() const { return _lampOnSec; }
  uint32_t uptimeSec() const { return _count; }
  float energyWh() const { return _energyWs / 3600.0; }
  uint8_t savingPercent() const {
    if (_count == 0) return 0;
    float full = LAMP_POWER_W * _count;
    return (uint8_t)(100.0 * (1.0 - _energyWs / full));
  }

private:
  uint16_t _minLux = 0, _maxLux = 0;
  uint32_t _sumLux = 0, _count = 0, _lampOnSec = 0;
  float _energyWs = 0;
};

#endif

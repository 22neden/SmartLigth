#ifndef LAMP_CONTROLLER_H
#define LAMP_CONTROLLER_H

#include "Config.h"
#include "Types.h"

class LampController {
public:
  void begin();
  bool compute(uint16_t lux, const Settings &s);
  void fade();
  uint8_t brightness() const { return _current; }
  uint8_t target() const { return _target; }
  bool isOn() const { return _current > 0; }
  bool autoActive() const { return _autoOn; }

private:
  uint8_t _current = 0;
  uint8_t _target  = 0;
  bool    _autoOn  = false;
  unsigned long _lastFade = 0;
  void apply();
};

#endif

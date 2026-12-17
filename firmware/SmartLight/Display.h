#ifndef DISPLAY_H
#define DISPLAY_H

#include <LiquidCrystal_I2C.h>
#include <RTClib.h>
#include "Config.h"
#include "Types.h"
#include "Statistics.h"

class Display {
public:
  Display();
  void begin();
  void showMain(uint16_t lux, uint8_t brightness, const Settings &s,
                const DateTime &now, bool sdOk, bool sensorFault);
  void showStats(const Statistics &st);
  void showSettings(const Settings &s, uint8_t selected);
  void showLog(const LogRecord *r, uint32_t index, uint32_t total, bool sdOk);
  void showMessage(const char *line1, const char *line2);

private:
  LiquidCrystal_I2C _lcd;
  void line(uint8_t row, const char *text);
};

#endif

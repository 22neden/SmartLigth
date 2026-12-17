#include "Display.h"

static const char *eventName(uint8_t e) {
  switch (e) {
    case EVT_PERIODIC: return "periodic";
    case EVT_MODE:     return "mode change";
    case EVT_LAMP_ON:  return "lamp ON";
    case EVT_LAMP_OFF: return "lamp OFF";
    case EVT_BOOT:     return "system start";
    default:           return "?";
  }
}

Display::Display() : _lcd(LCD_I2C_ADDR, LCD_COLS, LCD_ROWS) {}

void Display::begin() {
  _lcd.init();
  _lcd.backlight();
}

void Display::line(uint8_t row, const char *text) {
  char buf[LCD_COLS + 1];
  uint8_t i = 0;
  for (; i < LCD_COLS && text[i]; i++) buf[i] = text[i];
  for (; i < LCD_COLS; i++) buf[i] = ' ';
  buf[LCD_COLS] = '\0';
  _lcd.setCursor(0, row);
  _lcd.print(buf);
}

void Display::showMain(uint16_t lux, uint8_t brightness, const Settings &s,
                       const DateTime &now, bool sdOk, bool sensorFault) {
  char b[24];
  if (sensorFault) snprintf(b, sizeof(b), "Light: SENSOR ERROR");
  else             snprintf(b, sizeof(b), "Light: %5u lx", lux);
  line(0, b);

  char bar[11];
  uint8_t filled = (brightness + 5) / 10;
  for (uint8_t i = 0; i < 10; i++) bar[i] = i < filled ? '#' : '.';
  bar[10] = '\0';
  snprintf(b, sizeof(b), "Lamp:%3u%% %s", brightness, bar);
  line(1, b);

  if (s.mode == MODE_MANUAL) snprintf(b, sizeof(b), "Mode: MANUAL %3u%%", s.manualBrightness);
  else if (s.mode == MODE_AUTO) snprintf(b, sizeof(b), "Mode: AUTO  <%u lx", s.luxThreshold);
  else snprintf(b, sizeof(b), "Mode: OFF");
  line(2, b);

  snprintf(b, sizeof(b), "%02d:%02d:%02d   SD:%s", now.hour(), now.minute(), now.second(),
           sdOk ? "OK " : "ERR");
  line(3, b);
}

void Display::showStats(const Statistics &st) {
  char b[24];
  snprintf(b, sizeof(b), "Min/Max:%5u/%5u", st.minLux(), st.maxLux());
  line(0, b);
  snprintf(b, sizeof(b), "Avg light: %5u lx", st.avgLux());
  line(1, b);
  uint32_t t = st.lampOnSec();
  snprintf(b, sizeof(b), "Lamp on: %02lu:%02lu:%02lu", t / 3600, (t / 60) % 60, t % 60);
  line(2, b);
  char e[8];
  dtostrf(st.energyWh(), 5, 2, e);
  snprintf(b, sizeof(b), "E:%sWh save%3u%%", e, st.savingPercent());
  line(3, b);
}

void Display::showSettings(const Settings &s, uint8_t sel) {
  char b[24];
  snprintf(b, sizeof(b), "%c1 Threshold:%4ulx", sel == 0 ? '>' : ' ', s.luxThreshold);
  line(0, b);
  snprintf(b, sizeof(b), "%c2 Hysteresis:%3ulx", sel == 1 ? '>' : ' ', s.hysteresis);
  line(1, b);
  snprintf(b, sizeof(b), "%c3 Min bright:%3u%%", sel == 2 ? '>' : ' ', s.minBrightness);
  line(2, b);
  snprintf(b, sizeof(b), "%c4 Log every:%4us", sel == 3 ? '>' : ' ', s.logInterval);
  line(3, b);
}

void Display::showLog(const LogRecord *r, uint32_t index, uint32_t total, bool sdOk) {
  char b[24];
  if (!sdOk) { showMessage("SD card error", "Log unavailable"); return; }
  if (total == 0 || r == nullptr) { showMessage("Log is empty", ""); return; }
  snprintf(b, sizeof(b), "Log %lu/%lu", index + 1, total);
  line(0, b);
  DateTime t(r->unixTime);
  snprintf(b, sizeof(b), "%02d.%02d %02d:%02d:%02d", t.day(), t.month(), t.hour(), t.minute(), t.second());
  line(1, b);
  snprintf(b, sizeof(b), "Lux:%5u Lamp:%3u%%", r->lux, r->brightness);
  line(2, b);
  snprintf(b, sizeof(b), "%-6s %s", modeName(r->mode), eventName(r->event));
  line(3, b);
}

void Display::showMessage(const char *l1, const char *l2) {
  line(0, "");
  line(1, l1);
  line(2, l2);
  line(3, "");
}

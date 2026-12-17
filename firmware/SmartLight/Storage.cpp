#include "Storage.h"
#include <RTClib.h>

bool Storage::begin() {
  _ok = SD.begin(PIN_SD_CS);
  if (_ok) writeCsvHeaderIfNeeded();
  return _ok;
}

void Storage::retryIfNeeded() {
  if (_ok || millis() - _lastRetry < SD_RETRY_MS) return;
  _lastRetry = millis();
  begin();
}

void Storage::defaults(Settings &s) {
  s.magic = SETTINGS_MAGIC;
  s.version = SETTINGS_VERSION;
  s.luxThreshold = 300;
  s.hysteresis = 50;
  s.manualBrightness = 70;
  s.minBrightness = 20;
  s.mode = MODE_AUTO;
  s.logInterval = 10;
  s.crc = 0;
}

bool Storage::loadSettings(Settings &s) {
  defaults(s);
  if (!_ok) return false;
  File f = SD.open(FILE_CONFIG, FILE_READ);
  if (!f) return false;
  Settings tmp;
  size_t n = f.read((uint8_t *)&tmp, sizeof(tmp));
  f.close();
  if (n != sizeof(tmp) || tmp.magic != SETTINGS_MAGIC || tmp.version != SETTINGS_VERSION) return false;
  if (crc8((uint8_t *)&tmp, sizeof(tmp) - 1) != tmp.crc) return false;
  if (tmp.mode > MODE_OFF || tmp.manualBrightness > 100 || tmp.logInterval < 2) return false;
  s = tmp;
  return true;
}

bool Storage::saveSettings(Settings &s) {
  if (!_ok) return false;
  s.crc = crc8((uint8_t *)&s, sizeof(s) - 1);
  SD.remove(FILE_CONFIG);
  File f = SD.open(FILE_CONFIG, FILE_WRITE);
  if (!f) { _ok = false; return false; }
  size_t n = f.write((const uint8_t *)&s, sizeof(s));
  f.close();
  return n == sizeof(s);
}

void Storage::writeCsvHeaderIfNeeded() {
  if (SD.exists(FILE_LOG_CSV)) return;
  File f = SD.open(FILE_LOG_CSV, FILE_WRITE);
  if (f) { f.println(F("datetime;lux;brightness;mode;event")); f.close(); }
}

bool Storage::append(const LogRecord &rIn) {
  if (!_ok) return false;
  LogRecord r = rIn;
  r.crc = crc8((uint8_t *)&r, sizeof(r) - 1);

  File f = SD.open(FILE_LOG_DAT, FILE_WRITE);
  if (!f) { _ok = false; return false; }
  f.write((const uint8_t *)&r, sizeof(r));
  f.close();

  File c = SD.open(FILE_LOG_CSV, FILE_WRITE);
  if (c) {
    DateTime t(r.unixTime);
    char line[56];
    snprintf(line, sizeof(line), "%04d-%02d-%02d %02d:%02d:%02d;%u;%u;%s;%u",
             t.year(), t.month(), t.day(), t.hour(), t.minute(), t.second(),
             r.lux, r.brightness, modeName(r.mode), r.event);
    c.println(line);
    c.close();
  }
  return true;
}

uint32_t Storage::count() {
  if (!_ok) return 0;
  File f = SD.open(FILE_LOG_DAT, FILE_READ);
  if (!f) return 0;
  uint32_t n = f.size() / sizeof(LogRecord);
  f.close();
  return n;
}

bool Storage::read(uint32_t index, LogRecord &r) {
  if (!_ok) return false;
  File f = SD.open(FILE_LOG_DAT, FILE_READ);
  if (!f) return false;
  bool good = f.seek(index * sizeof(LogRecord)) &&
              f.read((uint8_t *)&r, sizeof(r)) == sizeof(r);
  f.close();
  return good && crc8((uint8_t *)&r, sizeof(r) - 1) == r.crc;
}

bool Storage::clear() {
  if (!_ok) return false;
  SD.remove(FILE_LOG_DAT);
  SD.remove(FILE_LOG_CSV);
  writeCsvHeaderIfNeeded();
  return true;
}

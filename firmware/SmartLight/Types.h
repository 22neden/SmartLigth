#ifndef TYPES_H
#define TYPES_H

#include <Arduino.h>

enum LightMode : uint8_t {
  MODE_AUTO   = 0,
  MODE_MANUAL = 1,
  MODE_OFF    = 2
};

enum Screen : uint8_t {
  SCREEN_MAIN = 0,
  SCREEN_STATS,
  SCREEN_SETTINGS,
  SCREEN_LOG,
  SCREEN_COUNT
};

enum EventType : uint8_t {
  EVT_PERIODIC = 0,
  EVT_MODE     = 1,
  EVT_LAMP_ON  = 2,
  EVT_LAMP_OFF = 3,
  EVT_BOOT     = 4
};

struct __attribute__((packed)) Settings {
  uint16_t magic;
  uint8_t  version;
  uint16_t luxThreshold;
  uint16_t hysteresis;
  uint8_t  manualBrightness;
  uint8_t  minBrightness;
  uint8_t  mode;
  uint16_t logInterval;
  uint8_t  crc;
};

#define SETTINGS_MAGIC    0x534C
#define SETTINGS_VERSION  1

struct __attribute__((packed)) LogRecord {
  uint32_t unixTime;
  uint16_t lux;
  uint8_t  brightness;
  uint8_t  mode;
  uint8_t  event;
  uint8_t  reserved;
  uint8_t  crc;
};

inline uint8_t crc8(const uint8_t *data, size_t len) {
  uint8_t crc = 0;
  for (size_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (uint8_t b = 0; b < 8; b++)
      crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x07) : (uint8_t)(crc << 1);
  }
  return crc;
}

inline const char *modeName(uint8_t m) {
  switch (m) {
    case MODE_AUTO:   return "AUTO";
    case MODE_MANUAL: return "MANUAL";
    case MODE_OFF:    return "OFF";
    default:          return "?";
  }
}

#endif

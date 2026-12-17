#ifndef STORAGE_H
#define STORAGE_H

#include <SD.h>
#include "Config.h"
#include "Types.h"

class Storage {
public:
  bool begin();
  bool ok() const { return _ok; }
  void retryIfNeeded();

  static void defaults(Settings &s);
  bool loadSettings(Settings &s);
  bool saveSettings(Settings &s);

  bool append(const LogRecord &r);
  uint32_t count();
  bool read(uint32_t index, LogRecord &r);
  bool clear();

private:
  bool _ok = false;
  unsigned long _lastRetry = 0;
  void writeCsvHeaderIfNeeded();
};

#endif

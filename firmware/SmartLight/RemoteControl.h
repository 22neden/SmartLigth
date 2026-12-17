#ifndef REMOTE_CONTROL_H
#define REMOTE_CONTROL_H

#include "Config.h"

enum RemoteCmd : uint8_t {
  CMD_NONE = 0,
  CMD_POWER,
  CMD_MODE,
  CMD_PLUS,
  CMD_MINUS,
  CMD_NEXT,
  CMD_PREV,
  CMD_OK,
  CMD_BACK,
  CMD_CLEAR,
  CMD_FULL,
  CMD_DIGIT
};

class RemoteControl {
public:
  void begin();
  RemoteCmd poll(uint8_t &digit);

private:
  static RemoteCmd decode(uint8_t code, uint8_t &digit);
};

#endif

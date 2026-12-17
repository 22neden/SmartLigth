#include "RemoteControl.h"
#include <IRremote.hpp>

void RemoteControl::begin() {
  IrReceiver.begin(PIN_IR_RECEIVER);
}

RemoteCmd RemoteControl::poll(uint8_t &digit) {
  if (!IrReceiver.decode()) return CMD_NONE;
  uint8_t code = IrReceiver.decodedIRData.command;
  bool repeat = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
  IrReceiver.resume();
  if (repeat) return CMD_NONE;
  return decode(code, digit);
}

RemoteCmd RemoteControl::decode(uint8_t code, uint8_t &digit) {
  switch (code) {
    case 162: return CMD_POWER;
    case 226: return CMD_MODE;
    case 2:   return CMD_PLUS;
    case 152: return CMD_MINUS;
    case 144: return CMD_NEXT;
    case 224: return CMD_PREV;
    case 168: return CMD_OK;
    case 194: return CMD_BACK;
    case 176: return CMD_CLEAR;
    case 34:  return CMD_FULL;
    case 104: digit = 0; return CMD_DIGIT;
    case 48:  digit = 1; return CMD_DIGIT;
    case 24:  digit = 2; return CMD_DIGIT;
    case 122: digit = 3; return CMD_DIGIT;
    case 16:  digit = 4; return CMD_DIGIT;
    case 56:  digit = 5; return CMD_DIGIT;
    case 90:  digit = 6; return CMD_DIGIT;
    case 66:  digit = 7; return CMD_DIGIT;
    case 74:  digit = 8; return CMD_DIGIT;
    case 82:  digit = 9; return CMD_DIGIT;
    default:  return CMD_NONE;
  }
}

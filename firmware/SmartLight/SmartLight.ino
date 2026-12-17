#include <Wire.h>
#include <RTClib.h>
#include "Config.h"
#include "Types.h"
#include "LightSensor.h"
#include "LampController.h"
#include "Storage.h"
#include "Display.h"
#include "RemoteControl.h"
#include "Statistics.h"

LightSensor    sensor;
LampController lamp;
Storage        storage;
Display        display;
RemoteControl  remote;
Statistics     stats;
RTC_DS1307     rtc;

Settings settings;
bool     rtcOk = false;
uint8_t  prevMode = MODE_AUTO;
Screen   screen = SCREEN_MAIN;
uint8_t  settingsSel = 0;
bool     settingsDirty = false;
uint32_t logIndex = 0, logTotal = 0;
LogRecord logRec;
bool     logRecOk = false;
bool     clearArmed = false;
unsigned long clearArmedAt = 0;

unsigned long tSensor = 0, tDisplay = 0, tReport = 0, tSecond = 0, tLog = 0;
unsigned long messageUntil = 0;

char serialBuf[SERIAL_LINE_MAX];
uint8_t serialLen = 0;

DateTime nowTime();
void message(const char *l1, const char *l2);
void sendData();
void sendConfig();
void logEvent(EventType e);
void saveSettings();
void setMode(uint8_t m);
void setManual(uint8_t brightness);
void changeSetting(int dir);
void loadLogRecord();
void openScreen(Screen s);
void handleRemote(RemoteCmd cmd, uint8_t digit);
bool setParam(const char *name, long v);
void handleLine(char *line);
void pollSerial();
void refreshDisplay();

DateTime nowTime() {
  static uint32_t lastGood = 0;
  static unsigned long lastGoodMs = 0;
  if (rtcOk) {
    DateTime t = rtc.now();
    if (t.isValid() && t.year() >= 2024 && t.year() < 2100) {
      lastGood = t.unixtime();
      lastGoodMs = millis();
      return t;
    }
  }
  if (lastGood) return DateTime(lastGood + (millis() - lastGoodMs) / 1000);
  return DateTime(F(__DATE__), F(__TIME__)) + TimeSpan(millis() / 1000);
}

void message(const char *l1, const char *l2) {
  display.showMessage(l1, l2);
  messageUntil = millis() + MESSAGE_TIME_MS;
}

void sendData() {
  Serial.print(F("$D,"));
  Serial.print(nowTime().unixtime()); Serial.print(',');
  Serial.print(sensor.lux());         Serial.print(',');
  Serial.print(lamp.brightness());    Serial.print(',');
  Serial.print(settings.mode);        Serial.print(',');
  Serial.print(lamp.isOn() ? 1 : 0);  Serial.print(',');
  Serial.print(sensor.fault() ? 1 : 0); Serial.print(',');
  Serial.println(storage.ok() ? 1 : 0);
}

void sendConfig() {
  Serial.print(F("$C,"));
  Serial.print(settings.mode);             Serial.print(',');
  Serial.print(settings.luxThreshold);     Serial.print(',');
  Serial.print(settings.hysteresis);       Serial.print(',');
  Serial.print(settings.manualBrightness); Serial.print(',');
  Serial.print(settings.minBrightness);    Serial.print(',');
  Serial.println(settings.logInterval);
}

void logEvent(EventType e) {
  LogRecord r;
  r.unixTime = nowTime().unixtime();
  r.lux = sensor.lux();
  r.brightness = lamp.target();
  r.mode = settings.mode;
  r.event = e;
  r.reserved = 0;
  bool ok = storage.append(r);
  if (e != EVT_PERIODIC) {
    Serial.print(F("$E,")); Serial.print(r.unixTime); Serial.print(',');
    Serial.print(e); Serial.print(',');
    Serial.println(ok ? F("saved") : F("not saved: SD error"));
  }
}

void saveSettings() {
  if (storage.saveSettings(settings)) {
    settingsDirty = false;
    message("Settings saved", "to SD card");
  } else {
    message("SD card error!", "Settings NOT saved");
  }
  sendConfig();
}

void setMode(uint8_t m) {
  if (m > MODE_OFF || m == settings.mode) return;
  if (settings.mode != MODE_OFF) prevMode = settings.mode;
  settings.mode = m;
  lamp.compute(sensor.lux(), settings);
  logEvent(EVT_MODE);
  storage.saveSettings(settings);
  sendConfig();
  char l2[21];
  snprintf(l2, sizeof(l2), "Mode: %s", modeName(m));
  message("Mode changed", l2);
}

void setManual(uint8_t brightness) {
  settings.manualBrightness = brightness;
  if (settings.mode != MODE_MANUAL) setMode(MODE_MANUAL);
  else { storage.saveSettings(settings); sendConfig(); }
}

void changeSetting(int dir) {
  switch (settingsSel) {
    case 0: settings.luxThreshold = constrain((int)settings.luxThreshold + dir * 25, 25, 2000); break;
    case 1: settings.hysteresis   = constrain((int)settings.hysteresis + dir * 10, 0, 500);   break;
    case 2: settings.minBrightness = constrain((int)settings.minBrightness + dir * 5, 0, 90); break;
    case 3: settings.logInterval  = constrain((long)settings.logInterval + dir * 5, 5, 3600); break;
  }
  settingsDirty = true;
}

void loadLogRecord() {
  logRecOk = logTotal > 0 && storage.read(logIndex, logRec);
}

void openScreen(Screen s) {
  if (screen == SCREEN_SETTINGS && s != SCREEN_SETTINGS && settingsDirty) saveSettings();
  screen = s;
  clearArmed = false;
  if (s == SCREEN_LOG) {
    logTotal = storage.count();
    logIndex = logTotal ? logTotal - 1 : 0;
    loadLogRecord();
  }
  tDisplay = 0;
}

void handleRemote(RemoteCmd cmd, uint8_t digit) {
  messageUntil = 0;
  switch (cmd) {
    case CMD_POWER:
      if (settings.mode != MODE_OFF) setMode(MODE_OFF);
      else setMode(prevMode);
      break;

    case CMD_MODE:
      setMode((settings.mode + 1) % 3);
      break;

    case CMD_PLUS:
    case CMD_MINUS: {
      int dir = (cmd == CMD_PLUS) ? 1 : -1;
      if (screen == SCREEN_SETTINGS) changeSetting(dir);
      else if (screen == SCREEN_MAIN && settings.mode == MODE_MANUAL)
        setManual(constrain((int)settings.manualBrightness + dir * 10, 0, 100));
      else if (screen == SCREEN_MAIN && settings.mode == MODE_AUTO) {
        settings.luxThreshold = constrain((int)settings.luxThreshold + dir * 25, 25, 2000);
        storage.saveSettings(settings);
        sendConfig();
      }
      break;
    }

    case CMD_NEXT:
    case CMD_PREV: {
      int dir = (cmd == CMD_NEXT) ? 1 : -1;
      if (screen == SCREEN_LOG && logTotal > 0) {
        if (dir < 0 && logIndex > 0) logIndex--;
        else if (dir > 0 && logIndex + 1 < logTotal) logIndex++;
        loadLogRecord();
      } else {
        openScreen((Screen)((screen + SCREEN_COUNT + dir) % SCREEN_COUNT));
      }
      break;
    }

    case CMD_OK:
      saveSettings();
      break;

    case CMD_BACK:
      openScreen(SCREEN_MAIN);
      break;

    case CMD_CLEAR:
      if (screen == SCREEN_STATS) {
        stats.reset();
        message("Statistics", "cleared");
      } else if (screen == SCREEN_LOG) {
        if (clearArmed && millis() - clearArmedAt < 3000) {
          clearArmed = false;
          message(storage.clear() ? "Log cleared" : "SD card error!", "");
          openScreen(SCREEN_LOG);
        } else {
          clearArmed = true;
          clearArmedAt = millis();
          message("Clear log?", "Press C again");
        }
      }
      break;

    case CMD_FULL:
      setManual(100);
      break;

    case CMD_DIGIT:
      if (screen == SCREEN_SETTINGS) {
        if (digit >= 1 && digit <= 4) settingsSel = digit - 1;
      } else {
        setManual(digit * 10);
      }
      break;

    default:
      break;
  }
  tDisplay = 0;
}

bool setParam(const char *name, long v) {
  if (!strcmp(name, "BRIGHT") && v >= 0 && v <= 100) { setManual(v); return true; }
  if (!strcmp(name, "THR")  && v >= 25 && v <= 2000) { settings.luxThreshold = v; }
  else if (!strcmp(name, "HYST") && v >= 0 && v <= 500) { settings.hysteresis = v; }
  else if (!strcmp(name, "MINB") && v >= 0 && v <= 90)  { settings.minBrightness = v; }
  else if (!strcmp(name, "INT")  && v >= 5 && v <= 3600) { settings.logInterval = v; }
  else return false;
  storage.saveSettings(settings);
  sendConfig();
  return true;
}

void handleLine(char *line) {
  for (char *p = line; *p; p++) *p = toupper(*p);
  char *cmd = strtok(line, " ");
  char *arg = strtok(NULL, " ");
  if (!cmd) return;

  if (!strcmp(cmd, "GET"))       { sendData(); return; }
  if (!strcmp(cmd, "CFG"))       { sendConfig(); return; }
  if (!strcmp(cmd, "HELP")) {
    Serial.println(F("$I,Commands: GET CFG MODE AUTO|MANUAL|OFF BRIGHT n THR n HYST n MINB n INT n DUMP CLEAR TIME unix"));
    return;
  }
  if (!strcmp(cmd, "MODE") && arg) {
    if (!strcmp(arg, "AUTO")) setMode(MODE_AUTO);
    else if (!strcmp(arg, "MANUAL")) setMode(MODE_MANUAL);
    else if (!strcmp(arg, "OFF")) setMode(MODE_OFF);
    else { Serial.println(F("$ERR,bad mode")); return; }
    Serial.println(F("$OK")); return;
  }
  if (!strcmp(cmd, "DUMP")) {
    uint32_t n = storage.count();
    LogRecord r;
    for (uint32_t i = 0; i < n; i++) {
      if (!storage.read(i, r)) continue;
      Serial.print(F("$R,")); Serial.print(i); Serial.print(',');
      Serial.print(r.unixTime); Serial.print(','); Serial.print(r.lux); Serial.print(',');
      Serial.print(r.brightness); Serial.print(','); Serial.print(r.mode); Serial.print(',');
      Serial.println(r.event);
    }
    Serial.println(F("$END"));
    return;
  }
  if (!strcmp(cmd, "CLEAR")) {
    Serial.println(storage.clear() ? F("$OK") : F("$ERR,SD error"));
    return;
  }
  if (!strcmp(cmd, "TIME") && arg) {
    uint32_t t = strtoul(arg, NULL, 10);
    if (rtcOk && t > 1600000000UL) { rtc.adjust(DateTime(t)); Serial.println(F("$OK")); }
    else Serial.println(F("$ERR,bad time"));
    return;
  }
  if (arg) {
    char *end;
    long v = strtol(arg, &end, 10);
    if (*end == '\0' && setParam(cmd, v)) { Serial.println(F("$OK")); return; }
    Serial.println(F("$ERR,value out of range"));
    return;
  }
  Serial.println(F("$ERR,unknown command"));
}

void pollSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      serialBuf[serialLen] = '\0';
      if (serialLen) handleLine(serialBuf);
      serialLen = 0;
    } else if (serialLen < SERIAL_LINE_MAX - 1) {
      serialBuf[serialLen++] = c;
    } else {
      serialLen = 0;
      Serial.println(F("$ERR,line too long"));
    }
  }
}

void refreshDisplay() {
  if (millis() < messageUntil) return;
  if (millis() - tDisplay < DISPLAY_PERIOD_MS && tDisplay != 0) return;
  tDisplay = millis();
  switch (screen) {
    case SCREEN_MAIN:
      display.showMain(sensor.lux(), lamp.brightness(), settings, nowTime(),
                       storage.ok(), sensor.fault());
      break;
    case SCREEN_STATS:    display.showStats(stats); break;
    case SCREEN_SETTINGS: display.showSettings(settings, settingsSel); break;
    case SCREEN_LOG:      display.showLog(logRecOk ? &logRec : nullptr, logIndex, logTotal, storage.ok()); break;
    default: break;
  }
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  Wire.begin();
  display.begin();
  display.showMessage("Smart Light v" FIRMWARE_VERSION, "Starting...");

  sensor.begin();
  lamp.begin();
  remote.begin();

  rtcOk = rtc.begin();
  if (rtcOk && !rtc.isrunning()) rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));

  if (!storage.begin()) {
    message("SD card error!", "Working without log");
    Serial.println(F("$I,SD card not found"));
  }
  if (!storage.loadSettings(settings)) {
    storage.saveSettings(settings);
    Serial.println(F("$I,default settings"));
  }
  prevMode = settings.mode == MODE_OFF ? MODE_AUTO : settings.mode;

  sensor.update();
  lamp.compute(sensor.lux(), settings);
  logEvent(EVT_BOOT);
  Serial.println(F("$I,Smart Light ready"));
  sendConfig();
  delay(800);
}

void loop() {
  unsigned long now = millis();

  if (now - tSensor >= SENSOR_PERIOD_MS) {
    tSensor = now;
    sensor.update();
    if (lamp.compute(sensor.lux(), settings))
      logEvent(lamp.autoActive() ? EVT_LAMP_ON : EVT_LAMP_OFF);
  }
  lamp.fade();

  uint8_t digit = 0;
  RemoteCmd cmd = remote.poll(digit);
  if (cmd != CMD_NONE) handleRemote(cmd, digit);
  pollSerial();

  if (now - tSecond >= REPORT_PERIOD_MS) {
    tSecond = now;
    stats.addSample(sensor.lux(), lamp.brightness());
    sendData();
  }

  if (now - tLog >= (unsigned long)settings.logInterval * 1000UL) {
    tLog = now;
    logEvent(EVT_PERIODIC);
  }

  storage.retryIfNeeded();
  refreshDisplay();
}

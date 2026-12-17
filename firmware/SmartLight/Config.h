#ifndef CONFIG_H
#define CONFIG_H

#include <Arduino.h>

#define FIRMWARE_VERSION   "1.0"

#define PIN_LIGHT_SENSOR   A0
#define PIN_LAMP           6
#define PIN_IR_RECEIVER    2
#define PIN_SD_CS          53

#define LCD_I2C_ADDR       0x27
#define LCD_COLS           20
#define LCD_ROWS           4

#define SENSOR_PERIOD_MS   200UL
#define FADE_STEP_MS       15UL
#define DISPLAY_PERIOD_MS  500UL
#define REPORT_PERIOD_MS   1000UL
#define SD_RETRY_MS        30000UL
#define MESSAGE_TIME_MS    1500UL

#define FILE_LOG_DAT       "LIGHT.DAT"
#define FILE_LOG_CSV       "LIGHT.CSV"
#define FILE_CONFIG        "CONFIG.DAT"

#define LDR_GAMMA          0.7
#define LDR_RL10           50.0
#define LUX_MAX            10000

#define LAMP_POWER_W       10.0

#define SERIAL_BAUD        115200
#define SERIAL_LINE_MAX    40

#endif

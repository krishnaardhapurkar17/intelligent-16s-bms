#pragma once

// STM32G474VET3 package pin number to package pad mapping.
// Source: hardware/tools/bmsgen/stm32g474v_pins.txt and MCU_PINS.
namespace bms::pin {

inline constexpr int kStackAdc = 20;
inline constexpr int kLinkAdc = 21;
inline constexpr int kHall1Adc = 22;
inline constexpr int kHall2Adc = 25;
inline constexpr int kLtcCsN = 26;
inline constexpr int kLtcSck = 27;
inline constexpr int kLtcMiso = 28;
inline constexpr int kLtcMosi = 29;
inline constexpr int kNtcBoardAdc = 32;
inline constexpr int kNtcExt1Adc = 33;
inline constexpr int kBqResetShutdown = 34;
inline constexpr int kBqDfetOff = 91;
inline constexpr int kBqAlert = 92;
inline constexpr int kBqDsg = 93;
inline constexpr int kBqChg = 94;
inline constexpr int kPermitMain = 96;
inline constexpr int kWatchdogWdi = 47;
inline constexpr int kNtcExt2Adc = 50;
inline constexpr int kCan2Rx = 51;
inline constexpr int kCan2Tx = 52;
inline constexpr int kPermitCharge = 53;
inline constexpr int kWakeButton = 54;
inline constexpr int kBqScl = 67;
inline constexpr int kBqSda = 68;
inline constexpr int kMemSck = 79;
inline constexpr int kMemMiso = 80;
inline constexpr int kMemMosi = 81;
inline constexpr int kCan1Rx = 82;
inline constexpr int kCan1Tx = 83;
inline constexpr int kFlashCsN = 84;
inline constexpr int kFramCsN = 85;
inline constexpr int kRs485De = 86;
inline constexpr int kRs485Tx = 87;
inline constexpr int kRs485Rx = 88;
inline constexpr int kCan1Term = 89;
inline constexpr int kCan2Term = 57;
inline constexpr int kCan1Stb = 58;
inline constexpr int kCan2Stb = 65;
inline constexpr int kCan2En = 66;

} // namespace bms::pin

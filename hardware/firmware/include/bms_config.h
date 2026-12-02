#pragma once

#include <cstddef>
#include <cstdint>

namespace bms {

inline constexpr std::size_t kCellCount = 16;
inline constexpr std::uint32_t kLoopPeriodMs = 10U;
inline constexpr std::uint32_t kMeasurementPeriodMs = 100U;
inline constexpr std::uint32_t kPrechargeTimeoutMs = 5000U;

inline constexpr float kUndervoltageV = 2.0f;
inline constexpr float kOvervoltageV = 3.6f;
inline constexpr float kOvercurrentA = 100.0f;
inline constexpr float kOvertemperatureC = 65.0f;
inline constexpr float kPrechargeDeltaV = 2.0f;
inline constexpr float kBalancingStartDeltaV = 0.015f;
inline constexpr float kBalancingStopDeltaV = 0.005f;
inline constexpr float kBalancingMaxTemperatureC = 45.0f;

} // namespace bms

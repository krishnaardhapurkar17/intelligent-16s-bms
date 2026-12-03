#pragma once

#include <array>

namespace bms::ai {

struct SocFeatures {
    float voltageV;
    float temperatureC;
    float dvDt;
    float rollingMeanVoltageV;
    float rollingStdVoltageV;
    float elapsedSeconds;
    float capacityRemovedAh;
};

struct SohFeatures {
    float cumulativeCycles;
    float pulseResistanceOhmMean;
    float pulseSocCount;
};

struct RulFeatures {
    float cumulativeCycles;
    float sohPercent;
    float sohFadePercentPer1000Cycles;
};

// Returns false for non-finite inputs or invalid model traversal.
// SOC is the compact GBT model only, not the larger RF+GBT ensemble.
bool predictLfpSoc(const SocFeatures& features, float& socFraction);
bool predictLfpSoh(const SohFeatures& features, float& sohPercent);
bool predictLfpRul(const RulFeatures& features, float& remainingCycles);

} // namespace bms::ai

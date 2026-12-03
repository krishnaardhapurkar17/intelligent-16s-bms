#include "ai_models.h"

#include "ai_model_data.h"

#include <cmath>
#include <cstddef>
#include <cstdint>

namespace bms::ai {
namespace {

constexpr std::uint32_t kChildMask = 0x7FFU;
constexpr std::uint32_t kFeatureShift = 22U;

bool finite(const SocFeatures& features) {
    return std::isfinite(features.voltageV) &&
           std::isfinite(features.temperatureC) &&
           std::isfinite(features.dvDt) &&
           std::isfinite(features.rollingMeanVoltageV) &&
           std::isfinite(features.rollingStdVoltageV) &&
           std::isfinite(features.elapsedSeconds) &&
           std::isfinite(features.capacityRemovedAh);
}

bool finite(const SohFeatures& features) {
    return std::isfinite(features.cumulativeCycles) &&
           std::isfinite(features.pulseResistanceOhmMean) &&
           std::isfinite(features.pulseSocCount);
}

bool finite(const RulFeatures& features) {
    return std::isfinite(features.cumulativeCycles) &&
           std::isfinite(features.sohPercent) &&
           std::isfinite(features.sohFadePercentPer1000Cycles);
}

template <bool IsGradientBoosting, std::size_t FeatureCount,
          std::size_t TreeCount>
bool predictTrees(const data::Node (&nodes)[],
                  const data::Tree (&trees)[TreeCount],
                  const std::array<float, FeatureCount>& features,
                  float initialOrBias,
                  float learningRate,
                  float& prediction) {
    float sum = 0.0f;
    for (const data::Tree& tree : trees) {
        std::uint32_t nodeIndex = 0U;
        bool reachedLeaf = false;
        for (std::uint16_t step = 0U; step < tree.nodeCount; ++step) {
            if (nodeIndex >= tree.nodeCount) {
                return false;
            }
            const data::Node& node = nodes[tree.offset + nodeIndex];
            const std::uint32_t left = node.branch & kChildMask;
            const std::uint32_t right = (node.branch >> 11U) & kChildMask;
            if (left == 0U && right == 0U) {
                sum += node.value;
                reachedLeaf = true;
                break;
            }
            const std::uint32_t featureIndex =
                (node.branch >> kFeatureShift) & 0x7U;
            if (left == 0U || right == 0U ||
                featureIndex == 0U || featureIndex > FeatureCount) {
                return false;
            }
            const std::uint32_t child =
                features[featureIndex - 1U] < node.value ? left : right;
            nodeIndex = child - 1U;
        }
        if (!reachedLeaf) {
            return false;
        }
    }
    if constexpr (IsGradientBoosting) {
        prediction = initialOrBias + learningRate * sum;
    } else {
        prediction = initialOrBias + sum / static_cast<float>(TreeCount);
    }
    return std::isfinite(prediction);
}

} // namespace

bool predictLfpSoc(const SocFeatures& input, float& socFraction) {
    if (!finite(input)) {
        return false;
    }
    const std::array<float, 7U> features{
        input.voltageV,
        input.temperatureC,
        input.dvDt,
        input.rollingMeanVoltageV,
        input.rollingStdVoltageV,
        input.elapsedSeconds,
        input.capacityRemovedAh,
    };
    float prediction = 0.0f;
    if (!predictTrees<true>(data::kSocNodes, data::kSocTrees, features,
                            data::kSocInitialPrediction,
                            data::kSocLearningRate, prediction)) {
        return false;
    }
    socFraction = (prediction < 0.0f) ? 0.0f :
                  (prediction > 1.0f) ? 1.0f : prediction;
    return true;
}

bool predictLfpSoh(const SohFeatures& input, float& sohPercent) {
    if (!finite(input)) {
        return false;
    }
    const std::array<float, 3U> features{
        input.cumulativeCycles,
        input.pulseResistanceOhmMean,
        input.pulseSocCount,
    };
    float prediction = 0.0f;
    if (!predictTrees<false>(data::kSohNodes, data::kSohTrees, features,
                             data::kSohBias, 0.0f, prediction)) {
        return false;
    }
    sohPercent = (prediction < 0.0f) ? 0.0f :
                 (prediction > 110.0f) ? 110.0f : prediction;
    return std::isfinite(sohPercent);
}

bool predictLfpRul(const RulFeatures& input, float& remainingCycles) {
    if (!finite(input)) {
        return false;
    }
    const std::array<float, 3U> features{
        input.cumulativeCycles,
        input.sohPercent,
        input.sohFadePercentPer1000Cycles,
    };
    float prediction = 0.0f;
    if (!predictTrees<false>(data::kRulNodes, data::kRulTrees, features,
                             data::kRulBias, 0.0f, prediction)) {
        return false;
    }
    remainingCycles = (prediction < 0.0f) ? 0.0f :
                      (prediction > 10000.0f) ? 10000.0f : prediction;
    return std::isfinite(remainingCycles);
}

} // namespace bms::ai

#include "ai_models.h"

#include <cassert>
#include <cmath>
#include <limits>

int main() {
    float prediction = 0.0f;

    const bms::ai::SocFeatures soc{
        3.25f, 28.0f, -0.0003f, 3.26f, 0.002f, 120.0f, 22.0f};
    assert(bms::ai::predictLfpSoc(soc, prediction));
    assert(std::fabs(prediction - 0.023611766920484112f) < 0.00001f);
    auto invalidSoc = soc;
    invalidSoc.voltageV = std::numeric_limits<float>::quiet_NaN();
    assert(!bms::ai::predictLfpSoc(invalidSoc, prediction));

    const bms::ai::SohFeatures soh{500.0f, 0.017f, 12.0f};
    assert(bms::ai::predictLfpSoh(soh, prediction));
    assert(std::fabs(prediction - 95.16790580533083f) < 0.0001f);
    auto invalidSoh = soh;
    invalidSoh.pulseResistanceOhmMean =
        std::numeric_limits<float>::infinity();
    assert(!bms::ai::predictLfpSoh(invalidSoh, prediction));

    const bms::ai::RulFeatures rul{500.0f, 97.0f, 2.5f};
    assert(bms::ai::predictLfpRul(rul, prediction));
    assert(std::fabs(prediction - 4213.72887423791f) < 0.01f);
    auto invalidRul = rul;
    invalidRul.sohFadePercentPer1000Cycles =
        std::numeric_limits<float>::infinity();
    assert(!bms::ai::predictLfpRul(invalidRul, prediction));

    return 0;
}

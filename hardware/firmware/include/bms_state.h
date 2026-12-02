#pragma once

#include "bms_config.h"

#include <array>
#include <cstddef>
#include <cstdint>

namespace bms {

enum class State : std::uint8_t {
    Open,
    Precharge,
    Closed,
    Fault,
    Recovery,
};

struct Measurements {
    std::array<float, kCellCount> cellVoltageV{};
    std::array<float, kCellCount> cellTemperatureC{};
    float packCurrentA = 0.0f;
    float packVoltageV = 0.0f;
    float busVoltageV = 0.0f;
    bool measurementValid = false;
};

struct Inputs {
    bool startRequest = false;
    bool stopRequest = false;
    bool recoveryRequest = false;
    bool chargeMode = true;
};

struct Outputs {
    bool mainContactor = false;
    bool prechargeContactor = false;
    bool chargeEnable = false;
    bool dischargeEnable = false;
    std::array<bool, kCellCount> balancing{};
};

class StateMachine {
public:
    State update(const Measurements& measurements,
                 const Inputs& inputs,
                 std::uint32_t dtMs);

    State state() const { return state_; }
    Outputs outputs() const { return outputs_; }
    std::uint32_t faultMask() const { return faultMask_; }
    bool isBalancingEligible() const;

private:
    State state_ = State::Open;
    Outputs outputs_{};
    std::uint32_t faultMask_ = 0U;
    std::uint32_t prechargeElapsedMs_ = 0U;

    std::uint32_t evaluate(const Measurements& measurements) const;
    void recomputeOutputs();
};

} // namespace bms

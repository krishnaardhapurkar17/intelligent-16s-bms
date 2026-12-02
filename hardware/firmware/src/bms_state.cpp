#include "bms_state.h"

#include <algorithm>
#include <cmath>
#include <limits>

namespace bms {

namespace {

std::uint32_t faultBit(std::uint32_t index) {
    return (index < 16U) ? (1U << index) : 0U;
}

} // namespace

std::uint32_t StateMachine::evaluate(const Measurements& m) const {
    std::uint32_t faults = 0U;

    if (!m.measurementValid) {
        return 0xFFFF0000U;
    }

    if (!std::isfinite(m.packCurrentA) ||
        !std::isfinite(m.packVoltageV) ||
        !std::isfinite(m.busVoltageV)) {
        faults |= 0x80000000U;
    }

    for (std::size_t i = 0; i < kCellCount; ++i) {
        if (!std::isfinite(m.cellVoltageV[i])) {
            faults |= 0x10000000U | faultBit(static_cast<std::uint32_t>(i));
        } else if (m.cellVoltageV[i] < kUndervoltageV) {
            faults |= 0x01000000U | faultBit(static_cast<std::uint32_t>(i));
        } else if (m.cellVoltageV[i] > kOvervoltageV) {
            faults |= 0x02000000U | faultBit(static_cast<std::uint32_t>(i));
        }

        if (!std::isfinite(m.cellTemperatureC[i])) {
            faults |= 0x40000000U;
        } else if (m.cellTemperatureC[i] >= kOvertemperatureC) {
            faults |= 0x04000000U | faultBit(static_cast<std::uint32_t>(i));
        }
    }

    if (std::isfinite(m.packCurrentA) &&
        std::fabs(m.packCurrentA) >= kOvercurrentA) {
        faults |= 0x08000000U;
    }

    return faults;
}

bool StateMachine::isBalancingEligible() const {
    return state_ == State::Closed &&
           faultMask_ == 0U &&
           outputs_.chargeEnable;
}

void StateMachine::recomputeOutputs() {
    outputs_.mainContactor =
        state_ == State::Closed;
    outputs_.prechargeContactor =
        state_ == State::Precharge;
    outputs_.chargeEnable =
        state_ == State::Closed;
    outputs_.dischargeEnable =
        state_ == State::Closed;

    if (state_ != State::Closed) {
        outputs_.balancing.fill(false);
    }
}

State StateMachine::update(const Measurements& m,
                           const Inputs& inputs,
                           std::uint32_t dtMs) {
    if (dtMs == 0U) {
        return state_;
    }

    const std::uint32_t faults = evaluate(m);
    if (faults != 0U) {
        faultMask_ |= faults;
        state_ = State::Fault;
        recomputeOutputs();
        return state_;
    }

    switch (state_) {
    case State::Open:
        if (inputs.startRequest) {
            prechargeElapsedMs_ = 0U;
            state_ = State::Precharge;
        }
        break;

    case State::Precharge: {
        prechargeElapsedMs_ += dtMs;
        const float delta =
            std::fabs(m.packVoltageV - m.busVoltageV);
        if (delta <= kPrechargeDeltaV) {
            state_ = State::Closed;
        } else if (prechargeElapsedMs_ >= kPrechargeTimeoutMs) {
            faultMask_ |= 0x20000000U;
            state_ = State::Fault;
        }
        break;
    }

    case State::Closed:
        if (inputs.stopRequest) {
            state_ = State::Open;
        }
        break;

    case State::Fault:
        if (inputs.recoveryRequest) {
            state_ = State::Recovery;
        }
        break;

    case State::Recovery:
        if (inputs.recoveryRequest) {
            faultMask_ = 0U;
            prechargeElapsedMs_ = 0U;
            state_ = State::Open;
        }
        break;
    }

    recomputeOutputs();

    if (isBalancingEligible() && inputs.chargeMode) {
        float minimumVoltage = m.cellVoltageV[0];
        for (float voltage : m.cellVoltageV) {
            minimumVoltage = std::min(minimumVoltage, voltage);
        }

        for (std::size_t i = 0; i < kCellCount; ++i) {
            if (m.cellTemperatureC[i] >= kBalancingMaxTemperatureC) {
                outputs_.balancing[i] = false;
                continue;
            }

            const float delta = m.cellVoltageV[i] - minimumVoltage;
            if (outputs_.balancing[i]) {
                if (delta <= kBalancingStopDeltaV) {
                    outputs_.balancing[i] = false;
                }
            } else if (delta >= kBalancingStartDeltaV) {
                outputs_.balancing[i] = true;
            }
        }
    }

    return state_;
}

} // namespace bms

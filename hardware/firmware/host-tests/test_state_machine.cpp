#include "bms_state.h"

#include <cassert>

int main() {
    bms::StateMachine sm;
    bms::Measurements m;
    bms::Inputs in;

    m.measurementValid = true;
    m.packVoltageV = 53.6f;
    m.busVoltageV = 53.6f;
    m.packCurrentA = 0.0f;
    m.cellVoltageV.fill(3.35f);
    m.cellTemperatureC.fill(25.0f);

    assert(sm.update(m, in, 10U) == bms::State::Open);
    in.startRequest = true;
    assert(sm.update(m, in, 10U) == bms::State::Precharge);
    assert(sm.update(m, in, 10U) == bms::State::Closed);

    m.cellVoltageV[0] = 3.40f;
    sm.update(m, in, 10U);
    assert(sm.outputs().balancing[0]);
    assert(!sm.outputs().balancing[1]);

    m.cellVoltageV[0] = 1.9f;
    assert(sm.update(m, in, 10U) == bms::State::Fault);
    assert(sm.faultMask() != 0U);
    assert(!sm.outputs().mainContactor);
    assert(!sm.outputs().dischargeEnable);

    bms::StateMachine invalidSensorSm;
    bms::Measurements invalidMeasurements;
    assert(invalidSensorSm.update(invalidMeasurements, in, 10U) ==
           bms::State::Fault);
    assert(!invalidSensorSm.outputs().mainContactor);
    assert(!invalidSensorSm.outputs().prechargeContactor);
    assert(!invalidSensorSm.outputs().chargeEnable);

    bms::StateMachine timeoutSm;
    bms::Measurements timeoutMeasurements;
    timeoutMeasurements.measurementValid = true;
    timeoutMeasurements.packVoltageV = 53.6f;
    timeoutMeasurements.busVoltageV = 0.0f;
    timeoutMeasurements.cellVoltageV.fill(3.35f);
    timeoutMeasurements.cellTemperatureC.fill(25.0f);
    bms::Inputs start;
    start.startRequest = true;
    assert(timeoutSm.update(timeoutMeasurements, start, 10U) ==
           bms::State::Precharge);
    start.startRequest = false;
    assert(timeoutSm.update(timeoutMeasurements, start, 5000U) ==
           bms::State::Fault);
    assert(!timeoutSm.outputs().prechargeContactor);

    return 0;
}

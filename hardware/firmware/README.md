# BMS16S-A1 STM32 firmware

This firmware targets the STM32G474VET3 on the BMS16S-A1 board.

**State as of 2 December 2026:** initial firmware implementation is present
and the state-machine host test passes after a warning-clean C++17 build.
A PlatformIO command-line build was not available in the verification shell;
existing `.pio/build/bms16s` outputs must not be interpreted as a fresh
target-device validation. No board has been programmed or tested.

## Build

```powershell
cd hardware\firmware
pio run
```

The local board definition in `boards/` selects the exact STM32G474VET3
package used by the schematic rather than a nearby evaluation board.

## Project layout

- `boards/bms16s_stm32g474ve.json` - STM32G474VET3 PlatformIO target
- `include/bms_config.h` - protection and balancing thresholds
- `include/pin_map.h` - STM32G474VET3 package pin mapping
- `include/bms_state.h` - state-machine API
- `src/bms_state.cpp` - voltage, temperature, current, precharge and balancing logic
- `src/main.cpp` - STM32Cube HAL initialization and control-loop integration
- `host-tests/test_state_machine.cpp` - host-runnable state-machine regression checks

Run the host-side regression checks from this directory with:

```powershell
g++ -std=c++17 -Wall -Wextra -Werror -Iinclude src\bms_state.cpp host-tests\test_state_machine.cpp -o test_state_machine.exe
.\test_state_machine.exe
```

## Safety status

The protection state machine is implemented, but the board-facing sensor and
communication drivers are intentionally left as explicit integration points.
The firmware will remain in an unavailable/fail-safe state until real BQ76952
and ADC readings are connected. Do not install or energize the pack using
sample/placeholder sensor values.

The thresholds are taken from the project simulation models and are not
certified safety limits. Final limits require hardware validation and cell
manufacturer approval.

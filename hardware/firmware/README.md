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
- `include/ai_models.h` - LFP SOC/SOH/RUL inference API
- `include/ai_model_data.h` - generated, compact model tables stored in flash
- `src/bms_state.cpp` - voltage, temperature, current, precharge and balancing logic
- `src/ai_models.cpp` - bounded-memory tree inference, separate from protection
- `src/main.cpp` - STM32Cube HAL initialization and control-loop integration
- `host-tests/test_state_machine.cpp` - host-runnable state-machine regression checks
- `host-tests/test_ai_models.cpp` - host-runnable model parity and input checks

Run the host-side regression checks from this directory with:

```powershell
g++ -std=c++17 -Wall -Wextra -Werror -Iinclude src\bms_state.cpp host-tests\test_state_machine.cpp -o test_state_machine.exe
.\test_state_machine.exe
```

The embedded AI tables are generated from the checked-in JSON model exports.
Regenerate or verify them from the repository root with:

```powershell
py tools\export_stm32_ai_models.py
py tools\export_stm32_ai_models.py --check
```

Run the host-side model checks from this directory with:

```powershell
g++ -std=c++17 -Wall -Wextra -Werror -Iinclude src\ai_models.cpp host-tests\test_ai_models.cpp -o test_ai_models.exe
.\test_ai_models.exe
```

The firmware exposes `bms::ai::predictLfpSoc`, `predictLfpSoh`, and
`predictLfpRul`. They take already-computed model features and return `false`
for non-finite inputs or invalid tree traversal. SOC uses the compact
400-tree GBT export; the larger 300-tree RF is intentionally omitted because
even its packed 8-byte-per-node representation needs about 1.65 MB, beyond the
target's 512 KB flash. This embedded SOC output is therefore not numerically
identical to the Python RF+GBT ensemble.
The three embedded tables occupy 223,408 bytes of node data, with no model
allocation on the heap. SOC inputs require the ten-sample rolling statistics
and discharge features listed in `models/ai/README.md`; SOH/RUL inputs require
the corresponding RPT-derived features.

These APIs are research/diagnostic estimates only. They are not connected to
the state machine, contactors, balancing, or protection decisions. The board
sensor drivers are still integration points, so this provides firmware-ready
inference code and host-verified outputs, not proof of live on-board sensor
integration or target timing. Do not treat successful host tests as board
validation.

## Safety status

The protection state machine is implemented, but the board-facing sensor and
communication drivers are intentionally left as explicit integration points.
The firmware will remain in an unavailable/fail-safe state until real BQ76952
and ADC readings are connected. Do not install or energize the pack using
sample/placeholder sensor values.

The thresholds are taken from the project simulation models and are not
certified safety limits. Final limits require hardware validation and cell
manufacturer approval.

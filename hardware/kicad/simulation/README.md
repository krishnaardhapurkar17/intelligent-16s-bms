# KiCad/ngspice simulation

**Documentation update:** 2 December 2026.

`passive_networks.cir` is a standalone SPICE testbench built from the nominal
resistor and capacitor values in the generated BMS16S-A1 schematic. It is
executed by KiCad 10's bundled ngspice library. It does not simulate the
complete schematic or model the BQ76952, MCU, balancers, firmware, or converter
controllers.

The runner invokes KiCad's ngspice library directly; this is not yet a
schematic-linked Eeschema simulator project. The full hierarchical design has
no complete set of SPICE models or simulation stimuli.

Run it from this directory with:

```powershell
python run_passive_networks.py
```

Set `KICAD_BIN` if KiCad is installed somewhere other than `D:\Kicad\bin`.
The generated transient data is in `results/passive_networks.csv`.

## Test conditions and nominal results

The testbench uses ideal voltage sources and nominal, ideal capacitors without
tolerance, DC-bias derating, or ESR:

| Network | Input/test | Result |
|---|---|---|
| 16S cell-input filter | Sixteen 3.2 V cells; cell 8 steps +100 mV at 4.001 ms; 20 ohm per tap and 220 nF between adjacent filtered taps | Cell 8 reaches 99% of its final differential voltage at 4.05889 ms (57.89 us after the step); final value 3.300 V. Cell 9 is 3.200 V at 7.9 ms. |
| Shunt differential filter | 100 mV differential step at 6.001 ms; 100 ohm in each input leg and 100 nF differential capacitance | Reaches 99% at 6.09261 ms (91.61 us after the step); final value 100 mV. |
| Stack ADC divider/filter | 58.4 V through 1 Mohm / 51 kohm, then 1 kohm / 10 nF | ADC node settles to 2.83387 V; reaches 99% at 2.28071 ms. |
| Pack-enable divider/filter | 58.4 V through 1 Mohm / 52.3 kohm and 10 nF | Final enable voltage is 2.90252 V; crosses 1.5 V at 0.361478 ms from a discharged capacitor. Divider ratios put 1.5 V and 1.4 V thresholds at 30.18 V and 28.17 V pack input, respectively. |

The two converter feedback dividers imply nominal setpoints of 4.997 V
(100 kohm / 31.6 kohm) and 3.283 V (100 kohm / 57.6 kohm), assuming a 1.2 V
feedback reference. These are divider calculations, not converter simulations.

## Converter model status

TI's official, unencrypted LM5164-Q1 PSpice transient model was downloaded
from [TI's LM5164-Q1 page](https://www.ti.com/product/LM5164-Q1). Its
PSpice-specific switch constructs do not produce a reliable regulating
transient in KiCad's ngspice engine, even with compatibility settings. No
converter output, ripple, efficiency, or load-regulation result is reported
from that model. The downloaded vendor files remain local under `vendor/` and
are excluded from version control.

The KiCad ERC report for the full project is `erc.txt` (0 errors, 0 warnings).
ERC and the passive-network results do not establish battery safety, BMS
protection behavior, or hardware readiness.

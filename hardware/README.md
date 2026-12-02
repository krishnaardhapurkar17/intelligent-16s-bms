# BMS16S-A1 – 16S LiFePO4 BMS, passive + active balancing

This directory contains the BMS16S-A1 schematic, PCB, manufacturing-support
files, and initial STM32 firmware source. The design has not been fabricated
or validated on hardware.

**Current state — 2 December 2026:** the BMS16S-A1 schematic and 10-layer PCB
artifacts are present, plus an initial STM32G474VET3 PlatformIO firmware
project. The firmware state-machine host test passes. No firmware board
flashing, hardware bring-up, isolation testing, or pack connection has been
performed.

## Regenerating the schematics

```
python tools/build.py kicad                 # writes the full KiCad project into ./kicad
python tools/build.py kicad --check-kicad   # also cross-checks connectivity with kicad-cli
```

* You only need Python 3.8 or newer, with no extra packages. Change `tools/bmsgen/design.py` for connections and values, and `tools/bmsgen/parts.py` for symbols and footprints. Don't edit the generated `.kicad_sch` files, because the next build overwrites them.
* The project opens in KiCad 8, 9 and 10. The generator writes the KiCad 7 file format, which newer versions upgrade when you save.
* Every build runs these checks, and the build fails if any of them fails:
  * an ERC-equivalent checker using KiCad's default pin matrix, plus power-pin-driven, input-driven, single-pin net, ground-pin, similar-name, duplicate-reference and off-grid checks;
  * a check that every symbol pin has a pad in its footprint;
  * with `--check-kicad`, a comparison of KiCad's exported netlist against the model.
* Current result: 0 errors, 0 warnings. All 458 nets match KiCad.

## PCB (`kicad/bms16s.kicad_pcb`)

### Board specification
* 270 × 200 mm, 10 layers. Layer use:
  * F.Cu: signals and power
  * In1.Cu: power
  * In2.Cu: signal
  * In3.Cu: signal
  * In4.Cu: signal
  * In5.Cu: power
  * In6.Cu: signal
  * In7.Cu: signal
  * In8.Cu: signal
  * B.Cu: signals and power
* 1.6 mm FR4, ENIG finish.
* Four M3 non-plated mounting holes in the corners. They are not connected to any net.

### Placement
* All 570 footprints are placed with no courtyard overlaps.
* Each footprint is linked to its schematic symbol, so Update PCB from Schematic keeps working.
* Small resistors, capacitors, diodes, ferrites, and LEDs are nudged within 8 mm of their functional group. Moves are kept only when they reduce signal-net half-perimeter wire length (HPWL) and maintain footprint clearance; power/ground nets and large functional components are left to the regional placement. This is a placement heuristic, not a substitute for routing or manual review.
* Parts are grouped by function:
  * active balancer on the left;
  * AFE and power at the top right;
  * MCU in the centre;
  * isolated CAN1, CAN2, RS-485 and USB along the bottom;
  * isolated 12 V vehicle I/O on the right.
* The battery harnesses are on the top edge, the communication connectors on the bottom edge, and the vehicle connectors on the right edge.

### Isolation and design rules
* Every isolator straddles its barrier.
* Each barrier is a 3 mm copper keep-out on all layers.
* Net classes and board rules are stored in `bms16s.kicad_pro`:
  * Default: 0.2 mm track, 0.15 mm clearance
  * Power: 0.6 mm track
  * Balancer: 1.0 mm track
  * HV_Sense: 0.25 mm track, 0.2 mm clearance
* The saved KiCad DRC report (`kicad/DRC.rpt`) reports 0 DRC violations,
  0 unconnected pads and 0 footprint errors.
* A clean DRC report does not establish electrical safety, component suitability,
  manufacturing quality or hardware performance.

### Routing (Freerouting, on your PC)
The saved 10-layer board is routed and the saved DRC report is clean.
To repeat or change the routing with Freerouting:
1. Open the board in KiCad 10 and press **B** to fill the zones.
2. Use the Freerouting plugin (Plugin and Content Manager → Freerouting), or run it by hand:
   File → Export → Specctra DSN → run `freerouting.jar` → File → Import → Specctra Session.
3. Press **B** again to refill the zones, then run DRC.
4. Route these areas by hand before the autorouter runs, or check them carefully afterwards:
   * the balancer primary and secondary loops (cell → transformer → MOSFET → 25 mΩ → cell, kept as small as possible);
   * the LM5164 switch node and its input capacitors;
   * the shunt Kelvin pair to BQ76952 SRP/SRN (routed as a differential pair);
   * the USB D+/D− pair (90 Ω);
   * the CAN pairs (120 Ω).
* `tools/pcb_build.py` regenerates the placement. It needs KiCad's Python with pcbnew; the current board was generated with KiCad 10.0.6.
* `tools/pcb_check.py` checks for overlaps and for parts placed outside their isolation domain.

## Contents of `kicad/`

| File | What it is |
|---|---|
| `bms16s.kicad_pro` / `bms16s.kicad_sch` | The project and its root sheet |
| `afe.kicad_sch` | BQ76952 monitor/protector, cell filters, shunt input, NTC harness |
| `balancer_a/b/c.kicad_sch` | Three daisy-chained LTC3300-1 devices (cells 1–6, 7–12, 13–16), balance harness and tap fuses |
| `power.kicad_sch` | Pack-powered input stage and two LM5164-Q1 bucks (5 V and 3.3 V) |
| `mcu.kicad_sch` | STM32G474VET3, FRAM, flash, watchdog, clocks, HMI, address DIP switch, wireless header |
| `comms.kicad_sch` | 2× isolated CAN FD (ISOW1044), isolated RS-485 (ADM2587E), isolated USB (ADuM4160), RJ45 inverter port |
| `contactor_io.kicad_sch` | Hardware permit logic, 2× ISO7763F, 4× TPS1H200A-Q1 coil drivers, feedback and key inputs, DC-link and Hall-sensor inputs, dry contacts |
| `lib/BMS.kicad_sym`, `lib/Custom.pretty` | Project libraries, registered through `sym-lib-table` and `fp-lib-table` |
| `bms16s_bom.csv`, `bms16s_netlist.xml`, `bms16s_schematic.pdf` | Bill of materials, netlist and printable schematic |
| `bms16s.kicad_pcb`, `DRC.rpt` | 10-layer PCB layout and its saved DRC report |
| `bms16s-*.gbr`, `bms16s-job.gbrjob`, `bms16s-PTH.drl`, `bms16s-NPTH.drl` | Gerber, fabrication job and drill manufacturing files |
| `16S_BMS_gerber.zip` | Packaged Gerber/drill manufacturing archive |
| `freerouting.dsn` | Specctra DSN routing exchange file |
| `simulation/` | Passive-network ngspice testbench, measurements, and scope limitations |

The current simulation covers passive analog networks only. See
[`kicad/simulation/README.md`](kicad/simulation/README.md) for reproducible
results and why the full BMS and switching converters are not yet simulated.

## Decisions closed in rev A1

1. **Transformer polarity.** The dots are on pads 1/2 (N1) and 4/5 (N2). Both windings start on the pad-1 side of the EP13 bobbin.
   * Primary: cell+ goes to pads 1/2, and pads 9/10 go to the drain.
   * Secondary: pads 4/5 go to the drain, and pads 6/7 go to the stack top.
   * First-article check: pulse pads 1→9 and confirm that pad 4 goes positive relative to pad 6.
2. **SM712 pin-out.** Pins 1 and 2 are the lines and pin 3 is ground. This is confirmed by Semtech's application note.
3. **LTC3300 package.** It uses LXE48, variation BB (ADI drawing 05-08-1832). The exposed pad is 3.60 ± 0.10 mm, which matches the `LQFP-48-1EP_7x7mm_P0.5mm_EP3.6x3.6mm` footprint.
4. **Spare channels on LTC3300 #3.**
   * C1 and C2 are shorted to V–, as the datasheet requires.
   * The I1x and I2x pins are tied to V–.
   * The G1x and G2x pins are left open.
   * Firmware never commands these channels.
5. **Auxiliary voltage.** Rev A1 supports 12 V systems only (9–16 V). 24 V vehicles are out of scope.
6. **Footprint library independence.** `SOIC-8_5.23x5.23mm` and the GCT USB4105 USB-C footprint are now shipped in `lib/Custom.pretty`. These two caused errors when updating the PCB from the schematic in KiCad 10, because the stock library renamed or changed them.

## Layout rules
* Keep creepage and clearance across every isolation barrier.
* Keep a 4 mm keep-out around the ISOW1044 VISOOUT and GND2 pins.
* Route the shunt with Kelvin connections.
* Make the star point between VSS and the shunt.
* Keep the balancer power loops short.

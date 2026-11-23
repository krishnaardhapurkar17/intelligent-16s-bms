# Hardware Design Basis — 16S LFP BMS

Status: preliminary architecture, not fabrication release  
Current scope: software/design documentation, schematic review, BOM status,
non-simulation verification artifacts and portfolio evidence. PCB layout,
KiCad SPICE simulation, physical fabrication, battery connection, bench
testing and vehicle testing are excluded from this work revision. No
fabrication, electrical-safety or vehicle-qualification claim is made.

## Architecture decision

Use a battery-monitor/control PCB with an external pack power stage. The PCB
draft measures 16 cell groups, current through an externally rated Kelvin
shunt, and thermistors; supervises contactor sequencing; and provides an
isolated CAN interface. The active-balancing circuit remains a schematic
candidate but is deferred from the current build/procurement baseline because
its transformer is not approved for transportation use. Main
positive/negative contactors, precharge contactor and resistor, pack fuse,
current shunt and traction-current conductors remain external and unselected.
This keeps pack current out of the control PCB; it does not make the external
power stage safe or complete.

The contactor sequence is OFF -> PRECHARGE -> MAIN CONTACTORS -> RUN. A
hardware-inhibit input from the battery monitor must remove coil enable on a
configured protection alarm. Firmware may request contactors but may not
override the monitor fault inhibit. Loss of board power defaults every coil
output off. The load-side bus is monitored so software can check that
precharge reached its allowed differential before closing the main contactors.
Precharge timing and voltage thresholds remain unconfigured until load
capacitance, charger behavior and cell limits are established.

USB GND/shield shares pack-referenced BMS GND/VSS. Grounded USB service is
prohibited while the pack is connected; a live-pack isolated service interface
is deferred and not claimed in the current design.

## Candidate circuit partition

| Block | Preliminary selection | Boundary |
|---|---|---|
| 16-cell monitor/protector | TI BQ76952, configured for 16S LFP | Cell sense and protection configuration must follow the final cell datasheet and TI reference circuit. Its integrated passive balancing can remain available. |
| Low-level controller | ESP32-S3 module; separate from AI host | Runs the local state machine and contactor sequencing. AI/Linux remains advisory. |
| CAN | ESP32-S3 TWAI through reinforced TI ISO1042DWRQ1 | Classic CAN at 500 kbit/s is the draft protocol. Confirm the exact orderable variant, isolated supply budget, connector, termination and bus fault environment before release. |
| Pack switching | External positive/negative main contactors plus external precharge contactor and resistor | 12-V coil-control interface; TPS1H200A-Q1 protected switches are candidates if coil current is under 1.5 A steady. PCB outputs are control-only. |
| Current measurement | Shunt-sense interface shown; no shunt selected | A draft 100-Ω/100-nF input filter is captured. Shunt value, package, thermal design, pulse rating and thresholds are not selected. No high-current copper is routed on this PCB. |
| Temperature | NTC input interfaces shown | Sensor curve, placement, wiring, insulation, conversion and thresholds are not selected or validated. |
| Active balancing | LTC3300-2-family circuit with 16 transformer channels is captured as a schematic study only | Deferred from the build/procurement baseline. Do not populate the Wurth 750312504 candidate without written approval for the intended use or replacement with a reviewed part. BQ76952 passive balancing is the only balancing capability retained in the current baseline; even that configuration requires cell-specific verification. |

## Simulation reference inputs (not an operating envelope)

- Project model data identifies EVE LF100LA Version A, 3.2 V / 100 Ah LFP.
  The project stores its rated data in
  `models/battery-parameters/eve_lf100la_vA.json`; that document cites a
  third-party-hosted copy of EVE's Version A specification, so the supplied
  cell lot's own controlled datasheet is not in this project. The cell identity
  is therefore a software-model reference, not a confirmed hardware target.
- The model record stores 100 Ah nominal capacity and 3.2 V nominal voltage.
  Sixteen series cells give a 51.2 V nominal model pack; multiplying the
  record's 2.50 V and 3.65 V cell limits gives 40.0 V and 58.4 V scenario
  endpoints. Those are model inputs, not approved system limits.
- The software's 50 A discharge case is a representative test input only.
  No continuous, charging, pulse, fault-current, or vehicle-load limit is
  approved. The prior 50-A/100-A hardware target is withdrawn as an operating
  envelope; do not use it to size or select parts.
- The 12-V coil, 60-V part, current-limit, precharge, shunt, thermal, and
  contactor examples elsewhere in this document are schematic placeholders,
  not selections. No hardware configuration is authorized.
- Cell-lot identity, charger/load profiles, prospective fault current,
  external DC-link capacitance, operating environment, and final coil loads
  are not specified and are outside the current portfolio scope.
- The project software's active-balancing model uses charge-only operation,
  requires a closed BDU, no protection fault, valid cell sensors, and cell
  temperatures below 45 C. Its provisional thresholds are 1% SOC spread to
  start, 0.5% to stop, and 1 A maximum transfer current. These are candidate
  system requirements, not validated cell limits or a hardware implementation.
- The supplied GMP pack sheet describes a separate 8S, 40-Ah product and its
  40-A/80-A BMS and 0.4-A active balance ratings are not transferred here.

## Future scope-change conditions — not current pending work

The cell-lot, vehicle/load, fault-current, coil, capacitance, exact-part,
independent hardware review, physical IMD/HVIL, PCB, and physical-validation
items are not active tasks in the current software/portfolio scope. They must
be re-planned only if a separate hardware-development scope is authorized.
The schematic is not for battery connection or procurement.

## Primary references

- TI, [BQ76952 datasheet](https://www.ti.com/lit/ds/symlink/bq76952.pdf), Rev. B:
  3S–16S support, 16S example schematic, current-sense input filtering,
  thermistor behavior, autonomous protection, host interface and layout notes.
- TI, [TIDA-010208 reference design](https://www.ti.com/tool/TIDA-010208):
  10S–16S Li-ion/LFP monitoring, protection, current, temperature, high-side
  MOSFET control and reference schematics/BOM. Its FET power stage is not
  copied onto this external-contactor PCB.
- ADI, [LTC3300-2 product/datasheet](https://www.analog.com/en/products/ltc3300-2.html):
  basis for the on-board transformer-based active-balancing candidate; confirm
  the controlled datasheet, device qualification and exact 16S sub-stack
  implementation before use.
- Wurth, [750312504 transformer datasheet](https://www.we-online.com/components/products/datasheet/750312504.pdf):
  1:1, 3.46-µH nominal, 10.2-A typical saturation current and eight-terminal
  pin map. Its datasheet excludes transportation applications unless Wurth
  agrees; this is a schematic-development candidate only.
- Project source: `Intelligent_BMS_Word_Documents/02_System_Requirements_Specification.docx`,
  `03_System_Architecture_and_Design.docx`, and the supplied
  `GMP_Specs_LFP_25.6V_40AH.pdf`.

# Hardware Design Checklist

Status: the AFE, protected auxiliary supply, MCU, sensing, reinforced isolated
CAN, USB protection, watchdog/fault-permit logic, smart contactor-coil drivers
and a 16-channel active-balancer candidate are captured in one hierarchical,
five-page schematic. Cross-sheet nets use global labels. KiCad 10.0.6 ERC with
`--severity-all` reports 0 errors and 0 warnings; the project still lists
single-use global labels, four-point joins, footprint-filter mismatches and
SPICE-model issues as excluded check classes. ERC is not a safety approval or
simulation. This is an assumption-based draft, not a fabrication release or
validated design.

## Final portfolio scope disposition — 21 November 2026

The current deliverable is software-model evidence and a draft schematic
study. No hardware build, purchase, battery connection, or vehicle-use
approval is included. Hardware items marked Deferred below are not active
remaining work for this portfolio revision; they are incomplete and may only be
reopened under a separately authorized hardware-development scope.

The EVE LF100LA Version A file is used as a simulation reference, not a
controlled target-cell specification. The 16S reference values (100 Ah,
51.2 V nominal, 40.0–58.4 V derived endpoints) and the 50 A software scenario
are not approved pack operating limits or protection settings. No product
acceptance threshold or component rating is established here.

## Safety and scope decisions

These decisions bound the project without guessing at safety-critical ratings:

1. **USB service:** the connector is not galvanically isolated from BMS GND/VSS.
   Grounded USB service is prohibited while the pack is connected. A hardware
   isolation redesign for live-pack service is deferred and is not claimed.
2. **Active balancing:** the LTC3300-2 / Wurth transformer circuit remains a
   schematic study only. It is deferred from the build/procurement baseline and
   must not be populated unless the transformer is approved for the intended
   use or replaced and the power stage is independently reviewed.
3. **External high-voltage power stage:** contactors, fuse, shunt, cables and
   precharge resistor remain application-selected external equipment. Example
   values are not selections or authorization to connect a pack.
4. **IMD and HVIL:** only software abstractions are in scope. Physical IMD/HVIL
   circuits and vehicle integration are not implemented or claimed.
5. **PCB and physical validation:** PCB routing/DRC, fabrication, battery hookup,
   bench testing and vehicle qualification are outside the current request.

The project is therefore a documentation/software/schematic portfolio package,
not a hardware build package. No battery connection or component procurement
is authorized by these decisions.

| Plan task | Current disposition | Evidence / scope boundary |
|---|---|---|
| ELE-001 — VC0–VC16 mapping | Deferred from current scope | Schematic has an 18-circuit connector candidate, filters and capacitors. No controlled mating harness, pack drawing, cell-tap fuse data, or insulation requirements were supplied. |
| ELE-002 — BQ76952 supply/filter | Deferred from current scope | Draft circuit captured. No cell-specific final configuration or hardware release review is claimed. |
| ELE-003 — current sense | Deferred from current scope | Draft filter captured. No pack shunt selection, calibration, thermal or fault-current rating is made. |
| ELE-004 — thermistors | Deferred from current scope | Draft NTC inputs captured. No exact sensor curve, placement, thermal model, or validated fault threshold is selected. |
| ELE-005 — disconnect/precharge control | Deferred from current scope | Control logic is documented; external contactors, fuse, current limit, precharge components and timing are not selected or approved. |
| ELE-006 — MCU/CAN and service boundary | Design study; no hardware integration claim | ESP32-S3 and isolated CAN are drawn. USB is not isolated; grounded USB service is prohibited with the pack connected. Hardware interface/release review is out of scope. |
| ELE-007 — ERC | Evidence verified for the draft schematic only | `kicad/integrated_erc.txt` reports 0 errors and 0 warnings with `--severity-all`; four check classes are excluded. This does not establish safety, correct behavior, or release readiness. |
| ELE-008 — footprints/constraints | Deferred from current scope | Footprint and clearance review would require a separately scoped PCB phase; active balancing remains no-populate. |
| ELE-009 — PCB route/DRC | Deferred from current scope | PCB has no routed copper or DRC result. No manufacturability claim is made. |
| ELE-010 — release outputs | Deferred from current scope | Existing schematic/PDF/netlist/BOM are design-study artifacts, not a hardware release package or procurement BOM. |

## Out-of-scope gates if the project later changes to hardware development

The following are explicitly not pending tasks for the current portfolio
revision. They are conditions for a separate, future hardware project:

1. Verify the controlled LF100LA cell revision/lot and establish the actual
   charger, load, temperature and fault-current envelope before setting
   protection thresholds.
2. Select external contactors, fuse, shunt, cables and precharge components
   from the real continuous/pulse/fault current, DC-link capacitance, coil data
   and interruption requirements. The withdrawn 50-A/100-A example and
   illustrative precharge values are not component selections.
3. Verify BQ76952 configuration, including active-low ALERT, cell-tap order,
   protection settings, thermistor curve/diagnostics and the watchdog/latch/
   rearm behavior against controlled datasheets and firmware.
4. Confirm orderable variants, connector/harness compatibility, power-supply
   transient/thermal margins and isolation requirements. Grounded USB remains
   prohibited while the pack is connected.
5. Keep the active-balancer candidate unpopulated unless the transformer is
   approved for intended use or replaced; then review its complete power stage,
   harness protection, thermal behavior and fail-safe behavior.
6. Physical IMD/HVIL, PCB layout/DRC, fabrication, battery hookup and vehicle
   qualification are outside the current scope and remain necessary for any
   future hardware-release claim.

No hardware fabrication, battery connection, physical validation,
certification or vehicle qualification is included or claimed.

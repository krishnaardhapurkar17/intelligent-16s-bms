# Portfolio evidence register

This register maps the project to the engineering-audit checklist. It
distinguishes captured design, software-model evidence, bounded scope decisions
and work that remains unverified. The project combines simulation and software
with a 10-layer PCB design study and initial STM32 firmware source; it is not a
fabricated, safety-certified, or vehicle-qualified BMS.

Status reviewed: 21 November 2026; reconciled 3 December 2026.

Current repository additions: initial STM32G474VET3 firmware source and host
state-machine test; routed 10-layer BMS16S-A1 KiCad board and manufacturing
outputs. These are bounded implementation/design evidence, not fabricated or
target-validated hardware. The last full unit-suite run (2 December 2026)
reported 114 passed tests; the archived regression report remains
57 PASS / 1 FAIL out of 58 stages.
LFP SOC AI inference is available as research software; metrics and limitations
are recorded in `models/ai/README.md`.

## Final portfolio scope disposition

The current release is a software-model portfolio with an unvalidated
schematic study. Current-scope acceptance is reproducible software tests,
expected evidence artifacts, traceability, and transparent limitations—not
cell/vehicle-specific performance or hardware safety. The LF100LA values and
50 A scenarios are simulation references only. No controlled cell-lot or
vehicle operating envelope is claimed.

| Area | Current disposition | Tracker treatment |
|---|---|---|
| Requirements and model limits | Simulation-only reference values are defined; no physical operating envelope or accuracy thresholds are claimed. | Evidence verified for the bounded software scope; physical requirements are deferred. |
| Component selection and hardware release | No external contactors, fuse, shunt, cables, or precharge parts selected; no procurement or battery connection. | Deferred from current scope. |
| Safety boundary | Grounded USB prohibited while pack-connected; active balancer no-populate; physical IMD/HVIL not implemented. | Design restrictions are recorded; physical implementation is out of scope, not active pending work. |
| SOC/SOH/RUL AI evaluation | LFP SOC inference path is enabled; LFP/NMC model metrics and limits are documented; outputs remain warning-quality `RESEARCH_ONLY`. | Research evidence only; independent cell-/multi-pack validation and production accuracy acceptance are not established. |

## 1. System architecture and schematic

| Checklist item | Current evidence | Status / boundary |
|---|---|---|
| System block diagram | `README.md` Mermaid architecture | Separates simulation, advisory estimates, software protection, and hardware design evidence; not a validated physical data path. |
| Cell-sensing inputs and filters | `hardware/kicad/afe_16s.kicad_sch`; `hardware/requirements-status.md` | Filter network is captured from the design basis. Harness protection, open-wire detection, NTC curve, and input fault behavior are not verified. |
| Service/isolation boundary | `hardware/kicad/controller_16s.kicad_sch`; `hardware/requirements-status.md` | Grounded USB service is prohibited while the pack is connected. Live-pack USB isolation redesign is deferred; USB protection is not galvanic isolation. |
| Passive and active balancing | KiCad schematic; `models/balancing/` | Passive balancing remains in the schematic baseline subject to cell-specific verification. The active-balancer is a schematic/software study, deferred from build and procurement; its transformer must not be populated without approval or replacement and independent review. |
| BDU, contactors, and precharge | `hardware/circuit-definition.md`; `software/protection/lfp_16s_protection_bdu.py` | Control logic and software sequencing exist. External power-stage parts are unselected; coil/contact ratings, fuse coordination, DC-link load, and precharge values are examples or provisional assumptions only. |
| IMD and HVIL | `software/diagnostics/lfp_16s_insulation_monitor.py`; RTM SYS-F-019 | The insulation-monitor feature is a software abstraction only. Physical IMD/HVIL and vehicle integration are outside this revision; no physical protection capability is claimed. |

## 2. PCB and physical design

| Checklist item | Current evidence | Status / boundary |
|---|---|---|
| KiCad ERC and DRC | `hardware/kicad/simulation/erc.txt`; `hardware/kicad/DRC.rpt` | Saved ERC/DRC reports are design-file checks only. The DRC report records zero violations and zero unconnected pads; neither report is electrical safety, fabrication, or performance validation. |
| PCB source | `hardware/kicad/bms16s.kicad_pcb` | Routed 10-layer board, Gerbers, drill files, BOM and netlist are present. No PCB is fabricated or tested; a clean DRC is not release approval. |
| Creepage, clearance, impedance, thermal layout | `hardware/README.md`; `hardware/kicad/bms16s.kicad_pcb` | Layout rules and saved board are documented; no independent safety/thermal/EMC review or physical measurement is established. |
| BOM and qualification | `hardware/kicad/bms16s_bom.csv`; `hardware/README.md` | BOM remains design evidence, not a procurement or qualification baseline. External pack power-stage components are not selected; active balancing is deferred from the build baseline. |

## 3. Algorithmic and control models

| Checklist item | Current evidence | Status / boundary |
|---|---|---|
| Cell ECM | `models/pack-model/lf100la_ecm_simulation.py`; `models/battery-parameters/lf100la_ecm_assumptions.json` | First-order Thevenin model with an OCV table and one RC branch. Parameters are explicitly synthetic and not manufacturer-validated; temperature dependence is not implemented. |
| SOC under a dynamic load and wrong initial SOC | `software/estimation/soc_drive_cycle.py`; `tools/run_soc_drive_cycle_experiment.py` | New deterministic synthetic pulse/regen profile compares coulomb counting and one rest-time OCV correction with a 15-percentage-point initial error. It is not WLTP/UDDS and has ideal sensing. The results show correction can reduce error in an observable OCV region, while the flat mid-SOC plateau rejects it. |
| State machines | `docs/bdu-state-machine.md`; associated unit tests | Protection-BDU and operating-mode machines are documented separately, matching the code. They do not model physical coil/contactor dynamics; balancing remains a separate supervisor. |

## 4. Verification, fault injection, and reproducibility

| Checklist item | Current evidence | Status / boundary |
|---|---|---|
| Software protection fault injection | `tests/unit/test_lfp_16s_protection_bdu_unit.py`; full unit suite | Software tests cover voltage, temperature, overcurrent, invalid inputs, precharge transition, timeout, and fail-open outputs. An input already crossing a configured threshold is not a sensor-to-contactor hardware response-time measurement. |
| Analytical precharge waveform | `tools/run_precharge_assumption_sim.py`; `results/metrics/precharge_assumption_simulation.json`; `docs/figures/precharge_assumption_waveforms.png` | Ideal source + R + C model using the documented 58.4 V / 100 ohm / 2 mF / 3 V / 1 s example. It reaches the delta threshold at about 0.594 s; a blocked path times out with the main-contactor command off. This is not KiCad SPICE or a component model. |
| SOC initialization experiment | `results/metrics/soc_drive_cycle_initialization.json`; `docs/figures/soc_drive_cycle_initialization.png` | Reproducible software-model result. The synthetic profile, ideal sensing, and limitations are stated in the report. It is not a standardized drive-cycle or independent cell-validation result. |
| NTC-curve simulation, AFE open-wire behavior, fuse/contactor trip curves, short-circuit waveform, hardware timing | None | Not implemented; deferred from current portfolio scope. A selected sensor, AFE model, fuse, contactors, load, and validated acceptance criteria would be prerequisites for a separate hardware project. |
| KiCad/ngspice passive-network simulation | `hardware/kicad/simulation/passive_networks.cir`; `hardware/kicad/simulation/results/passive_networks.csv` | Standalone nominal passive-network testbench has recorded results. It does not simulate the full schematic, switching converters, firmware, or battery protection. Do not present the analytical Python precharge model as this ngspice run. |
| Requirements traceability and project tracking | `docs/requirements-traceability-matrix.md`; `outputs/01a1c0ed-8d57-7813-b837-d1bb78c2df39/project_tracker_reconciliation.xlsx` | Requirements and software scenarios are mapped; the 75-task reconciliation is updated to the 21 November scope. Hardware-only, independent-data, and physical-validation items are explicitly Deferred, not active work or complete. The source trackers retain original statuses in column N and current assessment/evidence fields in columns O-Q. |

## Reproduction commands

From the project root, run:

```powershell
.\.venv\Scripts\python.exe -m pytest tests\unit -q
.\.venv\Scripts\python.exe tools\run_precharge_assumption_sim.py
.\.venv\Scripts\python.exe tools\run_soc_drive_cycle_experiment.py
.\.venv\Scripts\python.exe tools\run_software_fault_injection_report.py
```

Every reported result must retain its model boundary. Simulation evidence is
not a substitute for calibrated cell data, independent electrical review, or
physical validation. Independent multi-pack AI validation and hardware
requirements are not pending within the current portfolio scope; reopening
them requires a separate project scope and supporting controlled inputs.

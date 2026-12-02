# Intelligent 16S Battery Management System

**Current repository state:** 2 December 2026

The project now includes a 10-layer KiCad PCB design, generated
manufacturing files, and an initial PlatformIO firmware skeleton for the
STM32G474VET3. The firmware is host-tested but not installed or validated on
hardware. The unit suite currently reports 114 passing tests. Generated
outputs and all hardware claims remain subject to the safety boundaries below.

A systems-engineering project for a 16-series-cell (16S) battery management
system (BMS). It combines lithium-iron-phosphate (LFP) pack simulation,
protection and diagnostics software, research estimators, and a 10-layer KiCad
printed circuit board (PCB) design.

The repository keeps implementation, verification evidence, design
assumptions, and known limits together. It is an engineering project, not a
certified product.

## System overview

A 16S pack connects 16 cells in series. This project models the pack and
develops supporting software and hardware design artifacts:

- Cell and pack models for voltage, current, temperature, and dynamic response.
- Software estimates for state of charge (SOC), state of health (SOH), state
  of power (SOP), state of safety (SOS), and remaining useful life (RUL).
- Modular diagnostics, fault handling, supervisory control, and battery
  disconnect unit (BDU) state logic.
- Simulations for passive balancing, precharge, and selected injected faults.
- AI estimator integration with explicit chemistry and input-data contracts.
- A KiCad schematic, 10-copper-layer PCB layout, Gerber files, and drill files.
- Unit tests, regression checks, and machine-readable experiment evidence.

These are model and design outputs. They do not prove that the system will work
with a physical battery, charger, vehicle, or load.

## Engineering approach

The project separates software behavior from hardware claims. Simulation
results are labeled as evidence for modeled cases, not as hardware test
results. AI estimates are isolated from primary protection logic. Assumptions,
known gaps, and verification evidence are recorded in project documentation.

Changes to software behavior should include focused tests. Changes to
requirements or scope should update the traceability and assumptions records.
Do not treat passing tests, simulation results, or a clean PCB design check as
proof of safety or product readiness.

## Verification status

| Evidence | What it checks | What it does not establish |
|---|---|---|
| Unit tests | Selected software behavior and edge cases | Hardware response or safety |
| Regression checks | Expected behavior across defined software scenarios | Vehicle or pack validation |
| Reproducible experiments | Repeatability of selected model results | Accuracy outside the modeled cases |
| KiCad DRC report | Design-rule status recorded for the PCB file | Electrical safety, fabrication quality, or operation |

The saved PCB design-rule-check (DRC) report records zero violations and zero
unconnected pads. It excludes some checks. This result applies to the saved
design files only.

## Project status and safety boundaries

The repository contains software models, tests, simulation reports, a KiCad
design, and PCB manufacturing output files. The PCB artifacts show a
10-copper-layer design. The saved DRC report is not evidence that the board has
been manufactured, assembled, or tested.

Important project boundaries:

- This project is not safety-certified or production-qualified.
- The battery cell data and current values used in simulations are reference
  inputs. They are not approved operating limits.
- AI estimates are research results. They must not control primary battery
  protection or replace tested protection logic.
- The active-balancing hardware is not an approved build or procurement
  baseline.
- External high-voltage switching components are not selected.
- Physical insulation-monitoring and high-voltage interlock systems are not
  implemented and validated.
- A grounded USB connection is prohibited while a battery pack is connected.
- Do not connect a battery or vehicle to this design without a qualified
  engineering review and a suitable test plan.

## PCB and hardware files

The repository includes a 10-copper-layer PCB design. The KiCad board file is
`hardware/kicad/bms16s.kicad_pcb`. The repository also includes the schematic,
Gerber files, drill files, bill of materials, netlist, and a PDF schematic.

The saved DRC report is `hardware/kicad/DRC.rpt`. It reports zero violations
and zero unconnected pads. The report excludes some checks. A clean report
does not prove electrical safety, correct component selection, correct
manufacture, or correct operation.

Open the design in KiCad to inspect it. Check the current files and design
limits before you order, build, or connect hardware. The hardware files are
engineering design data, not a release approval.

## Software layout

| Path | Purpose |
|---|---|
| `software/` | Battery estimation, diagnostics, protection, interfaces, and lifecycle code |
| `models/` | Battery, pack, and AI model data |
| `dashboard/` | Browser-based dashboard and simulation interface |
| `hardware/kicad/` | KiCad schematic, PCB, Gerber, drill, and manufacturing-support files |
| `hardware/tools/` | Tools for generating and checking selected hardware files |
| `tests/unit/` | Focused software tests |
| `tests/regression/` | Regression checks and report generation |
| `tools/` | Simulation, data preparation, and model training tools |
| `results/` | Generated reports, metrics, and experiment outputs |
| `docs/` | Technical notes, assumptions, decisions, and evidence records |
| `datasets/` | Local source data; downloaded raw data is not included in Git |

## Set up the software

Use Python 3.13 for the tested core environment. Create a virtual environment
from the project root.

### Windows PowerShell

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r environment\requirements-core.txt
.\.venv\Scripts\Activate.ps1
```

### macOS or Linux

```sh
python3.13 -m venv .venv
.venv/bin/python -m pip install -r environment/requirements-core.txt
source .venv/bin/activate
```

The core dependencies include PyBaMM, NumPy, SciPy, Pandas, Matplotlib, and
Pytest. The project uses PyBaMM for battery simulation.

## Run the dashboard

Start the local dashboard server from the project root:

```sh
python dashboard/server.py
```

Open [http://localhost:8050/](http://localhost:8050/) in a browser. Stop the
server with `Ctrl+C`.

## Run the tests

Run the unit tests:

```sh
python -m pytest tests/unit -q
```

Run the regression checks:

```sh
python tests/regression/run_regression.py
```

The regression script writes its report under `results/regression/`.

On Windows, if `python` does not use the project environment, run the commands
with `.\.venv\Scripts\python.exe`. On macOS or Linux, use `.venv/bin/python`.

To measure unit-test coverage, install the development dependencies and run:

```sh
python -m pip install -r environment/requirements-dev.txt
coverage run --branch --source=software,models -m pytest tests/unit -q
coverage report -m
```

Coverage is a code metric. It is not a safety measure.

## Reproduce selected experiments

Run these commands from the project root. They regenerate selected
assumption-based reports:

```sh
python tools/run_precharge_assumption_sim.py
python tools/run_soc_drive_cycle_experiment.py
python tools/run_software_fault_injection_report.py
```

These are software experiments. They are not hardware tests or vehicle
validation.

## Use the AI models

The AI models have specific battery chemistries and input data. Do not use a
model with a different chemistry or different input format.

Install the optional dependency for the supplied SOC neural-network model:

```sh
python -m pip install -r environment/requirements-ai.txt
```

The supplied NMC and NMC/LCO models and the LFP SOH/RUL models are research
tools. Their results are not suitable for safety decisions. The LFP SOC AI
path is disabled because the available data do not support the required
independent validation.

See [models/ai/README.md](models/ai/README.md) for model inputs, data sources,
validation results, and limits.

## Prepare LFP model data

Raw dataset files are not included in Git. Place the required source files in
`datasets/`. Then run:

```sh
python tools/prepare_lfp_dataset.py --all
python tools/train_lfp_tree_models.py
```

The first command prepares data. The second trains the LFP SOH and RUL models.
See [models/ai/README.md](models/ai/README.md) for data requirements and
validation limits.

## More information

- [Technical documentation](docs/TECHNICAL_DOCUMENTATION.md) describes the
  system models and software design.
- [Requirements traceability matrix](docs/requirements-traceability-matrix.md)
  records requirements, evidence, and known gaps.
- [Assumptions register](docs/assumptions-register.md) lists assumptions and
  their limits.
- [Portfolio evidence register](docs/portfolio-evidence-register.md) lists
  project evidence and verification boundaries.
- [Hardware design files](hardware/kicad/) contain the KiCad project and PCB
  outputs.

## Terms

- **16S:** 16 cells connected in series.
- **BMS:** Battery management system.
- **BDU:** Battery disconnect unit. It controls pack connection behavior in
  the software model.
- **LFP:** Lithium iron phosphate.
- **NMC:** Nickel manganese cobalt.
- **LCO:** Lithium cobalt oxide.
- **PCB:** Printed circuit board.
- **SOC:** State of charge. An estimate of the remaining charge.
- **SOH:** State of health. An estimate of battery condition.
- **SOP:** State of power. An estimate of available charge or discharge power.
- **SOS:** State of safety. A software status based on selected safety inputs.
- **RUL:** Remaining useful life. An estimate of remaining service or cycle
  life.

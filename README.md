# VOLTEX BMS

*AI-driven battery management for electric mobility.*

![VOLTEX BMS product concept cover illustration](docs/figures/bms16s-product-cover.svg)

**An AI-powered 16S LiFePO4 Battery Management System integrating custom
10-layer PCB engineering, embedded systems architecture, battery diagnostics,
and AI-based SOC, SOH and RUL estimation.**

**Repository status:** 3 December 2026 · engineering prototype and research
software; not validated for battery or vehicle deployment.

VOLTEX BMS brings together pack simulation, SOC/SOH/RUL estimation,
diagnostics and protection logic, STM32G474VET3 firmware source, and a 10-layer
KiCad board design. AI inference is implemented; its evaluation and validation
remain at the research stage, and estimates are not part of primary protection.
The software models and board files are engineering evidence, not a finished,
certified, or field-deployed BMS.

The current PCB is a design study; the firmware is not validated on target
hardware. Do not connect a battery or vehicle to this design.

## System overview

A 16S pack connects sixteen cells in series. The repository models selected
pack behavior and implements software modules around that model. The diagram
shows the boundary between simulation, advisory estimates, firmware source,
and hardware design evidence; it is not a validated physical data path.

```mermaid
flowchart LR
    subgraph SIM["Software models and simulation"]
        CELL["16S LFP reference inputs"]
        PLANT["Pack / ECM scenarios"]
        SENSE["Virtual measurements"]
        CELL --> PLANT --> SENSE
    end
    subgraph EST["Estimation and diagnostics"]
        SOC["SOC: coulomb count + OCV<br/>LFP AI inference enabled"]
        HEALTH["SOH / RUL<br/>AI inference available"]
        DIAG["Sensor, voltage,<br/>thermal diagnostics"]
        SENSE --> SOC
        SENSE --> HEALTH
        SENSE --> DIAG
    end
    subgraph CTRL["Software supervisory and protection models"]
        SUP["Supervisory controller"]
        BDU["BDU state logic"]
        DIAG --> SUP --> BDU
    end
    SOC -.->|advisory only| SUP
    HEALTH -.->|advisory only| SUP
    subgraph DESIGN["Separate hardware design evidence"]
        MCU["STM32G474VET3<br/>firmware source"]
        PCB["KiCad schematic +<br/>10-layer PCB study"]
        MCU -.->|not target-validated| PCB
    end
    BDU -.->|no physical actuation demonstrated| MCU
    SIM --> REPORTS["Tests, reports,<br/>virtual dashboard"]
    EST --> REPORTS
    CTRL --> REPORTS
```

Included: cell/pack simulations, SOC/SOH/SOP/SOS/RUL software, diagnostics,
fault injection, passive/active-balancing behavioral models, a BDU state
machine, message contracts, STM32 firmware source, a browser dashboard, and a
KiCad schematic/PCB design package. None alone demonstrates behavior on a
physical battery, charger, vehicle, or load.

## PCB design preview

These are KiCad CAD-view images of the board design, not photographs of a
manufactured assembly. The detail is a crop from the same top-side view; some
footprints do not have detailed 3D bodies. Open the KiCad project for the
editable board and schematic.

![Top-side KiCad 3D CAD view of the BMS16S-A1 PCB design](docs/figures/bms16s-a1-3d-top.jpg)

![Detail crop of the BMS16S-A1 PCB CAD view](docs/figures/bms16s-a1-3d-detail.jpg)

The [footprint-placement preview](hardware/kicad/bms16s_placement.png) shows
the board layout from above. Source design and manufacturing-output files are
in [`hardware/kicad/`](hardware/kicad/); their presence does not mean the board
has been fabricated, assembled, or electrically validated.

## AI models and evaluation evidence

The three primary LFP AI models estimate SOC, SOH, and RUL, with inference
implemented in the software. LFP SOC inference is **enabled in the software
API**; it remains optional, not the default coulomb-counting/OCV baseline and
not part of primary protection. Their recorded evaluations are research-stage
evidence, not independent product validation.

The Python adapter exposes the LFP TensorFlow model. The dashboard's current
LFP SOC endpoint uses the separate Seville RF/GBT model described below; it
does not serve the TensorFlow model.

| LFP output | Architecture and training data | Input features | Recorded evaluation | Prediction output |
|---|---|---|---|---|
| **SOC** | TensorFlow multi-scale temporal CNN (kernel sizes 3, 5, 7), stacked bidirectional GRU, and 4-head temporal self-attention; Universidad de Sevilla LFP 32700 experimental cycling data | 30 consecutive samples of voltage, current, and temperature; inference derives normalized voltage, current, temperature, dV/dt, and cumulative charge | 11 whole cycles / 13,186 windows held out: MAE **5.363 SOC points**, RMSE **7.593**, R² **0.9505**, maximum error **26.888** | SOC fraction in **[0, 1]** (`AIEstimate.unit = "1"`); optional TensorFlow inference |
| **SOH** | Portable randomized regression forest; UConn 64-cell LFP/graphite reference-performance tests | Cumulative cycles, mean pulse resistance, and pulse SOC count | Whole-cell development holdout: MAE **2.66 SOH points**, RMSE **3.34**, R² **0.647**; separate held-out protocol-group evaluation: MAE **2.50**, RMSE **3.09** | Estimated SOH in percent, clipped to **[0, 110]%** |
| **RUL** | Portable randomized regression forest; same UConn LFP/graphite dataset | Cumulative cycles, SOH, and past-only SOH fade rate per 1,000 cycles | 11-group leave-one-protocol-group-out CV: MAE **650 cycles**, RMSE **943**, maximum error about **4,608** | Estimated remaining cycles to 80% SOH, clipped to **[0, 10,000] cycles** |

The inference paths are implemented and usable with their documented inputs
and dependencies. Their recorded evaluations are research-stage evidence, not
independent product validation. The SOC holdout is by cycle, not cell; the
SOH/RUL results come from one dataset used during model development. The
optional TensorFlow SOC path is exposed by the Python adapter; the dashboard
instead uses the separate Seville RF/GBT model.
That model's stored metrics (MAE 0.0071, RMSE 0.332, maximum error 73.139 SOC
points) have target/feature overlap because cumulative removed capacity helps
define both target and input; do not interpret its low average error as
independent accuracy. The repository also contains NMC/NMC-LCO model paths;
their chemistry domains and evidence are distinct and do not establish LFP
performance.

The API marks AI estimates `RESEARCH_ONLY` and warning-quality to reflect the
current validation evidence; this status does not mean inference is disabled.
Estimates must not command balancing, contactors, charging, or primary
protection. Metrics, feature contracts, source-data limits, and reproduction
instructions are in [`models/ai/README.md`](models/ai/README.md). These results
do not establish production accuracy or deployment readiness.

## Development and commercialization roadmap

Progress is gate-based; no delivery dates or commercialization commitments
are claimed.

1. **Complete software integration:** finish board-facing sensor/communication
   drivers, retain fail-safe startup, and verify firmware on the STM32 target
   with controlled test inputs.
2. **Review and build an engineering prototype:** resolve schematic/BOM and
   3D-model gaps, complete independent electrical/thermal/DFM review, then
   fabricate and inspect a low-risk prototype. No pack connection before
   review and an approved test plan.
3. **Bench validation:** characterize measurement accuracy, isolation,
   balancing, contactor/precharge behavior, fault response, and EMC with
   current-limited laboratory equipment and documented acceptance criteria.
4. **Battery-in-the-loop validation:** only after bench gates, use an
   appropriately controlled pack and qualified facility to validate
   application-specific operating limits and safety behavior.
5. **Productization decision:** establish customer/application requirements,
   independent safety and regulatory pathways, manufacturing controls,
   sourcing, service, and product-liability plans before any commercialization
   or vehicle-deployment claim.

Every phase above is future work. No battery validation, vehicle deployment,
certification, or EV readiness is claimed.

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
design files only. The last full unit-suite run (2 December 2026) reported
**114 passed tests**.
The archived regression report records **57 PASS / 1 FAIL of 58 stages**; the
failing stage is a generated-report validation check from that archived run.
The current LFP SOC CV metrics file includes a `limitations` field. Do not
describe the archived report as a full pass.

## Project status and safety boundaries

The repository contains software models, tests, simulation reports, initial
STM32 firmware source, a KiCad design, and PCB manufacturing output files. The
PCB artifacts show a 10-copper-layer design. The saved DRC report is not
evidence that the board has been manufactured, assembled, or tested.

Important project boundaries:

- This project is not safety-certified or production-qualified.
- The battery cell data and current values used in simulations are reference
  inputs. They are not approved operating limits.
- AI estimates are research results. They must not control primary battery
  protection or replace validated protection logic.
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
An initial PlatformIO firmware implementation targets the STM32G474VET3. Its
state machine has host-side regression checks, but the firmware has not been
flashed to or validated on the target board; the board-facing sensor and
communication drivers remain integration points.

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

The overview leads with SOC and an illustrative vehicle-range estimate, followed
by SOH, SOP, SOS, and RUL. The SOC display uses the digital twin's
coulomb-counted pack state; the Seville AI SOC output is withheld from the
dashboard because its evaluation has target/feature overlap and large
outliers. AI SOC remains research-only and is not used to calculate range.

The range scenario defaults to ten identical 16S1P reference modules
(51.2 kWh nominal total) and 150 Wh/km vehicle consumption. Both assumptions
are editable. Range is calculated from simulated SOC above a disclosed 10%
reserve, the digital twin's illustrative SOH reference, nominal energy, and
the selected consumption; it does not account for route, weather, speed, or
vehicle load and is not a validated vehicle prediction. The underlying 16S
module is modeled at 51.2 V, 100 Ah, and 5.12 kWh.

Select Parked, Driving, or Charging and advance a 1-, 5-, 15-, or 30-minute
deterministic step to demonstrate how the pack condition and range respond.
The synthetic condition and range assumptions are saved to
`dashboard/data/battery_checkpoint.json` and restored when the dashboard opens.
This per-user state file is ignored by Git. The dashboard starts paused and
does not represent measurements from connected hardware. SOH and RUL AI
estimates remain research-only; the demo lacks some measured aging inputs and
uses the models' published imputation values.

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

LFP SOC AI inference is implemented and enabled through
`BatteryAIEstimators.predict_soc_window(..., chemistry="LFP")`. Install the
optional TensorFlow dependency to execute the model. The API path is enabled;
the model's evaluation evidence is research-stage and it is not validated for
production or safety use. The default LFP SOC baseline remains coulomb
counting/OCV fusion.

The NMC/NMC-LCO and LFP SOH/RUL inference models are also implemented, with
chemistry-specific inputs and evaluation evidence. Their validation remains
research-stage; do not use their outputs for safety decisions. The evaluation
records and limitations for each chemistry/model family are summarized above
and detailed in the AI guide.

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

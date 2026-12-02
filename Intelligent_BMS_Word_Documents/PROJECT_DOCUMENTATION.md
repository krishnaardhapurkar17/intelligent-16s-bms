# Simulation-First 16S Intelligent Battery Management System

**Document type:** Project Technical Documentation  
**Document status:** Repository-derived baseline  
**Documentation revision:** 1.0  
**Repository evidence reviewed:** 26 November 2026 archive  
**Primary reference chemistry:** Lithium iron phosphate (LiFePO₄ / LFP)  
**Pack model:** 16S1P, EVE LF100LA Version A reference data  

> **Scope and safety notice**  
> This repository is a simulation/software evidence package accompanied by an unvalidated KiCad schematic study. It is not a production BMS, hardware release, battery test procedure, or authorization to connect a battery. No hardware build, procurement, battery connection, physical validation, PCB fabrication, vehicle operation, or certification is included in the current project scope. Do not connect a battery to the draft design. Grounded USB service is prohibited while a pack is connected. The active-balancer circuit is a schematic study and is deferred from the build/procurement baseline. Physical IMD and HVIL are not implemented.

---

## 1. Executive Summary

The **Simulation-First 16S Intelligent Battery Management System (BMS)** is an engineering project that models a 16-series-cell LFP battery pack and its associated monitoring, estimation, protection, diagnostics, balancing, communication, and lifecycle functions. The project combines Python battery and fault models, software representations of BMS subsystems, machine-learning research assets, automated unit/regression validation, generated experiment artifacts, a browser-based interactive dashboard, and a hierarchical KiCad schematic study.

The central objective is to demonstrate and evaluate BMS behavior in a controlled, repeatable software environment. The project includes normal-operation and fault-injection scenarios such as weak-cell behavior, capacity degradation, resistance growth, sensor bias/noise/missing data, thermal-state diagnostics, precharge assumptions, and supervisory/protection responses.

The dashboard is a **virtual demonstration interface**. Its displayed measurements and system states are produced by browser-side simulation code; they are not live measurements from a physical battery or PCB.

### 1.1 Project objectives

- Model a 16S LFP pack using a documented reference-cell parameter set and explicitly recorded assumptions.
- Evaluate cell/pack voltage, current, SOC, SOH, SOP, SOS, and RUL-related behavior within the limits of the available models and data.
- Implement software abstractions for the PMU, supervisory controller, protection BDU, diagnostics, thermal management, insulation-monitor status, and balancing logic.
- Inject faults and evaluate detection, localization, severity, and system response.
- Provide repeatable experiment outputs, traceability records, and automated checks.
- Demonstrate selected operating and fault scenarios through an interactive browser dashboard.
- Maintain a KiCad schematic study as a separate design artifact without implying physical readiness.

### 1.2 What this project is not

- It is not a validated automotive or stationary-storage product.
- It does not establish a certified cell model, thermal model, operating envelope, current rating, protection threshold, or component rating.
- It does not demonstrate physical contactor actuation, hardware fault independence, actual CAN bus communication, or real-time embedded execution.
- AI outputs are research-only and must not control primary protection.
- The schematic ERC result is not a safety review, SPICE validation, PCB DRC result, or fabrication release.

## 2. System Scope and Reference Configuration

### 2.1 Battery reference

| Parameter | Repository reference | Interpretation |
|---|---:|---|
| Chemistry | LiFePO₄ / LFP | Simulation chemistry |
| Cell reference | EVE LF100LA Version A | Reference data, not a controlled cell/lot specification |
| Series configuration | 16S1P | Sixteen series-connected cell models |
| Nominal cell voltage | 3.2 V | Reference value |
| Nominal pack voltage | 51.2 V | 16 × 3.2 V |
| Nominal cell capacity | 100 Ah | Reference value |
| Nominal pack energy | 5.12 kWh | Derived nominal value |
| Derived pack endpoints | 40.0–58.4 V | Derived from 2.5–3.65 V/cell record endpoints; not approved operating limits |
| 50 A current | Scenario input in selected software cases | Not a hardware rating or approved pack limit |

The reference cell file is `models/battery-parameters/eve_lf100la_vA.json`. The ECM assumptions are kept separately in `models/battery-parameters/lf100la_ecm_assumptions.json`. The assumptions register states that the ECM resistance, OCV curve, RC, and thermal parameters are synthetic or provisional and are not manufacturer-validated. The reference values must not be treated as a controlled cell specification or hardware operating envelope.

### 2.2 Scope classification

| Area | Current status | Boundary |
|---|---|---|
| 16S pack model | Implemented in software | Behavioral simulation; not a physical pack |
| Cell ECM and degradation experiments | Implemented in software | Assumption-based model and experiment evidence |
| PMU, estimators, diagnostics, supervisory logic | Implemented in software | Software abstractions; not embedded firmware running on a target |
| Protection BDU state logic | Implemented in software | Modeled state transitions; no physical contactor proof |
| Passive balancing | Implemented as a software model | Does not establish physical balancing performance |
| Active balancing | Generic behavioral model; hardware schematic study deferred | Not a selected, calibrated or approved power stage |
| AI SOH/RUL | Research-only software models | No production or safety accuracy claim |
| LFP AI SOC | Disabled | Current LFP baseline is coulomb counting/OCV fusion |
| Interactive dashboard | Implemented | Virtual demonstration; not live hardware telemetry |
| KiCad schematic | Draft design study | Not a fabrication or procurement release |
| PCB routing/fabrication | Deferred / not in current scope | No PCB release or physical validation claim |
| Physical IMD/HVIL | Not implemented | Software status abstractions only |
| KiCad SPICE simulation | Not run in the current checkpoint | No SPICE validation claim |

## 3. System Architecture

The software architecture separates the battery/plant model, sensing and power-management abstractions, estimation and diagnostics, supervisory and protection logic, communication contracts, and presentation layer.

```mermaid
flowchart TB
    subgraph Plant[Battery and plant simulation]
        CELLS[16-cell LFP pack model]
        ECM[Cell ECM, OCV-SOC and degradation]
        LOAD[Scenario current / load profile]
        CELLS --- ECM
        LOAD --> CELLS
    end
    subgraph Sensing[Measurement and monitoring abstractions]
        PMU[PMU: voltage, current, coulomb counting and quality]
        TMU[Temperature management abstraction]
        IMU[Insulation-monitor status abstraction]
        CELLS --> PMU
        CELLS --> TMU
    end
    subgraph Intelligence[Estimation and diagnostics]
        SOC[SOC estimation / OCV fusion]
        SOH[SOH estimation]
        SOP[SOP limits]
        RUL[RUL research estimator]
        DIAG[Voltage, sensor, thermal and unified diagnostics]
        PMU --> SOC
        PMU --> SOH
        PMU --> SOP
        PMU --> RUL
        PMU --> DIAG
        TMU --> SOP
        TMU --> DIAG
        IMU --> DIAG
    end
    subgraph Control[Supervisory and protection]
        SUP[Supervisory controller]
        SOS[SOS summary]
        BDU[Protection BDU state machine]
        BAL[Balancing software models]
        DIAG --> SUP
        SOP --> SUP
        SUP --> SOS
        SUP --> BDU
        CELLS --> BAL
    end
    subgraph Interface[Presentation and evidence]
        CONTRACT[Versioned transport-independent message schema]
        DASH[Browser digital-twin dashboard]
        REPORTS[CSV / JSON / plots / regression evidence]
        Control --> CONTRACT
        Plant --> DASH
        Control --> DASH
        Intelligence --> REPORTS
        Plant --> REPORTS
    end
```

The diagram represents conceptual software relationships. It does not imply a complete hardware data path, a deployed RTOS task graph, a physical CAN network, or a validated safety architecture.

### 3.1 Functional subsystem descriptions

| Subsystem | Responsibility in this project | Principal source files |
|---|---|---|
| Cell/pack plant | 16S cell state, voltage response, pack behavior and fault/degradation scenarios | `models/pack-model/lfp_16s_pack_simulation.py`, `models/pack-model/lf100la_ecm_simulation.py`, `models/pack-model/cell_configuration.py` |
| PMU | Pack measurement abstraction, measurement-quality checks and coulomb counting | `software/pmu/lfp_16s_pmu.py` |
| SOC estimation | Coulomb counting and OCV-fusion baseline | `software/estimation/lfp_soc_estimator.py`, `software/estimation/soc_drive_cycle.py` |
| SOH/RUL estimation | Model-based estimates and research-only AI adapters | `software/estimation/ai_battery_estimators.py`, `models/pack-model/lfp_16s_soh_estimator.py`, `models/pack-model/lfp_16s_rul_estimator.py` |
| SOP | Advisory charge/discharge current and power limits | `software/pmu/lfp_16s_state_of_power.py` |
| Thermal diagnostics | Temperature state classification and supervisory gating | `software/diagnostics/lfp_16s_thermal_management.py`, `models/pack-model/lfp_16s_temperature_diagnostic.py` |
| IMD abstraction | Software status/validity representation for insulation monitoring | `software/diagnostics/lfp_16s_insulation_monitor.py` |
| Diagnostics | Voltage deviation, sensor quality, fault isolation and unified diagnostic outputs | `software/diagnostics/`, `models/pack-model/lfp_16s_combined_fault_diagnostic.py` |
| Supervisory controller | Aggregates modeled diagnostics and operating context | `software/diagnostics/lfp_16s_supervisory_controller.py` |
| Protection BDU | Deterministic modeled state transitions and actuator-command outputs | `software/protection/lfp_16s_protection_bdu.py` |
| Operating-mode controller | DRIVE, CHARGE, PARK, FAULT and latched emergency-disconnect mode abstraction | `software/protection/lfp_16s_bdu_operating_mode.py` |
| Balancing | Passive bleed and generic shared-capacitor-bank behavioral model | `models/balancing/` |
| Lifecycle passport | Append-only JSONL events with hash chaining | `software/lifecycle/battery_passport.py` |
| Interface contracts | Message schema and command-authorization test abstractions | `software/interfaces/` |
| Dashboard | Interactive virtual cockpit, simulation controls, scenarios and visual telemetry | `dashboard/index.html`, `dashboard/js/`, `dashboard/css/style.css` |

### 3.2 Software protection boundary

The BDU software model is the modeled protection authority in this repository. The SOS and supervisory outputs are summaries/advisories and do not replace the BDU state machine. AI estimates are marked `RESEARCH_ONLY` and warning-quality; they must not override primary protection decisions or command safety-critical actuation.

The BDU tests establish behavior of software transitions and modeled outputs only. They do not establish independent hardware shutdown, contactor interruption capability, fault-current coverage, timing under real electrical loads, or functional-safety compliance.

## 4. Battery and Simulation Models

### 4.1 Cell equivalent-circuit model

The project includes a first-order Thevenin equivalent-circuit model. In its conventional form, terminal voltage is represented as open-circuit voltage less ohmic and polarization drops:

\[
V_t = OCV(SOC) - I R_0 - V_p
\]

The polarization branch represents a first-order dynamic response. The project stores its model assumptions separately from the reference-cell metadata. The assumptions register explicitly warns that the OCV-SOC curve, resistance values, time constants and thermal relationships are not manufacturer-validated target-cell measurements.

### 4.2 Pack construction

The 16S model represents series-connected cells carrying a common pack current. Cell SOC, capacity and resistance can vary to exercise imbalance and weak-cell behavior. The current abstraction does not fully represent parallel strings, wiring parasitics, fuses, cell-to-cell thermal coupling, production tolerances or a physical enclosure.

### 4.3 Experiments and fault scenarios

The repository contains experiment modules and result artifacts for:

- Baseline 16S pack simulation and cell-voltage behavior.
- Weak-cell capacity variation and pack-level consequences.
- Capacity degradation and SOH estimation scenarios.
- Resistance growth and resistance-fault scenarios.
- Combined capacity/resistance degradation.
- HPPC-style pulse response and parameter-identification experiments.
- Sensor bias, noise, missing, stale and invalid-measurement scenarios.
- Temperature variation and temperature-sensor fault diagnostics.
- Voltage-deviation and multi-signal fault isolation.
- Seeded Monte Carlo/robustness testing.
- Passive/active-balancing behavioral comparison.
- Precharge RC assumption model.
- SOC drive-cycle initialization experiment.

The scenario inputs and results are evidence about the configured model, not measured vehicle or battery performance. Refer to `docs/assumptions-register.md`, `docs/decision-log.md`, and the corresponding files under `results/` for assumptions and limitations.

### 4.4 Precharge model

A precharge RC model is provided as an analytical/software experiment in `models/electrical/precharge_rc.py` and `tools/run_precharge_assumption_sim.py`. Its assumptions are illustrative. The assumptions register records an ideal 58.4 V source, 100 Ω resistor, 2 mF DC link, 3 V main-close delta and 1 s timeout for that experiment, and explicitly lists omitted source impedance, leakage/load, component tolerance, contactor dynamics and thermal effects. These values are not component selections or permission to connect a pack.

The repository also contains earlier technical prose with different example precharge values. Where examples conflict, the assumptions register, circuit definition and dated decision/checkpoint records govern the current portfolio boundary; do not use a prose example as a hardware specification.

## 5. Battery State Indicators and Algorithms

| Indicator | Meaning | Current project interpretation and limitation |
|---|---|---|
| SOC | State of Charge (%) | LFP software baseline uses coulomb counting and OCV fusion. Drift and flat-plateau observability remain. LFP AI SOC is disabled. |
| SOH | State of Health (%) | Capacity and resistance-related health indicators are evaluated through scenario estimators and research datasets. They are not field-calibrated health guarantees. |
| SOP | State of Power | Advisory current/power limits based on configured voltage, resistance, capacity, SOC and temperature inputs. The documented implementation uses a first-order ohmic model and does not command protection. |
| SOS | State of Safety | Categorical summary (`NORMAL`, `WARNING`, `FAULT`, `UNKNOWN`) derived from BDU, PMU/sensor quality, thermal state, insulation status and diagnostics. It is advisory, not a safety certification or probability. |
| RUL | Remaining Useful Life | Research estimate in equivalent cycles based on degradation features and defined dataset targets. Error remains substantial; not a warranty or field-life prediction. |
| SOE | State of Energy | Energy integration/derived energy indication in the model/dashboard context; not independently validated against a physical pack. |

### 5.1 AI model scope

The repository contains both supplied NMC/NMC-LCO model assets and separate LFP RPT-derived SOH/RUL forests. These model families have different training domains and feature contracts; they must not be interchanged.

- The supplied SOC CNN-LSTM is NMC-domain and consumes a 30-sample, 10 Hz window of voltage, current and temperature. Its reported held-out evaluation is on NMC069 at 5 °C; it is not LFP evidence.
- The LFP TensorFlow SOC model is enabled for research inference through `BatteryAIEstimators.predict_soc_window`. Its 11-cycle holdout (13,186 sequence windows) reports 5.363 SOC percentage-point MAE, 7.593-point RMSE, and 26.888-point maximum absolute error. It is not cell-held-out or multi-cell validation; TensorFlow is optional.
- The dashboard endpoint uses a separate Seville RF/GBT SOC estimator. Its target is derived from cumulative capacity removed, also supplied as an input feature; the reported 0.0071-point MAE is therefore not independent accuracy evidence, and its maximum error is 73.139 points.
- The supplied SOH/RUL ensembles are trained on NASA NMC/LCO 18650 data and require their documented feature contract.
- Their portable Python implementations are checked against embedded MATLAB reference predictions. That is inference-parity evidence, not held-out predictive-accuracy evidence; no independent NMC/NMC-LCO SOH/RUL accuracy metric is claimed.
- Separate LFP SOH/RUL forests are trained from UConn 64-cell LFP/graphite reference-performance-test data. The documented whole-cell development holdout reports SOH MAE 2.66 percentage points and selected RUL MAE about 564 cycles. These development holdouts were inspected during model development.
- The selected three-feature LFP RUL model reports about 650-cycle MAE in 11-fold protocol-group evaluation. A separate one-pack, 3,000-cycle dataset stress evaluation reports about 546-cycle MAE, but its labels are defined by the dataset's final cycle and do not establish independent pack-to-pack or true end-of-life generalization.
- The LFP TensorFlow SOC model is now available for research inference under ADR-013. Its held-out-cycle evaluation is not cell-held-out or multi-cell validation; the coulomb-counting/OCV-fusion estimator remains the LFP SOC baseline.
- AI outputs remain `RESEARCH_ONLY` / warning quality and are excluded from primary protection and control.

Detailed model contracts and evaluation notes are in `models/ai/README.md`, `docs/software-interface-boundaries.md`, and the metric JSON files under `results/metrics/`.

## 6. Diagnostics, Fault Management and Balancing

### 6.1 Diagnostics

The software includes baseline voltage-deviation detection, multi-signal fault diagnosis, explicit unknown/localization states, sensor-quality checks, thermal-state diagnostics, insulation-status abstraction, and supervisory severity/evidence labels. Diagnostic severity and evidence grades are categorical descriptions of modeled estimator outputs; they are not calibrated confidence probabilities and do not prove physical root cause.

### 6.2 Sensor quality

The PMU and message abstractions can represent unavailable, invalid, stale, saturated, out-of-range and non-monotonic measurements. A plausible constant current-sensor bias cannot be identified from a single current channel alone; in that case the modeled current can still propagate into coulomb counting. This is a known observability limitation, not evidence of redundant sensor coverage.

### 6.3 Thermal behavior

The thermal modules exercise configured temperature scenarios and diagnostic/interlock logic. The current model does not represent heat generation, thermal mass, cooling flow, cell-to-cell thermal propagation or thermal runaway. Its temperature outputs are scenario checks, not thermal validation.

### 6.4 Balancing

- **Passive balancing:** resistor-bleed behavioral model with current, power, energy and SOC effects.
- **Active balancing:** generic shared-capacitor-bank charge-transfer abstraction for software comparison and interlock tests.
- **Hardware active balancing:** LTC3300-2 / transformer schematic study only; explicitly deferred from the build/procurement baseline and must remain no-populate under the current scope.

The active behavioral model does not simulate switching waveforms, parasitics, capacitor ripple, converter stability, a selected component implementation or calibrated hardware losses. No physical balancing efficiency or performance claim is made.

### 6.5 BDU operating modes

The mode-level abstraction represents DRIVE, CHARGE, PARK, FAULT and a latched EMERGENCY_DISCONNECT state. It resolves operating-mode requests and records mode state; it does not replace or directly establish physical contactor behavior. Emergency reset is constrained by the modeled protection-fault state. See `docs/bdu-state-machine.md`.

## 7. Communication, Interfaces and Lifecycle

### 7.1 Message schema

`software/interfaces/message_schema.py` defines a versioned, transport-independent message contract. Messages include type, Unix timestamp, quality state, value, engineering unit, positive scale factor and optional one-based cell index (1–16). Invalid, unavailable and stale values must not be treated as current measurements. Freshness limits are caller-supplied; the helper does not synchronize clocks.

This is not a complete CAN implementation: CAN identifiers, arbitration, serialization width, frame allocation, bus timing and physical transceiver integration are not established by the message schema.

### 7.2 Command authorization abstraction

`software/interfaces/command_authorization.py` provides testable principal/role/allow-list behavior. Credentials are simulation inputs. There is no cryptographic authentication, key management, replay protection, secure boot or production cybersecurity implementation. Do not use this abstraction to authorize real equipment.

### 7.3 Battery lifecycle passport

`software/lifecycle/battery_passport.py` appends JSON Lines events and uses SHA-256 hash chaining to make edits/reordering detectable during replay. Without an external hash anchor it cannot detect whole-file replacement or tail truncation. Durable storage, retention policy, external identity and regulatory battery-passport compliance are not modeled.

## 8. Interactive Digital-Twin Dashboard

### 8.1 Purpose

The dashboard is a browser-based virtual demonstration platform. It is intended to make modeled pack state, operating modes, simulation controls, fault scenarios and selected diagnostics easier to inspect during a project demonstration.

### 8.2 Main interface areas

The dashboard source contains a driver/cockpit view and a simulation-oriented view. The interface includes pack indicators such as SOC, voltage, current, power, SOP, temperature, cell balance, SOH/RUL, session energy, cell display, operating mode, SOS and BDU state. It also contains simulation playback/reset/speed controls, scenario controls, emergency-stop/fault-clear interactions, CSV export and a trip-energy estimation panel.

The simulation implementation is distributed across:

| File | Role |
|---|---|
| `dashboard/index.html` | Dashboard structure and interface elements |
| `dashboard/css/style.css` | Layout and visual styling |
| `dashboard/js/simulation_engine.js` | Browser-side simulation state and update logic |
| `dashboard/js/scenarios.js` | Scenario definitions and fault demonstrations |
| `dashboard/js/ui_controller.js` | UI interaction and display updates |
| `dashboard/js/charts.js` | Chart rendering |
| `dashboard/js/can_bus.js` | Modeled CAN message/bus visualization logic |
| `dashboard/js/bms_ai_models.js` | Browser-side AI/model demonstration logic |
| `dashboard/server.py` | Local static server and project status endpoints |

Dashboard labels or simulated bus traffic must not be interpreted as proof of physical CAN traffic, connected sensors, contactor actuation or AI deployment on an embedded target.

### 8.3 Local server endpoints

`dashboard/server.py` serves the dashboard and provides:

- `/api/status` — static project metadata/status response.
- `/api/project-meta` — project-root and documentation path metadata.

The status endpoint returns descriptive constants. It is not a live hardware telemetry API.

## 9. Hardware Schematic Study

The hardware workspace contains a hierarchical KiCad schematic study with AFE, controller, power/auxiliary and active-balancer sheets, plus generated netlists, BOM drafts and ERC reports. The schematic is a control-board design study; pack current and high-voltage switching remain external through application-selected contactors, fuse, shunt and precharge components.

### 9.1 Current hardware status

- The integrated KiCad schematic is captured as a draft design study.
- `hardware/requirements-status.md` records a KiCad 10.0.6 ERC result of 0 errors and 0 warnings with `--severity-all`; four check classes remain excluded in the project configuration.
- ERC does not establish correct electrical behavior, safety, component suitability, PCB manufacturability or release readiness.
- No routed PCB, PCB DRC result, fabricated board, battery hookup, bench validation or vehicle qualification is included in the current scope.
- External contactors, fuse, shunt, cables and precharge components are not selected or approved.
- Physical IMD/HVIL is not implemented.
- Grounded USB service is prohibited while a pack is connected because the USB connector is not galvanically isolated from BMS GND/VSS.
- Active balancing remains a schematic study and no-populate in the current build/procurement baseline.
- KiCad SPICE simulation was not run in the current checkpoint.

See `hardware/README.md`, `hardware/requirements-status.md`, `hardware/design-basis.md`, `hardware/circuit-definition.md` and `hardware/bom/README.md` before interpreting any hardware artifact.

## 10. Repository Structure

```text
.
├── dashboard/                  # Browser digital-twin UI and local server
│   ├── css/
│   └── js/
├── docs/                       # Project, technical, audit and governance records
├── environment/                # Python dependency requirement files
├── hardware/                   # KiCad schematic study, BOM and design basis
│   ├── bom/
│   └── kicad/
├── models/                     # Battery, pack, electrical, balancing and AI models
│   ├── ai/
│   ├── balancing/
│   ├── battery-parameters/
│   ├── electrical/
│   └── pack-model/
├── outputs/                    # Reconciliation and project-tracking artifacts
├── results/                    # Experiment outputs, metrics, plots and reports
│   ├── figures/
│   ├── metrics/
│   └── regression/
├── software/                   # PMU, estimation, diagnostics, protection, interfaces
│   ├── diagnostics/
│   ├── estimation/
│   ├── interfaces/
│   ├── lifecycle/
│   ├── pmu/
│   └── protection/
├── tests/                      # Unit and regression validation
│   ├── regression/
│   └── unit/
├── tools/                      # Dataset preparation, experiment and export scripts
└── Intelligent_BMS_Word_Documents/ # Project governance documents and trackers
```

The archive also contains generated and historical artifacts. Consult the relevant README and evidence register before treating any output as a current release deliverable.

## 11. Environment Setup

### 11.1 Prerequisites

- Python 3.11+ is recommended for the repository workflow; the archived regression report records Python 3.13.7. Use a version compatible with the pinned project dependencies.
- `pip` and `venv`.
- A modern desktop browser for the dashboard.
- Optional: MATLAB to regenerate the supplied MATLAB-exported model assets.
- Optional: KiCad 10.0.6 to inspect the schematic artifacts.

The core dependency list includes NumPy, SciPy, pandas, Matplotlib and PyBaMM. The AI requirements file adds TensorFlow CPU for the supplied Keras SOC model. Development requirements include pytest and coverage. Review the requirement files before installation.

### 11.2 Create a virtual environment

From the repository root:

```bash
python -m venv .venv
```

Activate it on Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
```

Activate it on macOS/Linux:

```bash
source .venv/bin/activate
```

Install core dependencies:

```bash
python -m pip install --upgrade pip
python -m pip install -r environment/requirements-core.txt
```

Install optional AI dependencies only when using the supplied Keras SOC model:

```bash
python -m pip install -r environment/requirements-ai.txt
```

Install development/test dependencies:

```bash
python -m pip install -r environment/requirements-dev.txt
```

The requirement files may include nested `-r` references. Avoid mixing dependencies from unrelated Python environments.

## 12. Running the Project

### 12.1 Start the dashboard

From the repository root:

```bash
python dashboard/server.py
```

Open the local address printed by the server, normally:

```text
http://localhost:8050/
```

The dashboard can also be opened directly at `http://localhost:8050/index.html`. Stop the server with `Ctrl+C`.

### 12.2 Run unit tests

From the repository root:

```bash
python -m pytest tests/unit -q
```

### 12.3 Run the regression workflow

From the repository root:

```bash
python tests/regression/run_regression.py
```

The harness runs registered scripts, records status and execution metadata, checks expected experiment artifacts, and writes reports under `results/regression/`. Some stages regenerate metrics and plots under `results/`.

### 12.4 Validate report artifacts and traceability individually

```bash
python tests/regression/validate_reports.py
python tests/regression/validate_traceability.py
python tests/regression/check_reproducibility.py
```

Run these from the repository root so relative paths resolve correctly. Review generated outputs and the report JSON after execution; a script's exit status and the regression summary are the authoritative results for that run.

### 12.5 Run selected experiment tools

Examples of project-level tools include:

```bash
python tools/run_precharge_assumption_sim.py
python tools/run_soc_drive_cycle_experiment.py
python tools/run_software_fault_injection_report.py
python tools/evaluate_fault_diagnostic_grid.py
python tools/evaluate_lfp_rul_group_cross_validation.py
```

Check each script's argument parser and the relevant experiment documentation before running it. Some dataset preparation/training workflows require large external datasets and substantial local storage; see `models/ai/README.md` and the tool source before executing them.

## 13. Verification and Evidence Status

### 13.1 Evidence categories

The project distinguishes software behavior verification, experiment artifact integrity, traceability, and physical/hardware validation. These are not interchangeable.

- Unit tests verify selected software functions and interfaces under test inputs.
- Regression stages execute registered scenarios and check outputs.
- Artifact checks validate expected generated files and selected report structure.
- Traceability checks confirm that requirement evidence paths exist and map to registered verification records.
- Reproducibility checks compare outputs under documented seeded conditions.
- None of these establishes physical battery safety, hardware performance, product qualification or certification.

### 13.2 Archived regression snapshot

The archive contains a regression report timestamped **24 November 2026**. That report records:

| Measure | Archived result |
|---|---:|
| Registered scripts | 58 |
| Passed | 57 |
| Failed | 1 |
| Errors / timeouts / missing / blocked | 0 / 0 / 0 / 0 |
| Experiment artifact stages | 37/37 passed |
| Expected artifact files | 112 |
| Regression execution time | 136.747 s |
| Overall regression status | **FAIL** |

The single failure is **Generated report validation**. Its output states that `results/metrics/lfp_soc_cv_metrics.json` is missing explicit limitations. The other listed generated-report checks pass. Therefore, this archive must not be described as a completely passing 58/58 regression run.

The same archived traceability report records 33 requirements checked, 33 with all referenced evidence paths present, and 23 scenario rows checked. This is evidence-path validation, not proof that every requirement is physically realized or independently validated.

The dated `docs/WORK_CHECKPOINT.md` also records a later-scope software evidence checkpoint of 58/58 regression stages, 37/37 artifact-producing stages, 112 expected files, 9/9 report checks, 33/33 mappings and 113 unit tests. That checkpoint is dated 21 November 2026, while the archived machine-readable regression report is dated 24 November 2026 and shows 57/58. These records are not reconciled in the supplied archive. This documentation reports the machine-readable archive result as the directly inspectable run output and flags the checkpoint discrepancy rather than silently combining the two.

### 13.3 Historical unit-test and coverage evidence

The work checkpoint's 113-test count was a 21 November snapshot. A fresh
2 December 2026 run of `python -m pytest tests/unit -q` reports 114 passed.
Earlier test/coverage results in the checkpoint and
`results/metrics/unit_test_coverage.json` remain historical snapshots.

### 13.4 Hardware verification status

KiCad ERC is recorded as 0 errors and 0 warnings for the draft schematic, with four rule classes excluded. PCB routing/DRC, fabrication, SPICE simulation, battery connection, physical tests, hardware performance validation and vehicle qualification are not established by that ERC result.

## 14. Known Limitations and Engineering Constraints

1. **Cell model:** ECM and OCV assumptions are synthetic/provisional and not validated against controlled target-cell measurements.
2. **Pack model:** series-cell abstraction omits several physical effects, including detailed wiring, parallel strings, cell thermal coupling and production tolerances.
3. **SOC:** coulomb-counting drift and LFP flat-plateau OCV ambiguity remain; LFP AI SOC is disabled.
4. **SOH/RUL AI:** research-only datasets, development-set exposure, limited external evidence and substantial RUL error prevent production claims.
5. **Thermal model:** no heat-generation, thermal-mass, coolant-flow, propagation or runaway model.
6. **Sensor diagnosis:** single-channel plausible current bias is not independently observable without redundant reference information.
7. **SOP/SOS:** advisory outputs, not certified limits or independent safety mechanisms.
8. **BDU:** software state machine only; no physical contactor, fuse, coil driver or independent hardware shutdown validation.
9. **Balancing:** active balancing is a generic software abstraction; physical active-balancer candidate is deferred/no-populate.
10. **CAN:** transport-independent message contract and browser-side bus simulation do not establish physical CAN integration or timing.
11. **Cybersecurity:** command authorization is a test abstraction, not production authentication or secure communications.
12. **Lifecycle log:** hash chaining has no external anchor and cannot detect all forms of whole-file replacement/truncation.
13. **Dashboard:** simulated telemetry and controls do not represent live hardware.
14. **Hardware:** no fabrication, physical bring-up, battery connection, hardware performance validation or vehicle qualification.
15. **Evidence status:** the archive's 24 November regression report has one report-validation failure; the 21 November checkpoint's 58/58 claim is inconsistent with that report.

## 15. Safety and Use Restrictions

- Do not connect a battery or external high-voltage source to the draft schematic based on this documentation.
- Do not use simulation values, example thresholds or the 50 A scenario input as hardware ratings or protection settings.
- Do not procure external contactors, fuses, shunts, cables or precharge parts from the illustrative model values.
- Do not populate the active-balancer schematic under the current scope.
- Do not use grounded USB service while a pack is connected.
- Do not use AI estimates as primary protection inputs or commands.
- Do not interpret software IMD/HVIL abstractions as physical insulation/interlock protection.
- Any future hardware activity requires a separately authorized engineering scope, controlled cell/application requirements, component selection, independent design review, PCB verification, and a defined physical validation plan.

## 16. Key Documentation and Evidence References

| File | Purpose |
|---|---|
| `docs/WORK_CHECKPOINT.md` | Dated scope/status decisions and progress checkpoint |
| `docs/PROJECT_AUDIT_REPORT.md` | Detailed subsystem and repository audit |
| `docs/TECHNICAL_DOCUMENTATION.md` | Earlier technical narrative and model descriptions; read with the current assumptions/status records |
| `docs/assumptions-register.md` | Model assumptions, provenance and limitations |
| `docs/decision-log.md` | Project decisions and scope changes |
| `docs/requirements-traceability-matrix.md` | Requirement-to-evidence mapping |
| `docs/software-interface-boundaries.md` | Software contracts and explicit abstraction boundaries |
| `docs/bdu-state-machine.md` | BDU mode/state behavior |
| `docs/adr-002-simulation-reproducibility.md` | Reproducibility and random-seed decision |
| `docs/portfolio-evidence-register.md` | Portfolio evidence register |
| `docs/source-document-audit.md` | Source-document review record |
| `hardware/README.md` | Hardware workspace and schematic-study contents |
| `hardware/requirements-status.md` | Hardware scope disposition and deferred tasks |
| `hardware/design-basis.md` | Hardware design assumptions and boundaries |
| `hardware/circuit-definition.md` | Circuit definition and release gates |
| `models/ai/README.md` | AI asset domains, features, evaluation and limitations |
| `results/regression/regression_summary.txt` | Archived regression run summary |
| `results/regression/regression_report.json` | Machine-readable archived regression results |
| `results/regression/traceability_validation.json` | Archived requirement evidence-path validation |
| `results/regression/reproducibility_report.json` | Seeded experiment reproducibility record |

## 17. Change Control and Documentation Maintenance

When a model, dataset, interface, assumption, test, dashboard behavior or hardware schematic changes:

1. Update the relevant source documentation and assumptions register.
2. Update requirement traceability and the evidence register where applicable.
3. Record scope-impacting decisions in `docs/decision-log.md`.
4. Re-run the relevant unit/regression/experiment checks.
5. Review generated CSV/JSON/plot artifacts and update expected-artifact manifests if their intended outputs change.
6. Keep historical results distinguishable from fresh runs, including timestamps and environment metadata.
7. Preserve the distinction between implemented software behavior, simulated behavior, schematic design study, deferred work and physically validated behavior.

A passing test demonstrates only the behavior covered by that test under its configured assumptions. It does not convert a provisional model input into a measured parameter or a software abstraction into a hardware safety function.

---

**End of document**

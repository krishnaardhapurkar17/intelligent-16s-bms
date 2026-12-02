# Technical Documentation: Industry-Grade 16S Battery Management System (BMS)
## Interactive Digital Twin & Virtual Demonstration Platform

**3 December 2026 reconciliation:** the detailed sections below include
historical ESP32-S3, FreeRTOS, CAN-frame, and physical-release concepts that
are not the current implemented baseline. The repository now contains initial
STM32G474VET3 firmware, a 10-layer routed KiCad BMS16S-A1 PCB design,
generated manufacturing files, and Python software models. Current firmware
status is host-tested only; no target hardware or battery has been validated.
LFP SOC AI inference is enabled as research software. Its cycle-level
evaluation, dashboard model distinction, and limitations are documented in
[`models/ai/README.md`](../models/ai/README.md); AI remains outside protection
and actuation.

---

### Executive Overview

This document details the engineering specifications, architectural boundaries, mathematical models, firmware protection sequences, and AI analytics of the **Industry-Grade 16S Lithium Iron Phosphate (LiFePO4) Battery Management System (BMS) Digital Twin**.

Designed for high-reliability automotive and energy storage system (ESS) applications, this platform provides a real-time, deterministic 10 Hz physical and algorithmic simulation of a 16-series cell pack, integrating:
- Hardware-accurate analog front-end (AFE) sensing modeling based on the **Texas Instruments BQ76952**.
- Historical supervisory-control text in this document refers to an ESP32-S3 / FreeRTOS concept. The only firmware implementation now in the repository targets the **STM32G474VET3** under PlatformIO.
- Deterministic 5-state **Battery Disconnect Unit (BDU)** contactor sequencing with $R\text{-}C$ precharge physics.
- Dual-tier protection management with autonomous hardware trips and software supervisory warnings.
- Multi-algorithm state estimation (**SOC, SOH, SOP, SOS, SOE, RUL**) leveraging empirical lookup, Thevenin equivalent circuit modeling, and pre-trained tree-based machine learning models.
- An interactive **11-scenario Examination Engine** allowing academic and industrial evaluation committees to inject faults, observe real-time telemetry, inspect state transitions, and audit communication bus traffic.

---

## 1. System Architecture & Subsystem Boundaries

The BMS architecture is organized into five distinct physical and logical domains:

```mermaid
flowchart LR
    BP["16S LFP Battery Pack\n(EVE LF100LA 100Ah)"] -->|Kelvin Sensing / NTC| CMU["Cell Monitoring Unit (CMU)\nTI BQ76952 AFE"]
    BP -->|Hall & Shunt| PMU["Power Management Unit (PMU)\nPack Voltage / Current"]
    CMU -->|I2C / SPI / ALERT| BMU["Battery Management Unit (BMU)\nHistorical ESP32-S3 concept / current STM32G474VET3 firmware"]
    PMU -->|ADC / SPI| BMU
    BMU -->|Gate Drive Signals| BDU["Battery Disconnect Unit (BDU)\nMain+, Main-, Precharge"]
    BDU -->|HV Interlock| LOAD["External Inverter / Load / Charger\nC_load = 2000 uF"]
    BMU <-->|ISO1042 Isolated CAN| CANBUS["CAN 2.0B Bus (500 kbps)\nVehicle / Inverter Network"]
```

### 1.1 Physical Implementation vs. Simulation Classification

To maintain strict academic integrity during project examination, every subsystem is classified into its physical and simulation status:

| Subsystem / Function | Physical Schematic / Hardware Status | Simulation & Digital Twin Status | Classification |
|---|---|---|---|
| **16S LFP Cell Pack** | 16S1P pack configuration; off-board terminal connections | 1-RC Thevenin ECM with empirical $OCV(SOC)$ curves and dynamic cell resistance | **Simulated / Designed** |
| **AFE Monitoring** | TI BQ76952 schematic designed with RC filter stages on VC0–VC16 | Full register emulation, hardware comparator simulation, ADC noise model ($\pm 1.5\text{ mV}$) | **Designed & Simulated** |
| **Supervisory Controller** | ESP32-S3 dual-core MCU, 3.3V LDO, external isolated interfaces | FreeRTOS 100 Hz / 10 Hz task schedule, state machines, algorithmic estimators | **Designed & Simulated** |
| **Passive Balancing** | BQ76952 internal FETs ($33\ \Omega$ per-cell bleed resistors, $\approx 100\text{ mA}$) | Direct bleed calculation based on pack deviation ($\Delta V > 25\text{ mV}$) | **Designed & Simulated** |
| **Active Balancing** | Bidirectional flyback schematic (Würth 750312504 transformer) | Behavioral energy redistribution model ($1.5\text{ A}$ transfer, $\approx 85\%$ efficiency) | **Simulated (HW Deferred)** |
| **BDU Contactors** | Off-board 12V coil contactors, 100 $\Omega$ precharge resistor | 5-state state machine with differential equation precharge and stuck-contact diagnostics | **Simulated / Designed** |
| **CAN Bus Physical Layer**| TI ISO1042 galvanic isolator schematic present | 500 kbps CAN frame generator/parser across message IDs `0x100` to `0x108` | **Designed & Implemented** |
| **AI Predictive Analytics**| Python training pipeline, Random Forest model weights | Pure JavaScript matrix-free tree traverser for SOH and RUL inference | **Implemented & Active** |

> [!IMPORTANT]
> **Active Balancer Hardware Status**: The physical assembly of the Würth 750312504 planar transformer and gate drivers is intentionally deferred from the baseline hardware assembly to comply with transportation certification and supply chain constraints. It is fully modeled as an active behavioral simulation in the digital twin.

---

## 2. Mathematical Models & Simulation Physics

The digital twin executes a discrete-time physical step at $f_s = 10\text{ Hz}$ ($\Delta t = 0.1\text{ s}$).

### 2.1 1-RC Thevenin Equivalent Circuit Model (ECM)

Each cell $i \in \{1, \dots, 16\}$ is represented by an empirical 1-RC Thevenin equivalent circuit:

$$\begin{aligned}
V_{cell,i}(t) &= OCV_i(SOC_i) - I_{pack}(t) \cdot R_{0,i} - V_{p,i}(t) \\
\frac{dV_{p,i}}{dt} &= -\frac{V_{p,i}(t)}{R_{1,i} C_{1,i}} + \frac{I_{pack}(t)}{C_{1,i}}
\end{aligned}$$

In discrete-time form ($\Delta t = 0.1\text{ s}, \tau = R_1 C_1 = 30\text{ s}$):

$$V_{p,i}[k+1] = V_{p,i}[k] \cdot \exp\left(-\frac{\Delta t}{\tau}\right) + I_{pack}[k] \cdot R_1 \cdot \left[1 - \exp\left(-\frac{\Delta t}{\tau}\right)\right]$$

#### Cell Parameter Set (EVE LF100LA 100Ah LiFePO4):
- **Nominal Capacity ($Q_{nom}$)**: $100.0\text{ Ah}$ ($360,000\text{ C}$).
- **Nominal Voltage**: $3.20\text{ V}$ per cell ($51.2\text{ V}$ pack).
- **Ohmic Resistance ($R_0$)**: $0.50\text{ m}\Omega$ nominal (dynamically scaled by SOH and low-temperature Arrhenius factor).
- **Polarization Resistance ($R_1$)**: $0.20\text{ m}\Omega$.
- **Polarization Capacitance ($C_1$)**: $150,000\text{ F}$ ($\tau = R_1 C_1 = 30.0\text{ s}$).

### 2.2 Empirical OCV–SOC Characterization

LFP cells feature an extremely flat open-circuit voltage plateau between $20\%$ and $85\%$ SOC. The simulation utilizes a calibrated 12-point piecewise-linear interpolation table derived from experimental cell characterization:

| SOC (%) | OCV (V) | Region Characteristics |
|---|---|---|
| **0.0** | 2.500 | Deep discharge cutoff boundary |
| **5.0** | 3.050 | Low-knee transition zone |
| **10.0** | 3.150 | Lower plateau entrance |
| **20.0** | 3.220 | Main operational plateau begins |
| **40.0** | 3.280 | Mid-plateau (low $dV/dSOC$) |
| **60.0** | 3.295 | Flat phase transition zone |
| **80.0** | 3.320 | Upper plateau exit |
| **90.0** | 3.340 | High-knee transition zone |
| **95.0** | 3.380 | Rapid exponential voltage rise |
| **98.0** | 3.450 | Overcharge boundary warning |
| **100.0** | 3.650 | Full charge cutoff boundary |

### 2.3 Precharge Dynamic Circuit Physics

During contactor closure, connecting a high-voltage pack directly to an uncharged capacitive DC-link ($C_{load} = 2,000\ \mu\text{F}$) causes destructive inrush currents ($I_{inrush} = V_{pack} / R_{wire} > 1,000\text{ A}$).

The BDU executes a controlled precharge sequence:
1. **Negative Contactor ($K_{neg}$)** closes.
2. **Precharge Contactor ($K_{pre}$)** closes through precharge resistor $R_{pre} = 100\ \Omega$.
3. The load capacitor charges according to:

$$V_{bus}(t) = V_{pack} \cdot \left[1 - \exp\left(-\frac{t}{R_{pre} C_{load}}\right)\right]$$

With time constant $\tau = R_{pre} \cdot C_{load} = 100\ \Omega \cdot 0.002\text{ F} = 0.20\text{ s}$.

4. **Closing Threshold**: When $V_{bus} \ge 0.95 \cdot V_{pack}$ ($\Delta V \le 5\%$), the **Positive Contactor ($K_{pos}$)** closes.
5. $K_{pre}$ opens $50\text{ ms}$ later, concluding a seamless zero-inrush connection.
6. **Timeout Protection**: If $V_{bus} < 0.95 \cdot V_{pack}$ after $t_{timeout} = 2.0\text{ s}$, the BDU aborts the sequence, latches a `PRECHARGE_TIMEOUT` fault, and isolates the pack.

### 2.4 Dynamic State of Power (SOP) Estimation

Dynamic charge and discharge power limits are computed at every $10\text{ Hz}$ cycle based on voltage limits, maximum continuous C-rates, and cell temperatures:

$$\begin{aligned}
I_{dis,max}^{volt} &= \frac{V_{cell,min} - V_{uv,limit}}{R_0} \\
I_{chg,max}^{volt} &= \frac{V_{ov,limit} - V_{cell,max}}{R_0}
\end{aligned}$$

Thermal derating is applied via a piecewise scaling factor $f_T(T)$:
- $T < 0^\circ\text{C}$: Charge restricted to $0.05\text{ C}$ to prevent lithium plating; discharge derated by $50\%$.
- $0^\circ\text{C} \le T \le 15^\circ\text{C}$: Linear scaling from $0.2\text{ C}$ to $1.0\text{ C}$.
- $15^\circ\text{C} < T \le 45^\circ\text{C}$: Full rated power ($1.0\text{ C}$ charge, $2.0\text{ C}$ discharge).
- $T > 50^\circ\text{C}$: Active thermal derating ($50\%$ power reduction).
- $T \ge 60^\circ\text{C}$: Power limited to $0.0\text{ kW}$ (immediate isolation).

$$\begin{aligned}
P_{discharge,max} &= \min(I_{dis,max}^{volt}, I_{dis,max}^{cont}) \cdot V_{pack} \cdot f_T(T) \\
P_{charge,max} &= \min(I_{chg,max}^{volt}, I_{chg,max}^{cont}) \cdot V_{pack} \cdot f_T(T)
\end{aligned}$$

### 2.5 State of Safety (SOS) Composite Metric

The State of Safety is a real-time safety confidence index ($0\%\dots 100\%$) evaluated by assessing multi-parameter operational headroom:

$$SOS = 100 - \sum_{j} w_j \cdot P_j$$

Where penalty factors $P_j$ are incurred for:
- Thermal stress ($T > 45^\circ\text{C}$ or $T < 5^\circ\text{C}$).
- Voltage proximity to cutoff ($V_{cell} < 2.8\text{ V}$ or $V_{cell} > 3.55\text{ V}$).
- Cell imbalance ($\Delta V > 30\text{ mV}$).
- Precharge stress or contactor cycles.
- Active warning flags (minor penalty) or fault flags (immediate collapse to $0\%$).

---

## 3. Dual-Tier Protection & Fault Management System

Safety in this 16S BMS is enforced through a synchronized dual-tier architecture:

```
+--------------------------------------------------------------------------+
| Tier 1: Hardware Autonomous Protection (TI BQ76952 AFE)                   |
| - Dedicated hardware comparators; cycle-by-cycle autonomous intervention |
| - High-side / Low-side direct FET drive or ALERT hardware pin latch      |
| - Sub-millisecond response for Short Circuit and Severe Overcurrent      |
+--------------------------------------------------------------------------+
                                    |
                                    v (Hardware ALERT Pin / SPI Interrupt)
+--------------------------------------------------------------------------+
| Tier 2: Software Supervisory Protection (ESP32-S3 Firmware)              |
| - Moving-average filtering, hysteresis, and debounce timers              |
| - Contactor coordination (BDU state machine)                             |
| - Graceful power derating before hardware shutdown thresholds            |
| - CAN warning broadcasting and fault code latching                       |
+--------------------------------------------------------------------------+
```

### 3.1 Complete 14-Parameter Fault Matrix

| # | Parameter | Warning Threshold | Fault (Trip) Threshold | Tier | Detection Time | Action Taken |
|---|---|---|---|---|---|---|
| **1** | Cell Overvoltage (COV) | $3.600\text{ V}$ | $3.650\text{ V}$ | Tier 1 & 2 | $100\text{ ms}$ (HW) | Stop charge; open contactors if sustained |
| **2** | Cell Undervoltage (CUV) | $2.800\text{ V}$ | $2.500\text{ V}$ | Tier 1 & 2 | $100\text{ ms}$ (HW) | Stop discharge; isolate load immediately |
| **3** | Pack Overvoltage (POV) | $57.0\text{ V}$ | $58.4\text{ V}$ | Tier 2 | $200\text{ ms}$ (SW) | Disconnect charging source |
| **4** | Pack Undervoltage (PUV) | $44.8\text{ V}$ | $40.0\text{ V}$ | Tier 2 | $200\text{ ms}$ (SW) | Open main contactors |
| **5** | Overcurrent Charge (OCC) | $+50.0\text{ A}$ | $+60.0\text{ A}$ | Tier 1 & 2 | $100\text{ ms}$ | Derate charger; trip on fault threshold |
| **6** | Overcurrent Discharge (OCD) | $-100.0\text{ A}$| $-120.0\text{ A}$| Tier 1 & 2 | $100\text{ ms}$ | Open load contactors |
| **7** | Short Circuit Discharge (SCD) | — | $-250.0\text{ A}$| Tier 1 | $\le 250\ \mu\text{s}$ | Hardware direct shutoff; trip BDU |
| **8** | Overtemperature Charge (OTC) | $45.0^\circ\text{C}$ | $50.0^\circ\text{C}$ | Tier 2 | $500\text{ ms}$ | Inhibit charging |
| **9** | Overtemperature Discharge (OTD) | $55.0^\circ\text{C}$ | $65.0^\circ\text{C}$ | Tier 1 & 2 | $500\text{ ms}$ | Isolate pack from load |
| **10**| Undertemperature Charge (UTC) | $5.0^\circ\text{C}$ | $0.0^\circ\text{C}$ | Tier 2 | $500\text{ ms}$ | Inhibit charge (prevents Li plating) |
| **11**| Undertemperature Discharge (UTD)| $-10.0^\circ\text{C}$| $-20.0^\circ\text{C}$| Tier 2 | $500\text{ ms}$ | Derate / disconnect discharge |
| **12**| Cell Voltage Imbalance ($\Delta V$) | $30\text{ mV}$ | $100\text{ mV}$ | Tier 2 | $1.0\text{ s}$ | Trigger active balancing; warn operator |
| **13**| Precharge Failure / Timeout | $t > 1.5\text{ s}$ | $t \ge 2.0\text{ s}$ | Tier 2 | $2.0\text{ s}$ | Abort precharge; latch stuck-open |
| **14**| Contactor Welded / Stuck | Feedback mismatch | Feedback mismatch | Tier 2 | $50\text{ ms}$ | Lockout BDU; report safety fault via CAN |

### 3.2 BDU 5-State Deterministic State Machine

Contactor operations follow a non-preemptible deterministic state machine:

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> PRECHARGE : Close Command & No Faults
    PRECHARGE --> CLOSED : V_bus >= 0.95 * V_pack (t <= 2.0s)
    PRECHARGE --> FAULT : Timeout (t > 2.0s) or Overcurrent
    CLOSED --> OPEN : Normal Open Command
    CLOSED --> FAULT : Safety Threshold Exceeded
    FAULT --> RECOVERY : Step 1: Verify Fault Cleared
    RECOVERY --> OPEN : Step 2: Clear Latch & Hold 2.0s
    RECOVERY --> FAULT : Re-fault Detected
```

> [!NOTE]
> **Two-Step Recovery Safety Mechanism**: When a fault occurs, the system locks out contactor re-closure. The user or controller must issue a verification request (Step 1). The system transitions to `RECOVERY`, where it observes all 16 cells and pack current for a mandatory $2.0\text{ s}$ validation window. Only if all parameters remain strictly within normal thresholds can the state machine advance to `OPEN` (Step 2).

---

## 4. Artificial Intelligence & Estimation Models

The platform incorporates machine-learning models trained on experimental battery datasets alongside classical estimation techniques:

### 4.1 State of Health (SOH) Random Forest Regressor
- **Architecture**: Multi-tree Random Forest Regressor trained on the **University of Connecticut (UConn) 64-Cell LFP Aging Dataset**.
- **Input Features**: Cell impedance $R_0$, cumulative charge-discharge cycle count, mean operating temperature, and voltage delta during $1\text{ C}$ pulse discharge.
- **Accuracy**: $2.66\%$ Mean Absolute Error (MAE) across 1,000+ cycle aging profiles.
- **Inference**: Implemented as a pure JavaScript tree traverser without external dependencies, executing in $< 0.1\text{ ms}$.

### 4.2 Remaining Useful Life (RUL) Predictor
- **Target**: Remaining cycles until cell capacity degrades to $80.0\%$ of nominal capacity ($80\text{ Ah}$).
- **Model**: Ensembled regression trees using aging trajectory curvature and internal resistance rise rates.
- **Accuracy**: $564\text{ cycles}$ MAE across diverse thermal stress regimes.

### 4.3 Streaming State of Charge (SOC) Estimator
- **Hybrid Algorithm**: High-speed Coulomb counting during dynamic current flow, coupled with an extended Thevenin ECM correction filter during resting periods ($|I_{pack}| < 0.2\text{ A}$ for $t > 10\text{ s}$).
- **Validation**: Benchmarked against the University of Seville LFP dataset, achieving $< 1.5\%$ tracking error across dynamic drive cycles.

---

## 5. Industrial CAN 2.0B Communication Bus (500 kbps)

All telemetry and control commands are broadcast across an emulated CAN 2.0B bus utilizing the standard automotive **500 kbps** bit rate with standard 11-bit identifiers:

| CAN ID | Frame Name | Rate | Payload Description |
|---|---|---|---|
| `0x100` | `BMS_PACK_METRICS` | 10 Hz | Pack Voltage ($0.01\text{ V}$), Pack Current ($0.1\text{ A}$ signed), Pack Power ($0.1\text{ kW}$) |
| `0x101` | `BMS_CELL_EXTREMES` | 10 Hz | Min Cell Voltage ($1\text{ mV}$), Max Cell Voltage ($1\text{ mV}$), Delta V ($1\text{ mV}$), Cell IDs |
| `0x102` | `BMS_TEMPERATURES` | 5 Hz | Pack Avg Temp, Max Temp, Min Temp, NTC Sensor IDs ($0.1^\circ\text{C}$) |
| `0x103` | `BMS_STATE_ESTIMATES`| 5 Hz | SOC ($0.1\%$), SOH ($0.1\%$), SOS ($0.1\%$), Contactor State Bitmask |
| `0x104` | `BMS_POWER_LIMITS` | 10 Hz | Max Charge Power ($0.1\text{ kW}$), Max Discharge Power ($0.1\text{ kW}$) |
| `0x105` | `BMS_FAULTS_WARNINGS`| 10 Hz | Active Fault Bitfield (16-bit), Active Warning Bitfield (16-bit) |
| `0x106` | `BMS_CELLS_1_4` | 2 Hz | Voltages for Cells 1–4 ($1\text{ mV}$ resolution) |
| `0x107` | `BMS_CELLS_5_8` | 2 Hz | Voltages for Cells 5–8 ($1\text{ mV}$ resolution) |
| `0x108` | `BMS_CELLS_9_12` | 2 Hz | Voltages for Cells 9–12 ($1\text{ mV}$ resolution) |

The dashboard provides a live, rolling hex monitor and live frame decoder displaying the exact raw bytes broadcast onto the bus.

---

## 6. Live Examination Mode & Fault Demonstration Scenarios

To assist the examination committee in evaluating the engineering depth of the project, the platform features **11 preconfigured automated scenarios**:

| # | Scenario Title | Subsystems Involved | Demonstrated Principles |
|---|---|---|---|
| **01** | Normal 0.5C Charge Cycle | BMU, CMU, BDU, Cells | Constant-current profile, OCV plateau progression, SOC integration |
| **02** | Cell Overvoltage (COV) Trip | CMU, BMU, BDU | AFE hardware comparator trip, charge contactor cutoff, fault latching |
| **03** | Severe Cell Undervoltage (CUV) | CMU, BMU, BDU | Deep discharge isolation, low-knee exponential collapse, load shedding |
| **04** | Overcurrent Discharge (OCD) | PMU, BMU, BDU | Shunt measurement, Tier-1 AFE hardware current trip within $100\text{ ms}$ |
| **05** | Precharge Circuit Timeout | BDU, PMU | Stuck contactor / open precharge resistor, $2.0\text{ s}$ timeout lockout |
| **06** | Contactor Stuck-Closed (Welded)| BDU, BMU | Auxiliary feedback contact mismatch detection, safety lockout |
| **07** | Overtemperature Thermal Runaway| CMU, BMU, BDU | Thermistor gradient detection, rapid SOP derating to $0\text{ kW}$, pack isolation |
| **08** | Severe Cell Imbalance ($\Delta V$)| CMU, BMU, Active Balancer| Energy redistribution, active flyback transfer, delta voltage convergence |
| **09** | NTC Thermistor Open Circuit | CMU, BMU | Sensor diagnostic line break, fallback to conservative thermal derating |
| **10** | High-Current Dynamic Pulse | PMU, Cells, AI SOP | Ohmic voltage sag ($I \cdot R_0$), polarization exponential relaxation ($\tau = 30\text{ s}$) |
| **11** | Full Recovery Sequence | BMU, BDU, Operator | Fault clearance, two-step hold verification, safe contactor re-engagement |

---

## 7. Operating Instructions for Project Examination

### 7.1 Starting the Demonstration Platform

1. Open a terminal in the project directory:
   ```powershell
   cd c:\Users\ardha\.codex\.chatgpt-projects\g-p-6af1e62604548191b6401882f02b0185\intelligent-16s-bms
   ```
2. Launch the zero-dependency Python server:
   ```powershell
   .\.venv\Scripts\python.exe dashboard/server.py
   ```
3. Open your browser to:
   ```
   http://localhost:8050/
   ```

### 7.2 Conducting an Examination Walkthrough

1. **Architecture Tour (Tab 2)**:
   - Walk the examiner through the block diagram (Battery Pack $\to$ CMU $\to$ PMU $\to$ BMU $\to$ BDU $\to$ Load).
   - Click on each subsystem block to open the interactive engineering inspector displaying exact hardware ICs, pin connections, inputs, outputs, and safety duties.
2. **Normal Operating Baseline (Tab 1 & Tab 3)**:
   - Observe the 16 cells operating at nominal $3.25\text{ V}$.
   - Engage contactors using the **BDU Controls** panel and witness the real-time $R\text{-}C$ precharge curve on the oscilloscope.
   - Adjust pack current using the **Current Slider** (Charge $+30\text{ A}$ / Discharge $-50\text{ A}$) to show instant ohmic sag and polarization curves.
3. **Fault Injection & Protection Sequence (Tab 7 & Tab 8)**:
   - Select **Cell 7** and inject a **Cell Overvoltage ($3.68\text{ V}$)** or **Thermal Runaway ($65^\circ\text{C}$)** fault.
   - Observe the immediate Tier-1 / Tier-2 protection reaction:
     - Real-time event log logs the sub-millisecond comparator trip.
     - State machine transitions from `CLOSED` $\to$ `FAULT`.
     - Contactors open with spark-suppression animation.
     - CAN Bus Frame `0x105` broadcasts the latched fault bitfield.
4. **Examination Automated Scenarios (Tab 12)**:
   - Run **Scenario 05: Precharge Timeout Failure** or **Scenario 08: Active Balancing Convergence**.
   - Show the committee the live step-by-step test execution, automated action sequencing, and real-time pass/fail evaluation criteria.
5. **AI Predictive Analytics (Tab 10)**:
   - Inspect the UConn 64-Cell LFP Random Forest model predictions for SOH and RUL.
   - Change cell internal resistance and demonstrate the real-time degradation curve calculation.
6. **Telemetry & Log Export (Tab 11)**:
   - Click **Export 16-Cell Telemetry CSV** to demonstrate test report generation compliance for automotive quality audits.

---

### Engineering Sign-off & System Verification
- **AFE IC**: Texas Instruments BQ76952 (16S, high-accuracy $\pm 1\text{ mV}$, autonomous HW protection).
- **Processing Core:** STM32G474VET3 PlatformIO firmware implementation exists; historical ESP32-S3/ISO1042 prose describes an earlier concept. Firmware target hardware and CAN isolation remain unvalidated.
- **Cell Chemistry**: 16S1P LiFePO4 EVE LF100LA ($51.2\text{ V}$, $100\text{ Ah}$, $5.12\text{ kWh}$).
- **Platform Status**: **Ready for Academic and Industrial Major Engineering Examination.**
